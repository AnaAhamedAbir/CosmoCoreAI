import asyncio
import json
import logging
import math
import time
from typing import Any, Dict, List, Optional, Tuple

from app.core.redis import redis_manager
from app.helpers.candle_time import parse_timestamp_ms, timeframe_to_seconds
from app.services.cme_futures_feed_adapter import cme_futures_feed_adapter
from app.services.footprint_recorder import compute_adaptive_footprint_step, footprint_recorder
from app.services.market_data_streamer import market_data_streamer
from app.services.market_depth_service import market_depth_service
from app.services.orderflow_cvd_service import orderflow_cvd_service

logger = logging.getLogger(__name__)


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        num = float(val)
        return num if math.isfinite(num) else default
    except (TypeError, ValueError):
        return default


def _price_decimals(step: float) -> int:
    if step <= 0 or not math.isfinite(step):
        return 4
    if step >= 1:
        return 4
    exp_val = math.floor(math.log10(step))
    return max(2, min(10, -exp_val + 2))


def _snap_price(price: float, step: float, decimals: int) -> float:
    return round(math.floor((price / step) + 1e-9) * step, decimals)


def _compute_value_area(sorted_rows: List[Dict[str, Any]], poc_idx: int, total_vol: float, pct: float = 0.7) -> Tuple[float, float]:
    if not sorted_rows or total_vol <= 0 or poc_idx < 0 or poc_idx >= len(sorted_rows):
        return 0.0, 0.0
    target = total_vol * pct
    acc = sorted_rows[poc_idx]["total_vol"]
    low_i = poc_idx
    high_i = poc_idx
    n = len(sorted_rows)
    while acc < target and (low_i > 0 or high_i < n - 1):
        up_v = sorted_rows[high_i + 1]["total_vol"] if high_i + 1 < n else -1.0
        dn_v = sorted_rows[low_i - 1]["total_vol"] if low_i - 1 >= 0 else -1.0
        if up_v >= dn_v and high_i + 1 < n:
            high_i += 1
            acc += sorted_rows[high_i]["total_vol"]
        elif low_i - 1 >= 0:
            low_i -= 1
            acc += sorted_rows[low_i]["total_vol"]
        else:
            break
    return float(sorted_rows[high_i]["price"]), float(sorted_rows[low_i]["price"])


class DeltaProfileService:
    """
    Modular Institutional Bid/Ask Delta Profile Engine.

    Supports:
      - Scopes: `rolling` (last N bars), `session` (UTC daily session), `visible` (`[from_ts, until_ts]`).
      - Adaptive or custom tick grouping (`tick_step` / `tick_mult`).
      - POC, dPOC, 70% Value Area (VAH/VAL), Developing dPOC trajectory,
        Delta Extremes (|Delta%| >= 65%), Absorption Nodes, and Top/Bottom Delta Skew.
    """

    def __init__(self) -> None:
        self._rest_locks: Dict[str, asyncio.Lock] = {}

    def _get_rest_lock(self, internal_ex: str, symbol: str) -> asyncio.Lock:
        key = f"{internal_ex}:{symbol}"
        lock = self._rest_locks.get(key)
        if lock is None:
            lock = asyncio.Lock()
            self._rest_locks[key] = lock
        return lock

    async def _fetch_fallback_trades(
        self,
        base_ex: str,
        internal_ex: str,
        symbol: str,
        limit: int,
    ) -> Tuple[List[Dict[str, Any]], str]:
        redis = redis_manager.get_redis()
        trade_key = f"recent_trades:{internal_ex}:{symbol}"
        req_limit = max(50, min(int(limit or 1000), 5000))

        # 1. Try Redis live trade cache first
        if redis:
            try:
                raw_cached = await redis.lrange(trade_key, -req_limit, -1)
                parsed_trades: List[Dict[str, Any]] = []
                for item in raw_cached or []:
                    try:
                        raw_str = item.decode("utf-8", errors="ignore") if isinstance(item, (bytes, bytearray)) else str(item)
                        t = json.loads(raw_str)
                        if isinstance(t, dict):
                            parsed_trades.append(t)
                    except Exception:
                        continue
                if len(parsed_trades) >= 10:
                    return parsed_trades, "redis_trades"
            except Exception as err:
                logger.debug(f"[DeltaProfile] Redis trade cache read failed for {trade_key}: {err}")

        # 2. Cold-start REST fallback (lock-coalesced per exchange+symbol)
        lock = self._get_rest_lock(internal_ex, symbol)
        async with lock:
            if redis:
                try:
                    raw_cached = await redis.lrange(trade_key, -req_limit, -1)
                    if raw_cached and len(raw_cached) >= 10:
                        parsed_retry: List[Dict[str, Any]] = []
                        for item in raw_cached:
                            try:
                                raw_str = item.decode("utf-8", errors="ignore") if isinstance(item, (bytes, bytearray)) else str(item)
                                t = json.loads(raw_str)
                                if isinstance(t, dict):
                                    parsed_retry.append(t)
                            except Exception:
                                continue
                        if len(parsed_retry) >= 10:
                            return parsed_retry, "redis_trades"
                except Exception:
                    pass

            trades_out: List[Dict[str, Any]] = []
            source = "none"

            if base_ex == "binance":
                try:
                    ex_inst = await market_depth_service.get_exchange_instance(base_ex, symbol)
                    raw_sym = orderflow_cvd_service._binance_rest_symbol(symbol)
                    params: Dict[str, Any] = {"symbol": raw_sym, "limit": min(req_limit, 1000)}
                    is_futures = ":" in symbol
                    raw_agg = None
                    if is_futures:
                        pair_p, settle_p = symbol.split(":", 1)
                        base_coin = pair_p.split("/", 1)[0] if "/" in pair_p else pair_p
                        if settle_p.upper() == base_coin.upper() and hasattr(ex_inst, "dapiPublicGetAggTrades"):
                            raw_agg = await ex_inst.dapiPublicGetAggTrades(params)
                        elif hasattr(ex_inst, "fapiPublicGetAggTrades"):
                            raw_agg = await ex_inst.fapiPublicGetAggTrades(params)
                    elif hasattr(ex_inst, "publicGetAggTrades"):
                        raw_agg = await ex_inst.publicGetAggTrades(params)

                    if isinstance(raw_agg, list) and raw_agg:
                        source = "binance_aggTrades"
                        for item in raw_agg:
                            px = _safe_float(item.get("p"))
                            qty = _safe_float(item.get("q"))
                            ts_ms = int(item.get("T") or 0)
                            if px <= 0 or qty <= 0:
                                continue
                            is_maker = bool(item.get("m"))
                            trades_out.append({
                                "id": str(item.get("a") or ""),
                                "timestamp": ts_ms,
                                "symbol": symbol,
                                "side": "sell" if is_maker else "buy",
                                "price": px,
                                "amount": qty,
                            })
                except Exception as err:
                    logger.debug(f"[DeltaProfile] Binance aggTrades fallback err for {symbol}: {err}")
            elif base_ex not in ("oanda", "cme"):
                try:
                    ex_inst = await market_depth_service.get_exchange_instance(base_ex, symbol)
                    ccxt_trades = await ex_inst.fetch_trades(symbol, limit=min(req_limit, 1000))
                    if ccxt_trades:
                        source = "ccxt_trades"
                        trades_out = ccxt_trades
                except Exception as err:
                    logger.debug(f"[DeltaProfile] CCXT fetch_trades fallback err for {base_ex}:{symbol}: {err}")

            if redis and trades_out:
                try:
                    trade_strs = [json.dumps(t, separators=(",", ":")) for t in trades_out]
                    async with redis.pipeline(transaction=False) as pipe:
                        pipe.delete(trade_key)
                        pipe.rpush(trade_key, *trade_strs)
                        pipe.ltrim(trade_key, -1000, -1)
                        pipe.expire(trade_key, 60)
                        await pipe.execute()
                except Exception:
                    pass

            return trades_out, source

    def _build_profile_result(
        self,
        buckets: Dict[float, List[float]],
        *,
        symbol: str,
        exchange: str,
        interval: str,
        scope: str,
        tick_step: float,
        auto_tick_step: float,
        source: str,
        candle_count: int,
        trade_count: int,
        developing_dpoc: Optional[List[Dict[str, Any]]] = None,
        supported: bool = True,
        reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        rows: List[Dict[str, Any]] = []
        total_buy = 0.0
        total_sell = 0.0
        poc_price = 0.0
        poc_idx = -1
        max_total_vol = -1.0
        dpoc_price = 0.0
        max_abs_delta = -1.0

        for price in sorted(buckets.keys()):
            bv, sv = buckets[price]
            bv = max(0.0, _safe_float(bv))
            sv = max(0.0, _safe_float(sv))
            tv = bv + sv
            if tv <= 0:
                continue
            delta = bv - sv
            delta_pct = delta / tv if tv > 0 else 0.0
            total_buy += bv
            total_sell += sv

            idx = len(rows)
            if tv > max_total_vol:
                max_total_vol = tv
                poc_price = price
                poc_idx = idx
            if abs(delta) > max_abs_delta:
                max_abs_delta = abs(delta)
                dpoc_price = price

            rows.append({
                "price": price,
                "buy_vol": round(bv, 6),
                "sell_vol": round(sv, 6),
                "delta": round(delta, 6),
                "total_vol": round(tv, 6),
                "delta_pct": round(delta_pct, 4),
                "is_poc": False,
                "is_dpoc": False,
                "is_extreme": False,
                "is_absorption": False,
            })

        total_vol = total_buy + total_sell
        avg_vol = (total_vol / len(rows)) if rows else 0.0
        vah_price, val_price = _compute_value_area(rows, poc_idx, total_vol, 0.7)

        absorption_candidates: List[Tuple[float, float]] = []
        extreme_candidates: List[Tuple[float, float]] = []
        top_delta = 0.0
        bottom_delta = 0.0

        for r in rows:
            if r["price"] == poc_price:
                r["is_poc"] = True
            elif r["price"] > poc_price:
                top_delta += r["delta"]
            else:
                bottom_delta += r["delta"]

            if r["price"] == dpoc_price:
                r["is_dpoc"] = True

            if avg_vol > 0 and r["total_vol"] >= avg_vol * 0.75 and abs(r["delta_pct"]) >= 0.65:
                r["is_extreme"] = True
                extreme_candidates.append((abs(r["delta"]), r["price"]))

            if len(rows) >= 4 and avg_vol > 0 and r["total_vol"] >= avg_vol * 2.1 and abs(r["delta_pct"]) <= 0.25:
                r["is_absorption"] = True
                absorption_candidates.append((r["total_vol"], r["price"]))

        absorption_candidates.sort(key=lambda x: x[0], reverse=True)
        extreme_candidates.sort(key=lambda x: x[0], reverse=True)

        net_delta = total_buy - total_sell
        skew_threshold = max(abs(net_delta) * 0.15, total_vol * 0.02, 1e-9)
        if (top_delta - bottom_delta) > skew_threshold:
            delta_skew = "bullish_top"
        elif (bottom_delta - top_delta) > skew_threshold:
            delta_skew = "bearish_bottom"
        else:
            delta_skew = "balanced"

        return {
            "rows": rows,
            "meta": {
                "symbol": symbol,
                "exchange": exchange,
                "interval": interval,
                "scope": scope,
                "tick_step": tick_step,
                "auto_tick_step": auto_tick_step,
                "source": source,
                "candle_count": candle_count,
                "trade_count": trade_count,
                "poc_price": poc_price,
                "dpoc_price": dpoc_price,
                "vah_price": vah_price,
                "val_price": val_price,
                "total_buy_vol": round(total_buy, 6),
                "total_sell_vol": round(total_sell, 6),
                "net_delta": round(net_delta, 6),
                "top_delta": round(top_delta, 6),
                "bottom_delta": round(bottom_delta, 6),
                "delta_skew": delta_skew,
                "absorption_levels": [p for _, p in absorption_candidates[:3]],
                "extreme_levels": [p for _, p in extreme_candidates[:3]],
                "developing_dpoc": developing_dpoc or [],
                "supported": supported,
                "reason": reason,
            },
        }

    async def calculate_delta_profile_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        interval: str = "5m",
        limit: int = 1000,
        candles: int = 120,
        tick_step: float = 0.0,
        tick_mult: float = 0.0,
        scope: str = "rolling",
        from_ts: Optional[int] = None,
        until_ts: Optional[int] = None,
        include_developing_dpoc: bool = True,
    ) -> Dict[str, Any]:
        norm_sym = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        norm_scope = scope if scope in ("rolling", "session", "visible") else "rolling"

        if not norm_sym:
            return self._build_profile_result(
                {},
                symbol=norm_sym,
                exchange=base_ex,
                interval=interval,
                scope=norm_scope,
                tick_step=0.0,
                auto_tick_step=0.0,
                source="none",
                candle_count=0,
                trade_count=0,
                supported=False,
                reason="Missing symbol",
            )

        if base_ex == "oanda":
            return self._build_profile_result(
                {},
                symbol=norm_sym,
                exchange=base_ex,
                interval=interval,
                scope=norm_scope,
                tick_step=0.0,
                auto_tick_step=0.0,
                source="none",
                candle_count=0,
                trade_count=0,
                supported=False,
                reason="OANDA Forex/CFD feeds do not provide aggressive Bid/Ask trade prints.",
            )

        if base_ex == "cme":
            if not cme_futures_feed_adapter.is_configured:
                return self._build_profile_result(
                    {},
                    symbol=norm_sym,
                    exchange=base_ex,
                    interval=interval,
                    scope=norm_scope,
                    tick_step=0.0,
                    auto_tick_step=0.0,
                    source="none",
                    candle_count=0,
                    trade_count=0,
                    supported=False,
                    reason="CME Futures OrderFlow feed is not configured (set DATABENTO_API_KEY or CME_BRIDGE_WS_URL).",
                )
            try:
                await cme_futures_feed_adapter.start_symbol(norm_sym)
            except Exception:
                pass
        else:
            try:
                await market_data_streamer.start_streaming(base_ex, norm_sym)
            except Exception:
                pass

        # Resolve scope time window [win_from_sec, win_until_sec]
        now_sec = int(time.time())
        win_from_sec: Optional[int] = None
        win_until_sec: Optional[int] = None
        req_candles = max(10, min(int(candles or 120), 300))

        if norm_scope == "session":
            win_from_sec = (now_sec // 86400) * 86400
            win_until_sec = now_sec + 300
            req_candles = 300
        elif norm_scope == "visible" and from_ts is not None and until_ts is not None and until_ts > from_ts:
            win_from_sec = int(from_ts)
            win_until_sec = int(until_ts)
            tf_sec = max(1, timeframe_to_seconds(interval or "5m"))
            est_bars = int(math.ceil((win_until_sec - win_from_sec) / tf_sec)) + 4
            req_candles = max(20, min(300, est_bars))

        # 1. Primary source: real Bid x Ask clusters from FootprintRecorder (RAM + Redis + Postgres/ClickHouse)
        thin_cluster_result: Optional[Dict[str, Any]] = None
        try:
            # First query with auto tick_step (0.0) if tick_mult is requested so we know auto_step precisely
            base_fp_res = await footprint_recorder.get_footprint_candles(
                exchange_id=base_ex,
                symbol=norm_sym,
                interval=interval or "5m",
                limit=req_candles,
                tick_step=float(tick_step or 0.0),
            )
            fp_candles = base_fp_res.get("candles") if isinstance(base_fp_res, dict) else None
            fp_auto_step = _safe_float(base_fp_res.get("tick_step") if isinstance(base_fp_res, dict) else 0.0)

            if fp_candles and fp_auto_step > 0:
                resolved_step = fp_auto_step
                if tick_step and tick_step > 0:
                    resolved_step = fp_auto_step  # already clamped by footprint_recorder
                elif tick_mult and tick_mult > 0:
                    resolved_step = max(fp_auto_step * 0.25, min(fp_auto_step * 25.0, fp_auto_step * float(tick_mult)))

                decimals = _price_decimals(resolved_step)
                sorted_candles = sorted(
                    [c for c in fp_candles if isinstance(c, dict) and c.get("ticks")],
                    key=lambda c: int(c.get("time") or 0),
                )

                if win_from_sec is not None and win_until_sec is not None:
                    tf_sec = max(1, timeframe_to_seconds(interval or "5m"))
                    filtered_candles = [
                        c for c in sorted_candles
                        if (win_from_sec - tf_sec) <= int(c.get("time") or 0) <= (win_until_sec + tf_sec)
                    ]
                else:
                    filtered_candles = sorted_candles

                buckets: Dict[float, List[float]] = {}
                real_candle_count = 0
                dev_points_raw: List[Dict[str, Any]] = []

                for candle in filtered_candles:
                    ticks = candle.get("ticks") or []
                    if not ticks:
                        continue
                    c_time = int(candle.get("time") or 0)
                    c_has_vol = False
                    for tick in ticks:
                        px = _safe_float(tick.get("price"))
                        if px <= 0:
                            continue
                        bv = max(0.0, _safe_float(tick.get("askVolume")))
                        sv = max(0.0, _safe_float(tick.get("bidVolume")))
                        if bv <= 0 and sv <= 0:
                            continue
                        c_has_vol = True
                        snapped = _snap_price(px, resolved_step, decimals)
                        entry = buckets.get(snapped)
                        if entry is None:
                            buckets[snapped] = [bv, sv]
                        else:
                            entry[0] += bv
                            entry[1] += sv

                    if c_has_vol:
                        real_candle_count += 1
                        if include_developing_dpoc and c_time > 0 and buckets:
                            cur_dpoc_px = 0.0
                            cur_max_abs = -1.0
                            for b_px, b_vols in buckets.items():
                                ad = abs(b_vols[0] - b_vols[1])
                                if ad > cur_max_abs:
                                    cur_max_abs = ad
                                    cur_dpoc_px = b_px
                            if cur_dpoc_px > 0:
                                dev_points_raw.append({"time": c_time, "price": cur_dpoc_px})

                if include_developing_dpoc and len(dev_points_raw) > 48:
                    stride = max(1, len(dev_points_raw) // 48)
                    dev_points = dev_points_raw[::stride]
                    if dev_points[-1] != dev_points_raw[-1]:
                        dev_points.append(dev_points_raw[-1])
                else:
                    dev_points = dev_points_raw if include_developing_dpoc else []

                if buckets:
                    cluster_res = self._build_profile_result(
                        buckets,
                        symbol=norm_sym,
                        exchange=base_ex,
                        interval=interval,
                        scope=norm_scope,
                        tick_step=resolved_step,
                        auto_tick_step=fp_auto_step,
                        source="footprint_clusters",
                        candle_count=real_candle_count,
                        trade_count=0,
                        developing_dpoc=dev_points,
                        supported=True,
                    )
                    if real_candle_count >= 2 or len(buckets) >= 4 or norm_scope in ("visible", "session"):
                        return cluster_res
                    thin_cluster_result = cluster_res
                elif norm_scope in ("visible", "session") and sorted_candles:
                    # Scope window had no recorded clusters yet (e.g. user scrolled far back beyond 48h history)
                    return self._build_profile_result(
                        {},
                        symbol=norm_sym,
                        exchange=base_ex,
                        interval=interval,
                        scope=norm_scope,
                        tick_step=resolved_step,
                        auto_tick_step=fp_auto_step,
                        source="footprint_clusters",
                        candle_count=0,
                        trade_count=0,
                        supported=True,
                        reason=f"No recorded Bid/Ask clusters in this {norm_scope} window yet.",
                    )
        except Exception as fp_err:
            logger.debug(f"[DeltaProfile] Footprint cluster read skipped for {base_ex}:{norm_sym}: {fp_err}")

        # 2. Fallback: recent raw trades (Redis buffer -> Binance REST aggTrades / CCXT fetch_trades)
        trades, source = await self._fetch_fallback_trades(base_ex, internal_ex, norm_sym, limit)
        if not trades:
            if thin_cluster_result is not None:
                return thin_cluster_result
            return self._build_profile_result(
                {},
                symbol=norm_sym,
                exchange=base_ex,
                interval=interval,
                scope=norm_scope,
                tick_step=0.0,
                auto_tick_step=0.0,
                source=source,
                candle_count=0,
                trade_count=0,
                supported=True,
                reason="Warming up live trade stream — waiting for trades.",
            )

        valid_trades: List[Tuple[float, float, str]] = []
        for t in trades:
            if not isinstance(t, dict):
                continue
            px = _safe_float(t.get("price"))
            amt = _safe_float(t.get("amount") or t.get("qty"))
            side = str(t.get("side") or "").strip().lower()
            if px <= 0 or amt <= 0 or side not in ("buy", "sell"):
                continue
            if win_from_sec is not None and win_until_sec is not None:
                raw_ts = t.get("timestamp")
                if raw_ts is not None:
                    ts_sec = parse_timestamp_ms(raw_ts) // 1000
                    if ts_sec > 0 and (ts_sec < win_from_sec or ts_sec > win_until_sec):
                        continue
            valid_trades.append((px, amt, side))

        if not valid_trades:
            if thin_cluster_result is not None:
                return thin_cluster_result
            return self._build_profile_result(
                {},
                symbol=norm_sym,
                exchange=base_ex,
                interval=interval,
                scope=norm_scope,
                tick_step=0.0,
                auto_tick_step=0.0,
                source=source,
                candle_count=0,
                trade_count=0,
                supported=True,
                reason="No trades matched the active window yet.",
            )

        ref_price = valid_trades[-1][0]
        auto_step = compute_adaptive_footprint_step(ref_price)
        req_step = _safe_float(tick_step)
        req_mult = _safe_float(tick_mult)
        if req_step > 0:
            resolved_step = max(auto_step * 0.25, min(auto_step * 25.0, req_step))
        elif req_mult > 0:
            resolved_step = max(auto_step * 0.25, min(auto_step * 25.0, auto_step * req_mult))
        else:
            resolved_step = auto_step
        decimals = _price_decimals(resolved_step)

        buckets = {}
        for px, amt, side in valid_trades:
            snapped = _snap_price(px, resolved_step, decimals)
            entry = buckets.get(snapped)
            if entry is None:
                entry = [0.0, 0.0]
                buckets[snapped] = entry
            if side == "buy":
                entry[0] += amt
            else:
                entry[1] += amt

        return self._build_profile_result(
            buckets,
            symbol=norm_sym,
            exchange=base_ex,
            interval=interval,
            scope=norm_scope,
            tick_step=resolved_step,
            auto_tick_step=auto_step,
            source=source,
            candle_count=0,
            trade_count=len(valid_trades),
            supported=True,
        )

    async def calculate_delta_profile(
        self,
        symbol: str,
        exchange_id: str = "binance",
        limit: int = 1000,
        interval: str = "5m",
        candles: int = 120,
        tick_step: float = 0.0,
        tick_mult: float = 0.0,
        scope: str = "rolling",
        from_ts: Optional[int] = None,
        until_ts: Optional[int] = None,
        include_developing_dpoc: bool = True,
    ) -> List[Dict[str, Any]]:
        result = await self.calculate_delta_profile_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            interval=interval,
            limit=limit,
            candles=candles,
            tick_step=tick_step,
            tick_mult=tick_mult,
            scope=scope,
            from_ts=from_ts,
            until_ts=until_ts,
            include_developing_dpoc=include_developing_dpoc,
        )
        return result["rows"]


delta_profile_service = DeltaProfileService()

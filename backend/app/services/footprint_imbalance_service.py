import logging
import math
from typing import Any, Dict, List, Optional, Tuple

from app.services.cme_futures_feed_adapter import cme_futures_feed_adapter
from app.services.delta_profile_service import delta_profile_service
from app.services.footprint_recorder import compute_adaptive_footprint_step, footprint_recorder
from app.services.market_data_streamer import market_data_streamer
from app.services.market_depth_service import market_depth_service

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
    return max(2, min(12, -exp_val + 2))


def _snap_price(price: float, step: float, decimals: int) -> float:
    return round(math.floor((price / step) + 1e-9) * step, decimals)


class FootprintImbalanceService:
    """
    Modular Institutional Diagonal & Stacked Footprint Imbalance Engine.

    Fixes legacy issues:
      - Computes true Diagonal Bid/Ask imbalances across candle clusters (`FootprintRecorder`)
        rather than flat horizontal grouping of 1,000 ticks.
      - Enforces minimum meaningful row volume so $5 dust trades never masquerade as 999x MAX IMB.
      - Extracts contiguous Stacked Imbalance S/R Zones with real Unmitigated/Mitigated tracking.
      - Supports adaptive sub-cent tick steps and safe cold-start / OANDA / CME guards.
    """

    def _empty_result(
        self,
        *,
        symbol: str,
        exchange: str,
        interval: str,
        imbalance_ratio: float,
        stacked_count: int,
        tick_step: float = 0.0,
        source: str = "none",
        supported: bool = True,
        reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        return {
            "rows": [],
            "stacked_zones": [],
            "meta": {
                "symbol": symbol,
                "exchange": exchange,
                "interval": interval,
                "tick_step": tick_step,
                "imbalance_ratio": imbalance_ratio,
                "stacked_count": stacked_count,
                "source": source,
                "candle_count": 0,
                "buy_count": 0,
                "sell_count": 0,
                "unmitigated_zone_count": 0,
                "mitigated_zone_count": 0,
                "supported": supported,
                "reason": reason,
            },
        }

    def _extract_from_candles(
        self,
        candles: List[Dict[str, Any]],
        *,
        symbol: str,
        exchange: str,
        interval: str,
        tick_step: float,
        imbalance_ratio: float,
        stacked_count: int,
        include_stacked_zones: bool,
        max_rows: int,
    ) -> Dict[str, Any]:
        sorted_candles = sorted(
            [c for c in candles if isinstance(c, dict) and c.get("ticks")],
            key=lambda c: int(c.get("time") or 0),
        )
        step_tol = max(tick_step * 0.15, 1e-9) if tick_step > 0 else 1e-9

        def _is_adjacent(higher_p: float, lower_p: float) -> bool:
            if tick_step <= 0:
                return True
            return abs((higher_p - lower_p) - tick_step) <= step_tol

        # Aggregate strongest/most recent imbalance per (type, price) so chart isn't flooded with duplicates
        best_by_key: Dict[Tuple[str, float], Dict[str, Any]] = {}
        stacked_zones: List[Dict[str, Any]] = []
        candle_count = len(sorted_candles)

        for idx_c, candle in enumerate(sorted_candles):
            c_time = int(candle.get("time") or 0)
            ticks = sorted(candle.get("ticks") or [], key=lambda t: _safe_float(t.get("price")), reverse=True)
            n = len(ticks)
            if n < 2:
                continue

            total_vol = sum(_safe_float(t.get("bidVolume")) + _safe_float(t.get("askVolume")) for t in ticks)
            avg_row_vol = total_vol / n if n > 0 else 0.0
            min_meaningful_vol = max(avg_row_vol * 0.25, 1e-9)

            ask_imb_flags: List[Tuple[bool, float, float, float]] = []  # (flag, ratio, av, bv)
            bid_imb_flags: List[Tuple[bool, float, float, float]] = []

            for i in range(n):
                t = ticks[i]
                px = _safe_float(t.get("price"))
                bv = max(0.0, _safe_float(t.get("bidVolume")))
                av = max(0.0, _safe_float(t.get("askVolume")))

                # Diagonal Ask (Buy) imbalance: ask[i] vs bid[i+1] (1 step lower)
                is_ask = False
                ask_ratio = 0.0
                if i + 1 < n and _is_adjacent(px, _safe_float(ticks[i + 1].get("price"))):
                    lower_bid = max(0.0, _safe_float(ticks[i + 1].get("bidVolume")))
                    if av >= min_meaningful_vol and (
                        (lower_bid > 0 and av >= lower_bid * imbalance_ratio)
                        or (lower_bid == 0 and av >= avg_row_vol * 1.25)
                    ):
                        is_ask = True
                        ask_ratio = min(99.0, av / lower_bid) if lower_bid > 0 else 99.0

                # Diagonal Bid (Sell) imbalance: bid[i] vs ask[i-1] (1 step higher)
                is_bid = False
                bid_ratio = 0.0
                if i - 1 >= 0 and _is_adjacent(_safe_float(ticks[i - 1].get("price")), px):
                    higher_ask = max(0.0, _safe_float(ticks[i - 1].get("askVolume")))
                    if bv >= min_meaningful_vol and (
                        (higher_ask > 0 and bv >= higher_ask * imbalance_ratio)
                        or (higher_ask == 0 and bv >= avg_row_vol * 1.25)
                    ):
                        is_bid = True
                        bid_ratio = min(99.0, bv / higher_ask) if higher_ask > 0 else 99.0

                ask_imb_flags.append((is_ask, ask_ratio, av, bv))
                bid_imb_flags.append((is_bid, bid_ratio, av, bv))

                if is_ask:
                    score = min(ask_ratio, 25.0) * math.log1p(av + bv)
                    recency_boost = 1.0 + (idx_c / max(1, candle_count)) * 0.35
                    weighted_score = score * recency_boost
                    k = ("buy_imbalance", px)
                    prev = best_by_key.get(k)
                    if prev is None or weighted_score >= prev["score"]:
                        best_by_key[k] = {
                            "price": px,
                            "type": "buy_imbalance",
                            "ratio": round(ask_ratio, 2),
                            "buy_vol": round(av, 6),
                            "sell_vol": round(bv, 6),
                            "total_vol": round(av + bv, 6),
                            "candle_time": c_time,
                            "is_stacked": bool(t.get("isStackedImbalance")),
                            "score": round(weighted_score, 4),
                        }

                if is_bid:
                    score = min(bid_ratio, 25.0) * math.log1p(av + bv)
                    recency_boost = 1.0 + (idx_c / max(1, candle_count)) * 0.35
                    weighted_score = score * recency_boost
                    k = ("sell_imbalance", px)
                    prev = best_by_key.get(k)
                    if prev is None or weighted_score >= prev["score"]:
                        best_by_key[k] = {
                            "price": px,
                            "type": "sell_imbalance",
                            "ratio": round(bid_ratio, 2),
                            "buy_vol": round(av, 6),
                            "sell_vol": round(bv, 6),
                            "total_vol": round(av + bv, 6),
                            "candle_time": c_time,
                            "is_stacked": bool(t.get("isStackedImbalance")),
                            "score": round(weighted_score, 4),
                        }

            # Extract Stacked Imbalance S/R Zones (contiguous runs >= stacked_count)
            if include_stacked_zones:
                for side_name, flags_arr in (("buy", ask_imb_flags), ("sell", bid_imb_flags)):
                    run: List[int] = []
                    for i in range(n):
                        flagged = flags_arr[i][0]
                        if flagged and (
                            not run or _is_adjacent(_safe_float(ticks[run[-1]].get("price")), _safe_float(ticks[i].get("price")))
                        ):
                            run.append(i)
                        else:
                            if len(run) >= stacked_count:
                                stacked_zones.append(
                                    self._build_stacked_zone(ticks, flags_arr, run, side_name, c_time, idx_c, sorted_candles)
                                )
                            run = [i] if flagged else []
                    if len(run) >= stacked_count:
                        stacked_zones.append(
                            self._build_stacked_zone(ticks, flags_arr, run, side_name, c_time, idx_c, sorted_candles)
                        )

        rows = sorted(best_by_key.values(), key=lambda r: r["score"], reverse=True)[:max_rows]
        buy_count = sum(1 for r in rows if r["type"] == "buy_imbalance")
        sell_count = sum(1 for r in rows if r["type"] == "sell_imbalance")

        # Prioritize unmitigated stacked zones first, then most recent
        stacked_zones.sort(key=lambda z: (not z["mitigated"], z["origin_time"], z["count"]), reverse=True)
        stacked_zones = stacked_zones[:16]
        unmitigated_cnt = sum(1 for z in stacked_zones if not z["mitigated"])
        mitigated_cnt = len(stacked_zones) - unmitigated_cnt

        return {
            "rows": rows,
            "stacked_zones": stacked_zones,
            "meta": {
                "symbol": symbol,
                "exchange": exchange,
                "interval": interval,
                "tick_step": tick_step,
                "imbalance_ratio": imbalance_ratio,
                "stacked_count": stacked_count,
                "source": "footprint_clusters",
                "candle_count": candle_count,
                "buy_count": buy_count,
                "sell_count": sell_count,
                "unmitigated_zone_count": unmitigated_cnt,
                "mitigated_zone_count": mitigated_cnt,
                "supported": True,
                "reason": None,
            },
        }

    def _build_stacked_zone(
        self,
        ticks: List[Dict[str, Any]],
        flags_arr: List[Tuple[bool, float, float, float]],
        run: List[int],
        side: str,
        origin_time: int,
        origin_idx: int,
        sorted_candles: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        prices = [_safe_float(ticks[i].get("price")) for i in run]
        high_px = max(prices)
        low_px = min(prices)
        mid_px = round((high_px + low_px) / 2.0, 10)
        max_ratio = max(flags_arr[i][1] for i in run)
        zone_vol = sum(flags_arr[i][2] + flags_arr[i][3] for i in run)

        mitigated = False
        mitigated_time: Optional[int] = None
        for fut in sorted_candles[origin_idx + 1:]:
            fut_low = _safe_float(fut.get("low"))
            fut_high = _safe_float(fut.get("high"))
            fut_time = int(fut.get("time") or 0)
            if side == "buy" and fut_low > 0 and fut_low <= low_px:
                mitigated = True
                mitigated_time = fut_time
                break
            if side == "sell" and fut_high > 0 and fut_high >= high_px:
                mitigated = True
                mitigated_time = fut_time
                break

        return {
            "side": side,
            "high_price": high_px,
            "low_price": low_px,
            "mid_price": mid_px,
            "count": len(run),
            "max_ratio": round(max_ratio, 2),
            "total_vol": round(zone_vol, 6),
            "origin_time": origin_time,
            "mitigated": mitigated,
            "mitigated_time": mitigated_time,
        }

    async def detect_imbalances_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        interval: str = "5m",
        limit: int = 1000,
        candles: int = 120,
        imbalance_ratio: float = 3.0,
        stacked_count: int = 3,
        include_stacked_zones: bool = True,
        max_rows: int = 30,
    ) -> Dict[str, Any]:
        norm_sym = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        ratio_req = max(1.5, min(10.0, _safe_float(imbalance_ratio, 3.0)))
        req_stacked = max(2, min(8, int(stacked_count or 3)))

        if not norm_sym:
            return self._empty_result(
                symbol=norm_sym,
                exchange=base_ex,
                interval=interval,
                imbalance_ratio=ratio_req,
                stacked_count=req_stacked,
                supported=False,
                reason="Missing symbol",
            )

        if base_ex == "oanda":
            return self._empty_result(
                symbol=norm_sym,
                exchange=base_ex,
                interval=interval,
                imbalance_ratio=ratio_req,
                stacked_count=req_stacked,
                supported=False,
                reason="OANDA Forex/CFD feeds do not provide aggressive Bid/Ask trade prints.",
            )

        if base_ex == "cme":
            if not cme_futures_feed_adapter.is_configured:
                return self._empty_result(
                    symbol=norm_sym,
                    exchange=base_ex,
                    interval=interval,
                    imbalance_ratio=ratio_req,
                    stacked_count=req_stacked,
                    supported=False,
                    reason="CME Futures OrderFlow feed is not configured.",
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

        # 1. Primary Source: Real Candle Clusters from FootprintRecorder
        try:
            fp_res = await footprint_recorder.get_footprint_candles(
                exchange_id=base_ex,
                symbol=norm_sym,
                interval=interval or "5m",
                limit=max(10, min(int(candles or 120), 300)),
                imbalance_ratio=ratio_req,
                stacked_count=req_stacked,
            )
            fp_candles = fp_res.get("candles") if isinstance(fp_res, dict) else None
            fp_step = _safe_float(fp_res.get("tick_step") if isinstance(fp_res, dict) else 0.0)
            if fp_candles and fp_step > 0 and len(fp_candles) >= 2:
                return self._extract_from_candles(
                    fp_candles,
                    symbol=norm_sym,
                    exchange=base_ex,
                    interval=interval or "5m",
                    tick_step=fp_step,
                    imbalance_ratio=ratio_req,
                    stacked_count=req_stacked,
                    include_stacked_zones=include_stacked_zones,
                    max_rows=max_rows,
                )
        except Exception as fp_err:
            logger.debug(f"[FootprintImbalance] FootprintRecorder skipped for {base_ex}:{norm_sym}: {fp_err}")

        # 2. Fallback Source: Recent Trades with Diagonal Comparison + Min Meaningful Volume Guard
        trades, source = await delta_profile_service._fetch_fallback_trades(base_ex, internal_ex, norm_sym, limit)
        if not trades:
            return self._empty_result(
                symbol=norm_sym,
                exchange=base_ex,
                interval=interval or "5m",
                imbalance_ratio=ratio_req,
                stacked_count=req_stacked,
                source=source,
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
            valid_trades.append((px, amt, side))

        if not valid_trades:
            return self._empty_result(
                symbol=norm_sym,
                exchange=base_ex,
                interval=interval or "5m",
                imbalance_ratio=ratio_req,
                stacked_count=req_stacked,
                source=source,
                supported=True,
                reason="No valid trades available yet.",
            )

        ref_price = valid_trades[-1][0]
        tick_step = compute_adaptive_footprint_step(ref_price)
        decimals = _price_decimals(tick_step)
        buckets: Dict[float, List[float]] = {}
        for px, amt, side in valid_trades:
            snapped = _snap_price(px, tick_step, decimals)
            entry = buckets.get(snapped)
            if entry is None:
                entry = [0.0, 0.0]
                buckets[snapped] = entry
            if side == "buy":
                entry[0] += amt
            else:
                entry[1] += amt

        pseudo_ticks = [
            {"price": px, "askVolume": vols[0], "bidVolume": vols[1]}
            for px, vols in buckets.items()
            if (vols[0] + vols[1]) > 0
        ]
        pseudo_candle = [{"time": 0, "low": 0.0, "high": 0.0, "ticks": pseudo_ticks}]
        res = self._extract_from_candles(
            pseudo_candle,
            symbol=norm_sym,
            exchange=base_ex,
            interval=interval or "5m",
            tick_step=tick_step,
            imbalance_ratio=ratio_req,
            stacked_count=req_stacked,
            include_stacked_zones=False,
            max_rows=max_rows,
        )
        res["meta"]["source"] = source
        res["meta"]["candle_count"] = 0
        return res

    async def detect_imbalances(
        self,
        symbol: str,
        exchange_id: str = "binance",
        limit: int = 1000,
    ) -> List[Dict[str, Any]]:
        result = await self.detect_imbalances_with_meta(
            symbol=symbol,
            exchange_id=exchange_id,
            limit=limit,
        )
        return result["rows"]


footprint_imbalance_service = FootprintImbalanceService()

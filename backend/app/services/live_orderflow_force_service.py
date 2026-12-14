"""
Real-Time Limit + Aggressive Trader Dominance Force Engine (Backend)
====================================================================
100% mathematical parity with `frontend/src/utils/liveOrderFlowForce.ts` &
`frontend/src/utils/tradingZoneOrderFlowFusion.ts`:
  - Aggressive Force (A, -100..+100): Rolling 20s live trade window with exp(-age/12) decay
    and small-sample damping n / (n + 4).
  - Limit Force (L, -100..+100): Adaptive ATR-scaled proximity band around current price
    with inverse-square distance weighting over L2 orderbook bids/asks.
  - Combined Force (Net, -100..+100): 0.60 * A + 0.40 * L (graceful AGG_ONLY / LMT_ONLY /
    OFFLINE fallback) + EMA smoothing (alpha = 0.28).
  - Regime Classification: STRONG_BUYERS, BUYERS, STRONG_SELLERS, SELLERS,
    ABSORPTION_BULL, ABSORPTION_BEAR, CONFLICT, NEUTRAL.
  - Trading Zone Score & Bias Fusion helper (`apply_live_force_to_trading_zone`).
  - Redis-backed async singleton (`live_orderflow_force_service`) with bounded LRU EMA cache.
"""

from __future__ import annotations

from collections import OrderedDict, deque
import json
import logging
import math
import time
from typing import Any, Deque, Dict, Iterable, List, Optional, Tuple

from app.services.pre_breakout_psychology_service import compute_live_flow_psychology

logger = logging.getLogger(__name__)


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def _offline_snapshot(now_ms: float) -> Dict[str, Any]:
    return {
        "aggressive_score": 0.0,
        "limit_score": 0.0,
        "net_score": 0.0,
        "raw_aggressive_score": 0.0,
        "raw_limit_score": 0.0,
        "agg_buy_pct": 50,
        "agg_sell_pct": 50,
        "limit_bid_pct": 50,
        "limit_ask_pct": 50,
        "agg_buy_usd": 0.0,
        "agg_sell_usd": 0.0,
        "limit_bid_usd": 0.0,
        "limit_ask_usd": 0.0,
        "trade_count": 0,
        "regime": "NEUTRAL",
        "dominance_side": "neutral",
        "strength": "weak",
        "is_absorption": False,
        "is_conflict": False,
        "source_status": "OFFLINE",
        "updated_at": int(now_ms),
        "psychology": None,
    }


def _parse_level(row: Any) -> Optional[Tuple[float, float]]:
    try:
        if isinstance(row, dict):
            px = float(row.get("price", 0.0) or 0.0)
            sz = float(row.get("size", row.get("amount", row.get("qty", 0.0))) or 0.0)
        elif isinstance(row, (list, tuple)) and len(row) >= 2:
            px = float(row[0])
            sz = float(row[1])
        else:
            return None
        if math.isfinite(px) and math.isfinite(sz) and px > 0.0 and sz > 0.0:
            return px, sz
    except (TypeError, ValueError, IndexError):
        return None
    return None


def _parse_trade(row: Any) -> Optional[Tuple[float, float, str, float]]:
    if not isinstance(row, dict):
        return None
    try:
        px = float(row.get("price", 0.0) or 0.0)
        qty = float(row.get("qty", row.get("amount", row.get("size", 0.0))) or 0.0)
        raw_ts = row.get("timestampMs", row.get("timestamp", row.get("ts", row.get("time", 0))))
        ts_val = float(raw_ts or 0.0)
        if ts_val > 0.0 and ts_val < 1e11:
            ts_val *= 1000.0

        raw_side = str(row.get("side", "") or "").strip().lower()
        if raw_side in ("buy", "bid", "long"):
            side = "buy"
        elif raw_side in ("sell", "ask", "short"):
            side = "sell"
        elif "isBuyerMaker" in row or "m" in row:
            is_maker_buyer = bool(row.get("isBuyerMaker", row.get("m", False)))
            side = "sell" if is_maker_buyer else "buy"
        else:
            return None

        if math.isfinite(px) and math.isfinite(qty) and math.isfinite(ts_val) and px > 0.0 and qty > 0.0 and ts_val > 0.0:
            return px, qty, side, ts_val
    except (TypeError, ValueError):
        return None
    return None


def compute_live_orderflow_force(
    trades: Optional[Iterable[Any]],
    current_price: float,
    bids: Optional[Iterable[Any]],
    asks: Optional[Iterable[Any]],
    atr: Optional[float] = None,
    now_ms: Optional[float] = None,
    window_sec: float = 20.0,
    agg_weight: float = 0.60,
    limit_weight: float = 0.40,
    prev_snapshot: Optional[Dict[str, Any]] = None,
    ema_alpha: float = 0.28,
    depth_history: Optional[Iterable[Dict[str, Any]]] = None,
    zone_context: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Pure normalized Limit + Aggressive Trader Dominance Force computation.
    Returns structured dict with scores (-100..+100), splits, USD volumes, and regime.
    """
    now = float(now_ms) if now_ms is not None else time.time() * 1000.0
    win_sec = max(1.0, float(window_sec or 20.0))
    cutoff_ms = now - win_sec * 1000.0

    # 1. Aggressive Force (rolling time-decayed market-order flow)
    weighted_buy = 0.0
    weighted_sell = 0.0
    agg_buy_usd = 0.0
    agg_sell_usd = 0.0
    trade_count = 0
    latest_trade_px = 0.0

    for row in trades or []:
        parsed = _parse_trade(row)
        if not parsed:
            continue
        px, qty, side, ts_ms = parsed
        if ts_ms < cutoff_ms:
            continue
        age_sec = max(0.0, (now - ts_ms) / 1000.0)
        decay = math.exp(-age_sec / 12.0)
        notional = px * qty
        w_notional = notional * decay
        if side == "buy":
            weighted_buy += w_notional
            agg_buy_usd += notional
        else:
            weighted_sell += w_notional
            agg_sell_usd += notional
        trade_count += 1
        latest_trade_px = px

    agg_total = weighted_buy + weighted_sell
    sample_damp = (trade_count / (trade_count + 4.0)) if trade_count > 0 else 0.0
    raw_agg = (
        _clamp(((weighted_buy - weighted_sell) / agg_total) * 100.0 * sample_damp, -100.0, 100.0)
        if agg_total > 0.0
        else 0.0
    )

    # 2. Limit Force (adaptive distance-weighted L2 resting liquidity)
    parsed_bids: List[Tuple[float, float]] = []
    parsed_asks: List[Tuple[float, float]] = []
    for row in bids or []:
        lvl = _parse_level(row)
        if lvl:
            parsed_bids.append(lvl)
    for row in asks or []:
        lvl = _parse_level(row)
        if lvl:
            parsed_asks.append(lvl)

    ref_price = float(current_price or 0.0)
    if ref_price <= 0.0:
        best_bid = max((p for p, _ in parsed_bids), default=0.0)
        best_ask = min((p for p, _ in parsed_asks), default=0.0)
        if best_bid > 0.0 and best_ask > 0.0:
            ref_price = (best_bid + best_ask) / 2.0
        elif latest_trade_px > 0.0:
            ref_price = latest_trade_px

    weighted_bid = 0.0
    weighted_ask = 0.0
    limit_bid_usd = 0.0
    limit_ask_usd = 0.0

    if ref_price > 0.0 and (parsed_bids or parsed_asks):
        if atr is not None and math.isfinite(float(atr)) and float(atr) > 0.0:
            band_pct = _clamp((float(atr) / ref_price) * 2.5, 0.0025, 0.015)
        else:
            band_pct = 0.005
        max_dist = band_pct * 2.5
        decay_scale = max(band_pct * 0.35, 1e-6)
        bid_ceiling = ref_price * 1.0005
        ask_floor = ref_price * 0.9995

        for px, sz in parsed_bids:
            if px > bid_ceiling:
                continue
            dist_pct = abs(px - ref_price) / ref_price
            if dist_pct > max_dist:
                continue
            notional = px * sz
            w = 1.0 / (1.0 + (dist_pct / decay_scale) ** 2)
            weighted_bid += notional * w
            if dist_pct <= band_pct:
                limit_bid_usd += notional

        for px, sz in parsed_asks:
            if px < ask_floor:
                continue
            dist_pct = abs(px - ref_price) / ref_price
            if dist_pct > max_dist:
                continue
            notional = px * sz
            w = 1.0 / (1.0 + (dist_pct / decay_scale) ** 2)
            weighted_ask += notional * w
            if dist_pct <= band_pct:
                limit_ask_usd += notional

    limit_total = weighted_bid + weighted_ask
    raw_limit = (
        _clamp(((weighted_bid - weighted_ask) / limit_total) * 100.0, -100.0, 100.0)
        if limit_total > 0.0
        else 0.0
    )

    # 3. Source status & combined force + EMA smoothing
    has_agg = trade_count > 0 and agg_total > 0.0
    has_limit = limit_total > 0.0
    if has_agg and has_limit:
        source_status = "FULL"
        raw_net = _clamp(agg_weight * raw_agg + limit_weight * raw_limit, -100.0, 100.0)
    elif has_agg:
        source_status = "AGG_ONLY"
        raw_net = _clamp(raw_agg * 0.78, -100.0, 100.0)
    elif has_limit:
        source_status = "LMT_ONLY"
        raw_net = _clamp(raw_limit * 0.72, -100.0, 100.0)
    else:
        return _offline_snapshot(now)

    use_ema = (
        isinstance(prev_snapshot, dict)
        and prev_snapshot.get("source_status") not in (None, "OFFLINE")
    )
    if use_ema:
        alpha = _clamp(float(ema_alpha or 0.28), 0.05, 1.0)
        prev_agg = float(prev_snapshot.get("aggressive_score", raw_agg))
        prev_lmt = float(prev_snapshot.get("limit_score", raw_limit))
        prev_net = float(prev_snapshot.get("net_score", raw_net))
        agg_score = _clamp(alpha * raw_agg + (1.0 - alpha) * prev_agg, -100.0, 100.0)
        limit_score = _clamp(alpha * raw_limit + (1.0 - alpha) * prev_lmt, -100.0, 100.0)
        net_score = _clamp(alpha * raw_net + (1.0 - alpha) * prev_net, -100.0, 100.0)
    else:
        agg_score = raw_agg
        limit_score = raw_limit
        net_score = raw_net

    agg_buy_pct = int(round(_clamp(50.0 + agg_score / 2.0, 0.0, 100.0)))
    agg_sell_pct = 100 - agg_buy_pct
    limit_bid_pct = int(round(_clamp(50.0 + limit_score / 2.0, 0.0, 100.0)))
    limit_ask_pct = 100 - limit_bid_pct

    # 4. Regime, Absorption & Conflict classification (exact parity with liveOrderFlowForce.ts)
    is_absorption = False
    is_conflict = False
    dominance_side = "neutral"
    strength = "weak"
    regime = "NEUTRAL"

    if source_status == "FULL" and agg_score <= -20.0 and limit_score >= 22.0:
        regime = "ABSORPTION_BULL"
        is_absorption = True
        is_conflict = True
        dominance_side = "buyers" if net_score >= 8.0 else ("sellers" if net_score <= -8.0 else "buyers")
        strength = "strong" if abs(agg_score - limit_score) >= 55.0 else "moderate"
    elif source_status == "FULL" and agg_score >= 20.0 and limit_score <= -22.0:
        regime = "ABSORPTION_BEAR"
        is_absorption = True
        is_conflict = True
        dominance_side = "buyers" if net_score >= 8.0 else ("sellers" if net_score <= -8.0 else "sellers")
        strength = "strong" if abs(agg_score - limit_score) >= 55.0 else "moderate"
    elif source_status == "FULL" and (agg_score * limit_score < 0.0) and abs(agg_score - limit_score) >= 45.0:
        regime = "CONFLICT"
        is_absorption = False
        is_conflict = True
        dominance_side = "buyers" if net_score >= 8.0 else ("sellers" if net_score <= -8.0 else "neutral")
        strength = "moderate"
    elif net_score >= 30.0 and (source_status != "FULL" or (agg_score >= 10.0 and limit_score >= 10.0)):
        regime = "STRONG_BUYERS"
        dominance_side = "buyers"
        strength = "strong"
    elif net_score >= 10.0:
        regime = "BUYERS"
        dominance_side = "buyers"
        strength = "moderate"
    elif net_score <= -30.0 and (source_status != "FULL" or (agg_score <= -10.0 and limit_score <= -10.0)):
        regime = "STRONG_SELLERS"
        dominance_side = "sellers"
        strength = "strong"
    elif net_score <= -10.0:
        regime = "SELLERS"
        dominance_side = "sellers"
        strength = "moderate"
    else:
        regime = "NEUTRAL"
        dominance_side = "neutral"
        strength = "weak"

    psychology = compute_live_flow_psychology(
        trades=trades,
        now_ms=now,
        current_price=ref_price,
        aggressive_score=agg_score,
        limit_score=limit_score,
        net_score=net_score,
        regime=regime,
        source_status=source_status,
        limit_bid_usd=limit_bid_usd,
        limit_ask_usd=limit_ask_usd,
        depth_history=depth_history,
        zone_context=zone_context,
    )

    return {
        "aggressive_score": round(agg_score, 2),
        "limit_score": round(limit_score, 2),
        "net_score": round(net_score, 2),
        "raw_aggressive_score": round(raw_agg, 2),
        "raw_limit_score": round(raw_limit, 2),
        "agg_buy_pct": agg_buy_pct,
        "agg_sell_pct": agg_sell_pct,
        "limit_bid_pct": limit_bid_pct,
        "limit_ask_pct": limit_ask_pct,
        "agg_buy_usd": round(agg_buy_usd, 2),
        "agg_sell_usd": round(agg_sell_usd, 2),
        "limit_bid_usd": round(limit_bid_usd, 2),
        "limit_ask_usd": round(limit_ask_usd, 2),
        "trade_count": trade_count,
        "regime": regime,
        "dominance_side": dominance_side,
        "strength": strength,
        "is_absorption": is_absorption,
        "is_conflict": is_conflict,
        "source_status": source_status,
        "updated_at": int(now),
        "psychology": psychology,
    }


def apply_live_force_to_trading_zone(
    result: Dict[str, Any],
    live_force: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Fuse Real-Time Limit + Aggressive Trader Dominance Force into a TradingZone result dict.
    Exact boost/penalty parity with `frontend/src/utils/tradingZoneOrderFlowFusion.ts`.
    """
    if not result or not isinstance(result, dict):
        return result
    if not live_force or not isinstance(live_force, dict) or live_force.get("source_status") == "OFFLINE":
        return result

    state = str(result.get("state", "CONSOLIDATING"))
    regime = str(live_force.get("regime", "NEUTRAL"))
    net_score = float(live_force.get("net_score", 0.0) or 0.0)

    score_adj = 0
    bias_adj = 0

    if state in ("BREAKOUT_CONFIRMED", "TESTING_UPPER"):
        if regime == "STRONG_BUYERS":
            score_adj, bias_adj = 8, 6
        elif regime == "BUYERS":
            score_adj, bias_adj = 4, 3
        elif regime == "ABSORPTION_BEAR":
            score_adj, bias_adj = -12, -6
        elif regime == "STRONG_SELLERS":
            score_adj, bias_adj = -10, -6
        elif regime == "SELLERS":
            score_adj, bias_adj = -6, -3
        elif regime == "CONFLICT":
            score_adj, bias_adj = -4, 0
    elif state in ("BREAKDOWN_CONFIRMED", "TESTING_LOWER"):
        if regime == "STRONG_SELLERS":
            score_adj, bias_adj = 8, -6
        elif regime == "SELLERS":
            score_adj, bias_adj = 4, -3
        elif regime == "ABSORPTION_BULL":
            score_adj, bias_adj = -12, 6
        elif regime == "STRONG_BUYERS":
            score_adj, bias_adj = -10, 6
        elif regime == "BUYERS":
            score_adj, bias_adj = -6, 3
        elif regime == "CONFLICT":
            score_adj, bias_adj = -4, 0
    elif state == "FAKEOUT_BULL_TRAP":
        if regime in ("STRONG_SELLERS", "ABSORPTION_BEAR"):
            score_adj, bias_adj = 6, -4
        elif regime == "STRONG_BUYERS":
            score_adj, bias_adj = -6, 0
    elif state == "FAKEOUT_BEAR_TRAP":
        if regime in ("STRONG_BUYERS", "ABSORPTION_BULL"):
            score_adj, bias_adj = 6, 4
        elif regime == "STRONG_SELLERS":
            score_adj, bias_adj = -6, 0
    else:
        bias_adj = int(_clamp(round(net_score * 0.06), -5, 5))

    # Subtle v2 candle psychology boost/warning parity with tradingZoneOrderFlowFusion.ts
    psych = live_force.get("psychology") if isinstance(live_force.get("psychology"), dict) else None
    if psych:
        p_state = str(psych.get("psychology_state", "BALANCED"))
        if state in ("BREAKOUT_CONFIRMED", "TESTING_UPPER"):
            if p_state in ("IGNITION_BULL", "TRAPPED_SELLERS"):
                score_adj += 3
            elif p_state == "FADING_BULL":
                score_adj -= 4
        elif state in ("BREAKDOWN_CONFIRMED", "TESTING_LOWER"):
            if p_state in ("IGNITION_BEAR", "TRAPPED_BUYERS"):
                score_adj += 3
            elif p_state == "FADING_BEAR":
                score_adj -= 4

    base_conf = int(result.get("confirmation_score", 0) or 0)
    if score_adj != 0:
        next_conf = int(round(_clamp(base_conf + score_adj, 25, 99)))
    else:
        next_conf = base_conf

    base_bias = int(result.get("bias_pct", 50) or 50)
    next_bias = int(round(_clamp(base_bias + bias_adj, 5, 95)))
    next_bias_dir = "bullish" if next_bias >= 56 else ("bearish" if next_bias <= 44 else "neutral")

    updated = dict(result)
    updated["confirmation_score"] = next_conf
    updated["bias_pct"] = next_bias
    updated["bias_direction"] = next_bias_dir
    updated["live_orderflow_force"] = {
        **live_force,
        "score_adj": score_adj,
        "bias_adj": bias_adj,
    }

    # Sync fresh latest_event confidence if event occurred on the evaluated bar
    latest_ev = updated.get("latest_event")
    calc_bar = int(updated.get("calculated_at_bar", -1) or -1)
    if isinstance(latest_ev, dict) and score_adj != 0 and int(latest_ev.get("bar_index", -999)) == calc_bar:
        ev_copy = dict(latest_ev)
        ev_base_conf = int(ev_copy.get("confidence", base_conf) or base_conf)
        ev_copy["confidence"] = int(round(_clamp(ev_base_conf + score_adj, 25, 99)))
        updated["latest_event"] = ev_copy
        events = list(updated.get("events") or [])
        if events and isinstance(events[-1], dict) and events[-1].get("bar_index") == calc_bar:
            events[-1] = ev_copy
            updated["events"] = events

    return updated


class LiveOrderFlowForceService:
    """
    Redis-backed async service computing real-time Limit + Aggressive Force per symbol
    with a bounded LRU cache of previous snapshots for smooth EMA parity.
    """

    def __init__(self, max_symbols: int = 200):
        self._max_symbols = max(16, int(max_symbols))
        self._prev_snapshots: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        self._depth_histories: "OrderedDict[str, Deque[Dict[str, Any]]]" = OrderedDict()

    def _get_prev(self, key: str) -> Optional[Dict[str, Any]]:
        snap = self._prev_snapshots.get(key)
        if snap is not None:
            self._prev_snapshots.move_to_end(key)
        return snap

    def _set_prev(self, key: str, snap: Dict[str, Any]) -> None:
        self._prev_snapshots[key] = snap
        self._prev_snapshots.move_to_end(key)
        while len(self._prev_snapshots) > self._max_symbols:
            evicted_key, _ = self._prev_snapshots.popitem(last=False)
            self._depth_histories.pop(evicted_key, None)

    def _get_depth_history(self, key: str, now_ms: float) -> List[Dict[str, Any]]:
        hist = self._depth_histories.get(key)
        if hist is None:
            return []
        self._depth_histories.move_to_end(key)
        # Keep rolling 12s window so 4s..10s baseline stays fresh
        cutoff = now_ms - 12_000.0
        while hist and float(hist[0].get("timestamp_ms", 0.0)) < cutoff:
            hist.popleft()
        return list(hist)

    def _append_depth_history(self, key: str, sample: Dict[str, Any]) -> None:
        hist = self._depth_histories.get(key)
        if hist is None:
            hist = deque(maxlen=24)
            self._depth_histories[key] = hist
        else:
            self._depth_histories.move_to_end(key)
        if not hist or (sample["timestamp_ms"] - float(hist[-1].get("timestamp_ms", 0.0))) >= 250.0:
            hist.append(sample)
        while len(self._depth_histories) > self._max_symbols:
            self._depth_histories.popitem(last=False)

    async def compute_for_symbol(
        self,
        exchange_id: str,
        symbol: str,
        current_price: float = 0.0,
        fallback_orderbook: Optional[Dict[str, Any]] = None,
        atr: Optional[float] = None,
        zone_context: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        now_ms = time.time() * 1000.0
        norm_sym = str(symbol or "").strip().upper()
        if not norm_sym:
            return _offline_snapshot(now_ms)

        try:
            from app.services.market_depth_service import market_depth_service
            from app.core.redis import redis_manager

            base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
            ob_sym = norm_sym.replace("/", "_") if base_ex == "oanda" else norm_sym
            redis = redis_manager.get_redis()
        except Exception as e:
            logger.debug(f"[LiveForce] Setup skipped for {exchange_id}:{norm_sym}: {e}")
            base_ex = str(exchange_id or "binance").strip().lower()
            internal_ex = base_ex
            ob_sym = norm_sym
            redis = None

        trades: List[Dict[str, Any]] = []
        bids: List[Any] = []
        asks: List[Any] = []
        used_redis_ob = False

        if redis is not None:
            trade_key = f"recent_trades:{internal_ex}:{norm_sym}"
            ob_key = f"latest_orderbook:{internal_ex}:{ob_sym}"
            try:
                raw_trades = await redis.lrange(trade_key, -300, -1)
                for raw_item in raw_trades or []:
                    try:
                        s = raw_item.decode("utf-8", errors="ignore") if isinstance(raw_item, (bytes, bytearray)) else str(raw_item)
                        parsed = json.loads(s)
                        if isinstance(parsed, dict):
                            trades.append(parsed)
                    except Exception:
                        continue
            except Exception as e:
                logger.debug(f"[LiveForce] Redis trades read failed for {trade_key}: {e}")

            try:
                raw_ob = await redis.get(ob_key)
                if raw_ob:
                    s_ob = raw_ob.decode("utf-8", errors="ignore") if isinstance(raw_ob, (bytes, bytearray)) else str(raw_ob)
                    ob_data = json.loads(s_ob)
                    if isinstance(ob_data, dict):
                        raw_ts = ob_data.get("ts") or ob_data.get("timestamp")
                        ob_ts_ms = 0.0
                        if raw_ts is not None:
                            try:
                                raw_ts_f = float(raw_ts)
                                ob_ts_ms = raw_ts_f * 1000.0 if raw_ts_f < 1e11 else raw_ts_f
                            except (TypeError, ValueError):
                                ob_ts_ms = 0.0
                        # Use Redis OB only if fresh (<=15s old) or timestamp absent with non-empty book
                        is_fresh = (ob_ts_ms <= 0.0) or ((now_ms - ob_ts_ms) <= 15_000.0)
                        r_bids = ob_data.get("bids") or []
                        r_asks = ob_data.get("asks") or []
                        if is_fresh and (r_bids or r_asks):
                            bids = r_bids
                            asks = r_asks
                            used_redis_ob = True
            except Exception as e:
                logger.debug(f"[LiveForce] Redis orderbook read failed for {ob_key}: {e}")

        if not used_redis_ob and isinstance(fallback_orderbook, dict):
            bids = fallback_orderbook.get("bids") or []
            asks = fallback_orderbook.get("asks") or []

        cache_key = f"{internal_ex}:{norm_sym}"
        prev = self._get_prev(cache_key)
        # Drop stale EMA state older than 60s so re-activated symbols seed cleanly
        if prev is not None and (now_ms - float(prev.get("updated_at", 0) or 0)) > 60_000.0:
            prev = None
        depth_hist = self._get_depth_history(cache_key, now_ms)

        snapshot = compute_live_orderflow_force(
            trades=trades,
            current_price=current_price,
            bids=bids,
            asks=asks,
            atr=atr,
            now_ms=now_ms,
            prev_snapshot=prev,
            depth_history=depth_hist,
            zone_context=zone_context,
        )
        if snapshot.get("source_status") != "OFFLINE":
            self._set_prev(cache_key, snapshot)
            self._append_depth_history(
                cache_key,
                {
                    "timestamp_ms": now_ms,
                    "limit_bid_usd": snapshot.get("limit_bid_usd", 0.0),
                    "limit_ask_usd": snapshot.get("limit_ask_usd", 0.0),
                    "current_price": float(current_price or 0.0),
                    "net_score": snapshot.get("net_score", 0.0),
                },
            )
        return snapshot


live_orderflow_force_service = LiveOrderFlowForceService()

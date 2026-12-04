import asyncio
import logging
import math
from typing import Any, Dict, List, Optional, Tuple

from app.helpers.candle_time import align_candle_bucket_sec, timeframe_to_seconds
from app.services.footprint_recorder import footprint_recorder
from app.services.market_depth_service import market_depth_service
from app.services.orderflow_cvd_service import orderflow_cvd_service

logger = logging.getLogger(__name__)


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        num = float(val)
        return num if math.isfinite(num) else default
    except (TypeError, ValueError):
        return default


def _norm_ts_sec(raw: Any) -> int:
    val = _safe_float(raw)
    if val <= 0:
        return 0
    return int(val // 1000) if val > 1e11 else int(val)


def _find_swing_pivots(
    bars: List[Dict[str, float]],
    pivot_len: int,
    kind: str,
) -> List[int]:
    """
    Finds confirmed local swing highs or swing lows across aligned OHLCV+CVD bars.
    Allows small right-edge confirmation (min 2 bars) for timely signals on recent swings.
    """
    n = len(bars)
    if n < pivot_len + 3:
        return []

    pivots: List[int] = []
    key = "high" if kind == "high" else "low"

    for i in range(pivot_len, n - 2):
        val = bars[i][key]
        left_ok = all(
            (bars[j][key] <= val if kind == "high" else bars[j][key] >= val)
            for j in range(i - pivot_len, i)
        )
        if not left_ok:
            continue
        right_end = min(n, i + pivot_len + 1)
        right_ok = all(
            (bars[j][key] < val if kind == "high" else bars[j][key] > val)
            for j in range(i + 1, right_end)
        )
        if right_ok:
            pivots.append(i)

    return pivots


def _score_swing_divergence(
    px1: float,
    px2: float,
    cvd1: float,
    cvd2: float,
    cvd_span: float,
    bar_gap: int,
    is_hidden: bool,
) -> int:
    px_pct = abs(px2 - px1) / max(abs(px1), 1e-12) * 100.0
    cvd_diff = abs(cvd2 - cvd1) / max(cvd_span, 1e-9)
    gap_bonus = 10.0 if 3 <= bar_gap <= 28 else 4.0
    raw = 42.0 + min(26.0, px_pct * 22.0) + min(28.0, cvd_diff * 75.0) + gap_bonus
    if is_hidden:
        raw -= 5.0
    return int(max(35, min(98, round(raw))))


def _detect_swing_divergences(
    bars: List[Dict[str, float]],
    pivot_len: int,
    include_hidden: bool,
) -> List[Dict[str, Any]]:
    if len(bars) < 10:
        return []

    cvd_vals = [b["cvd"] for b in bars]
    cvd_span = max(max(cvd_vals) - min(cvd_vals), 1e-9)
    signals: List[Dict[str, Any]] = []

    high_pivots = _find_swing_pivots(bars, pivot_len, "high")
    for idx in range(1, len(high_pivots)):
        i1 = high_pivots[idx - 1]
        i2 = high_pivots[idx]
        gap = i2 - i1
        if gap < 2 or gap > 45:
            continue
        b1, b2 = bars[i1], bars[i2]
        px1, px2 = b1["high"], b2["high"]
        c1, c2 = b1["cvd"], b2["cvd"]

        if px2 > px1 and c2 < c1 - cvd_span * 0.015:
            strength = _score_swing_divergence(px1, px2, c1, c2, cvd_span, gap, is_hidden=False)
            signals.append({
                "time": int(b2["time"]),
                "price": px2,
                "type": "bearish",
                "kind": "regular_bearish",
                "label": "BEAR DIV",
                "message": f"Regular Bearish Swing Divergence (Price HH vs CVD LH, {strength}%)",
                "strength": strength,
                "candle_delta": round(b2["delta"], 4),
                "cvd": round(c2, 4),
                "pivot1_time": int(b1["time"]),
                "pivot1_price": px1,
                "pivot1_cvd": round(c1, 4),
                "pivot2_time": int(b2["time"]),
                "pivot2_price": px2,
                "pivot2_cvd": round(c2, 4),
            })
        elif include_hidden and px2 < px1 and c2 > c1 + cvd_span * 0.015:
            strength = _score_swing_divergence(px1, px2, c1, c2, cvd_span, gap, is_hidden=True)
            signals.append({
                "time": int(b2["time"]),
                "price": px2,
                "type": "bearish",
                "kind": "hidden_bearish",
                "label": "HID BEAR",
                "message": f"Hidden Bearish Absorption (Price LH vs CVD HH, {strength}%)",
                "strength": strength,
                "candle_delta": round(b2["delta"], 4),
                "cvd": round(c2, 4),
                "pivot1_time": int(b1["time"]),
                "pivot1_price": px1,
                "pivot1_cvd": round(c1, 4),
                "pivot2_time": int(b2["time"]),
                "pivot2_price": px2,
                "pivot2_cvd": round(c2, 4),
            })

    low_pivots = _find_swing_pivots(bars, pivot_len, "low")
    for idx in range(1, len(low_pivots)):
        i1 = low_pivots[idx - 1]
        i2 = low_pivots[idx]
        gap = i2 - i1
        if gap < 2 or gap > 45:
            continue
        b1, b2 = bars[i1], bars[i2]
        px1, px2 = b1["low"], b2["low"]
        c1, c2 = b1["cvd"], b2["cvd"]

        if px2 < px1 and c2 > c1 + cvd_span * 0.015:
            strength = _score_swing_divergence(px1, px2, c1, c2, cvd_span, gap, is_hidden=False)
            signals.append({
                "time": int(b2["time"]),
                "price": px2,
                "type": "bullish",
                "kind": "regular_bullish",
                "label": "BULL DIV",
                "message": f"Regular Bullish Swing Divergence (Price LL vs CVD HL, {strength}%)",
                "strength": strength,
                "candle_delta": round(b2["delta"], 4),
                "cvd": round(c2, 4),
                "pivot1_time": int(b1["time"]),
                "pivot1_price": px1,
                "pivot1_cvd": round(c1, 4),
                "pivot2_time": int(b2["time"]),
                "pivot2_price": px2,
                "pivot2_cvd": round(c2, 4),
            })
        elif include_hidden and px2 > px1 and c2 < c1 - cvd_span * 0.015:
            strength = _score_swing_divergence(px1, px2, c1, c2, cvd_span, gap, is_hidden=True)
            signals.append({
                "time": int(b2["time"]),
                "price": px2,
                "type": "bullish",
                "kind": "hidden_bullish",
                "label": "HID BULL",
                "message": f"Hidden Bullish Absorption (Price HL vs CVD LL, {strength}%)",
                "strength": strength,
                "candle_delta": round(b2["delta"], 4),
                "cvd": round(c2, 4),
                "pivot1_time": int(b1["time"]),
                "pivot1_price": px1,
                "pivot1_cvd": round(c1, 4),
                "pivot2_time": int(b2["time"]),
                "pivot2_price": px2,
                "pivot2_cvd": round(c2, 4),
            })

    return signals


def _detect_candle_exhaustion_divergences(
    bars: List[Dict[str, float]],
    min_delta_ratio: float = 0.08,
) -> List[Dict[str, Any]]:
    """
    Detects per-candle institutional absorption / exhaustion divergences:
    - Green candle closing up with meaningfully negative candle Delta (limit sell absorption / buyer exhaustion).
    - Red candle closing down with meaningfully positive candle Delta (limit buy absorption / seller exhaustion).
    """
    if not bars:
        return []

    vols = [b["volume"] for b in bars if b["volume"] > 0]
    avg_vol = sum(vols) / len(vols) if vols else 0.0
    signals: List[Dict[str, Any]] = []

    for b in bars:
        vol = b["volume"]
        if vol <= 0 or (avg_vol > 0 and vol < avg_vol * 0.35):
            continue
        rng = b["high"] - b["low"]
        if rng <= 0:
            continue
        body_pct = abs(b["close"] - b["open"]) / max(b["open"], 1e-12)
        if body_pct < 0.00015 and abs(b["close"] - b["open"]) < rng * 0.15:
            continue

        delta = b["delta"]
        delta_ratio = abs(delta) / vol
        if delta_ratio < min_delta_ratio:
            continue

        vol_boost = min(20.0, (vol / max(avg_vol, 1e-9)) * 10.0) if avg_vol > 0 else 8.0
        strength = int(max(40, min(96, round(42.0 + min(34.0, delta_ratio * 110.0) + vol_boost))))

        if b["close"] > b["open"] and delta < 0:
            signals.append({
                "time": int(b["time"]),
                "price": b["high"],
                "type": "bearish",
                "kind": "candle_bearish",
                "label": "EXH BEAR",
                "message": f"Bearish Candle Exhaustion (Up-bar w/ {delta_ratio * 100:.0f}% Neg Δ, {strength}%)",
                "strength": strength,
                "candle_delta": round(delta, 4),
                "cvd": round(b["cvd"], 4),
            })
        elif b["close"] < b["open"] and delta > 0:
            signals.append({
                "time": int(b["time"]),
                "price": b["low"],
                "type": "bullish",
                "kind": "candle_bullish",
                "label": "ABS BULL",
                "message": f"Bullish Candle Absorption (Down-bar w/ +{delta_ratio * 100:.0f}% Pos Δ, {strength}%)",
                "strength": strength,
                "candle_delta": round(delta, 4),
                "cvd": round(b["cvd"], 4),
            })

    return signals


class DeltaDivergenceService:
    """
    Institutional Multi-Source Price vs Delta/CVD Divergence Engine.
    Supports:
      - Swing Regular & Hidden Divergences with Pivot1 -> Pivot2 trendline coordinates.
      - Per-Candle Absorption & Exhaustion Divergences.
      - Footprint cluster delta + Binance taker_buy_volume + OHLCV fallback alignment.
    """

    async def _build_aligned_bars(
        self,
        norm_sym: str,
        exchange_id: str,
        base_ex: str,
        internal_ex: str,
        interval: str,
        candles_limit: int,
    ) -> Tuple[List[Dict[str, float]], str, bool]:
        # 1. Fetch recorded tick-level Footprint candles (returns {"candles": [...], ...})
        cleaned_fp: Dict[int, Dict[str, float]] = {}
        fp_candles: List[Any] = []
        try:
            fp_res = await footprint_recorder.get_footprint_candles(
                internal_ex,
                norm_sym,
                interval,
                limit=candles_limit,
            )
            if isinstance(fp_res, dict):
                raw_candles = fp_res.get("candles")
                fp_candles = raw_candles if isinstance(raw_candles, list) else []
            elif isinstance(fp_res, list):
                fp_candles = fp_res
        except Exception:
            fp_candles = []

        for c in fp_candles:
            if not isinstance(c, dict):
                continue
            t_sec = _norm_ts_sec(c.get("time"))
            hi = _safe_float(c.get("high"))
            lo = _safe_float(c.get("low"))
            op = _safe_float(c.get("open"), lo)
            cl = _safe_float(c.get("close"), hi)
            vol = max(0.0, _safe_float(c.get("totalVolume")))
            delta = _safe_float(c.get("totalDelta"))
            if t_sec <= 0 or hi <= 0 or lo <= 0 or cl <= 0:
                continue
            cleaned_fp[t_sec] = {
                "time": t_sec,
                "open": op if op > 0 else lo,
                "high": max(hi, lo),
                "low": min(hi, lo),
                "close": cl,
                "volume": vol,
                "delta": delta,
                "cvd": 0.0,
            }

        # Use pure footprint dataset when it already covers deep chart history
        if len(cleaned_fp) >= max(40, int(candles_limit * 0.6)):
            ordered = [cleaned_fp[k] for k in sorted(cleaned_fp.keys())]
            cum = 0.0
            for b in ordered:
                cum += b["delta"]
                b["cvd"] = cum
            return ordered, "footprint_clusters", True

        # 2. Fetch full-history CVD series + OHLCV in parallel, then overlay live footprint deltas
        cvd_task = orderflow_cvd_service.get_cvd_series(
            norm_sym,
            exchange_id,
            timeframe=interval,
            limit=candles_limit,
        )
        ohlcv_task = market_depth_service.fetch_ohlcv(
            norm_sym,
            exchange_id,
            interval,
            limit=candles_limit,
            include_patterns=False,
        )
        cvd_res, ohlcv = await asyncio.gather(cvd_task, ohlcv_task, return_exceptions=True)
        if not isinstance(cvd_res, dict):
            cvd_res = {}
        if not isinstance(ohlcv, list):
            ohlcv = []

        if not ohlcv:
            if len(cleaned_fp) >= 12:
                ordered = [cleaned_fp[k] for k in sorted(cleaned_fp.keys())]
                cum = 0.0
                for b in ordered:
                    cum += b["delta"]
                    b["cvd"] = cum
                return ordered, "footprint_clusters", True
            return [], "none", False

        cvd_by_time: Dict[int, Dict[str, float]] = {}
        raw_points = cvd_res.get("points")
        for pt in (raw_points if isinstance(raw_points, list) else []):
            if not isinstance(pt, dict):
                continue
            t_sec = _norm_ts_sec(pt.get("time"))
            if t_sec > 0:
                cvd_by_time[t_sec] = {
                    "delta": _safe_float(pt.get("delta")),
                    "cvd": _safe_float(pt.get("value")),
                }

        is_true_delta = bool(cvd_res.get("isTrueDelta", False)) or len(cleaned_fp) > 0
        source = (
            "footprint+taker_cvd"
            if (cleaned_fp and cvd_res.get("isTrueDelta"))
            else ("binance_taker_cvd" if cvd_res.get("isTrueDelta") else ("footprint+ohlcv" if cleaned_fp else "ohlcv_delta"))
        )

        bars_map: Dict[int, Dict[str, float]] = {}
        for c in ohlcv:
            if not isinstance(c, dict):
                continue
            t_sec = _norm_ts_sec(c.get("time"))
            hi = _safe_float(c.get("high"))
            lo = _safe_float(c.get("low"))
            op = _safe_float(c.get("open"), lo)
            cl = _safe_float(c.get("close"), hi)
            vol = max(0.0, _safe_float(c.get("volume")))
            if t_sec <= 0 or hi <= 0 or lo <= 0 or cl <= 0:
                continue
            real_hi = max(hi, lo)
            real_lo = min(hi, lo)

            fp_bar = cleaned_fp.get(t_sec)
            if fp_bar is not None:
                delta = fp_bar["delta"]
            else:
                pt = cvd_by_time.get(t_sec)
                if pt is not None:
                    delta = pt["delta"]
                else:
                    rng = real_hi - real_lo
                    buy_ratio = max(0.0, min(1.0, (cl - real_lo) / rng)) if rng > 0 else (0.55 if cl >= op else 0.45)
                    delta = vol * (2.0 * buy_ratio - 1.0)

            bars_map[t_sec] = {
                "time": t_sec,
                "open": op if op > 0 else real_lo,
                "high": real_hi,
                "low": real_lo,
                "close": cl,
                "volume": vol,
                "delta": delta,
                "cvd": 0.0,
            }

        for t_sec, fp_bar in cleaned_fp.items():
            if t_sec not in bars_map:
                bars_map[t_sec] = fp_bar

        ordered = [bars_map[k] for k in sorted(bars_map.keys())]
        cum = 0.0
        for b in ordered:
            cum += b["delta"]
            b["cvd"] = cum

        return ordered, source, is_true_delta

    async def detect_delta_divergence_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        interval: str = "5m",
        candles: int = 160,
        mode: str = "both",
        pivot_len: int = 5,
        include_hidden: bool = True,
        min_strength: int = 0,
        max_signals: int = 24,
    ) -> Dict[str, Any]:
        norm_sym = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        eff_interval = str(interval or "5m").strip() or "5m"
        eff_mode = str(mode or "both").strip().lower()
        if eff_mode not in ("swing", "candle", "both"):
            eff_mode = "both"
        eff_pivot = max(2, min(12, int(pivot_len or 5)))
        eff_candles = max(20, min(500, int(candles or 160)))
        eff_min_strength = max(0, min(95, int(min_strength or 0)))

        base_meta: Dict[str, Any] = {
            "symbol": norm_sym,
            "exchange": internal_ex,
            "interval": eff_interval,
            "mode": eff_mode,
            "pivot_len": eff_pivot,
            "include_hidden": bool(include_hidden),
            "min_strength": eff_min_strength,
            "source": "ohlcv_delta",
            "is_true_delta": False,
            "candle_count": 0,
            "total_signals": 0,
            "bullish_count": 0,
            "bearish_count": 0,
            "current_cvd": 0.0,
            "latest_signal": None,
            "supported": True,
            "reason": None,
        }

        if not norm_sym:
            base_meta["supported"] = False
            base_meta["reason"] = "Symbol is required."
            return {"rows": [], "meta": base_meta}

        if base_ex == "cme":
            base_meta["supported"] = False
            base_meta["reason"] = "Historical OHLCV/CVD feed not available for CME bridge."
            return {"rows": [], "meta": base_meta}

        try:
            bars, source, is_true_delta = await self._build_aligned_bars(
                norm_sym=norm_sym,
                exchange_id=exchange_id,
                base_ex=base_ex,
                internal_ex=internal_ex,
                interval=eff_interval,
                candles_limit=eff_candles,
            )

            if not bars:
                base_meta["reason"] = f"No candle/CVD history available for {norm_sym} ({eff_interval})."
                return {"rows": [], "meta": base_meta}

            signals: List[Dict[str, Any]] = []
            if eff_mode in ("swing", "both"):
                signals.extend(_detect_swing_divergences(bars, eff_pivot, include_hidden=include_hidden))
            if eff_mode in ("candle", "both"):
                signals.extend(_detect_candle_exhaustion_divergences(bars))

            # Filter by minimum strength & deduplicate by (time, type), keeping highest strength
            dedup: Dict[Tuple[int, str], Dict[str, Any]] = {}
            for sig in signals:
                if int(sig.get("strength", 0)) < eff_min_strength:
                    continue
                key = (int(sig["time"]), str(sig["type"]))
                prev = dedup.get(key)
                if prev is None or int(sig["strength"]) > int(prev["strength"]):
                    dedup[key] = sig

            ordered_signals = sorted(dedup.values(), key=lambda s: int(s["time"]))
            if max_signals > 0 and len(ordered_signals) > max_signals:
                ordered_signals = ordered_signals[-max_signals:]

            bull_cnt = sum(1 for s in ordered_signals if s["type"] == "bullish")
            bear_cnt = sum(1 for s in ordered_signals if s["type"] == "bearish")

            meta = {
                **base_meta,
                "source": source,
                "is_true_delta": is_true_delta,
                "candle_count": len(bars),
                "total_signals": len(ordered_signals),
                "bullish_count": bull_cnt,
                "bearish_count": bear_cnt,
                "current_cvd": round(bars[-1]["cvd"], 4),
                "latest_signal": ordered_signals[-1] if ordered_signals else None,
            }
            return {"rows": ordered_signals, "meta": meta}
        except Exception as e:
            logger.error(f"Error detecting delta divergence for {norm_sym}: {e}")
            base_meta["supported"] = False
            base_meta["reason"] = f"Delta divergence error: {str(e)}"
            return {"rows": [], "meta": base_meta}


delta_divergence_service = DeltaDivergenceService()

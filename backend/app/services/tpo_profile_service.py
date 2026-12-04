import logging
import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.helpers.candle_time import timeframe_to_seconds
from app.services.market_depth_service import market_depth_service

logger = logging.getLogger(__name__)

_PERIOD_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
_MAX_PROFILE_BUCKETS = 160
_VALID_SESSION_TZS = ("utc", "ny", "london", "asia")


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


def _snap_to_clean_step(raw_step: float) -> float:
    """Snap any positive step to 1 / 2 / 2.5 / 5 * 10^n across arbitrary asset scales."""
    if not math.isfinite(raw_step) or raw_step <= 0:
        return 0.5
    exp_val = math.floor(math.log10(raw_step))
    base = 10.0 ** exp_val
    ratio = raw_step / base
    if ratio < 1.4:
        nice = 1.0 * base
    elif ratio < 2.2:
        nice = 2.0 * base
    elif ratio < 3.5:
        nice = 2.5 * base
    elif ratio < 7.0:
        nice = 5.0 * base
    else:
        nice = 10.0 * base
    decimals = max(0, min(12, -exp_val + 2))
    return round(nice, decimals)


def compute_adaptive_tpo_step(
    ref_price: float,
    min_low: float,
    max_high: float,
    avg_range: float,
    tick_mult: float = 0.0,
    target_rows: int = 44,
) -> Tuple[float, int]:
    """
    Computes an adaptive, scale-safe TPO bucket size for any asset class:
    BTC ($100k), SOL ($150), PEPE ($0.000008), or EUR/USD (1.0850).
    Guarantees bounded bucket counts even on extreme flash-crash wicks.
    """
    safe_ref = ref_price if (math.isfinite(ref_price) and ref_price > 0) else 1.0
    total_span = max(
        max_high - min_low,
        avg_range if math.isfinite(avg_range) and avg_range > 0 else 0.0,
        safe_ref * 1e-4,
        1e-10,
    )
    atr_hint = (avg_range / 10.0) if (math.isfinite(avg_range) and avg_range > 0) else (total_span / target_rows)
    base_raw = max(total_span / max(12, target_rows), atr_hint)
    step = _snap_to_clean_step(base_raw)

    if math.isfinite(tick_mult) and tick_mult > 0:
        step = _snap_to_clean_step(step * min(25.0, tick_mult))

    if total_span / max(step, 1e-12) > _MAX_PROFILE_BUCKETS:
        step = _snap_to_clean_step(total_span / (_MAX_PROFILE_BUCKETS * 0.85))

    step = max(step, 1e-10)
    return step, _price_decimals(step)


def _period_label(idx: int) -> str:
    if 0 <= idx < len(_PERIOD_ALPHABET):
        return _PERIOD_ALPHABET[idx]
    return f"*{idx}"


def _session_anchor_offset_sec(session_tz: str) -> int:
    tz = str(session_tz or "utc").strip().lower()
    if tz == "london":
        return 8 * 3600
    if tz == "ny":
        return 13 * 3600 + 1800
    return 0


def _session_start_ts(ts_sec: int, offset_sec: int) -> int:
    shifted = ts_sec - offset_sec
    return ((shifted // 86400) * 86400) + offset_sec


def _resolve_period_sec(tf_sec: int) -> int:
    if tf_sec <= 5:
        return 30
    if tf_sec < 60:
        return 300
    if tf_sec < 1800:
        return 1800
    return tf_sec


def _clean_candles(klines: List[Dict[str, Any]]) -> List[Dict[str, float]]:
    dedup: Dict[int, Dict[str, float]] = {}
    for row in klines or []:
        if not isinstance(row, dict):
            continue
        raw_t = _safe_float(row.get("time"))
        t_sec = int(raw_t // 1000) if raw_t > 1e11 else int(raw_t)
        hi = _safe_float(row.get("high"))
        lo = _safe_float(row.get("low"))
        op = _safe_float(row.get("open"), lo)
        cl = _safe_float(row.get("close"), hi)
        vol = max(0.0, _safe_float(row.get("volume")))
        if t_sec <= 0 or hi <= 0 or lo <= 0 or cl <= 0:
            continue
        real_hi = max(hi, lo)
        real_lo = min(hi, lo)
        dedup[t_sec] = {
            "time": t_sec,
            "open": op if op > 0 else real_lo,
            "high": real_hi,
            "low": real_lo,
            "close": cl,
            "volume": vol,
        }
    return [dedup[k] for k in sorted(dedup.keys())]


def _compute_tpo_value_area(
    sorted_rows: List[Dict[str, Any]],
    poc_idx: int,
    total_tpo: int,
    pct: float = 0.70,
) -> Tuple[float, float, int, int]:
    """
    Standard CBOT Market Profile 70% Value Area expansion around POC.
    Compares adjacent pairs above and below to mirror institutional TPO rules.
    """
    n = len(sorted_rows)
    if n == 0 or total_tpo <= 0 or poc_idx < 0 or poc_idx >= n:
        return 0.0, 0.0, 0, 0

    target = total_tpo * max(0.1, min(0.95, pct))
    acc = int(sorted_rows[poc_idx]["count"])
    low_i = poc_idx
    high_i = poc_idx

    while acc < target and (low_i > 0 or high_i < n - 1):
        up_steps = 0
        up_sum = -1
        if high_i + 1 < n:
            up_sum = int(sorted_rows[high_i + 1]["count"])
            up_steps = 1
            if high_i + 2 < n:
                up_sum += int(sorted_rows[high_i + 2]["count"])
                up_steps = 2

        dn_steps = 0
        dn_sum = -1
        if low_i - 1 >= 0:
            dn_sum = int(sorted_rows[low_i - 1]["count"])
            dn_steps = 1
            if low_i - 2 >= 0:
                dn_sum += int(sorted_rows[low_i - 2]["count"])
                dn_steps = 2

        if up_sum >= dn_sum and up_steps > 0:
            for _ in range(up_steps):
                if high_i + 1 < n:
                    high_i += 1
                    acc += int(sorted_rows[high_i]["count"])
                    if acc >= target:
                        break
        elif dn_steps > 0:
            for _ in range(dn_steps):
                if low_i - 1 >= 0:
                    low_i -= 1
                    acc += int(sorted_rows[low_i]["count"])
                    if acc >= target:
                        break
        else:
            break

    return float(sorted_rows[high_i]["price"]), float(sorted_rows[low_i]["price"]), high_i, low_i


def _group_candles_to_periods(candles: List[Dict[str, float]], period_sec: int) -> List[Dict[str, Any]]:
    periods_map: Dict[int, Dict[str, Any]] = {}
    for c in candles:
        p_bucket = (int(c["time"]) // period_sec) * period_sec
        existing = periods_map.get(p_bucket)
        if existing is None:
            periods_map[p_bucket] = {
                "time": p_bucket,
                "open": c["open"],
                "high": c["high"],
                "low": c["low"],
                "close": c["close"],
                "volume": c["volume"],
            }
        else:
            if c["high"] > existing["high"]:
                existing["high"] = c["high"]
            if c["low"] < existing["low"]:
                existing["low"] = c["low"]
            existing["close"] = c["close"]
            existing["volume"] += c["volume"]
    return [periods_map[k] for k in sorted(periods_map.keys())]


def _build_profile_from_candles(
    candles: List[Dict[str, float]],
    tick_size: float,
    decimals: int,
    period_sec: int,
) -> Optional[Dict[str, Any]]:
    """Builds a complete TPO profile dictionary from a chronological list of candles."""
    periods = _group_candles_to_periods(candles, period_sec)
    if not periods:
        return None

    session_high = max(p["high"] for p in periods)
    session_low = min(p["low"] for p in periods)
    ib_periods = periods[:min(2, len(periods))]
    ibh_price = max(p["high"] for p in ib_periods)
    ibl_price = min(p["low"] for p in ib_periods)

    bucket_counts: Dict[int, int] = {}
    bucket_volumes: Dict[int, float] = {}
    bucket_letters: Dict[int, List[str]] = {}

    min_global_idx = math.floor((session_low / tick_size) + 1e-9)
    max_global_idx = math.floor((session_high / tick_size) + 1e-9)

    for p_idx, p in enumerate(periods):
        idx_low = max(min_global_idx, math.floor((p["low"] / tick_size) + 1e-9))
        idx_high = min(max_global_idx, math.floor((p["high"] / tick_size) + 1e-9))
        if idx_high < idx_low:
            idx_high = idx_low
        if idx_high - idx_low > _MAX_PROFILE_BUCKETS + 40:
            idx_high = idx_low + _MAX_PROFILE_BUCKETS + 40

        span_len = max(1, idx_high - idx_low + 1)
        vol_share = p["volume"] / span_len
        letter = _period_label(p_idx)

        for b_idx in range(idx_low, idx_high + 1):
            bucket_counts[b_idx] = bucket_counts.get(b_idx, 0) + 1
            bucket_volumes[b_idx] = bucket_volumes.get(b_idx, 0.0) + vol_share
            letters = bucket_letters.get(b_idx)
            if letters is None:
                bucket_letters[b_idx] = [letter]
            elif len(letters) < 32:
                letters.append(letter)

    if not bucket_counts:
        return None

    sorted_indices = sorted(bucket_counts.keys())
    rows: List[Dict[str, Any]] = []
    max_count = 0
    max_vol = -1.0
    vpoc_price = 0.0
    total_tpo = 0

    for b_idx in sorted_indices:
        cnt = int(bucket_counts[b_idx])
        px = round(b_idx * tick_size, decimals)
        vol = round(bucket_volumes.get(b_idx, 0.0), 6)
        if cnt > max_count:
            max_count = cnt
        if vol > max_vol:
            max_vol = vol
            vpoc_price = px
        total_tpo += cnt
        rows.append({
            "price": px,
            "count": cnt,
            "volume": vol,
            "letters": "".join(bucket_letters.get(b_idx, [])),
            "pct_of_max": 0.0,
            "in_value_area": False,
            "is_poc": False,
            "is_single_print": False,
        })

    midpoint = (session_low + session_high) * 0.5
    poc_idx = 0
    best_dist = float("inf")
    for i, r in enumerate(rows):
        if r["count"] == max_count:
            dist = abs(r["price"] - midpoint)
            if dist < best_dist:
                best_dist = dist
                poc_idx = i

    poc_price = float(rows[poc_idx]["price"])
    vah_price, val_price, va_high_i, va_low_i = _compute_tpo_value_area(rows, poc_idx, total_tpo, 0.70)

    single_print_count = 0
    for i, r in enumerate(rows):
        r["pct_of_max"] = round(r["count"] / max(1, max_count), 4)
        r["is_poc"] = i == poc_idx
        r["in_value_area"] = va_low_i <= i <= va_high_i
        is_sp = (0 < i < len(rows) - 1) and (r["count"] == 1)
        r["is_single_print"] = is_sp
        if is_sp:
            single_print_count += 1

    poor_high = rows[-1]["count"] >= 2 if rows else False
    poor_low = rows[0]["count"] >= 2 if rows else False

    total_span = max(session_high - session_low, tick_size, 1e-12)
    va_ratio = (vah_price - val_price) / total_span if vah_price > val_price else 1.0
    poc_pos = (poc_price - session_low) / total_span

    if len(rows) >= 12 and va_ratio < 0.38 and max_count <= max(3, int(len(periods) * 0.35)):
        shape = "Trend"
    elif poc_pos >= 0.64:
        shape = "P-Bullish"
    elif poc_pos <= 0.36:
        shape = "b-Bearish"
    else:
        shape = "D-Balanced"

    return {
        "rows": rows,
        "periods": periods,
        "poc_price": poc_price,
        "vpoc_price": vpoc_price,
        "vah_price": vah_price,
        "val_price": val_price,
        "ibh_price": round(ibh_price, decimals),
        "ibl_price": round(ibl_price, decimals),
        "session_high": round(session_high, decimals),
        "session_low": round(session_low, decimals),
        "open_price": round(periods[0]["open"], decimals),
        "close_price": round(periods[-1]["close"], decimals),
        "shape": shape,
        "single_print_count": single_print_count,
        "poor_high": poor_high,
        "poor_low": poor_low,
        "total_tpo": total_tpo,
        "period_count": len(periods),
        "candle_count": len(candles),
        "start_time": int(candles[0]["time"]),
        "end_time": int(candles[-1]["time"]),
    }


def _classify_va_migration_and_opening(
    current: Dict[str, Any],
    previous: Optional[Dict[str, Any]],
) -> Tuple[str, str]:
    if not previous:
        return "Neutral", "Open-Auction"

    cur_vah = float(current["vah_price"])
    cur_val = float(current["val_price"])
    prev_vah = float(previous["vah_price"])
    prev_val = float(previous["val_price"])

    if abs(cur_vah - prev_vah) < 1e-12 and abs(cur_val - prev_val) < 1e-12:
        va_mig = "Overlapping"
    elif cur_val > prev_vah:
        va_mig = "Higher"
    elif cur_vah < prev_val:
        va_mig = "Lower"
    elif cur_vah > prev_vah and cur_val < prev_val:
        va_mig = "Outside"
    elif cur_vah <= prev_vah and cur_val >= prev_val:
        va_mig = "Inside"
    elif cur_vah > prev_vah and cur_val >= prev_val:
        va_mig = "Higher"
    elif cur_val < prev_val and cur_vah <= prev_vah:
        va_mig = "Lower"
    else:
        va_mig = "Overlapping"

    p0 = current["periods"][0]
    op = float(p0["open"])
    hi = float(p0["high"])
    lo = float(p0["low"])
    cl = float(p0["close"])

    opened_above = op > prev_vah
    opened_below = op < prev_val
    if opened_above:
        if cl >= prev_vah and lo >= op - (hi - lo) * 0.25:
            opening_type = "Open-Drive"
        elif cl < prev_vah:
            opening_type = "Open-Rejection-Reverse"
        else:
            opening_type = "Open-Test-Drive"
    elif opened_below:
        if cl <= prev_val and hi <= op + (hi - lo) * 0.25:
            opening_type = "Open-Drive"
        elif cl > prev_val:
            opening_type = "Open-Rejection-Reverse"
        else:
            opening_type = "Open-Test-Drive"
    else:
        if (hi >= prev_vah or lo <= prev_val) and abs(cl - op) > (hi - lo) * 0.45:
            opening_type = "Open-Test-Drive"
        else:
            opening_type = "Open-Auction"

    return va_mig, opening_type


class TpoProfileService:
    """
    Institutional Time Price Opportunity (TPO) Market Profile Engine.
    - Scale-safe adaptive bucketing across Crypto ($100k BTC to $0.000008 PEPE) & Forex (EUR/USD).
    - Composite or Multi-Session Split Profiles with session anchors (UTC / NY / London / Asia).
    - Computes POC, VPOC, 70% Value Area (VAH/VAL), Initial Balance (IBH/IBL), Single Prints,
      Poor High/Low, Naked/Virgin POCs (nPOC), Value Area Migration, and Opening Type.
    """

    async def calculate_tpo_profile_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        interval: str = "5m",
        limit: int = 200,
        scope: str = "rolling",
        tick_mult: float = 0.0,
        mode: str = "composite",
        session_tz: str = "utc",
        sessions_count: int = 4,
        include_sessions: bool = True,
        include_naked_pocs: bool = True,
    ) -> Dict[str, Any]:
        norm_sym = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        eff_interval = str(interval or "5m").strip() or "5m"
        eff_scope = str(scope or "rolling").strip().lower()
        if eff_scope not in ("rolling", "session"):
            eff_scope = "rolling"

        eff_mode = str(mode or "composite").strip().lower()
        if eff_mode not in ("composite", "sessions"):
            eff_mode = "composite"
        if not include_sessions:
            eff_mode = "composite"

        eff_tz = str(session_tz or "utc").strip().lower()
        if eff_tz not in _VALID_SESSION_TZS:
            eff_tz = "utc"

        eff_sessions_count = max(2, min(5, int(sessions_count or 4)))

        base_meta: Dict[str, Any] = {
            "symbol": norm_sym,
            "exchange": internal_ex,
            "interval": eff_interval,
            "scope": eff_scope,
            "effective_scope": eff_scope,
            "mode": eff_mode,
            "session_tz": eff_tz,
            "tick_size": 0.0,
            "decimals": 2,
            "poc_price": 0.0,
            "vpoc_price": 0.0,
            "vah_price": 0.0,
            "val_price": 0.0,
            "ibh_price": 0.0,
            "ibl_price": 0.0,
            "session_high": 0.0,
            "session_low": 0.0,
            "open_price": 0.0,
            "close_price": 0.0,
            "shape": "D-Balanced",
            "va_migration": "Neutral",
            "opening_type": "Open-Auction",
            "single_print_count": 0,
            "poor_high": False,
            "poor_low": False,
            "total_tpo": 0,
            "period_count": 0,
            "period_sec": 1800,
            "candle_count": 0,
            "session_count": 0,
            "naked_pocs": [],
            "source": "ohlcv",
            "supported": True,
            "reason": None,
        }

        if not norm_sym:
            base_meta["supported"] = False
            base_meta["reason"] = "Symbol is required."
            return {"tick_size": 0.0, "tpo": [], "sessions": [], "meta": base_meta}

        if base_ex == "cme":
            base_meta["supported"] = False
            base_meta["reason"] = "Historical OHLCV feed not available for CME bridge in TPO."
            return {"tick_size": 0.0, "tpo": [], "sessions": [], "meta": base_meta}

        try:
            tf_sec = max(1, timeframe_to_seconds(eff_interval))
            period_sec = _resolve_period_sec(tf_sec)
            offset_sec = _session_anchor_offset_sec(eff_tz)

            eff_limit = max(20, min(1500, int(limit or 200)))
            if eff_mode == "sessions" or include_naked_pocs:
                bars_per_day = max(24, int(86400 // tf_sec))
                eff_limit = max(eff_limit, min(1500, bars_per_day * eff_sessions_count + 24))
            elif eff_scope == "session":
                eff_limit = max(eff_limit, min(1500, int(86400 // tf_sec) + 24))

            klines = await market_depth_service.fetch_ohlcv(
                norm_sym,
                exchange_id,
                eff_interval,
                eff_limit,
                include_patterns=False,
            )
            candles = _clean_candles(klines)
            if not candles:
                base_meta["reason"] = f"No OHLCV candles available for {norm_sym} ({eff_interval})."
                return {"tick_size": 0.0, "tpo": [], "sessions": [], "meta": base_meta}

            # Bucket candles into trading sessions for multi-session split, nPOC & VA migration
            session_buckets: Dict[int, List[Dict[str, float]]] = {}
            for c in candles:
                s_id = _session_start_ts(int(c["time"]), offset_sec)
                session_buckets.setdefault(s_id, []).append(c)

            sorted_s_ids = sorted(session_buckets.keys())
            recent_s_ids = sorted_s_ids[-eff_sessions_count:]

            # Determine active candles for the primary composite profile
            effective_scope = eff_scope
            if eff_scope == "session":
                latest_sid = sorted_s_ids[-1]
                session_bars = session_buckets.get(latest_sid, [])
                if len(session_bars) >= 4:
                    active_candles = session_bars
                else:
                    active_candles = candles[-min(len(candles), max(24, int(limit or 200))):]
                    effective_scope = "rolling_rollover"
            else:
                active_candles = candles[-min(len(candles), max(20, int(limit or 200))):]

            # Unified tick size calculation across relevant window
            grid_candles = (
                [c for sid in recent_s_ids for c in session_buckets[sid]]
                if eff_mode == "sessions" and len(recent_s_ids) > 1
                else active_candles
            )
            grid_periods = _group_candles_to_periods(grid_candles, period_sec)
            if not grid_periods:
                base_meta["reason"] = "Insufficient periods to build TPO profile."
                return {"tick_size": 0.0, "tpo": [], "sessions": [], "meta": base_meta}

            g_high = max(p["high"] for p in grid_periods)
            g_low = min(p["low"] for p in grid_periods)
            g_avg_range = sum((p["high"] - p["low"]) for p in grid_periods) / len(grid_periods)
            tick_size, decimals = compute_adaptive_tpo_step(
                ref_price=active_candles[-1]["close"],
                min_low=g_low,
                max_high=g_high,
                avg_range=g_avg_range,
                tick_mult=tick_mult,
            )

            primary_profile = _build_profile_from_candles(active_candles, tick_size, decimals, period_sec)
            if not primary_profile:
                return {"tick_size": tick_size, "tpo": [], "sessions": [], "meta": base_meta}

            # Build per-session split profiles when Pro features enabled
            session_profiles: List[Dict[str, Any]] = []
            naked_pocs: List[Dict[str, Any]] = []
            built_sessions_internal: List[Tuple[int, Dict[str, Any]]] = []

            if include_sessions or include_naked_pocs:
                for idx, sid in enumerate(recent_s_ids):
                    s_candles = session_buckets[sid]
                    if len(s_candles) < 2 and len(recent_s_ids) > 1:
                        continue
                    prof = _build_profile_from_candles(s_candles, tick_size, decimals, period_sec)
                    if prof:
                        built_sessions_internal.append((sid, prof))

                latest_sid_built = built_sessions_internal[-1][0] if built_sessions_internal else -1
                for i, (sid, prof) in enumerate(built_sessions_internal):
                    is_latest = sid == latest_sid_built
                    label = (
                        "Today"
                        if is_latest
                        else datetime.fromtimestamp(sid, tz=timezone.utc).strftime("%b %d")
                    )

                    # Naked POC check against all candles strictly after this session ends
                    is_naked = False
                    if include_naked_pocs and not is_latest:
                        poc_px = float(prof["poc_price"])
                        end_ts = int(prof["end_time"])
                        touched = any(
                            c["low"] - (tick_size * 0.25) <= poc_px <= c["high"] + (tick_size * 0.25)
                            for c in candles
                            if c["time"] > end_ts
                        )
                        if not touched:
                            is_naked = True
                            naked_pocs.append({
                                "price": poc_px,
                                "session_label": label,
                                "session_time": sid,
                                "start_time": prof["start_time"],
                                "end_time": end_ts,
                                "tested": False,
                            })

                    if eff_mode == "sessions":
                        session_profiles.append({
                            "session_id": sid,
                            "label": label,
                            "is_current": is_latest,
                            "start_time": prof["start_time"],
                            "end_time": prof["end_time"],
                            "poc_price": prof["poc_price"],
                            "vpoc_price": prof["vpoc_price"],
                            "vah_price": prof["vah_price"],
                            "val_price": prof["val_price"],
                            "ibh_price": prof["ibh_price"],
                            "ibl_price": prof["ibl_price"],
                            "session_high": prof["session_high"],
                            "session_low": prof["session_low"],
                            "open_price": prof["open_price"],
                            "close_price": prof["close_price"],
                            "shape": prof["shape"],
                            "poor_high": prof["poor_high"],
                            "poor_low": prof["poor_low"],
                            "single_print_count": prof["single_print_count"],
                            "period_count": prof["period_count"],
                            "is_naked_poc": is_naked,
                            "tpo": prof["rows"],
                        })

            # Compare latest two sessions for Value Area Migration & Opening Type
            va_migration = "Neutral"
            opening_type = "Open-Auction"
            if len(built_sessions_internal) >= 2:
                va_migration, opening_type = _classify_va_migration_and_opening(
                    built_sessions_internal[-1][1],
                    built_sessions_internal[-2][1],
                )

            # In split sessions mode, use latest session as summary meta while keeping full composite rows if requested
            summary = built_sessions_internal[-1][1] if (eff_mode == "sessions" and built_sessions_internal) else primary_profile

            meta: Dict[str, Any] = {
                **base_meta,
                "effective_scope": effective_scope,
                "tick_size": tick_size,
                "decimals": decimals,
                "poc_price": summary["poc_price"],
                "vpoc_price": summary["vpoc_price"],
                "vah_price": summary["vah_price"],
                "val_price": summary["val_price"],
                "ibh_price": summary["ibh_price"],
                "ibl_price": summary["ibl_price"],
                "session_high": summary["session_high"],
                "session_low": summary["session_low"],
                "open_price": summary["open_price"],
                "close_price": summary["close_price"],
                "shape": summary["shape"],
                "va_migration": va_migration,
                "opening_type": opening_type,
                "single_print_count": summary["single_print_count"],
                "poor_high": summary["poor_high"],
                "poor_low": summary["poor_low"],
                "total_tpo": summary["total_tpo"],
                "period_count": summary["period_count"],
                "period_sec": period_sec,
                "candle_count": summary["candle_count"],
                "session_count": len(session_profiles) if eff_mode == "sessions" else 1,
                "naked_pocs": naked_pocs,
            }

            return {
                "tick_size": tick_size,
                "tpo": primary_profile["rows"],
                "sessions": session_profiles,
                "meta": meta,
            }
        except Exception as e:
            logger.error(f"Error calculating TPO for {norm_sym} ({exchange_id} {eff_interval}): {e}")
            base_meta["supported"] = False
            base_meta["reason"] = f"TPO fetch error: {str(e)}"
            return {"tick_size": 0.0, "tpo": [], "sessions": [], "meta": base_meta}


tpo_profile_service = TpoProfileService()

"""
Modular Exness Execution Intelligence Overlay Engine (Module #2):
Combines Exness-exclusive HMR (High Margin Requirement) leverage cap windows,
Macro Economic Calendar High/Medium-Impact News shock envelopes,
Daily 21:00-22:00 UTC Rollover spread-spike markers, and Wednesday 3x Triple-Swap carry math.

Zero extra Exness REST load: reuses cached candles, cached WS HMR state, cached news feed,
and cached instrument conditions.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.forex.services.base_broker import (
    ForexCandle,
    ForexInstrumentSpec,
    HmrPeriodInfo,
    get_pip_size,
    to_canonical_pair,
    to_exness_symbol,
)
from app.forex.services.footprint_engine import get_timeframe_seconds
from app.forex.services.risk_guard import _parse_weekly_minutes

DEFAULT_ROLLOVER_UTC_HOUR = 21  # 21:00-22:00 UTC NY close rollover window

# Fallback quote-currency -> USD conversion factors when a live WS rate isn't cached yet
_QUOTE_TO_USD_FALLBACK: Dict[str, float] = {
    "USD": 1.0,
    "EUR": 1.08,
    "GBP": 1.27,
    "AUD": 0.65,
    "NZD": 0.60,
    "CHF": 1.13,
    "CAD": 0.72,
    "JPY": 1.0 / 150.0,
}


def _parse_iso_or_regular_utc(raw: str) -> Optional[datetime]:
    s = str(raw or "").strip()
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def _expand_periodic_hmr(
    period: HmrPeriodInfo,
    window_start: datetime,
    window_end: datetime,
) -> List[Tuple[datetime, datetime]]:
    """Expand weekly periodic HMR schedule (e.g. 'Fri, 18:00:00' -> 'Mon, 00:00:00') into UTC intervals."""
    start_m = _parse_weekly_minutes(period.start_time)
    end_m = _parse_weekly_minutes(period.end_time)
    if start_m is None or end_m is None:
        return []

    duration_m = (end_m - start_m) if end_m >= start_m else (10080 - start_m + end_m)
    if duration_m <= 0:
        return []

    # Start from Monday 00:00 UTC of the week containing window_start - 7d
    base_mon = (window_start - timedelta(days=window_start.weekday() + 7)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    intervals: List[Tuple[datetime, datetime]] = []
    cur_mon = base_mon
    while cur_mon <= window_end + timedelta(days=7):
        s_dt = cur_mon + timedelta(minutes=start_m)
        e_dt = s_dt + timedelta(minutes=duration_m)
        if e_dt >= window_start and s_dt <= window_end:
            intervals.append((s_dt, e_dt))
        cur_mon += timedelta(days=7)
    return intervals


def _estimate_swap_usd_per_lot(
    spec: Optional[ForexInstrumentSpec],
    ref_price: float,
    symbol: str,
    quote_usd_rate: Optional[float] = None,
) -> Tuple[float, float]:
    """
    Estimate overnight swap in USD per 1.00 standard lot from Exness instrument conditions.
    Accurately converts quote-currency swap points across XXX/USD, USD/XXX, and Cross pairs (e.g. EUR/JPY, GBP/JPY).
    """
    if not spec:
        return 0.0, 0.0
    point = 10.0 ** (-max(1, int(spec.point_digits or 5)))
    contract = float(spec.contract_size or 100000.0)
    quote_ccy = str(spec.quote_currency or "").upper()
    base_ccy = str(spec.base_currency or "").upper()
    canon = to_canonical_pair(symbol)
    if (not quote_ccy or not base_ccy) and "/" in canon:
        base_ccy, quote_ccy = canon.split("/", 1)

    if quote_ccy == "USD":
        conv = 1.0
    elif quote_usd_rate and quote_usd_rate > 0:
        conv = float(quote_usd_rate)
    elif base_ccy == "USD" and ref_price and ref_price > 0:
        conv = 1.0 / ref_price
    else:
        conv = _QUOTE_TO_USD_FALLBACK.get(quote_ccy, 1.0)

    def _to_usd(swap_pts: float) -> float:
        raw_quote_val = float(swap_pts or 0.0) * point * contract
        return round(raw_quote_val * conv, 2)

    return _to_usd(spec.swap_long), _to_usd(spec.swap_short)


def _compute_atr_pips(candles: List[ForexCandle], pip_size: float, period: int = 20) -> float:
    if len(candles) < 2 or pip_size <= 0:
        return 12.0
    recent = candles[-(period + 1) :]
    trs: List[float] = []
    for i in range(1, len(recent)):
        cur = recent[i]
        prev = recent[i - 1]
        tr = max(cur.high - cur.low, abs(cur.high - prev.close), abs(cur.low - prev.close))
        trs.append(tr)
    if not trs:
        return 12.0
    return round((sum(trs) / len(trs)) / pip_size, 1)


def _extract_pair_currencies(symbol: str) -> set[str]:
    canon = to_canonical_pair(symbol).upper()
    if "/" in canon:
        a, b = canon.split("/", 1)
        out = {a.strip(), b.strip()}
        if a in ("XAU", "XAG", "BTC", "ETH"):
            out.add("USD")
        return out
    return {"USD"}


def build_execution_overlay_snapshot(
    *,
    broker: str,
    symbol: str,
    timeframe: str,
    candles: List[ForexCandle],
    hmr_periods: Optional[List[HmrPeriodInfo]] = None,
    news_events: Optional[List[Dict[str, Any]]] = None,
    instrument_spec: Optional[ForexInstrumentSpec] = None,
    live_spread_pips: Optional[float] = None,
    quote_usd_rate: Optional[float] = None,
    is_simulated: bool = False,
    now_utc: Optional[datetime] = None,
) -> Dict[str, Any]:
    """
    Build Exness Execution Guard Overlay payload:
      - HMR Leverage Cap Zones (active / upcoming / historical)
      - High & Medium Impact Macro News Markers + Realized/Expected Pip Shock
      - Daily 21:00-22:00 UTC Rollover & Wednesday 3x Triple-Swap Markers
      - Exact Swap Carry USD/lot + Overall Execution Risk State
    """
    now = now_utc or datetime.now(timezone.utc)
    now_ts = int(now.timestamp())
    canon_sym = to_canonical_pair(symbol)
    ex_sym = to_exness_symbol(canon_sym)
    pip_size = get_pip_size(canon_sym)
    tf_sec = get_timeframe_seconds(timeframe)

    sorted_candles = sorted(candles, key=lambda c: c.time) if candles else []
    ref_price = sorted_candles[-1].close if sorted_candles else 1.0
    atr_pips = _compute_atr_pips(sorted_candles, pip_size)

    if sorted_candles:
        win_start_ts = sorted_candles[0].time
        win_end_ts = max(sorted_candles[-1].time, now_ts) + 48 * 3600
    else:
        win_start_ts = now_ts - 48 * 3600
        win_end_ts = now_ts + 48 * 3600

    win_start_dt = datetime.fromtimestamp(win_start_ts, tz=timezone.utc)
    win_end_dt = datetime.fromtimestamp(win_end_ts, tz=timezone.utc)

    # 1. Exness HMR Leverage Cap Zones
    hmr_zones: List[Dict[str, Any]] = []
    for p in hmr_periods or []:
        inst_set = {to_exness_symbol(x) for x in (p.instruments or [])}
        if inst_set and ex_sym not in inst_set and not any(x.startswith(ex_sym) for x in inst_set):
            continue

        if p.event_type == "periodic":
            intervals = _expand_periodic_hmr(p, win_start_dt, win_end_dt)
        else:
            s_dt = _parse_iso_or_regular_utc(p.start_time)
            e_dt = _parse_iso_or_regular_utc(p.end_time)
            intervals = [(s_dt, e_dt)] if (s_dt and e_dt and e_dt >= win_start_dt and s_dt <= win_end_dt) else []

        for idx, (s_dt, e_dt) in enumerate(intervals):
            s_ts = int(s_dt.timestamp())
            e_ts = int(e_dt.timestamp())
            if s_ts <= now_ts <= e_ts:
                status = "ACTIVE"
                mins_until = 0
            elif s_ts > now_ts:
                status = "UPCOMING"
                mins_until = max(1, int((s_ts - now_ts) // 60))
            else:
                status = "PAST"
                mins_until = -max(1, int((now_ts - e_ts) // 60))

            hmr_zones.append({
                "id": f"hmr:{p.period_id}:{idx}",
                "event_type": p.event_type,
                "leverage": str(p.leverage or "200"),
                "start_time": s_ts,
                "end_time": e_ts,
                "status": status,
                "minutes_until": mins_until,
                "label": f"HMR 1:{p.leverage or '200'}",
            })
    hmr_zones.sort(key=lambda z: z["start_time"])
    hmr_zones = hmr_zones[-16:]

    # 2. Macro News Markers + Historical Realized Shock / Expected Shock Envelope
    pair_ccys = _extract_pair_currencies(canon_sym)
    # Scale expected shock cleanly based on timeframe ATR
    tf_scale = max(1.0, (3600.0 / max(60, tf_sec)) ** 0.45) if tf_sec < 3600 else 1.0
    high_expected_shock = round(max(12.0, atr_pips * tf_scale * 1.9), 1)
    med_expected_shock = round(max(6.0, atr_pips * tf_scale * 1.1), 1)

    news_markers: List[Dict[str, Any]] = []
    for ev in news_events or []:
        impact = str(ev.get("impact") or "Low").title()
        if impact not in ("High", "Medium"):
            continue
        ccy = str(ev.get("currency") or "USD").upper()
        if ccy not in pair_ccys and ccy != "USD":
            continue

        ev_dt = _parse_iso_or_regular_utc(str(ev.get("timestamp") or ""))
        if not ev_dt:
            continue
        ev_ts = int(ev_dt.timestamp())
        if ev_ts < win_start_ts or ev_ts > win_end_ts:
            continue

        mins_until = int((ev_ts - now_ts) // 60)
        if abs(mins_until) <= 30:
            status = "ACTIVE"
        elif ev_ts > now_ts:
            status = "UPCOMING"
        else:
            status = "PAST"

        # Measure realized pip shock if event occurred within loaded candles
        realized_shock: Optional[float] = None
        if ev_ts <= now_ts and sorted_candles and pip_size > 0:
            shock_bars = [c for c in sorted_candles if ev_ts - tf_sec <= c.time <= ev_ts + max(1800, tf_sec * 2)]
            if shock_bars:
                hi = max(c.high for c in shock_bars)
                lo = min(c.low for c in shock_bars)
                realized_shock = round((hi - lo) / pip_size, 1)

        news_markers.append({
            "id": f"news:{ev.get('id', ev_ts)}",
            "title": str(ev.get("title") or "Macro Release"),
            "currency": ccy,
            "impact": impact,
            "time": ev_ts,
            "forecast": str(ev.get("forecast") or "-"),
            "previous": str(ev.get("previous") or "-"),
            "status": status,
            "minutes_until": mins_until,
            "expected_shock_pips": high_expected_shock if impact == "High" else med_expected_shock,
            "realized_shock_pips": realized_shock,
        })
    news_markers.sort(key=lambda m: m["time"])
    news_markers = news_markers[-24:]

    # 3. Daily 21:00-22:00 UTC Rollover & Wednesday 3x Triple-Swap Markers (intraday charts <= 4h)
    rollover_markers: List[Dict[str, Any]] = []
    is_crypto = ex_sym.startswith("BTC") or ex_sym.startswith("ETH")
    if not is_crypto and tf_sec <= 14400:
        cur_day = win_start_dt.replace(hour=DEFAULT_ROLLOVER_UTC_HOUR, minute=0, second=0, microsecond=0)
        while cur_day <= win_end_dt:
            # Skip Saturday rollover (market closed)
            if cur_day.weekday() not in (5, 6):
                r_start = int(cur_day.timestamp())
                r_end = r_start + 3600
                is_triple = cur_day.weekday() == 2  # Wednesday triple swap
                rollover_markers.append({
                    "id": f"roll:{cur_day.strftime('%Y-%m-%d')}",
                    "start_time": r_start,
                    "end_time": r_end,
                    "is_triple_swap": is_triple,
                    "label": "3× SWAP · ROLL" if is_triple else "ROLLOVER",
                })
            cur_day += timedelta(days=1)
        rollover_markers = rollover_markers[-10:]

    # 4. Exact Swap Carry Economics
    swap_long_usd, swap_short_usd = _estimate_swap_usd_per_lot(
        instrument_spec, ref_price, canon_sym, quote_usd_rate=quote_usd_rate
    )
    is_triple_today = now.weekday() == 2 and not is_crypto
    is_rollover_active = (not is_crypto) and (now.hour == DEFAULT_ROLLOVER_UTC_HOUR) and (now.weekday() not in (5, 6))

    # 5. Summary & Risk Level Assessment
    active_hmr = next((z for z in hmr_zones if z["status"] == "ACTIVE"), None)
    upcoming_hmr = next((z for z in hmr_zones if z["status"] == "UPCOMING"), None)

    high_news_upcoming = [
        m for m in news_markers if m["impact"] == "High" and m["status"] in ("ACTIVE", "UPCOMING")
    ]
    next_high_news = high_news_upcoming[0] if high_news_upcoming else None

    if active_hmr or is_rollover_active or (next_high_news and next_high_news["minutes_until"] <= 30):
        risk_level = "DANGER"
    elif (upcoming_hmr and upcoming_hmr["minutes_until"] <= 60) or (
        next_high_news and next_high_news["minutes_until"] <= 90
    ):
        risk_level = "CAUTION"
    else:
        risk_level = "SAFE"

    return {
        "broker": broker,
        "symbol": canon_sym,
        "timeframe": timeframe,
        "is_simulated": is_simulated,
        "hmr_zones": hmr_zones,
        "news_markers": news_markers,
        "rollover_markers": rollover_markers,
        "summary": {
            "risk_level": risk_level,
            "active_hmr_leverage": active_hmr["leverage"] if active_hmr else None,
            "next_hmr_in_min": (
                0 if active_hmr else (upcoming_hmr["minutes_until"] if upcoming_hmr else None)
            ),
            "next_hmr_leverage": upcoming_hmr["leverage"] if upcoming_hmr else None,
            "next_high_news_title": next_high_news["title"] if next_high_news else None,
            "next_high_news_currency": next_high_news["currency"] if next_high_news else None,
            "next_high_news_in_min": next_high_news["minutes_until"] if next_high_news else None,
            "expected_news_shock_pips": (
                next_high_news["expected_shock_pips"] if next_high_news else high_expected_shock
            ),
            "is_rollover_active": is_rollover_active,
            "is_triple_swap_today": is_triple_today,
            "swap_long_points": float(instrument_spec.swap_long) if instrument_spec else 0.0,
            "swap_short_points": float(instrument_spec.swap_short) if instrument_spec else 0.0,
            "swap_long_usd_per_lot": swap_long_usd,
            "swap_short_usd_per_lot": swap_short_usd,
            "live_spread_pips": round(float(live_spread_pips), 2) if live_spread_pips is not None else None,
            "hmr_count": len(hmr_zones),
            "news_count": len(news_markers),
        },
    }

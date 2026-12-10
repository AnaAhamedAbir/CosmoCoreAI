"""
Forex Risk Guard: Spread Check, News Blackout, Trading Session Filter,
Weekend Market Guard, and Exness High Margin Requirement (HMR) Guard.
"""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Dict, List, Optional

from app.forex.services.base_broker import BaseForexBroker, HmrPeriodInfo, to_canonical_pair, to_exness_symbol
from app.forex.services.news import forex_news_service

_WEEKDAY_MAP = {"mon": 0, "tue": 1, "wed": 2, "thu": 3, "fri": 4, "sat": 5, "sun": 6}


@dataclass
class RiskCheckResult:
    allowed: bool
    reason: Optional[str] = None
    spread_pips: Optional[float] = None
    hmr_active: bool = False
    hmr_leverage: Optional[str] = None


def is_fx_weekend_closed(symbol: str, now_utc: Optional[datetime] = None) -> bool:
    """Forex & Metals close Fri ~22:00 UTC until Sun ~22:00 UTC. Crypto CFDs (BTC/ETH) trade 24/7."""
    clean = to_exness_symbol(symbol)
    if clean.startswith("BTC") or clean.startswith("ETH"):
        return False
    now = now_utc or datetime.now(timezone.utc)
    wd = now.weekday()  # Mon=0 .. Sun=6
    if wd == 5:
        return True
    if wd == 4 and now.hour >= 22:
        return True
    if wd == 6 and now.hour < 22:
        return True
    return False


def is_in_active_session(allowed_sessions: Optional[Dict[str, bool]], now_utc: Optional[datetime] = None) -> bool:
    """UTC session windows: Sydney (22-07), Tokyo (00-09), London (07-16), NY (12-21)."""
    if not allowed_sessions or not any(allowed_sessions.values()):
        return True
    h = (now_utc or datetime.now(timezone.utc)).hour
    if allowed_sessions.get("sydney") and (h >= 22 or h < 7):
        return True
    if allowed_sessions.get("tokyo") and (0 <= h < 9):
        return True
    if allowed_sessions.get("london") and (7 <= h < 16):
        return True
    if allowed_sessions.get("ny") and (12 <= h < 21):
        return True
    return False


def _parse_weekly_minutes(spec: str) -> Optional[int]:
    """Parse 'Mon, 13:00:00' -> minute-of-week (0..10079)."""
    try:
        day_part, time_part = [p.strip() for p in spec.split(",", 1)]
        wd = _WEEKDAY_MAP.get(day_part[:3].lower())
        if wd is None:
            return None
        hh, mm, *_ = [int(x) for x in time_part.split(":")]
        return wd * 1440 + hh * 60 + mm
    except Exception:
        return None


def is_hmr_period_active(period: HmrPeriodInfo, now_utc: Optional[datetime] = None) -> bool:
    """Supports both Exness `regular` ('YYYY-MM-DD HH:MM:SS') and `periodic` ('Mon, 13:00:00') schedules."""
    now = now_utc or datetime.now(timezone.utc)
    if period.event_type == "periodic":
        start_m = _parse_weekly_minutes(period.start_time)
        end_m = _parse_weekly_minutes(period.end_time)
        if start_m is None or end_m is None:
            return False
        cur_m = now.weekday() * 1440 + now.hour * 60 + now.minute
        if start_m <= end_m:
            return start_m <= cur_m <= end_m
        return cur_m >= start_m or cur_m <= end_m

    now_str = now.strftime("%Y-%m-%d %H:%M:%S")
    return period.start_time <= now_str <= period.end_time


class ForexRiskGuard:
    """Evaluates Forex-native safety rules prior to order execution."""

    async def evaluate(
        self,
        *,
        broker: BaseForexBroker,
        symbol: str,
        max_spread_pips: float = 3.0,
        use_news_filter: bool = True,
        use_hmr_guard: bool = True,
        use_rollover_guard: bool = False,
        allowed_sessions: Optional[Dict[str, bool]] = None,
        active_hmr_periods: Optional[List[HmrPeriodInfo]] = None,
        ignore_weekend_for_paper: bool = True,
        is_paper: bool = True,
    ) -> RiskCheckResult:
        from app.forex.services.ws_manager import forex_ws_manager

        canon = to_canonical_pair(symbol)

        if not (is_paper and ignore_weekend_for_paper) and is_fx_weekend_closed(canon):
            return RiskCheckResult(allowed=False, reason=f"FX market closed for weekend ({canon}).")

        if use_rollover_guard:
            now_utc = datetime.now(timezone.utc)
            clean_sym = to_exness_symbol(canon)
            is_crypto = clean_sym.startswith("BTC") or clean_sym.startswith("ETH")
            if not is_crypto and now_utc.hour == 21 and now_utc.weekday() not in (5, 6):
                return RiskCheckResult(
                    allowed=False,
                    reason=f"Blocked by Daily Rollover Spread-Spike Guard (21:00-22:00 UTC) on {canon}.",
                )

        if not is_in_active_session(allowed_sessions):
            return RiskCheckResult(allowed=False, reason="Outside configured Forex trading session (Killzone).")

        if use_news_filter:
            await forex_news_service.fetch_news_feed()
            if forex_news_service.is_high_impact_news_imminent(canon, window_minutes=30):
                return RiskCheckResult(allowed=False, reason=f"Blocked by High-Impact News Blackout ({canon}).")

        # Exness HMR period check (supports both regular & periodic weekly windows)
        hmr_active = False
        hmr_leverage = None
        if use_hmr_guard and active_hmr_periods:
            ex_sym = to_exness_symbol(canon)
            for period in active_hmr_periods:
                if ex_sym in period.instruments and is_hmr_period_active(period):
                    hmr_active = True
                    hmr_leverage = period.leverage
                    return RiskCheckResult(
                        allowed=False,
                        reason=f"Blocked by Exness HMR Guard (Leverage capped to 1:{period.leverage}).",
                        hmr_active=True,
                        hmr_leverage=period.leverage,
                    )

        # Prefer live WebSocket cached Bid/Ask tick so Exness spread checks are exact
        tick = forex_ws_manager.get_cached_tick(broker.broker_name, canon) or await broker.get_live_tick(canon)
        spread = tick.spread_pips if tick else None
        if spread is not None and max_spread_pips > 0 and spread > max_spread_pips:
            return RiskCheckResult(
                allowed=False,
                reason=f"Spread too wide ({spread:.2f} > {max_spread_pips:.2f} pips) on {canon}.",
                spread_pips=spread,
                hmr_active=hmr_active,
                hmr_leverage=hmr_leverage,
            )

        return RiskCheckResult(
            allowed=True,
            spread_pips=spread,
            hmr_active=hmr_active,
            hmr_leverage=hmr_leverage,
        )

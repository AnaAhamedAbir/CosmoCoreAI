"""
SaaS Subscription Tiers & Plan Limits
=====================================
Single source of truth for Free, Pro, and Enterprise (including Sole Owner) quotas.
Matches PricingPage.tsx tiers while allowing easy future updates from DB/Billing.
"""

from dataclasses import dataclass
from typing import Dict, Optional, Any


@dataclass(frozen=True)
class PlanLimits:
    tier: str
    display_name: str
    max_exchanges: Optional[int]          # None = unlimited
    max_active_bots: Optional[int]        # None = unlimited
    max_backtests_per_month: Optional[int]
    max_ai_calls_per_day: Optional[int]
    ml_training_enabled: bool
    live_trading_enabled: bool
    custom_python_strategies_enabled: bool = False
    max_backtests_per_day: Optional[int] = 10
    # Sentinels (server-side market alerts & watchlists)
    max_active_sentinels: Optional[int] = 5          # active (armed) alert rules; None = unlimited
    max_watchlists: Optional[int] = 3
    max_watchlist_symbols: Optional[int] = 30        # per watchlist
    indicator_sentinels_enabled: bool = False        # RSI / SMA cross / Volume spike rules
    # Task Command (active non-completed missions)
    max_trader_tasks: Optional[int] = 25
    # Institutional OrderFlow Delta Profile Pro features (Visible/Session scope, Custom Tick, Developing dPOC)
    delta_profile_pro_enabled: bool = False
    # Institutional Footprint Imbalance Pro features (Stacked S/R Zones, Custom Ratio/Stack, Live Sync)
    footprint_imbalance_pro_enabled: bool = False
    # Institutional Trade Bubbles Pro features (Custom Percentile, Min USD Notional, Sweep Clusters, Live Sync)
    trade_bubbles_pro_enabled: bool = False
    # Institutional Spoofing Detection Pro features (Custom USD Floor, Pull Window, Layering & Bot Sync)
    spoofing_detection_pro_enabled: bool = False
    # Institutional Anchored VWAP Pro features (Weekly/Swing/Vol-Spike/Custom Pin, SD Bands & Bot Sync)
    anchored_vwap_pro_enabled: bool = False
    # Institutional OIB Oscillator Pro features (Top-10, Distance-Weighted, EMA Signal & Bot Sync)
    oib_oscillator_pro_enabled: bool = False
    # Institutional TPO Market Profile Pro features (Multi-Session Split, Letters, nPOC, Custom Tick/Session & Bot Sync)
    tpo_profile_pro_enabled: bool = False
    # Institutional Delta Divergence Pro features (Hidden Div, Candle Exhaustion/Absorption, Trendlines & Bot Sync)
    delta_divergence_pro_enabled: bool = False
    # Quant AI SaaS Copilot capabilities
    quant_ai_live_context_enabled: bool = False
    quant_ai_provider_select_enabled: bool = False
    # Institutional Smart Support & Resistance Pro features (MTF Confluence, Polarity Flip, L2 Wall Confluence & Bot Sync)
    smart_sr_pro_enabled: bool = False


PLAN_CATALOG: Dict[str, PlanLimits] = {
    "free": PlanLimits(
        tier="free",
        display_name="Hobbyist (Free)",
        max_exchanges=1,
        max_active_bots=1,
        max_backtests_per_month=10,
        max_ai_calls_per_day=5,
        ml_training_enabled=False,
        live_trading_enabled=True,
        custom_python_strategies_enabled=False,
        max_backtests_per_day=10,
        max_active_sentinels=5,
        max_watchlists=3,
        max_watchlist_symbols=30,
        indicator_sentinels_enabled=False,
        max_trader_tasks=25,
        delta_profile_pro_enabled=False,
        footprint_imbalance_pro_enabled=False,
        trade_bubbles_pro_enabled=False,
        spoofing_detection_pro_enabled=False,
        anchored_vwap_pro_enabled=False,
        oib_oscillator_pro_enabled=False,
        tpo_profile_pro_enabled=False,
        delta_divergence_pro_enabled=False,
        quant_ai_live_context_enabled=False,
        quant_ai_provider_select_enabled=False,
        smart_sr_pro_enabled=False,
    ),
    "pro": PlanLimits(
        tier="pro",
        display_name="Pro Trader",
        max_exchanges=5,
        max_active_bots=10,
        max_backtests_per_month=None,
        max_ai_calls_per_day=200,
        ml_training_enabled=True,
        live_trading_enabled=True,
        custom_python_strategies_enabled=True,
        max_backtests_per_day=None,
        max_active_sentinels=100,
        max_watchlists=20,
        max_watchlist_symbols=100,
        indicator_sentinels_enabled=True,
        max_trader_tasks=250,
        delta_profile_pro_enabled=True,
        footprint_imbalance_pro_enabled=True,
        trade_bubbles_pro_enabled=True,
        spoofing_detection_pro_enabled=True,
        anchored_vwap_pro_enabled=True,
        oib_oscillator_pro_enabled=True,
        tpo_profile_pro_enabled=True,
        delta_divergence_pro_enabled=True,
        quant_ai_live_context_enabled=True,
        quant_ai_provider_select_enabled=True,
        smart_sr_pro_enabled=True,
    ),
    "enterprise": PlanLimits(
        tier="enterprise",
        display_name="Enterprise / Owner",
        max_exchanges=None,
        max_active_bots=None,
        max_backtests_per_month=None,
        max_ai_calls_per_day=None,
        ml_training_enabled=True,
        live_trading_enabled=True,
        custom_python_strategies_enabled=True,
        max_backtests_per_day=None,
        max_active_sentinels=None,
        max_watchlists=None,
        max_watchlist_symbols=200,
        indicator_sentinels_enabled=True,
        max_trader_tasks=None,
        delta_profile_pro_enabled=True,
        footprint_imbalance_pro_enabled=True,
        trade_bubbles_pro_enabled=True,
        spoofing_detection_pro_enabled=True,
        anchored_vwap_pro_enabled=True,
        oib_oscillator_pro_enabled=True,
        tpo_profile_pro_enabled=True,
        delta_divergence_pro_enabled=True,
        quant_ai_live_context_enabled=True,
        quant_ai_provider_select_enabled=True,
        smart_sr_pro_enabled=True,
    ),
}


def resolve_user_plan_tier(user: Any) -> str:
    """
    Resolve effective plan tier for a user.
    The Sole Owner (`is_superuser=True`) always receives unrestricted Enterprise access.
    """
    if getattr(user, "is_superuser", False):
        return "enterprise"

    raw_tier = str(getattr(user, "plan_tier", "") or "").strip().lower()
    if raw_tier in PLAN_CATALOG:
        # Backward compatibility if legacy admin/flag set is_pro=True while plan_tier='free'
        if raw_tier == "free" and getattr(user, "is_pro", False):
            return "pro"
        return raw_tier

    return "pro" if getattr(user, "is_pro", False) else "free"


def get_plan_limits(user: Any) -> PlanLimits:
    """Return the PlanLimits dataclass applicable to `user`."""
    tier = resolve_user_plan_tier(user)
    return PLAN_CATALOG[tier]

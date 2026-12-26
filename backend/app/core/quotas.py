"""
Multi-Tenant Feature Gating & Quota Enforcement
===============================================
Enforces per-plan limits for Exchange connections, Active Bots, Backtests,
AI Strategy/Sentiment calls, and ML Model Training.
"""

import logging
from datetime import datetime, timedelta, timezone
from typing import Dict, Any
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app import models, utils
from app.core.plans import get_plan_limits, resolve_user_plan_tier

logger = logging.getLogger(__name__)


def _raise_quota_exceeded(feature: str, limit: Any, tier: str) -> None:
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=(
            f"PLAN_LIMIT_EXCEEDED: Your {tier.title()} plan allows up to {limit} {feature}. "
            "Please upgrade to Pro or Enterprise to unlock higher limits."
        ),
    )


def _count_user_exchanges(db: Session, user_id: int) -> int:
    return db.query(models.ApiKey).filter(models.ApiKey.user_id == user_id).count()


def _count_user_active_bots(db: Session, user_id: int) -> int:
    """Count running/active bots across Bot, GridBot, LeadLagBot, and ArbitrageBot."""
    std_active = (
        db.query(models.Bot)
        .filter(models.Bot.owner_id == user_id, models.Bot.status == "active")
        .count()
    )
    grid_active = (
        db.query(models.GridBot)
        .filter(models.GridBot.user_id == user_id, models.GridBot.is_active == True)
        .count()
    )
    ll_active = (
        db.query(models.LeadLagBot)
        .filter(models.LeadLagBot.user_id == user_id, models.LeadLagBot.is_active == True)
        .count()
    )
    arb_active = (
        db.query(models.ArbitrageBot)
        .filter(models.ArbitrageBot.user_id == user_id, models.ArbitrageBot.is_active == True)
        .count()
    )
    return std_active + grid_active + ll_active + arb_active


def check_exchange_quota(db: Session, user: models.User) -> None:
    limits = get_plan_limits(user)
    if limits.max_exchanges is None:
        return
    current_count = _count_user_exchanges(db, user.id)
    if current_count >= limits.max_exchanges:
        _raise_quota_exceeded("connected exchange(s)", limits.max_exchanges, limits.tier)


def check_bot_quota(db: Session, user: models.User) -> None:
    limits = get_plan_limits(user)
    if limits.max_active_bots is None:
        return
    active_count = _count_user_active_bots(db, user.id)
    if active_count >= limits.max_active_bots:
        _raise_quota_exceeded("active bot(s)", limits.max_active_bots, limits.tier)


def _redis_counter_increment(key: str, ttl_seconds: int) -> int:
    try:
        r = utils.get_redis_client()
        val = r.incr(key)
        if val == 1:
            r.expire(key, ttl_seconds)
        return int(val)
    except Exception as e:
        logger.debug(f"[Quotas] Redis counter unavailable ({key}): {e}")
        return 0


def _redis_counter_get(key: str) -> int:
    try:
        r = utils.get_redis_client()
        val = r.get(key)
        if val is None:
            return 0
        if isinstance(val, bytes):
            val = val.decode("utf-8")
        return int(val)
    except Exception:
        return 0


def _backtest_month_key(user_id: int) -> str:
    month_tag = datetime.now(timezone.utc).strftime("%Y-%m")
    return f"quota:backtest:{int(user_id)}:{month_tag}"


def _backtest_day_key(user_id: int) -> str:
    day_tag = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return f"quota:backtest_day:{int(user_id)}:{day_tag}"


def _ai_day_key(user_id: int) -> str:
    day_tag = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return f"quota:ai:{int(user_id)}:{day_tag}"


def _redis_counter_decrement(key: str) -> None:
    try:
        r = utils.get_redis_client()
        if hasattr(r, "decr"):
            r.decr(key)
    except Exception as e:
        logger.debug(f"[Quotas] Redis counter decrement unavailable ({key}): {e}")


def check_and_increment_backtest_quota(user: models.User) -> None:
    limits = get_plan_limits(user)
    day_key = _backtest_day_key(user.id)

    if limits.max_backtests_per_month is None:
        # Unlimited tiers still track daily usage count non-blocking for quota UI
        _redis_counter_increment(day_key, ttl_seconds=2 * 86400)
        return

    month_key = _backtest_month_key(user.id)
    new_count = _redis_counter_increment(month_key, ttl_seconds=35 * 86400)
    if new_count > limits.max_backtests_per_month:
        _redis_counter_decrement(month_key)
        _raise_quota_exceeded("backtests per month", limits.max_backtests_per_month, limits.tier)

    day_limit = limits.max_backtests_per_day
    day_count = _redis_counter_increment(day_key, ttl_seconds=2 * 86400)
    if day_limit is not None and day_limit > 0 and day_count > day_limit:
        _redis_counter_decrement(day_key)
        _redis_counter_decrement(month_key)
        _raise_quota_exceeded("backtests per day", day_limit, limits.tier)


def get_backtest_quota_status(user: models.User, max_grid_combinations: int = 500) -> Dict[str, Any]:
    """
    Non-destructively inspect the user's daily backtest quota (NEVER increments counters).
    """
    limits = get_plan_limits(user)
    tier = resolve_user_plan_tier(user)
    is_superuser = bool(getattr(user, "is_superuser", False))

    used_today = max(0, _redis_counter_get(_backtest_day_key(user.id)))
    raw_daily_limit = limits.max_backtests_per_day
    is_unlimited = is_superuser or raw_daily_limit is None or int(raw_daily_limit) <= 0

    if is_unlimited:
        daily_limit = None
        remaining_today = None
    else:
        daily_limit = int(raw_daily_limit)
        remaining_today = max(0, daily_limit - used_today)

    now_utc = datetime.now(timezone.utc)
    next_midnight_utc = (now_utc.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1))
    reset_at_utc = next_midnight_utc.isoformat().replace("+00:00", "Z")

    return {
        "plan_tier": tier,
        "is_superuser": is_superuser,
        "daily_limit": daily_limit,
        "used_today": used_today,
        "remaining_today": remaining_today,
        "unlimited": is_unlimited,
        "custom_python_enabled": bool(limits.custom_python_strategies_enabled),
        "max_grid_combinations": int(max_grid_combinations),
        "reset_at_utc": reset_at_utc,
    }


def check_and_increment_ai_quota(user: models.User) -> None:
    limits = get_plan_limits(user)
    if limits.max_ai_calls_per_day is None:
        return

    key = _ai_day_key(user.id)
    new_count = _redis_counter_increment(key, ttl_seconds=2 * 86400)
    if new_count > limits.max_ai_calls_per_day:
        _redis_counter_decrement(key)
        _raise_quota_exceeded("AI generations per day", limits.max_ai_calls_per_day, limits.tier)


def check_ml_training_access(user: models.User) -> None:
    limits = get_plan_limits(user)
    if not limits.ml_training_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "PLAN_LIMIT_EXCEEDED: Auto-ML & RL Model Training requires a Pro or Enterprise plan. "
                "Please upgrade your plan to start training jobs."
            ),
        )


def check_custom_python_strategy_access(user: models.User) -> None:
    """Custom Python save/upload requires Pro, Enterprise, or Superuser."""
    limits = get_plan_limits(user)
    if not limits.custom_python_strategies_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Custom Python strategies require a Pro or Enterprise plan.",
        )


def _count_user_active_sentinels(db: Session, user_id: int) -> int:
    return (
        db.query(models.SentinelAlert)
        .filter(
            models.SentinelAlert.user_id == user_id,
            models.SentinelAlert.status == "active",
        )
        .count()
    )


def _count_user_watchlists(db: Session, user_id: int) -> int:
    return (
        db.query(models.SentinelWatchlist)
        .filter(models.SentinelWatchlist.user_id == user_id)
        .count()
    )


def check_sentinel_quota(db: Session, user: models.User) -> None:
    limits = get_plan_limits(user)
    if limits.max_active_sentinels is None:
        return
    active_count = _count_user_active_sentinels(db, user.id)
    if active_count >= limits.max_active_sentinels:
        _raise_quota_exceeded("active sentinel alert(s)", limits.max_active_sentinels, limits.tier)


def check_indicator_sentinel_access(user: models.User) -> None:
    limits = get_plan_limits(user)
    if not limits.indicator_sentinels_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "PLAN_LIMIT_EXCEEDED: Technical indicator Sentinels (RSI, SMA Cross, Volume Spike) "
                "require a Pro or Enterprise plan."
            ),
        )


def check_watchlist_quota(db: Session, user: models.User) -> None:
    limits = get_plan_limits(user)
    if limits.max_watchlists is None:
        return
    current = _count_user_watchlists(db, user.id)
    if current >= limits.max_watchlists:
        _raise_quota_exceeded("watchlist(s)", limits.max_watchlists, limits.tier)


def check_watchlist_symbol_quota(db: Session, user: models.User, watchlist_id: int) -> None:
    limits = get_plan_limits(user)
    if limits.max_watchlist_symbols is None:
        return
    current = (
        db.query(models.SentinelWatchlistItem)
        .filter(models.SentinelWatchlistItem.watchlist_id == watchlist_id)
        .count()
    )
    if current >= limits.max_watchlist_symbols:
        _raise_quota_exceeded("symbols per watchlist", limits.max_watchlist_symbols, limits.tier)


def _count_user_active_trader_tasks(db: Session, user_id: int) -> int:
    return (
        db.query(models.TraderTask)
        .filter(
            models.TraderTask.user_id == user_id,
            models.TraderTask.status != "completed",
        )
        .count()
    )


def check_trader_task_quota(db: Session, user: models.User) -> None:
    limits = get_plan_limits(user)
    if limits.max_trader_tasks is None:
        return
    current = _count_user_active_trader_tasks(db, user.id)
    if current >= limits.max_trader_tasks:
        _raise_quota_exceeded("active missions in Task Command", limits.max_trader_tasks, limits.tier)


def get_user_quota_summary(db: Session, user: models.User) -> Dict[str, Any]:
    limits = get_plan_limits(user)
    tier = resolve_user_plan_tier(user)
    return {
        "plan_tier": tier,
        "display_name": limits.display_name,
        "is_unlimited": bool(getattr(user, "is_superuser", False)),
        "usage": {
            "exchanges": _count_user_exchanges(db, user.id),
            "active_bots": _count_user_active_bots(db, user.id),
            "backtests_this_month": _redis_counter_get(_backtest_month_key(user.id)),
            "ai_calls_today": _redis_counter_get(_ai_day_key(user.id)),
            "active_sentinels": _count_user_active_sentinels(db, user.id),
            "watchlists": _count_user_watchlists(db, user.id),
            "active_trader_tasks": _count_user_active_trader_tasks(db, user.id),
        },
        "limits": {
            "max_exchanges": limits.max_exchanges,
            "max_active_bots": limits.max_active_bots,
            "max_backtests_per_month": limits.max_backtests_per_month,
            "max_ai_calls_per_day": limits.max_ai_calls_per_day,
            "ml_training_enabled": limits.ml_training_enabled,
            "custom_python_strategies_enabled": limits.custom_python_strategies_enabled,
            "max_active_sentinels": limits.max_active_sentinels,
            "max_watchlists": limits.max_watchlists,
            "max_watchlist_symbols": limits.max_watchlist_symbols,
            "indicator_sentinels_enabled": limits.indicator_sentinels_enabled,
            "max_trader_tasks": limits.max_trader_tasks,
            "quant_ai_live_context_enabled": limits.quant_ai_live_context_enabled,
            "quant_ai_provider_select_enabled": limits.quant_ai_provider_select_enabled,
            "smart_sr_pro_enabled": limits.smart_sr_pro_enabled,
        },
    }

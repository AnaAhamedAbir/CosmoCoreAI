"""
Session Monitor Service
========================
A fully modular, always-running background service that:
1. Detects market session starts (Sydney, Tokyo, London, New York)
2. Detects London/New York overlap (highest volatility window)
3. Includes live market price data in alerts
4. Sends weekly summary every Monday
5. Uses Redis to ensure ONE alert per event per user per day

All session times are based on international standards (UTC).
"""

import logging
from datetime import datetime, timezone
from typing import Dict, Tuple, TypedDict
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from app.db.session import SessionLocal
from app.models import User
from app.models.notification import NotificationSettings
from app.services.notification import NotificationService
from app.utils import get_redis_client

logger = logging.getLogger(__name__)


class SessionConfig(TypedDict):
    start: Tuple[int, int]
    end: Tuple[int, int]
    icon: str
    field: str
    volatility: str
    pairs: str


class OverlapConfig(TypedDict):
    name: str
    start: Tuple[int, int]
    end: Tuple[int, int]
    icon: str


# ============================================================
# INTERNATIONAL STANDARD SESSION TIMES (UTC)
# ============================================================
SESSIONS: Dict[str, SessionConfig] = {
    "Sydney": {
        "start": (22, 0),   # 22:00 UTC → 04:00 BDT
        "end":   (7, 0),    # 07:00 UTC → 13:00 BDT
        "icon":  "🇦🇺",
        "field": "notify_sydney",
        "volatility": "Low",
        "pairs": "AUD/USD, NZD/USD, USD/JPY"
    },
    "Tokyo": {
        "start": (0, 0),    # 00:00 UTC → 06:00 BDT
        "end":   (9, 0),    # 09:00 UTC → 15:00 BDT
        "icon":  "🇯🇵",
        "field": "notify_tokyo",
        "volatility": "Medium",
        "pairs": "USD/JPY, EUR/JPY, GBP/JPY"
    },
    "London": {
        "start": (8, 0),    # 08:00 UTC → 14:00 BDT
        "end":   (17, 0),   # 17:00 UTC → 23:00 BDT
        "icon":  "🇬🇧",
        "field": "notify_london",
        "volatility": "High",
        "pairs": "EUR/USD, GBP/USD, USD/CHF"
    },
    "New York": {
        "start": (13, 0),   # 13:00 UTC → 19:00 BDT
        "end":   (22, 0),   # 22:00 UTC → 04:00 BDT
        "icon":  "🇺🇸",
        "field": "notify_new_york",
        "volatility": "Very High",
        "pairs": "EUR/USD, USD/CAD, USD/JPY"
    },
}

# ============================================================
# OVERLAP WINDOW (Highest Volatility: London + New York)
# ============================================================
OVERLAP: OverlapConfig = {
    "name": "London & New York Overlap",
    "start": (13, 0),  # 13:00 UTC → 19:00 BDT
    "end":   (17, 0),  # 17:00 UTC → 23:00 BDT
    "icon":  "🔥",
}


def _safe_zoneinfo(tz_name: str) -> tuple[ZoneInfo, str]:
    """Return a valid ZoneInfo and display label, falling back to UTC."""
    cleaned = (tz_name or "UTC").strip()
    try:
        tz = ZoneInfo(cleaned)
        label = "BDT" if cleaned == "Asia/Dhaka" else cleaned
        return tz, label
    except (ZoneInfoNotFoundError, KeyError, ValueError):
        return ZoneInfo("UTC"), "UTC"


def _format_utc_window_for_tz(
    start_hm: tuple[int, int],
    end_hm: tuple[int, int],
    ref_utc: datetime,
    tz: ZoneInfo,
) -> str:
    """Format a UTC (start, end) hour/minute pair into a target timezone string."""
    start_dt = ref_utc.replace(hour=start_hm[0], minute=start_hm[1], second=0, microsecond=0).astimezone(tz)
    end_dt = ref_utc.replace(hour=end_hm[0], minute=end_hm[1], second=0, microsecond=0).astimezone(tz)
    return f"{start_dt.strftime('%H:%M')} – {end_dt.strftime('%H:%M')}"


def _has_telegram_credentials(settings: NotificationSettings) -> bool:
    """True if user can receive Telegram alerts via either Master Bot or custom Bot Token."""
    if not settings.telegram_chat_id:
        return False
    return bool(getattr(settings, "use_master_bot", False)) or bool(settings.telegram_bot_token)


def _is_market_session_open_day(session_name: str, now_utc: datetime) -> bool:
    """
    Respect global institutional / FX market weekend closures (Fri 22:00 UTC -> Sun 22:00 UTC).
    - Mon..Thu: all sessions open
    - Fri: Tokyo, London, New York, Overlap open; Sydney (22:00 UTC) is weekend close -> False
    - Sat: all traditional sessions closed -> False
    - Sun: only Sydney (22:00 UTC) opens the new trading week -> True; others False
    """
    wd = now_utc.weekday()  # Mon=0 .. Sun=6
    if wd == 5:  # Saturday
        return False
    if wd == 6:  # Sunday
        return session_name == "Sydney"
    if wd == 4 and session_name == "Sydney":  # Friday 22:00 UTC close
        return False
    return True


class SessionMonitorService:

    @staticmethod
    async def _get_price_snapshot() -> str:
        """
        Attempts to fetch a quick BTC price snapshot from CoinGecko.
        Returns a formatted string or empty string on failure.
        """
        try:
            import aiohttp
            url = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true"
            async with aiohttp.ClientSession() as session:
                async with session.get(url, timeout=aiohttp.ClientTimeout(total=5)) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        btc = data.get("bitcoin", {})
                        price = btc.get("usd", 0)
                        change = btc.get("usd_24h_change", 0)
                        arrow = "📈" if change >= 0 else "📉"
                        return f"\n💰 *BTC:* ${price:,.0f} {arrow} {change:+.2f}%"
            return ""
        except Exception:
            return ""

    @staticmethod
    async def check_and_notify_sessions():
        """
        Main method called every minute by Celery Beat.
        Checks for session starts, overlaps, and sends alerts.
        Multi-tenant SaaS hardened: active users only, weekend-aware, per-user fault isolation,
        and dedup key set only on confirmed delivery.
        """
        db = SessionLocal()
        redis = get_redis_client()
        now_utc = datetime.now(timezone.utc)
        current_date = now_utc.strftime("%Y-%m-%d")

        try:
            rows = (
                db.query(NotificationSettings, User.timezone)
                .join(User, User.id == NotificationSettings.user_id)
                .filter(
                    User.is_active == True,
                    NotificationSettings.is_enabled == True,
                )
                .all()
            )

            eligible = [(s, tz or "UTC") for s, tz in rows if _has_telegram_credentials(s)]
            if not eligible:
                return

            # Fetch price data once for all users (efficiency)
            price_str = await SessionMonitorService._get_price_snapshot()

            for settings, user_tz_name in eligible:
                try:
                    user_tz, tz_label = _safe_zoneinfo(user_tz_name)
                    local_time_suffix = (
                        f" ({now_utc.astimezone(user_tz).strftime('%H:%M')} {tz_label})"
                        if tz_label != "UTC"
                        else ""
                    )

                    # --- 1. Session Start Alerts ---
                    if settings.alert_session_start:
                        for session_name, info in SESSIONS.items():
                            if not _is_market_session_open_day(session_name, now_utc):
                                continue
                            # Check if user wants this session
                            if not getattr(settings, info["field"], True):
                                continue

                            start_h, start_m = info["start"]

                            # Match within a 5-minute window for better reliability
                            if now_utc.hour == start_h and start_m <= now_utc.minute < start_m + 5:
                                redis_key = f"alert:session:{session_name}:user:{settings.user_id}:{current_date}"

                                if not redis.exists(redis_key):
                                    vol = info["volatility"]
                                    vol_emoji = {"Low": "🟢", "Medium": "🟡", "High": "🟠", "Very High": "🔴"}.get(vol, "⚪")
                                    price_line = price_str if settings.alert_price_data else ""

                                    message = (
                                        f"{info['icon']} *{session_name} Session Started!*\n"
                                        f"━━━━━━━━━━━━━━━━━━\n"
                                        f"⏰ *Time:* {now_utc.strftime('%H:%M')} UTC{local_time_suffix}\n"
                                        f"{vol_emoji} *Volatility:* {vol}\n"
                                        f"📊 *Key Pairs:* {info['pairs']}"
                                        f"{price_line}\n"
                                        f"━━━━━━━━━━━━━━━━━━\n"
                                        f"_Good luck with your trades!_ 🚀"
                                    )

                                    delivered = await NotificationService.send_message(
                                        db,
                                        settings.user_id,
                                        message,
                                        parse_mode="Markdown",
                                        in_app_category="market_alerts",
                                    )
                                    if delivered is not False:
                                        redis.setex(redis_key, 86400, "1")
                                        logger.info(f"Sent {session_name} alert to user {settings.user_id}")

                    # --- 2. London + New York Overlap Alert ---
                    if settings.alert_overlap and _is_market_session_open_day("Overlap", now_utc):
                        ov_h, ov_m = OVERLAP["start"]
                        if now_utc.hour == ov_h and ov_m <= now_utc.minute < ov_m + 5:
                            redis_key = f"alert:overlap:user:{settings.user_id}:{current_date}"

                            if not redis.exists(redis_key):
                                price_line = price_str if settings.alert_price_data else ""
                                local_window = _format_utc_window_for_tz(
                                    OVERLAP["start"], OVERLAP["end"], now_utc, user_tz
                                )
                                window_display = (
                                    f"13:00 – 17:00 UTC ({local_window} {tz_label})"
                                    if tz_label != "UTC"
                                    else "13:00 – 17:00 UTC"
                                )

                                message = (
                                    f"🔥 *High Volatility Window Started!*\n"
                                    f"━━━━━━━━━━━━━━━━━━\n"
                                    f"🇬🇧 London + 🇺🇸 New York *Overlap*\n"
                                    f"⏰ *Window:* {window_display}\n"
                                    f"⚡ This is the most volatile trading window of the day!"
                                    f"{price_line}\n"
                                    f"━━━━━━━━━━━━━━━━━━\n"
                                    f"_Maximum liquidity. Trade carefully!_"
                                )

                                delivered = await NotificationService.send_message(
                                    db,
                                    settings.user_id,
                                    message,
                                    parse_mode="Markdown",
                                    in_app_category="market_alerts",
                                )
                                if delivered is not False:
                                    redis.setex(redis_key, 86400, "1")
                                    logger.info(f"Sent Overlap alert to user {settings.user_id}")

                    # --- 3. Weekly Summary (Monday 00:05 UTC) ---
                    if settings.alert_weekly_summary:
                        if now_utc.weekday() == 0 and now_utc.hour == 0 and 5 <= now_utc.minute < 10:
                            redis_key = f"alert:weekly:user:{settings.user_id}:{current_date}"

                            if not redis.exists(redis_key):
                                week_num = now_utc.isocalendar()[1]
                                price_line = price_str if settings.alert_price_data else ""

                                sydney_w = _format_utc_window_for_tz(SESSIONS["Sydney"]["start"], SESSIONS["Sydney"]["end"], now_utc, user_tz)
                                tokyo_w = _format_utc_window_for_tz(SESSIONS["Tokyo"]["start"], SESSIONS["Tokyo"]["end"], now_utc, user_tz)
                                london_w = _format_utc_window_for_tz(SESSIONS["London"]["start"], SESSIONS["London"]["end"], now_utc, user_tz)
                                ny_w = _format_utc_window_for_tz(SESSIONS["New York"]["start"], SESSIONS["New York"]["end"], now_utc, user_tz)
                                ov_w = _format_utc_window_for_tz(OVERLAP["start"], OVERLAP["end"], now_utc, user_tz)

                                message = (
                                    f"📊 *Weekly Market Session Summary*\n"
                                    f"━━━━━━━━━━━━━━━━━━\n"
                                    f"Week #{week_num} starts today! Here are your session windows ({tz_label}):\n\n"
                                    f"🇦🇺 *Sydney:*   {sydney_w}\n"
                                    f"🇯🇵 *Tokyo:*    {tokyo_w}\n"
                                    f"🇬🇧 *London:*   {london_w}\n"
                                    f"🇺🇸 *New York:* {ny_w}\n"
                                    f"🔥 *Overlap:*   {ov_w}"
                                    f"{price_line}\n"
                                    f"━━━━━━━━━━━━━━━━━━\n"
                                    f"_Powered by CosmoQuantAI_ ✨"
                                )

                                delivered = await NotificationService.send_message(
                                    db,
                                    settings.user_id,
                                    message,
                                    parse_mode="Markdown",
                                    in_app_category="market_alerts",
                                )
                                if delivered is not False:
                                    redis.setex(redis_key, 86400, "1")
                                    logger.info(f"Sent Weekly Summary to user {settings.user_id}")
                except Exception as user_err:
                    logger.error(
                        f"SessionMonitorService error for user {settings.user_id}: {user_err}",
                        exc_info=True,
                    )

        except Exception as e:
            logger.error(f"SessionMonitorService error: {e}", exc_info=True)
        finally:
            db.close()

    @staticmethod
    async def send_test_notification(user_id: int):
        """
        Force send a test notification to verify the Telegram setup is working.
        """
        db = SessionLocal()
        try:
            price_str = await SessionMonitorService._get_price_snapshot()

            message = (
                f"🧪 *Session Alert System — Active!*\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"✅ Your Telegram alerts are configured correctly.\n\n"
                f"You'll receive alerts for:\n"
                f"🇦🇺 Sydney • 🇯🇵 Tokyo • 🇬🇧 London • 🇺🇸 New York\n"
                f"🔥 London/NY Overlap • 📊 Weekly Summary"
                f"{price_str}\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"_CosmoQuantAI Session Monitor_ 🚀"
            )
            await NotificationService.send_message(
                db,
                user_id,
                message,
                parse_mode="Markdown",
                in_app_category="market_alerts",
            )
            return True
        except Exception as e:
            logger.error(f"Test notification failed: {e}")
            return False
        finally:
            db.close()

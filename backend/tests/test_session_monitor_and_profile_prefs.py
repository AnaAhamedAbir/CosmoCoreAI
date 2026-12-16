import asyncio
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi import HTTPException

from app.api.v1.endpoints.notifications import (
    TELEGRAM_CONNECT_TOKEN_PREFIX,
    disconnect_telegram,
    get_telegram_connect_link,
    update_notification_settings,
)
from app.api.v1.endpoints.users import update_user_security, update_users_me
from app.core.celery_app import celery_app
from app.core.middleware import is_ip_allowed
from app.schemas import UserProfileUpdate, UserSecurityUpdate
from app.schemas.notification import NotificationSettingsUpdate
from app.services.session_monitor import (
    SESSIONS,
    SessionMonitorService,
    _has_telegram_credentials,
    _is_market_session_open_day,
)


class TestSessionMonitorAndProfilePrefs(unittest.TestCase):
    def test_session_monitor_has_no_debug_session_and_is_scheduled(self):
        self.assertNotIn("TEST_ALIVE", SESSIONS)
        self.assertEqual(set(SESSIONS.keys()), {"Sydney", "Tokyo", "London", "New York"})
        beat = celery_app.conf.beat_schedule
        self.assertIn("check-trading-sessions-every-minute", beat)
        self.assertEqual(
            beat["check-trading-sessions-every-minute"]["task"],
            "app.tasks.run_session_monitor_task",
        )
        self.assertEqual(beat["check-trading-sessions-every-minute"]["schedule"], 60.0)

    def test_has_telegram_credentials_supports_master_and_custom_bot(self):
        self.assertTrue(
            _has_telegram_credentials(
                SimpleNamespace(telegram_chat_id="123", telegram_bot_token=None, use_master_bot=True)
            )
        )
        self.assertTrue(
            _has_telegram_credentials(
                SimpleNamespace(telegram_chat_id="123", telegram_bot_token="tok", use_master_bot=False)
            )
        )
        self.assertFalse(
            _has_telegram_credentials(
                SimpleNamespace(telegram_chat_id="123", telegram_bot_token=None, use_master_bot=False)
            )
        )
        self.assertFalse(
            _has_telegram_credentials(
                SimpleNamespace(telegram_chat_id=None, telegram_bot_token="tok", use_master_bot=True)
            )
        )

    def test_market_session_weekend_gating(self):
        # Monday (weekday=0)
        mon = datetime(2026, 12, 14, 13, 0, tzinfo=timezone.utc)
        for name in ("Sydney", "Tokyo", "London", "New York", "Overlap"):
            self.assertTrue(_is_market_session_open_day(name, mon))

        # Friday (weekday=4): Sydney at 22:00 UTC is weekend close
        fri = datetime(2026, 12, 18, 22, 0, tzinfo=timezone.utc)
        self.assertFalse(_is_market_session_open_day("Sydney", fri))
        self.assertTrue(_is_market_session_open_day("London", fri))
        self.assertTrue(_is_market_session_open_day("Overlap", fri))

        # Saturday (weekday=5): all closed
        sat = datetime(2026, 12, 19, 13, 0, tzinfo=timezone.utc)
        for name in ("Sydney", "Tokyo", "London", "New York", "Overlap"):
            self.assertFalse(_is_market_session_open_day(name, sat))

        # Sunday (weekday=6): only Sydney (22:00 UTC) opens the trading week
        sun = datetime(2026, 12, 20, 22, 0, tzinfo=timezone.utc)
        self.assertTrue(_is_market_session_open_day("Sydney", sun))
        self.assertFalse(_is_market_session_open_day("London", sun))
        self.assertFalse(_is_market_session_open_day("Overlap", sun))

    def test_session_monitor_sends_to_master_bot_user_with_markdown_and_timezone(self):
        fake_settings = SimpleNamespace(
            user_id=7,
            is_enabled=True,
            use_master_bot=True,
            telegram_bot_token=None,
            telegram_chat_id="999888",
            notify_sydney=True,
            notify_tokyo=True,
            notify_london=True,
            notify_new_york=True,
            alert_session_start=True,
            alert_price_data=True,
            alert_overlap=True,
            alert_weekly_summary=True,
        )

        fake_db = MagicMock()
        fake_db.query.return_value.join.return_value.filter.return_value.all.return_value = [
            (fake_settings, "Asia/Dhaka")
        ]

        fake_redis = MagicMock()
        fake_redis.exists.return_value = False

        # Monday 13:01 UTC -> triggers New York Session Start + London/NY Overlap
        fixed_now = datetime(2026, 12, 14, 13, 1, 0, tzinfo=timezone.utc)

        class _FrozenDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return fixed_now

        send_mock = AsyncMock(return_value=True)
        with (
            patch("app.services.session_monitor.SessionLocal", return_value=fake_db),
            patch("app.services.session_monitor.get_redis_client", return_value=fake_redis),
            patch("app.services.session_monitor.datetime", _FrozenDateTime),
            patch.object(
                SessionMonitorService,
                "_get_price_snapshot",
                new=AsyncMock(return_value="\n💰 *BTC:* $100,000 📈 +1.00%"),
            ),
            patch("app.services.session_monitor.NotificationService.send_message", new=send_mock),
        ):
            asyncio.run(SessionMonitorService.check_and_notify_sessions())

        self.assertEqual(send_mock.await_count, 2)
        self.assertEqual(fake_redis.setex.call_count, 2)
        sent_messages = [call.args[2] for call in send_mock.await_args_list]
        self.assertTrue(any("New York Session Started!" in m and "19:01 BDT" in m for m in sent_messages))
        self.assertTrue(any("High Volatility Window Started!" in m and "19:00 – 23:00 BDT" in m for m in sent_messages))
        for call in send_mock.await_args_list:
            self.assertEqual(call.kwargs.get("parse_mode"), "Markdown")
            self.assertEqual(call.kwargs.get("in_app_category"), "market_alerts")

    def test_session_monitor_does_not_dedup_on_failed_delivery_and_isolates_user_errors(self):
        user_a = SimpleNamespace(
            user_id=10,
            is_enabled=True,
            use_master_bot=True,
            telegram_bot_token=None,
            telegram_chat_id="111",
            notify_london=True,
            alert_session_start=True,
            alert_price_data=False,
            alert_overlap=False,
            alert_weekly_summary=False,
        )
        user_b = SimpleNamespace(
            user_id=11,
            is_enabled=True,
            use_master_bot=True,
            telegram_bot_token=None,
            telegram_chat_id="222",
            notify_london=True,
            alert_session_start=True,
            alert_price_data=False,
            alert_overlap=False,
            alert_weekly_summary=False,
        )

        fake_db = MagicMock()
        fake_db.query.return_value.join.return_value.filter.return_value.all.return_value = [
            (user_a, "UTC"),
            (user_b, "UTC"),
        ]
        fake_redis = MagicMock()
        fake_redis.exists.return_value = False

        # Tuesday 08:01 UTC -> London Session Start
        fixed_now = datetime(2026, 12, 15, 8, 1, 0, tzinfo=timezone.utc)

        class _FrozenDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return fixed_now

        # First user returns False (failed delivery), second user succeeds
        send_mock = AsyncMock(side_effect=[False, True])
        with (
            patch("app.services.session_monitor.SessionLocal", return_value=fake_db),
            patch("app.services.session_monitor.get_redis_client", return_value=fake_redis),
            patch("app.services.session_monitor.datetime", _FrozenDateTime),
            patch.object(SessionMonitorService, "_get_price_snapshot", new=AsyncMock(return_value="")),
            patch("app.services.session_monitor.NotificationService.send_message", new=send_mock),
        ):
            asyncio.run(SessionMonitorService.check_and_notify_sessions())

        self.assertEqual(send_mock.await_count, 2)
        # Dedup key must ONLY be set for user_b (delivered=True), not user_a (delivered=False)
        self.assertEqual(fake_redis.setex.call_count, 1)
        self.assertIn("user:11:", fake_redis.setex.call_args.args[0])

    def test_session_monitor_weekly_summary_uses_user_timezone(self):
        fake_settings = SimpleNamespace(
            user_id=9,
            is_enabled=True,
            use_master_bot=True,
            telegram_bot_token=None,
            telegram_chat_id="555",
            notify_sydney=True,
            notify_tokyo=True,
            notify_london=True,
            notify_new_york=True,
            alert_session_start=False,
            alert_price_data=False,
            alert_overlap=False,
            alert_weekly_summary=True,
        )

        fake_db = MagicMock()
        fake_db.query.return_value.join.return_value.filter.return_value.all.return_value = [
            (fake_settings, "UTC")
        ]
        fake_redis = MagicMock()
        fake_redis.exists.return_value = False

        # Monday 00:06 UTC
        fixed_now = datetime(2026, 12, 14, 0, 6, 0, tzinfo=timezone.utc)

        class _FrozenDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return fixed_now

        send_mock = AsyncMock(return_value=True)
        with (
            patch("app.services.session_monitor.SessionLocal", return_value=fake_db),
            patch("app.services.session_monitor.get_redis_client", return_value=fake_redis),
            patch("app.services.session_monitor.datetime", _FrozenDateTime),
            patch.object(SessionMonitorService, "_get_price_snapshot", new=AsyncMock(return_value="")),
            patch("app.services.session_monitor.NotificationService.send_message", new=send_mock),
        ):
            asyncio.run(SessionMonitorService.check_and_notify_sessions())

        self.assertEqual(send_mock.await_count, 1)
        msg = send_mock.await_args_list[0].args[2]
        self.assertIn("session windows (UTC)", msg)
        self.assertIn("22:00 – 07:00", msg)
        self.assertIn("08:00 – 17:00", msg)

    def test_update_users_me_persists_and_validates_timezone_and_currency(self):
        user = SimpleNamespace(id=1, full_name="Old Name", timezone="UTC", currency="USD")
        db = MagicMock()

        updated = update_users_me(
            UserProfileUpdate(full_name="  Abir Trader  ", timezone="Asia/Dhaka", currency="bdt"),
            current_user=user,
            db=db,
        )
        self.assertEqual(updated.full_name, "Abir Trader")
        self.assertEqual(updated.timezone, "Asia/Dhaka")
        self.assertEqual(updated.currency, "BDT")
        db.commit.assert_called_once()

        with self.assertRaises(HTTPException) as exc_tz:
            update_users_me(UserProfileUpdate(timezone="Mars/Olympus"), current_user=user, db=db)
        self.assertEqual(exc_tz.exception.status_code, 400)

        with self.assertRaises(HTTPException) as exc_cur:
            update_users_me(UserProfileUpdate(currency="XYZ"), current_user=user, db=db)
        self.assertEqual(exc_cur.exception.status_code, 400)

    def test_disconnect_telegram_clears_master_bot_and_disables_alerts(self):
        row = SimpleNamespace(
            user_id=3,
            telegram_chat_id="12345",
            telegram_bot_token="secret",
            use_master_bot=True,
            is_enabled=True,
        )
        db = MagicMock()
        db.query.return_value.filter.return_value.first.return_value = row
        user = SimpleNamespace(id=3)

        with patch("app.api.v1.endpoints.notifications.NotificationService.invalidate_user_cache") as inv_mock:
            res = disconnect_telegram(db=db, current_user=user)

        self.assertIsNone(res.telegram_chat_id)
        self.assertIsNone(res.telegram_bot_token)
        self.assertFalse(res.use_master_bot)
        self.assertFalse(res.is_enabled)
        inv_mock.assert_called_once_with(3)

    def test_telegram_connect_link_uses_random_single_use_redis_token(self):
        fake_redis = MagicMock()
        user = SimpleNamespace(id=42)
        with (
            patch("app.core.config.settings.TELEGRAM_MASTER_BOT_USERNAME", "@CosmoQuantBot"),
            patch("app.api.v1.endpoints.notifications.get_redis_client", return_value=fake_redis),
        ):
            res = get_telegram_connect_link(current_user=user)

        self.assertIn("https://t.me/CosmoQuantBot?start=link_", res["link"])
        self.assertNotIn("user_42", res["link"])
        self.assertEqual(res["expires_in_seconds"], 900)
        fake_redis.setex.assert_called_once()
        key_arg, ttl_arg, val_arg = fake_redis.setex.call_args.args
        self.assertTrue(key_arg.startswith(TELEGRAM_CONNECT_TOKEN_PREFIX))
        self.assertEqual(ttl_arg, 900)
        self.assertEqual(val_arg, "42")

    def test_non_superuser_cannot_enable_server_error_or_live_container_logs(self):
        existing = SimpleNamespace(
            user_id=5,
            alert_server_errors=True,
            broadcast_live_logs=True,
            is_enabled=True,
        )
        db = MagicMock()
        db.query.return_value.filter.return_value.first.return_value = existing
        regular_user = SimpleNamespace(id=5, is_superuser=False)

        with patch("app.api.v1.endpoints.notifications.NotificationService.invalidate_user_cache"):
            res = update_notification_settings(
                NotificationSettingsUpdate(
                    is_enabled=True,
                    alert_server_errors=True,
                    broadcast_live_logs=True,
                ),
                db=db,
                current_user=regular_user,
            )

        self.assertFalse(res.alert_server_errors)
        self.assertFalse(res.broadcast_live_logs)

    def test_ip_whitelist_cidr_matching_and_validation(self):
        self.assertTrue(is_ip_allowed("10.0.0.42", ["10.0.0.0/24"]))
        self.assertFalse(is_ip_allowed("10.0.1.5", ["10.0.0.0/24"]))
        self.assertTrue(is_ip_allowed("192.168.1.10", ["192.168.1.10"]))
        self.assertTrue(is_ip_allowed("2001:db8::5", ["2001:db8::/32"]))
        self.assertFalse(is_ip_allowed("2001:db9::5", ["2001:db8::/32"]))

        user = SimpleNamespace(id=1, email="trader@example.com", allowed_ips=[], is_ip_whitelist_enabled=False)
        db = MagicMock()

        with self.assertRaises(HTTPException) as exc_empty:
            update_user_security(
                UserSecurityUpdate(allowed_ips=[], is_ip_whitelist_enabled=True),
                current_user=user,
                db=db,
            )
        self.assertEqual(exc_empty.exception.status_code, 400)

        with self.assertRaises(HTTPException) as exc_bad:
            update_user_security(
                UserSecurityUpdate(allowed_ips=["999.999.999.999"], is_ip_whitelist_enabled=True),
                current_user=user,
                db=db,
            )
        self.assertEqual(exc_bad.exception.status_code, 400)

        with patch("app.core.middleware.invalidate_user_acl_cache") as inv_acl:
            res = update_user_security(
                UserSecurityUpdate(allowed_ips=["10.0.0.5/24", "1.2.3.4"], is_ip_whitelist_enabled=True),
                current_user=user,
                db=db,
            )
        self.assertEqual(res.allowed_ips, ["10.0.0.0/24", "1.2.3.4"])
        self.assertTrue(res.is_ip_whitelist_enabled)
        inv_acl.assert_called_once_with("trader@example.com")


if __name__ == "__main__":
    unittest.main()

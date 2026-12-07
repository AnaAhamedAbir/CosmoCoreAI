import json
import os
import sys
import types
import unittest

BACKEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_ROOT not in sys.path:
    sys.path.insert(0, BACKEND_ROOT)


class _FakeLogPipeline:
    def __init__(self, store):
        self._store = store
        self._ops = []

    def rpush(self, key, *vals):
        self._ops.append(("rpush", key, vals))
        return self

    def ltrim(self, key, start, end):
        self._ops.append(("ltrim", key, start, end))
        return self

    def expire(self, key, ttl):
        self._ops.append(("expire", key, ttl))
        return self

    def publish(self, channel, payload):
        self._ops.append(("publish", channel, payload))
        return self

    def incr(self, key):
        self._ops.append(("incr", key))
        return self

    def lrange(self, key, start, end):
        self._ops.append(("lrange", key, start, end))
        return self

    def execute(self):
        out = []
        for op in self._ops:
            cmd = op[0]
            if cmd == "rpush":
                _, key, vals = op
                lst = self._store.lists.setdefault(key, [])
                lst.extend(vals)
                out.append(len(lst))
            elif cmd == "ltrim":
                _, key, start, end = op
                lst = self._store.lists.get(key, [])
                if end == -1:
                    self._store.lists[key] = lst[start:]
                else:
                    self._store.lists[key] = lst[start : end + 1]
                out.append(True)
            elif cmd == "expire":
                _, key, ttl = op
                self._store.ttls[key] = ttl
                out.append(True)
            elif cmd == "publish":
                _, ch, payload = op
                self._store.published.append((ch, payload))
                out.append(1)
            elif cmd == "incr":
                _, key = op
                val = int(self._store.kv.get(key, 0)) + 1
                self._store.kv[key] = str(val)
                out.append(val)
            elif cmd == "lrange":
                _, key, start, end = op
                lst = self._store.lists.get(key, [])
                if end == -1:
                    out.append(list(lst[start:]))
                else:
                    out.append(list(lst[start : end + 1]))
        self._ops.clear()
        return out


class _FakeLogRedis:
    def __init__(self):
        self.lists = {}
        self.kv = {}
        self.ttls = {}
        self.published = []

    def pipeline(self, transaction=False):
        return _FakeLogPipeline(self)

    def get(self, key):
        return self.kv.get(key)

    def set(self, key, val, ex=None):
        self.kv[key] = str(val)
        if ex is not None:
            self.ttls[key] = ex
        return True

    def exists(self, key):
        return 1 if key in self.kv else 0

    def expire(self, key, ttl):
        self.ttls[key] = ttl
        return True

    def decr(self, key):
        val = int(self.kv.get(key, 0)) - 1
        self.kv[key] = str(val)
        return val

    def delete(self, key):
        self.kv.pop(key, None)
        self.lists.pop(key, None)
        self.ttls.pop(key, None)
        return 1


def _install_stubs():
    fake = _FakeLogRedis()
    app_pkg = sys.modules.get("app")
    if app_pkg is None:
        app_pkg = types.ModuleType("app")
        app_pkg.__path__ = [os.path.join(BACKEND_ROOT, "app")]
        sys.modules["app"] = app_pkg

    utils_mod = types.ModuleType("app.utils")
    utils_mod.get_redis_client = lambda: fake
    sys.modules["app.utils"] = utils_mod

    redis_mod = types.ModuleType("app.core.redis")
    redis_mod.redis_manager = types.SimpleNamespace(get_redis=lambda: None)
    sys.modules["app.core.redis"] = redis_mod
    return fake


FAKE_REDIS = _install_stubs()

from app.core import user_log_context, user_logs  # noqa: E402


class TestUserLiveLogs(unittest.TestCase):
    def setUp(self):
        FAKE_REDIS.lists.clear()
        FAKE_REDIS.kv.clear()
        FAKE_REDIS.ttls.clear()
        FAKE_REDIS.published.clear()
        with user_logs._watch_cache_lock:
            user_logs._watch_cache.clear()

    def test_service_classification_and_noise_exclusion(self):
        self.assertEqual(user_log_context.classify_service_from_path("/api/v1/forex/bots"), "Forex")
        self.assertEqual(user_log_context.classify_service_from_path("/api/v1/trading/order"), "Trading")
        self.assertEqual(user_log_context.classify_service_from_path("/api/v1/grid-bot/start"), "Grid Bot")
        self.assertEqual(user_log_context.classify_service_from_path("/api/v1/market-depth/levels"), "OrderFlow")
        self.assertEqual(user_log_context.classify_service_from_path("/api/v1/quant-ai/chat"), "Quant AI")
        self.assertEqual(user_log_context.classify_service_from_path("/ws/sentinels"), "Sentinels")

        # Noisy health/heartbeat/self-log endpoints must be ignored
        self.assertIsNone(user_log_context.classify_service_from_path("/api/v1/auth/heartbeat"))
        self.assertIsNone(user_log_context.classify_service_from_path("/api/v1/system/ping"))
        self.assertIsNone(user_log_context.classify_service_from_path("/api/v1/admin/users/presence-summary"))
        self.assertIsNone(user_log_context.classify_service_from_path("/api/v1/admin/users/7/logs"))
        self.assertIsNone(user_log_context.classify_service_from_path("/ws/admin/user-logs/7"))

        self.assertEqual(user_log_context.classify_service_from_celery_task("run_forex_bots_task"), "Forex")
        self.assertEqual(user_log_context.classify_service_from_celery_task("run_backtest_task"), "Backtest")

    def test_zero_trust_redaction(self):
        raw = (
            'GET /ws?token=abc123secret Authorization: Bearer supersecret999 '
            '{"api_key":"AKIA12345","password":"MyPassword1!"} '
            'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyQGV4YW1wbGUuY29tIn0.signaturepart123'
        )
        cleaned = user_log_context.redact_sensitive_text(raw)
        self.assertNotIn("abc123secret", cleaned)
        self.assertNotIn("supersecret999", cleaned)
        self.assertNotIn("AKIA12345", cleaned)
        self.assertNotIn("MyPassword1!", cleaned)
        self.assertNotIn("signaturepart123", cleaned)
        self.assertIn("[REDACTED]", cleaned)
        self.assertIn("[JWT_REDACTED]", cleaned)

    def test_contextvars_bind_and_reset(self):
        self.assertEqual(user_log_context.get_user_log_context(), (None, None, "api"))
        toks = user_log_context.bind_user_log_context(42, "Forex", source="celery")
        self.assertEqual(user_log_context.get_user_log_context(), (42, "Forex", "celery"))
        user_log_context.reset_user_log_context(toks)
        self.assertEqual(user_log_context.get_user_log_context(), (None, None, "api"))

    def test_hybrid_mode_ring_bound_watch_refcount_and_bot_merge(self):
        # 1. Unwatched: verbose INFO log skipped, concise API summary & ERROR stored in ring, 0 pubsub
        skipped = user_logs.emit_user_log_sync(
            user_id=7, service="Forex", level="INFO", message="Verbose tick", verbose_only_when_watched=True
        )
        self.assertIsNone(skipped)
        self.assertEqual(len(FAKE_REDIS.published), 0)

        user_logs.emit_user_log_sync(user_id=7, service="Forex", level="INFO", message="GET /api/v1/forex -> 200 (21ms)")
        user_logs.emit_user_log_sync(
            user_id=7, service="Trading", level="ERROR", message="Insufficient margin", verbose_only_when_watched=True
        )
        self.assertEqual(len(FAKE_REDIS.published), 0)
        self.assertEqual(len(FAKE_REDIS.lists[user_logs.ring_key(7)]), 2)
        self.assertEqual(FAKE_REDIS.ttls[user_logs.ring_key(7)], user_logs.USER_LOG_RING_TTL_SEC)

        # 2. Watch mode refcount: 2 watchers -> stop 1 -> still watched -> stop 2nd -> unwatched
        user_logs.start_watching_user_logs_sync(7)
        user_logs.start_watching_user_logs_sync(7)
        self.assertTrue(user_logs.is_user_logs_watched(7))

        # Verbose INFO now publishes live over Pub/Sub without bloating ring buffer
        live_entry = user_logs.emit_user_log_sync(
            user_id=7, service="Forex", level="INFO", message="Verbose candle calc", verbose_only_when_watched=True
        )
        self.assertIsNotNone(live_entry)
        self.assertEqual(len(FAKE_REDIS.published), 1)
        self.assertEqual(FAKE_REDIS.published[0][0], user_logs.stream_channel(7))
        self.assertEqual(len(FAKE_REDIS.lists[user_logs.ring_key(7)]), 2)

        user_logs.stop_watching_user_logs_sync(7)
        self.assertTrue(user_logs.is_user_logs_watched(7))
        user_logs.stop_watching_user_logs_sync(7)
        self.assertFalse(user_logs.is_user_logs_watched(7))

        # 3. Ring buffer enforces strict 40-line cap
        for i in range(55):
            user_logs.emit_user_log_sync(user_id=7, service="Portfolio", level="INFO", message=f"Event #{i}")
        self.assertEqual(len(FAKE_REDIS.lists[user_logs.ring_key(7)]), user_logs.USER_LOG_MAX_RING_LINES)

        # 4. Merge history with user's active bot logs & verify active services list and HH:MM:SS timestamp parsing
        FAKE_REDIS.lists["bot_logs_list:99"] = [
            json.dumps({"time": "08:15:30", "type": "INFO", "message": "Placed BTC/USDT limit order"})
        ]
        hist = user_logs.get_user_log_history_sync(7, bot_entries=[(99, "Bots")], limit=80)
        self.assertIn("Portfolio", hist["services"])
        self.assertIn("Bots", hist["services"])
        bot_entries = [l for l in hist["logs"] if "[Bot #99]" in l["message"]]
        self.assertEqual(len(bot_entries), 1)
        self.assertIn("T08:15:30", bot_entries[0]["ts"])

        # 5. Clear on explicit logout frees ring buffer immediately
        user_logs.clear_user_logs_sync(7)
        self.assertNotIn(user_logs.ring_key(7), FAKE_REDIS.lists)


if __name__ == "__main__":
    unittest.main()

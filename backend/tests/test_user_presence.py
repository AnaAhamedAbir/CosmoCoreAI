import os
import sys
import time
import types
import unittest

BACKEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_ROOT not in sys.path:
    sys.path.insert(0, BACKEND_ROOT)


class _FakePipeline:
    def __init__(self, redis_store):
        self._store = redis_store
        self._ops = []

    def zadd(self, key, mapping):
        self._ops.append(("zadd", key, mapping))
        return self

    def zrem(self, key, *members):
        self._ops.append(("zrem", key, members))
        return self

    def zremrangebyscore(self, key, min_score, max_score):
        self._ops.append(("zremrangebyscore", key, min_score, max_score))
        return self

    def zcount(self, key, min_score, max_score):
        self._ops.append(("zcount", key, min_score, max_score))
        return self

    def zrangebyscore(self, key, min_score, max_score):
        self._ops.append(("zrangebyscore", key, min_score, max_score))
        return self

    def zscore(self, key, member):
        self._ops.append(("zscore", key, member))
        return self

    def hset(self, key, field, value):
        self._ops.append(("hset", key, field, value))
        return self

    def hget(self, key, field):
        self._ops.append(("hget", key, field))
        return self

    def execute(self):
        results = []
        for op in self._ops:
            cmd = op[0]
            if cmd == "zadd":
                _, key, mapping = op
                zset = self._store.zsets.setdefault(key, {})
                added = 0
                for m, s in mapping.items():
                    if str(m) not in zset:
                        added += 1
                    zset[str(m)] = float(s)
                results.append(added)
            elif cmd == "zrem":
                _, key, members = op
                zset = self._store.zsets.setdefault(key, {})
                removed = 0
                for m in members:
                    if str(m) in zset:
                        del zset[str(m)]
                        removed += 1
                results.append(removed)
            elif cmd == "zremrangebyscore":
                _, key, min_s, max_s = op
                zset = self._store.zsets.setdefault(key, {})
                lo = float("-inf") if min_s == "-inf" else float(min_s)
                hi = float("inf") if max_s == "+inf" else float(max_s)
                to_del = [m for m, sc in zset.items() if lo <= sc <= hi]
                for m in to_del:
                    del zset[m]
                results.append(len(to_del))
            elif cmd == "zcount":
                _, key, min_s, max_s = op
                zset = self._store.zsets.get(key, {})
                lo = float("-inf") if min_s == "-inf" else float(min_s)
                hi = float("inf") if max_s == "+inf" else float(max_s)
                results.append(sum(1 for sc in zset.values() if lo <= sc <= hi))
            elif cmd == "zrangebyscore":
                _, key, min_s, max_s = op
                zset = self._store.zsets.get(key, {})
                lo = float("-inf") if min_s == "-inf" else float(min_s)
                hi = float("inf") if max_s == "+inf" else float(max_s)
                results.append([m for m, sc in zset.items() if lo <= sc <= hi])
            elif cmd == "zscore":
                _, key, member = op
                results.append(self._store.zsets.get(key, {}).get(str(member)))
            elif cmd == "hset":
                _, key, field, value = op
                h = self._store.hashes.setdefault(key, {})
                h[str(field)] = str(value)
                results.append(1)
            elif cmd == "hget":
                _, key, field = op
                results.append(self._store.hashes.get(key, {}).get(str(field)))
        self._ops.clear()
        return results


class _FakeRedis:
    def __init__(self):
        self.zsets = {}
        self.hashes = {}

    def pipeline(self):
        return _FakePipeline(self)


def _install_presence_stubs():
    fake_redis = _FakeRedis()
    app_pkg = sys.modules.get("app")
    if app_pkg is None:
        app_pkg = types.ModuleType("app")
        app_pkg.__path__ = [os.path.join(BACKEND_ROOT, "app")]
        sys.modules["app"] = app_pkg

    utils_mod = types.ModuleType("app.utils")
    utils_mod.get_redis_client = lambda: fake_redis
    sys.modules["app.utils"] = utils_mod

    redis_mod = types.ModuleType("app.core.redis")
    redis_mod.redis_manager = types.SimpleNamespace(get_redis=lambda: None)
    sys.modules["app.core.redis"] = redis_mod

    return fake_redis


FAKE_REDIS = _install_presence_stubs()

from app.core import presence  # noqa: E402


class TestUserPresence(unittest.TestCase):
    def setUp(self):
        FAKE_REDIS.zsets.clear()
        FAKE_REDIS.hashes.clear()
        with presence._throttle_lock:
            presence._last_touch_monotonic.clear()

    def test_touch_count_batch_and_logout(self):
        presence.touch_user_presence_sync(101, force=True)
        presence.touch_user_presence_sync(102, force=True)

        self.assertEqual(presence.get_online_user_count_sync(), 2)
        self.assertEqual(presence.get_online_user_ids_sync(), {101, 102})

        batch = presence.get_users_presence_sync([101, 102, 999])
        self.assertTrue(batch[101]["is_online"])
        self.assertIsNotNone(batch[101]["last_seen_at"])
        self.assertTrue(batch[102]["is_online"])
        self.assertFalse(batch[999]["is_online"])
        self.assertIsNone(batch[999]["last_seen_at"])

        # Explicit logout marks user offline immediately while retaining last_seen_at
        presence.mark_user_offline_sync(101)
        self.assertEqual(presence.get_online_user_count_sync(), 1)
        self.assertEqual(presence.get_online_user_ids_sync(), {102})

        batch_after = presence.get_users_presence_sync([101, 102])
        self.assertFalse(batch_after[101]["is_online"])
        self.assertIsNotNone(batch_after[101]["last_seen_at"])
        self.assertTrue(batch_after[102]["is_online"])

    def test_stale_user_expires_after_ttl(self):
        now_ts = time.time()
        FAKE_REDIS.zsets[presence.ONLINE_ZSET_KEY] = {
            "201": now_ts - 10,
            "202": now_ts - (presence.ONLINE_TTL_SECONDS + 30),
        }
        FAKE_REDIS.hashes[presence.LAST_SEEN_HASH_KEY] = {
            "201": str(now_ts - 10),
            "202": str(now_ts - (presence.ONLINE_TTL_SECONDS + 30)),
        }

        self.assertEqual(presence.get_online_user_count_sync(), 1)
        self.assertEqual(presence.get_online_user_ids_sync(), {201})

        batch = presence.get_users_presence_sync([201, 202])
        self.assertTrue(batch[201]["is_online"])
        self.assertFalse(batch[202]["is_online"])
        self.assertIsNotNone(batch[202]["last_seen_at"])

    def test_in_process_throttle_skips_rapid_non_forced_touches(self):
        presence.touch_user_presence_sync(301, force=False)
        first_score = FAKE_REDIS.zsets[presence.ONLINE_ZSET_KEY]["301"]

        # Modify score in fake redis to detect if a non-forced call writes again within throttle window
        FAKE_REDIS.zsets[presence.ONLINE_ZSET_KEY]["301"] = first_score - 5.0
        presence.touch_user_presence_sync(301, force=False)
        self.assertAlmostEqual(FAKE_REDIS.zsets[presence.ONLINE_ZSET_KEY]["301"], first_score - 5.0, places=3)

        # Forced touch (e.g. login / heartbeat) bypasses throttle
        presence.touch_user_presence_sync(301, force=True)
        self.assertGreater(FAKE_REDIS.zsets[presence.ONLINE_ZSET_KEY]["301"], first_score - 5.0)


if __name__ == "__main__":
    unittest.main()

"""
Backtester SaaS Package A — Backend Unit & Integration Test Suite
=================================================================
Covers:
  1. Buy & Hold Benchmark curve alignment + benchmark_return_pct + alpha_pct
     (native built-in & sandboxed custom strategy paths + edge cases)
  2. Live SaaS Quota Status (GET /backtest/quota: Free vs Pro vs Superuser,
     strictly non-destructive / never increments counters)
  3. Persistent DB History Snapshots (zlib compress/decompress, >5000 candle cap,
     reload via /history/{task_id}/result and /status/{task_id} after Redis expiry,
     has_snapshot flag on /history, cross-tenant IDOR 403 rejection)
  4. My Custom Strategies CRUD (/strategies/my-custom GET/PUT/duplicate/DELETE,
     rename collision 409, Free 403 on code edit, AST & inheritance check,
     cross-tenant & path traversal protection)
  5. Stage progress metadata in publish_task_status & BacktestEngine.run()
  6. Alembic migration o5d6e7f8a9b0 revision chain & syntax check
"""

import ast
import json
import os
import shutil
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

BACKEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_ROOT not in sys.path:
    sys.path.insert(0, BACKEND_ROOT)


VALID_CUSTOM_STRATEGY = """
import backtrader as bt
from app.strategies.base_strategy import BaseStrategy


class PkgACustomStrat(BaseStrategy):
    params = (
        ("fast_period", 5),
        ("slow_period", 15),
    )

    def __init__(self):
        super().__init__()
        self.fast = bt.indicators.EMA(self.data.close, period=self.params.fast_period)
        self.slow = bt.indicators.EMA(self.data.close, period=self.params.slow_period)
        self.crossover = bt.indicators.CrossOver(self.fast, self.slow)

    def next(self):
        if self.order:
            return
        if not self.position and self.crossover > 0:
            self.order = self.buy()
        elif self.position and self.crossover < 0:
            self.order = self.close()
"""


def _make_trending_ohlcv_df(n_bars: int = 240, start_price: float = 100.0, end_price: float = 140.0):
    import numpy as np
    import pandas as pd

    idx = pd.date_range("2025-01-01", periods=n_bars, freq="1h")
    trend = np.linspace(start_price, end_price, n_bars)
    wave = 6.0 * np.sin(np.linspace(0, 10 * np.pi, n_bars))
    close = np.maximum(1.0, trend + wave)
    close[0] = start_price
    close[-1] = end_price
    open_ = np.roll(close, 1)
    open_[0] = close[0]
    high = np.maximum(open_, close) * 1.005
    low = np.minimum(open_, close) * 0.995
    vol = np.full(n_bars, 250.0)
    return pd.DataFrame(
        {"open": open_, "high": high, "low": low, "close": close, "volume": vol},
        index=idx,
    )


class TestBenchmarkAndAlphaMath(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            import backtrader  # noqa: F401
            import pandas  # noqa: F401
            import numpy  # noqa: F401
            from app.services.backtest_engine import BacktestEngine  # noqa: F401
            cls._has_deps = True
        except ImportError as exc:
            cls._has_deps = False
            cls._skip_reason = f"Quant deps absent in host python: {exc}"

    def setUp(self):
        if not self._has_deps:
            self.skipTest(self._skip_reason)

    def test_native_backtest_benchmark_and_alpha_alignment(self):
        from app.services.backtest_engine import BacktestEngine

        df = _make_trending_ohlcv_df(240, start_price=100.0, end_price=140.0)
        engine = BacktestEngine()
        stages = []
        res = engine.run(
            db=MagicMock(),
            symbol="BTC/USDT",
            timeframe="1h",
            strategy_name="EMA Crossover",
            initial_cash=10000.0,
            params={"fast_period": 5, "slow_period": 15},
            df_data=df,
            user_id=1,
            stage_callback=lambda st, pct: stages.append((st, pct)),
        )
        self.assertEqual(res.get("status"), "success", f"Backtest failed: {res}")
        self.assertEqual(res["benchmark_return_pct"], 40.0)
        self.assertAlmostEqual(
            res["alpha_pct"],
            round(res["profit_percent"] - res["benchmark_return_pct"], 2),
            places=2,
        )
        eq = res["equity_curve"]
        bm = res["benchmark_equity_curve"]
        self.assertEqual(len(bm), len(eq))
        self.assertEqual([p["time"] for p in bm], [p["time"] for p in eq])
        self.assertAlmostEqual(bm[-1]["value"], 14000.0, delta=50.0)

        stage_names = [s[0] for s in stages]
        self.assertIn("loading_data", stage_names)
        self.assertIn("executing", stage_names)
        self.assertIn("analyzing", stage_names)
        json.dumps(res, allow_nan=False)

    def test_sandboxed_backtest_benchmark_and_alpha_with_stage(self):
        from app.services import backtest_engine as be_mod
        from app.services.backtest_engine import BacktestEngine

        df = _make_trending_ohlcv_df(120, start_price=200.0, end_price=250.0)
        ts_list = (df.index.astype("int64") // 10**9).tolist()
        fake_eq = [{"time": int(ts_list[i]), "value": round(10000.0 + i * 25.0, 2)} for i in range(0, len(ts_list), 4)]
        fake_sb = MagicMock()
        fake_sb.execute.return_value = {
            "status": "success",
            "sandboxed": True,
            "final_value": 13000.0,
            "profit_percent": 30.0,
            "total_trades": 4,
            "equity_curve": fake_eq,
            "daily_returns": {},
            "trade_analysis": {"total_closed": 4, "win_rate": 75.0},
            "trades_log": [],
            "closed_trades": [],
            "analytics_breakdown": {},
            "trade_pnls": [1000.0, 1000.0, 500.0, 500.0],
        }

        custom_root = os.path.abspath(os.path.join(BACKEND_ROOT, "app", "strategies", "custom"))
        user_dir = os.path.join(custom_root, "user_919191")
        os.makedirs(user_dir, exist_ok=True)
        strat_path = os.path.join(user_dir, "PkgACustomStrat.py")
        orig_client = be_mod.sandbox_client
        try:
            with open(strat_path, "w", encoding="utf-8") as f:
                f.write(VALID_CUSTOM_STRATEGY)
            be_mod.sandbox_client = fake_sb
            engine = BacktestEngine()
            stages = []
            res = engine.run(
                db=MagicMock(),
                symbol="ETH/USDT",
                timeframe="1h",
                strategy_name="PkgACustomStrat",
                initial_cash=10000.0,
                params={},
                df_data=df,
                user_id=919191,
                stage_callback=lambda st, pct: stages.append((st, pct)),
            )
            self.assertEqual(res.get("status"), "success")
            self.assertTrue(res.get("sandboxed"))
            self.assertEqual(res["benchmark_return_pct"], 25.0)
            self.assertEqual(res["alpha_pct"], 5.0)
            self.assertEqual(len(res["benchmark_equity_curve"]), len(fake_eq))
            self.assertEqual([p["time"] for p in res["benchmark_equity_curve"]], [p["time"] for p in fake_eq])
            stage_names = [s[0] for s in stages]
            self.assertIn("sandbox_executing", stage_names)
            self.assertIn("analyzing", stage_names)
            json.dumps(res, allow_nan=False)
        finally:
            be_mod.sandbox_client = orig_client
            shutil.rmtree(user_dir, ignore_errors=True)

    def test_benchmark_zero_first_close_edge_case(self):
        import pandas as pd
        from app.services.backtest_engine import BacktestEngine

        idx = pd.date_range("2025-01-01", periods=5, freq="1h")
        df = pd.DataFrame(
            {"open": [0.0] * 5, "high": [1.0] * 5, "low": [0.0] * 5, "close": [0.0, 1.0, 2.0, 3.0, 4.0], "volume": [10.0] * 5},
            index=idx,
        )
        curve, bm_ret, alpha = BacktestEngine()._compute_benchmark_metrics(df, 10000.0, 12.5, [])
        self.assertEqual(curve, [])
        self.assertEqual(bm_ret, 0.0)
        self.assertEqual(alpha, 12.5)


class TestBacktestQuotaEndpoint(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            from app.api.v1.endpoints import backtest as bt_ep  # noqa: F401
            from app.core import quotas  # noqa: F401
            cls._has_deps = True
        except ImportError as exc:
            cls._has_deps = False
            cls._skip_reason = f"FastAPI deps absent in host python: {exc}"

    def setUp(self):
        if not self._has_deps:
            self.skipTest(self._skip_reason)

    def test_quota_endpoint_free_pro_superuser_and_non_incrementing(self):
        from app.api.v1.endpoints import backtest as bt_ep
        from app.core import quotas

        store = {}
        fake_redis = MagicMock()
        fake_redis.get.side_effect = lambda k: store.get(k)
        fake_redis.incr.side_effect = lambda k: store.__setitem__(k, int(store.get(k, 0)) + 1) or store[k]
        fake_redis.decr.side_effect = lambda k: store.__setitem__(k, max(0, int(store.get(k, 0)) - 1)) or store[k]

        free_user = SimpleNamespace(id=301, is_superuser=False, is_pro=False, plan_tier="free")
        pro_user = SimpleNamespace(id=302, is_superuser=False, is_pro=True, plan_tier="pro")
        super_user = SimpleNamespace(id=303, is_superuser=True, is_pro=False, plan_tier="free")

        with patch.object(quotas.utils, "get_redis_client", return_value=fake_redis):
            # Calling GET /quota repeatedly must NEVER increment Redis counters
            q1 = bt_ep.get_backtest_quota(current_user=free_user)
            q2 = bt_ep.get_backtest_quota(current_user=free_user)
            self.assertEqual(q1["plan_tier"], "free")
            self.assertFalse(q1["is_superuser"])
            self.assertFalse(q1["unlimited"])
            self.assertEqual(q1["daily_limit"], 10)
            self.assertEqual(q1["used_today"], 0)
            self.assertEqual(q1["remaining_today"], 10)
            self.assertFalse(q1["custom_python_enabled"])
            self.assertEqual(q1["max_grid_combinations"], 500)
            self.assertTrue(q1["reset_at_utc"].endswith("Z"))
            self.assertEqual(q2["used_today"], 0)
            self.assertEqual(fake_redis.incr.call_count, 0)

            # After 3 runs, remaining drops accurately
            for _ in range(3):
                quotas.check_and_increment_backtest_quota(free_user)
            q3 = bt_ep.get_backtest_quota(current_user=free_user)
            self.assertEqual(q3["used_today"], 3)
            self.assertEqual(q3["remaining_today"], 7)

            # Pro user is unlimited with custom Python enabled
            qp = bt_ep.get_backtest_quota(current_user=pro_user)
            self.assertEqual(qp["plan_tier"], "pro")
            self.assertTrue(qp["unlimited"])
            self.assertIsNone(qp["daily_limit"])
            self.assertIsNone(qp["remaining_today"])
            self.assertTrue(qp["custom_python_enabled"])

            # Superuser is enterprise + unlimited
            qs_res = bt_ep.get_backtest_quota(current_user=super_user)
            self.assertEqual(qs_res["plan_tier"], "enterprise")
            self.assertTrue(qs_res["is_superuser"])
            self.assertTrue(qs_res["unlimited"])
            self.assertIsNone(qs_res["daily_limit"])
            self.assertIsNone(qs_res["remaining_today"])
            self.assertTrue(qs_res["custom_python_enabled"])


class TestPersistentSnapshotsAndIDOR(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            from sqlalchemy import create_engine  # noqa: F401
            from sqlalchemy.orm import sessionmaker  # noqa: F401
            from fastapi import HTTPException  # noqa: F401
            from app.models.backtest import Backtest  # noqa: F401
            from app.services.backtest_engine import compress_backtest_snapshot, decompress_backtest_snapshot  # noqa: F401
            from app.api.v1.endpoints import backtest as bt_ep  # noqa: F401
            cls._has_deps = True
        except ImportError as exc:
            cls._has_deps = False
            cls._skip_reason = f"SQLAlchemy/FastAPI deps absent in host python: {exc}"

    def setUp(self):
        if not self._has_deps:
            self.skipTest(self._skip_reason)

    def test_snapshot_compression_caps_candles_and_preserves_analytics(self):
        from app.services.backtest_engine import compress_backtest_snapshot, decompress_backtest_snapshot

        big_candles = [[1700000000 + i * 60, 100.0, 101.0, 99.0, 100.5, 10.0] for i in range(8500)]
        original = {
            "status": "success",
            "sandboxed": True,
            "symbol": "BTC/USDT",
            "profit_percent": 18.4,
            "benchmark_return_pct": 10.0,
            "alpha_pct": 8.4,
            "candle_data": big_candles,
            "equity_curve": [{"time": 1700000000, "value": 10000.0}, {"time": 1700510000, "value": 11840.0}],
            "benchmark_equity_curve": [{"time": 1700000000, "value": 10000.0}, {"time": 1700510000, "value": 11000.0}],
            "closed_trades": [{"id": 1, "side": "LONG", "pnl_net": 1840.0}],
            "trades_log": [{"type": "buy", "price": 100.0, "size": 10.0, "time": 1700000000}],
            "monte_carlo": {"median_equity": 11800.0},
            "advanced_metrics": {"sharpe": 1.85, "max_drawdown": -4.2},
            "trade_analysis": {"total_closed": 1, "win_rate": 100.0},
            "report_file": "report_BTC_1h_abc.pdf",
        }
        blob = compress_backtest_snapshot(original)
        self.assertIsInstance(blob, bytes)
        restored = decompress_backtest_snapshot(blob)
        self.assertIsNotNone(restored)
        self.assertLessEqual(len(restored["candle_data"]), 5000)
        self.assertEqual(restored["candle_data"][0], big_candles[0])
        self.assertEqual(restored["candle_data"][-1], big_candles[-1])
        self.assertEqual(restored["alpha_pct"], 8.4)
        self.assertEqual(restored["benchmark_equity_curve"], original["benchmark_equity_curve"])
        self.assertEqual(restored["closed_trades"], original["closed_trades"])
        self.assertEqual(restored["monte_carlo"], original["monte_carlo"])
        self.assertTrue(restored["sandboxed"])
        self.assertEqual(restored["report_file"], "report_BTC_1h_abc.pdf")

    def test_db_snapshot_reload_after_redis_expiry_and_idor_block(self):
        from fastapi import HTTPException
        from sqlalchemy import create_engine
        from sqlalchemy.orm import sessionmaker
        from app.models.backtest import Backtest
        from app.services.backtest_engine import compress_backtest_snapshot
        from app.api.v1.endpoints import backtest as bt_ep

        engine = create_engine("sqlite:///:memory:")
        Backtest.__table__.create(bind=engine, checkfirst=True)
        SessionLocal = sessionmaker(bind=engine)
        db = SessionLocal()

        try:
            snap_payload = {
                "status": "success",
                "symbol": "SOL/USDT",
                "timeframe": "1h",
                "strategy": "EMA Crossover",
                "profit_percent": 22.5,
                "benchmark_return_pct": 12.0,
                "alpha_pct": 10.5,
                "equity_curve": [{"time": 1700000000, "value": 10000.0}],
                "benchmark_equity_curve": [{"time": 1700000000, "value": 10000.0}],
                "sandboxed": False,
            }
            rec_with_snap = Backtest(
                owner_id=10,
                strategy="EMA Crossover",
                symbol="SOL/USDT",
                timeframe="1h",
                initial_cash=10000.0,
                final_equity=12250.0,
                profit_percent=22.5,
                max_drawdown=-5.0,
                win_rate=60.0,
                sharpe_ratio=1.6,
                status="COMPLETED",
                task_id="task-expired-redis-001",
                result_snapshot_gz=compress_backtest_snapshot(snap_payload),
                created_at=datetime.now(timezone.utc),
            )
            rec_without_snap = Backtest(
                owner_id=10,
                strategy="RSI (Standard)",
                symbol="BTC/USDT",
                timeframe="4h",
                initial_cash=10000.0,
                final_equity=10100.0,
                profit_percent=1.0,
                max_drawdown=-2.0,
                win_rate=50.0,
                sharpe_ratio=0.4,
                status="COMPLETED",
                task_id="task-no-snap-002",
                result_snapshot_gz=None,
                created_at=datetime.now(timezone.utc),
            )
            db.add_all([rec_with_snap, rec_without_snap])
            db.commit()

            owner_user = SimpleNamespace(id=10, is_superuser=False)
            other_user = SimpleNamespace(id=20, is_superuser=False)
            admin_user = SimpleNamespace(id=1, is_superuser=True)

            # 1. GET /history includes accurate has_snapshot flags
            hist = bt_ep.get_backtest_history(limit=30, db=db, current_user=owner_user)
            by_tid = {h["task_id"]: h for h in hist}
            self.assertTrue(by_tid["task-expired-redis-001"]["has_snapshot"])
            self.assertFalse(by_tid["task-no-snap-002"]["has_snapshot"])

            # Simulate expired Celery Redis result (PENDING)
            pending_res = SimpleNamespace(state="PENDING", result=None, info=None)
            with patch.object(bt_ep, "AsyncResult", return_value=pending_res), \
                 patch.object(bt_ep, "verify_task_access", return_value=False), \
                 patch.object(bt_ep, "get_task_owner", return_value=None):

                # 2. Owner fetches persisted snapshot via /history/{task_id}/result
                loaded = bt_ep.get_backtest_history_result("task-expired-redis-001", db=db, current_user=owner_user)
                self.assertEqual(loaded["symbol"], "SOL/USDT")
                self.assertEqual(loaded["alpha_pct"], 10.5)

                # 3. Owner polling /status/{task_id} after Redis expiry gets Completed + result
                status_resp = bt_ep.get_backtest_status("task-expired-redis-001", db=db, current_user=owner_user)
                self.assertEqual(status_resp["status"], "Completed")
                self.assertEqual(status_resp["task_id"], "task-expired-redis-001")
                self.assertEqual(status_resp["result"]["profit_percent"], 22.5)

                # 4. Cross-tenant IDOR rejected with 403 on BOTH endpoints
                with self.assertRaises(HTTPException) as ctx_res:
                    bt_ep.get_backtest_history_result("task-expired-redis-001", db=db, current_user=other_user)
                self.assertEqual(ctx_res.exception.status_code, 403)

                with self.assertRaises(HTTPException) as ctx_st:
                    bt_ep.get_backtest_status("task-expired-redis-001", db=db, current_user=other_user)
                self.assertEqual(ctx_st.exception.status_code, 403)

                # 5. Superuser can inspect owner's snapshot
                admin_loaded = bt_ep.get_backtest_history_result("task-expired-redis-001", db=db, current_user=admin_user)
                self.assertEqual(admin_loaded["symbol"], "SOL/USDT")

                # 6. Missing snapshot & expired Redis returns 404
                with self.assertRaises(HTTPException) as ctx_404:
                    bt_ep.get_backtest_history_result("task-no-snap-002", db=db, current_user=owner_user)
                self.assertEqual(ctx_404.exception.status_code, 404)
        finally:
            db.close()


class TestMyCustomStrategiesCRUD(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            from fastapi import HTTPException  # noqa: F401
            from app.api.v1.endpoints import strategies as strat_ep  # noqa: F401
            cls._has_deps = True
        except ImportError as exc:
            cls._has_deps = False
            cls._skip_reason = f"FastAPI deps absent in host python: {exc}"

    def setUp(self):
        if not self._has_deps:
            self.skipTest(self._skip_reason)

    def test_full_crud_lifecycle_and_security(self):
        from fastapi import HTTPException
        from app.api.v1.endpoints import strategies as strat_ep

        tmp_dir = tempfile.mkdtemp(prefix="my_custom_crud_")
        orig_upload_dir = strat_ep.UPLOAD_DIR
        try:
            strat_ep.UPLOAD_DIR = tmp_dir
            user_a_pro = SimpleNamespace(id=501, is_superuser=False, is_pro=True, plan_tier="pro")
            user_a_free = SimpleNamespace(id=501, is_superuser=False, is_pro=False, plan_tier="free")
            user_b_pro = SimpleNamespace(id=502, is_superuser=False, is_pro=True, plan_tier="pro")

            # Seed User A (2 strategies) and User B (1 secret strategy)
            dir_a = os.path.join(tmp_dir, "user_501")
            dir_b = os.path.join(tmp_dir, "user_502")
            os.makedirs(dir_a, exist_ok=True)
            os.makedirs(dir_b, exist_ok=True)

            path_a1 = os.path.join(dir_a, "AlphaOne.py")
            with open(path_a1, "w", encoding="utf-8") as f:
                f.write(VALID_CUSTOM_STRATEGY)
            time.sleep(0.02)
            path_a2 = os.path.join(dir_a, "BetaTwo.py")
            with open(path_a2, "w", encoding="utf-8") as f:
                f.write(VALID_CUSTOM_STRATEGY)
            with open(os.path.join(dir_b, "UserBSecret.py"), "w", encoding="utf-8") as f:
                f.write(VALID_CUSTOM_STRATEGY)

            # 1. GET /my-custom returns ONLY User A's files sorted newest first
            listed_a = strat_ep.list_my_custom_strategies(current_user=user_a_pro)
            self.assertEqual([x["name"] for x in listed_a], ["BetaTwo", "AlphaOne"])
            self.assertEqual(listed_a[0]["strategy_key"], "user_501/BetaTwo")
            self.assertGreater(listed_a[0]["size_bytes"], 50)
            self.assertIn("class PkgACustomStrat", listed_a[0]["code_preview"])

            # 2. Duplicate (default name + auto-increment)
            dup1 = strat_ep.duplicate_my_custom_strategy("AlphaOne", body=None, current_user=user_a_pro)
            self.assertEqual(dup1["name"], "AlphaOne_copy")
            self.assertEqual(dup1["strategy_key"], "user_501/AlphaOne_copy")
            dup2 = strat_ep.duplicate_my_custom_strategy("AlphaOne", body=None, current_user=user_a_pro)
            self.assertEqual(dup2["name"], "AlphaOne_copy_2")

            # 3. Rename via PUT + collision check (409)
            renamed = strat_ep.update_my_custom_strategy(
                "AlphaOne_copy",
                strat_ep.UpdateCustomStrategyRequest(new_name="AlphaRenamed"),
                current_user=user_a_pro,
            )
            self.assertEqual(renamed["name"], "AlphaRenamed")
            self.assertEqual(renamed["strategy_key"], "user_501/AlphaRenamed")
            self.assertFalse(os.path.exists(os.path.join(dir_a, "AlphaOne_copy.py")))
            self.assertTrue(os.path.isfile(os.path.join(dir_a, "AlphaRenamed.py")))

            with self.assertRaises(HTTPException) as ctx_409:
                strat_ep.update_my_custom_strategy(
                    "AlphaRenamed",
                    strat_ep.UpdateCustomStrategyRequest(new_name="BetaTwo"),
                    current_user=user_a_pro,
                )
            self.assertEqual(ctx_409.exception.status_code, 409)

            # 4. Code edit: Free user blocked (403); malicious AST blocked (400); non-Strategy blocked (400); Pro succeeds
            with self.assertRaises(HTTPException) as ctx_free:
                strat_ep.update_my_custom_strategy(
                    "AlphaRenamed",
                    strat_ep.UpdateCustomStrategyRequest(code=VALID_CUSTOM_STRATEGY),
                    current_user=user_a_free,
                )
            self.assertEqual(ctx_free.exception.status_code, 403)

            with self.assertRaises(HTTPException) as ctx_ast:
                strat_ep.update_my_custom_strategy(
                    "AlphaRenamed",
                    strat_ep.UpdateCustomStrategyRequest(code="import os\nclass Bad(BaseStrategy):\n  def next(self): os.system('id')"),
                    current_user=user_a_pro,
                )
            self.assertEqual(ctx_ast.exception.status_code, 400)

            with self.assertRaises(HTTPException) as ctx_cls:
                strat_ep.update_my_custom_strategy(
                    "AlphaRenamed",
                    strat_ep.UpdateCustomStrategyRequest(code="class NotAStrategy:\n    x = 1\n"),
                    current_user=user_a_pro,
                )
            self.assertEqual(ctx_cls.exception.status_code, 400)

            edited = strat_ep.update_my_custom_strategy(
                "AlphaRenamed",
                strat_ep.UpdateCustomStrategyRequest(code=VALID_CUSTOM_STRATEGY + "\n# updated\n"),
                current_user=user_a_pro,
            )
            self.assertEqual(edited["status"], "success")

            # 5. Cross-tenant & path traversal protections
            with self.assertRaises(HTTPException) as ctx_trav:
                strat_ep.delete_my_custom_strategy("../user_502/UserBSecret", current_user=user_a_pro)
            self.assertEqual(ctx_trav.exception.status_code, 400)

            with self.assertRaises(HTTPException) as ctx_cross:
                strat_ep.delete_my_custom_strategy("UserBSecret", current_user=user_a_pro)
            self.assertEqual(ctx_cross.exception.status_code, 404)
            self.assertTrue(os.path.isfile(os.path.join(dir_b, "UserBSecret.py")))

            # 6. Delete own strategy cleanly
            deleted = strat_ep.delete_my_custom_strategy("AlphaRenamed", current_user=user_a_pro)
            self.assertEqual(deleted["status"], "deleted")
            self.assertEqual(deleted["name"], "AlphaRenamed")
            self.assertFalse(os.path.exists(os.path.join(dir_a, "AlphaRenamed.py")))

            # User B's file remains untouched
            listed_b = strat_ep.list_my_custom_strategies(current_user=user_b_pro)
            self.assertEqual([x["name"] for x in listed_b], ["UserBSecret"])
        finally:
            strat_ep.UPLOAD_DIR = orig_upload_dir
            shutil.rmtree(tmp_dir, ignore_errors=True)


class TestStageMetadataAndMigration(unittest.TestCase):
    def test_migration_o5d6e7f8a9b0_syntax_and_chain(self):
        mig_path = os.path.join(
            BACKEND_ROOT, "alembic", "versions", "o5d6e7f8a9b0_add_backtest_result_snapshot.py"
        )
        self.assertTrue(os.path.isfile(mig_path))
        src = open(mig_path, "r", encoding="utf-8").read()
        ast.parse(src, filename=mig_path)
        self.assertIn('revision: str = "o5d6e7f8a9b0"', src)
        self.assertIn('down_revision: Union[str, Sequence[str], None] = "n4c5d6e7f8a9"', src)
        self.assertIn("result_snapshot_gz", src)

    def test_publish_task_status_emits_stage(self):
        try:
            from app import tasks as tasks_mod
        except ImportError as exc:
            self.skipTest(f"Celery deps absent in host python: {exc}")

        fake_redis = MagicMock()
        with patch.object(tasks_mod.utils, "get_redis_client", return_value=fake_redis):
            tasks_mod.publish_task_status(
                "BACKTEST", "tid-123", "processing", 25, user_id=7, stage="sandbox_executing"
            )
        fake_redis.publish.assert_called_once()
        channel, payload_str = fake_redis.publish.call_args[0]
        self.assertEqual(channel, "task_updates")
        msg = json.loads(payload_str)
        self.assertEqual(msg["stage"], "sandbox_executing")
        self.assertEqual(msg["progress"], 25)
        self.assertEqual(msg["user_id"], 7)


if __name__ == "__main__":
    unittest.main()

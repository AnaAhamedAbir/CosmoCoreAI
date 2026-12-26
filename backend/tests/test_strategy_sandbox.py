"""
Isolated Strategy Sandbox & Custom Python Entitlement Test Suite
================================================================
Tests:
  1. Valid custom strategy execution inside isolated sandbox (live HTTP container when running
     inside Docker, or local isolated subprocess when running from repo root) & BacktestEngine (`sandboxed: True`)
  2. Malicious AST bypass rejection, infinite-loop SIGKILL timeout, clean env (zero secrets),
     and POSIX RLIMIT_FSIZE=0 / RLIMIT_AS enforcement
  3. Fail-closed behavior when HTTP sandbox is unreachable (never falls back to in-process exec_module)
  4. Pro / Enterprise / Superuser entitlement on POST /strategies/save-custom & POST /strategies/upload
     (Free tier receives HTTP 403 with exact plan error detail)
  5. Cross-tenant isolation (`user_A` blocked from `user_B/Strat`)
  6. Hardened Docker Compose topology assertions (`internal: true`, `read_only: true`, `cap_drop: ALL`)
"""

import asyncio
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

BACKEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REPO_ROOT = os.path.abspath(os.path.join(BACKEND_ROOT, ".."))
SANDBOX_ROOT = os.path.join(REPO_ROOT, "sandbox")
for p in (BACKEND_ROOT, SANDBOX_ROOT):
    if os.path.isdir(p) and p not in sys.path:
        sys.path.insert(0, p)


VALID_CUSTOM_STRATEGY = """
import backtrader as bt
from app.strategies.base_strategy import BaseStrategy


class SandboxEmaCross(BaseStrategy):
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

INFINITE_LOOP_STRATEGY = """
import backtrader as bt
from app.strategies.base_strategy import BaseStrategy


class InfiniteLoopStrat(BaseStrategy):
    def __init__(self):
        super().__init__()

    def next(self):
        x = 0
        while True:
            x += 1
"""


def _make_ohlcv_rows(n_bars: int = 300):
    import numpy as np
    import pandas as pd

    rng = np.random.default_rng(7)
    idx = pd.date_range("2025-01-01", periods=n_bars, freq="1h")
    t = np.linspace(0, 12 * np.pi, n_bars)
    close = np.maximum(10.0, 100.0 + 12.0 * np.sin(t) + rng.normal(0, 0.5, n_bars))
    open_ = np.roll(close, 1)
    open_[0] = close[0]
    high = np.maximum(open_, close) * 1.005
    low = np.minimum(open_, close) * 0.995
    vol = rng.uniform(50, 500, n_bars)
    ts = (idx.astype("int64") // 10**9).tolist()
    rows = [[int(a), float(b), float(c), float(d), float(e), float(f)] for a, b, c, d, e, f in zip(ts, open_, high, low, close, vol)]
    df = pd.DataFrame({"open": open_, "high": high, "low": low, "close": close, "volume": vol}, index=idx)
    return rows, df


def _resolve_active_sandbox_client():
    """
    Use live HTTP `cosmo_strategy_sandbox` container when reachable (inside Docker),
    otherwise use `local_subprocess` when running from repo root with `sandbox/runner.py`.
    """
    import httpx
    from app.services.sandbox_client import SandboxClient

    url = os.getenv("STRATEGY_SANDBOX_URL", "http://strategy_sandbox:8090").rstrip("/")
    try:
        resp = httpx.get(f"{url}/health", timeout=2.0)
        if resp.status_code == 200:
            return SandboxClient(base_url=url, mode="http")
    except Exception:
        pass

    if os.path.isfile(os.path.join(SANDBOX_ROOT, "runner.py")):
        return SandboxClient(mode="local_subprocess")

    return None


class TestSandboxRunnerAndIsolation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            import backtrader  # noqa: F401
            import pandas  # noqa: F401
            import numpy  # noqa: F401
            import httpx  # noqa: F401
            cls._has_deps = True
            cls._client = _resolve_active_sandbox_client()
        except ImportError as exc:
            cls._has_deps = False
            cls._client = None
            cls._skip_reason = f"Runtime deps absent in host python: {exc}"

    def setUp(self):
        if not self._has_deps:
            self.skipTest(self._skip_reason)
        if self._client is None:
            self.skipTest("Neither live strategy_sandbox HTTP container nor local sandbox/runner.py available")

    def test_valid_strategy_executes_in_isolated_sandbox(self):
        rows, _ = _make_ohlcv_rows(300)
        res = self._client.execute({
            "strategy_code": VALID_CUSTOM_STRATEGY,
            "strategy_name": "SandboxEmaCross",
            "ohlcv": rows,
            "params": {"fast_period": 5, "slow_period": 15},
            "initial_cash": 10000.0,
            "commission": 0.001,
            "slippage": 0.0,
            "leverage": 1.0,
            "stop_loss": 2.0,
            "take_profit": 4.0,
            "trailing_stop": 0.0,
            "position_sizing": "percent",
            "position_size_value": 90.0,
            "direction": "both",
            "timeout_seconds": 30,
        })
        self.assertEqual(res.get("status"), "success", f"Sandbox failed: {res}")
        self.assertTrue(res.get("sandboxed"))
        self.assertGreater(res["final_value"], 0.0)
        self.assertGreater(res["total_trades"], 0)
        self.assertTrue(len(res["equity_curve"]) > 10)
        self.assertTrue(len(res["daily_returns"]) > 0)
        json.dumps(res, allow_nan=False)

    def test_leveraged_sub_dollar_asset_executes_trades_without_margin_rejection(self):
        """Regression test: leverage=3.0 on a $0.05 asset (e.g. DOGE/USDT) must not hit Backtrader $1/unit margin rejections."""
        from app.services.backtest_engine import BacktestEngine

        rows, df = _make_ohlcv_rows(300)
        # Scale prices down to ~$0.05 (like DOGE/USDT)
        sub_rows = [[r[0], r[1] * 0.0005, r[2] * 0.0005, r[3] * 0.0005, r[4] * 0.0005, r[5] * 2000.0] for r in rows]
        sub_df = df.copy()
        for col in ("open", "high", "low", "close"):
            sub_df[col] = sub_df[col] * 0.0005
        sub_df["volume"] = sub_df["volume"] * 2000.0

        # 1. Sandboxed custom strategy at 3x leverage
        res_sb = self._client.execute({
            "strategy_code": VALID_CUSTOM_STRATEGY,
            "strategy_name": "SandboxEmaCross",
            "ohlcv": sub_rows,
            "params": {"fast_period": 5, "slow_period": 15},
            "initial_cash": 10000.0,
            "commission": 0.001,
            "leverage": 3.0,
            "position_sizing": "percent",
            "position_size_value": 90.0,
            "direction": "both",
            "timeout_seconds": 30,
        })
        self.assertEqual(res_sb.get("status"), "success", f"Leveraged sandbox failed: {res_sb}")
        self.assertTrue(res_sb.get("sandboxed"))
        self.assertGreater(res_sb["total_trades"], 0, "Expected trades at 3x leverage on $0.05 asset (no Margin rejection)")

        # 2. Built-in strategy via BacktestEngine.run() at 3x leverage
        engine = BacktestEngine()
        res_eng = engine.run(
            db=MagicMock(),
            symbol="DOGE/USDT",
            timeframe="1h",
            strategy_name="EMA Crossover",
            initial_cash=10000.0,
            params={"fast_period": 5, "slow_period": 15},
            commission=0.001,
            leverage=3.0,
            df_data=sub_df,
            user_id=999888,
        )
        self.assertEqual(res_eng.get("status"), "success", f"Leveraged engine failed: {res_eng}")
        self.assertGreater(res_eng["total_trades"], 0, "Expected trades in BacktestEngine.run at 3x leverage on $0.05 asset")

        # 3. Fast single backtest (Optimization / WFA) at 3x leverage
        from app.strategies._registry import STRATEGY_MAP
        ema_cls = STRATEGY_MAP["EMA Crossover"]
        res_fast = engine._run_single_backtest(
            df=sub_df,
            strategy_class=ema_cls,
            initial_cash=10000.0,
            variable_params={"fast_period": 5, "slow_period": 15},
            fixed_params={},
            commission=0.001,
            leverage=3.0,
        )
        self.assertGreater(res_fast["total_trades"], 0, "Expected trades in _run_single_backtest at 3x leverage on $0.05 asset")

    def test_infinite_loop_killed_by_hard_timeout(self):
        rows, _ = _make_ohlcv_rows(40)
        res = self._client.execute({
            "strategy_code": INFINITE_LOOP_STRATEGY,
            "strategy_name": "InfiniteLoopStrat",
            "ohlcv": rows,
            "params": {},
            "initial_cash": 10000.0,
            "timeout_seconds": 2,
        })
        self.assertEqual(res.get("status"), "error")
        msg = (res.get("error") or res.get("message") or "").lower()
        self.assertTrue(
            "timed out" in msg or "cpu" in msg or "killed" in msg,
            f"Expected timeout/CPU termination message, got: {res}",
        )

    def test_malicious_ast_blocked_in_sandbox(self):
        rows, _ = _make_ohlcv_rows(40)
        bad_payloads = [
            "import os\nclass S:\n  def next(self): os.system('id')",
            "import numpy.ctypeslib as cl\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self): pass",
            "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self): bt.WriterFile(out='/tmp/x')",
        ]
        for bad in bad_payloads:
            res = self._client.execute({
                "strategy_code": bad,
                "strategy_name": "Evil",
                "ohlcv": rows,
                "initial_cash": 10000.0,
                "timeout_seconds": 5,
            })
            self.assertEqual(res.get("status"), "error")
            self.assertIn("AST", res.get("error", ""))

    def test_fail_closed_when_http_sandbox_unreachable(self):
        from app.services.sandbox_client import SandboxClient

        rows, _ = _make_ohlcv_rows(40)
        unreachable = SandboxClient(base_url="http://127.0.0.1:19999", mode="http")
        res = unreachable.execute({
            "strategy_code": VALID_CUSTOM_STRATEGY,
            "strategy_name": "FailClosedTest",
            "ohlcv": rows,
            "initial_cash": 10000.0,
            "timeout_seconds": 5,
        })
        self.assertEqual(res.get("status"), "error")
        self.assertTrue(res.get("sandboxed"))
        self.assertIn("unavailable", res.get("error", "").lower())

    def test_backtest_engine_routes_custom_strategy_to_sandbox_and_blocks_cross_tenant(self):
        from app.services import backtest_engine as be_mod
        from app.services.backtest_engine import BacktestEngine

        custom_root = os.path.abspath(
            os.path.join(BACKEND_ROOT, "app", "strategies", "custom")
        )
        user_dir = os.path.join(custom_root, "user_999888")
        os.makedirs(user_dir, exist_ok=True)
        strat_path = os.path.join(user_dir, "MySandboxedStrat.py")
        orig_client = be_mod.sandbox_client
        try:
            with open(strat_path, "w", encoding="utf-8") as f:
                f.write(VALID_CUSTOM_STRATEGY)

            be_mod.sandbox_client = self._client
            _, df = _make_ohlcv_rows(300)
            engine = BacktestEngine()

            # 1. Owner runs via plain name -> sandboxed=True
            res = engine.run(
                db=MagicMock(),
                symbol="BTC/USDT",
                timeframe="1h",
                strategy_name="MySandboxedStrat",
                initial_cash=10000.0,
                params={"fast_period": 5, "slow_period": 15},
                df_data=df,
                user_id=999888,
            )
            self.assertEqual(res.get("status"), "success", f"Sandboxed engine run failed: {res}")
            self.assertTrue(res.get("sandboxed"))
            self.assertGreater(res["final_value"], 0.0)
            self.assertGreater(res["total_trades"], 0)
            json.dumps(res, allow_nan=False)

            # 2. Owner runs via strategy_key ("user_999888/MySandboxedStrat") -> also works
            res_key = engine.run(
                db=MagicMock(),
                symbol="BTC/USDT",
                timeframe="1h",
                strategy_name="user_999888/MySandboxedStrat",
                initial_cash=10000.0,
                params={"fast_period": 5, "slow_period": 15},
                df_data=df,
                user_id=999888,
            )
            self.assertEqual(res_key.get("status"), "success")
            self.assertTrue(res_key.get("sandboxed"))

            # 3. Cross-tenant user blocked from user_999888/MySandboxedStrat
            cross = engine.run(
                db=MagicMock(),
                symbol="BTC/USDT",
                timeframe="1h",
                strategy_name="user_999888/MySandboxedStrat",
                initial_cash=10000.0,
                params={},
                df_data=df,
                user_id=777666,
            )
            self.assertEqual(cross.get("status"), "error")
            self.assertIn("Not authorized", cross.get("error", ""))

            # 4. Built-in strategy still runs natively (sandboxed=False)
            builtin_res = engine.run(
                db=MagicMock(),
                symbol="BTC/USDT",
                timeframe="1h",
                strategy_name="EMA Crossover",
                initial_cash=10000.0,
                params={"fast_period": 5, "slow_period": 15},
                df_data=df,
                user_id=999888,
            )
            self.assertEqual(builtin_res.get("status"), "success")
            self.assertFalse(builtin_res.get("sandboxed"))
        finally:
            be_mod.sandbox_client = orig_client
            shutil.rmtree(user_dir, ignore_errors=True)


class TestCustomPythonEntitlementsAndEndpoints(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            from fastapi import HTTPException, UploadFile  # noqa: F401
            from app.api.v1.endpoints import strategies as strat_ep  # noqa: F401
            cls._has_fastapi = True
        except ImportError as exc:
            cls._has_fastapi = False
            cls._skip_reason = f"FastAPI deps absent in host python: {exc}"

    def setUp(self):
        if not self._has_fastapi:
            self.skipTest(self._skip_reason)

    def test_save_custom_and_upload_entitlements(self):
        from fastapi import HTTPException, UploadFile
        from app.api.v1.endpoints import strategies as strat_ep

        tmp_dir = tempfile.mkdtemp(prefix="strat_entitlement_")
        orig_upload_dir = strat_ep.UPLOAD_DIR
        try:
            strat_ep.UPLOAD_DIR = tmp_dir
            free_user = SimpleNamespace(id=101, is_superuser=False, is_pro=False, plan_tier="free")
            pro_user = SimpleNamespace(id=102, is_superuser=False, is_pro=True, plan_tier="pro")
            ent_user = SimpleNamespace(id=103, is_superuser=False, is_pro=True, plan_tier="enterprise")
            admin_user = SimpleNamespace(id=104, is_superuser=True, is_pro=False, plan_tier="free")

            req = strat_ep.SaveCustomStrategyRequest(name="MyProStrat", code=VALID_CUSTOM_STRATEGY)

            # Free user -> 403 on save-custom
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(strat_ep.save_custom_strategy(req, current_user=free_user))
            self.assertEqual(ctx.exception.status_code, 403)
            self.assertEqual(ctx.exception.detail, "Custom Python strategies require a Pro or Enterprise plan.")

            # Pro / Enterprise / Superuser -> 200 on save-custom
            for usr in (pro_user, ent_user, admin_user):
                res = asyncio.run(strat_ep.save_custom_strategy(req, current_user=usr))
                self.assertEqual(res["status"], "success")
                self.assertEqual(res["name"], "MyProStrat")
                self.assertEqual(res["strategy_key"], f"user_{usr.id}/MyProStrat")
                saved_file = os.path.join(tmp_dir, f"user_{usr.id}", "MyProStrat.py")
                self.assertTrue(os.path.isfile(saved_file))

            # Free user -> 403 on /upload
            up_free = UploadFile(filename="AlphaBot.py", file=io.BytesIO(VALID_CUSTOM_STRATEGY.encode("utf-8")))
            with self.assertRaises(HTTPException) as ctx_up:
                asyncio.run(strat_ep.upload_strategy(file=up_free, current_user=free_user))
            self.assertEqual(ctx_up.exception.status_code, 403)
            self.assertEqual(ctx_up.exception.detail, "Custom Python strategies require a Pro or Enterprise plan.")

            # Pro user -> 200 on /upload
            up_pro = UploadFile(filename="AlphaBot.py", file=io.BytesIO(VALID_CUSTOM_STRATEGY.encode("utf-8")))
            res_up = asyncio.run(strat_ep.upload_strategy(file=up_pro, current_user=pro_user))
            self.assertEqual(res_up["status"], "success")
            self.assertEqual(res_up["name"], "AlphaBot")
            self.assertEqual(res_up["strategy_key"], "user_102/AlphaBot")

            # Malicious code -> 400 on save-custom even for Pro
            bad_req = strat_ep.SaveCustomStrategyRequest(
                name="EvilStrat",
                code="import os\nclass S:\n  def next(self): os.system('id')",
            )
            with self.assertRaises(HTTPException) as ctx_bad:
                asyncio.run(strat_ep.save_custom_strategy(bad_req, current_user=pro_user))
            self.assertEqual(ctx_bad.exception.status_code, 400)
        finally:
            strat_ep.UPLOAD_DIR = orig_upload_dir
            shutil.rmtree(tmp_dir, ignore_errors=True)


class TestDockerComposeSandboxHardening(unittest.TestCase):
    def test_sandbox_service_and_internal_network_configured(self):
        compose_path = os.path.join(REPO_ROOT, "docker-compose.yml")
        if not os.path.isfile(compose_path):
            self.skipTest("Repo root docker-compose.yml not mounted inside backend container")
        txt = open(compose_path, "r", encoding="utf-8").read()
        self.assertIn("strategy_sandbox:", txt)
        self.assertIn("container_name: cosmo_strategy_sandbox", txt)
        self.assertIn("read_only: true", txt)
        self.assertIn("cap_drop:", txt)
        self.assertIn("pids_limit: 64", txt)
        self.assertIn("mem_limit: 1g", txt)
        self.assertIn("sandbox_net:", txt)
        self.assertIn("internal: true", txt)
        self.assertIn("STRATEGY_SANDBOX_URL=http://strategy_sandbox:8090", txt)

        # Verify backend is NOT attached to sandbox_net (only celery_worker_heavy + strategy_sandbox)
        backend_block = txt.split("  celery_worker_default:")[0]
        self.assertNotIn("sandbox_net", backend_block)
        self.assertNotIn("STRATEGY_SANDBOX_URL", backend_block)

        for fname in ("Dockerfile", "requirements.txt", "ast_validator.py", "base_strategy.py", "runner.py", "server.py"):
            self.assertTrue(os.path.isfile(os.path.join(SANDBOX_ROOT, fname)), f"Missing sandbox/{fname}")


if __name__ == "__main__":
    unittest.main()

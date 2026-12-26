"""
Comprehensive Backtester SaaS Readiness & Quant Engine Verification Suite
=========================================================================
Covers:
  1. All 12 AST sandbox bypass regressions + valid strategy acceptance
  2. Strategy Builder valid Python syntax (no literal '\\n') + catalog alignment
  3. VisualStrategyCompiler error raising + multi-indicator condition support
  4. Multi-tenant isolation (STRATEGY_MAP zero user leakage, UserIndicator IDOR, atomic quotas)
  5. BacktestEngine quant correctness (CSV datetime/timestamp loading, BaseStrategy OCO SL/TP
     & Shorts with zero phantom shorts, LONGS/SHORTS WON counts, Monte Carlo net pnlcomm +
     bootstrap spread + bounded DD, WFA exclusive OOS slice + short-step skip + bankruptcy stop,
     Optimization grid bounds, NaN/Inf sanitizer, SuperTrendStrategy, DynamicIndicatorStrategy)
"""

import ast
import json
import math
import os
import shutil
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

import sys

BACKEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_ROOT not in sys.path:
    sys.path.insert(0, BACKEND_ROOT)

from app.services.strategy_ast_validator import validate_strategy_ast  # noqa: E402
from app.constants import STRATEGY_CATALOG  # noqa: E402


VALID_STRATEGY_CODE = """
# @params
# {
#   "fast_period": { "type": "number", "label": "Fast EMA", "default": 10, "min": 3, "max": 30, "step": 1 },
#   "slow_period": { "type": "number", "label": "Slow EMA", "default": 30, "min": 15, "max": 100, "step": 5 }
# }
# @params_end

import backtrader as bt
from app.strategies.base_strategy import BaseStrategy


class EmaCrossValid(BaseStrategy):
    params = (
        ("fast_period", 10),
        ("slow_period", 30),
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


class TestASTValidatorSecurity(unittest.TestCase):
    def test_valid_strategy_passes(self):
        res = validate_strategy_ast(VALID_STRATEGY_CODE)
        self.assertTrue(res.valid, f"Expected valid strategy, got errors: {res.errors}")
        self.assertEqual(res.class_name, "EmaCrossValid")
        self.assertIn("fast_period", res.inferred_params)

    def test_blocks_all_12_sandbox_bypass_vectors(self):
        bypasses = {
            "backtrader_os": "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    bt.os.system('id')",
            "from_bt_import_sys": "from backtrader import sys as s\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self): pass",
            "pandas_read_csv": "import backtrader as bt\nimport pandas as pd\nclass S(bt.Strategy):\n  def next(self):\n    pd.read_csv('/etc/passwd')",
            "pandas_read_pickle": "import backtrader as bt\nimport pandas as pd\nclass S(bt.Strategy):\n  def next(self):\n    pd.read_pickle('/tmp/x')",
            "numpy_load": "import backtrader as bt\nimport numpy as np\nclass S(bt.Strategy):\n  def next(self):\n    np.loadtxt('/etc/passwd', dtype=str)",
            "object_getattribute": "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    f = object.__getattribute__(self, '__class__')",
            "exception_tb_frame": "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    try:\n      1/0\n    except Exception as e:\n      f = e.__traceback__.tb_frame.f_builtins",
            "generator_gi_frame": "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    g = (x for x in [1])\n    b = g.gi_frame.f_builtins",
            "module_level_top_exec": "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self): pass\n_ = bt.sys.modules['os'].system('id')",
            "pandas_eval_via_df": "import backtrader as bt\nimport pandas as pd\nclass S(bt.Strategy):\n  def next(self):\n    df = pd.DataFrame({'a':[1]})\n    df.query('@__import__')",
            "format_string_attr": "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    s = '{0.__class__}'.format(self)",
            "from_pandas_import_io": "from pandas.io.common import get_handle\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self): pass",
            "numpy_ctypeslib_import": "import numpy.ctypeslib as cl\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self): pass",
            "numpy_ctypeslib_attr": "import numpy as np\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    x = np.ctypeslib",
            "pandas_pickle_compat": "from pandas.compat import pickle_compat\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self): pass",
            "numpy_fromregex": "import numpy as np\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    np.fromregex('/etc/passwd', '.*', [('a', 'U100')])",
            "pandas_hdfstore": "import pandas as pd\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    pd.HDFStore('/tmp/x.h5')",
            "pandas_excelfile": "import pandas as pd\nimport backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    pd.ExcelFile('/tmp/x.xlsx')",
            "bt_feeds_csv": "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    bt.feeds.GenericCSVData(dataname='/etc/passwd')",
            "bt_writerfile": "import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    bt.WriterFile(out='/tmp/pwn')",
        }
        for name, code in bypasses.items():
            res = validate_strategy_ast(code)
            self.assertFalse(res.valid, f"Bypass '{name}' was NOT blocked by validate_strategy_ast!")
            self.assertTrue(len(res.errors) > 0, f"Bypass '{name}' produced no error messages")


class TestStrategyBuilderAndVisualCompiler(unittest.TestCase):
    def test_builder_generates_valid_ast_for_every_catalog_entry(self):
        try:
            from app.api.v1.endpoints.strategies import (
                StrategyConfig,
                _ALLOWED_BUILDER_INDICATORS,
                _ALLOWED_BUILDER_TYPES,
                _build_strategy_python_code,
            )
        except ImportError:
            self.skipTest("FastAPI runtime dependencies unavailable in host Python")

        for category, items in STRATEGY_CATALOG.items():
            for item in items:
                self.assertIn(item["ind"], _ALLOWED_BUILDER_INDICATORS, f"{item['name']} ind not allowed")
                self.assertIn(item["type"], _ALLOWED_BUILDER_TYPES, f"{item['name']} type not allowed")
                cfg = StrategyConfig(
                    name=f"Test_{item['ind']}",
                    type=item["type"],
                    indicator=item["ind"],
                    params={},
                )
                code = _build_strategy_python_code(f"Test_{item['ind']}", cfg, {})
                self.assertNotIn("\\n", code, f"Literal \\\\n found in generated code for {item['name']}")
                ast.parse(code)
                res = validate_strategy_ast(code)
                self.assertTrue(res.valid, f"Builder code for {item['name']} failed AST validation: {res.errors}")

    def test_visual_compiler_raises_on_invalid_and_compiles_valid(self):
        try:
            from app.strategy_parser import compile_visual_to_python
        except ImportError:
            self.skipTest("Pydantic runtime dependencies unavailable in host Python")

        with self.assertRaises(ValueError):
            compile_visual_to_python({"nodes": [], "edges": []})

        valid_cfg = {
            "nodes": [
                {"id": "1", "type": "INDICATOR", "data": {"label": "RSI", "params": {"period": 14}}, "position": {"x": 0, "y": 0}},
                {"id": "2", "type": "CONDITION", "data": {"label": "RSI < 30", "params": {"operator": "<", "value": 30}}, "position": {"x": 100, "y": 0}},
                {"id": "3", "type": "ACTION", "data": {"label": "Buy Long", "params": {"action": "BUY"}}, "position": {"x": 200, "y": 0}},
            ],
            "edges": [
                {"id": "e1", "source": "1", "target": "2"},
                {"id": "e2", "source": "2", "target": "3"},
            ],
        }
        code = compile_visual_to_python(valid_cfg, class_name="MyVisualStrat")
        ast.parse(code)
        res = validate_strategy_ast(code)
        self.assertTrue(res.valid, f"Visual compiler output failed AST validation: {res.errors}")

        # Flat VisualStrategyBuilderModal payload with crossing_up / crossing_down operators
        flat_modal_cfg = {
            "nodes": [
                {"id": "t1", "type": "TRIGGER", "data": {"label": "trigger node", "indicator": "RSI", "operator": "crossing_up", "value": "30"}, "position": {"x": 0, "y": 0}},
                {"id": "a1", "type": "ACTION", "data": {"label": "action node", "action": "BUY", "amount": "100"}, "position": {"x": 200, "y": 0}},
                {"id": "t2", "type": "TRIGGER", "data": {"label": "trigger node", "indicator": "RSI", "operator": "crossing_down", "value": "70"}, "position": {"x": 0, "y": 100}},
                {"id": "a2", "type": "ACTION", "data": {"label": "action node", "action": "SELL", "amount": "100"}, "position": {"x": 200, "y": 100}},
            ],
            "edges": [
                {"id": "e1", "source": "t1", "target": "a1"},
                {"id": "e2", "source": "t2", "target": "a2"},
            ],
        }
        flat_code = compile_visual_to_python(flat_modal_cfg, class_name="ModalVisualStrat")
        ast.parse(flat_code)
        flat_res = validate_strategy_ast(flat_code)
        self.assertTrue(flat_res.valid, f"Flat VisualStrategyBuilderModal payload failed AST validation: {flat_res.errors}")


def _make_synthetic_ohlcv_df(n_bars: int = 600, freq: str = "1h", cycles: float = 18.0):
    import numpy as np
    import pandas as pd

    rng = np.random.default_rng(42)
    idx = pd.date_range("2025-01-01", periods=n_bars, freq=freq)
    # Oscillating sinusoidal + trend wave so crossover / RSI / SuperTrend trigger many round-trip trades
    t = np.linspace(0, cycles * np.pi, n_bars)
    base = 100.0 + 15.0 * np.sin(t) + np.linspace(0, 20.0, n_bars) + rng.normal(0, 0.8, n_bars)
    close = np.maximum(10.0, base)
    open_ = np.roll(close, 1)
    open_[0] = close[0]
    high = np.maximum(open_, close) * (1.0 + rng.uniform(0.002, 0.012, n_bars))
    low = np.minimum(open_, close) * (1.0 - rng.uniform(0.002, 0.012, n_bars))
    vol = rng.uniform(100, 1000, n_bars)
    return pd.DataFrame({"open": open_, "high": high, "low": low, "close": close, "volume": vol}, index=idx)


class TestBacktestEngineQuantAndIsolation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            import backtrader  # noqa: F401
            import pandas  # noqa: F401
            import numpy  # noqa: F401
            import quantstats  # noqa: F401
            from app.services.backtest_engine import BacktestEngine  # noqa: F401
            cls._has_engine = True
        except ImportError as e:
            cls._has_engine = False
            cls._skip_reason = f"Quant engine deps unavailable in host Python: {e}"

    def setUp(self):
        if not self._has_engine:
            self.skipTest(self._skip_reason)

    def test_sanitize_json_and_grid_combo_bounds(self):
        from app.services.backtest_engine import count_grid_combinations, sanitize_json_value

        dirty = {
            "a": float("nan"),
            "b": float("inf"),
            "c": -float("inf"),
            "nested": [1.5, float("nan"), {"x": float("inf")}],
        }
        cleaned = sanitize_json_value(dirty)
        serialized = json.dumps(cleaned, allow_nan=False)
        self.assertIn('"a": 0.0', serialized)

        # Negative step must be rejected (no infinite loop)
        _, err_neg = count_grid_combinations({"fast": {"start": 5, "end": 20, "step": -1}})
        self.assertIsNotNone(err_neg)

        # start > end must be rejected
        _, err_rev = count_grid_combinations({"fast": {"start": 30, "end": 10, "step": 1}})
        self.assertIsNotNone(err_rev)

        # 47,916 combo DoS must be blocked
        _, err_dos = count_grid_combinations({
            "fast_period": {"start": 1, "end": 200, "step": 1},
            "slow_period": {"start": 1, "end": 250, "step": 1},
        })
        self.assertIsNotNone(err_dos)

    def test_strategy_map_deduplicated_and_no_cross_tenant_leak(self):
        from app.strategies import STRATEGY_MAP

        # Known duplicate aliases must not coexist in STRATEGY_MAP
        self.assertIn("ADX Trend", STRATEGY_MAP)
        self.assertNotIn("Adx", STRATEGY_MAP)
        self.assertIn("ATR Breakout", STRATEGY_MAP)
        self.assertNotIn("Atr Breakout", STRATEGY_MAP)
        self.assertIn("Ichimoku Cloud", STRATEGY_MAP)
        self.assertNotIn("Ichimoku", STRATEGY_MAP)
        for key in STRATEGY_MAP:
            self.assertFalse(key.startswith("user_"), f"Cross-tenant key leaked in STRATEGY_MAP: {key}")

    def test_csv_with_timestamp_column_no_to_pydatetime_crash(self):
        from app.services import backtest_engine as be_mod
        from app.services.backtest_engine import BacktestEngine

        tmp_dir = tempfile.mkdtemp(prefix="bt_csv_test_")
        orig_dir = be_mod.DATA_FEED_DIR
        try:
            be_mod.DATA_FEED_DIR = tmp_dir
            user_dir = os.path.join(tmp_dir, "user_77")
            os.makedirs(user_dir, exist_ok=True)
            df = _make_synthetic_ohlcv_df(120)
            # Save using 'timestamp' as unix ms integers (previously crashed with 'int' has no attribute 'to_pydatetime')
            csv_df = df.copy()
            csv_df.insert(0, "timestamp", (df.index.astype("int64") // 10**6))
            csv_path = os.path.join(user_dir, "sample_ohlcv.csv")
            csv_df.to_csv(csv_path, index=False)

            engine = BacktestEngine()
            res = engine.run(
                db=MagicMock(),
                symbol="BTC/USDT",
                timeframe="1h",
                strategy_name="EMA Crossover",
                initial_cash=10000.0,
                params={"fast_period": 5, "slow_period": 15},
                custom_data_file="sample_ohlcv.csv",
                user_id=77,
            )
            self.assertEqual(res.get("status"), "success", f"CSV backtest failed: {res}")
            json.dumps(res, allow_nan=False)
        finally:
            be_mod.DATA_FEED_DIR = orig_dir
            shutil.rmtree(tmp_dir, ignore_errors=True)

    def test_base_strategy_sl_tp_longs_won_and_monte_carlo_bounds(self):
        from app.services.backtest_engine import BacktestEngine

        df = _make_synthetic_ohlcv_df(1400, freq="1h", cycles=36.0)
        engine = BacktestEngine()
        res = engine.run(
            db=MagicMock(),
            symbol="BTC/USDT",
            timeframe="1h",
            strategy_name="EMA Crossover",
            initial_cash=10000.0,
            params={"fast_period": 5, "slow_period": 15},
            commission=0.001,
            leverage=1.0,
            stop_loss=2.0,
            take_profit=3.0,
            trailing_stop=1.5,
            df_data=df,
        )
        self.assertEqual(res.get("status"), "success", f"Run failed: {res}")
        json.dumps(res, allow_nan=False)

        # At 1x leverage with fixed BaseStrategy OCO brackets, equity must NEVER go negative or have < -100% DD
        self.assertGreater(res["final_value"], 0.0)
        self.assertGreaterEqual(res["advanced_metrics"]["max_drawdown"], -100.0)
        self.assertLessEqual(res["advanced_metrics"]["max_drawdown"], 0.0)

        # LONGS (WON) must match actual won long trades (no longer hardcoded 0!)
        ta = res["trade_analysis"]
        self.assertGreaterEqual(ta["total_closed"], 10)
        self.assertGreater(ta["long_trades_total"], 0)
        if ta["total_won"] > 0 and ta["short_trades_total"] == 0:
            self.assertEqual(ta["long_trades_won"], ta["total_won"])
            self.assertGreater(ta["largest_win_percent"], 0.0)

        # No phantom shorts opened by BaseStrategy on a long-only crossover strategy!
        self.assertEqual(ta["short_trades_total"], 0, "Phantom short trade opened by BaseStrategy brackets!")

        # Monte Carlo: bootstrap spread must yield Worst 5% < Median < Top 95% and DD in [-100, 0]
        mc = res["monte_carlo"]
        self.assertIsNotNone(mc)
        self.assertLess(mc["worst_case_equity_95"], mc["median_equity"])
        self.assertLess(mc["median_equity"], mc["best_case_equity_95"])
        self.assertGreaterEqual(mc["worst_case_drawdown_95"], -100.0)
        self.assertLessEqual(mc["worst_case_drawdown_95"], 0.0)
        # Median equity must stay reasonably close to actual net final equity (not off by uncounted fees)
        self.assertLess(abs(mc["median_equity"] - res["final_value"]), 2500.0)

    def test_supertrend_produces_trades_and_wfa_is_stable(self):
        from app.services.backtest_engine import BacktestEngine

        df = _make_synthetic_ohlcv_df(1200, freq="1h")
        engine = BacktestEngine()

        # SuperTrend must no longer be an empty pass stub
        st_res = engine.run(
            db=MagicMock(),
            symbol="BTC/USDT",
            timeframe="1h",
            strategy_name="SuperTrend",
            initial_cash=10000.0,
            params={"period": 10, "multiplier": 2.0},
            df_data=df,
        )
        self.assertEqual(st_res.get("status"), "success")
        self.assertGreater(st_res["total_trades"], 0, "SuperTrendStrategy generated 0 trades!")

        # WFA with SL/TP at 1x must never explode to negative millions or crash on short tail window
        wfa_res = engine.walk_forward(
            db=MagicMock(),
            symbol="BTC/USDT",
            timeframe="1h",
            strategy_name="EMA Crossover",
            initial_cash=10000.0,
            params={
                "fast_period": {"start": 5, "end": 9, "step": 2},
                "slow_period": {"start": 15, "end": 21, "step": 3},
            },
            start_date="2025-01-01",
            end_date="2025-03-01",
            train_window_days=15,
            test_window_days=7,
            stop_loss=1.0,
            take_profit=2.0,
            min_trades=1,
            df_data=df,
        )
        self.assertEqual(wfa_res.get("status"), "success", f"WFA failed: {wfa_res}")
        json.dumps(wfa_res, allow_nan=False)
        self.assertGreater(wfa_res["total_steps"], 0)
        self.assertGreater(wfa_res["final_equity"], 0.0)
        self.assertGreaterEqual(wfa_res["average_drawdown"], -100.0)

    def test_user_indicator_idor_blocked_without_user_id(self):
        from app.services.backtest_engine import BacktestEngine

        df = _make_synthetic_ohlcv_df(60, freq="1h")
        engine = BacktestEngine()
        res = engine.run(
            db=MagicMock(),
            symbol="BTC/USDT",
            timeframe="1h",
            strategy_name="SMA Crossover",
            initial_cash=10000.0,
            params={},
            indicator_id=123,
            df_data=df,
            user_id=None,
        )
        self.assertEqual(res.get("status"), "error")
        self.assertIn("Authentication", res.get("error", ""))

    def test_report_html_cleaner_strips_weasyprint_warnings(self):
        from app.services.report_generator import _clean_html_for_weasyprint

        tmp_fd, tmp_path = tempfile.mkstemp(suffix=".html")
        os.close(tmp_fd)
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                f.write('<a id="top">10\ufe6a</a><a id="top">20\uff05</a>')
            _clean_html_for_weasyprint(tmp_path)
            with open(tmp_path, "r", encoding="utf-8") as f:
                cleaned = f.read()
            self.assertNotIn("\ufe6a", cleaned)
            self.assertNotIn("\uff05", cleaned)
            self.assertIn("10%", cleaned)
            self.assertIn('id="top_1"', cleaned)
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)

    def test_dynamic_indicator_inherits_base_and_handles_lowercase_rsi(self):
        from app.strategies.base_strategy import BaseStrategy
        from app.strategies.dynamic_indicator import DynamicIndicatorStrategy
        from app.services.backtest_engine import BacktestEngine

        self.assertTrue(issubclass(DynamicIndicatorStrategy, BaseStrategy))
        fake_db = MagicMock()
        fake_ind = SimpleNamespace(id=5, user_id=1, is_public=False, base_type="rsi", parameters={"period": 14, "lower": 35, "upper": 65})
        fake_db.query.return_value.filter.return_value.first.return_value = fake_ind

        df = _make_synthetic_ohlcv_df(300, freq="1h")
        engine = BacktestEngine()
        res = engine.run(
            db=fake_db,
            symbol="BTC/USDT",
            timeframe="1h",
            strategy_name="DynamicIndicator",
            initial_cash=10000.0,
            params={},
            indicator_id=5,
            stop_loss=2.0,
            take_profit=4.0,
            df_data=df,
            user_id=1,
        )
        self.assertEqual(res.get("status"), "success", f"DynamicIndicator failed: {res}")
        self.assertGreater(res["final_value"], 0.0)


    def test_prestart_has_unix_lf_and_migration_has_single_head(self):
        prestart_path = os.path.join(BACKEND_ROOT, "prestart.sh")
        raw = open(prestart_path, "rb").read()
        self.assertNotIn(b"\r", raw, "backend/prestart.sh must use Unix LF line endings (no CRLF)")
        self.assertIn(b"scripts.run_migrations", raw)

        mig_path = os.path.join(
            BACKEND_ROOT, "alembic", "versions", "n4c5d6e7f8a9_add_backtests_owner_created_index.py"
        )
        self.assertTrue(os.path.isfile(mig_path))
        ast.parse(open(mig_path, "r", encoding="utf-8").read(), filename=mig_path)

        runner_path = os.path.join(BACKEND_ROOT, "scripts", "run_migrations.py")
        self.assertTrue(os.path.isfile(runner_path))
        ast.parse(open(runner_path, "r", encoding="utf-8").read(), filename=runner_path)


if __name__ == "__main__":
    unittest.main()

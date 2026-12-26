import os
import sys
import tempfile
import shutil

import pytest

# Ensure backend root is importable
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.services.strategy_ast_validator import validate_strategy_ast
from app.services import ai_foundry_service


VALID_STRATEGY_CODE = """
# @params
# {
#   "fast_period": { "type": "number", "label": "Fast EMA", "default": 10, "min": 3, "max": 30, "step": 1 },
#   "slow_period": { "type": "number", "label": "Slow EMA", "default": 30, "min": 15, "max": 100, "step": 5 }
# }
# @params_end

import backtrader as bt
from app.strategies.base_strategy import BaseStrategy


class EmaCrossFoundry(BaseStrategy):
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
            self.buy()
        elif self.position and self.crossover < 0:
            self.close()
"""


def test_ast_validator_accepts_valid_strategy_and_extracts_params():
    res = validate_strategy_ast(VALID_STRATEGY_CODE)
    assert res.valid is True
    assert res.errors == []
    assert res.class_name == "EmaCrossFoundry"
    assert "fast_period" in res.inferred_params
    assert res.inferred_params["fast_period"]["default"] == 10
    assert res.inferred_params["fast_period"]["min"] == 3
    assert res.inferred_params["slow_period"]["max"] == 100


@pytest.mark.parametrize(
    "bad_code,expected_substr",
    [
        ("import os\nclass S:\n  def next(self): pass", "restricted module 'os'"),
        ("import subprocess\nclass S:\n  def next(self): pass", "restricted module 'subprocess'"),
        ("import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    eval('1+1')", "eval()"),
        ("import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    open('/etc/passwd')", "open()"),
        ("import backtrader as bt\nclass S(bt.Strategy):\n  def next(self):\n    x = ().__class__.__subclasses__()", "__class__"),
        ("def foo(:\n  pass", "SyntaxError"),
        ("import backtrader as bt\nx = 1", "No Strategy class found"),
        ("import backtrader as bt\nclass S(bt.Strategy):\n  pass", "must implement a 'next(self)' method"),
    ],
)
def test_ast_validator_blocks_unsafe_or_invalid_code(bad_code, expected_substr):
    res = validate_strategy_ast(bad_code)
    assert res.valid is False
    assert any(expected_substr in err for err in res.errors)


def test_user_strategy_crud_and_dynamic_engine_loading(monkeypatch):
    tmp_dir = tempfile.mkdtemp(prefix="foundry_test_")
    try:
        monkeypatch.setattr(ai_foundry_service, "CUSTOM_STRATEGIES_DIR", tmp_dir)

        saved = ai_foundry_service.save_user_strategy(
            user_id=999,
            name="MyEmaCross",
            code=VALID_STRATEGY_CODE,
            prompt="EMA crossover",
            provider="gemini",
            default_symbol="ETH/USDT",
            default_timeframe="15m",
        )
        assert saved["name"] == "MyEmaCross"
        assert saved["class_name"] == "EmaCrossFoundry"

        listed = ai_foundry_service.list_user_strategies(999)
        assert len(listed) == 1
        assert listed[0]["name"] == "MyEmaCross"

        loaded = ai_foundry_service.get_user_strategy(999, "MyEmaCross")
        assert "class EmaCrossFoundry" in loaded["code"]
        assert loaded["default_symbol"] == "ETH/USDT"

        # Different user cannot see user 999's strategy
        assert ai_foundry_service.list_user_strategies(1000) == []

        ai_foundry_service.delete_user_strategy(999, "MyEmaCross")
        assert ai_foundry_service.list_user_strategies(999) == []
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def test_knowledge_context_upload_summary_and_prompt_injection(monkeypatch):
    tmp_dir = tempfile.mkdtemp(prefix="foundry_kb_")
    try:
        monkeypatch.setattr(ai_foundry_service, "CUSTOM_STRATEGIES_DIR", tmp_dir)

        csv_bytes = (
            b"datetime,open,high,low,close,volume\n"
            b"2026-01-01 00:00:00,100,105,99,104,500\n"
            b"2026-01-01 01:00:00,104,108,102,107,620\n"
        )
        uploaded = ai_foundry_service.save_knowledge_file(42, "btc_sample.csv", csv_bytes)
        assert uploaded["filename"] == "btc_sample.csv"
        assert uploaded["kind"] == "csv"
        assert uploaded["rows"] == 2
        assert "close" in uploaded["columns"]

        files = ai_foundry_service.list_knowledge_files(42)
        assert len(files) == 1

        ctx = ai_foundry_service.build_knowledge_prompt_context(42, ["btc_sample.csv"])
        assert "[Reference Dataset: btc_sample.csv]" in ctx
        assert "104" in ctx

        ai_foundry_service.delete_knowledge_file(42, "btc_sample.csv")
        assert ai_foundry_service.list_knowledge_files(42) == []
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def test_backtest_engine_loads_user_scoped_strategy_dynamically():
    from app.services.backtest_engine import BacktestEngine

    custom_root = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "app", "strategies", "custom")
    )
    user_dir = os.path.join(custom_root, "user_999999")
    os.makedirs(user_dir, exist_ok=True)
    strat_path = os.path.join(user_dir, "DynamicFoundryStrat.py")
    try:
        with open(strat_path, "w", encoding="utf-8") as f:
            f.write(VALID_STRATEGY_CODE)

        engine = BacktestEngine()
        # Custom user strategies are resolved as source code for isolated sandbox execution (never in-process exec_module)
        code = engine._resolve_custom_strategy_code("DynamicFoundryStrat", user_id=999999)
        assert code is not None
        assert "class EmaCrossFoundry" in code
        assert engine._load_strategy_class("DynamicFoundryStrat", user_id=999999) is None

        # Another user_id must not load user 999999's private strategy
        other_code = engine._resolve_custom_strategy_code("DynamicFoundryStrat", user_id=888888)
        assert other_code is None
    finally:
        shutil.rmtree(user_dir, ignore_errors=True)

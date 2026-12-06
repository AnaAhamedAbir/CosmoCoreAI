import ast
import os
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

BACKEND_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_ROOT not in sys.path:
    sys.path.insert(0, BACKEND_ROOT)


def _install_stubs():
    fa = sys.modules.get("fastapi")
    if fa is None:
        fa = types.ModuleType("fastapi")
        sys.modules["fastapi"] = fa
    if not hasattr(fa, "HTTPException"):
        class HTTPException(Exception):
            def __init__(self, status_code=400, detail="", headers=None):
                super().__init__(detail)
                self.status_code = status_code
                self.detail = detail
                self.headers = headers or {}
        fa.HTTPException = HTTPException
    if not hasattr(fa, "Request"):
        fa.Request = object
    if not hasattr(fa, "status"):
        fa.status = SimpleNamespace(HTTP_403_FORBIDDEN=403, HTTP_429_TOO_MANY_REQUESTS=429)

    if "sqlalchemy" not in sys.modules:
        sa = types.ModuleType("sqlalchemy")
        sa_orm = types.ModuleType("sqlalchemy.orm")
        sa_orm.Session = object
        sa.orm = sa_orm
        sys.modules["sqlalchemy"] = sa
        sys.modules["sqlalchemy.orm"] = sa_orm

    if "app.core.config" not in sys.modules:
        cfg = types.ModuleType("app.core.config")
        cfg.settings = SimpleNamespace(
            TRUST_PROXY_HEADERS=True,
            REDIS_URL="redis://localhost:6379/0",
            LLM_PROVIDER="groq",
        )
        sys.modules["app.core.config"] = cfg

    if "app.models" not in sys.modules:
        m = types.ModuleType("app.models")
        class _Col:
            def __init__(self, name):
                self.name = name
            def __eq__(self, other):
                return (self.name, other)
            def __ne__(self, other):
                return (self.name, "!=", other)
            def desc(self):
                return self
        class _ModelStub:
            id = _Col("id")
            user_id = _Col("user_id")
            owner_id = _Col("owner_id")
            status = _Col("status")
            exchange = _Col("exchange")
            is_enabled = _Col("is_enabled")
            timestamp = _Col("timestamp")
            updated_at = _Col("updated_at")
            created_at = _Col("created_at")
        for attr in ("User", "ApiKey", "Bot", "GridBot", "LeadLagBot", "ArbitrageBot", "Backtest", "PortfolioSnapshot", "SentinelAlert", "TraderTask", "ModelTrainingJob"):
            setattr(m, attr, _ModelStub)
        sys.modules["app.models"] = m

    if "app.forex" not in sys.modules:
        fx = types.ModuleType("app.forex")
        fx_models = types.ModuleType("app.forex.models")
        fx_models.ForexBot = sys.modules["app.models"].Bot
        fx.models = fx_models
        sys.modules["app.forex"] = fx
        sys.modules["app.forex.models"] = fx_models

    if "app.utils" not in sys.modules:
        u = types.ModuleType("app.utils")
        u.get_redis_client = lambda: MagicMock()
        sys.modules["app.utils"] = u

    # Avoid triggering app/schemas/__init__.py EmailStr import when email_validator is absent locally
    if "app.schemas" not in sys.modules:
        try:
            import email_validator  # noqa: F401
        except ImportError:
            sc = types.ModuleType("app.schemas")
            sc.__path__ = [os.path.join(BACKEND_ROOT, "app", "schemas")]
            sys.modules["app.schemas"] = sc


_install_stubs()

from app.core.plans import get_plan_limits, resolve_user_plan_tier  # noqa: E402
from app.schemas.quant_ai import QuantAIChatRequest, QuantAIMarketContext  # noqa: E402
from app.services.quant_ai_context_service import (  # noqa: E402
    build_action_cards,
    build_live_workspace_context,
)


class TestQuantAIPlanEntitlements(unittest.TestCase):
    def test_quant_ai_saas_entitlements_by_tier(self):
        free_user = SimpleNamespace(id=1, is_superuser=False, is_pro=False, plan_tier="free")
        pro_user = SimpleNamespace(id=2, is_superuser=False, is_pro=True, plan_tier="pro")
        ent_user = SimpleNamespace(id=3, is_superuser=False, is_pro=True, plan_tier="enterprise")
        owner = SimpleNamespace(id=4, is_superuser=True, is_pro=False, plan_tier="free")

        self.assertEqual(resolve_user_plan_tier(free_user), "free")
        free_limits = get_plan_limits(free_user)
        self.assertEqual(free_limits.max_ai_calls_per_day, 5)
        self.assertFalse(free_limits.quant_ai_live_context_enabled)
        self.assertFalse(free_limits.quant_ai_provider_select_enabled)

        pro_limits = get_plan_limits(pro_user)
        self.assertEqual(pro_limits.max_ai_calls_per_day, 200)
        self.assertTrue(pro_limits.quant_ai_live_context_enabled)
        self.assertTrue(pro_limits.quant_ai_provider_select_enabled)

        ent_limits = get_plan_limits(ent_user)
        self.assertIsNone(ent_limits.max_ai_calls_per_day)
        self.assertTrue(ent_limits.quant_ai_live_context_enabled)

        owner_limits = get_plan_limits(owner)
        self.assertIsNone(owner_limits.max_ai_calls_per_day)
        self.assertTrue(owner_limits.quant_ai_live_context_enabled)


class TestQuantAISchemasAndContext(unittest.TestCase):
    def test_chat_request_validation_and_provider_normalization(self):
        req = QuantAIChatRequest(
            message="  Analyze BTC/USDT trend  ",
            provider="AUTO",
            market_context=QuantAIMarketContext(
                symbol="BTC/USDT",
                exchange="binance",
                timeframe="15m",
                current_view="Market",
            ),
        )
        self.assertEqual(req.message, "Analyze BTC/USDT trend")
        self.assertIsNone(req.provider)

        with self.assertRaises(Exception):
            QuantAIChatRequest(message="   ")

    def test_context_gating_and_action_cards(self):
        free_user = SimpleNamespace(id=10, is_superuser=False, is_pro=False, plan_tier="free")
        pro_user = SimpleNamespace(id=20, is_superuser=False, is_pro=True, plan_tier="pro")
        ctx = QuantAIMarketContext(
            symbol="SOL/USDT",
            exchange="binance",
            timeframe="1h",
            current_view="Market",
        )
        fake_db = MagicMock()
        fake_db.query.return_value.filter.return_value.limit.return_value.all.return_value = []
        fake_db.query.return_value.filter.return_value.order_by.return_value.first.return_value = None
        fake_db.query.return_value.filter.return_value.order_by.return_value.limit.return_value.all.return_value = []
        fake_db.query.return_value.filter.return_value.count.return_value = 0

        text_free, summary_free = build_live_workspace_context(fake_db, free_user, ctx, allow_live_account_data=False)
        self.assertFalse(summary_free["live_account_included"])
        self.assertIn("SOL/USDT", text_free)
        self.assertIn("Locked on Free tier", text_free)

        _, summary_pro = build_live_workspace_context(fake_db, pro_user, ctx, allow_live_account_data=True)
        self.assertTrue(summary_pro["live_account_included"])

        cards_free = build_action_cards(
            free_user,
            "Build an EMA strategy and checklist for SOL/USDT",
            "Use EMA crossover with ATR stop loss.",
            ctx,
            requested_live_context=True,
        )
        card_types = [c["type"] for c in cards_free]
        self.assertIn("upgrade_pro", card_types)
        self.assertIn("open_foundry", card_types)


class TestQuantAIFilesSyntax(unittest.TestCase):
    def test_quant_ai_python_files_parse(self):
        files = [
            "app/models/quant_ai.py",
            "app/models/__init__.py",
            "app/db/base.py",
            "app/core/plans.py",
            "app/core/quotas.py",
            "app/schemas/quant_ai.py",
            "app/services/quant_ai_context_service.py",
            "app/services/quant_ai_service.py",
            "app/api/v1/endpoints/quant_ai.py",
            "app/api/v1/endpoints/billing.py",
            "app/api/v1/api.py",
            "alembic/versions/k1f2a3b4c5d6_add_quant_ai_tables.py",
        ]
        for rel in files:
            abs_p = os.path.join(BACKEND_ROOT, rel)
            self.assertTrue(os.path.exists(abs_p), f"Missing expected file: {abs_p}")
            with open(abs_p, encoding="utf-8") as f:
                ast.parse(f.read(), filename=abs_p)


if __name__ == "__main__":
    unittest.main()

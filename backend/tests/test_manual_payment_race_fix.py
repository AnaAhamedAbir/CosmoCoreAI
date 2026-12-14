import importlib.util
import os
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


def _install_stubs():
    if "fastapi" not in sys.modules and importlib.util.find_spec("fastapi") is None:
        fa = types.ModuleType("fastapi")

        class HTTPException(Exception):
            def __init__(self, status_code=400, detail="", headers=None):
                super().__init__(detail)
                self.status_code = status_code
                self.detail = detail
                self.headers = headers or {}

        fa.HTTPException = HTTPException
        sys.modules["fastapi"] = fa

    if "httpx" not in sys.modules and importlib.util.find_spec("httpx") is None:
        hx = types.ModuleType("httpx")
        hx.AsyncClient = MagicMock()
        sys.modules["httpx"] = hx

    if "sqlalchemy" not in sys.modules and importlib.util.find_spec("sqlalchemy") is None:
        sa = types.ModuleType("sqlalchemy")
        sa_orm = types.ModuleType("sqlalchemy.orm")
        sa_exc = types.ModuleType("sqlalchemy.exc")
        sa_dialects = types.ModuleType("sqlalchemy.dialects")
        sa_pg = types.ModuleType("sqlalchemy.dialects.postgresql")

        class IntegrityError(Exception):
            pass

        sa_orm.Session = object
        sa_exc.IntegrityError = IntegrityError
        sa_pg.insert = MagicMock()
        sa_dialects.postgresql = sa_pg
        sa.orm = sa_orm
        sa.exc = sa_exc
        sa.dialects = sa_dialects
        sys.modules["sqlalchemy"] = sa
        sys.modules["sqlalchemy.orm"] = sa_orm
        sys.modules["sqlalchemy.exc"] = sa_exc
        sys.modules["sqlalchemy.dialects"] = sa_dialects
        sys.modules["sqlalchemy.dialects.postgresql"] = sa_pg

        if "app.core.config" not in sys.modules:
            cfg = types.ModuleType("app.core.config")
            cfg.settings = SimpleNamespace(
                STRIPE_SECRET_KEY="",
                STRIPE_WEBHOOK_SECRET="",
                STRIPE_PRICE_ID_PRO_MONTHLY="",
                STRIPE_PRICE_ID_PRO_YEARLY="",
                NOWPAYMENTS_API_KEY="",
                NOWPAYMENTS_IPN_SECRET="",
                FRONTEND_URL="http://localhost:5173",
            )
            sys.modules["app.core.config"] = cfg

        if "app.core.security" not in sys.modules:
            sec = types.ModuleType("app.core.security")
            sec.get_password_hash = lambda pwd: f"hashed::{pwd}"
            sys.modules["app.core.security"] = sec

        if "app.core.plans" not in sys.modules:
            pl = types.ModuleType("app.core.plans")
            pl.PLAN_CATALOG = {}
            sys.modules["app.core.plans"] = pl

        if "app.utils" not in sys.modules:
            ut = types.ModuleType("app.utils")
            ut.get_redis_client = MagicMock(side_effect=RuntimeError("no redis"))
            sys.modules["app.utils"] = ut

        if "app.models" not in sys.modules:
            m = types.ModuleType("app.models")
            m.User = type("User", (), {})
            sys.modules["app.models"] = m

        if "app.models.saas_admin" not in sys.modules:
            sm = types.ModuleType("app.models.saas_admin")

            class _Col:
                def __init__(self, name):
                    self.name = name

                def __eq__(self, other):
                    return (self.name, other)

            class PaymentTransaction:
                id = _Col("id")
                provider_payment_id = _Col("provider_payment_id")

                def __init__(self, **kwargs):
                    for k, v in kwargs.items():
                        setattr(self, k, v)

            class Subscription:
                user_id = _Col("user_id")

                def __init__(self, **kwargs):
                    for k, v in kwargs.items():
                        setattr(self, k, v)

            class AdminAuditLog:
                pass

            sm.PaymentTransaction = PaymentTransaction
            sm.Subscription = Subscription
            sm.AdminAuditLog = AdminAuditLog
            sys.modules["app.models.saas_admin"] = sm

        if "app" in sys.modules:
            sys.modules["app"].models = sys.modules["app.models"]
            sys.modules["app"].utils = sys.modules["app.utils"]


_install_stubs()

from fastapi import HTTPException  # noqa: E402
from sqlalchemy.exc import IntegrityError  # noqa: E402
from unittest.mock import patch  # noqa: E402
from app.services.autopilot_service import (  # noqa: E402
    PLATFORM_CONFIG_FILE_PATH,
    submit_manual_payment,
)


class TestManualPaymentRaceFix(unittest.TestCase):
    def setUp(self):
        self._user = SimpleNamespace(
            id=9,
            email="qa-tester-7805@example.com",
            full_name="QA Tester",
            plan_tier="free",
            is_pro=False,
        )

    def tearDown(self):
        if PLATFORM_CONFIG_FILE_PATH.exists():
            PLATFORM_CONFIG_FILE_PATH.unlink()

    def test_submit_manual_payment_success(self):
        db = MagicMock()
        db.query.return_value.filter.return_value.first.return_value = None

        tx = submit_manual_payment(
            db=db,
            user=self._user,
            provider="bkash",
            trx_id="qa7805ok01",
            sender_account="01700000008",
        )

        self.assertEqual(tx.provider_payment_id, "bkash:QA7805OK01")
        self.assertEqual(tx.status, "pending_approval")
        db.add.assert_called_once()
        db.commit.assert_called_once()
        db.refresh.assert_called_once_with(tx)

    def test_submit_manual_payment_existing_precheck_returns_400(self):
        db = MagicMock()
        db.query.return_value.filter.return_value.first.return_value = SimpleNamespace(id=1)

        with self.assertRaises(HTTPException) as ctx:
            submit_manual_payment(
                db=db,
                user=self._user,
                provider="bkash",
                trx_id="QA7805DUP01",
                sender_account="01700000008",
            )

        self.assertEqual(ctx.exception.status_code, 400)
        db.add.assert_not_called()
        db.commit.assert_not_called()

    def test_submit_manual_payment_concurrent_race_returns_400(self):
        db = MagicMock()
        db.query.return_value.filter.return_value.first.side_effect = [
            None,
            SimpleNamespace(id=42, provider_payment_id="bkash:QA7805RACE01"),
        ]
        db.commit.side_effect = IntegrityError("INSERT ...", {}, Exception("duplicate key"))

        with self.assertRaises(HTTPException) as ctx:
            submit_manual_payment(
                db=db,
                user=self._user,
                provider="bkash",
                trx_id="QA7805RACE01",
                sender_account="01700000008",
            )

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("already been submitted", ctx.exception.detail)
        db.rollback.assert_called_once()
        db.refresh.assert_not_called()

    def test_submit_manual_payment_postgres_on_conflict_success(self):
        db = MagicMock()
        db.get_bind.return_value = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))
        created_tx = SimpleNamespace(
            id=77,
            provider="bkash",
            provider_payment_id="bkash:QA7805PG01",
            status="pending_approval",
        )
        db.query.return_value.filter.return_value.first.side_effect = [None, created_tx]
        db.execute.return_value.scalar_one_or_none.return_value = 77

        stmt_mock = MagicMock()
        stmt_mock.values.return_value = stmt_mock
        stmt_mock.on_conflict_do_nothing.return_value = stmt_mock
        stmt_mock.returning.return_value = stmt_mock

        with patch("sqlalchemy.dialects.postgresql.insert", return_value=stmt_mock) as pg_insert_mock:
            tx = submit_manual_payment(
                db=db,
                user=self._user,
                provider="bkash",
                trx_id="qa7805pg01",
                sender_account="01700000008",
            )

        self.assertIs(tx, created_tx)
        pg_insert_mock.assert_called_once()
        stmt_mock.on_conflict_do_nothing.assert_called_once_with(index_elements=["provider_payment_id"])
        db.execute.assert_called_once_with(stmt_mock)
        db.commit.assert_called_once()
        db.rollback.assert_not_called()

    def test_submit_manual_payment_postgres_on_conflict_duplicate_returns_400(self):
        db = MagicMock()
        db.get_bind.return_value = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))
        db.query.return_value.filter.return_value.first.return_value = None
        db.execute.return_value.scalar_one_or_none.return_value = None

        stmt_mock = MagicMock()
        stmt_mock.values.return_value = stmt_mock
        stmt_mock.on_conflict_do_nothing.return_value = stmt_mock
        stmt_mock.returning.return_value = stmt_mock

        with patch("sqlalchemy.dialects.postgresql.insert", return_value=stmt_mock):
            with self.assertRaises(HTTPException) as ctx:
                submit_manual_payment(
                    db=db,
                    user=self._user,
                    provider="bkash",
                    trx_id="QA7805RACE01",
                    sender_account="01700000008",
                )

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("already been submitted", ctx.exception.detail)
        db.rollback.assert_called_once()
        db.commit.assert_not_called()

    def test_submit_manual_payment_unrelated_integrity_error_reraises(self):
        db = MagicMock()
        db.query.return_value.filter.return_value.first.side_effect = [None, None]
        db.commit.side_effect = IntegrityError("INSERT ...", {}, Exception("fk violation"))

        with self.assertRaises(IntegrityError):
            submit_manual_payment(
                db=db,
                user=self._user,
                provider="bkash",
                trx_id="QA7805RACE02",
                sender_account="01700000008",
            )

        db.rollback.assert_called_once()
        db.refresh.assert_not_called()

    def test_submit_manual_payment_postgres_on_conflict_success(self):
        db = MagicMock()
        db.get_bind.return_value = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))
        created_tx = SimpleNamespace(
            id=77,
            provider="bkash",
            provider_payment_id="bkash:QA7805PG01",
            status="pending_approval",
        )
        db.query.return_value.filter.return_value.first.side_effect = [None, created_tx]
        db.execute.return_value.scalar_one_or_none.return_value = 77

        stmt_mock = MagicMock()
        stmt_mock.values.return_value = stmt_mock
        stmt_mock.on_conflict_do_nothing.return_value = stmt_mock
        stmt_mock.returning.return_value = stmt_mock

        with patch("sqlalchemy.dialects.postgresql.insert", return_value=stmt_mock) as pg_insert_mock:
            tx = submit_manual_payment(
                db=db,
                user=self._user,
                provider="bkash",
                trx_id="qa7805pg01",
                sender_account="01700000008",
            )

        self.assertIs(tx, created_tx)
        pg_insert_mock.assert_called_once()
        stmt_mock.on_conflict_do_nothing.assert_called_once_with(index_elements=["provider_payment_id"])
        db.execute.assert_called_once_with(stmt_mock)
        db.commit.assert_called_once()
        db.rollback.assert_not_called()

    def test_submit_manual_payment_postgres_on_conflict_duplicate_returns_400(self):
        db = MagicMock()
        db.get_bind.return_value = SimpleNamespace(dialect=SimpleNamespace(name="postgresql"))
        db.query.return_value.filter.return_value.first.return_value = None
        db.execute.return_value.scalar_one_or_none.return_value = None

        stmt_mock = MagicMock()
        stmt_mock.values.return_value = stmt_mock
        stmt_mock.on_conflict_do_nothing.return_value = stmt_mock
        stmt_mock.returning.return_value = stmt_mock

        with patch("sqlalchemy.dialects.postgresql.insert", return_value=stmt_mock):
            with self.assertRaises(HTTPException) as ctx:
                submit_manual_payment(
                    db=db,
                    user=self._user,
                    provider="bkash",
                    trx_id="QA7805RACE01",
                    sender_account="01700000008",
                )

        self.assertEqual(ctx.exception.status_code, 400)
        self.assertIn("already been submitted", ctx.exception.detail)
        db.rollback.assert_called_once()
        db.commit.assert_not_called()


if __name__ == "__main__":
    unittest.main()

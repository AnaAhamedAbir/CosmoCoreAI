"""
Paper / Simulated Market-Data Fallback Broker & Multi-Tenant Broker Factory.
Allows users to explore the Forex Pro Terminal, backtest ideas, and run Paper Trades
before connecting a live Exness or OANDA key, while seamlessly switching to live adapters once connected.
"""

import logging
import math
import os
import random
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.security import decrypt_key
from app.forex.services.base_broker import (
    BaseForexBroker,
    BrokerAccountInfo,
    ForexCandle,
    ForexInstrumentSpec,
    ForexTick,
    OrderExecutionResult,
    get_pip_size,
    get_price_decimals,
    to_canonical_pair,
)
from app.forex.services.exness_adapter import ExnessTraderAdapter
from app.forex.services.oanda_adapter import OandaV20Adapter
from app.forex.services.public_market_feed import public_forex_feed

logger = logging.getLogger(__name__)

DEFAULT_FOREX_INSTRUMENTS = [
    "EUR/USD", "GBP/USD", "USD/JPY", "XAU/USD",
    "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
    "EUR/GBP", "EUR/JPY", "GBP/JPY", "BTC/USD",
]

BASE_PRICES: Dict[str, float] = {
    "EUR/USD": 1.09240,
    "GBP/USD": 1.26410,
    "USD/JPY": 149.325,
    "XAU/USD": 2642.50,
    "AUD/USD": 0.65210,
    "USD/CAD": 1.35420,
    "USD/CHF": 0.88150,
    "NZD/USD": 0.60850,
    "EUR/GBP": 0.85410,
    "EUR/JPY": 163.120,
    "GBP/JPY": 188.450,
    "BTC/USD": 84200.0,
}

TIMEFRAME_SECONDS = {
    "1s": 1, "5s": 5, "15s": 15,
    "1m": 60, "3m": 180, "5m": 300, "10m": 600, "15m": 900, "30m": 1800,
    "1h": 3600, "2h": 7200, "4h": 14400, "1d": 86400, "1w": 604800,
}


class PaperForexBroker(BaseForexBroker):
    """Deterministic-walk realistic Forex simulator used for Paper Trading & unconnected preview."""

    def __init__(self, broker_name: str = "exness"):
        self.broker_name = broker_name.lower()
        self._prices = dict(BASE_PRICES)

    async def test_connection(self) -> BrokerAccountInfo:
        return await self.get_account_info()

    async def get_account_info(self) -> BrokerAccountInfo:
        return BrokerAccountInfo(
            broker=self.broker_name,
            account_id="PAPER-DEMO",
            environment="paper",
            currency="USD",
            balance=10000.0,
            equity=10000.0,
            used_margin=0.0,
            free_margin=10000.0,
            margin_level_percent=0.0,
            leverage=500 if self.broker_name == "exness" else 50,
            connected=True,
            is_simulated=True,
        )

    async def get_instruments(self) -> List[str]:
        return list(DEFAULT_FOREX_INSTRUMENTS)

    async def get_instrument_spec(self, symbol: str) -> ForexInstrumentSpec:
        sym = to_canonical_pair(symbol)
        return ForexInstrumentSpec(
            symbol=sym,
            broker_symbol=sym.replace("/", ""),
            point_digits=get_price_decimals(sym),
            pip_size=get_pip_size(sym),
        )

    async def get_candles(
        self,
        symbol: str,
        timeframe: str = "15m",
        limit: int = 200,
        before_sec: Optional[int] = None,
    ) -> List[ForexCandle]:
        sym = to_canonical_pair(symbol)
        # 1. Try real live public Forex/Metals market data first!
        live_candles = await public_forex_feed.get_candles(
            symbol=sym,
            timeframe=timeframe,
            limit=limit,
            before_sec=before_sec,
        )
        if live_candles:
            return live_candles

        # SaaS Data Integrity Guard:
        # When paginating older history (`before_sec` is provided), NEVER fabricate synthetic
        # sine-wave candles and stitch them onto real historical bars (which creates fake price cliffs).
        # If upstream history has no older candles before `before_sec`, return [] cleanly.
        if before_sec and before_sec > 0:
            return []

        # 2. Offline fallback only on initial load when upstream market feed is completely unreachable
        from app.forex.services.risk_guard import is_fx_weekend_closed

        tf_sec = TIMEFRAME_SECONDS.get(timeframe, 900)
        count = max(1, min(int(limit or 200), 500))
        now_sec = int(before_sec if before_sec and before_sec > 0 else time.time())
        end_bucket = (now_sec // tf_sec) * tf_sec

        base_px = (
            public_forex_feed.get_last_known_price(sym)
            or self._prices.get(sym)
            or BASE_PRICES.get(sym, 1.0924)
        )
        self._prices[sym] = base_px
        pip = get_pip_size(sym)
        step_vol = pip * (18.0 if "XAU" in sym else 8.0)

        candles: List[ForexCandle] = []
        price = base_px
        cursor_bucket = end_bucket - tf_sec
        attempts = 0
        while len(candles) < count and attempts < count * 3:
            attempts += 1
            t = cursor_bucket
            cursor_bucket -= tf_sec
            dt_utc = datetime.fromtimestamp(t, tz=timezone.utc)
            if is_fx_weekend_closed(sym, dt_utc):
                continue
            wave = math.sin(t / (tf_sec * 12.0)) * step_vol * 2.2
            jitter = math.cos(t / (tf_sec * 3.7)) * step_vol * 0.9
            open_p = price + wave * 0.1
            close_p = base_px + wave + jitter
            high_p = max(open_p, close_p) + abs(math.sin(t * 0.13)) * step_vol * 0.8
            low_p = min(open_p, close_p) - abs(math.cos(t * 0.17)) * step_vol * 0.8
            decimals = get_price_decimals(sym)
            candles.append(
                ForexCandle(
                    time=t,
                    open=round(open_p, decimals),
                    high=round(high_p, decimals),
                    low=round(low_p, decimals),
                    close=round(close_p, decimals),
                    volume=float(120 + int(abs(math.sin(t)) * 400)),
                )
            )
            price = close_p
        candles.reverse()
        return candles

    async def get_live_tick(self, symbol: str) -> Optional[ForexTick]:
        sym = to_canonical_pair(symbol)
        live_tick = await public_forex_feed.get_live_tick(sym, broker_name=self.broker_name)
        if live_tick:
            self._prices[sym] = live_tick.mid
            return live_tick

        base_px = (
            public_forex_feed.get_last_known_price(sym)
            or self._prices.get(sym)
            or BASE_PRICES.get(sym, 1.0924)
        )
        pip = get_pip_size(sym)
        drift = random.uniform(-pip * 1.2, pip * 1.2)
        mid = max(pip, base_px + drift)
        self._prices[sym] = mid
        spread_pips = 0.2 if self.broker_name == "exness" else 0.8
        half = (spread_pips * pip) / 2.0
        decimals = get_price_decimals(sym)
        return ForexTick(
            symbol=sym,
            broker=self.broker_name,
            bid=round(mid - half, decimals),
            ask=round(mid + half, decimals),
            mid=round(mid, decimals),
            spread_pips=spread_pips,
            timestamp=time.time(),
            is_simulated=True,
        )

    async def get_trading_snapshot(self) -> Dict[str, Any]:
        return {
            "account": await self.get_account_info(),
            "positions": [],
            "orders": [],
            "hmr_periods": [],
        }

    async def place_market_order(
        self,
        symbol: str,
        side: str,
        lots: float,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        comment: Optional[str] = None,
    ) -> OrderExecutionResult:
        tick = await self.get_live_tick(symbol)
        fill_px = (tick.ask if side.lower() == "buy" else tick.bid) if tick else self._prices.get(to_canonical_pair(symbol), 1.09)
        return OrderExecutionResult(
            ok=True,
            broker=self.broker_name,
            status="paper",
            order_id=f"PAPER-ORD-{uuid.uuid4().hex[:8].upper()}",
            position_id=f"PAPER-POS-{uuid.uuid4().hex[:8].upper()}",
            fill_price=fill_px,
        )

    async def place_pending_order(
        self,
        symbol: str,
        order_type: str,
        side: str,
        lots: float,
        price: float,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        comment: Optional[str] = None,
    ) -> OrderExecutionResult:
        return OrderExecutionResult(
            ok=True,
            broker=self.broker_name,
            status="paper",
            order_id=f"PAPER-LIM-{uuid.uuid4().hex[:8].upper()}",
            fill_price=price,
        )

    async def close_position(self, position_id: str, lots: Optional[float] = None) -> OrderExecutionResult:
        return OrderExecutionResult(
            ok=True,
            broker=self.broker_name,
            status="paper",
            position_id=position_id,
        )

    async def modify_position_sltp(
        self,
        position_id: str,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        order_id: Optional[str] = None,
        symbol: Optional[str] = None,
    ) -> OrderExecutionResult:
        return OrderExecutionResult(
            ok=True,
            broker=self.broker_name,
            status="paper",
            position_id=position_id,
        )

    async def cancel_order(self, order_id: str) -> OrderExecutionResult:
        return OrderExecutionResult(
            ok=True,
            broker=self.broker_name,
            status="paper",
            order_id=order_id,
        )

    async def get_trade_history(self, limit: int = 50) -> List[Dict[str, Any]]:
        return []


class ForexBrokerFactory:
    """Resolves a per-user encrypted ForexBrokerAccount into a live BaseForexBroker adapter."""

    @staticmethod
    def from_account_model(acct: Any) -> BaseForexBroker:
        broker = str(acct.broker or "").strip().lower()
        api_key = decrypt_key(acct.api_key_encrypted)
        secret_or_pk = decrypt_key(acct.secret_or_private_key_encrypted) if acct.secret_or_private_key_encrypted else ""

        if broker == "exness":
            return ExnessTraderAdapter(
                account_id=acct.account_id,
                api_key=api_key,
                private_key=secret_or_pk,
                environment=acct.environment or "demo",
                base_url=acct.base_url,
            )
        if broker == "oanda":
            return OandaV20Adapter(
                account_id=acct.account_id,
                api_key=api_key,
                environment=acct.environment or "demo",
                base_url=acct.base_url,
            )
        raise ValueError(f"Unsupported Forex broker: {acct.broker}")

    @staticmethod
    def resolve_for_user(
        db: Session,
        user_id: int,
        broker: str = "exness",
        broker_account_id: Optional[int] = None,
        allow_paper_fallback: bool = True,
    ) -> BaseForexBroker:
        from app.forex.models import ForexBrokerAccount

        norm_broker = str(broker or "exness").strip().lower()
        q = db.query(ForexBrokerAccount).filter(
            ForexBrokerAccount.owner_id == user_id,
            ForexBrokerAccount.is_active.is_(True),
        )
        acct = None
        if broker_account_id:
            acct = q.filter(ForexBrokerAccount.id == broker_account_id).first()
        if not acct:
            acct = (
                q.filter(ForexBrokerAccount.broker == norm_broker)
                .order_by(ForexBrokerAccount.is_default.desc(), ForexBrokerAccount.id.desc())
                .first()
            )
        if acct:
            try:
                return ForexBrokerFactory.from_account_model(acct)
            except Exception as e:
                if allow_paper_fallback:
                    logger.warning(
                        "Forex broker account id=%s (%s) initialization failed (%s: %s); falling back to paper mode.",
                        acct.id,
                        norm_broker,
                        type(e).__name__,
                        e,
                    )
                    return PaperForexBroker(broker_name=norm_broker)
                raise

        # Fallback to system OANDA env key for read-only chart data if OANDA selected
        if norm_broker == "oanda":
            env_acct = (os.getenv("OANDA_ACCOUNT_ID") or "").strip()
            env_key = (os.getenv("OANDA_API_KEY") or "").strip()
            if env_acct and env_key:
                return OandaV20Adapter(account_id=env_acct, api_key=env_key, environment="demo")

        if allow_paper_fallback:
            return PaperForexBroker(broker_name=norm_broker)
        raise ValueError(f"No connected {norm_broker.upper()} account found for user.")

    @staticmethod
    def resolve_system_exness_adapter(
        db: Optional[Session] = None,
        user_id: Optional[int] = None,
    ) -> Optional[ExnessTraderAdapter]:
        """
        Resolve an active ExnessTraderAdapter from the Forex Broker Vault DB
        (preferring the requesting user's default Exness account, then any active
        default Exness account in the system), with optional env-var fallback.
        Returns None cleanly if no Exness account is connected yet.
        """
        from app.forex.models import ForexBrokerAccount

        owns_session = db is None
        session = db
        if owns_session:
            from app.db.session import SessionLocal
            session = SessionLocal()

        try:
            acct = None
            if user_id:
                acct = (
                    session.query(ForexBrokerAccount)
                    .filter(
                        ForexBrokerAccount.owner_id == user_id,
                        ForexBrokerAccount.broker == "exness",
                        ForexBrokerAccount.is_active.is_(True),
                    )
                    .order_by(ForexBrokerAccount.is_default.desc(), ForexBrokerAccount.id.desc())
                    .first()
                )
            if not acct:
                acct = (
                    session.query(ForexBrokerAccount)
                    .filter(
                        ForexBrokerAccount.broker == "exness",
                        ForexBrokerAccount.is_active.is_(True),
                    )
                    .order_by(
                        ForexBrokerAccount.is_default.desc(),
                        ForexBrokerAccount.id.desc(),
                    )
                    .first()
                )
            if acct:
                adapter = ForexBrokerFactory.from_account_model(acct)
                if isinstance(adapter, ExnessTraderAdapter):
                    return adapter
        except Exception as e:
            logger.warning(f"Failed to resolve DB Exness account: {type(e).__name__}: {e}")
        finally:
            if owns_session and session is not None:
                session.close()

        # Optional environment variable fallback if configured
        env_acct = (os.getenv("EXNESS_ACCOUNT_ID") or "").strip()
        env_key = (os.getenv("EXNESS_API_KEY") or "").strip()
        env_pk = (os.getenv("EXNESS_PRIVATE_KEY") or "").strip()
        if env_acct and env_key and env_pk:
            try:
                return ExnessTraderAdapter(
                    account_id=env_acct,
                    api_key=env_key,
                    private_key=env_pk,
                    environment=(os.getenv("EXNESS_ENVIRONMENT") or "demo").strip(),
                    base_url=(os.getenv("EXNESS_API_BASE_URL") or "").strip() or None,
                )
            except Exception as e:
                logger.warning(f"Failed to initialize env ExnessTraderAdapter: {type(e).__name__}: {e}")

        return None

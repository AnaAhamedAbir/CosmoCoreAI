"""
Forex Execution Engine:
Handles automated strategy signals AND manual terminal orders across Exness & OANDA,
applying ForexRiskGuard and persisting ForexTrade records to the database.
"""

import logging
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.forex import models
from app.forex.services.base_broker import (
    BaseForexBroker,
    OrderExecutionResult,
    pips_to_price_delta,
    to_canonical_pair,
)
from app.forex.services.broker_factory import ForexBrokerFactory, PaperForexBroker
from app.forex.services.risk_guard import ForexRiskGuard

logger = logging.getLogger(__name__)


class ForexAlgoEngine:
    """Multi-tenant Forex Execution Engine for Bots & Manual Terminal Orders."""

    def __init__(self):
        self.risk_guard = ForexRiskGuard()

    @staticmethod
    def _compute_sl_tp_prices(
        *,
        symbol: str,
        side: str,
        ref_price: float,
        sl_pips: Optional[float],
        tp_pips: Optional[float],
        sl_price_override: Optional[float] = None,
        tp_price_override: Optional[float] = None,
    ) -> tuple[Optional[float], Optional[float]]:
        is_buy = side.lower() == "buy"
        sl_price = sl_price_override
        tp_price = tp_price_override
        if (not sl_price or sl_price <= 0) and sl_pips and sl_pips > 0:
            delta = pips_to_price_delta(symbol, sl_pips)
            sl_price = round(ref_price - delta if is_buy else ref_price + delta, 5)
        if (not tp_price or tp_price <= 0) and tp_pips and tp_pips > 0:
            delta = pips_to_price_delta(symbol, tp_pips)
            tp_price = round(ref_price + delta if is_buy else ref_price - delta, 5)
        return sl_price, tp_price

    async def execute_order(
        self,
        *,
        db: Session,
        user_id: int,
        broker_name: str,
        broker_account_id: Optional[int],
        symbol: str,
        side: str,
        lot_size: float,
        order_type: str = "market",
        price: Optional[float] = None,
        sl_pips: Optional[float] = None,
        tp_pips: Optional[float] = None,
        sl_price: Optional[float] = None,
        tp_price: Optional[float] = None,
        max_spread_pips: float = 3.5,
        use_news_filter: bool = True,
        use_hmr_guard: bool = True,
        use_rollover_guard: bool = False,
        allowed_sessions: Optional[Dict[str, bool]] = None,
        is_paper_trading: bool = True,
        bot_id: Optional[int] = None,
        comment: Optional[str] = None,
    ) -> Dict[str, Any]:
        canon_pair = to_canonical_pair(symbol)
        norm_side = side.lower()
        if norm_side not in ("buy", "sell"):
            return {"ok": False, "error": f"Invalid side: {side}"}

        broker: BaseForexBroker = (
            PaperForexBroker(broker_name=broker_name)
            if is_paper_trading
            else ForexBrokerFactory.resolve_for_user(
                db=db,
                user_id=user_id,
                broker=broker_name,
                broker_account_id=broker_account_id,
                allow_paper_fallback=False,
            )
        )

        from app.forex.services.ws_manager import forex_ws_manager

        active_hmr = forex_ws_manager.get_hmr_periods(broker_account_id)

        # Risk evaluation
        risk = await self.risk_guard.evaluate(
            broker=broker,
            symbol=canon_pair,
            max_spread_pips=max_spread_pips,
            use_news_filter=use_news_filter,
            use_hmr_guard=use_hmr_guard,
            use_rollover_guard=use_rollover_guard,
            allowed_sessions=allowed_sessions,
            active_hmr_periods=active_hmr,
            is_paper=is_paper_trading,
        )
        if not risk.allowed:
            return {"ok": False, "error": risk.reason or "Blocked by Forex RiskGuard", "spread_pips": risk.spread_pips}

        # Reference price for SL/TP pip conversion (prefer live WS tick)
        tick = forex_ws_manager.get_cached_tick(broker.broker_name, canon_pair) or await broker.get_live_tick(canon_pair)
        ref_price = (
            price
            if (order_type != "market" and price and price > 0)
            else ((tick.ask if norm_side == "buy" else tick.bid) if tick else 1.0924)
        )
        final_sl, final_tp = self._compute_sl_tp_prices(
            symbol=canon_pair,
            side=norm_side,
            ref_price=ref_price,
            sl_pips=sl_pips,
            tp_pips=tp_pips,
            sl_price_override=sl_price,
            tp_price_override=tp_price,
        )

        if order_type == "market":
            exec_res: OrderExecutionResult = await broker.place_market_order(
                symbol=canon_pair,
                side=norm_side,
                lots=lot_size,
                stop_loss_price=final_sl,
                take_profit_price=final_tp,
                comment=comment,
            )
        else:
            if not price or price <= 0:
                return {"ok": False, "error": "Limit/Stop price is required for pending orders."}
            exec_res = await broker.place_pending_order(
                symbol=canon_pair,
                order_type=order_type,
                side=norm_side,
                lots=lot_size,
                price=price,
                stop_loss_price=final_sl,
                take_profit_price=final_tp,
                comment=comment,
            )

        if not exec_res.ok:
            return {
                "ok": False,
                "error": exec_res.error_message or exec_res.error_code or "Order rejected by broker",
                "status": exec_res.status,
            }

        entry_px = exec_res.fill_price or ref_price
        trade_row = models.ForexTrade(
            owner_id=user_id,
            bot_id=bot_id,
            broker=broker.broker_name,
            broker_account_id=broker_account_id,
            external_order_id=exec_res.order_id or exec_res.operation_id,
            external_position_id=exec_res.position_id,
            pair=canon_pair,
            side=norm_side.upper(),
            lot_size=lot_size,
            entry_price=entry_px,
            take_profit=final_tp,
            stop_loss=final_sl,
            is_paper=is_paper_trading,
            status="OPEN" if order_type == "market" else "PENDING",
            comment=comment,
        )
        db.add(trade_row)
        db.commit()
        db.refresh(trade_row)

        return {
            "ok": True,
            "status": exec_res.status,
            "trade_id": trade_row.id,
            "order_id": trade_row.external_order_id,
            "position_id": trade_row.external_position_id,
            "fill_price": entry_px,
            "stop_loss": final_sl,
            "take_profit": final_tp,
            "spread_pips": risk.spread_pips,
            "is_paper": is_paper_trading,
        }

    async def execute_strategy_signal(
        self,
        bot_config: Dict[str, Any],
        signal: str,
        db: Optional[Session] = None,
    ) -> Optional[Dict[str, Any]]:
        """Legacy/Celery entrypoint for automated ForexBot signal execution."""
        if db is None:
            return None
        res = await self.execute_order(
            db=db,
            user_id=bot_config.get("owner_id") or 0,
            broker_name=bot_config.get("broker", "exness"),
            broker_account_id=bot_config.get("broker_account_id"),
            symbol=bot_config["pair"],
            side=signal,
            lot_size=float(bot_config.get("lot_size", 0.01)),
            sl_pips=bot_config.get("default_stop_loss", 20.0),
            tp_pips=bot_config.get("default_take_profit", 40.0),
            max_spread_pips=float(bot_config.get("max_spread_pips", 2.5)),
            use_news_filter=bool(bot_config.get("use_news_filter", True)),
            use_rollover_guard=bool((bot_config.get("config") or {}).get("use_rollover_guard", False)),
            allowed_sessions=(bot_config.get("config") or {}).get("trading_sessions"),
            is_paper_trading=bool(bot_config.get("is_paper_trading", True)),
            bot_id=bot_config.get("id"),
            comment=f"Bot:{bot_config.get('name', 'ForexAlgo')}",
        )
        return res if res.get("ok") else None


forex_engine = ForexAlgoEngine()

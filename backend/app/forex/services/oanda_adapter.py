"""
OANDA v20 REST & Streaming Adapter (Multi-tenant SaaS + Demo/Live support).
Uses aiohttp exclusively so it integrates cleanly with FastAPI's async loop.
"""

import json
import logging
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import aiohttp

from app.forex.services.base_broker import (
    BaseForexBroker,
    BrokerAccountInfo,
    ForexCandle,
    ForexInstrumentSpec,
    ForexPendingOrder,
    ForexPosition,
    ForexTick,
    OrderExecutionResult,
    get_pip_size,
    get_price_decimals,
    price_diff_to_pips,
    to_canonical_pair,
    to_oanda_symbol,
)

logger = logging.getLogger(__name__)

OANDA_GRANULARITY_MAP: Dict[str, str] = {
    "5s": "S5",
    "15s": "S15",
    "30s": "S30",
    "1m": "M1",
    "5m": "M5",
    "15m": "M15",
    "30m": "M30",
    "1h": "H1",
    "2h": "H2",
    "4h": "H4",
    "6h": "H6",
    "12h": "H12",
    "1d": "D",
    "1w": "W",
    "1M": "M",
}


class OandaV20Adapter(BaseForexBroker):
    broker_name = "oanda"

    def __init__(
        self,
        account_id: str,
        api_key: str,
        environment: str = "demo",
        base_url: Optional[str] = None,
    ):
        self.account_id = str(account_id).strip()
        self.api_key = str(api_key).strip()
        self.environment = (environment or "demo").lower()
        is_live = self.environment == "live"
        default_rest = "https://api-fxtrade.oanda.com/v3" if is_live else "https://api-fxpractice.oanda.com/v3"
        self.base_url = (base_url or default_rest).rstrip("/")
        self.stream_url = (
            "https://stream-fxtrade.oanda.com/v3" if is_live else "https://stream-fxpractice.oanda.com/v3"
        )
        self.headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "Accept-Datetime-Format": "RFC3339",
        }

    async def _request(
        self,
        method: str,
        path: str,
        params: Optional[Dict[str, Any]] = None,
        json_body: Optional[Dict[str, Any]] = None,
        timeout_sec: float = 12.0,
    ) -> Dict[str, Any]:
        url = f"{self.base_url}{path}"
        timeout = aiohttp.ClientTimeout(total=timeout_sec)
        async with aiohttp.ClientSession(timeout=timeout) as session:
            async with session.request(
                method.upper(),
                url,
                headers=self.headers,
                params=params,
                json=json_body,
            ) as resp:
                raw_text = await resp.text()
                try:
                    data = json.loads(raw_text) if raw_text else {}
                except json.JSONDecodeError:
                    data = {"raw": raw_text}
                if resp.status >= 400:
                    msg = data.get("errorMessage") or raw_text[:240]
                    raise RuntimeError(f"OANDA API {resp.status}: {msg}")
                return data

    async def test_connection(self) -> BrokerAccountInfo:
        return await self.get_account_info()

    async def get_account_info(self) -> BrokerAccountInfo:
        data = await self._request("GET", f"/accounts/{self.account_id}/summary")
        acct = data.get("account") or {}
        balance = float(acct.get("balance", 0) or 0)
        nav = float(acct.get("NAV", balance) or balance)
        margin_used = float(acct.get("marginUsed", 0) or 0)
        margin_avail = float(acct.get("marginAvailable", max(0.0, nav - margin_used)) or 0)
        margin_rate = float(acct.get("marginRate", 0.02) or 0.02)
        leverage = int(round(1.0 / margin_rate)) if margin_rate > 0 else 50
        margin_level = (nav / margin_used * 100.0) if margin_used > 0 else 0.0

        return BrokerAccountInfo(
            broker="oanda",
            account_id=self.account_id,
            environment=self.environment,
            currency=str(acct.get("currency") or "USD"),
            balance=round(balance, 2),
            equity=round(nav, 2),
            used_margin=round(margin_used, 2),
            free_margin=round(margin_avail, 2),
            margin_level_percent=round(margin_level, 2),
            leverage=leverage,
            trade_mode="enabled",
            account_status="active",
            execution_mode="market",
            connected=True,
            is_simulated=False,
            extra={"unrealized_pl": float(acct.get("unrealizedPL", 0) or 0)},
        )

    async def get_instruments(self) -> List[str]:
        data = await self._request("GET", f"/accounts/{self.account_id}/instruments")
        out = []
        for inst in data.get("instruments") or []:
            if inst.get("type") in ("CURRENCY", "METAL", "CFD"):
                out.append(to_canonical_pair(inst["name"]))
        return sorted(set(out))

    async def get_instrument_spec(self, symbol: str) -> ForexInstrumentSpec:
        oanda_sym = to_oanda_symbol(symbol)
        digits = get_price_decimals(symbol)
        return ForexInstrumentSpec(
            symbol=to_canonical_pair(oanda_sym),
            broker_symbol=oanda_sym,
            point_digits=digits,
            pip_size=get_pip_size(oanda_sym),
            contract_size=100000.0,
            volume_min=0.01,
            volume_max=100.0,
            volume_step=0.01,
        )

    async def get_candles(
        self,
        symbol: str,
        timeframe: str = "15m",
        limit: int = 200,
        before_sec: Optional[int] = None,
    ) -> List[ForexCandle]:
        oanda_sym = to_oanda_symbol(symbol)
        granularity = OANDA_GRANULARITY_MAP.get(timeframe, "M15")
        params: Dict[str, Any] = {
            "granularity": granularity,
            "count": max(1, min(int(limit or 200), 2000)),
            "price": "M",
        }
        if before_sec and before_sec > 0:
            params["to"] = str(int(before_sec))

        data = await self._request("GET", f"/instruments/{oanda_sym}/candles", params=params)
        out: List[ForexCandle] = []
        for c in data.get("candles") or []:
            ts = int(datetime.fromisoformat(str(c["time"]).replace("Z", "+00:00")).timestamp())
            if before_sec and ts >= before_sec:
                continue
            mid = c.get("mid") or {}
            out.append(
                ForexCandle(
                    time=ts,
                    open=float(mid["o"]),
                    high=float(mid["h"]),
                    low=float(mid["l"]),
                    close=float(mid["c"]),
                    volume=float(c.get("volume", 0) or 0),
                )
            )
        return out

    async def get_live_tick(self, symbol: str) -> Optional[ForexTick]:
        oanda_sym = to_oanda_symbol(symbol)
        data = await self._request(
            "GET",
            f"/accounts/{self.account_id}/pricing",
            params={"instruments": oanda_sym},
        )
        prices = data.get("prices") or []
        if not prices:
            return None
        p = prices[0]
        bid = float(p["bids"][0]["price"])
        ask = float(p["asks"][0]["price"])
        pip = get_pip_size(oanda_sym)
        return ForexTick(
            symbol=to_canonical_pair(oanda_sym),
            broker="oanda",
            bid=bid,
            ask=ask,
            mid=(bid + ask) / 2.0,
            spread_pips=round((ask - bid) / pip, 2) if pip > 0 else 0.0,
            timestamp=time.time(),
            is_simulated=False,
        )

    async def get_trading_snapshot(self) -> Dict[str, Any]:
        acct_task = self.get_account_info()
        trades_task = self._request("GET", f"/accounts/{self.account_id}/openTrades")
        orders_task = self._request("GET", f"/accounts/{self.account_id}/pendingOrders")
        acct, trades_res, orders_res = await asyncio.gather(
            acct_task, trades_task, orders_task, return_exceptions=True
        )
        if isinstance(acct, Exception):
            raise acct

        positions: List[ForexPosition] = []
        if isinstance(trades_res, dict):
            for t in trades_res.get("trades") or []:
                units = float(t.get("currentUnits", 0) or 0)
                sym = to_canonical_pair(t.get("instrument") or "")
                open_px = float(t.get("price", 0) or 0)
                sl_obj = t.get("stopLossOrder") or {}
                tp_obj = t.get("takeProfitOrder") or {}
                positions.append(
                    ForexPosition(
                        position_id=str(t["id"]),
                        symbol=sym,
                        side="buy" if units >= 0 else "sell",
                        volume=round(abs(units) / 100000.0, 2),
                        open_price=open_px,
                        stop_loss=float(sl_obj["price"]) if sl_obj.get("price") else None,
                        take_profit=float(tp_obj["price"]) if tp_obj.get("price") else None,
                        unrealized_pnl=float(t.get("unrealizedPL", 0) or 0),
                        swap=float(t.get("financing", 0) or 0),
                        open_time=t.get("openTime"),
                    )
                )

        orders: List[ForexPendingOrder] = []
        if isinstance(orders_res, dict):
            for o in orders_res.get("orders") or []:
                units = float(o.get("units", 0) or 0)
                sl_on_fill = o.get("stopLossOnFill") or {}
                tp_on_fill = o.get("takeProfitOnFill") or {}
                orders.append(
                    ForexPendingOrder(
                        order_id=str(o["id"]),
                        symbol=to_canonical_pair(o.get("instrument") or ""),
                        order_type=str(o.get("type") or "LIMIT").lower(),
                        side="buy" if units >= 0 else "sell",
                        volume=round(abs(units) / 100000.0, 2),
                        price=float(o.get("price", 0) or 0),
                        stop_loss=float(sl_on_fill["price"]) if sl_on_fill.get("price") else None,
                        take_profit=float(tp_on_fill["price"]) if tp_on_fill.get("price") else None,
                        state=str(o.get("state") or "PENDING").lower(),
                        create_time=o.get("createTime"),
                    )
                )

        return {"account": acct, "positions": positions, "orders": orders, "hmr_periods": []}

    async def place_market_order(
        self,
        symbol: str,
        side: str,
        lots: float,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        comment: Optional[str] = None,
    ) -> OrderExecutionResult:
        oanda_sym = to_oanda_symbol(symbol)
        decimals = get_price_decimals(symbol)
        units = int(round(lots * 100000))
        if side.lower() == "sell":
            units = -abs(units)
        else:
            units = abs(units)

        order_obj: Dict[str, Any] = {
            "units": str(units),
            "instrument": oanda_sym,
            "timeInForce": "FOK",
            "type": "MARKET",
            "positionFill": "DEFAULT",
        }
        if stop_loss_price and stop_loss_price > 0:
            order_obj["stopLossOnFill"] = {"price": f"{stop_loss_price:.{decimals}f}"}
        if take_profit_price and take_profit_price > 0:
            order_obj["takeProfitOnFill"] = {"price": f"{take_profit_price:.{decimals}f}"}
        if comment:
            order_obj["clientExtensions"] = {"comment": comment[:128]}

        data = await self._request(
            "POST",
            f"/accounts/{self.account_id}/orders",
            json_body={"order": order_obj},
        )
        fill = data.get("orderFillTransaction") or {}
        reject = data.get("orderRejectTransaction") or {}
        if reject:
            return OrderExecutionResult(
                ok=False,
                broker="oanda",
                status="rejected",
                error_code=reject.get("rejectReason"),
                error_message=reject.get("rejectReason") or "Order rejected",
                raw=data,
            )
        trade_opened = fill.get("tradeOpened") or {}
        return OrderExecutionResult(
            ok=True,
            broker="oanda",
            status="confirmed",
            order_id=str(fill.get("orderID") or ""),
            position_id=str(trade_opened.get("tradeID") or ""),
            fill_price=float(fill["price"]) if fill.get("price") else None,
            raw=data,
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
        oanda_sym = to_oanda_symbol(symbol)
        decimals = get_price_decimals(symbol)
        units = int(round(lots * 100000))
        units = -abs(units) if side.lower() == "sell" else abs(units)

        order_obj: Dict[str, Any] = {
            "units": str(units),
            "instrument": oanda_sym,
            "price": f"{price:.{decimals}f}",
            "timeInForce": "GTC",
            "type": order_type.upper(),  # LIMIT | STOP
        }
        if stop_loss_price and stop_loss_price > 0:
            order_obj["stopLossOnFill"] = {"price": f"{stop_loss_price:.{decimals}f}"}
        if take_profit_price and take_profit_price > 0:
            order_obj["takeProfitOnFill"] = {"price": f"{take_profit_price:.{decimals}f}"}

        data = await self._request(
            "POST",
            f"/accounts/{self.account_id}/orders",
            json_body={"order": order_obj},
        )
        create_tx = data.get("orderCreateTransaction") or {}
        return OrderExecutionResult(
            ok=True,
            broker="oanda",
            status="confirmed",
            order_id=str(create_tx.get("id") or ""),
            raw=data,
        )

    async def close_position(
        self,
        position_id: str,
        lots: Optional[float] = None,
    ) -> OrderExecutionResult:
        body: Dict[str, Any] = {}
        if lots and lots > 0:
            body["units"] = str(int(round(lots * 100000)))
        else:
            body["units"] = "ALL"

        data = await self._request(
            "PUT",
            f"/accounts/{self.account_id}/trades/{position_id}/close",
            json_body=body,
        )
        fill = data.get("orderFillTransaction") or {}
        return OrderExecutionResult(
            ok=True,
            broker="oanda",
            status="confirmed",
            position_id=position_id,
            fill_price=float(fill["price"]) if fill.get("price") else None,
            raw=data,
        )

    async def modify_position_sltp(
        self,
        position_id: str,
        stop_loss_price: Optional[float] = None,
        take_profit_price: Optional[float] = None,
        order_id: Optional[str] = None,
        symbol: Optional[str] = None,
    ) -> OrderExecutionResult:
        decimals = get_price_decimals(symbol) if symbol else 5
        body: Dict[str, Any] = {}
        if stop_loss_price is not None and stop_loss_price > 0:
            body["stopLoss"] = {"price": f"{stop_loss_price:.{decimals}f}", "timeInForce": "GTC"}
        if take_profit_price is not None and take_profit_price > 0:
            body["takeProfit"] = {"price": f"{take_profit_price:.{decimals}f}", "timeInForce": "GTC"}

        data = await self._request(
            "PUT",
            f"/accounts/{self.account_id}/trades/{position_id}/orders",
            json_body=body,
        )
        return OrderExecutionResult(
            ok=True,
            broker="oanda",
            status="confirmed",
            position_id=position_id,
            raw=data,
        )

    async def cancel_order(self, order_id: str) -> OrderExecutionResult:
        data = await self._request("PUT", f"/accounts/{self.account_id}/orders/{order_id}/cancel")
        return OrderExecutionResult(
            ok=True,
            broker="oanda",
            status="confirmed",
            order_id=order_id,
            raw=data,
        )

    async def get_trade_history(self, limit: int = 50) -> List[Dict[str, Any]]:
        data = await self._request(
            "GET",
            f"/accounts/{self.account_id}/trades",
            params={"state": "CLOSED", "count": max(1, min(limit, 200))},
        )
        out = []
        for t in data.get("trades") or []:
            units = float(t.get("initialUnits", 0) or 0)
            out.append({
                "deal_id": str(t.get("id")),
                "order_id": str(t.get("id")),
                "position_id": str(t.get("id")),
                "type": "close",
                "side": "buy" if units >= 0 else "sell",
                "symbol": to_canonical_pair(t.get("instrument") or ""),
                "volume": round(abs(units) / 100000.0, 2),
                "price": float(t.get("averageClosePrice") or t.get("price") or 0),
                "profit": float(t.get("realizedPL", 0) or 0),
                "currency": "USD",
                "commission": 0.0,
                "time": t.get("closeTime") or t.get("openTime"),
            })
        return out


# Make asyncio import available for gather
import asyncio  # noqa: E402

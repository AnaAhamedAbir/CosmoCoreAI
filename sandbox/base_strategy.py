"""
Standalone BaseStrategy, FractionalPercentSizer, and EquityAnalyzer for the Sandbox.
Zero backend imports — mirrors CosmoCoreAI's OCO SL/TP/Trailing Stop mechanics.
"""

import math
import backtrader as bt


def _safe_float(val, default: float = 0.0) -> float:
    try:
        f = float(val)
        return default if (math.isnan(f) or math.isinf(f)) else f
    except Exception:
        return default


class BaseStrategy(bt.Strategy):
    params = (
        ('stop_loss', 0.0),
        ('take_profit', 0.0),
        ('trailing_stop', 0.0),
    )

    def __init__(self):
        self.trade_history = []
        self.order = None
        self.sl_order = None
        self.tp_order = None
        self.trail_order = None

    def _cancel_protective_orders(self):
        for attr in ('sl_order', 'tp_order', 'trail_order'):
            ord_ref = getattr(self, attr, None)
            if ord_ref is not None:
                try:
                    if ord_ref.status in (bt.Order.Created, bt.Order.Submitted, bt.Order.Accepted, bt.Order.Partial):
                        self.cancel(ord_ref)
                except Exception:
                    pass
                setattr(self, attr, None)

    def close(self, data=None, size=None, **kwargs):
        self._cancel_protective_orders()
        return super().close(data=data, size=size, **kwargs)

    def _place_protective_orders(self, is_long: bool, entry_price: float, pos_size: float):
        self._cancel_protective_orders()
        if pos_size <= 0 or entry_price <= 0:
            return

        sl_pct = _safe_float(self.params.stop_loss, 0.0)
        tp_pct = _safe_float(self.params.take_profit, 0.0)
        ts_pct = _safe_float(self.params.trailing_stop, 0.0)

        exit_fn = self.sell if is_long else self.buy
        oco_anchor = None

        if sl_pct > 0:
            sl_price = entry_price * (1.0 - sl_pct / 100.0) if is_long else entry_price * (1.0 + sl_pct / 100.0)
            if sl_price > 0:
                self.sl_order = exit_fn(exectype=bt.Order.Stop, price=sl_price, size=pos_size)
                oco_anchor = self.sl_order

        if tp_pct > 0:
            tp_price = entry_price * (1.0 + tp_pct / 100.0) if is_long else entry_price * (1.0 - tp_pct / 100.0)
            if tp_price > 0:
                kw = {"exectype": bt.Order.Limit, "price": tp_price, "size": pos_size}
                if oco_anchor is not None:
                    kw["oco"] = oco_anchor
                self.tp_order = exit_fn(**kw)
                if oco_anchor is None:
                    oco_anchor = self.tp_order

        if ts_pct > 0:
            kw = {"exectype": bt.Order.StopTrail, "trailpercent": ts_pct / 100.0, "size": pos_size}
            if oco_anchor is not None:
                kw["oco"] = oco_anchor
            self.trail_order = exit_fn(**kw)

    def notify_order(self, order):
        if order.status in (order.Submitted, order.Accepted):
            return

        is_protective = order in (self.sl_order, self.tp_order, self.trail_order)

        if order.status == order.Completed:
            is_buy = order.isbuy()
            price = _safe_float(order.executed.price, 0.0)
            size = abs(_safe_float(order.executed.size, 0.0))

            self.trade_history.append({
                "type": "buy" if is_buy else "sell",
                "price": price,
                "size": size,
                "time": int(bt.num2date(order.executed.dt).timestamp()),
            })

            if order is self.sl_order:
                self.sl_order = None
            elif order is self.tp_order:
                self.tp_order = None
            elif order is self.trail_order:
                self.trail_order = None

            pos_size = _safe_float(self.position.size, 0.0)
            if abs(pos_size) < 1e-12:
                self._cancel_protective_orders()
            elif not is_protective:
                if pos_size > 0 and is_buy:
                    self._place_protective_orders(is_long=True, entry_price=price, pos_size=pos_size)
                elif pos_size < 0 and not is_buy:
                    self._place_protective_orders(is_long=False, entry_price=price, pos_size=abs(pos_size))

            if order is self.order or not is_protective:
                self.order = None

        elif order.status in (order.Canceled, order.Margin, order.Rejected):
            if order is self.sl_order:
                self.sl_order = None
            elif order is self.tp_order:
                self.tp_order = None
            elif order is self.trail_order:
                self.trail_order = None
            if order is self.order or not is_protective:
                self.order = None


class EquityAnalyzer(bt.Analyzer):
    def __init__(self):
        self.equity_data = []

    def start(self):
        self.equity_data = []

    def next(self):
        try:
            current_time = self.datas[0].datetime.datetime(0)
            current_equity = _safe_float(self.strategy.broker.getvalue(), 0.0)
            self.equity_data.append({
                "time": int(current_time.timestamp()),
                "value": round(current_equity, 2),
            })
        except Exception:
            pass

    def get_analysis(self):
        return self.equity_data


class FractionalPercentSizer(bt.Sizer):
    params = (
        ('percents', 90),
        ('mode', 'percent'),
        ('value', 90.0),
        ('stop_loss', 0.0),
        ('leverage', 1.0),
    )

    def _getsizing(self, comminfo, cash, data, isbuy):
        position = self.broker.getposition(data)
        if position.size == 0:
            close_price = _safe_float(data.close[0], 0.0)
            equity = _safe_float(self.broker.get_value(), 0.0)
            avail_cash = _safe_float(cash, 0.0)
            if close_price <= 0 or equity <= 0 or avail_cash <= 0:
                return 0

            lev = max(1.0, _safe_float(self.params.leverage, 1.0))
            mode = self.params.mode or 'percent'
            raw_val = self.params.value if self.params.value is not None else self.params.percents
            val = _safe_float(raw_val, 90.0)
            if val <= 0:
                return 0

            max_notional = min(equity, avail_cash) * 0.95 if lev <= 1.0 else (equity * lev * 0.95)
            if max_notional <= 0:
                return 0

            if mode == 'fixed_usd':
                alloc = min(val, max_notional)
            elif mode == 'risk_percent':
                sl_pct = _safe_float(self.params.stop_loss, 0.0)
                pct = max(0.1, min(val, 100.0))
                if sl_pct > 0:
                    risk_amt = equity * (pct / 100.0)
                    alloc = min(risk_amt / (sl_pct / 100.0), max_notional)
                else:
                    alloc = min(equity * lev * (pct / 100.0), max_notional)
            else:
                pct = max(1.0, min(val, 100.0))
                alloc = min(equity * lev * (pct / 100.0), max_notional)

            size = alloc / close_price
            return size if (math.isfinite(size) and size > 0) else 0
        return abs(position.size)

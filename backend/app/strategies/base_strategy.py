import backtrader as bt


class BaseStrategy(bt.Strategy):
    """
    Base Strategy with OCO Risk Management (SL/TP/Trailing Stop for both Long & Short)
    & Trade Recording.
    """
    params = (
        ('stop_loss', 0.0),      # Percentage (e.g. 1.0 = 1%)
        ('take_profit', 0.0),    # Percentage (e.g. 2.0 = 2%)
        ('trailing_stop', 0.0),  # Percentage
    )

    def __init__(self):
        self.trade_history = []
        self.order = None
        self.sl_order = None
        self.tp_order = None
        self.trail_order = None

    def _cancel_protective_orders(self):
        """Cancel all pending SL, TP, and Trailing Stop orders safely."""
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
        """Cancel active protective brackets before closing to prevent double-fill position flips."""
        self._cancel_protective_orders()
        return super().close(data=data, size=size, **kwargs)

    def _place_protective_orders(self, is_long: bool, entry_price: float, pos_size: float):
        """Place OCO-linked SL/TP and optional Trailing Stop matching position direction."""
        self._cancel_protective_orders()
        if pos_size <= 0 or entry_price <= 0:
            return

        sl_pct = float(self.params.stop_loss or 0.0)
        tp_pct = float(self.params.take_profit or 0.0)
        ts_pct = float(self.params.trailing_stop or 0.0)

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
            price = float(order.executed.price)
            size = abs(float(order.executed.size))

            self.trade_history.append({
                "type": "buy" if is_buy else "sell",
                "price": price,
                "size": size,
                "time": int(bt.num2date(order.executed.dt).timestamp())
            })

            if order is self.sl_order:
                self.sl_order = None
            elif order is self.tp_order:
                self.tp_order = None
            elif order is self.trail_order:
                self.trail_order = None

            pos_size = float(self.position.size)
            if abs(pos_size) < 1e-12:
                # Position is now flat -> cancel any leftover protective orders; NEVER place new brackets!
                self._cancel_protective_orders()
            elif not is_protective:
                # Genuine entry fill (either long or short)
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

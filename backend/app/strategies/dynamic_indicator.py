import backtrader as bt
from app.strategies.base_strategy import BaseStrategy


class DynamicIndicatorStrategy(BaseStrategy):
    """
    Dynamically loads an indicator based on database configuration.
    Inherits BaseStrategy for SL/TP/Trailing Stop and trade_history recording.
    """
    params = (
        ('indicator_type', 'SMA'),  # SMA, RSI, EMA, BB, MACD, etc.
        ('params', {}),             # Dict of params like {'period': 14}
    )

    def __init__(self):
        super().__init__()
        self.dataclose = self.datas[0].close
        self.indicator = None
        self._ind_type = str(self.params.indicator_type or 'SMA').strip().upper()
        p = self.params.params or {}

        if self._ind_type in ('SMA', 'SIMPLE MOVING AVERAGE'):
            period = max(1, int(p.get('period', p.get('length', 20))))
            self.indicator = bt.indicators.SimpleMovingAverage(self.datas[0], period=period)
            self._mode = 'ma'
        elif self._ind_type in ('RSI', 'RELATIVE STRENGTH INDEX'):
            period = max(1, int(p.get('period', p.get('length', 14))))
            self.indicator = bt.indicators.RSI(self.datas[0], period=period)
            self._lower = float(p.get('lower', 30))
            self._upper = float(p.get('upper', 70))
            self._mode = 'rsi'
        elif self._ind_type in ('EMA', 'EXPONENTIAL MOVING AVERAGE'):
            period = max(1, int(p.get('period', p.get('length', 20))))
            self.indicator = bt.indicators.ExponentialMovingAverage(self.datas[0], period=period)
            self._mode = 'ma'
        elif self._ind_type in ('MACD',):
            fast = max(1, int(p.get('fast_period', p.get('fast', 12))))
            slow = max(fast + 1, int(p.get('slow_period', p.get('slow', 26))))
            sig = max(1, int(p.get('signal_period', p.get('signal', 9))))
            self.indicator = bt.indicators.MACD(self.datas[0], period_me1=fast, period_me2=slow, period_signal=sig)
            self._mode = 'macd'
        else:
            period = max(1, int(p.get('period', p.get('length', 20))))
            self.indicator = bt.indicators.SimpleMovingAverage(self.datas[0], period=period)
            self._mode = 'ma'

    def next(self):
        if not self.indicator or self.order:
            return

        if not self.position:
            signal = False
            if self._mode == 'rsi':
                signal = self.indicator[0] < self._lower
            elif self._mode == 'macd':
                signal = self.indicator.macd[0] > self.indicator.signal[0]
            else:
                signal = self.dataclose[0] > self.indicator[0]
            if signal:
                self.order = self.buy()
        else:
            signal = False
            if self._mode == 'rsi':
                signal = self.indicator[0] > self._upper
            elif self._mode == 'macd':
                signal = self.indicator.macd[0] < self.indicator.signal[0]
            else:
                signal = self.dataclose[0] < self.indicator[0]
            if signal:
                self.order = self.close()

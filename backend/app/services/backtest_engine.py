import inspect
import math
import os
import json
import random
import itertools
import logging
import warnings
import zlib
from typing import Any, Dict, List, Optional, Tuple

import backtrader as bt
import numpy as np
import pandas as pd
import quantstats as qs
from asgiref.sync import async_to_sync
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.storage_isolation import resolve_user_file_path, sanitize_identifier
from app.models.indicator import UserIndicator
from app.services.market_service import MarketService
from app.services.sandbox_client import sandbox_client
from app.services.strategy_ast_validator import validate_strategy_ast
from app.strategies import STRATEGY_MAP
from app.strategies.dynamic_indicator import DynamicIndicatorStrategy

# QuantStats setup
qs.extend_pandas()
warnings.filterwarnings("ignore", category=RuntimeWarning, module="quantstats")

logging.getLogger('matplotlib').setLevel(logging.WARNING)
logging.getLogger('backtrader').setLevel(logging.WARNING)

market_service = MarketService()

DATA_FEED_DIR = "app/data_feeds"
MAX_GRID_COMBINATIONS = 500
MAX_SNAPSHOT_CANDLES = 5000


def compress_backtest_snapshot(result: Dict[str, Any], max_candles: int = MAX_SNAPSHOT_CANDLES) -> bytes:
    """
    Serialize and zlib-compress a sanitized backtest result for persistent DB storage.
    Caps huge `candle_data` arrays (> max_candles) inside the DB copy only, preserving
    full equity_curve, benchmark_equity_curve, closed_trades, trades_log, monte_carlo,
    advanced_metrics, trade_analysis, sandboxed, report_file, and daily_returns.
    """
    snap = dict(result or {})
    candles = snap.get("candle_data")
    if isinstance(candles, list) and len(candles) > max_candles and max_candles >= 2:
        n = len(candles)
        # Evenly sample indices while preserving first and last candle
        indices = np.linspace(0, n - 1, num=max_candles, dtype=int)
        seen = set()
        sampled = []
        for idx in indices:
            i = int(idx)
            if i not in seen:
                seen.add(i)
                sampled.append(candles[i])
        snap["candle_data"] = sampled
    clean = sanitize_json_value(snap)
    raw = json.dumps(clean, allow_nan=False, separators=(",", ":")).encode("utf-8")
    return zlib.compress(raw, level=6)


def decompress_backtest_snapshot(blob: Optional[bytes]) -> Optional[Dict[str, Any]]:
    """Decompress a persisted backtest snapshot blob back into a JSON-safe dict."""
    if not blob:
        return None
    try:
        raw = zlib.decompress(bytes(blob))
        parsed = json.loads(raw.decode("utf-8"))
        return parsed if isinstance(parsed, dict) else None
    except Exception:
        return None

# Backward-compatible aliases for deduplicated built-in strategies
_LEGACY_STRATEGY_ALIASES = {
    "Adx": "ADX Trend",
    "Atr Breakout": "ATR Breakout",
    "Ichimoku": "Ichimoku Cloud",
    "Macd": "MACD Trend",
    "MACD": "MACD Trend",
    "Macd Histogram": "MACD Histogram",
    "Parabolic Sar": "Parabolic SAR",
    "Price Channel": "Price Channel Breakout",
    "Super Trend": "SuperTrend",
    "RSI Strategy": "RSI (Standard)",
    "RSI Crossover": "RSI (Standard)",
    "Stochastic": "Stochastic (Standard)",
    "CCI Strategy": "CCI (Standard)",
    "ROC (Rate of Change)": "Rate of Change (ROC)",
}


def sanitize_json_value(obj: Any) -> Any:
    """Recursively convert numpy scalars and replace NaN/Inf floats with 0.0 for safe JSON."""
    if obj is None or isinstance(obj, (bool, str)):
        return obj
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (float, np.floating)):
        val = float(obj)
        return 0.0 if (math.isnan(val) or math.isinf(val)) else val
    if isinstance(obj, int):
        return obj
    if isinstance(obj, dict):
        return {str(k): sanitize_json_value(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [sanitize_json_value(v) for v in obj]
    return obj


def _error_payload(msg: str) -> Dict[str, Any]:
    return {"status": "error", "error": msg, "message": msg}


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        f = float(val)
        return default if (math.isnan(f) or math.isinf(f)) else f
    except Exception:
        return default


def count_grid_combinations(params: Dict[str, Any]) -> Tuple[int, Optional[str]]:
    """
    Validate optimization range definitions and return (total_combinations, error_message).
    Prevents infinite loops (step <= 0, start > end) and combinatorial DoS.
    """
    if not params:
        return 0, "At least one tunable parameter is required."

    total = 1
    has_range = False
    for k, v in params.items():
        if isinstance(v, dict) and 'start' in v and 'end' in v:
            has_range = True
            try:
                start = float(v['start'])
                end = float(v['end'])
                step = float(v.get('step', 1))
            except (TypeError, ValueError):
                return 0, f"Parameter '{k}' range values must be numeric."
            if not (math.isfinite(start) and math.isfinite(end) and math.isfinite(step)):
                return 0, f"Parameter '{k}' range values must be finite numbers."
            if step <= 0:
                return 0, f"Parameter '{k}' step must be greater than 0."
            if end < start:
                return 0, f"Parameter '{k}' end ({end}) must be >= start ({start})."
            steps_count = int(math.floor(((end - start) / step) + 1e-9)) + 1
            if steps_count > MAX_GRID_COMBINATIONS:
                return steps_count, (
                    f"Parameter '{k}' generates {steps_count} values, exceeding the maximum allowed "
                    f"limit of {MAX_GRID_COMBINATIONS} combinations."
                )
            total *= steps_count
            if total > MAX_GRID_COMBINATIONS:
                return total, (
                    f"Optimization grid exceeds maximum allowed {MAX_GRID_COMBINATIONS} combinations "
                    f"(requested > {MAX_GRID_COMBINATIONS}). Narrow your ranges, increase step size, "
                    "or switch to Genetic Algorithm."
                )

    return (total if has_range else 0), None


class ProgressObserver(bt.Observer):
    """Emits deduplicated integer percent updates (0..100)."""
    lines = ('progress',)
    params = (
        ('total_len', 0),
        ('callback', None),
    )

    def __init__(self):
        super().__init__()
        self._last_percent = -1

    def next(self):
        total = self.params.total_len
        if total > 0 and self.params.callback:
            percent = min(100, max(0, int((len(self) / total) * 100)))
            if percent != self._last_percent:
                self._last_percent = percent
                self.params.callback(percent)


class EquityAnalyzer(bt.Analyzer):
    """Records bar-by-bar equity curve for TradingView-style charting."""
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
    """
    Configurable sizer supporting percent-of-equity, fixed-USD, and risk-based sizing.
    Safely respects leverage, prevents negative-equity sizing, and prevents 1x borrowing.
    """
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

            # Cap maximum notional safely so 1x spot can never over-borrow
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


def _parse_datetime_series(series: pd.Series) -> pd.Series:
    """Parse string, ISO, or Unix numeric (s/ms/us/ns) timestamps into timezone-naive Datetime Series."""
    if pd.api.types.is_datetime64_any_dtype(series):
        dt = pd.to_datetime(series, errors='coerce')
    elif pd.api.types.is_numeric_dtype(series):
        s_num = pd.to_numeric(series, errors='coerce').dropna()
        if s_num.empty:
            return pd.Series(pd.NaT, index=series.index)
        med = abs(float(s_num.median()))
        if med > 1e17:
            unit = 'ns'
        elif med > 1e14:
            unit = 'us'
        elif med > 1e11:
            unit = 'ms'
        else:
            unit = 's'
        dt = pd.to_datetime(series, unit=unit, errors='coerce', utc=True)
    else:
        # Check if string column actually contains pure integer timestamps
        sample = series.dropna().astype(str).head(5)
        if not sample.empty and all(v.strip().isdigit() for v in sample):
            return _parse_datetime_series(pd.to_numeric(series, errors='coerce'))
        dt = pd.to_datetime(series, errors='coerce', utc=True)

    if getattr(dt.dt, 'tz', None) is not None:
        dt = dt.dt.tz_convert('UTC').dt.tz_localize(None)
    return dt


class BacktestEngine:

    def _load_ohlcv_dataframe(
        self,
        db: Session,
        symbol: str,
        timeframe: str,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
        custom_data_file: Optional[str] = None,
        user_id: Optional[int] = None,
        progress_callback=None,
        auto_sync: bool = True,
        min_rows: int = 20,
    ) -> Tuple[Optional[pd.DataFrame], Optional[str], int, str]:
        """
        Unified OHLCV DataFrame loader for run(), optimize(), walk_forward(), and batch tasks.
        Returns (df, error_message, resample_compression, base_timeframe).
        Guarantees df.index is a sorted, deduplicated timezone-naive pd.DatetimeIndex.
        """
        resample_compression = 1
        base_timeframe = timeframe

        # Validate start_date / end_date ordering upfront
        parsed_start = None
        parsed_end = None
        if start_date:
            try:
                parsed_start = pd.to_datetime(start_date, utc=True).tz_localize(None)
            except Exception:
                return None, f"Invalid start_date format: '{start_date}'. Use YYYY-MM-DD.", 1, timeframe
        if end_date:
            try:
                parsed_end = pd.to_datetime(end_date, utc=True).tz_localize(None)
                if len(str(end_date).strip()) <= 10:
                    parsed_end = parsed_end.replace(hour=23, minute=59, second=59)
            except Exception:
                return None, f"Invalid end_date format: '{end_date}'. Use YYYY-MM-DD.", 1, timeframe
        if parsed_start is not None and parsed_end is not None and parsed_start > parsed_end:
            return None, f"Invalid date range: start_date ({start_date}) cannot be after end_date ({end_date}).", 1, timeframe

        df = None

        if custom_data_file:
            try:
                if user_id:
                    file_path = resolve_user_file_path(
                        DATA_FEED_DIR,
                        int(user_id),
                        custom_data_file,
                        fallback_shared=True,
                        allowed_extensions=(".csv", ".parquet"),
                    )
                else:
                    file_path = os.path.join(DATA_FEED_DIR, os.path.basename(custom_data_file))
            except ValueError as exc:
                return None, str(exc), 1, timeframe

            if not os.path.exists(file_path):
                return None, f"Custom data file '{custom_data_file}' not found on server.", 1, timeframe

            try:
                if file_path.lower().endswith(".parquet"):
                    df = pd.read_parquet(file_path)
                else:
                    df = pd.read_csv(file_path)

                df.columns = [str(c).lower().strip() for c in df.columns]

                date_col = None
                for candidate in ('datetime', 'date', 'timestamp', 'time', 'open_time'):
                    if candidate in df.columns:
                        date_col = candidate
                        break

                if date_col is not None:
                    dt_series = _parse_datetime_series(df[date_col])
                    if dt_series.isna().all():
                        return None, f"Column '{date_col}' contains no valid timestamps. Use YYYY-MM-DD HH:MM:SS or Unix timestamps.", 1, timeframe
                    df = df.copy()
                    df['_dt'] = dt_series
                    df.dropna(subset=['_dt'], inplace=True)
                    df.set_index('_dt', inplace=True)
                    df.index.name = 'datetime'
                elif isinstance(df.index, pd.DatetimeIndex):
                    if df.index.tz is not None:
                        df.index = df.index.tz_convert('UTC').tz_localize(None)
                else:
                    # Try unnamed first column if it parses as timestamps
                    first_col = df.columns[0] if len(df.columns) > 0 else None
                    if first_col and first_col.startswith("unnamed"):
                        dt_series = _parse_datetime_series(df[first_col])
                        if not dt_series.isna().all():
                            df = df.copy()
                            df['_dt'] = dt_series
                            df.dropna(subset=['_dt'], inplace=True)
                            df.set_index('_dt', inplace=True)
                            df.index.name = 'datetime'
                        else:
                            return None, "CSV file must contain a 'datetime', 'date', 'timestamp', or 'time' column.", 1, timeframe
                    else:
                        return None, "CSV file must contain a 'datetime', 'date', 'timestamp', or 'time' column.", 1, timeframe

                required_cols = ['open', 'high', 'low', 'close', 'volume']
                missing_cols = [col for col in required_cols if col not in df.columns]
                if missing_cols:
                    return None, f"CSV file is missing required columns: {missing_cols}", 1, timeframe

                df = df[required_cols].copy()
                for col in required_cols:
                    df[col] = pd.to_numeric(df[col], errors='coerce')
                df.dropna(subset=['open', 'high', 'low', 'close'], inplace=True)
                df['volume'] = df['volume'].fillna(0.0)
                df.sort_index(inplace=True)
                df = df[~df.index.duplicated(keep='last')]

                if parsed_start is not None:
                    df = df.loc[df.index >= parsed_start]
                if parsed_end is not None:
                    df = df.loc[df.index <= parsed_end]

                if len(df) < min_rows:
                    return None, f"Insufficient valid OHLCV rows in '{custom_data_file}' ({len(df)} rows; at least {min_rows} required).", 1, timeframe

            except Exception as e:
                return None, f"Error reading custom data file: {str(e)}", 1, timeframe

        else:
            candles = market_service.get_candles_from_db(db, symbol, timeframe, start_date, end_date)

            if (not candles or len(candles) < min_rows) and auto_sync:
                if progress_callback:
                    try:
                        progress_callback(5)
                    except TypeError:
                        progress_callback(5, meta={"status": "Syncing Data..."})
                try:
                    async_to_sync(market_service.fetch_and_store_candles)(
                        db=db, symbol=symbol, timeframe=timeframe, start_date=start_date, end_date=end_date, limit=1000
                    )
                    candles = market_service.get_candles_from_db(db, symbol, timeframe, start_date, end_date)
                except Exception as e:
                    print(f"❌ Auto-sync failed: {e}")

            if not candles or len(candles) < min_rows:
                if timeframe == '45m':
                    base_timeframe = '15m'
                    resample_compression = 3
                    candles = market_service.get_candles_from_db(db, symbol, '15m', start_date, end_date)
                elif timeframe == '2h':
                    base_timeframe = '1h'
                    resample_compression = 2
                    candles = market_service.get_candles_from_db(db, symbol, '1h', start_date, end_date)

            if not candles or len(candles) < min_rows:
                return None, f"Insufficient Data in Database for {symbol} ({timeframe}). Sync data or widen your date range.", 1, timeframe

            df = pd.DataFrame(candles, columns=['datetime', 'open', 'high', 'low', 'close', 'volume'])
            df['datetime'] = pd.to_datetime(df['datetime'], errors='coerce')
            df.dropna(subset=['datetime'], inplace=True)
            df.set_index('datetime', inplace=True)
            if df.index.tz is not None:
                df.index = df.index.tz_convert('UTC').tz_localize(None)
            for col in ('open', 'high', 'low', 'close', 'volume'):
                df[col] = pd.to_numeric(df[col], errors='coerce')
            df.dropna(subset=['open', 'high', 'low', 'close'], inplace=True)
            df['volume'] = df['volume'].fillna(0.0)
            df.sort_index(inplace=True)
            df = df[~df.index.duplicated(keep='last')]

        if not isinstance(df.index, pd.DatetimeIndex) or df.empty:
            return None, "Prepared market dataset does not have a valid DatetimeIndex.", 1, timeframe

        return df, None, resample_compression, base_timeframe

    def run(
        self,
        db: Session,
        symbol: str,
        timeframe: str,
        strategy_name: str,
        initial_cash: float,
        params: dict,
        start_date: str = None,
        end_date: str = None,
        custom_data_file: str = None,
        progress_callback=None,
        commission: float = 0.001,
        slippage: float = 0.0,
        leverage: float = 1.0,
        secondary_timeframe: str = None,
        stop_loss: float = 0.0,
        take_profit: float = 0.0,
        trailing_stop: float = 0.0,
        indicator_id: int = None,
        position_sizing: str = "percent",
        position_size_value: float = 90.0,
        direction: str = "both",
        df_data: pd.DataFrame = None,
        user_id: int = None,
        stage_callback=None,
    ):
        def _notify_stage(stage: str, pct: Optional[int] = None):
            if stage_callback:
                try:
                    stage_callback(stage, pct)
                except Exception:
                    pass

        initial_cash = _safe_float(initial_cash, 0.0)
        if initial_cash <= 0:
            return _error_payload("initial_cash must be greater than 0.")
        leverage = max(1.0, _safe_float(leverage, 1.0))
        commission = max(0.0, _safe_float(commission, 0.001))
        slippage = max(0.0, _safe_float(slippage, 0.0))

        resample_compression = 1
        base_timeframe = timeframe
        df = None

        _notify_stage("loading_data", 5)
        if df_data is not None:
            df = df_data.copy()
            if not isinstance(df.index, pd.DatetimeIndex):
                return _error_payload("Provided DataFrame does not have a DatetimeIndex.")
            if df.index.tz is not None:
                df.index = df.index.tz_convert('UTC').tz_localize(None)
            if len(df) < 2:
                return _error_payload("Insufficient candle bars for backtest execution.")
        else:
            df, load_err, resample_compression, base_timeframe = self._load_ohlcv_dataframe(
                db=db,
                symbol=symbol,
                timeframe=timeframe,
                start_date=start_date,
                end_date=end_date,
                custom_data_file=custom_data_file,
                user_id=user_id,
                progress_callback=progress_callback,
            )
            if load_err or df is None:
                return _error_payload(load_err or "Insufficient Data in Database.")

        total_candles = len(df)

        clean_params = {}
        for k, v in (params or {}).items():
            if isinstance(v, bool):
                clean_params[k] = v
                continue
            try:
                f_val = float(v)
                clean_params[k] = int(f_val) if f_val.is_integer() and not isinstance(v, float) else f_val
            except Exception:
                clean_params[k] = v

        stop_loss = max(0.0, _safe_float(stop_loss, 0.0))
        take_profit = max(0.0, _safe_float(take_profit, 0.0))
        trailing_stop = max(0.0, _safe_float(trailing_stop, 0.0))

        if stop_loss > 0:
            clean_params['stop_loss'] = stop_loss
        if take_profit > 0:
            clean_params['take_profit'] = take_profit
        if trailing_stop > 0:
            clean_params['trailing_stop'] = trailing_stop

        cerebro = bt.Cerebro(tradehistory=True)
        data_feed = bt.feeds.PandasData(dataname=df[['open', 'high', 'low', 'close', 'volume']])

        if resample_compression > 1:
            tf_mapping = {'m': bt.TimeFrame.Minutes, 'h': bt.TimeFrame.Hours, 'd': bt.TimeFrame.Days}
            bt_timeframe = tf_mapping.get(base_timeframe[-1], bt.TimeFrame.Minutes)
            cerebro.resampledata(data_feed, timeframe=bt_timeframe, compression=resample_compression)
        else:
            cerebro.adddata(data_feed)

        if secondary_timeframe:
            tf_map = {
                "1m": (bt.TimeFrame.Minutes, 1), "5m": (bt.TimeFrame.Minutes, 5),
                "15m": (bt.TimeFrame.Minutes, 15), "30m": (bt.TimeFrame.Minutes, 30),
                "1h": (bt.TimeFrame.Minutes, 60), "4h": (bt.TimeFrame.Minutes, 240),
                "1d": (bt.TimeFrame.Days, 1), "1w": (bt.TimeFrame.Weeks, 1),
            }
            if secondary_timeframe in tf_map:
                bt_tf, compression = tf_map[secondary_timeframe]
                cerebro.resampledata(data_feed, timeframe=bt_tf, compression=compression, name=f"TF_{secondary_timeframe}")

        if progress_callback:
            obs_total = total_candles // resample_compression if resample_compression > 1 else total_candles
            cerebro.addobserver(ProgressObserver, total_len=obs_total, callback=progress_callback)

        if indicator_id:
            if not user_id:
                return _error_payload("Authentication is required to use custom indicators.")
            indicator = (
                db.query(UserIndicator)
                .filter(
                    UserIndicator.id == indicator_id,
                    or_(UserIndicator.user_id == int(user_id), UserIndicator.is_public == True),
                )
                .first()
            )
            if not indicator:
                return _error_payload(f"Custom Indicator {indicator_id} not found or access denied.")
            strategy_class = DynamicIndicatorStrategy
            clean_params['indicator_type'] = indicator.base_type
            clean_params['params'] = indicator.parameters or {}
        else:
            # 1. Check user-scoped custom Python strategy -> ALWAYS route through isolated sandbox!
            try:
                custom_code = self._resolve_custom_strategy_code(strategy_name, user_id=user_id)
            except ValueError as exc:
                return _error_payload(str(exc))

            if custom_code is not None:
                return self._run_sandboxed_backtest(
                    df=df,
                    symbol=symbol,
                    timeframe=timeframe,
                    strategy_name=strategy_name,
                    strategy_code=custom_code,
                    initial_cash=initial_cash,
                    params=clean_params,
                    commission=commission,
                    slippage=slippage,
                    leverage=leverage,
                    secondary_timeframe=secondary_timeframe,
                    stop_loss=stop_loss,
                    take_profit=take_profit,
                    trailing_stop=trailing_stop,
                    position_sizing=position_sizing,
                    position_size_value=position_size_value,
                    direction=direction,
                    progress_callback=progress_callback,
                    stage_callback=stage_callback,
                )

            # 2. Trusted built-in library strategy (runs natively in-process)
            strategy_class = self._load_strategy_class(strategy_name)
            if not strategy_class:
                return _error_payload(f"Strategy '{strategy_name}' not found.")

        valid_params = self._smart_filter_params(strategy_class, clean_params)
        if 'stop_loss' in clean_params:
            valid_params['stop_loss'] = clean_params['stop_loss']
        if 'take_profit' in clean_params:
            valid_params['take_profit'] = clean_params['take_profit']
        if 'trailing_stop' in clean_params:
            valid_params['trailing_stop'] = clean_params['trailing_stop']

        run_strategy_class = self._wrap_direction_strategy(strategy_class, direction)

        try:
            cerebro.addstrategy(run_strategy_class, **valid_params)
        except Exception as e:
            return _error_payload(f"Failed to initialize strategy parameters: {str(e)}")

        cerebro.broker.setcash(initial_cash)
        # Keep stocklike=True with leverage: Backtrader's stocklike=False without
        # margin= defaults to $1.00 fixed margin per unit, breaking sub-$1 assets
        # (DOGE, SHIB, PEPE). With stocklike=True, margin = price * size / leverage.
        cerebro.broker.setcommission(
            commission=commission,
            commtype=bt.CommInfoBase.COMM_PERC,
            leverage=leverage,
            stocklike=True,
        )
        if slippage > 0:
            cerebro.broker.set_slippage_perc(perc=slippage)

        cerebro.addsizer(
            FractionalPercentSizer,
            percents=position_size_value if position_sizing == 'percent' else 90,
            mode=position_sizing,
            value=position_size_value,
            stop_loss=stop_loss,
            leverage=leverage,
        )

        cerebro.addanalyzer(bt.analyzers.PyFolio, _name='pyfolio')
        cerebro.addanalyzer(bt.analyzers.TradeAnalyzer, _name="trades")
        cerebro.addanalyzer(bt.analyzers.DrawDown, _name="drawdown")
        cerebro.addanalyzer(bt.analyzers.Transactions, _name="transactions")
        cerebro.addanalyzer(EquityAnalyzer, _name='equity_curve')

        start_value = cerebro.broker.getvalue()
        _notify_stage("executing", 20)
        try:
            results = cerebro.run()
            first_strat = results[0]
        except IndexError:
            return _error_payload(
                "Critical Error: 'Array Index Out of Range'. Ensure sufficient candles for indicator lookback and define all indicators inside __init__(), not next()."
            )
        except Exception as e:
            err_lower = str(e).lower()
            if "array index out of range" in err_lower or "list index out of range" in err_lower or "array assignment index out of range" in err_lower:
                return _error_payload(
                    "Critical Error: 'Index Out of Range'. Not enough candles for indicator warm-up period, or an Indicator was instantiated inside next()."
                )
            return _error_payload(f"Backtest execution failed: {str(e)}")

        _notify_stage("analyzing", 85)
        end_value = _safe_float(cerebro.broker.getvalue(), start_value)
        profit_value = end_value - start_value
        profit_percent = round((profit_value / start_value) * 100.0, 2) if start_value > 0 else 0.0

        detailed_trade_analysis = self._format_trade_analysis(first_strat, initial_cash=initial_cash)
        qs_metrics = self._calculate_metrics(first_strat, start_value, end_value, trade_analysis=detailed_trade_analysis)

        executed_trades = list(getattr(first_strat, 'trade_history', []) or [])
        if not executed_trades:
            trans_anal = first_strat.analyzers.transactions.get_analysis()
            for dt, trans_list in trans_anal.items():
                for trans in trans_list:
                    size = _safe_float(trans[0], 0.0)
                    price = _safe_float(trans[1], 0.0)
                    executed_trades.append({
                        "type": "buy" if size > 0 else "sell",
                        "price": price,
                        "size": abs(size),
                        "time": int(dt.timestamp()),
                    })
            executed_trades.sort(key=lambda x: x['time'])

        ts_seconds = (df.index.astype('int64') // 10**9).tolist()
        chart_candles = [
            [int(t), float(o), float(h), float(l), float(c), float(v)]
            for t, o, h, l, c, v in zip(
                ts_seconds, df['open'], df['high'], df['low'], df['close'], df['volume']
            )
        ]

        try:
            equity_curve = first_strat.analyzers.equity_curve.get_analysis()
            if not equity_curve:
                equity_curve = [{"time": int(df.index[0].timestamp()), "value": round(initial_cash, 2)}]
        except Exception:
            equity_curve = [{"time": int(df.index[0].timestamp()), "value": round(initial_cash, 2)}]

        monte_carlo_results = self.perform_monte_carlo(first_strat, initial_cash)

        daily_returns_json = None
        try:
            portfolio_stats = first_strat.analyzers.getbyname('pyfolio')
            returns, _, _, _ = portfolio_stats.get_pf_items()
            if returns is not None and not returns.empty:
                returns.index = returns.index.tz_localize(None)
                clean_ret = returns.replace([np.inf, -np.inf], 0.0).fillna(0.0)
                daily_returns_json = clean_ret.to_json(date_format='iso')
        except Exception:
            daily_returns_json = None

        benchmark_equity_curve, benchmark_return_pct, alpha_pct = self._compute_benchmark_metrics(
            df, initial_cash, profit_percent, equity_curve
        )
        closed_trades, analytics_breakdown = self._extract_closed_trades_and_breakdown(
            first_strat, df, initial_cash, stop_loss
        )

        payload = {
            "status": "success",
            "sandboxed": False,
            "symbol": symbol,
            "timeframe": timeframe,
            "strategy": strategy_name,
            "initial_cash": initial_cash,
            "leverage": leverage,
            "final_value": round(end_value, 2),
            "profit_percent": profit_percent,
            "benchmark_return_pct": benchmark_return_pct,
            "alpha_pct": alpha_pct,
            "total_candles": total_candles,
            "total_trades": detailed_trade_analysis.get('total_closed', 0),
            "advanced_metrics": qs_metrics["metrics"],
            "heatmap_data": qs_metrics["heatmap"],
            "underwater_data": qs_metrics["underwater"],
            "histogram_data": qs_metrics["histogram"],
            "report_file": None,  # Generated once with task_id in run_backtest_task / download-report
            "trades_log": executed_trades,
            "closed_trades": closed_trades,
            "analytics_breakdown": analytics_breakdown,
            "candle_data": chart_candles,
            "trade_analysis": detailed_trade_analysis,
            "equity_curve": equity_curve,
            "benchmark_equity_curve": benchmark_equity_curve,
            "benchmark_curve": benchmark_equity_curve,
            "daily_returns": daily_returns_json,
            "monte_carlo": monte_carlo_results,
        }
        return sanitize_json_value(payload)

    def _compute_benchmark_metrics(
        self,
        df: pd.DataFrame,
        initial_cash: float,
        profit_percent: float,
        equity_curve: Optional[List[Dict[str, Any]]] = None,
    ) -> Tuple[List[Dict[str, Any]], float, float]:
        """
        Compute Buy & Hold benchmark equity curve aligned to `equity_curve` timestamps
        plus `benchmark_return_pct` and `alpha_pct = profit_percent - benchmark_return_pct`.
        """
        try:
            if df is None or df.empty or 'close' not in df.columns:
                return [], 0.0, round(_safe_float(profit_percent, 0.0), 2)
            first_close = _safe_float(df['close'].iloc[0], 0.0)
            last_close = _safe_float(df['close'].iloc[-1], 0.0)
            if first_close <= 0:
                return [], 0.0, round(_safe_float(profit_percent, 0.0), 2)

            benchmark_return_pct = round(((last_close - first_close) / first_close) * 100.0, 2)
            alpha_pct = round(_safe_float(profit_percent, 0.0) - benchmark_return_pct, 2)
            scale = initial_cash / first_close

            ts_arr = (df.index.astype('int64') // 10**9).to_numpy()
            close_arr = df['close'].to_numpy(dtype=float)

            aligned_curve: List[Dict[str, Any]] = []
            if equity_curve:
                for pt in equity_curve:
                    if not isinstance(pt, dict) or "time" not in pt:
                        continue
                    t = int(pt["time"])
                    pos = int(np.searchsorted(ts_arr, t, side="right")) - 1
                    pos = max(0, min(pos, len(close_arr) - 1))
                    c_val = _safe_float(close_arr[pos], first_close)
                    aligned_curve.append({"time": t, "value": round(c_val * scale, 2)})
            else:
                n = len(ts_arr)
                step = max(1, n // 1000)
                indices = list(range(0, n, step))
                if indices and indices[-1] != n - 1:
                    indices.append(n - 1)
                for idx in indices:
                    c_val = _safe_float(close_arr[idx], first_close)
                    aligned_curve.append({"time": int(ts_arr[idx]), "value": round(c_val * scale, 2)})

            return aligned_curve, benchmark_return_pct, alpha_pct
        except Exception:
            return [], 0.0, round(_safe_float(profit_percent, 0.0), 2)

    def _compute_benchmark_curve(self, df: pd.DataFrame, initial_cash: float):
        """Legacy helper: build Buy & Hold equity curve aligned with candle timestamps."""
        curve, _, _ = self._compute_benchmark_metrics(df, initial_cash, 0.0, equity_curve=None)
        return curve

    def _extract_closed_trades_and_breakdown(self, strategy, df: pd.DataFrame, initial_cash: float, stop_loss: float = 0.0):
        """Extract round-trip closed trades with MAE/MFE/R-multiple and session/streak breakdown."""
        closed_trades = []
        breakdown = {
            "expectancy": 0.0,
            "sqn": 0.0,
            "max_consecutive_wins": 0,
            "max_consecutive_losses": 0,
            "avg_duration_hours": 0.0,
            "by_weekday": [],
            "by_hour": [],
        }
        try:
            if not hasattr(strategy, '_trades'):
                return closed_trades, breakdown

            raw_trades = []
            for feed in strategy._trades:
                raw_trades.extend(strategy._trades[feed][0])

            df_idx = df
            if not isinstance(df_idx.index, pd.DatetimeIndex):
                df_idx = df_idx.copy()
                df_idx.index = pd.to_datetime(df_idx.index)

            pnls = []
            durations_sec = []
            weekday_map = {i: {"day": name, "trades": 0, "wins": 0, "pnl": 0.0} for i, name in enumerate(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])}
            hour_map = {h: {"hour": f"{h:02d}:00", "trades": 0, "wins": 0, "pnl": 0.0} for h in range(24)}

            for idx, t in enumerate(raw_trades):
                try:
                    dt_open = bt.num2date(t.dtopen)
                    dt_close = bt.num2date(t.dtclose)
                    entry_ts = int(dt_open.timestamp())
                    exit_ts = int(dt_close.timestamp())

                    hist = getattr(t, 'history', []) or []
                    is_long = bool(getattr(t, 'long', True))
                    entry_price = _safe_float(getattr(t, 'price', 0.0), 0.0)
                    exit_price = entry_price
                    trade_size = abs(_safe_float(getattr(t, 'size', 0.0), 0.0))

                    if hist:
                        first_ev = getattr(hist[0], 'event', None)
                        last_ev = getattr(hist[-1], 'event', None)
                        if first_ev is not None:
                            raw_sz = _safe_float(getattr(first_ev, 'size', 0.0), 0.0)
                            if raw_sz != 0:
                                is_long = raw_sz > 0
                                trade_size = abs(raw_sz)
                            if getattr(first_ev, 'price', None):
                                entry_price = _safe_float(first_ev.price, entry_price)
                        if last_ev is not None and getattr(last_ev, 'price', None):
                            exit_price = _safe_float(last_ev.price, exit_price)

                    pnl_gross = _safe_float(getattr(t, 'pnl', 0.0), 0.0)
                    pnl_net = _safe_float(getattr(t, 'pnlcomm', pnl_gross), pnl_gross)
                    commission_paid = _safe_float(getattr(t, 'commission', 0.0), 0.0)
                    notional = entry_price * trade_size
                    ret_pct = (pnl_net / notional * 100.0) if notional > 0 else 0.0
                    dur_sec = max(0, exit_ts - entry_ts)
                    durations_sec.append(dur_sec)

                    mae_pct = 0.0
                    mfe_pct = 0.0
                    if entry_price > 0 and not df_idx.empty:
                        try:
                            o_cmp = pd.Timestamp(dt_open).tz_localize(None)
                            c_cmp = pd.Timestamp(dt_close).tz_localize(None)
                            window = df_idx.loc[o_cmp:c_cmp]
                            if not window.empty:
                                max_h = _safe_float(window['high'].max(), entry_price)
                                min_l = _safe_float(window['low'].min(), entry_price)
                                if is_long:
                                    mfe_pct = max(0.0, (max_h - entry_price) / entry_price * 100.0)
                                    mae_pct = min(0.0, (min_l - entry_price) / entry_price * 100.0)
                                else:
                                    mfe_pct = max(0.0, (entry_price - min_l) / entry_price * 100.0)
                                    mae_pct = min(0.0, (entry_price - max_h) / entry_price * 100.0)
                        except Exception:
                            pass

                    r_mult = round(ret_pct / stop_loss, 2) if stop_loss and stop_loss > 0 else None

                    closed_trades.append({
                        "id": idx + 1,
                        "side": "LONG" if is_long else "SHORT",
                        "entry_time": entry_ts,
                        "exit_time": exit_ts,
                        "entry_price": round(entry_price, 6),
                        "exit_price": round(exit_price, 6),
                        "size": round(trade_size, 6),
                        "pnl": round(pnl_gross, 2),
                        "pnl_net": round(pnl_net, 2),
                        "commission": round(commission_paid, 4),
                        "return_pct": round(ret_pct, 2),
                        "duration_bars": int(getattr(t, 'barlen', 0) or 0),
                        "duration_seconds": dur_sec,
                        "mae_pct": round(mae_pct, 2),
                        "mfe_pct": round(mfe_pct, 2),
                        "r_multiple": r_mult,
                    })

                    pnls.append(pnl_net)
                    wd = dt_open.weekday()
                    hr = dt_open.hour
                    weekday_map[wd]["trades"] += 1
                    weekday_map[wd]["pnl"] += pnl_net
                    if pnl_net > 0:
                        weekday_map[wd]["wins"] += 1
                    hour_map[hr]["trades"] += 1
                    hour_map[hr]["pnl"] += pnl_net
                    if pnl_net > 0:
                        hour_map[hr]["wins"] += 1
                except Exception:
                    continue

            if pnls:
                pnl_arr = np.array(pnls, dtype=float)
                wins = pnl_arr[pnl_arr > 0]
                losses = pnl_arr[pnl_arr <= 0]
                win_prob = len(wins) / len(pnl_arr)
                avg_w = float(np.mean(wins)) if len(wins) else 0.0
                avg_l = float(np.mean(losses)) if len(losses) else 0.0
                breakdown["expectancy"] = round((win_prob * avg_w) + ((1.0 - win_prob) * avg_l), 2)
                std_pnl = float(np.std(pnl_arr))
                breakdown["sqn"] = round((math.sqrt(len(pnl_arr)) * float(np.mean(pnl_arr)) / std_pnl), 2) if std_pnl > 0 else 0.0

                cur_w = cur_l = max_w = max_l = 0
                for p in pnls:
                    if p > 0:
                        cur_w += 1
                        cur_l = 0
                        max_w = max(max_w, cur_w)
                    else:
                        cur_l += 1
                        cur_w = 0
                        max_l = max(max_l, cur_l)
                breakdown["max_consecutive_wins"] = max_w
                breakdown["max_consecutive_losses"] = max_l
                breakdown["avg_duration_hours"] = round((sum(durations_sec) / len(durations_sec)) / 3600.0, 2) if durations_sec else 0.0

            breakdown["by_weekday"] = [
                {
                    "day": v["day"],
                    "trades": v["trades"],
                    "win_rate": round((v["wins"] / v["trades"] * 100.0), 1) if v["trades"] else 0.0,
                    "pnl": round(v["pnl"], 2),
                }
                for v in weekday_map.values()
            ]
            breakdown["by_hour"] = [
                {
                    "hour": v["hour"],
                    "trades": v["trades"],
                    "win_rate": round((v["wins"] / v["trades"] * 100.0), 1) if v["trades"] else 0.0,
                    "pnl": round(v["pnl"], 2),
                }
                for v in hour_map.values() if v["trades"] > 0
            ]
        except Exception as e:
            print(f"⚠️ Closed trades extraction error: {e}")

        return closed_trades, breakdown

    def _format_trade_analysis(self, strategy, initial_cash: float = 0.0):
        try:
            analysis = strategy.analyzers.trades.get_analysis()

            def get(d, keys, default=0):
                for k in keys:
                    if isinstance(d, dict):
                        d = d.get(k, default)
                    else:
                        return default
                return d

            def extract_count(side_dict, key):
                """Backtrader TradeAnalyzer stores long.won / short.won as direct int (not dict)."""
                if not isinstance(side_dict, dict):
                    return 0
                val = side_dict.get(key, 0)
                if isinstance(val, dict):
                    return int(val.get('total', 0) or 0)
                return int(val or 0)

            total = analysis.get('total', {})
            won = analysis.get('won', {})
            lost = analysis.get('lost', {})
            pnl = analysis.get('pnl', {})
            long_t = analysis.get('long', {})
            short_t = analysis.get('short', {})

            total_closed = int(total.get('closed', 0) or 0)
            total_open = int(total.get('open', 0) or 0)
            total_won = int(won.get('total', 0) or 0)
            total_lost = int(lost.get('total', 0) or 0)
            win_rate = (total_won / total_closed * 100.0) if total_closed > 0 else 0.0

            gross_pnl = _safe_float(get(pnl, ['gross', 'total']), 0.0)
            net_pnl = _safe_float(get(pnl, ['net', 'total']), 0.0)
            avg_pnl = _safe_float(get(pnl, ['net', 'average']), 0.0)
            avg_win_trade = _safe_float(get(won, ['pnl', 'average']), 0.0)
            avg_loss_trade = _safe_float(get(lost, ['pnl', 'average']), 0.0)
            ratio_avg_win_loss = abs(avg_win_trade / avg_loss_trade) if avg_loss_trade != 0 else 0.0
            largest_win_value = _safe_float(get(won, ['pnl', 'max']), 0.0)
            largest_loss_value = _safe_float(get(lost, ['pnl', 'max']), 0.0)

            largest_win_percent = 0.0
            largest_loss_percent = 0.0
            if hasattr(strategy, '_trades'):
                all_trades = []
                for feed in strategy._trades:
                    all_trades.extend(strategy._trades[feed][0])
                for t in all_trades:
                    # Closed trades have t.size == 0; derive entry notional from trade history
                    hist = getattr(t, 'history', []) or []
                    notional = 0.0
                    if hist:
                        first_ev = getattr(hist[0], 'event', None)
                        if first_ev is not None:
                            notional = abs(_safe_float(getattr(first_ev, 'price', 0.0), 0.0) * _safe_float(getattr(first_ev, 'size', 0.0), 0.0))
                    if notional <= 0:
                        notional = abs(_safe_float(getattr(t, 'price', 0.0), 0.0) * _safe_float(getattr(t, 'size', 0.0), 0.0))
                    if notional <= 0 and initial_cash > 0:
                        notional = initial_cash
                    if notional > 0:
                        trade_net = _safe_float(getattr(t, 'pnlcomm', getattr(t, 'pnl', 0.0)), 0.0)
                        roi = (trade_net / notional) * 100.0
                        if roi > largest_win_percent:
                            largest_win_percent = roi
                        if roi < largest_loss_percent:
                            largest_loss_percent = roi

            return sanitize_json_value({
                "total_closed": total_closed,
                "total_open": total_open,
                "total_won": total_won,
                "total_lost": total_lost,
                "win_rate": round(win_rate, 2),
                "long_trades_total": extract_count(long_t, 'total'),
                "long_trades_won": extract_count(long_t, 'won'),
                "short_trades_total": extract_count(short_t, 'total'),
                "short_trades_won": extract_count(short_t, 'won'),
                "gross_profit": round(gross_pnl, 2),
                "net_profit": round(net_pnl, 2),
                "avg_pnl": round(avg_pnl, 2),
                "avg_win": round(avg_win_trade, 2),
                "avg_loss": round(avg_loss_trade, 2),
                "ratio_avg_win_loss": round(ratio_avg_win_loss, 2),
                "largest_win_value": round(largest_win_value, 2),
                "largest_loss_value": round(largest_loss_value, 2),
                "largest_win_percent": round(largest_win_percent, 2),
                "largest_loss_percent": round(largest_loss_percent, 2),
            })
        except Exception:
            return {}

    def perform_monte_carlo(self, strategy, initial_cash: float, simulations: int = 1000, confidence_level: float = 0.95):
        """
        Bootstrap Monte Carlo simulation (sampling net trade PnLs WITH replacement)
        so simulated final equities vary genuinely across confidence percentiles
        while staying anchored to net strategy performance (including commissions).
        Equity is floored at 0.0 so drawdowns strictly stay within [-100%, 0%].
        """
        trades_pnl = []
        if hasattr(strategy, '_trades'):
            for feed in strategy._trades:
                for t in strategy._trades[feed][0]:
                    trades_pnl.append(_safe_float(getattr(t, 'pnlcomm', getattr(t, 'pnl', 0.0)), 0.0))
        return self.perform_monte_carlo_from_pnls(trades_pnl, initial_cash, simulations=simulations, confidence_level=confidence_level)

    def perform_monte_carlo_from_pnls(
        self,
        trades_pnl: List[float],
        initial_cash: float,
        simulations: int = 1000,
        confidence_level: float = 0.95,
    ):
        initial_cash = _safe_float(initial_cash, 0.0)
        if initial_cash <= 0 or not trades_pnl or len(trades_pnl) < 10:
            return None

        trades_arr = np.array([_safe_float(p, 0.0) for p in trades_pnl], dtype=float)
        n_trades = len(trades_arr)

        # Vectorized bootstrap resampling with replacement: shape (simulations, n_trades)
        rng = np.random.default_rng()
        sampled = rng.choice(trades_arr, size=(simulations, n_trades), replace=True)

        # Build equity curves starting from initial_cash and floor at 0 (cannot lose >100% at spot/isolated)
        cum_pnl = np.cumsum(sampled, axis=1)
        raw_curves = np.concatenate([np.full((simulations, 1), initial_cash), initial_cash + cum_pnl], axis=1)
        curve_matrix = np.maximum(0.0, raw_curves)

        final_equities = curve_matrix[:, -1]
        min_equities = np.min(curve_matrix, axis=1)
        ruin_count = int(np.sum(min_equities < (initial_cash * 0.2)))

        # Drawdown computation guarded against peak == 0
        peaks = np.maximum.accumulate(curve_matrix, axis=1)
        with np.errstate(divide='ignore', invalid='ignore'):
            drawdowns = np.where(peaks > 0, (curve_matrix - peaks) / peaks, -1.0)
        max_drawdowns = np.clip(np.min(drawdowns, axis=1) * 100.0, -100.0, 0.0)

        median_equity = float(np.median(final_equities))
        median_return = median_equity - initial_cash
        avg_drawdown = float(np.mean(max_drawdowns))
        worst_drawdown = float(np.percentile(max_drawdowns, 5))
        risk_of_ruin = (ruin_count / simulations) * 100.0

        percentile_bands = []
        try:
            total_pts = curve_matrix.shape[1]
            indices = np.unique(np.linspace(0, total_pts - 1, min(60, total_pts), dtype=int))
            for idx in indices:
                col = curve_matrix[:, idx]
                percentile_bands.append({
                    "trade": int(idx),
                    "p5": round(float(np.percentile(col, 5)), 2),
                    "p25": round(float(np.percentile(col, 25)), 2),
                    "p50": round(float(np.percentile(col, 50)), 2),
                    "p75": round(float(np.percentile(col, 75)), 2),
                    "p95": round(float(np.percentile(col, 95)), 2),
                })
        except Exception:
            percentile_bands = []

        distribution = []
        try:
            counts, edges = np.histogram(final_equities, bins=12)
            for i in range(len(counts)):
                distribution.append({
                    "range": f"${int(edges[i]):,}",
                    "count": int(counts[i]),
                })
        except Exception:
            distribution = []

        return sanitize_json_value({
            "simulations": simulations,
            "median_equity": round(median_equity, 2),
            "median_profit": round(median_return, 2),
            "worst_case_equity_95": round(float(np.percentile(final_equities, 5)), 2),
            "best_case_equity_95": round(float(np.percentile(final_equities, 95)), 2),
            "risk_of_ruin_percent": round(risk_of_ruin, 2),
            "expected_max_drawdown": round(avg_drawdown, 2),
            "worst_case_drawdown_95": round(worst_drawdown, 2),
            "percentile_bands": percentile_bands,
            "distribution": distribution,
        })

    def _wrap_direction_strategy(self, strategy_class, direction: str = "both"):
        if direction not in ("long", "short"):
            return strategy_class
        _base = strategy_class
        _dir = direction

        class DirectionFilteredStrategy(_base):
            def buy(self, *args, **kwargs):
                if _dir == "short" and self.position.size >= 0:
                    return None
                return super().buy(*args, **kwargs)

            def sell(self, *args, **kwargs):
                if _dir == "long" and self.position.size <= 0:
                    return None
                return super().sell(*args, **kwargs)

        return DirectionFilteredStrategy

    def optimize(
        self,
        db: Session,
        symbol: str,
        timeframe: str,
        strategy_name: str,
        initial_cash: float,
        params: dict,
        start_date: str = None,
        end_date: str = None,
        custom_data_file: str = None,
        method="grid",
        population_size=50,
        generations=10,
        progress_callback=None,
        abort_callback=None,
        commission: float = 0.001,
        slippage: float = 0.0,
        leverage: float = 1.0,
        df_data: pd.DataFrame = None,
        opt_target: str = "profit",
        min_trades: int = 5,
        stop_loss: float = 0.0,
        take_profit: float = 0.0,
        trailing_stop: float = 0.0,
        position_sizing: str = "percent",
        position_size_value: float = 90.0,
        direction: str = "both",
        user_id: int = None,
    ):
        initial_cash = _safe_float(initial_cash, 0.0)
        if initial_cash <= 0:
            return _error_payload("initial_cash must be greater than 0.")

        population_size = max(4, min(int(population_size or 20), 200))
        generations = max(1, min(int(generations or 5), 50))

        # Validate param ranges before doing any heavy work
        if method == "grid":
            combo_count, range_err = count_grid_combinations(params or {})
            if range_err:
                return _error_payload(range_err)
            if combo_count == 0:
                return _error_payload("No parameter ranges defined for grid optimization.")

        if df_data is not None:
            df = df_data.copy()
            if not isinstance(df.index, pd.DatetimeIndex) or len(df) < 10:
                return _error_payload("Insufficient data for optimization.")
        else:
            df, load_err, _, _ = self._load_ohlcv_dataframe(
                db=db,
                symbol=symbol,
                timeframe=timeframe,
                start_date=start_date,
                end_date=end_date,
                custom_data_file=custom_data_file,
                user_id=user_id,
                progress_callback=progress_callback,
            )
            if load_err or df is None:
                return _error_payload(load_err or f"Insufficient Data for {symbol}.")

        custom_code = None
        strategy_class = None
        try:
            custom_code = self._resolve_custom_strategy_code(strategy_name, user_id=user_id)
        except ValueError as exc:
            return _error_payload(str(exc))

        if custom_code is None:
            strategy_class = self._load_strategy_class(strategy_name)
            if not strategy_class:
                return _error_payload(f"Strategy '{strategy_name}' not found.")

        ohlcv_rows = None
        if custom_code is not None:
            ts_seconds = (df.index.astype('int64') // 10**9).tolist()
            ohlcv_rows = [
                [int(t), float(o), float(h), float(l), float(c), float(v)]
                for t, o, h, l, c, v in zip(
                    ts_seconds, df['open'], df['high'], df['low'], df['close'], df['volume']
                )
            ]

        param_ranges = {}
        fixed_params = {}
        for k, v in (params or {}).items():
            if isinstance(v, dict) and 'start' in v and 'end' in v:
                start = _safe_float(v['start'], 0.0)
                end = _safe_float(v['end'], 0.0)
                step = _safe_float(v.get('step', 1), 1.0)
                if step <= 0:
                    return _error_payload(f"Parameter '{k}' step must be > 0.")
                if end < start:
                    return _error_payload(f"Parameter '{k}' end must be >= start.")
                vals = []
                curr = start
                guard = 0
                while curr <= end + (step / 1000.0) and guard < MAX_GRID_COMBINATIONS:
                    vals.append(curr)
                    curr += step
                    guard += 1
                is_int_range = (int(start) == start and int(step) == step)
                vals = [int(round(x)) if is_int_range else round(x, 4) for x in vals]
                if not vals:
                    return _error_payload(f"Parameter '{k}' range produced no values.")
                param_ranges[k] = vals
            else:
                fixed_params[k] = v

        if not param_ranges:
            return _error_payload("At least one parameter range (start, end, step) is required for optimization.")

        results = []
        best_profit_so_far: Optional[float] = None

        if method == "grid":
            param_names = list(param_ranges.keys())
            param_values = list(param_ranges.values())
            combinations = list(itertools.product(*param_values))
            total = len(combinations)
            if total > MAX_GRID_COMBINATIONS:
                return _error_payload(
                    f"Optimization grid has {total} combinations, exceeding maximum allowed ({MAX_GRID_COMBINATIONS})."
                )

            for i, combo in enumerate(combinations):
                if abort_callback and abort_callback():
                    break
                instance_params = dict(zip(param_names, combo))
                metrics = self._run_single_backtest(
                    df, strategy_class, initial_cash, instance_params, fixed_params,
                    commission, slippage, leverage,
                    stop_loss=stop_loss, take_profit=take_profit, trailing_stop=trailing_stop,
                    position_sizing=position_sizing, position_size_value=position_size_value, direction=direction,
                    custom_code=custom_code, strategy_name=strategy_name, ohlcv_rows=ohlcv_rows,
                )

                if metrics['total_trades'] >= min_trades:
                    metrics['params'] = instance_params
                    results.append(metrics)
                    if best_profit_so_far is None or metrics['profitPercent'] > best_profit_so_far:
                        best_profit_so_far = metrics['profitPercent']

                if progress_callback:
                    percent = int(((i + 1) / max(1, total)) * 100)
                    progress_callback(
                        percent,
                        meta={
                            "current": i + 1,
                            "total": total,
                            "best_profit": round(best_profit_so_far, 2) if best_profit_so_far is not None else 0.0,
                            "last_profit": metrics['profitPercent'],
                        },
                    )

        elif method in ("genetic", "geneticAlgorithm"):
            results = self._run_genetic_algorithm(
                df, strategy_class, initial_cash, param_ranges, fixed_params,
                pop_size=population_size, generations=generations,
                progress_callback=progress_callback, abort_callback=abort_callback,
                commission=commission, slippage=slippage, leverage=leverage,
                opt_target=opt_target, min_trades=min_trades,
                stop_loss=stop_loss, take_profit=take_profit, trailing_stop=trailing_stop,
                position_sizing=position_sizing, position_size_value=position_size_value, direction=direction,
                custom_code=custom_code, strategy_name=strategy_name, ohlcv_rows=ohlcv_rows,
            )
        else:
            return _error_payload(f"Unsupported optimization method '{method}'. Use 'grid' or 'genetic'.")

        def get_sort_key(res):
            if opt_target == 'sharpe':
                return _safe_float(res.get('sharpeRatio'), -9999.0)
            if opt_target == 'win_rate':
                return _safe_float(res.get('winRate'), 0.0)
            if opt_target == 'drawdown':
                return -abs(_safe_float(res.get('maxDrawdown'), 9999.0))
            return _safe_float(res.get('profitPercent'), -9999.0)

        results.sort(key=get_sort_key, reverse=True)
        return sanitize_json_value(results)

    def walk_forward(
        self,
        db: Session,
        symbol: str,
        timeframe: str,
        strategy_name: str,
        initial_cash: float,
        params: dict,
        start_date: str,
        end_date: str,
        train_window_days: int = 90,
        test_window_days: int = 30,
        method="grid",
        population_size=20,
        generations=5,
        commission: float = 0.001,
        slippage: float = 0.0,
        leverage: float = 1.0,
        opt_target="profit",
        min_trades=5,
        custom_data_file: str = None,
        stop_loss: float = 0.0,
        take_profit: float = 0.0,
        trailing_stop: float = 0.0,
        position_sizing: str = "percent",
        position_size_value: float = 90.0,
        direction: str = "both",
        progress_callback=None,
        user_id: int = None,
        df_data: pd.DataFrame = None,
    ):
        initial_cash = _safe_float(initial_cash, 0.0)
        if initial_cash <= 0:
            return _error_payload("initial_cash must be greater than 0.")
        train_window_days = int(train_window_days or 0)
        test_window_days = int(test_window_days or 0)
        if train_window_days < 1 or test_window_days < 1:
            return _error_payload("train_window_days and test_window_days must both be >= 1.")

        if method == "grid":
            _, range_err = count_grid_combinations(params or {})
            if range_err:
                return _error_payload(range_err)

        if df_data is not None:
            full_df = df_data.copy()
            if not isinstance(full_df.index, pd.DatetimeIndex) or full_df.empty:
                return _error_payload("Provided DataFrame for WFA is invalid.")
            full_df.sort_index(inplace=True)
        else:
            full_df, load_err, _, _ = self._load_ohlcv_dataframe(
                db=db,
                symbol=symbol,
                timeframe=timeframe,
                start_date=start_date,
                end_date=end_date,
                custom_data_file=custom_data_file,
                user_id=user_id,
                min_rows=20,
            )
            if load_err or full_df is None:
                return _error_payload(load_err or "Insufficient data for Walk-Forward Analysis.")

        full_start_date = full_df.index[0]
        full_end_date = full_df.index[-1]
        span_days = (full_end_date - full_start_date).total_seconds() / 86400.0
        if span_days < (train_window_days + 1):
            return _error_payload(
                f"Insufficient date span ({span_days:.1f} days) for train window ({train_window_days} days) + test window ({test_window_days} days)."
            )

        total_duration_sec = max(1.0, (full_end_date - full_start_date).total_seconds())
        current_start = full_start_date
        wfa_results = []
        cumulative_equity = initial_cash
        step = 0
        min_oos_bars = 5

        while True:
            if cumulative_equity <= 0:
                break

            train_end = current_start + pd.Timedelta(days=train_window_days)
            test_end = train_end + pd.Timedelta(days=test_window_days)

            if train_end >= full_end_date:
                break
            if test_end > full_end_date:
                test_end = full_end_date

            # Exclusive start on test_slice prevents boundary bar look-ahead leakage
            train_slice_df = full_df.loc[(full_df.index >= current_start) & (full_df.index <= train_end)]
            test_slice_df = full_df.loc[(full_df.index > train_end) & (full_df.index <= test_end)]

            if len(train_slice_df) < 10 or len(test_slice_df) < min_oos_bars:
                current_start += pd.Timedelta(days=test_window_days)
                continue

            if progress_callback:
                elapsed_sec = (test_end - full_start_date).total_seconds()
                percent = min(99, max(0, int((elapsed_sec / total_duration_sec) * 100)))
                progress_callback(
                    percent,
                    meta={
                        "status": f"WFA Step {step+1}: Testing {train_end.date()} -> {test_end.date()}",
                        "current_equity": round(cumulative_equity, 2),
                    },
                )

            opt_results = self.optimize(
                db=db, symbol=symbol, timeframe=timeframe, strategy_name=strategy_name,
                initial_cash=cumulative_equity,
                params=params,
                method=method,
                population_size=population_size, generations=generations,
                commission=commission, slippage=slippage, leverage=leverage,
                df_data=train_slice_df,
                opt_target=opt_target,
                min_trades=min_trades,
                stop_loss=stop_loss, take_profit=take_profit, trailing_stop=trailing_stop,
                position_sizing=position_sizing, position_size_value=position_size_value, direction=direction,
                user_id=user_id,
            )

            if not opt_results or (isinstance(opt_results, dict) and "error" in opt_results):
                best_params = {k: v['start'] if isinstance(v, dict) and 'start' in v else v for k, v in (params or {}).items()}
            else:
                best_params = opt_results[0]['params']

            test_result = self.run(
                db=db, symbol=symbol, timeframe=timeframe, strategy_name=strategy_name,
                initial_cash=cumulative_equity,
                params=best_params,
                commission=commission, slippage=slippage, leverage=leverage,
                stop_loss=stop_loss, take_profit=take_profit, trailing_stop=trailing_stop,
                position_sizing=position_sizing, position_size_value=position_size_value, direction=direction,
                df_data=test_slice_df,
                user_id=user_id,
            )

            if isinstance(test_result, dict) and test_result.get('status') == 'success':
                end_eq = max(0.0, _safe_float(test_result.get('final_value'), cumulative_equity))
                profit = end_eq - cumulative_equity
                profit_pct = (profit / cumulative_equity) * 100.0 if cumulative_equity > 0 else 0.0
                step_dd = max(-100.0, min(0.0, _safe_float((test_result.get('advanced_metrics') or {}).get('max_drawdown'), 0.0)))

                wfa_results.append({
                    "step": step + 1,
                    "test_period": f"{train_end.date()} to {test_end.date()}",
                    "start_equity": round(cumulative_equity, 2),
                    "end_equity": round(end_eq, 2),
                    "profit": round(profit, 2),
                    "profit_percent": round(profit_pct, 2),
                    "drawdown": round(step_dd, 2),
                    "best_params": best_params,
                })

                cumulative_equity = end_eq
                step += 1

            current_start += pd.Timedelta(days=test_window_days)

        total_profit = cumulative_equity - initial_cash
        total_profit_pct = (total_profit / initial_cash) * 100.0 if initial_cash > 0 else 0.0
        avg_dd = float(np.mean([r['drawdown'] for r in wfa_results])) if wfa_results else 0.0

        return sanitize_json_value({
            "status": "success",
            "strategy": strategy_name,
            "total_steps": len(wfa_results),
            "initial_cash": initial_cash,
            "final_equity": round(cumulative_equity, 2),
            "total_profit": round(total_profit, 2),
            "total_profit_percent": round(total_profit_pct, 2),
            "average_drawdown": round(avg_dd, 2),
            "steps_detail": wfa_results,
        })

    def _run_genetic_algorithm(
        self,
        df,
        strategy_class,
        initial_cash,
        param_ranges,
        fixed_params,
        pop_size=50,
        generations=10,
        progress_callback=None,
        abort_callback=None,
        commission=0.001,
        slippage=0.0,
        leverage=1.0,
        opt_target="profit",
        min_trades=5,
        stop_loss=0.0,
        take_profit=0.0,
        trailing_stop=0.0,
        position_sizing="percent",
        position_size_value=90.0,
        direction="both",
        custom_code: Optional[str] = None,
        strategy_name: str = "CustomStrategy",
        ohlcv_rows: Optional[List[List[float]]] = None,
    ):
        param_keys = list(param_ranges.keys())
        if not param_keys:
            return []

        pop_size = max(4, min(int(pop_size or 20), 200))
        generations = max(1, min(int(generations or 5), 50))

        population = [{k: random.choice(v) for k, v in param_ranges.items()} for _ in range(pop_size)]

        best_results = []
        history_cache = {}
        total_steps = generations * pop_size
        best_profit_so_far: Optional[float] = None

        for gen in range(generations):
            if abort_callback and abort_callback():
                break

            evaluated_pop = []
            for i, individual in enumerate(population):
                if abort_callback and abort_callback():
                    break
                param_signature = json.dumps(individual, sort_keys=True)

                if param_signature in history_cache:
                    metrics = dict(history_cache[param_signature])
                else:
                    metrics = self._run_single_backtest(
                        df, strategy_class, initial_cash, individual, fixed_params,
                        commission, slippage, leverage,
                        stop_loss=stop_loss, take_profit=take_profit, trailing_stop=trailing_stop,
                        position_sizing=position_sizing, position_size_value=position_size_value, direction=direction,
                        custom_code=custom_code, strategy_name=strategy_name, ohlcv_rows=ohlcv_rows,
                    )
                    metrics['params'] = individual
                    history_cache[param_signature] = dict(metrics)

                if metrics['total_trades'] < min_trades:
                    metrics['fitness_score'] = -9999.0
                else:
                    if opt_target == 'sharpe':
                        metrics['fitness_score'] = _safe_float(metrics.get('sharpeRatio'), -9999.0)
                    elif opt_target == 'drawdown':
                        metrics['fitness_score'] = -abs(_safe_float(metrics.get('maxDrawdown'), 9999.0))
                    elif opt_target == 'win_rate':
                        metrics['fitness_score'] = _safe_float(metrics.get('winRate'), 0.0)
                    else:
                        metrics['fitness_score'] = _safe_float(metrics.get('profitPercent'), -9999.0)

                evaluated_pop.append(metrics)

                if best_profit_so_far is None or metrics['profitPercent'] > best_profit_so_far:
                    best_profit_so_far = metrics['profitPercent']

                current_step = (gen * pop_size) + (i + 1)
                if progress_callback:
                    percent = int((current_step / max(1, total_steps)) * 100)
                    progress_callback(
                        percent,
                        meta={
                            "current": current_step,
                            "total": total_steps,
                            "generation": gen + 1,
                            "best_profit": round(best_profit_so_far, 2) if best_profit_so_far is not None else 0.0,
                        },
                    )

            if not evaluated_pop:
                break

            evaluated_pop.sort(key=lambda x: _safe_float(x.get('fitness_score'), -9999.0), reverse=True)
            best_results.extend(evaluated_pop[:5])

            elite_count = max(1, int(pop_size * 0.2))
            parent_pool = evaluated_pop[:max(2, int(pop_size / 2))]
            next_generation = [item['params'] for item in evaluated_pop[:elite_count]]

            while len(next_generation) < pop_size:
                parent1 = random.choice(parent_pool)['params']
                parent2 = random.choice(parent_pool)['params']
                child = parent1.copy()
                for k in param_keys:
                    if random.random() > 0.5:
                        child[k] = parent2[k]
                if random.random() < 0.2:
                    mutate_key = random.choice(param_keys)
                    child[mutate_key] = random.choice(param_ranges[mutate_key])
                next_generation.append(child)

            population = next_generation

        unique_results = {json.dumps(r['params'], sort_keys=True): r for r in best_results}
        return list(unique_results.values())

    def _run_single_backtest(
        self,
        df,
        strategy_class,
        initial_cash,
        variable_params,
        fixed_params,
        commission=0.001,
        slippage=0.0,
        leverage=1.0,
        stop_loss=0.0,
        take_profit=0.0,
        trailing_stop=0.0,
        position_sizing="percent",
        position_size_value=90.0,
        direction="both",
        custom_code: Optional[str] = None,
        strategy_name: str = "CustomStrategy",
        ohlcv_rows: Optional[List[List[float]]] = None,
    ):
        full_params = {**(fixed_params or {}), **(variable_params or {})}
        clean_params = {}
        for k, v in full_params.items():
            if isinstance(v, bool):
                clean_params[k] = v
                continue
            try:
                f_val = float(v)
                clean_params[k] = int(f_val) if f_val.is_integer() and not isinstance(v, float) else f_val
            except Exception:
                clean_params[k] = v

        stop_loss = max(0.0, _safe_float(stop_loss, 0.0))
        take_profit = max(0.0, _safe_float(take_profit, 0.0))
        trailing_stop = max(0.0, _safe_float(trailing_stop, 0.0))
        if stop_loss > 0:
            clean_params['stop_loss'] = stop_loss
        if take_profit > 0:
            clean_params['take_profit'] = take_profit
        if trailing_stop > 0:
            clean_params['trailing_stop'] = trailing_stop

        leverage = max(1.0, _safe_float(leverage, 1.0))

        # Route custom user Python strategies through isolated sandbox (fast_mode)
        if custom_code is not None:
            rows = ohlcv_rows
            if rows is None:
                ts_seconds = (df.index.astype('int64') // 10**9).tolist()
                rows = [
                    [int(t), float(o), float(h), float(l), float(c), float(v)]
                    for t, o, h, l, c, v in zip(
                        ts_seconds, df['open'], df['high'], df['low'], df['close'], df['volume']
                    )
                ]
            sb_res = sandbox_client.execute({
                "strategy_code": custom_code,
                "strategy_name": strategy_name,
                "ohlcv": rows,
                "params": clean_params,
                "initial_cash": initial_cash,
                "commission": max(0.0, _safe_float(commission, 0.001)),
                "slippage": max(0.0, _safe_float(slippage, 0.0)),
                "leverage": leverage,
                "stop_loss": stop_loss,
                "take_profit": take_profit,
                "trailing_stop": trailing_stop,
                "position_sizing": position_sizing,
                "position_size_value": position_size_value,
                "direction": direction,
                "timeout_seconds": 30,
                "fast_mode": True,
            })
            if not isinstance(sb_res, dict) or sb_res.get("status") != "success":
                return {
                    "profitPercent": 0.0,
                    "maxDrawdown": 0.0,
                    "sharpeRatio": 0.0,
                    "total_trades": 0,
                    "winRate": 0.0,
                    "final_value": initial_cash,
                    "initial_cash": initial_cash,
                    "total_candles": len(df) if df is not None else 0,
                    "sandboxed": True,
                }
            return sanitize_json_value({
                "profitPercent": round(_safe_float(sb_res.get("profit_percent"), 0.0), 2),
                "maxDrawdown": round(_safe_float(sb_res.get("max_drawdown_bt"), 0.0), 2),
                "sharpeRatio": round(_safe_float(sb_res.get("sharpe_bt"), 0.0), 2),
                "total_trades": int(sb_res.get("total_trades", 0) or 0),
                "winRate": round(_safe_float(sb_res.get("win_rate"), 0.0), 2),
                "final_value": round(_safe_float(sb_res.get("final_value"), initial_cash), 2),
                "initial_cash": initial_cash,
                "total_candles": len(df),
                "sandboxed": True,
            })
        cerebro = bt.Cerebro(stdstats=False)
        data_feed = bt.feeds.PandasData(dataname=df[['open', 'high', 'low', 'close', 'volume']])
        cerebro.adddata(data_feed)

        valid_params = self._smart_filter_params(strategy_class, clean_params)
        if 'stop_loss' in clean_params:
            valid_params['stop_loss'] = clean_params['stop_loss']
        if 'take_profit' in clean_params:
            valid_params['take_profit'] = clean_params['take_profit']
        if 'trailing_stop' in clean_params:
            valid_params['trailing_stop'] = clean_params['trailing_stop']

        run_strategy_class = self._wrap_direction_strategy(strategy_class, direction)
        cerebro.addstrategy(run_strategy_class, **valid_params)

        cerebro.broker.setcash(initial_cash)
        # Keep stocklike=True so leveraged margin scales proportionally (price * size / leverage)
        # across all asset price scales including sub-$1 tokens.
        cerebro.broker.setcommission(
            commission=max(0.0, _safe_float(commission, 0.001)),
            commtype=bt.CommInfoBase.COMM_PERC,
            leverage=leverage,
            stocklike=True,
        )
        if slippage > 0:
            cerebro.broker.set_slippage_perc(perc=slippage)

        cerebro.addsizer(
            FractionalPercentSizer,
            percents=position_size_value if position_sizing == 'percent' else 90,
            mode=position_sizing,
            value=position_size_value,
            stop_loss=stop_loss,
            leverage=leverage,
        )
        cerebro.addanalyzer(bt.analyzers.TradeAnalyzer, _name="trades")
        cerebro.addanalyzer(bt.analyzers.DrawDown, _name="drawdown")
        cerebro.addanalyzer(bt.analyzers.SharpeRatio, _name="sharpe", riskfreerate=0.0)

        try:
            results = cerebro.run()
            strat = results[0]
            end_value = max(0.0, _safe_float(cerebro.broker.getvalue(), initial_cash))
            profit_percent = ((end_value - initial_cash) / initial_cash) * 100.0 if initial_cash > 0 else 0.0

            dd = strat.analyzers.drawdown.get_analysis()
            max_drawdown = min(100.0, max(0.0, _safe_float(dd.get('max', {}).get('drawdown', 0.0), 0.0)))

            sharpe = strat.analyzers.sharpe.get_analysis()
            sharpe_ratio = _safe_float(sharpe.get('sharperatio', 0.0), 0.0)

            trade_analysis = strat.analyzers.trades.get_analysis()
            total_closed = int(trade_analysis.get('total', {}).get('closed', 0) or 0)
            won_trades = int(trade_analysis.get('won', {}).get('total', 0) or 0)
            win_rate = (won_trades / total_closed * 100.0) if total_closed > 0 else 0.0

            return sanitize_json_value({
                "profitPercent": round(profit_percent, 2),
                "maxDrawdown": round(max_drawdown, 2),
                "sharpeRatio": round(sharpe_ratio, 2),
                "total_trades": total_closed,
                "winRate": round(win_rate, 2),
                "final_value": round(end_value, 2),
                "initial_cash": initial_cash,
                "total_candles": len(df),
            })
        except Exception:
            return {
                "profitPercent": 0.0,
                "maxDrawdown": 0.0,
                "sharpeRatio": 0.0,
                "total_trades": 0,
                "winRate": 0.0,
                "final_value": initial_cash,
                "initial_cash": initial_cash,
                "total_candles": len(df) if df is not None else 0,
            }

    def _resolve_custom_strategy_code(self, strategy_name: str, user_id: Optional[int] = None) -> Optional[str]:
        """
        Locate and AST-validate a user-scoped custom Python strategy under
        `app/strategies/custom/user_<id>/<stem>.py`. Supports both plain `<stem>`
        and scoped `user_<id>/<stem>` keys. Strictly blocks cross-tenant access.
        Returns source code string if a user custom file exists, or None if built-in.
        """
        raw_name = str(strategy_name or "").strip()
        if not raw_name:
            return None

        lookup_stem = raw_name
        if "/" in raw_name:
            prefix, rest = raw_name.split("/", 1)
            if prefix.startswith("user_") and "/" not in rest:
                if not user_id or prefix != f"user_{int(user_id)}":
                    raise ValueError("Not authorized to execute another user's custom strategy.")
                lookup_stem = rest
            else:
                return None

        if not user_id:
            return None

        current_file_dir = os.path.dirname(os.path.abspath(__file__))
        custom_strategies_dir = os.path.normpath(os.path.join(current_file_dir, '..', 'strategies', 'custom'))

        try:
            safe_stem = sanitize_identifier(lookup_stem.removesuffix(".py"))
            user_file_path = resolve_user_file_path(
                custom_strategies_dir,
                int(user_id),
                f"{safe_stem}.py",
                fallback_shared=False,
                allowed_extensions=(".py",),
            )
        except ValueError:
            return None

        if not os.path.isfile(user_file_path):
            return None

        with open(user_file_path, "r", encoding="utf-8", errors="ignore") as f:
            source = f.read()

        validation = validate_strategy_ast(source)
        if not validation.valid:
            raise ValueError(
                f"Strategy '{strategy_name}' failed security validation: {'; '.join(validation.errors)}"
            )
        return source

    def _run_sandboxed_backtest(
        self,
        df: pd.DataFrame,
        symbol: str,
        timeframe: str,
        strategy_name: str,
        strategy_code: str,
        initial_cash: float,
        params: dict,
        commission: float,
        slippage: float,
        leverage: float,
        secondary_timeframe: Optional[str],
        stop_loss: float,
        take_profit: float,
        trailing_stop: float,
        position_sizing: str,
        position_size_value: float,
        direction: str,
        progress_callback=None,
        stage_callback=None,
    ) -> Dict[str, Any]:
        """Execute a custom user Python strategy strictly inside the isolated sandbox microservice."""
        if stage_callback:
            try:
                stage_callback("sandbox_executing", 25)
            except Exception:
                pass
        if progress_callback:
            try:
                progress_callback(15)
            except Exception:
                pass

        ts_seconds = (df.index.astype('int64') // 10**9).tolist()
        chart_candles = [
            [int(t), float(o), float(h), float(l), float(c), float(v)]
            for t, o, h, l, c, v in zip(
                ts_seconds, df['open'], df['high'], df['low'], df['close'], df['volume']
            )
        ]

        sb_res = sandbox_client.execute({
            "strategy_code": strategy_code,
            "strategy_name": strategy_name,
            "ohlcv": chart_candles,
            "secondary_timeframe": secondary_timeframe,
            "params": params,
            "initial_cash": initial_cash,
            "commission": commission,
            "slippage": slippage,
            "leverage": leverage,
            "stop_loss": stop_loss,
            "take_profit": take_profit,
            "trailing_stop": trailing_stop,
            "position_sizing": position_sizing,
            "position_size_value": position_size_value,
            "direction": direction,
            "timeout_seconds": 45,
            "fast_mode": False,
        })

        if not isinstance(sb_res, dict) or sb_res.get("status") != "success":
            err_msg = (
                sb_res.get("error") or sb_res.get("message") or "Sandboxed strategy execution failed."
                if isinstance(sb_res, dict)
                else "Sandboxed strategy execution failed."
            )
            return _error_payload(str(err_msg))

        if stage_callback:
            try:
                stage_callback("analyzing", 85)
            except Exception:
                pass
        if progress_callback:
            try:
                progress_callback(85)
            except Exception:
                pass

        detailed_trade_analysis = sb_res.get("trade_analysis") or {}
        raw_daily = sb_res.get("daily_returns") or {}
        returns_series = pd.Series(dtype=float)
        daily_returns_json = None
        if isinstance(raw_daily, dict) and raw_daily:
            try:
                idx = pd.to_datetime(list(raw_daily.keys()), utc=True).tz_localize(None)
                vals = [_safe_float(v, 0.0) for v in raw_daily.values()]
                returns_series = pd.Series(vals, index=idx).sort_index()
                daily_returns_json = returns_series.to_json(date_format='iso')
            except Exception:
                returns_series = pd.Series(dtype=float)

        qs_metrics = self._calculate_metrics_from_returns(returns_series, trade_analysis=detailed_trade_analysis)
        monte_carlo_results = self.perform_monte_carlo_from_pnls(sb_res.get("trade_pnls") or [], initial_cash)
        equity_curve = sb_res.get("equity_curve") or [{"time": int(df.index[0].timestamp()), "value": round(initial_cash, 2)}]
        profit_percent = round(_safe_float(sb_res.get("profit_percent"), 0.0), 2)
        benchmark_equity_curve, benchmark_return_pct, alpha_pct = self._compute_benchmark_metrics(
            df, initial_cash, profit_percent, equity_curve
        )

        if progress_callback:
            try:
                progress_callback(100)
            except Exception:
                pass

        payload = {
            "status": "success",
            "sandboxed": True,
            "symbol": symbol,
            "timeframe": timeframe,
            "strategy": strategy_name,
            "initial_cash": initial_cash,
            "leverage": leverage,
            "final_value": round(_safe_float(sb_res.get("final_value"), initial_cash), 2),
            "profit_percent": profit_percent,
            "benchmark_return_pct": benchmark_return_pct,
            "alpha_pct": alpha_pct,
            "total_candles": len(df),
            "total_trades": int(detailed_trade_analysis.get("total_closed", sb_res.get("total_trades", 0)) or 0),
            "advanced_metrics": qs_metrics["metrics"],
            "heatmap_data": qs_metrics["heatmap"],
            "underwater_data": qs_metrics["underwater"],
            "histogram_data": qs_metrics["histogram"],
            "report_file": None,
            "trades_log": sb_res.get("trades_log") or [],
            "closed_trades": sb_res.get("closed_trades") or [],
            "analytics_breakdown": sb_res.get("analytics_breakdown") or {},
            "candle_data": chart_candles,
            "trade_analysis": detailed_trade_analysis,
            "equity_curve": equity_curve,
            "benchmark_equity_curve": benchmark_equity_curve,
            "benchmark_curve": benchmark_equity_curve,
            "daily_returns": daily_returns_json,
            "monte_carlo": monte_carlo_results,
        }
        return sanitize_json_value(payload)

    def _load_strategy_class(self, strategy_name: str, user_id: int = None):
        """
        Load ONLY trusted built-in strategies from STRATEGY_MAP.
        User custom Python strategies are NEVER executed in-process via exec_module();
        they are resolved via `_resolve_custom_strategy_code()` and executed inside
        the isolated `cosmo_strategy_sandbox` microservice.
        """
        canonical_name = _LEGACY_STRATEGY_ALIASES.get(strategy_name, strategy_name)
        return STRATEGY_MAP.get(canonical_name)

    def _smart_filter_params(self, strategy_class, params):
        valid_params = {}
        if hasattr(strategy_class, 'params'):
            if hasattr(strategy_class.params, '_getkeys'):
                allowed_keys = strategy_class.params._getkeys()
            elif isinstance(strategy_class.params, dict):
                allowed_keys = strategy_class.params.keys()
            else:
                allowed_keys = dict(strategy_class.params).keys()

            key_map = {k.lower().replace('_', ''): k for k in allowed_keys}
            for k, v in (params or {}).items():
                if k in allowed_keys:
                    valid_params[k] = v
                else:
                    clean_k = k.lower().replace('_', '')
                    if clean_k in key_map:
                        valid_params[key_map[clean_k]] = v
        return valid_params

    def _calculate_metrics(self, first_strat, start_value, end_value, trade_analysis: Optional[dict] = None):
        returns = pd.Series(dtype=float)
        try:
            portfolio_stats = first_strat.analyzers.getbyname('pyfolio')
            returns, _, _, _ = portfolio_stats.get_pf_items()
            if returns is not None and not returns.empty:
                returns.index = returns.index.tz_localize(None)
        except Exception as e:
            print(f"⚠️ Metrics Extraction Error: {e}")
        return self._calculate_metrics_from_returns(returns, trade_analysis=trade_analysis)

    def _calculate_metrics_from_returns(self, returns: pd.Series, trade_analysis: Optional[dict] = None):
        qs_metrics = {
            "sharpe": 0.0, "sortino": 0.0, "max_drawdown": 0.0, "win_rate": 0.0,
            "profit_factor": 0.0, "cagr": 0.0, "volatility": 0.0, "calmar": 0.0,
            "recovery_factor": 0.0, "expected_return": 0.0,
        }
        heatmap_data = []
        underwater_data = []
        histogram_data = []

        try:
            if returns is not None and not returns.empty:
                returns = returns.replace([np.inf, -np.inf], np.nan).dropna()

            if returns is not None and not returns.empty:
                enough_days = len(returns) >= 5
                sharpe_val = _safe_float(qs.stats.sharpe(returns), 0.0) if enough_days else 0.0
                sortino_val = _safe_float(qs.stats.sortino(returns), 0.0) if enough_days else 0.0
                max_dd_val = max(-100.0, min(0.0, _safe_float(qs.stats.max_drawdown(returns), 0.0) * 100.0))
                daily_wr = _safe_float(qs.stats.win_rate(returns), 0.0) * 100.0
                pf_val = _safe_float(qs.stats.profit_factor(returns), 0.0)
                cagr_val = _safe_float(qs.stats.cagr(returns), 0.0) * 100.0 if len(returns) >= 14 else 0.0
                vol_val = _safe_float(qs.stats.volatility(returns), 0.0) * 100.0 if enough_days else 0.0
                calmar_val = _safe_float(qs.stats.calmar(returns), 0.0) if len(returns) >= 14 else 0.0
                rec_val = _safe_float(qs.stats.recovery_factor(returns), 0.0) if enough_days else 0.0
                exp_val = _safe_float(qs.stats.expected_return(returns), 0.0) * 100.0

                qs_metrics = {
                    "sharpe": sharpe_val,
                    "sortino": sortino_val,
                    "max_drawdown": max_dd_val,
                    "win_rate": daily_wr,
                    "profit_factor": pf_val,
                    "cagr": cagr_val,
                    "volatility": vol_val,
                    "calmar": calmar_val,
                    "recovery_factor": rec_val,
                    "expected_return": exp_val,
                }

                try:
                    monthly_ret_series = returns.resample('ME').apply(lambda x: (1 + x).prod() - 1)
                except ValueError:
                    monthly_ret_series = returns.resample('M').apply(lambda x: (1 + x).prod() - 1)
                for timestamp, value in monthly_ret_series.items():
                    val = _safe_float(value * 100.0, None)
                    if val is not None:
                        heatmap_data.append({"year": int(timestamp.year), "month": int(timestamp.month), "value": round(val, 2)})

                drawdown_series = qs.stats.to_drawdown_series(returns)
                for t, v in drawdown_series.items():
                    val = _safe_float(v * 100.0, None)
                    if val is not None:
                        underwater_data.append({"time": int(t.timestamp()), "value": round(max(-100.0, min(0.0, val)), 2)})

                hist_values, bin_edges = np.histogram(returns * 100.0, bins=20)
                for i in range(len(hist_values)):
                    if hist_values[i] > 0:
                        histogram_data.append({
                            "range": f"{round(float(bin_edges[i]), 1)}% to {round(float(bin_edges[i+1]), 1)}%",
                            "frequency": int(hist_values[i]),
                        })
        except Exception as e:
            print(f"⚠️ Metrics Calculation Error: {e}")

        # Prefer trade-level win_rate when closed trades exist so KPI cards stay consistent
        if trade_analysis and int(trade_analysis.get("total_closed", 0) or 0) > 0:
            qs_metrics["win_rate"] = _safe_float(trade_analysis.get("win_rate"), qs_metrics["win_rate"])

        sanitized_metrics = {k: round(_safe_float(v, 0.0), 2) for k, v in qs_metrics.items()}
        return sanitize_json_value({
            "metrics": sanitized_metrics,
            "heatmap": heatmap_data,
            "underwater": underwater_data,
            "histogram": histogram_data,
        })

import os
import re
import glob
import math
import pandas as pd
import numpy as np
from typing import List, Dict, Any, Optional

from app.core.storage_isolation import ensure_within_directory

_MAX_CORRELATION_FEATURES = 60
_PRICE_TARGET_CANDIDATES = ("close", "microprice", "bid_price_1", "price", "trade_price")
_OHLCV_DATASET_TYPES = {"ohlcv", "standard_ohlcv"}

_OHLCV_INDICATOR_PATTERN = re.compile(
    r"^(rsi|macd|bb|bbands|atr|ema|sma|adx|obv|stoch|cci|roc|willr|mfi|cmf|vwap|supertrend|psar|parabolic|keltner|donchian|adosc|volume_ratio|return_|volatility_|open|high|low|close|volume)\b",
    re.IGNORECASE,
)


def _safe_glob_parquet(target_dir: str, pattern: str) -> List[str]:
    """Glob parquet files strictly confined inside target_dir (excluding temp chunks)."""
    if not target_dir or not os.path.isdir(target_dir):
        return []
    matched: List[str] = []
    for candidate in glob.glob(os.path.join(target_dir, pattern)):
        base = os.path.basename(candidate)
        if "_temp_chunk_" in base:
            continue
        try:
            safe_path = ensure_within_directory(target_dir, candidate)
            if os.path.isfile(safe_path):
                matched.append(safe_path)
        except ValueError:
            continue
    return matched


def _generate_mock_ohlcv_bars(rows: int = 500) -> pd.DataFrame:
    """Generate deterministic realistic synthetic OHLCV candles when live exchange/DB are offline."""
    rng = np.random.default_rng(42)
    rets = rng.normal(0.0002, 0.008, size=rows)
    close = 50000.0 * np.exp(np.cumsum(rets))
    open_p = np.roll(close, 1)
    open_p[0] = close[0]
    spread = np.abs(rng.normal(0.002, 0.0015, size=rows)) * close
    high = np.maximum(open_p, close) + spread
    low = np.maximum(1.0, np.minimum(open_p, close) - spread)
    volume = np.abs(rng.normal(120.0, 45.0, size=rows)) + 10.0
    idx = pd.date_range(end=pd.Timestamp.utcnow().tz_localize(None), periods=rows, freq="1h")
    return pd.DataFrame(
        {"open": open_p, "high": high, "low": low, "close": close, "volume": volume},
        index=idx,
    )


def _fetch_ohlcv_bars(
    symbol: Optional[str] = "BTC/USDT",
    timeframe: Optional[str] = "1h",
    exchange: Optional[str] = "binance",
    limit: int = 500,
) -> pd.DataFrame:
    """Fetch recent OHLCV bars via CCXT -> MarketData DB -> synthetic OHLCV fallback."""
    sym = (symbol or "BTC/USDT").strip()
    tf = (timeframe or "1h").strip()
    ex_id = (exchange or "binance").lower().strip()
    lim = max(100, min(int(limit or 500), 1000))

    # 1) Try CCXT live OHLCV
    try:
        import ccxt
        valid_exchanges = set(getattr(ccxt, "exchanges", []) or [])
        ex_cls = getattr(ccxt, ex_id, None) if ex_id in valid_exchanges else getattr(ccxt, "binance", None)
        if callable(ex_cls):
            client = ex_cls({"enableRateLimit": True, "timeout": 5000})
            try:
                bars = client.fetch_ohlcv(sym, timeframe=tf, limit=lim)
                if bars and len(bars) >= 50:
                    df = pd.DataFrame(bars, columns=["timestamp", "open", "high", "low", "close", "volume"])
                    df["timestamp"] = pd.to_datetime(df["timestamp"], unit="ms", utc=True).dt.tz_localize(None)
                    df.set_index("timestamp", inplace=True)
                    return df
            finally:
                close_fn = getattr(client, "close", None)
                if callable(close_fn):
                    try:
                        close_fn()
                    except Exception:
                        pass
    except Exception:
        pass

    # 2) Try local Postgres MarketData table
    try:
        from app.db.session import SessionLocal
        from app.models import MarketData

        db = SessionLocal()
        try:
            rows_db = (
                db.query(MarketData)
                .filter(MarketData.symbol == sym, MarketData.timeframe == tf)
                .order_by(MarketData.timestamp.desc())
                .limit(lim)
                .all()
            )
            if rows_db and len(rows_db) >= 50:
                rows_db.reverse()
                df = pd.DataFrame(
                    [
                        {
                            "timestamp": r.timestamp,
                            "open": float(r.open),
                            "high": float(r.high),
                            "low": float(r.low),
                            "close": float(r.close),
                            "volume": float(r.volume),
                        }
                        for r in rows_db
                    ]
                )
                df["timestamp"] = pd.to_datetime(df["timestamp"])
                df.set_index("timestamp", inplace=True)
                return df
        finally:
            db.close()
    except Exception:
        pass

    # 3) Clean synthetic OHLCV fallback
    return _generate_mock_ohlcv_bars(rows=lim)


def _compute_ohlcv_indicator_dataframe(bars_df: pd.DataFrame) -> pd.DataFrame:
    """Compute a rich, deterministic set of standard OHLCV technical indicators (pure pandas/numpy)."""
    col_map = {str(c).lower(): c for c in bars_df.columns}
    o = pd.to_numeric(bars_df[col_map["open"]], errors="coerce").ffill().bfill()
    h = pd.to_numeric(bars_df[col_map["high"]], errors="coerce").ffill().bfill()
    l = pd.to_numeric(bars_df[col_map["low"]], errors="coerce").ffill().bfill()
    c = pd.to_numeric(bars_df[col_map["close"]], errors="coerce").ffill().bfill()
    v = pd.to_numeric(bars_df[col_map["volume"]], errors="coerce").ffill().bfill().clip(lower=0.0)

    out = pd.DataFrame(index=bars_df.index)
    out["Close"] = c
    out["Open"] = o
    out["High"] = h
    out["Low"] = l
    out["Volume"] = v

    # Returns & Volatility
    ret_1 = c.pct_change()
    out["Return_1"] = ret_1
    out["Return_5"] = c.pct_change(5)
    out["Volatility_20"] = ret_1.rolling(20, min_periods=2).std()

    # Moving Averages
    ema_12 = c.ewm(span=12, adjust=False).mean()
    ema_20 = c.ewm(span=20, adjust=False).mean()
    ema_26 = c.ewm(span=26, adjust=False).mean()
    ema_50 = c.ewm(span=50, adjust=False).mean()
    sma_20 = c.rolling(20, min_periods=1).mean()
    sma_50 = c.rolling(50, min_periods=1).mean()
    out["EMA_20"] = ema_20
    out["EMA_50"] = ema_50
    out["SMA_20"] = sma_20
    out["SMA_50"] = sma_50

    # RSI (14)
    delta = c.diff()
    gain = delta.clip(lower=0.0).ewm(alpha=1.0 / 14.0, adjust=False).mean()
    loss = (-delta.clip(upper=0.0)).ewm(alpha=1.0 / 14.0, adjust=False).mean()
    rs = gain / loss.replace(0.0, np.nan)
    out["RSI"] = 100.0 - (100.0 / (1.0 + rs))

    # MACD (12, 26, 9)
    macd_line = ema_12 - ema_26
    macd_signal = macd_line.ewm(span=9, adjust=False).mean()
    out["MACD"] = macd_line
    out["MACD_Signal"] = macd_signal
    out["MACD_Hist"] = macd_line - macd_signal

    # Bollinger Bands (20, 2)
    bb_std = c.rolling(20, min_periods=2).std()
    out["BB_Upper"] = sma_20 + 2.0 * bb_std
    out["BB_Lower"] = sma_20 - 2.0 * bb_std
    out["BB_Width"] = (out["BB_Upper"] - out["BB_Lower"]) / sma_20.replace(0.0, np.nan)

    # ATR (14)
    prev_c = c.shift(1)
    tr = pd.concat([(h - l), (h - prev_c).abs(), (l - prev_c).abs()], axis=1).max(axis=1)
    atr_14 = tr.ewm(alpha=1.0 / 14.0, adjust=False).mean()
    out["ATR"] = atr_14

    # ADX (14)
    up_move = h.diff()
    down_move = -l.diff()
    plus_dm = up_move.where((up_move > down_move) & (up_move > 0), 0.0)
    minus_dm = down_move.where((down_move > up_move) & (down_move > 0), 0.0)
    plus_di = 100.0 * plus_dm.ewm(alpha=1.0 / 14.0, adjust=False).mean() / atr_14.replace(0.0, np.nan)
    minus_di = 100.0 * minus_dm.ewm(alpha=1.0 / 14.0, adjust=False).mean() / atr_14.replace(0.0, np.nan)
    dx = 100.0 * (plus_di - minus_di).abs() / (plus_di + minus_di).replace(0.0, np.nan)
    out["ADX"] = dx.ewm(alpha=1.0 / 14.0, adjust=False).mean()

    # Stochastic %K (14)
    low_14 = l.rolling(14, min_periods=1).min()
    high_14 = h.rolling(14, min_periods=1).max()
    out["Stoch_K"] = 100.0 * (c - low_14) / (high_14 - low_14).replace(0.0, np.nan)

    # Williams %R (14)
    out["WillR"] = -100.0 * (high_14 - c) / (high_14 - low_14).replace(0.0, np.nan)

    # CCI (20)
    tp = (h + l + c) / 3.0
    tp_sma = tp.rolling(20, min_periods=1).mean()
    mad = (tp - tp_sma).abs().rolling(20, min_periods=1).mean()
    out["CCI"] = (tp - tp_sma) / (0.015 * mad.replace(0.0, np.nan))

    # ROC (10)
    out["ROC"] = c.pct_change(10) * 100.0

    # OBV & Volume Ratio & CMF & MFI & VWAP
    direction = np.sign(c.diff().fillna(0.0))
    out["OBV"] = (direction * v).cumsum()
    vol_ma = v.rolling(20, min_periods=1).mean()
    out["Volume_Ratio"] = v / vol_ma.replace(0.0, np.nan)

    mfm = ((c - l) - (h - c)) / (h - l).replace(0.0, np.nan)
    mfv = mfm.fillna(0.0) * v
    out["CMF"] = mfv.rolling(20, min_periods=1).sum() / v.rolling(20, min_periods=1).sum().replace(0.0, np.nan)

    raw_mf = tp * v
    pos_mf = raw_mf.where(tp > tp.shift(1), 0.0).rolling(14, min_periods=1).sum()
    neg_mf = raw_mf.where(tp < tp.shift(1), 0.0).rolling(14, min_periods=1).sum()
    mfr = pos_mf / neg_mf.replace(0.0, np.nan)
    out["MFI"] = 100.0 - (100.0 / (1.0 + mfr))

    cum_vol = v.cumsum().replace(0.0, np.nan)
    out["VWAP"] = (tp * v).cumsum() / cum_vol

    # Keltner & Donchian widths
    out["Keltner_Width"] = (4.0 * atr_14) / ema_20.replace(0.0, np.nan)
    out["Donchian_Width"] = (h.rolling(20, min_periods=1).max() - l.rolling(20, min_periods=1).min()) / sma_20.replace(0.0, np.nan)
    out["ADOSC"] = mfv.ewm(span=3, adjust=False).mean() - mfv.ewm(span=10, adjust=False).mean()

    out = out.replace([np.inf, -np.inf], np.nan).ffill().bfill().fillna(0.0)
    return out


def _resolve_ohlcv_feature_series(ind_df: pd.DataFrame, feature_name: str) -> Optional[pd.Series]:
    """Map UI indicator/feature labels (e.g. 'RSI', 'EMA', 'EMA_20', 'BBANDS', 'Stoch', 'ATR Multi') to computed OHLCV series."""
    if feature_name in ind_df.columns:
        return ind_df[feature_name]

    lower_map = {str(col).lower(): col for col in ind_df.columns}
    norm = re.sub(r"\s+", "_", str(feature_name or "").strip()).lower()
    if norm in lower_map:
        return ind_df[lower_map[norm]]

    # Strip common UI suffixes like "_multi"
    base = re.sub(r"_multi$", "", norm)
    alias_map = {
        "rsi": "RSI",
        "rsi_14": "RSI",
        "macd": "MACD",
        "macd_hist": "MACD_Hist",
        "macd_signal": "MACD_Signal",
        "ema": "EMA_20",
        "ema_20": "EMA_20",
        "ema_50": "EMA_50",
        "sma": "SMA_20",
        "sma_20": "SMA_20",
        "sma_50": "SMA_50",
        "bbands": "BB_Width",
        "bb": "BB_Width",
        "bb_upper": "BB_Upper",
        "bb_lower": "BB_Lower",
        "bb_width": "BB_Width",
        "atr": "ATR",
        "atr_14": "ATR",
        "adx": "ADX",
        "adx_14": "ADX",
        "stoch": "Stoch_K",
        "stoch_k": "Stoch_K",
        "willr": "WillR",
        "cci": "CCI",
        "roc": "ROC",
        "obv": "OBV",
        "cmf": "CMF",
        "mfi": "MFI",
        "vwap": "VWAP",
        "vwap_sd": "VWAP",
        "adosc": "ADOSC",
        "keltner_channel": "Keltner_Width",
        "keltner": "Keltner_Width",
        "donchian_channel": "Donchian_Width",
        "donchian": "Donchian_Width",
        "supertrend": "EMA_20",
        "parabolic_sar": "EMA_20",
        "psar": "EMA_20",
        "price": "Close",
    }
    target = alias_map.get(base) or alias_map.get(norm)
    if target and target in ind_df.columns:
        return ind_df[target]

    # Dynamic EMA_<n> / SMA_<n> / RSI_<n> / ROC_<n> support
    m_dyn = re.fullmatch(r"(ema|sma|rsi|roc)_(\d+)", base)
    if m_dyn:
        kind, period_str = m_dyn.group(1), m_dyn.group(2)
        period = max(2, min(200, int(period_str)))
        c = ind_df["Close"]
        if kind == "ema":
            return c.ewm(span=period, adjust=False).mean()
        if kind == "sma":
            return c.rolling(period, min_periods=1).mean()
        if kind == "roc":
            return (c.pct_change(period) * 100.0).fillna(0.0)
        if kind == "rsi":
            delta = c.diff()
            gain = delta.clip(lower=0.0).ewm(alpha=1.0 / period, adjust=False).mean()
            loss = (-delta.clip(upper=0.0)).ewm(alpha=1.0 / period, adjust=False).mean()
            rs = gain / loss.replace(0.0, np.nan)
            return (100.0 - (100.0 / (1.0 + rs))).ffill().bfill().fillna(50.0)

    return None


def _get_latest_dataset(rows=1000, symbol=None, timeframe=None, dataset_type=None, exchange="binance") -> pd.DataFrame:
    """
    Loads the appropriate dataset for feature analysis.
    For OHLCV mode, fetches OHLCV candles and computes standard technical indicators (NEVER falls back to L2/hybrid parquets).
    For L2/Hybrid/Trade modes, loads the newest matching parquet snapshot strictly inside data/raw.
    """
    dt_norm = str(dataset_type or "").strip().lower()
    if dt_norm in _OHLCV_DATASET_TYPES:
        bars_df = _fetch_ohlcv_bars(symbol=symbol, timeframe=timeframe, exchange=exchange, limit=min(rows, 1000))
        return _compute_ohlcv_indicator_dataframe(bars_df)

    base_dir = os.path.join(os.getcwd(), "data", "raw")
    files: List[str] = []

    # Sanitize symbol and timeframe so '/' (e.g. BTC/USDT) maps to BTC_USDT and traversal is impossible
    safe_symbol = re.sub(r"[^A-Za-z0-9]+", "_", str(symbol or "").upper()).strip("_") if symbol else ""
    safe_timeframe = re.sub(r"[^A-Za-z0-9_-]+", "", str(timeframe or "")) if timeframe else ""

    # Try to find specific files based on criteria
    if safe_symbol and dt_norm:
        target_dir = None
        if dt_norm == "historical_trades":
            target_dir = os.path.join(base_dir, "historical_trades")
        elif dt_norm == "l2_orderbook":
            target_dir = os.path.join(base_dir, "l2_snapshots")
        elif dt_norm in ("hybrid", "hybrid_deep"):
            target_dir = os.path.join(base_dir, "hybrid_snapshots")

        if target_dir and os.path.isdir(target_dir):
            if safe_timeframe:
                files.extend(_safe_glob_parquet(target_dir, f"*{safe_symbol}*{safe_timeframe}*.parquet"))
            if not files:
                files.extend(_safe_glob_parquet(target_dir, f"*{safe_symbol}*.parquet"))
            if not files and "_" in safe_symbol:
                compact_sym = safe_symbol.replace("_", "")
                files.extend(_safe_glob_parquet(target_dir, f"*{compact_sym}*.parquet"))

    # Fallback to general hybrid/l2 if specific files not found (non-OHLCV modes only)
    if not files:
        hybrid_dir = os.path.join(base_dir, "hybrid_snapshots")
        l2_dir = os.path.join(base_dir, "l2_snapshots")

        files.extend(_safe_glob_parquet(hybrid_dir, "*.parquet"))
        files.extend(_safe_glob_parquet(l2_dir, "*.parquet"))

    if not files:
        print("Warning: No parquet files found in raw data dirs. Using generated mock data.")
        return _generate_mock_dataset(rows)

    files.sort(key=os.path.getmtime, reverse=True)
    latest_file = files[0]

    try:
        df = pd.read_parquet(latest_file)
        if len(df) > rows:
            df = df.tail(rows)
        return df
    except Exception as e:
        print(f"Error reading {latest_file}: {e}")
        return _generate_mock_dataset(rows)


def _generate_mock_dataset(rows=1000) -> pd.DataFrame:
    """Generates a mock dataframe with standard trading features if no files are found."""
    np.random.seed(42)
    data = {
        'price': np.cumsum(np.random.randn(rows)) + 50000,
        'volume': np.abs(np.random.randn(rows) * 100),
        'obi': np.random.uniform(-1, 1, rows),
        'spread': np.abs(np.random.randn(rows) * 0.5),
        'microprice': np.cumsum(np.random.randn(rows)) + 50000,
        'cvd': np.cumsum(np.random.randn(rows) * 10),
        'buy_volume': np.abs(np.random.randn(rows) * 50),
        'sell_volume': np.abs(np.random.randn(rows) * 50),
        'trade_count': np.random.randint(1, 100, rows),
        'smart_money_divergence': np.random.randn(rows),
        'RSI': np.random.uniform(20, 80, rows),
        'MACD': np.random.randn(rows)
    }
    return pd.DataFrame(data)


def calculate_correlation_matrix(
    features: List[str],
    symbol: Optional[str] = "BTC/USDT",
    timeframe: Optional[str] = "1h",
    exchange: Optional[str] = "binance",
    data_source: Optional[str] = "ohlcv",
) -> Dict[str, Any]:
    """
    Calculates the Pearson correlation matrix for the requested features.
    Computes real OHLCV technical indicators when data_source is OHLCV or OHLCV indicator names are requested,
    and guarantees diagonal self-correlation == 1.0 with all values finite in [-1.0, 1.0].
    """
    # Preserve order while deduplicating & capping at _MAX_CORRELATION_FEATURES
    clean_features: List[str] = []
    seen = set()
    for raw_f in (features or []):
        f_str = str(raw_f).strip()
        if f_str and f_str not in seen:
            seen.add(f_str)
            clean_features.append(f_str)
            if len(clean_features) >= _MAX_CORRELATION_FEATURES:
                break

    if not clean_features:
        return {"features": [], "matrix": []}

    ds_norm = str(data_source or "ohlcv").strip().lower()
    has_ohlcv_indicators = any(_OHLCV_INDICATOR_PATTERN.search(f) for f in clean_features)

    # Load primary dataframe matching data_source
    use_ohlcv_primary = ds_norm in _OHLCV_DATASET_TYPES or ds_norm == ""
    ohlcv_ind_df: Optional[pd.DataFrame] = None

    if use_ohlcv_primary:
        ohlcv_ind_df = _get_latest_dataset(
            rows=500,
            symbol=symbol,
            timeframe=timeframe,
            dataset_type="ohlcv",
            exchange=exchange,
        )
        base_numeric = ohlcv_ind_df.select_dtypes(include=[np.number]).replace([np.inf, -np.inf], np.nan)
    else:
        raw_df = _get_latest_dataset(
            rows=1000,
            symbol=symbol,
            timeframe=timeframe,
            dataset_type=ds_norm,
            exchange=exchange,
        )
        base_numeric = raw_df.select_dtypes(include=[np.number]).replace([np.inf, -np.inf], np.nan)
        if has_ohlcv_indicators:
            bars_df = _fetch_ohlcv_bars(symbol=symbol, timeframe=timeframe, exchange=exchange, limit=min(500, max(100, len(base_numeric))))
            ohlcv_ind_df = _compute_ohlcv_indicator_dataframe(bars_df)

    # Build aligned feature DataFrame
    target_len = len(base_numeric) if len(base_numeric) > 0 else (len(ohlcv_ind_df) if ohlcv_ind_df is not None else 0)
    assembled = pd.DataFrame(index=range(target_len))
    lower_base_map = {str(c).lower(): c for c in base_numeric.columns}

    for f in clean_features:
        series_vals = None
        if f in base_numeric.columns:
            series_vals = base_numeric[f].values
        elif f.lower() in lower_base_map:
            series_vals = base_numeric[lower_base_map[f.lower()]].values
        elif ohlcv_ind_df is not None:
            resolved = _resolve_ohlcv_feature_series(ohlcv_ind_df, f)
            if resolved is not None:
                arr = resolved.values
                if len(arr) >= target_len and target_len > 0:
                    series_vals = arr[-target_len:]
                elif len(arr) > 0 and target_len > 0:
                    padded = np.full(target_len, np.nan, dtype=float)
                    padded[-len(arr):] = arr
                    series_vals = padded
                else:
                    series_vals = arr

        if series_vals is not None and len(series_vals) == target_len:
            assembled[f] = pd.to_numeric(series_vals, errors="coerce")
        else:
            assembled[f] = np.nan

    corr_df = assembled.corr(method="pearson").replace([np.inf, -np.inf], np.nan).fillna(0.0)
    raw_matrix = corr_df.values.tolist()

    n = len(clean_features)
    matrix_list: List[List[float]] = []
    for i in range(n):
        row_out: List[float] = []
        for j in range(n):
            if i == j:
                row_out.append(1.0)
            else:
                v = float(raw_matrix[i][j])
                if not math.isfinite(v):
                    v = 0.0
                v = max(-1.0, min(1.0, v))
                row_out.append(round(v, 4))
        matrix_list.append(row_out)

    return {
        "features": clean_features,
        "matrix": matrix_list,
    }


def _sanitize_formula_output(result: Any) -> Any:
    """Convert Series/ndarray/numpy scalar to JSON-safe Python types; reject non-finite NaN/Inf."""
    if isinstance(result, pd.Series):
        raw_vals = result.head(5).tolist()
    elif isinstance(result, np.ndarray):
        raw_vals = result.ravel()[:5].tolist()
    elif isinstance(result, (list, tuple)):
        raw_vals = list(result)[:5]
    elif isinstance(result, (np.generic, int, float, bool)):
        val = result.item() if isinstance(result, np.generic) else result
        if isinstance(val, float) and not math.isfinite(val):
            raise ValueError("Formula produced non-finite value (NaN or Infinity)")
        return val
    else:
        return str(result)

    clean_vals: List[Any] = []
    for item in raw_vals:
        val = item.item() if isinstance(item, np.generic) else item
        if isinstance(val, float) and not math.isfinite(val):
            raise ValueError("Formula produced non-finite values (NaN or Infinity)")
        clean_vals.append(val)
    return clean_vals


def validate_custom_formula(formula: str) -> Dict[str, Any]:
    """
    Evaluates a user-provided mathematical formula safely via AST-restricted evaluator.
    """
    df = _get_latest_dataset(rows=100).copy()

    try:
        from app.core.safe_formula import safe_eval_formula, _SAFE_FUNCS, _FORBIDDEN_NAMES

        # Find all words that look like variables
        words = re.findall(r'[a-zA-Z_][a-zA-Z0-9_]*', formula)
        keywords = set(_SAFE_FUNCS.keys())

        for w in words:
            if w.startswith("_") or w in _FORBIDDEN_NAMES:
                raise ValueError(f"Disallowed identifier in formula: '{w}'")
            if w not in df.columns and w not in keywords:
                # Use ones instead of random data for validation to prevent false variance
                df[w] = np.ones(len(df))

        # Safely evaluate using AST-restricted math evaluator (blocks arbitrary Python execution)
        result = safe_eval_formula(df, formula)
        sample_output = _sanitize_formula_output(result)

        return {
            "valid": True,
            "message": "Formula evaluated successfully.",
            "sample_output": sample_output,
        }
    except Exception as e:
        return {
            "valid": False,
            "error": str(e)
        }


def run_automl_feature_selection(
    symbol=None,
    timeframe=None,
    dataset_type=None,
    exchange: Optional[str] = "binance",
) -> Dict[str, Any]:
    """
    Runs an AutoML feature selection process using XGBoost and SHAP.
    When dataset_type is OHLCV, computes and ranks standard technical indicators from OHLCV candles
    (never leaking raw L2/hybrid orderbook columns).
    """
    dt_norm = str(dataset_type or "ohlcv").strip().lower()
    is_ohlcv = dt_norm in _OHLCV_DATASET_TYPES

    df = _get_latest_dataset(
        rows=1000 if is_ohlcv else 2000,
        symbol=symbol,
        timeframe=timeframe,
        dataset_type=dt_norm,
        exchange=exchange,
    )
    df_numeric = (
        df.select_dtypes(include=[np.number])
        .replace([np.inf, -np.inf], np.nan)
        .dropna(axis=1, how="all")
        .fillna(0.0)
        .copy()
    )

    if len(df_numeric.columns) == 0:
        return {"top_features": [], "top_features_with_scores": [], "method": "None"}

    # Prefer genuine price columns over arbitrary first numeric column (e.g. trade_volume)
    lower_col_map = {str(c).lower(): c for c in df_numeric.columns}
    target_col = next((lower_col_map[c] for c in _PRICE_TARGET_CANDIDATES if c in lower_col_map), df_numeric.columns[0])
    df_numeric["target_y"] = df_numeric[target_col].pct_change(5).shift(-5)

    # Clean infinity values and NaNs
    df_numeric.replace([np.inf, -np.inf], np.nan, inplace=True)
    df_numeric["target_y"] = df_numeric["target_y"].fillna(0.0)

    # Separate features (X) and target (y); drop raw OHLC price columns in OHLCV mode so indicators rank cleanly
    drop_cols = ["target_y", target_col]
    if is_ohlcv:
        drop_cols.extend([c for c in ("Open", "High", "Low", "Close") if c in df_numeric.columns])
    X = df_numeric.drop(columns=list(dict.fromkeys(drop_cols)), errors="ignore").fillna(0.0)
    y = df_numeric["target_y"] * 10000.0  # Scale up for XGBoost numerical stability

    if X.empty:
        return {"top_features": [], "top_features_with_scores": [], "method": "None"}

    top_features: List[str] = []
    method = ""

    try:
        import xgboost as xgb
        import shap

        model = xgb.XGBRegressor(n_estimators=50, max_depth=3, random_state=42, n_jobs=-1)
        model.fit(X, y)

        explainer = shap.TreeExplainer(model)
        shap_values = explainer.shap_values(X)

        mean_abs_shap = np.abs(shap_values).mean(axis=0)
        importances = pd.Series(mean_abs_shap, index=X.columns).replace([np.inf, -np.inf], np.nan).fillna(0.0)
        importances = importances.sort_values(ascending=False)

        top_features = importances.head(20).index.tolist()
        method = "XGBoost + SHAP Values"

    except ImportError:
        try:
            from sklearn.ensemble import RandomForestRegressor

            model = RandomForestRegressor(n_estimators=20, random_state=42, n_jobs=-1)
            model.fit(X, y)

            importances = pd.Series(model.feature_importances_, index=X.columns).replace([np.inf, -np.inf], np.nan).fillna(0.0)
            importances = importances.sort_values(ascending=False)

            top_features = importances.head(20).index.tolist()
            method = "Random Forest Feature Importance (Fallback)"
        except ImportError:
            importances = (
                df_numeric.corr()["target_y"]
                .abs()
                .drop(labels=list(dict.fromkeys(drop_cols)), errors="ignore")
                .replace([np.inf, -np.inf], np.nan)
                .fillna(0.0)
            )
            importances = importances.sort_values(ascending=False)
            top_features = importances.head(20).index.tolist()
            method = "Target Correlation (Fallback)"

    top_features_with_scores = []
    raw_max = float(importances.max()) if not importances.empty else 1.0
    max_score = raw_max if (math.isfinite(raw_max) and raw_max > 0.0) else 1.0

    for f in top_features:
        raw_val = float(importances.get(f, 0.0))
        score = (raw_val / max_score) if math.isfinite(raw_val) else 0.0
        top_features_with_scores.append({"feature": f, "score": round(score, 6)})

    # Supplement only with mode-appropriate features (NEVER inject L2 features into OHLCV mode)
    standard_features = (
        [
            "RSI", "MACD", "EMA_20", "EMA_50", "SMA_20", "ATR", "ADX", "OBV",
            "Stoch_K", "CCI", "ROC", "BB_Upper", "BB_Lower", "Volume_Ratio",
            "Return_1", "Volatility_20",
        ]
        if is_ohlcv
        else [
            "obi", "spread", "microprice", "cvd", "buy_volume", "sell_volume",
            "trade_count", "smart_money_divergence", "liquidity_cluster", "cascade_dynamics",
        ]
    )

    for f in standard_features:
        if f not in top_features and len(top_features) < 20:
            top_features.append(f)
            top_features_with_scores.append({"feature": f, "score": 0.05})

    return {
        "top_features": top_features,
        "top_features_with_scores": top_features_with_scores,
        "method": method,
    }

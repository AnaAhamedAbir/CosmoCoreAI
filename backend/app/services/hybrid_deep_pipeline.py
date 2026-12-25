"""
Hybrid Deep Pipeline: Dual WebSocket L2 Orderbook + Live Trade (aggTrade)
=========================================================================
Collects two Binance real-time streams in parallel:
  - Stream 1: @depth20@100ms  → L2 Orderbook Snapshots
  - Stream 2: @aggTrade       → Aggregated Trade Ticks (per executed trade)

Merge strategy: Trade-tick granularity.
  Each aggTrade row gets the most recent L2 snapshot forward-filled onto it
  via pandas.merge_asof(direction='backward').

This module is fully self-contained and does NOT modify any existing pipeline.
"""

import asyncio
import json
import logging
import websockets
import pandas as pd
import numpy as np
from datetime import datetime
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


# ══════════════════════════════════════════════════════════════════════════════
# SECTION 1: Trade Tick Feature Engineering
# ══════════════════════════════════════════════════════════════════════════════

def calculate_trade_tick_features(df: pd.DataFrame, selected_features: list) -> pd.DataFrame:
    """
    Calculates advanced trade tick features from aggTrade data.
    Delegates to the modular trade_feature_engineering service.
    """
    if df.empty:
        return df

    from app.services.trade_feature_engineering import calculate_advanced_trade_features
    
    # Rename qty to amount for the shared module if it exists
    if 'qty' in df.columns and 'amount' not in df.columns:
        df['amount'] = df['qty']
        
    # The shared module expects 'price', 'amount', 'side' (or 'is_buyer_maker')
    if 'is_buyer_maker' in df.columns and 'side' not in df.columns:
        df['side'] = np.where(df['is_buyer_maker'], 'sell', 'buy')

    df = calculate_advanced_trade_features(df, requested_features=selected_features)
    
    # Ensure selected features are 0-filled instead of NaN to prevent dropping L2 rows
    for col in selected_features:
        if col in df.columns:
            df[col] = df[col].fillna(0)

    return df


# ══════════════════════════════════════════════════════════════════════════════
# SECTION 2: Timestamp-based As-Of Merge
# ══════════════════════════════════════════════════════════════════════════════

def merge_tick_with_l2(df_trades: pd.DataFrame, df_l2: pd.DataFrame) -> pd.DataFrame:
    """
    Merges trade ticks with L2 snapshots using a backward as-of merge.

    For each aggTrade timestamp, the most recent L2 snapshot (up to 500ms ago)
    is forward-filled onto that row.

    Args:
        df_trades: DataFrame indexed by timestamp — trade tick columns
        df_l2:     DataFrame indexed by timestamp — L2 feature columns

    Returns:
        Merged DataFrame at trade-tick granularity (one row per aggTrade)
    """
    if df_trades.empty:
        raise ValueError("[HybridDeep] Trade DataFrame is empty.")
    if df_l2.empty:
        raise ValueError("[HybridDeep] L2 DataFrame is empty.")

    # Normalise indices to tz-naive datetime64[ns]
    def _norm_index(df):
        df = df.copy()
        df.index = pd.to_datetime(df.index, format='mixed').tz_localize(None).astype('datetime64[ns]')
        return df.sort_index()

    df_trades = _norm_index(df_trades)
    df_l2     = _norm_index(df_l2)

    # Remove L2 columns that would conflict with trade columns
    conflict_cols = [c for c in ['price', 'qty', 'amount', 'is_buyer_maker']
                     if c in df_l2.columns]
    df_l2 = df_l2.drop(columns=conflict_cols, errors='ignore')

    # Reset index to column for merge_asof
    trades_r = df_trades.reset_index().rename(columns={df_trades.index.name or 'index': 'timestamp'})
    l2_r     = df_l2.reset_index().rename(columns={df_l2.index.name or 'index': 'timestamp'})

    trades_r['timestamp'] = pd.to_datetime(trades_r['timestamp'], format='mixed').astype('datetime64[ns]')
    l2_r['timestamp']     = pd.to_datetime(l2_r['timestamp'], format='mixed').astype('datetime64[ns]')

    # As-of merge: each trade tick ← nearest past L2 snapshot (max 500ms gap)
    merged = pd.merge_asof(
        trades_r.sort_values('timestamp'),
        l2_r.sort_values('timestamp'),
        on='timestamp',
        direction='backward',
        tolerance=pd.Timedelta('500ms')
    )

    merged.set_index('timestamp', inplace=True)
    return merged


# ══════════════════════════════════════════════════════════════════════════════
# SECTION 3: Dual WebSocket Scraper
# ══════════════════════════════════════════════════════════════════════════════

async def _async_hybrid_deep_scraper(
    symbol: str,
    target_rows: int,
    db: Session,
    job,
    add_log_func,
    check_cancelled=None
) -> pd.DataFrame:
    """
    Runs two Binance WebSocket streams in parallel until target_rows L2 frames
    are collected. Merges trade ticks exactly into the L2 frame.
    
    Stream 1: @depth20@100ms
    Stream 2: @aggTrade
    
    Returns: df_merged
    """
    from app import models as _models
    from app.services.ml_training_engine import TrainingCancelledException, TrainingPausedException

    clean = symbol.upper().split(":")[0].replace("/", "").lower()
    l2_url    = f"wss://stream.binance.com:9443/ws/{clean}@depth20@100ms"
    trade_url = f"wss://stream.binance.com:9443/ws/{clean}@aggTrade"

    merged_buffer = []
    trade_count  = 0
    l2_count = 0
    stop_event   = asyncio.Event()
    log_interval = max(10, target_rows // 20)

    from app.services.ml_training_engine import publish_visualizer_event

    # Shared trade accumulators for the current 100ms frame
    trade_lock = asyncio.Lock()
    current_trades = {
        "buy_volume": 0.0,
        "sell_volume": 0.0,
        "trade_count": 0,
        "last_price": None,
        "aggressor_ratio": 0.0,
        "large_trade_flag": 0,
        "vwap_deviation": 0.0,
        "cvd": 0.0
    }
    cumulative_cvd = 0.0

    # ── Trade Stream ──────────────────────────────────────────────────────────
    async def _trade_stream():
        nonlocal trade_count, cumulative_cvd
        retry = 0
        while not stop_event.is_set() and retry < 5:
            try:
                async with websockets.connect(trade_url, ping_interval=20, ping_timeout=30) as ws:
                    retry = 0
                    while not stop_event.is_set():
                        try:
                            raw = await asyncio.wait_for(ws.recv(), timeout=15)
                        except asyncio.TimeoutError:
                            continue
                        
                        data = json.loads(raw)
                        if data.get('e') != 'aggTrade':
                            continue

                        price = float(data['p'])
                        qty   = float(data['q'])
                        is_bm = bool(data['m']) # maker = True -> seller made it -> buy order filled? Actually is_buyer_maker=True means the buyer is the maker, so it's a SELL market order.
                        
                        vol = price * qty
                        is_sell = is_bm
                        
                        async with trade_lock:
                            trade_count += 1
                            current_trades['trade_count'] += 1
                            current_trades['last_price'] = price
                            if is_sell:
                                current_trades['sell_volume'] += vol
                                cumulative_cvd -= vol
                            else:
                                current_trades['buy_volume'] += vol
                                cumulative_cvd += vol
                            
                            current_trades['cvd'] = cumulative_cvd
                            
                            # arbitrary large trade
                            if vol > 50000:
                                current_trades['large_trade_flag'] = 1
                            
                        # Publish live tick via Redis Pub/Sub -> FastAPI WS (normalized for DatasetVisualizerModal)
                        try:
                            publish_visualizer_event(
                                user_id=getattr(job, "user_id", None),
                                job_id=getattr(job, "id", None),
                                payload={
                                    "type":      "hybrid_deep_tick",
                                    "symbol":    symbol,
                                    "timestamp": datetime.utcnow().isoformat(),
                                    "Close":     price,
                                    "price":     price,
                                    "qty":       qty,
                                    "side":      "sell" if is_sell else "buy",
                                },
                            )
                        except Exception:
                            pass

            except asyncio.CancelledError:
                break
            except Exception as ex:
                if type(ex).__name__ in ('TrainingPausedException', 'TrainingCancelledException'):
                    raise
                if not stop_event.is_set():
                    retry += 1
                    await asyncio.sleep(2)
                    continue
                break
        stop_event.set()

    # ── L2 Stream (The Clock) ─────────────────────────────────────────────────
    async def _l2_stream():
        nonlocal l2_count
        retry = 0
        while not stop_event.is_set() and retry < 5:
            try:
                async with websockets.connect(l2_url, ping_interval=20, ping_timeout=30) as ws:
                    retry = 0
                    while not stop_event.is_set() and l2_count < target_rows:
                        try:
                            raw = await asyncio.wait_for(ws.recv(), timeout=15)
                        except asyncio.TimeoutError:
                            if check_cancelled:
                                check_cancelled()
                            else:
                                db.refresh(job)
                                if job.status == _models.TrainingStatus.PAUSED:
                                    add_log_func("⏸️ HybridDeep paused by user.")
                                    stop_event.set()
                                    raise TrainingPausedException("Training paused by user during hybrid deep scraping.")
                                if (job.status == _models.TrainingStatus.FAILED and job.error_message and "cancelled" in job.error_message.lower()):
                                    add_log_func("🛑 HybridDeep stopped by cancellation.")
                                    stop_event.set()
                                    raise TrainingCancelledException("Training cancelled by user during hybrid deep scraping.")
                            continue
                        
                        data = json.loads(raw)
                        bids = data.get('bids', [])
                        asks = data.get('asks', [])
                        if not bids or not asks:
                            continue

                        best_bid = float(bids[0][0])
                        best_ask = float(asks[0][0])
                        bid_vol  = sum(float(b[1]) for b in bids[:10])
                        ask_vol  = sum(float(a[1]) for a in asks[:10])
                        total_v  = bid_vol + ask_vol

                        obi        = (bid_vol - ask_vol) / total_v if total_v > 0 else 0.0
                        spread     = (best_ask - best_bid) / best_bid if best_bid > 0 else 0.0
                        microprice = (bid_vol * best_ask + ask_vol * best_bid) / total_v if total_v > 0 else (best_bid + best_ask) / 2
                        
                        # Lock and extract trades
                        async with trade_lock:
                            t_data = dict(current_trades)
                            
                            # Calculate ratios before reset
                            total_trade_vol = t_data['buy_volume'] + t_data['sell_volume']
                            if total_trade_vol > 0:
                                t_data['aggressor_ratio'] = t_data['buy_volume'] / total_trade_vol
                            
                            if t_data['last_price'] and total_trade_vol > 0:
                                vwap = (t_data['last_price'] * total_trade_vol) / total_trade_vol
                                t_data['vwap_deviation'] = (microprice - vwap) / vwap
                            
                            # Reset accumulators for the next 100ms
                            current_trades['buy_volume'] = 0.0
                            current_trades['sell_volume'] = 0.0
                            current_trades['trade_count'] = 0
                            current_trades['large_trade_flag'] = 0
                            current_trades['aggressor_ratio'] = 0.0
                            current_trades['vwap_deviation'] = 0.0
                        
                        # Merge into a single row
                        merged_buffer.append({
                            'timestamp':  datetime.utcnow(),
                            'obi':        obi,
                            'spread':     spread,
                            'microprice': microprice,
                            'bids':       bids[:20],
                            'asks':       asks[:20],
                            **t_data
                        })
                        l2_count += 1
                        
                        # Cancellation check every 50 frames
                        if l2_count % 50 == 0:
                            if check_cancelled:
                                check_cancelled()
                            else:
                                db.refresh(job)
                                if job.status == _models.TrainingStatus.PAUSED:
                                    add_log_func("⏸️ HybridDeep paused by user.")
                                    stop_event.set()
                                    raise TrainingPausedException("Training paused by user.")
                                if (job.status == _models.TrainingStatus.FAILED and job.error_message and "cancelled" in job.error_message.lower()):
                                    add_log_func("🛑 HybridDeep stopped by cancellation.")
                                    stop_event.set()
                                    raise TrainingCancelledException("Training cancelled by user.")

                        # Progress log (User's request to show both Trade and L2 counts!)
                        if l2_count % log_interval == 0:
                            pct = min(100.0, (l2_count / target_rows) * 100.0)
                            job.progress = pct
                            db.commit()
                            add_log_func(f"⬇️ Collected {l2_count}/{target_rows} L2 frames ({pct:.1f}%) | Trade Ticks: {trade_count}")

                    stop_event.set()
                    break

            except TrainingCancelledException:
                raise
            except Exception as ex:
                if type(ex).__name__ == 'TrainingPausedException':
                    raise
                add_log_func(f"⚠️ [L2 Stream] Exception: {type(ex).__name__}: {ex}")
                if not stop_event.is_set():
                    retry += 1
                    await asyncio.sleep(2)
                    continue
                break
        
        stop_event.set()

    # ── Run Both in Parallel ──────────────────────────────────────────────────
    add_log_func(f"[HybridDeep] L2 Priority Collector Started for {symbol}...")
    
    try:
        await asyncio.gather(_l2_stream(), _trade_stream())
    except Exception as e:
        from app.services.ml_training_engine import TrainingCancelledException as _TCE
        if isinstance(e, _TCE) or type(e).__name__ == 'TrainingPausedException':
            raise
        add_log_func(f"[HybridDeep] Stream gather error: {e}")

    add_log_func(
        f"[HybridDeep] Collection complete: "
        f"{l2_count} L2 frames | {trade_count} Total Trades Processed"
    )

    df_merged = pd.DataFrame(merged_buffer)
    if not df_merged.empty:
        df_merged['timestamp'] = pd.to_datetime(df_merged['timestamp'], format='mixed')
        df_merged.set_index('timestamp', inplace=True)

    return df_merged


def _run_hybrid_deep_scraper(symbol, target_rows, db, job, add_log_func, check_cancelled=None):
    """Synchronous wrapper — runs the async dual-WS scraper inside Celery."""
    from app.services.ml_training_engine import TrainingCancelledException
    try:
        return asyncio.run(
            _async_hybrid_deep_scraper(symbol, target_rows, db, job, add_log_func, check_cancelled)
        )
    except TrainingCancelledException:
        raise
    except Exception as e:
        if type(e).__name__ == 'TrainingPausedException':
            raise
        add_log_func(f"[HybridDeep] Scraper crashed: {e}")
        return pd.DataFrame()


# ══════════════════════════════════════════════════════════════════════════════
# SECTION 4: Main Pipeline Entry Point
# ══════════════════════════════════════════════════════════════════════════════

# Known feature sets for modular filtering
_KNOWN_L2_FEATURES = {
    'Effective_Spread', 'Spread_ROC', 'Mid_Price_Acceleration', 'Spread_Asymmetry',
    'WAP_Top_5', 'WAP_Top_10', 'Multi_Level_Imbalance_Top5', 'Multi_Level_Imbalance_Top10',
    'Depth_Ratio', 'Ask_Wall_Distance', 'Bid_Wall_Distance', 'Order_Book_Skewness',
    'Level_1_Imbalance', 'Imbalance_Momentum', 'Order_Flow_Imbalance', 'OFI_Acceleration',
    'CVD_Proxy', 'CVD_Acceleration', 'Realized_Micro_Volatility', 'Tick_Test_Roll',
    'obi', 'spread', 'microprice',
    'obi_delta', 'microprice_deviation', 'quote_stuffing_ratio', 'depth_variance',
    'slippage_proxy', 'spread_reversion_rate', 'smart_money_divergence', 'bid_ask_absorption',
    'liquidity_replenishment_rate', 'bbo_flicker_rate', 'order_flow_toxicity', 'hidden_volume_proxy',
}

_KNOWN_TRADE_FEATURES = {
    'rolling_vol_imbalance', 'trade_velocity', 'vwap_deviation', 'consecutive_runs',
    'aggressor_ratio', 'avg_trade_size', 'whale_trade_freq', 'retail_participation_ratio',
    'trade_size_variance', 'iceberg_proxy_count', 'up_down_tick_ratio', 'micro_volatility',
    'amihud_illiquidity', 'tick_speed', 'tick_acceleration', 'zero_tick_ratio', 'realized_variance',
    'kyles_lambda', 'autocorr_signs', 'entropy_of_signs', 'roll_measure_spread', 'vpin_proxy',
    'cvd', 'buy_volume', 'sell_volume', 'trade_count',
}

_EXCLUDE_COLS = {
    'Target', 'Target_Direction', 'Target_SL', 'Target_TP', 'Target_Class', 'Target_Reg',
    'Open', 'High', 'Low', 'Close', 'Volume', 'price', 'trade_price', 'last_price', 'mid_price',
    'qty', 'is_buyer_maker', 'Adj Close', 'microprice', 'timestamp', 'datetime', 'CVD_Proxy', 'vwap', 'VWAP',
    *{f'bid_price_{i}' for i in range(1, 21)},
    *{f'ask_price_{i}' for i in range(1, 21)},
}


def build_hybrid_deep_dataset(job, db: Session, config: dict, add_log, check_cancelled=None) -> tuple:
    """
    Main entry point for the Hybrid Deep (L2 + Live Trade) training pipeline.

    Steps:
        1. Dual WebSocket collection (L2 + aggTrade in parallel)
        2. Advanced L2 feature calculation on L2 buffer
        3. As-of merge (trade-tick granularity)
        4. Trade tick feature engineering (12 modular features)
        5. Target variable creation
        6. Modular feature list construction

    Returns:
        (df, features)  — ML-ready DataFrame and feature column list
    """
    from app.services.auto_feature_selector import calculate_l2_advanced_features

    symbol          = job.symbol
    target_rows     = config.get("target_rows", 10000)
    
    # Use price fallback for Close prediction shift
    future_shift = config.get("prediction_shift", 100)

    # Enforce minimum target rows
    min_required_rows = max(100, future_shift + 50)
    if target_rows < min_required_rows:
        add_log(f"⚠️ Target rows ({target_rows}) is too low for look-ahead shift ({future_shift}). Auto-increasing to {min_required_rows}.")
        target_rows = min_required_rows

    sel_l2          = config.get("l2_features", ["obi", "spread", "microprice"])
    sel_trade       = config.get("hybrid_deep_trade_features", [
        "cvd", "buy_volume", "sell_volume", "trade_count",
        "aggressor_ratio", "large_trade_flag", "vwap_deviation",
    ])
    sel_plp         = config.get("plp_features", [])
    sel_god_mode    = config.get("god_mode_features", [])
    pred_target     = config.get("prediction_target", "classification")

    hybrid_snapshot_file = config.get("hybrid_snapshot_file")
    use_merged_file = config.get("use_merged_file", False)
    merged_file = config.get("merged_file")

    add_log(f"[HybridDeep] ═══ Starting Hybrid Deep Training for {symbol} ═══")
    if (use_merged_file and merged_file) or hybrid_snapshot_file:
        add_log("[HybridDeep] Mode: Training from pre-collected dataset")
    else:
        add_log(f"[HybridDeep] Mode: Live Scraping - Target: {target_rows:,} Rows (100ms L2 Frames)")

    add_log(f"[HybridDeep] L2 features selected: {len(sel_l2)}")
    add_log(f"[HybridDeep] Trade features selected: {len(sel_trade)}")
    if sel_plp:
        add_log(f"[HybridDeep] PLP features selected: {len(sel_plp)}")

    # ── Step 1: Dual WebSocket Collection OR File Load ────────────────────────
    from app.core.storage_isolation import sanitize_filename, ensure_within_directory

    if use_merged_file and merged_file:
        import os
        base_dir = os.path.join(os.getcwd(), "uploads", "datasets")
        safe_name = sanitize_filename(merged_file, allowed_extensions=(".csv", ".parquet"))
        file_path = ensure_within_directory(base_dir, os.path.join(base_dir, safe_name))
        if not os.path.exists(file_path):
            raise Exception(f"[HybridDeep] Merged dataset file not found: {safe_name}")
            
        df = pd.read_parquet(file_path) if safe_name.lower().endswith(".parquet") else pd.read_csv(file_path)
        add_log(f"[HybridDeep] 📂 Loading merged archive dataset: {safe_name} (Rows: {len(df)})")
        
        # Ensure timestamp is the index
        if 'timestamp' in df.columns:
            df['timestamp'] = pd.to_datetime(df['timestamp'], format='mixed')
            df.set_index('timestamp', inplace=True)
            
    elif hybrid_snapshot_file:
        import os
        base_dir = os.path.join(os.getcwd(), "data", "raw", "hybrid_snapshots")
        safe_name = sanitize_filename(hybrid_snapshot_file, allowed_extensions=(".parquet", ".csv"))
        file_path = ensure_within_directory(base_dir, os.path.join(base_dir, safe_name))
        if not os.path.exists(file_path):
            raise Exception(f"[HybridDeep] Selected hybrid snapshot file not found: {safe_name}")
            
        df = pd.read_parquet(file_path) if safe_name.lower().endswith(".parquet") else pd.read_csv(file_path)
        add_log(f"[HybridDeep] 📂 Loading dataset from snapshot: {safe_name} (Rows: {len(df)})")
        
        # Ensure timestamp is the index
        if 'timestamp' in df.columns:
            df['timestamp'] = pd.to_datetime(df['timestamp'], format='mixed')
            df.set_index('timestamp', inplace=True)
            
    if (use_merged_file and merged_file) or hybrid_snapshot_file:
        # Reconstruct bids/asks if missing but flattened columns exist
        if 'bids' not in df.columns and 'bid_price_1' in df.columns:
            add_log(f"[HybridDeep] Reconstructing bids/asks arrays from {len(df)} flattened rows...")
            import json
            def reconstruct(row, side):
                book = []
                for i in range(1, 21):
                    p = row.get(f'{side}_price_{i}')
                    v = row.get(f'{side}_volume_{i}')
                    if pd.notna(p) and pd.notna(v) and p > 0:
                        book.append([p, v])
                return json.dumps(book) if book else "[]"
            
            df['bids'] = df.apply(lambda r: reconstruct(r, 'bid'), axis=1)
            df['asks'] = df.apply(lambda r: reconstruct(r, 'ask'), axis=1)
            
        # Parse stringified JSON bids/asks from CSV
        if 'bids' in df.columns and isinstance(df['bids'].iloc[0], str):
            import json
            import ast
            def safe_parse_book(x):
                if not isinstance(x, str): return x
                try:
                    return json.loads(x)
                except json.JSONDecodeError:
                    try:
                        return ast.literal_eval(x)
                    except:
                        return []
                        
            df['bids'] = df['bids'].apply(safe_parse_book)
            df['asks'] = df['asks'].apply(safe_parse_book)
            
        add_log(f"[HybridDeep] File loaded successfully. Rows: {len(df)}")
    else:
        df = _run_hybrid_deep_scraper(
            symbol, target_rows, db, job, add_log, check_cancelled
        )

        if df.empty:
            raise Exception(
                "[HybridDeep] Buffer is empty. Check WebSocket connectivity."
            )

        add_log(f"[HybridDeep] Raw: {len(df)} L2 frames collected with embedded trades.")

    # ── Step 2: Advanced L2 Feature Calculation ────────────────────────────────
    add_log("[HybridDeep] Calculating advanced L2 microstructure features...")
    try:
        l2_prep = df.copy().reset_index()
        # Rename index column to 'timestamp' if needed
        if l2_prep.columns[0] != 'timestamp':
            l2_prep.rename(columns={l2_prep.columns[0]: 'timestamp'}, inplace=True)
        if 'microprice' in l2_prep.columns:
            l2_prep['Close'] = l2_prep['microprice']
        elif 'trade_price' in l2_prep.columns:
            l2_prep['Close'] = l2_prep['trade_price']
        elif 'bid_price_1' in l2_prep.columns and 'ask_price_1' in l2_prep.columns:
            l2_prep['Close'] = (l2_prep['bid_price_1'] + l2_prep['ask_price_1']) / 2

        df_l2_adv, _ = calculate_l2_advanced_features(l2_prep)
        # Attach advanced feature columns back to df
        df_l2_adv.index = df.index[:len(df_l2_adv)]
        for col in df_l2_adv.columns:
            if col not in df.columns:
                df[col] = df_l2_adv[col]
        add_log(f"[HybridDeep] Added {len(df_l2_adv.columns)} advanced L2 features.")
    except Exception as e:
        add_log(f"[HybridDeep] ⚠️ Advanced L2 features skipped (non-fatal): {e}")

    # ── Step 2.5: God Mode Feature Calculation ───────────────────────────────
    if sel_god_mode:
        add_log("[HybridDeep] Applying Modular God Mode Features from raw L2 depth...")
        try:
            from app.services.ml_god_mode_features import apply_god_mode_features_to_dataframe
            
            # Use l2_prep since it has Close, bids, asks properly mapped
            df_god_mode = apply_god_mode_features_to_dataframe(l2_prep)
            
            # Attach back to df
            df_god_mode.index = df.index[:len(df_god_mode)]
            for col in sel_god_mode:
                if col in df_god_mode.columns and col not in df.columns:
                    df[col] = df_god_mode[col]
                    
            add_log(f"[HybridDeep] Added {len(sel_god_mode)} God Mode features.")
        except Exception as e:
            add_log(f"[HybridDeep] ⚠️ God Mode features skipped (non-fatal): {e}")

    # Drop raw bids/asks (not needed after feature extraction)
    df.drop(columns=['bids', 'asks'], inplace=True, errors='ignore')

    # ── Step 4: Trade Tick Feature Engineering ────────────────────────────────
    add_log(f"[HybridDeep] Engineering trade features: {sel_trade}")
    df = calculate_trade_tick_features(df, sel_trade)

    # ── Step 4.5: Predatory Liquidity Pipeline (PLP) Features ────────────────
    if sel_plp:
        add_log(f"[HybridDeep] Calculating {len(sel_plp)} Predatory Liquidity Pipeline (PLP) features...")
        try:
            from app.services.predatory_liquidity_pipeline import calculate_plp_features
            plp_df = calculate_plp_features(df, sel_plp)
            for col in plp_df.columns:
                if col not in df.columns:
                    df[col] = plp_df[col]
            add_log(f"[HybridDeep] Successfully engineered {len(plp_df.columns)} PLP features.")
        except Exception as e:
            add_log(f"[HybridDeep] ⚠️ PLP feature generation failed (non-fatal): {e}")

    # ── Step 5: Target Variable ────────────────────────────────────────────────
    # Use price fallback for Close
    if 'Close' not in df.columns:
        if 'price' in df.columns:
            df['Close'] = df['price']
        elif 'microprice' in df.columns:
            df['Close'] = df['microprice']
        elif 'trade_price' in df.columns:
            df['Close'] = df['trade_price']
        elif 'bid_price_1' in df.columns and 'ask_price_1' in df.columns:
            df['Close'] = (df['bid_price_1'] + df['ask_price_1']) / 2
        else:
            raise Exception("[HybridDeep] Cannot find Close price for target.")

    # ── Step 4.8: Optional Resampling ─────────────────────────────────────────
    resample_l2 = config.get("resample_l2", False)
    if resample_l2:
        if job.timeframe.lower() == 'tick':
            add_log("[HybridDeep] Timeframe is 'Tick', skipping resampling.")
        else:
            pd_tf = job.timeframe.replace('m', 'min').replace('h', 'h').replace('d', 'D')
            add_log(f"[HybridDeep] Resampling tick data to {job.timeframe} candles...")
            numeric_cols = df.select_dtypes(include=['number', 'bool']).columns
            agg_dict = {}
            for col in df.columns:
                if col == 'Close':
                    agg_dict[col] = 'last'
                elif col in ['buy_volume', 'sell_volume', 'trade_count']:
                    agg_dict[col] = 'sum'
                elif col in numeric_cols:
                    agg_dict[col] = 'mean'
                else:
                    agg_dict[col] = 'last'
            
            df = df.resample(pd_tf).agg(agg_dict).dropna()
            add_log(f"[HybridDeep] Resampling complete. Final rows: {len(df)}")

    # High frequency data needs a larger shift to capture price movement
    future_shift = config.get("prediction_horizon", 5)
    if not resample_l2:
        future_shift = max(future_shift, 100) # Minimum 100 ticks for deep tick data

    fee_threshold = config.get("fee_threshold", 0.001)

    if pred_target == "advanced_setup":
        from app.services.helpers.ml_advanced_setup_target import generate_advanced_setup_targets
        df = generate_advanced_setup_targets(df, future_shift, fee_threshold=fee_threshold)
        df['Target'] = df['Target_Direction'] # Dummy for dropna
    elif pred_target == "classification":
        future_return = df['Close'].shift(-future_shift) - df['Close']
        pct_return = future_return / df['Close']
        df['Target'] = (pct_return > fee_threshold).astype(int)
        df.loc[future_return.isna(), 'Target'] = np.nan
    else:
        df['Target'] = df['Close'].shift(-future_shift)

    df.dropna(inplace=True)

    if pred_target == "classification" and df['Target'].nunique() == 1:
        add_log("⚠️ Target variable has only one class (no variance). Artificially adding an opposite label to prevent model crash.")
        opposite_label = 1 if df['Target'].iloc[0] == 0 else 0
        df.iloc[0, df.columns.get_loc('Target')] = opposite_label
        df.iloc[-1, df.columns.get_loc('Target')] = opposite_label

    if len(df) < 10:
        raise Exception(
            f"[HybridDeep] Not enough data after processing: {len(df)} rows."
        )

    # ── Step 6: Final Feature List Formatting ───────────────────────────
    final_features = list(set(sel_l2 + sel_trade + sel_plp + sel_god_mode))
    
    # Verify columns actually exist
    valid_features = [f for f in final_features if f in df.columns]
    
    forced_features = config.get("features")
    if forced_features and isinstance(forced_features, list) and len(forced_features) > 0:
        add_log(f"🔄 Using forced feature list from config ({len(forced_features)} features) to preserve observation space.")
        final_features = forced_features
        # Pad missing columns with 0.0 to prevent shape mismatches
        missing = [f for f in final_features if f not in df.columns]
        if missing:
            add_log(f"⚠️ Padding {len(missing)} missing features with 0.0: {missing[:5]}...")
            for col in missing:
                df[col] = 0.0
    else:
        final_features = []
        for col in df.columns:
            if col in _EXCLUDE_COLS:
                continue
            if col in _KNOWN_L2_FEATURES:
                if col in sel_l2:
                    final_features.append(col)
            elif col in _KNOWN_TRADE_FEATURES:
                if col in sel_trade:
                    final_features.append(col)
            elif sel_plp and col in sel_plp:
                final_features.append(col)

        if not final_features:
            final_features = ['Close']

    l2_cnt    = sum(1 for f in final_features if f in _KNOWN_L2_FEATURES)
    trade_cnt = sum(1 for f in final_features if f in _KNOWN_TRADE_FEATURES)
    plp_cnt   = sum(1 for f in final_features if sel_plp and f in sel_plp)
    add_log(
        f"[HybridDeep] Feature set: {len(final_features)} total "
        f"(L2: {l2_cnt} | Trade Tick: {trade_cnt} | PLP: {plp_cnt})"
    )

    # ── Publish preview to frontend visualizer via Redis Pub/Sub ──────────────
    try:
        from app.services.ml_training_engine import publish_visualizer_event

        preview = []
        for ts, row in df.tail(200).iterrows():
            rec = row.to_dict()
            rec['timestamp'] = ts.isoformat() if isinstance(ts, pd.Timestamp) else str(ts)
            rec = {k: (None if pd.isna(v) else v) for k, v in rec.items()}
            preview.append(rec)

        publish_visualizer_event(
            user_id=getattr(job, "user_id", None),
            job_id=getattr(job, "id", None),
            payload={
                "type": "final_dataset",
                "symbol": symbol,
                "mode": "hybrid_deep",
                "data": preview,
            },
        )
    except Exception as e:
        add_log(f"⚠️ Dataset preview broadcast failed (non-fatal): {e}")

    return df, final_features

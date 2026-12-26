"""
ml_backtest_runner.py
─────────────────────────────────────────────────────────────
Post-Training Backtesting Module.

After a model is registered in the ML Registry, this module:
  1. Takes the test-set portion of training data (last 20%)
  2. Generates ML signals using the trained model
  3. Runs Backtrader with MLSignalStrategy
  4. Returns backtest results for storage in ModelVersion.explainability

Supports all data source types:
  - ohlcv (full OHLCV columns available)
  - l2_orderbook / historical_trades / hybrid — uses close price proxy
─────────────────────────────────────────────────────────────
"""

import numpy as np
import pandas as pd
import backtrader as bt
import traceback
from typing import Callable, Optional


def run_post_training_backtest(
    model,
    algorithm: str,
    X_test: np.ndarray,
    df: pd.DataFrame,
    features: list,
    prediction_target: str,
    initial_balance: float,
    commission: float,
    stop_loss: float,
    take_profit: float,
    add_log: Callable,
    sequence_length: int = 30
) -> Optional[dict]:
    """
    Run automated post-training backtest using ML signals.
    
    Args:
        model           : Trained model object (sklearn / torch)
        algorithm       : Algorithm name string (e.g. "Random Forest")
        X_test          : Scaled test features (numpy array)
        df              : Full training dataframe (used to extract OHLCV)
        features        : Feature column names list
        prediction_target: 'classification' or 'regression'
        initial_balance : Starting capital (configurable by user)
        commission      : Commission fraction (e.g. 0.001 = 0.1%)
        stop_loss       : Stop loss percent (e.g. 2.0)
        take_profit     : Take profit percent (e.g. 4.0)
        add_log         : Logging callback

    Returns:
        dict with backtest results, or None on failure
    """
    try:
        add_log(f"[Post-Backtest] Generating ML signals on test set ({len(X_test)} rows)...")

        # ── Step 1: Generate signals ───────────────────────────────────────
        signals = _generate_signals(model, algorithm, X_test, prediction_target, add_log, features, sequence_length=sequence_length)

        if signals is None or len(signals) == 0:
            add_log("[Post-Backtest] ⚠️ Could not generate signals. Backtest skipped.")
            return None

        # ── Step 2: Build OHLCV DataFrame for the test portion ─────────────
        test_df = _build_ohlcv_slice(df, len(signals), add_log)

        if test_df is None or len(test_df) < 10:
            add_log("[Post-Backtest] ⚠️ Not enough OHLCV data for backtest. Skipped.")
            return None

        # Align signals length to df length (take last N)
        n = min(len(signals), len(test_df))
        signals = signals[-n:]
        test_df = test_df.iloc[-n:]

        # ── Step 3: Run Backtrader ─────────────────────────────────────────
        result = _run_backtrader(test_df, signals, initial_balance, commission, stop_loss, take_profit, add_log)
        return result

    except Exception as e:
        add_log(f"[Post-Backtest] ❌ Error: {e}")
        add_log(traceback.format_exc())
        return None


# ─── Internal Helpers ────────────────────────────────────────────────────────

def _causal_expanding_signals(values: np.ndarray, quantile: float = 0.5, min_periods: int = 20) -> list:
    """
    Generate causal binary signals without look-ahead bias:
    each bar i is compared strictly against the historical quantile of values[:i]
    (never peeking at future bars > i).
    """
    arr = np.asarray(values, dtype=float).flatten()
    n = len(arr)
    if n == 0:
        return []
    series = pd.Series(arr)
    # Shift by 1 so threshold at bar i uses ONLY bars 0..i-1
    expanding_thresh = series.expanding(min_periods=min(min_periods, max(1, n // 4))).quantile(quantile).shift(1)
    signals = np.zeros(n, dtype=int)
    valid_mask = expanding_thresh.notna().values
    signals[valid_mask] = (arr[valid_mask] > expanding_thresh.values[valid_mask]).astype(int)
    return signals.tolist()


def _generate_signals(model, algorithm: str, X_test: np.ndarray, prediction_target: str, add_log: Callable, features: list = None, sequence_length: int = 30):
    """Generate binary signals (0/1) from the trained model."""
    DEEP_LEARNING_ALGOS = {"LSTM", "GRU", "1D-CNN", "DeepLOB", "Transformer", "TCN", "TabNet", "Auto-Encoder"}
    NEXT_GEN_ALGOS = {"Mamba SSM", "KAN Network", "JEPA World Model", "Time-LLM", "TTFT", "GNN-RL", "SNN Liquid", "Sparse MoE Router"}

    try:
        import pandas as pd
        # We need feature names for sklearn models — use generic column names
        # (X_test is already scaled numpy, columns are ordered correctly)

        if algorithm in DEEP_LEARNING_ALGOS:
            if algorithm == "Auto-Encoder":
                import torch
                model.eval()
                with torch.no_grad():
                    X_t = torch.FloatTensor(X_test)
                    reconstructed = model(X_t)
                    mse = torch.mean((reconstructed - X_t) ** 2, dim=1).numpy()
                
                # Causal 80th percentile anomaly threshold (strictly past bars only — no look-ahead bias)
                signals = _causal_expanding_signals(mse, quantile=0.80)
                add_log("[Post-Backtest] Auto-Encoder causal expanding 80th-percentile threshold applied.")
                
            else:
                import torch
                model.eval()
                with torch.no_grad():
                    if algorithm in ["TCN", "Transformer"] and np.ndim(X_test) == 2:
                        seq_len = max(1, min(int(sequence_length or 30), len(X_test)))
                        if seq_len > 1 and len(X_test) >= seq_len:
                            windows = np.lib.stride_tricks.sliding_window_view(
                                X_test, window_shape=(seq_len, X_test.shape[1])
                            ).squeeze(1)
                            X_t = torch.FloatTensor(np.array(windows, copy=True))
                        else:
                            X_t = torch.FloatTensor(X_test).unsqueeze(1)
                    elif algorithm in ["LSTM", "GRU"]:
                        X_t = torch.FloatTensor(X_test).unsqueeze(1) if np.ndim(X_test) == 2 else torch.FloatTensor(X_test)
                    else:
                        X_t = torch.FloatTensor(X_test)

                    # Batched forward pass to avoid OOM
                    out_chunks = []
                    for start_i in range(0, len(X_t), 256):
                        out_chunks.append(model(X_t[start_i:start_i + 256]))

                    if prediction_target == "multi_task":
                        cls_logits = torch.cat([c[0] for c in out_chunks], dim=0)
                        out = torch.sigmoid(cls_logits).cpu().numpy().flatten()
                        signals = (out > 0.5).astype(int).tolist()
                    else:
                        out_tensor = torch.cat([c[0] if isinstance(c, tuple) else c for c in out_chunks], dim=0)
                        if prediction_target == "classification":
                            out = torch.sigmoid(out_tensor).cpu().numpy().flatten()
                            signals = (out > 0.5).astype(int).tolist()
                        else:
                            out_np = out_tensor.cpu().numpy()
                            if out_np.ndim > 1 and out_np.shape[1] > 1:
                                out_np = out_np[:, 0]
                            out = out_np.flatten()
                            if prediction_target == "advanced_setup":
                                sig_arr = (out >= 0.5).astype(int)
                                if sig_arr.sum() == 0 or sig_arr.sum() == len(sig_arr):
                                    signals = _causal_expanding_signals(out, quantile=0.50)
                                else:
                                    signals = sig_arr.tolist()
                            else:
                                signals = _causal_expanding_signals(out, quantile=0.50)

        elif algorithm in ["PPO-RL", "SAC-RL", "A2C-RL", "DDPG-RL", "DQN-RL", "TD3-RL", "QR-DQN", "CQL", "GAIL", "Decision-Transformer", "Liquid-NN"]:
            add_log(f"[Post-Backtest] {algorithm} backtest via signal replay not supported. Skipped.")
            return None

        elif algorithm in NEXT_GEN_ALGOS:
            # Ensure model uses correct device for inference (like ml_predictor)
            import torch
            if hasattr(model, 'device'):
                model.device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
                
            raw_preds = model.predict(X_test)
            if len(raw_preds.shape) > 1 and raw_preds.shape[1] > 1:
                raw_preds = raw_preds[:, 0]
            
            if prediction_target == "classification":
                probs = 1 / (1 + np.exp(-np.clip(raw_preds, -500, 500)))
                signals = (probs > 0.5).astype(int).flatten().tolist()
            else:
                signals = _causal_expanding_signals(raw_preds, quantile=0.50)


        else:
            # sklearn-compatible: RF, XGBoost, LightGBM, CatBoost
            X_pred = X_test
            if features is not None and len(features) == X_test.shape[1]:
                try:
                    X_pred = pd.DataFrame(X_test, columns=features)
                except Exception:
                    pass
            elif hasattr(model, 'feature_names_in_') and model.feature_names_in_ is not None:
                try:
                    X_pred = pd.DataFrame(X_test, columns=model.feature_names_in_)
                except Exception:
                    pass

            if prediction_target == "classification":
                raw_preds = model.predict(X_pred)
                if len(raw_preds.shape) > 1 and raw_preds.shape[1] > 1:
                    raw_preds = raw_preds[:, 0]
                signals = raw_preds.astype(int).tolist()
            else:
                raw_preds = model.predict(X_pred)
                if len(raw_preds.shape) > 1 and raw_preds.shape[1] > 1:
                    raw_preds = raw_preds[:, 0]
                signals = _causal_expanding_signals(raw_preds, quantile=0.50)

        add_log(f"[Post-Backtest] Generated {len(signals)} signals. BUY signals: {sum(signals)} ({sum(signals)/max(1,len(signals))*100:.1f}%)")
        return signals

    except Exception as e:
        add_log(f"[Post-Backtest] Signal generation failed: {e}")
        return None


def _build_ohlcv_slice(df: pd.DataFrame, n_signals: int, add_log: Callable) -> Optional[pd.DataFrame]:
    """
    Build a Backtrader-compatible OHLCV DataFrame from the training df.
    Falls back to a close-price-only proxy if OHLCV columns are missing.
    """
    # Lowercase column lookup
    col_map = {c.lower(): c for c in df.columns}

    has_ohlcv = all(k in col_map for k in ['open', 'high', 'low', 'close', 'volume'])

    if has_ohlcv:
        ohlcv = df[[col_map['open'], col_map['high'], col_map['low'],
                    col_map['close'], col_map['volume']]].copy()
        ohlcv.columns = ['open', 'high', 'low', 'close', 'volume']
    else:
        # Proxy: prefer continuous L2 mid/microprice or Close over sparse trade_price
        if 'close' in col_map:
            prices = pd.to_numeric(df[col_map['close']], errors='coerce').values.astype(float)
        elif 'microprice' in col_map:
            prices = pd.to_numeric(df[col_map['microprice']], errors='coerce').values.astype(float)
        elif 'bid_price_1' in col_map and 'ask_price_1' in col_map:
            b1 = pd.to_numeric(df[col_map['bid_price_1']], errors='coerce').values.astype(float)
            a1 = pd.to_numeric(df[col_map['ask_price_1']], errors='coerce').values.astype(float)
            prices = (b1 + a1) / 2.0
        else:
            price_col = (
                col_map.get('trade_price')
                or col_map.get('mid_price')
                or col_map.get('price')
                or col_map.get('last_price')
            )
            if not price_col:
                add_log("[Post-Backtest] No price column found for backtest DataFrame.")
                return None
            prices = pd.to_numeric(df[price_col], errors='coerce').values.astype(float)

        if np.any(~np.isfinite(prices)) or np.any(prices <= 0):
            s = pd.Series(prices).replace([np.inf, -np.inf], np.nan).where(lambda x: x > 0).ffill().bfill()
            vals = s.values.astype(float)
            min_v = float(np.nanmin(vals)) if len(vals) > 0 and not np.isnan(vals).all() else 0.0
            if not np.isfinite(min_v) or min_v <= 0:
                vals = np.nan_to_num(vals, nan=100.0) - min(0.0, min_v if np.isfinite(min_v) else 0.0) + 100.0
            prices = vals

        ohlcv = pd.DataFrame({
            'open':   prices,
            'high':   prices * 1.001,
            'low':    prices * 0.999,
            'close':  prices,
            'volume': np.ones(len(prices)) * 1000.0
        }, index=df.index)

    # Take last n_signals rows (test portion)
    ohlcv = ohlcv.tail(n_signals).copy()
    
    # Ensure strictly increasing DatetimeIndex with >=1s spacing so Backtrader date2num never collides
    use_synthetic_index = False
    if isinstance(ohlcv.index, pd.RangeIndex) or pd.api.types.is_integer_dtype(ohlcv.index) or pd.api.types.is_float_dtype(ohlcv.index):
        use_synthetic_index = True
    elif not isinstance(ohlcv.index, pd.DatetimeIndex):
        try:
            parsed_idx = pd.to_datetime(ohlcv.index)
            if parsed_idx.max().year <= 1971:
                use_synthetic_index = True
            else:
                ohlcv.index = parsed_idx
        except Exception:
            use_synthetic_index = True

    if not use_synthetic_index and isinstance(ohlcv.index, pd.DatetimeIndex) and len(ohlcv) > 1:
        span_sec = (ohlcv.index.max() - ohlcv.index.min()).total_seconds()
        if span_sec < len(ohlcv) or ohlcv.index.duplicated().any():
            use_synthetic_index = True

    if use_synthetic_index:
        ohlcv.index = pd.date_range(start='2024-01-01', periods=len(ohlcv), freq='1min')

    ohlcv = ohlcv.dropna()
    add_log(f"[Post-Backtest] OHLCV slice prepared: {len(ohlcv)} rows.")
    return ohlcv


def _run_backtrader(test_df: pd.DataFrame, signals: list, initial_balance: float,
                    commission: float, stop_loss: float, take_profit: float,
                    add_log: Callable) -> Optional[dict]:
    """Run Backtrader with MLSignalStrategy and return summarised results."""
    try:
        from app.strategies.ml_signal_strategy import MLSignalStrategy
        from app.services.backtest_engine import FractionalPercentSizer

        cerebro = bt.Cerebro()
        data_feed = bt.feeds.PandasData(dataname=test_df)
        cerebro.adddata(data_feed)

        cerebro.addstrategy(
            MLSignalStrategy,
            signals=signals,
            stop_loss=stop_loss,
            take_profit=take_profit
        )

        cerebro.broker.setcash(initial_balance)
        cerebro.broker.setcommission(
            commission=commission,
            commtype=bt.CommInfoBase.COMM_PERC,
            stocklike=True
        )
        cerebro.addsizer(FractionalPercentSizer, percents=90)
        cerebro.addanalyzer(bt.analyzers.TradeAnalyzer, _name="trades")
        cerebro.addanalyzer(bt.analyzers.DrawDown, _name="drawdown")

        start_value = cerebro.broker.getvalue()
        results = cerebro.run()
        end_value = cerebro.broker.getvalue()

        strat = results[0]
        trade_analysis = strat.analyzers.trades.get_analysis()
        dd_analysis    = strat.analyzers.drawdown.get_analysis()

        profit_pct = round((end_value - start_value) / start_value * 100, 2)

        total_closed = trade_analysis.get('total', {}).get('closed', 0)
        won_trades   = trade_analysis.get('won', {}).get('total', 0)
        win_rate     = round(won_trades / total_closed * 100, 2) if total_closed > 0 else 0.0
        max_dd       = round(dd_analysis.get('max', {}).get('drawdown', 0), 2)

        # ── Mathematical Tools: Kelly Criterion & Monte Carlo ──
        avg_win = trade_analysis.get('won', {}).get('pnl', {}).get('average', 0)
        avg_loss = abs(trade_analysis.get('lost', {}).get('pnl', {}).get('average', 0.0001))
        
        W = win_rate / 100.0
        R = avg_win / avg_loss if avg_loss > 0 else 1.0
        
        kelly_pct = W - ((1 - W) / R) if R > 0 else 0.0
        kelly_pct = max(0.0, round(kelly_pct * 100, 2))
        
        # Parametric Monte Carlo (1000 paths)
        simulations = 1000
        ruin_count = 0
        mc_drawdowns = []
        
        if total_closed > 0:
            for _ in range(simulations):
                outcomes = np.random.choice([1, 0], size=total_closed, p=[W, 1-W])
                pnls = np.where(outcomes == 1, avg_win, -avg_loss)
                cumulative = np.cumsum(pnls)
                
                peak = np.maximum.accumulate(cumulative)
                drawdowns = peak - cumulative
                max_dd_path = np.max(drawdowns) if len(drawdowns) > 0 else 0
                mc_drawdowns.append(max_dd_path)
                
                if np.any(cumulative <= -initial_balance * 0.5):
                    ruin_count += 1
                    
        monte_carlo_var_95 = round((np.percentile(mc_drawdowns, 95) / initial_balance) * 100, 2) if mc_drawdowns else 0.0
        risk_of_ruin = round((ruin_count / simulations) * 100, 2)

        add_log(f"[Post-Backtest] ✅ Profit: {profit_pct:+.2f}% | Win Rate: {win_rate:.1f}% | Kelly: {kelly_pct}% | Trades: {total_closed}")

        return {
            "initial_balance": initial_balance,
            "final_value":     round(end_value, 2),
            "profit_pct":      profit_pct,
            "win_rate":        win_rate,
            "max_drawdown":    max_dd,
            "total_trades":    total_closed,
            "commission":      commission,
            "stop_loss":       stop_loss,
            "take_profit":     take_profit,
            "kelly_pct":       kelly_pct,
            "monte_carlo_var": monte_carlo_var_95,
            "risk_of_ruin":    risk_of_ruin
        }

    except Exception as e:
        add_log(f"[Post-Backtest] Backtrader run failed: {e}")
        add_log(traceback.format_exc())
        return None

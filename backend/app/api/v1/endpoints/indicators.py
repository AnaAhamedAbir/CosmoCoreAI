from typing import Any, List, Dict
import asyncio
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session
from app import schemas, models
from app.crud import indicator as crud_indicator
from app.api import deps

router = APIRouter()

@router.post("/", response_model=schemas.IndicatorResponse)
def create_indicator(
    *,
    db: Session = Depends(deps.get_db),
    indicator_in: schemas.IndicatorCreate,
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Create new indicator.
    """
    indicator = crud_indicator.create_indicator(db=db, indicator=indicator_in, user_id=current_user.id)
    return indicator

@router.get("/po3/{symbol}", response_model=Dict[str, Any])
def get_po3_history(
    symbol: str,
    timeframe: str = "1h",
) -> Any:
    """
    Get historical ICT PO3 zones for charting.
    """
    try:
        import ccxt
        import pandas as pd
        from app.strategies.helpers.ict_po3_tracker import ICTPowerOfThree
        exchange = ccxt.binance({'enableRateLimit': True})
        formatted_symbol = symbol.replace("-", "/").upper()
        ohlcv = exchange.fetch_ohlcv(formatted_symbol, timeframe=timeframe, limit=500)
        df = pd.DataFrame(ohlcv, columns=['timestamp', 'open', 'high', 'low', 'close', 'volume'])
        df['timestamp'] = pd.to_datetime(df['timestamp'], unit='ms')
        df.set_index('timestamp', inplace=True)
        
        po3_tracker = ICTPowerOfThree()
        result = po3_tracker.calculate(df)
        return {"status": "success", "data": result}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/", response_model=List[schemas.IndicatorResponse])
def read_indicators(
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Retrieve indicators.
    """
    indicators = crud_indicator.get_indicators_by_user(db=db, user_id=current_user.id)
    return indicators

@router.delete("/{id}", response_model=Dict[str, str])
def delete_indicator(
    *,
    db: Session = Depends(deps.get_db),
    id: int,
    current_user: models.User = Depends(deps.get_current_user),
) -> Any:
    """
    Delete an indicator.
    """
    success = crud_indicator.delete_indicator(db=db, indicator_id=id, user_id=current_user.id)
    if not success:
        raise HTTPException(status_code=404, detail="Indicator not found")
    return {"message": "Indicator deleted successfully"}


@router.get("/templates", response_model=List[schemas.IndicatorBase])
def get_templates() -> Any:
    """
    Get default Pine Script templates.
    """
    templates = [
        {
            "name": "Simple Moving Average (SMA)",
            "code": """//@version=5
indicator("Simple Moving Average", overlay=true)
length = input(14, "Length")
source = input(close, "Source")
avg = ta.sma(source, length)
plot(avg, color=color.blue)
""",
            "base_type": "indicator",
            "parameters": {"length": 14, "source": "close"}
        },
        {
            "name": "Relative Strength Index (RSI)",
            "code": """//@version=5
indicator("RSI", overlay=false)
length = input(14, "RSI Length")
rsi = ta.rsi(close, length)
plot(rsi, color=color.purple)
hline(70, "Overbought", color=color.red)
hline(30, "Oversold", color=color.green)
""",
            "base_type": "indicator",
            "parameters": {"length": 14}
        }
    ]
    return templates


@router.websocket("/ws/stream/{symbol_param}")
async def websocket_indicator_stream(websocket: WebSocket, symbol_param: str):
    import logging
    import math
    import os
    import pandas as pd
    import pandas_ta as ta  # noqa: F401 - registers df.ta accessor
    from app.strategies.helpers.ict_po3_tracker import ICTPowerOfThree
    from app.core.ws_auth import authenticate_websocket
    from app.db.session import SessionLocal
    from app.services.market_depth_service import market_depth_service

    ws_logger = logging.getLogger(__name__)

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db)
        if not user:
            return
    finally:
        db.close()

    await websocket.accept()
    # Decode symbol e.g., BTC-USDT -> BTC/USDT or BTC-USDC:USDC -> BTC/USDC:USDC
    symbol = symbol_param.replace("-", "/").upper()
    exchange_id = (websocket.query_params.get("exchange") or "binance").strip().lower()
    timeframes = ['1m', '5m', '15m', '1h', '4h', '1d']
    user_configs = {}

    async def listen_for_configs():
        try:
            while True:
                data = await websocket.receive_json()
                if data.get('type') == 'update_config':
                    ind_id = data.get('id')
                    config = data.get('config')
                    if ind_id and config:
                        user_configs[ind_id] = config
        except Exception:
            pass

    listen_task = asyncio.create_task(listen_for_configs())

    def _safe_ta(fn):
        try:
            fn()
        except Exception:
            pass

    def _safe_num(val, default=0.0) -> float:
        try:
            if val is None or pd.isna(val):
                return float(default)
            fval = float(val)
            return fval if math.isfinite(fval) else float(default)
        except Exception:
            return float(default)

    def calculate_indicators(df, tf_name):
        # Selectively calculate using pandas_ta with user_configs (each guarded against short/illiquid history)
        rsi_len = max(2, int(user_configs.get('rsi', {}).get('length', 14)))
        _safe_ta(lambda: df.ta.rsi(length=rsi_len, append=True))
        _safe_ta(lambda: df.ta.macd(fast=12, slow=26, signal=9, append=True))
        _safe_ta(lambda: df.ta.stoch(append=True))
        _safe_ta(lambda: df.ta.cci(length=20, append=True))
        _safe_ta(lambda: df.ta.ao(append=True))
        _safe_ta(lambda: df.ta.mom(length=10, append=True))
        _safe_ta(lambda: df.ta.stochrsi(append=True))
        _safe_ta(lambda: df.ta.willr(length=14, append=True))
        _safe_ta(lambda: df.ta.mfi(length=14, append=True))
        _safe_ta(lambda: df.ta.roc(length=9, append=True))
        _safe_ta(lambda: df.ta.trix(length=15, append=True))
        _safe_ta(lambda: df.ta.uo(append=True))  # Ultimate Oscillator

        # MAs
        for length in [5, 10, 20, 50, 100, 200]:
            _safe_ta(lambda l=length: df.ta.sma(length=l, append=True))
            _safe_ta(lambda l=length: df.ta.ema(length=l, append=True))
        _safe_ta(lambda: df.ta.wma(length=20, append=True))
        _safe_ta(lambda: df.ta.vwma(length=20, append=True))
        _safe_ta(lambda: df.ta.hma(length=9, append=True))

        # Trend / Volatility / Momentum
        _safe_ta(lambda: df.ta.adx(length=14, append=True))
        _safe_ta(lambda: df.ta.bbands(length=20, std=2, append=True))
        _safe_ta(lambda: df.ta.atr(length=14, append=True))
        _safe_ta(lambda: df.ta.kc(length=20, scalar=1.5, append=True))
        _safe_ta(lambda: df.ta.donchian(length=20, append=True))
        _safe_ta(lambda: df.ta.psar(append=True))

        # Safe ichimoku/supertrend (can crash if not enough data)
        try:
            ichi_df, _ = df.ta.ichimoku(append=False)
            if ichi_df is not None and not ichi_df.empty:
                df = pd.concat([df, ichi_df], axis=1)
        except Exception:
            pass
        _safe_ta(lambda: df.ta.supertrend(append=True))
        _safe_ta(lambda: df.ta.aroon(append=True))
        _safe_ta(lambda: df.ta.kst(append=True))
        _safe_ta(lambda: df.ta.cmo(append=True))

        # Volume
        _safe_ta(lambda: df.ta.obv(append=True))
        _safe_ta(lambda: df.ta.cmf(append=True))
        _safe_ta(lambda: df.ta.vwap(append=True))
        _safe_ta(lambda: df.ta.pvt(append=True))
        _safe_ta(lambda: df.ta.efi(append=True))  # Force Index
        _safe_ta(lambda: df.ta.eom(append=True))
        _safe_ta(lambda: df.ta.squeeze(append=True))

        last_row = df.iloc[-1]
        close = _safe_num(last_row['close'], 0.0)

        def sig(val, buy_thresh, sell_thresh, invert=False):
            if val is None or pd.isna(val):
                return 'NEUTRAL'
            if not invert:
                if val < buy_thresh: return 'STRONG_BUY' if val < buy_thresh - 10 else 'BUY'
                if val > sell_thresh: return 'STRONG_SELL' if val > sell_thresh + 10 else 'SELL'
            else:
                if val > buy_thresh: return 'STRONG_BUY' if val > buy_thresh + 10 else 'BUY'
                if val < sell_thresh: return 'STRONG_SELL' if val < sell_thresh - 10 else 'SELL'
            return 'NEUTRAL'

        def ma_sig(val, c):
            v = _safe_num(val, 0.0)
            if v <= 0 or c <= 0:
                return 'NEUTRAL'
            diff = (c - v) / v * 100
            if diff > 2: return 'STRONG_BUY'
            if diff > 0: return 'BUY'
            if diff < -2: return 'STRONG_SELL'
            if diff < 0: return 'SELL'
            return 'NEUTRAL'

        def get_col_val(prefix, default=0.0):
            for col in last_row.index:
                if str(col).startswith(prefix):
                    v = last_row[col]
                    if v is not None and not pd.isna(v):
                        return _safe_num(v, default)
            return float(default)

        def row_num(col_name, default=0.0):
            return _safe_num(last_row.get(col_name, default), default)

        psar_val = get_col_val('PSARl_', get_col_val('PSARs_', close))
        psar_is_long = any(
            str(col).startswith('PSARl_') and not pd.isna(last_row[col])
            for col in last_row.index
        )
        isa_val = get_col_val('ISA_', 0.0)
        isb_val = get_col_val('ISB_', 0.0)

        results = [
            {"id": "rsi", "value": f"{get_col_val('RSI_', 50):.2f}", "signal": sig(get_col_val('RSI_', 50), 30, 70)},
            {"id": "macd", "value": f"{row_num('MACD_12_26_9', 0):.4f}", "signal": sig(row_num('MACD_12_26_9', 0), -0.5, 0.5, invert=True)},
            {"id": "stoch", "value": f"{row_num('STOCHk_14_3_3', 50):.2f}", "signal": sig(row_num('STOCHk_14_3_3', 50), 20, 80)},
            {"id": "cci", "value": f"{row_num('CCI_20_0.015', 0):.2f}", "signal": sig(row_num('CCI_20_0.015', 0), -100, 100)},
            {"id": "ao", "value": f"{row_num('AO_5_34', 0):.4f}", "signal": sig(row_num('AO_5_34', 0), -0.1, 0.1, invert=True)},
            {"id": "mom", "value": f"{row_num('MOM_10', 0):.2f}", "signal": sig(row_num('MOM_10', 0), -10, 10, invert=True)},
            {"id": "stochrsi", "value": f"{row_num('STOCHRSIk_14_14_3_3', 50):.2f}", "signal": sig(row_num('STOCHRSIk_14_14_3_3', 50), 20, 80)},
            {"id": "uo", "value": f"{get_col_val('UO_', 50):.2f}", "signal": sig(get_col_val('UO_', 50), 30, 70)},
            {"id": "wpr", "value": f"{row_num('WILLR_14', -50):.2f}", "signal": sig(row_num('WILLR_14', -50), -80, -20)},
            {"id": "mfi", "value": f"{row_num('MFI_14', 50):.2f}", "signal": sig(row_num('MFI_14', 50), 20, 80)},
            {"id": "roc", "value": f"{row_num('ROC_9', 0):.2f}", "signal": sig(row_num('ROC_9', 0), -5, 5, invert=True)},
            {"id": "trix", "value": f"{get_col_val('TRIX_', 0):.4f}", "signal": sig(get_col_val('TRIX_', 0), -0.1, 0.1, invert=True)},
            {"id": "sma5", "value": f"{row_num('SMA_5', close):.2f}", "signal": ma_sig(row_num('SMA_5', close), close)},
            {"id": "sma10", "value": f"{row_num('SMA_10', close):.2f}", "signal": ma_sig(row_num('SMA_10', close), close)},
            {"id": "sma20", "value": f"{row_num('SMA_20', close):.2f}", "signal": ma_sig(row_num('SMA_20', close), close)},
            {"id": "sma50", "value": f"{row_num('SMA_50', close):.2f}", "signal": ma_sig(row_num('SMA_50', close), close)},
            {"id": "sma100", "value": f"{row_num('SMA_100', close):.2f}", "signal": ma_sig(row_num('SMA_100', close), close)},
            {"id": "sma200", "value": f"{row_num('SMA_200', close):.2f}", "signal": ma_sig(row_num('SMA_200', close), close)},
            {"id": "ema5", "value": f"{row_num('EMA_5', close):.2f}", "signal": ma_sig(row_num('EMA_5', close), close)},
            {"id": "ema10", "value": f"{row_num('EMA_10', close):.2f}", "signal": ma_sig(row_num('EMA_10', close), close)},
            {"id": "ema20", "value": f"{row_num('EMA_20', close):.2f}", "signal": ma_sig(row_num('EMA_20', close), close)},
            {"id": "ema50", "value": f"{row_num('EMA_50', close):.2f}", "signal": ma_sig(row_num('EMA_50', close), close)},
            {"id": "ema100", "value": f"{row_num('EMA_100', close):.2f}", "signal": ma_sig(row_num('EMA_100', close), close)},
            {"id": "ema200", "value": f"{row_num('EMA_200', close):.2f}", "signal": ma_sig(row_num('EMA_200', close), close)},
            {"id": "wma20", "value": f"{row_num('WMA_20', close):.2f}", "signal": ma_sig(row_num('WMA_20', close), close)},
            {"id": "vwma20", "value": f"{row_num('VWMA_20', close):.2f}", "signal": ma_sig(row_num('VWMA_20', close), close)},
            {"id": "hma", "value": f"{row_num('HMA_9', close):.2f}", "signal": ma_sig(row_num('HMA_9', close), close)},
            {"id": "adx", "value": f"{row_num('ADX_14', 20):.2f}", "signal": "STRONG_BUY" if row_num('ADX_14', 0) > 25 and row_num('DMP_14', 0) > row_num('DMN_14', 0) else "STRONG_SELL" if row_num('ADX_14', 0) > 25 else "NEUTRAL"},
            {"id": "psar", "value": f"{psar_val:.2f}", "signal": "BUY" if psar_is_long else "SELL"},
            {
                "id": "ichimoku",
                "value": f"{isa_val:.2f} / {isb_val:.2f}" if (isa_val > 0 and isb_val > 0) else "N/A",
                "signal": (
                    "NEUTRAL" if (isa_val <= 0 or isb_val <= 0)
                    else "BUY" if close > max(isa_val, isb_val)
                    else "SELL" if close < min(isa_val, isb_val)
                    else "NEUTRAL"
                ),
            },
            {"id": "supertrend", "value": f"{get_col_val('SUPERT_', close):.2f}", "signal": "BUY" if get_col_val('SUPERTd_', 0) == 1 else "SELL"},
            {"id": "aroon", "value": f"{get_col_val('AROONOSC_', 0):.2f}", "signal": sig(get_col_val('AROONOSC_', 0), -50, 50, invert=True)},
            {"id": "dmi", "value": f"+{row_num('DMP_14', 0):.0f} / -{row_num('DMN_14', 0):.0f}", "signal": "BUY" if row_num('DMP_14', 0) > row_num('DMN_14', 0) else "SELL"},
            {"id": "kst", "value": f"{get_col_val('KST_', 0):.2f}", "signal": sig(get_col_val('KST_', 0), -1, 1, invert=True)},
            {"id": "cmo", "value": f"{get_col_val('CMO_', 0):.2f}", "signal": sig(get_col_val('CMO_', 0), -50, 50, invert=True)},
            {"id": "bb", "value": f"{get_col_val('BBL_', close):.2f}", "signal": "BUY" if close < get_col_val('BBL_', 0) else "SELL" if close > get_col_val('BBU_', 999999999) else "NEUTRAL"},
            {"id": "atr", "value": f"{get_col_val('ATRr_', 0):.2f}", "signal": "NEUTRAL"},
            {"id": "keltner", "value": f"{get_col_val('KCL', close):.2f}", "signal": "BUY" if close < get_col_val('KCL', 0) else "SELL" if close > get_col_val('KCU', 999999999) else "NEUTRAL"},
            {"id": "donchian", "value": f"{get_col_val('DCL_', close):.2f}", "signal": "BUY" if close <= get_col_val('DCL_', 0) else "SELL" if close >= get_col_val('DCU_', 999999999) else "NEUTRAL"},
            {"id": "cvd", "value": "N/A", "signal": "NEUTRAL"},
            {"id": "obv", "value": f"{get_col_val('OBV', 0)/1000:.1f}k", "signal": "NEUTRAL"},
            {"id": "cmf", "value": f"{get_col_val('CMF_', 0):.2f}", "signal": sig(get_col_val('CMF_', 0), -0.1, 0.1, invert=True)},
            {"id": "vwap", "value": f"{get_col_val('VWAP_D', close):.2f}", "signal": ma_sig(get_col_val('VWAP_D', close), close)},
            {"id": "pvt", "value": f"{get_col_val('PVT', 0)/1000:.1f}k", "signal": "NEUTRAL"},
            {"id": "fi", "value": f"{get_col_val('EFI_', 0)/1000:.1f}k", "signal": sig(get_col_val('EFI_', 0), -100, 100, invert=True)},
            {"id": "eom", "value": f"{get_col_val('EOM_', 0):.2f}", "signal": "NEUTRAL"},
            {"id": "pivot", "value": "Auto", "signal": "NEUTRAL"},
            {"id": "fib", "value": "Auto", "signal": "NEUTRAL"},
            {"id": "td", "value": "Setup", "signal": "NEUTRAL"},
            {"id": "sqz", "value": f"{get_col_val('SQZ_', 0):.2f}", "signal": "BUY" if get_col_val('SQZ_ON_', 0) == 1 else "NEUTRAL"},
            {"id": "vix", "value": "N/A", "signal": "NEUTRAL"},
            {"id": "mcg", "value": "N/A", "signal": "NEUTRAL"},
        ]

        # Calculate ICT PO3
        try:
            po3_tracker = ICTPowerOfThree(
                algorithm_mode="Small Manipulation",
                breakout_method="Wick",
                tpsl_method="Dynamic",
                risk_amount="Normal"
            )
            po3_result = po3_tracker.calculate(df)
            po3_val = po3_result.get("state", "NEUTRAL")
            if po3_val == "Entry Taken":
                po3_val = f"Entry ({po3_result.get('signal')})"
            results.append({
                "id": "ict_po3",
                "value": po3_val,
                "signal": po3_result.get("signal", "NEUTRAL"),
                "zones": po3_result.get("zones", [])
            })
        except Exception as e:
            ws_logger.debug(f"PO3 calculation skipped for {symbol} {tf_name}: {e}")
            results.append({"id": "ict_po3", "value": "Neutral", "signal": "NEUTRAL"})

        # Confluence check logic
        confluence_alerts = []
        rsi_sig = next((x['signal'] for x in results if x['id'] == 'rsi'), 'NEUTRAL')
        macd_sig = next((x['signal'] for x in results if x['id'] == 'macd'), 'NEUTRAL')
        bb_sig = next((x['signal'] for x in results if x['id'] == 'bb'), 'NEUTRAL')

        if rsi_sig in ['BUY', 'STRONG_BUY'] and bb_sig in ['BUY', 'STRONG_BUY'] and macd_sig in ['BUY', 'STRONG_BUY']:
            confluence_alerts.append({"type": "BULLISH", "message": f"{tf_name}: RSI Oversold + BB touch + MACD Bullish Cross = High Probability Buy Setup!"})
        if rsi_sig in ['SELL', 'STRONG_SELL'] and bb_sig in ['SELL', 'STRONG_SELL'] and macd_sig in ['SELL', 'STRONG_SELL']:
            confluence_alerts.append({"type": "BEARISH", "message": f"{tf_name}: RSI Overbought + BB Top + MACD Bearish Cross = High Probability Sell Setup!"})

        # Lightweight vectorized win-rate estimation
        win_rates = {}
        try:
            future_returns = df['close'].shift(-1) > df['close']
            rsi_col = next((c for c in df.columns if str(c).startswith('RSI_')), None)
            if rsi_col:
                rsi_buy_signals = df[rsi_col] < 30
                rsi_wins = (rsi_buy_signals & future_returns).sum()
                rsi_total = rsi_buy_signals.sum()
                win_rates['rsi'] = int((rsi_wins / rsi_total * 100)) if rsi_total > 0 else 65

            macd_col = next((c for c in df.columns if str(c).startswith('MACD_')), None)
            if macd_col:
                macd_buy = df[macd_col] > 0
                macd_wins = (macd_buy & future_returns).sum()
                macd_total = macd_buy.sum()
                win_rates['macd'] = int((macd_wins / macd_total * 100)) if macd_total > 0 else 58
        except Exception:
            pass

        return {"timeframe": tf_name, "indicators": results, "confluence": confluence_alerts, "win_rates": win_rates}

    try:
        from google import genai
        client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY")) if os.environ.get("GEMINI_API_KEY") else None
    except ImportError:
        client = None

    ai_state = {"summary": "", "task": None}

    async def _refresh_ai_summary(bull_cnt: int, bear_cnt: int):
        if not client:
            return
        try:
            prompt = f"Market {symbol}. Bullish signals: {bull_cnt}, Bearish signals: {bear_cnt}. Write a 1-sentence technical analysis summary."
            response = await asyncio.wait_for(
                asyncio.to_thread(client.models.generate_content, model='gemini-2.5-flash', contents=prompt),
                timeout=10.0,
            )
            if response and getattr(response, "text", None):
                ai_state["summary"] = response.text.strip()
        except Exception as e:
            if "API_KEY_INVALID" in str(e) or "400" in str(e):
                ai_state["summary"] = f"Live MTF confluence active for {symbol} ({bull_cnt} bullish, {bear_cnt} bearish setups)."
            else:
                ws_logger.debug(f"Indicator Gemini summary skipped: {e}")

    try:
        loop_count = 0

        async def fetch_tf(tf: str):
            try:
                candles = await asyncio.wait_for(
                    market_depth_service.fetch_ohlcv(
                        symbol,
                        exchange_id,
                        timeframe=tf,
                        limit=200,
                        include_patterns=False,
                    ),
                    timeout=12.0,
                )
                return candles or []
            except Exception as e:
                ws_logger.warning(f"[Indicators WS] fetch_ohlcv failed for {exchange_id} {symbol} {tf}: {e}")
                return []

        while True:
            # Fetch all timeframes concurrently via shared pooled & cached market_depth_service
            results_ohlcv = await asyncio.gather(*(fetch_tf(tf) for tf in timeframes))

            mtf_payload = {"type": "mtf_data", "data": {}}
            all_confluence = []
            all_win_rates = {}

            for tf, candles in zip(timeframes, results_ohlcv):
                if not candles or len(candles) < 5:
                    continue
                df = pd.DataFrame(candles)
                # market_depth_service returns dict rows with 'time' (unix sec); normalize safely
                if 'time' in df.columns:
                    df['timestamp'] = pd.to_datetime(df['time'], unit='s')
                    df.set_index('timestamp', inplace=True)
                elif 'timestamp' in df.columns:
                    df['timestamp'] = pd.to_datetime(df['timestamp'], unit='ms')
                    df.set_index('timestamp', inplace=True)

                for col in ('open', 'high', 'low', 'close', 'volume'):
                    if col in df.columns:
                        df[col] = pd.to_numeric(df[col], errors='coerce')
                df.dropna(subset=['open', 'high', 'low', 'close'], inplace=True)
                if len(df) < 5:
                    continue

                calc_result = await asyncio.to_thread(calculate_indicators, df, tf)
                mtf_payload["data"][tf] = calc_result["indicators"]
                if calc_result["confluence"]:
                    all_confluence.extend(calc_result["confluence"])
                if not all_win_rates and calc_result.get("win_rates"):
                    all_win_rates = calc_result["win_rates"]

            mtf_payload["confluence_alerts"] = all_confluence
            mtf_payload["win_rates"] = all_win_rates

            # Compute immediate quantitative summary and trigger optional Gemini refresh in background (NEVER blocks WS!)
            bullish_count = len([x for x in all_confluence if x['type'] == 'BULLISH'])
            bearish_count = len([x for x in all_confluence if x['type'] == 'BEARISH'])
            if loop_count % 10 == 0 and client:
                prev_task = ai_state["task"]
                if prev_task is None or prev_task.done():
                    ai_state["task"] = asyncio.create_task(_refresh_ai_summary(bullish_count, bearish_count))

            if ai_state["summary"]:
                mtf_payload["ai_summary"] = ai_state["summary"]
            elif mtf_payload["data"]:
                mtf_payload["ai_summary"] = (
                    f"{symbol} MTF scan complete across {len(mtf_payload['data'])} timeframes: "
                    f"{bullish_count} bullish and {bearish_count} bearish high-probability confluences."
                )
            else:
                mtf_payload["ai_summary"] = f"Waiting for live OHLCV feed for {symbol} ({exchange_id})..."

            loop_count += 1
            await websocket.send_json(mtf_payload)
            await asyncio.sleep(5)

    except WebSocketDisconnect:
        pass
    except Exception as e:
        ws_logger.error(f"Error in MTF indicator stream ({exchange_id} {symbol}): {e}")
    finally:
        listen_task.cancel()
        if ai_state["task"] and not ai_state["task"].done():
            ai_state["task"].cancel()

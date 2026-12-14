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
    import os
    import pandas as pd
    from app.core.ws_auth import authenticate_websocket
    from app.db.session import SessionLocal
    from app.services.market_depth_service import market_depth_service
    from app.services.ta_intelligence_engine import (
        analyze_timeframe,
        build_mtf_intelligence_payload,
        generate_gemini_briefing,
    )

    ws_logger = logging.getLogger(__name__)

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db)
        if not user:
            return
    finally:
        db.close()

    from starlette.websockets import WebSocketState

    await websocket.accept()
    # Decode symbol e.g., BTC-USDT -> BTC/USDT or BTC-USDC:USDC -> BTC/USDC:USDC
    symbol = symbol_param.replace("-", "/").upper()
    exchange_id = (websocket.query_params.get("exchange") or "binance").strip().lower()
    timeframes = ['1m', '5m', '15m', '1h', '4h', '1d']
    user_configs: Dict[str, Any] = {}
    disconnected = asyncio.Event()

    def _is_connected() -> bool:
        return (
            not disconnected.is_set()
            and websocket.client_state == WebSocketState.CONNECTED
            and websocket.application_state == WebSocketState.CONNECTED
        )

    async def listen_for_configs():
        try:
            while not disconnected.is_set():
                data = await websocket.receive_json()
                if data.get('type') == 'update_config':
                    ind_id = data.get('id')
                    config = data.get('config')
                    if isinstance(ind_id, str) and ind_id and isinstance(config, dict):
                        user_configs[ind_id] = config
        except (WebSocketDisconnect, RuntimeError, Exception):
            disconnected.set()

    listen_task = asyncio.create_task(listen_for_configs())

    try:
        from google import genai
        client = genai.Client(api_key=os.environ.get("GEMINI_API_KEY")) if os.environ.get("GEMINI_API_KEY") else None
    except ImportError:
        client = None

    ai_state: Dict[str, Any] = {"override": None, "task": None}

    async def _refresh_gemini_briefing(snapshot_payload: Dict[str, Any]):
        if not client:
            return
        try:
            enriched = await generate_gemini_briefing(client, snapshot_payload, timeout_seconds=10.0)
            if enriched:
                ai_state["override"] = enriched
        except Exception as e:
            ws_logger.debug(f"Indicator Gemini briefing skipped for {symbol}: {e}")

    def _candles_to_df(candles: List[Dict[str, Any]]) -> Any:
        if not candles or len(candles) < 5:
            return None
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
        return df if len(df) >= 5 else None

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

        while _is_connected():
            # Fetch all timeframes concurrently via shared pooled & cached market_depth_service
            results_ohlcv = await asyncio.gather(*(fetch_tf(tf) for tf in timeframes))
            if not _is_connected():
                break

            # Prepare DataFrames and compute indicators concurrently across timeframes
            valid_tfs = []
            compute_coros = []
            config_snapshot = dict(user_configs)
            for tf, candles in zip(timeframes, results_ohlcv):
                df = _candles_to_df(candles)
                if df is not None:
                    valid_tfs.append(tf)
                    compute_coros.append(
                        asyncio.to_thread(analyze_timeframe, df, tf, config_snapshot, symbol)
                    )

            tf_results: Dict[str, Dict[str, Any]] = {}
            if compute_coros:
                computed = await asyncio.gather(*compute_coros, return_exceptions=True)
                if not _is_connected():
                    break
                for tf, res in zip(valid_tfs, computed):
                    if isinstance(res, Exception):
                        ws_logger.warning(f"[Indicators WS] TA calculation failed for {symbol} {tf}: {res}")
                        continue
                    tf_results[tf] = res

            mtf_payload = build_mtf_intelligence_payload(
                symbol=symbol,
                exchange=exchange_id,
                tf_results=tf_results,
                ai_override=ai_state["override"],
            )

            # Optionally enrich ai_briefing asynchronously via Gemini (NEVER blocks WS!)
            if loop_count % 10 == 0 and client and mtf_payload.get("data") and _is_connected():
                prev_task = ai_state["task"]
                if prev_task is None or prev_task.done():
                    ai_state["task"] = asyncio.create_task(_refresh_gemini_briefing(mtf_payload))

            if not _is_connected():
                break

            loop_count += 1
            try:
                await websocket.send_json(mtf_payload)
            except (WebSocketDisconnect, RuntimeError):
                disconnected.set()
                break

            try:
                await asyncio.wait_for(disconnected.wait(), timeout=5.0)
                break
            except asyncio.TimeoutError:
                pass

    except WebSocketDisconnect:
        pass
    except RuntimeError as e:
        err_msg = str(e).lower()
        if "websocket.close" in err_msg or "response already completed" in err_msg or "disconnect" in err_msg:
            ws_logger.debug(f"MTF indicator stream closed cleanly ({exchange_id} {symbol})")
        else:
            ws_logger.error(f"Error in MTF indicator stream ({exchange_id} {symbol}): {e}")
    except Exception as e:
        ws_logger.error(f"Error in MTF indicator stream ({exchange_id} {symbol}): {e}")
    finally:
        disconnected.set()
        listen_task.cancel()
        if ai_state["task"] and not ai_state["task"].done():
            ai_state["task"].cancel()

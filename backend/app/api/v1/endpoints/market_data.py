from fastapi import APIRouter, Depends, HTTPException, File, Query, UploadFile, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session
from typing import List, Optional
import asyncio
import os

from app import models
from app.api import deps
from app.core.rate_limiter import rate_limit_by_ip
from app.core.storage_isolation import (
    ensure_within_directory,
    get_user_scoped_dir,
    sanitize_filename,
)
from app.services.ccxt_service import CcxtService

router = APIRouter()

DATA_FEED_DIR = "app/data_feeds"
os.makedirs(DATA_FEED_DIR, exist_ok=True)
MAX_DATA_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB per uploaded CSV/Parquet file


class MarketServiceProxy:
    def __init__(self):
        self._instance = None

    def __getattr__(self, name):
        if self._instance is None:
            from app.services.market_service import MarketService
            self._instance = MarketService()
        return getattr(self._instance, name)


market_service = MarketServiceProxy()


def _validate_exchange(exchange_id: str) -> str:
    norm = CcxtService.normalize_exchange_id(exchange_id)
    if norm not in CcxtService.POPULAR_EXCHANGES:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported exchange '{exchange_id}'. Allowed: {', '.join(CcxtService.POPULAR_EXCHANGES)}",
        )
    return norm


@router.get("/exchanges", response_model=List[str])
def get_exchanges():
    try:
        return CcxtService.POPULAR_EXCHANGES
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/markets/{exchange_id}")
async def get_markets(exchange_id: str):
    try:
        norm_ex = _validate_exchange(exchange_id)
        symbols = await market_service.get_exchange_markets(norm_ex)
        if not symbols:
            raise HTTPException(status_code=404, detail=f"Markets not found for {norm_ex}. Check API Keys in .env")
        return symbols
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Internal Server Error: {str(e)}")


@router.get("/pairs/{exchange_id}")
async def get_exchange_pairs(exchange_id: str):
    return await get_markets(exchange_id)


@router.post(
    "/sync",
    dependencies=[Depends(rate_limit_by_ip("market_data_sync", max_requests=10, window_seconds=60))],
)
async def sync_market_data(
    symbol: str = "BTC/USDT",
    timeframe: str = "1h",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    exchange: str = "binance",
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    norm_ex = _validate_exchange(exchange)
    return await market_service.fetch_and_store_candles(
        db, symbol, timeframe, start_date, end_date, exchange_id=norm_ex
    )


@router.get("/")
def get_market_data(
    symbol: str = "BTC/USDT",
    timeframe: str = "1h",
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(deps.get_db),
):
    candles = market_service.get_candles_from_db(db, symbol, timeframe, limit=limit)
    return [
        {
            "time": c[0].isoformat(),
            "open": c[1],
            "high": c[2],
            "low": c[3],
            "close": c[4],
            "volume": c[5],
        }
        for c in candles
    ]


@router.post(
    "/upload",
    dependencies=[Depends(rate_limit_by_ip("market_data_upload", max_requests=15, window_seconds=60))],
)
async def upload_market_data(
    file: UploadFile = File(...),
    current_user: models.User = Depends(deps.get_current_user),
):
    try:
        safe_name = sanitize_filename(file.filename or "", allowed_extensions=(".csv", ".parquet"))
        user_dir = get_user_scoped_dir(DATA_FEED_DIR, current_user.id, create=True)
        file_location = ensure_within_directory(user_dir, os.path.join(user_dir, safe_name))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    written = 0
    try:
        with open(file_location, "wb") as file_object:
            while True:
                chunk = await file.read(1024 * 1024)  # 1 MB chunks
                if not chunk:
                    break
                written += len(chunk)
                if written > MAX_DATA_UPLOAD_BYTES:
                    file_object.close()
                    if os.path.exists(file_location):
                        os.remove(file_location)
                    raise HTTPException(
                        status_code=413,
                        detail=f"Uploaded file exceeds maximum allowed size of {MAX_DATA_UPLOAD_BYTES // (1024 * 1024)} MB.",
                    )
                file_object.write(chunk)
        if written == 0:
            if os.path.exists(file_location):
                os.remove(file_location)
            raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    except HTTPException:
        raise
    except Exception as e:
        if os.path.exists(file_location):
            try:
                os.remove(file_location)
            except OSError:
                pass
        raise HTTPException(status_code=500, detail=f"Could not save data file: {str(e)}")

    return {
        "filename": safe_name,
        "message": "Data file uploaded successfully.",
    }


@router.get("/coin-logos")
async def get_coin_logos():
    from app.services.coin_logo_service import coin_logo_service
    logos = await coin_logo_service.get_logo_map()
    return {"logos": logos}


@router.get("/public-overview")
async def get_public_market_overview():
    from app.services.coin_logo_service import coin_logo_service
    coins = await coin_logo_service.get_public_overview()
    return {"coins": coins}


@router.get("/timeframes/{exchange_id}")
async def get_timeframes(exchange_id: str):
    try:
        norm_ex = _validate_exchange(exchange_id)
        timeframes = await market_service.get_exchange_timeframes(norm_ex)
        if not timeframes:
            return ["1m", "5m", "15m", "1h", "4h", "1d"]
        return timeframes
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/exchange-credentials",
    dependencies=[Depends(rate_limit_by_ip("market_exchange_creds", max_requests=20, window_seconds=60))],
)
async def get_exchange_credentials():
    try:
        return await market_service.get_exchange_credentials_info()
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/common-pairs",
    dependencies=[Depends(rate_limit_by_ip("market_common_pairs", max_requests=20, window_seconds=60))],
)
async def get_common_pairs(exchange_a: str, exchange_b: str):
    try:
        ex_a = _validate_exchange(exchange_a)
        ex_b = _validate_exchange(exchange_b)
        markets_a = await market_service.get_exchange_markets(ex_a)
        markets_b = await market_service.get_exchange_markets(ex_b)
        return sorted(set(markets_a).intersection(set(markets_b)))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get(
    "/klines",
    dependencies=[Depends(rate_limit_by_ip("market_klines", max_requests=60, window_seconds=60))],
)
async def get_klines(
    symbol: str,
    interval: str = "1h",
    limit: int = Query(500, ge=1, le=1500),
    exchange: str = "binance",
):
    try:
        norm_ex = _validate_exchange(exchange)
        from app.services.market_depth_service import market_depth_service
        try:
            ex = await market_depth_service.get_exchange_instance(norm_ex, symbol)
            ohlcv = await ex.fetch_ohlcv(symbol, interval, limit=limit)
            return ohlcv
        except Exception as e:
            error_str = str(e).lower()
            if 'badsymbol' in error_str or 'does not exist' in error_str or 'does not have market symbol' in error_str or 'bad symbol' in error_str:
                raise HTTPException(status_code=400, detail=f"Symbol {symbol} not found or invalid.")
            raise HTTPException(status_code=500, detail=f"Error fetching klines: {str(e)}")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch klines: {str(e)}")


@router.get(
    "/aether-flow",
    dependencies=[Depends(rate_limit_by_ip("market_aether_flow", max_requests=30, window_seconds=60))],
)
async def get_aether_flow(
    symbol: str,
    interval: str = "1h",
    limit: int = Query(500, ge=1, le=1500),
    exchange: str = "binance",
):
    try:
        norm_ex = _validate_exchange(exchange)
        from app.services.market_depth_service import market_depth_service
        from app.strategies.helpers.aether_flow_analyzer import AetherFlowAnalyzer

        data = await market_depth_service.fetch_ohlcv(symbol, norm_ex, interval, limit=limit)
        if not data:
            return {"signals": [], "trend": "neutral", "data": []}

        analyzer = AetherFlowAnalyzer()
        return analyzer.analyze(data)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to calculate aether flow: {str(e)}")


@router.websocket("/ws/candle")
async def websocket_candle(
    websocket: WebSocket,
    symbol: str = "BTC/USDT",
    interval: str = "1h",
    exchange: str = "binance",
):
    from app.core.ws_auth import authenticate_websocket
    from app.db.session import SessionLocal
    from app.services.market_depth_service import market_depth_service

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db)
        if not user:
            return
    finally:
        db.close()

    norm_ex = CcxtService.normalize_exchange_id(exchange)
    if norm_ex not in CcxtService.POPULAR_EXCHANGES:
        await websocket.close(code=4000, reason=f"Unsupported exchange '{exchange}'")
        return

    await websocket.accept()
    try:
        ex = await market_depth_service.get_exchange_instance(norm_ex, symbol)
        while True:
            try:
                ohlcv = await ex.fetch_ohlcv(symbol, interval, limit=2)
                if ohlcv:
                    latest = ohlcv[-1]
                    await websocket.send_json({
                        "time": latest[0],
                        "open": latest[1],
                        "high": latest[2],
                        "low": latest[3],
                        "close": latest[4],
                        "volume": latest[5],
                        "symbol": symbol,
                    })
                await asyncio.sleep(2)
            except Exception as inner_e:
                err_msg = str(inner_e).lower()
                if "closed" in err_msg or "close message" in err_msg or "disconnect" in err_msg:
                    break
                await asyncio.sleep(5)
    except WebSocketDisconnect:
        pass
    except Exception as e:
        print(f"WS Candle Error: {e}")

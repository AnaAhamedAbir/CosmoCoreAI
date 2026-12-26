from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
import warnings
warnings.filterwarnings("ignore", category=UserWarning, module="gym")
warnings.filterwarnings("ignore", category=DeprecationWarning, module="gym")
warnings.filterwarnings("ignore", message=".*Gym has been unmaintained.*")

import sys
import types
# Mock gym_notices to completely silence the terminal print from gym.__init__
dummy_gym_notices = types.ModuleType("gym_notices")
dummy_gym_notices.notices = types.ModuleType("gym_notices.notices")
dummy_gym_notices.notices.notices = ""
sys.modules["gym_notices"] = dummy_gym_notices
sys.modules["gym_notices.notices"] = dummy_gym_notices.notices

import logging
import asyncio
import json
import time
import redis.asyncio as aioredis
from app.core.config import settings
from app.api.v1.api import api_router
from app.services.websocket_manager import manager
from app.utils import RedisLogHandler
import ccxt.pro as ccxtpro
from datetime import datetime
from app.core.redis import redis_manager # ✅ Import RedisManager
from app.services.liquidation_service import liquidation_service # ✅ Import Liquidation Service
from app.services.block_trade_worker import block_trade_worker # ✅ Import Block Trade Worker
from app.services.block_trade_monitor import block_trade_monitor # ✅ Import Block Trade Monitor (needed for shutdown)
from app.services.orderbook_snapshot_service import orderbook_snapshot_service # ✅ Import Orderbook Snapshot Service
from app.services.binance_liq_stream import liquidation_stream # ✅ Import Binance Liquidation Stream
from app.services.portfolio_price_service import portfolio_price_service # ✅ Import Portfolio Price Service
from app.services.god_mode_liquidation_service import god_mode_service # ✅ Import God Mode Liquidation Service
from app.services import exchange_pool # ✅ Import Exchange Pool (ManualTradeModal fast-path)
from app.services.market_depth_service import market_depth_service # ✅ Import Market Depth Service (CCXT pool cleanup)
from app.services.l2_data_collector import l2_collector # ✅ Import L2 Data Collector
from app.services.oanda_streamer import oanda_streamer # ✅ Import Oanda Streamer

# Logging setup
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


class _QuietPollingAccessFilter(logging.Filter):
    """Suppress noisy 200/304 GET polling access logs while keeping all mutations and errors visible."""

    _QUIET_POLL_SUBSTRINGS = (
        "/api/v1/system/update-status",
        "/api/v1/system/ping",
        "/api/v1/system/network-status",
        "/api/v1/system/latency-guard",
        "/api/v1/system/hardware-telemetry",
        "/api/v1/system/health",
        "/api/v1/trading/active-software-brackets/",
        "/api/v1/trading/open-limit-orders/",
        "/api/v1/trading/api-key-balance/",
        "/api/v1/trading/api-key-position/",
        "/api/v1/trading/nearest-walls",
        "/api/v1/trading/ml-filter-preview",
    )

    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        if (" 200" in msg or " 304" in msg) and any(p in msg for p in self._QUIET_POLL_SUBSTRINGS):
            return False
        return True


logging.getLogger("uvicorn.access").addFilter(_QuietPollingAccessFilter())

_is_prod_env = str(settings.ENVIRONMENT or "").strip().lower() in ("production", "prod")
_expose_docs = bool(settings.ENABLE_API_DOCS) and not _is_prod_env

app = FastAPI(
    title=settings.PROJECT_NAME,
    docs_url="/docs" if _expose_docs else None,
    redoc_url="/redoc" if _expose_docs else None,
    openapi_url=f"{settings.API_V1_STR}/openapi.json" if _expose_docs else None,
    description="Developed by ABIR AHAMED",
    version="1.0.0"
)

# ✅ Register Global Exception Handlers
from fastapi.exceptions import RequestValidationError
from fastapi import HTTPException
from app.core.errors import http_exception_handler, validation_exception_handler, general_exception_handler

app.add_exception_handler(HTTPException, http_exception_handler)
app.add_exception_handler(RequestValidationError, validation_exception_handler)
app.add_exception_handler(Exception, general_exception_handler)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

from app.core.middleware import IPWhitelistMiddleware
app.add_middleware(IPWhitelistMiddleware)

app.include_router(api_router, prefix=settings.API_V1_STR)

# ✅ Mount Prometheus Metrics Endpoint (disabled publicly by default)
if settings.ENABLE_METRICS and not _is_prod_env:
    from prometheus_client import make_asgi_app
    metrics_app = make_asgi_app()
    app.mount("/metrics", metrics_app)

# ✅ Global variable to hold references to background tasks
running_tasks = set()

# ✅ Initialize Bot Manager
from app.services.bot_manager import BotManager
bot_manager = BotManager()

# ✅ Mount Static Files
from fastapi.staticfiles import StaticFiles
import os
static_dir = os.path.join(os.getcwd(), "static")
if not os.path.exists(static_dir):
    os.makedirs(static_dir)
avatar_dir = os.path.join(static_dir, "avatars")
if not os.path.exists(avatar_dir):
    os.makedirs(avatar_dir)

app.mount("/static", StaticFiles(directory="static"), name="static")

class EndpointFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        return record.getMessage().find("/api/backtest/status") == -1

# --- Background Tasks ---

async def subscribe_to_redis_logs():
    print("📡 Listening to Redis Log Stream...")
    while True:
        redis = None
        pubsub = None
        try:
            redis = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
            pubsub = redis.pubsub()
            await pubsub.subscribe("bot_logs")

            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        payload = json.loads(message["data"])
                        target_channel = payload.get("channel")
                        log_data = payload.get("data")
                        if target_channel and target_channel.startswith("logs_") and target_channel != "logs_backend":
                            await manager.broadcast_to_symbol(target_channel, log_data)
                        elif target_channel == "logs_backend":
                            await manager.broadcast_to_symbol("logs_admin", log_data)
                    except Exception as e:
                        print(f"Log Forward Error: {e}")
        except asyncio.CancelledError:
            print("Redis Subscriber Task Cancelled.")
            raise
        except Exception as e:
            print(f"Redis Log Subscriber Error (reconnecting in 3s): {e}")
            await asyncio.sleep(3)
        finally:
            if pubsub is not None:
                try:
                    await pubsub.close()
                except Exception:
                    pass
            if redis is not None:
                try:
                    await redis.close()
                except Exception:
                    pass

async def subscribe_to_task_updates():
    print("📡 Listening to Redis Task Updates...")
    while True:
        redis = None
        pubsub = None
        try:
            redis = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
            pubsub = redis.pubsub()
            await pubsub.subscribe("task_updates")

            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        data = json.loads(message["data"])
                        task_type = data.get("task_type") or data.get("type")
                        if task_type == "TRAINING_VISUALIZER":
                            viz_payload = data.get("data") if "data" in data else data.get("payload")
                            if isinstance(viz_payload, str):
                                try:
                                    viz_payload = json.loads(viz_payload)
                                except Exception:
                                    continue
                            if not isinstance(viz_payload, dict):
                                viz_payload = data
                            uid = data.get("user_id")
                            target_channel = (
                                f"training_visualizer_user_{int(uid)}"
                                if uid is not None
                                else "training_visualizer"
                            )
                            await manager.broadcast(viz_payload, target_channel)
                            continue
                        await manager.broadcast_status(
                            task_type=data.get("task_type"),
                            task_id=data.get("task_id"),
                            status=data.get("status"),
                            progress=data.get("progress"),
                            data=data.get("data"),
                            features=data.get("features", []),
                            user_id=data.get("user_id"),
                            stage=data.get("stage"),
                        )
                    except Exception as e:
                        print(f"Task Update Forward Error: {e}")
        except asyncio.CancelledError:
            print("Task Update Subscriber Cancelled.")
            raise
        except Exception as e:
            print(f"Task Update Redis Error (reconnecting in 3s): {e}")
            await asyncio.sleep(3)
        finally:
            if pubsub is not None:
                try:
                    await pubsub.close()
                except Exception:
                    pass
            if redis is not None:
                try:
                    await redis.close()
                except Exception:
                    pass

async def subscribe_to_block_trades():
    print("📡 Listening to Block Trade Stream...")
    while True:
        redis = None
        pubsub = None
        try:
            redis = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
            pubsub = redis.pubsub()
            await pubsub.subscribe("block_trade_stream")

            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        data = json.loads(message["data"])
                        await manager.broadcast(data, "block_trades")
                    except Exception as e:
                        print(f"Block Trade Forward Error: {e}")
        except asyncio.CancelledError:
            print("Block Trade Subscriber Cancelled.")
            raise
        except Exception as e:
            print(f"Block Trade Redis Error (reconnecting in 3s): {e}")
            await asyncio.sleep(3)
        finally:
            if pubsub is not None:
                try:
                    await pubsub.close()
                except Exception:
                    pass
            if redis is not None:
                try:
                    await redis.close()
                except Exception:
                    pass


async def subscribe_to_system_alerts():
    """Listens to 'system_alerts' Redis channel with auto-reconnect and broadcasts to /ws/system-alerts."""
    print("🚨 Listening to System Alert Stream...")
    while True:
        redis = None
        pubsub = None
        try:
            redis = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
            pubsub = redis.pubsub()
            await pubsub.subscribe("system_alerts")

            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        data = json.loads(message["data"])
                        await manager.broadcast(data, "system_alerts")
                    except Exception as e:
                        print(f"System Alert Forward Error: {e}")
        except asyncio.CancelledError:
            print("System Alert Subscriber Cancelled.")
            raise
        except Exception as e:
            print(f"System Alert Redis Error (reconnecting in 3s): {e}")
            await asyncio.sleep(3)
        finally:
            if pubsub is not None:
                try:
                    await pubsub.close()
                except Exception:
                    pass
            if redis is not None:
                try:
                    await redis.close()
                except Exception:
                    pass


async def subscribe_to_container_logs():
    """Listens to 'container_logs' Redis channel with auto-reconnect and broadcasts to /ws/container-logs."""
    print("📜 Listening to Container Log Stream...")
    while True:
        redis = None
        pubsub = None
        try:
            redis = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
            pubsub = redis.pubsub()
            await pubsub.subscribe("container_logs")

            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        data = json.loads(message["data"])
                        await manager.broadcast(data, "container_logs")
                    except Exception as e:
                        print(f"Container Log Forward Error: {e}")
        except asyncio.CancelledError:
            print("Container Log Subscriber Cancelled.")
            raise
        except Exception as e:
            print(f"Container Log Redis Error (reconnecting in 3s): {e}")
            await asyncio.sleep(3)
        finally:
            if pubsub is not None:
                try:
                    await pubsub.close()
                except Exception:
                    pass
            if redis is not None:
                try:
                    await redis.close()
                except Exception:
                    pass


async def subscribe_to_app_notifications():
    """Listens to 'app_notifications' Redis channel with auto-reconnect and forwards sys notifications to user WS clients."""
    print("🔔 Listening to App Notification Stream...")
    while True:
        redis = None
        pubsub = None
        try:
            redis = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
            pubsub = redis.pubsub()
            await pubsub.subscribe("app_notifications")

            async for message in pubsub.listen():
                if message["type"] == "message":
                    try:
                        data = json.loads(message["data"])
                        target_user_id = data.get("target_user_id")
                        if data.get("type") == "order_sync" and target_user_id is not None:
                            await manager.broadcast(data, f"user_notif_{int(target_user_id)}")
                            continue
                        notif = data.get("notification")
                        if not notif:
                            continue
                        payload = {"type": "sys_notification", "notification": notif}
                        if target_user_id is not None:
                            await manager.broadcast(payload, f"user_notif_{int(target_user_id)}")
                        else:
                            for channel in list(manager.active_connections.keys()):
                                if channel.startswith("user_notif_"):
                                    await manager.broadcast(payload, channel)
                    except Exception as e:
                        print(f"App Notification Forward Error: {e}")
        except asyncio.CancelledError:
            print("App Notification Subscriber Cancelled.")
            raise
        except Exception as e:
            print(f"App Notification Redis Error (reconnecting in 3s): {e}")
            await asyncio.sleep(3)
        finally:
            if pubsub is not None:
                try:
                    await pubsub.close()
                except Exception:
                    pass
            if redis is not None:
                try:
                    await redis.close()
                except Exception:
                    pass

async def _init_binance_spot_client():
    """Create ccxtpro.binance spot client reusing pre-warmed markets cache to avoid duplicate 120MB load."""
    from app.services.ccxt_service import ccxt_service
    client = ccxtpro.binance({
        'enableRateLimit': True,
        'newUpdates': True,
        'options': {'adjustForTimeDifference': True, 'defaultType': 'spot'}  # Explicitly spot — prevents routing to dapi.binance.com (COIN-M)
    })
    try:
        from app.services.exchange_pool import apply_prewarmed_markets_off_loop
        spot_mkts = await ccxt_service.get_full_markets('binance', 'spot')
        if spot_mkts and hasattr(client, 'set_markets'):
            await apply_prewarmed_markets_off_loop(client, spot_mkts, is_futures=False)
        else:
            await client.load_markets()
    except Exception as e:
        print(f"⚠️ [Ignored] Failed to initialize exchange client markets: {e}")
        # Proceed without markets loaded, as some websocket streams can run without it.
    return client

async def fetch_market_data_background():
    print("🚀 Background Market Data Task Started")
    local_exchange_client = await _init_binance_spot_client()
    spot_id_to_symbol: dict = {}

    def _get_spot_id_map() -> dict:
        nonlocal spot_id_to_symbol
        if not spot_id_to_symbol and local_exchange_client and getattr(local_exchange_client, "markets", None):
            spot_id_to_symbol = {
                m_info.get("id"): m_sym
                for m_sym, m_info in local_exchange_client.markets.items()
                if isinstance(m_info, dict) and m_info.get("spot", False) and m_info.get("id")
            }
        return spot_id_to_symbol

    # WebSocket Background Updater for Tickers
    async def _keep_tickers_updated():
        while True:
            try:
                if local_exchange_client:
                    # Dynamically get active crypto symbols
                    active = list(manager.active_connections.keys())
                    NON_MARKET_CHANNELS = {
                        "general", "backtest", "block_trades", "dashboard",
                        "options_live", "correlation_feed", "system_alerts", "container_logs",
                        "training_visualizer", "app_notifications"
                    }
                    
                    id_map = _get_spot_id_map()
                    crypto_symbols = []
                    for sym in active:
                        if (sym in NON_MARKET_CHANNELS or sym.startswith("logs_") or 
                            sym.startswith("status_") or sym.startswith("godmode_") or
                            sym.startswith("user_notif_") or sym.startswith("training_visualizer_") or "_" in sym):
                            continue
                        # Normalize symbol (BTCUSDT -> BTC/USDT) in O(1)
                        clean_sym = sym.split(':')[0]
                        target = id_map.get(clean_sym, clean_sym) if "/" not in clean_sym else clean_sym
                                    
                        # Ensure symbol is a valid spot market for local_exchange_client (prevents mixed subType error)
                        if local_exchange_client.markets:
                            m_info = local_exchange_client.markets.get(target)
                            if m_info and m_info.get('spot', False) and m_info.get('active', True):
                                crypto_symbols.append(target)
                        elif ":" not in target and "/" in target:
                            crypto_symbols.append(target)

                    crypto_symbols = list(dict.fromkeys(crypto_symbols))

                    if crypto_symbols:
                        # Only watch what the users are currently looking at!
                        await asyncio.wait_for(local_exchange_client.watch_tickers(crypto_symbols), timeout=60.0)
                    else:
                        await asyncio.sleep(5)
                else:
                    await asyncio.sleep(5)
            except (asyncio.TimeoutError, TimeoutError):
                # Timeout is normal if no updates happen within 60s
                pass
            except Exception as e:
                if str(e):
                    print(f"⚠️ Watch Tickers Error: {e}")
                else:
                    print(f"⚠️ Watch Tickers Error: Unknown Exception {type(e)}")
                await asyncio.sleep(60)  # Increased backoff to prevent fast ban loops

    asyncio.create_task(_keep_tickers_updated())

    # Rate limiting control
    last_overview_update = 0  
    
    # Track active stream tasks: symbol -> list of tasks
    active_stream_tasks = {}
    
    # We will fetch Top 50 dynamically, so no hardcoded list needed here.
    import random

    while True:
        try:
            active_symbols = list(manager.active_connections.keys())
            
            # Ensure we have a client
            if not local_exchange_client:
                local_exchange_client = await _init_binance_spot_client()

            # --- 1. Process Individual Subscriptions (Existing Logic) ---
            NON_MARKET_CHANNELS = {
                "general", "backtest", "block_trades", "dashboard",
                "options_live", "correlation_feed", "system_alerts", "container_logs",
                "training_visualizer", "app_notifications", "portfolio_prices"
            }
            
            current_target_symbols = set()
            current_forex_symbols = set()

            if active_symbols:
                for symbol in active_symbols:
                    if (
                        symbol in NON_MARKET_CHANNELS
                        or symbol.startswith("logs_")
                        or symbol.startswith("status_")
                        or symbol.startswith("godmode_")
                        or symbol.startswith("user_notif_")
                        or symbol.startswith("backtest_user_")
                        or symbol.startswith("training_visualizer_")
                    ):
                        continue
                    
                    # Distinguish Forex vs Crypto (Forex instruments are like 'EUR_USD' or 'XAU_USD')
                    parts = symbol.split("_")
                    is_forex = len(parts) == 2 and all(p.isalnum() and 2 <= len(p) <= 6 for p in parts)
                    
                    if is_forex:
                        current_target_symbols.add(symbol)
                        current_forex_symbols.add(symbol)
                        continue

                    # Normalize symbol (BTCUSDT -> BTC/USDT) in O(1)
                    clean_symbol = symbol.split(':')[0]
                    target_symbol = _get_spot_id_map().get(clean_symbol, clean_symbol) if "/" not in clean_symbol else clean_symbol
                    
                    current_target_symbols.add(symbol)
                    
                    try:
                        # Use websocket cache instead of REST
                        ticker = local_exchange_client.tickers.get(target_symbol)
                        if ticker:
                            def safe_float(val):
                                try: return float(val) if val is not None else 0.0
                                except: return 0.0

                            ticker_data = {
                                "symbol": symbol,
                                "price": safe_float(ticker.get('last')),
                                "change": safe_float(ticker.get('change')),
                                "changePercent": safe_float(ticker.get('percentage')),
                                "high": safe_float(ticker.get('high')),
                                "low": safe_float(ticker.get('low')),
                                "volume": safe_float(ticker.get('baseVolume')), 
                                "timestamp": datetime.utcnow().isoformat()
                            }
                            await manager.broadcast_market_data(symbol, "ticker", ticker_data)
                    except Exception as e:
                        print(f"Ticker Broadcast Error: {e}")
                        pass
                        
                    # Spawn WebSocket stream tasks if not already running for this symbol
                    if symbol not in active_stream_tasks:
                        async def _watch_trades(sym, raw_sym):
                            while True:
                                try:
                                    trades = await local_exchange_client.watch_trades(raw_sym)
                                    formatted_trades = []
                                    for t in trades[-20:]: # Get latest 20
                                        try:
                                            formatted_trades.append({
                                                "id": t.get('id'),
                                                "time": datetime.fromtimestamp(t.get('timestamp')/1000).strftime('%H:%M:%S'),
                                                "price": t.get('price'),
                                                "amount": t.get('amount'),
                                                "type": t.get('side'),
                                            })
                                        except: pass
                                    if formatted_trades:
                                        await manager.broadcast_market_data(sym, "trade", formatted_trades)
                                    await asyncio.sleep(0.1)
                                except asyncio.CancelledError:
                                    break
                                except Exception:
                                    await asyncio.sleep(5)
                                    
                        async def _watch_ob(sym, raw_sym):
                            while True:
                                try:
                                    orderbook = await local_exchange_client.watch_order_book(raw_sym, limit=100)
                                    depth_data = {
                                        "bids": [{"price": b[0], "amount": b[1], "total": 0} for b in orderbook.get('bids', [])[:20]],
                                        "asks": [{"price": a[0], "amount": a[1], "total": 0} for a in orderbook.get('asks', [])[:20]]
                                    }
                                    
                                    # ✅ Cache to Redis for MarketDepthService & OrderbookSnapshotService
                                    cache_ob = {
                                        "bids": [{"price": b[0], "size": b[1]} for b in orderbook.get('bids', [])[:100]],
                                        "asks": [{"price": a[0], "size": a[1]} for a in orderbook.get('asks', [])[:100]]
                                    }
                                    redis = redis_manager.get_redis()
                                    if redis:
                                        await redis.set(f"latest_orderbook:binance:{sym.upper()}", json.dumps(cache_ob))

                                    await manager.broadcast_market_data(sym, "depth", depth_data)
                                    await asyncio.sleep(0.5) # throttle depth broadcast slightly
                                except asyncio.CancelledError:
                                    break
                                except Exception:
                                    await asyncio.sleep(5)
                                    
                        t1 = asyncio.create_task(_watch_trades(symbol, target_symbol))
                        t2 = asyncio.create_task(_watch_ob(symbol, target_symbol))
                        active_stream_tasks[symbol] = [t1, t2]

            # --- Cleanup Unused Stream Tasks ---
            # Sync background-loop Forex symbols idempotently without disturbing /market-depth/ws/oanda streams
            oanda_streamer.sync_background_symbols(current_forex_symbols)

            for sym in list(active_stream_tasks.keys()):
                if sym not in current_target_symbols:
                    for t in active_stream_tasks[sym]:
                        t.cancel()
                    del active_stream_tasks[sym]
            
            # --- 2. Market Overview Broadcast (Dynamic Top 50) ---
            # Run this every ~5 seconds (fetching all tickers is heavy)
            now = asyncio.get_event_loop().time()
            if now - last_overview_update > 5:
                try:
                    # Use WebSocket cached tickers instead of REST
                    all_tickers = local_exchange_client.tickers
                    if not all_tickers:
                        await asyncio.sleep(1)
                        continue
                    
                    # Process: Filter USDT pairs, Sort by Volume, Pick Top 50
                    processed_tickers = []
                    for sym, ticker in all_tickers.items():
                        if "/USDT" in sym and not sym.startswith("UP/") and not sym.startswith("DOWN/"): # Filter out leveraged tokens if needed
                            processed_tickers.append(ticker)
                    
                    # Sort by quoteVolume (descending)
                    processed_tickers.sort(key=lambda x: float(x.get('quoteVolume') or 0), reverse=True)
                    
                    # Take Top 50
                    top_50 = processed_tickers[:50]
                    
                    # random.shuffle(top_50)  <-- Removed to prevent ticker jumping/glitching on update
                    
                    overview_data = []
                    from app.services.coin_logo_service import coin_logo_service
                    for ticker in top_50:
                        def safe_float(val):
                            try: return float(val) if val is not None else 0.0
                            except: return 0.0
                            
                        overview_data.append({
                            "symbol": ticker['symbol'], 
                            "price": safe_float(ticker.get('last')),
                            "changePercent": safe_float(ticker.get('percentage')),
                            "volume": safe_float(ticker.get('quoteVolume')),
                            "high": safe_float(ticker.get('high')),
                            "low": safe_float(ticker.get('low')),
                            "logoUrl": coin_logo_service.get_logo_sync(ticker['symbol']),
                        })
                    
                    if overview_data:
                        coin_logo_service.set_latest_overview(overview_data)
                        payload = {
                            "type": "market_overview",
                            "data": overview_data
                        }
                        await manager.broadcast_to_symbol("general", payload)
                        last_overview_update = now
                        
                except Exception as e:
                    print(f"⚠️ Market Overview Error: {e}")

            await asyncio.sleep(1) # Global Loop Interval
        except asyncio.CancelledError:
            print("Market Data Task Cancelled.")
            if local_exchange_client: await local_exchange_client.close()
            break
        except Exception as e:
            print(f"Background Task Error: {e}")
            await asyncio.sleep(5)

# --- Lifecycle Events ---

def custom_asyncio_exception_handler(loop, context):
    exc = context.get("exception")
    msg = context.get("message") or str(exc or "Unhandled asyncio exception")
    if isinstance(exc, Exception):
        err_msg = str(exc)
        if "Cannot write to closing transport" in err_msg:
            # Ignore this specific aiohttp internal error to prevent log spam
            return
    # Explicitly log unhandled background task exceptions so Sys Monitor captures them
    if isinstance(exc, BaseException):
        logger.error(f"Unhandled asyncio task exception: {msg}", exc_info=(type(exc), exc, exc.__traceback__))
    else:
        logger.error(f"Unhandled asyncio error: {msg}")
    loop.default_exception_handler(context)

_startup_has_run = False

@app.on_event("startup")
async def startup_event():
    global _startup_has_run
    if _startup_has_run:
        return
    _startup_has_run = True

    # Validate production secrets before serving traffic
    settings.validate_production_secrets()

    # Set custom asyncio exception handler
    loop = asyncio.get_event_loop()
    loop.set_exception_handler(custom_asyncio_exception_handler)

    # 0. Schema Auto-Patch (runs BEFORE owner bootstrap so newly added columns exist)
    try:
        from app.db.session import engine
        from sqlalchemy import text
        from app.forex.models import ForexBrokerAccount
        ForexBrokerAccount.__table__.create(bind=engine, checkfirst=True)
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE notification_settings ADD COLUMN IF NOT EXISTS alert_active_config_dump BOOLEAN DEFAULT TRUE;"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN DEFAULT FALSE;"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_tier VARCHAR DEFAULT 'free';"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_encrypted VARCHAR;"))
            conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS is_2fa_enabled BOOLEAN DEFAULT FALSE;"))
            conn.execute(text("ALTER TABLE forex_bots ADD COLUMN IF NOT EXISTS owner_id INTEGER REFERENCES users(id);"))
            conn.execute(text("ALTER TABLE forex_bots ADD COLUMN IF NOT EXISTS broker VARCHAR DEFAULT 'exness';"))
            conn.execute(text("ALTER TABLE forex_bots ADD COLUMN IF NOT EXISTS broker_account_id INTEGER REFERENCES forex_broker_accounts(id);"))
            conn.execute(text("ALTER TABLE forex_bots ADD COLUMN IF NOT EXISTS timeframe VARCHAR DEFAULT '15m';"))
            conn.execute(text("ALTER TABLE forex_bots ADD COLUMN IF NOT EXISTS is_paper_trading BOOLEAN DEFAULT TRUE;"))
            conn.execute(text("ALTER TABLE forex_trades ADD COLUMN IF NOT EXISTS owner_id INTEGER REFERENCES users(id);"))
            conn.execute(text("ALTER TABLE forex_trades ADD COLUMN IF NOT EXISTS broker VARCHAR DEFAULT 'exness';"))
            conn.execute(text("ALTER TABLE forex_trades ADD COLUMN IF NOT EXISTS broker_account_id INTEGER;"))
            conn.execute(text("ALTER TABLE forex_trades ADD COLUMN IF NOT EXISTS external_order_id VARCHAR;"))
            conn.execute(text("ALTER TABLE forex_trades ADD COLUMN IF NOT EXISTS external_position_id VARCHAR;"))
            conn.execute(text("ALTER TABLE forex_trades ADD COLUMN IF NOT EXISTS commission DOUBLE PRECISION DEFAULT 0.0;"))
            conn.execute(text("ALTER TABLE forex_trades ADD COLUMN IF NOT EXISTS is_paper BOOLEAN DEFAULT TRUE;"))
            conn.execute(text("ALTER TABLE forex_trades ADD COLUMN IF NOT EXISTS comment VARCHAR;"))
        from app.models.saas_admin import AdminAuditLog, Subscription, PaymentTransaction
        from app.models.orderflow_history import FootprintBarHistory, L2HeatmapSnapshotHistory
        from app.models.sentinel import (
            SentinelWatchlist,
            SentinelWatchlistItem,
            SentinelAlert,
            SentinelAlertEvent,
        )
        from app.models.trader_task import TraderTask
        for _tbl in (
            AdminAuditLog.__table__,
            Subscription.__table__,
            PaymentTransaction.__table__,
            FootprintBarHistory.__table__,
            L2HeatmapSnapshotHistory.__table__,
            SentinelWatchlist.__table__,
            SentinelWatchlistItem.__table__,
            SentinelAlert.__table__,
            SentinelAlertEvent.__table__,
            TraderTask.__table__,
        ):
            _tbl.create(bind=engine, checkfirst=True)
        print("✅ Database schema auto-patched successfully.")
    except Exception as e:
        print(f"⚠️ Database schema patch failed (safe to ignore if exists): {e}")

    # Optional automatic Sole Owner bootstrap from environment
    if settings.OWNER_EMAIL and settings.OWNER_PASSWORD:
        try:
            from app.db.session import SessionLocal as _OwnerSessionLocal
            from app.core.owner_bootstrap import ensure_sole_owner
            _odb = _OwnerSessionLocal()
            try:
                ensure_sole_owner(
                    db=_odb,
                    email=settings.OWNER_EMAIL,
                    password=settings.OWNER_PASSWORD,
                    full_name=settings.OWNER_FULL_NAME,
                )
            finally:
                _odb.close()
        except Exception as _owner_err:
            logger.warning(f"⚠️ Sole Owner bootstrap skipped: {_owner_err}")

    # 1. Initialize Redis Pool
    await redis_manager.init_redis()
    app.state.redis = redis_manager.get_redis() # ✅ Store in app.state for easy access
    
    # 1. Logging Setup — attach singleton handler to root + non-propagating uvicorn loggers
    #    AND install uncaught exception / stderr print hooks so NO error is missed without docker.sock.
    #    Keep sqlalchemy.engine at WARNING so SQL queries don't flood logs while DB errors still propagate!
    logging.getLogger("uvicorn.access").addFilter(EndpointFilter())
    logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)
    logging.getLogger("sqlalchemy.pool").setLevel(logging.WARNING)

    from app.utils import attach_live_log_handler, install_error_capture_hooks
    attach_live_log_handler(
        logger_names=("", "uvicorn", "uvicorn.access", "uvicorn.error", "fastapi", "app", "asyncio"),
        container_name="cosmoquant_backend",
        publish_bot_logs=True,
        min_level=logging.INFO,
    )
    install_error_capture_hooks(container_name="cosmoquant_backend")

    logger.info("✅ Backend System Logging & Error Capture Hooks attached to Redis Live Feed.")

    # 1.5 Clean up orphaned Celery jobs (Server Restarted)
    try:
        from app.db.session import SessionLocal
        from app.models import ModelTrainingJob, TrainingStatus
        import datetime
        
        db = SessionLocal()
        orphaned_jobs = db.query(ModelTrainingJob).filter(
            ModelTrainingJob.status.in_([TrainingStatus.RUNNING, TrainingStatus.PENDING])
        ).all()
        for job in orphaned_jobs:
            job.status = TrainingStatus.FAILED
            job.error_message = "Server restarted unexpectedly. Job orphaned."
            logs = list(job.logs) if job.logs else []
            logs.append(f"[{datetime.datetime.now().strftime('%H:%M:%S')}] 🛑 Server restarted unexpectedly. Job orphaned.")
            job.logs = logs
            
        db.commit()
        db.close()
        # print(f"✅ Marked {len(orphaned_jobs)} orphaned training jobs as FAILED.")
    except Exception as e:
        print(f"⚠️ Failed to clean up orphaned jobs: {e}")

    # 2. Start & Track Background Tasks
    # Bot Manager Startup
    bot_manager.start_service()
    app.state.bot_manager = bot_manager
    
    # Task Pre-Warming: Pre-cache Binance markets to ensure instant bot startup (Uses ~15MB RAM)
    async def prewarm_markets():
        from app.services.ccxt_service import ccxt_service
        try:
            logger.info("🔥 Pre-warming Binance spot markets into memory cache...")
            spot_mkts = await ccxt_service.get_full_markets('binance', 'spot')
            logger.info("🔥 Pre-warming Binance futures markets into memory cache...")
            swap_mkts = await ccxt_service.get_full_markets('binance', 'swap')

            # Pre-warm Shared Public CCXT Pro Exchange Pool (Spot + Swap) + server time offset for <300ms bot startup
            try:
                from app.services import shared_public_exchange_pool
                await shared_public_exchange_pool.prewarm_public_exchanges(
                    (("binance", "spot"), ("binance", "swap"))
                )
            except Exception as pool_err:
                logger.warning(f"Could not pre-warm SharedPublicExchangePool: {pool_err}")
            logger.info("✅ Pre-warming complete! First bot start will now take <300ms.")

            # Also seed Redis cache for market_depth_service to ensure instant Order Flow chart loads
            try:
                from app.core.redis import redis_manager
                import json
                redis = redis_manager.get_redis()
                if redis and spot_mkts and swap_mkts:
                    all_syms = sorted(
                        list(
                            set(
                                [s for s, m in spot_mkts.items() if m.get("active", True)]
                                + [s for s, m in swap_mkts.items() if m.get("active", True)]
                            )
                        )
                    )
                    await redis.setex("markets:binance", 86400, json.dumps(all_syms))
                    logger.info(f"✅ Pre-warmed {len(all_syms)} Binance symbols into Redis (markets:binance) for instant chart load!")
            except Exception as re:
                logger.warning(f"Could not seed Redis markets:binance: {re}")

            # Pre-warm market_depth_service exchange instances into memory
            try:
                from app.services.market_depth_service import market_depth_service
                await market_depth_service.get_exchange_instance('binance')
                await market_depth_service.get_exchange_instance('binance', symbol='BTC/USDT:USDT')
                logger.info("✅ MarketDepthService Binance spot & futures instances pre-warmed!")
            except Exception as mde:
                logger.warning(f"Could not pre-warm MarketDepthService: {mde}")

            # Pre-warm market_data_streamer exchange instances into memory
            try:
                from app.services.market_data_streamer import market_data_streamer
                await market_data_streamer._get_exchange_instance('binance', 'BTC/USDT')
                await market_data_streamer._get_exchange_instance('binance', 'BTC/USDT:USDT')
                logger.info("✅ MarketDataStreamer Binance spot & futures instances pre-warmed!")
            except Exception as mdse:
                logger.warning(f"Could not pre-warm MarketDataStreamer: {mdse}")
            # Pre-warm CoinGecko official coin logo cache (24h TTL in Redis + memory)
            try:
                from app.services.coin_logo_service import coin_logo_service
                await coin_logo_service.refresh_if_stale()
            except Exception as cle:
                logger.warning(f"Could not pre-warm CoinLogoService: {cle}")
        except Exception as e:
            logger.error(f"Pre-warming failed: {e}")
            
    prewarm_task = asyncio.create_task(prewarm_markets())
    running_tasks.add(prewarm_task)
    prewarm_task.add_done_callback(running_tasks.discard)
    
    # Task A: Market Data
    market_task = asyncio.create_task(fetch_market_data_background())
    running_tasks.add(market_task)
    market_task.add_done_callback(running_tasks.discard) # শেষ হলে সেট থেকে মুছে যাবে

    # Task B: Redis Logs
    log_task = asyncio.create_task(subscribe_to_redis_logs())
    running_tasks.add(log_task)
    log_task.add_done_callback(running_tasks.discard)

    # Task C: Task Updates (Unified WebSocket)
    task_update_task = asyncio.create_task(subscribe_to_task_updates())
    running_tasks.add(task_update_task)
    task_update_task.add_done_callback(running_tasks.discard)

    # Task E: Liquidation Service
    liquidation_task = asyncio.create_task(liquidation_service.start())
    running_tasks.add(liquidation_task)
    liquidation_task.add_done_callback(running_tasks.discard)

    # Task F: Block Trade Worker & Subscriber
    # 1. Start Worker (Now triggered on-demand via WebSocket)
    # asyncio.create_task(block_trade_worker.start()) 
    
    # 2. Start Redis Listener (This can stay running or be on-demand too, but keeping it running is safer for now)
    block_trade_task = asyncio.create_task(subscribe_to_block_trades())
    running_tasks.add(block_trade_task)
    block_trade_task.add_done_callback(running_tasks.discard)

    # Task J: System Alert Subscriber (Docker Log Monitor → Frontend WebSocket)
    system_alert_task = asyncio.create_task(subscribe_to_system_alerts())
    running_tasks.add(system_alert_task)
    system_alert_task.add_done_callback(running_tasks.discard)

    # Task K: Container Log Stream Subscriber (All logs → Frontend terminal widget)
    container_log_task = asyncio.create_task(subscribe_to_container_logs())
    running_tasks.add(container_log_task)
    container_log_task.add_done_callback(running_tasks.discard)

    # Task K2: App Notification Subscriber (Sys Notifications → Per-User WebSocket)
    app_notif_task = asyncio.create_task(subscribe_to_app_notifications())
    running_tasks.add(app_notif_task)
    app_notif_task.add_done_callback(running_tasks.discard)

    # Task G: Historical Orderbook Snapshot Loop
    snapshot_task = asyncio.create_task(orderbook_snapshot_service.start_recording_loop())
    running_tasks.add(snapshot_task)
    snapshot_task.add_done_callback(running_tasks.discard)

    # Task G2: Long-Term OrderFlow DB Persistence + 24/7 Raw Binance L2/Footprint Pre-Warmer
    async def start_orderflow_persistence_and_warmer():
        try:
            from app.services.orderflow_persistence_service import orderflow_persistence_service
            from app.services.binance_raw_orderflow_engine import binance_raw_orderflow_engine
            await orderflow_persistence_service.start()
            await binance_raw_orderflow_engine.start_prewarm_pairs()
        except Exception as of_err:
            logger.warning(f"⚠️ OrderFlow persistence/warmer startup failed (non-fatal): {of_err}")

    orderflow_boot_task = asyncio.create_task(start_orderflow_persistence_and_warmer())
    running_tasks.add(orderflow_boot_task)
    orderflow_boot_task.add_done_callback(running_tasks.discard)

    # Task H: Binance Real-time Liquidation Stream
    binance_liq_task = asyncio.create_task(liquidation_stream.start())
    running_tasks.add(binance_liq_task)
    binance_liq_task.add_done_callback(running_tasks.discard)

    # Task I: Portfolio Price Service (Started on demand via WS, but we can pre-init)
    # Actually, it's started in the websocket_prices endpoint in portfolio.py

    # Task L: L2 Data Collector — Dynamic (loads symbols from ML Registry)
    try:
        _spot_syms, _futures_syms = l2_collector.load_symbols_from_db()
        l2_collector.start(_spot_syms, _futures_syms)
        print(f"✅ L2 Collector started | Spot: {_spot_syms} | Futures: {_futures_syms}")
    except Exception as _l2_err:
        logger.error(f"⚠️ L2 Collector startup failed: {_l2_err}. Falling back to BTC-only.")
        l2_collector.start(["btcusdt"], [])

    # Check Exness Forex Pipeline status and log
    try:
        from app.forex.services.broker_factory import ForexBrokerFactory
        if await asyncio.to_thread(ForexBrokerFactory.resolve_system_exness_adapter) is not None:
            logger.info("🔗 Connected to Exness Trader API (Forex WebSocket Data Pipeline)")
        else:
            logger.info("ℹ️ Forex Pipeline running in live public-feed fallback until an Exness account is connected in Forex Vault")
    except Exception:
        pass
    
    # Task M: Dynamic Symbol Watcher (re-checks DB every 30 min)
    async def dynamic_l2_symbol_watcher():
        """
        Periodically re-reads auto-retrain model symbols from the DB.
        If new symbols appear (or old ones removed), restarts the L2 collector.
        """
        while True:
            await asyncio.sleep(30 * 60)   # 30 minutes
            try:
                new_spot, new_futures = await asyncio.to_thread(l2_collector.load_symbols_from_db)
                if l2_collector.symbols_changed(new_spot, new_futures):
                    logger.info(
                        f"[L2Watcher] Symbol list changed! "
                        f"Spot: {new_spot} | Futures: {new_futures}. Restarting collector..."
                    )
                    l2_collector.stop()
                    await asyncio.sleep(2)   # let tasks cancel cleanly
                    l2_collector.start(new_spot, new_futures)
                    print(f"✅ L2 Collector restarted | Spot: {new_spot} | Futures: {new_futures}")
                else:
                    logger.info(f"[L2Watcher] Symbols unchanged: {new_spot + new_futures}")
            except Exception as _we:
                logger.warning(f"[L2Watcher] Re-check error: {_we}")

    watcher_task = asyncio.create_task(dynamic_l2_symbol_watcher())
    running_tasks.add(watcher_task)
    watcher_task.add_done_callback(running_tasks.discard)
    
    # Task N: OANDA Streamer Service
    oanda_task = asyncio.create_task(oanda_streamer.start())
    running_tasks.add(oanda_task)
    oanda_task.add_done_callback(running_tasks.discard)

    # Task N2: Background 1s Sub-Minute Candle Recorder (Top Binance Futures + live trade ring buffer)
    try:
        from app.services.subminute_candle_recorder import subminute_candle_recorder
        subminute_candle_recorder.start()
    except Exception as sre:
        logger.warning(f"Could not start SubminuteCandleRecorder: {sre}")
    
    # Task D: Active Bot PnL Broadcast
    async def broadcast_active_bot_pnl():
        print("💰 Starting Active Bot PnL Broadcast...")
        while True:
            try:
                if not hasattr(app.state, 'bot_manager'):
                    await asyncio.sleep(1)
                    continue

                active_bots = app.state.bot_manager.active_bots
                if not active_bots:
                    await asyncio.sleep(1)
                    continue

                for bot_id, bot_instance in active_bots.items():
                    try:
                        # Get current state
                        last_price = getattr(bot_instance, 'last_known_price', 0)
                        position = getattr(bot_instance, 'position', {'amount': 0, 'entry_price': 0})
                        
                        amount = float(position.get('amount', 0))
                        entry_price = float(position.get('entry_price', 0))
                        
                        pnl = 0.0
                        pnl_percent = 0.0

                        if amount > 0 and last_price > 0:
                            # Long Position PnL
                            # Value = Amount * Price
                            current_value = amount * last_price
                            entry_value = amount * entry_price
                            pnl = current_value - entry_value
                            if entry_value > 0:
                                pnl_percent = (pnl / entry_value) * 100
                        
                        # Prepare Status Update Payload
                        status_payload = {
                            "id": str(bot_id),
                            "status": bot_instance.bot.status if hasattr(bot_instance, 'bot') else "active",
                            "pnl": round(pnl, 4),
                            "pnl_percent": round(pnl_percent, 2),
                            "price": last_price,
                            "position": amount > 0
                        }

                        # Broadcast to specific bot channel
                        await manager.broadcast_to_symbol(f"status_{bot_id}", status_payload)
                        
                    except Exception as e:
                        # print(f"PnL Calc Error for {bot_id}: {e}")
                        pass
                
                await asyncio.sleep(1) # Update every second

            except asyncio.CancelledError:
                print("PnL Broadcast Task Cancelled.")
                break
            except Exception as e:
                print(f"PnL Broadcast Error: {e}")
                await asyncio.sleep(5)

    pnl_task = asyncio.create_task(broadcast_active_bot_pnl())
    running_tasks.add(pnl_task)
    pnl_task.add_done_callback(running_tasks.discard)

    # Task O: Auto-Resume Interrupted Manual Trade SL / Bracket Monitors & Active Trading Bots
    try:
        from app.services.manual_trade_recovery import recover_manual_trade_monitors
        recovery_task = asyncio.create_task(recover_manual_trade_monitors(startup_delay_seconds=0.5))
        running_tasks.add(recovery_task)
        recovery_task.add_done_callback(running_tasks.discard)
    except Exception as _rec_err:
        logger.warning(f"⚠️ Failed to schedule manual trade auto-recovery: {_rec_err}")

    try:
        bot_resume_task = asyncio.create_task(bot_manager.recover_active_bots_on_startup(startup_delay_seconds=2.5))
        running_tasks.add(bot_resume_task)
        bot_resume_task.add_done_callback(running_tasks.discard)
    except Exception as _bot_rec_err:
        logger.warning(f"⚠️ Failed to schedule active bot auto-recovery: {_bot_rec_err}")

    # Task P: Solo-Founder Subscription Expiry Autopilot (runs hourly)
    async def subscription_expiry_autopilot_loop():
        from app.db.session import SessionLocal as _AutopilotSessionLocal
        from app.services.autopilot_service import run_subscription_expiry_sweep
        while True:
            try:
                _adb = _AutopilotSessionLocal()
                try:
                    summary = run_subscription_expiry_sweep(_adb)
                    if summary.get("expired_subscriptions_downgraded", 0) > 0:
                        logger.info(f"⚡ [Autopilot] Subscription expiry sweep: {summary}")
                finally:
                    _adb.close()
            except asyncio.CancelledError:
                break
            except Exception as _auto_err:
                logger.debug(f"[Autopilot] Sweep error (non-fatal): {_auto_err}")
            await asyncio.sleep(3600)

    autopilot_task = asyncio.create_task(subscription_expiry_autopilot_loop())
    running_tasks.add(autopilot_task)
    autopilot_task.add_done_callback(running_tasks.discard)

    # Task Q: 24/7 Server-Side Sentinel Alert Engine & Live Ticker Feed
    try:
        from app.services.sentinel import sentinel_engine
        await sentinel_engine.start()
    except Exception as _sentinel_err:
        logger.warning(f"⚠️ Sentinel Alert Engine startup failed (non-fatal): {_sentinel_err}")

@app.on_event("shutdown")
async def shutdown_event():
    print("🛑 Server Shutdown Initiated...")
    try:
        from app.services.manual_trade_persistence import flush_active_monitors_on_shutdown
        await flush_active_monitors_on_shutdown(timeout_seconds=3.0)
    except Exception as _flush_err:
        logger.warning(f"⚠️ Failed to flush manual trade monitors on shutdown: {_flush_err}")
    
    # 3. Graceful Shutdown (সব টাস্ক ক্যানসেল করা)
    # Stop Bot Manager
    await bot_manager.stop_service()
    
    # Close Redis Pool
    await redis_manager.close_redis()
    
    for task in running_tasks:
        task.cancel()
    
    # সব টাস্ক বন্ধ হওয়া পর্যন্ত অপেক্ষা করা
    if running_tasks:
        await asyncio.gather(*running_tasks, return_exceptions=True)
    
    # Stop Liquidation Service
    await liquidation_service.stop()

    # Stop Block Trade Worker
    await block_trade_worker.stop()
    try:
        await block_trade_monitor.close_exchanges()
    except Exception as e:
        logger.warning(f"[Shutdown] block_trade_monitor.close_exchanges() failed (non-fatal): {e}")

    # Stop Orderbook Snapshot Service
    await orderbook_snapshot_service.stop_recording_loop()

    # Stop Binance Liquidation Stream
    await liquidation_stream.stop()

    # Stop Portfolio Price Service
    await portfolio_price_service.stop()

    # Close all Shared Public CCXT Pro Exchange Pool instances before closing shared HTTP session
    try:
        from app.services import shared_public_exchange_pool
        await shared_public_exchange_pool.close_all()
    except Exception as e:
        logger.warning(f"[Shutdown] shared_public_exchange_pool.close_all() failed (non-fatal): {e}")

    # Close all cached Exchange Connections (ManualTradeModal pool)
    await exchange_pool.close_all()

    # Close persistent Binance latency probe HTTP session
    try:
        from app.services.system_service import SystemService
        await SystemService.close_probe_sessions()
    except Exception:
        pass

    # Close all cached CCXT connections from Market Depth Service & Market Data Streamer
    try:
        from app.services.market_data_streamer import market_data_streamer
        await market_data_streamer.stop_all()
    except Exception as e:
        logger.warning(f"[Shutdown] market_data_streamer.stop_all() failed (non-fatal): {e}")

    try:
        await market_depth_service.close_all_exchanges()
    except Exception as e:
        logger.warning(f"[Shutdown] market_depth_service.close_all_exchanges() failed (non-fatal): {e}")

    try:
        from app.services.exchange_ticker_service import exchange_ticker_service
        await exchange_ticker_service.close()
    except Exception as e:
        logger.warning(f"[Shutdown] exchange_ticker_service.close() failed (non-fatal): {e}")

    # Stop L2 Data Collector
    l2_collector.stop()

    # Stop Oanda Streamer
    await oanda_streamer.stop()

    # Stop Sub-Minute 1s Candle Recorder
    try:
        from app.services.subminute_candle_recorder import subminute_candle_recorder
        await subminute_candle_recorder.stop()
    except Exception as sre:
        logger.warning(f"[Shutdown] subminute_candle_recorder.stop() failed (non-fatal): {sre}")

    # Flush & Stop Long-Term OrderFlow Persistence Service + Optional CME Futures Streams
    try:
        from app.services.cme_futures_feed_adapter import cme_futures_feed_adapter
        await cme_futures_feed_adapter.stop_all()
    except Exception as cmee:
        logger.warning(f"[Shutdown] cme_futures_feed_adapter.stop_all() failed (non-fatal): {cmee}")

    try:
        from app.services.orderflow_persistence_service import orderflow_persistence_service
        await orderflow_persistence_service.stop()
    except Exception as ofe:
        logger.warning(f"[Shutdown] orderflow_persistence_service.stop() failed (non-fatal): {ofe}")

    # Stop 24/7 Sentinel Alert Engine
    try:
        from app.services.sentinel import sentinel_engine
        await sentinel_engine.stop()
    except Exception as se:
        logger.warning(f"[Shutdown] sentinel_engine.stop() failed (non-fatal): {se}")

    print("✅ All background tasks stopped.")

# --- WebSocket Endpoints ---

@app.websocket("/ws/market-data/{symbol:path}")
async def websocket_endpoint(websocket: WebSocket, symbol: str):
    await manager.connect(websocket, symbol)
    try:
        while True: await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, symbol)

@app.websocket("/ws/logs/{bot_id}")
async def websocket_logs(websocket: WebSocket, bot_id: str):
    from app.core.ws_auth import authenticate_websocket, verify_bot_ownership
    from app.db.session import SessionLocal
    from app import models

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db)
        if not user:
            return
        if bot_id.isdigit():
            bot = verify_bot_ownership(db, int(bot_id), user, models.Bot, owner_field="owner_id")
            if not bot:
                await websocket.close(code=4003, reason="Bot access denied")
                return
        elif not user.is_superuser:
            await websocket.close(code=4003, reason="Superuser privileges required")
            return
    finally:
        db.close()

    channel_id = f"logs_{bot_id}"
    await manager.connect(websocket, channel_id)
    try:
        while True: await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, channel_id)

@app.websocket("/ws")
async def websocket_general(websocket: WebSocket):
    from app.core.ws_auth import authenticate_websocket
    from app.db.session import SessionLocal

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db)
        if not user:
            return
    finally:
        db.close()

    await manager.connect(websocket, "general")
    try:
        while True: await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, "general")

@app.websocket("/ws/backtest")
async def websocket_backtest(websocket: WebSocket):
    from app.core.ws_auth import authenticate_websocket
    from app.core.task_ownership import resolve_user_channel
    from app.db.session import SessionLocal

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db)
        if not user:
            return
        channel_id = resolve_user_channel(user.id)
    finally:
        db.close()

    await manager.connect(websocket, channel_id)
    try:
        while True: await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, channel_id)

@app.websocket("/ws/status/{bot_id}")
async def websocket_status(websocket: WebSocket, bot_id: str):
    from app.core.ws_auth import authenticate_websocket, verify_bot_ownership
    from app.db.session import SessionLocal
    from app import models

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db)
        if not user:
            return
        if bot_id.isdigit():
            bot = verify_bot_ownership(db, int(bot_id), user, models.Bot, owner_field="owner_id")
            if not bot:
                await websocket.close(code=4003, reason="Bot access denied")
                return
        elif not user.is_superuser:
            await websocket.close(code=4003, reason="Superuser privileges required")
            return
    finally:
        db.close()

    channel_id = f"status_{bot_id}"
    await manager.connect(websocket, channel_id)
    try:
        while True: await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, channel_id)

@app.websocket("/ws/block_trades")
async def websocket_block_trades(websocket: WebSocket):
    await manager.connect(websocket, "block_trades")
    
    # ✅ Start Worker On-Demand
    if not block_trade_worker.running:
         asyncio.create_task(block_trade_worker.start())

    try:
        while True: await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, "block_trades")
        
        # ✅ Stop Worker if no one is listening
        if not manager.active_connections.get("block_trades"):
            await block_trade_worker.stop()

@app.websocket("/ws/system-alerts")
async def websocket_system_alerts(websocket: WebSocket):
    """Live system alert stream with persisted history replay (Owner/Superuser only)."""
    from starlette.websockets import WebSocketState
    from app.core.ws_auth import authenticate_websocket
    from app.db.session import SessionLocal

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db, require_superuser=True)
        if not user:
            return
    finally:
        db.close()

    await manager.connect(websocket, "system_alerts")
    try:
        # Immediately replay persisted recent alerts so page refresh / WS reconnect never loses incidents
        history = None
        try:
            from app.services.log_monitor_service import SYS_ALERTS_HISTORY_KEY, is_benign_ignored_alert
            async_r = redis_manager.get_redis()
            if async_r is not None:
                raw_items = await async_r.lrange(SYS_ALERTS_HISTORY_KEY, 0, 99)
                history = []
                for item in raw_items or []:
                    try:
                        parsed = json.loads(item)
                        if is_benign_ignored_alert(parsed):
                            continue
                        history.append(parsed)
                    except Exception:
                        pass
        except Exception:
            pass

        if history is not None:
            if (
                websocket.client_state != WebSocketState.CONNECTED
                or websocket.application_state != WebSocketState.CONNECTED
            ):
                return
            try:
                await websocket.send_json({
                    "type": "system_alerts_history",
                    "alerts": history,
                })
            except Exception:
                return

        while (
            websocket.client_state == WebSocketState.CONNECTED
            and websocket.application_state == WebSocketState.CONNECTED
        ):
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except RuntimeError as e:
        msg = str(e).lower()
        if "not connected" not in msg and "disconnect" not in msg:
            raise
    finally:
        manager.disconnect(websocket, "system_alerts")

@app.websocket("/ws/container-logs")
async def websocket_container_logs(websocket: WebSocket):
    """Live container log stream (Owner/Superuser only)."""
    from starlette.websockets import WebSocketState
    from app.core.ws_auth import authenticate_websocket
    from app.db.session import SessionLocal

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db, require_superuser=True)
        if not user:
            return
    finally:
        db.close()

    await manager.connect(websocket, "container_logs")
    try:
        # Immediately replay cached live log snapshots from Redis so Sys Monitor Live Feed renders instantly
        snapshots = []
        try:
            from app.utils import LIVE_CONTAINER_LOGS_KEY_PREFIX
            async_r = redis_manager.get_redis()
            if async_r is not None:
                keys = await async_r.keys(f"{LIVE_CONTAINER_LOGS_KEY_PREFIX}*")
                for k in sorted(keys or []):
                    raw = await async_r.get(k)
                    if raw:
                        try:
                            snapshots.append(json.loads(raw))
                        except Exception:
                            pass
        except Exception:
            pass

        for payload in snapshots:
            if (
                websocket.client_state != WebSocketState.CONNECTED
                or websocket.application_state != WebSocketState.CONNECTED
            ):
                return
            try:
                await websocket.send_json(payload)
            except Exception:
                return

        while (
            websocket.client_state == WebSocketState.CONNECTED
            and websocket.application_state == WebSocketState.CONNECTED
        ):
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except RuntimeError as e:
        msg = str(e).lower()
        if "not connected" not in msg and "disconnect" not in msg:
            raise
    finally:
        manager.disconnect(websocket, "container_logs")


@app.websocket("/ws/admin/user-logs/{target_user_id}")
async def websocket_admin_user_logs(websocket: WebSocket, target_user_id: int):
    """
    Dedicated per-user real-time backend, WebSocket, Celery worker, and active Bot log stream.
    Strictly restricted to Platform Owner (`is_superuser=True`).
    Activates Hybrid Watch Mode in Redis only while connected so idle overhead stays minimal.
    """
    from app.core.ws_auth import authenticate_websocket
    from app.core.user_logs import (
        collect_user_bots_sync,
        get_user_log_history_sync,
        normalize_bot_log_payload,
        renew_watching_user_logs_sync,
        start_watching_user_logs_sync,
        stop_watching_user_logs_sync,
        stream_channel,
    )
    from app.db.session import SessionLocal
    from app import models

    bot_entries = []
    db = SessionLocal()
    try:
        owner = await authenticate_websocket(websocket, db, require_superuser=True)
        if not owner:
            return
        target = db.query(models.User).filter(models.User.id == int(target_user_id)).first()
        if not target:
            await websocket.close(code=4004, reason="Target user not found")
            return
        bot_entries = collect_user_bots_sync(db, target.id)
    finally:
        db.close()

    await websocket.accept()
    uid = int(target_user_id)
    await asyncio.to_thread(start_watching_user_logs_sync, uid)

    # Map Redis Pub/Sub channels -> (kind, bot_id, service_name)
    channel_meta = {
        stream_channel(uid): ("user", 0, "Backend"),
        f"arbitrage:logs:{uid}": ("bot", 0, "Arbitrage"),
    }
    for bid, svc in bot_entries[:20]:
        if svc == "Grid Bot":
            channel_meta[f"gridbot:logs:{bid}"] = ("bot", bid, "Grid Bot")
        else:
            channel_meta[f"bot_logs:{bid}"] = ("bot", bid, svc)

    pubsub = None
    try:
        # 1. Immediately send recent ring-buffer + bot history
        history = await asyncio.to_thread(get_user_log_history_sync, uid, bot_entries, 80)
        await websocket.send_json({
            "type": "history",
            "user_id": uid,
            "bot_count": len(bot_entries),
            "services": history["services"],
            "logs": history["logs"],
        })

        # 2. Subscribe to user's live channels via async Redis Pub/Sub
        async_r = redis_manager.get_redis()
        if async_r is None:
            while True:
                msg = await websocket.receive_text()
                if msg == "ping":
                    await websocket.send_json({"type": "pong"})

        pubsub = async_r.pubsub()
        await pubsub.subscribe(*list(channel_meta.keys()))

        stop_evt = asyncio.Event()

        async def _pump_pubsub():
            try:
                async for message in pubsub.listen():
                    if stop_evt.is_set():
                        break
                    if not message or message.get("type") != "message":
                        continue
                    ch = message.get("channel")
                    if isinstance(ch, bytes):
                        ch = ch.decode("utf-8", errors="ignore")
                    raw_data = message.get("data")
                    if isinstance(raw_data, bytes):
                        raw_data = raw_data.decode("utf-8", errors="ignore")

                    kind, bid, svc = channel_meta.get(ch, ("user", 0, "Backend"))
                    entry = None
                    if kind == "user":
                        try:
                            parsed = json.loads(raw_data)
                            if isinstance(parsed, dict) and parsed.get("message"):
                                entry = parsed
                        except Exception:
                            entry = None
                    else:
                        entry = normalize_bot_log_payload(raw_data, bot_id=bid, user_id=uid, service_name=svc)

                    if entry:
                        await websocket.send_json({"type": "log", "entry": entry})
            except Exception:
                pass
            finally:
                stop_evt.set()

        async def _pump_client_and_renew():
            last_renew = time.monotonic()
            try:
                while not stop_evt.is_set():
                    try:
                        msg = await asyncio.wait_for(websocket.receive_text(), timeout=15.0)
                        if msg == "ping":
                            await websocket.send_json({"type": "pong"})
                    except asyncio.TimeoutError:
                        pass
                    if (time.monotonic() - last_renew) >= 30.0:
                        await asyncio.to_thread(renew_watching_user_logs_sync, uid)
                        # Dynamically subscribe to any bots created after this drawer opened
                        try:
                            def _refresh_bots():
                                _db = SessionLocal()
                                try:
                                    return collect_user_bots_sync(_db, uid)
                                finally:
                                    _db.close()
                            latest_bots = await asyncio.to_thread(_refresh_bots)
                            new_channels = []
                            for bid, svc in latest_bots[:20]:
                                ch_name = f"gridbot:logs:{bid}" if svc == "Grid Bot" else f"bot_logs:{bid}"
                                if ch_name not in channel_meta:
                                    channel_meta[ch_name] = ("bot", bid, svc)
                                    new_channels.append(ch_name)
                            if new_channels:
                                await pubsub.subscribe(*new_channels)
                        except Exception:
                            pass
                        last_renew = time.monotonic()
            except (WebSocketDisconnect, Exception):
                pass
            finally:
                stop_evt.set()

        pump_task = asyncio.create_task(_pump_pubsub())
        client_task = asyncio.create_task(_pump_client_and_renew())
        done, pending = await asyncio.wait(
            {pump_task, client_task},
            return_when=asyncio.FIRST_COMPLETED,
        )
        stop_evt.set()
        for t in pending:
            t.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug(f"[AdminUserLogsWS] Stream ended for user {uid}: {exc}")
    finally:
        if pubsub is not None:
            try:
                await pubsub.unsubscribe(*list(channel_meta.keys()))
                await pubsub.close()
            except Exception:
                pass
        await asyncio.to_thread(stop_watching_user_logs_sync, uid)

@app.websocket("/ws/notifications")
async def websocket_notifications(websocket: WebSocket, token: str = None):
    """Per-user real-time sys notification WebSocket stream authenticated via JWT token."""
    from app.core import security
    from app import crud
    from app.db.session import SessionLocal

    if not token:
        await websocket.close(code=4001)
        return

    payload = security.verify_token(token)
    if not payload or (payload.get("type") is not None and payload.get("type") != "access"):
        await websocket.close(code=4001)
        return

    user_id = payload.get("user_id")
    if not user_id and payload.get("sub"):
        db = SessionLocal()
        try:
            user = crud.get_user_by_email(db, email=payload.get("sub"))
            if user:
                user_id = user.id
        finally:
            db.close()

    if not user_id:
        await websocket.close(code=4001)
        return

    try:
        from app.core.presence import touch_user_presence_sync
        from app.core.user_logs import emit_user_log_sync
        touch_user_presence_sync(int(user_id))
        emit_user_log_sync(int(user_id), "Alerts", "INFO", "WS connected: /ws/notifications", source="ws")
    except Exception:
        pass

    channel_id = f"user_notif_{int(user_id)}"
    await manager.connect(websocket, channel_id)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, channel_id)


@app.websocket("/ws/sentinels")
async def websocket_sentinels(websocket: WebSocket, token: str = None):
    """Per-user real-time Sentinel live ticker & alert trigger stream (JWT authenticated)."""
    from app.core.ws_auth import authenticate_websocket
    from app.db.session import SessionLocal
    from app.services.sentinel import sentinel_engine

    db = SessionLocal()
    try:
        user = await authenticate_websocket(websocket, db, query_token=token)
        if not user:
            return
        user_id = int(user.id)
    finally:
        db.close()

    await sentinel_engine.register_ws(user_id, websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        sentinel_engine.unregister_ws(user_id, websocket)

@app.websocket("/ws/godmode/{symbol:path}")
async def websocket_godmode(websocket: WebSocket, symbol: str):
    """Live God Mode (Liquidation Heatmap) Data stream."""
    channel_id = f"godmode_{symbol}"
    await manager.connect(websocket, channel_id)
    
    async def state_callback(state: dict):
        # We broadcast the state to everyone connected to this symbol's godmode channel
        if channel_id in manager.active_connections:
            await manager.broadcast_to_symbol(channel_id, state)
            
    god_mode_service.register_callback(state_callback, symbol=symbol)
    
    # Start the service for this symbol in the background
    asyncio.create_task(god_mode_service.start(symbol))
    
    try:
        while True: 
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        manager.disconnect(websocket, channel_id)
        god_mode_service.remove_callback(state_callback)


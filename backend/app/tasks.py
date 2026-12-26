from app.core.celery_app import celery_app
import sys
import math
import time
from . import utils
import asyncio
import json

# Pre-warm DB & LogMonitor modules in the default Celery worker master process BEFORE fork()
# so child workers share SQLAlchemy/psycopg2/models via Copy-on-Write (saves ~50MB per child).
if "worker" in sys.argv and "heavy" not in sys.argv:
    try:
        import app.db.session  # noqa: F401
        import app.models.notification  # noqa: F401
        import app.services.log_monitor_service  # noqa: F401
    except Exception:
        pass


def _new_db():
    from app.db.session import SessionLocal
    return SessionLocal()
class MarketServiceProxy:
    def __init__(self):
        self._instance = None
    
    def __getattr__(self, name):
        if self._instance is None:
            from app.services.market_service import MarketService
            self._instance = MarketService()
        return getattr(self._instance, name)

MarketService = MarketServiceProxy

from app.core.logger import get_task_logger

class NewsServiceProxy:
    def __getattr__(self, name):
        from app.services.news_service import news_service
        return getattr(news_service, name)

news_service = NewsServiceProxy()

@celery_app.task
def fetch_market_news():
    """
    Periodic Task: Fetch Market News every 10 minutes.
    Wraps async NewsService call in a synchronous Celery task.
    """
    logger = get_task_logger("news_worker", "news_fetcher.log")
    try:
        # Create a new event loop for the async call
        # asyncio.run(news_service.fetch_and_process_latest_news())
        # Safe async wrapper for Celery
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        result = loop.run_until_complete(news_service.fetch_and_process_latest_news())
        loop.close()
        
        msg = f"News fetch executed successfully. Items: {result}"
        logger.info(msg)
        return msg
    except Exception as e:
        error_msg = f"News fetch failed: {str(e)}"
        logger.error(error_msg)
        return error_msg

@celery_app.task
def task_fetch_latest_news():
    """
    Background task to fetch crypto news automatically every hour.
    Redirecting to the main service orchestrator.
    """
    # Reuse the same logic as fetch_market_news or just call it directly if possible,
    # but here we replicate the async wrapper logic for safety.
    try:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        result = loop.run_until_complete(news_service.fetch_and_process_latest_news())
        loop.close()
        return f"News fetch executed successfully: {result}"
    except Exception as e:
        return f"News fetch failed: {str(e)}"

@celery_app.task(name="app.tasks.sync_fetch_news_heavy")
def sync_fetch_news_heavy(model: str, symbol: str | None = None):
    from app.services.news_service import news_service
    try:
        loop = asyncio.get_event_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
    return loop.run_until_complete(news_service.fetch_news(model=model, symbol=symbol))

@celery_app.task(name="app.tasks.sync_sentiment_analysis_heavy")
def sync_sentiment_analysis_heavy(symbol: str, enable_ner: bool, model: str):
    from app.services.market_service import MarketService
    from app.services.news_service import news_service
    from app.services.ai_service import ai_service

    service = MarketService()
    try:
        loop = asyncio.get_event_loop()
    except RuntimeError:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)

    async def _run():
        result = await service.get_composite_sentiment(symbol, model=model)
        if enable_ner:
            news_items = await news_service.fetch_news(model=model)
            headlines = " ".join([item.get("content", "") for item in (news_items or [])[:10]])
            result["entities"] = ai_service.extract_crypto_entities(headlines) if headlines else {"coins": [], "orgs": [], "events": []}
        else:
            result["entities"] = None
        return result

    return loop.run_until_complete(_run())

def publish_task_status(task_type, task_id, status, progress, data=None, user_id=None, stage=None):
    try:
        r = utils.get_redis_client()
        resolved_uid = user_id
        if resolved_uid is None and task_id:
            try:
                from app.core.task_ownership import get_task_owner
                resolved_uid = get_task_owner(task_id)
            except Exception:
                resolved_uid = None
        message = {
            "task_type": task_type,
            "task_id": task_id,
            "status": status,
            "progress": progress,
            "data": data,
            "user_id": resolved_uid,
        }
        if stage is not None:
            message["stage"] = stage
        r.publish("task_updates", json.dumps(message, default=str))
        # Mirror key background job milestones into the owning user's dedicated live logs
        if resolved_uid is not None:
            low_status = str(status or "").lower()
            is_milestone = (
                low_status in ("completed", "success", "failed", "error", "revoked", "started")
                or progress in (0, 50, 100)
            )
            if is_milestone:
                try:
                    from app.core.user_log_context import classify_service_from_celery_task
                    from app.core.user_logs import emit_user_log_sync

                    svc = classify_service_from_celery_task(str(task_type or ""))
                    lvl = "ERROR" if low_status in ("failed", "error") else "INFO"
                    emit_user_log_sync(
                        user_id=int(resolved_uid),
                        service=svc,
                        level=lvl,
                        message=f"Task [{task_type}] {status} ({progress}%)",
                        source="celery",
                        redis_client=r,
                    )
                except Exception:
                    pass
    except Exception as e:
        print(f"⚠️ Redis Publish Error: {e}")

# ✅ Innovative Progress Bar Helper
def print_custom_progress_bar(percent, prefix='', suffix='', length=40):
    percent = max(0, min(100, percent))
    filled_length = int(length * percent // 100)
    
    # Custom UTF-8 Blocks for smoother look
    bar = '█' * filled_length + '░' * (length - filled_length)
    
    # Color Codes
    BLUE = '\033[94m'
    GREEN = '\033[92m'
    RESET = '\033[0m'
    BOLD = '\033[1m'
    
    color = BLUE if percent < 100 else GREEN
    sys.stdout.write(f"\r{color}{BOLD}{prefix} |{bar}| {percent}% {suffix}{RESET}")
    sys.stdout.flush()

def clean_metric(value):
    try:
        if isinstance(value, (int, float)):
            if math.isnan(value) or math.isinf(value):
                return 0
        return value
    except:
        return 0

def print_pretty_result(result):
    if result.get("status") != "success":
        print(f"❌ Backtest Failed: {result.get('message')}")
        return

    print("\n" + "="*50)
    print(f"🚀 BACKTEST RESULTS: {result['symbol']} ({result['strategy']})")
    print("="*50)
    print(f"💰 Initial Cash  : ${result['initial_cash']:,.2f}")
    print(f"🏁 Final Value   : ${result['final_value']:,.2f}")
    
    profit = result['profit_percent']
    color = "\033[92m" if profit >= 0 else "\033[91m" 
    reset = "\033[0m"
    
    print(f"📈 Profit/Loss   : {color}{profit}%{reset}")
    print(f"🔄 Total Trades  : {result['total_trades']}")
    
    metrics = result.get('advanced_metrics', {})
    print("-" * 30)
    print(f"📊 Win Rate      : {metrics.get('win_rate', 0)}%")
    print(f"📉 Max Drawdown  : {metrics.get('max_drawdown', 0)}%")
    print(f"⚖️ Sharpe Ratio  : {metrics.get('sharpe', 0)}")
    print("="*50 + "\n")

def _emit_backtest_notification(
    user_id,
    title: str,
    message: str,
    success: bool,
    meta: dict = None,
    dedup_key: str = None,
):
    """Best-effort in-app market_alerts emit for backtest/optimization/WFA/batch tasks."""
    try:
        from app.services.system_notification_service import SystemNotificationService

        SystemNotificationService.emit_sync(
            user_id=user_id,
            category="market_alerts",
            title=title,
            message=message,
            event_type="backtest_done" if success else "backtest_failed",
            severity="success" if success else "critical",
            meta=meta or {},
            dedup_key=dedup_key,
        )
    except Exception:
        pass


def _parse_iso_dt_safe(val):
    if not val:
        return None
    try:
        from datetime import datetime as _dt, timezone as _tz
        s = str(val).strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        parsed = _dt.fromisoformat(s)
        if parsed.tzinfo is not None:
            parsed = parsed.astimezone(_tz.utc).replace(tzinfo=None)
        return parsed
    except Exception:
        return None


@celery_app.task(bind=True, soft_time_limit=300, time_limit=360)
def run_backtest_task(self, symbol: str, timeframe: str, strategy_name: str, initial_cash: float, params: dict, start_date: str = None, end_date: str = None, custom_data_file: str = None, commission: float = 0.001, slippage: float = 0.0, leverage: float = 1.0, secondary_timeframe: str = None, stop_loss: float = 0.0, take_profit: float = 0.0, trailing_stop: float = 0.0, indicator_id: int = None, position_sizing: str = "percent", position_size_value: float = 90.0, direction: str = "both", user_id: int = None):
    import os
    from app.services.backtest_engine import (
        BacktestEngine,
        compress_backtest_snapshot,
        sanitize_json_value,
    )
    from app.services.report_generator import generate_report
    db = _new_db()
    engine = BacktestEngine()

    _STAGE_LABELS = {
        "queued": "Queued...",
        "loading_data": "Loading market data...",
        "executing": "Running strategy engine...",
        "sandbox_executing": "Running strategy in isolated sandbox...",
        "analyzing": "Computing analytics & report...",
        "completed": "Completed",
        "failed": "Failed",
    }

    last_percent = -1
    current_stage = "loading_data"

    def on_stage(stage: str, pct=None):
        nonlocal current_stage, last_percent
        current_stage = stage
        resolved_pct = int(pct) if pct is not None else max(0, last_percent)
        last_percent = max(last_percent, resolved_pct)
        label = _STAGE_LABELS.get(stage, "Running Strategy...")
        self.update_state(
            state='PROGRESS',
            meta={'percent': resolved_pct, 'status': label, 'stage': stage}
        )
        publish_task_status('BACKTEST', self.request.id, 'processing', resolved_pct, user_id=user_id, stage=stage)

    def on_progress(percent):
        nonlocal last_percent
        if percent != last_percent:
            last_percent = percent
            label = _STAGE_LABELS.get(current_stage, 'Running Strategy...')
            self.update_state(
                state='PROGRESS',
                meta={'percent': percent, 'status': label, 'stage': current_stage}
            )
            publish_task_status('BACKTEST', self.request.id, 'processing', percent, user_id=user_id, stage=current_stage)

    try:
        on_stage("loading_data", 5)
        result = engine.run(
            db=db,
            symbol=symbol,
            timeframe=timeframe,
            strategy_name=strategy_name,
            initial_cash=initial_cash,
            params=params,
            start_date=start_date,
            end_date=end_date,
            custom_data_file=custom_data_file,
            progress_callback=on_progress,
            stage_callback=on_stage,
            commission=commission,
            slippage=slippage,
            leverage=leverage,
            secondary_timeframe=secondary_timeframe,
            stop_loss=stop_loss,
            take_profit=take_profit,
            trailing_stop=trailing_stop,
            indicator_id=indicator_id,
            position_sizing=position_sizing,
            position_size_value=position_size_value,
            direction=direction,
            user_id=user_id,
        )
        result = sanitize_json_value(result)
        is_ok = isinstance(result, dict) and result.get("status") == "success"

        if is_ok:
            on_stage("analyzing", 92)
            if result.get("daily_returns"):
                report_path = generate_report(
                    self.request.id,
                    result.get("daily_returns"),
                    symbol,
                    timeframe,
                    format="pdf",
                    user_id=user_id,
                )
                if report_path:
                    result["report_file"] = os.path.basename(report_path)

            if user_id:
                try:
                    from app.models.backtest import Backtest
                    adv = result.get("advanced_metrics") or {}
                    snapshot_blob = None
                    try:
                        snapshot_blob = compress_backtest_snapshot(result)
                    except Exception as snap_err:
                        print(f"⚠️ Backtest snapshot compression failed: {snap_err}")
                    rec = Backtest(
                        owner_id=user_id,
                        strategy=strategy_name,
                        symbol=symbol,
                        timeframe=timeframe,
                        start_date=_parse_iso_dt_safe(start_date),
                        end_date=_parse_iso_dt_safe(end_date),
                        initial_cash=float(initial_cash or 0),
                        final_equity=float(result.get("final_value") or 0),
                        profit_percent=float(result.get("profit_percent") or 0),
                        max_drawdown=float(adv.get("max_drawdown") or 0),
                        win_rate=float((result.get("trade_analysis") or {}).get("win_rate") or adv.get("win_rate") or 0),
                        sharpe_ratio=float(adv.get("sharpe") or 0),
                        status="COMPLETED",
                        task_id=self.request.id,
                        result_snapshot_gz=snapshot_blob,
                    )
                    db.add(rec)
                    db.commit()
                except Exception:
                    db.rollback()
        else:
            err_msg = (result.get("error") or result.get("message") or "Backtest failed") if isinstance(result, dict) else "Backtest failed"
            result = {"status": "error", "error": str(err_msg), "message": str(err_msg)}
            if user_id:
                try:
                    from app.models.backtest import Backtest
                    rec = Backtest(
                        owner_id=user_id,
                        strategy=strategy_name,
                        symbol=symbol,
                        timeframe=timeframe,
                        start_date=_parse_iso_dt_safe(start_date),
                        end_date=_parse_iso_dt_safe(end_date),
                        initial_cash=float(initial_cash or 0),
                        final_equity=float(initial_cash or 0),
                        profit_percent=0.0,
                        max_drawdown=0.0,
                        win_rate=0.0,
                        sharpe_ratio=0.0,
                        status="FAILED",
                        task_id=self.request.id,
                    )
                    db.add(rec)
                    db.commit()
                except Exception:
                    db.rollback()

        print_pretty_result(result)
        if is_ok:
            publish_task_status('BACKTEST', self.request.id, 'completed', 100, result, user_id=user_id, stage='completed')
        else:
            publish_task_status('BACKTEST', self.request.id, 'failed', 0, result, user_id=user_id, stage='failed')

        profit_pct = result.get("profit_percent", 0)
        _emit_backtest_notification(
            user_id=user_id,
            title=f"Backtest {'Completed' if is_ok else 'Failed'}: {symbol}",
            message=(
                f"Strategy: {strategy_name} ({timeframe}) | Return: {profit_pct}%"
                if is_ok
                else f"Strategy: {strategy_name} ({timeframe}) | Error: {result.get('message') or result.get('error') or 'Backtest failed'}"
            ),
            success=is_ok,
            meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "strategy": strategy_name},
            dedup_key=f"bt:{self.request.id}" if self.request.id else None,
        )
        return result
        
    except Exception as e:
        import traceback
        print(f"❌ Backtest Error Traceback:\n{traceback.format_exc()}", flush=True)
        err_payload = {"status": "error", "error": str(e), "message": str(e)}
        publish_task_status('BACKTEST', self.request.id, 'failed', 0, err_payload, user_id=user_id, stage='failed')
        _emit_backtest_notification(
            user_id=user_id,
            title=f"Backtest Failed: {symbol}",
            message=f"Strategy: {strategy_name} ({timeframe}) | Error: {str(e)[:200]}",
            success=False,
            meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "strategy": strategy_name},
            dedup_key=f"bt_fail:{self.request.id}" if self.request.id else None,
        )
        return err_payload
        
    finally:
        db.close()

@celery_app.task(bind=True, soft_time_limit=900, time_limit=960)
def run_optimization_task(self, symbol: str, timeframe: str, strategy_name: str, initial_cash: float, params: dict, start_date: str = None, end_date: str = None, method="grid", population_size=50, generations=10, commission: float = 0.001, slippage: float = 0.0, leverage: float = 1.0, opt_target: str = "profit", min_trades: int = 5, custom_data_file: str = None, stop_loss: float = 0.0, take_profit: float = 0.0, trailing_stop: float = 0.0, position_sizing: str = "percent", position_size_value: float = 90.0, direction: str = "both", user_id: int = None):
    from app.services.backtest_engine import BacktestEngine, sanitize_json_value
    db = _new_db()
    engine = BacktestEngine()
    
    def on_progress(percent, meta=None):
        if meta is None:
            meta = {}
        meta = sanitize_json_value(meta)
        current = meta.get('current', 0)
        total = meta.get('total', 0)
        best_profit = meta.get('best_profit', 0)

        self.update_state(
            state='PROGRESS',
            meta={
                'current': current,
                'total': total,
                'percent': percent,
                'status': 'Processing',
                'best_profit': best_profit
            }
        )
        publish_task_status('OPTIMIZE', self.request.id, 'processing', percent, data=meta, user_id=user_id)

    def check_abort():
        try:
            r = utils.get_redis_client()
            if r.exists(f"abort_task:{self.request.id}"):
                return True
        except Exception:
            pass
        return False

    try:
        results = engine.optimize(
            db=db,
            symbol=symbol,
            timeframe=timeframe,
            strategy_name=strategy_name,
            initial_cash=initial_cash,
            params=params,
            start_date=start_date,
            end_date=end_date,
            method=method,
            population_size=population_size,
            generations=generations,
            progress_callback=on_progress,
            abort_callback=check_abort,
            commission=commission,
            slippage=slippage,
            leverage=leverage,
            opt_target=opt_target,
            min_trades=min_trades,
            custom_data_file=custom_data_file,
            stop_loss=stop_loss,
            take_profit=take_profit,
            trailing_stop=trailing_stop,
            position_sizing=position_sizing,
            position_size_value=position_size_value,
            direction=direction,
            user_id=user_id,
        )
        results = sanitize_json_value(results)
        
        try:
            r = utils.get_redis_client()
            r.delete(f"abort_task:{self.request.id}")
        except Exception:
            pass

        if isinstance(results, dict) and (results.get("status") == "error" or "error" in results):
            err_msg = results.get("error") or results.get("message") or "Optimization failed"
            err_payload = {"status": "error", "error": str(err_msg), "message": str(err_msg)}
            publish_task_status('OPTIMIZE', self.request.id, 'failed', 0, err_payload, user_id=user_id)
            _emit_backtest_notification(
                user_id=user_id,
                title=f"Optimization Failed: {symbol}",
                message=f"Strategy: {strategy_name} ({timeframe}) | Error: {str(err_msg)[:200]}",
                success=False,
                meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "strategy": strategy_name},
                dedup_key=f"opt_fail:{self.request.id}" if self.request.id else None,
            )
            return err_payload

        publish_task_status('OPTIMIZE', self.request.id, 'completed', 100, results, user_id=user_id)
        _emit_backtest_notification(
            user_id=user_id,
            title=f"Optimization Completed: {symbol}",
            message=f"Strategy: {strategy_name} ({timeframe}) | Method: {method}",
            success=True,
            meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "strategy": strategy_name, "method": method},
            dedup_key=f"opt:{self.request.id}" if self.request.id else None,
        )
        return results
        
    except Exception as e:
        print(f"\n❌ Optimization Error: {e}", flush=True)
        import traceback
        traceback.print_exc()
        err_payload = {"status": "error", "error": str(e), "message": str(e)}
        publish_task_status('OPTIMIZE', self.request.id, 'failed', 0, err_payload, user_id=user_id)
        _emit_backtest_notification(
            user_id=user_id,
            title=f"Optimization Failed: {symbol}",
            message=f"Strategy: {strategy_name} ({timeframe}) | Error: {str(e)[:200]}",
            success=False,
            meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "strategy": strategy_name},
            dedup_key=f"opt_fail:{self.request.id}" if self.request.id else None,
        )
        return err_payload
        
    finally:
        db.close()

@celery_app.task(bind=True, soft_time_limit=900, time_limit=960)
def run_walk_forward_task(self, symbol, timeframe, strategy_name, initial_cash, params, start_date, end_date, 
                          train_window_days, test_window_days, method, population_size, generations, 
                          commission, slippage, leverage, opt_target='profit', min_trades=2,
                          custom_data_file=None, stop_loss=0.0, take_profit=0.0, trailing_stop=0.0,
                          position_sizing='percent', position_size_value=90.0, direction='both', user_id: int = None):
    
    from app.services.backtest_engine import BacktestEngine, sanitize_json_value

    def progress_callback(percent, meta=None):
        safe_meta = sanitize_json_value(meta or {})
        self.update_state(
            state='PROGRESS',
            meta={
                'percent': percent,
                'status': safe_meta.get('status', 'Processing...'),
                'current_equity': safe_meta.get('current_equity', 0)
            }
        )
        publish_task_status('WFA', self.request.id, 'processing', percent, data=safe_meta, user_id=user_id)

    db = _new_db()
    engine = BacktestEngine()
    
    try:
        progress_callback(0, meta={"status": "Initializing WFA..."})

        result = engine.walk_forward(
            db=db,
            symbol=symbol, timeframe=timeframe, strategy_name=strategy_name,
            initial_cash=initial_cash, params=params,
            start_date=start_date, end_date=end_date,
            train_window_days=train_window_days, test_window_days=test_window_days,
            method=method, population_size=population_size, generations=generations,
            commission=commission, slippage=slippage, leverage=leverage,
            opt_target=opt_target, min_trades=min_trades,
            custom_data_file=custom_data_file,
            stop_loss=stop_loss, take_profit=take_profit, trailing_stop=trailing_stop,
            position_sizing=position_sizing, position_size_value=position_size_value, direction=direction,
            progress_callback=progress_callback,
            user_id=user_id,
        )
        result = sanitize_json_value(result)
        
        if isinstance(result, dict) and result.get("status") == "success":
            publish_task_status('WFA', self.request.id, 'completed', 100, result, user_id=user_id)
            _emit_backtest_notification(
                user_id=user_id,
                title=f"Walk-Forward Completed: {symbol}",
                message=f"Strategy: {strategy_name} ({timeframe}) | WFA completed successfully.",
                success=True,
                meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "strategy": strategy_name},
                dedup_key=f"wfa:{self.request.id}" if self.request.id else None,
            )
        else:
            err_msg = (result.get("error") or result.get("message") or "WFA failed") if isinstance(result, dict) else "WFA failed"
            result = {"status": "error", "error": str(err_msg), "message": str(err_msg)}
            publish_task_status('WFA', self.request.id, 'failed', 0, result, user_id=user_id)
            _emit_backtest_notification(
                user_id=user_id,
                title=f"Walk-Forward Failed: {symbol}",
                message=f"Strategy: {strategy_name} ({timeframe}) | Error: {str(err_msg)[:200]}",
                success=False,
                meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "strategy": strategy_name},
                dedup_key=f"wfa_fail:{self.request.id}" if self.request.id else None,
            )
             
        return result

    except Exception as e:
        print(f"❌ WFA Task Error: {e}", flush=True)
        err_payload = {"status": "error", "error": str(e), "message": str(e)}
        publish_task_status('WFA', self.request.id, 'failed', 0, err_payload, user_id=user_id)
        _emit_backtest_notification(
            user_id=user_id,
            title=f"Walk-Forward Failed: {symbol}",
            message=f"Strategy: {strategy_name} ({timeframe}) | Error: {str(e)[:200]}",
            success=False,
            meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "strategy": strategy_name},
            dedup_key=f"wfa_fail:{self.request.id}" if self.request.id else None,
        )
        return err_payload
        
    finally:
        db.close()

@celery_app.task(bind=True, soft_time_limit=900, time_limit=960)
def run_batch_backtest_task(
    self,
    symbol: str,
    timeframe: str,
    initial_cash: float,
    strategies: list = None,
    start_date: str = None,
    end_date: str = None,
    commission: float = 0.001,
    slippage: float = 0.0,
    custom_data_file: str = None,
    leverage: float = 1.0,
    secondary_timeframe: str = None,
    stop_loss: float = 0.0,
    take_profit: float = 0.0,
    trailing_stop: float = 0.0,
    position_sizing: str = "percent",
    position_size_value: float = 90.0,
    direction: str = "both",
    user_id: int = None,
):
    from app.services.backtest_engine import BacktestEngine, sanitize_json_value
    from app.strategies import STRATEGY_MAP
    db = _new_db()
    engine = BacktestEngine()
    results = []
    errors = []

    try:
        # Preload OHLCV dataset ONCE for all strategies in the batch
        shared_df, load_err, _, _ = engine._load_ohlcv_dataframe(
            db=db,
            symbol=symbol,
            timeframe=timeframe,
            start_date=start_date,
            end_date=end_date,
            custom_data_file=custom_data_file,
            user_id=user_id,
        )
        if load_err or shared_df is None:
            err_payload = {"status": "error", "error": load_err or "Insufficient data", "message": load_err or "Insufficient data"}
            publish_task_status('BATCH', self.request.id, 'failed', 0, err_payload, user_id=user_id)
            return err_payload

        if strategies and len(strategies) > 0:
            available_strategies = list(dict.fromkeys(strategies))
        else:
            available_strategies = list(STRATEGY_MAP.keys())

        total = len(available_strategies)
        r = utils.get_redis_client()

        for i, strategy_name in enumerate(available_strategies):
            if r.exists(f"abort_task:{self.request.id}"):
                publish_task_status('BATCH', self.request.id, 'REVOKED', 0, {"message": "Batch testing stopped."}, user_id=user_id)
                return {"status": "Revoked", "message": "Stopped by user"}

            current_progress = int((i / max(1, total)) * 100)
            self.update_state(
                state='PROGRESS',
                meta={
                    'current': i + 1,
                    'total': total,
                    'percent': current_progress,
                    'status': f"Testing {strategy_name}..."
                }
            )
            publish_task_status('BATCH', self.request.id, 'processing', current_progress, user_id=user_id)

            try:
                result = engine.run(
                    db=db,
                    symbol=symbol,
                    timeframe=timeframe,
                    strategy_name=strategy_name,
                    initial_cash=initial_cash,
                    params={},
                    start_date=start_date,
                    end_date=end_date,
                    custom_data_file=None,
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
                    df_data=shared_df,
                    user_id=user_id,
                )

                if not isinstance(result, dict) or result.get("status") != "success":
                    error_msg = (result.get("message") or result.get("error") or "Unknown error occurred") if isinstance(result, dict) else "Unknown error"
                    errors.append({"strategy": strategy_name, "error": str(error_msg)})
                else:
                    metrics = result.get('advanced_metrics', {})
                    trade_a = result.get('trade_analysis', {})
                    results.append({
                        "strategy": strategy_name,
                        "profit_percent": clean_metric(result.get("profit_percent")),
                        "total_trades": result.get("total_trades", 0),
                        "final_value": clean_metric(result.get("final_value")),
                        "win_rate": clean_metric(trade_a.get('win_rate', metrics.get('win_rate'))),
                        "max_drawdown": clean_metric(metrics.get('max_drawdown')),
                        "sharpe_ratio": clean_metric(metrics.get('sharpe')),
                    })
            except Exception as e:
                errors.append({"strategy": strategy_name, "error": str(e)})

        results.sort(key=lambda x: x['profit_percent'], reverse=True)
        final_result = sanitize_json_value({
            "status": "completed",
            "symbol": symbol,
            "total_tested": total,
            "results": results,
            "errors": errors,
        })
        publish_task_status('BATCH', self.request.id, 'completed', 100, final_result, user_id=user_id)
        _emit_backtest_notification(
            user_id=user_id,
            title=f"Batch Backtest Completed: {symbol}",
            message=f"Tested {len(results)}/{total} strategies on {symbol} ({timeframe}).",
            success=True,
            meta={"task_id": self.request.id, "symbol": symbol, "timeframe": timeframe, "tested": len(results), "total": total},
            dedup_key=f"batch:{self.request.id}" if self.request.id else None,
        )
        return final_result

    except Exception as e:
        err_payload = {"status": "error", "error": str(e), "message": str(e)}
        publish_task_status('BATCH', self.request.id, 'failed', 0, err_payload, user_id=user_id)
        return err_payload

    finally:
        db.close()

@celery_app.task(bind=True)
def run_live_bot_task(self, bot_id: int):
    from app.services.live_engine import LiveBotEngine
    db = _new_db()
    try:
        from app.models import Bot
        bot = db.query(Bot).filter(Bot.id == bot_id).first()
        
        if not bot:
            print(f"❌ Bot {bot_id} not found in DB")
            return "Bot not found"

        r = utils.get_redis_client()
        task_key = f"bot_task:{bot_id}"
        r.set(task_key, "running")

        engine = LiveBotEngine(bot, db)
        
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop.run_until_complete(engine.run_loop())
        loop.close()

    except Exception as e:
        print(f"❌ Critical Bot Error: {e}")
    finally:
        db.close()
        r = utils.get_redis_client()
        r.delete(f"bot_task:{bot_id}")

import os
import csv
from datetime import datetime, timedelta
from celery import current_task
from .utils import get_redis_client

DATA_FEED_DIR = "app/data_feeds"
os.makedirs(DATA_FEED_DIR, exist_ok=True)

def get_last_timestamp(file_path):
    try:
        if not os.path.exists(file_path) or os.path.getsize(file_path) == 0:
            return None
        with open(file_path, 'rb') as f:
            try:
                f.seek(-2, os.SEEK_END)
                while f.read(1) != b'\n':
                    f.seek(-2, os.SEEK_CUR)
            except OSError:
                f.seek(0)
            
            last_line = f.readline().decode().strip()
            if not last_line: return None
            data = last_line.split(',')
            
            if len(data) > 0:
                 try:
                    dt_obj = datetime.strptime(data[0], "%Y-%m-%d %H:%M:%S")
                    return int(dt_obj.timestamp() * 1000)
                 except ValueError:
                    pass
    except Exception:
        return None
    return None

def safe_parse_date(exchange, date_str):
    if not date_str: return None
    ts = exchange.parse8601(date_str)
    if ts is not None:
        return ts
    try:
        dt = datetime.strptime(date_str, "%Y-%m-%d %H:%M:%S")
        return int(dt.timestamp() * 1000)
    except:
        try:
            dt = datetime.strptime(date_str, "%Y-%m-%d")
            return int(dt.timestamp() * 1000)
        except:
            return None

@celery_app.task(bind=True, soft_time_limit=1800, time_limit=1860)
def download_candles_task(self, exchange_id, symbol, timeframe, start_date, end_date=None, user_id: int = None):
    from app.core.storage_isolation import (
        ensure_within_directory,
        get_user_scoped_dir,
        sanitize_filename,
        sanitize_identifier,
    )

    def _fail(msg: str):
        payload = {"status": "failed", "error": msg, "message": msg}
        publish_task_status('DOWNLOAD', self.request.id, 'failed', 0, payload, user_id=user_id)
        return payload

    exchange = None
    try:
        import ccxt
        from tqdm import tqdm

        if exchange_id not in ccxt.exchanges:
            return _fail(f"Exchange {exchange_id} not found")

        exchange_class = getattr(ccxt, exchange_id)
        exchange = exchange_class({
            'enableRateLimit': True,
            'options': {'adjustForTimeDifference': True},
            'userAgent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
            'timeout': 10000,
        })
        redis_client = get_redis_client()

        safe_ex = sanitize_identifier(str(exchange_id))
        safe_symbol = sanitize_identifier(str(symbol).replace('/', '-'))
        safe_tf = sanitize_identifier(str(timeframe))
        filename = sanitize_filename(f"{safe_ex}_{safe_symbol}_{safe_tf}.csv", allowed_extensions=(".csv",))
        target_dir = get_user_scoped_dir(DATA_FEED_DIR, user_id, create=True) if user_id else DATA_FEED_DIR
        os.makedirs(target_dir, exist_ok=True)
        save_path = ensure_within_directory(target_dir, os.path.join(target_dir, filename))

        since = safe_parse_date(exchange, start_date)
        if since is None:
            return _fail(f"Invalid start_date format: {start_date}")

        if end_date:
            end_ts = safe_parse_date(exchange, end_date)
            if end_ts is None:
                return _fail(f"Invalid end_date format: {end_date}")
        else:
            end_ts = exchange.milliseconds()

        if os.path.exists(save_path):
            last_ts = get_last_timestamp(save_path)
            if last_ts:
                since = last_ts + 1

        total_duration = end_ts - since
        if total_duration <= 0:
            done_payload = {"status": "completed", "filename": filename, "message": "Data is already up to date."}
            publish_task_status('DOWNLOAD', self.request.id, 'completed', 100, done_payload, user_id=user_id)
            return done_payload

        start_ts = since
        mode = 'a' if os.path.exists(save_path) else 'w'
        consecutive_errors = 0
        max_consecutive_errors = 5

        with open(save_path, mode, newline='') as f:
            writer = csv.writer(f)
            if mode == 'w' or os.path.getsize(save_path) == 0:
                writer.writerow(['datetime', 'open', 'high', 'low', 'close', 'volume'])

            with tqdm(total=total_duration, unit="ms", desc=f"📥 {symbol}", ncols=80) as pbar:
                while True:
                    if self.request.id and redis_client.exists(f"abort_task:{self.request.id}"):
                        revoked = {"status": "Revoked", "message": "Stopped by user"}
                        publish_task_status('DOWNLOAD', self.request.id, 'REVOKED', 0, revoked, user_id=user_id)
                        return revoked

                    try:
                        if since >= end_ts:
                            break
                        exchange.timeout = 10000
                        candles = exchange.fetch_ohlcv(symbol, timeframe, since, limit=1000)
                        consecutive_errors = 0

                        if self.request.id and redis_client.exists(f"abort_task:{self.request.id}"):
                            revoked = {"status": "Revoked", "message": "Stopped by user"}
                            publish_task_status('DOWNLOAD', self.request.id, 'REVOKED', 0, revoked, user_id=user_id)
                            return revoked

                        if not candles:
                            break

                        rows = []
                        for c in candles:
                            if c[0] > end_ts:
                                continue
                            dt_str = datetime.utcfromtimestamp(c[0] / 1000.0).strftime('%Y-%m-%d %H:%M:%S')
                            rows.append([dt_str, c[1], c[2], c[3], c[4], c[5]])

                        if rows:
                            writer.writerows(rows)
                            f.flush()

                        current_ts = candles[-1][0]
                        if current_ts < since:
                            break
                        pbar.update(max(0, current_ts - since))
                        since = current_ts + 1

                        progress_pct = min(100, max(0, int(((current_ts - start_ts) / total_duration) * 100)))
                        self.update_state(state='PROGRESS', meta={'percent': progress_pct, 'status': 'Downloading...'})
                        publish_task_status('DOWNLOAD', self.request.id, 'processing', progress_pct, user_id=user_id)

                        if current_ts >= end_ts:
                            break

                    except (ccxt.BadSymbol, ccxt.BadRequest, ccxt.AuthenticationError) as fatal_e:
                        return _fail(f"Exchange rejected request: {fatal_e}")
                    except Exception as e:
                        consecutive_errors += 1
                        print(f"Fetch Error ({consecutive_errors}/{max_consecutive_errors}): {e}")
                        if consecutive_errors >= max_consecutive_errors:
                            return _fail(f"Download aborted after {max_consecutive_errors} consecutive errors: {e}")
                        time.sleep(min(10, 2 * consecutive_errors))
                        continue

        done_payload = {"status": "completed", "filename": filename}
        publish_task_status('DOWNLOAD', self.request.id, 'completed', 100, done_payload, user_id=user_id)
        return done_payload

    except Exception as e:
        return _fail(str(e))
    finally:
        if exchange is not None and hasattr(exchange, "close"):
            try:
                exchange.close()
            except Exception:
                pass


@celery_app.task(bind=True, soft_time_limit=1800, time_limit=1860)
def download_trades_task(self, exchange_id, symbol, start_date, end_date=None, user_id: int = None):
    from app.core.storage_isolation import (
        ensure_within_directory,
        get_user_scoped_dir,
        sanitize_filename,
        sanitize_identifier,
    )

    def _fail(msg: str):
        payload = {"status": "failed", "error": msg, "message": msg}
        publish_task_status('DOWNLOAD', self.request.id, 'failed', 0, payload, user_id=user_id)
        return payload

    exchange = None
    try:
        import ccxt
        from tqdm import tqdm

        if exchange_id not in ccxt.exchanges:
            return _fail(f"Exchange {exchange_id} not found")

        exchange_class = getattr(ccxt, exchange_id)
        exchange = exchange_class({
            'enableRateLimit': True,
            'options': {'adjustForTimeDifference': True},
            'userAgent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
            'timeout': 10000,
        })
        redis_client = get_redis_client()

        safe_ex = sanitize_identifier(str(exchange_id))
        safe_symbol = sanitize_identifier(str(symbol).replace('/', '-'))
        filename = sanitize_filename(f"trades_{safe_ex}_{safe_symbol}.csv", allowed_extensions=(".csv",))
        target_dir = get_user_scoped_dir(DATA_FEED_DIR, user_id, create=True) if user_id else DATA_FEED_DIR
        os.makedirs(target_dir, exist_ok=True)
        save_path = ensure_within_directory(target_dir, os.path.join(target_dir, filename))

        since = safe_parse_date(exchange, start_date)
        if since is None:
            return _fail(f"Invalid start_date format: {start_date}")

        if end_date:
            end_ts = safe_parse_date(exchange, end_date)
            if end_ts is None:
                return _fail(f"Invalid end_date format: {end_date}")
        else:
            end_ts = exchange.milliseconds()

        if os.path.exists(save_path):
            last_ts = get_last_timestamp(save_path)
            if last_ts:
                since = last_ts + 1

        total_duration = end_ts - since
        if total_duration <= 0:
            done_payload = {"status": "completed", "filename": filename, "message": "Trades already up to date."}
            publish_task_status('DOWNLOAD', self.request.id, 'completed', 100, done_payload, user_id=user_id)
            return done_payload

        start_ts = since
        mode = 'a' if os.path.exists(save_path) else 'w'
        consecutive_errors = 0
        max_consecutive_errors = 5

        with open(save_path, mode, newline='') as f:
            writer = csv.writer(f)
            if mode == 'w' or os.path.getsize(save_path) == 0:
                writer.writerow(['id', 'timestamp', 'datetime', 'symbol', 'side', 'price', 'amount', 'cost'])

            with tqdm(total=total_duration, unit="ms", desc=f"Tick {symbol}", ncols=80) as pbar:
                while True:
                    if self.request.id and redis_client.exists(f"abort_task:{self.request.id}"):
                        revoked = {"status": "Revoked", "message": "Stopped by user"}
                        publish_task_status('DOWNLOAD', self.request.id, 'REVOKED', 0, revoked, user_id=user_id)
                        return revoked

                    try:
                        if since >= end_ts:
                            break
                        exchange.timeout = 10000
                        fetch_params = {}
                        if exchange_id == 'mexc' and since:
                            fetch_params['until'] = min(since + 3600 * 1000, end_ts)

                        trades = exchange.fetch_trades(symbol, since, limit=1000, params=fetch_params)
                        consecutive_errors = 0

                        if self.request.id and redis_client.exists(f"abort_task:{self.request.id}"):
                            revoked = {"status": "Revoked", "message": "Stopped by user"}
                            publish_task_status('DOWNLOAD', self.request.id, 'REVOKED', 0, revoked, user_id=user_id)
                            return revoked

                        if not trades:
                            step = 3600 * 1000
                            since += step
                            pbar.update(step)
                            progress_pct = min(100, max(0, int(((since - start_ts) / total_duration) * 100)))
                            self.update_state(state='PROGRESS', meta={'percent': progress_pct, 'status': 'Fetching Trades... (Skipping empty window)'})
                            publish_task_status('DOWNLOAD', self.request.id, 'processing', progress_pct, user_id=user_id)
                            continue

                        rows = []
                        for t in trades:
                            if t['timestamp'] > end_ts:
                                continue
                            rows.append([t['id'], t['timestamp'], t['datetime'], t['symbol'], t['side'], t['price'], t['amount'], t['cost']])

                        if rows:
                            writer.writerows(rows)
                            f.flush()

                        current_ts = trades[-1]['timestamp']
                        if current_ts < since:
                            since += 3600 * 1000
                            continue
                        pbar.update(max(0, current_ts - since))
                        since = current_ts + 1

                        progress_pct = min(100, max(0, int(((current_ts - start_ts) / total_duration) * 100)))
                        self.update_state(state='PROGRESS', meta={'percent': progress_pct, 'status': 'Fetching Trades...'})
                        publish_task_status('DOWNLOAD', self.request.id, 'processing', progress_pct, user_id=user_id)

                        if current_ts >= end_ts:
                            break

                    except (ccxt.BadSymbol, ccxt.BadRequest, ccxt.AuthenticationError) as fatal_e:
                        return _fail(f"Exchange rejected request: {fatal_e}")
                    except Exception as e:
                        consecutive_errors += 1
                        print(f"Fetch Trades Error ({consecutive_errors}/{max_consecutive_errors}): {e}")
                        if consecutive_errors >= max_consecutive_errors:
                            return _fail(f"Trade download aborted after {max_consecutive_errors} consecutive errors: {e}")
                        time.sleep(min(10, 2 * consecutive_errors))
                        continue

        done_payload = {"status": "completed", "filename": filename}
        publish_task_status('DOWNLOAD', self.request.id, 'completed', 100, done_payload, user_id=user_id)
        return done_payload

    except Exception as e:
        return _fail(str(e))
    finally:
        if exchange is not None and hasattr(exchange, "close"):
            try:
                exchange.close()
            except Exception:
                pass

@celery_app.task(bind=True)
def fetch_and_store_sentiment(self):
    """
    Background Task: Fetch news, calculate sentiment score, and save to DB.
    """
    db = _new_db()
    try:
        # ✅ MOVED: Import moved here to prevent Circular Import
        from app.services.news_service import news_service
        from app.models import SentimentHistory
        
        print("🔄 Fetching periodic sentiment data...")
        
        import asyncio
        try:
            loop = asyncio.get_event_loop()
            if loop.is_closed():
                raise RuntimeError
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)

        if loop.is_closed():
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)
        
        news_items = loop.run_until_complete(news_service.fetch_news())

        if not news_items:
            print("⚠️ No news found to analyze.")
            return "No Data"

        total_score = 0
        sentiment_counts = {"Positive": 0, "Negative": 0, "Neutral": 0}

        for item in news_items:
            s_label = item.get('sentiment', 'Neutral')
            sentiment_counts[s_label] = sentiment_counts.get(s_label, 0) + 1
            if s_label == "Positive":
                total_score += 1
            elif s_label == "Negative":
                total_score -= 1
        
        count = len(news_items)
        avg_score = total_score / count if count > 0 else 0
        dominant = max(sentiment_counts, key=sentiment_counts.get)

        sentiment_entry = SentimentHistory(
            score=round(avg_score, 2),
            news_count=count,
            dominant_sentiment=dominant
        )
        db.add(sentiment_entry)
        db.commit()
        
        print(f"✅ Sentiment Saved: Score={avg_score}, Count={count}")
        return {"status": "saved", "score": avg_score}

    except Exception as e:
        print(f"❌ Sentiment Task Error: {e}")
        return {"status": "error", "message": str(e)}
    finally:
        db.close()

@celery_app.task
def prune_database():
    """
    Daily cleanup task to remove old sentiment data (retention: 30 days).
    """
    logger = get_task_logger("db_worker", "db_pruner.log")
    db = _new_db()
    try:
        count = MarketService().prune_old_sentiment_data(db)
        logger.info(f"✅ Pruned {count} old records from SentimentHistory.")
        return f"Pruned {count} records."
    except Exception as e:
        logger.error(f"❌ Pruning Error: {e}")
        return f"Error: {e}"
    finally:
        db.close()


@celery_app.task
def monitor_whale_movements():
    """
    Background task to monitor large value transfers on Ethereum.
    Uses Etherscan API via ChainService.
    """
    from app.services.chain_service import ChainService
    from app.models.whale_alert import WhaleAlert
    from asgiref.sync import async_to_sync
    import asyncio
    
    db = _new_db()
    try:
        print("🐋 Starting Whale Scan via Etherscan...")
        
        # Run async scan synchronously
        try:
            loop = asyncio.get_event_loop()
            if loop.is_closed():
                raise RuntimeError
        except RuntimeError:
            loop = asyncio.new_event_loop()
            asyncio.set_event_loop(loop)

        alerts = loop.run_until_complete(ChainService.scan_latest_block())
        
        if alerts:
            print(f"🚨 Found {len(alerts)} Whale Transactions!")
            for a in alerts:
                # Save to DB
                # Ensure we handle potential duplicates or just insert
                # Adapting alert object to WhaleAlert model
                alert_obj = WhaleAlert(
                    symbol="ETH",
                    volume=a['value_eth'],
                    price=a['value_usd'] / a['value_eth'] if a['value_eth'] else 0,
                    timestamp=datetime.fromtimestamp(a['timestamp']),
                    exchange="On-Chain" # Marking source
                )
                db.add(alert_obj)
            
            db.commit()
            try:
                from app.services.system_notification_service import SystemNotificationService

                top_alert = max(alerts, key=lambda x: float(x.get("value_usd", 0) or 0))
                tx_hash = str(top_alert.get("hash") or top_alert.get("timestamp") or int(time.time()))
                val_eth = float(top_alert.get("value_eth", 0) or 0)
                val_usd = float(top_alert.get("value_usd", 0) or 0)
                SystemNotificationService.emit_sync(
                    user_id=None,
                    category="market_alerts",
                    title=f"Whale Alert: {len(alerts)} Large ETH Transfer(s)",
                    message=f"Top Tx: {val_eth:,.2f} ETH (${val_usd:,.0f}) | Hash: {tx_hash[:14]}...",
                    event_type="whale_alert",
                    severity="warning",
                    meta={
                        "count": len(alerts),
                        "top_value_eth": round(val_eth, 2),
                        "top_value_usd": round(val_usd, 2),
                        "tx_hash": tx_hash,
                    },
                    dedup_key=f"whale:{tx_hash[:64]}",
                )
            except Exception as notif_ex:
                print(f"⚠️ Whale SysNotif emit skipped: {notif_ex}")
            return f"Found {len(alerts)} whales"
        
        return "No whales found"

    except Exception as e:
        print(f"❌ Whale Monitor Error: {e}")
        return f"Error: {e}"
    finally:
        db.close()

@celery_app.task
def execute_sor_child_order(user_id: int, exchange_id: str, symbol: str, side: str, amount: float, price: float = None, type: str = 'market'):
    """
    Executes a single split order (Child Order) for SOR.
    """
    import ccxt
    from app import models
    from app.core.security import decrypt_key
    
    db = _new_db()
    exchange = None
    try:
        print(f"⚡ Executing SOR Child Order: {side} {amount} {symbol} on {exchange_id}")
        
        # 1. Get API Key
        api_key_record = db.query(models.ApiKey).filter(
            models.ApiKey.user_id == user_id,
            models.ApiKey.exchange == exchange_id,
            models.ApiKey.is_enabled == True
        ).first()

        if not api_key_record:
            print(f"❌ SOR Failed: No API Key for user {user_id}")
            return "Failed: No API Key"

        # 2. Setup Exchange
        decrypted_secret = decrypt_key(api_key_record.secret_key)
        exchange_class = getattr(ccxt, exchange_id, None)
        
        if not exchange_class:
            return "Failed: Invalid Exchange"

        exchange = exchange_class({
            'apiKey': api_key_record.api_key,
            'secret': decrypted_secret,
            'enableRateLimit': True,
            'options': {
                'adjustForTimeDifference': True,
                'recvWindow': 60000 if exchange_id.lower() == 'mexc' else 10000
            },
        })
        
        # 3. Execute Order
        # Run async in sync celery worker
        import asyncio
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        
        async def _place():
            if type.lower() == 'market':
                return await exchange.create_market_order(symbol, side, amount)
            elif type.lower() == 'limit':
                return await exchange.create_limit_order(symbol, side, amount, price)
            return None
            
        order = loop.run_until_complete(_place())
        loop.close()
        
        print(f"✅ SOR Child Order Placed: {order['id']}")
        try:
            from app.services.system_notification_service import SystemNotificationService
            SystemNotificationService.emit_sync(
                user_id=user_id,
                category="manual_trade",
                title=f"SOR Child Order Filled: {symbol}",
                message=f"Exchange: {exchange_id}\nSide: {str(side).upper()} | Qty: {amount}\nOrder ID: {order['id']}",
                event_type="order_placed",
                severity="success",
                meta={"symbol": symbol, "exchange": exchange_id, "side": side, "order_id": str(order.get("id"))},
            )
        except Exception:
            pass
        return {"status": "success", "order_id": order['id']}

    except Exception as e:
        print(f"❌ SOR Execution Error: {e}")
        try:
            from app.services.system_notification_service import SystemNotificationService
            SystemNotificationService.emit_sync(
                user_id=user_id,
                category="manual_trade",
                title=f"SOR Child Order Failed: {symbol}",
                message=f"Exchange: {exchange_id}\nSide: {str(side).upper()} | Qty: {amount}\nError: {e}",
                event_type="order_failed",
                severity="critical",
                meta={"symbol": symbol, "exchange": exchange_id, "side": side},
            )
        except Exception:
            pass
        return {"status": "failed", "error": str(e)}
    
    finally:
        db.close()
        if exchange:
            # exchange.close() is async, skipping proper close in sync task for now or use run_until_complete
            pass 

@celery_app.task
def run_session_monitor_task():
    """
    Periodic Task: Check for trading session starts every minute.
    """
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        from app.services.session_monitor import SessionMonitorService
        loop.run_until_complete(SessionMonitorService.check_and_notify_sessions())
        return "Session check completed"
    except Exception as e:
        return f"Session check failed: {str(e)}"
    finally:
        loop.close()


@celery_app.task
def monitor_docker_logs():
    """
    Periodic Task: Scan all Docker container logs for ERROR and CRITICAL patterns
    and send Telegram notifications to users who have alerts enabled.
    WARNING-level events are intentionally suppressed to reduce noise.

    Runs every 60 seconds via Celery Beat.
    Uses Redis for 5-minute cooldown deduplication to prevent spam.
    """
    try:
        from app.services.log_monitor_service import (
            is_docker_daemon_configured,
            scan_docker_logs_and_notify,
            _get_log_monitor_users,
        )

        if not is_docker_daemon_configured():
            return "Docker log scan skipped (Docker daemon not mounted/configured)"

        # Pre-fetch DB data in sync context to avoid SQLAlchemy MissingGreenlet error
        active_users, wants_broadcast = _get_log_monitor_users()

        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop.run_until_complete(scan_docker_logs_and_notify(active_users=active_users, wants_broadcast=wants_broadcast))
        loop.close()
        return "Docker log scan completed"
    except Exception as e:
        import traceback
        print(f"❌ Docker Log Monitor Error: {traceback.format_exc()}", flush=True)
        return f"Docker log scan failed: {str(e)}"


@celery_app.task
def broadcast_container_logs():
    """
    Periodic Task: Stream ALL container logs to Redis 'container_logs' channel
    for live display in the frontend terminal widget.

    Runs every 10 seconds via Celery Beat.
    """
    try:
        from app.services.log_monitor_service import (
            is_docker_daemon_configured,
            publish_all_container_logs,
        )

        if not is_docker_daemon_configured():
            return "Broadcast skipped (Docker daemon not mounted/configured)"

        from app.models import User
        from app.models.notification import NotificationSettings

        # Pre-check in sync context whether any platform superuser wants live container logs
        # (avoids SQLAlchemy MissingGreenlet when querying inside async)
        db = _new_db()
        try:
            active_setting = (
                db.query(NotificationSettings)
                .join(User, User.id == NotificationSettings.user_id)
                .filter(
                    User.is_superuser == True,
                    User.is_active == True,
                    NotificationSettings.broadcast_live_logs == True,
                )
                .first()
            )
        finally:
            db.close()

        if not active_setting:
            return "Broadcast skipped (disabled in settings)"

        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        did_broadcast = loop.run_until_complete(publish_all_container_logs())
        loop.close()

        if did_broadcast:
            return "Container logs broadcasted"
        else:
            return "Broadcast skipped (disabled in settings)"
    except Exception as e:
        return f"Log broadcast failed: {str(e)}"

@celery_app.task
def prune_l2_data():
    """
    Periodic Task: Delete L2 OrderBook snapshots older than 24 hours to save space.
    NEW: Now auto-archives the data to a 10GB limited Parquet storage before deletion!
    """
    logger = get_task_logger("l2_pruner", "l2_pruner.log")
    db = _new_db()
    try:
        from app.models.orderbook_snapshot import OrderBookSnapshot
        from datetime import datetime, timedelta, timezone
        
        threshold = datetime.now(timezone.utc) - timedelta(hours=24)
        
        # 1. Fetch records to be deleted
        old_snapshots = db.query(OrderBookSnapshot).filter(OrderBookSnapshot.timestamp < threshold).all()
        
        if not old_snapshots:
            logger.info("No L2 snapshots older than 24 hours to prune.")
            return "No data to prune."

        # Check auto-archiver setting
        from app.utils import get_redis_client
        r = get_redis_client()
        status = r.get("global_auto_archiver_enabled")
        auto_archiver_enabled = status in (b"true", "true")

        # 2. Archive records to Parquet (includes 10GB smart management)
        if auto_archiver_enabled:
            from app.services.dataset_archiver import DatasetArchiver

            def log_proxy(msg):
                logger.info(msg)
                
            success = DatasetArchiver.archive_snapshots(old_snapshots, add_log_func=log_proxy)
            
            if not success:
                logger.error("Failed to archive L2 snapshots. Aborting deletion to prevent data loss.")
                return "Archiving failed. Deletion aborted."
        else:
            logger.info("Auto-Archiver is disabled in settings. Skipping archiving.")

        # 3. Safe Deletion
        deleted_count = db.query(OrderBookSnapshot).filter(OrderBookSnapshot.timestamp < threshold).delete()
        db.commit()
        
        msg = f"Archived and Pruned {deleted_count} L2 snapshots older than 24 hours."
        logger.info(msg)
        return msg
    except Exception as e:
        db.rollback()
        logger.error(f"Failed to prune L2 data: {e}")
        return f"Error: {str(e)}"
    finally:
        db.close()

@celery_app.task
def auto_retrain_models():
    """
    Periodic Task: Check if any Crypto CustomMLModel with auto_retrain=1 needs retraining.
    Creates a ModelTrainingJob with proper config/algorithm and dispatches it asynchronously
    to celery_train_model_task on the 'heavy' queue so --max-tasks-per-child=1 frees RAM
    cleanly between models.
    """
    logger = get_task_logger("auto_retrain", "auto_retrain.log")
    db = _new_db()
    try:
        from app.models.ml_model import CustomMLModel, ModelVersion
        from app.models import ModelTrainingJob, TrainingStatus
        from datetime import datetime
        import uuid

        now = datetime.utcnow()

        # Restrict strictly to Crypto models (Forex has its own training engine)
        models_to_check = (
            db.query(CustomMLModel)
            .filter(
                CustomMLModel.is_auto_retrain == 1,
                CustomMLModel.market_type != "forex",
            )
            .all()
        )

        dispatched_count = 0
        for model in models_to_check:
            interval_hours = model.retrain_interval_hours or 6
            if interval_hours <= 0:
                interval_hours = 6

            # Active-job guard: never queue a duplicate retrain if one is already PENDING/RUNNING/PAUSED
            active_jobs = (
                db.query(ModelTrainingJob)
                .filter(
                    ModelTrainingJob.user_id == model.user_id,
                    ModelTrainingJob.status.in_([TrainingStatus.PENDING, TrainingStatus.RUNNING, TrainingStatus.PAUSED]),
                )
                .all()
            )
            already_active = False
            for aj in active_jobs:
                aj_cfg = aj.config if isinstance(aj.config, dict) else {}
                if aj.output_model_id == model.id or aj_cfg.get("target_model_id") == model.id or aj_cfg.get("incremental_retrain_model_id") == model.id:
                    already_active = True
                    break
            if already_active:
                logger.info(f"Skipping auto-retrain for model {model.id}: active training job already exists.")
                continue

            # Check the last active version's upload date
            last_version = (
                db.query(ModelVersion)
                .filter(ModelVersion.model_id == model.id)
                .order_by(ModelVersion.upload_date.desc())
                .first()
            )
            last_trained_time = last_version.upload_date if last_version else model.created_at
            if last_trained_time is None:
                continue
            if last_trained_time.tzinfo is not None:
                last_trained_time = last_trained_time.replace(tzinfo=None)

            hours_since_last = (now - last_trained_time).total_seconds() / 3600.0
            if hours_since_last < interval_hours:
                continue

            logger.info(f"Auto-Retraining model {model.id} ({model.name}). Hours since last: {hours_since_last:.2f}")

            # Resolve active version metadata fallback when original_job is missing
            active_v = None
            if model.active_version_id:
                active_v = db.query(ModelVersion).filter(ModelVersion.id == model.active_version_id).first()
            if active_v is None:
                active_v = last_version

            meta = {}
            if active_v:
                candidate_meta = [active_v.metadata_path]
                if active_v.file_path:
                    candidate_meta.append(os.path.splitext(active_v.file_path)[0] + ".json")
                    candidate_meta.append(os.path.join(os.path.dirname(active_v.file_path), "metadata.json"))
                for mp in candidate_meta:
                    if mp and os.path.exists(mp):
                        try:
                            with open(mp, "r", encoding="utf-8") as f:
                                loaded = json.load(f)
                                if isinstance(loaded, dict):
                                    meta = loaded
                                    break
                        except Exception:
                            pass

            # Prefer original_job for exact algorithm & config (avoids display names like "XGBoost --> LightGBM")
            original_job = (
                db.query(ModelTrainingJob)
                .filter(
                    ModelTrainingJob.output_model_id == model.id,
                    ModelTrainingJob.user_id == model.user_id,
                )
                .order_by(ModelTrainingJob.created_at.desc())
                .first()
            )

            if original_job:
                symbol = original_job.symbol
                timeframe = original_job.timeframe
                algorithm = original_job.algorithm
                base_config = dict(original_job.config) if isinstance(original_job.config, dict) else {}
            else:
                symbol = meta.get("symbol") or (model.name.split(" ")[0] if " " in model.name else "BTC/USDT")
                timeframe = meta.get("timeframe") or "1m"
                raw_algo = meta.get("algorithm") or model.model_type
                # Unwrap cross-algo display name "Source --> Target" if needed
                if isinstance(raw_algo, str) and "-->" in raw_algo:
                    raw_algo = raw_algo.split("-->")[-1].strip()
                algorithm = raw_algo
                base_config = {
                    "dataset_type": meta.get("dataset_type", "ohlcv"),
                    "indicators": meta.get("indicators", []),
                    "l2_features": meta.get("l2_features", []),
                    "trade_features": meta.get("trade_features", []),
                    "plp_features": meta.get("plp_features", []),
                    "prediction_target": meta.get("prediction_target", "classification"),
                }
                if base_config.get("dataset_type") == "hybrid_deep" and meta.get("trade_features"):
                    base_config["hybrid_deep_trade_features"] = meta["trade_features"]

            # Never pass untrusted previous_model_path in config; ml_training_engine resolves server-side from target_model_id
            base_config.pop("previous_model_path", None)
            has_checkpoint = bool(active_v and active_v.file_path and os.path.exists(active_v.file_path))

            job_id = f"train_auto_{int(time.time() * 1000)}_{uuid.uuid4().hex[:6]}"
            celery_task_id = f"{job_id}_{uuid.uuid4().hex[:6]}"

            base_config.update({
                "target_model_id": model.id,
                "is_auto_retrain": True,
                "retrain_interval_hours": interval_hours,
                "data_lookback_hours": getattr(model, "data_lookback_hours", 6) or 6,
                "epochs": base_config.get("epochs", 10),
                "fine_tune": has_checkpoint,
                "celery_task_id": celery_task_id,
            })

            job = ModelTrainingJob(
                id=job_id,
                user_id=model.user_id,
                symbol=symbol,
                timeframe=timeframe,
                algorithm=algorithm,
                market_type="crypto",
                config=base_config,
                status=TrainingStatus.PENDING,
                progress=0.0,
                logs=["Auto-retrain job queued..."],
            )
            db.add(job)
            db.commit()
            db.refresh(job)

            try:
                from app.core.task_ownership import register_task_owner
                register_task_owner(celery_task_id, model.user_id)
            except Exception:
                pass

            try:
                celery_train_model_task.apply_async(args=[job_id], task_id=celery_task_id, queue="heavy")
                dispatched_count += 1
                logger.info(f"Dispatched auto-retrain job {job_id} (task_id={celery_task_id}) for model {model.id}.")
            except Exception as dispatch_ex:
                job.status = TrainingStatus.FAILED
                job.error_message = f"Failed to enqueue auto-retrain: {dispatch_ex}"[:1000]
                db.commit()
                logger.error(f"Failed to dispatch auto-retrain for model {model.id}: {dispatch_ex}")

        msg = f"Auto-retrained {dispatched_count} models."
        logger.info(msg)
        return msg

    except Exception as e:
        logger.error(f"Auto-retrain failed: {e}")
        return f"Error: {str(e)}"
    finally:
        db.close()


def _send_auto_retrain_terminal_notification(db, job_id: str, succeeded: bool, fallback_error: str = None):
    """Send verified terminal Telegram + in-app notification for completed/failed auto-retrain jobs."""
    try:
        from app.models import ModelTrainingJob, TrainingStatus
        from app.models.ml_model import CustomMLModel, ModelVersion
        from app.services.notification import NotificationService

        db.expire_all()
        job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
        if not job or not isinstance(job.config, dict) or not job.config.get("is_auto_retrain"):
            return

        target_id = job.config.get("target_model_id") or job.output_model_id
        model = db.query(CustomMLModel).filter(CustomMLModel.id == target_id).first() if target_id else None
        model_name = model.name if model else f"{job.symbol} {job.algorithm}"
        interval_h = (model.retrain_interval_hours or 6) if model else job.config.get("retrain_interval_hours", 6)

        if succeeded and job.status == TrainingStatus.COMPLETED:
            latest_version = (
                db.query(ModelVersion)
                .filter(ModelVersion.model_id == target_id)
                .order_by(ModelVersion.upload_date.desc())
                .first()
                if target_id
                else None
            )
            version_str = f"v{latest_version.version:.1f}" if latest_version else "N/A"
            accuracy_str = f"{latest_version.accuracy:.2%}" if (latest_version and latest_version.accuracy is not None) else "N/A"
            f1_str = f"{latest_version.f1_score:.4f}" if (latest_version and latest_version.f1_score is not None) else "N/A"
            telegram_msg = (
                f"🤖 *Auto-Retrain Completed!*\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📦 *Model:* {model_name}\n"
                f"🔖 *New Version:* {version_str}\n"
                f"🧠 *Algorithm:* {job.algorithm}\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📊 *Performance:*\n"
                f"  • Accuracy: {accuracy_str}\n"
                f"  • F1 Score: {f1_str}\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"⏭️ *Next Retrain:* ~{interval_h}h later\n"
                f"✅ Model is now active in ML Registry."
            )
        elif job.status == TrainingStatus.FAILED or not succeeded:
            err_text = (job.error_message or fallback_error or "Unknown training error").strip()
            if "cancelled" in err_text.lower() and "user" in err_text.lower():
                return
            telegram_msg = (
                f"❌ *Auto-Retrain Failed!*\n"
                f"━━━━━━━━━━━━━━━━━━\n"
                f"📦 *Model:* {model_name}\n"
                f"🧠 *Algorithm:* {job.algorithm}\n"
                f"⚠️ *Error:* {err_text[:200]}"
            )
        else:
            return

        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop.run_until_complete(
            NotificationService.send_message(
                db,
                job.user_id,
                telegram_msg,
                parse_mode="Markdown",
                in_app_category="ml_training",
            )
        )
        loop.close()
    except Exception:
        pass


@celery_app.task(name="app.tasks.reap_stale_training_jobs")
def reap_stale_training_jobs():
    """
    Periodic Task: Detect ML training jobs stuck in RUNNING whose worker died
    (e.g. OOM-kill / SIGKILL) by checking Redis TTL heartbeats (`job_hb:{job_id}`).
    Marks stale jobs (> 3 minutes old with no active heartbeat) as FAILED so
    users and the queue ETA banner are never blocked forever.
    """
    logger = get_task_logger("ml_worker", "ml_training.log")
    db = _new_db()
    reaped = 0
    try:
        from app.models import ModelTrainingJob, TrainingStatus
        from datetime import datetime, timedelta, timezone

        r = utils.get_redis_client()
        now_utc = datetime.now(timezone.utc)
        grace_cutoff = now_utc - timedelta(minutes=3)

        running_jobs = (
            db.query(ModelTrainingJob)
            .filter(
                ModelTrainingJob.status == TrainingStatus.RUNNING,
                ModelTrainingJob.market_type != "forex",
            )
            .all()
        )
        for job in running_jobs:
            # Skip standalone data collector subprocess jobs (they do not write job_hb keys)
            cfg = job.config if isinstance(job.config, dict) else {}
            if cfg.get("dataset_type") in ("l2_collector", "hybrid_collector"):
                continue

            ref_ts = job.updated_at or job.created_at
            if ref_ts is not None:
                ref_utc = ref_ts.replace(tzinfo=timezone.utc) if ref_ts.tzinfo is None else ref_ts.astimezone(timezone.utc)
                if ref_utc > grace_cutoff:
                    continue

            if r.exists(f"job_hb:{job.id}"):
                continue

            job.status = TrainingStatus.FAILED
            job.error_message = "Worker terminated unexpectedly (OOM kill or lost heartbeat)."
            logs = list(job.logs) if isinstance(job.logs, list) else []
            logs.append(f"[{datetime.utcnow().strftime('%H:%M:%S')}] ❌ Marked FAILED by stale-job reaper: worker heartbeat expired.")
            job.logs = logs
            try:
                r.delete(f"job_worker_{job.id}")
            except Exception:
                pass
            reaped += 1

        if reaped > 0:
            db.commit()
            logger.warning(f"🧹 Reaped {reaped} stale RUNNING ML training job(s) with expired heartbeats.")
        return f"Reaped {reaped} stale jobs."
    except Exception as e:
        db.rollback()
        logger.error(f"Stale training job reaper error: {e}")
        return f"Error: {e}"
    finally:
        db.close()


def _emit_ml_training_job_status(db, job_id: str, fallback_error: str = None):
    """Emit ml_training completion/failure notification if not handled by auto_retrain_models."""
    try:
        from app.models import ModelTrainingJob, TrainingStatus
        from app.models.ml_model import ModelVersion
        from app.services.system_notification_service import SystemNotificationService

        db.expire_all()
        job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
        if not job or not job.user_id:
            return
        if isinstance(job.config, dict) and job.config.get("is_auto_retrain"):
            return

        meta = {
            "job_id": job_id,
            "model_id": job.output_model_id,
            "symbol": job.symbol,
            "algorithm": job.algorithm,
        }

        if job.status == TrainingStatus.COMPLETED:
            mv = None
            if job.output_model_id:
                mv = (
                    db.query(ModelVersion)
                    .filter(ModelVersion.model_id == job.output_model_id)
                    .order_by(ModelVersion.upload_date.desc())
                    .first()
                )
            acc_part = ""
            if mv is not None and mv.accuracy is not None:
                meta["accuracy"] = round(float(mv.accuracy) * 100, 2)
                acc_part = f" | Accuracy: {mv.accuracy:.2%}"
            if mv is not None and mv.f1_score is not None:
                meta["f1_score"] = round(float(mv.f1_score), 4)
                acc_part += f" | F1: {mv.f1_score:.4f}"

            SystemNotificationService.emit_sync(
                user_id=job.user_id,
                category="ml_training",
                title=f"Training Completed: {job.symbol}",
                message=f"Algorithm: {job.algorithm}{acc_part}",
                event_type="job_completed",
                severity="success",
                meta=meta,
                dedup_key=f"train_done:{job_id}",
            )
        elif job.status == TrainingStatus.FAILED or fallback_error:
            err_text = (job.error_message or fallback_error or "Training job failed").strip()
            if "cancelled" in err_text.lower() and "user" in err_text.lower():
                return
            SystemNotificationService.emit_sync(
                user_id=job.user_id,
                category="ml_training",
                title=f"Training Failed: {job.symbol}",
                message=f"Algorithm: {job.algorithm} | Error: {err_text[:200]}",
                event_type="job_failed",
                severity="critical",
                meta=meta,
                dedup_key=f"train_fail:{job_id}",
            )
    except Exception:
        pass


@celery_app.task(bind=True, max_retries=1)
def celery_train_model_task(self, job_id: str):
    """
    Background Celery task that wraps the heavy ML training engine.
    Checks terminal DB job status so failures/pauses/cancellations are never misreported as success.
    """
    from app.services.ml_training_engine import train_model_task
    from app.models import ModelTrainingJob, TrainingStatus
    logger = get_task_logger("ml_worker", "ml_training.log")
    
    logger.info(f"🚀 Celery picked up ML Training Job: {job_id}")
    
    db = _new_db()
    try:
        task_id = getattr(getattr(self, "request", None), "id", None)
        result = train_model_task(job_id=job_id, db=db, expected_task_id=task_id)

        if result == "superseded":
            logger.info(f"⏭️ Celery ML Training Job Superseded (yielded to newer run): {job_id}")
            return {"status": "superseded", "job_id": job_id}
        if result == "skipped_completed":
            logger.info(f"⏭️ Celery ML Training Job Already Completed (duplicate skipped): {job_id}")
            return {"status": "skipped_already_completed", "job_id": job_id}

        succeeded = (result is True)
        db.expire_all()
        job = db.query(ModelTrainingJob).filter(ModelTrainingJob.id == job_id).first()
        final_status = job.status if job else None

        _emit_ml_training_job_status(db, job_id)
        _send_auto_retrain_terminal_notification(db, job_id, succeeded=bool(succeeded and final_status == TrainingStatus.COMPLETED))

        if final_status == TrainingStatus.COMPLETED and succeeded:
            logger.info(f"✅ Celery ML Training Job Completed: {job_id}")
            return {"status": "success", "job_id": job_id}
        elif final_status == TrainingStatus.PAUSED:
            logger.info(f"⏸️ Celery ML Training Job Paused: {job_id}")
            return {"status": "paused", "job_id": job_id}
        else:
            err_msg = (job.error_message if job and job.error_message else "Training did not complete")
            logger.error(f"❌ Celery ML Training Job Ended Non-Success ({final_status}) {job_id}: {err_msg}")
            return {"status": "error", "job_id": job_id, "error": err_msg}
    except Exception as e:
        logger.error(f"❌ Celery ML Training Job Failed {job_id}: {str(e)}")
        _emit_ml_training_job_status(db, job_id, fallback_error=str(e))
        _send_auto_retrain_terminal_notification(db, job_id, succeeded=False, fallback_error=str(e))
        import traceback
        traceback.print_exc()
        return {"status": "error", "job_id": job_id, "error": str(e)}
    finally:
        db.close()


@celery_app.task(bind=True)
def evaluate_model_drift_task(self):
    """
    Phase 3: Model Drift Monitoring
    Evaluates predictions from PredictionLog.
    Checks if the actual market price moved in the predicted direction.
    Updates the log and triggers alerts if accuracy is too low.
    """
    from app.models.prediction_log import PredictionLog
    from app.models.ml_model import CustomMLModel
    from app.services.notification import NotificationService
    from datetime import timedelta
    
    logger = get_task_logger("drift_monitor", "drift.log")
    logger.info("🔍 Starting Model Drift Evaluation")
    
    db = _new_db()
    try:
        # Find unevaluated logs older than 2 hours to ensure data is available
        cutoff_time = datetime.utcnow() - timedelta(hours=2)
        unevaluated = db.query(PredictionLog).filter(
            PredictionLog.actual_outcome_price == None,
            PredictionLog.timestamp < cutoff_time
        ).all()
        
        if not unevaluated:
            logger.info("No unevaluated predictions found.")
            return "No unevaluated logs."
            
        import ccxt
        exchange = ccxt.binance({'enableRateLimit': True})
        models_to_check = set()
        
        for log in unevaluated:
            try:
                # Fetch the price 1 hour after the prediction
                target_time = int((log.timestamp + timedelta(hours=1)).timestamp() * 1000)
                # Preserve unified CCXT symbol format (e.g. "BTC/USDT" or "BTC/USDC")
                symbol_ccxt = log.symbol.split(':')[0].strip()
                
                # Fetch 1m candle near that time to get a precise price
                candles = exchange.fetch_ohlcv(symbol_ccxt, '1m', since=target_time, limit=1)
                
                if candles:
                    actual_price = candles[0][4] # Close price
                    log.actual_outcome_price = actual_price
                    
                    if log.predicted_signal == "BUY":
                        log.is_correct = actual_price > log.predicted_price
                    elif log.predicted_signal == "SELL":
                        log.is_correct = actual_price < log.predicted_price
                    else:
                        log.is_correct = None
                        
                    models_to_check.add(log.model_id)
            except Exception as e:
                logger.error(f"Error evaluating log {log.id}: {e}")
                
        db.commit()
        
        # Check rolling accuracy for affected models
        for model_id in models_to_check:
            recent_logs = db.query(PredictionLog).filter(
                PredictionLog.model_id == model_id,
                PredictionLog.is_correct != None
            ).order_by(PredictionLog.timestamp.desc()).limit(100).all()
            
            if len(recent_logs) >= 10: # Lowered threshold to 10 for faster feedback
                correct_count = sum(1 for l in recent_logs if l.is_correct)
                accuracy = correct_count / len(recent_logs)
                
                logger.info(f"Model {model_id} Accuracy: {accuracy*100:.2f}% ({correct_count}/{len(recent_logs)})")
                
                if accuracy < 0.45: # 45% threshold
                    logger.warning(f"🚨 DRIFT DETECTED for Model {model_id}! Accuracy: {accuracy*100:.2f}%")
                    model_record = db.query(CustomMLModel).filter(CustomMLModel.id == model_id).first()
                    if model_record and model_record.user_id:
                        import asyncio
                        msg = f"🚨 **Model Drift Alert** 🚨\nYour ML Model '{model_record.name}' accuracy has dropped to {accuracy*100:.1f}% over the last {len(recent_logs)} predictions.\nConsider retraining it from the ML Studio."
                        
                        try:
                            loop = asyncio.get_event_loop()
                            if loop.is_closed():
                                raise RuntimeError
                        except RuntimeError:
                            loop = asyncio.new_event_loop()
                            asyncio.set_event_loop(loop)
                            
                        loop.run_until_complete(
                            NotificationService.send_message(
                                db,
                                model_record.user_id,
                                msg,
                                in_app_category="ml_training",
                                skip_in_app=True,
                            )
                        )
                        try:
                            from app.services.system_notification_service import SystemNotificationService

                            SystemNotificationService.emit_sync(
                                user_id=model_record.user_id,
                                category="ml_training",
                                title=f"Model Drift Alert: {model_record.name}",
                                message=(
                                    f"Accuracy dropped to {accuracy*100:.1f}% over the last {len(recent_logs)} predictions. "
                                    "Consider retraining from ML Studio."
                                ),
                                event_type="model_drift",
                                severity="critical",
                                meta={
                                    "model_id": model_id,
                                    "accuracy": round(accuracy * 100, 2),
                                    "action_retrain": True,
                                },
                                dedup_key=f"drift:{model_id}:{datetime.utcnow().strftime('%Y%m%d%H')}",
                            )
                        except Exception:
                            pass
                        
        # --- DATA RETENTION POLICY: Cleanup Old Logs ---
        cleanup_cutoff = datetime.utcnow() - timedelta(days=14)
        deleted_count = db.query(PredictionLog).filter(PredictionLog.timestamp < cleanup_cutoff).delete(synchronize_session=False)
        if deleted_count > 0:
            db.commit()
            logger.info(f"🧹 Cleaned up {deleted_count} old prediction logs (older than 14 days).")
            
    except Exception as e:
        logger.error(f"Drift Evaluation Error: {e}")
        db.rollback()
    finally:
        db.close()

@celery_app.task(bind=True, max_retries=1)
def celery_forex_train_model_task(self, job_id: str):
    """
    Background Celery task that wraps the Forex ML training engine.
    """
    from app.services.forex_ml_training_engine import run_forex_training_job
    logger = get_task_logger("forex_worker", "forex_ml_training.log")
    
    logger.info(f"🚀 Celery picked up Forex ML Training Job: {job_id}")
    
    try:
        run_forex_training_job(job_id=job_id)
        logger.info(f"✅ Celery Forex ML Training Job Completed: {job_id}")
        return {"status": "success", "job_id": job_id}
    except Exception as e:
        logger.error(f"❌ Celery Forex ML Training Job Failed {job_id}: {str(e)}")
        import traceback
        traceback.print_exc()
        return {"status": "error", "job_id": job_id, "error": str(e)}

@celery_app.task(bind=True, max_retries=1)
def parse_tickstory_csv_task(self, symbol: str, input_csv_path: str, job_id: str):
    """
    Background Celery task that parses a large Tickstory CSV upload.
    """
    import sys
    import os
    scripts_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'scripts'))
    if scripts_dir not in sys.path:
        sys.path.append(scripts_dir)
        
    try:
        from tickstory_parser import run_tickstory_parser
    except ImportError:
        # Fallback if script path issues
        sys.path.insert(0, os.getcwd())
        from scripts.tickstory_parser import run_tickstory_parser
        
    logger = get_task_logger("forex_worker", "tickstory_parser.log")
    
    logger.info(f"🚀 Celery picked up Tickstory parsing for: {symbol}")
    
    try:
        run_tickstory_parser(symbol, input_csv_path, job_id)
        logger.info(f"✅ Celery Tickstory parsing completed: {job_id}")
        return {"status": "success", "job_id": job_id}
    except Exception as e:
        logger.error(f"❌ Celery Tickstory Parsing Failed {job_id}: {str(e)}")
        import traceback
        traceback.print_exc()
        return {"status": "error", "job_id": job_id, "error": str(e)}

@celery_app.task(bind=True, name="merge_hybrid_dataset_task")
def merge_hybrid_dataset_task(self, job_id: str, symbol: str, ohlcv_file: str, tick_file: str, strategy: str):
    import sys
    import os
    scripts_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'scripts'))
    if scripts_dir not in sys.path:
        sys.path.append(scripts_dir)
        
    try:
        from merge_hybrid import merge_hybrid_dataset
    except ImportError:
        sys.path.insert(0, os.getcwd())
        from scripts.merge_hybrid import merge_hybrid_dataset
        
    logger = get_task_logger("forex_worker", "merge_hybrid.log")
    logger.info(f"🚀 Celery picked up Hybrid Dataset Merge for: {symbol}")
    
    try:
        merge_hybrid_dataset(job_id, symbol, ohlcv_file, tick_file, strategy)
        logger.info(f"✅ Celery Hybrid Merge completed: {job_id}")
        return {"status": "success", "job_id": job_id}
    except Exception as e:
        logger.error(f"❌ Celery Hybrid Merge Failed {job_id}: {str(e)}")
        import traceback
        traceback.print_exc()
        return {"status": "error", "job_id": job_id, "error": str(e)}

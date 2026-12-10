import asyncio
import logging
from datetime import datetime, timezone
from app.core.celery_app import celery_app

logger = logging.getLogger(__name__)


@celery_app.task(name="run_forex_bots_task")
def run_forex_bots_task():
    """
    Background job that evaluates active multi-tenant ForexBots using real/paper broker adapters,
    manages open Paper SL/TP & Breakeven protection, and executes new signals through ForexRiskGuard.
    """
    from app.db.session import SessionLocal
    from app.forex import models
    from app.forex.services.base_broker import pips_to_price_delta, price_diff_to_pips
    from app.forex.services.broker_factory import ForexBrokerFactory
    from app.forex.services.engine import forex_engine
    from app.forex.services.footprint_engine import (
        evaluate_footprint_bot_confirmation,
        forex_footprint_store,
        get_sub_timeframe,
    )
    from app.forex.services.quant import (
        STRENGTH_BASKET_PAIRS,
        evaluate_hawkes_bot_confirmation,
        evaluate_liquidity_heatmap_bot_confirmation,
        evaluate_regime_bot_confirmation,
        evaluate_session_vwap_bot_confirmation,
        evaluate_smt_bot_confirmation,
        evaluate_toxicity_bot_confirmation,
        forex_hawkes_store,
        forex_toxicity_store,
        read_hawkes_telemetry_redis_sync,
        read_toxicity_telemetry_redis_sync,
        resolve_smt_peer,
    )
    from app.forex.services.ws_manager import forex_ws_manager
    from app.forex.services.strategies import evaluate_forex_strategy

    db = SessionLocal()
    try:
        active_bots = db.query(models.ForexBot).filter(models.ForexBot.status == "active").all()
        if not active_bots:
            return "No active bots."

        logger.info(f"Running algo loop for {len(active_bots)} active Forex bots.")

        async def _process_all():
            from app.core.user_log_context import bind_user_log_context, reset_user_log_context
            from app.core.user_logs import emit_user_log_sync

            for bot in active_bots:
                ctx_tokens = bind_user_log_context(bot.owner_id, "Forex", source="bot") if bot.owner_id else None
                try:
                    broker = ForexBrokerFactory.resolve_for_user(
                        db=db,
                        user_id=bot.owner_id or 0,
                        broker=bot.broker or "exness",
                        broker_account_id=bot.broker_account_id,
                        allow_paper_fallback=True,
                    )
                    bot_cfg_raw = bot.config or {}
                    candle_limit = (
                        200
                        if (
                            bot_cfg_raw.get("require_session_vwap_gate")
                            or bot_cfg_raw.get("require_regime_gate")
                            or bot_cfg_raw.get("require_toxicity_gate")
                            or bot_cfg_raw.get("require_hawkes_gate")
                            or bot_cfg_raw.get("require_smt_gate")
                            or bot_cfg_raw.get("require_heatmap_gate")
                        )
                        else 60
                    )
                    candles = await broker.get_candles(
                        symbol=bot.pair,
                        timeframe=bot.timeframe or "15m",
                        limit=candle_limit,
                    )
                    if len(candles) < 30:
                        continue

                    latest_px = candles[-1].close
                    open_trade = (
                        db.query(models.ForexTrade)
                        .filter(
                            models.ForexTrade.bot_id == bot.id,
                            models.ForexTrade.status == "OPEN",
                        )
                        .first()
                    )

                    # Manage existing open trade (Breakeven + Paper SL/TP check)
                    if open_trade:
                        cfg = bot.config or {}
                        is_buy = open_trade.side == "BUY"
                        diff = (latest_px - open_trade.entry_price) if is_buy else (open_trade.entry_price - latest_px)
                        pips = price_diff_to_pips(bot.pair, diff)

                        # Auto Breakeven check
                        be_trigger = float(cfg.get("breakeven_trigger") or (15.0 if cfg.get("enable_breakeven") else 0))
                        if be_trigger > 0 and pips >= be_trigger and open_trade.stop_loss != open_trade.entry_price:
                            if open_trade.is_paper:
                                open_trade.stop_loss = open_trade.entry_price
                                db.commit()
                            elif open_trade.external_position_id:
                                await broker.modify_position_sltp(
                                    position_id=open_trade.external_position_id,
                                    stop_loss_price=open_trade.entry_price,
                                    symbol=bot.pair,
                                )
                                open_trade.stop_loss = open_trade.entry_price
                                db.commit()
                            if bot.owner_id:
                                emit_user_log_sync(
                                    bot.owner_id,
                                    "Forex",
                                    "INFO",
                                    f"[ForexBot #{bot.id}] Moved SL to Breakeven on {bot.pair} ({pips:.1f} pips)",
                                    source="bot",
                                )

                        # Trailing Stop update
                        trail_dist = float(cfg.get("trailing_stop") or (15.0 if cfg.get("enable_trailing_stop") else 0))
                        if trail_dist > 0 and pips > trail_dist:
                            delta = pips_to_price_delta(bot.pair, trail_dist)
                            new_sl = round(latest_px - delta if is_buy else latest_px + delta, 5)
                            should_move = (
                                (is_buy and (open_trade.stop_loss is None or new_sl > open_trade.stop_loss))
                                or (not is_buy and (open_trade.stop_loss is None or new_sl < open_trade.stop_loss))
                            )
                            if should_move:
                                if open_trade.is_paper:
                                    open_trade.stop_loss = new_sl
                                    db.commit()
                                elif open_trade.external_position_id:
                                    await broker.modify_position_sltp(
                                        position_id=open_trade.external_position_id,
                                        stop_loss_price=new_sl,
                                        symbol=bot.pair,
                                    )
                                    open_trade.stop_loss = new_sl
                                    db.commit()

                        # Paper SL / TP hit simulation
                        if open_trade.is_paper:
                            hit_sl = open_trade.stop_loss and (
                                (is_buy and latest_px <= open_trade.stop_loss)
                                or (not is_buy and latest_px >= open_trade.stop_loss)
                            )
                            hit_tp = open_trade.take_profit and (
                                (is_buy and latest_px >= open_trade.take_profit)
                                or (not is_buy and latest_px <= open_trade.take_profit)
                            )
                            if hit_sl or hit_tp:
                                exit_px = open_trade.stop_loss if hit_sl else open_trade.take_profit
                                close_diff = (exit_px - open_trade.entry_price) if is_buy else (open_trade.entry_price - exit_px)
                                final_pips = price_diff_to_pips(bot.pair, close_diff)
                                final_pnl = round(final_pips * (open_trade.lot_size * 10.0), 2)
                                open_trade.exit_price = exit_px
                                open_trade.pips_gained = final_pips
                                open_trade.pnl = final_pnl
                                open_trade.status = "CLOSED"
                                open_trade.closed_at = datetime.now(timezone.utc)
                                bot.total_pips = round((bot.total_pips or 0.0) + final_pips, 2)
                                bot.total_pnl = round((bot.total_pnl or 0.0) + final_pnl, 2)
                                db.commit()
                                if bot.owner_id:
                                    reason = "TP" if hit_tp else "SL"
                                    emit_user_log_sync(
                                        bot.owner_id,
                                        "Forex",
                                        "INFO",
                                        f"[ForexBot #{bot.id}] Closed {bot.pair} via {reason} @ {exit_px} (PnL: ${final_pnl:+.2f})",
                                        source="bot",
                                    )
                        continue  # Avoid duplicate concurrent positions for the same bot

                    signal = evaluate_forex_strategy(bot.strategy, candles)
                    if signal:
                        cfg = bot.config or {}
                        if cfg.get("require_footprint_confirmation"):
                            fp_mode = str(cfg.get("footprint_confirm_mode") or "balanced")
                            bot_tf = bot.timeframe or "15m"
                            sub_candles = None
                            sub_info = get_sub_timeframe(bot_tf)
                            if sub_info:
                                sub_tf, factor = sub_info
                                try:
                                    sub_candles = await asyncio.wait_for(
                                        broker.get_candles(
                                            symbol=bot.pair,
                                            timeframe=sub_tf,
                                            limit=min(180, max(30, factor * 10)),
                                        ),
                                        timeout=3.5,
                                    )
                                except Exception:
                                    sub_candles = None

                            fp_ok, fp_reason, _ = evaluate_footprint_bot_confirmation(
                                broker=bot.broker or "exness",
                                symbol=bot.pair,
                                timeframe=bot_tf,
                                signal=signal,
                                candles=candles,
                                sub_candles=sub_candles,
                                mode=fp_mode,
                                live_store=forex_footprint_store,
                            )
                            if not fp_ok:
                                if bot.owner_id:
                                    emit_user_log_sync(
                                        bot.owner_id,
                                        "Forex",
                                        "WARN",
                                        f"[ForexBot #{bot.id}] Skipped {signal.upper()} on {bot.pair} — {fp_reason}",
                                        source="bot",
                                    )
                                continue
                            if bot.owner_id:
                                emit_user_log_sync(
                                    bot.owner_id,
                                    "Forex",
                                    "INFO",
                                    f"[ForexBot #{bot.id}] {fp_reason}",
                                    source="bot",
                                )

                        if cfg.get("require_session_vwap_gate"):
                            vwap_anchor = str(cfg.get("session_vwap_anchor") or "session")
                            vwap_max_sigma = float(cfg.get("session_vwap_max_sigma") or 2.0)
                            vwap_ok, vwap_reason, _ = evaluate_session_vwap_bot_confirmation(
                                broker=bot.broker or "exness",
                                symbol=bot.pair,
                                timeframe=bot.timeframe or "15m",
                                signal=signal,
                                candles=candles,
                                anchor_mode=vwap_anchor,
                                max_chase_sigma=vwap_max_sigma,
                            )
                            if not vwap_ok:
                                if bot.owner_id:
                                    emit_user_log_sync(
                                        bot.owner_id,
                                        "Forex",
                                        "WARN",
                                        f"[ForexBot #{bot.id}] Skipped {signal.upper()} on {bot.pair} — {vwap_reason}",
                                        source="bot",
                                    )
                                continue
                            if bot.owner_id:
                                emit_user_log_sync(
                                    bot.owner_id,
                                    "Forex",
                                    "INFO",
                                    f"[ForexBot #{bot.id}] {vwap_reason}",
                                    source="bot",
                                )

                        if cfg.get("require_regime_gate"):
                            reg_mode = str(cfg.get("regime_gate_mode") or "auto")
                            reg_ok, reg_reason, _ = evaluate_regime_bot_confirmation(
                                broker=bot.broker or "exness",
                                symbol=bot.pair,
                                timeframe=bot.timeframe or "15m",
                                signal=signal,
                                strategy=bot.strategy or "",
                                candles=candles,
                                regime_mode=reg_mode,
                            )
                            if not reg_ok:
                                if bot.owner_id:
                                    emit_user_log_sync(
                                        bot.owner_id,
                                        "Forex",
                                        "WARN",
                                        f"[ForexBot #{bot.id}] Skipped {signal.upper()} on {bot.pair} — {reg_reason}",
                                        source="bot",
                                    )
                                continue
                            if bot.owner_id:
                                emit_user_log_sync(
                                    bot.owner_id,
                                    "Forex",
                                    "INFO",
                                    f"[ForexBot #{bot.id}] {reg_reason}",
                                    source="bot",
                                )

                        if cfg.get("require_toxicity_gate"):
                            tox_mode = str(cfg.get("toxicity_gate_mode") or "balanced")
                            tox_max_vpin = float(cfg.get("toxicity_max_vpin") or 70.0)
                            tox_max_z = float(cfg.get("toxicity_max_spread_z") or 2.5)
                            live_tick = forex_ws_manager.get_cached_tick(bot.broker or "exness", bot.pair)
                            if live_tick is None:
                                try:
                                    live_tick = await asyncio.wait_for(broker.get_live_tick(bot.pair), timeout=2.5)
                                except Exception:
                                    live_tick = None
                            redis_tox = (
                                None
                                if forex_toxicity_store.get_ticks(bot.broker or "exness", bot.pair)
                                else read_toxicity_telemetry_redis_sync(bot.broker or "exness", bot.pair)
                            )
                            tox_ok, tox_reason, _ = evaluate_toxicity_bot_confirmation(
                                broker=bot.broker or "exness",
                                symbol=bot.pair,
                                timeframe=bot.timeframe or "15m",
                                signal=signal,
                                candles=candles,
                                mode=tox_mode,
                                max_vpin_pct=tox_max_vpin,
                                max_spread_zscore=tox_max_z,
                                live_store=forex_toxicity_store,
                                live_tick=live_tick,
                                redis_telemetry=redis_tox,
                            )
                            if not tox_ok:
                                if bot.owner_id:
                                    emit_user_log_sync(
                                        bot.owner_id,
                                        "Forex",
                                        "WARN",
                                        f"[ForexBot #{bot.id}] Skipped {signal.upper()} on {bot.pair} — {tox_reason}",
                                        source="bot",
                                    )
                                continue
                            if bot.owner_id:
                                emit_user_log_sync(
                                    bot.owner_id,
                                    "Forex",
                                    "INFO",
                                    f"[ForexBot #{bot.id}] {tox_reason}",
                                    source="bot",
                                )

                        if cfg.get("require_hawkes_gate"):
                            hwk_mode = str(cfg.get("hawkes_gate_mode") or "balanced")
                            hwk_sens = str(cfg.get("hawkes_sensitivity") or "balanced")
                            redis_hwk = (
                                None
                                if forex_hawkes_store.get_ticks(bot.broker or "exness", bot.pair)
                                else read_hawkes_telemetry_redis_sync(bot.broker or "exness", bot.pair)
                            )
                            hwk_ok, hwk_reason, _ = evaluate_hawkes_bot_confirmation(
                                broker=bot.broker or "exness",
                                symbol=bot.pair,
                                timeframe=bot.timeframe or "15m",
                                signal=signal,
                                candles=candles,
                                mode=hwk_mode,
                                sensitivity=hwk_sens,
                                live_store=forex_hawkes_store,
                                redis_telemetry=redis_hwk,
                            )
                            if not hwk_ok:
                                if bot.owner_id:
                                    emit_user_log_sync(
                                        bot.owner_id,
                                        "Forex",
                                        "WARN",
                                        f"[ForexBot #{bot.id}] Skipped {signal.upper()} on {bot.pair} — {hwk_reason}",
                                        source="bot",
                                    )
                                continue
                            if bot.owner_id:
                                emit_user_log_sync(
                                    bot.owner_id,
                                    "Forex",
                                    "INFO",
                                    f"[ForexBot #{bot.id}] {hwk_reason}",
                                    source="bot",
                                )

                        if cfg.get("require_smt_gate"):
                            from app.forex.services.public_market_feed import public_forex_feed

                            smt_mode = str(cfg.get("smt_gate_mode") or "balanced")
                            bot_broker = bot.broker or "exness"
                            bot_tf = bot.timeframe or "15m"
                            peer_sym, _ = resolve_smt_peer(bot.pair)
                            peer_candles = None
                            try:
                                peer_candles = await asyncio.wait_for(
                                    broker.get_candles(symbol=peer_sym, timeframe=bot_tf, limit=120),
                                    timeout=3.5,
                                )
                            except Exception:
                                peer_candles = None
                            # Fetch lightweight public basket for 8-currency strength alignment
                            basket_map = {}
                            if smt_mode in ("strength_align", "balanced"):
                                try:
                                    b_syms = [p for p in STRENGTH_BASKET_PAIRS if p not in (bot.pair, peer_sym)]
                                    b_res = await asyncio.gather(
                                        *(
                                            asyncio.wait_for(
                                                public_forex_feed.get_candles(symbol=p, timeframe=bot_tf, limit=30),
                                                timeout=3.0,
                                            )
                                            for p in b_syms
                                        ),
                                        return_exceptions=True,
                                    )
                                    for p_sym, p_bars in zip(b_syms, b_res):
                                        if not isinstance(p_bars, Exception) and p_bars:
                                            basket_map[p_sym] = p_bars
                                except Exception:
                                    pass
                            smt_ok, smt_reason, _ = evaluate_smt_bot_confirmation(
                                broker=bot_broker,
                                symbol=bot.pair,
                                timeframe=bot_tf,
                                signal=signal,
                                primary_candles=candles,
                                peer_candles=peer_candles,
                                live_ticks=forex_ws_manager.get_all_cached_ticks(bot_broker),
                                candles_by_symbol=basket_map,
                                mode=smt_mode,
                            )
                            if not smt_ok:
                                if bot.owner_id:
                                    emit_user_log_sync(
                                        bot.owner_id,
                                        "Forex",
                                        "WARN",
                                        f"[ForexBot #{bot.id}] Skipped {signal.upper()} on {bot.pair} — {smt_reason}",
                                        source="bot",
                                    )
                                continue
                            if bot.owner_id:
                                emit_user_log_sync(
                                    bot.owner_id,
                                    "Forex",
                                    "INFO",
                                    f"[ForexBot #{bot.id}] {smt_reason}",
                                    source="bot",
                                )

                        if cfg.get("require_heatmap_gate"):
                            hm_mode = str(cfg.get("heatmap_gate_mode") or "balanced")
                            hm_tick = forex_ws_manager.get_cached_tick(bot.broker or "exness", bot.pair)
                            hm_ok, hm_reason, _ = evaluate_liquidity_heatmap_bot_confirmation(
                                broker=bot.broker or "exness",
                                symbol=bot.pair,
                                timeframe=bot.timeframe or "15m",
                                signal=signal,
                                candles=candles,
                                mode=hm_mode,
                                spot_override=(hm_tick.mid if (hm_tick and hm_tick.mid > 0) else None),
                            )
                            if not hm_ok:
                                if bot.owner_id:
                                    emit_user_log_sync(
                                        bot.owner_id,
                                        "Forex",
                                        "WARN",
                                        f"[ForexBot #{bot.id}] Skipped {signal.upper()} on {bot.pair} — {hm_reason}",
                                        source="bot",
                                    )
                                continue
                            if bot.owner_id:
                                emit_user_log_sync(
                                    bot.owner_id,
                                    "Forex",
                                    "INFO",
                                    f"[ForexBot #{bot.id}] {hm_reason}",
                                    source="bot",
                                )

                        bot_cfg = {
                            "id": bot.id,
                            "owner_id": bot.owner_id,
                            "name": bot.name,
                            "pair": bot.pair,
                            "broker": bot.broker or "exness",
                            "broker_account_id": bot.broker_account_id,
                            "lot_size": bot.lot_size,
                            "default_stop_loss": bot.default_stop_loss,
                            "default_take_profit": bot.default_take_profit,
                            "use_news_filter": bot.use_news_filter,
                            "max_spread_pips": bot.max_spread_pips,
                            "is_paper_trading": bot.is_paper_trading,
                            "config": cfg,
                        }
                        if bot.owner_id:
                            emit_user_log_sync(
                                bot.owner_id,
                                "Forex",
                                "INFO",
                                f"[ForexBot #{bot.id}] Signal triggered on {bot.pair} ({bot.strategy})",
                                source="bot",
                            )
                        await forex_engine.execute_strategy_signal(bot_cfg, signal, db=db)
                except Exception as bot_err:
                    logger.error(f"Forex bot #{bot.id} cycle error: {bot_err}")
                finally:
                    if ctx_tokens is not None:
                        reset_user_log_context(ctx_tokens)

        asyncio.run(_process_all())
        return f"Processed {len(active_bots)} bots."
    except Exception as e:
        logger.error(f"Error in run_forex_bots_task: {e}")
        db.rollback()
        return str(e)
    finally:
        db.close()

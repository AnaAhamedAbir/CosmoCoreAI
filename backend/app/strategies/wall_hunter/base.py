import asyncio
import json
import logging
import math
from typing import Dict, Any, Optional

from app.strategies.wall_hunter.logger import WallHunterLogger
from app.strategies.wall_hunter.notifier import WallHunterNotifierMixin
from app.strategies.wall_hunter.listeners import WallHunterListenersMixin


class BaseWallHunterBot(WallHunterNotifierMixin, WallHunterListenersMixin):
    """
    Centralized Base Engine for WallHunter Trading Bots (Spot and Futures).
    Encapsulates shared telemetry, state management, background listeners,
    notifications, and lifecycle loops.
    """

    state_key_prefix: str = "wallhunter"

    def _get_trade_lock(self) -> asyncio.Lock:
        """Lazy per-bot asyncio.Lock to serialize entry, exit, fallback, and emergency operations."""
        lock = getattr(self, "_trade_lock", None)
        if lock is None:
            lock = asyncio.Lock()
            self._trade_lock = lock
        return lock

    @staticmethod
    def _derive_tick_size(exchange, symbol: str, ref_price: float = 0.0) -> float:
        """
        Safely derives price tick size from CCXT market precision, handling both
        TICK_SIZE floats (e.g. 0.0001) and DECIMAL_PLACES ints (e.g. 4 -> 1e-4).
        """
        tick = 0.0
        try:
            markets = getattr(exchange, "markets", None) or {}
            mkt = markets.get(symbol, {})
            precision = mkt.get("precision", {}).get("price")
            if precision is not None:
                if isinstance(precision, int) or (isinstance(precision, float) and precision >= 1.0 and precision.is_integer()):
                    tick = 10.0 ** (-int(precision))
                elif float(precision) > 0:
                    tick = float(precision)
        except Exception:
            pass
        if tick <= 0 and ref_price and ref_price > 0:
            tick = round(ref_price * 1e-5, 10)
        return tick if tick > 0 else 1e-8

    def _get_contract_size(self) -> float:
        """Returns contractSize for Futures (default 1.0 for Spot or linear 1:1 contracts)."""
        active_pos = getattr(self, "active_pos", None)
        if active_pos and active_pos.get("contract_size"):
            try:
                cs = float(active_pos["contract_size"])
                if cs > 0:
                    return cs
            except Exception:
                pass
        if hasattr(self, "leverage") or getattr(self, "trading_mode", "spot") == "futures":
            engine = getattr(self, "engine", None)
            candidates = (
                getattr(self, "public_exchange", None),
                getattr(engine, "exchange", None) if engine else None,
                getattr(self, "private_exchange", None),
                getattr(self, "exchange", None),
            )
            sym = getattr(self, "symbol", None)
            for ex in candidates:
                markets = getattr(ex, "markets", None) if ex else None
                if isinstance(markets, dict) and sym in markets:
                    raw_cs = markets[sym].get("contractSize", 1.0)
                    try:
                        cs = float(raw_cs)
                        if cs > 0:
                            return cs
                    except Exception:
                        pass
        return 1.0

    def _normalize_symbol(self, symbol: str) -> str:
        """Normalizes symbol for robust comparison (e.g. BTC/USDT:USDT -> BTCUSDT)."""
        if not symbol:
            return ""
        base = symbol.split(":")[0] if ":" in symbol else symbol
        return base.replace("/", "").replace("-", "").upper()

    @property
    def total_realized_pnl(self):
        return getattr(self, '_total_realized_pnl', 0.0)

    @total_realized_pnl.setter
    def total_realized_pnl(self, value):
        diff = value - getattr(self, '_total_realized_pnl', 0.0)
        self._total_realized_pnl = value
        if diff != 0 and hasattr(self, 'advanced_risk_manager') and self.advanced_risk_manager:
            self.advanced_risk_manager.add_to_daily_pnl(diff)
        if diff != 0:
            owner_id = getattr(self, 'owner_id', None)
            if owner_id:
                try:
                    from app.services.account_risk_guard import account_risk_guard
                    account_risk_guard.schedule_realized_pnl_record(
                        user_id=owner_id,
                        delta_usd=diff,
                        bot_id=getattr(self, 'bot_id', None),
                        symbol=getattr(self, 'symbol', None),
                        is_paper=bool(getattr(self, 'is_paper_trading', True)),
                    )
                except Exception:
                    pass

    def _save_state(self):
        """Save active position state to Redis for recovery on restart."""
        if getattr(self, 'active_pos', None):
            prefix = getattr(self, 'state_key_prefix', 'wallhunter')
            state_key = f"{prefix}:state:{self.bot_id}"
            try:
                self.redis.set(state_key, json.dumps(self.active_pos))
                self.logger.info(f"💾 Saved state to Redis: {state_key}")
            except Exception as e:
                self.logger.warning(f"Failed to save state to Redis: {e}")

    async def _clear_state(self):
        """Clear active position state from Redis and cancel hanging orders."""
        if getattr(self, 'active_pos', None) and not getattr(self, 'is_paper_trading', False):
            # 1. Clean up known tracked orders
            order_keys = ['limit_order_id', 'sl_order_id', 'sl_limit_order_id', 'entry_order_id']
            for key in order_keys:
                order_id = self.active_pos.get(key)
                if order_id and hasattr(self, 'engine'):
                    try:
                        success = await self.engine.cancel_order(order_id)
                        if success:
                            self.logger.info(f"🧹 Cleaned up hanging order {order_id} ({key}) during state clear.")
                    except Exception:
                        pass

            # 2. Exchange-level sweep using cancel_all_orders
            try:
                ex = getattr(self, 'private_exchange', None) or getattr(self, 'exchange', None)
                if ex:
                    await ex.cancel_all_orders(self.symbol)
                    self.logger.info(f"🧹 Cancelled all open + conditional orders for {self.symbol} via cancel_all_orders.")
            except Exception as e:
                self.logger.debug(f"cancel_all_orders failed (may be normal if no orders exist): {e}")

        prefix = getattr(self, 'state_key_prefix', 'wallhunter')
        state_key = f"{prefix}:state:{self.bot_id}"
        try:
            await asyncio.to_thread(self.redis.delete, state_key)
            self.logger.info(f"🗑️ Cleared state from Redis: {state_key}")
        except Exception as e:
            self.logger.warning(f"Failed to clear state from Redis: {e}")

        # Reset per-trade trackers so stale peaks / zero-tolerance triggers never bleed into the next trade
        arm = getattr(self, "advanced_risk_manager", None)
        if arm and hasattr(arm, "reset_trade_peaks"):
            arm.reset_trade_peaks()
        ztt = getattr(self, "zero_tolerance_tracker", None)
        if ztt and hasattr(ztt, "reset"):
            ztt.reset()

        # Execute deferred Risk Manager stop_bot (handles both 'hard' and 'soft' close modes cleanly after exit!)
        pending_reason = getattr(self, "_pending_stop_bot_reason", None)
        if pending_reason:
            self._pending_stop_bot_reason = None
            self.logger.warning(f"🛑 [Advanced Risk] Stopping bot after clean position close. Reason: {pending_reason}")
            if hasattr(self, "_send_telegram"):
                try:
                    asyncio.create_task(self._send_telegram(f"🛑 *Bot Stopped by Risk Manager*\nReason: {pending_reason}\nPair: {getattr(self, 'symbol', '')}"))
                except RuntimeError:
                    pass
            try:
                from app.services.bot_manager import bot_manager
                asyncio.create_task(bot_manager.stop_bot(int(self.bot_id)))
            except Exception as e:
                self.logger.error(f"Failed to auto-stop via bot_manager: {e}")

    def calculate_oib(self, orderbook: Dict[str, Any], depth: int = 10) -> float:
        """
        Calculates the Orderbook Imbalance (OIB) for the top `depth` levels.
        Returns the Bid-to-Total volume ratio.
        > 0.5 means Bid volume dominates (Buy Pressure).
        < 0.5 means Ask volume dominates (Sell Pressure).
        """
        try:
            bids = orderbook.get('bids', [])[:depth]
            asks = orderbook.get('asks', [])[:depth]
            bid_vol = sum([level[1] for level in bids])
            ask_vol = sum([level[1] for level in asks])
            total_vol = bid_vol + ask_vol
            if total_vol == 0:
                return 0.5
            return bid_vol / total_vol
        except Exception as e:
            self.logger.warning(f"Error calculating OIB: {e}")
            return 0.5

    def _calculate_net_pnl(self, gross_pnl, entry_price, exit_price, amount, is_maker=False, contract_size: float = None, is_entry_maker: bool = False):
        """Calculates net PnL after entry and exit fee deductions (contract_size-aware for Futures)."""
        cs = contract_size if (contract_size is not None and contract_size > 0) else self._get_contract_size()
        taker_f = getattr(self, 'taker_fee', None)
        maker_f = getattr(self, 'maker_fee', None)
        taker_rate = float(taker_f) if taker_f is not None else 0.001
        maker_rate = float(maker_f) if maker_f is not None else 0.001

        entry_notional = float(entry_price or 0.0) * float(amount or 0.0) * cs
        exit_notional = float(exit_price or 0.0) * float(amount or 0.0) * cs
        entry_fee = entry_notional * (maker_rate if is_entry_maker else taker_rate)
        exit_fee = exit_notional * (maker_rate if is_maker else taker_rate)

        net_pnl = gross_pnl - (entry_fee + exit_fee)

        self.total_gross_pnl += gross_pnl
        self.total_fees_paid += (entry_fee + exit_fee)

        if hasattr(self, 'auto_stop_manager') and self.auto_stop_manager:
            new_total_pnl = self.total_realized_pnl + net_pnl
            try:
                loop = asyncio.get_running_loop()
                loop.create_task(self.auto_stop_manager.check_conditions(new_total_pnl, self))
            except RuntimeError:
                pass
        return net_pnl, entry_fee + exit_fee

    def _set_decision_status(self, state: str, reason: str) -> None:
        """Records the bot's live human-readable decision telemetry (published via bot_status WS)."""
        import time as _time
        self._decision_state = str(state or "scanning")
        self._decision_reason = str(reason or "")[:160]
        self._decision_updated_at = _time.time()

    def _get_live_decision_status(self):
        """Returns `(decision_state, decision_reason)` with smart live auto-derivation."""
        import time as _time
        if not getattr(self, "running", False):
            return "stopped", "Bot stopped"
        if not getattr(self, "is_ready", True):
            return "booting", getattr(self, "_decision_reason", None) or "Connecting & syncing exchange..."
        if getattr(self, "active_pos", None):
            pos = self.active_pos
            side_lbl = str(pos.get("side", "long")).upper()
            if side_lbl == "BUY":
                side_lbl = "LONG"
            elif side_lbl == "SELL":
                side_lbl = "SHORT"
            entry_px = float(pos.get("entry") or 0.0)
            return "in_position", f"Managing {side_lbl} @ {entry_px:.6g}"

        arm = getattr(self, "advanced_risk_manager", None)
        if arm and hasattr(arm, "is_in_cooldown") and arm.is_in_cooldown():
            rem_s = max(0, int(getattr(arm, "cooldown_until", 0) - _time.time()))
            mins, secs = divmod(rem_s, 60)
            return "cooldown", f"Risk cooldown active ({mins}m {secs:02d}s left)"

        state = getattr(self, "_decision_state", None)
        reason = getattr(self, "_decision_reason", None)
        updated_at = float(getattr(self, "_decision_updated_at", 0.0) or 0.0)
        # Auto-decay transient filter-block reasons back to 'scanning' after 15s of quiet book
        if state == "blocked" and (_time.time() - updated_at) > 15.0:
            return "scanning", "Scanning live orderbook & signals"
        if state and reason:
            return state, reason
        return "scanning", "Scanning live orderbook & signals"

    def get_live_state_snapshot(self) -> Dict[str, Any]:
        """0ms in-memory snapshot for Smart Stop modal & live status inspection."""
        d_state, d_reason = self._get_live_decision_status()
        pos = getattr(self, "active_pos", None)
        return {
            "bot_id": getattr(self, "bot_id", None),
            "exchange": getattr(self, "exchange_id", None),
            "trading_mode": getattr(self, "trading_mode", (getattr(self, "config", None) or {}).get("trading_mode", "SPOT")),
            "is_running": bool(getattr(self, "running", False)),
            "is_ready": bool(getattr(self, "is_ready", False)),
            "is_paper_trading": bool(getattr(self, "is_paper_trading", True)),
            "symbol": getattr(self, "symbol", None),
            "has_open_position": bool(pos),
            "position": {
                "side": pos.get("side"),
                "entry": float(pos.get("entry") or 0.0),
                "amount": float(pos.get("amount") or 0.0),
                "sl": float(pos.get("sl")) if (pos.get("sl") is not None and not math.isinf(float(pos.get("sl"))) and not math.isnan(float(pos.get("sl")))) else 0.0,
                "tp": float(pos.get("tp") or 0.0),
            } if isinstance(pos, dict) else None,
            "decision_state": d_state,
            "decision_reason": d_reason,
        }

    def _publish_status(self, current_price: float):
        """Publishes real-time status and telemetry to Redis for UI/Dashboard (throttled to <=2 Hz to prevent event-loop stalls)."""
        try:
            import time as _time
            now_mono = _time.monotonic()
            position = bool(self.active_pos)
            d_state, d_reason = self._get_live_decision_status()
            last_pos = getattr(self, "_last_published_pos_state", None)
            last_dec = getattr(self, "_last_published_decision", None)
            last_pub_ts = getattr(self, "_last_status_publish_ts", 0.0)
            if position == last_pos and (d_state, d_reason) == last_dec and (now_mono - last_pub_ts) < 0.5:
                return
            self._last_published_pos_state = position
            self._last_published_decision = (d_state, d_reason)
            self._last_status_publish_ts = now_mono

            pnl_val = 0.0
            pnl_pct = 0.0
            entry_price = 0.0
            sl_price = 0.0
            tp_price = 0.0

            if self.active_pos:
                position = True
                entry_price = float(self.active_pos.get('entry') or 0.0)
                raw_sl = self.active_pos.get('sl')
                sl_price = float(raw_sl) if (raw_sl is not None and not math.isnan(float(raw_sl))) else 0.0
                tp_price = float(self.active_pos.get('tp') or 0.0)
                amount = float(self.active_pos.get('amount') or 0.0)
                side = self.active_pos.get('side', 'long')
                cs = self._get_contract_size()

                is_short = (side == 'sell' or side == 'short')
                if hasattr(self, '_is_active_short'):
                    is_short = self._is_active_short()

                if is_short:
                    pnl_val = (entry_price - current_price) * amount * cs
                    if entry_price > 0:
                        pnl_pct = ((entry_price - current_price) / entry_price) * 100
                else:
                    pnl_val = (current_price - entry_price) * amount * cs
                    if entry_price > 0:
                        pnl_pct = ((current_price - entry_price) / entry_price) * 100

            mode_val = getattr(self, 'strategy_mode', getattr(self, 'direction', 'long'))
            trading_mode_val = getattr(self, 'trading_mode', 'spot' if not hasattr(self, 'leverage') else 'futures')

            status_payload = {
                "id": self.bot_id,
                "status": "active" if self.running else "inactive",
                "mode": mode_val,
                "trading_mode": trading_mode_val,
                "pnl": float(f"{pnl_val:.2f}"),
                "pnl_percent": float(f"{pnl_pct:.2f}"),
                "total_pnl": float(f"{float(getattr(self, 'total_realized_pnl', 0.0) or 0.0):.2f}"),
                "total_gross_pnl": float(f"{float(getattr(self, 'total_gross_pnl', 0.0) or 0.0):.2f}"),
                "total_fees_paid": float(f"{float(getattr(self, 'total_fees_paid', 0.0) or 0.0):.2f}"),
                "global_tp_target": float(f"{self.auto_stop_manager.global_tp_target:.2f}") if hasattr(self, "auto_stop_manager") and self.auto_stop_manager else 0.0,
                "total_orders": int(getattr(self, 'total_executed_orders', 0) or 0),
                "total_wins": int(getattr(self, 'total_wins', 0) or 0),
                "total_losses": int(getattr(self, 'total_losses', 0) or 0),
                "total_longs": int(getattr(self, 'total_longs', 0) or 0),
                "total_shorts": int(getattr(self, 'total_shorts', 0) or 0),
                "price": float(f"{current_price:.10f}"),
                "position": position,
                "position_side": self.active_pos.get('side') if self.active_pos else None,
                "side": self.active_pos.get('side') if self.active_pos else None,
                "entry_price": float(f"{entry_price:.10f}"),
                "sl_price": float(f"{sl_price:.10f}") if (sl_price is not None and not math.isinf(sl_price) and not math.isnan(sl_price)) else 0.0,
                "tp_price": float(f"{tp_price:.10f}"),
                "target_spread": getattr(self, 'target_spread', 0.0002),
                "vol_threshold": getattr(self, 'vol_threshold', 500000),
                "absorption_delta": float(f"{self.absorption_tracker.get_current_delta():.2f}") if hasattr(self, 'absorption_tracker') else 0.0,
                "is_absorbing": (self.absorption_tracker.is_absorption_detected('buy') or self.absorption_tracker.is_absorption_detected('sell')) if hasattr(self, 'absorption_tracker') else False,
                "is_ready": bool(getattr(self, 'is_ready', True)),
                "decision_state": d_state,
                "decision_reason": d_reason,
                "decision_updated_at": float(getattr(self, '_decision_updated_at', 0.0) or _time.time()),
            }
            payload_str = json.dumps(status_payload)
            if hasattr(self.redis, "pipeline"):
                pipe = self.redis.pipeline(transaction=False)
                pipe.publish(f"bot_status:{self.bot_id}", payload_str)
                pipe.set(f"bot_status_cache:{self.bot_id}", payload_str)
                pipe.execute()
            else:
                self.redis.publish(f"bot_status:{self.bot_id}", payload_str)
                self.redis.set(f"bot_status_cache:{self.bot_id}", payload_str)
        except Exception:
            pass

    async def start(self, api_key_record=None):
        """Starts the asynchronous bot background tasks."""
        self._init_task = asyncio.create_task(self._initialize_async(api_key_record))
        return self._init_task

    async def stop(self, fast_background_cleanup: bool = False):
        """
        Gracefully stop all loops, trackers, listeners, and private exchange sessions.
        - Stops trackers & cancels tasks IN PARALLEL with bounded timeouts (<500ms).
        - NEVER closes shared pooled public exchanges (protects other SaaS users!).
        - When `fast_background_cleanup=True`, closes private exchange sessions in the
          background so Stop API returns in <150ms while still releasing all sockets cleanly.
        """
        self.logger.info(f"🛑 Stopping WallHunter Engine for Bot {self.bot_id}...")
        self.running = False
        self.is_ready = False

        # Immediately notify dashboard that bot is inactive (bypass 2Hz throttle)
        try:
            self._last_status_publish_ts = 0.0
            self._publish_status(float(getattr(self, "current_native_price", 0.0) or 0.0))
        except Exception:
            pass

        # 1. Stop all trackers and listeners IN PARALLEL (bounded timeout so stop never hangs)
        tracker_attrs = [
            'session_tracker',
            'ut_bot_tracker',
            'supertrend_tracker',
            'dual_engine_tracker',
            'btc_correlation_tracker',
            'ut_standalone_listener',
            'supertrend_standalone_listener',
            'dual_engine_standalone',
            'ml_standalone_listener',
            'wick_sr_listener',
            'trading_zone_listener',
            'vwap_sd_listener',
            'ml_predictor',
            # Legacy aliases
            'ut_listener',
            'st_listener',
            'dual_engine_listener',
            'ml_listener',
        ]
        seen_trackers = set()
        tracker_stop_coros = []
        for attr in tracker_attrs:
            trk = getattr(self, attr, None)
            if not trk or id(trk) in seen_trackers:
                continue
            seen_trackers.add(id(trk))
            try:
                if hasattr(trk, 'stop_monitor'):
                    res = trk.stop_monitor()
                    if asyncio.iscoroutine(res):
                        tracker_stop_coros.append(res)
                elif hasattr(trk, 'stop'):
                    res = trk.stop()
                    if asyncio.iscoroutine(res):
                        tracker_stop_coros.append(res)
                elif hasattr(trk, 'stop_background_engine'):
                    res = trk.stop_background_engine()
                    if asyncio.iscoroutine(res):
                        tracker_stop_coros.append(res)
                elif hasattr(trk, 'running'):
                    trk.running = False
            except Exception:
                pass

        if tracker_stop_coros:
            try:
                await asyncio.wait_for(
                    asyncio.gather(*tracker_stop_coros, return_exceptions=True),
                    timeout=0.6,
                )
            except asyncio.TimeoutError:
                pass

        # 2. Cancel ALL background tasks created by Spot, Futures, and live config updates
        task_attrs = [
            '_native_price_task',
            '_main_task',
            '_heartbeat_task',
            '_vpvr_task',
            '_atr_task',
            '_liq_task',
            '_trades_task',
            '_btc_task',
            '_utbot_task',
            '_ut_standalone_task',
            '_ml_standalone_task',
            '_supertrend_task',
            '_supertrend_standalone_task',
            '_dual_engine_task',
            '_dual_engine_standalone_task',
            '_wick_sr_task',
            '_trading_zone_task',
            '_vwap_sd_task',
            '_init_task',
            '_fee_task',
            # Legacy aliases
            'price_task',
            'heartbeat_task',
            'vpvr_task',
            'trades_task',
            'atr_task',
            'liq_task',
            '_run_task',
        ]
        current_task = None
        try:
            current_task = asyncio.current_task()
        except RuntimeError:
            pass
        cancelled_tasks = []
        seen_tasks = set()
        for attr in task_attrs:
            t = getattr(self, attr, None)
            if t and id(t) not in seen_tasks and t is not current_task and not t.done():
                seen_tasks.add(id(t))
                t.cancel()
                cancelled_tasks.append(t)

        if cancelled_tasks:
            try:
                await asyncio.wait_for(
                    asyncio.gather(*cancelled_tasks, return_exceptions=True),
                    timeout=0.6,
                )
            except asyncio.TimeoutError:
                pass

        # 3. Close ONLY non-shared exchange instances IN PARALLEL (NEVER close shared pooled public exchanges!)
        try:
            from app.services.shared_public_exchange_pool import is_shared_exchange
        except Exception:
            is_shared_exchange = lambda _ex: False

        seen_exchanges = set()
        ex_candidates = [getattr(self, ex_attr, None) for ex_attr in ('proxy_public_exchange', 'public_exchange', 'private_exchange', 'exchange')]
        eng = getattr(self, 'engine', None)
        if eng is not None and getattr(eng, 'exchange', None) is not None:
            ex_candidates.append(eng.exchange)

        to_close = []
        for ex in ex_candidates:
            if ex and id(ex) not in seen_exchanges and hasattr(ex, 'close'):
                seen_exchanges.add(id(ex))
                if is_shared_exchange(ex):
                    continue
                to_close.append(ex)

        async def _close_all_private(exchanges):
            # CRITICAL multi-tenant guard: NEVER let a single bot's ex.close() close the shared aiohttp ClientSession!
            shared_sessions = set()
            try:
                from app.services import exchange_pool
                shared_sessions = {id(s) for s in getattr(exchange_pool, "_shared_sessions", {}).values() if s is not None}
            except Exception:
                pass

            async def _safe_close(ex_obj):
                try:
                    sess = getattr(ex_obj, "session", None)
                    if sess is not None and id(sess) in shared_sessions:
                        ex_obj.own_session = False
                        ex_obj.session = None
                    await asyncio.wait_for(ex_obj.close(), timeout=3.0)
                except Exception:
                    pass
            await asyncio.gather(*(_safe_close(e) for e in exchanges), return_exceptions=True)

        if to_close:
            if fast_background_cleanup:
                asyncio.create_task(_close_all_private(to_close))
            else:
                await _close_all_private(to_close)

        self.logger.info(f"✅ Bot {self.bot_id} stopped successfully.")

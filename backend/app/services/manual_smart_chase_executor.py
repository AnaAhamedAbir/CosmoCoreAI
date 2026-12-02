"""
Manual Smart Chase Executor
===========================
Executes Smart Chase Limit stop-loss for manual trade bracket orders.
Uses post-only maker orders to exit positions with maker fee savings.
Monitors price deviation against a Circuit Breaker boundary, falling back
to an emergency Market sweep if the market drops too fast or max retries are reached.
"""

import asyncio
from collections import deque
import logging
import time
from datetime import datetime
from typing import Optional, Dict, Any
from app.services.notification import NotificationService
from app.db.session import SessionLocal

logger = logging.getLogger(__name__)


def _get_market_tick(exchange, symbol: str, ref_price: float) -> float:
    """Derives minimum price tick size from exchange market metadata or fallback."""
    tick = None
    try:
        mkt = exchange.markets.get(symbol, {}) if hasattr(exchange, 'markets') else {}
        prec = mkt.get('precision', {}).get('price')
        if prec is not None and float(prec) > 0:
            p_val = float(prec)
            if p_val >= 1.0 and p_val == int(p_val):
                tick = 10 ** (-int(p_val))
            else:
                tick = p_val
    except Exception:
        tick = None
    if not tick or tick <= 0:
        tick = round(ref_price * 1e-4, 8) if ref_price else 0.0001
    return tick


def _is_inverse_market(exchange, symbol: str) -> bool:
    """Checks whether the market is a Coin-Margined Inverse contract."""
    try:
        if hasattr(exchange, 'markets') and exchange.markets and symbol in exchange.markets:
            mkt = exchange.markets[symbol]
            return bool(mkt.get('inverse') or mkt.get('subType') == 'inverse')
    except Exception:
        pass
    if ':' in symbol:
        parts = symbol.split('/')
        base = parts[0]
        settle = parts[1].split(':')[1] if ':' in parts[1] else ''
        if settle.upper() == base.upper():
            return True
    return False


def _calc_order_notional_usd(exchange, symbol: str, amount: float, price: float) -> float:
    """Calculates order USD notional correctly for Linear, Inverse, and Spot markets."""
    if not amount:
        return 0.0
    try:
        if _is_inverse_market(exchange, symbol):
            contract_size = 1.0
            if hasattr(exchange, 'markets') and exchange.markets and symbol in exchange.markets:
                contract_size = float(exchange.markets[symbol].get('contractSize') or 1.0)
            else:
                base = symbol.split('/')[0]
                contract_size = 100.0 if base.upper() == 'BTC' else 10.0
            return float(amount) * contract_size
    except Exception:
        pass
    return float(amount) * float(price or 0.0)


def _get_min_notional(exchange, symbol: str) -> float:
    """Extracts minimum notional cost from exchange market limits or returns safe default."""
    try:
        mkt = exchange.markets.get(symbol, {}) if hasattr(exchange, 'markets') else {}
        cost_min = mkt.get('limits', {}).get('cost', {}).get('min')
        if cost_min and float(cost_min) > 0:
            return float(cost_min)
        info_filters = mkt.get('info', {}).get('filters', [])
        for f in info_filters:
            if f.get('filterType') in ['NOTIONAL', 'MIN_NOTIONAL']:
                min_n = f.get('minNotional') or f.get('notional')
                if min_n and float(min_n) > 0:
                    return float(min_n)
    except Exception:
        pass
    return 5.0  # Binance Spot standard min notional is $5.00


async def _get_live_position_contracts(exchange, symbol: str, exit_side: str, is_inverse: bool = False) -> float:
    """
    Fetches the live open position size (in contracts or base units) for the symbol
    corresponding to the position we are attempting to exit.
    Returns 0.0 if the position is already closed or does not exist.
    Returns -1.0 if the exchange API call failed (failsafe to avoid false zero).
    """
    try:
        pos_params = {'subType': 'inverse'} if is_inverse else {}
        positions = await exchange.fetch_positions([symbol], pos_params)
        if not positions:
            return 0.0

        sym_upper = str(symbol or '').strip().upper()
        target_clean = sym_upper.replace('/', '').replace(':', '')
        if '/' in sym_upper:
            base_part, rest_part = sym_upper.split('/', 1)
            target_base = base_part.strip()
            quote_raw, _, settle_raw = rest_part.partition(':')
            target_quote = quote_raw.split('-', 1)[0].strip()
            target_settle = settle_raw.split('-', 1)[0].strip()
            target_pair = f"{target_base}{target_quote}"
        else:
            target_base = sym_upper
            target_quote = ''
            target_settle = ''
            target_pair = sym_upper
        expected_hedge_side = 'LONG' if exit_side.lower() == 'sell' else 'SHORT'

        matching_pos_found = False
        for p in positions:
            p_info = p.get('info') if isinstance(p.get('info'), dict) else {}
            p_sym = str(p.get('symbol') or '')
            p_info_sym = str(p_info.get('symbol') or '')

            p_upper = p_sym.strip().upper()
            clean_p = p_upper.replace('/', '').replace(':', '')
            info_upper = p_info_sym.strip().upper()
            clean_info = info_upper.replace('_', '')

            p_pair = p_upper.split(':', 1)[0].replace('/', '') if '/' in p_upper else clean_p
            p_settle = p_upper.split(':', 1)[1].split('-', 1)[0].strip() if ':' in p_upper else ''
            sym_matches = bool(p_upper) and (
                p_sym == symbol
                or clean_p == target_clean
                or (p_pair == target_pair and (not p_settle or not target_settle or p_settle == target_settle))
            )

            info_matches = bool(info_upper) and (
                clean_info == target_clean
                or clean_info == target_pair
                or info_upper == f"{target_pair}_PERP"
                or clean_info == f"{target_pair}PERP"
                or (bool(target_pair) and info_upper.startswith(f"{target_pair}_"))
            )

            if p_upper and '/' in p_upper and not sym_matches:
                continue
            if not (sym_matches or info_matches):
                continue
            if p_info_sym and not info_matches and clean_p != target_clean and p_sym != symbol:
                continue

            pos_side = str(p_info.get('positionSide') or p.get('side') or '').upper()
            if pos_side in ['LONG', 'SHORT'] and pos_side != expected_hedge_side:
                # Opposite side in hedge mode, skip
                continue

            matching_pos_found = True
            contracts = abs(float(p.get('contracts') or 0.0))
            if contracts == 0.0:
                raw_amt = p_info.get('positionAmt')
                if raw_amt is not None:
                    contracts = abs(float(raw_amt))

            if contracts > 0.0:
                return contracts

        if matching_pos_found:
            return 0.0
        return 0.0
    except Exception as e:
        logger.warning(f"⚠️ [Manual Smart Chase] Position check non-fatal error: {e}")
        return -1.0


def _calculate_target_maker_price(
    exit_side: str,
    ob: dict,
    tick: float,
    peg_strategy: str = 'bbo',
    wall_multiplier: float = 2.5,
    max_chase_price: float = 0.0,
    exchange = None,
    symbol: str = ''
) -> float:
    """
    Computes optimal maker price based on chosen microstructure peg strategy:
    - 'bbo': Standard Level 1 BBO (Best Ask for sell, Best Bid for buy)
    - 'inside_spread': Jumps 1 tick inside the spread for #1 queue priority maker fill
    - 'wall_aware': Scans L2 depth, detects support/resistance walls (> multiplier * avg),
                    and front-runs 1 tick ahead.
    Guarantees strict Post-Only maker boundary (never crosses the spread).
    """
    bids = ob.get('bids', []) if ob else []
    asks = ob.get('asks', []) if ob else []
    if not bids or not asks:
        return 0.0

    best_bid = float(bids[0][0])
    best_ask = float(asks[0][0])
    spread = best_ask - best_bid

    target_price = best_ask if exit_side == "sell" else best_bid

    # Strategy 1: Liquidity-Wall Aware Pegging (Microstructure Wall Front-Running)
    if peg_strategy == 'wall_aware' and len(bids) >= 2 and len(asks) >= 2:
        try:
            if exit_side == "sell":  # Long Exit (Selling base): check ask resistance wall or bid support
                ask_qtys = [float(a[1]) for a in asks[:10] if len(a) > 1]
                avg_ask_vol = (sum(ask_qtys) / len(ask_qtys)) if ask_qtys else 0.0
                detected_wall_price = None

                for a in asks[:10]:
                    p, q = float(a[0]), float(a[1])
                    if avg_ask_vol > 0 and q >= avg_ask_vol * wall_multiplier and (max_chase_price == 0 or p >= max_chase_price):
                        detected_wall_price = p
                        break

                if detected_wall_price and (detected_wall_price - tick) > best_bid:
                    target_price = detected_wall_price - tick
                else:
                    # Check for bid support wall to rest safely inside the spread above best_bid
                    bid_qtys = [float(b[1]) for b in bids[:10] if len(b) > 1]
                    avg_bid_vol = (sum(bid_qtys) / len(bid_qtys)) if bid_qtys else 0.0
                    for b in bids[:10]:
                        p, q = float(b[0]), float(b[1])
                        if avg_bid_vol > 0 and q >= avg_bid_vol * wall_multiplier:
                            candidate = max(best_bid + tick, p + tick)
                            if (max_chase_price == 0 or candidate >= max_chase_price) and best_bid < candidate < best_ask:
                                target_price = candidate
                            break
            else:  # Short Exit (Buying base): check bid support wall or ask resistance
                bid_qtys = [float(b[1]) for b in bids[:10] if len(b) > 1]
                avg_bid_vol = (sum(bid_qtys) / len(bid_qtys)) if bid_qtys else 0.0
                detected_wall_price = None

                for b in bids[:10]:
                    p, q = float(b[0]), float(b[1])
                    if avg_bid_vol > 0 and q >= avg_bid_vol * wall_multiplier and (max_chase_price == 0 or p <= max_chase_price):
                        detected_wall_price = p
                        break

                if detected_wall_price and (detected_wall_price + tick) < best_ask:
                    target_price = detected_wall_price + tick
                else:
                    # Check for ask resistance wall to rest safely inside the spread below best_ask
                    ask_qtys = [float(a[1]) for a in asks[:10] if len(a) > 1]
                    avg_ask_vol = (sum(ask_qtys) / len(ask_qtys)) if ask_qtys else 0.0
                    for a in asks[:10]:
                        p, q = float(a[0]), float(a[1])
                        if avg_ask_vol > 0 and q >= avg_ask_vol * wall_multiplier:
                            candidate = min(best_ask - tick, p - tick)
                            if (max_chase_price == 0 or candidate <= max_chase_price) and best_bid < candidate < best_ask:
                                target_price = candidate
                            break
        except Exception as wall_err:
            logger.debug(f"Wall detection fallback: {wall_err}")

    # Strategy 2: Inside-Spread Pegging
    elif peg_strategy == 'inside_spread' and spread > (tick * 1.5):
        if exit_side == "sell":
            candidate = best_ask - tick
            if candidate > best_bid:
                target_price = candidate
        else:
            candidate = best_bid + tick
            if candidate < best_ask:
                target_price = candidate

    # Strict Maker Post-Only Guard: Must remain strictly on the maker side
    if exit_side == "sell":
        if target_price <= best_bid:
            target_price = best_bid + tick
    else:
        if target_price >= best_ask:
            target_price = best_ask - tick

    def _fmt_price(px: float) -> float:
        if exchange and hasattr(exchange, 'price_to_precision') and symbol:
            try:
                return float(exchange.price_to_precision(symbol, px))
            except Exception:
                pass
        return px

    # Format with exchange precision
    target_price = _fmt_price(target_price)

    # Ensure precision rounding didn't cross the spread
    if exit_side == "sell" and target_price <= best_bid:
        target_price = _fmt_price(best_bid + tick)
        if target_price <= best_bid:
            target_price = best_ask
    elif exit_side == "buy" and target_price >= best_ask:
        target_price = _fmt_price(best_ask - tick)
        if target_price >= best_ask:
            target_price = best_bid

    return target_price


def _compute_max_chase_price(original_sl: float, max_deviation_pct: float, exit_side: str) -> float:
    """Computes circuit breaker price bound from original SL, deviation %, and exit side."""
    if str(exit_side).lower() == "sell":
        return float(original_sl) * (1.0 - (float(max_deviation_pct) / 100.0))
    return float(original_sl) * (1.0 + (float(max_deviation_pct) / 100.0))


from datetime import datetime

# Global registry of active Smart Chase executions: { chase_id: { ... } }
ACTIVE_SMART_CHASES: Dict[str, Dict[str, Any]] = {}


async def stop_smart_chase(
    symbol: str,
    api_key_id: Optional[int] = None,
    user_id: Optional[int] = None,
    chase_id: Optional[str] = None
) -> int:
    """
    Signals any matching active smart chase execution(s) to abort immediately
    and cancel their resting maker order on the exchange.
    Returns the number of stopped chase tasks.
    """
    stopped_count = 0
    for cid, cdata in list(ACTIVE_SMART_CHASES.items()):
        if chase_id:
            if cid != chase_id:
                continue
        else:
            raw_c_sym = str(cdata.get('symbol', '')).strip()
            raw_target_sym = str(symbol or '').strip()
            if raw_target_sym:
                if (':' in raw_c_sym) != (':' in raw_target_sym):
                    continue
                if raw_c_sym.split(':')[0].upper() != raw_target_sym.split(':')[0].upper():
                    continue

        if api_key_id is not None and cdata.get('api_key_id') is not None and int(cdata.get('api_key_id')) != int(api_key_id):
            continue
        if user_id is not None and cdata.get('user_id') is not None and int(cdata.get('user_id')) != int(user_id):
            continue

        logger.info(f"🛑 [Manual Smart Chase] Aborting active chase {cid} for {cdata.get('symbol') or symbol}...")
        cancel_evt = cdata.get('cancel_event')
        if cancel_evt and not cancel_evt.is_set():
            cancel_evt.set()

        # Proactively cancel resting maker limit order on exchange if present
        curr_order_id = cdata.get('current_order_id')
        ex = cdata.get('exchange')
        if curr_order_id and ex:
            try:
                await ex.cancel_order(curr_order_id, cdata.get('symbol') or symbol)
                logger.info(f"🛑 Proactively cancelled resting limit order {curr_order_id} on exchange.")
            except Exception as ce:
                logger.debug(f"Order cancel notice on stop: {ce}")

        stopped_count += 1

    return stopped_count


async def execute_manual_smart_chase(
    exchange,
    symbol: str,
    exit_side: str,              # 'sell' to close long, 'buy' to close short
    sell_amount_raw: float,
    entry_price: float,
    original_sl: float,
    max_deviation_pct: float = 1.0,
    chase_delay_ms: int = 1500,
    max_attempts: int = 15,
    is_futures: bool = False,
    user_id: int = 0,
    api_key_record = None,
    tp_order_id: Optional[str] = None,
    disaster_sl_order_id: Optional[str] = None,
    chase_id: Optional[str] = None,
    chase_mode: str = 'dynamic_bbo',  # 'dynamic_bbo' for real-time orderbook shadowing, 'interval' for timer
    trigger_source: str = 'bid_ask',
    peg_strategy: str = 'bbo',        # 'bbo', 'inside_spread', or 'wall_aware'
    wall_multiplier: float = 2.5,
    entry_order_id: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    # ── STEP 0: Upgrade to dedicated unthrottled order exchange pool instance (purpose='order') ──
    if api_key_record:
        try:
            from app.services.manual_trade_service import ManualTradeService
            order_exchange = await ManualTradeService._get_exchange(api_key_record, is_futures, purpose="order")
            if order_exchange:
                exchange = order_exchange
                logger.info(f"⚡ [Manual Smart Chase] Upgraded to unthrottled dedicated order exchange for {symbol}")
        except Exception as ex_upgrade_err:
            logger.debug(f"Smart Chase exchange upgrade fallback: {ex_upgrade_err}")

    def _sc_ws_ready() -> bool:
        try:
            from app.services.exchange_pool import is_ws_api_ready
            return is_ws_api_ready(exchange, is_futures=is_futures, is_inverse=_is_inverse_market(exchange, symbol))
        except Exception:
            return False

    async def _sc_create_limit(order_amt: float, order_px: float, params_dict: dict):
        if getattr(exchange, 'has', {}).get('createOrderWs') and hasattr(exchange, 'create_order_ws') and _sc_ws_ready():
            try:
                from app.services.manual_trade_service import ManualTradeService
                ws_t, ws_p = ManualTradeService._sanitize_ws_order_args(
                    exchange, 'limit', params_dict, is_futures, is_edit=False
                )
                return await exchange.create_order_ws(symbol, ws_t, exit_side, order_amt, order_px, ws_p)
            except Exception as ws_e:
                err_l = str(ws_e).lower()
                if any(k in err_l for k in ('-5022', '-2010', '-2022', '-4118', 'post', 'reduceonly', 'insufficient')):
                    raise
                logger.debug(f"[Manual Smart Chase] create_order_ws limit fallback to REST: {ws_e}")
        return await exchange.create_limit_order(symbol, exit_side, order_amt, order_px, params_dict)

    async def _sc_create_market(order_amt: float, params_dict: dict):
        if getattr(exchange, 'has', {}).get('createOrderWs') and hasattr(exchange, 'create_order_ws') and _sc_ws_ready():
            try:
                from app.services.manual_trade_service import ManualTradeService
                ws_t, ws_p = ManualTradeService._sanitize_ws_order_args(
                    exchange, 'market', params_dict, is_futures, is_edit=False
                )
                return await exchange.create_order_ws(symbol, ws_t, exit_side, order_amt, None, ws_p)
            except Exception as ws_e:
                logger.debug(f"[Manual Smart Chase] create_order_ws market fallback to REST: {ws_e}")
        return await exchange.create_market_order(symbol, exit_side, order_amt, params=params_dict)

    async def _sc_edit_limit(oid: str, order_amt: float, order_px: float, params_dict: dict):
        if getattr(exchange, 'has', {}).get('editOrderWs') and hasattr(exchange, 'edit_order_ws') and _sc_ws_ready():
            try:
                from app.services.manual_trade_service import ManualTradeService
                ws_t, ws_p = ManualTradeService._sanitize_ws_order_args(
                    exchange, 'limit', params_dict, is_futures, is_edit=True
                )
                return await exchange.edit_order_ws(oid, symbol, ws_t, exit_side, order_amt, order_px, ws_p), "WS"
            except Exception as ws_e:
                err_l = str(ws_e).lower()
                if any(k in err_l for k in ('filled', 'unknown order', '-2011', '-2013', '-5022', '-2021', 'cancelresult', 'immediately match', 'post')):
                    raise
                logger.debug(f"[Manual Smart Chase] edit_order_ws fallback to REST: {ws_e}")
        return await exchange.edit_order(oid, symbol, 'limit', exit_side, order_amt, order_px, params_dict), "Native"

    async def _sc_cancel(oid: str):
        if getattr(exchange, 'has', {}).get('cancelOrderWs') and hasattr(exchange, 'cancel_order_ws') and _sc_ws_ready():
            try:
                return await exchange.cancel_order_ws(oid, symbol)
            except Exception as ws_e:
                err_l = str(ws_e).lower()
                if any(k in err_l for k in ('filled', 'unknown order', '-2011', '-2013')):
                    raise
                logger.debug(f"[Manual Smart Chase] cancel_order_ws fallback to REST: {ws_e}")
        return await exchange.cancel_order(oid, symbol)

    chase_delay_sec = max(0.2, chase_delay_ms / 1000.0)
    exchange_name = getattr(api_key_record, 'exchange', 'exchange').capitalize() if api_key_record else 'Exchange'
    min_notional = _get_min_notional(exchange, symbol)
    ob_depth_limit = 20 if peg_strategy == 'wall_aware' else 5

    exec_info = (
        "Aggressive Real-Time BBO Shadowing (25ms poll, 0ms >=2t / 50ms 1t micro-confirm + Ping-Pong Guard)"
        if chase_mode == 'dynamic_bbo'
        else f"Interval Timer ({chase_delay_ms}ms throttle)"
    )
    logger.info(
        f"🛡️ [Manual Smart Chase] Starting for {symbol} ({exit_side.upper()}) | Mode: {chase_mode.upper()} | "
        f"Strategy: {peg_strategy.upper()} | Amount: {sell_amount_raw} | SL Trigger: {original_sl} | "
        f"Max Dev: {max_deviation_pct}% | Execution: {exec_info} | MinNotional: ${min_notional:.2f}"
    )

    # Detect Binance Hedge Mode on Futures (cached in RAM to avoid 255ms roundtrip)
    is_hedge_mode = False
    is_inverse = _is_inverse_market(exchange, symbol)
    if is_futures and exchange_name.lower().startswith('binance'):
        try:
            from app.services.manual_trade_service import ManualTradeService
            is_hedge_mode = await ManualTradeService._is_binance_hedge_mode(exchange, symbol, is_inverse=is_inverse)
            logger.info(f"🛡️ [Manual Smart Chase] Binance Futures mode (cached): {'Hedge' if is_hedge_mode else 'One-Way'}")
        except Exception:
            methods = (
                ['dapiPrivateGetPositionSideDual', 'fapiPrivateGetPositionSideDual']
                if is_inverse else
                ['fapiPrivateGetPositionSideDual', 'dapiPrivateGetPositionSideDual']
            )
            for method_name in methods:
                method = getattr(exchange, method_name, None)
                if method and callable(method):
                    try:
                        res = await method()
                        is_hedge_mode = bool(res.get('dualSidePosition', False))
                        logger.info(f"🛡️ [Manual Smart Chase] Binance Futures mode: {'Hedge' if is_hedge_mode else 'One-Way'}")
                        break
                    except Exception:
                        pass

    cid = chase_id or f"chase_{getattr(api_key_record, 'id', user_id)}_{symbol}_{int(datetime.utcnow().timestamp())}"

    # Cancel this bracket's own TP and Disaster SL (protecting other independent brackets on the same symbol!)
    async def _cleanup_other_orders(scan_unlinked: bool = False):
        nonlocal tp_order_id, disaster_sl_order_id
        from app.services.bracket_order_service import BracketOrderService
        cancel_tasks = []
        labels = []
        had_own_linked_orders = bool(tp_order_id or disaster_sl_order_id)
        own_tp_str = str(tp_order_id) if tp_order_id else None
        own_dis_str = str(disaster_sl_order_id) if disaster_sl_order_id else None
        if tp_order_id:
            cancel_tasks.append(
                BracketOrderService._cancel_futures_order_universal(exchange, tp_order_id, symbol, is_conditional=False)
            )
            labels.append(('TP', str(tp_order_id)))
        if disaster_sl_order_id:
            cancel_tasks.append(
                BracketOrderService._cancel_futures_order_universal(exchange, disaster_sl_order_id, symbol, is_conditional=True)
            )
            labels.append(('Disaster SL', str(disaster_sl_order_id)))
        if entry_order_id and str(entry_order_id) in BracketOrderService.ACTIVE_ENTRY_MONITORS:
            entry_mon = BracketOrderService.ACTIVE_ENTRY_MONITORS.get(str(entry_order_id))
            if entry_mon and not entry_mon.get('cancelled'):
                entry_mon['cancelled'] = True
                cancel_tasks.append(
                    BracketOrderService._cancel_futures_order_universal(exchange, str(entry_order_id), symbol, is_conditional=False)
                )
                labels.append(('Partial Entry', str(entry_order_id)))

        # Only scan open orders on exchange if requested (e.g. balance/reduceOnly blocked) or if no linked TP/SL ID was passed,
        # and ALWAYS protect TP / Disaster SL / active chase orders belonging to other independent brackets!
        if scan_unlinked or not had_own_linked_orders:
            protected_order_ids = set()
            try:
                for s_id, s_data in list(BracketOrderService.ACTIVE_SOFTWARE_SL.items()):
                    if chase_id and str(s_id) == str(chase_id):
                        continue
                    if s_data.get('cancelled'):
                        continue
                    if s_data.get('tp_order_id'):
                        protected_order_ids.add(str(s_data.get('tp_order_id')))
                    if s_data.get('disaster_sl_order_id'):
                        protected_order_ids.add(str(s_data.get('disaster_sl_order_id')))
            except Exception:
                pass
            try:
                for eb_data in list(BracketOrderService.ACTIVE_ENTRY_BRACKETS.values()):
                    if eb_data.get('cancelled'):
                        continue
                    eb_tp_id = eb_data.get('tp_order_id')
                    if eb_tp_id and str(eb_tp_id) != own_tp_str:
                        protected_order_ids.add(str(eb_tp_id))
            except Exception:
                pass
            try:
                for k_tp_id in list(BracketOrderService.KNOWN_TP_ORDER_IDS):
                    if k_tp_id and str(k_tp_id) != own_tp_str:
                        protected_order_ids.add(str(k_tp_id))
            except Exception:
                pass
            try:
                for s_cid, s_cdata in list(ACTIVE_SMART_CHASES.items()):
                    if str(s_cid) == str(cid):
                        continue
                    c_oid = s_cdata.get('current_order_id')
                    if c_oid:
                        protected_order_ids.add(str(c_oid))
            except Exception:
                pass
            if own_tp_str:
                protected_order_ids.discard(own_tp_str)
            if own_dis_str:
                protected_order_ids.discard(own_dis_str)

            try:
                open_orders = await exchange.fetch_open_orders(symbol)
                if is_futures and not is_inverse:
                    try:
                        cond_orders = await exchange.fetch_open_orders(symbol, params={'stop': True})
                        if cond_orders:
                            open_orders.extend(cond_orders)
                    except Exception:
                        pass
                for o in open_orders:
                    oid = str(o.get('id'))
                    if not oid or oid in [l[1] for l in labels] or oid in protected_order_ids:
                        continue
                    o_side = str(o.get('side', '')).lower()
                    o_info = o.get('info', {}) if isinstance(o.get('info'), dict) else {}
                    is_reduce = o.get('reduceOnly') or o_info.get('reduceOnly') in [True, 'true', 'True']
                    raw_type = str(o.get('type', '')).lower()
                    info_type = str(o_info.get('orderType') or o_info.get('type') or o_info.get('origType') or '').lower()
                    has_trig = False
                    for cand in (o.get('stopPrice'), o.get('triggerPrice'), o_info.get('triggerPrice'), o_info.get('stopPrice'), o_info.get('activatePrice')):
                        if cand is not None:
                            try:
                                if float(cand) > 0:
                                    has_trig = True
                                    break
                            except (ValueError, TypeError):
                                pass
                    is_stop = (
                        'stop' in raw_type or 'take_profit' in raw_type or
                        'stop' in info_type or 'take_profit' in info_type or
                        has_trig
                    )

                    if o_side == exit_side or (is_reduce and o_side == exit_side) or (is_stop and o_side == exit_side):
                        cancel_tasks.append(BracketOrderService._cancel_futures_order_universal(exchange, oid, symbol))
                        labels.append(('ConflictingExitOrder', oid))
            except Exception as open_err:
                logger.debug(f"Open orders fetch during cleanup non-fatal error: {open_err}")

        cancelled_count = 0
        if cancel_tasks:
            results = await asyncio.gather(*cancel_tasks, return_exceptions=True)
            for (lbl, oid), res in zip(labels, results):
                if isinstance(res, Exception):
                    logger.debug(f"Failed to cancel {lbl} order {oid}: {res}")
                else:
                    cancelled_count += 1
                    logger.info(f"🛡️ [Manual Smart Chase] Cancelled {lbl} order {oid} to release locked balance")
        tp_order_id = None
        disaster_sl_order_id = None
        return cancelled_count > 0

    # Send Notification helper
    async def _send_notify(msg: str):
        if user_id:
            try:
                db = SessionLocal()
                try:
                    await NotificationService.send_message(db, user_id, msg, alert_type="alert_manual_trade")
                finally:
                    db.close()
            except Exception as notify_err:
                logger.warning(f"Telegram notification failed (non-fatal): {notify_err}")

    # ── STEP 1 & 2: ULTRA-FAST STARTUP (1-RTT FUTURES PARALLEL CLEANUP / FAST SPOT RELEASE) ──
    # - Real Binance Futures: `reduceOnly` / Hedge `positionSide` orders do NOT require waiting for
    #   TP/Disaster SL cancel or a blocking pre-place `fetch_positions()` RTT -> 1 RTT total!
    # - Real Spot: Cancel linked TP first (if any) to unlock Spot balance, then skip blocking
    #   80ms sleep + `fetch_balance()` RTT (Binance enforces balance atomically and `-2010` auto-clamps!).
    is_real_futures_fast_startup = bool(
        is_futures
        and isinstance(getattr(exchange, 'urls', None), dict)
        and sell_amount_raw > 0
    )
    is_real_spot_fast_startup = bool(
        not is_futures
        and isinstance(getattr(exchange, 'urls', None), dict)
        and sell_amount_raw > 0
    )
    _startup_cleanup_task: Optional[asyncio.Task] = None
    had_cancelled_orders = False
    if is_real_futures_fast_startup:
        if tp_order_id or disaster_sl_order_id or entry_order_id:
            _startup_cleanup_task = asyncio.create_task(_cleanup_other_orders(scan_unlinked=False))
    elif is_real_spot_fast_startup:
        if tp_order_id or disaster_sl_order_id or entry_order_id:
            had_cancelled_orders = await _cleanup_other_orders(scan_unlinked=False)
    else:
        had_cancelled_orders = await _cleanup_other_orders()

    # Format initial amount
    remaining_amount = sell_amount_raw
    attempts = 0
    attempt_max_str = str(max_attempts) if max_attempts > 0 else '∞ (Continuous)'
    if hasattr(exchange, 'amount_to_precision'):
        try:
            remaining_amount = float(exchange.amount_to_precision(symbol, remaining_amount))
        except Exception:
            pass

    # Balance sync helper to avoid "insufficient balance" rejections
    async def _sync_and_clamp_amount(price: float, cached_bal: Optional[dict] = None, force_refresh: bool = False) -> float:
        nonlocal remaining_amount
        # Ultra-fast path: on real Futures & real Spot initial attempt (and subsequent re-peg attempts without
        # balance/reduceOnly errors), avoid a blocking 250-300ms REST roundtrip (exchange enforces atomically).
        if not force_refresh and remaining_amount > 0:
            if is_futures and is_real_futures_fast_startup:
                return remaining_amount
            if not is_futures and is_real_spot_fast_startup and cached_bal is None:
                return remaining_amount
            if attempts > 1 and cached_bal is None:
                return remaining_amount

        if is_futures:
            try:
                is_inv = _is_inverse_market(exchange, symbol)
                live_contracts = await _get_live_position_contracts(exchange, symbol, exit_side, is_inv)
                if live_contracts == 0.0:
                    logger.info(
                        f"✅ [Manual Smart Chase] Live futures position for {symbol} is 0.0! "
                        f"Position was closed/filled externally."
                    )
                    remaining_amount = 0.0
                    return 0.0
                elif live_contracts > 0.0 and live_contracts < remaining_amount:
                    adjusted = float(exchange.amount_to_precision(symbol, live_contracts)) if hasattr(exchange, 'amount_to_precision') else live_contracts
                    if adjusted != remaining_amount:
                        logger.info(
                            f"🔄 [Manual Smart Chase] Clamped exit amount from {remaining_amount} to live position: {adjusted}"
                        )
                        remaining_amount = adjusted
            except Exception as fe:
                logger.warning(f"⚠️ [Manual Smart Chase] Futures position sync warning: {fe}")
            return remaining_amount

        try:
            parts = symbol.split('/')
            if len(parts) >= 2:
                base_asset = parts[0]
                quote_asset = parts[1].split(':')[0]

                bal = cached_bal if cached_bal is not None else await exchange.fetch_balance()
                if exit_side == "sell":
                    # Exiting Long: We are selling base_asset (e.g. DOGE)
                    free_base = float(bal.get(base_asset, {}).get('free', 0.0))
                    if free_base <= 0:
                        logger.warning(f"⚠️ [Manual Smart Chase] No free {base_asset} available to sell!")
                        return 0.0
                    if free_base < remaining_amount:
                        adjusted = float(exchange.amount_to_precision(symbol, free_base))
                        if adjusted != remaining_amount:
                            logger.info(
                                f"🔄 [Manual Smart Chase] Clamped sell amount from {remaining_amount} to available {base_asset} balance: {adjusted}"
                            )
                            remaining_amount = adjusted
                else:
                    # Exiting Short: We are buying base_asset using quote_asset (e.g. FDUSD)
                    free_quote = float(bal.get(quote_asset, {}).get('free', 0.0))
                    if free_quote <= 0:
                        logger.warning(f"⚠️ [Manual Smart Chase] No free {quote_asset} available to buy {base_asset}!")
                        return 0.0

                    # Reserve 0.2% for maker fee buffer so Binance never rejects for insufficient quote balance
                    usable_quote = free_quote * 0.998
                    max_affordable_base = usable_quote / price if price > 0 else 0.0

                    if max_affordable_base < remaining_amount:
                        adjusted = float(exchange.amount_to_precision(symbol, max_affordable_base))
                        if adjusted != remaining_amount:
                            logger.info(
                                f"🔄 [Manual Smart Chase] Clamped buy amount from {remaining_amount} to affordable {base_asset} ({usable_quote:.4f} {quote_asset} free): {adjusted}"
                            )
                            remaining_amount = adjusted
        except Exception as sync_e:
            logger.warning(f"⚠️ [Manual Smart Chase] Balance sync warning (non-fatal): {sync_e}")

        return remaining_amount

    async def _await_startup_cleanup():
        if _startup_cleanup_task is not None and not _startup_cleanup_task.done():
            try:
                await asyncio.wait_for(_startup_cleanup_task, timeout=2.0)
            except Exception:
                pass

    async def _fetch_ob_fast_or_rest(depth_limit: int = 5):
        if peg_strategy == 'wall_aware':
            try:
                from app.services.liquidity_wall_navigator import fetch_l2_depth_fast
                l2_ob = await fetch_l2_depth_fast(exchange, symbol, limit=max(20, depth_limit))
                if l2_ob and l2_ob.get('bids') and l2_ob.get('asks'):
                    return l2_ob
            except Exception:
                pass
        elif peg_strategy in ('bbo', 'inside_spread'):
            try:
                from app.services.smart_peg_entry_executor import _fetch_bbo_fast
                bbo_ob = await _fetch_bbo_fast(exchange, symbol)
                if bbo_ob and bbo_ob.get('bids') and bbo_ob.get('asks'):
                    return bbo_ob
            except Exception:
                pass
        return await exchange.fetch_order_book(symbol, limit=depth_limit)

    # ── STEP 2: CONCURRENT BALANCE SYNC & L2 ORDERBOOK FETCH ──
    # Concurrently fetching balance and initial L2 book (or ~1ms Redis BBO) saves ~250-350ms!
    cached_initial_ob = None
    initial_bal = None
    if not is_futures:
        if is_real_spot_fast_startup:
            # 0ms in-process RAM BBO read + RAM cached balance (when no TP cancelled);
            # skips 80ms sleep + 273ms REST fetch_balance() RTT! (-2010 handler auto-clamps on ledger lag)
            try:
                ob_res = await _fetch_ob_fast_or_rest(ob_depth_limit)
                if isinstance(ob_res, dict):
                    cached_initial_ob = ob_res
            except Exception:
                pass
            if not had_cancelled_orders and getattr(api_key_record, 'id', None) is not None:
                try:
                    from app.services.manual_trade_service import ManualTradeService
                    ram_bal = ManualTradeService._get_cached_wallet_balance(
                        int(api_key_record.id), is_futures=False, max_age_seconds=300.0
                    )
                    if isinstance(ram_bal, dict) and ram_bal:
                        initial_bal = ram_bal
                except Exception:
                    pass
        else:
            if had_cancelled_orders:
                await asyncio.sleep(0.08)  # Minimal ledger release buffer only when an exchange order was actually cancelled
            bal_res, ob_res = await asyncio.gather(
                exchange.fetch_balance(),
                _fetch_ob_fast_or_rest(ob_depth_limit),
                return_exceptions=True
            )
            if not isinstance(ob_res, Exception) and isinstance(ob_res, dict):
                cached_initial_ob = ob_res
            if not isinstance(bal_res, Exception) and isinstance(bal_res, dict):
                initial_bal = bal_res
    else:
        if is_real_futures_fast_startup:
            # 0ms in-process RAM BBO read -> immediately proceed to 1st maker order (1 RTT total!)
            try:
                ob_res = await _fetch_ob_fast_or_rest(ob_depth_limit)
                if isinstance(ob_res, dict):
                    cached_initial_ob = ob_res
            except Exception:
                pass
        else:
            pos_fut_res, ob_res = await asyncio.gather(
                _sync_and_clamp_amount(original_sl),
                _fetch_ob_fast_or_rest(ob_depth_limit),
                return_exceptions=True
            )
            if not isinstance(ob_res, Exception) and isinstance(ob_res, dict):
                cached_initial_ob = ob_res

    # Initial clamp (instant, using pre-fetched balance)
    if not is_futures:
        remaining_amount = await _sync_and_clamp_amount(original_sl, cached_bal=initial_bal)

    # Spot-specific ledger lag resilience: if balance is 0 right after cancelling TP order, give Binance ledger a short moment to release
    if not is_futures and remaining_amount <= 0 and sell_amount_raw > 0:
        for r_attempt in range(2):
            await asyncio.sleep(0.25)
            try:
                fresh_bal = await exchange.fetch_balance()
                remaining_amount = await _sync_and_clamp_amount(original_sl, cached_bal=fresh_bal)
                if remaining_amount > 0:
                    logger.info(f"🔓 [Manual Smart Chase] Spot balance successfully unlocked: {remaining_amount}")
                    break
            except Exception as fb_err:
                logger.debug(f"Spot balance re-fetch error: {fb_err}")

    if is_futures and remaining_amount <= 0:
        logger.info(
            f"✅ [Manual Smart Chase] Position for {symbol} is already 0.0 before start. Terminating immediately."
        )
        await _await_startup_cleanup()
        return {'status': 'closed', 'id': 'position_already_closed', 'filled': sell_amount_raw}

    initial_notional = _calc_order_notional_usd(exchange, symbol, remaining_amount, original_sl)
    if remaining_amount <= 0 or initial_notional < min_notional:
        logger.info(
            f"✅ [Manual Smart Chase] Aborted: initial amount {remaining_amount} (~${initial_notional:.2f}) is dust or below Min Notional ${min_notional:.2f}."
        )
        await _await_startup_cleanup()
        return {'status': 'closed', 'id': 'dust_prevented', 'filled': sell_amount_raw}

    # Circuit Breaker Price Boundary
    max_chase_price = _compute_max_chase_price(original_sl, max_deviation_pct, exit_side)

    cancel_event = asyncio.Event()
    order_event = asyncio.Event()

    ACTIVE_SMART_CHASES[cid] = {
        'chase_id': cid,
        'symbol': symbol,
        'api_key_id': getattr(api_key_record, 'id', None),
        'user_id': user_id,
        'exchange': exchange,
        'side': exit_side,
        'original_sl': original_sl,
        'max_deviation_pct': max_deviation_pct,
        'max_chase_price': max_chase_price,
        'target_updated': False,
        'amount': remaining_amount,
        'status': 'chasing',
        'current_attempt': 0,
        'max_attempts': max_attempts,
        'current_maker_price': original_sl,
        'current_order_id': None,
        'chase_mode': chase_mode,
        'trigger_source': trigger_source,
        'peg_strategy': peg_strategy,
        'wall_multiplier': wall_multiplier,
        'cancel_event': cancel_event,
        'order_event': order_event,
        'ws_order_snapshot': None,
        'started_at': datetime.utcnow().isoformat()
    }
    try:
        from app.services.manual_trade_persistence import schedule_upsert_monitor
        schedule_upsert_monitor(
            monitor_id=cid,
            kind='smart_chase',
            user_id=user_id,
            api_key_id=getattr(api_key_record, 'id', None),
            symbol=symbol,
            is_futures=is_futures,
            side=exit_side,
            status='chasing',
            sl_type='smart_chase',
            sl_mode='SMART_CHASE',
            amount=float(remaining_amount or 0.0),
            entry_price=float(entry_price or 0.0),
            trigger_price=float(original_sl or 0.0),
            entry_order_id=str(entry_order_id) if entry_order_id else None,
            tp_order_id=str(tp_order_id) if tp_order_id else None,
            disaster_sl_order_id=str(disaster_sl_order_id) if disaster_sl_order_id else None,
            config={
                'original_sl': float(original_sl or 0.0),
                'max_deviation_pct': float(max_deviation_pct),
                'chase_delay_ms': int(chase_delay_ms),
                'max_attempts': int(max_attempts),
                'chase_mode': str(chase_mode),
                'trigger_source': str(trigger_source),
                'peg_strategy': str(peg_strategy),
                'wall_multiplier': float(wall_multiplier),
            },
        )
    except Exception:
        pass

    def _sync_live_target() -> bool:
        nonlocal original_sl, max_chase_price
        c_state = ACTIVE_SMART_CHASES.get(cid)
        if not c_state:
            return False
        live_sl = c_state.get('original_sl')
        was_updated = bool(c_state.get('target_updated'))
        if live_sl is not None and (float(live_sl) != float(original_sl) or was_updated):
            original_sl = float(live_sl)
            max_chase_price = _compute_max_chase_price(original_sl, max_deviation_pct, exit_side)
            c_state['max_chase_price'] = max_chase_price
            c_state['target_updated'] = False
            logger.info(
                f"🎯 [Manual Smart Chase] Synced live target update for {symbol}: "
                f"original_sl={original_sl}, max_chase_price={max_chase_price}"
            )
            return True
        return False

    def _format_rem_amount(val: float) -> float:
        amt = max(0.0, float(val))
        if hasattr(exchange, 'amount_to_precision'):
            try:
                return float(exchange.amount_to_precision(symbol, amt))
            except Exception:
                pass
        return amt

    chase_active = True
    attempts = 0
    reduce_only_rejections = 0
    order_processed_filled = 0.0
    final_res = None

    while chase_active:
        if cancel_event.is_set():
            logger.info(f"🛑 [Manual Smart Chase] Cancel signal detected before attempt {attempts + 1}. Aborting.")
            final_res = {'status': 'cancelled', 'id': 'user_stopped'}
            break

        if max_attempts > 0 and attempts >= max_attempts:
            break

        _sync_live_target()
        attempts += 1

        # 1. Fetch live orderbook (reuse pre-fetched cached_initial_ob for zero-wait execution on initial run and re-pegs!)
        current_price = original_sl
        ob = None
        if cached_initial_ob is not None:
            ob = cached_initial_ob
            cached_initial_ob = None
        else:
            try:
                ob = await _fetch_ob_fast_or_rest(ob_depth_limit)
            except Exception as ob_e:
                logger.warning(f"⚠️ [Manual Smart Chase] Could not fetch orderbook, falling back to ticker: {ob_e}")

        if ob and ob.get('bids') and ob.get('asks') and len(ob['bids']) > 0 and len(ob['asks']) > 0:
            best_bid = float(ob['bids'][0][0])
            best_ask = float(ob['asks'][0][0])
            current_price = best_bid if exit_side == "sell" else best_ask
        else:
            try:
                from app.services.smart_peg_entry_executor import _fetch_ticker_fast
                ticker = await _fetch_ticker_fast(exchange, symbol, require_last=False)
                current_price = float(ticker.get('last') or original_sl)
                best_bid = float(ticker.get('bid') or current_price)
                best_ask = float(ticker.get('ask') or current_price)
                ob = {'bids': [[best_bid, 1.0]], 'asks': [[best_ask, 1.0]]}
            except Exception:
                best_bid = original_sl
                best_ask = original_sl
                ob = {'bids': [[best_bid, 1.0]], 'asks': [[best_ask, 1.0]]}

        tick = _get_market_tick(exchange, symbol, current_price)

        # 2. Compute Maker Price according to chosen Strategy (BBO / Inside-Spread / Wall-Aware)
        target_maker_price = _calculate_target_maker_price(
            exit_side=exit_side,
            ob=ob,
            tick=tick,
            peg_strategy=peg_strategy,
            wall_multiplier=wall_multiplier,
            max_chase_price=max_chase_price,
            exchange=exchange,
            symbol=symbol
        )

        # Synchronize and clamp amount with live wallet balance before placing
        remaining_amount = await _sync_and_clamp_amount(target_maker_price)
        order_notional = _calc_order_notional_usd(exchange, symbol, remaining_amount, target_maker_price)
        if remaining_amount <= 0 or order_notional < min_notional:
            logger.info(
                f"✅ [Manual Smart Chase] Remaining order value ${order_notional:.2f} < Min Notional ${min_notional:.2f}. "
                f"Position is effectively closed (dust prevented)."
            )
            final_res = final_res or {'status': 'closed', 'id': 'dust_closed', 'filled': remaining_amount}
            break

        # Update live registry state for frontend tracking
        if cid in ACTIVE_SMART_CHASES:
            ACTIVE_SMART_CHASES[cid]['current_attempt'] = attempts
            ACTIVE_SMART_CHASES[cid]['current_maker_price'] = target_maker_price
            ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount

        # 3. Check Circuit Breaker
        circuit_breaker_hit = False
        if exit_side == "sell" and target_maker_price < max_chase_price:
            circuit_breaker_hit = True
        elif exit_side == "buy" and target_maker_price > max_chase_price:
            circuit_breaker_hit = True

        if circuit_breaker_hit:
            logger.warning(
                f"🚨 [Manual Smart Chase] Circuit Breaker hit! Target {target_maker_price} breached limit {max_chase_price}. Sweeping Market!"
            )
            params = {}
            if is_futures:
                if is_hedge_mode:
                    params['positionSide'] = 'LONG' if exit_side == 'sell' else 'SHORT'
                else:
                    params['reduceOnly'] = True

            sweep_amt = remaining_amount
            if not is_futures:
                try:
                    bal = await exchange.fetch_balance()
                    parts = symbol.split('/')
                    base_asset = parts[0]
                    quote_asset = parts[1].split(':')[0]
                    if exit_side == 'sell':
                        free_b = float(bal.get(base_asset, {}).get('free', 0.0))
                        sweep_amt = float(exchange.amount_to_precision(symbol, free_b))
                    else:
                        free_q = float(bal.get(quote_asset, {}).get('free', 0.0))
                        usable_q = free_q * 0.985
                        sweep_amt = float(exchange.amount_to_precision(symbol, usable_q / target_maker_price))
                except Exception as b_err:
                    logger.debug(f"Sweep balance check non-fatal error: {b_err}")

            sweep_notional = _calc_order_notional_usd(exchange, symbol, sweep_amt, target_maker_price)
            if sweep_amt > 0 and sweep_notional >= min_notional:
                try:
                    final_res = await _sc_create_market(sweep_amt, params)
                    msg = (
                        f"🚨 *Smart Chase Circuit Breaker Triggered!*\n"
                        f"Exchange: {exchange_name}\n"
                        f"Pair: `{symbol}`\n"
                        f"Action: Emergency Market Sweep ({exit_side.upper()})\n"
                        f"Amount: `{sweep_amt}`\n"
                        f"Breached Price: `{target_maker_price}`\n"
                        f"Original SL: `{original_sl}` (Max Dev: {max_deviation_pct}%)"
                    )
                    await _send_notify(msg)
                except Exception as sweep_e:
                    logger.error(f"❌ Market Sweep failed: {sweep_e}")
            elif sweep_amt > 0:
                logger.info(
                    f"ℹ️ [Manual Smart Chase] Circuit Breaker sweep value ${sweep_notional:.2f} < Min Notional ${min_notional:.2f}. "
                    f"Skipping market order (dust prevented)."
                )
                final_res = {'status': 'closed', 'id': 'dust_sweep_skipped', 'filled': sweep_amt}
            break

        # 4. Prepare params & Place Post-Only Maker Order
        attempt_max_str = str(max_attempts) if max_attempts > 0 else '∞ (Continuous)'
        logger.info(
            f"⚡ [Manual Smart Chase] Attempt {attempts}/{attempt_max_str}: Sending Post-Only {exit_side.upper()} "
            f"for {remaining_amount} at {target_maker_price} (Orderbook: Bid={best_bid}, Ask={best_ask})"
        )
        ex_params = {'postOnly': True}
        if is_futures:
            if is_hedge_mode:
                ex_params['positionSide'] = 'LONG' if exit_side == 'sell' else 'SHORT'
                ex_params.pop('reduceOnly', None)
            else:
                ex_params['reduceOnly'] = True

        chase_res = None
        try:
            chase_res = await _sc_create_limit(remaining_amount, target_maker_price, ex_params)
            if chase_res and str(chase_res.get('status', '')).lower() in ('expired', 'rejected', 'canceled', 'cancelled'):
                raise Exception(f"Post-Only GTX order returned status={chase_res.get('status')}")
        except Exception as place_e:
            err_str = str(place_e)
            is_postonly_rejection = (
                'immediately match' in err_str.lower()
                or '-5022' in err_str
                or (is_futures and '-2010' in err_str)
                or 'post only' in err_str.lower()
                or 'postonly' in err_str.lower()
                or 'post-only' in err_str.lower()
                or 'expired' in err_str.lower()
            )

            if is_postonly_rejection:
                logger.warning(
                    f"⚠️ [Manual Smart Chase] Post-Only rejected by exchange (spread crossed: {err_str}). "
                    f"Re-fetching book and retrying with safe maker buffer..."
                )
                chase_res = None
                try:
                    # Nudge 1 tick further away to ensure it rests as maker
                    fresh_ob = await _fetch_ob_fast_or_rest(5)
                    f_bid = float(fresh_ob['bids'][0][0]) if fresh_ob.get('bids') else best_bid
                    f_ask = float(fresh_ob['asks'][0][0]) if fresh_ob.get('asks') else best_ask

                    if exit_side == "sell":
                        adj_price = f_ask + tick
                    else:
                        adj_price = f_bid - tick

                    if hasattr(exchange, 'price_to_precision') and getattr(exchange, 'markets', None) and symbol in exchange.markets:
                        adj_price = float(exchange.price_to_precision(symbol, adj_price))

                    # Re-sync amount for adjusted price
                    remaining_amount = await _sync_and_clamp_amount(adj_price)
                    adj_notional = remaining_amount * adj_price

                    if adj_notional >= min_notional and ((exit_side == "sell" and adj_price >= max_chase_price) or (exit_side == "buy" and adj_price <= max_chase_price)):
                        logger.info(f"🔄 Retrying with adjusted maker price {adj_price}...")
                        chase_res = await _sc_create_limit(remaining_amount, adj_price, ex_params)
                        if chase_res and str(chase_res.get('status', '')).lower() not in ('expired', 'rejected', 'canceled', 'cancelled') and chase_res.get('id'):
                            target_maker_price = adj_price
                        else:
                            chase_res = None
                except Exception as retry_e:
                    logger.warning(f"⚠️ Adjusted Maker retry failed: {retry_e}")
                    chase_res = None
            elif '-2022' in err_str or '-4118' in err_str or 'reduceonly' in err_str.lower():
                reduce_only_rejections += 1
                logger.warning(
                    f"⚠️ [Manual Smart Chase] ReduceOnly rejection (-2022/-4118) #{reduce_only_rejections} on attempt {attempts}: {err_str}. "
                    f"Force clearing unlinked open orders on exchange and checking live position..."
                )
                if _startup_cleanup_task is not None and not _startup_cleanup_task.done():
                    try:
                        await _startup_cleanup_task
                    except Exception:
                        pass
                await _cleanup_other_orders(scan_unlinked=True)
                if is_futures:
                    is_inv = _is_inverse_market(exchange, symbol)
                    live_pos = await _get_live_position_contracts(exchange, symbol, exit_side, is_inv)
                    if live_pos == 0.0:
                        logger.info(
                            f"✅ [Manual Smart Chase] Live position for {symbol} is 0.0 after ReduceOnly rejection. "
                            f"Position has already been closed/filled. Terminating Smart Chase."
                        )
                        final_res = {'status': 'closed', 'id': 'position_already_closed', 'filled': sell_amount_raw}
                        break
                    elif live_pos > 0.0 and live_pos < remaining_amount:
                        remaining_amount = float(exchange.amount_to_precision(symbol, live_pos)) if hasattr(exchange, 'amount_to_precision') else live_pos
                        logger.info(f"🔄 Re-clamped remaining amount to live position: {remaining_amount}")

                if reduce_only_rejections >= 3:
                    logger.error(
                        f"❌ [Manual Smart Chase] ReduceOnly rejected {reduce_only_rejections} times consecutively. "
                        f"Position likely closed or blocked by exchange. Aborting Smart Chase to prevent loop."
                    )
                    final_res = {'status': 'closed', 'id': 'reduce_only_aborted', 'filled': sell_amount_raw}
                    break

                await asyncio.sleep(0.2)
                continue
            elif not is_futures and ('insufficient' in err_str.lower() or '-2010' in err_str):
                logger.warning(
                    f"⚠️ [Manual Smart Chase] Spot balance not free (-2010/insufficient) on attempt {attempts}: {err_str}. "
                    f"Force clearing unlinked open orders on exchange and re-clamping balance..."
                )
                await _cleanup_other_orders(scan_unlinked=True)
                await asyncio.sleep(0.25)
                remaining_amount = await _sync_and_clamp_amount(target_maker_price, force_refresh=True)
                continue
            else:
                logger.warning(f"⚠️ [Manual Smart Chase] Order placement error on attempt {attempts}: {err_str}")

            if not chase_res or not chase_res.get('id'):
                # Check if position was closed externally
                if is_futures:
                    try:
                        is_inv = _is_inverse_market(exchange, symbol)
                        live_pos = await _get_live_position_contracts(exchange, symbol, exit_side, is_inv)
                        if live_pos == 0.0:
                            logger.info("✅ [Manual Smart Chase] Position already closed natively. Aborting Smart Chase.")
                            final_res = {'status': 'closed', 'id': 'position_already_closed', 'filled': sell_amount_raw}
                            break
                        elif live_pos > 0.0 and live_pos < remaining_amount:
                            remaining_amount = float(exchange.amount_to_precision(symbol, live_pos)) if hasattr(exchange, 'amount_to_precision') else live_pos
                    except Exception:
                        pass
                await asyncio.sleep(chase_delay_sec)
                continue

        if chase_res and chase_res.get('id'):
            order_id = str(chase_res['id'])
            order_processed_filled = 0.0
            order_event.clear()
            if cid in ACTIVE_SMART_CHASES:
                ACTIVE_SMART_CHASES[cid]['current_order_id'] = order_id
                ACTIVE_SMART_CHASES[cid]['ws_order_snapshot'] = None
            try:
                from app.services.manual_trade_persistence import schedule_update_monitor
                schedule_update_monitor(
                    cid,
                    fields={'amount': float(remaining_amount), 'trigger_price': float(original_sl)},
                    config_patch={'current_order_id': order_id, 'original_sl': float(original_sl)},
                )
            except Exception:
                pass
            logger.info(f"✅ [Manual Smart Chase] Order #{order_id} ACTIVE on exchange book at {target_maker_price} (Mode: {chase_mode.upper()})")

            user_cancelled = False
            repeg_triggered = False
            order_already_cancelled = False
            latest_order_chk = chase_res if str(chase_res.get('status', '')).lower() in ('closed', 'filled') else None

            if latest_order_chk is None:
                if chase_mode == 'dynamic_bbo':
                    peg_poll_interval = 0.025 if peg_strategy in ('bbo', 'inside_spread') else 0.10
                    chk_poll_every = max(1, int(round(0.50 / peg_poll_interval)))
                    # Aggressive Tiered Micro-Confirm (SaaS-safe):
                    # - >= 2 ticks drift away: 0ms confirm (instant 1-RTT re-peg!)
                    # - 1 tick drift away: 50ms micro-confirm (filters 1-tick micro-flickers without 1.5s lag!)
                    micro_confirm_sec = 0.05
                    max_peg_watch_time = max(15.0, chase_delay_sec * 5.0)  # Give resting order ample time (15s+) at Top-of-Book
                    start_watch_time = asyncio.get_event_loop().time()
                    poll_count = 0
                    order_chk_task = None
                    away_since_mono: Optional[float] = None
                    prev_maker_price: Optional[float] = None
                    repeg_timestamps = deque(maxlen=24)
                    last_repeg_mono = 0.0

                    try:
                        while True:
                            if cancel_event.is_set():
                                user_cancelled = True
                                break

                            await asyncio.sleep(peg_poll_interval)
                            poll_count += 1

                            target_changed = _sync_live_target()
                            if target_changed:
                                if (exit_side == "sell" and target_maker_price < max_chase_price) or (exit_side == "buy" and target_maker_price > max_chase_price):
                                    logger.warning(
                                        f"🚨 [Dynamic BBO Peg] Live target update breached circuit breaker: "
                                        f"Resting={target_maker_price} vs Limit={max_chase_price}. Breaking watch to re-evaluate!"
                                    )
                                    break
                                if cid in ACTIVE_SMART_CHASES:
                                    ACTIVE_SMART_CHASES[cid]['current_maker_price'] = target_maker_price

                            # PRIORITY 0: Sub-millisecond WS UserOrderStream fill / cancel wakeup
                            ws_snap = None
                            if order_event.is_set():
                                order_event.clear()
                                chase_entry = ACTIVE_SMART_CHASES.get(cid)
                                cand_snap = chase_entry.get('ws_order_snapshot') if chase_entry else None
                                if isinstance(cand_snap, dict) and str(cand_snap.get('id') or '') == str(order_id):
                                    ws_snap = cand_snap
                                    chase_entry['ws_order_snapshot'] = None

                            # Harvest non-blocking background fill check (0ms stall on BBO / Circuit Breaker!)
                            chk_in_loop = ws_snap
                            if order_chk_task is not None and order_chk_task.done():
                                try:
                                    rest_chk = order_chk_task.result()
                                    if chk_in_loop is None:
                                        chk_in_loop = rest_chk
                                except Exception as poll_chk_e:
                                    logger.debug(f"Order poll check notice: {poll_chk_e}")
                                finally:
                                    order_chk_task = None

                            if chk_in_loop:
                                chk_st = str(chk_in_loop.get('status', '')).lower()
                                if chk_st in ['closed', 'filled']:
                                    src_lbl = "WS UserOrderStream" if ws_snap is not None else "BBO shadow watch"
                                    logger.info(f"✅ [Dynamic BBO Peg] Order #{order_id} filled detected via {src_lbl}!")
                                    latest_order_chk = chk_in_loop
                                    break
                                elif chk_st in ['expired', 'canceled', 'cancelled', 'rejected']:
                                    curr_loop_filled = float(chk_in_loop.get('filled') or 0.0)
                                    chunk_filled = max(0.0, curr_loop_filled - order_processed_filled)
                                    if chunk_filled > 0:
                                        order_processed_filled = curr_loop_filled
                                        remaining_amount = _format_rem_amount(remaining_amount - chunk_filled)
                                        if cid in ACTIVE_SMART_CHASES:
                                            ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount
                                        try:
                                            from app.services.manual_trade_persistence import schedule_update_monitor
                                            schedule_update_monitor(cid, fields={'amount': float(remaining_amount)})
                                        except Exception:
                                            pass
                                        rem_val = _calc_order_notional_usd(exchange, symbol, remaining_amount, target_maker_price)
                                        if remaining_amount <= 0 or rem_val < min_notional:
                                            latest_order_chk = {
                                                'status': 'closed',
                                                'id': order_id,
                                                'filled': curr_loop_filled,
                                                'average': chk_in_loop.get('average') or target_maker_price,
                                            }
                                            break
                                    order_already_cancelled = True
                                    repeg_triggered = True
                                    break
                                else:
                                    curr_loop_filled = float(chk_in_loop.get('filled') or 0.0)
                                    if curr_loop_filled > order_processed_filled:
                                        chunk_filled = curr_loop_filled - order_processed_filled
                                        order_processed_filled = curr_loop_filled
                                        remaining_amount = _format_rem_amount(remaining_amount - chunk_filled)
                                        if cid in ACTIVE_SMART_CHASES:
                                            ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount
                                        try:
                                            from app.services.manual_trade_persistence import schedule_update_monitor
                                            schedule_update_monitor(cid, fields={'amount': float(remaining_amount)})
                                        except Exception:
                                            pass
                                        logger.info(
                                            f"⚡ [Dynamic BBO Peg] Resting Partial Fill detected on #{order_id}: "
                                            f"+{chunk_filled} (Remaining: {remaining_amount})"
                                        )
                                        rem_val = _calc_order_notional_usd(exchange, symbol, remaining_amount, target_maker_price)
                                        if remaining_amount <= 0 or rem_val < min_notional:
                                            logger.info(
                                                f"✅ [Dynamic BBO Peg] Remaining ${rem_val:.2f} < Min Notional ${min_notional:.2f} after partial fill."
                                            )
                                            try:
                                                await _sc_cancel(order_id)
                                            except Exception:
                                                pass
                                            latest_order_chk = {
                                                'status': 'closed',
                                                'id': order_id,
                                                'filled': curr_loop_filled,
                                                'average': chk_in_loop.get('average') or target_maker_price,
                                            }
                                            break

                            elapsed = asyncio.get_event_loop().time() - start_watch_time
                            if elapsed >= max_peg_watch_time:
                                logger.info(f"⏱️ [Dynamic BBO Peg] Order #{order_id} rested for {elapsed:.1f}s at Top-of-Book. Synchronizing...")
                                break

                            repeg_handled = False
                            try:
                                latest_ob = await _fetch_ob_fast_or_rest(ob_depth_limit)
                                if latest_ob and latest_ob.get('bids') and latest_ob.get('asks') and len(latest_ob['bids']) > 0 and len(latest_ob['asks']) > 0:
                                    l_best_bid = float(latest_ob['bids'][0][0])
                                    l_best_ask = float(latest_ob['asks'][0][0])
                                    l_tick = _get_market_tick(exchange, symbol, l_best_bid)

                                    # ── CIRCUIT BREAKER IN-LOOP CHECK (NEVER THROTTLED) ──
                                    if (exit_side == "sell" and l_best_bid < max_chase_price) or (exit_side == "buy" and l_best_ask > max_chase_price):
                                        logger.warning(
                                            f"🚨 [Dynamic BBO Peg] Circuit Breaker breached during orderbook watch! "
                                            f"Book: Bid={l_best_bid}, Ask={l_best_ask} vs Limit={max_chase_price}. Breaking to sweep immediately!"
                                        )
                                        break

                                    new_maker_price = _calculate_target_maker_price(
                                        exit_side=exit_side,
                                        ob=latest_ob,
                                        tick=l_tick,
                                        peg_strategy=peg_strategy,
                                        wall_multiplier=wall_multiplier,
                                        max_chase_price=max_chase_price,
                                        exchange=exchange,
                                        symbol=symbol
                                    )

                                    now_mono = time.monotonic()
                                    is_running_away = (
                                        (new_maker_price > target_maker_price)
                                        if exit_side == "buy"
                                        else (new_maker_price < target_maker_price)
                                    )
                                    drift_ticks = abs(new_maker_price - target_maker_price) / l_tick if l_tick > 0 else 1.0
                                    if is_running_away:
                                        if away_since_mono is None:
                                            away_since_mono = now_mono
                                        is_fast_drift = (drift_ticks >= 2.0)
                                        confirmed_away = is_fast_drift or ((now_mono - away_since_mono) >= micro_confirm_sec)
                                    else:
                                        away_since_mono = None
                                        confirmed_away = False

                                    if (is_running_away and confirmed_away) or (target_changed and new_maker_price != target_maker_price):
                                        # ── CIRCUIT BREAKER PRE-CHECK ON NEW TARGET PRICE (BEFORE ANY THROTTLE) ──
                                        if (exit_side == "sell" and new_maker_price < max_chase_price) or (exit_side == "buy" and new_maker_price > max_chase_price):
                                            logger.warning(
                                                f"🚨 [Dynamic BBO Peg] Circuit breaker breached on new target price {new_maker_price}! Sweeping market immediately!"
                                            )
                                            break

                                        # ── SAAS SMART PING-PONG & BURST GUARD (0ms ON DIRECTIONAL DUMPS) ──
                                        while repeg_timestamps and (now_mono - repeg_timestamps[0]) > 10.0:
                                            repeg_timestamps.popleft()
                                        recent_rp_cnt = len(repeg_timestamps)
                                        is_true_ping_pong = (prev_maker_price is not None and new_maker_price == prev_maker_price)
                                        if not target_changed and ((is_true_ping_pong and recent_rp_cnt >= 4) or recent_rp_cnt >= 16):
                                            min_gap = 0.25 if recent_rp_cnt >= 16 else 0.15
                                            if (now_mono - last_repeg_mono) < min_gap:
                                                # Non-blocking skip so next 25ms poll still evaluates Circuit Breaker & WS fills!
                                                continue

                                        last_repeg_mono = now_mono
                                        repeg_timestamps.append(last_repeg_mono)

                                        logger.info(
                                            f"⚡ [Dynamic BBO Peg] Market shifted away ({drift_ticks:.1f}t): {target_maker_price} ➜ {new_maker_price} "
                                            f"(Bid={l_best_bid}, Ask={l_best_ask}) after {elapsed:.2f}s resting. Fast re-pegging..."
                                        )

                                        if order_chk_task is not None and not order_chk_task.done():
                                            order_chk_task.cancel()
                                            order_chk_task = None

                                        try:
                                            from app.services.user_order_stream import mark_order_replaced
                                            mark_order_replaced(str(order_id))
                                        except Exception:
                                            pass

                                        t_repeg_start = time.perf_counter()
                                        edit_res = None
                                        edit_channel = "Native"
                                        repeg_ms = 0
                                        filled_during_repeg = False

                                        is_real_binance_futures_gtx = (
                                            is_futures
                                            and bool(ex_params.get('postOnly'))
                                            and isinstance(getattr(exchange, 'urls', None), dict)
                                            and str(getattr(exchange, 'id', '')).lower().startswith('binance')
                                        )

                                        if not is_real_binance_futures_gtx and (getattr(exchange, 'has', {}).get('editOrder') or getattr(exchange, 'has', {}).get('editOrderWs')):
                                            try:
                                                cand_res, edit_channel = await _sc_edit_limit(
                                                    order_id, remaining_amount, new_maker_price, ex_params
                                                )
                                                repeg_ms = int((time.perf_counter() - t_repeg_start) * 1000)
                                                if cand_res and cand_res.get('id'):
                                                    edit_res = cand_res
                                            except Exception as edit_err:
                                                err_str = str(edit_err).lower()
                                                repeg_ms = int((time.perf_counter() - t_repeg_start) * 1000)
                                                if any(kw in err_str for kw in ['filled', 'unknown order', '-2011', '-2013']):
                                                    logger.info(f"✅ [Dynamic BBO Peg] Order #{order_id} filled or closed during edit ({edit_err}). Verifying fill status...")
                                                    try:
                                                        chk_fill = await exchange.fetch_order(order_id, symbol)
                                                        if chk_fill.get('status', '').lower() in ['closed', 'filled']:
                                                            latest_order_chk = chk_fill
                                                            filled_during_repeg = True
                                                            break
                                                    except Exception:
                                                        pass
                                                # Spot Binance cancelReplace (-2021) where cancelResult=SUCCESS & new order rejected (-5022/post-only):
                                                # Skip redundant cancel_order RTT and immediately place 1 safe inline recovery order!
                                                spot_cancel_already_done = (
                                                    not is_futures
                                                    and (
                                                        '"cancelresult":"success"' in err_str.replace(' ', '')
                                                        or "'cancelresult':'success'" in err_str.replace(' ', '')
                                                    )
                                                )
                                                if spot_cancel_already_done:
                                                    order_already_cancelled = True
                                                    try:
                                                        rec_ob = await _fetch_ob_fast_or_rest(5)
                                                        if rec_ob and rec_ob.get('bids') and rec_ob.get('asks'):
                                                            rec_bid = float(rec_ob['bids'][0][0])
                                                            rec_ask = float(rec_ob['asks'][0][0])
                                                            if (exit_side == "sell" and rec_bid < max_chase_price) or (exit_side == "buy" and rec_ask > max_chase_price):
                                                                break
                                                            rec_px = _calculate_target_maker_price(
                                                                exit_side=exit_side,
                                                                ob=rec_ob,
                                                                tick=l_tick,
                                                                peg_strategy=peg_strategy,
                                                                wall_multiplier=wall_multiplier,
                                                                max_chase_price=max_chase_price,
                                                                exchange=exchange,
                                                                symbol=symbol,
                                                            )
                                                            if rec_px == new_maker_price:
                                                                safe_cand = (rec_ask + l_tick) if exit_side == "sell" else (rec_bid - l_tick)
                                                                if hasattr(exchange, 'price_to_precision') and getattr(exchange, 'markets', None) and symbol in exchange.markets:
                                                                    safe_cand = float(exchange.price_to_precision(symbol, safe_cand))
                                                                rec_px = safe_cand
                                                            if (exit_side == "sell" and rec_px >= max_chase_price) or (exit_side == "buy" and rec_px <= max_chase_price):
                                                                p_rec = await _sc_create_limit(remaining_amount, rec_px, ex_params)
                                                                if isinstance(p_rec, dict) and p_rec.get('id') and str(p_rec.get('status', '')).lower() not in ('expired', 'rejected', 'canceled', 'cancelled'):
                                                                    new_maker_price = rec_px
                                                                    edit_res = p_rec
                                                                    edit_channel = 'SPOT-RECOVER'
                                                                    repeg_ms = int((time.perf_counter() - t_repeg_start) * 1000)
                                                    except Exception as spot_rec_e:
                                                        logger.debug(f"[Dynamic BBO Peg] Spot inline cancelReplace recovery notice: {spot_rec_e}")
                                                if not edit_res:
                                                    logger.info(f"Native editOrder fallback notice ({edit_err}) [{repeg_ms}ms], proceeding with zero-delay cancel+create")

                                        # Concurrent 1-RTT cancel + GTX create ONLY for real Binance Futures Post-Only
                                        # (bypasses doomed PUT /order -5026). Standard editOrder fallbacks still use Priority 2 cancel
                                        # so cancel_res partial fills are deducted before placing the replacement order.
                                        p_postonly_rejected = False
                                        if not edit_res and not filled_during_repeg and is_real_binance_futures_gtx:
                                            t_par = time.perf_counter()
                                            c_res, p_res = await asyncio.gather(
                                                _sc_cancel(order_id),
                                                _sc_create_limit(remaining_amount, new_maker_price, ex_params),
                                                return_exceptions=True,
                                            )
                                            repeg_ms = int((time.perf_counter() - t_par) * 1000)
                                            if isinstance(p_res, Exception):
                                                p_err_l = str(p_res).lower()
                                                if '-5022' in p_err_l or 'post' in p_err_l or 'expired' in p_err_l:
                                                    p_postonly_rejected = True
                                            elif isinstance(p_res, dict) and str(p_res.get('status', '')).lower() in ('expired', 'rejected', 'canceled', 'cancelled'):
                                                p_postonly_rejected = True

                                            if isinstance(c_res, Exception) and any(kw in str(c_res).lower() for kw in ('filled', 'unknown order', '-2011', '-2013')):
                                                chk_closed = False
                                                try:
                                                    chk_fill = await exchange.fetch_order(order_id, symbol)
                                                    if chk_fill.get('status', '').lower() in ['closed', 'filled']:
                                                        latest_order_chk = chk_fill
                                                        chk_closed = True
                                                except Exception:
                                                    pass
                                                if chk_closed:
                                                    if isinstance(p_res, dict) and p_res.get('id'):
                                                        try:
                                                            await _sc_cancel(p_res['id'])
                                                        except Exception:
                                                            pass
                                                    break
                                                order_already_cancelled = True
                                                if isinstance(p_res, dict) and p_res.get('id') and not p_postonly_rejected:
                                                    edit_res = p_res
                                                    edit_channel = 'PARALLEL-1RTT'
                                            elif isinstance(p_res, dict) and p_res.get('id') and not p_postonly_rejected:
                                                if isinstance(c_res, dict):
                                                    c_info_d = c_res.get('info') if isinstance(c_res.get('info'), dict) else {}
                                                    c_raw_f = float(c_res.get('filled') or c_info_d.get('executedQty') or 0.0)
                                                    if c_raw_f > order_processed_filled:
                                                        p_res.setdefault('info', {})['cancelResponse'] = {
                                                            'executedQty': str(c_raw_f),
                                                        }
                                                edit_res = p_res
                                                edit_channel = 'PARALLEL-1RTT'
                                            elif isinstance(c_res, dict):
                                                order_already_cancelled = True
                                                # Deduct any partial fill on cancelled leg right away
                                                c_info_d = c_res.get('info') if isinstance(c_res.get('info'), dict) else {}
                                                c_raw_f = float(c_res.get('filled') or c_info_d.get('executedQty') or 0.0)
                                                c_chunk = max(0.0, c_raw_f - order_processed_filled)
                                                if c_chunk > 0:
                                                    order_processed_filled = c_raw_f
                                                    remaining_amount = _format_rem_amount(remaining_amount - c_chunk)
                                                    if cid in ACTIVE_SMART_CHASES:
                                                        ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount
                                                rem_val_chk = _calc_order_notional_usd(exchange, symbol, remaining_amount, new_maker_price)
                                                if remaining_amount <= 0 or rem_val_chk < min_notional:
                                                    latest_order_chk = {
                                                        'status': 'closed',
                                                        'id': order_id,
                                                        'filled': c_raw_f,
                                                        'average': c_res.get('average') or target_maker_price,
                                                    }
                                                    break
                                                # Instant inline -5022 recovery (0ms RAM BBO re-sample -> place immediately!)
                                                if p_postonly_rejected:
                                                    try:
                                                        rec_ob = await _fetch_ob_fast_or_rest(5)
                                                        if rec_ob and rec_ob.get('bids') and rec_ob.get('asks'):
                                                            rec_bid = float(rec_ob['bids'][0][0])
                                                            rec_ask = float(rec_ob['asks'][0][0])
                                                            if (exit_side == "sell" and rec_bid < max_chase_price) or (exit_side == "buy" and rec_ask > max_chase_price):
                                                                break  # Circuit breaker breached -> sweep market!
                                                            rec_px = _calculate_target_maker_price(
                                                                exit_side=exit_side,
                                                                ob=rec_ob,
                                                                tick=l_tick,
                                                                peg_strategy=peg_strategy,
                                                                wall_multiplier=wall_multiplier,
                                                                max_chase_price=max_chase_price,
                                                                exchange=exchange,
                                                                symbol=symbol,
                                                            )
                                                            # If local BBO snapshot hasn't caught up yet, step 1 tick safer
                                                            if rec_px == new_maker_price:
                                                                safe_cand = (rec_ask + l_tick) if exit_side == "sell" else (rec_bid - l_tick)
                                                                if hasattr(exchange, 'price_to_precision') and getattr(exchange, 'markets', None) and symbol in exchange.markets:
                                                                    safe_cand = float(exchange.price_to_precision(symbol, safe_cand))
                                                                rec_px = safe_cand
                                                            if (exit_side == "sell" and rec_px >= max_chase_price) or (exit_side == "buy" and rec_px <= max_chase_price):
                                                                p_rec = await _sc_create_limit(remaining_amount, rec_px, ex_params)
                                                                if isinstance(p_rec, dict) and p_rec.get('id') and str(p_rec.get('status', '')).lower() not in ('expired', 'rejected', 'canceled', 'cancelled'):
                                                                    new_maker_price = rec_px
                                                                    edit_res = p_rec
                                                                    edit_channel = 'PARALLEL-RECOVER'
                                                                    repeg_ms = int((time.perf_counter() - t_par) * 1000)
                                                    except Exception as rec_e:
                                                        logger.debug(f"[Dynamic BBO Peg] Inline -5022 recovery notice: {rec_e}")

                                        if filled_during_repeg:
                                            break

                                        if edit_res and edit_res.get('id'):
                                            old_oid = order_id
                                            order_id = str(edit_res.get('id'))
                                            order_already_cancelled = False
                                            order_event.clear()
                                            prev_maker_price = target_maker_price
                                            target_maker_price = new_maker_price
                                            away_since_mono = None
                                            attempts += 1

                                            edit_info = edit_res.get('info') if isinstance(edit_res, dict) and isinstance(edit_res.get('info'), dict) else {}
                                            cancel_info = edit_info.get('cancelResponse') if isinstance(edit_info.get('cancelResponse'), dict) else {}
                                            c_raw_filled = 0.0
                                            if cancel_info:
                                                c_raw_filled = float(cancel_info.get('executedQty') or 0.0)
                                                chunk = max(0.0, c_raw_filled - order_processed_filled)
                                                if chunk > 0:
                                                    remaining_amount = _format_rem_amount(remaining_amount - chunk)
                                                    if cid in ACTIVE_SMART_CHASES:
                                                        ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount
                                                    logger.info(
                                                        f"🔄 [Dynamic BBO Peg] Captured partial fill during atomic cancelReplace: "
                                                        f"{chunk} (Remaining: {remaining_amount})"
                                                    )
                                            elif str(old_oid) == str(order_id):
                                                edit_filled = float(edit_res.get('filled') or 0.0)
                                                if edit_filled > order_processed_filled:
                                                    chunk = edit_filled - order_processed_filled
                                                    remaining_amount = _format_rem_amount(remaining_amount - chunk)
                                                    if cid in ACTIVE_SMART_CHASES:
                                                        ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount
                                                    c_raw_filled = edit_filled

                                            if str(old_oid) != str(order_id):
                                                order_processed_filled = 0.0
                                                if str(edit_res.get('status', '')).lower() not in ('closed', 'filled'):
                                                    new_filled = float(edit_res.get('filled') or 0.0)
                                                    if new_filled > 0:
                                                        remaining_amount = _format_rem_amount(remaining_amount - new_filled)
                                                        order_processed_filled = new_filled
                                                        if cid in ACTIVE_SMART_CHASES:
                                                            ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount
                                            else:
                                                order_processed_filled = max(order_processed_filled, c_raw_filled)

                                            if cid in ACTIVE_SMART_CHASES:
                                                ACTIVE_SMART_CHASES[cid]['current_order_id'] = order_id
                                                ACTIVE_SMART_CHASES[cid]['ws_order_snapshot'] = None
                                                ACTIVE_SMART_CHASES[cid]['current_maker_price'] = target_maker_price
                                                ACTIVE_SMART_CHASES[cid]['current_attempt'] = attempts
                                                ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount
                                            try:
                                                from app.services.manual_trade_persistence import schedule_update_monitor
                                                schedule_update_monitor(
                                                    cid,
                                                    fields={'amount': float(remaining_amount)},
                                                    config_patch={'current_order_id': str(order_id)},
                                                )
                                            except Exception:
                                                pass

                                            logger.info(
                                                f"⚡ [Dynamic BBO Peg] {edit_channel} atomic re-peg SUCCESS in {repeg_ms}ms! ⚡ "
                                                f"Order #{old_oid} ➜ #{order_id} at {target_maker_price} (Attempt {attempts}/{attempt_max_str})"
                                            )

                                            if str(edit_res.get('status', '')).lower() in ('closed', 'filled'):
                                                logger.info(f"🎯 [Dynamic BBO Peg] New order #{order_id} filled immediately upon replacement!")
                                                latest_order_chk = edit_res
                                                break

                                            rem_val = _calc_order_notional_usd(exchange, symbol, remaining_amount, target_maker_price)
                                            if remaining_amount <= 0 or rem_val < min_notional:
                                                logger.info(
                                                    f"✅ [Dynamic BBO Peg] Position closed or remaining ${rem_val:.2f} < Min Notional ${min_notional:.2f} after cancelReplace."
                                                )
                                                if str(edit_res.get('status', '')).lower() not in ('closed', 'filled', 'canceled', 'cancelled', 'expired', 'rejected'):
                                                    try:
                                                        await _sc_cancel(order_id)
                                                    except Exception:
                                                        pass
                                                latest_order_chk = {
                                                    'status': 'closed',
                                                    'id': order_id,
                                                    'filled': c_raw_filled,
                                                    'average': target_maker_price,
                                                }
                                                break

                                            start_watch_time = asyncio.get_event_loop().time()
                                            poll_count = 0
                                            repeg_handled = True

                                            if max_attempts > 0 and attempts >= max_attempts:
                                                logger.info(f"⚠️ [Dynamic BBO Peg] Max attempts ({max_attempts}) reached after re-peg.")
                                                break

                                            continue

                                        # Fallback: Break to clean zero-delay cancel + create
                                        repeg_triggered = True
                                        cached_initial_ob = None if p_postonly_rejected else latest_ob
                                        break
                            except Exception as ob_poll_e:
                                logger.debug(f"BBO poll non-fatal error: {ob_poll_e}")

                            # Spawn non-blocking background order check every ~0.50s (fallback when WS stream unavailable)
                            if not repeg_handled and poll_count % chk_poll_every == 0 and (order_chk_task is None or order_chk_task.done()):
                                order_chk_task = asyncio.create_task(exchange.fetch_order(order_id, symbol))
                    finally:
                        if order_chk_task is not None and not order_chk_task.done():
                            order_chk_task.cancel()
                else:
                    # Interval Timer Mode: Wait for full chase_delay_sec
                    try:
                        await asyncio.wait_for(cancel_event.wait(), timeout=chase_delay_sec)
                        user_cancelled = True
                    except asyncio.TimeoutError:
                        pass

            # Handle user cancellation
            if user_cancelled:
                logger.info(f"🛑 [Manual Smart Chase] User cancelled Smart Chase during attempt {attempts}!")
                try:
                    await _sc_cancel(order_id)
                    logger.info(f"🛑 Cancelled active maker limit order #{order_id} on exchange.")
                except Exception as ce:
                    logger.debug(f"Cancel order on stop: {ce}")
                final_res = {'status': 'cancelled', 'id': 'user_stopped'}
                msg = (
                    f"🛑 *Smart Chase Stopped Manually!*\n"
                    f"Exchange: {exchange_name}\n"
                    f"Pair: `{symbol}`\n"
                    f"Action: Stopped by user. Limit order #{order_id} cancelled."
                )
                await _send_notify(msg)
                break

            # Check if order was filled or needs fallback cancellation
            try:
                chk = None
                if latest_order_chk and latest_order_chk.get('status', '').lower() in ['closed', 'filled']:
                    chk = latest_order_chk
                elif not repeg_triggered:
                    try:
                        chk = await exchange.fetch_order(order_id, symbol)
                    except Exception as f_err:
                        logger.debug(f"Fetch order check notice: {f_err}")

                status = chk.get('status', '').lower() if chk else ''

                if status in ['closed', 'filled']:
                    logger.info("✅ [Manual Smart Chase] Maker Limit Order filled successfully!")
                    final_res = chk

                    notify_amt = float(remaining_amount) if remaining_amount > 0 else float(chk.get('filled') or sell_amount_raw)
                    loss_pct = 0.0
                    pnl_val = 0.0
                    if entry_price > 0 and target_maker_price > 0:
                        if exit_side.lower() == 'sell':
                            loss_pct = (target_maker_price - entry_price) / entry_price * 100.0
                            pnl_val = (target_maker_price - entry_price) * notify_amt
                        else:
                            loss_pct = (entry_price - target_maker_price) / entry_price * 100.0
                            pnl_val = (entry_price - target_maker_price) * notify_amt

                    loss_str = f"{loss_pct:.2f}%" if loss_pct < 0 else f"+{loss_pct:.2f}%"
                    pnl_str = f"-${abs(pnl_val):,.2f} USDT" if pnl_val < 0 else f"+${pnl_val:,.2f} USDT"
                    close_action = "SELL (Close) 🔴" if exit_side.lower() == 'sell' else "BUY (Close) 🔴"
                    chase_strat = "Dynamic BBO Peg" if chase_mode == 'dynamic_bbo' else "Interval Chase"

                    msg = (
                        f"🛑 *TRADE COMPLETED: STOP-LOSS EXECUTED*\n"
                        f"━━━━━━━━━━━━━━━━━━━━\n"
                        f"• Pair: `{symbol}`\n"
                        f"• Exit Side: *{close_action}*\n"
                        f"• Amount: `{notify_amt}`\n"
                        f"• Entry Price: `${entry_price:,.4f}`\n"
                        f"• Exit Price: `${target_maker_price:,.4f}`\n"
                        f"• Drawdown: `{loss_str}` ({pnl_str})\n"
                        f"• SL Method: `Smart Chase ({chase_strat} - Zero Slippage)`\n"
                        f"• Re-peg Attempts: `{attempts}`\n"
                        f"• Time: `{datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S UTC')}`\n\n"
                        f"⚠️ Capital Protected: Position closed according to risk plan."
                    )
                    await _send_notify(msg)
                    break
                else:
                    # ── PRIORITY 2: ZERO-DELAY CANCEL + RE-PEG FALLBACK ──
                    cancel_res = None
                    was_already_filled = False
                    if not order_already_cancelled:
                        try:
                            t_c0 = time.perf_counter()
                            cancel_res = await _sc_cancel(order_id)
                            c_ms = int((time.perf_counter() - t_c0) * 1000)
                            logger.info(f"⚡ [Dynamic BBO Peg] Cancelled resting limit order #{order_id} in {c_ms}ms")
                        except Exception as cancel_e:
                            c_err = str(cancel_e).lower()
                            if any(kw in c_err for kw in ['filled', 'unknown order', '-2011', '-2013']):
                                was_already_filled = True
                                logger.info(f"✅ [Dynamic BBO Peg] Order #{order_id} was already filled before cancel: {cancel_e}")
                            else:
                                logger.debug(f"Cancel chase order error: {cancel_e}")

                    # If order was filled right before or during cancel:
                    if was_already_filled or (cancel_res and str(cancel_res.get('status', '')).lower() in ['closed', 'filled']):
                        try:
                            chk = await exchange.fetch_order(order_id, symbol)
                            if chk.get('status', '').lower() in ['closed', 'filled']:
                                final_res = chk
                                notify_amt = float(remaining_amount) if remaining_amount > 0 else float(chk.get('filled') or sell_amount_raw)
                                loss_pct = 0.0
                                pnl_val = 0.0
                                if entry_price > 0 and target_maker_price > 0:
                                    if exit_side.lower() == 'sell':
                                        loss_pct = (target_maker_price - entry_price) / entry_price * 100.0
                                        pnl_val = (target_maker_price - entry_price) * notify_amt
                                    else:
                                        loss_pct = (entry_price - target_maker_price) / entry_price * 100.0
                                        pnl_val = (entry_price - target_maker_price) * notify_amt
                                loss_str = f"{loss_pct:.2f}%" if loss_pct < 0 else f"+{loss_pct:.2f}%"
                                pnl_str = f"-${abs(pnl_val):,.2f} USDT" if pnl_val < 0 else f"+${pnl_val:,.2f} USDT"
                                close_action = "SELL (Close) 🔴" if exit_side.lower() == 'sell' else "BUY (Close) 🔴"
                                chase_strat = "Dynamic BBO Peg" if chase_mode == 'dynamic_bbo' else "Interval Chase"
                                msg = (
                                    f"🛑 *TRADE COMPLETED: STOP-LOSS EXECUTED*\n"
                                    f"━━━━━━━━━━━━━━━━━━━━\n"
                                    f"• Pair: `{symbol}`\n"
                                    f"• Exit Side: *{close_action}*\n"
                                    f"• Amount: `{notify_amt}`\n"
                                    f"• Entry Price: `${entry_price:,.4f}`\n"
                                    f"• Exit Price: `${target_maker_price:,.4f}`\n"
                                    f"• Drawdown: `{loss_str}` ({pnl_str})\n"
                                    f"• SL Method: `Smart Chase ({chase_strat} - Zero Slippage)`\n"
                                    f"• Re-peg Attempts: `{attempts}`\n"
                                    f"• Time: `{datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S UTC')}`\n\n"
                                    f"⚠️ Capital Protected: Position closed according to risk plan."
                                )
                                await _send_notify(msg)
                                break
                            elif float(chk.get('filled') or 0.0) > order_processed_filled:
                                cancel_res = cancel_res or chk
                        except Exception:
                            pass

                    # Check partial fill directly from atomic cancel response (0ms delay!)
                    try:
                        raw_filled = 0.0
                        if isinstance(cancel_res, dict):
                            c_info = cancel_res.get('info') if isinstance(cancel_res.get('info'), dict) else {}
                            raw_filled = float(cancel_res.get('filled') or c_info.get('executedQty') or 0.0)
                        filled = max(0.0, raw_filled - order_processed_filled)
                        if filled > 0:
                            order_processed_filled = raw_filled
                            logger.info(f"🔄 Partial fill detected on cancel: {filled}")
                            remaining_amount = _format_rem_amount(remaining_amount - filled)
                            if cid in ACTIVE_SMART_CHASES:
                                ACTIVE_SMART_CHASES[cid]['amount'] = remaining_amount
                            try:
                                from app.services.manual_trade_persistence import schedule_update_monitor
                                schedule_update_monitor(
                                    cid,
                                    fields={'amount': float(remaining_amount)},
                                    config_patch={'current_order_id': None},
                                )
                            except Exception:
                                pass
                            rem_val = _calc_order_notional_usd(exchange, symbol, remaining_amount, target_maker_price)
                            if remaining_amount <= 0 or rem_val < min_notional:
                                logger.info(
                                    f"✅ [Manual Smart Chase] Fully closed or remaining value ${rem_val:.2f} < Min Notional ${min_notional:.2f}. Dust prevented."
                                )
                                final_res = cancel_res or {'status': 'closed', 'id': order_id, 'filled': raw_filled}
                                break
                    except Exception as chk_e:
                        logger.debug(f"Partial check failed: {chk_e}")

            except Exception as chk_err:
                logger.error(f"Error checking order status: {chk_err}")
                await asyncio.sleep(0.25)
            finally:
                if cid in ACTIVE_SMART_CHASES:
                    ACTIVE_SMART_CHASES[cid]['current_order_id'] = None

    # Check if cancelled by user
    if final_res and final_res.get('status') == 'cancelled':
        logger.info(f"🛑 [Manual Smart Chase] Cancelled by user. Skipping final fallback market sweep.")
        await _await_startup_cleanup()
        try:
            from app.services.manual_trade_persistence import schedule_mark_terminal
            schedule_mark_terminal(cid, status='cancelled', reason='smart_chase_user_cancelled')
        except Exception:
            pass
        ACTIVE_SMART_CHASES.pop(cid, None)
        return final_res

    # 5. Fallback if max attempts reached without full fill
    if final_res is None and remaining_amount > 0:
        logger.warning(
            f"⚠️ [Manual Smart Chase] Max attempts ({max_attempts}) reached without full fill. Forcing Market Sweep!"
        )
        params = {}
        if is_futures:
            if is_hedge_mode:
                params['positionSide'] = 'LONG' if exit_side == 'sell' else 'SHORT'
            else:
                params['reduceOnly'] = True

        sweep_amt = remaining_amount
        mkt_price = original_sl
        if not is_futures:
            try:
                bal = await exchange.fetch_balance()
                parts = symbol.split('/')
                base_asset = parts[0]
                quote_asset = parts[1].split(':')[0]
                try:
                    t = await exchange.fetch_ticker(symbol)
                    mkt_price = float(t.get('ask') or t.get('last') or original_sl)
                except Exception:
                    mkt_price = original_sl

                if exit_side == 'sell':
                    free_b = float(bal.get(base_asset, {}).get('free', 0.0))
                    sweep_amt = float(exchange.amount_to_precision(symbol, free_b))
                else:
                    free_q = float(bal.get(quote_asset, {}).get('free', 0.0))
                    usable_q = free_q * 0.985
                    sweep_amt = float(exchange.amount_to_precision(symbol, usable_q / mkt_price))
            except Exception as b_err:
                logger.debug(f"Sweep balance check non-fatal error: {b_err}")

        sweep_notional = sweep_amt * mkt_price
        if sweep_amt > 0 and sweep_notional >= min_notional:
            try:
                final_res = await _sc_create_market(sweep_amt, params)
                msg = (
                    f"⚠️ *Smart Chase Reached Max Attempts!*\n"
                    f"Exchange: {exchange_name}\n"
                    f"Pair: `{symbol}`\n"
                    f"Action: Final Market Sweep ({exit_side.upper()})\n"
                    f"Amount: `{sweep_amt}`\n"
                    f"Attempts: {attempts}/{max_attempts}"
                )
                await _send_notify(msg)
            except Exception as sweep_err:
                logger.error(f"❌ Final fallback market sweep failed: {sweep_err}")
        elif sweep_amt > 0:
            logger.info(
                f"ℹ️ [Manual Smart Chase] Final fallback sweep value ${sweep_notional:.2f} < Min Notional ${min_notional:.2f}. "
                f"Dust prevented, skipping market sweep."
            )
            final_res = {'status': 'closed', 'id': 'dust_sweep_skipped', 'filled': remaining_amount}

    await _await_startup_cleanup()
    try:
        from app.services.manual_trade_persistence import schedule_mark_terminal
        schedule_mark_terminal(cid, status='completed', reason='smart_chase_finished')
    except Exception:
        pass
    ACTIVE_SMART_CHASES.pop(cid, None)
    return final_res

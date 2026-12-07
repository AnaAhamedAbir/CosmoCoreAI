from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect, Query
from sqlalchemy.orm import Session
from typing import Any, Dict, List, Optional, Tuple
import asyncio
import json
import logging
import time
from datetime import datetime, timedelta, timezone

from app.api import deps
from app import crud, models
from app.core.quotas import get_user_quota_summary
from app.core.redis import redis_manager
from app.core.ws_auth import authenticate_websocket
from app.db.session import SessionLocal
from app.models.arbitrage import ArbitrageBot
from app.models.backtest import Backtest
from app.models.bot import Bot
from app.models.grid import GridBot
from app.models.lead_lag import LeadLagBot, LeadLagTradeLog
from app.models.manual_trade_monitor import ManualTradeMonitor
from app.models.portfolio import PortfolioSnapshot
from app.models.trade import Trade
from app.schemas.dashboard import (
    ActiveMonitorSummary,
    AllocationPoint,
    BacktestSummary,
    BotSummary,
    DashboardSummary,
    PortfolioValuePoint,
    QuotaSummary,
    RecentTradeSummary,
)
from app.services.coin_logo_service import coin_logo_service
from app.services.derivatives_service import derivatives_service
from app.services.fng_service import FearAndGreedService
from app.services.websocket_manager import manager

logger = logging.getLogger(__name__)
router = APIRouter()

# Short in-memory caches for market-pulse sub-feeds
_fng_cache: Dict[str, Any] = {"ts": 0.0, "data": None}
_pulse_cache: Dict[str, Any] = {"ts": 0.0, "data": None}
_FNG_TTL_SEC = 600.0
_PULSE_TTL_SEC = 20.0
_SNAPSHOT_MIN_INTERVAL_SEC = 900.0  # 15 min between persisted equity snapshots
_STABLE_COINS = {"USDT", "USDC", "DAI", "BUSD", "FDUSD", "TUSD"}
_LEGACY_DEFAULT_BALANCE = 25000.0


def _to_naive_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is not None:
        return dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def _is_legacy_placeholder_snapshot(
    snap: PortfolioSnapshot,
    current_equity: float = 0.0,
) -> bool:
    """Detect legacy auto-seeded fake $25,000 snapshots (zero invested, zero PnL)."""
    eq = float(snap.total_equity or 0.0)
    if abs(eq - _LEGACY_DEFAULT_BALANCE) >= 0.01:
        return False
    invested = float(snap.invested_amount or 0.0)
    pnl = float(snap.total_pnl or 0.0)
    # If live equity is materially different from 25k and snapshot looks auto-seeded, exclude it
    if invested == 0.0 and pnl == 0.0 and (current_equity <= 0 or abs(current_equity - _LEGACY_DEFAULT_BALANCE) > 500.0):
        return True
    return False


def _extract_live_portfolio_metrics(
    live_portfolio: Optional[Dict[str, Any]],
) -> Tuple[float, float, float, float, List[AllocationPoint], bool]:
    """
    Extract (exchange_equity, cash_value, live_24h_asset_delta, live_24h_prev_value,
    portfolio_allocation, has_live_assets) from a portfolio payload.
    """
    exchange_equity = 0.0
    cash_value = 0.0
    live_24h_asset_delta = 0.0
    live_24h_prev_value = 0.0
    portfolio_allocation: List[AllocationPoint] = []

    if not live_portfolio or not isinstance(live_portfolio.get("assets"), list):
        return 0.0, 0.0, 0.0, 0.0, [], False

    assets = live_portfolio["assets"]
    exchange_equity = round(float(live_portfolio.get("total_portfolio_value") or 0.0), 2)

    for a in assets:
        val = float(a.get("value") or 0.0)
        amt = float(a.get("amount") or 0.0)
        price = float(a.get("price") or 0.0)
        price24h = float(a.get("price24h") or price)
        sym = str(a.get("symbol") or "UNKNOWN").upper()

        if sym in _STABLE_COINS:
            cash_value += val
        prev_val = amt * (price24h if price24h > 0 else price)
        live_24h_prev_value += prev_val
        live_24h_asset_delta += (val - prev_val)

        if val >= 0.50:
            chg_pct = ((price - price24h) / price24h * 100.0) if price24h > 0 else 0.0
            portfolio_allocation.append(
                AllocationPoint(
                    name=sym,
                    value=round(val, 2),
                    amount=round(amt, 6),
                    change_24h=round(chg_pct, 2),
                    exchange=str(a.get("exchange") or ""),
                )
            )

    has_live_assets = bool(exchange_equity > 0 or len(assets) > 0)
    return (
        exchange_equity,
        cash_value,
        live_24h_asset_delta,
        live_24h_prev_value,
        portfolio_allocation,
        has_live_assets,
    )


def _resolve_equity_and_source(
    *,
    connected_exchanges_count: int,
    live_portfolio: Optional[Dict[str, Any]],
    is_fresh_live: bool,
    has_live_assets: bool,
    exchange_equity: float,
    latest_snapshot_equity: float,
    synced_user_balance: float,
    paper_equity: float,
    total_active_invested: float,
    total_active_pnl: float,
) -> Tuple[str, float]:
    """
    Unified equity source resolution shared by REST /summary and WS /ws.
    Never drops a connected user's equity to $0 on transient Redis TTL expiry.
    """
    if has_live_assets:
        source = "live_exchange" if is_fresh_live else "synced_balance"
        return source, round(exchange_equity, 2)

    if connected_exchanges_count > 0:
        # Verified live empty wallet (all connected exchanges succeeded with $0)
        if (
            live_portfolio is not None
            and is_fresh_live
            and live_portfolio.get("status") == "success"
            and int(live_portfolio.get("successful_exchanges") or 0) >= int(live_portfolio.get("expected_exchanges") or 1)
        ):
            return "live_exchange", 0.0

        # Durable DB fallbacks when live fetch timed out or cache expired
        if latest_snapshot_equity > 0 and abs(latest_snapshot_equity - _LEGACY_DEFAULT_BALANCE) >= 0.01:
            return "synced_balance", round(latest_snapshot_equity, 2)
        if synced_user_balance > 0 and abs(synced_user_balance - _LEGACY_DEFAULT_BALANCE) >= 0.01:
            return "synced_balance", round(synced_user_balance, 2)

    if paper_equity > 0 or total_active_invested > 0:
        val = paper_equity if paper_equity > 0 else max(0.0, total_active_invested + total_active_pnl)
        return "paper_wallet", round(val, 2)

    return "none", 0.0


def _compute_24h_pnl(
    *,
    equity_source: str,
    total_equity: float,
    live_24h_asset_delta: float,
    live_24h_prev_value: float,
    live_realized_24h: float,
    paper_realized_24h: float,
    comparison_snap_equity: float,
    total_active_pnl: float,
    live_active_pnl: float,
    total_active_invested: float,
    live_active_invested: float,
) -> Tuple[float, float]:
    """
    Unified 24h PnL & % change formula shared by REST /summary and WS /ws.
    Strictly separates live exchange metrics from paper simulation bots.
    """
    if equity_source in ("live_exchange", "synced_balance"):
        # Prefer genuine 24h-ago PortfolioSnapshot comparison when available (captures both holdings + realized trades without double-counting)
        if comparison_snap_equity > 0 and total_equity > 0:
            delta = total_equity - comparison_snap_equity
            pct = (delta / comparison_snap_equity) * 100.0
            return round(delta, 2), round(pct, 2)
        # Otherwise use live asset 24h mark-to-market + LIVE-only realized bot trades
        if live_24h_prev_value > 0:
            delta = live_24h_asset_delta + live_realized_24h
            pct = (delta / live_24h_prev_value) * 100.0
            return round(delta, 2), round(pct, 2)
        if live_realized_24h != 0.0:
            pct = (live_realized_24h / total_equity) * 100.0 if total_equity > 0 else 0.0
            return round(live_realized_24h, 2), round(pct, 2)
        pct = (live_active_pnl / live_active_invested) * 100.0 if live_active_invested > 0 else 0.0
        return round(live_active_pnl, 2), round(pct, 2)

    # Paper wallet / no exchange
    if comparison_snap_equity > 0 and total_equity > 0:
        delta = total_equity - comparison_snap_equity
        pct = (delta / comparison_snap_equity) * 100.0
        return round(delta, 2), round(pct, 2)
    if paper_realized_24h != 0.0:
        pct = (paper_realized_24h / total_equity) * 100.0 if total_equity > 0 else 0.0
        return round(paper_realized_24h, 2), round(pct, 2)
    pct = (total_active_pnl / total_active_invested) * 100.0 if total_active_invested > 0 else 0.0
    return round(total_active_pnl, 2), round(pct, 2)


async def _get_live_exchange_portfolio(
    user_id: int,
    key_specs: List[Tuple[int, str, str, str, Optional[str]]],
    sync_live: bool = False,
) -> Tuple[Optional[Dict[str, Any]], bool]:
    """
    Fetch user's live exchange balances without fabricating data.
    Uses shared single-flight shielded task from portfolio.py so caller timeouts
    never cancel an in-flight CCXT balance fetch, and falls back to durable
    24h `last_known` Redis cache instead of returning empty.
    Returns (portfolio_payload_or_None, is_fresh).
    """
    if not key_specs:
        return None, False

    from app.api.v1.endpoints.portfolio import (
        get_or_compute_portfolio_balances,
        read_cached_portfolio,
    )

    if not sync_live:
        cached, is_fresh = await read_cached_portfolio(user_id, allow_last_known=False)
        if cached is not None and is_fresh:
            return cached, True

    # Trigger shared shielded portfolio balance computation (generous timeout for cold start)
    try:
        timeout_sec = 12.0 if sync_live else 8.0
        payload = await asyncio.wait_for(
            get_or_compute_portfolio_balances(user_id, key_specs, force_refresh=sync_live),
            timeout=timeout_sec,
        )
        if isinstance(payload, dict) and isinstance(payload.get("assets"), list):
            if payload.get("is_stale"):
                return payload, False
            if payload.get("status") != "degraded":
                return payload, True
    except asyncio.TimeoutError:
        logger.debug(f"[Dashboard] Live exchange balance fetch timed out (still running in background) for user={user_id}")
    except Exception as exc:
        logger.debug(f"[Dashboard] Live exchange balance fetch failed for user={user_id}: {exc}")

    # Fallback to durable 24h last_known cache (NOT the expired fresh key!)
    stale_payload, is_fresh = await read_cached_portfolio(user_id, allow_last_known=True)
    if stale_payload is not None:
        return stale_payload, is_fresh

    return None, False


def _collect_unified_bots(
    db: Session, user_id: int
) -> Tuple[List[BotSummary], int, float, float, float, float, float]:
    """
    Aggregate bots across ALL 4 trading engines:
      1. Bot (Standard + WallHunter L2)
      2. GridBot
      3. LeadLagBot
      4. ArbitrageBot
    Returns (
        bot_summaries, active_count, total_active_pnl, total_active_invested,
        paper_wallet_equity, live_active_pnl, live_active_invested
    ).
    """
    unified: List[BotSummary] = []
    active_count = 0
    total_active_pnl = 0.0
    total_active_invested = 0.0
    live_active_pnl = 0.0
    live_active_invested = 0.0
    paper_equity = 0.0

    # 1. Standard & WallHunter Bots
    std_bots = (
        db.query(Bot)
        .filter(Bot.owner_id == user_id)
        .order_by(Bot.status.asc(), Bot.id.desc())
        .all()
    )
    for b in std_bots:
        is_active = str(b.status or "").lower() == "active"
        is_paper = bool(getattr(b, "is_paper_trading", True))
        pnl = float(b.pnl or 0.0)
        trade_val = float(b.trade_value or 0.0)
        pnl_pct = float(b.pnl_percent or 0.0)
        if pnl_pct == 0.0 and trade_val > 0 and pnl != 0.0:
            pnl_pct = round((pnl / trade_val) * 100.0, 2)

        if is_active:
            active_count += 1
            total_active_pnl += pnl
            total_active_invested += trade_val
            if not is_paper:
                live_active_pnl += pnl
                live_active_invested += trade_val
        if is_paper and (is_active or pnl != 0.0):
            paper_equity += max(0.0, trade_val + pnl)

        engine = "wall_hunter" if str(b.strategy or "").lower() == "wall_hunter" else "standard"
        unified.append(
            BotSummary(
                id=b.id,
                name=b.name or f"Bot #{b.id}",
                market=b.market or "BTC/USDT",
                strategy="WallHunter L2" if engine == "wall_hunter" else (b.strategy or "Custom"),
                pnl=round(pnl, 2),
                pnl_percent=round(pnl_pct, 2),
                status="active" if is_active else (b.status or "inactive"),
                engine=engine,
                exchange=(b.exchange or "binance").lower(),
                is_paper_trading=is_paper,
                trade_value=round(trade_val, 2),
                win_rate=round(float(b.win_rate or 0.0), 1),
            )
        )

    # 2. Grid Bots
    grid_bots = (
        db.query(GridBot)
        .filter(GridBot.user_id == user_id)
        .order_by(GridBot.is_active.desc(), GridBot.id.desc())
        .all()
    )
    for gb in grid_bots:
        is_active = bool(gb.is_active)
        is_paper = bool(gb.is_paper_trading)
        pnl = float(gb.total_profit or 0.0) + float(gb.unrealized_profit or 0.0)
        invested = float(gb.amount_per_grid or 0.0) * max(1, int(gb.grid_count or 1))
        pnl_pct = round((pnl / invested) * 100.0, 2) if invested > 0 else 0.0

        if is_active:
            active_count += 1
            total_active_pnl += pnl
            total_active_invested += invested
            if not is_paper:
                live_active_pnl += pnl
                live_active_invested += invested
        if is_paper and (is_active or float(gb.paper_balance_current or 0.0) > 0):
            paper_equity += max(0.0, float(gb.paper_balance_current or invested) + pnl)

        unified.append(
            BotSummary(
                id=gb.id,
                name=f"Grid {gb.pair}",
                market=gb.pair or "BTC/USDT",
                strategy=f"{gb.grid_count}L Grid",
                pnl=round(pnl, 2),
                pnl_percent=pnl_pct,
                status="active" if is_active else "inactive",
                engine="grid",
                exchange=(gb.exchange or "binance").lower(),
                is_paper_trading=is_paper,
                trade_value=round(invested, 2),
                win_rate=0.0,
            )
        )

    # 3. Lead-Lag Bots
    ll_bots = (
        db.query(LeadLagBot)
        .filter(LeadLagBot.user_id == user_id)
        .order_by(LeadLagBot.is_active.desc(), LeadLagBot.id.desc())
        .all()
    )
    for lb in ll_bots:
        is_active = bool(lb.is_active)
        is_paper = bool(lb.is_paper_trading)
        pnl = float(lb.total_profit or 0.0)
        trade_size = float(lb.trade_size or 0.0)
        pnl_pct = round((pnl / trade_size) * 100.0, 2) if trade_size > 0 else 0.0

        if is_active:
            active_count += 1
            total_active_pnl += pnl
            total_active_invested += trade_size
            if not is_paper:
                live_active_pnl += pnl
                live_active_invested += trade_size
        if is_paper and is_active:
            paper_equity += max(0.0, float(lb.paper_balance or trade_size))

        leader_sym = (lb.leader_pair or "BTC/USDT").split("/")[0]
        target_sym = (lb.target_pair or "SOL/USDT").split("/")[0]
        unified.append(
            BotSummary(
                id=lb.id,
                name=lb.name or f"LeadLag {leader_sym}→{target_sym}",
                market=lb.target_pair or "SOL/USDT",
                strategy=f"Lead {leader_sym} ({lb.timeframe or '15m'})",
                pnl=round(pnl, 2),
                pnl_percent=pnl_pct,
                status="active" if is_active else "inactive",
                engine="lead_lag",
                exchange=(lb.exchange or "binance").lower(),
                is_paper_trading=is_paper,
                trade_value=round(trade_size, 2),
                win_rate=0.0,
            )
        )

    # 4. Arbitrage Bots
    arb_bots = (
        db.query(ArbitrageBot)
        .filter(ArbitrageBot.user_id == user_id)
        .order_by(ArbitrageBot.is_active.desc(), ArbitrageBot.id.desc())
        .all()
    )
    for ab in arb_bots:
        is_active = bool(ab.is_active)
        is_paper = bool(ab.is_paper_trading)
        trade_amt = float(ab.trade_amount or 0.0)
        if is_active:
            active_count += 1
            total_active_invested += trade_amt
            if not is_paper:
                live_active_invested += trade_amt

        unified.append(
            BotSummary(
                id=ab.id,
                name=f"Arb {ab.pair}",
                market=ab.pair or "BTC/USDT",
                strategy=f"{ab.exchange_a}↔{ab.exchange_b}",
                pnl=0.0,
                pnl_percent=0.0,
                status="active" if is_active else "inactive",
                engine="arbitrage",
                exchange=(ab.exchange_a or "binance").lower(),
                is_paper_trading=is_paper,
                trade_value=round(trade_amt, 2),
                win_rate=0.0,
            )
        )

    # Sort: active bots first, then by absolute PnL descending
    unified.sort(key=lambda item: (0 if item.status == "active" else 1, -abs(item.pnl), -item.id))
    return (
        unified,
        active_count,
        total_active_pnl,
        total_active_invested,
        paper_equity,
        live_active_pnl,
        live_active_invested,
    )


def _collect_24h_realized_split(
    db: Session,
    user_id: int,
    one_day_ago: datetime,
) -> Tuple[float, float, List[Trade]]:
    """
    Return (live_realized_24h, paper_realized_24h, recent_closed_24h_trades)
    so live exchange 24h PnL never mixes in paper simulation trades.
    """
    recent_closed_24h = (
        db.query(Trade)
        .join(Bot, Trade.bot_id == Bot.id)
        .filter(
            Bot.owner_id == user_id,
            Trade.status == "CLOSED",
            Trade.closed_at >= one_day_ago,
        )
        .all()
    )
    live_realized = 0.0
    paper_realized = 0.0
    for t in recent_closed_24h:
        pnl_val = float(t.pnl or 0.0)
        if getattr(t.bot, "is_paper_trading", True):
            paper_realized += pnl_val
        else:
            live_realized += pnl_val

    ll_logs_24h = (
        db.query(LeadLagTradeLog)
        .join(LeadLagBot, LeadLagTradeLog.bot_id == LeadLagBot.id)
        .filter(
            LeadLagBot.user_id == user_id,
            LeadLagTradeLog.created_at >= one_day_ago,
            LeadLagTradeLog.pnl.isnot(None),
        )
        .all()
    )
    for l in ll_logs_24h:
        pnl_val = float(l.pnl or 0.0)
        if getattr(l.bot, "is_paper_trading", True):
            paper_realized += pnl_val
        else:
            live_realized += pnl_val

    return live_realized, paper_realized, recent_closed_24h


def _get_valid_snapshots_for_fallback(
    db: Session,
    user_id: int,
    one_day_ago: datetime,
    current_equity: float = 0.0,
) -> Tuple[float, float]:
    """
    Return (latest_valid_snapshot_equity, comparison_24h_snapshot_equity)
    excluding legacy auto-seeded fake $25,000 placeholder rows.
    """
    latest_rows = (
        db.query(PortfolioSnapshot)
        .filter(PortfolioSnapshot.owner_id == user_id)
        .order_by(PortfolioSnapshot.timestamp.desc())
        .limit(5)
        .all()
    )
    latest_equity = 0.0
    for snap in latest_rows:
        if not _is_legacy_placeholder_snapshot(snap, current_equity) and float(snap.total_equity or 0.0) > 0:
            latest_equity = float(snap.total_equity)
            break

    comp_rows = (
        db.query(PortfolioSnapshot)
        .filter(
            PortfolioSnapshot.owner_id == user_id,
            PortfolioSnapshot.timestamp <= one_day_ago + timedelta(hours=1),
        )
        .order_by(PortfolioSnapshot.timestamp.desc())
        .limit(5)
        .all()
    )
    comp_equity = 0.0
    for snap in comp_rows:
        if not _is_legacy_placeholder_snapshot(snap, current_equity or latest_equity) and float(snap.total_equity or 0.0) > 0:
            comp_equity = float(snap.total_equity)
            break

    return latest_equity, comp_equity


def _build_active_monitors(db: Session, user_id: int, limit: int = 8) -> Tuple[List[ActiveMonitorSummary], int]:
    total_active = (
        db.query(ManualTradeMonitor)
        .filter(
            ManualTradeMonitor.user_id == user_id,
            ManualTradeMonitor.status == "active",
        )
        .count()
    )
    rows = (
        db.query(ManualTradeMonitor)
        .filter(
            ManualTradeMonitor.user_id == user_id,
            ManualTradeMonitor.status == "active",
        )
        .order_by(ManualTradeMonitor.created_at.desc())
        .limit(limit)
        .all()
    )
    monitors = [
        ActiveMonitorSummary(
            monitor_id=m.monitor_id,
            kind=m.kind,
            symbol=m.symbol,
            side=str(m.side or "").upper(),
            sl_type=m.sl_type,
            entry_price=round(float(m.entry_price or 0.0), 6),
            trigger_price=round(float(m.trigger_price), 6) if m.trigger_price is not None else None,
            tp_price=round(float(m.tp_price), 6) if m.tp_price is not None else None,
            amount=round(float(m.amount or 0.0), 6),
            is_futures=bool(m.is_futures),
            breakeven_activated=bool(m.breakeven_activated),
            created_at=m.created_at.isoformat() if m.created_at else None,
        )
        for m in rows
    ]
    return monitors, total_active


def _build_real_equity_curve(
    db: Session,
    user_id: int,
    timeframe: str,
    current_equity: float,
    equity_source: str,
) -> Tuple[List[PortfolioValuePoint], bool]:
    """
    Build a 100% real equity curve from PortfolioSnapshot rows (never random).
    Filters out legacy auto-seeded fake $25,000 snapshots and avoids duplicate 'Now' points.
    """
    now_utc = datetime.now(timezone.utc)
    now_naive = now_utc.replace(tzinfo=None)
    tf = (timeframe or "1M").upper()
    window_days_map = {"1W": 7, "1M": 30, "1Y": 365}
    window_days = window_days_map.get(tf)

    query = db.query(PortfolioSnapshot).filter(PortfolioSnapshot.owner_id == user_id)
    if window_days is not None:
        cutoff = now_utc - timedelta(days=window_days)
        query = query.filter(PortfolioSnapshot.timestamp >= cutoff)

    # Fetch MOST RECENT snapshots (ordered desc then reversed)
    raw_snaps = query.order_by(PortfolioSnapshot.timestamp.desc()).limit(120).all()
    raw_snaps.reverse()

    # Filter out legacy auto-seeded fake $25,000.0 snapshots
    snaps = [s for s in raw_snaps if not _is_legacy_placeholder_snapshot(s, current_equity)]

    points: List[PortfolioValuePoint] = []
    date_fmt = "%d %b %H:%M" if tf == "1W" else "%d %b"

    if len(snaps) >= 2:
        step = max(1, len(snaps) // 45)
        sampled = snaps[::step]
        if sampled[-1].id != snaps[-1].id:
            sampled.append(snaps[-1])

        for s in sampled:
            ts = _to_naive_utc(s.timestamp)
            label = ts.strftime(date_fmt) if ts else ""
            points.append(
                PortfolioValuePoint(
                    name=label,
                    value=round(float(s.total_equity), 2),
                    timestamp=s.timestamp.isoformat() if s.timestamp else None,
                )
            )
        if current_equity > 0:
            last_snap_ts = _to_naive_utc(sampled[-1].timestamp)
            same_recent = (
                last_snap_ts is not None
                and abs((now_naive - last_snap_ts).total_seconds()) < 120
                and abs(round(float(sampled[-1].total_equity), 2) - round(current_equity, 2)) < 0.01
            )
            if not same_recent:
                points.append(
                    PortfolioValuePoint(
                        name="Now",
                        value=round(current_equity, 2),
                        timestamp=now_utc.isoformat(),
                    )
                )
        return points, True

    # Fallback: real cumulative PnL curve from closed bot trades (100% real executions)
    trade_query = (
        db.query(Trade)
        .filter(Trade.bot.has(owner_id=user_id), Trade.status == "CLOSED")
    )
    if window_days is not None:
        trade_query = trade_query.filter(Trade.closed_at >= now_utc - timedelta(days=window_days))
    closed_trades = trade_query.order_by(Trade.closed_at.asc()).limit(100).all()

    if len(closed_trades) >= 2:
        total_trade_pnl = sum(float(t.pnl or 0.0) for t in closed_trades)
        base_equity = max(0.0, current_equity - total_trade_pnl) if current_equity > 0 else 0.0
        running = base_equity
        for t in closed_trades:
            running += float(t.pnl or 0.0)
            ts = _to_naive_utc(t.closed_at or t.opened_at)
            label = ts.strftime(date_fmt) if ts else f"T#{t.id}"
            points.append(
                PortfolioValuePoint(
                    name=label,
                    value=round(running, 2),
                    timestamp=(t.closed_at or t.opened_at).isoformat() if (t.closed_at or t.opened_at) else None,
                )
            )
        return points, True

    # Single real snapshot + current live value
    if len(snaps) == 1 and current_equity > 0 and equity_source != "none":
        s0 = snaps[0]
        ts0 = _to_naive_utc(s0.timestamp)
        points = [
            PortfolioValuePoint(
                name=ts0.strftime(date_fmt) if ts0 else "Start",
                value=round(float(s0.total_equity), 2),
                timestamp=s0.timestamp.isoformat() if s0.timestamp else None,
            ),
            PortfolioValuePoint(
                name="Now",
                value=round(current_equity, 2),
                timestamp=now_utc.isoformat(),
            ),
        ]
        return points, True

    return [], False


def _persist_real_snapshot_if_due(
    db: Session,
    user_id: int,
    total_equity: float,
    cash_balance: float,
    invested_amount: float,
    total_pnl: float,
) -> None:
    """Persist a real equity snapshot at most every 15 minutes when equity > 0."""
    if total_equity <= 0:
        return
    try:
        last_snap = (
            db.query(PortfolioSnapshot)
            .filter(PortfolioSnapshot.owner_id == user_id)
            .order_by(PortfolioSnapshot.timestamp.desc())
            .first()
        )
        now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        should_save = False
        if not last_snap:
            should_save = True
        else:
            last_ts = _to_naive_utc(last_snap.timestamp)
            if last_ts is None or (now_naive - last_ts).total_seconds() >= _SNAPSHOT_MIN_INTERVAL_SEC:
                should_save = True
            elif abs(float(last_snap.total_equity) - total_equity) / max(total_equity, 1.0) >= 0.01:
                should_save = True

        if should_save:
            snap = PortfolioSnapshot(
                owner_id=user_id,
                total_equity=round(total_equity, 2),
                cash_balance=round(cash_balance, 2),
                invested_amount=round(invested_amount, 2),
                total_pnl=round(total_pnl, 2),
            )
            db.add(snap)
            db.commit()
    except Exception as exc:
        db.rollback()
        logger.debug(f"[Dashboard] Snapshot persistence skipped: {exc}")


def _load_enabled_key_specs_sync(user_id: int) -> List[Tuple[int, str, str, str, Optional[str]]]:
    db = SessionLocal()
    try:
        api_keys = crud.get_user_api_keys(db=db, user_id=user_id)
        enabled_keys = [k for k in api_keys if getattr(k, "is_enabled", True)]
        return [
            (k.id, k.exchange, k.api_key, k.secret_key, getattr(k, "passphrase", None))
            for k in enabled_keys
        ]
    finally:
        db.close()


def _build_dashboard_summary_db_sync(
    user_id: int,
    timeframe: str,
    connected_exchanges_count: int,
    live_portfolio: Optional[Dict[str, Any]],
    is_fresh_live: bool,
) -> DashboardSummary:
    """Execute all SQLAlchemy queries off the asyncio event loop using an isolated Session."""
    db = SessionLocal()
    try:
        user = db.query(models.User).filter(models.User.id == user_id).first()
        now_utc = datetime.now(timezone.utc)
        one_day_ago = now_utc - timedelta(days=1)

        # 1. Unified Bots across all 4 engines
        (
            unified_bots,
            active_bots_count,
            total_active_pnl,
            total_active_invested,
            paper_equity,
            live_active_pnl,
            live_active_invested,
        ) = _collect_unified_bots(db, user_id)

        # 2. Extract live exchange metrics
        (
            exchange_equity,
            cash_value,
            live_24h_asset_delta,
            live_24h_prev_value,
            portfolio_allocation,
            has_live_assets,
        ) = _extract_live_portfolio_metrics(live_portfolio)

        synced_user_balance = float(user.balance) if (user and user.balance is not None) else 0.0
        latest_snap_equity, comp_snap_equity = _get_valid_snapshots_for_fallback(
            db, user_id, one_day_ago, current_equity=exchange_equity
        )

        equity_source, total_equity = _resolve_equity_and_source(
            connected_exchanges_count=connected_exchanges_count,
            live_portfolio=live_portfolio,
            is_fresh_live=is_fresh_live,
            has_live_assets=has_live_assets,
            exchange_equity=exchange_equity,
            latest_snapshot_equity=latest_snap_equity,
            synced_user_balance=synced_user_balance,
            paper_equity=paper_equity,
            total_active_invested=total_active_invested,
            total_active_pnl=total_active_pnl,
        )

        # Fallback allocation from active bots only when no live exchange holdings exist
        if not portfolio_allocation and total_active_invested > 0:
            alloc_map: Dict[str, float] = {}
            for b in unified_bots:
                if b.status == "active" and b.trade_value > 0:
                    coin = b.market.split("/")[0] if "/" in b.market else b.market
                    alloc_map[coin] = alloc_map.get(coin, 0.0) + b.trade_value
            portfolio_allocation = [
                AllocationPoint(name=k, value=round(v, 2))
                for k, v in sorted(alloc_map.items(), key=lambda x: x[1], reverse=True)
                if v > 0
            ]

        # Persist real snapshot ONLY when we have fresh live exchange or active paper equity
        if equity_source in ("live_exchange", "paper_wallet") and total_equity > 0:
            _persist_real_snapshot_if_due(
                db=db,
                user_id=user_id,
                total_equity=total_equity,
                cash_balance=cash_value if equity_source == "live_exchange" else max(0.0, total_equity - total_active_invested),
                invested_amount=max(0.0, total_equity - cash_value) if equity_source == "live_exchange" else total_active_invested,
                total_pnl=live_active_pnl if equity_source == "live_exchange" else total_active_pnl,
            )

        # 3. Unified 24h PnL & 24h Equity Change (strictly separates Live vs Paper)
        live_realized_24h, paper_realized_24h, recent_closed_24h = _collect_24h_realized_split(
            db, user_id, one_day_ago
        )
        total_profit_24h, equity_change_24h = _compute_24h_pnl(
            equity_source=equity_source,
            total_equity=total_equity,
            live_24h_asset_delta=live_24h_asset_delta,
            live_24h_prev_value=live_24h_prev_value,
            live_realized_24h=live_realized_24h,
            paper_realized_24h=paper_realized_24h,
            comparison_snap_equity=comp_snap_equity,
            total_active_pnl=total_active_pnl,
            live_active_pnl=live_active_pnl,
            total_active_invested=total_active_invested,
            live_active_invested=live_active_invested,
        )
        profit_change_24h = equity_change_24h

        # 4. Real Closed Trade Execution Analytics (Win Rate, Profit Factor, Avg Win/Loss)
        all_closed_trades = (
            db.query(Trade)
            .filter(Trade.bot.has(owner_id=user_id), Trade.status == "CLOSED")
            .order_by(Trade.closed_at.desc())
            .all()
        )
        wins = [float(t.pnl or 0.0) for t in all_closed_trades if float(t.pnl or 0.0) > 0]
        losses = [abs(float(t.pnl or 0.0)) for t in all_closed_trades if float(t.pnl or 0.0) < 0]

        gross_profit = sum(wins)
        gross_loss = sum(losses)
        profit_factor = round(gross_profit / gross_loss, 2) if gross_loss > 0 else (round(gross_profit, 2) if gross_profit > 0 else 0.0)
        avg_win = round(gross_profit / len(wins), 2) if wins else 0.0
        avg_loss = round(gross_loss / len(losses), 2) if losses else 0.0

        if all_closed_trades:
            avg_win_rate = round((len(wins) / len(all_closed_trades)) * 100.0, 1)
        else:
            wr_values = [b.win_rate for b in unified_bots if b.win_rate > 0]
            avg_win_rate = round(sum(wr_values) / len(wr_values), 1) if wr_values else 0.0

        if recent_closed_24h and len(all_closed_trades) > len(recent_closed_24h):
            wr_24h = (sum(1 for t in recent_closed_24h if float(t.pnl or 0.0) > 0) / len(recent_closed_24h)) * 100.0
            win_rate_change_24h = round(wr_24h - avg_win_rate, 1)
        else:
            win_rate_change_24h = 0.0

        # 5. Recent Executed Trades (sorted by normalized UTC datetime, not raw ISO strings)
        recent_trades_sortable: List[Tuple[datetime, RecentTradeSummary]] = []
        fallback_dt = datetime.min
        for t in (
            db.query(Trade)
            .filter(Trade.bot.has(owner_id=user_id))
            .order_by(Trade.opened_at.desc())
            .limit(8)
            .all()
        ):
            ts_val = t.closed_at or t.opened_at
            sort_dt = _to_naive_utc(ts_val) or fallback_dt
            recent_trades_sortable.append(
                (
                    sort_dt,
                    RecentTradeSummary(
                        id=t.id,
                        symbol=t.symbol or "BTC/USDT",
                        side=str(t.side or "BUY").upper(),
                        entry_price=round(float(t.entry_price or 0.0), 6),
                        exit_price=round(float(t.exit_price), 6) if t.exit_price is not None else None,
                        quantity=round(float(t.quantity or 0.0), 6),
                        pnl=round(float(t.pnl or 0.0), 2),
                        pnl_percent=round(float(t.pnl_percent or 0.0), 2),
                        status=str(t.status or "OPEN").upper(),
                        source="bot",
                        timestamp=ts_val.isoformat() if ts_val else now_utc.isoformat(),
                    ),
                )
            )

        for l in (
            db.query(LeadLagTradeLog)
            .filter(LeadLagTradeLog.bot.has(user_id=user_id))
            .order_by(LeadLagTradeLog.created_at.desc())
            .limit(5)
            .all()
        ):
            sort_dt = _to_naive_utc(l.created_at) or fallback_dt
            recent_trades_sortable.append(
                (
                    sort_dt,
                    RecentTradeSummary(
                        id=100000 + l.id,
                        symbol=l.executed_pair or "SOL/USDT",
                        side=str(l.side or "BUY").upper(),
                        entry_price=round(float(l.price or 0.0), 6),
                        exit_price=None,
                        quantity=round(float(l.quantity or 0.0), 6),
                        pnl=round(float(l.pnl or 0.0), 2),
                        pnl_percent=0.0,
                        status=str(l.status or "FILLED").upper(),
                        source="lead_lag",
                        timestamp=l.created_at.isoformat() if l.created_at else now_utc.isoformat(),
                    ),
                )
            )

        recent_trades_sortable.sort(key=lambda pair: pair[0], reverse=True)
        recent_trades = [item for _, item in recent_trades_sortable[:8]]

        # 6. Active Manual Trade Protection Monitors
        active_monitors, active_monitors_count = _build_active_monitors(db, user_id, limit=8)

        # 7. Real Recent Backtests (NO dummy auto-seeding)
        backtests = (
            db.query(Backtest)
            .filter(Backtest.owner_id == user_id)
            .order_by(Backtest.created_at.desc())
            .limit(5)
            .all()
        )
        backtest_summaries = [
            BacktestSummary(
                id=bt.id,
                strategy=bt.strategy or "Custom Strategy",
                market=bt.symbol or "BTC/USDT",
                timeframe=bt.timeframe or "1h",
                date=bt.created_at.strftime("%Y-%m-%d") if bt.created_at else "",
                profit_percent=round(float(bt.profit_percent or 0.0), 2),
                max_drawdown=round(float(bt.max_drawdown or 0.0), 2),
                win_rate=round(float(bt.win_rate or 0.0), 1),
                sharpe_ratio=round(float(bt.sharpe_ratio or 0.0), 2),
            )
            for bt in backtests
        ]

        # 8. Real Equity Curve
        portfolio_value, has_real_history = _build_real_equity_curve(
            db=db,
            user_id=user_id,
            timeframe=timeframe,
            current_equity=total_equity,
            equity_source=equity_source,
        )

        # 9. Real SaaS Plan & Quota Summary
        quota_summary = QuotaSummary(**get_user_quota_summary(db, user)) if user else None

        return DashboardSummary(
            total_equity=round(total_equity, 2),
            equity_source=equity_source,
            exchange_equity=round(
                exchange_equity if has_live_assets else (total_equity if equity_source == "synced_balance" else 0.0),
                2,
            ),
            paper_equity=round(paper_equity, 2),
            equity_change_24h=round(equity_change_24h, 2),
            total_profit_24h=round(total_profit_24h, 2),
            profit_change_24h=round(profit_change_24h, 2),
            unrealized_bot_pnl=round(total_active_pnl, 2),
            active_bots=active_bots_count,
            total_bots_count=len(unified_bots),
            avg_win_rate=avg_win_rate,
            win_rate_change_24h=win_rate_change_24h,
            connected_exchanges_count=connected_exchanges_count,
            active_monitors_count=active_monitors_count,
            has_real_history=has_real_history,
            profit_factor=profit_factor,
            avg_win=avg_win,
            avg_loss=avg_loss,
            bots=unified_bots[:50],
            portfolio_value=portfolio_value,
            portfolio_allocation=portfolio_allocation[:10],
            recent_backtests=backtest_summaries,
            recent_trades=recent_trades,
            active_monitors=active_monitors,
            quota=quota_summary,
            last_updated=now_utc.isoformat(),
        )
    finally:
        db.close()


@router.get("/summary", response_model=DashboardSummary)
async def get_dashboard_summary(
    timeframe: str = Query("1M", description="Equity curve timeframe: 1W, 1M, 1Y, ALL"),
    sync_live: bool = Query(False, description="Force fresh exchange balance fetch"),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    100% live SaaS Command Center summary.
    Zero fake balances, zero random equity curves, zero dummy backtest seeding.
    Offloads all synchronous SQLAlchemy queries off the asyncio event loop.
    """
    key_specs = await asyncio.to_thread(_load_enabled_key_specs_sync, current_user.id)
    connected_exchanges_count = len(key_specs)

    live_portfolio, is_fresh_live = await _get_live_exchange_portfolio(
        user_id=current_user.id,
        key_specs=key_specs,
        sync_live=sync_live,
    )

    return await asyncio.to_thread(
        _build_dashboard_summary_db_sync,
        current_user.id,
        timeframe,
        connected_exchanges_count,
        live_portfolio,
        is_fresh_live,
    )


@router.post("/stop-all-bots")
async def stop_all_dashboard_bots(
    current_user: models.User = Depends(deps.get_current_user),
    db: Session = Depends(deps.get_db),
):
    """
    Stop EVERY active bot owned by the current user across all 4 engines
    (Standard/WallHunter, GridBot, LeadLagBot, ArbitrageBot) without UI pagination caps.
    """
    from app.api.v1.endpoints.bots import PanicRequest, panic_stop
    from app.api.v1.endpoints.grid_bot import stop_grid_bot
    from app.api.v1.endpoints.lead_lag import stop_bot as stop_lead_lag_bot
    from app.api.v1.endpoints.arbitrage import stop_arbitrage_bot

    stopped_count = 0
    errors: List[str] = []

    # 1. Standard & WallHunter active bots
    active_std_count = (
        db.query(Bot)
        .filter(Bot.owner_id == current_user.id, Bot.status == "active")
        .count()
    )
    if active_std_count > 0:
        try:
            await panic_stop(
                panic_in=PanicRequest(target="all", liquidate=False),
                db=db,
                current_user=current_user,
            )
            stopped_count += active_std_count
        except Exception as exc:
            errors.append(f"Standard/WallHunter: {exc}")

    # 2. Active Grid Bots
    active_grids = (
        db.query(GridBot)
        .filter(GridBot.user_id == current_user.id, GridBot.is_active == True)
        .all()
    )
    for gb in active_grids:
        try:
            await stop_grid_bot(bot_id=gb.id, close_positions=False, db=db, current_user=current_user)
            stopped_count += 1
        except Exception as exc:
            errors.append(f"Grid #{gb.id}: {exc}")

    # 3. Active Lead-Lag Bots
    active_lls = (
        db.query(LeadLagBot)
        .filter(LeadLagBot.user_id == current_user.id, LeadLagBot.is_active == True)
        .all()
    )
    for lb in active_lls:
        try:
            await stop_lead_lag_bot(bot_id=lb.id, db=db, current_user=current_user)
            stopped_count += 1
        except Exception as exc:
            errors.append(f"Lead-Lag #{lb.id}: {exc}")

    # 4. Active Arbitrage Bots
    active_arbs = (
        db.query(ArbitrageBot)
        .filter(ArbitrageBot.user_id == current_user.id, ArbitrageBot.is_active == True)
        .all()
    )
    if active_arbs:
        try:
            await stop_arbitrage_bot(db=db, current_user=current_user)
            for ab in active_arbs:
                ab.is_active = False
            db.commit()
            stopped_count += len(active_arbs)
        except Exception as exc:
            db.rollback()
            errors.append(f"Arbitrage: {exc}")

    return {
        "status": "success" if not errors else "partial",
        "stopped_count": stopped_count,
        "errors": errors,
    }


@router.get("/market-pulse")
async def get_dashboard_market_pulse(
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Aggregated 100% live market intelligence pulse for the Command Center:
      - Top liquid crypto tickers with official logos (Binance live 24h)
      - Crypto Fear & Greed Index (alternative.me live API)
      - BTC & ETH perpetual futures funding rates + open interest (Binance/Bybit live)
    Cached for 20s to keep latency near-zero and stay rate-limit friendly.
    """
    now_mono = time.monotonic()
    if _pulse_cache["data"] is not None and (now_mono - _pulse_cache["ts"]) < _PULSE_TTL_SEC:
        return _pulse_cache["data"]

    async def _get_fng_cached():
        if _fng_cache["data"] is not None and (time.monotonic() - _fng_cache["ts"]) < _FNG_TTL_SEC:
            return _fng_cache["data"]
        res = await FearAndGreedService.fetch_latest_index()
        if res and not res.get("error"):
            _fng_cache["data"] = res
            _fng_cache["ts"] = time.monotonic()
        return res

    tickers_task = coin_logo_service.get_public_overview()
    fng_task = _get_fng_cached()
    btc_deriv_task = derivatives_service.get_market_stats("BTC/USDT")
    eth_deriv_task = derivatives_service.get_market_stats("ETH/USDT")
    sol_deriv_task = derivatives_service.get_market_stats("SOL/USDT")

    tickers_res, fng_res, btc_deriv, eth_deriv, sol_deriv = await asyncio.gather(
        tickers_task,
        fng_task,
        btc_deriv_task,
        eth_deriv_task,
        sol_deriv_task,
        return_exceptions=True,
    )

    tickers = tickers_res[:12] if isinstance(tickers_res, list) else []
    fng = fng_res if isinstance(fng_res, dict) else None
    derivatives = []
    for item in (btc_deriv, eth_deriv, sol_deriv):
        if isinstance(item, dict) and not item.get("is_mocked"):
            derivatives.append(
                {
                    "symbol": item.get("symbol"),
                    "funding_rate": item.get("funding_rate", 0.0),
                    "mark_price": item.get("mark_price", 0.0),
                    "open_interest_usd": item.get("open_interest_usd", 0.0),
                    "quote_volume_24h": item.get("quote_volume_24h", 0.0),
                    "next_funding_time": item.get("next_funding_time", "8h cycle"),
                }
            )

    payload = {
        "tickers": tickers,
        "fear_greed": fng,
        "derivatives": derivatives,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    _pulse_cache["data"] = payload
    _pulse_cache["ts"] = now_mono
    return payload


def _collect_ws_tick_db_sync(user_id: int) -> Optional[Dict[str, Any]]:
    """Run all per-tick WS DB queries in a worker thread with a short-lived Session."""
    db = SessionLocal()
    try:
        user = db.query(models.User).filter(models.User.id == user_id).first()
        if not user or not user.is_active:
            return None

        (
            unified_bots,
            active_bots_count,
            total_active_pnl,
            total_active_invested,
            paper_equity,
            live_active_pnl,
            live_active_invested,
        ) = _collect_unified_bots(db, user_id)

        one_day_ago = datetime.now(timezone.utc) - timedelta(days=1)
        live_realized_24h, paper_realized_24h, _ = _collect_24h_realized_split(db, user_id, one_day_ago)
        active_monitors, active_monitors_count = _build_active_monitors(db, user_id, limit=8)

        api_keys = crud.get_user_api_keys(db=db, user_id=user_id)
        enabled_keys = [k for k in api_keys if getattr(k, "is_enabled", True)]
        key_specs = [
            (k.id, k.exchange, k.api_key, k.secret_key, getattr(k, "passphrase", None))
            for k in enabled_keys
        ]
        synced_user_balance = float(user.balance) if user.balance is not None else 0.0
        latest_snap_equity, comp_snap_equity = _get_valid_snapshots_for_fallback(
            db, user_id, one_day_ago, current_equity=synced_user_balance
        )

        return {
            "unified_bots": unified_bots,
            "active_bots_count": active_bots_count,
            "total_active_pnl": total_active_pnl,
            "total_active_invested": total_active_invested,
            "paper_equity": paper_equity,
            "live_active_pnl": live_active_pnl,
            "live_active_invested": live_active_invested,
            "live_realized_24h": live_realized_24h,
            "paper_realized_24h": paper_realized_24h,
            "active_monitors": active_monitors,
            "active_monitors_count": active_monitors_count,
            "key_specs": key_specs,
            "connected_count": len(key_specs),
            "synced_user_balance": synced_user_balance,
            "latest_snap_equity": latest_snap_equity,
            "comp_snap_equity": comp_snap_equity,
        }
    finally:
        db.close()


def _persist_ws_snapshot_sync(
    user_id: int,
    total_equity: float,
    cash_balance: float,
    invested_amount: float,
    total_pnl: float,
) -> None:
    db = SessionLocal()
    try:
        _persist_real_snapshot_if_due(
            db=db,
            user_id=user_id,
            total_equity=total_equity,
            cash_balance=cash_balance,
            invested_amount=invested_amount,
            total_pnl=total_pnl,
        )
    finally:
        db.close()


@router.websocket("/ws")
async def websocket_dashboard_endpoint(
    websocket: WebSocket,
    token: Optional[str] = Query(None),
):
    """
    Real-time dashboard WebSocket.
    - Authenticates via centralized `authenticate_websocket` (enforces access token + active account).
    - Offloads short-lived DB queries to worker threads (zero event-loop blocking).
    - Reads two-tier Redis portfolio cache (fresh + durable last_known) and triggers
      non-blocking background refresh when fresh TTL expires so Total Equity NEVER drops to $0.
    """
    from app.api.v1.endpoints.portfolio import (
        read_cached_portfolio,
        trigger_background_portfolio_refresh,
    )

    auth_db = SessionLocal()
    try:
        authed_user = await authenticate_websocket(websocket, auth_db, query_token=token)
        if not authed_user:
            return
        user_id = int(authed_user.id)
    finally:
        auth_db.close()

    await manager.connect(websocket, "dashboard")

    try:
        while True:
            await asyncio.sleep(8)

            snap = await asyncio.to_thread(_collect_ws_tick_db_sync, user_id)
            if snap is None:
                await websocket.close(code=4003, reason="Account inactive")
                break

            connected_count = snap["connected_count"]
            key_specs = snap["key_specs"]

            # Two-tier Redis/memory cache read ONLY when user has enabled API keys
            if connected_count > 0:
                live_portfolio, is_fresh_live = await read_cached_portfolio(user_id, allow_last_known=True)
                if not is_fresh_live:
                    # Non-blocking background refresh so fresh cache stays warm seamlessly
                    trigger_background_portfolio_refresh(user_id, key_specs)
            else:
                live_portfolio, is_fresh_live = None, False

            (
                exchange_equity,
                cash_value,
                live_24h_delta,
                live_24h_prev,
                portfolio_allocation,
                has_live_assets,
            ) = _extract_live_portfolio_metrics(live_portfolio)

            equity_source, current_equity = _resolve_equity_and_source(
                connected_exchanges_count=connected_count,
                live_portfolio=live_portfolio,
                is_fresh_live=is_fresh_live,
                has_live_assets=has_live_assets,
                exchange_equity=exchange_equity,
                latest_snapshot_equity=snap["latest_snap_equity"],
                synced_user_balance=snap["synced_user_balance"],
                paper_equity=snap["paper_equity"],
                total_active_invested=snap["total_active_invested"],
                total_active_pnl=snap["total_active_pnl"],
            )

            # Record real NAV snapshot at most every 15 minutes during long-open WS sessions
            if is_fresh_live and equity_source == "live_exchange" and current_equity > 0:
                await asyncio.to_thread(
                    _persist_ws_snapshot_sync,
                    user_id,
                    current_equity,
                    cash_value,
                    max(0.0, current_equity - cash_value),
                    snap["live_active_pnl"],
                )

            profit_24h, equity_change_24h = _compute_24h_pnl(
                equity_source=equity_source,
                total_equity=current_equity,
                live_24h_asset_delta=live_24h_delta,
                live_24h_prev_value=live_24h_prev,
                live_realized_24h=snap["live_realized_24h"],
                paper_realized_24h=snap["paper_realized_24h"],
                comparison_snap_equity=snap["comp_snap_equity"],
                total_active_pnl=snap["total_active_pnl"],
                live_active_pnl=snap["live_active_pnl"],
                total_active_invested=snap["total_active_invested"],
                live_active_invested=snap["live_active_invested"],
            )

            ws_data: Dict[str, Any] = {
                "total_equity": round(current_equity, 2),
                "equity_source": equity_source,
                "exchange_equity": round(exchange_equity if has_live_assets else (current_equity if equity_source == "synced_balance" else 0.0), 2),
                "paper_equity": round(snap["paper_equity"], 2),
                "total_profit_24h": round(profit_24h, 2),
                "equity_change_24h": round(equity_change_24h, 2),
                "profit_change_24h": round(equity_change_24h, 2),
                "unrealized_bot_pnl": round(snap["total_active_pnl"], 2),
                "active_bots": snap["active_bots_count"],
                "total_bots_count": len(snap["unified_bots"]),
                "active_monitors_count": snap["active_monitors_count"],
                "active_monitors": [m.model_dump() for m in snap["active_monitors"]],
                "connected_exchanges_count": connected_count,
                "bots": [b.model_dump() for b in snap["unified_bots"][:50]],
                "last_updated": datetime.now(timezone.utc).isoformat(),
            }
            if portfolio_allocation or connected_count == 0 or is_fresh_live:
                ws_data["portfolio_allocation"] = [p.model_dump() for p in portfolio_allocation[:10]]

            await websocket.send_json({"type": "DASHBOARD_UPDATE", "data": ws_data})

    except WebSocketDisconnect:
        manager.disconnect(websocket, "dashboard")
    except Exception:
        manager.disconnect(websocket, "dashboard")

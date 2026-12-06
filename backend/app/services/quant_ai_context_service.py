"""
Quant AI Context & Action Card Builder
======================================
Builds strictly tenant-isolated (user_id scoped), read-only live workspace
snapshots from PostgreSQL (bots, portfolio, backtests, sentinels, exchanges,
and trader tasks) and generates safe, non-executing UI handoff action cards.
Zero mock/seed data: returns only real persisted user records or active chart metadata.
"""

from __future__ import annotations

import logging
import re
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app import models
from app.core.plans import get_plan_limits, resolve_user_plan_tier
from app.schemas.quant_ai import QuantAIMarketContext

logger = logging.getLogger(__name__)


VIEW_EXPERTISE_GUIDES: Dict[str, str] = {
    "Dashboard": "High-level command center: total portfolio equity, allocation, active bot fleet summary, and recent backtests.",
    "Portfolio Tracker": "Live & paper portfolio holdings, exchange balances, PnL curves, risk allocation, and drawdown diagnostics.",
    "Backtesting Engine": "Historical & walk-forward strategy validation with Sharpe, Sortino, Profit Factor, Max Drawdown, and trade log inspection.",
    "Bot Lab": "Standard automated bots (Spot/Futures), strategy presets, regime-aware routing, SL/TP/trailing risk guards, and paper/live execution.",
    "Grid Bot": "Range-bound geometric/arithmetic grid bots, upper/lower bounds, grid spacing, and cycle profit tracking.",
    "Lead-Lag Bot": "Cross-asset leader/target momentum execution bots (e.g., BTC leading altcoins) with TP/SL guards.",
    "Arbitrage Bot": "Cross-exchange spatial spread monitoring and Smart Order Routing (SOR) execution.",
    "AI Foundry": "Natural-language-to-Backtrader Python strategy compiler with AST security validation, knowledge context upload, and parameter optimization.",
    "Market": "Multi-venue Spot & Futures live candlestick terminal with technical indicators and order execution.",
    "Wallhunter_Bot": "Institutional OrderFlow Heatmap, VPVR Volume Profile, CVD, Footprint Imbalances, Trade Bubbles, Spoofing Detection, Anchored VWAP, TPO Profile, Delta Divergence, and Quantum AI v8 HUD.",
    "Market Depth": "Real-time L2/L3 orderbook depth, liquidity walls, bid/ask imbalances, and support/resistance liquidity clusters.",
    "Market Sentiment": "Multi-source sentiment telemetry (news, Reddit, Fear & Greed, narrative extraction, and FUD credibility scoring).",
    "Liquidation Map": "Aggregated liquidation pools, leveraged stop-hunt clusters, and funding/OI squeeze zones.",
    "Market Regime Classifier": "Quantitative regime classification (Trending Bull/Bear, High-Vol Chaos, Range-Bound) for strategy selection.",
    "Correlation Matrix": "Cross-asset rolling Pearson/Spearman correlation matrix for portfolio diversification and pair-trading.",
    "On-Chain Analyzer": "On-chain flow metrics, exchange inflows/outflows, and whale accumulation signals.",
    "Token Unlocks": "Upcoming vesting cliffs, linear unlocks, circulating supply shock % and AI event risk scoring.",
    "Quant Screener": "Multi-factor quantitative asset screener filtering by momentum, volatility, volume, and trend alignment.",
    "Alerts & Watchlist": "Server-side Sentinel price & technical indicator alerts (RSI, SMA Cross, Volume Spike) and multi-symbol watchlists.",
    "Model Training Studio": "Auto-ML and Reinforcement Learning (PPO/DQN/XGBoost/LSTM) model training, feature selection, and deployment pipeline.",
    "Custom ML Models": "Model registry for inspecting trained ML/RL checkpoints, validation scores, and live bot deployment.",
    "Task Manager": "Persistent Trader Missions checklist and live system job telemetry (ML jobs, backtests, active monitors, running bots).",
    "Forex Dashboard": "TradFi Forex workspace powered by OANDA streaming, currency strength, and automated Forex bots.",
    "Forex Market Chart": "Multi-timeframe FX chart and spread/session monitoring.",
    "Forex Bot Lab": "Automated FX execution bots and session risk controls.",
    "Settings": "Account security (2FA, IP whitelist), exchange API key management, appearance, and SaaS subscription & quota telemetry.",
}


def build_live_workspace_context(
    db: Session,
    user: models.User,
    market_context: Optional[QuantAIMarketContext],
    allow_live_account_data: bool,
) -> Tuple[str, Dict[str, Any]]:
    """
    Assemble a concise, sanitized context prompt block plus structured metadata
    for UI transparency chips. Never includes API secrets or credentials.
    """
    summary: Dict[str, Any] = {
        "live_account_included": False,
        "badges": [],
    }
    lines: List[str] = []

    ctx = market_context
    current_view = (ctx.current_view if ctx and ctx.current_view else "Dashboard").strip()
    view_guide = VIEW_EXPERTISE_GUIDES.get(
        current_view,
        "CosmoQuantAI quantitative trading workspace module.",
    )
    lines.append(f"[ACTIVE VIEW] {current_view} — {view_guide}")
    summary["badges"].append(f"View: {current_view}")

    if ctx and ctx.symbol:
        ex = (ctx.exchange or "binance").upper()
        tf = ctx.timeframe or "15m"
        mkt = (ctx.market_type or "crypto").upper()
        lines.append(f"[ACTIVE CHART] Market={mkt} | Exchange={ex} | Symbol={ctx.symbol} | Timeframe={tf}")
        summary["badges"].append(f"{ctx.symbol} · {tf} ({ex})")

    if ctx and ctx.extra_metrics and isinstance(ctx.extra_metrics, dict):
        # Include bounded scalar telemetry passed from active chart/panel
        safe_pairs = []
        for k, v in list(ctx.extra_metrics.items())[:12]:
            if isinstance(v, (int, float, str, bool)):
                safe_pairs.append(f"{str(k)[:32]}={str(v)[:64]}")
        if safe_pairs:
            lines.append("[ACTIVE TELEMETRY] " + ", ".join(safe_pairs))

    if not allow_live_account_data:
        lines.append(
            "[WORKSPACE ACCOUNT CONTEXT] Locked on Free tier (or disabled by user). "
            "Provide high-precision quantitative analysis using the active view/chart context above."
        )
        return "\n".join(lines), summary

    # Tenant-isolated read-only DB queries
    summary["live_account_included"] = True

    # 1. Connected Exchanges (exchange names only — zero secrets)
    try:
        api_keys = (
            db.query(models.ApiKey.exchange, models.ApiKey.is_enabled)
            .filter(models.ApiKey.user_id == user.id)
            .limit(20)
            .all()
        )
        if api_keys:
            ex_list = [f"{row.exchange}({'on' if row.is_enabled else 'off'})" for row in api_keys]
            lines.append(f"[CONNECTED EXCHANGES] {', '.join(ex_list)}")
            summary["badges"].append(f"Exchanges: {len(api_keys)}")
    except Exception as exc:
        logger.debug(f"[QuantAIContext] ApiKey lookup skipped: {exc}")

    # 2. Latest Portfolio Snapshot
    try:
        snap = (
            db.query(models.PortfolioSnapshot)
            .filter(models.PortfolioSnapshot.owner_id == user.id)
            .order_by(models.PortfolioSnapshot.timestamp.desc())
            .first()
        )
        if snap:
            lines.append(
                f"[PORTFOLIO SNAPSHOT] Equity=${snap.total_equity:,.2f} | "
                f"Cash=${snap.cash_balance:,.2f} | Invested=${snap.invested_amount:,.2f} | "
                f"TotalPnL=${snap.total_pnl:,.2f}"
            )
            summary["badges"].append(f"Equity: ${snap.total_equity:,.0f}")
    except Exception as exc:
        logger.debug(f"[QuantAIContext] PortfolioSnapshot lookup skipped: {exc}")

    # 3. Active & Recent Bots across standard/grid/lead-lag/arbitrage
    bot_lines: List[str] = []
    active_bot_count = 0
    try:
        std_bots = (
            db.query(models.Bot)
            .filter(models.Bot.owner_id == user.id)
            .order_by(models.Bot.updated_at.desc().nullslast(), models.Bot.id.desc())
            .limit(6)
            .all()
        )
        for b in std_bots:
            if str(b.status).lower() == "active":
                active_bot_count += 1
            mode = "Paper" if b.is_paper_trading else "Live"
            bot_lines.append(
                f"Bot#{b.id} '{b.name}' [{b.status}/{mode}] {b.market} ({b.exchange} {b.timeframe}) "
                f"strat={b.strategy} PnL=${b.pnl:.2f} ({b.pnl_percent:.2f}%) WR={b.win_rate:.1f}%"
            )
    except Exception as exc:
        logger.debug(f"[QuantAIContext] Bot lookup skipped: {exc}")

    try:
        grid_bots = (
            db.query(models.GridBot)
            .filter(models.GridBot.user_id == user.id)
            .order_by(models.GridBot.id.desc())
            .limit(4)
            .all()
        )
        for gb in grid_bots:
            if gb.is_active:
                active_bot_count += 1
            bot_lines.append(
                f"GridBot#{gb.id} [{'active' if gb.is_active else 'inactive'}] {gb.pair} ({gb.exchange}) "
                f"range=[{gb.lower_limit}, {gb.upper_limit}] grids={gb.grid_count} profit=${gb.total_profit:.2f}"
            )
    except Exception as exc:
        logger.debug(f"[QuantAIContext] GridBot lookup skipped: {exc}")

    try:
        ll_bots = (
            db.query(models.LeadLagBot)
            .filter(models.LeadLagBot.user_id == user.id)
            .order_by(models.LeadLagBot.id.desc())
            .limit(3)
            .all()
        )
        for lb in ll_bots:
            if lb.is_active:
                active_bot_count += 1
            bot_lines.append(
                f"LeadLagBot#{lb.id} [{'active' if lb.is_active else 'inactive'}] "
                f"{lb.leader_pair}->{lb.target_pair} ({lb.timeframe}) profit=${lb.total_profit:.2f}"
            )
    except Exception as exc:
        logger.debug(f"[QuantAIContext] LeadLagBot lookup skipped: {exc}")

    try:
        arb_bots = (
            db.query(models.ArbitrageBot)
            .filter(models.ArbitrageBot.user_id == user.id)
            .order_by(models.ArbitrageBot.id.desc())
            .limit(3)
            .all()
        )
        for ab in arb_bots:
            if ab.is_active:
                active_bot_count += 1
            bot_lines.append(
                f"ArbBot#{ab.id} [{'active' if ab.is_active else 'inactive'}] {ab.pair} "
                f"{ab.exchange_a}<->{ab.exchange_b} min_spread={ab.min_spread}%"
            )
    except Exception as exc:
        logger.debug(f"[QuantAIContext] ArbitrageBot lookup skipped: {exc}")

    if bot_lines:
        lines.append("[USER BOTS]\n- " + "\n- ".join(bot_lines))
        summary["badges"].append(f"Bots: {active_bot_count} active")

    # 4. Recent Backtests
    try:
        backtests = (
            db.query(models.Backtest)
            .filter(models.Backtest.owner_id == user.id)
            .order_by(models.Backtest.created_at.desc())
            .limit(4)
            .all()
        )
        if backtests:
            bt_lines = []
            for bt in backtests:
                bt_lines.append(
                    f"Backtest#{bt.id} [{bt.status}] {bt.strategy} on {bt.symbol} ({bt.timeframe}): "
                    f"Return={bt.profit_percent or 0:.2f}%, MaxDD={bt.max_drawdown or 0:.2f}%, "
                    f"WinRate={bt.win_rate or 0:.1f}%, Sharpe={bt.sharpe_ratio or 0:.2f}"
                )
            lines.append("[RECENT BACKTESTS]\n- " + "\n- ".join(bt_lines))
            summary["badges"].append(f"Backtests: {len(backtests)}")
    except Exception as exc:
        logger.debug(f"[QuantAIContext] Backtest lookup skipped: {exc}")

    # 5. Active Sentinels & Open Trader Tasks
    try:
        active_sentinels = (
            db.query(models.SentinelAlert)
            .filter(models.SentinelAlert.user_id == user.id, models.SentinelAlert.status == "active")
            .count()
        )
        if active_sentinels > 0:
            lines.append(f"[ACTIVE SENTINEL ALERTS] {active_sentinels} armed alert rules.")
            summary["badges"].append(f"Sentinels: {active_sentinels}")
    except Exception as exc:
        logger.debug(f"[QuantAIContext] Sentinel lookup skipped: {exc}")

    try:
        open_tasks = (
            db.query(models.TraderTask)
            .filter(models.TraderTask.user_id == user.id, models.TraderTask.status != "completed")
            .count()
        )
        if open_tasks > 0:
            lines.append(f"[OPEN TRADER MISSIONS] {open_tasks} pending/in-progress missions in Task Command.")
    except Exception as exc:
        logger.debug(f"[QuantAIContext] TraderTask lookup skipped: {exc}")

    # 6. Forex Bots (if any)
    try:
        from app.forex.models import ForexBot
        forex_bots = (
            db.query(ForexBot)
            .filter(ForexBot.owner_id == user.id)
            .order_by(ForexBot.id.desc())
            .limit(4)
            .all()
        )
        if forex_bots:
            fx_lines = []
            for fb in forex_bots:
                fx_lines.append(
                    f"ForexBot#{fb.id} '{fb.name}' [{fb.status}] {fb.pair} "
                    f"strat={fb.strategy} lot={fb.lot_size} lev={fb.leverage}x "
                    f"pips={fb.total_pips or 0:.1f} PnL=${fb.total_pnl or 0:.2f}"
                )
            lines.append("[FOREX BOTS]\n- " + "\n- ".join(fx_lines))
            summary["badges"].append(f"Forex: {len(forex_bots)}")
    except Exception as exc:
        logger.debug(f"[QuantAIContext] ForexBot lookup skipped: {exc}")

    # 7. Recent ML Training Jobs
    try:
        ml_jobs = (
            db.query(models.ModelTrainingJob)
            .filter(models.ModelTrainingJob.user_id == user.id)
            .order_by(models.ModelTrainingJob.created_at.desc())
            .limit(3)
            .all()
        )
        if ml_jobs:
            ml_lines = []
            for mj in ml_jobs:
                st = mj.status.value if hasattr(mj.status, "value") else str(mj.status)
                ml_lines.append(
                    f"MLJob {mj.algorithm} on {mj.symbol} ({mj.timeframe}, {mj.market_type}) "
                    f"status={st} progress={mj.progress or 0:.0f}%"
                )
            lines.append("[RECENT ML TRAINING JOBS]\n- " + "\n- ".join(ml_lines))
            summary["badges"].append(f"ML Jobs: {len(ml_jobs)}")
    except Exception as exc:
        logger.debug(f"[QuantAIContext] ModelTrainingJob lookup skipped: {exc}")

    return "\n".join(lines), summary


def build_action_cards(
    user: models.User,
    user_message: str,
    assistant_reply: str,
    market_context: Optional[QuantAIMarketContext],
    requested_live_context: bool,
) -> List[Dict[str, Any]]:
    """
    Build safe, non-executing UI handoff action cards relevant to the conversation.
    Never triggers automatic orders or state mutations without explicit user action.
    """
    actions: List[Dict[str, Any]] = []
    combined = f"{user_message}\n{assistant_reply}".lower()
    limits = get_plan_limits(user)
    tier = resolve_user_plan_tier(user)
    symbol = (market_context.symbol if market_context and market_context.symbol else "BTC/USDT")
    timeframe = (market_context.timeframe if market_context and market_context.timeframe else "15m")

    # 1. SaaS Upgrade CTA if Free user requested live context
    if requested_live_context and not limits.quant_ai_live_context_enabled and tier == "free":
        actions.append({
            "type": "upgrade_pro",
            "label": "Unlock Live Portfolio & Bot Context (Pro)",
            "description": "Get 200 AI calls/day, live portfolio/bot diagnostics & model selection.",
            "payload": {"section": "billing"},
        })

    # 2. Strategy -> AI Foundry handoff
    if any(kw in combined for kw in ("strategy", "backtrader", "ema", "rsi", "macd", "vwap", "breakout", "mean reversion", "pine", "code")):
        actions.append({
            "type": "open_foundry",
            "label": "Draft Strategy in AI Foundry",
            "description": f"Prefill strategy generator for {symbol} ({timeframe})",
            "payload": {
                "prompt": f"Build a risk-managed Backtrader strategy for {symbol} on {timeframe} timeframe based on: {user_message[:280]}"
            },
        })

    # 3. Symbol mention -> Open Chart
    sym_match = re.search(r"\b([A-Z]{2,10}/(?:USDT|USD|BTC|ETH|EUR))\b", f"{user_message} {assistant_reply}".upper())
    target_symbol = sym_match.group(1) if sym_match else symbol
    if sym_match or any(kw in combined for kw in ("chart", "support", "resistance", "orderflow", "entry", "trend", "structure")):
        actions.append({
            "type": "open_chart",
            "label": f"Inspect {target_symbol} Chart",
            "description": "Switch global terminal symbol and open Market view",
            "payload": {"symbol": target_symbol, "timeframe": timeframe},
        })

    # 4. Alert / level -> Sentinel Alerts
    if any(kw in combined for kw in ("alert", "sentinel", "break", "trigger", "notify", "price level", "rsi cross")):
        actions.append({
            "type": "open_sentinel",
            "label": "Configure Sentinel Alert",
            "description": f"Set server-side alert rule for {target_symbol}",
            "payload": {"symbol": target_symbol},
        })

    # 5. Backtest critique -> Backtester
    if any(kw in combined for kw in ("backtest", "sharpe", "drawdown", "profit factor", "overfit", "walk-forward")):
        actions.append({
            "type": "open_backtester",
            "label": "Open Backtesting Engine",
            "description": "Validate parameters & stress-test slippage",
            "payload": {},
        })

    # 6. Bots / Risk -> Bot Lab
    if any(kw in combined for kw in ("bot", "grid", "arbitrage", "lead-lag", "stop loss", "leverage", "liquidation")):
        actions.append({
            "type": "open_bots",
            "label": "Inspect Bot Fleet",
            "description": "Review active bots & risk guardrails",
            "payload": {},
        })

    # 7. Checklist / Review / Mission -> Task Command
    if any(kw in combined for kw in ("checklist", "mission", "task", "todo", "action plan", "review")):
        actions.append({
            "type": "open_task_command",
            "label": "Open Task Command",
            "description": "Track trade review & execution missions",
            "payload": {"symbol": target_symbol},
        })

    # Cap to top 3 most relevant cards to keep UI clean
    return actions[:3]

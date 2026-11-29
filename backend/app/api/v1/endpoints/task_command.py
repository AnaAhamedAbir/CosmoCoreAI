"""
Task Command API — Unified SaaS Operations & Persistent Trader Missions
=======================================================================
Zero mock/seed data:
- Persists user-owned TraderTask missions in PostgreSQL.
- Aggregates user-owned live system operations: ML Training Jobs, Backtest tasks,
  active Manual Trade Protection Monitors, and active Trading Bots.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api import deps
from app.core.plans import get_plan_limits, resolve_user_plan_tier
from app.core.quotas import _count_user_active_trader_tasks, check_trader_task_quota
from app.forex.models import ForexBot
from app.models import (
    ArbitrageBot,
    Backtest,
    Bot,
    GridBot,
    LeadLagBot,
    ManualTradeMonitor,
    ModelTrainingJob,
    User,
)
from app.models.trader_task import TraderTask
from app.schemas.task_command import (
    LiveSystemJobOut,
    TaskCommandOverviewOut,
    TaskCommandQuotaOut,
    TaskCommandSummaryOut,
    TraderTaskCreate,
    TraderTaskOut,
    TraderTaskUpdate,
)

router = APIRouter()


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _normalize_ml_status(raw_status: Any) -> str:
    val = raw_status.value if hasattr(raw_status, "value") else str(raw_status or "")
    u = val.strip().upper()
    if u == "RUNNING":
        return "running"
    if u == "PENDING":
        return "pending"
    if u == "PAUSED":
        return "paused"
    if u == "COMPLETED":
        return "completed"
    return "failed"


def _normalize_backtest_status(raw_status: Any) -> str:
    u = str(raw_status or "PENDING").strip().upper()
    if u in ("PROCESSING", "STARTED", "RUNNING", "PROGRESS"):
        return "running"
    if u == "PENDING":
        return "pending"
    if u in ("COMPLETED", "SUCCESS"):
        return "completed"
    return "failed"


def _collect_live_system_jobs(db: Session, user_id: int) -> List[LiveSystemJobOut]:
    jobs: List[LiveSystemJobOut] = []

    # 1. ML Training Jobs (Crypto + Forex)
    ml_rows = (
        db.query(ModelTrainingJob)
        .filter(ModelTrainingJob.user_id == user_id)
        .order_by(ModelTrainingJob.created_at.desc())
        .limit(15)
        .all()
    )
    for j in ml_rows:
        st = _normalize_ml_status(j.status)
        mtype = str(j.market_type or "crypto").lower()
        target_path = "/model-training-studio"
        jobs.append(
            LiveSystemJobOut(
                job_key=f"ml_job:{j.id}",
                source="ml_training",
                ref_id=str(j.id),
                title=f"{j.algorithm} · {j.symbol}",
                subtitle=f"{mtype.upper()} ML Training ({j.timeframe})",
                symbol=j.symbol,
                market_type=mtype,
                status=st,
                progress=round(float(j.progress or 0.0), 1),
                metrics={
                    "timeframe": j.timeframe,
                    "algorithm": j.algorithm,
                    "output_model_id": j.output_model_id,
                    "error": j.error_message,
                },
                can_pause=(mtype != "forex" and st in ("running", "pending")),
                can_resume=(mtype != "forex" and st == "paused"),
                can_cancel=(st in ("running", "pending", "paused")),
                target_path=target_path,
                created_at=j.created_at,
                updated_at=j.updated_at or j.completed_at,
            )
        )

    # 2. Backtests (DB persisted + live Celery progress if running)
    bt_rows = (
        db.query(Backtest)
        .filter(Backtest.owner_id == user_id)
        .order_by(Backtest.created_at.desc())
        .limit(15)
        .all()
    )
    for bt in bt_rows:
        st = _normalize_backtest_status(bt.status)
        progress_val: Optional[float] = 100.0 if st == "completed" else (0.0 if st == "pending" else None)

        if st in ("pending", "running") and bt.task_id:
            try:
                from celery.result import AsyncResult

                res = AsyncResult(bt.task_id)
                if res.state == "PROGRESS" and isinstance(res.info, dict):
                    st = "running"
                    progress_val = float(res.info.get("percent", 0))
                elif res.state == "SUCCESS":
                    st = "completed"
                    progress_val = 100.0
                elif res.state in ("FAILURE", "REVOKED"):
                    st = "failed"
            except Exception:
                pass

        jobs.append(
            LiveSystemJobOut(
                job_key=f"backtest:{bt.task_id or bt.id}",
                source="backtest",
                ref_id=str(bt.task_id or bt.id),
                title=f"{bt.strategy or 'Strategy'} · {bt.symbol or 'Market'}",
                subtitle=f"Backtest ({bt.timeframe or '1h'})",
                symbol=bt.symbol,
                market_type="crypto",
                status=st,
                progress=progress_val,
                metrics={
                    "profit_percent": round(float(bt.profit_percent or 0.0), 2) if bt.profit_percent is not None else None,
                    "max_drawdown": round(float(bt.max_drawdown or 0.0), 2) if bt.max_drawdown is not None else None,
                    "win_rate": round(float(bt.win_rate or 0.0), 1) if bt.win_rate is not None else None,
                    "sharpe_ratio": round(float(bt.sharpe_ratio or 0.0), 2) if bt.sharpe_ratio is not None else None,
                },
                can_pause=False,
                can_resume=False,
                can_cancel=(bool(bt.task_id) and st in ("running", "pending")),
                target_path="/backtester",
                created_at=bt.created_at,
                updated_at=bt.created_at,
            )
        )

    # 3. Active Manual Trade Protection Monitors
    monitor_rows = (
        db.query(ManualTradeMonitor)
        .filter(
            ManualTradeMonitor.user_id == user_id,
            ManualTradeMonitor.status == "active",
        )
        .order_by(ManualTradeMonitor.created_at.desc())
        .limit(15)
        .all()
    )
    for m in monitor_rows:
        kind_label = str(m.kind or "monitor").replace("_", " ").title()
        jobs.append(
            LiveSystemJobOut(
                job_key=f"monitor:{m.monitor_id}",
                source="trade_monitor",
                ref_id=str(m.monitor_id),
                title=f"{kind_label} · {m.symbol}",
                subtitle=f"{str(m.side or '').upper()} {'PERP' if m.is_futures else 'SPOT'} Guard",
                symbol=m.symbol,
                market_type="futures" if m.is_futures else "spot",
                status="active",
                progress=None,
                metrics={
                    "entry_price": m.entry_price,
                    "trigger_price": m.trigger_price,
                    "tp_price": m.tp_price,
                    "amount": m.amount,
                    "breakeven_activated": bool(m.breakeven_activated),
                },
                can_pause=False,
                can_resume=False,
                can_cancel=False,
                target_path="/market",
                created_at=m.created_at,
                updated_at=m.updated_at,
            )
        )

    # 4. Active Trading Bots (Standard, Grid, LeadLag, Arbitrage, Forex)
    for b in (
        db.query(Bot)
        .filter(Bot.owner_id == user_id, Bot.status == "active")
        .all()
    ):
        jobs.append(
            LiveSystemJobOut(
                job_key=f"bot:std:{b.id}",
                source="trading_bot",
                ref_id=str(b.id),
                title=f"{b.name or b.strategy} · {b.market}",
                subtitle=f"{(b.exchange or 'binance').upper()} {'Paper' if b.is_paper_trading else 'Live'} Bot",
                symbol=b.market,
                market_type="crypto",
                status="active",
                progress=None,
                metrics={
                    "pnl": round(float(b.pnl or 0.0), 2),
                    "pnl_percent": round(float(b.pnl_percent or 0.0), 2),
                    "win_rate": round(float(b.win_rate or 0.0), 1),
                    "timeframe": b.timeframe,
                },
                target_path="/bot-lab",
                created_at=b.created_at,
                updated_at=b.updated_at,
            )
        )

    for g in (
        db.query(GridBot)
        .filter(GridBot.user_id == user_id, GridBot.is_active == True)
        .all()
    ):
        jobs.append(
            LiveSystemJobOut(
                job_key=f"bot:grid:{g.id}",
                source="trading_bot",
                ref_id=str(g.id),
                title=f"Grid Bot · {g.pair}",
                subtitle=f"{g.exchange.upper()} {'Paper' if g.is_paper_trading else 'Live'} ({g.grid_count} grids)",
                symbol=g.pair,
                market_type="crypto",
                status="active",
                progress=None,
                metrics={
                    "total_profit": round(float(g.total_profit or 0.0), 2),
                    "cycles": g.current_cycle_count,
                },
                target_path="/grid-bot",
                created_at=g.created_at,
                updated_at=g.updated_at,
            )
        )

    for ll in (
        db.query(LeadLagBot)
        .filter(LeadLagBot.user_id == user_id, LeadLagBot.is_active == True)
        .all()
    ):
        jobs.append(
            LiveSystemJobOut(
                job_key=f"bot:leadlag:{ll.id}",
                source="trading_bot",
                ref_id=str(ll.id),
                title=f"{ll.name or 'Lead-Lag'} · {ll.target_pair}",
                subtitle=f"Leader {ll.leader_pair} -> {ll.target_pair} ({ll.timeframe})",
                symbol=ll.target_pair,
                market_type="crypto",
                status="active",
                progress=None,
                metrics={"total_profit": round(float(ll.total_profit or 0.0), 2)},
                target_path="/lead-lag-bot",
                created_at=ll.created_at,
                updated_at=ll.updated_at,
            )
        )

    for arb in (
        db.query(ArbitrageBot)
        .filter(ArbitrageBot.user_id == user_id, ArbitrageBot.is_active == True)
        .all()
    ):
        jobs.append(
            LiveSystemJobOut(
                job_key=f"bot:arb:{arb.id}",
                source="trading_bot",
                ref_id=str(arb.id),
                title=f"{arb.strategy} · {arb.pair}",
                subtitle=f"{arb.exchange_a.upper()} ↔ {arb.exchange_b.upper()}",
                symbol=arb.pair,
                market_type="crypto",
                status="active",
                progress=None,
                metrics={"min_spread": arb.min_spread, "mode": arb.mode},
                target_path="/arbitrage-bot",
                created_at=arb.created_at,
                updated_at=arb.updated_at,
            )
        )

    for fb in (
        db.query(ForexBot)
        .filter(ForexBot.owner_id == user_id, ForexBot.status == "active")
        .all()
    ):
        jobs.append(
            LiveSystemJobOut(
                job_key=f"bot:forex:{fb.id}",
                source="trading_bot",
                ref_id=str(fb.id),
                title=f"{fb.name or fb.strategy} · {fb.pair}",
                subtitle=f"Forex Bot ({fb.strategy})",
                symbol=fb.pair,
                market_type="forex",
                status="active",
                progress=None,
                metrics={"total_pnl": round(float(fb.total_pnl or 0.0), 2), "total_pips": fb.total_pips},
                target_path="/forex-bot-lab",
                created_at=fb.created_at,
                updated_at=fb.updated_at,
            )
        )

    # Sort running/active/pending/paused operations first, then most recently updated/created
    def _sort_key(item: LiveSystemJobOut):
        is_live = 1 if item.status in ("running", "pending", "paused", "active") else 0
        ts = item.updated_at or item.created_at
        epoch = _ensure_utc(ts).timestamp() if ts else 0.0
        return (is_live, epoch)

    jobs.sort(key=_sort_key, reverse=True)
    return jobs


def _build_summary(missions: List[TraderTask], live_jobs: List[LiveSystemJobOut]) -> TaskCommandSummaryOut:
    now = _utc_now()
    pending = 0
    in_progress = 0
    completed = 0
    overdue = 0

    for m in missions:
        if m.status == "completed":
            completed += 1
        elif m.status == "in_progress":
            in_progress += 1
        else:
            pending += 1

        if m.status != "completed" and m.due_at is not None:
            if _ensure_utc(m.due_at) < now:
                overdue += 1

    total = len(missions)
    rate = round((completed / total) * 100) if total > 0 else 0
    running_jobs = sum(
        1
        for j in live_jobs
        if j.source in ("ml_training", "backtest") and j.status in ("running", "pending", "paused")
    )
    active_bots = sum(1 for j in live_jobs if j.source == "trading_bot" and j.status == "active")
    active_monitors = sum(1 for j in live_jobs if j.source == "trade_monitor" and j.status == "active")

    return TaskCommandSummaryOut(
        total_missions=total,
        pending_missions=pending,
        in_progress_missions=in_progress,
        completed_missions=completed,
        overdue_missions=overdue,
        completion_rate=rate,
        running_jobs_count=running_jobs,
        active_bots_count=active_bots,
        active_monitors_count=active_monitors,
    )


def _get_quota(db: Session, user: User) -> TaskCommandQuotaOut:
    limits = get_plan_limits(user)
    tier = resolve_user_plan_tier(user)
    return TaskCommandQuotaOut(
        plan_tier=tier,
        display_name=limits.display_name,
        active_missions=_count_user_active_trader_tasks(db, user.id),
        max_active_missions=limits.max_trader_tasks,
    )


# ── Overview & Live System Operations ─────────────────────────────────────────

@router.get("/overview", response_model=TaskCommandOverviewOut)
def get_task_command_overview(
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """Single-call hydration for Task Command: DB-backed missions + live system operations."""
    missions = (
        db.query(TraderTask)
        .filter(TraderTask.user_id == current_user.id)
        .order_by(TraderTask.created_at.desc(), TraderTask.id.desc())
        .all()
    )
    live_jobs = _collect_live_system_jobs(db, current_user.id)
    return {
        "missions": missions,
        "live_jobs": live_jobs,
        "summary": _build_summary(missions, live_jobs),
        "quota": _get_quota(db, current_user),
    }


@router.get("/live-jobs", response_model=List[LiveSystemJobOut])
def list_live_system_jobs(
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """Refresh live background ML training, backtests, active trade guards, and bots."""
    return _collect_live_system_jobs(db, current_user.id)


# ── Trader Missions CRUD ──────────────────────────────────────────────────────

@router.post("/missions", response_model=TraderTaskOut, status_code=status.HTTP_201_CREATED)
def create_mission(
    payload: TraderTaskCreate,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    if payload.status != "completed":
        check_trader_task_quota(db, current_user)

    task = TraderTask(
        user_id=current_user.id,
        title=payload.title,
        notes=payload.notes,
        status=payload.status,
        priority=payload.priority,
        category=payload.category,
        linked_symbol=payload.linked_symbol,
        linked_view=payload.linked_view,
        due_at=payload.due_at,
        completed_at=_utc_now() if payload.status == "completed" else None,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    return task


@router.patch("/missions/{task_id}", response_model=TraderTaskOut)
def update_mission(
    task_id: int,
    payload: TraderTaskUpdate,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    task = (
        db.query(TraderTask)
        .filter(TraderTask.id == task_id, TraderTask.user_id == current_user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Mission not found.")

    was_completed = task.status == "completed"
    fields = payload.model_fields_set

    if "title" in fields and payload.title is not None:
        task.title = payload.title
    if "notes" in fields:
        task.notes = payload.notes
    if "priority" in fields and payload.priority is not None:
        task.priority = payload.priority
    if "category" in fields and payload.category is not None:
        task.category = payload.category
    if "linked_symbol" in fields:
        task.linked_symbol = payload.linked_symbol
    if "linked_view" in fields:
        task.linked_view = payload.linked_view
    if "due_at" in fields:
        task.due_at = payload.due_at
    if "status" in fields and payload.status is not None:
        if was_completed and payload.status != "completed":
            check_trader_task_quota(db, current_user)
        task.status = payload.status
        if payload.status == "completed":
            task.completed_at = task.completed_at or _utc_now()
        else:
            task.completed_at = None

    db.commit()
    db.refresh(task)
    return task


@router.delete("/missions/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_mission(
    task_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    task = (
        db.query(TraderTask)
        .filter(TraderTask.id == task_id, TraderTask.user_id == current_user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Mission not found.")
    db.delete(task)
    db.commit()
    return None


@router.delete("/missions", status_code=status.HTTP_200_OK)
def clear_missions(
    completed_only: bool = Query(default=True),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    q = db.query(TraderTask).filter(TraderTask.user_id == current_user.id)
    if completed_only:
        q = q.filter(TraderTask.status == "completed")
    deleted = q.delete()
    db.commit()
    return {"deleted": deleted}

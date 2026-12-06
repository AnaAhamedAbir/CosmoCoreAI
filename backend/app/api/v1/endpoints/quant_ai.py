"""
Quant AI Copilot API Endpoints
==============================
Provides multi-turn, tenant-isolated, quota-gated SaaS AI Copilot endpoints:
  - GET    /status                 -> Plan tier, daily AI quota & configured providers
  - GET    /sessions               -> List saved Copilot sessions for current user
  - GET    /sessions/{session_id}  -> Fetch session transcript & action cards
  - DELETE /sessions/{session_id}  -> Delete a saved session
  - POST   /chat                   -> Non-streaming JSON response
  - POST   /chat/stream            -> SSE streaming response
"""

from __future__ import annotations

from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app import models
from app.api import deps
from app.core.plans import get_plan_limits, resolve_user_plan_tier
from app.core.quotas import (
    _ai_day_key,
    _redis_counter_get,
    check_and_increment_ai_quota,
)
from app.core.rate_limiter import rate_limit_by_ip
from app.models.quant_ai import QuantAIMessage, QuantAISession
from app.schemas.quant_ai import (
    QuantAIChatRequest,
    QuantAIChatResponseOut,
    QuantAISessionDetailOut,
    QuantAISessionOut,
    QuantAIStatusOut,
)
from app.services import quant_ai_service

router = APIRouter()


@router.get("/status", response_model=QuantAIStatusOut)
def get_quant_ai_status(
    current_user: models.User = Depends(deps.get_current_user),
):
    """Return current user's Quant AI SaaS entitlements, daily quota, and providers."""
    limits = get_plan_limits(current_user)
    tier = resolve_user_plan_tier(current_user)
    is_unlimited = bool(getattr(current_user, "is_superuser", False)) or limits.max_ai_calls_per_day is None
    used_today = _redis_counter_get(_ai_day_key(current_user.id))
    remaining = None if is_unlimited or limits.max_ai_calls_per_day is None else max(0, limits.max_ai_calls_per_day - used_today)

    return {
        "plan_tier": tier,
        "display_name": limits.display_name,
        "is_unlimited": is_unlimited,
        "live_context_enabled": limits.quant_ai_live_context_enabled,
        "provider_select_enabled": limits.quant_ai_provider_select_enabled,
        "ai_calls_today": used_today,
        "max_ai_calls_per_day": None if is_unlimited else limits.max_ai_calls_per_day,
        "remaining_today": remaining,
        "providers": quant_ai_service.get_available_providers(),
    }


@router.get("/sessions", response_model=List[QuantAISessionOut])
def list_quant_ai_sessions(
    limit: int = 30,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """List saved Quant AI sessions owned by the current user."""
    quant_ai_service.ensure_quant_ai_tables(db)
    safe_limit = max(1, min(limit, 100))
    return (
        db.query(QuantAISession)
        .filter(QuantAISession.user_id == current_user.id)
        .order_by(QuantAISession.updated_at.desc().nullslast(), QuantAISession.id.desc())
        .limit(safe_limit)
        .all()
    )


@router.get("/sessions/{session_id}", response_model=QuantAISessionDetailOut)
def get_quant_ai_session(
    session_id: int,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Fetch a single Quant AI session and its messages (strict tenant check)."""
    quant_ai_service.ensure_quant_ai_tables(db)
    session = (
        db.query(QuantAISession)
        .filter(QuantAISession.id == session_id, QuantAISession.user_id == current_user.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quant AI session not found.")

    messages = (
        db.query(QuantAIMessage)
        .filter(QuantAIMessage.session_id == session.id, QuantAIMessage.user_id == current_user.id)
        .order_by(QuantAIMessage.id.asc())
        .all()
    )
    return {"session": session, "messages": messages}


@router.delete("/sessions/{session_id}")
def delete_quant_ai_session(
    session_id: int,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Delete a saved Quant AI session owned by the current user."""
    quant_ai_service.ensure_quant_ai_tables(db)
    session = (
        db.query(QuantAISession)
        .filter(QuantAISession.id == session_id, QuantAISession.user_id == current_user.id)
        .first()
    )
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quant AI session not found.")
    db.delete(session)
    db.commit()
    return {"deleted": True, "session_id": session_id}


@router.post(
    "/chat",
    response_model=QuantAIChatResponseOut,
    dependencies=[Depends(rate_limit_by_ip("quant_ai_chat", max_requests=30, window_seconds=60))],
)
async def quant_ai_chat(
    request: QuantAIChatRequest,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Run a non-streaming multi-turn Quant AI Copilot completion."""
    check_and_increment_ai_quota(current_user)
    return await quant_ai_service.run_quant_ai_chat_sync(db, current_user, request)


@router.post(
    "/chat/stream",
    dependencies=[Depends(rate_limit_by_ip("quant_ai_chat", max_requests=30, window_seconds=60))],
)
async def quant_ai_chat_stream(
    request: QuantAIChatRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Stream a multi-turn Quant AI Copilot completion over Server-Sent Events (SSE)."""
    check_and_increment_ai_quota(current_user)
    return StreamingResponse(
        quant_ai_service.stream_quant_ai_chat_managed(current_user, request),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )

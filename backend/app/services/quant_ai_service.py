"""
Quant AI Copilot Service
========================
Multi-turn, tenant-isolated, SSE-streaming quantitative trading Copilot service.
Reuses CosmoQuantAI's hardened multi-provider LLM infrastructure (Gemini, Groq,
OpenAI, DeepSeek) with key rotation, Redis cooldowns, and graceful fallback.
"""

from __future__ import annotations

import asyncio
from contextlib import nullcontext
import json
import logging
import re
from typing import Any, AsyncGenerator, Dict, List, Optional, Tuple

import aiohttp
from sqlalchemy.orm import Session

from app import models
from app.core.config import settings
from app.core.plans import get_plan_limits, resolve_user_plan_tier
from app.db.session import SessionLocal
from app.models.quant_ai import QuantAIMessage, QuantAISession
from app.schemas.quant_ai import QuantAIChatRequest
from app.services import ai_service as ai_mod
from app.services.quant_ai_context_service import (
    build_action_cards,
    build_live_workspace_context,
)

logger = logging.getLogger(__name__)

_TABLES_ENSURED = False
_MAX_HISTORY_TURNS = 12

_PROVIDER_CATALOG = [
    {"id": "gemini", "label": "Gemini 2.5 Flash / Pro", "model": "gemini-2.5-flash"},
    {"id": "groq", "label": "Llama 3.3 70B Versatile (Groq)", "model": "llama-3.3-70b-versatile"},
    {"id": "openai", "label": "GPT-4o (OpenAI)", "model": "gpt-4o"},
    {"id": "deepseek", "label": "DeepSeek Chat", "model": "deepseek-chat"},
]


def ensure_quant_ai_tables(db: Session) -> None:
    """Create quant_ai_* tables lazily with checkfirst=True if migrations haven't run."""
    global _TABLES_ENSURED
    if _TABLES_ENSURED:
        return
    try:
        bind = db.get_bind()
        QuantAISession.__table__.create(bind=bind, checkfirst=True)
        QuantAIMessage.__table__.create(bind=bind, checkfirst=True)
        _TABLES_ENSURED = True
    except Exception as exc:
        logger.debug(f"[QuantAIService] Table checkfirst skipped: {exc}")


def get_available_providers() -> List[Dict[str, Any]]:
    """Return configured status for each supported LLM provider."""
    results: List[Dict[str, Any]] = []
    for item in _PROVIDER_CATALOG:
        pid = item["id"]
        if pid == "gemini":
            configured = bool(getattr(ai_mod, "gemini_clients", None))
        elif pid == "groq":
            keys = getattr(ai_mod, "groq_keys", None) or []
            configured = any(ai_mod._get_key_cooldown_reason("groq", k) is None for k in keys)
        else:
            configured = bool(ai_mod.ai_service.has_usable_provider(pid))
        results.append({**item, "configured": configured})
    return results


def _derive_session_title(message: str, symbol: Optional[str] = None) -> str:
    clean = re.sub(r"\s+", " ", (message or "").strip())
    if not clean:
        return f"Quant Session ({symbol})" if symbol else "Quant Session"
    if len(clean) > 64:
        clean = clean[:61].rstrip() + "..."
    return clean


def _build_system_prompt(workspace_context_block: str, plan_tier: str) -> str:
    return f"""You are **Quant AI**, the institutional quantitative trading copilot inside **CosmoQuantAI**.
You assist traders, quants, and portfolio managers with strategy design, risk management, backtest diagnostics, orderflow interpretation, bot configuration, and navigating CosmoQuantAI modules.

OPERATING RULES:
1. Be concise, structured, and actionable. Use clean Markdown (headings, bullet points, comparison tables, and fenced code blocks where useful).
2. Ground your analysis in the user's LIVE WORKSPACE CONTEXT below whenever provided. Never fabricate account balances, trades, backtest numbers, or indicator values that are not present in context — if data is missing, state clearly what is missing.
3. Enforce strict risk discipline: emphasize position sizing, stop-loss placement, slippage/fee drag, drawdown limits, and paper-trading validation before live capital allocation.
4. Match the user's language naturally (English, Bengali/Bangla, or Banglish if they write in it).
5. You are a read-only analytical copilot: never claim you executed an order or modified a live bot directly. Remind users to verify signals and risk parameters before execution.
6. Active subscriber tier: `{plan_tier.upper()}`.

LIVE WORKSPACE CONTEXT:
{workspace_context_block}
"""


def _select_provider_order(requested_provider: Optional[str]) -> List[str]:
    """Build ordered list of providers to try, starting with requested or default."""
    default_prov = (getattr(settings, "LLM_PROVIDER", "groq") or "groq").strip().lower()
    order: List[str] = []
    for cand in [requested_provider, default_prov, "groq", "gemini", "openai", "deepseek"]:
        if cand and cand in ("gemini", "groq", "openai", "deepseek") and cand not in order:
            order.append(cand)
    return order


async def _stream_openai_compatible(
    api_key: str,
    base_url: str,
    model: str,
    messages: List[Dict[str, str]],
) -> AsyncGenerator[str, None]:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "messages": messages,
        "temperature": 0.4,
        "stream": True,
    }
    timeout = aiohttp.ClientTimeout(total=60, sock_read=30)
    async with aiohttp.ClientSession(timeout=timeout) as session:
        async with session.post(f"{base_url}/chat/completions", headers=headers, json=payload) as resp:
            if resp.status != 200:
                err_body = await resp.text()
                raise RuntimeError(f"API Error {resp.status}: {err_body[:300]}")

            buffer = ""
            async for raw_chunk in resp.content.iter_chunked(1024):
                buffer += raw_chunk.decode("utf-8", errors="replace")
                while "\n" in buffer:
                    line, buffer = buffer.split("\n", 1)
                    line = line.strip()
                    if not line or not line.startswith("data:"):
                        continue
                    data_str = line[5:].strip()
                    if data_str == "[DONE]":
                        return
                    try:
                        parsed = json.loads(data_str)
                        choices = parsed.get("choices") or []
                        if not choices:
                            continue
                        delta = choices[0].get("delta") or {}
                        token = delta.get("content")
                        if token:
                            yield token
                    except json.JSONDecodeError:
                        continue


async def _stream_gemini(
    system_prompt: str,
    history_messages: List[Dict[str, str]],
) -> AsyncGenerator[str, None]:
    clients = getattr(ai_mod, "gemini_clients", None) or []
    if not clients:
        raise RuntimeError("No Gemini API keys configured.")

    models_cascade = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.0-flash-lite"]
    # Format multi-turn transcript cleanly for Gemini
    transcript_parts: List[str] = []
    for msg in history_messages:
        role_label = "USER" if msg["role"] == "user" else "ASSISTANT"
        transcript_parts.append(f"{role_label}: {msg['content']}")
    full_prompt = f"{system_prompt}\n\nCONVERSATION:\n" + "\n\n".join(transcript_parts) + "\n\nASSISTANT:"

    last_err: Optional[Exception] = None
    for client_idx, client in enumerate(clients):
        for model_name in models_cascade:
            try:
                loop = asyncio.get_running_loop()
                queue: asyncio.Queue[Tuple[str, Any]] = asyncio.Queue()

                def _worker(c=client, m=model_name):
                    try:
                        if hasattr(c.models, "generate_content_stream"):
                            for chunk in c.models.generate_content_stream(model=m, contents=full_prompt):
                                txt = getattr(chunk, "text", None)
                                if txt:
                                    loop.call_soon_threadsafe(queue.put_nowait, ("chunk", txt))
                        else:
                            resp = c.models.generate_content(model=m, contents=full_prompt)
                            txt = getattr(resp, "text", None)
                            if txt:
                                loop.call_soon_threadsafe(queue.put_nowait, ("chunk", txt))
                        loop.call_soon_threadsafe(queue.put_nowait, ("done", None))
                    except Exception as exc:
                        loop.call_soon_threadsafe(queue.put_nowait, ("err", exc))

                fut = loop.run_in_executor(None, _worker)
                emitted_any = False
                while True:
                    kind, val = await queue.get()
                    if kind == "chunk":
                        emitted_any = True
                        yield val
                    elif kind == "done":
                        await fut
                        return
                    elif kind == "err":
                        await fut
                        raise val
            except Exception as exc:
                last_err = exc
                err_s = str(exc)
                if emitted_any:
                    return
                if "429" in err_s or "RESOURCE_EXHAUSTED" in err_s:
                    logger.warning(f"[QuantAIService] Gemini quota hit on key={client_idx+1} model={model_name}")
                    continue
                logger.warning(f"[QuantAIService] Gemini error on key={client_idx+1} model={model_name}: {type(exc).__name__}")
                continue
    if last_err:
        raise last_err


async def _stream_from_provider(
    provider_id: str,
    system_prompt: str,
    history_messages: List[Dict[str, str]],
) -> AsyncGenerator[str, None]:
    openai_messages = [{"role": "system", "content": system_prompt}, *history_messages]

    if provider_id == "groq":
        keys = getattr(ai_mod, "groq_keys", None) or []
        usable = [k for k in keys if ai_mod._get_key_cooldown_reason("groq", k) is None]
        if not usable:
            raise RuntimeError("No usable Groq API keys available.")
        last_err: Optional[Exception] = None
        for k in usable:
            emitted = False
            try:
                async for tok in _stream_openai_compatible(
                    k,
                    "https://api.groq.com/openai/v1",
                    "llama-3.3-70b-versatile",
                    openai_messages,
                ):
                    emitted = True
                    yield tok
                return
            except Exception as exc:
                last_err = exc
                status_code, short_reason = ai_mod._extract_concise_api_reason(str(exc))
                if status_code in (401, 403):
                    ai_mod._set_key_cooldown("groq", k, ai_mod.AUTH_COOLDOWN_SEC, short_reason)
                elif status_code == 429:
                    ai_mod._set_key_cooldown("groq", k, ai_mod.RATE_LIMIT_COOLDOWN_SEC, short_reason)
                if emitted:
                    return
                continue
        if last_err:
            raise last_err

    elif provider_id == "gemini":
        async for tok in _stream_gemini(system_prompt, history_messages):
            yield tok
        return

    elif provider_id == "openai":
        okey = getattr(settings, "OPENAI_API_KEY", None)
        if not ai_mod._is_usable_api_key(okey) or ai_mod._get_key_cooldown_reason("openai", okey):
            raise RuntimeError("OpenAI key unavailable.")
        try:
            async for tok in _stream_openai_compatible(okey, settings.OPENAI_BASE_URL, "gpt-4o", openai_messages):
                yield tok
        except Exception as exc:
            sc, rsn = ai_mod._extract_concise_api_reason(str(exc))
            if sc in (401, 403):
                ai_mod._set_key_cooldown("openai", okey, ai_mod.AUTH_COOLDOWN_SEC, rsn)
            raise

    elif provider_id == "deepseek":
        dkey = getattr(settings, "DEEPSEEK_API_KEY", None)
        if not ai_mod._is_usable_api_key(dkey) or ai_mod._get_key_cooldown_reason("deepseek", dkey):
            raise RuntimeError("DeepSeek key unavailable.")
        try:
            async for tok in _stream_openai_compatible(dkey, settings.DEEPSEEK_BASE_URL, "deepseek-chat", openai_messages):
                yield tok
        except Exception as exc:
            sc, rsn = ai_mod._extract_concise_api_reason(str(exc))
            if sc in (401, 403):
                ai_mod._set_key_cooldown("deepseek", dkey, ai_mod.AUTH_COOLDOWN_SEC, rsn)
            raise
    else:
        raise RuntimeError(f"Unsupported provider: {provider_id}")


def _build_offline_quant_fallback(
    user_message: str,
    workspace_context_block: str,
) -> str:
    """Deterministic safe fallback when all external LLM keys are missing/exhausted."""
    return (
        "### Quant AI Offline Diagnostic Mode\n\n"
        "All external LLM providers are currently unavailable or rate-limited on the server. "
        "Here is your verified active workspace snapshot:\n\n"
        f"```text\n{workspace_context_block}\n```\n\n"
        "**Next Steps:**\n"
        "- Verify `GROQ_API_KEY` or `GEMINI_API_KEY` in your backend `.env` configuration.\n"
        "- You can still use **AI Foundry**, **Backtesting Engine**, and **Sentinel Alerts** directly from the sidebar.\n\n"
        f"*Original query:* `{user_message[:200]}`"
    )


def get_or_create_session(
    db: Session,
    user: models.User,
    request: QuantAIChatRequest,
) -> QuantAISession:
    ensure_quant_ai_tables(db)
    ctx = request.market_context
    symbol = ctx.symbol if ctx else None
    exchange = ctx.exchange if ctx else None
    timeframe = ctx.timeframe if ctx else None
    view_ctx = ctx.current_view if ctx else "Dashboard"

    if request.session_id is not None:
        session = (
            db.query(QuantAISession)
            .filter(
                QuantAISession.id == request.session_id,
                QuantAISession.user_id == user.id,
            )
            .first()
        )
        if session:
            session.view_context = view_ctx or session.view_context
            session.symbol = symbol or session.symbol
            session.exchange = exchange or session.exchange
            session.timeframe = timeframe or session.timeframe
            db.flush()
            return session

    session = QuantAISession(
        user_id=user.id,
        title=_derive_session_title(request.message, symbol=symbol),
        view_context=view_ctx,
        symbol=symbol,
        exchange=exchange,
        timeframe=timeframe,
    )
    db.add(session)
    db.flush()
    return session


def _load_recent_history(db: Session, session_id: int) -> List[Dict[str, str]]:
    rows = (
        db.query(QuantAIMessage)
        .filter(QuantAIMessage.session_id == session_id)
        .order_by(QuantAIMessage.id.desc())
        .limit(_MAX_HISTORY_TURNS)
        .all()
    )
    rows.reverse()
    return [
        {"role": "assistant" if r.role == "assistant" else "user", "content": r.content}
        for r in rows
        if r.content
    ]


def _format_sse(event: str, payload: Dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, default=str)}\n\n"


def _serialize_session(session: QuantAISession) -> Dict[str, Any]:
    return {
        "id": session.id,
        "title": session.title,
        "view_context": session.view_context,
        "symbol": session.symbol,
        "exchange": session.exchange,
        "timeframe": session.timeframe,
        "provider_used": session.provider_used,
        "created_at": session.created_at.isoformat() if session.created_at else None,
        "updated_at": session.updated_at.isoformat() if session.updated_at else None,
    }


def _serialize_message(msg: QuantAIMessage) -> Dict[str, Any]:
    return {
        "id": msg.id,
        "session_id": msg.session_id,
        "role": msg.role,
        "content": msg.content,
        "provider_used": msg.provider_used,
        "context_summary": msg.context_summary or {},
        "actions": msg.actions or [],
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
    }


async def _execute_quant_ai_stream(
    user: models.User,
    request: QuantAIChatRequest,
    external_db: Optional[Session] = None,
) -> AsyncGenerator[str, None]:
    """
    Shared SSE stream pipeline. When `external_db` is None, opens short-lived
    `SessionLocal()` transactions before and after the LLM stream so DB pool
    connections are never held across slow external network calls.
    """
    limits = get_plan_limits(user)
    tier = resolve_user_plan_tier(user)
    user_id = int(user.id)

    requested_provider = request.provider if limits.quant_ai_provider_select_enabled else None
    allow_live_context = bool(request.include_live_context and limits.quant_ai_live_context_enabled)

    def _open_db():
        return nullcontext(external_db) if external_db is not None else SessionLocal()

    with _open_db() as db:
        session = get_or_create_session(db, user, request)
        history = _load_recent_history(db, session.id)
        history.append({"role": "user", "content": request.message})

        workspace_context_block, context_summary = build_live_workspace_context(
            db=db,
            user=user,
            market_context=request.market_context,
            allow_live_account_data=allow_live_context,
        )
        system_prompt = _build_system_prompt(workspace_context_block, tier)

        user_msg = QuantAIMessage(
            session_id=session.id,
            user_id=user_id,
            role="user",
            content=request.message,
            context_summary=context_summary,
            actions=[],
        )
        db.add(user_msg)
        db.commit()
        db.refresh(session)
        db.refresh(user_msg)

        session_id = session.id
        user_msg_id = user_msg.id
        session_snapshot = _serialize_session(session)

    yield _format_sse(
        "meta",
        {
            "session": session_snapshot,
            "user_message_id": user_msg_id,
            "context_summary": context_summary,
            "live_context_enabled": allow_live_context,
            "plan_tier": tier,
        },
    )

    chunks: List[str] = []
    provider_used: Optional[str] = None

    for candidate in _select_provider_order(requested_provider):
        emitted_this_provider = False
        try:
            async for token in _stream_from_provider(candidate, system_prompt, history):
                if token:
                    emitted_this_provider = True
                    chunks.append(token)
                    yield _format_sse("delta", {"text": token, "provider": candidate})
            if emitted_this_provider:
                provider_used = candidate
                break
        except Exception as exc:
            logger.warning(f"[QuantAIService] Provider '{candidate}' failed: {exc}")
            if emitted_this_provider:
                provider_used = candidate
                break
            continue

    full_reply = "".join(chunks).strip()
    if not full_reply:
        provider_used = "fallback"
        full_reply = _build_offline_quant_fallback(request.message, workspace_context_block)
        yield _format_sse("delta", {"text": full_reply, "provider": "fallback"})

    actions = build_action_cards(
        user=user,
        user_message=request.message,
        assistant_reply=full_reply,
        market_context=request.market_context,
        requested_live_context=request.include_live_context,
    )

    with _open_db() as db:
        sess_row = db.query(QuantAISession).filter(QuantAISession.id == session_id).first()
        if sess_row:
            sess_row.provider_used = provider_used
        assistant_msg = QuantAIMessage(
            session_id=session_id,
            user_id=user_id,
            role="assistant",
            content=full_reply,
            provider_used=provider_used,
            context_summary=context_summary,
            actions=actions,
        )
        db.add(assistant_msg)
        db.commit()
        db.refresh(assistant_msg)
        if sess_row:
            db.refresh(sess_row)

        done_session = _serialize_session(sess_row) if sess_row else {**session_snapshot, "provider_used": provider_used}
        done_msg = _serialize_message(assistant_msg)

    yield _format_sse("done", {"session": done_session, "assistant_message": done_msg})


async def stream_quant_ai_chat_managed(
    user: models.User,
    request: QuantAIChatRequest,
) -> AsyncGenerator[str, None]:
    """Lifecycle-safe SSE generator for FastAPI StreamingResponse."""
    async for evt in _execute_quant_ai_stream(user, request, external_db=None):
        yield evt


async def stream_quant_ai_chat(
    db: Session,
    user: models.User,
    request: QuantAIChatRequest,
) -> AsyncGenerator[str, None]:
    """Stream using a caller-supplied DB Session (for sync callers and unit tests)."""
    async for evt in _execute_quant_ai_stream(user, request, external_db=db):
        yield evt


async def run_quant_ai_chat_sync(
    db: Session,
    user: models.User,
    request: QuantAIChatRequest,
) -> Dict[str, Any]:
    """Non-streaming wrapper returning final persisted session, user & assistant messages."""
    final_payload: Dict[str, Any] = {}
    user_msg_id: Optional[int] = None
    async for raw_evt in stream_quant_ai_chat(db, user, request):
        if raw_evt.startswith("event: meta"):
            data_line = raw_evt.split("data: ", 1)[1].strip()
            meta = json.loads(data_line)
            user_msg_id = meta.get("user_message_id")
        elif raw_evt.startswith("event: done"):
            data_line = raw_evt.split("data: ", 1)[1].strip()
            final_payload = json.loads(data_line)

    user_msg = db.query(QuantAIMessage).filter(QuantAIMessage.id == user_msg_id).first() if user_msg_id else None
    return {
        "session": final_payload.get("session"),
        "user_message": {
            "id": user_msg.id,
            "session_id": user_msg.session_id,
            "role": "user",
            "content": user_msg.content,
            "provider_used": None,
            "context_summary": user_msg.context_summary or {},
            "actions": [],
            "created_at": user_msg.created_at,
        } if user_msg else None,
        "assistant_message": final_payload.get("assistant_message"),
    }

"""
AI Foundry Service
==================
Orchestrates live AI Backtrader strategy code generation, AST validation,
user-scoped strategy persistence, and real Knowledge Context file analysis.
"""

from datetime import datetime, timezone
import json
import logging
import os
import re
from typing import Any, Dict, List, Optional

import pandas as pd

from app.core.storage_isolation import (
    ensure_within_directory,
    get_user_scoped_dir,
    sanitize_filename,
    sanitize_identifier,
)
from app.services import ai_service as ai_service_module
from app.services.ai_service import ai_service
from app.services.strategy_ast_validator import ValidationResult, validate_strategy_ast

logger = logging.getLogger(__name__)

CUSTOM_STRATEGIES_DIR = "app/strategies/custom"
MAX_KNOWLEDGE_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_KNOWLEDGE_EXTS = (".csv", ".txt", ".md")

_PROVIDER_CATALOG = [
    {"id": "gemini", "label": "Gemini 2.5 Flash / Pro (Google)", "model": "gemini-2.5"},
    {"id": "groq", "label": "Llama 3.3 70B Versatile (Groq)", "model": "llama-3.3-70b-versatile"},
    {"id": "openai", "label": "GPT-4o (OpenAI)", "model": "gpt-4o"},
    {"id": "deepseek", "label": "DeepSeek Chat (DeepSeek)", "model": "deepseek-chat"},
]

_SYSTEM_INSTRUCTION = """You are an expert quantitative trading developer writing production Python strategies for the 'backtrader' library inside CosmoQuantAI.

STRICT OUTPUT RULES:
1. Output ONLY raw executable Python code. Do NOT wrap output in markdown fences (no ```python or ```), and do NOT include prose explanations outside Python comments.
2. You MUST import and inherit from BaseStrategy:
   import backtrader as bt
   from app.strategies.base_strategy import BaseStrategy
3. Define tunable numeric parameters BOTH in a '# @params ... # @params_end' JSON comment block at the top AND inside the class 'params = (...)' tuple:
   # @params
   # {
   #   "short_period": { "type": "number", "label": "Short Period", "default": 10, "min": 2, "max": 50, "step": 1 },
   #   "long_period": { "type": "number", "label": "Long Period", "default": 30, "min": 15, "max": 200, "step": 1 }
   # }
   # @params_end
4. Inside the class:
   - Include a tuple 'params = (('short_period', 10), ('long_period', 30))' (do NOT redefine stop_loss/take_profit/trailing_stop; BaseStrategy already provides them).
   - Call 'super().__init__()' on the first line of 'def __init__(self):'.
   - Instantiate ALL Backtrader indicators inside '__init__()' — NEVER inside 'next()'.
   - Implement 'def next(self):' checking 'if self.order: return' and placing orders with 'self.buy()' / 'self.close()' / 'self.sell()'.
5. SANDBOX RULES: Only import from: backtrader, math, numpy, pandas, datetime, typing, collections, statistics, or app.strategies.base_strategy. Never use os, sys, subprocess, open(), eval(), exec(), or network calls.
"""


def _strip_code_fences(raw: str) -> str:
    text = (raw or "").strip()
    fence_match = re.search(r"```(?:python|py)?\s*\n([\s\S]*?)```", text, re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if len(lines) >= 2 and lines[-1].strip() == "```":
            return "\n".join(lines[1:-1]).strip()
    return text


def _is_ai_error_or_fallback(raw: str) -> bool:
    if not raw or not isinstance(raw, str):
        return True
    stripped = raw.strip()
    if stripped.startswith(("❌", "API Error ", "Connection Error:")):
        return True
    if "(AI Unavailable, using heuristics)" in stripped:
        return True
    if "class " not in stripped and "def next" not in stripped:
        return True
    return False


def _is_provider_configured(provider_id: str) -> bool:
    pid = (provider_id or "").lower()
    if pid == "gemini":
        return bool(getattr(ai_service_module, "gemini_clients", None))
    if pid == "groq":
        keys = getattr(ai_service_module, "groq_keys", None) or []
        return any(ai_service_module._get_key_cooldown_reason("groq", k) is None for k in keys)
    if pid in ("openai", "deepseek"):
        return bool(ai_service.has_usable_provider(pid))
    return False


def get_available_providers() -> List[Dict[str, Any]]:
    providers: List[Dict[str, Any]] = []
    for entry in _PROVIDER_CATALOG:
        providers.append({
            **entry,
            "available": _is_provider_configured(entry["id"]),
        })
    return providers


def _get_user_strategy_dir(user_id: int) -> str:
    user_dir = get_user_scoped_dir(CUSTOM_STRATEGIES_DIR, user_id, create=True)
    init_path = os.path.join(user_dir, "__init__.py")
    if not os.path.exists(init_path):
        try:
            with open(init_path, "w", encoding="utf-8") as f:
                f.write("# User custom strategies package\n")
        except OSError:
            pass
    return user_dir


def _get_user_knowledge_dir(user_id: int) -> str:
    user_dir = _get_user_strategy_dir(user_id)
    knowledge_dir = ensure_within_directory(user_dir, os.path.join(user_dir, "knowledge"))
    os.makedirs(knowledge_dir, exist_ok=True)
    return knowledge_dir


def _summarize_knowledge_file(file_path: str, filename: str) -> Dict[str, Any]:
    stat = os.stat(file_path)
    ext = os.path.splitext(filename)[1].lower()
    summary: Dict[str, Any] = {
        "filename": filename,
        "size_bytes": stat.st_size,
        "updated_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
        "kind": "csv" if ext == ".csv" else "notes",
        "summary": "",
        "rows": None,
        "columns": [],
    }

    if ext == ".csv":
        try:
            df = pd.read_csv(file_path, nrows=5000)
            df.columns = [str(c).strip() for c in df.columns]
            summary["rows"] = int(len(df))
            summary["columns"] = list(df.columns)
            parts = [f"{len(df)} rows", f"columns: {', '.join(df.columns[:10])}"]
            lower_cols = {c.lower(): c for c in df.columns}
            date_col = lower_cols.get("datetime") or lower_cols.get("date") or lower_cols.get("timestamp")
            if date_col and not df.empty:
                parts.append(f"range: {df[date_col].iloc[0]} -> {df[date_col].iloc[-1]}")
            close_col = lower_cols.get("close")
            if close_col and pd.api.types.is_numeric_dtype(df[close_col]) and not df[close_col].dropna().empty:
                c_series = df[close_col].dropna()
                parts.append(
                    f"close min={c_series.min():.4g}, max={c_series.max():.4g}, mean={c_series.mean():.4g}"
                )
            summary["summary"] = " | ".join(parts)
        except Exception as exc:
            summary["summary"] = f"CSV unreadable: {exc}"
    else:
        try:
            with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                snippet = f.read(600).strip().replace("\n", " ")
            summary["summary"] = snippet[:220] + ("..." if len(snippet) > 220 else "")
        except Exception as exc:
            summary["summary"] = f"Text unreadable: {exc}"

    return summary


def list_knowledge_files(user_id: int) -> List[Dict[str, Any]]:
    knowledge_dir = _get_user_knowledge_dir(user_id)
    items: List[Dict[str, Any]] = []
    for fname in sorted(os.listdir(knowledge_dir)):
        if not fname.lower().endswith(ALLOWED_KNOWLEDGE_EXTS):
            continue
        full_path = ensure_within_directory(knowledge_dir, os.path.join(knowledge_dir, fname))
        if os.path.isfile(full_path):
            items.append(_summarize_knowledge_file(full_path, fname))
    return items


def save_knowledge_file(user_id: int, raw_filename: str, content: bytes) -> Dict[str, Any]:
    if len(content) > MAX_KNOWLEDGE_BYTES:
        raise ValueError("Knowledge file exceeds 5 MB limit.")
    if not content:
        raise ValueError("Uploaded file is empty.")

    safe_name = sanitize_filename(raw_filename, allowed_extensions=ALLOWED_KNOWLEDGE_EXTS)
    knowledge_dir = _get_user_knowledge_dir(user_id)
    target_path = ensure_within_directory(knowledge_dir, os.path.join(knowledge_dir, safe_name))
    with open(target_path, "wb") as f:
        f.write(content)
    return _summarize_knowledge_file(target_path, safe_name)


def delete_knowledge_file(user_id: int, raw_filename: str) -> None:
    safe_name = sanitize_filename(raw_filename, allowed_extensions=ALLOWED_KNOWLEDGE_EXTS)
    knowledge_dir = _get_user_knowledge_dir(user_id)
    target_path = ensure_within_directory(knowledge_dir, os.path.join(knowledge_dir, safe_name))
    if not os.path.exists(target_path):
        raise FileNotFoundError(f"Knowledge file '{safe_name}' not found.")
    os.remove(target_path)


def build_knowledge_prompt_context(user_id: int, filenames: List[str]) -> str:
    if not filenames:
        return ""
    knowledge_dir = _get_user_knowledge_dir(user_id)
    sections: List[str] = []
    for raw_name in filenames[:5]:
        try:
            safe_name = sanitize_filename(raw_name, allowed_extensions=ALLOWED_KNOWLEDGE_EXTS)
            fpath = ensure_within_directory(knowledge_dir, os.path.join(knowledge_dir, safe_name))
            if not os.path.isfile(fpath):
                continue
            info = _summarize_knowledge_file(fpath, safe_name)
            if info["kind"] == "csv":
                df = pd.read_csv(fpath, nrows=200)
                sample_csv = df.head(8).to_csv(index=False)
                sections.append(
                    f"[Reference Dataset: {safe_name}]\nSummary: {info['summary']}\nSample Rows:\n{sample_csv}"
                )
            else:
                with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                    text_body = f.read(3000)
                sections.append(f"[Reference Strategy Notes: {safe_name}]\n{text_body}")
        except Exception as exc:
            logger.warning(f"[AIFoundry] Skipping knowledge file {raw_name}: {exc}")
    return "\n\n".join(sections)


async def generate_foundry_strategy(
    user_id: int,
    prompt: str,
    provider: Optional[str] = None,
    knowledge_files: Optional[List[str]] = None,
) -> Dict[str, Any]:
    requested_provider = provider if provider and provider != "auto" else None
    if requested_provider and not _is_provider_configured(requested_provider):
        raise RuntimeError(
            f"Requested AI provider '{requested_provider}' is not configured or temporarily unavailable on the server."
        )
    if not requested_provider and not any(_is_provider_configured(p["id"]) for p in _PROVIDER_CATALOG):
        raise RuntimeError(
            "No live AI provider API keys (Gemini, Groq, OpenAI, or DeepSeek) are currently configured on the server."
        )

    context_block = build_knowledge_prompt_context(user_id, knowledge_files or [])
    user_message = f"Strategy Specification:\n{prompt.strip()}"
    if context_block:
        user_message += f"\n\nIncorporate insights from these user-provided reference files:\n{context_block}"

    raw_response = await ai_service._route_request(
        _SYSTEM_INSTRUCTION,
        user_message,
        provider=requested_provider,
    )

    if _is_ai_error_or_fallback(raw_response):
        raise RuntimeError(
            f"AI generation failed or provider is rate-limited: {str(raw_response)[:240]}"
        )

    code = _strip_code_fences(raw_response)
    validation = validate_strategy_ast(code)

    # Attempt one automatic repair pass if the LLM produced minor syntax or structure issues
    if not validation.valid:
        repair_prompt = (
            "The Backtrader strategy code you generated failed static AST validation with these errors:\n"
            + "\n".join(f"- {err}" for err in validation.errors)
            + "\n\nFix ALL errors and return ONLY the corrected executable Python code:\n\n"
            + code
        )
        repaired_raw = await ai_service._route_request(
            _SYSTEM_INSTRUCTION,
            repair_prompt,
            provider=requested_provider,
        )
        if not _is_ai_error_or_fallback(repaired_raw):
            repaired_code = _strip_code_fences(repaired_raw)
            repaired_validation = validate_strategy_ast(repaired_code)
            if repaired_validation.valid or len(repaired_validation.errors) < len(validation.errors):
                code = repaired_code
                validation = repaired_validation

    provider_used = requested_provider or ai_service._get_provider(None)
    return {
        "code": code,
        "validation": validation.to_dict(),
        "class_name": validation.class_name,
        "inferred_params": validation.inferred_params,
        "provider_used": provider_used,
    }


def _clean_strategy_stem(name: str) -> str:
    raw = (name or "").strip().removesuffix(".py")
    cleaned = sanitize_identifier(raw)
    if cleaned[0].isdigit():
        cleaned = f"Strategy_{cleaned}"
    return cleaned


def save_user_strategy(
    user_id: int,
    name: str,
    code: str,
    prompt: Optional[str] = None,
    provider: Optional[str] = None,
    default_symbol: Optional[str] = None,
    default_timeframe: Optional[str] = None,
) -> Dict[str, Any]:
    validation: ValidationResult = validate_strategy_ast(code)
    if not validation.valid:
        raise ValueError("; ".join(validation.errors))

    safe_stem = _clean_strategy_stem(name)
    user_dir = _get_user_strategy_dir(user_id)

    py_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_stem}.py"))
    meta_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_stem}.foundry.json"))

    with open(py_path, "w", encoding="utf-8") as f:
        f.write(code.rstrip() + "\n")

    now_iso = datetime.now(timezone.utc).isoformat()
    meta = {
        "name": safe_stem,
        "filename": f"{safe_stem}.py",
        "class_name": validation.class_name,
        "prompt": prompt or "",
        "provider": provider or "",
        "default_symbol": default_symbol or "BTC/USDT",
        "default_timeframe": default_timeframe or "1h",
        "inferred_params": validation.inferred_params,
        "updated_at": now_iso,
    }
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)

    return {
        **meta,
        "validation": validation.to_dict(),
    }


def list_user_strategies(user_id: int) -> List[Dict[str, Any]]:
    user_dir = _get_user_strategy_dir(user_id)
    strategies: List[Dict[str, Any]] = []

    for fname in sorted(os.listdir(user_dir)):
        if not fname.endswith(".py") or fname == "__init__.py":
            continue
        stem = fname[:-3]
        py_path = ensure_within_directory(user_dir, os.path.join(user_dir, fname))
        meta_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{stem}.foundry.json"))
        stat = os.stat(py_path)

        meta: Dict[str, Any] = {}
        if os.path.isfile(meta_path):
            try:
                with open(meta_path, "r", encoding="utf-8") as f:
                    meta = json.load(f)
            except Exception:
                meta = {}

        if "inferred_params" not in meta or "class_name" not in meta:
            try:
                with open(py_path, "r", encoding="utf-8", errors="ignore") as f:
                    v = validate_strategy_ast(f.read())
                meta.setdefault("class_name", v.class_name)
                meta.setdefault("inferred_params", v.inferred_params)
            except Exception:
                pass

        strategies.append({
            "name": stem,
            "filename": fname,
            "class_name": meta.get("class_name"),
            "prompt": meta.get("prompt", ""),
            "provider": meta.get("provider", ""),
            "default_symbol": meta.get("default_symbol", "BTC/USDT"),
            "default_timeframe": meta.get("default_timeframe", "1h"),
            "inferred_params": meta.get("inferred_params", {}),
            "updated_at": meta.get(
                "updated_at",
                datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
            ),
        })

    strategies.sort(key=lambda item: item.get("updated_at") or "", reverse=True)
    return strategies


def get_user_strategy(user_id: int, name: str) -> Dict[str, Any]:
    safe_stem = _clean_strategy_stem(name)
    user_dir = _get_user_strategy_dir(user_id)
    py_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_stem}.py"))
    if not os.path.isfile(py_path):
        raise FileNotFoundError(f"Strategy '{safe_stem}' not found.")

    with open(py_path, "r", encoding="utf-8", errors="ignore") as f:
        code = f.read()

    meta_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_stem}.foundry.json"))
    meta: Dict[str, Any] = {}
    if os.path.isfile(meta_path):
        try:
            with open(meta_path, "r", encoding="utf-8") as f:
                meta = json.load(f)
        except Exception:
            meta = {}

    validation = validate_strategy_ast(code)
    return {
        "name": safe_stem,
        "filename": f"{safe_stem}.py",
        "code": code,
        "class_name": validation.class_name,
        "inferred_params": validation.inferred_params,
        "validation": validation.to_dict(),
        "prompt": meta.get("prompt", ""),
        "provider": meta.get("provider", ""),
        "default_symbol": meta.get("default_symbol", "BTC/USDT"),
        "default_timeframe": meta.get("default_timeframe", "1h"),
        "updated_at": meta.get("updated_at"),
    }


def delete_user_strategy(user_id: int, name: str) -> None:
    safe_stem = _clean_strategy_stem(name)
    user_dir = _get_user_strategy_dir(user_id)
    py_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_stem}.py"))
    meta_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_stem}.foundry.json"))
    if not os.path.isfile(py_path):
        raise FileNotFoundError(f"Strategy '{safe_stem}' not found.")
    os.remove(py_path)
    if os.path.isfile(meta_path):
        os.remove(meta_path)

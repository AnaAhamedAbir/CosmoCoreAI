"""
Fail-Closed Client for the Isolated Strategy Sandbox Microservice
=================================================================
Routes 100% of untrusted/user custom Python strategy execution away from the
FastAPI backend & Celery worker processes into `cosmo_strategy_sandbox`
(internal no-internet Docker network, non-root, read-only rootfs, rlimits).

Security invariant:
  NEVER falls back to in-process `exec_module()`. If the sandbox container is
  unreachable, execution fails closed with a clear error message.
  Only explicit `SANDBOX_MODE=local_subprocess` (for standalone unit tests
  outside Docker) executes locally — and STILL inside the isolated child
  subprocess runner (`sandbox/runner.py`), never in-process.
"""

import logging
import os
import sys
from pathlib import Path
from typing import Any, Dict, Optional

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)


def _fail_closed_error(msg: str) -> Dict[str, Any]:
    return {
        "status": "error",
        "error": msg,
        "message": msg,
        "sandboxed": True,
    }


def _find_local_sandbox_dir() -> Optional[Path]:
    # Walk upwards from backend/app/services/sandbox_client.py to repo root /sandbox
    here = Path(__file__).resolve()
    for parent in (here.parents[3], here.parents[2], Path("/sandbox")):
        cand = parent / "sandbox" if parent.name != "sandbox" else parent
        if (cand / "runner.py").is_file():
            return cand
    return None


class SandboxClient:
    def __init__(
        self,
        base_url: Optional[str] = None,
        mode: Optional[str] = None,
        internal_token: Optional[str] = None,
    ):
        self._explicit_url = base_url
        self._explicit_mode = mode
        self._explicit_token = internal_token

    @property
    def mode(self) -> str:
        raw = self._explicit_mode or os.getenv("SANDBOX_MODE") or getattr(settings, "SANDBOX_MODE", "http")
        return str(raw or "http").strip().lower()

    @property
    def base_url(self) -> str:
        raw = (
            self._explicit_url
            or os.getenv("STRATEGY_SANDBOX_URL")
            or getattr(settings, "STRATEGY_SANDBOX_URL", "http://strategy_sandbox:8090")
        )
        return str(raw or "http://strategy_sandbox:8090").rstrip("/")

    @property
    def internal_token(self) -> str:
        raw = (
            self._explicit_token
            if self._explicit_token is not None
            else (os.getenv("SANDBOX_INTERNAL_TOKEN") or getattr(settings, "SANDBOX_INTERNAL_TOKEN", "") or "")
        )
        return str(raw).strip()

    def execute(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """
        Execute a custom Python strategy inside the isolated sandbox.
        Always returns a sanitized dict with `sandboxed: True`.
        """
        if self.mode == "local_subprocess":
            sandbox_dir = _find_local_sandbox_dir()
            if not sandbox_dir:
                return _fail_closed_error(
                    "Local sandbox runner not found; custom Python execution blocked (fail-closed)."
                )
            sdir_str = str(sandbox_dir)
            if sdir_str not in sys.path:
                sys.path.insert(0, sdir_str)
            from runner import execute_in_subprocess  # type: ignore

            res = execute_in_subprocess(payload)
            if isinstance(res, dict):
                res.setdefault("sandboxed", True)
                return res
            return _fail_closed_error("Sandbox subprocess returned invalid response.")

        # Production default: HTTP call to isolated `cosmo_strategy_sandbox` microservice
        timeout_sec = max(5, min(int(payload.get("timeout_seconds") or 45), 90))
        headers = {"Content-Type": "application/json"}
        if self.internal_token:
            headers["X-Sandbox-Token"] = self.internal_token

        url = f"{self.base_url}/execute"
        try:
            with httpx.Client(timeout=httpx.Timeout(timeout_sec + 15.0, connect=5.0)) as client:
                resp = client.post(url, json=payload, headers=headers)
        except httpx.TimeoutException:
            return _fail_closed_error(
                f"Isolated strategy sandbox timed out after {timeout_sec}s."
            )
        except httpx.HTTPError as exc:
            logger.error(f"[SandboxClient] Sandbox unreachable at {url}: {exc}")
            return _fail_closed_error(
                "Isolated strategy sandbox is currently unavailable. Custom Python execution is blocked for security."
            )
        except Exception as exc:
            logger.error(f"[SandboxClient] Unexpected sandbox transport error: {exc}")
            return _fail_closed_error(
                "Isolated strategy sandbox error. Custom Python execution is blocked for security."
            )

        if resp.status_code != 200:
            detail = ""
            try:
                body = resp.json()
                detail = body.get("detail") or body.get("error") or body.get("message") or ""
            except Exception:
                detail = resp.text[:240]
            return _fail_closed_error(
                f"Strategy sandbox rejected execution (HTTP {resp.status_code}): {detail or 'Execution error'}"
            )

        try:
            data = resp.json()
        except Exception:
            return _fail_closed_error("Strategy sandbox returned malformed JSON.")

        if not isinstance(data, dict):
            return _fail_closed_error("Strategy sandbox returned unexpected payload type.")

        data.setdefault("sandboxed", True)
        return data


sandbox_client = SandboxClient()

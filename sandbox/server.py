"""
Isolated Strategy Sandbox HTTP Microservice
===========================================
Runs on an internal no-internet Docker network (`sandbox_net`), non-root UID 10001,
read-only root filesystem, zero secrets, zero DB/Redis access.
Exposes:
  - GET  /health
  - POST /execute
"""

import asyncio
import hmac
import os
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from runner import execute_in_subprocess


SANDBOX_INTERNAL_TOKEN = (os.environ.get("SANDBOX_INTERNAL_TOKEN") or "").strip()
# Bound concurrent child subprocesses safely within container pids_limit=64
_EXEC_SEMAPHORE = asyncio.Semaphore(int(os.environ.get("SANDBOX_MAX_CONCURRENCY", "2")))

app = FastAPI(
    title="CosmoQuantAI Isolated Strategy Sandbox",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


class ExecuteRequest(BaseModel):
    strategy_code: str = Field(..., min_length=1, max_length=262144)
    strategy_name: str = Field("CustomStrategy", max_length=120)
    ohlcv: List[List[float]] = Field(..., min_length=2)
    secondary_ohlcv: Optional[List[List[float]]] = None
    secondary_timeframe: Optional[str] = None
    params: Dict[str, Any] = Field(default_factory=dict)
    initial_cash: float = Field(10000.0, gt=0, le=1e12)
    commission: float = Field(0.001, ge=0.0, le=0.5)
    slippage: float = Field(0.0, ge=0.0, le=0.5)
    leverage: float = Field(1.0, ge=1.0, le=125.0)
    stop_loss: float = Field(0.0, ge=0.0, le=100.0)
    take_profit: float = Field(0.0, ge=0.0, le=10000.0)
    trailing_stop: float = Field(0.0, ge=0.0, le=100.0)
    position_sizing: str = "percent"
    position_size_value: float = Field(90.0, gt=0, le=1e12)
    direction: str = "both"
    timeout_seconds: int = Field(45, ge=1, le=90)
    fast_mode: bool = False


@app.get("/health")
def health():
    return {"status": "ok", "service": "cosmo_strategy_sandbox"}


@app.post("/execute")
async def execute_strategy(
    request: ExecuteRequest,
    x_sandbox_token: Optional[str] = Header(default=None, alias="X-Sandbox-Token"),
):
    if SANDBOX_INTERNAL_TOKEN:
        if not x_sandbox_token or not hmac.compare_digest(x_sandbox_token, SANDBOX_INTERNAL_TOKEN):
            raise HTTPException(status_code=403, detail="Invalid sandbox internal token")

    async with _EXEC_SEMAPHORE:
        result = await run_in_threadpool(execute_in_subprocess, request.model_dump())
    return result

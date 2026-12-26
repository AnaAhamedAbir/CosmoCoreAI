"""
AI Foundry API Endpoints
========================
Provides the full live pipeline:
  Providers/Quota -> Live AI Code Gen -> AST Security Validation
  -> User-Scoped Persistence -> Real Celery Backtest & Optimization.
"""

import uuid
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app import models
from app.api import deps
from app.core.quotas import (
    check_and_increment_ai_quota,
    check_and_increment_backtest_quota,
    get_user_quota_summary,
)
from app.core.rate_limiter import rate_limit_by_ip
from app.core.storage_isolation import sanitize_filename
from app.core.task_ownership import register_task_owner
from app.schemas.ai_foundry import (
    FoundryBacktestRequest,
    FoundryGenerateRequest,
    FoundryOptimizeRequest,
    FoundrySaveStrategyRequest,
    FoundryValidateRequest,
)
from app.services import ai_foundry_service
from app.services.strategy_ast_validator import validate_strategy_ast
from app.tasks import run_backtest_task, run_optimization_task

router = APIRouter()


@router.get("/providers")
def get_foundry_providers(
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Return live configured AI providers and current user's AI/Backtest quota summary."""
    return {
        "providers": ai_foundry_service.get_available_providers(),
        "quota": get_user_quota_summary(db, current_user),
    }


@router.post(
    "/generate",
    dependencies=[Depends(rate_limit_by_ip("ai_foundry_generate", max_requests=20, window_seconds=60))],
)
async def generate_foundry_strategy(
    request: FoundryGenerateRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Generate a Backtrader strategy from natural language via live backend AI providers."""
    check_and_increment_ai_quota(current_user)
    try:
        return await ai_foundry_service.generate_foundry_strategy(
            user_id=current_user.id,
            prompt=request.prompt,
            provider=request.provider,
            knowledge_files=request.knowledge_files,
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"AI strategy generation failed: {exc}",
        )


@router.post("/validate")
def validate_foundry_code(
    request: FoundryValidateRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Run static AST security & structural validation on Backtrader Python code."""
    return validate_strategy_ast(request.code).to_dict()


@router.get("/strategies")
def list_foundry_strategies(
    current_user: models.User = Depends(deps.get_current_user),
):
    """List saved AI Foundry strategies belonging to the current user."""
    return {"strategies": ai_foundry_service.list_user_strategies(current_user.id)}


@router.get("/strategies/{name}")
def get_foundry_strategy(
    name: str,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Fetch source code, AST validation, and metadata for a saved user strategy."""
    try:
        return ai_foundry_service.get_user_strategy(current_user.id, name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/strategies/save")
def save_foundry_strategy(
    request: FoundrySaveStrategyRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Validate via AST sandbox and save a user strategy to isolated storage."""
    try:
        return ai_foundry_service.save_user_strategy(
            user_id=current_user.id,
            name=request.name,
            code=request.code,
            prompt=request.prompt,
            provider=request.provider,
            default_symbol=request.default_symbol,
            default_timeframe=request.default_timeframe,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/strategies/{name}")
def delete_foundry_strategy(
    name: str,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Delete a saved user strategy."""
    try:
        ai_foundry_service.delete_user_strategy(current_user.id, name)
        return {"deleted": True, "name": name}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.get("/knowledge")
def list_knowledge_context(
    current_user: models.User = Depends(deps.get_current_user),
):
    """List user-uploaded reference CSV/Markdown/Text context files."""
    return {"files": ai_foundry_service.list_knowledge_files(current_user.id)}


@router.post("/knowledge/upload")
async def upload_knowledge_context(
    file: UploadFile = File(...),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Upload a reference CSV/Markdown/Text file for real AI strategy context."""
    try:
        content = await file.read()
        info = ai_foundry_service.save_knowledge_file(
            user_id=current_user.id,
            raw_filename=file.filename or "",
            content=content,
        )
        return info
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/knowledge/{filename}")
def delete_knowledge_context(
    filename: str,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Delete a user's reference context file."""
    try:
        ai_foundry_service.delete_knowledge_file(current_user.id, filename)
        return {"deleted": True, "filename": filename}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


def _ensure_validated_saved_strategy(
    user_id: int,
    strategy_name: str,
    code: str | None,
    symbol: str,
    timeframe: str,
) -> str:
    if code is not None:
        saved = ai_foundry_service.save_user_strategy(
            user_id=user_id,
            name=strategy_name,
            code=code,
            default_symbol=symbol,
            default_timeframe=timeframe,
        )
        return saved["name"]

    loaded = ai_foundry_service.get_user_strategy(user_id, strategy_name)
    if not loaded["validation"]["valid"]:
        raise ValueError("; ".join(loaded["validation"]["errors"]))
    return loaded["name"]


@router.post(
    "/backtest",
    dependencies=[Depends(rate_limit_by_ip("ai_foundry_backtest", max_requests=20, window_seconds=60))],
)
def run_foundry_backtest(
    request: FoundryBacktestRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Validate/save strategy and dispatch a real Celery backtest task."""
    try:
        saved_name = _ensure_validated_saved_strategy(
            user_id=current_user.id,
            strategy_name=request.strategy_name,
            code=request.code,
            symbol=request.symbol,
            timeframe=request.timeframe,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    safe_data_file = None
    if request.custom_data_file:
        try:
            safe_data_file = sanitize_filename(request.custom_data_file, allowed_extensions=(".csv", ".parquet"))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    check_and_increment_backtest_quota(current_user)

    task_id = str(uuid.uuid4())
    register_task_owner(task_id, current_user.id)

    run_backtest_task.apply_async(
        task_id=task_id,
        kwargs=dict(
            symbol=request.symbol,
            timeframe=request.timeframe,
            strategy_name=saved_name,
            initial_cash=request.initial_cash,
            params=request.params,
            start_date=request.start_date,
            end_date=request.end_date,
            custom_data_file=safe_data_file,
            commission=request.commission,
            slippage=request.slippage,
            leverage=request.leverage,
            stop_loss=request.stop_loss,
            take_profit=request.take_profit,
            trailing_stop=request.trailing_stop,
            user_id=current_user.id,
        ),
        queue="heavy",
    )
    return {
        "task_id": task_id,
        "status": "Processing",
        "strategy_name": saved_name,
    }


@router.post(
    "/optimize",
    dependencies=[Depends(rate_limit_by_ip("ai_foundry_optimize", max_requests=10, window_seconds=60))],
)
def run_foundry_optimization(
    request: FoundryOptimizeRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Validate/save strategy and dispatch a real Grid/Genetic Celery optimization task."""
    if not request.params:
        raise HTTPException(status_code=400, detail="At least one tunable parameter range is required for optimization.")

    params_dict = {k: v.model_dump() for k, v in request.params.items()}
    if request.method == "grid":
        from app.services.backtest_engine import count_grid_combinations
        _, range_err = count_grid_combinations(params_dict)
        if range_err:
            raise HTTPException(status_code=400, detail=range_err)

    try:
        saved_name = _ensure_validated_saved_strategy(
            user_id=current_user.id,
            strategy_name=request.strategy_name,
            code=request.code,
            symbol=request.symbol,
            timeframe=request.timeframe,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))

    safe_data_file = None
    if request.custom_data_file:
        try:
            safe_data_file = sanitize_filename(request.custom_data_file, allowed_extensions=(".csv", ".parquet"))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    check_and_increment_backtest_quota(current_user)

    task_id = str(uuid.uuid4())
    register_task_owner(task_id, current_user.id)

    run_optimization_task.apply_async(
        task_id=task_id,
        kwargs=dict(
            symbol=request.symbol,
            timeframe=request.timeframe,
            strategy_name=saved_name,
            initial_cash=request.initial_cash,
            params=params_dict,
            start_date=request.start_date,
            end_date=request.end_date,
            method=request.method,
            population_size=request.population_size,
            generations=request.generations,
            commission=request.commission,
            slippage=request.slippage,
            leverage=request.leverage,
            opt_target=request.opt_target,
            min_trades=request.min_trades,
            custom_data_file=safe_data_file,
            stop_loss=request.stop_loss,
            take_profit=request.take_profit,
            trailing_stop=request.trailing_stop,
            user_id=current_user.id,
        ),
        queue="heavy",
    )
    return {
        "task_id": task_id,
        "status": "Processing",
        "strategy_name": saved_name,
    }

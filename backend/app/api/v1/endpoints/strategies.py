from fastapi import APIRouter, Body, Depends, HTTPException, File, UploadFile
from pydantic import BaseModel
from typing import Optional
from datetime import datetime, timezone
from urllib.parse import unquote
import ast
import json
import os
import shutil

from app import models
from app.api import deps
from app.constants import STANDARD_STRATEGY_PARAMS, STRATEGY_CATALOG
from app.core.quotas import check_custom_python_strategy_access
from app.core.rate_limiter import rate_limit_by_ip
from app.core.storage_isolation import (
    ensure_within_directory,
    get_user_scoped_dir,
    resolve_user_file_path,
    sanitize_filename,
    sanitize_identifier,
)
from app.schemas.strategy import AIStrategyConfig, VisualStrategyConfig
from app.services.strategy_ast_validator import validate_strategy_ast
from app.strategy_parser import compile_visual_to_python, parse_strategy_params


class AIServiceProxy:
    def __getattr__(self, name):
        from app.services import ai_service
        return getattr(ai_service, name)


ai_service = AIServiceProxy()
router = APIRouter()

UPLOAD_DIR = "app/strategies/custom"
os.makedirs(UPLOAD_DIR, exist_ok=True)


class GenerateRequest(BaseModel):
    prompt: str


class SaveCustomStrategyRequest(BaseModel):
    name: str
    code: str


class UpdateCustomStrategyRequest(BaseModel):
    new_name: Optional[str] = None
    code: Optional[str] = None


class DuplicateCustomStrategyRequest(BaseModel):
    new_name: Optional[str] = None


MAX_CUSTOM_STRATEGY_BYTES = 256 * 1024  # 256 KB


def _normalize_custom_strategy_name(raw_name: str) -> str:
    """Validate and normalize a user strategy name (rejects traversal/separators)."""
    decoded = unquote(raw_name or "").strip()
    if not decoded or "\x00" in decoded or ".." in decoded or "/" in decoded or "\\" in decoded:
        raise HTTPException(status_code=400, detail="Invalid strategy name.")
    stem = decoded.removesuffix(".py")
    try:
        safe_name = sanitize_identifier(stem.replace(" ", "_"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not safe_name or not safe_name.isidentifier():
        if safe_name and safe_name[0].isdigit():
            safe_name = f"Strategy_{safe_name}"
        else:
            raise HTTPException(status_code=400, detail="Strategy name must be a valid identifier.")
    try:
        sanitize_filename(f"{safe_name}.py", allowed_extensions=(".py",))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return safe_name


def _assert_strategy_class_inheritance(code_str: str) -> None:
    """Ensure the Python source defines at least one Backtrader Strategy subclass."""
    try:
        tree = ast.parse(code_str)
    except SyntaxError as exc:
        raise HTTPException(status_code=400, detail=f"Syntax error in strategy code: {exc}")

    for node in tree.body:
        if isinstance(node, ast.ClassDef):
            for base in node.bases:
                base_name = ""
                if isinstance(base, ast.Name):
                    base_name = base.id
                elif isinstance(base, ast.Attribute):
                    base_name = base.attr
                if base_name in ("BaseStrategy", "Strategy") or base_name.endswith("Strategy"):
                    return
    raise HTTPException(
        status_code=400,
        detail="Strategy code must define a class inheriting from BaseStrategy or bt.Strategy.",
    )


HIDDEN_PARAMS = ['ind_name', 'verbose', 'plot', 'name']


def generate_param_config(key, default_val):
    if not isinstance(default_val, (int, float)) or isinstance(default_val, bool):
        return {
            "type": "text" if not isinstance(default_val, bool) else "boolean",
            "label": key.replace('_', ' ').title(),
            "default": default_val,
        }

    is_int = isinstance(default_val, int)
    min_val = 0 if default_val >= 0 else default_val * 2
    if default_val > 0:
        min_val = 1 if is_int else 0.1

    max_val = default_val * 5 if default_val > 0 else 100
    if max_val == 0:
        max_val = 100

    step = 1 if is_int else round(default_val / 10, 3) or 0.01

    return {
        "type": "number",
        "label": key.replace('_', ' ').title(),
        "default": default_val,
        "min": min_val,
        "max": max_val,
        "step": step,
    }


def _list_user_custom_strategy_names(user_id: int) -> list[str]:
    user_dir = get_user_scoped_dir(UPLOAD_DIR, user_id, create=False)
    if not os.path.isdir(user_dir):
        return []
    names = []
    for fname in os.listdir(user_dir):
        if fname.endswith(".py") and fname != "__init__.py":
            names.append(fname[:-3])
    return sorted(names)


@router.post("/save-custom")
async def save_custom_strategy(
    request: SaveCustomStrategyRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Validate and save a user's custom Python Backtrader strategy into their
    isolated `custom/user_<id>/` directory. Requires Pro, Enterprise, or Superuser.
    """
    check_custom_python_strategy_access(current_user)

    raw_name = (request.name or "").strip().removesuffix(".py")
    try:
        safe_name = sanitize_identifier(raw_name.replace(" ", "_"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not safe_name or not safe_name.isidentifier():
        if safe_name and safe_name[0].isdigit():
            safe_name = f"Strategy_{safe_name}"
        else:
            raise HTTPException(status_code=400, detail="Strategy name must be a valid identifier.")

    code_str = request.code or ""
    if len(code_str.encode("utf-8")) > MAX_CUSTOM_STRATEGY_BYTES:
        raise HTTPException(status_code=413, detail="Strategy file exceeds 256 KB limit.")

    validation = validate_strategy_ast(code_str)
    if not validation.valid:
        raise HTTPException(status_code=400, detail="; ".join(validation.errors))

    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id)
    file_location = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_name}.py"))
    try:
        with open(file_location, "w", encoding="utf-8") as f:
            f.write(code_str.rstrip() + "\n")
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not save strategy: {str(e)}")

    return {
        "status": "success",
        "name": safe_name,
        "strategy_key": f"user_{current_user.id}/{safe_name}",
        "message": f"Strategy '{safe_name}' saved successfully.",
    }


@router.post("/upload")
async def upload_strategy(
    file: UploadFile = File(...),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Upload a custom `.py` Backtrader strategy into `custom/user_<id>/`.
    Requires Pro, Enterprise, or Superuser; strictly AST-validated and size-capped.
    """
    check_custom_python_strategy_access(current_user)

    try:
        safe_filename = sanitize_filename(file.filename or "", allowed_extensions=(".py",))
        safe_stem = sanitize_identifier(safe_filename.removesuffix(".py"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded strategy file is empty.")
    if len(raw_bytes) > MAX_CUSTOM_STRATEGY_BYTES:
        raise HTTPException(status_code=413, detail="Strategy file exceeds 256 KB limit.")

    code_str = raw_bytes.decode("utf-8", errors="ignore")
    validation = validate_strategy_ast(code_str)
    if not validation.valid:
        raise HTTPException(status_code=400, detail="; ".join(validation.errors))

    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id)
    final_filename = f"{safe_stem}.py"
    file_location = ensure_within_directory(user_dir, os.path.join(user_dir, final_filename))
    try:
        with open(file_location, "wb") as file_object:
            file_object.write(raw_bytes)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Could not save file: {str(e)}")

    return {
        "status": "success",
        "name": safe_stem,
        "filename": final_filename,
        "strategy_key": f"user_{current_user.id}/{safe_stem}",
        "message": f"Strategy '{safe_stem}' uploaded successfully.",
    }


@router.get("/my-custom")
def list_my_custom_strategies(
    current_user: models.User = Depends(deps.get_current_user),
):
    """List ONLY the authenticated user's custom `.py` strategies, sorted newest first."""
    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id, create=False)
    if not os.path.isdir(user_dir):
        return []

    items = []
    for fname in os.listdir(user_dir):
        if not fname.endswith(".py") or fname == "__init__.py":
            continue
        try:
            safe_fname = sanitize_filename(fname, allowed_extensions=(".py",))
            full_path = ensure_within_directory(user_dir, os.path.join(user_dir, safe_fname))
            if not os.path.isfile(full_path):
                continue
            stat = os.stat(full_path)
            stem = safe_fname[:-3]
            with open(full_path, "r", encoding="utf-8", errors="ignore") as f:
                raw_text = f.read(600)
            preview_lines = [line.rstrip() for line in raw_text.splitlines()[:6]]
            code_preview = "\n".join(preview_lines)[:240]
            items.append({
                "name": stem,
                "strategy_key": f"user_{current_user.id}/{stem}",
                "filename": safe_fname,
                "size_bytes": int(stat.st_size),
                "updated_at": datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat().replace("+00:00", "Z"),
                "code_preview": code_preview,
                "_mtime": stat.st_mtime,
            })
        except Exception:
            continue

    items.sort(key=lambda x: x["_mtime"], reverse=True)
    for it in items:
        it.pop("_mtime", None)
    return items


@router.put("/my-custom/{name}")
def update_my_custom_strategy(
    name: str,
    body: UpdateCustomStrategyRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Rename and/or update code of a strategy strictly inside `custom/user_<id>/`."""
    safe_name = _normalize_custom_strategy_name(name)
    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id, create=False)
    src_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_name}.py"))
    if not os.path.isfile(src_path):
        raise HTTPException(status_code=404, detail=f"Strategy '{safe_name}' not found.")

    if body.code is None and (body.new_name is None or not body.new_name.strip()):
        raise HTTPException(status_code=400, detail="Provide 'new_name' and/or 'code' to update.")

    final_name = safe_name
    target_path = src_path

    if body.new_name is not None and body.new_name.strip():
        candidate_name = _normalize_custom_strategy_name(body.new_name)
        if candidate_name != safe_name:
            candidate_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{candidate_name}.py"))
            if os.path.exists(candidate_path):
                raise HTTPException(status_code=409, detail=f"Strategy '{candidate_name}' already exists.")
            final_name = candidate_name
            target_path = candidate_path

    if body.code is not None:
        check_custom_python_strategy_access(current_user)
        code_str = body.code
        if len(code_str.encode("utf-8")) > MAX_CUSTOM_STRATEGY_BYTES:
            raise HTTPException(status_code=413, detail="Strategy file exceeds 256 KB limit.")
        validation = validate_strategy_ast(code_str)
        if not validation.valid:
            raise HTTPException(status_code=400, detail="; ".join(validation.errors))
        _assert_strategy_class_inheritance(code_str)
        try:
            with open(target_path, "w", encoding="utf-8") as f:
                f.write(code_str.rstrip() + "\n")
            if target_path != src_path and os.path.isfile(src_path):
                os.remove(src_path)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Could not update strategy: {str(exc)}")
    elif target_path != src_path:
        try:
            os.rename(src_path, target_path)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Could not rename strategy: {str(exc)}")

    return {
        "status": "success",
        "name": final_name,
        "strategy_key": f"user_{current_user.id}/{final_name}",
        "message": f"Strategy '{final_name}' updated successfully.",
    }


@router.post("/my-custom/{name}/duplicate")
def duplicate_my_custom_strategy(
    name: str,
    body: Optional[DuplicateCustomStrategyRequest] = Body(default=None),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Duplicate one of the current user's custom strategies inside `custom/user_<id>/`."""
    safe_name = _normalize_custom_strategy_name(name)
    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id, create=False)
    src_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_name}.py"))
    if not os.path.isfile(src_path):
        raise HTTPException(status_code=404, detail=f"Strategy '{safe_name}' not found.")

    requested_name = body.new_name.strip() if (body and body.new_name and body.new_name.strip()) else None
    if requested_name:
        copy_name = _normalize_custom_strategy_name(requested_name)
        target_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{copy_name}.py"))
        if os.path.exists(target_path):
            raise HTTPException(status_code=409, detail=f"Strategy '{copy_name}' already exists.")
    else:
        base_copy = _normalize_custom_strategy_name(f"{safe_name}_copy")
        copy_name = base_copy
        target_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{copy_name}.py"))
        suffix = 2
        while os.path.exists(target_path) and suffix <= 999:
            copy_name = _normalize_custom_strategy_name(f"{safe_name}_copy_{suffix}")
            target_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{copy_name}.py"))
            suffix += 1
        if os.path.exists(target_path):
            raise HTTPException(status_code=409, detail="Too many copies of this strategy exist.")

    with open(src_path, "r", encoding="utf-8", errors="ignore") as f:
        code_str = f.read()

    if len(code_str.encode("utf-8")) > MAX_CUSTOM_STRATEGY_BYTES:
        raise HTTPException(status_code=413, detail="Strategy file exceeds 256 KB limit.")
    validation = validate_strategy_ast(code_str)
    if not validation.valid:
        raise HTTPException(status_code=400, detail="; ".join(validation.errors))

    try:
        with open(target_path, "w", encoding="utf-8") as f:
            f.write(code_str)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not duplicate strategy: {str(exc)}")

    return {
        "status": "success",
        "name": copy_name,
        "strategy_key": f"user_{current_user.id}/{copy_name}",
        "message": f"Strategy duplicated as '{copy_name}'.",
    }


@router.delete("/my-custom/{name}")
def delete_my_custom_strategy(
    name: str,
    current_user: models.User = Depends(deps.get_current_user),
):
    """Delete ONLY a strategy inside `custom/user_<id>/{safe_name}.py`."""
    safe_name = _normalize_custom_strategy_name(name)
    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id, create=False)
    target_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{safe_name}.py"))
    if not os.path.isfile(target_path):
        raise HTTPException(status_code=404, detail=f"Strategy '{safe_name}' not found.")

    try:
        os.remove(target_path)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not delete strategy: {str(exc)}")

    return {
        "status": "deleted",
        "name": safe_name,
        "message": f"Strategy '{safe_name}' deleted.",
    }


@router.get("/standard-params")
def get_standard_strategy_params(current_user: models.User = Depends(deps.get_current_user)):
    return STANDARD_STRATEGY_PARAMS


@router.get("/catalog")
def get_strategy_catalog(current_user: models.User = Depends(deps.get_current_user)):
    """Returns the categorized list of all available strategy builder templates."""
    return STRATEGY_CATALOG


@router.get("/list")
def get_all_strategies(current_user: models.User = Depends(deps.get_current_user)):
    """
    Returns deduplicated built-in strategies PLUS ONLY the current user's own
    custom strategies (dynamically scanned from disk; zero cross-tenant leakage).
    """
    try:
        from app.strategies import STRATEGY_MAP
        built_in = set(STRATEGY_MAP.keys())
        user_custom = set(_list_user_custom_strategy_names(current_user.id))
        return sorted(built_in | user_custom)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/source/{strategy_name:path}")
def get_strategy_source(strategy_name: str, current_user: models.User = Depends(deps.get_current_user)):
    decoded_name = unquote(strategy_name or "").strip()
    if not decoded_name or "\x00" in decoded_name or ".." in decoded_name:
        raise HTTPException(status_code=400, detail="Invalid strategy name")

    try:
        from app.strategies import STRATEGY_MAP

        # 1. Check user's own custom strategy file first (strictly isolated to current_user.id)
        # Supports both plain "<name>" and scoped "user_<id>/<name>" strategy_key formats
        file_path = None
        lookup_stem = decoded_name
        if "/" in decoded_name and "\\" not in decoded_name:
            prefix, rest = decoded_name.split("/", 1)
            if prefix.startswith("user_") and "/" not in rest:
                if prefix != f"user_{current_user.id}":
                    raise HTTPException(status_code=403, detail="Not authorized to access another user's strategy")
                lookup_stem = rest
            else:
                lookup_stem = ""

        if lookup_stem and "/" not in lookup_stem and "\\" not in lookup_stem:
            try:
                safe_stem = sanitize_identifier(lookup_stem.removesuffix(".py"))
                candidate = resolve_user_file_path(
                    UPLOAD_DIR,
                    current_user.id,
                    f"{safe_stem}.py",
                    fallback_shared=False,
                    allowed_extensions=(".py",),
                )
                if os.path.isfile(candidate):
                    file_path = candidate
            except ValueError:
                file_path = None

        if file_path is not None:
            with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                code = f.read()

            extracted_params = {}
            try:
                raw_params_dict = parse_strategy_params(file_path)
                for key, default_val in raw_params_dict.items():
                    if key not in HIDDEN_PARAMS:
                        extracted_params[key] = generate_param_config(key, default_val)
            except Exception:
                pass

            return {
                "code": code,
                "inferred_params": extracted_params,
            }

        # 2. Built-in Strategy Library lookup (supports names with spaces, parens, %, etc.)
        if decoded_name in STRATEGY_MAP:
            strategy_class = STRATEGY_MAP[decoded_name]
            standard_params = {}

            if hasattr(strategy_class, 'params'):
                params_dict = {}
                if hasattr(strategy_class.params, '_getpairs'):
                    params_dict = strategy_class.params._getpairs()
                elif isinstance(strategy_class.params, dict):
                    params_dict = strategy_class.params
                elif isinstance(strategy_class.params, tuple):
                    params_dict = dict(strategy_class.params)

                for key, val in params_dict.items():
                    if val is not None and key not in HIDDEN_PARAMS:
                        standard_params[key] = generate_param_config(key, val)

            return {
                "code": f"# Strategy Library: {decoded_name}\n# This is a built-in strategy.",
                "inferred_params": standard_params,
            }

        raise HTTPException(status_code=404, detail="Strategy not found")

    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"File read error: {str(e)}")


class StrategyConfig(BaseModel):
    name: str
    type: str        # 'crossover', 'oscillator', 'signal', 'custom'
    indicator: str   # 'SMA', 'RSI', 'EMA', etc.
    params: dict = {}


_ALLOWED_BUILDER_INDICATORS = {
    "SMA", "EMA", "WMA", "DEMA", "TEMA", "KAMA", "SMMA",
    "RSI", "MACD", "ATR", "CCI", "ROC", "Momentum",
    "Stochastic", "BollingerBands", "ParabolicSAR", "ADX",
    "WilliamsR", "Ichimoku", "SuperTrend",
}
_ALLOWED_BUILDER_TYPES = {"crossover", "oscillator", "signal", "custom"}


def _build_strategy_python_code(clean_name: str, config: StrategyConfig, sanitized_params: dict) -> str:
    ind = config.indicator
    stype = config.type

    # Ensure required defaults exist for every template so generated code never raises AttributeError
    params = dict(sanitized_params)
    if ind == "MACD":
        params.setdefault("fast", params.pop("fast_period", 12))
        params.setdefault("slow", params.pop("slow_period", 26))
        params.setdefault("signal", params.pop("signal_period", 9))
        params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
        return (
            "import backtrader as bt\n"
            "from app.strategies.base_strategy import BaseStrategy\n\n\n"
            f"class {clean_name}(BaseStrategy):\n"
            f"    '''Auto-generated MACD Strategy: {clean_name}'''\n"
            f"    params = ({params_tuple},)\n\n"
            "    def __init__(self):\n"
            "        super().__init__()\n"
            "        self.macd = bt.indicators.MACD(self.data.close, period_me1=self.params.fast, period_me2=self.params.slow, period_signal=self.params.signal)\n"
            "        self.crossover = bt.indicators.CrossOver(self.macd.macd, self.macd.signal)\n\n"
            "    def next(self):\n"
            "        if self.order:\n"
            "            return\n"
            "        if not self.position:\n"
            "            if self.crossover > 0:\n"
            "                self.order = self.buy()\n"
            "        elif self.crossover < 0:\n"
            "            self.order = self.close()\n"
        )

    if ind == "BollingerBands":
        params.setdefault("period", 20)
        params.setdefault("devfactor", params.pop("std_dev", 2.0))
        params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
        return (
            "import backtrader as bt\n"
            "from app.strategies.base_strategy import BaseStrategy\n\n\n"
            f"class {clean_name}(BaseStrategy):\n"
            f"    '''Auto-generated Bollinger Bands Strategy: {clean_name}'''\n"
            f"    params = ({params_tuple},)\n\n"
            "    def __init__(self):\n"
            "        super().__init__()\n"
            "        self.bb = bt.indicators.BollingerBands(self.data.close, period=self.params.period, devfactor=self.params.devfactor)\n\n"
            "    def next(self):\n"
            "        if self.order:\n"
            "            return\n"
            "        if not self.position:\n"
            "            if self.data.close[0] < self.bb.lines.bot[0]:\n"
            "                self.order = self.buy()\n"
            "        elif self.data.close[0] > self.bb.lines.mid[0]:\n"
            "            self.order = self.close()\n"
        )

    if ind == "ParabolicSAR":
        params.setdefault("af", 0.02)
        params.setdefault("afmax", 0.2)
        params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
        return (
            "import backtrader as bt\n"
            "from app.strategies.base_strategy import BaseStrategy\n\n\n"
            f"class {clean_name}(BaseStrategy):\n"
            f"    '''Auto-generated Parabolic SAR Strategy: {clean_name}'''\n"
            f"    params = ({params_tuple},)\n\n"
            "    def __init__(self):\n"
            "        super().__init__()\n"
            "        self.psar = bt.indicators.ParabolicSAR(af=self.params.af, afmax=self.params.afmax)\n\n"
            "    def next(self):\n"
            "        if self.order:\n"
            "            return\n"
            "        if not self.position:\n"
            "            if self.data.close[0] > self.psar[0]:\n"
            "                self.order = self.buy()\n"
            "        elif self.data.close[0] < self.psar[0]:\n"
            "            self.order = self.close()\n"
        )

    if ind == "ADX":
        params.setdefault("period", 14)
        params.setdefault("threshold", 25)
        params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
        return (
            "import backtrader as bt\n"
            "from app.strategies.base_strategy import BaseStrategy\n\n\n"
            f"class {clean_name}(BaseStrategy):\n"
            f"    '''Auto-generated ADX Trend Strategy: {clean_name}'''\n"
            f"    params = ({params_tuple},)\n\n"
            "    def __init__(self):\n"
            "        super().__init__()\n"
            "        self.adx = bt.indicators.ADX(self.data, period=self.params.period)\n"
            "        self.plus_di = bt.indicators.PlusDirectionalIndicator(self.data, period=self.params.period)\n"
            "        self.minus_di = bt.indicators.MinusDirectionalIndicator(self.data, period=self.params.period)\n\n"
            "    def next(self):\n"
            "        if self.order:\n"
            "            return\n"
            "        if not self.position:\n"
            "            if self.adx[0] > self.params.threshold and self.plus_di[0] > self.minus_di[0]:\n"
            "                self.order = self.buy()\n"
            "        elif self.adx[0] < self.params.threshold or self.minus_di[0] > self.plus_di[0]:\n"
            "            self.order = self.close()\n"
        )

    if ind == "Ichimoku":
        params.setdefault("tenkan", 9)
        params.setdefault("kijun", 26)
        params.setdefault("senkou", 52)
        params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
        return (
            "import backtrader as bt\n"
            "from app.strategies.base_strategy import BaseStrategy\n\n\n"
            f"class {clean_name}(BaseStrategy):\n"
            f"    '''Auto-generated Ichimoku Strategy: {clean_name}'''\n"
            f"    params = ({params_tuple},)\n\n"
            "    def __init__(self):\n"
            "        super().__init__()\n"
            "        self.ichimoku = bt.indicators.Ichimoku(tenkan=self.params.tenkan, kijun=self.params.kijun, senkou=self.params.senkou)\n\n"
            "    def next(self):\n"
            "        if self.order:\n"
            "            return\n"
            "        if not self.position:\n"
            "            if self.data.close[0] > self.ichimoku.l.senkou_span_a[0] and self.data.close[0] > self.ichimoku.l.senkou_span_b[0]:\n"
            "                self.order = self.buy()\n"
            "        elif self.data.close[0] < self.ichimoku.l.kijun_sen[0]:\n"
            "            self.order = self.close()\n"
        )

    if ind in ("ATR", "SuperTrend"):
        params.setdefault("period", 14 if ind == "ATR" else 10)
        params.setdefault("multiplier", 3.0)
        params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
        return (
            "import backtrader as bt\n"
            "from app.strategies.base_strategy import BaseStrategy\n\n\n"
            f"class {clean_name}(BaseStrategy):\n"
            f"    '''Auto-generated {ind} Strategy: {clean_name}'''\n"
            f"    params = ({params_tuple},)\n\n"
            "    def __init__(self):\n"
            "        super().__init__()\n"
            "        self.atr = bt.indicators.ATR(self.data, period=self.params.period)\n"
            "        self.sma = bt.indicators.SMA(self.data.close, period=20)\n\n"
            "    def next(self):\n"
            "        if self.order:\n"
            "            return\n"
            "        upper_band = self.sma[0] + (self.atr[0] * self.params.multiplier)\n"
            "        if not self.position:\n"
            "            if self.data.close[0] > upper_band:\n"
            "                self.order = self.buy()\n"
            "        elif self.data.close[0] < self.sma[0]:\n"
            "            self.order = self.close()\n"
        )

    if stype == 'crossover':
        params.setdefault("fast", params.pop("fast_period", 10))
        params.setdefault("slow", params.pop("slow_period", 30))
        params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
        return (
            "import backtrader as bt\n"
            "from app.strategies.base_strategy import BaseStrategy\n\n\n"
            f"class {clean_name}(BaseStrategy):\n"
            f"    '''Auto-generated Strategy: {clean_name} | Crossover | {ind}'''\n"
            f"    params = ({params_tuple},)\n\n"
            "    def __init__(self):\n"
            "        super().__init__()\n"
            f"        self.fast = bt.indicators.{ind}(self.data.close, period=self.params.fast)\n"
            f"        self.slow = bt.indicators.{ind}(self.data.close, period=self.params.slow)\n"
            "        self.crossover = bt.indicators.CrossOver(self.fast, self.slow)\n\n"
            "    def next(self):\n"
            "        if self.order:\n"
            "            return\n"
            "        if not self.position:\n"
            "            if self.crossover > 0:\n"
            "                self.order = self.buy()\n"
            "        elif self.crossover < 0:\n"
            "            self.order = self.close()\n"
        )

    if stype == 'oscillator':
        params.setdefault("period", 14)
        if ind == "CCI":
            params.setdefault("lower", -100)
            params.setdefault("upper", 100)
        elif ind == "WilliamsR":
            params.setdefault("lower", -80)
            params.setdefault("upper", -20)
        elif ind == "Stochastic":
            params.setdefault("lower", 20)
            params.setdefault("upper", 80)
        else:
            params.setdefault("lower", 30)
            params.setdefault("upper", 70)
        data_arg = "self.data" if ind in ("Stochastic", "CCI", "WilliamsR") else "self.data.close"
        line_expr = "self.ind.percK[0]" if ind == "Stochastic" else "self.ind[0]"
        params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
        return (
            "import backtrader as bt\n"
            "from app.strategies.base_strategy import BaseStrategy\n\n\n"
            f"class {clean_name}(BaseStrategy):\n"
            f"    '''Auto-generated Strategy: {clean_name} | Oscillator | {ind}'''\n"
            f"    params = ({params_tuple},)\n\n"
            "    def __init__(self):\n"
            "        super().__init__()\n"
            f"        self.ind = bt.indicators.{ind}({data_arg}, period=self.params.period)\n\n"
            "    def next(self):\n"
            "        if self.order:\n"
            "            return\n"
            "        if not self.position:\n"
            f"            if {line_expr} < self.params.lower:\n"
            "                self.order = self.buy()\n"
            f"        elif {line_expr} > self.params.upper:\n"
            "            self.order = self.close()\n"
        )

    # Default 'signal' (zero-line cross)
    params.setdefault("period", 14)
    params_tuple = ", ".join(f"({k!r}, {v!r})" for k, v in params.items())
    return (
        "import backtrader as bt\n"
        "from app.strategies.base_strategy import BaseStrategy\n\n\n"
        f"class {clean_name}(BaseStrategy):\n"
        f"    '''Auto-generated Strategy: {clean_name} | Signal | {ind}'''\n"
        f"    params = ({params_tuple},)\n\n"
        "    def __init__(self):\n"
        "        super().__init__()\n"
        f"        self.ind = bt.indicators.{ind}(self.data.close, period=self.params.period)\n"
        "        self.crossover = bt.indicators.CrossOver(self.ind, 0.0)\n\n"
        "    def next(self):\n"
        "        if self.order:\n"
        "            return\n"
        "        if not self.position:\n"
        "            if self.crossover > 0:\n"
        "                self.order = self.buy()\n"
        "        elif self.crossover < 0:\n"
        "            self.order = self.close()\n"
    )


@router.post("/builder")
async def build_strategy(config: StrategyConfig, current_user: models.User = Depends(deps.get_current_user)):
    """Builds a validated Backtrader strategy Python file from frontend configuration."""
    try:
        clean_name = sanitize_identifier(config.name.replace(" ", ""))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not clean_name.isidentifier():
        raise HTTPException(status_code=400, detail="Strategy name must be a valid Python identifier")
    if config.indicator not in _ALLOWED_BUILDER_INDICATORS:
        raise HTTPException(status_code=400, detail=f"Unsupported indicator '{config.indicator}'")
    if config.type not in _ALLOWED_BUILDER_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported strategy type '{config.type}'")

    sanitized_params = {}
    for k, v in (config.params or {}).items():
        if not isinstance(k, str) or not k.isidentifier() or k.startswith("_"):
            raise HTTPException(status_code=400, detail=f"Invalid parameter name: '{k}'")
        if not isinstance(v, (int, float, bool)):
            raise HTTPException(status_code=400, detail=f"Parameter '{k}' must be numeric or boolean")
        sanitized_params[k] = v

    code = _build_strategy_python_code(clean_name, config, sanitized_params)
    validation = validate_strategy_ast(code)
    if not validation.valid:
        raise HTTPException(status_code=400, detail="; ".join(validation.errors))

    filename = f"{clean_name}.py"
    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id)
    file_path = ensure_within_directory(user_dir, os.path.join(user_dir, filename))

    try:
        with open(file_path, "w", encoding="utf-8") as f:
            f.write(code)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save strategy: {str(e)}")

    return {"message": "Strategy created successfully!", "filename": filename, "name": clean_name}


# --- Visual Strategy Builder Endpoints ---

@router.post("/visual/compile")
async def compile_visual_strategy(
    config: VisualStrategyConfig,
    current_user: models.User = Depends(deps.get_current_user),
):
    try:
        config_dict = config.model_dump()
        class_name = (
            config.nodes[0].data.get("label", "VisualStrategy").replace(" ", "")
            if config.nodes
            else "VisualStrategy"
        )
        code = compile_visual_to_python(config_dict, class_name=class_name)
        validation = validate_strategy_ast(code)
        if not validation.valid:
            raise HTTPException(status_code=400, detail="; ".join(validation.errors))
        return {"code": code}
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/visual/save")
async def save_visual_strategy(
    name: str,
    config: VisualStrategyConfig,
    current_user: models.User = Depends(deps.get_current_user),
):
    try:
        clean_name = sanitize_identifier(name.replace(" ", "_"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    try:
        config_dict = config.model_dump()
        code = compile_visual_to_python(config_dict, class_name=clean_name)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Compilation failed: {e}")

    validation = validate_strategy_ast(code)
    if not validation.valid:
        raise HTTPException(status_code=400, detail=f"Validation failed: {'; '.join(validation.errors)}")

    user_dir = get_user_scoped_dir(UPLOAD_DIR, current_user.id)
    py_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{clean_name}.py"))
    json_path = ensure_within_directory(user_dir, os.path.join(user_dir, f"{clean_name}.json"))

    try:
        with open(py_path, "w", encoding="utf-8") as f:
            f.write(code)
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(config_dict, f, indent=4)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save strategy files: {e}")

    return {"message": "Strategy saved successfully", "filename": clean_name}


@router.get("/visual/{name}")
async def get_visual_strategy(name: str, current_user: models.User = Depends(deps.get_current_user)):
    try:
        clean_name = sanitize_identifier(name.replace(".py", "").replace(".json", ""))
        json_path = resolve_user_file_path(
            UPLOAD_DIR,
            current_user.id,
            f"{clean_name}.json",
            fallback_shared=False,
            allowed_extensions=(".json",),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if not os.path.exists(json_path):
        raise HTTPException(status_code=404, detail="Visual configuration not found")

    try:
        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to load configuration: {e}")


@router.post("/visual/validate")
async def validate_visual_strategy(
    config: VisualStrategyConfig,
    current_user: models.User = Depends(deps.get_current_user),
):
    try:
        config_dict = config.model_dump()
        code = compile_visual_to_python(config_dict)
        validation = validate_strategy_ast(code)
        if not validation.valid:
            return {"valid": False, "message": "; ".join(validation.errors)}
        compile(code, "<string>", "exec")
        return {"valid": True, "message": "Strategy is valid", "code": code}
    except SyntaxError as e:
        return {"valid": False, "message": f"Syntax Error: {e.msg} at line {e.lineno}"}
    except Exception as e:
        return {"valid": False, "message": f"Validation Error: {str(e)}"}


@router.post(
    "/visual/generate",
    dependencies=[Depends(rate_limit_by_ip("strategies_ai_generate", max_requests=15, window_seconds=60))],
)
async def generate_visual_strategy_endpoint(
    request: GenerateRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    from app.core.quotas import check_and_increment_ai_quota
    check_and_increment_ai_quota(current_user)
    try:
        return ai_service.generate_visual_strategy(request.prompt)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/generate",
    response_model=AIStrategyConfig,
    dependencies=[Depends(rate_limit_by_ip("strategies_ai_generate", max_requests=15, window_seconds=60))],
)
async def generate_strategy_config_endpoint(
    request: GenerateRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    from app.core.quotas import check_and_increment_ai_quota
    check_and_increment_ai_quota(current_user)
    try:
        return await ai_service.generate_strategy_config(request.prompt)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

"""
AST Security Validator & Parameter Extractor for AI Foundry Strategies
=====================================================================
Validates user-edited and AI-generated Backtrader strategy code before
saving or executing it on the Celery backtest/optimization workers.
"""

import ast
import json
import re
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional


ALLOWED_IMPORT_ROOTS = {
    "backtrader",
    "math",
    "numpy",
    "pandas",
    "datetime",
    "typing",
    "collections",
    "statistics",
}

ALLOWED_APP_IMPORTS = {
    "app.strategies.base_strategy",
}

BLOCKED_CALL_NAMES = {
    "eval",
    "exec",
    "compile",
    "__import__",
    "open",
    "input",
    "breakpoint",
    "globals",
    "locals",
    "vars",
    "dir",
    "getattr",
    "setattr",
    "delattr",
    "memoryview",
}

BLOCKED_MODULES = {
    "os",
    "sys",
    "subprocess",
    "shutil",
    "socket",
    "http",
    "urllib",
    "requests",
    "httpx",
    "aiohttp",
    "pathlib",
    "importlib",
    "builtins",
    "ctypes",
    "pickle",
    "marshal",
    "tempfile",
    "glob",
    "multiprocessing",
    "threading",
    "pty",
    "fcntl",
    "signal",
}

BLOCKED_ATTRS = {
    "__subclasses__",
    "__bases__",
    "__mro__",
    "__globals__",
    "__builtins__",
    "__code__",
    "__closure__",
    "__import__",
    "__loader__",
    "__spec__",
    "__dict__",
    "__class__",
}

_PARAMS_BLOCK_RE = re.compile(r"#\s*@params\s*([\s\S]*?)#\s*@params_end")


@dataclass
class ValidationResult:
    valid: bool
    errors: List[str] = field(default_factory=list)
    warnings: List[str] = field(default_factory=list)
    class_name: Optional[str] = None
    inferred_params: Dict[str, Dict[str, Any]] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "valid": self.valid,
            "errors": self.errors,
            "warnings": self.warnings,
            "class_name": self.class_name,
            "inferred_params": self.inferred_params,
        }


def _literal_value(node: ast.AST) -> Any:
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        val = _literal_value(node.operand)
        if isinstance(val, (int, float)):
            return -val
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.UAdd):
        val = _literal_value(node.operand)
        if isinstance(val, (int, float)):
            return val
    return None


def _build_param_meta(key: str, default_val: Any, override: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    if override and isinstance(override, dict):
        meta = dict(override)
        meta.setdefault("type", "boolean" if isinstance(default_val, bool) else ("number" if isinstance(default_val, (int, float)) else "text"))
        meta.setdefault("label", key.replace("_", " ").title())
        meta.setdefault("default", default_val)
        if meta["type"] == "number":
            d = float(meta["default"]) if meta["default"] is not None else 10.0
            is_int = isinstance(meta["default"], int) and not isinstance(meta["default"], bool)
            meta.setdefault("min", 1 if (is_int and d > 0) else (0.1 if d > 0 else d * 2))
            meta.setdefault("max", max(d * 5, 100) if d > 0 else 100)
            meta.setdefault("step", 1 if is_int else (round(d / 10, 3) or 0.01))
        return meta

    if isinstance(default_val, bool):
        return {"type": "boolean", "label": key.replace("_", " ").title(), "default": default_val}
    if not isinstance(default_val, (int, float)):
        return {"type": "text", "label": key.replace("_", " ").title(), "default": default_val}

    is_int = isinstance(default_val, int)
    min_val = 1 if (is_int and default_val > 0) else (0.1 if default_val > 0 else (0 if default_val == 0 else default_val * 2))
    max_val = default_val * 5 if default_val > 0 else 100
    if max_val <= min_val:
        max_val = min_val + (10 if is_int else 1.0)
    step = 1 if is_int else (round(abs(default_val) / 10, 3) or 0.01)

    return {
        "type": "number",
        "label": key.replace("_", " ").title(),
        "default": default_val,
        "min": min_val,
        "max": max_val,
        "step": step,
    }


def _parse_params_metadata_block(code: str) -> Dict[str, Dict[str, Any]]:
    match = _PARAMS_BLOCK_RE.search(code or "")
    if not match or not match.group(1):
        return {}
    try:
        json_text = re.sub(r"^\s*#\s?", "", match.group(1), flags=re.MULTILINE).strip()
        parsed = json.loads(json_text)
        if isinstance(parsed, dict):
            return {str(k): v for k, v in parsed.items() if isinstance(v, dict)}
    except Exception:
        return {}
    return {}


def _extract_ast_params(class_node: ast.ClassDef) -> Dict[str, Any]:
    params: Dict[str, Any] = {}
    for item in class_node.body:
        if not isinstance(item, ast.Assign):
            continue
        if not any(isinstance(t, ast.Name) and t.id == "params" for t in item.targets):
            continue
        val_node = item.value
        if isinstance(val_node, ast.Tuple):
            for elt in val_node.elts:
                if isinstance(elt, ast.Tuple) and len(elt.elts) == 2:
                    k = _literal_value(elt.elts[0])
                    v = _literal_value(elt.elts[1])
                    if isinstance(k, str):
                        params[k] = v
        elif isinstance(val_node, ast.Dict):
            for k_node, v_node in zip(val_node.keys, val_node.values):
                k = _literal_value(k_node)
                v = _literal_value(v_node)
                if isinstance(k, str):
                    params[k] = v
        elif isinstance(val_node, ast.Call) and isinstance(val_node.func, ast.Name) and val_node.func.id == "dict":
            for kw in val_node.keywords:
                if kw.arg:
                    params[kw.arg] = _literal_value(kw.value)
    return params


def _is_strategy_base(base_node: ast.expr) -> bool:
    if isinstance(base_node, ast.Name):
        return base_node.id in {"BaseStrategy", "Strategy"}
    if isinstance(base_node, ast.Attribute):
        return base_node.attr == "Strategy"
    return False


def _validate_import(module_name: str, errors: List[str], line: int) -> None:
    if not module_name:
        return
    if module_name in ALLOWED_APP_IMPORTS:
        return
    root = module_name.split(".")[0]
    if root in BLOCKED_MODULES:
        errors.append(f"Line {line}: Import of restricted module '{module_name}' is blocked for sandbox safety.")
        return
    if root not in ALLOWED_IMPORT_ROOTS:
        errors.append(
            f"Line {line}: Import '{module_name}' is not allowed. Permitted libraries: backtrader, math, numpy, pandas, datetime, typing, collections, statistics, app.strategies.base_strategy."
        )


def validate_strategy_ast(code: str) -> ValidationResult:
    """
    Statically analyze Python code for syntax, Backtrader strategy structure,
    sandbox safety, and tunable parameter extraction.
    """
    if not code or not code.strip():
        return ValidationResult(valid=False, errors=["Strategy code cannot be empty."])

    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        return ValidationResult(
            valid=False,
            errors=[f"SyntaxError on line {exc.lineno}: {exc.msg}"],
        )

    errors: List[str] = []
    warnings: List[str] = []

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                _validate_import(alias.name, errors, node.lineno)
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            _validate_import(mod, errors, node.lineno)
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name) and node.func.id in BLOCKED_CALL_NAMES:
                errors.append(f"Line {node.lineno}: Builtin call '{node.func.id}()' is blocked in strategy sandbox.")
            elif isinstance(node.func, ast.Attribute) and node.func.attr in BLOCKED_CALL_NAMES:
                errors.append(f"Line {node.lineno}: Method/call '{node.func.attr}()' is blocked in strategy sandbox.")
        elif isinstance(node, ast.Attribute):
            if node.attr in BLOCKED_ATTRS:
                errors.append(f"Line {node.lineno}: Access to internal attribute '{node.attr}' is blocked.")
        elif isinstance(node, ast.Name):
            if node.id in {"__builtins__", "__loader__", "__spec__"}:
                errors.append(f"Line {node.lineno}: Access to '{node.id}' is blocked.")

    strategy_classes: List[ast.ClassDef] = [
        n for n in tree.body if isinstance(n, ast.ClassDef) and any(_is_strategy_base(b) for b in n.bases)
    ]

    if not strategy_classes:
        errors.append(
            "No Strategy class found. Define a class inheriting from 'BaseStrategy' or 'bt.Strategy'."
        )
        return ValidationResult(valid=False, errors=errors, warnings=warnings)

    if len(strategy_classes) > 1:
        warnings.append(
            f"Multiple Strategy classes found ({', '.join(c.name for c in strategy_classes)}). The first class '{strategy_classes[0].name}' will be used."
        )

    primary_cls = strategy_classes[0]
    method_names = {
        item.name for item in primary_cls.body if isinstance(item, ast.FunctionDef)
    }
    if "next" not in method_names and "nextstart" not in method_names:
        errors.append(f"Class '{primary_cls.name}' must implement a 'next(self)' method.")

    # Warn if bt.indicators.* is instantiated inside next() instead of __init__()
    for item in primary_cls.body:
        if isinstance(item, ast.FunctionDef) and item.name == "next":
            for sub in ast.walk(item):
                if isinstance(sub, ast.Attribute) and sub.attr in {"indicators", "ind"}:
                    warnings.append(
                        f"Line {sub.lineno}: Indicators should be instantiated inside '__init__()', not 'next()', to avoid array index errors."
                    )
                    break

    metadata_params = _parse_params_metadata_block(code)
    ast_params = _extract_ast_params(primary_cls)

    hidden_keys = {"stop_loss", "take_profit", "trailing_stop", "ind_name", "verbose", "plot", "name"}
    inferred_params: Dict[str, Dict[str, Any]] = {}

    for key, val in ast_params.items():
        if key in hidden_keys:
            continue
        inferred_params[key] = _build_param_meta(key, val, metadata_params.get(key))

    for key, meta in metadata_params.items():
        if key in hidden_keys or key in inferred_params:
            continue
        inferred_params[key] = _build_param_meta(key, meta.get("default", 10), meta)

    if not ast_params and metadata_params:
        warnings.append(
            "Found '# @params' comment block, but class 'params = (...)' tuple is missing. Parameter overrides during backtest/optimization require 'params = (...)'."
        )

    return ValidationResult(
        valid=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        class_name=primary_cls.name,
        inferred_params=inferred_params,
    )

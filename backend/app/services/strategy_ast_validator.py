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


ALLOWED_EXACT_MODULES = {
    "backtrader",
    "backtrader.indicators",
    "backtrader.ind",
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

ALLOWED_BACKTRADER_FROM_NAMES = {
    "indicators",
    "ind",
    "Strategy",
    "Order",
    "TimeFrame",
    "Analyzer",
    "Observer",
    "Sizer",
    "LineSeries",
    "Indicator",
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
    "type",
    "object",
    "super",  # Handled specially below (only super().__init__() allowed)
    # File I/O, deserialization & dynamic execution methods on pandas/numpy/stdlib
    "read_csv",
    "read_pickle",
    "read_json",
    "read_excel",
    "read_parquet",
    "read_hdf",
    "read_sql",
    "read_sql_query",
    "read_sql_table",
    "read_table",
    "read_fwf",
    "read_html",
    "read_feather",
    "read_orc",
    "read_stata",
    "read_sas",
    "read_spss",
    "read_clipboard",
    "read_xml",
    "to_csv",
    "to_pickle",
    "to_json",
    "to_excel",
    "to_parquet",
    "to_hdf",
    "to_sql",
    "to_html",
    "to_feather",
    "to_orc",
    "to_stata",
    "to_clipboard",
    "to_xml",
    "tofile",
    "query",
    "load",
    "loads",
    "loadtxt",
    "genfromtxt",
    "fromfile",
    "fromregex",
    "load_library",
    "save",
    "savez",
    "savez_compressed",
    "savetxt",
    "memmap",
    "HDFStore",
    "ExcelFile",
    "ExcelWriter",
    "WriterFile",
    "GenericCSVData",
    "YahooFinanceCSVData",
    "BacktraderCSVData",
    "CSVDataBase",
    "Unpickler",
    # OS/Process helpers
    "system",
    "popen",
    "spawn",
    "execv",
    "execve",
    "fork",
    "kill",
    "remove",
    "unlink",
    "rmdir",
    "mkdir",
    "makedirs",
    "chmod",
    "chown",
    "rename",
    "listdir",
    "walk",
    "scandir",
    "getenv",
    "get_handle",
}

# Names blocked even when merely referenced (not just called)
BLOCKED_NAME_REFS = {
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
    "object",
    "__builtins__",
    "__loader__",
    "__spec__",
    "__file__",
    "__package__",
    "fromregex",
    "HDFStore",
    "ExcelFile",
    "ExcelWriter",
    "WriterFile",
    "GenericCSVData",
    "YahooFinanceCSVData",
    "BacktraderCSVData",
    "Unpickler",
}

BLOCKED_MODULES = {
    "os",
    "sys",
    "io",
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
    "inspect",
    "gc",
    "code",
    "codeop",
    "runpy",
    "pkgutil",
    "site",
    "sysconfig",
    "platform",
    "linecache",
    "traceback",
    "warnings",
}

BLOCKED_SUBMODULE_PREFIXES = (
    "backtrader.utils",
    "pandas.io",
    "pandas.core.computation",
    "numpy.lib",
    "numpy.f2py",
    "numpy.distutils",
    "numpy.testing",
)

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
    "__getattribute__",
    "__setattr__",
    "__delattr__",
    "__reduce__",
    "__reduce_ex__",
    "__func__",
    "__self__",
    "__module__",
    "__traceback__",
    # Frame / generator / coroutine / traceback introspection
    "tb_frame",
    "tb_next",
    "gi_frame",
    "gi_code",
    "cr_frame",
    "cr_code",
    "ag_frame",
    "ag_code",
    "f_builtins",
    "f_globals",
    "f_locals",
    "f_back",
    "f_code",
    "func_globals",
    "func_code",
    "_getframe",
    # Re-exported dangerous modules/subpackages on allowed libraries
    "os",
    "sys",
    "io",
    "subprocess",
    "builtins",
    "importlib",
    "shutil",
    "socket",
    "ctypes",
    "ctypeslib",
    "compat",
    "pickle_compat",
    "pickle",
    "pathlib",
    "modules",
    "environ",
    "feeds",
    "writer",
    "writers",
    "testing",
    "distutils",
    "f2py",
}

_FORMAT_ATTR_RE = re.compile(r"\{[^}]*[\.\[]")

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


def _is_safe_literal_node(node: ast.AST) -> bool:
    """Return True if node is a pure literal/container (safe for module-level constants)."""
    if isinstance(node, ast.Constant):
        return True
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub, ast.Not)):
        return _is_safe_literal_node(node.operand)
    if isinstance(node, (ast.Tuple, ast.List, ast.Set)):
        return all(_is_safe_literal_node(elt) for elt in node.elts)
    if isinstance(node, ast.Dict):
        return all(
            (k is None or _is_safe_literal_node(k)) and _is_safe_literal_node(v)
            for k, v in zip(node.keys, node.values)
        )
    return False


def _validate_import(module_name: str, errors: List[str], line: int, imported_names: Optional[List[str]] = None) -> None:
    if not module_name:
        errors.append(f"Line {line}: Relative imports are not allowed in strategy sandbox.")
        return
    if module_name in ALLOWED_APP_IMPORTS:
        if imported_names:
            for nm in imported_names:
                if nm != "BaseStrategy":
                    errors.append(
                        f"Line {line}: Only 'BaseStrategy' may be imported from '{module_name}'."
                    )
        return
    if any(module_name == p or module_name.startswith(p + ".") for p in BLOCKED_SUBMODULE_PREFIXES):
        errors.append(
            f"Line {line}: Import of restricted submodule '{module_name}' is blocked for sandbox safety."
        )
        return
    root = module_name.split(".")[0]
    if root in BLOCKED_MODULES:
        errors.append(f"Line {line}: Import of restricted module '{module_name}' is blocked for sandbox safety.")
        return
    if module_name not in ALLOWED_EXACT_MODULES:
        errors.append(
            f"Line {line}: Import '{module_name}' is not allowed. Permitted libraries: backtrader, backtrader.indicators, math, numpy, pandas, datetime, typing, collections, statistics, app.strategies.base_strategy."
        )
        return
    if imported_names:
        for nm in imported_names:
            if nm == "*":
                errors.append(f"Line {line}: Wildcard imports ('from {module_name} import *') are blocked.")
            elif nm in BLOCKED_MODULES or nm in BLOCKED_CALL_NAMES or nm in BLOCKED_ATTRS or nm.startswith("_"):
                errors.append(f"Line {line}: Importing '{nm}' from '{module_name}' is blocked for sandbox safety.")
            elif root == "backtrader" and module_name == "backtrader" and nm not in ALLOWED_BACKTRADER_FROM_NAMES:
                errors.append(
                    f"Line {line}: Importing '{nm}' from 'backtrader' is not permitted in strategy sandbox."
                )


def _is_super_init_attr(node: ast.Attribute) -> bool:
    return (
        node.attr == "__init__"
        and isinstance(node.value, ast.Call)
        and isinstance(node.value.func, ast.Name)
        and node.value.func.id == "super"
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

    # 1. Disallow arbitrary executable top-level statements (prevents code execution on module import)
    for top in tree.body:
        if isinstance(top, (ast.Import, ast.ImportFrom, ast.ClassDef, ast.FunctionDef)):
            continue
        if isinstance(top, ast.Expr) and isinstance(top.value, ast.Constant) and isinstance(top.value.value, str):
            continue  # Module docstring
        if isinstance(top, ast.Assign) and _is_safe_literal_node(top.value):
            continue
        if isinstance(top, ast.AnnAssign) and (top.value is None or _is_safe_literal_node(top.value)):
            continue
        errors.append(
            f"Line {getattr(top, 'lineno', 1)}: Executable top-level statement '{type(top).__name__}' is blocked. Place all runtime logic inside the Strategy class."
        )

    # 2. Deep AST security walk
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                _validate_import(alias.name, errors, node.lineno)
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if getattr(node, "level", 0) and node.level > 0:
                errors.append(f"Line {node.lineno}: Relative imports are blocked in strategy sandbox.")
            else:
                names = [alias.name for alias in node.names]
                _validate_import(mod, errors, node.lineno, imported_names=names)
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name):
                fname = node.func.id
                if fname == "super":
                    if node.args or node.keywords:
                        errors.append(f"Line {node.lineno}: Only zero-argument super() is permitted in strategy sandbox.")
                elif fname in BLOCKED_CALL_NAMES:
                    errors.append(f"Line {node.lineno}: Builtin call '{fname}()' is blocked in strategy sandbox.")
            elif isinstance(node.func, ast.Attribute):
                attr = node.func.attr
                if attr in BLOCKED_CALL_NAMES:
                    errors.append(f"Line {node.lineno}: Method/call '{attr}()' is blocked in strategy sandbox.")
                elif attr in {"format", "format_map"}:
                    recv = node.func.value
                    if isinstance(recv, ast.Constant) and isinstance(recv.value, str):
                        if _FORMAT_ATTR_RE.search(recv.value):
                            errors.append(
                                f"Line {node.lineno}: Attribute/index traversal inside '.{attr}()' format string is blocked."
                            )
                    else:
                        errors.append(
                            f"Line {node.lineno}: Dynamic '.{attr}()' calls on non-literal strings are blocked."
                        )
        elif isinstance(node, ast.Attribute):
            attr = node.attr
            if _is_super_init_attr(node):
                pass
            elif attr in BLOCKED_ATTRS:
                errors.append(f"Line {node.lineno}: Access to internal attribute '{attr}' is blocked.")
            elif attr.startswith("__") and attr.endswith("__"):
                errors.append(f"Line {node.lineno}: Access to dunder attribute '{attr}' is blocked.")
            elif attr.startswith("_"):
                errors.append(f"Line {node.lineno}: Access to private/internal attribute '{attr}' is blocked.")
        elif isinstance(node, ast.Name):
            if node.id in BLOCKED_NAME_REFS:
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

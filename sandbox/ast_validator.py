"""
Standalone Hardened AST Security Validator for the Isolated Strategy Sandbox
=============================================================================
Zero backend dependencies. Re-validates every incoming user Python strategy
before spawning the OS-isolated Backtrader execution child process.
"""

import ast
import re
from dataclasses import dataclass, field
from typing import List, Optional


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
    "eval", "exec", "compile", "__import__", "open", "input", "breakpoint",
    "globals", "locals", "vars", "dir", "getattr", "setattr", "delattr",
    "memoryview", "type", "object", "super",
    "read_csv", "read_pickle", "read_json", "read_excel", "read_parquet",
    "read_hdf", "read_sql", "read_sql_query", "read_sql_table", "read_table",
    "read_fwf", "read_html", "read_feather", "read_orc", "read_stata",
    "read_sas", "read_spss", "read_clipboard", "read_xml",
    "to_csv", "to_pickle", "to_json", "to_excel", "to_parquet", "to_hdf",
    "to_sql", "to_html", "to_feather", "to_orc", "to_stata", "to_clipboard",
    "to_xml", "tofile",
    "query", "load", "loads", "loadtxt", "genfromtxt", "fromfile", "fromregex",
    "load_library", "save", "savez", "savez_compressed", "savetxt", "memmap",
    "HDFStore", "ExcelFile", "ExcelWriter", "WriterFile",
    "GenericCSVData", "YahooFinanceCSVData", "BacktraderCSVData", "CSVDataBase",
    "Unpickler",
    "system", "popen", "spawn", "execv", "execve", "fork", "kill",
    "remove", "unlink", "rmdir", "mkdir", "makedirs", "chmod", "chown",
    "rename", "listdir", "walk", "scandir", "getenv", "get_handle",
}

BLOCKED_NAME_REFS = {
    "eval", "exec", "compile", "__import__", "open", "input", "breakpoint",
    "globals", "locals", "vars", "dir", "getattr", "setattr", "delattr",
    "memoryview", "object", "__builtins__", "__loader__", "__spec__",
    "__file__", "__package__",
    "fromregex", "HDFStore", "ExcelFile", "ExcelWriter", "WriterFile",
    "GenericCSVData", "YahooFinanceCSVData", "BacktraderCSVData", "Unpickler",
}

BLOCKED_MODULES = {
    "os", "sys", "io", "subprocess", "shutil", "socket", "http", "urllib",
    "requests", "httpx", "aiohttp", "pathlib", "importlib", "builtins",
    "ctypes", "pickle", "marshal", "tempfile", "glob", "multiprocessing",
    "threading", "pty", "fcntl", "signal", "inspect", "gc", "code", "codeop",
    "runpy", "pkgutil", "site", "sysconfig", "platform", "linecache",
    "traceback", "warnings", "resource",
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
    "__subclasses__", "__bases__", "__mro__", "__globals__", "__builtins__",
    "__code__", "__closure__", "__import__", "__loader__", "__spec__",
    "__dict__", "__class__", "__getattribute__", "__setattr__", "__delattr__",
    "__reduce__", "__reduce_ex__", "__func__", "__self__", "__module__",
    "__traceback__",
    "tb_frame", "tb_next", "gi_frame", "gi_code", "cr_frame", "cr_code",
    "ag_frame", "ag_code", "f_builtins", "f_globals", "f_locals", "f_back",
    "f_code", "func_globals", "func_code", "_getframe",
    "os", "sys", "io", "subprocess", "builtins", "importlib", "shutil",
    "socket", "ctypes", "ctypeslib", "compat", "pickle_compat", "pickle",
    "pathlib", "modules", "environ", "feeds", "writer", "writers",
    "testing", "distutils", "f2py",
}

_FORMAT_ATTR_RE = re.compile(r"\{[^}]*[\.\[]")


@dataclass
class ValidationResult:
    valid: bool
    errors: List[str] = field(default_factory=list)
    class_name: Optional[str] = None


def _is_safe_literal_node(node: ast.AST) -> bool:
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


def _is_strategy_base(base_node: ast.expr) -> bool:
    if isinstance(base_node, ast.Name):
        return base_node.id in {"BaseStrategy", "Strategy"}
    if isinstance(base_node, ast.Attribute):
        return base_node.attr == "Strategy"
    return False


def _is_super_init_attr(node: ast.Attribute) -> bool:
    return (
        node.attr == "__init__"
        and isinstance(node.value, ast.Call)
        and isinstance(node.value.func, ast.Name)
        and node.value.func.id == "super"
    )


def _validate_import(module_name: str, errors: List[str], line: int, imported_names: Optional[List[str]] = None) -> None:
    if not module_name:
        errors.append(f"Line {line}: Relative imports are not allowed in strategy sandbox.")
        return
    if module_name in ALLOWED_APP_IMPORTS:
        if imported_names:
            for nm in imported_names:
                if nm != "BaseStrategy":
                    errors.append(f"Line {line}: Only 'BaseStrategy' may be imported from '{module_name}'.")
        return
    if any(module_name == p or module_name.startswith(p + ".") for p in BLOCKED_SUBMODULE_PREFIXES):
        errors.append(f"Line {line}: Import of restricted submodule '{module_name}' is blocked.")
        return
    root = module_name.split(".")[0]
    if root in BLOCKED_MODULES:
        errors.append(f"Line {line}: Import of restricted module '{module_name}' is blocked.")
        return
    if module_name not in ALLOWED_EXACT_MODULES:
        errors.append(f"Line {line}: Import '{module_name}' is not allowed in strategy sandbox.")
        return
    if imported_names:
        for nm in imported_names:
            if nm == "*":
                errors.append(f"Line {line}: Wildcard imports are blocked.")
            elif nm in BLOCKED_MODULES or nm in BLOCKED_CALL_NAMES or nm in BLOCKED_ATTRS or nm.startswith("_"):
                errors.append(f"Line {line}: Importing '{nm}' from '{module_name}' is blocked.")
            elif root == "backtrader" and module_name == "backtrader" and nm not in ALLOWED_BACKTRADER_FROM_NAMES:
                errors.append(f"Line {line}: Importing '{nm}' from 'backtrader' is not permitted.")


def validate_strategy_ast(code: str) -> ValidationResult:
    if not code or not code.strip():
        return ValidationResult(valid=False, errors=["Strategy code cannot be empty."])
    if len(code.encode("utf-8")) > 256 * 1024:
        return ValidationResult(valid=False, errors=["Strategy code exceeds 256 KB limit."])

    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        return ValidationResult(valid=False, errors=[f"SyntaxError on line {exc.lineno}: {exc.msg}"])

    errors: List[str] = []

    for top in tree.body:
        if isinstance(top, (ast.Import, ast.ImportFrom, ast.ClassDef, ast.FunctionDef)):
            continue
        if isinstance(top, ast.Expr) and isinstance(top.value, ast.Constant) and isinstance(top.value.value, str):
            continue
        if isinstance(top, ast.Assign) and _is_safe_literal_node(top.value):
            continue
        if isinstance(top, ast.AnnAssign) and (top.value is None or _is_safe_literal_node(top.value)):
            continue
        errors.append(
            f"Line {getattr(top, 'lineno', 1)}: Executable top-level statement '{type(top).__name__}' is blocked."
        )

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                _validate_import(alias.name, errors, node.lineno)
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            if getattr(node, "level", 0) and node.level > 0:
                errors.append(f"Line {node.lineno}: Relative imports are blocked.")
            else:
                _validate_import(mod, errors, node.lineno, imported_names=[a.name for a in node.names])
        elif isinstance(node, ast.Call):
            if isinstance(node.func, ast.Name):
                fname = node.func.id
                if fname == "super":
                    if node.args or node.keywords:
                        errors.append(f"Line {node.lineno}: Only zero-argument super() is permitted.")
                elif fname in BLOCKED_CALL_NAMES:
                    errors.append(f"Line {node.lineno}: Builtin call '{fname}()' is blocked.")
            elif isinstance(node.func, ast.Attribute):
                attr = node.func.attr
                if attr in BLOCKED_CALL_NAMES:
                    errors.append(f"Line {node.lineno}: Method/call '{attr}()' is blocked.")
                elif attr in {"format", "format_map"}:
                    recv = node.func.value
                    if isinstance(recv, ast.Constant) and isinstance(recv.value, str):
                        if _FORMAT_ATTR_RE.search(recv.value):
                            errors.append(f"Line {node.lineno}: Attribute/index traversal inside '.{attr}()' is blocked.")
                    else:
                        errors.append(f"Line {node.lineno}: Dynamic '.{attr}()' calls on non-literal strings are blocked.")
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

    strategy_classes = [
        n for n in tree.body if isinstance(n, ast.ClassDef) and any(_is_strategy_base(b) for b in n.bases)
    ]
    if not strategy_classes:
        errors.append("No Strategy class found. Define a class inheriting from 'BaseStrategy' or 'bt.Strategy'.")
        return ValidationResult(valid=False, errors=errors)

    primary_cls = strategy_classes[0]
    method_names = {item.name for item in primary_cls.body if isinstance(item, ast.FunctionDef)}
    if "next" not in method_names and "nextstart" not in method_names:
        errors.append(f"Class '{primary_cls.name}' must implement a 'next(self)' method.")

    return ValidationResult(valid=len(errors) == 0, errors=errors, class_name=primary_cls.name)

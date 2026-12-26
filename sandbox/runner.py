"""
Per-Run OS-Isolated Strategy Subprocess Runner
==============================================
Parent side (`execute_in_subprocess`):
  - Re-validates user strategy code via hardened AST validator.
  - Spawns a fresh isolated child process (`start_new_session=True`, clean minimal env,
    stdin JSON -> stdout JSON) with strict POSIX `resource.setrlimit` caps:
      * RLIMIT_AS   : memory cap (default 768 MB, configurable)
      * RLIMIT_CPU  : CPU time cap (<= 90s)
      * RLIMIT_NOFILE: 64 open file descriptors
      * RLIMIT_FSIZE: 0 bytes (zero file writes!)
  - Enforces a hard wall-clock timeout and sends `SIGKILL` to the entire process group.

Child side (`__main__`):
  - Injects `app.strategies.base_strategy` shim pointing to `sandbox/base_strategy.py`.
  - Compiles and executes the validated strategy inside Backtrader with strict builtins.
  - Returns sanitized JSON containing equity curve, daily returns, trades, closed trades,
    analytics breakdown, trade analysis, and net trade PnLs.
"""

import builtins as _py_builtins
import inspect
import json
import math
import os
import signal
import subprocess
import sys
import types
from pathlib import Path
from typing import Any, Dict, List, Optional

SANDBOX_DIR = str(Path(__file__).resolve().parent)
if SANDBOX_DIR not in sys.path:
    sys.path.insert(0, SANDBOX_DIR)

from ast_validator import validate_strategy_ast  # noqa: E402


DEFAULT_TIMEOUT_SEC = 45
MAX_TIMEOUT_SEC = 90
# Virtual memory limit for child process (768 MB virtual accommodates glibc/OpenBLAS mmap while blocking RAM bombs)
CHILD_RLIMIT_AS_BYTES = int(os.environ.get("SANDBOX_RLIMIT_AS_MB", "768")) * 1024 * 1024
CHILD_RLIMIT_NOFILE = 64


def _sanitize_json(obj: Any) -> Any:
    import numpy as np

    if obj is None or isinstance(obj, (bool, str)):
        return obj
    if isinstance(obj, np.integer):
        return int(obj)
    if isinstance(obj, np.bool_):
        return bool(obj)
    if isinstance(obj, (float, np.floating)):
        v = float(obj)
        return 0.0 if (math.isnan(v) or math.isinf(v)) else v
    if isinstance(obj, int):
        return obj
    if isinstance(obj, dict):
        return {str(k): _sanitize_json(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_sanitize_json(v) for v in obj]
    return obj


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        f = float(val)
        return default if (math.isnan(f) or math.isinf(f)) else f
    except Exception:
        return default


def _error_result(msg: str) -> Dict[str, Any]:
    return {"status": "error", "error": msg, "message": msg, "sandboxed": True}


def _make_preexec_fn(cpu_limit_sec: int):
    if os.name != "posix":
        return None

    def _apply_limits():
        import resource

        # Start new session / process group so SIGKILL reaps any spawned children cleanly
        try:
            os.setsid()
        except OSError:
            pass

        # Zero file writes allowed
        try:
            resource.setrlimit(resource.RLIMIT_FSIZE, (0, 0))
        except (ValueError, OSError):
            pass

        # CPU seconds cap
        try:
            cpu_cap = max(2, min(int(cpu_limit_sec), MAX_TIMEOUT_SEC))
            resource.setrlimit(resource.RLIMIT_CPU, (cpu_cap, cpu_cap))
        except (ValueError, OSError):
            pass

        # Open file descriptors cap
        try:
            soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
            target = min(CHILD_RLIMIT_NOFILE, hard) if hard > 0 else CHILD_RLIMIT_NOFILE
            resource.setrlimit(resource.RLIMIT_NOFILE, (target, target))
        except (ValueError, OSError):
            pass

        # Virtual address space cap
        try:
            soft, hard = resource.getrlimit(resource.RLIMIT_AS)
            as_limit = CHILD_RLIMIT_AS_BYTES
            if hard != resource.RLIM_INFINITY:
                as_limit = min(as_limit, hard)
            resource.setrlimit(resource.RLIMIT_AS, (as_limit, as_limit))
        except (ValueError, OSError):
            pass

    return _apply_limits


def execute_in_subprocess(payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Parent-side entrypoint: validates AST, spawns isolated child process with rlimits
    and hard timeout, returns parsed JSON dict.
    """
    strategy_code = str(payload.get("strategy_code") or "")
    validation = validate_strategy_ast(strategy_code)
    if not validation.valid:
        return _error_result(f"Strategy failed sandbox AST validation: {'; '.join(validation.errors)}")

    timeout = int(payload.get("timeout_seconds") or DEFAULT_TIMEOUT_SEC)
    timeout = max(1, min(timeout, MAX_TIMEOUT_SEC))

    # Minimal clean environment — ZERO secrets, ZERO DB/Redis/API keys
    clean_env = {
        "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONUNBUFFERED": "1",
        "HOME": "/tmp",
        "TMPDIR": "/tmp",
        "OPENBLAS_NUM_THREADS": "1",
        "OMP_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
        "NUMEXPR_NUM_THREADS": "1",
        "MALLOC_ARENA_MAX": "2",
        "PYTHONPATH": SANDBOX_DIR,
    }
    if os.name == "nt":
        for win_key in ("SYSTEMROOT", "WINDIR", "TEMP", "TMP"):
            if win_key in os.environ:
                clean_env[win_key] = os.environ[win_key]

    runner_script = os.path.join(SANDBOX_DIR, "runner.py")
    input_bytes = json.dumps(payload).encode("utf-8")

    popen_kwargs: Dict[str, Any] = {
        "stdin": subprocess.PIPE,
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "env": clean_env,
        "cwd": SANDBOX_DIR,
    }
    if os.name == "posix":
        popen_kwargs["preexec_fn"] = _make_preexec_fn(timeout)
    else:
        popen_kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)

    proc = subprocess.Popen([sys.executable, "-I", runner_script], **popen_kwargs)
    try:
        stdout_b, stderr_b = proc.communicate(input=input_bytes, timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            if os.name == "posix":
                os.killpg(proc.pid, signal.SIGKILL)
            else:
                proc.kill()
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        try:
            proc.communicate(timeout=2)
        except Exception:
            pass
        return _error_result(f"Strategy execution timed out after {timeout}s and was terminated.")

    stdout_txt = stdout_b.decode("utf-8", errors="replace").strip()
    stderr_txt = stderr_b.decode("utf-8", errors="replace").strip()

    if proc.returncode != 0:
        # Check for rlimit kills (SIGXCPU=24, SIGXFSZ=25, SIGKILL=9, SIGSEGV=11)
        if proc.returncode == -9 or proc.returncode == 137:
            return _error_result("Strategy execution was killed (memory or resource limit exceeded).")
        if proc.returncode == -24 or proc.returncode == 152:
            return _error_result(f"Strategy exceeded CPU time limit ({timeout}s).")
        if proc.returncode == -25 or proc.returncode == 153:
            return _error_result("Strategy attempted a forbidden file write (RLIMIT_FSIZE=0).")
        # Try parsing structured JSON error if child printed one before exiting
        if stdout_txt:
            try:
                parsed = json.loads(stdout_txt.splitlines()[-1])
                if isinstance(parsed, dict) and parsed.get("status") == "error":
                    return parsed
            except Exception:
                pass
        detail = stderr_txt[-400:] if stderr_txt else f"Sandbox subprocess exited with code {proc.returncode}"
        return _error_result(f"Sandboxed strategy execution failed: {detail}")

    if not stdout_txt:
        return _error_result("Sandbox subprocess produced no output.")

    # Parse last JSON line (in case user strategy called print() to stdout)
    for line in reversed(stdout_txt.splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                return json.loads(line)
            except Exception:
                continue

    return _error_result("Sandbox subprocess returned malformed JSON output.")


# ---------------------------------------------------------------------------
# Child-Process Execution Logic (runs inside isolated subprocess only)
# ---------------------------------------------------------------------------

def _install_base_strategy_shim():
    """Expose `app.strategies.base_strategy.BaseStrategy` without importing backend `app`."""
    import base_strategy as _bs

    app_mod = types.ModuleType("app")
    app_strat_mod = types.ModuleType("app.strategies")
    app_bs_mod = types.ModuleType("app.strategies.base_strategy")
    app_bs_mod.BaseStrategy = _bs.BaseStrategy
    app_strat_mod.base_strategy = app_bs_mod
    app_mod.strategies = app_strat_mod

    sys.modules["app"] = app_mod
    sys.modules["app.strategies"] = app_strat_mod
    sys.modules["app.strategies.base_strategy"] = app_bs_mod
    return _bs


def _build_safe_builtins() -> Dict[str, Any]:
    """Provide restricted builtins dict (blocks open/eval/exec/compile/input/breakpoint)."""
    blocked = {
        "open", "eval", "exec", "compile", "input", "breakpoint",
        "globals", "locals", "vars", "dir", "getattr", "setattr", "delattr",
        "memoryview", "exit", "quit", "help",
    }
    allowed = {}
    for name in dir(_py_builtins):
        if name in blocked:
            continue
        allowed[name] = getattr(_py_builtins, name)
    return allowed


def _load_strategy_class_from_code(strategy_code: str, bs_mod):
    import backtrader as bt

    validation = validate_strategy_ast(strategy_code)
    if not validation.valid:
        raise ValueError(f"Strategy failed AST validation: {'; '.join(validation.errors)}")

    mod_name = "sandbox_user_strategy"
    module = types.ModuleType(mod_name)
    module.__dict__["__name__"] = mod_name
    module.__dict__["__builtins__"] = _build_safe_builtins()
    sys.modules[mod_name] = module

    compiled = compile(strategy_code, "<sandbox_strategy>", "exec")
    exec(compiled, module.__dict__)  # noqa: S102 — runs strictly inside OS-isolated sandbox child

    for _, obj in inspect.getmembers(module):
        if inspect.isclass(obj) and issubclass(obj, bt.Strategy) and obj not in (bt.Strategy, bs_mod.BaseStrategy):
            if obj.__module__ == mod_name:
                return obj
    raise ValueError("No valid Backtrader Strategy subclass found in code.")


def _smart_filter_params(strategy_class, params: dict) -> dict:
    valid_params = {}
    if hasattr(strategy_class, 'params'):
        if hasattr(strategy_class.params, '_getkeys'):
            allowed_keys = strategy_class.params._getkeys()
        elif isinstance(strategy_class.params, dict):
            allowed_keys = strategy_class.params.keys()
        else:
            allowed_keys = dict(strategy_class.params).keys()

        key_map = {k.lower().replace('_', ''): k for k in allowed_keys}
        for k, v in (params or {}).items():
            if k in allowed_keys:
                valid_params[k] = v
            else:
                clean_k = k.lower().replace('_', '')
                if clean_k in key_map:
                    valid_params[key_map[clean_k]] = v
    return valid_params


def _wrap_direction_strategy(strategy_class, direction: str):
    if direction not in ("long", "short"):
        return strategy_class
    _base = strategy_class
    _dir = direction

    class DirectionFilteredStrategy(_base):
        def buy(self, *args, **kwargs):
            if _dir == "short" and self.position.size >= 0:
                return None
            return super().buy(*args, **kwargs)

        def sell(self, *args, **kwargs):
            if _dir == "long" and self.position.size <= 0:
                return None
            return super().sell(*args, **kwargs)

    return DirectionFilteredStrategy


def _ohlcv_list_to_df(ohlcv_rows: List[List[Any]]):
    import pandas as pd

    if not ohlcv_rows or len(ohlcv_rows) < 2:
        raise ValueError("Insufficient OHLCV bars supplied to sandbox.")
    df = pd.DataFrame(ohlcv_rows, columns=['time', 'open', 'high', 'low', 'close', 'volume'])
    df['datetime'] = pd.to_datetime(df['time'], unit='s', utc=True).dt.tz_localize(None)
    df.set_index('datetime', inplace=True)
    df = df[['open', 'high', 'low', 'close', 'volume']].astype(float)
    df.sort_index(inplace=True)
    return df


def _extract_closed_trades_and_breakdown(strategy, df, stop_loss: float):
    import backtrader as bt
    import numpy as np
    import pandas as pd

    closed_trades = []
    breakdown = {
        "expectancy": 0.0,
        "sqn": 0.0,
        "max_consecutive_wins": 0,
        "max_consecutive_losses": 0,
        "avg_duration_hours": 0.0,
        "by_weekday": [],
        "by_hour": [],
    }
    trade_pnls = []

    if not hasattr(strategy, '_trades'):
        return closed_trades, breakdown, trade_pnls

    raw_trades = []
    for feed in strategy._trades:
        raw_trades.extend(strategy._trades[feed][0])

    pnls = []
    durations_sec = []
    weekday_map = {i: {"day": name, "trades": 0, "wins": 0, "pnl": 0.0} for i, name in enumerate(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])}
    hour_map = {h: {"hour": f"{h:02d}:00", "trades": 0, "wins": 0, "pnl": 0.0} for h in range(24)}

    for idx, t in enumerate(raw_trades):
        try:
            dt_open = bt.num2date(t.dtopen)
            dt_close = bt.num2date(t.dtclose)
            entry_ts = int(dt_open.timestamp())
            exit_ts = int(dt_close.timestamp())

            hist = getattr(t, 'history', []) or []
            is_long = bool(getattr(t, 'long', True))
            entry_price = _safe_float(getattr(t, 'price', 0.0), 0.0)
            exit_price = entry_price
            trade_size = abs(_safe_float(getattr(t, 'size', 0.0), 0.0))

            if hist:
                first_ev = getattr(hist[0], 'event', None)
                last_ev = getattr(hist[-1], 'event', None)
                if first_ev is not None:
                    raw_sz = _safe_float(getattr(first_ev, 'size', 0.0), 0.0)
                    if raw_sz != 0:
                        is_long = raw_sz > 0
                        trade_size = abs(raw_sz)
                    if getattr(first_ev, 'price', None):
                        entry_price = _safe_float(first_ev.price, entry_price)
                if last_ev is not None and getattr(last_ev, 'price', None):
                    exit_price = _safe_float(last_ev.price, exit_price)

            pnl_gross = _safe_float(getattr(t, 'pnl', 0.0), 0.0)
            pnl_net = _safe_float(getattr(t, 'pnlcomm', pnl_gross), pnl_gross)
            commission_paid = _safe_float(getattr(t, 'commission', 0.0), 0.0)
            notional = entry_price * trade_size
            ret_pct = (pnl_net / notional * 100.0) if notional > 0 else 0.0
            dur_sec = max(0, exit_ts - entry_ts)
            durations_sec.append(dur_sec)

            mae_pct = 0.0
            mfe_pct = 0.0
            if entry_price > 0 and not df.empty:
                try:
                    o_cmp = pd.Timestamp(dt_open).tz_localize(None)
                    c_cmp = pd.Timestamp(dt_close).tz_localize(None)
                    window = df.loc[o_cmp:c_cmp]
                    if not window.empty:
                        max_h = _safe_float(window['high'].max(), entry_price)
                        min_l = _safe_float(window['low'].min(), entry_price)
                        if is_long:
                            mfe_pct = max(0.0, (max_h - entry_price) / entry_price * 100.0)
                            mae_pct = min(0.0, (min_l - entry_price) / entry_price * 100.0)
                        else:
                            mfe_pct = max(0.0, (entry_price - min_l) / entry_price * 100.0)
                            mae_pct = min(0.0, (entry_price - max_h) / entry_price * 100.0)
                except Exception:
                    pass

            r_mult = round(ret_pct / stop_loss, 2) if stop_loss and stop_loss > 0 else None

            closed_trades.append({
                "id": idx + 1,
                "side": "LONG" if is_long else "SHORT",
                "entry_time": entry_ts,
                "exit_time": exit_ts,
                "entry_price": round(entry_price, 6),
                "exit_price": round(exit_price, 6),
                "size": round(trade_size, 6),
                "pnl": round(pnl_gross, 2),
                "pnl_net": round(pnl_net, 2),
                "commission": round(commission_paid, 4),
                "return_pct": round(ret_pct, 2),
                "duration_bars": int(getattr(t, 'barlen', 0) or 0),
                "duration_seconds": dur_sec,
                "mae_pct": round(mae_pct, 2),
                "mfe_pct": round(mfe_pct, 2),
                "r_multiple": r_mult,
            })

            pnls.append(pnl_net)
            trade_pnls.append(pnl_net)
            wd = dt_open.weekday()
            hr = dt_open.hour
            weekday_map[wd]["trades"] += 1
            weekday_map[wd]["pnl"] += pnl_net
            if pnl_net > 0:
                weekday_map[wd]["wins"] += 1
            hour_map[hr]["trades"] += 1
            hour_map[hr]["pnl"] += pnl_net
            if pnl_net > 0:
                hour_map[hr]["wins"] += 1
        except Exception:
            continue

    if pnls:
        pnl_arr = np.array(pnls, dtype=float)
        wins = pnl_arr[pnl_arr > 0]
        losses = pnl_arr[pnl_arr <= 0]
        win_prob = len(wins) / len(pnl_arr)
        avg_w = float(np.mean(wins)) if len(wins) else 0.0
        avg_l = float(np.mean(losses)) if len(losses) else 0.0
        breakdown["expectancy"] = round((win_prob * avg_w) + ((1.0 - win_prob) * avg_l), 2)
        std_pnl = float(np.std(pnl_arr))
        breakdown["sqn"] = round((math.sqrt(len(pnl_arr)) * float(np.mean(pnl_arr)) / std_pnl), 2) if std_pnl > 0 else 0.0

        cur_w = cur_l = max_w = max_l = 0
        for p in pnls:
            if p > 0:
                cur_w += 1
                cur_l = 0
                max_w = max(max_w, cur_w)
            else:
                cur_l += 1
                cur_w = 0
                max_l = max(max_l, cur_l)
        breakdown["max_consecutive_wins"] = max_w
        breakdown["max_consecutive_losses"] = max_l
        breakdown["avg_duration_hours"] = round((sum(durations_sec) / len(durations_sec)) / 3600.0, 2) if durations_sec else 0.0

    breakdown["by_weekday"] = [
        {"day": v["day"], "trades": v["trades"], "win_rate": round((v["wins"] / v["trades"] * 100.0), 1) if v["trades"] else 0.0, "pnl": round(v["pnl"], 2)}
        for v in weekday_map.values()
    ]
    breakdown["by_hour"] = [
        {"hour": v["hour"], "trades": v["trades"], "win_rate": round((v["wins"] / v["trades"] * 100.0), 1) if v["trades"] else 0.0, "pnl": round(v["pnl"], 2)}
        for v in hour_map.values() if v["trades"] > 0
    ]
    return closed_trades, breakdown, trade_pnls


def _format_trade_analysis(strategy, initial_cash: float) -> Dict[str, Any]:
    try:
        analysis = strategy.analyzers.trades.get_analysis()

        def get(d, keys, default=0):
            for k in keys:
                if isinstance(d, dict):
                    d = d.get(k, default)
                else:
                    return default
            return d

        def extract_count(side_dict, key):
            if not isinstance(side_dict, dict):
                return 0
            val = side_dict.get(key, 0)
            if isinstance(val, dict):
                return int(val.get('total', 0) or 0)
            return int(val or 0)

        total = analysis.get('total', {})
        won = analysis.get('won', {})
        lost = analysis.get('lost', {})
        pnl = analysis.get('pnl', {})
        long_t = analysis.get('long', {})
        short_t = analysis.get('short', {})

        total_closed = int(total.get('closed', 0) or 0)
        total_open = int(total.get('open', 0) or 0)
        total_won = int(won.get('total', 0) or 0)
        total_lost = int(lost.get('total', 0) or 0)
        win_rate = (total_won / total_closed * 100.0) if total_closed > 0 else 0.0

        gross_pnl = _safe_float(get(pnl, ['gross', 'total']), 0.0)
        net_pnl = _safe_float(get(pnl, ['net', 'total']), 0.0)
        avg_pnl = _safe_float(get(pnl, ['net', 'average']), 0.0)
        avg_win_trade = _safe_float(get(won, ['pnl', 'average']), 0.0)
        avg_loss_trade = _safe_float(get(lost, ['pnl', 'average']), 0.0)
        ratio_avg_win_loss = abs(avg_win_trade / avg_loss_trade) if avg_loss_trade != 0 else 0.0
        largest_win_value = _safe_float(get(won, ['pnl', 'max']), 0.0)
        largest_loss_value = _safe_float(get(lost, ['pnl', 'max']), 0.0)

        largest_win_percent = 0.0
        largest_loss_percent = 0.0
        if hasattr(strategy, '_trades'):
            all_trades = []
            for feed in strategy._trades:
                all_trades.extend(strategy._trades[feed][0])
            for t in all_trades:
                hist = getattr(t, 'history', []) or []
                notional = 0.0
                if hist:
                    first_ev = getattr(hist[0], 'event', None)
                    if first_ev is not None:
                        notional = abs(_safe_float(getattr(first_ev, 'price', 0.0), 0.0) * _safe_float(getattr(first_ev, 'size', 0.0), 0.0))
                if notional <= 0 and initial_cash > 0:
                    notional = initial_cash
                if notional > 0:
                    trade_net = _safe_float(getattr(t, 'pnlcomm', getattr(t, 'pnl', 0.0)), 0.0)
                    roi = (trade_net / notional) * 100.0
                    if roi > largest_win_percent:
                        largest_win_percent = roi
                    if roi < largest_loss_percent:
                        largest_loss_percent = roi

        return {
            "total_closed": total_closed,
            "total_open": total_open,
            "total_won": total_won,
            "total_lost": total_lost,
            "win_rate": round(win_rate, 2),
            "long_trades_total": extract_count(long_t, 'total'),
            "long_trades_won": extract_count(long_t, 'won'),
            "short_trades_total": extract_count(short_t, 'total'),
            "short_trades_won": extract_count(short_t, 'won'),
            "gross_profit": round(gross_pnl, 2),
            "net_profit": round(net_pnl, 2),
            "avg_pnl": round(avg_pnl, 2),
            "avg_win": round(avg_win_trade, 2),
            "avg_loss": round(avg_loss_trade, 2),
            "ratio_avg_win_loss": round(ratio_avg_win_loss, 2),
            "largest_win_value": round(largest_win_value, 2),
            "largest_loss_value": round(largest_loss_value, 2),
            "largest_win_percent": round(largest_win_percent, 2),
            "largest_loss_percent": round(largest_loss_percent, 2),
        }
    except Exception:
        return {}


def _run_child(payload: Dict[str, Any]) -> Dict[str, Any]:
    import backtrader as bt

    bs_mod = _install_base_strategy_shim()

    initial_cash = _safe_float(payload.get("initial_cash"), 0.0)
    if initial_cash <= 0:
        return _error_result("initial_cash must be greater than 0.")

    commission = max(0.0, _safe_float(payload.get("commission"), 0.001))
    slippage = max(0.0, _safe_float(payload.get("slippage"), 0.0))
    leverage = max(1.0, _safe_float(payload.get("leverage"), 1.0))
    stop_loss = max(0.0, _safe_float(payload.get("stop_loss"), 0.0))
    take_profit = max(0.0, _safe_float(payload.get("take_profit"), 0.0))
    trailing_stop = max(0.0, _safe_float(payload.get("trailing_stop"), 0.0))
    position_sizing = str(payload.get("position_sizing") or "percent")
    position_size_value = _safe_float(payload.get("position_size_value"), 90.0)
    direction = str(payload.get("direction") or "both")
    secondary_timeframe = payload.get("secondary_timeframe")
    fast_mode = bool(payload.get("fast_mode", False))

    df = _ohlcv_list_to_df(payload.get("ohlcv") or [])
    strategy_class = _load_strategy_class_from_code(str(payload.get("strategy_code") or ""), bs_mod)

    clean_params = {}
    for k, v in (payload.get("params") or {}).items():
        if isinstance(v, bool):
            clean_params[k] = v
            continue
        try:
            f_val = float(v)
            clean_params[k] = int(f_val) if f_val.is_integer() and not isinstance(v, float) else f_val
        except Exception:
            clean_params[k] = v

    if stop_loss > 0:
        clean_params['stop_loss'] = stop_loss
    if take_profit > 0:
        clean_params['take_profit'] = take_profit
    if trailing_stop > 0:
        clean_params['trailing_stop'] = trailing_stop

    valid_params = _smart_filter_params(strategy_class, clean_params)
    for rk in ('stop_loss', 'take_profit', 'trailing_stop'):
        if rk in clean_params:
            valid_params[rk] = clean_params[rk]

    cerebro = bt.Cerebro(tradehistory=not fast_mode, stdstats=False)
    data_feed = bt.feeds.PandasData(dataname=df)
    cerebro.adddata(data_feed)

    if payload.get("secondary_ohlcv"):
        sec_df = _ohlcv_list_to_df(payload["secondary_ohlcv"])
        cerebro.adddata(bt.feeds.PandasData(dataname=sec_df), name=f"TF_{secondary_timeframe or 'SEC'}")
    elif secondary_timeframe:
        tf_map = {
            "1m": (bt.TimeFrame.Minutes, 1), "5m": (bt.TimeFrame.Minutes, 5),
            "15m": (bt.TimeFrame.Minutes, 15), "30m": (bt.TimeFrame.Minutes, 30),
            "1h": (bt.TimeFrame.Minutes, 60), "4h": (bt.TimeFrame.Minutes, 240),
            "1d": (bt.TimeFrame.Days, 1), "1w": (bt.TimeFrame.Weeks, 1),
        }
        if secondary_timeframe in tf_map:
            bt_tf, comp = tf_map[secondary_timeframe]
            cerebro.resampledata(data_feed, timeframe=bt_tf, compression=comp, name=f"TF_{secondary_timeframe}")

    run_cls = _wrap_direction_strategy(strategy_class, direction)
    cerebro.addstrategy(run_cls, **valid_params)

    cerebro.broker.setcash(initial_cash)
    # Keep stocklike=True with leverage: Backtrader's stocklike=False without an
    # explicit margin= defaults to $1.00 fixed margin per unit, rejecting orders
    # with Margin errors on sub-$1 assets (DOGE, SHIB, PEPE, etc.). With
    # stocklike=True, Backtrader computes percentage margin = price * size / leverage.
    cerebro.broker.setcommission(
        commission=commission,
        commtype=bt.CommInfoBase.COMM_PERC,
        leverage=leverage,
        stocklike=True,
    )
    if slippage > 0:
        cerebro.broker.set_slippage_perc(perc=slippage)

    cerebro.addsizer(
        bs_mod.FractionalPercentSizer,
        percents=position_size_value if position_sizing == 'percent' else 90,
        mode=position_sizing,
        value=position_size_value,
        stop_loss=stop_loss,
        leverage=leverage,
    )

    cerebro.addanalyzer(bt.analyzers.TradeAnalyzer, _name="trades")
    cerebro.addanalyzer(bt.analyzers.DrawDown, _name="drawdown")
    cerebro.addanalyzer(bt.analyzers.SharpeRatio, _name="sharpe", riskfreerate=0.0)
    if not fast_mode:
        cerebro.addanalyzer(bt.analyzers.TimeReturn, _name="timereturn", timeframe=bt.TimeFrame.Days)
        cerebro.addanalyzer(bt.analyzers.Transactions, _name="transactions")
        cerebro.addanalyzer(bs_mod.EquityAnalyzer, _name="equity_curve")

    start_value = cerebro.broker.getvalue()
    results = cerebro.run()
    strat = results[0]
    end_value = max(0.0, _safe_float(cerebro.broker.getvalue(), start_value))
    profit_percent = round(((end_value - start_value) / start_value) * 100.0, 2) if start_value > 0 else 0.0

    dd_anal = strat.analyzers.drawdown.get_analysis()
    max_dd_bt = min(100.0, max(0.0, _safe_float(dd_anal.get('max', {}).get('drawdown', 0.0), 0.0)))
    sharpe_anal = strat.analyzers.sharpe.get_analysis()
    sharpe_bt = _safe_float(sharpe_anal.get('sharperatio', 0.0), 0.0)

    trade_analysis = _format_trade_analysis(strat, initial_cash=initial_cash)

    if fast_mode:
        return _sanitize_json({
            "status": "success",
            "sandboxed": True,
            "initial_cash": initial_cash,
            "final_value": round(end_value, 2),
            "profit_percent": profit_percent,
            "max_drawdown_bt": round(max_dd_bt, 2),
            "sharpe_bt": round(sharpe_bt, 2),
            "total_trades": trade_analysis.get("total_closed", 0),
            "win_rate": trade_analysis.get("win_rate", 0.0),
            "total_candles": len(df),
        })

    # Full single-run payload
    executed_trades = list(getattr(strat, 'trade_history', []) or [])
    if not executed_trades:
        trans_anal = strat.analyzers.transactions.get_analysis()
        for dt, trans_list in trans_anal.items():
            for trans in trans_list:
                size = _safe_float(trans[0], 0.0)
                price = _safe_float(trans[1], 0.0)
                executed_trades.append({
                    "type": "buy" if size > 0 else "sell",
                    "price": price,
                    "size": abs(size),
                    "time": int(dt.timestamp()),
                })
        executed_trades.sort(key=lambda x: x['time'])

    equity_curve = strat.analyzers.equity_curve.get_analysis()
    if not equity_curve:
        equity_curve = [{"time": int(df.index[0].timestamp()), "value": round(initial_cash, 2)}]

    tr_anal = strat.analyzers.timereturn.get_analysis()
    daily_returns = {}
    for dt_key, ret_val in tr_anal.items():
        try:
            daily_returns[dt_key.isoformat()] = _safe_float(ret_val, 0.0)
        except Exception:
            continue

    closed_trades, analytics_breakdown, trade_pnls = _extract_closed_trades_and_breakdown(strat, df, stop_loss)

    return _sanitize_json({
        "status": "success",
        "sandboxed": True,
        "initial_cash": initial_cash,
        "final_value": round(end_value, 2),
        "profit_percent": profit_percent,
        "max_drawdown_bt": round(max_dd_bt, 2),
        "sharpe_bt": round(sharpe_bt, 2),
        "total_candles": len(df),
        "total_trades": trade_analysis.get("total_closed", 0),
        "trades_log": executed_trades,
        "closed_trades": closed_trades,
        "analytics_breakdown": analytics_breakdown,
        "trade_analysis": trade_analysis,
        "equity_curve": equity_curve,
        "daily_returns": daily_returns,
        "trade_pnls": trade_pnls,
    })


if __name__ == "__main__":
    try:
        raw_in = sys.stdin.read()
        req = json.loads(raw_in)
        out = _run_child(req)
    except MemoryError:
        out = _error_result("Strategy exceeded sandbox memory limit.")
    except Exception as exc:
        err_lower = str(exc).lower()
        if "array index out of range" in err_lower or "list index out of range" in err_lower or "array assignment index out of range" in err_lower:
            out = _error_result("Critical Error: 'Index Out of Range'. Ensure sufficient candles and define all indicators inside __init__(), not next().")
        else:
            out = _error_result(f"Backtest execution failed: {exc}")
    sys.stdout.write(json.dumps(out, allow_nan=False) + "\n")
    sys.stdout.flush()

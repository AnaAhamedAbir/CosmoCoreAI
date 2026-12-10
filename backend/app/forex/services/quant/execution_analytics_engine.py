"""
Module #8 — Live Account Execution Overlay (MFE / MAE & Slippage Quant Analyzer).

Self-contained institutional quant engine that:
  1. Assembles raw Exness/OANDA deal fills (`/v1/history/accounts/{id}/deals`), live open
     positions, and DB `ForexTrade` records into canonical per-position trade lifecycles.
  2. Aligns every trade onto the loaded OHLC candle series to measure exact:
       - MFE (Maximum Favorable Excursion in price, pips, and R-multiples + peak timestamp)
       - MAE (Maximum Adverse Excursion in price, pips, and R-multiples + peak timestamp)
       - Profit Capture Efficiency % & Giveback Pips
       - Entry Timing Precision Score (0..100)
       - Estimated Fill Slippage (pips vs intra-bar interpolated benchmark)
       - Realized Commission + Swap Cost Drag ($ & % of gross profit)
  3. Calibrates quantitative Stop-Loss & Take-Profit targets:
       - Optimal SL = 80th percentile of winning trades' MAE * 1.10 safety buffer
       - Optimal TP = 65th percentile of winning trades' MFE
       - Edge Ratio (E-Ratio = Avg MFE / Avg MAE) & Composite Execution Grade (A+..D)
  4. Provides an optional pure Tilt / Slippage Execution Guard for automated risk management.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

from app.forex.services.base_broker import (
    ForexCandle,
    get_pip_size,
    get_price_decimals,
    to_canonical_pair,
)

TIMEFRAME_SECONDS_MAP: Dict[str, int] = {
    "1s": 1,
    "5s": 5,
    "15s": 15,
    "1m": 60,
    "3m": 180,
    "5m": 300,
    "10m": 600,
    "15m": 900,
    "30m": 1800,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "1d": 86400,
    "1w": 604800,
    "1M": 2592000,
}


def parse_utc_timestamp(value: Any) -> Optional[int]:
    """Parse datetime, ISO-8601 string, Unix seconds, or Unix milliseconds into UTC epoch seconds."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        v = float(value)
        if not math.isfinite(v) or v <= 0:
            return None
        if v > 1e11:
            v /= 1000.0
        return int(v)
    if isinstance(value, datetime):
        dt = value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)
        return int(dt.timestamp())
    if isinstance(value, str):
        s = value.strip()
        if not s:
            return None
        # Numeric string
        try:
            v = float(s)
            if math.isfinite(v) and v > 0:
                if v > 1e11:
                    v /= 1000.0
                return int(v)
        except ValueError:
            pass
        # ISO-8601 string
        try:
            iso = s.replace("Z", "+00:00")
            dt = datetime.fromisoformat(iso)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return int(dt.timestamp())
        except ValueError:
            return None
    return None


def _normalize_side(raw: Any) -> str:
    s = str(raw or "").strip().upper()
    if s in ("BUY", "LONG", "BID", "0"):
        return "BUY"
    if s in ("SELL", "SHORT", "ASK", "1"):
        return "SELL"
    return "BUY"


def _opposite_side(side: str) -> str:
    return "SELL" if side == "BUY" else "BUY"


def _percentile(values: Sequence[float], pct: float) -> float:
    """Linear-interpolated percentile (0..100) safe for small arrays."""
    if not values:
        return 0.0
    ordered = sorted(float(v) for v in values if math.isfinite(float(v)))
    if not ordered:
        return 0.0
    if len(ordered) == 1:
        return ordered[0]
    k = max(0.0, min(100.0, pct)) / 100.0 * (len(ordered) - 1)
    lo = int(math.floor(k))
    hi = int(math.ceil(k))
    if lo == hi:
        return ordered[lo]
    frac = k - lo
    return ordered[lo] * (1.0 - frac) + ordered[hi] * frac


def _pip_value_per_lot_usd(symbol: str, ref_price: float) -> float:
    """Approximate USD value of 1 pip for 1.00 standard lot (used for slippage cost estimation)."""
    canon = to_canonical_pair(symbol)
    if canon.endswith("/USD"):
        if canon.startswith("XAU/"):
            return 10.0  # 100 oz * 0.1 pip = $10/pip per standard lot
        if canon.startswith("XAG/"):
            return 500.0 * 0.1  # approximate
        if canon.startswith(("BTC/", "ETH/")):
            return 1.0
        return 10.0
    if canon.endswith("/JPY"):
        px = ref_price if ref_price > 10.0 else 150.0
        return round((1000.0 / px), 4)
    if canon.startswith("USD/"):
        px = ref_price if ref_price > 0.2 else 1.0
        return round(10.0 / px, 4)
    return 10.0


def _infer_bar_interval(candles: Sequence[ForexCandle], timeframe: str) -> int:
    if len(candles) >= 2:
        diffs = [
            int(candles[i].time) - int(candles[i - 1].time)
            for i in range(1, min(len(candles), 40))
            if int(candles[i].time) > int(candles[i - 1].time)
        ]
        if diffs:
            diffs.sort()
            med = diffs[len(diffs) // 2]
            if med > 0:
                return med
    return TIMEFRAME_SECONDS_MAP.get(timeframe, 900)


def _find_candle_index(candles: Sequence[ForexCandle], ts: int, bar_sec: int) -> Optional[int]:
    """Binary search for the candle covering `ts` (`c.time <= ts < c.time + bar_sec`)."""
    if not candles:
        return None
    first_t = int(candles[0].time)
    last_t = int(candles[-1].time)
    # Allow slight tolerance (up to 1 bar before first candle or 2 bars after last open candle)
    if ts < first_t - bar_sec or ts > last_t + bar_sec * 2:
        return None
    lo, hi = 0, len(candles) - 1
    ans = 0
    while lo <= hi:
        mid = (lo + hi) // 2
        if int(candles[mid].time) <= ts:
            ans = mid
            lo = mid + 1
        else:
            hi = mid - 1
    return ans


def assemble_broker_deals_to_trades(
    symbol: str,
    broker_deals: Optional[Sequence[Dict[str, Any]]] = None,
    db_trades: Optional[Sequence[Dict[str, Any]]] = None,
    open_positions: Optional[Sequence[Dict[str, Any]]] = None,
    include_paper: bool = True,
) -> List[Dict[str, Any]]:
    """
    Combine Exness/OANDA deals, live open positions, and DB `ForexTrade` dicts into
    unified normalized trade lifecycles for `symbol` (deduplicated by `position_id`).
    """
    target = to_canonical_pair(symbol)
    db_by_pos: Dict[str, Dict[str, Any]] = {}
    db_list: List[Dict[str, Any]] = []

    for row in db_trades or []:
        pair = to_canonical_pair(row.get("pair") or row.get("symbol") or "")
        if pair != target:
            continue
        is_paper = bool(row.get("is_paper", False))
        if is_paper and not include_paper:
            continue
        norm = {
            "trade_id": f"db-{row.get('id')}",
            "position_id": str(row.get("external_position_id") or f"DB-{row.get('id')}"),
            "symbol": target,
            "side": _normalize_side(row.get("side")),
            "lot_size": float(row.get("lot_size") or row.get("volume") or 0.01),
            "entry_price": float(row.get("entry_price") or 0.0),
            "exit_price": float(row["exit_price"]) if row.get("exit_price") not in (None, 0, "") else None,
            "stop_loss": float(row["stop_loss"]) if row.get("stop_loss") not in (None, 0, "") else None,
            "take_profit": float(row["take_profit"]) if row.get("take_profit") not in (None, 0, "") else None,
            "pnl_usd": float(row.get("pnl") or 0.0),
            "commission_usd": float(row.get("commission") or 0.0),
            "swap_usd": float(row.get("swap_fee") or row.get("swap") or 0.0),
            "status": str(row.get("status") or "CLOSED").upper(),
            "is_paper": is_paper,
            "source": "paper_db" if is_paper else "db_live",
            "entry_time": parse_utc_timestamp(row.get("opened_at") or row.get("open_time")),
            "exit_time": parse_utc_timestamp(row.get("closed_at") or row.get("close_time")),
            "bot_id": row.get("bot_id"),
            "comment": row.get("comment"),
        }
        if norm["entry_price"] <= 0 or norm["entry_time"] is None:
            continue
        db_list.append(norm)
        ext_pid = str(row.get("external_position_id") or "").strip()
        if ext_pid:
            db_by_pos[ext_pid] = norm

    # Group broker deals by position_id
    grouped_deals: Dict[str, List[Dict[str, Any]]] = {}
    for d in broker_deals or []:
        sym = to_canonical_pair(d.get("symbol") or d.get("instrument") or "")
        if sym != target:
            continue
        px = float(d.get("price") or 0.0)
        ts = parse_utc_timestamp(d.get("time") or d.get("create_time"))
        if px <= 0 or ts is None:
            continue
        pid = str(d.get("position_id") or d.get("order_id") or d.get("deal_id") or "").strip()
        if not pid:
            continue
        grouped_deals.setdefault(pid, []).append({**d, "_ts": ts, "_px": px})

    open_pos_by_id: Dict[str, Dict[str, Any]] = {}
    for p in open_positions or []:
        sym = to_canonical_pair(p.get("symbol") or p.get("pair") or "")
        if sym != target:
            continue
        pid = str(p.get("position_id") or "").strip()
        if pid:
            open_pos_by_id[pid] = p

    assembled: Dict[str, Dict[str, Any]] = {}

    for pid, deals in grouped_deals.items():
        deals.sort(key=lambda x: x["_ts"])
        db_match = db_by_pos.get(pid)
        open_match = open_pos_by_id.get(pid)

        # Classify entry vs exit legs
        entry_legs: List[Dict[str, Any]] = []
        exit_legs: List[Dict[str, Any]] = []

        if len(deals) >= 2:
            for idx, d in enumerate(deals):
                entry_flag = str(d.get("entry") or "").strip().lower()
                deal_type = str(d.get("type") or "").strip().lower()
                profit_val = float(d.get("profit") or 0.0)
                if entry_flag == "in" or (idx == 0 and entry_flag != "out" and deal_type != "close"):
                    entry_legs.append(d)
                elif entry_flag in ("out", "inout") or deal_type == "close" or abs(profit_val) > 1e-9 or idx > 0:
                    exit_legs.append(d)
                else:
                    entry_legs.append(d)
            if not entry_legs:
                entry_legs = [deals[0]]
                exit_legs = deals[1:]
        else:
            d0 = deals[0]
            entry_flag = str(d0.get("entry") or "").strip().lower()
            deal_type = str(d0.get("type") or "").strip().lower()
            profit_val = float(d0.get("profit") or 0.0)
            is_close_only = (
                entry_flag == "out"
                or deal_type == "close"
                or (abs(profit_val) > 1e-9 and pid not in open_pos_by_id)
            )
            if is_close_only:
                exit_legs = [d0]
            else:
                entry_legs = [d0]

        if entry_legs:
            tot_in_vol = sum(max(0.0, float(x.get("volume") or 0.0)) for x in entry_legs)
            entry_price = (
                sum(x["_px"] * max(0.0, float(x.get("volume") or 0.0)) for x in entry_legs) / tot_in_vol
                if tot_in_vol > 0
                else entry_legs[0]["_px"]
            )
            entry_time = entry_legs[0]["_ts"]
            side = _normalize_side(entry_legs[0].get("side") or (db_match["side"] if db_match else "BUY"))
            lot_size = tot_in_vol if tot_in_vol > 0 else float(entry_legs[0].get("volume") or 0.01)
        elif db_match:
            # Close deal matched to earlier DB entry!
            entry_price = db_match["entry_price"]
            entry_time = db_match["entry_time"]
            side = db_match["side"]
            lot_size = db_match["lot_size"]
        elif exit_legs:
            # Single closing deal whose open fell outside lookback — infer entry price from realized profit
            d_close = exit_legs[0]
            close_dir = _normalize_side(d_close.get("side"))
            deal_type = str(d_close.get("type") or "").strip().lower()
            # OANDA closed trade returns original direction directly; Exness close deal direction is opposite
            side = close_dir if deal_type == "close" else _opposite_side(close_dir)
            close_px = d_close["_px"]
            lot_size = float(d_close.get("volume") or 0.01)
            deal_profit = sum(float(x.get("profit") or 0.0) for x in exit_legs)
            pip_sz = get_pip_size(target)
            pip_val = _pip_value_per_lot_usd(target, close_px)
            inferred_entry = close_px
            if abs(deal_profit) > 0.01 and lot_size > 0 and pip_val > 0 and pip_sz > 0:
                est_pips = deal_profit / (lot_size * pip_val)
                cand_entry = close_px - est_pips * pip_sz if side == "BUY" else close_px + est_pips * pip_sz
                if cand_entry > 0 and abs(cand_entry - close_px) / close_px <= 0.15:
                    inferred_entry = cand_entry
            entry_price = inferred_entry
            entry_time = d_close["_ts"]
        else:
            continue

        total_profit = sum(float(x.get("profit") or 0.0) for x in deals)
        total_comm = sum(float(x.get("commission") or 0.0) for x in deals)
        total_swap = sum(float(x.get("swap") or 0.0) for x in deals)

        if exit_legs and open_match is None:
            tot_out_vol = sum(max(0.0, float(x.get("volume") or 0.0)) for x in exit_legs)
            exit_price = (
                sum(x["_px"] * max(0.0, float(x.get("volume") or 0.0)) for x in exit_legs) / tot_out_vol
                if tot_out_vol > 0
                else exit_legs[-1]["_px"]
            )
            exit_time = exit_legs[-1]["_ts"]
            status = "CLOSED"
        else:
            exit_price = None
            exit_time = None
            status = "OPEN"

        assembled[pid] = {
            "trade_id": f"deal-{pid}",
            "position_id": pid,
            "symbol": target,
            "side": side,
            "lot_size": round(lot_size, 4),
            "entry_price": entry_price,
            "exit_price": exit_price,
            "stop_loss": (
                float(open_match["stop_loss"])
                if open_match and open_match.get("stop_loss")
                else (db_match["stop_loss"] if db_match else None)
            ),
            "take_profit": (
                float(open_match["take_profit"])
                if open_match and open_match.get("take_profit")
                else (db_match["take_profit"] if db_match else None)
            ),
            "pnl_usd": (
                float(open_match.get("unrealized_pnl") or 0.0)
                if status == "OPEN" and open_match
                else total_profit
            ),
            "commission_usd": total_comm if abs(total_comm) > 0 else (db_match["commission_usd"] if db_match else 0.0),
            "swap_usd": total_swap if abs(total_swap) > 0 else (db_match["swap_usd"] if db_match else 0.0),
            "status": status,
            "is_paper": False,
            "source": "broker_deals",
            "entry_time": entry_time,
            "exit_time": exit_time,
            "bot_id": db_match["bot_id"] if db_match else None,
            "comment": deals[0].get("comment") or (db_match["comment"] if db_match else None),
        }

    # Add live open broker positions not yet represented in deals
    for pid, p in open_pos_by_id.items():
        if pid in assembled:
            continue
        is_paper = bool(p.get("is_paper", False))
        if is_paper and not include_paper:
            continue
        open_px = float(p.get("open_price") or p.get("entry_price") or 0.0)
        open_ts = parse_utc_timestamp(p.get("open_time") or p.get("opened_at"))
        if open_px <= 0 or open_ts is None:
            continue
        db_match = db_by_pos.get(pid)
        assembled[pid] = {
            "trade_id": f"pos-{pid}",
            "position_id": pid,
            "symbol": target,
            "side": _normalize_side(p.get("side")),
            "lot_size": round(float(p.get("volume") or p.get("lot_size") or 0.01), 4),
            "entry_price": open_px,
            "exit_price": None,
            "stop_loss": float(p["stop_loss"]) if p.get("stop_loss") else (db_match["stop_loss"] if db_match else None),
            "take_profit": float(p["take_profit"]) if p.get("take_profit") else (db_match["take_profit"] if db_match else None),
            "pnl_usd": float(p.get("unrealized_pnl") or 0.0),
            "commission_usd": float(p.get("commission") or 0.0),
            "swap_usd": float(p.get("swap") or 0.0),
            "status": "OPEN",
            "is_paper": is_paper,
            "source": "paper_db" if is_paper else "broker_deals",
            "entry_time": open_ts,
            "exit_time": None,
            "bot_id": db_match["bot_id"] if db_match else None,
            "comment": p.get("comment") or (db_match["comment"] if db_match else None),
        }

    # Add remaining DB trades (paper or live DB trades not in broker deals)
    for row in db_list:
        pid = row["position_id"]
        if pid in assembled:
            continue
        assembled[pid] = row

    result = list(assembled.values())
    result.sort(key=lambda t: (t["entry_time"] or 0, t["exit_time"] or 0))
    return result


def build_execution_analytics_snapshot(
    broker: str,
    symbol: str,
    timeframe: str,
    candles: Sequence[ForexCandle],
    trades: Sequence[Dict[str, Any]],
    spot_override: Optional[float] = None,
    live_spread_pips: Optional[float] = None,
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Compute per-trade MFE / MAE excursion brackets, fill slippage, cost drag,
    and SL / TP optimization insights aligned to the loaded OHLC chart candles.
    """
    canon = to_canonical_pair(symbol)
    pip = get_pip_size(canon)
    decimals = get_price_decimals(canon)
    bar_sec = _infer_bar_interval(candles, timeframe)

    latest_candle = candles[-1] if candles else None
    latest_close = float(spot_override) if (spot_override and spot_override > 0) else (
        float(latest_candle.close) if latest_candle else 0.0
    )
    latest_time = int(latest_candle.time) if latest_candle else 0
    first_time = int(candles[0].time) if candles else 0

    analyzed_trades: List[Dict[str, Any]] = []
    sources_seen = set()

    for raw in trades:
        entry_price = float(raw.get("entry_price") or 0.0)
        entry_ts = parse_utc_timestamp(raw.get("entry_time"))
        if entry_price <= 0 or entry_ts is None:
            continue

        side = _normalize_side(raw.get("side"))
        status = str(raw.get("status") or "CLOSED").upper()
        if status == "CANCELLED":
            continue

        is_open = status == "OPEN" or raw.get("exit_price") is None
        exit_price = (
            latest_close
            if is_open and latest_close > 0
            else float(raw.get("exit_price") or entry_price)
        )
        exit_ts = (
            max(entry_ts, latest_time)
            if is_open and latest_time > 0
            else (parse_utc_timestamp(raw.get("exit_time")) or entry_ts)
        )
        if exit_ts < entry_ts:
            exit_ts = entry_ts

        sl = float(raw["stop_loss"]) if raw.get("stop_loss") not in (None, 0, "") else None
        tp = float(raw["take_profit"]) if raw.get("take_profit") not in (None, 0, "") else None
        lot_size = max(0.001, float(raw.get("lot_size") or 0.01))
        commission_usd = float(raw.get("commission_usd") or raw.get("commission") or 0.0)
        swap_usd = float(raw.get("swap_usd") or raw.get("swap") or 0.0)
        source = str(raw.get("source") or ("paper_db" if raw.get("is_paper") else "db_live"))
        sources_seen.add(source)

        # Realized / floating pips
        signed_diff = (exit_price - entry_price) if side == "BUY" else (entry_price - exit_price)
        realized_pips = round(signed_diff / pip, 2) if pip > 0 else 0.0

        # PnL fallback if broker/DB didn't store USD PnL
        raw_pnl = raw.get("pnl_usd")
        if raw_pnl is None or (abs(float(raw_pnl)) < 1e-9 and abs(realized_pips) > 0.05):
            pip_val = _pip_value_per_lot_usd(canon, entry_price)
            pnl_usd = round(realized_pips * lot_size * pip_val, 2)
        else:
            pnl_usd = round(float(raw_pnl), 2)
        net_pnl_usd = round(pnl_usd - abs(commission_usd) + swap_usd, 2)

        # Align onto chart candles
        entry_idx = _find_candle_index(candles, entry_ts, bar_sec)
        exit_idx = _find_candle_index(candles, exit_ts, bar_sec)
        in_chart_window = entry_idx is not None or exit_idx is not None

        if candles and in_chart_window:
            e_idx = entry_idx if entry_idx is not None else 0
            x_idx = exit_idx if exit_idx is not None else (len(candles) - 1)
            if x_idx < e_idx:
                x_idx = e_idx
            span = candles[e_idx : x_idx + 1]
            entry_candle_time = int(candles[e_idx].time)
            exit_candle_time = int(candles[x_idx].time)
        else:
            span = []
            entry_candle_time = entry_ts
            exit_candle_time = exit_ts

        # Compute exact MFE & MAE across span candles
        mfe_price = entry_price
        mae_price = entry_price
        mfe_time = entry_candle_time
        mae_time = entry_candle_time

        if side == "BUY":
            if exit_price > mfe_price:
                mfe_price = exit_price
                mfe_time = exit_candle_time
            if exit_price < mae_price:
                mae_price = exit_price
                mae_time = exit_candle_time
            for c in span:
                if float(c.high) > mfe_price:
                    mfe_price = float(c.high)
                    mfe_time = int(c.time)
                if float(c.low) < mae_price:
                    mae_price = float(c.low)
                    mae_time = int(c.time)
            mfe_pips = max(0.0, round((mfe_price - entry_price) / pip, 2))
            mae_pips = max(0.0, round((entry_price - mae_price) / pip, 2))
        else:
            if exit_price < mfe_price:
                mfe_price = exit_price
                mfe_time = exit_candle_time
            if exit_price > mae_price:
                mae_price = exit_price
                mae_time = exit_candle_time
            for c in span:
                if float(c.low) < mfe_price:
                    mfe_price = float(c.low)
                    mfe_time = int(c.time)
                if float(c.high) > mae_price:
                    mae_price = float(c.high)
                    mae_time = int(c.time)
            mfe_pips = max(0.0, round((entry_price - mfe_price) / pip, 2))
            mae_pips = max(0.0, round((mae_price - entry_price) / pip, 2))

        # R-multiples when SL is configured
        risk_pips: Optional[float] = None
        mfe_r: Optional[float] = None
        mae_r: Optional[float] = None
        realized_r: Optional[float] = None
        if sl is not None and sl > 0:
            raw_risk = (entry_price - sl) if side == "BUY" else (sl - entry_price)
            if raw_risk > pip * 0.25:
                risk_pips = round(raw_risk / pip, 2)
                mfe_r = round(mfe_pips / risk_pips, 2)
                mae_r = round(mae_pips / risk_pips, 2)
                realized_r = round(realized_pips / risk_pips, 2)

        # Profit Capture Efficiency & Giveback
        giveback_pips = round(max(0.0, mfe_pips - max(0.0, realized_pips)), 2)
        if mfe_pips >= 0.2:
            capture_eff = max(-100.0, min(100.0, round((realized_pips / mfe_pips) * 100.0, 1)))
        else:
            capture_eff = 100.0 if realized_pips > 0 else 0.0

        # Entry Precision Score (0..100): MFE / (MFE + MAE)
        if (mfe_pips + mae_pips) > 0.1:
            entry_precision = round((mfe_pips / (mfe_pips + mae_pips)) * 100.0, 1)
        else:
            entry_precision = 50.0

        # Estimated Fill Slippage vs intra-bar benchmark
        est_slippage_pips = 0.0
        if span and entry_idx is not None:
            bar = candles[entry_idx]
            frac = max(0.0, min(1.0, (entry_ts - int(bar.time)) / float(max(1, bar_sec))))
            bench_px = (
                float(bar.open)
                if frac <= 0.2
                else float(bar.open) + (float(bar.close) - float(bar.open)) * frac
            )
            slip_diff = (entry_price - bench_px) if side == "BUY" else (bench_px - entry_price)
            # Cap extreme cross-timeframe bar-range noise so slippage stays realistic
            bar_range_pips = max(0.5, (float(bar.high) - float(bar.low)) / pip)
            raw_slip = slip_diff / pip
            cap = max(5.0, bar_range_pips * 0.65)
            est_slippage_pips = round(max(-cap, min(cap, raw_slip)), 2)
        elif live_spread_pips is not None and live_spread_pips > 0:
            est_slippage_pips = round(live_spread_pips * 0.5, 2)

        hold_minutes = round(max(0.0, (exit_ts - entry_ts) / 60.0), 1)

        if is_open:
            outcome = "OPEN"
        elif realized_pips > 0.15 or pnl_usd > 0.05:
            outcome = "WIN"
        elif realized_pips < -0.15 or pnl_usd < -0.05:
            outcome = "LOSS"
        else:
            outcome = "BREAKEVEN"

        # Excursion quality tag
        if mfe_pips >= 2.0 and mae_pips <= max(1.5, mfe_pips * 0.25) and capture_eff >= 65.0:
            excursion_quality = "SNIPER"
        elif outcome == "WIN" and capture_eff < 45.0 and giveback_pips >= 3.0:
            excursion_quality = "EARLY_EXIT"
        elif mae_pips > max(3.0, mfe_pips * 1.4):
            excursion_quality = "HEAT_HEAVY"
        elif outcome == "WIN":
            excursion_quality = "CLEAN"
        else:
            excursion_quality = "CHOP"

        analyzed_trades.append({
            "trade_id": str(raw.get("trade_id") or raw.get("position_id") or len(analyzed_trades) + 1),
            "position_id": str(raw.get("position_id") or ""),
            "symbol": canon,
            "side": side,
            "status": "OPEN" if is_open else "CLOSED",
            "source": source,
            "is_paper": bool(raw.get("is_paper", False)),
            "lot_size": round(lot_size, 4),
            "entry_time": int(entry_ts),
            "exit_time": int(exit_ts),
            "entry_candle_time": int(entry_candle_time),
            "exit_candle_time": int(exit_candle_time),
            "in_chart_window": bool(in_chart_window),
            "entry_price": round(entry_price, decimals),
            "exit_price": round(exit_price, decimals),
            "stop_loss": round(sl, decimals) if sl is not None else None,
            "take_profit": round(tp, decimals) if tp is not None else None,
            "mfe_price": round(mfe_price, decimals),
            "mae_price": round(mae_price, decimals),
            "mfe_time": int(mfe_time),
            "mae_time": int(mae_time),
            "mfe_pips": mfe_pips,
            "mae_pips": mae_pips,
            "realized_pips": realized_pips,
            "risk_pips": risk_pips,
            "mfe_r": mfe_r,
            "mae_r": mae_r,
            "realized_r": realized_r,
            "giveback_pips": giveback_pips,
            "capture_efficiency_pct": capture_eff,
            "entry_precision_pct": entry_precision,
            "estimated_slippage_pips": est_slippage_pips,
            "pnl_usd": pnl_usd,
            "commission_usd": round(commission_usd, 2),
            "swap_usd": round(swap_usd, 2),
            "net_pnl_usd": net_pnl_usd,
            "hold_minutes": hold_minutes,
            "outcome": outcome,
            "excursion_quality": excursion_quality,
            "bot_id": raw.get("bot_id"),
            "comment": raw.get("comment"),
        })

    # Aggregate Quant Summary
    closed = [t for t in analyzed_trades if t["status"] == "CLOSED"]
    open_list = [t for t in analyzed_trades if t["status"] == "OPEN"]
    sample = closed if closed else analyzed_trades

    wins = [t for t in closed if t["outcome"] == "WIN"]
    losses = [t for t in closed if t["outcome"] == "LOSS"]
    breakevens = [t for t in closed if t["outcome"] == "BREAKEVEN"]

    closed_count = len(closed)
    win_rate_pct = round((len(wins) / closed_count) * 100.0, 1) if closed_count > 0 else 0.0

    gross_profit = sum(max(0.0, t["pnl_usd"]) for t in closed)
    gross_loss = sum(abs(min(0.0, t["pnl_usd"])) for t in closed)
    if gross_loss > 0.01:
        profit_factor = round(gross_profit / gross_loss, 2)
    elif gross_profit > 0.01:
        profit_factor = 9.99
    else:
        profit_factor = 0.0

    gross_pnl_usd = round(sum(t["pnl_usd"] for t in analyzed_trades), 2)
    net_pnl_usd = round(sum(t["net_pnl_usd"] for t in analyzed_trades), 2)
    expectancy_pips = (
        round(sum(t["realized_pips"] for t in closed) / closed_count, 2) if closed_count > 0 else 0.0
    )
    expectancy_usd = (
        round(sum(t["net_pnl_usd"] for t in closed) / closed_count, 2) if closed_count > 0 else 0.0
    )

    # Scope excursion metrics (MFE/MAE, Capture, Optimal SL/TP) to candle-aligned trades
    # so older out-of-window trades (span=[]) with 0.0p synthetic MAE never distort SL/TP calibration.
    excursion_sample = [t for t in sample if t["in_chart_window"]] or sample
    win_excursion_sample = [t for t in wins if t["in_chart_window"]] or wins

    mfe_vals = [t["mfe_pips"] for t in excursion_sample]
    mae_vals = [t["mae_pips"] for t in excursion_sample]
    avg_mfe = round(sum(mfe_vals) / len(mfe_vals), 2) if mfe_vals else 0.0
    avg_mae = round(sum(mae_vals) / len(mae_vals), 2) if mae_vals else 0.0
    median_mfe = round(_percentile(mfe_vals, 50.0), 2) if mfe_vals else 0.0
    median_mae = round(_percentile(mae_vals, 50.0), 2) if mae_vals else 0.0
    if excursion_sample:
        edge_ratio = round(avg_mfe / max(0.25, avg_mae), 2)
    else:
        edge_ratio = 0.0

    avg_capture = (
        round(sum(t["capture_efficiency_pct"] for t in excursion_sample) / len(excursion_sample), 1)
        if excursion_sample
        else 0.0
    )
    avg_giveback = (
        round(sum(t["giveback_pips"] for t in excursion_sample) / len(excursion_sample), 2)
        if excursion_sample
        else 0.0
    )
    avg_precision = (
        round(sum(t["entry_precision_pct"] for t in excursion_sample) / len(excursion_sample), 1)
        if excursion_sample
        else 0.0
    )
    avg_hold = (
        round(sum(t["hold_minutes"] for t in sample) / len(sample), 1) if sample else 0.0
    )

    # Slippage & Cost Drag
    slips = [t["estimated_slippage_pips"] for t in analyzed_trades]
    avg_slip = round(sum(slips) / len(slips), 2) if slips else 0.0
    max_adverse_slip = round(max([0.0] + slips), 2) if slips else 0.0
    total_commission = round(sum(abs(t["commission_usd"]) for t in analyzed_trades), 2)
    total_swap = round(sum(t["swap_usd"] for t in analyzed_trades), 2)
    total_cost_drag = round(total_commission + max(0.0, -total_swap), 2)
    est_slippage_cost = round(
        sum(
            max(0.0, t["estimated_slippage_pips"])
            * t["lot_size"]
            * _pip_value_per_lot_usd(canon, t["entry_price"])
            for t in analyzed_trades
        ),
        2,
    )
    cost_drag_pct = (
        round(((total_cost_drag + est_slippage_cost) / gross_profit) * 100.0, 1)
        if gross_profit > 0.01
        else 0.0
    )

    # Losing streaks (chronological across closed trades)
    max_consec_losses = 0
    run_losses = 0
    for t in closed:
        if t["outcome"] == "LOSS":
            run_losses += 1
            if run_losses > max_consec_losses:
                max_consec_losses = run_losses
        elif t["outcome"] == "WIN":
            run_losses = 0
    current_losing_streak = run_losses

    # Quantitative SL / TP Optimization (strictly from candle-aligned winners when available)
    win_maes = [t["mae_pips"] for t in win_excursion_sample]
    win_mfes = [t["mfe_pips"] for t in win_excursion_sample]
    actual_sls = [t["risk_pips"] for t in analyzed_trades if t["risk_pips"] is not None]
    actual_tps: List[float] = []
    for t in analyzed_trades:
        if t["take_profit"] is not None and t["take_profit"] > 0:
            tp_diff = (
                (t["take_profit"] - t["entry_price"])
                if t["side"] == "BUY"
                else (t["entry_price"] - t["take_profit"])
            )
            if tp_diff > pip * 0.25:
                actual_tps.append(round(tp_diff / pip, 2))

    avg_actual_sl = round(sum(actual_sls) / len(actual_sls), 1) if actual_sls else None
    avg_actual_tp = round(sum(actual_tps) / len(actual_tps), 1) if actual_tps else None

    if win_maes:
        p80_win_mae = _percentile(win_maes, 80.0)
        optimal_sl_pips = round(max(3.0, p80_win_mae * 1.10), 1)
    elif mae_vals:
        optimal_sl_pips = round(max(3.0, _percentile(mae_vals, 60.0)), 1)
    else:
        optimal_sl_pips = None

    if win_mfes:
        p65_win_mfe = _percentile(win_mfes, 65.0)
        optimal_tp_pips = round(max(5.0, p65_win_mfe), 1)
    elif mfe_vals:
        optimal_tp_pips = round(max(5.0, _percentile(mfe_vals, 65.0)), 1)
    else:
        optimal_tp_pips = None

    optimal_rr = (
        round(optimal_tp_pips / optimal_sl_pips, 2)
        if (optimal_sl_pips and optimal_tp_pips and optimal_sl_pips > 0)
        else None
    )

    # Actionable Quant Insights
    if not analyzed_trades:
        sl_insight = f"No {canon} trade executions yet — execute or sync deals to calibrate SL."
        tp_insight = "MFE/MAE brackets & optimal TP activate automatically after your first fill."
        slippage_insight = "Slippage & commission drag telemetry awaiting fills."
        grade = "N/A"
    else:
        if optimal_sl_pips is not None and avg_actual_sl is not None:
            if avg_actual_sl > optimal_sl_pips * 1.25:
                sl_insight = (
                    f"Tighten SL ~{optimal_sl_pips:.1f}p (avg SL {avg_actual_sl:.1f}p vs P80 win MAE)"
                )
            elif avg_actual_sl < optimal_sl_pips * 0.78:
                sl_insight = (
                    f"SL {avg_actual_sl:.1f}p too tight — widen ~{optimal_sl_pips:.1f}p to avoid stop-outs"
                )
            else:
                sl_insight = f"SL well-calibrated ({avg_actual_sl:.1f}p vs optimal {optimal_sl_pips:.1f}p)"
        elif optimal_sl_pips is not None:
            sl_insight = f"Calibrated SL ~{optimal_sl_pips:.1f}p (80% winners stay inside {optimal_sl_pips / 1.1:.1f}p MAE)"
        else:
            sl_insight = "Collect more closed winners to calibrate optimal SL."

        if optimal_tp_pips is not None:
            if avg_giveback >= max(4.0, optimal_tp_pips * 0.25):
                tp_insight = (
                    f"Giving back {avg_giveback:.1f}p/trade — trail stops or target ~{optimal_tp_pips:.1f}p"
                )
            else:
                tp_insight = f"Optimal TP ~{optimal_tp_pips:.1f}p (Capture Eff {avg_capture:.0f}%)"
        else:
            tp_insight = "Collect more trades to calibrate optimal TP."

        if avg_slip >= 1.5:
            slippage_insight = f"Elevated fill slippage (+{avg_slip:.2f}p) — prefer Limit entries or low-VPIN windows"
        elif avg_slip <= -0.2:
            slippage_insight = f"Positive price improvement ({avg_slip:.2f}p avg) — strong fill timing"
        else:
            slippage_insight = f"Clean fills ({avg_slip:+.2f}p avg slip, ${total_cost_drag:.2f} comm/swap)"

        # Composite Execution Grade
        score = 50.0
        if edge_ratio >= 1.8:
            score += 22.0
        elif edge_ratio >= 1.3:
            score += 14.0
        elif edge_ratio >= 1.0:
            score += 6.0
        else:
            score -= 12.0

        if win_rate_pct >= 60.0:
            score += 12.0
        elif win_rate_pct >= 48.0:
            score += 5.0
        elif closed_count >= 3:
            score -= 8.0

        if avg_capture >= 65.0:
            score += 10.0
        elif avg_capture >= 45.0:
            score += 4.0
        elif avg_capture < 25.0:
            score -= 8.0

        if avg_slip <= 0.5:
            score += 6.0
        elif avg_slip >= 2.0:
            score -= 10.0

        if score >= 88.0:
            grade = "A+"
        elif score >= 76.0:
            grade = "A"
        elif score >= 62.0:
            grade = "B"
        elif score >= 46.0:
            grade = "C"
        else:
            grade = "D"

    if not sources_seen:
        data_source = "empty"
    elif len(sources_seen) == 1:
        data_source = next(iter(sources_seen))
    else:
        data_source = "mixed"

    visible_count = sum(1 for t in analyzed_trades if t["in_chart_window"])

    return {
        "broker": (broker or "exness").lower(),
        "symbol": canon,
        "timeframe": timeframe,
        "is_simulated": bool(is_simulated),
        "pip_size": pip,
        "price_decimals": decimals,
        "chart_window_start": first_time,
        "chart_window_end": latest_time,
        "trades": analyzed_trades,
        "summary": {
            "total_trades": len(analyzed_trades),
            "closed_trades": closed_count,
            "open_trades": len(open_list),
            "visible_on_chart_trades": visible_count,
            "wins": len(wins),
            "losses": len(losses),
            "breakevens": len(breakevens),
            "win_rate_pct": win_rate_pct,
            "profit_factor": profit_factor,
            "expectancy_pips": expectancy_pips,
            "expectancy_usd": expectancy_usd,
            "gross_pnl_usd": gross_pnl_usd,
            "net_pnl_usd": net_pnl_usd,
            "avg_mfe_pips": avg_mfe,
            "avg_mae_pips": avg_mae,
            "median_mfe_pips": median_mfe,
            "median_mae_pips": median_mae,
            "edge_ratio": edge_ratio,
            "avg_capture_efficiency_pct": avg_capture,
            "avg_giveback_pips": avg_giveback,
            "avg_entry_precision_pct": avg_precision,
            "avg_hold_minutes": avg_hold,
            "avg_slippage_pips": avg_slip,
            "max_adverse_slippage_pips": max_adverse_slip,
            "total_commission_usd": total_commission,
            "total_swap_usd": total_swap,
            "total_cost_drag_usd": total_cost_drag,
            "estimated_slippage_cost_usd": est_slippage_cost,
            "cost_drag_pct_of_gross": cost_drag_pct,
            "current_losing_streak": current_losing_streak,
            "max_consecutive_losses": max_consec_losses,
            "optimal_sl_pips": optimal_sl_pips,
            "optimal_tp_pips": optimal_tp_pips,
            "optimal_rr_ratio": optimal_rr,
            "avg_actual_sl_pips": avg_actual_sl,
            "avg_actual_tp_pips": avg_actual_tp,
            "execution_grade": grade,
            "sl_insight": sl_insight,
            "tp_insight": tp_insight,
            "slippage_insight": slippage_insight,
            "data_source": data_source,
        },
    }


def evaluate_execution_edge_bot_guard(
    summary: Dict[str, Any],
    max_consecutive_losses: int = 3,
    max_avg_slippage_pips: float = 2.5,
    min_edge_ratio: float = 0.0,
) -> Tuple[bool, str]:
    """
    Pure Execution Edge / Tilt & Slippage Guard helper for automated strategies.
    Returns `(allowed, reason)`.
    """
    closed = int(summary.get("closed_trades") or 0)
    streak = int(summary.get("current_losing_streak") or 0)
    avg_slip = float(summary.get("avg_slippage_pips") or 0.0)
    edge_ratio = float(summary.get("edge_ratio") or 0.0)

    if max_consecutive_losses > 0 and streak >= max_consecutive_losses:
        return (
            False,
            f"Execution Tilt Guard blocked: {streak} consecutive losses >= limit {max_consecutive_losses}",
        )
    if closed >= 2 and max_avg_slippage_pips > 0 and avg_slip > max_avg_slippage_pips:
        return (
            False,
            f"Execution Slippage Guard blocked: avg fill slippage {avg_slip:.2f}p > {max_avg_slippage_pips:.2f}p",
        )
    if closed >= 5 and min_edge_ratio > 0 and edge_ratio < min_edge_ratio:
        return (
            False,
            f"Execution Edge Guard blocked: E-Ratio {edge_ratio:.2f} < min {min_edge_ratio:.2f}",
        )
    return True, f"Execution Edge OK (Grade {summary.get('execution_grade', 'N/A')}, E-Ratio {edge_ratio:.2f})"

"""
Hybrid Full Model: Real-Time Estimated Stop-Loss Clusters (`Est. SL`) & Anti-Stop-Hunt SL Engine
================================================================================================
100% mathematical parity with `frontend/src/utils/stopLossClusterModel.ts` &
`frontend/src/utils/tradingZoneOrderFlowFusion.ts`:
  - Layer A: Untapped 2-bar structural Swing Highs/Lows (+0.18*ATR / -0.18*ATR)
  - Layer B: Active Trading Zone bounds (top + 0.20*ATR, bottom - 0.20*ATR)
  - Layer C: Live `@aggTrade` opposite-side real-time SL build-up (180s decay half-life)
  - Layer D: Futures `LiquidationPoolEngine` ΔOI untapped cluster fusion (weight 0.85)
  - Instant Live Sweep Pruning with `SQUEEZE_FUEL` / `STOP_HUNT_TRAP` / `SWEEP` classification
  - Smart Anti-Stop-Hunt SL Buffer (`compute_anti_stop_hunt_sl`) with strict max-widening caps
"""

from __future__ import annotations

import asyncio
from collections import OrderedDict
import json
import logging
import math
import time
from typing import Any, Dict, Iterable, List, Optional, Tuple

logger = logging.getLogger(__name__)


def _clamp(v: float, lo: float, hi: float) -> float:
    return min(hi, max(lo, v))


def _fmt_usd(val: float) -> str:
    if not math.isfinite(val) or val <= 0.0:
        return "$0"
    if val >= 1_000_000_000.0:
        return f"${val / 1_000_000_000.0:.2f}B"
    if val >= 1_000_000.0:
        return f"${val / 1_000_000.0:.2f}M"
    if val >= 1_000.0:
        return f"${val / 1_000.0:.0f}k"
    return f"${val:.0f}"


def _parse_trade(row: Any) -> Optional[Tuple[float, float, str, float]]:
    if not isinstance(row, dict):
        return None
    try:
        px = float(row.get("price", 0.0) or 0.0)
        qty = float(row.get("qty", row.get("amount", row.get("size", 0.0))) or 0.0)
        raw_ts = row.get("timestampMs", row.get("timestamp", row.get("ts", row.get("time", 0))))
        ts_val = float(raw_ts or 0.0)
        if 0.0 < ts_val < 1e11:
            ts_val *= 1000.0

        raw_side = str(row.get("side", "") or "").strip().lower()
        if raw_side in ("buy", "bid", "long"):
            side = "buy"
        elif raw_side in ("sell", "ask", "short"):
            side = "sell"
        elif "isBuyerMaker" in row or "m" in row:
            is_maker_buyer = bool(row.get("isBuyerMaker", row.get("m", False)))
            side = "sell" if is_maker_buyer else "buy"
        else:
            return None

        if (
            math.isfinite(px)
            and math.isfinite(qty)
            and math.isfinite(ts_val)
            and px > 0.0
            and qty > 0.0
            and ts_val > 0.0
        ):
            return px, qty, side, ts_val
    except (TypeError, ValueError):
        return None
    return None


def _classify_sweep(side: str, live_force: Optional[Dict[str, Any]]) -> str:
    if not isinstance(live_force, dict) or live_force.get("source_status") == "OFFLINE":
        return "SWEEP"
    regime = str(live_force.get("regime", "NEUTRAL"))
    net = float(live_force.get("net_score", 0.0) or 0.0)
    psych = live_force.get("psychology") if isinstance(live_force.get("psychology"), dict) else {}
    p_state = str(psych.get("psychology_state", "BALANCED"))

    if side == "short_sl":
        if regime == "STRONG_BUYERS" or p_state == "IGNITION_BULL" or (regime == "BUYERS" and net >= 20.0):
            return "SQUEEZE_FUEL"
        if regime in ("ABSORPTION_BEAR", "STRONG_SELLERS", "SELLERS") or p_state in (
            "FADING_BULL",
            "TRAPPED_BUYERS",
            "ABSORBING_BEAR",
        ):
            return "STOP_HUNT_TRAP"
    else:
        if regime == "STRONG_SELLERS" or p_state == "IGNITION_BEAR" or (regime == "SELLERS" and net <= -20.0):
            return "SQUEEZE_FUEL"
        if regime in ("ABSORPTION_BULL", "STRONG_BUYERS", "BUYERS") or p_state in (
            "FADING_BEAR",
            "TRAPPED_SELLERS",
            "ABSORBING_BULL",
        ):
            return "STOP_HUNT_TRAP"
    return "SWEEP"


def _empty_sl_map(current_price: float, now_ms: float) -> Dict[str, Any]:
    return {
        "current_price": current_price,
        "above_clusters": [],
        "below_clusters": [],
        "nearest_above": None,
        "nearest_below": None,
        "total_above_usd": 0.0,
        "total_below_usd": 0.0,
        "live_buildup_above_usd": 0.0,
        "live_buildup_below_usd": 0.0,
        "imbalance_ratio": 1.0,
        "magnet_direction": "BALANCED",
        "magnet_label": "🧲 Est. SL: BALANCED",
        "recent_sweeps": [],
        "latest_sweep": None,
        "has_liquidation_fusion": False,
        "updated_at": int(now_ms),
    }


def compute_stop_loss_clusters(
    candles: Optional[List[Dict[str, Any]]],
    current_price: float,
    atr: float,
    active_zone: Optional[Dict[str, Any]] = None,
    trades: Optional[Iterable[Any]] = None,
    liquidation_pools: Optional[Iterable[Dict[str, Any]]] = None,
    live_force: Optional[Dict[str, Any]] = None,
    prev_buildup_bins: Optional[Dict[str, Dict[str, Any]]] = None,
    prev_sweeps: Optional[List[Dict[str, Any]]] = None,
    now_ms: Optional[float] = None,
) -> Tuple[Dict[str, Any], Dict[str, Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Pure 4-layer Hybrid Full Model for real-time Estimated Stop-Loss Clusters.
    Returns `(sl_cluster_map, updated_buildup_bins, updated_recent_sweeps)`.
    """
    now = float(now_ms) if now_ms is not None else time.time() * 1000.0
    px_cur = float(current_price or 0.0)
    if px_cur <= 0.0 or not math.isfinite(px_cur):
        return _empty_sl_map(0.0, now), {}, []

    eff_atr = float(atr) if (atr and math.isfinite(float(atr)) and float(atr) > 0.0) else px_cur * 0.004
    bin_size = _clamp(max(px_cur * 0.0012, eff_atr * 0.25), px_cur * 0.0006, px_cur * 0.008)
    max_range_pct = _clamp(max(0.045, (eff_atr / px_cur) * 6.0), 0.045, 0.12)

    def _bin_key(side: str, price: float) -> Tuple[str, float]:
        idx = int(round(price / bin_size))
        return f"{side}:{idx}", idx * bin_size

    # Normalize candles for structural scan & quote-volume scaling
    norm_candles: List[Dict[str, float]] = []
    for c in candles or []:
        if not isinstance(c, dict):
            continue
        try:
            cl = float(c.get("close", 0.0) or 0.0)
            hi = float(c.get("high", cl) or cl)
            lo = float(c.get("low", cl) or cl)
            vol = float(c.get("volume", 0.0) or 0.0)
            if cl > 0.0 and hi >= lo and lo > 0.0:
                norm_candles.append({"high": hi, "low": lo, "close": cl, "volume": max(0.0, vol)})
        except (TypeError, ValueError):
            continue

    recent_20 = norm_candles[-20:] if norm_candles else []
    quote_vols = [c["volume"] * c["close"] for c in recent_20 if c["volume"] > 0.0]
    avg_bar_quote_usd = (sum(quote_vols) / len(quote_vols)) if quote_vols else 100_000.0
    min_sweep_usd = max(2_000.0, avg_bar_quote_usd * 0.05)

    # Carry forward recent sweeps (120s TTL)
    recent_sweeps: List[Dict[str, Any]] = [
        dict(s)
        for s in (prev_sweeps or [])
        if isinstance(s, dict) and (now - float(s.get("swept_at_ms", 0.0) or 0.0)) <= 120_000.0
    ]

    def _record_sweep(side: str, price: float, usd: float) -> None:
        if usd < min_sweep_usd:
            return
        # Dedup nearby sweep on same side within 30s
        for existing in recent_sweeps:
            if (
                existing.get("side") == side
                and abs(float(existing.get("price", 0.0)) - price) <= bin_size * 1.5
                and (now - float(existing.get("swept_at_ms", 0.0))) <= 30_000.0
            ):
                existing["estimated_usd"] = round(max(float(existing.get("estimated_usd", 0.0)), usd), 2)
                return
        cls = _classify_sweep(side, live_force)
        side_lbl = "Short SL" if side == "short_sl" else "Long SL"
        tag = (
            "SQUEEZE FUEL"
            if cls == "SQUEEZE_FUEL"
            else ("STOP-HUNT TRAP" if cls == "STOP_HUNT_TRAP" else "SL SWEPT")
        )
        recent_sweeps.append(
            {
                "id": f"sweep:{side}:{int(round(price / bin_size))}:{int(now)}",
                "side": side,
                "price": price,
                "estimated_usd": round(usd, 2),
                "swept_at_ms": int(now),
                "swept_price": px_cur,
                "classification": cls,
                "label": f"💥 {side_lbl} {_fmt_usd(usd)} · {tag}",
            }
        )

    # ── Layer C state: Decay previous live buildup bins & prune swept / expired ──
    buildup_bins: Dict[str, Dict[str, Any]] = {}
    for k, entry in (prev_buildup_bins or {}).items():
        if not isinstance(entry, dict):
            continue
        side = str(entry.get("side", ""))
        b_px = float(entry.get("price", 0.0) or 0.0)
        b_usd = float(entry.get("usd", 0.0) or 0.0)
        b_ts = float(entry.get("updated_at_ms", now) or now)
        if side not in ("short_sl", "long_sl") or b_px <= 0.0 or b_usd <= 0.0:
            continue
        age_sec = max(0.0, (now - b_ts) / 1000.0)
        if age_sec > 600.0:
            continue
        decayed_usd = b_usd * (0.5 ** (age_sec / 180.0))
        if decayed_usd < 100.0:
            continue
        # Instant live sweep pruning
        if (side == "short_sl" and px_cur >= b_px) or (side == "long_sl" and px_cur <= b_px):
            _record_sweep(side, b_px, decayed_usd)
            continue
        buildup_bins[k] = {
            "side": side,
            "price": b_px,
            "usd": decayed_usd,
            "updated_at_ms": now,
        }

    # Ingest new live trades onto the OPPOSITE side
    proj_mults = (0.75, 1.35, 2.2)
    proj_weights = (0.45, 0.35, 0.20)
    for row in trades or []:
        parsed = _parse_trade(row)
        if not parsed:
            continue
        t_px, t_qty, t_side, t_ts = parsed
        age_sec = max(0.0, (now - t_ts) / 1000.0)
        if age_sec > 600.0:
            continue
        notional = t_px * t_qty * (0.5 ** (age_sec / 180.0))
        if notional <= 0.0:
            continue
        sl_side = "long_sl" if t_side == "buy" else "short_sl"
        direction = -1.0 if sl_side == "long_sl" else 1.0
        for mult, wt in zip(proj_mults, proj_weights):
            target_px = t_px + direction * mult * eff_atr
            if target_px <= 0.0:
                continue
            # If already swept by current live price, skip adding to untapped buildup
            if (sl_side == "short_sl" and px_cur >= target_px) or (sl_side == "long_sl" and px_cur <= target_px):
                continue
            add_usd = notional * wt * 0.38
            if add_usd < 10.0:
                continue
            bk, snapped_px = _bin_key(sl_side, target_px)
            if bk in buildup_bins:
                buildup_bins[bk]["usd"] += add_usd
                buildup_bins[bk]["updated_at_ms"] = now
            else:
                buildup_bins[bk] = {
                    "side": sl_side,
                    "price": snapped_px,
                    "usd": add_usd,
                    "updated_at_ms": now,
                }

    # Cap buildup_bins to <= 160 bins (O(1) bounded memory)
    if len(buildup_bins) > 160:
        top_keys = sorted(buildup_bins.keys(), key=lambda k: buildup_bins[k]["usd"], reverse=True)[:160]
        buildup_bins = {k: buildup_bins[k] for k in top_keys}

    # Unified cluster accumulator
    bins_acc: Dict[str, Dict[str, Any]] = {}

    def _add_cluster(side: str, price: float, usd: float, source: str, is_live_buildup: bool = False) -> None:
        if price <= 0.0 or usd <= 0.0 or not math.isfinite(price) or not math.isfinite(usd):
            return
        if (side == "short_sl" and price <= px_cur) or (side == "long_sl" and price >= px_cur):
            return
        if abs(price - px_cur) / px_cur > max_range_pct:
            return
        bk, snapped_px = _bin_key(side, price)
        if bk not in bins_acc:
            bins_acc[bk] = {
                "id": bk,
                "side": side,
                "price": snapped_px,
                "band_top": snapped_px + bin_size * 0.5,
                "band_bottom": max(0.0, snapped_px - bin_size * 0.5),
                "estimated_usd": 0.0,
                "live_buildup_usd": 0.0,
                "sources": set(),
            }
        bins_acc[bk]["estimated_usd"] += usd
        if is_live_buildup:
            bins_acc[bk]["live_buildup_usd"] += usd
        bins_acc[bk]["sources"].add(source)

    # ── Layer A: Untapped 2-bar structural Swing Highs & Lows (last 120 bars) ──
    scan = norm_candles[-120:]
    scan_n = len(scan)
    if scan_n >= 5:
        suffix_max_high = [0.0] * scan_n
        suffix_min_low = [float("inf")] * scan_n
        suffix_max_high[-1] = scan[-1]["high"]
        suffix_min_low[-1] = scan[-1]["low"]
        for i in range(scan_n - 2, -1, -1):
            suffix_max_high[i] = max(scan[i]["high"], suffix_max_high[i + 1])
            suffix_min_low[i] = min(scan[i]["low"], suffix_min_low[i + 1])

        for i in range(2, scan_n - 2):
            bar = scan[i]
            h = bar["high"]
            l = bar["low"]
            pivot_q_usd = bar["volume"] * bar["close"] if bar["volume"] > 0.0 else avg_bar_quote_usd * 0.5
            # 2-bar swing high strictly above current_price & never pierced subsequently
            if (
                h > px_cur
                and h >= scan[i - 1]["high"]
                and h >= scan[i - 2]["high"]
                and h >= scan[i + 1]["high"]
                and h >= scan[i + 2]["high"]
                and suffix_max_high[i + 1] < h
            ):
                _add_cluster("short_sl", h + 0.18 * eff_atr, pivot_q_usd * 0.35, "structural")
            # 2-bar swing low strictly below current_price & never pierced subsequently
            if (
                l < px_cur
                and l <= scan[i - 1]["low"]
                and l <= scan[i - 2]["low"]
                and l <= scan[i + 1]["low"]
                and l <= scan[i + 2]["low"]
                and suffix_min_low[i + 1] > l
            ):
                _add_cluster("long_sl", max(0.0, l - 0.18 * eff_atr), pivot_q_usd * 0.35, "structural")

    # ── Layer B: Active Trading Zone Bounds ──
    if isinstance(active_zone, dict):
        az_top = float(active_zone.get("top", 0.0) or 0.0)
        az_bot = float(active_zone.get("bottom", 0.0) or 0.0)
        if az_top > px_cur:
            _add_cluster("short_sl", az_top + 0.20 * eff_atr, avg_bar_quote_usd * 0.65, "zone")
        if 0.0 < az_bot < px_cur:
            _add_cluster("long_sl", max(0.0, az_bot - 0.20 * eff_atr), avg_bar_quote_usd * 0.65, "zone")

    # ── Layer C merge: Live opposite-side buildup bins ──
    for entry in buildup_bins.values():
        _add_cluster(entry["side"], entry["price"], entry["usd"], "live_tape", is_live_buildup=True)

    # ── Layer D: Futures LiquidationPoolEngine Fusion ──
    has_liquidation_fusion = False
    for pool in liquidation_pools or []:
        if not isinstance(pool, dict) or pool.get("is_sweeping"):
            continue
        try:
            p_px = float(pool.get("price", 0.0) or 0.0)
            est_usd = float(pool.get("estimated_usd", 0.0) or 0.0)
            dep_usd = float(pool.get("depleted_usd", 0.0) or 0.0)
            net_usd = max(0.0, est_usd - dep_usd)
            if p_px <= 0.0 or net_usd < 15_000.0:
                continue
            raw_side = str(pool.get("side") or pool.get("type") or "").lower()
            if "short" in raw_side or (not raw_side and p_px > px_cur):
                if p_px <= px_cur:
                    _record_sweep("short_sl", p_px, net_usd * 0.85)
                    continue
                _add_cluster("short_sl", p_px, net_usd * 0.85, "liquidation")
                has_liquidation_fusion = True
            elif "long" in raw_side or (not raw_side and p_px < px_cur):
                if p_px >= px_cur:
                    _record_sweep("long_sl", p_px, net_usd * 0.85)
                    continue
                _add_cluster("long_sl", p_px, net_usd * 0.85, "liquidation")
                has_liquidation_fusion = True
        except (TypeError, ValueError):
            continue

    # Prune recent sweeps to max 6 newest
    recent_sweeps.sort(key=lambda s: float(s.get("swept_at_ms", 0.0)), reverse=True)
    recent_sweeps = recent_sweeps[:6]

    # Dual-tier selection (100% parity with stopLossClusterModel.ts):
    # - Up to 3 nearest actionable tactical clusters (<= 3.5*ATR or 1.5%) so nearby live pockets are always tracked
    # - Plus up to 2 largest macro / ΔOI liquidity magnet clusters further out
    near_radius_px = max(eff_atr * 3.5, px_cur * 0.015)
    approaching_radius_px = max(eff_atr * 0.45, px_cur * 0.0018)

    def _select_tiered(raw_list: List[Dict[str, Any]]) -> List[Tuple[Dict[str, Any], str]]:
        near_bins: List[Dict[str, Any]] = []
        far_bins: List[Dict[str, Any]] = []
        for b in raw_list:
            if abs(b["price"] - px_cur) <= near_radius_px:
                near_bins.append(b)
            else:
                far_bins.append(b)

        def _tactical_score(b: Dict[str, Any]) -> float:
            dist_atr = abs(b["price"] - px_cur) / max(eff_atr, 1e-12)
            live_boost = 1.35 if b["live_buildup_usd"] >= 1000.0 else 1.0
            zone_boost = 1.2 if "zone" in b["sources"] else 1.0
            return (b["estimated_usd"] * live_boost * zone_boost) / (1.0 + dist_atr * 0.75)

        near_bins.sort(key=_tactical_score, reverse=True)
        picked_tactical = near_bins[:3]
        macro_pool = far_bins + near_bins[3:]
        macro_pool.sort(key=lambda b: b["estimated_usd"], reverse=True)
        picked_macro = macro_pool[:2]

        combined = [(b, "tactical") for b in picked_tactical] + [(b, "macro") for b in picked_macro]
        combined.sort(key=lambda item: abs(item[0]["price"] - px_cur))
        return combined

    raw_above = [b for b in bins_acc.values() if b["side"] == "short_sl"]
    raw_below = [b for b in bins_acc.values() if b["side"] == "long_sl"]

    top_above = _select_tiered(raw_above)
    top_below = _select_tiered(raw_below)

    max_tactical_usd = max(
        [b["estimated_usd"] for b, t in top_above + top_below if t == "tactical"] + [1.0]
    )
    max_macro_usd = max(
        [b["estimated_usd"] for b, t in top_above + top_below if t == "macro"] + [1.0]
    )

    def _finalize(item: Tuple[Dict[str, Any], str]) -> Dict[str, Any]:
        b, tier = item
        usd = b["estimated_usd"]
        live_usd = b["live_buildup_usd"]
        src_list = sorted(b["sources"])
        if len(src_list) > 1 and "hybrid" not in src_list:
            src_list.append("hybrid")
        tier_max = max_tactical_usd if tier == "tactical" else max_macro_usd
        base_int = 32.0 if tier == "tactical" else 20.0
        span_int = 68.0 if tier == "tactical" else 80.0
        intensity = int(round(_clamp((usd / max(tier_max, 1.0)) * span_int + base_int, 20.0, 100.0)))
        dist_px = abs(b["price"] - px_cur)
        dist_pct = round((dist_px / px_cur) * 100.0, 2)
        side_lbl = "SHORT SL" if b["side"] == "short_sl" else "LONG SL"
        return {
            "id": b["id"],
            "side": b["side"],
            "price": b["price"],
            "band_top": b["band_top"],
            "band_bottom": b["band_bottom"],
            "estimated_usd": round(usd, 2),
            "live_buildup_usd": round(live_usd, 2),
            "intensity": intensity,
            "dist_pct": dist_pct,
            "sources": src_list,
            "label": f"Est. {side_lbl} · {_fmt_usd(usd)}",
            "buildup_label": f"+{_fmt_usd(live_usd)} ↑" if live_usd >= 1000.0 else None,
            "tier": tier,
            "is_approaching": dist_px <= approaching_radius_px,
            "is_swept": False,
        }

    above_clusters = [_finalize(item) for item in top_above]
    below_clusters = [_finalize(item) for item in top_below]

    total_above_usd = round(sum(c["estimated_usd"] for c in above_clusters), 2)
    total_below_usd = round(sum(c["estimated_usd"] for c in below_clusters), 2)
    live_buildup_above_usd = round(sum(c["live_buildup_usd"] for c in above_clusters), 2)
    live_buildup_below_usd = round(sum(c["live_buildup_usd"] for c in below_clusters), 2)

    if total_above_usd > 0.0 and total_below_usd > 0.0:
        imbalance_ratio = total_above_usd / total_below_usd
    elif total_above_usd > 0.0:
        imbalance_ratio = 2.0
    elif total_below_usd > 0.0:
        imbalance_ratio = 0.5
    else:
        imbalance_ratio = 1.0

    if imbalance_ratio >= 1.25:
        magnet_direction = "ABOVE"
        magnet_label = f"🧲 Est. SL Pull: UP ({imbalance_ratio:.2f}x)"
    elif imbalance_ratio <= 0.80:
        magnet_direction = "BELOW"
        magnet_label = f"🧲 Est. SL Pull: DN ({1.0 / max(imbalance_ratio, 0.01):.2f}x)"
    else:
        magnet_direction = "BALANCED"
        magnet_label = "🧲 Est. SL: BALANCED"

    sl_map = {
        "current_price": px_cur,
        "above_clusters": above_clusters,
        "below_clusters": below_clusters,
        "nearest_above": above_clusters[0] if above_clusters else None,
        "nearest_below": below_clusters[0] if below_clusters else None,
        "total_above_usd": total_above_usd,
        "total_below_usd": total_below_usd,
        "live_buildup_above_usd": live_buildup_above_usd,
        "live_buildup_below_usd": live_buildup_below_usd,
        "imbalance_ratio": round(imbalance_ratio, 2),
        "magnet_direction": magnet_direction,
        "magnet_label": magnet_label,
        "recent_sweeps": recent_sweeps,
        "latest_sweep": recent_sweeps[0] if recent_sweeps else None,
        "has_liquidation_fusion": has_liquidation_fusion,
        "updated_at": int(now),
    }
    return sl_map, buildup_bins, recent_sweeps


def apply_sl_clusters_to_trading_zone(
    result: Dict[str, Any],
    sl_cluster_map: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    """
    Fuse Estimated Stop-Loss Clusters & Recent Sweeps into a TradingZone result dict.
    Exact parity with `frontend/src/utils/tradingZoneOrderFlowFusion.ts`.
    """
    if not result or not isinstance(result, dict):
        return result
    if not sl_cluster_map or not isinstance(sl_cluster_map, dict):
        return result

    state = str(result.get("state", "CONSOLIDATING"))
    px = float(result.get("current_price", 0.0) or 0.0)
    atr = float(result.get("atr", 0.0) or 0.0)
    eff_atr = atr if atr > 0.0 else (px * 0.004 if px > 0.0 else 0.0)

    magnet_dir = str(sl_cluster_map.get("magnet_direction", "BALANCED"))
    nearest_above = sl_cluster_map.get("nearest_above")
    nearest_below = sl_cluster_map.get("nearest_below")
    latest_sweep = sl_cluster_map.get("latest_sweep") if isinstance(sl_cluster_map.get("latest_sweep"), dict) else None

    score_adj = 0
    bias_adj = 0

    if state in ("BREAKOUT_CONFIRMED", "TESTING_UPPER"):
        if (
            magnet_dir == "ABOVE"
            and isinstance(nearest_above, dict)
            and eff_atr > 0.0
            and abs(float(nearest_above.get("price", 0.0)) - px) <= 2.5 * eff_atr
        ):
            score_adj += 5
            bias_adj += 4
        if (
            latest_sweep
            and latest_sweep.get("side") == "short_sl"
            and latest_sweep.get("classification") == "STOP_HUNT_TRAP"
        ):
            score_adj -= 8
            bias_adj -= 4
    elif state in ("BREAKDOWN_CONFIRMED", "TESTING_LOWER"):
        if (
            magnet_dir == "BELOW"
            and isinstance(nearest_below, dict)
            and eff_atr > 0.0
            and abs(px - float(nearest_below.get("price", 0.0))) <= 2.5 * eff_atr
        ):
            score_adj += 5
            bias_adj -= 4
        if (
            latest_sweep
            and latest_sweep.get("side") == "long_sl"
            and latest_sweep.get("classification") == "STOP_HUNT_TRAP"
        ):
            score_adj -= 8
            bias_adj += 4

    base_conf = int(result.get("confirmation_score", 0) or 0)
    next_conf = int(round(_clamp(base_conf + score_adj, 25, 99))) if score_adj != 0 else base_conf

    base_bias = int(result.get("bias_pct", 50) or 50)
    next_bias = int(round(_clamp(base_bias + bias_adj, 5, 95)))
    next_bias_dir = "bullish" if next_bias >= 56 else ("bearish" if next_bias <= 44 else "neutral")

    updated = dict(result)
    updated["confirmation_score"] = next_conf
    updated["bias_pct"] = next_bias
    updated["bias_direction"] = next_bias_dir
    updated["sl_clusters"] = {
        **sl_cluster_map,
        "score_adj": score_adj,
        "bias_adj": bias_adj,
    }

    latest_ev = updated.get("latest_event")
    calc_bar = int(updated.get("calculated_at_bar", -1) or -1)
    if isinstance(latest_ev, dict) and score_adj != 0 and int(latest_ev.get("bar_index", -999)) == calc_bar:
        ev_copy = dict(latest_ev)
        ev_base_conf = int(ev_copy.get("confidence", base_conf) or base_conf)
        ev_copy["confidence"] = int(round(_clamp(ev_base_conf + score_adj, 25, 99)))
        updated["latest_event"] = ev_copy
        events = list(updated.get("events") or [])
        if events and isinstance(events[-1], dict) and events[-1].get("bar_index") == calc_bar:
            events[-1] = ev_copy
            updated["events"] = events

    return updated


def compute_anti_stop_hunt_sl(
    side: str,
    entry_price: float,
    raw_sl: float,
    atr: float,
    sl_cluster_map: Optional[Dict[str, Any]],
    max_extra_atr: float = 0.75,
) -> Tuple[float, bool, str]:
    """
    Smart Anti-Stop-Hunt SL Buffer: shifts a bot's Stop-Loss slightly past a crowded
    retail SL pocket right around `raw_sl`, subject to strict maximum widening caps.
    """
    side_u = str(side or "").upper()
    entry = float(entry_price or 0.0)
    sl = float(raw_sl or 0.0)
    eff_atr = float(atr or 0.0)
    if entry <= 0.0 or sl <= 0.0 or eff_atr <= 0.0 or not isinstance(sl_cluster_map, dict):
        return raw_sl, False, ""

    if side_u == "BUY":
        if sl >= entry:
            return raw_sl, False, ""
        clusters = sl_cluster_map.get("below_clusters") or []
        matching = []
        for c in clusters:
            if not isinstance(c, dict):
                continue
            c_px = float(c.get("price", 0.0) or 0.0)
            b_top = float(c.get("band_top", c_px) or c_px)
            b_bot = float(c.get("band_bottom", c_px) or c_px)
            if (sl - 0.35 * eff_atr <= c_px <= sl + 0.55 * eff_atr) or (b_bot <= sl <= b_top):
                matching.append(c)
        if not matching:
            return raw_sl, False, ""
        # Pick the cluster with the lowest band_bottom (clears the pocket completely)
        target_c = min(matching, key=lambda c: float(c.get("band_bottom", c.get("price", sl))))
        c_px = float(target_c.get("price", sl))
        c_bot = float(target_c.get("band_bottom", c_px))
        target_sl = c_bot - 0.18 * eff_atr
        # Strict safety cap: never widen more than max_extra_atr*ATR or 45% of initial SL risk
        floor_sl = max(sl - max_extra_atr * eff_atr, sl - abs(entry - sl) * 0.45)
        safe_sl = max(target_sl, floor_sl)
        if 0.0 < safe_sl < entry and safe_sl < sl:
            usd_str = _fmt_usd(float(target_c.get("estimated_usd", 0.0) or 0.0))
            return safe_sl, True, f"Cleared Est. Long SL {usd_str} @ {c_px:.6g}"
        return raw_sl, False, ""

    if side_u == "SELL":
        if sl <= entry:
            return raw_sl, False, ""
        clusters = sl_cluster_map.get("above_clusters") or []
        matching = []
        for c in clusters:
            if not isinstance(c, dict):
                continue
            c_px = float(c.get("price", 0.0) or 0.0)
            b_top = float(c.get("band_top", c_px) or c_px)
            b_bot = float(c.get("band_bottom", c_px) or c_px)
            if (sl - 0.55 * eff_atr <= c_px <= sl + 0.35 * eff_atr) or (b_bot <= sl <= b_top):
                matching.append(c)
        if not matching:
            return raw_sl, False, ""
        target_c = max(matching, key=lambda c: float(c.get("band_top", c.get("price", sl))))
        c_px = float(target_c.get("price", sl))
        c_top = float(target_c.get("band_top", c_px))
        target_sl = c_top + 0.18 * eff_atr
        ceil_sl = min(sl + max_extra_atr * eff_atr, sl + abs(sl - entry) * 0.45)
        safe_sl = min(target_sl, ceil_sl)
        if safe_sl > entry and safe_sl > sl:
            usd_str = _fmt_usd(float(target_c.get("estimated_usd", 0.0) or 0.0))
            return safe_sl, True, f"Cleared Est. Short SL {usd_str} @ {c_px:.6g}"
        return raw_sl, False, ""

    return raw_sl, False, ""


class StopLossClusterService:
    """
    Redis + Futures LiquidationPoolEngine async singleton maintaining bounded per-symbol
    live opposite-side SL build-up bins, sweep memory, and trade deduplication timestamps.
    """

    def __init__(self, max_symbols: int = 200):
        self._max_symbols = max(16, int(max_symbols))
        self._state: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        self._liq_engines: "OrderedDict[str, Any]" = OrderedDict()

    def _get_state(self, key: str) -> Dict[str, Any]:
        st = self._state.get(key)
        if st is None:
            st = {"buildup_bins": {}, "recent_sweeps": [], "last_trade_ts_ms": 0.0, "last_liq_fetch_ts": 0.0}
            self._state[key] = st
        else:
            self._state.move_to_end(key)
        while len(self._state) > self._max_symbols:
            evicted, _ = self._state.popitem(last=False)
            self._liq_engines.pop(evicted, None)
        return st

    def _get_liq_engine(self, key: str, norm_sym: str):
        eng = self._liq_engines.get(key)
        if eng is not None:
            self._liq_engines.move_to_end(key)
            return eng
        try:
            from app.services.liquidation_pool_engine import LiquidationPoolEngine
            eng = LiquidationPoolEngine(norm_sym)
            self._liq_engines[key] = eng
            while len(self._liq_engines) > self._max_symbols:
                self._liq_engines.popitem(last=False)
            return eng
        except Exception as e:
            logger.debug(f"[SLClusters] LiquidationPoolEngine init skipped for {norm_sym}: {e}")
            return None

    async def compute_for_symbol(
        self,
        exchange_id: str,
        symbol: str,
        candles: List[Dict[str, Any]],
        current_price: float,
        atr: float,
        active_zone: Optional[Dict[str, Any]] = None,
        live_force: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        now_ms = time.time() * 1000.0
        norm_sym = str(symbol or "").strip().upper()
        if not norm_sym or current_price <= 0.0:
            return _empty_sl_map(float(current_price or 0.0), now_ms)

        try:
            from app.services.market_depth_service import market_depth_service
            from app.core.redis import redis_manager

            _, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
            redis = redis_manager.get_redis()
        except Exception as e:
            logger.debug(f"[SLClusters] Redis/normalize skipped for {exchange_id}:{norm_sym}: {e}")
            internal_ex = str(exchange_id or "binance").strip().lower()
            redis = None

        cache_key = f"{internal_ex}:{norm_sym}"
        st = self._get_state(cache_key)
        last_ts = float(st.get("last_trade_ts_ms", 0.0) or 0.0)

        # Read recent trades from Redis and filter strictly newer than last_trade_ts_ms (zero double-counting)
        new_trades: List[Dict[str, Any]] = []
        max_seen_ts = last_ts
        if redis is not None:
            trade_key = f"recent_trades:{internal_ex}:{norm_sym}"
            try:
                raw_trades = await redis.lrange(trade_key, -300, -1)
                for raw_item in raw_trades or []:
                    try:
                        s = raw_item.decode("utf-8", errors="ignore") if isinstance(raw_item, (bytes, bytearray)) else str(raw_item)
                        parsed = json.loads(s)
                        if not isinstance(parsed, dict):
                            continue
                        raw_t = float(parsed.get("timestampMs", parsed.get("timestamp", parsed.get("ts", 0))) or 0.0)
                        ts_ms = raw_t * 1000.0 if (0.0 < raw_t < 1e11) else raw_t
                        if ts_ms > last_ts:
                            new_trades.append(parsed)
                            if ts_ms > max_seen_ts:
                                max_seen_ts = ts_ms
                    except Exception:
                        continue
            except Exception as e:
                logger.debug(f"[SLClusters] Redis trades read failed for {trade_key}: {e}")

        # Futures ΔOI LiquidationPoolEngine fusion (never blocks bot loop if slow)
        liq_pools: List[Dict[str, Any]] = []
        if ":" in norm_sym:
            eng = self._get_liq_engine(cache_key, norm_sym)
            if eng is not None:
                try:
                    cached_pools, _ = eng.get_cached("24h")
                    now_sec = now_ms / 1000.0
                    if cached_pools:
                        eng.prune_swept_by_live_price(current_price)
                        liq_pools, _ = eng.get_cached("24h")
                    last_fetch = float(st.get("last_liq_fetch_ts", 0.0) or 0.0)
                    refresh_due = ((not liq_pools) and (now_sec - last_fetch) >= 45.0) or (
                        (now_sec - last_fetch) >= 180.0
                    )
                    if refresh_due:
                        st["last_liq_fetch_ts"] = now_sec
                        fresh_pools, _ = await asyncio.wait_for(
                            eng.compute_pools("24h", current_price=current_price),
                            timeout=1.8,
                        )
                        if fresh_pools:
                            liq_pools = fresh_pools
                except Exception as liq_err:
                    logger.debug(f"[SLClusters] LiquidationPoolEngine skipped for {norm_sym}: {liq_err}")

        sl_map, next_bins, next_sweeps = compute_stop_loss_clusters(
            candles=candles,
            current_price=current_price,
            atr=atr,
            active_zone=active_zone,
            trades=new_trades,
            liquidation_pools=liq_pools,
            live_force=live_force,
            prev_buildup_bins=st["buildup_bins"],
            prev_sweeps=st["recent_sweeps"],
            now_ms=now_ms,
        )
        st["buildup_bins"] = next_bins
        st["recent_sweeps"] = next_sweeps
        st["last_trade_ts_ms"] = max_seen_ts
        return sl_map


stop_loss_cluster_service = StopLossClusterService()

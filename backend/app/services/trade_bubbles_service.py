import logging
import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.helpers.candle_time import align_candle_bucket_sec, parse_timestamp_ms
from app.services.cme_futures_feed_adapter import cme_futures_feed_adapter
from app.services.footprint_recorder import compute_adaptive_footprint_step
from app.services.market_depth_service import market_depth_service

logger = logging.getLogger(__name__)


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        num = float(val)
        return num if math.isfinite(num) else default
    except (TypeError, ValueError):
        return default


def _parse_trade_timestamp_ms(trade: Dict[str, Any]) -> int:
    raw_ts = trade.get("timestamp")
    ts_ms = parse_timestamp_ms(raw_ts)
    if ts_ms > 0:
        return ts_ms
    raw_dt = trade.get("datetime")
    if isinstance(raw_dt, str) and raw_dt.strip():
        try:
            iso = raw_dt.strip().replace("Z", "+00:00")
            dt = datetime.fromisoformat(iso)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return int(dt.timestamp() * 1000.0)
        except Exception:
            return 0
    return 0


def _quantile_sorted(sorted_vals: List[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    n = len(sorted_vals)
    if n == 1:
        return sorted_vals[0]
    pos = max(0.0, min(float(n - 1), q * (n - 1)))
    lo = int(math.floor(pos))
    hi = min(n - 1, lo + 1)
    frac = pos - lo
    return sorted_vals[lo] * (1.0 - frac) + sorted_vals[hi] * frac


def _infer_side(trade: Dict[str, Any]) -> str:
    raw_side = str(trade.get("side") or "").strip().lower()
    if raw_side in ("buy", "sell"):
        return raw_side
    if "isBuyerMaker" in trade:
        return "sell" if bool(trade.get("isBuyerMaker")) else "buy"
    if "m" in trade:
        return "sell" if bool(trade.get("m")) else "buy"
    return "buy"


def _round_price(price: float, decimals: int) -> float:
    return round(float(price), max(2, min(12, decimals)))


def _price_decimals(step: float) -> int:
    if step <= 0 or not math.isfinite(step):
        return 4
    if step >= 1:
        return 4
    exp_val = math.floor(math.log10(step))
    return max(2, min(12, -exp_val + 2))


def _snap_price(price: float, step: float, decimals: int) -> float:
    if step <= 0 or not math.isfinite(step):
        return round(price, decimals)
    return round(math.floor((price / step) + 1e-9) * step, decimals)


class TradeBubblesService:
    """
    Modular Institutional Block Trade & Whale Sweep Engine (`Trade Bubbles`).

    Fixes and institutional capabilities:
      - Aligns `time` to exact chart candle boundaries via `align_candle_bucket_sec`
        so `chart.timeScale().timeToCoordinate(d.time)` maps 100% of block bubbles
        on any timeframe (`1m`, `5m`, `15m`, `1h`, `1d`, etc.) while keeping `trade_time_ms`.
      - Computes real USD/quote notional (`price * volume`), base size Z-score,
        percentile threshold (`p90` / `p95` / `p99`), and optional `min_notional_usd` filter.
      - Groups simultaneous institutional fills in the same `(candle_time, price_bucket, side)`
        into Sweep Clusters (`print_count >= 2`) when clustering is enabled.
      - Handles sub-cent tokens (`PEPE`, `SHIB`, `BONK`), Binance Spot/USD-M/COIN-M,
        and unsupported feeds (`oanda`, unconfigured `cme`) cleanly.
    """

    async def detect_trade_bubbles_with_meta(
        self,
        symbol: str,
        exchange_id: str = "binance",
        interval: str = "5m",
        limit: int = 1000,
        percentile: float = 95.0,
        min_notional_usd: float = 0.0,
        cluster_sweeps: bool = True,
        max_bubbles: int = 60,
    ) -> Dict[str, Any]:
        norm_sym = str(symbol or "").strip().upper()
        base_ex, internal_ex = market_depth_service.normalize_exchange_id(exchange_id, norm_sym)
        eff_pct = max(80.0, min(99.5, _safe_float(percentile, 95.0)))
        eff_min_notional = max(0.0, _safe_float(min_notional_usd, 0.0))
        eff_limit = max(50, min(int(limit or 1000), 5000))
        eff_max_bubbles = max(5, min(int(max_bubbles or 60), 150))
        eff_interval = str(interval or "5m").strip() or "5m"

        if not norm_sym:
            return self._empty_result(
                symbol=norm_sym,
                exchange=internal_ex,
                interval=eff_interval,
                percentile=eff_pct,
                min_notional_usd=eff_min_notional,
                supported=False,
                reason="Missing symbol.",
            )

        if base_ex == "oanda":
            return self._empty_result(
                symbol=norm_sym,
                exchange=internal_ex,
                interval=eff_interval,
                percentile=eff_pct,
                min_notional_usd=eff_min_notional,
                supported=False,
                reason="Forex spot CFDs (OANDA) do not publish individual block trade prints.",
            )

        if base_ex == "cme" and not cme_futures_feed_adapter.is_configured:
            return self._empty_result(
                symbol=norm_sym,
                exchange=internal_ex,
                interval=eff_interval,
                percentile=eff_pct,
                min_notional_usd=eff_min_notional,
                supported=False,
                reason="CME futures trade feed is not configured.",
            )

        trades, source = await self._fetch_trades(base_ex, internal_ex, norm_sym, eff_limit)
        if not trades:
            return self._empty_result(
                symbol=norm_sym,
                exchange=internal_ex,
                interval=eff_interval,
                percentile=eff_pct,
                min_notional_usd=eff_min_notional,
                source=source,
                supported=True,
                reason="No recent trade prints cached yet.",
            )

        normalized: List[Dict[str, Any]] = []
        seen_ids = set()
        for t in trades:
            if not isinstance(t, dict):
                continue
            tid = str(t.get("id") or "")
            if tid:
                if tid in seen_ids:
                    continue
                seen_ids.add(tid)

            px = _safe_float(t.get("price"))
            vol = _safe_float(t.get("amount") if t.get("amount") is not None else t.get("volume"))
            ts_ms = _parse_trade_timestamp_ms(t)
            if px <= 0 or vol <= 0 or ts_ms <= 0:
                continue

            candle_time = align_candle_bucket_sec(ts_ms, eff_interval)
            if candle_time <= 0:
                continue

            notional = px * vol
            if not math.isfinite(notional) or notional <= 0:
                continue

            normalized.append(
                {
                    "id": tid or None,
                    "trade_time_ms": ts_ms,
                    "time": candle_time,
                    "price": px,
                    "volume": vol,
                    "notional_usd": notional,
                    "side": _infer_side(t),
                }
            )

        if not normalized:
            return self._empty_result(
                symbol=norm_sym,
                exchange=internal_ex,
                interval=eff_interval,
                percentile=eff_pct,
                min_notional_usd=eff_min_notional,
                source=source,
                supported=True,
                reason="No valid trade prints found in window.",
            )

        notionals_sorted = sorted(tr["notional_usd"] for tr in normalized)
        vols_sorted = sorted(tr["volume"] for tr in normalized)
        n_trades = len(normalized)
        mean_notional = sum(notionals_sorted) / n_trades
        median_notional = _quantile_sorted(notionals_sorted, 0.5)
        variance = sum((x - mean_notional) ** 2 for x in notionals_sorted) / n_trades
        std_notional = math.sqrt(variance) if variance > 0 else 0.0

        q_frac = eff_pct / 100.0
        pct_threshold_notional = _quantile_sorted(notionals_sorted, q_frac)
        pct_threshold_vol = _quantile_sorted(vols_sorted, q_frac)

        # Require qualifying fills to exceed both the percentile tail AND 2.5x median
        # trade size (unless explicit min_notional_usd overrides) so flat retail queues
        # never aggregate into artificial "whale sweeps".
        anti_flat_floor = median_notional * 2.5 if median_notional > 0 else 0.0
        threshold_notional = max(pct_threshold_notional, eff_min_notional, anti_flat_floor)
        threshold_vol = pct_threshold_vol

        # Adaptive clustering step based on median traded price
        prices_sorted = sorted(tr["price"] for tr in normalized)
        mid_px = prices_sorted[len(prices_sorted) // 2]
        cluster_step = compute_adaptive_footprint_step(mid_px)
        decimals = _price_decimals(cluster_step)

        qualified = [tr for tr in normalized if tr["notional_usd"] >= threshold_notional and tr["notional_usd"] > 0]
        if not qualified:
            return self._empty_result(
                symbol=norm_sym,
                exchange=internal_ex,
                interval=eff_interval,
                percentile=eff_pct,
                min_notional_usd=eff_min_notional,
                source=source,
                trade_count=n_trades,
                threshold_volume=round(threshold_vol, 6),
                threshold_notional_usd=round(threshold_notional, 2),
                mean_notional_usd=round(mean_notional, 2),
                supported=True,
                reason=f"No blocks above ${threshold_notional:,.0f} ({eff_pct:.0f}th pct).",
            )

        bubbles: List[Dict[str, Any]] = []
        if cluster_sweeps:
            grouped: Dict[Tuple[int, float, str], List[Dict[str, Any]]] = {}
            for tr in qualified:
                snapped = _snap_price(tr["price"], cluster_step, decimals)
                key = (tr["time"], snapped, tr["side"])
                grouped.setdefault(key, []).append(tr)

            for (candle_sec, _snapped_px, side), group in grouped.items():
                total_vol = sum(g["volume"] for g in group)
                total_notional = sum(g["notional_usd"] for g in group)
                vwap_price = total_notional / total_vol if total_vol > 0 else group[0]["price"]
                max_single_notional = max(g["notional_usd"] for g in group)
                latest_ms = max(g["trade_time_ms"] for g in group)
                z_score = (total_notional - mean_notional) / std_notional if std_notional > 1e-9 else 0.0
                tier = self._classify_tier(
                    total_notional, threshold_notional, z_score, len(group)
                )
                bubbles.append(
                    {
                        "time": candle_sec,
                        "trade_time_ms": latest_ms,
                        "price": _round_price(vwap_price, decimals),
                        "volume": round(total_vol, 6),
                        "notional_usd": round(total_notional, 2),
                        "max_fill_usd": round(max_single_notional, 2),
                        "side": side,
                        "print_count": len(group),
                        "z_score": round(max(0.0, z_score), 2),
                        "tier": tier,
                    }
                )
        else:
            for tr in qualified:
                z_score = (tr["notional_usd"] - mean_notional) / std_notional if std_notional > 1e-9 else 0.0
                tier = self._classify_tier(tr["notional_usd"], threshold_notional, z_score, 1)
                bubbles.append(
                    {
                        "time": tr["time"],
                        "trade_time_ms": tr["trade_time_ms"],
                        "price": _round_price(tr["price"], decimals),
                        "volume": round(tr["volume"], 6),
                        "notional_usd": round(tr["notional_usd"], 2),
                        "max_fill_usd": round(tr["notional_usd"], 2),
                        "side": tr["side"],
                        "print_count": 1,
                        "z_score": round(max(0.0, z_score), 2),
                        "tier": tier,
                    }
                )

        # Keep largest / most impactful bubbles capped to eff_max_bubbles, then sort chronologically
        bubbles.sort(key=lambda b: (b["notional_usd"], b["trade_time_ms"]), reverse=True)
        bubbles = bubbles[:eff_max_bubbles]
        bubbles.sort(key=lambda b: (b["time"], b["trade_time_ms"]))

        buy_notional = sum(b["notional_usd"] for b in bubbles if b["side"] == "buy")
        sell_notional = sum(b["notional_usd"] for b in bubbles if b["side"] == "sell")
        buy_count = sum(1 for b in bubbles if b["side"] == "buy")
        sell_count = sum(1 for b in bubbles if b["side"] == "sell")
        whale_count = sum(1 for b in bubbles if b["tier"] == "whale")
        sweep_count = sum(1 for b in bubbles if b["print_count"] >= 2)
        largest = max(bubbles, key=lambda b: b["notional_usd"])

        return {
            "rows": bubbles,
            "meta": {
                "symbol": norm_sym,
                "exchange": internal_ex,
                "interval": eff_interval,
                "percentile": eff_pct,
                "min_notional_usd": eff_min_notional,
                "cluster_sweeps": bool(cluster_sweeps),
                "tick_step": cluster_step,
                "source": source,
                "trade_count": n_trades,
                "bubble_count": len(bubbles),
                "buy_count": buy_count,
                "sell_count": sell_count,
                "whale_count": whale_count,
                "sweep_count": sweep_count,
                "buy_notional_usd": round(buy_notional, 2),
                "sell_notional_usd": round(sell_notional, 2),
                "net_delta_usd": round(buy_notional - sell_notional, 2),
                "threshold_volume": round(threshold_vol, 6),
                "threshold_notional_usd": round(threshold_notional, 2),
                "mean_notional_usd": round(mean_notional, 2),
                "max_notional_usd": round(largest["notional_usd"], 2),
                "largest_price": largest["price"],
                "largest_side": largest["side"],
                "supported": True,
                "reason": None,
            },
        }

    def _classify_tier(
        self,
        notional_usd: float,
        threshold_notional: float,
        z_score: float,
        print_count: int,
    ) -> str:
        ratio = notional_usd / max(threshold_notional, 1e-9)
        if z_score >= 4.0 or ratio >= 4.0 or print_count >= 5:
            return "whale"
        if z_score >= 2.0 or ratio >= 2.0 or print_count >= 3:
            return "institutional"
        return "block"

    async def _fetch_trades(
        self,
        base_ex: str,
        internal_ex: str,
        symbol: str,
        limit: int,
    ) -> Tuple[List[Dict[str, Any]], str]:
        try:
            from app.services.delta_profile_service import delta_profile_service

            trades, source = await delta_profile_service._fetch_fallback_trades(
                base_ex, internal_ex, symbol, limit
            )
            return trades or [], source
        except Exception as err:
            logger.debug(f"[TradeBubbles] trade fetch error for {internal_ex}:{symbol}: {err}")
            return [], "none"

    def _empty_result(
        self,
        *,
        symbol: str,
        exchange: str,
        interval: str,
        percentile: float,
        min_notional_usd: float,
        source: str = "none",
        trade_count: int = 0,
        threshold_volume: float = 0.0,
        threshold_notional_usd: float = 0.0,
        mean_notional_usd: float = 0.0,
        supported: bool = True,
        reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        return {
            "rows": [],
            "meta": {
                "symbol": symbol,
                "exchange": exchange,
                "interval": interval,
                "percentile": percentile,
                "min_notional_usd": min_notional_usd,
                "cluster_sweeps": True,
                "tick_step": 0.0,
                "source": source,
                "trade_count": trade_count,
                "bubble_count": 0,
                "buy_count": 0,
                "sell_count": 0,
                "whale_count": 0,
                "sweep_count": 0,
                "buy_notional_usd": 0.0,
                "sell_notional_usd": 0.0,
                "net_delta_usd": 0.0,
                "threshold_volume": threshold_volume,
                "threshold_notional_usd": threshold_notional_usd,
                "mean_notional_usd": mean_notional_usd,
                "max_notional_usd": 0.0,
                "largest_price": 0.0,
                "largest_side": None,
                "supported": supported,
                "reason": reason,
            },
        }


trade_bubbles_service = TradeBubblesService()

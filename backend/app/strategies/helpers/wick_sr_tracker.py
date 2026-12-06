"""
WallHunter Smart Support & Resistance Live State Tracker
======================================================
Shares the unified `compute_smart_sr_levels` detection engine with the UI chart
while maintaining a thread-safe per-level live state machine:
  ACTIVE -> BROKEN_SWEEP_WATCH -> (recovered: sweep) ACTIVE | (confirmed: elapsed >= N candles) BROKEN_RETEST
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Dict, List, Optional

from app.services.smart_sr_service import compute_smart_sr_levels, timeframe_to_seconds

logger = logging.getLogger(__name__)


class WickSRTracker:
    def __init__(
        self,
        timeframe: str = "15m",
        atr_period: int = 14,
        atr_multiplier: float = 0.5,
        sweep_threshold_candles: int = 3,
        min_touches: int = 3,
        lookback: int = 300,
    ):
        self.timeframe = timeframe
        self.atr_period = atr_period
        self.atr_multiplier = atr_multiplier
        self.sweep_threshold_candles = sweep_threshold_candles
        self.min_touches = min_touches
        self.lookback = lookback

        self._lock = threading.RLock()
        self.levels: List[Dict[str, Any]] = []
        self.last_live_price: Optional[float] = None
        self.last_close: float = 0.0
        self._is_first_evaluation: bool = True

    def reset_state(self) -> None:
        """Clear tracked levels and re-arm first-evaluation guard after live config change."""
        with self._lock:
            self.levels = []
            self._is_first_evaluation = True

    def update_levels(
        self,
        klines: List[Dict[str, Any]],
        orderbook: Optional[Dict[str, Any]] = None,
    ) -> List[Dict[str, Any]]:
        """
        Recompute S/R clusters using the unified Smart S&R engine while preserving
        active sweep/retest state for matching persistent levels.
        """
        if not klines or len(klines) < self.atr_period + 3:
            return []

        computed = compute_smart_sr_levels(
            klines=klines,
            lookback=self.lookback,
            min_touches=self.min_touches,
            atr_period=self.atr_period,
            atr_multiplier=self.atr_multiplier,
            max_levels=14,
            timeframe=self.timeframe,
            orderbook=orderbook,
            include_flipped=False,  # State machine below tracks ACTIVE -> BROKEN_SWEEP_WATCH -> BROKEN_RETEST
        )

        tolerance = float(computed.get("tolerance") or 0.0)
        latest_close = float(computed.get("last_close") or 0.0)
        now_ts = time.time()

        with self._lock:
            self.last_close = latest_close
            new_levels: List[Dict[str, Any]] = []

            for lv in computed.get("levels") or []:
                px = float(lv["price"])
                orig_type = str(lv["original_type"])
                top_zone = float(lv["zone"]["top"])
                bottom_zone = float(lv["zone"]["bottom"])
                touches = int(lv["touch_count"])

                existing = None
                for e in self.levels:
                    if abs(e["price"] - px) <= max(tolerance, 1e-12) and e["original_type"] == orig_type:
                        existing = e
                        break

                if existing:
                    existing["touches"] = touches
                    existing["price"] = px
                    existing["top_band"] = top_zone
                    existing["bottom_band"] = bottom_zone
                    existing["confluence_score"] = int(lv.get("confluence_score", 0))
                    new_levels.append(existing)
                else:
                    is_broken = bool(lv.get("is_broken", False))
                    status = "BROKEN_SWEEP_WATCH" if is_broken else "ACTIVE"
                    new_levels.append(
                        {
                            "price": px,
                            "type": orig_type,
                            "original_type": orig_type,
                            "touches": touches,
                            "confluence_score": int(lv.get("confluence_score", 0)),
                            "top_band": top_zone,
                            "bottom_band": bottom_zone,
                            "status": status,
                            "candles_since_break": 0,
                            "break_timestamp": now_ts if is_broken else None,
                            "last_price_state": None,
                            "is_valid_resting": False,
                        }
                    )

            self.levels = new_levels
            if self.levels:
                logger.debug(
                    f"[WickSR] Active Tracking {len(self.levels)} levels ({self.timeframe}). "
                    f"ATR: {computed.get('atr', 0):.4f}, Tolerance: {tolerance:.4f}"
                )
            return list(self.levels)

    def get_signals(self, latest_close: float, now_ts: Optional[float] = None) -> List[Dict[str, Any]]:
        """
        Evaluate live execution signals against actively tracked zones.
        Uses candle-duration-normalized break timestamps so `sweep_threshold_candles`
        reflects real candles rather than WebSocket tick count.
        """
        signals: List[Dict[str, Any]] = []
        now = float(now_ts if now_ts is not None else time.time())
        tf_seconds = max(1, timeframe_to_seconds(self.timeframe))

        with self._lock:
            if self._is_first_evaluation:
                self._is_first_evaluation = False
                self.last_live_price = latest_close
                for level in self.levels:
                    if latest_close > level["top_band"]:
                        level["last_price_state"] = "above"
                    elif latest_close < level["bottom_band"]:
                        level["last_price_state"] = "below"
                    else:
                        level["last_price_state"] = "inside"
                return signals

            self.last_live_price = latest_close

            for level in self.levels:
                if latest_close > level["top_band"]:
                    current_state = "above"
                elif latest_close < level["bottom_band"]:
                    current_state = "below"
                else:
                    current_state = "inside"

                last_state = level.get("last_price_state")
                level["last_price_state"] = current_state

                if last_state is None:
                    continue

                if level["status"] == "ACTIVE":
                    if current_state == "inside":
                        valid_entry = (
                            (level["type"] == "resistance" and last_state == "below")
                            or (level["type"] == "support" and last_state == "above")
                        )
                        if valid_entry or level.get("is_valid_resting"):
                            if now - level.get("last_trigger_time", 0) > 300:
                                signals.append(
                                    {
                                        "mode": "bounce",
                                        "side": "short" if level["type"] == "resistance" else "long",
                                        "price": level["price"],
                                    }
                                )
                                level["last_trigger_time"] = now
                                level["is_valid_resting"] = True
                    else:
                        level["is_valid_resting"] = False

                    if level["type"] == "resistance" and current_state == "above" and last_state in ("inside", "below"):
                        if now - level.get("last_trigger_time", 0) > 300:
                            signals.append({"mode": "breakout", "side": "long", "price": level["price"]})
                            level["last_trigger_time"] = now
                        level["status"] = "BROKEN_SWEEP_WATCH"
                        level["candles_since_break"] = 0
                        level["break_timestamp"] = now
                        level["is_valid_resting"] = False
                    elif level["type"] == "support" and current_state == "below" and last_state in ("inside", "above"):
                        if now - level.get("last_trigger_time", 0) > 300:
                            signals.append({"mode": "breakout", "side": "short", "price": level["price"]})
                            level["last_trigger_time"] = now
                        level["status"] = "BROKEN_SWEEP_WATCH"
                        level["candles_since_break"] = 0
                        level["break_timestamp"] = now
                        level["is_valid_resting"] = False

                elif level["status"] == "BROKEN_SWEEP_WATCH":
                    break_ts = float(level.get("break_timestamp") or now)
                    elapsed_candles = int(max(0.0, (now - break_ts) / tf_seconds))
                    level["candles_since_break"] = elapsed_candles

                    recovered = (
                        (level["original_type"] == "resistance" and current_state == "inside" and last_state == "above")
                        or (level["original_type"] == "support" and current_state == "inside" and last_state == "below")
                    )

                    if recovered:
                        if now - level.get("last_trigger_time", 0) > 300:
                            signals.append(
                                {
                                    "mode": "sweep",
                                    "side": "short" if level["original_type"] == "resistance" else "long",
                                    "price": level["price"],
                                }
                            )
                            level["last_trigger_time"] = now
                        level["status"] = "ACTIVE"
                        level["candles_since_break"] = 0
                        level["break_timestamp"] = None
                        level["is_valid_resting"] = True
                    elif elapsed_candles >= self.sweep_threshold_candles:
                        level["status"] = "BROKEN_RETEST"
                        level["type"] = "support" if level["original_type"] == "resistance" else "resistance"

                elif level["status"] == "BROKEN_RETEST":
                    if current_state == "inside":
                        valid_retest = (
                            (level["type"] == "resistance" and last_state == "below")
                            or (level["type"] == "support" and last_state == "above")
                        )
                        if valid_retest or level.get("is_valid_resting"):
                            if now - level.get("last_trigger_time", 0) > 300:
                                signals.append(
                                    {
                                        "mode": "retest",
                                        "side": "short" if level["type"] == "resistance" else "long",
                                        "price": level["price"],
                                    }
                                )
                                level["last_trigger_time"] = now
                                level["is_valid_resting"] = True
                    else:
                        level["is_valid_resting"] = False

        return signals

    def get_dynamic_tp(self, side: str, entry_price: float, frontrun_pct: float = 0.0) -> Optional[float]:
        """
        Calculate the nearest Smart S/R zone TP target (including polarity-flipped BROKEN_RETEST levels).
        """
        valid_targets: List[float] = []
        with self._lock:
            for level in self.levels:
                if level["status"] not in ("ACTIVE", "BROKEN_RETEST"):
                    continue

                if side == "buy":
                    if level["type"] == "resistance" and level["bottom_band"] > entry_price:
                        valid_targets.append(level["bottom_band"])
                elif side == "sell":
                    if level["type"] == "support" and level["top_band"] < entry_price:
                        valid_targets.append(level["top_band"])

        if not valid_targets:
            return None

        if side == "buy":
            target_price = min(valid_targets)
            if frontrun_pct > 0:
                distance = target_price - entry_price
                if distance > 0:
                    target_price = target_price - (distance * (frontrun_pct / 100))
        else:
            target_price = max(valid_targets)
            if frontrun_pct > 0:
                distance = entry_price - target_price
                if distance > 0:
                    target_price = target_price + (distance * (frontrun_pct / 100))

        return target_price

"""
WallHunter Auto Trading Zone & Breakout/Breakdown Live Bot Tracker
==================================================================
Thread-safe 24/7 bot helper backed by `app.services.trading_zone_service.compute_trading_zone`.

Capabilities:
  - Evaluates live OHLCV (+ optional L2 orderbook) on every bot tick / candle update
  - Emits actionable trade signals with exact Entry, Invalidation (SL), TP1, TP2 & Confidence Score:
      * BREAKOUT_LONG      (confirmed close above Breakout Trigger Zone)
      * BREAKDOWN_SHORT    (confirmed close below Breakdown Trigger Zone)
      * FAKEOUT_SHORT      (Bull Trap liquidity sweep rejected back into range)
      * FAKEOUT_LONG       (Bear Trap liquidity sweep reclaimed back into range)
  - Prevents duplicate firing on the same candle or during initial bot boot (`_is_first_eval`)
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Dict, List, Optional

from app.services.trading_zone_service import compute_trading_zone

logger = logging.getLogger(__name__)


class TradingZoneTracker:
    def __init__(
        self,
        timeframe: str = "15m",
        lookback: int = 80,
        sensitivity: str = "balanced",
        atr_multiplier: float = 0.45,
        min_confidence: int = 62,
        enable_fakeout_reversals: bool = True,
        cooldown_seconds: int = 120,
    ):
        self.timeframe = timeframe
        self.lookback = max(20, min(500, int(lookback or 80)))
        self.sensitivity = sensitivity if sensitivity in ("tight", "balanced", "wide") else "balanced"
        self.atr_multiplier = max(0.15, min(2.0, float(atr_multiplier or 0.45)))
        self.min_confidence = max(20, min(99, int(min_confidence or 62)))
        self.enable_fakeout_reversals = bool(enable_fakeout_reversals)
        self.cooldown_seconds = max(0, int(cooldown_seconds or 0))

        self._lock = threading.RLock()
        self.latest_result: Optional[Dict[str, Any]] = None
        self._last_signal_key: str = ""
        self._last_signal_ts: float = 0.0
        self._is_first_eval: bool = True

    def reset_state(self) -> None:
        with self._lock:
            self.latest_result = None
            self._last_signal_key = ""
            self._last_signal_ts = 0.0
            self._is_first_eval = True

    def update(
        self,
        klines: List[Dict[str, Any]],
        orderbook: Optional[Dict[str, Any]] = None,
    ) -> Optional[Dict[str, Any]]:
        """Recompute active Trading Zone, Breakout/Breakdown corridors & state."""
        res = compute_trading_zone(
            klines=klines,
            lookback=self.lookback,
            sensitivity=self.sensitivity,
            atr_multiplier=self.atr_multiplier,
            include_historical=False,
            orderbook=orderbook,
        )
        with self._lock:
            self.latest_result = res
            if self._is_first_eval and res is not None:
                # Arm baseline on first boot so existing historical breakout doesn't fire retroactively
                latest_ev = res.get("latest_event") or {}
                self._last_signal_key = f"{res['state']}:{latest_ev.get('time', res['active_zone']['end_time'])}"
                self._is_first_eval = False
        return res

    def evaluate_signal(
        self,
        klines: Optional[List[Dict[str, Any]]] = None,
        orderbook: Optional[Dict[str, Any]] = None,
        now_ts: Optional[float] = None,
    ) -> Optional[Dict[str, Any]]:
        """
        Evaluate whether a fresh, tradeable Breakout / Breakdown / Fakeout Reversal signal
        has triggered. Returns None when consolidating, below min_confidence, or on cooldown.
        """
        if klines is not None:
            res = self.update(klines, orderbook=orderbook)
        else:
            with self._lock:
                res = self.latest_result

        if not res:
            return None

        state = str(res.get("state", "CONSOLIDATING"))
        conf = int(res.get("confirmation_score", 0))
        if conf < self.min_confidence:
            return None

        now = float(now_ts if now_ts is not None else time.time())
        latest_ev = res.get("latest_event") or {}
        event_time = latest_ev.get("time", res["active_zone"]["end_time"])
        signal_key = f"{state}:{event_time}"

        with self._lock:
            if signal_key == self._last_signal_key:
                return None
            if self.cooldown_seconds > 0 and (now - self._last_signal_ts) < self.cooldown_seconds:
                return None

            az = res["active_zone"]
            brk_t = res["breakout_targets"]
            bkd_t = res["breakdown_targets"]
            px = float(res["current_price"])

            signal: Optional[Dict[str, Any]] = None
            if state == "BREAKOUT_CONFIRMED":
                signal = {
                    "action": "BUY",
                    "signal_type": "BREAKOUT_LONG",
                    "timeframe": self.timeframe,
                    "entry_price": px,
                    "stop_loss": brk_t["invalidation"],
                    "tp1": brk_t["tp1"],
                    "tp2": brk_t["tp2"],
                    "confidence": conf,
                    "bias_pct": res["bias_pct"],
                    "squeeze_score": res["squeeze_score"],
                    "zone_top": az["top"],
                    "zone_bottom": az["bottom"],
                    "poc": az["poc"],
                    "reason": f"Trading Zone Breakout confirmed ({conf}% score, {res['volume_ratio']}x vol)",
                }
            elif state == "BREAKDOWN_CONFIRMED":
                signal = {
                    "action": "SELL",
                    "signal_type": "BREAKDOWN_SHORT",
                    "timeframe": self.timeframe,
                    "entry_price": px,
                    "stop_loss": bkd_t["invalidation"],
                    "tp1": bkd_t["tp1"],
                    "tp2": bkd_t["tp2"],
                    "confidence": conf,
                    "bias_pct": res["bias_pct"],
                    "squeeze_score": res["squeeze_score"],
                    "zone_top": az["top"],
                    "zone_bottom": az["bottom"],
                    "poc": az["poc"],
                    "reason": f"Trading Zone Breakdown confirmed ({conf}% score, {res['volume_ratio']}x vol)",
                }
            elif self.enable_fakeout_reversals and state == "FAKEOUT_BULL_TRAP":
                signal = {
                    "action": "SELL",
                    "signal_type": "FAKEOUT_SHORT",
                    "timeframe": self.timeframe,
                    "entry_price": px,
                    "stop_loss": res["breakout_zone"]["top"],
                    "tp1": az["poc"],
                    "tp2": az["bottom"],
                    "confidence": conf,
                    "bias_pct": res["bias_pct"],
                    "squeeze_score": res["squeeze_score"],
                    "zone_top": az["top"],
                    "zone_bottom": az["bottom"],
                    "poc": az["poc"],
                    "reason": f"Bull Trap fakeout sweep above {az['top']} rejected back inside zone",
                }
            elif self.enable_fakeout_reversals and state == "FAKEOUT_BEAR_TRAP":
                signal = {
                    "action": "BUY",
                    "signal_type": "FAKEOUT_LONG",
                    "timeframe": self.timeframe,
                    "entry_price": px,
                    "stop_loss": res["breakdown_zone"]["bottom"],
                    "tp1": az["poc"],
                    "tp2": az["top"],
                    "confidence": conf,
                    "bias_pct": res["bias_pct"],
                    "squeeze_score": res["squeeze_score"],
                    "zone_top": az["top"],
                    "zone_bottom": az["bottom"],
                    "poc": az["poc"],
                    "reason": f"Bear Trap fakeout sweep below {az['bottom']} reclaimed back inside zone",
                }

            if signal is not None:
                self._last_signal_key = signal_key
                self._last_signal_ts = now
                logger.info(
                    f"[TradingZoneTracker] {signal['signal_type']} ({self.timeframe}) "
                    f"@ {px:.6g} | SL={signal['stop_loss']:.6g} TP1={signal['tp1']:.6g} ({conf}%)"
                )
            return signal

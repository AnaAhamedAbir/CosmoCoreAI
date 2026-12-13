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
from typing import Any, Dict, Iterable, List, Optional

from app.services.trading_zone_service import compute_trading_zone

logger = logging.getLogger(__name__)

_STATE_TO_EVENT_KIND = {
    "BREAKOUT_CONFIRMED": "BREAKOUT",
    "BREAKDOWN_CONFIRMED": "BREAKDOWN",
    "FAKEOUT_BULL_TRAP": "FAKEOUT_BULL_TRAP",
    "FAKEOUT_BEAR_TRAP": "FAKEOUT_BEAR_TRAP",
}


def _build_signal_key(res: Dict[str, Any]) -> str:
    """Build a stable dedup key that does not drift on every new bar when no matching event exists."""
    state = str(res.get("state", "CONSOLIDATING"))
    expected_kind = _STATE_TO_EVENT_KIND.get(state)
    latest_ev = res.get("latest_event") or {}
    if expected_kind and latest_ev.get("kind") == expected_kind and latest_ev.get("time") is not None:
        return f"{state}:{latest_ev['time']}"
    az = res.get("active_zone") or {}
    # Anchor to the zone's start_time (stable across bars) rather than end_time (drifts every bar)
    zone_anchor = az.get("start_time", az.get("end_time", 0))
    return f"{state}:zone:{zone_anchor}"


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

    def update_config(
        self,
        *,
        timeframe: Optional[str] = None,
        lookback: Optional[int] = None,
        sensitivity: Optional[str] = None,
        atr_multiplier: Optional[float] = None,
        min_confidence: Optional[int] = None,
        enable_fakeout_reversals: Optional[bool] = None,
        reset: bool = False,
    ) -> None:
        """Thread-safe hot-reload of tracker parameters."""
        with self._lock:
            if timeframe is not None:
                self.timeframe = str(timeframe or "15m")
            if lookback is not None:
                self.lookback = max(20, min(500, int(lookback or 80)))
            if sensitivity is not None:
                self.sensitivity = sensitivity if sensitivity in ("tight", "balanced", "wide") else "balanced"
            if atr_multiplier is not None:
                self.atr_multiplier = max(0.15, min(2.0, float(atr_multiplier or 0.45)))
            if min_confidence is not None:
                self.min_confidence = max(20, min(99, int(min_confidence or 62)))
            if enable_fakeout_reversals is not None:
                self.enable_fakeout_reversals = bool(enable_fakeout_reversals)
            if reset:
                self.latest_result = None
                self._last_signal_key = ""
                self._last_signal_ts = 0.0
                self._is_first_eval = True

    def commit_signal(self, signal_key: str, now_ts: Optional[float] = None) -> None:
        """Record a signal as consumed (called after bot direction/balance checks pass)."""
        if not signal_key:
            return
        with self._lock:
            self._last_signal_key = signal_key
            self._last_signal_ts = float(now_ts if now_ts is not None else time.time())

    def update(
        self,
        klines: List[Dict[str, Any]],
        orderbook: Optional[Dict[str, Any]] = None,
    ) -> Optional[Dict[str, Any]]:
        """Recompute active Trading Zone, Breakout/Breakdown corridors & state."""
        with self._lock:
            lb = self.lookback
            sens = self.sensitivity
            atr_mult = self.atr_multiplier
        res = compute_trading_zone(
            klines=klines,
            lookback=lb,
            sensitivity=sens,
            atr_multiplier=atr_mult,
            include_historical=False,
            orderbook=orderbook,
        )
        with self._lock:
            self.latest_result = res
            if self._is_first_eval and res is not None:
                # Arm baseline on first boot so existing historical breakout doesn't fire retroactively
                self._last_signal_key = _build_signal_key(res)
                self._is_first_eval = False
        return res

    def evaluate_signal(
        self,
        klines: Optional[List[Dict[str, Any]]] = None,
        orderbook: Optional[Dict[str, Any]] = None,
        now_ts: Optional[float] = None,
        allowed_sides: Optional[Iterable[str]] = None,
        auto_commit: bool = True,
    ) -> Optional[Dict[str, Any]]:
        """
        Evaluate whether a fresh, tradeable Breakout / Breakdown / Fakeout Reversal signal
        has triggered. Returns None when consolidating, below min_confidence, disallowed side,
        or on cooldown. Set `auto_commit=False` and call `commit_signal(sig["signal_key"])`
        after external checks (balance/order execution) to avoid burning cooldown on rejected orders.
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
        with self._lock:
            min_conf = self.min_confidence
            enable_fakeout = self.enable_fakeout_reversals
            cooldown_secs = self.cooldown_seconds
            tf = self.timeframe
            if conf < min_conf:
                return None

            now = float(now_ts if now_ts is not None else time.time())
            signal_key = _build_signal_key(res)

            if signal_key == self._last_signal_key:
                return None
            if cooldown_secs > 0 and (now - self._last_signal_ts) < cooldown_secs:
                return None

            az = res["active_zone"]
            brk_t = res["breakout_targets"]
            bkd_t = res["breakdown_targets"]
            px = float(res["current_price"])
            atr = max(float(res.get("atr", 0.0) or 0.0), px * 0.002, 1e-8)

            allowed_set = {str(s).upper() for s in allowed_sides} if allowed_sides is not None else None

            signal: Optional[Dict[str, Any]] = None
            if state == "BREAKOUT_CONFIRMED":
                tp1 = brk_t["tp1"] if brk_t["tp1"] > px else (brk_t["tp2"] if brk_t["tp2"] > px else round(px + atr, 8))
                tp2 = brk_t["tp2"] if brk_t["tp2"] > tp1 else round(tp1 + atr * 0.8, 8)
                sl = brk_t["invalidation"] if brk_t["invalidation"] < px else round(max(0.0, px - atr), 8)
                signal = {
                    "action": "BUY",
                    "signal_type": "BREAKOUT_LONG",
                    "signal_key": signal_key,
                    "timeframe": tf,
                    "entry_price": px,
                    "stop_loss": sl,
                    "tp1": tp1,
                    "tp2": tp2,
                    "confidence": conf,
                    "bias_pct": res["bias_pct"],
                    "squeeze_score": res["squeeze_score"],
                    "zone_top": az["top"],
                    "zone_bottom": az["bottom"],
                    "poc": az["poc"],
                    "reason": f"Trading Zone Breakout confirmed ({conf}% score, {res['volume_ratio']}x vol)",
                }
            elif state == "BREAKDOWN_CONFIRMED":
                tp1 = bkd_t["tp1"] if bkd_t["tp1"] < px else (bkd_t["tp2"] if bkd_t["tp2"] < px else round(max(0.0, px - atr), 8))
                tp2 = bkd_t["tp2"] if bkd_t["tp2"] < tp1 else round(max(0.0, tp1 - atr * 0.8), 8)
                sl = bkd_t["invalidation"] if bkd_t["invalidation"] > px else round(px + atr, 8)
                signal = {
                    "action": "SELL",
                    "signal_type": "BREAKDOWN_SHORT",
                    "signal_key": signal_key,
                    "timeframe": tf,
                    "entry_price": px,
                    "stop_loss": sl,
                    "tp1": tp1,
                    "tp2": tp2,
                    "confidence": conf,
                    "bias_pct": res["bias_pct"],
                    "squeeze_score": res["squeeze_score"],
                    "zone_top": az["top"],
                    "zone_bottom": az["bottom"],
                    "poc": az["poc"],
                    "reason": f"Trading Zone Breakdown confirmed ({conf}% score, {res['volume_ratio']}x vol)",
                }
            elif enable_fakeout and state == "FAKEOUT_BULL_TRAP":
                tp1 = az["poc"] if az["poc"] < px else (az["bottom"] if az["bottom"] < px else round(max(0.0, px - atr), 8))
                tp2 = az["bottom"] if az["bottom"] < tp1 else round(max(0.0, tp1 - atr * 0.8), 8)
                sl = res["breakout_zone"]["top"] if res["breakout_zone"]["top"] > px else round(px + atr, 8)
                signal = {
                    "action": "SELL",
                    "signal_type": "FAKEOUT_SHORT",
                    "signal_key": signal_key,
                    "timeframe": tf,
                    "entry_price": px,
                    "stop_loss": sl,
                    "tp1": tp1,
                    "tp2": tp2,
                    "confidence": conf,
                    "bias_pct": res["bias_pct"],
                    "squeeze_score": res["squeeze_score"],
                    "zone_top": az["top"],
                    "zone_bottom": az["bottom"],
                    "poc": az["poc"],
                    "reason": f"Bull Trap fakeout sweep above {az['top']} rejected back inside zone",
                }
            elif enable_fakeout and state == "FAKEOUT_BEAR_TRAP":
                tp1 = az["poc"] if az["poc"] > px else (az["top"] if az["top"] > px else round(px + atr, 8))
                tp2 = az["top"] if az["top"] > tp1 else round(tp1 + atr * 0.8, 8)
                sl = res["breakdown_zone"]["bottom"] if res["breakdown_zone"]["bottom"] < px else round(max(0.0, px - atr), 8)
                signal = {
                    "action": "BUY",
                    "signal_type": "FAKEOUT_LONG",
                    "signal_key": signal_key,
                    "timeframe": tf,
                    "entry_price": px,
                    "stop_loss": sl,
                    "tp1": tp1,
                    "tp2": tp2,
                    "confidence": conf,
                    "bias_pct": res["bias_pct"],
                    "squeeze_score": res["squeeze_score"],
                    "zone_top": az["top"],
                    "zone_bottom": az["bottom"],
                    "poc": az["poc"],
                    "reason": f"Bear Trap fakeout sweep below {az['bottom']} reclaimed back inside zone",
                }

            if signal is not None:
                if allowed_set is not None and signal["action"] not in allowed_set:
                    return None
                if auto_commit:
                    self._last_signal_key = signal_key
                    self._last_signal_ts = now
                logger.info(
                    f"[TradingZoneTracker] {signal['signal_type']} ({tf}) "
                    f"@ {px:.6g} | SL={signal['stop_loss']:.6g} TP1={signal['tp1']:.6g} ({conf}%)"
                )
            return signal

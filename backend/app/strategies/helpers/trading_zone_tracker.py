"""
WallHunter Auto Trading Zone & Breakout/Breakdown Live Bot Tracker
==================================================================
Thread-safe 24/7 bot helper backed by `app.services.trading_zone_service.compute_trading_zone`.

Capabilities:
  - Evaluates live OHLCV (+ optional L2 orderbook) on every bot tick / candle update
  - Supports confirm-on-close mode (`confirm_on_close=True`) to avoid premature forming-bar whipsaws
  - Emits actionable trade signals with exact Entry, Invalidation (SL), TP1, TP2 & Confidence Score:
      * BREAKOUT_LONG      (confirmed close above Breakout Trigger Zone)
      * BREAKDOWN_SHORT    (confirmed close below Breakdown Trigger Zone)
      * FAKEOUT_SHORT      (Bull Trap liquidity sweep rejected back into range)
      * FAKEOUT_LONG       (Bear Trap liquidity sweep reclaimed back into range)
  - Prevents duplicate firing on the same candle, same-bar opposite whipsaws, stale-breakout chasing,
    retroactive firing on boot (`_is_first_eval`), and hot-reload in-flight races (`_config_epoch`).
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Dict, Iterable, List, Optional, Tuple

from app.services.trading_zone_service import compute_trading_zone

logger = logging.getLogger(__name__)

_STATE_TO_EVENT_KIND = {
    "BREAKOUT_CONFIRMED": "BREAKOUT",
    "BREAKDOWN_CONFIRMED": "BREAKDOWN",
    "FAKEOUT_BULL_TRAP": "FAKEOUT_BULL_TRAP",
    "FAKEOUT_BEAR_TRAP": "FAKEOUT_BEAR_TRAP",
}


def _extract_bar_ts(res: Dict[str, Any]) -> int:
    raw = res.get("evaluated_bar_time")
    if raw is None:
        az = res.get("active_zone") or {}
        raw = az.get("end_time", 0)
    try:
        return int(raw or 0)
    except (TypeError, ValueError):
        return 0


def _build_signal_key(res: Dict[str, Any]) -> str:
    """Build a stable dedup key anchored to the event bar or evaluated bar timestamp."""
    state = str(res.get("state", "CONSOLIDATING"))
    expected_kind = _STATE_TO_EVENT_KIND.get(state)
    latest_ev = res.get("latest_event") or {}
    if expected_kind and latest_ev.get("kind") == expected_kind and latest_ev.get("time") is not None:
        return f"{state}:{int(latest_ev['time'])}"
    bar_ts = _extract_bar_ts(res)
    return f"{state}:bar:{bar_ts}"


class TradingZoneTracker:
    def __init__(
        self,
        timeframe: str = "15m",
        lookback: int = 80,
        sensitivity: str = "balanced",
        atr_multiplier: float = 0.45,
        min_confidence: int = 62,
        enable_fakeout_reversals: bool = True,
        confirm_on_close: bool = True,
        use_live_force: bool = True,
        enable_early_ignition: bool = False,
        use_sl_clusters: bool = True,
        anti_stop_hunt_sl: bool = True,
        use_footprint_confirm: bool = True,
        enable_spike_veto: bool = True,
        spike_veto_threshold: int = 72,
        cooldown_seconds: int = 120,
    ):
        self.timeframe = timeframe
        self.lookback = max(20, min(500, int(lookback or 80)))
        self.sensitivity = sensitivity if sensitivity in ("tight", "balanced", "wide") else "balanced"
        self.atr_multiplier = max(0.15, min(2.0, float(atr_multiplier or 0.45)))
        self.min_confidence = max(20, min(99, int(min_confidence or 62)))
        self.enable_fakeout_reversals = bool(enable_fakeout_reversals)
        self.confirm_on_close = bool(confirm_on_close)
        self.use_live_force = bool(use_live_force)
        self.enable_early_ignition = bool(enable_early_ignition)
        self.use_sl_clusters = bool(use_sl_clusters)
        self.anti_stop_hunt_sl = bool(anti_stop_hunt_sl)
        self.use_footprint_confirm = bool(use_footprint_confirm)
        self.enable_spike_veto = bool(enable_spike_veto)
        self.spike_veto_threshold = max(45, min(95, int(spike_veto_threshold or 72)))
        self.cooldown_seconds = max(0, int(cooldown_seconds or 0))

        self._lock = threading.RLock()
        self._config_epoch: int = 0
        self.latest_result: Optional[Dict[str, Any]] = None
        self._last_signal_key: str = ""
        self._last_signal_ts: float = 0.0
        self._last_committed_bar_ts: int = 0
        self._last_committed_side: str = ""
        self._is_first_eval: bool = True

    def reset_state(self) -> None:
        with self._lock:
            self._config_epoch += 1
            self.latest_result = None
            self._last_signal_key = ""
            self._last_signal_ts = 0.0
            self._last_committed_bar_ts = 0
            self._last_committed_side = ""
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
        confirm_on_close: Optional[bool] = None,
        use_live_force: Optional[bool] = None,
        enable_early_ignition: Optional[bool] = None,
        use_sl_clusters: Optional[bool] = None,
        anti_stop_hunt_sl: Optional[bool] = None,
        use_footprint_confirm: Optional[bool] = None,
        enable_spike_veto: Optional[bool] = None,
        spike_veto_threshold: Optional[int] = None,
        reset: bool = False,
    ) -> None:
        """Thread-safe hot-reload of tracker parameters with epoch guard against in-flight updates."""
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
            if confirm_on_close is not None:
                self.confirm_on_close = bool(confirm_on_close)
            if use_live_force is not None:
                self.use_live_force = bool(use_live_force)
            if enable_early_ignition is not None:
                self.enable_early_ignition = bool(enable_early_ignition)
            if use_sl_clusters is not None:
                self.use_sl_clusters = bool(use_sl_clusters)
            if anti_stop_hunt_sl is not None:
                self.anti_stop_hunt_sl = bool(anti_stop_hunt_sl)
            if use_footprint_confirm is not None:
                self.use_footprint_confirm = bool(use_footprint_confirm)
            if enable_spike_veto is not None:
                self.enable_spike_veto = bool(enable_spike_veto)
            if spike_veto_threshold is not None:
                self.spike_veto_threshold = max(45, min(95, int(spike_veto_threshold or 72)))
            if reset:
                self._config_epoch += 1
                self.latest_result = None
                self._last_signal_key = ""
                self._last_signal_ts = 0.0
                self._last_committed_bar_ts = 0
                self._last_committed_side = ""
                self._is_first_eval = True

    def commit_signal(
        self,
        signal_key: str,
        now_ts: Optional[float] = None,
        bar_ts: Optional[int] = None,
        action: Optional[str] = None,
    ) -> None:
        """Record a signal as consumed (called ONLY after position actually opens)."""
        if not signal_key:
            return
        with self._lock:
            self._last_signal_key = signal_key
            self._last_signal_ts = float(now_ts if now_ts is not None else time.time())
            resolved_bar_ts = int(bar_ts or 0)
            if resolved_bar_ts <= 0 and self.latest_result is not None:
                resolved_bar_ts = _extract_bar_ts(self.latest_result)
            if resolved_bar_ts > 0:
                self._last_committed_bar_ts = resolved_bar_ts
            if action:
                self._last_committed_side = str(action).upper()

    def is_spike_veto_active(
        self,
        side: Optional[str] = None,
        price: Optional[float] = None,
    ) -> Tuple[bool, str]:
        """
        Check whether the Spike Hazard Shield is currently vetoing new entries.
        Returns `(True, reason)` when Flash-Shock Freeze, Macro Blackout, or Spike
        Hazard >= `spike_veto_threshold` is active (or price sits inside a NO_TRADE danger zone).
        """
        with self._lock:
            if not self.enable_spike_veto or not self.latest_result:
                return False, ""
            sh = self.latest_result.get("spike_hazard")
            if not isinstance(sh, dict) or not sh.get("active"):
                return False, ""
            threshold = self.spike_veto_threshold
            score = int(sh.get("hazard_score", 0) or 0)
            flash = bool(sh.get("flash_shock_active", False))
            macro = bool(sh.get("macro_blackout_active", False))
            headline = str(sh.get("headline") or f"Spike Hazard {score}%")
            reasons = [str(r) for r in (sh.get("reasons") or []) if r]
            detail = f"{headline} ({'; '.join(reasons[:2])})" if reasons else headline

            if flash or macro or score >= threshold:
                return True, detail

            # Also veto if target price is directly inside a high-severity NO_TRADE danger band
            if price is not None and price > 0:
                for dz in (sh.get("danger_zones") or []):
                    if not isinstance(dz, dict):
                        continue
                    if str(dz.get("severity", "")) == "NO_TRADE" or int(dz.get("score", 0) or 0) >= threshold:
                        p_lo = float(dz.get("price_low", 0.0) or 0.0)
                        p_hi = float(dz.get("price_high", 0.0) or 0.0)
                        if p_lo > 0 and p_hi >= p_lo and (p_lo <= price <= p_hi):
                            return True, f"{dz.get('label', 'Danger Zone')}: {dz.get('reason', headline)}"
            return False, ""

    def update(
        self,
        klines: List[Dict[str, Any]],
        orderbook: Optional[Dict[str, Any]] = None,
        live_force: Optional[Dict[str, Any]] = None,
        sl_cluster_map: Optional[Dict[str, Any]] = None,
        fp_verdict: Optional[Dict[str, Any]] = None,
        fp_candles: Optional[List[Dict[str, Any]]] = None,
        macro_events: Optional[List[Dict[str, Any]]] = None,
    ) -> Optional[Dict[str, Any]]:
        """Recompute active Trading Zone, Breakout/Breakdown corridors & state."""
        with self._lock:
            epoch = self._config_epoch
            lb = self.lookback
            sens = self.sensitivity
            atr_mult = self.atr_multiplier
            confirm_close = self.confirm_on_close
            use_lf = self.use_live_force
            use_sl = self.use_sl_clusters
            anti_hunt = self.anti_stop_hunt_sl
            use_fp = self.use_footprint_confirm
            use_spike = self.enable_spike_veto

        res = compute_trading_zone(
            klines=klines,
            lookback=lb,
            sensitivity=sens,
            atr_multiplier=atr_mult,
            include_historical=False,
            orderbook=orderbook,
            confirm_on_close=confirm_close,
            live_force=live_force if use_lf else None,
            sl_cluster_map=sl_cluster_map if use_sl else None,
            fp_verdict=fp_verdict if use_fp else None,
            enable_spike_hazard=use_spike,
            macro_events=macro_events,
        )
        if res is not None and use_fp and fp_verdict is None and fp_candles:
            try:
                from app.services.footprint_breakout_service import (
                    evaluate_footprint_breakout,
                    apply_footprint_verdict_to_trading_zone,
                )
                computed_fp = evaluate_footprint_breakout(
                    footprint_candles=fp_candles,
                    zone_state=str(res.get("state") or "CONSOLIDATING"),
                    active_zone=res.get("active_zone"),
                    evaluated_bar_time=res.get("evaluated_bar_time"),
                )
                if computed_fp and computed_fp.get("is_real_cluster"):
                    res = apply_footprint_verdict_to_trading_zone(res, computed_fp)
            except Exception as fp_err:
                logger.debug(f"[TradingZoneTracker] Footprint X-Ray eval skipped: {fp_err}")
        if res is not None and not use_sl and anti_hunt and isinstance(sl_cluster_map, dict):
            res["sl_clusters"] = sl_cluster_map
        with self._lock:
            # Discard stale in-flight compute if config/timeframe was hot-reloaded mid-flight
            if epoch != self._config_epoch:
                return None
            self.latest_result = res
            if self._is_first_eval and res is not None:
                # Arm baseline on first boot so existing historical breakout doesn't fire retroactively
                self._last_signal_key = _build_signal_key(res)
                self._last_committed_bar_ts = _extract_bar_ts(res)
                self._is_first_eval = False
        return res

    def evaluate_signal(
        self,
        klines: Optional[List[Dict[str, Any]]] = None,
        orderbook: Optional[Dict[str, Any]] = None,
        live_force: Optional[Dict[str, Any]] = None,
        sl_cluster_map: Optional[Dict[str, Any]] = None,
        fp_verdict: Optional[Dict[str, Any]] = None,
        now_ts: Optional[float] = None,
        allowed_sides: Optional[Iterable[str]] = None,
        auto_commit: bool = True,
    ) -> Optional[Dict[str, Any]]:
        """
        Evaluate whether a fresh, tradeable Breakout / Breakdown / Fakeout Reversal signal
        has triggered. Returns None when consolidating, below min_confidence, disallowed side,
        stale event, same-bar duplicate, blocked by Live Flow Force or Footprint X-Ray Trap Veto,
        or on cooldown. Set `auto_commit=False` and call `commit_signal(...)` only after a position
        is confirmed open.
        """
        if klines is not None:
            res = self.update(
                klines,
                orderbook=orderbook,
                live_force=live_force,
                sl_cluster_map=sl_cluster_map,
                fp_verdict=fp_verdict,
            )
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
            use_live_force = self.use_live_force
            enable_early_ignition = self.enable_early_ignition
            cooldown_secs = self.cooldown_seconds
            tf = self.timeframe

            now = float(now_ts if now_ts is not None else time.time())
            cur_bar_ts = _extract_bar_ts(res)
            signal_key = _build_signal_key(res)

            if signal_key == self._last_signal_key:
                return None
            # Prevent same-bar duplicate or opposite-direction whipsaw on the same candle
            if cur_bar_ts > 0 and cur_bar_ts == self._last_committed_bar_ts:
                return None
            if cooldown_secs > 0 and (now - self._last_signal_ts) < cooldown_secs:
                return None

            az = res["active_zone"]
            brk_t = res["breakout_targets"]
            bkd_t = res["breakdown_targets"]
            px = float(res["current_price"])
            price_eps = max(1e-12, abs(px) * 1e-6)
            atr = max(float(res.get("atr", 0.0) or 0.0), px * 0.002, price_eps)

            allowed_set = {str(s).upper() for s in allowed_sides} if allowed_sides is not None else None
            lf = res.get("live_orderflow_force") if isinstance(res.get("live_orderflow_force"), dict) else None
            psych = (
                lf.get("psychology")
                if (lf and lf.get("source_status") != "OFFLINE" and isinstance(lf.get("psychology"), dict))
                else None
            )

            # Recency guard for confirmed states: prevent chasing stale breakouts bars later
            expected_kind = _STATE_TO_EVENT_KIND.get(state)
            latest_ev = res.get("latest_event") or {}
            calc_bar = int(res.get("calculated_at_bar", 0) or 0)
            is_stale_confirmed = False
            if expected_kind and latest_ev.get("kind") == expected_kind:
                ev_bar = int(latest_ev.get("bar_index", -999))
                if (calc_bar - ev_bar) > 1:
                    is_stale_confirmed = True

            signal: Optional[Dict[str, Any]] = None
            if not is_stale_confirmed and conf >= min_conf:
                if state == "BREAKOUT_CONFIRMED":
                    tp1 = brk_t["tp1"] if brk_t["tp1"] > px else (brk_t["tp2"] if brk_t["tp2"] > px else px + atr)
                    tp2 = brk_t["tp2"] if brk_t["tp2"] > tp1 else tp1 + atr * 0.8
                    sl = brk_t["invalidation"] if brk_t["invalidation"] < px else max(0.0, px - atr)
                    signal = {
                        "action": "BUY",
                        "signal_type": "BREAKOUT_LONG",
                        "signal_key": signal_key,
                        "bar_time": cur_bar_ts,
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
                    tp1 = bkd_t["tp1"] if bkd_t["tp1"] < px else (bkd_t["tp2"] if bkd_t["tp2"] < px else max(0.0, px - atr))
                    tp2 = bkd_t["tp2"] if bkd_t["tp2"] < tp1 else max(0.0, tp1 - atr * 0.8)
                    sl = bkd_t["invalidation"] if bkd_t["invalidation"] > px else px + atr
                    signal = {
                        "action": "SELL",
                        "signal_type": "BREAKDOWN_SHORT",
                        "signal_key": signal_key,
                        "bar_time": cur_bar_ts,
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
                    tp1 = az["poc"] if az["poc"] < px else (az["bottom"] if az["bottom"] < px else max(0.0, px - atr))
                    tp2 = az["bottom"] if az["bottom"] < tp1 else max(0.0, tp1 - atr * 0.8)
                    sl = res["breakout_zone"]["top"] if res["breakout_zone"]["top"] > px else px + atr
                    signal = {
                        "action": "SELL",
                        "signal_type": "FAKEOUT_SHORT",
                        "signal_key": signal_key,
                        "bar_time": cur_bar_ts,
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
                    tp1 = az["poc"] if az["poc"] > px else (az["top"] if az["top"] > px else px + atr)
                    tp2 = az["top"] if az["top"] > tp1 else tp1 + atr * 0.8
                    sl = res["breakdown_zone"]["bottom"] if res["breakdown_zone"]["bottom"] < px else max(0.0, px - atr)
                    signal = {
                        "action": "BUY",
                        "signal_type": "FAKEOUT_LONG",
                        "signal_key": signal_key,
                        "bar_time": cur_bar_ts,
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

            # Pro Early Ignition Mode (opt-in only when enable_early_ignition AND use_live_force are enabled)
            if (
                signal is None
                and enable_early_ignition
                and use_live_force
                and psych is not None
                and bool(psych.get("early_ignition_ready", False))
                and state in ("CONSOLIDATING", "COILING", "SQUEEZE_COIL", "TESTING_UPPER", "TESTING_LOWER")
            ):
                p_state = str(psych.get("psychology_state", "BALANCED"))
                up_prob = int(psych.get("breakout_up_prob", 50) or 50)
                dn_prob = int(psych.get("breakdown_down_prob", 50) or 50)
                eq = float(az.get("equilibrium", (az["top"] + az["bottom"]) / 2.0))

                if (
                    up_prob >= 74
                    and p_state in ("IGNITION_BULL", "TRAPPED_SELLERS")
                    and px >= eq
                    and (allowed_set is None or "BUY" in allowed_set)
                ):
                    eff_conf = max(conf, up_prob)
                    early_key = f"EARLY_IGNITION_LONG:bar:{cur_bar_ts}"
                    if eff_conf >= min_conf and early_key != self._last_signal_key:
                        tp1 = brk_t["tp1"] if brk_t["tp1"] > px else (brk_t["tp2"] if brk_t["tp2"] > px else px + atr)
                        tp2 = brk_t["tp2"] if brk_t["tp2"] > tp1 else tp1 + atr * 0.8
                        sl = brk_t["invalidation"] if brk_t["invalidation"] < px else max(0.0, px - atr)
                        signal = {
                            "action": "BUY",
                            "signal_type": "EARLY_IGNITION_LONG",
                            "signal_key": early_key,
                            "bar_time": cur_bar_ts,
                            "timeframe": tf,
                            "entry_price": px,
                            "stop_loss": sl,
                            "tp1": tp1,
                            "tp2": tp2,
                            "confidence": eff_conf,
                            "bias_pct": res["bias_pct"],
                            "squeeze_score": res["squeeze_score"],
                            "zone_top": az["top"],
                            "zone_bottom": az["bottom"],
                            "poc": az["poc"],
                            "reason": f"Pro Early Ignition Long ({p_state}, Pre-BRK {up_prob}%)",
                        }
                elif (
                    dn_prob >= 74
                    and p_state in ("IGNITION_BEAR", "TRAPPED_BUYERS")
                    and px <= eq
                    and (allowed_set is None or "SELL" in allowed_set)
                ):
                    eff_conf = max(conf, dn_prob)
                    early_key = f"EARLY_IGNITION_SHORT:bar:{cur_bar_ts}"
                    if eff_conf >= min_conf and early_key != self._last_signal_key:
                        tp1 = bkd_t["tp1"] if bkd_t["tp1"] < px else (bkd_t["tp2"] if bkd_t["tp2"] < px else max(0.0, px - atr))
                        tp2 = bkd_t["tp2"] if bkd_t["tp2"] < tp1 else max(0.0, tp1 - atr * 0.8)
                        sl = bkd_t["invalidation"] if bkd_t["invalidation"] > px else px + atr
                        signal = {
                            "action": "SELL",
                            "signal_type": "EARLY_IGNITION_SHORT",
                            "signal_key": early_key,
                            "bar_time": cur_bar_ts,
                            "timeframe": tf,
                            "entry_price": px,
                            "stop_loss": sl,
                            "tp1": tp1,
                            "tp2": tp2,
                            "confidence": eff_conf,
                            "bias_pct": res["bias_pct"],
                            "squeeze_score": res["squeeze_score"],
                            "zone_top": az["top"],
                            "zone_bottom": az["bottom"],
                            "poc": az["poc"],
                            "reason": f"Pro Early Ignition Short ({p_state}, Pre-BKD {dn_prob}%)",
                        }

            if signal is not None:
                if allowed_set is not None and signal["action"] not in allowed_set:
                    return None

                # Spike Hazard & News-Shock Shield Veto
                if self.enable_spike_veto:
                    vetoed, veto_reason = self.is_spike_veto_active(side=signal["action"], price=px)
                    if vetoed:
                        logger.info(f"[TradingZoneTracker] VETOED {signal['signal_type']} by Spike Hazard Shield: {veto_reason}")
                        return None

                # Attach Live Flow Force + v2 Psychology telemetry & enforce trap/opposition guard
                if lf and lf.get("source_status") != "OFFLINE":
                    lf_regime = str(lf.get("regime", "NEUTRAL"))
                    lf_net = float(lf.get("net_score", 0.0) or 0.0)
                    lf_agg = float(lf.get("aggressive_score", 0.0) or 0.0)
                    lf_lmt = float(lf.get("limit_score", 0.0) or 0.0)
                    signal["live_force_regime"] = lf_regime
                    signal["live_force_net"] = lf_net
                    signal["live_force_agg"] = lf_agg
                    signal["live_force_lmt"] = lf_lmt

                    if psych is not None:
                        signal["psychology_state"] = psych.get("psychology_state", "BALANCED")
                        signal["breakout_up_prob"] = int(psych.get("breakout_up_prob", 50) or 50)
                        signal["breakdown_down_prob"] = int(psych.get("breakdown_down_prob", 50) or 50)
                        signal["wall_action"] = psych.get("wall_action", "BALANCED")
                        signal["psychology_reasons"] = list(psych.get("reasons") or [])

                    if use_live_force:
                        sig_type = signal["signal_type"]
                        blocked_reason = None
                        if sig_type == "BREAKOUT_LONG" and lf_regime in ("ABSORPTION_BEAR", "STRONG_SELLERS"):
                            blocked_reason = f"Blocked BUY breakout by Live Flow Force: {lf_regime} (net={lf_net:+.1f}%, agg={lf_agg:+.1f}%, lmt={lf_lmt:+.1f}%)"
                        elif sig_type == "BREAKDOWN_SHORT" and lf_regime in ("ABSORPTION_BULL", "STRONG_BUYERS"):
                            blocked_reason = f"Blocked SELL breakdown by Live Flow Force: {lf_regime} (net={lf_net:+.1f}%, agg={lf_agg:+.1f}%, lmt={lf_lmt:+.1f}%)"
                        elif sig_type == "FAKEOUT_SHORT" and lf_regime == "STRONG_BUYERS":
                            blocked_reason = f"Blocked FAKEOUT_SHORT by Live Flow Force: {lf_regime} (net={lf_net:+.1f}%)"
                        elif sig_type == "FAKEOUT_LONG" and lf_regime == "STRONG_SELLERS":
                            blocked_reason = f"Blocked FAKEOUT_LONG by Live Flow Force: {lf_regime} (net={lf_net:+.1f}%)"
                        if blocked_reason:
                            logger.info(f"[TradingZoneTracker] {blocked_reason}")
                            return None

                # Footprint X-Ray Breakout Confirmation & Trap Veto
                fp_v = (
                    fp_verdict
                    if (isinstance(fp_verdict, dict) and fp_verdict.get("is_real_cluster"))
                    else (
                        res.get("footprint_confirm")
                        if isinstance(res.get("footprint_confirm"), dict)
                        and res.get("footprint_confirm", {}).get("is_real_cluster")
                        else None
                    )
                )
                if self.use_footprint_confirm and fp_v is not None:
                    sig_type = signal["signal_type"]
                    fp_reasons_list = list(fp_v.get("reasons") or [])
                    fp_reasons_str = ", ".join(fp_reasons_list) or str(fp_v.get("verdict", "FP_TRAP"))
                    if sig_type in ("BREAKOUT_LONG", "EARLY_IGNITION_LONG") and fp_v.get("veto_breakout") is True:
                        logger.info(
                            f"[TradingZoneTracker] Blocked BUY breakout by Footprint X-Ray Trap Veto: "
                            f"{fp_v.get('verdict')} ({fp_reasons_str}, ΔFinish={fp_v.get('delta_finish_pct', 0)}%)"
                        )
                        return None
                    if sig_type in ("BREAKDOWN_SHORT", "EARLY_IGNITION_SHORT") and fp_v.get("veto_breakdown") is True:
                        logger.info(
                            f"[TradingZoneTracker] Blocked SELL breakdown by Footprint X-Ray Trap Veto: "
                            f"{fp_v.get('verdict')} ({fp_reasons_str}, ΔFinish={fp_v.get('delta_finish_pct', 0)}%)"
                        )
                        return None
                    signal["fp_verdict"] = str(fp_v.get("verdict", "FP_NEUTRAL"))
                    signal["fp_delta_finish_pct"] = int(fp_v.get("delta_finish_pct", 0) or 0)
                    signal["fp_stacked_buy"] = int(fp_v.get("stacked_buy_count", 0) or 0)
                    signal["fp_stacked_sell"] = int(fp_v.get("stacked_sell_count", 0) or 0)
                    signal["fp_poc_position"] = str(fp_v.get("poc_position", "mid"))
                    signal["fp_retest_anchor"] = fp_v.get("retest_anchor_price")
                    signal["fp_reasons"] = fp_reasons_list

                # Smart Anti-Stop-Hunt SL Buffer & Est. SL Cluster telemetry
                sl_map = res.get("sl_clusters") if isinstance(res.get("sl_clusters"), dict) else None
                raw_sl_val = float(signal["stop_loss"])
                signal["raw_stop_loss"] = raw_sl_val
                signal["sl_buffered"] = False
                signal["sl_buffer_reason"] = ""
                if sl_map is not None:
                    signal["sl_magnet_direction"] = str(sl_map.get("magnet_direction", "BALANCED"))
                    signal["sl_imbalance_ratio"] = float(sl_map.get("imbalance_ratio", 1.0) or 1.0)
                    if self.anti_stop_hunt_sl:
                        from app.services.stop_loss_cluster_service import compute_anti_stop_hunt_sl
                        safe_sl, was_buffered, buf_reason = compute_anti_stop_hunt_sl(
                            side=signal["action"],
                            entry_price=px,
                            raw_sl=raw_sl_val,
                            atr=atr,
                            sl_cluster_map=sl_map,
                        )
                        if was_buffered:
                            signal["stop_loss"] = safe_sl
                            signal["sl_buffered"] = True
                            signal["sl_buffer_reason"] = buf_reason

                if auto_commit:
                    self._last_signal_key = signal["signal_key"]
                    self._last_signal_ts = now
                    if cur_bar_ts > 0:
                        self._last_committed_bar_ts = cur_bar_ts
                    self._last_committed_side = signal["action"]
                lf_tag = (
                    f" | Flow={signal['live_force_regime']}({signal['live_force_net']:+.0f}%)"
                    if "live_force_regime" in signal
                    else ""
                )
                psych_tag = (
                    f" | Psych={signal['psychology_state']} PreBRK={signal['breakout_up_prob']}%/{signal['breakdown_down_prob']}%"
                    if "psychology_state" in signal
                    else ""
                )
                sl_tag = (
                    f" | AntiHuntSL={raw_sl_val:.6g}->{signal['stop_loss']:.6g} ({signal['sl_buffer_reason']})"
                    if signal["sl_buffered"]
                    else ""
                )
                fp_tag = (
                    f" | FP={signal['fp_verdict']}(Δ{signal['fp_delta_finish_pct']}%)"
                    if "fp_verdict" in signal
                    else ""
                )
                logger.info(
                    f"[TradingZoneTracker] {signal['signal_type']} ({tf}) "
                    f"@ {px:.6g} | SL={signal['stop_loss']:.6g} TP1={signal['tp1']:.6g} ({signal['confidence']}%){lf_tag}{psych_tag}{fp_tag}{sl_tag}"
                )
            return signal

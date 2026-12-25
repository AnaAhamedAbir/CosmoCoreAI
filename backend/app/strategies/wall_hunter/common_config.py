import asyncio
from typing import List, Dict, Any

from app.strategies.helpers.trend_finder import AdaptiveTrendFinder
from app.strategies.helpers.ut_bot_tracker import UTBotTracker
from app.strategies.helpers.supertrend_tracker import SupertrendTracker
from app.strategies.helpers.supertrend_standalone_listener import SupertrendStandaloneListener
from app.strategies.helpers.dual_engine_analyzer import DualEngineTracker
from app.strategies.helpers.dual_engine_standalone_listener import DualEngineStandaloneListener
from app.strategies.helpers.btc_correlation_tracker import BtcCorrelationTracker
from app.strategies.helpers.wick_sr_tracker import WickSRTracker
from app.strategies.helpers.trading_zone_tracker import TradingZoneTracker
from app.strategies.helpers.vwap_sd_tracker import VWAPSDTracker
from app.strategies.helpers.vwap_sd_standalone_listener import VWAPSDStandaloneListener
from app.strategies.helpers.ml_l2_predictor import MLL2Predictor


def _spawn_if_running(bot, coro):
    """Safely schedules a background task ONLY when the bot is running inside an active event loop."""
    if not getattr(bot, "running", False):
        coro.close()
        return None
    try:
        return asyncio.create_task(coro)
    except RuntimeError:
        coro.close()
        return None

def apply_common_config_updates(self, new_config: dict, updates: List[str]):
    # --- NEW: God Mode ML Trigger Live Update ---
    if "enable_god_mode_entry_trigger" in new_config and new_config["enable_god_mode_entry_trigger"] != self.enable_god_mode_entry_trigger:
        self.enable_god_mode_entry_trigger = new_config["enable_god_mode_entry_trigger"]
        updates.append(f"God Mode Trigger: {'ON' if self.enable_god_mode_entry_trigger else 'OFF'}")
    if "god_mode_long_threshold" in new_config and new_config["god_mode_long_threshold"] != self.god_mode_long_threshold:
        self.god_mode_long_threshold = new_config["god_mode_long_threshold"]
        updates.append(f"God Mode Long Thresh: {self.god_mode_long_threshold}")
    if "god_mode_short_threshold" in new_config and new_config["god_mode_short_threshold"] != self.god_mode_short_threshold:
        self.god_mode_short_threshold = new_config["god_mode_short_threshold"]
        updates.append(f"God Mode Short Thresh: {self.god_mode_short_threshold}")
        
    # --- Trading Session Live Update ---
    if "trading_sessions" in new_config and new_config["trading_sessions"] != self.trading_sessions:
        old_sessions = self.trading_sessions
        self.trading_sessions = new_config["trading_sessions"]
        self.logger.info(f"🕒 [Session] Trading sessions updated: {old_sessions} → {self.trading_sessions}")
        # Stop old monitor and restart with new sessions
        if getattr(self, 'session_tracker', None):
            _spawn_if_running(self, self.session_tracker.stop_monitor())
        from app.strategies.helpers.trading_session_filter import TradingSessionTracker as _TST
        self.session_tracker = _TST(
            bot_instance=self,
            session_names=self.trading_sessions,
            on_session_end=self._on_trading_session_end
        )
        _spawn_if_running(self, self.session_tracker.start_monitor())
    
    if "vol_threshold" in new_config and new_config["vol_threshold"] != self.vol_threshold:
        updates.append(f"Volume Threshold: {self.vol_threshold} -> {new_config['vol_threshold']}")
        self.vol_threshold = new_config.get("vol_threshold")
        
    if "target_spread" in new_config and new_config["target_spread"] != self.target_spread:
        updates.append(f"Target Spread: {self.target_spread} -> {new_config['target_spread']}")
        self.target_spread = new_config.get("target_spread")
        
    if "trailing_stop" in new_config and new_config["trailing_stop"] != self.tsl_pct:
        updates.append(f"Trailing SL: {self.tsl_pct}% -> {new_config['trailing_stop']}%")
        self.tsl_pct = new_config.get("trailing_stop")
        
    if "tsl_activation_pct" in new_config and new_config["tsl_activation_pct"] != getattr(self, "tsl_activation_pct", 0.0):
        updates.append(f"TSL Activation: {getattr(self, 'tsl_activation_pct', 0.0)}% -> {new_config['tsl_activation_pct']}%")
        self.tsl_activation_pct = new_config.get("tsl_activation_pct")
        
    if "entry_order_timeout" in new_config and new_config["entry_order_timeout"] != getattr(self, "entry_order_timeout", 30.0):
        updates.append(f"Entry Order Timeout: {getattr(self, 'entry_order_timeout', 30.0)}s -> {new_config['entry_order_timeout']}s")
        self.entry_order_timeout = new_config.get("entry_order_timeout")
        
    if "smart_chase_deviation_pct" in new_config and new_config["smart_chase_deviation_pct"] != getattr(self, "smart_chase_deviation_pct", 1.0):
        if new_config.get("sl_order_type") == "smart_chase":
            updates.append(f"Smart Chase Dev: {getattr(self, 'smart_chase_deviation_pct', 1.0)}% -> {new_config['smart_chase_deviation_pct']}%")
        self.smart_chase_deviation_pct = new_config.get("smart_chase_deviation_pct")
        
    if "smart_chase_delay_ms" in new_config and new_config["smart_chase_delay_ms"] != getattr(self, "smart_chase_delay_ms", 1500):
        self.smart_chase_delay_ms = new_config.get("smart_chase_delay_ms")
        
    if "smart_chase_max_attempts" in new_config and new_config["smart_chase_max_attempts"] != getattr(self, "smart_chase_max_attempts", 15):
        self.smart_chase_max_attempts = new_config.get("smart_chase_max_attempts")
        
    if "risk_pct" in new_config and new_config["risk_pct"] != self.initial_risk_pct:
        updates.append(f"Risk Pct: {self.initial_risk_pct}% -> {new_config['risk_pct']}%")
        self.initial_risk_pct = new_config.get("risk_pct")
        
    if "amount_per_trade" in new_config:
        old_amount = getattr(self, "amount_per_trade", None)
        if old_amount is None and self.engine and hasattr(self.engine, 'config'):
            old_amount = self.engine.config.get("amount_per_trade")
        if new_config["amount_per_trade"] != old_amount:
            updates.append(f"Trade Amount: {old_amount} -> {new_config['amount_per_trade']}")
        if hasattr(self, "amount_per_trade"):
            self.amount_per_trade = new_config["amount_per_trade"]
        if self.engine and hasattr(self.engine, 'config'):
            self.engine.config["amount_per_trade"] = new_config["amount_per_trade"]

    if "position_direction" in new_config and hasattr(self, "direction"):
        new_dir = str(new_config["position_direction"]).lower()
        if new_dir != self.direction:
            updates.append(f"Direction: {self.direction} -> {new_dir}")
            self.direction = new_dir

    if "min_wall_lifetime" in new_config and new_config["min_wall_lifetime"] != self.min_wall_lifetime:
        updates.append(f"Spoof Detect (s): {self.min_wall_lifetime} -> {new_config['min_wall_lifetime']}")
        self.min_wall_lifetime = new_config.get("min_wall_lifetime")

    if "partial_tp_pct" in new_config and new_config["partial_tp_pct"] != self.partial_tp_pct:
        updates.append(f"Partial TP: {self.partial_tp_pct}% -> {new_config['partial_tp_pct']}%")
        self.partial_tp_pct = new_config.get("partial_tp_pct")

    if "partial_tp_trigger_pct" in new_config and new_config["partial_tp_trigger_pct"] != getattr(self, "partial_tp_trigger_pct", 0.0):
        updates.append(f"Partial TP Trigger: {getattr(self, 'partial_tp_trigger_pct', 0.0)}% -> {new_config['partial_tp_trigger_pct']}%")
        self.partial_tp_trigger_pct = new_config.get("partial_tp_trigger_pct")
        
    if "sl_breakeven_trigger_pct" in new_config and new_config["sl_breakeven_trigger_pct"] != getattr(self, "sl_breakeven_trigger_pct", 0.0):
        old_trigger = getattr(self, "sl_breakeven_trigger_pct", 0.0)
        updates.append(f"Breakeven Trigger: {old_trigger}% -> {new_config['sl_breakeven_trigger_pct']}%")
        self.sl_breakeven_trigger_pct = new_config.get("sl_breakeven_trigger_pct")
        
    if "sl_breakeven_target_pct" in new_config and new_config["sl_breakeven_target_pct"] != getattr(self, "sl_breakeven_target_pct", 0.0):
        old_target = getattr(self, "sl_breakeven_target_pct", 0.0)
        updates.append(f"Breakeven Target: {old_target}% -> {new_config['sl_breakeven_target_pct']}%")
        self.sl_breakeven_target_pct = new_config.get("sl_breakeven_target_pct")
        
    if "ut_bot_candle_close" in new_config and new_config["ut_bot_candle_close"] != getattr(self, "ut_bot_candle_close", False):
        self.ut_bot_candle_close = new_config.get("ut_bot_candle_close")
        updates.append(f"UT Candle Close: {self.ut_bot_candle_close}")
        
    if "ut_bot_validation_secs" in new_config and new_config["ut_bot_validation_secs"] != getattr(self, "ut_bot_validation_secs", 0):
        self.ut_bot_validation_secs = new_config.get("ut_bot_validation_secs")
        updates.append(f"UT Validation Secs: {self.ut_bot_validation_secs}")
        
    if "ut_bot_retest_snipe" in new_config and new_config["ut_bot_retest_snipe"] != getattr(self, "ut_bot_retest_snipe", False):
        self.ut_bot_retest_snipe = new_config.get("ut_bot_retest_snipe")
        updates.append(f"UT Retest Snipe: {self.ut_bot_retest_snipe}")
        
    if "vpvr_enabled" in new_config and new_config["vpvr_enabled"] != self.vpvr_enabled:
        status = "Enabled" if new_config["vpvr_enabled"] else "Disabled"
        updates.append(f"VPVR Confirmation: {status}")
        self.vpvr_enabled = new_config.get("vpvr_enabled")
        # Manage task lifecycle on toggle
        if self.vpvr_enabled:
            if getattr(self, '_vpvr_task', None) and not self._vpvr_task.done():
                self._vpvr_task.cancel()
            self._vpvr_task = _spawn_if_running(self, self._vpvr_updater_loop())
            self.logger.info(f"📊 [VPVR] Live-enabled: VPVR updater task started.")
        else:
            if getattr(self, '_vpvr_task', None) and not self._vpvr_task.done():
                self._vpvr_task.cancel()
            self.top_hvns = []
            self.logger.info(f"📊 [VPVR] Live-disabled: VPVR task stopped, HVNs cleared.")

    if "vpvr_tolerance" in new_config and new_config["vpvr_tolerance"] != self.vpvr_tolerance:
        updates.append(f"VPVR Tolerance: {self.vpvr_tolerance}% -> {new_config['vpvr_tolerance']}%")
        self.vpvr_tolerance = new_config.get("vpvr_tolerance")

    if "atr_sl_enabled" in new_config and new_config["atr_sl_enabled"] != self.atr_sl_enabled:
        status = "Enabled" if new_config["atr_sl_enabled"] else "Disabled"
        updates.append(f"ATR Dynamic SL: {status}")
        self.atr_sl_enabled = new_config.get("atr_sl_enabled")
        # Manage task lifecycle on toggle
        any_atr_needed = self.atr_sl_enabled or getattr(self, 'enable_dynamic_atr_scalp', False)
        if any_atr_needed:
            if getattr(self, '_atr_task', None) and not self._atr_task.done():
                self._atr_task.cancel()
            self._atr_task = _spawn_if_running(self, self._atr_updater_loop())
            self.logger.info(f"📈 [ATR] Live-enabled: ATR updater task started.")
        else:
            if getattr(self, '_atr_task', None) and not self._atr_task.done():
                self._atr_task.cancel()
            self.current_atr = 0.0
            self.logger.info(f"📈 [ATR] Live-disabled: ATR task stopped, current_atr reset.")

    if "atr_period" in new_config and new_config["atr_period"] != self.atr_period:
        updates.append(f"ATR Period: {self.atr_period} -> {new_config['atr_period']}")
        self.atr_period = new_config.get("atr_period")
        
    if "atr_multiplier" in new_config and new_config["atr_multiplier"] != self.atr_multiplier:
        updates.append(f"ATR Multiplier: {self.atr_multiplier} -> {new_config['atr_multiplier']}")
        self.atr_multiplier = new_config.get("atr_multiplier")
        
    if "enable_wall_trigger" in new_config and new_config["enable_wall_trigger"] != self.enable_wall_trigger:
        status = "ON" if new_config["enable_wall_trigger"] else "OFF"
        updates.append(f"Wall Trigger: {status}")
        self.enable_wall_trigger = new_config.get("enable_wall_trigger")
        
    if "max_wall_distance_pct" in new_config and new_config["max_wall_distance_pct"] != self.max_wall_distance_pct:
        updates.append(f"Max Wall Distance %: {self.max_wall_distance_pct} -> {new_config['max_wall_distance_pct']}")
        self.max_wall_distance_pct = new_config.get("max_wall_distance_pct")
        
    if "enable_liq_trigger" in new_config and new_config["enable_liq_trigger"] != self.enable_liq_trigger:
        status = "ON" if new_config["enable_liq_trigger"] else "OFF"
        updates.append(f"Liquidation Trigger: {status}")
        self.enable_liq_trigger = new_config.get("enable_liq_trigger")
        if self.enable_liq_trigger:
            if not getattr(self, '_liq_task', None) or self._liq_task.done():
                self._liq_task = _spawn_if_running(self, self._liquidation_listener())
        else:
            if getattr(self, '_liq_task', None) and not self._liq_task.done():
                self._liq_task.cancel()
            self._liq_task = None
        
    if "liq_threshold" in new_config and new_config["liq_threshold"] != self.liq_threshold:
        updates.append(f"{self.symbol} Liq Threshold: {self.liq_threshold} -> {new_config['liq_threshold']}")
        self.liq_threshold = new_config.get("liq_threshold")
        
    if "liq_target_side" in new_config and new_config["liq_target_side"] != getattr(self, 'liq_target_side', 'auto'):
        updates.append(f"Liq Target Side: {getattr(self, 'liq_target_side', 'auto')} -> {new_config['liq_target_side']}")
        self.liq_target_side = new_config.get("liq_target_side").lower()
        
    if "enable_oib_filter" in new_config and new_config["enable_oib_filter"] != getattr(self, "enable_oib_filter", False):
        status = "ON" if new_config["enable_oib_filter"] else "OFF"
        updates.append(f"OIB Filter: {status}")
        self.enable_oib_filter = new_config.get("enable_oib_filter")
        
    if "min_oib_threshold" in new_config and new_config["min_oib_threshold"] != getattr(self, "min_oib_threshold", 0.4):
        if new_config.get("enable_oib_filter", getattr(self, "enable_oib_filter", False)):
            updates.append(f"Min OIB Threshold: {getattr(self, 'min_oib_threshold', 0.4)} -> {new_config['min_oib_threshold']}")
        self.min_oib_threshold = new_config.get("min_oib_threshold")
        
    if "enable_dynamic_atr_scalp" in new_config and new_config["enable_dynamic_atr_scalp"] != getattr(self, "enable_dynamic_atr_scalp", False):
        status = "ON" if new_config["enable_dynamic_atr_scalp"] else "OFF"
        updates.append(f"Dynamic ATR Scalp: {status}")
        self.enable_dynamic_atr_scalp = new_config.get("enable_dynamic_atr_scalp")
        any_atr_needed = getattr(self, 'atr_sl_enabled', False) or self.enable_dynamic_atr_scalp
        if any_atr_needed:
            if not getattr(self, '_atr_task', None) or self._atr_task.done():
                self._atr_task = _spawn_if_running(self, self._atr_updater_loop())
        else:
            if getattr(self, '_atr_task', None) and not self._atr_task.done():
                self._atr_task.cancel()
            self._atr_task = None
            self.current_atr = 0.0
        
    if "micro_scalp_atr_multiplier" in new_config and new_config["micro_scalp_atr_multiplier"] != getattr(self, "micro_scalp_atr_multiplier", 0.5):
        if new_config.get("enable_dynamic_atr_scalp", getattr(self, "enable_dynamic_atr_scalp", False)):
            updates.append(f"Scalp ATR Multiplier: {getattr(self, 'micro_scalp_atr_multiplier', 0.5)} -> {new_config['micro_scalp_atr_multiplier']}")
        self.micro_scalp_atr_multiplier = new_config.get("micro_scalp_atr_multiplier")

    if "enable_liq_cascade" in new_config and new_config["enable_liq_cascade"] != getattr(self, "enable_liq_cascade", False):
        status = "ON" if new_config["enable_liq_cascade"] else "OFF"
        updates.append(f"Liq Cascade: {status}")
        self.enable_liq_cascade = new_config.get("enable_liq_cascade")
        
    if "liq_cascade_window" in new_config and new_config["liq_cascade_window"] != getattr(self, "liq_cascade_window", 5):
        if new_config.get("enable_liq_cascade", getattr(self, "enable_liq_cascade", False)):
            updates.append(f"Liq Cascade Window: {getattr(self, 'liq_cascade_window', 5)}s -> {new_config['liq_cascade_window']}s")
        self.liq_cascade_window = new_config.get("liq_cascade_window")
        
    if "enable_dynamic_liq" in new_config and new_config["enable_dynamic_liq"] != getattr(self, "enable_dynamic_liq", False):
        status = "ON" if new_config["enable_dynamic_liq"] else "OFF"
        updates.append(f"Dynamic Liq: {status}")
        self.enable_dynamic_liq = new_config.get("enable_dynamic_liq")
        
    if "dynamic_liq_multiplier" in new_config and new_config["dynamic_liq_multiplier"] != getattr(self, "dynamic_liq_multiplier", 1.0):
        if new_config.get("enable_dynamic_liq", getattr(self, "enable_dynamic_liq", False)):
            updates.append(f"Dynamic Liq Multiplier: {getattr(self, 'dynamic_liq_multiplier', 1.0)}x -> {new_config['dynamic_liq_multiplier']}x")
        self.dynamic_liq_multiplier = new_config.get("dynamic_liq_multiplier")
        
    if "enable_ob_imbalance" in new_config and new_config["enable_ob_imbalance"] != getattr(self, "enable_ob_imbalance", False):
        status = "ON" if new_config["enable_ob_imbalance"] else "OFF"
        updates.append(f"OB Imbalance Filter: {status}")
        self.enable_ob_imbalance = new_config.get("enable_ob_imbalance")
        
    if "ob_imbalance_ratio" in new_config and new_config["ob_imbalance_ratio"] != getattr(self, "ob_imbalance_ratio", 1.5):
        if new_config.get("enable_ob_imbalance", getattr(self, "enable_ob_imbalance", False)):
            updates.append(f"OB Imbalance Ratio: {getattr(self, 'ob_imbalance_ratio', 1.5)} -> {new_config['ob_imbalance_ratio']}")
        self.ob_imbalance_ratio = new_config.get("ob_imbalance_ratio")

    if "enable_proxy_wall" in new_config and new_config["enable_proxy_wall"] != getattr(self, "enable_proxy_wall", False):
        status = "ON" if new_config["enable_proxy_wall"] else "OFF"
        updates.append(f"Proxy Orderbook: {status}")
        self.enable_proxy_wall = new_config.get("enable_proxy_wall")
        if self.enable_proxy_wall:
            if not getattr(self, '_native_price_task', None) or self._native_price_task.done():
                self._native_price_task = _spawn_if_running(self, self._native_price_loop())
        else:
            if getattr(self, '_native_price_task', None) and not self._native_price_task.done():
                self._native_price_task.cancel()
            self._native_price_task = None
        
    if "proxy_exchange" in new_config and new_config["proxy_exchange"] != getattr(self, "proxy_exchange", "binance"):
        if new_config.get("enable_proxy_wall", getattr(self, "enable_proxy_wall", False)):
            updates.append(f"Proxy Exchange: {getattr(self, 'proxy_exchange', 'binance')} -> {new_config['proxy_exchange']}")
        self.proxy_exchange = new_config.get("proxy_exchange")
        
    if "proxy_symbol" in new_config and new_config["proxy_symbol"] != getattr(self, "proxy_symbol", ""):
        if new_config.get("enable_proxy_wall", getattr(self, "enable_proxy_wall", False)):
            updates.append(f"Proxy Symbol: {getattr(self, 'proxy_symbol', '')} -> {new_config['proxy_symbol']}")
        self.proxy_symbol = new_config.get("proxy_symbol")
        
    if "enable_micro_scalp" in new_config and new_config["enable_micro_scalp"] != self.enable_micro_scalp:
        status = "ON" if new_config["enable_micro_scalp"] else "OFF"
        updates.append(f"Micro-Scalp: {status}")
        self.enable_micro_scalp = new_config.get("enable_micro_scalp")
        
    if "micro_scalp_profit_ticks" in new_config and new_config["micro_scalp_profit_ticks"] != self.micro_scalp_profit_ticks:
        if new_config.get("enable_micro_scalp", getattr(self, "enable_micro_scalp", False)):
            updates.append(f"Micro-Scalp Ticks: {self.micro_scalp_profit_ticks} -> {new_config['micro_scalp_profit_ticks']}")
        self.micro_scalp_profit_ticks = new_config.get("micro_scalp_profit_ticks")
        
    if "micro_scalp_min_wall" in new_config and new_config["micro_scalp_min_wall"] != self.micro_scalp_min_wall:
        if new_config.get("enable_micro_scalp", getattr(self, "enable_micro_scalp", False)):
            updates.append(f"Micro-Scalp Min Wall: {self.micro_scalp_min_wall} -> {new_config['micro_scalp_min_wall']}")
        self.micro_scalp_min_wall = new_config.get("micro_scalp_min_wall")
        
    if "follow_btc_liq" in new_config and new_config["follow_btc_liq"] != self.follow_btc_liq:
        status = "ON" if new_config["follow_btc_liq"] else "OFF"
        updates.append(f"Follow BTC Liq: {status}")
        self.follow_btc_liq = new_config.get("follow_btc_liq")
        
    if "btc_liq_threshold" in new_config and new_config["btc_liq_threshold"] != self.btc_liq_threshold:
        if new_config.get("follow_btc_liq", getattr(self, "follow_btc_liq", False)):
            updates.append(f"BTC Liq Threshold: {self.btc_liq_threshold} -> {new_config['btc_liq_threshold']}")
        self.btc_liq_threshold = new_config.get("btc_liq_threshold")

    if "enable_absorption" in new_config and new_config["enable_absorption"] != self.enable_absorption:
        status = "ON" if new_config["enable_absorption"] else "OFF"
        updates.append(f"CVD Absorption: {status}")
        self.enable_absorption = new_config.get("enable_absorption")
        if self.enable_absorption or getattr(self, "enable_iceberg_trigger", False):
            if not getattr(self, '_trades_task', None) or self._trades_task.done():
                self._trades_task = _spawn_if_running(self, self._trades_listener())
        elif getattr(self, '_trades_task', None) and not self._trades_task.done():
            self._trades_task.cancel()
            self._trades_task = None

    if "absorption_threshold" in new_config and new_config["absorption_threshold"] != self.absorption_threshold:
        if new_config.get("enable_absorption", getattr(self, "enable_absorption", False)):
            updates.append(f"Absorption Threshold: ${self.absorption_threshold} -> ${new_config['absorption_threshold']}")
        self.absorption_threshold = new_config.get("absorption_threshold")
        self.absorption_tracker.update_params(threshold=self.absorption_threshold)

    if "absorption_window" in new_config and new_config["absorption_window"] != self.absorption_window:
        if new_config.get("enable_absorption", getattr(self, "enable_absorption", False)):
            updates.append(f"Absorption Window: {self.absorption_window}s -> {new_config['absorption_window']}s")
        self.absorption_window = new_config.get("absorption_window")
        self.absorption_tracker.update_params(window_seconds=self.absorption_window)

    if "enable_iceberg_trigger" in new_config and new_config["enable_iceberg_trigger"] != self.enable_iceberg_trigger:
        status = "ON" if new_config["enable_iceberg_trigger"] else "OFF"
        updates.append(f"Iceberg Trigger: {status}")
        self.enable_iceberg_trigger = new_config.get("enable_iceberg_trigger")
        if self.enable_iceberg_trigger or getattr(self, "enable_absorption", False):
            if not getattr(self, '_trades_task', None) or self._trades_task.done():
                self._trades_task = _spawn_if_running(self, self._trades_listener())
        elif getattr(self, '_trades_task', None) and not self._trades_task.done():
            self._trades_task.cancel()
            self._trades_task = None

    if "iceberg_time_window_secs" in new_config and new_config["iceberg_time_window_secs"] != self.iceberg_time_window_secs:
        if new_config.get("enable_iceberg_trigger", getattr(self, "enable_iceberg_trigger", False)):
            updates.append(f"Iceberg Window: {self.iceberg_time_window_secs}s -> {new_config['iceberg_time_window_secs']}s")
        self.iceberg_time_window_secs = new_config.get("iceberg_time_window_secs")
        self.iceberg_tracker.update_params(window_seconds=self.iceberg_time_window_secs)

    if "iceberg_min_absorbed_vol" in new_config and new_config["iceberg_min_absorbed_vol"] != self.iceberg_min_absorbed_vol:
        if new_config.get("enable_iceberg_trigger", getattr(self, "enable_iceberg_trigger", False)):
            updates.append(f"Iceberg Min Vol: {self.iceberg_min_absorbed_vol} -> {new_config['iceberg_min_absorbed_vol']}")
        self.iceberg_min_absorbed_vol = new_config.get("iceberg_min_absorbed_vol")
        self.iceberg_tracker.update_params(min_absorbed_vol=self.iceberg_min_absorbed_vol)
        
        
    if "enable_btc_correlation" in new_config and new_config["enable_btc_correlation"] != self.enable_btc_correlation:
        status = "ON" if new_config["enable_btc_correlation"] else "OFF"
        updates.append(f"BTC Correlation Filter: {status}")
        self.enable_btc_correlation = new_config.get("enable_btc_correlation")
        if self.enable_btc_correlation:
            if not getattr(self, 'btc_correlation_tracker', None) and getattr(self, 'public_exchange', None):
                self.btc_correlation_tracker = BtcCorrelationTracker(
                    exchange=self.public_exchange,
                    target_symbol=self.symbol,
                    threshold=getattr(self, 'btc_correlation_threshold', 0.7),
                    window_minutes=getattr(self, 'btc_time_window', 15),
                )
            if getattr(self, 'btc_correlation_tracker', None):
                if not getattr(self, '_btc_task', None) or self._btc_task.done():
                    self._btc_task = _spawn_if_running(self, self.btc_correlation_tracker.start())
        else:
            if getattr(self, 'btc_correlation_tracker', None):
                _spawn_if_running(self, self.btc_correlation_tracker.stop())
            if getattr(self, '_btc_task', None) and not self._btc_task.done():
                self._btc_task.cancel()
            self._btc_task = None

    if "btc_correlation_threshold" in new_config and new_config["btc_correlation_threshold"] != self.btc_correlation_threshold:
        if new_config.get("enable_btc_correlation", getattr(self, "enable_btc_correlation", False)):
            updates.append(f"BTC Corr Threshold: {self.btc_correlation_threshold} -> {new_config['btc_correlation_threshold']}")
        self.btc_correlation_threshold = new_config.get("btc_correlation_threshold")
        if self.btc_correlation_tracker:
            self.btc_correlation_tracker.update_params(threshold=self.btc_correlation_threshold)

    if "btc_time_window" in new_config and new_config["btc_time_window"] != self.btc_time_window:
        if new_config.get("enable_btc_correlation", getattr(self, "enable_btc_correlation", False)):
            updates.append(f"BTC Time Window: {self.btc_time_window}m -> {new_config['btc_time_window']}m")
        self.btc_time_window = new_config.get("btc_time_window")
        if self.btc_correlation_tracker:
            self.btc_correlation_tracker.update_params(window_minutes=self.btc_time_window)

    if "btc_min_move_pct" in new_config and new_config["btc_min_move_pct"] != self.btc_min_move_pct:
        if new_config.get("enable_btc_correlation", getattr(self, "enable_btc_correlation", False)):
            updates.append(f"BTC Min Move %: {self.btc_min_move_pct}% -> {new_config['btc_min_move_pct']}%")
        self.btc_min_move_pct = new_config.get("btc_min_move_pct")
        if self.btc_correlation_tracker:
            self.btc_correlation_tracker.update_params(min_move_pct=self.btc_min_move_pct)
            
    if "enable_trend_filter" in new_config and new_config["enable_trend_filter"] != self.enable_trend_filter:
        status = "ON" if new_config["enable_trend_filter"] else "OFF"
        updates.append(f"Adaptive Trend Filter: {status}")
        self.enable_trend_filter = new_config.get("enable_trend_filter")
        if self.enable_trend_filter and not self.trend_finder:
            self.trend_finder = AdaptiveTrendFinder(
                lookback=self.trend_filter_lookback, 
                threshold=self.trend_filter_threshold,
                dev_threshold=getattr(self, 'trend_filter_dev', 2.0),
                enable_volume_filter=getattr(self, 'enable_trend_volume', False),
                volume_multiplier=getattr(self, 'trend_volume_multiplier', 1.5),
                mode=getattr(self, 'trend_filter_mode', 'fixed')
            )
        elif not self.enable_trend_filter:
            self.trend_finder = None

    if "trend_filter_mode" in new_config and new_config["trend_filter_mode"] is not None and new_config["trend_filter_mode"] != getattr(self, "trend_filter_mode", "fixed"):
        safe_mode = "auto" if str(new_config["trend_filter_mode"]).lower() == "auto" else "fixed"
        if new_config.get("enable_trend_filter", getattr(self, "enable_trend_filter", False)):
            updates.append(f"Trend Mode: {getattr(self, 'trend_filter_mode', 'fixed')} -> {safe_mode}")
        self.trend_filter_mode = safe_mode
        if self.trend_finder:
            self.trend_finder.update_params(mode=self.trend_filter_mode)
            
    if "trend_filter_lookback" in new_config and new_config["trend_filter_lookback"] is not None and new_config["trend_filter_lookback"] != self.trend_filter_lookback:
        safe_lb = max(2, min(2000, int(new_config["trend_filter_lookback"])))
        if new_config.get("enable_trend_filter", getattr(self, "enable_trend_filter", False)):
            updates.append(f"Trend Lookback: {self.trend_filter_lookback} -> {safe_lb}")
        self.trend_filter_lookback = safe_lb
        if self.trend_finder:
            self.trend_finder.update_params(lookback=self.trend_filter_lookback)

    if "trend_filter_threshold" in new_config and new_config["trend_filter_threshold"] is not None and new_config["trend_filter_threshold"] != self.trend_filter_threshold:
        if new_config.get("enable_trend_filter", getattr(self, "enable_trend_filter", False)):
            updates.append(f"Trend Threshold: {self.trend_filter_threshold} -> {new_config['trend_filter_threshold']}")
        self.trend_filter_threshold = new_config.get("trend_filter_threshold")
        if self.trend_finder:
            self.trend_finder.update_params(threshold=self.trend_filter_threshold)

    if "trend_filter_dev" in new_config and new_config.get("trend_filter_dev") is not None and new_config.get("trend_filter_dev") != getattr(self, "trend_filter_dev", 2.0):
        safe_dev = float(new_config["trend_filter_dev"])
        if new_config.get("enable_trend_filter", getattr(self, "enable_trend_filter", False)):
            updates.append(f"Trend Deviation: {getattr(self, 'trend_filter_dev', 2.0)} -> {safe_dev}")
        self.trend_filter_dev = safe_dev
        if self.trend_finder:
            self.trend_finder.update_params(dev_threshold=self.trend_filter_dev)

    if "enable_trend_volume" in new_config and new_config.get("enable_trend_volume") is not None and new_config.get("enable_trend_volume") != getattr(self, "enable_trend_volume", False):
        updates.append(f"Trend Volume Filter: {'ON' if new_config['enable_trend_volume'] else 'OFF'}")
        self.enable_trend_volume = bool(new_config["enable_trend_volume"])
        if self.trend_finder:
            self.trend_finder.update_params(enable_volume_filter=self.enable_trend_volume)

    if "trend_volume_multiplier" in new_config and new_config.get("trend_volume_multiplier") is not None and new_config.get("trend_volume_multiplier") != getattr(self, "trend_volume_multiplier", 1.5):
        safe_mult = float(new_config["trend_volume_multiplier"])
        if new_config.get("enable_trend_volume", getattr(self, "enable_trend_volume", False)):
            updates.append(f"Trend Volume Multiplier: {getattr(self, 'trend_volume_multiplier', 1.5)} -> {safe_mult}")
        self.trend_volume_multiplier = safe_mult
        if self.trend_finder:
            self.trend_finder.update_params(volume_multiplier=self.trend_volume_multiplier)
        
    if "buy_order_type" in new_config and new_config["buy_order_type"] != self.buy_order_type:
        updates.append(f"Buy Order Type: {self.buy_order_type} -> {new_config['buy_order_type']}")
        self.buy_order_type = new_config.get("buy_order_type")

    if "sell_order_type" in new_config and new_config["sell_order_type"] != getattr(self, "sell_order_type", "market"):
        updates.append(f"Sell Order Type: {getattr(self, 'sell_order_type', 'market')} -> {new_config['sell_order_type']}")
        self.sell_order_type = new_config.get("sell_order_type")

    if "sl_order_type" in new_config and new_config["sl_order_type"] != getattr(self, "sl_order_type", "market"):
        updates.append(f"SL Order Type: {getattr(self, 'sl_order_type', 'market')} -> {new_config['sl_order_type']}")
        self.sl_order_type = new_config.get("sl_order_type")

    if "enable_ut_trend_unlock_mode" in new_config and new_config["enable_ut_trend_unlock_mode"] != getattr(self, "ut_trend_unlock_mode", False):
        self.ut_trend_unlock_mode = new_config["enable_ut_trend_unlock_mode"]
        updates.append(f"UT Trend Unlock Mode: {'ON' if self.ut_trend_unlock_mode else 'OFF'}")
        
    if "limit_buffer" in new_config and new_config["limit_buffer"] != self.limit_buffer:
        updates.append(f"Limit Buffer: {self.limit_buffer}% -> {new_config['limit_buffer']}%")
        self.limit_buffer = new_config.get("limit_buffer")
        if self.engine:
            self.engine.config["limit_buffer"] = self.limit_buffer
            
    # --- UT Bot Alerts Live Updates ---
    if "enable_ut_trend_filter" in new_config and new_config["enable_ut_trend_filter"] != self.enable_ut_trend_filter:
        status = "ON" if new_config["enable_ut_trend_filter"] else "OFF"
        updates.append(f"UT Bot Trend Filter: {status}")
        self.enable_ut_trend_filter = new_config.get("enable_ut_trend_filter")
        
    if "enable_ut_entry_trigger" in new_config and new_config["enable_ut_entry_trigger"] != self.enable_ut_entry_trigger:
        status = "ON" if new_config["enable_ut_entry_trigger"] else "OFF"
        updates.append(f"UT Bot Entry Trigger: {status}")
        self.enable_ut_entry_trigger = new_config.get("enable_ut_entry_trigger")
        
    if "enable_ut_trailing_sl" in new_config and new_config["enable_ut_trailing_sl"] != self.enable_ut_trailing_sl:
        status = "ON" if new_config["enable_ut_trailing_sl"] else "OFF"
        updates.append(f"UT Bot Trailing SL: {status}")
        self.enable_ut_trailing_sl = new_config.get("enable_ut_trailing_sl")
        
    ut_params = {}
    if "ut_bot_sensitivity" in new_config and new_config["ut_bot_sensitivity"] != self.ut_bot_sensitivity:
        updates.append(f"UT Key Value: {self.ut_bot_sensitivity} -> {new_config['ut_bot_sensitivity']}")
        self.ut_bot_sensitivity = new_config.get("ut_bot_sensitivity")
        ut_params['sensitivity'] = self.ut_bot_sensitivity
        
    if "ut_bot_atr_period" in new_config and new_config["ut_bot_atr_period"] != self.ut_bot_atr_period:
        updates.append(f"UT ATR Period: {self.ut_bot_atr_period} -> {new_config['ut_bot_atr_period']}")
        self.ut_bot_atr_period = new_config.get("ut_bot_atr_period")
        ut_params['atr_period'] = self.ut_bot_atr_period
        
    if "ut_bot_timeframe" in new_config and new_config["ut_bot_timeframe"] != self.ut_bot_timeframe:
        updates.append(f"UT Timeframe: {self.ut_bot_timeframe} -> {new_config['ut_bot_timeframe']}")
        self.ut_bot_timeframe = new_config.get("ut_bot_timeframe")
        ut_params['timeframe'] = self.ut_bot_timeframe
        
    if "ut_bot_use_heikin_ashi" in new_config and new_config["ut_bot_use_heikin_ashi"] != self.ut_bot_use_heikin_ashi:
        status = "ON" if new_config["ut_bot_use_heikin_ashi"] else "OFF"
        updates.append(f"UT Heikin Ashi: {status}")
        self.ut_bot_use_heikin_ashi = new_config.get("ut_bot_use_heikin_ashi")
        ut_params['use_heikin_ashi'] = self.ut_bot_use_heikin_ashi
        
    any_ut_enabled = self.enable_ut_trend_filter or self.enable_ut_entry_trigger or self.enable_ut_trailing_sl
    if any_ut_enabled:
        if not getattr(self, 'ut_bot_tracker', None):
            self.ut_bot_tracker = UTBotTracker(
                exchange_id=self.exchange_id, symbol=self.symbol,
                sensitivity=self.ut_bot_sensitivity, atr_period=self.ut_bot_atr_period,
                use_heikin_ashi=self.ut_bot_use_heikin_ashi, timeframe=self.ut_bot_timeframe)
            self._utbot_task = _spawn_if_running(self, self.ut_bot_tracker.start())
        elif ut_params:
            self.ut_bot_tracker.update_params(**ut_params)
        if getattr(self, 'ut_standalone_listener', None) and (not getattr(self, '_ut_standalone_task', None) or self._ut_standalone_task.done()):
            self._ut_standalone_task = _spawn_if_running(self, self.ut_standalone_listener.start())
    else:
        if getattr(self, 'ut_bot_tracker', None):
            _spawn_if_running(self, self.ut_bot_tracker.stop())
            self.ut_bot_tracker = None
        if getattr(self, '_utbot_task', None) and not self._utbot_task.done():
            self._utbot_task.cancel()
        self._utbot_task = None
        if getattr(self, '_ut_standalone_task', None) and not self._ut_standalone_task.done():
            self._ut_standalone_task.cancel()
        self._ut_standalone_task = None

    # --- ML L2 Filter Live Sync ---
    if "enable_ml_filter" in new_config:
        self.enable_ml_filter = bool(new_config["enable_ml_filter"])
        updates.append(f"ML L2 Filter: {'ON' if self.enable_ml_filter else 'OFF'}")

    if "ml_execution_mode" in new_config:
        self.ml_execution_mode = new_config["ml_execution_mode"]
        updates.append(f"ML Mode: {self.ml_execution_mode.upper()}")

    if "ai_model_id" in new_config:
        self.ai_model_id = new_config["ai_model_id"]
        updates.append(f"AI Model ID: {self.ai_model_id}")

    ml_thresh_updated = False
    if "ml_min_confidence" in new_config and new_config["ml_min_confidence"] is not None:
        try:
            min_conf = max(0.0, min(1.0, float(new_config["ml_min_confidence"])))
            self.ml_min_confidence = min_conf
            if "ml_bullish_threshold" not in new_config:
                self.ml_bullish_threshold = min_conf
            if "ml_bearish_threshold" not in new_config:
                self.ml_bearish_threshold = min_conf
            ml_thresh_updated = True
            updates.append(f"ML Min Conf: {min_conf:.0%}")
        except (TypeError, ValueError):
            pass

    if "ml_bullish_threshold" in new_config and new_config["ml_bullish_threshold"] is not None:
        try:
            self.ml_bullish_threshold = max(0.0, min(1.0, float(new_config["ml_bullish_threshold"])))
            ml_thresh_updated = True
        except (TypeError, ValueError):
            pass

    if "ml_bearish_threshold" in new_config and new_config["ml_bearish_threshold"] is not None:
        try:
            self.ml_bearish_threshold = max(0.0, min(1.0, float(new_config["ml_bearish_threshold"])))
            ml_thresh_updated = True
        except (TypeError, ValueError):
            pass

    if "enable_ml_filter" in new_config or "ai_model_id" in new_config:
        if getattr(self, "enable_ml_filter", False) and getattr(self, "ai_model_id", ""):
            try:
                self.ml_predictor = MLL2Predictor(self.ai_model_id)
                self.ml_predictor.bullish_threshold = getattr(
                    self, "ml_bullish_threshold", getattr(self, "ml_min_confidence", 0.5)
                )
                self.ml_predictor.bearish_threshold = getattr(
                    self, "ml_bearish_threshold", getattr(self, "ml_min_confidence", 0.5)
                )
                if hasattr(self.ml_predictor, "start_background_engine"):
                    bg_res = self.ml_predictor.start_background_engine(self.symbol)
                    if asyncio.iscoroutine(bg_res):
                        _spawn_if_running(self, bg_res)
                if getattr(self, 'ml_standalone_listener', None) and (not getattr(self, '_ml_standalone_task', None) or self._ml_standalone_task.done()):
                    self._ml_standalone_task = _spawn_if_running(self, self.ml_standalone_listener.start())
            except Exception as e:
                self.logger.error(f"Failed to initialize ML Predictor on live update: {e}")
        else:
            if getattr(self, '_ml_standalone_task', None) and not self._ml_standalone_task.done():
                self._ml_standalone_task.cancel()
            self._ml_standalone_task = None
    elif ml_thresh_updated and getattr(self, "ml_predictor", None) is not None:
        self.ml_predictor.bullish_threshold = getattr(
            self, "ml_bullish_threshold", getattr(self, "ml_min_confidence", 0.5)
        )
        self.ml_predictor.bearish_threshold = getattr(
            self, "ml_bearish_threshold", getattr(self, "ml_min_confidence", 0.5)
        )

    # --- Supertrend Alerts Live Updates ---
    if "enable_supertrend_trend_filter" in new_config and new_config["enable_supertrend_trend_filter"] != self.enable_supertrend_trend_filter:
        self.enable_supertrend_trend_filter = new_config["enable_supertrend_trend_filter"]
        updates.append(f"ST Trend Filter: {'ON' if self.enable_supertrend_trend_filter else 'OFF'}")
    if "enable_supertrend_entry_trigger" in new_config and new_config["enable_supertrend_entry_trigger"] != self.enable_supertrend_entry_trigger:
        self.enable_supertrend_entry_trigger = new_config["enable_supertrend_entry_trigger"]
        updates.append(f"ST Entry Trigger: {'ON' if self.enable_supertrend_entry_trigger else 'OFF'}")
    if "enable_supertrend_trailing_sl" in new_config and new_config["enable_supertrend_trailing_sl"] != self.enable_supertrend_trailing_sl:
        self.enable_supertrend_trailing_sl = new_config["enable_supertrend_trailing_sl"]
        updates.append(f"ST Trailing SL: {'ON' if self.enable_supertrend_trailing_sl else 'OFF'}")
    if "enable_supertrend_exit" in new_config and new_config["enable_supertrend_exit"] != self.enable_supertrend_exit:
        self.enable_supertrend_exit = new_config["enable_supertrend_exit"]
        updates.append(f"ST Exit Signal: {'ON' if self.enable_supertrend_exit else 'OFF'}")
    if "enable_supertrend_trend_unlock_mode" in new_config:
        self.supertrend_trend_unlock_mode = new_config["enable_supertrend_trend_unlock_mode"]
    if "supertrend_exit_timeout" in new_config:
        self.supertrend_exit_timeout = new_config["supertrend_exit_timeout"]
    if "supertrend_candle_close" in new_config:
        self.supertrend_candle_close = new_config["supertrend_candle_close"]

    st_params = {}
    if "supertrend_period" in new_config and new_config["supertrend_period"] != self.supertrend_period:
        updates.append(f"ST ATR Period: {self.supertrend_period} -> {new_config['supertrend_period']}")
        self.supertrend_period = new_config["supertrend_period"]
        st_params['atr_period'] = self.supertrend_period
    if "supertrend_multiplier" in new_config and new_config["supertrend_multiplier"] != self.supertrend_multiplier:
        updates.append(f"ST Multiplier: {self.supertrend_multiplier} -> {new_config['supertrend_multiplier']}")
        self.supertrend_multiplier = new_config["supertrend_multiplier"]
        st_params['multiplier'] = self.supertrend_multiplier
    if "supertrend_timeframe" in new_config and new_config["supertrend_timeframe"] != self.supertrend_timeframe:
        updates.append(f"ST Timeframe: {self.supertrend_timeframe} -> {new_config['supertrend_timeframe']}")
        self.supertrend_timeframe = new_config["supertrend_timeframe"]
        st_params['timeframe'] = self.supertrend_timeframe

    any_st_enabled = self.enable_supertrend_trend_filter or self.enable_supertrend_entry_trigger or self.enable_supertrend_trailing_sl or self.enable_supertrend_exit
    if any_st_enabled:
        if not getattr(self, 'supertrend_tracker', None):
            self.supertrend_tracker = SupertrendTracker(
                exchange_id=self.exchange_id, symbol=self.symbol,
                atr_period=self.supertrend_period, multiplier=self.supertrend_multiplier,
                timeframe=self.supertrend_timeframe)
            self._supertrend_task = _spawn_if_running(self, self.supertrend_tracker.start())
        elif st_params:
            self.supertrend_tracker.update_params(**st_params)
        if not getattr(self, 'supertrend_standalone_listener', None):
            self.supertrend_standalone_listener = SupertrendStandaloneListener(self)
        if getattr(self, 'supertrend_standalone_listener', None) and (not getattr(self, '_supertrend_standalone_task', None) or self._supertrend_standalone_task.done()):
            self._supertrend_standalone_task = _spawn_if_running(self, self.supertrend_standalone_listener.start())
    else:
        if getattr(self, 'supertrend_tracker', None):
            _spawn_if_running(self, self.supertrend_tracker.stop())
            self.supertrend_tracker = None
        if getattr(self, '_supertrend_task', None) and not self._supertrend_task.done():
            self._supertrend_task.cancel()
        self._supertrend_task = None
        if getattr(self, '_supertrend_standalone_task', None) and not self._supertrend_standalone_task.done():
            self._supertrend_standalone_task.cancel()
        self._supertrend_standalone_task = None

    if "enable_dual_engine" in new_config and new_config["enable_dual_engine"] != getattr(getattr(self, "dual_engine_tracker", None), "is_enabled", False):
        status = "ON" if new_config["enable_dual_engine"] else "OFF"
        updates.append(f"Dual Engine Tracker: {status}")
        if new_config["enable_dual_engine"]:
            if not getattr(self, 'dual_engine_tracker', None):
                self.dual_engine_tracker = DualEngineTracker(self.exchange_id, self.symbol, self.config)
            if not getattr(self, 'dual_engine_standalone', None):
                self.dual_engine_standalone = DualEngineStandaloneListener(self)
            if not getattr(self, '_dual_engine_task', None) or self._dual_engine_task.done():
                self._dual_engine_task = _spawn_if_running(self, self.dual_engine_tracker.start())
            if getattr(self, 'dual_engine_standalone', None) and (not getattr(self, '_dual_engine_standalone_task', None) or self._dual_engine_standalone_task.done()):
                self._dual_engine_standalone_task = _spawn_if_running(self, self.dual_engine_standalone.start())
        elif not new_config["enable_dual_engine"]:
            if getattr(self, '_dual_engine_task', None) and not self._dual_engine_task.done():
                self._dual_engine_task.cancel()
            self._dual_engine_task = None
            if getattr(self, '_dual_engine_standalone_task', None) and not self._dual_engine_standalone_task.done():
                self._dual_engine_standalone_task.cancel()
            self._dual_engine_standalone_task = None
        
    if getattr(self, 'dual_engine_tracker', None) is not None:
        self.dual_engine_tracker.update_params(
            is_enabled=new_config.get("enable_dual_engine", self.dual_engine_tracker.is_enabled),
            use_ema_filter=new_config.get("dual_engine_ema_filter", getattr(self.dual_engine_tracker, 'use_ema_filter', False)),
            use_rsi_filter=new_config.get("dual_engine_rsi_filter", getattr(self.dual_engine_tracker, 'use_rsi_filter', False)),
            use_candle_filter=new_config.get("dual_engine_candle_filter", getattr(self.dual_engine_tracker, 'use_candle_filter', False)),
            use_macd_filter=new_config.get("dual_engine_macd_filter", getattr(self.dual_engine_tracker, 'use_macd_filter', False)),
            use_squeeze_filter=new_config.get("dual_engine_squeeze_filter", getattr(self.dual_engine_tracker, 'use_squeeze_filter', False)),
            ema_length=new_config.get("dual_engine_ema_length", getattr(self.dual_engine_tracker, 'ema_length', 100)),
            rsi_length=new_config.get("dual_engine_rsi_length", getattr(self.dual_engine_tracker, 'rsi_length', 14)),
            rsi_ob=new_config.get("dual_engine_rsi_ob", getattr(self.dual_engine_tracker, 'rsi_ob', 70)),
            rsi_os=new_config.get("dual_engine_rsi_os", getattr(self.dual_engine_tracker, 'rsi_os', 30)),
            macd_fast=new_config.get("dual_engine_macd_fast", getattr(self.dual_engine_tracker, 'macd_fast', 12)),
            macd_slow=new_config.get("dual_engine_macd_slow", getattr(self.dual_engine_tracker, 'macd_slow', 26)),
            macd_signal=new_config.get("dual_engine_macd_signal", getattr(self.dual_engine_tracker, 'macd_signal', 9)),
            squeeze_length=new_config.get("dual_engine_squeeze_length", getattr(self.dual_engine_tracker, 'squeeze_length', 20)),
            squeeze_bb_mult=new_config.get("dual_engine_squeeze_bb_mult", getattr(self.dual_engine_tracker, 'squeeze_bb_mult', 2.0)),
            squeeze_kc_mult=new_config.get("dual_engine_squeeze_kc_mult", getattr(self.dual_engine_tracker, 'squeeze_kc_mult', 1.5)),
            timeframe=new_config.get("dual_engine_timeframe", getattr(self.dual_engine_tracker, 'timeframe', '1m')),
            use_triple_ema_filter=new_config.get("dual_engine_triple_ema_filter", getattr(self.dual_engine_tracker, 'use_triple_ema_filter', False)),
            use_adx_filter=new_config.get("dual_engine_adx_filter", getattr(self.dual_engine_tracker, 'use_adx_filter', False)),
            use_vol_filter=new_config.get("dual_engine_vol_filter", getattr(self.dual_engine_tracker, 'use_vol_filter', False)),
            adx_length=new_config.get("dual_engine_adx_length", getattr(self.dual_engine_tracker, 'adx_length', 14)),
            adx_threshold=new_config.get("dual_engine_adx_threshold", getattr(self.dual_engine_tracker, 'adx_threshold', 25)),
            vol_length=new_config.get("dual_engine_vol_length", getattr(self.dual_engine_tracker, 'vol_length', 20)),
            vol_multiplier=new_config.get("dual_engine_vol_multiplier", getattr(self.dual_engine_tracker, 'vol_multiplier', 1.5)),
        )

    # --- Smart Wick SR Live Updates ---
    wick_sr_reset_needed = False
    if "enable_wick_sr" in new_config and new_config["enable_wick_sr"] != self.enable_wick_sr:
        status = "ON" if new_config["enable_wick_sr"] else "OFF"
        updates.append(f"Wick SR Trigger: {status}")
        self.enable_wick_sr = new_config.get("enable_wick_sr")
        if self.enable_wick_sr:
            if not getattr(self, "wick_sr_tracker", None):
                self.wick_sr_tracker = WickSRTracker(
                    timeframe=self.wick_sr_timeframe,
                    sweep_threshold_candles=self.wick_sr_sweep_threshold,
                    min_touches=self.wick_sr_min_touches,
                    atr_period=self.wick_sr_atr_period,
                    atr_multiplier=self.wick_sr_atr_multiplier,
                    lookback=getattr(self, "wick_sr_lookback", 300),
                )
            if getattr(self, 'wick_sr_listener', None) and (not getattr(self, '_wick_sr_task', None) or self._wick_sr_task.done()):
                self.wick_sr_listener.tracker = self.wick_sr_tracker
                self._wick_sr_task = _spawn_if_running(self, self.wick_sr_listener.start())
        else:
            if getattr(self, 'wick_sr_listener', None) and getattr(self.wick_sr_listener, 'running', False):
                _spawn_if_running(self, self.wick_sr_listener.stop())
            if getattr(self, '_wick_sr_task', None) and not self._wick_sr_task.done():
                self._wick_sr_task.cancel()
            self._wick_sr_task = None

    if "wick_sr_timeframe" in new_config and new_config["wick_sr_timeframe"] != self.wick_sr_timeframe:
        updates.append(f"Wick SR Timeframe: {self.wick_sr_timeframe} -> {new_config['wick_sr_timeframe']}")
        self.wick_sr_timeframe = new_config.get("wick_sr_timeframe")
        if getattr(self, "wick_sr_tracker", None):
            self.wick_sr_tracker.timeframe = self.wick_sr_timeframe
            wick_sr_reset_needed = True

    if "wick_sr_modes" in new_config and new_config["wick_sr_modes"] != self.wick_sr_modes:
        updates.append(f"Wick SR Modes Updated: {new_config['wick_sr_modes']}")
        self.wick_sr_modes = new_config.get("wick_sr_modes")

    if "wick_sr_sweep_threshold" in new_config and new_config["wick_sr_sweep_threshold"] != self.wick_sr_sweep_threshold:
        self.wick_sr_sweep_threshold = new_config.get("wick_sr_sweep_threshold")
        if getattr(self, "wick_sr_tracker", None):
            self.wick_sr_tracker.sweep_threshold_candles = self.wick_sr_sweep_threshold

    if "wick_sr_min_touches" in new_config and new_config["wick_sr_min_touches"] != getattr(self, "wick_sr_min_touches", 3):
        self.wick_sr_min_touches = new_config.get("wick_sr_min_touches")
        if getattr(self, "wick_sr_tracker", None):
            self.wick_sr_tracker.min_touches = self.wick_sr_min_touches
            wick_sr_reset_needed = True

    if "wick_sr_lookback" in new_config and new_config["wick_sr_lookback"] != getattr(self, "wick_sr_lookback", 300):
        self.wick_sr_lookback = new_config.get("wick_sr_lookback")
        if getattr(self, "wick_sr_tracker", None):
            self.wick_sr_tracker.lookback = self.wick_sr_lookback
            wick_sr_reset_needed = True

    if "wick_sr_atr_period" in new_config and new_config["wick_sr_atr_period"] != getattr(self, "wick_sr_atr_period", 14):
        self.wick_sr_atr_period = new_config.get("wick_sr_atr_period")
        if getattr(self, "wick_sr_tracker", None):
            self.wick_sr_tracker.atr_period = self.wick_sr_atr_period
            wick_sr_reset_needed = True

    if "wick_sr_atr_multiplier" in new_config and new_config["wick_sr_atr_multiplier"] != getattr(self, "wick_sr_atr_multiplier", 0.5):
        self.wick_sr_atr_multiplier = new_config.get("wick_sr_atr_multiplier")
        if getattr(self, "wick_sr_tracker", None):
            self.wick_sr_tracker.atr_multiplier = self.wick_sr_atr_multiplier
            wick_sr_reset_needed = True

    if wick_sr_reset_needed and getattr(self, "wick_sr_tracker", None):
        self.wick_sr_tracker.reset_state()
        if getattr(self, "wick_sr_listener", None):
            self.wick_sr_listener.trigger_refresh()

    if "enable_wick_sr_oib" in new_config and new_config["enable_wick_sr_oib"] != getattr(self, "enable_wick_sr_oib", False):
        self.enable_wick_sr_oib = new_config.get("enable_wick_sr_oib", False)
        updates.append(f"Wick SR OIB Confluence: {'ON' if self.enable_wick_sr_oib else 'OFF'}")
        
    if "enable_dynamic_wick_tp" in new_config and new_config["enable_dynamic_wick_tp"] != getattr(self, "enable_dynamic_wick_tp", False):
        self.enable_dynamic_wick_tp = new_config.get("enable_dynamic_wick_tp", False)
        updates.append(f"Dynamic Wick TP: {'ON' if self.enable_dynamic_wick_tp else 'OFF'}")
        
    if "dynamic_tp_frontrun_pct" in new_config and new_config["dynamic_tp_frontrun_pct"] != getattr(self, "dynamic_tp_frontrun_pct", 0.0):
        self.dynamic_tp_frontrun_pct = new_config.get("dynamic_tp_frontrun_pct", 0.0)
        updates.append(f"Dynamic TP Front-Run: {self.dynamic_tp_frontrun_pct}%")

    if "enable_auto_fibo_tp" in new_config and new_config["enable_auto_fibo_tp"] != getattr(self, "enable_auto_fibo_tp", False):
        self.enable_auto_fibo_tp = new_config.get("enable_auto_fibo_tp", False)
        updates.append(f"Auto-Fibo Max TP: {'ON' if self.enable_auto_fibo_tp else 'OFF'}")
        
    if "auto_fibo_target_level" in new_config and new_config["auto_fibo_target_level"] != getattr(self, "auto_fibo_target_level", 1.618):
        self.auto_fibo_target_level = new_config.get("auto_fibo_target_level", 1.618)
        updates.append(f"Auto-Fibo Target Level: {self.auto_fibo_target_level}")

    # --- Auto Trading Zone & Breakout/Breakdown Strategy Live Update ---
    # Apply parameter updates BEFORE creating/starting tracker & listener so simultaneous
    # enable + parameter changes initialize cleanly with the new settings (no mid-flight race).
    tz_reset_needed = False
    if "trading_zone_timeframe" in new_config and new_config["trading_zone_timeframe"] != getattr(self, "trading_zone_timeframe", "15m"):
        self.trading_zone_timeframe = str(new_config.get("trading_zone_timeframe") or "15m")
        updates.append(f"Trading Zone TF: {self.trading_zone_timeframe}")
        tz_reset_needed = True

    if "trading_zone_lookback" in new_config and new_config["trading_zone_lookback"] != getattr(self, "trading_zone_lookback", 80):
        self.trading_zone_lookback = max(20, min(500, int(new_config.get("trading_zone_lookback") or 80)))
        updates.append(f"Trading Zone Lookback: {self.trading_zone_lookback}")
        tz_reset_needed = True

    if "trading_zone_sensitivity" in new_config and new_config["trading_zone_sensitivity"] != getattr(self, "trading_zone_sensitivity", "balanced"):
        raw_sens = str(new_config.get("trading_zone_sensitivity") or "balanced")
        self.trading_zone_sensitivity = raw_sens if raw_sens in ("tight", "balanced", "wide") else "balanced"
        updates.append(f"Trading Zone Sensitivity: {self.trading_zone_sensitivity}")
        tz_reset_needed = True

    if "trading_zone_atr_multiplier" in new_config and new_config["trading_zone_atr_multiplier"] != getattr(self, "trading_zone_atr_multiplier", 0.45):
        self.trading_zone_atr_multiplier = max(0.15, min(2.0, float(new_config.get("trading_zone_atr_multiplier") or 0.45)))
        updates.append(f"Trading Zone ATRx: {self.trading_zone_atr_multiplier}")
        tz_reset_needed = True

    if "trading_zone_min_confidence" in new_config and new_config["trading_zone_min_confidence"] != getattr(self, "trading_zone_min_confidence", 62):
        self.trading_zone_min_confidence = max(20, min(99, int(new_config.get("trading_zone_min_confidence") or 62)))
        updates.append(f"Trading Zone Min Conf: {self.trading_zone_min_confidence}%")

    if "trading_zone_enable_fakeout" in new_config and new_config["trading_zone_enable_fakeout"] != getattr(self, "trading_zone_enable_fakeout", True):
        self.trading_zone_enable_fakeout = bool(new_config.get("trading_zone_enable_fakeout", True))
        updates.append(f"Trading Zone Fakeouts: {'ON' if self.trading_zone_enable_fakeout else 'OFF'}")

    if "trading_zone_confirm_on_close" in new_config and bool(new_config["trading_zone_confirm_on_close"]) != getattr(self, "trading_zone_confirm_on_close", True):
        self.trading_zone_confirm_on_close = bool(new_config.get("trading_zone_confirm_on_close", True))
        updates.append(f"Trading Zone Close-Confirm: {'ON' if self.trading_zone_confirm_on_close else 'OFF'}")
        tz_reset_needed = True

    if "trading_zone_use_live_force" in new_config and bool(new_config["trading_zone_use_live_force"]) != getattr(self, "trading_zone_use_live_force", True):
        self.trading_zone_use_live_force = bool(new_config.get("trading_zone_use_live_force", True))
        updates.append(f"Trading Zone Live Flow Force: {'ON' if self.trading_zone_use_live_force else 'OFF'}")

    if "trading_zone_early_ignition" in new_config and bool(new_config["trading_zone_early_ignition"]) != getattr(self, "trading_zone_early_ignition", False):
        self.trading_zone_early_ignition = bool(new_config.get("trading_zone_early_ignition", False))
        updates.append(f"Trading Zone Early Ignition: {'ON' if self.trading_zone_early_ignition else 'OFF'}")

    if "trading_zone_use_sl_clusters" in new_config and bool(new_config["trading_zone_use_sl_clusters"]) != getattr(self, "trading_zone_use_sl_clusters", True):
        self.trading_zone_use_sl_clusters = bool(new_config.get("trading_zone_use_sl_clusters", True))
        updates.append(f"Trading Zone Est. SL Clusters: {'ON' if self.trading_zone_use_sl_clusters else 'OFF'}")

    if "trading_zone_anti_stop_hunt_sl" in new_config and bool(new_config["trading_zone_anti_stop_hunt_sl"]) != getattr(self, "trading_zone_anti_stop_hunt_sl", True):
        self.trading_zone_anti_stop_hunt_sl = bool(new_config.get("trading_zone_anti_stop_hunt_sl", True))
        updates.append(f"Trading Zone Anti-Stop-Hunt SL: {'ON' if self.trading_zone_anti_stop_hunt_sl else 'OFF'}")

    if "trading_zone_footprint_confirm" in new_config and bool(new_config["trading_zone_footprint_confirm"]) != getattr(self, "trading_zone_footprint_confirm", True):
        self.trading_zone_footprint_confirm = bool(new_config.get("trading_zone_footprint_confirm", True))
        updates.append(f"Trading Zone Footprint X-Ray Confirm: {'ON' if self.trading_zone_footprint_confirm else 'OFF'}")

    if "trading_zone_spike_veto" in new_config and bool(new_config["trading_zone_spike_veto"]) != getattr(self, "trading_zone_spike_veto", True):
        self.trading_zone_spike_veto = bool(new_config.get("trading_zone_spike_veto", True))
        updates.append(f"Trading Zone Spike Hazard Veto: {'ON' if self.trading_zone_spike_veto else 'OFF'}")

    if "trading_zone_spike_veto_threshold" in new_config and new_config["trading_zone_spike_veto_threshold"] != getattr(self, "trading_zone_spike_veto_threshold", 72):
        self.trading_zone_spike_veto_threshold = max(45, min(95, int(new_config.get("trading_zone_spike_veto_threshold") or 72)))
        updates.append(f"Trading Zone Spike Veto Threshold: {self.trading_zone_spike_veto_threshold}%")

    def _start_tz_listener_serialized(bot_obj, prev_task):
        listener = getattr(bot_obj, "trading_zone_listener", None)
        if not listener:
            return None
        listener.tracker = bot_obj.trading_zone_tracker

        async def _runner():
            if prev_task is not None and not prev_task.done():
                prev_task.cancel()
                try:
                    await prev_task
                except BaseException:
                    pass
            if getattr(bot_obj, "enable_trading_zone", False) and getattr(bot_obj, "running", False):
                await listener.start()

        return _spawn_if_running(bot_obj, _runner())

    tz_just_enabled = False
    if "enable_trading_zone" in new_config and new_config["enable_trading_zone"] != getattr(self, "enable_trading_zone", False):
        self.enable_trading_zone = bool(new_config.get("enable_trading_zone", False))
        updates.append(f"Auto Trading Zone Strategy: {'ON' if self.enable_trading_zone else 'OFF'}")
        if self.enable_trading_zone:
            tz_just_enabled = True
            if not getattr(self, "trading_zone_tracker", None):
                self.trading_zone_tracker = TradingZoneTracker(
                    timeframe=getattr(self, "trading_zone_timeframe", "15m"),
                    lookback=getattr(self, "trading_zone_lookback", 80),
                    sensitivity=getattr(self, "trading_zone_sensitivity", "balanced"),
                    atr_multiplier=getattr(self, "trading_zone_atr_multiplier", 0.45),
                    min_confidence=getattr(self, "trading_zone_min_confidence", 62),
                    enable_fakeout_reversals=getattr(self, "trading_zone_enable_fakeout", True),
                    confirm_on_close=getattr(self, "trading_zone_confirm_on_close", True),
                    use_live_force=getattr(self, "trading_zone_use_live_force", True),
                    enable_early_ignition=getattr(self, "trading_zone_early_ignition", False),
                    use_sl_clusters=getattr(self, "trading_zone_use_sl_clusters", True),
                    anti_stop_hunt_sl=getattr(self, "trading_zone_anti_stop_hunt_sl", True),
                    use_footprint_confirm=getattr(self, "trading_zone_footprint_confirm", True),
                    enable_spike_veto=getattr(self, "trading_zone_spike_veto", True),
                    spike_veto_threshold=getattr(self, "trading_zone_spike_veto_threshold", 72),
                )
            else:
                self.trading_zone_tracker.update_config(
                    timeframe=getattr(self, "trading_zone_timeframe", "15m"),
                    lookback=getattr(self, "trading_zone_lookback", 80),
                    sensitivity=getattr(self, "trading_zone_sensitivity", "balanced"),
                    atr_multiplier=getattr(self, "trading_zone_atr_multiplier", 0.45),
                    min_confidence=getattr(self, "trading_zone_min_confidence", 62),
                    enable_fakeout_reversals=getattr(self, "trading_zone_enable_fakeout", True),
                    confirm_on_close=getattr(self, "trading_zone_confirm_on_close", True),
                    use_live_force=getattr(self, "trading_zone_use_live_force", True),
                    enable_early_ignition=getattr(self, "trading_zone_early_ignition", False),
                    use_sl_clusters=getattr(self, "trading_zone_use_sl_clusters", True),
                    anti_stop_hunt_sl=getattr(self, "trading_zone_anti_stop_hunt_sl", True),
                    use_footprint_confirm=getattr(self, "trading_zone_footprint_confirm", True),
                    enable_spike_veto=getattr(self, "trading_zone_spike_veto", True),
                    spike_veto_threshold=getattr(self, "trading_zone_spike_veto_threshold", 72),
                    reset=True,
                )
            old_task = getattr(self, "_trading_zone_task", None)
            self._trading_zone_task = _start_tz_listener_serialized(self, old_task)
        else:
            # Synchronously signal stop + cancel task so rapid OFF -> ON never races with a deferred stop()
            listener = getattr(self, "trading_zone_listener", None)
            if listener is not None:
                listener.running = False
                listener.trigger_refresh()
            old_task = getattr(self, "_trading_zone_task", None)
            if old_task is not None and not old_task.done():
                old_task.cancel()
            self._trading_zone_task = None

    if not tz_just_enabled and getattr(self, "trading_zone_tracker", None):
        self.trading_zone_tracker.update_config(
            timeframe=getattr(self, "trading_zone_timeframe", "15m"),
            lookback=getattr(self, "trading_zone_lookback", 80),
            sensitivity=getattr(self, "trading_zone_sensitivity", "balanced"),
            atr_multiplier=getattr(self, "trading_zone_atr_multiplier", 0.45),
            min_confidence=getattr(self, "trading_zone_min_confidence", 62),
            enable_fakeout_reversals=getattr(self, "trading_zone_enable_fakeout", True),
            confirm_on_close=getattr(self, "trading_zone_confirm_on_close", True),
            use_live_force=getattr(self, "trading_zone_use_live_force", True),
            enable_early_ignition=getattr(self, "trading_zone_early_ignition", False),
            use_sl_clusters=getattr(self, "trading_zone_use_sl_clusters", True),
            anti_stop_hunt_sl=getattr(self, "trading_zone_anti_stop_hunt_sl", True),
            use_footprint_confirm=getattr(self, "trading_zone_footprint_confirm", True),
            enable_spike_veto=getattr(self, "trading_zone_spike_veto", True),
            spike_veto_threshold=getattr(self, "trading_zone_spike_veto_threshold", 72),
            reset=tz_reset_needed,
        )
        if getattr(self, "enable_trading_zone", False):
            cur_task = getattr(self, "_trading_zone_task", None)
            if cur_task is None or cur_task.done():
                self._trading_zone_task = _start_tz_listener_serialized(self, None)
            elif tz_reset_needed and getattr(self, "trading_zone_listener", None):
                self.trading_zone_listener.trigger_refresh()

    if "auto_fibo_timeframe" in new_config and new_config["auto_fibo_timeframe"] != getattr(self, "auto_fibo_timeframe", "5m"):
        self.auto_fibo_timeframe = new_config.get("auto_fibo_timeframe", "5m")
        updates.append(f"Auto-Fibo Timeframe: {self.auto_fibo_timeframe}")
        
    if "auto_fibo_lookback" in new_config and new_config["auto_fibo_lookback"] != getattr(self, "auto_fibo_lookback", 30):
        self.auto_fibo_lookback = new_config.get("auto_fibo_lookback", 30)
        updates.append(f"Auto-Fibo Lookback: {self.auto_fibo_lookback}")
        
    # --- VWAP SD Config Updates ---
    if "enable_vwap_sd_snipe" in new_config and new_config["enable_vwap_sd_snipe"] != getattr(self, "enable_vwap_sd_snipe", False):
        self.enable_vwap_sd_snipe = new_config.get("enable_vwap_sd_snipe", False)
        updates.append(f"VWAP SD Snipe: {'ON' if self.enable_vwap_sd_snipe else 'OFF'}")
        
        if self.enable_vwap_sd_snipe:
            if not getattr(self, "vwap_sd_tracker", None):
                self.vwap_sd_tracker = VWAPSDTracker(
                    anchor=getattr(self, "vwap_sd_anchor", "Daily"),
                    mult3=getattr(self, "vwap_sd_multiplier", 3.0)
                )
            if not getattr(self, "vwap_sd_listener", None):
                self.vwap_sd_listener = VWAPSDStandaloneListener(self)
            if not getattr(self, '_vwap_sd_task', None) or self._vwap_sd_task.done():
                self._vwap_sd_task = _spawn_if_running(self, self.vwap_sd_listener.start())
        else:
            if getattr(self, 'vwap_sd_listener', None) and getattr(self.vwap_sd_listener, 'running', False):
                self.vwap_sd_listener.running = False
            if getattr(self, '_vwap_sd_task', None) and not self._vwap_sd_task.done():
                self._vwap_sd_task.cancel()
            self._vwap_sd_task = None

    if "vwap_sd_anchor" in new_config and new_config["vwap_sd_anchor"] != getattr(self, "vwap_sd_anchor", "Daily"):
        self.vwap_sd_anchor = new_config.get("vwap_sd_anchor", "Daily")
        updates.append(f"VWAP SD Anchor: {self.vwap_sd_anchor}")
        if getattr(self, "vwap_sd_tracker", None):
            self.vwap_sd_tracker.anchor = self.vwap_sd_anchor

    if "vwap_sd_multiplier" in new_config and new_config["vwap_sd_multiplier"] != getattr(self, "vwap_sd_multiplier", 3.0):
        self.vwap_sd_multiplier = new_config.get("vwap_sd_multiplier", 3.0)
        updates.append(f"VWAP SD Multiplier: {self.vwap_sd_multiplier}")
        if getattr(self, "vwap_sd_tracker", None):
            self.vwap_sd_tracker.mult3 = self.vwap_sd_multiplier

    if "vwap_sd_min_wall" in new_config and new_config["vwap_sd_min_wall"] != getattr(self, "vwap_sd_min_wall", 500000.0):
        self.vwap_sd_min_wall = new_config.get("vwap_sd_min_wall", 500000.0)
        updates.append(f"VWAP SD Min Wall: {self.vwap_sd_min_wall}")

    # Update internal config dictionary
    self.config.update(new_config)
    
    if ("enable_zero_tolerance" in new_config or "zero_tolerance_ticks" in new_config) and getattr(self, "zero_tolerance_tracker", None) is not None:
        new_enable = new_config.get("enable_zero_tolerance", getattr(self.zero_tolerance_tracker, "enable_zero_tolerance", False))
        new_ticks = new_config.get("zero_tolerance_ticks", getattr(self.zero_tolerance_tracker, "zero_tolerance_ticks", 0))
        if new_enable != getattr(self.zero_tolerance_tracker, "enable_zero_tolerance", False) or new_ticks != getattr(self.zero_tolerance_tracker, "zero_tolerance_ticks", 0):
            updates.append(f"Zero Tolerance: {'ON' if new_enable else 'OFF'} ({new_ticks} Ticks)")
            self.zero_tolerance_tracker.update_params(new_enable, new_ticks)
    

    # --- Live Auto-Stop Config Update ---
    if hasattr(self, 'auto_stop_manager') and self.auto_stop_manager:
        if "enable_breakeven_stop" in new_config and new_config["enable_breakeven_stop"] != self.auto_stop_manager.enable_breakeven_stop:
            old_val = "ON" if self.auto_stop_manager.enable_breakeven_stop else "OFF"
            new_val = "ON" if new_config["enable_breakeven_stop"] else "OFF"
            self.auto_stop_manager.enable_breakeven_stop = new_config["enable_breakeven_stop"]
            updates.append(f"Break-even Protection: {old_val} -> {new_val}")
            
        if "global_tp_target" in new_config and new_config["global_tp_target"] != self.auto_stop_manager.global_tp_target:
            updates.append(f"Global TP Target: ${self.auto_stop_manager.global_tp_target} -> ${new_config['global_tp_target']}")
            self.auto_stop_manager.global_tp_target = float(new_config["global_tp_target"])


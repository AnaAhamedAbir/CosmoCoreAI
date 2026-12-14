import React, { useState } from 'react';
import toast from 'react-hot-toast';
import {
  ArrowDownRight,
  ArrowUpRight,
  BellPlus,
  Bot,
  Clock,
  Crosshair,
  Loader2,
  Lock,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { sentinelService, extractApiError } from '@/services/sentinelService';
import { TradeSetup, formatAdaptivePrice } from './useTechnicalIndicators';

interface TacticalSetupCardProps {
  setup: TradeSetup | null;
  symbol: string;
  exchange?: string;
  isPro: boolean;
  onSendToManualTrade?: (price: number, side: 'buy' | 'sell') => void;
  onSyncToWallHunter?: () => void;
}

export const TacticalSetupCard: React.FC<TacticalSetupCardProps> = ({
  setup,
  symbol,
  exchange = 'binance',
  isPro,
  onSendToManualTrade,
  onSyncToWallHunter,
}) => {
  const [isArmingAlert, setIsArmingAlert] = useState(false);

  if (!setup || !Number.isFinite(setup.current_price) || setup.current_price <= 0) return null;

  const isLong = setup.bias === 'LONG';
  const isShort = setup.bias === 'SHORT';
  const confidencePct = Math.max(0, Math.min(100, Math.round(setup.confidence || 0)));

  const biasBadgeClass = isLong
    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
    : isShort
      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
      : 'bg-amber-500/20 text-amber-300 border-amber-500/40';

  const cardAccentBorder = isLong
    ? 'border-emerald-500/25'
    : isShort
      ? 'border-rose-500/25'
      : 'border-amber-500/25';

  const handleSendToTrade = () => {
    if (!isPro) {
      toast('Upgrade to Pro to send Tactical Setups directly to Manual Trade', { icon: '🔒' });
      return;
    }
    const entryMid =
      setup.entry_low > 0 && setup.entry_high > 0
        ? (setup.entry_low + setup.entry_high) / 2
        : setup.current_price;
    const side: 'buy' | 'sell' = isShort ? 'sell' : 'buy';

    if (onSendToManualTrade) {
      onSendToManualTrade(entryMid, side);
      toast.success(
        `Sent ${side.toUpperCase()} setup @ ${formatAdaptivePrice(entryMid)} to Manual Trade`
      );
    } else {
      toast('Manual Trade panel is not connected in this view.', { icon: 'ℹ️' });
    }
  };

  const handleSyncWallBot = () => {
    if (!isPro) {
      toast('Upgrade to Pro to sync Tactical Setups with WallHunter Bot', { icon: '🔒' });
      return;
    }
    if (onSyncToWallHunter) {
      onSyncToWallHunter();
      toast.success(`Synced ${symbol.toUpperCase()} tactical levels to WallHunter`);
    } else {
      toast('WallHunter sync is not connected in this view.', { icon: 'ℹ️' });
    }
  };

  const handleArmAlert = async () => {
    if (!isPro) {
      toast('Upgrade to Pro to arm 1-click Sentinel tactical alerts', { icon: '🔒' });
      return;
    }
    if (isArmingAlert) return;

    setIsArmingAlert(true);
    try {
      const rawSym = symbol.split(':')[0].replace('/', '').replace('-', '').toUpperCase();
      const isFutures = symbol.includes(':');
      const targetPrice = isLong
        ? setup.entry_low > 0
          ? setup.entry_low
          : setup.current_price
        : isShort
          ? setup.entry_high > 0
            ? setup.entry_high
            : setup.current_price
          : setup.key_resistance > 0
            ? setup.key_resistance
            : setup.current_price;

      const triggerType =
        setup.current_price > 0 && targetPrice < setup.current_price
          ? 'price_below'
          : 'price_above';

      await sentinelService.createAlert({
        symbol: rawSym,
        market: isFutures ? 'futures' : 'spot',
        exchange: (exchange || 'binance').toLowerCase(),
        trigger_type: triggerType,
        params: { threshold: targetPrice },
        frequency: 'once',
        cooldown_minutes: 15,
        channels: ['in_app'],
        note: `TA Pro ${setup.bias} Setup | Entry ${formatAdaptivePrice(setup.entry_low)}–${formatAdaptivePrice(setup.entry_high)} | SL ${formatAdaptivePrice(setup.stop_loss)} | TP1 ${formatAdaptivePrice(setup.tp1)}`,
      });

      toast.success(
        `Sentinel Alert armed for ${rawSym} @ ${formatAdaptivePrice(targetPrice)} (${setup.bias})`
      );
    } catch (err: any) {
      toast.error(extractApiError(err, 'Failed to arm Sentinel alert — please check your plan or sign in.'));
    } finally {
      setIsArmingAlert(false);
    }
  };

  return (
    <div
      className={`mb-4 rounded-xl border ${cardAccentBorder} bg-slate-900/60 p-3.5 shadow-lg relative overflow-hidden`}
    >
      {/* Top Row: Title + Bias Badge + Confidence */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <div className="p-1 rounded-md bg-teal-500/15 border border-teal-500/30 text-teal-400">
            <Crosshair className="w-3.5 h-3.5" />
          </div>
          <span className="text-[11px] font-black uppercase tracking-widest text-slate-200">
            Tactical Trade Setup
          </span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10.5px] font-black uppercase tracking-wider ${biasBadgeClass}`}
          >
            {isLong ? (
              <ArrowUpRight className="w-3 h-3" />
            ) : isShort ? (
              <ArrowDownRight className="w-3 h-3" />
            ) : (
              <Clock className="w-3 h-3" />
            )}
            {setup.bias}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-semibold text-slate-400 uppercase">Confidence</span>
            <div className="w-14 h-1.5 rounded-full bg-slate-800 overflow-hidden border border-white/10">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  confidencePct >= 70
                    ? 'bg-emerald-400'
                    : confidencePct >= 45
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                }`}
                style={{ width: `${confidencePct}%` }}
              />
            </div>
            <span className="text-[11px] font-mono font-bold text-slate-200">{confidencePct}%</span>
          </div>
        </div>
      </div>

      {/* Primary Levels Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2.5">
        {/* Entry Zone */}
        <div className="rounded-lg bg-slate-800/60 border border-white/10 p-2">
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-slate-400 mb-0.5">
            Entry Zone
          </div>
          <div className="text-[11.5px] font-mono font-bold text-cyan-300 tabular-nums leading-tight">
            {formatAdaptivePrice(setup.entry_low)}
          </div>
          <div className="text-[10px] font-mono text-slate-400 tabular-nums">
            to {formatAdaptivePrice(setup.entry_high)}
          </div>
        </div>

        {/* Stop-Loss */}
        <div className="rounded-lg bg-rose-500/[0.07] border border-rose-500/25 p-2">
          <div className="text-[9.5px] font-bold uppercase tracking-wider text-rose-400 mb-0.5">
            Stop-Loss
          </div>
          <div className="text-[12px] font-mono font-bold text-rose-300 tabular-nums">
            {formatAdaptivePrice(setup.stop_loss)}
          </div>
          <div className="text-[9.5px] font-mono text-slate-400">
            ATR {formatAdaptivePrice(setup.atr)}
          </div>
        </div>

        {/* TP1 */}
        <div className="rounded-lg bg-emerald-500/[0.07] border border-emerald-500/25 p-2">
          <div className="flex items-center justify-between gap-1 mb-0.5">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-emerald-400">
              TP 1
            </span>
            <span className="px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-mono font-bold">
              {Number.isFinite(setup.rr1) ? `${setup.rr1.toFixed(1)}R` : '—'}
            </span>
          </div>
          <div className="text-[12px] font-mono font-bold text-emerald-300 tabular-nums">
            {formatAdaptivePrice(setup.tp1)}
          </div>
          <div className="text-[9.5px] text-slate-400">Primary Target</div>
        </div>

        {/* TP2 */}
        <div className="rounded-lg bg-teal-500/[0.07] border border-teal-500/25 p-2">
          <div className="flex items-center justify-between gap-1 mb-0.5">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-teal-400">
              TP 2
            </span>
            <span className="px-1 py-0.2 rounded bg-teal-500/20 text-teal-300 text-[9px] font-mono font-bold">
              {Number.isFinite(setup.rr2) ? `${setup.rr2.toFixed(1)}R` : '—'}
            </span>
          </div>
          <div className="text-[12px] font-mono font-bold text-teal-300 tabular-nums">
            {formatAdaptivePrice(setup.tp2)}
          </div>
          <div className="text-[9.5px] text-slate-400">Extended Target</div>
        </div>
      </div>

      {/* Key Support / Resistance / Invalidation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-white/[0.07] text-[10.5px] font-mono mb-3">
        <div className="flex items-center gap-1.5">
          <span className="text-slate-400 font-sans font-semibold text-[10px]">Support:</span>
          <span className="text-emerald-400 font-bold tabular-nums">
            {formatAdaptivePrice(setup.key_support)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-slate-400 font-sans font-semibold text-[10px]">Resistance:</span>
          <span className="text-rose-400 font-bold tabular-nums">
            {formatAdaptivePrice(setup.key_resistance)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <ShieldAlert className="w-3 h-3 text-amber-400 shrink-0" />
          <span className="text-slate-400 font-sans font-semibold text-[10px]">Invalidation:</span>
          <span className="text-amber-300 font-bold tabular-nums">
            {formatAdaptivePrice(setup.invalidation)}
          </span>
        </div>
      </div>

      {/* 3 Sleek 1-Click Action Buttons */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={handleSendToTrade}
          className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
            isPro
              ? isShort
                ? 'bg-rose-600 hover:bg-rose-500 border-rose-400/40 text-white shadow-sm'
                : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/40 text-white shadow-sm'
              : 'bg-slate-800/80 hover:bg-slate-800 border-white/10 text-slate-400'
          }`}
          title={isPro ? 'Pre-fill Manual Trade order ticket with this entry' : 'Pro feature — click for details'}
        >
          {isPro ? <Send className="w-3 h-3 shrink-0" /> : <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
          <span className="truncate">Send to Trade</span>
        </button>

        <button
          type="button"
          onClick={handleSyncWallBot}
          className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer border ${
            isPro
              ? 'bg-indigo-600 hover:bg-indigo-500 border-indigo-400/40 text-white shadow-sm'
              : 'bg-slate-800/80 hover:bg-slate-800 border-white/10 text-slate-400'
          }`}
          title={isPro ? 'Open & sync WallHunter Bot for this symbol' : 'Pro feature — click for details'}
        >
          {isPro ? <Bot className="w-3 h-3 shrink-0" /> : <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
          <span className="truncate">Sync WallBot</span>
        </button>

        <button
          type="button"
          onClick={() => void handleArmAlert()}
          disabled={isArmingAlert}
          className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer border disabled:opacity-60 ${
            isPro
              ? 'bg-teal-600 hover:bg-teal-500 border-teal-400/40 text-white shadow-sm'
              : 'bg-slate-800/80 hover:bg-slate-800 border-white/10 text-slate-400'
          }`}
          title={isPro ? 'Arm instant Sentinel alert at entry trigger price' : 'Pro feature — click for details'}
        >
          {isArmingAlert ? (
            <Loader2 className="w-3 h-3 animate-spin shrink-0" />
          ) : isPro ? (
            <BellPlus className="w-3 h-3 shrink-0" />
          ) : (
            <Lock className="w-3 h-3 text-amber-400 shrink-0" />
          )}
          <span className="truncate">{isArmingAlert ? 'Arming...' : 'Arm Alert'}</span>
        </button>
      </div>
    </div>
  );
};

import React from 'react';
import { Layers, Plus, Trash2, AlertTriangle, Rocket } from 'lucide-react';
import { roundToPriceScale } from '@/utils/liquidityWallMagnet';

export interface TpLadderTier {
  id: string;
  label: string;
  mode: 'percentage' | 'absolute';
  value: string;
  pctShare: number;
}

export const DEFAULT_TP_LADDER: TpLadderTier[] = [
  { id: 'tp1', label: 'TP1', mode: 'percentage', value: '1.0', pctShare: 50 },
  { id: 'tp2', label: 'TP2', mode: 'percentage', value: '2.0', pctShare: 30 },
  { id: 'tp3', label: 'TP3', mode: 'percentage', value: '3.5', pctShare: 20 },
];

export function resolveLadderTierPrice(
  tier: TpLadderTier,
  entryPrice: number,
  side: 'Buy' | 'Sell'
): number {
  const num = Number(tier.value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (tier.mode === 'absolute') return num;
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) return 0;
  const raw =
    side === 'Buy'
      ? entryPrice * (1 + num / 100)
      : entryPrice * (1 - num / 100);
  return raw > 0 ? roundToPriceScale(raw, entryPrice) : 0;
}

interface MultiTpLadderPanelProps {
  enabled: boolean;
  onToggleEnabled: () => void;
  tiers: TpLadderTier[];
  onChangeTiers: React.Dispatch<React.SetStateAction<TpLadderTier[]>>;
  entryPrice: number;
  baseAmount: number;
  side: 'Buy' | 'Sell';
  formatDisplayPrice: (val: number | undefined | null) => string;
  canDeployToActivePosition?: boolean;
  isDeployingLadder?: boolean;
  onDeployLadderToPosition?: () => void;
}

const SPLIT_PRESETS: Array<{ label: string; shares: number[]; pcts: string[] }> = [
  { label: '50/30/20', shares: [50, 30, 20], pcts: ['1.0', '2.0', '3.5'] },
  { label: '40/40/20', shares: [40, 40, 20], pcts: ['1.2', '2.5', '4.5'] },
  { label: '50/50', shares: [50, 50], pcts: ['1.2', '2.8'] },
];

const MIN_RECOMMENDED_NOTIONAL_USD = 6;

export const MultiTpLadderPanel: React.FC<MultiTpLadderPanelProps> = ({
  enabled,
  onToggleEnabled,
  tiers,
  onChangeTiers,
  entryPrice,
  baseAmount,
  side,
  formatDisplayPrice,
  canDeployToActivePosition = false,
  isDeployingLadder = false,
  onDeployLadderToPosition,
}) => {
  const totalShare = tiers.reduce((acc, t) => acc + (Number(t.pctShare) || 0), 0);
  const shareInvalid = Math.abs(totalShare - 100) > 0.5;

  const computedRows = tiers.map((tier) => {
    const px = resolveLadderTierPrice(tier, entryPrice, side);
    const sliceQty = baseAmount > 0 ? baseAmount * (tier.pctShare / 100) : 0;
    const sliceNotional = px > 0 && sliceQty > 0 ? px * sliceQty : 0;
    const estProfitUsd =
      px > 0 && entryPrice > 0 && sliceQty > 0
        ? (side === 'Buy' ? px - entryPrice : entryPrice - px) * sliceQty
        : 0;
    const belowMinNotional = sliceNotional > 0 && sliceNotional < MIN_RECOMMENDED_NOTIONAL_USD;
    return { tier, px, sliceQty, sliceNotional, estProfitUsd, belowMinNotional };
  });

  const totalEstProfit = computedRows.reduce((acc, r) => acc + r.estProfitUsd, 0);
  const anyMinNotionalWarn = computedRows.some((r) => r.belowMinNotional);

  const applyPreset = (preset: (typeof SPLIT_PRESETS)[number]) => {
    onChangeTiers(
      preset.shares.map((share, idx) => ({
        id: `tp${idx + 1}`,
        label: `TP${idx + 1}`,
        mode: 'percentage',
        value: preset.pcts[idx] || String((idx + 1) * 1.5),
        pctShare: share,
      }))
    );
  };

  const updateTier = (id: string, patch: Partial<TpLadderTier>) => {
    onChangeTiers((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const addTier = () => {
    if (tiers.length >= 4) return;
    const nextIdx = tiers.length + 1;
    onChangeTiers((prev) => [
      ...prev,
      {
        id: `tp${Date.now().toString().slice(-4)}`,
        label: `TP${nextIdx}`,
        mode: 'percentage',
        value: String(nextIdx * 1.5),
        pctShare: 0,
      },
    ]);
  };

  const removeTier = (id: string) => {
    if (tiers.length <= 2) return;
    onChangeTiers((prev) => {
      const remaining = prev.filter((t) => t.id !== id);
      return remaining.map((t, i) => ({ ...t, label: `TP${i + 1}` }));
    });
  };

  return (
    <div
      className={`rounded-xl border p-2.5 space-y-2 transition-all ${
        enabled
          ? 'bg-emerald-950/20 border-emerald-500/40'
          : 'bg-[#050811]/70 border-white/10'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleEnabled}
          className="flex items-center gap-1.5 cursor-pointer"
          title="Split your Take-Profit across multiple draggable chart targets (TP1, TP2, TP3)"
        >
          <span
            className={`w-3.5 h-3.5 rounded flex items-center justify-center border text-[9px] font-black transition-colors ${
              enabled
                ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                : 'bg-black/40 border-white/20 text-transparent'
            }`}
          >
            ✓
          </span>
          <Layers className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-[11px] font-black uppercase tracking-wide text-emerald-300">
            Multi-TP Ladder
          </span>
          <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 border border-emerald-400/30 text-[9px] font-mono font-bold text-emerald-200">
            TP1–TP{tiers.length}
          </span>
        </button>

        {enabled && (
          <div className="flex items-center gap-1">
            {SPLIT_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p)}
                className="px-1.5 py-0.5 rounded bg-black/50 hover:bg-emerald-500/20 border border-white/10 hover:border-emerald-400/50 text-[9px] font-mono font-bold text-gray-300 hover:text-emerald-200 cursor-pointer transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {enabled && (
        <>
          <div className="space-y-1.5">
            {computedRows.map(({ tier, px, estProfitUsd, belowMinNotional }) => (
              <div
                key={tier.id}
                className={`grid grid-cols-[34px_1fr_54px_auto] items-center gap-1.5 p-1.5 rounded-lg border ${
                  belowMinNotional
                    ? 'bg-amber-950/25 border-amber-500/40'
                    : 'bg-[#050811]/90 border-white/10'
                }`}
              >
                <span className="text-[10px] font-mono font-black text-emerald-300 text-center">
                  {tier.label}
                </span>

                <div className="flex items-center gap-1 min-w-0">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="number"
                      step="any"
                      value={tier.value}
                      onChange={(e) => updateTier(tier.id, { value: e.target.value })}
                      className="w-full bg-black/60 border border-white/15 focus:border-emerald-400 rounded px-1.5 py-0.5 pr-5 text-[11px] font-mono font-bold text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateTier(tier.id, {
                          mode: tier.mode === 'percentage' ? 'absolute' : 'percentage',
                          value:
                            tier.mode === 'percentage' && px > 0
                              ? String(px)
                              : '1.5',
                        })
                      }
                      title="Toggle between % offset and exact target price"
                      className="absolute right-1 top-1/2 -translate-y-1/2 text-[9px] font-mono font-black text-emerald-400 hover:text-emerald-200 cursor-pointer"
                    >
                      {tier.mode === 'percentage' ? '%' : '🎯'}
                    </button>
                  </div>
                </div>

                {/* Qty % Share */}
                <div className="relative">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    step={5}
                    value={tier.pctShare}
                    onChange={(e) =>
                      updateTier(tier.id, {
                        pctShare: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-full bg-black/60 border border-white/15 focus:border-cyan-400 rounded px-1.5 py-0.5 pr-4 text-[10.5px] font-mono font-bold text-cyan-200 text-right focus:outline-none"
                    title="Percentage of total position closed at this target"
                  />
                  <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[9px] font-mono text-cyan-400 pointer-events-none">
                    %
                  </span>
                </div>

                {/* Target Price + Profit + Remove */}
                <div className="flex items-center gap-1 justify-end">
                  <div className="text-right leading-tight">
                    <div className="text-[9.5px] font-mono font-bold text-slate-200">
                      {px > 0 ? `$${formatDisplayPrice(px)}` : '—'}
                    </div>
                    {estProfitUsd !== 0 && (
                      <div
                        className={`text-[8.5px] font-mono font-extrabold ${
                          estProfitUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {estProfitUsd >= 0 ? '+' : '-'}${Math.abs(estProfitUsd).toFixed(2)}
                      </div>
                    )}
                  </div>
                  {tiers.length > 2 && (
                    <button
                      type="button"
                      onClick={() => removeTier(tier.id)}
                      className="p-0.5 rounded text-gray-500 hover:text-rose-400 cursor-pointer"
                      title={`Remove ${tier.label}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Summary Row */}
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono pt-0.5">
            <div className="flex items-center gap-1.5">
              <span
                className={`px-1.5 py-0.5 rounded border font-bold ${
                  shareInvalid
                    ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                    : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                }`}
              >
                Split: {totalShare}%
              </span>
              {tiers.length < 4 && (
                <button
                  type="button"
                  onClick={addTier}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" />
                  <span>Add TP</span>
                </button>
              )}
            </div>

            {totalEstProfit > 0 && (
              <span className="font-extrabold text-emerald-300">
                Total: +${totalEstProfit.toFixed(2)}
              </span>
            )}
          </div>

          {anyMinNotionalWarn && (
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-amber-500/15 border border-amber-400/40 text-[9.5px] font-mono text-amber-200">
              <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
              <span>
                One or more TP slices are below ~${MIN_RECOMMENDED_NOTIONAL_USD} minNotional — backend will auto-merge tiny dust slices safely.
              </span>
            </div>
          )}

          {canDeployToActivePosition && onDeployLadderToPosition && (
            <button
              type="button"
              disabled={isDeployingLadder || shareInvalid}
              onClick={onDeployLadderToPosition}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-slate-950 font-mono text-[10.5px] font-black uppercase tracking-wider cursor-pointer transition-all disabled:opacity-50"
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>
                {isDeployingLadder
                  ? 'Deploying TP Ladder...'
                  : `Deploy ${tiers.length}-Step TP Ladder to Active Position`}
              </span>
            </button>
          )}
        </>
      )}
    </div>
  );
};

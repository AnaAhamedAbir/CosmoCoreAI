import React from 'react';
import { RefreshCw, ShieldCheck, Target, ShieldAlert, Scale, Check } from 'lucide-react';
import { FastPositionResponse, MlLivePreviewResponse } from '../../../services/manualTradeService';
import { TradePnlPreview } from '../../../utils/riskAndPnlCalculator';

interface HudLivePositionPnlChipProps {
  positionData: FastPositionResponse;
  effectiveCurrentPrice: number;
  hasActiveSoftwareSl: boolean;
  isBreakevenActivated: boolean;
  isMovingBe: boolean;
  onMoveToBreakeven: () => void;
}

export const HudLivePositionPnlChip: React.FC<HudLivePositionPnlChipProps> = ({
  positionData,
  effectiveCurrentPrice,
  hasActiveSoftwareSl,
  isBreakevenActivated,
  isMovingBe,
  onMoveToBreakeven,
}) => {
  const sideLower = String(positionData.side || '').toLowerCase();
  const isLong = sideLower === 'long';
  const entry = Number(positionData.entry_price || 0);
  const refPx = effectiveCurrentPrice > 0 ? effectiveCurrentPrice : Number(positionData.mark_price || 0);

  let liveUsd = Number(positionData.unrealized_pnl || 0);
  let livePct = Number(positionData.pnl_pct || 0);

  if (entry > 0 && refPx > 0 && positionData.amount > 0) {
    const diff = isLong ? refPx - entry : entry - refPx;
    if (
      positionData.is_inverse &&
      positionData.contracts &&
      positionData.contracts > 0 &&
      positionData.contract_size &&
      positionData.contract_size > 0
    ) {
      const notionalUsd = positionData.contracts * positionData.contract_size;
      liveUsd = notionalUsd * (diff / entry);
    } else {
      liveUsd = diff * positionData.amount;
    }
    livePct = (diff / entry) * 100;
  } else if (positionData.is_inverse && refPx > 0 && liveUsd !== 0) {
    liveUsd = liveUsd * refPx;
  }

  const isInProfit = liveUsd > 0 || livePct > 0;
  const pnlText =
    entry > 0 || liveUsd !== 0
      ? `${liveUsd >= 0 ? '+' : '-'}$${Math.abs(liveUsd).toFixed(2)} (${livePct >= 0 ? '+' : ''}${livePct.toFixed(1)}%)`
      : '';

  return (
    <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto">
      <span
        className={`inline-flex items-center gap-1.5 text-[10px] px-2 py-[3px] rounded-md font-mono tabular-nums font-semibold leading-none border shrink-0 ${
          liveUsd >= 0
            ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
            : 'bg-rose-500/15 text-rose-200 border-rose-400/35'
        }`}
        title={`Active ${positionData.side.toUpperCase()} · Entry: $${entry || '?'} · Live: $${refPx || '?'}`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            isLong ? 'bg-emerald-400' : 'bg-rose-400'
          }`}
        />
        <span className="font-bold tracking-wide">{isLong ? 'LONG' : 'SHORT'}</span>
        {pnlText && <span className="font-bold">{pnlText}</span>}
      </span>

      {hasActiveSoftwareSl && (
        <button
          type="button"
          disabled={isMovingBe || !isInProfit || isBreakevenActivated}
          onClick={(e) => {
            e.stopPropagation();
            onMoveToBreakeven();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className={`inline-flex items-center gap-0.5 text-[9.5px] px-1.5 py-[3px] rounded-md font-mono font-bold border leading-none transition-all cursor-pointer ${
            isBreakevenActivated
              ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 cursor-default'
              : isInProfit
                ? 'bg-white/[0.06] hover:bg-emerald-500/25 border-white/[0.14] hover:border-emerald-400/50 text-slate-200 hover:text-emerald-100 active:scale-95'
                : 'bg-white/[0.02] border-white/[0.07] text-slate-500 opacity-50 cursor-not-allowed'
          }`}
          title={
            isBreakevenActivated
              ? 'Breakeven SL is already active'
              : isInProfit
                ? '1-Click Move SL to Entry + Fee Buffer (Risk-Free)'
                : 'Position must be in profit before moving SL to Breakeven'
          }
        >
          {isMovingBe ? (
            <RefreshCw className="w-2.5 h-2.5 animate-spin" />
          ) : isBreakevenActivated ? (
            <Check className="w-2.5 h-2.5 text-emerald-300" />
          ) : (
            <ShieldCheck className="w-2.5 h-2.5" />
          )}
          <span>BE</span>
        </button>
      )}
    </div>
  );
};

interface HudLiveAiMicroGaugeProps {
  preview: MlLivePreviewResponse | null;
  tradeSide: 'Buy' | 'Sell';
  bullishThreshold: number;
  bearishThreshold: number;
  compact?: boolean;
}

export const HudLiveAiMicroGauge: React.FC<HudLiveAiMicroGaugeProps> = ({
  preview,
  tradeSide,
  bullishThreshold,
  bearishThreshold,
  compact = true,
}) => {
  if (!preview || preview.status !== 'ok') return null;

  const isBuy = tradeSide === 'Buy';
  const dirProb = isBuy ? (preview.bullish_pct ?? 50) : (preview.bearish_pct ?? 50);
  const reqPct = (isBuy ? bullishThreshold : bearishThreshold) * 100;
  const ready = dirProb >= reqPct;
  const flowVal = isBuy ? preview.flow_bull_pct : preview.flow_bear_pct;
  const l2Val = isBuy ? preview.l2_bid_pct : preview.l2_ask_pct;

  return (
    <div
      className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border font-mono tabular-nums text-[10px] ${
        ready
          ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200'
          : 'bg-amber-950/25 border-amber-500/30 text-amber-200'
      }`}
      title={`Live Pre-Trade AI Score vs ${tradeSide.toUpperCase()} threshold (${reqPct.toFixed(0)}%)`}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            ready ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
          }`}
        />
        <span className="font-semibold">
          {isBuy ? 'Bull' : 'Bear'}:{' '}
          <strong className="text-slate-100">{dirProb.toFixed(1)}%</strong>
          <span className="text-slate-400"> / {reqPct.toFixed(0)}%</span>
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0 text-[9.5px]">
        {flowVal !== null && flowVal !== undefined && (
          <span className="px-1.5 py-[2px] rounded-md bg-black/35 border border-white/[0.08] text-slate-200 leading-none">
            Flow {flowVal.toFixed(0)}%
          </span>
        )}
        {!compact && l2Val !== null && l2Val !== undefined && (
          <span className="px-1.5 py-[2px] rounded-md bg-black/35 border border-white/[0.08] text-indigo-200 leading-none">
            L2 {l2Val.toFixed(0)}%
          </span>
        )}
        <span
          className={`px-1.5 py-[2px] rounded-md font-bold leading-none ${
            ready
              ? 'bg-emerald-500/20 border border-emerald-400/35 text-emerald-200'
              : 'bg-rose-500/20 border border-rose-400/35 text-rose-200'
          }`}
        >
          {ready ? 'GO' : 'WAIT'}
        </span>
      </div>
    </div>
  );
};

interface HudCompactPnlStripProps {
  preview: TradePnlPreview;
}

export const HudCompactPnlStrip: React.FC<HudCompactPnlStripProps> = ({ preview }) => {
  if (preview.notionalUsd <= 0 || (preview.estProfitUsd === null && preview.maxLossUsd === null)) {
    return null;
  }
  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-xl bg-white/[0.025] border border-white/[0.07] font-mono tabular-nums text-[10px]">
      <div className="flex items-center gap-3">
        {preview.estProfitUsd !== null && (
          <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
            <Target className="w-3 h-3 text-emerald-400 shrink-0" />
            <span>+${preview.estProfitUsd.toFixed(2)}</span>
          </span>
        )}
        {preview.maxLossUsd !== null && (
          <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
            <ShieldAlert className="w-3 h-3 text-rose-400 shrink-0" />
            <span>-${preview.maxLossUsd.toFixed(2)}</span>
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        {preview.riskRewardRatio !== null && (
          <span
            className={`inline-flex items-center gap-1 font-bold ${
              preview.isLowRR ? 'text-amber-300' : 'text-slate-200'
            }`}
          >
            <Scale className="w-2.5 h-2.5 text-slate-400 shrink-0" />
            <span>1:{preview.riskRewardRatio.toFixed(2)}</span>
          </span>
        )}
      </div>
    </div>
  );
};

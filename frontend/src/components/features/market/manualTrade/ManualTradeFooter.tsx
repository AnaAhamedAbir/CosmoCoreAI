import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, TrendingUp, TrendingDown, ShieldAlert, Zap, AlertTriangle, Target, MoveVertical } from 'lucide-react';
import { LivePnlAndRRBar } from '../RiskSizeAndPnlControls';
import type { ManualTradeController } from './useManualTradeModal';

const MotionDiv = motion.div as any;

export const ManualTradeFooter: React.FC<{ ctx: ManualTradeController }> = ({ ctx }) => {
  const {
    aiRejectNotice,
    currentBaseAmount,
    didOrderDragRef,
    effectiveOrderPrice,
    feeEstimatorEnabled,
    handleOrderPointerDown,
    handleTrade,
    isFutures,
    isLatencyGuarded,
    isLatencyWarning,
    isSubmitting,
    isTelegramConnected,
    latencyReasons,
    latencySeverity,
    orderType,
    setAiRejectNotice,
    slConfig,
    startLineDrag,
    tpConfig,
    tradeFeeBreakdown,
    tradePnlPreview,
    tradeSide,
  } = ctx;
  return (
    <div className="px-3 py-2 bg-[#050810]/95 border-t border-white/[0.08] shrink-0 space-y-2">
      {isLatencyWarning && (
        <div className="px-2.5 py-1.5 rounded-xl bg-rose-950/50 border border-rose-500/35 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-rose-200">
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            <strong className="text-rose-300 uppercase shrink-0">
              High Latency ({latencySeverity}):
            </strong>
            <span className="truncate">
              {latencyReasons.join(' · ') || 'Exchange / Network delay detected'}
            </span>
          </span>
          {isLatencyGuarded && (
            <span className="px-1.5 py-[2px] rounded bg-rose-600 text-white text-[9px] font-bold uppercase shrink-0">
              Entry Guard Active
            </span>
          )}
        </div>
      )}

      {/* Inline AI Trade Shield Rejection Card */}
      <AnimatePresence>
        {aiRejectNotice && (
          <MotionDiv
            initial={{ height: 0, opacity: 0, y: 6 }}
            animate={{ height: 'auto', opacity: 1, y: 0 }}
            exit={{ height: 0, opacity: 0, y: 6 }}
            className="overflow-hidden"
          >
            <div className="p-2.5 rounded-xl bg-amber-950/35 border border-amber-500/35 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    AI Shield Protected ({aiRejectNotice.side} Blocked)
                  </span>
                  <span className="text-[9.5px] text-slate-500 font-mono tabular-nums">
                    {aiRejectNotice.timestamp}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAiRejectNotice(null)}
                  className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-white/[0.08] transition-colors cursor-pointer"
                  title="Dismiss AI Shield Notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Score vs Threshold Progress Bar */}
              <div className="space-y-1.5 bg-[#050810]/85 p-2 rounded-lg border border-white/[0.08]">
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                  <span className="text-slate-300">
                    {aiRejectNotice.directionLabel}:{' '}
                    <strong className="text-amber-300 font-semibold">
                      {aiRejectNotice.calibratedProb.toFixed(1)}%
                    </strong>
                    {aiRejectNotice.rawProb !== null &&
                      aiRejectNotice.rawProb !== undefined &&
                      Math.abs(aiRejectNotice.rawProb - aiRejectNotice.calibratedProb) > 3 && (
                        <span className="text-[9px] text-slate-500 ml-1">
                          (Raw {aiRejectNotice.rawProb.toFixed(1)}%)
                        </span>
                      )}
                  </span>
                  <span className="text-slate-200 font-semibold">
                    Req ≥{aiRejectNotice.threshold.toFixed(0)}% · {aiRejectNotice.oppositeLabel}{' '}
                    {aiRejectNotice.oppositeProb.toFixed(1)}%
                  </span>
                </div>
                <div className="relative h-1.5 w-full bg-white/[0.08] rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      aiRejectNotice.side === 'BUY'
                        ? 'bg-gradient-to-r from-emerald-500 to-amber-400'
                        : 'bg-gradient-to-r from-rose-500 to-amber-400'
                    }`}
                    style={{
                      width: `${Math.min(100, Math.max(4, aiRejectNotice.calibratedProb))}%`,
                    }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-200"
                    style={{
                      left: `${Math.min(98, Math.max(2, aiRejectNotice.threshold))}%`,
                    }}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[9px] font-mono tabular-nums text-slate-300">
                  <span className="px-1.5 py-[2px] rounded bg-white/[0.04] border border-white/[0.08]">
                    Model: <strong className="text-slate-100">{aiRejectNotice.modelName}</strong>
                  </span>
                  {aiRejectNotice.flowPct !== null && aiRejectNotice.flowPct !== undefined && (
                    <span className="px-1.5 py-[2px] rounded bg-white/[0.04] border border-white/[0.08]">
                      {aiRejectNotice.flowLabel || 'Flow'}:{' '}
                      <strong className="text-slate-100">{aiRejectNotice.flowPct.toFixed(0)}%</strong>
                    </span>
                  )}
                  {aiRejectNotice.l2Pct !== null && aiRejectNotice.l2Pct !== undefined && (
                    <span className="px-1.5 py-[2px] rounded bg-white/[0.04] border border-white/[0.08]">
                      {aiRejectNotice.l2Label || 'L2'}:{' '}
                      <strong className="text-slate-100">{aiRejectNotice.l2Pct.toFixed(0)}%</strong>
                    </span>
                  )}
                  {aiRejectNotice.tpHitEst !== null && aiRejectNotice.tpHitEst !== undefined && (
                    <span className="px-1.5 py-[2px] rounded bg-white/[0.04] border border-white/[0.08]">
                      TP Hit Est:{' '}
                      <strong className="text-amber-300">{aiRejectNotice.tpHitEst.toFixed(0)}%</strong>
                    </span>
                  )}
                </div>
              </div>

              <div className="text-[10px] text-amber-200/90 leading-tight flex items-start gap-1.5 px-0.5">
                <Zap className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                <span>{aiRejectNotice.reason}</span>
              </div>
            </div>
          </MotionDiv>
        )}
      </AnimatePresence>

      {/* Live Dollar PnL, R:R & Maker Fee Savings Preview */}
      <LivePnlAndRRBar
        preview={tradePnlPreview}
        orderType={orderType}
        isFutures={isFutures}
        feeBreakdown={tradeFeeBreakdown}
        showFeeSummary={feeEstimatorEnabled}
      />

      {/* Primary Solid Institutional Execute + Drag-to-Chart CTA & Inline TP/SL Handles */}
      <div className="flex items-stretch gap-1.5">
        <button
          type="button"
          onPointerDown={(e) => {
            handleOrderPointerDown(e, tradeSide);
          }}
          onClick={(e) => {
            if (didOrderDragRef.current) {
              didOrderDragRef.current = false;
              return;
            }
            handleTrade(tradeSide);
          }}
          style={{ touchAction: 'none' }}
          disabled={isSubmitting}
          className={`flex-1 min-w-0 py-2 px-3 rounded-xl font-semibold flex items-center justify-between transition-all active:scale-[0.99] disabled:opacity-50 group border cursor-grab active:cursor-grabbing select-none shadow-md ${
            tradeSide === 'Buy'
              ? 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/50 text-white shadow-emerald-950/40'
              : 'bg-rose-600 hover:bg-rose-500 border-rose-400/50 text-white shadow-rose-950/40'
          }`}
          title={`Click to execute ${orderType} ${tradeSide}, or Touch/Drag onto chart to place at price level`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {orderType === 'SmartPeg' ? (
              <Zap className="w-4 h-4 text-amber-200 fill-amber-200 group-hover:scale-105 transition-transform shrink-0" />
            ) : tradeSide === 'Buy' ? (
              <TrendingUp className="w-4 h-4 text-emerald-100 group-hover:-translate-y-0.5 transition-transform shrink-0" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-100 group-hover:translate-y-0.5 transition-transform shrink-0" />
            )}
            <span className="text-[12px] font-bold uppercase tracking-wider font-mono truncate">
              {isSubmitting
                ? 'EXECUTING...'
                : `${orderType === 'SmartPeg' ? 'SMART PEG' : 'EXECUTE'} ${
                    isFutures ? (tradeSide === 'Buy' ? 'LONG' : 'SHORT') : tradeSide.toUpperCase()
                  }`}
            </span>
            {currentBaseAmount > 0 && effectiveOrderPrice > 0 && (
              <span className="hud-cta-chip text-[10px] font-mono tabular-nums font-semibold hidden sm:inline shrink-0 px-1.5 py-[2px] rounded bg-black/20 text-white/95">
                ${(currentBaseAmount * effectiveOrderPrice).toLocaleString(undefined, { maximumFractionDigits: 1 })}
              </span>
            )}
          </div>
          <span className="text-[9.5px] font-mono text-white/75 group-hover:text-white flex items-center gap-1 shrink-0 ml-2">
            <span className="hidden sm:inline">Drag Chart</span>
            <MoveVertical className="w-3 h-3 opacity-80" />
          </span>
        </button>

        {/* Inline Drag-to-Chart TP & SL Handles */}
        <div
          data-no-drag="true"
          onPointerDown={(e) => {
            e.stopPropagation();
            startLineDrag(e, 'tp');
          }}
          style={{ touchAction: 'none' }}
          className={`px-2.5 rounded-xl border flex items-center gap-1 font-mono text-[10px] font-bold select-none transition-colors cursor-grab active:cursor-grabbing shrink-0 ${
            tpConfig.enabled
              ? 'border-emerald-400/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200'
              : 'border-white/[0.1] hover:border-emerald-400/45 bg-white/[0.03] hover:bg-emerald-500/15 text-slate-300 hover:text-emerald-200'
          }`}
          title={`Drag onto chart to place Take Profit (${tpConfig.orderType})`}
        >
          <Target className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>TP</span>
          {tpConfig.enabled && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />}
        </div>

        <div
          data-no-drag="true"
          onPointerDown={(e) => {
            e.stopPropagation();
            startLineDrag(e, 'sl');
          }}
          style={{ touchAction: 'none' }}
          className={`px-2.5 rounded-xl border flex items-center gap-1 font-mono text-[10px] font-bold select-none transition-colors cursor-grab active:cursor-grabbing shrink-0 ${
            slConfig.enabled
              ? 'border-rose-400/50 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200'
              : 'border-white/[0.1] hover:border-rose-400/45 bg-white/[0.03] hover:bg-rose-500/15 text-slate-300 hover:text-rose-200'
          }`}
          title={`Drag onto chart to place Stop Loss (${slConfig.type === 'smart_chase' || slConfig.type === 'trailing_chase' ? 'Smart Chase' : 'Exchange Native'})`}
        >
          <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
          <span>SL</span>
          {slConfig.enabled && <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />}
        </div>
      </div>

      {/* Footer Telemetry Status Strip */}
      <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-500">
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
          <span>Secure API Execution</span>
        </span>
        {isTelegramConnected === true ? (
          <span
            className="text-emerald-400/90 flex items-center gap-1 font-medium"
            title="Telegram alerts are active and verified"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span>Telegram Alerts Active</span>
          </span>
        ) : isTelegramConnected === false ? (
          <a
            href="/settings"
            className="text-amber-400/90 hover:text-amber-300 flex items-center gap-1 font-medium underline cursor-pointer"
            title="Manual trade alerts are disabled in Settings or Telegram bot is not connected. Click to configure in Settings."
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
            <span>Manual Alerts Disabled</span>
          </a>
        ) : (
          <span className="text-slate-500">Drag header to move</span>
        )}
      </div>
    </div>
  );
};

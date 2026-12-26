import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import {
  Cpu,
  GripVertical,
  KeyRound,
  Lock,
  ShieldAlert,
  Sparkles,
  Target,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useSettings } from '@/context/SettingsContext';
import { FloatingModalCyberFX } from '@/components/common/FloatingModalCyberFX';
import { MobileCenteredModal } from '@/components/features/market/orderflow/MobileWallHunterShell';
import {
  GaugeTimeframe,
  formatAdaptivePrice,
  useTechnicalIndicators,
} from './useTechnicalIndicators';
import { OverallGauge } from './OverallGauge';
import { IndicatorList } from './IndicatorList';
import { MarketRegimeBanner } from './MarketRegimeBanner';
import { TacticalSetupCard } from './TacticalSetupCard';

export interface TechnicalIndicatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  symbol: string;
  exchange?: string;
  onSendToManualTrade?: (price: number, side: 'buy' | 'sell') => void;
  onSyncToWallHunter?: () => void;
  onPlotIndicator?: (indicatorId: string) => void;
}

const RANK_STYLES = [
  'border-amber-400/40 bg-amber-500/[0.08] text-amber-300',
  'border-slate-400/35 bg-slate-500/[0.08] text-slate-200',
  'border-orange-500/35 bg-orange-500/[0.08] text-orange-300',
];

export const TechnicalIndicatorModal: React.FC<TechnicalIndicatorModalProps> = ({
  isOpen,
  onClose,
  symbol,
  exchange = 'binance',
  onSendToManualTrade,
  onSyncToWallHunter,
  onPlotIndicator,
}) => {
  const { userProfile } = useSettings();
  const isPro = Boolean(
    userProfile?.is_superuser ||
      userProfile?.is_pro ||
      userProfile?.plan_tier === 'pro' ||
      userProfile?.plan_tier === 'enterprise'
  );

  const [selectedTf, setSelectedTf] = useState<GaugeTimeframe>(() => (isPro ? 'ALL' : '15m'));
  const userSelectedTfRef = useRef(false);

  // Automatically default Pro users to Weighted MTF Consensus ('ALL') once profile loads,
  // and keep Free users on unlocked '15m'
  useEffect(() => {
    if (!userSelectedTfRef.current) {
      setSelectedTf(isPro ? 'ALL' : '15m');
    } else if (!isPro && selectedTf !== '15m' && selectedTf !== '1h') {
      setSelectedTf('15m');
    }
  }, [isPro, selectedTf]);

  const handleSelectTf = (tf: GaugeTimeframe) => {
    userSelectedTfRef.current = true;
    setSelectedTf(tf);
  };

  const {
    indicators,
    overallSentiment,
    confluenceAlerts,
    aiSummary,
    aiBriefing,
    winRates,
    topPerformers,
    mtfSummary,
    regime,
    tradeSetup,
    currentPrice,
    updateConfig,
    statusMessage,
  } = useTechnicalIndicators(symbol, isOpen, exchange);

  const { isThermalGuardActive, isPhoneMobileUI } = useDeviceProfile();
  const { modalContainerRef, handleStartDrag, containerStyle } = useFloatingModalDrag({
    isOpen,
    storageKey: 'cosmo_technical_indicator_modal_pos_v1',
    defaultWidth: 700,
    defaultHeight: 760,
    maxCapHeight: 820,
    compactMaxCapHeight: 740,
    disabled: isPhoneMobileUI,
  });

  if (!isOpen || typeof document === 'undefined') return null;

  const displayPrice = currentPrice ?? tradeSetup?.current_price ?? null;
  const top3Performers = topPerformers.slice(0, 3);

  const modalBody = (
    <>
      <FloatingModalCyberFX color="teal" isThermalGuard={isThermalGuardActive} />

      {/* Top Neon Accent Line (Desktop window; MobileCenteredModal renders its own hairline accent) */}
      {!isPhoneMobileUI && (
        <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-teal-400 to-emerald-500 opacity-85 shrink-0" />
      )}

      {/* Draggable Header */}
      <div
        onMouseDown={isPhoneMobileUI ? undefined : handleStartDrag}
        onTouchStart={isPhoneMobileUI ? undefined : handleStartDrag}
        style={{ touchAction: isPhoneMobileUI ? 'auto' : 'none' }}
        className={`flex items-center justify-between ${isPhoneMobileUI ? 'px-3 py-2' : 'px-3.5 py-2.5'} border-b border-white/10 bg-white/[0.03] ${isPhoneMobileUI ? '' : 'cursor-grab active:cursor-grabbing'} select-none shrink-0`}
        title={isPhoneMobileUI ? undefined : 'Drag to move Technical Analysis'}
      >
        <div className="flex items-center gap-2 pointer-events-none min-w-0">
          {!isPhoneMobileUI && (
            <GripVertical className="w-3.5 h-3.5 text-teal-400/80 shrink-0" />
          )}
          <div className="p-1.5 bg-teal-500/20 border border-teal-500/30 rounded-lg text-teal-400 shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
              />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[13px] sm:text-[15px] font-black text-white tracking-tight truncate">
                Technical Analysis
              </h2>
              <span
                className={`px-1.5 py-0.5 rounded text-[8.5px] sm:text-[9px] font-black uppercase tracking-wider border shrink-0 ${
                  isPro
                    ? 'bg-teal-500/20 text-teal-300 border-teal-400/40'
                    : 'bg-amber-500/15 text-amber-300 border-amber-400/35'
                }`}
              >
                {isPro ? 'PRO SUITE' : 'FREE TIER'}
              </span>
            </div>
            <p className="text-[10px] text-slate-400 font-mono truncate">
              {symbol.toUpperCase()} · {exchange.toUpperCase()}
              {displayPrice !== null ? ` · ${formatAdaptivePrice(displayPrice)}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-gray-400 hover:text-rose-300 transition-all cursor-pointer shrink-0"
          title="Close Technical Analysis"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div
        style={{ touchAction: 'pan-y' }}
        className={`flex-1 min-h-0 overflow-y-auto ${isPhoneMobileUI ? 'p-3' : 'p-3.5 sm:p-4'} custom-scrollbar select-text`}
      >
        {/* 1. Market Regime & Strategy Advisor Banner */}
        <MarketRegimeBanner regime={regime} />

        {/* 2. Interactive Overall Sentiment Gauge + MTF Alignment Bar */}
        <div className="mb-4">
          <OverallGauge
            sentiment={overallSentiment}
            mtfSummary={mtfSummary}
            indicators={indicators}
            selectedTf={selectedTf}
            onSelectTf={handleSelectTf}
            isPro={isPro}
          />
        </div>

        {/* 3. Actionable Tactical Trade Setup Card */}
        <TacticalSetupCard
          setup={tradeSetup}
          symbol={symbol}
          exchange={exchange}
          isPro={isPro}
          onSendToManualTrade={onSendToManualTrade}
          onSyncToWallHunter={onSyncToWallHunter}
        />

        {/* 4. Structured 3-Point AI Tactical Briefing (with graceful fallback to aiSummary) */}
        {(aiBriefing || aiSummary) && (
          <div className="mb-4 p-3.5 rounded-xl border border-indigo-500/25 bg-slate-900/70 bg-gradient-to-br from-indigo-950/35 via-slate-900/70 to-teal-950/25 relative overflow-hidden">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <h3 className="text-[11px] font-black text-indigo-300 uppercase tracking-widest flex items-center gap-1.5">
                {aiBriefing?.source === 'gemini' ? (
                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                ) : (
                  <Cpu className="w-3.5 h-3.5 text-teal-400" />
                )}
                AI Tactical Briefing
              </h3>

              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider border ${
                  aiBriefing?.source === 'gemini'
                    ? 'bg-purple-500/20 text-purple-300 border-purple-400/40'
                    : 'bg-teal-500/15 text-teal-300 border-teal-400/35'
                }`}
              >
                {aiBriefing?.source === 'gemini' ? 'GEMINI AI' : 'QUANT ENGINE'}
              </span>
            </div>

            {aiBriefing ? (
              <div className="space-y-2">
                <div className="flex items-start gap-2 rounded-lg bg-slate-950/50 border border-white/[0.06] px-2.5 py-2">
                  <Target className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 text-[11.5px] leading-relaxed">
                    <span className="font-bold text-cyan-300 mr-1.5">Bias &amp; Driver:</span>
                    <span className="text-slate-200">{aiBriefing.bias_driver}</span>
                  </div>
                </div>

                <div className="flex items-start gap-2 rounded-lg bg-slate-950/50 border border-white/[0.06] px-2.5 py-2">
                  <KeyRound className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 text-[11.5px] leading-relaxed">
                    <span className="font-bold text-emerald-300 mr-1.5">Key Levels:</span>
                    <span className="text-slate-200">{aiBriefing.key_levels}</span>
                  </div>
                </div>

                <div className="flex items-start gap-2 rounded-lg bg-slate-950/50 border border-white/[0.06] px-2.5 py-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="min-w-0 text-[11.5px] leading-relaxed">
                    <span className="font-bold text-amber-300 mr-1.5">Risk Note:</span>
                    <span className="text-slate-200">{aiBriefing.risk_note}</span>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-slate-300 italic leading-relaxed">"{aiSummary}"</p>
            )}
          </div>
        )}

        {/* 5. Top Performing Indicators Leaderboard */}
        {top3Performers.length > 0 && (
          <div className="mb-4 rounded-xl border border-amber-500/25 bg-slate-900/55 p-3 relative overflow-hidden">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <h3 className="text-[11px] font-black uppercase tracking-widest text-amber-300 flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-400" />
                Top Performers on {symbol.toUpperCase()}
              </h3>
              {!isPro && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-[9.5px] font-bold text-amber-300">
                  <Lock className="w-2.5 h-2.5" />
                  PRO
                </span>
              )}
            </div>

            <div className="relative">
              <div
                className={`grid grid-cols-1 sm:grid-cols-3 gap-2 ${
                  !isPro ? 'blur-[4px] select-none pointer-events-none opacity-65' : ''
                }`}
              >
                {top3Performers.map((item, idx) => (
                  <div
                    key={`${item.id}-${item.timeframe}-${idx}`}
                    className={`rounded-lg border p-2 flex flex-col gap-1 ${
                      RANK_STYLES[idx] || RANK_STYLES[2]
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-black uppercase tracking-wider opacity-90">
                        #{idx + 1}
                      </span>
                      <span className="px-1.5 py-0.2 rounded bg-slate-950/60 border border-white/10 text-[9.5px] font-mono text-slate-300 uppercase">
                        {item.timeframe}
                      </span>
                    </div>
                    <div className="text-[12px] font-bold text-slate-100 truncate" title={item.name}>
                      {item.name}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono pt-0.5 border-t border-white/10">
                      <span className="text-emerald-400 font-bold">
                        {Number.isFinite(item.win_rate) ? `${item.win_rate.toFixed(0)}% Win` : '—'}
                      </span>
                      <span className="text-cyan-300 font-semibold">
                        PF {Number.isFinite(item.profit_factor) ? item.profit_factor.toFixed(2) : '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {!isPro && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      toast('Upgrade to Pro to unlock Top Backtested Indicator Leaderboards', {
                        icon: '🏆',
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-950/90 hover:bg-slate-900 border border-amber-400/45 text-[11px] font-bold text-amber-300 shadow-lg cursor-pointer transition-colors"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Unlock Top Performers with Pro
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 6. High Probability Confluence Alerts */}
        {confluenceAlerts && confluenceAlerts.length > 0 && (
          <div className="mb-4 flex flex-col gap-2">
            <h3 className="text-[11px] font-bold text-slate-400 tracking-widest uppercase">
              High Probability Setups
            </h3>
            {confluenceAlerts.map((alert, idx) => (
              <div
                key={idx}
                className={`p-2.5 rounded-lg border flex items-start gap-2.5 ${
                  alert.type === 'BULLISH'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                <Zap className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="text-[12px] leading-snug">{alert.message}</p>
              </div>
            ))}
          </div>
        )}

        {/* 7. Indicator Details (50+) MTF Matrix */}
        <div className="relative">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[11px] font-bold text-slate-400 tracking-widest uppercase">
              Indicator Details (50+)
            </h3>
            {!isPro && (
              <span className="text-[10px] text-amber-300/90 font-medium">
                Free: 15m &amp; 1H unlocked · Pro unlocks all 6 TFs
              </span>
            )}
          </div>
          {indicators.length > 0 ? (
            <IndicatorList
              indicators={indicators}
              winRates={winRates}
              onSaveConfig={updateConfig}
              onPlotIndicator={onPlotIndicator}
              isPro={isPro}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2.5 h-36 text-center px-4 rounded-xl border border-white/10 bg-slate-900/40">
              <div className="w-6 h-6 border-2 border-teal-400 border-t-transparent rounded-full animate-spin" />
              {statusMessage && (
                <p className="text-[11px] font-mono text-slate-400">{statusMessage}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );

  if (isPhoneMobileUI) {
    return (
      <MobileCenteredModal
        isOpen={isOpen}
        onClose={onClose}
        width="min(94vw, 420px)"
        height="78dvh"
        maxHeight="80dvh"
        accentGradientClass="from-teal-400 via-emerald-400 to-cyan-400"
        cardClassName="border-teal-500/35"
        ariaLabel="Technical Analysis"
      >
        {modalBody}
      </MobileCenteredModal>
    );
  }

  return createPortal(
    <div
      ref={modalContainerRef}
      style={containerStyle}
      className={`cosmo-theme-modal fixed w-[700px] max-w-[calc(100vw-12px)] h-[760px] rounded-xl border z-[99999] overflow-hidden transition-colors duration-200 select-none flex flex-col ${
        isThermalGuardActive ? 'animate-cosmo-modal-fast' : 'animate-cosmo-modal-teal'
      } ${
        isThermalGuardActive
          ? 'bg-[#080c16] border-teal-500/45 shadow-[0_14px_36px_rgba(0,0,0,0.92)]'
          : 'bg-[#070b14] bg-gradient-to-b from-[#0c1220]/95 via-[#080d1a]/[0.98] to-[#050811]/[0.98] border-teal-500/35 shadow-[0_14px_40px_rgba(0,0,0,0.85),0_0_20px_rgba(20,184,166,0.18),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl'
      }`}
    >
      {modalBody}
    </div>,
    document.body
  );
};

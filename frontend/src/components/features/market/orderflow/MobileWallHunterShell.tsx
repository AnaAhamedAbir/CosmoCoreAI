import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '@/context/ThemeContext';
import { formatCompactOrderflowNumber } from '@/utils/orderflowMath';
import type { TooltipCandleData } from '@/components/features/market/CandlestickTooltip';
import {
    Activity,
    BarChart3,
    BookOpen,
    Bot,
    BrainCircuit,
    CandlestickChart,
    ChevronDown,
    ChevronUp,
    Crosshair,
    Eye,
    EyeOff,
    Flame,
    Layers,
    Loader2,
    Maximize2,
    PanelBottomClose,
    PanelBottomOpen,
    Plus,
    Radar,
    Rocket,
    ShieldAlert,
    SlidersHorizontal,
    Sparkles,
    Terminal,
    X,
    Zap,
} from 'lucide-react';
import { HeatmapSymbolSelector } from '@/components/features/market/HeatmapSymbolSelector';
import { LiveChangeBadge } from '@/components/features/market/LiveChangeBadge';
import { TimeframeSelector } from '@/components/features/market/TimeframeSelector';
import { IndicatorSelector, IndicatorSettings } from '@/components/features/market/IndicatorSelector';
import { VolumeFilterControl } from '@/components/features/market/VolumeFilterControl';
import { AdvancedMetricsDropdown } from '@/components/features/market/AdvancedMetricsDropdown';
import { MLIndicatorsDropdown } from '@/components/features/market/MLIndicatorsDropdown';
import { BotLogsTab } from '@/components/features/market/BotLogsTab';
import { OrderBook } from '@/components/features/market/orderflow/OrderBook';
import { formatDisplayPrice } from '@/components/features/market/orderflow/orderFlowHelpers';
import type { HeatmapWorkspacePreset } from '@/components/features/market/HeatmapSubNav';
import type { AdvancedMetricsSettings } from '@/hooks/useAdvancedMetricsSettings';

export type MobileSplitTab = 'book' | 'walls' | 'bot' | 'logs';

export interface MobileL2RadarTelemetry {
    bidDomPct: number;
    nearestSupport: { price: number; type: 'buy' | 'sell'; size?: number } | null;
    nearestResistance: { price: number; type: 'buy' | 'sell'; size?: number } | null;
    nearestSupportUsd: string;
    nearestResistanceUsd: string;
    supportDistPct: number | null;
    resistDistPct: number | null;
    totalWalls: number;
    sortedBuyWalls: { price: number; type: 'buy' | 'sell'; size?: number }[];
    sortedSellWalls: { price: number; type: 'buy' | 'sell'; size?: number }[];
}

const MOBILE_QUICK_TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h'];

const formatCompactWallUsd = (price: number, size?: number) => {
    const usd = price * Number(size || 0);
    if (!Number.isFinite(usd) || usd <= 0) return '';
    if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(1)}M`;
    if (usd >= 1_000) return `$${(usd / 1_000).toFixed(0)}K`;
    return `$${usd.toFixed(0)}`;
};

/* ============================================================================
   1. MOBILE TOP INSTRUMENT BAR + QUICK TIMEFRAME/OVERLAY STRIP + WALL RIBBON
   ============================================================================ */
interface MobileWallHunterHeaderProps {
    symbol: string;
    exchange: string;
    interval: string;
    activeDisplayPrice: number;
    lastPriceSide: 'buy' | 'sell';
    onSymbolChange: (sym: string) => void;
    onExchangeChange: (ex: string) => void;
    onIntervalChange: (tf: string) => void;
    activeChartSettings: IndicatorSettings;
    onActiveChartSettingsChange: (next: IndicatorSettings) => void;
    onActiveChartReset: () => void;
    activeChartLabel?: string;
    hidePriceScale: boolean;
    onToggleHidePriceScale: () => void;
    isSplitOpen: boolean;
    onToggleSplit: () => void;
    onRequestFullscreen: () => void;
    isTradingViewMode: boolean;
    onToggleTradingViewMode: (tv: boolean) => void;
    showHeatmap: boolean;
    showVPVR: boolean;
    showFootprint: boolean;
    showCVD: boolean;
    showBidAsk: boolean;
    showTradingZone?: boolean;
    onToggleHeatmap: () => void;
    onToggleVPVR: () => void;
    onToggleFootprint: () => void;
    onToggleCVD: () => void;
    onToggleBidAsk: () => void;
    onToggleTradingZone?: () => void;
    l2Radar: MobileL2RadarTelemetry;
    showRadarRibbon: boolean;
    onToggleRadarRibbon: () => void;
    onSnapWallPrice: (price: number, label: string) => void;
}

export const MobileWallHunterHeader: React.FC<MobileWallHunterHeaderProps> = ({
    symbol,
    exchange,
    interval,
    activeDisplayPrice,
    lastPriceSide,
    onSymbolChange,
    onExchangeChange,
    onIntervalChange,
    activeChartSettings,
    onActiveChartSettingsChange,
    onActiveChartReset,
    activeChartLabel,
    hidePriceScale,
    onToggleHidePriceScale,
    isSplitOpen,
    onToggleSplit,
    onRequestFullscreen,
    isTradingViewMode,
    onToggleTradingViewMode,
    showHeatmap,
    showVPVR,
    showFootprint,
    showCVD,
    showBidAsk,
    showTradingZone = false,
    onToggleHeatmap,
    onToggleVPVR,
    onToggleFootprint,
    onToggleCVD,
    onToggleBidAsk,
    onToggleTradingZone,
    l2Radar,
    showRadarRibbon,
    onToggleRadarRibbon,
    onSnapWallPrice,
}) => {
    return (
        <div className="cosmo-mobile-wh-header shrink-0 z-30 bg-white dark:bg-[#090D16] border-b border-slate-200 dark:border-white/[0.08]">
            {/* Row 1: Instrument Selector + Live Price + Core Chart View Controls */}
            <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <div className="min-w-0 flex-1 max-w-[138px]">
                        <HeatmapSymbolSelector
                            compact
                            fullWidth
                            symbol={symbol}
                            exchange={exchange}
                            onSymbolChange={onSymbolChange}
                            onExchangeChange={onExchangeChange}
                        />
                    </div>
                    <div className="flex flex-col shrink-0 leading-tight">
                        <span
                            className={`text-[12px] font-mono font-extrabold tabular-nums whitespace-nowrap ${
                                lastPriceSide === 'buy'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                            }`}
                        >
                            ${formatDisplayPrice(activeDisplayPrice)}
                        </span>
                        <div className="flex items-center gap-1 mt-[1px]">
                            <LiveChangeBadge compact exchange={exchange} symbol={symbol} />
                        </div>
                    </div>
                </div>

                {/* Right Controls: Price Scale Hide/Unhide, Split View, Fullscreen */}
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={onToggleHidePriceScale}
                        title={hidePriceScale ? 'Show Price Axis Column' : 'Hide Price Axis Column'}
                        aria-label={hidePriceScale ? 'Show price scale column' : 'Hide price scale column'}
                        className={`h-8 px-1.5 rounded-lg border text-[9.5px] font-mono font-bold inline-flex items-center gap-0.5 transition-colors active:scale-95 cursor-pointer ${
                            hidePriceScale
                                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                                : 'bg-slate-50 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        {hidePriceScale ? (
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                            <EyeOff className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>$</span>
                    </button>

                    <button
                        type="button"
                        onClick={onToggleSplit}
                        title={isSplitOpen ? 'Switch to Full Chart Mode' : 'Open Split L2/Bot Workspace'}
                        aria-label={isSplitOpen ? 'Close split view' : 'Open split view'}
                        className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center transition-colors active:scale-95 cursor-pointer ${
                            isSplitOpen
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40'
                                : 'bg-slate-50 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        {isSplitOpen ? (
                            <PanelBottomClose className="w-3.5 h-3.5" />
                        ) : (
                            <PanelBottomOpen className="w-3.5 h-3.5" />
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={onRequestFullscreen}
                        title="Expand Fullscreen Chart"
                        aria-label="Expand fullscreen chart"
                        className="w-8 h-8 rounded-lg border bg-slate-50 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-slate-300 inline-flex items-center justify-center transition-colors active:scale-95 cursor-pointer"
                    >
                        <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Row 2: Active Timeframe Picker + Direct Quick Pills + Indicators + L2/TV + Overlays */}
            <div className="flex items-center gap-1.5 px-2 py-1 border-t border-slate-100 dark:border-white/[0.06] bg-slate-50/70 dark:bg-[#060911] overflow-x-auto hide-scrollbar">
                {/* Full Timeframe Selector Anchor (shows any custom TF like 5s / 30m) */}
                <div className="shrink-0">
                    <TimeframeSelector compact interval={interval} onIntervalChange={onIntervalChange} />
                </div>

                {/* Direct 1-Tap Quick Timeframes (excludes current TF already shown in anchor to avoid duplication) */}
                <div className="flex items-center gap-0.5 shrink-0 bg-white dark:bg-[#0B1120] p-0.5 rounded-lg border border-slate-200 dark:border-white/[0.08]">
                    {MOBILE_QUICK_TIMEFRAMES.filter((tf) => tf !== interval).map((tf) => (
                        <button
                            key={tf}
                            type="button"
                            onClick={() => onIntervalChange(tf)}
                            className="px-2 py-1 rounded-md text-[10.5px] font-mono font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white active:bg-slate-200/70 dark:active:bg-white/10 transition-colors cursor-pointer whitespace-nowrap"
                        >
                            {tf}
                        </button>
                    ))}
                </div>

                {/* Compact Indicators Trigger */}
                <div className="shrink-0">
                    <IndicatorSelector
                        compact
                        usePortal
                        chartLabel={activeChartLabel}
                        settings={activeChartSettings}
                        onSettingsChange={onActiveChartSettingsChange}
                        onResetAll={onActiveChartReset}
                    />
                </div>

                {/* L2 OrderFlow / TradingView Mode Pill */}
                <div className="flex items-center shrink-0 bg-white dark:bg-[#0B1120] p-0.5 rounded-lg border border-slate-200 dark:border-white/[0.08]">
                    <button
                        type="button"
                        onClick={() => onToggleTradingViewMode(false)}
                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                            !isTradingViewMode
                                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                                : 'text-slate-500 dark:text-slate-400'
                        }`}
                    >
                        <Activity className="w-3 h-3 shrink-0" />
                        <span>L2</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onToggleTradingViewMode(true)}
                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                            isTradingViewMode
                                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                                : 'text-slate-500 dark:text-slate-400'
                        }`}
                    >
                        <CandlestickChart className="w-3 h-3 shrink-0" />
                        <span>TV</span>
                    </button>
                </div>

                {/* Quick Overlay Toggles */}
                <div className="flex items-center gap-1 shrink-0">
                    {[
                        ...(onToggleTradingZone
                            ? [{ label: 'Zone', active: showTradingZone, dot: 'bg-rose-500', onClick: onToggleTradingZone }]
                            : []),
                        { label: 'Heatmap', active: showHeatmap, dot: 'bg-amber-500', onClick: onToggleHeatmap },
                        { label: 'VPVR', active: showVPVR, dot: 'bg-sky-500', onClick: onToggleVPVR },
                        { label: 'Footprint', active: showFootprint, dot: 'bg-amber-400', onClick: onToggleFootprint },
                        { label: 'CVD', active: showCVD, dot: 'bg-emerald-500', onClick: onToggleCVD },
                        { label: 'BBO', active: showBidAsk, dot: 'bg-cyan-400', onClick: onToggleBidAsk },
                    ].map((pill) => (
                        <button
                            key={pill.label}
                            type="button"
                            onClick={pill.onClick}
                            className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors active:scale-95 ${
                                pill.active
                                    ? 'bg-slate-900/10 dark:bg-white/[0.12] border-slate-300 dark:border-white/[0.2] text-slate-900 dark:text-white'
                                    : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
                            }`}
                        >
                            <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    pill.active ? pill.dot : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                            />
                            <span>{pill.label}</span>
                        </button>
                    ))}
                </div>

                {/* Toggle Wall Radar Ribbon */}
                <button
                    type="button"
                    onClick={onToggleRadarRibbon}
                    title={showRadarRibbon ? 'Hide Whale Wall Radar Strip' : 'Show Whale Wall Radar Strip'}
                    className={`shrink-0 px-2 py-1 rounded-lg border text-[10px] font-mono font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                        showRadarRibbon
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                            : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400'
                    }`}
                >
                    <Radar className="w-3 h-3 shrink-0" />
                    <span>Radar</span>
                </button>
            </div>

            {/* Row 3: Slim Live L2 Imbalance & 1-Tap Whale Wall Snap Strip (Collapsible) */}
            {showRadarRibbon && (
                <div className="flex items-center justify-between gap-1.5 px-2 py-1 border-t border-slate-100 dark:border-white/[0.06] bg-white dark:bg-[#080C15]">
                    {/* Mini Bid/Ask Gauge */}
                    <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[9.5px] font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                            {l2Radar.bidDomPct.toFixed(0)}%
                        </span>
                        <div className="w-10 h-1.5 rounded-full bg-rose-500/35 overflow-hidden flex">
                            <div
                                className="h-full bg-emerald-500"
                                style={{ width: `${Math.min(96, Math.max(4, l2Radar.bidDomPct))}%` }}
                            />
                        </div>
                        <span className="text-[9.5px] font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                            {(100 - l2Radar.bidDomPct).toFixed(0)}%
                        </span>
                    </div>

                    {/* 1-Tap Nearest Support & Resistance Wall Pills */}
                    <div className="flex items-center gap-1 min-w-0 flex-1 justify-end overflow-hidden">
                        <button
                            type="button"
                            disabled={!l2Radar.nearestSupport}
                            onClick={() => {
                                if (!l2Radar.nearestSupport) return;
                                onSnapWallPrice(
                                    l2Radar.nearestSupport.price,
                                    `Buy Support Wall (${l2Radar.nearestSupportUsd})`
                                );
                            }}
                            className={`min-w-0 max-w-[49%] px-1.5 py-0.5 rounded-md border text-[9.5px] font-mono font-semibold tabular-nums inline-flex items-center gap-1 truncate transition-colors ${
                                l2Radar.nearestSupport
                                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300 active:scale-95 cursor-pointer'
                                    : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-400 opacity-60 cursor-default'
                            }`}
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                            <span className="truncate">
                                {l2Radar.nearestSupport
                                    ? `$${formatDisplayPrice(l2Radar.nearestSupport.price)}`
                                    : 'Sup --'}
                            </span>
                            {l2Radar.nearestSupportUsd && (
                                <span className="text-[8.5px] opacity-80 shrink-0">{l2Radar.nearestSupportUsd}</span>
                            )}
                        </button>

                        <button
                            type="button"
                            disabled={!l2Radar.nearestResistance}
                            onClick={() => {
                                if (!l2Radar.nearestResistance) return;
                                onSnapWallPrice(
                                    l2Radar.nearestResistance.price,
                                    `Sell Resistance Wall (${l2Radar.nearestResistanceUsd})`
                                );
                            }}
                            className={`min-w-0 max-w-[49%] px-1.5 py-0.5 rounded-md border text-[9.5px] font-mono font-semibold tabular-nums inline-flex items-center gap-1 truncate transition-colors ${
                                l2Radar.nearestResistance
                                    ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300 active:scale-95 cursor-pointer'
                                    : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-400 opacity-60 cursor-default'
                            }`}
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                            <span className="truncate">
                                {l2Radar.nearestResistance
                                    ? `$${formatDisplayPrice(l2Radar.nearestResistance.price)}`
                                    : 'Res --'}
                            </span>
                            {l2Radar.nearestResistanceUsd && (
                                <span className="text-[8.5px] opacity-80 shrink-0">{l2Radar.nearestResistanceUsd}</span>
                            )}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};

/* ============================================================================
   2. SLIM NON-BLOCKING ACTIVE BOT TELEMETRY PILL (Replaces 286px floating card)
   ============================================================================ */
interface MobileActiveBotStripProps {
    botId: number;
    botStatus: any;
    onOpenBotPanel: () => void;
    onQuickEmergencyClose: () => void;
    isEmergencySelling: boolean;
}

export const MobileActiveBotStrip: React.FC<MobileActiveBotStripProps> = ({
    botId,
    botStatus,
    onOpenBotPanel,
    onQuickEmergencyClose,
    isEmergencySelling,
}) => {
    const inPos = Boolean(botStatus?.position);
    const pnl = Number(botStatus?.pnl || 0);
    const pnlPct = Number(botStatus?.pnl_percent || 0);

    return (
        <div
            onClick={onOpenBotPanel}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onOpenBotPanel();
            }}
            className="shrink-0 flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white dark:bg-[#0A101E] border-t border-slate-200 dark:border-white/[0.09] cursor-pointer active:bg-slate-50 dark:active:bg-white/[0.04]"
        >
            <div className="flex items-center gap-2 min-w-0">
                <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                        inPos ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                />
                <div className="flex items-center gap-1.5 min-w-0 font-mono text-[10.5px]">
                    <span className="font-bold text-slate-900 dark:text-white shrink-0">
                        Bot #{botId}
                    </span>
                    <span
                        className={`px-1.5 py-[1px] rounded text-[9px] font-bold uppercase shrink-0 ${
                            inPos
                                ? botStatus.position_side === 'sell'
                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30'
                                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                                : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30'
                        }`}
                    >
                        {inPos ? (botStatus.position_side === 'sell' ? 'SHORT' : 'LONG') : 'HUNTING'}
                    </span>
                    {botStatus?.decision_reason && !inPos && (
                        <span className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate">
                            {botStatus.decision_reason}
                        </span>
                    )}
                </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 font-mono">
                <span
                    className={`text-[11px] font-extrabold tabular-nums ${
                        pnl >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                    }`}
                >
                    {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                    {inPos ? ` (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%)` : ''}
                </span>
                {inPos && (
                    <button
                        type="button"
                        disabled={isEmergencySelling}
                        onClick={(e) => {
                            e.stopPropagation();
                            onQuickEmergencyClose();
                        }}
                        className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[9.5px] font-bold uppercase active:scale-95 disabled:opacity-50 cursor-pointer"
                    >
                        {isEmergencySelling ? '...' : 'Close'}
                    </button>
                )}
                <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </div>
        </div>
    );
};

/* ============================================================================
   3. PORTRAIT 9:16 SPLIT-WORKSPACE LOWER TABBED DECK
   ============================================================================ */
interface MobileSplitWorkspacePanelProps {
    activeTab: MobileSplitTab;
    onSelectTab: (tab: MobileSplitTab) => void;
    onClose: () => void;
    symbol: string;
    currentPrice: number;
    bids: any[];
    asks: any[];
    maxTotal: number;
    volumeThreshold: number;
    onVolumeThresholdChange: (v: number) => void;
    volumeMode: 'base' | 'quote';
    onVolumeModeChange: (m: 'base' | 'quote') => void;
    l2Radar: MobileL2RadarTelemetry;
    onSnapPrice: (price: number, label?: string) => void;
    activeBotIds: number[];
    selectedHudBotId: number | null;
    onSelectHudBotId: (id: number) => void;
    botStatus: any;
    onOpenWallHunterModal: () => void;
    onStopHudBot: () => void;
    isStoppingHudBot: boolean;
    onEmergencySell: (type: 'market' | 'limit') => void;
    isEmergencySelling: boolean;
}

export const MobileSplitWorkspacePanel: React.FC<MobileSplitWorkspacePanelProps> = ({
    activeTab,
    onSelectTab,
    onClose,
    symbol,
    currentPrice,
    bids,
    asks,
    maxTotal,
    volumeThreshold,
    onVolumeThresholdChange,
    volumeMode,
    onVolumeModeChange,
    l2Radar,
    onSnapPrice,
    activeBotIds,
    selectedHudBotId,
    onSelectHudBotId,
    botStatus,
    onOpenWallHunterModal,
    onStopHudBot,
    isStoppingHudBot,
    onEmergencySell,
    isEmergencySelling,
}) => {
    const wins = Number(botStatus?.total_wins || 0);
    const losses = Number(botStatus?.total_losses || 0);
    const closedCount = wins + losses;
    const winRatePct = closedCount > 0 ? `${((wins / closedCount) * 100).toFixed(0)}%` : '--';

    return (
        <section className="shrink-0 h-[48%] min-h-[260px] max-h-[56%] flex flex-col bg-white dark:bg-[#080C15] border-t-2 border-slate-200 dark:border-cyan-500/25 overflow-hidden">
            {/* Tab Bar */}
            <div className="flex items-center justify-between gap-1 px-2 py-1 bg-slate-50 dark:bg-[#050810] border-b border-slate-200 dark:border-white/[0.08] shrink-0">
                <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
                    {(
                        [
                            { id: 'book', label: 'L2 Book', icon: BookOpen },
                            {
                                id: 'walls',
                                label: `Walls${l2Radar.totalWalls > 0 ? ` (${l2Radar.totalWalls})` : ''}`,
                                icon: Layers,
                            },
                            {
                                id: 'bot',
                                label: selectedHudBotId ? `Bot #${selectedHudBotId}` : 'WallBot',
                                icon: Bot,
                                liveDot: Boolean(selectedHudBotId),
                            },
                            { id: 'logs', label: 'Logs', icon: Terminal },
                        ] as { id: MobileSplitTab; label: string; icon: any; liveDot?: boolean }[]
                    ).map((tab) => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => onSelectTab(tab.id)}
                                className={`px-2.5 py-1.5 rounded-lg text-[10.5px] font-mono font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                                    active
                                        ? 'bg-slate-900 text-white dark:bg-cyan-500/20 dark:text-cyan-300 border border-transparent dark:border-cyan-500/35'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-transparent'
                                }`}
                            >
                                {tab.liveDot ? (
                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                                ) : (
                                    <Icon className="w-3 h-3 shrink-0" />
                                )}
                                <span>{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Collapse split panel"
                    className="w-7 h-7 rounded-lg bg-white dark:bg-white/[0.05] border border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-slate-400 inline-flex items-center justify-center shrink-0 active:scale-95 cursor-pointer"
                >
                    <ChevronDown className="w-4 h-4" />
                </button>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                {activeTab === 'book' && (
                    <div className="flex-1 min-h-0 overflow-hidden">
                        <OrderBook
                            compact
                            symbol={symbol}
                            bids={bids}
                            asks={asks}
                            maxTotal={maxTotal}
                            volumeThreshold={volumeThreshold}
                            volumeMode={volumeMode}
                            onPriceSelect={(px) => onSnapPrice(px)}
                        />
                    </div>
                )}

                {activeTab === 'walls' && (
                    <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2 custom-scrollbar touch-pan-y">
                        {/* Whale Filter Inline */}
                        <VolumeFilterControl
                            threshold={volumeThreshold}
                            onThresholdChange={onVolumeThresholdChange}
                            mode={volumeMode}
                            onModeChange={onVolumeModeChange}
                            isPhoneMobileUI
                        />

                        {/* 2-Column Buy Support vs Sell Resistance Walls */}
                        <div className="grid grid-cols-2 gap-1.5">
                            <div className="rounded-xl bg-slate-50 dark:bg-[#050810] border border-emerald-500/20 p-1.5 space-y-1">
                                <div className="flex items-center justify-between text-[9.5px] font-mono font-bold uppercase text-emerald-600 dark:text-emerald-400 px-1">
                                    <span>Buy Support</span>
                                    <span>{l2Radar.sortedBuyWalls.length}</span>
                                </div>
                                {l2Radar.sortedBuyWalls.length === 0 ? (
                                    <div className="text-[10px] font-mono text-slate-400 text-center py-3">
                                        No buy walls ≥ filter
                                    </div>
                                ) : (
                                    l2Radar.sortedBuyWalls.slice(0, 6).map((w, i) => {
                                        const dist =
                                            currentPrice > 0
                                                ? (((w.price - currentPrice) / currentPrice) * 100).toFixed(2)
                                                : null;
                                        return (
                                            <button
                                                key={`sup-${w.price}-${i}`}
                                                type="button"
                                                onClick={() =>
                                                    onSnapPrice(
                                                        w.price,
                                                        `Support Wall (${formatCompactWallUsd(w.price, w.size)})`
                                                    )
                                                }
                                                className="w-full px-1.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums active:scale-[0.98] cursor-pointer"
                                            >
                                                <span className="font-bold text-emerald-700 dark:text-emerald-300 truncate">
                                                    ${formatDisplayPrice(w.price)}
                                                </span>
                                                <span className="text-[9px] text-emerald-600/80 dark:text-emerald-300/80 shrink-0">
                                                    {formatCompactWallUsd(w.price, w.size)}
                                                    {dist ? ` ${dist}%` : ''}
                                                </span>
                                            </button>
                                        );
                                    })
                                )}
                            </div>

                            <div className="rounded-xl bg-slate-50 dark:bg-[#050810] border border-rose-500/20 p-1.5 space-y-1">
                                <div className="flex items-center justify-between text-[9.5px] font-mono font-bold uppercase text-rose-600 dark:text-rose-400 px-1">
                                    <span>Sell Resist</span>
                                    <span>{l2Radar.sortedSellWalls.length}</span>
                                </div>
                                {l2Radar.sortedSellWalls.length === 0 ? (
                                    <div className="text-[10px] font-mono text-slate-400 text-center py-3">
                                        No sell walls ≥ filter
                                    </div>
                                ) : (
                                    l2Radar.sortedSellWalls.slice(0, 6).map((w, i) => {
                                        const dist =
                                            currentPrice > 0
                                                ? (((w.price - currentPrice) / currentPrice) * 100).toFixed(2)
                                                : null;
                                        return (
                                            <button
                                                key={`res-${w.price}-${i}`}
                                                type="button"
                                                onClick={() =>
                                                    onSnapPrice(
                                                        w.price,
                                                        `Resistance Wall (${formatCompactWallUsd(w.price, w.size)})`
                                                    )
                                                }
                                                className="w-full px-1.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums active:scale-[0.98] cursor-pointer"
                                            >
                                                <span className="font-bold text-rose-700 dark:text-rose-300 truncate">
                                                    ${formatDisplayPrice(w.price)}
                                                </span>
                                                <span className="text-[9px] text-rose-600/80 dark:text-rose-300/80 shrink-0">
                                                    {formatCompactWallUsd(w.price, w.size)}
                                                    {dist ? ` +${Math.abs(Number(dist)).toFixed(2)}%` : ''}
                                                </span>
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'bot' && (
                    <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2 custom-scrollbar touch-pan-y font-mono">
                        {selectedHudBotId && botStatus ? (
                            <>
                                {activeBotIds.length > 1 && (
                                    <div className="flex gap-1 overflow-x-auto hide-scrollbar">
                                        {activeBotIds.map((bId) => (
                                            <button
                                                key={bId}
                                                type="button"
                                                onClick={() => onSelectHudBotId(bId)}
                                                className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold cursor-pointer ${
                                                    selectedHudBotId === bId
                                                        ? 'bg-slate-900 text-white dark:bg-cyan-500 dark:text-slate-950'
                                                        : 'bg-slate-100 dark:bg-white/[0.05] text-slate-500 dark:text-slate-400'
                                                }`}
                                            >
                                                Bot #{bId}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* Status + Actions */}
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span
                                            className={`w-2 h-2 rounded-full shrink-0 ${
                                                botStatus.position ? 'bg-amber-400' : 'bg-emerald-400'
                                            }`}
                                        />
                                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                            {botStatus.position
                                                ? `In Position (${botStatus.position_side === 'sell' ? 'SHORT' : 'LONG'})`
                                                : `Bot #${selectedHudBotId} L2 Hunting`}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button
                                            type="button"
                                            onClick={onOpenWallHunterModal}
                                            className="px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold cursor-pointer"
                                        >
                                            Tune
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isStoppingHudBot}
                                            onClick={onStopHudBot}
                                            className="px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[10px] font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                                        >
                                            {isStoppingHudBot && <Loader2 className="w-3 h-3 animate-spin" />}
                                            <span>{isStoppingHudBot ? 'Stopping' : 'Stop'}</span>
                                        </button>
                                    </div>
                                </div>

                                {botStatus.decision_reason && (
                                    <div className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] text-[10.5px] text-slate-700 dark:text-slate-300 truncate">
                                        {botStatus.decision_reason}
                                    </div>
                                )}

                                {/* KPI Grid */}
                                <div className="grid grid-cols-2 gap-1.5">
                                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                                        <div className="text-[9px] uppercase text-slate-500">Open PnL</div>
                                        <div
                                            className={`text-sm font-bold tabular-nums ${
                                                (botStatus.pnl || 0) >= 0
                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                    : 'text-rose-600 dark:text-rose-400'
                                            }`}
                                        >
                                            ${(botStatus.pnl || 0).toFixed(2)} (
                                            {(botStatus.pnl_percent || 0) > 0 ? '+' : ''}
                                            {(botStatus.pnl_percent || 0).toFixed(2)}%)
                                        </div>
                                    </div>
                                    <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                                        <div className="flex items-center justify-between gap-1 text-[9px] uppercase text-slate-500">
                                            <span>Net PnL</span>
                                            {botStatus.global_tp_target ? (
                                                <span className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 px-1 py-[1px] rounded text-[8px] font-semibold tabular-nums leading-none">
                                                    Goal ${botStatus.global_tp_target}
                                                </span>
                                            ) : null}
                                        </div>
                                        <div
                                            className={`text-sm font-bold tabular-nums ${
                                                (botStatus.total_pnl || 0) >= 0
                                                    ? 'text-emerald-600 dark:text-emerald-400'
                                                    : 'text-rose-600 dark:text-rose-400'
                                            }`}
                                        >
                                            ${(botStatus.total_pnl || 0).toFixed(2)}
                                        </div>
                                        <div className="flex items-center justify-between gap-1 text-[8.5px] tabular-nums mt-0.5 pt-0.5 border-t border-slate-200/70 dark:border-white/[0.06]">
                                            <span className="text-slate-500 dark:text-slate-400">
                                                Gross ${(botStatus.total_gross_pnl || 0).toFixed(2)}
                                            </span>
                                            <span className="text-rose-600 dark:text-rose-400">
                                                Fee -${(botStatus.total_fees_paid || 0).toFixed(2)}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-3 gap-1.5 text-center">
                                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                                        <div className="text-[9px] text-slate-500 uppercase">Win Rate</div>
                                        <div className="text-xs font-bold text-slate-900 dark:text-white">{winRatePct}</div>
                                    </div>
                                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                                        <div className="text-[9px] text-slate-500 uppercase">W / L</div>
                                        <div className="text-xs font-bold">
                                            <span className="text-emerald-500">{wins}</span> /{' '}
                                            <span className="text-rose-500">{losses}</span>
                                        </div>
                                    </div>
                                    <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                                        <div className="text-[9px] text-slate-500 uppercase">L / S</div>
                                        <div className="text-xs font-bold">
                                            <span className="text-emerald-500">{botStatus.total_longs || 0}</span> /{' '}
                                            <span className="text-rose-500">{botStatus.total_shorts || 0}</span>
                                        </div>
                                    </div>
                                </div>

                                {botStatus.position && (
                                    <div className="space-y-1.5 pt-1">
                                        <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                                            <div className="px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex justify-between">
                                                <span className="text-emerald-600 dark:text-emerald-400">TP</span>
                                                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                                    {formatDisplayPrice(botStatus.tp_price)}
                                                </span>
                                            </div>
                                            <div className="px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 flex justify-between">
                                                <span className="text-rose-600 dark:text-rose-400">SL</span>
                                                <span className="font-bold text-rose-700 dark:text-rose-300">
                                                    {formatDisplayPrice(botStatus.sl_price)}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <button
                                                type="button"
                                                disabled={isEmergencySelling}
                                                onClick={() => onEmergencySell('market')}
                                                className="py-2 rounded-xl bg-rose-600 text-white text-[10.5px] font-bold uppercase active:scale-95 cursor-pointer disabled:opacity-50"
                                            >
                                                {botStatus.mode === 'short' ? 'Mkt Close' : 'Mkt Sell'}
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isEmergencySelling}
                                                onClick={() => onEmergencySell('limit')}
                                                className="py-2 rounded-xl bg-slate-100 dark:bg-white/[0.08] text-slate-900 dark:text-white border border-slate-200 dark:border-white/[0.12] text-[10.5px] font-bold uppercase active:scale-95 cursor-pointer disabled:opacity-50"
                                            >
                                                {botStatus.mode === 'short' ? 'Lim Close' : 'Lim Sell'}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </>
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-center py-4 px-3 gap-2.5">
                                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500">
                                    <Zap className="w-5 h-5" />
                                </div>
                                <div>
                                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                                        No Active WallHunter Bot
                                    </div>
                                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 font-sans">
                                        Deploy autonomous L2 whale wall sniper on {symbol}
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={onOpenWallHunterModal}
                                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 text-white text-xs font-bold uppercase tracking-wider shadow-md active:scale-95 cursor-pointer"
                                >
                                    Deploy WallHunter Bot
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'logs' && (
                    <div className="flex-1 min-h-0 overflow-hidden">
                        <BotLogsTab botId={selectedHudBotId} />
                    </div>
                )}
            </div>
        </section>
    );
};

/* ============================================================================
   4. THUMB-ZONE FIXED BOTTOM COMMAND BAR (Replaces overlapping floating dock)
   ============================================================================ */
interface MobileBottomCommandBarProps {
    isSplitOpen: boolean;
    activeSplitTab: MobileSplitTab;
    onOpenSplitTab: (tab: MobileSplitTab) => void;
    totalWalls: number;
    selectedHudBotId: number | null;
    isManualTradeOpen: boolean;
    onOpenManualTrade: () => void;
    onOpenWallBot: () => void;
    isToolsSheetOpen: boolean;
    onToggleToolsSheet: () => void;
    activeToolsCount: number;
}

export const MobileBottomCommandBar: React.FC<MobileBottomCommandBarProps> = ({
    isSplitOpen,
    activeSplitTab,
    onOpenSplitTab,
    totalWalls,
    selectedHudBotId,
    isManualTradeOpen,
    onOpenManualTrade,
    onOpenWallBot,
    isToolsSheetOpen,
    onToggleToolsSheet,
    activeToolsCount,
}) => {
    const isBookActive = isSplitOpen && activeSplitTab === 'book';
    const isWallsActive = isSplitOpen && activeSplitTab === 'walls';
    const isBotActive = isSplitOpen && activeSplitTab === 'bot';

    return (
        <nav
            aria-label="Mobile WallHunter Command Bar"
            className="cosmo-mobile-bottom-dock shrink-0 z-30 bg-white dark:bg-[#080C15] border-t border-slate-200 dark:border-white/[0.1] px-2 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))]"
        >
            <div className="grid grid-cols-5 items-center gap-1.5">
                {/* 1. L2 Book */}
                <button
                    type="button"
                    onClick={() => onOpenSplitTab('book')}
                    className={`h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors active:scale-95 cursor-pointer border ${
                        isBookActive
                            ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                            : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                    }`}
                >
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <span className="text-[9.5px] font-mono font-bold leading-none">L2 Book</span>
                </button>

                {/* 2. Wall Radar */}
                <button
                    type="button"
                    onClick={() => onOpenSplitTab('walls')}
                    className={`relative h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors active:scale-95 cursor-pointer border ${
                        isWallsActive
                            ? 'bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-300'
                            : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                    }`}
                >
                    {totalWalls > 0 && (
                        <span className="absolute top-1 right-1.5 px-1 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[8px] font-mono font-extrabold leading-tight">
                            {totalWalls > 99 ? '99+' : totalWalls}
                        </span>
                    )}
                    <Layers className="w-4 h-4 shrink-0" />
                    <span className="text-[9.5px] font-mono font-bold leading-none">Walls</span>
                </button>

                {/* 3. Primary Trade CTA */}
                <button
                    type="button"
                    onClick={onOpenManualTrade}
                    className={`h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md active:scale-95 cursor-pointer border border-emerald-400/30 ${
                        isManualTradeOpen ? 'ring-2 ring-emerald-400/60' : ''
                    }`}
                >
                    <Zap className="w-4 h-4 shrink-0" />
                    <span className="text-[10px] font-mono font-extrabold uppercase tracking-wide leading-none">
                        Trade
                    </span>
                </button>

                {/* 4. WallBot */}
                <button
                    type="button"
                    onClick={onOpenWallBot}
                    className={`relative h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors active:scale-95 cursor-pointer border ${
                        selectedHudBotId
                            ? isBotActive
                                ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                    }`}
                >
                    {selectedHudBotId && (
                        <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-emerald-400" />
                    )}
                    <Bot className="w-4 h-4 shrink-0" />
                    <span className="text-[9.5px] font-mono font-bold leading-none">
                        {selectedHudBotId ? `Bot #${selectedHudBotId}` : 'WallBot'}
                    </span>
                </button>

                {/* 5. Pro Tools Bottom Sheet */}
                <button
                    type="button"
                    onClick={onToggleToolsSheet}
                    className={`relative h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors active:scale-95 cursor-pointer border ${
                        isToolsSheetOpen
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-500/40'
                            : 'bg-slate-50 dark:bg-white/[0.03] border-transparent text-slate-600 dark:text-slate-400'
                    }`}
                >
                    {activeToolsCount > 0 && !isToolsSheetOpen && (
                        <span className="absolute top-1 right-1.5 px-1 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-[8px] font-mono font-extrabold leading-tight">
                            {activeToolsCount}
                        </span>
                    )}
                    <SlidersHorizontal className="w-4 h-4 shrink-0" />
                    <span className="text-[9.5px] font-mono font-bold leading-none">Tools</span>
                </button>
            </div>
        </nav>
    );
};

/* ============================================================================
   5. PRO SAAS MOBILE TOOLS & SETTINGS BOTTOM SHEET
   ============================================================================ */
interface MobileToolsBottomSheetProps {
    isOpen: boolean;
    onClose: () => void;
    symbol: string;
    workspacePreset: HeatmapWorkspacePreset;
    onApplyWorkspacePreset: (preset: Exclude<HeatmapWorkspacePreset, 'custom'>) => void;
    onOpenQuickStart?: () => void;
    hidePriceScale: boolean;
    onToggleHidePriceScale: () => void;
    advancedMetrics: AdvancedMetricsSettings;
    onAdvancedMetricsChange: (settings: Partial<AdvancedMetricsSettings>) => void;
    activeMLModelId: string | null;
    setActiveMLModelId: (id: string | null) => void;
    volumeThreshold: number;
    setVolumeThreshold: (v: number) => void;
    volumeMode: 'base' | 'quote';
    setVolumeMode: (m: 'base' | 'quote') => void;
    showHeatmap: boolean;
    showVPVR: boolean;
    showFootprint: boolean;
    showCVD: boolean;
    showLastPriceLine: boolean;
    showBidAsk: boolean;
    showMarkPrice: boolean;
    showCrosshairDelta: boolean;
    hasMarkPrice: boolean;
    onToggleHeatmap: () => void;
    onToggleVPVR: () => void;
    onToggleFootprint: () => void;
    onToggleCVD: () => void;
    onToggleLastPriceLine: () => void;
    onToggleBidAsk: () => void;
    onToggleMarkPrice: () => void;
    onToggleCrosshairDelta: () => void;
    onOpenTAIndicators: () => void;
    onOpenScanner: () => void;
    onOpenAIBot: () => void;
    onOpenPredict: () => void;
    onOpenLogs: () => void;
    onOpenOrderBookSheet: () => void;
    onOpenMiniChart: () => void;
    onAddChart: () => void;
    isAddChartDisabled: boolean;
    chartsCount: number;
}

export const MobileToolsBottomSheet: React.FC<MobileToolsBottomSheetProps> = ({
    isOpen,
    onClose,
    symbol,
    workspacePreset,
    onApplyWorkspacePreset,
    onOpenQuickStart,
    hidePriceScale,
    onToggleHidePriceScale,
    advancedMetrics,
    onAdvancedMetricsChange,
    activeMLModelId,
    setActiveMLModelId,
    volumeThreshold,
    setVolumeThreshold,
    volumeMode,
    setVolumeMode,
    showHeatmap,
    showVPVR,
    showFootprint,
    showCVD,
    showLastPriceLine,
    showBidAsk,
    showMarkPrice,
    showCrosshairDelta,
    hasMarkPrice,
    onToggleHeatmap,
    onToggleVPVR,
    onToggleFootprint,
    onToggleCVD,
    onToggleLastPriceLine,
    onToggleBidAsk,
    onToggleMarkPrice,
    onToggleCrosshairDelta,
    onOpenTAIndicators,
    onOpenScanner,
    onOpenAIBot,
    onOpenPredict,
    onOpenLogs,
    onOpenOrderBookSheet,
    onOpenMiniChart,
    onAddChart,
    isAddChartDisabled,
    chartsCount,
}) => {
    if (!isOpen || typeof document === 'undefined') return null;

    return createPortal(
        <div className="fixed inset-0 z-[99980] flex flex-col justify-end">
            {/* Backdrop */}
            <div
                className="cosmo-phone-glass-backdrop absolute inset-0 bg-slate-950/65"
                onClick={onClose}
                aria-hidden="true"
            />

            {/* Bottom Sheet */}
            <div
                className="cosmo-phone-glass-sheet relative w-full max-h-[84dvh] rounded-t-3xl bg-white dark:bg-[#090D16] border-t border-slate-200 dark:border-white/[0.12] shadow-[0_-16px_48px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Grab Handle + Header */}
                <div className="pt-2.5 pb-2 px-4 border-b border-slate-200 dark:border-white/[0.08] shrink-0">
                    <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mb-2.5" />
                    <div className="flex items-center justify-between">
                        <div>
                            <h3 className="text-xs font-mono font-extrabold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                                <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-500" />
                                <span>WallHunter Command Tools</span>
                            </h3>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                Presets, AI Intelligence, Chart Axis &amp; Overlays
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close tools sheet"
                            className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Scrollable Body */}
                <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4 custom-scrollbar touch-pan-y pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                    {/* Section 1: Workspace Presets + Price Scale Column Toggle */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between gap-1.5">
                            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                                Workspace Modes &amp; Axis
                            </span>
                            <div className="flex items-center gap-1.5">
                                {onOpenQuickStart && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            onOpenQuickStart();
                                        }}
                                        className="px-2 py-1 rounded-lg border border-indigo-500/35 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[10px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer active:scale-95"
                                    >
                                        <Rocket className="w-3 h-3" />
                                        <span>Guide</span>
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={onToggleHidePriceScale}
                                    className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                        hidePriceScale
                                            ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                                            : 'bg-slate-100 dark:bg-white/[0.05] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200'
                                    }`}
                                >
                                    {hidePriceScale ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                                    <span>Axis: {hidePriceScale ? 'Off' : 'On'}</span>
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            {(
                                [
                                    {
                                        id: 'breakout_pro',
                                        label: 'Safe BRK',
                                        desc: 'Zone + Spike Shield',
                                        icon: ShieldAlert,
                                        activeCls: 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300',
                                    },
                                    {
                                        id: 'scalping',
                                        label: 'Scalp',
                                        desc: 'Heatmap + CVD',
                                        icon: Zap,
                                        activeCls: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
                                    },
                                    {
                                        id: 'wallhunter',
                                        label: 'WallHunter',
                                        desc: 'VPVR + Spoof',
                                        icon: Crosshair,
                                        activeCls: 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300',
                                    },
                                    {
                                        id: 'clean',
                                        label: 'Clean',
                                        desc: 'Pure Candles',
                                        icon: Sparkles,
                                        activeCls: 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300',
                                    },
                                ] as const
                            ).map((p) => {
                                const Icon = p.icon;
                                const active = workspacePreset === p.id;
                                return (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => {
                                            onApplyWorkspacePreset(p.id);
                                            onClose();
                                        }}
                                        className={`p-2.5 rounded-xl border text-left transition-colors active:scale-95 cursor-pointer ${
                                            active
                                                ? p.activeCls
                                                : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300'
                                        }`}
                                    >
                                        <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold">
                                            <Icon className="w-3.5 h-3.5 shrink-0" />
                                            <span>{p.label}</span>
                                        </div>
                                        <div className="text-[9.5px] opacity-75 mt-0.5 truncate">{p.desc}</div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Section 2: Intelligence & Execution Apps */}
                    <div className="space-y-2">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                            Trading &amp; AI Modules
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                            {[
                                {
                                    label: 'TA Matrix',
                                    icon: BarChart3,
                                    color: 'text-teal-500 bg-teal-500/15 border-teal-500/25',
                                    disabled: false,
                                    action: () => {
                                        onClose();
                                        onOpenTAIndicators();
                                    },
                                },
                                {
                                    label: 'Scanner',
                                    icon: Flame,
                                    color: 'text-amber-500 bg-amber-500/15 border-amber-500/25',
                                    disabled: false,
                                    action: () => {
                                        onClose();
                                        onOpenScanner();
                                    },
                                },
                                {
                                    label: 'AI Deploy',
                                    icon: BrainCircuit,
                                    color: 'text-fuchsia-500 bg-fuchsia-500/15 border-fuchsia-500/25',
                                    disabled: false,
                                    action: () => {
                                        onClose();
                                        onOpenAIBot();
                                    },
                                },
                                {
                                    label: 'Predict',
                                    icon: Crosshair,
                                    color: 'text-indigo-500 bg-indigo-500/15 border-indigo-500/25',
                                    disabled: false,
                                    action: () => {
                                        onClose();
                                        onOpenPredict();
                                    },
                                },
                                {
                                    label: 'Bot Logs',
                                    icon: Terminal,
                                    color: 'text-sky-500 bg-sky-500/15 border-sky-500/25',
                                    disabled: false,
                                    action: () => {
                                        onClose();
                                        onOpenLogs();
                                    },
                                },
                                {
                                    label: 'L2 Sheet',
                                    icon: BookOpen,
                                    color: 'text-cyan-500 bg-cyan-500/15 border-cyan-500/25',
                                    disabled: false,
                                    action: () => {
                                        onClose();
                                        onOpenOrderBookSheet();
                                    },
                                },
                                {
                                    label: 'Mini Chart',
                                    icon: CandlestickChart,
                                    color: 'text-violet-500 bg-violet-500/15 border-violet-500/25',
                                    disabled: false,
                                    action: () => {
                                        onClose();
                                        onOpenMiniChart();
                                    },
                                },
                                {
                                    label: `Chart ${chartsCount}/4`,
                                    icon: Plus,
                                    color: 'text-emerald-500 bg-emerald-500/15 border-emerald-500/25',
                                    disabled: isAddChartDisabled,
                                    action: () => {
                                        onAddChart();
                                        onClose();
                                    },
                                },
                            ].map((item) => {
                                const Icon = item.icon;
                                return (
                                    <button
                                        key={item.label}
                                        type="button"
                                        disabled={item.disabled}
                                        onClick={item.action}
                                        className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] active:scale-95 disabled:opacity-45 cursor-pointer"
                                    >
                                        <span
                                            className={`w-8 h-8 rounded-xl border flex items-center justify-center ${item.color}`}
                                        >
                                            <Icon className="w-4 h-4" />
                                        </span>
                                        <span className="text-[9.5px] font-mono font-bold text-slate-700 dark:text-slate-200 truncate max-w-full">
                                            {item.label}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Section 3: OrderFlow Pro Suite & ML Indicators */}
                    <div className="space-y-2">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                            Pro Suites &amp; Whale Filter
                        </span>
                        <div className="grid grid-cols-2 gap-2">
                            <AdvancedMetricsDropdown
                                settings={advancedMetrics}
                                onSettingsChange={onAdvancedMetricsChange}
                                isPhoneMobileUI
                            />
                            <MLIndicatorsDropdown
                                activeModelId={activeMLModelId}
                                onSelectModel={setActiveMLModelId}
                                symbol={symbol}
                                isPhoneMobileUI
                            />
                        </div>
                        <VolumeFilterControl
                            threshold={volumeThreshold}
                            onThresholdChange={setVolumeThreshold}
                            mode={volumeMode}
                            onModeChange={setVolumeMode}
                            isPhoneMobileUI
                            mobileTrailingSlot={
                                <button
                                    type="button"
                                    onClick={() => {
                                        onAddChart();
                                        onClose();
                                    }}
                                    disabled={isAddChartDisabled}
                                    className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-1 rounded-md border bg-white dark:bg-white/[0.05] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-white/[0.1] disabled:opacity-45 cursor-pointer whitespace-nowrap"
                                >
                                    <Plus className="w-3 h-3" />
                                    <span>Chart {chartsCount}/4</span>
                                </button>
                            }
                        />
                    </div>

                    {/* Section 4: Chart Overlays & Price Lines */}
                    <div className="space-y-2">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-slate-400">
                            Chart Layers &amp; Reference Lines
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                            {[
                                { label: 'L2 Heatmap', active: showHeatmap, onClick: onToggleHeatmap },
                                { label: 'VPVR Profile', active: showVPVR, onClick: onToggleVPVR },
                                { label: 'Footprint', active: showFootprint, onClick: onToggleFootprint },
                                { label: 'CVD Sub-Pane', active: showCVD, onClick: onToggleCVD },
                                { label: 'Last Price Line', active: showLastPriceLine, onClick: onToggleLastPriceLine },
                                { label: 'BBO Spread Lines', active: showBidAsk, onClick: onToggleBidAsk },
                                ...(hasMarkPrice
                                    ? [{ label: 'Mark Price Line', active: showMarkPrice, onClick: onToggleMarkPrice }]
                                    : []),
                                { label: 'Δ% Crosshair Ruler', active: showCrosshairDelta, onClick: onToggleCrosshairDelta },
                            ].map((opt) => (
                                <button
                                    key={opt.label}
                                    type="button"
                                    onClick={opt.onClick}
                                    className={`px-3 py-2 rounded-xl border text-[10.5px] font-mono font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                        opt.active
                                            ? 'bg-cyan-500/12 border-cyan-500/35 text-cyan-700 dark:text-cyan-300'
                                            : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400'
                                    }`}
                                >
                                    <span className="truncate">{opt.label}</span>
                                    <span
                                        className={`w-2 h-2 rounded-full shrink-0 ${
                                            opt.active ? 'bg-cyan-400' : 'bg-slate-300 dark:bg-slate-700'
                                        }`}
                                    />
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

/* ============================================================================
   6. COMPACT OPAQUE BINANCE-STYLE MOBILE CANDLESTICK TOOLTIP
   ============================================================================ */
export interface MobileCandlestickTooltipProps {
    candle: TooltipCandleData | null;
    position: { x: number; y: number } | null;
    chartContainerRef: React.RefObject<HTMLDivElement | null>;
    leftAxisOffset?: number;
    rightAxisOffset?: number;
    topLeftSafeOffset?: number;
    topRightSafeOffset?: number;
}

const formatMobileCandlePrice = (p: number): string => {
    if (!Number.isFinite(p)) return '0.00';
    const abs = Math.abs(p);
    if (abs === 0) return '0.00';
    if (abs >= 1000) {
        return p.toLocaleString('en-US', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 2,
        });
    }
    if (abs >= 10) return p.toFixed(2);
    if (abs >= 1) return p.toFixed(4);
    if (abs >= 0.0001) return p.toFixed(6);
    return p.toFixed(8);
};

const formatMobileCandleVol = (v: number): string => {
    if (!Number.isFinite(v) || v <= 0) return '0';
    if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e5) return `${(v / 1e3).toFixed(1)}K`;
    if (v >= 100) {
        return v.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    }
    return v.toFixed(2);
};

const formatMobileCandleTurnover = (v: number): string => {
    if (!Number.isFinite(v) || v <= 0) return '0';
    if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
    return v.toFixed(2);
};

export const MobileCandlestickTooltip: React.FC<MobileCandlestickTooltipProps> = ({
    candle,
    position,
    chartContainerRef,
    leftAxisOffset = 0,
    rightAxisOffset = 46,
    topLeftSafeOffset = 6,
    topRightSafeOffset = 34,
}) => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const tooltipRef = useRef<HTMLDivElement>(null);
    const [dockPos, setDockPos] = useState<{ left: number; top: number } | null>(null);

    useLayoutEffect(() => {
        if (!candle || !position || !chartContainerRef.current) {
            setDockPos(null);
            return;
        }
        const containerEl = chartContainerRef.current;
        const containerWidth = containerEl.clientWidth || 360;
        const containerHeight = containerEl.clientHeight || 320;
        const cardWidth = tooltipRef.current?.offsetWidth || 124;
        const cardHeight = tooltipRef.current?.offsetHeight || 144;

        const minX = leftAxisOffset + 6;
        const maxRightEdge = Math.max(minX + cardWidth, containerWidth - rightAxisOffset - 6);
        const touchX = position.x + leftAxisOffset;
        const plotMidX = (minX + maxRightEdge) / 2;

        // Dock in the opposite top corner from the user's finger (Binance mobile behavior)
        const dockLeftSide = touchX > plotMidX;
        const nextLeft = dockLeftSide ? minX : Math.max(minX, maxRightEdge - cardWidth);
        const preferredTop = dockLeftSide ? topLeftSafeOffset : topRightSafeOffset;
        const nextTop = Math.max(4, Math.min(preferredTop, Math.max(4, containerHeight - cardHeight - 4)));

        setDockPos((prev) =>
            prev && prev.left === nextLeft && prev.top === nextTop
                ? prev
                : { left: nextLeft, top: nextTop }
        );
    }, [candle, position, chartContainerRef, leftAxisOffset, rightAxisOffset, topLeftSafeOffset, topRightSafeOffset]);

    if (!candle || !position) return null;

    const change = candle.close - candle.open;
    const isBullish = change >= 0;
    const percentChange = candle.open > 0 ? (change / candle.open) * 100 : 0;
    const rangePct = candle.open > 0 ? (Math.max(0, candle.high - candle.low) / candle.open) * 100 : 0;
    const turnover = candle.volume > 0 && candle.close > 0 ? candle.volume * candle.close : 0;

    const timeMs = candle.time > 1e11 ? candle.time : candle.time * 1000;
    const dateObj = new Date(timeMs);
    const mm = (dateObj.getUTCMonth() + 1).toString().padStart(2, '0');
    const dd = dateObj.getUTCDate().toString().padStart(2, '0');
    const hh = dateObj.getUTCHours().toString().padStart(2, '0');
    const min = dateObj.getUTCMinutes().toString().padStart(2, '0');
    const sec = dateObj.getUTCSeconds().toString().padStart(2, '0');
    const compactTime = sec !== '00' ? `${mm}-${dd},${hh}:${min}:${sec}` : `${mm}-${dd},${hh}:${min}`;

    const labelClass = isDark ? 'text-[#848E9C]' : 'text-slate-500';
    const valClass = isDark ? 'text-[#EAECEF]' : 'text-slate-900';
    const dirClass = isBullish
        ? isDark ? 'text-[#0ECB81]' : 'text-emerald-600'
        : isDark ? 'text-[#F6465D]' : 'text-rose-600';
    const borderClass = isDark ? 'border-[#2B3139]' : 'border-slate-300';
    const dividerClass = isDark ? 'bg-[#2B3139]' : 'bg-slate-200';
    const hasOrderflow =
        candle.delta !== undefined ||
        candle.buyPct !== undefined ||
        (candle.pocPrice !== undefined && candle.pocPrice > 0) ||
        Boolean(candle.spikeNewsMarker);

    const renderedLeft = dockPos ? dockPos.left : leftAxisOffset + 6;
    const renderedTop = dockPos ? dockPos.top : topLeftSafeOffset;

    return (
        <div
            ref={tooltipRef}
            style={{
                left: renderedLeft,
                top: renderedTop,
                backgroundColor: isDark ? '#161A25' : '#FFFFFF',
                backdropFilter: 'none',
                WebkitBackdropFilter: 'none',
            }}
            className={`absolute z-50 pointer-events-none select-none w-[124px] rounded-md border ${borderClass} shadow-lg px-2 py-1.5 font-mono text-[9.5px] leading-[1.32] tabular-nums`}
        >
            <div className="flex flex-col gap-[1px]">
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Time</span>
                    <span className={`${valClass} font-medium truncate`}>{compactTime}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Open</span>
                    <span className={`${valClass} font-medium`}>{formatMobileCandlePrice(candle.open)}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>High</span>
                    <span className={`${valClass} font-medium`}>{formatMobileCandlePrice(candle.high)}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Low</span>
                    <span className={`${valClass} font-medium`}>{formatMobileCandlePrice(candle.low)}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Close</span>
                    <span className={`${valClass} font-semibold`}>{formatMobileCandlePrice(candle.close)}</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Chg</span>
                    <span className={`${dirClass} font-semibold`}>
                        {change > 0 ? '+' : ''}{formatMobileCandlePrice(change)}
                    </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>%Chg</span>
                    <span className={`${dirClass} font-semibold`}>
                        {percentChange > 0 ? '+' : ''}{percentChange.toFixed(2)}%
                    </span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Range</span>
                    <span className={`${valClass} font-medium`}>{rangePct.toFixed(2)}%</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                    <span className={labelClass}>Vol</span>
                    <span className={`${valClass} font-medium`}>{formatMobileCandleVol(candle.volume)}</span>
                </div>
                {turnover > 0 && (
                    <div className="flex items-center justify-between gap-1.5">
                        <span className={labelClass}>Txn</span>
                        <span className={`${valClass} font-medium`}>{formatMobileCandleTurnover(turnover)}</span>
                    </div>
                )}

                {hasOrderflow && (
                    <>
                        <div className={`w-full h-px my-0.5 ${dividerClass}`} />
                        {candle.delta !== undefined && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className={labelClass}>Delta</span>
                                <span
                                    className={`font-semibold ${
                                        candle.delta >= 0
                                            ? isDark ? 'text-[#0ECB81]' : 'text-emerald-600'
                                            : isDark ? 'text-[#F6465D]' : 'text-rose-600'
                                    }`}
                                >
                                    {formatCompactOrderflowNumber(candle.delta, true)}
                                </span>
                            </div>
                        )}
                        {candle.buyPct !== undefined && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className={labelClass}>Buy%</span>
                                <span className={`${valClass} font-medium`}>{candle.buyPct.toFixed(0)}%</span>
                            </div>
                        )}
                        {candle.pocPrice !== undefined && candle.pocPrice > 0 && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className={labelClass}>POC</span>
                                <span className={`${isDark ? 'text-amber-400' : 'text-amber-600'} font-semibold`}>
                                    {formatMobileCandlePrice(candle.pocPrice)}
                                </span>
                            </div>
                        )}
                        {candle.spikeNewsMarker && (
                            <div className="flex items-center justify-between gap-1.5">
                                <span className={labelClass}>Catalyst</span>
                                <span className={`${isDark ? 'text-sky-400' : 'text-sky-600'} font-semibold truncate`}>
                                    {candle.spikeNewsMarker.category === 'MACRO' ? 'Macro' : 'News'}{' '}
                                    {candle.spikeNewsMarker.moveAtrRatio.toFixed(1)}x
                                </span>
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

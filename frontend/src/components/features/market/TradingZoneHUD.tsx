import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, GripVertical, Lock, RotateCcw, Zap } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import type { TradingZoneMtfConfluence, TradingZoneResult } from '@/utils/tradingZonePro';

export interface TradingZoneBotSyncPayload {
    targetPrice: number;
    bias: 'long' | 'short' | 'auto';
    levelType: 'resistance' | 'support';
    confluenceScore: number;
    stateLabel: string;
}

interface TradingZoneHUDProps {
    chartId?: string;
    symbol?: string;
    interval?: string;
    visible: boolean;
    data: TradingZoneResult | null;
    mtfConfluence: TradingZoneMtfConfluence | null;
    showMtf?: boolean;
    isProUser?: boolean;
    alertsEnabled: boolean;
    isThermalGuard?: boolean;
    isCompactPhone?: boolean;
    topOffset?: number;
    rightOffset?: number;
    formatPrice: (price: number) => string;
    onToggleAlerts: () => void;
    onCreatePriceAlert?: (price: number, label: string) => void;
    onSnapPrice?: (price: number, label: string) => void;
    onSyncToBot?: (payload: TradingZoneBotSyncPayload) => void;
}

const formatCompactUsd = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return '$0';
    if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `$${(val / 1_000).toFixed(0)}K`;
    return `$${val.toFixed(0)}`;
};

export const TradingZoneHUD: React.FC<TradingZoneHUDProps> = ({
    chartId = 'main',
    symbol,
    interval,
    visible,
    data,
    mtfConfluence,
    showMtf = true,
    isProUser = true,
    alertsEnabled,
    isThermalGuard = false,
    isCompactPhone = false,
    topOffset = 8,
    rightOffset = 8,
    formatPrice,
    onToggleAlerts,
    onCreatePriceAlert,
    onSnapPrice,
    onSyncToBot,
}) => {
    const [collapsed, setCollapsed] = useState(false);

    const isActive = Boolean(visible && data);
    const hudWidth = isCompactPhone ? 242 : 292;

    const { modalContainerRef, handleStartDrag, resetPosition, containerStyle } = useFloatingModalDrag({
        isOpen: isActive,
        storageKey: `cosmo_trading_zone_hud_pos_${chartId}_v1`,
        defaultWidth: hudWidth,
        defaultHeight: collapsed ? 36 : 310,
        maxCapHeight: 460,
        compactMaxCapHeight: 390,
        initialPlacement: 'top-right',
        initialOffset: {
            top: Math.max(68, topOffset + 122),
            right: Math.max(12, rightOffset + 76),
        },
        minClampHeight: 36,
    });

    if (!isActive || !data || typeof document === 'undefined') return null;

    const isBreakout = data.state === 'BREAKOUT_CONFIRMED';
    const isBreakdown = data.state === 'BREAKDOWN_CONFIRMED';
    const isCoiling = data.state === 'COILING';
    const isTrap = data.state === 'FAKEOUT_BULL_TRAP' || data.state === 'FAKEOUT_BEAR_TRAP';

    const stateBadgeClass = isBreakout || data.state === 'TESTING_UPPER'
        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/35'
        : isBreakdown || data.state === 'TESTING_LOWER'
            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/35'
            : isCoiling
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35'
                : isTrap
                    ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/35'
                    : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/35';

    const mtfBadge = showMtf && mtfConfluence
        ? mtfConfluence.alignment === 'ALIGNED_BULL'
            ? { text: `MTF ${mtfConfluence.timeframe.toUpperCase()} BULL`, cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' }
            : mtfConfluence.alignment === 'ALIGNED_BEAR'
                ? { text: `MTF ${mtfConfluence.timeframe.toUpperCase()} BEAR`, cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' }
                : mtfConfluence.alignment === 'HTF_BLOCKED'
                    ? { text: `HTF ${mtfConfluence.timeframe.toUpperCase()} BLOCKED`, cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' }
                    : { text: `MTF ${mtfConfluence.timeframe.toUpperCase()} RANGE`, cls: 'bg-slate-500/15 text-slate-600 dark:text-gray-400 border-slate-500/30' }
        : null;

    const handleBotSync = () => {
        if (!onSyncToBot) return;
        const favorBull = isBreakout || data.state === 'TESTING_UPPER' || data.biasDirection === 'bullish';
        onSyncToBot({
            targetPrice: favorBull ? data.breakoutZone.triggerPrice : data.breakdownZone.triggerPrice,
            bias: favorBull ? 'long' : 'short',
            levelType: favorBull ? 'resistance' : 'support',
            confluenceScore: data.confirmationScore,
            stateLabel: data.stateLabel,
        });
    };

    const bullPct = data.biasPct;
    const bearPct = 100 - bullPct;

    return createPortal(
        <div
            ref={modalContainerRef}
            onMouseDown={handleStartDrag}
            onTouchStart={handleStartDrag}
            style={{
                ...containerStyle,
                touchAction: 'none',
            }}
            className={`fixed ${isCompactPhone ? 'w-[242px]' : 'w-[292px]'} max-w-[calc(100vw-12px)] z-[9990] pointer-events-auto select-none cursor-grab active:cursor-grabbing rounded-xl border border-slate-200 dark:border-white/10 overflow-y-auto custom-scrollbar ${
                isThermalGuard ? 'bg-white/95 dark:bg-[#090b10]/95' : 'bg-white/92 dark:bg-[#090b10]/88 backdrop-blur-md'
            } shadow-xl text-slate-800 dark:text-gray-100`}
        >
            {/* Header Bar */}
            <div
                onDoubleClick={resetPosition}
                title="Drag anywhere · Double-click to reset position"
                className="flex items-center justify-between gap-1.5 px-2.5 py-2 sm:py-1.5 border-b border-slate-200/70 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]"
            >
                <div className="flex items-center gap-1 min-w-0 pointer-events-none">
                    <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-gray-500 shrink-0" />
                    <span className="text-[10px] font-extrabold tracking-wider uppercase text-slate-700 dark:text-gray-200 truncate">
                        Trading Zone
                    </span>
                    {symbol && (
                        <span className="px-1 py-0.5 rounded text-[8px] font-mono font-bold bg-slate-200/80 dark:bg-white/10 text-slate-600 dark:text-gray-300 shrink-0">
                            {symbol.split(':')[0].replace('/USDT', '')}{interval ? `·${interval}` : ''}
                        </span>
                    )}
                    <span className="px-1 py-0.5 rounded text-[8px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25 shrink-0">
                        Q{data.activeZone.qualityScore}
                    </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            resetPosition();
                        }}
                        title="Reset HUD position"
                        className="p-1 rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-gray-400 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                        <RotateCcw className="w-2.5 h-2.5" />
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleAlerts();
                        }}
                        title={alertsEnabled ? 'Mute Trading Zone Alerts' : 'Enable Sound & Toast Alerts'}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold border transition-colors cursor-pointer ${
                            alertsEnabled
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                                : 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-gray-400 border-transparent hover:border-slate-300 dark:hover:border-white/20'
                        }`}
                    >
                        {alertsEnabled ? '🔔' : '🔕'}
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setCollapsed((c) => !c);
                        }}
                        title={collapsed ? 'Expand HUD' : 'Minimize HUD'}
                        className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-300 hover:bg-slate-200 dark:hover:bg-white/10 cursor-pointer"
                    >
                        {collapsed ? '▾' : '▴'}
                    </button>
                </div>
            </div>

            {!collapsed && (
                <div className="p-2 flex flex-col gap-1.5 text-[10px]">
                    {/* Live State + Confidence Row */}
                    <div className="flex items-center justify-between gap-1">
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold border truncate ${stateBadgeClass}`}>
                            {data.stateLabel}
                        </span>
                        <span className="font-mono font-bold text-[9.5px] text-slate-700 dark:text-gray-200 shrink-0">
                            Score {data.confirmationScore}%
                        </span>
                    </div>

                    {/* 3-Column Quant Telemetry */}
                    <div className="grid grid-cols-3 gap-1 font-mono bg-slate-100/80 dark:bg-white/[0.04] px-2 py-1 rounded-md text-[9px]">
                        <div>
                            <div className="text-slate-400 text-[7.5px] uppercase">Range</div>
                            <div className="font-bold text-slate-700 dark:text-gray-200">
                                {data.activeZone.widthPct.toFixed(2)}%
                                <span className="text-[8px] font-normal text-slate-400 ml-0.5">({data.activeZone.durationBars}b)</span>
                            </div>
                        </div>
                        <div>
                            <div className="text-slate-400 text-[7.5px] uppercase">Squeeze</div>
                            <div className={`font-bold ${data.isSqueezing ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-gray-200'}`}>
                                {data.squeezeScore}%{data.isSqueezing ? ' ⚡' : ''}
                            </div>
                        </div>
                        <div>
                            <div className="text-slate-400 text-[7.5px] uppercase">Vol / Pos</div>
                            <div className="font-bold text-slate-700 dark:text-gray-200">
                                {data.volumeRatio.toFixed(1)}x
                                <span className="text-[8px] font-normal text-slate-400 ml-0.5">{Math.round(data.pricePositionPct)}%</span>
                            </div>
                        </div>
                    </div>

                    {/* Directional Breakout Pressure Bar */}
                    <div className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between text-[8.5px] font-bold">
                            <span className="text-emerald-600 dark:text-emerald-400">BULL {bullPct}%</span>
                            <span className="text-slate-400 uppercase tracking-wider text-[7.5px]">Breakout Bias</span>
                            <span className="text-rose-600 dark:text-rose-400">BEAR {bearPct}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/10">
                            <div
                                className="h-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${bullPct}%` }}
                            />
                            <div
                                className="h-full bg-rose-500 transition-all duration-300"
                                style={{ width: `${bearPct}%` }}
                            />
                        </div>
                    </div>

                    {/* Key Zone & Trigger Levels (click any row to snap price into Manual Trade) */}
                    <div className="flex flex-col gap-0.5 font-mono text-[9px] bg-slate-50 dark:bg-white/[0.025] border border-slate-200/70 dark:border-white/10 rounded-lg p-1.5">
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onSnapPrice?.(data.breakoutZone.triggerPrice, 'Breakout Trigger');
                            }}
                            title="Click to snap Breakout Trigger price to Manual Trade"
                            className="flex items-center justify-between w-full px-1 py-0.5 rounded hover:bg-emerald-500/10 transition-colors cursor-pointer text-left"
                        >
                            <span className="text-emerald-600 dark:text-emerald-400 font-bold">▲ Breakout</span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                {formatPrice(data.breakoutZone.triggerPrice)}
                                <span className="text-[8px] text-slate-400 ml-1">TP1 {formatPrice(data.breakoutTargets.tp1)}</span>
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onSnapPrice?.(data.activeZone.poc, 'Trading Zone POC');
                            }}
                            title="Click to snap Zone POC price to Manual Trade"
                            className="flex items-center justify-between w-full px-1 py-0.5 border-y border-slate-200/60 dark:border-white/5 hover:bg-amber-500/10 transition-colors cursor-pointer text-left"
                        >
                            <span className="text-amber-600 dark:text-amber-400 font-bold">◆ Zone POC</span>
                            <span className="text-slate-700 dark:text-gray-200">
                                {formatPrice(data.activeZone.poc)}
                                <span className="text-[8px] text-slate-400 ml-1">
                                    ({data.activeZone.upperTouches}↑/{data.activeZone.lowerTouches}↓)
                                </span>
                            </span>
                        </button>
                        <button
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onSnapPrice?.(data.breakdownZone.triggerPrice, 'Breakdown Trigger');
                            }}
                            title="Click to snap Breakdown Trigger price to Manual Trade"
                            className="flex items-center justify-between w-full px-1 py-0.5 rounded hover:bg-rose-500/10 transition-colors cursor-pointer text-left"
                        >
                            <span className="text-rose-600 dark:text-rose-400 font-bold">▼ Breakdown</span>
                            <span className="font-bold text-rose-700 dark:text-rose-300">
                                {formatPrice(data.breakdownZone.triggerPrice)}
                                <span className="text-[8px] text-slate-400 ml-1">TP1 {formatPrice(data.breakdownTargets.tp1)}</span>
                            </span>
                        </button>
                    </div>

                    {/* MTF, L2 Wall, & Opportunistic Order-Flow / Liquidation Chips */}
                    {(mtfBadge || data.l2Confluence.active || data.orderFlowFusion?.active) && (
                        <div className="flex flex-wrap items-center gap-1">
                            {mtfBadge && (
                                <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold border ${mtfBadge.cls}`}>
                                    {mtfBadge.text}
                                </span>
                            )}
                            {data.l2Confluence.active && (
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8px] font-bold border ${
                                        data.l2Confluence.biasLabel === 'BULLISH_WALLS'
                                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                            : data.l2Confluence.biasLabel === 'BEARISH_WALLS'
                                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                                : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25'
                                    }`}
                                >
                                    L2 {formatCompactUsd(data.l2Confluence.bidWallUsd)}B / {formatCompactUsd(data.l2Confluence.askWallUsd)}A
                                </span>
                            )}
                            {data.orderFlowFusion?.cvdActive && (
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8px] font-bold border ${
                                        data.orderFlowFusion.cvdStatus === 'ORGANIC_BULL'
                                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                            : data.orderFlowFusion.cvdStatus === 'ORGANIC_BEAR'
                                                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                                : data.orderFlowFusion.cvdStatus === 'BEAR_DIVERGENCE' || data.orderFlowFusion.cvdStatus === 'BULL_DIVERGENCE'
                                                    ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/35'
                                                    : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25'
                                    }`}
                                >
                                    {data.orderFlowFusion.cvdLabel}
                                </span>
                            )}
                            {data.orderFlowFusion?.liqActive && (
                                <span
                                    className={`px-1.5 py-0.5 rounded text-[8px] font-bold border ${
                                        data.orderFlowFusion.liqFlag === 'LIQ_SWEEP_TRAP_RISK'
                                            ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 border-purple-500/35'
                                            : data.orderFlowFusion.liqFlag === 'SHORT_LIQ_MAGNET'
                                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                                                : data.orderFlowFusion.liqFlag === 'LONG_LIQ_MAGNET'
                                                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30'
                                                    : 'bg-slate-500/10 text-slate-600 dark:text-gray-300 border-slate-500/25'
                                    }`}
                                >
                                    {data.orderFlowFusion.liqLabel}
                                </span>
                            )}
                        </div>
                    )}

                    {/* Action Buttons: One-Click Alerts & Bot Sync */}
                    <div className="grid grid-cols-3 gap-1 pt-0.5">
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onCreatePriceAlert(data.breakoutZone.triggerPrice, 'Trading Zone Breakout');
                                }}
                                className="flex items-center justify-center gap-1 px-1.5 py-1 rounded-md text-[8.5px] font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer"
                            >
                                <Bell className="w-2.5 h-2.5" />
                                Alert BRK
                            </button>
                        )}
                        {onCreatePriceAlert && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onCreatePriceAlert(data.breakdownZone.triggerPrice, 'Trading Zone Breakdown');
                                }}
                                className="flex items-center justify-center gap-1 px-1.5 py-1 rounded-md text-[8.5px] font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-500/30 transition-colors cursor-pointer"
                            >
                                <Bell className="w-2.5 h-2.5" />
                                Alert BKD
                            </button>
                        )}
                        {onSyncToBot && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleBotSync();
                                }}
                                title={isProUser ? 'Sync Breakout/Breakdown trigger to WallHunter Bot' : 'Pro plan required for Bot Sync'}
                                className={`flex items-center justify-center gap-1 px-1.5 py-1 rounded-md text-[8.5px] font-bold shadow-sm transition-colors cursor-pointer ${
                                    isProUser
                                        ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                        : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-300 hover:bg-slate-300 dark:hover:bg-white/15'
                                }`}
                            >
                                {isProUser ? <Zap className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                                Sync Bot
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>,
        document.body
    );
};

import React, { FC } from 'react';
import { createPortal } from 'react-dom';
import {
    GripVertical,
    X,
    Sparkles,
    Zap,
    Minus,
    Maximize2,
    Shield,
    Target,
    Layers,
    Activity,
    Cpu,
    Settings2,
    Rocket,
    ArrowRight,
} from 'lucide-react';
import { WallHunterPresetBar } from './WallHunterPresetBar';
import { WALLHUNTER_PRESETS } from './wallHunterPresets';
import { useWallHunterModal } from './wallhunter/useWallHunterModal';
import { WallHunterBasicTab } from './wallhunter/WallHunterBasicTab';
import { WallHunterTriggersTab } from './wallhunter/WallHunterTriggersTab';
import { WallHunterRiskTab } from './wallhunter/WallHunterRiskTab';
import { WallHunterAdvancedTab } from './wallhunter/WallHunterAdvancedTab';
import { WallHunterFooterDock } from './wallhunter/WallHunterFooterDock';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

export const WallHunterModal: FC<{
    isOpen: boolean;
    onClose: () => void;
    symbol: string;
    exchange?: string;
    bids?: any[];
    asks?: any[];
    onDeploySuccess?: (botId: number) => void;
}> = ({ isOpen, onClose, symbol, exchange = 'binance', bids = [], asks = [], onDeploySuccess }) => {
    const {
        isThermalGuardActive,
        savedKeys,
        isLoading,
        errorMsg,
        activeTab,
        setActiveTab,
        uiMode,
        handleChangeUiMode,
        activePresetId,
        handleApplyPreset,
        useNativeTokenFee,
        setUseNativeTokenFee,
        liveFeeRate,
        mlModels,
        modalPos,
        modalContainerRef,
        handleStartDrag,
        isMinimized,
        setIsMinimized,
        tradingMode,
        setTradingMode,
        strategyMode,
        setStrategyMode,
        isFutures,
        isShortMode,
        tradeDirection,
        availableExchanges,
        cleanQuoteAsset,
        currencyPrefix,
        currencySuffix,
        displayDigits,
        dynamicStep,
        dynamicMax,
        currentPrice,
        effectiveProxySymbol,
        feeRate,
        feeUSD,
        tradeValue,
        spreadPct,
        grossProfitUSD,
        netProfitUSD,
        netProfitPct,
        existingBot,
        deployMode,
        setDeployMode,
        form,
        setForm,
        handleFormChange,
        handleAutoDetect,
        handleDeploy,
        triggersArmedCount,
        riskArmedCount,
        advArmedCount,
    } = useWallHunterModal({ isOpen, onClose, symbol, exchange, bids, asks, onDeploySuccess });

    const { isPhoneMobileUI } = useDeviceProfile();

    if (!isOpen) return null;

    const isPhoneSheet = isPhoneMobileUI && !isMinimized;

    return createPortal(
        <>
        {isPhoneSheet && (
            <div
                className="fixed inset-0 bg-slate-950/60 z-[99998]"
                onClick={onClose}
                aria-hidden="true"
            />
        )}
        <div
            ref={modalContainerRef}
            onAnimationEnd={(e) => {
                if (e.target === e.currentTarget) {
                    (e.currentTarget as HTMLElement).style.animation = 'none';
                    (e.currentTarget as HTMLElement).style.willChange = 'transform';
                }
            }}
            style={
                isPhoneSheet
                    ? {
                        left: 0,
                        right: 0,
                        bottom: 0,
                        top: 'auto',
                        transform: 'none',
                        maxHeight: '88dvh',
                        contain: 'layout paint style',
                        backfaceVisibility: 'hidden',
                    }
                    : {
                        left: 0,
                        top: 0,
                        transform: `translate3d(${modalPos.x}px, ${modalPos.y}px, 0)`,
                        maxHeight: typeof window !== 'undefined'
                            ? (() => {
                                const vh = window.visualViewport?.height || window.innerHeight;
                                const vw = window.visualViewport?.width || window.innerWidth;
                                const isSmall = vh < 920 || vw < 1200;
                                const cap = isSmall ? 720 : 778;
                                return `${Math.max(300, Math.min(cap, Math.round(vh - (isSmall ? 14 : 24))))}px`;
                            })()
                            : '778px',
                        willChange: 'transform',
                        contain: 'layout paint style',
                        backfaceVisibility: 'hidden',
                    }
            }
            className={`cosmo-theme-modal fixed ${
                isPhoneSheet
                    ? 'w-full max-w-full rounded-t-3xl rounded-b-none border-t border-x-0 border-b-0'
                    : `${isMinimized ? 'w-[456px]' : 'w-[610px]'} max-w-[calc(100vw-12px)] rounded-2xl border`
            } z-[99999] overflow-hidden transition-[width,background-color,border-color] duration-200 select-none flex flex-col animate-cosmo-modal-fast ${
                isThermalGuardActive
                    ? 'bg-[#090d16]/95 border-white/[0.12] shadow-[0_14px_36px_rgba(0,0,0,0.92)]'
                    : 'bg-[#080c15]/95 bg-gradient-to-b from-[#111827]/90 via-[#0a0f1a]/[0.97] to-[#060911]/[0.99] border-white/[0.11] shadow-[0_20px_52px_-8px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.04),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl'
            }`}
        >
            {isPhoneSheet && (
                <div className="pt-2 pb-1 flex justify-center shrink-0">
                    <span className="w-10 h-1 rounded-full bg-white/20" />
                </div>
            )}
            {/* Top Semantic Warm Amber Hairline Accent */}
            <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-amber-400/80 to-transparent shrink-0" />

            {isMinimized ? (
                /* ULTRA-SLIM INSTITUTIONAL BOT HUD PILL */
                <div
                    onMouseDown={handleStartDrag}
                    onTouchStart={handleStartDrag}
                    style={{ touchAction: 'none' }}
                    className="px-3 py-2 space-y-2 relative z-10 cursor-grab active:cursor-grabbing select-none"
                    title="Drag to move HUD"
                >
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 pointer-events-none flex-wrap">
                            <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                            <span className="font-bold text-slate-100 text-[12px] tracking-tight truncate max-w-[115px]">
                                {form.botName || form.symbol || symbol || 'WallHunter'}
                            </span>
                            <span className={`text-[9px] uppercase px-1.5 py-[2px] rounded-md font-mono tabular-nums font-semibold border leading-none shrink-0 ${
                                tradingMode === 'futures'
                                    ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                                    : 'bg-white/[0.05] border-white/[0.1] text-slate-300'
                            }`}>
                                {tradingMode === 'futures' ? `${form.leverage || 5}x FUT` : 'SPOT'}
                            </span>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setForm(prev => ({ ...prev, isPaper: !prev.isPaper }));
                                }}
                                onPointerDown={(e) => e.stopPropagation()}
                                className={`pointer-events-auto text-[9px] uppercase px-1.5 py-[2px] rounded-md font-mono font-bold border leading-none shrink-0 cursor-pointer transition-colors ${
                                    form.isPaper
                                        ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-400/35 text-emerald-300'
                                        : 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/45 text-rose-300'
                                }`}
                                title="Click to toggle SIM (Paper) / REAL (Live API)"
                            >
                                {form.isPaper ? 'SIM' : 'REAL'}
                            </button>
                            {currentPrice > 0 && (
                                <span className="text-slate-100 font-mono tabular-nums text-[11.5px] font-semibold shrink-0">
                                    <span className="text-slate-500 font-normal">$</span>
                                    {currentPrice >= 1 ? currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : currentPrice}
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0" data-no-drag="true" onPointerDown={(e) => e.stopPropagation()}>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleAutoDetect();
                                }}
                                className="p-1 rounded-md bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 text-amber-300 cursor-pointer transition-colors"
                                title="Auto-Detect Optimal Parameters"
                            >
                                <Sparkles className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setIsMinimized(false);
                                }}
                                className="p-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.09] text-slate-200 hover:text-white cursor-pointer transition-colors"
                                title="Expand WallHunter Bot Terminal"
                            >
                                <Maximize2 className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onClose();
                                }}
                                className="p-1 rounded-md bg-transparent hover:bg-rose-500/20 border border-transparent hover:border-rose-500/35 text-slate-400 hover:text-rose-300 cursor-pointer transition-colors"
                                title="Close"
                            >
                                <X className="w-3 h-3" />
                            </button>
                        </div>
                    </div>

                    <div
                        data-no-drag="true"
                        onMouseDown={(e) => e.stopPropagation()}
                        onTouchStart={(e) => e.stopPropagation()}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#050810]/90 border border-white/[0.08]"
                    >
                        <div className="flex items-center gap-2 text-[10px] font-mono tabular-nums min-w-0 flex-wrap">
                            <button
                                type="button"
                                onClick={() => { setActiveTab('basic'); setIsMinimized(false); }}
                                className="text-slate-100 hover:text-white font-semibold cursor-pointer"
                                title="Edit Allocation & Strategy"
                            >
                                {currencyPrefix}{form.amount}{currencySuffix}
                            </button>
                            <span className="text-slate-600">·</span>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('triggers'); setIsMinimized(false); }}
                                className="inline-flex items-center gap-1 text-emerald-300 hover:text-emerald-200 font-semibold cursor-pointer"
                                title="Edit Entry Triggers"
                            >
                                <Target className="w-3 h-3 text-emerald-400 shrink-0" />
                                <span>{triggersArmedCount}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('risk'); setIsMinimized(false); }}
                                className="inline-flex items-center gap-1 text-slate-300 hover:text-white font-semibold cursor-pointer"
                                title="Edit Risk Guards"
                            >
                                <Shield className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{riskArmedCount}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('advanced'); setIsMinimized(false); }}
                                className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-semibold cursor-pointer"
                                title="Edit Quant Modules"
                            >
                                <Activity className="w-3 h-3 text-amber-400 shrink-0" />
                                <span>{advArmedCount}</span>
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleDeploy}
                            disabled={isLoading}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer active:scale-95 transition-all shrink-0 border inline-flex items-center gap-1 ${
                                isLoading
                                    ? 'bg-slate-600 border-white/10 text-white opacity-70 cursor-not-allowed'
                                    : (existingBot && deployMode === 'update')
                                        ? 'bg-slate-200 hover:bg-white border-white/25 text-slate-950'
                                        : 'bg-amber-500 hover:bg-amber-400 border-amber-300/60 text-slate-950'
                            }`}
                        >
                            {isLoading ? (
                                <span>Working...</span>
                            ) : (existingBot && deployMode === 'update') ? (
                                <>
                                    <Settings2 className="w-3 h-3 shrink-0" />
                                    <span>Update</span>
                                </>
                            ) : tradingMode === 'futures' ? (
                                <>
                                    <Zap className="w-3 h-3 fill-current shrink-0" />
                                    <span>Deploy</span>
                                </>
                            ) : (
                                <>
                                    <Rocket className="w-3 h-3 shrink-0" />
                                    <span>Deploy</span>
                                </>
                            )}
                        </button>
                    </div>
                </div>
            ) : (
            <>
            {/* Unified SaaS Bot Command Header (Draggable Handle on Desktop/Tablet; fixed header in Phone Bottom Sheet) */}
            <div
                onMouseDown={isPhoneSheet ? undefined : handleStartDrag}
                onTouchStart={isPhoneSheet ? undefined : handleStartDrag}
                style={{ touchAction: isPhoneSheet ? 'auto' : 'none' }}
                className={`flex items-center justify-between px-3 py-2 border-b border-white/[0.08] bg-white/[0.02] ${isPhoneSheet ? '' : 'cursor-grab active:cursor-grabbing'} select-none shrink-0 gap-2`}
                title={isPhoneSheet ? undefined : 'Drag to move terminal'}
            >
                <div className="flex items-center gap-1.5 pointer-events-none min-w-0 flex-1 overflow-hidden">
                    <GripVertical className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                    <div className="flex flex-col text-left min-w-0 flex-1 overflow-hidden">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-bold text-slate-100 text-[13.5px] tracking-tight truncate max-w-[175px]">
                                {form.botName || form.symbol || symbol || 'WallHunter'}
                            </span>
                            <span className={`text-[9px] uppercase px-1.5 py-[2px] rounded-md font-mono tabular-nums font-semibold border leading-none shrink-0 whitespace-nowrap ${
                                tradingMode === 'futures'
                                    ? 'bg-amber-500/15 border-amber-400/35 text-amber-300'
                                    : 'bg-white/[0.05] border-white/[0.1] text-slate-300'
                            }`}>
                                {tradingMode === 'futures' ? `${form.leverage || 5}x ${(form.marginMode || 'iso').toUpperCase().slice(0, 3)}` : 'SPOT'}
                            </span>
                            <span className="text-[9px] uppercase px-1.5 py-[2px] rounded-md font-mono font-semibold border bg-white/[0.04] border-white/[0.08] text-slate-300 leading-none shrink-0 truncate max-w-[78px]">
                                {form.exchange?.toUpperCase() || exchange?.toUpperCase()}
                            </span>
                            {currentPrice > 0 && (
                                <span className="text-slate-100 font-mono tabular-nums text-[12px] font-semibold tracking-tight shrink-0 hidden sm:inline">
                                    <span className="text-slate-500 font-normal">$</span>
                                    {currentPrice >= 1 ? currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : currentPrice}
                                </span>
                            )}
                        </div>
                        <span className="text-[9.5px] text-slate-400 font-mono tracking-wide truncate">
                            L2 ORDER BOOK SNIPER · {form.selectedStrategy === 'cascading_bb' ? 'CASCADING BB' : 'L2 SCALPING'} · {tradeDirection.toUpperCase()}
                        </span>
                    </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            handleAutoDetect();
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        disabled={isLoading}
                        className="flex items-center gap-1 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-amber-300 px-2 py-1 rounded-md text-[9.5px] font-mono font-semibold uppercase tracking-wider transition-colors cursor-pointer active:scale-95 disabled:opacity-50"
                        title="Auto-detect optimal L2 parameters from order book walls & OHLCV ATR"
                    >
                        <Sparkles className={`w-3 h-3 text-amber-400 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>Auto Detect</span>
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setIsMinimized(true);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="px-1.5 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.09] text-slate-200 hover:text-white transition-colors cursor-pointer flex items-center gap-1 font-mono text-[9.5px] font-semibold uppercase"
                        title="Collapse to compact Bot HUD"
                    >
                        <Minus className="w-3 h-3" />
                        <span>HUD</span>
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            onClose();
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="p-1 rounded-md bg-transparent hover:bg-rose-500/20 border border-transparent hover:border-rose-500/35 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                        title="Close"
                    >
                        <X className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Slim Execution Mode & Live Est. ROI Telemetry Strip */}
            <div className="px-3 py-1.5 bg-[#050810]/90 border-b border-white/[0.08] shrink-0 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                    {/* Spot vs Futures Switch */}
                    <div className="flex bg-black/50 p-0.5 rounded-lg border border-white/[0.08]">
                        <button
                            type="button"
                            onClick={() => {
                                setTradingMode('spot');
                                if (activePresetId) {
                                    setForm((prev) => ({ ...prev, leverage: 1 }));
                                }
                            }}
                            className={`px-2.5 py-1 text-[10px] font-mono font-bold uppercase rounded-md transition-colors cursor-pointer ${
                                tradingMode === 'spot'
                                    ? 'bg-slate-200 text-slate-950 shadow-sm'
                                    : 'text-slate-400 hover:text-slate-100'
                            }`}
                        >
                            SPOT
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setTradingMode('futures');
                                if (activePresetId) {
                                    const preset = WALLHUNTER_PRESETS.find((p) => p.id === activePresetId);
                                    if (preset) {
                                        setForm((prev) => ({ ...prev, leverage: preset.recommendedLeverage }));
                                    }
                                }
                            }}
                            className={`px-2.5 py-1 text-[10px] font-mono font-bold uppercase rounded-md transition-colors flex items-center gap-1 cursor-pointer ${
                                tradingMode === 'futures'
                                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                                    : 'text-slate-400 hover:text-slate-100'
                            }`}
                        >
                            <Zap className="w-3 h-3 fill-current" />
                            <span>FUTURES</span>
                        </button>
                    </div>

                    {/* Paper SIM vs Live REAL Quick Toggle */}
                    <div className="flex bg-black/50 p-0.5 rounded-lg border border-white/[0.08]">
                        <button
                            type="button"
                            onClick={() => setForm({ ...form, isPaper: true })}
                            className={`px-2 py-1 text-[10px] font-mono font-bold uppercase rounded-md transition-colors cursor-pointer flex items-center gap-1 ${
                                form.isPaper
                                    ? 'bg-emerald-500/15 border border-emerald-400/40 text-emerald-300'
                                    : 'text-slate-400 hover:text-slate-100 border border-transparent'
                            }`}
                            title="Paper Trading Simulation Mode (No real funds at risk)"
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${form.isPaper ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                            <span>SIM</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setForm({ ...form, isPaper: false })}
                            className={`px-2 py-1 text-[10px] font-mono font-bold uppercase rounded-md transition-colors cursor-pointer flex items-center gap-1 ${
                                !form.isPaper
                                    ? 'bg-rose-500/20 border border-rose-400/50 text-rose-300'
                                    : 'text-slate-400 hover:text-slate-100 border border-transparent'
                            }`}
                            title="Real Live Exchange API Execution Mode"
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${!form.isPaper ? 'bg-rose-400 animate-pulse' : 'bg-slate-600'}`} />
                            <span>REAL</span>
                        </button>
                    </div>
                </div>

                {/* Live Est. Net ROI Telemetry Pill */}
                <div className="flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums ml-auto">
                    <span className="text-slate-400">
                        Size: <strong className="text-slate-100 font-semibold">{currencyPrefix}{form.amount}{currencySuffix}</strong>
                    </span>
                    <span className="text-slate-600">·</span>
                    {form.mlExecutionMode === 'advanced' ? (
                        <span className="inline-flex items-center gap-1 px-1.5 py-[2px] rounded-md bg-white/[0.05] border border-white/[0.1] text-slate-200 font-semibold text-[9.5px]">
                            <Cpu className="w-3 h-3 text-amber-400 shrink-0" />
                            <span>AI TP/SL</span>
                        </span>
                    ) : (
                        <span className={`px-1.5 py-[2px] rounded-md border font-semibold text-[10px] ${
                            netProfitUSD > 0
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                        }`}>
                            Net: {netProfitUSD > 0 ? '+' : ''}{currencyPrefix}{netProfitUSD.toFixed(2)}{currencySuffix} ({netProfitPct > 0 ? '+' : ''}{netProfitPct.toFixed(2)}%)
                        </span>
                    )}
                </div>
            </div>

            {/* 1-Click SaaS Strategy Presets + Basic/Pro Mode Switch */}
            <WallHunterPresetBar
                activePresetId={activePresetId}
                uiMode={uiMode}
                tradingMode={tradingMode}
                onSelectPreset={handleApplyPreset}
                onChangeUiMode={handleChangeUiMode}
            />

            {/* 4-Tab SaaS Navigation Bar (Pro Mode) or Compact Summary Bar (Basic Mode) */}
            {uiMode === 'pro' ? (
            <div className="flex gap-1 px-3 py-1.5 border-b border-white/[0.08] bg-[#050810]/90 overflow-x-auto shrink-0 hide-scrollbar">
                <button
                    type="button"
                    onClick={() => setActiveTab('basic')}
                    className={`flex-1 px-2 py-1 text-[10px] font-bold tracking-wide uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                        activeTab === 'basic'
                            ? 'bg-slate-200 text-slate-950 border border-white/25 shadow-sm'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] border border-transparent'
                    }`}
                >
                    <Layers className="w-3 h-3 shrink-0" />
                    <span>Strategy</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('triggers')}
                    className={`flex-1 px-2 py-1 text-[10px] font-bold tracking-wide uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                        activeTab === 'triggers'
                            ? 'bg-slate-200 text-slate-950 border border-white/25 shadow-sm'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] border border-transparent'
                    }`}
                >
                    <Target className="w-3 h-3 shrink-0" />
                    <span>Triggers</span>
                    {triggersArmedCount > 0 && (
                        <span className={`px-1 py-[2px] rounded font-mono tabular-nums text-[9px] font-semibold leading-none ${
                            activeTab === 'triggers'
                                ? 'bg-slate-950/15 text-slate-950'
                                : 'bg-emerald-500/20 text-emerald-300'
                        }`}>
                            {triggersArmedCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('risk')}
                    className={`flex-1 px-2 py-1 text-[10px] font-bold tracking-wide uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                        activeTab === 'risk'
                            ? 'bg-slate-200 text-slate-950 border border-white/25 shadow-sm'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] border border-transparent'
                    }`}
                >
                    <Shield className="w-3 h-3 shrink-0" />
                    <span>Risk</span>
                    {riskArmedCount > 0 && (
                        <span className={`px-1 py-[2px] rounded font-mono tabular-nums text-[9px] font-semibold leading-none ${
                            activeTab === 'risk'
                                ? 'bg-slate-950/15 text-slate-950'
                                : 'bg-white/[0.08] text-slate-200'
                        }`}>
                            {riskArmedCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('advanced')}
                    className={`flex-1 px-2 py-1 text-[10px] font-bold tracking-wide uppercase rounded-lg transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5 ${
                        activeTab === 'advanced'
                            ? 'bg-slate-200 text-slate-950 border border-white/25 shadow-sm'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] border border-transparent'
                    }`}
                >
                    <Activity className="w-3 h-3 shrink-0" />
                    <span>Quant</span>
                    {advArmedCount > 0 && (
                        <span className={`px-1 py-[2px] rounded font-mono tabular-nums text-[9px] font-semibold leading-none ${
                            activeTab === 'advanced'
                                ? 'bg-slate-950/15 text-slate-950'
                                : 'bg-amber-500/20 text-amber-300'
                        }`}>
                            {advArmedCount}
                        </span>
                    )}
                </button>
            </div>
            ) : (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/[0.08] bg-[#050810]/85 shrink-0 text-[10px] font-mono tabular-nums">
                <div className="flex items-center gap-2 text-slate-400 flex-wrap">
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                        <Target className="w-3 h-3 text-emerald-400 shrink-0" />
                        <span>{triggersArmedCount} Triggers</span>
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1 text-slate-200 font-semibold">
                        <Shield className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{riskArmedCount} Risk Guards</span>
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                        <Activity className="w-3 h-3 text-amber-400 shrink-0" />
                        <span>{advArmedCount} Quant</span>
                    </span>
                </div>
                <button
                    type="button"
                    onClick={() => handleChangeUiMode('pro')}
                    className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 font-semibold cursor-pointer shrink-0 transition-colors"
                >
                    <span>Customize in Pro</span>
                    <ArrowRight className="w-3 h-3 shrink-0" />
                </button>
            </div>
            )}

            {/* --- TABS CONTENT --- */}
            <div
                style={{ touchAction: 'pan-y' }}
                className="flex-1 min-h-0 overflow-y-auto px-3 py-2.5 custom-scrollbar space-y-2.5"
            >
                    {activeTab === 'basic' && (
                        <WallHunterBasicTab
                            form={form}
                            setForm={setForm}
                            handleFormChange={handleFormChange}
                            symbol={symbol}
                            exchange={exchange}
                            tradingMode={tradingMode}
                            strategyMode={strategyMode}
                            setStrategyMode={setStrategyMode}
                            isFutures={isFutures}
                            isShortMode={isShortMode}
                            savedKeys={savedKeys}
                            availableExchanges={availableExchanges}
                            cleanQuoteAsset={cleanQuoteAsset}
                            currencyPrefix={currencyPrefix}
                            currencySuffix={currencySuffix}
                            displayDigits={displayDigits}
                            dynamicStep={dynamicStep}
                            dynamicMax={dynamicMax}
                            useNativeTokenFee={useNativeTokenFee}
                            setUseNativeTokenFee={setUseNativeTokenFee}
                            liveFeeRate={liveFeeRate}
                            feeRate={feeRate}
                            feeUSD={feeUSD}
                            tradeValue={tradeValue}
                            spreadPct={spreadPct}
                            grossProfitUSD={grossProfitUSD}
                            netProfitUSD={netProfitUSD}
                            netProfitPct={netProfitPct}
                        />
                    )}

                    {activeTab === 'triggers' && (
                        <WallHunterTriggersTab
                            form={form}
                            setForm={setForm}
                            handleFormChange={handleFormChange}
                            symbol={symbol}
                            exchange={exchange}
                            tradingMode={tradingMode}
                            strategyMode={strategyMode}
                            effectiveProxySymbol={effectiveProxySymbol}
                            mlModels={mlModels}
                        />
                    )}

                    {activeTab === 'risk' && (
                        <WallHunterRiskTab
                            form={form}
                            setForm={setForm}
                            handleFormChange={handleFormChange}
                            exchange={exchange}
                            tradingMode={tradingMode}
                            tradeDirection={tradeDirection}
                            currentPrice={currentPrice}
                            displayDigits={displayDigits}
                            cleanQuoteAsset={cleanQuoteAsset}
                        />
                    )}

                    {activeTab === 'advanced' && (
                        <WallHunterAdvancedTab
                            form={form}
                            setForm={setForm}
                            handleFormChange={handleFormChange}
                        />
                    )}
                </div>

                <WallHunterFooterDock
                    form={form}
                    tradingMode={tradingMode}
                    currencyPrefix={currencyPrefix}
                    currencySuffix={currencySuffix}
                    triggersArmedCount={triggersArmedCount}
                    riskArmedCount={riskArmedCount}
                    advArmedCount={advArmedCount}
                    existingBot={existingBot}
                    deployMode={deployMode}
                    setDeployMode={setDeployMode}
                    errorMsg={errorMsg}
                    isLoading={isLoading}
                    onClose={onClose}
                    handleDeploy={handleDeploy}
                />
            </>
            )}
            </div>
        </>,
            document.body
        );
    };


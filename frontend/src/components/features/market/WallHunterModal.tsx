import React, { FC } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, X, Sparkles, Zap, Minus, Maximize2, Shield, Target, Layers, Activity } from 'lucide-react';
import { WallHunterPresetBar } from './WallHunterPresetBar';
import { WALLHUNTER_PRESETS } from './wallHunterPresets';
import { FloatingModalCyberFX } from '../../common/FloatingModalCyberFX';
import { useWallHunterModal } from './wallhunter/useWallHunterModal';
import { WallHunterBasicTab } from './wallhunter/WallHunterBasicTab';
import { WallHunterTriggersTab } from './wallhunter/WallHunterTriggersTab';
import { WallHunterRiskTab } from './wallhunter/WallHunterRiskTab';
import { WallHunterAdvancedTab } from './wallhunter/WallHunterAdvancedTab';
import { WallHunterFooterDock } from './wallhunter/WallHunterFooterDock';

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

    if (!isOpen) return null;

    return createPortal(
        <div
            ref={modalContainerRef}
            onAnimationEnd={(e) => {
                if (e.target === e.currentTarget) {
                    (e.currentTarget as HTMLElement).style.animation = 'none';
                    (e.currentTarget as HTMLElement).style.willChange = 'transform';
                }
            }}
            style={{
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
            }}
            className={`cosmo-theme-modal fixed ${isMinimized ? 'w-[456px]' : 'w-[610px]'} max-w-[calc(100vw-12px)] rounded-xl border z-[99999] overflow-hidden transition-[width,background-color,border-color] duration-200 select-none flex flex-col ${
                isThermalGuardActive ? 'animate-cosmo-modal-fast' : 'animate-cosmo-modal-amber'
            } ${
                isThermalGuardActive
                    ? 'bg-[#080c16] border-amber-500/45 shadow-[0_14px_36px_rgba(0,0,0,0.92)]'
                    : 'bg-[#070b14] bg-gradient-to-b from-[#0b1120]/95 via-[#070b14]/[0.98] to-[#050811]/[0.98] border-amber-500/40 shadow-[0_14px_40px_rgba(0,0,0,0.85),0_0_24px_rgba(245,158,11,0.18),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl'
            }`}
        >
            <FloatingModalCyberFX color="amber" isThermalGuard={isThermalGuardActive} />

            {/* Top Neon Horizon Accent Line */}
            <div className="h-[1.5px] w-full bg-gradient-to-r from-transparent via-amber-400 to-cyan-400 opacity-85 shrink-0" />

            {isMinimized ? (
                /* ULTRA-SLIM BOT BUILDER CYBER-HUD PILL */
                <div
                    onMouseDown={handleStartDrag}
                    onTouchStart={handleStartDrag}
                    style={{ touchAction: 'none' }}
                    className="px-2.5 py-2 space-y-1.5 relative z-10 cursor-grab active:cursor-grabbing select-none"
                    title="Drag to move HUD"
                >
                    <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0 pointer-events-none flex-wrap">
                            <GripVertical className="w-3 h-3 text-amber-400/80 shrink-0" />
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.9)] animate-pulse shrink-0" />
                            <span className="font-black text-white text-[12px] tracking-tight truncate max-w-[115px]">
                                {form.botName || form.symbol || symbol || 'WallHunter'}
                            </span>
                            <span className={`text-[8.5px] uppercase px-1.5 py-0.2 rounded font-mono font-black border leading-tight shrink-0 ${
                                tradingMode === 'futures'
                                    ? 'bg-orange-500/20 border-orange-400/40 text-orange-300'
                                    : 'bg-amber-500/20 border-amber-400/40 text-amber-300'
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
                                className={`pointer-events-auto text-[8.5px] uppercase px-1.5 py-0.2 rounded font-mono font-black border leading-tight shrink-0 cursor-pointer transition-all ${
                                    form.isPaper
                                        ? 'bg-emerald-500/15 hover:bg-emerald-500/30 border-emerald-400/40 text-emerald-300'
                                        : 'bg-rose-500/20 hover:bg-rose-500/35 border-rose-400/50 text-rose-300 animate-pulse'
                                }`}
                                title="Click to toggle SIM (Paper) / REAL (Live API)"
                            >
                                {form.isPaper ? 'SIM' : 'REAL'}
                            </button>
                            {currentPrice > 0 && (
                                <span className="text-emerald-400 font-mono text-[10.5px] font-bold shrink-0">
                                    ${currentPrice >= 1 ? currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : currentPrice}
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
                                className="p-1 rounded bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 cursor-pointer"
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
                                className="p-1 rounded bg-cyan-500/10 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 hover:text-white cursor-pointer"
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
                                className="p-1 rounded bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-gray-400 hover:text-rose-300 cursor-pointer"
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
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#04070e]/90 border border-white/10"
                    >
                        <div className="flex items-center gap-1.5 text-[9.5px] font-mono min-w-0 flex-wrap">
                            <button
                                type="button"
                                onClick={() => { setActiveTab('basic'); setIsMinimized(false); }}
                                className="text-cyan-200 hover:text-white font-bold cursor-pointer"
                                title="Edit Allocation & Strategy"
                            >
                                {currencyPrefix}{form.amount}{currencySuffix}
                            </button>
                            <span className="text-gray-600">•</span>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('triggers'); setIsMinimized(false); }}
                                className="text-emerald-300 hover:text-emerald-200 font-bold cursor-pointer"
                                title="Edit Entry Triggers"
                            >
                                🎯 {triggersArmedCount}
                            </button>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('risk'); setIsMinimized(false); }}
                                className="text-blue-300 hover:text-blue-200 font-bold cursor-pointer"
                                title="Edit Risk Guards"
                            >
                                🛡️ {riskArmedCount}
                            </button>
                            <button
                                type="button"
                                onClick={() => { handleChangeUiMode('pro'); setActiveTab('advanced'); setIsMinimized(false); }}
                                className="text-purple-300 hover:text-purple-200 font-bold cursor-pointer"
                                title="Edit Quant Modules"
                            >
                                🔬 {advArmedCount}
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleDeploy}
                            disabled={isLoading}
                            className={`px-2.5 py-1 rounded-md text-[10px] font-black uppercase tracking-wider text-white cursor-pointer active:scale-95 transition-all shrink-0 ${
                                isLoading
                                    ? 'bg-gray-600 opacity-70 cursor-not-allowed'
                                    : (existingBot && deployMode === 'update')
                                        ? 'bg-gradient-to-r from-blue-500 to-indigo-600'
                                        : tradingMode === 'futures'
                                            ? 'bg-gradient-to-r from-orange-500 to-red-600'
                                            : 'bg-gradient-to-r from-amber-500 to-orange-600'
                            }`}
                        >
                            {isLoading ? 'Working...' : (existingBot && deployMode === 'update') ? '⚙️ Update' : '🚀 Deploy'}
                        </button>
                    </div>
                </div>
            ) : (
            <>
            {/* Unified SaaS Bot Command Header (Draggable Handle) */}
            <div
                onMouseDown={handleStartDrag}
                onTouchStart={handleStartDrag}
                style={{ touchAction: 'none' }}
                className="flex items-center justify-between px-3 py-2 border-b border-amber-500/20 bg-white/[0.03] cursor-grab active:cursor-grabbing select-none shrink-0 gap-2"
                title="Drag to move terminal"
            >
                <div className="flex items-center gap-1.5 pointer-events-none min-w-0 flex-1 overflow-hidden">
                    <GripVertical className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(245,158,11,0.9)] animate-pulse shrink-0" />
                    <div className="flex flex-col text-left min-w-0 flex-1 overflow-hidden">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                            <span className="font-black text-white text-[13.5px] tracking-tight truncate max-w-[175px]">
                                {form.botName || form.symbol || symbol || 'WallHunter'}
                            </span>
                            <span className={`text-[8.5px] uppercase px-1.5 py-0.2 rounded font-mono font-black border leading-tight shrink-0 whitespace-nowrap ${
                                tradingMode === 'futures'
                                    ? 'bg-orange-500/20 border-orange-400/45 text-orange-300'
                                    : 'bg-amber-500/20 border-amber-400/45 text-amber-300'
                            }`}>
                                {tradingMode === 'futures' ? `${form.leverage || 5}x ${(form.marginMode || 'iso').toUpperCase().slice(0, 3)}` : 'SPOT'}
                            </span>
                            <span className="text-[8.5px] uppercase px-1.5 py-0.2 rounded font-mono font-bold border bg-white/[0.05] border-white/10 text-gray-300 leading-tight shrink-0 truncate max-w-[78px]">
                                {form.exchange?.toUpperCase() || exchange?.toUpperCase()}
                            </span>
                            {currentPrice > 0 && (
                                <span className="text-emerald-400 font-mono text-[11.5px] font-extrabold tracking-tight shrink-0 hidden sm:inline">
                                    ${currentPrice >= 1 ? currentPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 }) : currentPrice}
                                </span>
                            )}
                        </div>
                        <span className="text-[9.5px] text-gray-400 font-mono tracking-wide truncate">
                            L2 ORDER BOOK SNIPER • {form.selectedStrategy === 'cascading_bb' ? 'CASCADING BB' : 'L2 SCALPING'} • {tradeDirection.toUpperCase()}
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
                        className="flex items-center gap-1 bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/45 text-amber-300 px-2 py-1 rounded-md text-[9.5px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_10px_rgba(245,158,11,0.18)] active:scale-95 disabled:opacity-50"
                        title="Auto-detect optimal L2 parameters from order book walls & OHLCV ATR"
                    >
                        <Sparkles className={`w-2.5 h-2.5 text-amber-400 ${isLoading ? 'animate-spin' : ''}`} />
                        <span>AUTO DETECT</span>
                    </button>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            setIsMinimized(true);
                        }}
                        onPointerDown={(e) => e.stopPropagation()}
                        className="px-1.5 py-1 rounded-md bg-cyan-500/10 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 hover:text-white transition-all cursor-pointer flex items-center gap-1 font-mono text-[9.5px] font-black uppercase"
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
                        className="p-1 rounded-md bg-white/[0.04] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-gray-400 hover:text-rose-300 transition-all cursor-pointer"
                        title="Close"
                    >
                        <X className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Slim Execution Mode & Live Est. ROI Telemetry Strip */}
            <div className="px-3 py-1.5 bg-[#04070e]/90 border-b border-white/10 shrink-0 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5">
                    {/* Spot vs Futures Switch */}
                    <div className="flex bg-[#0a101d] p-0.5 rounded-lg border border-white/10">
                        <button
                            type="button"
                            onClick={() => {
                                setTradingMode('spot');
                                if (activePresetId) {
                                    setForm((prev) => ({ ...prev, leverage: 1 }));
                                }
                            }}
                            className={`px-2.5 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer ${
                                tradingMode === 'spot'
                                    ? 'bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 shadow-[0_0_10px_rgba(245,158,11,0.35)]'
                                    : 'text-gray-400 hover:text-white'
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
                            className={`px-2.5 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all flex items-center gap-1 cursor-pointer ${
                                tradingMode === 'futures'
                                    ? 'bg-gradient-to-r from-orange-500 to-red-500 text-white shadow-[0_0_10px_rgba(249,115,22,0.35)]'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            <Zap className="w-3 h-3 fill-current" />
                            <span>FUTURES</span>
                        </button>
                    </div>

                    {/* Paper SIM vs Live REAL Quick Toggle */}
                    <div className="flex bg-[#0a101d] p-0.5 rounded-lg border border-white/10">
                        <button
                            type="button"
                            onClick={() => setForm({ ...form, isPaper: true })}
                            className={`px-2 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                                form.isPaper
                                    ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-300'
                                    : 'text-gray-400 hover:text-white border border-transparent'
                            }`}
                            title="Paper Trading Simulation Mode (No real funds at risk)"
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${form.isPaper ? 'bg-emerald-400 animate-pulse' : 'bg-gray-600'}`} />
                            <span>SIM</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => setForm({ ...form, isPaper: false })}
                            className={`px-2 py-1 text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                                !form.isPaper
                                    ? 'bg-rose-500/25 border border-rose-400/60 text-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.25)]'
                                    : 'text-gray-400 hover:text-white border border-transparent'
                            }`}
                            title="Real Live Exchange API Execution Mode"
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${!form.isPaper ? 'bg-rose-400 animate-pulse' : 'bg-gray-600'}`} />
                            <span>REAL</span>
                        </button>
                    </div>
                </div>

                {/* Live Est. Net ROI Telemetry Pill */}
                <div className="flex items-center gap-1.5 text-[10.5px] font-mono ml-auto">
                    <span className="text-gray-400">Size: <strong className="text-cyan-200">{currencyPrefix}{form.amount}{currencySuffix}</strong></span>
                    <span className="text-gray-600">•</span>
                    {form.mlExecutionMode === 'advanced' ? (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/40 text-purple-300 font-bold text-[9.5px]">
                            🤖 AI TP/SL
                        </span>
                    ) : (
                        <span className={`px-1.5 py-0.5 rounded border font-bold text-[10px] ${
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
            <div className="flex gap-1 px-3 py-1.5 border-b border-white/10 bg-[#050811]/85 overflow-x-auto shrink-0 hide-scrollbar">
                <button
                    type="button"
                    onClick={() => setActiveTab('basic')}
                    className={`flex-1 px-2 py-1 text-[10px] font-black tracking-wide uppercase rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        activeTab === 'basic'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50 shadow-[0_0_10px_rgba(245,158,11,0.2)]'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                >
                    <Layers className="w-3 h-3" />
                    <span>Strategy</span>
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('triggers')}
                    className={`flex-1 px-2 py-1 text-[10px] font-black tracking-wide uppercase rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        activeTab === 'triggers'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50 shadow-[0_0_10px_rgba(16,185,129,0.2)]'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                >
                    <Target className="w-3 h-3" />
                    <span>Triggers</span>
                    {triggersArmedCount > 0 && (
                        <span className="px-1 py-0.2 rounded bg-emerald-500/25 text-emerald-200 font-mono text-[9px] leading-none">
                            {triggersArmedCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('risk')}
                    className={`flex-1 px-2 py-1 text-[10px] font-black tracking-wide uppercase rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        activeTab === 'risk'
                            ? 'bg-blue-500/20 text-blue-300 border border-blue-400/50 shadow-[0_0_10px_rgba(59,130,246,0.2)]'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                >
                    <Shield className="w-3 h-3" />
                    <span>Risk</span>
                    {riskArmedCount > 0 && (
                        <span className="px-1 py-0.2 rounded bg-blue-500/25 text-blue-200 font-mono text-[9px] leading-none">
                            {riskArmedCount}
                        </span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => setActiveTab('advanced')}
                    className={`flex-1 px-2 py-1 text-[10px] font-black tracking-wide uppercase rounded-md transition-all cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        activeTab === 'advanced'
                            ? 'bg-purple-500/20 text-purple-300 border border-purple-400/50 shadow-[0_0_10px_rgba(168,85,247,0.2)]'
                            : 'text-gray-400 hover:text-white hover:bg-white/5 border border-transparent'
                    }`}
                >
                    <Activity className="w-3 h-3" />
                    <span>Quant</span>
                    {advArmedCount > 0 && (
                        <span className="px-1 py-0.2 rounded bg-purple-500/25 text-purple-200 font-mono text-[9px] leading-none">
                            {advArmedCount}
                        </span>
                    )}
                </button>
            </div>
            ) : (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10 bg-[#050811]/75 shrink-0 text-[10px] font-mono">
                <div className="flex items-center gap-2 text-gray-400 flex-wrap">
                    <span className="text-emerald-300 font-bold">🎯 {triggersArmedCount} Triggers</span>
                    <span>•</span>
                    <span className="text-blue-300 font-bold">🛡️ {riskArmedCount} Risk Guards</span>
                    <span>•</span>
                    <span className="text-purple-300 font-bold">🔬 {advArmedCount} Quant</span>
                </div>
                <button
                    type="button"
                    onClick={() => handleChangeUiMode('pro')}
                    className="text-amber-300 hover:text-amber-200 font-bold underline underline-offset-2 cursor-pointer shrink-0"
                >
                    Customize in Pro →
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
            </div>,
            document.body
        );
    };


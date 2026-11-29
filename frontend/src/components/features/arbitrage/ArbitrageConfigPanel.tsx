import React, { useState } from 'react';
import {
    AlertTriangle,
    ArrowLeftRight,
    Check,
    ChevronsUpDown,
    FlaskConical,
    Key,
    Layers,
    RefreshCw,
    Scale,
    Settings as SettingsIcon,
    Shield,
    Zap,
} from 'lucide-react';
import { Combobox, ComboboxButton, ComboboxInput, ComboboxOption, ComboboxOptions } from '@headlessui/react';
import CoinLogo from '@/components/common/CoinLogo';

interface ArbitrageConfigPanelProps {
    isRunning: boolean;
    isPaperTrading: boolean;
    setIsPaperTrading: (v: boolean) => void;
    autoBalance: boolean;
    setAutoBalance: (v: boolean) => void;
    strategy: string;
    setStrategy: (v: string) => void;
    mode: 'auto' | 'manual';
    setMode: (v: 'auto' | 'manual') => void;
    minSpread: number;
    setMinSpread: (v: number) => void;
    tradeSize: number;
    setTradeSize: (v: number) => void;
    feeExA: number;
    setFeeExA: (v: number) => void;
    feeExB: number;
    setFeeExB: (v: number) => void;
    isTrailingStopEnabled: boolean;
    setIsTrailingStopEnabled: (v: boolean) => void;
    trailingStop: number;
    setTrailingStop: (v: number) => void;
    isSorEnabled: boolean;
    setIsSorEnabled: (v: boolean) => void;
    sorThreshold: number;
    setSorThreshold: (v: number) => void;
    exchangeA: string;
    setExchangeA: (v: string) => void;
    exchangeB: string;
    setExchangeB: (v: string) => void;
    apiKeyA: string;
    setApiKeyA: (v: string) => void;
    apiKeyB: string;
    setApiKeyB: (v: string) => void;
    pair: string;
    setPair: (v: string) => void;
    availableExchanges: string[];
    apiProfiles: Record<string, string[]>;
    availablePairs: string[];
    isLoadingPairs: boolean;
    pairsError: string | null;
    onRefreshPairs: () => void;
    onSwapExchanges: () => void;
    onNavigateApiKeys: () => void;
}

const SwitchPill: React.FC<{
    checked: boolean;
    onChange: (next: boolean) => void;
    disabled?: boolean;
    accent?: 'cyan' | 'emerald' | 'amber' | 'rose' | 'blue';
}> = ({ checked, onChange, disabled = false, accent = 'cyan' }) => {
    const bgMap = {
        cyan: 'bg-cyan-500',
        emerald: 'bg-emerald-500',
        amber: 'bg-amber-500',
        rose: 'bg-rose-500',
        blue: 'bg-blue-500',
    };
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            disabled={disabled}
            onClick={() => !disabled && onChange(!checked)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
            } ${checked ? bgMap[accent] : 'bg-slate-300 dark:bg-white/15'}`}
        >
            <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    checked ? 'translate-x-6' : 'translate-x-1'
                }`}
            />
        </button>
    );
};

const ArbitrageConfigPanel: React.FC<ArbitrageConfigPanelProps> = ({
    isRunning,
    isPaperTrading,
    setIsPaperTrading,
    autoBalance,
    setAutoBalance,
    strategy,
    setStrategy,
    mode,
    setMode,
    minSpread,
    setMinSpread,
    tradeSize,
    setTradeSize,
    feeExA,
    setFeeExA,
    feeExB,
    setFeeExB,
    isTrailingStopEnabled,
    setIsTrailingStopEnabled,
    trailingStop,
    setTrailingStop,
    isSorEnabled,
    setIsSorEnabled,
    sorThreshold,
    setSorThreshold,
    exchangeA,
    setExchangeA,
    exchangeB,
    setExchangeB,
    apiKeyA,
    setApiKeyA,
    apiKeyB,
    setApiKeyB,
    pair,
    setPair,
    availableExchanges,
    apiProfiles,
    availablePairs,
    isLoadingPairs,
    pairsError,
    onRefreshPairs,
    onSwapExchanges,
    onNavigateApiKeys,
}) => {
    const [pairQuery, setPairQuery] = useState('');

    const filteredPairs =
        pairQuery === ''
            ? availablePairs.slice(0, 150)
            : availablePairs.filter((p) => p.toLowerCase().includes(pairQuery.toLowerCase())).slice(0, 150);

    const inputClasses =
        'w-full bg-slate-50 dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500/60 transition-all outline-none placeholder-slate-400 dark:placeholder-slate-600 disabled:opacity-60 disabled:cursor-not-allowed [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#0B101D] dark:[&>option]:text-white';
    const labelClasses =
        'block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5';

    const missingLiveKeys =
        !isPaperTrading && (!exchangeA || !exchangeB || !apiKeyA || !apiKeyB);

    return (
        <div className="space-y-5">
            {/* Card 1: Venue Routing & Asset Pair */}
            <section className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
                    <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-cyan-500" />
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                            Venue Routing & Asset Pair
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={onSwapExchanges}
                        disabled={isRunning || !exchangeA || !exchangeB}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-cyan-500/15 text-[11px] font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10 disabled:opacity-50 transition-colors cursor-pointer"
                        title="Swap Source A and Target B"
                    >
                        <ArrowLeftRight className="w-3 h-3" />
                        Swap
                    </button>
                </div>

                {/* Capital Environment Switch */}
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-black/40 border border-slate-200 dark:border-white/10">
                    <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => setIsPaperTrading(true)}
                        className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer disabled:opacity-60 ${
                            isPaperTrading
                                ? 'bg-violet-600 text-white shadow'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                    >
                        <FlaskConical className="w-3.5 h-3.5" />
                        Paper Mode
                    </button>
                    <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => setIsPaperTrading(false)}
                        className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer disabled:opacity-60 ${
                            !isPaperTrading
                                ? 'bg-amber-500 text-slate-950 shadow'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                    >
                        <Zap className="w-3.5 h-3.5" />
                        Live Capital
                    </button>
                </div>

                {missingLiveKeys && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2">
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                            <span>
                                Live Capital mode requires connected API keys for both exchanges.
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={onNavigateApiKeys}
                            className="shrink-0 font-bold underline hover:opacity-80 cursor-pointer"
                        >
                            Add Keys
                        </button>
                    </div>
                )}

                {/* Source A (Buy) */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-2.5">
                    <label className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                        <span className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-cyan-500" />
                            Source A (Buy Low)
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                            {isPaperTrading ? 'Public Feed' : 'API Key'}
                        </span>
                    </label>

                    <select
                        className={inputClasses}
                        value={exchangeA}
                        onChange={(e) => setExchangeA(e.target.value)}
                        disabled={isRunning}
                    >
                        <option value="" disabled>
                            Select Exchange A
                        </option>
                        {availableExchanges.map((ex) => (
                            <option key={ex} value={ex}>
                                {ex.toUpperCase()}
                            </option>
                        ))}
                    </select>

                    {!isPaperTrading && exchangeA && (
                        <div className="flex items-center gap-2 bg-white dark:bg-black/40 rounded-xl px-3 border border-slate-200 dark:border-white/10">
                            <Key size={14} className="text-slate-400 shrink-0" />
                            <select
                                className="w-full bg-transparent text-xs py-2 text-slate-700 dark:text-slate-300 outline-none border-none cursor-pointer [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#0B101D] dark:[&>option]:text-white"
                                value={apiKeyA}
                                onChange={(e) => setApiKeyA(e.target.value)}
                                disabled={isRunning}
                            >
                                <option value="" disabled>
                                    Select API Key
                                </option>
                                {(apiProfiles[exchangeA] || []).map((label) => (
                                    <option key={label} value={label}>
                                        {label}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                </div>

                {/* Target B (Sell) */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-2.5">
                    <label className="flex items-center justify-between text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                        <span className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-violet-500" />
                            Target B (Sell High)
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                            {isPaperTrading ? 'Public Feed' : 'API Key'}
                        </span>
                    </label>

                    <select
                        className={inputClasses}
                        value={exchangeB}
                        onChange={(e) => setExchangeB(e.target.value)}
                        disabled={isRunning}
                    >
                        <option value="" disabled>
                            Select Exchange B
                        </option>
                        {availableExchanges.map((ex) => (
                            <option key={ex} value={ex}>
                                {ex.toUpperCase()}
                            </option>
                        ))}
                    </select>

                    {!isPaperTrading && exchangeB && (
                        <div className="flex items-center gap-2 bg-white dark:bg-black/40 rounded-xl px-3 border border-slate-200 dark:border-white/10">
                            <Key size={14} className="text-slate-400 shrink-0" />
                            <select
                                className="w-full bg-transparent text-xs py-2 text-slate-700 dark:text-slate-300 outline-none border-none cursor-pointer [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#0B101D] dark:[&>option]:text-white"
                                value={apiKeyB}
                                onChange={(e) => setApiKeyB(e.target.value)}
                                disabled={isRunning}
                            >
                                <option value="" disabled>
                                    Select API Key
                                </option>
                                {(apiProfiles[exchangeB] || []).map((label) => (
                                    <option key={label} value={label}>
                                        {label}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                </div>

                {/* Common Asset Pair Combobox */}
                <div>
                    <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                            Common Asset Pair ({availablePairs.length})
                        </label>
                        <button
                            type="button"
                            onClick={onRefreshPairs}
                            disabled={isLoadingPairs}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                            <RefreshCw className={`w-3 h-3 ${isLoadingPairs ? 'animate-spin' : ''}`} />
                            {isLoadingPairs ? 'Syncing...' : 'Refresh Pairs'}
                        </button>
                    </div>

                    <Combobox
                        value={pair}
                        onChange={(val) => {
                            if (val) {
                                setPair(val);
                                setPairQuery('');
                            }
                        }}
                        disabled={isRunning}
                    >
                        <div className="relative">
                            <div className="relative w-full overflow-hidden rounded-xl bg-slate-50 dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 text-left focus-within:ring-2 focus-within:ring-cyan-500/40">
                                <div className="flex items-center pl-3">
                                    {pair && <CoinLogo symbol={pair} className="h-4 w-4 shrink-0 mr-2" />}
                                    <ComboboxInput
                                        className="w-full border-none py-2.5 pr-10 text-sm font-mono font-semibold text-slate-900 dark:text-white bg-transparent focus:ring-0 outline-none placeholder-slate-400"
                                        displayValue={(p: string) => p}
                                        onChange={(e) => setPairQuery(e.target.value)}
                                        placeholder="Search pair (e.g. BTC/USDT)"
                                    />
                                </div>
                                <ComboboxButton className="absolute inset-y-0 right-0 flex items-center pr-2.5">
                                    <ChevronsUpDown className="h-4 w-4 text-slate-400" aria-hidden="true" />
                                </ComboboxButton>
                            </div>
                            <ComboboxOptions className="absolute mt-1 max-h-60 w-full overflow-auto rounded-xl bg-white dark:bg-[#0A0F1C] py-1 text-sm shadow-2xl border border-slate-200 dark:border-white/15 z-50">
                                {filteredPairs.length === 0 ? (
                                    <div className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400">
                                        {isLoadingPairs
                                            ? 'Fetching common exchange pairs...'
                                            : pairsError || 'No matching pairs found.'}
                                    </div>
                                ) : (
                                    filteredPairs.map((p) => (
                                        <ComboboxOption
                                            key={p}
                                            value={p}
                                            className={({ active }) =>
                                                `relative cursor-pointer select-none py-2 pl-9 pr-4 font-mono text-xs ${
                                                    active
                                                        ? 'bg-cyan-600 text-white'
                                                        : 'text-slate-700 dark:text-slate-200'
                                                }`
                                            }
                                        >
                                            {({ selected, active }) => (
                                                <>
                                                    <span className={`block truncate ${selected ? 'font-bold' : ''}`}>
                                                        {p}
                                                    </span>
                                                    {selected && (
                                                        <span
                                                            className={`absolute inset-y-0 left-0 flex items-center pl-2.5 ${
                                                                active ? 'text-white' : 'text-cyan-500'
                                                            }`}
                                                        >
                                                            <Check className="h-4 w-4" />
                                                        </span>
                                                    )}
                                                </>
                                            )}
                                        </ComboboxOption>
                                    ))
                                )}
                            </ComboboxOptions>
                        </div>
                    </Combobox>
                    {pairsError && <p className="text-[11px] text-rose-500 mt-1">{pairsError}</p>}
                </div>
            </section>

            {/* Card 2: Execution Parameters & Risk Guardrails */}
            <section className="rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 p-5 shadow-sm space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-slate-200 dark:border-white/10">
                    <SettingsIcon className="w-4 h-4 text-cyan-500" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Parameters & Risk Guardrails
                    </h3>
                </div>

                {/* Strategy & Execution Mode */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                        <label className={labelClasses}>Strategy Model</label>
                        <select
                            className={inputClasses}
                            value={strategy}
                            onChange={(e) => setStrategy(e.target.value)}
                            disabled={isRunning}
                        >
                            <option value="Spatial Arbitrage">Spatial Arbitrage</option>
                            <option value="Triangular Arbitrage">Triangular Arbitrage</option>
                        </select>
                    </div>

                    <div>
                        <label className={labelClasses}>Execution Mode</label>
                        <select
                            className={inputClasses}
                            value={mode}
                            onChange={(e) => setMode(e.target.value as 'auto' | 'manual')}
                            disabled={isRunning}
                        >
                            <option value="manual">Alert / Manual</option>
                            <option value="auto">Auto Execute</option>
                        </select>
                    </div>
                </div>

                {/* Min Spread & Trade Size */}
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={labelClasses}>Min Spread %</label>
                        <div className="relative">
                            <input
                                type="number"
                                step="0.01"
                                min="0"
                                className={`${inputClasses} font-mono pr-7`}
                                value={Number.isNaN(minSpread) ? '' : minSpread}
                                onChange={(e) => setMinSpread(parseFloat(e.target.value) || 0)}
                                disabled={isRunning}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">%</span>
                        </div>
                    </div>

                    <div>
                        <label className={labelClasses}>Trade Size (USD)</label>
                        <div className="relative">
                            <input
                                type="number"
                                min="10"
                                className={`${inputClasses} font-mono pr-7`}
                                value={Number.isNaN(tradeSize) ? '' : tradeSize}
                                onChange={(e) => setTradeSize(parseFloat(e.target.value) || 0)}
                                disabled={isRunning}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">$</span>
                        </div>
                    </div>
                </div>

                {/* Taker Fees */}
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={labelClasses}>Venue A Taker Fee %</label>
                        <input
                            type="number"
                            step="0.01"
                            min="0"
                            className={`${inputClasses} font-mono`}
                            value={Number.isNaN(feeExA) ? '' : feeExA}
                            onChange={(e) => setFeeExA(parseFloat(e.target.value) || 0)}
                            disabled={isRunning}
                        />
                    </div>
                    <div>
                        <label className={labelClasses}>Venue B Taker Fee %</label>
                        <input
                            type="number"
                            step="0.01"
                            min="0"
                            className={`${inputClasses} font-mono`}
                            value={Number.isNaN(feeExB) ? '' : feeExB}
                            onChange={(e) => setFeeExB(parseFloat(e.target.value) || 0)}
                            disabled={isRunning}
                        />
                    </div>
                </div>

                {/* Auto-Balance */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                        <Scale className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                        <div>
                            <div className="text-xs font-bold text-slate-900 dark:text-white">
                                Auto-Rebalance Inventory
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                Allocates 50% base asset at startup if missing
                            </div>
                        </div>
                    </div>
                    <SwitchPill
                        checked={autoBalance}
                        onChange={setAutoBalance}
                        disabled={isRunning}
                        accent="emerald"
                    />
                </div>

                {/* Trailing Stop */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                            <Shield className="w-4 h-4 text-rose-500 mt-0.5 shrink-0" />
                            <div>
                                <div className="text-xs font-bold text-slate-900 dark:text-white">
                                    Trailing Stop Protection
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Triggers panic sell if target price drops
                                </div>
                            </div>
                        </div>
                        <SwitchPill
                            checked={isTrailingStopEnabled}
                            onChange={setIsTrailingStopEnabled}
                            disabled={isRunning}
                            accent="rose"
                        />
                    </div>

                    {isTrailingStopEnabled && (
                        <div>
                            <label className={labelClasses}>Drawdown Trigger %</label>
                            <input
                                type="number"
                                step="0.1"
                                min="0.1"
                                className={`${inputClasses} font-mono`}
                                value={Number.isNaN(trailingStop) ? '' : trailingStop}
                                onChange={(e) => setTrailingStop(parseFloat(e.target.value) || 0)}
                                disabled={isRunning}
                            />
                        </div>
                    )}
                </div>

                {/* Smart Order Routing */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                            <Zap className="w-4 h-4 text-blue-500 mt-0.5 shrink-0" />
                            <div>
                                <div className="text-xs font-bold text-slate-900 dark:text-white">
                                    Smart Order Routing (SOR)
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Splits large fills to minimize order-book slippage
                                </div>
                            </div>
                        </div>
                        <SwitchPill
                            checked={isSorEnabled}
                            onChange={setIsSorEnabled}
                            disabled={isRunning}
                            accent="blue"
                        />
                    </div>

                    {isSorEnabled && (
                        <div>
                            <label className={labelClasses}>Order Split Threshold (USD)</label>
                            <input
                                type="number"
                                min="50"
                                className={`${inputClasses} font-mono`}
                                value={Number.isNaN(sorThreshold) ? '' : sorThreshold}
                                onChange={(e) => setSorThreshold(parseFloat(e.target.value) || 0)}
                                disabled={isRunning}
                            />
                        </div>
                    )}
                </div>
            </section>
        </div>
    );
};

export default ArbitrageConfigPanel;

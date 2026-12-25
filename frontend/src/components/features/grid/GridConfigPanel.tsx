import React, { useState } from 'react';
import {
    AlertTriangle,
    Check,
    ChevronsUpDown,
    FlaskConical,
    Key,
    Play,
    RefreshCw,
    Save,
    Settings as SettingsIcon,
    Sliders,
    Square,
    Zap,
} from 'lucide-react';
import { Combobox, ComboboxButton, ComboboxInput, ComboboxOption, ComboboxOptions } from '@headlessui/react';
import CoinLogo from '@/components/common/CoinLogo';
import type { GridApiKey } from './types';

interface GridConfigPanelProps {
    selectedBotId: number | null;
    isRunning: boolean;
    isBusy: boolean;
    exchange: string;
    setExchange: (v: string) => void;
    pair: string;
    setPair: (v: string) => void;
    timeframe: string;
    setTimeframe: (v: string) => void;
    lowerLimit: number;
    setLowerLimit: (v: number) => void;
    upperLimit: number;
    setUpperLimit: (v: number) => void;
    gridCount: number;
    setGridCount: (v: number) => void;
    amountPerGrid: number;
    setAmountPerGrid: (v: number) => void;
    isPaperTrading: boolean;
    setIsPaperTrading: (v: boolean) => void;
    paperBalanceInit: number;
    setPaperBalanceInit: (v: number) => void;
    apiKeyId: number | undefined;
    setApiKeyId: (v: number | undefined) => void;
    currentPrice: number;
    availableExchanges: string[];
    availablePairs: string[];
    isLoadingPairs: boolean;
    pairsError: string | null;
    userApiKeys: GridApiKey[];
    onRefreshPairs: () => void;
    onSaveOnly: () => void;
    onStart: () => void;
    onStop: () => void;
    onNavigateApiKeys: () => void;
    compactMobile?: boolean;
}

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'];

const GridConfigPanel: React.FC<GridConfigPanelProps> = ({
    selectedBotId,
    isRunning,
    isBusy,
    exchange,
    setExchange,
    pair,
    setPair,
    timeframe,
    setTimeframe,
    lowerLimit,
    setLowerLimit,
    upperLimit,
    setUpperLimit,
    gridCount,
    setGridCount,
    amountPerGrid,
    setAmountPerGrid,
    isPaperTrading,
    setIsPaperTrading,
    paperBalanceInit,
    setPaperBalanceInit,
    apiKeyId,
    setApiKeyId,
    currentPrice,
    availableExchanges,
    availablePairs,
    isLoadingPairs,
    pairsError,
    userApiKeys,
    onRefreshPairs,
    onSaveOnly,
    onStart,
    onStop,
    onNavigateApiKeys,
    compactMobile = false,
}) => {
    const [pairQuery, setPairQuery] = useState('');

    const filteredPairs =
        pairQuery === ''
            ? availablePairs.slice(0, 150)
            : availablePairs
                  .filter((p) => p.toLowerCase().includes(pairQuery.toLowerCase()))
                  .slice(0, 150);

    const matchingKeys = userApiKeys.filter(
        (k) => k.exchange.toLowerCase() === exchange.toLowerCase() && k.is_enabled !== false
    );

    const applyAutoRange = (pct: number) => {
        if (currentPrice <= 0 || isRunning) return;
        const decimals = currentPrice < 1 ? 6 : currentPrice < 100 ? 4 : 2;
        setLowerLimit(Number((currentPrice * (1 - pct)).toFixed(decimals)));
        setUpperLimit(Number((currentPrice * (1 + pct)).toFixed(decimals)));
    };

    const inputClasses = compactMobile
        ? 'w-full bg-slate-50 dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-2 text-[13px] text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500/60 transition-all outline-none placeholder-slate-400 disabled:opacity-60 disabled:cursor-not-allowed [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#0B101D] dark:[&>option]:text-white'
        : 'w-full bg-slate-50 dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500/60 transition-all outline-none placeholder-slate-400 disabled:opacity-60 disabled:cursor-not-allowed [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#0B101D] dark:[&>option]:text-white';
    const labelClasses =
        'block text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1.5';

    const stepPrice =
        upperLimit > lowerLimit && gridCount >= 2 ? (upperLimit - lowerLimit) / gridCount : 0;
    const stepPct = lowerLimit > 0 && stepPrice > 0 ? (stepPrice / lowerLimit) * 100 : 0;

    return (
        <section
            className={`rounded-2xl bg-white dark:bg-[#070B14] border border-slate-200 dark:border-white/10 shadow-sm ${
                compactMobile ? 'p-3.5 space-y-3.5' : 'p-5 space-y-5'
            }`}
        >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-2">
                    <SettingsIcon className="w-4 h-4 text-cyan-500" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Grid Parameters
                    </h3>
                </div>
                {isRunning && (
                    <span className="text-[10px] font-mono uppercase text-amber-600 dark:text-amber-400 font-bold">
                        Locked while running
                    </span>
                )}
            </div>

            {/* Exchange & Pair */}
            <div className="space-y-4">
                <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                        <label className={labelClasses}>Exchange Venue</label>
                        <select
                            className={inputClasses}
                            value={exchange}
                            onChange={(e) => setExchange(e.target.value)}
                            disabled={isRunning}
                        >
                            <option value="" disabled>
                                Select Exchange...
                            </option>
                            {availableExchanges.map((ex) => (
                                <option key={ex} value={ex}>
                                    {ex.toUpperCase()}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className={labelClasses}>Interval</label>
                        <select
                            className={`${inputClasses} text-center font-mono`}
                            value={timeframe}
                            onChange={(e) => setTimeframe(e.target.value)}
                            disabled={isRunning}
                        >
                            {TIMEFRAMES.map((tf) => (
                                <option key={tf} value={tf}>
                                    {tf}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <div>
                    <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                            Asset Pair ({availablePairs.length})
                        </label>
                        <button
                            type="button"
                            onClick={onRefreshPairs}
                            disabled={isLoadingPairs || !exchange}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                            <RefreshCw className={`w-3 h-3 ${isLoadingPairs ? 'animate-spin' : ''}`} />
                            {isLoadingPairs ? 'Syncing...' : 'Refresh'}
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
                            <div className="relative w-full overflow-hidden rounded-xl bg-slate-50 dark:bg-[#0B101D] border border-slate-200 dark:border-white/10 focus-within:ring-2 focus-within:ring-cyan-500/40">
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
                                    <ChevronsUpDown className="h-4 w-4 text-slate-400" />
                                </ComboboxButton>
                            </div>
                            <ComboboxOptions
                                className={`absolute mt-1 ${
                                    compactMobile ? 'max-h-52' : 'max-h-60'
                                } w-full overflow-auto rounded-xl bg-white dark:bg-[#0A0F1C] py-1 text-sm shadow-2xl border border-slate-200 dark:border-white/15 z-50`}
                            >
                                {filteredPairs.length === 0 ? (
                                    <div className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400">
                                        {isLoadingPairs
                                            ? 'Fetching markets...'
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
            </div>

            {/* Price Range & Auto-Range Helper */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <Sliders className="w-3.5 h-3.5 text-cyan-500" />
                        Price Range Bounds
                    </span>
                    <div className="flex items-center gap-1">
                        {[
                            { label: '±3%', pct: 0.03 },
                            { label: '±5%', pct: 0.05 },
                            { label: '±10%', pct: 0.1 },
                        ].map((preset) => (
                            <button
                                key={preset.label}
                                type="button"
                                disabled={isRunning || currentPrice <= 0}
                                onClick={() => applyAutoRange(preset.pct)}
                                className="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-white dark:bg-white/5 border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 text-cyan-600 dark:text-cyan-400 disabled:opacity-40 cursor-pointer"
                                title="Auto-set bounds around live market price"
                            >
                                {preset.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={labelClasses}>Lower Limit $</label>
                        <input
                            type="number"
                            step="any"
                            className={`${inputClasses} font-mono`}
                            value={Number.isNaN(lowerLimit) ? '' : lowerLimit}
                            onChange={(e) => setLowerLimit(parseFloat(e.target.value) || 0)}
                            disabled={isRunning}
                        />
                    </div>
                    <div>
                        <label className={labelClasses}>Upper Limit $</label>
                        <input
                            type="number"
                            step="any"
                            className={`${inputClasses} font-mono`}
                            value={Number.isNaN(upperLimit) ? '' : upperLimit}
                            onChange={(e) => setUpperLimit(parseFloat(e.target.value) || 0)}
                            disabled={isRunning}
                        />
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className={labelClasses}>Grid Levels (2–100)</label>
                        <input
                            type="number"
                            min={2}
                            max={100}
                            className={`${inputClasses} font-mono`}
                            value={Number.isNaN(gridCount) ? '' : gridCount}
                            onChange={(e) => setGridCount(parseInt(e.target.value, 10) || 2)}
                            disabled={isRunning}
                        />
                    </div>
                    <div>
                        <label className={labelClasses}>Size / Grid ($)</label>
                        <input
                            type="number"
                            min={10}
                            step="any"
                            className={`${inputClasses} font-mono`}
                            value={Number.isNaN(amountPerGrid) ? '' : amountPerGrid}
                            onChange={(e) => setAmountPerGrid(parseFloat(e.target.value) || 0)}
                            disabled={isRunning}
                        />
                    </div>
                </div>

                {stepPrice > 0 && (
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-200 dark:border-white/10">
                        <span>Grid Spacing</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                            ${stepPrice.toFixed(stepPrice < 1 ? 4 : 2)} (~{stepPct.toFixed(2)}%/grid)
                        </span>
                    </div>
                )}
            </div>

            {/* Trading Mode & API Key */}
            <div className="space-y-3 pt-1">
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

                {isPaperTrading ? (
                    <div>
                        <label className={labelClasses}>Initial Paper Fund (USDT)</label>
                        <input
                            type="number"
                            min={10}
                            step="100"
                            className={`${inputClasses} font-mono`}
                            value={Number.isNaN(paperBalanceInit) ? '' : paperBalanceInit}
                            onChange={(e) => setPaperBalanceInit(parseFloat(e.target.value) || 0)}
                            disabled={isRunning}
                        />
                    </div>
                ) : (
                    <div className="space-y-2">
                        <label className="block text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
                            Exchange API Key (Required)
                        </label>
                        {matchingKeys.length === 0 ? (
                            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5">
                                    <AlertTriangle className="w-4 h-4 shrink-0" />
                                    No API key for {exchange.toUpperCase()}
                                </span>
                                <button
                                    type="button"
                                    onClick={onNavigateApiKeys}
                                    className="font-bold underline shrink-0 cursor-pointer"
                                >
                                    Add Key
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2 bg-slate-50 dark:bg-[#0B101D] rounded-xl px-3 border border-slate-200 dark:border-white/10">
                                <Key className="w-4 h-4 text-slate-400 shrink-0" />
                                <select
                                    className="w-full bg-transparent text-xs py-2.5 text-slate-900 dark:text-white outline-none border-none cursor-pointer [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-[#0B101D] dark:[&>option]:text-white"
                                    value={apiKeyId || ''}
                                    onChange={(e) =>
                                        setApiKeyId(e.target.value ? parseInt(e.target.value, 10) : undefined)
                                    }
                                    disabled={isRunning}
                                >
                                    <option value="">-- Select API Key --</option>
                                    {matchingKeys.map((k) => (
                                        <option key={k.id} value={k.id}>
                                            {k.name || `Key #${k.id}`}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Action Footer */}
            <div className={`flex ${compactMobile ? 'flex-row gap-2' : 'flex-col sm:flex-row gap-2.5'} pt-2 border-t border-slate-200 dark:border-white/10`}>
                {!isRunning ? (
                    <>
                        {selectedBotId && (
                            <button
                                type="button"
                                onClick={onSaveOnly}
                                disabled={isBusy}
                                className="flex-1 py-3 px-4 rounded-xl bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-800 dark:text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                                <Save size={14} />
                                Save Draft
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onStart}
                            disabled={isBusy}
                            className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:brightness-110 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-cyan-500/20 cursor-pointer disabled:opacity-50"
                        >
                            <Play size={14} fill="currentColor" />
                            {selectedBotId ? 'Update & Start' : 'Deploy Bot'}
                        </button>
                    </>
                ) : (
                    <button
                        type="button"
                        onClick={onStop}
                        disabled={isBusy}
                        className="w-full py-3 px-4 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-rose-500/25 cursor-pointer disabled:opacity-50"
                    >
                        <Square size={14} fill="currentColor" />
                        Stop Grid Bot
                    </button>
                )}
            </div>
        </section>
    );
};

export default GridConfigPanel;

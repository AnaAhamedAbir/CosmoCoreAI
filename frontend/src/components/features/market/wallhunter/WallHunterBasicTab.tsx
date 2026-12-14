import React from 'react';
import { Zap, Target } from 'lucide-react';
import CoinLogo from '@/components/common/CoinLogo';
import { InputField } from './WallHunterInputs';

export interface WallHunterBasicTabProps {
    form: any;
    setForm: React.Dispatch<React.SetStateAction<any>>;
    handleFormChange: (field: string, value: any) => void;
    symbol: string;
    exchange: string;
    tradingMode: 'spot' | 'futures';
    strategyMode: 'long' | 'short' | 'auto';
    setStrategyMode: React.Dispatch<React.SetStateAction<'long' | 'short' | 'auto'>>;
    isFutures: boolean;
    isShortMode: boolean;
    savedKeys: any[];
    availableExchanges: string[];
    cleanQuoteAsset: string;
    currencyPrefix: string;
    currencySuffix: string;
    displayDigits: number;
    dynamicStep: number;
    dynamicMax: number;
    useNativeTokenFee: boolean;
    setUseNativeTokenFee: React.Dispatch<React.SetStateAction<boolean>>;
    liveFeeRate: number | null;
    feeRate: number;
    feeUSD: number;
    tradeValue: number;
    spreadPct: number;
    grossProfitUSD: number;
    netProfitUSD: number;
    netProfitPct: number;
}

export const WallHunterBasicTab: React.FC<WallHunterBasicTabProps> = ({
    form,
    setForm,
    handleFormChange,
    symbol,
    exchange,
    tradingMode,
    strategyMode,
    setStrategyMode,
    isFutures,
    isShortMode,
    savedKeys,
    availableExchanges,
    cleanQuoteAsset,
    currencyPrefix,
    currencySuffix,
    displayDigits,
    dynamicStep,
    dynamicMax,
    useNativeTokenFee,
    setUseNativeTokenFee,
    liveFeeRate,
    feeRate,
    feeUSD,
    tradeValue,
    spreadPct,
    grossProfitUSD,
    netProfitUSD,
    netProfitPct,
}) => {
    return (
                        <div className="animate-fadeIn space-y-2.5">
                            {/* Card 1: Bot Identity & Core Strategy Engine */}
                            <div className="rounded-xl bg-[#04070e]/90 border border-white/10 p-2.5 space-y-2">
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase tracking-wider block">Bot Name (Optional)</label>
                                        <input
                                            className="w-full bg-[#0a101d] px-2.5 py-1.5 rounded-lg text-amber-300 outline-none border border-white/10 focus:border-amber-400/70 text-[12.5px] transition-colors font-mono font-bold h-[34px]"
                                            placeholder="Auto-generated if empty"
                                            value={form.botName}
                                            onChange={(e) => handleFormChange('botName', e.target.value)}
                                            maxLength={50}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase tracking-wider block">Strategy Engine</label>
                                        <div className="flex bg-[#0a101d] rounded-lg p-0.5 border border-white/10 h-[34px] gap-0.5">
                                            <button
                                                type="button"
                                                onClick={() => handleFormChange('selectedStrategy', 'wall_hunter')}
                                                className={`flex-1 h-full text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer ${form.selectedStrategy === 'wall_hunter' ? 'bg-amber-500 text-slate-950 shadow-[0_0_10px_rgba(245,158,11,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}
                                            >
                                                L2 Scalping
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleFormChange('selectedStrategy', 'cascading_bb')}
                                                className={`flex-1 h-full text-[10px] font-mono font-black uppercase rounded-md transition-all cursor-pointer ${form.selectedStrategy === 'cascading_bb' ? 'bg-purple-600 text-white shadow-[0_0_10px_rgba(147,51,234,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}
                                            >
                                                Cascading BB
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {form.selectedStrategy === 'cascading_bb' && (
                                    <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-white/10 animate-fadeIn">
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-mono text-gray-400 font-bold uppercase whitespace-nowrap block">Break (%)</label>
                                            <input
                                                type="number"
                                                step="0.1"
                                                className="w-full bg-[#0a101d] px-2 py-1.5 rounded-lg text-amber-300 outline-none border border-white/10 focus:border-cyan-400/60 text-[12.5px] font-mono font-bold"
                                                value={form.breakPercentage}
                                                onChange={(e) => handleFormChange('breakPercentage', parseFloat(e.target.value) || 0)}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-mono text-gray-400 font-bold uppercase whitespace-nowrap block">Tolerance</label>
                                            <input
                                                type="number"
                                                step="0.05"
                                                className="w-full bg-[#0a101d] px-2 py-1.5 rounded-lg text-amber-300 outline-none border border-white/10 focus:border-cyan-400/60 text-[12.5px] font-mono font-bold"
                                                value={form.bandTolerance}
                                                onChange={(e) => handleFormChange('bandTolerance', parseFloat(e.target.value) || 0)}
                                            />
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-mono text-gray-400 font-bold uppercase whitespace-nowrap block">TP Mode</label>
                                            <select
                                                className="w-full bg-[#0a101d] px-2 py-1.5 rounded-lg text-white outline-none text-[12.5px] font-semibold border border-white/10 focus:border-cyan-400/60 cursor-pointer"
                                                value={form.cascadingTpMode}
                                                onChange={(e) => handleFormChange('cascadingTpMode', e.target.value)}
                                            >
                                                <option className="bg-[#070b14] text-white" value="dynamic">Dynamic BB</option>
                                                <option className="bg-[#070b14] text-white" value="middle">Middle Band</option>
                                                <option className="bg-[#070b14] text-white" value="fixed">Fixed Spread</option>
                                            </select>
                                        </div>
                                    </div>
                                )}

                                {form.selectedStrategy === 'cascading_bb' && tradingMode === 'futures' && (
                                    <div className="animate-fadeIn space-y-1 pt-1.5 border-t border-white/10">
                                        <label className="text-[10px] font-mono text-cyan-300 font-bold uppercase block">Accumulation Mode</label>
                                        <div className="flex bg-[#0a101d] rounded-lg p-0.5 border border-white/10 gap-0.5">
                                            <button type="button" onClick={() => setStrategyMode('long')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded transition-all cursor-pointer ${strategyMode === 'long' ? 'bg-cyan-500 text-slate-950 shadow' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>Long Only</button>
                                            <button type="button" onClick={() => setStrategyMode('short')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded transition-all flex items-center justify-center gap-1 cursor-pointer ${strategyMode === 'short' ? 'bg-rose-600 text-white shadow' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>Short Only</button>
                                            <button type="button" onClick={() => setStrategyMode('auto')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded transition-all flex items-center justify-center gap-1 cursor-pointer ${strategyMode === 'auto' ? 'bg-purple-600 text-white shadow' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>Auto (Ping-Pong)</button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Card 2: Execution Account & Live API Key */}
                            {!form.isPaper && (
                                <div className="rounded-xl bg-rose-950/20 border border-rose-500/40 p-2.5 space-y-1.5 animate-fadeIn">
                                    <div className="flex items-center justify-between">
                                        <label className="text-[10px] font-mono font-black uppercase tracking-wider text-rose-300 flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse" />
                                            Real Exchange API Key ({form.exchange?.toUpperCase()})
                                        </label>
                                        <span className="text-[9.5px] font-mono text-rose-300/80 font-bold">LIVE ORDERS ACTIVE</span>
                                    </div>
                                    <select
                                        className="w-full bg-[#0a101d] border border-amber-500/35 focus:border-amber-400 px-2.5 py-1.5 rounded-lg text-white outline-none text-[12.5px] font-semibold cursor-pointer"
                                        value={form.apiKeyId}
                                        onChange={(e) => setForm({ ...form, apiKeyId: e.target.value })}
                                    >
                                        <option className="bg-[#070b14] text-white" value="">-- Choose Saved API Key --</option>
                                        {savedKeys.filter(k => k.exchange === form.exchange).map(k => (
                                            <option className="bg-[#070b14] text-white" key={k.id} value={k.id}>{k.name}</option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {/* Card 3: Market Routing & Order Execution Types */}
                            <div className="rounded-xl bg-[#04070e]/90 border border-white/10 p-2.5 space-y-2">
                                <div className="grid grid-cols-3 gap-2">
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">Target Asset</label>
                                        <div className="flex items-center gap-2 w-full bg-[#0a101d] px-2.5 py-1.5 rounded-lg border border-white/10">
                                            <CoinLogo symbol={form.symbol} className="h-4 w-4" />
                                            <input className="w-full bg-transparent text-amber-300 font-mono font-bold outline-none text-[12.5px] min-w-0" value={form.symbol} readOnly />
                                        </div>
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">Exchange</label>
                                        <select
                                            className="w-full bg-[#0a101d] border border-white/10 focus:border-amber-400/60 px-2 py-1.5 rounded-lg text-white outline-none text-[12.5px] font-semibold cursor-pointer"
                                            value={form.exchange}
                                            onChange={(e) => setForm({ ...form, exchange: e.target.value })}
                                        >
                                            {availableExchanges.length > 0 ? (
                                                availableExchanges.map(ex => (
                                                    <option key={ex} className="bg-[#070b14] text-white" value={ex}>
                                                        {ex.charAt(0).toUpperCase() + ex.slice(1)}
                                                    </option>
                                                ))
                                            ) : (
                                                <>
                                                    <option className="bg-[#070b14] text-white" value="binance">Binance</option>
                                                    <option className="bg-[#070b14] text-white" value="bybit">Bybit</option>
                                                    <option className="bg-[#070b14] text-white" value="okx">OKX</option>
                                                    <option className="bg-[#070b14] text-white" value="mexc">MEXC</option>
                                                </>
                                            )}
                                        </select>
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block truncate">
                                            {tradingMode === 'spot' && strategyMode === 'short' ? 'Sell Entry Type' : 'Sell Exit (TP)'}
                                        </label>
                                        <select className="w-full bg-[#0a101d] border border-white/10 rounded-lg px-2 py-1.5 text-white outline-none focus:border-cyan-400/60 text-[12.5px] font-bold cursor-pointer" value={form.sellOrderType} onChange={(e) => handleFormChange('sellOrderType', e.target.value)}>
                                            <option className="bg-[#070b14] text-white" value="market">Market (Normal)</option>
                                            <option className="bg-[#070b14] text-white" value="limit">Limit (Maker)</option>
                                            <option className="bg-[#070b14] text-white" value="marketable_limit">Marketable Limit (MEXC)</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Buy Order Type, Buffer & Timeout */}
                                <div className="flex gap-2 pt-1.5 border-t border-white/10">
                                    <div className="flex-1 space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">
                                            {tradingMode === 'spot' && strategyMode === 'short' ? 'Buy Exit (TP)' : 'Buy Entry Type'}
                                        </label>
                                        <select
                                            className="w-full bg-[#0a101d] border border-white/10 rounded-lg px-2 py-1.5 text-white outline-none focus:border-cyan-400/60 text-[12.5px] font-bold truncate cursor-pointer"
                                            value={form.buyOrderType}
                                            onChange={(e) => handleFormChange('buyOrderType', e.target.value)}
                                        >
                                            <option className="bg-[#070b14]" value="market">Market</option>
                                            <option className="bg-[#070b14]" value="limit">Limit (Maker)</option>
                                            <option className="bg-[#070b14]" value="marketable_limit">Marketable Limit</option>
                                        </select>
                                    </div>
                                    {(form.buyOrderType === 'marketable_limit' || form.sellOrderType === 'marketable_limit') && (
                                        <div className="w-[76px] space-y-1 animate-fadeIn">
                                            <label className="text-[10px] font-mono text-orange-400 font-bold uppercase block">Buffer %</label>
                                            <input
                                                type="number"
                                                step="0.01"
                                                className="w-full bg-orange-500/10 border border-orange-500/35 rounded-lg px-1.5 py-1.5 text-orange-300 outline-none text-center font-mono font-bold text-[12.5px]"
                                                value={form.limitBuffer}
                                                onChange={(e) => handleFormChange('limitBuffer', parseFloat(e.target.value))}
                                            />
                                        </div>
                                    )}
                                    <div className="w-[84px] space-y-1">
                                        <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block truncate" title="Max wait time before cancelling an unfilled LIMIT entry order.">
                                            Timeout (s)
                                        </label>
                                        <input
                                            type="number"
                                            className="w-full bg-[#0a101d] border border-white/10 rounded-lg px-1.5 py-1.5 text-white outline-none focus:border-cyan-400/60 font-mono font-bold text-center text-[12.5px]"
                                            value={form.entryOrderTimeout}
                                            onChange={(e) => handleFormChange('entryOrderTimeout', parseFloat(e.target.value) || 0)}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Spot Strategy Mode Selector */}
                            {tradingMode === 'spot' && (
                                <div className="flex flex-col gap-2 p-2.5 bg-[#04070e]/90 border border-white/10 rounded-xl animate-fadeIn">
                                    <div className="flex flex-col w-full space-y-1">
                                        <label className="text-[10px] font-mono text-cyan-300 font-black uppercase tracking-wider">Spot Direction & Inventory Mode</label>
                                        <div className="flex bg-[#0a101d] rounded-lg p-0.5 border border-white/10 gap-1">
                                            <button type="button" onClick={() => setStrategyMode('long')} className={`flex-1 py-1.5 px-1 text-[10px] font-mono font-bold uppercase rounded-md transition-all whitespace-nowrap cursor-pointer ${strategyMode === 'long' ? 'bg-cyan-500 text-slate-950 shadow-[0_0_8px_rgba(6,182,212,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>Long (Quote)</button>
                                            <button type="button" onClick={() => setStrategyMode('short')} className={`flex-1 py-1.5 px-1 text-[10px] font-mono font-bold uppercase rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${strategyMode === 'short' ? 'bg-amber-500 text-slate-950 shadow-[0_0_8px_rgba(245,158,11,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>
                                                <svg className="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 14l-7 7m0 0l-7-7m7 7V3" /></svg>
                                                Short (Base)
                                            </button>
                                            <button type="button" onClick={() => setStrategyMode('auto')} className={`flex-1 py-1.5 px-1 text-[10px] font-mono font-bold uppercase rounded-md transition-all flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${strategyMode === 'auto' ? 'bg-purple-600 text-white shadow-[0_0_8px_rgba(147,51,234,0.3)]' : 'text-gray-400 hover:text-white hover:bg-white/5'}`}>
                                                <svg className="w-2.5 h-2.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" /></svg>
                                                Bi-Directional
                                            </button>
                                        </div>
                                    </div>
                                    {strategyMode === 'auto' && (
                                        <div className="p-2 bg-purple-500/10 border border-purple-500/25 rounded-lg flex gap-2 items-start animate-fadeIn">
                                            <div className="bg-purple-500/20 p-1 rounded-md mt-0.5 shrink-0">
                                                <svg className="w-3.5 h-3.5 text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                            </div>
                                            <div>
                                                <h4 className="text-[11px] font-bold text-purple-300 mb-0.5">Bi-Directional (Auto) Mode</h4>
                                                <p className="text-[10px] text-gray-400 leading-snug">
                                                    Requires both {cleanQuoteAsset} and {form.symbol ? form.symbol.split('/')[0] : 'Base Token'} balances to accumulate from Buy Walls and distribute at Sell Walls.
                                                </p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Futures Margin, Direction & Leverage Card */}
                            {tradingMode === 'futures' && (
                                <div className="animate-fadeIn bg-orange-950/15 border border-orange-500/30 p-2.5 rounded-xl space-y-2.5">
                                    <div className="flex justify-between items-center">
                                        <h3 className="text-[11px] font-mono font-black text-orange-400 uppercase tracking-wider flex items-center gap-1.5">
                                            <Zap className="w-3.5 h-3.5 fill-orange-400" />
                                            Futures Leverage & Routing
                                        </h3>
                                        <span className={`text-[11px] font-mono font-black px-2 py-0.5 rounded border ${form.leverage > 20 ? 'bg-rose-500/20 border-rose-400/50 text-rose-300' : 'bg-orange-500/20 border-orange-400/40 text-orange-300'}`}>
                                            {form.leverage}x
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2.5">
                                        <div className="space-y-1">
                                            <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">Margin Mode</label>
                                            <div className="flex bg-[#0a101d] rounded-lg p-0.5 border border-white/10 gap-0.5">
                                                <button type="button" onClick={() => handleFormChange('marginMode', 'cross')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded cursor-pointer ${form.marginMode === 'cross' ? 'bg-orange-500 text-white' : 'text-gray-400 hover:text-white'}`}>Cross</button>
                                                <button type="button" onClick={() => handleFormChange('marginMode', 'isolated')} className={`flex-1 py-1 text-[10px] font-mono font-bold uppercase rounded cursor-pointer ${form.marginMode === 'isolated' ? 'bg-orange-500 text-white' : 'text-gray-400 hover:text-white'}`}>Isolated</button>
                                            </div>
                                        </div>
                                        {form.selectedStrategy !== 'cascading_bb' && (
                                            <div className="space-y-1">
                                                <label className="text-[10px] font-mono text-gray-400 font-bold uppercase block">Direction</label>
                                                <select
                                                    className="w-full bg-[#0a101d] border border-white/10 px-2 py-1 rounded-lg text-white outline-none text-[12px] font-bold cursor-pointer"
                                                    value={form.positionDirection}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        handleFormChange('positionDirection', val);
                                                        if (val === 'auto') handleFormChange('enableObImbalance', true);
                                                    }}
                                                >
                                                    <option className="bg-[#070b14]" value="auto">Auto (Heatmap Based)</option>
                                                    <option className="bg-[#070b14] text-emerald-400" value="long">Long Only</option>
                                                    <option className="bg-[#070b14] text-rose-400" value="short">Short Only</option>
                                                </select>
                                            </div>
                                        )}
                                    </div>

                                    {form.selectedStrategy !== 'cascading_bb' && form.positionDirection === 'auto' && (
                                        <div className="animate-fadeIn bg-[#0a101d] border border-orange-500/30 p-2 rounded-lg">
                                            <div className="flex justify-between items-center mb-1">
                                                <label className="text-[10px] font-mono font-bold text-orange-400 uppercase tracking-tight">Heatmap Imbalance Ratio</label>
                                                <span className="text-[11.5px] font-mono font-bold text-white">{form.obImbalanceRatio}x</span>
                                            </div>
                                            <div className="flex gap-2 items-center">
                                                <input
                                                    type="range"
                                                    min="1.1"
                                                    max="10.0"
                                                    step="0.1"
                                                    className="flex-1 h-1.5 accent-orange-500 bg-white/10 rounded-lg appearance-none cursor-pointer"
                                                    value={form.obImbalanceRatio}
                                                    onChange={(e) => handleFormChange('obImbalanceRatio', parseFloat(e.target.value))}
                                                />
                                                <input
                                                    type="number"
                                                    step="0.1"
                                                    className="w-14 bg-[#04070e] border border-white/10 rounded-md p-1 text-white text-center font-mono text-[12px]"
                                                    value={form.obImbalanceRatio}
                                                    onChange={(e) => handleFormChange('obImbalanceRatio', parseFloat(e.target.value))}
                                                />
                                            </div>
                                        </div>
                                    )}

                                    <div>
                                        <div className="flex justify-between items-end mb-1">
                                            <label className="text-[10px] font-mono font-bold text-gray-400 uppercase">Leverage (1x – 125x)</label>
                                        </div>
                                        <div className="flex gap-2 items-center">
                                            <input type="range" min="1" max="125" step="1" className={`flex-1 h-1.5 rounded-lg appearance-none cursor-pointer ${form.leverage > 20 ? 'accent-rose-500' : 'accent-orange-500'} bg-white/10`} value={form.leverage} onChange={(e) => handleFormChange('leverage', parseInt(e.target.value))} />
                                            <input type="number" min="1" max="125" className="w-16 bg-[#0a101d] border border-white/10 rounded-lg p-1 text-white outline-none focus:border-orange-500 text-center font-mono text-[12.5px] font-bold" value={form.leverage} onChange={(e) => handleFormChange('leverage', parseInt(e.target.value))} />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Card 4: Target Spread, Capital Allocation & Native Fee Discount */}
                            <div className="rounded-xl bg-[#04070e]/90 border border-cyan-500/20 p-2.5 space-y-2.5">
                                <div className={form.mlExecutionMode === 'advanced' ? 'opacity-30 pointer-events-none select-none grayscale transition-all' : ''}>
                                    <div className="flex justify-between items-end mb-1">
                                        <label className="text-[10px] font-mono font-bold text-gray-400 uppercase tracking-wider">Target Spread Profit</label>
                                        <span className="text-[12px] font-mono font-bold text-cyan-300">
                                            {form.spread.toString().includes('e') ? form.spread.toFixed(12).replace(/\.?0+$/, '') : form.spread} ({(spreadPct * 100).toFixed(2)}%)
                                        </span>
                                    </div>
                                    <div className="flex gap-2 items-center">
                                        <input type="range" min="0" max={dynamicMax} step={dynamicStep} className="flex-1 h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-cyan-400" value={form.spread} onChange={(e) => setForm({ ...form, spread: parseFloat(e.target.value) || 0 })} />
                                        <input type="number" min="0" step={dynamicStep} className="w-24 bg-[#0a101d] border border-white/10 rounded-lg p-1 text-white outline-none focus:border-cyan-400 text-center font-mono font-bold text-[12.5px]" value={form.spread.toString().includes('e') ? form.spread.toFixed(12).replace(/\.?0+$/, '') : form.spread} onChange={(e) => setForm({ ...form, spread: e.target.value === '' ? 0 : parseFloat(e.target.value) })} />
                                    </div>
                                </div>

                                {tradingMode === 'spot' && strategyMode === 'auto' ? (
                                    <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-white/10">
                                        <div className="min-w-0">
                                            <InputField label={`Margin Allocation (${cleanQuoteAsset})`} value={form.amount} onChange={(v: number | '') => setForm({ ...form, amount: v === '' || Number.isNaN(Number(v)) ? 0 : Number(v) })} step={10} />
                                        </div>
                                        <div className="min-w-0">
                                            <InputField label={`Margin Allocation (${form.symbol ? form.symbol.split('/')[0] : 'Base'})`} value={form.amount_base} onChange={(v: number | '') => setForm({ ...form, amount_base: v === '' || Number.isNaN(Number(v)) ? '' : String(v) })} step={1} />
                                            {!form.amount_base && (
                                                <div className="mt-0.5 text-[8.5px] font-mono text-gray-500 italic text-right">
                                                    Auto Calculate
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="space-y-1.5 pt-1.5 border-t border-white/10">
                                        <InputField label={`Margin Allocation (${form.symbol ? (tradingMode === 'spot' && strategyMode === 'short' ? form.symbol.split('/')[0] : cleanQuoteAsset) : 'USDT'})`} value={form.amount} onChange={(v: number | '') => setForm({ ...form, amount: v === '' || Number.isNaN(Number(v)) ? 0 : Number(v) })} step={10} />
                                        {!isShortMode && (
                                            <div className="grid grid-cols-5 gap-1">
                                                {[50, 100, 250, 500, 1000].map((preset) => (
                                                    <button
                                                        key={preset}
                                                        type="button"
                                                        onClick={() => setForm({ ...form, amount: preset })}
                                                        className={`py-0.5 rounded text-[10px] font-mono font-bold border transition-all cursor-pointer ${
                                                            form.amount === preset
                                                                ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200'
                                                                : 'bg-[#0a101d] border-white/10 text-gray-400 hover:text-white hover:border-white/25'
                                                        }`}
                                                    >
                                                        ${preset}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}

                                {(form.exchange === 'binance' || form.exchange === 'mexc' || form.exchange === 'kucoin') && (
                                    <div
                                        className="flex items-center gap-2 pt-1 cursor-pointer select-none"
                                        onClick={() => setUseNativeTokenFee(!useNativeTokenFee)}
                                    >
                                        <button
                                            type="button"
                                            className={`w-3.5 h-3.5 flex-shrink-0 rounded border flex items-center justify-center transition-colors cursor-pointer ${useNativeTokenFee ? 'bg-cyan-500 border-cyan-400' : 'border-gray-500'}`}
                                        >
                                            {useNativeTokenFee && <svg className="w-2.5 h-2.5 text-slate-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" /></svg>}
                                        </button>
                                        <span className="text-[11px] font-mono font-bold text-gray-400 hover:text-gray-200">
                                            Pay fees in {form.exchange === 'binance' ? 'BNB (25% Discount)' : form.exchange === 'mexc' ? 'MX (20% Discount)' : 'KCS (20% Discount)'}
                                        </span>
                                    </div>
                                )}
                            </div>

                            {/* Card 5: Institutional Estimated Profit Analysis KPI Card */}
                            {form.mlExecutionMode !== 'advanced' ? (
                                <div className="bg-[#04070e] p-2.5 rounded-xl border border-cyan-500/25 shadow-[0_0_12px_rgba(6,182,212,0.06)] space-y-1.5">
                                    <div className="flex items-center justify-between">
                                        <h4 className="text-[10px] font-mono font-black uppercase text-gray-400 flex items-center gap-1.5 tracking-wider">
                                            <svg className="w-3 h-3 text-cyan-400" fill="currentColor" viewBox="0 0 20 20"><path d="M2 11a1 1 0 011-1h2a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5zM8 7a1 1 0 011-1h2a1 1 0 011 1v9a1 1 0 01-1 1H9a1 1 0 01-1-1V7zM14 4a1 1 0 011-1h2a1 1 0 011 1v12a1 1 0 01-1 1h-2a1 1 0 01-1-1V4z" /></svg>
                                            Estimated Trade Yield
                                        </h4>
                                        {liveFeeRate !== null && (
                                            <span className="text-[9px] font-mono text-emerald-300 border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.2 rounded cursor-help" title="Live VIP/Account fee fetched directly from exchange.">
                                                API FEE TIER
                                            </span>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono">
                                        <div className="p-1.5 rounded-lg bg-[#0a101d] border border-white/5">
                                            <span className="text-[9px] text-gray-400 uppercase block">Exposure {isFutures && `(${form.leverage}x)`}</span>
                                            <strong className="text-gray-200">{currencyPrefix}{tradeValue.toFixed(isShortMode ? Math.max(2, displayDigits - 2) : 2)}{currencySuffix}</strong>
                                        </div>
                                        <div className="p-1.5 rounded-lg bg-[#0a101d] border border-white/5">
                                            <span className="text-[9px] text-gray-400 uppercase block">Gross ({(spreadPct * 100).toFixed(2)}%)</span>
                                            <strong className="text-emerald-400">+{currencyPrefix}{grossProfitUSD.toFixed(isShortMode ? Math.max(2, displayDigits) : 2)}{currencySuffix}</strong>
                                        </div>
                                        <div className="p-1.5 rounded-lg bg-[#0a101d] border border-white/5">
                                            <span className="text-[9px] text-gray-400 uppercase block">Fees ({(feeRate * 100).toFixed(3)}%)</span>
                                            <strong className="text-rose-400">-{currencyPrefix}{feeUSD.toFixed(isShortMode ? Math.max(3, displayDigits + 1) : 3)}{currencySuffix}</strong>
                                        </div>
                                    </div>
                                    <div className="pt-1 border-t border-white/10 flex justify-between items-center">
                                        <span className="text-[11px] font-mono font-bold uppercase text-gray-400">Net Est. Profit Per Cycle</span>
                                        <span className={`text-[13px] font-mono font-black ${netProfitUSD > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                            {netProfitUSD > 0 ? '+' : ''}{currencyPrefix}{netProfitUSD.toFixed(isShortMode ? Math.max(2, displayDigits) : 2)}{currencySuffix} ({netProfitPct > 0 ? '+' : ''}{netProfitPct.toFixed(2)}%)
                                        </span>
                                    </div>
                                </div>
                            ) : (
                                <div className="bg-purple-500/10 p-2.5 rounded-xl border border-purple-500/30 shadow-[0_0_12px_rgba(168,85,247,0.08)]">
                                    <h4 className="text-[10.5px] font-mono font-black uppercase text-purple-300 mb-1 flex items-center gap-1.5">
                                        <span className="text-[13px] animate-pulse">🤖</span> AI Dynamic Exit Mode Active
                                    </h4>
                                    <p className="text-[11px] text-gray-300 leading-snug">
                                        Fixed spread yield is overridden because your ML model dynamically controls Take-Profit & Stop-Loss exits using live L2 order flow.
                                    </p>
                                </div>
                            )}
                        </div>
    );
};

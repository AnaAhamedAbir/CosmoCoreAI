import React from 'react';
import { createPortal } from 'react-dom';
import type { QuantumAiResult } from '@/utils/quantumAi';

export interface QuantumAiHudProps {
    symbol: string;
    quantumAiData: QuantumAiResult[];
    quantumAiHudPos: { x: number; y: number };
    isDraggingQuantumAi: boolean;
    handleHudMouseDown: (e: React.MouseEvent<HTMLDivElement>) => void;
    isThermalGuard: boolean;
}

export const QuantumAiHud: React.FC<QuantumAiHudProps> = ({
    symbol,
    quantumAiData,
    quantumAiHudPos,
    isDraggingQuantumAi,
    handleHudMouseDown,
    isThermalGuard,
}) => {
    if (!quantumAiData || quantumAiData.length === 0) return null;
                    const last = quantumAiData[quantumAiData.length - 1];
                    const hasSignal = last.bullEntry || last.bearEntry;
                    const isBull = last.bullEntry;
                    const conf = isBull ? last.bullConfidence : last.bearConfidence;
                    const qp = Math.round(last.quantumPower);

                    // Helpers
                    const HudDot = ({ color }: { color: string }) => (
                        <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0, marginRight: 4 }} />
                    );
                    const HudSectionHeader = ({ label, color }: { label: string; color: string }) => (
                        <div className="flex items-center gap-1 my-1.5">
                            <div className="flex-1 h-[1px] border-t border-dashed border-gray-300 dark:border-white/10" />
                            <span style={{ color }} className="text-[9px] font-bold tracking-widest uppercase px-1 whitespace-nowrap">{label}</span>
                            <div className="flex-1 h-[1px] border-t border-dashed border-gray-300 dark:border-white/10" />
                            </div>
                    );
                    const HudRow = ({ label, value, dot, valColor }: { label: string; value: string; dot?: string; valColor?: string }) => (
                        <div className="flex justify-between items-center py-0.5 border-b border-gray-100 dark:border-white/5">
                            <span className="text-[10px] text-gray-600 dark:text-gray-400 tracking-wide">{label}</span>
                            <span style={{ color: valColor }} className="flex items-center text-[10px] font-semibold text-gray-800 dark:text-gray-200 font-mono">
                                {dot && <HudDot color={dot} />}{value}
                            </span>
                            </div>
                    );

                    const signalColor = hasSignal ? (isBull ? '#059669' : '#dc2626') : '#64748b';
                    const volLabel = last.isMarketVolatile ? 'Trending' : 'Ranging';
                    const volColor = last.isMarketVolatile ? '#8b5cf6' : '#64748b';
                    const signalLabel = hasSignal ? (isBull ? 'BUY' : 'SELL') : 'NO SIGNAL';
                    const trendColor = last.emaBull ? '#059669' : last.emaBear ? '#dc2626' : '#64748b';
                    const trendLabel = last.emaBull ? 'Bullish' : last.emaBear ? 'Bearish' : 'Neutral';
                    const htfTrendColor = last.htfTrend === 'Bullish' ? '#059669' : '#dc2626';
                    const mtfTrendColor = last.mtfTrend === 'Bullish' ? '#059669' : '#dc2626';
                    const ichiColor = last.ichimokuStatus.includes('Bullish') ? '#059669' : last.ichimokuStatus.includes('Bearish') ? '#dc2626' : '#64748b';
                    const divColor = last.divergenceStatus.includes('Bullish') ? '#059669' : last.divergenceStatus.includes('Bearish') ? '#dc2626' : '#64748b';

                    const quantumHudElement = (
                        <div className="fixed z-[9999] select-none pointer-events-auto" style={{
                            width: 280,
                            fontFamily: "'Inter', sans-serif",
                            left: `${quantumAiHudPos.x}px`,
                            top: `${quantumAiHudPos.y}px`
                        }}>
                            <div className={`bg-white/95 dark:bg-[#0b1220]/95 border border-gray-200 dark:border-indigo-500/30 rounded-xl overflow-hidden shadow-2xl ${isThermalGuard ? '' : 'backdrop-blur-xl'}`}>
                                {/* Header */}
                                <div
                                    onMouseDown={handleHudMouseDown}
                                    className="bg-gray-100 dark:bg-gradient-to-r dark:from-[#1a1f3c] dark:to-[#12192e] border-b border-gray-200 dark:border-indigo-500/30 px-3.5 py-2.5 flex items-center gap-2 select-none"
                                    style={{
                                        cursor: isDraggingQuantumAi ? 'grabbing' : 'grab'
                                    }}
                                >
                                    <span className="text-base">🚀</span>
                                    <span className="text-[11px] font-black tracking-widest uppercase text-indigo-600 dark:text-transparent dark:bg-clip-text dark:bg-gradient-to-r dark:from-purple-400 dark:to-pink-400">
                                        QUANTUM AI v8 · {symbol}
                                    </span>
                                    <span className="ml-auto text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-white/10 text-indigo-600 dark:text-indigo-300">
                                        DRAG ME
                                    </span>
                                    </div>

                                {/* Body */}
                                <div className="p-3">
                                    {/* Signal rows */}
                                    <HudRow label="SIGNAL" value={signalLabel} dot={signalColor} valColor={signalColor} />
                                    <HudRow label="REASON" value={last.signalReason || 'No Signal'} valColor="#64748b" />
                                    <HudRow label="CONFIDENCE" value={`${Math.round(conf)}%`} valColor={conf >= 80 ? '#7c3aed' : conf >= 60 ? '#d97706' : '#64748b'} />
                                    <HudRow label="STRATEGY" value="Adaptive Quantum" valColor="#64748b" />

                                    {/* Quantum AI Section */}
                                    <HudSectionHeader label="QUANTUM AI" color="#7c3aed" />
                                    <HudRow label="Quantum Power" value={`${qp}%`} valColor={qp >= 70 ? '#7c3aed' : qp >= 40 ? '#d97706' : '#64748b'} />

                                    {/* Multi-Timeframe Section */}
                                    <HudSectionHeader label="MULTI-TIMEFRAME" color="#d97706" />
                                    <HudRow label="HTF Trend" value={`${last.htfTrend || 'N/A'} (240)`} dot={htfTrendColor} valColor={htfTrendColor} />
                                    <HudRow label="MTF Trend" value={`${last.mtfTrend || 'N/A'} (60)`} dot={mtfTrendColor} valColor={mtfTrendColor} />
                                    <HudRow label="Alignment" value={last.alignmentStatus || 'Mixed'} />

                                    {/* Ichimoku Section */}
                                    <HudSectionHeader label="ICHIMOKU" color="#d97706" />
                                    <HudRow label="Cloud Status" value={last.ichimokuStatus || 'N/A'} dot={ichiColor} valColor={ichiColor} />
                                    <HudRow label="TK Cross" value={last.tkCross || 'N/A'} />

                                    {/* Volume Profile Section */}
                                    <HudSectionHeader label="VOLUME PROFILE" color="#d97706" />
                                    <HudRow
                                        label="POC"
                                        value={last.pocPrice !== null ? last.pocPrice.toFixed(last.pocPrice < 10 ? 5 : 2) : 'N/A (VPVR off)'}
                                        valColor={last.pocPrice !== null ? '#06b6d4' : '#64748b'}
                                    />

                                    {/* Active Patterns Section */}
                                    <HudSectionHeader label="ACTIVE PATTERNS" color="#7c3aed" />
                                    <HudRow label="Chart Pattern" value={last.activePattern || 'None'} valColor={last.activePattern !== 'None' ? '#059669' : '#94a3b8'} />
                                    <HudRow label="Divergence" value={last.divergenceStatus || 'None'} dot={divColor} valColor={divColor} />

                                    {/* Market State Section */}
                                    <HudSectionHeader label="MARKET STATE" color="#d97706" />
                                    <HudRow label="Volatility" value={volLabel} dot={volColor} valColor={volColor} />
                                    <HudRow label="Trend" value={trendLabel} dot={trendColor} valColor={trendColor} />
                                    <HudRow label="Quantum Signal" value={hasSignal ? signalLabel : '—'} valColor={signalColor} />
                                    </div>

                                {/* Footer signal badge */}
                                <div className={`border-t border-gray-200 dark:border-white/10 px-3.5 py-2 text-center transition-all ${
                                    hasSignal
                                        ? isBull ? 'bg-emerald-50 dark:bg-emerald-500/10' : 'bg-rose-50 dark:bg-rose-500/10'
                                        : 'bg-gray-50 dark:bg-white/5'
                                }`}>
                                    <span style={{ color: signalColor }} className="text-[11px] font-black tracking-widest uppercase">
                                        {hasSignal ? `⚡ ${signalLabel} SIGNAL` : '○ NO SIGNAL'}
                                    </span>
                                    </div>
                                </div>
                            </div>
                    );

                    return typeof window !== 'undefined' ? createPortal(quantumHudElement, document.body) : null;
};

import React, { useMemo } from 'react';
import {
    ResponsiveContainer,
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
} from 'recharts';
import { useTheme } from '@/context/ThemeContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { RealBacktestResult } from '../types';
import { TrendingUp, TrendingDown, Target, BarChart3, Activity, DollarSign } from 'lucide-react';

const MetricCard: React.FC<{
    label: string;
    value: string;
    positive?: boolean;
    icon?: React.ReactNode;
}> = ({ label, value, positive, icon }) => (
    <div className="relative group bg-white dark:bg-[#0A0A0A]/40 border border-gray-200 dark:border-white/10 p-4 rounded-xl overflow-hidden transition-all hover:border-brand-primary/50">
        <div className="absolute top-0 right-0 p-3 opacity-15 group-hover:opacity-25 transition-opacity text-brand-primary">
            {icon}
        </div>
        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-1">{label}</p>
        <p
            className={`text-xl font-mono font-bold ${
                positive === true
                    ? 'text-emerald-500'
                    : positive === false
                      ? 'text-rose-500'
                      : 'text-slate-900 dark:text-white'
            }`}
        >
            {value}
        </p>
    </div>
);

const formatDateShort = (unixSec: number) => {
    if (!unixSec) return '';
    const d = new Date(unixSec * 1000);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const CustomTooltip: React.FC<any> = ({ active, payload }) => {
    if (!active || !payload || !payload.length) return null;
    const row = payload[0]?.payload;
    const dt = row?.time ? new Date(row.time * 1000).toLocaleString() : '';
    return (
        <div className="p-3 bg-white/95 dark:bg-[#050505]/95 backdrop-blur-md rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 text-xs space-y-1">
            <p className="font-semibold text-slate-900 dark:text-white">{dt}</p>
            {row?.equity !== undefined && (
                <p className="text-brand-primary font-mono">
                    Strategy: ${Number(row.equity).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </p>
            )}
            {row?.benchmark !== undefined && (
                <p className="text-gray-400 font-mono">
                    Buy & Hold: ${Number(row.benchmark).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                </p>
            )}
        </div>
    );
};

interface BacktestResultsViewProps {
    results: RealBacktestResult;
    appliedOptParams: Record<string, number> | null;
}

export const BacktestResultsView: React.FC<BacktestResultsViewProps> = ({
    results,
    appliedOptParams,
}) => {
    const { theme } = useTheme();
    const { isPhoneMobileUI } = useDeviceProfile();
    const axisColor = theme === 'dark' ? '#9CA3AF' : '#6B7280';
    const gridColor = theme === 'dark' ? '#1E293B' : '#E2E8F0';

    const profitPct = Number(results.profit_percent ?? 0);
    const maxDrawdown = Number(results.advanced_metrics?.max_drawdown ?? 0);
    const winRate = Number(
        results.trade_analysis?.win_rate ?? results.advanced_metrics?.win_rate ?? 0,
    );
    const sharpe = Number(results.advanced_metrics?.sharpe ?? 0);
    const totalTrades = Number(results.total_trades ?? results.trade_analysis?.total_closed ?? 0);
    const finalValue = Number(results.final_value ?? results.initial_cash ?? 0);

    const chartData = useMemo(() => {
        const eq = results.equity_curve || [];
        const bm = results.benchmark_curve || [];
        const bmByTime = new Map<number, number>();
        for (const p of bm) {
            bmByTime.set(p.time, p.value);
        }

        // Downsample smoothly if > 400 points to keep Recharts crisp
        const stride = eq.length > 400 ? Math.ceil(eq.length / 400) : 1;
        const rows: { time: number; label: string; equity: number; benchmark?: number }[] = [];
        for (let i = 0; i < eq.length; i += stride) {
            const pt = eq[i];
            rows.push({
                time: pt.time,
                label: formatDateShort(pt.time),
                equity: pt.value,
                benchmark: bmByTime.get(pt.time),
            });
        }
        return rows;
    }, [results]);

    const closedTrades = results.closed_trades || [];

    return (
        <div className={`${isPhoneMobileUI ? 'p-3 space-y-4' : 'h-full p-5 overflow-y-auto space-y-6'} animate-fade-in-slide-up`}>
            {/* Real Metrics Grid */}
            <div className={`grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 ${isPhoneMobileUI ? 'gap-2' : 'gap-3'}`}>
                <MetricCard
                    label="Total Return"
                    value={`${profitPct >= 0 ? '+' : ''}${profitPct.toFixed(2)}%`}
                    positive={profitPct >= 0}
                    icon={<TrendingUp className="w-4 h-4" />}
                />
                <MetricCard
                    label="Max Drawdown"
                    value={`${maxDrawdown.toFixed(2)}%`}
                    positive={false}
                    icon={<TrendingDown className="w-4 h-4" />}
                />
                <MetricCard
                    label="Win Rate"
                    value={`${winRate.toFixed(1)}%`}
                    positive={winRate >= 50}
                    icon={<Target className="w-4 h-4" />}
                />
                <MetricCard
                    label="Sharpe Ratio"
                    value={sharpe.toFixed(2)}
                    positive={sharpe >= 1}
                    icon={<BarChart3 className="w-4 h-4" />}
                />
                <MetricCard
                    label="Total Trades"
                    value={String(totalTrades)}
                    icon={<Activity className="w-4 h-4" />}
                />
                <MetricCard
                    label="Final Equity"
                    value={`$${finalValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
                    positive={finalValue >= results.initial_cash}
                    icon={<DollarSign className="w-4 h-4" />}
                />
            </div>

            {appliedOptParams && (
                <div className="p-3.5 bg-gradient-to-r from-brand-primary/10 to-purple-500/10 border border-brand-primary/25 rounded-xl flex flex-wrap justify-between items-center gap-3">
                    <div>
                        <h4 className="font-bold text-brand-primary text-xs uppercase tracking-wider">
                            Running with Optimized Parameters
                        </h4>
                        <p className="text-xs text-gray-500">
                            Verified on {results.symbol} ({results.total_candles} real candles).
                        </p>
                    </div>
                    <pre className={`text-[11px] bg-white dark:bg-black/30 px-3 py-1.5 rounded-lg text-slate-700 dark:text-gray-200 font-mono ${isPhoneMobileUI ? 'max-w-full overflow-x-auto whitespace-pre-wrap break-all' : ''}`}>
                        {JSON.stringify(appliedOptParams)}
                    </pre>
                </div>
            )}

            {/* Real Equity Curve Chart */}
            <div className="bg-white dark:bg-[#000000]/30 rounded-xl border border-gray-200 dark:border-white/10 p-4">
                <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        Equity Curve vs Buy & Hold ({results.symbol} • {results.total_candles} bars)
                    </h3>
                </div>
                {chartData.length === 0 ? (
                    <div className="h-64 flex items-center justify-center text-xs text-gray-400">
                        No equity curve points returned for this period.
                    </div>
                ) : (
                    <div className={isPhoneMobileUI ? 'h-56' : 'h-72'}>
                        <ResponsiveContainer debounce={150} width="100%" height="100%">
                            <LineChart data={chartData}>
                                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                                <XAxis
                                    dataKey="label"
                                    stroke={axisColor}
                                    tickLine={false}
                                    axisLine={false}
                                    minTickGap={30}
                                    fontSize={isPhoneMobileUI ? 10 : 11}
                                />
                                <YAxis
                                    stroke={axisColor}
                                    tickFormatter={(v) => `$${Number(v).toLocaleString()}`}
                                    tickLine={false}
                                    axisLine={false}
                                    width={isPhoneMobileUI ? 54 : 72}
                                    fontSize={isPhoneMobileUI ? 10 : 11}
                                    domain={['auto', 'auto']}
                                />
                                <Tooltip content={<CustomTooltip />} />
                                <Legend wrapperStyle={{ fontSize: '12px' }} />
                                <Line
                                    name="AI Strategy"
                                    type="monotone"
                                    dataKey="equity"
                                    stroke="#6366F1"
                                    strokeWidth={2.5}
                                    dot={false}
                                />
                                <Line
                                    name="Buy & Hold"
                                    type="monotone"
                                    dataKey="benchmark"
                                    stroke="#94A3B8"
                                    strokeWidth={1.5}
                                    strokeDasharray="4 4"
                                    dot={false}
                                />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                )}
            </div>

            {/* Real Closed Trades Table */}
            <div className="bg-white dark:bg-[#000000]/30 rounded-xl border border-gray-200 dark:border-white/10 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-200 dark:border-white/10 flex justify-between items-center">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                        Executed Round-Trip Trades ({closedTrades.length})
                    </h3>
                </div>
                {closedTrades.length === 0 ? (
                    <div className="p-6 text-center text-xs text-gray-400">
                        No closed trades triggered during this date range. Try adjusting parameters or widening dates.
                    </div>
                ) : (
                    <div className="overflow-x-auto max-h-64">
                        <table className="w-full text-left text-xs">
                            <thead className="bg-gray-50 dark:bg-white/5 text-gray-500 uppercase text-[10px]">
                                <tr>
                                    <th className="px-4 py-2">Side</th>
                                    <th className="px-4 py-2">Entry</th>
                                    <th className="px-4 py-2">Exit</th>
                                    <th className="px-4 py-2">Size</th>
                                    <th className="px-4 py-2">Net PnL</th>
                                    <th className="px-4 py-2">ROI %</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100 dark:divide-white/5 font-mono">
                                {closedTrades.slice(0, 50).map((t, idx) => {
                                    const net = Number(t.pnl_net ?? t.pnl ?? 0);
                                    const roi = Number(t.return_pct ?? t.pnl_percent ?? 0);
                                    return (
                                        <tr key={idx} className="hover:bg-gray-50 dark:hover:bg-white/5">
                                            <td className="px-4 py-2 uppercase">{t.side || 'LONG'}</td>
                                            <td className="px-4 py-2">
                                                {t.entry_price !== undefined ? Number(t.entry_price).toFixed(4) : '-'}
                                            </td>
                                            <td className="px-4 py-2">
                                                {t.exit_price !== undefined ? Number(t.exit_price).toFixed(4) : '-'}
                                            </td>
                                            <td className="px-4 py-2">
                                                {t.size !== undefined ? Number(t.size).toFixed(4) : '-'}
                                            </td>
                                            <td
                                                className={`px-4 py-2 font-semibold ${
                                                    net >= 0 ? 'text-emerald-500' : 'text-rose-500'
                                                }`}
                                            >
                                                {net >= 0 ? '+' : ''}${net.toFixed(2)}
                                            </td>
                                            <td
                                                className={`px-4 py-2 ${
                                                    roi >= 0 ? 'text-emerald-500' : 'text-rose-500'
                                                }`}
                                            >
                                                {roi >= 0 ? '+' : ''}
                                                {roi.toFixed(2)}%
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};

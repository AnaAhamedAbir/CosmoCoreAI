import React, { useEffect, useState, useCallback } from 'react';
import { Calendar, AlertCircle, RefreshCw } from 'lucide-react';
import apiClient from '@/services/client';

interface MacroEconomicEvent {
    event: string;
    actual?: string | null;
    forecast?: string | null;
    previous?: string | null;
    impact: string;
    date: string;
    status: string;
}

const EconomicCalendarWidget: React.FC<{ limit?: number }> = ({ limit = 5 }) => {
    const [events, setEvents] = useState<MacroEconomicEvent[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const fetchMacroEvents = useCallback(async (manual = false) => {
        if (manual) setRefreshing(true);
        try {
            const res = await apiClient.get<MacroEconomicEvent[]>('/sentiment/macro-economics');
            if (Array.isArray(res.data)) {
                // Prioritize Upcoming High-impact events first, then recently Published
                const sorted = [...res.data].sort((a, b) => {
                    const aUp = a.status === 'Upcoming' ? 0 : 1;
                    const bUp = b.status === 'Upcoming' ? 0 : 1;
                    if (aUp !== bUp) return aUp - bUp;
                    const aHigh = String(a.impact).toLowerCase() === 'high' ? 0 : 1;
                    const bHigh = String(b.impact).toLowerCase() === 'high' ? 0 : 1;
                    return aHigh - bHigh;
                });
                setEvents(sorted.slice(0, limit));
            }
        } catch (err) {
            console.error('Failed to load live macro calendar:', err);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [limit]);

    useEffect(() => {
        fetchMacroEvents(false);
        const timer = setInterval(() => fetchMacroEvents(false), 15 * 60 * 1000);
        return () => clearInterval(timer);
    }, [fetchMacroEvents]);

    const parseCurrencyAndTitle = (rawTitle: string) => {
        const match = rawTitle.match(/^([A-Z]{3})\s+(.+)$/);
        if (match) {
            return { currency: match[1], title: match[2] };
        }
        return { currency: 'USD', title: rawTitle };
    };

    const formatLocalTime = (dateStr: string) => {
        if (!dateStr) return '--';
        try {
            const iso = dateStr.replace(' UTC', 'Z').replace(' ', 'T');
            const parsed = new Date(iso);
            if (Number.isNaN(parsed.getTime())) return dateStr;
            return parsed.toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            });
        } catch {
            return dateStr;
        }
    };

    return (
        <div className="h-full flex flex-col rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
            <div className="flex justify-between items-center mb-3.5">
                <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-amber-500/15 border border-amber-500/25 text-amber-600 dark:text-amber-300">
                        <Calendar className="w-4 h-4" />
                    </div>
                    <div>
                        <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                            Macro Catalysts
                        </h2>
                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                            Live CPI, FOMC &amp; Employment Feed
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono font-black px-2 py-0.5 bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 rounded-md uppercase">
                        Live
                    </span>
                    <button
                        type="button"
                        onClick={() => fetchMacroEvents(true)}
                        disabled={refreshing}
                        aria-label="Refresh macro calendar"
                        className="p-1 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-500 dark:text-gray-400 cursor-pointer disabled:opacity-50"
                    >
                        <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-amber-500' : ''}`} />
                    </button>
                </div>
            </div>

            {loading ? (
                <div className="space-y-2 animate-pulse">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="h-16 rounded-xl bg-slate-100 dark:bg-[#0a101d]" />
                    ))}
                </div>
            ) : events.length === 0 ? (
                <div className="rounded-xl bg-slate-50 dark:bg-[#0a101d]/70 border border-dashed border-slate-200 dark:border-white/10 text-center py-5 px-3 text-xs font-mono text-slate-500 dark:text-gray-400">
                    No high-impact macro events scheduled right now.
                </div>
            ) : (
                <div className="space-y-2">
                    {events.map((evt, idx) => {
                        const { currency, title } = parseCurrencyAndTitle(evt.event);
                        const isHigh = String(evt.impact).toLowerCase() === 'high';
                        const isUpcoming = evt.status === 'Upcoming';
                        return (
                            <div
                                key={`${evt.event}-${idx}`}
                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0a101d] border border-slate-200/70 dark:border-white/10 group hover:border-amber-500/35 transition-colors"
                            >
                                <div className="flex justify-between items-center gap-2 mb-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="text-[10.5px] font-mono font-bold text-slate-500 dark:text-gray-400 truncate">
                                            {formatLocalTime(evt.date)}
                                        </span>
                                        <span className="text-[10px] font-mono font-black px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-gray-200">
                                            {currency}
                                        </span>
                                        {isHigh && <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />}
                                    </div>
                                    <span
                                        className={`text-[9.5px] font-mono font-black px-1.5 py-0.5 rounded uppercase shrink-0 ${
                                            isUpcoming
                                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/25'
                                                : 'bg-slate-200/80 dark:bg-white/5 text-slate-600 dark:text-gray-400 border border-slate-300/60 dark:border-white/10'
                                        }`}
                                    >
                                        {evt.status}
                                    </span>
                                </div>
                                <p className="text-xs font-bold text-slate-900 dark:text-white mb-1 truncate group-hover:text-amber-600 dark:group-hover:text-amber-300 transition-colors">
                                    {title}
                                </p>
                                <div className="flex gap-3.5 text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                                    <span>
                                        Act:{' '}
                                        <strong className={evt.actual ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-600 dark:text-gray-300'}>
                                            {evt.actual || '--'}
                                        </strong>
                                    </span>
                                    <span>
                                        Fcst: <strong className="text-slate-700 dark:text-gray-200">{evt.forecast || '--'}</strong>
                                    </span>
                                    <span>
                                        Prev: <strong className="text-slate-700 dark:text-gray-200">{evt.previous || '--'}</strong>
                                    </span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default EconomicCalendarWidget;

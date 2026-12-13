import React, { useEffect, useState } from 'react';
import { Activity, DollarSign, Globe, RefreshCcw, Sparkles, TrendingDown, TrendingUp } from 'lucide-react';
import api from '@/services/client';

interface EconomicEvent {
    event: string;
    actual: string | null;
    forecast: string;
    previous: string;
    impact: 'High' | 'Medium' | 'Low';
    date: string;
    status: 'Published' | 'Upcoming';
    source?: string;
}

interface FredSummary {
    us_cpi_yoy?: number;
    us_cpi_mom?: number;
    fed_funds_rate?: number;
    m2_supply_trillion?: number;
    m2_yoy_pct?: number;
    us_10y_yield?: number;
    us_unemployment?: number;
    us_nfp_k?: number;
}

interface DxyData {
    available: boolean;
    dxy?: number;
    change_7d_pct?: number;
    eur_usd?: number;
    usd_jpy?: number;
    gbp_usd?: number;
    crypto_impact?: string;
    as_of?: string;
    source?: string;
}

interface TradFiTicker {
    symbol: string;
    name: string;
    close: number;
    open: number;
    change_pct: number;
    date: string;
}

interface MacroIntelligence {
    regime: string;
    regime_tone: 'emerald' | 'rose' | 'amber';
    regime_score: number;
    fred_summary: FredSummary;
    dxy: DxyData;
    tradfi_equities?: {
        available: boolean;
        tickers: TradFiTicker[];
        source?: string;
    };
    events: EconomicEvent[];
    sources: string[];
    updated_at: string;
}

export const MacroEconomicWidget: React.FC = React.memo(() => {
    const [intel, setIntel] = useState<MacroIntelligence | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    // AI Summary State
    const [summary, setSummary] = useState<string | null>(null);
    const [isGenerating, setIsGenerating] = useState<boolean>(false);
    const [language, setLanguage] = useState<'en' | 'bn'>('en');

    const fetchData = async () => {
        setLoading(true);
        setError(null);
        try {
            const response = await api.get<MacroIntelligence>('/sentiment/macro-intelligence');
            setIntel(response.data);
        } catch (err) {
            console.error('Macro Intelligence Widget Error:', err);
            setError('Macro Intelligence Temporarily Unavailable');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
    }, []);

    const data = intel?.events || [];
    const fred = intel?.fred_summary || {};
    const dxy = intel?.dxy;
    const tradfiTickers = intel?.tradfi_equities?.tickers || [];

    const generateAiSummary = async () => {
        if (!intel) return;
        setIsGenerating(true);
        try {
            const response = await api.post('/sentiment/macro-summary', {
                data: JSON.stringify({
                    regime: intel.regime,
                    fred_summary: intel.fred_summary,
                    dxy: intel.dxy,
                    events: data.slice(0, 12),
                }),
                language,
            });
            setSummary(response.data.summary);
        } catch (err) {
            console.error('Summary Gen Error:', err);
        } finally {
            setIsGenerating(false);
        }
    };

    const getSentimentColor = (item: EconomicEvent) => {
        if (!item.actual) return 'text-slate-400';

        const cleanVal = (val: string) => parseFloat(val.replace('%', '').replace('K', '').replace('M', '').replace('$', '').replace('T', ''));
        const actual = cleanVal(item.actual);
        const forecast = cleanVal(item.forecast);

        if (isNaN(actual) || isNaN(forecast)) return 'text-slate-700 dark:text-slate-200';

        const isInflation = item.event.includes('CPI') || item.event.includes('PPI') || item.event.includes('Inflation');
        const isUnemployment = item.event.includes('Unemployment');
        const isBadIfHigh = isInflation || isUnemployment || item.event.includes('Funds') || item.event.includes('Yield');

        if (isBadIfHigh) {
            return actual < forecast
                ? 'text-emerald-600 dark:text-emerald-400'
                : actual > forecast
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500 dark:text-slate-400';
        }
        return actual > forecast
            ? 'text-emerald-600 dark:text-emerald-400'
            : actual < forecast
              ? 'text-rose-600 dark:text-rose-400'
              : 'text-slate-500 dark:text-slate-400';
    };

    if (loading && !intel) {
        return <div className="h-72 animate-pulse bg-slate-100 dark:bg-[#050505]/50 rounded-2xl" />;
    }
    if (error && !intel) {
        return (
            <div className="h-64 flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#070b14] text-slate-500 text-xs font-mono">
                <span>{error}</span>
                <button
                    type="button"
                    onClick={fetchData}
                    className="px-3 py-1.5 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold cursor-pointer"
                >
                    Retry Live Feed
                </button>
            </div>
        );
    }

    const regimeTone = intel?.regime_tone || 'amber';

    return (
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#070b14] shadow-sm">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.02]">
                <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400">
                        <Globe className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-black text-transparent bg-clip-text bg-gradient-to-r from-blue-700 to-indigo-700 dark:from-blue-200 dark:to-indigo-200 text-lg tracking-tight">
                                Global Macro Economy &amp; Liquidity Desk
                            </h3>
                            {intel?.regime && (
                                <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-black uppercase border ${
                                        regimeTone === 'emerald'
                                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                                            : regimeTone === 'rose'
                                              ? 'bg-rose-500/15 border-rose-500/35 text-rose-600 dark:text-rose-300'
                                              : 'bg-amber-500/15 border-amber-500/35 text-amber-600 dark:text-amber-300'
                                    }`}
                                >
                                    {intel.regime}
                                </span>
                            )}
                        </div>
                        <p className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">
                            Live FRED Federal Reserve Benchmarks • ECB ICE DXY Basket • Economic Calendar
                        </p>
                    </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                    <div className="flex bg-slate-100 dark:bg-[#0A0A0A]/50 rounded-lg p-0.5 border border-slate-200 dark:border-[#1F1F1F]/50">
                        <button
                            type="button"
                            onClick={() => setLanguage('en')}
                            className={`px-2 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                                language === 'en'
                                    ? 'bg-indigo-500 text-white shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-300'
                            }`}
                        >
                            EN
                        </button>
                        <button
                            type="button"
                            onClick={() => setLanguage('bn')}
                            className={`px-2 py-1 rounded text-[10px] font-bold transition-all cursor-pointer ${
                                language === 'bn'
                                    ? 'bg-indigo-500 text-white shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-300'
                            }`}
                        >
                            BN
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={generateAiSummary}
                        disabled={isGenerating}
                        className="group flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 hover:border-indigo-500/40 transition-all text-xs font-bold uppercase tracking-wider disabled:opacity-50 cursor-pointer"
                    >
                        {isGenerating ? (
                            <Activity className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">AI Overview</span>
                    </button>

                    <button
                        type="button"
                        onClick={fetchData}
                        className="p-2 rounded-lg bg-white dark:bg-[#0A0A0A]/50 border border-slate-200 dark:border-[#1F1F1F] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                        title="Refresh Official FRED & ECB Macro Data"
                    >
                        <RefreshCcw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                    </button>
                </div>
            </div>

            {/* Live FRED + Frankfurter DXY Macro KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 p-4 border-b border-slate-200 dark:border-white/10 bg-slate-50/50 dark:bg-[#050811]/60 font-mono">
                <div className="p-2.5 rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200 dark:border-white/10">
                    <span className="block text-[9.5px] uppercase text-slate-500 dark:text-gray-400">US CPI (YoY)</span>
                    <span className="text-base font-black text-slate-900 dark:text-white">
                        {fred.us_cpi_yoy !== undefined ? `${fred.us_cpi_yoy.toFixed(2)}%` : '--'}
                    </span>
                    <span className="block text-[9.5px] text-slate-400">
                        MoM: {fred.us_cpi_mom !== undefined ? `${fred.us_cpi_mom >= 0 ? '+' : ''}${fred.us_cpi_mom.toFixed(2)}%` : '--'}
                    </span>
                </div>

                <div className="p-2.5 rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200 dark:border-white/10">
                    <span className="block text-[9.5px] uppercase text-slate-500 dark:text-gray-400">Fed Funds Rate</span>
                    <span className="text-base font-black text-indigo-600 dark:text-indigo-400">
                        {fred.fed_funds_rate !== undefined ? `${fred.fed_funds_rate.toFixed(2)}%` : '--'}
                    </span>
                    <span className="block text-[9.5px] text-slate-400">FRED Effective Rate</span>
                </div>

                <div className="p-2.5 rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200 dark:border-white/10">
                    <span className="block text-[9.5px] uppercase text-slate-500 dark:text-gray-400">M2 Liquidity</span>
                    <span
                        className={`text-base font-black ${
                            (fred.m2_yoy_pct ?? 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                    >
                        {fred.m2_yoy_pct !== undefined ? `${fred.m2_yoy_pct >= 0 ? '+' : ''}${fred.m2_yoy_pct.toFixed(2)}%` : '--'}
                    </span>
                    <span className="block text-[9.5px] text-slate-400">
                        {fred.m2_supply_trillion !== undefined ? `$${fred.m2_supply_trillion.toFixed(2)}T YoY` : 'FRED M2SL'}
                    </span>
                </div>

                <div className="p-2.5 rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200 dark:border-white/10">
                    <span className="block text-[9.5px] uppercase text-slate-500 dark:text-gray-400">US 10Y Treasury</span>
                    <span className="text-base font-black text-amber-600 dark:text-amber-400">
                        {fred.us_10y_yield !== undefined ? `${fred.us_10y_yield.toFixed(2)}%` : '--'}
                    </span>
                    <span className="block text-[9.5px] text-slate-400">
                        Unemp: {fred.us_unemployment !== undefined ? `${fred.us_unemployment.toFixed(1)}%` : '--'}
                    </span>
                </div>

                <div className="p-2.5 rounded-xl bg-white dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 col-span-2 sm:col-span-1">
                    <div className="flex items-center justify-between">
                        <span className="text-[9.5px] uppercase text-slate-500 dark:text-gray-400 flex items-center gap-1">
                            <DollarSign className="w-3 h-3" /> DXY Proxy
                        </span>
                        {dxy?.available && dxy.change_7d_pct !== undefined && (
                            <span
                                className={`text-[9.5px] font-black flex items-center gap-0.5 ${
                                    dxy.change_7d_pct < 0
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {dxy.change_7d_pct < 0 ? <TrendingDown className="w-2.5 h-2.5" /> : <TrendingUp className="w-2.5 h-2.5" />}
                                {dxy.change_7d_pct >= 0 ? '+' : ''}
                                {dxy.change_7d_pct.toFixed(2)}%
                            </span>
                        )}
                    </div>
                    <span className="text-base font-black text-slate-900 dark:text-white">
                        {dxy?.available && dxy.dxy !== undefined ? dxy.dxy.toFixed(2) : '--'}
                    </span>
                    <span className="block text-[9px] text-slate-400 truncate">
                        {dxy?.crypto_impact || 'ECB FX Basket'}
                    </span>
                </div>
            </div>

            {/* Marketstack TradFi Cross-Asset Risk-On/Risk-Off Strip (SPY, QQQ, GLD, COIN) */}
            {tradfiTickers.length > 0 && (
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-white/10 bg-white dark:bg-[#070b14] flex flex-wrap items-center justify-between gap-2 font-mono">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-gray-400">
                        TradFi Risk Benchmarks (Marketstack):
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                        {tradfiTickers.map((t) => {
                            const isUp = t.change_pct >= 0;
                            return (
                                <div
                                    key={t.symbol}
                                    className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-[#050811] border border-slate-200 dark:border-white/10 flex items-center gap-2 text-[11px]"
                                    title={`${t.name} (${t.date})`}
                                >
                                    <span className="font-black text-slate-900 dark:text-white">{t.symbol}</span>
                                    <span className="text-slate-600 dark:text-slate-300">${t.close.toFixed(2)}</span>
                                    <span
                                        className={`font-bold ${
                                            isUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        {isUp ? '+' : ''}
                                        {t.change_pct.toFixed(2)}%
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* AI Summary Section */}
            {summary && (
                <div className="p-4 bg-indigo-50 dark:bg-indigo-900/10 border-b border-indigo-200 dark:border-indigo-500/10 animate-fade-in">
                    <div className="flex gap-3">
                        <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400 flex-shrink-0 mt-0.5" />
                        <div>
                            <h4 className="text-xs font-bold text-indigo-700 dark:text-indigo-300 uppercase mb-1">
                                AI Macro Analysis ({language === 'en' ? 'English' : 'Bengali'})
                            </h4>
                            <p className="text-sm text-indigo-950/85 dark:text-indigo-100/80 leading-relaxed font-medium">
                                {summary}
                            </p>
                        </div>
                    </div>
                </div>
            )}

            {/* Table */}
            <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                    <thead>
                        <tr className="text-[10px] uppercase font-bold text-slate-500 border-b border-slate-200 dark:border-[#141414]/50 bg-slate-50/70 dark:bg-[#050505]/20">
                            <th className="py-3 px-4">Event / Benchmark</th>
                            <th className="py-3 px-4">Date</th>
                            <th className="py-3 px-4">Actual</th>
                            <th className="py-3 px-4">Forecast</th>
                            <th className="py-3 px-4">Previous</th>
                            <th className="py-3 px-4 text-right">Impact</th>
                        </tr>
                    </thead>
                    <tbody className="text-sm font-mono divide-y divide-slate-200/70 dark:divide-slate-800/30">
                        {data.map((item, idx) => (
                            <tr
                                key={`${item.event}-${idx}`}
                                className={`hover:bg-slate-50 dark:hover:bg-[#0A0A0A]/30 transition-colors ${
                                    item.status === 'Upcoming' ? 'bg-blue-500/5' : ''
                                }`}
                            >
                                <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-200">
                                    <div>{item.event}</div>
                                    {item.source && (
                                        <span className="text-[9.5px] font-normal text-slate-400">{item.source}</span>
                                    )}
                                </td>
                                <td className="py-3 px-4 text-slate-500 dark:text-slate-400 text-xs">{item.date}</td>
                                <td className={`py-3 px-4 font-bold ${getSentimentColor(item)}`}>
                                    {item.actual || '--'}
                                </td>
                                <td className="py-3 px-4 text-slate-500 dark:text-slate-400">{item.forecast}</td>
                                <td className="py-3 px-4 text-slate-500">{item.previous}</td>
                                <td className="py-3 px-4 text-right">
                                    <span
                                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border ${
                                            item.impact === 'High'
                                                ? 'bg-red-500/10 text-red-600 dark:text-red-500 border-red-500/20'
                                                : item.impact === 'Medium'
                                                  ? 'bg-orange-500/10 text-orange-600 dark:text-orange-500 border-orange-500/20'
                                                  : 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20'
                                        }`}
                                    >
                                        {item.impact}
                                    </span>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-[#141414]/50 bg-slate-50 dark:bg-slate-950/30 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 font-mono">
                <span>
                    Verified Live Sources:{' '}
                    {intel?.sources?.length ? intel.sources.join(' • ') : 'FRED (Federal Reserve) • ECB Frankfurter FX'}
                </span>
                <span>
                    Updated:{' '}
                    {intel?.updated_at
                        ? new Date(intel.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        : 'LIVE'}
                </span>
            </div>
        </div>
    );
});

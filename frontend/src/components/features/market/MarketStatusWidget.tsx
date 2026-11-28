import React, { useState, useEffect, useMemo } from 'react';
import { Clock, Globe } from 'lucide-react';
import { isThermalGuardActive } from '@/utils/deviceProfile';

interface SessionConfig {
    name: string;
    tz: string;
    openHour: number;
    openMin: number;
    closeHour: number;
    closeMin: number;
    note: string;
}

const GLOBAL_SESSIONS: SessionConfig[] = [
    { name: 'New York', tz: 'America/New_York', openHour: 9, openMin: 30, closeHour: 16, closeMin: 0, note: 'NYSE / Macro' },
    { name: 'London', tz: 'Europe/London', openHour: 8, openMin: 0, closeHour: 16, closeMin: 30, note: 'LSE / FX Core' },
    { name: 'Tokyo', tz: 'Asia/Tokyo', openHour: 9, openMin: 0, closeHour: 15, closeMin: 0, note: 'TSE / Asia Vol' },
    { name: 'Sydney', tz: 'Australia/Sydney', openHour: 10, openMin: 0, closeHour: 16, closeMin: 0, note: 'ASX Open' },
];

const getLocalParts = (date: Date, timeZone: string) => {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone,
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(date);

    const map: Record<string, string> = {};
    for (const p of parts) {
        map[p.type] = p.value;
    }
    const hour = Number(map.hour === '24' ? '0' : map.hour || '0');
    const minute = Number(map.minute || '0');
    const weekday = map.weekday || 'Mon';
    return {
        weekday,
        hour,
        minute,
        timeStr: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
};

const evaluateSession = (date: Date, cfg: SessionConfig) => {
    const { weekday, hour, minute, timeStr } = getLocalParts(date, cfg.tz);
    const isWeekend = weekday === 'Sat' || weekday === 'Sun';
    const nowMins = hour * 60 + minute;
    const openMins = cfg.openHour * 60 + cfg.openMin;
    const closeMins = cfg.closeHour * 60 + cfg.closeMin;

    const isOpen = !isWeekend && nowMins >= openMins && nowMins < closeMins;

    let subStatus = '';
    if (isWeekend) {
        subStatus = 'Weekend';
    } else if (isOpen) {
        const rem = closeMins - nowMins;
        subStatus = `Closes in ${Math.floor(rem / 60)}h ${rem % 60}m`;
    } else if (nowMins < openMins) {
        const rem = openMins - nowMins;
        subStatus = `Opens in ${Math.floor(rem / 60)}h ${rem % 60}m`;
    } else {
        subStatus = 'After hours';
    }

    return {
        ...cfg,
        timeStr,
        weekday,
        isOpen,
        subStatus,
    };
};

const MarketStatusWidget: React.FC = () => {
    const [currentTime, setCurrentTime] = useState(() => new Date());

    useEffect(() => {
        const intervalMs = isThermalGuardActive() ? 30000 : 10000;
        const timer = setInterval(() => setCurrentTime(new Date()), intervalMs);
        return () => clearInterval(timer);
    }, []);

    const evaluated = useMemo(
        () => GLOBAL_SESSIONS.map((s) => evaluateSession(currentTime, s)),
        [currentTime]
    );

    const isNyOpen = evaluated.find((s) => s.name === 'New York')?.isOpen ?? false;
    const isLondonOpen = evaluated.find((s) => s.name === 'London')?.isOpen ?? false;
    const isOverlap = isNyOpen && isLondonOpen;

    return (
        <div className="h-full flex flex-col rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-4 lg:p-5 shadow-sm dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
            <div className="flex items-center justify-between gap-2 mb-3.5">
                <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/25 text-cyan-600 dark:text-cyan-300">
                        <Globe className="w-4 h-4" />
                    </div>
                    <div>
                        <h2 className="text-base font-black text-slate-900 dark:text-white tracking-tight">
                            Global Liquidity Sessions
                        </h2>
                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-gray-400">
                            Crypto 24/7 • TradFi Vol Windows
                        </p>
                    </div>
                </div>
                {isOverlap ? (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-mono font-black uppercase">
                        LDN-NY Overlap
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-gray-300 text-[10px] font-mono font-bold">
                        <Clock className="w-3 h-3 text-cyan-500" />
                        UTC {currentTime.toISOString().slice(11, 16)}
                    </span>
                )}
            </div>

            <div className="grid grid-cols-2 gap-2">
                {evaluated.map((session) => (
                    <div
                        key={session.name}
                        className={`p-2.5 rounded-xl border transition-colors ${
                            session.isOpen
                                ? 'bg-emerald-500/[0.06] dark:bg-emerald-500/[0.07] border-emerald-500/25'
                                : 'bg-slate-50 dark:bg-[#0a101d] border-slate-200/70 dark:border-white/10'
                        }`}
                    >
                        <div className="flex items-center justify-between gap-1">
                            <p className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                {session.name}
                            </p>
                            <span
                                className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-black tracking-wider border shrink-0 ${
                                    session.isOpen
                                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-slate-200/70 dark:bg-white/5 border-slate-300/60 dark:border-white/10 text-slate-500 dark:text-gray-400'
                                }`}
                            >
                                {session.isOpen ? 'OPEN' : 'CLOSED'}
                            </span>
                        </div>
                        <div className="mt-1 flex items-baseline justify-between gap-1 font-mono">
                            <span className="text-xs font-black text-slate-800 dark:text-slate-200 tabular-nums">
                                {session.timeStr}
                            </span>
                            <span className="text-[9.5px] text-slate-500 dark:text-gray-400 truncate">
                                {session.subStatus}
                            </span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default MarketStatusWidget;

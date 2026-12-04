import React from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldCheck, XCircle, Gauge } from 'lucide-react';
import type { ApiKeyHealthResult } from '@/services/settings';

interface ApiKeyHealthBadgesProps {
    result: ApiKeyHealthResult;
    compact?: boolean;
}

const PermBadge: React.FC<{ label: string; enabled: boolean | null | undefined; invertDanger?: boolean }> = ({
    label,
    enabled,
    invertDanger = false,
}) => {
    if (enabled === null || enabled === undefined) return null;

    const isGood = invertDanger ? !enabled : enabled;
    const tone = isGood
        ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 border-emerald-500/25'
        : invertDanger
            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/35 font-extrabold'
            : 'bg-slate-200/70 dark:bg-white/5 text-slate-500 dark:text-slate-400 border-slate-300/60 dark:border-white/10';

    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold ${tone}`}>
            {isGood ? (
                <CheckCircle2 className="w-3 h-3 shrink-0" />
            ) : invertDanger ? (
                <ShieldAlert className="w-3 h-3 shrink-0" />
            ) : (
                <XCircle className="w-3 h-3 shrink-0 opacity-70" />
            )}
            <span>{label}</span>
        </span>
    );
};

export const ApiKeyHealthBadges: React.FC<ApiKeyHealthBadgesProps> = ({ result, compact = false }) => {
    const isError = !result.ok;
    const isWarn = result.ok && (result.security_status === 'warning' || (result.warnings?.length ?? 0) > 0);

    const containerTone = isError
        ? 'bg-rose-500/[0.08] border-rose-500/30'
        : isWarn
            ? 'bg-amber-500/[0.08] border-amber-500/30'
            : 'bg-emerald-500/[0.07] border-emerald-500/25';

    return (
        <div className={`rounded-xl border ${containerTone} ${compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'}`}>
            {/* Top summary bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-bold">
                    {isError ? (
                        <>
                            <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                            <span className="text-rose-600 dark:text-rose-400">Connection Failed</span>
                        </>
                    ) : isWarn ? (
                        <>
                            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                            <span className="text-amber-600 dark:text-amber-300">Connected (Action Recommended)</span>
                        </>
                    ) : (
                        <>
                            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                            <span className="text-emerald-700 dark:text-emerald-300">API Key Healthy &amp; Trade-Safe</span>
                        </>
                    )}
                </div>

                <div className="flex items-center gap-2 font-mono text-[11px]">
                    {result.latency_ms != null && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900/5 dark:bg-white/10 text-slate-600 dark:text-slate-300">
                            <Gauge className="w-3 h-3 text-cyan-500" />
                            {result.latency_ms}ms
                        </span>
                    )}
                    {result.ok && result.usdt_balance != null && (
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            {result.futures_usdt_balance != null ? 'Spot ' : ''}$
                            {result.usdt_balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT
                        </span>
                    )}
                    {result.ok && result.futures_usdt_balance != null && (
                        <span className="font-bold text-cyan-600 dark:text-cyan-400">
                            Fut ${result.futures_usdt_balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                    )}
                </div>
            </div>

            {/* Error reason */}
            {isError && result.error && (
                <p className="text-[11px] text-rose-600 dark:text-rose-300 leading-snug">{result.error}</p>
            )}

            {/* Permission Badges */}
            {result.ok && (
                <div className="flex flex-wrap items-center gap-1.5">
                    <PermBadge label="Read" enabled={result.permissions?.read} />
                    <PermBadge label="Spot Trade" enabled={result.permissions?.spot_trade} />
                    <PermBadge label="Futures Trade" enabled={result.permissions?.futures_trade} />
                    <PermBadge
                        label={result.permissions?.withdraw_enabled ? 'Withdraw ENABLED' : 'Withdraw OFF'}
                        enabled={result.permissions?.withdraw_enabled}
                        invertDanger
                    />
                    {result.position_mode && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-indigo-500/25 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 text-[10px] font-mono font-bold">
                            {result.position_mode}
                        </span>
                    )}
                </div>
            )}

            {/* Security / Config Warnings */}
            {result.warnings && result.warnings.length > 0 && (
                <div className="space-y-1">
                    {result.warnings.map((w, idx) => (
                        <div
                            key={idx}
                            className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 leading-snug"
                        >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
                            <span>{w}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default ApiKeyHealthBadges;

import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, GlobeLock, Plus, Shield, Trash2, XCircle } from 'lucide-react';
import Button from '@/components/common/Button';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { updateUserSecurity } from '@/services/auth';
import TwoFactorPanel from './TwoFactorPanel';
import { SETTINGS_INPUT_CLASS, SettingsSectionCard, SettingsToggle } from './SettingsPrimitives';

const isValidIpOrCidr = (value: string): boolean => {
    const trimmed = value.trim();
    const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\/(\d{1,2}))?$/.exec(trimmed);
    if (ipv4Match) {
        const octets = [Number(ipv4Match[1]), Number(ipv4Match[2]), Number(ipv4Match[3]), Number(ipv4Match[4])];
        if (octets.some((n) => n < 0 || n > 255)) return false;
        if (ipv4Match[5] !== undefined) {
            const cidr = Number(ipv4Match[5]);
            if (cidr < 0 || cidr > 32) return false;
        }
        return true;
    }
    // Allow IPv6 / CIDR (e.g. 2001:db8::1 or ::1/128)
    const ipv6Match = /^([0-9a-fA-F:]+)(?:\/(\d{1,3}))?$/.exec(trimmed);
    if (ipv6Match && trimmed.includes(':')) {
        if (ipv6Match[2] !== undefined) {
            const cidr = Number(ipv6Match[2]);
            if (cidr < 0 || cidr > 128) return false;
        }
        return true;
    }
    return false;
};

const SecurityTab: React.FC = () => {
    const { showToast } = useToast();
    const { userProfile, updateUserProfile, is2faEnabled } = useSettings();

    const [clientIP, setClientIP] = useState<string>('');
    const [allowedIPs, setAllowedIPs] = useState<string[]>(userProfile.allowed_ips || []);
    const [isWhitelistEnabled, setIsWhitelistEnabled] = useState(userProfile.is_ip_whitelist_enabled || false);
    const [newIP, setNewIP] = useState('');
    const [isSavingSecurity, setIsSavingSecurity] = useState(false);

    useEffect(() => {
        setAllowedIPs(userProfile.allowed_ips || []);
        setIsWhitelistEnabled(userProfile.is_ip_whitelist_enabled || false);
    }, [userProfile.allowed_ips, userProfile.is_ip_whitelist_enabled]);

    useEffect(() => {
        fetch('https://api.ipify.org?format=json')
            .then((res) => res.json())
            .then((data) => setClientIP(data.ip || ''))
            .catch(() => {
                // Ignore IP lookup failures (offline/firewall)
            });
    }, []);

    const handleAddIP = () => {
        const cleaned = newIP.trim();
        if (!cleaned) return;
        if (!isValidIpOrCidr(cleaned)) {
            showToast('Enter a valid IPv4/IPv6 address or CIDR (e.g. 192.168.1.1 or 10.0.0.0/24).', 'warning');
            return;
        }
        if (allowedIPs.includes(cleaned)) {
            showToast('This IP address is already whitelisted.', 'info');
            return;
        }
        setAllowedIPs([...allowedIPs, cleaned]);
        setNewIP('');
    };

    const handleAddCurrentIP = () => {
        if (!clientIP) return;
        if (!allowedIPs.includes(clientIP)) {
            setAllowedIPs([...allowedIPs, clientIP]);
        }
    };

    const handleRemoveIP = (ip: string) => {
        setAllowedIPs(allowedIPs.filter((i) => i !== ip));
    };

    const handleSaveSecurity = async () => {
        if (isWhitelistEnabled && allowedIPs.length === 0) {
            showToast('Add at least one IP address before enabling IP Whitelist.', 'warning');
            return;
        }
        setIsSavingSecurity(true);
        try {
            await updateUserSecurity({
                allowed_ips: allowedIPs,
                is_ip_whitelist_enabled: isWhitelistEnabled,
            });
            updateUserProfile({ allowed_ips: allowedIPs, is_ip_whitelist_enabled: isWhitelistEnabled });
            showToast('Security settings saved!', 'success');
        } catch {
            showToast('Failed to save security settings.', 'error');
        } finally {
            setIsSavingSecurity(false);
        }
    };

    const checks = [
        { label: 'Verified Email', ok: Boolean(userProfile.is_email_verified) },
        { label: 'TOTP 2FA Enabled', ok: is2faEnabled },
        { label: 'IP Whitelist Active', ok: Boolean(isWhitelistEnabled && allowedIPs.length > 0) },
    ];
    const score = checks.filter((c) => c.ok).length;

    return (
        <div className="space-y-6">
            {/* Security Health Checklist */}
            <SettingsSectionCard
                title="Account Security & Access Control"
                subtitle="Harden your trading desk against unauthorized logins and API operations."
                icon={<Shield className="w-5 h-5" />}
                badge={
                    <span
                        className={`text-[10px] font-mono font-bold uppercase px-2.5 py-0.5 rounded-full border ${
                            score >= 2
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30'
                        }`}
                    >
                        Health {score}/3
                    </span>
                }
            >
                <div className="space-y-6">
                    {/* 3-Point Checklist Bar */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {checks.map((item) => (
                            <div
                                key={item.label}
                                className={`flex items-center justify-between p-3 rounded-xl border text-xs ${
                                    item.ok
                                        ? 'bg-emerald-500/[0.06] border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                <span className="font-semibold">{item.label}</span>
                                {item.ok ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                                ) : (
                                    <XCircle className="w-4 h-4 text-slate-400 shrink-0" />
                                )}
                            </div>
                        ))}
                    </div>

                    {/* Two Factor Auth */}
                    <TwoFactorPanel />

                    {/* IP Whitelist */}
                    <div className="p-5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-4">
                        <div className="flex items-start justify-between gap-4">
                            <div className="flex items-start gap-3">
                                <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/25 text-indigo-500">
                                    <GlobeLock className="w-5 h-5" />
                                </div>
                                <div>
                                    <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                                        IP Whitelist Firewall
                                    </h3>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                        Restrict workspace access strictly to trusted IPv4 addresses or CIDR blocks.
                                    </p>
                                    {clientIP && (
                                        <p className="text-[11px] font-mono text-cyan-600 dark:text-cyan-400 mt-1.5">
                                            Detected Current IP: <span className="font-bold">{clientIP}</span>
                                        </p>
                                    )}
                                </div>
                            </div>

                            <SettingsToggle
                                checked={isWhitelistEnabled}
                                onChange={setIsWhitelistEnabled}
                                ariaLabel="Toggle IP Whitelist"
                                accent="indigo"
                            />
                        </div>

                        {isWhitelistEnabled && (
                            <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-white/10 animate-fade-in">
                                {allowedIPs.length === 0 && (
                                    <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300">
                                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                                        <span>
                                            Warning: No IPs are whitelisted yet. Add your current IP before saving to avoid locking yourself out.
                                        </span>
                                    </div>
                                )}

                                <div className="flex flex-col sm:flex-row gap-2">
                                    <input
                                        type="text"
                                        value={newIP}
                                        onChange={(e) => setNewIP(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleAddIP();
                                            }
                                        }}
                                        placeholder="Enter IPv4 or CIDR (e.g. 192.168.1.1)"
                                        className={`${SETTINGS_INPUT_CLASS} font-mono`}
                                    />
                                    <div className="flex gap-2 shrink-0">
                                        <Button type="button" variant="secondary" onClick={handleAddIP} disabled={!newIP.trim()}>
                                            <span className="flex items-center gap-1 text-xs">
                                                <Plus className="w-3.5 h-3.5" /> Add IP
                                            </span>
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="secondary"
                                            onClick={handleAddCurrentIP}
                                            disabled={!clientIP || allowedIPs.includes(clientIP)}
                                        >
                                            <span className="text-xs whitespace-nowrap">
                                                {allowedIPs.includes(clientIP) ? 'Current Added' : 'Add Current IP'}
                                            </span>
                                        </Button>
                                    </div>
                                </div>

                                <div className="rounded-xl bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 overflow-hidden">
                                    {allowedIPs.length === 0 ? (
                                        <p className="p-4 text-xs text-slate-500 text-center">
                                            No whitelisted IPs added yet.
                                        </p>
                                    ) : (
                                        <ul className="divide-y divide-slate-200 dark:divide-white/10">
                                            {allowedIPs.map((ip) => (
                                                <li
                                                    key={ip}
                                                    className="flex justify-between items-center px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.02]"
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <span className="w-2 h-2 rounded-full bg-emerald-500" />
                                                        <span className="text-xs font-mono text-slate-800 dark:text-slate-200">
                                                            {ip}
                                                        </span>
                                                        {ip === clientIP && (
                                                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-300">
                                                                Current Session
                                                            </span>
                                                        )}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemoveIP(ip)}
                                                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                                                        title="Remove IP"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            </div>
                        )}

                        <div className="flex justify-end pt-2 border-t border-slate-200 dark:border-white/10">
                            <Button variant="primary" onClick={handleSaveSecurity} disabled={isSavingSecurity}>
                                {isSavingSecurity ? 'Saving...' : 'Save Security Policy'}
                            </Button>
                        </div>
                    </div>
                </div>
            </SettingsSectionCard>
        </div>
    );
};

export default SecurityTab;

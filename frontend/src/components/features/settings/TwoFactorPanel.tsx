import React, { useState } from 'react';
import Button from '@/components/common/Button';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { setup2fa, enable2fa, disable2fa } from '@/services/auth';
import { ShieldCheck, KeyRound, Copy, Check, ExternalLink } from 'lucide-react';
import { SETTINGS_INPUT_CLASS } from './SettingsPrimitives';

const TwoFactorPanel: React.FC = () => {
    const { showToast } = useToast();
    const { userProfile, is2faEnabled, set2faEnabled, loadUserData } = useSettings();
    const isPasswordlessGoogleUser = userProfile.auth_provider === 'google';

    const [setupData, setSetupData] = useState<{ secret: string; otpauth_uri: string } | null>(null);
    const [otpCode, setOtpCode] = useState('');
    const [disablePassword, setDisablePassword] = useState('');
    const [showDisableForm, setShowDisableForm] = useState(false);
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);

    const handleStartSetup = async () => {
        setBusy(true);
        try {
            const res = await setup2fa();
            setSetupData(res);
            setOtpCode('');
        } catch (err: any) {
            const msg = err?.response?.data?.message || err?.response?.data?.detail || 'Failed to initialize 2FA setup.';
            showToast(msg, 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleEnable = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!otpCode.trim()) return;
        setBusy(true);
        try {
            await enable2fa(otpCode.trim());
            set2faEnabled(true);
            setSetupData(null);
            setOtpCode('');
            await loadUserData();
            showToast('Two-Factor Authentication (2FA) is now active!', 'success');
        } catch (err: any) {
            const msg = err?.response?.data?.message || err?.response?.data?.detail || 'Invalid authenticator code.';
            showToast(msg, 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleDisable = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!otpCode.trim() || (!isPasswordlessGoogleUser && !disablePassword)) return;
        setBusy(true);
        try {
            await disable2fa(otpCode.trim(), isPasswordlessGoogleUser ? '' : disablePassword);
            set2faEnabled(false);
            setShowDisableForm(false);
            setOtpCode('');
            setDisablePassword('');
            await loadUserData();
            showToast('Two-Factor Authentication disabled.', 'info');
        } catch (err: any) {
            const msg = err?.response?.data?.message || err?.response?.data?.detail || 'Failed to disable 2FA.';
            showToast(msg, 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleCopySecret = async () => {
        if (!setupData?.secret) return;
        try {
            await navigator.clipboard.writeText(setupData.secret);
            setCopied(true);
            showToast('Setup secret copied!', 'success');
            setTimeout(() => setCopied(false), 2000);
        } catch {
            showToast('Copy failed. Please select and copy manually.', 'warning');
        }
    };

    return (
        <div className="p-5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-3">
                    <div
                        className={`p-2.5 rounded-xl border ${
                            is2faEnabled
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-500'
                                : 'bg-cyan-500/10 border-cyan-500/25 text-cyan-500'
                        }`}
                    >
                        <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                                Two-Factor Authentication (TOTP)
                            </h3>
                            <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                                    is2faEnabled
                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                }`}
                            >
                                {is2faEnabled ? 'Enabled' : 'Not Enabled'}
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Protect logins and exchange API operations with Google Authenticator, Authy, or 1Password.
                        </p>
                    </div>
                </div>

                {!is2faEnabled && !setupData && (
                    <Button variant="primary" onClick={handleStartSetup} disabled={busy}>
                        {busy ? 'Generating...' : 'Enable 2FA'}
                    </Button>
                )}

                {is2faEnabled && !showDisableForm && (
                    <Button
                        variant="secondary"
                        onClick={() => {
                            setShowDisableForm(true);
                            setOtpCode('');
                        }}
                    >
                        Disable 2FA
                    </Button>
                )}
            </div>

            {setupData && !is2faEnabled && (
                <form onSubmit={handleEnable} className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-4">
                    <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                                <KeyRound className="w-4 h-4 text-cyan-500" />
                                Step 1: Add this setup key to your Authenticator app
                            </p>
                            {setupData.otpauth_uri && (
                                <a
                                    href={setupData.otpauth_uri}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline"
                                >
                                    Open in Authenticator App
                                    <ExternalLink className="w-3 h-3" />
                                </a>
                            )}
                        </div>
                        <div className="flex items-center gap-2 bg-white dark:bg-black/50 border border-slate-200 dark:border-white/10 rounded-xl px-3.5 py-2.5">
                            <code className="text-sm font-mono tracking-wider text-cyan-600 dark:text-cyan-400 break-all flex-1 select-all">
                                {setupData.secret}
                            </code>
                            <button
                                type="button"
                                onClick={handleCopySecret}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/20 text-slate-600 dark:text-slate-300 text-[11px] font-semibold cursor-pointer"
                                title="Copy Secret"
                            >
                                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                {copied ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                        <div className="flex-1">
                            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                                Step 2: Enter the 6-digit verification code
                            </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                                placeholder="000000"
                                className={`${SETTINGS_INPUT_CLASS} font-mono tracking-[0.35em] text-center sm:text-left`}
                                required
                            />
                        </div>
                        <div className="flex gap-2">
                            <Button type="button" variant="secondary" onClick={() => setSetupData(null)}>
                                Cancel
                            </Button>
                            <Button type="submit" variant="primary" disabled={busy || otpCode.length !== 6}>
                                {busy ? 'Verifying...' : 'Verify & Activate'}
                            </Button>
                        </div>
                    </div>
                </form>
            )}

            {showDisableForm && is2faEnabled && (
                <form onSubmit={handleDisable} className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
                    <div className={`grid grid-cols-1 ${isPasswordlessGoogleUser ? '' : 'sm:grid-cols-2'} gap-3`}>
                        {!isPasswordlessGoogleUser && (
                            <div>
                                <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                                    Current Password
                                </label>
                                <input
                                    type="password"
                                    value={disablePassword}
                                    onChange={(e) => setDisablePassword(e.target.value)}
                                    className={SETTINGS_INPUT_CLASS}
                                    required
                                />
                            </div>
                        )}
                        <div>
                            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                                6-Digit Authenticator Code
                            </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                                placeholder="000000"
                                className={`${SETTINGS_INPUT_CLASS} font-mono tracking-[0.35em]`}
                                required
                            />
                        </div>
                    </div>
                    {isPasswordlessGoogleUser && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Your workspace uses Google Sign-In without a local password, so only your 6-digit authenticator code is required.
                        </p>
                    )}
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="secondary" onClick={() => setShowDisableForm(false)}>
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            variant="danger"
                            disabled={busy || otpCode.length !== 6 || (!isPasswordlessGoogleUser && !disablePassword)}
                        >
                            {busy ? 'Disabling...' : 'Confirm Disable'}
                        </Button>
                    </div>
                </form>
            )}
        </div>
    );
};

export default TwoFactorPanel;

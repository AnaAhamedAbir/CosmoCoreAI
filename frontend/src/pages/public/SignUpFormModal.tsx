import React, { useState, useEffect, useMemo } from 'react';
import { ArrowRight, CheckCircle2, Lock, Mail, Radar, ShieldCheck, Sparkles, User } from 'lucide-react';
import { registerUser, verifyEmailCode, resendVerificationCode, loginUser } from '@/services/auth';
import apiClient from '@/services/client';
import { storeAuthTokens } from '@/utils/authSession';
import { GoogleLogo, GithubLogo } from '@/constants';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { LegalDocType } from './LegalPage';
import {
    AuthAlert,
    AuthBrandBadge,
    AuthInputField,
    AuthModalShell,
    formatApiError,
} from './AuthModalShared';

interface SignUpFormModalProps {
    onClose: () => void;
    onRegister: () => void;
    onSwitchToLogin?: () => void;
    onOpenLegal?: (doc: LegalDocType) => void;
}

const getPasswordStrength = (pwd: string): { score: number; label: string; barClass: string; textClass: string } => {
    if (!pwd) return { score: 0, label: '', barClass: 'bg-white/10', textClass: 'text-slate-500' };
    let score = 0;
    if (pwd.length >= 6) score += 1;
    if (pwd.length >= 10) score += 1;
    if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1;
    if (/\d/.test(pwd) || /[^A-Za-z0-9]/.test(pwd)) score += 1;

    if (score <= 1) return { score: 1, label: 'Weak', barClass: 'bg-rose-500', textClass: 'text-rose-400' };
    if (score === 2) return { score: 2, label: 'Fair', barClass: 'bg-amber-400', textClass: 'text-amber-300' };
    if (score === 3) return { score: 3, label: 'Good', barClass: 'bg-cyan-400', textClass: 'text-cyan-300' };
    return { score: 4, label: 'Strong', barClass: 'bg-emerald-400', textClass: 'text-emerald-300' };
};

const SignUpFormModal: React.FC<SignUpFormModalProps> = ({
    onClose,
    onRegister,
    onSwitchToLogin,
    onOpenLegal,
}) => {
    const [fullName, setFullName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [acceptedTerms, setAcceptedTerms] = useState(true);
    const [pendingVerification, setPendingVerification] = useState(false);
    const [verificationCode, setVerificationCode] = useState('');
    const [resendCooldown, setResendCooldown] = useState(0);
    const [isResending, setIsResending] = useState(false);
    const [statusNotice, setStatusNotice] = useState<{ type: 'info' | 'success'; text: string } | null>(null);

    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const thermalGuard = isThermalGuardActive();

    const strength = useMemo(() => getPasswordStrength(password), [password]);

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    useEffect(() => {
        if (resendCooldown <= 0) return;
        const timer = window.setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
        return () => window.clearTimeout(timer);
    }, [resendCooldown]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!pendingVerification && !acceptedTerms) {
            setError('Please accept the Terms of Service, Privacy Policy, and Trading Risk Disclaimer.');
            return;
        }
        setIsLoading(true);
        setError(null);
        setStatusNotice(null);

        try {
            if (!pendingVerification) {
                const regResp = await registerUser({
                    full_name: fullName,
                    email,
                    password,
                });
                if (regResp?.email_verification_required) {
                    setPendingVerification(true);
                    setResendCooldown(30);
                } else {
                    const data = await loginUser({ email, password });
                    storeAuthTokens(data.access_token, data.refresh_token, false);
                    apiClient.defaults.headers.common['Authorization'] = `Bearer ${data.access_token}`;
                    onRegister();
                }
            } else {
                await verifyEmailCode(email, verificationCode);
                const data = await loginUser({ email, password });
                storeAuthTokens(data.access_token, data.refresh_token, false);
                apiClient.defaults.headers.common['Authorization'] = `Bearer ${data.access_token}`;
                onRegister();
            }
        } catch (err: any) {
            setError(formatApiError(err, 'Registration failed. Please try again.'));
        } finally {
            setIsLoading(false);
        }
    };

    const handleResendCode = async () => {
        if (isResending || resendCooldown > 0 || !email) return;
        setIsResending(true);
        setError(null);
        setStatusNotice(null);
        try {
            await resendVerificationCode(email);
            setResendCooldown(30);
            setStatusNotice({
                type: 'success',
                text: `Fresh 6-digit verification code sent to ${email}.`,
            });
        } catch (err: any) {
            setError(formatApiError(err, 'Could not resend verification code. Please try again.'));
        } finally {
            setIsResending(false);
        }
    };

    return (
        <AuthModalShell onClose={onClose} ariaLabel="Create CosmoQuantAI Workspace" maxWidthClass="max-w-4xl">
            <div className="flex flex-col md:flex-row">
                {/* Left SaaS Value Panel */}
                <div className="hidden md:flex md:w-[44%] relative overflow-hidden flex-col justify-between p-8 bg-[#040914] border-r border-white/[0.08]">
                    <div
                        className="absolute inset-0 opacity-20 pointer-events-none"
                        style={{
                            backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(56,189,248,0.22) 1px, transparent 0)',
                            backgroundSize: '24px 24px',
                        }}
                    />
                    {!thermalGuard && (
                        <>
                            <div className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 bg-cyan-500/15 rounded-full blur-[90px]" />
                            <div className="pointer-events-none absolute -bottom-24 -right-24 w-72 h-72 bg-violet-600/15 rounded-full blur-[90px]" />
                        </>
                    )}

                    <div className="relative z-10">
                        <AuthBrandBadge />
                    </div>

                    <div className="relative z-10 space-y-6 my-8">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-[11px] font-bold uppercase tracking-wider">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            Free Paper Workspace Included
                        </div>

                        <div>
                            <h3 className="text-2xl font-extrabold text-white tracking-tight leading-snug">
                                Trade systematically with{' '}
                                <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 via-sky-300 to-violet-400">
                                    institutional edge.
                                </span>
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-400 mt-2 leading-relaxed">
                                Start risk-free in simulated Paper mode and promote verified strategies to live exchanges whenever you are ready.
                            </p>
                        </div>

                        <div className="space-y-3.5 pt-2">
                            {[
                                {
                                    icon: <Radar className="w-4 h-4 text-cyan-400" />,
                                    title: 'WallHunter & OrderFlow Heatmaps',
                                    desc: 'Real-time L2 liquidity walls, spoofing filters & sweep alerts.',
                                },
                                {
                                    icon: <Sparkles className="w-4 h-4 text-violet-400" />,
                                    title: 'AI Strategy Foundry & Backtester',
                                    desc: 'Convert plain-English rules into backtested Python bots.',
                                },
                                {
                                    icon: <ShieldCheck className="w-4 h-4 text-emerald-400" />,
                                    title: 'Trade-Only AES-256 Vault',
                                    desc: 'Zero withdrawal permissions — full non-custodial key isolation.',
                                },
                            ].map((item) => (
                                <div key={item.title} className="flex items-start gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                                        {item.icon}
                                    </div>
                                    <div>
                                        <p className="text-xs font-bold text-white">{item.title}</p>
                                        <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">{item.desc}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="relative z-10 pt-4 border-t border-white/[0.08] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                        <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> No credit card</span>
                        <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> 6+ Exchanges</span>
                        <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Cancel anytime</span>
                    </div>
                </div>

                {/* Right Form Panel */}
                <div className="w-full md:w-[56%] p-6 sm:p-8 flex flex-col justify-center space-y-5">
                    <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2 md:hidden">
                            <AuthBrandBadge />
                        </div>

                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <h2 className="text-2xl font-extrabold text-white tracking-tight">
                                    {pendingVerification ? 'Verify your email' : 'Create your workspace'}
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-400 mt-1">
                                    {pendingVerification
                                        ? `Enter the 6-digit code sent to ${email}`
                                        : 'Launch your free Paper Trading & Quant Terminal in seconds.'}
                                </p>
                            </div>
                        </div>

                        {/* Subtle 2-step indicator */}
                        <div className="flex items-center gap-2 pt-0.5">
                            <span className={`h-1 flex-1 rounded-full transition-colors ${!pendingVerification ? 'bg-cyan-400' : 'bg-emerald-400'}`} />
                            <span className={`h-1 flex-1 rounded-full transition-colors ${pendingVerification ? 'bg-cyan-400' : 'bg-white/10'}`} />
                        </div>
                    </div>

                    {error && <AuthAlert type="error" message={error} />}
                    {!error && statusNotice && <AuthAlert type={statusNotice.type} message={statusNotice.text} />}

                    <form onSubmit={handleSubmit} className="space-y-4">
                        {!pendingVerification ? (
                            <>
                                <AuthInputField
                                    id="signup-fullname"
                                    label="Full name"
                                    type="text"
                                    value={fullName}
                                    onChange={(e) => setFullName(e.target.value)}
                                    placeholder="Alex Mercer"
                                    autoComplete="name"
                                    icon={<User className="w-4 h-4" />}
                                />

                                <AuthInputField
                                    id="signup-email"
                                    label="Work or personal email"
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="alex@desk.io"
                                    autoComplete="email"
                                    icon={<Mail className="w-4 h-4" />}
                                />

                                <div className="space-y-2">
                                    <AuthInputField
                                        id="signup-password"
                                        label="Password"
                                        type={showPassword ? 'text' : 'password'}
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder="Minimum 6 characters"
                                        autoComplete="new-password"
                                        icon={<Lock className="w-4 h-4" />}
                                        showPasswordToggle
                                        isPasswordVisible={showPassword}
                                        onTogglePassword={() => setShowPassword((prev) => !prev)}
                                    />

                                    {password.length > 0 && (
                                        <div className="space-y-1 px-0.5">
                                            <div className="grid grid-cols-4 gap-1.5">
                                                {[1, 2, 3, 4].map((seg) => (
                                                    <div
                                                        key={seg}
                                                        className={`h-1 rounded-full transition-colors ${
                                                            seg <= strength.score ? strength.barClass : 'bg-white/10'
                                                        }`}
                                                    />
                                                ))}
                                            </div>
                                            <div className="flex items-center justify-between text-[11px]">
                                                <span className="text-slate-500">Use 8+ chars, uppercase &amp; numbers for best security</span>
                                                <span className={`font-semibold ${strength.textClass}`}>{strength.label}</span>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <label className="flex items-start gap-2.5 text-xs text-slate-400 cursor-pointer pt-0.5 select-none">
                                    <input
                                        type="checkbox"
                                        checked={acceptedTerms}
                                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                                        className="mt-0.5 w-4 h-4 rounded border-white/20 bg-[#0B1324] text-cyan-500 focus:ring-cyan-500/40"
                                    />
                                    <span className="leading-relaxed">
                                        I accept the{' '}
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                onOpenLegal?.('terms');
                                            }}
                                            className="text-cyan-400 hover:text-cyan-300 underline underline-offset-2"
                                        >
                                            Terms of Service
                                        </button>
                                        ,{' '}
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                onOpenLegal?.('privacy');
                                            }}
                                            className="text-cyan-400 hover:text-cyan-300 underline underline-offset-2"
                                        >
                                            Privacy Policy
                                        </button>
                                        , and{' '}
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                onOpenLegal?.('risk');
                                            }}
                                            className="text-cyan-400 hover:text-cyan-300 underline underline-offset-2"
                                        >
                                            Risk Disclaimer
                                        </button>
                                        .
                                    </span>
                                </label>
                            </>
                        ) : (
                            <div className="p-4 rounded-2xl bg-[#0B1426] border border-cyan-500/30 space-y-3.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-cyan-300">6-Digit Verification OTP</span>
                                    <button
                                        type="button"
                                        disabled={isResending || resendCooldown > 0}
                                        onClick={handleResendCode}
                                        className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 disabled:opacity-50"
                                    >
                                        {isResending
                                            ? 'Sending...'
                                            : resendCooldown > 0
                                                ? `Resend in ${resendCooldown}s`
                                                : 'Resend code'}
                                    </button>
                                </div>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    maxLength={6}
                                    value={verificationCode}
                                    onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ''))}
                                    required
                                    autoFocus
                                    placeholder="000000"
                                    className="w-full rounded-xl bg-[#060B16] border border-white/15 py-3 px-4 text-center font-mono tracking-[0.45em] text-base text-white placeholder-slate-600 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 outline-none"
                                />
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full py-3 px-5 rounded-xl font-bold text-sm bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-[0_10px_28px_rgba(6,182,212,0.28)] hover:shadow-[0_12px_34px_rgba(6,182,212,0.42)] transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-65 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                        >
                            {isLoading ? (
                                <>
                                    <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                    <span>{pendingVerification ? 'Verifying...' : 'Creating workspace...'}</span>
                                </>
                            ) : (
                                <>
                                    <span>{pendingVerification ? 'Verify Email & Launch Terminal' : 'Create Free Workspace'}</span>
                                    <ArrowRight className="w-4 h-4" />
                                </>
                            )}
                        </button>
                    </form>

                    {!pendingVerification && (
                        <div className="space-y-3">
                            <div className="relative">
                                <div className="absolute inset-0 flex items-center">
                                    <div className="w-full border-t border-white/10" />
                                </div>
                                <div className="relative flex justify-center">
                                    <span className="bg-[#070E1D] px-3 text-[11px] font-medium text-slate-500">
                                        Or sign up with
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5">
                                <button
                                    type="button"
                                    onClick={() =>
                                        setStatusNotice({
                                            type: 'info',
                                            text: 'Google SSO is rolling out shortly. Register with your email above for instant access.',
                                        })
                                    }
                                    className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] hover:border-white/20 text-xs font-semibold text-slate-300 transition-all"
                                >
                                    <GoogleLogo className="w-4 h-4 shrink-0" />
                                    <span>Google</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setStatusNotice({
                                            type: 'info',
                                            text: 'GitHub SSO is rolling out shortly. Register with your email above for instant access.',
                                        })
                                    }
                                    className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-white/10 bg-white/[0.03] hover:bg-white/[0.07] hover:border-white/20 text-xs font-semibold text-slate-300 transition-all"
                                >
                                    <GithubLogo className="w-4 h-4 shrink-0 text-slate-300" />
                                    <span>GitHub</span>
                                </button>
                            </div>
                        </div>
                    )}

                    <div className="pt-3.5 border-t border-white/[0.07] flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-400">Already have a workspace?</span>
                        <button
                            type="button"
                            onClick={onSwitchToLogin || onClose}
                            className="font-semibold text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 transition-colors"
                        >
                            Sign in
                            <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>
            </div>
        </AuthModalShell>
    );
};

export default SignUpFormModal;

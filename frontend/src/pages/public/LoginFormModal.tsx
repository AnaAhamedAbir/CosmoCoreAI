import React, { useState, useEffect } from 'react';
import { ArrowRight, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import {
    loginUser,
    verifyEmailCode,
    resendVerificationCode,
    googleSsoLogin,
    verifyGoogle2fa,
} from '@/services/auth';
import apiClient from '@/services/client';
import { storeAuthTokens } from '@/utils/authSession';
import {
    getGoogleSsoConfig,
    preloadGoogleIdentityScript,
    requestGooglePopupCode,
    GoogleSsoError,
} from '@/utils/googleAuth';
import { GoogleLogo, GithubLogo } from '@/constants';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import {
    AuthAlert,
    AuthBrandBadge,
    AuthInputField,
    AuthModalShell,
    formatApiError,
} from './AuthModalShared';

interface LoginFormModalProps {
    onClose: () => void;
    onLoginSuccess: () => void;
    onSwitchToSignup: () => void;
    onSwitchToForgotPassword: () => void;
}

const LoginFormModal: React.FC<LoginFormModalProps> = ({
    onClose,
    onLoginSuccess,
    onSwitchToSignup,
    onSwitchToForgotPassword,
}) => {
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [rememberMe, setRememberMe] = useState(false);
    const [requires2fa, setRequires2fa] = useState(false);
    const [otpCode, setOtpCode] = useState('');
    const [requiresEmailVerify, setRequiresEmailVerify] = useState(false);
    const [verifyCode, setVerifyCode] = useState('');
    const [isResending, setIsResending] = useState(false);
    const [resendCooldown, setResendCooldown] = useState(0);
    const [statusNotice, setStatusNotice] = useState<{ type: 'info' | 'success'; text: string } | null>(null);

    const [isLoading, setIsLoading] = useState(false);
    const [isGoogleLoading, setIsGoogleLoading] = useState(false);
    const [googleClientId, setGoogleClientId] = useState('');
    const [googleChallengeToken, setGoogleChallengeToken] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const thermalGuard = isThermalGuardActive();

    useEffect(() => {
        let active = true;
        getGoogleSsoConfig()
            .then((cfg) => {
                if (!active) return;
                if (cfg.google_client_id) {
                    setGoogleClientId(cfg.google_client_id);
                    preloadGoogleIdentityScript().catch(() => {});
                }
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, []);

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
        setIsLoading(true);
        setError(null);
        setStatusNotice(null);

        try {
            if (googleChallengeToken) {
                const data = await verifyGoogle2fa(googleChallengeToken, otpCode);
                storeAuthTokens(data.access_token, data.refresh_token, rememberMe);
                apiClient.defaults.headers.common['Authorization'] = `Bearer ${data.access_token}`;
                onLoginSuccess();
                return;
            }

            if (requiresEmailVerify) {
                await verifyEmailCode(email, verifyCode);
                setRequiresEmailVerify(false);
                setVerifyCode('');
            }

            const data = await loginUser({
                email,
                password,
                otpCode: requires2fa ? otpCode : undefined,
            });

            storeAuthTokens(data.access_token, data.refresh_token, rememberMe);
            apiClient.defaults.headers.common['Authorization'] = `Bearer ${data.access_token}`;
            onLoginSuccess();
        } catch (err: any) {
            const errMsg = formatApiError(err, 'Invalid email or password.');
            if (errMsg === '2FA_REQUIRED') {
                setRequires2fa(true);
                setStatusNotice({
                    type: 'info',
                    text: 'Two-factor authentication is enabled. Enter your 6-digit authenticator code below.',
                });
            } else if (errMsg === 'INVALID_2FA_CODE') {
                setRequires2fa(true);
                setError('Invalid 2FA code. Please check your authenticator app and try again.');
            } else if (errMsg.startsWith('EMAIL_NOT_VERIFIED')) {
                setRequiresEmailVerify(true);
                setStatusNotice({
                    type: 'info',
                    text: 'Verify your email to continue. Enter the 6-digit code sent to your inbox.',
                });
            } else {
                setError(errMsg);
            }
        } finally {
            setIsLoading(false);
        }
    };

    const handleGoogleContinue = async () => {
        if (isGoogleLoading || isLoading) return;
        setIsGoogleLoading(true);
        setError(null);
        setStatusNotice(null);

        try {
            const code = await requestGooglePopupCode(googleClientId);
            const res = await googleSsoLogin({ code });

            if (res.requires_2fa && res.challenge_token) {
                setGoogleChallengeToken(res.challenge_token);
                setRequires2fa(true);
                setOtpCode('');
                setStatusNotice({
                    type: 'info',
                    text: 'Google verified! Enter your 6-digit 2FA authenticator code to finish signing in.',
                });
                return;
            }

            if (res.access_token && res.refresh_token) {
                storeAuthTokens(res.access_token, res.refresh_token, rememberMe);
                apiClient.defaults.headers.common['Authorization'] = `Bearer ${res.access_token}`;
                onLoginSuccess();
                return;
            }

            setError('Google sign-in did not return session tokens. Please try again.');
        } catch (err: any) {
            if (err instanceof GoogleSsoError && (err.code === 'POPUP_CLOSED' || err.code === 'NOT_CONFIGURED')) {
                setStatusNotice({ type: 'info', text: err.message });
            } else if (err instanceof GoogleSsoError) {
                setError(err.message);
            } else {
                setError(formatApiError(err, 'Google sign-in failed. Please try again.'));
            }
        } finally {
            setIsGoogleLoading(false);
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
                text: `Verification code resent to ${email}.`,
            });
        } catch (err: any) {
            setError(formatApiError(err, 'Could not resend verification code. Please try again.'));
        } finally {
            setIsResending(false);
        }
    };

    return (
        <AuthModalShell onClose={onClose} ariaLabel="Sign in to CosmoQuantAI" maxWidthClass="max-w-[440px]">
            {/* Subtle ambient glow */}
            {!thermalGuard && (
                <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-72 h-40 bg-cyan-500/15 blur-[80px] rounded-full" />
            )}

            <div className="relative z-10 p-6 sm:p-8 space-y-6">
                {/* Header */}
                <div className="space-y-4">
                    <AuthBrandBadge />
                    <div>
                        <h2 className="text-2xl font-extrabold text-white tracking-tight">
                            Welcome back
                        </h2>
                        <p className="text-sm text-slate-400 mt-1">
                            Sign in to your CosmoQuantAI trading workspace.
                        </p>
                    </div>
                </div>

                {/* Feedback Banners */}
                {error && <AuthAlert type="error" message={error} />}
                {!error && statusNotice && <AuthAlert type={statusNotice.type} message={statusNotice.text} />}

                {/* Form */}
                <form onSubmit={handleSubmit} className="space-y-4">
                    {!googleChallengeToken && (
                        <>
                            <AuthInputField
                                id="login-email"
                                label="Email address"
                                type="email"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                placeholder="you@company.com"
                                autoComplete="email"
                                icon={<Mail className="w-4 h-4" />}
                            />

                            <AuthInputField
                                id="login-password"
                                label="Password"
                                type={showPassword ? 'text' : 'password'}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Enter your password"
                                autoComplete="current-password"
                                icon={<Lock className="w-4 h-4" />}
                                showPasswordToggle
                                isPasswordVisible={showPassword}
                                onTogglePassword={() => setShowPassword((prev) => !prev)}
                                labelAction={
                                    <button
                                        type="button"
                                        onClick={onSwitchToForgotPassword}
                                        className="text-xs font-medium text-cyan-400 hover:text-cyan-300 transition-colors"
                                    >
                                        Forgot password?
                                    </button>
                                }
                            />
                        </>
                    )}

                    {requires2fa && (
                        <div className="p-3.5 rounded-2xl bg-[#0B1426] border border-cyan-500/30 space-y-2.5 animate-fade-in-down">
                            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-cyan-300">
                                <span className="inline-flex items-center gap-2">
                                    <ShieldCheck className="w-4 h-4 text-cyan-400" />
                                    <span>Authenticator Verification (2FA)</span>
                                </span>
                                {googleChallengeToken && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setGoogleChallengeToken(null);
                                            setRequires2fa(false);
                                            setOtpCode('');
                                            setError(null);
                                            setStatusNotice(null);
                                        }}
                                        className="text-[11px] font-medium text-slate-400 hover:text-white transition-colors"
                                    >
                                        Back
                                    </button>
                                )}
                            </div>
                            <input
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={6}
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                                required
                                autoFocus
                                placeholder="000000"
                                className="w-full rounded-xl bg-[#060B16] border border-white/15 py-2.5 px-4 text-center font-mono tracking-[0.45em] text-base text-white placeholder-slate-600 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 outline-none"
                            />
                        </div>
                    )}

                    {requiresEmailVerify && (
                        <div className="p-3.5 rounded-2xl bg-[#0B1426] border border-cyan-500/30 space-y-2.5 animate-fade-in-down">
                            <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                                    <KeyRound className="w-3.5 h-3.5 text-cyan-400" />
                                    Email Verification Code
                                </span>
                                <button
                                    type="button"
                                    disabled={isResending || resendCooldown > 0}
                                    onClick={handleResendCode}
                                    className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300 disabled:opacity-50"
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
                                value={verifyCode}
                                onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
                                required
                                autoFocus
                                placeholder="000000"
                                className="w-full rounded-xl bg-[#060B16] border border-white/15 py-2.5 px-4 text-center font-mono tracking-[0.45em] text-base text-white placeholder-slate-600 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-500/20 outline-none"
                            />
                        </div>
                    )}

                    <label className="flex items-center gap-2.5 cursor-pointer select-none pt-0.5">
                        <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            className="w-4 h-4 rounded border-white/20 bg-[#0B1324] text-cyan-500 focus:ring-cyan-500/40 focus:ring-offset-0"
                        />
                        <span className="text-xs text-slate-400">Keep me signed in on this device</span>
                    </label>

                    <button
                        type="submit"
                        disabled={isLoading}
                        className="w-full py-3 px-5 rounded-xl font-bold text-sm bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-[0_10px_28px_rgba(6,182,212,0.28)] hover:shadow-[0_12px_34px_rgba(6,182,212,0.42)] transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-65 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                        {isLoading ? (
                            <>
                                <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                <span>{googleChallengeToken ? 'Verifying 2FA...' : 'Signing in...'}</span>
                            </>
                        ) : (
                            <>
                                <span>{requires2fa || requiresEmailVerify ? 'Verify & Sign In' : 'Sign In to Workspace'}</span>
                                <ArrowRight className="w-4 h-4" />
                            </>
                        )}
                    </button>
                </form>

                {/* SSO Divider */}
                {!googleChallengeToken && (
                <div className="space-y-3">
                    <div className="relative">
                        <div className="absolute inset-0 flex items-center">
                            <div className="w-full border-t border-white/10" />
                        </div>
                        <div className="relative flex justify-center">
                            <span className="bg-[#070E1D] px-3 text-[11px] font-medium text-slate-500">
                                Or continue with
                            </span>
                        </div>
                    </div>

                    <div className="space-y-2.5">
                        <button
                            type="button"
                            disabled={isGoogleLoading || isLoading}
                            onClick={handleGoogleContinue}
                            className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] hover:border-cyan-400/40 text-xs sm:text-sm font-semibold text-white transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                            {isGoogleLoading ? (
                                <>
                                    <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-cyan-400 animate-spin" />
                                    <span>Connecting to Google...</span>
                                </>
                            ) : (
                                <>
                                    <GoogleLogo className="w-4 h-4 shrink-0" />
                                    <span>Continue with Google</span>
                                </>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                setStatusNotice({
                                    type: 'info',
                                    text: 'GitHub SSO is rolling out shortly. Use Continue with Google or your email above.',
                                })
                            }
                            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.06] hover:border-white/20 text-xs font-medium text-slate-400 hover:text-slate-200 transition-all"
                        >
                            <GithubLogo className="w-3.5 h-3.5 shrink-0" />
                            <span>GitHub (Coming Soon)</span>
                        </button>
                    </div>
                </div>
                )}

                {/* Footer */}
                <div className="pt-4 border-t border-white/[0.07] flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400">New to CosmoQuantAI?</span>
                    <button
                        type="button"
                        onClick={onSwitchToSignup}
                        className="font-semibold text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 transition-colors"
                    >
                        Create free workspace
                        <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>
        </AuthModalShell>
    );
};

export default LoginFormModal;

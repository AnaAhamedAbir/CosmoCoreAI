import React, { useState, useEffect } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Mail } from 'lucide-react';
import { sendForgotPasswordRequest } from '@/services/auth';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { AuthAlert, AuthInputField, AuthModalShell, formatApiError } from './AuthModalShared';

interface ForgotPasswordModalProps {
    onClose: () => void;
    onBackToLogin: () => void;
}

const ForgotPasswordModal: React.FC<ForgotPasswordModalProps> = ({ onClose, onBackToLogin }) => {
    const [email, setEmail] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
    const [message, setMessage] = useState('');
    const thermalGuard = isThermalGuardActive();

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        setStatus('idle');
        setMessage('');

        try {
            await sendForgotPasswordRequest(email);
            setStatus('success');
            setMessage(`We have sent password reset instructions to ${email}.`);
        } catch (err: any) {
            setStatus('error');
            setMessage(formatApiError(err, 'Something went wrong. Please try again later.'));
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <AuthModalShell onClose={onClose} ariaLabel="Reset your password" maxWidthClass="max-w-[420px]">
            {!thermalGuard && (
                <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-64 h-36 bg-cyan-500/15 blur-[80px] rounded-full" />
            )}

            <div className="relative z-10 p-6 sm:p-8 space-y-6">
                <div className="space-y-3">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-violet-600/20 border border-cyan-500/30 flex items-center justify-center">
                        <KeyRound className="w-5 h-5 text-cyan-400" />
                    </div>
                    <div>
                        <h2 className="text-2xl font-extrabold text-white tracking-tight">Reset password</h2>
                        <p className="text-sm text-slate-400 mt-1">
                            Enter your workspace email and we&apos;ll send a secure recovery link.
                        </p>
                    </div>
                </div>

                {status === 'success' ? (
                    <div className="space-y-5">
                        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-sm text-emerald-200 flex items-start gap-3">
                            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                            <div>
                                <p className="font-semibold text-white">Check your inbox</p>
                                <p className="text-xs text-emerald-200/90 mt-1 leading-relaxed">{message}</p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={onBackToLogin}
                            className="w-full py-3 px-5 rounded-xl font-bold text-sm bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-[0_10px_28px_rgba(6,182,212,0.25)] hover:brightness-110 transition-all flex items-center justify-center gap-2"
                        >
                            <span>Return to Sign In</span>
                            <ArrowRight className="w-4 h-4" />
                        </button>
                    </div>
                ) : (
                    <form onSubmit={handleSubmit} className="space-y-4">
                        {status === 'error' && message && <AuthAlert type="error" message={message} />}

                        <AuthInputField
                            id="forgot-email"
                            label="Email address"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@company.com"
                            autoComplete="email"
                            icon={<Mail className="w-4 h-4" />}
                        />

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full py-3 px-5 rounded-xl font-bold text-sm bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-[0_10px_28px_rgba(6,182,212,0.28)] hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-65 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                        >
                            {isLoading ? (
                                <>
                                    <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                    <span>Sending reset link...</span>
                                </>
                            ) : (
                                <>
                                    <span>Send Reset Link</span>
                                    <ArrowRight className="w-4 h-4" />
                                </>
                            )}
                        </button>
                    </form>
                )}

                <div className="pt-4 border-t border-white/[0.07]">
                    <button
                        type="button"
                        onClick={onBackToLogin}
                        className="w-full inline-flex items-center justify-center gap-2 text-xs font-semibold text-slate-400 hover:text-cyan-300 transition-colors"
                    >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Back to Sign In
                    </button>
                </div>
            </div>
        </AuthModalShell>
    );
};

export default ForgotPasswordModal;

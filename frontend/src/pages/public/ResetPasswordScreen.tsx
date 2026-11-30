import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowRight, Lock } from 'lucide-react';
import { resetUserPassword } from '@/services/auth';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import {
    AuthAlert,
    AuthBrandBadge,
    AuthInputField,
    formatApiError,
} from './AuthModalShared';

interface ResetPasswordScreenProps {
    token: string;
    onResetSuccess: () => void;
}

const ResetPasswordScreen: React.FC<ResetPasswordScreenProps> = ({ token, onResetSuccess }) => {
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showNewPassword, setShowNewPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const thermalGuard = isThermalGuardActive();

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (newPassword !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }
        if (newPassword.length < 6) {
            setError('Password must be at least 6 characters.');
            return;
        }

        setIsLoading(true);
        setError(null);

        try {
            await resetUserPassword(token, newPassword);
            toast.success('Password updated! Sign in with your new password.');
            onResetSuccess();
        } catch (err: any) {
            setError(formatApiError(err, 'This reset link is invalid or has expired.'));
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="relative min-h-screen flex flex-col items-center justify-center bg-[#020611] p-4 overflow-hidden">
            {!thermalGuard && (
                <>
                    <div className="pointer-events-none fixed top-1/4 left-1/3 w-96 h-96 bg-cyan-500/10 rounded-full blur-[130px]" />
                    <div className="pointer-events-none fixed bottom-1/4 right-1/3 w-96 h-96 bg-violet-600/10 rounded-full blur-[130px]" />
                </>
            )}

            <div className={`relative z-10 w-full max-w-[440px] rounded-3xl bg-[#070E1D]/95 ${thermalGuard ? '' : 'backdrop-blur-2xl'} border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden animate-fade-in-up`}>
                <div className="h-[2px] bg-gradient-to-r from-cyan-400 via-indigo-400 to-violet-500" />

                <div className="p-6 sm:p-8 space-y-6">
                    <div className="space-y-4">
                        <AuthBrandBadge />
                        <div>
                            <h2 className="text-2xl font-extrabold text-white tracking-tight">Set a new password</h2>
                            <p className="text-sm text-slate-400 mt-1">
                                Choose a strong password to secure your CosmoQuantAI workspace.
                            </p>
                        </div>
                    </div>

                    {error && <AuthAlert type="error" message={error} />}

                    <form onSubmit={handleSubmit} className="space-y-4">
                        <AuthInputField
                            id="reset-new-password"
                            label="New password"
                            type={showNewPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Minimum 6 characters"
                            autoComplete="new-password"
                            icon={<Lock className="w-4 h-4" />}
                            showPasswordToggle
                            isPasswordVisible={showNewPassword}
                            onTogglePassword={() => setShowNewPassword((prev) => !prev)}
                        />

                        <AuthInputField
                            id="reset-confirm-password"
                            label="Confirm new password"
                            type={showConfirmPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Re-enter your new password"
                            autoComplete="new-password"
                            icon={<Lock className="w-4 h-4" />}
                            showPasswordToggle
                            isPasswordVisible={showConfirmPassword}
                            onTogglePassword={() => setShowConfirmPassword((prev) => !prev)}
                        />

                        <button
                            type="submit"
                            disabled={isLoading}
                            className="w-full py-3 px-5 rounded-xl font-bold text-sm bg-gradient-to-r from-cyan-500 to-violet-600 text-white shadow-[0_10px_28px_rgba(6,182,212,0.28)] hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-65 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                        >
                            {isLoading ? (
                                <>
                                    <span className="w-4 h-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                    <span>Updating password...</span>
                                </>
                            ) : (
                                <>
                                    <span>Update Password</span>
                                    <ArrowRight className="w-4 h-4" />
                                </>
                            )}
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
};

export default ResetPasswordScreen;

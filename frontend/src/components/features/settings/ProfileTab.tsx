import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Clock, Globe, Mail, RotateCcw, Save, User, AlertCircle } from 'lucide-react';
import Button from '@/components/common/Button';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { updateMyProfile, uploadUserAvatar } from '@/services/auth';
import { SETTINGS_INPUT_CLASS, SettingsSectionCard } from './SettingsPrimitives';

const TIMEZONE_OPTIONS = [
    { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
    { value: 'Asia/Dhaka', label: 'Asia/Dhaka (BDT, UTC+6)' },
    { value: 'America/New_York', label: 'America/New_York (EST/EDT)' },
    { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
    { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST, UTC+9)' },
    { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT, UTC+8)' },
    { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT)' },
];

const CURRENCY_OPTIONS = [
    { value: 'USD', label: 'USD ($) — US Dollar' },
    { value: 'USDT', label: 'USDT (₮) — Tether' },
    { value: 'BDT', label: 'BDT (৳) — Bangladeshi Taka' },
    { value: 'EUR', label: 'EUR (€) — Euro' },
    { value: 'GBP', label: 'GBP (£) — British Pound' },
];

const ProfileTab: React.FC = () => {
    const { showToast } = useToast();
    const { userProfile, updateUserProfile } = useSettings();
    const { isPhoneMobileUI } = useDeviceProfile();

    const [fullName, setFullName] = useState(userProfile.fullName);
    const [timezone, setTimezone] = useState(userProfile.timezone);
    const [currency, setCurrency] = useState(userProfile.currency);
    const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
    const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);

    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        setFullName(userProfile.fullName);
        setTimezone(userProfile.timezone);
        setCurrency(userProfile.currency);
    }, [userProfile.fullName, userProfile.timezone, userProfile.currency]);

    const trimmedName = fullName.trim();
    const nameChanged = trimmedName !== userProfile.fullName;
    const prefsChanged = timezone !== userProfile.timezone || currency !== userProfile.currency;
    const isDirty = nameChanged || prefsChanged;

    const initials =
        (userProfile.fullName || 'T')
            .split(' ')
            .filter(Boolean)
            .slice(0, 2)
            .map((n) => n[0]?.toUpperCase() || '')
            .join('') || 'T';

    const handleAvatarChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        if (file.size > 1024 * 1024) {
            showToast('File size must be less than 1MB', 'error');
            return;
        }

        setIsUploadingAvatar(true);
        try {
            const updatedUser = await uploadUserAvatar(file);
            updateUserProfile({ avatar_url: updatedUser.avatar_url });
            showToast('Avatar updated successfully!', 'success');
        } catch (error) {
            showToast('Failed to upload avatar.', 'error');
            console.error(error);
        } finally {
            setIsUploadingAvatar(false);
            if (fileInputRef.current) {
                fileInputRef.current.value = '';
            }
        }
    };

    const handleDiscard = () => {
        setFullName(userProfile.fullName);
        setTimezone(userProfile.timezone);
        setCurrency(userProfile.currency);
    };

    const handleSaveChanges = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!trimmedName) {
            showToast('Full name cannot be empty.', 'warning');
            return;
        }
        if (!isDirty) return;

        setSaveStatus('saving');
        try {
            const payload: { full_name?: string; timezone?: string; currency?: string } = {};
            if (nameChanged) payload.full_name = trimmedName;
            if (timezone !== userProfile.timezone) payload.timezone = timezone;
            if (currency !== userProfile.currency) payload.currency = currency;

            const updated = await updateMyProfile(payload);
            updateUserProfile({
                fullName: updated?.full_name || trimmedName,
                timezone: updated?.timezone || timezone,
                currency: updated?.currency || currency,
            });
            setSaveStatus('saved');
            showToast('Profile & desk preferences saved!', 'success');
            setTimeout(() => setSaveStatus('idle'), 2000);
        } catch (err: any) {
            setSaveStatus('idle');
            showToast(
                err?.response?.data?.detail || err?.response?.data?.message || 'Failed to save profile settings',
                'error'
            );
        }
    };

    return (
        <div className="space-y-6">
            <SettingsSectionCard
                title="Trader Identity & Desk Preferences"
                subtitle="Configure your public profile, avatar, regional timezone, and base reporting currency."
                icon={<User className="w-5 h-5" />}
            >
                <form onSubmit={handleSaveChanges} className="space-y-6">
                    {/* Avatar Banner */}
                    <div
                        className={`flex ${
                            isPhoneMobileUI ? 'flex-row items-center gap-3.5 p-3' : 'flex-col sm:flex-row sm:items-center gap-5 p-4'
                        } rounded-xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/10`}
                    >
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploadingAvatar}
                            className={`group relative ${
                                isPhoneMobileUI ? 'w-16 h-16 text-xl' : 'w-20 h-20 text-2xl'
                            } rounded-2xl bg-gradient-to-br from-cyan-500 to-indigo-600 text-white flex items-center justify-center font-black shrink-0 overflow-hidden shadow-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-cyan-500`}
                            title="Upload new avatar"
                        >
                            {userProfile.avatar_url ? (
                                <img src={userProfile.avatar_url} alt="Profile" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                            ) : (
                                initials
                            )}
                            <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <Camera className="w-5 h-5 text-white" />
                            </span>
                        </button>

                        <div className="flex-1 space-y-1.5">
                            <div className="text-sm font-bold text-slate-900 dark:text-white">Profile Avatar</div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                                Displayed across your Quant Desk header and workspace menus. JPG, GIF, or PNG up to 1MB.
                            </p>
                            <div className="flex items-center gap-2 pt-1">
                                <input
                                    type="file"
                                    ref={fileInputRef}
                                    className="hidden"
                                    accept="image/*"
                                    onChange={handleAvatarChange}
                                />
                                <Button
                                    type="button"
                                    variant="secondary"
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={isUploadingAvatar}
                                >
                                    {isUploadingAvatar ? 'Uploading...' : 'Change Avatar'}
                                </Button>
                            </div>
                        </div>
                    </div>

                    {/* Identity Inputs */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        <div>
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                Full Name
                            </label>
                            <input
                                type="text"
                                value={fullName}
                                onChange={(e) => setFullName(e.target.value)}
                                placeholder="Enter your full name"
                                className={SETTINGS_INPUT_CLASS}
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                Workspace Handle
                            </label>
                            <div className="relative">
                                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-mono text-sm">
                                    @
                                </span>
                                <input
                                    type="text"
                                    value={userProfile.username}
                                    readOnly
                                    className={`${SETTINGS_INPUT_CLASS} pl-8 opacity-75 cursor-not-allowed`}
                                />
                            </div>
                        </div>

                        <div className="md:col-span-2">
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                    Account Email
                                </label>
                                {userProfile.is_email_verified ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        Verified
                                    </span>
                                ) : (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                                        <AlertCircle className="w-3.5 h-3.5" />
                                        Unverified
                                    </span>
                                )}
                            </div>
                            <div className="relative">
                                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                    type="email"
                                    value={userProfile.email}
                                    readOnly
                                    className={`${SETTINGS_INPUT_CLASS} pl-10 opacity-75 cursor-not-allowed`}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Desk Localization */}
                    <div className="pt-2 border-t border-slate-200 dark:border-white/10">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-cyan-500" />
                            Desk Localization & Reporting
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                                    Trading Session Timezone
                                </label>
                                <select
                                    value={timezone}
                                    onChange={(e) => setTimezone(e.target.value)}
                                    className={SETTINGS_INPUT_CLASS}
                                >
                                    {TIMEZONE_OPTIONS.map((tz) => (
                                        <option key={tz.value} value={tz.value}>
                                            {tz.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                                    Preferred Display Currency
                                </label>
                                <select
                                    value={currency}
                                    onChange={(e) => setCurrency(e.target.value)}
                                    className={SETTINGS_INPUT_CLASS}
                                >
                                    {CURRENCY_OPTIONS.map((cur) => (
                                        <option key={cur.value} value={cur.value}>
                                            {cur.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* Action / Unsaved Bar */}
                    <div
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border transition-all ${
                            isDirty
                                ? 'bg-cyan-500/10 border-cyan-500/30'
                                : 'bg-slate-50 dark:bg-white/[0.02] border-slate-200 dark:border-white/10'
                        }`}
                    >
                        <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                            {isDirty
                                ? 'You have unsaved profile or desk preference changes.'
                                : saveStatus === 'saved'
                                ? 'All changes synced.'
                                : 'Profile settings are up to date.'}
                        </span>
                        <div className="flex items-center gap-2">
                            {isDirty && (
                                <Button type="button" variant="secondary" onClick={handleDiscard} disabled={saveStatus === 'saving'}>
                                    <span className="flex items-center gap-1.5 text-xs">
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        Discard
                                    </span>
                                </Button>
                            )}
                            <Button type="submit" variant="primary" disabled={!isDirty || saveStatus === 'saving'}>
                                <span className="flex items-center gap-1.5 text-xs">
                                    <Save className="w-3.5 h-3.5" />
                                    {saveStatus === 'saving' ? 'Saving...' : 'Save Changes'}
                                </span>
                            </Button>
                        </div>
                    </div>
                </form>
            </SettingsSectionCard>
        </div>
    );
};

export default ProfileTab;

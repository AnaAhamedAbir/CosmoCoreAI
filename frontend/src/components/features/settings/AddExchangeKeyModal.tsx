import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, X } from 'lucide-react';
import Button from '@/components/common/Button';
import { useToast } from '@/context/ToastContext';
import { useSettings } from '@/context/SettingsContext';
import { marketDataService } from '@/services/marketData';
import { SETTINGS_INPUT_CLASS } from './SettingsPrimitives';

interface AddExchangeKeyModalProps {
    isOpen: boolean;
    onClose: () => void;
}

const AddExchangeKeyModal: React.FC<AddExchangeKeyModalProps> = ({ isOpen, onClose }) => {
    const { showToast } = useToast();
    const { saveApiKeyToBackend, isLoading } = useSettings();

    const [exchangeCredentials, setExchangeCredentials] = useState<
        Record<string, { name: string; fields: string[] }>
    >({});
    const [isLoadingExchanges, setIsLoadingExchanges] = useState(false);

    const [selectedExchange, setSelectedExchange] = useState('');
    const [connectionName, setConnectionName] = useState('');
    const [newKeyFields, setNewKeyFields] = useState<Record<string, string>>({});
    const [revealedFields, setRevealedFields] = useState<Record<string, boolean>>({});

    useEffect(() => {
        if (isOpen && Object.keys(exchangeCredentials).length === 0) {
            setIsLoadingExchanges(true);
            marketDataService
                .getExchangeCredentials()
                .then((data) => setExchangeCredentials(data))
                .catch((err) => console.error(err))
                .finally(() => setIsLoadingExchanges(false));
        }
    }, [isOpen, exchangeCredentials]);

    if (!isOpen) return null;

    const resetForm = () => {
        setSelectedExchange('');
        setConnectionName('');
        setNewKeyFields({});
        setRevealedFields({});
    };

    const handleClose = () => {
        resetForm();
        onClose();
    };

    const handleSaveNewKey = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedExchange || !connectionName.trim()) {
            showToast('Please select an exchange and name this connection.', 'warning');
            return;
        }

        const requiredFields = exchangeCredentials[selectedExchange]?.fields || [];
        for (const field of requiredFields) {
            if (!newKeyFields[field]?.trim()) {
                showToast(`Please enter your ${field}.`, 'warning');
                return;
            }
        }

        const ok = await saveApiKeyToBackend({
            exchange: selectedExchange,
            name: connectionName.trim(),
            apiKey: (newKeyFields['apiKey'] || '').trim(),
            secretKey: (newKeyFields['secret'] || '').trim(),
            passphrase: (newKeyFields['password'] || newKeyFields['passphrase'] || '').trim(),
        });

        if (ok) {
            handleClose();
        }
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fade-in"
            onClick={handleClose}
        >
            <div
                className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0A0F1C] border border-slate-200 dark:border-white/15 p-6 shadow-2xl space-y-5"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-white/10 pb-4">
                    <div>
                        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                            Connect Exchange API
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            Credentials are encrypted with AES-256 before storage.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={handleClose}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {/* Permission Safety Note */}
                <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                        Enable <strong>Read + Spot/Futures Trade</strong> only on your exchange. Never enable{' '}
                        <strong>Withdrawal</strong> permissions.
                    </span>
                </div>

                <form onSubmit={handleSaveNewKey} className="space-y-4">
                    <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                            Exchange Venue
                        </label>
                        <select
                            value={selectedExchange}
                            onChange={(e) => {
                                setSelectedExchange(e.target.value);
                                setNewKeyFields({});
                            }}
                            className={SETTINGS_INPUT_CLASS}
                            disabled={isLoadingExchanges}
                        >
                            <option value="">Select Exchange...</option>
                            {Object.keys(exchangeCredentials).map((ex) => (
                                <option key={ex} value={ex}>
                                    {exchangeCredentials[ex].name}
                                </option>
                            ))}
                        </select>
                        {isLoadingExchanges && (
                            <p className="text-xs text-cyan-500 mt-1.5 font-mono">Loading supported exchanges...</p>
                        )}
                    </div>

                    {selectedExchange && (
                        <div className="space-y-4 animate-fade-in">
                            <div>
                                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                                    Connection Label
                                </label>
                                <input
                                    type="text"
                                    value={connectionName}
                                    onChange={(e) => setConnectionName(e.target.value)}
                                    placeholder="e.g. Binance Main Scalping"
                                    className={SETTINGS_INPUT_CLASS}
                                />
                            </div>

                            {exchangeCredentials[selectedExchange]?.fields.map((field) => {
                                const isVisible = Boolean(revealedFields[field]);
                                const label =
                                    field === 'password'
                                        ? 'Passphrase / Trading Password'
                                        : field.replace(/([A-Z])/g, ' $1').trim();

                                return (
                                    <div key={field}>
                                        <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 capitalize">
                                            {label}
                                        </label>
                                        <div className="relative">
                                            <input
                                                type={isVisible ? 'text' : 'password'}
                                                value={newKeyFields[field] || ''}
                                                onChange={(e) =>
                                                    setNewKeyFields((prev) => ({
                                                        ...prev,
                                                        [field]: e.target.value,
                                                    }))
                                                }
                                                className={`${SETTINGS_INPUT_CLASS} font-mono pr-10`}
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setRevealedFields((prev) => ({
                                                        ...prev,
                                                        [field]: !prev[field],
                                                    }))
                                                }
                                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                                                title={isVisible ? 'Hide' : 'Show'}
                                            >
                                                {isVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-white/10">
                        <Button type="button" variant="secondary" onClick={handleClose}>
                            Cancel
                        </Button>
                        <Button type="submit" disabled={isLoading || !selectedExchange}>
                            <span className="flex items-center gap-1.5 text-xs">
                                <Lock className="w-3.5 h-3.5" />
                                {isLoading ? 'Encrypting & Connecting...' : 'Connect Exchange'}
                            </span>
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default AddExchangeKeyModal;

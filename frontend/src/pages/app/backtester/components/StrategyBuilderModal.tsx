import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Save, Layers, Activity, Zap, BarChart2, TrendingUp, Info } from 'lucide-react';
import Button from '@/components/common/Button';
import client from '@/services/client';
import { useToast } from '@/context/ToastContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

interface StrategyBuilderModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
}

export const StrategyBuilderModal: React.FC<StrategyBuilderModalProps> = ({ isOpen, onClose, onSuccess }) => {
    const { showToast } = useToast();
    const { isPhoneMobileUI } = useDeviceProfile();
    const [catalog, setCatalog] = useState<any>(null);
    const [selectedCategory, setSelectedCategory] = useState("Trend Following");
    const [selectedStrategy, setSelectedStrategy] = useState<any>(null);

    // Form State
    const [name, setName] = useState('');
    const [params, setParams] = useState<any>({});

    // 1. Load Catalog from Backend + Escape key handler
    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        client.get('/strategies/catalog')
            .then((res) => {
                if (cancelled) return;
                setCatalog(res.data);
                const categories = Object.keys(res.data || {});
                const defaultCat = res.data?.['Trend Following'] ? 'Trend Following' : categories[0];
                if (defaultCat) {
                    setSelectedCategory(defaultCat);
                    if (res.data[defaultCat]?.length > 0) {
                        selectStrategyTemplate(res.data[defaultCat][0]);
                    }
                }
            })
            .catch((err) => {
                console.error('Failed to load catalog', err);
                if (!cancelled) showToast('Failed to load strategy library catalog.', 'error');
            });

        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleEsc);
        return () => {
            cancelled = true;
            window.removeEventListener('keydown', handleEsc);
        };
    }, [isOpen, onClose, showToast]);

    // 2. Handle Strategy Selection
    const selectStrategyTemplate = (strat: any) => {
        if (!strat) return;
        setSelectedStrategy(strat);
        setName(strat.name + ' Custom');

        if (strat.type === 'crossover') setParams({ fast: 10, slow: 30 });
        else if (strat.type === 'oscillator') setParams({ period: 14, lower: 30, upper: 70 });
        else if (strat.type === 'signal') setParams({ period: 14 });
        else setParams({ period: 20, dev: 2.0 });
    };

    const handleSubmit = async () => {
        if (!selectedStrategy) return showToast('Please select a strategy template first', 'error');
        if (!name.trim()) return showToast('Please enter a strategy name', 'error');

        const sanitizedParams: Record<string, number> = {};
        for (const [k, v] of Object.entries(params)) {
            const num = Number(v);
            if (!Number.isFinite(num)) {
                return showToast(`Parameter "${k}" must be a valid number`, 'error');
            }
            sanitizedParams[k] = num;
        }

        try {
            await client.post('/strategies/builder', {
                name: name.trim(),
                type: selectedStrategy.type,
                indicator: selectedStrategy.ind,
                params: sanitizedParams,
            });
            showToast('Strategy Created Successfully!', 'success');
            onSuccess();
            onClose();
        } catch (error: any) {
            const detail = error?.response?.data?.detail || 'Failed to create strategy';
            showToast(String(detail), 'error');
        }
    };

    if (!isOpen || typeof document === 'undefined') return null;

    // Icons Mapping
    const getIcon = (cat: string) => {
        if (cat.includes("Trend")) return <TrendingUp size={16} />;
        if (cat.includes("Momentum")) return <Activity size={16} />;
        if (cat.includes("Volatility")) return <Zap size={16} />;
        if (cat.includes("Volume")) return <BarChart2 size={16} />;
        return <Layers size={16} />;
    };

    if (isPhoneMobileUI) {
        return createPortal(
            <div className="cosmo-phone-glass-backdrop fixed inset-0 z-[99985] flex items-end bg-black/65" onClick={onClose}>
                <div
                    onClick={(e) => e.stopPropagation()}
                    className="cosmo-phone-glass-sheet w-full h-[88dvh] rounded-t-3xl border-t border-slate-200 dark:border-white/[0.14] shadow-2xl flex flex-col overflow-hidden"
                >
                    <div className="pt-2 pb-1 flex justify-center shrink-0">
                        <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/25" />
                    </div>
                    <div className="px-4 py-2 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between shrink-0">
                        <div>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                <Layers className="text-brand-primary" size={16} /> Strategy Library
                            </h3>
                            <p className="text-[10.5px] text-slate-500">Pick a template &amp; configure parameters</p>
                        </div>
                        <button type="button" onClick={onClose} className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                            <X size={16} />
                        </button>
                    </div>

                    {/* Horizontal Category Pills */}
                    <div className="px-3 py-2 border-b border-slate-200 dark:border-white/[0.08] flex items-center gap-1.5 overflow-x-auto hide-scrollbar shrink-0">
                        {catalog && Object.keys(catalog).map((cat) => (
                            <button
                                key={cat}
                                type="button"
                                onClick={() => setSelectedCategory(cat)}
                                className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold flex items-center gap-1.5 border ${
                                    selectedCategory === cat
                                        ? 'bg-brand-primary text-white border-brand-primary'
                                        : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08]'
                                }`}
                            >
                                {getIcon(cat)}
                                <span>{cat}</span>
                            </button>
                        ))}
                    </div>

                    {/* Scrollable Templates + Config */}
                    <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                        <div className="space-y-2">
                            {catalog && catalog[selectedCategory]?.map((strat: any) => (
                                <div
                                    key={strat.name}
                                    onClick={() => selectStrategyTemplate(strat)}
                                    className={`p-3 rounded-xl border cursor-pointer transition-all ${
                                        selectedStrategy?.name === strat.name
                                            ? 'border-brand-primary bg-brand-primary/10 ring-1 ring-brand-primary'
                                            : 'border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.03]'
                                    }`}
                                >
                                    <div className="flex justify-between items-center gap-2 mb-0.5">
                                        <h5 className="text-xs font-bold text-slate-900 dark:text-white">{strat.name}</h5>
                                        <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-300">
                                            {strat.ind}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{strat.desc}</p>
                                </div>
                            ))}
                        </div>

                        {selectedStrategy && (
                            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.1] space-y-3">
                                <h4 className="text-[10.5px] font-mono font-bold text-brand-primary uppercase flex items-center gap-1">
                                    <Info size={12} /> Configure {selectedStrategy.name}
                                </h4>
                                <div>
                                    <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">Strategy Name</label>
                                    <input
                                        type="text"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        className="w-full bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 rounded-xl p-2.5 text-xs text-slate-900 dark:text-white outline-none focus:border-brand-primary"
                                    />
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    {Object.keys(params).map((key) => (
                                        <div key={key}>
                                            <label className="block text-[10px] font-mono font-semibold text-slate-500 mb-1 uppercase">{key}</label>
                                            <input
                                                type="number"
                                                value={Number.isFinite(params[key]) ? params[key] : ''}
                                                onChange={(e) => setParams({ ...params, [key]: e.target.value === '' ? '' : parseFloat(e.target.value) })}
                                                className="w-full bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 rounded-lg p-2 text-xs text-slate-900 dark:text-white font-mono"
                                            />
                                        </div>
                                    ))}
                                </div>
                                <Button onClick={handleSubmit} className="w-full py-2.5 text-xs shadow-lg shadow-brand-primary/20">
                                    Create Strategy
                                </Button>
                            </div>
                        )}
                    </div>
                </div>
            </div>,
            document.body
        );
    }

    return createPortal(
        <div className="fixed inset-0 z-[99985] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="bg-white dark:bg-[#050505] w-full max-w-4xl h-[600px] rounded-xl border border-gray-200 dark:border-gray-800 shadow-2xl overflow-hidden flex flex-col animate-fade-in-up">

                {/* Header */}
                <div className="flex justify-between items-center p-4 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-[#0A0A0A]/50">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                            <Layers className="text-brand-primary" size={20} /> Strategy Library
                        </h3>
                        <p className="text-xs text-gray-500">Select a template from the world's best strategies</p>
                    </div>
                    <button onClick={onClose} className="text-gray-500 hover:text-red-500 transition-colors p-2">
                        <X size={20} />
                    </button>
                </div>

                <div className="flex flex-1 overflow-hidden">

                    {/* Sidebar: Categories */}
                    <div className="w-1/4 bg-gray-50 dark:bg-[#0A0A0A]/30 border-r border-gray-200 dark:border-gray-800 overflow-y-auto">
                        <div className="p-3 space-y-1">
                            {catalog && Object.keys(catalog).map((cat) => (
                                <button
                                    key={cat}
                                    onClick={() => setSelectedCategory(cat)}
                                    className={`w-full text-left px-4 py-3 rounded-lg text-sm font-medium flex items-center gap-3 transition-all ${selectedCategory === cat
                                            ? 'bg-brand-primary text-white shadow-md'
                                            : 'text-slate-600 dark:text-slate-400 hover:bg-gray-200 dark:hover:bg-[#0A0A0A]'
                                        }`}
                                >
                                    {getIcon(cat)}
                                    {cat}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Main Content: Strategy Grid */}
                    <div className="w-2/4 p-6 overflow-y-auto bg-white dark:bg-[#050505]">
                        <h4 className="text-sm font-bold text-gray-500 mb-4 uppercase tracking-wider">{selectedCategory} Strategies</h4>
                        <div className="grid grid-cols-1 gap-3">
                            {catalog && catalog[selectedCategory]?.map((strat: any) => (
                                <div
                                    key={strat.name}
                                    onClick={() => selectStrategyTemplate(strat)}
                                    className={`p-4 rounded-xl border cursor-pointer transition-all hover:shadow-lg ${selectedStrategy?.name === strat.name
                                            ? 'border-brand-primary bg-brand-primary/5 ring-1 ring-brand-primary'
                                            : 'border-gray-200 dark:border-gray-700 hover:border-brand-primary/50'
                                        }`}
                                >
                                    <div className="flex justify-between items-start mb-1">
                                        <h5 className="font-bold text-slate-800 dark:text-slate-200">{strat.name}</h5>
                                        <span className="text-[10px] px-2 py-0.5 rounded bg-gray-100 dark:bg-[#0A0A0A] text-gray-500 border border-gray-200 dark:border-gray-700">
                                            {strat.ind}
                                        </span>
                                    </div>
                                    <p className="text-xs text-gray-500 leading-relaxed">{strat.desc}</p>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Right Panel: Configuration */}
                    <div className="w-1/4 bg-gray-50 dark:bg-[#0A0A0A]/30 border-l border-gray-200 dark:border-gray-800 p-5 flex flex-col">
                        <h4 className="text-xs font-bold text-gray-400 mb-4 uppercase">Configuration</h4>

                        {selectedStrategy ? (
                            <div className="space-y-4 flex-1">
                                <div>
                                    <label className="block text-xs font-semibold text-gray-500 mb-1">Strategy Name</label>
                                    <input
                                        type="text"
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        className="w-full bg-white dark:bg-[#050505] border border-gray-200 dark:border-gray-700 rounded-lg p-2.5 text-sm focus:ring-2 focus:ring-brand-primary outline-none"
                                    />
                                </div>

                                <div className="bg-white dark:bg-[#050505] p-3 rounded-lg border border-gray-200 dark:border-gray-700">
                                    <h5 className="text-[10px] font-bold text-brand-primary mb-3 uppercase flex items-center gap-1">
                                        <Info size={10} /> Parameters
                                    </h5>
                                    <div className="space-y-3">
                                        {Object.keys(params).map((key) => (
                                            <div key={key}>
                                                <label className="block text-[10px] font-semibold text-gray-500 mb-1 uppercase">{key}</label>
                                                <input
                                                    type="number"
                                                    value={Number.isFinite(params[key]) ? params[key] : ''}
                                                    onChange={(e) => setParams({ ...params, [key]: e.target.value === '' ? '' : parseFloat(e.target.value) })}
                                                    className="w-full bg-gray-50 dark:bg-[#0A0A0A] border border-gray-200 dark:border-gray-700 rounded p-1.5 text-sm"
                                                />
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="mt-auto pt-4">
                                    <Button onClick={handleSubmit} className="w-full py-3 shadow-lg shadow-brand-primary/20">
                                        Create Strategy
                                    </Button>
                                </div>
                            </div>
                        ) : (
                            <div className="flex-1 flex flex-col items-center justify-center text-gray-400 text-center">
                                <Activity size={32} className="mb-2 opacity-20" />
                                <p className="text-xs">Select a strategy from the list to configure</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Brain, Check, Activity, ShieldAlert, ChevronDown } from 'lucide-react';
import apiClient from '../../../services/client';
import { toast } from 'react-hot-toast';

interface MLIndicatorsDropdownProps {
    activeModelId: string | null;
    onSelectModel: (id: string | null) => void;
    symbol: string;
    isPhoneMobileUI?: boolean;
}

export const MLIndicatorsDropdown: React.FC<MLIndicatorsDropdownProps> = ({
    activeModelId,
    onSelectModel,
    symbol,
    isPhoneMobileUI = false,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [models, setModels] = useState<any[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);
    const portalMenuRef = useRef<HTMLDivElement>(null);
    const [portalPos, setPortalPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);

    const computePortalPos = useCallback(() => {
        if (!isPhoneMobileUI || !dropdownRef.current || typeof window === 'undefined') return;
        const rect = dropdownRef.current.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const width = Math.min(300, vw - 16);
        const left = Math.max(8, Math.min(rect.right - width, vw - width - 8));
        const maxTop = Math.max(12, vh - 240);
        const top = Math.max(8, Math.min(rect.bottom + 6, maxTop));
        const maxHeight = Math.max(160, vh - top - 14);
        setPortalPos({ top, left, width, maxHeight });
    }, [isPhoneMobileUI]);

    useEffect(() => {
        if (!isOpen) return;
        if (isPhoneMobileUI) computePortalPos();
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as Node;
            const insideTrigger = dropdownRef.current?.contains(target);
            const insidePortal = portalMenuRef.current?.contains(target);
            if (!insideTrigger && !insidePortal) {
                setIsOpen(false);
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setIsOpen(false);
        };
        const handleScroll = (event: Event) => {
            if (!isPhoneMobileUI) return;
            if (portalMenuRef.current && event.target instanceof Node && portalMenuRef.current.contains(event.target)) {
                return;
            }
            computePortalPos();
        };
        const handleResize = () => {
            if (isPhoneMobileUI) computePortalPos();
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('scroll', handleScroll, true);
        window.addEventListener('resize', handleResize);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('scroll', handleScroll, true);
            window.removeEventListener('resize', handleResize);
        };
    }, [isOpen, isPhoneMobileUI, computePortalPos]);

    useEffect(() => {
        if (isOpen && models.length === 0) {
            fetchModels();
        }
    }, [isOpen]);

    const fetchModels = async () => {
        setIsLoading(true);
        try {
            const res = await apiClient.get(`/ml-models?mode=advanced_sl_tp&symbol=${encodeURIComponent(symbol)}`);
            if (res.status === 200) {
                setModels(res.data);
            }
        } catch (error) {
            console.error("Failed to fetch ML models", error);
            toast.error("Failed to load ML models");
        } finally {
            setIsLoading(false);
        }
    };

    const handleSelect = (modelId: string) => {
        if (activeModelId === modelId) {
            onSelectModel(null); // toggle off
            toast.success("AI Inference Engine Deactivated");
        } else {
            onSelectModel(modelId);
            toast.success("AI Inference Engine Activated");
        }
        setIsOpen(false);
    };

    const activeModelName = models.find(m => m.id === activeModelId)?.name;

    const menuPanel = (
        <div
            className={
                isPhoneMobileUI
                    ? 'w-full bg-white dark:bg-[#090D16] border border-slate-200 dark:border-white/[0.11] rounded-xl shadow-[0_16px_40px_-8px_rgba(15,23,42,0.2)] dark:shadow-[0_20px_50px_-8px_rgba(0,0,0,0.85)] overflow-hidden'
                    : 'absolute right-0 mt-2 w-72 bg-white dark:bg-[#090D16] border border-slate-200 dark:border-white/[0.11] rounded-xl shadow-[0_16px_40px_-8px_rgba(15,23,42,0.2)] dark:shadow-[0_20px_50px_-8px_rgba(0,0,0,0.85)] z-50 overflow-hidden'
            }
        >
            <div className="px-3 py-2.5 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810]">
                <h3 className="text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Brain className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                    Live Predictive Models (SL/TP)
                </h3>
            </div>
            <div
                className="p-1.5 flex flex-col gap-0.5 max-h-[60vh] overflow-y-auto custom-scrollbar"
                style={isPhoneMobileUI && portalPos ? { maxHeight: `${Math.max(120, portalPos.maxHeight - 44)}px` } : undefined}
            >
                {isLoading ? (
                    <div className="p-4 text-xs font-mono text-slate-500 dark:text-slate-400 flex justify-center items-center">
                        <Activity className="animate-spin w-3.5 h-3.5 mr-2" /> Loading models...
                    </div>
                ) : models.length === 0 ? (
                    <div className="p-4 text-xs font-mono text-slate-500 dark:text-slate-400 text-center">
                        No SL/TP models found in registry.
                    </div>
                ) : (
                    models.map((model) => {
                        const isSelected = activeModelId === model.id;
                        return (
                            <button
                                type="button"
                                key={model.id}
                                onClick={() => handleSelect(model.id)}
                                className={`flex flex-col text-left w-full px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                                    isSelected
                                        ? 'bg-slate-900/5 dark:bg-white/[0.08] border-slate-300 dark:border-white/[0.14]'
                                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                                }`}
                            >
                                <div className="flex items-center justify-between w-full gap-2">
                                    <span
                                        className={`text-xs font-mono font-semibold truncate flex items-center gap-2 ${
                                            isSelected
                                                ? 'text-slate-900 dark:text-white'
                                                : 'text-slate-700 dark:text-slate-200'
                                        }`}
                                    >
                                        <ShieldAlert
                                            className={`w-3.5 h-3.5 shrink-0 ${
                                                isSelected ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                                            }`}
                                        />
                                        <span className="truncate">{model.name}</span>
                                    </span>
                                    {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                                </div>
                                <span className="text-[10px] font-mono text-slate-400 dark:text-slate-500 mt-0.5 ml-5">
                                    Type: {model.model_type}
                                </span>
                            </button>
                        );
                    })
                )}
            </div>
        </div>
    );

    return (
        <div className={`relative ${isPhoneMobileUI ? 'w-full min-w-0' : ''}`} ref={dropdownRef}>
            <button
                type="button"
                onClick={() => {
                    if (!isOpen && isPhoneMobileUI) computePortalPos();
                    setIsOpen(!isOpen);
                }}
                className={`flex items-center ${isPhoneMobileUI ? 'w-full justify-between px-2 py-1.5 text-[10.5px]' : 'gap-1.5 px-2.5 py-1.5 text-[11px]'} rounded-xl border font-mono font-semibold transition-colors cursor-pointer ${
                    activeModelId
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:border-slate-100'
                        : isOpen
                          ? 'bg-slate-900/5 dark:bg-white/[0.1] border-slate-300 dark:border-white/20 text-slate-900 dark:text-slate-100'
                          : 'bg-white dark:bg-white/[0.04] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/15 hover:text-slate-900 dark:hover:text-white'
                }`}
            >
                <span className="flex items-center gap-1.5 min-w-0">
                    {activeModelId ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                    ) : (
                        <Brain className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
                    )}
                    <span className={`${isPhoneMobileUI ? 'truncate' : 'max-w-[130px] truncate'}`}>
                        {activeModelId && activeModelName ? activeModelName : 'ML Indicators'}
                    </span>
                </span>
                <ChevronDown
                    className={`w-3.5 h-3.5 shrink-0 transition-transform ${
                        activeModelId ? 'opacity-70' : 'text-slate-400'
                    } ${isOpen ? 'rotate-180' : ''}`}
                />
            </button>

            {isOpen &&
                (isPhoneMobileUI && typeof document !== 'undefined' && portalPos
                    ? createPortal(
                          <div
                              ref={portalMenuRef}
                              style={{
                                  position: 'fixed',
                                  top: portalPos.top,
                                  left: portalPos.left,
                                  width: portalPos.width,
                                  zIndex: 100050,
                              }}
                          >
                              {menuPanel}
                          </div>,
                          document.body
                      )
                    : menuPanel)}
        </div>
    );
};

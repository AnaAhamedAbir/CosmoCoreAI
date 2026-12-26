import React, { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    X,
    Download,
    AlertCircle,
    ChevronLeft,
    ChevronRight,
    Calendar,
    Clock,
    FileJson,
    RefreshCw,
    BarChart3,
    ArrowRightLeft,
    Zap,
    GripHorizontal,
} from 'lucide-react';
import { getYear, getMonth, format } from 'date-fns';
import SearchableSelect from '@/components/common/SearchableSelect';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import DatePicker from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';

interface DownloadDataModalProps {
    isOpen: boolean;
    onClose: () => void;
    downloadType: 'candles' | 'trades' | 'convert';
    setDownloadType: (t: 'candles' | 'trades' | 'convert') => void;
    exchanges: string[];
    dlExchange: string;
    setDlExchange: (e: string) => void;
    dlMarkets: string[];
    dlSymbol: string;
    setDlSymbol: (s: string) => void;
    dlTimeframe: string;
    setDlTimeframe: (t: string) => void;
    dlStartDate: string;
    setDlStartDate: (d: string) => void;
    dlEndDate: string;
    setDlEndDate: (d: string) => void;
    isDownloading: boolean;
    downloadProgress: number;
    isLoadingDlMarkets: boolean;
    handleStartDownload: () => void;
    handleStopDownload: () => void;
    tradeFiles: string[];
    selectedTradeFile: string;
    setSelectedTradeFile: (f: string) => void;
    handleConvertData: () => void;
    isConverting: boolean;
}

export const DownloadDataModal: React.FC<DownloadDataModalProps> = ({
    isOpen,
    onClose,
    downloadType,
    setDownloadType,
    exchanges,
    dlExchange,
    setDlExchange,
    dlMarkets,
    dlSymbol,
    setDlSymbol,
    dlTimeframe,
    setDlTimeframe,
    dlStartDate,
    setDlStartDate,
    dlEndDate,
    setDlEndDate,
    isDownloading,
    downloadProgress,
    isLoadingDlMarkets,
    handleStartDownload,
    handleStopDownload,
    tradeFiles,
    selectedTradeFile,
    setSelectedTradeFile,
    handleConvertData,
    isConverting,
}) => {
    const { isPhoneMobileUI } = useDeviceProfile();

    // Drag / Move state (centered by default; smoothly movable via touch or mouse on header)
    const modalRef = useRef<HTMLDivElement | null>(null);
    const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const dragStateRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        originX: number;
        originY: number;
        maxX: number;
        maxY: number;
    } | null>(null);

    // Reset to center whenever modal opens
    useEffect(() => {
        if (isOpen) {
            setOffset({ x: 0, y: 0 });
            setIsDragging(false);
            dragStateRef.current = null;
        }
    }, [isOpen]);

    // Keep within viewport bounds if viewport resizes / rotates while open
    useEffect(() => {
        if (!isOpen) return;
        const clampToViewport = () => {
            const el = modalRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const pad = 8;
            const maxX = Math.max(0, (window.innerWidth - rect.width) / 2 - pad);
            const maxY = Math.max(0, (window.innerHeight - rect.height) / 2 - pad);
            setOffset((prev) => ({
                x: Math.max(-maxX, Math.min(maxX, prev.x)),
                y: Math.max(-maxY, Math.min(maxY, prev.y)),
            }));
        };
        window.addEventListener('resize', clampToViewport);
        return () => window.removeEventListener('resize', clampToViewport);
    }, [isOpen]);

    // Escape key closes modal when not actively running
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isDownloading && !isConverting) onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, isDownloading, isConverting, onClose]);

    const handleDragPointerDown = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            // Do not hijack taps/clicks on interactive controls (e.g., Close X button)
            const target = e.target as HTMLElement | null;
            if (target?.closest('button, input, select, textarea, a')) {
                return;
            }
            if (e.button !== 0 && e.pointerType === 'mouse') return;

            const el = modalRef.current;
            const rect = el?.getBoundingClientRect();
            const pad = 8;
            const maxX = rect ? Math.max(0, (window.innerWidth - rect.width) / 2 - pad) : 200;
            const maxY = rect ? Math.max(0, (window.innerHeight - rect.height) / 2 - pad) : 200;

            dragStateRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                originX: offset.x,
                originY: offset.y,
                maxX,
                maxY,
            };
            setIsDragging(true);
            try {
                e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
                // ignore if unsupported
            }
        },
        [offset.x, offset.y]
    );

    const handleDragPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const st = dragStateRef.current;
        if (!st || st.pointerId !== e.pointerId) return;
        const dx = e.clientX - st.startX;
        const dy = e.clientY - st.startY;
        const nextX = Math.max(-st.maxX, Math.min(st.maxX, st.originX + dx));
        const nextY = Math.max(-st.maxY, Math.min(st.maxY, st.originY + dy));
        setOffset({ x: nextX, y: nextY });
    }, []);

    const handleDragPointerEnd = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        const st = dragStateRef.current;
        if (!st || st.pointerId !== e.pointerId) return;
        dragStateRef.current = null;
        setIsDragging(false);
        try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
            }
        } catch {
            // ignore
        }
    }, []);

    const range = (start: number, end: number, step = 1) => {
        const result = [];
        for (let i = start; i <= end; i += step) {
            result.push(i);
        }
        return result;
    };

    const inputBaseClasses =
        'w-full bg-white dark:bg-[#050505] border border-gray-300 dark:border-gray-700 rounded-md p-2 text-slate-900 dark:text-white focus:ring-brand-primary focus:border-brand-primary';

    const CustomInputHeader = ({
        date,
        changeYear,
        changeMonth,
        decreaseMonth,
        increaseMonth,
        prevMonthButtonDisabled,
        nextMonthButtonDisabled,
    }: any) => {
        const years = range(2010, getYear(new Date()) + 1, 1);
        const months = [
            'January', 'February', 'March', 'April', 'May', 'June',
            'July', 'August', 'September', 'October', 'November', 'December',
        ];

        return (
            <div className="m-2 flex items-center justify-between px-2 py-2 bg-white dark:bg-[#0A0A0A] rounded-lg border-b border-gray-200 dark:border-gray-700">
                <button
                    onClick={decreaseMonth}
                    disabled={prevMonthButtonDisabled}
                    className="p-1 hover:bg-gray-100 dark:hover:bg-[#0A0A0A] rounded-full text-slate-600 dark:text-slate-300 transition-colors disabled:opacity-50"
                    type="button"
                >
                    <ChevronLeft size={18} />
                </button>

                <div className="flex gap-2">
                    <select
                        value={months[getMonth(date)]}
                        onChange={({ target: { value } }) => changeMonth(months.indexOf(value))}
                        className="bg-transparent text-sm font-bold text-slate-800 dark:text-white cursor-pointer focus:outline-none hover:text-brand-primary transition-colors appearance-none text-center"
                    >
                        {months.map((option) => (
                            <option key={option} value={option} className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-white">
                                {option}
                            </option>
                        ))}
                    </select>

                    <select
                        value={getYear(date)}
                        onChange={({ target: { value } }) => changeYear(Number(value))}
                        className="bg-transparent text-sm font-bold text-slate-800 dark:text-white cursor-pointer focus:outline-none hover:text-brand-primary transition-colors appearance-none text-center"
                    >
                        {years.map((option) => (
                            <option key={option} value={option} className="bg-white dark:bg-[#0A0A0A] text-slate-900 dark:text-white">
                                {option}
                            </option>
                        ))}
                    </select>
                </div>

                <button
                    onClick={increaseMonth}
                    disabled={nextMonthButtonDisabled}
                    className="p-1 hover:bg-gray-100 dark:hover:bg-[#0A0A0A] rounded-full text-slate-600 dark:text-slate-300 transition-colors disabled:opacity-50"
                    type="button"
                >
                    <ChevronRight size={18} />
                </button>
            </div>
        );
    };

    const tabs = [
        { key: 'candles' as const, label: 'Candles', icon: <BarChart3 size={14} /> },
        { key: 'trades' as const, label: 'Trades', icon: <Zap size={14} /> },
        { key: 'convert' as const, label: 'Convert', icon: <ArrowRightLeft size={14} /> },
    ];

    if (!isOpen || typeof document === 'undefined') return null;

    return createPortal(
        <div
            className="cosmo-phone-glass-backdrop fixed inset-0 z-[99985] flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-md animate-backdrop-fade-in"
            onClick={() => {
                if (!isDownloading && !isConverting) onClose();
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="download-data-modal-title"
        >
            <div
                ref={modalRef}
                onClick={(e) => e.stopPropagation()}
                style={{
                    transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
                    transition: isDragging ? 'none' : 'transform 120ms ease-out',
                }}
                className="w-full max-w-lg will-change-transform"
            >
                {/* Main Centered & Draggable Card */}
                <div
                    className="cosmo-phone-glass-sheet relative bg-white dark:bg-[#111827] rounded-2xl max-h-[82dvh] flex flex-col shadow-2xl border border-gray-200 dark:border-gray-700/50 overflow-hidden"
                    style={{
                        boxShadow: '0 25px 60px -12px rgba(0, 0, 0, 0.55), 0 0 40px -15px rgba(99, 102, 241, 0.35)',
                    }}
                >
                    {/* ───────── Draggable Header Handle ───────── */}
                    <div
                        data-testid="download-modal-drag-handle"
                        onPointerDown={handleDragPointerDown}
                        onPointerMove={handleDragPointerMove}
                        onPointerUp={handleDragPointerEnd}
                        onPointerCancel={handleDragPointerEnd}
                        className="relative overflow-hidden shrink-0 select-none touch-none cursor-grab active:cursor-grabbing"
                        title="Drag header to move modal"
                    >
                        <div className="absolute inset-0 bg-gradient-to-br from-brand-primary via-indigo-600 to-violet-700" />
                        <div
                            className="absolute inset-0 opacity-10 pointer-events-none"
                            style={{
                                backgroundImage:
                                    'linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)',
                                backgroundSize: '24px 24px',
                            }}
                        />
                        <div className="absolute -top-4 -right-4 w-24 h-24 bg-white/10 rounded-full blur-xl pointer-events-none" />
                        <div className="absolute -bottom-6 -left-6 w-32 h-32 bg-violet-400/15 rounded-full blur-2xl pointer-events-none" />

                        {/* Visual Drag Grip Pill */}
                        <div className="relative flex items-center justify-center pt-2 pb-0.5 pointer-events-none">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 text-white/80 text-[9px] font-mono uppercase tracking-wider">
                                <GripHorizontal size={12} /> Drag to move
                            </span>
                        </div>

                        {/* Header Content */}
                        <div className={`relative ${isPhoneMobileUI ? 'px-4 pt-1.5 pb-3.5' : 'px-6 pt-1.5 pb-4'} flex items-start justify-between gap-2`}>
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/15 backdrop-blur-sm border border-white/20 shadow-lg shrink-0">
                                    {downloadType === 'convert' ? (
                                        <RefreshCw size={18} className="text-white" />
                                    ) : (
                                        <Download size={18} className="text-white" />
                                    )}
                                </div>
                                <div className="min-w-0">
                                    <h3 id="download-data-modal-title" className="text-base sm:text-lg font-bold text-white tracking-tight truncate">
                                        {downloadType === 'convert' ? 'Convert Market Data' : 'Download Market Data'}
                                    </h3>
                                    <p className="text-indigo-200 text-[11px] sm:text-xs mt-0.5 truncate">
                                        {downloadType === 'convert'
                                            ? 'Convert trade ticks → OHLCV candle bars'
                                            : 'Fetch historical data from exchanges'}
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={onClose}
                                disabled={isDownloading || isConverting}
                                aria-label="Close download modal"
                                className="flex items-center justify-center w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10 text-white/90 hover:text-white transition-all duration-200 shrink-0 disabled:opacity-40 cursor-pointer"
                            >
                                <X size={16} />
                            </button>
                        </div>
                    </div>

                    {/* ───────── Segmented Tabs ───────── */}
                    <div className={`${isPhoneMobileUI ? 'px-4 pt-3.5' : 'px-6 pt-4'} pb-1 shrink-0`}>
                        <div className="flex bg-gray-100 dark:bg-[#0d1117] p-1 rounded-xl border border-gray-200 dark:border-gray-700/50">
                            {tabs.map((tab) => (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setDownloadType(tab.key)}
                                    className={`flex-1 min-h-[36px] flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all duration-300 ${
                                        downloadType === tab.key
                                            ? 'bg-white dark:bg-brand-primary text-brand-primary dark:text-white shadow-md dark:shadow-brand-primary/30'
                                            : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                                    }`}
                                >
                                    {tab.icon}
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* ───────── Scrollable Body ───────── */}
                    <div className={`${isPhoneMobileUI ? 'px-4 py-3.5' : 'px-6 py-4'} flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 custom-scrollbar`}>
                        {downloadType === 'convert' ? (
                            <div className="space-y-4">
                                <div>
                                    <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">
                                        Select Trade File
                                    </label>
                                    <div className="relative">
                                        <select
                                            className="w-full appearance-none bg-gray-50 dark:bg-[#0d1117] border border-gray-200 dark:border-gray-700/60 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-primary/40 focus:border-brand-primary/60 transition-all duration-200"
                                            value={selectedTradeFile}
                                            onChange={(e) => setSelectedTradeFile(e.target.value)}
                                        >
                                            <option value="" disabled>Select a file...</option>
                                            <option value="all">All Files (Batch Convert)</option>
                                            {tradeFiles.map((file) => (
                                                <option key={file} value={file}>{file}</option>
                                            ))}
                                        </select>
                                        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                            <ChevronRight size={14} className="text-gray-400 rotate-90" />
                                        </div>
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-2">
                                        Target Timeframe
                                    </label>
                                    <div className="flex flex-wrap gap-1.5">
                                        {['1m', '5m', '15m', '1h', '4h', '1d'].map((tf) => (
                                            <button
                                                key={tf}
                                                type="button"
                                                onClick={() => setDlTimeframe(tf)}
                                                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all duration-200 ${
                                                    dlTimeframe === tf
                                                        ? 'bg-brand-primary/10 dark:bg-brand-primary/20 border-brand-primary/40 text-brand-primary dark:text-indigo-300 shadow-sm shadow-brand-primary/10'
                                                        : 'border-gray-200 dark:border-gray-700/50 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600'
                                                }`}
                                            >
                                                {tf}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="flex items-start gap-3 p-3.5 bg-gradient-to-r from-indigo-50 to-violet-50 dark:from-indigo-900/15 dark:to-violet-900/10 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs border border-indigo-100 dark:border-indigo-800/30">
                                    <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-900/40 shrink-0">
                                        <FileJson size={14} />
                                    </div>
                                    <p className="leading-relaxed pt-1">
                                        This will convert raw trade data (.csv) into OHLCV candles for the selected timeframe.
                                    </p>
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">
                                            Exchange
                                        </label>
                                        <div className="relative">
                                            <select
                                                className="w-full appearance-none bg-gray-50 dark:bg-[#0d1117] border border-gray-200 dark:border-gray-700/60 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-brand-primary/40 focus:border-brand-primary/60 transition-all duration-200"
                                                value={dlExchange}
                                                onChange={(e) => setDlExchange(e.target.value)}
                                            >
                                                {exchanges.map((ex) => (
                                                    <option key={ex} value={ex}>{ex.toUpperCase()}</option>
                                                ))}
                                            </select>
                                            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
                                                <ChevronRight size={14} className="text-gray-400 rotate-90" />
                                            </div>
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">
                                            {isLoadingDlMarkets ? 'Loading Markets...' : 'Market Pair'}
                                        </label>
                                        <SearchableSelect options={dlMarkets} value={dlSymbol} onChange={setDlSymbol} />
                                    </div>
                                </div>

                                {downloadType === 'candles' && (
                                    <div>
                                        <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-2">
                                            Timeframe
                                        </label>
                                        <div className="flex flex-wrap gap-1.5">
                                            {['1m', '5m', '15m', '1h', '4h', '1d'].map((tf) => (
                                                <button
                                                    key={tf}
                                                    type="button"
                                                    onClick={() => setDlTimeframe(tf)}
                                                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all duration-200 ${
                                                        dlTimeframe === tf
                                                            ? 'bg-brand-primary/10 dark:bg-brand-primary/20 border-brand-primary/40 text-brand-primary dark:text-indigo-300 shadow-sm shadow-brand-primary/10'
                                                            : 'border-gray-200 dark:border-gray-700/50 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 hover:border-gray-300 dark:hover:border-gray-600'
                                                    }`}
                                                >
                                                    {tf}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-2 gap-3">
                                    <div className="relative group">
                                        <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">
                                            Start Date
                                        </label>
                                        <div className="relative">
                                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none z-10">
                                                <Calendar size={14} className="text-gray-400 group-focus-within:text-brand-primary transition-colors" />
                                            </div>
                                            <DatePicker
                                                selected={dlStartDate ? new Date(`${dlStartDate}T00:00:00`) : null}
                                                onChange={(date: Date | null) => setDlStartDate(date ? format(date, 'yyyy-MM-dd') : '')}
                                                className={`${inputBaseClasses} !rounded-xl pl-9 font-medium transition-all hover:border-brand-primary/50 cursor-pointer`}
                                                dateFormat="yyyy-MM-dd"
                                                placeholderText="Select start"
                                                renderCustomHeader={CustomInputHeader}
                                                calendarClassName="!bg-white dark:!bg-[#050505] !border-gray-200 dark:!border-gray-700 !font-sans !text-slate-900 dark:!text-slate-100 shadow-xl rounded-xl overflow-hidden"
                                                dayClassName={() => 'dark:text-slate-200 hover:!bg-brand-primary hover:!text-white rounded-full'}
                                                popperClassName="!z-50"
                                            />
                                        </div>
                                    </div>

                                    <div className="relative group">
                                        <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">
                                            End Date
                                        </label>
                                        <div className="relative">
                                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none z-10">
                                                <Clock size={14} className="text-gray-400 group-focus-within:text-brand-primary transition-colors" />
                                            </div>
                                            <DatePicker
                                                selected={dlEndDate ? new Date(`${dlEndDate}T00:00:00`) : null}
                                                onChange={(date: Date | null) => setDlEndDate(date ? format(date, 'yyyy-MM-dd') : '')}
                                                className={`${inputBaseClasses} !rounded-xl pl-9 font-medium transition-all hover:border-brand-primary/50 cursor-pointer`}
                                                dateFormat="yyyy-MM-dd"
                                                placeholderText="Select end"
                                                renderCustomHeader={CustomInputHeader}
                                                calendarClassName="!bg-white dark:!bg-[#050505] !border-gray-200 dark:!border-gray-700 !font-sans !text-slate-900 dark:!text-slate-100 shadow-xl rounded-xl overflow-hidden"
                                                dayClassName={() => 'dark:text-slate-200 hover:!bg-brand-primary hover:!text-white rounded-full'}
                                                popperClassName="!z-50"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {isDownloading && (
                            <div className="bg-gradient-to-r from-indigo-50 to-blue-50 dark:from-indigo-900/15 dark:to-blue-900/10 rounded-xl p-4 border border-indigo-100 dark:border-indigo-800/30">
                                <div className="flex justify-between text-xs font-bold mb-2.5">
                                    <span className="text-indigo-600 dark:text-indigo-300 flex items-center gap-1.5">
                                        <span className="w-1.5 h-1.5 bg-indigo-500 rounded-full animate-pulse" />
                                        Downloading...
                                    </span>
                                    <span className="text-indigo-500 dark:text-indigo-400 font-mono">{downloadProgress}%</span>
                                </div>
                                <div className="h-2 bg-indigo-100 dark:bg-indigo-900/40 rounded-full overflow-hidden">
                                    <div
                                        className="h-full rounded-full bg-gradient-to-r from-brand-primary to-violet-500 transition-all duration-500 ease-out"
                                        style={{ width: `${downloadProgress}%` }}
                                    />
                                </div>
                            </div>
                        )}

                        {isConverting && (
                            <div className="bg-gradient-to-r from-purple-50 to-fuchsia-50 dark:from-purple-900/15 dark:to-fuchsia-900/10 rounded-xl p-4 border border-purple-100 dark:border-purple-800/30">
                                <div className="flex justify-center items-center gap-2 text-xs font-bold text-purple-600 dark:text-purple-300">
                                    <RefreshCw size={14} className="animate-spin" />
                                    Converting Data... Please Wait
                                </div>
                            </div>
                        )}

                        {downloadType === 'trades' && !isConverting && (
                            <div className="flex items-start gap-3 p-3.5 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-900/15 dark:to-orange-900/10 text-amber-700 dark:text-amber-300 rounded-xl text-xs border border-amber-100 dark:border-amber-800/30">
                                <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-900/40 shrink-0">
                                    <AlertCircle size={14} />
                                </div>
                                <p className="leading-relaxed pt-1">
                                    Trade data is massive. Downloading large ranges may take a while and consume significant validation time.
                                </p>
                            </div>
                        )}
                    </div>

                    {/* ───────── Footer ───────── */}
                    <div className={`${isPhoneMobileUI ? 'px-4 py-3' : 'px-6 py-4'} shrink-0 bg-gray-50/80 dark:bg-[#0a0f1a] border-t border-gray-200 dark:border-gray-700/40 flex justify-end gap-2.5`}>
                        <button
                            type="button"
                            onClick={onClose}
                            disabled={isDownloading || isConverting}
                            className="min-h-[40px] px-4 py-2 rounded-xl text-sm font-semibold text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 border border-gray-200 dark:border-gray-700/50 transition-all duration-200 disabled:opacity-40"
                        >
                            Cancel
                        </button>

                        {downloadType === 'convert' ? (
                            <button
                                type="button"
                                onClick={handleConvertData}
                                disabled={isConverting}
                                className="min-h-[40px] px-5 py-2 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 shadow-lg shadow-purple-500/25 transition-all duration-200 active:scale-[0.98] disabled:opacity-50 flex items-center gap-2"
                            >
                                {isConverting ? (
                                    <>
                                        <RefreshCw size={14} className="animate-spin" />
                                        Converting...
                                    </>
                                ) : (
                                    <>
                                        <ArrowRightLeft size={14} />
                                        Start Conversion
                                    </>
                                )}
                            </button>
                        ) : isDownloading ? (
                            <button
                                type="button"
                                onClick={handleStopDownload}
                                className="min-h-[40px] px-5 py-2 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 shadow-lg shadow-red-500/25 transition-all duration-200 active:scale-[0.98] flex items-center gap-2"
                            >
                                <X size={14} />
                                Stop Download
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={handleStartDownload}
                                className="min-h-[40px] px-5 py-2 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-brand-primary to-violet-600 hover:from-indigo-400 hover:to-violet-500 shadow-lg shadow-brand-primary/25 transition-all duration-200 active:scale-[0.98] flex items-center gap-2"
                            >
                                <Download size={14} />
                                Start Download
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
};

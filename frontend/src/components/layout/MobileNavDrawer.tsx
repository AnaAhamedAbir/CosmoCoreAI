import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    ChevronDown,
    Clock,
    LayoutGrid,
    List,
    LogOut,
    Moon,
    Search,
    Settings,
    Sparkles,
    Star,
    Sun,
    X,
} from 'lucide-react';
import { AppView } from '@/types';
import { getPathFromView } from '@/utils/routeUtils';
import { useMarketStore, type MarketType } from '@/store/marketStore';
import { useTheme } from '@/context/ThemeContext';

export interface MobileNavItemDef {
    view: AppView;
    icon: React.ReactNode;
    label: string;
}

export interface MobileNavCategoryDef {
    title: string;
    items: MobileNavItemDef[];
}

export interface MobileNavDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    currentView: AppView;
    categories: MobileNavCategoryDef[];
    userFullName: string;
    initials: string;
    tierLabel: string;
    isProOrAdmin: boolean;
    onNavigateView: (view: AppView) => void;
    onOpenAccount: () => void;
    onOpenSettings: () => void;
    onLogout: () => void;
}

const PINNED_STORAGE_KEY = 'cosmo_phone_pinned_views_v1';
const RECENT_STORAGE_KEY = 'cosmo_phone_recent_views_v1';
const LAYOUT_STORAGE_KEY = 'cosmo_phone_nav_layout_v1';

const DEFAULT_PINNED: AppView[] = [
    AppView.DASHBOARD,
    AppView.MARKET,
    AppView.ORDER_FLOW_HEATMAP,
    AppView.BACKTESTER,
];

const MARKET_TABS: Array<{ id: MarketType; label: string; short: string }> = [
    { id: 'crypto', label: 'Crypto', short: 'Crypto' },
    { id: 'forex', label: 'Forex', short: 'Forex' },
    { id: 'stocks', label: 'Stocks', short: 'Stocks' },
    { id: 'commodities', label: 'Commodities', short: 'Cmdty' },
];

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({
    isOpen,
    onClose,
    currentView,
    categories,
    userFullName,
    initials,
    tierLabel,
    isProOrAdmin,
    onNavigateView,
    onOpenAccount,
    onOpenSettings,
    onLogout,
}) => {
    const { activeMarket, setActiveMarket } = useMarketStore();
    const { theme, toggleTheme } = useTheme();

    const [query, setQuery] = useState('');
    const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
    const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
    const [layoutMode, setLayoutMode] = useState<'list' | 'grid'>(() => {
        try {
            const saved = localStorage.getItem(LAYOUT_STORAGE_KEY);
            return saved === 'grid' ? 'grid' : 'list';
        } catch {
            return 'list';
        }
    });

    const [pinnedViews, setPinnedViews] = useState<AppView[]>(() => {
        try {
            const raw = localStorage.getItem(PINNED_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) return parsed as AppView[];
            }
        } catch {
            // fallback to defaults
        }
        return DEFAULT_PINNED;
    });

    const [recentViews, setRecentViews] = useState<AppView[]>(() => {
        try {
            const raw = localStorage.getItem(RECENT_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) return parsed as AppView[];
            }
        } catch {
            // ignore
        }
        return [];
    });

    // Swipe-left-to-close gesture state (zero lag finger tracking)
    const [dragOffsetX, setDragOffsetX] = useState(0);
    const [isSwiping, setIsSwiping] = useState(false);
    const touchStartRef = useRef<{
        x: number;
        y: number;
        time: number;
        locked: 'h' | 'v' | null;
        ignore: boolean;
    }>({
        x: 0,
        y: 0,
        time: 0,
        locked: null,
        ignore: false,
    });

    // Track recently visited views automatically
    useEffect(() => {
        if (!currentView) return;
        setRecentViews((prev) => {
            const next = [currentView, ...prev.filter((v) => v !== currentView)].slice(0, 6);
            try {
                localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
            } catch {
                // ignore storage errors
            }
            return next;
        });
    }, [currentView]);

    // Reset filter/search cleanly when market switches or drawer closes
    useEffect(() => {
        setSelectedCategory('ALL');
    }, [activeMarket]);

    useEffect(() => {
        if (!isOpen) {
            setQuery('');
            setDragOffsetX(0);
            setIsSwiping(false);
            return;
        }
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    // Map all available items in current market for fast pin/recent lookup
    const itemMap = useMemo(() => {
        const map = new Map<AppView, MobileNavItemDef>();
        for (const cat of categories) {
            for (const item of cat.items) {
                map.set(item.view, item);
            }
        }
        return map;
    }, [categories]);

    const pinnedItems = useMemo(() => {
        return pinnedViews
            .map((v) => itemMap.get(v))
            .filter((x): x is MobileNavItemDef => Boolean(x));
    }, [pinnedViews, itemMap]);

    const recentItems = useMemo(() => {
        const pinnedSet = new Set(pinnedItems.map((p) => p.view));
        return recentViews
            .filter((v) => v !== currentView && !pinnedSet.has(v))
            .map((v) => itemMap.get(v))
            .filter((x): x is MobileNavItemDef => Boolean(x))
            .slice(0, 4);
    }, [recentViews, currentView, pinnedItems, itemMap]);

    const filteredCategories = useMemo(() => {
        const q = query.trim().toLowerCase();
        return categories
            .filter((cat) => selectedCategory === 'ALL' || cat.title === selectedCategory)
            .map((cat) => ({
                ...cat,
                items: q
                    ? cat.items.filter(
                          (item) =>
                              item.label.toLowerCase().includes(q) ||
                              cat.title.toLowerCase().includes(q)
                      )
                    : cat.items,
            }))
            .filter((cat) => cat.items.length > 0);
    }, [categories, selectedCategory, query]);

    const totalModuleCount = useMemo(
        () => categories.reduce((sum, c) => sum + c.items.length, 0),
        [categories]
    );

    const togglePin = (view: AppView, e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setPinnedViews((prev) => {
            const exists = prev.includes(view);
            const next = exists ? prev.filter((v) => v !== view) : [view, ...prev].slice(0, 8);
            try {
                localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next));
            } catch {
                // ignore
            }
            return next;
        });
    };

    const toggleLayoutMode = () => {
        setLayoutMode((prev) => {
            const next = prev === 'list' ? 'grid' : 'list';
            try {
                localStorage.setItem(LAYOUT_STORAGE_KEY, next);
            } catch {
                // ignore
            }
            return next;
        });
    };

    const toggleSectionCollapse = (title: string) => {
        setCollapsedSections((prev) => ({ ...prev, [title]: !prev[title] }));
    };

    const handleSelectView = (view: AppView) => {
        onNavigateView(view);
        onClose();
    };

    // Touch swipe-left-to-close handlers (ignores touches inside horizontal scroll strips)
    const handleTouchStart = (e: React.TouchEvent) => {
        const touch = e.touches[0];
        if (!touch) return;
        const target = e.target as HTMLElement | null;
        const inHorizontalStrip = Boolean(target?.closest?.('[data-nav-hscroll="true"]'));
        touchStartRef.current = {
            x: touch.clientX,
            y: touch.clientY,
            time: Date.now(),
            locked: null,
            ignore: inHorizontalStrip,
        };
    };

    const handleTouchMove = (e: React.TouchEvent) => {
        if (touchStartRef.current.ignore) return;
        const touch = e.touches[0];
        if (!touch) return;
        const dx = touch.clientX - touchStartRef.current.x;
        const dy = touch.clientY - touchStartRef.current.y;

        if (!touchStartRef.current.locked) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            touchStartRef.current.locked = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
        }

        if (touchStartRef.current.locked === 'h' && dx < 0) {
            setIsSwiping(true);
            setDragOffsetX(Math.max(-320, dx));
        }
    };

    const handleTouchEnd = () => {
        if (!isSwiping) {
            touchStartRef.current.locked = null;
            return;
        }
        const elapsed = Math.max(1, Date.now() - touchStartRef.current.time);
        const velocity = Math.abs(dragOffsetX) / elapsed; // px/ms
        const shouldClose = dragOffsetX < -76 || (dragOffsetX < -32 && velocity > 0.45);

        setIsSwiping(false);
        setDragOffsetX(0);
        touchStartRef.current.locked = null;

        if (shouldClose) {
            onClose();
        }
    };

    if (typeof document === 'undefined') return null;

    const isSearching = query.trim().length > 0;
    const backdropOpacity = isOpen
        ? Math.max(0.15, 1 + dragOffsetX / 310)
        : 0;

    return createPortal(
        <>
            {/* Frosted-Glass Scrim Backdrop */}
            <div
                onClick={onClose}
                style={{ opacity: backdropOpacity }}
                className={`fixed inset-0 z-[99960] bg-slate-950/65 cosmo-phone-glass-backdrop ${
                    isSwiping ? '' : 'transition-opacity duration-[260ms] ease-out'
                } ${isOpen ? 'pointer-events-auto' : 'pointer-events-none'}`}
                aria-hidden={!isOpen}
            />

            {/* World-Class Frosted-Glass Slide-Over Navigation Drawer */}
            <aside
                aria-label="Mobile navigation menu"
                aria-hidden={!isOpen}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onTouchCancel={handleTouchEnd}
                style={{
                    transform: isOpen
                        ? `translate3d(${dragOffsetX}px, 0, 0)`
                        : 'translate3d(calc(-100% - 24px), 0, 0)',
                }}
                className={`fixed top-0 left-0 h-[var(--app-height,100dvh)] max-h-[var(--app-height,100dvh)] w-[312px] max-w-[88vw] z-[99965] rounded-r-3xl border-r border-slate-200/80 dark:border-white/15 bg-white/95 dark:bg-[#070B14]/95 cosmo-phone-glass-sheet shadow-2xl flex flex-col overflow-hidden cosmo-gpu-drawer select-none ${
                    isSwiping
                        ? ''
                        : 'transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
                } ${isOpen ? 'pointer-events-auto' : 'pointer-events-none'}`}
            >
                {/* Top SaaS Gradient Hairline */}
                <div className="h-[2px] w-full bg-gradient-to-r from-cyan-400 via-indigo-500 to-emerald-400 shrink-0" />

                {/* ── 1. ULTRA-COMPACT BRAND HEADER (Saves ~130px vertical space!) ── */}
                <div className="shrink-0 px-3.5 pt-3 pb-2.5 space-y-2.5 border-b border-slate-200/80 dark:border-white/10">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/15 to-indigo-500/20 border border-cyan-500/30 flex items-center justify-center shrink-0">
                                <img
                                    src="/logo.png"
                                    alt="CosmoQuantAI"
                                    className="w-7 h-7 object-contain"
                                />
                                <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#070B14]" />
                            </div>
                            <div className="min-w-0 leading-tight">
                                <div className="flex items-center gap-1.5">
                                    <span className="font-black text-[15px] tracking-tight text-slate-900 dark:text-white truncate">
                                        CosmoQuantAI
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded-md text-[8.5px] font-mono font-black uppercase bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/30 shrink-0">
                                        {isProOrAdmin ? 'PRO' : 'FREE'}
                                    </span>
                                </div>
                                <span className="block text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                                    {totalModuleCount} modules • Swipe left to close
                                </span>
                            </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                            {/* List / 2-Col Grid Mode Switch */}
                            <button
                                type="button"
                                onClick={toggleLayoutMode}
                                aria-label={
                                    layoutMode === 'list'
                                        ? 'Switch to grid view'
                                        : 'Switch to list view'
                                }
                                title={layoutMode === 'list' ? 'Grid View' : 'List View'}
                                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 active:scale-95"
                            >
                                {layoutMode === 'list' ? (
                                    <LayoutGrid className="w-3.5 h-3.5" />
                                ) : (
                                    <List className="w-3.5 h-3.5" />
                                )}
                            </button>

                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Close navigation menu"
                                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 active:scale-95"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    {/* 1-Tap Market Desk Switcher */}
                    <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#050811] border border-slate-200/80 dark:border-white/10">
                        {MARKET_TABS.map((m) => {
                            const active = activeMarket === m.id;
                            return (
                                <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => setActiveMarket(m.id)}
                                    className={`py-1.5 rounded-lg text-[10px] font-mono font-black uppercase tracking-tight transition-all ${
                                        active
                                            ? 'bg-white dark:bg-cyan-500 text-slate-900 dark:text-slate-950 shadow-sm'
                                            : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                >
                                    {m.short}
                                </button>
                            );
                        })}
                    </div>

                    {/* Command Search Input */}
                    <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                        <input
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            placeholder="Search modules, bots, tools..."
                            className="w-full h-9 pl-8 pr-8 rounded-xl text-xs bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-cyan-500/60"
                        />
                        {query && (
                            <button
                                type="button"
                                onClick={() => setQuery('')}
                                aria-label="Clear search"
                                className="absolute right-2 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        )}
                    </div>

                    {/* Category Filter Pills (shown when market has multiple categories) */}
                    {categories.length > 1 && (
                        <div
                            data-nav-hscroll="true"
                            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
                        >
                            <button
                                type="button"
                                onClick={() => setSelectedCategory('ALL')}
                                className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-mono font-black uppercase border transition-colors ${
                                    selectedCategory === 'ALL'
                                        ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                                }`}
                            >
                                All ({totalModuleCount})
                            </button>
                            {categories.map((cat) => {
                                const active = selectedCategory === cat.title;
                                return (
                                    <button
                                        key={cat.title}
                                        type="button"
                                        onClick={() => setSelectedCategory(cat.title)}
                                        className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors ${
                                            active
                                                ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300'
                                                : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400'
                                        }`}
                                    >
                                        {cat.title}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* ── 2. SCROLLABLE QUICK ACCESS + MODULE DIRECTORY ── */}
                <nav className="flex-1 min-h-0 overflow-y-auto touch-pan-y overscroll-y-contain px-3 py-3 space-y-4 custom-scrollbar">
                    {/* Quick Access: Pinned Favorites (hidden while searching or filtering single category) */}
                    {!isSearching && selectedCategory === 'ALL' && pinnedItems.length > 0 && (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between px-1">
                                <span className="text-[10px] font-mono font-black uppercase tracking-[0.14em] text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                    <Star className="w-3 h-3 fill-current" />
                                    Pinned Shortcuts
                                </span>
                                <span className="text-[9px] font-mono text-slate-400">
                                    Tap ★ to customize
                                </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                                {pinnedItems.map((item) => {
                                    const active = currentView === item.view;
                                    return (
                                        <button
                                            key={`pin-${item.view}`}
                                            type="button"
                                            onClick={() => handleSelectView(item.view)}
                                            className={`group relative flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-all active:scale-[0.98] ${
                                                active
                                                    ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-200 shadow-sm'
                                                    : 'bg-slate-50/90 dark:bg-[#0B1120] border-slate-200/80 dark:border-white/10 text-slate-800 dark:text-slate-200'
                                            }`}
                                        >
                                            <span
                                                className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5 ${
                                                    active
                                                        ? 'bg-cyan-500/20 text-cyan-500'
                                                        : 'bg-white dark:bg-white/5 text-slate-500 dark:text-slate-400'
                                                }`}
                                            >
                                                {item.icon}
                                            </span>
                                            <span className="text-[11.5px] font-bold truncate flex-1">
                                                {item.label}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Recently Visited Strip */}
                    {!isSearching && selectedCategory === 'ALL' && recentItems.length > 0 && (
                        <div className="space-y-1.5">
                            <span className="px-1 text-[10px] font-mono font-black uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                Recently Visited
                            </span>
                            <div
                                data-nav-hscroll="true"
                                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
                            >
                                {recentItems.map((item) => (
                                    <button
                                        key={`rec-${item.view}`}
                                        type="button"
                                        onClick={() => handleSelectView(item.view)}
                                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100/90 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 text-[11px] font-semibold text-slate-700 dark:text-slate-200 active:scale-95"
                                    >
                                        <span className="[&>svg]:w-3 [&>svg]:h-3 text-cyan-500">
                                            {item.icon}
                                        </span>
                                        <span>{item.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Categorized Module Directory */}
                    {filteredCategories.length === 0 ? (
                        <div className="py-10 text-center space-y-2">
                            <div className="w-10 h-10 mx-auto rounded-2xl bg-slate-100 dark:bg-white/5 flex items-center justify-center text-slate-400">
                                <Sparkles className="w-5 h-5" />
                            </div>
                            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                No modules match &ldquo;{query}&rdquo;
                            </p>
                            <button
                                type="button"
                                onClick={() => {
                                    setQuery('');
                                    setSelectedCategory('ALL');
                                }}
                                className="text-[11px] font-mono font-bold text-cyan-600 dark:text-cyan-400"
                            >
                                Reset Filter
                            </button>
                        </div>
                    ) : (
                        filteredCategories.map((cat) => {
                            const isCollapsed = !isSearching && Boolean(collapsedSections[cat.title]);
                            return (
                                <div key={cat.title} className="space-y-1.5">
                                    <button
                                        type="button"
                                        onClick={() => toggleSectionCollapse(cat.title)}
                                        className="w-full flex items-center justify-between px-1.5 py-1 rounded-lg hover:bg-slate-100/70 dark:hover:bg-white/[0.03] transition-colors"
                                    >
                                        <span className="text-[10px] font-mono font-black uppercase tracking-[0.15em] text-slate-500 dark:text-slate-400">
                                            {cat.title}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            <span className="px-1.5 py-0.2 rounded-md bg-slate-100 dark:bg-white/5 text-[9.5px] font-mono font-bold text-slate-500 dark:text-slate-400">
                                                {cat.items.length}
                                            </span>
                                            <ChevronDown
                                                className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                                                    isCollapsed ? '-rotate-90' : ''
                                                }`}
                                            />
                                        </div>
                                    </button>

                                    {!isCollapsed &&
                                        (layoutMode === 'grid' ? (
                                            <div className="grid grid-cols-2 gap-1.5">
                                                {cat.items.map((item) => {
                                                    const active = currentView === item.view;
                                                    const isPinned = pinnedViews.includes(item.view);
                                                    return (
                                                        <div
                                                            key={item.view}
                                                            role="button"
                                                            tabIndex={0}
                                                            onClick={() =>
                                                                handleSelectView(item.view)
                                                            }
                                                            onKeyDown={(e) => {
                                                                if (
                                                                    e.key === 'Enter' ||
                                                                    e.key === ' '
                                                                ) {
                                                                    e.preventDefault();
                                                                    handleSelectView(item.view);
                                                                }
                                                            }}
                                                            className={`relative p-2.5 rounded-2xl border flex flex-col gap-2 transition-all active:scale-[0.98] cursor-pointer ${
                                                                active
                                                                    ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-cyan-200 shadow-sm'
                                                                    : 'bg-slate-50/80 dark:bg-[#0B1120] border-slate-200/80 dark:border-white/10 text-slate-800 dark:text-slate-200'
                                                            }`}
                                                        >
                                                            <div className="flex items-center justify-between">
                                                                <span
                                                                    className={`w-8 h-8 rounded-xl flex items-center justify-center [&>svg]:w-4 [&>svg]:h-4 ${
                                                                        active
                                                                            ? 'bg-cyan-500/20 text-cyan-500'
                                                                            : 'bg-white dark:bg-white/5 text-slate-500 dark:text-slate-400'
                                                                    }`}
                                                                >
                                                                    {item.icon}
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={(e) =>
                                                                        togglePin(item.view, e)
                                                                    }
                                                                    aria-label={
                                                                        isPinned
                                                                            ? `Unpin ${item.label}`
                                                                            : `Pin ${item.label}`
                                                                    }
                                                                    className={`p-1 rounded-lg ${
                                                                        isPinned
                                                                            ? 'text-amber-400'
                                                                            : 'text-slate-300 dark:text-slate-600'
                                                                    }`}
                                                                >
                                                                    <Star
                                                                        className={`w-3.5 h-3.5 ${
                                                                            isPinned
                                                                                ? 'fill-current'
                                                                                : ''
                                                                        }`}
                                                                    />
                                                                </button>
                                                            </div>
                                                            <span className="text-[11.5px] font-bold leading-tight truncate">
                                                                {item.label}
                                                            </span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            <div className="space-y-1">
                                                {cat.items.map((item) => {
                                                    const active = currentView === item.view;
                                                    const isPinned = pinnedViews.includes(item.view);
                                                    return (
                                                        <div
                                                            key={item.view}
                                                            className={`relative flex items-center rounded-xl border transition-all ${
                                                                active
                                                                    ? 'bg-gradient-to-r from-cyan-500/15 via-cyan-500/8 to-transparent border-cyan-500/35 text-cyan-700 dark:text-cyan-200 shadow-sm'
                                                                    : 'border-transparent hover:bg-slate-100/80 dark:hover:bg-white/[0.04] text-slate-700 dark:text-slate-300'
                                                            }`}
                                                        >
                                                            {active && (
                                                                <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-cyan-400" />
                                                            )}
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    handleSelectView(item.view)
                                                                }
                                                                data-path={getPathFromView(
                                                                    item.view
                                                                )}
                                                                className="flex-1 min-w-0 flex items-center gap-2.5 pl-2.5 pr-1 py-2 text-left active:scale-[0.99]"
                                                            >
                                                                <span
                                                                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 [&>svg]:w-4 [&>svg]:h-4 ${
                                                                        active
                                                                            ? 'bg-cyan-500/20 text-cyan-500'
                                                                            : 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400'
                                                                    }`}
                                                                >
                                                                    {item.icon}
                                                                </span>
                                                                <span className="text-[12.5px] font-semibold truncate">
                                                                    {item.label}
                                                                </span>
                                                                {active && (
                                                                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0 ml-auto mr-1" />
                                                                )}
                                                            </button>

                                                            <button
                                                                type="button"
                                                                onClick={(e) =>
                                                                    togglePin(item.view, e)
                                                                }
                                                                aria-label={
                                                                    isPinned
                                                                        ? `Unpin ${item.label}`
                                                                        : `Pin ${item.label}`
                                                                }
                                                                className={`p-2 mr-0.5 rounded-lg shrink-0 ${
                                                                    isPinned
                                                                        ? 'text-amber-400'
                                                                        : 'text-slate-300 dark:text-slate-700 hover:text-amber-400'
                                                                }`}
                                                            >
                                                                <Star
                                                                    className={`w-3.5 h-3.5 ${
                                                                        isPinned
                                                                            ? 'fill-current'
                                                                            : ''
                                                                    }`}
                                                                />
                                                            </button>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ))}
                                </div>
                            );
                        })
                    )}
                </nav>

                {/* ── 3. STICKY THUMB-ZONE PRO SAAS FOOTER ── */}
                <div className="shrink-0 px-3 pt-2.5 pb-[max(10px,env(safe-area-inset-bottom))] border-t border-slate-200/80 dark:border-white/10 bg-slate-50/90 dark:bg-[#050810]/95 space-y-2">
                    <div className="flex items-center gap-1.5">
                        {/* Account Identity Card */}
                        <button
                            type="button"
                            data-profile-trigger="true"
                            onClick={onOpenAccount}
                            className="flex-1 min-w-0 flex items-center gap-2.5 p-2 rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 active:scale-[0.98] text-left"
                        >
                            <div className="relative shrink-0">
                                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-indigo-600 text-white flex items-center justify-center font-black text-[11px] shadow-sm">
                                    {initials}
                                </div>
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-400 border-2 border-white dark:border-[#0B1120] rounded-full" />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-xs font-black text-slate-900 dark:text-white truncate leading-tight">
                                    {userFullName || 'Quant Trader'}
                                </p>
                                <p className="text-[9.5px] font-mono text-cyan-600 dark:text-cyan-400 truncate mt-0.5">
                                    {tierLabel}
                                </p>
                            </div>
                        </button>

                        {/* Quick Theme Toggle */}
                        <button
                            type="button"
                            onClick={(e) => toggleTheme(e)}
                            aria-label="Toggle dark or light theme"
                            title="Switch Theme"
                            className="w-10 h-11 rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-amber-300 active:scale-95 shrink-0"
                        >
                            {theme === 'dark' ? (
                                <Sun className="w-4 h-4" />
                            ) : (
                                <Moon className="w-4 h-4" />
                            )}
                        </button>

                        {/* Quick Settings */}
                        <button
                            type="button"
                            onClick={() => {
                                onOpenSettings();
                                onClose();
                            }}
                            aria-label="Open Settings"
                            title="Settings"
                            className="w-10 h-11 rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-slate-300 active:scale-95 shrink-0"
                        >
                            <Settings className="w-4 h-4" />
                        </button>

                        {/* Quick Logout */}
                        <button
                            type="button"
                            onClick={() => {
                                onClose();
                                onLogout();
                            }}
                            aria-label="Sign out"
                            title="Sign Out"
                            className="w-10 h-11 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center justify-center text-rose-500 active:scale-95 shrink-0"
                        >
                            <LogOut className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            </aside>
        </>,
        document.body
    );
};

export default MobileNavDrawer;

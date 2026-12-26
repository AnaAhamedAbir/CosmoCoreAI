import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    Menu,
    X,
    Monitor,
    Smartphone,
    Search,
    ArrowUpRight,
    Github,
    MessageSquare,
    Globe,
    Calendar,
    Compass,
    ChevronDown,
    Radar,
    BrainCircuit,
    TrendingUp,
    LineChart,
    Flame,
    Sparkles,
    Bot,
    Terminal,
} from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { setPhoneViewMode, isThermalGuardActive } from '@/utils/deviceProfile';
import HomePage, { CosmicStarBackground } from './HomePage';
import { PLATFORM_MODULES, PlatformModuleId } from './landing/landingData';
import type { LegalDocType } from './LegalPage';
import type { BriefingTopic } from './PublicBriefingModal';

const ServicesPage = React.lazy(() => import('./ServicesPage'));
const PricingPage = React.lazy(() => import('./PricingPage'));
const BlogPage = React.lazy(() => import('./BlogPage'));
const PortfolioPage = React.lazy(() => import('./PortfolioPage'));
const LegalPage = React.lazy(() => import('./LegalPage'));
const PublicBriefingModal = React.lazy(() => import('./PublicBriefingModal'));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VIEW_TO_PATH: Record<PublicView, string> = {
    Home: '/',
    Services: '/services',
    Portfolio: '/portfolio',
    Pricing: '/pricing',
    Blog: '/blog',
    Legal: '/legal',
};

const getPublicViewFromPath = (pathname: string): PublicView => {
    const clean = pathname.toLowerCase().replace(/\/+$/, '') || '/';
    switch (clean) {
        case '/services':
            return 'Services';
        case '/portfolio':
            return 'Portfolio';
        case '/pricing':
            return 'Pricing';
        case '/blog':
            return 'Blog';
        case '/legal':
            return 'Legal';
        default:
            return 'Home';
    }
};

export type PublicView = 'Home' | 'Services' | 'Pricing' | 'Portfolio' | 'Blog' | 'Legal';

interface PublicWebsiteProps {
    onLogin: () => void;
    onSignUp: () => void;
}

interface QuickJumpItem {
    id: string;
    label: string;
    category: string;
    view: PublicView;
    symbol?: string;
    sectionId?: string;
    moduleId?: PlatformModuleId;
    keywords: string;
}

const NAV_MODULE_ICONS: Record<PlatformModuleId, React.ReactNode> = {
    wallhunter: <Radar className="w-4 h-4 text-cyan-400" />,
    'ml-studio': <BrainCircuit className="w-4 h-4 text-violet-400" />,
    'sentiment-ai': <TrendingUp className="w-4 h-4 text-[#089981]" />,
    backtester: <LineChart className="w-4 h-4 text-[#5B8DEF]" />,
    'liquidation-map': <Flame className="w-4 h-4 text-amber-400" />,
    'ai-builder': <Sparkles className="w-4 h-4 text-cyan-300" />,
    bots: <Bot className="w-4 h-4 text-emerald-400" />,
    'manual-api': <Terminal className="w-4 h-4 text-rose-400" />,
};

const QUICK_JUMP_ITEMS: QuickJumpItem[] = [
    { id: 'wallhunter', label: 'WallHunter Bot & OrderFlow Heatmap', category: 'Module', view: 'Home', moduleId: 'wallhunter', keywords: 'wallhunter bot whale trap orderbook liquidity heatmap' },
    { id: 'ml-studio', label: 'ML Trading Studio (AutoML + SHAP)', category: 'Module', view: 'Home', moduleId: 'ml-studio', keywords: 'ml trading studio xgboost shap random forest automl forex crypto' },
    { id: 'sentiment-ai', label: 'Sentiment AI & Smart Money Divergence', category: 'Module', view: 'Home', moduleId: 'sentiment-ai', keywords: 'sentiment ai nlp fear greed divergence news' },
    { id: 'backtester', label: 'Quant Backtester & Simulator', category: 'Module', view: 'Home', moduleId: 'backtester', keywords: 'backtester simulation equity curve sharpe drawdown' },
    { id: 'liquidation-map', label: 'Liquidation Map (Standard & GodMode)', category: 'Module', view: 'Home', moduleId: 'liquidation-map', keywords: 'liquidation map godmode pools funding oi leverage' },
    { id: 'ai-builder', label: 'AI Strategy Builder & Foundry Sandbox', category: 'Module', view: 'Home', moduleId: 'ai-builder', keywords: 'ai strategy builder foundry prompt python pinescript visual' },
    { id: 'bots', label: 'Automated Cloud Bots (Grid, Arb, Forex)', category: 'Module', view: 'Home', moduleId: 'bots', keywords: 'bot lab automated grid arbitrage lead lag forex smart chase' },
    { id: 'manual-api', label: 'Manual API Trading Terminal', category: 'Module', view: 'Home', moduleId: 'manual-api', keywords: 'manual api trading terminal smart order form binance bybit okx' },
    { id: 'pricing', label: 'Pricing & Plan Specifications', category: 'Billing', view: 'Pricing', keywords: 'pricing pro free enterprise bdt usd' },
    { id: 'portfolio', label: 'Case Studies & Architecture', category: 'Proof', view: 'Portfolio', keywords: 'portfolio case study systems backtest' },
    { id: 'blog', label: 'Quant Research Blog', category: 'Research', view: 'Blog', keywords: 'blog research tutorial volatility' },
    { id: 'btc', label: 'BTC/USDT Live Terminal Chart', category: 'Market', view: 'Home', symbol: 'BINANCE:BTCUSDT', sectionId: 'homepage_chart_card', keywords: 'btc bitcoin chart usdt' },
    { id: 'eth', label: 'ETH/USDT Live Terminal Chart', category: 'Market', view: 'Home', symbol: 'BINANCE:ETHUSDT', sectionId: 'homepage_chart_card', keywords: 'eth ethereum chart usdt' },
    { id: 'sol', label: 'SOL/USDT Live Terminal Chart', category: 'Market', view: 'Home', symbol: 'BINANCE:SOLUSDT', sectionId: 'homepage_chart_card', keywords: 'sol solana chart usdt' },
    { id: 'eurusd', label: 'EUR/USD Live Forex Chart', category: 'Market', view: 'Home', symbol: 'FX:EURUSD', sectionId: 'homepage_chart_card', keywords: 'eurusd forex fx euro dollar' },
    { id: 'xauusd', label: 'XAU/USD Gold Spot Chart', category: 'Market', view: 'Home', symbol: 'OANDA:XAUUSD', sectionId: 'homepage_chart_card', keywords: 'xauusd gold commodity' },
];

const PublicBrandLogo: React.FC<{ mobile?: boolean; thermalGuard?: boolean }> = ({
    mobile = false,
    thermalGuard = false,
}) => (
    <div className={`flex flex-row items-center select-none ${mobile ? 'gap-2' : 'gap-2.5'}`}>
        <img
            src="/logo-nav.webp"
            alt="CosmoQuantAI"
            decoding="async"
            fetchPriority="high"
            className={`${mobile ? 'h-9' : 'h-10 md:h-11'} w-auto object-contain shrink-0 ${thermalGuard ? '' : 'drop-shadow-[0_0_12px_rgba(41,98,255,0.45)]'}`}
        />
        <span className={`font-extrabold text-white tracking-tight whitespace-nowrap ${mobile ? 'text-base' : 'text-lg md:text-xl'}`}>
            CosmoQuantAI
        </span>
    </div>
);

const NavLink: React.FC<{
    children: React.ReactNode;
    onClick: () => void;
    isActive: boolean;
}> = ({ children, onClick, isActive }) => (
    <button
        type="button"
        onClick={onClick}
        className={`relative px-4 py-2 text-sm font-medium transition-all duration-300 group ${isActive
            ? 'text-cyan-400'
            : 'text-slate-400 hover:text-white'
            }`}
    >
        {isActive && (
            <span className="absolute inset-0 bg-cyan-500/10 rounded-lg border border-cyan-500/30 shadow-[0_0_15px_rgba(6,182,212,0.15)]" />
        )}
        <span className="relative z-10">{children}</span>
        <span className={`absolute bottom-0 left-1/2 -translate-x-1/2 h-px bg-gradient-to-r from-transparent via-cyan-400 to-transparent transition-all duration-300 ${isActive ? 'w-full' : 'w-0 group-hover:w-2/3'}`} />
    </button>
);

const PublicHeader: React.FC<{
    onLogin: () => void;
    onSignUp: () => void;
    currentView: PublicView;
    onNavigate: (view: PublicView, symbol?: string, sectionId?: string, moduleId?: PlatformModuleId) => void;
}> = ({ onLogin, onSignUp, currentView, onNavigate }) => {
    const navItems: PublicView[] = ['Services', 'Portfolio', 'Pricing', 'Blog'];
    const mobileNavItems: PublicView[] = ['Home', 'Services', 'Portfolio', 'Pricing', 'Blog'];
    const [scrolled, setScrolled] = useState(false);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isPlatformMenuOpen, setIsPlatformMenuOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const searchRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const platformMenuRef = useRef<HTMLDivElement>(null);
    const headerRef = useRef<HTMLElement>(null);

    const deviceProfile = useDeviceProfile();
    const isPhoneMobileUI = deviceProfile.isPhoneMobileUI;
    const thermalGuard = isThermalGuardActive();

    useEffect(() => {
        const handleScroll = () => setScrolled(window.scrollY > 20);
        window.addEventListener('scroll', handleScroll, { passive: true });
        return () => window.removeEventListener('scroll', handleScroll);
    }, []);

    useEffect(() => {
        const onDocClick = (e: MouseEvent) => {
            const target = e.target as Node;
            if (searchRef.current && !searchRef.current.contains(target)) {
                setIsSearchOpen(false);
            }
            if (platformMenuRef.current && !platformMenuRef.current.contains(target)) {
                setIsPlatformMenuOpen(false);
            }
            if (headerRef.current && !headerRef.current.contains(target)) {
                setIsMobileMenuOpen(false);
            }
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setIsSearchOpen(true);
                setIsPlatformMenuOpen(false);
                searchInputRef.current?.focus();
            } else if (e.key === 'Escape') {
                setIsSearchOpen(false);
                setIsPlatformMenuOpen(false);
                setIsMobileMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', onDocClick);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onDocClick);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, []);

    const searchResults = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return QUICK_JUMP_ITEMS.slice(0, 8);
        return QUICK_JUMP_ITEMS.filter(
            (item) =>
                item.label.toLowerCase().includes(q) ||
                item.category.toLowerCase().includes(q) ||
                item.keywords.toLowerCase().includes(q)
        );
    }, [searchQuery]);

    const handleSelectQuickJump = (item: QuickJumpItem) => {
        setIsSearchOpen(false);
        setSearchQuery('');
        setIsMobileMenuOpen(false);
        onNavigate(item.view, item.symbol, item.sectionId, item.moduleId);
    };

    const navBgClass = scrolled
        ? (thermalGuard
            ? 'bg-[#070B14]/95 border-white/15 shadow-[0_12px_40px_rgba(0,0,0,0.6)]'
            : 'bg-[#070B14]/85 backdrop-blur-xl border-white/15 shadow-[0_12px_40px_rgba(0,0,0,0.55)]')
        : (thermalGuard
            ? 'bg-[#070B14]/90 border-white/10 shadow-lg'
            : 'bg-[#070B14]/55 backdrop-blur-md border-white/10 shadow-lg');

    return (
        <header ref={headerRef} className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 flex flex-col items-center ${isPhoneMobileUI ? 'pt-2 px-2.5' : 'pt-2.5 px-4'} pointer-events-none`}>
            <nav className={`pointer-events-auto w-full ${isPhoneMobileUI ? 'max-w-full py-1.5 px-3 rounded-xl' : 'max-w-[96%] 2xl:max-w-[1440px] py-2 px-5 rounded-full'} transition-all duration-300 border flex items-center justify-between gap-2 ${navBgClass}`}>

                {/* Left: Logo + Platform Mega-Dropdown + Nav */}
                <div className="flex items-center gap-2.5 lg:gap-5 min-w-0">
                    <button
                        type="button"
                        onClick={() => setIsMobileMenuOpen((prev) => !prev)}
                        aria-label="Toggle public navigation"
                        aria-expanded={isMobileMenuOpen}
                        className={`${isPhoneMobileUI ? 'flex' : 'flex md:hidden'} w-8 h-8 rounded-lg bg-white/5 border border-white/10 items-center justify-center text-slate-200 shrink-0 active:scale-95`}
                    >
                        {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
                    </button>
                    <button
                        type="button"
                        onClick={() => { onNavigate('Home'); setIsMobileMenuOpen(false); setIsPlatformMenuOpen(false); }}
                        className="transform hover:scale-[1.02] transition-transform min-w-0"
                    >
                        <PublicBrandLogo mobile={isPhoneMobileUI} thermalGuard={thermalGuard} />
                    </button>

                    <div className={`${isPhoneMobileUI ? 'hidden' : 'hidden md:flex'} items-center gap-0.5`}>
                        {/* TradingView-Style Platform 8-Module Dropdown */}
                        <div ref={platformMenuRef} className="relative">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsPlatformMenuOpen((prev) => !prev);
                                    setIsSearchOpen(false);
                                }}
                                aria-expanded={isPlatformMenuOpen}
                                className={`inline-flex items-center gap-1 px-3.5 py-2 text-sm font-medium rounded-full transition-colors ${
                                    isPlatformMenuOpen
                                        ? 'bg-white/10 text-white'
                                        : 'text-slate-300 hover:text-white hover:bg-white/5'
                                }`}
                            >
                                <span>Platform</span>
                                <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isPlatformMenuOpen ? 'rotate-180 text-cyan-400' : 'text-slate-400'}`} />
                            </button>

                            {isPlatformMenuOpen && (
                                <div className={`absolute left-0 mt-3 w-[560px] rounded-2xl bg-[#0B101B]/95 ${thermalGuard ? 'shadow-xl' : 'backdrop-blur-xl shadow-[0_24px_65px_rgba(0,0,0,0.85)]'} border border-white/15 p-3 z-50`}>
                                    <div className="px-2.5 py-1.5 mb-2 flex items-center justify-between border-b border-white/10">
                                        <span className="text-[10px] font-mono font-bold uppercase tracking-[0.18em] text-cyan-400">
                                            8 Institutional Modules
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setIsPlatformMenuOpen(false);
                                                onNavigate('Home', undefined, 'homepage_chart_card');
                                            }}
                                            className="text-[11px] font-mono text-slate-400 hover:text-white transition-colors"
                                        >
                                            Market Summary →
                                        </button>
                                    </div>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {PLATFORM_MODULES.map((mod) => (
                                            <button
                                                key={mod.id}
                                                type="button"
                                                onClick={() => {
                                                    setIsPlatformMenuOpen(false);
                                                    onNavigate('Home', undefined, 'platform-hub', mod.id);
                                                }}
                                                className="flex items-start gap-2.5 p-2.5 rounded-xl hover:bg-white/[0.06] text-left transition-colors group"
                                            >
                                                <div className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                                                    {NAV_MODULE_ICONS[mod.id]}
                                                </div>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-white group-hover:text-cyan-300 transition-colors">
                                                        {mod.name}
                                                    </p>
                                                    <p className="text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                                                        {mod.badge}
                                                    </p>
                                                </div>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>

                        {navItems.map((item) => (
                            <NavLink key={item} onClick={() => { setIsPlatformMenuOpen(false); onNavigate(item); }} isActive={currentView === item}>
                                {item}
                            </NavLink>
                        ))}
                    </div>
                </div>

                {/* Center: TradingView-Style Pill Quick-Jump Search (Ctrl+K) */}
                <div ref={searchRef} className="hidden lg:block flex-1 max-w-xs xl:max-w-sm mx-3 relative">
                    <div className="relative group">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                            <Search className="h-3.5 w-3.5 text-slate-400 group-focus-within:text-cyan-400 transition-colors" />
                        </div>
                        <input
                            ref={searchInputRef}
                            type="text"
                            value={searchQuery}
                            onFocus={() => { setIsSearchOpen(true); setIsPlatformMenuOpen(false); }}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setIsSearchOpen(true);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && searchResults.length > 0) {
                                    handleSelectQuickJump(searchResults[0]);
                                }
                            }}
                            placeholder="Search modules, BTC, EURUSD..."
                            className="w-full bg-white/[0.06] border border-white/10 rounded-full py-1.5 pl-9 pr-14 text-xs sm:text-sm text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2962FF]/60 focus:border-[#2962FF]/60 focus:bg-white/10 transition-all"
                        />
                        {searchQuery ? (
                            <button
                                type="button"
                                onClick={() => setSearchQuery('')}
                                aria-label="Clear quick jump search"
                                className="absolute inset-y-0 right-3 flex items-center text-slate-400 hover:text-white"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        ) : (
                            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[10px] font-mono text-slate-500">
                                Ctrl+K
                            </span>
                        )}
                    </div>

                    {isSearchOpen && (
                        <div className="absolute left-0 right-0 mt-2.5 rounded-2xl bg-[#0B101B] border border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.85)] overflow-hidden z-50">
                            <div className="px-3.5 py-2 border-b border-white/10 flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                                <span className="flex items-center gap-1.5"><Compass className="w-3 h-3 text-cyan-400" /> Quick Jump</span>
                                <span>Enter to open</span>
                            </div>
                            <div className="max-h-80 overflow-y-auto divide-y divide-white/5">
                                {searchResults.length > 0 ? searchResults.map((item) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handleSelectQuickJump(item)}
                                        className="w-full px-3.5 py-2.5 text-left flex items-center justify-between hover:bg-white/[0.06] transition-colors group"
                                    >
                                        <div>
                                            <p className="text-xs font-semibold text-slate-100 group-hover:text-cyan-300 transition-colors">{item.label}</p>
                                            <p className="text-[10px] font-mono text-slate-500">{item.category} • {item.view}</p>
                                        </div>
                                        <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-cyan-400 shrink-0" />
                                    </button>
                                )) : (
                                    <div className="px-4 py-5 text-center text-xs text-slate-500">
                                        No matching module or pair. Try &ldquo;WallHunter&rdquo;, &ldquo;ML Studio&rdquo;, &ldquo;Liquidation&rdquo;, or &ldquo;BTC&rdquo;.
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                {/* Right: Actions */}
                <div className="flex items-center gap-2 md:gap-2.5 shrink-0">
                    {deviceProfile.isPhone && !isPhoneMobileUI && (
                        <button
                            type="button"
                            onClick={() => setPhoneViewMode('mobile')}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold uppercase tracking-wider"
                        >
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>Mobile UI</span>
                        </button>
                    )}

                    {/* Live system badge */}
                    <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#089981]/10 border border-[#089981]/25">
                        <span className="relative flex h-1.5 w-1.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#089981] opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#089981]"></span>
                        </span>
                        <span className="text-[10px] font-mono font-bold text-emerald-300 uppercase tracking-wide">Online</span>
                    </div>

                    <button
                        type="button"
                        onClick={onLogin}
                        className={`${isPhoneMobileUI ? 'text-xs px-2.5 py-1.5' : 'hidden md:block text-sm px-3.5 py-1.5'} font-medium text-slate-200 hover:text-white transition-colors rounded-full hover:bg-white/10 whitespace-nowrap`}
                    >
                        Log In
                    </button>
                    <button
                        type="button"
                        onClick={onSignUp}
                        className={`font-semibold rounded-full bg-[#2962FF] hover:bg-[#1E53E5] text-white ${thermalGuard ? '' : 'shadow-[0_0_24px_rgba(41,98,255,0.4)]'} transition-all whitespace-nowrap ${isPhoneMobileUI ? 'text-xs px-3.5 py-1.5' : 'text-sm px-5 py-2'}`}
                    >
                        Get Started
                    </button>
                </div>
            </nav>

            {/* Mobile / Narrow-Viewport Dropdown Menu */}
            {isMobileMenuOpen && (
                <div className={`${isPhoneMobileUI ? 'block' : 'block md:hidden'} pointer-events-auto mt-2 w-full rounded-xl bg-[#050A14]/95 border border-cyan-500/25 shadow-2xl p-3 space-y-2.5`}>
                    <div className="relative">
                        <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && searchResults.length > 0) {
                                    handleSelectQuickJump(searchResults[0]);
                                }
                            }}
                            placeholder="Quick jump: WallHunter, BTC, Pricing..."
                            className="w-full bg-white/5 border border-white/10 rounded-lg py-2 pl-8 pr-3 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-cyan-500/50"
                        />
                    </div>
                    {searchQuery.trim() ? (
                        <div className="max-h-44 overflow-y-auto divide-y divide-white/5 rounded-lg border border-white/10 bg-[#070F20]">
                            {searchResults.length > 0 ? searchResults.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => handleSelectQuickJump(item)}
                                    className="w-full px-3 py-2 text-left flex items-center justify-between text-xs text-slate-200 hover:bg-cyan-500/10"
                                >
                                    <span>{item.label}</span>
                                    <ArrowUpRight className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                </button>
                            )) : (
                                <div className="px-3 py-2.5 text-xs text-slate-500 text-center">No matching feature or pair.</div>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-1.5">
                                {mobileNavItems.map((item) => (
                                    <button
                                        key={item}
                                        type="button"
                                        onClick={() => {
                                            onNavigate(item);
                                            setIsMobileMenuOpen(false);
                                        }}
                                        className={`px-3 py-2 rounded-lg text-xs font-semibold text-left transition-colors ${
                                            currentView === item
                                                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                                                : 'bg-white/5 text-slate-300 border border-white/5'
                                        }`}
                                    >
                                        {item}
                                    </button>
                                ))}
                            </div>
                            <div className="pt-2 border-t border-white/10">
                                <p className="text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-400 mb-1.5 px-0.5">
                                    8 Platform Modules
                                </p>
                                <div className="grid grid-cols-2 gap-1.5">
                                    {PLATFORM_MODULES.map((mod) => (
                                        <button
                                            key={mod.id}
                                            type="button"
                                            onClick={() => {
                                                onNavigate('Home', undefined, 'platform-hub', mod.id);
                                                setIsMobileMenuOpen(false);
                                            }}
                                            className="px-2.5 py-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200 text-left flex items-center gap-1.5 truncate"
                                        >
                                            <span className="shrink-0">{NAV_MODULE_ICONS[mod.id]}</span>
                                            <span className="truncate">{mod.shortName}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}
                    <div className="pt-1.5 border-t border-white/10 flex items-center justify-between gap-2">
                        {isPhoneMobileUI ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setIsMobileMenuOpen(false);
                                    setPhoneViewMode('desktop');
                                }}
                                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-xs font-bold"
                            >
                                <Monitor className="w-3.5 h-3.5" />
                                <span>Desktop View</span>
                            </button>
                        ) : (
                            <span className="text-[11px] font-mono text-slate-500 px-1">CosmoQuantAI Navigation</span>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setIsMobileMenuOpen(false);
                                onLogin();
                            }}
                            className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs font-semibold text-white"
                        >
                            Log In
                        </button>
                    </div>
                </div>
            )}
        </header>
    );
};

const PublicFooter: React.FC<{
    onOpenLegal: (doc: LegalDocType) => void;
    onNavigateView: (view: PublicView, symbol?: string, sectionId?: string, moduleId?: PlatformModuleId) => void;
    onOpenBriefing: (topic?: BriefingTopic) => void;
}> = ({ onOpenLegal, onNavigateView, onOpenBriefing }) => {
    const [newsletterEmail, setNewsletterEmail] = useState('');
    const [newsletterMsg, setNewsletterMsg] = useState<{ text: string; ok: boolean } | null>(null);
    const thermalGuard = isThermalGuardActive();

    const handleSubscribe = (e: React.FormEvent) => {
        e.preventDefault();
        if (!EMAIL_RE.test(newsletterEmail.trim())) {
            setNewsletterMsg({ text: 'Please enter a valid email address.', ok: false });
            return;
        }
        setNewsletterMsg({ text: 'Subscribed! Weekly quant dispatches will arrive in your inbox.', ok: true });
        setNewsletterEmail('');
    };

    return (
        <footer className="relative bg-transparent border-t border-white/5 pt-16 pb-8 overflow-hidden">
            {!thermalGuard && (
                <>
                    <div className="absolute top-0 left-1/4 w-96 h-96 bg-cyan-500/5 rounded-full blur-[120px] pointer-events-none" />
                    <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-violet-500/5 rounded-full blur-[120px] pointer-events-none" />
                </>
            )}

            <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-8 mb-12">
                    <div className="col-span-2 md:col-span-1">
                        <div className="mb-4">
                            <PublicBrandLogo thermalGuard={thermalGuard} />
                        </div>
                        <p className="text-sm text-slate-400 leading-relaxed">
                            Institutional-grade AI quant SaaS for retail traders — uniting WallHunter Bot, ML Trading Studio, Sentiment AI, Liquidation Maps, Backtester, Cloud Bots, and Manual API execution.
                        </p>
                        <div className="flex gap-2.5 mt-6">
                            <button
                                type="button"
                                onClick={() => onNavigateView('Blog')}
                                title="Quant Research Log"
                                aria-label="Quant Research Log"
                                className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:border-cyan-500/40 hover:text-cyan-400 transition-all"
                            >
                                <Globe className="w-4 h-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => onOpenBriefing('demo')}
                                title="Book Guided Walkthrough"
                                aria-label="Book Guided Walkthrough"
                                className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:border-cyan-500/40 hover:text-cyan-400 transition-all"
                            >
                                <Calendar className="w-4 h-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => onNavigateView('Portfolio')}
                                title="Technical Architecture"
                                aria-label="Technical Architecture"
                                className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:border-cyan-500/40 hover:text-cyan-400 transition-all"
                            >
                                <Github className="w-4 h-4" />
                            </button>
                            <button
                                type="button"
                                onClick={() => onOpenBriefing('enterprise')}
                                title="Contact Desk Support"
                                aria-label="Contact Desk Support"
                                className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-slate-400 hover:border-cyan-500/40 hover:text-cyan-400 transition-all"
                            >
                                <MessageSquare className="w-4 h-4" />
                            </button>
                        </div>
                    </div>
                    <div>
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4">Platform</h3>
                        <ul className="space-y-2.5">
                            {([
                                { label: 'WallHunter & Liquidation Map', moduleId: 'wallhunter' as PlatformModuleId },
                                { label: 'ML Trading Studio & Sentiment AI', moduleId: 'ml-studio' as PlatformModuleId },
                                { label: 'Backtester & AI Strategy Builder', moduleId: 'backtester' as PlatformModuleId },
                                { label: 'Cloud Bots & Manual API Terminal', moduleId: 'bots' as PlatformModuleId },
                            ]).map((item) => (
                                <li key={item.label}>
                                    <button
                                        type="button"
                                        onClick={() => onNavigateView('Home', undefined, 'platform-hub', item.moduleId)}
                                        className="text-sm text-slate-400 hover:text-cyan-400 transition-colors text-left"
                                    >
                                        {item.label}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div>
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4">Resources</h3>
                        <ul className="space-y-2.5">
                            {([
                                { label: 'Pricing & Specs', view: 'Pricing' as PublicView },
                                { label: 'Research Blog', view: 'Blog' as PublicView },
                                { label: 'Book a Briefing', briefing: true },
                                { label: 'Risk Disclaimer', doc: 'risk' as LegalDocType },
                            ]).map((item) => (
                                <li key={item.label}>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if ('doc' in item && item.doc) {
                                                onOpenLegal(item.doc);
                                            } else if ('briefing' in item && item.briefing) {
                                                onOpenBriefing('demo');
                                            } else if ('view' in item && item.view) {
                                                onNavigateView(item.view);
                                            }
                                        }}
                                        className="text-sm text-slate-400 hover:text-cyan-400 transition-colors text-left"
                                    >
                                        {item.label}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div>
                        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4">Stay Updated</h3>
                        <p className="text-xs text-slate-400 mb-3">Get product updates and quant strategy notes in your inbox.</p>
                        <form onSubmit={handleSubscribe} className="flex flex-col gap-2">
                            <input
                                type="email"
                                value={newsletterEmail}
                                onChange={(e) => setNewsletterEmail(e.target.value)}
                                placeholder="Enter your email"
                                className="bg-white/5 border border-white/10 focus:border-cyan-500/50 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-600 outline-none transition-all"
                            />
                            <button
                                type="submit"
                                className="py-2.5 text-sm font-semibold rounded-xl bg-gradient-to-r from-cyan-500/20 to-violet-500/20 border border-cyan-500/30 text-cyan-400 hover:from-cyan-500/30 hover:to-violet-500/30 transition-all"
                            >
                                Subscribe
                            </button>
                            {newsletterMsg && (
                                <p className={`text-[11px] ${newsletterMsg.ok ? 'text-cyan-400' : 'text-rose-400'}`}>
                                    {newsletterMsg.text}
                                </p>
                            )}
                        </form>
                    </div>
                </div>
                <div className="border-t border-white/5 pt-8 flex flex-col md:flex-row justify-between items-center gap-4">
                    <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-1 text-xs text-slate-500">
                        <span>© {new Date().getFullYear()} CosmoQuantAI. All rights reserved.</span>
                        <span className="text-slate-700" aria-hidden="true">•</span>
                        <span>
                            Charts powered by{' '}
                            <a
                                href="https://www.tradingview.com/"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-400 hover:text-cyan-400 underline underline-offset-2 transition-colors"
                            >
                                TradingView
                            </a>
                        </span>
                    </div>
                    <div className="flex flex-wrap justify-center gap-6 text-xs text-slate-500">
                        <button type="button" onClick={() => onOpenLegal('privacy')} className="hover:text-cyan-400 transition-colors">Privacy Policy</button>
                        <button type="button" onClick={() => onOpenLegal('terms')} className="hover:text-cyan-400 transition-colors">Terms of Service</button>
                        <button type="button" onClick={() => onOpenLegal('risk')} className="hover:text-cyan-400 transition-colors">Risk Disclaimer</button>
                        <button type="button" onClick={() => onOpenLegal('cookies')} className="hover:text-cyan-400 transition-colors">Cookie Policy</button>
                    </div>
                </div>
            </div>
        </footer>
    );
};

let hasWarpedIn = false;

const PublicWebsite: React.FC<PublicWebsiteProps> = ({ onLogin, onSignUp }) => {
    const { isPhoneMobileUI } = useDeviceProfile();
    const location = useLocation();
    const navigate = useNavigate();

    const currentView = getPublicViewFromPath(location.pathname);
    const legalDoc = useMemo<LegalDocType>(() => {
        const doc = new URLSearchParams(location.search).get('doc');
        if (doc === 'privacy' || doc === 'cookies' || doc === 'risk' || doc === 'terms') {
            return doc;
        }
        return 'terms';
    }, [location.search]);

    const [focusedSymbol, setFocusedSymbol] = useState<string>('BINANCE:BTCUSDT');
    const [focusSectionReq, setFocusSectionReq] = useState<{ id: string; nonce: number } | null>(null);
    const [focusedModuleReq, setFocusedModuleReq] = useState<{ id: PlatformModuleId; nonce: number } | null>(null);
    const [briefingState, setBriefingState] = useState<{ open: boolean; topic: BriefingTopic }>({
        open: false,
        topic: 'demo',
    });

    const [shouldWarp] = useState(() => {
        if (!hasWarpedIn && typeof window !== 'undefined') {
            hasWarpedIn = true;
            return true;
        }
        return false;
    });

    const openLegal = (doc: LegalDocType) => {
        navigate(`/legal?doc=${doc}`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const navigateTo = (
        view: PublicView,
        symbol?: string,
        sectionId?: string,
        moduleId?: PlatformModuleId
    ) => {
        if (symbol) setFocusedSymbol(symbol);
        const targetPath = VIEW_TO_PATH[view] || '/';
        if (location.pathname !== targetPath || location.search) {
            navigate(targetPath);
        }
        if (moduleId) {
            setFocusSectionReq(null);
            setFocusedModuleReq({ id: moduleId, nonce: Date.now() });
        } else if (sectionId) {
            setFocusedModuleReq(null);
            setFocusSectionReq({ id: sectionId, nonce: Date.now() });
        } else {
            setFocusSectionReq(null);
            setFocusedModuleReq(null);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    };

    const openBriefing = (topic: BriefingTopic = 'demo') => {
        setBriefingState({ open: true, topic });
    };

    const renderContent = () => {
        switch (currentView) {
            case 'Services':
                return <ServicesPage onSignUp={onSignUp} onOpenBriefing={openBriefing} />;
            case 'Pricing':
                return <PricingPage onSelectPlan={onSignUp} onOpenBriefing={openBriefing} />;
            case 'Blog':
                return <BlogPage onSignUp={onSignUp} onOpenLegal={openLegal} />;
            case 'Portfolio':
                return <PortfolioPage onSignUp={onSignUp} onOpenBriefing={openBriefing} />;
            case 'Legal':
                return <LegalPage docType={legalDoc} onSelectDoc={openLegal} onBack={() => navigateTo('Home')} />;
            case 'Home':
            default:
                return (
                    <HomePage
                        onLogin={onLogin}
                        onSignUp={onSignUp}
                        onNavigate={navigateTo}
                        onOpenBriefing={openBriefing}
                        focusedSymbol={focusedSymbol}
                        focusSectionReq={focusSectionReq}
                        focusedModuleReq={focusedModuleReq}
                    />
                );
        }
    };

    return (
        <div className="flex flex-col min-h-screen bg-transparent text-white selection:bg-cyan-500/30">
            <CosmicStarBackground />
            {/* Keep fixed header outside any CSS-transformed warp container so position: fixed stays viewport-pinned */}
            <PublicHeader
                onLogin={onLogin}
                onSignUp={onSignUp}
                currentView={currentView}
                onNavigate={navigateTo}
            />
            <div className={`flex flex-col flex-grow origin-top ${shouldWarp ? 'animate-warp-in' : ''}`}>
                <main className={`flex-grow ${isPhoneMobileUI ? 'pt-16' : 'pt-20 md:pt-24'} relative z-10`}>
                    <Suspense fallback={<div className="min-h-[60vh]" />}>
                        {renderContent()}
                    </Suspense>
                </main>
                <PublicFooter
                    onOpenLegal={openLegal}
                    onNavigateView={navigateTo}
                    onOpenBriefing={openBriefing}
                />
            </div>

            {briefingState.open && (
                <Suspense fallback={null}>
                    <PublicBriefingModal
                        isOpen={briefingState.open}
                        initialTopic={briefingState.topic}
                        onClose={() => setBriefingState((prev) => ({ ...prev, open: false }))}
                        onSignUp={onSignUp}
                    />
                </Suspense>
            )}
        </div>
    );
};

export default PublicWebsite;

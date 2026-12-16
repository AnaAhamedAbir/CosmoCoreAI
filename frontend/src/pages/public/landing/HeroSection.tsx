import React from 'react';
import {
    ArrowRight,
    Bot,
    BrainCircuit,
    Flame,
    LineChart,
    Radar,
    ShieldCheck,
    Sparkles,
    Terminal,
    TrendingUp,
} from 'lucide-react';
import MarketTicker from '@/components/features/market/MarketTicker';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { PLATFORM_MODULES, PlatformModuleId } from './landingData';
import { MarketWireTicker } from './MarketWireTicker';

const MODULE_ICONS: Record<PlatformModuleId, React.ReactNode> = {
    wallhunter: <Radar className="w-3.5 h-3.5 text-cyan-400" />,
    'ml-studio': <BrainCircuit className="w-3.5 h-3.5 text-violet-400" />,
    'sentiment-ai': <TrendingUp className="w-3.5 h-3.5 text-[#089981]" />,
    backtester: <LineChart className="w-3.5 h-3.5 text-[#2962FF]" />,
    'liquidation-map': <Flame className="w-3.5 h-3.5 text-amber-400" />,
    'ai-builder': <Sparkles className="w-3.5 h-3.5 text-cyan-300" />,
    bots: <Bot className="w-3.5 h-3.5 text-emerald-400" />,
    'manual-api': <Terminal className="w-3.5 h-3.5 text-rose-400" />,
};

interface HeroSectionProps {
    onSignUp: () => void;
    onSelectModule: (moduleId: PlatformModuleId) => void;
    onExploreModules: () => void;
    onSelectTickerCoin: (symbol: string) => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
    onSignUp,
    onSelectModule,
    onExploreModules,
    onSelectTickerCoin,
}) => {
    const { isPhoneMobileUI } = useDeviceProfile();
    const thermalGuard = isThermalGuardActive();

    return (
        <section
            className={`relative ${
                isPhoneMobileUI ? 'min-h-[calc(100svh-5rem)]' : 'min-h-[calc(100vh-5rem)]'
            } flex flex-col justify-between overflow-x-clip bg-transparent`}
        >
            {/* Open Cosmic Stage — TradingView Minimalist Display Hierarchy */}
            <div
                className={`container mx-auto px-4 sm:px-6 lg:px-8 relative z-10 flex-1 flex flex-col items-center justify-center text-center ${
                    isPhoneMobileUI ? 'pt-6 pb-8' : 'pt-10 pb-14 md:pt-14 md:pb-16'
                }`}
            >
                {/* Institutional-for-Retail Eyebrow */}
                <div
                    className={`inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#0B101B]/80 border border-white/15 text-slate-200 ${
                        isPhoneMobileUI ? 'text-[10px] mb-5' : 'text-xs mb-8'
                    } font-semibold uppercase tracking-[0.16em] animate-fade-in-down ${
                        thermalGuard ? '' : 'backdrop-blur-md'
                    }`}
                >
                    <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#089981] opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#089981]" />
                    </span>
                    <span>Institutional Quant Infrastructure • Built for Retail Traders</span>
                </div>

                {/* TradingView-Scale Hero Display Headline */}
                <h1
                    className={`${
                        isPhoneMobileUI
                            ? 'text-4xl sm:text-5xl mb-4'
                            : 'text-5xl sm:text-6xl md:text-7xl lg:text-[5.25rem] mb-6'
                    } font-extrabold tracking-[-0.035em] text-white leading-[1.03] max-w-5xl animate-fade-in-down`}
                    style={{ animationDelay: '0.08s' }}
                >
                    Institutional Edge.
                    <br />
                    <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#5B8DEF] via-cyan-300 to-violet-400">
                        In Retail Hands.
                    </span>
                </h1>

                {/* Crisp SaaS Value Proposition */}
                <p
                    className={`max-w-2xl ${
                        isPhoneMobileUI ? 'text-sm sm:text-base mb-6 px-1' : 'text-lg md:text-xl mb-9'
                    } text-slate-300/95 leading-relaxed font-normal animate-fade-in-down`}
                    style={{ animationDelay: '0.16s' }}
                >
                    One unified trading SaaS combining{' '}
                    <span className="text-white font-medium">WallHunter liquidity radar</span>,{' '}
                    <span className="text-white font-medium">ML Trading Studio</span>,{' '}
                    <span className="text-white font-medium">Sentiment AI</span>,{' '}
                    <span className="text-white font-medium">Liquidation Maps</span>, and{' '}
                    <span className="text-white font-medium">24/7 Cloud &amp; API Execution</span>.
                </p>

                {/* TradingView-Style Primary Pill CTAs */}
                <div
                    className={`flex flex-col sm:flex-row items-center justify-center gap-3.5 w-full sm:w-auto ${
                        isPhoneMobileUI ? 'mb-6' : 'mb-10'
                    } animate-fade-in-down`}
                    style={{ animationDelay: '0.24s' }}
                >
                    <button
                        type="button"
                        onClick={onSignUp}
                        className={`w-full sm:w-auto inline-flex items-center justify-center gap-2.5 rounded-full bg-white text-[#070B14] hover:bg-slate-100 font-bold tracking-tight transition-all duration-200 hover:scale-[1.02] ${
                            thermalGuard ? 'shadow-md' : 'shadow-[0_0_40px_rgba(41,98,255,0.28)]'
                        } ${isPhoneMobileUI ? 'px-6 py-3 text-sm' : 'px-8 py-4 text-base'}`}
                    >
                        <span>Start Free Workspace</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                    <button
                        type="button"
                        onClick={onExploreModules}
                        className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#0B101B]/80 hover:bg-[#131B2E] border border-white/15 hover:border-white/30 text-white font-semibold transition-all duration-200 ${
                            thermalGuard ? '' : 'backdrop-blur-md'
                        } ${isPhoneMobileUI ? 'px-6 py-3 text-sm' : 'px-8 py-4 text-base'}`}
                    >
                        <span>Explore All 8 Modules</span>
                    </button>
                </div>

                {/* 8-Module Quick-Jump Capability Strip (Instant SaaS Clarity Above the Fold) */}
                <div
                    className="w-full max-w-4xl animate-fade-in-up"
                    style={{ animationDelay: '0.32s' }}
                >
                    <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-slate-400 mb-3">
                        Click any module to preview live capabilities
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                        {PLATFORM_MODULES.map((mod) => (
                            <button
                                key={mod.id}
                                type="button"
                                onClick={() => onSelectModule(mod.id)}
                                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#0B101B]/80 hover:bg-[#141E33] border border-white/10 hover:border-[#2962FF]/60 text-xs font-medium text-slate-200 hover:text-white transition-all duration-200 ${
                                    thermalGuard ? '' : 'backdrop-blur-md'
                                }`}
                            >
                                {MODULE_ICONS[mod.id]}
                                <span>{mod.shortName}</span>
                            </button>
                        ))}
                    </div>
                </div>

                {/* Minimal Institutional Trust Strip */}
                <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#089981]" />
                        Trade-only API keys (no withdrawals)
                    </span>
                    <span className="hidden sm:inline text-white/15">|</span>
                    <span>Paper &amp; Live execution included</span>
                    <span className="hidden sm:inline text-white/15">|</span>
                    <span>No credit card required</span>
                </div>
            </div>

            {/* Bottom Anchored Live Market Strip */}
            <div className="w-full z-20 flex flex-col">
                <div
                    className={`border-t border-white/10 bg-[#050912]/80 ${
                        thermalGuard ? '' : 'backdrop-blur-md'
                    }`}
                >
                    <MarketTicker variant="overlay" onCoinClick={onSelectTickerCoin} />
                </div>
                <MarketWireTicker onSignUp={onSignUp} />
            </div>
        </section>
    );
};

export default HeroSection;

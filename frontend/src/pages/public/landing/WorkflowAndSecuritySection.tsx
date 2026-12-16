import React from 'react';
import { Activity, BrainCircuit, Globe, Radar, ShieldCheck, Terminal, Zap } from 'lucide-react';
import {
    AlpacaLogo,
    BinanceLogo,
    BitfinexLogo,
    CharlesSchwabLogo,
    CoinbaseLogo,
    InteractiveBrokersLogo,
    KrakenLogo,
} from '@/constants';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import { PlatformModuleId } from './landingData';
import { useScrollAnimation } from './useScrollAnimation';

interface WorkflowAndSecuritySectionProps {
    onSelectModule: (id: PlatformModuleId) => void;
}

const WORKFLOW_PILLARS: {
    step: string;
    title: string;
    subtitle: string;
    description: string;
    icon: React.ReactNode;
    modules: { id: PlatformModuleId; label: string }[];
}[] = [
    {
        step: '01',
        title: 'Market Intelligence',
        subtitle: 'Read Institutional Flow First',
        description:
            'Spot resting liquidity walls, leveraged liquidation pools, and smart-money sentiment divergences before committing capital.',
        icon: <Radar className="w-5 h-5 text-cyan-300" />,
        modules: [
            { id: 'wallhunter', label: 'WallHunter Bot' },
            { id: 'liquidation-map', label: 'Liquidation Map' },
            { id: 'sentiment-ai', label: 'Sentiment AI' },
        ],
    },
    {
        step: '02',
        title: 'Quant Engineering',
        subtitle: 'Train, Build & Stress-Test',
        description:
            'Synthesize rules via AI Strategy Builder, train AutoML + SHAP models in ML Studio, and verify every edge in the Backtester.',
        icon: <BrainCircuit className="w-5 h-5 text-violet-300" />,
        modules: [
            { id: 'ml-studio', label: 'ML Trading Studio' },
            { id: 'ai-builder', label: 'AI Strategy Builder' },
            { id: 'backtester', label: 'Backtester' },
        ],
    },
    {
        step: '03',
        title: 'Precision Execution',
        subtitle: 'Automated & Direct API Control',
        description:
            'Deploy 24/7 Cloud Bots or execute manually via trade-only APIs with adaptive Smart Chase stop-losses and split take-profits.',
        icon: <Terminal className="w-5 h-5 text-[#089981]" />,
        modules: [
            { id: 'bots', label: 'Automated Bots' },
            { id: 'manual-api', label: 'Manual API Trading' },
        ],
    },
];

const INSTITUTIONAL_STATS = [
    { label: 'API Signal Routing', value: '< 15ms', icon: <Zap className="w-5 h-5 text-cyan-400" /> },
    { label: 'Cloud Bot Uptime', value: '99.98%', icon: <ShieldCheck className="w-5 h-5 text-[#089981]" /> },
    { label: 'Connected Venues', value: '6+ Major', icon: <Globe className="w-5 h-5 text-[#5B8DEF]" /> },
    { label: 'Smart Risk Guard', value: '24 / 7', icon: <Activity className="w-5 h-5 text-violet-400" /> },
];

export const WorkflowAndSecuritySection: React.FC<WorkflowAndSecuritySectionProps> = ({
    onSelectModule,
}) => {
    const ref = useScrollAnimation(0.02);
    const thermalGuard = isThermalGuardActive();

    const venueLogos = [
        { name: 'Binance', component: <BinanceLogo className="h-7 w-auto" /> },
        { name: 'Coinbase', component: <CoinbaseLogo className="h-6 w-auto" /> },
        { name: 'Kraken', component: <KrakenLogo className="h-6 w-auto" /> },
        {
            name: 'Bybit',
            component: (
                <span className="text-sm font-extrabold tracking-widest uppercase text-slate-200 font-mono">
                    BYBIT
                </span>
            ),
        },
        {
            name: 'OKX',
            component: (
                <span className="text-sm font-extrabold tracking-widest uppercase text-slate-200 font-mono">
                    OKX
                </span>
            ),
        },
        { name: 'Bitfinex', component: <BitfinexLogo className="h-6 w-auto" /> },
        { name: 'Alpaca', component: <AlpacaLogo className="h-6 w-auto" /> },
        { name: 'Interactive Brokers', component: <InteractiveBrokersLogo className="h-6 w-auto" /> },
        { name: 'Charles Schwab', component: <CharlesSchwabLogo className="h-7 w-auto" /> },
    ];

    const displayLogos = thermalGuard ? venueLogos : [...venueLogos, ...venueLogos, ...venueLogos];

    return (
        <section
            id="platform-workflow"
            ref={ref}
            className="py-20 md:py-24 relative fade-in-up border-t border-white/5 scroll-mt-20"
        >
            <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                {/* 3-Step Institutional Pipeline Header */}
                <div className="text-center max-w-3xl mx-auto mb-12">
                    <p className="text-xs font-mono font-bold uppercase tracking-[0.22em] text-cyan-400 mb-3">
                        End-to-End Quant Workflow
                    </p>
                    <h2 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-white leading-tight">
                        From Raw Market Data to{' '}
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#5B8DEF] via-cyan-300 to-violet-400">
                            Protected Execution.
                        </span>
                    </h2>
                    <p className="mt-4 text-sm sm:text-base text-slate-300/90 leading-relaxed">
                        Every module connects into one disciplined institutional loop — engineered so retail traders never trade blind again.
                    </p>
                </div>

                {/* 3 Pillar Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-14">
                    {WORKFLOW_PILLARS.map((pillar) => (
                        <div
                            key={pillar.step}
                            className={`rounded-2xl border border-white/15 bg-[#0B101B]/90 ${
                                thermalGuard ? '' : 'backdrop-blur-xl'
                            } p-6 sm:p-7 flex flex-col justify-between hover:border-white/25 transition-colors`}
                        >
                            <div>
                                <div className="flex items-center justify-between mb-5">
                                    <div className="w-11 h-11 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center">
                                        {pillar.icon}
                                    </div>
                                    <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-slate-300">
                                        STEP {pillar.step}
                                    </span>
                                </div>
                                <p className="text-[11px] font-mono uppercase tracking-wider text-cyan-300 mb-1">
                                    {pillar.subtitle}
                                </p>
                                <h3 className="text-xl font-bold text-white mb-2.5">{pillar.title}</h3>
                                <p className="text-sm text-slate-400 leading-relaxed mb-5">
                                    {pillar.description}
                                </p>
                            </div>

                            <div className="flex flex-wrap gap-1.5 pt-4 border-t border-white/10">
                                {pillar.modules.map((m) => (
                                    <button
                                        key={m.id}
                                        type="button"
                                        onClick={() => onSelectModule(m.id)}
                                        className="px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold bg-white/[0.04] hover:bg-[#2962FF]/20 border border-white/10 hover:border-[#2962FF]/50 text-slate-200 hover:text-white transition-colors"
                                    >
                                        {m.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>

                {/* Institutional Metrics Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-16">
                    {INSTITUTIONAL_STATS.map((stat) => (
                        <div
                            key={stat.label}
                            className={`rounded-2xl border border-white/10 bg-[#0B101B]/85 ${
                                thermalGuard ? '' : 'backdrop-blur-md'
                            } p-5 sm:p-6 text-center`}
                        >
                            <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto mb-3">
                                {stat.icon}
                            </div>
                            <div className="text-2xl sm:text-3xl font-extrabold font-mono text-white tracking-tight">
                                {stat.value}
                            </div>
                            <p className="text-[11px] font-mono font-semibold text-slate-400 uppercase tracking-wider mt-1">
                                {stat.label}
                            </p>
                        </div>
                    ))}
                </div>
            </div>

            {/* Supported Exchanges & Venues Marquee */}
            <div className="py-10 border-y border-white/10 bg-[#050912]/65">
                <p className="text-center text-[11px] font-mono font-bold text-slate-400 uppercase tracking-[0.2em] mb-6 px-4">
                    Non-Custodial Trade-Only API Connectivity Across Major Venues
                </p>
                <div
                    className={`relative w-full ${
                        thermalGuard ? 'overflow-x-auto no-scrollbar px-4' : 'overflow-hidden'
                    }`}
                    style={
                        thermalGuard
                            ? undefined
                            : {
                                  WebkitMaskImage:
                                      'linear-gradient(to right, transparent, black 8%, black 92%, transparent)',
                                  maskImage:
                                      'linear-gradient(to right, transparent, black 8%, black 92%, transparent)',
                              }
                    }
                >
                    <div
                        className={`flex whitespace-nowrap items-center ${
                            thermalGuard ? 'justify-start gap-2' : 'animate-marquee-slow'
                        }`}
                    >
                        {displayLogos.map((logo, idx) => (
                            <div
                                key={`${logo.name}-${idx}`}
                                className={`${
                                    thermalGuard ? 'mx-5' : 'mx-10'
                                } flex flex-shrink-0 items-center justify-center opacity-60 hover:opacity-100 transition-opacity duration-300`}
                            >
                                {logo.component}
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </section>
    );
};

export default WorkflowAndSecuritySection;

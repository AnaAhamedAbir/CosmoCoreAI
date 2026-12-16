import React from 'react';
import { ArrowRight, Calendar, ShieldCheck } from 'lucide-react';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { PublicView } from '../PublicWebsite';
import type { BriefingTopic } from '../PublicBriefingModal';
import { useScrollAnimation } from './useScrollAnimation';

interface FinalCtaSectionProps {
    onSignUp: () => void;
    onNavigate: (view: PublicView) => void;
    onOpenBriefing: (topic?: BriefingTopic) => void;
}

export const FinalCtaSection: React.FC<FinalCtaSectionProps> = ({
    onSignUp,
    onNavigate,
    onOpenBriefing,
}) => {
    const ref = useScrollAnimation(0.02);
    const thermalGuard = isThermalGuardActive();

    return (
        <section ref={ref} className="py-24 md:py-32 relative overflow-hidden fade-in-up bg-transparent">
            <div className="container mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                <div className="max-w-4xl mx-auto text-center">
                    <div
                        className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#0B101B]/80 border border-white/15 text-cyan-300 text-xs font-mono font-bold uppercase tracking-[0.18em] mb-7 ${
                            thermalGuard ? '' : 'backdrop-blur-md'
                        }`}
                    >
                        <ShieldCheck className="w-3.5 h-3.5 text-[#089981]" />
                        Ready for Institutional Execution
                    </div>

                    <h2 className="text-4xl sm:text-5xl md:text-6xl font-extrabold tracking-[-0.03em] text-white leading-[1.06] mb-6">
                        Trade With{' '}
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#5B8DEF] via-cyan-300 to-violet-400">
                            Institutional Clarity.
                        </span>
                    </h2>

                    <p className="text-base sm:text-xl text-slate-300/90 mb-10 max-w-2xl mx-auto leading-relaxed">
                        Launch your free CosmoQuantAI workspace to test WallHunter, ML Trading Studio, Sentiment AI, Liquidation Map, Backtester, Cloud Bots, and Manual API execution in one place.
                    </p>

                    <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 mb-12">
                        <button
                            type="button"
                            onClick={onSignUp}
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-9 py-4 text-base font-bold rounded-full bg-white text-[#070B14] hover:bg-slate-100 shadow-[0_0_40px_rgba(41,98,255,0.3)] transition-all hover:scale-[1.02]"
                        >
                            <span>Start Free Workspace</span>
                            <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={() => onNavigate('Pricing')}
                            className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 text-base font-semibold rounded-full bg-[#0B101B]/80 hover:bg-[#131B2E] border border-white/15 hover:border-white/30 text-white transition-all ${
                                thermalGuard ? '' : 'backdrop-blur-md'
                            }`}
                        >
                            <span>View SaaS Pricing</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => onOpenBriefing('custom_algo')}
                            className="inline-flex items-center justify-center gap-2 px-6 py-4 text-sm font-semibold text-slate-300 hover:text-cyan-300 transition-colors"
                        >
                            <Calendar className="w-4 h-4" />
                            <span>Book Engineering Briefing</span>
                        </button>
                    </div>

                    <div className="grid grid-cols-3 gap-4 max-w-xl mx-auto pt-8 border-t border-white/10">
                        {[
                            { value: 'Trade-Only', label: 'API Key Isolation' },
                            { value: 'Paper Mode', label: 'Zero-Risk Sandbox' },
                            { value: 'NDA Ready', label: 'Dedicated Desk' },
                        ].map((item) => (
                            <div key={item.label} className="text-center">
                                <div className="text-base sm:text-xl font-extrabold font-mono text-white">
                                    {item.value}
                                </div>
                                <div className="text-[11px] sm:text-xs text-slate-400 mt-0.5">{item.label}</div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </section>
    );
};

export default FinalCtaSection;

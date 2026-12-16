import React, { useEffect, useState } from 'react';
import type { PublicView } from './PublicWebsite';
import type { BriefingTopic } from './PublicBriefingModal';
import { PlatformModuleId } from './landing/landingData';
import { HeroSection } from './landing/HeroSection';
import { PlatformShowcaseSection } from './landing/PlatformShowcaseSection';
import { MarketSummarySection } from './landing/MarketSummarySection';
import { AIStrategySandbox } from './landing/AIStrategySandbox';
import { WorkflowAndSecuritySection } from './landing/WorkflowAndSecuritySection';
import { FinalCtaSection } from './landing/FinalCtaSection';

export { CosmicStarBackground } from './landing/CosmicStarBackground';

const normalizeTvSymbol = (raw?: string): string => {
    if (!raw) return 'BINANCE:BTCUSDT';
    const clean = raw.trim().toUpperCase();
    if (clean.includes(':')) return clean;
    if (clean === 'EURUSD' || clean === 'GBPUSD' || clean === 'USDJPY') return `FX:${clean}`;
    if (clean === 'XAUUSD') return 'OANDA:XAUUSD';
    if (clean === 'NDX') return 'NASDAQ:NDX';
    if (clean === 'SPX') return 'SP:SPX';
    return clean.endsWith('USDT') ? `BINANCE:${clean}` : `BINANCE:${clean}USDT`;
};

interface HomePageProps {
    onLogin: () => void;
    onSignUp: () => void;
    onNavigate: (view: PublicView) => void;
    onOpenBriefing: (topic?: BriefingTopic) => void;
    focusedSymbol?: string;
    focusSectionReq?: { id: string; nonce: number } | null;
    focusedModuleReq?: { id: PlatformModuleId; nonce: number } | null;
}

const HomePage: React.FC<HomePageProps> = ({
    onSignUp,
    onNavigate,
    onOpenBriefing,
    focusedSymbol,
    focusSectionReq,
    focusedModuleReq,
}) => {
    const [activeTvSymbol, setActiveTvSymbol] = useState<string>(() =>
        normalizeTvSymbol(focusedSymbol)
    );
    const [activeModuleId, setActiveModuleId] = useState<PlatformModuleId>('wallhunter');
    const [requestedPreset, setRequestedPreset] = useState<{ id: string; nonce: number } | null>(null);

    useEffect(() => {
        if (focusedSymbol) {
            setActiveTvSymbol(normalizeTvSymbol(focusedSymbol));
        }
    }, [focusedSymbol]);

    const scrollToElement = (id: string, presetId?: string) => {
        if (presetId) {
            setRequestedPreset({ id: presetId, nonce: Date.now() });
        }
        const el = document.getElementById(id);
        if (el) {
            el.classList.add('is-visible');
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    useEffect(() => {
        if (!focusSectionReq?.id) return;
        const timer = window.setTimeout(() => {
            scrollToElement(focusSectionReq.id);
        }, 80);
        return () => window.clearTimeout(timer);
    }, [focusSectionReq]);

    useEffect(() => {
        if (!focusedModuleReq?.id) return;
        setActiveModuleId(focusedModuleReq.id);
        const timer = window.setTimeout(() => {
            scrollToElement('platform-hub');
        }, 80);
        return () => window.clearTimeout(timer);
    }, [focusedModuleReq]);

    const handleSelectModuleAndScroll = (moduleId: PlatformModuleId) => {
        setActiveModuleId(moduleId);
        scrollToElement('platform-hub');
    };

    const handleTickerClick = (symbol: string) => {
        setActiveTvSymbol(normalizeTvSymbol(symbol));
        scrollToElement('homepage_chart_card');
    };

    return (
        <div className="relative overflow-x-clip bg-transparent">
            <HeroSection
                onSignUp={onSignUp}
                onSelectModule={handleSelectModuleAndScroll}
                onExploreModules={() => scrollToElement('platform-hub')}
                onSelectTickerCoin={handleTickerClick}
            />

            <PlatformShowcaseSection
                activeModuleId={activeModuleId}
                onSelectModule={setActiveModuleId}
                onSignUp={onSignUp}
                onScrollToTarget={scrollToElement}
            />

            <MarketSummarySection
                activeTvSymbol={activeTvSymbol}
                onChangeTvSymbol={setActiveTvSymbol}
                onSignUp={onSignUp}
            />

            <AIStrategySandbox onSignUp={onSignUp} requestedPreset={requestedPreset} />

            <WorkflowAndSecuritySection onSelectModule={handleSelectModuleAndScroll} />

            <FinalCtaSection
                onSignUp={onSignUp}
                onNavigate={onNavigate}
                onOpenBriefing={onOpenBriefing}
            />
        </div>
    );
};

export default HomePage;

import React, { Suspense, lazy, useEffect, useRef, useMemo, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useLevel2MarketData } from '@/hooks/useLevel2MarketData';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useVolumeFilter } from '@/hooks/useVolumeFilter';
import { HeatmapSymbolSelector } from '@/components/features/market/HeatmapSymbolSelector';
import { LiveChangeBadge } from '@/components/features/market/LiveChangeBadge';
import { TimeframeSelector } from '@/components/features/market/TimeframeSelector';
import { IndicatorSelector, IndicatorSettings } from '@/components/features/market/IndicatorSelector';
import { HeatmapSubNav, HeatmapWorkspacePreset } from '@/components/features/market/HeatmapSubNav';
import type { ChartLayersBatchUpdates } from '@/components/features/market/ChartOverlaysDropdown';
import type { BotLiveStateSnapshot } from '@/services/botService';
import { OrderbookWall } from '@/utils/liquidityWallMagnet';
import { FloatingTVChartButton } from '@/components/features/market/FloatingTVChartButton';
import { botService } from '@/services/botService';
import { useWallHunterStatus } from '@/hooks/useWallHunterStatus';
import { beginFloatingModalDrag, endFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { toast } from 'react-hot-toast';
import { useMarketStore } from '@/store/marketStore';
import { useBotStore, CLEAN_INDICATOR_SETTINGS } from '@/store/botStore';
import { useUIStore } from '@/store/uiStore';
import { useSettings } from '@/context/SettingsContext';
import { useOpenOrders } from '@/hooks/useOpenOrders';
import { useActivePosition } from '@/hooks/useActivePosition';
import { useAdvancedMetricsSettings } from '@/hooks/useAdvancedMetricsSettings';
import { motion } from 'framer-motion';
import {
    ArrowDownRight,
    ArrowUpRight,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Flame,
    GripVertical,
    Loader2,
    SlidersHorizontal,
    Zap,
    X,
} from 'lucide-react';
import { isThermalGuardActive } from '@/utils/deviceProfile';
import type { AvailablePair } from '@/components/features/market/ManualTradeModal';
import type { PredictionResult } from '@/components/features/market/ModelPredictorModal';
import { OrderBook } from '@/components/features/market/orderflow/OrderBook';
import { OrderFlowChartPanel } from '@/components/features/market/orderflow/OrderFlowChartPanel';
import { ChartConfig, EXTRA_CHART_SLOTS, formatDisplayPrice, ChartDragBracketEntry, chartDragBracketRegistry } from '@/components/features/market/orderflow/orderFlowHelpers';
import {
    MobileWallHunterHeader,
    MobileActiveBotStrip,
    MobileSplitWorkspacePanel,
    MobileBottomCommandBar,
    MobileToolsBottomSheet,
    MobileSplitTab,
} from '@/components/features/market/orderflow/MobileWallHunterShell';

// Lazy-loaded heavy modals to keep initial Wallhunter_Bot bundle fast
const WallHunterModal = lazy(() =>
    import('@/components/features/market/WallHunterModal').then(m => ({ default: m.WallHunterModal }))
);
const ManualTradeModal = lazy(() =>
    import('@/components/features/market/ManualTradeModal').then(m => ({ default: m.ManualTradeModal }))
);
const AIModelDeploymentModal = lazy(() =>
    import('@/components/features/market/AIModelDeploymentModal').then(m => ({ default: m.AIModelDeploymentModal }))
);
const ModelPredictorModal = lazy(() =>
    import('@/components/features/market/ModelPredictorModal').then(m => ({ default: m.ModelPredictorModal }))
);
const TopTokensModal = lazy(() =>
    import('@/components/TopTokensModal').then(m => ({ default: m.TopTokensModal }))
);
const TechnicalIndicatorModal = lazy(() =>
    import('@/components/features/market/TechnicalIndicators/TechnicalIndicatorModal').then(m => ({ default: m.TechnicalIndicatorModal }))
);
const BotLogsFloatingModal = lazy(() =>
    import('@/components/features/market/BotLogsFloatingModal').then(m => ({ default: m.BotLogsFloatingModal }))
);
const OrderBookFloatingModal = lazy(() =>
    import('@/components/features/market/OrderBookFloatingModal').then(m => ({ default: m.OrderBookFloatingModal }))
);
const SmartStopBotModal = lazy(() => import('@/components/features/bots/SmartStopBotModal'));
const WallHunterQuickStartModal = lazy(() =>
    import('@/components/features/market/WallHunterQuickStartModal').then(m => ({ default: m.WallHunterQuickStartModal }))
);

// Main Page Component
const OrderFlowHeatmap: React.FC = () => {
    const { globalExchange: exchange, setGlobalExchange: setExchange, globalSymbol: symbol, setGlobalSymbol: setSymbol, globalInterval: interval, setGlobalInterval: setInterval } = useMarketStore();
    const {
        activeWallHunterId,
        setActiveWallHunterId,
        indicatorSettings,
        indicatorSettingsByChartId,
        setChartIndicatorSettings,
        resetChartIndicatorSettings,
        activeBotsByChartId,
        setBotForChart,
        removeBotForChart,
    } = useBotStore();
    const { orderFlowActiveTab: activeTab, setOrderFlowActiveTab: setActiveTab, setOrderFlowShowFootprint: setShowFootprint } = useUIStore();
    const { userProfile } = useSettings();
    const isProUser = Boolean(
        userProfile?.is_superuser ||
            userProfile?.is_pro ||
            userProfile?.plan_tier === 'pro' ||
            userProfile?.plan_tier === 'enterprise'
    );
    const { settings: advancedMetrics, updateSettings: onAdvancedMetricsChange } = useAdvancedMetricsSettings();

    const [isWallHunterOpen, setIsWallHunterOpen] = useState(false);
    const [panelWallHunterOpenMap, setPanelWallHunterOpenMap] = useState<Record<string, boolean>>({});
    const [panelCloseWallHunterTrigger, setPanelCloseWallHunterTrigger] = useState<number>(0);
    const handlePanelWallHunterOpenChange = useCallback((chartId: string, open: boolean) => {
        setPanelWallHunterOpenMap((prev) => (Boolean(prev[chartId]) === open ? prev : { ...prev, [chartId]: open }));
    }, []);
    const isAnyWallHunterModalOpen = isWallHunterOpen || Object.values(panelWallHunterOpenMap).some(Boolean);
    const [isQuickStartOpen, setIsQuickStartOpen] = useState<boolean>(() => {
        try {
            return localStorage.getItem('cosmo_wallhunter_quickstart_done_v1') !== '1';
        } catch {
            return false;
        }
    });
    const [isEmergencySelling, setIsEmergencySelling] = useState(false); // NEW STATE
    const [isStoppingHudBot, setIsStoppingHudBot] = useState(false);
    const [isFloatingToolbarOpen, setIsFloatingToolbarOpen] = useState(false);
    const [hasDiscoveredFloatingTools, setHasDiscoveredFloatingTools] = useState<boolean>(() => {
        try {
            return localStorage.getItem('cosmo_tools_dock_discovered_v1') === '1';
        } catch {
            return false;
        }
    });
    const FLOATING_DOCK_POS_KEY = 'cosmo_wallhunter_floating_tools_pos_v1';
    const [floatingDockOffset, setFloatingDockOffset] = useState<{ x: number; y: number }>(() => {
        try {
            const raw = localStorage.getItem(FLOATING_DOCK_POS_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
                    return { x: parsed.x, y: parsed.y };
                }
            }
        } catch {}
        return { x: 0, y: 0 };
    });
    const [isDraggingDock, setIsDraggingDock] = useState(false);
    const dockContainerRef = useRef<HTMLDivElement>(null);
    const dockOffsetRef = useRef(floatingDockOffset);
    dockOffsetRef.current = floatingDockOffset;

    const clampDockOffset = useCallback((x: number, y: number) => {
        if (typeof window === 'undefined') return { x, y };
        const vw = window.visualViewport?.width || window.innerWidth;
        const vh = window.visualViewport?.height || window.innerHeight;
        const dockW = dockContainerRef.current?.offsetWidth || 220;
        const dockH = dockContainerRef.current?.offsetHeight || 52;
        const minX = -Math.max(0, vw - dockW - 28);
        const minY = -Math.max(0, vh - dockH - 84);
        return {
            x: Math.round(Math.max(minX, Math.min(0, x))),
            y: Math.round(Math.max(minY, Math.min(0, y))),
        };
    }, []);

    useEffect(() => {
        const handleResize = () => {
            setFloatingDockOffset((prev) => {
                const clamped = clampDockOffset(prev.x, prev.y);
                return clamped.x !== prev.x || clamped.y !== prev.y ? clamped : prev;
            });
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, [clampDockOffset]);

    // Re-clamp dock offset when expanding/collapsing so drawer never clips off the left edge
    useEffect(() => {
        const rafId = requestAnimationFrame(() => {
            setFloatingDockOffset((prev) => {
                const clamped = clampDockOffset(prev.x, prev.y);
                return clamped.x !== prev.x || clamped.y !== prev.y ? clamped : prev;
            });
        });
        return () => cancelAnimationFrame(rafId);
    }, [isFloatingToolbarOpen, clampDockOffset]);

    const handleStartDockDrag = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        e.stopPropagation();

        const startClientX = e.clientX;
        const startClientY = e.clientY;
        const originX = dockOffsetRef.current.x;
        const originY = dockOffsetRef.current.y;
        let currentX = originX;
        let currentY = originY;

        setIsDraggingDock(true);
        beginFloatingModalDrag(dockContainerRef.current);

        const onPointerMove = (mv: PointerEvent) => {
            const next = clampDockOffset(
                originX + (mv.clientX - startClientX),
                originY + (mv.clientY - startClientY)
            );
            if (next.x === currentX && next.y === currentY) return;
            currentX = next.x;
            currentY = next.y;
            if (dockContainerRef.current) {
                dockContainerRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
            }
        };

        const cleanup = () => {
            setIsDraggingDock(false);
            endFloatingModalDrag(dockContainerRef.current);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
            window.removeEventListener('pointercancel', onPointerUp);
            window.removeEventListener('blur', onPointerUp);
        };

        const onPointerUp = () => {
            cleanup();
            const finalPos = { x: currentX, y: currentY };
            setFloatingDockOffset(finalPos);
            try {
                localStorage.setItem(FLOATING_DOCK_POS_KEY, JSON.stringify(finalPos));
            } catch {}
        };

        window.addEventListener('pointermove', onPointerMove, { passive: true });
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
        window.addEventListener('blur', onPointerUp);
    }, [clampDockOffset]);

    const handleToggleFloatingTools = useCallback(() => {
        setIsFloatingToolbarOpen(prev => !prev);
        if (!hasDiscoveredFloatingTools) {
            setHasDiscoveredFloatingTools(true);
            try {
                localStorage.setItem('cosmo_tools_dock_discovered_v1', '1');
            } catch {}
        }
    }, [hasDiscoveredFloatingTools]);
    const [hasFullscreenChart, setHasFullscreenChart] = useState(false);
    const [showCrosshairAIPredict, setShowCrosshairAIPredict] = useState<boolean>(() => {
        try {
            const saved = localStorage.getItem('orderflow_show_crosshair_ai_predict');
            return saved !== null ? JSON.parse(saved) : false;
        } catch {
            return false;
        }
    });

    const handleToggleCrosshairAIPredict = (enabled: boolean) => {
        setShowCrosshairAIPredict(enabled);
        try {
            localStorage.setItem('orderflow_show_crosshair_ai_predict', JSON.stringify(enabled));
        } catch {}
    };

    const [showLastPriceLine, setShowLastPriceLine] = useState<boolean>(() => {
        try {
            const saved = localStorage.getItem('orderflow_show_last_price_line');
            return saved !== null ? JSON.parse(saved) : true;
        } catch {
            return true;
        }
    });

    const handleToggleLastPriceLine = () => {
        setShowLastPriceLine(prev => {
            const next = !prev;
            try { localStorage.setItem('orderflow_show_last_price_line', JSON.stringify(next)); } catch {}
            return next;
        });
    };

    const [showBidAsk, setShowBidAsk] = useState<boolean>(() => {
        try {
            const saved = localStorage.getItem('orderflow_show_bid_ask');
            return saved !== null ? JSON.parse(saved) : false;
        } catch {
            return false;
        }
    });

    const handleToggleBidAsk = () => {
        setShowBidAsk(prev => {
            const next = !prev;
            try { localStorage.setItem('orderflow_show_bid_ask', JSON.stringify(next)); } catch {}
            return next;
        });
    };

    const [showMarkPrice, setShowMarkPrice] = useState<boolean>(() => {
        try {
            const saved = localStorage.getItem('orderflow_show_mark_price');
            return saved !== null ? JSON.parse(saved) : true;
        } catch {
            return true;
        }
    });

    const handleToggleMarkPrice = () => {
        setShowMarkPrice(prev => {
            const next = !prev;
            try { localStorage.setItem('orderflow_show_mark_price', JSON.stringify(next)); } catch {}
            return next;
        });
    };

    const [showCrosshairDelta, setShowCrosshairDelta] = useState<boolean>(() => {
        try {
            const saved = localStorage.getItem('orderflow_show_crosshair_delta');
            return saved !== null ? JSON.parse(saved) : true;
        } catch {
            return true;
        }
    });

    const handleToggleCrosshairDelta = () => {
        setShowCrosshairDelta(prev => {
            const next = !prev;
            try { localStorage.setItem('orderflow_show_crosshair_delta', JSON.stringify(next)); } catch {}
            return next;
        });
    };
    
    const [additionalCharts, setAdditionalCharts] = useState<ChartConfig[]>([]);
    const [activeChartId, setActiveChartId] = useState<string>('main');
    const [chartPrices, setChartPrices] = useState<Record<string, number>>({});
    const [manualTradeSymbol, setManualTradeSymbol] = useState<string>(symbol);

    const handleChartPriceChange = useCallback((id: string, price: number) => {
        setChartPrices(prev => {
            if (prev[id] === price) return prev;
            return { ...prev, [id]: price };
        });
    }, []);

    const activeBotIds = useMemo(() => Array.from(new Set(Object.values(activeBotsByChartId))), [activeBotsByChartId]);
    const [selectedHudBotId, setSelectedHudBotId] = useState<number | null>(null);

    useEffect(() => {
        if (activeBotIds.length > 0 && (!selectedHudBotId || !activeBotIds.includes(selectedHudBotId))) {
            setSelectedHudBotId(activeBotIds[0]);
        } else if (activeBotIds.length === 0 && selectedHudBotId) {
            setSelectedHudBotId(null);
        }
    }, [activeBotIds, selectedHudBotId]);

    const addChart = useCallback(() => {
        setAdditionalCharts(prev => {
            if (prev.length >= 3) return prev;
            const usedIds = new Set(prev.map(c => c.id));
            const nextSlot = EXTRA_CHART_SLOTS.find(slot => !usedIds.has(slot)) || `chart-${Date.now()}`;
            setActiveChartId(nextSlot);
            return [...prev, {
                id: nextSlot,
                symbol,
                exchange,
                interval,
            }];
        });
    }, [symbol, exchange, interval]);

    const removeChart = useCallback((id: string) => {
        setAdditionalCharts(prev => prev.filter(c => c.id !== id));
        setActiveChartId(prev => (prev === id ? 'main' : prev));
    }, []);

    const updateChart = useCallback((id: string, updates: Partial<ChartConfig>) => {
        if (id === 'main') {
            if (updates.symbol) setSymbol(updates.symbol);
            if (updates.exchange) setExchange(updates.exchange);
            if (updates.interval) setInterval(updates.interval);
        } else {
            setAdditionalCharts(prev => prev.map(c => c.id === id ? { ...c, ...updates } : c));
        }
    }, [setSymbol, setExchange, setInterval]);

    const handleSelectActiveChart = useCallback((id: string) => {
        setActiveChartId(id);
    }, []);

    const handleManualTradeClick = useCallback((id: string, chartSymbol: string, price: number) => {
        setActiveChartId(id);
        setManualTradeSymbol(chartSymbol);
        setManualTradePrice(price);
    }, []);

    const handleChartIndicatorSettingsChange = useCallback((chartId: string, nextSettings: IndicatorSettings) => {
        setChartIndicatorSettings(chartId, nextSettings);
        if (chartId === 'main' && nextSettings.showFootprint !== undefined) {
            setShowFootprint(Boolean(nextSettings.showFootprint));
        }
    }, [setChartIndicatorSettings, setShowFootprint]);

    const handleResetChartIndicators = useCallback((chartId: string) => {
        resetChartIndicatorSettings(chartId);
        if (chartId === 'main') {
            setShowFootprint(false);
        }
    }, [resetChartIndicatorSettings, setShowFootprint]);

    const allCharts = useMemo(() => {
        return [
            { id: 'main', symbol, exchange, interval, isMain: true },
            ...additionalCharts.map(c => ({ ...c, isMain: false }))
        ];
    }, [symbol, exchange, interval, additionalCharts]);

    const [predictionResult, setPredictionResult] = useState<PredictionResult | null>(null);
    const [activeMLModelId, setActiveMLModelId] = useState<string | null>(null);

    // Reset ML model if symbol or exchange changes
    useEffect(() => {
        setActiveMLModelId(null);
    }, [symbol, exchange]);
    const [externalAIPrice, setExternalAIPrice] = useState<number | null>(null);
    const [externalAIOpenTrigger, setExternalAIOpenTrigger] = useState<number>(0);
    const [manualTradePrice, setManualTradePrice] = useState<number | null>(null);
    const [manualTradeTrigger, setManualTradeTrigger] = useState<number>(0);
    const [isTopTokensModalOpen, setIsTopTokensModalOpen] = useState(false);

    // ── Draggable HUD state (Zero-React-Re-render GPU translate3d during drag) ──
    const [hudPos, setHudPos] = useState({ x: 24, y: 24 }); // initial: top-right offset
    const hudContainerRef = useRef<HTMLDivElement>(null);
    const hudDragRef = useRef({ dragging: false, startX: 0, startY: 0, originX: 24, originY: 24, currentX: 24, currentY: 24 });

    const startHudDrag = useCallback((e: React.MouseEvent) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const drag = hudDragRef.current;
        drag.dragging = true;
        drag.startX = e.clientX;
        drag.startY = e.clientY;
        drag.originX = hudPos.x;
        drag.originY = hudPos.y;
        drag.currentX = hudPos.x;
        drag.currentY = hudPos.y;

        beginFloatingModalDrag(hudContainerRef.current);

        const onMove = (mv: MouseEvent) => {
            if (!hudDragRef.current.dragging) return;
            const nextX = Math.round(Math.max(0, drag.originX + (mv.clientX - drag.startX)));
            const nextY = Math.round(Math.max(0, drag.originY + (mv.clientY - drag.startY)));
            if (nextX === drag.currentX && nextY === drag.currentY) return;
            drag.currentX = nextX;
            drag.currentY = nextY;
            if (hudContainerRef.current) {
                hudContainerRef.current.style.transform = `translate3d(${nextX}px, ${nextY}px, 0)`;
            }
        };
        const onUp = () => {
            if (!hudDragRef.current.dragging) return;
            hudDragRef.current.dragging = false;
            endFloatingModalDrag(hudContainerRef.current);
            setHudPos({ x: drag.currentX, y: drag.currentY });
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove, { passive: true });
        window.addEventListener('mouseup', onUp);
    }, [hudPos.x, hudPos.y]);
    const [showSubNav, setShowSubNav] = useState(() => {
        try {
            if (typeof window !== 'undefined' && document.documentElement.classList.contains('mobile-phone-ui')) {
                return localStorage.getItem('heatmapSubNavVisiblePhone') === 'true';
            }
            return localStorage.getItem('heatmapSubNavVisible') !== 'false';
        } catch {
            return true;
        }
    });
    // Ref to the animated toolbar wrapper — lets us flip overflow:hidden↔visible
    // imperatively so dropdowns (Indicators, SymbolSelector, AdvancedMetrics) are
    // never clipped by the collapsing animation container.
    const toolbarRef = useRef<HTMLDivElement>(null);

    const activeChartSettings = useMemo(() => {
        if (activeChartId === 'main') return indicatorSettings;
        return indicatorSettingsByChartId[activeChartId] || CLEAN_INDICATOR_SETTINGS;
    }, [activeChartId, indicatorSettings, indicatorSettingsByChartId]);

    const activeChartLabel = useMemo(() => {
        if (activeChartId === 'main') return 'Main';
        const idx = allCharts.findIndex(c => c.id === activeChartId);
        return idx >= 0 ? `Chart ${idx + 1}` : 'Chart';
    }, [activeChartId, allCharts]);

    const handleActiveChartSettingsChange = useCallback((nextSettings: IndicatorSettings) => {
        handleChartIndicatorSettingsChange(activeChartId, nextSettings);
    }, [activeChartId, handleChartIndicatorSettingsChange]);

    const handleActiveChartReset = useCallback(() => {
        handleResetChartIndicators(activeChartId);
    }, [activeChartId, handleResetChartIndicators]);

    const [isOrderBookModalOpen, setIsOrderBookModalOpen] = useState(false);
    const [isDockedDomOpen, setIsDockedDomOpen] = useState<boolean>(() => {
        try {
            return localStorage.getItem('cosmo_orderflow_docked_dom_v1') === 'true';
        } catch {
            return false;
        }
    });
    const [dockedDomWidth, setDockedDomWidth] = useState<number>(() => {
        try {
            const saved = Number(localStorage.getItem('cosmo_orderflow_docked_dom_width_v1'));
            if (Number.isFinite(saved) && saved >= 232 && saved <= 440) return saved;
        } catch {}
        return 288;
    });
    const [isResizingDockedDom, setIsResizingDockedDom] = useState(false);
    const [domHoverInfo, setDomHoverInfo] = useState<{ price: number; side: 'buy' | 'sell' } | null>(null);
    const handleDomPriceHover = useCallback(
        (info: { price: number; side: 'buy' | 'sell' } | null) => {
            setDomHoverInfo((prev) => {
                if (!info && !prev) return prev;
                if (info && prev && prev.price === info.price && prev.side === info.side) return prev;
                return info;
            });
            if (typeof window !== 'undefined') {
                window.dispatchEvent(
                    new CustomEvent('cosmo:dom-hover-price', {
                        detail: info
                            ? { symbol, price: info.price, side: info.side }
                            : { symbol, price: null },
                    })
                );
            }
        },
        [symbol]
    );
    useEffect(() => {
        if (!isDockedDomOpen) {
            handleDomPriceHover(null);
        }
    }, [isDockedDomOpen, handleDomPriceHover]);
    useEffect(() => {
        return () => {
            if (typeof window !== 'undefined') {
                window.dispatchEvent(
                    new CustomEvent('cosmo:dom-hover-price', {
                        detail: { symbol, price: null },
                    })
                );
            }
        };
    }, [symbol]);
    const [workspacePreset, setWorkspacePreset] = useState<HeatmapWorkspacePreset>(() => {
        try {
            const saved = localStorage.getItem('cosmo_orderflow_workspace_preset_v1');
            if (saved === 'scalping' || saved === 'wallhunter' || saved === 'breakout_pro' || saved === 'clean') return saved;
        } catch {}
        return 'custom';
    });
    const handleToggleDockedDom = useCallback(() => {
        setIsDockedDomOpen((prev) => {
            const next = !prev;
            try {
                localStorage.setItem('cosmo_orderflow_docked_dom_v1', String(next));
            } catch {}
            if (next) setIsOrderBookModalOpen(false);
            return next;
        });
    }, []);
    const handleStartDomResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        const startX = e.clientX;
        const startWidth = dockedDomWidth;
        setIsResizingDockedDom(true);
        const onPointerMove = (moveEvent: PointerEvent) => {
            const nextWidth = Math.max(232, Math.min(440, Math.round(startWidth + (startX - moveEvent.clientX))));
            setDockedDomWidth(nextWidth);
        };
        const onPointerUp = (upEvent: PointerEvent) => {
            const finalWidth = Math.max(232, Math.min(440, Math.round(startWidth + (startX - upEvent.clientX))));
            setDockedDomWidth(finalWidth);
            try {
                localStorage.setItem('cosmo_orderflow_docked_dom_width_v1', String(finalWidth));
            } catch {}
            setIsResizingDockedDom(false);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', onPointerUp);
        };
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
    }, [dockedDomWidth]);
    const [isBotLogsModalOpen, setIsBotLogsModalOpen] = useState(false);
    const [isIndicatorModalOpen, setIsIndicatorModalOpen] = useState(false);
    const [isAIDeploymentModalOpen, setIsAIDeploymentModalOpen] = useState(false);
    const [hudSmartStop, setHudSmartStop] = useState<{ botId: number; liveState: BotLiveStateSnapshot } | null>(null);
    const [isHudSmartStopping, setIsHudSmartStopping] = useState(false);
    const deviceProfile = useDeviceProfile();
    const isPhoneMobileUI = deviceProfile.isPhoneMobileUI;

    // ── Dedicated Phone 9:16 SaaS Workspace State (Zero impact on Desktop/Tablet) ──
    const [hidePriceScale, setHidePriceScale] = useState<boolean>(() => {
        try {
            return localStorage.getItem('cosmo_mobile_hide_price_scale_v1') === 'true';
        } catch {
            return false;
        }
    });
    const handleToggleHidePriceScale = useCallback(() => {
        setHidePriceScale((prev) => {
            const next = !prev;
            try {
                localStorage.setItem('cosmo_mobile_hide_price_scale_v1', String(next));
            } catch {}
            toast(next ? 'Price column hidden — tap Price to show' : 'Price column visible', {
                id: 'mobile-price-scale-toast',
                duration: 1600,
            });
            return next;
        });
    }, []);
    const [isMobileSplitOpen, setIsMobileSplitOpen] = useState<boolean>(() => {
        try {
            return localStorage.getItem('cosmo_mobile_split_open_v1') === 'true';
        } catch {
            return false;
        }
    });
    const [mobileSplitTab, setMobileSplitTab] = useState<MobileSplitTab>('book');
    const [showMobileRadarRibbon, setShowMobileRadarRibbon] = useState<boolean>(() => {
        try {
            return localStorage.getItem('cosmo_mobile_radar_ribbon_v1') !== 'false';
        } catch {
            return true;
        }
    });
    const [isMobileToolsSheetOpen, setIsMobileToolsSheetOpen] = useState(false);
    const [mobileTradingViewMode, setMobileTradingViewMode] = useState(false);
    const [mobileFullscreenReq, setMobileFullscreenReq] = useState(0);
    const [mobileMiniChartTrigger, setMobileMiniChartTrigger] = useState(0);

    const handleToggleMobileSplit = useCallback(() => {
        setIsMobileSplitOpen((prev) => {
            const next = !prev;
            try {
                localStorage.setItem('cosmo_mobile_split_open_v1', String(next));
            } catch {}
            return next;
        });
    }, []);

    const handleOpenMobileSplitTab = useCallback((tab: MobileSplitTab) => {
        setIsMobileSplitOpen((prevOpen) => {
            if (prevOpen && mobileSplitTab === tab) {
                try {
                    localStorage.setItem('cosmo_mobile_split_open_v1', 'false');
                } catch {}
                return false;
            }
            setMobileSplitTab(tab);
            try {
                localStorage.setItem('cosmo_mobile_split_open_v1', 'true');
            } catch {}
            return true;
        });
    }, [mobileSplitTab]);

    const handleToggleMobileRadarRibbon = useCallback(() => {
        setShowMobileRadarRibbon((prev) => {
            const next = !prev;
            try {
                localStorage.setItem('cosmo_mobile_radar_ribbon_v1', String(next));
            } catch {}
            return next;
        });
    }, []);

    const { bids, asks, walls, currentPrice, bestBid: liveBestBid, bestAsk: liveBestAsk, tradeEvent, heatmapLevels, heatmapBucketSize } = useLevel2MarketData(symbol, exchange);
    const { volumeThreshold, setVolumeThreshold, volumeMode, setVolumeMode } = useVolumeFilter(5000000);
    const mainChartBotId = activeBotsByChartId['main'] || null;
    const { statusData: botStatus, isConnected: botWsConnected } = useWallHunterStatus(selectedHudBotId);
    const [selectedApiKeyId, setSelectedApiKeyId] = useState<string | null>(null);
    const openOrders = useOpenOrders(selectedApiKeyId, symbol, deviceProfile.timings.openOrdersPollMs);
    const activePosition = useActivePosition(selectedApiKeyId, symbol, deviceProfile.timings.openOrdersPollMs, symbol.includes(':'));

    // Zero-extra-render synchronous price side tracking (avoids a 2nd full OrderFlowHeatmap render on every tick)
    const lastPriceSideRef = useRef<'buy' | 'sell'>('buy');
    const prevHeaderPriceRef = useRef<number>(0);
    if (tradeEvent?.side === 'buy' || tradeEvent?.side === 'sell') {
        lastPriceSideRef.current = tradeEvent.side;
    } else if (currentPrice && prevHeaderPriceRef.current && currentPrice !== prevHeaderPriceRef.current) {
        lastPriceSideRef.current = currentPrice > prevHeaderPriceRef.current ? 'buy' : 'sell';
    }
    if (currentPrice) {
        prevHeaderPriceRef.current = currentPrice;
    }
    const lastPriceSide = lastPriceSideRef.current;

    const activeChart = useMemo(() => {
        return allCharts.find(c => c.id === activeChartId) || allCharts[0];
    }, [allCharts, activeChartId]);

    // Keep manualTradeSymbol in sync when active chart changes
    useEffect(() => {
        if (activeChart) {
            setManualTradeSymbol(activeChart.symbol);
        }
    }, [activeChart?.id, activeChart?.symbol]);

    // Available pairs list with prices for Manual Trade and floating tools
    const availablePairs: AvailablePair[] = useMemo(() => {
        return allCharts.map(c => ({
            id: c.id,
            symbol: c.symbol,
            exchange: c.exchange,
            isMain: c.isMain,
            price: c.isMain ? currentPrice : (chartPrices[c.id] || 0)
        }));
    }, [allCharts, chartPrices, currentPrice]);

    // Isolate ManualTradeModal from high-frequency parent price churn on mobile/tablet thermal guard
    const [isManualTradeOpen, setIsManualTradeOpen] = useState(false);
    const [manualTradeCloseTrigger, setManualTradeCloseTrigger] = useState<number>(0);
    const chartWallsMapRef = useRef<Record<string, OrderbookWall[]>>({});
    const [chartWallsTick, setChartWallsTick] = useState(0);
    const lastWallsFlushRef = useRef<number>(0);
    const handleChartWallsChange = useCallback((chartId: string, chartWalls: OrderbookWall[]) => {
        chartWallsMapRef.current[chartId] = chartWalls;
        const now = Date.now();
        if (now - lastWallsFlushRef.current >= 450) {
            lastWallsFlushRef.current = now;
            setChartWallsTick(t => t + 1);
        }
    }, []);
    const modalThrottleMs = deviceProfile.timings.modalPriceThrottleMs;
    const rawModalPrice = activeChart?.isMain
        ? (chartPrices[activeChart.id] || currentPrice)
        : (chartPrices[activeChart?.id || ''] || 0);
    const [throttledModalPrice, setThrottledModalPrice] = useState<number>(rawModalPrice);
    const [throttledChartPrices, setThrottledChartPrices] = useState<Record<string, number>>(chartPrices);
    const lastModalPriceFlushRef = useRef<number>(0);

    useEffect(() => {
        if (!deviceProfile.isThermalGuardActive || modalThrottleMs <= 0) return;
        if (!isManualTradeOpen && manualTradeTrigger === 0) return;
        const now = Date.now();
        const elapsed = now - lastModalPriceFlushRef.current;
        if (elapsed >= modalThrottleMs) {
            lastModalPriceFlushRef.current = now;
            setThrottledModalPrice(rawModalPrice);
            setThrottledChartPrices(chartPrices);
            return;
        }
        const timer = setTimeout(() => {
            lastModalPriceFlushRef.current = Date.now();
            setThrottledModalPrice(rawModalPrice);
            setThrottledChartPrices(chartPrices);
        }, modalThrottleMs - elapsed);
        return () => clearTimeout(timer);
    }, [deviceProfile.isThermalGuardActive, modalThrottleMs, isManualTradeOpen, manualTradeTrigger, rawModalPrice, chartPrices]);

    useEffect(() => {
        if (!deviceProfile.isThermalGuardActive || modalThrottleMs <= 0) return;
        if (isManualTradeOpen || manualTradeTrigger > 0) {
            lastModalPriceFlushRef.current = Date.now();
            setThrottledModalPrice(rawModalPrice);
            setThrottledChartPrices(chartPrices);
        }
    }, [deviceProfile.isThermalGuardActive, modalThrottleMs, isManualTradeOpen, manualTradeTrigger, activeChartId]);

    const throttledModalAvailablePairs: AvailablePair[] = useMemo(() => {
        return allCharts.map(c => ({
            id: c.id,
            symbol: c.symbol,
            exchange: c.exchange,
            isMain: c.isMain,
            price: throttledChartPrices[c.id] || (c.isMain ? throttledModalPrice : undefined)
        }));
    }, [allCharts, throttledChartPrices, throttledModalPrice]);

    const modalCurrentPrice = (deviceProfile.isThermalGuardActive && modalThrottleMs > 0) ? throttledModalPrice : rawModalPrice;
    const modalAvailablePairs = (deviceProfile.isThermalGuardActive && modalThrottleMs > 0) ? throttledModalAvailablePairs : availablePairs;
    const modalOrderbookWalls: OrderbookWall[] = useMemo(() => {
        if (!isManualTradeOpen) return [];
        const targetId = activeChart?.id || activeChartId || 'main';
        const perChart = chartWallsMapRef.current[targetId];
        if (perChart && perChart.length > 0) return perChart;
        return (targetId === 'main' ? walls : []) as OrderbookWall[];
    }, [isManualTradeOpen, activeChart?.id, activeChartId, walls, chartWallsTick]);

    const activeChartIdRef = useRef<string>(activeChartId);
    activeChartIdRef.current = activeChartId;
    const manualTradeSymbolRef = useRef<string>(manualTradeSymbol || activeChart?.symbol || symbol);
    manualTradeSymbolRef.current = manualTradeSymbol || activeChart?.symbol || symbol;

    const resolveTargetDragEntry = useCallback((x: number, y: number): ChartDragBracketEntry | null => {
        const targetSymbol = (manualTradeSymbolRef.current || '').toUpperCase();
        const preferredId = activeChartIdRef.current;

        if (preferredId) {
            const preferred = chartDragBracketRegistry.get(preferredId);
            if (preferred && preferred.containsPoint(x, y)) {
                if (!targetSymbol || preferred.symbol.toUpperCase() === targetSymbol) {
                    return preferred;
                }
            }
        }

        for (const entry of chartDragBracketRegistry.values()) {
            if (!entry.containsPoint(x, y)) continue;
            if (!targetSymbol || entry.symbol.toUpperCase() === targetSymbol) {
                return entry;
            }
        }

        return null;
    }, []);

    const handleModalSelectPair = useCallback((pair: AvailablePair) => {
        activeChartIdRef.current = pair.id;
        manualTradeSymbolRef.current = pair.symbol;
        setActiveChartId(pair.id);
        setManualTradeSymbol(pair.symbol);
    }, []);

    const handleModalClose = useCallback(() => {
        setManualTradePrice(null);
        setManualTradeTrigger(0);
    }, []);

    const handleModalDragBracketStart = useCallback((type: any) => {
        chartDragBracketRegistry.forEach(entry => {
            entry.start(type);
        });
    }, []);

    const handleModalDragBracketMove = useCallback((type: any, x: number, y: number) => {
        const target = resolveTargetDragEntry(x, y);
        chartDragBracketRegistry.forEach(entry => {
            if (entry !== target) {
                entry.clearGhost();
            }
        });
        if (!target) return null;
        return target.move(type, x, y);
    }, [resolveTargetDragEntry]);

    const handleModalDragBracketEnd = useCallback((type: any, x: number, y: number) => {
        const target = resolveTargetDragEntry(x, y);
        chartDragBracketRegistry.forEach(entry => {
            if (entry !== target) {
                entry.clearGhost();
            }
        });
        if (!target) return { inChart: false, price: null };
        const result = target.end(type, x, y);
        if (result.inChart && target.chartId !== activeChartIdRef.current) {
            activeChartIdRef.current = target.chartId;
            setActiveChartId(target.chartId);
        }
        return result;
    }, [resolveTargetDragEntry]);

    useEffect(() => {
        (window as any)._handleChartDragBracketStart = handleModalDragBracketStart;
        (window as any)._handleChartDragBracketMove = handleModalDragBracketMove;
        (window as any)._handleChartDragBracketEnd = handleModalDragBracketEnd;
        return () => {
            if ((window as any)._handleChartDragBracketStart === handleModalDragBracketStart) {
                delete (window as any)._handleChartDragBracketStart;
            }
            if ((window as any)._handleChartDragBracketMove === handleModalDragBracketMove) {
                delete (window as any)._handleChartDragBracketMove;
            }
            if ((window as any)._handleChartDragBracketEnd === handleModalDragBracketEnd) {
                delete (window as any)._handleChartDragBracketEnd;
            }
        };
    }, [handleModalDragBracketStart, handleModalDragBracketMove, handleModalDragBracketEnd]);

    const mainParentL2Data = useMemo(
        () => ({ bids, asks, walls, currentPrice, bestBid: liveBestBid, bestAsk: liveBestAsk, tradeEvent, heatmapLevels, heatmapBucketSize }),
        [bids, asks, walls, currentPrice, liveBestBid, liveBestAsk, tradeEvent, heatmapLevels, heatmapBucketSize]
    );
    const noopCallback = useCallback(() => {}, []);


    const maxTotal = useMemo(() => {
        const isMobileBookVisible = isPhoneMobileUI && isMobileSplitOpen && mobileSplitTab === 'book';
        if (deviceProfile.isThermalGuardActive && !isOrderBookModalOpen && !isDockedDomOpen && !isMobileBookVisible) return 1;
        const maxBid = bids.length > 0 ? bids[bids.length - 1].total : 0;
        const maxAsk = asks.length > 0 ? asks[asks.length - 1].total : 0;
        return Math.max(maxBid, maxAsk, 1); // Avoid division by zero
    }, [bids, asks, deviceProfile.isThermalGuardActive, isOrderBookModalOpen, isDockedDomOpen, isPhoneMobileUI, isMobileSplitOpen, mobileSplitTab]);

    const handleApplyWorkspacePreset = useCallback(
        (preset: Exclude<HeatmapWorkspacePreset, 'custom'>) => {
            setWorkspacePreset(preset);
            try {
                localStorage.setItem('cosmo_orderflow_workspace_preset_v1', preset);
            } catch {}

            if (preset === 'scalping') {
                handleActiveChartSettingsChange({
                    ...activeChartSettings,
                    showHeatmap: true,
                    showFootprint: false,
                    showVPVR: false,
                    showCVD: true,
                });
                onAdvancedMetricsChange({
                    showTradeBubbles: true,
                    showSpoofingDetection: false,
                });
                setShowLastPriceLine(true);
                setShowBidAsk(true);
                setShowCrosshairDelta(true);
                try {
                    localStorage.setItem('orderflow_show_last_price_line', 'true');
                    localStorage.setItem('orderflow_show_bid_ask', 'true');
                    localStorage.setItem('orderflow_show_crosshair_delta', 'true');
                } catch {}
                if (!deviceProfile.isPhoneMobileUI) {
                    setIsDockedDomOpen(true);
                    setIsOrderBookModalOpen(false);
                    try {
                        localStorage.setItem('cosmo_orderflow_docked_dom_v1', 'true');
                    } catch {}
                }
                toast.success('Scalping Mode: L2 Heatmap + Trade Bubbles + CVD + Docked DOM');
            } else if (preset === 'wallhunter') {
                handleActiveChartSettingsChange({
                    ...activeChartSettings,
                    showHeatmap: true,
                    showVPVR: true,
                    showFootprint: false,
                    showCVD: false,
                });
                onAdvancedMetricsChange({
                    showTradeBubbles: true,
                    showSpoofingDetection: true,
                });
                setShowLastPriceLine(true);
                setShowCrosshairDelta(true);
                setIsDockedDomOpen(false);
                try {
                    localStorage.setItem('orderflow_show_last_price_line', 'true');
                    localStorage.setItem('orderflow_show_crosshair_delta', 'true');
                    localStorage.setItem('cosmo_orderflow_docked_dom_v1', 'false');
                } catch {}
                toast.success('WallHunter Mode: L2 Heatmap + VPVR + Trade Bubbles + Spoofing Radar');
            } else if (preset === 'breakout_pro') {
                handleActiveChartSettingsChange({
                    ...activeChartSettings,
                    showHeatmap: false,
                    showVPVR: false,
                    showFootprint: false,
                    showCVD: true,
                    showTradingZone: true,
                    tradingZoneConfirmOnClose: true,
                    tradingZoneL2Confluence: true,
                    tradingZoneCvdFusion: true,
                    tradingZoneLiqFusion: true,
                    tradingZoneLiveForceArrow: true,
                    tradingZoneShowPreBreakout: true,
                    tradingZoneShowSlClusters: true,
                    tradingZoneFootprintConfirm: true,
                    tradingZoneSpikeShield: true,
                    tradingZoneSpikeNewsMarkers: true,
                    tradingZoneShowMtf: true,
                    tradingZoneShowHud: true,
                    tradingZoneEnableAlerts: true,
                    tradingZoneVisualStyle: 'pro',
                });
                onAdvancedMetricsChange({
                    showTradeBubbles: false,
                    showSpoofingDetection: false,
                });
                setShowLastPriceLine(true);
                setShowCrosshairDelta(true);
                setIsDockedDomOpen(false);
                try {
                    localStorage.setItem('orderflow_show_last_price_line', 'true');
                    localStorage.setItem('orderflow_show_crosshair_delta', 'true');
                    localStorage.setItem('cosmo_orderflow_docked_dom_v1', 'false');
                } catch {}
                toast.success('🛡️ Safe Breakout Pro: Auto Trading Zone + Spike Hazard Shield + News Signals');
            } else {
                handleActiveChartSettingsChange({
                    ...activeChartSettings,
                    showHeatmap: false,
                    showVPVR: false,
                    showFootprint: false,
                    showCVD: false,
                });
                onAdvancedMetricsChange({
                    showTradeBubbles: false,
                    showSpoofingDetection: false,
                });
                setShowBidAsk(false);
                setIsDockedDomOpen(false);
                setIsOrderBookModalOpen(false);
                try {
                    localStorage.setItem('orderflow_show_bid_ask', 'false');
                    localStorage.setItem('cosmo_orderflow_docked_dom_v1', 'false');
                } catch {}
                toast.success('Clean Chart Mode: Unobstructed price action');
            }
        },
        [
            activeChartSettings,
            deviceProfile.isPhoneMobileUI,
            handleActiveChartSettingsChange,
            onAdvancedMetricsChange,
        ]
    );

    // Emergency Sell Handler
    const handleEmergencySell = async (type: 'market' | 'limit') => {
        if (!selectedHudBotId || isEmergencySelling) return;
        setIsEmergencySelling(true);
        try {
            await botService.emergencySell(selectedHudBotId, type);
            toast.success(`Emergency ${type} sell triggered successfully`);
        } catch (err: any) {
            console.error(`Emergency ${type} sell failed:`, err);
            toast.error(`Emergency ${type} sell failed: ` + (err.response?.data?.detail || err.message));
        } finally {
            setIsEmergencySelling(false);
        }
    };

    const handleStopSelectedHudBot = useCallback(async () => {
        if (!selectedHudBotId || isStoppingHudBot) return;
        setIsStoppingHudBot(true);
        const finalizeStop = async (options?: { liquidatePositions?: boolean; cancelExchangeOrders?: boolean }) => {
            await botService.controlBot(selectedHudBotId, 'stop', options);
            const chartsWithBot = Object.entries(activeBotsByChartId)
                .filter(([, bId]) => bId === selectedHudBotId)
                .map(([cId]) => cId);
            chartsWithBot.forEach((cId) => removeBotForChart(cId));
            if (activeWallHunterId === selectedHudBotId) {
                setActiveWallHunterId(null);
            }
            toast.success(`WallHunter Bot #${selectedHudBotId} stopped`);
        };
        try {
            try {
                const liveState = await botService.getBotLiveState(selectedHudBotId);
                if (liveState?.has_open_position) {
                    setHudSmartStop({ botId: selectedHudBotId, liveState });
                    return;
                }
            } catch {
                // Fallback to direct stop if live-state check fails
            }
            await finalizeStop();
        } catch (err: any) {
            console.error('Failed to stop WallHunter bot', err);
            toast.error(err?.response?.data?.detail || err?.message || 'Failed to stop WallHunter bot');
        } finally {
            setIsStoppingHudBot(false);
        }
    }, [selectedHudBotId, isStoppingHudBot, activeBotsByChartId, removeBotForChart, activeWallHunterId, setActiveWallHunterId]);

    const floatingToolsCount = selectedHudBotId ? 9 : 8;
    const openFloatingToolsCount = [
        isIndicatorModalOpen,
        isTopTokensModalOpen,
        isOrderBookModalOpen,
        isAIDeploymentModalOpen,
        isManualTradeOpen,
        isAnyWallHunterModalOpen,
    ].filter(Boolean).length;

    // On phones, keep stateful modals mounted without rendering the chart-overlapping floating dock pill
    const phoneHeadlessToolsMount = isPhoneMobileUI ? (
        <div className="hidden" aria-hidden="true">
            <Suspense fallback={null}>
                <ModelPredictorModal
                    size="sm"
                    currentPrice={modalCurrentPrice}
                    onPrediction={setPredictionResult}
                    externalPrice={externalAIPrice}
                    externalOpenTrigger={externalAIOpenTrigger}
                    showCrosshairAIPredict={showCrosshairAIPredict}
                    onToggleCrosshairAIPredict={handleToggleCrosshairAIPredict}
                />
                <ManualTradeModal
                    buttonSize="sm"
                    symbol={manualTradeSymbol || activeChart?.symbol || symbol}
                    activePairId={activeChart?.id || activeChartId}
                    currentPrice={modalCurrentPrice}
                    availablePairs={modalAvailablePairs}
                    orderbookWalls={modalOrderbookWalls}
                    onSelectPair={handleModalSelectPair}
                    onApiKeyChange={setSelectedApiKeyId}
                    clickedPrice={manualTradePrice}
                    openTrigger={manualTradeTrigger}
                    closeTrigger={manualTradeCloseTrigger}
                    onClose={handleModalClose}
                    onOpenChange={setIsManualTradeOpen}
                    onChartDragBracketStart={handleModalDragBracketStart}
                    onChartDragBracketMove={handleModalDragBracketMove}
                    onChartDragBracketEnd={handleModalDragBracketEnd}
                />
                <FloatingTVChartButton
                    size="sm"
                    symbol={activeChart?.symbol || symbol}
                    exchange={activeChart?.exchange || exchange}
                    externalOpenTrigger={mobileMiniChartTrigger}
                />
            </Suspense>
        </div>
    ) : null;

    const floatingToolsNode = isPhoneMobileUI ? phoneHeadlessToolsMount : (
        <>
            {/* FLOATING TRADING COMMAND DOCK (Draggable & Viewport-Clamped) */}
            <div
                ref={dockContainerRef}
                style={{
                    transform: `translate3d(${floatingDockOffset.x}px, ${floatingDockOffset.y}px, 0)`,
                    willChange: isDraggingDock ? 'transform' : undefined,
                }}
                className="fixed bottom-4 right-3 sm:bottom-6 sm:right-6 z-[999] flex flex-col sm:flex-row items-end gap-2 pointer-events-none max-w-[calc(100vw-24px)]"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
            >
                {/* COLLAPSIBLE PRO SAAS TOOLS DRAWER (Kept mounted so ManualTradeModal/Predictor state & API keys persist when hidden) */}
                <motion.div
                    key="floating-action-tools-drawer"
                    initial={false}
                    animate={
                        isFloatingToolbarOpen
                            ? { opacity: 1, x: 0, y: 0, scale: 1 }
                            : { opacity: 0, x: 20, y: 6, scale: 0.96 }
                    }
                    transition={deviceProfile.isThermalGuardActive ? { duration: 0.14 } : { duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    style={{ pointerEvents: isFloatingToolbarOpen ? 'auto' : 'none' }}
                    aria-hidden={!isFloatingToolbarOpen}
                    inert={!isFloatingToolbarOpen}
                    className={`flex flex-wrap sm:flex-nowrap items-end justify-end transition-shadow ${
                        deviceProfile.isThermalGuardActive || !isFloatingToolbarOpen ? '' : 'backdrop-blur-2xl'
                    } ${
                        isFloatingToolbarOpen
                            ? 'gap-2.5 sm:gap-3 px-3.5 py-2.5 rounded-2xl border bg-white/95 dark:bg-[#080C15]/95 border-slate-200/90 dark:border-white/[0.12] shadow-[0_18px_48px_-8px_rgba(15,23,42,0.22)] dark:shadow-[0_22px_56px_-8px_rgba(0,0,0,0.92),0_0_0_1px_rgba(255,255,255,0.05),inset_0_1px_0_rgba(255,255,255,0.08)]'
                            : 'invisible w-0 h-0 p-0 m-0 border-0 overflow-hidden'
                    }`}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* GROUP 1: INTEL & INDICATORS */}
                    <div className="flex items-end gap-2.5 sm:pr-3 sm:border-r border-slate-200/80 dark:border-white/[0.08]">
                        {/* TECHNICAL INDICATORS */}
                        <div className="flex flex-col items-center gap-1">
                            <button
                                type="button"
                                onClick={() => setIsIndicatorModalOpen((prev) => !prev)}
                                className={`relative shrink-0 w-[40px] h-[40px] rounded-full flex items-center justify-center bg-gradient-to-br from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(20,184,166,0.35)] transition-all hover:scale-105 active:scale-95 focus:outline-none group cursor-pointer ${
                                    isIndicatorModalOpen
                                        ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-white dark:ring-offset-[#080C15]'
                                        : ''
                                }`}
                                title={isIndicatorModalOpen ? 'Close Technical Indicators' : 'Open Technical Analysis Indicators'}
                            >
                                {isIndicatorModalOpen && (
                                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white dark:border-[#080C15]" />
                                )}
                                <svg className="w-[18px] h-[18px] group-hover:scale-105 transition-transform bg-transparent" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                                </svg>
                            </button>
                            <span className={`text-[9px] font-mono font-bold leading-none ${isIndicatorModalOpen ? 'text-teal-600 dark:text-teal-300' : 'text-slate-600 dark:text-slate-300'}`}>TA Ind</span>
                        </div>

                        {/* TOP TOKENS DASHBOARD / MARKET SCANNER */}
                        <div className="flex flex-col items-center gap-1">
                            <button
                                type="button"
                                onClick={() => setIsTopTokensModalOpen((prev) => !prev)}
                                className={`relative shrink-0 w-[40px] h-[40px] rounded-full flex items-center justify-center bg-gradient-to-br from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(245,158,11,0.38)] transition-all hover:scale-105 active:scale-95 focus:outline-none group cursor-pointer ${
                                    isTopTokensModalOpen
                                        ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-white dark:ring-offset-[#080C15]'
                                        : ''
                                }`}
                                title={isTopTokensModalOpen ? 'Close Market Scanner' : 'Open Market Intelligence Scanner (Top Tokens)'}
                            >
                                {isTopTokensModalOpen && (
                                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white dark:border-[#080C15]" />
                                )}
                                <Flame className="w-[18px] h-[18px] group-hover:scale-105 transition-transform" />
                            </button>
                            <span className={`text-[9px] font-mono font-bold leading-none ${isTopTokensModalOpen ? 'text-amber-600 dark:text-amber-300' : 'text-slate-600 dark:text-slate-300'}`}>Scanner</span>
                        </div>

                        {/* LEVEL 2 ORDER BOOK */}
                        <div className="flex flex-col items-center gap-1">
                            <button
                                type="button"
                                onClick={() => setIsOrderBookModalOpen((prev) => !prev)}
                                className={`relative shrink-0 w-[40px] h-[40px] rounded-full flex items-center justify-center bg-gradient-to-br from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(14,165,233,0.38)] transition-all hover:scale-105 active:scale-95 focus:outline-none group cursor-pointer ${
                                    isOrderBookModalOpen
                                        ? 'ring-2 ring-cyan-400 ring-offset-2 ring-offset-white dark:ring-offset-[#080C15]'
                                        : ''
                                }`}
                                title={isOrderBookModalOpen ? 'Close Level 2 Order Book' : 'Open Level 2 Order Book'}
                            >
                                {isOrderBookModalOpen && (
                                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white dark:border-[#080C15]" />
                                )}
                                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="group-hover:scale-105 transition-transform"><path d="M4 6h16M4 12h16M4 18h7"/></svg>
                            </button>
                            <span className={`text-[9px] font-mono font-bold leading-none ${isOrderBookModalOpen ? 'text-cyan-600 dark:text-cyan-300' : 'text-slate-600 dark:text-slate-300'}`}>L2 Book</span>
                        </div>
                    </div>

                    {/* GROUP 2: AI & ORDER FLOW CHARTS */}
                    <div className="flex items-end gap-2.5 sm:pr-3 sm:border-r border-slate-200/80 dark:border-white/[0.08]">
                        {/* AI DEPLOYMENT */}
                        <div className="flex flex-col items-center gap-1">
                            <button
                                type="button"
                                onClick={() => setIsAIDeploymentModalOpen((prev) => !prev)}
                                className={`relative shrink-0 w-[40px] h-[40px] rounded-full flex items-center justify-center bg-gradient-to-br from-fuchsia-600 to-purple-700 hover:from-fuchsia-500 hover:to-purple-600 text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(192,38,211,0.38)] transition-all hover:scale-105 active:scale-95 focus:outline-none group cursor-pointer ${
                                    isAIDeploymentModalOpen
                                        ? 'ring-2 ring-fuchsia-400 ring-offset-2 ring-offset-white dark:ring-offset-[#080C15]'
                                        : ''
                                }`}
                                title={isAIDeploymentModalOpen ? 'Close AI Model Deployment' : 'Deploy AI Trading Model'}
                            >
                                {isAIDeploymentModalOpen && (
                                    <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white dark:border-[#080C15]" />
                                )}
                                <svg className="w-[18px] h-[18px] group-hover:scale-105 transition-transform bg-transparent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/>
                                    <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/>
                                    <path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/>
                                    <path d="M17.599 6.5a3 3 0 0 0 .399-1.375"/>
                                    <path d="M6.003 5.125A3 3 0 0 0 6.401 6.5"/>
                                    <path d="M3.477 10.896a4 4 0 0 1 .585-.396"/>
                                    <path d="M19.938 10.5a4 4 0 0 1 .585.396"/>
                                    <path d="M6 18a4 4 0 0 1-1.967-.516"/>
                                    <path d="M19.967 17.484A4 4 0 0 1 18 18"/>
                                </svg>
                            </button>
                            <span className={`text-[9px] font-mono font-bold leading-none ${isAIDeploymentModalOpen ? 'text-fuchsia-600 dark:text-fuchsia-300' : 'text-slate-600 dark:text-slate-300'}`}>AI Bot</span>
                        </div>

                        {/* ALGO PREDICTOR MODAL */}
                        <div className="flex flex-col items-center gap-1">
                            <Suspense fallback={null}>
                                <ModelPredictorModal
                                    size="sm"
                                    currentPrice={modalCurrentPrice}
                                    onPrediction={setPredictionResult}
                                    externalPrice={externalAIPrice}
                                    externalOpenTrigger={externalAIOpenTrigger}
                                    showCrosshairAIPredict={showCrosshairAIPredict}
                                    onToggleCrosshairAIPredict={handleToggleCrosshairAIPredict}
                                />
                            </Suspense>
                            <span className="text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300 leading-none">Predict</span>
                        </div>

                        {/* FLOATING ORDER FLOW CHART */}
                        <div className="flex flex-col items-center gap-1">
                            <div className="w-[40px] h-[40px] relative shrink-0 flex items-center justify-center">
                                {(isFloatingToolbarOpen || !deviceProfile.isThermalGuardActive) && (
                                    <FloatingTVChartButton size="sm" symbol={activeChart?.symbol || symbol} exchange={activeChart?.exchange || exchange} />
                                )}
                            </div>
                            <span className="text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300 leading-none">Chart</span>
                        </div>
                    </div>

                    {/* GROUP 3: EXECUTION & BOTS */}
                    <div className="flex items-end gap-2.5">
                        {/* MANUAL TRADE TERMINAL */}
                        <div className="flex flex-col items-center gap-1">
                            <div className="w-[40px] h-[40px] relative shrink-0 flex items-center justify-center">
                                <Suspense fallback={null}>
                                    <ManualTradeModal
                                        buttonSize="sm"
                                        symbol={manualTradeSymbol || activeChart?.symbol || symbol}
                                        activePairId={activeChart?.id || activeChartId}
                                        currentPrice={modalCurrentPrice}
                                        availablePairs={modalAvailablePairs}
                                        orderbookWalls={modalOrderbookWalls}
                                        onSelectPair={handleModalSelectPair}
                                        onApiKeyChange={setSelectedApiKeyId}
                                        clickedPrice={manualTradePrice}
                                        openTrigger={manualTradeTrigger}
                                        onClose={handleModalClose}
                                        onOpenChange={setIsManualTradeOpen}
                                        onChartDragBracketStart={handleModalDragBracketStart}
                                        onChartDragBracketMove={handleModalDragBracketMove}
                                        onChartDragBracketEnd={handleModalDragBracketEnd}
                                    />
                                </Suspense>
                            </div>
                            <span className={`text-[9px] font-mono font-extrabold leading-none ${isManualTradeOpen ? 'text-emerald-600 dark:text-emerald-300' : 'text-cyan-600 dark:text-cyan-300'}`}>Trade</span>
                        </div>

                        {/* WALLHUNTER BOT CONTROLS */}
                        {selectedHudBotId ? (
                            <>
                                <div className="flex flex-col items-center gap-1">
                                    <button
                                        type="button"
                                        onClick={() => setIsWallHunterOpen((prev) => !prev)}
                                        className={`group relative w-[40px] h-[40px] rounded-full flex items-center justify-center bg-gradient-to-br from-indigo-500 to-violet-600 hover:from-indigo-400 hover:to-violet-500 text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(99,102,241,0.42)] transition-all hover:scale-105 active:scale-95 cursor-pointer shrink-0 ${
                                            isWallHunterOpen
                                                ? 'ring-2 ring-indigo-400 ring-offset-2 ring-offset-white dark:ring-offset-[#080C15]'
                                                : ''
                                        }`}
                                        title="Update WallHunter Config"
                                    >
                                        {isWallHunterOpen && (
                                            <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white dark:border-[#080C15]" />
                                        )}
                                        <svg className="w-[18px] h-[18px] group-hover:rotate-12 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                        </svg>
                                    </button>
                                    <span className="text-[9px] font-mono font-extrabold text-indigo-600 dark:text-indigo-300 leading-none">Edit Bot</span>
                                </div>
                                <div className="flex flex-col items-center gap-1">
                                    <button
                                        type="button"
                                        disabled={isStoppingHudBot}
                                        onClick={async () => {
                                            if (!selectedHudBotId || isStoppingHudBot) return;
                                            setIsStoppingHudBot(true);
                                            const finalizeStop = async (options?: { liquidatePositions?: boolean; cancelExchangeOrders?: boolean }) => {
                                                await botService.controlBot(selectedHudBotId, 'stop', options);
                                                const chartsWithBot = Object.entries(activeBotsByChartId).filter(([, bId]) => bId === selectedHudBotId).map(([cId]) => cId);
                                                chartsWithBot.forEach(cId => removeBotForChart(cId));
                                                if (activeWallHunterId === selectedHudBotId) {
                                                    setActiveWallHunterId(null);
                                                }
                                                toast.success(`WallHunter Bot #${selectedHudBotId} stopped`);
                                            };
                                            try {
                                                try {
                                                    const liveState = await botService.getBotLiveState(selectedHudBotId);
                                                    if (liveState?.has_open_position) {
                                                        setHudSmartStop({ botId: selectedHudBotId, liveState });
                                                        return;
                                                    }
                                                } catch {
                                                    // Fallback to direct stop if live-state check fails
                                                }
                                                await finalizeStop();
                                            } catch (err: any) {
                                                console.error('Failed to stop WallHunter bot', err);
                                                toast.error(err?.response?.data?.detail || err?.message || 'Failed to stop WallHunter bot');
                                            } finally {
                                                setIsStoppingHudBot(false);
                                            }
                                        }}
                                        className="group relative w-[40px] h-[40px] rounded-full flex items-center justify-center bg-gradient-to-br from-rose-500 to-red-600 hover:from-rose-400 hover:to-red-500 text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(244,63,94,0.42)] transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-wait cursor-pointer shrink-0"
                                        title={isStoppingHudBot ? 'Stopping WallHunter Bot...' : 'Stop WallHunter Bot'}
                                    >
                                        {isStoppingHudBot ? (
                                            <Loader2 className="w-[18px] h-[18px] animate-spin" />
                                        ) : (
                                            <svg className="w-[18px] h-[18px] group-hover:rotate-90 transition-transform duration-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12" />
                                            </svg>
                                        )}
                                    </button>
                                    <span className="text-[9px] font-mono font-extrabold text-rose-600 dark:text-rose-400 leading-none">
                                        {isStoppingHudBot ? 'Stopping' : 'Stop Bot'}
                                    </span>
                                </div>
                            </>
                        ) : (
                            <div className="flex flex-col items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setIsWallHunterOpen((prev) => !prev)}
                                    className={`relative w-[40px] h-[40px] rounded-full flex items-center justify-center bg-gradient-to-br from-yellow-400 via-amber-500 to-orange-600 hover:from-yellow-300 hover:to-orange-500 text-white border border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.32),0_4px_14px_rgba(245,158,11,0.42)] transition-all hover:scale-105 active:scale-95 cursor-pointer shrink-0 group ${
                                        isWallHunterOpen
                                            ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-white dark:ring-offset-[#080C15]'
                                            : ''
                                    }`}
                                    title="Deploy WallHunter Bot"
                                >
                                    {isWallHunterOpen && (
                                        <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white dark:border-[#080C15]" />
                                    )}
                                    <Zap className="w-[18px] h-[18px] group-hover:rotate-12 transition-transform" />
                                </button>
                                <span className="text-[9px] font-mono font-extrabold text-amber-600 dark:text-amber-300 leading-none">WallBot</span>
                            </div>
                        )}
                    </div>
                </motion.div>

                {/* PRO SAAS COMMAND LAUNCHER PILL + DRAG GRIP */}
                <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
                    <button
                        type="button"
                        onPointerDown={handleStartDockDrag}
                        onDoubleClick={() => {
                            setFloatingDockOffset({ x: 0, y: 0 });
                            try {
                                localStorage.removeItem(FLOATING_DOCK_POS_KEY);
                            } catch {}
                        }}
                        style={{ touchAction: 'none' }}
                        title="Drag Command Dock (double-click to reset)"
                        className={`p-2 rounded-full bg-white/95 dark:bg-[#080C15]/95 border border-slate-200/90 dark:border-white/[0.14] text-slate-500 dark:text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-300 shadow-lg dark:shadow-[0_10px_28px_rgba(0,0,0,0.85)] transition-colors ${
                            isDraggingDock ? 'cursor-grabbing text-cyan-500' : 'cursor-grab'
                        }`}
                    >
                        <GripVertical className="w-3.5 h-3.5" />
                    </button>

                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            handleToggleFloatingTools();
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                        className={`relative shrink-0 rounded-full flex items-center gap-2 transition-all duration-200 active:scale-95 group cursor-pointer ${
                            deviceProfile.isThermalGuardActive ? '' : 'backdrop-blur-2xl'
                        } ${
                            isFloatingToolbarOpen
                                ? 'px-3.5 py-2 bg-white/95 dark:bg-[#080C15]/95 hover:bg-slate-50 dark:hover:bg-[#111827] border border-slate-200/90 dark:border-white/[0.15] text-slate-800 dark:text-slate-100 shadow-lg dark:shadow-[0_12px_32px_rgba(0,0,0,0.88)]'
                                : 'pl-1.5 pr-3.5 py-1.5 bg-white/95 dark:bg-[#080C15]/95 hover:bg-slate-50 dark:hover:bg-[#111827] border border-slate-300/90 dark:border-cyan-400/40 text-slate-900 dark:text-white shadow-[0_10px_28px_rgba(15,23,42,0.16)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.9),0_0_20px_rgba(6,182,212,0.2)] hover:scale-[1.02]'
                        }`}
                        title={isFloatingToolbarOpen ? 'Hide Trading & Bot Command Dock' : 'Show Floating Trading & Bot Tools'}
                    >
                        {!isFloatingToolbarOpen && !hasDiscoveredFloatingTools && (
                            <span className="absolute -top-1 -right-1 flex h-3 w-3 pointer-events-none">
                                {!deviceProfile.isThermalGuardActive && (
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-80" />
                                )}
                                <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-500 border border-white dark:border-[#080C15]" />
                            </span>
                        )}

                        {isFloatingToolbarOpen ? (
                            <>
                                <X className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
                                <span className="text-[11px] font-mono font-bold uppercase tracking-wider">Hide Tools</span>
                                <ChevronRight className="w-3.5 h-3.5 opacity-75" />
                            </>
                        ) : (
                            <>
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-slate-900 to-slate-700 dark:from-cyan-500 dark:to-blue-600 flex items-center justify-center text-white shadow-sm shrink-0">
                                    {selectedHudBotId ? (
                                        <Zap className={`w-4 h-4 fill-amber-300 text-amber-300 ${deviceProfile.isThermalGuardActive ? '' : 'animate-pulse'}`} />
                                    ) : (
                                        <SlidersHorizontal className="w-4 h-4 group-hover:rotate-12 transition-transform" />
                                    )}
                                </div>
                                <div className="flex flex-col text-left min-w-0 leading-tight">
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-[11.5px] font-bold tracking-tight whitespace-nowrap">
                                            Trade & Bot Tools
                                        </span>
                                        {selectedHudBotId ? (
                                            <span className={`px-1.5 py-[2px] rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[8.5px] font-mono font-bold uppercase leading-none ${deviceProfile.isThermalGuardActive ? '' : 'animate-pulse'}`}>
                                                BOT LIVE
                                            </span>
                                        ) : openFloatingToolsCount > 0 ? (
                                            <span className="px-1.5 py-[2px] rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[9px] font-mono font-bold leading-none">
                                                {openFloatingToolsCount} ON
                                            </span>
                                        ) : (
                                            <span className="px-1.5 py-[2px] rounded bg-slate-200/80 dark:bg-cyan-500/15 border border-slate-300/80 dark:border-cyan-500/30 text-slate-700 dark:text-cyan-300 text-[9px] font-mono font-bold leading-none">
                                                {floatingToolsCount}
                                            </span>
                                        )}
                                    </div>
                                    <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                        Scanner • Trade • WallBot • L2
                                    </span>
                                </div>
                                <ChevronLeft className="w-4 h-4 text-slate-400 dark:text-cyan-400 shrink-0 group-hover:-translate-x-0.5 transition-transform" />
                            </>
                        )}
                    </button>
                </div>
            </div>
        </>
    );

    // ── Live L2 Orderbook Imbalance & Nearest Whale Wall Radar Telemetry ──
    const activeDisplayPrice = useMemo(() => {
        if (activeChart && activeChart.id !== 'main') {
            return chartPrices[activeChart.id] || currentPrice || 0;
        }
        return currentPrice || 0;
    }, [activeChart, chartPrices, currentPrice]);

    const shouldComputeL2Radar = isPhoneMobileUI
        ? showMobileRadarRibbon || (isMobileSplitOpen && mobileSplitTab === 'walls')
        : showSubNav;

    // Decouple L2 Depth & Wall filtering/sorting from high-frequency currentPrice ticks
    // and skip completely whenever the radar/deck is hidden.
    const l2DepthAndWallsSummary = useMemo(() => {
        if (!shouldComputeL2Radar) {
            return {
                bidDomPct: 50,
                sortedBuyWalls: [] as { price: number; type: 'buy' | 'sell'; size?: number }[],
                sortedSellWalls: [] as { price: number; type: 'buy' | 'sell'; size?: number }[],
                totalWalls: 0,
            };
        }
        const topBids = bids.slice(0, 25);
        const topAsks = asks.slice(0, 25);
        const bidVol = topBids.reduce((s, b: any) => s + Number(b.size || b.amount || 0), 0);
        const askVol = topAsks.reduce((s, a: any) => s + Number(a.size || a.amount || 0), 0);
        const totalVol = bidVol + askVol;
        const bidDomPct = totalVol > 0 ? (bidVol / totalVol) * 100 : 50;

        let activeWallsList: { price: number; type: 'buy' | 'sell'; size?: number }[] = [];
        if (activeChart && activeChart.id !== 'main' && chartWallsMapRef.current[activeChart.id]?.length) {
            activeWallsList = chartWallsMapRef.current[activeChart.id];
        } else if (volumeThreshold > 0) {
            asks.forEach((ask: any) => {
                const val = volumeMode === 'quote' ? ask.size * ask.price : ask.size;
                if (val >= volumeThreshold) {
                    activeWallsList.push({ price: ask.price, type: 'sell', size: ask.size });
                }
            });
            bids.forEach((bid: any) => {
                const val = volumeMode === 'quote' ? bid.size * bid.price : bid.size;
                if (val >= volumeThreshold) {
                    activeWallsList.push({ price: bid.price, type: 'buy', size: bid.size });
                }
            });
        } else {
            activeWallsList = (walls || []) as { price: number; type: 'buy' | 'sell'; size?: number }[];
        }

        const sortedBuyWalls = activeWallsList
            .filter((w) => w.type === 'buy')
            .sort((a, b) => b.price - a.price);
        const sortedSellWalls = activeWallsList
            .filter((w) => w.type === 'sell')
            .sort((a, b) => a.price - b.price);

        return {
            bidDomPct,
            sortedBuyWalls,
            sortedSellWalls,
            totalWalls: activeWallsList.length,
        };
    }, [bids, asks, walls, activeChart, volumeThreshold, volumeMode, chartWallsTick, shouldComputeL2Radar]);

    // Under thermal guard (Redmi Pad 2 Pro / phones), quantize reference price to 4 sig-figs so sub-tick jitters don't churn radar distances
    const radarRefPrice = useMemo(() => {
        const raw = activeDisplayPrice || currentPrice || 0;
        if (!deviceProfile.isThermalGuardActive || raw <= 0) return raw;
        return Number(raw.toPrecision(4));
    }, [activeDisplayPrice, currentPrice, deviceProfile.isThermalGuardActive]);

    const l2RadarTelemetry = useMemo(() => {
        if (!shouldComputeL2Radar) {
            return {
                bidDomPct: 50,
                nearestSupport: null,
                nearestResistance: null,
                nearestSupportUsd: '',
                nearestResistanceUsd: '',
                supportDistPct: null,
                resistDistPct: null,
                totalWalls: 0,
                sortedBuyWalls: [] as { price: number; type: 'buy' | 'sell'; size?: number }[],
                sortedSellWalls: [] as { price: number; type: 'buy' | 'sell'; size?: number }[],
            };
        }

        const refPx = radarRefPrice;
        const nearestSupport =
            l2DepthAndWallsSummary.sortedBuyWalls.find((w) => refPx <= 0 || w.price <= refPx) || null;
        const nearestResistance =
            l2DepthAndWallsSummary.sortedSellWalls.find((w) => refPx <= 0 || w.price >= refPx) || null;

        const supportDistPct =
            nearestSupport && refPx > 0 ? ((refPx - nearestSupport.price) / refPx) * 100 : null;
        const resistDistPct =
            nearestResistance && refPx > 0
                ? ((nearestResistance.price - refPx) / refPx) * 100
                : null;

        const formatCompactWallUsd = (w: { price: number; size?: number } | null) => {
            if (!w || !w.size) return '';
            const usd = w.price * Number(w.size || 0);
            if (usd >= 1_000_000) return `$${(usd / 1_000_000).toFixed(1)}M`;
            if (usd >= 1_000) return `$${(usd / 1_000).toFixed(0)}K`;
            return `$${usd.toFixed(0)}`;
        };

        return {
            bidDomPct: l2DepthAndWallsSummary.bidDomPct,
            nearestSupport,
            nearestResistance,
            nearestSupportUsd: formatCompactWallUsd(nearestSupport),
            nearestResistanceUsd: formatCompactWallUsd(nearestResistance),
            supportDistPct,
            resistDistPct,
            totalWalls: l2DepthAndWallsSummary.totalWalls,
            sortedBuyWalls: l2DepthAndWallsSummary.sortedBuyWalls,
            sortedSellWalls: l2DepthAndWallsSummary.sortedSellWalls,
        };
    }, [l2DepthAndWallsSummary, radarRefPrice, shouldComputeL2Radar]);

    const handleSnapPriceToManualTrade = useCallback(
        (px: number, label?: string) => {
            handleManualTradeClick(activeChartId, activeChart?.symbol || symbol, px);
            setManualTradeTrigger(Date.now());
            toast.success(
                label
                    ? `Snapped ${label} @ $${formatDisplayPrice(px)}`
                    : `Snapped L2 price $${formatDisplayPrice(px)} to Manual Trade`
            );
        },
        [activeChartId, activeChart?.symbol, symbol, handleManualTradeClick]
    );

    const handleToggleHeatmapSetting = useCallback(() => {
        setWorkspacePreset('custom');
        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
        handleActiveChartSettingsChange({
            ...activeChartSettings,
            showHeatmap: !activeChartSettings.showHeatmap,
        });
    }, [activeChartSettings, handleActiveChartSettingsChange]);

    const handleToggleVpvrSetting = useCallback(() => {
        setWorkspacePreset('custom');
        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
        handleActiveChartSettingsChange({
            ...activeChartSettings,
            showVPVR: !activeChartSettings.showVPVR,
        });
    }, [activeChartSettings, handleActiveChartSettingsChange]);

    const handleToggleFootprintSetting = useCallback(() => {
        setWorkspacePreset('custom');
        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
        handleActiveChartSettingsChange({
            ...activeChartSettings,
            showFootprint: !activeChartSettings.showFootprint,
        });
    }, [activeChartSettings, handleActiveChartSettingsChange]);

    const handleToggleCvdSetting = useCallback(() => {
        setWorkspacePreset('custom');
        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
        handleActiveChartSettingsChange({
            ...activeChartSettings,
            showCVD: !activeChartSettings.showCVD,
        });
    }, [activeChartSettings, handleActiveChartSettingsChange]);

    const handleBatchUpdateChartLayers = useCallback((updates: ChartLayersBatchUpdates) => {
        const chartPatch: Partial<IndicatorSettings> = {};
        if (updates.showHeatmap !== undefined) chartPatch.showHeatmap = updates.showHeatmap;
        if (updates.showVPVR !== undefined) chartPatch.showVPVR = updates.showVPVR;
        if (updates.showFootprint !== undefined) chartPatch.showFootprint = updates.showFootprint;
        if (updates.showCVD !== undefined) chartPatch.showCVD = updates.showCVD;

        if (Object.keys(chartPatch).length > 0) {
            setWorkspacePreset('custom');
            try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
            handleActiveChartSettingsChange({
                ...activeChartSettings,
                ...chartPatch,
            });
        }
        if (updates.showLastPriceLine !== undefined) {
            setShowLastPriceLine(updates.showLastPriceLine);
            try { localStorage.setItem('orderflow_show_last_price_line', JSON.stringify(updates.showLastPriceLine)); } catch {}
        }
        if (updates.showBidAsk !== undefined) {
            setShowBidAsk(updates.showBidAsk);
            try { localStorage.setItem('orderflow_show_bid_ask', JSON.stringify(updates.showBidAsk)); } catch {}
        }
        if (updates.showMarkPrice !== undefined) {
            setShowMarkPrice(updates.showMarkPrice);
            try { localStorage.setItem('orderflow_show_mark_price', JSON.stringify(updates.showMarkPrice)); } catch {}
        }
        if (updates.showCrosshairDelta !== undefined) {
            setShowCrosshairDelta(updates.showCrosshairDelta);
            try { localStorage.setItem('orderflow_show_crosshair_delta', JSON.stringify(updates.showCrosshairDelta)); } catch {}
        }
    }, [activeChartSettings, handleActiveChartSettingsChange]);

    return (
        <div
            data-viewport-lock={!isPhoneMobileUI ? 'true' : undefined}
            className={`relative flex flex-col h-full bg-slate-100 dark:bg-[#05070B] text-slate-900 dark:text-white overflow-hidden ${isPhoneMobileUI ? 'rounded-none border-0 shadow-none' : 'rounded-2xl border border-slate-200 dark:border-white/[0.08] shadow-sm'}`}
        >
            {/* ── DEDICATED PRO SAAS MOBILE TOP HEADER & QUICK STRIP (Strictly Phone Only) ── */}
            {isPhoneMobileUI ? (
                <MobileWallHunterHeader
                    symbol={activeChart?.symbol || symbol}
                    exchange={activeChart?.exchange || exchange}
                    interval={activeChart?.interval || interval}
                    activeDisplayPrice={activeDisplayPrice}
                    lastPriceSide={lastPriceSide}
                    onSymbolChange={(nextSym) => updateChart(activeChartId, { symbol: nextSym })}
                    onExchangeChange={(nextEx) => updateChart(activeChartId, { exchange: nextEx })}
                    onIntervalChange={(nextTf) => updateChart(activeChartId, { interval: nextTf })}
                    activeChartSettings={activeChartSettings}
                    onActiveChartSettingsChange={handleActiveChartSettingsChange}
                    onActiveChartReset={handleActiveChartReset}
                    activeChartLabel={allCharts.length > 1 ? activeChartLabel : undefined}
                    hidePriceScale={hidePriceScale}
                    onToggleHidePriceScale={handleToggleHidePriceScale}
                    isSplitOpen={isMobileSplitOpen}
                    onToggleSplit={handleToggleMobileSplit}
                    onRequestFullscreen={() => setMobileFullscreenReq((n) => n + 1)}
                    isTradingViewMode={mobileTradingViewMode}
                    showTradingZone={Boolean(activeChartSettings.showTradingZone)}
                    onToggleTradingZone={() => {
                        setWorkspacePreset('custom');
                        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
                        handleActiveChartSettingsChange({
                            ...activeChartSettings,
                            showTradingZone: !activeChartSettings.showTradingZone,
                        });
                    }}
                    onToggleTradingViewMode={setMobileTradingViewMode}
                    showHeatmap={Boolean(activeChartSettings.showHeatmap)}
                    showVPVR={Boolean(activeChartSettings.showVPVR)}
                    showFootprint={Boolean(activeChartSettings.showFootprint)}
                    showCVD={Boolean(activeChartSettings.showCVD)}
                    showBidAsk={showBidAsk}
                    onToggleHeatmap={handleToggleHeatmapSetting}
                    onToggleVPVR={handleToggleVpvrSetting}
                    onToggleFootprint={handleToggleFootprintSetting}
                    onToggleCVD={handleToggleCvdSetting}
                    onToggleBidAsk={handleToggleBidAsk}
                    l2Radar={l2RadarTelemetry}
                    showRadarRibbon={showMobileRadarRibbon}
                    onToggleRadarRibbon={handleToggleMobileRadarRibbon}
                    onSnapWallPrice={handleSnapPriceToManualTrade}
                />
            ) : (
            <div className="relative shrink-0 z-30">
            {isPhoneMobileUI && (
                <div className="cosmo-mobile-topbar flex items-center justify-between gap-1 px-2 py-1 min-h-[30px] bg-white dark:bg-[#090D16] border-b border-slate-200 dark:border-white/[0.08] shrink-0">
                    <button
                        type="button"
                        onClick={() => {
                            const next = !showSubNav;
                            if (!next && toolbarRef.current) {
                                toolbarRef.current.style.overflow = 'hidden';
                            }
                            setShowSubNav(next);
                            try { localStorage.setItem('heatmapSubNavVisiblePhone', String(next)); } catch {}
                        }}
                        className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden text-left cursor-pointer"
                        title="Tap to toggle Mobile L2 Command Deck"
                    >
                        <span className="text-[10.5px] font-mono font-bold text-slate-900 dark:text-white truncate leading-none">
                            {(activeChart?.symbol || symbol).replace(/:.*/, '')}
                        </span>
                        <span className="shrink-0 text-[9px] font-mono font-semibold tabular-nums px-1 py-[2px] rounded bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-200 leading-none">
                            {activeChart?.interval || interval}
                        </span>
                        <span className={`shrink-0 text-[10.5px] font-mono font-bold tabular-nums leading-none ${lastPriceSide === 'buy' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            ${formatDisplayPrice(activeDisplayPrice)}
                        </span>
                        <div className="shrink-0">
                            <LiveChangeBadge compact exchange={activeChart?.exchange || exchange} symbol={activeChart?.symbol || symbol} />
                        </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                setManualTradePrice(null);
                                setManualTradeTrigger(Date.now());
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-[3px] rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[9.5px] font-mono font-bold uppercase cursor-pointer transition-colors active:scale-95 whitespace-nowrap leading-none"
                        >
                            <Zap className="w-2.5 h-2.5 shrink-0" />
                            <span>Trade</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                const next = !showSubNav;
                                if (!next && toolbarRef.current) {
                                    toolbarRef.current.style.overflow = 'hidden';
                                }
                                setShowSubNav(next);
                                try { localStorage.setItem('heatmapSubNavVisiblePhone', String(next)); } catch {}
                            }}
                            className={`inline-flex items-center gap-0.5 px-1.5 py-[3px] rounded-md text-[9.5px] font-mono font-semibold border transition-colors cursor-pointer whitespace-nowrap leading-none ${
                                showSubNav
                                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:border-slate-100'
                                    : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08]'
                            }`}
                        >
                            <span>{showSubNav ? 'Hide' : 'Deck'}</span>
                            <ChevronDown className={`w-2.5 h-2.5 transition-transform duration-200 ${showSubNav ? 'rotate-180' : ''}`} />
                        </button>
                    </div>
                </div>
            )}

            {/* ── Animated Institutional SaaS Command Deck (Floats over chart on 9:16 Phones; inline on PC/Tablet) ── */}
            <div
                ref={toolbarRef}
                onTransitionEnd={() => {
                    if (showSubNav && toolbarRef.current) {
                        toolbarRef.current.style.overflow = isPhoneMobileUI ? 'auto' : 'visible';
                    }
                }}
                style={
                    isPhoneMobileUI
                        ? {
                              position: 'absolute',
                              top: '100%',
                              left: 0,
                              right: 0,
                              zIndex: 45,
                              overflow: showSubNav ? 'auto' : 'hidden',
                              maxHeight: showSubNav ? '62dvh' : '0px',
                              opacity: showSubNav ? 1 : 0,
                              pointerEvents: showSubNav ? 'auto' : 'none',
                              boxShadow: showSubNav ? '0 18px 42px -8px rgba(0, 0, 0, 0.72)' : 'none',
                              transition: deviceProfile.isThermalGuardActive ? 'none' : 'max-height 0.24s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.2s ease',
                          }
                        : {
                              position: 'relative',
                              zIndex: 30,
                              overflow: showSubNav ? 'visible' : 'hidden',
                              maxHeight: showSubNav ? '500px' : '0px',
                              opacity: showSubNav ? 1 : 0,
                              transition: deviceProfile.isThermalGuardActive ? 'none' : 'max-height 0.32s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.25s ease',
                              willChange: deviceProfile.isThermalGuardActive ? 'auto' : 'max-height, opacity',
                          }
                }
            >
                {isPhoneMobileUI ? (
                    /* ── Dedicated Ultra-Slim Floating Portrait 9:16 Phone Command Deck (Zero impact on PC/Tablet) ── */
                    <header className="cosmo-mobile-command-deck relative z-20 flex-shrink-0 flex flex-col gap-1.5 px-2 py-1.5 border-b border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#090D16]">
                        {/* Row 1: Pair + Timeframe + Indicators (Clean 3-Slot Non-Overlapping Grid) */}
                        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-1">
                            <HeatmapSymbolSelector
                                compact
                                fullWidth
                                symbol={symbol}
                                exchange={exchange}
                                onSymbolChange={setSymbol}
                                onExchangeChange={setExchange}
                            />
                            <TimeframeSelector compact interval={interval} onIntervalChange={setInterval} />
                            <IndicatorSelector
                                compact
                                usePortal
                                chartLabel={allCharts.length > 1 ? activeChartLabel : undefined}
                                settings={activeChartSettings}
                                onSettingsChange={handleActiveChartSettingsChange}
                                onResetAll={handleActiveChartReset}
                            />
                        </div>

                        {/* Row 2: Phone-Native L2 Bid/Ask Imbalance & 1-Tap Whale Wall Snap Radar */}
                        <div className="p-1.5 rounded-lg bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08] space-y-1">
                            <div className="flex items-center gap-1.5">
                                <span className="text-[9px] font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0 whitespace-nowrap leading-none">
                                    {l2RadarTelemetry.bidDomPct.toFixed(0)}% B
                                </span>
                                <div className="flex-1 h-1 rounded-full bg-rose-500/35 overflow-hidden flex">
                                    <div
                                        className="h-full bg-emerald-500"
                                        style={{ width: `${Math.min(96, Math.max(4, l2RadarTelemetry.bidDomPct))}%` }}
                                    />
                                </div>
                                <span className="text-[9px] font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400 shrink-0 whitespace-nowrap leading-none">
                                    {(100 - l2RadarTelemetry.bidDomPct).toFixed(0)}% A
                                </span>
                            </div>

                            <div className="grid grid-cols-2 gap-1">
                                <button
                                    type="button"
                                    disabled={!l2RadarTelemetry.nearestSupport}
                                    onClick={() => {
                                        if (!l2RadarTelemetry.nearestSupport) return;
                                        handleManualTradeClick(
                                            activeChartId,
                                            activeChart?.symbol || symbol,
                                            l2RadarTelemetry.nearestSupport.price
                                        );
                                        setManualTradeTrigger(Date.now());
                                        toast.success(
                                            `Snapped Buy Support Wall @ $${formatDisplayPrice(l2RadarTelemetry.nearestSupport.price)} (${l2RadarTelemetry.nearestSupportUsd})`
                                        );
                                    }}
                                    className={`w-full min-w-0 whitespace-nowrap overflow-hidden px-1.5 py-[3px] rounded-md border text-[9px] font-mono font-semibold tabular-nums flex items-center justify-between gap-1 transition-colors ${
                                        l2RadarTelemetry.nearestSupport
                                            ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300 cursor-pointer active:scale-95'
                                            : 'bg-white/60 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-400 dark:text-slate-500 opacity-60 cursor-default'
                                    }`}
                                >
                                    <span className="inline-flex items-center gap-1 min-w-0 truncate">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                        <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">Sup</span>
                                        <span className="font-bold truncate">
                                            {l2RadarTelemetry.nearestSupport
                                                ? `$${formatDisplayPrice(l2RadarTelemetry.nearestSupport.price)}`
                                                : 'None'}
                                        </span>
                                    </span>
                                    {l2RadarTelemetry.nearestSupportUsd && (
                                        <span className="px-1 py-[1px] rounded bg-emerald-500/15 text-[8px] font-semibold tabular-nums leading-none shrink-0">
                                            {l2RadarTelemetry.nearestSupportUsd}
                                        </span>
                                    )}
                                </button>

                                <button
                                    type="button"
                                    disabled={!l2RadarTelemetry.nearestResistance}
                                    onClick={() => {
                                        if (!l2RadarTelemetry.nearestResistance) return;
                                        handleManualTradeClick(
                                            activeChartId,
                                            activeChart?.symbol || symbol,
                                            l2RadarTelemetry.nearestResistance.price
                                        );
                                        setManualTradeTrigger(Date.now());
                                        toast.success(
                                            `Snapped Sell Resistance Wall @ $${formatDisplayPrice(l2RadarTelemetry.nearestResistance.price)} (${l2RadarTelemetry.nearestResistanceUsd})`
                                        );
                                    }}
                                    className={`w-full min-w-0 whitespace-nowrap overflow-hidden px-1.5 py-[3px] rounded-md border text-[9px] font-mono font-semibold tabular-nums flex items-center justify-between gap-1 transition-colors ${
                                        l2RadarTelemetry.nearestResistance
                                            ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300 cursor-pointer active:scale-95'
                                            : 'bg-white/60 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-400 dark:text-slate-500 opacity-60 cursor-default'
                                    }`}
                                >
                                    <span className="inline-flex items-center gap-1 min-w-0 truncate">
                                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                                        <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">Res</span>
                                        <span className="font-bold truncate">
                                            {l2RadarTelemetry.nearestResistance
                                                ? `$${formatDisplayPrice(l2RadarTelemetry.nearestResistance.price)}`
                                                : 'None'}
                                        </span>
                                    </span>
                                    {l2RadarTelemetry.nearestResistanceUsd && (
                                        <span className="px-1 py-[1px] rounded bg-rose-500/15 text-[8px] font-semibold tabular-nums leading-none shrink-0">
                                            {l2RadarTelemetry.nearestResistanceUsd}
                                        </span>
                                    )}
                                </button>
                            </div>
                        </div>

                        {/* Row 3: 4-Column Bot & Utility Action Grid */}
                        <div className="grid grid-cols-4 gap-1">
                            <button
                                type="button"
                                onClick={() => setIsWallHunterOpen(true)}
                                className={`inline-flex items-center justify-center gap-1 px-1 py-1 rounded-lg border text-[9.5px] font-mono font-semibold tabular-nums cursor-pointer transition-colors active:scale-95 whitespace-nowrap min-w-0 ${
                                    selectedHudBotId
                                        ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-amber-500/10 border-amber-500/35 text-amber-700 dark:text-amber-300'
                                }`}
                            >
                                <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                        selectedHudBotId ? 'bg-emerald-500' : 'bg-amber-500'
                                    }`}
                                />
                                <span className="truncate">
                                    {selectedHudBotId ? `Bot #${selectedHudBotId}` : 'WallBot'}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsOrderBookModalOpen((v) => !v)}
                                className={`inline-flex items-center justify-center px-1 py-1 rounded-lg border text-[9.5px] font-mono font-semibold transition-colors cursor-pointer active:scale-95 whitespace-nowrap ${
                                    isOrderBookModalOpen
                                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:border-slate-100'
                                        : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                                }`}
                            >
                                L2 Book
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsBotLogsModalOpen((prev) => !prev)}
                                className={`inline-flex items-center justify-center px-1 py-1 rounded-lg border text-[9.5px] font-mono font-semibold transition-colors cursor-pointer active:scale-95 whitespace-nowrap ${
                                    isBotLogsModalOpen
                                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:border-slate-100'
                                        : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                                }`}
                            >
                                Logs
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsTopTokensModalOpen((v) => !v)}
                                className={`inline-flex items-center justify-center gap-1 px-1 py-1 rounded-lg border text-[9.5px] font-mono font-semibold transition-colors cursor-pointer active:scale-95 whitespace-nowrap ${
                                    isTopTokensModalOpen
                                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:border-slate-100'
                                        : 'bg-slate-50 dark:bg-[#050810] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                                }`}
                            >
                                <Flame className="w-2.5 h-2.5 text-amber-500 dark:text-amber-400 shrink-0" />
                                <span>Scanner</span>
                            </button>
                        </div>
                    </header>
                ) : (
                <header className="cosmo-heatmap-header relative z-20 flex-shrink-0 px-2.5 py-1.5 flex-wrap gap-1.5 border-b border-slate-200 dark:border-white/[0.08] flex justify-between items-center bg-white dark:bg-[#090D16]">
                    {/* Left: Pair, Interval, Indicators & Live Price Pill */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 min-w-0">
                        <HeatmapSymbolSelector symbol={symbol} exchange={exchange} onSymbolChange={setSymbol} onExchangeChange={setExchange} />
                        <TimeframeSelector interval={interval} onIntervalChange={setInterval} />
                        <IndicatorSelector
                            usePortal
                            chartLabel={allCharts.length > 1 ? activeChartLabel : undefined}
                            settings={activeChartSettings}
                            onSettingsChange={handleActiveChartSettingsChange}
                            onResetAll={handleActiveChartReset}
                        />

                        {/* Live Price & Tick Direction Readout (Fixed min-width prevents tablet flex-wrap bounce) */}
                        <div className="flex items-center justify-between gap-1.5 px-2 py-1 min-w-[186px] shrink-0 whitespace-nowrap rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                            <span className="flex items-center gap-1 text-[9.5px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide shrink-0">
                                <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                        lastPriceSide === 'buy' ? 'bg-emerald-500' : 'bg-rose-500'
                                    }`}
                                />
                                {allCharts.length > 1 && activeChart ? activeChart.symbol : 'Live'}
                            </span>
                            <span
                                className={`text-[13px] font-mono font-bold tabular-nums flex items-center gap-0.5 shrink-0 ${
                                    lastPriceSide === 'buy'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {lastPriceSide === 'buy' ? (
                                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                                ) : (
                                    <ArrowDownRight className="w-3 h-3 shrink-0" />
                                )}
                                <span>${formatDisplayPrice(activeDisplayPrice)}</span>
                            </span>
                            <LiveChangeBadge
                                exchange={activeChart?.exchange || exchange}
                                symbol={activeChart?.symbol || symbol}
                                enabled={showSubNav}
                            />
                        </div>
                    </div>

                    {/* Center: Live L2 Orderbook Imbalance & Click-to-Snap Whale Wall Radar (Compact Zero-Bounce Fixed Geometry) */}
                    <div className="hidden md:flex flex-nowrap items-center gap-1.5 shrink-0 bg-slate-50 dark:bg-[#050810] px-2 py-1 rounded-xl border border-slate-200 dark:border-white/[0.08]">
                        {/* Bid vs Ask Tug-of-War Gauge */}
                        <div className="flex items-center gap-1 pr-1.5 shrink-0 border-r border-slate-200 dark:border-white/[0.08]" title="Top-25 Level-2 Orderbook Bid vs Ask Volume Imbalance">
                            <span className="w-[30px] text-right text-[9.5px] font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0 whitespace-nowrap">
                                {l2RadarTelemetry.bidDomPct.toFixed(0)}% B
                            </span>
                            <div className="cosmo-radar-bar w-11 xl:w-14 h-1.5 rounded-full bg-rose-500/35 overflow-hidden flex shrink-0">
                                <div
                                    className="h-full bg-emerald-500"
                                    style={{ width: `${Math.min(96, Math.max(4, l2RadarTelemetry.bidDomPct))}%` }}
                                />
                            </div>
                            <span className="w-[30px] text-left text-[9.5px] font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400 shrink-0 whitespace-nowrap">
                                {(100 - l2RadarTelemetry.bidDomPct).toFixed(0)}% A
                            </span>
                        </div>

                        {/* Nearest Buy Support Wall (Click to Snap Manual Trade — Compact Fixed Width) */}
                        <button
                            type="button"
                            disabled={!l2RadarTelemetry.nearestSupport}
                            onClick={() => {
                                if (!l2RadarTelemetry.nearestSupport) return;
                                handleManualTradeClick(
                                    activeChartId,
                                    activeChart?.symbol || symbol,
                                    l2RadarTelemetry.nearestSupport.price
                                );
                                setManualTradeTrigger(Date.now());
                                toast.success(
                                    `Snapped Buy Support Wall @ $${formatDisplayPrice(l2RadarTelemetry.nearestSupport.price)} (${l2RadarTelemetry.nearestSupportUsd})`
                                );
                            }}
                            className={`w-[122px] 2xl:w-[146px] shrink-0 whitespace-nowrap overflow-hidden px-1.5 py-0.5 rounded-lg border text-[9.5px] font-mono font-semibold tabular-nums flex items-center justify-between gap-1 transition-colors ${
                                l2RadarTelemetry.nearestSupport
                                    ? 'bg-emerald-500/10 hover:bg-emerald-500/15 border-emerald-500/25 text-emerald-700 dark:text-emerald-300 cursor-pointer'
                                    : 'bg-white/60 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-400 dark:text-slate-500 opacity-60 cursor-default'
                            }`}
                            title={
                                l2RadarTelemetry.nearestSupport
                                    ? `Click to open Manual Trade snapped to Buy Support Wall @ $${formatDisplayPrice(l2RadarTelemetry.nearestSupport.price)} (${l2RadarTelemetry.nearestSupportUsd})`
                                    : 'No Buy Support Wall above current Whale Filter threshold'
                            }
                        >
                            <span className="inline-flex items-center gap-1 min-w-0 truncate">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                                <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">Sup</span>
                                <span className="font-bold truncate">
                                    {l2RadarTelemetry.nearestSupport
                                        ? `$${formatDisplayPrice(l2RadarTelemetry.nearestSupport.price)}`
                                        : 'None'}
                                </span>
                            </span>
                            <span className="inline-flex items-center gap-1 shrink-0">
                                {l2RadarTelemetry.nearestSupportUsd && (
                                    <span className="px-1 py-[2px] rounded bg-emerald-500/15 text-[8.5px] font-semibold tabular-nums leading-none">
                                        {l2RadarTelemetry.nearestSupportUsd}
                                    </span>
                                )}
                                {l2RadarTelemetry.supportDistPct !== null && (
                                    <span className="cosmo-radar-dist hidden 2xl:inline opacity-75 tabular-nums">
                                        (-{Math.abs(l2RadarTelemetry.supportDistPct).toFixed(1)}%)
                                    </span>
                                )}
                            </span>
                        </button>

                        {/* Nearest Sell Resistance Wall (Click to Snap Manual Trade — Compact Fixed Width) */}
                        <button
                            type="button"
                            disabled={!l2RadarTelemetry.nearestResistance}
                            onClick={() => {
                                if (!l2RadarTelemetry.nearestResistance) return;
                                handleManualTradeClick(
                                    activeChartId,
                                    activeChart?.symbol || symbol,
                                    l2RadarTelemetry.nearestResistance.price
                                );
                                setManualTradeTrigger(Date.now());
                                toast.success(
                                    `Snapped Sell Resistance Wall @ $${formatDisplayPrice(l2RadarTelemetry.nearestResistance.price)} (${l2RadarTelemetry.nearestResistanceUsd})`
                                );
                            }}
                            className={`w-[122px] 2xl:w-[146px] shrink-0 whitespace-nowrap overflow-hidden px-1.5 py-0.5 rounded-lg border text-[9.5px] font-mono font-semibold tabular-nums flex items-center justify-between gap-1 transition-colors ${
                                l2RadarTelemetry.nearestResistance
                                    ? 'bg-rose-500/10 hover:bg-rose-500/15 border-rose-500/25 text-rose-700 dark:text-rose-300 cursor-pointer'
                                    : 'bg-white/60 dark:bg-white/[0.02] border-slate-200 dark:border-white/[0.06] text-slate-400 dark:text-slate-500 opacity-60 cursor-default'
                            }`}
                            title={
                                l2RadarTelemetry.nearestResistance
                                    ? `Click to open Manual Trade snapped to Sell Resistance Wall @ $${formatDisplayPrice(l2RadarTelemetry.nearestResistance.price)} (${l2RadarTelemetry.nearestResistanceUsd})`
                                    : 'No Sell Resistance Wall above current Whale Filter threshold'
                            }
                        >
                            <span className="inline-flex items-center gap-1 min-w-0 truncate">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                                <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">Res</span>
                                <span className="font-bold truncate">
                                    {l2RadarTelemetry.nearestResistance
                                        ? `$${formatDisplayPrice(l2RadarTelemetry.nearestResistance.price)}`
                                        : 'None'}
                                </span>
                            </span>
                            <span className="inline-flex items-center gap-1 shrink-0">
                                {l2RadarTelemetry.nearestResistanceUsd && (
                                    <span className="px-1 py-[2px] rounded bg-rose-500/15 text-[8.5px] font-semibold tabular-nums leading-none">
                                        {l2RadarTelemetry.nearestResistanceUsd}
                                    </span>
                                )}
                                {l2RadarTelemetry.resistDistPct !== null && (
                                    <span className="cosmo-radar-dist hidden 2xl:inline opacity-75 tabular-nums">
                                        (+{Math.abs(l2RadarTelemetry.resistDistPct).toFixed(1)}%)
                                    </span>
                                )}
                            </span>
                        </button>
                    </div>

                    {/* Right: Primary Execution & Utility Action Cluster */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                setManualTradePrice(null);
                                setManualTradeTrigger(Date.now());
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10.5px] font-mono font-bold uppercase tracking-wide cursor-pointer transition-colors active:scale-95 whitespace-nowrap ${
                                isManualTradeOpen
                                    ? 'bg-emerald-600 text-white ring-2 ring-emerald-500/35'
                                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                            }`}
                            title="Open Manual Trade & SmartPeg Terminal"
                        >
                            <Zap className="w-3 h-3 shrink-0" />
                            <span>Manual Trade</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => setIsWallHunterOpen(true)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl border text-[10.5px] font-mono font-semibold tabular-nums uppercase tracking-wide cursor-pointer transition-colors active:scale-95 whitespace-nowrap ${
                                selectedHudBotId
                                    ? 'bg-emerald-500/10 hover:bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-amber-500/10 hover:bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-300'
                            }`}
                            title={
                                selectedHudBotId
                                    ? `WallHunter Bot #${selectedHudBotId} Running — Click to configure`
                                    : 'Deploy Autonomous L2 WallHunter Bot'
                            }
                        >
                            <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    selectedHudBotId ? 'bg-emerald-500' : 'bg-amber-500'
                                }`}
                            />
                            <span>
                                {selectedHudBotId ? `Bot #${selectedHudBotId}` : 'WallHunter'}
                            </span>
                        </button>

                        {/* Uniform Utility Group */}
                        <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-slate-50 dark:bg-[#050810] border border-slate-200 dark:border-white/[0.08]">
                            <button
                                type="button"
                                onClick={() => setIsOrderBookModalOpen((v) => !v)}
                                className={`px-2 py-1 text-[10.5px] font-mono font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                                    isOrderBookModalOpen
                                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.06]'
                                }`}
                                title="Open Floating Level-2 Order Book"
                            >
                                L2 Book
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsBotLogsModalOpen((prev) => !prev)}
                                className={`px-2 py-1 text-[10.5px] font-mono font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                                    isBotLogsModalOpen
                                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.06]'
                                }`}
                                title="Toggle Live Bot Execution Logs"
                            >
                                Logs
                            </button>

                            <button
                                type="button"
                                onClick={() => setIsTopTokensModalOpen((v) => !v)}
                                className={`hidden sm:inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-mono font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                                    isTopTokensModalOpen
                                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.06]'
                                }`}
                                title={isTopTokensModalOpen ? 'Close Market Intelligence Scanner' : 'Open Market Intelligence Scanner (Top Tokens)'}
                            >
                                <Flame className="w-3 h-3 text-amber-500 dark:text-amber-400 shrink-0" />
                                <span>Scanner</span>
                            </button>
                        </div>
                    </div>
                </header>
                )}

                <HeatmapSubNav
                    isPhoneMobileUI={isPhoneMobileUI}
                    activeTab={activeTab}
                    onChange={setActiveTab}
                    volumeThreshold={volumeThreshold}
                    setVolumeThreshold={setVolumeThreshold}
                    volumeMode={volumeMode}
                    setVolumeMode={setVolumeMode}
                    advancedMetrics={advancedMetrics}
                    onAdvancedMetricsChange={onAdvancedMetricsChange}
                    activeMLModelId={activeMLModelId}
                    setActiveMLModelId={setActiveMLModelId}
                    symbol={symbol}
                    onAddChart={addChart}
                    isAddChartDisabled={additionalCharts.length >= 3}
                    chartsCount={allCharts.length}
                    showFootprint={Boolean(activeChartSettings.showFootprint)}
                    showCVD={Boolean(activeChartSettings.showCVD)}
                    showHeatmap={Boolean(activeChartSettings.showHeatmap)}
                    showVPVR={Boolean(activeChartSettings.showVPVR)}
                    showLastPriceLine={showLastPriceLine}
                    showBidAsk={showBidAsk}
                    showMarkPrice={showMarkPrice}
                    showCrosshairDelta={showCrosshairDelta}
                    onToggleFootprint={() => {
                        setWorkspacePreset('custom');
                        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
                        handleActiveChartSettingsChange({
                            ...activeChartSettings,
                            showFootprint: !activeChartSettings.showFootprint,
                        });
                    }}
                    onToggleCVD={() => {
                        setWorkspacePreset('custom');
                        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
                        handleActiveChartSettingsChange({
                            ...activeChartSettings,
                            showCVD: !activeChartSettings.showCVD,
                        });
                    }}
                    onToggleHeatmap={() => {
                        setWorkspacePreset('custom');
                        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
                        handleActiveChartSettingsChange({
                            ...activeChartSettings,
                            showHeatmap: !activeChartSettings.showHeatmap,
                        });
                    }}
                    onToggleVPVR={() => {
                        setWorkspacePreset('custom');
                        try { localStorage.setItem('cosmo_orderflow_workspace_preset_v1', 'custom'); } catch {}
                        handleActiveChartSettingsChange({
                            ...activeChartSettings,
                            showVPVR: !activeChartSettings.showVPVR,
                        });
                    }}
                    onToggleLastPriceLine={handleToggleLastPriceLine}
                    onToggleBidAsk={handleToggleBidAsk}
                    onToggleMarkPrice={allCharts.some(c => c.symbol.includes(':')) ? handleToggleMarkPrice : undefined}
                    onToggleCrosshairDelta={handleToggleCrosshairDelta}
                    onBatchUpdateChartLayers={handleBatchUpdateChartLayers}
                    workspacePreset={workspacePreset}
                    onApplyWorkspacePreset={handleApplyWorkspacePreset}
                    onOpenQuickStart={() => setIsQuickStartOpen(true)}
                    isDockedDomOpen={isDockedDomOpen}
                    onToggleDockedDom={handleToggleDockedDom}
                />
            </div>
            </div>
            )}

            {/* ── Collapsible Command Deck Edge Handle ──────────────────────── */}
            {!isPhoneMobileUI && (
                <div className="flex justify-center">
                    <button
                        type="button"
                        onClick={() => {
                            const next = !showSubNav;
                            if (!next && toolbarRef.current) {
                                toolbarRef.current.style.overflow = 'hidden';
                            }
                            setShowSubNav(next);
                            try { localStorage.setItem('heatmapSubNavVisible', String(next)); } catch {}
                        }}
                        title={showSubNav ? 'Collapse Command Deck' : 'Expand Command Deck'}
                        className="w-10 h-3.5 flex items-center justify-center bg-white dark:bg-[#090D16] hover:bg-slate-50 dark:hover:bg-[#0E1422] border-x border-b border-slate-200 dark:border-white/[0.08] rounded-b-md text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0 z-10 focus:outline-none"
                    >
                        <ChevronDown
                            className={`w-3 h-3 transition-transform duration-200 ${showSubNav ? 'rotate-180' : ''}`}
                        />
                    </button>
                </div>
            )}


            <div className={`cosmo-heatmap-grid-wrap flex-1 min-h-0 flex ${isPhoneMobileUI ? 'flex-col gap-0 p-0' : 'flex-row gap-2 p-2.5 laptop:p-2'} overflow-hidden relative bg-slate-100 dark:bg-[#05070B]`}>
                {/* RENDER GRID OF CHARTS */}
                <div className={`flex-1 min-w-0 min-h-0 overflow-y-auto hide-scrollbar w-full grid ${isPhoneMobileUI ? 'gap-1' : 'gap-3'} ${allCharts.length === 1 ? 'grid-cols-1' : allCharts.length === 2 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 lg:grid-cols-2 grid-rows-2'}`}>
                    {allCharts.map((c, idx) => {
                        const chartSettings = c.id === 'main'
                            ? indicatorSettings
                            : (indicatorSettingsByChartId[c.id] || CLEAN_INDICATOR_SETTINGS);
                        return (
                            <OrderFlowChartPanel 
                                key={c.id} 
                                config={c} 
                                isMain={c.isMain} 
                                isActive={activeChartId === c.id}
                                chartLabel={c.isMain ? 'Main' : `Chart ${idx + 1}`}
                                chartSlotIndex={idx}
                                onSelectActive={handleSelectActiveChart}
                                onPriceChange={handleChartPriceChange}
                                allChartsCount={allCharts.length}
                                onUpdate={updateChart} 
                                onRemove={removeChart} 
                                showFootprint={Boolean(chartSettings.showFootprint)} 
                                showCVD={Boolean(chartSettings.showCVD)} 
                                showHeatmap={Boolean(chartSettings.showHeatmap)}
                                showVPVR={Boolean(chartSettings.showVPVR)} 
                                indicatorSettings={chartSettings}
                                onIndicatorSettingsChange={handleChartIndicatorSettingsChange}
                                onResetIndicators={handleResetChartIndicators}
                                advancedMetrics={advancedMetrics} 
                                onAdvancedMetricsChange={onAdvancedMetricsChange}
                                selectedApiKeyId={selectedApiKeyId} 
                                predictionResult={c.isMain ? predictionResult : null} 
                                activeMLModelId={c.isMain ? activeMLModelId : null} 
                                setExternalAIPrice={c.isMain ? setExternalAIPrice : noopCallback} 
                                setExternalAIOpenTrigger={c.isMain ? setExternalAIOpenTrigger : noopCallback} 
                                onManualTradeClick={handleManualTradeClick}
                                setManualTradeTrigger={setManualTradeTrigger}
                                volumeThreshold={volumeThreshold} 
                                volumeMode={volumeMode} 
                                parentL2Data={c.isMain ? mainParentL2Data : undefined}
                                parentBotId={selectedHudBotId}
                                parentBotStatus={botStatus}
                                parentSymbol={symbol}
                                parentOpenOrders={openOrders}
                                parentPosition={activePosition}
                                showCrosshairAIPredict={showCrosshairAIPredict}
                                showLastPriceLine={showLastPriceLine}
                                showBidAsk={showBidAsk}
                                showMarkPrice={showMarkPrice}
                                showCrosshairDelta={showCrosshairDelta}
                                hidePriceScale={isPhoneMobileUI ? hidePriceScale : false}
                                onToggleHidePriceScale={isPhoneMobileUI ? handleToggleHidePriceScale : undefined}
                                hidePanelBarOnPhone={isPhoneMobileUI}
                                isTradingViewModeOverride={isPhoneMobileUI && c.id === activeChartId ? mobileTradingViewMode : undefined}
                                onTradingViewModeChange={isPhoneMobileUI && c.id === activeChartId ? setMobileTradingViewMode : undefined}
                                externalFullscreenRequest={isPhoneMobileUI && c.id === activeChartId ? mobileFullscreenReq : 0}
                                renderFloatingTools={!isPhoneMobileUI && hasFullscreenChart ? floatingToolsNode : undefined}
                                onFullscreenChange={setHasFullscreenChart}
                                onWallsChange={handleChartWallsChange}
                                onWallHunterOpenChange={handlePanelWallHunterOpenChange}
                                externalCloseWallHunterTrigger={panelCloseWallHunterTrigger}
                            />
                        );
                    })}
                </div>

                {/* COLLAPSIBLE & RESIZABLE DOCKED L2 DOM SIDE PANEL (Desktop) */}
                {!isPhoneMobileUI && (
                    isDockedDomOpen ? (
                        <div className="hidden lg:flex items-stretch shrink-0 min-h-0 h-full">
                            {/* Drag-to-Resize Handle (Double-click resets width to 288px) */}
                            <div
                                role="separator"
                                aria-orientation="vertical"
                                aria-label="Resize Docked L2 DOM panel"
                                onPointerDown={handleStartDomResize}
                                onDoubleClick={() => {
                                    setDockedDomWidth(288);
                                    try { localStorage.setItem('cosmo_orderflow_docked_dom_width_v1', '288'); } catch {}
                                }}
                                title="Drag to resize DOM width (double-click to reset)"
                                className={`w-1.5 -ml-1 mr-1 cursor-col-resize rounded-full transition-colors flex items-center justify-center group ${
                                    isResizingDockedDom
                                        ? 'bg-cyan-500/70'
                                        : 'bg-transparent hover:bg-cyan-500/35'
                                }`}
                            >
                                <span className={`w-[2px] h-10 rounded-full transition-colors ${
                                    isResizingDockedDom
                                        ? 'bg-cyan-300'
                                        : 'bg-slate-300 dark:bg-white/15 group-hover:bg-cyan-400'
                                }`} />
                            </div>
                            <aside
                                style={{ width: `${dockedDomWidth}px` }}
                                className={`flex flex-col shrink-0 min-h-0 h-full rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#090D16] overflow-hidden shadow-sm ${
                                    isResizingDockedDom ? 'select-none ring-1 ring-cyan-500/40' : ''
                                }`}
                            >
                                <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810] shrink-0 gap-1">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse shrink-0" />
                                        <span className="text-[10.5px] font-mono font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wide truncate">
                                            L2 DOM · {symbol.replace(':USDT', '').replace(':USDC', '')}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1 shrink-0">
                                        {domHoverInfo ? (
                                            <span
                                                className={`px-1.5 py-[1px] rounded text-[9px] font-mono font-bold tabular-nums ${
                                                    domHoverInfo.side === 'buy'
                                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                                                }`}
                                            >
                                                ${formatDisplayPrice(domHoverInfo.price)}
                                                {currentPrice > 0
                                                    ? ` (${domHoverInfo.price >= currentPrice ? '+' : ''}${(((domHoverInfo.price - currentPrice) / currentPrice) * 100).toFixed(2)}%)`
                                                    : ''}
                                            </span>
                                        ) : (
                                            <span className="text-[9px] font-mono text-slate-400 hidden xl:inline">Click → Trade</span>
                                        )}
                                        <button
                                            type="button"
                                            onClick={handleToggleDockedDom}
                                            className="p-1 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                                            title="Collapse Docked DOM Side Panel [D]"
                                        >
                                            <ChevronRight className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                </div>
                                <div className="flex-1 min-h-0 overflow-hidden">
                                    <OrderBook
                                        symbol={symbol}
                                        bids={bids}
                                        asks={asks}
                                        maxTotal={maxTotal}
                                        volumeThreshold={volumeThreshold}
                                        volumeMode={volumeMode}
                                        onPriceHover={handleDomPriceHover}
                                        onPriceSelect={(px) => {
                                            handleManualTradeClick(activeChartId, activeChart?.symbol || symbol, px);
                                            setManualTradeTrigger(Date.now());
                                            toast.success(`Snapped L2 price $${formatDisplayPrice(px)} to Manual Trade`);
                                        }}
                                    />
                                </div>
                            </aside>
                        </div>
                    ) : (
                        <button
                            type="button"
                            onClick={handleToggleDockedDom}
                            className="hidden lg:flex flex-col items-center justify-center gap-2 w-5 shrink-0 h-full rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#090D16]/80 hover:bg-slate-50 dark:hover:bg-[#0E1422] text-slate-400 hover:text-cyan-500 transition-colors cursor-pointer"
                            title="Expand Docked L2 DOM Side Panel [D]"
                        >
                            <ChevronLeft className="w-3 h-3" />
                            <span
                                className="text-[9px] font-mono font-bold tracking-widest uppercase select-none"
                                style={{ writingMode: 'vertical-rl' }}
                            >
                                DOM
                            </span>
                        </button>
                    )
                )}


                {/* ACTIVE WALLHUNTER BOT INSTITUTIONAL TELEMETRY HUD — DRAGGABLE (Desktop/Tablet only; phones use non-overlapping MobileActiveBotStrip + Split Bot Tab) */}
                {!isPhoneMobileUI && selectedHudBotId && botStatus && (
                    <div
                        ref={hudContainerRef}
                        className="cosmo-theme-modal"
                        style={{
                            position: 'absolute',
                            left: 0,
                            top: 0,
                            transform: `translate3d(${isPhoneMobileUI ? Math.min(hudPos.x, 8) : hudPos.x}px, ${isPhoneMobileUI ? Math.min(hudPos.y, 12) : hudPos.y}px, 0)`,
                            willChange: 'transform',
                            zIndex: 50,
                            userSelect: 'none',
                            width: isPhoneMobileUI ? 'min(286px, calc(100vw - 24px))' : '286px',
                            maxWidth: isPhoneMobileUI ? 'calc(100vw - 16px)' : undefined,
                        }}
                    >
                        <div
                            className={`relative bg-white dark:bg-[#080C15]/95 border border-slate-200 dark:border-white/[0.11] rounded-2xl shadow-[0_20px_52px_-8px_rgba(15,23,42,0.22)] dark:shadow-[0_20px_52px_-8px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.06)] overflow-hidden flex flex-col ${
                                deviceProfile.isThermalGuardActive ? '' : 'backdrop-blur-2xl'
                            }`}
                        >
                            {/* Dynamic 1.5px Semantic Status Hairline */}
                            <div
                                className={`h-[1.5px] w-full ${
                                    botStatus.position ? 'bg-amber-500' : 'bg-emerald-500'
                                }`}
                            />

                            {/* Bot Switcher Tabs if multiple bots */}
                            {activeBotIds.length > 1 && (
                                <div className="flex gap-1 p-1.5 bg-slate-50 dark:bg-[#050810] border-b border-slate-200 dark:border-white/[0.08] overflow-x-auto hide-scrollbar">
                                    {activeBotIds.map((bId) => (
                                        <button
                                            key={bId}
                                            type="button"
                                            onClick={() => setSelectedHudBotId(bId)}
                                            className={`px-2.5 py-1 text-[10.5px] font-mono font-semibold tabular-nums rounded-lg whitespace-nowrap transition-colors flex-1 cursor-pointer ${
                                                selectedHudBotId === bId
                                                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                            }`}
                                        >
                                            Bot #{bId}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Draggable HUD Header */}
                            <div
                                onMouseDown={startHudDrag}
                                className="px-3 py-2.5 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50/80 dark:bg-white/[0.02] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing select-none"
                                title="Drag to reposition WallHunter Telemetry HUD"
                            >
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 flex-shrink-0" />
                                    <span
                                        className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                                            botStatus.position ? 'bg-amber-500' : 'bg-emerald-500'
                                        }`}
                                    />
                                    <span className="text-[11px] font-mono font-bold tabular-nums uppercase tracking-wider text-slate-900 dark:text-white truncate">
                                        {botStatus.position
                                            ? `In Position (${botStatus.position_side === 'sell' ? 'SHORT' : 'LONG'})`
                                            : `Bot #${selectedHudBotId} L2 Hunting`}
                                    </span>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsWallHunterOpen(true);
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className="px-1.5 py-0.5 rounded-md bg-white dark:bg-white/[0.06] hover:bg-slate-100 dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-[9.5px] font-mono font-semibold transition-colors cursor-pointer"
                                        title="Edit Bot Parameters"
                                    >
                                        Tune
                                    </button>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setIsBotLogsModalOpen(true);
                                        }}
                                        onMouseDown={(e) => e.stopPropagation()}
                                        className="px-1.5 py-0.5 rounded-md bg-white dark:bg-white/[0.06] hover:bg-slate-100 dark:hover:bg-white/[0.12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-[9.5px] font-mono font-semibold transition-colors cursor-pointer"
                                        title="Open Execution Logs"
                                    >
                                        Logs
                                    </button>
                                </div>
                            </div>

                            {/* Telemetry Metrics Body */}
                            <div className="p-3 space-y-2 text-xs font-mono">
                                {/* Live Decision Status Strip ("Why Bot Is Waiting / Blocked / In Trade") */}
                                {botStatus.decision_reason && (
                                    <div
                                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[10.5px] font-semibold ${
                                            botStatus.decision_state === 'in_position'
                                                ? 'bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300'
                                                : botStatus.decision_state === 'blocked' || botStatus.decision_state === 'cooldown'
                                                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300'
                                                    : botStatus.decision_state === 'booting'
                                                        ? 'bg-slate-100 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-300'
                                                        : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                                        }`}
                                        title={botStatus.decision_reason}
                                    >
                                        <span
                                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                botStatus.decision_state === 'in_position'
                                                    ? 'bg-amber-500'
                                                    : botStatus.decision_state === 'blocked' || botStatus.decision_state === 'cooldown'
                                                        ? 'bg-amber-500'
                                                        : botStatus.decision_state === 'booting'
                                                            ? 'bg-slate-400'
                                                            : 'bg-emerald-500'
                                            }`}
                                        />
                                        <span className="truncate">{botStatus.decision_reason}</span>
                                    </div>
                                )}

                                {/* Unrealized PnL Strip */}
                                <div className="flex justify-between items-center bg-slate-50 dark:bg-[#050810] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-white/[0.08]">
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold uppercase tracking-wide">
                                        Open PnL
                                    </span>
                                    <span
                                        className={`font-bold tabular-nums text-sm ${
                                            (botStatus.pnl || 0) >= 0
                                                ? 'text-emerald-600 dark:text-emerald-400'
                                                : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                    >
                                        ${(botStatus.pnl || 0).toFixed(2)} (
                                        {(botStatus.pnl_percent || 0) > 0 ? '+' : ''}
                                        {(botStatus.pnl_percent || 0).toFixed(2)}%)
                                    </span>
                                </div>

                                {/* Net Realized PnL & Fee Breakdown */}
                                <div className="bg-slate-50 dark:bg-[#050810] p-2.5 rounded-xl border border-slate-200 dark:border-white/[0.08] space-y-1.5">
                                    <div className="flex justify-between items-center">
                                        <span className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
                                            <span>Net PnL</span>
                                            {botStatus.global_tp_target ? (
                                                <span className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 px-1.5 py-[2px] rounded text-[8.5px] font-semibold tabular-nums leading-none">
                                                    Goal ${botStatus.global_tp_target}
                                                </span>
                                            ) : null}
                                        </span>
                                        <span
                                            className={`font-bold tabular-nums text-xs ${
                                                botStatus.total_pnl && botStatus.total_pnl < 0
                                                    ? 'text-rose-600 dark:text-rose-400'
                                                    : 'text-emerald-600 dark:text-emerald-400'
                                            }`}
                                        >
                                            ${(botStatus.total_pnl || 0).toFixed(2)}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center border-t border-slate-200 dark:border-white/[0.08] pt-1 text-[9.5px] tabular-nums">
                                        <span className="text-slate-500 dark:text-slate-400">
                                            Gross: ${(botStatus.total_gross_pnl || 0).toFixed(2)}
                                        </span>
                                        <span className="text-rose-600 dark:text-rose-400">
                                            Fees: -${(botStatus.total_fees_paid || 0).toFixed(2)}
                                        </span>
                                    </div>
                                </div>

                                {/* 3-Cell Execution Matrix */}
                                {(() => {
                                    const wins = Number(botStatus.total_wins || 0);
                                    const losses = Number(botStatus.total_losses || 0);
                                    const closedCount = wins + losses;
                                    const winRatePct =
                                        closedCount > 0 ? ((wins / closedCount) * 100).toFixed(0) : '--';
                                    return (
                                        <div className="grid grid-cols-3 gap-1.5 text-center">
                                            <div className="bg-slate-50 dark:bg-[#050810] p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08]">
                                                <span className="block text-[9px] text-slate-500 dark:text-slate-400 uppercase">
                                                    Win Rate
                                                </span>
                                                <span className="font-bold tabular-nums text-slate-900 dark:text-slate-100 text-xs">
                                                    {winRatePct}
                                                    {closedCount > 0 ? '%' : ''}
                                                </span>
                                            </div>
                                            <div className="bg-slate-50 dark:bg-[#050810] p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08]">
                                                <span className="block text-[9px] text-slate-500 dark:text-slate-400 uppercase">
                                                    W / L
                                                </span>
                                                <span className="font-bold tabular-nums text-xs">
                                                    <span className="text-emerald-600 dark:text-emerald-400">{wins}</span>
                                                    <span className="text-slate-400 dark:text-slate-500"> / </span>
                                                    <span className="text-rose-600 dark:text-rose-400">{losses}</span>
                                                </span>
                                            </div>
                                            <div className="bg-slate-50 dark:bg-[#050810] p-1.5 rounded-lg border border-slate-200 dark:border-white/[0.08]">
                                                <span className="block text-[9px] text-slate-500 dark:text-slate-400 uppercase">
                                                    L / S
                                                </span>
                                                <span className="font-bold tabular-nums text-xs">
                                                    <span className="text-emerald-600 dark:text-emerald-400">
                                                        {botStatus.total_longs || 0}
                                                    </span>
                                                    <span className="text-slate-400 dark:text-slate-500"> / </span>
                                                    <span className="text-rose-600 dark:text-rose-400">
                                                        {botStatus.total_shorts || 0}
                                                    </span>
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })()}

                                {botStatus.position && (
                                    <div className="pt-1.5 border-t border-slate-200 dark:border-white/[0.08] space-y-2">
                                        <div className="grid grid-cols-2 gap-1.5 text-[10.5px] tabular-nums">
                                            <div className="px-2 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex justify-between items-center">
                                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">TP</span>
                                                <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                                    {formatDisplayPrice(botStatus.tp_price)}
                                                </span>
                                            </div>
                                            <div className="px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/25 flex justify-between items-center">
                                                <span className="text-rose-700 dark:text-rose-400 font-semibold">SL</span>
                                                <span className="font-bold text-rose-700 dark:text-rose-300">
                                                    {formatDisplayPrice(botStatus.sl_price)}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-1.5">
                                            <button
                                                type="button"
                                                onClick={() => handleEmergencySell('market')}
                                                disabled={isEmergencySelling}
                                                className="py-1.5 px-2 text-[10px] font-bold rounded-lg bg-rose-500/15 hover:bg-rose-600 text-rose-700 dark:text-rose-300 hover:text-white border border-rose-500/30 transition-colors uppercase flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                            >
                                                <Zap className="w-3 h-3" />
                                                {botStatus.mode === 'short' ? 'Mkt Close' : 'Mkt Sell'}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleEmergencySell('limit')}
                                                disabled={isEmergencySelling}
                                                className="py-1.5 px-2 text-[10px] font-bold rounded-lg bg-slate-100 dark:bg-white/[0.06] hover:bg-slate-900 dark:hover:bg-slate-100 text-slate-800 dark:text-slate-200 hover:text-white dark:hover:text-slate-950 border border-slate-200 dark:border-white/[0.12] transition-colors uppercase flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                            >
                                                {botStatus.mode === 'short' ? 'Lim Close' : 'Lim Sell'}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {/* PHONE ACTIVE BOT SLIM STRIP & PORTRAIT SPLIT WORKSPACE */}
                {isPhoneMobileUI && selectedHudBotId && botStatus && !isMobileSplitOpen && (
                    <MobileActiveBotStrip
                        botId={selectedHudBotId}
                        botStatus={botStatus}
                        onOpenBotPanel={() => {
                            setMobileSplitTab('bot');
                            setIsMobileSplitOpen(true);
                            try { localStorage.setItem('cosmo_mobile_split_open_v1', 'true'); } catch {}
                        }}
                        onQuickEmergencyClose={() => handleEmergencySell('market')}
                        isEmergencySelling={isEmergencySelling}
                    />
                )}

                {isPhoneMobileUI && isMobileSplitOpen && (
                    <MobileSplitWorkspacePanel
                        activeTab={mobileSplitTab}
                        onSelectTab={setMobileSplitTab}
                        onClose={() => {
                            setIsMobileSplitOpen(false);
                            try { localStorage.setItem('cosmo_mobile_split_open_v1', 'false'); } catch {}
                        }}
                        symbol={activeChart?.symbol || symbol}
                        currentPrice={activeDisplayPrice}
                        bids={bids}
                        asks={asks}
                        maxTotal={maxTotal}
                        volumeThreshold={volumeThreshold}
                        onVolumeThresholdChange={setVolumeThreshold}
                        volumeMode={volumeMode}
                        onVolumeModeChange={setVolumeMode}
                        l2Radar={l2RadarTelemetry}
                        onSnapPrice={handleSnapPriceToManualTrade}
                        activeBotIds={activeBotIds}
                        selectedHudBotId={selectedHudBotId}
                        onSelectHudBotId={setSelectedHudBotId}
                        botStatus={botStatus}
                        onOpenWallHunterModal={() => setIsWallHunterOpen(true)}
                        onStopHudBot={handleStopSelectedHudBot}
                        isStoppingHudBot={isStoppingHudBot}
                        onEmergencySell={handleEmergencySell}
                        isEmergencySelling={isEmergencySelling}
                    />
                )}

            </div>

            {/* PHONE THUMB-ZONE FIXED BOTTOM COMMAND BAR + PRO TOOLS SHEET */}
            {isPhoneMobileUI && !hasFullscreenChart && (
                <>
                    <MobileBottomCommandBar
                        isSplitOpen={isMobileSplitOpen}
                        activeSplitTab={mobileSplitTab}
                        onOpenSplitTab={handleOpenMobileSplitTab}
                        totalWalls={l2RadarTelemetry.totalWalls || walls.length}
                        selectedHudBotId={selectedHudBotId}
                        isManualTradeOpen={isManualTradeOpen}
                        isWallBotModalOpen={isAnyWallHunterModalOpen}
                        onOpenManualTrade={() => {
                            if (isManualTradeOpen) {
                                setManualTradeCloseTrigger(Date.now());
                            } else {
                                setManualTradePrice(null);
                                setManualTradeTrigger(Date.now());
                            }
                        }}
                        onOpenWallBot={() => {
                            if (isAnyWallHunterModalOpen) {
                                setIsWallHunterOpen(false);
                                setPanelCloseWallHunterTrigger(Date.now());
                            } else if (selectedHudBotId) {
                                handleOpenMobileSplitTab('bot');
                            } else {
                                setIsWallHunterOpen(true);
                            }
                        }}
                        isToolsSheetOpen={isMobileToolsSheetOpen}
                        onToggleToolsSheet={() => setIsMobileToolsSheetOpen((prev) => !prev)}
                        activeToolsCount={openFloatingToolsCount}
                    />

                    <MobileToolsBottomSheet
                        isOpen={isMobileToolsSheetOpen}
                        onClose={() => setIsMobileToolsSheetOpen(false)}
                        symbol={activeChart?.symbol || symbol}
                        workspacePreset={workspacePreset}
                        onApplyWorkspacePreset={handleApplyWorkspacePreset}
                        onOpenQuickStart={() => setIsQuickStartOpen(true)}
                        hidePriceScale={hidePriceScale}
                        onToggleHidePriceScale={handleToggleHidePriceScale}
                        advancedMetrics={advancedMetrics}
                        onAdvancedMetricsChange={onAdvancedMetricsChange}
                        activeMLModelId={activeMLModelId}
                        setActiveMLModelId={setActiveMLModelId}
                        volumeThreshold={volumeThreshold}
                        setVolumeThreshold={setVolumeThreshold}
                        volumeMode={volumeMode}
                        setVolumeMode={setVolumeMode}
                        showHeatmap={Boolean(activeChartSettings.showHeatmap)}
                        showVPVR={Boolean(activeChartSettings.showVPVR)}
                        showFootprint={Boolean(activeChartSettings.showFootprint)}
                        showCVD={Boolean(activeChartSettings.showCVD)}
                        showLastPriceLine={showLastPriceLine}
                        showBidAsk={showBidAsk}
                        showMarkPrice={showMarkPrice}
                        showCrosshairDelta={showCrosshairDelta}
                        hasMarkPrice={allCharts.some((c) => c.symbol.includes(':'))}
                        onToggleHeatmap={handleToggleHeatmapSetting}
                        onToggleVPVR={handleToggleVpvrSetting}
                        onToggleFootprint={handleToggleFootprintSetting}
                        onToggleCVD={handleToggleCvdSetting}
                        onToggleLastPriceLine={handleToggleLastPriceLine}
                        onToggleBidAsk={handleToggleBidAsk}
                        onToggleMarkPrice={handleToggleMarkPrice}
                        onToggleCrosshairDelta={handleToggleCrosshairDelta}
                        onOpenTAIndicators={() => setIsIndicatorModalOpen(true)}
                        onOpenScanner={() => setIsTopTokensModalOpen(true)}
                        onOpenAIBot={() => setIsAIDeploymentModalOpen(true)}
                        onOpenPredict={() => setExternalAIOpenTrigger(Date.now())}
                        onOpenLogs={() => {
                            setMobileSplitTab('logs');
                            setIsMobileSplitOpen(true);
                            try { localStorage.setItem('cosmo_mobile_split_open_v1', 'true'); } catch {}
                        }}
                        onOpenOrderBookSheet={() => setIsOrderBookModalOpen(true)}
                        onOpenMiniChart={() => setMobileMiniChartTrigger(Date.now())}
                        onAddChart={addChart}
                        isAddChartDisabled={additionalCharts.length >= 3}
                        chartsCount={allCharts.length}
                    />
                </>
            )}

            {/* On phones keep headless modal hosts mounted unconditionally so fullscreen toggle never resets trade state */}
            {isPhoneMobileUI ? phoneHeadlessToolsMount : (!hasFullscreenChart && floatingToolsNode)}



            {/* LEVEL 2 ORDER BOOK MODAL & GLOBAL OVERLAYS (Portaled to body at z-[100000] for fullscreen compatibility) */}
            {typeof document !== 'undefined' && createPortal(
                <Suspense fallback={null}>
                <div className="relative z-[100000]">
                    {isOrderBookModalOpen && (
                        <OrderBookFloatingModal
                            isOpen={isOrderBookModalOpen}
                            onClose={() => setIsOrderBookModalOpen(false)}
                            symbol={symbol}
                        >
                            <OrderBook
                                symbol={symbol}
                                bids={bids}
                                asks={asks}
                                maxTotal={maxTotal}
                                volumeThreshold={volumeThreshold}
                                volumeMode={volumeMode}
                                onPriceSelect={(px) => {
                                    handleManualTradeClick(activeChartId, activeChart?.symbol || symbol, px);
                                    setManualTradeTrigger(Date.now());
                                    toast.success(`Snapped L2 price $${formatDisplayPrice(px)} to Manual Trade`);
                                }}
                            />
                        </OrderBookFloatingModal>
                    )}

                    {isBotLogsModalOpen && (
                        <BotLogsFloatingModal
                            isOpen={isBotLogsModalOpen}
                            onClose={() => setIsBotLogsModalOpen(false)}
                            botId={selectedHudBotId}
                        />
                    )}

                    {isWallHunterOpen && (
                        <WallHunterModal
                            isOpen={isWallHunterOpen}
                            onClose={() => setIsWallHunterOpen(false)}
                            symbol={symbol}
                            exchange={exchange}
                            bids={bids}
                            asks={asks}
                            onDeploySuccess={(botId) => {
                                setActiveWallHunterId(Number(botId));
                                setBotForChart('main', Number(botId));
                                setIsWallHunterOpen(false);
                            }}
                        />
                    )}

                    {isAIDeploymentModalOpen && (
                        <AIModelDeploymentModal
                            isOpen={isAIDeploymentModalOpen}
                            onClose={() => setIsAIDeploymentModalOpen(false)}
                            symbol={symbol}
                            exchange={exchange}
                            onDeploySuccess={(botId) => {
                                setActiveWallHunterId(Number(botId));
                                setIsAIDeploymentModalOpen(false);
                                setActiveTab('heatmap');
                            }}
                        />
                    )}

                    {isIndicatorModalOpen && (
                        <TechnicalIndicatorModal
                            isOpen={isIndicatorModalOpen}
                            onClose={() => setIsIndicatorModalOpen(false)}
                            symbol={activeChart?.symbol || symbol}
                            exchange={activeChart?.exchange || exchange}
                            onSendToManualTrade={(price) => {
                                handleManualTradeClick(activeChartId, activeChart?.symbol || symbol, price);
                                setManualTradeTrigger(Date.now());
                            }}
                            onSyncToWallHunter={() => {
                                setIsWallHunterOpen(true);
                            }}
                            onPlotIndicator={(indicatorId) => {
                                const plotMap: Record<string, { patch: Partial<IndicatorSettings>; label: string }> = {
                                    ema5: { patch: { showEMA: true, emaMode: 'mtf', emaType: 'EMA', emaPeriod: 5 }, label: 'EMA 5' },
                                    ema10: { patch: { showEMA: true, emaMode: 'mtf', emaType: 'EMA', emaPeriod: 10 }, label: 'EMA 10' },
                                    ema20: { patch: { showEMA: true, emaMode: 'mtf', emaType: 'EMA', emaPeriod: 20 }, label: 'EMA 20' },
                                    ema50: { patch: { showEMA: true, emaMode: 'mtf', emaType: 'EMA', emaPeriod: 50 }, label: 'EMA 50' },
                                    ema100: { patch: { showEMA: true, emaMode: 'mtf', emaType: 'EMA', emaPeriod: 100 }, label: 'EMA 100' },
                                    ema200: { patch: { showEMA: true, emaMode: 'mtf', emaType: 'EMA', emaPeriod: 200 }, label: 'EMA 200' },
                                    bb: { patch: { showBB: true }, label: 'Bollinger Bands' },
                                    rsi: { patch: { showRSI: true }, label: 'RSI' },
                                    macd: { patch: { showMACD: true }, label: 'MACD' },
                                    ichimoku: { patch: { showIchimoku: true }, label: 'Ichimoku Cloud' },
                                    supertrend: { patch: { showSupertrend: true }, label: 'SuperTrend' },
                                    vwap: { patch: { showVWAPSD: true }, label: 'VWAP SD' },
                                    fib: { patch: { showAutoFibo: true }, label: 'Auto Fibonacci' },
                                    ict_po3: { patch: { showICTPO3: true }, label: 'ICT Power of Three' },
                                };
                                const entry = plotMap[indicatorId];
                                if (!entry) return;
                                handleChartIndicatorSettingsChange(activeChartId, {
                                    ...activeChartSettings,
                                    ...entry.patch,
                                });
                                toast.success(`Plotted ${entry.label} on ${activeChartLabel} chart`);
                            }}
                        />
                    )}

                    {hudSmartStop && (<SmartStopBotModal
                        isOpen={Boolean(hudSmartStop)}
                        botName={`WallHunter Bot #${hudSmartStop?.botId ?? ''}`}
                        symbol={hudSmartStop?.liveState.symbol || symbol}
                        isPaperTrading={hudSmartStop?.liveState.is_paper_trading}
                        tradingMode={hudSmartStop?.liveState.trading_mode}
                        position={hudSmartStop?.liveState.position}
                        isSubmitting={isHudSmartStopping}
                        onClose={() => !isHudSmartStopping && setHudSmartStop(null)}
                        onConfirmKeepPosition={async () => {
                            if (!hudSmartStop) return;
                            setIsHudSmartStopping(true);
                            try {
                                await botService.controlBot(hudSmartStop.botId, 'stop', {
                                    liquidatePositions: false,
                                    cancelExchangeOrders: false,
                                });
                                const chartsWithBot = Object.entries(activeBotsByChartId).filter(([, bId]) => bId === hudSmartStop.botId).map(([cId]) => cId);
                                chartsWithBot.forEach(cId => removeBotForChart(cId));
                                if (activeWallHunterId === hudSmartStop.botId) {
                                    setActiveWallHunterId(null);
                                }
                                setHudSmartStop(null);
                            } catch (err) {
                                console.error("Failed to stop WallHunter bot (keep position)", err);
                            } finally {
                                setIsHudSmartStopping(false);
                            }
                        }}
                        onConfirmClosePosition={async () => {
                            if (!hudSmartStop) return;
                            setIsHudSmartStopping(true);
                            try {
                                await botService.controlBot(hudSmartStop.botId, 'stop', {
                                    liquidatePositions: true,
                                    cancelExchangeOrders: true,
                                });
                                const chartsWithBot = Object.entries(activeBotsByChartId).filter(([, bId]) => bId === hudSmartStop.botId).map(([cId]) => cId);
                                chartsWithBot.forEach(cId => removeBotForChart(cId));
                                if (activeWallHunterId === hudSmartStop.botId) {
                                    setActiveWallHunterId(null);
                                }
                                setHudSmartStop(null);
                            } catch (err) {
                                console.error("Failed to stop WallHunter bot (close position)", err);
                            } finally {
                                setIsHudSmartStopping(false);
                            }
                        }}
                    />)}
                    </div>
                </Suspense>,
                document.body
            )}

            {/* Top Tokens Market Intelligence Scanner (self-portals once to document.body) */}
            {isTopTokensModalOpen && (
                <Suspense fallback={null}>
                    <TopTokensModal
                        isOpen={isTopTokensModalOpen}
                        onClose={() => setIsTopTokensModalOpen(false)}
                        activeSymbol={activeChart?.symbol || symbol}
                        targetChartLabel={allCharts.length > 1 ? activeChartLabel : undefined}
                        onSelectSymbol={(nextSym) => {
                            updateChart(activeChartId, { symbol: nextSym });
                            toast.success(`Loaded ${nextSym} on ${activeChartLabel} chart`);
                        }}
                    />
                </Suspense>
            )}

            {/* Guided Quick-Start & 1-Click Workspace Presets */}
            {isQuickStartOpen && (
                <Suspense fallback={null}>
                    <WallHunterQuickStartModal
                        isOpen={isQuickStartOpen}
                        symbol={activeChart?.symbol || symbol}
                        activePreset={workspacePreset}
                        isProUser={isProUser}
                        onClose={() => setIsQuickStartOpen(false)}
                        onApplyPreset={handleApplyWorkspacePreset}
                        onLaunchWallHunterBot={() => setIsWallHunterOpen(true)}
                    />
                </Suspense>
            )}
        </div >
    );
};

export default OrderFlowHeatmap;

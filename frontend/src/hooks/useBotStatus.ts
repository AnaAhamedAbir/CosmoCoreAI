import { useEffect, useRef, useState } from 'react';
import { ActiveBot } from '@/types';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';

interface BotStatusUpdate {
    id: string;
    status: 'active' | 'inactive' | 'paused';
    pnl: number;
    pnl_percent: number;
    total_pnl?: number;
    price: number;
    position: boolean;
}

export interface LiveDecisionTelemetry {
    state?: string;
    reason?: string;
    isReady?: boolean;
    hasPosition?: boolean;
    positionSide?: string | null;
    entryPrice?: number;
}

export const useBotStatus = (bot: ActiveBot) => {
    const [liveBot, setLiveBot] = useState<ActiveBot>(bot);
    const [decision, setDecision] = useState<LiveDecisionTelemetry>({});
    const [isConnected, setIsConnected] = useState(false);
    const wsRef = useRef<WebSocket | null>(null);

    // Sync state with prop when parent updates it (e.g. toggling status)
    useEffect(() => {
        setLiveBot(bot);
    }, [bot]);

    // ✅ Heartbeat / Watchdog
    const lastPongRef = useRef<number>(Date.now());

    // Watchdog Timer
    useEffect(() => {
        if (!isConnected) return; // Only watch if connected

        const watchdog = setInterval(() => {
            const now = Date.now();
            // 45s timeout (Frontend tolerance > Backend 30s)
            if (now - lastPongRef.current > 45000) {
                console.warn(`⚠️ WebSocket Watchdog: No ping for 45s. Reconnecting bot ${bot.id}...`);
                // Force close to trigger auto-reconnect logic or just set state
                if (wsRef.current) {
                    wsRef.current.close(4000, "Watchdog Timeout");
                    // Code 4000 can be custom
                }
                setIsConnected(false);
            }
        }, 10000); // Check every 10s

        return () => clearInterval(watchdog);
    }, [isConnected, bot.id]);

    useEffect(() => {
        // Only connect if the bot is actually active or we want to listen for activation
        // For now, let's connect if the bot is active OR if we want to see it go active.
        // Actually, if we want to see it go active, we need to listen. 
        // But for efficiency, maybe only if status is 'active' or checking enabled.

        // Let's connect always for now, but gracefully handle errors.
        if (bot.status !== 'active') {
            setDecision({});
            if (wsRef.current) {
                wsRef.current.close();
                wsRef.current = null;
            }
            return;
        }

        let isCancelled = false;

        const connect = async () => {
            const finalUrl = await buildAuthenticatedWsUrl(`/api/v1/bots/${bot.id}/ws/status`);
            if (!finalUrl || isCancelled) return;
            const ws = new WebSocket(finalUrl);
            wsRef.current = ws;

            ws.onopen = () => {
                setIsConnected(true);
                lastPongRef.current = Date.now(); // Reset timer on connect
            };

            ws.onclose = () => setIsConnected(false);

            ws.onmessage = (event) => {
                try {
                    const data: any = JSON.parse(event.data);

                    // ✅ Handle Ping
                    if (data.type === 'ping') {
                        // console.debug("🏓 Pong received");
                        lastPongRef.current = Date.now();
                        return; // Do not process as status update
                    }

                    // Merge update into bot state
                    setLiveBot(prev => ({
                        ...prev,
                        status: data.status,
                        pnl: data.pnl,
                        pnlPercent: data.pnl_percent,
                        totalPnl: data.total_pnl !== undefined ? data.total_pnl : prev.totalPnl,
                    }));
                    if (data.status === 'inactive') {
                        setDecision({ state: 'stopped', reason: 'Bot stopped', isReady: false, hasPosition: false });
                    } else if (data.decision_state || data.decision_reason || data.position !== undefined) {
                        setDecision({
                            state: data.decision_state,
                            reason: data.decision_reason,
                            isReady: data.is_ready,
                            hasPosition: Boolean(data.position),
                            positionSide: data.position_side ?? data.side ?? null,
                            entryPrice: typeof data.entry_price === 'number' ? data.entry_price : undefined,
                        });
                    }
                } catch (e) {
                    console.error("Bot Status WS Parse Error", e);
                }
            };
        };

        connect();

        return () => {
            isCancelled = true;
            if (wsRef.current) {
                wsRef.current.close();
            }
        };
    }, [bot.id, bot.status]);

    return { liveBot, isConnected, decision };
};

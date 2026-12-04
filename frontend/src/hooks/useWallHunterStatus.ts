import { useState, useEffect, useRef } from 'react';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';

export interface WallHunterStatusData {
    status: string;
    pnl: number;
    pnl_percent: number;
    price: number;
    position: boolean;
    position_side?: string;
    entry_price: number;
    sl_price: number;
    tp_price: number;
    target_spread: number;
    vol_threshold: number;
    absorption_delta?: number;
    is_absorbing?: boolean;
    total_pnl?: number;
    total_gross_pnl?: number;
    total_fees_paid?: number;
    global_tp_target?: number;
    total_orders?: number;
    total_wins?: number;
    total_losses?: number;
    total_longs?: number;
    total_shorts?: number;
    trading_mode?: string;
    mode?: string;
    is_ready?: boolean;
    decision_state?: 'booting' | 'scanning' | 'blocked' | 'cooldown' | 'in_position' | 'exiting' | 'stopped' | string;
    decision_reason?: string;
    decision_updated_at?: number;
}

export const useWallHunterStatus = (botId: number | string | null, enabled: boolean = true) => {
    const [statusData, setStatusData] = useState<WallHunterStatusData | null>(null);
    const [isConnected, setIsConnected] = useState<boolean>(false);
    const wsRef = useRef<WebSocket | null>(null);

    useEffect(() => {
        if (!botId || !enabled) {
            setStatusData(null);
            setIsConnected(false);
            if (wsRef.current) {
                wsRef.current.onclose = null;
                if (wsRef.current.readyState === WebSocket.CONNECTING) {
                    const closingWs = wsRef.current;
                    closingWs.onopen = () => closingWs.close();
                } else {
                    wsRef.current.close();
                }
                wsRef.current = null;
            }
            return;
        }

        let isSubscribed = true;
        let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

        const connect = async () => {
            if (!isSubscribed) return;
            try {
                const wsUrl = await buildAuthenticatedWsUrl(`/api/v1/bots/${botId}/ws/status`);
                if (!wsUrl || !isSubscribed) return;
                const ws = new WebSocket(wsUrl);
                wsRef.current = ws;

                ws.onopen = () => {
                    console.log(`Connected to WallHunter Status Stream for Bot ${botId}`);
                    if (isSubscribed) setIsConnected(true);
                };

                ws.onmessage = (event) => {
                    if (!isSubscribed) return;
                    try {
                        const dataMsg = JSON.parse(event.data);
                        if (dataMsg.type !== "ping") {
                            setStatusData(dataMsg);
                        }
                    } catch (e) {
                        console.error("Failed to parse WallHunter status message", e);
                    }
                };

                ws.onerror = (err) => {
                    console.error(`WebSocket error on WallHunter ${botId}:`, err);
                };

                ws.onclose = () => {
                    console.log(`Disconnected from WallHunter ${botId}. Reconnecting in 5s...`);
                    if (isSubscribed) {
                        setIsConnected(false);
                        wsRef.current = null;
                        reconnectTimer = setTimeout(connect, 5000);
                    }
                };
            } catch (error) {
                console.error("Error creating Bot Status WebSocket:", error);
                if (isSubscribed) {
                    setIsConnected(false);
                    reconnectTimer = setTimeout(connect, 5000);
                }
            }
        };

        connect();

        return () => {
            isSubscribed = false;
            setIsConnected(false);
            if (reconnectTimer) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            if (wsRef.current) {
                wsRef.current.onclose = null;
                if (wsRef.current.readyState === WebSocket.CONNECTING) {
                    const closingWs = wsRef.current;
                    closingWs.onopen = () => closingWs.close();
                } else {
                    wsRef.current.close();
                }
                wsRef.current = null;
            }
        };
    }, [botId, enabled]);

    return { statusData, isConnected };
};

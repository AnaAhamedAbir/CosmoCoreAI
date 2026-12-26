import { useEffect, useState } from 'react';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';

export interface SocketMessage {
    type?: 'BACKTEST' | 'DOWNLOAD' | 'OPTIMIZE' | 'BATCH' | 'WFA' | 'Task' | string;
    task_id?: string;
    status?: string;
    stage?: string;
    progress?: number;
    payload?: any;
    data?: any;
}

type MessageListener = (msg: SocketMessage) => void;
type ConnectionListener = (connected: boolean) => void;

/**
 * Shared singleton WebSocket manager for `/ws/backtest`.
 * Prevents duplicate WebSocket connections when multiple hooks
 * (`useBacktestExecution`, `useDownloadData`, etc.) mount simultaneously,
 * and keeps a tiny recent-message ring buffer so fast task completions
 * arriving before `setTaskId()` are never dropped.
 */
class SharedBacktestSocket {
    private ws: WebSocket | null = null;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private isConnecting = false;
    private connected = false;
    private subscriberCount = 0;
    private messageListeners = new Set<MessageListener>();
    private connectionListeners = new Set<ConnectionListener>();
    private recentMessagesByTask = new Map<string, SocketMessage>();

    public isConnected(): boolean {
        return this.connected;
    }

    public getLatestForTask(taskId: string): SocketMessage | null {
        return this.recentMessagesByTask.get(taskId) ?? null;
    }

    public subscribe(onMessage: MessageListener, onConnection: ConnectionListener): () => void {
        this.messageListeners.add(onMessage);
        this.connectionListeners.add(onConnection);
        this.subscriberCount += 1;

        onConnection(this.connected);
        this.ensureConnected();

        return () => {
            this.messageListeners.delete(onMessage);
            this.connectionListeners.delete(onConnection);
            this.subscriberCount = Math.max(0, this.subscriberCount - 1);

            if (this.subscriberCount === 0) {
                this.teardown();
            }
        };
    }

    private setConnected(val: boolean) {
        if (this.connected === val) return;
        this.connected = val;
        this.connectionListeners.forEach((cb) => cb(val));
    }

    private scheduleReconnect(delayMs = 3000) {
        if (this.subscriberCount === 0) return;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.ensureConnected();
        }, delayMs);
    }

    private async ensureConnected() {
        if (this.subscriberCount === 0 || this.isConnecting) return;
        if (
            this.ws &&
            (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
        ) {
            return;
        }

        this.isConnecting = true;
        try {
            const wsUrl = await buildAuthenticatedWsUrl('/ws/backtest');
            if (this.subscriberCount === 0) return;

            if (!wsUrl) {
                // Token might be refreshing or momentarily unavailable — retry instead of permanently giving up.
                this.setConnected(false);
                this.scheduleReconnect(3000);
                return;
            }

            const ws = new WebSocket(wsUrl);
            this.ws = ws;

            ws.onopen = () => {
                if (this.subscriberCount === 0) {
                    ws.close();
                    return;
                }
                this.setConnected(true);
            };

            ws.onmessage = (event) => {
                if (this.subscriberCount === 0) return;
                try {
                    const data: SocketMessage = JSON.parse(event.data);
                    if (data && data.data !== undefined && data.payload === undefined) {
                        data.payload = data.data;
                    }
                    if (data?.task_id) {
                        this.recentMessagesByTask.set(data.task_id, data);
                        if (this.recentMessagesByTask.size > 30) {
                            const oldestKey = this.recentMessagesByTask.keys().next().value;
                            if (oldestKey) this.recentMessagesByTask.delete(oldestKey);
                        }
                    }
                    this.messageListeners.forEach((cb) => cb(data));
                } catch (e) {
                    console.error('Backtest WS Parse Error:', e);
                }
            };

            ws.onclose = () => {
                if (this.ws === ws) {
                    this.ws = null;
                }
                this.setConnected(false);
                if (this.subscriberCount > 0) {
                    this.scheduleReconnect(3000);
                }
            };

            ws.onerror = (err) => {
                if (this.subscriberCount === 0) return;
                console.error('Backtest WS Error:', err);
                if (ws.readyState === WebSocket.OPEN) {
                    ws.close();
                }
            };
        } finally {
            this.isConnecting = false;
        }
    }

    private teardown() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
        const ws = this.ws;
        this.ws = null;
        this.setConnected(false);
        if (ws) {
            if (ws.readyState === WebSocket.OPEN) {
                ws.close();
            } else if (ws.readyState === WebSocket.CONNECTING) {
                ws.onopen = () => ws.close();
                ws.onmessage = null;
                ws.onerror = null;
                ws.onclose = null;
            }
        }
    }
}

export const sharedBacktestSocket = new SharedBacktestSocket();

export const useBacktestSocket = () => {
    const [isConnected, setIsConnected] = useState<boolean>(() => sharedBacktestSocket.isConnected());
    const [lastMessage, setLastMessage] = useState<SocketMessage | null>(null);

    useEffect(() => {
        return sharedBacktestSocket.subscribe(
            (msg) => setLastMessage(msg),
            (connected) => setIsConnected(connected)
        );
    }, []);

    return {
        isConnected,
        lastMessage,
        getLatestForTask: (taskId: string) => sharedBacktestSocket.getLatestForTask(taskId),
    };
};

import apiClient from '@/services/client';
import { getStoredAccessToken, getValidAccessToken } from '@/utils/authSession';
import type {
    QuantAIChatRequestPayload,
    QuantAIMessage,
    QuantAISession,
    QuantAISessionDetail,
    QuantAIStatus,
} from '@/types/quantAi';

export interface QuantAIStreamCallbacks {
    onMeta?: (meta: {
        session: QuantAISession;
        user_message_id: number;
        context_summary?: { live_account_included?: boolean; badges?: string[] };
        live_context_enabled: boolean;
        plan_tier: string;
    }) => void;
    onDelta?: (text: string, provider?: string) => void;
    onDone?: (payload: {
        session: QuantAISession;
        assistant_message: QuantAIMessage;
    }) => void;
    onError?: (error: { message: string; status?: number; isPlanLimit?: boolean }) => void;
}

export const quantAiService = {
    async getStatus(): Promise<QuantAIStatus> {
        const { data } = await apiClient.get<QuantAIStatus>('/quant-ai/status');
        return data;
    },

    async listSessions(limit = 30): Promise<QuantAISession[]> {
        const { data } = await apiClient.get<QuantAISession[]>('/quant-ai/sessions', {
            params: { limit },
        });
        return data;
    },

    async getSession(sessionId: number): Promise<QuantAISessionDetail> {
        const { data } = await apiClient.get<QuantAISessionDetail>(
            `/quant-ai/sessions/${encodeURIComponent(String(sessionId))}`,
        );
        return data;
    },

    async deleteSession(sessionId: number): Promise<void> {
        await apiClient.delete(`/quant-ai/sessions/${encodeURIComponent(String(sessionId))}`);
    },

    async streamChat(
        payload: QuantAIChatRequestPayload,
        callbacks: QuantAIStreamCallbacks,
        signal?: AbortSignal,
    ): Promise<void> {
        const token = (await getValidAccessToken()) || getStoredAccessToken();
        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
        };
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch('/api/v1/quant-ai/chat/stream', {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
            signal,
        });

        if (!response.ok) {
            let detail = `Request failed (${response.status})`;
            try {
                const errJson = await response.json();
                detail = errJson?.detail || errJson?.message || detail;
            } catch {
                // ignore non-json error body
            }
            const isPlanLimit =
                response.status === 403 &&
                String(detail).toUpperCase().includes('PLAN_LIMIT_EXCEEDED');
            callbacks.onError?.({
                message: String(detail),
                status: response.status,
                isPlanLimit,
            });
            return;
        }

        if (!response.body) {
            callbacks.onError?.({ message: 'Streaming response body unavailable.' });
            return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';
        let receivedDone = false;

        const dispatchEventBlock = (block: string) => {
            const lines = block.split(/\r?\n/);
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
                if (line.startsWith('event:')) {
                    eventName = line.slice(6).trim();
                } else if (line.startsWith('data:')) {
                    dataLines.push(line.slice(5).trim());
                }
            }
            if (dataLines.length === 0) return;
            const rawData = dataLines.join('\n');
            try {
                const parsed = JSON.parse(rawData);
                if (eventName === 'meta') {
                    callbacks.onMeta?.(parsed);
                } else if (eventName === 'delta') {
                    if (parsed?.text) callbacks.onDelta?.(String(parsed.text), parsed?.provider);
                } else if (eventName === 'done') {
                    receivedDone = true;
                    callbacks.onDone?.(parsed);
                } else if (eventName === 'error') {
                    callbacks.onError?.({
                        message: parsed?.message || 'Quant AI stream error',
                    });
                }
            } catch {
                // Ignore malformed SSE JSON chunk
            }
        };

        try {
            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });

                let sepIdx: number;
                while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
                    const block = buffer.slice(0, sepIdx).trim();
                    buffer = buffer.slice(sepIdx + 2);
                    if (block) dispatchEventBlock(block);
                }
            }
            if (buffer.trim()) {
                dispatchEventBlock(buffer.trim());
            }
            if (!receivedDone && !signal?.aborted) {
                callbacks.onError?.({ message: 'Connection ended before completion.' });
            }
        } finally {
            try {
                reader.releaseLock();
            } catch {
                // ignore
            }
        }
    },
};

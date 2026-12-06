import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    ArrowUpRight,
    Bot,
    Check,
    Copy,
    Crown,
    Database,
    History,
    LineChart,
    Lock,
    Maximize2,
    Minimize2,
    Plus,
    Send,
    ShieldAlert,
    Sparkles,
    Square,
    Trash2,
    Wrench,
    X,
} from 'lucide-react';
import { AppView } from '@/types';
import { useMarketStore } from '@/store/marketStore';
import { useToast } from '@/context/ToastContext';
import { quantAiService } from '@/services/quantAiService';
import type {
    QuantAIActionCard,
    QuantAIMessage,
    QuantAISession,
    QuantAIStatus,
} from '@/types/quantAi';
import { SafeMarkdownRenderer } from './SafeMarkdownRenderer';
import { getQuickPromptsForView } from './quantAiPrompts';
import { copyToClipboard } from '@/utils/clipboard';

interface QuantAICopilotDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    currentView: AppView;
    onNavigate?: (view: AppView, section?: string) => void;
}

const ACTION_ICON_MAP: Record<string, React.ReactNode> = {
    open_foundry: <Wrench className="w-3.5 h-3.5 text-cyan-500" />,
    open_chart: <LineChart className="w-3.5 h-3.5 text-emerald-500" />,
    open_sentinel: <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />,
    open_bots: <Bot className="w-3.5 h-3.5 text-indigo-500" />,
    open_backtester: <Sparkles className="w-3.5 h-3.5 text-violet-500" />,
    open_task_command: <Check className="w-3.5 h-3.5 text-sky-500" />,
    upgrade_pro: <Crown className="w-3.5 h-3.5 text-amber-400" />,
};

export const QuantAICopilotDrawer: React.FC<QuantAICopilotDrawerProps> = ({
    isOpen,
    onClose,
    currentView,
    onNavigate,
}) => {
    const { showToast } = useToast();
    const activeMarket = useMarketStore((s) => s.activeMarket);
    const globalExchange = useMarketStore((s) => s.globalExchange);
    const globalSymbol = useMarketStore((s) => s.globalSymbol);
    const globalInterval = useMarketStore((s) => s.globalInterval);
    const setGlobalSymbol = useMarketStore((s) => s.setGlobalSymbol);
    const setGlobalInterval = useMarketStore((s) => s.setGlobalInterval);

    const [status, setStatus] = useState<QuantAIStatus | null>(null);
    const [sessions, setSessions] = useState<QuantAISession[]>([]);
    const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
    const [messages, setMessages] = useState<QuantAIMessage[]>([]);
    const [input, setInput] = useState('');
    const [selectedProvider, setSelectedProvider] = useState<string>('auto');
    const [includeLiveContext, setIncludeLiveContext] = useState<boolean>(true);
    const [isExpanded, setIsExpanded] = useState<boolean>(false);
    const [showHistory, setShowHistory] = useState<boolean>(false);
    const [isStreaming, setIsStreaming] = useState<boolean>(false);
    const [isLoadingSession, setIsLoadingSession] = useState<boolean>(false);
    const [statusError, setStatusError] = useState<boolean>(false);
    const [copiedMessageId, setCopiedMessageId] = useState<string | number | null>(null);
    const [limitBanner, setLimitBanner] = useState<string | null>(null);

    const abortRef = useRef<AbortController | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const quickPrompts = useMemo(
        () => getQuickPromptsForView(currentView, globalSymbol, globalInterval),
        [currentView, globalSymbol, globalInterval],
    );

    const refreshMeta = useCallback(async () => {
        try {
            setStatusError(false);
            const [st, sessList] = await Promise.all([
                quantAiService.getStatus(),
                quantAiService.listSessions(25),
            ]);
            setStatus(st);
            setSessions(sessList);
            if (!st.live_context_enabled) {
                setIncludeLiveContext(false);
            }
        } catch {
            setStatusError(true);
        }
    }, []);

    useEffect(() => {
        const handleReset = () => {
            abortRef.current?.abort();
            setIsStreaming(false);
            setStatus(null);
            setSessions([]);
            setActiveSessionId(null);
            setMessages([]);
            setLimitBanner(null);
        };
        window.addEventListener('app:settings-reset', handleReset);
        return () => window.removeEventListener('app:settings-reset', handleReset);
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        void refreshMeta();
        setTimeout(() => textareaRef.current?.focus(), 60);
    }, [isOpen, refreshMeta]);

    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, isStreaming]);

    // Auto-resize textarea cleanly
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
    }, [input]);

    const handleNewChat = () => {
        if (isStreaming) {
            abortRef.current?.abort();
            setIsStreaming(false);
        }
        setActiveSessionId(null);
        setMessages([]);
        setLimitBanner(null);
        setShowHistory(false);
        setTimeout(() => textareaRef.current?.focus(), 40);
    };

    const handleSelectSession = async (sessionId: number) => {
        if (isStreaming) {
            abortRef.current?.abort();
            setIsStreaming(false);
        }
        setIsLoadingSession(true);
        setLimitBanner(null);
        try {
            const detail = await quantAiService.getSession(sessionId);
            setActiveSessionId(detail.session.id);
            setMessages(detail.messages || []);
            setShowHistory(false);
        } catch {
            showToast('Unable to load selected Quant AI session.', 'error');
        } finally {
            setIsLoadingSession(false);
        }
    };

    const handleDeleteSession = async (e: React.MouseEvent, sessionId: number) => {
        e.stopPropagation();
        try {
            await quantAiService.deleteSession(sessionId);
            setSessions((prev) => prev.filter((s) => s.id !== sessionId));
            if (activeSessionId === sessionId) {
                setActiveSessionId(null);
                setMessages([]);
            }
            showToast('Session deleted.', 'success');
        } catch {
            showToast('Failed to delete session.', 'error');
        }
    };

    const handleStopStreaming = () => {
        abortRef.current?.abort();
        setIsStreaming(false);
        setMessages((prev) =>
            prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)),
        );
    };

    const handleCopyMessage = async (msgId: string | number, content: string) => {
        const ok = await copyToClipboard(content);
        if (ok) {
            setCopiedMessageId(msgId);
            setTimeout(() => setCopiedMessageId(null), 1600);
        } else {
            showToast('Clipboard permission denied.', 'warning');
        }
    };

    const handleActionCardClick = (action: QuantAIActionCard) => {
        switch (action.type) {
            case 'upgrade_pro':
                onNavigate?.(AppView.SETTINGS, 'billing');
                onClose();
                break;
            case 'open_foundry':
                if (action.payload?.prompt) {
                    const p = String(action.payload.prompt);
                    try {
                        sessionStorage.setItem('quant_ai_foundry_prompt', p);
                    } catch {
                        // ignore storage failure
                    }
                    window.dispatchEvent(new CustomEvent('quant-ai:foundry-prompt', { detail: { prompt: p } }));
                }
                onNavigate?.(AppView.AI_FOUNDRY);
                onClose();
                break;
            case 'open_chart':
                if (action.payload?.symbol) {
                    setGlobalSymbol(String(action.payload.symbol));
                }
                if (action.payload?.timeframe) {
                    setGlobalInterval(String(action.payload.timeframe));
                }
                onNavigate?.(AppView.MARKET);
                break;
            case 'open_sentinel':
                onNavigate?.(AppView.ALERTS_WATCHLIST);
                break;
            case 'open_backtester':
                onNavigate?.(AppView.BACKTESTER);
                break;
            case 'open_bots':
                onNavigate?.(AppView.BOT_LAB);
                break;
            case 'open_task_command':
                onNavigate?.(AppView.TASK_MANAGER);
                break;
            default:
                break;
        }
    };

    const sendPrompt = async (rawText: string) => {
        const trimmed = rawText.trim();
        if (!trimmed || isStreaming) return;

        setLimitBanner(null);
        setInput('');

        const tempUserId = `user-${Date.now()}`;
        const tempAssistantId = `assistant-${Date.now()}`;

        const optimisticUser: QuantAIMessage = {
            id: tempUserId,
            role: 'user',
            content: trimmed,
        };
        const optimisticAssistant: QuantAIMessage = {
            id: tempAssistantId,
            role: 'assistant',
            content: '',
            isStreaming: true,
        };

        setMessages((prev) => [...prev, optimisticUser, optimisticAssistant]);
        setIsStreaming(true);

        const controller = new AbortController();
        abortRef.current = controller;

        try {
            await quantAiService.streamChat(
                {
                    message: trimmed,
                    session_id: activeSessionId,
                    provider: selectedProvider === 'auto' ? null : selectedProvider,
                    include_live_context: includeLiveContext,
                    market_context: {
                        symbol: globalSymbol,
                        exchange: globalExchange,
                        timeframe: globalInterval,
                        market_type: activeMarket,
                        current_view: currentView,
                    },
                },
                {
                    onMeta: (meta) => {
                        if (meta?.session?.id) {
                            setActiveSessionId(meta.session.id);
                        }
                        setMessages((prev) =>
                            prev.map((m) =>
                                m.id === tempAssistantId
                                    ? { ...m, context_summary: meta.context_summary }
                                    : m,
                            ),
                        );
                    },
                    onDelta: (text, provider) => {
                        setMessages((prev) =>
                            prev.map((m) =>
                                m.id === tempAssistantId
                                    ? {
                                          ...m,
                                          content: m.content + text,
                                          provider_used: provider || m.provider_used,
                                      }
                                    : m,
                            ),
                        );
                    },
                    onDone: ({ session, assistant_message }) => {
                        if (session?.id) {
                            setActiveSessionId(session.id);
                            setSessions((prev) => {
                                const without = prev.filter((s) => s.id !== session.id);
                                return [session, ...without];
                            });
                        }
                        setMessages((prev) =>
                            prev.map((m) =>
                                m.id === tempAssistantId
                                    ? {
                                          ...assistant_message,
                                          isStreaming: false,
                                      }
                                    : m,
                            ),
                        );
                        void refreshMeta();
                    },
                    onError: (err) => {
                        if (err.isPlanLimit) {
                            setLimitBanner(err.message);
                            setInput(trimmed);
                            setMessages((prev) =>
                                prev.filter((m) => m.id !== tempAssistantId && m.id !== tempUserId),
                            );
                        } else {
                            setMessages((prev) =>
                                prev.map((m) =>
                                    m.id === tempAssistantId
                                        ? {
                                              ...m,
                                              content:
                                                  m.content ||
                                                  `⚠️ ${err.message || 'Unable to reach Quant AI service.'}`,
                                              isStreaming: false,
                                          }
                                        : m,
                                ),
                            );
                        }
                    },
                },
                controller.signal,
            );
        } catch (err: any) {
            if (err?.name !== 'AbortError') {
                setMessages((prev) =>
                    prev.map((m) =>
                        m.id === tempAssistantId
                            ? {
                                  ...m,
                                  content: m.content || '⚠️ Network error while connecting to Quant AI.',
                                  isStreaming: false,
                              }
                            : m,
                    ),
                );
            }
        } finally {
            setIsStreaming(false);
            abortRef.current = null;
        }
    };

    const handleFormSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        void sendPrompt(input);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void sendPrompt(input);
        }
    };

    if (!isOpen) return null;

    const planTier = (status?.plan_tier || 'free').toUpperCase();
    const isProOrAbove = planTier === 'PRO' || planTier === 'ENTERPRISE';
    const configuredProviders = (status?.providers || []).filter((p) => p.configured);

    return (
        <aside
            aria-label="Quant AI Copilot"
            role="dialog"
            aria-modal="false"
            className={`fixed top-0 right-0 bottom-0 z-[70] flex flex-col bg-white dark:bg-[#070B14] border-l border-slate-200 dark:border-slate-800/90 shadow-2xl transition-[width] duration-200 w-full ${
                isExpanded ? 'md:w-[680px]' : 'md:w-[460px]'
            }`}
        >
            {/* Top Gradient Accent */}
            <div className="h-[2px] w-full bg-gradient-to-r from-cyan-500 via-indigo-500 to-emerald-500 flex-shrink-0" />

            {/* Header */}
            <header className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0B1120] flex-shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500/20 to-indigo-500/20 border border-cyan-500/35 flex items-center justify-center flex-shrink-0">
                        <Sparkles className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight truncate">
                                Quant AI Copilot
                            </h2>
                            <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider ${
                                    isProOrAbove
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                        : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                            >
                                {planTier}
                            </span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                            {currentView} · {globalSymbol} ({globalInterval})
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                        type="button"
                        onClick={() => setShowHistory((v) => !v)}
                        title="Saved Sessions"
                        className={`relative p-2 rounded-lg text-xs transition-colors cursor-pointer ${
                            showHistory
                                ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white'
                        }`}
                    >
                        <History className="w-4 h-4" />
                        {sessions.length > 0 && (
                            <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-cyan-500 text-white text-[9px] font-mono font-bold flex items-center justify-center leading-none">
                                {sessions.length > 9 ? '9+' : sessions.length}
                            </span>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={handleNewChat}
                        title="New Session"
                        className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                    >
                        <Plus className="w-4 h-4" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setIsExpanded((v) => !v)}
                        title={isExpanded ? 'Compact Width' : 'Expand Width'}
                        className="hidden md:inline-flex p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                    >
                        {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    </button>
                    <button
                        type="button"
                        onClick={onClose}
                        title="Close (Esc)"
                        aria-label="Close Quant AI Copilot"
                        className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-rose-500/15 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </header>

            {/* Telemetry, Context Toggle & SaaS Quota Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-200/80 dark:border-slate-800/70 bg-white dark:bg-[#080E1A] text-[11px] flex-shrink-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                        type="button"
                        onClick={() => {
                            if (!status?.live_context_enabled) {
                                showToast('Upgrade to Pro to inject live portfolio, bots & backtest context.', 'info');
                                return;
                            }
                            setIncludeLiveContext((v) => !v);
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium border transition-colors cursor-pointer ${
                            status?.live_context_enabled && includeLiveContext
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                    >
                        {status?.live_context_enabled ? (
                            <Database className="w-3 h-3" />
                        ) : (
                            <Lock className="w-3 h-3 text-amber-500" />
                        )}
                        <span>
                            {status?.live_context_enabled
                                ? includeLiveContext
                                    ? 'Live Context: ON'
                                    : 'Live Context: OFF'
                                : 'Live Context (Pro)'}
                        </span>
                    </button>

                    {status?.provider_select_enabled && configuredProviders.length > 0 && (
                        <select
                            aria-label="Select AI Model Provider"
                            value={selectedProvider}
                            onChange={(e) => setSelectedProvider(e.target.value)}
                            className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-medium focus:outline-none focus:border-cyan-500"
                        >
                            <option value="auto">Auto Router</option>
                            {configuredProviders.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.label}
                                </option>
                            ))}
                        </select>
                    )}
                </div>

                <div className="flex items-center gap-2 font-mono text-[10px]">
                    {status ? (
                        status.is_unlimited || status.max_ai_calls_per_day === null ? (
                            <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25">
                                Unlimited Calls
                            </span>
                        ) : (
                            <span
                                className={`px-2 py-0.5 rounded border ${
                                    (status.remaining_today ?? 0) <= 1
                                        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                        : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                                }`}
                            >
                                {status.ai_calls_today}/{status.max_ai_calls_per_day} today
                            </span>
                        )
                    ) : statusError ? (
                        <button
                            type="button"
                            onClick={() => void refreshMeta()}
                            className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25 hover:bg-rose-500/20 transition-colors cursor-pointer"
                        >
                            Quota offline · Retry
                        </button>
                    ) : (
                        <span className="text-slate-400">Syncing quota...</span>
                    )}
                </div>
            </div>

            {/* Collapsible Session History Panel */}
            {showHistory && (
                <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1120] max-h-60 overflow-y-auto px-3 py-2 space-y-1 flex-shrink-0">
                    <div className="flex items-center justify-between px-1 pb-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Recent Quant Sessions
                        </span>
                        <button
                            type="button"
                            onClick={handleNewChat}
                            className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                        >
                            + New Chat
                        </button>
                    </div>
                    {sessions.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 px-1 py-2">
                            No saved sessions yet. Start a conversation below.
                        </p>
                    ) : (
                        sessions.map((sess) => (
                            <div
                                key={sess.id}
                                onClick={() => void handleSelectSession(sess.id)}
                                className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors ${
                                    activeSessionId === sess.id
                                        ? 'bg-cyan-500/15 text-cyan-900 dark:text-white border border-cyan-500/30'
                                        : 'hover:bg-slate-200/60 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                                }`}
                            >
                                <div className="min-w-0 flex-1">
                                    <div className="font-medium truncate">{sess.title}</div>
                                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                        {sess.view_context || 'Dashboard'}
                                        {sess.symbol ? ` · ${sess.symbol}` : ''}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={(e) => void handleDeleteSession(e, sess.id)}
                                    title="Delete session"
                                    className="opacity-60 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/15 hover:text-rose-500 transition-colors cursor-pointer"
                                >
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        ))
                    )}
                </div>
            )}

            {/* Chat Stream */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
                {isLoadingSession ? (
                    <div className="flex items-center justify-center h-32 text-xs text-slate-400">
                        Loading conversation history...
                    </div>
                ) : messages.length === 0 ? (
                    <div className="space-y-4 py-2">
                        <div className="p-4 rounded-2xl bg-gradient-to-br from-cyan-500/10 via-indigo-500/10 to-transparent border border-cyan-500/20">
                            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-700 dark:text-cyan-300 mb-1.5">
                                <Sparkles className="w-3.5 h-3.5" />
                                Ready on {currentView}
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                Ask about <strong className="text-slate-900 dark:text-white">{globalSymbol}</strong> ({globalInterval}),
                                strategy architecture, backtest diagnostics, risk sizing, or your running bots.
                                {!isProOrAbove && ' Upgrade to Pro to inject live portfolio, bot PnL & backtest telemetry automatically.'}
                            </p>
                        </div>

                        <div className="space-y-2">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-0.5">
                                Suggested for {currentView}
                            </div>
                            <div className="grid gap-2">
                                {quickPrompts.map((qp) => (
                                    <button
                                        key={qp.label}
                                        type="button"
                                        onClick={() => void sendPrompt(qp.prompt)}
                                        className="text-left p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1424] hover:border-cyan-500/50 hover:bg-cyan-500/5 transition-colors cursor-pointer group"
                                    >
                                        <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-100">
                                            <span>{qp.label}</span>
                                            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-cyan-400 transition-colors" />
                                        </div>
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                                            {qp.prompt}
                                        </p>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {sessions.length > 0 && (
                            <div className="space-y-2 pt-1">
                                <div className="flex items-center justify-between px-0.5">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                        Resume Recent Session
                                    </span>
                                    {sessions.length > 3 && (
                                        <button
                                            type="button"
                                            onClick={() => setShowHistory(true)}
                                            className="text-[10px] font-semibold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                                        >
                                            View all ({sessions.length})
                                        </button>
                                    )}
                                </div>
                                <div className="space-y-1.5">
                                    {sessions.slice(0, 3).map((sess) => (
                                        <button
                                            key={sess.id}
                                            type="button"
                                            onClick={() => void handleSelectSession(sess.id)}
                                            className="w-full text-left px-3 py-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0B1120] hover:border-cyan-500/40 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                                        >
                                            <div className="min-w-0">
                                                <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                                                    {sess.title}
                                                </div>
                                                <div className="text-[10px] text-slate-400 truncate">
                                                    {sess.view_context || 'Dashboard'}
                                                    {sess.symbol ? ` · ${sess.symbol}` : ''}
                                                </div>
                                            </div>
                                            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    messages.map((msg) => {
                        const isUser = msg.role === 'user';
                        return (
                            <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                                <div
                                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 ${
                                        isUser
                                            ? 'bg-gradient-to-br from-indigo-600 to-indigo-700 text-white shadow-sm'
                                            : 'bg-slate-50 dark:bg-[#0D1424] border border-slate-200 dark:border-slate-800/90 text-slate-800 dark:text-slate-200'
                                    }`}
                                >
                                    {!isUser && (msg.context_summary?.badges?.length || msg.provider_used) ? (
                                        <div className="flex flex-wrap items-center gap-1.5 mb-2 pb-1.5 border-b border-slate-200/70 dark:border-slate-800">
                                            {msg.provider_used && (
                                                <span className="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 font-mono text-[9px] font-bold uppercase">
                                                    {msg.provider_used}
                                                </span>
                                            )}
                                            {msg.context_summary?.badges?.slice(0, 4).map((b, idx) => (
                                                <span
                                                    key={idx}
                                                    className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[9px] font-mono"
                                                >
                                                    {b}
                                                </span>
                                            ))}
                                        </div>
                                    ) : null}

                                    {msg.content ? (
                                        <SafeMarkdownRenderer
                                            content={msg.content}
                                            variant={isUser ? 'user' : 'assistant'}
                                        />
                                    ) : (
                                        <div className="flex items-center gap-1.5 py-1">
                                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce [animation-delay:-0.3s]" />
                                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce [animation-delay:-0.15s]" />
                                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce" />
                                        </div>
                                    )}

                                    {!isUser && msg.content && !msg.isStreaming && (
                                        <div className="mt-2 pt-1.5 border-t border-slate-200/60 dark:border-slate-800/80 flex items-center justify-end">
                                            <button
                                                type="button"
                                                onClick={() => void handleCopyMessage(msg.id, msg.content)}
                                                className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                            >
                                                {copiedMessageId === msg.id ? (
                                                    <>
                                                        <Check className="w-3 h-3 text-emerald-500" />
                                                        <span className="text-emerald-500">Copied</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Copy className="w-3 h-3" />
                                                        <span>Copy</span>
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {/* Actionable Handoff Cards */}
                                {!isUser && msg.actions && msg.actions.length > 0 && !msg.isStreaming && (
                                    <div className="mt-2 flex flex-wrap gap-1.5 max-w-[92%]">
                                        {msg.actions.map((act, idx) => (
                                            <button
                                                key={`${act.type}-${idx}`}
                                                type="button"
                                                onClick={() => handleActionCardClick(act)}
                                                title={act.description}
                                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
                                                    act.type === 'upgrade_pro'
                                                        ? 'bg-amber-500/10 border-amber-500/35 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
                                                        : 'bg-white dark:bg-[#0D1424] border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:border-cyan-500/50 hover:text-cyan-600 dark:hover:text-cyan-300'
                                                }`}
                                            >
                                                {ACTION_ICON_MAP[act.type] || <ArrowUpRight className="w-3.5 h-3.5" />}
                                                <span>{act.label}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })
                )}

                {limitBanner && (
                    <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs space-y-2">
                        <div className="flex items-start gap-2 text-amber-800 dark:text-amber-200 font-medium">
                            <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0 mt-0.5" />
                            <span>{limitBanner}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => {
                                onNavigate?.(AppView.SETTINGS, 'billing');
                                onClose();
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition-colors cursor-pointer"
                        >
                            <Crown className="w-3.5 h-3.5" />
                            <span>Upgrade to Pro</span>
                        </button>
                    </div>
                )}

                <div ref={messagesEndRef} />
            </div>

            {/* Composer */}
            <footer className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1120] p-3 flex-shrink-0">
                <form onSubmit={handleFormSubmit} className="flex items-end gap-2">
                    <textarea
                        ref={textareaRef}
                        rows={1}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder={`Ask Quant AI about ${globalSymbol} or ${currentView}...`}
                        disabled={isStreaming}
                        className="flex-1 resize-none rounded-xl px-3 py-2.5 text-sm bg-slate-100 dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700/80 focus:outline-none focus:border-cyan-500 dark:focus:border-cyan-400 leading-snug max-h-36"
                    />
                    {isStreaming ? (
                        <button
                            type="button"
                            onClick={handleStopStreaming}
                            title="Stop generating"
                            className="h-10 px-3.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer flex-shrink-0"
                        >
                            <Square className="w-3.5 h-3.5 fill-current" />
                            <span>Stop</span>
                        </button>
                    ) : (
                        <button
                            type="submit"
                            disabled={!input.trim()}
                            title="Send (Enter)"
                            className="h-10 px-3.5 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer flex-shrink-0"
                        >
                            <Send className="w-3.5 h-3.5" />
                            <span>Ask</span>
                        </button>
                    )}
                </form>
                <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400 dark:text-slate-500 px-0.5">
                    <span>Enter to send · Shift+Enter newline · Ctrl+K toggle</span>
                    <span>Verify signals before execution</span>
                </div>
            </footer>
        </aside>
    );
};

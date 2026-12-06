import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/context/ToastContext';
import { useBacktestSocket } from '@/hooks/useBacktestSocket';
import { aiFoundryService } from '@/services/aiFoundryService';
import {
    AIProviderInfo,
    ASTValidationResult,
    FoundryBacktestConfig,
    FoundryQuotaSummary,
    KnowledgeContextFile,
    OptimizableParamConfig,
    OptimizationParamRange,
    RealBacktestResult,
    RealOptimizationRow,
    SavedFoundryStrategy,
} from '../types';

const buildDefaultRanges = (
    params: Record<string, OptimizableParamConfig>,
    prevRanges: Record<string, OptimizationParamRange> = {},
): Record<string, OptimizationParamRange> => {
    const next: Record<string, OptimizationParamRange> = {};
    for (const [key, cfg] of Object.entries(params)) {
        if (cfg.type !== 'number') continue;
        if (prevRanges[key]) {
            next[key] = prevRanges[key];
            continue;
        }
        const defVal = Number(cfg.default ?? 10);
        const min = cfg.min !== undefined ? Number(cfg.min) : Math.max(1, Math.floor(defVal * 0.5));
        const max = cfg.max !== undefined ? Number(cfg.max) : Math.max(min + 5, Math.ceil(defVal * 2));
        const step = cfg.step !== undefined && Number(cfg.step) > 0 ? Number(cfg.step) : 1;
        next[key] = { start: min, end: max, step };
    }
    return next;
};

const buildDefaultActiveParams = (
    params: Record<string, OptimizableParamConfig>,
    prevActive: Record<string, any> = {},
): Record<string, any> => {
    const next: Record<string, any> = {};
    for (const [key, cfg] of Object.entries(params)) {
        next[key] = prevActive[key] !== undefined ? prevActive[key] : cfg.default;
    }
    return next;
};

const defaultStartDate = () => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return d.toISOString().split('T')[0];
};

const defaultEndDate = () => new Date().toISOString().split('T')[0];

export const useAIFoundry = () => {
    const { showToast } = useToast();
    const { lastMessage } = useBacktestSocket();

    // Composer & Generation State
    const [prompt, setPrompt] = useState(() => {
        try {
            const handoff = sessionStorage.getItem('quant_ai_foundry_prompt');
            if (handoff) {
                sessionStorage.removeItem('quant_ai_foundry_prompt');
                return handoff;
            }
        } catch {
            // ignore storage errors
        }
        return '';
    });

    useEffect(() => {
        const handleFoundryHandoff = (e: Event) => {
            const detail = (e as CustomEvent<{ prompt?: string }>)?.detail;
            if (detail?.prompt) {
                setPrompt(detail.prompt);
                try {
                    sessionStorage.removeItem('quant_ai_foundry_prompt');
                } catch {
                    // ignore
                }
            }
        };
        window.addEventListener('quant-ai:foundry-prompt', handleFoundryHandoff);
        return () => window.removeEventListener('quant-ai:foundry-prompt', handleFoundryHandoff);
    }, []);
    const [strategyName, setStrategyName] = useState('AIFoundryStrategy');
    const [generatedCode, setGeneratedCode] = useState('');
    const [isGenerating, setIsGenerating] = useState(false);
    const [providers, setProviders] = useState<AIProviderInfo[]>([]);
    const [selectedProvider, setSelectedProvider] = useState<string>('auto');
    const [quota, setQuota] = useState<FoundryQuotaSummary | null>(null);

    // AST Validation & Params
    const [validation, setValidation] = useState<ASTValidationResult | null>(null);
    const [isValidating, setIsValidating] = useState(false);
    const [optimizableParams, setOptimizableParams] = useState<Record<string, OptimizableParamConfig>>({});
    const [activeParams, setActiveParams] = useState<Record<string, any>>({});
    const [optimizationRanges, setOptimizationRanges] = useState<Record<string, OptimizationParamRange>>({});

    // Saved Strategies & Knowledge Context
    const [savedStrategies, setSavedStrategies] = useState<SavedFoundryStrategy[]>([]);
    const [isSaving, setIsSaving] = useState(false);
    const [knowledgeFiles, setKnowledgeFiles] = useState<KnowledgeContextFile[]>([]);
    const [selectedKnowledgeFiles, setSelectedKnowledgeFiles] = useState<string[]>([]);
    const [isUploadingKnowledge, setIsUploadingKnowledge] = useState(false);

    // Market & Backtest Config
    const [exchanges, setExchanges] = useState<string[]>([]);
    const [markets, setMarkets] = useState<string[]>([]);
    const [config, setConfig] = useState<FoundryBacktestConfig>({
        exchange: 'binance',
        symbol: 'BTC/USDT',
        timeframe: '1h',
        startDate: defaultStartDate(),
        endDate: defaultEndDate(),
        initialCash: 10000,
        commission: 0.001,
        leverage: 1,
        stopLoss: 0,
        takeProfit: 0,
    });

    // Optimization Config
    const [optMethod, setOptMethod] = useState<'grid' | 'genetic'>('grid');
    const [optTarget, setOptTarget] = useState<'profit' | 'sharpe' | 'win_rate' | 'drawdown'>('sharpe');
    const [minTrades, setMinTrades] = useState(3);
    const [populationSize, setPopulationSize] = useState(16);
    const [generations, setGenerations] = useState(5);

    // Execution State
    const [activeTab, setActiveTab] = useState<'code' | 'results' | 'optimize'>('code');
    const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
    const [activeTaskMode, setActiveTaskMode] = useState<'backtest' | 'optimize' | null>(null);
    const [taskProgress, setTaskProgress] = useState(0);
    const [taskStatusText, setTaskStatusText] = useState('');
    const [backtestResults, setBacktestResults] = useState<RealBacktestResult | null>(null);
    const [optimizationResults, setOptimizationResults] = useState<RealOptimizationRow[]>([]);
    const [appliedOptParams, setAppliedOptParams] = useState<Record<string, number> | null>(null);

    const validationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const skipNextAutoValidateRef = useRef(false);
    const handledTasksRef = useRef<Set<string>>(new Set());

    const refreshProvidersAndQuota = useCallback(async () => {
        try {
            const data = await aiFoundryService.getProvidersAndQuota();
            setProviders(data.providers || []);
            setQuota(data.quota || null);
        } catch (err) {
            console.error('Failed to load AI providers:', err);
        }
    }, []);

    const refreshSavedStrategies = useCallback(async () => {
        try {
            const items = await aiFoundryService.listStrategies();
            setSavedStrategies(items);
        } catch (err) {
            console.error('Failed to load saved strategies:', err);
        }
    }, []);

    const refreshKnowledgeFiles = useCallback(async () => {
        try {
            const files = await aiFoundryService.listKnowledgeFiles();
            setKnowledgeFiles(files);
        } catch (err) {
            console.error('Failed to load knowledge files:', err);
        }
    }, []);

    // Initial mount load
    useEffect(() => {
        refreshProvidersAndQuota();
        refreshSavedStrategies();
        refreshKnowledgeFiles();

        const loadExchanges = async () => {
            try {
                const exList = await aiFoundryService.getExchanges();
                setExchanges(exList);
                if (exList.length > 0 && !exList.includes('binance')) {
                    setConfig((prev) => ({ ...prev, exchange: exList[0] }));
                }
            } catch (err) {
                console.error('Failed to load exchanges:', err);
            }
        };
        loadExchanges();
    }, [refreshProvidersAndQuota, refreshSavedStrategies, refreshKnowledgeFiles]);

    // Load market pairs when exchange changes
    useEffect(() => {
        if (!config.exchange) return;
        let cancelled = false;
        aiFoundryService
            .getMarkets(config.exchange)
            .then((pairs) => {
                if (cancelled) return;
                setMarkets(pairs);
                if (pairs.length > 0 && !pairs.includes(config.symbol)) {
                    const preferred = pairs.includes('BTC/USDT') ? 'BTC/USDT' : pairs[0];
                    setConfig((prev) => ({ ...prev, symbol: preferred }));
                }
            })
            .catch(() => {
                if (!cancelled) setMarkets([]);
            });
        return () => {
            cancelled = true;
        };
    }, [config.exchange]);

    const applyValidationState = useCallback((v: ASTValidationResult) => {
        setValidation(v);
        const inferred = v.inferred_params || {};
        setOptimizableParams(inferred);
        setActiveParams((prev) => buildDefaultActiveParams(inferred, prev));
        setOptimizationRanges((prev) => buildDefaultRanges(inferred, prev));
    }, []);

    // Debounced live AST validation on manual code edit
    useEffect(() => {
        if (skipNextAutoValidateRef.current) {
            skipNextAutoValidateRef.current = false;
            return;
        }
        if (!generatedCode.trim()) {
            setValidation(null);
            setOptimizableParams({});
            setActiveParams({});
            setOptimizationRanges({});
            return;
        }

        if (validationTimerRef.current) clearTimeout(validationTimerRef.current);
        validationTimerRef.current = setTimeout(async () => {
            setIsValidating(true);
            try {
                const v = await aiFoundryService.validateCode(generatedCode);
                applyValidationState(v);
            } catch {
                // Ignore transient errors while typing
            } finally {
                setIsValidating(false);
            }
        }, 450);

        return () => {
            if (validationTimerRef.current) clearTimeout(validationTimerRef.current);
        };
    }, [generatedCode, applyValidationState]);

    const handleTaskCompletion = useCallback(
        (taskId: string, mode: 'backtest' | 'optimize', payload: any) => {
            if (handledTasksRef.current.has(taskId)) return;
            handledTasksRef.current.add(taskId);
            setActiveTaskId(null);
            setActiveTaskMode(null);
            setTaskProgress(100);

            if (!payload) {
                showToast('Task completed with empty payload.', 'error');
                return;
            }

            if (!Array.isArray(payload) && (payload.status === 'error' || payload.error)) {
                const msg = payload.message || payload.error || 'Execution returned an error.';
                setTaskStatusText(msg);
                showToast(msg, 'error');
                return;
            }

            if (mode === 'backtest') {
                setBacktestResults(payload as RealBacktestResult);
                setActiveTab('results');
                setTaskStatusText('Backtest completed');
                showToast('Real backtest completed!', 'success');
            } else {
                const rows = Array.isArray(payload) ? (payload as RealOptimizationRow[]) : [];
                setOptimizationResults(rows);
                setActiveTab('optimize');
                setTaskStatusText(`Optimization completed (${rows.length} valid combinations)`);
                if (rows.length > 0) {
                    showToast(`Optimization complete! Top return: ${rows[0].profitPercent.toFixed(2)}%`, 'success');
                } else {
                    showToast('Optimization finished, but no runs met the minimum trades filter.', 'info');
                }
            }
            refreshProvidersAndQuota();
        },
        [showToast, refreshProvidersAndQuota],
    );

    // WebSocket listener for Celery progress
    useEffect(() => {
        if (!lastMessage || !activeTaskId || lastMessage.task_id !== activeTaskId || !activeTaskMode) return;

        if (lastMessage.progress !== undefined) {
            setTaskProgress(lastMessage.progress);
        }

        const metaData = lastMessage.payload || lastMessage.data;
        if (activeTaskMode === 'optimize' && metaData?.current) {
            setTaskStatusText(
                `Iteration ${metaData.current}/${metaData.total} • Best: ${metaData.best_profit ?? 0}%`,
            );
        } else if (metaData?.status && typeof metaData.status === 'string') {
            setTaskStatusText(metaData.status);
        }

        const status = String(lastMessage.status || '').toUpperCase();
        if (status === 'COMPLETED' || status === 'SUCCESS') {
            handleTaskCompletion(activeTaskId, activeTaskMode, lastMessage.payload || lastMessage.data);
        } else if (status === 'FAILED' || status === 'FAILURE') {
            if (handledTasksRef.current.has(activeTaskId)) return;
            handledTasksRef.current.add(activeTaskId);
            setActiveTaskId(null);
            setActiveTaskMode(null);
            const errMsg = metaData?.error || metaData?.message || 'Task execution failed.';
            setTaskStatusText(errMsg);
            showToast(errMsg, 'error');
        } else if (status === 'REVOKED') {
            handledTasksRef.current.add(activeTaskId);
            setActiveTaskId(null);
            setActiveTaskMode(null);
            setTaskProgress(0);
            setTaskStatusText('Stopped by user');
            showToast('Task cancelled.', 'info');
        }
    }, [lastMessage, activeTaskId, activeTaskMode, handleTaskCompletion, showToast]);

    // HTTP polling fallback alongside WebSocket so results always resolve
    useEffect(() => {
        if (!activeTaskId || !activeTaskMode) return;
        const interval = setInterval(async () => {
            try {
                const st = await aiFoundryService.getTaskStatus(activeTaskId);
                if (typeof st.percent === 'number') setTaskProgress(st.percent);
                if (st.current && st.total) {
                    setTaskStatusText(`Iteration ${st.current}/${st.total}`);
                }

                if (st.status === 'Completed') {
                    clearInterval(interval);
                    handleTaskCompletion(activeTaskId, activeTaskMode, st.result);
                } else if (st.status === 'Failed') {
                    clearInterval(interval);
                    if (handledTasksRef.current.has(activeTaskId)) return;
                    handledTasksRef.current.add(activeTaskId);
                    setActiveTaskId(null);
                    setActiveTaskMode(null);
                    const errMsg = st.error || 'Task failed.';
                    setTaskStatusText(errMsg);
                    showToast(errMsg, 'error');
                }
            } catch {
                // Keep polling silently
            }
        }, 1600);

        return () => clearInterval(interval);
    }, [activeTaskId, activeTaskMode, handleTaskCompletion, showToast]);

    const handleGenerateStrategy = async () => {
        if (!prompt.trim()) {
            showToast('Please describe the trading strategy you want to build.', 'error');
            return;
        }
        setIsGenerating(true);
        setBacktestResults(null);
        setOptimizationResults([]);
        setAppliedOptParams(null);
        setActiveTab('code');

        try {
            const res = await aiFoundryService.generateStrategy({
                prompt,
                provider: selectedProvider,
                knowledge_files: selectedKnowledgeFiles,
            });
            skipNextAutoValidateRef.current = true;
            setGeneratedCode(res.code);
            applyValidationState(res.validation);
            if (res.class_name) {
                setStrategyName(res.class_name);
            }
            if (res.validation.valid) {
                showToast(`Strategy generated via ${res.provider_used}!`, 'success');
            } else {
                showToast('Code generated with AST warnings/errors — review before running.', 'info');
            }
            refreshProvidersAndQuota();
        } catch (err: any) {
            const detail = err?.response?.data?.detail || 'Failed to generate strategy.';
            showToast(detail, 'error');
        } finally {
            setIsGenerating(false);
        }
    };

    const handleSaveStrategy = async () => {
        if (!generatedCode.trim()) return;
        setIsSaving(true);
        try {
            const saved = await aiFoundryService.saveStrategy({
                name: strategyName || 'AIFoundryStrategy',
                code: generatedCode,
                prompt,
                provider: selectedProvider,
                default_symbol: config.symbol,
                default_timeframe: config.timeframe,
            });
            setStrategyName(saved.name);
            if (saved.validation) applyValidationState(saved.validation);
            await refreshSavedStrategies();
            showToast(`Saved '${saved.name}.py' to your workspace!`, 'success');
        } catch (err: any) {
            const detail = err?.response?.data?.detail || 'Save failed.';
            showToast(detail, 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleLoadStrategy = async (name: string) => {
        try {
            const loaded = await aiFoundryService.getStrategy(name);
            skipNextAutoValidateRef.current = true;
            setStrategyName(loaded.name);
            setGeneratedCode(loaded.code || '');
            setPrompt(loaded.prompt || '');
            if (loaded.validation) applyValidationState(loaded.validation);
            if (loaded.default_symbol || loaded.default_timeframe) {
                setConfig((prev) => ({
                    ...prev,
                    symbol: loaded.default_symbol || prev.symbol,
                    timeframe: loaded.default_timeframe || prev.timeframe,
                }));
            }
            setBacktestResults(null);
            setOptimizationResults([]);
            setAppliedOptParams(null);
            setActiveTab('code');
            showToast(`Loaded '${loaded.name}'`, 'info');
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to load strategy.', 'error');
        }
    };

    const handleDeleteStrategy = async (name: string) => {
        try {
            await aiFoundryService.deleteStrategy(name);
            await refreshSavedStrategies();
            showToast(`Deleted '${name}'`, 'info');
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to delete strategy.', 'error');
        }
    };

    const handleUploadKnowledge = async (file: File) => {
        setIsUploadingKnowledge(true);
        try {
            const uploaded = await aiFoundryService.uploadKnowledgeFile(file);
            await refreshKnowledgeFiles();
            setSelectedKnowledgeFiles((prev) =>
                prev.includes(uploaded.filename) ? prev : [...prev, uploaded.filename],
            );
            showToast(`Uploaded '${uploaded.filename}' as reference context.`, 'success');
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Upload failed.', 'error');
        } finally {
            setIsUploadingKnowledge(false);
        }
    };

    const handleDeleteKnowledge = async (filename: string) => {
        try {
            await aiFoundryService.deleteKnowledgeFile(filename);
            setSelectedKnowledgeFiles((prev) => prev.filter((f) => f !== filename));
            await refreshKnowledgeFiles();
            showToast(`Removed '${filename}'`, 'info');
        } catch (err: any) {
            showToast(err?.response?.data?.detail || 'Failed to remove file.', 'error');
        }
    };

    const handleRunBacktest = async (overrideParams?: Record<string, any>) => {
        if (!generatedCode.trim()) return;
        if (validation && !validation.valid) {
            showToast('Fix AST validation errors before running backtest.', 'error');
            return;
        }
        const paramsToUse = overrideParams || activeParams;
        setActiveTaskMode('backtest');
        setTaskProgress(5);
        setTaskStatusText('Validating & queuing real backtest...');
        setBacktestResults(null);

        try {
            const res = await aiFoundryService.runBacktest({
                strategy_name: strategyName || 'AIFoundryStrategy',
                code: generatedCode,
                symbol: config.symbol,
                timeframe: config.timeframe,
                initial_cash: config.initialCash,
                start_date: config.startDate || undefined,
                end_date: config.endDate || undefined,
                params: paramsToUse,
                commission: config.commission,
                leverage: config.leverage,
                stop_loss: config.stopLoss,
                take_profit: config.takeProfit,
            });
            setStrategyName(res.strategy_name);
            setActiveTaskId(res.task_id);
            await refreshSavedStrategies();
            setActiveTab('results');
        } catch (err: any) {
            setActiveTaskMode(null);
            setTaskProgress(0);
            showToast(err?.response?.data?.detail || 'Failed to queue backtest.', 'error');
        }
    };

    const handleRunOptimization = async () => {
        if (!generatedCode.trim()) return;
        if (validation && !validation.valid) {
            showToast('Fix AST validation errors before running optimization.', 'error');
            return;
        }
        if (Object.keys(optimizationRanges).length === 0) {
            showToast('No tunable numeric parameters detected for optimization.', 'error');
            return;
        }

        setActiveTaskMode('optimize');
        setTaskProgress(5);
        setTaskStatusText(`Queuing ${optMethod} optimization...`);
        setOptimizationResults([]);

        try {
            const res = await aiFoundryService.runOptimization({
                strategy_name: strategyName || 'AIFoundryStrategy',
                code: generatedCode,
                symbol: config.symbol,
                timeframe: config.timeframe,
                initial_cash: config.initialCash,
                start_date: config.startDate || undefined,
                end_date: config.endDate || undefined,
                params: optimizationRanges,
                method: optMethod,
                population_size: populationSize,
                generations,
                opt_target: optTarget,
                min_trades: minTrades,
                commission: config.commission,
                leverage: config.leverage,
                stop_loss: config.stopLoss,
                take_profit: config.takeProfit,
            });
            setStrategyName(res.strategy_name);
            setActiveTaskId(res.task_id);
            await refreshSavedStrategies();
        } catch (err: any) {
            setActiveTaskMode(null);
            setTaskProgress(0);
            showToast(err?.response?.data?.detail || 'Failed to queue optimization.', 'error');
        }
    };

    const handleStopTask = async () => {
        if (!activeTaskId) return;
        handledTasksRef.current.add(activeTaskId);
        try {
            await aiFoundryService.revokeTask(activeTaskId);
        } catch {
            // ignore
        } finally {
            setActiveTaskId(null);
            setActiveTaskMode(null);
            setTaskProgress(0);
            setTaskStatusText('Cancelled');
        }
    };

    const handleApplyOptimizedParams = (params: Record<string, number>) => {
        setActiveParams((prev) => ({ ...prev, ...params }));
        setAppliedOptParams(params);
        handleRunBacktest({ ...activeParams, ...params });
    };

    const handleClearEditor = () => {
        setGeneratedCode('');
        setValidation(null);
        setOptimizableParams({});
        setActiveParams({});
        setOptimizationRanges({});
        setBacktestResults(null);
        setOptimizationResults([]);
        setAppliedOptParams(null);
        setActiveTab('code');
    };

    return {
        prompt,
        setPrompt,
        strategyName,
        setStrategyName,
        generatedCode,
        setGeneratedCode,
        isGenerating,
        providers,
        selectedProvider,
        setSelectedProvider,
        quota,
        validation,
        isValidating,
        optimizableParams,
        activeParams,
        setActiveParams,
        optimizationRanges,
        setOptimizationRanges,
        savedStrategies,
        isSaving,
        knowledgeFiles,
        selectedKnowledgeFiles,
        setSelectedKnowledgeFiles,
        isUploadingKnowledge,
        exchanges,
        markets,
        config,
        setConfig,
        optMethod,
        setOptMethod,
        optTarget,
        setOptTarget,
        minTrades,
        setMinTrades,
        populationSize,
        setPopulationSize,
        generations,
        setGenerations,
        activeTab,
        setActiveTab,
        isRunningTask: Boolean(activeTaskId),
        activeTaskMode,
        taskProgress,
        taskStatusText,
        backtestResults,
        optimizationResults,
        appliedOptParams,
        handleGenerateStrategy,
        handleSaveStrategy,
        handleLoadStrategy,
        handleDeleteStrategy,
        handleUploadKnowledge,
        handleDeleteKnowledge,
        handleRunBacktest,
        handleRunOptimization,
        handleStopTask,
        handleApplyOptimizedParams,
        handleClearEditor,
    };
};

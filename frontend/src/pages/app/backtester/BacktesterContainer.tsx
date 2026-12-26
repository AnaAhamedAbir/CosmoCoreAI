import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useBacktest } from '@/context/BacktestContext';
import { useToast } from '@/context/ToastContext';
import { MOCK_STRATEGY_PARAMS } from '@/constants';
import {
    fetchCustomStrategyList,
    fetchStrategyCode,
    generateStrategy,
    saveCustomStrategy,
    uploadStrategyFile,
    revokeBacktestTask,
    uploadBacktestDataFile,
    fetchBacktestHistory,
    fetchBacktestQuota,
    fetchHistorySnapshot,
    getBacktestStatus,
} from '@/services/backtester';
import { indicatorService } from '@/services/indicatorService';
import { SavedIndicator, BacktestResult, BacktestHistoryItem, BacktestQuotaStatus } from '@/types';
import { useMarketData } from './hooks/useMarketData';
import { useBacktestExecution, type BacktestStage } from './hooks/useBacktestExecution';

import { BacktestForm } from './components/BacktestForm';
import { ResultsPanel } from './components/ResultsPanel';
import { BatchResults } from './components/BatchResults';
import { AIStrategyLab } from './components/AIStrategyLab';
import { DownloadDataModal } from './components/DownloadDataModal';
import { UpgradeProModal } from './components/UpgradeProModal';
import { MyStrategiesModal } from './components/MyStrategiesModal';
import { useDownloadData } from './hooks/useDownloadData';
import { WalkForwardResults } from './components/WalkForwardResults';
import { MobileBacktesterShell } from './components/MobileBacktesterShell';
import { estimateGridCombinations, MAX_GRID_COMBINATIONS } from './components/StrategyParams';
import EquityChart from '@/components/features/backtest/EquityChart';

import {
    PlayIcon, CodeIcon, Download, GitMerge, Square, LayoutGrid,
    Layers, History, PanelLeftClose, PanelLeftOpen, GitCompare, X, Trash2, Sparkles, CheckSquare, AlertTriangle,
    Crown, Database, FolderCode, CheckCircle2, Rocket
} from 'lucide-react';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';

const STAGE_STEPS: { id: string; label: string }[] = [
    { id: 'queued', label: 'Queued' },
    { id: 'loading_data', label: 'Market Data' },
    { id: 'executing', label: 'Engine / Sandbox' },
    { id: 'analyzing', label: 'Analytics & Report' },
];

const getActiveStageIndex = (stage: BacktestStage): number => {
    if (stage === 'completed') return 4;
    if (stage === 'analyzing') return 3;
    if (stage === 'executing' || stage === 'sandbox_executing') return 2;
    if (stage === 'loading_data') return 1;
    return 0;
};

interface SavedRunSnapshot {
    runId: string;
    savedAt: string;
    label: string;
    result: BacktestResult;
    params: Record<string, any>;
    timeframe: string;
}

const LOCAL_HISTORY_KEY = 'cosmoquant_backtest_runs_v1';
const COMPARE_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EC4899'];

const formatLocalDateISO = (d: Date): string => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

const getDefaultStartDate = (daysAgo = 180): string => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return formatLocalDateISO(d);
};

const buildSmartOptRange = (defVal: any, rawMin?: any, rawMax?: any, rawStep?: any) => {
    const numDef = Number(defVal);
    if (typeof defVal === 'boolean' || defVal === '' || defVal === null || !Number.isFinite(numDef)) {
        return null;
    }
    const isInt = Number.isInteger(numDef) && (!rawStep || Number.isInteger(Number(rawStep)));
    const baseStep = Number.isFinite(Number(rawStep)) && Number(rawStep) > 0 ? Number(rawStep) : isInt ? 1 : 0.1;

    // Keep default ranges compact (~5 steps per param) so multi-param grid stays well under 500 combos
    const halfSpan = isInt ? Math.max(2, Math.round(Math.abs(numDef) * 0.4)) : Math.max(baseStep * 2, Number((Math.abs(numDef) * 0.3).toFixed(2)));
    let start = numDef - halfSpan;
    let end = numDef + halfSpan;

    if (Number.isFinite(Number(rawMin))) start = Math.max(Number(rawMin), start);
    if (Number.isFinite(Number(rawMax))) end = Math.min(Number(rawMax), end);
    if (numDef > 0 && start <= 0) start = isInt ? 1 : baseStep;
    if (end <= start) end = start + baseStep * 4;

    const span = end - start;
    let step = baseStep;
    const rawCount = Math.floor(span / step) + 1;
    if (rawCount > 5) {
        step = isInt ? Math.max(1, Math.ceil(span / 4)) : Number((span / 4).toFixed(3));
    }

    return {
        start: isInt ? Math.round(start) : Number(start.toFixed(3)),
        end: isInt ? Math.round(end) : Number(end.toFixed(3)),
        step: step > 0 ? step : baseStep,
    };
};

const parseParamsFromCode = (code: string): Record<string, any> => {
    const match = code.match(/#\s*@params\s*([\s\S]*?)#\s*@params_end/);
    if (match && match[1]) {
        try {
            const jsonString = match[1].replace(/^\s*#\s*/gm, '');
            return JSON.parse(jsonString);
        } catch (e) {
            console.error('Failed to parse param config:', e);
            return {};
        }
    }
    return {};
};

export const BacktesterContainer: React.FC = () => {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const deviceProfile = useDeviceProfile();
    const isPhoneMobileUI = deviceProfile.isPhoneMobileUI;

    const [quota, setQuota] = useState<BacktestQuotaStatus | null>(null);
    const [upgradeModalState, setUpgradeModalState] = useState<{ open: boolean; reason: string | null }>({
        open: false,
        reason: null,
    });
    const [isMyStrategiesOpen, setIsMyStrategiesOpen] = useState(false);

    const openUpgradeModal = useCallback((reason?: string) => {
        setUpgradeModalState({ open: true, reason: reason || null });
    }, []);

    const loadQuota = useCallback(async () => {
        try {
            const q = await fetchBacktestQuota();
            if (q && typeof q === 'object') setQuota(q);
        } catch {
            // Non-blocking
        }
    }, []);

    const {
        exchanges, markets, selectedExchange, setSelectedExchange,
        symbol, setSymbol, handleSyncData, isSyncing, syncProgress, syncStatusText,
    } = useMarketData();

    const {
        isDownloadModalOpen, setIsDownloadModalOpen, downloadType, setDownloadType,
        dlExchange, setDlExchange, dlMarkets, dlSymbol, setDlSymbol,
        dlTimeframe, setDlTimeframe, dlStartDate, setDlStartDate, dlEndDate, setDlEndDate,
        isDownloading, downloadProgress, isLoadingDlMarkets,
        handleStartDownload, handleStopDownload,
        tradeFiles: dlTradeFiles,
        selectedTradeFile: dlSelectedTradeFile,
        setSelectedTradeFile: setDlSelectedTradeFile,
        handleConvertData,
        isConverting: isDlConverting,
    } = useDownloadData();

    const {
        execute,
        markStopped,
        isLoading,
        progress,
        stage,
        elapsedSeconds,
        statusMessage,
        errorMessage,
        results: liveResults,
        taskId,
    } = useBacktestExecution({
        onQuotaExceeded: (detail) => openUpgradeModal(detail),
        onSettled: () => {
            void loadQuota();
        },
    });
    const {
        commission, setCommission,
        slippage, setSlippage,
        leverage, setLeverage,
        secondaryTimeframe,
        stopLoss, setStopLoss,
        takeProfit, setTakeProfit,
        trailingStop,
        positionSizing,
        positionSizeValue,
        direction,
        setParams: setContextParams,
    } = useBacktest();

    const [initialCash, setInitialCash] = useState(10000);
    const [enableRiskManagement, setEnableRiskManagement] = useState(true);
    const [activeTab, setActiveTabState] = useState<'single' | 'batch' | 'optimization' | 'walk_forward' | 'editor'>('single');
    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

    const [batchStrategies, setBatchStrategies] = useState<string[]>([]);
    const [strategies, setStrategies] = useState<string[]>([]);
    const [customStrategies, setCustomStrategies] = useState<string[]>([]);
    const [savedIndicators, setSavedIndicators] = useState<SavedIndicator[]>([]);
    const [selectedIndicatorId, setSelectedIndicatorId] = useState<number | null>(null);
    const [strategy, setStrategy] = useState('');
    const [timeframe, setTimeframe] = useState('1h');
    const [startDate, setStartDate] = useState(() => getDefaultStartDate(180));
    const [endDate, setEndDate] = useState(() => formatLocalDateISO(new Date()));
    const [mode, setMode] = useState<'backtest' | 'optimization' | 'walk_forward' | 'batch'>('backtest');

    // WFA & Optimization States
    const [wfaTrainWindow, setWfaTrainWindow] = useState(90);
    const [wfaTestWindow, setWfaTestWindow] = useState(30);
    const [wfaMethod, setWfaMethod] = useState('grid');
    const [wfaPopSize, setWfaPopSize] = useState(10);
    const [wfaGenerations, setWfaGenerations] = useState(5);
    const [wfaOptTarget, setWfaOptTarget] = useState('profit');
    const [wfaMinTrades, setWfaMinTrades] = useState(5);

    // Params State
    const [params, setParams] = useState<Record<string, any>>({});
    const [optimizationParams, setOptimizationParams] = useState<any>({});
    const [optimizableParams, setOptimizableParams] = useState<Record<string, any>>({});
    const [standardParamsConfig] = useState<Record<string, any>>(MOCK_STRATEGY_PARAMS);
    const [optimizationMethod, setOptimizationMethod] = useState<'gridSearch' | 'geneticAlgorithm'>('gridSearch');
    const [gaParams, setGaParams] = useState({ populationSize: 50, generations: 20 });

    // AI Strategy Lab State
    const [aiPrompt, setAiPrompt] = useState('');
    const [currentStrategyCode, setCurrentStrategyCode] = useState('# Code will appear here');
    const [customStrategyName, setCustomStrategyName] = useState('');
    const [isGenerating, setIsGenerating] = useState(false);
    const [isSavingStrategy, setIsSavingStrategy] = useState(false);
    const [fileName, setFileName] = useState('');
    const fileInputRef = useRef<HTMLInputElement>(null);

    // CSV Data Upload State
    const [dataSource, setDataSource] = useState<'database' | 'csv'>('database');
    const [csvFileName, setCsvFileName] = useState('');
    const [isUploadingData, setIsUploadingData] = useState(false);
    const dataFileInputRef = useRef<HTMLInputElement>(null);
    const [resultsTab, setResultsTab] = useState('overview');
    const [batchViewMode, setBatchViewMode] = useState<'table' | 'chart'>('table');

    // History, Loaded Snapshot & Compare State
    const [loadedSnapshotResult, setLoadedSnapshotResult] = useState<BacktestResult | null>(null);
    const [loadedSnapshotTaskId, setLoadedSnapshotTaskId] = useState<string | null>(null);
    const [savedRuns, setSavedRuns] = useState<SavedRunSnapshot[]>(() => {
        try {
            const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
            return raw ? JSON.parse(raw) : [];
        } catch {
            return [];
        }
    });
    const [dbHistory, setDbHistory] = useState<BacktestHistoryItem[]>([]);
    const [isHistoryOpen, setIsHistoryOpen] = useState(false);
    const [compareIds, setCompareIds] = useState<string[]>([]);
    const [isCompareOpen, setIsCompareOpen] = useState(false);
    const [selectedBatchResult, setSelectedBatchResult] = useState<any>(null);
    const [liveResultsVersion, setLiveResultsVersion] = useState(0);

    // Loaded historical snapshots take priority over previous live results (onRun clears loadedSnapshotResult)
    const activeResults = loadedSnapshotResult ?? liveResults;
    const activeTaskId = loadedSnapshotResult ? loadedSnapshotTaskId : taskId;

    // Refs for snapshot label metadata so editing form inputs never re-triggers history persistence/API spam
    const metaRef = useRef({ symbol, strategy, timeframe, params });
    metaRef.current = { symbol, strategy, timeframe, params };

    useEffect(() => {
        if (liveResults) {
            setLoadedSnapshotResult(null);
            setLoadedSnapshotTaskId(null);
            setLiveResultsVersion((v) => v + 1);
        }
    }, [liveResults]);

    // Escape key closes History Drawer, Compare Modal, and Batch Inspect Modal
    useEffect(() => {
        if (!isHistoryOpen && !isCompareOpen && !selectedBatchResult) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (selectedBatchResult) setSelectedBatchResult(null);
                else if (isCompareOpen) setIsCompareOpen(false);
                else if (isHistoryOpen) setIsHistoryOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isHistoryOpen, isCompareOpen, selectedBatchResult]);

    const loadStrategies = useCallback(async (preferredStrategy?: string): Promise<string[]> => {
        try {
            const [fullList, indicators] = await Promise.all([
                fetchCustomStrategyList(),
                indicatorService.getAll().catch(() => []),
            ]);
            setSavedIndicators(indicators || []);
            const combined = Array.isArray(fullList) ? fullList : [];
            if (combined.length > 0) {
                setStrategies(combined);
                setCustomStrategies(combined);
                setStrategy((prev) => {
                    if (preferredStrategy && combined.includes(preferredStrategy)) {
                        return preferredStrategy;
                    }
                    return !prev || !combined.includes(prev) ? combined[0] : prev;
                });
            }
            return combined;
        } catch (e) {
            console.error('Failed to load strategies:', e);
            showToast('Failed to load strategy list', 'error');
            return [];
        }
    }, [showToast]);

    const loadDbHistory = useCallback(async () => {
        try {
            const rows = await fetchBacktestHistory(25);
            if (Array.isArray(rows)) setDbHistory(rows);
        } catch {
            // Non-blocking
        }
    }, []);

    useEffect(() => {
        loadStrategies();
        loadDbHistory();
        loadQuota();
    }, [loadStrategies, loadDbHistory, loadQuota]);

    // Persist completed single runs into local snapshot history (fires ONLY when a new live result arrives)
    useEffect(() => {
        if (!liveResults || Array.isArray(liveResults) || liveResults.steps_detail || liveResults.results) return;
        if (liveResults.status !== 'success') return;

        const { symbol: curSymbol, strategy: curStrategy, timeframe: curTimeframe, params: curParams } = metaRef.current;
        const snapId = taskId || `run_${Date.now()}`;
        setSavedRuns((prev) => {
            if (prev.some((r) => r.runId === snapId)) return prev;
            const compactResult: BacktestResult = {
                ...liveResults,
                candle_data: Array.isArray(liveResults.candle_data) ? liveResults.candle_data.slice(-1500) : liveResults.candle_data,
            };
            const next: SavedRunSnapshot[] = [
                {
                    runId: snapId,
                    savedAt: new Date().toISOString(),
                    label: `${liveResults.symbol || curSymbol} • ${liveResults.strategy || curStrategy} (${curTimeframe})`,
                    result: compactResult,
                    params: { ...curParams },
                    timeframe: curTimeframe,
                },
                ...prev,
            ].slice(0, 12);
            try {
                localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(next));
            } catch {
                try {
                    const trimmed = next.map((item, i) =>
                        i === 0 ? { ...item, result: { ...item.result, candle_data: [] } } : item
                    );
                    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(trimmed.slice(0, 6)));
                } catch { /* ignore */ }
            }
            return next;
        });
        loadDbHistory();
    }, [liveResults, taskId, loadDbHistory]);

    useEffect(() => {
        let cancelled = false;
        const updateParams = async () => {
            if (selectedIndicatorId) {
                const ind = savedIndicators.find((i: any) => i.id === selectedIndicatorId);
                if (ind) {
                    setCurrentStrategyCode(ind.code || '# Custom Indicator Logic');
                    const finalParams = ind.parameters || {};
                    setOptimizableParams(finalParams);
                    const newParams: any = {};
                    const newOptParams: any = {};
                    Object.entries(finalParams).forEach(([key, val]: [string, any]) => {
                        const isObj = typeof val === 'object' && val !== null && 'default' in val;
                        const defaultVal = isObj ? val.default : val;
                        newParams[key] = defaultVal;
                        const optRange = buildSmartOptRange(
                            defaultVal,
                            isObj ? val.min : undefined,
                            isObj ? val.max : undefined,
                            isObj ? val.step : undefined
                        );
                        if (optRange) newOptParams[key] = optRange;
                    });
                    setParams(newParams);
                    setOptimizationParams(newOptParams);
                    return;
                }
            }

            if (!strategy) return;

            const isCustom = customStrategies.includes(strategy);
            if (isCustom) {
                try {
                    const data = await fetchStrategyCode(strategy);
                    if (cancelled) return;
                    setCurrentStrategyCode(data.code || `# ${strategy}`);
                    const extracted = parseParamsFromCode(data.code || '');
                    const finalParams = Object.keys(extracted).length ? extracted : (data.inferred_params || {});
                    setOptimizableParams(finalParams);
                    const newParams: any = {};
                    const newOptParams: any = {};
                    Object.entries(finalParams).forEach(([key, config]: [string, any]) => {
                        const defVal = config?.default;
                        newParams[key] = defVal;
                        const optRange = buildSmartOptRange(defVal, config?.min, config?.max, config?.step);
                        if (optRange) newOptParams[key] = optRange;
                    });
                    setParams(newParams);
                    setOptimizationParams(newOptParams);
                } catch (e: any) {
                    if (cancelled) return;
                    console.error(e);
                    setOptimizableParams({});
                    setParams({});
                    setOptimizationParams({});
                    setCurrentStrategyCode(`# Unable to load source for ${strategy}`);
                    showToast(e?.response?.data?.detail || `Failed to load parameters for ${strategy}`, 'error');
                }
            } else {
                setCurrentStrategyCode(`# Standard Source: ${strategy}`);
                const config = standardParamsConfig[strategy] || MOCK_STRATEGY_PARAMS[strategy] || {};
                setOptimizableParams(config);
                const newParams: any = {};
                const newOptParams: any = {};
                Object.keys(config).forEach((key) => {
                    const conf = config[key];
                    const def = conf.default ?? conf.defaultValue;
                    newParams[key] = def;
                    const optRange = buildSmartOptRange(def, conf.min, conf.max, conf.step);
                    if (optRange) newOptParams[key] = optRange;
                });
                setParams(newParams);
                setOptimizationParams(newOptParams);
            }
        };
        updateParams();
        return () => {
            cancelled = true;
        };
    }, [strategy, customStrategies, standardParamsConfig, savedIndicators, selectedIndicatorId, showToast]);

    useEffect(() => { setContextParams(params); }, [params, setContextParams]);

    const handleTabChange = (tab: 'single' | 'batch' | 'optimization' | 'walk_forward' | 'editor') => {
        setActiveTabState(tab);
        if (tab === 'walk_forward') setMode('walk_forward');
        else if (tab === 'optimization') setMode('optimization');
        else if (tab === 'single' || tab === 'batch') setMode('backtest');
    };

    const handleDataFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setIsUploadingData(true);
        try {
            const response = await uploadBacktestDataFile(file);
            if (response && response.filename) {
                setCsvFileName(response.filename);
                showToast('CSV Uploaded Successfully!', 'success');
            } else {
                showToast('Upload failed: No filename returned', 'error');
            }
        } catch (error) {
            console.error('Upload failed', error);
            showToast('Failed to upload CSV file', 'error');
        } finally {
            setIsUploadingData(false);
            if (dataFileInputRef.current) dataFileInputRef.current.value = '';
        }
    };

    const handleStrategyUpload = async () => {
        const file = fileInputRef.current?.files?.[0];
        if (!file) {
            showToast('Please select a .py strategy file first.', 'error');
            return;
        }
        try {
            const res = await uploadStrategyFile(file);
            showToast(res?.message || 'Strategy uploaded successfully!', 'success');
            setFileName('');
            if (fileInputRef.current) fileInputRef.current.value = '';
            const preferred = res?.name || res?.strategy_key || res?.filename?.replace(/\.py$/i, '');
            const list = await loadStrategies(preferred);
            if (preferred && !list.includes(preferred) && res?.strategy_key && list.includes(res.strategy_key)) {
                setStrategy(res.strategy_key);
            }
        } catch (err: any) {
            const detail = err?.response?.data?.detail || 'Strategy upload failed.';
            showToast(String(detail), 'error');
            if (err?.response?.status === 403) {
                openUpgradeModal(String(detail));
            }
        }
    };

    const handleSaveCustomStrategy = async () => {
        const targetName = (customStrategyName || strategy || '').trim();
        if (!targetName) {
            showToast('Please enter a strategy name before saving.', 'error');
            return;
        }
        if (!currentStrategyCode || !currentStrategyCode.trim()) {
            showToast('Strategy Python code cannot be empty.', 'error');
            return;
        }
        setIsSavingStrategy(true);
        try {
            const res = await saveCustomStrategy(targetName, currentStrategyCode);
            const savedName = res?.name || targetName;
            setCustomStrategyName(savedName);
            const list = await loadStrategies(savedName);
            if (list.includes(savedName)) {
                setStrategy(savedName);
            } else if (res?.strategy_key && list.includes(res.strategy_key)) {
                setStrategy(res.strategy_key);
            }
            showToast(res?.message || `Saved "${savedName}" to your strategy library!`, 'success');
        } catch (err: any) {
            const detail = err?.response?.data?.detail || 'Failed to save custom strategy.';
            showToast(String(detail), 'error');
            if (err?.response?.status === 403) {
                openUpgradeModal(String(detail));
            }
        } finally {
            setIsSavingStrategy(false);
        }
    };

    const handleAiGenerate = async () => {
        if (!aiPrompt.trim()) {
            showToast('Enter a strategy description first.', 'error');
            return;
        }
        setIsGenerating(true);
        try {
            const cfg = await generateStrategy(aiPrompt);
            if (cfg?.code) {
                setCurrentStrategyCode(cfg.code);
                if (cfg.strategy_name) {
                    setCustomStrategyName(cfg.strategy_name.replace(/[^a-zA-Z0-9_]/g, '') || 'AIStrategy');
                }
            } else if (cfg?.strategy_name) {
                const className = cfg.strategy_name.replace(/[^a-zA-Z0-9]/g, '') || 'AIStrategy';
                setCustomStrategyName(className);
                const generatedCode = `import backtrader as bt\nfrom app.strategies.base_strategy import BaseStrategy\n\nclass ${className}(BaseStrategy):\n    \"\"\"${cfg.description || ''}\"\"\"\n    params = (\n        ('fast_period', 14),\n        ('slow_period', 50),\n        ('stop_loss', ${cfg.stop_loss ?? 2.0}),\n        ('take_profit', ${cfg.take_profit ?? 6.0}),\n    )\n\n    def __init__(self):\n        super().__init__()\n        self.fast = bt.indicators.EMA(self.data.close, period=self.params.fast_period)\n        self.slow = bt.indicators.EMA(self.data.close, period=self.params.slow_period)\n        self.crossover = bt.indicators.CrossOver(self.fast, self.slow)\n\n    def next(self):\n        if not self.position:\n            if self.crossover > 0:\n                self.buy()\n        elif self.crossover < 0:\n            self.close()\n`;
                setCurrentStrategyCode(generatedCode);
                if (cfg.leverage) setLeverage(Number(cfg.leverage));
                if (cfg.stop_loss) setStopLoss(Number(cfg.stop_loss));
                if (cfg.take_profit) setTakeProfit(Number(cfg.take_profit));
                if (cfg.timeframe) setTimeframe(cfg.timeframe);
            }
            showToast('AI Strategy & risk config generated!', 'success');
        } catch (err: any) {
            const detail = err?.response?.data?.detail || 'Failed to generate AI strategy.';
            showToast(String(detail), 'error');
        } finally {
            setIsGenerating(false);
        }
    };

    const handleStop = async () => {
        if (!taskId) return;
        try {
            await revokeBacktestTask(taskId);
            markStopped();
            showToast('Backtest task stopped.', 'info');
        } catch (e) {
            console.error(e);
            showToast('Failed to stop task.', 'error');
        }
    };

    const onRun = useCallback(() => {
        if ((!strategy || strategy === 'Unknown') && !selectedIndicatorId && activeTab !== 'batch') {
            showToast('Please select a valid strategy or indicator.', 'error');
            return;
        }
        if (dataSource === 'csv' && !csvFileName) {
            showToast('Please upload a CSV data file first.', 'error');
            return;
        }
        if (!Number.isFinite(initialCash) || initialCash <= 0) {
            showToast('Initial Capital must be greater than $0.', 'error');
            return;
        }
        if (startDate && endDate && startDate >= endDate) {
            showToast('Start Date must be strictly earlier than End Date.', 'error');
            return;
        }
        if (!Number.isFinite(commission) || commission < 0 || !Number.isFinite(slippage) || slippage < 0) {
            showToast('Commission and Slippage must be >= 0.', 'error');
            return;
        }
        if (!Number.isFinite(positionSizeValue) || positionSizeValue <= 0) {
            showToast('Position size must be greater than 0.', 'error');
            return;
        }

        // Validate optimization / WFA parameter ranges
        if (activeTab === 'optimization' || activeTab === 'walk_forward') {
            const optEntries = Object.entries(optimizationParams || {});
            if (optEntries.length === 0) {
                showToast('This strategy has no numeric parameters to optimize.', 'error');
                return;
            }
            for (const [k, v] of optEntries as [string, any][]) {
                const s = Number(v?.start);
                const e = Number(v?.end);
                const st = Number(v?.step);
                if (!Number.isFinite(s) || !Number.isFinite(e) || !Number.isFinite(st) || st <= 0 || e < s) {
                    showToast(`Invalid optimization range for "${k}" (ensure Min <= Max and Step > 0).`, 'error');
                    return;
                }
            }
            const isGridMode =
                (activeTab === 'optimization' && optimizationMethod === 'gridSearch') ||
                (activeTab === 'walk_forward' && wfaMethod === 'grid');
            if (isGridMode) {
                const combos = estimateGridCombinations(optimizationParams);
                if (combos > MAX_GRID_COMBINATIONS) {
                    showToast(
                        `Grid search has ${combos.toLocaleString()} combinations (max ${MAX_GRID_COMBINATIONS}). Narrow parameter ranges or increase Step.`,
                        'error'
                    );
                    return;
                }
            }
        }

        if (activeTab === 'walk_forward') {
            if (wfaTrainWindow < 1 || wfaTestWindow < 1) {
                showToast('Walk-Forward Train and Test windows must be at least 1 day.', 'error');
                return;
            }
            if (startDate && endDate) {
                const rangeDays = Math.floor(
                    (new Date(`${endDate}T00:00:00`).getTime() - new Date(`${startDate}T00:00:00`).getTime()) / 86400000
                );
                if (wfaTrainWindow + wfaTestWindow > rangeDays) {
                    showToast(
                        `Train (${wfaTrainWindow}d) + Test (${wfaTestWindow}d) exceeds the ${rangeDays}-day date range.`,
                        'error'
                    );
                    return;
                }
            }
        }

        let indicatorId: number | undefined = undefined;
        let selectedStrategy = strategy;
        if (activeTab === 'single' && selectedIndicatorId) {
            const ind = savedIndicators.find((i: any) => i.id === selectedIndicatorId);
            if (ind) {
                indicatorId = ind.id;
                selectedStrategy = (ind as any).base_type || ind.baseType || 'GenericStrategy';
            }
        }

        const commonParams = {
            symbol: dataSource === 'csv' ? (csvFileName || symbol) : symbol,
            custom_data_file: dataSource === 'csv' ? csvFileName : undefined,
            timeframe,
            secondary_timeframe: secondaryTimeframe || undefined,
            strategy: selectedStrategy,
            indicator_id: indicatorId,
            initial_cash: initialCash,
            params,
            start_date: startDate,
            end_date: endDate,
            commission,
            slippage,
            leverage,
            stop_loss: enableRiskManagement ? (stopLoss || 0) : 0,
            take_profit: enableRiskManagement ? (takeProfit || 0) : 0,
            trailing_stop: enableRiskManagement ? (trailingStop || 0) : 0,
            position_sizing: positionSizing,
            position_size_value: positionSizeValue,
            direction,
        };

        setLoadedSnapshotResult(null);
        setLoadedSnapshotTaskId(null);

        if (activeTab === 'walk_forward') {
            execute(
                {
                    ...commonParams,
                    indicator_id: undefined,
                    params: optimizationParams,
                    train_window_days: wfaTrainWindow,
                    test_window_days: wfaTestWindow,
                    method: wfaMethod,
                    population_size: wfaPopSize,
                    generations: wfaGenerations,
                    opt_target: wfaOptTarget,
                    min_trades: wfaMinTrades,
                },
                'walk_forward'
            );
        } else if (activeTab === 'optimization') {
            execute(
                {
                    ...commonParams,
                    indicator_id: undefined,
                    params: optimizationParams,
                    method: optimizationMethod === 'gridSearch' ? 'grid' : 'genetic',
                    population_size: gaParams.populationSize,
                    generations: gaParams.generations,
                    opt_target: wfaOptTarget,
                    min_trades: wfaMinTrades,
                },
                'optimization'
            );
        } else if (activeTab === 'batch') {
            if (batchStrategies.length === 0) {
                showToast('Select at least one strategy.', 'error');
                return;
            }
            execute({ ...commonParams, strategies: batchStrategies }, 'batch');
        } else {
            execute(commonParams, 'backtest');
        }
    }, [
        strategy, selectedIndicatorId, activeTab, dataSource, csvFileName, symbol,
        savedIndicators, timeframe, secondaryTimeframe, initialCash, params,
        startDate, endDate, commission, slippage, leverage, enableRiskManagement,
        stopLoss, takeProfit, trailingStop, positionSizing, positionSizeValue, direction,
        optimizationParams, wfaTrainWindow, wfaTestWindow, wfaMethod, wfaPopSize,
        wfaGenerations, wfaOptTarget, wfaMinTrades, optimizationMethod, gaParams,
        batchStrategies, execute, showToast,
    ]);

    // Ctrl+Enter / Cmd+Enter to run backtest (disabled while any modal/drawer is open)
    const isAnyOverlayOpen =
        isDownloadModalOpen ||
        isHistoryOpen ||
        isCompareOpen ||
        isMyStrategiesOpen ||
        upgradeModalState.open ||
        Boolean(selectedBatchResult);
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && activeTab !== 'editor' && !isLoading && !isAnyOverlayOpen) {
                e.preventDefault();
                onRun();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [onRun, activeTab, isLoading, isAnyOverlayOpen]);

    const handleDeployToBotLab = useCallback(
        (deployMode: 'paper' | 'live' = 'paper') => {
            const activeSymbol = activeResults?.symbol || activeResults?.market || symbol;
            const activeStrat = activeResults?.strategy || strategy;
            const activeTf = activeResults?.timeframe || timeframe;
            const draft = {
                symbol: activeSymbol,
                exchange: selectedExchange || 'binance',
                strategy: activeStrat,
                timeframe: activeTf,
                params,
                leverage: activeResults?.leverage ?? leverage,
                stop_loss: enableRiskManagement ? (stopLoss || 0) : 0,
                take_profit: enableRiskManagement ? (takeProfit || 0) : 0,
                trailing_stop: enableRiskManagement ? (trailingStop || 0) : 0,
                direction,
                initial_cash: activeResults?.initial_cash ?? initialCash,
                is_paper_trading: deployMode === 'paper',
            };
            try {
                sessionStorage.setItem('cosmo_botlab_deploy_draft', JSON.stringify(draft));
                showToast(`Preparing ${deployMode === 'paper' ? 'Paper' : 'Live'} BotLab deployment for ${activeStrat}...`, 'info');
                navigate('/bot-lab');
            } catch {
                showToast('Could not save deployment draft.', 'error');
            }
        },
        [
            activeResults, symbol, strategy, timeframe, selectedExchange, params, leverage,
            enableRiskManagement, stopLoss, takeProfit, trailingStop, direction, initialCash,
            navigate, showToast,
        ]
    );

    const handleRunDemoBacktest = useCallback(() => {
        const demoStrategy = strategies.includes('EMA Crossover') ? 'EMA Crossover' : strategies[0] || strategy || 'EMA Crossover';
        const demoSymbol = markets.includes('BTC/USDT') ? 'BTC/USDT' : symbol || 'BTC/USDT';
        const demoStart = getDefaultStartDate(90);
        const demoEnd = formatLocalDateISO(new Date());

        setDataSource('database');
        setSymbol(demoSymbol);
        setStrategy(demoStrategy);
        setTimeframe('1h');
        setStartDate(demoStart);
        setEndDate(demoEnd);
        setLeverage(1);
        setStopLoss(2.0);
        setTakeProfit(6.0);
        setEnableRiskManagement(true);
        setActiveTabState('single');
        setMode('backtest');
        setLoadedSnapshotResult(null);
        setLoadedSnapshotTaskId(null);

        execute(
            {
                symbol: demoSymbol,
                timeframe: '1h',
                strategy: demoStrategy,
                initial_cash: initialCash || 10000,
                params: {},
                start_date: demoStart,
                end_date: demoEnd,
                commission,
                slippage,
                leverage: 1,
                stop_loss: 2.0,
                take_profit: 6.0,
                trailing_stop: 0,
                position_sizing: positionSizing,
                position_size_value: positionSizeValue,
                direction: 'both',
            },
            'backtest'
        );
    }, [
        strategies, strategy, markets, symbol, initialCash, commission, slippage,
        positionSizing, positionSizeValue, setSymbol, setLeverage, setStopLoss,
        setTakeProfit, execute,
    ]);

    const handleApplyParamsAndRun = (nextParams: Record<string, any>) => {
        setParams((prev) => ({ ...prev, ...nextParams }));
        setActiveTabState('single');
        setMode('backtest');
        showToast('Applied parameters to Single Backtest mode. Click Run to inspect full charts!', 'success');
    };

    const toggleCompareId = (runId: string) => {
        setCompareIds((prev) => {
            if (prev.includes(runId)) return prev.filter((id) => id !== runId);
            if (prev.length >= 4) {
                showToast('Compare up to 4 runs at a time.', 'info');
                return prev;
            }
            return [...prev, runId];
        });
    };

    const handleCopyConfig = () => {
        const payload = {
            exchange: selectedExchange,
            symbol,
            timeframe,
            secondary_timeframe: secondaryTimeframe || null,
            strategy,
            params,
            leverage,
            position_sizing: positionSizing,
            position_size_value: positionSizeValue,
            direction,
            stop_loss: stopLoss,
            take_profit: takeProfit,
            trailing_stop: trailingStop,
        };
        navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
        showToast('Strategy & Risk config copied to clipboard!', 'success');
    };

    const compareRuns = useMemo(
        () => savedRuns.filter((r) => compareIds.includes(r.runId)),
        [savedRuns, compareIds]
    );

    const comparePrimaryData = useMemo(() => {
        const first = compareRuns[0];
        if (!first) return [];
        return (first.result.equity_curve || []).map((d: any) => ({
            time: d.time !== undefined ? Number(d.time) : Math.floor(new Date(d.name).getTime() / 1000),
            value: Number(d.value),
        }));
    }, [compareRuns]);

    const compareOverlaySeries = useMemo(() => {
        return compareRuns.slice(1).map((r, idx) => ({
            label: r.label,
            color: COMPARE_COLORS[(idx + 1) % COMPARE_COLORS.length],
            data: (r.result.equity_curve || []).map((d: any) => ({
                time: d.time !== undefined ? Number(d.time) : Math.floor(new Date(d.name).getTime() / 1000),
                value: Number(d.value),
            })),
        }));
    }, [compareRuns]);

    const handleLoadLocalRun = (run: SavedRunSnapshot) => {
        setLoadedSnapshotResult(run.result);
        setLoadedSnapshotTaskId(run.runId);
        setActiveTabState('single');
        setMode('backtest');
        setIsHistoryOpen(false);
    };

    const handleLoadDbHistoryRun = async (h: BacktestHistoryItem): Promise<boolean> => {
        const localHit = savedRuns.find((r) => r.runId === h.task_id);
        if (localHit) {
            handleLoadLocalRun(localHit);
            return true;
        }
        if (!h.task_id) return false;
        try {
            // Try persistent DB snapshot endpoint first (works even after 1h Redis expiry)
            const snap = await fetchHistorySnapshot(h.task_id);
            const resolved = snap?.result ?? snap;
            if (resolved && resolved.status !== 'error' && !resolved.error) {
                setLoadedSnapshotResult(resolved);
                setLoadedSnapshotTaskId(h.task_id);
                setActiveTabState('single');
                setMode('backtest');
                setIsHistoryOpen(false);
                return true;
            }
        } catch {
            // Fall back to Celery task status cache
        }
        try {
            const st = await getBacktestStatus(h.task_id);
            if (st?.status === 'Completed' && st?.result && st.result.status !== 'error' && !st.result.error) {
                setLoadedSnapshotResult(st.result);
                setLoadedSnapshotTaskId(h.task_id);
                setActiveTabState('single');
                setMode('backtest');
                setIsHistoryOpen(false);
                return true;
            }
            showToast('Full chart payload expired from worker cache; summary only.', 'info');
            return false;
        } catch {
            showToast('Could not fetch cached run payload.', 'error');
            return false;
        }
    };

    const formElement = (
        <BacktestForm
            strategies={strategies}
            customStrategies={customStrategies}
            strategy={strategy}
            setStrategy={setStrategy}
            batchStrategies={batchStrategies}
            setBatchStrategies={setBatchStrategies}
            exchanges={exchanges}
            selectedExchange={selectedExchange}
            setSelectedExchange={setSelectedExchange}
            markets={markets}
            symbol={symbol}
            setSymbol={setSymbol}
            timeframe={timeframe}
            setTimeframe={setTimeframe}
            startDate={startDate}
            setStartDate={setStartDate}
            endDate={endDate}
            setEndDate={setEndDate}
            dataSource={dataSource}
            setDataSource={setDataSource}
            handleDataFileUpload={handleDataFileUpload}
            isUploadingData={isUploadingData}
            dataFileInputRef={dataFileInputRef}
            csvFileName={csvFileName}
            handleSyncData={() => handleSyncData(timeframe, startDate, endDate)}
            isSyncing={isSyncing}
            syncProgress={syncProgress}
            syncStatusText={syncStatusText}
            enableRiskManagement={enableRiskManagement}
            setEnableRiskManagement={setEnableRiskManagement}
            initialCash={initialCash}
            setInitialCash={setInitialCash}
            mode={activeTab === 'batch' ? 'batch' : mode}
            setMode={setMode}
            wfaTrainWindow={wfaTrainWindow}
            setWfaTrainWindow={setWfaTrainWindow}
            wfaTestWindow={wfaTestWindow}
            setWfaTestWindow={setWfaTestWindow}
            wfaMethod={wfaMethod}
            setWfaMethod={setWfaMethod}
            wfaPopSize={wfaPopSize}
            setWfaPopSize={setWfaPopSize}
            wfaGenerations={wfaGenerations}
            setWfaGenerations={setWfaGenerations}
            wfaOptTarget={wfaOptTarget}
            setWfaOptTarget={setWfaOptTarget}
            wfaMinTrades={wfaMinTrades}
            setWfaMinTrades={setWfaMinTrades}
            activeTab={activeTab}
            params={params}
            setParams={setParams}
            optimizationParams={optimizationParams}
            setOptimizationParams={setOptimizationParams}
            optimizableParams={optimizableParams}
            optimizationMethod={optimizationMethod}
            setOptimizationMethod={setOptimizationMethod}
            gaParams={gaParams}
            setGaParams={setGaParams}
            savedIndicators={savedIndicators}
            selectedIndicatorId={selectedIndicatorId}
            setSelectedIndicatorId={setSelectedIndicatorId}
            onStrategyCreated={loadStrategies}
            onOpenMyStrategies={() => setIsMyStrategiesOpen(true)}
            onApplyQuickPreset={(preset) => {
                setSymbol(preset.sym);
                setTimeframe(preset.tf);
                if (preset.strategy && strategies.includes(preset.strategy)) {
                    setStrategy(preset.strategy);
                }
                setStopLoss(preset.sl);
                setTakeProfit(preset.tp);
                setLeverage(preset.lev);
                showToast(`Loaded preset: ${preset.title}`, 'info');
            }}
        />
    );

    const handlePinCurrentResult = () => {
        if (!activeResults) return;
        const existing = savedRuns.find(
            (r) => (activeTaskId && r.runId === activeTaskId) || (r.result.final_value === activeResults.final_value && r.result.strategy === activeResults.strategy)
        );
        if (existing) {
            toggleCompareId(existing.runId);
            showToast(compareIds.includes(existing.runId) ? 'Removed from Compare' : 'Pinned to Compare', 'info');
        } else {
            showToast('Run saved in History — open Runs drawer to compare.', 'info');
        }
    };

    const isCurrentPinned = Boolean(
        activeResults &&
            savedRuns.some(
                (r) =>
                    compareIds.includes(r.runId) &&
                    ((activeTaskId && r.runId === activeTaskId) || (r.result.final_value === activeResults.final_value && r.result.strategy === activeResults.strategy))
            )
    );

    return (
        <div data-viewport-lock={!isPhoneMobileUI ? 'true' : undefined} className={`flex flex-col ${isPhoneMobileUI ? 'h-full overflow-hidden rounded-none border-0' : 'h-full overflow-hidden rounded-xl border border-slate-200 dark:border-[#1F1F1F]'} bg-white dark:bg-[#050505]`}>
            {isPhoneMobileUI ? (
                <MobileBacktesterShell
                    activeTab={activeTab}
                    onModeChange={handleTabChange}
                    symbol={symbol}
                    csvFileName={csvFileName}
                    dataSource={dataSource}
                    timeframe={timeframe}
                    leverage={leverage}
                    initialCash={initialCash}
                    positionSizing={positionSizing}
                    positionSizeValue={positionSizeValue}
                    direction={direction}
                    strategy={strategy}
                    isLoading={isLoading}
                    progress={progress}
                    stage={stage}
                    elapsedSeconds={elapsedSeconds}
                    statusMessage={statusMessage}
                    errorMessage={errorMessage}
                    quota={quota}
                    onOpenUpgrade={openUpgradeModal}
                    onOpenMyStrategies={() => setIsMyStrategiesOpen(true)}
                    onDeployToBotLab={handleDeployToBotLab}
                    onRunDemoBacktest={handleRunDemoBacktest}
                    activeResults={activeResults}
                    liveResultsVersion={liveResultsVersion}
                    resultsTab={resultsTab}
                    setResultsTab={setResultsTab}
                    taskId={activeTaskId}
                    batchViewMode={batchViewMode}
                    setBatchViewMode={setBatchViewMode}
                    setSelectedBatchResult={setSelectedBatchResult}
                    savedRuns={savedRuns}
                    dbHistory={dbHistory}
                    compareIds={compareIds}
                    onToggleCompareId={toggleCompareId}
                    onOpenCompare={() => setIsCompareOpen(true)}
                    onOpenDownloadData={() => setIsDownloadModalOpen(true)}
                    onRun={onRun}
                    onStop={handleStop}
                    onApplyParamsAndRun={handleApplyParamsAndRun}
                    onPinToCompare={handlePinCurrentResult}
                    isPinnedForCompare={isCurrentPinned}
                    onCopyConfig={handleCopyConfig}
                    onLoadLocalRun={handleLoadLocalRun}
                    onLoadDbRun={handleLoadDbHistoryRun}
                    onClearLocalRuns={() => {
                        setSavedRuns([]);
                        setCompareIds([]);
                        localStorage.removeItem(LOCAL_HISTORY_KEY);
                    }}
                    onApplyQuickPreset={(preset) => {
                        setSymbol(preset.sym);
                        setTimeframe(preset.tf);
                        if (preset.strategy && strategies.includes(preset.strategy)) {
                            setStrategy(preset.strategy);
                        }
                        setStopLoss(preset.sl);
                        setTakeProfit(preset.tp);
                        setLeverage(preset.lev);
                        showToast(`Loaded preset: ${preset.title}`, 'info');
                    }}
                    formElement={formElement}
                    aiLabProps={{
                        aiPrompt,
                        setAiPrompt,
                        handleAiGenerate,
                        isGenerating,
                        fileInputRef,
                        handleFileChange: (e) => {
                            if (e.target.files?.[0]) setFileName(e.target.files[0].name);
                        },
                        handleUpload: handleStrategyUpload,
                        fileName,
                        strategy,
                        currentStrategyCode,
                        setCurrentStrategyCode,
                        customStrategyName,
                        setCustomStrategyName,
                        handleSaveCustomStrategy,
                        isSavingStrategy,
                        onRequirePro: openUpgradeModal,
                    }}
                />
            ) : (
            <>
            {/* Top Command Bar */}
            <div className="flex flex-wrap items-center justify-between px-3 py-2.5 border-b border-slate-200 dark:border-[#1F1F1F] bg-white dark:bg-[#0A0A0A] shrink-0 gap-2">
                <div className="flex items-center gap-2.5">
                    {activeTab !== 'editor' && !isPhoneMobileUI && (
                        <button
                            onClick={() => setIsSidebarCollapsed((v) => !v)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1F1F1F] text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
                            title={isSidebarCollapsed ? 'Show Inspector' : 'Hide Inspector'}
                        >
                            {isSidebarCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
                        </button>
                    )}
                    <h1 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <span className="text-brand-primary">⚡</span> Quant Backtester
                    </h1>
                    <span className="hidden xl:inline-flex items-center px-2 py-0.5 rounded bg-slate-100 dark:bg-[#141414] border border-slate-200 dark:border-[#1F1F1F] text-[11px] font-mono text-slate-500 dark:text-slate-300">
                        {dataSource === 'csv' ? (csvFileName || 'CSV') : symbol} • {timeframe} • {leverage}x
                    </span>
                </div>

                {/* Mode Switcher */}
                <div className="flex bg-slate-100 dark:bg-[#111] p-1 rounded-lg overflow-x-auto border border-slate-200 dark:border-[#1F1F1F]">
                    {[
                        { id: 'single', icon: PlayIcon, label: 'Single' },
                        { id: 'batch', icon: LayoutGrid, label: 'Batch' },
                        { id: 'optimization', icon: Layers, label: 'Optimize' },
                        { id: 'walk_forward', icon: GitMerge, label: 'WFA' },
                        { id: 'editor', icon: CodeIcon, label: 'AI Lab' },
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => handleTabChange(tab.id as any)}
                            className={`flex items-center justify-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-all whitespace-nowrap ${
                                activeTab === tab.id
                                    ? 'bg-white dark:bg-[#222] text-slate-900 dark:text-white shadow-sm'
                                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                            }`}
                        >
                            <tab.icon size={13} /> {tab.label}
                        </button>
                    ))}
                </div>

                {/* Right Utility Buttons */}
                <div className="flex items-center gap-2">
                    {quota && (
                        <button
                            type="button"
                            onClick={() => !quota.unlimited && openUpgradeModal()}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono font-bold transition-colors ${
                                quota.unlimited
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500 cursor-default'
                                    : (quota.remaining_today ?? 0) <= 1
                                        ? 'bg-rose-500/10 border-rose-500/40 text-rose-400 hover:bg-rose-500/20'
                                        : 'bg-amber-500/10 border-amber-500/30 text-amber-500 hover:bg-amber-500/20'
                            }`}
                            title={
                                quota.unlimited
                                    ? `Plan: ${quota.plan_tier}`
                                    : `Resets at ${quota.reset_at_utc ? new Date(quota.reset_at_utc).toLocaleTimeString() : 'UTC midnight'} — click to upgrade`
                            }
                        >
                            <Crown size={12} />
                            {quota.unlimited
                                ? `Unlimited • ${quota.is_superuser ? 'Admin' : String(quota.plan_tier || 'Pro').replace(/^./, (c) => c.toUpperCase())}`
                                : `${quota.remaining_today ?? 0} / ${quota.daily_limit ?? 0} ${String(quota.plan_tier || 'Free').replace(/^./, (c) => c.toUpperCase())} left`}
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => setIsMyStrategiesOpen(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1F1F1F] hover:border-cyan-500/60 text-slate-700 dark:text-slate-300 hover:text-cyan-400 text-xs font-semibold transition-colors"
                    >
                        <FolderCode size={13} /> My Strategies
                    </button>

                    {compareIds.length >= 2 && (
                        <button
                            onClick={() => setIsCompareOpen(true)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition-colors"
                        >
                            <GitCompare size={13} /> Compare ({compareIds.length})
                        </button>
                    )}

                    <button
                        onClick={() => setIsHistoryOpen(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#1F1F1F] hover:border-brand-primary text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors"
                    >
                        <History size={13} /> Runs ({savedRuns.length})
                    </button>

                    <button
                        onClick={() => setIsDownloadModalOpen(true)}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600/10 hover:bg-blue-600/20 text-blue-500 rounded-lg transition-colors text-xs font-bold"
                    >
                        <Download size={13} /> Data
                    </button>
                </div>
            </div>

            {/* Main Split Workspace */}
            <div className={`flex-1 flex flex-col md:flex-row ${isPhoneMobileUI ? 'overflow-visible' : 'min-h-0 overflow-hidden'}`}>
                {activeTab === 'editor' ? (
                    <div className="flex-1 overflow-auto p-4 custom-scrollbar">
                        <AIStrategyLab
                            aiPrompt={aiPrompt}
                            setAiPrompt={setAiPrompt}
                            handleAiGenerate={handleAiGenerate}
                            isGenerating={isGenerating}
                            fileInputRef={fileInputRef}
                            handleFileChange={(e) => { if (e.target.files?.[0]) setFileName(e.target.files[0].name); }}
                            handleUpload={handleStrategyUpload}
                            fileName={fileName}
                            strategy={strategy}
                            currentStrategyCode={currentStrategyCode}
                            setCurrentStrategyCode={setCurrentStrategyCode}
                            customStrategyName={customStrategyName}
                            setCustomStrategyName={setCustomStrategyName}
                            handleSaveCustomStrategy={handleSaveCustomStrategy}
                            isSavingStrategy={isSavingStrategy}
                            onRequirePro={openUpgradeModal}
                        />
                    </div>
                ) : (
                    <>
                        {/* Left Inspector Sidebar */}
                        {!isSidebarCollapsed && (
                            <div className={`w-full md:w-[340px] border-r-0 md:border-r border-b md:border-b-0 border-slate-200 dark:border-[#1F1F1F] bg-slate-50/50 dark:bg-[#080808] flex flex-col ${isPhoneMobileUI ? '' : 'min-h-0'} shrink-0`}>
                                <div className="flex-1 overflow-y-auto p-3 custom-scrollbar">
                                    {formElement}
                                </div>

                                {/* Pre-flight Summary & Pinned Run CTA */}
                                <div className="p-3 border-t border-slate-200 dark:border-[#1F1F1F] bg-white dark:bg-[#0A0A0A] shrink-0 space-y-2.5">
                                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 px-1">
                                        <span className="truncate">
                                            ${initialCash.toLocaleString()} • {positionSizing === 'risk_percent' ? `${positionSizeValue}% Risk` : positionSizing === 'fixed_usd' ? `$${positionSizeValue}` : `${positionSizeValue}% Eq`} • {direction.toUpperCase()}
                                        </span>
                                        <span className="text-slate-400 shrink-0">Ctrl+Enter</span>
                                    </div>

                                    {isLoading && (
                                        <div className="w-full animate-fade-in space-y-2">
                                            <div className="flex justify-between text-[10px] text-blue-400 font-mono uppercase font-bold">
                                                <span className="truncate pr-2">{statusMessage || 'Processing...'}</span>
                                                <span className="shrink-0">{progress}% • {elapsedSeconds}s</span>
                                            </div>
                                            <div className="h-1.5 w-full bg-slate-100 dark:bg-[#111] rounded-full overflow-hidden">
                                                <div className="h-full bg-brand-primary transition-all duration-300 ease-out" style={{ width: `${progress}%` }} />
                                            </div>
                                            <div className="grid grid-cols-4 gap-1">
                                                {STAGE_STEPS.map((st, idx) => {
                                                    const activeIdx = getActiveStageIndex(stage);
                                                    const done = idx < activeIdx;
                                                    const current = idx === activeIdx;
                                                    const label =
                                                        st.id === 'executing' && stage === 'sandbox_executing'
                                                            ? 'Sandbox'
                                                            : st.label;
                                                    return (
                                                        <div
                                                            key={st.id}
                                                            className={`px-1.5 py-1 rounded text-[9px] font-mono font-bold text-center truncate border ${
                                                                done
                                                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
                                                                    : current
                                                                        ? 'bg-brand-primary/15 border-brand-primary/50 text-brand-primary animate-pulse'
                                                                        : 'bg-slate-50 dark:bg-[#111] border-slate-200 dark:border-[#1F1F1F] text-slate-400'
                                                            }`}
                                                        >
                                                            {label}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    <div className="flex items-center gap-2">
                                        <button
                                            onClick={onRun}
                                            disabled={isLoading}
                                            className="flex-1 py-2.5 text-xs shadow-lg shadow-brand-primary/20 bg-brand-primary text-white rounded-lg font-bold hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2 transition-all"
                                        >
                                            {isLoading ? (
                                                <span>Running Engine...</span>
                                            ) : (
                                                <>
                                                    {activeTab === 'walk_forward' ? <GitMerge size={15} /> : activeTab === 'batch' ? <LayoutGrid size={15} /> : <PlayIcon size={15} />}
                                                    Run {activeTab === 'walk_forward' ? 'Walk-Forward' : activeTab === 'optimization' ? 'Optimization' : activeTab === 'batch' ? 'Batch Test' : 'Backtest'}
                                                </>
                                            )}
                                        </button>
                                        {isLoading && (
                                            <button
                                                onClick={handleStop}
                                                className="px-3 py-2.5 bg-rose-500 hover:bg-rose-600 text-white rounded-lg transition-colors"
                                                title="Stop Task"
                                            >
                                                <Square size={15} fill="currentColor" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Right Workspace */}
                        <div className="flex-1 overflow-y-auto p-4 custom-scrollbar bg-slate-50 dark:bg-[#050505]">
                            {errorMessage && !activeResults && (
                                <div className="mb-4 p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 flex items-start gap-3 text-rose-400 text-xs">
                                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-bold text-rose-300">Backtest Execution Error</p>
                                        <p className="mt-0.5 font-mono">{errorMessage}</p>
                                    </div>
                                </div>
                            )}
                            {activeResults ? (
                                !Array.isArray(activeResults) && Array.isArray(activeResults.steps_detail) ? (
                                    <WalkForwardResults results={activeResults} onApplyParams={handleApplyParamsAndRun} />
                                ) : !Array.isArray(activeResults) && Array.isArray(activeResults.results) ? (
                                    <BatchResults
                                        batchResults={activeResults.results || []}
                                        batchErrors={activeResults.errors || []}
                                        viewMode={batchViewMode}
                                        setViewMode={setBatchViewMode}
                                        setSelectedBatchResult={setSelectedBatchResult}
                                    />
                                ) : (
                                    <ResultsPanel
                                        singleResult={activeResults}
                                        resultsTab={resultsTab}
                                        setResultsTab={setResultsTab}
                                        taskId={activeTaskId || undefined}
                                        onApplyOptimizationParams={handleApplyParamsAndRun}
                                        onPinToCompare={handlePinCurrentResult}
                                        isPinnedForCompare={isCurrentPinned}
                                        onCopyConfig={handleCopyConfig}
                                        onDeployToBotLab={handleDeployToBotLab}
                                    />
                                )
                            ) : (
                                /* Pro Onboarding Empty State: 3-Step Guide + Demo Backtest + Quick-Start Templates + Recent Runs */
                                <div className="max-w-4xl mx-auto py-8 space-y-6">
                                    <div className="text-center space-y-3">
                                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-primary/10 text-brand-primary text-xs font-bold">
                                            <Sparkles size={13} /> Quant Backtesting Terminal
                                        </div>
                                        <h2 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                                            Validate Your Trading Edge Before Risking Capital
                                        </h2>
                                        <p className="text-xs text-slate-500 max-w-xl mx-auto leading-relaxed">
                                            Benchmark against Buy &amp; Hold alpha, run 1,000-path Monte Carlo stress tests, inspect trade-level MAE/MFE, and deploy winning strategies to BotLab in 1 click.
                                        </p>
                                        <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5">
                                            <button
                                                type="button"
                                                onClick={handleRunDemoBacktest}
                                                disabled={isLoading}
                                                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-brand-primary via-indigo-600 to-cyan-600 hover:opacity-95 text-white text-xs font-bold shadow-lg shadow-brand-primary/25 inline-flex items-center gap-2 transition-all disabled:opacity-50"
                                            >
                                                <PlayIcon size={14} /> Run Demo Backtest (BTC/USDT 1h)
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => handleTabChange('editor')}
                                                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#1F1F1F] bg-white dark:bg-[#0A0A0A] hover:border-brand-primary text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                            >
                                                <CodeIcon size={14} className="text-purple-400" /> Open AI Strategy Lab
                                            </button>
                                        </div>
                                    </div>

                                    {/* 3-Step SaaS Onboarding Cards */}
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                        {[
                                            {
                                                step: '01',
                                                title: 'Choose Market & Strategy',
                                                desc: 'Pick any exchange pair or upload CSV OHLCV, then choose from 30+ built-in or sandboxed Python strategies.',
                                                icon: CheckCircle2,
                                            },
                                            {
                                                step: '02',
                                                title: 'Simulate & Stress-Test',
                                                desc: 'Analyze Equity vs Buy & Hold Alpha, Underwater Drawdown, Monthly Heatmap, and 1,000-run Monte Carlo risk.',
                                                icon: Sparkles,
                                            },
                                            {
                                                step: '03',
                                                title: 'Deploy to BotLab',
                                                desc: 'Click Deploy to BotLab to carry your exact parameters, SL/TP, and leverage straight into Paper or Live bots.',
                                                icon: Rocket,
                                            },
                                        ].map((card) => {
                                            const StepIcon = card.icon;
                                            return (
                                                <div
                                                    key={card.step}
                                                    className="p-4 rounded-xl bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] space-y-1.5"
                                                >
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-brand-primary/10 text-brand-primary">
                                                            STEP {card.step}
                                                        </span>
                                                        <StepIcon size={14} className="text-slate-400" />
                                                    </div>
                                                    <h3 className="text-xs font-bold text-slate-900 dark:text-white">{card.title}</h3>
                                                    <p className="text-[11px] text-slate-500 leading-relaxed">{card.desc}</p>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                        {[
                                            { title: 'BTC 1H Swing', sym: 'BTC/USDT', tf: '1h', sl: 2.0, tp: 6.0, lev: 3 },
                                            { title: 'ETH 15m Momentum', sym: 'ETH/USDT', tf: '15m', sl: 1.5, tp: 4.5, lev: 5 },
                                            { title: 'SOL 4H Trend', sym: 'SOL/USDT', tf: '4h', sl: 3.0, tp: 9.0, lev: 2 },
                                        ].map((preset) => (
                                            <button
                                                key={preset.title}
                                                onClick={() => {
                                                    setSymbol(preset.sym);
                                                    setTimeframe(preset.tf);
                                                    setStopLoss(preset.sl);
                                                    setTakeProfit(preset.tp);
                                                    setLeverage(preset.lev);
                                                    showToast(`Loaded preset: ${preset.title}`, 'info');
                                                }}
                                                className="text-left p-4 rounded-xl bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] hover:border-brand-primary transition-all group"
                                            >
                                                <div className="flex items-center justify-between mb-1">
                                                    <span className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-brand-primary">{preset.title}</span>
                                                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#161616] text-slate-400">{preset.lev}x</span>
                                                </div>
                                                <p className="text-xs font-mono text-slate-500">
                                                    {preset.sym} • {preset.tf} • SL {preset.sl}% / TP {preset.tp}%
                                                </p>
                                            </button>
                                        ))}
                                    </div>

                                    {savedRuns.length > 0 && (
                                        <div className="bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] rounded-xl overflow-hidden">
                                            <div className="px-4 py-3 border-b border-slate-200 dark:border-[#1F1F1F] flex items-center justify-between">
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                                    <History size={13} className="text-brand-primary" /> Recent Local Runs (Click to Inspect)
                                                </h3>
                                                {compareIds.length >= 2 && (
                                                    <button
                                                        onClick={() => setIsCompareOpen(true)}
                                                        className="text-xs font-bold text-purple-400 hover:underline"
                                                    >
                                                        Compare Selected ({compareIds.length})
                                                    </button>
                                                )}
                                            </div>
                                            <div className="divide-y divide-slate-200 dark:divide-[#1F1F1F]">
                                                {savedRuns.slice(0, 5).map((run) => (
                                                    <div key={run.runId} className="px-4 py-2.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-[#111]">
                                                        <div className="flex items-center gap-3 min-w-0">
                                                            <button
                                                                onClick={() => toggleCompareId(run.runId)}
                                                                className="text-slate-400 hover:text-purple-400"
                                                                title="Select for A/B Compare"
                                                            >
                                                                {compareIds.includes(run.runId) ? <CheckSquare size={14} className="text-purple-400" /> : <Square size={14} />}
                                                            </button>
                                                            <div
                                                                className="cursor-pointer min-w-0"
                                                                onClick={() => handleLoadLocalRun(run)}
                                                            >
                                                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{run.label}</p>
                                                                <p className="text-[10px] font-mono text-slate-500">
                                                                    {new Date(run.savedAt).toLocaleString()} • Trades: {run.result.total_trades ?? 0}
                                                                </p>
                                                            </div>
                                                        </div>
                                                        <div className="flex items-center gap-3 font-mono text-xs shrink-0">
                                                            <span className={(run.result.profit_percent ?? 0) >= 0 ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                                                                {(run.result.profit_percent ?? 0) >= 0 ? '+' : ''}{run.result.profit_percent}%
                                                            </span>
                                                            <button
                                                                onClick={() => handleLoadLocalRun(run)}
                                                                className="px-2.5 py-1 rounded bg-brand-primary/10 text-brand-primary text-[11px] font-sans font-bold hover:bg-brand-primary hover:text-white transition-colors"
                                                            >
                                                                Load
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>
            </>
            )}

            {/* Run History Drawer Modal */}
            {isHistoryOpen && typeof document !== 'undefined' && createPortal(
                <div className="cosmo-phone-glass-backdrop fixed inset-0 z-[99985] bg-black/70 backdrop-blur-sm flex justify-end" onClick={() => setIsHistoryOpen(false)}>
                    <div className="cosmo-phone-glass-sheet w-full max-w-lg bg-white dark:bg-[#0A0A0A] border-l border-slate-200 dark:border-[#1F1F1F] h-full flex flex-col" onClick={(e) => e.stopPropagation()}>
                        <div className="p-4 border-b border-slate-200 dark:border-[#1F1F1F] flex items-center justify-between">
                            <div>
                                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                    <History size={16} className="text-brand-primary" /> Backtest Run History & A/B Compare
                                </h3>
                                <p className="text-[11px] text-slate-500">Select 2–4 local runs to compare equity curves side-by-side</p>
                            </div>
                            <button onClick={() => setIsHistoryOpen(false)} className="text-slate-400 hover:text-white"><X size={18} /></button>
                        </div>

                        <div className="flex-1 overflow-y-auto p-4 space-y-5 custom-scrollbar">
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Local Full Snapshots ({savedRuns.length})</span>
                                    {savedRuns.length > 0 && (
                                        <button
                                            onClick={() => {
                                                setSavedRuns([]);
                                                setCompareIds([]);
                                                localStorage.removeItem(LOCAL_HISTORY_KEY);
                                            }}
                                            className="text-[10px] text-rose-400 hover:underline flex items-center gap-1"
                                        >
                                            <Trash2 size={11} /> Clear All
                                        </button>
                                    )}
                                </div>
                                {savedRuns.map((run) => (
                                    <div key={run.runId} className="p-3 rounded-xl border border-slate-200 dark:border-[#1F1F1F] bg-slate-50 dark:bg-[#111] flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <input
                                                type="checkbox"
                                                checked={compareIds.includes(run.runId)}
                                                onChange={() => toggleCompareId(run.runId)}
                                                className="accent-purple-500"
                                            />
                                            <div className="min-w-0">
                                                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{run.label}</p>
                                                <p className="text-[10px] font-mono text-slate-500">
                                                    Return: {run.result.profit_percent}% • Sharpe: {run.result.advanced_metrics?.sharpe ?? '-'} • DD: {run.result.advanced_metrics?.max_drawdown ?? '-'}%
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            onClick={() => handleLoadLocalRun(run)}
                                            className="px-2.5 py-1 rounded bg-brand-primary text-white text-[11px] font-bold shrink-0"
                                        >
                                            Inspect
                                        </button>
                                    </div>
                                ))}
                                {savedRuns.length === 0 && <p className="text-xs text-slate-500 py-4 text-center">No saved local runs yet.</p>}
                            </div>

                            {dbHistory.length > 0 && (
                                <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-[#1F1F1F]">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Database Audit Log</span>
                                    {dbHistory.map((h) => (
                                        <div key={h.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-[#1F1F1F] flex items-center justify-between gap-2 text-xs">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{h.symbol} • {h.strategy} ({h.timeframe})</p>
                                                    {h.has_snapshot && (
                                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-[9px] font-mono font-bold shrink-0">
                                                            <Database size={9} /> Snapshot
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] font-mono text-slate-500">
                                                    {h.created_at ? new Date(h.created_at).toLocaleString() : ''}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <span className={`font-mono font-bold ${h.profit_percent >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                    {h.profit_percent >= 0 ? '+' : ''}{h.profit_percent}%
                                                </span>
                                                {h.task_id && (
                                                    <button
                                                        onClick={() => handleLoadDbHistoryRun(h)}
                                                        className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#1A1A1A] text-slate-700 dark:text-slate-300 hover:text-brand-primary text-[10px] font-bold"
                                                    >
                                                        Load
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {compareIds.length >= 2 && (
                            <div className="p-4 border-t border-slate-200 dark:border-[#1F1F1F]">
                                <button
                                    onClick={() => {
                                        setIsHistoryOpen(false);
                                        setIsCompareOpen(true);
                                    }}
                                    className="w-full py-2.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center justify-center gap-2"
                                >
                                    <GitCompare size={14} /> Open A/B Comparison ({compareIds.length} Runs)
                                </button>
                            </div>
                        )}
                    </div>
                </div>,
                document.body
            )}

            {/* A/B Compare Modal */}
            {isCompareOpen && compareRuns.length >= 2 && typeof document !== 'undefined' && createPortal(
                <div className={`cosmo-phone-glass-backdrop fixed inset-0 z-[99985] bg-black/80 backdrop-blur-sm flex ${isPhoneMobileUI ? 'items-end p-0' : 'items-center justify-center p-4'}`} onClick={() => setIsCompareOpen(false)}>
                    <div className={`cosmo-phone-glass-sheet bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] ${isPhoneMobileUI ? 'rounded-t-3xl rounded-b-none h-[86dvh]' : 'rounded-2xl max-h-[90vh]'} w-full max-w-5xl flex flex-col overflow-hidden`} onClick={(e) => e.stopPropagation()}>
                        <div className="p-4 border-b border-slate-200 dark:border-[#1F1F1F] flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                <GitCompare size={17} className="text-purple-400" /> A/B Strategy Comparison
                            </h3>
                            <button onClick={() => setIsCompareOpen(false)} className="text-slate-400 hover:text-white"><X size={18} /></button>
                        </div>
                        <div className={`flex-1 overflow-y-auto ${isPhoneMobileUI ? 'p-3 space-y-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]' : 'p-5 space-y-5'} custom-scrollbar`}>
                            <EquityChart
                                data={comparePrimaryData}
                                primaryLabel={compareRuns[0]?.label || 'Strategy'}
                                compareSeries={compareOverlaySeries}
                                height={isPhoneMobileUI ? 210 : 320}
                            />

                            <div className="overflow-x-auto border border-slate-200 dark:border-[#1F1F1F] rounded-xl">
                                <table className="w-full text-xs text-left">
                                    <thead className="bg-slate-50 dark:bg-[#111] text-slate-500 uppercase">
                                        <tr>
                                            <th className="px-4 py-2.5">Run</th>
                                            <th className="px-4 py-2.5 text-right">Return %</th>
                                            <th className="px-4 py-2.5 text-right">Final Equity</th>
                                            <th className="px-4 py-2.5 text-right">Sharpe</th>
                                            <th className="px-4 py-2.5 text-right">Sortino</th>
                                            <th className="px-4 py-2.5 text-right">Max DD</th>
                                            <th className="px-4 py-2.5 text-right">Profit Factor</th>
                                            <th className="px-4 py-2.5 text-right">Trades</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-[#1F1F1F] font-mono">
                                        {compareRuns.map((r, idx) => (
                                            <tr key={r.runId}>
                                                <td className="px-4 py-2.5 font-sans font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: COMPARE_COLORS[idx % COMPARE_COLORS.length] }} />
                                                    {r.label}
                                                </td>
                                                <td className={`px-4 py-2.5 text-right font-bold ${(r.result.profit_percent ?? 0) >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                                    {(r.result.profit_percent ?? 0) >= 0 ? '+' : ''}{r.result.profit_percent}%
                                                </td>
                                                <td className="px-4 py-2.5 text-right">${(r.result.final_value ?? 0).toLocaleString()}</td>
                                                <td className="px-4 py-2.5 text-right text-blue-400">{r.result.advanced_metrics?.sharpe ?? '-'}</td>
                                                <td className="px-4 py-2.5 text-right">{r.result.advanced_metrics?.sortino ?? '-'}</td>
                                                <td className="px-4 py-2.5 text-right text-rose-400">{r.result.advanced_metrics?.max_drawdown ?? '-'}%</td>
                                                <td className="px-4 py-2.5 text-right">{r.result.advanced_metrics?.profit_factor ?? '-'}</td>
                                                <td className="px-4 py-2.5 text-right">{r.result.total_trades ?? 0}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Batch Inspect Modal */}
            {selectedBatchResult && typeof document !== 'undefined' && createPortal(
                <div className="cosmo-phone-glass-backdrop fixed inset-0 z-[99985] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setSelectedBatchResult(null)}>
                    <div className="cosmo-phone-glass-sheet bg-white dark:bg-[#0A0A0A] border border-slate-200 dark:border-[#1F1F1F] rounded-2xl w-full max-w-lg p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between">
                            <h3 className="text-base font-bold text-slate-900 dark:text-white">{selectedBatchResult.strategy}</h3>
                            <button onClick={() => setSelectedBatchResult(null)} className="text-slate-400 hover:text-white"><X size={18} /></button>
                        </div>
                        <div className="grid grid-cols-2 gap-3 font-mono text-xs">
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#111]">
                                <span className="text-slate-500 block text-[10px]">Profit %</span>
                                {(() => {
                                    const p = Number(selectedBatchResult.profitPercent ?? selectedBatchResult.profit_percent ?? 0);
                                    return (
                                        <span className={`text-lg font-bold ${p >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                                            {p >= 0 ? '+' : ''}{p.toFixed(2)}%
                                        </span>
                                    );
                                })()}
                            </div>
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#111]">
                                <span className="text-slate-500 block text-[10px]">Win Rate</span>
                                <span className="text-lg font-bold text-blue-400">{selectedBatchResult.winRate ?? selectedBatchResult.win_rate ?? 0}%</span>
                            </div>
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#111]">
                                <span className="text-slate-500 block text-[10px]">Max Drawdown</span>
                                <span className="text-lg font-bold text-rose-400">-{Math.abs(selectedBatchResult.maxDrawdown ?? selectedBatchResult.max_drawdown ?? 0)}%</span>
                            </div>
                            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#111]">
                                <span className="text-slate-500 block text-[10px]">Total Trades</span>
                                <span className="text-lg font-bold text-white">{selectedBatchResult.total_trades ?? selectedBatchResult.totalTrades ?? 0}</span>
                            </div>
                        </div>
                        <button
                            onClick={() => {
                                setStrategy(selectedBatchResult.strategy);
                                setSelectedBatchResult(null);
                                setActiveTabState('single');
                                setMode('backtest');
                                showToast(`Switched to ${selectedBatchResult.strategy} in Single Backtest mode.`, 'success');
                            }}
                            className="w-full py-2.5 rounded-lg bg-brand-primary text-white text-xs font-bold hover:opacity-90"
                        >
                            Load Strategy into Single Backtest
                        </button>
                    </div>
                </div>,
                document.body
            )}

            <UpgradeProModal
                isOpen={upgradeModalState.open}
                onClose={() => setUpgradeModalState({ open: false, reason: null })}
                reason={upgradeModalState.reason}
                currentPlan={quota?.plan_tier}
            />

            <MyStrategiesModal
                isOpen={isMyStrategiesOpen}
                onClose={() => setIsMyStrategiesOpen(false)}
                onLoadAndBacktest={(stratName) => {
                    setStrategy(stratName);
                    setSelectedIndicatorId(null);
                    setActiveTabState('single');
                    setMode('backtest');
                    showToast(`Selected "${stratName}" for backtesting.`, 'success');
                }}
                onEditInAiLab={(stratName, code) => {
                    setCustomStrategyName(stratName);
                    setCurrentStrategyCode(code);
                    setStrategy(stratName);
                    setActiveTabState('editor');
                    showToast(`Loaded "${stratName}" into AI Strategy Lab.`, 'info');
                }}
                onStrategiesMutated={loadStrategies}
                onRequirePro={openUpgradeModal}
            />

            <DownloadDataModal
                isOpen={isDownloadModalOpen}
                onClose={() => setIsDownloadModalOpen(false)}
                downloadType={downloadType}
                setDownloadType={setDownloadType}
                exchanges={exchanges}
                dlExchange={dlExchange}
                setDlExchange={setDlExchange}
                dlMarkets={dlMarkets}
                dlSymbol={dlSymbol}
                setDlSymbol={setDlSymbol}
                dlTimeframe={dlTimeframe}
                setDlTimeframe={setDlTimeframe}
                dlStartDate={dlStartDate}
                setDlStartDate={setDlStartDate}
                dlEndDate={dlEndDate}
                setDlEndDate={setDlEndDate}
                isDownloading={isDownloading}
                downloadProgress={downloadProgress}
                isLoadingDlMarkets={isLoadingDlMarkets}
                handleStartDownload={handleStartDownload}
                handleStopDownload={handleStopDownload}
                tradeFiles={dlTradeFiles}
                selectedTradeFile={dlSelectedTradeFile}
                setSelectedTradeFile={setDlSelectedTradeFile}
                handleConvertData={handleConvertData}
                isConverting={isDlConverting}
            />
        </div>
    );
};

import { useState, useCallback, useEffect, useRef } from 'react';
import {
    backtestService,
    BacktestRequest,
    OptimizationRequest,
    WalkForwardRequest,
} from '@/services/backtester';
import { useToast } from '@/context/ToastContext';
import { useBacktestSocket, SocketMessage } from '@/hooks/useBacktestSocket';

export type BacktestStage =
    | 'idle'
    | 'queued'
    | 'loading_data'
    | 'executing'
    | 'sandbox_executing'
    | 'analyzing'
    | 'completed'
    | 'failed';

export interface ExecutionOptions {
    onQuotaExceeded?: (detail: string, statusCode: number) => void;
    onSettled?: () => void;
}

export const useBacktestExecution = (options?: ExecutionOptions) => {
    const [isLoading, setIsLoading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [statusMessage, setStatusMessage] = useState('');
    const [stage, setStage] = useState<BacktestStage>('idle');
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [results, setResults] = useState<any>(null);
    const [mode, setMode] = useState<'backtest' | 'optimization' | 'walk_forward' | 'batch'>('backtest');
    const [taskId, setTaskId] = useState<string | null>(null);

    const { showToast } = useToast();
    const { lastMessage, getLatestForTask } = useBacktestSocket();

    const settledTaskIdRef = useRef<string | null>(null);
    const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const optionsRef = useRef(options);
    optionsRef.current = options;

    // Live elapsed timer while running
    useEffect(() => {
        if (!isLoading) return;
        const startedAt = Date.now();
        setElapsedSeconds(0);
        const timer = setInterval(() => {
            setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
        }, 1000);
        return () => clearInterval(timer);
    }, [isLoading]);

    const stopPolling = useCallback(() => {
        if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    }, []);

    const inferStageFromProgress = (pct: number, rawStage?: string): BacktestStage => {
        const s = String(rawStage ?? '').trim().toLowerCase();
        if (
            s === 'queued' ||
            s === 'loading_data' ||
            s === 'executing' ||
            s === 'sandbox_executing' ||
            s === 'analyzing' ||
            s === 'completed' ||
            s === 'failed'
        ) {
            return s;
        }
        if (pct >= 90) return 'analyzing';
        if (pct >= 15) return 'executing';
        if (pct >= 1) return 'loading_data';
        return 'queued';
    };

    const applyTerminalPayload = useCallback(
        (id: string, normalizedStatus: string, payload: any) => {
            if (settledTaskIdRef.current === id) return;
            settledTaskIdRef.current = id;
            stopPolling();

            if (normalizedStatus === 'COMPLETED' || normalizedStatus === 'SUCCESS') {
                setIsLoading(false);
                if (
                    payload &&
                    !Array.isArray(payload) &&
                    (payload.status === 'error' || payload.status === 'failed' || Boolean(payload.error))
                ) {
                    const errText =
                        payload.message || payload.error || 'Backtest execution returned an error.';
                    setErrorMessage(String(errText));
                    setResults(null);
                    setProgress(0);
                    setStage('failed');
                    setStatusMessage('');
                    showToast(String(errText), 'error');
                    optionsRef.current?.onSettled?.();
                    return;
                }
                setErrorMessage(null);
                setResults(payload);
                setProgress(100);
                setStage('completed');
                setStatusMessage('');
                showToast('Analysis Completed Successfully!', 'success');
                optionsRef.current?.onSettled?.();
            } else if (
                normalizedStatus === 'FAILED' ||
                normalizedStatus === 'FAILURE' ||
                normalizedStatus === 'ERROR'
            ) {
                setIsLoading(false);
                setProgress(0);
                setStage('failed');
                setStatusMessage('');
                const errText =
                    (typeof payload === 'string' ? payload : payload?.message || payload?.error) ||
                    'Analysis Failed';
                setErrorMessage(String(errText));
                showToast(String(errText), 'error');
                optionsRef.current?.onSettled?.();
            } else if (normalizedStatus === 'REVOKED') {
                setIsLoading(false);
                setProgress(0);
                setResults(null);
                setErrorMessage(null);
                setStage('idle');
                setStatusMessage('');
                showToast('Analysis Stopped by User', 'info');
                optionsRef.current?.onSettled?.();
            }
        },
        [showToast, stopPolling]
    );

    const handleSocketMessage = useCallback(
        (msg: SocketMessage | null) => {
            if (!msg || !taskId || msg.task_id !== taskId) return;
            if (settledTaskIdRef.current === taskId) return;

            const pct =
                typeof msg.progress === 'number' && Number.isFinite(msg.progress)
                    ? Math.max(0, Math.min(100, msg.progress))
                    : progress;

            if (typeof msg.progress === 'number' && Number.isFinite(msg.progress)) {
                setProgress(pct);
            }

            const metaData = msg.payload ?? msg.data;
            const rawStage =
                msg.stage ||
                (metaData && typeof metaData === 'object' && !Array.isArray(metaData)
                    ? metaData.stage
                    : undefined);

            const normalizedStatus = String(msg.status ?? '').trim().toUpperCase();

            if (
                metaData &&
                typeof metaData === 'object' &&
                !Array.isArray(metaData) &&
                typeof metaData.status === 'string' &&
                !['error', 'success', 'failed', 'completed'].includes(metaData.status.toLowerCase())
            ) {
                setStatusMessage(metaData.status);
            } else if (mode === 'optimization' && metaData?.current) {
                setStatusMessage(`Processing Iteration ${metaData.current} / ${metaData.total}`);
            }

            if (
                normalizedStatus === 'COMPLETED' ||
                normalizedStatus === 'SUCCESS' ||
                normalizedStatus === 'FAILED' ||
                normalizedStatus === 'FAILURE' ||
                normalizedStatus === 'ERROR' ||
                normalizedStatus === 'REVOKED'
            ) {
                applyTerminalPayload(taskId, normalizedStatus, metaData);
            } else {
                setStage(inferStageFromProgress(pct, rawStage));
            }
        },
        [taskId, mode, progress, applyTerminalPayload]
    );

    // Process live WS frames
    useEffect(() => {
        handleSocketMessage(lastMessage);
    }, [lastMessage, handleSocketMessage]);

    // Replay buffered WS message (if task finished before setTaskId) + fallback status polling
    useEffect(() => {
        if (!taskId || !isLoading) {
            stopPolling();
            return;
        }

        const buffered = getLatestForTask(taskId);
        if (buffered) {
            handleSocketMessage(buffered);
        }

        let consecutivePollErrors = 0;
        const pollStatus = async () => {
            if (settledTaskIdRef.current === taskId) {
                stopPolling();
                return;
            }
            try {
                const st = await backtestService.getStatus(taskId);
                consecutivePollErrors = 0;
                const status = String(st?.status ?? '').trim().toUpperCase();
                const pct =
                    typeof st?.percent === 'number' && Number.isFinite(st.percent)
                        ? Math.max(0, Math.min(100, st.percent))
                        : 0;
                if (typeof st?.percent === 'number' && Number.isFinite(st.percent)) {
                    setProgress((prev) => Math.max(prev, pct));
                }
                if (st?.current && st?.total && mode === 'optimization') {
                    setStatusMessage(`Processing Iteration ${st.current} / ${st.total}`);
                } else if (status === 'PENDING') {
                    setStatusMessage((prev) => prev || 'Queued on worker...');
                } else if (status === 'PROCESSING') {
                    setStatusMessage((prev) => prev || 'Running Strategy...');
                }

                if (status === 'COMPLETED' || status === 'SUCCESS') {
                    applyTerminalPayload(taskId, 'COMPLETED', st.result);
                } else if (status === 'FAILED' || status === 'FAILURE' || status === 'ERROR') {
                    applyTerminalPayload(taskId, 'FAILED', { error: st.error || st.message });
                } else if (status === 'REVOKED') {
                    applyTerminalPayload(taskId, 'REVOKED', null);
                } else {
                    setStage((prev) => {
                        const inferred = inferStageFromProgress(pct, st?.stage);
                        if (prev === 'sandbox_executing' && !st?.stage && inferred === 'executing') {
                            return prev;
                        }
                        return inferred;
                    });
                }
            } catch (err: any) {
                consecutivePollErrors += 1;
                const httpStatus = err?.response?.status;
                if (httpStatus === 401 || httpStatus === 403 || httpStatus === 404 || consecutivePollErrors >= 5) {
                    applyTerminalPayload(taskId, 'FAILED', {
                        error: err?.response?.data?.detail || 'Lost connection to backtest task status.',
                    });
                }
            }
        };

        pollStatus();
        pollTimerRef.current = setInterval(pollStatus, 2500);

        return () => stopPolling();
    }, [taskId, isLoading, mode, getLatestForTask, handleSocketMessage, applyTerminalPayload, stopPolling]);

    const markStopped = useCallback(() => {
        if (taskId) {
            settledTaskIdRef.current = taskId;
        }
        stopPolling();
        setIsLoading(false);
        setProgress(0);
        setStage('idle');
        setStatusMessage('');
    }, [taskId, stopPolling]);

    const execute = useCallback(
        async (
            payload: any,
            currentMode: 'backtest' | 'optimization' | 'walk_forward' | 'batch'
        ) => {
            stopPolling();
            settledTaskIdRef.current = null;
            setIsLoading(true);
            setResults(null);
            setErrorMessage(null);
            setProgress(0);
            setStage('queued');
            setElapsedSeconds(0);
            setStatusMessage('Queued on engine...');
            setMode(currentMode);
            setTaskId(null);

            try {
                let response;
                if (currentMode === 'optimization') {
                    response = await backtestService.runOptimization(payload as OptimizationRequest);
                } else if (currentMode === 'walk_forward') {
                    response = await backtestService.runWalkForward(payload as WalkForwardRequest);
                } else if (currentMode === 'batch') {
                    response = await backtestService.runBatchBacktest(payload);
                } else {
                    response = await backtestService.runBacktest(payload as BacktestRequest);
                }

                if (response?.task_id) {
                    setTaskId(response.task_id);
                    optionsRef.current?.onSettled?.();
                } else {
                    setIsLoading(false);
                    setStage('failed');
                    setErrorMessage('Failed to start task');
                    showToast('Failed to start task', 'error');
                }
            } catch (error: any) {
                setIsLoading(false);
                setStage('failed');
                const httpStatus = Number(error?.response?.status || 0);
                const rawDetail = error?.response?.data?.detail;
                const detail = Array.isArray(rawDetail)
                    ? rawDetail.map((d: any) => d?.msg || JSON.stringify(d)).join('; ')
                    : rawDetail || 'Execution Error';
                const detailStr = String(detail);
                setErrorMessage(detailStr);
                showToast(detailStr, 'error');
                if (httpStatus === 403 || httpStatus === 429) {
                    optionsRef.current?.onQuotaExceeded?.(detailStr, httpStatus);
                }
                console.error(error);
            }
        },
        [showToast, stopPolling]
    );

    return {
        execute,
        markStopped,
        isLoading,
        progress,
        stage,
        elapsedSeconds,
        statusMessage,
        errorMessage,
        results,
        mode,
        taskId,
    };
};

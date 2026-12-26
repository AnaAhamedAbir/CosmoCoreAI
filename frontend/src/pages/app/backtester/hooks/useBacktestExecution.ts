import { useState, useCallback, useEffect, useRef } from 'react';
import {
    backtestService,
    BacktestRequest,
    OptimizationRequest,
    WalkForwardRequest,
} from '@/services/backtester';
import { useToast } from '@/context/ToastContext';
import { useBacktestSocket, SocketMessage } from '@/hooks/useBacktestSocket';

export const useBacktestExecution = () => {
    const [isLoading, setIsLoading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [statusMessage, setStatusMessage] = useState('');
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [results, setResults] = useState<any>(null);
    const [mode, setMode] = useState<'backtest' | 'optimization' | 'walk_forward' | 'batch'>('backtest');
    const [taskId, setTaskId] = useState<string | null>(null);

    const { showToast } = useToast();
    const { lastMessage, getLatestForTask } = useBacktestSocket();

    const settledTaskIdRef = useRef<string | null>(null);
    const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const stopPolling = useCallback(() => {
        if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    }, []);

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
                    setStatusMessage('');
                    showToast(String(errText), 'error');
                    return;
                }
                setErrorMessage(null);
                setResults(payload);
                setProgress(100);
                setStatusMessage('');
                showToast('Analysis Completed Successfully!', 'success');
            } else if (
                normalizedStatus === 'FAILED' ||
                normalizedStatus === 'FAILURE' ||
                normalizedStatus === 'ERROR'
            ) {
                setIsLoading(false);
                setProgress(0);
                setStatusMessage('');
                const errText =
                    (typeof payload === 'string' ? payload : payload?.message || payload?.error) ||
                    'Analysis Failed';
                setErrorMessage(String(errText));
                showToast(String(errText), 'error');
            } else if (normalizedStatus === 'REVOKED') {
                setIsLoading(false);
                setProgress(0);
                setResults(null);
                setErrorMessage(null);
                setStatusMessage('');
                showToast('Analysis Stopped by User', 'info');
            }
        },
        [showToast, stopPolling]
    );

    const handleSocketMessage = useCallback(
        (msg: SocketMessage | null) => {
            if (!msg || !taskId || msg.task_id !== taskId) return;
            if (settledTaskIdRef.current === taskId) return;

            if (typeof msg.progress === 'number' && Number.isFinite(msg.progress)) {
                setProgress(Math.max(0, Math.min(100, msg.progress)));
            }

            const metaData = msg.payload ?? msg.data;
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

            const normalizedStatus = String(msg.status ?? '').trim().toUpperCase();
            if (
                normalizedStatus === 'COMPLETED' ||
                normalizedStatus === 'SUCCESS' ||
                normalizedStatus === 'FAILED' ||
                normalizedStatus === 'FAILURE' ||
                normalizedStatus === 'ERROR' ||
                normalizedStatus === 'REVOKED'
            ) {
                applyTerminalPayload(taskId, normalizedStatus, metaData);
            }
        },
        [taskId, mode, applyTerminalPayload]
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
                if (typeof st?.percent === 'number' && Number.isFinite(st.percent)) {
                    setProgress((prev) => Math.max(prev, Math.min(100, st.percent)));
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

        // Immediate check to catch ultra-fast tasks, then fallback every 2.5s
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
            setStatusMessage('Initializing...');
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
                } else {
                    setIsLoading(false);
                    setErrorMessage('Failed to start task');
                    showToast('Failed to start task', 'error');
                }
            } catch (error: any) {
                setIsLoading(false);
                const rawDetail = error?.response?.data?.detail;
                const detail = Array.isArray(rawDetail)
                    ? rawDetail.map((d: any) => d?.msg || JSON.stringify(d)).join('; ')
                    : rawDetail || 'Execution Error';
                setErrorMessage(String(detail));
                showToast(String(detail), 'error');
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
        statusMessage,
        errorMessage,
        results,
        mode,
        taskId,
    };
};

import { useState, useEffect, useRef, useCallback } from 'react';
import { useToast } from '@/context/ToastContext';
import {
    downloadCandles,
    downloadTrades,
    getDownloadStatus,
    revokeBacktestTask,
    fetchTradeFiles,
    convertData,
    getExchangeMarkets,
} from '@/services/backtester';
import { useBacktestSocket } from '@/hooks/useBacktestSocket';
import { useMarketStore } from '@/store/marketStore';

export const useDownloadData = () => {
    const { showToast } = useToast();
    const { lastMessage } = useBacktestSocket();
    const initialExchange = useMarketStore.getState().globalExchange || 'binance';
    const initialSymbol = useMarketStore.getState().globalSymbol || 'BTC/USDT';

    // Modal State
    const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);

    // Local decoupled form state (never mutates the main Backtester's exchange/symbol/timeframe)
    const [downloadType, setDownloadType] = useState<'candles' | 'trades' | 'convert'>('candles');
    const [dlExchange, setDlExchange] = useState<string>(initialExchange);
    const [dlSymbol, setDlSymbol] = useState<string>(initialSymbol);
    const [dlTimeframe, setDlTimeframe] = useState<string>('1h');
    const [dlMarkets, setDlMarkets] = useState<string[]>([]);
    const [dlStartDate, setDlStartDate] = useState('2024-01-01');
    const [dlEndDate, setDlEndDate] = useState('');

    // Conversion State
    const [tradeFiles, setTradeFiles] = useState<string[]>([]);
    const [selectedTradeFile, setSelectedTradeFile] = useState('');
    const [isConverting, setIsConverting] = useState(false);

    // Status State
    const [isDownloading, setIsDownloading] = useState(false);
    const [downloadProgress, setDownloadProgress] = useState(0);
    const [isLoadingDlMarkets, setIsLoadingDlMarkets] = useState(false);
    const [activeTaskId, setActiveTaskId] = useState<string | null>(null);

    const settledTaskIdRef = useRef<string | null>(null);
    const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const dlSymbolRef = useRef(dlSymbol);
    dlSymbolRef.current = dlSymbol;

    const stopPolling = useCallback(() => {
        if (pollTimerRef.current) {
            clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    }, []);

    // Load Markets when Exchange Changes in Modal
    useEffect(() => {
        let cancelled = false;
        const loadDlMarkets = async () => {
            if (!dlExchange || !isDownloadModalOpen) return;
            setIsLoadingDlMarkets(true);
            try {
                const pairs = await getExchangeMarkets(dlExchange);
                if (cancelled || !Array.isArray(pairs)) return;
                setDlMarkets(pairs);
                const cur = dlSymbolRef.current;
                if (!cur || !pairs.includes(cur)) {
                    if (pairs.includes('BTC/USDT')) setDlSymbol('BTC/USDT');
                    else if (pairs.length > 0) setDlSymbol(pairs[0]);
                }
            } catch (error) {
                console.error('Failed to load markets for downloader', error);
            } finally {
                if (!cancelled) setIsLoadingDlMarkets(false);
            }
        };
        loadDlMarkets();
        return () => {
            cancelled = true;
        };
    }, [dlExchange, isDownloadModalOpen]);

    // Load Trade Files when 'convert' tab is selected
    useEffect(() => {
        let cancelled = false;
        const loadFiles = async () => {
            if (downloadType === 'convert' && isDownloadModalOpen) {
                try {
                    const files = await fetchTradeFiles();
                    if (cancelled) return;
                    const list = Array.isArray(files) ? files : [];
                    setTradeFiles(list);
                    if (list.length > 0) setSelectedTradeFile(list[0]);
                    else setSelectedTradeFile('');
                } catch (e) {
                    console.error('Failed to load trade files', e);
                }
            }
        };
        loadFiles();
        return () => {
            cancelled = true;
        };
    }, [downloadType, isDownloadModalOpen]);

    const settleDownload = useCallback(
        (taskId: string, normalizedStatus: string, errorMsg?: string) => {
            if (settledTaskIdRef.current === taskId) return;
            settledTaskIdRef.current = taskId;
            stopPolling();

            if (normalizedStatus === 'COMPLETED' || normalizedStatus === 'SUCCESS') {
                setIsDownloading(false);
                setDownloadProgress(100);
                setActiveTaskId(null);
                showToast('Download Completed Successfully!', 'success');
            } else if (normalizedStatus === 'REVOKED') {
                setIsDownloading(false);
                setActiveTaskId(null);
                setDownloadProgress(0);
                showToast('Download Stopped', 'info');
            } else {
                setIsDownloading(false);
                setActiveTaskId(null);
                setDownloadProgress(0);
                showToast(errorMsg || 'Download Failed', 'error');
            }
        },
        [showToast, stopPolling]
    );

    // WebSocket Listener (case-insensitive status handling)
    useEffect(() => {
        if (!lastMessage || !activeTaskId) return;
        if (lastMessage.task_id !== activeTaskId) return;

        const msgType = String(lastMessage.type ?? '').toUpperCase();
        const isRelevantMessage =
            !msgType || msgType === 'DOWNLOAD' || msgType === 'TASK' || msgType === 'BATCH';
        if (!isRelevantMessage) return;

        const status = String(lastMessage.status ?? '').trim().toUpperCase();
        if (status === 'PROCESSING') {
            if (typeof lastMessage.progress === 'number' && Number.isFinite(lastMessage.progress)) {
                setDownloadProgress(Math.max(0, Math.min(100, lastMessage.progress)));
            }
        } else if (status === 'COMPLETED' || status === 'SUCCESS') {
            const payload = lastMessage.payload ?? lastMessage.data;
            if (payload && (payload.status === 'failed' || payload.error)) {
                settleDownload(activeTaskId, 'FAILED', payload.error || payload.message);
            } else {
                settleDownload(activeTaskId, 'COMPLETED');
            }
        } else if (status === 'FAILED' || status === 'FAILURE' || status === 'ERROR') {
            const payload = lastMessage.payload ?? lastMessage.data;
            settleDownload(activeTaskId, 'FAILED', payload?.error || payload?.message);
        } else if (status === 'REVOKED') {
            settleDownload(activeTaskId, 'REVOKED');
        }
    }, [lastMessage, activeTaskId, settleDownload]);

    // Fallback polling on /backtest/download/status/{taskId} so early returns/WS drops never stick isDownloading
    useEffect(() => {
        if (!activeTaskId || !isDownloading) {
            stopPolling();
            return;
        }

        let consecutiveErrors = 0;
        const poll = async () => {
            if (settledTaskIdRef.current === activeTaskId) {
                stopPolling();
                return;
            }
            try {
                const st = await getDownloadStatus(activeTaskId);
                consecutiveErrors = 0;
                const status = String(st?.status ?? '').trim().toUpperCase();
                if (typeof st?.percent === 'number' && Number.isFinite(st.percent)) {
                    setDownloadProgress((prev) => Math.max(prev, Math.min(100, st.percent)));
                }
                if (status === 'COMPLETED' || status === 'SUCCESS') {
                    const res = st?.result;
                    if (res && (res.status === 'failed' || res.error)) {
                        settleDownload(activeTaskId, 'FAILED', res.error || res.message);
                    } else if (res && String(res.status).toUpperCase() === 'REVOKED') {
                        settleDownload(activeTaskId, 'REVOKED');
                    } else {
                        settleDownload(activeTaskId, 'COMPLETED');
                    }
                } else if (status === 'FAILED' || status === 'FAILURE' || status === 'ERROR') {
                    settleDownload(activeTaskId, 'FAILED', st?.error || st?.message);
                } else if (status === 'REVOKED') {
                    settleDownload(activeTaskId, 'REVOKED');
                }
            } catch (err: any) {
                consecutiveErrors += 1;
                const code = err?.response?.status;
                if (code === 401 || code === 403 || code === 404 || consecutiveErrors >= 5) {
                    settleDownload(
                        activeTaskId,
                        'FAILED',
                        err?.response?.data?.detail || 'Lost connection to download status.'
                    );
                }
            }
        };

        poll();
        pollTimerRef.current = setInterval(poll, 2500);
        return () => stopPolling();
    }, [activeTaskId, isDownloading, settleDownload, stopPolling]);

    // Handlers
    const handleStartDownload = async () => {
        if (!dlStartDate) {
            showToast('Please select a Start Date', 'warning');
            return;
        }
        if (dlEndDate && dlStartDate > dlEndDate) {
            showToast('Start Date must be earlier than or equal to End Date', 'error');
            return;
        }
        if (!dlSymbol) {
            showToast('Please select a Market Pair', 'warning');
            return;
        }

        settledTaskIdRef.current = null;
        setIsDownloading(true);
        setDownloadProgress(0);

        try {
            const payload = {
                exchange: dlExchange,
                symbol: dlSymbol,
                start_date: `${dlStartDate} 00:00:00`,
                end_date: dlEndDate ? `${dlEndDate} 23:59:59` : undefined,
            };

            const res =
                downloadType === 'candles'
                    ? await downloadCandles({ ...payload, timeframe: dlTimeframe })
                    : await downloadTrades(payload);

            if (res?.task_id) {
                setActiveTaskId(res.task_id);
                showToast('Download Started...', 'info');
            } else {
                throw new Error('No Task ID returned');
            }
        } catch (e: any) {
            console.error(e);
            setIsDownloading(false);
            showToast(e?.response?.data?.detail || 'Failed to start download', 'error');
        }
    };

    const handleStopDownload = async () => {
        if (!activeTaskId) return;
        const idToStop = activeTaskId;
        try {
            await revokeBacktestTask(idToStop);
            settledTaskIdRef.current = idToStop;
            stopPolling();
            setIsDownloading(false);
            setActiveTaskId(null);
            setDownloadProgress(0);
            showToast('Download stopped.', 'info');
        } catch (e) {
            console.error(e);
            showToast('Failed to stop task.', 'error');
        }
    };

    // Handle Data Conversion
    const handleConvertData = async () => {
        if (!selectedTradeFile) {
            showToast('Please select a file to convert', 'warning');
            return;
        }
        if (selectedTradeFile === 'all' && tradeFiles.length === 0) {
            showToast('No trade files available to convert.', 'warning');
            return;
        }
        setIsConverting(true);
        try {
            const res = await convertData({
                filename: selectedTradeFile,
                timeframe: dlTimeframe,
            });
            if (res?.success) {
                const count = Number(res.converted ?? 0);
                if (count === 0) {
                    showToast('No trade files were converted.', 'warning');
                } else {
                    showToast(`Converted ${count} file${count === 1 ? '' : 's'} successfully!`, 'success');
                }
            } else {
                showToast(res?.message || 'Conversion failed', 'error');
            }
        } catch (e: any) {
            console.error(e);
            showToast(e?.response?.data?.detail || 'Conversion error', 'error');
        } finally {
            setIsConverting(false);
        }
    };

    return {
        isDownloadModalOpen,
        setIsDownloadModalOpen,
        downloadType,
        setDownloadType,
        dlExchange,
        setDlExchange,
        dlMarkets,
        dlSymbol,
        setDlSymbol,
        dlTimeframe,
        setDlTimeframe,
        dlStartDate,
        setDlStartDate,
        dlEndDate,
        setDlEndDate,
        isDownloading,
        downloadProgress,
        isLoadingDlMarkets,
        handleStartDownload,
        handleStopDownload,
        tradeFiles,
        selectedTradeFile,
        setSelectedTradeFile,
        handleConvertData,
        isConverting,
    };
};

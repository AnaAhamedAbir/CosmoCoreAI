import { useState, useEffect, useCallback } from 'react';
import { IndicatorConfig, SignalType, TECHNICAL_INDICATORS } from './indicatorConfig';
import { isFloatingModalDragging } from '@/hooks/useFloatingModalDrag';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';

export interface IndicatorData extends IndicatorConfig {
  value: number | string;
  signal: SignalType;
  mtf?: Record<string, { value: string | number; signal: SignalType }>;
}

export interface OverallSentiment {
  score: number; // 0 (Strong Sell) to 100 (Strong Buy)
  signal: SignalType;
}

// Helper to determine signal based on numeric value
const determineSignal = (score: number): SignalType => {
  if (score >= 80) return 'STRONG_BUY';
  if (score >= 60) return 'BUY';
  if (score <= 20) return 'STRONG_SELL';
  if (score <= 40) return 'SELL';
  return 'NEUTRAL';
};

export const useTechnicalIndicators = (symbol: string, isModalOpen: boolean, exchange: string = 'binance') => {
  const [indicators, setIndicators] = useState<IndicatorData[]>([]);
  const [confluenceAlerts, setConfluenceAlerts] = useState<any[]>([]);
  const [aiSummary, setAiSummary] = useState<string>('');
  const [winRates, setWinRates] = useState<Record<string, number>>({});
  const [overallSentiment, setOverallSentiment] = useState<OverallSentiment>({ score: 50, signal: 'NEUTRAL' });
  const [wsRef, setWsRef] = useState<WebSocket | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Fetch real data via authenticated WebSocket
  useEffect(() => {
    if (!isModalOpen || !symbol) return;

    setIndicators([]);
    setStatusMessage('Connecting to real-time MTF indicator engine...');

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let isCancelled = false;

    const connect = async () => {
      const formattedSymbol = encodeURIComponent(symbol.replace('/', '-'));
      const exParam = encodeURIComponent((exchange || 'binance').toLowerCase());
      const wsUrl = await buildAuthenticatedWsUrl(`/api/v1/indicators/ws/stream/${formattedSymbol}?exchange=${exParam}`);
      if (!wsUrl || isCancelled) {
        if (!isCancelled) setStatusMessage('Authentication required — please sign in again.');
        return;
      }

      ws = new WebSocket(wsUrl);
      setWsRef(ws);

      ws.onopen = () => {
        if (!isCancelled) setStatusMessage('Computing 50+ indicators across 6 timeframes...');
      };

      ws.onmessage = (event) => {
        if (isFloatingModalDragging()) return;
        try {
          const payload = JSON.parse(event.data);
          
          if (payload.type === 'mtf_data') {
            const mtfData = payload.data || {}; // { "1m": [...], "5m": [...] }
            setConfluenceAlerts(payload.confluence_alerts || []);
            setAiSummary(payload.ai_summary || '');
            setWinRates(payload.win_rates || {});

            const tfKeys = Object.keys(mtfData);
            if (tfKeys.length === 0) {
              setStatusMessage(payload.ai_summary || `Waiting for live OHLCV candles for ${symbol}...`);
              return;
            }
            setStatusMessage(null);
            const fallbackTf = mtfData['15m'] ? '15m' : tfKeys[0];

            // Build unified MTF array
            const updatedIndicators = TECHNICAL_INDICATORS.map(config => {
              const mtfRecord: Record<string, any> = {};
              let defaultVal = '-';
              let defaultSig = 'NEUTRAL' as SignalType;
              
              tfKeys.forEach(tf => {
                const tfArray = mtfData[tf];
                const backendData = tfArray.find((d: any) => d.id === config.id);
                if (backendData) {
                  mtfRecord[tf] = { value: backendData.value, signal: backendData.signal };
                  if (tf === fallbackTf) {
                    defaultVal = backendData.value;
                    defaultSig = backendData.signal;
                  }
                } else {
                  mtfRecord[tf] = { value: '-', signal: 'NEUTRAL' };
                }
              });
              
              return { 
                ...config, 
                value: defaultVal, 
                signal: defaultSig,
                mtf: mtfRecord
              };
            });
            setIndicators(updatedIndicators);
          }
        } catch (e) {
          console.error("Error parsing indicator stream data", e);
        }
      };

      ws.onerror = (error) => {
        console.error("Indicator WebSocket Error", error);
        if (!isCancelled) setStatusMessage('Indicator stream connection issue — retrying...');
      };

      ws.onclose = () => {
        if (isCancelled) return;
        setStatusMessage('Stream disconnected — reconnecting in 5s...');
        reconnectTimer = setTimeout(() => {
          void connect();
        }, 5000);
      };
    };

    void connect();

    return () => {
      isCancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        ws.onclose = null; // prevent reconnect loop
        ws.close();
      }
    };
  }, [symbol, exchange, isModalOpen]);

  // Calculate Overall Sentiment efficiently
  useEffect(() => {
    if (indicators.length === 0) return;

    let totalScore = 0;
    let totalWeight = 0;

    indicators.forEach(ind => {
      let scoreVal = 50;
      switch (ind.signal) {
        case 'STRONG_BUY': scoreVal = 100; break;
        case 'BUY': scoreVal = 75; break;
        case 'NEUTRAL': scoreVal = 50; break;
        case 'SELL': scoreVal = 25; break;
        case 'STRONG_SELL': scoreVal = 0; break;
      }
      totalScore += scoreVal * ind.weight;
      totalWeight += ind.weight;
    });

    const finalScore = totalScore / totalWeight;
    
    setOverallSentiment({
      score: finalScore,
      signal: determineSignal(finalScore)
    });
  }, [indicators]);

  const updateConfig = useCallback((id: string, config: any) => {
    if (wsRef && wsRef.readyState === WebSocket.OPEN) {
      wsRef.send(JSON.stringify({ type: 'update_config', id, config }));
    } else {
      console.warn("WebSocket not connected. Cannot update config.");
    }
  }, [wsRef]);

  return { indicators, overallSentiment, confluenceAlerts, aiSummary, winRates, updateConfig, statusMessage };
};

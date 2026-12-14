import { useState, useEffect, useCallback } from 'react';
import { IndicatorConfig, SignalType, TECHNICAL_INDICATORS } from './indicatorConfig';
import { isFloatingModalDragging } from '@/hooks/useFloatingModalDrag';
import { buildAuthenticatedWsUrl } from '@/utils/wsAuth';

export type GaugeTimeframe = 'ALL' | '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export interface IndicatorData extends IndicatorConfig {
  value: number | string;
  signal: SignalType;
  mtf?: Record<string, { value: string | number; signal: SignalType }>;
}

export interface OverallSentiment {
  score: number; // 0 (Strong Sell) to 100 (Strong Buy)
  signal: SignalType;
}

export interface ConfluenceAlert {
  type: 'BULLISH' | 'BEARISH';
  message: string;
}

export interface TopPerformer {
  id: string;
  name: string;
  win_rate: number;
  profit_factor: number;
  signals: number;
  timeframe: string;
}

export interface TimeframeScoreSummary {
  score: number;
  signal: SignalType;
  buy: number;
  neutral: number;
  sell: number;
}

export interface MtfSummary {
  scores_by_tf: Record<string, TimeframeScoreSummary>;
  overall_weighted_score: number;
  overall_signal: SignalType;
  aligned_bullish_tfs: number;
  aligned_bearish_tfs: number;
  total_tfs: number;
  alignment_label: string;
}

export interface MarketRegime {
  code: 'TRENDING' | 'SQUEEZE' | 'RANGING' | 'VOLATILE';
  label: string;
  adx: number;
  atr_pct: number;
  squeeze_on: boolean;
  recommendation: string;
  trusted_indicators: string[];
  avoid_indicators: string[];
}

export interface TradeSetup {
  bias: 'LONG' | 'SHORT' | 'WAIT';
  current_price: number;
  entry_low: number;
  entry_high: number;
  stop_loss: number;
  tp1: number;
  tp2: number;
  rr1: number;
  rr2: number;
  atr: number;
  confidence: number;
  key_support: number;
  key_resistance: number;
  invalidation: number;
}

export interface AiBriefing {
  bias_driver: string;
  key_levels: string;
  risk_note: string;
  source: 'quant' | 'gemini';
}

// Adaptive price formatter: cleanly handles BTC ($95,000.50) and meme coins ($0.00001234)
export const formatAdaptivePrice = (price: number | null | undefined): string => {
  if (price === null || price === undefined || !Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (abs === 0) return '$0.00';
  if (abs >= 1000) {
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (abs >= 1) {
    return `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  }
  if (abs >= 0.01) {
    return `$${price.toFixed(4)}`;
  }
  if (abs >= 0.0001) {
    return `$${price.toFixed(6)}`;
  }
  if (abs >= 0.0000001) {
    return `$${price.toFixed(8).replace(/0+$/, '').replace(/\.$/, '')}`;
  }
  return `$${price.toPrecision(4)}`;
};

// Helper to determine signal based on numeric score
export const determineSignal = (score: number): SignalType => {
  if (score >= 80) return 'STRONG_BUY';
  if (score >= 60) return 'BUY';
  if (score <= 20) return 'STRONG_SELL';
  if (score <= 40) return 'SELL';
  return 'NEUTRAL';
};

export const useTechnicalIndicators = (symbol: string, isModalOpen: boolean, exchange: string = 'binance') => {
  const [indicators, setIndicators] = useState<IndicatorData[]>([]);
  const [confluenceAlerts, setConfluenceAlerts] = useState<ConfluenceAlert[]>([]);
  const [aiSummary, setAiSummary] = useState<string>('');
  const [aiBriefing, setAiBriefing] = useState<AiBriefing | null>(null);
  const [winRates, setWinRates] = useState<Record<string, number>>({});
  const [topPerformers, setTopPerformers] = useState<TopPerformer[]>([]);
  const [mtfSummary, setMtfSummary] = useState<MtfSummary | null>(null);
  const [regime, setRegime] = useState<MarketRegime | null>(null);
  const [tradeSetup, setTradeSetup] = useState<TradeSetup | null>(null);
  const [currentPrice, setCurrentPrice] = useState<number | null>(null);
  const [overallSentiment, setOverallSentiment] = useState<OverallSentiment>({ score: 50, signal: 'NEUTRAL' });
  const [wsRef, setWsRef] = useState<WebSocket | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Fetch real data via authenticated WebSocket
  useEffect(() => {
    if (!isModalOpen || !symbol) return;

    setIndicators([]);
    setConfluenceAlerts([]);
    setAiSummary('');
    setAiBriefing(null);
    setWinRates({});
    setTopPerformers([]);
    setMtfSummary(null);
    setRegime(null);
    setTradeSetup(null);
    setCurrentPrice(null);
    setOverallSentiment({ score: 50, signal: 'NEUTRAL' });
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
            const tfKeys = Object.keys(mtfData);
            if (tfKeys.length === 0) {
              setStatusMessage(payload.ai_summary || `Waiting for live OHLCV candles for ${symbol}...`);
              return;
            }
            setStatusMessage(null);

            setConfluenceAlerts(Array.isArray(payload.confluence_alerts) ? payload.confluence_alerts : []);
            setAiSummary(typeof payload.ai_summary === 'string' ? payload.ai_summary : '');
            setWinRates(payload.win_rates && typeof payload.win_rates === 'object' ? payload.win_rates : {});

            if (typeof payload.current_price === 'number' && Number.isFinite(payload.current_price) && payload.current_price > 0) {
              setCurrentPrice(payload.current_price);
            } else if (
              payload.trade_setup &&
              typeof payload.trade_setup.current_price === 'number' &&
              Number.isFinite(payload.trade_setup.current_price) &&
              payload.trade_setup.current_price > 0
            ) {
              setCurrentPrice(payload.trade_setup.current_price);
            }

            setTopPerformers(Array.isArray(payload.top_performers) ? payload.top_performers : []);
            setMtfSummary(payload.mtf_summary && typeof payload.mtf_summary === 'object' ? payload.mtf_summary : null);
            setRegime(payload.regime && typeof payload.regime === 'object' ? payload.regime : null);
            setTradeSetup(
              payload.trade_setup &&
              typeof payload.trade_setup === 'object' &&
              typeof payload.trade_setup.current_price === 'number' &&
              payload.trade_setup.current_price > 0
                ? payload.trade_setup
                : null
            );
            setAiBriefing(payload.ai_briefing && typeof payload.ai_briefing === 'object' ? payload.ai_briefing : null);

            const fallbackTf = mtfData['15m'] ? '15m' : tfKeys[0];

            // Build unified MTF array
            const updatedIndicators = TECHNICAL_INDICATORS.map((config) => {
              const mtfRecord: Record<string, { value: string | number; signal: SignalType }> = {};
              let defaultVal: string | number = '-';
              let defaultSig: SignalType = 'NEUTRAL';

              tfKeys.forEach((tf) => {
                const tfArray = mtfData[tf];
                const backendData = Array.isArray(tfArray)
                  ? tfArray.find((d: { id?: string }) => d.id === config.id)
                  : undefined;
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
                mtf: mtfRecord,
              };
            });
            setIndicators(updatedIndicators);
          }
        } catch (e) {
          console.error('Error parsing indicator stream data', e);
        }
      };

      ws.onerror = (error) => {
        console.error('Indicator WebSocket Error', error);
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

  // Calculate Overall Sentiment (prefers backend mtfSummary weighted score when available)
  useEffect(() => {
    if (mtfSummary && typeof mtfSummary.overall_weighted_score === 'number') {
      setOverallSentiment({
        score: mtfSummary.overall_weighted_score,
        signal: mtfSummary.overall_signal || determineSignal(mtfSummary.overall_weighted_score),
      });
      return;
    }

    if (indicators.length === 0) return;

    let totalScore = 0;
    let totalWeight = 0;

    indicators.forEach((ind) => {
      let scoreVal = 50;
      switch (ind.signal) {
        case 'STRONG_BUY':
          scoreVal = 100;
          break;
        case 'BUY':
          scoreVal = 75;
          break;
        case 'NEUTRAL':
          scoreVal = 50;
          break;
        case 'SELL':
          scoreVal = 25;
          break;
        case 'STRONG_SELL':
          scoreVal = 0;
          break;
      }
      totalScore += scoreVal * ind.weight;
      totalWeight += ind.weight;
    });

    const finalScore = totalWeight > 0 ? totalScore / totalWeight : 50;

    setOverallSentiment({
      score: finalScore,
      signal: determineSignal(finalScore),
    });
  }, [indicators, mtfSummary]);

  const updateConfig = useCallback(
    (id: string, config: any) => {
      if (wsRef && wsRef.readyState === WebSocket.OPEN) {
        wsRef.send(JSON.stringify({ type: 'update_config', id, config }));
      } else {
        console.warn('WebSocket not connected. Cannot update config.');
      }
    },
    [wsRef]
  );

  return {
    indicators,
    overallSentiment,
    confluenceAlerts,
    aiSummary,
    aiBriefing,
    winRates,
    topPerformers,
    mtfSummary,
    regime,
    tradeSetup,
    currentPrice,
    updateConfig,
    statusMessage,
  };
};

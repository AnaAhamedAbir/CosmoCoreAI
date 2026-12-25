import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Bell,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  Search,
  Send,
  X,
} from 'lucide-react';
import Button from '@/components/common/Button';
import CoinLogo from '@/components/common/CoinLogo';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import {
  extractApiError,
  formatLivePrice,
  sentinelService,
} from '@/services/sentinelService';
import type {
  ChannelCapabilities,
  LiveTicker,
  SentinelAlert,
  SentinelAlertCreatePayload,
  SentinelAlertUpdatePayload,
  SentinelChannel,
  SentinelFrequency,
  SentinelMarket,
  SentinelQuota,
  SentinelTimeframe,
  SentinelTriggerType,
  SymbolCatalogItem,
} from '@/types/sentinel';

interface SentinelAlertModalProps {
  mode: 'create' | 'edit';
  editingAlert?: SentinelAlert | null;
  initialSymbol?: string;
  initialMarket?: SentinelMarket;
  liveTickers: Record<string, LiveTicker>;
  channels: ChannelCapabilities;
  quota: SentinelQuota;
  onCreate: (payload: SentinelAlertCreatePayload) => Promise<void>;
  onUpdate: (alertId: number, payload: SentinelAlertUpdatePayload) => Promise<void>;
  onOpenTelegramSettings: () => void;
  onClose: () => void;
}

const INDICATOR_TYPES: Set<SentinelTriggerType> = new Set([
  'rsi_above',
  'rsi_below',
  'sma_cross_up',
  'sma_cross_down',
  'volume_spike',
]);

const TRIGGER_OPTIONS: Array<{
  value: SentinelTriggerType;
  label: string;
  group: 'Price & 24h Momentum' | 'Closed-Candle Indicators (Pro)';
  isIndicator?: boolean;
}> = [
  { value: 'price_above', label: 'Price crosses above', group: 'Price & 24h Momentum' },
  { value: 'price_below', label: 'Price crosses below', group: 'Price & 24h Momentum' },
  { value: 'change_24h_above', label: '24h change rises above (%)', group: 'Price & 24h Momentum' },
  { value: 'change_24h_below', label: '24h change drops below (%)', group: 'Price & 24h Momentum' },
  { value: 'rsi_below', label: 'RSI crosses below (Oversold)', group: 'Closed-Candle Indicators (Pro)', isIndicator: true },
  { value: 'rsi_above', label: 'RSI crosses above (Overbought)', group: 'Closed-Candle Indicators (Pro)', isIndicator: true },
  { value: 'sma_cross_up', label: 'SMA Golden Cross (Fast > Slow)', group: 'Closed-Candle Indicators (Pro)', isIndicator: true },
  { value: 'sma_cross_down', label: 'SMA Death Cross (Fast < Slow)', group: 'Closed-Candle Indicators (Pro)', isIndicator: true },
  { value: 'volume_spike', label: 'Volume Spike (x Average)', group: 'Closed-Candle Indicators (Pro)', isIndicator: true },
];

const TIMEFRAMES: SentinelTimeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];

const SentinelAlertModal: React.FC<SentinelAlertModalProps> = ({
  mode,
  editingAlert,
  initialSymbol,
  initialMarket = 'spot',
  liveTickers,
  channels,
  quota,
  onCreate,
  onUpdate,
  onOpenTelegramSettings,
  onClose,
}) => {
  const { isPhoneMobileUI } = useDeviceProfile();
  const isEdit = mode === 'edit' && Boolean(editingAlert);

  const [market, setMarket] = useState<SentinelMarket>(
    editingAlert?.market || initialMarket
  );
  const [symbol, setSymbol] = useState<string>(
    editingAlert?.symbol || initialSymbol || ''
  );
  const [symbolSearch, setSymbolSearch] = useState<string>('');
  const [symbolOptions, setSymbolOptions] = useState<SymbolCatalogItem[]>([]);
  const [loadingSymbols, setLoadingSymbols] = useState(false);
  const [showSymbolPicker, setShowSymbolPicker] = useState(!isEdit && !initialSymbol);

  const [triggerType, setTriggerType] = useState<SentinelTriggerType>(
    editingAlert?.trigger_type || 'price_above'
  );
  const [threshold, setThreshold] = useState<string>(() => {
    const t = editingAlert?.params?.threshold;
    return t !== undefined && t !== null ? String(t) : '';
  });
  const [timeframe, setTimeframe] = useState<SentinelTimeframe>(
    (editingAlert?.params?.timeframe as SentinelTimeframe) || '15m'
  );
  const [rsiPeriod, setRsiPeriod] = useState<string>(
    String(editingAlert?.params?.period ?? 14)
  );
  const [smaFast, setSmaFast] = useState<string>(
    String(editingAlert?.params?.fast ?? 50)
  );
  const [smaSlow, setSmaSlow] = useState<string>(
    String(editingAlert?.params?.slow ?? 200)
  );
  const [volMultiplier, setVolMultiplier] = useState<string>(
    String(editingAlert?.params?.multiplier ?? 2.0)
  );
  const [volLookback, setVolLookback] = useState<string>(
    String(editingAlert?.params?.lookback ?? 20)
  );

  const [frequency, setFrequency] = useState<SentinelFrequency>(
    editingAlert?.frequency || 'once'
  );
  const [cooldownMinutes, setCooldownMinutes] = useState<string>(
    String(editingAlert?.cooldown_minutes ?? 15)
  );
  const [selectedChannels, setSelectedChannels] = useState<SentinelChannel[]>(() => {
    if (editingAlert?.channels?.length) return editingAlert.channels;
    const defaults: SentinelChannel[] = ['in_app'];
    if (channels.telegram_enabled) defaults.push('telegram');
    return defaults;
  });
  const [note, setNote] = useState<string>(editingAlert?.note || '');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fetchedPrice, setFetchedPrice] = useState<number | null>(null);

  // Search live Binance symbols when creating
  useEffect(() => {
    if (isEdit) return;
    let active = true;
    const timer = setTimeout(async () => {
      setLoadingSymbols(true);
      try {
        const list = await sentinelService.searchSymbols(symbolSearch, market, 20);
        if (active) setSymbolOptions(list);
      } catch {
        if (active) setSymbolOptions([]);
      } finally {
        if (active) setLoadingSymbols(false);
      }
    }, 160);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [symbolSearch, market, isEdit]);

  // Resolve current live price for the selected symbol
  const liveTicker = useMemo(() => {
    if (!symbol) return null;
    return liveTickers[`${market}:${symbol}`] || null;
  }, [liveTickers, market, symbol]);

  useEffect(() => {
    if (!symbol) {
      setFetchedPrice(null);
      return;
    }
    if (liveTicker?.price) {
      setFetchedPrice(liveTicker.price);
      return;
    }
    let active = true;
    sentinelService
      .getTickers(market, [symbol])
      .then((res) => {
        if (active && res[symbol]?.price) {
          setFetchedPrice(res[symbol].price);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [symbol, market, liveTicker?.price]);

  const currentPrice = liveTicker?.price ?? fetchedPrice ?? editingAlert?.live_price ?? null;

  const isIndicatorRule = INDICATOR_TYPES.has(triggerType);
  const indicatorLocked = isIndicatorRule && !quota.indicator_sentinels_enabled;

  const handleToggleChannel = (ch: SentinelChannel) => {
    setSelectedChannels((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]
    );
  };

  const applyPriceOffset = (pct: number) => {
    if (!currentPrice || currentPrice <= 0) return;
    const target = currentPrice * (1 + pct / 100);
    const decimals = target >= 1000 ? 2 : target >= 1 ? 4 : 6;
    setThreshold(target.toFixed(decimals));
    setTriggerType(pct >= 0 ? 'price_above' : 'price_below');
  };

  const buildParams = (): Record<string, any> => {
    switch (triggerType) {
      case 'price_above':
      case 'price_below':
        return { threshold: parseFloat(threshold) };
      case 'change_24h_above':
      case 'change_24h_below':
        return { threshold: parseFloat(threshold) };
      case 'rsi_above':
      case 'rsi_below':
        return {
          threshold: parseFloat(threshold || (triggerType === 'rsi_above' ? '70' : '30')),
          period: parseInt(rsiPeriod || '14', 10),
          timeframe,
        };
      case 'sma_cross_up':
      case 'sma_cross_down':
        return {
          fast: parseInt(smaFast || '50', 10),
          slow: parseInt(smaSlow || '200', 10),
          timeframe,
        };
      case 'volume_spike':
        return {
          multiplier: parseFloat(volMultiplier || '2.0'),
          lookback: parseInt(volLookback || '20', 10),
          timeframe,
        };
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!symbol) {
      setFormError('Please select a live Binance symbol.');
      return;
    }
    if (indicatorLocked) {
      setFormError('Indicator Sentinels require a Pro or Enterprise plan.');
      return;
    }
    if (selectedChannels.length === 0) {
      setFormError('Select at least one notification delivery channel.');
      return;
    }
    if ((triggerType === 'price_above' || triggerType === 'price_below') && (!threshold || parseFloat(threshold) <= 0)) {
      setFormError('Enter a valid positive target price.');
      return;
    }
    if ((triggerType === 'change_24h_above' || triggerType === 'change_24h_below') && (threshold === '' || Number.isNaN(parseFloat(threshold)))) {
      setFormError('Enter a valid 24h percentage change threshold.');
      return;
    }

    const params = buildParams();
    const cooldown = Math.max(1, Math.min(1440, parseInt(cooldownMinutes || '15', 10) || 15));

    setSubmitting(true);
    try {
      if (isEdit && editingAlert) {
        await onUpdate(editingAlert.id, {
          trigger_type: triggerType,
          params,
          frequency,
          cooldown_minutes: cooldown,
          channels: selectedChannels,
          note: note.trim() || null,
        });
      } else {
        await onCreate({
          symbol,
          market,
          exchange: 'binance',
          trigger_type: triggerType,
          params,
          frequency,
          cooldown_minutes: cooldown,
          channels: selectedChannels,
          note: note.trim() || null,
        });
      }
      onClose();
    } catch (err) {
      setFormError(extractApiError(err, 'Failed to save sentinel rule.'));
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full bg-gray-50 dark:bg-[#111111] border border-gray-200 dark:border-[#242424] rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-primary outline-none transition-all';

  const modalNode = (
    <div
      className={
        isPhoneMobileUI
          ? 'fixed inset-0 z-[99990] flex items-end justify-center cosmo-phone-glass-backdrop bg-slate-950/65'
          : 'fixed inset-0 bg-[#050505]/70 backdrop-blur-sm z-[70] flex items-center justify-center p-4 animate-modal-fade-in'
      }
      onClick={onClose}
    >
      <div
        className={
          isPhoneMobileUI
            ? 'w-full max-w-md bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet rounded-t-3xl shadow-2xl border-t border-x border-slate-200/80 dark:border-white/15 overflow-hidden max-h-[88dvh] flex flex-col pb-[env(safe-area-inset-bottom)]'
            : 'w-full max-w-xl bg-white dark:bg-[#0A0A0A] rounded-2xl shadow-2xl border border-gray-200 dark:border-[#1E1E1E] overflow-hidden max-h-[90vh] flex flex-col'
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`${isPhoneMobileUI ? 'px-4 py-3.5' : 'px-6 py-4'} border-b border-gray-100 dark:border-[#1A1A1A] flex items-center justify-between shrink-0`}>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {isEdit ? 'Edit Sentinel Rule' : 'Arm New 24/7 Sentinel'}
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Evaluated server-side against live Binance market feeds — even when your browser is closed.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-slate-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className={`${isPhoneMobileUI ? 'p-4 space-y-4' : 'p-6 space-y-5'} overflow-y-auto touch-pan-y`}>
          {formError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Asset & Market Selector */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                Market & Symbol
              </label>
              {currentPrice !== null && (
                <span className="text-xs font-mono text-gray-500 dark:text-gray-400">
                  Live:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {formatLivePrice(currentPrice)}
                  </strong>
                </span>
              )}
            </div>

            {isEdit ? (
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 dark:bg-[#111] border border-gray-200 dark:border-[#222]">
                <div className="flex items-center gap-2.5">
                  <CoinLogo symbol={editingAlert?.display_symbol || symbol} className="w-7 h-7" />
                  <span className="font-bold text-sm text-slate-900 dark:text-white">
                    {editingAlert?.display_symbol || symbol}
                  </span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-brand-primary/10 text-brand-primary">
                    {market === 'futures' ? 'USD-M PERP' : 'SPOT'}
                  </span>
                </div>
                <span className="text-xs text-gray-400">Symbol locked on edit</span>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-[#141414] border border-gray-200 dark:border-[#222] shrink-0">
                    {(['spot', 'futures'] as SentinelMarket[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          if (m !== market) {
                            setMarket(m);
                            setSymbol('');
                            setFetchedPrice(null);
                          }
                          setShowSymbolPicker(true);
                        }}
                        className={`px-3 py-1.5 text-xs font-bold uppercase rounded-lg transition-all ${
                          market === m
                            ? 'bg-brand-primary text-white'
                            : 'text-gray-500 dark:text-gray-400'
                        }`}
                      >
                        {m === 'spot' ? 'Spot' : 'Perp'}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowSymbolPicker((v) => !v)}
                    className="flex-1 flex items-center justify-between px-3.5 py-2 rounded-xl bg-gray-50 dark:bg-[#111] border border-gray-200 dark:border-[#242424] text-sm text-left hover:border-brand-primary/50 transition-colors"
                  >
                    {symbol ? (
                      <span className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                        <CoinLogo symbol={symbol} className="w-5 h-5" />
                        {symbol}
                      </span>
                    ) : (
                      <span className="text-gray-400">Select Binance symbol...</span>
                    )}
                    <Search className="w-4 h-4 text-gray-400" />
                  </button>
                </div>

                {showSymbolPicker && (
                  <div className="rounded-xl border border-gray-200 dark:border-[#242424] bg-white dark:bg-[#0D0D0D] overflow-hidden">
                    <div className="p-2 border-b border-gray-100 dark:border-[#1B1B1B]">
                      <input
                        type="text"
                        value={symbolSearch}
                        onChange={(e) => setSymbolSearch(e.target.value)}
                        placeholder={`Search Binance ${market} symbols (e.g. BTC, SOL, ETH)...`}
                        className="w-full px-3 py-1.5 text-xs bg-gray-50 dark:bg-[#141414] rounded-lg border border-gray-200 dark:border-[#252525] text-slate-900 dark:text-white outline-none focus:ring-1 focus:ring-brand-primary"
                      />
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-gray-100 dark:divide-[#161616]">
                      {loadingSymbols ? (
                        <div className="py-5 flex items-center justify-center text-xs text-gray-400 gap-2">
                          <Loader2 className="w-4 h-4 animate-spin" /> Loading live pairs...
                        </div>
                      ) : symbolOptions.length === 0 ? (
                        <div className="py-5 text-center text-xs text-gray-400">
                          No matching active Binance {market} pairs found.
                        </div>
                      ) : (
                        symbolOptions.map((opt) => (
                          <button
                            key={`${opt.market}:${opt.symbol}`}
                            type="button"
                            onClick={() => {
                              setSymbol(opt.symbol);
                              setShowSymbolPicker(false);
                            }}
                            className={`w-full px-3.5 py-2 flex items-center justify-between text-xs hover:bg-gray-50 dark:hover:bg-white/5 transition-colors ${
                              symbol === opt.symbol ? 'bg-brand-primary/10' : ''
                            }`}
                          >
                            <span className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                              <CoinLogo symbol={opt.display_symbol} className="w-5 h-5" />
                              {opt.display_symbol}
                            </span>
                            <span className="font-mono text-gray-500 dark:text-gray-300">
                              {formatLivePrice(opt.price)}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Trigger Type */}
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
              Trigger Condition
            </label>
            <select
              value={triggerType}
              onChange={(e) => {
                const next = e.target.value as SentinelTriggerType;
                const prevWasPrice = triggerType === 'price_above' || triggerType === 'price_below';
                const nextIsPrice = next === 'price_above' || next === 'price_below';
                setTriggerType(next);
                if (next === 'rsi_above') setThreshold('70');
                else if (next === 'rsi_below') setThreshold('30');
                else if (next === 'change_24h_above') setThreshold('5');
                else if (next === 'change_24h_below') setThreshold('-5');
                else if (nextIsPrice && !prevWasPrice) setThreshold('');
              }}
              className={inputCls}
            >
              <optgroup label="Price & 24h Momentum (All Plans)">
                {TRIGGER_OPTIONS.filter((o) => !o.isIndicator).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Closed-Candle Technical Indicators (Pro)">
                {TRIGGER_OPTIONS.filter((o) => o.isIndicator).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label} {!quota.indicator_sentinels_enabled ? '(Pro)' : ''}
                  </option>
                ))}
              </optgroup>
            </select>

            {indicatorLocked && (
              <div className="mt-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 text-xs flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  Closed-candle RSI, SMA Cross, and Volume Spike Sentinels require a Pro or Enterprise plan.
                </span>
              </div>
            )}
          </div>

          {/* Condition Parameters */}
          <div className="p-4 rounded-xl bg-gray-50 dark:bg-[#111111] border border-gray-200 dark:border-[#202020] space-y-3">
            {(triggerType === 'price_above' || triggerType === 'price_below') && (
              <>
                <div className={`flex items-center justify-between ${isPhoneMobileUI ? 'flex-wrap gap-2' : ''}`}>
                  <label className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                    Target Price (USD)
                  </label>
                  {currentPrice !== null && (
                    <div className="flex items-center gap-1.5">
                      {[-5, -2, 2, 5].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => applyPriceOffset(pct)}
                          className="px-2 py-0.5 text-[11px] font-mono font-semibold rounded-md bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-[#2A2A2A] text-gray-600 dark:text-gray-300 hover:border-brand-primary hover:text-brand-primary transition-colors"
                        >
                          {pct > 0 ? `+${pct}%` : `${pct}%`}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 font-mono text-sm">
                    $
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    placeholder={currentPrice ? String(currentPrice) : 'Enter target price'}
                    required
                    className={`${inputCls} pl-8 font-mono`}
                  />
                </div>
              </>
            )}

            {(triggerType === 'change_24h_above' || triggerType === 'change_24h_below') && (
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
                  24h Change Threshold (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    placeholder={triggerType === 'change_24h_above' ? '5' : '-5'}
                    required
                    className={`${inputCls} pr-8 font-mono`}
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 font-mono text-sm">
                    %
                  </span>
                </div>
              </div>
            )}

            {(triggerType === 'rsi_above' || triggerType === 'rsi_below') && (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Timeframe
                  </label>
                  <select
                    value={timeframe}
                    onChange={(e) => setTimeframe(e.target.value as SentinelTimeframe)}
                    className={inputCls}
                  >
                    {TIMEFRAMES.map((tf) => (
                      <option key={tf} value={tf}>
                        {tf}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    RSI Period
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={rsiPeriod}
                    onChange={(e) => setRsiPeriod(e.target.value)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Level (1-99)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    step="0.5"
                    value={threshold}
                    onChange={(e) => setThreshold(e.target.value)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            )}

            {(triggerType === 'sma_cross_up' || triggerType === 'sma_cross_down') && (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Timeframe
                  </label>
                  <select
                    value={timeframe}
                    onChange={(e) => setTimeframe(e.target.value as SentinelTimeframe)}
                    className={inputCls}
                  >
                    {TIMEFRAMES.map((tf) => (
                      <option key={tf} value={tf}>
                        {tf}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Fast SMA
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={200}
                    value={smaFast}
                    onChange={(e) => setSmaFast(e.target.value)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Slow SMA
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={400}
                    value={smaSlow}
                    onChange={(e) => setSmaSlow(e.target.value)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            )}

            {triggerType === 'volume_spike' && (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Timeframe
                  </label>
                  <select
                    value={timeframe}
                    onChange={(e) => setTimeframe(e.target.value as SentinelTimeframe)}
                    className={inputCls}
                  >
                    {TIMEFRAMES.map((tf) => (
                      <option key={tf} value={tf}>
                        {tf}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Multiplier (x)
                  </label>
                  <input
                    type="number"
                    min={1.1}
                    max={50}
                    step="0.1"
                    value={volMultiplier}
                    onChange={(e) => setVolMultiplier(e.target.value)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                    Lookback Bars
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    value={volLookback}
                    onChange={(e) => setVolLookback(e.target.value)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Trigger Frequency & Cooldown */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                Trigger Behavior
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'once', label: 'Only Once' },
                    { id: 'rearm', label: 'Recurring' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFrequency(opt.id)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all ${
                      frequency === opt.id
                        ? 'bg-brand-primary/15 border-brand-primary text-brand-primary'
                        : 'border-gray-200 dark:border-[#242424] text-gray-500 hover:bg-gray-50 dark:hover:bg-white/5'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {frequency === 'rearm' && (
              <div>
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
                  Cooldown (Minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={cooldownMinutes}
                  onChange={(e) => setCooldownMinutes(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>
            )}
          </div>

          {/* Real Notification Delivery Channels */}
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-2">
              Delivery Channels
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* In-App */}
              <button
                type="button"
                onClick={() => handleToggleChannel('in_app')}
                className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                  selectedChannels.includes('in_app')
                    ? 'bg-brand-primary/10 border-brand-primary text-slate-900 dark:text-white'
                    : 'border-gray-200 dark:border-[#242424] text-gray-500 hover:bg-gray-50 dark:hover:bg-white/5'
                }`}
              >
                <Bell className="w-4 h-4 shrink-0 text-brand-primary" />
                <div className="min-w-0">
                  <p className="text-xs font-bold">In-App</p>
                  <p className="text-[10px] text-gray-400">Live Bell & Toast</p>
                </div>
              </button>

              {/* Telegram */}
              {channels.telegram_enabled ? (
                <button
                  type="button"
                  onClick={() => handleToggleChannel('telegram')}
                  className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                    selectedChannels.includes('telegram')
                      ? 'bg-sky-500/10 border-sky-500 text-slate-900 dark:text-white'
                      : 'border-gray-200 dark:border-[#242424] text-gray-500 hover:bg-gray-50 dark:hover:bg-white/5'
                  }`}
                >
                  <Send className="w-4 h-4 shrink-0 text-sky-500" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold">Telegram</p>
                    <p className="text-[10px] text-emerald-500 font-medium">Connected</p>
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenTelegramSettings}
                  className="p-3 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 text-left hover:bg-amber-500/10 transition-colors flex items-center gap-2.5"
                >
                  <Send className="w-4 h-4 shrink-0 text-amber-500" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                      Telegram <ExternalLink className="w-3 h-3" />
                    </p>
                    <p className="text-[10px] text-gray-400">Connect in Settings</p>
                  </div>
                </button>
              )}

              {/* Email */}
              <button
                type="button"
                disabled={!channels.email_configured}
                onClick={() => handleToggleChannel('email')}
                className={`p-3 rounded-xl border text-left transition-all flex items-center gap-2.5 ${
                  !channels.email_configured
                    ? 'border-gray-200 dark:border-[#1D1D1D] opacity-50 cursor-not-allowed text-gray-400'
                    : selectedChannels.includes('email')
                    ? 'bg-emerald-500/10 border-emerald-500 text-slate-900 dark:text-white'
                    : 'border-gray-200 dark:border-[#242424] text-gray-500 hover:bg-gray-50 dark:hover:bg-white/5'
                }`}
              >
                <Mail className="w-4 h-4 shrink-0 text-emerald-500" />
                <div className="min-w-0">
                  <p className="text-xs font-bold">Email</p>
                  <p className="text-[10px] text-gray-400">
                    {channels.email_configured ? 'SMTP Ready' : 'SMTP Not Set'}
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Trader Note */}
          <div>
            <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider mb-1.5">
              Execution Note (Optional)
            </label>
            <input
              type="text"
              maxLength={280}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Check 15m orderflow absorption before entry"
              className={inputCls}
            />
          </div>

          <div className="pt-2 flex justify-end gap-3">
            <Button type="button" variant="secondary" onClick={onClose} className="rounded-xl">
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting || indicatorLocked}
              className="rounded-xl shadow-lg shadow-brand-primary/20 flex items-center gap-2"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isEdit ? 'Save Changes' : 'Arm Sentinel'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );

  if (isPhoneMobileUI && typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};

export default SentinelAlertModal;

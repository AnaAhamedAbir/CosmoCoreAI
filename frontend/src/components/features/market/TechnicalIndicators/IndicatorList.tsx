import React, { useMemo, useState, useCallback, useEffect } from 'react';
import toast from 'react-hot-toast';
import { Eye, EyeOff, LineChart, Lock, Search, Settings, Star, X } from 'lucide-react';
import { IndicatorData } from './useTechnicalIndicators';
import { IndicatorCategory, SignalType } from './indicatorConfig';
import { IndicatorSettingsModal } from './IndicatorSettingsModal';

interface Props {
  indicators: IndicatorData[];
  winRates?: Record<string, number>;
  onSaveConfig: (id: string, config: any) => void;
  onPlotIndicator?: (indicatorId: string) => void;
  isPro: boolean;
}

type SignalFilter = 'All' | 'Strong' | 'Buy' | 'Sell';
type CategoryFilter = 'All' | IndicatorCategory;

const FAVORITES_STORAGE_KEY = 'cosmo_ta_favorite_indicators_v1';

const PLOTTABLE_INDICATORS = new Set<string>([
  'ema5',
  'ema10',
  'ema20',
  'ema50',
  'ema100',
  'ema200',
  'bb',
  'rsi',
  'macd',
  'ichimoku',
  'supertrend',
  'vwap',
  'fib',
  'ict_po3',
]);

const FREE_UNLOCKED_TFS = new Set<string>(['15m', '1h']);
const TIMEFRAME_KEYS = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;
const TIMEFRAME_LABELS = ['1m', '5m', '15m', '1H', '4H', '1D'] as const;

const CATEGORY_PILLS: CategoryFilter[] = [
  'All',
  'Oscillators',
  'Moving Averages',
  'Trend',
  'Momentum',
  'Volatility',
  'Volume',
  'Other',
];

const SIGNAL_FILTERS: SignalFilter[] = ['All', 'Strong', 'Buy', 'Sell'];

const CATEGORY_ORDER: IndicatorCategory[] = [
  'Oscillators',
  'Moving Averages',
  'Trend',
  'Momentum',
  'Volatility',
  'Volume',
  'Other',
];

const getSignalBadgeColor = (sig: string) => {
  switch (sig) {
    case 'STRONG_BUY':
      return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35';
    case 'BUY':
      return 'bg-emerald-500/10 text-emerald-400/90 border-emerald-500/20';
    case 'NEUTRAL':
      return 'bg-amber-500/10 text-amber-300/85 border-amber-500/20';
    case 'SELL':
      return 'bg-rose-500/10 text-rose-400/90 border-rose-500/20';
    case 'STRONG_SELL':
      return 'bg-rose-500/20 text-rose-300 border-rose-500/35';
    default:
      return 'bg-slate-500/10 text-slate-400 border-slate-500/20';
  }
};

const getSignalLabel = (sig: string) => {
  if (sig === 'STRONG_BUY') return 'STR BUY';
  if (sig === 'STRONG_SELL') return 'STR SELL';
  return sig;
};

const formatCellValue = (val: string | number | undefined): string => {
  if (val === undefined || val === null || val === '') return '-';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '-';
    const abs = Math.abs(val);
    if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
    if (abs >= 10_000) return `${(val / 1_000).toFixed(1)}k`;
    if (abs >= 100) return val.toFixed(1);
    if (abs >= 1) return val.toFixed(2);
    if (abs >= 0.001) return val.toFixed(4);
    if (abs === 0) return '0';
    return val.toPrecision(3);
  }
  return String(val);
};

const readStoredFavorites = (): string[] => {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

interface IndicatorRowProps {
  ind: IndicatorData;
  winRate?: number;
  isFavorite: boolean;
  showValues: boolean;
  isPro: boolean;
  onToggleFavorite: (id: string) => void;
  onOpenSettings: (id: string, name: string) => void;
  onPlotIndicator?: (indicatorId: string) => void;
}

const IndicatorRow = React.memo<IndicatorRowProps>(
  ({
    ind,
    winRate,
    isFavorite,
    showValues,
    isPro,
    onToggleFavorite,
    onOpenSettings,
    onPlotIndicator,
  }) => {
    const isPlottable = PLOTTABLE_INDICATORS.has(ind.id);

    const handleLockedCellClick = (tf: string) => {
      toast(`Upgrade to Pro to unlock ${tf.toUpperCase()} multi-timeframe signals`, { icon: '🔒' });
    };

    return (
      <div className="flex items-center gap-2 px-2 py-1.5 hover:bg-white/[0.04] rounded-lg transition-colors group">
        {/* Left: Pin + Indicator Name + Badges + Plot + Settings */}
        <div className="flex flex-col w-[188px] shrink-0 min-w-0">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => onToggleFavorite(ind.id)}
              className={`p-0.5 rounded transition-colors cursor-pointer shrink-0 ${
                isFavorite
                  ? 'text-amber-400 hover:text-amber-300'
                  : 'text-slate-600 hover:text-amber-400 opacity-70 group-hover:opacity-100'
              }`}
              title={isFavorite ? 'Unpin favorite' : 'Pin to favorites'}
            >
              <Star className={`w-3 h-3 ${isFavorite ? 'fill-amber-400' : ''}`} />
            </button>

            <span
              className="text-[12px] font-semibold text-slate-100 truncate"
              title={ind.name}
            >
              {ind.shortName}
            </span>

            {winRate !== undefined && (
              <span
                className="text-[9px] bg-teal-500/15 text-teal-300 border border-teal-500/25 px-1 py-0.2 rounded font-bold shrink-0"
                title="Historical Win Rate"
              >
                {winRate}%
              </span>
            )}

            <div className="flex items-center gap-0.5 ml-auto shrink-0">
              {isPlottable && onPlotIndicator && (
                <button
                  type="button"
                  onClick={() => onPlotIndicator(ind.id)}
                  className="p-1 rounded bg-teal-500/10 hover:bg-teal-500/25 border border-teal-500/25 text-teal-300 hover:text-teal-200 transition-all cursor-pointer"
                  title={`Plot ${ind.shortName} on Chart`}
                >
                  <LineChart className="w-3 h-3" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenSettings(ind.id, ind.name)}
                className="p-1 rounded opacity-0 group-hover:opacity-100 text-slate-400 hover:text-teal-300 hover:bg-white/10 transition-all cursor-pointer"
                title={`Configure ${ind.name}`}
              >
                <Settings className="w-3 h-3" />
              </button>
            </div>
          </div>
          <span className="text-[9.5px] text-slate-500 group-hover:text-slate-400 transition-colors pl-4 truncate">
            {ind.defaultParams !== '-' ? ind.defaultParams : 'Default'}
          </span>
        </div>

        {/* Right: 6-Column MTF Heatmap Matrix */}
        <div className="flex-1 min-w-0 grid grid-cols-6 gap-1">
          {TIMEFRAME_KEYS.map((tf) => {
            const isLocked = !isPro && !FREE_UNLOCKED_TFS.has(tf);
            const tfData = ind.mtf ? ind.mtf[tf] : null;
            const sig = tfData ? tfData.signal : 'NEUTRAL';
            const rawVal = tfData ? tfData.value : '-';
            const formattedVal = formatCellValue(rawVal);

            if (isLocked) {
              return (
                <button
                  key={tf}
                  type="button"
                  onClick={() => handleLockedCellClick(tf)}
                  title={`Pro timeframe (${tf.toUpperCase()}) — Upgrade to unlock`}
                  className="flex flex-col items-center justify-center py-1 px-0.5 rounded border border-white/[0.07] bg-slate-800/50 text-slate-500 hover:border-amber-400/35 hover:text-amber-300 transition-colors cursor-pointer relative overflow-hidden"
                >
                  <span className="text-[9px] font-bold blur-[3px] select-none opacity-45 pointer-events-none">
                    BUY
                  </span>
                  <Lock className="w-2.5 h-2.5 absolute text-amber-400/80" />
                </button>
              );
            }

            return (
              <div
                key={tf}
                className={`flex flex-col items-center justify-center py-1 px-0.5 rounded border min-w-0 ${getSignalBadgeColor(sig)}`}
                title={`${ind.shortName} (${tf.toUpperCase()}): ${sig} | Value: ${rawVal}`}
              >
                <span className="text-[9.5px] font-bold leading-tight truncate max-w-full">
                  {getSignalLabel(sig)}
                </span>
                {showValues && (
                  <span className="text-[8.5px] font-mono opacity-80 leading-tight truncate max-w-full mt-0.5">
                    {formattedVal}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }
);

IndicatorRow.displayName = 'IndicatorRow';

export const IndicatorList: React.FC<Props> = ({
  indicators,
  winRates = {},
  onSaveConfig,
  onPlotIndicator,
  isPro,
}) => {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedInd, setSelectedInd] = useState({ id: '', name: '' });
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('All');
  const [signalFilter, setSignalFilter] = useState<SignalFilter>('All');
  const [showValues, setShowValues] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(() => readStoredFavorites());

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
    } catch {
      // ignore storage quota errors
    }
  }, [favorites]);

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);

  const handleToggleFavorite = useCallback((id: string) => {
    setFavorites((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleOpenSettings = useCallback((id: string, name: string) => {
    setSelectedInd({ id, name });
    setSettingsOpen(true);
  }, []);

  const handleSaveSettings = useCallback(
    (config: any) => {
      onSaveConfig(selectedInd.id, config);
    },
    [onSaveConfig, selectedInd.id]
  );

  // Determine whether an indicator matches the active signal filter using accessible timeframes
  const matchesSignalFilter = useCallback(
    (ind: IndicatorData, filter: SignalFilter): boolean => {
      if (filter === 'All') return true;

      const visibleTfs = isPro ? TIMEFRAME_KEYS : (['15m', '1h'] as const);
      const signals: SignalType[] = visibleTfs
        .map((tf) => ind.mtf?.[tf]?.signal)
        .filter((s): s is SignalType => Boolean(s));

      if (signals.length === 0) {
        signals.push(ind.signal);
      }

      if (filter === 'Strong') {
        return signals.some((s) => s === 'STRONG_BUY' || s === 'STRONG_SELL');
      }

      const buyCount = signals.filter((s) => s === 'BUY' || s === 'STRONG_BUY').length;
      const sellCount = signals.filter((s) => s === 'SELL' || s === 'STRONG_SELL').length;

      if (filter === 'Buy') {
        return buyCount > 0 && buyCount >= sellCount;
      }
      if (filter === 'Sell') {
        return sellCount > 0 && sellCount >= buyCount;
      }
      return true;
    },
    [isPro]
  );

  const filteredIndicators = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return indicators.filter((ind) => {
      if (activeCategory !== 'All' && ind.category !== activeCategory) return false;
      if (
        q &&
        !ind.name.toLowerCase().includes(q) &&
        !ind.shortName.toLowerCase().includes(q) &&
        !ind.id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return matchesSignalFilter(ind, signalFilter);
    });
  }, [indicators, searchQuery, activeCategory, signalFilter, matchesSignalFilter]);

  const { pinnedIndicators, grouped } = useMemo(() => {
    const pinned: IndicatorData[] = [];
    const groups: Record<string, IndicatorData[]> = {};

    filteredIndicators.forEach((ind) => {
      if (favoriteSet.has(ind.id)) {
        pinned.push(ind);
      } else {
        if (!groups[ind.category]) groups[ind.category] = [];
        groups[ind.category].push(ind);
      }
    });

    return { pinnedIndicators: pinned, grouped: groups };
  }, [filteredIndicators, favoriteSet]);

  return (
    <div className="flex flex-col gap-3 pb-4">
      {/* Pro UI/UX Toolbar */}
      <div className="rounded-xl bg-slate-900/65 border border-white/10 p-2.5 space-y-2">
        {/* Top Row: Search + Signal Filter Pills + Show Values Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search RSI, EMA, VWAP..."
              className="w-full pl-8 pr-7 py-1.5 text-[11.5px] rounded-lg bg-slate-950/80 border border-white/10 text-slate-100 placeholder:text-slate-500 outline-none focus:border-teal-400/60 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                title="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Signal Filter Pills */}
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-950/70 border border-white/10">
            {SIGNAL_FILTERS.map((sf) => {
              const active = signalFilter === sf;
              const activeClass =
                sf === 'Buy'
                  ? 'bg-emerald-600 text-white'
                  : sf === 'Sell'
                    ? 'bg-rose-600 text-white'
                    : sf === 'Strong'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-teal-600 text-white';
              return (
                <button
                  key={sf}
                  type="button"
                  onClick={() => setSignalFilter(sf)}
                  className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                    active ? activeClass : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                  }`}
                >
                  {sf}
                </button>
              );
            })}
          </div>

          {/* Show Values Toggle */}
          <button
            type="button"
            onClick={() => setShowValues((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold border transition-all cursor-pointer shrink-0 ${
              showValues
                ? 'bg-teal-500/20 border-teal-400/50 text-teal-300'
                : 'bg-slate-950/70 border-white/10 text-slate-400 hover:text-slate-200'
            }`}
            title="Show raw numeric values beneath each signal cell"
          >
            {showValues ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
            Values
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 custom-scrollbar">
          {CATEGORY_PILLS.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`px-2 py-1 rounded-md text-[10px] font-semibold whitespace-nowrap transition-colors cursor-pointer border ${
                  active
                    ? 'bg-teal-500/20 border-teal-400/45 text-teal-300'
                    : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Global Heatmap Header */}
      <div className="flex items-center gap-2 px-3 py-2 bg-slate-800/90 rounded-lg border border-white/10 sticky top-0 z-10 backdrop-blur-md">
        <div className="w-[188px] shrink-0 text-[10.5px] font-bold text-slate-300 uppercase tracking-wider flex items-center justify-between pr-1">
          <span>Indicator</span>
          <span className="text-[9.5px] font-mono text-slate-400">{filteredIndicators.length}</span>
        </div>
        <div className="flex-1 min-w-0 grid grid-cols-6 gap-1 text-center text-[10.5px] font-bold text-slate-300 uppercase">
          {TIMEFRAME_KEYS.map((tfKey, idx) => {
            const isLocked = !isPro && !FREE_UNLOCKED_TFS.has(tfKey);
            return (
              <div
                key={tfKey}
                className={`inline-flex items-center justify-center gap-0.5 ${
                  isLocked ? 'text-slate-500' : 'text-slate-300'
                }`}
              >
                <span>{TIMEFRAME_LABELS[idx]}</span>
                {isLocked && <Lock className="w-2.5 h-2.5 text-amber-400/80" />}
              </div>
            );
          })}
        </div>
      </div>

      {/* Pinned Favorites Section */}
      {pinnedIndicators.length > 0 && (
        <div className="flex flex-col bg-amber-500/[0.05] rounded-xl border border-amber-500/25 overflow-hidden">
          <div className="bg-amber-500/10 px-3 py-1.5 border-b border-amber-500/20 flex items-center justify-between">
            <h4 className="text-[11px] font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              Pinned Favorites
            </h4>
            <span className="text-[10px] font-mono text-amber-300/80">{pinnedIndicators.length}</span>
          </div>
          <div className="p-1.5 flex flex-col gap-y-0.5">
            {pinnedIndicators.map((ind) => (
              <IndicatorRow
                key={ind.id}
                ind={ind}
                winRate={winRates[ind.id]}
                isFavorite={true}
                showValues={showValues}
                isPro={isPro}
                onToggleFavorite={handleToggleFavorite}
                onOpenSettings={handleOpenSettings}
                onPlotIndicator={onPlotIndicator}
              />
            ))}
          </div>
        </div>
      )}

      {/* Categorized Sections */}
      {filteredIndicators.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-slate-900/40 py-8 text-center">
          <p className="text-xs text-slate-400">No indicators match your current search or filters.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setActiveCategory('All');
              setSignalFilter('All');
            }}
            className="mt-2 px-3 py-1 rounded-md bg-teal-500/20 border border-teal-500/35 text-[11px] font-bold text-teal-300 hover:bg-teal-500/30 cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        CATEGORY_ORDER.map((cat) => {
          const catIndicators = grouped[cat];
          if (!catIndicators || catIndicators.length === 0) return null;

          return (
            <div
              key={cat}
              className="flex flex-col bg-slate-800/40 rounded-xl border border-white/[0.08] overflow-hidden"
            >
              <div className="bg-slate-800/80 px-3 py-1.5 border-b border-white/[0.07] flex items-center justify-between">
                <h4 className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">{cat}</h4>
                <span className="text-[10px] font-mono text-slate-500">{catIndicators.length}</span>
              </div>
              <div className="p-1.5 flex flex-col gap-y-0.5">
                {catIndicators.map((ind) => (
                  <IndicatorRow
                    key={ind.id}
                    ind={ind}
                    winRate={winRates[ind.id]}
                    isFavorite={false}
                    showValues={showValues}
                    isPro={isPro}
                    onToggleFavorite={handleToggleFavorite}
                    onOpenSettings={handleOpenSettings}
                    onPlotIndicator={onPlotIndicator}
                  />
                ))}
              </div>
            </div>
          );
        })
      )}

      <IndicatorSettingsModal
        indicatorId={selectedInd.id}
        indicatorName={selectedInd.name}
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />
    </div>
  );
};

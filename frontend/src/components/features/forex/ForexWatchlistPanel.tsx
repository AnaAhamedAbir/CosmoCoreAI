import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Search,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import { formatExnessPrice } from '@/components/features/forex/ForexPriceAxisPrimitive';
import { ForexLiveTick, HmrPeriodItem } from '@/services/forexService';

type WatchlistFilter = 'all' | 'favorites' | 'majors' | 'metals' | 'crosses';

const MAJORS = new Set(['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'AUD/USD', 'USD/CAD', 'NZD/USD']);
const METALS_CRYPTO = new Set(['XAU/USD', 'XAG/USD', 'BTC/USD', 'ETH/USD']);
const FAV_KEY = 'cosmo_forex_fav_pairs_v1';

function loadSavedFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getAssetTag(pair: string): { label: string; cls: string } {
  const upper = pair.toUpperCase();
  if (upper.startsWith('XAU') || upper.startsWith('XAG')) {
    return { label: 'METAL', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' };
  }
  if (upper.startsWith('BTC') || upper.startsWith('ETH')) {
    return { label: 'CFD', cls: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30' };
  }
  if (MAJORS.has(upper)) {
    return { label: 'MAJOR', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25' };
  }
  return { label: 'CROSS', cls: 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-white/10' };
}

interface WatchlistCardProps {
  pair: string;
  tick: ForexLiveTick | null;
  isSelected: boolean;
  isFavorite: boolean;
  onSelect: (pair: string) => void;
  onToggleFavorite: (pair: string, e: React.MouseEvent) => void;
}

const WatchlistCard = React.memo<WatchlistCardProps>(
  ({ pair, tick, isSelected, isFavorite, onSelect, onToggleFavorite }) => {
    const tag = getAssetTag(pair);
    const flash = tick?.flashClass || '';

    return (
      <button
        type="button"
        onClick={() => onSelect(pair)}
        className={`group relative w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
          isSelected
            ? 'bg-amber-500/10 dark:bg-[#D4AF37]/15 border-amber-500/50 dark:border-[#D4AF37]/50 shadow-[inset_0_0_0_1px_rgba(212,175,55,0.18)]'
            : 'bg-slate-50 dark:bg-white/[0.025] border-slate-200 dark:border-white/[0.06] hover:bg-slate-100 dark:hover:bg-white/[0.05] hover:border-slate-300 dark:hover:border-white/15'
        } ${flash}`}
      >
        {isSelected && (
          <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-amber-600 dark:bg-[#D4AF37]" />
        )}

        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => onToggleFavorite(pair, e)}
              title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className="p-0.5 text-slate-400 dark:text-slate-500 hover:text-amber-600 dark:hover:text-[#D4AF37] shrink-0"
            >
              <Star className={`w-3 h-3 ${isFavorite ? 'fill-amber-500 text-amber-500 dark:fill-[#D4AF37] dark:text-[#D4AF37]' : ''}`} />
            </span>
            <span
              className={`text-xs font-mono font-bold truncate ${
                isSelected ? 'text-amber-800 dark:text-[#D4AF37]' : 'text-slate-900 dark:text-white'
              }`}
            >
              {pair}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className={`hidden sm:inline-block px-1 py-0.5 rounded border text-[8px] font-mono font-bold ${tag.cls}`}>
              {tag.label}
            </span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 tabular-nums">
              {tick ? `${tick.spread}p` : '—'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 mt-2 pt-1.5 border-t border-slate-200/80 dark:border-white/[0.06] text-[11px] font-mono tabular-nums">
          <div className="flex flex-col">
            <span className="text-[8px] uppercase tracking-wider text-slate-500">Bid</span>
            <span className="text-rose-600 dark:text-rose-400 font-semibold truncate">
              {tick ? formatExnessPrice(tick.bid, pair) : '—'}
            </span>
          </div>
          <div className="flex flex-col text-right">
            <span className="text-[8px] uppercase tracking-wider text-slate-500">Ask</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold truncate">
              {tick ? formatExnessPrice(tick.ask, pair) : '—'}
            </span>
          </div>
        </div>
      </button>
    );
  }
);

WatchlistCard.displayName = 'WatchlistCard';

interface ForexWatchlistPanelProps {
  broker: string;
  symbol: string;
  instruments: string[];
  corePairs: string[];
  ticksBySymbol: Record<string, ForexLiveTick>;
  currentTick: ForexLiveTick | null;
  hmrPeriods: HmrPeriodItem[];
  isSimulatedFeed: boolean;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  onSelectSymbol: (pair: string) => void;
  className?: string;
}

const ForexWatchlistPanelInner: React.FC<ForexWatchlistPanelProps> = ({
  broker,
  symbol,
  instruments,
  corePairs,
  ticksBySymbol,
  currentTick,
  hmrPeriods,
  isSimulatedFeed,
  isCollapsed = false,
  onToggleCollapse,
  onSelectSymbol,
  className = '',
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<WatchlistFilter>('all');
  const [favorites, setFavorites] = useState<string[]>(() => loadSavedFavorites());

  const toggleFavorite = (pair: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(pair) ? prev.filter((x) => x !== pair) : [pair, ...prev];
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const visibleSymbols = useMemo(() => {
    const allPool = Array.from(new Set([symbol, ...corePairs, ...instruments].filter(Boolean)));
    const normalized = search.trim().toUpperCase().replace(/[^A-Z0-9/]/g, '');
    const compact = normalized.replace('/', '');

    let filtered = allPool.filter((pair) => {
      const upper = pair.toUpperCase();
      if (filter === 'favorites' && !favorites.includes(pair)) return false;
      if (filter === 'majors' && !MAJORS.has(upper)) return false;
      if (filter === 'metals' && !METALS_CRYPTO.has(upper)) return false;
      if (filter === 'crosses' && (MAJORS.has(upper) || METALS_CRYPTO.has(upper))) return false;
      if (!normalized) return true;
      return upper.includes(normalized) || upper.replace('/', '').includes(compact);
    });

    if (!normalized && filter === 'all') {
      const prioritized: string[] = [];
      if (symbol && filtered.includes(symbol)) prioritized.push(symbol);
      for (const p of corePairs) {
        if (filtered.includes(p) && !prioritized.includes(p)) prioritized.push(p);
      }
      for (const p of filtered) {
        if (prioritized.length >= 16) break;
        if (!prioritized.includes(p)) prioritized.push(p);
      }
      filtered = prioritized;
    }

    return filtered.slice(0, 24);
  }, [corePairs, instruments, search, filter, favorites, symbol]);

  const filterTabs: [WatchlistFilter, string][] = [
    ['all', 'All'],
    ['favorites', `Favs (${favorites.length})`],
    ['majors', 'Majors'],
    ['metals', 'Gold/CFD'],
    ['crosses', 'Crosses'],
  ];

  // Collapsed compact bar (Mobile/Tablet)
  if (isCollapsed) {
    return (
      <aside className={`rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 px-3 py-2 shadow-sm dark:shadow-none ${className}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-lg bg-amber-500/15 dark:bg-[#D4AF37]/15 border border-amber-500/30 dark:border-[#D4AF37]/30 flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5 text-amber-700 dark:text-[#D4AF37]" />
            </div>
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-900 dark:text-white truncate">
              Market Watchlist
            </span>
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
              ({instruments.length} pairs)
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-bold tabular-nums">
              {currentTick ? `${currentTick.spread}p` : ''}
            </span>
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title="Show Market Watchlist"
                aria-label="Show Market Watchlist"
                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-amber-500/15 dark:hover:bg-[#D4AF37]/20 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-[#D4AF37] flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside className={`flex flex-col gap-3 min-h-0 ${className}`}>
      <div className="flex-1 min-h-0 flex flex-col rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 p-3 shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.8)]">
        {/* Header with Small Arrow Collapse Button */}
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-amber-500/15 dark:bg-[#D4AF37]/15 border border-amber-500/30 dark:border-[#D4AF37]/30 flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5 text-amber-700 dark:text-[#D4AF37]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-900 dark:text-white truncate">
                Market Watchlist
              </h3>
              <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                {broker.toUpperCase()} · {instruments.length} Instruments
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`px-1.5 py-0.5 rounded-md border text-[9px] font-mono font-bold uppercase ${
                isSimulatedFeed
                  ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-700 dark:text-cyan-300'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {isSimulatedFeed ? 'SYNC' : 'LIVE'}
            </span>
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title="Hide Market Watchlist"
                aria-label="Hide Market Watchlist"
                className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-amber-500/15 dark:hover:bg-[#D4AF37]/20 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-[#D4AF37] flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronUp className="w-4 h-4 lg:hidden" />
                <ChevronLeft className="w-4 h-4 hidden lg:block" />
              </button>
            )}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative mb-2">
          <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${instruments.length} pairs (EURUSD, XAU)...`}
            className="w-full pl-8 pr-7 py-1.5 rounded-xl bg-slate-100 dark:bg-black/45 border border-slate-200 dark:border-white/10 text-[11px] font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-500 dark:focus:border-[#D4AF37]/60 outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              aria-label="Clear watchlist filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-1 mb-2.5 overflow-x-auto hide-scrollbar pb-0.5">
          {filterTabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
                filter === id
                  ? 'bg-amber-500 dark:bg-[#D4AF37] text-white dark:text-slate-950'
                  : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Responsive Quote Grid: 2 cols on mobile, 3 on small tablet, 1 col rail on lg+ desktop */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5 max-h-[340px] lg:max-h-full">
          {visibleSymbols.length === 0 ? (
            <div className="py-8 text-center text-[11px] font-mono text-slate-500">
              No matching instruments found
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-1 gap-1.5">
              {visibleSymbols.map((pair) => (
                <WatchlistCard
                  key={pair}
                  pair={pair}
                  tick={ticksBySymbol[pair] || null}
                  isSelected={pair === symbol}
                  isFavorite={favorites.includes(pair)}
                  onSelect={onSelectSymbol}
                  onToggleFavorite={toggleFavorite}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Spread & HMR Risk Guard Card */}
      <div
        className={`p-3 rounded-2xl border ${
          hmrPeriods.length > 0
            ? 'bg-amber-500/10 border-amber-500/35'
            : 'bg-white dark:bg-[#070b14] border-slate-200 dark:border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-amber-700 dark:text-amber-300">
            {hmrPeriods.length > 0 ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <span>Spread &amp; HMR Guard</span>
          </div>
          <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {currentTick ? `${currentTick.spread} pips` : 'Syncing...'}
          </span>
        </div>
        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
          {hmrPeriods.length > 0
            ? `${hmrPeriods.length} active High Margin Requirement window(s) detected on ${broker.toUpperCase()}.`
            : `Normal margin conditions on ${symbol}. Risk guard monitoring live spread spikes.`}
        </p>
      </div>
    </aside>
  );
};

export const ForexWatchlistPanel = React.memo(ForexWatchlistPanelInner);

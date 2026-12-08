import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Clock, Search, Star, X } from 'lucide-react';
import { formatExnessPrice } from '@/components/features/forex/ForexPriceAxisPrimitive';
import { ForexLiveTick } from '@/services/forexService';

interface ForexSymbolSelectorProps {
  broker: string;
  symbol: string;
  instruments: string[];
  ticksBySymbol: Record<string, ForexLiveTick>;
  onBrokerChange: (broker: string) => void;
  onSymbolChange: (symbol: string) => void;
}

type CategoryTab = 'all' | 'favorites' | 'majors' | 'metals' | 'crosses';

const BROKER_META: Record<string, { label: string; tag: string; dot: string }> = {
  exness: { label: 'Exness', tag: 'Trader API · Raw', dot: 'bg-[#D4AF37]' },
  oanda: { label: 'OANDA', tag: 'v20 REST · FX', dot: 'bg-emerald-400' },
};

const MAJORS = new Set(['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'AUD/USD', 'USD/CAD', 'NZD/USD']);
const METALS_CRYPTO = new Set(['XAU/USD', 'XAG/USD', 'BTC/USD', 'ETH/USD']);

const FAV_KEY = 'cosmo_forex_fav_pairs_v1';
const RECENT_KEY = 'cosmo_forex_recent_pairs_v1';

function loadSaved(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const ForexSymbolSelector: React.FC<ForexSymbolSelectorProps> = ({
  broker,
  symbol,
  instruments,
  ticksBySymbol,
  onBrokerChange,
  onSymbolChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [browsingBroker, setBrowsingBroker] = useState(broker);
  const [activeTab, setActiveTab] = useState<CategoryTab>('all');
  const [search, setSearch] = useState('');
  const [favorites, setFavorites] = useState<string[]>(() => loadSaved(FAV_KEY));
  const [recents, setRecents] = useState<string[]>(() => loadSaved(RECENT_KEY));
  const [pos, setPos] = useState({ top: 0, left: 0, width: 520 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setBrowsingBroker(broker);
  }, [broker]);

  useEffect(() => {
    if (!isOpen) return;
    const updatePos = () => {
      if (!triggerRef.current) return;
      const r = triggerRef.current.getBoundingClientRect();
      const w = Math.min(540, window.innerWidth - 16);
      setPos({
        top: r.bottom + 8,
        left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)),
        width: w,
      });
    };
    updatePos();
    requestAnimationFrame(() => searchRef.current?.focus());

    const onDown = (e: MouseEvent) => {
      if (
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', updatePos);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updatePos);
    };
  }, [isOpen]);

  const toggleFav = (sym: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(sym) ? prev.filter((x) => x !== sym) : [sym, ...prev];
      try {
        localStorage.setItem(FAV_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const selectPair = (targetBroker: string, targetSymbol: string) => {
    if (targetBroker !== broker) {
      onBrokerChange(targetBroker);
    }
    onSymbolChange(targetSymbol);
    setRecents((prev) => {
      const next = [targetSymbol, ...prev.filter((x) => x !== targetSymbol)].slice(0, 6);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
    setIsOpen(false);
  };

  const filteredPairs = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/[\s/_-]+/g, '');
    return instruments.filter((pair) => {
      if (activeTab === 'favorites' && !favorites.includes(pair)) return false;
      if (activeTab === 'majors' && !MAJORS.has(pair)) return false;
      if (activeTab === 'metals' && !METALS_CRYPTO.has(pair)) return false;
      if (activeTab === 'crosses' && (MAJORS.has(pair) || METALS_CRYPTO.has(pair))) return false;
      if (!q) return true;
      return pair.toLowerCase().replace(/[\s/_-]+/g, '').includes(q);
    });
  }, [instruments, activeTab, favorites, search]);

  const activeMeta = BROKER_META[broker.toLowerCase()] || BROKER_META.exness;

  return (
    <div className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border transition-all cursor-pointer ${
          isOpen
            ? 'bg-amber-50 dark:bg-[#0b1220] border-amber-500/60 dark:border-[#D4AF37]/60 shadow-[0_0_16px_rgba(212,175,55,0.18)]'
            : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 hover:border-amber-500/50 dark:hover:border-[#D4AF37]/40'
        }`}
      >
        <span className={`w-2 h-2 rounded-full ${activeMeta.dot}`} />
        <span className="text-[11px] font-mono font-bold uppercase text-amber-700 dark:text-[#D4AF37]">{activeMeta.label}</span>
        <span className="text-slate-400 dark:text-slate-600">/</span>
        <span className="text-xs font-mono font-black text-slate-900 dark:text-white">{symbol}</span>
        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
          FX
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 200000 }}
            className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/15 bg-white dark:bg-[#070b14] shadow-[0_28px_70px_-12px_rgba(0,0,0,0.35)] dark:shadow-[0_28px_70px_-12px_rgba(0,0,0,0.9)]"
          >
            <div className="h-[2px] w-full bg-gradient-to-r from-[#D4AF37] via-amber-400 to-emerald-400" />
            <div className="p-3 border-b border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-black/30 space-y-2">
              <div className="relative flex items-center bg-white dark:bg-[#0b101d] border border-slate-200 dark:border-white/10 focus-within:border-amber-500 dark:focus-within:border-[#D4AF37]/60 rounded-xl">
                <Search className="w-4 h-4 ml-3 text-slate-400 shrink-0" />
                <input
                  ref={searchRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Forex / Metals (e.g. eurusd, xauusd, gbpjpy)..."
                  className="w-full bg-transparent px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white outline-none placeholder-slate-400 dark:placeholder-slate-500"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="mr-2 p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                {(
                  [
                    ['all', 'All'],
                    ['favorites', `Watchlist (${favorites.length})`],
                    ['majors', 'Majors'],
                    ['metals', 'Metals / Crypto'],
                    ['crosses', 'Crosses'],
                  ] as [CategoryTab, string][]
                ).map(([tabId, label]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setActiveTab(tabId)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold cursor-pointer transition-colors ${
                      activeTab === tabId
                        ? 'bg-amber-500 dark:bg-[#D4AF37] text-white dark:text-slate-950'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-white/10 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {recents.length > 0 && !search && (
                <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-200 dark:border-white/5 overflow-x-auto">
                  <span className="flex items-center gap-1 text-[9px] font-mono text-slate-500 uppercase shrink-0">
                    <Clock className="w-3 h-3" /> Recent
                  </span>
                  {recents.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => selectPair(browsingBroker, r)}
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border cursor-pointer shrink-0 ${
                        r === symbol
                          ? 'bg-amber-500/15 dark:bg-[#D4AF37]/20 border-amber-500/50 dark:border-[#D4AF37]/50 text-amber-800 dark:text-[#D4AF37]'
                          : 'bg-white dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:border-amber-500/50 dark:hover:border-[#D4AF37]/40'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col sm:flex-row h-[320px] sm:h-[280px]">
              {/* Broker Rail: horizontal pills on mobile, left rail on sm+ */}
              <div className="sm:w-36 border-b sm:border-b-0 sm:border-r border-slate-200 dark:border-white/10 p-2 flex sm:flex-col gap-1.5 sm:space-y-1 bg-slate-50 dark:bg-black/25 shrink-0">
                <p className="hidden sm:block text-[9px] font-mono uppercase tracking-wider text-slate-500 px-2 py-1">Brokers</p>
                {Object.entries(BROKER_META).map(([id, meta]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setBrowsingBroker(id)}
                    className={`flex-1 sm:flex-none sm:w-full text-left px-2.5 py-1.5 sm:py-2 rounded-xl border transition-all cursor-pointer ${
                      browsingBroker === id
                        ? 'bg-amber-500/15 dark:bg-[#D4AF37]/15 border-amber-500/45 dark:border-[#D4AF37]/40 text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-white/5 sm:border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-white/5 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dot}`} />
                      <span className="text-xs font-bold">{meta.label}</span>
                    </div>
                    <p className="hidden sm:block text-[9px] font-mono text-slate-500 mt-0.5">{meta.tag}</p>
                  </button>
                ))}
              </div>

              {/* Right Pairs List */}
              <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-0.5 custom-scrollbar">
                {filteredPairs.map((pair) => {
                  const tick = ticksBySymbol[pair];
                  const isSelected = pair === symbol && browsingBroker === broker;
                  const fav = favorites.includes(pair);
                  return (
                    <button
                      key={pair}
                      type="button"
                      onClick={() => selectPair(browsingBroker, pair)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-amber-500/15 dark:bg-[#D4AF37]/15 border-amber-500/45 dark:border-[#D4AF37]/40'
                          : 'border-transparent hover:bg-slate-100 dark:hover:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          onClick={(e) => toggleFav(pair, e)}
                          className="p-0.5 text-slate-400 dark:text-slate-500 hover:text-amber-500 shrink-0"
                        >
                          <Star className={`w-3.5 h-3.5 ${fav ? 'fill-amber-400 text-amber-400' : ''}`} />
                        </span>
                        <span className="text-xs font-mono font-bold text-slate-900 dark:text-white truncate">{pair}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 text-amber-600 dark:text-[#D4AF37] shrink-0" />}
                      </div>
                      {tick ? (
                        <div className="flex items-center gap-2 sm:gap-3 text-[11px] font-mono tabular-nums shrink-0">
                          <span className="text-rose-600 dark:text-rose-400">{formatExnessPrice(tick.bid, pair)}</span>
                          <span className="text-emerald-600 dark:text-emerald-400">{formatExnessPrice(tick.ask, pair)}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-slate-300 text-[9px]">
                            {tick.spread}p
                          </span>
                        </div>
                      ) : (
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">FX</span>
                      )}
                    </button>
                  );
                })}
                {filteredPairs.length === 0 && (
                  <div className="text-center py-10 text-xs text-slate-500 font-mono">No matching pairs</div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

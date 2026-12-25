import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Plus, Search, X } from 'lucide-react';
import CoinLogo from '@/components/common/CoinLogo';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import {
  extractApiError,
  formatCompactVolume,
  formatLivePrice,
  sentinelService,
} from '@/services/sentinelService';
import type { SentinelMarket, SymbolCatalogItem } from '@/types/sentinel';

interface SymbolSearchModalProps {
  watchlistName: string;
  existingKeys: Set<string>; // `${market}:${symbol}`
  onAdd: (symbol: string, market: SentinelMarket) => Promise<void>;
  onClose: () => void;
}

const SymbolSearchModal: React.FC<SymbolSearchModalProps> = ({
  watchlistName,
  existingKeys,
  onAdd,
  onClose,
}) => {
  const { isPhoneMobileUI } = useDeviceProfile();
  const [market, setMarket] = useState<SentinelMarket>('spot');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SymbolCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const items = await sentinelService.searchSymbols(query, market, 35);
        if (active) setResults(items);
      } catch (err) {
        if (active) {
          setResults([]);
          setError(extractApiError(err, 'Unable to load live Binance symbol catalog.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 180);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, market]);

  const handleAdd = async (item: SymbolCatalogItem) => {
    const key = `${item.market}:${item.symbol}`;
    setAddingKey(key);
    try {
      await onAdd(item.symbol, item.market);
    } finally {
      setAddingKey(null);
    }
  };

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
            ? 'w-full max-w-md bg-white/95 dark:bg-[#070b14]/95 cosmo-phone-glass-sheet rounded-t-3xl shadow-2xl border-t border-x border-slate-200/80 dark:border-white/15 overflow-hidden flex flex-col max-h-[86dvh] pb-[env(safe-area-inset-bottom)]'
            : 'w-full max-w-xl bg-white dark:bg-[#0A0A0A] rounded-2xl shadow-2xl border border-gray-200 dark:border-[#1E1E1E] overflow-hidden flex flex-col max-h-[82vh]'
        }
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-gray-100 dark:border-[#1A1A1A] flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Add Live Symbol
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Target watchlist: <span className="font-semibold text-slate-700 dark:text-gray-200">{watchlistName}</span> · Real Binance catalog
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-slate-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-gray-100 dark:border-[#1A1A1A] flex flex-col sm:flex-row gap-3">
          <div className="inline-flex p-1 rounded-xl bg-gray-100 dark:bg-[#141414] border border-gray-200 dark:border-[#222] shrink-0">
            {(['spot', 'futures'] as SentinelMarket[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMarket(m)}
                className={`px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider rounded-lg transition-all ${
                  market === m
                    ? 'bg-brand-primary text-white shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {m === 'spot' ? 'Spot' : 'USD-M Perp'}
              </button>
            ))}
          </div>

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search BTC, ETH, SOL, PEPE..."
              autoFocus
              className="w-full pl-10 pr-4 py-2 text-sm bg-gray-50 dark:bg-[#121212] border border-gray-200 dark:border-[#222] rounded-xl text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-primary outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto touch-pan-y divide-y divide-gray-100 dark:divide-[#161616]">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-gray-400 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-brand-primary" />
              <span className="text-xs">Loading live Binance {market} markets...</span>
            </div>
          ) : error ? (
            <div className="py-10 px-6 text-center text-sm text-rose-500">{error}</div>
          ) : results.length === 0 ? (
            <div className="py-12 px-6 text-center text-sm text-gray-500 dark:text-gray-400">
              No active Binance {market} pairs matched &ldquo;{query}&rdquo;.
            </div>
          ) : (
            results.map((item) => {
              const key = `${item.market}:${item.symbol}`;
              const alreadyAdded = existingKeys.has(key);
              const isAdding = addingKey === key;
              const isPos = (item.change_percent_24h ?? 0) >= 0;

              return (
                <div
                  key={key}
                  className={`${isPhoneMobileUI ? 'px-3 py-2.5 gap-2' : 'px-4 py-3 gap-3'} flex items-center justify-between hover:bg-gray-50 dark:hover:bg-white/[0.02] transition-colors`}
                >
                  <div className={`flex items-center ${isPhoneMobileUI ? 'gap-2' : 'gap-3'} min-w-0`}>
                    <CoinLogo symbol={item.display_symbol} className="w-8 h-8 shrink-0" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {item.display_symbol}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-gray-100 dark:bg-white/5 text-gray-500 dark:text-gray-400 shrink-0">
                          {item.market === 'futures' ? 'PERP' : 'SPOT'}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 font-mono truncate">
                        24h Vol: {formatCompactVolume(item.quote_volume_24h)}
                      </p>
                    </div>
                  </div>

                  <div className={`flex items-center ${isPhoneMobileUI ? 'gap-2' : 'gap-4'} shrink-0`}>
                    <div className="text-right">
                      <p className="text-sm font-mono font-semibold text-slate-900 dark:text-white">
                        {formatLivePrice(item.price)}
                      </p>
                      {item.change_percent_24h !== null ? (
                        <p
                          className={`text-[11px] font-mono font-bold ${
                            isPos ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {isPos ? '+' : ''}
                          {item.change_percent_24h.toFixed(2)}%
                        </p>
                      ) : (
                        <p className="text-[11px] text-gray-400">—</p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={alreadyAdded || isAdding}
                      onClick={() => void handleAdd(item)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all ${
                        alreadyAdded
                          ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 cursor-default'
                          : 'bg-brand-primary text-white hover:bg-brand-primary-hover active:scale-95 disabled:opacity-60'
                      }`}
                    >
                      {isAdding ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : alreadyAdded ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> Added
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" /> Add
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );

  if (isPhoneMobileUI && typeof document !== 'undefined') {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};

export default SymbolSearchModal;

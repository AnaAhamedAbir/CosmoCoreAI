import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Clock } from 'lucide-react';

export const FOREX_TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'] as const;

interface TimeframeOptionMeta {
  value: string;
  label: string;
  group: 'minutes' | 'higher';
}

const TIMEFRAME_META: Record<string, TimeframeOptionMeta> = {
  '1m': { value: '1m', label: '1 Minute', group: 'minutes' },
  '5m': { value: '5m', label: '5 Minutes', group: 'minutes' },
  '15m': { value: '15m', label: '15 Minutes', group: 'minutes' },
  '30m': { value: '30m', label: '30 Minutes', group: 'minutes' },
  '1h': { value: '1h', label: '1 Hour', group: 'higher' },
  '4h': { value: '4h', label: '4 Hours', group: 'higher' },
  '1d': { value: '1d', label: '1 Day', group: 'higher' },
};

export interface ForexTimeframeSelectorProps {
  timeframe: string;
  onTimeframeChange: (timeframe: string) => void;
  timeframes?: readonly string[];
}

/**
 * Dropdown timeframe selector for the Forex Market Chart header,
 * styled to match ForexSymbolSelector and sit next to it before Bid/Ask.
 */
export const ForexTimeframeSelector: React.FC<ForexTimeframeSelectorProps> = ({
  timeframe,
  onTimeframeChange,
  timeframes = FOREX_TIMEFRAMES,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 224 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const updatePos = useCallback(() => {
    if (!triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    const width = Math.min(232, window.innerWidth - 16);
    const estimatedHeight = 320;
    const spaceBelow = window.innerHeight - r.bottom - 10;
    const top =
      spaceBelow < estimatedHeight && r.top > estimatedHeight
        ? Math.max(8, r.top - estimatedHeight - 8)
        : r.bottom + 8;

    setPos({
      top,
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      width,
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePos();

    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [isOpen, updatePos]);

  const options: TimeframeOptionMeta[] = timeframes.map(
    (tf) =>
      TIMEFRAME_META[tf] ?? {
        value: tf,
        label: tf,
        group: tf.endsWith('m') ? 'minutes' : 'higher',
      }
  );

  const minuteOptions = options.filter((opt) => opt.group === 'minutes');
  const higherOptions = options.filter((opt) => opt.group === 'higher');

  const handleSelect = (tf: string) => {
    onTimeframeChange(tf);
    setIsOpen(false);
  };

  const renderGroup = (title: string, items: TimeframeOptionMeta[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-0.5">
        <p className="px-2.5 pt-1 pb-0.5 text-[9px] font-mono uppercase tracking-wider text-slate-500">
          {title}
        </p>
        {items.map((opt) => {
          const isSelected = opt.value === timeframe;
          return (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => handleSelect(opt.value)}
              className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-left cursor-pointer transition-colors ${
                isSelected
                  ? 'bg-amber-500/15 dark:bg-[#D4AF37]/15 border-amber-500/45 dark:border-[#D4AF37]/40'
                  : 'border-transparent hover:bg-slate-100 dark:hover:bg-white/5'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-8 text-xs font-mono font-black ${
                    isSelected ? 'text-amber-700 dark:text-[#D4AF37]' : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {opt.value}
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  {opt.label}
                </span>
              </div>
              {isSelected && <Check className="w-3.5 h-3.5 text-amber-600 dark:text-[#D4AF37] shrink-0" />}
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div className="relative inline-block shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`Timeframe ${timeframe}`}
        title="Select Chart Timeframe"
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border transition-all cursor-pointer ${
          isOpen
            ? 'bg-amber-50 dark:bg-[#0b1220] border-amber-500/60 dark:border-[#D4AF37]/60 shadow-[0_0_16px_rgba(212,175,55,0.18)]'
            : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 hover:border-amber-500/50 dark:hover:border-[#D4AF37]/40'
        }`}
      >
        <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-[#D4AF37] shrink-0" />
        <span className="text-xs font-mono font-black text-slate-900 dark:text-white">{timeframe}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-500 dark:text-slate-400 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            role="listbox"
            aria-label="Forex Chart Timeframes"
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width, zIndex: 200000 }}
            className="rounded-2xl overflow-hidden border border-slate-200 dark:border-white/15 bg-white dark:bg-[#070b14] shadow-[0_28px_70px_-12px_rgba(0,0,0,0.35)] dark:shadow-[0_28px_70px_-12px_rgba(0,0,0,0.9)]"
          >
            <div className="h-[2px] w-full bg-gradient-to-r from-[#D4AF37] via-amber-400 to-emerald-400" />
            <div className="p-2 space-y-2">
              {renderGroup('Intraday · Minutes', minuteOptions)}
              {minuteOptions.length > 0 && higherOptions.length > 0 && (
                <div className="border-t border-slate-200 dark:border-white/10" />
              )}
              {renderGroup('Session · Hours / Daily', higherOptions)}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

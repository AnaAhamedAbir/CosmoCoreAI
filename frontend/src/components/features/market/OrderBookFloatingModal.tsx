import React from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Layers, X } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { MobileCenteredModal } from '@/components/features/market/orderflow/MobileWallHunterShell';

interface OrderBookFloatingModalProps {
  isOpen: boolean;
  onClose: () => void;
  symbol: string;
  children: React.ReactNode;
}

export const OrderBookFloatingModal: React.FC<OrderBookFloatingModalProps> = ({
  isOpen,
  onClose,
  symbol,
  children,
}) => {
  const { isThermalGuardActive, isPhoneMobileUI } = useDeviceProfile();
  const { modalContainerRef, handleStartDrag, containerStyle } = useFloatingModalDrag({
    isOpen,
    storageKey: 'cosmo_l2_orderbook_modal_pos_v1',
    defaultWidth: 360,
    defaultHeight: 730,
    maxCapHeight: 778,
    compactMaxCapHeight: 720,
    disabled: isPhoneMobileUI,
  });

  if (!isOpen || typeof document === 'undefined') return null;

  const modalBody = (
    <>
      {/* Draggable Header */}
      <div
        onMouseDown={isPhoneMobileUI ? undefined : handleStartDrag}
        onTouchStart={isPhoneMobileUI ? undefined : handleStartDrag}
        style={{ touchAction: isPhoneMobileUI ? 'auto' : 'none' }}
        className={`flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810] ${isPhoneMobileUI ? '' : 'cursor-grab active:cursor-grabbing'} select-none shrink-0`}
        title={isPhoneMobileUI ? undefined : 'Drag to move Order Book'}
      >
        <div className="flex items-center gap-1.5 pointer-events-none min-w-0">
          {!isPhoneMobileUI && (
            <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
          )}
          <Layers className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400 shrink-0" />
          <span className="text-[11px] font-semibold tracking-wide uppercase text-slate-900 dark:text-slate-100 truncate">
            L2 Order Book
          </span>
          <span className="text-[9.5px] font-mono tabular-nums font-semibold px-1.5 py-[2px] leading-none rounded bg-slate-200/80 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border border-slate-300/80 dark:border-white/[0.08] truncate max-w-[100px]">
            {symbol}
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="p-1.5 rounded-lg bg-white dark:bg-white/[0.05] hover:bg-rose-500/15 border border-slate-200 dark:border-white/[0.08] hover:border-rose-500/35 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer shrink-0"
          title="Close Level 2 Order Book"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Compact Scrollable Body */}
      <div
        style={{ touchAction: 'pan-y' }}
        className="flex-1 min-h-0 overflow-hidden bg-white dark:bg-[#090D16] flex flex-col"
      >
        {children}
      </div>
    </>
  );

  if (isPhoneMobileUI) {
    return (
      <MobileCenteredModal
        isOpen={isOpen}
        onClose={onClose}
        width="min(93vw, 396px)"
        height="68dvh"
        maxHeight="74dvh"
        accentGradientClass="from-cyan-400 via-sky-400 to-emerald-400"
        ariaLabel="L2 Order Book"
      >
        {modalBody}
      </MobileCenteredModal>
    );
  }

  return createPortal(
    <div
      ref={modalContainerRef}
      style={containerStyle}
      className={`cosmo-theme-modal fixed w-[360px] max-w-[calc(100vw-12px)] h-[730px] rounded-2xl border z-[99999] overflow-hidden transition-colors duration-200 select-none flex flex-col animate-cosmo-modal-fast ${
        isThermalGuardActive
          ? 'bg-white dark:bg-[#090D16] border-slate-200 dark:border-white/[0.11] shadow-[0_14px_36px_rgba(0,0,0,0.85)]'
          : 'bg-white/95 dark:bg-[#080C15]/95 dark:bg-gradient-to-b dark:from-[#111827]/90 dark:via-[#0a0f1a]/[0.97] dark:to-[#060911]/[0.99] border-slate-200 dark:border-white/[0.11] shadow-[0_20px_52px_-8px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.04),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl'
      }`}
    >
      {modalBody}
    </div>,
    document.body
  );
};


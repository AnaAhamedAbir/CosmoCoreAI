import React from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, X, Terminal } from 'lucide-react';
import { useFloatingModalDrag } from '@/hooks/useFloatingModalDrag';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { BotLogsTab } from './BotLogsTab';

interface BotLogsFloatingModalProps {
  isOpen: boolean;
  onClose: () => void;
  botId?: number | null;
}

export const BotLogsFloatingModal: React.FC<BotLogsFloatingModalProps> = ({
  isOpen,
  onClose,
  botId,
}) => {
  const { isThermalGuardActive, isPhoneMobileUI } = useDeviceProfile();
  const { modalContainerRef, handleStartDrag, containerStyle } = useFloatingModalDrag({
    isOpen,
    storageKey: 'cosmo_wallhunter_bot_logs_modal_pos_v1',
    defaultWidth: 640,
    defaultHeight: 460,
    maxCapHeight: 520,
  });

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <>
      {isPhoneMobileUI && (
        <div
          className="cosmo-phone-glass-backdrop fixed inset-0 bg-slate-950/60 z-[99998]"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <div
        ref={modalContainerRef}
        style={
          isPhoneMobileUI
            ? {
                left: 0,
                right: 0,
                bottom: 0,
                top: 'auto',
                transform: 'none',
                maxHeight: '78dvh',
                height: '72dvh',
              }
            : containerStyle
        }
        className={`cosmo-theme-modal fixed ${
          isPhoneMobileUI
            ? 'cosmo-phone-glass-sheet w-full max-w-full rounded-t-3xl rounded-b-none border-t border-x-0 border-b-0'
            : 'w-[640px] max-w-[calc(100vw-12px)] h-[460px] rounded-2xl border'
        } z-[99999] overflow-hidden transition-colors duration-200 select-none flex flex-col animate-cosmo-modal-fast ${
          isThermalGuardActive
            ? 'bg-white dark:bg-[#090D16] border-slate-200 dark:border-white/[0.11] shadow-[0_14px_36px_rgba(0,0,0,0.85)]'
            : 'bg-white/95 dark:bg-[#080C15]/95 dark:bg-gradient-to-b dark:from-[#111827]/90 dark:via-[#0a0f1a]/[0.97] dark:to-[#060911]/[0.99] border-slate-200 dark:border-white/[0.11] shadow-[0_20px_52px_-8px_rgba(0,0,0,0.9),0_0_0_1px_rgba(255,255,255,0.04),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl'
        }`}
      >
        {isPhoneMobileUI && (
          <div className="pt-2 pb-0.5 bg-slate-50 dark:bg-[#050810] flex justify-center shrink-0">
            <span className="w-10 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
          </div>
        )}
        {/* Draggable Header */}
        <div
          onMouseDown={isPhoneMobileUI ? undefined : handleStartDrag}
          onTouchStart={isPhoneMobileUI ? undefined : handleStartDrag}
          style={{ touchAction: isPhoneMobileUI ? 'auto' : 'none' }}
          className={`flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#050810] ${isPhoneMobileUI ? '' : 'cursor-grab active:cursor-grabbing'} select-none shrink-0`}
          title={isPhoneMobileUI ? undefined : 'Drag to move Terminal Logs'}
        >
        <div className="flex items-center gap-2 pointer-events-none min-w-0">
          <GripVertical className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
          <Terminal className="w-3.5 h-3.5 text-slate-700 dark:text-slate-300 shrink-0" />
          <span className="text-[11px] font-semibold tracking-wide uppercase text-slate-900 dark:text-slate-100 truncate">
            WallHunter Terminal Logs
          </span>
          <span
            className={`text-[9.5px] font-mono tabular-nums font-semibold px-1.5 py-[2px] leading-none rounded border truncate max-w-[110px] ${
              botId
                ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                : 'bg-slate-200/80 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border-slate-300/80 dark:border-white/[0.08]'
            }`}
          >
            {botId ? `BOT #${botId}` : 'ALL BOTS'}
          </span>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          className="p-1 rounded-md bg-white dark:bg-white/[0.04] hover:bg-rose-500/15 border border-slate-200 dark:border-white/[0.08] hover:border-rose-500/35 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer shrink-0"
          title="Close Terminal Logs"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div
        style={{ touchAction: 'pan-y' }}
        className="flex-1 min-h-0 overflow-hidden bg-white dark:bg-[#090D16] flex flex-col tabular-nums"
      >
        <BotLogsTab botId={botId} />
      </div>
    </div>
    </>,
    document.body
  );
};

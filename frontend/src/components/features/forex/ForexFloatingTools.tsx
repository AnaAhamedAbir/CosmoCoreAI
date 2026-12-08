import React, { useState } from 'react';
import { Activity, Bot, CalendarOff, Crosshair, Layers, Radar, ShieldAlert, Wrench } from 'lucide-react';

interface ForexFloatingToolsProps {
  onOpenManualTrade: () => void;
  onOpenDeployBot: () => void;
  onEmergencyStop: () => void;
  showFootprint?: boolean;
  onToggleFootprint?: () => void;
  showEma: boolean;
  onToggleEma: () => void;
  showBidAskLines: boolean;
  onToggleBidAskLines: () => void;
  showSessions: boolean;
  onToggleSessions: () => void;
  showOffDayGaps: boolean;
  onToggleOffDayGaps: () => void;
}

const ForexFloatingToolsInner: React.FC<ForexFloatingToolsProps> = ({
  onOpenManualTrade,
  onOpenDeployBot,
  onEmergencyStop,
  showFootprint = false,
  onToggleFootprint,
  showEma,
  onToggleEma,
  showBidAskLines,
  onToggleBidAskLines,
  showSessions,
  onToggleSessions,
  showOffDayGaps,
  onToggleOffDayGaps,
}) => {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <div className="fixed bottom-5 right-5 z-[9000] flex flex-col items-end gap-2">
      {isOpen && (
        <div className="flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-white dark:bg-[#070b14]/95 border border-slate-200 dark:border-white/15 shadow-2xl">
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onOpenManualTrade}
              title="Open Forex Manual Execution Ticket"
              className="w-10 h-10 rounded-full bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white border border-white/20 shadow-md hover:scale-110 transition-transform cursor-pointer"
            >
              <Crosshair className="w-4 h-4" />
            </button>
            <span className="text-[9px] font-mono font-bold text-cyan-700 dark:text-cyan-300">Trade</span>
          </div>

          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onOpenDeployBot}
              title="Deploy Automated Forex Bot"
              className="w-10 h-10 rounded-full bg-gradient-to-br from-[#D4AF37] to-amber-600 flex items-center justify-center text-slate-950 border border-white/20 shadow-md hover:scale-110 transition-transform cursor-pointer"
            >
              <Bot className="w-4 h-4" />
            </button>
            <span className="text-[9px] font-mono font-bold text-amber-700 dark:text-[#D4AF37]">FX Bot</span>
          </div>

          <div className="w-px h-7 bg-slate-200 dark:bg-white/10" />

          {onToggleFootprint && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleFootprint}
                title="Toggle Quant FX Tick-Footprint"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showFootprint
                    ? 'bg-amber-500 dark:bg-[#D4AF37] border-amber-500 dark:border-[#D4AF37] text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Radar className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-amber-700 dark:text-[#D4AF37]">FP</span>
            </div>
          )}

          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onToggleEma}
              title="Toggle EMA 20/50 Overlay"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                showEma
                  ? 'bg-amber-500/15 dark:bg-[#D4AF37]/20 border-amber-500/45 dark:border-[#D4AF37]/50 text-amber-700 dark:text-[#D4AF37]'
                  : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Activity className="w-4 h-4" />
            </button>
            <span className="text-[9px] font-mono text-slate-600 dark:text-slate-400">EMA</span>
          </div>

          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onToggleBidAskLines}
              title="Toggle Live Bid/Ask Price Lines"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                showBidAskLines
                  ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/45 dark:border-emerald-500/50 text-emerald-700 dark:text-emerald-400'
                  : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Layers className="w-4 h-4" />
            </button>
            <span className="text-[9px] font-mono text-slate-600 dark:text-slate-400">B/A</span>
          </div>

          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onToggleSessions}
              title="Toggle Killzone Session Banner"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                showSessions
                  ? 'bg-sky-500/15 dark:bg-sky-500/20 border-sky-500/45 dark:border-sky-500/50 text-sky-700 dark:text-sky-400'
                  : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <span className="text-[10px] font-mono font-black">KZ</span>
            </button>
            <span className="text-[9px] font-mono text-slate-600 dark:text-slate-400">Session</span>
          </div>

          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onToggleOffDayGaps}
              title="Toggle Smart Weekend / Off-Day Gap Dividers"
              className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                showOffDayGaps
                  ? 'bg-amber-500/15 dark:bg-amber-500/20 border-amber-500/45 dark:border-amber-500/50 text-amber-700 dark:text-amber-400'
                  : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <CalendarOff className="w-4 h-4" />
            </button>
            <span className="text-[9px] font-mono text-slate-600 dark:text-slate-400">Off-Day</span>
          </div>

          <div className="w-px h-7 bg-slate-200 dark:bg-white/10" />

          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={onEmergencyStop}
              title="Emergency Stop All Active Forex Bots"
              className="w-9 h-9 rounded-full bg-rose-500/15 dark:bg-rose-500/20 hover:bg-rose-500 border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ShieldAlert className="w-4 h-4" />
            </button>
            <span className="text-[9px] font-mono text-rose-600 dark:text-rose-400">Halt</span>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-white dark:bg-[#0A101D] border border-amber-500/45 dark:border-[#D4AF37]/40 text-amber-700 dark:text-[#D4AF37] text-[11px] font-mono font-bold shadow-lg hover:bg-amber-50 dark:hover:bg-[#D4AF37]/15 cursor-pointer"
      >
        <Wrench className="w-3.5 h-3.5" />
        <span>{isOpen ? 'Hide Tools' : 'Show Floating Tools'}</span>
      </button>
    </div>
  );
};

export const ForexFloatingTools = React.memo(ForexFloatingToolsInner);

import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Bot,
  CalendarOff,
  Compass,
  Crosshair,
  Flame,
  Gauge,
  GitCompareArrows,
  GripVertical,
  Layers,
  Magnet,
  Radar,
  ShieldAlert,
  Wrench,
  Zap,
} from 'lucide-react';

interface ForexFloatingToolsProps {
  onOpenManualTrade: () => void;
  onOpenDeployBot: () => void;
  onEmergencyStop: () => void;
  showFootprint?: boolean;
  onToggleFootprint?: () => void;
  showSessionVwap?: boolean;
  onToggleSessionVwap?: () => void;
  showExecutionOverlay?: boolean;
  onToggleExecutionOverlay?: () => void;
  showRegimeCone?: boolean;
  onToggleRegimeCone?: () => void;
  showToxicityVpin?: boolean;
  onToggleToxicityVpin?: () => void;
  showHawkesIceberg?: boolean;
  onToggleHawkesIceberg?: () => void;
  showCrossPairSmt?: boolean;
  onToggleCrossPairSmt?: () => void;
  showLiquidityHeatmap?: boolean;
  onToggleLiquidityHeatmap?: () => void;
  showExecutionReplay?: boolean;
  onToggleExecutionReplay?: () => void;
  showEma: boolean;
  onToggleEma: () => void;
  showBidAskLines: boolean;
  onToggleBidAskLines: () => void;
  showSessions: boolean;
  onToggleSessions: () => void;
  showOffDayGaps: boolean;
  onToggleOffDayGaps: () => void;
}

const POS_STORAGE_KEY = 'cosmo_forex_floating_tools_pos_v1';

function loadSavedOffset(): { x: number; y: number } {
  try {
    const raw = localStorage.getItem(POS_STORAGE_KEY);
    if (!raw) return { x: 0, y: 0 };
    const parsed = JSON.parse(raw);
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {}
  return { x: 0, y: 0 };
}

const ForexFloatingToolsInner: React.FC<ForexFloatingToolsProps> = ({
  onOpenManualTrade,
  onOpenDeployBot,
  onEmergencyStop,
  showFootprint = false,
  onToggleFootprint,
  showSessionVwap = false,
  onToggleSessionVwap,
  showExecutionOverlay = false,
  onToggleExecutionOverlay,
  showRegimeCone = false,
  onToggleRegimeCone,
  showToxicityVpin = false,
  onToggleToxicityVpin,
  showHawkesIceberg = false,
  onToggleHawkesIceberg,
  showCrossPairSmt = false,
  onToggleCrossPairSmt,
  showLiquidityHeatmap = false,
  onToggleLiquidityHeatmap,
  showExecutionReplay = false,
  onToggleExecutionReplay,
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
  const [offset, setOffset] = useState<{ x: number; y: number }>(() => loadSavedOffset());
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ ptrX: number; ptrY: number; origX: number; origY: number } | null>(null);
  const offsetRef = useRef(offset);
  offsetRef.current = offset;

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: PointerEvent) => {
      if (!dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.ptrX;
      const dy = e.clientY - dragStartRef.current.ptrY;
      // Keep floating tools reachable within viewport bounds
      const maxLeft = -(window.innerWidth - 160);
      const maxUp = -(window.innerHeight - 100);
      const nextX = Math.max(maxLeft, Math.min(16, dragStartRef.current.origX + dx));
      const nextY = Math.max(maxUp, Math.min(16, dragStartRef.current.origY + dy));
      setOffset({ x: nextX, y: nextY });
    };
    const onUp = () => {
      setIsDragging(false);
      dragStartRef.current = null;
      try {
        localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(offsetRef.current));
      } catch {}
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDragging]);

  const handleStartDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragStartRef.current = {
      ptrX: e.clientX,
      ptrY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
    setIsDragging(true);
  };

  return (
    <div
      style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
      className="fixed bottom-5 right-5 z-[9000] flex flex-col items-end gap-2 select-none"
    >
      {isOpen && (
        <div
          className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-white dark:bg-[#070b14] border border-slate-300 dark:border-white/20 shadow-[0_18px_42px_rgba(0,0,0,0.45)] ${
            isDragging ? 'ring-2 ring-amber-500/60 dark:ring-[#D4AF37]/60' : ''
          }`}
        >
          {/* Mouse Drag Handle */}
          <div
            onPointerDown={handleStartDrag}
            title="Drag to move Floating Tools HUD"
            className={`flex items-center justify-center pr-1 border-r border-slate-200 dark:border-white/10 text-slate-400 hover:text-amber-600 dark:hover:text-[#D4AF37] self-stretch ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <GripVertical className="w-4 h-4" />
          </div>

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
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Radar className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-amber-700 dark:text-[#D4AF37]">FP</span>
            </div>
          )}

          {onToggleSessionVwap && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleSessionVwap}
                title="Toggle Multi-Session VWAP & Liquidity Sweep"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showSessionVwap
                    ? 'bg-sky-600 dark:bg-sky-500 border-sky-600 dark:border-sky-500 text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Compass className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-sky-700 dark:text-sky-400">VWAP</span>
            </div>
          )}

          {onToggleExecutionOverlay && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleExecutionOverlay}
                title="Toggle Exness HMR, Macro News & Swap Guard Overlay"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showExecutionOverlay
                    ? 'bg-rose-600 dark:bg-rose-500 border-rose-600 dark:border-rose-500 text-white'
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <ShieldAlert className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-rose-600 dark:text-rose-400">HMR</span>
            </div>
          )}

          {onToggleRegimeCone && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleRegimeCone}
                title="Toggle Volatility Regime, Yang-Zhang Expected Move Cone & ADR"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showRegimeCone
                    ? 'bg-violet-600 dark:bg-violet-500 border-violet-600 dark:border-violet-500 text-white'
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Gauge className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-violet-600 dark:text-violet-400">REG</span>
            </div>
          )}

          {onToggleToxicityVpin && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleToxicityVpin}
                title="Toggle Spread-Toxicity, VPIN & LP Quote-Skew Radar"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showToxicityVpin
                    ? 'bg-rose-600 dark:bg-rose-500 border-rose-600 dark:border-rose-500 text-white'
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Flame className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-rose-600 dark:text-rose-400">VPIN</span>
            </div>
          )}

          {onToggleHawkesIceberg && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleHawkesIceberg}
                title="Toggle Hawkes Tick-Intensity & Hidden Iceberg Detector"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showHawkesIceberg
                    ? 'bg-cyan-600 dark:bg-cyan-500 border-cyan-600 dark:border-cyan-500 text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Zap className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-cyan-700 dark:text-cyan-400">HWK</span>
            </div>
          )}

          {onToggleCrossPairSmt && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleCrossPairSmt}
                title="Toggle Auto SMT Divergence, Synthetic Fair-Value & 8-Currency Strength Matrix"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showCrossPairSmt
                    ? 'bg-indigo-600 dark:bg-indigo-500 border-indigo-600 dark:border-indigo-500 text-white'
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <GitCompareArrows className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-indigo-700 dark:text-indigo-400">SMT</span>
            </div>
          )}

          {onToggleLiquidityHeatmap && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleLiquidityHeatmap}
                title="Toggle Bookmap-Style Synthetic Liquidity Pool & Stop-Hunt Gravity Heatmap"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showLiquidityHeatmap
                    ? 'bg-amber-600 dark:bg-[#D4AF37] border-amber-600 dark:border-[#D4AF37] text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Magnet className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-amber-700 dark:text-[#D4AF37]">HEAT</span>
            </div>
          )}

          {onToggleExecutionReplay && (
            <div className="flex flex-col items-center gap-1">
              <button
                type="button"
                onClick={onToggleExecutionReplay}
                title="Toggle Live Account Execution Replay (MFE / MAE & Slippage Quant Analyzer)"
                className={`w-9 h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-colors ${
                  showExecutionReplay
                    ? 'bg-cyan-600 dark:bg-cyan-500 border-cyan-600 dark:border-cyan-500 text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                <Award className="w-4 h-4" />
              </button>
              <span className="text-[9px] font-mono text-cyan-700 dark:text-cyan-400">EDGE</span>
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
                  : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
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
                  : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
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
                  : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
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
                  : 'bg-slate-100 dark:bg-[#0e1526] border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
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

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onPointerDown={handleStartDrag}
          title="Drag Floating Tools"
          className={`p-2 rounded-full bg-white dark:bg-[#070b14] border border-slate-300 dark:border-white/20 text-slate-500 dark:text-slate-400 hover:text-amber-700 dark:hover:text-[#D4AF37] shadow-lg ${
            isDragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-white dark:bg-[#070b14] border border-amber-500/45 dark:border-[#D4AF37]/45 text-amber-700 dark:text-[#D4AF37] text-[11px] font-mono font-bold shadow-lg hover:bg-amber-50 dark:hover:bg-[#141b2d] cursor-pointer"
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>{isOpen ? 'Hide Tools' : 'Show Floating Tools'}</span>
        </button>
      </div>
    </div>
  );
};

export const ForexFloatingTools = React.memo(ForexFloatingToolsInner);

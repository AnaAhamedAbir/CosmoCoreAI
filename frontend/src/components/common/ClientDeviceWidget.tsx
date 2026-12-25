import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripHorizontal, Maximize2, Minimize2, MonitorSmartphone, X } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useDeviceProfile } from '@/hooks/useDeviceProfile';
import { useLatencyGuard } from '@/context/LatencyGuardContext';
import DeviceTelemetryPanel from '@/components/common/DeviceTelemetryPanel';

const getPhoneCenterPos = (w: number, h: number) => {
  if (typeof window === 'undefined') return { x: 8, y: 64 };
  const clampedW = Math.min(w, window.innerWidth - 16);
  const clampedH = Math.min(h, window.innerHeight - 24);
  return {
    x: Math.max(8, Math.round((window.innerWidth - clampedW) / 2)),
    y: Math.max(12, Math.round((window.innerHeight - clampedH) / 2)),
  };
};

/**
 * Customer-Safe Client Device & Connection Widget
 * -----------------------------------------------
 * Replaces SystemAlertWidget for regular SaaS subscribers so they can control
 * Thermal Guard, inspect their own device FPS/RAM/Battery, check live Ping, and
 * install the mobile/tablet PWA without exposing any VPS or Docker internals.
 */
const ClientDeviceWidget: React.FC = () => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const profile = useDeviceProfile();
  const { shouldWarn: isLatencyWarning, shouldProtect: isLatencyGuarded, severity: latencySeverity, clientToVpsMs } = useLatencyGuard();
  const [open, setOpen] = useState(false);
  const [phoneCompactSize, setPhoneCompactSize] = useState(true);
  const [isPhoneFront, setIsPhoneFront] = useState(true);

  const bringPhoneWindowToFront = useCallback(() => {
    setIsPhoneFront(true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cosmo-phone-float-focus', { detail: 'client-device' }));
    }
  }, []);

  useEffect(() => {
    if (!profile.isPhoneMobileUI) return;
    const onFocusOther = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail && detail !== 'client-device') {
        setIsPhoneFront(false);
      }
    };
    window.addEventListener('cosmo-phone-float-focus', onFocusOther);
    return () => window.removeEventListener('cosmo-phone-float-focus', onFocusOther);
  }, [profile.isPhoneMobileUI]);

  const getPhoneBounds = useCallback(() => {
    if (typeof window === 'undefined') return { w: 344, h: 440 };
    const w = Math.min(352, Math.max(296, window.innerWidth - 16));
    const h = Math.round(window.innerHeight * (phoneCompactSize ? 0.64 : 0.84));
    return { w, h };
  }, [phoneCompactSize]);

  // Movable floating window state (9:16 Phone Mobile UI)
  const [position, setPosition] = useState(() => getPhoneCenterPos(344, 440));
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef({ startX: 0, startY: 0, curX: 0, curY: 0 });
  const floatingWindowRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open || !profile.isPhoneMobileUI) return;
    const { w, h } = getPhoneBounds();
    setPosition(getPhoneCenterPos(w, h));
  }, [open, profile.isPhoneMobileUI]);

  useEffect(() => {
    if (!open || !profile.isPhoneMobileUI) return;
    const clampToViewport = () => {
      const { w, h } = getPhoneBounds();
      const rect = floatingWindowRef.current?.getBoundingClientRect();
      const curW = rect?.width || w;
      const curH = rect?.height || h;
      const maxX = Math.max(6, window.innerWidth - curW - 6);
      const maxY = Math.max(6, window.innerHeight - curH - 6);
      setPosition((prev) => ({
        x: Math.max(6, Math.min(maxX, prev.x)),
        y: Math.max(6, Math.min(maxY, prev.y)),
      }));
    };
    clampToViewport();
    const onResize = () => {
      if (!isDragging) clampToViewport();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [phoneCompactSize, profile.isPhoneMobileUI, open, isDragging, getPhoneBounds]);

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: PointerEvent) => {
      e.preventDefault();
      const cx = e.clientX;
      const cy = e.clientY;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const dx = cx - dragRef.current.startX;
        const dy = cy - dragRef.current.startY;
        const rect = floatingWindowRef.current?.getBoundingClientRect();
        const curW = rect?.width || getPhoneBounds().w;
        const curH = rect?.height || getPhoneBounds().h;
        const pad = 6;
        const maxX = Math.max(pad, window.innerWidth - curW - pad);
        const maxY = Math.max(pad, window.innerHeight - curH - pad);
        setPosition({
          x: Math.max(pad, Math.min(maxX, dragRef.current.curX + dx)),
          y: Math.max(pad, Math.min(maxY, dragRef.current.curY + dy)),
        });
      });
    };
    const onUp = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      setIsDragging(false);
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isDragging, getPhoneBounds]);

  const handleHeaderPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, select, textarea')) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setIsDragging(true);
    dragRef.current = { startX: e.clientX, startY: e.clientY, curX: position.x, curY: position.y };
  };

  const handleHeaderPointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() =>
          setOpen((prev) => {
            const next = !prev;
            if (next && profile.isPhoneMobileUI) bringPhoneWindowToFront();
            return next;
          })
        }
        className={`relative flex items-center gap-2 px-2.5 sm:px-3 h-9 rounded-xl border transition-colors cursor-pointer select-none whitespace-nowrap ${
          open ? 'ring-1 ring-cyan-500/50' : ''
        }`}
        style={{
          background: isLatencyWarning
            ? 'linear-gradient(135deg, rgba(244,63,94,0.16), rgba(15,23,42,0.5))'
            : isDark ? '#0B1120' : 'rgba(241,245,249,0.95)',
          borderColor: isLatencyWarning
            ? 'rgba(244,63,94,0.5)'
            : profile.isThermalGuardActive
              ? 'rgba(16,185,129,0.45)'
              : isDark ? 'rgba(30,41,59,0.85)' : 'rgba(203,213,225,0.9)',
        }}
        title={isLatencyWarning ? `High Network Latency (${latencySeverity.toUpperCase()})` : 'Device Telemetry, Thermal Mode, Connection Ping & App Install'}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
            isLatencyWarning
              ? 'bg-rose-400'
              : profile.isThermalGuardActive ? 'bg-emerald-400' : 'bg-cyan-400'
          }`}
        />
        <MonitorSmartphone className={`w-3.5 h-3.5 flex-shrink-0 ${isLatencyWarning ? 'text-rose-400' : 'text-cyan-400'}`} />
        <span className={`hidden sm:inline text-[11px] font-bold tracking-wider uppercase ${isLatencyWarning ? 'text-rose-400' : 'text-slate-600 dark:text-slate-300'}`}>
          {isLatencyWarning ? 'Latency !' : 'Device'}
        </span>
        {isLatencyWarning ? (
          <span className="hidden md:inline text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/35">
            {isLatencyGuarded ? 'GUARD' : 'LAG'}
          </span>
        ) : profile.isThermalGuardActive && (
          <span className="hidden md:inline text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
            ECO
          </span>
        )}
      </button>

      {/* ─── Dedicated 9:16 Phone Movable Frosted-Glass Device Monitor ─── */}
      {open &&
        profile.isPhoneMobileUI &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={floatingWindowRef}
            id="client-device-floating-window"
            onPointerDownCapture={bringPhoneWindowToFront}
            className={`cosmo-phone-glass-sheet fixed ${isPhoneFront ? 'z-[99989]' : 'z-[99988]'} flex flex-col rounded-[22px] border bg-white/95 dark:bg-[#070B14]/90 shadow-[0_22px_60px_rgba(2,6,23,0.55)] dark:shadow-[0_24px_70px_rgba(0,0,0,0.85)] overflow-hidden ${
              isDragging
                ? 'border-cyan-400/70 ring-2 ring-cyan-500/25'
                : 'border-slate-200/80 dark:border-cyan-500/30'
            }`}
            style={{
              top: `${position.y}px`,
              left: `${position.x}px`,
              width: 'min(352px, calc(100vw - 16px))',
              height: phoneCompactSize ? 'min(64dvh, 480px)' : 'min(84dvh, 660px)',
              willChange: isDragging ? 'top, left' : 'auto',
            }}
          >
            {/* Top Brand Accent Hairline */}
            <div className="h-[2px] w-full bg-gradient-to-r from-cyan-500 via-violet-500 to-emerald-500 flex-shrink-0" />

            {/* Draggable Header */}
            <div
              onPointerDown={handleHeaderPointerDown}
              onPointerUp={handleHeaderPointerUp}
              onPointerCancel={handleHeaderPointerUp}
              style={{ touchAction: 'none' }}
              className={`flex-shrink-0 px-3 pt-1.5 pb-2.5 border-b border-slate-200/80 dark:border-slate-800/90 bg-slate-50/80 dark:bg-[#0B1120]/80 select-none touch-none ${
                isDragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="inline-flex items-center gap-1 text-[9px] font-semibold text-slate-400 dark:text-slate-500">
                  <GripHorizontal className="w-3 h-3 text-cyan-500/80" />
                  <span>Drag header to move</span>
                </div>
                <div className="w-8 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
                <div className="inline-flex items-center gap-1.5">
                  {clientToVpsMs !== null && (
                    <span
                      className={`text-[9px] font-mono font-bold ${
                        clientToVpsMs <= 300
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : clientToVpsMs < 900
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {Math.round(clientToVpsMs)}ms
                    </span>
                  )}
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isLatencyWarning
                        ? 'bg-rose-500 animate-pulse'
                        : profile.isThermalGuardActive
                          ? 'bg-emerald-500'
                          : 'bg-cyan-500'
                    }`}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center flex-shrink-0">
                    <MonitorSmartphone className="w-3.5 h-3.5 text-cyan-500 dark:text-cyan-400" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-[12.5px] font-bold tracking-tight text-slate-900 dark:text-white truncate">
                      Device &amp; Connection
                    </h3>
                    <p className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate">
                      Thermal Guard · Live Ping · App Mode
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setPhoneCompactSize((v) => !v)}
                    title={phoneCompactSize ? 'Expand height' : 'Compact height (easier to drag)'}
                    className="w-7 h-7 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-[#070B14]/80 text-slate-500 dark:text-slate-300 flex items-center justify-center active:scale-95 transition-transform"
                  >
                    {phoneCompactSize ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setOpen(false)}
                    className="w-7 h-7 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-[#070B14]/80 text-slate-500 dark:text-slate-300 hover:text-rose-500 flex items-center justify-center active:scale-95 transition-transform"
                    aria-label="Close device monitor"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${isDragging ? 'pointer-events-none select-none' : ''}`}>
              <DeviceTelemetryPanel active={open} clientOnly={true} />
            </div>

            {/* Compact Phone Footer Status Bar */}
            <div className="flex-shrink-0 px-3 py-1.5 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0B1120]/90 flex items-center justify-between gap-2 text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
              <span>{profile.isThermalGuardActive ? 'ECO GUARD ON' : 'FULL POWER'}</span>
              <span className={isLatencyWarning ? 'text-rose-500 font-bold' : 'text-emerald-600 dark:text-emerald-400'}>
                {isLatencyWarning ? (isLatencyGuarded ? 'LATENCY GUARD' : 'HIGH LATENCY') : 'LINK NOMINAL'}
              </span>
            </div>
          </div>,
          document.body
        )}

      {/* ─── Desktop & Tablet Modal (100% Untouched) ─── */}
      {open &&
        !profile.isPhoneMobileUI &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-slate-950/75"
            onClick={() => setOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[530px] max-h-[85vh] flex flex-col rounded-2xl border border-slate-200 dark:border-cyan-500/30 bg-white dark:bg-[#070B14] shadow-[0_25px_70px_rgba(0,0,0,0.65)] overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#0B1120]">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
                    <MonitorSmartphone className="w-4 h-4 text-cyan-400" />
                  </div>
                  <div>
                    <h3 className="text-[11px] font-black tracking-wider uppercase text-slate-900 dark:text-white">
                      Device &amp; Connection Monitor
                    </h3>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Thermal Guard • Live Ping • Mobile / Tablet App Mode
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label="Close device monitor"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <DeviceTelemetryPanel active={open} clientOnly={true} />
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export default ClientDeviceWidget;

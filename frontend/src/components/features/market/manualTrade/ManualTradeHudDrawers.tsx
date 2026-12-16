import React from 'react';
import {
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Keyboard,
  KeyRound,
  Lock,
  Magnet,
  ShieldAlert,
  ShieldCheck,
  Target,
  Unlock,
} from 'lucide-react';
import type { OrderbookWall, WallTargetsSummary } from '@/utils/liquidityWallMagnet';
import type { ManualTradeController } from './useManualTradeModal';

const NO_SPINNER_INPUT =
  '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

interface HudLeverageDrawerProps {
  leverage: number;
  setLeverage: (v: number) => void;
  marginMode: 'cross' | 'isolated';
  setMarginMode: (m: 'cross' | 'isolated') => void;
  reduceOnly: boolean;
  setReduceOnly: (v: boolean) => void;
}

export const HudLeverageDrawer: React.FC<HudLeverageDrawerProps> = ({
  leverage,
  setLeverage,
  marginMode,
  setMarginMode,
  reduceOnly,
  setReduceOnly,
}) => {
  const presets = [3, 5, 10, 20, 50, 100];

  return (
    <div
      data-no-drag="true"
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="px-2.5 py-2 rounded-xl bg-[#050810]/90 border border-amber-400/25 space-y-2"
    >
      <div className="flex items-center justify-between gap-1.5 flex-wrap">
        {/* Margin Mode */}
        <div className="flex items-center bg-black/50 rounded-lg p-0.5 border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setMarginMode('cross')}
            className={`px-2 py-1 rounded-md text-[9.5px] font-mono font-bold uppercase leading-none transition-colors cursor-pointer ${
              marginMode === 'cross'
                ? 'bg-slate-200 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            CROSS
          </button>
          <button
            type="button"
            onClick={() => setMarginMode('isolated')}
            className={`px-2 py-1 rounded-md text-[9.5px] font-mono font-bold uppercase leading-none transition-colors cursor-pointer ${
              marginMode === 'isolated'
                ? 'bg-slate-200 text-slate-950 shadow-sm'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            ISOLATED
          </button>
        </div>

        {/* Reduce-Only Toggle + Live Leverage Readout */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setReduceOnly(!reduceOnly)}
            className={`px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase leading-none border transition-colors cursor-pointer ${
              reduceOnly
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-slate-400 hover:text-slate-100'
            }`}
            title="Reduce-Only orders can only decrease an existing Futures position"
          >
            Reduce-Only {reduceOnly ? 'ON' : 'OFF'}
          </button>
          <span className="px-1.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 font-mono tabular-nums text-[10.5px] font-bold leading-none min-w-[38px] text-center">
            {leverage}x
          </span>
        </div>
      </div>

      {/* Quick Presets + Precision Slider */}
      <div className="flex items-center gap-1">
        {presets.map((lv) => (
          <button
            key={lv}
            type="button"
            onClick={() => setLeverage(lv)}
            className={`flex-1 py-1 rounded-md font-mono tabular-nums text-[10px] font-semibold border transition-colors cursor-pointer leading-none ${
              leverage === lv
                ? 'bg-amber-500/20 border-amber-400/55 text-amber-200'
                : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-slate-400 hover:text-slate-100'
            }`}
          >
            {lv}x
          </button>
        ))}
      </div>

      <input
        type="range"
        min={1}
        max={125}
        step={1}
        value={leverage}
        onChange={(e) => setLeverage(Number(e.target.value))}
        className="w-full accent-amber-400 h-1 bg-white/[0.1] hud-slider-track rounded-full appearance-none cursor-pointer"
        title={`Futures Leverage: ${leverage}x`}
      />
    </div>
  );
};

interface HudBracketsDrawerProps {
  tpConfig: ManualTradeController['tpConfig'];
  setTpConfig: ManualTradeController['setTpConfig'];
  slConfig: ManualTradeController['slConfig'];
  setSlConfig: ManualTradeController['setSlConfig'];
  tradeSide: 'Buy' | 'Sell';
  wallTargets: WallTargetsSummary;
  frontRunTicks: number;
  formatDisplayPrice: (val: number | undefined | null) => string;
  onSnapTpToWall: (frontRunPrice: number, wall: OrderbookWall) => void;
  onOpenFullBrackets: () => void;
}

export const HudBracketsDrawer: React.FC<HudBracketsDrawerProps> = ({
  tpConfig,
  setTpConfig,
  slConfig,
  setSlConfig,
  tradeSide,
  wallTargets,
  frontRunTicks,
  formatDisplayPrice,
  onSnapTpToWall,
  onOpenFullBrackets,
}) => {
  const tpTargetWall = tradeSide === 'Buy' ? wallTargets.nearestSellWall : wallTargets.nearestBuyWall;
  const tpFrontRunPx = tradeSide === 'Buy' ? wallTargets.sellFrontRunPrice : wallTargets.buyFrontRunPrice;
  const tpPctPresets = ['0.5', '1', '2', '3'];
  const slPctPresets = ['0.3', '0.5', '1', '2'];

  const slTypeShort =
    slConfig.type === 'smart_chase'
      ? 'Chase'
      : slConfig.type === 'trailing_chase'
        ? 'Trl+Chs'
        : slConfig.type === 'trailing'
          ? 'Trail'
          : 'Fixed';

  return (
    <div
      data-no-drag="true"
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="px-2.5 py-2 rounded-xl bg-[#050810]/90 border border-white/[0.09] space-y-2"
    >
      {/* TP Quick Row */}
      <div className="space-y-1">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTpConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase border transition-colors cursor-pointer shrink-0 leading-none ${
              tpConfig.enabled
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-white/[0.04] border-white/[0.09] text-slate-400 hover:text-slate-100'
            }`}
            title="Toggle Take Profit"
          >
            <Target className="w-2.5 h-2.5 shrink-0" />
            <span>TP {tpConfig.enabled ? 'ON' : 'OFF'}</span>
          </button>

          <div className="relative w-[84px] shrink-0">
            <input
              type="number"
              step="any"
              value={tpConfig.value}
              onChange={(e) =>
                setTpConfig((prev) => ({
                  ...prev,
                  enabled: true,
                  value: e.target.value,
                }))
              }
              placeholder="0.0"
              className={`${NO_SPINNER_INPUT} w-full bg-white/[0.04] border border-white/[0.1] focus:border-emerald-400/60 rounded-lg py-1 pl-2 pr-6 text-slate-100 font-mono tabular-nums text-[10.5px] font-semibold focus:outline-none`}
            />
            <button
              type="button"
              onClick={() =>
                setTpConfig((prev) => ({
                  ...prev,
                  enabled: true,
                  mode: prev.mode === 'percentage' ? 'absolute' : 'percentage',
                }))
              }
              className="absolute right-1 top-1/2 -translate-y-1/2 px-1 py-[1px] rounded bg-white/[0.06] hover:bg-white/[0.14] text-[9px] font-mono font-bold text-slate-300 cursor-pointer leading-none transition-colors"
              title="Click to switch TP input unit (% vs $ Price)"
            >
              {tpConfig.mode === 'percentage' ? '%' : tpConfig.mode === 'atr' ? 'A' : '$'}
            </button>
          </div>

          <div className="flex items-center gap-1 flex-1 justify-end">
            {tpPctPresets.map((pct) => {
              const active = tpConfig.enabled && tpConfig.mode === 'percentage' && tpConfig.value === pct;
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() =>
                    setTpConfig((prev) => ({
                      ...prev,
                      enabled: true,
                      mode: 'percentage',
                      value: pct,
                    }))
                  }
                  className={`px-1.5 py-1 rounded-md font-mono tabular-nums text-[9.5px] font-semibold border transition-colors cursor-pointer leading-none ${
                    active
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {pct}%
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-1.5">
          <button
            type="button"
            disabled={!tpTargetWall || !tpFrontRunPx}
            onClick={() => {
              if (tpTargetWall && tpFrontRunPx) {
                onSnapTpToWall(tpFrontRunPx, tpTargetWall);
              }
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[9.5px] font-mono tabular-nums font-semibold transition-colors leading-none ${
              tpTargetWall && tpFrontRunPx
                ? 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-400/40 text-amber-200 cursor-pointer'
                : 'bg-white/[0.02] border-white/[0.06] text-slate-500 cursor-not-allowed'
            }`}
            title={
              tpTargetWall && tpFrontRunPx
                ? `Snap TP ${frontRunTicks}t ahead of nearest opposing wall ($${formatDisplayPrice(tpTargetWall.price)})`
                : 'No opposing liquidity wall detected'
            }
          >
            <Magnet className="w-2.5 h-2.5 text-amber-400 shrink-0" />
            <span>
              {tpFrontRunPx ? `Snap TP Wall · $${formatDisplayPrice(tpFrontRunPx)}` : 'Snap TP Wall (None)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              setTpConfig((prev) => ({
                ...prev,
                orderType: prev.orderType === 'Limit' ? 'Market' : 'Limit',
              }))
            }
            className="px-1.5 py-1 rounded-md bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-slate-300 font-mono text-[9px] font-bold uppercase cursor-pointer leading-none transition-colors"
            title="Toggle TP Execution Type (Limit vs Market)"
          >
            TP: {tpConfig.orderType}
          </button>
        </div>
      </div>

      <div className="h-[1px] bg-white/[0.06]" />

      {/* SL Quick Row */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSlConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[9.5px] font-mono font-bold uppercase border transition-colors cursor-pointer shrink-0 leading-none ${
            slConfig.enabled
              ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
              : 'bg-white/[0.04] border-white/[0.09] text-slate-400 hover:text-slate-100'
          }`}
          title="Toggle Stop Loss"
        >
          <ShieldAlert className="w-2.5 h-2.5 shrink-0" />
          <span>SL {slConfig.enabled ? 'ON' : 'OFF'}</span>
        </button>

        <div className="relative w-[84px] shrink-0">
          <input
            type="number"
            step="any"
            value={slConfig.value}
            onChange={(e) =>
              setSlConfig((prev) => ({
                ...prev,
                enabled: true,
                value: e.target.value,
              }))
            }
            placeholder="0.0"
            className={`${NO_SPINNER_INPUT} w-full bg-white/[0.04] border border-white/[0.1] focus:border-rose-400/60 rounded-lg py-1 pl-2 pr-6 text-slate-100 font-mono tabular-nums text-[10.5px] font-semibold focus:outline-none`}
          />
          <button
            type="button"
            onClick={() =>
              setSlConfig((prev) => ({
                ...prev,
                enabled: true,
                mode: prev.mode === 'percentage' ? 'absolute' : 'percentage',
              }))
            }
            className="absolute right-1 top-1/2 -translate-y-1/2 px-1 py-[1px] rounded bg-white/[0.06] hover:bg-white/[0.14] text-[9px] font-mono font-bold text-slate-300 cursor-pointer leading-none transition-colors"
            title="Click to switch SL input unit (% vs $ Price)"
          >
            {slConfig.mode === 'percentage' ? '%' : slConfig.mode === 'atr' ? 'A' : '$'}
          </button>
        </div>

        <div className="flex items-center gap-1 flex-1 justify-end">
          {slPctPresets.map((pct) => {
            const active = slConfig.enabled && slConfig.mode === 'percentage' && slConfig.value === pct;
            return (
              <button
                key={pct}
                type="button"
                onClick={() =>
                  setSlConfig((prev) => ({
                    ...prev,
                    enabled: true,
                    mode: 'percentage',
                    value: pct,
                  }))
                }
                className={`px-1.5 py-1 rounded-md font-mono tabular-nums text-[9.5px] font-semibold border transition-colors cursor-pointer leading-none ${
                  active
                    ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                    : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-slate-400 hover:text-slate-100'
                }`}
              >
                {pct}%
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400 pt-0.5">
        <span>
          SL Engine: <strong className="text-slate-200">{slTypeShort}</strong> · Drag TP/SL handles for exact chart levels
        </span>
        <button
          type="button"
          onClick={onOpenFullBrackets}
          className="inline-flex items-center gap-1 text-sky-300 hover:text-sky-200 font-semibold cursor-pointer shrink-0 ml-2"
          title="Open Full TP/SL Ladder & Anti-Wick Settings"
        >
          <span>Full</span>
          <ExternalLink className="w-2.5 h-2.5" />
        </button>
      </div>
    </div>
  );
};

interface HudPrefsDrawerProps {
  apiKeys: ManualTradeController['apiKeys'];
  selectedApi: string;
  onSelectApi: (id: string) => void;
  isHudLocked: boolean;
  onToggleHudLocked: () => void;
  isConfirmGuard: boolean;
  onToggleConfirmGuard: () => void;
  isGhostMode: boolean;
  onToggleGhostMode?: () => void;
  hotkeysEnabled: boolean;
  onToggleHotkeys: () => void;
}

export const HudPrefsDrawer: React.FC<HudPrefsDrawerProps> = ({
  apiKeys,
  selectedApi,
  onSelectApi,
  isHudLocked,
  onToggleHudLocked,
  isConfirmGuard,
  onToggleConfirmGuard,
  isGhostMode,
  onToggleGhostMode,
  hotkeysEnabled,
  onToggleHotkeys,
}) => {
  return (
    <div
      data-no-drag="true"
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className="px-2.5 py-2 rounded-xl bg-[#050810]/90 border border-white/[0.09] space-y-2"
    >
      {/* Active Execution API Account Switcher */}
      <div className="flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[9.5px] font-mono font-bold uppercase text-slate-400 shrink-0">
          <KeyRound className="w-3 h-3 text-slate-400 shrink-0" />
          <span>Acct</span>
        </span>
        <div className="relative flex-1 min-w-0">
          <select
            value={selectedApi}
            onChange={(e) => onSelectApi(e.target.value)}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="w-full appearance-none bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.1] rounded-lg py-1 pl-2 pr-6 text-slate-100 text-[10.5px] font-mono font-semibold focus:outline-none focus:border-slate-300/60 transition-colors cursor-pointer truncate"
            title="Switch active execution API account"
          >
            {apiKeys.map((k) => (
              <option key={k.id} value={k.id} className="bg-[#090d16] text-white">
                {k.name || k.label || k.key_name || `${k.exchange?.toUpperCase()} — Key #${k.id}`}
              </option>
            ))}
            {apiKeys.length === 0 && (
              <option value="" disabled>
                No API Keys found
              </option>
            )}
          </select>
          <ChevronDown className="w-3 h-3 text-slate-400 pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2" />
        </div>
      </div>

      {/* 2x2 Pro HUD Controls */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={onToggleHudLocked}
          className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
            isHudLocked
              ? 'bg-amber-500/15 border-amber-400/45 text-amber-200'
              : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-300'
          }`}
          title="Lock HUD position to prevent accidental dragging while scalping"
        >
          <span className="inline-flex items-center gap-1.5">
            {isHudLocked ? <Lock className="w-3 h-3 text-amber-300" /> : <Unlock className="w-3 h-3 text-slate-400" />}
            <span>Lock Pos</span>
          </span>
          <span className="text-[9px] uppercase font-bold">{isHudLocked ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleConfirmGuard}
          className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
            isConfirmGuard
              ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-200'
              : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-300'
          }`}
          title="When ON, clicking Execute asks for a 1-click inline confirmation before sending the order"
        >
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className={`w-3 h-3 ${isConfirmGuard ? 'text-emerald-300' : 'text-slate-400'}`} />
            <span>Confirm</span>
          </span>
          <span className="text-[9px] uppercase font-bold">{isConfirmGuard ? 'SAFE' : '1-CLK'}</span>
        </button>

        {onToggleGhostMode && (
          <button
            type="button"
            onClick={onToggleGhostMode}
            className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
              isGhostMode
                ? 'bg-sky-500/15 border-sky-400/45 text-sky-200'
                : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-300'
            }`}
            title="Auto-fade HUD to 45% opacity when mouse leaves (auto-restores on hover or alerts)"
          >
            <span className="inline-flex items-center gap-1.5">
              {isGhostMode ? <EyeOff className="w-3 h-3 text-sky-300" /> : <Eye className="w-3 h-3 text-slate-400" />}
              <span>Ghost Fade</span>
            </span>
            <span className="text-[9px] uppercase font-bold">{isGhostMode ? 'ON' : 'OFF'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleHotkeys}
          className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
            hotkeysEnabled
              ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200'
              : 'bg-white/[0.03] hover:bg-white/[0.07] border-white/[0.08] text-slate-300'
          }`}
          title="Enable keyboard trading shortcuts (disabled automatically while typing in inputs)"
        >
          <span className="inline-flex items-center gap-1.5">
            <Keyboard className={`w-3 h-3 ${hotkeysEnabled ? 'text-indigo-300' : 'text-slate-400'}`} />
            <span>Hotkeys</span>
          </span>
          <span className="text-[9px] uppercase font-bold">{hotkeysEnabled ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      {hotkeysEnabled && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-indigo-950/30 border border-indigo-400/25 text-[9.5px] font-mono text-indigo-200 flex-wrap">
          <span>
            <strong className="text-slate-100">B</strong> Buy · <strong className="text-slate-100">S</strong> Sell ·{' '}
            <strong className="text-slate-100">1–4</strong> 25–100%
          </span>
          <span>
            <strong className="text-slate-100">⇧↵</strong> Fire · <strong className="text-slate-100">Esc</strong> Cancel
          </span>
        </div>
      )}
    </div>
  );
};

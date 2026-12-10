import React, { useMemo, useState } from 'react';
import { AlertTriangle, Bot, ChevronDown, ChevronUp, History, Layers, Shield, XCircle } from 'lucide-react';
import {
  ForexBotRecord,
  ForexPendingOrderItem,
  ForexPositionItem,
  ForexTradeRecord,
  HmrPeriodItem,
  forexService,
} from '@/services/forexService';

interface ForexPositionsPanelProps {
  broker: string;
  brokerAccountId?: number | null;
  positions: ForexPositionItem[];
  pendingOrders: ForexPendingOrderItem[];
  bots: ForexBotRecord[];
  tradeHistory: ForexTradeRecord[];
  hmrPeriods: HmrPeriodItem[];
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  onRefresh: () => void;
}

type TabId = 'positions' | 'orders' | 'bots' | 'history' | 'hmr';

const ForexPositionsPanelInner: React.FC<ForexPositionsPanelProps> = ({
  broker,
  brokerAccountId,
  positions,
  pendingOrders,
  bots,
  tradeHistory,
  hmrPeriods,
  isCollapsed = false,
  onToggleCollapse,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<TabId>('positions');
  const [busyId, setBusyId] = useState<string | null>(null);

  const totalFloatingPnl = useMemo(
    () => positions.reduce((sum, p) => sum + (p.unrealized_pnl || 0), 0),
    [positions]
  );

  const handleClosePosition = async (pos: ForexPositionItem) => {
    setBusyId(pos.position_id);
    try {
      await forexService.closePosition({
        broker,
        broker_account_id: brokerAccountId,
        position_id: pos.position_id,
        trade_id: pos.trade_id,
        is_paper_trading: Boolean(pos.is_paper),
      });
      onRefresh();
    } catch (err) {
      console.error(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleBreakeven = async (pos: ForexPositionItem) => {
    setBusyId(`be-${pos.position_id}`);
    try {
      await forexService.modifyPositionSltp({
        broker,
        broker_account_id: brokerAccountId,
        position_id: pos.position_id,
        trade_id: pos.trade_id,
        symbol: pos.symbol,
        stop_loss_price: pos.open_price,
        is_paper_trading: Boolean(pos.is_paper),
      });
      onRefresh();
    } catch (err) {
      console.error(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setBusyId(`ord-${orderId}`);
    try {
      await forexService.cancelPendingOrder(orderId, broker, brokerAccountId);
      onRefresh();
    } catch (err) {
      console.error(err);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleBot = async (bot: ForexBotRecord) => {
    const next = bot.status === 'active' ? 'stopped' : 'active';
    await forexService.updateBotStatus(bot.id, next);
    onRefresh();
  };

  const tabs: { id: TabId; label: string; shortLabel: string; count: number; icon: React.ReactNode }[] = [
    { id: 'positions', label: 'Open Positions', shortLabel: 'Positions', count: positions.length, icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'orders', label: 'Pending Orders', shortLabel: 'Orders', count: pendingOrders.length, icon: <Shield className="w-3.5 h-3.5" /> },
    { id: 'bots', label: 'Active FX Bots', shortLabel: 'FX Bots', count: bots.filter((b) => b.status === 'active').length, icon: <Bot className="w-3.5 h-3.5" /> },
    { id: 'history', label: 'Trade Journal', shortLabel: 'Journal', count: tradeHistory.length, icon: <History className="w-3.5 h-3.5" /> },
    { id: 'hmr', label: 'HMR Alerts', shortLabel: 'HMR', count: hmrPeriods.length, icon: <AlertTriangle className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="rounded-2xl bg-white dark:bg-[#070b14] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col shadow-sm dark:shadow-[0_14px_34px_-18px_rgba(0,0,0,0.8)]">
      <div
        className={`flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-white/[0.02] ${
          isCollapsed ? '' : 'border-b border-slate-200 dark:border-white/10'
        }`}
      >
        <div className="flex items-center gap-1 overflow-x-auto hide-scrollbar">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                if (isCollapsed && onToggleCollapse) {
                  onToggleCollapse();
                }
              }}
              className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
                activeTab === t.id
                  ? 'bg-amber-500/15 dark:bg-[#D4AF37]/15 text-amber-800 dark:text-[#D4AF37] border border-amber-500/40 dark:border-[#D4AF37]/40'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/5 border border-transparent'
              }`}
            >
              {t.icon}
              <span className="sm:hidden">{t.shortLabel}</span>
              <span className="hidden sm:inline">{t.label}</span>
              <span className="px-1.5 py-0.2 rounded bg-slate-200/80 dark:bg-white/10 text-[10px] tabular-nums">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {positions.length > 0 && (
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-black/40 border border-slate-200 dark:border-white/10 text-[11px] font-mono tabular-nums shrink-0">
              <span className="text-slate-500 dark:text-slate-400">Net PnL</span>
              <span className={`font-bold ${totalFloatingPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {totalFloatingPnl >= 0 ? '+' : ''}${totalFloatingPnl.toFixed(2)}
              </span>
            </div>
          )}
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={isCollapsed ? 'Show Positions Panel' : 'Hide Positions Panel'}
              aria-label={isCollapsed ? 'Show Positions Panel' : 'Hide Positions Panel'}
              aria-expanded={!isCollapsed}
              className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-amber-500/15 dark:hover:bg-[#D4AF37]/20 border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-[#D4AF37] flex items-center justify-center cursor-pointer transition-colors"
            >
              {isCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          )}
        </div>
      </div>

      {!isCollapsed && (
      <div className="p-3 md:max-h-60 md:overflow-y-auto custom-scrollbar">
        {activeTab === 'positions' && (
          positions.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-5 text-center">
              No open Forex positions. Use Trade Ticket or deploy an FX Bot.
            </p>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="md:hidden space-y-2">
                {positions.map((pos) => (
                  <div
                    key={pos.position_id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 space-y-2 text-xs font-mono"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{pos.symbol}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            pos.side === 'buy'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {pos.side} {pos.volume}L
                        </span>
                        {pos.is_paper && (
                          <span className="text-[9px] px-1 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-400">PAPER</span>
                        )}
                      </div>
                      <span
                        className={`font-bold tabular-nums ${
                          pos.unrealized_pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {pos.unrealized_pnl >= 0 ? '+' : ''}${pos.unrealized_pnl.toFixed(2)}
                        {pos.pips !== undefined && <span className="text-[10px] opacity-80 ml-1">({pos.pips}p)</span>}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>Entry: <b className="text-slate-900 dark:text-slate-200">{pos.open_price}</b></span>
                      <span>SL/TP: {pos.stop_loss ?? '-'} / {pos.take_profit ?? '-'}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyId === `be-${pos.position_id}`}
                        onClick={() => handleBreakeven(pos)}
                        className="py-1.5 rounded-lg bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 text-[11px] font-bold cursor-pointer"
                      >
                        Breakeven
                      </button>
                      <button
                        type="button"
                        disabled={busyId === pos.position_id}
                        onClick={() => handleClosePosition(pos)}
                        className="py-1.5 rounded-lg bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="text-[10px] text-slate-500 dark:text-slate-400 uppercase border-b border-slate-200 dark:border-white/10">
                    <tr>
                      <th className="py-2 pr-3">Pair</th>
                      <th className="py-2 pr-3">Side</th>
                      <th className="py-2 pr-3">Lots</th>
                      <th className="py-2 pr-3">Entry</th>
                      <th className="py-2 pr-3">SL / TP</th>
                      <th className="py-2 pr-3">PnL / Pips</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/5 tabular-nums">
                    {positions.map((pos) => (
                      <tr key={pos.position_id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                        <td className="py-2 pr-3 font-bold text-slate-900 dark:text-white">
                          {pos.symbol}
                          {pos.is_paper && (
                            <span className="ml-1.5 text-[9px] px-1 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-400">PAPER</span>
                          )}
                        </td>
                        <td className={`py-2 pr-3 font-bold uppercase ${pos.side === 'buy' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {pos.side}
                        </td>
                        <td className="py-2 pr-3 text-slate-800 dark:text-slate-200">{pos.volume}</td>
                        <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">{pos.open_price}</td>
                        <td className="py-2 pr-3 text-[11px] text-slate-500 dark:text-slate-400">
                          {pos.stop_loss ?? '-'} / {pos.take_profit ?? '-'}
                        </td>
                        <td className={`py-2 pr-3 font-bold ${pos.unrealized_pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {pos.unrealized_pnl >= 0 ? '+' : ''}${pos.unrealized_pnl.toFixed(2)}
                          {pos.pips !== undefined && <span className="text-[10px] opacity-80 ml-1">({pos.pips}p)</span>}
                        </td>
                        <td className="py-2 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busyId === `be-${pos.position_id}`}
                            onClick={() => handleBreakeven(pos)}
                            className="px-2 py-1 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/25 text-[10px] cursor-pointer"
                          >
                            Breakeven
                          </button>
                          <button
                            type="button"
                            disabled={busyId === pos.position_id}
                            onClick={() => handleClosePosition(pos)}
                            className="px-2 py-1 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500 hover:text-white text-[10px] cursor-pointer"
                          >
                            Close
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        )}

        {activeTab === 'orders' && (
          pendingOrders.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-5 text-center">No pending limit or stop orders.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="text-[10px] text-slate-500 dark:text-slate-400 uppercase border-b border-slate-200 dark:border-white/10">
                  <tr>
                    <th className="py-2 pr-3">Pair</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Side</th>
                    <th className="py-2 pr-3">Lots</th>
                    <th className="py-2 pr-3">Price</th>
                    <th className="py-2 text-right">Cancel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                  {pendingOrders.map((o) => (
                    <tr key={o.order_id} className="hover:bg-slate-50 dark:hover:bg-white/[0.02]">
                      <td className="py-2 pr-3 text-slate-900 dark:text-white font-bold">{o.symbol}</td>
                      <td className="py-2 pr-3 uppercase text-amber-700 dark:text-amber-300 font-semibold">{o.order_type}</td>
                      <td className="py-2 pr-3 uppercase text-slate-700 dark:text-slate-200">{o.side}</td>
                      <td className="py-2 pr-3 text-slate-800 dark:text-slate-200">{o.volume}</td>
                      <td className="py-2 pr-3 text-slate-800 dark:text-slate-200">{o.price}</td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(o.order_id)}
                          className="text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4 inline" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {activeTab === 'bots' && (
          bots.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-5 text-center">No Forex bots deployed yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {bots.map((b) => (
                <div
                  key={b.id}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{b.name}</p>
                      {b.config?.require_footprint_confirmation && (
                        <span
                          title={`Footprint Order-Flow Filter (${b.config?.footprint_confirm_mode || 'balanced'})`}
                          className="px-1 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[8px] font-mono font-black uppercase shrink-0"
                        >
                          FP
                        </span>
                      )}
                      {b.config?.require_session_vwap_gate && (
                        <span
                          title={`Session VWAP ±${b.config?.session_vwap_max_sigma || 2.0}σ Guard`}
                          className="px-1 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-sky-700 dark:text-sky-300 text-[8px] font-mono font-black uppercase shrink-0"
                        >
                          VWAP
                        </span>
                      )}
                      {b.config?.require_regime_gate && (
                        <span
                          title={`Hurst Regime & ADR Gate (${b.config?.regime_gate_mode || 'auto'})`}
                          className="px-1 py-0.5 rounded bg-violet-500/15 border border-violet-500/35 text-violet-700 dark:text-violet-300 text-[8px] font-mono font-black uppercase shrink-0"
                        >
                          REG
                        </span>
                      )}
                      {b.config?.require_toxicity_gate && (
                        <span
                          title={`Spread-Toxicity & VPIN Auto-Pause (${b.config?.toxicity_gate_mode || 'balanced'})`}
                          className="px-1 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[8px] font-mono font-black uppercase shrink-0"
                        >
                          VPIN
                        </span>
                      )}
                      {b.config?.require_hawkes_gate && (
                        <span
                          title={`Hawkes Burst & Iceberg Wall Gate (${b.config?.hawkes_gate_mode || 'balanced'})`}
                          className="px-1 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-700 dark:text-cyan-300 text-[8px] font-mono font-black uppercase shrink-0"
                        >
                          HWK
                        </span>
                      )}
                      {b.config?.require_smt_gate && (
                        <span
                          title={`Auto SMT Divergence & 8-FX Strength Gate (${b.config?.smt_gate_mode || 'balanced'})`}
                          className="px-1 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300 text-[8px] font-mono font-black uppercase shrink-0"
                        >
                          SMT
                        </span>
                      )}
                      {b.config?.require_heatmap_gate && (
                        <span
                          title={`Bookmap Liquidity Magnet & Wall Gate (${b.config?.heatmap_gate_mode || 'balanced'})`}
                          className="px-1 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-[#D4AF37] text-[8px] font-mono font-black uppercase shrink-0"
                        >
                          HEAT
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      {b.broker.toUpperCase()} · {b.pair} · {b.lot_size}L
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleBot(b)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                      b.status === 'active'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                    }`}
                  >
                    {b.status === 'active' ? 'Stop' : 'Start'}
                  </button>
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'history' && (
          tradeHistory.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-5 text-center">No closed or historical trades recorded yet.</p>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="md:hidden space-y-2">
                {tradeHistory.map((tr) => (
                  <div
                    key={tr.id}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-white/[0.025] border border-slate-200 dark:border-white/10 flex items-center justify-between gap-2 text-xs font-mono tabular-nums"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{tr.pair}</span>
                        <span className={tr.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-600 dark:text-rose-400 font-bold'}>
                          {tr.side} {tr.lot_size}L
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {tr.entry_price} → {tr.exit_price ?? '-'} · {tr.status}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`font-bold ${tr.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        ${tr.pnl.toFixed(2)}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">{tr.pips_gained}p</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs font-mono tabular-nums">
                  <thead className="text-[10px] text-slate-500 dark:text-slate-400 uppercase border-b border-slate-200 dark:border-white/10">
                    <tr>
                      <th className="py-2 pr-3">Pair</th>
                      <th className="py-2 pr-3">Side</th>
                      <th className="py-2 pr-3">Lots</th>
                      <th className="py-2 pr-3">Entry → Exit</th>
                      <th className="py-2 pr-3">Pips</th>
                      <th className="py-2 pr-3">PnL</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/5">
                    {tradeHistory.map((tr) => (
                      <tr key={tr.id}>
                        <td className="py-1.5 pr-3 font-bold text-slate-900 dark:text-white">{tr.pair}</td>
                        <td className={`py-1.5 pr-3 font-semibold ${tr.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{tr.side}</td>
                        <td className="py-1.5 pr-3 text-slate-800 dark:text-slate-200">{tr.lot_size}</td>
                        <td className="py-1.5 pr-3 text-slate-600 dark:text-slate-300">
                          {tr.entry_price} → {tr.exit_price ?? '-'}
                        </td>
                        <td className="py-1.5 pr-3 text-slate-800 dark:text-slate-200">{tr.pips_gained}</td>
                        <td className={`py-1.5 pr-3 font-bold ${tr.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          ${tr.pnl.toFixed(2)}
                        </td>
                        <td className="py-1.5 text-[10px] text-slate-500 dark:text-slate-400">{tr.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        )}

        {activeTab === 'hmr' && (
          hmrPeriods.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-5 text-center">
              No active High Margin Requirement (HMR) periods detected on your Exness account.
            </p>
          ) : (
            <div className="space-y-2">
              {hmrPeriods.map((h) => (
                <div
                  key={h.period_id}
                  className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                >
                  <div>
                    <span className="font-bold text-amber-800 dark:text-amber-300">{h.instruments.join(', ')}</span>
                    <span className="ml-2 text-slate-700 dark:text-slate-300">Leverage Cap: 1:{h.leverage}</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {h.start_time} → {h.end_time}
                  </span>
                </div>
              ))}
            </div>
          )
        )}
      </div>
      )}
    </div>
  );
};

export const ForexPositionsPanel = React.memo(ForexPositionsPanelInner);

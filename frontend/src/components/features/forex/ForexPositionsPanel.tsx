import React, { useState } from 'react';
import { AlertTriangle, Bot, History, Layers, Shield, XCircle } from 'lucide-react';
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
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<TabId>('positions');
  const [busyId, setBusyId] = useState<string | null>(null);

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

  const tabs: { id: TabId; label: string; count: number; icon: React.ReactNode }[] = [
    { id: 'positions', label: 'Open Positions', count: positions.length, icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'orders', label: 'Pending Orders', count: pendingOrders.length, icon: <Shield className="w-3.5 h-3.5" /> },
    { id: 'bots', label: 'Active FX Bots', count: bots.filter((b) => b.status === 'active').length, icon: <Bot className="w-3.5 h-3.5" /> },
    { id: 'history', label: 'Trade Journal', count: tradeHistory.length, icon: <History className="w-3.5 h-3.5" /> },
    { id: 'hmr', label: 'HMR Alerts', count: hmrPeriods.length, icon: <AlertTriangle className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="rounded-2xl bg-[#070b14] border border-white/10 overflow-hidden flex flex-col">
      <div className="flex items-center gap-1 px-3 py-2 border-b border-white/10 bg-white/[0.02] overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === t.id
                ? 'bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/40'
                : 'text-slate-400 hover:text-white hover:bg-white/5 border border-transparent'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
            <span className="px-1.5 py-0.2 rounded bg-white/10 text-[10px]">{t.count}</span>
          </button>
        ))}
      </div>

      <div className="p-3 overflow-x-auto max-h-56 custom-scrollbar">
        {activeTab === 'positions' && (
          positions.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-6 text-center">
              No open Forex positions. Use the Floating Trade Ticket or deploy an FX Bot.
            </p>
          ) : (
            <table className="w-full text-left text-xs font-mono">
              <thead className="text-[10px] text-slate-400 uppercase border-b border-white/10">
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
              <tbody className="divide-y divide-white/5">
                {positions.map((pos) => (
                  <tr key={pos.position_id} className="hover:bg-white/[0.02]">
                    <td className="py-2 pr-3 font-bold text-white">
                      {pos.symbol}
                      {pos.is_paper && (
                        <span className="ml-1.5 text-[9px] px-1 rounded bg-cyan-500/15 text-cyan-400">PAPER</span>
                      )}
                    </td>
                    <td className={`py-2 pr-3 font-bold uppercase ${pos.side === 'buy' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {pos.side}
                    </td>
                    <td className="py-2 pr-3 text-slate-200">{pos.volume}</td>
                    <td className="py-2 pr-3 text-slate-300">{pos.open_price}</td>
                    <td className="py-2 pr-3 text-[11px] text-slate-400">
                      {pos.stop_loss ?? '-'} / {pos.take_profit ?? '-'}
                    </td>
                    <td className={`py-2 pr-3 font-bold ${pos.unrealized_pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {pos.unrealized_pnl >= 0 ? '+' : ''}${pos.unrealized_pnl.toFixed(2)}
                      {pos.pips !== undefined && <span className="text-[10px] opacity-80 ml-1">({pos.pips}p)</span>}
                    </td>
                    <td className="py-2 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyId === `be-${pos.position_id}`}
                        onClick={() => handleBreakeven(pos)}
                        className="px-2 py-1 rounded bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/30 text-[10px] cursor-pointer"
                      >
                        Breakeven
                      </button>
                      <button
                        type="button"
                        disabled={busyId === pos.position_id}
                        onClick={() => handleClosePosition(pos)}
                        className="px-2 py-1 rounded bg-rose-500/20 text-rose-300 hover:bg-rose-500 hover:text-white text-[10px] cursor-pointer"
                      >
                        Close
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {activeTab === 'orders' && (
          pendingOrders.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-6 text-center">No pending limit or stop orders.</p>
          ) : (
            <table className="w-full text-left text-xs font-mono">
              <thead className="text-[10px] text-slate-400 uppercase border-b border-white/10">
                <tr>
                  <th className="py-2 pr-3">Pair</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Side</th>
                  <th className="py-2 pr-3">Lots</th>
                  <th className="py-2 pr-3">Price</th>
                  <th className="py-2 text-right">Cancel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {pendingOrders.map((o) => (
                  <tr key={o.order_id}>
                    <td className="py-2 pr-3 text-white font-bold">{o.symbol}</td>
                    <td className="py-2 pr-3 uppercase text-amber-300">{o.order_type}</td>
                    <td className="py-2 pr-3 uppercase text-slate-200">{o.side}</td>
                    <td className="py-2 pr-3">{o.volume}</td>
                    <td className="py-2 pr-3">{o.price}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleCancelOrder(o.order_id)}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {activeTab === 'bots' && (
          bots.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-6 text-center">No Forex bots deployed yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {bots.map((b) => (
                <div
                  key={b.id}
                  className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">{b.name}</p>
                    <p className="text-[10px] font-mono text-slate-400">
                      {b.broker.toUpperCase()} · {b.pair} · {b.lot_size}L
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleBot(b)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                      b.status === 'active'
                        ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                        : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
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
            <p className="text-xs font-mono text-slate-500 py-6 text-center">No closed or historical trades recorded yet.</p>
          ) : (
            <table className="w-full text-left text-xs font-mono">
              <thead className="text-[10px] text-slate-400 uppercase border-b border-white/10">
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
              <tbody className="divide-y divide-white/5">
                {tradeHistory.map((tr) => (
                  <tr key={tr.id}>
                    <td className="py-1.5 pr-3 font-bold text-white">{tr.pair}</td>
                    <td className={`py-1.5 pr-3 ${tr.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>{tr.side}</td>
                    <td className="py-1.5 pr-3">{tr.lot_size}</td>
                    <td className="py-1.5 pr-3 text-slate-300">
                      {tr.entry_price} → {tr.exit_price ?? '-'}
                    </td>
                    <td className="py-1.5 pr-3">{tr.pips_gained}</td>
                    <td className={`py-1.5 pr-3 font-bold ${tr.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ${tr.pnl.toFixed(2)}
                    </td>
                    <td className="py-1.5 text-[10px] text-slate-400">{tr.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {activeTab === 'hmr' && (
          hmrPeriods.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-6 text-center">
              No active High Margin Requirement (HMR) periods detected on your Exness account.
            </p>
          ) : (
            <div className="space-y-2">
              {hmrPeriods.map((h) => (
                <div
                  key={h.period_id}
                  className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs font-mono"
                >
                  <div>
                    <span className="font-bold text-amber-300">{h.instruments.join(', ')}</span>
                    <span className="ml-2 text-slate-300">Leverage Cap: 1:{h.leverage}</span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {h.start_time} → {h.end_time}
                  </span>
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
};

export const ForexPositionsPanel = React.memo(ForexPositionsPanelInner);

import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Crosshair,
  DollarSign,
  KeyRound,
  Percent,
  ShieldAlert,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import Button from '@/components/common/Button';
import { ForexBrokerModal } from '@/components/features/forex/ForexBrokerModal';
import {
  ForexBotRecord,
  ForexBrokerAccount,
  ForexDashboardMetrics,
  forexService,
} from '@/services/forexService';

const MetricCard = ({ title, value, subtext, icon, trend, isWarning = false }: any) => (
  <motion.div
    whileHover={{ y: -4 }}
    className={`p-6 rounded-2xl border ${
      isWarning
        ? 'bg-red-500/10 border-red-500/20'
        : 'bg-white/5 dark:bg-[#0A101D]/92 border-gray-200 dark:border-white/10'
    }`}
  >
    <div className="flex justify-between items-start mb-4">
      <div className={`p-3 rounded-lg ${isWarning ? 'bg-red-500/20 text-red-500' : 'bg-[#D4AF37]/20 text-[#D4AF37]'}`}>
        {icon}
      </div>
      {trend && (
        <span className={`flex items-center text-sm font-bold ${trend === 'up' ? 'text-emerald-500' : 'text-red-500'}`}>
          {trend === 'up' ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
        </span>
      )}
    </div>
    <div>
      <h3 className="text-gray-500 dark:text-gray-400 text-sm font-medium mb-1">{title}</h3>
      <p className={`text-2xl font-bold ${isWarning ? 'text-red-500' : 'text-slate-900 dark:text-white'}`}>{value}</p>
      {subtext && <p className="text-xs text-gray-400 mt-2">{subtext}</p>}
    </div>
  </motion.div>
);

const CurrencyStrengthMeter = () => {
  const currencies = [
    { name: 'USD', strength: 82, color: 'bg-emerald-500' },
    { name: 'EUR', strength: 48, color: 'bg-amber-500' },
    { name: 'JPY', strength: 24, color: 'bg-red-500' },
    { name: 'GBP', strength: 68, color: 'bg-emerald-400' },
    { name: 'CHF', strength: 61, color: 'bg-emerald-400' },
    { name: 'AUD', strength: 35, color: 'bg-orange-400' },
  ];

  return (
    <div className="p-6 rounded-2xl border bg-white/5 dark:bg-[#0A101D]/80 border-gray-200 dark:border-white/10">
      <div className="flex items-center justify-between mb-6">
        <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <BarChart2 className="text-[#D4AF37]" size={20} />
          Session Currency Strength
        </h3>
        <span className="text-xs px-2 py-1 bg-[#D4AF37]/10 text-[#D4AF37] rounded-md font-mono">15m Matrix</span>
      </div>
      <div className="space-y-4">
        {currencies.map((c) => (
          <div key={c.name} className="flex items-center gap-4">
            <span className="w-10 text-sm font-bold text-gray-500 dark:text-gray-300">{c.name}</span>
            <div className="flex-1 h-3 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${c.strength}%` }}
                transition={{ duration: 0.8, ease: 'easeOut' }}
                className={`h-full ${c.color}`}
              />
            </div>
            <span className="w-8 text-right text-xs font-mono text-gray-400">{c.strength}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const ForexDashboard: React.FC = () => {
  const [metrics, setMetrics] = useState<ForexDashboardMetrics>({
    floating_pnl: 0,
    floating_pips: 0,
    margin_level_percent: 0,
    free_margin: 0,
    balance: 0,
    equity: 0,
    daily_swap_fees: 0,
    active_bots_count: 0,
    total_bots_count: 0,
    connected_brokers_count: 0,
    active_broker: 'exness',
    is_simulated: true,
  });
  const [bots, setBots] = useState<ForexBotRecord[]>([]);
  const [brokers, setBrokers] = useState<ForexBrokerAccount[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isBrokerModalOpen, setIsBrokerModalOpen] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [m, b, accts] = await Promise.all([
        forexService.getDashboardMetrics(),
        forexService.listBots(),
        forexService.listBrokers(),
      ]);
      setMetrics(m);
      setBots(b);
      setBrokers(accts);
    } catch (err) {
      console.error('Failed to load Forex dashboard', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const timer = window.setInterval(() => {
      if (!document.hidden) loadAll();
    }, 15000);
    const onVisChange = () => {
      if (!document.hidden) loadAll();
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [loadAll]);

  const handleEmergencyStop = async () => {
    if (!window.confirm('WARNING: This will halt all active Forex bots. Continue?')) return;
    await forexService.emergencyStopAll();
    loadAll();
  };

  const toggleStatus = async (bot: ForexBotRecord) => {
    const next = bot.status === 'active' ? 'stopped' : 'active';
    await forexService.updateBotStatus(bot.id, next);
    loadAll();
  };

  const deleteBot = async (botId: number) => {
    if (!window.confirm('Delete this Forex bot permanently?')) return;
    await forexService.deleteBot(botId);
    loadAll();
  };

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-6 pb-8">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-3">
            <Crosshair className="text-[#D4AF37]" size={28} />
            Forex Institutional Command Desk
          </h1>
          <p className="text-gray-500 mt-1 text-sm">
            Unified Exness Trader API &amp; OANDA v20 multi-broker portfolio monitoring.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={() => setIsBrokerModalOpen(true)}
            className="bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/25 px-4 py-2 text-xs font-bold flex items-center gap-2"
          >
            <KeyRound size={15} />
            {brokers.length > 0 ? `Broker Vault (${brokers.length})` : 'Connect Exness / OANDA'}
          </Button>
          <Button
            onClick={handleEmergencyStop}
            className="bg-red-500/20 text-red-500 border border-red-500/30 hover:bg-red-500 hover:text-white px-4 py-2 text-xs font-bold flex items-center gap-2"
          >
            <ShieldAlert size={15} /> Emergency Halt
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        <MetricCard
          title="Floating PnL"
          value={`${metrics.floating_pnl >= 0 ? '+' : ''}$${metrics.floating_pnl.toFixed(2)}`}
          subtext={`${metrics.floating_pips >= 0 ? '+' : ''}${metrics.floating_pips} Pips · ${metrics.is_simulated ? 'Paper/Sim' : 'Live API'}`}
          icon={<DollarSign size={22} />}
          trend={metrics.floating_pnl >= 0 ? 'up' : 'down'}
        />
        <MetricCard
          title="Account Equity / Balance"
          value={`$${metrics.equity.toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
          subtext={`Balance: $${metrics.balance.toFixed(2)} · Free: $${metrics.free_margin.toFixed(2)}`}
          icon={<TrendingUp size={22} />}
        />
        <MetricCard
          title="Margin Level"
          value={metrics.margin_level_percent > 0 ? `${metrics.margin_level_percent.toFixed(1)}%` : '∞ Safe'}
          subtext={`Daily Swap: $${metrics.daily_swap_fees.toFixed(2)}`}
          icon={<Percent size={22} />}
          isWarning={metrics.margin_level_percent > 0 && metrics.margin_level_percent < 150}
        />
        <MetricCard
          title="Active Algo Fleet"
          value={`${metrics.active_bots_count} / ${metrics.total_bots_count}`}
          subtext={`${metrics.connected_brokers_count} Broker(s) Linked`}
          icon={<Activity size={22} />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <CurrencyStrengthMeter />

        <div className="p-6 rounded-2xl border bg-white/5 dark:bg-[#0A101D]/80 border-gray-200 dark:border-white/10">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Zap className="text-[#D4AF37]" size={20} />
              Active Algo Fleet
            </h3>
            <Button variant="outline" className="text-xs border-[#D4AF37] text-[#D4AF37]" onClick={loadAll}>
              Refresh
            </Button>
          </div>
          <div className="space-y-3">
            {isLoading ? (
              <p className="text-gray-500 text-sm">Loading fleet...</p>
            ) : bots.length === 0 ? (
              <p className="text-gray-500 text-sm">No Forex bots deployed yet.</p>
            ) : (
              bots.slice(0, 5).map((bot) => (
                <div
                  key={bot.id}
                  className="flex flex-col p-4 rounded-xl bg-gray-50 dark:bg-white/5 border border-gray-100 dark:border-white/5 gap-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-2 h-2 rounded-full ${bot.status === 'active' ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]' : 'bg-red-500'}`} />
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">{bot.name}</p>
                        <p className="text-xs text-gray-500">
                          {bot.broker.toUpperCase()} · {bot.pair} · {bot.strategy}
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className={`text-sm font-bold font-mono ${bot.total_pnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
                        {bot.total_pnl >= 0 ? '+' : ''}${bot.total_pnl.toFixed(2)}
                      </p>
                      <p className="text-xs text-gray-500 uppercase">{bot.status}</p>
                    </div>
                  </div>
                  <div className="flex justify-between items-center border-t border-white/5 pt-2">
                    <button
                      type="button"
                      onClick={() => deleteBot(bot.id)}
                      className="text-gray-500 hover:text-red-500 p-1 cursor-pointer"
                    >
                      <Trash2 size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleStatus(bot)}
                      className={`text-xs px-3 py-1 rounded-md font-bold cursor-pointer ${
                        bot.status === 'active'
                          ? 'bg-red-500/20 text-red-500 hover:bg-red-500/30'
                          : 'bg-emerald-500/20 text-emerald-500 hover:bg-emerald-500/30'
                      }`}
                    >
                      {bot.status === 'active' ? 'STOP BOT' : 'START BOT'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <ForexBrokerModal
        isOpen={isBrokerModalOpen}
        onClose={() => setIsBrokerModalOpen(false)}
        accounts={brokers}
        onRefresh={loadAll}
      />
    </motion.div>
  );
};

export default ForexDashboard;

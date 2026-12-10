import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { X, Zap, Sliders, ShieldAlert, Globe } from 'lucide-react';
import Button from '@/components/common/Button';
import { ForexBrokerAccount, forexService } from '@/services/forexService';
import { ForexBotGeneralTab } from './ForexBotGeneralTab';
import { ForexBotRiskTab } from './ForexBotRiskTab';
import { ForexBotFilterTab } from './ForexBotFilterTab';

interface ForexBotLabModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  brokerAccounts?: ForexBrokerAccount[];
}

const ForexBotLabModal: React.FC<ForexBotLabModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  brokerAccounts = [],
}) => {
  const [activeTab, setActiveTab] = useState<'general' | 'risk' | 'filters'>('general');
  const [isDeploying, setIsDeploying] = useState(false);

  // Broker routing
  const [broker, setBroker] = useState<'exness' | 'oanda'>('exness');
  const [brokerAccountId, setBrokerAccountId] = useState<number | null>(null);
  const [isPaperTrading, setIsPaperTrading] = useState<boolean>(true);
  const [timeframe, setTimeframe] = useState<string>('15m');

  // General Tab State
  const [botName, setBotName] = useState('My Forex Algo');
  const [pair, setPair] = useState('EUR/USD');
  const [lotSize, setLotSize] = useState(0.1);
  const [leverage, setLeverage] = useState(100);
  const [selectedStrategy, setSelectedStrategy] = useState<string>('SMC OrderBlock FX');

  // Risk Tab State
  const [maxDrawdown, setMaxDrawdown] = useState(5.0);
  const [stopLoss, setStopLoss] = useState(25);
  const [takeProfit, setTakeProfit] = useState(50);
  const [enableTrailingStop, setEnableTrailingStop] = useState(false);
  const [trailingDistance, setTrailingDistance] = useState(20);
  const [enableBreakeven, setEnableBreakeven] = useState(true);
  const [breakevenTrigger, setBreakevenTrigger] = useState(15);

  // Filter Tab State
  const [useNewsFilter, setUseNewsFilter] = useState(true);
  const [maxSpread, setMaxSpread] = useState(2.5);
  const [sessions, setSessions] = useState({ london: true, ny: true, tokyo: false, sydney: false });
  const [enableAiTrend, setEnableAiTrend] = useState(false);
  const [requireFootprint, setRequireFootprint] = useState(true);
  const [footprintMode, setFootprintMode] = useState<'balanced' | 'strict'>('balanced');
  const [requireSessionVwap, setRequireSessionVwap] = useState(false);
  const [sessionVwapMaxSigma, setSessionVwapMaxSigma] = useState(2.0);
  const [requireRegimeGate, setRequireRegimeGate] = useState(false);
  const [regimeGateMode, setRegimeGateMode] = useState<'auto' | 'trend_only' | 'mean_revert_only' | 'avoid_chop'>('auto');
  const [requireToxicityGate, setRequireToxicityGate] = useState(false);
  const [toxicityGateMode, setToxicityGateMode] = useState<'balanced' | 'strict' | 'vacuum_only'>('balanced');
  const [toxicityMaxVpin, setToxicityMaxVpin] = useState(70);
  const [toxicityMaxSpreadZ, setToxicityMaxSpreadZ] = useState(2.5);
  const [requireHawkesGate, setRequireHawkesGate] = useState(false);
  const [hawkesGateMode, setHawkesGateMode] = useState<'balanced' | 'burst_confirm' | 'iceberg_guard'>('balanced');
  const [requireSmtGate, setRequireSmtGate] = useState(false);
  const [smtGateMode, setSmtGateMode] = useState<'balanced' | 'smt_strict' | 'strength_align'>('balanced');
  const [requireHeatmapGate, setRequireHeatmapGate] = useState(false);
  const [heatmapGateMode, setHeatmapGateMode] = useState<'balanced' | 'magnet_align' | 'avoid_wall'>('balanced');

  if (!isOpen) return null;

  const matchingAccounts = brokerAccounts.filter((a) => a.broker.toLowerCase() === broker);

  const handleDeploy = async () => {
    setIsDeploying(true);
    try {
      await forexService.createBot({
        name: botName,
        pair: pair.replace(' (Gold)', ''),
        strategy: selectedStrategy || 'SMC OrderBlock FX',
        broker,
        broker_account_id: isPaperTrading ? null : brokerAccountId ?? matchingAccounts[0]?.id ?? null,
        timeframe,
        lot_size: lotSize,
        leverage,
        max_drawdown_percent: maxDrawdown,
        use_news_filter: useNewsFilter,
        max_spread_pips: maxSpread,
        default_stop_loss: stopLoss,
        default_take_profit: takeProfit,
        is_paper_trading: isPaperTrading,
        config: {
          stop_loss_pips: stopLoss,
          take_profit_pips: takeProfit,
          trailing_stop: enableTrailingStop ? trailingDistance : 0,
          breakeven_trigger: enableBreakeven ? breakevenTrigger : 0,
          trading_sessions: sessions,
          ai_trend_filter: enableAiTrend,
          require_footprint_confirmation: requireFootprint,
          footprint_confirm_mode: footprintMode,
          require_session_vwap_gate: requireSessionVwap,
          session_vwap_anchor: 'session',
          session_vwap_max_sigma: sessionVwapMaxSigma,
          require_regime_gate: requireRegimeGate,
          regime_gate_mode: regimeGateMode,
          require_toxicity_gate: requireToxicityGate,
          toxicity_gate_mode: toxicityGateMode,
          toxicity_max_vpin: toxicityMaxVpin,
          toxicity_max_spread_z: toxicityMaxSpreadZ,
          require_hawkes_gate: requireHawkesGate,
          hawkes_gate_mode: hawkesGateMode,
          hawkes_sensitivity: 'balanced',
          require_smt_gate: requireSmtGate,
          smt_gate_mode: smtGateMode,
          require_heatmap_gate: requireHeatmapGate,
          heatmap_gate_mode: heatmapGateMode,
        },
      });
      onSuccess();
    } catch (error: any) {
      console.error(error);
      alert(error?.response?.data?.detail || 'Error deploying bot.');
    } finally {
      setIsDeploying(false);
    }
  };

  const tabs = [
    { id: 'general', label: 'General & Broker', icon: Sliders },
    { id: 'risk', label: 'Risk Control', icon: ShieldAlert },
    { id: 'filters', label: 'AI & Filters', icon: Globe },
  ] as const;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="bg-[#0A101D] border border-white/10 rounded-3xl w-full max-w-5xl overflow-hidden shadow-2xl flex flex-col max-h-[95vh]"
      >
        <div className="p-6 border-b border-white/10 flex justify-between items-center bg-white/5">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Zap className="text-[#D4AF37]" size={24} />
              Initialize New Forex Unit
            </h2>
            <p className="text-sm text-gray-400 mt-1">Deploy on Exness Trader API, OANDA v20, or Paper Simulator</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-white p-2 rounded-full hover:bg-white/10">
            <X size={24} />
          </button>
        </div>

        <div className="flex border-b border-white/10 bg-black/20">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 py-4 px-6 flex items-center justify-center gap-2 text-sm font-semibold transition-all border-b-2 ${
                  isActive
                    ? 'border-[#D4AF37] text-[#D4AF37] bg-[#D4AF37]/5'
                    : 'border-transparent text-gray-400 hover:text-white'
                }`}
              >
                <Icon size={18} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="p-6 overflow-y-auto flex-1 custom-scrollbar space-y-6">
          {activeTab === 'general' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-4 rounded-2xl bg-white/5 border border-white/10">
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Broker Venue</label>
                  <select
                    value={broker}
                    onChange={(e) => setBroker(e.target.value as 'exness' | 'oanda')}
                    className="w-full bg-black/40 border border-white/10 rounded-xl p-2.5 text-sm text-white"
                  >
                    <option value="exness">Exness Trader API</option>
                    <option value="oanda">OANDA v20</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Execution Mode</label>
                  <select
                    value={isPaperTrading ? 'paper' : 'live'}
                    onChange={(e) => setIsPaperTrading(e.target.value === 'paper')}
                    className="w-full bg-black/40 border border-white/10 rounded-xl p-2.5 text-sm text-white"
                  >
                    <option value="paper">Paper Simulator</option>
                    <option value="live">Live Connected API</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Connected Account</label>
                  <select
                    disabled={isPaperTrading}
                    value={brokerAccountId ?? matchingAccounts[0]?.id ?? ''}
                    onChange={(e) => setBrokerAccountId(e.target.value ? Number(e.target.value) : null)}
                    className="w-full bg-black/40 border border-white/10 rounded-xl p-2.5 text-sm text-white disabled:opacity-40"
                  >
                    {matchingAccounts.length === 0 ? (
                      <option value="">Default / None linked</option>
                    ) : (
                      matchingAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.environment})
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-gray-400 mb-1">Timeframe</label>
                  <select
                    value={timeframe}
                    onChange={(e) => setTimeframe(e.target.value)}
                    className="w-full bg-black/40 border border-white/10 rounded-xl p-2.5 text-sm text-white"
                  >
                    {['1m', '5m', '15m', '30m', '1h', '4h'].map((tf) => (
                      <option key={tf} value={tf}>{tf}</option>
                    ))}
                  </select>
                </div>
              </div>

              <ForexBotGeneralTab
                botName={botName}
                setBotName={setBotName}
                pair={pair}
                setPair={setPair}
                lotSize={lotSize}
                setLotSize={setLotSize}
                leverage={leverage}
                setLeverage={setLeverage}
                selectedStrategy={selectedStrategy}
                setSelectedStrategy={setSelectedStrategy}
              />
            </>
          )}

          {activeTab === 'risk' && (
            <ForexBotRiskTab
              maxDrawdown={maxDrawdown}
              setMaxDrawdown={setMaxDrawdown}
              stopLoss={stopLoss}
              setStopLoss={setStopLoss}
              takeProfit={takeProfit}
              setTakeProfit={setTakeProfit}
              enableTrailingStop={enableTrailingStop}
              setEnableTrailingStop={setEnableTrailingStop}
              trailingDistance={trailingDistance}
              setTrailingDistance={setTrailingDistance}
              enableBreakeven={enableBreakeven}
              setEnableBreakeven={setEnableBreakeven}
              breakevenTrigger={breakevenTrigger}
              setBreakevenTrigger={setBreakevenTrigger}
            />
          )}

          {activeTab === 'filters' && (
            <ForexBotFilterTab
              useNewsFilter={useNewsFilter}
              setUseNewsFilter={setUseNewsFilter}
              maxSpread={maxSpread}
              setMaxSpread={setMaxSpread}
              sessions={sessions}
              setSessions={setSessions}
              enableAiTrend={enableAiTrend}
              setEnableAiTrend={setEnableAiTrend}
              requireFootprint={requireFootprint}
              setRequireFootprint={setRequireFootprint}
              footprintMode={footprintMode}
              setFootprintMode={setFootprintMode}
              requireSessionVwap={requireSessionVwap}
              setRequireSessionVwap={setRequireSessionVwap}
              sessionVwapMaxSigma={sessionVwapMaxSigma}
              setSessionVwapMaxSigma={setSessionVwapMaxSigma}
              requireRegimeGate={requireRegimeGate}
              setRequireRegimeGate={setRequireRegimeGate}
              regimeGateMode={regimeGateMode}
              setRegimeGateMode={setRegimeGateMode}
              requireToxicityGate={requireToxicityGate}
              setRequireToxicityGate={setRequireToxicityGate}
              toxicityGateMode={toxicityGateMode}
              setToxicityGateMode={setToxicityGateMode}
              toxicityMaxVpin={toxicityMaxVpin}
              setToxicityMaxVpin={setToxicityMaxVpin}
              toxicityMaxSpreadZ={toxicityMaxSpreadZ}
              setToxicityMaxSpreadZ={setToxicityMaxSpreadZ}
              requireHawkesGate={requireHawkesGate}
              setRequireHawkesGate={setRequireHawkesGate}
              hawkesGateMode={hawkesGateMode}
              setHawkesGateMode={setHawkesGateMode}
              requireSmtGate={requireSmtGate}
              setRequireSmtGate={setRequireSmtGate}
              smtGateMode={smtGateMode}
              setSmtGateMode={setSmtGateMode}
              requireHeatmapGate={requireHeatmapGate}
              setRequireHeatmapGate={setRequireHeatmapGate}
              heatmapGateMode={heatmapGateMode}
              setHeatmapGateMode={setHeatmapGateMode}
            />
          )}
        </div>

        <div className="p-6 border-t border-white/10 bg-black/40 flex justify-between items-center">
          <div className="text-xs text-gray-400">
            Venue: <span className="text-[#D4AF37] font-bold uppercase">{broker}</span> · Mode:{' '}
            <span className="text-white font-bold">{isPaperTrading ? 'Paper' : 'Live API'}</span>
          </div>
          <div className="flex gap-3">
            <Button variant="outline" onClick={onClose} className="border-white/10 text-gray-400">
              Cancel
            </Button>
            <Button
              onClick={handleDeploy}
              disabled={isDeploying}
              className="bg-gradient-to-r from-[#D4AF37] to-[#B8942E] text-slate-900 font-bold px-8 border-none"
            >
              {isDeploying ? 'Deploying...' : 'Deploy Live Algorithm'}
            </Button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};

export default ForexBotLabModal;

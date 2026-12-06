import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Calendar, Clock, RefreshCw, Search } from 'lucide-react';
import Button from '@/components/common/Button';
import { forexService } from '@/services/forexService';

const ImpactBadge = ({ level }: { level: 'High' | 'Medium' | 'Low' }) => {
  const styles = {
    High: 'bg-red-500/10 text-red-500 border-red-500/20',
    Medium: 'bg-orange-500/10 text-orange-500 border-orange-500/20',
    Low: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
  };
  return (
    <span className={`px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded border ${styles[level] || styles.Low}`}>
      {level} Impact
    </span>
  );
};

const ForexCalendar: React.FC = () => {
  const [events, setEvents] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [showHigh, setShowHigh] = useState(true);
  const [showMedium, setShowMedium] = useState(true);
  const [showLow, setShowLow] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadCalendar = async () => {
    setLoading(true);
    try {
      const list = await forexService.getEconomicCalendar();
      setEvents(list);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCalendar();
  }, []);

  const filtered = events.filter((ev) => {
    if (ev.impact === 'High' && !showHigh) return false;
    if (ev.impact === 'Medium' && !showMedium) return false;
    if (ev.impact === 'Low' && !showLow) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        String(ev.title || '').toLowerCase().includes(q) ||
        String(ev.currency || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const nextHigh = events.find((e) => e.impact === 'High');

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-3">
            <Calendar className="text-[#D4AF37]" size={28} />
            Economic Calendar &amp; News Guard
          </h1>
          <p className="text-gray-500 mt-1 text-sm">
            Live macroeconomic calendar synced directly with your Forex bot RiskGuard blackout filter.
          </p>
        </div>

        <div className="flex items-center gap-4 bg-red-500/5 border border-red-500/20 px-4 py-2 rounded-xl">
          <Clock className="text-red-500 animate-pulse" size={20} />
          <div>
            <p className="text-[10px] text-red-400 font-bold uppercase">Next High Impact Release</p>
            <p className="text-sm font-mono text-white font-bold">
              {nextHigh ? `${nextHigh.currency} · ${nextHigh.title}` : 'No imminent event'}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 items-center justify-between p-4 rounded-2xl bg-white/5 dark:bg-[#0A101D]/80 border border-gray-200 dark:border-white/10">
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 text-gray-500" size={16} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search events or currency (USD, EUR)..."
              className="pl-9 pr-4 py-2 bg-white/5 border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-[#D4AF37] w-64"
            />
          </div>
          <Button variant="outline" onClick={loadCalendar} className="border-white/10 text-gray-300">
            <RefreshCw size={15} className="mr-2" /> Refresh
          </Button>
        </div>

        <div className="flex items-center gap-3 text-sm text-gray-400">
          <span>Impact:</span>
          <label className="flex items-center gap-1 cursor-pointer hover:text-white">
            <input type="checkbox" checked={showHigh} onChange={(e) => setShowHigh(e.target.checked)} className="accent-red-500" /> High
          </label>
          <label className="flex items-center gap-1 cursor-pointer hover:text-white">
            <input type="checkbox" checked={showMedium} onChange={(e) => setShowMedium(e.target.checked)} className="accent-orange-500" /> Medium
          </label>
          <label className="flex items-center gap-1 cursor-pointer hover:text-white">
            <input type="checkbox" checked={showLow} onChange={(e) => setShowLow(e.target.checked)} className="accent-emerald-500" /> Low
          </label>
        </div>
      </div>

      <div className="rounded-2xl bg-[#070b14] border border-white/10 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase font-mono text-gray-400 border-b border-white/10 bg-white/[0.02]">
            <tr>
              <th className="py-3 px-4">Date / Time</th>
              <th className="py-3 px-4">Currency</th>
              <th className="py-3 px-4">Event</th>
              <th className="py-3 px-4">Impact</th>
              <th className="py-3 px-4">Forecast</th>
              <th className="py-3 px-4">Previous</th>
              <th className="py-3 px-4">Bot Guard</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-gray-500 font-mono">
                  Loading economic calendar...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-gray-500 font-mono">
                  No matching events.
                </td>
              </tr>
            ) : (
              filtered.map((ev) => (
                <tr key={ev.id} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-4 font-mono text-xs text-gray-300">
                    {ev.date} · {ev.time}
                  </td>
                  <td className="py-3 px-4 font-bold text-[#D4AF37]">{ev.currency}</td>
                  <td className="py-3 px-4 text-white font-medium">{ev.title}</td>
                  <td className="py-3 px-4">
                    <ImpactBadge level={ev.impact} />
                  </td>
                  <td className="py-3 px-4 font-mono text-gray-300">{ev.forecast}</td>
                  <td className="py-3 px-4 font-mono text-gray-400">{ev.previous}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-mono px-2 py-0.5 rounded ${
                        ev.impact === 'High'
                          ? 'bg-red-500/15 text-red-400'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {ev.impact === 'High' ? '30m Blackout' : 'Active'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </motion.div>
  );
};

export default ForexCalendar;

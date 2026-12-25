import React from 'react';
import { Target, History, FastForward } from 'lucide-react';

export interface ForecastConfiguratorProps {
  forecastHorizon: number;
  setForecastHorizon: (val: number) => void;
  lookbackWindow: number;
  setLookbackWindow: (val: number) => void;
}

const ForecastConfigurator: React.FC<ForecastConfiguratorProps> = ({
  forecastHorizon,
  setForecastHorizon,
  lookbackWindow,
  setLookbackWindow
}) => {
  return (
    <div className="bg-white dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/50 rounded-xl p-4 mb-6 shadow-sm dark:shadow-none">
      <div className="flex items-center gap-2 mb-4">
        <Target className="w-5 h-5 text-purple-600 dark:text-purple-400" />
        <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Forecast & Lookback Window</h3>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-end">
        <div className="space-y-2 flex flex-col justify-between">
          <label className="flex items-center gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            <History className="w-4 h-4 shrink-0 text-purple-600 dark:text-purple-400" />
            <span>Lookback Window (Seq)</span>
          </label>
          <div className="relative">
            <input
              type="number"
              min="1"
              max="500"
              value={Number.isFinite(lookbackWindow) ? lookbackWindow : 30}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (Number.isFinite(v)) {
                  setLookbackWindow(Math.max(1, Math.min(500, v)));
                }
              }}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg pl-3 pr-20 py-2.5 text-slate-900 dark:text-white focus:outline-none focus:border-purple-500 transition-colors"
            />
            <span className="absolute right-3 top-2.5 text-slate-500 text-sm pointer-events-none">Candles</span>
          </div>
          <p className="text-xs text-slate-500">"Memory sequence of past {lookbackWindow} candles"</p>
        </div>

        <div className="space-y-2 flex flex-col justify-between">
          <label className="flex items-center gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            <FastForward className="w-4 h-4 shrink-0 text-cyan-600 dark:text-cyan-400" />
            <span>Forecast Horizon (Ahead)</span>
          </label>
          <div className="relative">
            <input
              type="number"
              min="1"
              max="100"
              value={Number.isFinite(forecastHorizon) ? forecastHorizon : 1}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10);
                if (Number.isFinite(v)) {
                  setForecastHorizon(Math.max(1, Math.min(100, v)));
                }
              }}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg pl-3 pr-20 py-2.5 text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500 transition-colors"
            />
            <span className="absolute right-3 top-2.5 text-slate-500 text-sm pointer-events-none">Candles</span>
          </div>
          <p className="text-xs text-slate-500">"Predicting the state of next {forecastHorizon} candles"</p>
        </div>
      </div>
    </div>
  );
};

export default ForecastConfigurator;

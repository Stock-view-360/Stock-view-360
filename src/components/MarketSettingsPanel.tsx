import React from 'react';
import { CheckCircle2, RotateCcw, Settings2, SlidersHorizontal } from 'lucide-react';
import type { ChartTimeframe, MarketId } from '../types/market.ts';
import {
  getDefaultMarketPrefs,
  MARKET_APP_THEMES,
  saveMarketPrefs,
  type MarketAppPrefs,
} from '../markets/themes.ts';
import { formatInr } from '../utils/formatters.ts';
import { AiSignalsSettingsCard } from './AiSignalsPanel.tsx';

interface MarketSettingsPanelProps {
  marketId: MarketId;
  prefs: MarketAppPrefs;
  onChangePrefs: (next: MarketAppPrefs) => void;
  onOpenGlobalSettings?: () => void;
}

const TIMEFRAMES: ChartTimeframe[] = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M'];
const ORDER_PRESETS = [5000, 10000, 25000, 50000, 100000];

export const MarketSettingsPanel: React.FC<MarketSettingsPanelProps> = ({
  marketId,
  prefs,
  onChangePrefs,
  onOpenGlobalSettings,
}) => {
  const theme = MARKET_APP_THEMES[marketId];
  const [savedNotice, setSavedNotice] = React.useState(false);

  const update = (patch: Partial<MarketAppPrefs>) => {
    const next = { ...prefs, ...patch };
    saveMarketPrefs(marketId, next);
    onChangePrefs(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <Settings2 className={`w-4 h-4 ${theme.accentText}`} />
            {theme.appTitle} Settings
          </h2>
          <p className="text-xs text-slate-500">
            Preferences below apply exclusively to {theme.shortBrand} and never alter the other 4 market apps.
          </p>
        </div>
        {savedNotice && (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#089981]">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Saved
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Default Chart Timeframe */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div className="text-sm font-bold text-slate-900">Default Chart Timeframe</div>
          <p className="text-xs text-slate-500">
            Select the default candle interval when opening charts in {theme.shortBrand}.
          </p>
          <div className="grid grid-cols-4 gap-2">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => update({ defaultTimeframe: tf })}
                className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors ${
                  prefs.defaultTimeframe === tf
                    ? theme.activeTab
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        {/* Display Currency & Quick Order Preset */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="space-y-2">
            <div className="text-sm font-bold text-slate-900">Chart Display Currency</div>
            <div className="grid grid-cols-2 gap-2">
              {(['INR', 'USD'] as const).map((curr) => (
                <button
                  key={curr}
                  type="button"
                  onClick={() => update({ displayCurrency: curr })}
                  className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors ${
                    prefs.displayCurrency === curr
                      ? theme.activeTab
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {curr === 'INR' ? '₹ INR (Rupee)' : '$ USD (Dollar)'}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="text-sm font-bold text-slate-900">Quick Demo Order Preset</div>
            <div className="flex flex-wrap gap-2">
              {ORDER_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => update({ quickOrderPresetInr: amt })}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-mono font-bold tabular-nums transition-colors ${
                    prefs.quickOrderPresetInr === amt
                      ? theme.activeTab
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {formatInr(amt, 0)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Default Indicators for this Market App */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
          <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <SlidersHorizontal className="w-4 h-4 text-slate-500" />
            Default Indicators
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { key: 'showMA', label: 'Moving Avg (MA)' },
                { key: 'showVolume', label: 'Volume Bars' },
                { key: 'showRSI', label: 'RSI (14)' },
                { key: 'showMACD', label: 'MACD (12,26,9)' },
              ] as const
            ).map((ind) => {
              const active = prefs[ind.key];
              return (
                <button
                  key={ind.key}
                  type="button"
                  onClick={() => update({ [ind.key]: !active })}
                  className={`min-h-[42px] px-3 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                    active
                      ? theme.activeTab
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <span className="truncate">{ind.label}</span>
                  <span className="text-[10px] ms-2">{active ? 'ON' : 'OFF'}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Session Details + Reset + Global Settings Link */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-1.5">
            <div className="text-sm font-bold text-slate-900">Market App Identity</div>
            <div className="text-xs text-slate-500 space-y-1">
              <div>Brand: <strong className="text-slate-900">{theme.shortBrand}</strong></div>
              <div>Session Hours: <strong className="text-slate-900 font-mono">{theme.sessionLabel}</strong></div>
              <div>Timezone: <strong className="text-slate-900">{theme.timezone}</strong></div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => update(getDefaultMarketPrefs(marketId))}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Defaults
            </button>
            {onOpenGlobalSettings && (
              <button
                type="button"
                onClick={onOpenGlobalSettings}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-bold ${theme.primaryBtn}`}
              >
                Account &amp; Language Settings
              </button>
            )}
          </div>
        </div>
      </div>

      <AiSignalsSettingsCard />
    </section>
  );
};

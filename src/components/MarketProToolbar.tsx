import React from 'react';
import { BellRing, Columns2, Play, SlidersHorizontal, Zap } from 'lucide-react';
import { useProSuite } from '../context/ProSuiteContext.tsx';
import type { MarketId } from '../types/market.ts';

interface MarketProToolbarProps {
  marketId: MarketId;
  symbol: string;
  name: string;
  currency: 'INR' | 'USD' | 'FX';
  currentPrice?: number;
  isMarketClosed?: boolean;
  splitOpen: boolean;
  onToggleSplit: () => void;
  onOpenReplay: () => void;
  surface?: 'light' | 'dark';
}

export const MarketProToolbar: React.FC<MarketProToolbarProps> = ({
  marketId,
  symbol,
  name,
  currency,
  currentPrice,
  isMarketClosed = false,
  splitOpen,
  onToggleSplit,
  onOpenReplay,
  surface = 'light',
}) => {
  const {
    enabled,
    replayEnabled,
    splitChartEnabled,
    alertsEnabled,
    openAlertsModal,
    setSuiteDrawerOpen,
    activeAlertCount,
  } = useProSuite();

  if (!enabled) return null;
  if (!replayEnabled && !splitChartEnabled && !alertsEnabled) return null;

  const isDark = surface === 'dark';

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
        isDark
          ? 'border-white/10 bg-[#0F172A]/85 text-slate-100'
          : 'border-emerald-200 bg-emerald-50/50 text-slate-900'
      }`}
    >
      <div className="flex items-center gap-2 text-xs font-extrabold min-w-0">
        <Zap className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
        <span className="truncate">Pro Lab</span>
        {isMarketClosed && replayEnabled && (
          <span className="hidden sm:inline text-[10.5px] font-semibold text-amber-700 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-lg">
            Closed · Try Replay Practice
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {replayEnabled && (
          <button
            type="button"
            onClick={onOpenReplay}
            className="min-h-[32px] px-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
          >
            <Play className="w-3 h-3" />
            Replay
          </button>
        )}

        {splitChartEnabled && (
          <button
            type="button"
            onClick={onToggleSplit}
            className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 border transition-colors ${
              splitOpen
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : isDark
                  ? 'bg-white/10 border-white/15 text-slate-100 hover:bg-white/15'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Columns2 className="w-3 h-3" />
            Split 2x
          </button>
        )}

        {alertsEnabled && (
          <button
            type="button"
            onClick={() =>
              openAlertsModal({
                market: marketId,
                symbol,
                name,
                currency,
                currentPrice,
              })
            }
            className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 border transition-colors ${
              isDark
                ? 'bg-white/10 border-white/15 text-slate-100 hover:bg-white/15'
                : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
            }`}
          >
            <BellRing className="w-3 h-3 text-blue-600" />
            Alert
            {activeAlertCount > 0 && (
              <span className="px-1 rounded bg-blue-600 text-white text-[9.5px] font-mono tabular-nums">
                {activeAlertCount}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setSuiteDrawerOpen(true)}
          aria-label="Pro Suite settings"
          className={`min-h-[32px] px-2 rounded-lg border inline-flex items-center justify-center transition-colors ${
            isDark
              ? 'bg-white/5 border-white/15 text-slate-300 hover:bg-white/15'
              : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

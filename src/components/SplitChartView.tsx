import React, { useMemo, useState } from 'react';
import { Columns2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { getProLabels } from '../utils/proLabels.ts';
import { InteractiveChart } from './InteractiveChart.tsx';
import type { ChartTimeframe, MarketId } from '../types/market.ts';

interface SplitChartViewProps {
  marketId: MarketId;
  currency: 'INR' | 'USD' | 'FX';
  availableSymbols: string[];
  onClose: () => void;
}

const DEFAULT_PAIRS: Record<MarketId, { left: string; right: string; leftTf: ChartTimeframe; rightTf: ChartTimeframe }> = {
  india: { left: 'NIFTY50', right: 'SENSEX', leftTf: '5m', rightTf: '5m' },
  us: { left: 'AAPL', right: 'NVDA', leftTf: '5m', rightTf: '5m' },
  bitcoin: { left: 'BTC', right: 'BTC', leftTf: '1m', rightTf: '15m' },
  crypto: { left: 'ETH', right: 'SOL', leftTf: '5m', rightTf: '5m' },
  forex: { left: 'EUR/USD', right: 'USD/INR', leftTf: '5m', rightTf: '5m' },
};

const TFS: ChartTimeframe[] = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1D'];

const INDEX_SYMBOLS = new Set(['NIFTY50', 'SENSEX', 'NIFTY100', 'NIFTY500', 'NASDAQ', 'SP500', 'DOWJONES']);

export const SplitChartView: React.FC<SplitChartViewProps> = ({
  marketId,
  currency,
  availableSymbols,
  onClose,
}) => {
  const defaults = DEFAULT_PAIRS[marketId];
  const symOptions = useMemo(() => {
    const uniq = Array.from(new Set([defaults.left, defaults.right, ...availableSymbols]));
    return uniq.filter(Boolean);
  }, [defaults, availableSymbols]);

  const [leftSym, setLeftSym] = useState(defaults.left);
  const [rightSym, setRightSym] = useState(defaults.right);
  const [leftTf, setLeftTf] = useState<ChartTimeframe>(defaults.leftTf);
  const [rightTf, setRightTf] = useState<ChartTimeframe>(defaults.rightTf);
  const { language } = useLanguage();
  const L = getProLabels(language);

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-3.5 sm:p-4 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
            <Columns2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
              {L.splitTitle}
            </h3>
            <p className="text-[10.5px] text-slate-500">
              {L.splitSub}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1"
        >
          <X className="w-3.5 h-3.5" />
          {L.closeSplit}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* Left Pane */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2 px-1">
            <select
              value={leftSym}
              onChange={(e) => setLeftSym(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-extrabold text-slate-900 font-mono"
            >
              {symOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={leftTf}
              onChange={(e) => setLeftTf(e.target.value as ChartTimeframe)}
              className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 font-mono"
            >
              {TFS.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>
          <InteractiveChart
            key={`split-L-${marketId}-${leftSym}-${leftTf}-${currency}`}
            marketId={marketId}
            symbol={leftSym}
            currency={currency}
            valueFormat={INDEX_SYMBOLS.has(leftSym.toUpperCase()) ? 'index' : 'currency'}
            timeframes={TFS}
            initialTimeframe={leftTf}
            height={280}
            compact
            assetName={leftSym}
          />
        </div>

        {/* Right Pane */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2 space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2 px-1">
            <select
              value={rightSym}
              onChange={(e) => setRightSym(e.target.value)}
              className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-extrabold text-slate-900 font-mono"
            >
              {symOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              value={rightTf}
              onChange={(e) => setRightTf(e.target.value as ChartTimeframe)}
              className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 font-mono"
            >
              {TFS.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </div>
          <InteractiveChart
            key={`split-R-${marketId}-${rightSym}-${rightTf}-${currency}`}
            marketId={marketId}
            symbol={rightSym}
            currency={currency}
            valueFormat={INDEX_SYMBOLS.has(rightSym.toUpperCase()) ? 'index' : 'currency'}
            timeframes={TFS}
            initialTimeframe={rightTf}
            height={280}
            compact
            assetName={rightSym}
          />
        </div>
      </div>
    </section>
  );
};

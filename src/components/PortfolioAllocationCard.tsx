import React, { useMemo, useState } from 'react';
import { Award, PieChart, Wallet } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { ClosedPosition, DemoPosition, EvaluatedPositionMetric } from '../types/market.ts';
import { formatInr, formatSignedPercent } from '../utils/formatters.ts';
import {
  computeAllocationSlices,
  loadSubWallets,
  saveSubWallets,
  type StrategySubWallet,
} from '../utils/subWallets.ts';

interface PortfolioAllocationCardProps {
  positions: DemoPosition[];
  positionMetrics: Record<string, EvaluatedPositionMetric>;
  availableCashInr: number;
  totalPortfolioInr: number;
  totalPnlPercent: number;
  closedPositions: ClosedPosition[];
}

export const PortfolioAllocationCard: React.FC<PortfolioAllocationCardProps> = ({
  positions,
  positionMetrics,
  availableCashInr,
  totalPortfolioInr,
  totalPnlPercent,
  closedPositions,
}) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [subWallets, setSubWallets] = useState<StrategySubWallet[]>(() => loadSubWallets());
  const [editingBudgets, setEditingBudgets] = useState(false);

  const slices = useMemo(() => {
    const posValues = positions.map((p) => {
      const m = positionMetrics[p.assetId];
      return {
        market: p.market,
        currentValueInr: m?.currentValueInr ?? p.usedMarginInr,
      };
    });
    return computeAllocationSlices(posValues, availableCashInr);
  }, [positions, positionMetrics, availableCashInr]);

  const donutSegments = useMemo(() => {
    const r = 42;
    const c = 2 * Math.PI * r;
    let offset = 0;
    return slices.map((s) => {
      const len = (s.pct / 100) * c;
      const seg = { ...s, dashArray: `${len} ${c - len}`, dashOffset: -offset };
      offset += len;
      return seg;
    });
  }, [slices]);

  const personalBest = useMemo(() => {
    if (closedPositions.length === 0) return null;
    const wins = closedPositions.filter((c) => c.realizedPnlInr > 0.005).length;
    const bestTrade = closedPositions.reduce(
      (best, cur) => (cur.realizedPnlInr > best.realizedPnlInr ? cur : best),
      closedPositions[0]
    );
    return {
      totalClosed: closedPositions.length,
      winRate: (wins / closedPositions.length) * 100,
      bestTrade,
    };
  }, [closedPositions]);

  const exposureByScope = (scope: StrategySubWallet['marketScope']) => {
    return positions.reduce((sum, p) => {
      const matches =
        scope === 'all'
          ? true
          : scope === 'crypto'
            ? p.market === 'crypto' || p.market === 'bitcoin'
            : p.market === scope;
      if (!matches) return sum;
      const m = positionMetrics[p.assetId];
      return sum + (m?.currentValueInr ?? p.usedMarginInr);
    }, 0);
  };

  const updateBudget = (id: string, val: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(val)));
    const next = subWallets.map((w) => (w.id === id ? { ...w, budgetPct: clamped } : w));
    setSubWallets(next);
    saveSubWallets(next);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Allocation Donut */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center gap-2">
          <PieChart className="w-4 h-4 text-blue-600" />
          <h3 className="text-xs font-extrabold text-slate-900">
            {isHindi ? 'पोर्टफ़ोलियो एलोकेशन' : 'Portfolio Allocation'}
          </h3>
        </div>
        <div className="flex items-center gap-4">
          <svg viewBox="0 0 110 110" className="w-24 h-24 shrink-0 -rotate-90">
            <circle cx="55" cy="55" r="42" fill="none" stroke="#E2E8F0" strokeWidth="14" />
            {donutSegments.map((seg) => (
              <circle
                key={seg.key}
                cx="55"
                cy="55"
                r="42"
                fill="none"
                stroke={seg.color}
                strokeWidth="14"
                strokeDasharray={seg.dashArray}
                strokeDashoffset={seg.dashOffset}
              />
            ))}
          </svg>
          <div className="flex-1 min-w-0 space-y-1.5 text-[11px]">
            {slices.slice(0, 6).map((s) => (
              <div key={s.key} className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: s.color }}
                  />
                  <span className="text-slate-700 font-semibold truncate">{s.label}</span>
                </span>
                <span className="font-mono font-bold text-slate-900 shrink-0">{s.pct}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Strategy Sub-Wallets */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-indigo-600" />
            <h3 className="text-xs font-extrabold text-slate-900">
              {isHindi ? 'स्ट्रैटेजी सब-वॉलेट' : 'Strategy Sub-Wallets'}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setEditingBudgets((v) => !v)}
            className="text-[11px] font-bold text-indigo-700 hover:underline"
          >
            {editingBudgets
              ? isHindi
                ? 'हो गया'
                : 'Done'
              : isHindi
                ? 'बजट बदलें'
                : 'Edit Budgets'}
          </button>
        </div>

        <div className="space-y-2.5 text-[11px]">
          {subWallets.map((w) => {
            const budgetInr = (totalPortfolioInr * w.budgetPct) / 100;
            const used = exposureByScope(w.marketScope);
            const pctUsed = budgetInr > 0 ? Math.min(100, (used / budgetInr) * 100) : 0;
            return (
              <div key={w.id} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">{w.name}</span>
                  {editingBudgets ? (
                    <label className="inline-flex items-center gap-1 font-mono">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={w.budgetPct}
                        onChange={(e) => updateBudget(w.id, Number(e.target.value))}
                        className="w-12 h-6 px-1 rounded border border-slate-300 text-end"
                      />
                      %
                    </label>
                  ) : (
                    <span className="font-mono text-slate-600" dir="ltr">
                      {formatInr(used, 0)} / {formatInr(budgetInr, 0)} ({w.budgetPct}%)
                    </span>
                  )}
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${pctUsed > 90 ? 'bg-amber-500' : 'bg-indigo-600'}`}
                    style={{ width: `${pctUsed}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Personal Best Benchmark (honest — no fake multi-user rankings) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <Award className="w-4 h-4 text-amber-500" />
          <h3 className="text-xs font-extrabold text-slate-900">
            {isHindi ? 'आपका पर्सनल रिकॉर्ड' : 'Personal Benchmark'}
          </h3>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs text-slate-500">{isHindi ? 'कुल डेमो रिटर्न' : 'Total Demo Return'}</span>
          <span
            dir="ltr"
            className={`text-lg font-extrabold font-mono ${
              totalPnlPercent >= 0 ? 'text-emerald-600' : 'text-red-600'
            }`}
          >
            {formatSignedPercent(totalPnlPercent)}
          </span>
        </div>
        {personalBest ? (
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2">
              <div className="text-[10px] font-sans text-slate-500">{isHindi ? 'विन-रेट' : 'Win Rate'}</div>
              <div className="font-bold text-slate-900">
                {personalBest.winRate.toFixed(1)}% ({personalBest.totalClosed})
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2">
              <div className="text-[10px] font-sans text-slate-500">{isHindi ? 'बेस्ट ट्रेड' : 'Best Trade'}</div>
              <div className="font-bold text-emerald-700 truncate">{personalBest.bestTrade.symbol}</div>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-slate-500">
            {isHindi
              ? 'पहला डेमो ट्रेड बंद करते ही आपका पर्सनल रिकॉर्ड दिखने लगेगा।'
              : 'Close your first demo trade to unlock personal win-rate milestones.'}
          </p>
        )}
        <p className="text-[10px] text-slate-400">
          {isHindi
            ? 'सार्वजनिक मल्टी-यूज़र लीडरबोर्ड के लिए प्राइवेसी ऑप्ट-इन बैकएंड आवश्यक है।'
            : 'Public multi-user leaderboard requires an opt-in backend ranking feed.'}
        </p>
      </div>
    </div>
  );
};

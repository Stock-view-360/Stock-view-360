import React, { useMemo, useState } from 'react';
import { Award, BookOpenCheck, Save, TrendingDown, TrendingUp } from 'lucide-react';
import { useProSuite, type JournalTag } from '../context/ProSuiteContext.tsx';
import type { ClosedPosition } from '../types/market.ts';
import { formatInr } from '../utils/formatters.ts';
import { computeJournalReport } from '../utils/journalAnalytics.ts';

interface TradeJournalPanelProps {
  closedPositions: ClosedPosition[];
}

const TAG_OPTIONS: JournalTag[] = [
  'Setup',
  'Breakout',
  'Reversal',
  'Scalp',
  'FOMO',
  'Disciplined',
];

export const TradeJournalPanel: React.FC<TradeJournalPanelProps> = ({ closedPositions }) => {
  const { journalNotes, saveJournalNote } = useProSuite();
  const report = useMemo(() => computeJournalReport(closedPositions), [closedPositions]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftTag, setDraftTag] = useState<JournalTag>('Setup');

  const startEdit = (cp: ClosedPosition) => {
    const existing = journalNotes[cp.id];
    setEditingId(cp.id);
    setDraftNote(existing?.note || '');
    setDraftTag(existing?.tag || 'Setup');
  };

  const commitEdit = (id: string) => {
    saveJournalNote(id, draftNote.trim(), draftTag);
    setEditingId(null);
  };

  const equitySvg = useMemo(() => {
    const pts = report.equityCurve;
    if (pts.length === 0) return null;
    const w = 420;
    const h = 110;
    const values = [0, ...pts.map((p) => p.cumulativePnlInr)];
    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const span = Math.max(1, maxV - minV);
    const xOf = (i: number) => (i / Math.max(1, values.length - 1)) * w;
    const yOf = (v: number) => h - 10 - ((v - minV) / span) * (h - 20);
    const lineD = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');
    const areaD = `${lineD} L${w},${h} L0,${h} Z`;
    const zeroY = yOf(0);
    const isPositive = report.netRealizedPnlInr >= 0;
    return { w, h, lineD, areaD, zeroY, isPositive };
  }, [report]);

  if (report.totalTrades === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
        <BookOpenCheck className="w-8 h-8 text-slate-400 mx-auto" />
        <h3 className="text-sm font-extrabold text-slate-800">Trade Journal Ready</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Close at least one demo trade to unlock your real Win Rate, Profit Factor, Equity Curve, Max Drawdown, and editable trade notes.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Scorecard */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="p-3 rounded-xl border border-slate-200 bg-white">
          <div className="text-[10.5px] font-semibold text-slate-500">Win Rate</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900">
            {report.winRatePct.toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-500 font-mono">
            {report.wins}W · {report.losses}L
          </div>
        </div>

        <div className="p-3 rounded-xl border border-slate-200 bg-white">
          <div className="text-[10.5px] font-semibold text-slate-500">Net Realized</div>
          <div
            className={`text-lg font-extrabold font-mono tabular-nums ${
              report.netRealizedPnlInr >= 0 ? 'text-emerald-600' : 'text-red-600'
            }`}
            dir="ltr"
          >
            {report.netRealizedPnlInr >= 0 ? '+' : ''}
            {formatInr(report.netRealizedPnlInr, 0)}
          </div>
        </div>

        <div className="p-3 rounded-xl border border-slate-200 bg-white">
          <div className="text-[10.5px] font-semibold text-slate-500">Profit Factor</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900">
            {report.profitFactor === null ? '∞' : report.profitFactor.toFixed(2)}
          </div>
        </div>

        <div className="p-3 rounded-xl border border-slate-200 bg-white">
          <div className="text-[10.5px] font-semibold text-slate-500">Avg Risk:Reward</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900">
            {report.riskRewardRatio === null ? '—' : `1:${report.riskRewardRatio.toFixed(2)}`}
          </div>
        </div>

        <div className="p-3 rounded-xl border border-slate-200 bg-white">
          <div className="text-[10.5px] font-semibold text-slate-500">Max Drawdown</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-red-600" dir="ltr">
            -{formatInr(report.maxDrawdownInr, 0)}
          </div>
        </div>

        <div className="p-3 rounded-xl border border-slate-200 bg-white">
          <div className="text-[10.5px] font-semibold text-slate-500">Expectancy / Trade</div>
          <div
            className={`text-lg font-extrabold font-mono tabular-nums ${
              report.expectancyInr >= 0 ? 'text-emerald-600' : 'text-red-600'
            }`}
            dir="ltr"
          >
            {report.expectancyInr >= 0 ? '+' : ''}
            {formatInr(report.expectancyInr, 0)}
          </div>
        </div>
      </div>

      {/* Equity Curve + Best/Worst */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-slate-900">Cumulative Equity Curve</h3>
            <span className="text-[11px] font-mono text-slate-500">{report.totalTrades} closed trades</span>
          </div>
          {equitySvg && (
            <svg viewBox={`0 0 ${equitySvg.w} ${equitySvg.h}`} className="w-full h-28 overflow-visible">
              <line
                x1={0}
                y1={equitySvg.zeroY}
                x2={equitySvg.w}
                y2={equitySvg.zeroY}
                stroke="#CBD5E1"
                strokeDasharray="4 4"
              />
              <path
                d={equitySvg.areaD}
                fill={equitySvg.isPositive ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)'}
              />
              <path
                d={equitySvg.lineD}
                fill="none"
                stroke={equitySvg.isPositive ? '#059669' : '#DC2626'}
                strokeWidth={2.5}
              />
            </svg>
          )}
        </div>

        <div className="space-y-2.5">
          {report.bestTrade && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
                <Award className="w-3.5 h-3.5" />
                Best Trade
              </div>
              <div className="text-sm font-extrabold font-mono text-slate-900">{report.bestTrade.symbol}</div>
              <div className="text-xs font-bold font-mono text-emerald-700" dir="ltr">
                +{formatInr(report.bestTrade.realizedPnlInr)}
              </div>
            </div>
          )}
          {report.worstTrade && (
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-red-800">
                <TrendingDown className="w-3.5 h-3.5" />
                Worst Trade
              </div>
              <div className="text-sm font-extrabold font-mono text-slate-900">{report.worstTrade.symbol}</div>
              <div className="text-xs font-bold font-mono text-red-700" dir="ltr">
                {formatInr(report.worstTrade.realizedPnlInr)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Breakdown by Market */}
      {report.byMarket.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
          <h3 className="text-xs font-extrabold text-slate-900">Performance by Market</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {report.byMarket.map((row) => (
              <div key={row.market} className="p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-[11px] font-extrabold uppercase text-slate-700">{row.market}</div>
                <div
                  className={`text-sm font-extrabold font-mono tabular-nums ${
                    row.netPnlInr >= 0 ? 'text-emerald-600' : 'text-red-600'
                  }`}
                  dir="ltr"
                >
                  {row.netPnlInr >= 0 ? '+' : ''}
                  {formatInr(row.netPnlInr, 0)}
                </div>
                <div className="text-[10px] text-slate-500 font-mono">
                  {row.trades} trades · {row.winRatePct.toFixed(0)}% win
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Editable Per-Trade Journal Entries */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-blue-600" />
          <h3 className="text-xs font-extrabold text-slate-900">
            Trade Notes &amp; Discipline Tags
          </h3>
        </div>

        <div className="space-y-2">
          {closedPositions.slice(0, 25).map((cp) => {
            const meta = journalNotes[cp.id];
            const isEditing = editingId === cp.id;
            const win = cp.realizedPnlInr >= 0;

            return (
              <div key={cp.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-extrabold font-mono text-slate-900">{cp.symbol}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">
                      {cp.positionSide} · {cp.market}
                    </span>
                    {meta?.tag && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                        {meta.tag}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-extrabold font-mono tabular-nums ${
                        win ? 'text-emerald-600' : 'text-red-600'
                      }`}
                      dir="ltr"
                    >
                      {win ? '+' : ''}
                      {formatInr(cp.realizedPnlInr)}
                    </span>
                    {!isEditing && (
                      <button
                        type="button"
                        onClick={() => startEdit(cp)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[10.5px] font-bold text-slate-700"
                      >
                        {meta ? 'Edit Note' : '+ Note'}
                      </button>
                    )}
                  </div>
                </div>

                {meta?.note && !isEditing && (
                  <p className="text-[11.5px] text-slate-600 bg-slate-50 rounded-lg px-2.5 py-1.5">
                    {meta.note}
                  </p>
                )}

                {isEditing && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap gap-1">
                      {TAG_OPTIONS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setDraftTag(tag)}
                          className={`px-2 py-0.5 rounded text-[10.5px] font-bold border ${
                            draftTag === tag
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                    <textarea
                      value={draftNote}
                      onChange={(e) => setDraftNote(e.target.value)}
                      rows={2}
                      placeholder="Why did you enter/exit? Lesson learned…"
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => commitEdit(cp.id)}
                        className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Save className="w-3 h-3" />
                        Save
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

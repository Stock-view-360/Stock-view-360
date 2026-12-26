import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calculator,
  Check,
  Copy,
  Flame,
  LayoutGrid,
  Share2,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import type { ChartFeedResponse, MarketAsset } from '../types/market.ts';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { getFallbackChart } from '../lib/clientMarketFallback.ts';
import {
  computeCagrPercent,
  computeCompoundingFuture,
  computePositionSizing,
} from '../utils/calculators.ts';
import {
  loadLearningProgress,
  markLessonCompleted,
  TRADING_LESSONS,
  type LearningProgress,
} from '../utils/learningData.ts';
import { buildDailyMarketSummaryText } from '../utils/dailySummary.ts';
import { formatInr, formatNativeAssetPrice, formatSignedPercent } from '../utils/formatters.ts';

export const CalculatorsTab: React.FC = () => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const { account, portfolioMetrics, positions, allAssetsMap } = useTrading();

  const [capital, setCapital] = useState(String(Math.round(account.virtualBalanceInr || 100000)));
  const [riskPct, setRiskPct] = useState('1');
  const [entry, setEntry] = useState('1000');
  const [sl, setSl] = useState('980');
  const [tgt, setTgt] = useState('1050');

  const [startVal, setStartVal] = useState('100000');
  const [endVal, setEndVal] = useState('180000');
  const [cagrYears, setCagrYears] = useState('4');
  const [compRate, setCompRate] = useState('15');
  const [copied, setCopied] = useState(false);

  const sizing = useMemo(
    () =>
      computePositionSizing({
        capitalInr: Number(capital) || 0,
        riskPercent: Number(riskPct) || 0,
        entryPrice: Number(entry) || 0,
        stopLossPrice: Number(sl) || 0,
        targetPrice: Number(tgt) || 0,
      }),
    [capital, riskPct, entry, sl, tgt]
  );

  const cagr = useMemo(
    () => computeCagrPercent(Number(startVal) || 0, Number(endVal) || 0, Number(cagrYears) || 0),
    [startVal, endVal, cagrYears]
  );
  const comp = useMemo(
    () => computeCompoundingFuture(Number(startVal) || 0, Number(compRate) || 0, Number(cagrYears) || 0),
    [startVal, compRate, cagrYears]
  );

  const summaryText = useMemo(
    () =>
      buildDailyMarketSummaryText({
        isHindi,
        totalPortfolioInr: portfolioMetrics.totalPortfolioValueInr,
        totalPnlInr: portfolioMetrics.totalPnlInr,
        openCount: positions.length,
        assets: Array.from(allAssetsMap.values()),
      }),
    [isHindi, portfolioMetrics, positions.length, allAssetsMap]
  );

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard errors in restricted contexts
    }
  };

  const handleShareSummary = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'Stock View 360', text: summaryText });
        return;
      } catch {
        // Fallback to copy
      }
    }
    void handleCopySummary();
  };

  return (
    <div className="space-y-4">
      {/* Position Sizing & Risk-Reward Calculator */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Calculator className="w-4 h-4 text-blue-600" />
          <h3 className="text-xs font-extrabold text-slate-900">
            {isHindi ? 'पोज़ीशन साइज़िंग व रिस्क-रिवॉर्ड कैलकुलेटर' : 'Position Sizing & Risk:Reward Calculator'}
          </h3>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">{isHindi ? 'पूँजी (₹)' : 'Capital (₹)'}</span>
            <input type="number" value={capital} onChange={(e) => setCapital(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">{isHindi ? 'रिस्क (%)' : 'Risk (%)'}</span>
            <input type="number" step="0.25" value={riskPct} onChange={(e) => setRiskPct(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">{isHindi ? 'एंट्री' : 'Entry'}</span>
            <input type="number" step="any" value={entry} onChange={(e) => setEntry(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">Stop-Loss</span>
            <input type="number" step="any" value={sl} onChange={(e) => setSl(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">Target</span>
            <input type="number" step="any" value={tgt} onChange={(e) => setTgt(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white font-mono" />
          </label>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono" dir="ltr">
          <div className="rounded-xl bg-white border border-slate-200 p-2.5">
            <div className="text-[10px] font-sans text-slate-500">{isHindi ? 'सही मात्रा (Qty)' : 'Recommended Qty'}</div>
            <div className="font-extrabold text-blue-700 text-sm">{sizing.recommendedQty}</div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-2.5">
            <div className="text-[10px] font-sans text-slate-500">{isHindi ? 'अधिकतम रिस्क' : 'Max Risk'}</div>
            <div className="font-extrabold text-red-600 text-sm">{formatInr(sizing.riskAmountInr, 0)}</div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-2.5">
            <div className="text-[10px] font-sans text-slate-500">{isHindi ? 'संभावित लाभ' : 'Potential Profit'}</div>
            <div className="font-extrabold text-emerald-600 text-sm">
              {sizing.potentialProfitInr !== null ? formatInr(sizing.potentialProfitInr, 0) : '—'}
            </div>
          </div>
          <div className="rounded-xl bg-white border border-slate-200 p-2.5">
            <div className="text-[10px] font-sans text-slate-500">Risk : Reward</div>
            <div className="font-extrabold text-slate-900 text-sm">
              {sizing.riskRewardRatio !== null ? `1 : ${sizing.riskRewardRatio}` : '—'}
            </div>
          </div>
        </div>
      </div>

      {/* CAGR & Compounding */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-xs font-extrabold text-slate-900">
          {isHindi ? 'CAGR और कंपाउंडिंग कैलकुलेटर' : 'CAGR & Compounding Calculator'}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">{isHindi ? 'शुरुआती राशि' : 'Start Value'}</span>
            <input type="number" value={startVal} onChange={(e) => setStartVal(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">{isHindi ? 'अंतिम राशि (CAGR)' : 'End Value (CAGR)'}</span>
            <input type="number" value={endVal} onChange={(e) => setEndVal(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">{isHindi ? 'वर्ष (Years)' : 'Years'}</span>
            <input type="number" min="0.5" step="0.5" value={cagrYears} onChange={(e) => setCagrYears(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono" />
          </label>
          <label className="space-y-1">
            <span className="text-slate-600 font-semibold">{isHindi ? 'अनुमानित दर %' : 'Expected Rate %'}</span>
            <input type="number" step="0.5" value={compRate} onChange={(e) => setCompRate(e.target.value)} className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono" />
          </label>
        </div>
        <div className="flex flex-wrap gap-4 text-xs font-mono" dir="ltr">
          <span>CAGR: <strong className="text-blue-700">{cagr}% / yr</strong></span>
          <span>
            {isHindi ? 'भविष्य मूल्य:' : 'Future Value:'}{' '}
            <strong className="text-emerald-700">{formatInr(comp.futureValue, 0)}</strong>
          </span>
          <span>
            {isHindi ? 'कुल वृद्धि:' : 'Gain:'}{' '}
            <strong>{formatInr(comp.totalGain, 0)}</strong>
          </span>
        </div>
      </div>

      {/* Daily Market & Portfolio Summary (Copy / Share) */}
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold text-slate-900">
            {isHindi ? 'दैनिक मार्केट व पोर्टफ़ोलियो सारांश' : 'Daily Market & Portfolio Summary'}
          </h3>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-bold inline-flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? (isHindi ? 'कॉपी हो गया' : 'Copied') : isHindi ? 'कॉपी करें' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShareSummary()}
              className="min-h-[32px] px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{isHindi ? 'शेयर करें' : 'Share'}</span>
            </button>
          </div>
        </div>
        <pre className="whitespace-pre-wrap text-[11px] font-sans text-slate-700 bg-white border border-slate-200 rounded-xl p-3">
          {summaryText}
        </pre>
      </div>
    </div>
  );
};

interface QuadTileProps {
  asset: MarketAsset;
  tf: '5m' | '15m' | '1h' | '1D';
  onOpen: (asset: MarketAsset) => void;
}

const QuadMiniChartTile: React.FC<QuadTileProps> = ({ asset, tf, onOpen }) => {
  const [closes, setCloses] = useState<number[]>([]);
  const currency: 'INR' | 'USD' | 'FX' =
    asset.nativeCurrency === 'INR' ? 'INR' : asset.nativeCurrency === 'FX' ? 'FX' : 'USD';

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      let feed: ChartFeedResponse | null = null;
      if (hasConfiguredBackend()) {
        try {
          const r = await fetch(
            apiUrl(`/api/chart/${asset.market}/${encodeURIComponent(asset.symbol)}?range=${tf}&currency=${currency}`)
          );
          if (r.ok) feed = (await r.json()) as ChartFeedResponse;
        } catch {
          feed = null;
        }
      }
      if (!feed) feed = await getFallbackChart(asset.market, asset.symbol, tf, currency);
      if (!cancelled && feed?.points) {
        setCloses(feed.points.slice(-40).map((p) => p.close).filter((v) => Number.isFinite(v) && v > 0));
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [asset.market, asset.symbol, tf, currency]);

  const up = asset.changePercent >= 0;
  const pathD = useMemo(() => {
    if (closes.length < 2) return '';
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const span = Math.max(1e-6, max - min);
    return closes
      .map((v, i) => {
        const x = (i / (closes.length - 1)) * 220;
        const y = 64 - ((v - min) / span) * 56 - 4;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [closes]);

  return (
    <button
      type="button"
      onClick={() => onOpen(asset)}
      className="text-start rounded-2xl border border-slate-200 bg-white hover:border-blue-400 p-3 space-y-2 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-extrabold text-slate-900" dir="ltr">{asset.symbol}</div>
          <div className="text-[10px] text-slate-500 uppercase">{asset.market} · {tf}</div>
        </div>
        <div className="text-end font-mono tabular-nums" dir="ltr">
          <div className="text-xs font-bold text-slate-900">{formatNativeAssetPrice(asset)}</div>
          <div className={`text-[10.5px] font-bold ${up ? 'text-emerald-600' : 'text-red-600'}`}>
            {formatSignedPercent(asset.changePercent)}
          </div>
        </div>
      </div>
      {pathD ? (
        <svg viewBox="0 0 220 68" className="w-full h-16">
          <path d={pathD} fill="none" stroke={up ? '#059669' : '#DC2626'} strokeWidth={2} />
        </svg>
      ) : (
        <div className="h-16 rounded-lg bg-slate-50 animate-pulse" />
      )}
    </button>
  );
};

export const QuadViewTab: React.FC<{ onSelectAsset: (asset: MarketAsset) => void; onClose: () => void }> = ({
  onSelectAsset,
  onClose,
}) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const { allAssetsMap } = useTrading();
  const [tf, setTf] = useState<'5m' | '15m' | '1h' | '1D'>('15m');

  const quadAssets = useMemo(() => {
    const valid = Array.from(allAssetsMap.values()).filter(
      (a) => !a.quotePending && a.priceNative > 0
    );
    return valid.slice(0, 4);
  }, [allAssetsMap]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LayoutGrid className="w-4 h-4 text-blue-600" />
          <span className="text-xs font-extrabold text-slate-900">
            {isHindi ? '4-चार्ट क्वॉड व्यू (क्लिक कर पूरा चार्ट खोलें)' : '4-Chart Quad View (Tap any to expand)'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {(['5m', '15m', '1h', '1D'] as const).map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setTf(val)}
              className={`px-2 py-1 rounded-md text-[10.5px] font-mono font-bold border ${
                tf === val ? 'bg-slate-900 border-slate-900 text-white' : 'bg-slate-50 border-slate-200 text-slate-600'
              }`}
            >
              {val}
            </button>
          ))}
        </div>
      </div>

      {quadAssets.length === 0 ? (
        <p className="text-xs text-slate-500 text-center py-6">
          {isHindi ? 'लाइव मार्केट डेटा लोड हो रहा है…' : 'Waiting for live market quotes…'}
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {quadAssets.map((a) => (
            <QuadMiniChartTile
              key={a.assetId}
              asset={a}
              tf={tf}
              onOpen={(asset) => {
                onSelectAsset(asset);
                onClose();
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const LearnAcademyTab: React.FC = () => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [progress, setProgress] = useState<LearningProgress>(() => loadLearningProgress());
  const [answers, setAnswers] = useState<Record<string, number>>({});

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
          <BookOpen className="w-4 h-4 text-amber-600" />
          <span>
            {isHindi
              ? `सीखे गए पाठ: ${progress.completedIds.length} / ${TRADING_LESSONS.length}`
              : `Completed Lessons: ${progress.completedIds.length} / ${TRADING_LESSONS.length}`}
          </span>
        </div>
        <div className="inline-flex items-center gap-1 text-xs font-extrabold text-orange-700 font-mono">
          <Flame className="w-4 h-4 text-orange-500" />
          <span>
            {progress.streakDays} {isHindi ? 'दिन स्ट्रीक' : 'day streak'}
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {TRADING_LESSONS.map((lesson) => {
          const done = progress.completedIds.includes(lesson.id);
          const picked = answers[lesson.id];
          const options = isHindi ? lesson.optionsHi : lesson.optionsEn;
          const isCorrect = picked === lesson.correctIdx;

          return (
            <div
              key={lesson.id}
              className={`rounded-2xl border p-4 space-y-2.5 ${
                done ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs sm:text-sm font-extrabold text-slate-900">
                  {isHindi ? lesson.titleHi : lesson.titleEn}
                </h4>
                {done && (
                  <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold inline-flex items-center gap-1">
                    <Check className="w-3 h-3" />
                    {isHindi ? 'पूर्ण' : 'Done'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isHindi ? lesson.summaryHi : lesson.summaryEn}
              </p>
              <div className="text-xs font-bold text-slate-800">
                {isHindi ? lesson.questionHi : lesson.questionEn}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {options.map((opt, idx) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setAnswers((prev) => ({ ...prev, [lesson.id]: idx }));
                      if (idx === lesson.correctIdx) {
                        setProgress((prev) => markLessonCompleted(prev, lesson.id));
                      }
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                      picked === idx
                        ? idx === lesson.correctIdx
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-red-600 border-red-600 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              {picked !== undefined && (
                <p
                  className={`text-[11px] font-semibold ${
                    isCorrect ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {isCorrect
                    ? isHindi
                      ? lesson.explanationHi
                      : lesson.explanationEn
                    : isHindi
                      ? 'सही उत्तर नहीं — दोबारा कोशिश करें।'
                      : 'Not quite — try another option.'}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

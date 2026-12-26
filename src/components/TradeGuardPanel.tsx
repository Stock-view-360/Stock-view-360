import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, CheckSquare, ShieldAlert, Square } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  computeRecommendedQty,
  loadTradeGuardPrefs,
  type TradeGuardPrefs,
} from '../utils/appLock.ts';
import { formatInr } from '../utils/formatters.ts';
import type { ClosedPosition, MarketId } from '../types/market.ts';

interface TradeGuardPanelProps {
  market: MarketId;
  entryNative: number;
  stopLossNative: number | null;
  fxMultiplier: number;
  closedPositions: ClosedPosition[];
  onApplyQty: (qty: number) => void;
}

/**
 * Compact discipline & risk-management companion inside DemoTradeModal:
 * - Daily Practice Loss Limit warning banner (from real today closed P&L)
 * - Position Size / Risk Calculator (1-click Apply Qty)
 * - Optional 3-point Pre-Trade Checklist
 */
export const TradeGuardPanel: React.FC<TradeGuardPanelProps> = ({
  market,
  entryNative,
  stopLossNative,
  fxMultiplier,
  closedPositions,
  onApplyQty,
}) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [prefs, setPrefs] = useState<TradeGuardPrefs>(() => loadTradeGuardPrefs());
  const [showCalc, setShowCalc] = useState(false);
  const [maxRiskInput, setMaxRiskInput] = useState('1000');
  const [checks, setChecks] = useState<[boolean, boolean, boolean]>([false, false, false]);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<TradeGuardPrefs>).detail;
      setPrefs(detail || loadTradeGuardPrefs());
    };
    window.addEventListener('sv360:guard-prefs-changed', handler);
    return () => window.removeEventListener('sv360:guard-prefs-changed', handler);
  }, []);

  const todayRealizedPnlInr = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    return closedPositions.reduce((sum, cp) => {
      if (cp.closedAt && cp.closedAt.slice(0, 10) === todayPrefix) {
        return sum + (Number(cp.realizedPnlInr) || 0);
      }
      return sum;
    }, 0);
  }, [closedPositions]);

  const dailyLossHit =
    prefs.dailyLossLimitInr > 0 && todayRealizedPnlInr <= -prefs.dailyLossLimitInr;

  const recommendedQty = useMemo(() => {
    if (!stopLossNative) return null;
    return computeRecommendedQty(
      Number(maxRiskInput),
      entryNative,
      stopLossNative,
      fxMultiplier,
      market
    );
  }, [maxRiskInput, entryNative, stopLossNative, fxMultiplier, market]);

  const checkItems = isHindi
    ? ['ट्रेंड स्पष्ट है', 'स्टॉप-लॉस तय है', 'ओवर-ट्रेड नहीं है']
    : ['Trend is clear', 'Stop-loss is set', 'Not over-trading'];

  const checkedCount = checks.filter(Boolean).length;

  return (
    <div className="space-y-2">
      {/* Daily Loss Guard Warning Banner */}
      {dailyLossHit && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 flex items-start gap-2 text-[11px] text-red-900">
          <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="leading-snug">
            <span className="font-extrabold">
              {isHindi ? 'डेली लॉस लिमिट पूरी हो गई!' : 'Daily loss limit reached!'}
            </span>{' '}
            <span>
              {isHindi
                ? `आज का रियलाइज़्ड P&L ${formatInr(todayRealizedPnlInr)} (सेट लिमिट: -${formatInr(prefs.dailyLossLimitInr, 0)})। आगे ट्रेड सोच-समझकर लें।`
                : `Today's realized P&L is ${formatInr(todayRealizedPnlInr)} (limit: -${formatInr(prefs.dailyLossLimitInr, 0)}). Trade carefully.`}
            </span>
          </div>
        </div>
      )}

      {/* Position Size / Risk Calculator */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowCalc((v) => !v)}
          className="w-full px-3 py-2 flex items-center justify-between text-[11.5px] font-bold text-slate-800 hover:bg-slate-100/70"
        >
          <span className="inline-flex items-center gap-1.5">
            <Calculator className="w-3.5 h-3.5 text-blue-600" />
            {isHindi ? 'रिस्क / क्वांटिटी कैलकुलेटर' : 'Position Size Calculator'}
          </span>
          <span className="text-[10.5px] text-blue-700 font-semibold">
            {showCalc ? (isHindi ? 'बंद करें' : 'Hide') : isHindi ? 'खोलें' : 'Open'}
          </span>
        </button>

        {showCalc && (
          <div className="px-3 pb-3 pt-1 border-t border-slate-200/80 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-semibold text-slate-600">
                {isHindi ? 'अधिकतम रिस्क (₹):' : 'Max Risk (₹):'}
              </span>
              <input
                type="number"
                min="1"
                value={maxRiskInput}
                onChange={(e) => setMaxRiskInput(e.target.value)}
                className="w-24 h-7 px-2 rounded-lg border border-slate-300 bg-white text-[11px] font-mono text-slate-900"
              />
              {[500, 1000, 2500].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setMaxRiskInput(String(v))}
                  className="h-7 px-2 rounded-md border border-slate-200 bg-white text-[10px] font-mono font-bold text-slate-700 hover:bg-slate-100"
                >
                  ₹{v}
                </button>
              ))}
            </div>

            {!stopLossNative ? (
              <p className="text-[10.5px] text-amber-700 font-medium">
                {isHindi
                  ? 'सटीक क्वांटिटी निकालने के लिए पहले ऊपर Stop Loss (SL) कीमत डालें।'
                  : 'Enter a Stop Loss (SL) price above to calculate recommended quantity.'}
              </p>
            ) : recommendedQty !== null ? (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
                <span className="text-[11px] text-slate-700">
                  {isHindi ? 'सही मात्रा:' : 'Suggested Qty:'}{' '}
                  <strong className="font-mono text-slate-900">{recommendedQty}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => onApplyQty(recommendedQty)}
                  className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[10.5px] font-bold"
                >
                  {isHindi ? 'लागू करें' : 'Apply Qty'}
                </button>
              </div>
            ) : (
              <p className="text-[10.5px] text-slate-500">
                {isHindi ? 'SL कीमत एंट्री कीमत से अलग होनी चाहिए।' : 'SL price must differ from entry price.'}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Optional 3-Point Pre-Trade Checklist */}
      {prefs.checklistEnabled && (
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-slate-700">
              {isHindi ? 'प्री-ट्रेड चेकलिस्ट' : 'Pre-Trade Checklist'}
            </span>
            <span
              className={`font-mono font-bold text-[10px] ${
                checkedCount === 3 ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              {checkedCount}/3 {isHindi ? 'तैयार' : 'ready'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
            {checkItems.map((label, idx) => {
              const checked = checks[idx];
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() =>
                    setChecks((prev) => {
                      const next = [...prev] as [boolean, boolean, boolean];
                      next[idx] = !next[idx];
                      return next;
                    })
                  }
                  className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-semibold flex items-center gap-1.5 transition-colors text-start ${
                    checked
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

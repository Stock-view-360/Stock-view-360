import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import { useAdMobOptional } from '../context/AdMobContext.tsx';
import type { DemoPosition } from '../types/market.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  translateMarketName,
} from '../utils/formatters.ts';

interface EditSlTpModalProps {
  position: DemoPosition;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

function formatPriceInput(val: number, market: DemoPosition['market']): string {
  if (market === 'forex') return val.toFixed(4);
  if (val >= 100) return val.toFixed(2);
  if (val >= 1) return val.toFixed(4);
  return val.toFixed(6);
}

export const EditSlTpModal: React.FC<EditSlTpModalProps> = ({
  position,
  onClose,
  onSuccess,
}) => {
  const { t } = useLanguage();
  const { allAssetsMap, positionMetrics, updatePositionSlTp } = useTrading();
  const adMob = useAdMobOptional();

  React.useEffect(() => {
    adMob?.setSuppression('edit_sl_tp_modal', true);
    return () => {
      adMob?.setSuppression('edit_sl_tp_modal', false);
    };
  }, [adMob]);

  const isLong = position.positionSide === 'LONG';
  const live = allAssetsMap.get(position.assetId);
  const metric = positionMetrics[position.assetId];
  const currentPriceNative =
    metric?.currentPriceNative ??
    (live && !live.quotePending && live.priceNative > 0
      ? live.priceNative
      : position.avgBuyPriceNative);
  const currentPriceInr =
    metric?.currentPriceInr ??
    (live && !live.quotePending && live.priceInr > 0
      ? live.priceInr
      : position.avgBuyPriceInr);

  const [slInput, setSlInput] = useState<string>(() =>
    position.stopLossNative ? String(position.stopLossNative) : ''
  );
  const [tpInput, setTpInput] = useState<string>(() =>
    position.takeProfitNative ? String(position.takeProfitNative) : ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsedSl = slInput.trim() ? Number(slInput.trim()) : null;
    const parsedTp = tpInput.trim() ? Number(tpInput.trim()) : null;

    if (parsedSl !== null && (!Number.isFinite(parsedSl) || parsedSl <= 0)) {
      setErrorMsg(t('errInvalidLimitPrice'));
      return;
    }
    if (parsedTp !== null && (!Number.isFinite(parsedTp) || parsedTp <= 0)) {
      setErrorMsg(t('errInvalidLimitPrice'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await updatePositionSlTp(position.assetId, parsedSl, parsedTp);
      if (res.ok) {
        setSavedMsg(res.message);
        onSuccess?.(res.message);
      } else {
        setErrorMsg(res.message);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('errQuoteUnavailable'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearAll = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await updatePositionSlTp(position.assetId, null, null);
      if (res.ok) {
        setSlInput('');
        setTpInput('');
        setSavedMsg(res.message);
        onSuccess?.(res.message);
      } else {
        setErrorMsg(res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="md:hidden w-10 h-1.5 bg-slate-200 rounded-full mx-auto mt-3" />

        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-900">
                {t('editSlTpTitle', { symbol: position.symbol })}
              </h3>
              <span
                className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md ${
                  isLong
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-red-50 text-red-700 border border-red-200'
                }`}
              >
                {isLong ? t('positionSideLong') : t('positionSideShort')}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {position.name} · {translateMarketName(t, position.market)} ({position.exchange})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {savedMsg ? (
            <div className="space-y-4 text-center py-2">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <p className="text-sm font-semibold text-slate-900">{savedMsg}</p>
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
              >
                {t('done')}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 flex items-center justify-between text-xs">
                <div>
                  <div className="text-slate-500">{t('currentPriceLabel')}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5" dir="ltr">
                    {formatNativeAssetPrice({
                      market: position.market,
                      nativeCurrency: position.nativeCurrency,
                      symbol: position.symbol,
                      priceNative: currentPriceNative,
                    })}
                  </div>
                </div>
                <div className="text-end">
                  <div className="text-slate-500">{t('avgPriceLabel')}</div>
                  <div className="font-mono tabular-nums font-bold text-blue-700 mt-0.5" dir="ltr">
                    {formatInr(position.avgBuyPriceInr)}
                    {position.nativeCurrency !== 'INR' && (
                      <span className="text-[11px] font-normal text-slate-500 ms-1">
                        ({formatInr(currentPriceInr)})
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/70 text-[11px] text-blue-900 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" />
                <span>{isLong ? t('slLongHint') : t('slShortHint')}</span>
              </div>

              {/* Stop Loss */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="edit-sl-input" className="text-xs font-semibold text-slate-700">
                    {t('stopLossLabel')} ({position.nativeCurrency})
                  </label>
                  <div className="flex items-center gap-1.5">
                    {(isLong ? [0.98, 0.95, 0.9] : [1.02, 1.05, 1.1]).map((factor) => {
                      const pctLabel = `${factor > 1 ? '+' : ''}${Math.round((factor - 1) * 100)}%`;
                      return (
                        <button
                          key={pctLabel}
                          type="button"
                          onClick={() => {
                            setSlInput(formatPriceInput(currentPriceNative * factor, position.market));
                            setErrorMsg(null);
                          }}
                          className="px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                        >
                          {pctLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <input
                  id="edit-sl-input"
                  type="number"
                  step="any"
                  min="0"
                  value={slInput}
                  onChange={(e) => {
                    setSlInput(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder={formatPriceInput(
                    currentPriceNative * (isLong ? 0.95 : 1.05),
                    position.market
                  )}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {/* Take Profit */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="edit-tp-input" className="text-xs font-semibold text-slate-700">
                    {t('takeProfitLabel')} ({position.nativeCurrency})
                  </label>
                  <div className="flex items-center gap-1.5">
                    {(isLong ? [1.05, 1.1, 1.2] : [0.95, 0.9, 0.8]).map((factor) => {
                      const pctLabel = `${factor > 1 ? '+' : ''}${Math.round((factor - 1) * 100)}%`;
                      return (
                        <button
                          key={pctLabel}
                          type="button"
                          onClick={() => {
                            setTpInput(formatPriceInput(currentPriceNative * factor, position.market));
                            setErrorMsg(null);
                          }}
                          className="px-2 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                        >
                          {pctLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <input
                  id="edit-tp-input"
                  type="number"
                  step="any"
                  min="0"
                  value={tpInput}
                  onChange={(e) => {
                    setTpInput(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder={formatPriceInput(
                    currentPriceNative * (isLong ? 1.1 : 0.9),
                    position.market
                  )}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs font-medium text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {(position.stopLossNative || position.takeProfitNative) && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleClearAll()}
                    className="min-h-[44px] px-3.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100 disabled:opacity-50"
                  >
                    {t('clearSlTpBtn')}
                  </button>
                )}
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold disabled:opacity-50"
                >
                  {submitting ? t('savingBtn') : t('saveSlTpBtn')}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import { useAdMobOptional } from '../context/AdMobContext.tsx';
import type { DemoPosition, MarketAsset } from '../types/market.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatSignedInr,
  formatSignedPercent,
  translateMarketName,
} from '../utils/formatters.ts';

interface ClosePositionModalProps {
  position: DemoPosition;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

function formatQtyStep(val: number, market: DemoPosition['market']): string {
  if (market === 'bitcoin' || market === 'crypto' || market === 'forex') {
    return Number(val.toFixed(6)).toString();
  }
  return Number(val.toFixed(4)).toString();
}

export const ClosePositionModal: React.FC<ClosePositionModalProps> = ({
  position,
  onClose,
  onSuccess,
}) => {
  const { t } = useLanguage();
  const {
    account,
    allAssetsMap,
    positionMetrics,
    closePosition,
  } = useTrading();
  const adMob = useAdMobOptional();

  React.useEffect(() => {
    adMob?.setSuppression('close_position_modal', true);
    return () => {
      adMob?.setSuppression('close_position_modal', false);
    };
  }, [adMob]);

  const liveAsset: MarketAsset | undefined = allAssetsMap.get(position.assetId);
  const metric = positionMetrics[position.assetId];
  const isLong = position.positionSide === 'LONG';

  const currentPriceNative =
    metric?.currentPriceNative ??
    (liveAsset && !liveAsset.quotePending && liveAsset.priceNative > 0
      ? liveAsset.priceNative
      : position.avgBuyPriceNative);

  const currentPriceInr =
    metric?.currentPriceInr ??
    (liveAsset && !liveAsset.quotePending && liveAsset.priceInr > 0
      ? liveAsset.priceInr
      : position.avgBuyPriceInr);

  const [qtyInput, setQtyInput] = useState<string>(() => String(position.quantity));
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const parsedQty = Number(qtyInput);
  const isValidQty =
    Number.isFinite(parsedQty) &&
    parsedQty > 0 &&
    parsedQty <= position.quantity + 1e-7;

  const actualCloseQty = isValidQty ? Math.min(parsedQty, position.quantity) : 0;
  const isFullClose = isValidQty && position.quantity - actualCloseQty <= 1e-7;

  const estimatedMarginReleased = useMemo(() => {
    if (!isValidQty || position.quantity <= 0) return 0;
    if (isFullClose) return position.usedMarginInr;
    return Number(((actualCloseQty / position.quantity) * position.usedMarginInr).toFixed(2));
  }, [isValidQty, isFullClose, actualCloseQty, position.quantity, position.usedMarginInr]);

  const estimatedPnlInr = useMemo(() => {
    if (!isValidQty) return 0;
    const raw = isLong
      ? (currentPriceInr - position.avgBuyPriceInr) * actualCloseQty
      : (position.avgBuyPriceInr - currentPriceInr) * actualCloseQty;
    return Number(raw.toFixed(2));
  }, [isValidQty, isLong, currentPriceInr, position.avgBuyPriceInr, actualCloseQty]);

  const estimatedPnlPct = useMemo(() => {
    if (estimatedMarginReleased <= 0) return 0;
    return Number(((estimatedPnlInr / estimatedMarginReleased) * 100).toFixed(2));
  }, [estimatedPnlInr, estimatedMarginReleased]);

  const estPostCloseBalance = Number(
    Math.max(0, account.virtualBalanceInr + estimatedMarginReleased + estimatedPnlInr).toFixed(2)
  );

  const applyFraction = (fraction: number) => {
    setErrorMsg(null);
    if (fraction >= 1) {
      setQtyInput(String(position.quantity));
      return;
    }
    const raw = position.quantity * fraction;
    if (position.market === 'india' || position.market === 'us') {
      const floored = Math.floor(raw);
      setQtyInput(String(floored >= 1 ? floored : Number(raw.toFixed(4))));
    } else {
      setQtyInput(formatQtyStep(raw, position.market));
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setErrorMsg(t('errInvalidQty'));
      return;
    }
    if (parsedQty > position.quantity + 1e-7) {
      setErrorMsg(t('errExceedsOpenQty'));
      return;
    }

    setSubmitting(true);
    try {
      const res = await closePosition(
        position.assetId,
        isFullClose ? position.quantity : parsedQty,
        isFullClose ? 'MANUAL' : 'PARTIAL_CLOSE'
      );
      if (res.ok) {
        setDoneMsg(res.message);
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

  const isPnlUp = estimatedPnlInr >= 0;

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4">
      <div className="w-full md:max-w-md bg-white rounded-t-3xl md:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="md:hidden w-10 h-1.5 bg-slate-200 rounded-full mx-auto mt-3" />

        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-900">
                {t('closePositionTitle', { symbol: position.symbol })}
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
          {doneMsg ? (
            <div className="space-y-4 text-center py-2">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h4 className="text-base font-bold text-slate-900">{t('virtualOrderExecuted')}</h4>
                <p className="text-xs text-slate-600">{doneMsg}</p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('availableDemoBalanceLabel')}</span>
                  <span className="font-mono tabular-nums font-bold text-blue-700" dir="ltr">
                    {formatInr(account.virtualBalanceInr)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold"
              >
                {t('done')}
              </button>
            </div>
          ) : (
            <form onSubmit={handleConfirm} className="space-y-4">
              {/* Position Snapshot */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-500">{t('entryPriceLabel')}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5" dir="ltr">
                    {formatInr(position.entryPriceInr)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t('avgPriceLabel')}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5" dir="ltr">
                    {formatInr(position.avgBuyPriceInr)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t('currentPriceLabel')}</div>
                  <div className="font-mono tabular-nums font-bold text-blue-700 mt-0.5" dir="ltr">
                    {formatInr(currentPriceInr)}
                    {position.nativeCurrency !== 'INR' && (
                      <span className="text-[11px] font-normal text-slate-500 ms-1">
                        (
                        {formatNativeAssetPrice({
                          market: position.market,
                          nativeCurrency: position.nativeCurrency,
                          symbol: position.symbol,
                          priceNative: currentPriceNative,
                        })}
                        )
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">{t('usedMarginLabel')}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5" dir="ltr">
                    {formatInr(position.usedMarginInr)}
                  </div>
                </div>
              </div>

              {/* Partial or Full Close Quantity */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="close-pos-qty" className="text-xs font-semibold text-slate-700">
                    {t('closeQtyLabel')}
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {t('available', { qty: position.quantity })}
                  </span>
                </div>
                <input
                  id="close-pos-qty"
                  type="number"
                  step="any"
                  min="0"
                  max={position.quantity}
                  value={qtyInput}
                  onChange={(e) => {
                    setQtyInput(e.target.value);
                    setErrorMsg(null);
                  }}
                  className="w-full h-12 px-4 rounded-xl border border-slate-300 bg-white text-base font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { label: '25%', f: 0.25 },
                    { label: '50%', f: 0.5 },
                    { label: '75%', f: 0.75 },
                    { label: '100%', f: 1 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyFraction(preset.f)}
                      className="py-2 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Settlement Preview */}
              <div className="border-t border-b border-slate-200 py-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('marginReleasedLabel')}</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900" dir="ltr">
                    {formatInr(estimatedMarginReleased)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('estRealizedPnl')}</span>
                  <span
                    dir="ltr"
                    className={`font-mono tabular-nums font-bold inline-flex items-center gap-0.5 ${
                      isPnlUp ? 'text-emerald-600' : 'text-red-600'
                    }`}
                  >
                    {isPnlUp ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    )}
                    {formatSignedInr(estimatedPnlInr)} ({formatSignedPercent(estimatedPnlPct)})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('estPostCloseBalance')}</span>
                  <span className="font-mono tabular-nums font-bold text-blue-700" dir="ltr">
                    {formatInr(estPostCloseBalance)}
                  </span>
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs font-medium text-red-800 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="min-h-[46px] rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting || !isValidQty}
                  className="min-h-[46px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold disabled:opacity-50"
                >
                  {submitting
                    ? t('closingBtn')
                    : isFullClose
                      ? t('fullCloseBtn')
                      : t('confirmCloseBtn', {
                          qty: actualCloseQty,
                          symbol: position.symbol,
                        })}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

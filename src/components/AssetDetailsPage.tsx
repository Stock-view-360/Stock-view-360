import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  Clock,
  Info,
  RefreshCw,
  ShieldAlert,
  Star,
  StickyNote,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import { getLiveMarketSession } from '../utils/marketHours.ts';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { getFallbackAsset } from '../lib/clientMarketFallback.ts';
import type { MarketAsset } from '../types/market.ts';
import type { ChartPrefillPayload } from '../types/chartTools.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatQuoteTimestamp,
  formatSignedInr,
  formatSignedPercent,
  formatUsd,
  sanitizeFirestoreId,
  translateMarketName,
  translateQuoteStatus,
} from '../utils/formatters.ts';
import { InteractiveChart } from './InteractiveChart.tsx';
import { GrowwDeltaPanels } from './GrowwDeltaPanels.tsx';
import { DemoTradeModal } from './DemoTradeModal.tsx';
import { ClosePositionModal } from './ClosePositionModal.tsx';
import { EditSlTpModal } from './EditSlTpModal.tsx';
import { MarketAppTopBar } from './MarketAppChrome.tsx';
import { MARKET_APP_THEMES } from '../markets/themes.ts';
import { AiSignalAssetCard } from './AiSignalsPanel.tsx';
import { LiveTickFlash } from './LiveTickValue.tsx';
import { loadAssetNotes, saveAssetNote } from '../utils/assetNotes.ts';

interface AssetDetailsPageProps {
  initialAsset: MarketAsset;
  onBack: () => void;
}

const LiveSessionInlineCountdown: React.FC<{ market: MarketAsset['market'] }> = React.memo(({ market }) => {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const s = getLiveMarketSession(market, now);
  return (
    <span
      className={`text-xs font-bold ${
        s.tone === 'emerald'
          ? 'text-emerald-700'
          : s.tone === 'cyan'
            ? 'text-cyan-700'
            : s.tone === 'amber'
              ? 'text-amber-700'
              : 'text-slate-600'
      }`}
    >
      · {s.shortLabel} ({s.countdownText})
    </span>
  );
});

export const AssetDetailsPage: React.FC<AssetDetailsPageProps> = ({
  initialAsset,
  onBack,
}) => {
  const { t, language } = useLanguage();
  const isHindi = language === 'hi';
  const {
    isInWatchlist,
    toggleWatchlist,
    positions,
    positionMetrics,
    registerAssets,
    allAssetsMap,
    wsConnected,
    getReservedSellQuantity,
    getAvailableSellQuantity,
  } = useTrading();
  const [fetchedAsset, setFetchedAsset] = useState<MarketAsset>(initialAsset);
  const [loadingQuote, setLoadingQuote] = useState<boolean>(Boolean(initialAsset.quotePending));
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [tradeSide, setTradeSide] = useState<'BUY' | 'SELL' | null>(null);
  const [tradePrefill, setTradePrefill] = useState<ChartPrefillPayload | undefined>(undefined);
  const [aiLevels, setAiLevels] = useState<{
    action: 'BUY' | 'SELL' | 'HOLD';
    entryNative: number;
    stopLossNative: number;
    target1Native: number;
    target2Native?: number;
  } | null>(null);
  const handleAiSignalChange = useCallback(
    (
      sig: {
        action: 'BUY' | 'SELL' | 'HOLD';
        suggestedEntry: number;
        suggestedStopLoss: number;
        suggestedTarget: number;
        suggestedTarget2?: number;
      } | null
    ) => {
      if (!sig) {
        setAiLevels((prev) => (prev === null ? prev : null));
        return;
      }
      setAiLevels((prev) => {
        if (
          prev &&
          prev.action === sig.action &&
          prev.entryNative === sig.suggestedEntry &&
          prev.stopLossNative === sig.suggestedStopLoss &&
          prev.target1Native === sig.suggestedTarget &&
          prev.target2Native === sig.suggestedTarget2
        ) {
          return prev;
        }
        return {
          action: sig.action,
          entryNative: sig.suggestedEntry,
          stopLossNative: sig.suggestedStopLoss,
          target1Native: sig.suggestedTarget,
          target2Native: sig.suggestedTarget2,
        };
      });
    },
    []
  );
  const handleApplyAiTrade = useCallback((side: 'BUY' | 'SELL', prefill: ChartPrefillPayload) => {
    setTradePrefill(prefill);
    setTradeSide(side);
  }, []);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [showSlTpModal, setShowSlTpModal] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [savedNote, setSavedNote] = useState('');
  const [noteSavedFlash, setNoteSavedFlash] = useState(false);
  const [chartCurrency, setChartCurrency] = useState<'INR' | 'USD' | 'FX'>(
    initialAsset.nativeCurrency === 'INR'
      ? 'INR'
      : initialAsset.nativeCurrency === 'FX'
        ? 'FX'
        : 'USD'
  );

  const loadAssetDetails = useCallback(async () => {
    setLoadingQuote(true);
    setQuoteError(null);
    try {
      let data: { asset?: MarketAsset | null; apiError?: string; error?: string } | null = null;
      if (hasConfiguredBackend()) {
        try {
          const res = await fetch(
            apiUrl(`/api/asset/${initialAsset.market}/${encodeURIComponent(initialAsset.symbol)}`)
          );
          const rawText = await res.text();
          if (rawText) {
            try {
              data = JSON.parse(rawText) as { asset?: MarketAsset | null; apiError?: string; error?: string };
            } catch {
              data = null;
            }
          }
          if (!res.ok || !data || typeof data !== 'object' || !data.asset) {
            data = null;
          }
        } catch {
          data = null;
        }
      }

      if (!data) {
        data = await getFallbackAsset(initialAsset.market, initialAsset.symbol);
      }

      if (data?.asset && typeof data.asset === 'object') {
        setFetchedAsset(data.asset);
        registerAssets([data.asset]);
      } else {
        setQuoteError(data?.apiError || t('quoteUnavailable'));
      }
      if (data?.apiError) {
        setQuoteError(data.apiError);
      }
    } catch (err) {
      setQuoteError(err instanceof Error ? err.message : t('quoteUnavailable'));
    } finally {
      setLoadingQuote(false);
    }
  }, [initialAsset.market, initialAsset.symbol, registerAssets, t]);

  useEffect(() => {
    setFetchedAsset(initialAsset);
    setChartCurrency(
      initialAsset.nativeCurrency === 'INR'
        ? 'INR'
        : initialAsset.nativeCurrency === 'FX'
          ? 'FX'
          : 'USD'
    );
    void loadAssetDetails();
  }, [initialAsset, loadAssetDetails]);

  const safeId = sanitizeFirestoreId(fetchedAsset.assetId);
  const asset = useMemo(() => {
    const live = allAssetsMap.get(safeId);
    if (!live || live.quotePending) return fetchedAsset;
    const liveTs = live.lastUpdated ? Date.parse(live.lastUpdated) : 0;
    const fetchedTs = fetchedAsset.lastUpdated ? Date.parse(fetchedAsset.lastUpdated) : 0;
    return liveTs >= fetchedTs ? live : fetchedAsset;
  }, [allAssetsMap, safeId, fetchedAsset]);

  const inWatchlist = isInWatchlist(safeId);
  const openPos = positions.find((p) => p.assetId === safeId);
  const reservedSellQty = getReservedSellQuantity(safeId);
  const availableSellQty = getAvailableSellQuantity(safeId);
  const isUp = (asset.changePercent ?? 0) >= 0;
  const hasPrice = typeof asset.priceInr === 'number' && Number.isFinite(asset.priceInr) && asset.priceInr > 0 && !asset.quotePending;
  const quoteBadge = translateQuoteStatus(t, asset.quoteStatus, asset.dataSource);
  const liveSession = useMemo(
    () => getLiveMarketSession(asset.market, Date.now()),
    [asset.market]
  );
  const marketTheme = MARKET_APP_THEMES[asset.market];

  // Load saved per-asset trading plan note
  useEffect(() => {
    const existing = loadAssetNotes()[safeId]?.note ?? '';
    setSavedNote(existing);
    setNoteDraft(existing);
  }, [safeId]);

  // Desktop keyboard shortcuts: B = BUY, S = SELL (ignored in form fields or while modal is open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!hasPrice || tradeSide || showCloseModal || showSlTpModal) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        setTradePrefill(undefined);
        setTradeSide('BUY');
      } else if (key === 's') {
        e.preventDefault();
        setTradePrefill(undefined);
        setTradeSide('SELL');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasPrice, tradeSide, showCloseModal, showSlTpModal]);

  const handleSaveNote = () => {
    const next = saveAssetNote(safeId, noteDraft);
    const cleaned = next[safeId]?.note ?? '';
    setSavedNote(cleaned);
    setNoteDraft(cleaned);
    setNoteSavedFlash(true);
    window.dispatchEvent(new CustomEvent('sv360:asset-notes-updated'));
    window.setTimeout(() => setNoteSavedFlash(false), 1800);
  };

  // Silent 2.5s live quote refresh for the viewed chart asset when open (even if no position is open yet)
  useEffect(() => {
    const isLive = asset.market === 'bitcoin' || asset.market === 'crypto' || liveSession.isOpen;
    if (!isLive || !hasConfiguredBackend()) return;
    let inFlight = false;
    const timer = window.setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const res = await fetch(apiUrl('/api/markets/quotes/batch'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            assets: [
              {
                assetId: safeId,
                market: asset.market,
                symbol: asset.symbol,
                exchange: asset.exchange,
              },
            ],
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            updates?: Array<{
              priceNative: number;
              priceInr: number;
              priceUsd?: number;
              changeValue: number;
              changePercent: number;
              dayHigh: number;
              dayLow: number;
              quoteStatus: MarketAsset['quoteStatus'];
              dataSource: MarketAsset['dataSource'];
              lastUpdated: string;
              providerLabel: string;
            }>;
          };
          const u = data?.updates?.[0];
          if (u && u.priceInr > 0 && u.priceNative > 0) {
            setFetchedAsset((prev) => {
              if (
                prev.priceNative === u.priceNative &&
                prev.priceInr === u.priceInr &&
                prev.lastUpdated === u.lastUpdated
              ) {
                return prev;
              }
              return {
                ...prev,
                priceNative: u.priceNative,
                priceInr: u.priceInr,
                priceUsd: u.priceUsd ?? prev.priceUsd,
                changeValue: u.changeValue,
                changePercent: u.changePercent,
                dayHigh: u.dayHigh,
                dayLow: u.dayLow,
                quoteStatus: u.quoteStatus,
                dataSource: u.dataSource,
                lastUpdated: u.lastUpdated,
                providerLabel: u.providerLabel,
                quotePending: false,
              };
            });
          }
        }
      } catch {
        // Ignore transient poll errors
      } finally {
        inFlight = false;
      }
    }, 2_500);
    return () => window.clearInterval(timer);
  }, [safeId, asset.market, asset.symbol, asset.exchange, liveSession.isOpen]);

  return (
    <div className={`min-h-screen flex flex-col ${marketTheme.canvasBg}`}>
      <MarketAppTopBar
        marketId={asset.market}
        sessionStatusLabel={liveSession.shortLabel}
        isOpen={liveSession.isOpen}
        loading={loadingQuote}
        backLabel={t('backToMarket')}
        onBack={onBack}
        onRefresh={() => void loadAssetDetails()}
      />
      <div className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-5 py-4 pb-24 md:pb-10 space-y-5">
      {/* Top Asset Title & Watchlist Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">{asset.symbol}</h1>
              <span className="text-xs font-semibold text-slate-500">· {asset.exchange}</span>
              <span className={`text-xs font-bold ${quoteBadge.toneClass}`}>· {quoteBadge.label}</span>
              <LiveSessionInlineCountdown market={asset.market} />
            </div>
            <p className="text-xs sm:text-sm text-slate-600 truncate">
              {asset.name} · {translateMarketName(t, asset.market)} · {asset.sectorOrCategory}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAssetDetails()}
            disabled={loadingQuote}
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingQuote ? 'animate-spin' : ''}`} />
            {t('refresh')}
          </button>

          <button
            type="button"
            onClick={() => void toggleWatchlist(asset)}
            aria-label={inWatchlist ? t('inWatchlist') : t('addWatchlist')}
            className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
              inWatchlist
                ? 'border-amber-300 bg-amber-50 text-amber-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Star className={`w-4 h-4 ${inWatchlist ? 'fill-amber-500 text-amber-500' : ''}`} />
            {inWatchlist ? t('inWatchlist') : t('addWatchlist')}
          </button>
        </div>
      </div>

      {/* API Notice or Error Banner */}
      {quoteError && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{quoteError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadAssetDetails()}
            className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-bold whitespace-nowrap"
          >
            {t('retry')}
          </button>
        </div>
      )}

      {asset.isSimulatedIndex && (
        <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50 text-xs text-blue-900 flex items-start gap-2">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700" />
          <span>
            <strong>{t('simulatedIndexPos')}</strong> {t('simulatedIndexPosDesc', { symbol: asset.symbol })}
          </span>
        </div>
      )}

      {asset.dataSource === 'demo' && (
        <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50 text-xs text-blue-900 flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0 text-blue-700" />
          <span>
            <strong>{t('statusDemo')}:</strong> {t('demoDataNotice', { symbol: asset.symbol })}
          </span>
        </div>
      )}

      {/* Main Price Hero + Demo Buy/Sell CTA Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-wrap items-center justify-between gap-5">
        <div>
          <div className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-1.5">
            <span className={`font-bold ${quoteBadge.toneClass}`}>{quoteBadge.label}</span>
            <span aria-hidden="true">·</span>
            <span>{asset.providerLabel || (asset.dataSource === 'live' ? 'Market API' : t('statusDemo'))}</span>
            {wsConnected && (asset.market === 'bitcoin' || asset.market === 'crypto') && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-emerald-700 font-semibold">{t('wsLive')}</span>
              </>
            )}
          </div>

          {loadingQuote && !hasPrice ? (
            <div className="h-10 w-44 rounded-lg bg-slate-100 animate-pulse mt-2" />
          ) : hasPrice ? (
            <>
              <div className="text-3xl sm:text-4xl font-extrabold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
                <LiveTickFlash value={asset.priceNative}>
                  {asset.isSimulatedIndex
                    ? (typeof asset.priceNative === 'number' && Number.isFinite(asset.priceNative) ? asset.priceNative : 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                    : formatNativeAssetPrice(asset)}
                </LiveTickFlash>
              </div>
              <div className="flex flex-wrap items-center gap-3 mt-1.5">
                <span
                  dir="ltr"
                  className={`inline-flex items-center gap-1 text-sm font-bold font-mono tabular-nums ${
                    isUp ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {isUp ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
                  {formatSignedPercent(asset.changePercent)}
                </span>
                {asset.nativeCurrency !== 'INR' && (
                  <span className="text-xs font-mono tabular-nums text-slate-500" dir="ltr">
                    INR: {formatInr(asset.priceInr)}
                  </span>
                )}
                {(asset.market === 'bitcoin' || asset.market === 'crypto') && (
                  <span className="text-xs font-mono tabular-nums text-slate-500" dir="ltr">
                    USD: {formatUsd(asset.priceUsd || asset.priceNative)}
                  </span>
                )}
                {asset.lastUpdated && (
                  <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-slate-500">
                    <Clock className="w-3.5 h-3.5" />
                    {t('lastUpdated')} {formatQuoteTimestamp(asset.lastUpdated)}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="text-sm font-semibold text-amber-700 mt-2">
              {t('quoteUnavailable')}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {(asset.market === 'us' || asset.market === 'bitcoin' || asset.market === 'crypto') && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setChartCurrency('USD')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                  chartCurrency === 'USD' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                USD
              </button>
              <button
                type="button"
                onClick={() => setChartCurrency('INR')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                  chartCurrency === 'INR' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                INR
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={!hasPrice}
            onClick={() => setTradeSide('BUY')}
            className="min-h-[48px] px-6 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition-colors disabled:opacity-40"
          >
            {t('demoBuy')}
          </button>
          <button
            type="button"
            disabled={!hasPrice}
            onClick={() => setTradeSide('SELL')}
            className="min-h-[48px] px-6 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold transition-colors disabled:opacity-40"
          >
            {t('demoSell')}
          </button>
        </div>
      </div>

      {/* Instant Live Open Position & P&L Strip right above the chart (visible immediately after BUY/SELL) */}
      {openPos && (() => {
        const metric = positionMetrics[openPos.assetId];
        const isLong = openPos.positionSide === 'LONG';
        const currPriceInr = metric?.currentPriceInr ?? (hasPrice ? asset.priceInr : openPos.avgBuyPriceInr);
        const pnlInr =
          metric?.unrealizedPnlInr ??
          (isLong
            ? (currPriceInr - openPos.avgBuyPriceInr) * openPos.quantity
            : (openPos.avgBuyPriceInr - currPriceInr) * openPos.quantity);
        const pnlPct =
          metric?.unrealizedPnlPercent ??
          (openPos.usedMarginInr > 0 ? (pnlInr / openPos.usedMarginInr) * 100 : 0);
        const isPosUp = pnlInr >= 0;
        const isFeedLive =
          asset.market === 'bitcoin' ||
          asset.market === 'crypto' ||
          asset.quoteStatus === 'live' ||
          liveSession.isOpen;

        return (
          <div
            className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
              isPosUp
                ? 'border-emerald-200 bg-emerald-50/80'
                : 'border-red-200 bg-red-50/80'
            }`}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span
                className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md border ${
                  isLong
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : 'bg-red-100 text-red-800 border-red-200'
                }`}
              >
                {isLong ? t('positionSideLong') : t('positionSideShort')} · {openPos.quantity}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 font-mono tabular-nums" dir="ltr">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isFeedLive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                  }`}
                />
                {formatInr(openPos.avgBuyPriceInr)} →{' '}
                <LiveTickFlash value={currPriceInr} className="font-bold text-slate-900">
                  {formatInr(currPriceInr)}
                </LiveTickFlash>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div
                dir="ltr"
                className={`text-base sm:text-lg font-extrabold font-mono tabular-nums ${
                  isPosUp ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                <LiveTickFlash value={pnlInr}>
                  {formatSignedInr(pnlInr)} ({formatSignedPercent(pnlPct)})
                </LiveTickFlash>
              </div>
              <button
                type="button"
                onClick={() => setShowSlTpModal(true)}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-800"
              >
                SL/TP
              </button>
              <button
                type="button"
                onClick={() => setShowCloseModal(true)}
                className="min-h-[34px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold"
              >
                {t('closePositionBtn')}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Interactive Intraday & Multi-Day TradingView Price Chart */}
      <InteractiveChart
        marketId={asset.market}
        symbol={asset.symbol}
        currency={chartCurrency}
        asset={asset}
        valueFormat={asset.isSimulatedIndex ? 'index' : 'currency'}
        timeframes={['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M', '3M', '1Y']}
        height={380}
        assetName={asset.name}
        livePrice={
          hasPrice
            ? asset.nativeCurrency === 'FX'
              ? asset.priceNative
              : chartCurrency === 'INR'
                ? asset.priceInr
                : asset.priceUsd || asset.priceNative
            : undefined
        }
        liveChangePercent={hasPrice ? asset.changePercent : undefined}
        liveUpdatedAt={asset.lastUpdated}
        onBuy={(prefill) => {
          setTradePrefill(prefill);
          setTradeSide('BUY');
        }}
        onSell={(prefill) => {
          setTradePrefill(prefill);
          setTradeSide('SELL');
        }}
        aiSignalLevels={aiLevels}
      />

      {/* Separate AI Smart Signal suggestion card (renders null & fetches nothing when OFF) */}
      <AiSignalAssetCard
        asset={asset}
        surface={marketTheme.visualMode === 'light' ? 'light' : 'dark'}
        onSignalChange={handleAiSignalChange}
        onApplyTrade={handleApplyAiTrade}
      />

      {/* Groww Overview & SIP + Delta Futures & Depth + Practice Option Chain */}
      <GrowwDeltaPanels
        asset={asset}
        hasPrice={hasPrice}
        onSelectLimitPrice={(side, priceNative) => {
          setTradePrefill({ orderType: 'LIMIT', limitPriceNative: priceNative });
          setTradeSide(side);
        }}
      />

      {/* Per-Asset Private Trading Plan Note */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setNoteOpen((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between gap-2 text-start hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <StickyNote className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="text-xs font-extrabold text-slate-900">
              {isHindi ? 'मेरा ट्रेडिंग प्लान नोट (निजी)' : 'My Trading Plan Note (Private)'}
            </span>
            {savedNote && !noteOpen && (
              <span className="text-[11px] text-slate-500 truncate">· {savedNote}</span>
            )}
          </div>
          <span className="text-[11px] font-bold text-blue-700 shrink-0">
            {noteOpen
              ? isHindi
                ? 'बंद करें'
                : 'Hide'
              : savedNote
                ? isHindi
                  ? 'एडिट करें'
                  : 'Edit'
                : isHindi
                  ? '+ नोट लिखें'
                  : '+ Add Note'}
          </span>
        </button>
        {noteOpen && (
          <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-2">
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder={
                isHindi
                  ? `${asset.symbol} के लिए आपका एंट्री कारण, सपोर्ट/रेजिस्टेंस या प्लान लिखें…`
                  : `Write your entry plan, key support/resistance, or reminder for ${asset.symbol}…`
              }
              className="w-full p-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-400">
                {noteDraft.length}/500 ·{' '}
                {isHindi ? 'केवल आपके डिवाइस पर सुरक्षित (डेस्कटॉप शॉर्टकट: B/S)' : 'Saved privately on this device (Desktop shortcuts: B/S)'}
              </span>
              <div className="flex items-center gap-2">
                {savedNote && (
                  <button
                    type="button"
                    onClick={() => {
                      saveAssetNote(safeId, '');
                      setSavedNote('');
                      setNoteDraft('');
                      window.dispatchEvent(new CustomEvent('sv360:asset-notes-updated'));
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 font-bold hover:bg-slate-100"
                  >
                    {isHindi ? 'हटाएँ' : 'Clear'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveNote}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold"
                >
                  {noteSavedFlash
                    ? isHindi
                      ? 'सेव हो गया!'
                      : 'Saved!'
                    : isHindi
                      ? 'नोट सेव करें'
                      : 'Save Note'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Open Position Card */}
      {openPos && (() => {
        const metric = positionMetrics[openPos.assetId];
        const isLong = openPos.positionSide === 'LONG';
        const currPriceInr = metric?.currentPriceInr ?? (hasPrice ? asset.priceInr : openPos.avgBuyPriceInr);
        const pnlInr =
          metric?.unrealizedPnlInr ??
          (isLong
            ? (currPriceInr - openPos.avgBuyPriceInr) * openPos.quantity
            : (openPos.avgBuyPriceInr - currPriceInr) * openPos.quantity);
        const pnlPct =
          metric?.unrealizedPnlPercent ??
          (openPos.usedMarginInr > 0 ? (pnlInr / openPos.usedMarginInr) * 100 : 0);
        const isPosUp = pnlInr >= 0;

        return (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-blue-900">{t('yourOpenPosition')}</span>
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

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSlTpModal(true)}
                  className="min-h-[38px] px-3 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-blue-600" />
                  {t('editSlTpBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCloseModal(true)}
                  className="min-h-[38px] px-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  {t('closePositionBtn')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 bg-white rounded-xl border border-blue-100 p-3.5 text-xs font-mono tabular-nums">
              <div>
                <div className="text-[11px] text-slate-500 font-sans">{t('qtyLabel')}</div>
                <div className="font-bold text-slate-900 mt-0.5" dir="ltr">
                  {openPos.quantity} {openPos.symbol}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 font-sans">{t('entryPriceLabel')}</div>
                <div className="font-bold text-slate-900 mt-0.5" dir="ltr">
                  {formatInr(openPos.entryPriceInr)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 font-sans">{t('avgPriceLabel')}</div>
                <div className="font-bold text-slate-900 mt-0.5" dir="ltr">
                  {formatInr(openPos.avgBuyPriceInr)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 font-sans">{t('currentPriceLabel')}</div>
                <div className="font-bold text-blue-700 mt-0.5" dir="ltr">
                  <LiveTickFlash value={currPriceInr}>{formatInr(currPriceInr)}</LiveTickFlash>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 font-sans">{t('usedMarginLabel')}</div>
                <div className="font-bold text-slate-900 mt-0.5" dir="ltr">
                  {formatInr(openPos.usedMarginInr)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 font-sans">{t('unrealizedPnl')}</div>
                <div
                  dir="ltr"
                  className={`font-extrabold mt-0.5 ${isPosUp ? 'text-emerald-600' : 'text-red-600'}`}
                >
                  <LiveTickFlash value={pnlInr}>
                    {formatSignedInr(pnlInr)} ({formatSignedPercent(pnlPct)})
                  </LiveTickFlash>
                </div>
              </div>
            </div>

            {(openPos.stopLossNative || openPos.takeProfitNative || reservedSellQty > 0) && (
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                {openPos.stopLossNative ? (
                  <span className="px-2.5 py-1 rounded-md bg-red-50 border border-red-200 text-red-700 font-semibold">
                    {t('stopLossLabel')}:{' '}
                    {formatNativeAssetPrice({ ...asset, priceNative: openPos.stopLossNative })}
                  </span>
                ) : null}
                {openPos.takeProfitNative ? (
                  <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
                    {t('takeProfitLabel')}:{' '}
                    {formatNativeAssetPrice({ ...asset, priceNative: openPos.takeProfitNative })}
                  </span>
                ) : null}
                {reservedSellQty > 0 && isLong && (
                  <span className="text-amber-800 font-semibold">
                    {t('availableToSell')}: {availableSellQty} · {t('reservedVirtualQty')}: {reservedSellQty}
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Market Statistics Grid */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900">{t('marketDetailsFundamentals')}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="text-xs text-slate-500">{t('dayHigh')}</div>
            <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
              {hasPrice ? formatNativeAssetPrice({ ...asset, priceNative: asset.dayHigh }) : '—'}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="text-xs text-slate-500">{t('dayLow')}</div>
            <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
              {hasPrice ? formatNativeAssetPrice({ ...asset, priceNative: asset.dayLow }) : '—'}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="text-xs text-slate-500">{t('prevClose')}</div>
            <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
              {hasPrice ? formatNativeAssetPrice({ ...asset, priceNative: asset.prevClose }) : '—'}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="text-xs text-slate-500">{t('volumeLiquidity')}</div>
            <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1">
              {asset.volumeLabel}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="text-xs text-slate-500">{t('marketStatusLabel')}</div>
            <div className="text-sm font-bold text-slate-900 mt-1">
              {liveSession.shortLabel}
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-0.5" dir="ltr">
              {liveSession.sessionHoursIst}
            </div>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <div className="text-xs text-slate-500">{t('inrValue')}</div>
            <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
              {hasPrice ? formatInr(asset.priceInr) : '—'}
            </div>
          </div>
        </div>
      </section>

      {tradeSide && hasPrice && (
        <DemoTradeModal
          asset={asset}
          initialSide={tradeSide}
          prefill={tradePrefill}
          onClose={() => {
            setTradeSide(null);
            setTradePrefill(undefined);
          }}
        />
      )}

      {showCloseModal && openPos && (
        <ClosePositionModal
          position={openPos}
          onClose={() => setShowCloseModal(false)}
        />
      )}

      {showSlTpModal && openPos && (
        <EditSlTpModal
          position={openPos}
          onClose={() => setShowSlTpModal(false)}
        />
      )}

      {/* Sticky Mobile Bottom BUY / SELL Action Bar (anchored flush to bottom since global nav is hidden) */}
      {hasPrice && (
        <div className={`md:hidden fixed bottom-0 inset-x-0 z-30 border-t backdrop-blur-md px-3 py-2.5 pb-safe flex items-center gap-2.5 shadow-lg ${marketTheme.bottomBarBg}`}>
          <button
            type="button"
            onClick={() => {
              setTradePrefill(undefined);
              setTradeSide('SELL');
            }}
            className={`flex-1 min-h-[46px] rounded-xl text-sm font-extrabold transition-colors ${marketTheme.sellBtn}`}
          >
            {t('demoSell')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTradePrefill(undefined);
              setTradeSide('BUY');
            }}
            className={`flex-1 min-h-[46px] rounded-xl text-sm font-extrabold transition-colors ${marketTheme.buyBtn}`}
          >
            {t('demoBuy')}
          </button>
        </div>
      )}
      </div>
    </div>
  );
};

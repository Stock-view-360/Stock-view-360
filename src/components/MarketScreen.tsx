import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpDown,
  ArrowUpRight,
  Bell,
  Bitcoin,
  CandlestickChart,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Globe2,
  IndianRupee,
  Info,
  Radio,
  RefreshCw,
  Repeat,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useTrading } from '../context/TradingContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { getFallbackAsset, getFallbackMarketFeed } from '../lib/clientMarketFallback.ts';
import { DEMO_US_INDICES } from '../data/demoMarketCatalog.ts';
import type { MarketAsset, MarketFeedResponse, MarketId, MarketIndex, SortOption } from '../types/market.ts';
import type { ChartPrefillPayload } from '../types/chartTools.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatQuoteTimestamp,
  formatSignedPercent,
  formatUsd,
  indexToSimulatedAsset,
  translateQuoteStatus,
} from '../utils/formatters.ts';
import { InteractiveChart } from './InteractiveChart.tsx';
import { GrowwDeltaPanels } from './GrowwDeltaPanels.tsx';
import { DemoTradeModal } from './DemoTradeModal.tsx';
import {
  MarketHistoryPanel,
  MarketPositionsPanel,
  MarketWatchlistPanel,
  MarketWorkspaceHeader,
  type MarketSectionTab,
} from './MarketWorkspaceTabs.tsx';
import { MarketSettingsPanel } from './MarketSettingsPanel.tsx';
import { MARKET_CONFIGS } from '../markets/index.ts';
import {
  formatMarketLiveClock,
  loadMarketPrefs,
  MARKET_APP_THEMES,
  type MarketAppPrefs,
} from '../markets/themes.ts';
import { evaluateProTriggers } from '../lib/proTradingExtras.ts';

interface MarketScreenProps {
  marketId: MarketId;
  onBack: () => void;
  onSelectAsset: (asset: MarketAsset) => void;
  onOpenAuth?: () => void;
  onSwitchMarket?: (market: MarketId) => void;
  onOpenGlobalSettings?: () => void;
}

const PAGE_SIZE = 12;

export const MarketScreen: React.FC<MarketScreenProps> = ({
  marketId,
  onBack,
  onSelectAsset,
  onOpenAuth,
  onSwitchMarket,
  onOpenGlobalSettings,
}) => {
  const {
    feeds,
    wsConnected,
    loadingMarkets,
    marketErrors,
    refreshMarket,
    isInWatchlist,
    toggleWatchlist,
    allAssetsMap,
    account,
    registerAssets,
  } = useTrading();
  const { t } = useLanguage();
  const appTheme = MARKET_APP_THEMES[marketId];
  const [sectionTab, setSectionTab] = useState<MarketSectionTab>('overview');
  const [appPrefs, setAppPrefs] = useState<MarketAppPrefs>(() => loadMarketPrefs(marketId));
  const [appClockNow, setAppClockNow] = useState<number>(() => Date.now());
  const [showAppSwitcher, setShowAppSwitcher] = useState(false);
  const [usIndices, setUsIndices] = useState<MarketIndex[]>(DEMO_US_INDICES);

  useEffect(() => {
    const id = window.setInterval(() => setAppClockNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setAppPrefs(loadMarketPrefs(marketId));
    setShowAppSwitcher(false);
  }, [marketId]);

  const [triggerNotices, setTriggerNotices] = useState<string[]>([]);

  useEffect(() => {
    if (allAssetsMap.size === 0) return;
    const priceMap = new Map<string, number>();
    allAssetsMap.forEach((a, key) => {
      if (a.priceNative > 0) priceMap.set(key, a.priceNative);
    });
    const hits = evaluateProTriggers(priceMap);
    if (hits.length > 0) {
      setTriggerNotices((prev) => [...hits, ...prev].slice(0, 5));
    }
  }, [allAssetsMap]);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [exchangeFilter, setExchangeFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortOption, setSortOption] = useState<SortOption>('default');
  const [page, setPage] = useState<number>(1);
  const [cryptoCurrency, setCryptoCurrency] = useState<'INR' | 'USD'>(account.currencyPreference);
  const [btcPairFilter, setBtcPairFilter] = useState<'ALL' | 'INR' | 'USD'>('ALL');
  const [selectedChartSymbol, setSelectedChartSymbol] = useState<string | null>(null);
  const featuredChartRef = useRef<HTMLElement | null>(null);

  const [tradeModalState, setTradeModalState] = useState<{
    asset: MarketAsset;
    side: 'BUY' | 'SELL';
    prefill?: ChartPrefillPayload;
  } | null>(null);

  const [pagedFeed, setPagedFeed] = useState<MarketFeedResponse | null>(null);
  const [queryLoading, setQueryLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch filtered, sorted, paginated feed from backend
  const fetchPagedMarket = useCallback(
    async (silent = false) => {
      if (marketId === 'bitcoin') return;
      if (!silent) setQueryLoading(true);
      setQueryError(null);
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: String(PAGE_SIZE),
          exchange: exchangeFilter,
          category: categoryFilter,
          sort: sortOption,
        });
        if (debouncedSearch) {
          params.set('search', debouncedSearch);
        }
        let data: (MarketFeedResponse & { error?: string; details?: string }) | null = null;
        if (hasConfiguredBackend()) {
          try {
            const res = await fetch(apiUrl(`/api/markets/${marketId}?${params.toString()}`));
            const rawText = await res.text();
            if (rawText) {
              try {
                data = JSON.parse(rawText) as MarketFeedResponse & { error?: string; details?: string };
              } catch {
                data = null;
              }
            }
            if (!res.ok || !data || typeof data !== 'object' || !Array.isArray(data.assets)) {
              data = null;
            }
          } catch {
            data = null;
          }
        }
        if (!data) {
          data = await getFallbackMarketFeed(marketId, {
            page,
            pageSize: PAGE_SIZE,
            search: debouncedSearch,
            exchange: exchangeFilter,
            category: categoryFilter,
            sort: sortOption,
          });
        }
        setPagedFeed(data);
        if (data.assets.length > 0) {
          registerAssets(data.assets);
        }
      } catch (err) {
        if (!silent) {
          setQueryError(err instanceof Error ? err.message : 'Unable to load market listings.');
        }
      } finally {
        if (!silent) setQueryLoading(false);
      }
    },
    [marketId, page, exchangeFilter, categoryFilter, sortOption, debouncedSearch, registerAssets]
  );

  useEffect(() => {
    void fetchPagedMarket(false);
  }, [fetchPagedMarket]);

  const baseFeed = feeds[marketId];
  const activeFeed = marketId === 'bitcoin' ? baseFeed : pagedFeed || baseFeed;

  // Adaptive low-latency polling when market is open (complements live WebSocket stream)
  useEffect(() => {
    const pollMs = activeFeed?.pollIntervalMs || 20_000;
    const isOpen = activeFeed?.marketStatus?.isOpen ?? true;
    if (!isOpen) return;

    const timer = setInterval(() => {
      if (marketId === 'bitcoin') {
        void refreshMarket('bitcoin');
      } else {
        void fetchPagedMarket(true);
      }
    }, Math.max(12_000, pollMs));

    return () => clearInterval(timer);
  }, [marketId, activeFeed?.pollIntervalMs, activeFeed?.marketStatus?.isOpen, fetchPagedMarket, refreshMarket]);

  const isLoading = marketId === 'bitcoin' ? loadingMarkets[marketId] : queryLoading && !pagedFeed;
  const activeError = queryError || marketErrors[marketId];

  const assets = useMemo(() => {
    const raw = (activeFeed?.assets || []).filter((item) =>
      marketId === 'crypto' ? item.symbol.toUpperCase() !== 'BTC' : true
    );
    return raw.map((item) => {
      const live = allAssetsMap.get(item.assetId);
      if (live && !live.quotePending) {
        const liveTs = live.lastUpdated ? Date.parse(live.lastUpdated) : 0;
        const itemTs = item.lastUpdated ? Date.parse(item.lastUpdated) : 0;
        return liveTs >= itemTs ? live : item;
      }
      return item;
    });
  }, [activeFeed?.assets, allAssetsMap, marketId]);

  const categories = activeFeed?.categories || [];
  const totalAssetsCount = activeFeed?.totalAssetsCount ?? assets.length;
  const totalPages = activeFeed?.totalPages ?? 1;
  const currentPage = activeFeed?.page ?? page;

  // Hydrate live US benchmark indices (NASDAQ, S&P 500, DOW JONES) for US Market section
  useEffect(() => {
    if (marketId !== 'us') return;
    if (baseFeed?.indices && baseFeed.indices.length > 0) {
      setUsIndices(baseFeed.indices);
      return;
    }
    let cancelled = false;
    (async () => {
      const updated = await Promise.all(
        DEMO_US_INDICES.map(async (idx) => {
          try {
            const { asset } = await getFallbackAsset('us', idx.symbol);
            if (!asset || asset.priceNative <= 0) return idx;
            return {
              ...idx,
              value: asset.priceNative,
              pointsChange: asset.changeValue,
              changePercent: asset.changePercent,
              dayHigh: asset.dayHigh,
              dayLow: asset.dayLow,
              prevClose: asset.prevClose,
              dataSource: asset.dataSource,
              quoteStatus: asset.quoteStatus,
              lastUpdated: asset.lastUpdated,
              providerLabel: asset.providerLabel,
            };
          } catch {
            return idx;
          }
        })
      );
      if (!cancelled) setUsIndices(updated);
    })();
    return () => {
      cancelled = true;
    };
  }, [marketId, baseFeed?.indices]);

  useEffect(() => {
    setSectionTab('overview');
  }, [marketId]);

  const titleMap: Record<MarketId, { title: string; subtitle: string }> = {
    india: {
      title: t('marketIndia'),
      subtitle: t('marketIndiaDesc'),
    },
    us: {
      title: t('marketUs'),
      subtitle: t('marketUsDesc'),
    },
    forex: {
      title: t('marketForex'),
      subtitle: t('marketForexDesc'),
    },
    bitcoin: {
      title: t('marketBitcoin'),
      subtitle: t('marketBitcoinDesc'),
    },
    crypto: {
      title: t('marketCrypto'),
      subtitle: t('marketCryptoDesc'),
    },
  };

  const btcAsset = useMemo(() => {
    if (marketId !== 'bitcoin') return undefined;
    const raw = Array.isArray(baseFeed?.assets) ? baseFeed.assets[0] : undefined;
    if (!raw) return undefined;
    return allAssetsMap.get(raw.assetId) || raw;
  }, [marketId, baseFeed, allAssetsMap]);

  useEffect(() => {
    setSelectedChartSymbol(null);
  }, [marketId]);

  const marketFolderConfig = MARKET_CONFIGS[marketId];

  const quickChartSymbols = useMemo(
    () => (marketId === 'bitcoin' ? [] : marketFolderConfig.quickChartSymbols),
    [marketId, marketFolderConfig]
  );

  const featuredMarketAsset = useMemo(() => {
    if (marketId === 'bitcoin') return undefined;
    const pool = [...(Array.isArray(baseFeed?.assets) ? baseFeed.assets : []), ...assets];
    const targetSym = selectedChartSymbol || marketFolderConfig.defaultSymbol;
    const picked =
      pool.find((a) => a.symbol.toUpperCase() === targetSym.toUpperCase()) ||
      pool.find((a) => !a.quotePending && a.priceNative > 0);
    if (!picked) return undefined;
    return allAssetsMap.get(picked.assetId) || picked;
  }, [marketId, selectedChartSymbol, baseFeed?.assets, assets, allAssetsMap]);

  // Hydrate live quote automatically if user selects a paginated stock whose quote is still pending
  useEffect(() => {
    if (!featuredMarketAsset || !hasConfiguredBackend()) return;
    if (!featuredMarketAsset.quotePending && featuredMarketAsset.priceNative > 0) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          apiUrl(`/api/asset/${featuredMarketAsset.market}/${encodeURIComponent(featuredMarketAsset.symbol)}`)
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { asset?: MarketAsset | null };
        if (data?.asset && !cancelled) {
          registerAssets([data.asset]);
        }
      } catch {
        // Ignore network error; chart component displays real chart API status independently
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [featuredMarketAsset, registerAssets]);

  const handleRefresh = () => {
    void refreshMarket(marketId);
    if (marketId !== 'bitcoin') {
      void fetchPagedMarket(false);
    }
  };

  const feedStatusBadge = activeFeed
    ? translateQuoteStatus(t, activeFeed.quoteStatus, activeFeed.dataSource)
    : null;

  const translatedSessionStatus = useMemo(() => {
    const ms = activeFeed?.marketStatus;
    if (!ms || typeof ms.statusLabel !== 'string') return '';
    if (ms.statusLabel.includes('24/7')) return t('market247');
    if (ms.statusLabel.includes('24/5')) return t('market245');
    return ms.isOpen ? t('marketOpen') : t('marketClosed');
  }, [activeFeed?.marketStatus, t]);

  const AppIcon =
    marketId === 'india'
      ? IndianRupee
      : marketId === 'us'
        ? Globe2
        : marketId === 'bitcoin'
          ? Bitcoin
          : marketId === 'crypto'
            ? Coins
            : Repeat;

  return (
    <div className="space-y-5">
      {triggerNotices.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-1.5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
              <Bell className="w-3.5 h-3.5 text-amber-600" />
              Trigger Alert ({triggerNotices.length})
            </span>
            <button
              type="button"
              onClick={() => setTriggerNotices([])}
              aria-label="Dismiss alerts"
              className="p-1 rounded-lg text-amber-700 hover:bg-amber-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {triggerNotices.map((msg, idx) => (
            <div key={`${msg}-${idx}`} className="text-[11px] font-semibold text-amber-900">
              {msg}
            </div>
          ))}
        </div>
      )}

      {/* Unique Branded Standalone Mini-App Hero Header */}
      <div className={`rounded-2xl p-4 sm:p-5 text-white shadow-sm relative ${appTheme.heroBg}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label={t('backToHome')}
              className="min-h-[42px] px-3 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-sm border border-white/20 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-white transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
              <span className="hidden sm:inline">Apps</span>
            </button>

            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
              <AppIcon className="w-5 h-5 text-white" />
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-white/80">
                <span>{appTheme.shortBrand}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {formatMarketLiveClock(appClockNow, appTheme.timeZoneIana, appTheme.timezone)}
                </span>
                {activeFeed?.marketStatus && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-white font-bold">{translatedSessionStatus}</span>
                  </>
                )}
              </div>
              <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-white leading-snug">
                {appTheme.appTitle}
              </h1>
              <p className="text-xs text-white/80 truncate">{appTheme.tagline}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            {onSwitchMarket && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowAppSwitcher((v) => !v)}
                  className="min-h-[40px] px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>Switch App</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
                {showAppSwitcher && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setShowAppSwitcher(false)}
                      aria-hidden="true"
                    />
                    <div className="absolute end-0 top-full mt-1.5 z-50 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xl space-y-0.5">
                      {(['india', 'us', 'bitcoin', 'crypto', 'forex'] as MarketId[]).map((mId) => {
                        const mTheme = MARKET_APP_THEMES[mId];
                        const isCur = mId === marketId;
                        return (
                          <button
                            key={mId}
                            type="button"
                            onClick={() => {
                              setShowAppSwitcher(false);
                              if (!isCur) onSwitchMarket(mId);
                            }}
                            className={`w-full text-start px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-between transition-colors ${
                              isCur ? mTheme.activeTab : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <span>{mTheme.appTitle}</span>
                            {isCur && <span className="text-[10px]">Active</span>}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={handleRefresh}
              disabled={isLoading || queryLoading}
              aria-label={t('refreshQuotes')}
              className="min-h-[40px] px-3 rounded-xl bg-white text-slate-900 hover:bg-white/90 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading || queryLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{t('refreshQuotes')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Independent Per-Market KPI Mini-Dashboard & 5-Tab App Nav */}
      <MarketWorkspaceHeader
        marketId={marketId}
        activeTab={sectionTab}
        onChangeTab={setSectionTab}
        assetCountLabel={
          marketId === 'bitcoin'
            ? '1 (BTC)'
            : marketId === 'india'
              ? `${totalAssetsCount + (baseFeed?.indices?.length || 0)}`
              : marketId === 'us'
                ? `${totalAssetsCount + usIndices.length}`
                : `${totalAssetsCount}`
        }
      />

      {sectionTab === 'watchlist' && (
        <MarketWatchlistPanel
          marketId={marketId}
          onSelectAsset={onSelectAsset}
          onTrade={(asset, side) => setTradeModalState({ asset, side })}
          onGoOverview={() => setSectionTab('overview')}
        />
      )}

      {sectionTab === 'positions' && (
        <MarketPositionsPanel
          marketId={marketId}
          onSelectAsset={onSelectAsset}
          onOpenAuth={onOpenAuth}
          onGoOverview={() => setSectionTab('overview')}
        />
      )}

      {sectionTab === 'history' && (
        <MarketHistoryPanel marketId={marketId} onOpenAuth={onOpenAuth} />
      )}

      {sectionTab === 'settings' && (
        <MarketSettingsPanel
          marketId={marketId}
          prefs={appPrefs}
          onChangePrefs={(next) => {
            setAppPrefs(next);
            if (marketId === 'bitcoin' || marketId === 'crypto') {
              setCryptoCurrency(next.displayCurrency);
            }
          }}
          onOpenGlobalSettings={onOpenGlobalSettings}
        />
      )}

      {sectionTab === 'overview' && (
        <>
          {/* Explicit API Error Banner if Upstream API Failed */}
          {(activeError || activeFeed?.apiError) && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{activeError || activeFeed?.apiError}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-semibold whitespace-nowrap"
          >
            {t('retry')}
          </button>
        </div>
      )}

      {/* Honest Data Source + Market Session + Last Updated Banner */}
      {activeFeed && feedStatusBadge && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            activeFeed.quoteStatus === 'live'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : activeFeed.quoteStatus === 'closed'
                ? 'bg-slate-50 border-slate-200 text-slate-800'
                : activeFeed.quoteStatus === 'delayed'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <div className="flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className={`font-bold ${feedStatusBadge.toneClass}`}>{feedStatusBadge.label}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{activeFeed.notice}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums opacity-90">
            {wsConnected && (marketId === 'bitcoin' || marketId === 'crypto') && (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                <Radio className="w-3.5 h-3.5" />
                {t('wsLive')}
              </span>
            )}
            <span>
              {t('session')}: <span dir="ltr">{activeFeed.marketStatus?.sessionHours || '—'}</span>
            </span>
            <span>
              {t('updated')}:{' '}
              <span dir="ltr">
                {activeFeed.lastUpdated ? formatQuoteTimestamp(activeFeed.lastUpdated) : t('pending')}
              </span>
            </span>
          </div>
        </div>
      )}

      {/* INDIAN MARKET INDICES: NIFTY 50, SENSEX, NIFTY 100, NIFTY 500 with Demo BUY/SELL */}
      {marketId === 'india' && baseFeed?.indices && baseFeed.indices.length > 0 && (
        <section className="space-y-3" aria-label={t('indianMarketIndices')}>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                {t('indianMarketIndices')}
              </h2>
              <p className="text-xs text-slate-500">{t('indianIndicesSub')}</p>
            </div>
          </div>

          {/* Educational Index Trading Notice */}
          <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50 text-xs text-blue-900 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-700" />
            <span>
              <strong>{t('educationalIndexTitle')}</strong> {t('educationalIndexDesc')}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {baseFeed.indices.map((rawIdx) => {
              const baseSim = indexToSimulatedAsset(rawIdx);
              const simAsset = allAssetsMap.get(baseSim.assetId) || baseSim;
              const isPositive = simAsset.changeValue >= 0;
              const formattedVal = new Intl.NumberFormat('en-IN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              }).format(simAsset.priceNative);
              const formattedPts = new Intl.NumberFormat('en-IN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              }).format(Math.abs(simAsset.changeValue));
              const idxBadge = translateQuoteStatus(t, simAsset.quoteStatus, simAsset.dataSource);

              return (
                <div
                  key={rawIdx.indexId}
                  className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-bold text-slate-900 text-base" dir="ltr">
                          {rawIdx.name}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-blue-700" dir="ltr">
                          {rawIdx.exchange}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-bold ${idxBadge.toneClass}`}>{idxBadge.label}</span>
                      </div>
                      <div
                        className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-slate-900 mt-1"
                        dir="ltr"
                      >
                        {formattedVal}
                      </div>
                      {simAsset.lastUpdated && (
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {t('updated')} <span dir="ltr">{formatQuoteTimestamp(simAsset.lastUpdated)}</span>
                        </div>
                      )}
                    </div>

                    <div className="text-end font-mono tabular-nums" dir="ltr">
                      <div
                        className={`inline-flex items-center justify-end gap-1 text-sm sm:text-base font-bold ${
                          isPositive ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {isPositive ? (
                          <ArrowUpRight className="w-4 h-4 shrink-0" />
                        ) : (
                          <ArrowDownRight className="w-4 h-4 shrink-0" />
                        )}
                        <span>
                          {isPositive ? '+' : '-'}
                          {formattedPts} pts
                        </span>
                      </div>
                      <div
                        className={`text-xs font-bold mt-0.5 ${
                          isPositive ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {formatSignedPercent(simAsset.changePercent)}
                      </div>
                    </div>
                  </div>

                  {/* High / Low / Prev Close + Visible Demo Buy / Demo Sell for NIFTY 50 & SENSEX */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                      <span>
                        {t('high')}:{' '}
                        <strong className="text-slate-800" dir="ltr">
                          {(typeof simAsset.dayHigh === 'number' && Number.isFinite(simAsset.dayHigh) ? simAsset.dayHigh : 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </strong>
                      </span>
                      <span>
                        {t('low')}:{' '}
                        <strong className="text-slate-800" dir="ltr">
                          {(typeof simAsset.dayLow === 'number' && Number.isFinite(simAsset.dayLow) ? simAsset.dayLow : 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </strong>
                      </span>
                      <span>
                        {t('prev')}:{' '}
                        <strong className="text-slate-800" dir="ltr">
                          {(typeof simAsset.prevClose === 'number' && Number.isFinite(simAsset.prevClose) ? simAsset.prevClose : 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </strong>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setTradeModalState({ asset: simAsset, side: 'BUY' })}
                        className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                      >
                        {t('demoBuy')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTradeModalState({ asset: simAsset, side: 'SELL' })}
                        className="min-h-[38px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors"
                      >
                        {t('demoSell')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectAsset(simAsset)}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors"
                      >
                        {t('details')}
                      </button>
                    </div>
                  </div>

                  <InteractiveChart
                    marketId="india"
                    symbol={rawIdx.symbol}
                    currency="INR"
                    asset={simAsset}
                    valueFormat="index"
                    timeframes={['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M', '3M', '1Y']}
                    height={230}
                    compact
                    assetName={rawIdx.name}
                    livePrice={simAsset.priceNative}
                    liveChangePercent={simAsset.changePercent}
                    liveUpdatedAt={simAsset.lastUpdated}
                    onBuy={(prefill) => setTradeModalState({ asset: simAsset, side: 'BUY', prefill })}
                    onSell={(prefill) => setTradeModalState({ asset: simAsset, side: 'SELL', prefill })}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* US MARKET BENCHMARK INDICES: NASDAQ, S&P 500, DOW JONES with Demo BUY/SELL & Live Charts */}
      {marketId === 'us' && usIndices.length > 0 && (
        <section className="space-y-3" aria-label="US Market Indices">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              US Market Indices (NASDAQ · S&amp;P 500 · DOW JONES)
            </h2>
            <p className="text-xs text-slate-500">
              Live US benchmark charts &amp; practice index trading — strictly isolated inside US Market.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {usIndices.map((rawIdx) => {
              const baseSim = indexToSimulatedAsset(rawIdx, activeFeed?.usdInrRate || 84.85);
              const simAsset = allAssetsMap.get(baseSim.assetId) || baseSim;
              const isPositive = simAsset.changeValue >= 0;
              const idxBadge = translateQuoteStatus(t, simAsset.quoteStatus, simAsset.dataSource);

              return (
                <div
                  key={rawIdx.indexId}
                  className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-extrabold text-slate-900 text-sm" dir="ltr">
                          {rawIdx.name}
                        </span>
                        <span className={`font-bold ${idxBadge.toneClass}`}>{idxBadge.label}</span>
                      </div>
                      <div
                        className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1"
                        dir="ltr"
                      >
                        {simAsset.priceNative.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </div>
                    </div>

                    <div className="text-end font-mono tabular-nums shrink-0" dir="ltr">
                      <div
                        className={`inline-flex items-center gap-0.5 text-xs font-bold ${
                          isPositive ? 'text-[#089981]' : 'text-[#F23645]'
                        }`}
                      >
                        {isPositive ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {isPositive ? '+' : ''}
                        {simAsset.changeValue.toFixed(2)}
                      </div>
                      <div
                        className={`text-[11px] font-bold ${
                          isPositive ? 'text-[#089981]' : 'text-[#F23645]'
                        }`}
                      >
                        {formatSignedPercent(simAsset.changePercent)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTradeModalState({ asset: simAsset, side: 'BUY' })}
                      className="flex-1 min-h-[36px] rounded-xl bg-[#089981] hover:bg-[#07826d] text-white text-xs font-bold"
                    >
                      {t('demoBuy')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTradeModalState({ asset: simAsset, side: 'SELL' })}
                      className="flex-1 min-h-[36px] rounded-xl bg-[#F23645] hover:bg-[#d82a39] text-white text-xs font-bold"
                    >
                      {t('demoSell')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectAsset(simAsset)}
                      className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                    >
                      {t('details')}
                    </button>
                  </div>

                  <InteractiveChart
                    marketId="us"
                    symbol={rawIdx.symbol}
                    currency="USD"
                    asset={simAsset}
                    valueFormat="index"
                    timeframes={['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M', '3M', '1Y']}
                    height={190}
                    compact
                    assetName={rawIdx.name}
                    livePrice={simAsset.priceNative}
                    liveChangePercent={simAsset.changePercent}
                    liveUpdatedAt={simAsset.lastUpdated}
                    onBuy={(prefill) => setTradeModalState({ asset: simAsset, side: 'BUY', prefill })}
                    onSell={(prefill) => setTradeModalState({ asset: simAsset, side: 'SELL', prefill })}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* DEDICATED BITCOIN MARKET VIEW (Screen 5) */}
      {marketId === 'bitcoin' && !btcAsset && (
        isLoading ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="h-32 rounded-2xl border border-slate-200 bg-slate-50 animate-pulse" />
              <div className="h-32 rounded-2xl border border-slate-200 bg-slate-50 animate-pulse" />
            </div>
            <div className="h-72 rounded-2xl border border-slate-200 bg-slate-50 animate-pulse" />
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800">{activeError || t('quoteUnavailable')}</p>
            <button
              type="button"
              onClick={handleRefresh}
              className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('retry')}
            </button>
          </div>
        )
      )}

      {marketId === 'bitcoin' && btcAsset && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(['ALL', 'INR', 'USD'] as const).map((pairMode) => (
                <button
                  key={pairMode}
                  type="button"
                  onClick={() => {
                    setBtcPairFilter(pairMode);
                    if (pairMode === 'INR' || pairMode === 'USD') {
                      setCryptoCurrency(pairMode);
                    }
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                    btcPairFilter === pairMode ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {pairMode === 'ALL' ? t('bothBtcPairs') : `BTC/${pairMode}`}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setTradeModalState({ asset: btcAsset, side: 'BUY' })}
                className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition-colors"
              >
                {t('demoBuyBtc')}
              </button>
              <button
                type="button"
                onClick={() => setTradeModalState({ asset: btcAsset, side: 'SELL' })}
                className="min-h-[44px] px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold transition-colors"
              >
                {t('demoSellBtc')}
              </button>
              <button
                type="button"
                onClick={() => onSelectAsset(btcAsset)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50"
              >
                {t('fullDetails')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(btcPairFilter === 'ALL' || btcPairFilter === 'INR') && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-500" dir="ltr">
                      {t('marketBitcoinShort')} · BTC/INR
                    </span>
                    <span
                      className={`font-bold ${
                        translateQuoteStatus(t, btcAsset.quoteStatus, btcAsset.dataSource).toneClass
                      }`}
                    >
                      {translateQuoteStatus(t, btcAsset.quoteStatus, btcAsset.dataSource).label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleWatchlist(btcAsset)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-amber-600"
                  >
                    <Star className={`w-4 h-4 ${isInWatchlist(btcAsset.assetId) ? 'fill-amber-500 text-amber-500' : ''}`} />
                    {isInWatchlist(btcAsset.assetId) ? t('saved') : t('watchlistLabel')}
                  </button>
                </div>
                <div className="text-3xl font-extrabold font-mono tabular-nums text-slate-900" dir="ltr">
                  {formatInr(btcAsset.priceInr)}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 font-bold font-mono tabular-nums ${
                      btcAsset.changePercent >= 0 ? 'text-emerald-600' : 'text-red-600'
                    }`}
                    dir="ltr"
                  >
                    {btcAsset.changePercent >= 0 ? (
                      <ArrowUpRight className="w-4 h-4" />
                    ) : (
                      <ArrowDownRight className="w-4 h-4" />
                    )}
                    {formatSignedPercent(btcAsset.changePercent)} (24h)
                  </span>
                  {btcAsset.lastUpdated && (
                    <span className="text-slate-500 font-mono tabular-nums">
                      {t('updated')} <span dir="ltr">{formatQuoteTimestamp(btcAsset.lastUpdated)}</span>
                    </span>
                  )}
                </div>
              </div>
            )}

            {(btcPairFilter === 'ALL' || btcPairFilter === 'USD') && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500" dir="ltr">
                    {t('marketBitcoinShort')} · BTC/USD
                  </span>
                  <span className="text-xs text-slate-500 font-mono tabular-nums" dir="ltr">
                    1 USD = ₹{(baseFeed?.usdInrRate || 84.85).toFixed(2)}
                  </span>
                </div>
                <div className="text-3xl font-extrabold font-mono tabular-nums text-slate-900" dir="ltr">
                  {formatUsd(btcAsset.priceUsd || btcAsset.priceNative)}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums" dir="ltr">
                  {t('high')}: {formatUsd(btcAsset.dayHigh)} · {t('low')}: {formatUsd(btcAsset.dayLow)}
                </div>
              </div>
            )}
          </div>

          <InteractiveChart
            key={`btc-${appPrefs.defaultTimeframe}-${appPrefs.showMA}-${appPrefs.showVolume}-${appPrefs.showRSI}-${appPrefs.showMACD}`}
            marketId="bitcoin"
            symbol="BTC"
            currency={cryptoCurrency}
            asset={btcAsset}
            timeframes={['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M', '3M', '1Y']}
            height={360}
            assetName="Bitcoin"
            initialTimeframe={appPrefs.defaultTimeframe}
            initialShowMA={appPrefs.showMA}
            initialShowVolume={appPrefs.showVolume}
            initialShowRSI={appPrefs.showRSI}
            initialShowMACD={appPrefs.showMACD}
            livePrice={
              cryptoCurrency === 'INR'
                ? btcAsset.priceInr
                : btcAsset.priceUsd || btcAsset.priceNative
            }
            liveChangePercent={btcAsset.changePercent}
            liveUpdatedAt={btcAsset.lastUpdated}
            onBuy={(prefill) => setTradeModalState({ asset: btcAsset, side: 'BUY', prefill })}
            onSell={(prefill) => setTradeModalState({ asset: btcAsset, side: 'SELL', prefill })}
          />

          <GrowwDeltaPanels
            asset={btcAsset}
            hasPrice={Boolean(btcAsset.priceNative > 0 && !btcAsset.quotePending)}
            defaultTab="delta_depth"
            onSelectLimitPrice={(side, priceNative) =>
              setTradeModalState({
                asset: btcAsset,
                side,
                prefill: { orderType: 'LIMIT', limitPriceNative: priceNative },
              })
            }
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">{t('marketCap')}</div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
                {btcAsset.marketCapLabel}
              </div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">{t('volume24h')}</div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
                {btcAsset.volumeLabel}
              </div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">{t('maxSupplyCap')}</div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
                21,000,000 BTC
              </div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-white">
              <div className="text-xs text-slate-500">{t('liveStream')}</div>
              <div className="text-base font-bold text-slate-900 mt-1">
                {wsConnected ? t('wsActive') : t('restPolling')}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FEATURED TRADINGVIEW TERMINAL CHART + SYMBOL SWITCHER + DEMO TRADING (INDIA STOCKS, US, FOREX & CRYPTO) */}
      {marketId !== 'bitcoin' && featuredMarketAsset && (
        <section
          ref={featuredChartRef}
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 scroll-mt-16"
        >
          {(() => {
            const isUp = (featuredMarketAsset.changePercent ?? 0) >= 0;
            const featBadge = translateQuoteStatus(
              t,
              featuredMarketAsset.quoteStatus,
              featuredMarketAsset.dataSource
            );
            const chartCurr =
              marketId === 'india'
                ? 'INR'
                : marketId === 'forex'
                  ? 'FX'
                  : marketId === 'crypto'
                    ? cryptoCurrency
                    : 'USD';
            const displayPrice =
              marketId === 'crypto' && cryptoCurrency === 'INR'
                ? formatInr(featuredMarketAsset.priceInr)
                : formatNativeAssetPrice(featuredMarketAsset);
            const liveChartNum =
              marketId === 'crypto' && cryptoCurrency === 'INR'
                ? featuredMarketAsset.priceInr
                : featuredMarketAsset.priceNative;

            return (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-bold text-slate-900 text-base" dir="ltr">
                        {featuredMarketAsset.symbol}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-slate-700">{featuredMarketAsset.name}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-bold ${featBadge.toneClass}`}>{featBadge.label}</span>
                    </div>
                    <div className="flex flex-wrap items-baseline gap-3 mt-1 font-mono tabular-nums" dir="ltr">
                      <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                        {displayPrice}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 text-sm font-bold ${
                          isUp ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {isUp ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : (
                          <ArrowDownRight className="w-4 h-4" />
                        )}
                        {formatSignedPercent(featuredMarketAsset.changePercent)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(featuredMarketAsset.quotePending) || featuredMarketAsset.priceNative <= 0}
                      onClick={() => setTradeModalState({ asset: featuredMarketAsset, side: 'BUY' })}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-40"
                    >
                      {t('demoBuy')}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(featuredMarketAsset.quotePending) || featuredMarketAsset.priceNative <= 0}
                      onClick={() => setTradeModalState({ asset: featuredMarketAsset, side: 'SELL' })}
                      className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-40"
                    >
                      {t('demoSell')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectAsset(featuredMarketAsset)}
                      className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold transition-colors whitespace-nowrap"
                    >
                      {t('fullDetails')}
                    </button>
                  </div>
                </div>

                {quickChartSymbols.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5" dir="ltr">
                    <span className="text-[11px] font-semibold text-slate-500 me-1 whitespace-nowrap">
                      {t('selectChartSymbol')}:
                    </span>
                    {quickChartSymbols.map((sym) => {
                      const active = featuredMarketAsset.symbol.toUpperCase() === sym.toUpperCase();
                      return (
                        <button
                          key={sym}
                          type="button"
                          onClick={() => setSelectedChartSymbol(sym)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? appTheme.activeTab
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {sym}
                        </button>
                      );
                    })}
                  </div>
                )}

                <InteractiveChart
                  key={`${marketId}-${featuredMarketAsset.symbol}-${appPrefs.defaultTimeframe}-${appPrefs.showMA}-${appPrefs.showVolume}-${appPrefs.showRSI}-${appPrefs.showMACD}`}
                  marketId={marketId}
                  symbol={featuredMarketAsset.symbol}
                  currency={chartCurr}
                  asset={featuredMarketAsset}
                  timeframes={['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M', '3M', '1Y']}
                  height={350}
                  assetName={featuredMarketAsset.name}
                  initialTimeframe={appPrefs.defaultTimeframe}
                  initialShowMA={appPrefs.showMA}
                  initialShowVolume={appPrefs.showVolume}
                  initialShowRSI={appPrefs.showRSI}
                  initialShowMACD={appPrefs.showMACD}
                  livePrice={liveChartNum > 0 ? liveChartNum : undefined}
                  liveChangePercent={featuredMarketAsset.changePercent}
                  liveUpdatedAt={featuredMarketAsset.lastUpdated}
                  onBuy={(prefill) =>
                    setTradeModalState({ asset: featuredMarketAsset, side: 'BUY', prefill })
                  }
                  onSell={(prefill) =>
                    setTradeModalState({ asset: featuredMarketAsset, side: 'SELL', prefill })
                  }
                />

                <GrowwDeltaPanels
                  key={`${marketId}-${featuredMarketAsset.symbol}`}
                  asset={featuredMarketAsset}
                  hasPrice={Boolean(
                    featuredMarketAsset.priceNative > 0 && !featuredMarketAsset.quotePending
                  )}
                  defaultTab={marketFolderConfig.defaultPanelTab}
                  onSelectLimitPrice={(side, priceNative) =>
                    setTradeModalState({
                      asset: featuredMarketAsset,
                      side,
                      prefill: { orderType: 'LIMIT', limitPriceNative: priceNative },
                    })
                  }
                />
              </>
            );
          })()}
        </section>
      )}

      {/* SEARCH, CATEGORY FILTERS, SORTING, PAGINATION & LIST WITH INLINE DEMO BUY/SELL */}
      {marketId !== 'bitcoin' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                {marketId === 'india'
                  ? t('nseBseStocks')
                  : marketId === 'us'
                    ? t('nyseNasdaqStocks')
                    : marketId === 'forex'
                      ? t('forexPairs')
                      : t('supportedCryptos')}
              </h2>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {t('matchingInstruments', { count: totalAssetsCount.toLocaleString('en-IN') })}
              </p>
            </div>
          </div>

          {/* Search + Sort + Exchange / Currency Controls */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[230px]">
              <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={
                  marketId === 'india'
                    ? t('searchIndia')
                    : marketId === 'us'
                      ? t('searchUs')
                      : marketId === 'forex'
                        ? t('searchForex')
                        : t('searchCrypto')
                }
                className="w-full h-11 ps-10 pe-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="relative">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                aria-label={t('sortDefault')}
                value={sortOption}
                onChange={(e) => {
                  setSortOption(e.target.value as SortOption);
                  setPage(1);
                }}
                className="h-11 ps-8 pe-8 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="default">{t('sortDefault')}</option>
                <option value="name_asc">{t('sortNameAsc')}</option>
                <option value="name_desc">{t('sortNameDesc')}</option>
                <option value="symbol_asc">{t('sortSymbolAsc')}</option>
                <option value="price_desc">{t('sortPriceDesc')}</option>
                <option value="change_desc">{t('sortChangeDesc')}</option>
              </select>
            </div>

            {marketId === 'india' && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                {(['ALL', 'NSE', 'BSE'] as const).map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => {
                      setExchangeFilter(ex);
                      setPage(1);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                      exchangeFilter === ex
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ex === 'ALL' ? t('allNseBse') : ex}
                  </button>
                ))}
              </div>
            )}

            {marketId === 'us' && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                {(['ALL', 'NASDAQ', 'NYSE'] as const).map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => {
                      setExchangeFilter(ex);
                      setPage(1);
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                      exchangeFilter === ex
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ex === 'ALL' ? t('allUs') : ex}
                  </button>
                ))}
              </div>
            )}

            {marketId === 'crypto' && (
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
                {(['INR', 'USD'] as const).map((curr) => (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => setCryptoCurrency(curr)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                      cryptoCurrency === curr
                        ? 'bg-white text-blue-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {curr}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Market Category Filters */}
          {categories.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('ALL');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === 'ALL'
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t('allCategories')}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(cat);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    categoryFilter === cat
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* Assets Table / List */}
          {isLoading || (queryLoading && assets.length === 0) ? (
            <div className="space-y-3">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div key={n} className="h-20 rounded-2xl border border-slate-200 bg-slate-50 animate-pulse" />
              ))}
            </div>
          ) : assets.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-800">{t('noMatchingInstruments')}</p>
                <p className="text-xs text-slate-500">{t('noMatchingSub')}</p>
              </div>
              {marketId === 'india' &&
                /^[A-Za-z0-9&.-]{1,20}$/.test(searchInput.trim()) && (() => {
                  const rawSym = searchInput.trim().toUpperCase().replace(/\.(NS|BO)$/i, '');
                  const openCustomIndian = (exchange: 'NSE' | 'BSE') => {
                    const sym = exchange === 'BSE' ? `${rawSym}.BO` : rawSym;
                    const customAsset: MarketAsset = {
                      assetId: `india:${sym}`,
                      symbol: sym,
                      name: `${rawSym} (${exchange})`,
                      market: 'india',
                      exchange,
                      sectorOrCategory: 'Listed Equity',
                      nativeCurrency: 'INR',
                      priceNative: 0,
                      priceInr: 0,
                      changeValue: 0,
                      changePercent: 0,
                      dayHigh: 0,
                      dayLow: 0,
                      prevClose: 0,
                      volumeLabel: '—',
                      marketCapLabel: '—',
                      lotOrUnitLabel: '1 share',
                      quotePending: true,
                      dataSource: 'live',
                      quoteStatus: 'delayed',
                    };
                    onSelectAsset(customAsset);
                  };
                  return (
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openCustomIndian('NSE')}
                        className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <CandlestickChart className="w-4 h-4" />
                        Open Live Chart: {rawSym} (NSE)
                      </button>
                      <button
                        type="button"
                        onClick={() => openCustomIndian('BSE')}
                        className="min-h-[40px] px-4 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <CandlestickChart className="w-4 h-4" />
                        Open Live Chart: {rawSym}.BO (BSE)
                      </button>
                    </div>
                  );
                })()}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
              {assets.map((asset) => {
                const isUp = (asset.changePercent ?? 0) >= 0;
                const saved = isInWatchlist(asset.assetId);
                const hasLiveQuote = !asset.quotePending && typeof asset.priceNative === 'number' && Number.isFinite(asset.priceNative) && asset.priceNative > 0;
                const primaryDisplayPrice =
                  marketId === 'crypto' && cryptoCurrency === 'INR'
                    ? formatInr(asset.priceInr)
                    : formatNativeAssetPrice(asset);
                const badge = translateQuoteStatus(t, asset.quoteStatus, asset.dataSource);

                return (
                  <div
                    key={asset.assetId}
                    className="p-4 hover:bg-slate-50 transition-colors flex flex-wrap items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectAsset(asset)}
                      className="flex-1 min-w-[190px] text-start"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm sm:text-base font-bold text-slate-900" dir="ltr">
                          {asset.symbol}
                        </span>
                        <span className="text-xs text-slate-500" dir="ltr">
                          · {asset.exchange}
                        </span>
                        {hasLiveQuote && (
                          <span className={`text-[11px] font-bold ${badge.toneClass}`}>
                            · {badge.label}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5 truncate">
                        {asset.name} · {asset.sectorOrCategory}
                      </div>
                      {hasLiveQuote && asset.lastUpdated && (
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                          {t('updated')} <span dir="ltr">{formatQuoteTimestamp(asset.lastUpdated)}</span>
                        </div>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectAsset(asset)}
                        className="text-end font-mono tabular-nums me-1 sm:me-2"
                        dir="ltr"
                      >
                        {hasLiveQuote ? (
                          <>
                            <div className="text-sm sm:text-base font-bold text-slate-900">
                              {primaryDisplayPrice}
                            </div>
                            <div
                              className={`inline-flex items-center justify-end gap-0.5 text-xs font-semibold ${
                                isUp ? 'text-emerald-600' : 'text-red-600'
                              }`}
                            >
                              {isUp ? (
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowDownRight className="w-3.5 h-3.5" />
                              )}
                              {formatSignedPercent(asset.changePercent)}
                            </div>
                          </>
                        ) : (
                          <div className="text-xs font-semibold text-blue-700">
                            {t('tapForQuote')}
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void toggleWatchlist(asset)}
                        aria-label={saved ? t('inWatchlist') : t('addWatchlist')}
                        className={`min-w-[42px] min-h-[42px] rounded-xl border flex items-center justify-center transition-colors ${
                          saved
                            ? 'border-amber-300 bg-amber-50 text-amber-600'
                            : 'border-slate-200 bg-white text-slate-400 hover:text-slate-700'
                        }`}
                      >
                        <Star className={`w-4 h-4 ${saved ? 'fill-amber-500' : ''}`} />
                      </button>

                      <button
                        type="button"
                        disabled={!hasLiveQuote}
                        onClick={() => setTradeModalState({ asset, side: 'BUY' })}
                        className="min-h-[42px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-40"
                      >
                        {t('demoBuy')}
                      </button>

                      <button
                        type="button"
                        disabled={!hasLiveQuote}
                        onClick={() => setTradeModalState({ asset, side: 'SELL' })}
                        className="min-h-[42px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-40"
                      >
                        {t('demoSell')}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedChartSymbol(asset.symbol);
                          setTimeout(() => {
                            featuredChartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }, 50);
                        }}
                        title={t('openChartBtn')}
                        className="min-h-[42px] px-3 rounded-xl border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-blue-700 text-xs font-bold transition-colors whitespace-nowrap inline-flex items-center gap-1"
                      >
                        <CandlestickChart className="w-3.5 h-3.5" />
                        {t('openChartBtn')}
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectAsset(asset)}
                        className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold transition-colors whitespace-nowrap"
                      >
                        {t('details')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {t('pageOf', {
                  page: currentPage,
                  totalPages,
                  count: totalAssetsCount.toLocaleString('en-IN'),
                })}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1 || queryLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                  {t('previous')}
                </button>
                <button
                  type="button"
                  disabled={currentPage >= totalPages || queryLoading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1"
                >
                  {t('next')}
                  <ChevronRight className="w-4 h-4 rtl:rotate-180" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
        </>
      )}

      {tradeModalState && (
        <DemoTradeModal
          asset={tradeModalState.asset}
          initialSide={tradeModalState.side}
          prefill={tradeModalState.prefill}
          onClose={() => setTradeModalState(null)}
        />
      )}
    </div>
  );
};

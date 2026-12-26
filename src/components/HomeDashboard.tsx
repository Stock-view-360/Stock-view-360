import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bitcoin,
  Briefcase,
  CandlestickChart,
  ChevronRight,
  Clock,
  Coins,
  Globe2,
  IndianRupee,
  Lock,
  LogIn,
  RefreshCw,
  Repeat,
  Search,
  ShieldCheck,
  Star,
  UserPlus,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import {
  DEMO_BITCOIN as DEMO_BITCOIN_ASSET,
  DEMO_CRYPTO_LIST,
  DEMO_FOREX_PAIRS as DEMO_FOREX_LIST,
  DEMO_INDIA_INDICES,
  DEMO_INDIA_STOCKS as DEMO_INDIA_LIST,
  DEMO_US_INDICES,
  DEMO_US_STOCKS as DEMO_US_LIST,
} from '../data/demoMarketCatalog.ts';
import { MARKET_APP_THEMES } from '../markets/themes.ts';
import { AiSignalInlineBadge, AiSignalsMarketPanel } from './AiSignalsPanel.tsx';
import { LiveTickFlash } from './LiveTickValue.tsx';
import { MarketHeatMosaic } from './MarketHeatMosaic.tsx';
import { GlobalSessionRibbon } from './GlobalSessionRibbon.tsx';
import { MarketCompareRadar } from './MarketCompareRadar.tsx';
import { MarketAppDock } from './MarketAppDock.tsx';
import type { MarketAsset, MarketId, MarketIndex } from '../types/market.ts';
import { getLiveMarketSession } from '../utils/marketHours.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatQuoteTimestamp,
  formatSignedInr,
  formatSignedPercent,
  formatUsd,
  indexToSimulatedAsset,
  translateMarketName,
} from '../utils/formatters.ts';

export type AppScreen =
  | 'home'
  | 'india'
  | 'us'
  | 'forex'
  | 'bitcoin'
  | 'crypto'
  | 'portfolio'
  | 'watchlist'
  | 'settings'
  | 'login'
  | 'register';

interface HomeDashboardProps {
  onNavigate: (screen: AppScreen) => void;
  onSelectAsset: (asset: MarketAsset) => void;
}

const MARKET_ORDER: MarketId[] = ['india', 'us', 'bitcoin', 'crypto', 'forex'];

const MARKET_ICONS: Record<MarketId, React.FC<{ className?: string }>> = {
  india: IndianRupee,
  us: Globe2,
  bitcoin: Bitcoin,
  crypto: Coins,
  forex: Repeat,
};

const MARKET_ANCHOR_LABELS: Record<MarketId, string> = {
  india: 'Indian Market',
  us: 'US Market',
  bitcoin: 'Bitcoin',
  crypto: 'Crypto Market',
  forex: 'Forex Market',
};

const MARKET_BADGE_CLASSES: Record<MarketId, string> = {
  india: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  us: 'bg-blue-50 text-blue-700 border-blue-200',
  bitcoin: 'bg-amber-50 text-amber-700 border-amber-200',
  crypto: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  forex: 'bg-teal-50 text-teal-700 border-teal-200',
};

export const HomeDashboard: React.FC<HomeDashboardProps> = ({ onNavigate, onSelectAsset }) => {
  const { t, language } = useLanguage();
  const isHindi = language === 'hi';
  const {
    firebaseUser,
    isTradingUnlocked,
    isSyncingCloud,
    portfolioMetrics,
    overview,
    loadingMarkets,
    marketErrors,
    refreshOverview,
    watchlist,
    positions,
    allAssetsMap,
    feeds,
  } = useTrading();

  const [homeQuery, setHomeQuery] = useState('');
  const [clockNow, setClockNow] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const isPnlUp = portfolioMetrics.todayPnlInr >= 0;
  const isTotalUp = portfolioMetrics.totalPnlInr >= 0;

  // Strictly isolated asset pools per market — NEVER mixed together in any market section
  const indiaIndices = useMemo<MarketIndex[]>(() => {
    const src = feeds.india?.indices;
    return Array.isArray(src) && src.length > 0 ? src : DEMO_INDIA_INDICES;
  }, [feeds.india]);

  const usIndices = useMemo<MarketIndex[]>(() => {
    const src = feeds.us?.indices;
    return Array.isArray(src) && src.length > 0 ? src : DEMO_US_INDICES;
  }, [feeds.us]);

  const indiaAssets = useMemo<MarketAsset[]>(() => {
    const raw = Array.isArray(feeds.india?.assets) && feeds.india.assets.length > 0
      ? feeds.india.assets
      : DEMO_INDIA_LIST;
    return raw
      .filter((a) => a.market === 'india' && a.nativeCurrency === 'INR')
      .map((a) => allAssetsMap.get(a.assetId) || a)
      .slice(0, 6);
  }, [feeds.india, allAssetsMap]);

  const usAssets = useMemo<MarketAsset[]>(() => {
    const raw = Array.isArray(feeds.us?.assets) && feeds.us.assets.length > 0
      ? feeds.us.assets
      : DEMO_US_LIST;
    return raw
      .filter((a) => a.market === 'us' && a.nativeCurrency === 'USD')
      .map((a) => allAssetsMap.get(a.assetId) || a)
      .slice(0, 6);
  }, [feeds.us, allAssetsMap]);

  const bitcoinAsset = useMemo<MarketAsset>(() => {
    const live = allAssetsMap.get('bitcoin_BTC');
    if (live && live.priceNative > 0) return live;
    const fromFeed = Array.isArray(feeds.bitcoin?.assets)
      ? feeds.bitcoin.assets.find((a) => a.market === 'bitcoin' && a.symbol.toUpperCase() === 'BTC')
      : undefined;
    if (fromFeed) return allAssetsMap.get(fromFeed.assetId) || fromFeed;
    return DEMO_BITCOIN_ASSET;
  }, [feeds.bitcoin, allAssetsMap]);

  const cryptoAssets = useMemo<MarketAsset[]>(() => {
    const raw = Array.isArray(feeds.crypto?.assets) && feeds.crypto.assets.length > 0
      ? feeds.crypto.assets
      : DEMO_CRYPTO_LIST;
    // Strictly exclude BTC so Bitcoin's dedicated section is never duplicated in Crypto Market
    const filtered = raw
      .filter((a) => a.market === 'crypto' && a.symbol.toUpperCase() !== 'BTC')
      .map((a) => allAssetsMap.get(a.assetId) || a);
    const preferredOrder = ['ETH', 'BNB', 'SOL', 'XRP', 'DOGE', 'ADA'];
    return [...filtered]
      .sort((a, b) => {
        const ia = preferredOrder.indexOf(a.symbol.toUpperCase());
        const ib = preferredOrder.indexOf(b.symbol.toUpperCase());
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return 0;
      })
      .slice(0, 6);
  }, [feeds.crypto, allAssetsMap]);

  const forexAssets = useMemo<MarketAsset[]>(() => {
    const raw = Array.isArray(feeds.forex?.assets) && feeds.forex.assets.length > 0
      ? feeds.forex.assets
      : DEMO_FOREX_LIST;
    const filtered = raw
      .filter((a) => a.market === 'forex')
      .map((a) => allAssetsMap.get(a.assetId) || a);
    const preferredOrder = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/INR', 'AUD/USD', 'USD/CHF'];
    return [...filtered]
      .sort((a, b) => {
        const ia = preferredOrder.indexOf(a.symbol.toUpperCase());
        const ib = preferredOrder.indexOf(b.symbol.toUpperCase());
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return 0;
      })
      .slice(0, 6);
  }, [feeds.forex, allAssetsMap]);

  // Global search ONLY for quick navigation — clearly tagged with each item's own market
  const searchableAssets = useMemo<MarketAsset[]>(() => {
    const map = new Map<string, MarketAsset>();
    for (const idx of indiaIndices) {
      const a = indexToSimulatedAsset(idx);
      map.set(a.assetId, a);
    }
    for (const idx of usIndices) {
      const a = indexToSimulatedAsset(idx);
      map.set(a.assetId, a);
    }
    map.set(bitcoinAsset.assetId, bitcoinAsset);
    for (const list of [indiaAssets, usAssets, cryptoAssets, forexAssets]) {
      for (const item of list) map.set(item.assetId, item);
    }
    for (const mId of MARKET_ORDER) {
      for (const raw of feeds[mId]?.assets || []) {
        if (mId === 'crypto' && raw.symbol.toUpperCase() === 'BTC') continue;
        const latest = allAssetsMap.get(raw.assetId) || raw;
        if (latest.market === mId) map.set(latest.assetId, latest);
      }
    }
    return Array.from(map.values());
  }, [indiaIndices, usIndices, bitcoinAsset, indiaAssets, usAssets, cryptoAssets, forexAssets, feeds, allAssetsMap]);

  const searchResults = useMemo(() => {
    const q = homeQuery.trim().toLowerCase();
    if (!q) return [];
    return searchableAssets
      .filter(
        (a) =>
          a.symbol.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.sectorOrCategory.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [homeQuery, searchableAssets]);

  const getMarketCounts = (mId: MarketId) => ({
    openCount: positions.filter((p) => p.market === mId).length,
    watchCount: watchlist.filter((w) => w.market === mId).length,
  });

  const getCardHeadline = (mId: MarketId) => {
    const summary = Array.isArray(overview?.markets)
      ? overview.markets.find((m) => m?.marketId === mId)
      : undefined;
    const liveSession = getLiveMarketSession(mId, clockNow);

    if (mId === 'india') {
      const nifty = indiaIndices.find((i) => i.symbol === 'NIFTY50');
      const sensex = indiaIndices.find((i) => i.symbol === 'SENSEX');
      return {
        label: nifty?.name || 'NIFTY 50',
        price: nifty && nifty.value > 0 ? nifty.value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : summary?.headlinePrice || '—',
        pct: nifty ? nifty.changePercent : summary?.headlineChangePercent ?? 0,
        secondaryLabel: 'SENSEX',
        secondaryValue: sensex && sensex.value > 0 ? sensex.value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '—',
        isOpen: liveSession.isOpen,
        statusLabel: liveSession.shortLabel,
        liveSession,
        lastUpdated: summary?.lastUpdated,
      };
    }

    if (mId === 'us') {
      const nasdaq = usIndices.find((i) => i.symbol === 'NASDAQ');
      const sp = usIndices.find((i) => i.symbol === 'SP500');
      return {
        label: 'NASDAQ',
        price: nasdaq && nasdaq.value > 0 ? nasdaq.value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : summary?.headlinePrice || '—',
        pct: nasdaq ? nasdaq.changePercent : summary?.headlineChangePercent ?? 0,
        secondaryLabel: 'S&P 500',
        secondaryValue: sp && sp.value > 0 ? sp.value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—',
        isOpen: liveSession.isOpen,
        statusLabel: liveSession.shortLabel,
        liveSession,
        lastUpdated: summary?.lastUpdated,
      };
    }

    if (mId === 'bitcoin') {
      return {
        label: 'BTC/USD',
        price: bitcoinAsset.priceUsd && bitcoinAsset.priceUsd > 0 ? formatUsd(bitcoinAsset.priceUsd) : formatNativeAssetPrice(bitcoinAsset),
        pct: bitcoinAsset.changePercent ?? 0,
        secondaryLabel: 'BTC/INR',
        secondaryValue: bitcoinAsset.priceInr > 0 ? formatInr(bitcoinAsset.priceInr) : '—',
        isOpen: liveSession.isOpen,
        statusLabel: liveSession.shortLabel,
        liveSession,
        lastUpdated: bitcoinAsset.lastUpdated || summary?.lastUpdated,
      };
    }

    if (mId === 'crypto') {
      const eth = cryptoAssets.find((a) => a.symbol.toUpperCase() === 'ETH') || cryptoAssets[0];
      const sol = cryptoAssets.find((a) => a.symbol.toUpperCase() === 'SOL') || cryptoAssets[1];
      return {
        label: eth?.symbol || 'ETH',
        price: eth ? formatNativeAssetPrice(eth) : '—',
        pct: eth?.changePercent ?? 0,
        secondaryLabel: sol?.symbol || 'SOL',
        secondaryValue: sol ? formatNativeAssetPrice(sol) : '—',
        isOpen: liveSession.isOpen,
        statusLabel: liveSession.shortLabel,
        liveSession,
        lastUpdated: eth?.lastUpdated || summary?.lastUpdated,
      };
    }

    const eur = forexAssets.find((a) => a.symbol === 'EUR/USD') || forexAssets[0];
    const gbp = forexAssets.find((a) => a.symbol === 'GBP/USD') || forexAssets[1];
    return {
      label: eur?.symbol || 'EUR/USD',
      price: eur ? formatNativeAssetPrice(eur) : '—',
      pct: eur?.changePercent ?? 0,
      secondaryLabel: gbp?.symbol || 'GBP/USD',
      secondaryValue: gbp ? formatNativeAssetPrice(gbp) : '—',
      isOpen: liveSession.isOpen,
      statusLabel: liveSession.shortLabel,
      liveSession,
      lastUpdated: eur?.lastUpdated || summary?.lastUpdated,
    };
  };

  const scrollToSection = (mId: MarketId) => {
    const el = document.getElementById(`home-section-${mId}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const renderAssetMiniCard = (asset: MarketAsset) => {
    const up = (asset.changePercent ?? 0) >= 0;
    const hasQuote = !asset.quotePending && asset.priceNative > 0;
    return (
      <button
        key={asset.assetId}
        type="button"
        onClick={() => onSelectAsset(asset)}
        className="w-full p-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-start flex flex-col justify-between gap-2 transition-colors"
      >
        <div className="flex items-start justify-between gap-2 w-full">
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-extrabold text-slate-900 truncate" dir="ltr">
              {asset.symbol}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {asset.name}
            </div>
          </div>
          <span className="text-[10px] font-semibold text-slate-400 shrink-0" dir="ltr">
            {asset.exchange}
          </span>
        </div>
        <div className="flex items-baseline justify-between gap-2 w-full font-mono tabular-nums" dir="ltr">
          <span className="text-sm font-extrabold text-slate-900 truncate">
            {hasQuote ? (
              <LiveTickFlash value={asset.priceNative}>
                {formatNativeAssetPrice(asset)}
              </LiveTickFlash>
            ) : (
              '—'
            )}
          </span>
          <span
            className={`text-[11px] font-bold inline-flex items-center gap-0.5 shrink-0 ${
              up ? 'text-[#089981]' : 'text-[#F23645]'
            }`}
          >
            {up ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {formatSignedPercent(asset.changePercent)}
          </span>
        </div>
        <AiSignalInlineBadge asset={asset} surface="light" />
      </button>
    );
  };

  const renderIndexTile = (idx: MarketIndex) => {
    const up = idx.changePercent >= 0;
    const locale = idx.market === 'us' ? 'en-US' : 'en-IN';
    return (
      <button
        key={idx.indexId}
        type="button"
        onClick={() => onSelectAsset(indexToSimulatedAsset(idx))}
        className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-white hover:border-slate-300 text-start transition-colors flex flex-col gap-1"
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[11px] font-extrabold text-slate-700 truncate" dir="ltr">
            {idx.name}
          </span>
          <span className="text-[9.5px] font-bold text-slate-400 shrink-0">{idx.exchange}</span>
        </div>
        <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums" dir="ltr">
          <span className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
            <LiveTickFlash value={idx.value}>
              {idx.value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </LiveTickFlash>
          </span>
          <span
            className={`text-[11px] font-bold inline-flex items-center gap-0.5 shrink-0 ${
              up ? 'text-[#089981]' : 'text-[#F23645]'
            }`}
          >
            {up ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
            {formatSignedPercent(idx.changePercent)}
          </span>
        </div>
        <AiSignalInlineBadge asset={indexToSimulatedAsset(idx)} surface="light" />
      </button>
    );
  };

  const renderSectionShell = (
    mId: MarketId,
    subtitle: string,
    children: React.ReactNode
  ) => {
    const theme = MARKET_APP_THEMES[mId];
    const Icon = MARKET_ICONS[mId];
    const { openCount, watchCount } = getMarketCounts(mId);
    const liveSession = getLiveMarketSession(mId, clockNow);
    const badgeTone =
      liveSession.tone === 'emerald'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : liveSession.tone === 'cyan'
          ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
          : liveSession.tone === 'amber'
            ? 'bg-amber-50 text-amber-700 border-amber-200'
            : 'bg-slate-100 text-slate-600 border-slate-200';

    return (
      <section
        key={mId}
        id={`home-section-${mId}`}
        aria-label={MARKET_ANCHOR_LABELS[mId]}
        className={`rounded-2xl border bg-white overflow-hidden shadow-xs scroll-mt-20 ${theme.kpiBorder}`}
      >
        <div className={`h-1.5 w-full bg-gradient-to-r ${theme.topStripe}`} />
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${theme.iconBg}`}>
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
                    {MARKET_ANCHOR_LABELS[mId]}
                  </h2>
                  <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-md border ${MARKET_BADGE_CLASSES[mId]}`}>
                    {theme.shortBrand}
                  </span>
                  <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 ${badgeTone}`}>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        liveSession.tone === 'emerald'
                          ? 'bg-emerald-500 animate-pulse'
                          : liveSession.tone === 'cyan'
                            ? 'bg-cyan-500 animate-pulse'
                            : liveSession.tone === 'amber'
                              ? 'bg-amber-500 animate-pulse'
                              : 'bg-slate-400'
                      }`}
                    />
                    {liveSession.shortLabel}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {subtitle}
                  <span className="hidden sm:inline font-semibold text-slate-600">
                    {' '}· {liveSession.sessionHoursIst}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[10.5px] font-mono tabular-nums text-slate-700"
                title={liveSession.statusText}
              >
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span dir="ltr">
                  {liveSession.liveDateText} · {liveSession.liveClockText}
                </span>
                {liveSession.tzCode !== 'IST' && (
                  <span className="hidden xl:inline text-slate-500" dir="ltr">
                    ({liveSession.istClockText})
                  </span>
                )}
                {liveSession.nextEventKind && (
                  <span className="hidden md:inline font-sans font-bold text-blue-600">
                    · {liveSession.countdownText}
                  </span>
                )}
              </div>
              <div className="hidden xl:flex items-center gap-2 text-[11px] font-semibold text-slate-500 px-1">
                <span>{openCount} open</span>
                <span>·</span>
                <span>{watchCount} saved</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(mId)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-opacity hover:opacity-95 ${theme.launcherCta}`}
              >
                <span>Open {MARKET_ANCHOR_LABELS[mId]}</span>
                <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>
          </div>

          {children}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-5">
      {/* Unified 360° Observatory Command Header */}
      <section className="sv360-observatory-surface rounded-2xl border border-slate-800/90 p-4 sm:p-5 text-white shadow-sm space-y-4">
        {isTradingUnlocked ? (
          <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden shrink-0 bg-[#030A26] ring-1 ring-white/20">
                <img
                  src="/assets/aistudio/9f0a77620676a186173903654163057ef2f3f079e72f14a457459957f20805c9_ade450b1.png"
                  alt={t('appName')}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-blue-200">
                  {t('virtualPortfolioValue')} · Demo Only
                </div>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="text-xl sm:text-2xl font-extrabold font-mono tabular-nums tracking-tight" dir="ltr">
                    <LiveTickFlash value={portfolioMetrics.totalPortfolioValueInr} tone="dark">
                      {formatInr(portfolioMetrics.totalPortfolioValueInr)}
                    </LiveTickFlash>
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 text-xs font-mono tabular-nums font-bold ${
                      isTotalUp ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                    dir="ltr"
                  >
                    {isTotalUp ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                    <LiveTickFlash value={portfolioMetrics.totalPnlInr} tone="dark">
                      {formatSignedInr(portfolioMetrics.totalPnlInr)} ({formatSignedPercent(portfolioMetrics.totalPnlPercent)})
                    </LiveTickFlash>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 sm:gap-5">
              <div className="hidden sm:block text-end">
                <div className="text-[10.5px] text-slate-300">{t('availableDemoBalanceLabel')}</div>
                <div className="text-sm font-bold font-mono tabular-nums" dir="ltr">
                  {formatInr(portfolioMetrics.cashBalanceInr)}
                </div>
              </div>
              <div className="hidden md:block text-end">
                <div className="text-[10.5px] text-slate-300">{t('todaysPnl')}</div>
                <div
                  className={`text-sm font-bold font-mono tabular-nums ${
                    isPnlUp ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                  dir="ltr"
                >
                  {formatSignedInr(portfolioMetrics.todayPnlInr)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('portfolio')}
                className="min-h-[38px] px-3.5 py-2 rounded-xl bg-white text-slate-900 text-xs font-bold hover:bg-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Briefcase className="w-3.5 h-3.5" />
                {t('openPortfolio')}
              </button>
            </div>
          </div>
          {portfolioMetrics.totalPortfolioValueInr > 0 && (() => {
            const cashRatio = Math.max(
              0,
              Math.min(
                100,
                (portfolioMetrics.cashBalanceInr / portfolioMetrics.totalPortfolioValueInr) * 100
              )
            );
            const investedRatio = Math.max(0, 100 - cashRatio);
            return (
              <div className="sv360-glass-cell rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px]">
                <div className="flex items-center gap-2.5 flex-1 min-w-[180px]">
                  <span className="text-slate-400 font-semibold shrink-0">Allocation</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden flex">
                    <div
                      className="h-full bg-sky-400 transition-all duration-300"
                      style={{ width: `${cashRatio}%` }}
                    />
                    <div
                      className="h-full bg-emerald-400 transition-all duration-300"
                      style={{ width: `${investedRatio}%` }}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums shrink-0" dir="ltr">
                  <span className="text-sky-300 font-semibold">
                    Cash {cashRatio.toFixed(0)}%
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-emerald-300 font-semibold">
                    Invested {investedRatio.toFixed(0)}%
                  </span>
                </div>
              </div>
            );
          })()}
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl overflow-hidden shrink-0 bg-[#030A26] ring-1 ring-white/20">
                <img
                  src="/assets/aistudio/9f0a77620676a186173903654163057ef2f3f079e72f14a457459957f20805c9_ade450b1.png"
                  alt={t('appName')}
                  className="w-full h-full object-contain"
                />
              </div>
              {isSyncingCloud ? (
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-blue-200">{t('personalWalletLabel')}</div>
                  <div className="text-sm font-bold">{t('syncingWalletMsg')}</div>
                </div>
              ) : firebaseUser && !firebaseUser.emailVerified ? (
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-300">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{t('verifyEmailTitle')}</span>
                  </div>
                  <div className="text-sm sm:text-base font-extrabold">{t('unlockWalletCta')}</div>
                </div>
              ) : (
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-200">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Stock View 360 · ₹10,00,000 Virtual Demo</span>
                  </div>
                  <div className="text-sm sm:text-base font-extrabold">
                    5 Independent Global Markets — One Professional Terminal
                  </div>
                </div>
              )}
            </div>

            {!isSyncingCloud && (
              <div className="flex items-center gap-2 shrink-0">
                {firebaseUser && !firebaseUser.emailVerified ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-white text-slate-900 text-xs font-bold hover:bg-slate-100 inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {t('iveVerifiedBtn')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('login')}
                      className="min-h-[38px] px-3.5 rounded-xl bg-white text-slate-900 text-xs font-bold hover:bg-slate-100 inline-flex items-center gap-1.5"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      {t('loginBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('register')}
                      className="min-h-[38px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {t('registerBtn')}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Global Search + 5-Market Quick Jump Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto] gap-2.5 items-center pt-1">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={homeQuery}
              onChange={(e) => setHomeQuery(e.target.value)}
              placeholder="Search any symbol across all 5 markets (NIFTY 50, AAPL, BTC, ETH, EUR/USD)..."
              className="w-full h-10 ps-10 pe-9 rounded-xl bg-white/10 border border-white/20 text-xs sm:text-sm font-medium text-white placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:bg-slate-900/90"
            />
            {homeQuery && (
              <button
                type="button"
                onClick={() => setHomeQuery('')}
                aria-label="Clear search"
                className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            {homeQuery.trim().length > 0 && (
              <div className="absolute z-40 mt-1.5 inset-x-0 rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl overflow-hidden divide-y divide-slate-100">
                {searchResults.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-slate-500">
                    No matching symbols loaded. Open a market below to search its full list.
                  </div>
                ) : (
                  searchResults.map((a) => {
                    const up = (a.changePercent ?? 0) >= 0;
                    return (
                      <button
                        key={a.assetId}
                        type="button"
                        onClick={() => {
                          setHomeQuery('');
                          onSelectAsset(a);
                        }}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-start hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-extrabold text-slate-900" dir="ltr">
                              {a.symbol}
                            </span>
                            <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${MARKET_BADGE_CLASSES[a.market]}`}>
                              {MARKET_ANCHOR_LABELS[a.market]}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {a.name} · {a.exchange}
                          </div>
                        </div>
                        <div className="text-end font-mono tabular-nums shrink-0" dir="ltr">
                          <div className="text-xs font-bold text-slate-900">
                            {a.priceNative > 0 ? formatNativeAssetPrice(a) : '—'}
                          </div>
                          <div className={`text-[10px] font-bold ${up ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                            {formatSignedPercent(a.changePercent)}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {MARKET_ORDER.map((mId) => {
              const Icon = MARKET_ICONS[mId];
              return (
                <button
                  key={mId}
                  type="button"
                  onClick={() => scrollToSection(mId)}
                  className="px-2.5 py-2 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-[11px] font-bold text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{MARKET_ANCHOR_LABELS[mId].replace(' Market', '')}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Live 24-Hour Global Session Timeline Ribbon (real IST + DST-aware US window) */}
        <GlobalSessionRibbon nowMs={clockNow} onJumpMarket={(mId) => onNavigate(mId)} />
      </section>

      {/* Phone-Home-Screen style 5-App Launcher Dock */}
      <MarketAppDock nowMs={clockNow} onOpenMarket={(mId) => onNavigate(mId)} />

      {/* ALL 5 INDEPENDENT MARKET LAUNCHER CARDS — VISIBLE TOGETHER ON ONE HOME PAGE */}
      <section className="space-y-3" aria-label="All Five Independent Markets">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">
              {isHindi ? 'सभी 5 मार्केट ऐप' : 'All 5 Markets'}
            </h1>
            <p className="text-xs text-slate-500">
              {isHindi
                ? 'किसी भी कार्ड पर टैप करें और उसका अपना अलग ऐप, रंग, चार्ट, वॉचलिस्ट, ऑर्डर और सेटिंग्स खोलें।'
                : 'Tap any card to open its dedicated trading terminal, charts, watchlist, positions, history, and settings.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshOverview()}
            disabled={loadingMarkets.overview}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMarkets.overview ? 'animate-spin' : ''}`} />
            {t('refresh')}
          </button>
        </div>

        {marketErrors.overview && (
          <div className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700 flex items-center justify-between gap-3">
            <span>{marketErrors.overview}</span>
            <button
              type="button"
              onClick={() => void refreshOverview()}
              className="font-semibold underline whitespace-nowrap"
            >
              {t('retry')}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {MARKET_ORDER.map((mId) => {
            const theme = MARKET_APP_THEMES[mId];
            const Icon = MARKET_ICONS[mId];
            const head = getCardHeadline(mId);
            const isUp = head.pct >= 0;
            const { openCount, watchCount } = getMarketCounts(mId);

            return (
              <button
                key={mId}
                type="button"
                onClick={() => onNavigate(mId)}
                className={`group text-start rounded-2xl border border-slate-200 bg-white overflow-hidden transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 active:scale-[0.99] flex flex-col justify-between ${theme.cardHover}`}
              >
                <div className={`h-1.5 w-full bg-gradient-to-r ${theme.topStripe}`} />

                <div className="p-3.5 sm:p-4 flex flex-col justify-between flex-1 gap-3 w-full">
                  <div className="space-y-2 w-full">
                    <div className="flex items-start justify-between gap-2">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${theme.iconBg}`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <span
                        className={`text-[10px] font-extrabold whitespace-nowrap inline-flex items-center gap-1 ${
                          head.liveSession.tone === 'emerald'
                            ? 'text-emerald-600'
                            : head.liveSession.tone === 'cyan'
                              ? 'text-cyan-700'
                              : head.liveSession.tone === 'amber'
                                ? 'text-amber-600'
                                : 'text-slate-500'
                        }`}
                        title={head.liveSession.statusText}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            head.liveSession.tone === 'emerald'
                              ? 'bg-emerald-500 animate-pulse'
                              : head.liveSession.tone === 'cyan'
                                ? 'bg-cyan-500 animate-pulse'
                                : head.liveSession.tone === 'amber'
                                  ? 'bg-amber-500 animate-pulse'
                                  : 'bg-slate-400'
                          }`}
                        />
                        {head.statusLabel}
                      </span>
                    </div>

                    <div>
                      <div className={`text-[10.5px] font-bold ${theme.accentText}`}>
                        {theme.shortBrand}
                      </div>
                      <h2 className="text-[15px] font-extrabold text-slate-900 leading-snug">
                        {MARKET_ANCHOR_LABELS[mId]}
                      </h2>
                      <p className="text-[10.5px] text-slate-500 mt-0.5 leading-snug">
                        {theme.highlights.slice(0, 2).join(' · ')}
                      </p>
                    </div>
                  </div>

                  <div className="w-full pt-2.5 border-t border-slate-100 space-y-1">
                    <div className="flex items-baseline justify-between gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-500 truncate" dir="ltr">
                        {head.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 text-[11px] font-bold font-mono tabular-nums shrink-0 ${
                          isUp ? 'text-[#089981]' : 'text-[#F23645]'
                        }`}
                        dir="ltr"
                      >
                        {isUp ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                        {formatSignedPercent(head.pct)}
                      </span>
                    </div>
                    <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-slate-900 truncate" dir="ltr">
                      {head.price}
                    </div>
                    <div className="flex items-center justify-between gap-1.5 text-[10.5px] text-slate-500 font-mono tabular-nums">
                      <span className="truncate">{head.secondaryLabel}</span>
                      <span className="font-semibold text-slate-700 shrink-0" dir="ltr">
                        {head.secondaryValue}
                      </span>
                    </div>
                    <div className="pt-1 border-t border-slate-100/80 space-y-0.5 text-[10px] font-mono tabular-nums">
                      <div className="flex items-center justify-between gap-1 text-slate-500">
                        <span className="truncate font-semibold text-slate-700" dir="ltr">
                          {head.liveSession.liveClockText}
                        </span>
                        <span className="truncate shrink-0 text-slate-400" dir="ltr">
                          {head.liveSession.liveDateText}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 text-slate-500">
                        <span className="truncate font-sans font-semibold text-blue-600">
                          {head.liveSession.countdownText}
                        </span>
                        <span className="shrink-0 text-slate-400">
                          {openCount > 0 ? `${openCount} open` : `${watchCount} saved`}
                        </span>
                      </div>
                      <div className="text-[9.5px] font-sans text-slate-400 truncate" dir="ltr">
                        Hours: {head.liveSession.sessionHoursIst}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`w-full min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between gap-1.5 transition-opacity group-hover:opacity-95 ${theme.launcherCta}`}
                  >
                    <span className="truncate">Enter {MARKET_ANCHOR_LABELS[mId].replace(' Market', '')}</span>
                    <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5 rtl:rotate-180" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Signature Cross-Market Heat Mosaic (completely unique visual centerpiece across all 5 markets) */}
      <MarketHeatMosaic
        assets={[
          ...indiaIndices.map((idx) => indexToSimulatedAsset(idx)),
          ...usIndices.map((idx) => indexToSimulatedAsset(idx)),
          bitcoinAsset,
          ...indiaAssets,
          ...usAssets,
          ...cryptoAssets,
          ...forexAssets,
        ]}
        onSelectAsset={onSelectAsset}
      />

      {/* Signature 5-Market Normalized Relative Strength Comparison Radar */}
      <MarketCompareRadar onOpenMarket={(mId) => onNavigate(mId)} />

      {/* Isolated cross-market AI Smart Buy & Sell Signals (renders null & computes nothing when OFF) */}
      <AiSignalsMarketPanel
        title="AI Smart Buy & Sell Signals · All 5 Markets"
        subtitle="NIFTY 50, SENSEX, US, Bitcoin, Crypto & Forex · Educational suggestions only (no auto-trade)"
        assets={[
          ...indiaIndices.map((idx) => indexToSimulatedAsset(idx)),
          ...usIndices.map((idx) => indexToSimulatedAsset(idx)),
          bitcoinAsset,
          ...indiaAssets,
          ...usAssets,
          ...cryptoAssets,
          ...forexAssets,
          ...Array.from(allAssetsMap.values()),
        ]}
        maxItems={9}
        surface="light"
        onSelectAsset={onSelectAsset}
      />

      {/* SECTION 1: INDIAN MARKET (ONLY NSE, BSE, NIFTY 50, SENSEX & Indian Stocks) */}
      {renderSectionShell(
        'india',
        'Strictly Indian Equities · NSE · BSE · NIFTY 50 · SENSEX (INR ₹)',
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {indiaIndices.slice(0, 4).map(renderIndexTile)}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {indiaAssets.map(renderAssetMiniCard)}
          </div>
        </div>
      )}

      {/* SECTION 2: US MARKET (ONLY NASDAQ, S&P 500, DOW JONES & US Stocks) */}
      {renderSectionShell(
        'us',
        'Strictly US Equities · NASDAQ · S&P 500 · DOW JONES · NYSE (USD $)',
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {usIndices.slice(0, 3).map(renderIndexTile)}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {usAssets.map(renderAssetMiniCard)}
          </div>
        </div>
      )}

      {/* SECTION 3: BITCOIN (Dedicated BTC-Only Terminal Card) */}
      {renderSectionShell(
        'bitcoin',
        'Dedicated Bitcoin (BTC) Market · 24/7 Spot · Separated from Altcoins',
        <div className="rounded-xl border border-amber-200 bg-gradient-to-br from-amber-50/70 via-white to-orange-50/60 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm sm:text-base font-extrabold text-slate-900">
                Bitcoin (BTC)
              </span>
              <span className="text-[10.5px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                24/7 Live Spot
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-3 font-mono tabular-nums" dir="ltr">
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                <LiveTickFlash value={bitcoinAsset.priceUsd || bitcoinAsset.priceNative}>
                  {bitcoinAsset.priceUsd && bitcoinAsset.priceUsd > 0
                    ? formatUsd(bitcoinAsset.priceUsd)
                    : formatNativeAssetPrice(bitcoinAsset)}
                </LiveTickFlash>
              </span>
              <span className="text-sm font-bold text-slate-600">
                {bitcoinAsset.priceInr > 0 ? formatInr(bitcoinAsset.priceInr) : ''}
              </span>
              <span
                className={`text-xs font-extrabold inline-flex items-center gap-0.5 ${
                  (bitcoinAsset.changePercent ?? 0) >= 0 ? 'text-[#089981]' : 'text-[#F23645]'
                }`}
              >
                {(bitcoinAsset.changePercent ?? 0) >= 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                )}
                {formatSignedPercent(bitcoinAsset.changePercent)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500 pt-1" dir="ltr">
              <span>24h H: {bitcoinAsset.dayHigh ? formatUsd(bitcoinAsset.dayHigh) : '—'}</span>
              <span>24h L: {bitcoinAsset.dayLow ? formatUsd(bitcoinAsset.dayLow) : '—'}</span>
              <span>Vol: {bitcoinAsset.volumeLabel || '—'}</span>
              <span>MCap: {bitcoinAsset.marketCapLabel || '—'}</span>
            </div>
            <div className="pt-1">
              <AiSignalInlineBadge asset={bitcoinAsset} surface="light" showLevels />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSelectAsset(bitcoinAsset)}
              className="min-h-[40px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <CandlestickChart className="w-4 h-4" />
              BTC Full Chart
            </button>
            <button
              type="button"
              onClick={() => onNavigate('bitcoin')}
              className="min-h-[40px] px-4 rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-amber-800 text-xs font-bold"
            >
              Trade BTC
            </button>
          </div>
        </div>
      )}

      {/* SECTION 4: CRYPTO MARKET (ONLY Altcoins — BTC Excluded!) */}
      {renderSectionShell(
        'crypto',
        'Strictly Altcoins · ETH · BNB · SOL · XRP · DOGE · ADA (No BTC Duplicate)',
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {cryptoAssets.map(renderAssetMiniCard)}
        </div>
      )}

      {/* SECTION 5: FOREX MARKET (ONLY Currency Pairs) */}
      {renderSectionShell(
        'forex',
        'Strictly Forex Currency Pairs · EUR/USD · GBP/USD · USD/JPY · USD/INR (24/5)',
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {forexAssets.map(renderAssetMiniCard)}
        </div>
      )}

      {/* Global Watchlist Quick Access (Each Item Tagged With Its Own Market) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">{t('yourWatchlist')}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('savedInstruments', { count: watchlist.length })} · Each market keeps its own isolated watchlist tab inside its app.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('watchlist')}
            className="text-xs font-semibold text-blue-600 hover:text-blue-800 whitespace-nowrap"
          >
            {t('manageWatchlist')}
          </button>
        </div>

        {watchlist.length === 0 ? (
          <div className="py-5 text-center space-y-1.5">
            <Star className="w-6 h-6 text-slate-300 mx-auto" />
            <p className="text-xs font-semibold text-slate-600">{t('watchlistEmpty')}</p>
            <p className="text-[11px] text-slate-500">{t('watchlistEmptySub')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {watchlist.slice(0, 6).map((item) => {
              const live = allAssetsMap.get(item.assetId);
              const isUp = (live?.changePercent ?? 0) >= 0;
              return (
                <button
                  key={item.assetId}
                  type="button"
                  onClick={() => {
                    if (live) onSelectAsset(live);
                    else onNavigate(item.market);
                  }}
                  className="p-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-white flex items-center justify-between gap-2 text-start transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-extrabold text-slate-900 truncate" dir="ltr">
                        {item.symbol}
                      </span>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${MARKET_BADGE_CLASSES[item.market]}`}>
                        {translateMarketName(t, item.market)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">{item.name}</div>
                  </div>
                  {live && live.priceNative > 0 ? (
                    <div className="text-end font-mono tabular-nums shrink-0" dir="ltr">
                      <div className="text-xs font-bold text-slate-900">{formatNativeAssetPrice(live)}</div>
                      <div className={`text-[10.5px] font-bold ${isUp ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                        {formatSignedPercent(live.changePercent)}
                      </div>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400 shrink-0">{t('openMarket')}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

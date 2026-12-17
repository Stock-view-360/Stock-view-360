import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bitcoin,
  Briefcase,
  ChevronRight,
  Coins,
  Globe2,
  IndianRupee,
  Lock,
  LogIn,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Star,
  UserPlus,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import type { MarketAsset, MarketId } from '../types/market.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatQuoteTimestamp,
  formatSignedInr,
  formatSignedPercent,
  formatUsd,
  translateMarketName,
  translateQuoteStatus,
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

export const HomeDashboard: React.FC<HomeDashboardProps> = ({ onNavigate, onSelectAsset }) => {
  const { t } = useLanguage();
  const {
    firebaseUser,
    isLocalDemoMode,
    isTradingUnlocked,
    isSyncingCloud,
    activateLocalDemoMode,
    portfolioMetrics,
    overview,
    loadingMarkets,
    marketErrors,
    refreshOverview,
    watchlist,
    allAssetsMap,
    feeds,
  } = useTrading();

  const isPnlUp = portfolioMetrics.todayPnlInr >= 0;
  const isTotalUp = portfolioMetrics.totalPnlInr >= 0;

  const MARKET_CARDS: {
    id: MarketId;
    title: string;
    subtitle: string;
    description: string;
    icon: React.FC<{ className?: string }>;
    iconClass: string;
    ctaClass: string;
    cardHoverClass: string;
  }[] = [
    {
      id: 'india',
      title: t('marketIndia'),
      subtitle: t('marketIndiaSub'),
      description: t('marketIndiaDesc'),
      icon: IndianRupee,
      iconClass: 'bg-amber-50 text-amber-700 border-amber-200',
      ctaClass: 'bg-blue-600 text-white group-hover:bg-blue-700',
      cardHoverClass: 'hover:border-blue-400',
    },
    {
      id: 'us',
      title: t('marketUs'),
      subtitle: t('marketUsSub'),
      description: t('marketUsDesc'),
      icon: Globe2,
      iconClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      ctaClass: 'bg-indigo-600 text-white group-hover:bg-indigo-700',
      cardHoverClass: 'hover:border-indigo-400',
    },
    {
      id: 'bitcoin',
      title: t('marketBitcoin'),
      subtitle: t('marketBitcoinSub'),
      description: t('marketBitcoinDesc'),
      icon: Bitcoin,
      iconClass: 'bg-orange-50 text-orange-700 border-orange-200',
      ctaClass: 'bg-orange-600 text-white group-hover:bg-orange-700',
      cardHoverClass: 'hover:border-orange-400',
    },
    {
      id: 'crypto',
      title: t('marketCrypto'),
      subtitle: t('marketCryptoSub'),
      description: t('marketCryptoDesc'),
      icon: Coins,
      iconClass: 'bg-cyan-50 text-cyan-700 border-cyan-200',
      ctaClass: 'bg-cyan-700 text-white group-hover:bg-cyan-800',
      cardHoverClass: 'hover:border-cyan-400',
    },
    {
      id: 'forex',
      title: t('marketForex'),
      subtitle: t('marketForexSub'),
      description: t('marketForexDesc'),
      icon: Repeat,
      iconClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      ctaClass: 'bg-emerald-600 text-white group-hover:bg-emerald-700',
      cardHoverClass: 'hover:border-emerald-400',
    },
  ];

  const translateSessionStatus = (label?: string) => {
    if (label === 'OPEN') return t('marketOpen');
    if (label === 'CLOSED') return t('marketClosed');
    if (label === '24/7 OPEN') return t('market247');
    if (label === '24/5 OPEN') return t('market245');
    return label || '';
  };

  const getSecondaryHighlight = (marketId: MarketId): { label: string; value: string } | null => {
    const feed = feeds[marketId];
    if (marketId === 'india') {
      const sensex = feed?.indices?.find((i) => i.symbol === 'SENSEX');
      if (sensex && Number.isFinite(sensex.value) && sensex.value > 0) {
        return {
          label: 'SENSEX',
          value: sensex.value.toLocaleString('en-IN', { maximumFractionDigits: 2 }),
        };
      }
    }
    if (marketId === 'bitcoin') {
      const rawBtc = Array.isArray(feed?.assets) ? feed.assets[0] : undefined;
      const btc = rawBtc ? allAssetsMap.get(rawBtc.assetId) || rawBtc : undefined;
      if (btc && typeof btc.priceUsd === 'number' && btc.priceUsd > 0) {
        return {
          label: 'BTC/USD',
          value: formatUsd(btc.priceUsd),
        };
      }
    }
    if (marketId === 'forex') {
      const eurUsd = feed?.assets?.find((a) => a.symbol === 'EUR/USD');
      const liveEurUsd = eurUsd ? allAssetsMap.get(eurUsd.assetId) || eurUsd : undefined;
      if (liveEurUsd && liveEurUsd.priceNative > 0) {
        return {
          label: 'EUR/USD',
          value: formatNativeAssetPrice(liveEurUsd),
        };
      }
    }
    if (marketId === 'us' || marketId === 'crypto') {
      const second = Array.isArray(feed?.assets) ? feed.assets[1] : undefined;
      const liveSecond = second ? allAssetsMap.get(second.assetId) || second : undefined;
      if (liveSecond && !liveSecond.quotePending && liveSecond.priceNative > 0) {
        return {
          label: liveSecond.symbol,
          value: formatNativeAssetPrice(liveSecond),
        };
      }
    }
    return null;
  };

  return (
    <div className="space-y-6">
      {/* Compact Top Portfolio Bar — Keeps All 5 Markets Immediately Visible Above the Fold */}
      <section className="rounded-2xl border border-slate-200 bg-gradient-to-br from-blue-700 via-blue-600 to-emerald-600 p-4 sm:p-5 text-white shadow-xs">
        {isTradingUnlocked ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shrink-0 bg-[#030A26] shadow-md ring-1 ring-white/25">
                  <img
                    src="/assets/aistudio/9f0a77620676a186173903654163057ef2f3f079e72f14a457459957f20805c9_ade450b1.png"
                    alt={t('appName')}
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 min-w-0">
                  <div>
                    <div className="text-[11px] font-medium text-blue-100 flex items-center gap-2">
                      <span>{t('virtualPortfolioValue')}</span>
                      {isLocalDemoMode && (
                        <span className="px-1.5 py-0.5 rounded bg-white/20 text-white text-[10px] font-bold">
                          Instant Demo
                        </span>
                      )}
                    </div>
                    <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight" dir="ltr">
                      {formatInr(portfolioMetrics.totalPortfolioValueInr)}
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-1 text-xs sm:text-sm font-mono tabular-nums font-semibold text-white/95">
                    {isTotalUp ? <ArrowUpRight className="w-4 h-4 shrink-0" /> : <ArrowDownRight className="w-4 h-4 shrink-0" />}
                    <span>{t('totalPnl')}:</span>
                    <span dir="ltr">
                      {formatSignedInr(portfolioMetrics.totalPnlInr)} ({formatSignedPercent(portfolioMetrics.totalPnlPercent)})
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('portfolio')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-white text-blue-700 text-xs sm:text-sm font-bold hover:bg-blue-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Briefcase className="w-4 h-4" />
                {t('openPortfolio')}
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3.5 pt-3 border-t border-white/20">
              <div>
                <div className="text-[11px] text-blue-100 truncate">{t('availableDemoBalanceLabel')}</div>
                <div className="text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5" dir="ltr">
                  {formatInr(portfolioMetrics.cashBalanceInr)}
                </div>
                {portfolioMetrics.reservedBuyInr > 0 && (
                  <div className="text-[11px] text-amber-200 font-mono tabular-nums" dir="ltr">
                    + {formatInr(portfolioMetrics.reservedBuyInr)} {t('statusPending')}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[11px] text-blue-100 truncate">{t('usedMarginLabel')}</div>
                <div className="text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5" dir="ltr">
                  {formatInr(portfolioMetrics.usedMarginInr)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-blue-100 truncate">{t('investedHoldingsValue')}</div>
                <div className="text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5" dir="ltr">
                  {formatInr(portfolioMetrics.holdingsValueInr)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-blue-100 truncate">{t('todaysPnl')}</div>
                <div className="text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5 inline-flex items-center gap-1" dir="ltr">
                  {isPnlUp ? <ArrowUpRight className="w-3.5 h-3.5 shrink-0" /> : <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />}
                  {formatSignedInr(portfolioMetrics.todayPnlInr)}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 sm:gap-4 min-w-0 flex-1">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shrink-0 bg-[#030A26] shadow-md ring-1 ring-white/25">
                <img
                  src="/assets/aistudio/9f0a77620676a186173903654163057ef2f3f079e72f14a457459957f20805c9_ade450b1.png"
                  alt={t('appName')}
                  className="w-full h-full object-contain"
                />
              </div>

              {isSyncingCloud ? (
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-semibold text-blue-100">{t('personalWalletLabel')}</div>
                  <div className="text-sm sm:text-base font-bold">{t('syncingWalletMsg')}</div>
                </div>
              ) : firebaseUser && !firebaseUser.emailVerified ? (
                <div className="space-y-1 min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-200">
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('verifyEmailTitle')}</span>
                  </div>
                  <div className="text-base sm:text-lg font-extrabold tracking-tight">
                    {t('unlockWalletCta')}
                  </div>
                  <p className="text-xs text-blue-100 max-w-xl">
                    {t('verifyRequiredTradeDesc', { email: firebaseUser.email || '' })}
                  </p>
                </div>
              ) : (
                <div className="space-y-1 min-w-0">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-100">
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('personalWalletLabel')} · ₹10,00,000</span>
                  </div>
                  <div className="text-base sm:text-lg font-extrabold tracking-tight">
                    {t('loginRequiredTradeTitle')}
                  </div>
                  <p className="text-xs text-blue-100 max-w-xl">
                    {t('loginRequiredTradeDesc')}
                  </p>
                </div>
              )}
            </div>

            {!isSyncingCloud && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={activateLocalDemoMode}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs sm:text-sm font-extrabold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs"
                >
                  <Briefcase className="w-4 h-4" />
                  Instant Demo (₹10L)
                </button>
                {firebaseUser && !firebaseUser.emailVerified ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-white text-blue-700 text-xs sm:text-sm font-bold hover:bg-blue-50 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {t('iveVerifiedBtn')}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('login')}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-white text-blue-700 text-xs sm:text-sm font-bold hover:bg-blue-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <LogIn className="w-4 h-4" />
                      {t('loginBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('register')}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/30 text-xs sm:text-sm font-bold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <UserPlus className="w-4 h-4" />
                      {t('registerBtn')}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Five Distinct Interactive Market Buttons + Live Market Data (All Visible on First Screen) */}
      <section className="space-y-3.5" aria-label={t('exploreGlobalMarkets')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">{t('exploreGlobalMarkets')}</h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('exploreGlobalMarketsSub')}</p>
          </div>
          <button
            type="button"
            onClick={() => void refreshOverview()}
            disabled={loadingMarkets.overview}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingMarkets.overview ? 'animate-spin' : ''}`} />
            {t('refresh')}
          </button>
        </div>

        {marketErrors.overview && (
          <div className="p-3.5 rounded-xl border border-red-200 bg-red-50 text-xs text-red-700 flex items-center justify-between gap-3">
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

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {MARKET_CARDS.map((card, index) => {
            const Icon = card.icon;
            const summary = Array.isArray(overview?.markets)
              ? overview.markets.find((m) => m?.marketId === card.id)
              : undefined;
            const isUp = (summary?.headlineChangePercent ?? 0) >= 0;
            const secondary = getSecondaryHighlight(card.id);
            const isLastMobileFullSpan = index === MARKET_CARDS.length - 1;

            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onNavigate(card.id)}
                className={`group text-start rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 transition-all duration-150 hover:shadow-md active:scale-[0.99] flex flex-col justify-between gap-3 ${card.cardHoverClass} ${
                  isLastMobileFullSpan ? 'col-span-2 sm:col-span-1' : ''
                }`}
              >
                {/* Header: Icon + Market Title + Subtitle */}
                <div className="space-y-2 w-full">
                  <div className="flex items-center justify-between gap-2">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${card.iconClass}`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    {summary?.marketStatus ? (
                      <span
                        className={`text-[11px] font-bold truncate ${
                          summary.marketStatus.isOpen ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {translateSessionStatus(summary.marketStatus.statusLabel)}
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <h2 className="text-sm sm:text-[15px] font-bold text-slate-900 group-hover:text-blue-700 transition-colors leading-snug">
                      {card.title}
                    </h2>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{card.subtitle}</p>
                  </div>
                </div>

                {/* Live Price + Movement + Secondary Metric */}
                <div className="w-full pt-2.5 border-t border-slate-100 space-y-1.5">
                  {summary ? (
                    <>
                      <div className="flex items-baseline justify-between gap-1.5">
                        <span className="text-[11px] font-semibold text-slate-600 truncate" dir="ltr">
                          {summary.headlineSymbol}
                        </span>
                        <span
                          className={`inline-flex items-center gap-0.5 text-[11px] font-bold font-mono tabular-nums shrink-0 ${
                            isUp ? 'text-emerald-600' : 'text-red-600'
                          }`}
                          dir="ltr"
                        >
                          {isUp ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                          {formatSignedPercent(summary.headlineChangePercent)}
                        </span>
                      </div>

                      <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-slate-900 truncate" dir="ltr">
                        {summary.headlinePrice}
                      </div>

                      {secondary ? (
                        <div className="flex items-center justify-between gap-1.5 text-[11px] text-slate-500 font-mono tabular-nums">
                          <span className="truncate">{secondary.label}</span>
                          <span className="font-semibold text-slate-700 shrink-0" dir="ltr">
                            {secondary.value}
                          </span>
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between gap-1.5 text-[10px] text-slate-400 font-mono tabular-nums">
                        {(() => {
                          const badge = translateQuoteStatus(t, summary.quoteStatus, summary.dataSource);
                          return <span className={`font-bold ${badge.toneClass}`}>{badge.label}</span>;
                        })()}
                        <span className="truncate" dir="ltr">
                          {formatQuoteTimestamp(summary.lastUpdated)}
                        </span>
                      </div>
                    </>
                  ) : loadingMarkets.overview ? (
                    <div className="space-y-1.5 py-1">
                      <div className="h-3.5 w-20 bg-slate-100 rounded animate-pulse" />
                      <div className="h-5 w-24 bg-slate-100 rounded animate-pulse" />
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400 block py-1">
                      {marketErrors.overview ? t('quoteUnavailable') : t('loadingSnapshot')}
                    </span>
                  )}
                </div>

                {/* Distinct Attractive Market Button Footer */}
                <div
                  className={`w-full min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between gap-1.5 transition-colors ${card.ctaClass}`}
                >
                  <span className="truncate">{t('openMarket')}</span>
                  <ChevronRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-0.5 rtl:rotate-180" />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Market Overview & Watchlist Preview Split */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Market Overview Table */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">{t('marketOverview')}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('liveUsdInrRef')}:{' '}
                <span className="font-mono tabular-nums font-semibold text-slate-800" dir="ltr">
                  ₹{(typeof overview?.usdInrRate === 'number' && Number.isFinite(overview.usdInrRate) ? overview.usdInrRate : 84.85).toFixed(2)}
                </span>
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {(['india', 'us', 'bitcoin', 'crypto', 'forex'] as MarketId[]).map((mId) => {
              const feed = feeds[mId];
              const rawTop = Array.isArray(feed?.assets) ? feed.assets[0] : undefined;
              const topAsset = rawTop ? allAssetsMap.get(rawTop.assetId) || rawTop : undefined;
              if (!topAsset) {
                const errText = marketErrors[mId];
                return (
                  <div key={mId} className="py-3 flex items-center justify-between text-xs text-slate-400">
                    <span>{translateMarketName(t, mId)}</span>
                    <span className={errText ? 'text-red-600' : ''}>
                      {errText ? t('quoteUnavailable') : t('loadingSnapshot')}
                    </span>
                  </div>
                );
              }
              const isUp = (topAsset.changePercent ?? 0) >= 0;
              const topBadge = translateQuoteStatus(t, topAsset.quoteStatus, topAsset.dataSource);
              return (
                <button
                  key={mId}
                  type="button"
                  onClick={() => onSelectAsset(topAsset)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-start hover:bg-slate-50 px-2 -mx-2 rounded-xl transition-colors"
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {topAsset.symbol}{' '}
                      <span className="text-xs font-normal text-slate-500">· {translateMarketName(t, mId)}</span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {topAsset.name} ·{' '}
                      <span className={`font-semibold ${topBadge.toneClass}`}>{topBadge.label}</span>
                      {topAsset.lastUpdated && (
                        <span className="ms-1.5 font-mono tabular-nums text-[11px] text-slate-400">
                          ({formatQuoteTimestamp(topAsset.lastUpdated)})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-end font-mono tabular-nums" dir="ltr">
                    <div className="text-sm font-bold text-slate-900">{formatNativeAssetPrice(topAsset)}</div>
                    <div className={`text-xs font-semibold ${isUp ? 'text-emerald-600' : 'text-red-600'}`}>
                      {formatSignedPercent(topAsset.changePercent)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Watchlist Preview */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">{t('yourWatchlist')}</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('savedInstruments', { count: watchlist.length })}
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
            <div className="py-8 text-center space-y-2">
              <Star className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="text-sm text-slate-600 font-medium">{t('watchlistEmpty')}</p>
              <p className="text-xs text-slate-500">{t('watchlistEmptySub')}</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {watchlist.slice(0, 5).map((item) => {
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
                    className="w-full py-3 flex items-center justify-between gap-3 text-start hover:bg-slate-50 px-2 -mx-2 rounded-xl transition-colors"
                  >
                    <div>
                      <div className="text-sm font-bold text-slate-900">{item.symbol}</div>
                      <div className="text-xs text-slate-500">
                        {item.name} · {translateMarketName(t, item.market)}
                      </div>
                    </div>
                    {live ? (
                      <div className="text-end font-mono tabular-nums" dir="ltr">
                        <div className="text-sm font-bold text-slate-900">{formatNativeAssetPrice(live)}</div>
                        <div className={`text-xs font-semibold ${isUp ? 'text-emerald-600' : 'text-red-600'}`}>
                          {formatSignedPercent(live.changePercent)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">{t('openMarket')}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Briefcase,
  History,
  LayoutDashboard,
  Lock,
  Repeat2,
  Settings,
  ShieldAlert,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useTrading } from '../context/TradingContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { MARKET_APP_THEMES } from '../markets/themes.ts';
import type { DemoPosition, MarketAsset, MarketId } from '../types/market.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatQuoteTimestamp,
  formatSignedInr,
  formatSignedPercent,
  getMarketDisplayName,
} from '../utils/formatters.ts';
import {
  addPriceAlert,
  cancelSimulatedStopOrder,
  deletePriceAlert,
  getPriceAlerts,
  getSimulatedStopOrders,
  getTrailingStops,
  removeTrailingStop,
  setTrailingStop,
  type AlertDirection,
} from '../lib/proTradingExtras.ts';
import { ClosePositionModal } from './ClosePositionModal.tsx';
import { EditSlTpModal } from './EditSlTpModal.tsx';

function useProExtrasVersion(): number {
  const [ver, setVer] = useState(0);
  useEffect(() => {
    const handler = () => setVer((v) => v + 1);
    window.addEventListener('sv360:pro-extras-updated', handler);
    return () => window.removeEventListener('sv360:pro-extras-updated', handler);
  }, []);
  return ver;
}

export type MarketSectionTab = 'overview' | 'watchlist' | 'positions' | 'history' | 'settings';

interface MarketWorkspaceHeaderProps {
  marketId: MarketId;
  activeTab: MarketSectionTab;
  onChangeTab: (tab: MarketSectionTab) => void;
  assetCountLabel: string;
}

export const MarketWorkspaceHeader: React.FC<MarketWorkspaceHeaderProps> = ({
  marketId,
  activeTab,
  onChangeTab,
  assetCountLabel,
}) => {
  const { t } = useLanguage();
  const appTheme = MARKET_APP_THEMES[marketId];
  const {
    watchlist,
    positions,
    closedPositions,
    trades,
    positionMetrics,
    isTradingUnlocked,
  } = useTrading();

  const stats = useMemo(() => {
    const mWatchlist = watchlist.filter((w) => w.market === marketId);
    const mPositions = positions.filter((p) => p.market === marketId);
    const mClosed = closedPositions.filter((c) => c.market === marketId);
    const mTrades = trades.filter((tr) => tr.market === marketId);

    const unrealizedInr = mPositions.reduce(
      (sum, p) => sum + (positionMetrics[p.assetId]?.unrealizedPnlInr ?? 0),
      0
    );
    const realizedInr = mClosed.reduce((sum, c) => sum + (c.realizedPnlInr ?? 0), 0);
    const usedMarginInr = mPositions.reduce((sum, p) => sum + (p.usedMarginInr ?? 0), 0);

    return {
      watchlistCount: mWatchlist.length,
      openCount: mPositions.length,
      historyCount: mTrades.length + mClosed.length,
      unrealizedInr,
      realizedInr,
      usedMarginInr,
    };
  }, [marketId, watchlist, positions, closedPositions, trades, positionMetrics]);

  const totalMarketPnl = stats.unrealizedInr + stats.realizedInr;
  const pnlUp = totalMarketPnl >= 0;

  const tabs: {
    id: MarketSectionTab;
    label: string;
    count?: number;
    icon: React.FC<{ className?: string }>;
  }[] = [
    { id: 'overview', label: t('navDashboard'), icon: LayoutDashboard },
    { id: 'watchlist', label: t('navWatchlist'), count: stats.watchlistCount, icon: Star },
    { id: 'positions', label: 'Positions', count: stats.openCount, icon: Briefcase },
    { id: 'history', label: 'History', count: stats.historyCount, icon: History },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="space-y-3">
      {/* Isolated Market KPI Mini-Dashboard (STRICTLY scoped to this app only) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className={`rounded-xl border bg-white p-3 ${appTheme.kpiBorder}`}>
          <div className="text-[11px] font-semibold text-slate-500">Instruments</div>
          <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {assetCountLabel}
          </div>
          <div className={`text-[10px] font-semibold truncate ${appTheme.accentText}`}>
            {appTheme.shortBrand}
          </div>
        </div>

        <div className={`rounded-xl border bg-white p-3 ${appTheme.kpiBorder}`}>
          <div className="text-[11px] font-semibold text-slate-500">Open Positions</div>
          <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {isTradingUnlocked ? stats.openCount : '—'}
          </div>
          <div className="text-[10px] text-slate-400 font-mono tabular-nums truncate">
            {isTradingUnlocked ? `Margin ${formatInr(stats.usedMarginInr, 0)}` : 'Sign in to trade'}
          </div>
        </div>

        <div className={`rounded-xl border bg-white p-3 ${appTheme.kpiBorder}`}>
          <div className="text-[11px] font-semibold text-slate-500">App P&amp;L</div>
          <div
            className={`text-base sm:text-lg font-extrabold font-mono tabular-nums mt-0.5 inline-flex items-center gap-0.5 ${
              !isTradingUnlocked
                ? 'text-slate-400'
                : pnlUp
                  ? 'text-[#089981]'
                  : 'text-[#F23645]'
            }`}
            dir="ltr"
          >
            {isTradingUnlocked ? (
              <>
                {pnlUp ? (
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                )}
                {formatSignedInr(totalMarketPnl)}
              </>
            ) : (
              '—'
            )}
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            {isTradingUnlocked ? `Realized ${formatSignedInr(stats.realizedInr)}` : 'Isolated P&L'}
          </div>
        </div>

        <div className={`rounded-xl border bg-white p-3 ${appTheme.kpiBorder}`}>
          <div className="text-[11px] font-semibold text-slate-500">App Watchlist</div>
          <div className="text-base sm:text-lg font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {stats.watchlistCount}
          </div>
          <div className="text-[10px] text-slate-400 truncate">Saved in {appTheme.appTitle.replace(' App', '')}</div>
        </div>
      </div>

      {/* Dedicated Independent 5-Tab App Navigation Bar */}
      <div
        role="tablist"
        aria-label={`${appTheme.appTitle} Navigation`}
        className="flex items-center gap-1.5 p-1 rounded-xl border border-slate-200 bg-slate-50 overflow-x-auto no-scrollbar"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChangeTab(tab.id)}
              className={`min-h-[40px] px-3 sm:px-4 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 flex-1 transition-colors ${
                isActive
                  ? appTheme.activeTab
                  : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                    isActive ? 'bg-white/25 text-white' : 'bg-slate-200/80 text-slate-700'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface MarketWatchlistPanelProps {
  marketId: MarketId;
  onSelectAsset: (asset: MarketAsset) => void;
  onTrade: (asset: MarketAsset, side: 'BUY' | 'SELL') => void;
  onGoOverview: () => void;
}

export const MarketWatchlistPanel: React.FC<MarketWatchlistPanelProps> = ({
  marketId,
  onSelectAsset,
  onTrade,
  onGoOverview,
}) => {
  const { t } = useLanguage();
  const { watchlist, allAssetsMap, toggleWatchlist } = useTrading();
  const extrasVer = useProExtrasVersion();

  const items = useMemo(
    () => watchlist.filter((w) => w.market === marketId),
    [watchlist, marketId]
  );

  const marketAssetsForAlert = useMemo(() => {
    const arr: MarketAsset[] = [];
    allAssetsMap.forEach((a) => {
      if (a.market === marketId && a.priceNative > 0) arr.push(a);
    });
    return arr.sort((a, b) => a.symbol.localeCompare(b.symbol));
  }, [allAssetsMap, marketId]);

  const alerts = useMemo(() => {
    void extrasVer;
    return getPriceAlerts(marketId);
  }, [marketId, extrasVer]);

  const [alertAssetId, setAlertAssetId] = useState<string>('');
  const [alertDir, setAlertDir] = useState<AlertDirection>('ABOVE');
  const [alertTarget, setAlertTarget] = useState<string>('');
  const [alertMsg, setAlertMsg] = useState<string | null>(null);

  const selectedAlertAsset =
    marketAssetsForAlert.find((a) => a.assetId === alertAssetId) || marketAssetsForAlert[0];

  const handleCreateAlert = (e: React.FormEvent) => {
    e.preventDefault();
    setAlertMsg(null);
    const target = Number(alertTarget);
    if (!selectedAlertAsset || !Number.isFinite(target) || target <= 0) {
      setAlertMsg('Enter a valid target price.');
      return;
    }
    const curr: 'INR' | 'USD' | 'FX' =
      marketId === 'forex' ? 'FX' : selectedAlertAsset.nativeCurrency === 'USD' ? 'USD' : 'INR';
    addPriceAlert({
      market: marketId,
      assetId: selectedAlertAsset.assetId,
      symbol: selectedAlertAsset.symbol,
      name: selectedAlertAsset.name,
      direction: alertDir,
      targetPrice: target,
      currency: curr,
    });
    setAlertTarget('');
    setAlertMsg(`Alert set: ${selectedAlertAsset.symbol} ${alertDir} ${target}`);
  };

  const buildAsset = (item: (typeof items)[number]): MarketAsset => {
    const live = allAssetsMap.get(item.assetId);
    if (live) return live;
    const defaultCurr = marketId === 'india' ? 'INR' : marketId === 'forex' ? 'FX' : 'USD';
    return {
      assetId: item.assetId,
      symbol: item.symbol,
      name: item.name,
      market: marketId,
      exchange:
        marketId === 'india'
          ? 'NSE'
          : marketId === 'us'
            ? 'NASDAQ'
            : marketId === 'forex'
              ? 'FX'
              : 'BINANCE',
      sectorOrCategory: getMarketDisplayName(marketId),
      nativeCurrency: defaultCurr,
      priceNative: 0,
      priceInr: 0,
      changeValue: 0,
      changePercent: 0,
      dayHigh: 0,
      dayLow: 0,
      prevClose: 0,
      volumeLabel: '—',
      marketCapLabel: '—',
      lotOrUnitLabel: marketId === 'forex' ? 'Units' : marketId === 'bitcoin' || marketId === 'crypto' ? 'Coins' : 'Shares',
      quotePending: true,
      dataSource: 'live',
      quoteStatus: 'delayed',
    };
  };

  const alertsCard = (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-amber-500" />
          <h3 className="text-sm font-bold text-slate-900">
            Price Alerts ({alerts.filter((a) => a.status === 'ACTIVE').length} active)
          </h3>
        </div>
        <span className="text-[10px] font-semibold text-slate-500">Demo · Local</span>
      </div>

      {marketAssetsForAlert.length > 0 && (
        <form onSubmit={handleCreateAlert} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <select
            value={selectedAlertAsset?.assetId || ''}
            onChange={(e) => setAlertAssetId(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
          >
            {marketAssetsForAlert.map((a) => (
              <option key={a.assetId} value={a.assetId}>
                {a.symbol} ({a.priceNative.toFixed(a.market === 'forex' ? 4 : 2)})
              </option>
            ))}
          </select>
          <select
            value={alertDir}
            onChange={(e) => setAlertDir(e.target.value as AlertDirection)}
            className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
          >
            <option value="ABOVE">Rises Above</option>
            <option value="BELOW">Drops Below</option>
          </select>
          <input
            type="number"
            step="any"
            min="0"
            value={alertTarget}
            onChange={(e) => setAlertTarget(e.target.value)}
            placeholder="Target price"
            className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900"
          />
          <button
            type="submit"
            className="h-9 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold"
          >
            + Add Alert
          </button>
        </form>
      )}
      {alertMsg && <div className="text-[11px] font-semibold text-emerald-700">{alertMsg}</div>}

      {alerts.length === 0 ? (
        <div className="text-xs text-slate-500 py-1">
          No price alerts set for {getMarketDisplayName(marketId)} yet.
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {alerts.map((al) => (
            <div key={al.id} className="py-2 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="font-extrabold text-slate-900 me-1.5" dir="ltr">{al.symbol}</span>
                <span className="text-slate-600">
                  {al.direction === 'ABOVE' ? '≥' : '≤'}{' '}
                  <span className="font-mono font-bold">{al.targetPrice}</span>
                </span>
                <span
                  className={`ms-2 px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                    al.status === 'TRIGGERED'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {al.status}
                </span>
              </div>
              <button
                type="button"
                onClick={() => deletePriceAlert(al.id)}
                aria-label="Delete alert"
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <Star className="w-8 h-8 text-amber-400 mx-auto" />
          <div className="text-sm font-bold text-slate-900">
            No {getMarketDisplayName(marketId)} items in watchlist yet
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Tap the star icon on any instrument inside {getMarketDisplayName(marketId)} to track it here separately from other markets.
          </p>
          <button
            type="button"
            onClick={onGoOverview}
            className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
          >
            Browse {getMarketDisplayName(marketId)}
          </button>
        </div>
        {alertsCard}
      </div>
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900">
          {getMarketDisplayName(marketId)} Watchlist ({items.length})
        </h2>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {items.map((item) => {
          const asset = buildAsset(item);
          const hasQuote = !asset.quotePending && asset.priceNative > 0;
          const up = (asset.changePercent ?? 0) >= 0;
          return (
            <div
              key={item.assetId}
              className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectAsset(asset)}
                  className="text-start min-w-0 flex-1"
                >
                  <div className="text-sm font-extrabold text-slate-900 truncate" dir="ltr">
                    {item.symbol}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{item.name}</div>
                </button>
                <button
                  type="button"
                  onClick={() => void toggleWatchlist(asset)}
                  aria-label="Remove from watchlist"
                  className="p-2 rounded-lg text-amber-500 hover:bg-amber-50 shrink-0"
                >
                  <Star className="w-4 h-4 fill-amber-400" />
                </button>
              </div>

              <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums" dir="ltr">
                <span className="text-lg font-extrabold text-slate-900">
                  {hasQuote ? formatNativeAssetPrice(asset) : '—'}
                </span>
                {hasQuote ? (
                  <span
                    className={`text-xs font-bold inline-flex items-center gap-0.5 ${
                      up ? 'text-[#089981]' : 'text-[#F23645]'
                    }`}
                  >
                    {up ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                    {formatSignedPercent(asset.changePercent)}
                  </span>
                ) : (
                  <span className="text-[11px] font-sans font-semibold text-blue-600">
                    Tap chart for live quote
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onTrade(asset, 'BUY')}
                  className="flex-1 min-h-[38px] rounded-xl bg-[#089981] hover:bg-[#07826d] text-white text-xs font-bold"
                >
                  {t('demoBuy')}
                </button>
                <button
                  type="button"
                  onClick={() => onTrade(asset, 'SELL')}
                  className="flex-1 min-h-[38px] rounded-xl bg-[#F23645] hover:bg-[#d82a39] text-white text-xs font-bold"
                >
                  {t('demoSell')}
                </button>
                <button
                  type="button"
                  onClick={() => onSelectAsset(asset)}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                >
                  Chart
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {alertsCard}
    </section>
  );
};

interface MarketPositionsPanelProps {
  marketId: MarketId;
  onSelectAsset: (asset: MarketAsset) => void;
  onOpenAuth?: () => void;
  onGoOverview: () => void;
}

export const MarketPositionsPanel: React.FC<MarketPositionsPanelProps> = ({
  marketId,
  onSelectAsset,
  onOpenAuth,
  onGoOverview,
}) => {
  const { t } = useLanguage();
  const {
    positions,
    closedPositions,
    positionMetrics,
    allAssetsMap,
    isTradingUnlocked,
    firebaseUser,
    updatePositionSlTp,
    executeDemoOrder,
  } = useTrading();
  const [closingPos, setClosingPos] = useState<DemoPosition | null>(null);
  const [editingSlTp, setEditingSlTp] = useState<DemoPosition | null>(null);
  const [busyAssetId, setBusyAssetId] = useState<string | null>(null);
  const [posToast, setPosToast] = useState<{ ok: boolean; text: string } | null>(null);
  const extrasVer = useProExtrasVersion();

  const realizedMarketPnl = useMemo(
    () =>
      closedPositions
        .filter((c) => c.market === marketId)
        .reduce((sum, c) => sum + (c.realizedPnlInr ?? 0), 0),
    [closedPositions, marketId]
  );

  useEffect(() => {
    if (!posToast) return;
    const tId = setTimeout(() => setPosToast(null), 3600);
    return () => clearTimeout(tId);
  }, [posToast]);

  const trailsMap = useMemo(() => {
    void extrasVer;
    const m = new Map<string, ReturnType<typeof getTrailingStops>[number]>();
    for (const tr of getTrailingStops(marketId)) m.set(tr.assetId, tr);
    return m;
  }, [marketId, extrasVer]);

  const mPositions = useMemo(
    () => positions.filter((p) => p.market === marketId),
    [positions, marketId]
  );

  if (!isTradingUnlocked) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
        <Lock className="w-8 h-8 text-amber-500 mx-auto" />
        <div className="text-sm font-bold text-slate-900">
          {firebaseUser ? t('verifyEmailTitle') : `Sign in to view ${getMarketDisplayName(marketId)} Positions`}
        </div>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Your open demo positions for {getMarketDisplayName(marketId)} are tracked separately here with live P&amp;L, Stop Loss, and Take Profit.
        </p>
        {onOpenAuth && !firebaseUser && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
          >
            {t('loginBtn')}
          </button>
        )}
      </div>
    );
  }

  if (mPositions.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
        <Briefcase className="w-8 h-8 text-slate-400 mx-auto" />
        <div className="text-sm font-bold text-slate-900">
          No open {getMarketDisplayName(marketId)} positions
        </div>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Place a Demo BUY or SELL order in {getMarketDisplayName(marketId)} and manage it right inside this section.
        </p>
        <button
          type="button"
          onClick={onGoOverview}
          className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
        >
          Trade {getMarketDisplayName(marketId)}
        </button>
      </div>
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900">
          {getMarketDisplayName(marketId)} Open Positions ({mPositions.length})
        </h2>
        <div className="text-xs font-mono tabular-nums px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200">
          Realized P&amp;L:{' '}
          <strong className={realizedMarketPnl >= 0 ? 'text-[#089981]' : 'text-[#F23645]'}>
            {formatSignedInr(realizedMarketPnl)}
          </strong>
        </div>
      </div>
      {posToast && (
        <div
          className={`px-3 py-2 rounded-xl border text-xs font-semibold ${
            posToast.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {posToast.text}
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {mPositions.map((pos) => {
          const metric = positionMetrics[pos.assetId];
          const liveAsset = allAssetsMap.get(pos.assetId);
          const pnl = metric?.unrealizedPnlInr ?? 0;
          const pnlPct = metric?.unrealizedPnlPercent ?? 0;
          const up = pnl >= 0;
          const isLong = pos.positionSide === 'LONG';

          return (
            <div
              key={pos.assetId}
              className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (liveAsset) onSelectAsset(liveAsset);
                  }}
                  className="text-start min-w-0"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-extrabold text-slate-900" dir="ltr">
                      {pos.symbol}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                        isLong ? 'bg-[#089981]/15 text-[#089981]' : 'bg-[#F23645]/15 text-[#F23645]'
                      }`}
                    >
                      {pos.positionSide}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 truncate mt-0.5">{pos.name}</div>
                </button>
                <div className="text-end font-mono tabular-nums shrink-0" dir="ltr">
                  <div className={`text-sm font-extrabold ${up ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                    {formatSignedInr(pnl)}
                  </div>
                  <div className={`text-[11px] font-bold ${up ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                    {formatSignedPercent(pnlPct)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums bg-slate-50 rounded-xl p-2.5">
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Size</div>
                  <div className="font-bold text-slate-900" dir="ltr">
                    {Number(pos.quantity.toFixed(6))}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Entry Price</div>
                  <div className="font-bold text-slate-900" dir="ltr">
                    {formatInr(pos.avgBuyPriceInr || pos.entryPriceInr)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Market Price</div>
                  <div className="font-bold text-blue-700" dir="ltr">
                    {liveAsset && liveAsset.priceInr > 0
                      ? formatInr(liveAsset.priceInr)
                      : metric?.currentPriceInr
                        ? formatInr(metric.currentPriceInr)
                        : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-sans text-slate-500">Margin</div>
                  <div className="font-bold text-slate-900" dir="ltr">
                    {formatInr(pos.usedMarginInr, 0)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500">
                <span>SL: {pos.stopLossNative ? pos.stopLossNative.toFixed(2) : '—'}</span>
                <span>TP: {pos.takeProfitNative ? pos.takeProfitNative.toFixed(2) : '—'}</span>
              </div>

              {/* Trailing Stop Loss Quick Control (Simulated) */}
              {(() => {
                const tr = trailsMap.get(pos.assetId);
                const curPrice =
                  liveAsset && liveAsset.priceNative > 0
                    ? liveAsset.priceNative
                    : pos.avgBuyPriceInr || pos.entryPriceInr;
                return (
                  <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-[10.5px]">
                    <span className="font-semibold text-slate-600">
                      Trail SL:{' '}
                      {tr && tr.active ? (
                        <strong className="text-amber-700 font-mono">
                          {tr.trailPercent}% (@ {tr.triggerPrice.toFixed(pos.market === 'forex' ? 4 : 2)})
                        </strong>
                      ) : tr && !tr.active ? (
                        <strong className="text-red-600 font-mono">Triggered</strong>
                      ) : (
                        <span className="text-slate-400">Off</span>
                      )}
                    </span>
                    <div className="flex items-center gap-1">
                      {[0, 0.5, 1, 2, 5].map((pct) => {
                        const active = (pct === 0 && (!tr || !tr.active)) || (tr?.active && tr.trailPercent === pct);
                        return (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              if (pct === 0) {
                                removeTrailingStop(pos.assetId);
                              } else {
                                setTrailingStop(
                                  pos.assetId,
                                  pos.market,
                                  pos.symbol,
                                  pos.positionSide,
                                  curPrice,
                                  pct
                                );
                              }
                            }}
                            className={`px-1.5 py-0.5 rounded font-mono font-bold border ${
                              active
                                ? 'bg-amber-500 text-white border-amber-500'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {pct === 0 ? 'Off' : `${pct}%`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingSlTp(pos)}
                  className="min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-800 inline-flex items-center justify-center gap-1"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  SL / TP
                </button>
                <button
                  type="button"
                  disabled={busyAssetId === pos.assetId}
                  onClick={async () => {
                    const beNative = pos.avgBuyPriceNative || pos.entryPriceNative;
                    if (!beNative || beNative <= 0) return;
                    setBusyAssetId(pos.assetId);
                    const res = await updatePositionSlTp(
                      pos.assetId,
                      beNative,
                      pos.takeProfitNative ?? null
                    );
                    setBusyAssetId(null);
                    setPosToast({
                      ok: res.ok,
                      text: res.ok
                        ? `${pos.symbol}: Stop Loss moved to Break Even (${beNative.toFixed(pos.market === 'forex' ? 4 : 2)}).`
                        : res.message || 'Could not move SL to Break Even.',
                    });
                  }}
                  className="min-h-[36px] rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-bold text-blue-700 disabled:opacity-50"
                >
                  Break Even
                </button>
                <button
                  type="button"
                  disabled={busyAssetId === pos.assetId || !liveAsset || liveAsset.priceNative <= 0}
                  onClick={async () => {
                    if (!liveAsset) return;
                    setBusyAssetId(pos.assetId);
                    const oppSide = isLong ? 'SELL' : 'BUY';
                    const doubleQty = Number((pos.quantity * 2).toFixed(6));
                    const res = await executeDemoOrder(liveAsset, oppSide, doubleQty, {
                      orderType: 'MARKET',
                    });
                    setBusyAssetId(null);
                    setPosToast({
                      ok: res.ok,
                      text: res.ok
                        ? `${pos.symbol}: Reversed to ${isLong ? 'SHORT' : 'LONG'} ${Number(pos.quantity.toFixed(6))} @ market.`
                        : res.message || 'Could not reverse position.',
                    });
                  }}
                  className="min-h-[36px] rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-[11px] font-bold text-amber-800 inline-flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  <Repeat2 className="w-3.5 h-3.5" />
                  Reverse
                </button>
                <button
                  type="button"
                  onClick={() => setClosingPos(pos)}
                  className="min-h-[36px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {closingPos && <ClosePositionModal position={closingPos} onClose={() => setClosingPos(null)} />}
      {editingSlTp && <EditSlTpModal position={editingSlTp} onClose={() => setEditingSlTp(null)} />}
    </section>
  );
};

interface MarketHistoryPanelProps {
  marketId: MarketId;
  onOpenAuth?: () => void;
}

export const MarketHistoryPanel: React.FC<MarketHistoryPanelProps> = ({
  marketId,
  onOpenAuth,
}) => {
  const { t } = useLanguage();
  const {
    trades,
    closedPositions,
    cancelPendingOrder,
    isTradingUnlocked,
    firebaseUser,
  } = useTrading();
  const [subView, setSubView] = useState<'orders' | 'stops' | 'closed'>('orders');
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const extrasVer = useProExtrasVersion();

  const mStopOrders = useMemo(() => {
    void extrasVer;
    return getSimulatedStopOrders(marketId);
  }, [marketId, extrasVer]);

  const mOrders = useMemo(
    () =>
      trades
        .filter((tr) => tr.market === marketId)
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        ),
    [trades, marketId]
  );

  const mClosed = useMemo(
    () =>
      closedPositions
        .filter((c) => c.market === marketId)
        .sort(
          (a, b) =>
            new Date(b.closedAt || 0).getTime() - new Date(a.closedAt || 0).getTime()
        ),
    [closedPositions, marketId]
  );

  if (!isTradingUnlocked) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
        <Lock className="w-8 h-8 text-amber-500 mx-auto" />
        <div className="text-sm font-bold text-slate-900">
          {firebaseUser ? t('verifyEmailTitle') : `Sign in to view ${getMarketDisplayName(marketId)} Trade History`}
        </div>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          All orders and closed trades executed inside {getMarketDisplayName(marketId)} are kept strictly isolated in this history view.
        </p>
        {onOpenAuth && !firebaseUser && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
          >
            {t('loginBtn')}
          </button>
        )}
      </div>
    );
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900">
          {getMarketDisplayName(marketId)} Trade History
        </h2>
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setSubView('orders')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
              subView === 'orders' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Orders ({mOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('stops')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
              subView === 'stops' ? 'bg-white text-amber-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Stop Orders ({mStopOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('closed')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
              subView === 'closed' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Closed ({mClosed.length})
          </button>
        </div>
      </div>

      {subView === 'orders' && (
        mOrders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            No {getMarketDisplayName(marketId)} orders recorded yet.
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
            {mOrders.map((order) => {
              const isBuy = order.side === 'BUY';
              const isPending = order.status === 'PENDING';
              return (
                <div
                  key={order.id}
                  className="p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900" dir="ltr">
                        {order.symbol}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                          isBuy ? 'bg-[#089981]/15 text-[#089981]' : 'bg-[#F23645]/15 text-[#F23645]'
                        }`}
                      >
                        {order.side} · {order.orderType}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          isPending
                            ? 'bg-amber-100 text-amber-800'
                            : order.status === 'CANCELLED'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {order.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                      Qty {Number(order.quantity.toFixed(6))} · {formatInr(order.totalInr)} ·{' '}
                      {order.createdAt ? formatQuoteTimestamp(order.createdAt) : '—'}
                    </div>
                  </div>
                  {isPending && (
                    <button
                      type="button"
                      disabled={cancellingId === order.id}
                      onClick={async () => {
                        setCancellingId(order.id);
                        try {
                          await cancelPendingOrder(order.id);
                        } finally {
                          setCancellingId(null);
                        }
                      }}
                      className="min-h-[34px] px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {cancellingId === order.id ? <X className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      Cancel
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {subView === 'stops' && (
        mStopOrders.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            No simulated STOP orders placed in {getMarketDisplayName(marketId)} yet. Use the Stop tab inside Demo Buy/Sell.
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
            {mStopOrders.map((st) => {
              const isBuy = st.side === 'BUY';
              const isPending = st.status === 'PENDING';
              return (
                <div key={st.id} className="p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900" dir="ltr">
                        {st.symbol}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                          isBuy ? 'bg-[#089981]/15 text-[#089981]' : 'bg-[#F23645]/15 text-[#F23645]'
                        }`}
                      >
                        STOP {st.side} · {st.leverage}x
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          isPending
                            ? 'bg-amber-100 text-amber-800'
                            : st.status === 'CANCELLED'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {st.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                      Qty {st.quantity} · Trigger {st.triggerPrice}
                      {st.trailingPercent ? ` · Trail ${st.trailingPercent}%` : ''} ·{' '}
                      {formatQuoteTimestamp(st.createdAt)}
                    </div>
                  </div>
                  {isPending && (
                    <button
                      type="button"
                      onClick={() => cancelSimulatedStopOrder(st.id)}
                      className="min-h-[34px] px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Cancel
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {subView === 'closed' && (
        mClosed.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
            No closed {getMarketDisplayName(marketId)} trades yet.
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden divide-y divide-slate-100">
            {mClosed.map((c) => {
              const up = c.realizedPnlInr >= 0;
              return (
                <div
                  key={c.id}
                  className="p-3.5 sm:px-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-extrabold text-slate-900" dir="ltr">
                        {c.symbol}
                      </span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                        {c.positionSide} · {c.closeReason}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                      Qty {Number(c.quantity.toFixed(6))} · Entry {formatInr(c.avgEntryPriceInr)} → Exit{' '}
                      {formatInr(c.exitPriceInr)} · {c.closedAt ? formatQuoteTimestamp(c.closedAt) : '—'}
                    </div>
                  </div>
                  <div className="text-end font-mono tabular-nums shrink-0" dir="ltr">
                    <div className={`text-sm font-extrabold ${up ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                      {formatSignedInr(c.realizedPnlInr)}
                    </div>
                    <div className={`text-[11px] font-bold ${up ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                      {formatSignedPercent(c.realizedPnlPercent)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}
    </section>
  );
};

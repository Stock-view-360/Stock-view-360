import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bitcoin,
  Briefcase,
  CandlestickChart,
  ChevronDown,
  Clock,
  Coins,
  Globe2,
  History,
  IndianRupee,
  LayoutDashboard,
  Pin,
  PinOff,
  RefreshCw,
  Repeat,
  Settings,
  Star,
} from 'lucide-react';
import { useTrading } from '../context/TradingContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { AiSignalsToggleButton } from './AiSignalsButton.tsx';
import { ProSuiteToggleButton } from './ProSuiteControls.tsx';
import { MARKET_APP_THEMES } from '../markets/themes.ts';
import {
  getSavedDefaultApp,
  setSavedDefaultApp,
  type StartupAppTarget,
} from '../utils/appLauncherPrefs.ts';
import type { MarketId } from '../types/market.ts';
import { formatInr } from '../utils/formatters.ts';
import { getLiveMarketSession } from '../utils/marketHours.ts';

export type StandaloneMarketTab =
  | 'overview'
  | 'chart'
  | 'watchlist'
  | 'positions'
  | 'history'
  | 'settings';

export const getMarketAppIcon = (marketId: MarketId): React.FC<{ className?: string }> => {
  switch (marketId) {
    case 'india':
      return IndianRupee;
    case 'us':
      return Globe2;
    case 'bitcoin':
      return Bitcoin;
    case 'crypto':
      return Coins;
    case 'forex':
      return Repeat;
  }
};

interface MarketAppTopBarProps {
  marketId: MarketId;
  sessionStatusLabel?: string;
  isOpen?: boolean;
  loading?: boolean;
  backLabel?: string;
  onBack: () => void;
  onRefresh?: () => void;
  onSwitchMarket?: (market: MarketId) => void;
  onOpenPositions?: () => void;
}

export const MarketAppTopBar: React.FC<MarketAppTopBarProps> = ({
  marketId,
  sessionStatusLabel,
  isOpen,
  loading,
  backLabel = 'All Apps',
  onBack,
  onRefresh,
  onSwitchMarket,
  onOpenPositions,
}) => {
  const theme = MARKET_APP_THEMES[marketId];
  const Icon = getMarketAppIcon(marketId);
  const { account, isTradingUnlocked } = useTrading();
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [defaultApp, setDefaultApp] = useState<StartupAppTarget>(() => getSavedDefaultApp());

  useEffect(() => {
    const id = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<StartupAppTarget>).detail;
      setDefaultApp(detail || getSavedDefaultApp());
    };
    window.addEventListener('sv360:default-app-changed', handler);
    return () => window.removeEventListener('sv360:default-app-changed', handler);
  }, []);

  const isLight = theme.visualMode === 'light';
  const resolvedBackLabel = backLabel || (isHindi ? 'सभी ऐप' : 'All Apps');
  const isPinnedAsStartup = defaultApp === marketId;
  const togglePinStartup = () => {
    const next: StartupAppTarget = isPinnedAsStartup ? 'home' : marketId;
    setSavedDefaultApp(next);
    setDefaultApp(next);
  };
  const liveSession = getLiveMarketSession(marketId, clockNow);
  const effectiveOpen = isOpen ?? liveSession.isOpen;
  const effectiveStatusLabel = sessionStatusLabel || liveSession.shortLabel;
  const statusToneClass =
    liveSession.tone === 'emerald'
      ? isLight ? 'text-emerald-600' : 'text-emerald-400'
      : liveSession.tone === 'cyan'
        ? isLight ? 'text-cyan-700' : 'text-cyan-400'
        : liveSession.tone === 'amber'
          ? isLight ? 'text-amber-600' : 'text-amber-400'
          : theme.textMuted;

  return (
    <header
      className={`sticky top-0 z-30 border-b backdrop-blur-md pt-safe ${theme.topBarBg}`}
    >
      {/* Razor-thin signature identity stripe unique to each standalone market app */}
      <div className={`h-[2.5px] w-full bg-gradient-to-r ${theme.topStripe}`} aria-hidden="true" />
      <div className="max-w-7xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
        {/* Left: Back to 5-App Launcher + Standalone App Brand Identity */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            title={resolvedBackLabel}
            aria-label={resolvedBackLabel}
            className={`min-w-[38px] min-h-[38px] px-2 rounded-xl border inline-flex items-center justify-center gap-1 text-xs font-bold shrink-0 transition-colors ${
              isLight
                ? 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                : 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
            }`}
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            <span className="hidden md:inline">{resolvedBackLabel}</span>
          </button>

          <div
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${theme.iconBg}`}
          >
            <Icon className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-sm sm:text-[15px] font-extrabold tracking-tight truncate">
                {theme.shortBrand}
              </span>
              <span
                className={`text-[9.5px] sm:text-[10px] font-extrabold whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${statusToneClass}`}
                title={liveSession.statusText}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    effectiveOpen
                      ? 'bg-emerald-500 animate-pulse'
                      : liveSession.isExtended
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-slate-400'
                  }`}
                />
                {effectiveStatusLabel}
              </span>
            </div>
            <div
              className={`text-[10px] sm:text-[10.5px] font-mono tabular-nums flex items-center gap-1 truncate ${theme.textMuted}`}
              dir="ltr"
              title={`${liveSession.statusText} · ${liveSession.countdownText}`}
            >
              <Clock className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{liveSession.liveClockText}</span>
              {liveSession.tzCode !== 'IST' && (
                <span className="hidden sm:inline truncate opacity-80">
                  · {liveSession.istClockText}
                </span>
              )}
              {liveSession.nextEventKind && (
                <span className="hidden lg:inline font-sans font-bold opacity-90">
                  · {liveSession.countdownText}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Right: Pro ON/OFF + AI Signals ON/OFF + Switch App + Refresh + Demo Balance Chip */}
        <div className="flex items-center gap-1.5 shrink-0">
          <ProSuiteToggleButton surface={isLight ? 'light' : 'dark'} compact />
          <AiSignalsToggleButton surface={isLight ? 'light' : 'dark'} compact />
          {onSwitchMarket && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setSwitcherOpen((v) => !v)}
                className={`min-h-[36px] px-2.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                  isLight
                    ? 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                    : 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
                }`}
              >
                <span className="hidden sm:inline">{isHindi ? 'ऐप बदलें' : 'Switch App'}</span>
                <span className="sm:hidden">{isHindi ? 'ऐप' : 'Apps'}</span>
                <ChevronDown className="w-3 h-3" />
              </button>

              {switcherOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setSwitcherOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    className={`absolute end-0 top-full mt-1.5 z-50 w-60 rounded-xl border p-1.5 shadow-2xl space-y-0.5 ${
                      isLight
                        ? 'bg-white border-slate-200 text-slate-800'
                        : 'bg-[#12161F] border-white/15 text-slate-100'
                    }`}
                  >
                    <div
                      className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
                        isLight ? 'text-slate-400' : 'text-slate-400'
                      }`}
                    >
                      {isHindi ? '5 अलग मार्केट ऐप' : '5 Separate Market Apps'}
                    </div>
                    {(['india', 'us', 'bitcoin', 'crypto', 'forex'] as MarketId[]).map((mId) => {
                      const mTheme = MARKET_APP_THEMES[mId];
                      const MIcon = getMarketAppIcon(mId);
                      const isCur = mId === marketId;
                      return (
                        <button
                          key={mId}
                          type="button"
                          onClick={() => {
                            setSwitcherOpen(false);
                            if (!isCur) onSwitchMarket(mId);
                          }}
                          className={`w-full text-start px-2.5 py-2 rounded-lg text-xs font-bold flex items-center gap-2 transition-colors ${
                            isCur
                              ? mTheme.activeTab
                              : isLight
                                ? 'hover:bg-slate-100 text-slate-700'
                                : 'hover:bg-white/10 text-slate-200'
                          }`}
                        >
                          <MIcon className="w-3.5 h-3.5 shrink-0" />
                          <span className="flex-1 truncate">{mTheme.shortBrand}</span>
                          {isCur && (
                            <span className="text-[10px] opacity-80">
                              {isHindi ? 'चालू' : 'On'}
                            </span>
                          )}
                        </button>
                      );
                    })}

                    <div
                      className={`my-1 border-t ${
                        isLight ? 'border-slate-100' : 'border-white/10'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        togglePinStartup();
                        setSwitcherOpen(false);
                      }}
                      className={`w-full text-start px-2.5 py-2 rounded-lg text-[11px] font-bold flex items-center gap-2 transition-colors ${
                        isPinnedAsStartup
                          ? isLight
                            ? 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                            : 'bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                          : isLight
                            ? 'hover:bg-slate-100 text-slate-700'
                            : 'hover:bg-white/10 text-slate-200'
                      }`}
                    >
                      {isPinnedAsStartup ? (
                        <PinOff className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Pin className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {isPinnedAsStartup
                          ? isHindi
                            ? 'स्टार्टअप पिन हटाएँ'
                            : 'Unpin Startup App'
                          : isHindi
                            ? 'इसे स्टार्टअप ऐप बनाएँ'
                            : 'Pin as Startup App'}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label={isHindi ? 'कीमतें रिफ्रेश करें' : 'Refresh quotes'}
              className={`min-w-[36px] min-h-[36px] rounded-xl border inline-flex items-center justify-center transition-colors ${
                isLight
                  ? 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                  : 'border-white/15 bg-white/5 hover:bg-white/10 text-white'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          )}

          {isTradingUnlocked && (
            <button
              type="button"
              onClick={onOpenPositions}
              className={`hidden sm:inline-flex min-h-[36px] px-3 rounded-xl text-xs font-bold font-mono tabular-nums items-center whitespace-nowrap ${theme.primaryBtn}`}
              dir="ltr"
            >
              {formatInr(account.virtualBalanceInr, 0)}
            </button>
          )}
        </div>
      </div>
    </header>
  );
};

interface MarketAppBottomBarProps {
  marketId: MarketId;
  activeTab: StandaloneMarketTab;
  openPositionsCount?: number;
  onChangeTab: (tab: StandaloneMarketTab) => void;
}

export const MarketAppBottomBar: React.FC<MarketAppBottomBarProps> = ({
  marketId,
  activeTab,
  openPositionsCount = 0,
  onChangeTab,
}) => {
  const theme = MARKET_APP_THEMES[marketId];
  const labels = theme.tabLabels;

  const items: {
    id: StandaloneMarketTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'overview', label: labels.overview, icon: LayoutDashboard },
    { id: 'chart', label: labels.chart, icon: CandlestickChart },
    { id: 'positions', label: labels.positions, icon: Briefcase, badge: openPositionsCount },
    { id: 'history', label: labels.history, icon: History },
    { id: 'settings', label: labels.settings, icon: Settings },
  ];

  return (
    <nav
      aria-label={`${theme.shortBrand} Navigation`}
      className={`md:hidden fixed bottom-0 left-0 right-0 z-40 border-t backdrop-blur-md pb-safe ${theme.bottomBarBg}`}
    >
      <div className="grid grid-cols-5 h-16 items-center">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeTab(item.id)}
              className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 relative transition-colors"
              style={{ color: active ? theme.accentHex : undefined }}
            >
              <div className="relative">
                <Icon className="w-5 h-5" />
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className="absolute -top-1 -right-2 min-w-[15px] h-[15px] px-0.5 rounded-full text-[9px] font-extrabold font-mono text-white bg-emerald-500 flex items-center justify-center"
                  >
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10.5px] font-bold truncate max-w-[68px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

interface MarketAppDesktopTabsProps {
  marketId: MarketId;
  activeTab: StandaloneMarketTab;
  watchlistCount: number;
  openPositionsCount: number;
  historyCount: number;
  onChangeTab: (tab: StandaloneMarketTab) => void;
}

export const MarketAppDesktopTabs: React.FC<MarketAppDesktopTabsProps> = ({
  marketId,
  activeTab,
  watchlistCount,
  openPositionsCount,
  historyCount,
  onChangeTab,
}) => {
  const theme = MARKET_APP_THEMES[marketId];
  const labels = theme.tabLabels;
  const isLight = theme.visualMode === 'light';

  const items: {
    id: StandaloneMarketTab;
    label: string;
    count?: number;
    icon: React.FC<{ className?: string }>;
  }[] = [
    { id: 'overview', label: labels.overview, icon: LayoutDashboard },
    { id: 'chart', label: labels.chart, icon: CandlestickChart },
    { id: 'watchlist', label: labels.watchlist, count: watchlistCount, icon: Star },
    { id: 'positions', label: labels.positions, count: openPositionsCount, icon: Briefcase },
    { id: 'history', label: labels.history, count: historyCount, icon: History },
    { id: 'settings', label: labels.settings, icon: Settings },
  ];

  return (
    <div
      className={`hidden md:flex items-center gap-1 p-1 rounded-xl border overflow-x-auto no-scrollbar ${
        isLight
          ? 'bg-white border-slate-200'
          : `${theme.surfaceBg} ${theme.borderClass}`
      }`}
    >
      {items.map((tab) => {
        const Icon = tab.icon;
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeTab(tab.id)}
            className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 flex-1 transition-colors ${
              active ? theme.activeTab : theme.inactiveTab
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                  active
                    ? 'bg-black/20'
                    : isLight
                      ? 'bg-slate-100 text-slate-600'
                      : 'bg-white/10 text-slate-300'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

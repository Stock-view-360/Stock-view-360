import React, { Suspense, lazy, useState } from 'react';
import {
  Bitcoin,
  Briefcase,
  CheckCircle2,
  Coins,
  Download,
  Globe,
  Globe2,
  Home,
  IndianRupee,
  LineChart,
  Lock,
  LogIn,
  LogOut,
  Moon,
  Repeat,
  Settings,
  SlidersHorizontal,
  Star,
  Sun,
  User,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LanguageProvider, useLanguage } from './context/LanguageContext.tsx';
import { TradingProvider, useTrading } from './context/TradingContext.tsx';
import { AiSignalsProvider } from './context/AiSignalsContext.tsx';
import { ProSuiteProvider } from './context/ProSuiteContext.tsx';
import { AdMobProvider, useAdMob } from './context/AdMobContext.tsx';
import { AdBannerSlot } from './components/AdBannerSlot.tsx';
import { AiSignalsAlertBanner, AiSignalsToggleButton } from './components/AiSignalsButton.tsx';
import {
  ProAlertsBanner,
  ProAlertsModal,
  ProSuiteDrawer,
  ProSuiteToggleButton,
} from './components/ProSuiteControls.tsx';
import { HomeDashboard, type AppScreen } from './components/HomeDashboard.tsx';
import {
  BitcoinMarket,
  CryptoMarket,
  ForexMarket,
  IndiaMarket,
  UsMarket,
} from './markets/index.ts';
import type { AuthViewMode } from './components/AuthModal.tsx';
import { LiveTickerStrip } from './components/LiveTickerStrip.tsx';
import { MarketAppSplash } from './components/MarketAppSplash.tsx';
import { MARKET_APP_THEMES } from './markets/themes.ts';
import {
  DEFAULT_DOCUMENT_TITLE,
  DEFAULT_THEME_COLOR,
  getSavedDefaultApp,
  getSavedLastMarket,
  MARKET_STATUS_BAR_COLOR,
  setSavedLastMarket,
} from './utils/appLauncherPrefs.ts';
import { AppLockScreen } from './components/AppLockScreen.tsx';
import { loadAppLockConfig, type AppLockConfig } from './utils/appLock.ts';
import {
  hasCompletedOnboarding,
  OnboardingGuideModal,
} from './components/OnboardingGuideModal.tsx';

const PortfolioScreen = lazy(() =>
  import('./components/PortfolioScreen.tsx').then((m) => ({ default: m.PortfolioScreen }))
);
const WatchlistScreen = lazy(() =>
  import('./components/WatchlistScreen.tsx').then((m) => ({ default: m.WatchlistScreen }))
);
const ProfileSettingsScreen = lazy(() =>
  import('./components/ProfileSettingsScreen.tsx').then((m) => ({ default: m.ProfileSettingsScreen }))
);
const AssetDetailsPage = lazy(() =>
  import('./components/AssetDetailsPage.tsx').then((m) => ({ default: m.AssetDetailsPage }))
);
const AuthModal = lazy(() =>
  import('./components/AuthModal.tsx').then((m) => ({ default: m.AuthModal }))
);
const AuthPage = lazy(() =>
  import('./components/AuthPage.tsx').then((m) => ({ default: m.AuthPage }))
);
const ProToolsHubModal = lazy(() =>
  import('./components/ProToolsHubModal.tsx').then((m) => ({ default: m.ProToolsHubModal }))
);
import type { ProToolsTab } from './components/ProToolsHubModal.tsx';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall.ts';
import type { MarketAsset, MarketId } from './types/market.ts';
import { formatInr } from './utils/formatters.ts';

const AppShell: React.FC = () => {
  const { account, firebaseUser, isTradingUnlocked, signOutUser, lastTriggerNotice, dismissTriggerNotice } = useTrading();
  const { setSuppression, maybeShowInterstitial } = useAdMob();
  const { t, dir, languageMeta } = useLanguage();
  const [screen, setScreen] = useState<AppScreen>(() => {
    const pinned = getSavedDefaultApp();
    return pinned === 'home' ? 'home' : pinned;
  });
  const [lastMarket, setLastMarket] = useState<MarketId>(() => getSavedLastMarket());
  const [splashMarket, setSplashMarket] = useState<MarketId | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<MarketAsset | null>(null);
  const [authModalMode, setAuthModalMode] = useState<AuthViewMode | null>(null);
  const dismissSplash = React.useCallback(() => setSplashMarket(null), []);
  const [lockConfig, setLockConfig] = useState<AppLockConfig | null>(() => loadAppLockConfig());
  const [isAppLocked, setIsAppLocked] = useState<boolean>(() => {
    const cfg = loadAppLockConfig();
    return Boolean(cfg?.enabled);
  });
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => !hasCompletedOnboarding());
  const [proToolsTab, setProToolsTab] = useState<ProToolsTab | null>(null);

  React.useEffect(() => {
    const onOpenGuide = () => setShowOnboarding(true);
    const onOpenTools = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: ProToolsTab }>).detail;
      setProToolsTab(detail?.tab || 'screener');
    };
    window.addEventListener('sv360:open-onboarding', onOpenGuide);
    window.addEventListener('sv360:open-pro-tools', onOpenTools);
    return () => {
      window.removeEventListener('sv360:open-onboarding', onOpenGuide);
      window.removeEventListener('sv360:open-pro-tools', onOpenTools);
    };
  }, []);

  React.useEffect(() => {
    const onCfgChanged = (ev: Event) => {
      const next = (ev as CustomEvent<AppLockConfig | null>).detail ?? loadAppLockConfig();
      setLockConfig(next);
      if (!next?.enabled) setIsAppLocked(false);
    };
    window.addEventListener('sv360:app-lock-changed', onCfgChanged);
    return () => window.removeEventListener('sv360:app-lock-changed', onCfgChanged);
  }, []);

  React.useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') return;
      const latest = loadAppLockConfig();
      if (latest?.enabled && latest.lockOnReturn) {
        setLockConfig(latest);
        setIsAppLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [proDark, setProDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('sv360_theme');
      if (saved === 'light') return false;
      if (saved === 'dark') return true;
      return true;
    } catch {
      return true;
    }
  });

  React.useEffect(() => {
    if (proDark) {
      document.documentElement.classList.add('pro-dark');
    } else {
      document.documentElement.classList.remove('pro-dark');
    }
    try {
      localStorage.setItem('sv360_theme', proDark ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [proDark]);

  const isAuthScreenActive = screen === 'login' || screen === 'register' || authModalMode !== null;

  React.useEffect(() => {
    setSuppression('auth_screen', isAuthScreenActive);
  }, [isAuthScreenActive, setSuppression]);

  const MARKET_SUBTABS: { id: MarketId; label: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'india', label: t('marketIndiaShort'), icon: IndianRupee },
    { id: 'us', label: t('marketUsShort'), icon: Globe2 },
    { id: 'bitcoin', label: t('marketBitcoinShort'), icon: Bitcoin },
    { id: 'crypto', label: t('marketCryptoShort'), icon: Coins },
    { id: 'forex', label: t('marketForexShort'), icon: Repeat },
  ];

  const navigateTo = (next: AppScreen) => {
    setSelectedAsset(null);
    const isNextMarket =
      next === 'india' || next === 'us' || next === 'forex' || next === 'bitcoin' || next === 'crypto';
    if (isNextMarket) {
      setLastMarket(next);
      setSavedLastMarket(next);
      if (next !== screen) {
        setSplashMarket(next);
      }
    }
    if (next !== screen && next !== 'login' && next !== 'register') {
      void maybeShowInterstitial('market_switch');
    }
    setScreen(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openAssetDetails = (asset: MarketAsset) => {
    setSelectedAsset(asset);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeAssetDetails = () => {
    setSelectedAsset(null);
    void maybeShowInterstitial('asset_exit');
  };

  const isMarketScreen =
    screen === 'india' ||
    screen === 'us' ||
    screen === 'forex' ||
    screen === 'bitcoin' ||
    screen === 'crypto';

  const activeStandaloneMarket: MarketId | null = selectedAsset
    ? selectedAsset.market
    : isMarketScreen
      ? (screen as MarketId)
      : null;

  React.useEffect(() => {
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (activeStandaloneMarket) {
      document.documentElement.dataset.marketApp = activeStandaloneMarket;
      document.title = `${MARKET_APP_THEMES[activeStandaloneMarket].shortBrand} · Stock View 360`;
      if (themeMeta) themeMeta.content = MARKET_STATUS_BAR_COLOR[activeStandaloneMarket];
    } else {
      delete document.documentElement.dataset.marketApp;
      document.title = DEFAULT_DOCUMENT_TITLE;
      if (themeMeta) themeMeta.content = DEFAULT_THEME_COLOR;
    }
    return () => {
      delete document.documentElement.dataset.marketApp;
      document.title = DEFAULT_DOCUMENT_TITLE;
      if (themeMeta) themeMeta.content = DEFAULT_THEME_COLOR;
    };
  }, [activeStandaloneMarket]);

  const mobilePageTitle: Record<AppScreen, string> = {
    home: t('appName'),
    india: t('marketIndiaShort'),
    us: t('marketUsShort'),
    forex: t('marketForex'),
    bitcoin: t('marketBitcoin'),
    crypto: t('marketCrypto'),
    portfolio: t('navPortfolio'),
    watchlist: t('navWatchlist'),
    settings: t('profileSettings'),
    login: t('loginBtn'),
    register: t('registerBtn'),
  };

  const userPhoto = account.photoURL || firebaseUser?.photoURL;

  return (
    <div
      dir={dir}
      className={
        activeStandaloneMarket
          ? `min-h-screen flex flex-col sv360-app-${activeStandaloneMarket}`
          : 'sv360-shell min-h-screen bg-white text-slate-900 flex flex-col'
      }
    >
      {/* Top Bar — ONLY shown on global launcher screens (hidden inside the 5 standalone market apps) */}
      {!activeStandaloneMarket && (
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-3 md:gap-6">
          {/* Zone 1: Brand Logo & Title */}
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-start"
          >
            <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl overflow-hidden shrink-0 bg-[#030A26] shadow-xs">
              <img
                src="/assets/aistudio/9f0a77620676a186173903654163057ef2f3f079e72f14a457459957f20805c9_ade450b1.png"
                alt={t('appName')}
                className="w-full h-full object-contain"
              />
            </div>
            <span className="text-base md:text-lg font-extrabold tracking-tight text-slate-900 font-display whitespace-nowrap">
              {screen === 'home' ? t('appName') : <span className="md:hidden">{mobilePageTitle[screen]}</span>}
              <span className={screen === 'home' ? 'hidden' : 'hidden md:inline'}>{t('appName')}</span>
            </span>
          </button>

          {/* Zone 2: Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => navigateTo('home')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                screen === 'home' ? 'text-blue-700 font-semibold border-b-2 border-blue-600' : 'hover:text-slate-900'
              }`}
            >
              {t('navDashboard')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo(lastMarket)}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                isMarketScreen ? 'text-blue-700 font-semibold border-b-2 border-blue-600' : 'hover:text-slate-900'
              }`}
            >
              {t('navMarkets')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('portfolio')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                screen === 'portfolio' ? 'text-blue-700 font-semibold border-b-2 border-blue-600' : 'hover:text-slate-900'
              }`}
            >
              {t('navPortfolio')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('watchlist')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                screen === 'watchlist' ? 'text-blue-700 font-semibold border-b-2 border-blue-600' : 'hover:text-slate-900'
              }`}
            >
              {t('navWatchlist')}
            </button>
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
                screen === 'settings' ? 'text-blue-700 font-semibold border-b-2 border-blue-600' : 'hover:text-slate-900'
              }`}
            >
              {t('navProfile')}
            </button>
          </nav>

          {/* Zone 3: Pro Dark/Light Theme Toggle + Language Switch + Auth / Balance */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setProDark((v) => !v)}
              title={proDark ? 'Switch to Groww Light Mode' : 'Switch to Delta Dark Terminal'}
              aria-label={proDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="min-w-[36px] min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center shrink-0 transition-colors"
            >
              {proDark ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-blue-600" />
              )}
            </button>
            <ProSuiteToggleButton surface="light" compact />
            <button
              type="button"
              onClick={() => setProToolsTab('screener')}
              title="Pro Tools: Screener, GTT/OCO/Basket & Option Greeks"
              aria-label="Open Pro Tools Hub"
              className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
              <span className="hidden lg:inline">Tools</span>
            </button>
            <AiSignalsToggleButton surface="light" compact />
            <button
              type="button"
              onClick={() => navigateTo('settings')}
              title={t('languageSettings')}
              className="hidden sm:inline-flex min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 items-center gap-1.5 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              <span>{languageMeta.nativeName}</span>
            </button>

            {!firebaseUser ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => navigateTo('login')}
                  className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    screen === 'login'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5 text-blue-600" />
                  <span>{t('loginBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('register')}
                  className={`hidden sm:inline-flex min-h-[38px] px-3 rounded-xl border text-xs font-bold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    screen === 'register'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                      : 'border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-700'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t('registerBtn')}</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => navigateTo('settings')}
                  aria-label={t('navProfile')}
                  className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {userPhoto ? (
                    <img
                      src={userPhoto}
                      alt={account.displayName}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  ) : (
                    <User className="w-4 h-4 text-blue-600" />
                  )}
                  <span className="hidden lg:inline text-xs font-semibold text-slate-800 max-w-[100px] truncate">
                    {firebaseUser.displayName || account.displayName}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  title={t('logoutBtn')}
                  aria-label={t('logoutBtn')}
                  className="hidden sm:inline-flex min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5 text-slate-600" />
                  <span className="hidden xl:inline">{t('logoutBtn')}</span>
                </button>
              </div>
            )}

            {!isInstalled && isInstallable ? (
              <button
                type="button"
                onClick={() => void install()}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                {t('installApp')}
              </button>
            ) : isTradingUnlocked ? (
              <button
                type="button"
                onClick={() => navigateTo('portfolio')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors"
              >
                {formatInr(account.virtualBalanceInr, 0)}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigateTo(firebaseUser ? 'portfolio' : 'login')}
                className="hidden sm:inline-flex min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Lock className="w-3.5 h-3.5 text-amber-300" />
                <span>{firebaseUser ? t('verifyEmailTitle') : t('navPortfolio')}</span>
              </button>
            )}
          </div>
        </div>
      </header>
      )}

      {/* Live Scrolling Market Ticker Tape — hidden inside standalone market apps */}
      {!isAuthScreenActive && !activeStandaloneMarket && <LiveTickerStrip onSelectAsset={openAssetDetails} />}

      {/* Main Content Canvas */}
      <main
        className={
          activeStandaloneMarket
            ? 'flex-1 w-full flex flex-col'
            : 'flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10'
        }
      >
        <Suspense
          fallback={
            <div className="p-10 text-center text-xs font-semibold text-slate-500">
              Loading…
            </div>
          }
        >
        {selectedAsset ? (
          <AssetDetailsPage
            initialAsset={selectedAsset}
            onBack={closeAssetDetails}
          />
        ) : (
          <>
            {screen === 'home' && (
              <HomeDashboard
                onNavigate={navigateTo}
                onSelectAsset={openAssetDetails}
              />
            )}
            {screen === 'india' && (
              <IndiaMarket
                onBack={() => navigateTo('home')}
                onSelectAsset={openAssetDetails}
                onOpenAuth={() => navigateTo('login')}
                onSwitchMarket={(m) => navigateTo(m)}
                onOpenGlobalSettings={() => navigateTo('settings')}
              />
            )}
            {screen === 'us' && (
              <UsMarket
                onBack={() => navigateTo('home')}
                onSelectAsset={openAssetDetails}
                onOpenAuth={() => navigateTo('login')}
                onSwitchMarket={(m) => navigateTo(m)}
                onOpenGlobalSettings={() => navigateTo('settings')}
              />
            )}
            {screen === 'bitcoin' && (
              <BitcoinMarket
                onBack={() => navigateTo('home')}
                onSelectAsset={openAssetDetails}
                onOpenAuth={() => navigateTo('login')}
                onSwitchMarket={(m) => navigateTo(m)}
                onOpenGlobalSettings={() => navigateTo('settings')}
              />
            )}
            {screen === 'crypto' && (
              <CryptoMarket
                onBack={() => navigateTo('home')}
                onSelectAsset={openAssetDetails}
                onOpenAuth={() => navigateTo('login')}
                onSwitchMarket={(m) => navigateTo(m)}
                onOpenGlobalSettings={() => navigateTo('settings')}
              />
            )}
            {screen === 'forex' && (
              <ForexMarket
                onBack={() => navigateTo('home')}
                onSelectAsset={openAssetDetails}
                onOpenAuth={() => navigateTo('login')}
                onSwitchMarket={(m) => navigateTo(m)}
                onOpenGlobalSettings={() => navigateTo('settings')}
              />
            )}
            {screen === 'portfolio' && (
              <PortfolioScreen
                onNavigate={navigateTo}
                onSelectAsset={openAssetDetails}
                onOpenAuthModal={(m) => navigateTo(m)}
              />
            )}
            {screen === 'watchlist' && (
              <WatchlistScreen
                onNavigate={navigateTo}
                onSelectAsset={openAssetDetails}
              />
            )}
            {screen === 'settings' && (
              <ProfileSettingsScreen
                onOpenAuthModal={(m) => {
                  if (m === 'register') navigateTo('register');
                  else if (m === 'login' || !m) navigateTo('login');
                  else setAuthModalMode(m);
                }}
              />
            )}
            {(screen === 'login' || screen === 'register') && (
              <AuthPage
                initialMode={screen}
                onSwitchMode={(nextMode) => setScreen(nextMode)}
                onComplete={() => navigateTo('home')}
                onContinueGuest={() => navigateTo('home')}
              />
            )}
          </>
        )}
        </Suspense>

        {!isAuthScreenActive && <AdBannerSlot placement="app_bottom" className="mt-6" />}
      </main>

      {/* Quiet Educational Footer on Desktop — launcher only */}
      {!activeStandaloneMarket && (
      <footer className="hidden md:block border-t border-slate-200 bg-slate-50 py-5">
        <div className="max-w-7xl mx-auto px-6 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>{t('footerDisclaimer')}</span>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => navigateTo('settings')} className="hover:text-slate-800">
              {t('aboutPrivacy')}
            </button>
            <button type="button" onClick={() => navigateTo('settings')} className="hover:text-slate-800">
              {t('disclaimer')}
            </button>
          </div>
        </div>
      </footer>
      )}

      {/* Mobile Fixed Bottom Navigation Bar — launcher only (each market app renders its own!) */}
      {!activeStandaloneMarket && (
      <nav
        aria-label="Mobile Primary Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          <button
            type="button"
            onClick={() => navigateTo('home')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
              screen === 'home' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="truncate max-w-[70px]">{t('navHome')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo(lastMarket)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
              isMarketScreen ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <LineChart className="w-5 h-5" />
            <span className="truncate max-w-[70px]">{t('navMarkets')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('portfolio')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
              screen === 'portfolio' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <Briefcase className="w-5 h-5" />
            <span className="truncate max-w-[70px]">{t('navPortfolio')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('watchlist')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
              screen === 'watchlist' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <Star className="w-5 h-5" />
            <span className="truncate max-w-[70px]">{t('navWatchlist')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('settings')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
              screen === 'settings' ? 'text-blue-700' : 'text-slate-500'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="truncate max-w-[70px]">{t('navProfile')}</span>
          </button>
        </div>
      </nav>
      )}

      {/* Customer-controlled AI Signal Alert Banner (unmounted when OFF) */}
      <AiSignalsAlertBanner />
      {/* Customer-controlled Pro Suite Alert Banner, Controls Drawer & Alerts Modal */}
      <ProAlertsBanner />
      <ProSuiteDrawer />
      <ProAlertsModal />

      {/* Auto SL / TP Trigger Notification Toast */}
      {lastTriggerNotice && (
        <div className="fixed bottom-20 md:bottom-4 end-4 z-50 max-w-sm flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-600 px-3.5 py-2.5 text-xs font-semibold text-white shadow-xl">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="flex-1">{lastTriggerNotice.message}</span>
          <button
            type="button"
            onClick={dismissTriggerNotice}
            aria-label={t('close')}
            className="opacity-80 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Offline Status Toast */}
      {!isOnline && (
        <div className="fixed bottom-20 md:bottom-4 start-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
          <WifiOff className="w-4 h-4" />
          <span>{t('offlineToast')}</span>
        </div>
      )}

      {/* Auth Login / Registration / Reset Modal */}
      {authModalMode && (
        <Suspense fallback={null}>
          <AuthModal
            initialMode={authModalMode}
            onClose={() => setAuthModalMode(null)}
          />
        </Suspense>
      )}
      {/* Native-style brief launch splash when entering or switching between the 5 standalone apps */}
      {splashMarket && (
        <MarketAppSplash marketId={splashMarket} onDone={dismissSplash} />
      )}
      {/* Optional local 4-digit PIN app lock screen */}
      {isAppLocked && lockConfig?.enabled && (
        <AppLockScreen config={lockConfig} onUnlock={() => setIsAppLocked(false)} />
      )}
      {/* First-time user onboarding guide (also reopenable from Settings) */}
      {showOnboarding && !isAppLocked && (
        <OnboardingGuideModal onClose={() => setShowOnboarding(false)} />
      )}
      {/* Pro Trading Tools Hub (Screener, GTT/OCO/Basket, Option Greeks & Payoff) */}
      {proToolsTab && (
        <Suspense fallback={null}>
          <ProToolsHubModal
            initialTab={proToolsTab}
            onSelectAsset={openAssetDetails}
            onClose={() => setProToolsTab(null)}
          />
        </Suspense>
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <TradingProvider>
          <AiSignalsProvider>
            <ProSuiteProvider>
              <AdMobProvider>
                <AppShell />
              </AdMobProvider>
            </ProSuiteProvider>
          </AiSignalsProvider>
        </TradingProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}

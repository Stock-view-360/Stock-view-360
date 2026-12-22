import type { ChartTimeframe, MarketId } from '../types/market.ts';

export type MarketVisualMode = 'light' | 'dark';

export interface MarketAppTheme {
  id: MarketId;
  appTitle: string;
  shortBrand: string;
  tagline: string;
  sessionLabel: string;
  timezone: 'IST' | 'ET' | 'UTC';
  timeZoneIana: string;
  currencyDefault: 'INR' | 'USD';
  /** Authentic native look of this standalone app (NOT overridden by global dark toggle) */
  visualMode: MarketVisualMode;
  /** Primary page canvas background */
  canvasBg: string;
  /** Card / panel surface */
  surfaceBg: string;
  /** Hairline border */
  borderClass: string;
  /** Main body text */
  textPrimary: string;
  /** Secondary muted text */
  textMuted: string;
  /** Brand standalone app top bar */
  topBarBg: string;
  /** Bottom mobile tab bar */
  bottomBarBg: string;
  /** Brand gradient hero banner (used on Home launcher card) */
  heroBg: string;
  /** Icon badge inside launcher card & standalone header */
  iconBg: string;
  /** Launcher card hover border */
  cardHover: string;
  /** Home launcher CTA */
  launcherCta: string;
  /** Active inner nav tab */
  activeTab: string;
  /** Inactive tab hover */
  inactiveTab: string;
  /** Subtle accent text */
  accentText: string;
  /** Primary accent solid button */
  primaryBtn: string;
  /** KPI strip border */
  kpiBorder: string;
  /** Bull / Buy button color */
  buyBtn: string;
  /** Bear / Sell button color */
  sellBtn: string;
  /** Hex swatch for charts/inline indicators */
  accentHex: string;
  /** Secondary highlight copy */
  highlights: string[];
  /** Launcher accent stripe */
  topStripe: string;
  /** Custom 5-tab labels tailored to THIS real-world app */
  tabLabels: {
    overview: string;
    chart: string;
    watchlist: string;
    positions: string;
    history: string;
    settings: string;
  };
}

export const MARKET_APP_THEMES: Record<MarketId, MarketAppTheme> = {
  // 1. INDIAN MARKET — Zerodha Kite / Groww inspired: crisp clean daylight light theme, Kite Blue + Emerald + Saffron
  india: {
    id: 'india',
    appTitle: 'Indian Market App',
    shortBrand: 'KiteIndia · NSE/BSE',
    tagline: 'NIFTY 50 · SENSEX · NSE & BSE Equities',
    sessionLabel: '9:15 AM – 3:30 PM IST',
    timezone: 'IST',
    timeZoneIana: 'Asia/Kolkata',
    currencyDefault: 'INR',
    visualMode: 'light',
    canvasBg: 'bg-[#F4F6F9] text-[#1E293B]',
    surfaceBg: 'bg-white',
    borderClass: 'border-[#E2E8F0]',
    textPrimary: 'text-[#0F172A]',
    textMuted: 'text-[#64748B]',
    topBarBg: 'bg-white/95 border-[#E2E8F0] text-[#0F172A]',
    bottomBarBg: 'bg-white/95 border-[#E2E8F0] text-[#64748B]',
    heroBg: 'bg-gradient-to-br from-[#065F46] via-[#0F766E] to-[#C2410C]',
    iconBg: 'bg-gradient-to-br from-[#00B386] to-[#387ED1] text-white shadow-sm',
    cardHover: 'hover:border-[#00B386]',
    launcherCta: 'bg-gradient-to-r from-[#00B386] to-[#387ED1] text-white',
    activeTab: 'bg-[#387ED1] text-white shadow-xs',
    inactiveTab: 'text-[#475569] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]',
    accentText: 'text-[#00B386]',
    primaryBtn: 'bg-[#387ED1] hover:bg-[#2B6CB0] text-white',
    kpiBorder: 'border-[#E2E8F0]',
    buyBtn: 'bg-[#387ED1] hover:bg-[#2B6CB0] text-white',
    sellBtn: 'bg-[#EB5B3C] hover:bg-[#D94A2B] text-white',
    accentHex: '#00B386',
    highlights: ['NIFTY 50 & SENSEX', 'NSE / BSE Live', 'Kite-Style B/S Desk'],
    topStripe: 'from-[#FF9933] via-[#00B386] to-[#387ED1]',
    tabLabels: {
      overview: 'Watch',
      chart: 'Chart',
      watchlist: 'Saved',
      positions: 'Orders',
      history: 'Trades',
      settings: 'Setup',
    },
  },

  // 2. US MARKET — Webull / Interactive Brokers inspired: midnight navy, electric cobalt blue & crisp lime
  us: {
    id: 'us',
    appTitle: 'US Market App',
    shortBrand: 'WallSt Pro · NYSE',
    tagline: 'NASDAQ · S&P 500 · DOW JONES · US Equities',
    sessionLabel: '9:30 AM – 4:00 PM ET',
    timezone: 'ET',
    timeZoneIana: 'America/New_York',
    currencyDefault: 'USD',
    visualMode: 'dark',
    canvasBg: 'bg-[#070E1A] text-[#E2E8F0]',
    surfaceBg: 'bg-[#0E182B]',
    borderClass: 'border-[#1E3252]',
    textPrimary: 'text-[#F8FAFC]',
    textMuted: 'text-[#8BA3C7]',
    topBarBg: 'bg-[#091224]/95 border-[#1E3252] text-[#F8FAFC]',
    bottomBarBg: 'bg-[#091224]/95 border-[#1E3252] text-[#8BA3C7]',
    heroBg: 'bg-gradient-to-br from-[#070E1A] via-[#1E3A8A] to-[#2563EB]',
    iconBg: 'bg-gradient-to-br from-[#2563EB] to-[#4F46E5] text-white shadow-sm',
    cardHover: 'hover:border-[#3B82F6]',
    launcherCta: 'bg-gradient-to-r from-[#2563EB] to-[#4F46E5] text-white',
    activeTab: 'bg-[#2563EB] text-white shadow-xs',
    inactiveTab: 'text-[#94A3B8] hover:bg-[#162544] hover:text-white',
    accentText: 'text-[#60A5FA]',
    primaryBtn: 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white',
    kpiBorder: 'border-[#1E3252]',
    buyBtn: 'bg-[#16A34A] hover:bg-[#15803D] text-white',
    sellBtn: 'bg-[#DC2626] hover:bg-[#B91C1C] text-white',
    accentHex: '#3B82F6',
    highlights: ['NASDAQ / S&P / DOW', 'NYSE & Big Tech', 'USD Wall St Terminal'],
    topStripe: 'from-[#2563EB] via-[#38BDF8] to-[#6366F1]',
    tabLabels: {
      overview: 'Markets',
      chart: 'Chart',
      watchlist: 'Watch',
      positions: 'Positions',
      history: 'Orders',
      settings: 'Desk',
    },
  },

  // 3. BITCOIN — Sovereign Bitcoin Terminal (Strike / River / TradingView Amber-Black): pure matte black & #F7931A orange
  bitcoin: {
    id: 'bitcoin',
    appTitle: 'Bitcoin App',
    shortBrand: 'BTC Vault · 24/7',
    tagline: 'Dedicated BTC/USD & BTC/INR Sovereign Terminal',
    sessionLabel: '24/7 Live Spot',
    timezone: 'UTC',
    timeZoneIana: 'UTC',
    currencyDefault: 'USD',
    visualMode: 'dark',
    canvasBg: 'bg-[#070709] text-[#F4F4F5]',
    surfaceBg: 'bg-[#111114]',
    borderClass: 'border-[#27272A]',
    textPrimary: 'text-[#FAFAFA]',
    textMuted: 'text-[#A1A1AA]',
    topBarBg: 'bg-[#09090B]/95 border-[#27272A] text-[#FAFAFA]',
    bottomBarBg: 'bg-[#09090B]/95 border-[#27272A] text-[#A1A1AA]',
    heroBg: 'bg-gradient-to-br from-[#09090B] via-[#451A03] to-[#D97706]',
    iconBg: 'bg-gradient-to-br from-[#F7931A] to-[#EA580C] text-white shadow-sm',
    cardHover: 'hover:border-[#F7931A]',
    launcherCta: 'bg-gradient-to-r from-[#F7931A] to-[#D97706] text-[#09090B]',
    activeTab: 'bg-[#F7931A] text-[#09090B] shadow-xs',
    inactiveTab: 'text-[#A1A1AA] hover:bg-[#1C1C21] hover:text-[#FBBF24]',
    accentText: 'text-[#F7931A]',
    primaryBtn: 'bg-[#F7931A] hover:bg-[#E07F0E] text-[#09090B]',
    kpiBorder: 'border-[#3F2A12]',
    buyBtn: 'bg-[#10B981] hover:bg-[#059669] text-white',
    sellBtn: 'bg-[#EF4444] hover:bg-[#DC2626] text-white',
    accentHex: '#F7931A',
    highlights: ['BTC/USD & BTC/INR', '21M Supply Desk', 'Dedicated Full Chart'],
    topStripe: 'from-[#F7931A] via-[#FBBF24] to-[#B45309]',
    tabLabels: {
      overview: 'BTC Spot',
      chart: 'Chart',
      watchlist: 'Alerts',
      positions: 'Positions',
      history: 'Ledger',
      settings: 'Vault',
    },
  },

  // 4. CRYPTO EXCHANGE — Binance / Bybit inspired: carbon charcoal #0B0E11 + exchange gold #F0B90B + #0ECB81/#F6465D
  crypto: {
    id: 'crypto',
    appTitle: 'Crypto App',
    shortBrand: 'CryptoX Exchange',
    tagline: 'ETH · SOL · BNB · XRP · Altcoin Exchange (No BTC)',
    sessionLabel: '24/7 Live Exchange',
    timezone: 'UTC',
    timeZoneIana: 'UTC',
    currencyDefault: 'USD',
    visualMode: 'dark',
    canvasBg: 'bg-[#0B0E11] text-[#EAECEF]',
    surfaceBg: 'bg-[#161A1E]',
    borderClass: 'border-[#2B3139]',
    textPrimary: 'text-[#EAECEF]',
    textMuted: 'text-[#848E9C]',
    topBarBg: 'bg-[#0B0E11]/95 border-[#2B3139] text-[#EAECEF]',
    bottomBarBg: 'bg-[#0B0E11]/95 border-[#2B3139] text-[#848E9C]',
    heroBg: 'bg-gradient-to-br from-[#0B0E11] via-[#1E2329] to-[#856404]',
    iconBg: 'bg-gradient-to-br from-[#F0B90B] to-[#C99400] text-[#0B0E11] shadow-sm',
    cardHover: 'hover:border-[#F0B90B]',
    launcherCta: 'bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11]',
    activeTab: 'bg-[#F0B90B] text-[#0B0E11] shadow-xs',
    inactiveTab: 'text-[#848E9C] hover:bg-[#1E2329] hover:text-[#EAECEF]',
    accentText: 'text-[#F0B90B]',
    primaryBtn: 'bg-[#F0B90B] hover:bg-[#FCD535] text-[#0B0E11]',
    kpiBorder: 'border-[#2B3139]',
    buyBtn: 'bg-[#0ECB81] hover:bg-[#0BB574] text-[#0B0E11]',
    sellBtn: 'bg-[#F6465D] hover:bg-[#E0364D] text-white',
    accentHex: '#F0B90B',
    highlights: ['20+ Altcoin Charts', 'Binance-Style Board', 'No BTC Duplicate'],
    topStripe: 'from-[#F0B90B] via-[#0ECB81] to-[#1E2329]',
    tabLabels: {
      overview: 'Exchange',
      chart: 'Trade',
      watchlist: 'Favs',
      positions: 'Positions',
      history: 'Orders',
      settings: 'Config',
    },
  },

  // 5. FOREX DESK — MetaTrader 5 / Interbank FX inspired: steel slate #0B1320 + interbank cyan #06B6D4 + emerald #10B981
  forex: {
    id: 'forex',
    appTitle: 'Forex App',
    shortBrand: 'FX Prime · MT5 Desk',
    tagline: 'EUR/USD · GBP/USD · USD/JPY · USD/INR Interbank FX',
    sessionLabel: '24/5 Global FX',
    timezone: 'UTC',
    timeZoneIana: 'UTC',
    currencyDefault: 'USD',
    visualMode: 'dark',
    canvasBg: 'bg-[#0B1320] text-[#E2E8F0]',
    surfaceBg: 'bg-[#121D30]',
    borderClass: 'border-[#1E3A4C]',
    textPrimary: 'text-[#F1F5F9]',
    textMuted: 'text-[#7DA2B8]',
    topBarBg: 'bg-[#09101C]/95 border-[#1E3A4C] text-[#F1F5F9]',
    bottomBarBg: 'bg-[#09101C]/95 border-[#1E3A4C] text-[#7DA2B8]',
    heroBg: 'bg-gradient-to-br from-[#06202B] via-[#0E7490] to-[#065F46]',
    iconBg: 'bg-gradient-to-br from-[#06B6D4] to-[#059669] text-white shadow-sm',
    cardHover: 'hover:border-[#06B6D4]',
    launcherCta: 'bg-gradient-to-r from-[#06B6D4] to-[#059669] text-white',
    activeTab: 'bg-[#06B6D4] text-[#061822] shadow-xs',
    inactiveTab: 'text-[#7DA2B8] hover:bg-[#172840] hover:text-[#67E8F9]',
    accentText: 'text-[#22D3EE]',
    primaryBtn: 'bg-[#06B6D4] hover:bg-[#0891B2] text-[#061822]',
    kpiBorder: 'border-[#1E3A4C]',
    buyBtn: 'bg-[#0EA5E9] hover:bg-[#0284C7] text-white',
    sellBtn: 'bg-[#F43F5E] hover:bg-[#E11D48] text-white',
    accentHex: '#06B6D4',
    highlights: ['Bid/Ask Spread Grid', 'Global FX Sessions', '24/5 Pip Charts'],
    topStripe: 'from-[#06B6D4] via-[#10B981] to-[#1E3A4C]',
    tabLabels: {
      overview: 'Quotes',
      chart: 'Chart',
      watchlist: 'Pairs',
      positions: 'Trade',
      history: 'History',
      settings: 'Setup',
    },
  },
};

export interface MarketAppPrefs {
  defaultTimeframe: ChartTimeframe;
  displayCurrency: 'INR' | 'USD';
  showMA: boolean;
  showVolume: boolean;
  showRSI: boolean;
  showMACD: boolean;
  quickOrderPresetInr: number;
}

export function getDefaultMarketPrefs(marketId: MarketId): MarketAppPrefs {
  return {
    defaultTimeframe: marketId === 'bitcoin' || marketId === 'crypto' ? '15m' : marketId === 'forex' ? '1h' : '1D',
    displayCurrency: MARKET_APP_THEMES[marketId].currencyDefault,
    showMA: true,
    showVolume: true,
    showRSI: marketId === 'bitcoin' || marketId === 'crypto',
    showMACD: false,
    quickOrderPresetInr: marketId === 'india' ? 10000 : 25000,
  };
}

export function loadMarketPrefs(marketId: MarketId): MarketAppPrefs {
  const fallback = getDefaultMarketPrefs(marketId);
  try {
    const raw = localStorage.getItem(`sv360_app_prefs_${marketId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MarketAppPrefs>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

export function saveMarketPrefs(marketId: MarketId, prefs: MarketAppPrefs): void {
  try {
    localStorage.setItem(`sv360_app_prefs_${marketId}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function formatMarketLiveClock(nowMs: number, timeZoneIana: string, tzLabel: string): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZoneIana,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(nowMs));
    return `${formatted} ${tzLabel}`;
  } catch {
    return `${new Date(nowMs).toISOString().slice(11, 19)} UTC`;
  }
}

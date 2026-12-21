import type { ChartTimeframe, MarketId } from '../types/market.ts';

export interface MarketAppTheme {
  id: MarketId;
  appTitle: string;
  shortBrand: string;
  tagline: string;
  sessionLabel: string;
  timezone: 'IST' | 'ET' | 'UTC';
  timeZoneIana: string;
  currencyDefault: 'INR' | 'USD';
  /** Brand gradient hero banner */
  heroBg: string;
  /** Icon badge inside launcher card */
  iconBg: string;
  /** Launcher card hover border & CTA bar */
  cardHover: string;
  launcherCta: string;
  /** Active inner nav tab */
  activeTab: string;
  /** Subtle accent text */
  accentText: string;
  /** Primary accent solid button */
  primaryBtn: string;
  /** KPI strip top accent ring */
  kpiBorder: string;
  /** Hex swatch for charts/inline indicators */
  accentHex: string;
  /** Secondary highlight badge copy */
  highlights: string[];
  /** Custom launcher accent bar gradient */
  topStripe: string;
}

export const MARKET_APP_THEMES: Record<MarketId, MarketAppTheme> = {
  india: {
    id: 'india',
    appTitle: 'Indian Market App',
    shortBrand: 'SV360 India',
    tagline: 'NSE · BSE · NIFTY 50 · SENSEX · Equities Desk',
    sessionLabel: '9:15 AM – 3:30 PM IST',
    timezone: 'IST',
    timeZoneIana: 'Asia/Kolkata',
    currencyDefault: 'INR',
    heroBg: 'bg-gradient-to-br from-[#064e3b] via-[#0f766e] to-[#c2410c]',
    iconBg: 'bg-gradient-to-br from-orange-500 to-emerald-600 text-white shadow-sm',
    cardHover: 'hover:border-orange-400/80',
    launcherCta: 'bg-gradient-to-r from-[#0f766e] to-[#ea580c] text-white',
    activeTab: 'bg-[#0f766e] text-white shadow-xs',
    accentText: 'text-[#0f766e]',
    primaryBtn: 'bg-[#0f766e] hover:bg-[#115e59] text-white',
    kpiBorder: 'border-emerald-200/80',
    accentHex: '#0f766e',
    highlights: ['NIFTY 50 & SENSEX', 'NSE / BSE Live', 'Groww SIP & Option Chain'],
    topStripe: 'from-orange-500 via-amber-400 to-emerald-600',
  },
  us: {
    id: 'us',
    appTitle: 'US Market App',
    shortBrand: 'SV360 Wall St',
    tagline: 'NASDAQ · S&P 500 · DOW JONES · NYSE Equities',
    sessionLabel: '9:30 AM – 4:00 PM ET',
    timezone: 'ET',
    timeZoneIana: 'America/New_York',
    currencyDefault: 'USD',
    heroBg: 'bg-gradient-to-br from-[#0f172a] via-[#1d4ed8] to-[#3730a3]',
    iconBg: 'bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-sm',
    cardHover: 'hover:border-blue-400/80',
    launcherCta: 'bg-gradient-to-r from-[#1d4ed8] to-[#4338ca] text-white',
    activeTab: 'bg-[#1d4ed8] text-white shadow-xs',
    accentText: 'text-[#1d4ed8]',
    primaryBtn: 'bg-[#1d4ed8] hover:bg-[#1e40af] text-white',
    kpiBorder: 'border-blue-200/80',
    accentHex: '#1d4ed8',
    highlights: ['NASDAQ / S&P / DOW', 'NYSE & Tech Giants', 'Live USD Charts'],
    topStripe: 'from-blue-600 via-sky-400 to-indigo-600',
  },
  bitcoin: {
    id: 'bitcoin',
    appTitle: 'Bitcoin App',
    shortBrand: 'SV360 BTC Vault',
    tagline: 'BTC/USD · BTC/INR · 24/7 Sovereign Terminal',
    sessionLabel: '24/7 Live Spot',
    timezone: 'UTC',
    timeZoneIana: 'UTC',
    currencyDefault: 'USD',
    heroBg: 'bg-gradient-to-br from-[#18181b] via-[#7c2d12] to-[#d97706]',
    iconBg: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm',
    cardHover: 'hover:border-amber-400/80',
    launcherCta: 'bg-gradient-to-r from-[#b45309] to-[#ea580c] text-white',
    activeTab: 'bg-[#d97706] text-white shadow-xs',
    accentText: 'text-[#d97706]',
    primaryBtn: 'bg-[#d97706] hover:bg-[#b45309] text-white',
    kpiBorder: 'border-amber-200/80',
    accentHex: '#f59e0b',
    highlights: ['BTC/INR & BTC/USD', '21M Supply Terminal', 'Delta Order Book & Leverage'],
    topStripe: 'from-amber-400 via-orange-500 to-yellow-600',
  },
  crypto: {
    id: 'crypto',
    appTitle: 'Crypto App',
    shortBrand: 'SV360 CryptoX',
    tagline: 'ETH · SOL · XRP · BNB · 24/7 Altcoin Exchange',
    sessionLabel: '24/7 Live Exchange',
    timezone: 'UTC',
    timeZoneIana: 'UTC',
    currencyDefault: 'USD',
    heroBg: 'bg-gradient-to-br from-[#083344] via-[#0e7490] to-[#0f766e]',
    iconBg: 'bg-gradient-to-br from-cyan-500 to-teal-600 text-white shadow-sm',
    cardHover: 'hover:border-cyan-400/80',
    launcherCta: 'bg-gradient-to-r from-[#0891b2] to-[#0d9488] text-white',
    activeTab: 'bg-[#0891b2] text-white shadow-xs',
    accentText: 'text-[#0891b2]',
    primaryBtn: 'bg-[#0891b2] hover:bg-[#0e7490] text-white',
    kpiBorder: 'border-cyan-200/80',
    accentHex: '#06b6d4',
    highlights: ['20+ Altcoin Charts', 'No BTC Clutter', 'Live WS & Futures Calc'],
    topStripe: 'from-cyan-400 via-teal-400 to-sky-600',
  },
  forex: {
    id: 'forex',
    appTitle: 'Forex App',
    shortBrand: 'SV360 FX Desk',
    tagline: 'EUR/USD · USD/INR · GBP/USD · Interbank FX',
    sessionLabel: '24/5 Global FX',
    timezone: 'UTC',
    timeZoneIana: 'UTC',
    currencyDefault: 'USD',
    heroBg: 'bg-gradient-to-br from-[#052e16] via-[#065f46] to-[#1e293b]',
    iconBg: 'bg-gradient-to-br from-emerald-500 to-slate-700 text-white shadow-sm',
    cardHover: 'hover:border-emerald-400/80',
    launcherCta: 'bg-gradient-to-r from-[#059669] to-[#0f766e] text-white',
    activeTab: 'bg-[#059669] text-white shadow-xs',
    accentText: 'text-[#059669]',
    primaryBtn: 'bg-[#059669] hover:bg-[#047857] text-white',
    kpiBorder: 'border-emerald-200/80',
    accentHex: '#10b981',
    highlights: ['Major & INR Pairs', 'ECB Reference Feed', '24/5 Pip Charts'],
    topStripe: 'from-emerald-400 via-green-600 to-slate-600',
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

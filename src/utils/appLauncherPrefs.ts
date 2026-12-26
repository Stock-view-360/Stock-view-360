import type { MarketId } from '../types/market.ts';

export type StartupAppTarget = 'home' | MarketId;

const DEFAULT_APP_KEY = 'sv360_default_app';
const LAST_MARKET_KEY = 'sv360_last_market';
const VALID_MARKETS: readonly MarketId[] = ['india', 'us', 'bitcoin', 'crypto', 'forex'];

export const MARKET_STATUS_BAR_COLOR: Record<MarketId, string> = {
  india: '#ffffff',
  us: '#091224',
  bitcoin: '#09090b',
  crypto: '#0b0e11',
  forex: '#09101c',
};

export const MARKET_SPLASH_BG: Record<MarketId, string> = {
  india: 'linear-gradient(155deg, #f8fafc 0%, #e6f7f2 52%, #e0edff 100%)',
  us: 'linear-gradient(155deg, #050a14 0%, #0f1e3d 55%, #172554 100%)',
  bitcoin: 'linear-gradient(155deg, #050507 0%, #1c1108 55%, #3b1c06 100%)',
  crypto: 'linear-gradient(155deg, #0b0e11 0%, #181c22 55%, #2b2307 100%)',
  forex: 'linear-gradient(155deg, #060d18 0%, #0b2233 55%, #07332e 100%)',
};

export function isMarketId(value: string | null | undefined): value is MarketId {
  return typeof value === 'string' && (VALID_MARKETS as readonly string[]).includes(value);
}

export function getSavedDefaultApp(): StartupAppTarget {
  try {
    const raw = localStorage.getItem(DEFAULT_APP_KEY);
    if (isMarketId(raw)) return raw;
    return 'home';
  } catch {
    return 'home';
  }
}

export function setSavedDefaultApp(target: StartupAppTarget): void {
  try {
    localStorage.setItem(DEFAULT_APP_KEY, target);
    window.dispatchEvent(new CustomEvent('sv360:default-app-changed', { detail: target }));
  } catch {
    // Ignore storage failures
  }
}

export function getSavedLastMarket(): MarketId {
  try {
    const raw = localStorage.getItem(LAST_MARKET_KEY);
    if (isMarketId(raw)) return raw;
    return 'india';
  } catch {
    return 'india';
  }
}

export function setSavedLastMarket(market: MarketId): void {
  try {
    localStorage.setItem(LAST_MARKET_KEY, market);
  } catch {
    // Ignore storage failures
  }
}

export const DEFAULT_DOCUMENT_TITLE = 'Stock View 360 — Virtual Demo Trading Simulator';
export const DEFAULT_THEME_COLOR = '#ffffff';

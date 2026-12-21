import type { MarketAsset, MarketId, MarketIndex, QuoteStatus } from '../types/market.ts';
import type { TranslationKey } from '../i18n/index.ts';

export const INITIAL_VIRTUAL_BALANCE_INR = 1_000_000;

function safeNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function formatInr(value: number, maximumFractionDigits = 2): string {
  const safe = safeNumber(value, 0);
  const abs = Math.abs(safe);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: maximumFractionDigits === 0 ? 0 : 2,
    maximumFractionDigits,
  }).format(abs);
  return `${safe < 0 ? '-' : ''}₹${formatted}`;
}

export function formatUsd(value: number): string {
  const safe = safeNumber(value, 0);
  const abs = Math.abs(safe);
  const decimals = abs < 1 ? 4 : abs < 10 ? 3 : 2;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs);
  return `${safe < 0 ? '-' : ''}$${formatted}`;
}

export function formatFxPrice(symbol: string, value: number): string {
  const safe = safeNumber(value, 0);
  const sym = typeof symbol === 'string' ? symbol : '';
  const decimals = sym.includes('JPY') || sym.includes('INR') ? 2 : 4;
  return safe.toFixed(decimals);
}

export function formatNativeAssetPrice(asset?: Partial<Pick<MarketAsset, 'market' | 'nativeCurrency' | 'symbol' | 'priceNative'>> | null): string {
  if (!asset) return formatInr(0);
  const price = safeNumber(asset.priceNative, 0);
  if (asset.nativeCurrency === 'INR') {
    return formatInr(price);
  }
  if (asset.nativeCurrency === 'FX') {
    return formatFxPrice(asset.symbol || '', price);
  }
  return formatUsd(price);
}

export function formatSignedPercent(pct: number): string {
  const safe = safeNumber(pct, 0);
  const sign = safe > 0 ? '+' : '';
  return `${sign}${safe.toFixed(2)}%`;
}

export function formatSignedInr(value: number): string {
  const safe = safeNumber(value, 0);
  const sign = safe > 0 ? '+' : '';
  return `${sign}${formatInr(safe)}`;
}

export function formatQuoteTimestamp(iso?: string): string {
  if (!iso) return 'Pending';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Pending';
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  if (sameDay) {
    return d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getQuoteStatusLabel(status?: QuoteStatus, dataSource?: 'live' | 'demo'): {
  label: string;
  toneClass: string;
} {
  const resolved: QuoteStatus = status || (dataSource === 'live' ? 'live' : 'demo');
  switch (resolved) {
    case 'live':
      return { label: 'LIVE', toneClass: 'text-emerald-700' };
    case 'delayed':
      return { label: 'DELAYED', toneClass: 'text-amber-700' };
    case 'closed':
      return { label: 'MARKET CLOSED', toneClass: 'text-slate-600' };
    case 'demo':
    default:
      return { label: 'DEMO DATA', toneClass: 'text-blue-700' };
  }
}

export function indexToSimulatedAsset(idx: MarketIndex, usdInrRate = 84.85): MarketAsset {
  const mkt: MarketId = idx.market || 'india';
  const curr: 'INR' | 'USD' = idx.nativeCurrency || (mkt === 'us' ? 'USD' : 'INR');
  const assetId = idx.assetId || `${mkt}_INDEX_${idx.symbol.replace(/[^a-zA-Z0-9]/g, '_')}`;
  const priceInr = curr === 'USD' ? Number((idx.value * usdInrRate).toFixed(2)) : idx.value;
  return {
    assetId,
    symbol: idx.symbol,
    name: `${idx.name}`,
    market: mkt,
    exchange: `${idx.exchange} Index`,
    sectorOrCategory: 'Index',
    nativeCurrency: curr,
    priceNative: idx.value,
    priceUsd: curr === 'USD' ? idx.value : undefined,
    priceInr,
    changeValue: idx.pointsChange,
    changePercent: idx.changePercent,
    dayHigh: idx.dayHigh,
    dayLow: idx.dayLow,
    prevClose: idx.prevClose,
    volumeLabel: 'Index Benchmark',
    marketCapLabel: `${idx.exchange} Benchmark`,
    lotOrUnitLabel: 'Index Units (Simulated)',
    quotePending: false,
    dataSource: idx.dataSource,
    quoteStatus: idx.quoteStatus || (idx.dataSource === 'live' ? 'closed' : 'demo'),
    lastUpdated: idx.lastUpdated,
    providerLabel: idx.providerLabel,
    isSimulatedIndex: true,
  };
}

export function getMarketDisplayName(market: MarketId): string {
  switch (market) {
    case 'india':
      return 'Indian Stocks';
    case 'us':
      return 'US Stocks';
    case 'forex':
      return 'Forex';
    case 'bitcoin':
      return 'Bitcoin';
    case 'crypto':
      return 'Crypto';
  }
}

export function translateMarketName(
  t: (key: TranslationKey) => string,
  market: MarketId
): string {
  switch (market) {
    case 'india':
      return t('marketIndiaShort');
    case 'us':
      return t('marketUsShort');
    case 'forex':
      return t('marketForexShort');
    case 'bitcoin':
      return t('marketBitcoinShort');
    case 'crypto':
      return t('marketCryptoShort');
  }
}

export function translateQuoteStatus(
  t: (key: TranslationKey) => string,
  status?: QuoteStatus,
  dataSource?: 'live' | 'demo'
): { label: string; toneClass: string } {
  const base = getQuoteStatusLabel(status, dataSource);
  const resolved: QuoteStatus = status || (dataSource === 'live' ? 'live' : 'demo');
  switch (resolved) {
    case 'live':
      return { ...base, label: t('statusLive') };
    case 'delayed':
      return { ...base, label: t('statusDelayed') };
    case 'closed':
      return { ...base, label: t('statusClosed') };
    case 'demo':
    default:
      return { ...base, label: t('statusDemo') };
  }
}

export function sanitizeFirestoreId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
}

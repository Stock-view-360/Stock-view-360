import {
  DEFAULT_USD_INR_RATE,
  DEMO_BITCOIN,
  DEMO_CRYPTO_LIST,
  DEMO_FOREX_PAIRS,
  DEMO_INDIA_INDICES,
  DEMO_INDIA_STOCKS,
  DEMO_US_STOCKS,
  generateDeterministicSeries,
  getDemoCatalogForMarket,
} from '../data/demoMarketCatalog.ts';
import type {
  ChartFeedResponse,
  ChartPoint,
  ChartTimeframe,
  MarketAsset,
  MarketFeedResponse,
  MarketId,
  MarketStatusInfo,
  SortOption,
  WsQuoteUpdate,
} from '../types/market.ts';
import { formatFxPrice, formatInr, formatUsd } from '../utils/formatters.ts';

interface CachedValue<T> {
  expiresAt: number;
  data: T;
}

const FX_CACHE_TTL_MS = 25_000;
const CRYPTO_CACHE_TTL_MS = 18_000;

let fxCache: CachedValue<{ usdInr: number; rates: Record<string, number>; live: boolean; updatedAt: string }> | null =
  null;
let binanceTickerCache: CachedValue<{
  tickers: Map<string, { priceUsd: number; changeValue: number; changePercent: number; high: number; low: number; prevClose: number }>;
  live: boolean;
  updatedAt: string;
}> | null = null;

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        signal: controller?.signal,
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export function getClientMarketStatus(marketId: MarketId): MarketStatusInfo {
  if (marketId === 'bitcoin' || marketId === 'crypto') {
    return {
      isOpen: true,
      statusLabel: '24/7 OPEN',
      sessionHours: '24/7 Continuous Spot',
      timezone: 'UTC',
    };
  }
  if (marketId === 'forex') {
    const now = new Date();
    const utcDay = now.getUTCDay();
    const utcHour = now.getUTCHours();
    const isClosed = utcDay === 6 || (utcDay === 5 && utcHour >= 22) || (utcDay === 0 && utcHour < 22);
    return {
      isOpen: !isClosed,
      statusLabel: isClosed ? 'CLOSED' : '24/5 OPEN',
      sessionHours: 'Sun 22:00 – Fri 22:00 UTC',
      timezone: 'UTC',
    };
  }
  if (marketId === 'india') {
    try {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const parts = fmt.formatToParts(new Date());
      const weekday = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
      const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
      const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
      const total = hour * 60 + minute;
      const isOpen = weekday !== 'Sat' && weekday !== 'Sun' && total >= 9 * 60 + 15 && total <= 15 * 60 + 30;
      return {
        isOpen,
        statusLabel: isOpen ? 'OPEN' : 'CLOSED',
        sessionHours: '09:15 – 15:30 IST (Mon–Fri)',
        timezone: 'IST',
      };
    } catch {
      return { isOpen: false, statusLabel: 'CLOSED', sessionHours: '09:15 – 15:30 IST', timezone: 'IST' };
    }
  }
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(new Date());
    const weekday = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
    const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    const total = hour * 60 + minute;
    const isOpen = weekday !== 'Sat' && weekday !== 'Sun' && total >= 9 * 60 + 30 && total <= 16 * 60;
    return {
      isOpen,
      statusLabel: isOpen ? 'OPEN' : 'CLOSED',
      sessionHours: '09:30 – 16:00 ET (Mon–Fri)',
      timezone: 'ET',
    };
  } catch {
    return { isOpen: false, statusLabel: 'CLOSED', sessionHours: '09:30 – 16:00 ET', timezone: 'ET' };
  }
}

async function getLiveUsdFxRates(): Promise<{
  usdInr: number;
  rates: Record<string, number>;
  live: boolean;
  updatedAt: string;
}> {
  if (fxCache && fxCache.expiresAt > Date.now()) {
    return fxCache.data;
  }

  const frankfurter = await fetchJsonWithTimeout<{
    rates?: Record<string, number>;
    date?: string;
  }>('https://api.frankfurter.app/latest?from=USD&to=INR,EUR,GBP,JPY,AUD,CAD,CHF,SGD,HKD,CNY,ZAR,MXN,BRL,NZD');

  if (frankfurter?.rates && typeof frankfurter.rates.INR === 'number' && frankfurter.rates.INR > 10) {
    const data = {
      usdInr: Number(frankfurter.rates.INR.toFixed(2)),
      rates: frankfurter.rates,
      live: true,
      updatedAt: new Date().toISOString(),
    };
    fxCache = { expiresAt: Date.now() + FX_CACHE_TTL_MS, data };
    return data;
  }

  const fallback = {
    usdInr: DEFAULT_USD_INR_RATE,
    rates: {},
    live: false,
    updatedAt: new Date().toISOString(),
  };
  fxCache = { expiresAt: Date.now() + 8000, data: fallback };
  return fallback;
}

const CRYPTO_BINANCE_PAIRS: Record<string, string> = {
  BTC: 'BTCUSDT',
  ETH: 'ETHUSDT',
  SOL: 'SOLUSDT',
  XRP: 'XRPUSDT',
  BNB: 'BNBUSDT',
  DOGE: 'DOGEUSDT',
  ADA: 'ADAUSDT',
  TRX: 'TRXUSDT',
  AVAX: 'AVAXUSDT',
  LINK: 'LINKUSDT',
  TON: 'TONUSDT',
  DOT: 'DOTUSDT',
  SUI: 'SUIUSDT',
  XLM: 'XLMUSDT',
  SHIB: 'SHIBUSDT',
  LTC: 'LTCUSDT',
  UNI: 'UNIUSDT',
  NEAR: 'NEARUSDT',
  APT: 'APTUSDT',
  POL: 'POLUSDT',
  ARB: 'ARBUSDT',
  OP: 'OPUSDT',
  AAVE: 'AAVEUSDT',
  ATOM: 'ATOMUSDT',
};

async function getLiveCryptoTickers() {
  if (binanceTickerCache && binanceTickerCache.expiresAt > Date.now()) {
    return binanceTickerCache.data;
  }

  const map = new Map<
    string,
    { priceUsd: number; changeValue: number; changePercent: number; high: number; low: number; prevClose: number }
  >();

  const symbolsList = JSON.stringify(Object.values(CRYPTO_BINANCE_PAIRS));
  const binanceRows = await fetchJsonWithTimeout<
    {
      symbol: string;
      lastPrice: string;
      priceChange: string;
      priceChangePercent: string;
      highPrice: string;
      lowPrice: string;
      prevClosePrice: string;
    }[]
  >(`https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(symbolsList)}`);

  if (Array.isArray(binanceRows) && binanceRows.length > 0) {
    for (const row of binanceRows) {
      const priceUsd = Number(row.lastPrice);
      if (!Number.isFinite(priceUsd) || priceUsd <= 0) continue;
      map.set(row.symbol, {
        priceUsd,
        changeValue: Number(row.priceChange) || 0,
        changePercent: Number(row.priceChangePercent) || 0,
        high: Number(row.highPrice) || priceUsd,
        low: Number(row.lowPrice) || priceUsd,
        prevClose: Number(row.prevClosePrice) || priceUsd,
      });
    }
    const data = { tickers: map, live: true, updatedAt: new Date().toISOString() };
    binanceTickerCache = { expiresAt: Date.now() + CRYPTO_CACHE_TTL_MS, data };
    return data;
  }

  // CoinGecko secondary public fallback
  const ids = DEMO_CRYPTO_LIST.map((c) => c.coinGeckoId).filter(Boolean).join(',');
  const cg = await fetchJsonWithTimeout<
    Record<string, { usd?: number; usd_24h_change?: number }>
  >(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=usd&include_24hr_change=true`);

  if (cg && typeof cg === 'object') {
    for (const coin of DEMO_CRYPTO_LIST) {
      const entry = coin.coinGeckoId ? cg[coin.coinGeckoId] : undefined;
      if (entry && typeof entry.usd === 'number' && entry.usd > 0) {
        const pair = CRYPTO_BINANCE_PAIRS[coin.symbol];
        const pct = typeof entry.usd_24h_change === 'number' ? entry.usd_24h_change : coin.changePercent;
        const prevClose = entry.usd / (1 + pct / 100);
        if (pair) {
          map.set(pair, {
            priceUsd: entry.usd,
            changeValue: entry.usd - prevClose,
            changePercent: pct,
            high: Math.max(entry.usd, prevClose) * 1.015,
            low: Math.min(entry.usd, prevClose) * 0.985,
            prevClose,
          });
        }
      }
    }
    if (map.size > 0) {
      const data = { tickers: map, live: true, updatedAt: new Date().toISOString() };
      binanceTickerCache = { expiresAt: Date.now() + CRYPTO_CACHE_TTL_MS, data };
      return data;
    }
  }

  const data = { tickers: map, live: false, updatedAt: new Date().toISOString() };
  binanceTickerCache = { expiresAt: Date.now() + 8000, data };
  return data;
}

function buildLiveForexAssets(usdInr: number, rates: Record<string, number>, live: boolean, updatedAt: string): MarketAsset[] {
  if (!live || Object.keys(rates).length === 0) {
    return DEMO_FOREX_PAIRS.map((item) => ({
      ...item,
      quoteStatus: 'demo',
      lastUpdated: updatedAt,
      providerLabel: 'Demo Catalog (Offline)',
    }));
  }

  const getRateFromUsd = (ccy: string): number | null => {
    if (ccy === 'USD') return 1;
    const r = rates[ccy];
    return typeof r === 'number' && Number.isFinite(r) && r > 0 ? r : null;
  };

  return DEMO_FOREX_PAIRS.map((item) => {
    const [base, quote] = item.symbol.split('/');
    const rBase = getRateFromUsd(base);
    const rQuote = getRateFromUsd(quote);
    if (!rBase || !rQuote) {
      return { ...item, quoteStatus: 'demo', lastUpdated: updatedAt, providerLabel: 'Demo Reference' };
    }
    const price = rQuote / rBase;
    const decimals = item.symbol.includes('JPY') || item.symbol.includes('INR') ? 2 : 4;
    const roundedPrice = Number(price.toFixed(decimals));
    const priceInr = quote === 'INR' ? roundedPrice : Number(((1 / rBase) * usdInr).toFixed(2));
    return {
      ...item,
      priceNative: roundedPrice,
      priceInr,
      dataSource: 'live',
      quoteStatus: 'live',
      lastUpdated: updatedAt,
      providerLabel: 'Frankfurter ECB FX',
    };
  });
}

function buildCryptoAssets(
  marketId: 'bitcoin' | 'crypto',
  usdInr: number,
  tickers: Map<string, { priceUsd: number; changeValue: number; changePercent: number; high: number; low: number; prevClose: number }>,
  live: boolean,
  updatedAt: string
): MarketAsset[] {
  const baseList = marketId === 'bitcoin' ? [DEMO_BITCOIN] : DEMO_CRYPTO_LIST;
  return baseList.map((item) => {
    const pair = CRYPTO_BINANCE_PAIRS[item.symbol];
    const tick = pair ? tickers.get(pair) : undefined;
    if (!tick) {
      return {
        ...item,
        priceInr: Number((item.priceNative * usdInr).toFixed(2)),
        dataSource: 'demo',
        quoteStatus: 'demo',
        lastUpdated: updatedAt,
        providerLabel: 'Demo Reference',
      };
    }
    return {
      ...item,
      priceNative: tick.priceUsd,
      priceUsd: tick.priceUsd,
      priceInr: Number((tick.priceUsd * usdInr).toFixed(2)),
      changeValue: tick.changeValue,
      changePercent: Number(tick.changePercent.toFixed(2)),
      dayHigh: tick.high,
      dayLow: tick.low,
      prevClose: tick.prevClose,
      dataSource: live ? 'live' : 'demo',
      quoteStatus: live ? 'live' : 'demo',
      lastUpdated: updatedAt,
      providerLabel: 'Public Spot Feed',
    };
  });
}

function buildAllMarketAssets(
  marketId: MarketId,
  usdInr: number,
  rates: Record<string, number>,
  fxLive: boolean,
  cryptoTickers: Map<string, { priceUsd: number; changeValue: number; changePercent: number; high: number; low: number; prevClose: number }>,
  cryptoLive: boolean,
  updatedAt: string
): MarketAsset[] {
  if (marketId === 'bitcoin' || marketId === 'crypto') {
    return buildCryptoAssets(marketId, usdInr, cryptoTickers, cryptoLive, updatedAt);
  }
  if (marketId === 'forex') {
    return buildLiveForexAssets(usdInr, rates, fxLive, updatedAt);
  }
  if (marketId === 'us') {
    return DEMO_US_STOCKS.map((item) => ({
      ...item,
      priceInr: Number((item.priceNative * usdInr).toFixed(2)),
      quoteStatus: 'demo',
      lastUpdated: updatedAt,
      providerLabel: 'Stock View 360 Simulator',
    }));
  }
  return DEMO_INDIA_STOCKS.map((item) => ({
    ...item,
    quoteStatus: 'demo',
    lastUpdated: updatedAt,
    providerLabel: 'Stock View 360 Simulator',
  }));
}

export async function getFallbackOverview() {
  const [fx, crypto] = await Promise.all([getLiveUsdFxRates(), getLiveCryptoTickers()]);
  const now = new Date().toISOString();

  const indiaAssets = buildAllMarketAssets('india', fx.usdInr, fx.rates, fx.live, crypto.tickers, crypto.live, now);
  const usAssets = buildAllMarketAssets('us', fx.usdInr, fx.rates, fx.live, crypto.tickers, crypto.live, now);
  const btcAssets = buildAllMarketAssets('bitcoin', fx.usdInr, fx.rates, fx.live, crypto.tickers, crypto.live, now);
  const cryptoAssets = buildAllMarketAssets('crypto', fx.usdInr, fx.rates, fx.live, crypto.tickers, crypto.live, now);
  const forexAssets = buildAllMarketAssets('forex', fx.usdInr, fx.rates, fx.live, crypto.tickers, crypto.live, now);

  const nifty = DEMO_INDIA_INDICES[0];
  const aapl = usAssets[0];
  const btc = btcAssets[0];
  const eth = cryptoAssets[1] || cryptoAssets[0];
  const usdInrPair = forexAssets.find((f) => f.symbol === 'USD/INR') || forexAssets[0];

  return {
    usdInrRate: fx.usdInr,
    lastUpdated: now,
    markets: [
      {
        marketId: 'india' as const,
        label: 'Indian Stocks',
        subtitle: 'NSE & BSE Directory',
        dataSource: 'demo' as const,
        quoteStatus: 'demo' as const,
        marketStatus: getClientMarketStatus('india'),
        provider: 'Stock View 360 Simulator',
        lastUpdated: now,
        headlineSymbol: nifty.symbol,
        headlinePrice: nifty.value.toLocaleString('en-IN', { maximumFractionDigits: 2 }),
        headlineChangePercent: nifty.changePercent,
        assetCount: indiaAssets.length,
      },
      {
        marketId: 'us' as const,
        label: 'US Stocks',
        subtitle: 'NASDAQ & NYSE',
        dataSource: 'demo' as const,
        quoteStatus: 'demo' as const,
        marketStatus: getClientMarketStatus('us'),
        provider: 'Stock View 360 Simulator',
        lastUpdated: now,
        headlineSymbol: aapl.symbol,
        headlinePrice: formatUsd(aapl.priceNative),
        headlineChangePercent: aapl.changePercent,
        assetCount: usAssets.length,
      },
      {
        marketId: 'bitcoin' as const,
        label: 'Bitcoin',
        subtitle: 'BTC Spot Feed',
        dataSource: btc.dataSource,
        quoteStatus: btc.quoteStatus || btc.dataSource,
        marketStatus: getClientMarketStatus('bitcoin'),
        provider: btc.providerLabel || 'Public Spot Feed',
        lastUpdated: btc.lastUpdated || now,
        headlineSymbol: 'BTC',
        headlinePrice: formatInr(btc.priceInr, 0),
        headlineChangePercent: btc.changePercent,
        assetCount: 1,
      },
      {
        marketId: 'crypto' as const,
        label: 'Crypto',
        subtitle: 'Global Digital Assets',
        dataSource: eth.dataSource,
        quoteStatus: eth.quoteStatus || eth.dataSource,
        marketStatus: getClientMarketStatus('crypto'),
        provider: eth.providerLabel || 'Public Spot Feed',
        lastUpdated: eth.lastUpdated || now,
        headlineSymbol: eth.symbol,
        headlinePrice: formatUsd(eth.priceNative),
        headlineChangePercent: eth.changePercent,
        assetCount: cryptoAssets.length,
      },
      {
        marketId: 'forex' as const,
        label: 'Forex',
        subtitle: 'Global FX Pairs',
        dataSource: usdInrPair.dataSource,
        quoteStatus: usdInrPair.quoteStatus || usdInrPair.dataSource,
        marketStatus: getClientMarketStatus('forex'),
        provider: usdInrPair.providerLabel || 'FX Reference',
        lastUpdated: usdInrPair.lastUpdated || now,
        headlineSymbol: usdInrPair.symbol,
        headlinePrice: formatFxPrice(usdInrPair.symbol, usdInrPair.priceNative),
        headlineChangePercent: usdInrPair.changePercent,
        assetCount: forexAssets.length,
      },
    ],
  };
}

export async function getFallbackMarketFeed(
  marketId: MarketId,
  options?: {
    page?: number;
    pageSize?: number;
    search?: string;
    exchange?: string;
    category?: string;
    sort?: SortOption;
  }
): Promise<MarketFeedResponse> {
  const [fx, crypto] = await Promise.all([getLiveUsdFxRates(), getLiveCryptoTickers()]);
  const now = new Date().toISOString();
  const fullList = buildAllMarketAssets(
    marketId,
    fx.usdInr,
    fx.rates,
    fx.live,
    crypto.tickers,
    crypto.live,
    now
  );

  const categories = Array.from(new Set(fullList.map((a) => a.sectorOrCategory).filter(Boolean)));
  let filtered = fullList;

  if (options?.exchange && options.exchange !== 'ALL') {
    filtered = filtered.filter((a) => a.exchange.toUpperCase() === options.exchange!.toUpperCase());
  }
  if (options?.category && options.category !== 'ALL') {
    filtered = filtered.filter((a) => a.sectorOrCategory === options.category);
  }
  if (options?.search && options.search.trim()) {
    const q = options.search.trim().toLowerCase();
    filtered = filtered.filter(
      (a) =>
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.sectorOrCategory.toLowerCase().includes(q)
    );
  }

  const sort = options?.sort || 'default';
  if (sort !== 'default') {
    filtered = [...filtered].sort((a, b) => {
      if (sort === 'name_asc') return a.name.localeCompare(b.name);
      if (sort === 'name_desc') return b.name.localeCompare(a.name);
      if (sort === 'symbol_asc') return a.symbol.localeCompare(b.symbol);
      if (sort === 'price_desc') return b.priceInr - a.priceInr;
      if (sort === 'change_desc') return b.changePercent - a.changePercent;
      return 0;
    });
  }

  const pageSize = options?.pageSize && options.pageSize > 0 ? options.pageSize : fullList.length || 12;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(Math.max(1, options?.page || 1), totalPages);
  const start = (page - 1) * pageSize;
  const pagedAssets = options?.pageSize ? filtered.slice(start, start + pageSize) : filtered;

  const isLive =
    (marketId === 'bitcoin' || marketId === 'crypto') ? crypto.live : marketId === 'forex' ? fx.live : false;

  const titleMap: Record<MarketId, string> = {
    india: 'Indian Stock Market',
    us: 'US Stock Market',
    forex: 'Forex Currency Pairs',
    bitcoin: 'Bitcoin (BTC)',
    crypto: 'Global Crypto Market',
  };

  return {
    marketId,
    title: titleMap[marketId],
    dataSource: isLive ? 'live' : 'demo',
    quoteStatus: isLive ? 'live' : 'demo',
    marketStatus: getClientMarketStatus(marketId),
    provider: isLive ? 'Public Live Market Feed' : 'Stock View 360 Built-in Simulator',
    lastUpdated: now,
    usdInrRate: fx.usdInr,
    notice: isLive
      ? 'Live public market quotes streaming directly.'
      : 'Using built-in simulator catalog prices for practice.',
    wsSupported: marketId === 'bitcoin' || marketId === 'crypto',
    pollIntervalMs: 20_000,
    totalAssetsCount: filtered.length,
    page,
    pageSize,
    totalPages,
    categories,
    indices:
      marketId === 'india'
        ? DEMO_INDIA_INDICES.map((idx) => ({ ...idx, lastUpdated: now, providerLabel: 'Simulated Index' }))
        : undefined,
    assets: pagedAssets,
  };
}

export async function getFallbackAsset(
  marketId: MarketId,
  symbol: string
): Promise<{ asset: MarketAsset | null }> {
  if (marketId === 'india' && symbol.toUpperCase().startsWith('NIFTY') || symbol.toUpperCase() === 'SENSEX') {
    const idx = DEMO_INDIA_INDICES.find((i) => i.symbol.toUpperCase() === symbol.toUpperCase());
    if (idx) {
      return {
        asset: {
          assetId: idx.assetId || `india_INDEX_${idx.symbol}`,
          symbol: idx.symbol,
          name: `${idx.name} (Simulated Index)`,
          market: 'india',
          exchange: `${idx.exchange} Index`,
          sectorOrCategory: 'Simulated Index',
          nativeCurrency: 'INR',
          priceNative: idx.value,
          priceInr: idx.value,
          changeValue: idx.pointsChange,
          changePercent: idx.changePercent,
          dayHigh: idx.dayHigh,
          dayLow: idx.dayLow,
          prevClose: idx.prevClose,
          volumeLabel: 'Index',
          marketCapLabel: 'Simulated',
          lotOrUnitLabel: 'Units',
          dataSource: 'demo',
          quoteStatus: 'demo',
          lastUpdated: new Date().toISOString(),
          isSimulatedIndex: true,
        },
      };
    }
  }

  const feed = await getFallbackMarketFeed(marketId);
  const target = symbol.trim().toUpperCase();
  const match =
    feed.assets.find((a) => a.symbol.toUpperCase() === target) ||
    getDemoCatalogForMarket(marketId).find((a) => a.symbol.toUpperCase() === target) ||
    null;
  return { asset: match };
}

const BINANCE_INTERVAL_MAP: Record<ChartTimeframe, { interval: string; limit: number }> = {
  '1m': { interval: '1m', limit: 60 },
  '5m': { interval: '5m', limit: 60 },
  '15m': { interval: '15m', limit: 60 },
  '1h': { interval: '1h', limit: 60 },
  '1D': { interval: '15m', limit: 64 },
  '1W': { interval: '2h', limit: 84 },
  '1M': { interval: '6h', limit: 120 },
  '3M': { interval: '1d', limit: 90 },
  '1Y': { interval: '3d', limit: 120 },
};

export async function getFallbackChart(
  marketId: MarketId,
  symbol: string,
  timeframe: ChartTimeframe,
  currency: 'INR' | 'USD' | 'FX'
): Promise<ChartFeedResponse> {
  const cleanSym = symbol.trim().toUpperCase();
  const fx = await getLiveUsdFxRates();
  const multiplier = currency === 'INR' ? fx.usdInr : 1;

  if (marketId === 'bitcoin' || marketId === 'crypto') {
    const pair = CRYPTO_BINANCE_PAIRS[cleanSym];
    if (pair) {
      const cfg = BINANCE_INTERVAL_MAP[timeframe] || BINANCE_INTERVAL_MAP['1D'];
      const rawKlines = await fetchJsonWithTimeout<unknown[][]>(
        `https://api.binance.com/api/v3/klines?symbol=${pair}&interval=${cfg.interval}&limit=${cfg.limit}`
      );
      if (Array.isArray(rawKlines) && rawKlines.length > 0) {
        const isIntraday = ['1m', '5m', '15m', '1h', '1D'].includes(timeframe);
        const points: ChartPoint[] = rawKlines.map((k) => {
          const ts = Number(k[0]);
          const d = new Date(ts);
          return {
            timestamp: ts,
            label: isIntraday
              ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
              : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
            open: Number(k[1]) * multiplier,
            high: Number(k[2]) * multiplier,
            low: Number(k[3]) * multiplier,
            close: Number(k[4]) * multiplier,
            volume: Number(k[5]) || 0,
          };
        });
        return {
          marketId,
          symbol: cleanSym,
          timeframe,
          currency,
          dataSource: 'live',
          quoteStatus: 'live',
          provider: 'Binance Public Klines',
          lastUpdated: new Date().toISOString(),
          hasVolume: true,
          points,
        };
      }
    }
  }

  const { asset } = await getFallbackAsset(marketId, cleanSym);
  let refPrice = asset?.priceNative || 100;
  if (asset && (marketId === 'us' || marketId === 'bitcoin' || marketId === 'crypto') && currency === 'INR') {
    refPrice = asset.priceInr;
  } else if (asset && marketId === 'india' && currency === 'USD') {
    refPrice = asset.priceNative / fx.usdInr;
  }

  const points = generateDeterministicSeries(cleanSym, refPrice, asset?.changePercent ?? 0.5, timeframe);
  return {
    marketId,
    symbol: cleanSym,
    timeframe,
    currency,
    dataSource: 'demo',
    quoteStatus: 'demo',
    provider: 'Stock View 360 Chart Simulator',
    lastUpdated: new Date().toISOString(),
    hasVolume: false,
    points,
  };
}

export function openBinanceFallbackWebSocket(
  onUpdates: (updates: WsQuoteUpdate[]) => void,
  onStatusChange: (connected: boolean) => void
): () => void {
  if (typeof WebSocket === 'undefined') {
    return () => {};
  }

  let closed = false;
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const reverseSymbolMap = new Map<string, string>();
  Object.entries(CRYPTO_BINANCE_PAIRS).forEach(([sym, pair]) => {
    reverseSymbolMap.set(pair, sym);
  });

  const streams = Object.values(CRYPTO_BINANCE_PAIRS)
    .slice(0, 14)
    .map((p) => `${p.toLowerCase()}@miniTicker`)
    .join('/');

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
      ws.onopen = () => onStatusChange(true);
      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as {
            data?: { s?: string; c?: string; o?: string; h?: string; l?: string };
          };
          const d = parsed?.data;
          if (!d?.s || !d.c) return;
          const sym = reverseSymbolMap.get(d.s);
          if (!sym) return;
          const priceUsd = Number(d.c);
          const open = Number(d.o) || priceUsd;
          if (!Number.isFinite(priceUsd) || priceUsd <= 0) return;
          const usdInr = fxCache?.data.usdInr || DEFAULT_USD_INR_RATE;
          const changeValue = priceUsd - open;
          const changePercent = open > 0 ? ((priceUsd - open) / open) * 100 : 0;
          const now = new Date().toISOString();

          const updates: WsQuoteUpdate[] = [
            {
              assetId: `crypto_${sym}`,
              symbol: sym,
              market: 'crypto',
              priceNative: priceUsd,
              priceUsd,
              priceInr: Number((priceUsd * usdInr).toFixed(2)),
              changeValue,
              changePercent: Number(changePercent.toFixed(2)),
              dayHigh: Number(d.h) || priceUsd,
              dayLow: Number(d.l) || priceUsd,
              quoteStatus: 'live',
              dataSource: 'live',
              lastUpdated: now,
              providerLabel: 'Binance Live Stream',
            },
          ];

          if (sym === 'BTC') {
            updates.push({
              ...updates[0],
              assetId: 'bitcoin_BTC',
              market: 'bitcoin',
            });
          }

          onUpdates(updates);
        } catch {
          // Ignore invalid socket packet
        }
      };
      ws.onclose = () => {
        onStatusChange(false);
        if (!closed) {
          timer = setTimeout(connect, 6000);
        }
      };
      ws.onerror = () => {
        ws?.close();
      };
    } catch {
      onStatusChange(false);
    }
  };

  connect();

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    ws?.close();
  };
}

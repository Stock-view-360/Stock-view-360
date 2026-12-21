import {
  DEFAULT_USD_INR_RATE,
  DEMO_BITCOIN,
  DEMO_CRYPTO_LIST,
  DEMO_FOREX_PAIRS,
  DEMO_INDIA_INDICES,
  DEMO_INDIA_STOCKS,
  DEMO_US_INDICES,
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
import { Capacitor, CapacitorHttp } from '@capacitor/core';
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
const yahooQuoteCache = new Map<
  string,
  CachedValue<{
    price: number;
    prevClose: number;
    changeValue: number;
    changePercent: number;
    dayHigh: number;
    dayLow: number;
    volume?: number;
    lastUpdated: string;
    resolvedSymbol: string;
  } | null>
>();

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
  const nasdaq = DEMO_US_INDICES[0];
  const btc = btcAssets[0];
  const eth = cryptoAssets[0];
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
        headlineSymbol: nasdaq.symbol,
        headlinePrice: nasdaq.value.toLocaleString('en-US', { maximumFractionDigits: 2 }),
        headlineChangePercent: nasdaq.changePercent,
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

  const liveIndices =
    marketId === 'india' || marketId === 'us'
      ? await Promise.all(
          (marketId === 'india' ? DEMO_INDIA_INDICES : DEMO_US_INDICES).map(async (idx) => {
            const q = await fetchYahooLiveQuote(marketId, idx.symbol);
            if (!q) {
              return { ...idx, lastUpdated: now, providerLabel: 'Simulated Index' };
            }
            return {
              ...idx,
              value: q.price,
              pointsChange: q.changeValue,
              changePercent: q.changePercent,
              dayHigh: q.dayHigh,
              dayLow: q.dayLow,
              prevClose: q.prevClose,
              dataSource: 'live' as const,
              quoteStatus: 'live' as const,
              lastUpdated: q.lastUpdated,
              providerLabel: 'Yahoo Finance Live',
            };
          })
        )
      : undefined;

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
    indices: liveIndices,
    assets: pagedAssets,
  };
}

export async function getFallbackAsset(
  marketId: MarketId,
  symbol: string
): Promise<{ asset: MarketAsset | null }> {
  const target = symbol.trim().toUpperCase();
  const fx = await getLiveUsdFxRates();

  if (
    (marketId === 'india' && (target.startsWith('NIFTY') || target === 'SENSEX')) ||
    (marketId === 'us' && ['NASDAQ', 'IXIC', 'SP500', 'S&P500', 'GSPC', 'DOWJONES', 'DJI', 'DOW'].includes(target))
  ) {
    const idxList = marketId === 'india' ? DEMO_INDIA_INDICES : DEMO_US_INDICES;
    const normalizedTarget =
      target === 'IXIC'
        ? 'NASDAQ'
        : target === 'GSPC' || target === 'S&P500'
          ? 'SP500'
          : target === 'DJI' || target === 'DOW'
            ? 'DOWJONES'
            : target;
    const idx = idxList.find((i) => i.symbol.toUpperCase() === normalizedTarget);
    const liveQ = await fetchYahooLiveQuote(marketId, normalizedTarget);
    if (idx) {
      const priceVal = liveQ ? liveQ.price : idx.value;
      const isUsd = marketId === 'us';
      return {
        asset: {
          assetId: idx.assetId || `${marketId}_INDEX_${idx.symbol}`,
          symbol: idx.symbol,
          name: `${idx.name}`,
          market: marketId,
          exchange: `${idx.exchange} Index`,
          sectorOrCategory: 'Index',
          nativeCurrency: isUsd ? 'USD' : 'INR',
          priceNative: priceVal,
          priceUsd: isUsd ? priceVal : undefined,
          priceInr: isUsd ? Number((priceVal * fx.usdInr).toFixed(2)) : priceVal,
          changeValue: liveQ ? liveQ.changeValue : idx.pointsChange,
          changePercent: liveQ ? liveQ.changePercent : idx.changePercent,
          dayHigh: liveQ ? liveQ.dayHigh : idx.dayHigh,
          dayLow: liveQ ? liveQ.dayLow : idx.dayLow,
          prevClose: liveQ ? liveQ.prevClose : idx.prevClose,
          volumeLabel: 'Index',
          marketCapLabel: 'Benchmark',
          lotOrUnitLabel: 'Units',
          dataSource: liveQ ? 'live' : 'demo',
          quoteStatus: liveQ ? 'live' : 'demo',
          lastUpdated: liveQ ? liveQ.lastUpdated : new Date().toISOString(),
          providerLabel: liveQ ? 'Yahoo Finance Live' : 'Simulated Index',
          isSimulatedIndex: true,
        },
      };
    }
  }

  const catalogMatch = getDemoCatalogForMarket(marketId).find(
    (a) => a.symbol.toUpperCase() === target
  );

  if (marketId === 'india' || marketId === 'us' || marketId === 'forex') {
    const liveQ = await fetchYahooLiveQuote(marketId, target);
    if (liveQ) {
      const isBse = liveQ.resolvedSymbol.endsWith('.BO') || target.endsWith('.BO');
      const clean = target.replace(/\.(NS|BO)$/i, '');
      const base: MarketAsset = catalogMatch || {
        assetId:
          marketId === 'india'
            ? `india_${clean.replace(/[^A-Z0-9]/g, '_')}_${isBse ? 'BSE' : 'NSE'}`
            : `${marketId}_${clean.replace(/[^A-Z0-9]/g, '_')}`,
        symbol: target,
        name: marketId === 'india' ? `${clean} (${isBse ? 'BSE' : 'NSE'})` : target,
        market: marketId,
        exchange: marketId === 'india' ? (isBse ? 'BSE' : 'NSE') : marketId === 'us' ? 'NASDAQ/NYSE' : 'FX',
        sectorOrCategory: marketId === 'forex' ? 'Currency Pair' : 'Equities',
        nativeCurrency: marketId === 'india' ? 'INR' : marketId === 'forex' ? 'FX' : 'USD',
        priceNative: liveQ.price,
        priceInr: marketId === 'us' ? Number((liveQ.price * fx.usdInr).toFixed(2)) : liveQ.price,
        changeValue: liveQ.changeValue,
        changePercent: liveQ.changePercent,
        dayHigh: liveQ.dayHigh,
        dayLow: liveQ.dayLow,
        prevClose: liveQ.prevClose,
        volumeLabel: typeof liveQ.volume === 'number' && liveQ.volume > 0 ? liveQ.volume.toLocaleString('en-IN') : '—',
        marketCapLabel: '—',
        lotOrUnitLabel: marketId === 'forex' ? 'Lot' : 'Shares',
        dataSource: 'live',
        quoteStatus: 'live',
        lastUpdated: liveQ.lastUpdated,
        providerLabel: 'Yahoo Finance Live',
      };
      return {
        asset: {
          ...base,
          priceNative: liveQ.price,
          priceUsd: marketId === 'us' ? liveQ.price : marketId === 'india' ? Number((liveQ.price / fx.usdInr).toFixed(4)) : undefined,
          priceInr:
            marketId === 'india'
              ? liveQ.price
              : marketId === 'us'
                ? Number((liveQ.price * fx.usdInr).toFixed(2))
                : base.symbol.endsWith('/INR')
                  ? liveQ.price
                  : base.priceInr,
          changeValue: liveQ.changeValue,
          changePercent: liveQ.changePercent,
          dayHigh: liveQ.dayHigh,
          dayLow: liveQ.dayLow,
          prevClose: liveQ.prevClose,
          quotePending: false,
          dataSource: 'live',
          quoteStatus: 'live',
          lastUpdated: liveQ.lastUpdated,
          providerLabel: 'Yahoo Finance Live',
        },
      };
    }
  }

  const feed = await getFallbackMarketFeed(marketId);
  const match =
    feed.assets.find((a) => a.symbol.toUpperCase() === target) ||
    catalogMatch ||
    null;
  if (match) return { asset: match };

  // Support opening ANY live NSE/BSE ticker typed by the user
  if (marketId === 'india' && /^[A-Z0-9&.-]{1,20}$/.test(target)) {
    const isBse = target.endsWith('.BO');
    const clean = target.replace(/\.(NS|BO)$/i, '');
    return {
      asset: {
        assetId: `india_${clean.replace(/[^A-Z0-9]/g, '_')}_${isBse ? 'BSE' : 'NSE'}`,
        symbol: target,
        name: `${clean} (${isBse ? 'BSE' : 'NSE'})`,
        market: 'india',
        exchange: isBse ? 'BSE' : 'NSE',
        sectorOrCategory: 'Equities',
        nativeCurrency: 'INR',
        priceNative: 0,
        priceInr: 0,
        changeValue: 0,
        changePercent: 0,
        dayHigh: 0,
        dayLow: 0,
        prevClose: 0,
        volumeLabel: '—',
        marketCapLabel: '—',
        lotOrUnitLabel: 'Shares',
        dataSource: 'live',
        quoteStatus: 'delayed',
        lastUpdated: new Date().toISOString(),
        quotePending: true,
      },
    };
  }
  return { asset: null };
}

const BINANCE_INTERVAL_MAP: Record<ChartTimeframe, { interval: string; limit: number }> = {
  '1m': { interval: '1m', limit: 500 },
  '5m': { interval: '5m', limit: 500 },
  '15m': { interval: '15m', limit: 500 },
  '30m': { interval: '30m', limit: 500 },
  '1h': { interval: '1h', limit: 500 },
  '4h': { interval: '4h', limit: 500 },
  '1D': { interval: '1d', limit: 500 },
  '1W': { interval: '1w', limit: 260 },
  '1M': { interval: '1M', limit: 120 },
  '3M': { interval: '1d', limit: 365 },
  '1Y': { interval: '1w', limit: 260 },
};

function formatFallbackCandleLabel(ts: number, timeframe: ChartTimeframe, marketId: MarketId): string {
  const d = new Date(ts);
  const isIntraday = ['1m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe);
  const timeZone =
    marketId === 'india' ? 'Asia/Kolkata' : marketId === 'us' ? 'America/New_York' : 'UTC';
  const locale = marketId === 'us' ? 'en-US' : 'en-IN';
  if (isIntraday) {
    const dayPart = d.toLocaleDateString(locale, { day: '2-digit', month: 'short', timeZone });
    const timePart = d.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    });
    return `${dayPart} ${timePart}`;
  }
  return d.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: timeframe === '1M' || timeframe === '1W' || timeframe === '1Y' ? '2-digit' : undefined,
    timeZone,
  });
}

function aggregateHourlyTo4hFallback(points: ChartPoint[], marketId: MarketId): ChartPoint[] {
  const bucketMs = 4 * 60 * 60 * 1000;
  const buckets = new Map<number, ChartPoint>();
  for (const pt of points) {
    const key = Math.floor(pt.timestamp / bucketMs) * bucketMs;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        ...pt,
        timestamp: key,
        label: formatFallbackCandleLabel(key, '4h', marketId),
      });
    } else {
      existing.high = Math.max(existing.high, pt.high);
      existing.low = Math.min(existing.low, pt.low);
      existing.close = pt.close;
      if (typeof pt.volume === 'number') {
        existing.volume = (existing.volume || 0) + pt.volume;
      }
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.timestamp - b.timestamp);
}

function toClientYahooSymbol(marketId: MarketId, symbol: string): string {
  const clean = symbol.trim().toUpperCase();
  if (marketId === 'india') {
    if (clean === 'NIFTY50' || clean === 'NIFTY' || clean === 'NIFTY 50') return '^NSEI';
    if (clean === 'SENSEX') return '^BSESN';
    if (clean === 'NIFTY100' || clean === 'NIFTY 100') return '^CNX100';
    if (clean === 'NIFTY500' || clean === 'NIFTY 500') return '^CRSLDX';
    return clean.includes('.') ? clean : `${clean}.NS`;
  }
  if (marketId === 'us') {
    if (clean === 'NASDAQ' || clean === 'IXIC' || clean === '^IXIC') return '^IXIC';
    if (clean === 'SP500' || clean === 'S&P500' || clean === 'GSPC' || clean === '^GSPC') return '^GSPC';
    if (clean === 'DOWJONES' || clean === 'DOW' || clean === 'DJI' || clean === '^DJI') return '^DJI';
    return clean;
  }
  if (marketId === 'forex') {
    return `${clean.replace('/', '')}=X`;
  }
  if (marketId === 'bitcoin' || marketId === 'crypto') {
    return `${clean.replace(/[^A-Z0-9]/g, '')}-USD`;
  }
  return clean;
}

async function fetchJsonViaCapacitorOrWeb<T>(url: string, timeoutMs = 6000): Promise<T | null> {
  try {
    if (Capacitor.isNativePlatform()) {
      const resp = await CapacitorHttp.get({
        url,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        headers: {
          Accept: 'application/json',
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        },
      });
      if (resp && resp.status >= 200 && resp.status < 300 && resp.data) {
        return (typeof resp.data === 'string' ? JSON.parse(resp.data) : resp.data) as T;
      }
    }
  } catch {
    // Fall through to standard fetch
  }
  return fetchJsonWithTimeout<T>(url, timeoutMs);
}

async function fetchYahooJsonWithMirror<T>(pathAndQuery: string, timeoutMs = 6500): Promise<T | null> {
  const hosts = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
  for (const host of hosts) {
    const res = await fetchJsonViaCapacitorOrWeb<T>(`${host}${pathAndQuery}`, timeoutMs);
    if (res) return res;
  }
  return null;
}

async function fetchYahooLiveQuote(marketId: MarketId, symbol: string) {
  const cleanSym = symbol.trim().toUpperCase();
  const key = `${marketId}:${cleanSym}`;
  const cached = yahooQuoteCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const primarySym = toClientYahooSymbol(marketId, cleanSym);
  const candidates =
    marketId === 'india' &&
    !cleanSym.includes('.') &&
    !['NIFTY50', 'NIFTY', 'NIFTY 50', 'SENSEX', 'NIFTY100', 'NIFTY500'].includes(cleanSym)
      ? [primarySym, `${cleanSym}.BO`]
      : [primarySym];

  for (const ySym of candidates) {
    const json = await fetchYahooJsonWithMirror<{
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            regularMarketDayHigh?: number;
            regularMarketDayLow?: number;
            regularMarketVolume?: number;
            regularMarketTime?: number;
          };
        }>;
      };
    }>(`/v8/finance/chart/${encodeURIComponent(ySym)}?interval=1d&range=5d`, 5500);
    const meta = json?.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    if (typeof price === 'number' && Number.isFinite(price) && price > 0) {
      const prevClose =
        typeof meta?.previousClose === 'number' && meta.previousClose > 0
          ? meta.previousClose
          : typeof meta?.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
            ? meta.chartPreviousClose
            : price;
      const changeValue = price - prevClose;
      const changePercent = prevClose > 0 ? Number(((changeValue / prevClose) * 100).toFixed(2)) : 0;
      const data = {
        price,
        prevClose,
        changeValue: Number(changeValue.toFixed(4)),
        changePercent,
        dayHigh:
          typeof meta?.regularMarketDayHigh === 'number' && meta.regularMarketDayHigh > 0
            ? Math.max(meta.regularMarketDayHigh, price)
            : price,
        dayLow:
          typeof meta?.regularMarketDayLow === 'number' && meta.regularMarketDayLow > 0
            ? Math.min(meta.regularMarketDayLow, price)
            : price,
        volume:
          typeof meta?.regularMarketVolume === 'number' && Number.isFinite(meta.regularMarketVolume)
            ? meta.regularMarketVolume
            : undefined,
        lastUpdated: meta?.regularMarketTime
          ? new Date(meta.regularMarketTime * 1000).toISOString()
          : new Date().toISOString(),
        resolvedSymbol: ySym,
      };
      yahooQuoteCache.set(key, { expiresAt: Date.now() + 20_000, data });
      return data;
    }
  }

  yahooQuoteCache.set(key, { expiresAt: Date.now() + 10_000, data: null });
  return null;
}

export async function getFallbackChart(
  marketId: MarketId,
  symbol: string,
  timeframe: ChartTimeframe,
  currency: 'INR' | 'USD' | 'FX',
  beforeTs?: number
): Promise<ChartFeedResponse> {
  const hasBefore = typeof beforeTs === 'number' && Number.isFinite(beforeTs) && beforeTs > 0;
  const cleanSym = symbol.trim().toUpperCase();
  const fx = await getLiveUsdFxRates();
  const multiplier = currency === 'INR' ? fx.usdInr : 1;

  // 1) Binance Public Klines for Bitcoin & Crypto (supports true deep history & pagination)
  if (marketId === 'bitcoin' || marketId === 'crypto') {
    const pair = CRYPTO_BINANCE_PAIRS[cleanSym];
    if (pair) {
      const cfg = BINANCE_INTERVAL_MAP[timeframe] || BINANCE_INTERVAL_MAP['1D'];
      const endTimeParam = hasBefore ? `&endTime=${Math.floor(beforeTs! - 1)}` : '';
      const rawKlines = await fetchJsonWithTimeout<unknown[][]>(
        `https://api.binance.com/api/v3/klines?symbol=${pair}&interval=${cfg.interval}&limit=${cfg.limit}${endTimeParam}`
      );
      if (Array.isArray(rawKlines) && rawKlines.length > 0) {
        const points: ChartPoint[] = rawKlines.map((k) => {
          const ts = Number(k[0]);
          return {
            timestamp: ts,
            label: formatFallbackCandleLabel(ts, timeframe, marketId),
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
          lastUpdated: new Date(points[points.length - 1].timestamp).toISOString(),
          hasVolume: true,
          hasMore: rawKlines.length >= Math.min(cfg.limit, 100),
          points,
        };
      }
    }
  }

  // 2) Yahoo Finance v8 historical candles for India (Nifty 50, Sensex, NSE, BSE), US & Forex (native CapacitorHttp on Android APK)
  if (marketId === 'india' || marketId === 'us' || marketId === 'forex') {
    const yCfgMap: Record<ChartTimeframe, { interval: string; range: string; pageSpanSec: number; canPage: boolean }> = {
      '1m': { interval: '1m', range: '7d', pageSpanSec: 7 * 86_400, canPage: true },
      '5m': { interval: '5m', range: '1mo', pageSpanSec: 28 * 86_400, canPage: true },
      '15m': { interval: '15m', range: '1mo', pageSpanSec: 28 * 86_400, canPage: true },
      '30m': { interval: '30m', range: '1mo', pageSpanSec: 28 * 86_400, canPage: true },
      '1h': { interval: '60m', range: '3mo', pageSpanSec: 90 * 86_400, canPage: true },
      '4h': { interval: '60m', range: '6mo', pageSpanSec: 180 * 86_400, canPage: true },
      '1D': { interval: '1d', range: '5y', pageSpanSec: 5 * 365 * 86_400, canPage: true },
      '1W': { interval: '1wk', range: '10y', pageSpanSec: 10 * 365 * 86_400, canPage: true },
      '1M': { interval: '1mo', range: 'max', pageSpanSec: 25 * 365 * 86_400, canPage: false },
      '3M': { interval: '1d', range: '1y', pageSpanSec: 365 * 86_400, canPage: true },
      '1Y': { interval: '1wk', range: '10y', pageSpanSec: 10 * 365 * 86_400, canPage: true },
    };
    const yCfg = yCfgMap[timeframe] || yCfgMap['1D'];
    if (!hasBefore || yCfg.canPage) {
      const primarySym = toClientYahooSymbol(marketId, cleanSym);
      const candidates =
        marketId === 'india' &&
        !cleanSym.includes('.') &&
        !['NIFTY50', 'NIFTY', 'NIFTY 50', 'SENSEX', 'NIFTY100', 'NIFTY500'].includes(cleanSym)
          ? [primarySym, `${cleanSym}.BO`]
          : [primarySym];
      const qRange = hasBefore
        ? `period1=${Math.max(0, Math.floor(beforeTs! / 1000) - 1 - yCfg.pageSpanSec)}&period2=${Math.floor(beforeTs! / 1000) - 1}`
        : `range=${yCfg.range}`;

      for (const ySym of candidates) {
        const json = await fetchYahooJsonWithMirror<{
          chart?: {
            result?: Array<{
              meta?: { regularMarketTime?: number };
              timestamp?: number[];
              indicators?: {
                quote?: Array<{
                  open?: Array<number | null>;
                  high?: Array<number | null>;
                  low?: Array<number | null>;
                  close?: Array<number | null>;
                  volume?: Array<number | null>;
                }>;
              };
            }>;
          };
        }>(
          `/v8/finance/chart/${encodeURIComponent(ySym)}?interval=${yCfg.interval}&${qRange}`,
          6500
        );
        const r = json?.chart?.result?.[0];
        const tsArr = r?.timestamp || [];
        const q = r?.indicators?.quote?.[0];
        if (tsArr.length > 0 && q?.close) {
          const mult = marketId === 'us' && currency === 'INR' ? fx.usdInr : marketId === 'india' && currency === 'USD' ? 1 / fx.usdInr : 1;
          const byTs = new Map<number, ChartPoint>();
          for (let i = 0; i < tsArr.length; i++) {
            const close = q.close[i];
            if (typeof close !== 'number' || !Number.isFinite(close) || close <= 0) continue;
            const tsMs = tsArr[i] * 1000;
            if (hasBefore && tsMs >= beforeTs!) continue;
            const open = typeof q.open?.[i] === 'number' && q.open[i]! > 0 ? q.open[i]! : close;
            const rawHigh = typeof q.high?.[i] === 'number' && q.high[i]! > 0 ? q.high[i]! : Math.max(open, close);
            const rawLow = typeof q.low?.[i] === 'number' && q.low[i]! > 0 ? q.low[i]! : Math.min(open, close);
            const high = Math.max(rawHigh, open, close);
            const low = Math.min(rawLow, open, close);
            const rawVol = q.volume?.[i];
            byTs.set(tsMs, {
              timestamp: tsMs,
              label: formatFallbackCandleLabel(tsMs, timeframe, marketId),
              open: open * mult,
              high: high * mult,
              low: low * mult,
              close: close * mult,
              volume: typeof rawVol === 'number' && Number.isFinite(rawVol) && rawVol >= 0 ? rawVol : undefined,
            });
          }
          const rawPts = Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);
          const finalPts = timeframe === '4h' ? aggregateHourlyTo4hFallback(rawPts, marketId) : rawPts;
          if (finalPts.length > 0) {
            const trimmed = finalPts.length > 1000 ? finalPts.slice(-1000) : finalPts;
            const lastTs = r?.meta?.regularMarketTime
              ? new Date(r.meta.regularMarketTime * 1000).toISOString()
              : new Date(trimmed[trimmed.length - 1].timestamp).toISOString();
            return {
              marketId,
              symbol: cleanSym,
              timeframe,
              currency,
              dataSource: 'live',
              quoteStatus: 'live',
              provider: `Yahoo Finance (${timeframe})`,
              lastUpdated: lastTs,
              hasVolume: trimmed.some((p) => typeof p.volume === 'number' && p.volume > 0),
              hasMore: yCfg.canPage && trimmed.length >= 3,
              points: trimmed,
            };
          }
        }
      }
    }
  }

  // 3) Frankfurter ECB Historical FX fallback (CORS-friendly, multi-year real FX history)
  if (marketId === 'forex' && !hasBefore) {
    const [base, quote] = cleanSym.split('/');
    if (base && quote) {
      const daysBack = timeframe === '1M' ? 1460 : timeframe === '1W' ? 730 : 365;
      const start = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const hist = await fetchJsonWithTimeout<{ rates?: Record<string, Record<string, number>> }>(
        `https://api.frankfurter.app/${start}..?from=${encodeURIComponent(base)}&to=${encodeURIComponent(quote)}`
      );
      const entries = hist?.rates ? Object.entries(hist.rates).sort(([a], [b]) => a.localeCompare(b)) : [];
      if (entries.length >= 4) {
        const points: ChartPoint[] = entries.map(([dateStr, r], idx) => {
          const val = r[quote];
          const prevVal = idx === 0 ? val : entries[idx - 1][1][quote] || val;
          const ts = new Date(dateStr).getTime();
          return {
            timestamp: ts,
            label: formatFallbackCandleLabel(ts, timeframe, marketId),
            open: prevVal,
            high: Math.max(val, prevVal) * 1.001,
            low: Math.min(val, prevVal) * 0.999,
            close: val,
          };
        });
        return {
          marketId,
          symbol: cleanSym,
          timeframe,
          currency,
          dataSource: 'live',
          quoteStatus: 'delayed',
          provider: 'Frankfurter ECB Historical FX',
          lastUpdated: new Date(points[points.length - 1].timestamp).toISOString(),
          hasVolume: false,
          hasMore: false,
          points,
        };
      }
    }
  }

  // If paginating older history and no live source returned older bars, return empty list cleanly
  if (hasBefore) {
    return {
      marketId,
      symbol: cleanSym,
      timeframe,
      currency,
      dataSource: 'live',
      quoteStatus: 'delayed',
      provider: 'History End',
      lastUpdated: new Date().toISOString(),
      hasVolume: false,
      hasMore: false,
      points: [],
    };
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
    hasMore: false,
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

          const baseUpdate: WsQuoteUpdate = {
            assetId: sym === 'BTC' ? 'bitcoin_BTC' : `crypto_${sym}`,
            symbol: sym,
            market: sym === 'BTC' ? 'bitcoin' : 'crypto',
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
          };

          onUpdates([baseUpdate]);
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

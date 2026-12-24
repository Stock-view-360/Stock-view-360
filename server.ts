import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import WebSocket, { WebSocketServer } from 'ws';
import {
  DEFAULT_USD_INR_RATE,
  DEMO_BITCOIN,
  DEMO_CRYPTO_LIST,
  DEMO_FOREX_PAIRS,
  DEMO_INDIA_INDICES,
  DEMO_INDIA_STOCKS,
  DEMO_US_STOCKS,
  getDemoCatalogForMarket,
} from './src/data/demoMarketCatalog.ts';
import type {
  ChartFeedResponse,
  ChartPoint,
  ChartTimeframe,
  ClosePositionReason,
  DemoPosition,
  DemoTrade,
  MarketAsset,
  MarketFeedResponse,
  MarketId,
  MarketIndex,
  MarketOverviewSummary,
  MarketStatusInfo,
  OrderType,
  QuoteStatus,
  SortOption,
  WsQuoteUpdate,
} from './src/types/market.ts';
import {
  calculateCancelPendingOrder,
  calculateClosePosition,
  calculateExecuteDemoOrder,
  calculateUpdatePositionSlTp,
  evaluatePortfolioAndPositions,
  sanitizeId,
  type QuoteInput,
} from './server/positionEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const QUOTE_CACHE_TTL_MS = 1_500;
const FEED_CACHE_TTL_MS = 6_000;
const DIRECTORY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const BACKGROUND_POLL_INTERVAL_MS = 6_000;

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

interface YahooQuoteResult {
  symbol: string;
  price: number;
  prevClose: number;
  changeValue: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  volume: number;
  regularMarketTimeSec: number;
  lastUpdatedIso: string;
  isTradingNow: boolean;
  delayedByMinutes: number;
  quoteStatus: QuoteStatus;
  candles1m?: ChartPoint[];
}

const marketCache = new Map<string, CacheEntry<MarketFeedResponse>>();
const chartCache = new Map<string, CacheEntry<ChartFeedResponse>>();
const directoryCache = new Map<string, CacheEntry<MarketAsset[]>>();
const singleQuoteCache = new Map<string, CacheEntry<MarketAsset>>();
const yahooQuoteCache = new Map<string, CacheEntry<YahooQuoteResult>>();
const liveTickStore = new Map<string, WsQuoteUpdate>();
const pendingWsUpdates = new Map<string, WsQuoteUpdate>();

let cachedUsdInr: { expiresAt: number; rate: number; lastUpdated: string; live: boolean } | null = null;
let binanceWsConnected = false;
let coinbaseWsConnected = false;
let wss: WebSocketServer | null = null;

function getZonedClock(timeZone: string): { weekday: string; hour: number; minute: number; totalMinutes: number } {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date());
  const weekday = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return { weekday, hour, minute, totalMinutes: hour * 60 + minute };
}

function getMarketStatus(marketId: MarketId): MarketStatusInfo {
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
    const utcDay = now.getUTCDay(); // 0 = Sun, 6 = Sat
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
    const { weekday, totalMinutes } = getZonedClock('Asia/Kolkata');
    const isWeekday = !['Sat', 'Sun'].includes(weekday);
    const isSessionOpen = isWeekday && totalMinutes >= 9 * 60 + 15 && totalMinutes <= 15 * 60 + 30;
    return {
      isOpen: isSessionOpen,
      statusLabel: isSessionOpen ? 'OPEN' : 'CLOSED',
      sessionHours: '09:15 – 15:30 IST (Mon–Fri)',
      timezone: 'Asia/Kolkata',
    };
  }

  // US Market (NYSE & NASDAQ)
  const { weekday, totalMinutes } = getZonedClock('America/New_York');
  const isWeekday = !['Sat', 'Sun'].includes(weekday);
  const isSessionOpen = isWeekday && totalMinutes >= 9 * 60 + 30 && totalMinutes <= 16 * 60;
  return {
    isOpen: isSessionOpen,
    statusLabel: isSessionOpen ? 'OPEN' : 'CLOSED',
    sessionHours: '09:30 – 16:00 ET (Mon–Fri)',
    timezone: 'America/New_York',
  };
}

type ExternalMarketProvider = 'twelveData' | 'finnhub' | 'alphaVantage';

const INVALID_PROVIDER_TTL_MS = 10 * 60 * 1000;
const ALPHA_VANTAGE_MIN_INTERVAL_MS = 1200;
const ALPHA_VANTAGE_QUOTE_TTL_MS = 90_000;

const invalidProviderKeys = new Map<
  ExternalMarketProvider,
  { key: string; expiresAt: number; reason: string }
>();
const alphaVantageQuoteCache = new Map<
  string,
  CacheEntry<{
    price: number;
    changeValue: number;
    changePercent: number;
    dayHigh: number;
    dayLow: number;
    prevClose: number;
    lastUpdated: string;
  }>
>();
let alphaVantageCooldownUntil = 0;
let alphaVantageCooldownReason = '';
let alphaVantageQueue: Promise<unknown> = Promise.resolve();
let lastAlphaVantageRequestAt = 0;

function normalizeApiKey(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  let key = raw.trim();
  if (
    (key.startsWith('"') && key.endsWith('"')) ||
    (key.startsWith("'") && key.endsWith("'"))
  ) {
    key = key.slice(1, -1).trim();
  }
  key = key.replace(/^(?:apikey|api_key|token|bearer)\s*[=:]?\s*/i, '').trim();
  if (!key || key.length < 8 || /\s/.test(key)) return '';
  if (/^<.*>$/.test(key)) return '';
  if (
    /^(?:my|your|replace|enter|insert|add|paste|sample|test|dummy|fake)_/i.test(key) ||
    /^(?:placeholder|example|demo|null|undefined|none|n\/a|na|changeme|secret|api_key|apikey|twelve_data|finnhub|alpha_vantage)$/i.test(
      key
    )
  ) {
    return '';
  }
  return key;
}

function getTwelveDataApiKey(): string {
  return normalizeApiKey(process.env.TWELVE_DATA_API_KEY || process.env.TWELVEDATA_API_KEY);
}

function getFinnhubApiKey(): string {
  return normalizeApiKey(process.env.FINNHUB_API_KEY);
}

function getAlphaVantageApiKey(): string {
  return normalizeApiKey(process.env.ALPHA_VANTAGE_API_KEY || process.env.ALPHAVANTAGE_API_KEY);
}

function markProviderKeyInvalid(provider: ExternalMarketProvider, key: string, reason: string): void {
  if (!key) return;
  invalidProviderKeys.set(provider, {
    key,
    expiresAt: Date.now() + INVALID_PROVIDER_TTL_MS,
    reason,
  });
}

function isProviderKeyUsable(provider: ExternalMarketProvider, key: string): boolean {
  if (!key) return false;
  const entry = invalidProviderKeys.get(provider);
  if (!entry) return true;
  if (entry.key !== key || entry.expiresAt <= Date.now()) {
    invalidProviderKeys.delete(provider);
    return true;
  }
  return false;
}

function getProviderInvalidReason(provider: ExternalMarketProvider, key: string): string | undefined {
  if (!key) return undefined;
  const entry = invalidProviderKeys.get(provider);
  if (entry && entry.key === key && entry.expiresAt > Date.now()) {
    return entry.reason;
  }
  return undefined;
}

function isTwelveDataAuthError(message: string): boolean {
  return /apikey.*(?:incorrect|not specified|invalid|missing)|invalid api ?key|unauthorized/i.test(message);
}

function isTwelveDataQuotaError(message: string): boolean {
  return /api credits|rate limit|too many requests|upgrade|grow|pro plan|exclusively|limit reached/i.test(message);
}

function isAlphaVantageRateLimitError(message: string): boolean {
  return /spreading out|1 request per second|rate limit|premium|25 requests|daily limit|frequency/i.test(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toSafeNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function toSafePositiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function toSafeIsoTimestamp(value: unknown, fallbackIso?: string): string {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const ms = value > 1e12 ? value : value * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim();
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum) && asNum > 0 && /^\d+(\.\d+)?$/.test(trimmed)) {
      const ms = asNum > 1e12 ? asNum : asNum * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    }
    const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(trimmed)
      ? trimmed.replace(' ', 'T')
      : trimmed;
    const d = new Date(normalized);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return fallbackIso || new Date().toISOString();
}

function sanitizeErrorMessage(raw: unknown, fallback = 'Upstream API error'): string {
  const rawMsg = raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : fallback;
  let cleaned = rawMsg
    .replace(/([?&](?:apikey|token|api_key|key)=)[^&\s]+/gi, '$1***')
    .replace(/\*\*|__/g, '');

  if (isTwelveDataAuthError(cleaned)) {
    return 'Twelve Data API key is missing or invalid.';
  }
  if (isTwelveDataQuotaError(cleaned)) {
    return 'Twelve Data API plan or credit limit reached.';
  }
  if (isAlphaVantageRateLimitError(cleaned)) {
    return 'Alpha Vantage free-tier rate limit reached (1 req/sec).';
  }
  if (/finnhub.*(?:invalid|unauthorized|api key)|invalid api key/i.test(cleaned)) {
    return 'Finnhub API key is invalid or unauthorized.';
  }

  cleaned = cleaned
    .replace(/You can get your free API key[\s\S]*/gi, '')
    .replace(/If you believe that everything is correct[\s\S]*/gi, '')
    .replace(/You may subscribe[\s\S]*/gi, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return fallback;
  if (cleaned.length <= 200) return cleaned;
  const sliced = cleaned.slice(0, 197);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${lastSpace > 120 ? sliced.slice(0, lastSpace) : sliced}...`;
}

interface TwelveDataQuoteRow {
  symbol?: string;
  close?: string | number;
  price?: string | number;
  change?: string | number;
  percent_change?: string | number;
  high?: string | number;
  low?: string | number;
  previous_close?: string | number;
  datetime?: string;
  timestamp?: number;
  status?: string;
  code?: number;
  message?: string;
}

function extractTwelveDataError(payload: unknown): string | null {
  if (!isRecord(payload)) return 'Invalid Twelve Data response payload';
  const status = typeof payload.status === 'string' ? payload.status.toLowerCase() : '';
  const code = typeof payload.code === 'number' ? payload.code : 0;
  if (status === 'error' || code >= 400) {
    return typeof payload.message === 'string' && payload.message.trim()
      ? sanitizeErrorMessage(payload.message)
      : `Twelve Data API returned status ${code || 'error'}`;
  }
  return null;
}

function resolveTwelveDataRow(
  payload: unknown,
  candidateKeys: string[]
): TwelveDataQuoteRow | null {
  if (!isRecord(payload)) return null;
  if (extractTwelveDataError(payload)) return null;

  for (const key of candidateKeys) {
    const candidate = payload[key];
    if (isRecord(candidate)) {
      if (extractTwelveDataError(candidate)) continue;
      return candidate as TwelveDataQuoteRow;
    }
  }

  // Single-symbol /quote responses return fields at the root instead of keyed by symbol
  if ('close' in payload || 'price' in payload) {
    return payload as TwelveDataQuoteRow;
  }
  return null;
}

function extractAlphaVantageError(payload: unknown): string | null {
  if (!isRecord(payload)) return 'Invalid Alpha Vantage response payload';
  for (const field of ['Error Message', 'Information', 'Note']) {
    const val = payload[field];
    if (typeof val === 'string' && val.trim()) {
      return sanitizeErrorMessage(val);
    }
  }
  return null;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 5500): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; StockView360/1.0)',
      },
    });
    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        throw new Error('Invalid JSON response from upstream API');
      }
    }
    if (!res.ok) {
      const apiMsg =
        isRecord(parsed) && typeof parsed.message === 'string'
          ? sanitizeErrorMessage(parsed.message)
          : isRecord(parsed) && typeof parsed.error === 'string'
            ? sanitizeErrorMessage(parsed.error)
            : `HTTP ${res.status}`;
      throw new Error(apiMsg);
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

async function enqueueAlphaVantage<T>(task: () => Promise<T>): Promise<T> {
  const run = alphaVantageQueue.then(async () => {
    const waitMs = Math.max(0, lastAlphaVantageRequestAt + ALPHA_VANTAGE_MIN_INTERVAL_MS - Date.now());
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    lastAlphaVantageRequestAt = Date.now();
    return task();
  });
  alphaVantageQueue = run.catch(() => undefined);
  return run;
}

async function getLiveUsdInrRate(): Promise<{ rate: number; live: boolean; lastUpdated: string }> {
  if (cachedUsdInr && cachedUsdInr.expiresAt > Date.now()) {
    return { rate: cachedUsdInr.rate, live: cachedUsdInr.live, lastUpdated: cachedUsdInr.lastUpdated };
  }

  // Priority 1: Low-latency intraday USDINR=X via Yahoo Finance
  try {
    const yfx = await fetchYahooQuote('USDINR=X', 'forex');
    if (yfx && yfx.price > 40 && yfx.price < 150) {
      cachedUsdInr = {
        rate: yfx.price,
        live: true,
        lastUpdated: yfx.lastUpdatedIso,
        expiresAt: Date.now() + 30_000,
      };
      return { rate: yfx.price, live: true, lastUpdated: yfx.lastUpdatedIso };
    }
  } catch {
    // Fallback to Frankfurter ECB
  }

  // Priority 2: Frankfurter ECB FX Rate
  try {
    const data = (await fetchJsonWithTimeout('https://api.frankfurter.app/latest?from=USD&to=INR', 4000)) as {
      rates?: { INR?: number };
    };
    const rate = data?.rates?.INR;
    if (typeof rate === 'number' && rate > 40 && rate < 150) {
      const ts = new Date().toISOString();
      cachedUsdInr = { rate, live: true, lastUpdated: ts, expiresAt: Date.now() + 90_000 };
      return { rate, live: true, lastUpdated: ts };
    }
  } catch {
    // Reference fallback
  }

  return { rate: DEFAULT_USD_INR_RATE, live: false, lastUpdated: new Date().toISOString() };
}

function formatCompactMoney(value: number, prefix: string): string {
  if (!Number.isFinite(value) || value <= 0) return 'N/A';
  if (value >= 1e12) return `${prefix}${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `${prefix}${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${prefix}${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `${prefix}${(value / 1e3).toFixed(1)}K`;
  return `${prefix}${value.toFixed(0)}`;
}

function inferCryptoCategory(symbol: string): string {
  const s = symbol.toUpperCase();
  if (['USDT', 'USDC', 'DAI', 'FDUSD', 'USDE'].includes(s)) return 'Stablecoins';
  if (['UNI', 'AAVE', 'LINK', 'BNB', 'MKR', 'CAKE', 'CRV', 'LDO', 'INJ'].includes(s)) return 'DeFi & Exchange';
  if (['POL', 'MATIC', 'ARB', 'OP', 'IMX', 'MNT', 'STRK'].includes(s)) return 'Layer 2 & Scaling';
  if (['DOGE', 'SHIB', 'PEPE', 'XRP', 'XLM', 'LTC', 'BCH', 'BONK', 'WIF'].includes(s)) return 'Payments & Meme';
  return 'Layer 1';
}

function toYahooSymbol(marketId: MarketId, symbol: string, exchange?: string): string {
  const clean = symbol.trim().toUpperCase();
  if (marketId === 'india') {
    if (clean === 'NIFTY50' || clean === 'NIFTY 50') return '^NSEI';
    if (clean === 'SENSEX') return '^BSESN';
    if (clean === 'NIFTY100' || clean === 'NIFTY 100') return '^CNX100';
    if (clean === 'NIFTY500' || clean === 'NIFTY 500') return '^CRSLDX';
    if (clean.endsWith('.NS') || clean.endsWith('.BO')) return clean;
    return exchange?.toUpperCase() === 'BSE' ? `${clean}.BO` : `${clean}.NS`;
  }
  if (marketId === 'us') {
    if (clean === 'NASDAQ' || clean === 'IXIC' || clean === '^IXIC') return '^IXIC';
    if (clean === 'SP500' || clean === 'S&P500' || clean === 'GSPC' || clean === '^GSPC') return '^GSPC';
    if (clean === 'DOWJONES' || clean === 'DOW' || clean === 'DJI' || clean === '^DJI') return '^DJI';
    return clean.replace('.', '-');
  }
  if (marketId === 'forex') {
    return `${clean.replace('/', '')}=X`;
  }
  return `${clean}-USD`;
}

async function fetchYahooQuote(yahooSymbol: string, marketId: MarketId): Promise<YahooQuoteResult | null> {
  const cacheKey = `${marketId}_${yahooSymbol}`;
  const cached = yahooQuoteCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=1m&range=1d`;
    const json = (await fetchJsonWithTimeout(url, 4800)) as {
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
            exchangeDataDelayedBy?: number;
            currentTradingPeriod?: { regular?: { start?: number; end?: number } };
          };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
            }>;
          };
        }>;
      };
    };

    const res = json?.chart?.result?.[0];
    const meta = res?.meta;
    const price = meta?.regularMarketPrice;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
      return null;
    }

    const prevClose =
      typeof meta?.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
        ? meta.chartPreviousClose
        : typeof meta?.previousClose === 'number' && meta.previousClose > 0
          ? meta.previousClose
          : price;
    const changeValue = price - prevClose;
    const changePercent = prevClose > 0 ? (changeValue / prevClose) * 100 : 0;

    const marketStatus = getMarketStatus(marketId);
    const nowSec = Math.floor(Date.now() / 1000);
    const regularStart = meta?.currentTradingPeriod?.regular?.start;
    const regularEnd = meta?.currentTradingPeriod?.regular?.end;
    const withinYahooWindow =
      typeof regularStart === 'number' && typeof regularEnd === 'number'
        ? nowSec >= regularStart && nowSec <= regularEnd
        : marketStatus.isOpen;
    const isTradingNow = marketStatus.isOpen && withinYahooWindow;

    const regTimeSec = typeof meta?.regularMarketTime === 'number' ? meta.regularMarketTime : nowSec;
    const delayedBy = typeof meta?.exchangeDataDelayedBy === 'number' ? meta.exchangeDataDelayedBy : 0;
    const ageSec = Math.max(0, nowSec - regTimeSec);

    let quoteStatus: QuoteStatus;
    if (!isTradingNow) {
      quoteStatus = 'closed';
    } else if (delayedBy > 0 || ageSec > 180) {
      quoteStatus = 'delayed';
    } else {
      quoteStatus = 'live';
    }

    const result: YahooQuoteResult = {
      symbol: yahooSymbol,
      price,
      prevClose,
      changeValue,
      changePercent,
      dayHigh: meta?.regularMarketDayHigh || price,
      dayLow: meta?.regularMarketDayLow || price,
      volume: meta?.regularMarketVolume || 0,
      regularMarketTimeSec: regTimeSec,
      lastUpdatedIso: new Date(regTimeSec * 1000).toISOString(),
      isTradingNow,
      delayedByMinutes: delayedBy,
      quoteStatus,
    };

    yahooQuoteCache.set(cacheKey, { expiresAt: Date.now() + QUOTE_CACHE_TTL_MS, data: result });
    return result;
  } catch {
    return null;
  }
}

async function fetchYahooQuotesBatch(
  targets: Array<{ key: string; yahooSymbol: string; marketId: MarketId }>,
  concurrency = 6
): Promise<Map<string, YahooQuoteResult>> {
  const out = new Map<string, YahooQuoteResult>();
  for (let i = 0; i < targets.length; i += concurrency) {
    const chunk = targets.slice(i, i + concurrency);
    const results = await Promise.all(
      chunk.map(async (item) => ({
        key: item.key,
        data: await fetchYahooQuote(item.yahooSymbol, item.marketId),
      }))
    );
    results.forEach((r) => {
      if (r.data) out.set(r.key, r.data);
    });
  }
  return out;
}

function queueWsBroadcast(update: WsQuoteUpdate) {
  liveTickStore.set(update.assetId, update);
  pendingWsUpdates.set(update.assetId, update);
}

function flushWsUpdates() {
  if (!wss || wss.clients.size === 0 || pendingWsUpdates.size === 0) {
    pendingWsUpdates.clear();
    return;
  }
  const updates = Array.from(pendingWsUpdates.values());
  pendingWsUpdates.clear();
  const payload = JSON.stringify({
    type: 'quotes:update',
    serverTime: new Date().toISOString(),
    updates,
  });
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  });
}

function startBinanceUpstreamWebSocket() {
  const trackedSymbols = [
    'btcusdt',
    'ethusdt',
    'solusdt',
    'xrpusdt',
    'bnbusdt',
    'dogeusdt',
    'adausdt',
    'avaxusdt',
    'linkusdt',
    'dotusdt',
    'ltcusdt',
    'shibusdt',
    'suiusdt',
    'tonusdt',
    'uniusdt',
    'aaveusdt',
    'nearusdt',
    'aptusdt',
    'arbusdt',
    'opusdt',
    'atomusdt',
    'polusdt',
  ];
  const streamUrl = `wss://stream.binance.com:9443/stream?streams=${trackedSymbols
    .map((s) => `${s}@miniTicker`)
    .join('/')}`;

  const connect = () => {
    const ws = new WebSocket(streamUrl);
    ws.on('open', () => {
      binanceWsConnected = true;
    });
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          data?: { E?: number; s?: string; c?: string; o?: string; h?: string; l?: string };
        };
        const d = msg?.data;
        if (!d?.s || !d?.c) return;
        const sym = d.s.replace(/USDT$/, '').toUpperCase();
        const priceUsd = Number(d.c);
        const open24 = Number(d.o || priceUsd);
        const dayHigh = Number(d.h || priceUsd);
        const dayLow = Number(d.l || priceUsd);
        if (!Number.isFinite(priceUsd) || priceUsd <= 0) return;

        const usdInr = cachedUsdInr?.rate || DEFAULT_USD_INR_RATE;
        const changeVal = priceUsd - open24;
        const changePct = open24 > 0 ? (changeVal / open24) * 100 : 0;
        const tsIso = new Date(d.E || Date.now()).toISOString();

        const cryptoUpdate: WsQuoteUpdate = {
          assetId: `crypto_${sym}`,
          symbol: sym,
          market: 'crypto',
          priceNative: priceUsd,
          priceUsd,
          priceInr: priceUsd * usdInr,
          changeValue: changeVal,
          changePercent: changePct,
          dayHigh,
          dayLow,
          quoteStatus: 'live',
          dataSource: 'live',
          lastUpdated: tsIso,
          providerLabel: 'Binance Real-Time WebSocket',
        };
        if (sym === 'BTC') {
          queueWsBroadcast({
            ...cryptoUpdate,
            assetId: 'bitcoin_BTC',
            market: 'bitcoin',
          });
        } else {
          queueWsBroadcast(cryptoUpdate);
        }
      } catch {
        // Ignore malformed frame
      }
    });
    ws.on('close', () => {
      binanceWsConnected = false;
      setTimeout(connect, 5000);
    });
    ws.on('error', () => {
      binanceWsConnected = false;
      ws.close();
    });
  };

  connect();
}

function startCoinbaseUpstreamWebSocket() {
  const connect = () => {
    const ws = new WebSocket('wss://ws-feed.exchange.coinbase.com');
    ws.on('open', () => {
      coinbaseWsConnected = true;
      ws.send(
        JSON.stringify({
          type: 'subscribe',
          product_ids: ['BTC-USD', 'ETH-USD', 'SOL-USD', 'XRP-USD', 'DOGE-USD', 'ADA-USD'],
          channels: ['ticker'],
        })
      );
    });
    ws.on('message', (raw) => {
      if (binanceWsConnected) return; // Binance is primary; Coinbase acts as live backup
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          product_id?: string;
          price?: string;
          open_24h?: string;
          high_24h?: string;
          low_24h?: string;
          time?: string;
        };
        if (msg.type !== 'ticker' || !msg.product_id || !msg.price) return;
        const sym = msg.product_id.split('-')[0].toUpperCase();
        const priceUsd = Number(msg.price);
        const open24 = Number(msg.open_24h || priceUsd);
        if (!Number.isFinite(priceUsd) || priceUsd <= 0) return;

        const usdInr = cachedUsdInr?.rate || DEFAULT_USD_INR_RATE;
        const changeVal = priceUsd - open24;
        const changePct = open24 > 0 ? (changeVal / open24) * 100 : 0;
        const tsIso = msg.time || new Date().toISOString();

        const update: WsQuoteUpdate = {
          assetId: `crypto_${sym}`,
          symbol: sym,
          market: 'crypto',
          priceNative: priceUsd,
          priceUsd,
          priceInr: priceUsd * usdInr,
          changeValue: changeVal,
          changePercent: changePct,
          dayHigh: Number(msg.high_24h || priceUsd),
          dayLow: Number(msg.low_24h || priceUsd),
          quoteStatus: 'live',
          dataSource: 'live',
          lastUpdated: tsIso,
          providerLabel: 'Coinbase Exchange WebSocket',
        };
        if (sym === 'BTC') {
          queueWsBroadcast({ ...update, assetId: 'bitcoin_BTC', market: 'bitcoin' });
        } else {
          queueWsBroadcast(update);
        }
      } catch {
        // Ignore malformed frame
      }
    });
    ws.on('close', () => {
      coinbaseWsConnected = false;
      setTimeout(connect, 6000);
    });
    ws.on('error', () => {
      coinbaseWsConnected = false;
      ws.close();
    });
  };
  connect();
}

function startConfiguredEquityWebSockets() {
  const finnhubKey = getFinnhubApiKey();
  if (isProviderKeyUsable('finnhub', finnhubKey)) {
    const connectFinnhub = () => {
      const currentKey = getFinnhubApiKey();
      if (!isProviderKeyUsable('finnhub', currentKey)) return;
      let stopReconnect = false;
      const ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(currentKey)}`);
      ws.on('open', () => {
        ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA'].forEach((sym) => {
          ws.send(JSON.stringify({ type: 'subscribe', symbol: sym }));
        });
      });
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            msg?: string;
            data?: Array<{ s?: string; p?: number; t?: number }>;
          };
          if (msg?.type === 'error') {
            if (typeof msg.msg === 'string' && /invalid|api ?key|unauthorized/i.test(msg.msg)) {
              markProviderKeyInvalid('finnhub', currentKey, 'Finnhub API key is invalid or unauthorized.');
              stopReconnect = true;
              ws.close();
            }
            return;
          }
          if (msg?.type !== 'trade' || !Array.isArray(msg.data)) return;
          const usdInr = cachedUsdInr?.rate || DEFAULT_USD_INR_RATE;
          const status = getMarketStatus('us');
          for (const trade of msg.data) {
            const price = toSafePositiveNumber(trade?.p);
            if (!trade?.s || price === null) continue;
            const sym = trade.s.toUpperCase();
            const existing = liveTickStore.get(`us_${sym}`);
            const prevClose = existing ? existing.priceNative - existing.changeValue : price;
            const changeVal = price - prevClose;
            const changePct = prevClose > 0 ? (changeVal / prevClose) * 100 : 0;
            queueWsBroadcast({
              assetId: `us_${sym.replace(/[^a-zA-Z0-9]/g, '_')}`,
              symbol: sym,
              market: 'us',
              priceNative: price,
              priceUsd: price,
              priceInr: price * usdInr,
              changeValue: changeVal,
              changePercent: changePct,
              dayHigh: Math.max(existing?.dayHigh || price, price),
              dayLow: existing?.dayLow ? Math.min(existing.dayLow, price) : price,
              quoteStatus: status.isOpen ? 'live' : 'closed',
              dataSource: 'live',
              lastUpdated: toSafeIsoTimestamp(trade.t),
              providerLabel: 'Finnhub Real-Time WebSocket',
            });
          }
        } catch {
          // Ignore malformed frame
        }
      });
      ws.on('close', () => {
        if (!stopReconnect && isProviderKeyUsable('finnhub', getFinnhubApiKey())) {
          setTimeout(connectFinnhub, 8000);
        }
      });
      ws.on('error', () => ws.close());
    };
    connectFinnhub();
  }

  const twelveKey = getTwelveDataApiKey();
  if (isProviderKeyUsable('twelveData', twelveKey)) {
    const connectTd = () => {
      const currentKey = getTwelveDataApiKey();
      if (!isProviderKeyUsable('twelveData', currentKey)) return;
      let stopReconnect = false;
      const ws = new WebSocket(`wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(currentKey)}`);
      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            action: 'subscribe',
            params: { symbols: 'EUR/USD,GBP/USD,USD/JPY,USD/INR,AAPL,MSFT,NVDA,RELIANCE:NSE,TCS:NSE' },
          })
        );
      });
      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            event?: string;
            symbol?: string;
            price?: number | string;
            timestamp?: number;
            status?: string;
            message?: string;
          };
          if (!isRecord(msg)) return;
          if (msg.status === 'error' || msg.event === 'error') {
            if (typeof msg.message === 'string' && isTwelveDataAuthError(msg.message)) {
              markProviderKeyInvalid('twelveData', currentKey, 'Twelve Data API key is missing or invalid.');
              stopReconnect = true;
              ws.close();
            }
            return;
          }
          if (msg.event !== 'price' || typeof msg.symbol !== 'string') return;
          const price = toSafePositiveNumber(msg.price);
          if (price === null) return;

          const usdInr = cachedUsdInr?.rate || DEFAULT_USD_INR_RATE;
          const tsIso = toSafeIsoTimestamp(msg.timestamp);
          const rawSym = msg.symbol.trim().toUpperCase();

          if (rawSym.includes('/')) {
            const assetId = `forex_${rawSym.replace(/[^a-zA-Z0-9]/g, '_')}`;
            const status = getMarketStatus('forex');
            const existing = liveTickStore.get(assetId);
            const prevClose = existing ? existing.priceNative - existing.changeValue : price;
            const changeVal = price - prevClose;
            const changePct = prevClose > 0 ? (changeVal / prevClose) * 100 : 0;
            queueWsBroadcast({
              assetId,
              symbol: rawSym,
              market: 'forex',
              priceNative: price,
              priceInr: rawSym.endsWith('/INR') ? price : price * usdInr,
              changeValue: existing ? changeVal : 0,
              changePercent: existing ? changePct : 0,
              dayHigh: existing ? Math.max(existing.dayHigh || price, price) : price,
              dayLow: existing?.dayLow ? Math.min(existing.dayLow, price) : price,
              quoteStatus: status.isOpen ? 'live' : 'closed',
              dataSource: 'live',
              lastUpdated: tsIso,
              providerLabel: 'Twelve Data WebSocket',
            });
          } else if (rawSym.endsWith(':NSE') || rawSym.endsWith(':BSE')) {
            const [baseSym, ex] = rawSym.split(':');
            const sym = ex === 'BSE' ? `${baseSym}.BO` : baseSym;
            const assetId = `india_${sym.replace(/[^a-zA-Z0-9]/g, '_')}_${ex}`;
            const status = getMarketStatus('india');
            const existing = liveTickStore.get(assetId);
            const prevClose = existing ? existing.priceNative - existing.changeValue : price;
            const changeVal = price - prevClose;
            const changePct = prevClose > 0 ? (changeVal / prevClose) * 100 : 0;
            queueWsBroadcast({
              assetId,
              symbol: sym,
              market: 'india',
              priceNative: price,
              priceInr: price,
              changeValue: existing ? changeVal : 0,
              changePercent: existing ? changePct : 0,
              dayHigh: existing ? Math.max(existing.dayHigh || price, price) : price,
              dayLow: existing?.dayLow ? Math.min(existing.dayLow, price) : price,
              quoteStatus: status.isOpen ? 'live' : 'closed',
              dataSource: 'live',
              lastUpdated: tsIso,
              providerLabel: 'Twelve Data WebSocket',
            });
          } else {
            const assetId = `us_${rawSym.replace(/[^a-zA-Z0-9]/g, '_')}`;
            const status = getMarketStatus('us');
            const existing = liveTickStore.get(assetId);
            const prevClose = existing ? existing.priceNative - existing.changeValue : price;
            const changeVal = price - prevClose;
            const changePct = prevClose > 0 ? (changeVal / prevClose) * 100 : 0;
            queueWsBroadcast({
              assetId,
              symbol: rawSym,
              market: 'us',
              priceNative: price,
              priceUsd: price,
              priceInr: price * usdInr,
              changeValue: existing ? changeVal : 0,
              changePercent: existing ? changePct : 0,
              dayHigh: existing ? Math.max(existing.dayHigh || price, price) : price,
              dayLow: existing?.dayLow ? Math.min(existing.dayLow, price) : price,
              quoteStatus: status.isOpen ? 'live' : 'closed',
              dataSource: 'live',
              lastUpdated: tsIso,
              providerLabel: 'Twelve Data WebSocket',
            });
          }
        } catch {
          // Ignore malformed frame
        }
      });
      ws.on('close', () => {
        if (!stopReconnect && isProviderKeyUsable('twelveData', getTwelveDataApiKey())) {
          setTimeout(connectTd, 15000);
        }
      });
      ws.on('error', () => ws.close());
    };
    connectTd();
  }
}

function mergeLiveTick(asset: MarketAsset, usdInrRate: number): MarketAsset {
  const tick = liveTickStore.get(asset.assetId);
  if (!tick) return asset;
  // Use live WS tick if fresher or equal
  const assetTime = asset.lastUpdated ? Date.parse(asset.lastUpdated) : 0;
  const tickTime = Date.parse(tick.lastUpdated);
  if (Number.isFinite(tickTime) && tickTime >= assetTime) {
    return {
      ...asset,
      priceNative: tick.priceNative,
      priceUsd: tick.priceUsd ?? asset.priceUsd,
      priceInr: tick.market === 'crypto' || tick.market === 'bitcoin' || tick.market === 'us'
        ? tick.priceNative * usdInrRate
        : tick.priceInr,
      changeValue: tick.changeValue || asset.changeValue,
      changePercent: tick.changePercent || asset.changePercent,
      dayHigh: Math.max(asset.dayHigh || tick.dayHigh, tick.dayHigh),
      dayLow: asset.dayLow > 0 ? Math.min(asset.dayLow, tick.dayLow) : tick.dayLow,
      quoteStatus: tick.quoteStatus,
      dataSource: tick.dataSource,
      lastUpdated: tick.lastUpdated,
      providerLabel: tick.providerLabel,
      quotePending: false,
    };
  }
  return asset;
}

function applyFilterSortPaginate(
  assets: MarketAsset[],
  options: {
    search?: string;
    exchange?: string;
    category?: string;
    sort?: SortOption;
    page?: number;
    pageSize?: number;
  }
): {
  items: MarketAsset[];
  totalAssetsCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  categories: string[];
} {
  const categoriesSet = new Set<string>();
  assets.forEach((a) => {
    if (a.sectorOrCategory) categoriesSet.add(a.sectorOrCategory);
  });
  const categories = Array.from(categoriesSet).sort((a, b) => a.localeCompare(b));

  let filtered = assets;

  if (options.exchange && options.exchange !== 'ALL') {
    const ex = options.exchange.toUpperCase();
    filtered = filtered.filter((a) => a.exchange.toUpperCase() === ex);
  }

  if (options.category && options.category !== 'ALL') {
    filtered = filtered.filter((a) => a.sectorOrCategory === options.category);
  }

  if (options.search && options.search.trim()) {
    const q = options.search.trim().toLowerCase();
    filtered = filtered.filter(
      (a) =>
        a.symbol.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.exchange.toLowerCase().includes(q) ||
        a.sectorOrCategory.toLowerCase().includes(q)
    );
  }

  const sorted = [...filtered];
  switch (options.sort) {
    case 'name_asc':
      sorted.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case 'name_desc':
      sorted.sort((a, b) => b.name.localeCompare(a.name));
      break;
    case 'symbol_asc':
      sorted.sort((a, b) => a.symbol.localeCompare(b.symbol));
      break;
    case 'price_desc':
      sorted.sort((a, b) => b.priceInr - a.priceInr);
      break;
    case 'change_desc':
      sorted.sort((a, b) => b.changePercent - a.changePercent);
      break;
    default:
      break;
  }

  const pageSize = Math.max(6, Math.min(50, options.pageSize || 12));
  const totalAssetsCount = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalAssetsCount / pageSize));
  const page = Math.max(1, Math.min(totalPages, options.page || 1));
  const start = (page - 1) * pageSize;
  const items = sorted.slice(start, start + pageSize);

  return { items, totalAssetsCount, page, pageSize, totalPages, categories };
}

async function getCryptoMarketFeed(marketId: 'bitcoin' | 'crypto', searchQuery?: string): Promise<MarketFeedResponse> {
  const cleanSearch = searchQuery?.trim() || '';
  const cacheKey = `market_${marketId}_${cleanSearch.toLowerCase()}`;
  const marketStatus = getMarketStatus(marketId);
  const { rate: usdInrRate } = await getLiveUsdInrRate();

  const cached = marketCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      usdInrRate,
      assets: cached.data.assets.map((a) => mergeLiveTick(a, usdInrRate)),
    };
  }

  const baseDemo = getDemoCatalogForMarket(marketId).map((item) => ({
    ...item,
    priceInr: item.priceNative * usdInrRate,
    quoteStatus: 'demo' as QuoteStatus,
    lastUpdated: new Date().toISOString(),
    providerLabel: 'DEMO DATA',
  }));

  // 1) Try CoinGecko for rich directory + CoinGecko search support
  try {
    let url = '';
    if (marketId === 'bitcoin') {
      url =
        'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin&order=market_cap_desc&per_page=1&page=1&sparkline=false&price_change_percentage=24h';
    } else if (cleanSearch.length >= 2) {
      const searchRes = (await fetchJsonWithTimeout(
        `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(cleanSearch)}`,
        4500
      )) as { coins?: Array<{ id: string }> };
      const topIds = (searchRes?.coins || [])
        .slice(0, 25)
        .map((c) => c.id)
        .filter(Boolean);
      if (topIds.length === 0) {
        return {
          marketId,
          title: 'Cryptocurrency Market',
          dataSource: 'live',
          quoteStatus: 'live',
          marketStatus,
          provider: binanceWsConnected ? 'Binance WebSocket + CoinGecko Directory' : 'CoinGecko Public API',
          lastUpdated: new Date().toISOString(),
          usdInrRate,
          wsSupported: true,
          pollIntervalMs: 15_000,
          notice: `Live search across CoinGecko directory for "${cleanSearch}".`,
          assets: [],
        };
      }
      url = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(
        topIds.join(',')
      )}&order=market_cap_desc&per_page=25&page=1&sparkline=false&price_change_percentage=24h`;
    } else {
      url =
        'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&sparkline=false&price_change_percentage=24h';
    }

    const rows = (await fetchJsonWithTimeout(url, 5500)) as Array<{
      id: string;
      symbol: string;
      name: string;
      current_price: number;
      price_change_24h: number;
      price_change_percentage_24h: number;
      high_24h: number;
      low_24h: number;
      total_volume: number;
      market_cap: number;
      ath: number;
      last_updated?: string;
    }>;

    if (Array.isArray(rows) && rows.length > 0) {
      const demoById = new Map(baseDemo.map((d) => [d.coinGeckoId, d]));
      const mapped: MarketAsset[] = rows
        .filter((r) => typeof r.current_price === 'number' && r.current_price > 0)
        .map((live) => {
          const symUpper = (live.symbol || '').toUpperCase().slice(0, 24);
          const safeSym = symUpper.replace(/[^a-zA-Z0-9]/g, '_') || 'COIN';
          const existingDemo = demoById.get(live.id);
          const changeVal = typeof live.price_change_24h === 'number' ? live.price_change_24h : 0;
          const changePct =
            typeof live.price_change_percentage_24h === 'number' ? live.price_change_percentage_24h : 0;

          const baseAsset: MarketAsset = {
            assetId: marketId === 'bitcoin' ? 'bitcoin_BTC' : existingDemo?.assetId || `crypto_${safeSym}`,
            symbol: symUpper,
            name: (live.name || symUpper).slice(0, 120),
            market: marketId,
            exchange: 'Global Spot',
            sectorOrCategory: existingDemo?.sectorOrCategory || inferCryptoCategory(symUpper),
            nativeCurrency: 'USD',
            priceNative: live.current_price,
            priceUsd: live.current_price,
            priceInr: live.current_price * usdInrRate,
            changeValue: changeVal,
            changePercent: changePct,
            dayHigh: live.high_24h || live.current_price,
            dayLow: live.low_24h || live.current_price,
            prevClose: live.current_price - changeVal,
            volumeLabel: live.total_volume ? formatCompactMoney(live.total_volume, '$') : 'N/A',
            marketCapLabel: live.market_cap ? formatCompactMoney(live.market_cap, '$') : 'N/A',
            week52High: live.ath || undefined,
            lotOrUnitLabel: symUpper,
            coinGeckoId: live.id,
            dataSource: 'live',
            quoteStatus: 'live',
            lastUpdated: live.last_updated || new Date().toISOString(),
            providerLabel: 'CoinGecko API',
          };

          return mergeLiveTick(baseAsset, usdInrRate);
        });

      const response: MarketFeedResponse = {
        marketId,
        title: marketId === 'bitcoin' ? 'Bitcoin Market' : 'Cryptocurrency Market',
        dataSource: 'live',
        quoteStatus: 'live',
        marketStatus,
        provider: binanceWsConnected
          ? 'Binance WebSocket + CoinGecko API'
          : coinbaseWsConnected
            ? 'Coinbase WebSocket + CoinGecko API'
            : 'CoinGecko Public API',
        lastUpdated: new Date().toISOString(),
        usdInrRate,
        wsSupported: true,
        pollIntervalMs: 15_000,
        notice:
          marketId === 'bitcoin'
            ? 'Live BTC/USD and BTC/INR streaming via Binance WebSocket & CoinGecko.'
            : 'Live cryptocurrencies with Binance WebSocket tick streaming + CoinGecko full directory.',
        assets: mapped,
      };
      marketCache.set(cacheKey, { expiresAt: Date.now() + 45_000, data: response });
      return response;
    }
  } catch {
    // Fall through to Binance REST API if CoinGecko rate limits (HTTP 429) or fails
  }

  // 2) Fallback: Binance Public 24hr REST API (high rate limit, real-time spot prices)
  try {
    const syms =
      marketId === 'bitcoin'
        ? ['BTCUSDT']
        : DEMO_CRYPTO_LIST.filter((c) => c.symbol !== 'USDT').map((c) => `${c.symbol}USDT`);
    const binanceRows = (await fetchJsonWithTimeout(
      `https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(syms))}`,
      4500
    )) as Array<{
      symbol: string;
      lastPrice: string;
      priceChange: string;
      priceChangePercent: string;
      highPrice: string;
      lowPrice: string;
      prevClosePrice: string;
      quoteVolume: string;
      closeTime: number;
    }>;

    if (Array.isArray(binanceRows) && binanceRows.length > 0) {
      const bySym = new Map(binanceRows.map((r) => [r.symbol.replace(/USDT$/, ''), r]));
      const mapped = baseDemo
        .map((item) => {
          const b = bySym.get(item.symbol);
          if (!b) return null;
          const p = Number(b.lastPrice);
          if (!Number.isFinite(p) || p <= 0) return null;
          const updated: MarketAsset = {
            ...item,
            priceNative: p,
            priceUsd: p,
            priceInr: p * usdInrRate,
            changeValue: Number(b.priceChange || 0),
            changePercent: Number(b.priceChangePercent || 0),
            dayHigh: Number(b.highPrice || p),
            dayLow: Number(b.lowPrice || p),
            prevClose: Number(b.prevClosePrice || p),
            volumeLabel: formatCompactMoney(Number(b.quoteVolume || 0), '$'),
            dataSource: 'live',
            quoteStatus: 'live',
            lastUpdated: new Date(b.closeTime || Date.now()).toISOString(),
            providerLabel: binanceWsConnected ? 'Binance WebSocket' : 'Binance Spot API',
          };
          return mergeLiveTick(updated, usdInrRate);
        })
        .filter((x): x is MarketAsset => Boolean(x));

      if (mapped.length > 0) {
        const res: MarketFeedResponse = {
          marketId,
          title: marketId === 'bitcoin' ? 'Bitcoin Market' : 'Cryptocurrency Market',
          dataSource: 'live',
          quoteStatus: 'live',
          marketStatus,
          provider: binanceWsConnected ? 'Binance Real-Time WebSocket' : 'Binance Spot REST API',
          lastUpdated: new Date().toISOString(),
          usdInrRate,
          wsSupported: true,
          pollIntervalMs: 10_000,
          notice:
            marketId === 'bitcoin'
              ? 'Live BTC/USD and BTC/INR streaming via Binance Exchange.'
              : 'Live cryptocurrency quotes via Binance Exchange WebSocket & REST.',
          assets: mapped,
        };
        marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: res });
        return res;
      }
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Upstream crypto APIs unavailable';
    return {
      marketId,
      title: marketId === 'bitcoin' ? 'Bitcoin Market' : 'Cryptocurrency Market',
      dataSource: 'demo',
      quoteStatus: 'demo',
      marketStatus,
      provider: 'DEMO DATA (Live Crypto APIs unavailable)',
      lastUpdated: new Date().toISOString(),
      usdInrRate,
      wsSupported: false,
      pollIntervalMs: 30_000,
      apiError: `Live Crypto API unavailable (${errMsg}). Displaying labeled DEMO DATA reference values.`,
      notice: 'DEMO DATA: Live cryptocurrency feeds were unreachable. Shown values are reference samples only.',
      assets: baseDemo,
    };
  }

  return {
    marketId,
    title: marketId === 'bitcoin' ? 'Bitcoin Market' : 'Cryptocurrency Market',
    dataSource: 'demo',
    quoteStatus: 'demo',
    marketStatus,
    provider: 'DEMO DATA',
    lastUpdated: new Date().toISOString(),
    usdInrRate,
    wsSupported: false,
    pollIntervalMs: 30_000,
    apiError: 'Live crypto quotes unavailable. Displaying labeled DEMO DATA.',
    notice: 'DEMO DATA: Reference cryptocurrency values.',
    assets: baseDemo,
  };
}

async function getForexMarketFeed(): Promise<MarketFeedResponse> {
  const cacheKey = 'market_forex';
  const marketStatus = getMarketStatus('forex');
  const cached = marketCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, marketStatus };
  }

  const { rate: usdInrRate } = await getLiveUsdInrRate();

  // Priority 1: Live low-latency intraday FX quotes via Yahoo Finance (EURUSD=X, USDINR=X, etc.)
  try {
    const yahooTargets = DEMO_FOREX_PAIRS.map((pair) => ({
      key: pair.assetId,
      yahooSymbol: toYahooSymbol('forex', pair.symbol),
      marketId: 'forex' as MarketId,
    }));
    const quoteMap = await fetchYahooQuotesBatch(yahooTargets, 8);
    const liveUsdInr = quoteMap.get('forex_USD_INR')?.price || usdInrRate;

    if (quoteMap.size >= 10) {
      let newestIso = new Date(0).toISOString();
      const assets: MarketAsset[] = DEMO_FOREX_PAIRS.map((pair) => {
        const q = quoteMap.get(pair.assetId);
        if (!q) {
          return {
            ...pair,
            quoteStatus: 'demo',
            dataSource: 'demo',
            providerLabel: 'DEMO DATA (Pair quote unavailable)',
            lastUpdated: new Date().toISOString(),
          };
        }
        if (q.lastUpdatedIso > newestIso) newestIso = q.lastUpdatedIso;

        const [base] = pair.symbol.split('/');
        const baseUsdQuote =
          base === 'USD'
            ? 1
            : quoteMap.get(`forex_${base}_USD`)?.price ||
              (quoteMap.get(`forex_USD_${base}`)?.price ? 1 / quoteMap.get(`forex_USD_${base}`)!.price : 1);
        const decimals = pair.symbol.includes('JPY') || pair.symbol.includes('INR') ? 2 : 4;
        const baseInInr = base === 'USD' ? liveUsdInr : baseUsdQuote * liveUsdInr;

        const updated: MarketAsset = {
          ...pair,
          priceNative: Number(q.price.toFixed(decimals)),
          priceInr: Number(baseInInr.toFixed(2)),
          changeValue: Number(q.changeValue.toFixed(4)),
          changePercent: Number(q.changePercent.toFixed(2)),
          dayHigh: Number(q.dayHigh.toFixed(decimals)),
          dayLow: Number(q.dayLow.toFixed(decimals)),
          prevClose: Number(q.prevClose.toFixed(decimals)),
          dataSource: 'live',
          quoteStatus: q.quoteStatus,
          lastUpdated: q.lastUpdatedIso,
          providerLabel: 'Yahoo Finance FX Spot',
        };

        queueWsBroadcast({
          assetId: updated.assetId,
          symbol: updated.symbol,
          market: 'forex',
          priceNative: updated.priceNative,
          priceInr: updated.priceInr,
          changeValue: updated.changeValue,
          changePercent: updated.changePercent,
          dayHigh: updated.dayHigh,
          dayLow: updated.dayLow,
          quoteStatus: updated.quoteStatus || 'live',
          dataSource: 'live',
          lastUpdated: updated.lastUpdated || new Date().toISOString(),
          providerLabel: 'Yahoo Finance FX Spot',
        });

        return updated;
      });

      const response: MarketFeedResponse = {
        marketId: 'forex',
        title: 'Forex Market',
        dataSource: 'live',
        quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
        marketStatus,
        provider: 'Yahoo Finance Intraday FX Spot',
        lastUpdated: newestIso > new Date(0).toISOString() ? newestIso : new Date().toISOString(),
        usdInrRate: liveUsdInr,
        wsSupported: true,
        pollIntervalMs: 6_000,
        notice: marketStatus.isOpen
          ? 'Live intraday Major, Minor & Exotic/INR currency pairs (polled every 6s + WS push).'
          : 'Forex weekend close: displaying last official Friday FX closing rates.',
        assets,
      };
      marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: response });
      return response;
    }
  } catch {
    // Fallback to Frankfurter ECB FX reference rates
  }

  // Priority 2: Frankfurter ECB FX API (daily reference rates -> honestly marked delayed/reference)
  const currencies = 'EUR,GBP,JPY,INR,AUD,CAD,CHF,NZD,SGD,HKD,CNY,ZAR,MXN,BRL';
  try {
    const latest = (await fetchJsonWithTimeout(
      `https://api.frankfurter.app/latest?from=USD&to=${currencies}`
    )) as { date?: string; rates?: Record<string, number> };

    if (latest?.rates?.INR && latest?.rates?.EUR && latest?.rates?.GBP && latest?.rates?.JPY) {
      const refDate = new Date(latest.date || Date.now());
      refDate.setDate(refDate.getDate() - 4);
      const prevStr = refDate.toISOString().slice(0, 10);
      let prevRates: Record<string, number> = latest.rates;
      try {
        const hist = (await fetchJsonWithTimeout(
          `https://api.frankfurter.app/${prevStr}..?from=USD&to=${currencies}`
        )) as { rates?: Record<string, Record<string, number>> };
        const entries = hist?.rates ? Object.entries(hist.rates).sort(([a], [b]) => a.localeCompare(b)) : [];
        if (entries.length >= 2) {
          prevRates = entries[entries.length - 2][1];
        }
      } catch {
        // Keep latest
      }

      const getRate = (ratesObj: Record<string, number>, code: string): number =>
        code === 'USD' ? 1 : ratesObj[code] || 1;
      const usdInr = latest.rates.INR;
      const ecbDateIso = latest.date ? new Date(`${latest.date}T15:00:00Z`).toISOString() : new Date().toISOString();

      const assets: MarketAsset[] = DEMO_FOREX_PAIRS.map((pair) => {
        const [base, quote] = pair.symbol.split('/');
        const currBaseToUsd = 1 / getRate(latest.rates!, base);
        const currRate = getRate(latest.rates!, quote) * currBaseToUsd;
        const prevBaseToUsd = 1 / getRate(prevRates, base);
        const prevRate = getRate(prevRates, quote) * prevBaseToUsd;
        const changeVal = currRate - prevRate;
        const changePct = prevRate > 0 ? (changeVal / prevRate) * 100 : 0;
        const decimals = pair.symbol.includes('JPY') || pair.symbol.includes('INR') ? 2 : 4;
        const baseInInr = usdInr * currBaseToUsd;

        return {
          ...pair,
          priceNative: Number(currRate.toFixed(decimals)),
          priceInr: Number(baseInInr.toFixed(2)),
          changeValue: Number(changeVal.toFixed(4)),
          changePercent: Number(changePct.toFixed(2)),
          dayHigh: Number(Math.max(currRate, prevRate).toFixed(decimals)),
          dayLow: Number(Math.min(currRate, prevRate).toFixed(decimals)),
          prevClose: Number(prevRate.toFixed(decimals)),
          dataSource: 'live',
          quoteStatus: 'delayed',
          lastUpdated: ecbDateIso,
          providerLabel: 'Frankfurter ECB Reference Rate',
        };
      });

      const response: MarketFeedResponse = {
        marketId: 'forex',
        title: 'Forex Market',
        dataSource: 'live',
        quoteStatus: 'delayed',
        marketStatus,
        provider: 'Frankfurter / European Central Bank Reference FX',
        lastUpdated: ecbDateIso,
        usdInrRate: usdInr,
        wsSupported: false,
        pollIntervalMs: 60_000,
        notice: 'ECB daily reference FX rates (live intraday spot feed was unreachable).',
        assets,
      };
      marketCache.set(cacheKey, { expiresAt: Date.now() + 90_000, data: response });
      return response;
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'FX APIs unreachable';
    return {
      marketId: 'forex',
      title: 'Forex Market',
      dataSource: 'demo',
      quoteStatus: 'demo',
      marketStatus,
      provider: 'DEMO DATA (FX API unreachable)',
      lastUpdated: new Date().toISOString(),
      usdInrRate,
      wsSupported: false,
      pollIntervalMs: 30_000,
      apiError: `Live Forex API unavailable (${errMsg}). Displaying labeled DEMO DATA reference pairs.`,
      notice: 'DEMO DATA: Showing reference Forex pairs because upstream FX APIs were unreachable.',
      assets: DEMO_FOREX_PAIRS.map((p) => ({
        ...p,
        quoteStatus: 'demo',
        lastUpdated: new Date().toISOString(),
        providerLabel: 'DEMO DATA',
      })),
    };
  }

  return {
    marketId: 'forex',
    title: 'Forex Market',
    dataSource: 'demo',
    quoteStatus: 'demo',
    marketStatus,
    provider: 'DEMO DATA',
    lastUpdated: new Date().toISOString(),
    usdInrRate,
    wsSupported: false,
    pollIntervalMs: 30_000,
    apiError: 'Live Forex rates unavailable. Displaying DEMO DATA.',
    notice: 'DEMO DATA: Reference Forex pairs.',
    assets: DEMO_FOREX_PAIRS.map((p) => ({ ...p, quoteStatus: 'demo', lastUpdated: new Date().toISOString() })),
  };
}

async function getFinnhubUsDirectory(finnhubKey: string, usdInrRate: number): Promise<MarketAsset[]> {
  const cacheKey = 'dir_us_finnhub';
  const cached = directoryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const raw = await fetchJsonWithTimeout(
    `https://finnhub.io/api/v1/stock/symbol?exchange=US&token=${encodeURIComponent(finnhubKey)}`,
    7000
  );
  if (isRecord(raw) && typeof raw.error === 'string') {
    throw new Error(sanitizeErrorMessage(raw.error));
  }
  const symbols = Array.isArray(raw)
    ? (raw as Array<{ symbol?: string; description?: string; mic?: string; type?: string }>)
    : [];

  if (symbols.length === 0) return [];

  const demoBySym = new Map(DEMO_US_STOCKS.map((s) => [s.symbol, s]));
  const commonStocks = symbols
    .filter((s) => s?.symbol && s?.description && s.type === 'Common Stock' && !s.symbol.includes('^'))
    .slice(0, 2500);

  const mapped: MarketAsset[] = commonStocks.map((item) => {
    const sym = String(item.symbol || '').trim().toUpperCase().slice(0, 24);
    const existing = demoBySym.get(sym);
    if (existing) {
      return { ...existing, priceInr: existing.priceNative * usdInrRate, quotePending: true };
    }
    const exchange = item.mic === 'XNAS' ? 'NASDAQ' : 'NYSE';
    return {
      assetId: `us_${sym.replace(/[^a-zA-Z0-9]/g, '_')}`,
      symbol: sym,
      name: String(item.description || sym).trim().slice(0, 120),
      market: 'us',
      exchange,
      sectorOrCategory: 'US Equities',
      nativeCurrency: 'USD',
      priceNative: 0,
      priceUsd: 0,
      priceInr: 0,
      changeValue: 0,
      changePercent: 0,
      dayHigh: 0,
      dayLow: 0,
      prevClose: 0,
      volumeLabel: 'Finnhub US',
      marketCapLabel: 'US Listed',
      lotOrUnitLabel: 'Shares',
      quotePending: true,
      dataSource: 'live',
      quoteStatus: 'delayed',
    };
  });

  if (mapped.length > 0) {
    directoryCache.set(cacheKey, { expiresAt: Date.now() + DIRECTORY_CACHE_TTL_MS, data: mapped });
  }
  return mapped;
}

async function getTwelveDataDirectory(
  market: 'india' | 'us',
  twelveDataKey: string,
  usdInrRate: number
): Promise<{ rows: MarketAsset[]; error?: string }> {
  if (!isProviderKeyUsable('twelveData', twelveDataKey)) {
    return { rows: [], error: getProviderInvalidReason('twelveData', twelveDataKey) };
  }

  const cacheKey = `dir_${market}_twelvedata`;
  const cached = directoryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { rows: cached.data };
  }

  const exchanges = market === 'india' ? ['NSE', 'BSE'] : ['NASDAQ', 'NYSE'];
  const allRows: MarketAsset[] = [];
  const demoList = market === 'india' ? DEMO_INDIA_STOCKS : DEMO_US_STOCKS;
  const demoBySym = new Map(demoList.map((s) => [s.symbol, s]));
  let lastError: string | undefined;

  for (const ex of exchanges) {
    try {
      const resp = await fetchJsonWithTimeout(
        `https://api.twelvedata.com/stocks?exchange=${encodeURIComponent(ex)}&apikey=${encodeURIComponent(twelveDataKey)}`,
        7000
      );
      const tdErr = extractTwelveDataError(resp);
      if (tdErr) {
        lastError = tdErr;
        if (isTwelveDataAuthError(tdErr)) {
          markProviderKeyInvalid('twelveData', twelveDataKey, tdErr);
          break;
        }
        continue;
      }
      const rows = isRecord(resp) && Array.isArray(resp.data)
        ? (resp.data as Array<{ symbol?: unknown; name?: unknown; type?: unknown }>)
        : [];
      rows
        .filter((r) => isRecord(r) && typeof r.symbol === 'string' && typeof r.name === 'string')
        .slice(0, 1500)
        .forEach((r) => {
          const baseSym = String(r.symbol).trim().toUpperCase();
          const baseName = String(r.name).trim();
          if (!baseSym || !baseName) return;
          const sym =
            market === 'india' && ex === 'BSE'
              ? baseSym.endsWith('.BO')
                ? baseSym
                : `${baseSym}.BO`
              : baseSym;
          const existing = demoBySym.get(sym);
          if (existing) {
            allRows.push({ ...existing, quotePending: true });
            return;
          }
          allRows.push({
            assetId:
              market === 'india'
                ? `india_${sym.replace(/[^a-zA-Z0-9]/g, '_')}_${ex}`
                : `us_${sym.replace(/[^a-zA-Z0-9]/g, '_')}`,
            symbol: sym.slice(0, 28),
            name: (ex === 'BSE' && market === 'india' ? `${baseName} (BSE)` : baseName).slice(0, 120),
            market,
            exchange: ex,
            sectorOrCategory:
              typeof r.type === 'string' && r.type.trim()
                ? r.type.trim()
                : market === 'india'
                  ? 'Indian Equities'
                  : 'US Equities',
            nativeCurrency: market === 'india' ? 'INR' : 'USD',
            priceNative: 0,
            priceUsd: market === 'us' ? 0 : undefined,
            priceInr: market === 'us' ? 0 * usdInrRate : 0,
            changeValue: 0,
            changePercent: 0,
            dayHigh: 0,
            dayLow: 0,
            prevClose: 0,
            volumeLabel: ex,
            marketCapLabel: `${ex} Listed`,
            lotOrUnitLabel: 'Shares',
            quotePending: true,
            dataSource: 'live',
            quoteStatus: 'delayed',
          });
        });
    } catch (err) {
      lastError = sanitizeErrorMessage(err, `Twelve Data ${ex} directory error`);
      if (isTwelveDataAuthError(lastError)) {
        markProviderKeyInvalid('twelveData', twelveDataKey, lastError);
        break;
      }
    }
  }

  if (allRows.length > 0) {
    directoryCache.set(cacheKey, { expiresAt: Date.now() + DIRECTORY_CACHE_TTL_MS, data: allRows });
  }
  return { rows: allRows, error: allRows.length === 0 ? lastError : undefined };
}

async function fetchAlphaVantageQuote(
  avSymbol: string,
  alphaKey: string
): Promise<{
  price: number;
  changeValue: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  prevClose: number;
  lastUpdated: string;
} | null> {
  if (!isProviderKeyUsable('alphaVantage', alphaKey)) {
    return null;
  }

  const cacheKey = avSymbol.toUpperCase();
  const cached = alphaVantageQuoteCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (Date.now() < alphaVantageCooldownUntil) {
    throw new Error(alphaVantageCooldownReason || 'Alpha Vantage free-tier rate limit reached (1 req/sec).');
  }

  return enqueueAlphaVantage(async () => {
    const again = alphaVantageQuoteCache.get(cacheKey);
    if (again && again.expiresAt > Date.now()) {
      return again.data;
    }
    if (Date.now() < alphaVantageCooldownUntil) {
      throw new Error(alphaVantageCooldownReason || 'Alpha Vantage free-tier rate limit reached (1 req/sec).');
    }

    const raw = await fetchJsonWithTimeout(
      `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(avSymbol)}&apikey=${encodeURIComponent(alphaKey)}`,
      6000
    );

    const rawErrText = isRecord(raw)
      ? String(raw['Error Message'] || raw.Information || raw.Note || '')
      : '';
    const avErr = extractAlphaVantageError(raw);
    if (avErr) {
      if (isAlphaVantageRateLimitError(rawErrText) || isAlphaVantageRateLimitError(avErr)) {
        const isDaily = /25 requests|daily/i.test(rawErrText);
        alphaVantageCooldownUntil = Date.now() + (isDaily ? 15 * 60_000 : 90_000);
        alphaVantageCooldownReason = isDaily
          ? 'Alpha Vantage daily free-tier limit reached.'
          : 'Alpha Vantage free-tier rate limit reached (1 req/sec).';
      } else if (/invalid api|apikey/i.test(rawErrText)) {
        markProviderKeyInvalid('alphaVantage', alphaKey, 'Alpha Vantage API key is invalid.');
      }
      throw new Error(avErr);
    }

    if (!isRecord(raw) || !isRecord(raw['Global Quote'])) {
      return null;
    }
    const gq = raw['Global Quote'];
    const price = toSafePositiveNumber(gq['05. price']);
    if (price === null) return null;

    const pctStr =
      typeof gq['10. change percent'] === 'string'
        ? gq['10. change percent'].replace('%', '')
        : gq['10. change percent'];
    const parsed = {
      price,
      changeValue: toSafeNumber(gq['09. change'], 0),
      changePercent: toSafeNumber(pctStr, 0),
      dayHigh: toSafePositiveNumber(gq['03. high']) ?? price,
      dayLow: toSafePositiveNumber(gq['04. low']) ?? price,
      prevClose: toSafePositiveNumber(gq['08. previous close']) ?? price,
      lastUpdated: toSafeIsoTimestamp(gq['07. latest trading day']),
    };
    alphaVantageQuoteCache.set(cacheKey, {
      expiresAt: Date.now() + ALPHA_VANTAGE_QUOTE_TTL_MS,
      data: parsed,
    });
    return parsed;
  });
}

async function hydrateAssetPageWithYahoo(
  items: MarketAsset[],
  marketId: 'india' | 'us',
  usdInrRate: number
): Promise<MarketAsset[]> {
  const needsQuote = items.filter((item) => item.quotePending || item.dataSource === 'demo');
  if (needsQuote.length === 0) {
    return items.map((i) => mergeLiveTick(i, usdInrRate));
  }

  const targets = needsQuote.map((item) => ({
    key: item.assetId,
    yahooSymbol: toYahooSymbol(marketId, item.symbol, item.exchange),
    marketId,
  }));
  const quoteMap = await fetchYahooQuotesBatch(targets, 6);

  return items.map((item) => {
    const q = quoteMap.get(item.assetId);
    if (!q) {
      return mergeLiveTick(item, usdInrRate);
    }
    const updated: MarketAsset = {
      ...item,
      priceNative: Number(q.price.toFixed(2)),
      priceUsd: marketId === 'us' ? Number(q.price.toFixed(2)) : undefined,
      priceInr: marketId === 'us' ? Number((q.price * usdInrRate).toFixed(2)) : Number(q.price.toFixed(2)),
      changeValue: Number(q.changeValue.toFixed(2)),
      changePercent: Number(q.changePercent.toFixed(2)),
      dayHigh: Number(q.dayHigh.toFixed(2)),
      dayLow: Number(q.dayLow.toFixed(2)),
      prevClose: Number(q.prevClose.toFixed(2)),
      volumeLabel: q.volume > 0 ? formatCompactMoney(q.volume, '') : item.volumeLabel,
      quotePending: false,
      dataSource: 'live',
      quoteStatus: q.quoteStatus,
      lastUpdated: q.lastUpdatedIso,
      providerLabel: q.quoteStatus === 'closed' ? 'NSE/BSE/US Close (Yahoo API)' : 'Yahoo Finance 1m Feed',
    };

    queueWsBroadcast({
      assetId: updated.assetId,
      symbol: updated.symbol,
      market: marketId,
      priceNative: updated.priceNative,
      priceInr: updated.priceInr,
      priceUsd: updated.priceUsd,
      changeValue: updated.changeValue,
      changePercent: updated.changePercent,
      dayHigh: updated.dayHigh,
      dayLow: updated.dayLow,
      quoteStatus: updated.quoteStatus || 'delayed',
      dataSource: 'live',
      lastUpdated: updated.lastUpdated || new Date().toISOString(),
      providerLabel: updated.providerLabel || 'Yahoo Finance',
    });

    return mergeLiveTick(updated, usdInrRate);
  });
}

async function getUsStocksMarketFeed(): Promise<MarketFeedResponse> {
  const cacheKey = 'market_us';
  const marketStatus = getMarketStatus('us');
  const { rate: usdInrRate } = await getLiveUsdInrRate();
  const cached = marketCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      marketStatus,
      usdInrRate,
      assets: cached.data.assets.map((a) => mergeLiveTick(a, usdInrRate)),
    };
  }

  const finnhubKey = getFinnhubApiKey();
  const twelveDataKey = getTwelveDataApiKey();
  const alphaVantageKey = getAlphaVantageApiKey();
  let apiError: string | undefined;

  if (isProviderKeyUsable('finnhub', finnhubKey)) {
    try {
      const directory = await getFinnhubUsDirectory(finnhubKey, usdInrRate);
      const quoteTargets = DEMO_US_STOCKS.slice(0, 12);
      const quotedMap = new Map<string, MarketAsset>();

      await Promise.all(
        quoteTargets.map(async (stock) => {
          try {
            const q = (await fetchJsonWithTimeout(
              `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(stock.symbol)}&token=${encodeURIComponent(finnhubKey)}`
            )) as { c?: unknown; d?: unknown; dp?: unknown; h?: unknown; l?: unknown; pc?: unknown; t?: unknown };
            const price = toSafePositiveNumber(q?.c);
            if (price !== null) {
              quotedMap.set(stock.symbol, {
                ...stock,
                priceNative: price,
                priceUsd: price,
                priceInr: price * usdInrRate,
                changeValue: toSafeNumber(q?.d, 0),
                changePercent: toSafeNumber(q?.dp, 0),
                dayHigh: toSafePositiveNumber(q?.h) ?? price,
                dayLow: toSafePositiveNumber(q?.l) ?? price,
                prevClose: toSafePositiveNumber(q?.pc) ?? price,
                quotePending: false,
                dataSource: 'live',
                quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
                lastUpdated: toSafeIsoTimestamp(q?.t),
                providerLabel: 'Finnhub Real-Time API',
              });
            }
          } catch {
            // Skip individual quote failure
          }
        })
      );

      if (quotedMap.size > 0) {
        const baseList = directory.length > 0 ? directory : DEMO_US_STOCKS;
        const merged = baseList.map((item) => mergeLiveTick(quotedMap.get(item.symbol) || item, usdInrRate));
        const res: MarketFeedResponse = {
          marketId: 'us',
          title: 'US Stock Market',
          dataSource: 'live',
          quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
          marketStatus,
          provider: 'Finnhub US Equities + WebSocket',
          lastUpdated: new Date().toISOString(),
          usdInrRate,
          wsSupported: true,
          pollIntervalMs: 15_000,
          notice: `NYSE & NASDAQ directory (${merged.length.toLocaleString('en-US')} supported tickers) via Finnhub.`,
          assets: merged,
        };
        marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: res });
        return res;
      }
      apiError = 'Finnhub US API returned no active quotes.';
    } catch (err) {
      const msg = sanitizeErrorMessage(err, 'Unavailable');
      if (/invalid|unauthorized|api ?key/i.test(msg)) {
        markProviderKeyInvalid('finnhub', finnhubKey, msg);
      }
      apiError = `Finnhub US Stock API: ${msg}`;
    }
  }

  if (isProviderKeyUsable('twelveData', twelveDataKey)) {
    try {
      const dirResult = await getTwelveDataDirectory('us', twelveDataKey, usdInrRate);
      if (!isProviderKeyUsable('twelveData', twelveDataKey)) {
        throw new Error(dirResult.error || 'Twelve Data API key is missing or invalid.');
      }
      const directory = dirResult.rows;
      const symbols = DEMO_US_STOCKS.slice(0, 8).map((s) => s.symbol).join(',');
      const data = await fetchJsonWithTimeout(
        `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(symbols)}&apikey=${encodeURIComponent(twelveDataKey)}`
      );

      const tdTopError = extractTwelveDataError(data);
      if (tdTopError) {
        if (isTwelveDataAuthError(tdTopError)) {
          markProviderKeyInvalid('twelveData', twelveDataKey, tdTopError);
        }
        throw new Error(tdTopError);
      }

      const quotedMap = new Map<string, MarketAsset>();
      DEMO_US_STOCKS.forEach((stock) => {
        const row = resolveTwelveDataRow(data, [stock.symbol]);
        if (!row) return;
        const price = toSafePositiveNumber(row.close ?? row.price);
        if (price !== null) {
          quotedMap.set(stock.symbol, {
            ...stock,
            priceNative: price,
            priceUsd: price,
            priceInr: price * usdInrRate,
            changeValue: toSafeNumber(row.change, 0),
            changePercent: toSafeNumber(row.percent_change, 0),
            dayHigh: toSafePositiveNumber(row.high) ?? price,
            dayLow: toSafePositiveNumber(row.low) ?? price,
            prevClose: toSafePositiveNumber(row.previous_close) ?? price,
            quotePending: false,
            dataSource: 'live',
            quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
            lastUpdated: toSafeIsoTimestamp(row.datetime ?? row.timestamp),
            providerLabel: 'Twelve Data US API',
          });
        }
      });

      if (quotedMap.size > 0) {
        const baseList = directory.length > 0 ? directory : DEMO_US_STOCKS;
        const merged = baseList.map((item) => mergeLiveTick(quotedMap.get(item.symbol) || item, usdInrRate));
        const res: MarketFeedResponse = {
          marketId: 'us',
          title: 'US Stock Market',
          dataSource: 'live',
          quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
          marketStatus,
          provider: 'Twelve Data US Equities API',
          lastUpdated: new Date().toISOString(),
          usdInrRate,
          wsSupported: true,
          pollIntervalMs: 15_000,
          notice: `NYSE & NASDAQ directory (${merged.length.toLocaleString('en-US')} tickers) via Twelve Data.`,
          assets: merged,
        };
        marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: res });
        return res;
      }

      apiError = apiError || dirResult.error || 'Twelve Data US API returned no valid quotes.';
    } catch (err) {
      const msg = sanitizeErrorMessage(err, 'Unavailable');
      if (isTwelveDataAuthError(msg)) {
        markProviderKeyInvalid('twelveData', twelveDataKey, msg);
      }
      apiError = apiError ? `${apiError}; ${msg}` : msg;
    }
  }

  // Priority 3: Yahoo Finance 1m US market quotes (avoids burning Alpha Vantage 25/day & 1/sec quota)
  try {
    const firstPageHydrated = await hydrateAssetPageWithYahoo(DEMO_US_STOCKS.slice(0, 12), 'us', usdInrRate);
    const liveCount = firstPageHydrated.filter((a) => a.dataSource === 'live').length;
    if (liveCount > 0) {
      const restWithPending: MarketAsset[] = DEMO_US_STOCKS.slice(12).map((s) => ({
        ...s,
        priceInr: s.priceNative * usdInrRate,
        quotePending: true,
        quoteStatus: 'demo',
      }));
      const combined = [...firstPageHydrated, ...restWithPending];
      const latestQuote = firstPageHydrated.find((a) => a.dataSource === 'live');
      const resolvedStatus: QuoteStatus = marketStatus.isOpen
        ? latestQuote?.quoteStatus || 'live'
        : 'closed';

      const baseNotice = marketStatus.isOpen
        ? 'Real-time / low-latency NYSE & NASDAQ quotes via Yahoo Finance (polled every 15s + WS push).'
        : 'US Market is CLOSED. Showing official last trading session closing values (not live intraday).';
      const invalidTd = getProviderInvalidReason('twelveData', twelveDataKey);
      const notice = invalidTd
        ? `${invalidTd} Live quotes active via Yahoo Finance.`
        : baseNotice;

      const res: MarketFeedResponse = {
        marketId: 'us',
        title: 'US Stock Market',
        dataSource: 'live',
        quoteStatus: resolvedStatus,
        marketStatus,
        provider: 'Yahoo Finance NYSE/NASDAQ Intraday API',
        lastUpdated: latestQuote?.lastUpdated || new Date().toISOString(),
        usdInrRate,
        wsSupported: true,
        pollIntervalMs: 6_000,
        notice,
        assets: combined,
      };
      marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: res });
      return res;
    }
  } catch (err) {
    const msg = sanitizeErrorMessage(err, 'Network error');
    apiError = apiError ? `${apiError}; Yahoo US feed: ${msg}` : `US Stock API unavailable: ${msg}`;
  }

  // Priority 4: Alpha Vantage US Equities Backup (serialized >= 1.2s per call + cached)
  if (isProviderKeyUsable('alphaVantage', alphaVantageKey) && Date.now() >= alphaVantageCooldownUntil) {
    try {
      const avTargets = DEMO_US_STOCKS.slice(0, 2);
      const quotedMap = new Map<string, MarketAsset>();
      for (const stock of avTargets) {
        const q = await fetchAlphaVantageQuote(stock.symbol, alphaVantageKey);
        if (q) {
          quotedMap.set(stock.symbol, {
            ...stock,
            priceNative: q.price,
            priceUsd: q.price,
            priceInr: q.price * usdInrRate,
            changeValue: q.changeValue,
            changePercent: q.changePercent,
            dayHigh: q.dayHigh,
            dayLow: q.dayLow,
            prevClose: q.prevClose,
            quotePending: false,
            dataSource: 'live',
            quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
            lastUpdated: q.lastUpdated,
            providerLabel: 'Alpha Vantage US API',
          });
        }
      }
      if (quotedMap.size > 0) {
        const merged = DEMO_US_STOCKS.map((item) => {
          const quoted = quotedMap.get(item.symbol);
          return quoted
            ? mergeLiveTick(quoted, usdInrRate)
            : { ...item, priceInr: item.priceNative * usdInrRate, quotePending: true, quoteStatus: 'demo' as QuoteStatus };
        });
        const res: MarketFeedResponse = {
          marketId: 'us',
          title: 'US Stock Market',
          dataSource: 'live',
          quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
          marketStatus,
          provider: 'Alpha Vantage US Equities API',
          lastUpdated: new Date().toISOString(),
          usdInrRate,
          wsSupported: false,
          pollIntervalMs: 30_000,
          notice: 'US NYSE & NASDAQ quotes powered by Alpha Vantage backup feed.',
          assets: merged,
        };
        marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: res });
        return res;
      }
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      apiError = apiError ? `${apiError}; ${msg}` : msg;
    }
  }

  const demoAssets: MarketAsset[] = DEMO_US_STOCKS.map((s) => ({
    ...s,
    priceInr: s.priceNative * usdInrRate,
    quoteStatus: 'demo',
    lastUpdated: new Date().toISOString(),
    providerLabel: 'DEMO DATA',
  }));
  return {
    marketId: 'us',
    title: 'US Stock Market',
    dataSource: 'demo',
    quoteStatus: 'demo',
    marketStatus,
    provider: 'DEMO DATA (Upstream US Stock API unavailable)',
    lastUpdated: new Date().toISOString(),
    usdInrRate,
    wsSupported: false,
    pollIntervalMs: 30_000,
    apiError: apiError || 'Live US Stock API unavailable. Displaying clearly labeled DEMO DATA.',
    notice: 'DEMO DATA: Upstream US market feeds were unreachable.',
    assets: demoAssets,
  };
}

async function getIndiaStocksMarketFeed(): Promise<MarketFeedResponse> {
  const cacheKey = 'market_india';
  const marketStatus = getMarketStatus('india');
  const { rate: usdInrRate } = await getLiveUsdInrRate();
  const cached = marketCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ...cached.data,
      marketStatus,
      usdInrRate,
      assets: cached.data.assets.map((a) => mergeLiveTick(a, usdInrRate)),
    };
  }

  const twelveDataKey = getTwelveDataApiKey();
  const alphaVantageKey = getAlphaVantageApiKey();
  let indices: MarketIndex[] = DEMO_INDIA_INDICES;
  let apiError: string | undefined;

  if (isProviderKeyUsable('twelveData', twelveDataKey)) {
    try {
      const dirResult = await getTwelveDataDirectory('india', twelveDataKey, usdInrRate);
      if (!isProviderKeyUsable('twelveData', twelveDataKey)) {
        throw new Error(dirResult.error || 'Twelve Data API key is missing or invalid.');
      }
      const directory = dirResult.rows;
      const symbols = [
        ...DEMO_INDIA_STOCKS.slice(0, 8).map((s) =>
          s.exchange === 'NSE' ? `${s.symbol}:NSE` : `${s.symbol.replace('.BO', '')}:BSE`
        ),
        'NIFTY:NSE',
        'SENSEX:BSE',
        'CNX100:NSE',
        'CNX500:NSE',
      ].join(',');

      const data = await fetchJsonWithTimeout(
        `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(symbols)}&apikey=${encodeURIComponent(twelveDataKey)}`
      );

      const tdTopError = extractTwelveDataError(data);
      if (tdTopError) {
        if (isTwelveDataAuthError(tdTopError)) {
          markProviderKeyInvalid('twelveData', twelveDataKey, tdTopError);
        }
        throw new Error(tdTopError);
      }

      const indexKeyMap: Record<string, string> = {
        NIFTY50: 'NIFTY:NSE',
        SENSEX: 'SENSEX:BSE',
        NIFTY100: 'CNX100:NSE',
        NIFTY500: 'CNX500:NSE',
      };

      const indexStatus: QuoteStatus = marketStatus.isOpen ? 'live' : 'closed';
      indices = DEMO_INDIA_INDICES.map((idx) => {
        const key = indexKeyMap[idx.symbol];
        const row = key ? resolveTwelveDataRow(data, [key, idx.symbol]) : null;
        if (!row) return idx;
        const val = toSafePositiveNumber(row.close ?? row.price);
        if (val === null) return idx;
        return {
          ...idx,
          value: val,
          pointsChange: toSafeNumber(row.change, 0),
          changePercent: toSafeNumber(row.percent_change, 0),
          dayHigh: toSafePositiveNumber(row.high) ?? val,
          dayLow: toSafePositiveNumber(row.low) ?? val,
          prevClose: toSafePositiveNumber(row.previous_close) ?? val,
          dataSource: 'live',
          quoteStatus: indexStatus,
          lastUpdated: toSafeIsoTimestamp(row.datetime ?? row.timestamp),
          providerLabel: 'Twelve Data NSE/BSE',
        };
      });

      const quotedMap = new Map<string, MarketAsset>();
      DEMO_INDIA_STOCKS.forEach((stock) => {
        const key = stock.exchange === 'NSE' ? `${stock.symbol}:NSE` : `${stock.symbol.replace('.BO', '')}:BSE`;
        const row = resolveTwelveDataRow(data, [key, stock.symbol]);
        if (!row) return;
        const price = toSafePositiveNumber(row.close ?? row.price);
        if (price !== null) {
          quotedMap.set(stock.assetId, {
            ...stock,
            priceNative: price,
            priceInr: price,
            changeValue: toSafeNumber(row.change, 0),
            changePercent: toSafeNumber(row.percent_change, 0),
            dayHigh: toSafePositiveNumber(row.high) ?? price,
            dayLow: toSafePositiveNumber(row.low) ?? price,
            prevClose: toSafePositiveNumber(row.previous_close) ?? price,
            quotePending: false,
            dataSource: 'live',
            quoteStatus: indexStatus,
            lastUpdated: toSafeIsoTimestamp(row.datetime ?? row.timestamp),
            providerLabel: 'Twelve Data NSE/BSE',
          });
        }
      });

      const liveIndicesCount = indices.filter((i) => i.dataSource === 'live').length;
      if (quotedMap.size > 0 || liveIndicesCount > 0) {
        const baseList = directory.length > 0 ? directory : DEMO_INDIA_STOCKS;
        const merged = baseList.map((item) => mergeLiveTick(quotedMap.get(item.assetId) || item, usdInrRate));
        const res: MarketFeedResponse = {
          marketId: 'india',
          title: 'Indian Stock Market (NSE & BSE)',
          dataSource: 'live',
          quoteStatus: indexStatus,
          marketStatus,
          provider: 'Twelve Data NSE/BSE API',
          lastUpdated: new Date().toISOString(),
          usdInrRate,
          wsSupported: true,
          pollIntervalMs: 15_000,
          notice: `NSE & BSE directory (${merged.length.toLocaleString('en-IN')} symbols) via Twelve Data.`,
          indices,
          assets: merged,
        };
        marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: res });
        return res;
      }

      apiError = dirResult.error || 'Twelve Data NSE/BSE quotes unavailable for current API plan; falling back to live Yahoo feed.';
    } catch (err) {
      const msg = sanitizeErrorMessage(err, 'Unavailable');
      if (isTwelveDataAuthError(msg)) {
        markProviderKeyInvalid('twelveData', twelveDataKey, msg);
      }
      apiError = msg;
    }
  }

  // Priority 2: Yahoo Finance NSE & BSE live/closed indices + stocks (low-latency 1m API)
  try {
    const indexTargets = DEMO_INDIA_INDICES.map((idx) => ({
      key: idx.indexId,
      yahooSymbol: toYahooSymbol('india', idx.symbol, idx.exchange),
      marketId: 'india' as MarketId,
    }));
    const idxQuoteMap = await fetchYahooQuotesBatch(indexTargets, 4);

    indices = DEMO_INDIA_INDICES.map((idx) => {
      const q = idxQuoteMap.get(idx.indexId);
      if (!q) return idx;
      const updatedIdx: MarketIndex = {
        ...idx,
        value: Number(q.price.toFixed(2)),
        pointsChange: Number(q.changeValue.toFixed(2)),
        changePercent: Number(q.changePercent.toFixed(2)),
        dayHigh: Number(q.dayHigh.toFixed(2)),
        dayLow: Number(q.dayLow.toFixed(2)),
        prevClose: Number(q.prevClose.toFixed(2)),
        dataSource: 'live',
        quoteStatus: q.quoteStatus,
        lastUpdated: q.lastUpdatedIso,
        providerLabel: q.quoteStatus === 'closed' ? 'NSE/BSE Session Close (Yahoo API)' : 'Yahoo Finance 1m Index',
      };

      const simId = updatedIdx.assetId || `india_INDEX_${updatedIdx.symbol}`;
      queueWsBroadcast({
        assetId: simId,
        symbol: updatedIdx.symbol,
        market: 'india',
        priceNative: updatedIdx.value,
        priceInr: updatedIdx.value,
        changeValue: updatedIdx.pointsChange,
        changePercent: updatedIdx.changePercent,
        dayHigh: updatedIdx.dayHigh,
        dayLow: updatedIdx.dayLow,
        quoteStatus: q.quoteStatus,
        dataSource: 'live',
        lastUpdated: q.lastUpdatedIso,
        providerLabel: updatedIdx.providerLabel || 'Yahoo Finance',
      });

      return updatedIdx;
    });

    const firstPageHydrated = await hydrateAssetPageWithYahoo(DEMO_INDIA_STOCKS.slice(0, 12), 'india', usdInrRate);
    const liveStocks = firstPageHydrated.filter((a) => a.dataSource === 'live').length;
    const liveIndices = indices.filter((i) => i.dataSource === 'live').length;

    if (liveStocks > 0 || liveIndices > 0) {
      const restPending: MarketAsset[] = DEMO_INDIA_STOCKS.slice(12).map((s) => ({
        ...s,
        quotePending: true,
        quoteStatus: 'demo',
      }));
      const combined = [...firstPageHydrated, ...restPending];
      const latestTs = indices.find((i) => i.dataSource === 'live')?.lastUpdated || new Date().toISOString();
      const overallStatus: QuoteStatus = marketStatus.isOpen
        ? indices[0]?.quoteStatus || 'delayed'
        : 'closed';

      const baseNotice = marketStatus.isOpen
        ? 'NSE & BSE stocks and NIFTY 50 / SENSEX / NIFTY 100 / NIFTY 500 via low-latency 1m API.'
        : 'NSE & BSE are CLOSED (09:15–15:30 IST). Showing official last session closing values, not live intraday.';
      const invalidTd = getProviderInvalidReason('twelveData', twelveDataKey);
      const notice = invalidTd
        ? `${invalidTd} Live NSE/BSE quotes active via Yahoo Finance.`
        : baseNotice;

      const res: MarketFeedResponse = {
        marketId: 'india',
        title: 'Indian Stock Market (NSE & BSE)',
        dataSource: 'live',
        quoteStatus: overallStatus,
        marketStatus,
        provider: 'Yahoo Finance NSE & BSE API',
        lastUpdated: latestTs,
        usdInrRate,
        wsSupported: true,
        pollIntervalMs: 6_000,
        notice,
        indices,
        assets: combined,
      };
      marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: res });
      return res;
    }
  } catch (err) {
    const msg = sanitizeErrorMessage(err, 'Network error');
    apiError = apiError ? `${apiError}; Yahoo NSE/BSE feed: ${msg}` : `Indian Market API unavailable: ${msg}`;
  }

  // Priority 3: Alpha Vantage NSE/BSE Backup (serialized >= 1.2s per call + cached)
  if (isProviderKeyUsable('alphaVantage', alphaVantageKey) && Date.now() >= alphaVantageCooldownUntil) {
    try {
      const avTargets = DEMO_INDIA_STOCKS.slice(0, 2);
      const quotedMap = new Map<string, MarketAsset>();
      for (const stock of avTargets) {
        const avSym = stock.exchange === 'BSE' ? `${stock.symbol.replace('.BO', '')}.BSE` : `${stock.symbol}.NS`;
        const q = await fetchAlphaVantageQuote(avSym, alphaVantageKey);
        if (q) {
          quotedMap.set(stock.assetId, {
            ...stock,
            priceNative: q.price,
            priceInr: q.price,
            changeValue: q.changeValue,
            changePercent: q.changePercent,
            dayHigh: q.dayHigh,
            dayLow: q.dayLow,
            prevClose: q.prevClose,
            quotePending: false,
            dataSource: 'live',
            quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
            lastUpdated: q.lastUpdated,
            providerLabel: 'Alpha Vantage NSE/BSE API',
          });
        }
      }
      if (quotedMap.size > 0) {
        const merged = DEMO_INDIA_STOCKS.map((item) => {
          const quoted = quotedMap.get(item.assetId);
          return quoted
            ? mergeLiveTick(quoted, usdInrRate)
            : { ...item, quotePending: true, quoteStatus: 'demo' as QuoteStatus };
        });
        const res: MarketFeedResponse = {
          marketId: 'india',
          title: 'Indian Stock Market (NSE & BSE)',
          dataSource: 'live',
          quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
          marketStatus,
          provider: 'Alpha Vantage NSE/BSE API',
          lastUpdated: new Date().toISOString(),
          usdInrRate,
          wsSupported: false,
          pollIntervalMs: 30_000,
          notice: 'Indian NSE/BSE stock quotes powered by Alpha Vantage backup feed.',
          indices,
          assets: merged,
        };
        marketCache.set(cacheKey, { expiresAt: Date.now() + FEED_CACHE_TTL_MS, data: res });
        return res;
      }
    } catch (err) {
      const msg = sanitizeErrorMessage(err);
      apiError = apiError ? `${apiError}; ${msg}` : msg;
    }
  }

  return {
    marketId: 'india',
    title: 'Indian Stock Market (NSE & BSE)',
    dataSource: 'demo',
    quoteStatus: 'demo',
    marketStatus,
    provider: 'DEMO DATA (Upstream NSE/BSE API unavailable)',
    lastUpdated: new Date().toISOString(),
    usdInrRate,
    wsSupported: false,
    pollIntervalMs: 30_000,
    apiError: apiError || 'Live NSE/BSE feed unavailable. Displaying clearly labeled DEMO DATA.',
    notice: 'DEMO DATA: Upstream NSE/BSE feed unreachable. Values shown are reference samples.',
    indices,
    assets: DEMO_INDIA_STOCKS.map((s) => ({ ...s, quoteStatus: 'demo', lastUpdated: new Date().toISOString() })),
  };
}

async function getMarketFeed(marketId: MarketId, searchQuery?: string): Promise<MarketFeedResponse> {
  switch (marketId) {
    case 'india':
      return getIndiaStocksMarketFeed();
    case 'us':
      return getUsStocksMarketFeed();
    case 'forex':
      return getForexMarketFeed();
    case 'bitcoin':
      return getCryptoMarketFeed('bitcoin');
    case 'crypto':
      return getCryptoMarketFeed('crypto', searchQuery);
  }
}

async function resolveSingleAssetQuote(
  marketId: MarketId,
  symbol: string
): Promise<{ asset: MarketAsset | null; apiError?: string }> {
  const cleanSym = symbol.trim();
  const { rate: usdInrRate } = await getLiveUsdInrRate();
  const marketStatus = getMarketStatus(marketId);

  // Support Simulated Indian Index Details Page (NIFTY50, SENSEX, NIFTY100, NIFTY500)
  if (marketId === 'india') {
    const cleanIndexSym = cleanSym.replace(/^INDIA_INDEX_/i, '').toUpperCase();
    const feed = await getIndiaStocksMarketFeed();
    const matchedIdx = feed.indices?.find(
      (idx) =>
        idx.symbol.toUpperCase() === cleanIndexSym ||
        idx.indexId.toLowerCase() === cleanSym.toLowerCase() ||
        (idx.assetId || '').toLowerCase() === cleanSym.toLowerCase()
    );
    if (matchedIdx) {
      return {
        asset: {
          assetId: matchedIdx.assetId || `india_INDEX_${matchedIdx.symbol}`,
          symbol: matchedIdx.symbol,
          name: `${matchedIdx.name} (Simulated Index)`,
          market: 'india',
          exchange: `${matchedIdx.exchange} Index`,
          sectorOrCategory: 'Simulated Index',
          nativeCurrency: 'INR',
          priceNative: matchedIdx.value,
          priceInr: matchedIdx.value,
          changeValue: matchedIdx.pointsChange,
          changePercent: matchedIdx.changePercent,
          dayHigh: matchedIdx.dayHigh,
          dayLow: matchedIdx.dayLow,
          prevClose: matchedIdx.prevClose,
          volumeLabel: 'Index Benchmark',
          marketCapLabel: `${matchedIdx.exchange} Benchmark`,
          lotOrUnitLabel: 'Index Units (Simulated)',
          quotePending: false,
          dataSource: matchedIdx.dataSource,
          quoteStatus: matchedIdx.quoteStatus || (matchedIdx.dataSource === 'live' ? 'closed' : 'demo'),
          lastUpdated: matchedIdx.lastUpdated || feed.lastUpdated,
          providerLabel: matchedIdx.providerLabel || feed.provider,
          isSimulatedIndex: true,
        },
        apiError: feed.apiError,
      };
    }
  }

  const cacheKey = `single_${marketId}_${cleanSym.toLowerCase()}`;
  const cached = singleQuoteCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { asset: mergeLiveTick(cached.data, usdInrRate) };
  }

  const feed = await getMarketFeed(marketId, marketId === 'crypto' ? cleanSym : undefined);
  const found = feed.assets.find(
    (a) => a.symbol.toLowerCase() === cleanSym.toLowerCase() || a.assetId.toLowerCase() === cleanSym.toLowerCase()
  );

  if (!found) {
    return { asset: null, apiError: feed.apiError };
  }

  if (found.quotePending || (found.dataSource === 'demo' && (marketId === 'india' || marketId === 'us'))) {
    const finnhubKey = getFinnhubApiKey();
    const twelveDataKey = getTwelveDataApiKey();
    const alphaVantageKey = getAlphaVantageApiKey();
    let singleErr: string | undefined;

    if (marketId === 'us' && isProviderKeyUsable('finnhub', finnhubKey)) {
      try {
        const q = (await fetchJsonWithTimeout(
          `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(found.symbol)}&token=${encodeURIComponent(finnhubKey)}`
        )) as { c?: unknown; d?: unknown; dp?: unknown; h?: unknown; l?: unknown; pc?: unknown; t?: unknown };
        const price = toSafePositiveNumber(q?.c);
        if (price !== null) {
          const updated: MarketAsset = {
            ...found,
            priceNative: price,
            priceUsd: price,
            priceInr: price * usdInrRate,
            changeValue: toSafeNumber(q?.d, 0),
            changePercent: toSafeNumber(q?.dp, 0),
            dayHigh: toSafePositiveNumber(q?.h) ?? price,
            dayLow: toSafePositiveNumber(q?.l) ?? price,
            prevClose: toSafePositiveNumber(q?.pc) ?? price,
            quotePending: false,
            dataSource: 'live',
            quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
            lastUpdated: toSafeIsoTimestamp(q?.t),
            providerLabel: 'Finnhub API',
          };
          singleQuoteCache.set(cacheKey, { expiresAt: Date.now() + QUOTE_CACHE_TTL_MS, data: updated });
          return { asset: updated };
        }
      } catch (err) {
        const msg = sanitizeErrorMessage(err);
        if (/invalid|unauthorized|api ?key/i.test(msg)) {
          markProviderKeyInvalid('finnhub', finnhubKey, msg);
        }
        singleErr = msg;
      }
    }

    if (isProviderKeyUsable('twelveData', twelveDataKey)) {
      try {
        const tdSym =
          marketId === 'india'
            ? found.exchange === 'BSE'
              ? `${found.symbol.replace('.BO', '')}:BSE`
              : `${found.symbol}:NSE`
            : found.symbol;
        const payload = await fetchJsonWithTimeout(
          `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(tdSym)}&apikey=${encodeURIComponent(twelveDataKey)}`
        );
        const tdErr = extractTwelveDataError(payload);
        if (tdErr) {
          if (isTwelveDataAuthError(tdErr)) {
            markProviderKeyInvalid('twelveData', twelveDataKey, tdErr);
          }
          throw new Error(tdErr);
        }
        const row = resolveTwelveDataRow(payload, [tdSym, found.symbol]);
        const price = row ? toSafePositiveNumber(row.close ?? row.price) : null;
        if (row && price !== null) {
          const updated: MarketAsset = {
            ...found,
            priceNative: price,
            priceUsd: marketId === 'us' ? price : undefined,
            priceInr: marketId === 'us' ? price * usdInrRate : price,
            changeValue: toSafeNumber(row.change, 0),
            changePercent: toSafeNumber(row.percent_change, 0),
            dayHigh: toSafePositiveNumber(row.high) ?? price,
            dayLow: toSafePositiveNumber(row.low) ?? price,
            prevClose: toSafePositiveNumber(row.previous_close) ?? price,
            quotePending: false,
            dataSource: 'live',
            quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
            lastUpdated: toSafeIsoTimestamp(row.datetime ?? row.timestamp),
            providerLabel: 'Twelve Data API',
          };
          singleQuoteCache.set(cacheKey, { expiresAt: Date.now() + QUOTE_CACHE_TTL_MS, data: updated });
          return { asset: updated };
        }
      } catch (err) {
        const msg = sanitizeErrorMessage(err);
        if (isTwelveDataAuthError(msg)) {
          markProviderKeyInvalid('twelveData', twelveDataKey, msg);
        }
        singleErr = singleErr ? `${singleErr}; ${msg}` : msg;
      }
    }

    if (marketId === 'india' || marketId === 'us') {
      const yq = await fetchYahooQuote(toYahooSymbol(marketId, found.symbol, found.exchange), marketId);
      if (yq) {
        const updated: MarketAsset = {
          ...found,
          priceNative: Number(yq.price.toFixed(2)),
          priceUsd: marketId === 'us' ? Number(yq.price.toFixed(2)) : undefined,
          priceInr: marketId === 'us' ? Number((yq.price * usdInrRate).toFixed(2)) : Number(yq.price.toFixed(2)),
          changeValue: Number(yq.changeValue.toFixed(2)),
          changePercent: Number(yq.changePercent.toFixed(2)),
          dayHigh: Number(yq.dayHigh.toFixed(2)),
          dayLow: Number(yq.dayLow.toFixed(2)),
          prevClose: Number(yq.prevClose.toFixed(2)),
          volumeLabel: yq.volume > 0 ? formatCompactMoney(yq.volume, '') : found.volumeLabel,
          quotePending: false,
          dataSource: 'live',
          quoteStatus: yq.quoteStatus,
          lastUpdated: yq.lastUpdatedIso,
          providerLabel: yq.quoteStatus === 'closed' ? 'Session Close (Yahoo API)' : 'Yahoo Finance 1m Feed',
        };
        singleQuoteCache.set(cacheKey, { expiresAt: Date.now() + QUOTE_CACHE_TTL_MS, data: updated });
        return { asset: updated };
      }

      if (isProviderKeyUsable('alphaVantage', alphaVantageKey) && Date.now() >= alphaVantageCooldownUntil) {
        try {
          const avSym =
            marketId === 'india'
              ? found.exchange === 'BSE'
                ? `${found.symbol.replace('.BO', '')}.BSE`
                : `${found.symbol}.NS`
              : found.symbol;
          const q = await fetchAlphaVantageQuote(avSym, alphaVantageKey);
          if (q) {
            const updated: MarketAsset = {
              ...found,
              priceNative: q.price,
              priceUsd: marketId === 'us' ? q.price : undefined,
              priceInr: marketId === 'us' ? q.price * usdInrRate : q.price,
              changeValue: q.changeValue,
              changePercent: q.changePercent,
              dayHigh: q.dayHigh,
              dayLow: q.dayLow,
              prevClose: q.prevClose,
              quotePending: false,
              dataSource: 'live',
              quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
              lastUpdated: q.lastUpdated,
              providerLabel: 'Alpha Vantage API',
            };
            singleQuoteCache.set(cacheKey, { expiresAt: Date.now() + QUOTE_CACHE_TTL_MS, data: updated });
            return { asset: updated };
          }
        } catch (err) {
          const msg = sanitizeErrorMessage(err);
          singleErr = singleErr ? `${singleErr}; ${msg}` : msg;
        }
      }

      return {
        asset: found,
        apiError: singleErr || `Live quote unavailable for ${found.symbol} from upstream market API.`,
      };
    }
  }

  return { asset: mergeLiveTick(found, usdInrRate), apiError: feed.apiError };
}

function formatChartLabel(tsMs: number, timeframe: ChartTimeframe, marketId: MarketId): string {
  const d = new Date(tsMs);
  const isIntraday = ['1m', '3m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe);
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

function aggregateHourlyTo4hServer(points: ChartPoint[], marketId: MarketId): ChartPoint[] {
  const bucketMs = 4 * 60 * 60_000;
  const buckets = new Map<number, ChartPoint>();
  const sorted = [...points].sort((a, b) => a.timestamp - b.timestamp);
  for (const pt of sorted) {
    const bucketTs = Math.floor(pt.timestamp / bucketMs) * bucketMs;
    const existing = buckets.get(bucketTs);
    if (!existing) {
      buckets.set(bucketTs, {
        timestamp: bucketTs,
        label: formatChartLabel(bucketTs, '4h', marketId),
        open: pt.open,
        high: pt.high,
        low: pt.low,
        close: pt.close,
        volume: pt.volume,
      });
    } else {
      existing.high = Math.max(existing.high, pt.high);
      existing.low = Math.min(existing.low, pt.low);
      existing.close = pt.close;
      if (typeof pt.volume === 'number' && Number.isFinite(pt.volume)) {
        existing.volume = (existing.volume ?? 0) + pt.volume;
      }
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.timestamp - b.timestamp);
}

async function getChartFeed(
  marketId: MarketId,
  symbol: string,
  timeframe: ChartTimeframe,
  currency: 'INR' | 'USD' | 'FX',
  beforeTs?: number
): Promise<ChartFeedResponse> {
  const hasBefore = typeof beforeTs === 'number' && Number.isFinite(beforeTs) && beforeTs > 0;
  const cacheKey = hasBefore
    ? `chart_${marketId}_${symbol}_${timeframe}_${currency}_b${Math.floor(beforeTs! / 60_000)}`
    : `chart_${marketId}_${symbol}_${timeframe}_${currency}`;
  const isIntraday = ['1m', '3m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe);
  const cached = chartCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const { rate: usdInrRate } = await getLiveUsdInrRate();
  const marketStatus = getMarketStatus(marketId);

  // 1) Binance Public Klines for Bitcoin & Crypto (supports true 1m, 3m, 5m, 15m, 30m, 1h, 4h, 1D, 1W, 1M, 3M, 1Y)
  if (marketId === 'bitcoin' || marketId === 'crypto') {
    const cleanSym = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const binanceIntervalMap: Record<ChartTimeframe, { interval: string; limit: number }> = {
      '1m': { interval: '1m', limit: 500 },
      '3m': { interval: '3m', limit: 500 },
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
    const cfg = binanceIntervalMap[timeframe];
    try {
      const endTimeParam = hasBefore ? `&endTime=${Math.floor(beforeTs! - 1)}` : '';
      const klines = (await fetchJsonWithTimeout(
        `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(cleanSym)}USDT&interval=${cfg.interval}&limit=${cfg.limit}${endTimeParam}`,
        5200
      )) as Array<[number, string, string, string, string, string]>;

      if (Array.isArray(klines) && klines.length > 0) {
        const mult = currency === 'INR' ? usdInrRate : 1;
        const points: ChartPoint[] = klines.map((k) => {
          const vol = Number(k[5]);
          return {
            timestamp: k[0],
            label: formatChartLabel(k[0], timeframe, marketId),
            open: Number(k[1]) * mult,
            high: Number(k[2]) * mult,
            low: Number(k[3]) * mult,
            close: Number(k[4]) * mult,
            volume: Number.isFinite(vol) && vol >= 0 ? vol : undefined,
          };
        });
        const hasVolume = points.some((p) => typeof p.volume === 'number' && p.volume > 0);
        const res: ChartFeedResponse = {
          marketId,
          symbol: cleanSym,
          timeframe,
          currency,
          dataSource: 'live',
          quoteStatus: 'live',
          provider: `Binance ${timeframe} Candlestick API`,
          lastUpdated: new Date(points[points.length - 1].timestamp).toISOString(),
          hasVolume,
          hasMore: klines.length >= Math.min(cfg.limit, 100),
          points,
        };
        chartCache.set(cacheKey, {
          expiresAt: Date.now() + (hasBefore ? 300_000 : isIntraday ? 3_000 : 90_000),
          data: res,
        });
        return res;
      }
    } catch {
      // Fallback to Yahoo / CoinGecko below
    }
  }

  // 1.5) Twelve Data /time_series when configured (US, India, Forex)
  const twelveDataKey = getTwelveDataApiKey();
  if (!hasBefore && isProviderKeyUsable('twelveData', twelveDataKey) && (marketId === 'india' || marketId === 'us' || marketId === 'forex')) {
    const tdIntervalMap: Record<ChartTimeframe, { interval: string; outputsize: number }> = {
      '1m': { interval: '1min', outputsize: 180 },
      '3m': { interval: '3min', outputsize: 180 },
      '5m': { interval: '5min', outputsize: 180 },
      '15m': { interval: '15min', outputsize: 180 },
      '30m': { interval: '30min', outputsize: 180 },
      '1h': { interval: '1h', outputsize: 180 },
      '4h': { interval: '4h', outputsize: 240 },
      '1D': { interval: '15min', outputsize: 140 },
      '1W': { interval: '1h', outputsize: 180 },
      '1M': { interval: '1day', outputsize: 120 },
      '3M': { interval: '1day', outputsize: 150 },
      '1Y': { interval: '1day', outputsize: 260 },
    };
    const tdCfg = tdIntervalMap[timeframe];
    const cleanUpper = symbol.trim().toUpperCase();
    const tdSym =
      marketId === 'india'
        ? cleanUpper === 'NIFTY50'
          ? 'NIFTY:NSE'
          : cleanUpper === 'SENSEX'
            ? 'SENSEX:BSE'
            : cleanUpper === 'NIFTY100'
              ? 'CNX100:NSE'
              : cleanUpper === 'NIFTY500'
                ? 'CNX500:NSE'
                : cleanUpper.endsWith('.BO')
                  ? `${cleanUpper.replace('.BO', '')}:BSE`
                  : `${cleanUpper}:NSE`
        : cleanUpper;
    try {
      const json = await fetchJsonWithTimeout(
        `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(tdSym)}&interval=${tdCfg.interval}&outputsize=${tdCfg.outputsize}&apikey=${encodeURIComponent(twelveDataKey)}`,
        5500
      );
      const tdErr = extractTwelveDataError(json);
      if (tdErr) {
        if (isTwelveDataAuthError(tdErr)) {
          markProviderKeyInvalid('twelveData', twelveDataKey, tdErr);
        }
      } else if (isRecord(json) && Array.isArray(json.values) && json.values.length >= 2) {
        const mult = marketId === 'us' && currency === 'INR' ? usdInrRate : 1;
        const rawRows = [...json.values].reverse();
        const points: ChartPoint[] = [];
        for (const r of rawRows) {
          if (!isRecord(r)) continue;
          const close = toSafePositiveNumber(r.close);
          if (close === null) continue;
          const open = toSafePositiveNumber(r.open) ?? close;
          const high = toSafePositiveNumber(r.high) ?? Math.max(open, close);
          const low = toSafePositiveNumber(r.low) ?? Math.min(open, close);
          const vol = toSafePositiveNumber(r.volume);
          const iso = toSafeIsoTimestamp(r.datetime);
          const tsMs = Date.parse(iso);
          points.push({
            timestamp: tsMs,
            label: formatChartLabel(tsMs, timeframe, marketId),
            open: open * mult,
            high: high * mult,
            low: low * mult,
            close: close * mult,
            volume: vol !== null ? vol : undefined,
          });
        }
        if (points.length >= 2) {
          const hasVolume = points.some((p) => typeof p.volume === 'number' && p.volume > 0);
          const res: ChartFeedResponse = {
            marketId,
            symbol,
            timeframe,
            currency,
            dataSource: 'live',
            quoteStatus: marketStatus.isOpen ? 'live' : 'closed',
            provider: `Twelve Data (${timeframe} interval)`,
            lastUpdated: new Date(points[points.length - 1].timestamp).toISOString(),
            hasVolume,
            points,
          };
          chartCache.set(cacheKey, {
            expiresAt: Date.now() + (isIntraday ? (marketStatus.isOpen ? 3_000 : 60_000) : 120_000),
            data: res,
          });
          return res;
        }
      }
    } catch {
      // Fallback to Yahoo / Alpha Vantage below
    }
  }

  // 2) Yahoo Finance v8 Chart (Indian indices/stocks, US stocks, Forex pairs, and fallback Crypto)
  const yahooIntervalMap: Record<ChartTimeframe, { interval: string; range: string; pageSpanSec: number; canPage: boolean }> = {
    '1m': { interval: '1m', range: '7d', pageSpanSec: 7 * 86_400, canPage: true },
    '3m': { interval: '2m', range: '5d', pageSpanSec: 5 * 86_400, canPage: true },
    '5m': { interval: '5m', range: '1mo', pageSpanSec: 28 * 86_400, canPage: true },
    '15m': { interval: '15m', range: '1mo', pageSpanSec: 28 * 86_400, canPage: true },
    '30m': { interval: '30m', range: '1mo', pageSpanSec: 28 * 86_400, canPage: true },
    '1h': { interval: '60m', range: '3mo', pageSpanSec: 90 * 86_400, canPage: true },
    '4h': { interval: '60m', range: '6mo', pageSpanSec: 180 * 86_400, canPage: true },
    '1D': { interval: '1d', range: '5y', pageSpanSec: 5 * 365 * 86_400, canPage: true },
    '1W': { interval: '1wk', range: '10y', pageSpanSec: 10 * 365 * 86_400, canPage: true },
    '1M': { interval: '1mo', range: 'max', pageSpanSec: 20 * 365 * 86_400, canPage: false },
    '3M': { interval: '1d', range: '2y', pageSpanSec: 2 * 365 * 86_400, canPage: true },
    '1Y': { interval: '1wk', range: '10y', pageSpanSec: 10 * 365 * 86_400, canPage: true },
  };
  const yCfg = yahooIntervalMap[timeframe];
  const ySym = toYahooSymbol(marketId, symbol);

  const tryYahooSymbols = marketId === 'india' && !symbol.includes('.') && !['NIFTY50', 'SENSEX', 'NIFTY100', 'NIFTY500'].includes(symbol.toUpperCase())
    ? [ySym, `${symbol.trim().toUpperCase()}.BO`]
    : [ySym];

  const yahooRangeQuery = hasBefore
    ? (() => {
        const p2 = Math.floor(beforeTs! / 1000) - 1;
        const p1 = Math.max(0, p2 - yCfg.pageSpanSec);
        return `period1=${p1}&period2=${p2}`;
      })()
    : `range=${yCfg.range}`;

  for (const candidateSym of tryYahooSymbols) {
    if (hasBefore && !yCfg.canPage) break;
    try {
      const json = (await fetchJsonWithTimeout(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(candidateSym)}?interval=${yCfg.interval}&${yahooRangeQuery}`,
        5800
      )) as {
        chart?: {
          result?: Array<{
            meta?: { regularMarketTime?: number; exchangeDataDelayedBy?: number };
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
      };

      const r = json?.chart?.result?.[0];
      const tsArr = r?.timestamp || [];
      const q = r?.indicators?.quote?.[0];
      if (tsArr.length > 2 && q?.close) {
        const mult =
          (marketId === 'us' || marketId === 'bitcoin' || marketId === 'crypto') && currency === 'INR'
            ? usdInrRate
            : 1;

        const rawPoints: ChartPoint[] = [];
        for (let i = 0; i < tsArr.length; i++) {
          const close = q.close[i];
          if (typeof close !== 'number' || !Number.isFinite(close) || close <= 0) continue;
          const open = typeof q.open?.[i] === 'number' && q.open[i]! > 0 ? q.open[i]! : close;
          const high = typeof q.high?.[i] === 'number' && q.high[i]! > 0 ? q.high[i]! : Math.max(open, close);
          const low = typeof q.low?.[i] === 'number' && q.low[i]! > 0 ? q.low[i]! : Math.min(open, close);
          const rawVol = q.volume?.[i];
          const volume = typeof rawVol === 'number' && Number.isFinite(rawVol) && rawVol >= 0 ? rawVol : undefined;
          const tsMs = tsArr[i] * 1000;
          rawPoints.push({
            timestamp: tsMs,
            label: formatChartLabel(tsMs, timeframe, marketId),
            open: open * mult,
            high: high * mult,
            low: low * mult,
            close: close * mult,
            volume,
          });
        }

        // Yahoo Finance v8 does not support interval=4h directly, so aggregate 60m bars into 4h OHLCV candles
        const normalizedPoints =
          timeframe === '4h' ? aggregateHourlyTo4hServer(rawPoints, marketId) : rawPoints;
        // Keep deep historical window (up to 1000 candles) for true TradingView scroll-back, indicators & zoom
        const filteredPoints = hasBefore
          ? normalizedPoints.filter((pt) => pt.timestamp < beforeTs!)
          : normalizedPoints;
        const points = filteredPoints.length > 1000 ? filteredPoints.slice(-1000) : filteredPoints;
        if (points.length >= 1) {
          const chartQuoteStatus: QuoteStatus = !marketStatus.isOpen
            ? 'closed'
            : (r?.meta?.exchangeDataDelayedBy ?? 0) > 0
              ? 'delayed'
              : 'live';
          const lastTs = r?.meta?.regularMarketTime
            ? new Date(r.meta.regularMarketTime * 1000).toISOString()
            : new Date(points[points.length - 1].timestamp).toISOString();
          const hasVolume = points.some((p) => typeof p.volume === 'number' && p.volume > 0);

          const res: ChartFeedResponse = {
            marketId,
            symbol,
            timeframe,
            currency,
            dataSource: 'live',
            quoteStatus: chartQuoteStatus,
            provider: `Yahoo Finance (${timeframe} interval)`,
            lastUpdated: lastTs,
            hasVolume,
            hasMore: yCfg.canPage && points.length >= 3,
            points,
          };
          chartCache.set(cacheKey, {
            expiresAt: Date.now() + (hasBefore ? 300_000 : isIntraday ? (marketStatus.isOpen ? 3_000 : 60_000) : 120_000),
            data: res,
          });
          return res;
        }
      }
    } catch {
      // Try next candidate or fallback
    }
  }

  // 3) CoinGecko historical fallback for non-Binance altcoins
  if (marketId === 'bitcoin' || marketId === 'crypto') {
    const feed = await getMarketFeed(marketId, symbol);
    const asset = feed.assets.find((a) => a.symbol.toLowerCase() === symbol.toLowerCase());
    if (asset?.coinGeckoId) {
      const days = timeframe === '4h' ? '14' : timeframe === '1W' ? '7' : timeframe === '1M' ? '30' : timeframe === '3M' ? '90' : timeframe === '1Y' ? '365' : '1';
      const vs = currency === 'INR' ? 'inr' : 'usd';
      try {
        const data = (await fetchJsonWithTimeout(
          `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(asset.coinGeckoId)}/market_chart?vs_currency=${vs}&days=${days}`
        )) as { prices?: [number, number][]; total_volumes?: [number, number][] };
        if (Array.isArray(data?.prices) && data.prices.length > 4) {
          const raw = isIntraday ? data.prices.slice(-120) : data.prices;
          const vols = Array.isArray(data.total_volumes)
            ? isIntraday
              ? data.total_volumes.slice(-120)
              : data.total_volumes
            : [];
          const step = Math.max(1, Math.floor(raw.length / 120));
          const sampledIndices: number[] = [];
          for (let idx = 0; idx < raw.length; idx++) {
            if (idx % step === 0 || idx === raw.length - 1) sampledIndices.push(idx);
          }
          const points: ChartPoint[] = sampledIndices.map((rawIdx, pos) => {
            const [ts, p] = raw[rawIdx];
            const prev = pos === 0 ? p : raw[sampledIndices[pos - 1]][1];
            const volEntry = vols[rawIdx];
            const vol = volEntry && typeof volEntry[1] === 'number' && Number.isFinite(volEntry[1]) ? volEntry[1] : undefined;
            return {
              timestamp: ts,
              label: formatChartLabel(ts, timeframe, marketId),
              open: prev,
              high: Math.max(p, prev) * 1.002,
              low: Math.min(p, prev) * 0.998,
              close: p,
              volume: vol,
            };
          });
          const hasVolume = points.some((p) => typeof p.volume === 'number' && p.volume > 0);
          const res: ChartFeedResponse = {
            marketId,
            symbol: asset.symbol,
            timeframe,
            currency,
            dataSource: 'live',
            quoteStatus: 'live',
            provider: 'CoinGecko Market Chart',
            lastUpdated: new Date(points[points.length - 1].timestamp).toISOString(),
            hasVolume,
            points,
          };
          chartCache.set(cacheKey, { expiresAt: Date.now() + 90_000, data: res });
          return res;
        }
      } catch {
        // Error returned below without inventing prices
      }
    }
  }

  // 4) Frankfurter FX historical fallback for multi-day FX ranges
  if (marketId === 'forex' && !hasBefore && ['4h', '1D', '1W', '1M', '3M', '1Y'].includes(timeframe)) {
    const [base, quote] = symbol.split('/');
    if (base && quote) {
      const daysBack = timeframe === '4h' ? 90 : timeframe === '1D' ? 365 : timeframe === '1W' ? 730 : timeframe === '1M' ? 1460 : timeframe === '3M' ? 365 : 730;
      const start = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      try {
        const hist = (await fetchJsonWithTimeout(
          `https://api.frankfurter.app/${start}..?from=${encodeURIComponent(base)}&to=${encodeURIComponent(quote)}`
        )) as { rates?: Record<string, Record<string, number>> };
        const entries = hist?.rates ? Object.entries(hist.rates).sort(([a], [b]) => a.localeCompare(b)) : [];
        if (entries.length >= 4) {
          const step = Math.max(1, Math.floor(entries.length / 400));
          const sampled = entries.filter((_, i) => i % step === 0 || i === entries.length - 1);
          const points: ChartPoint[] = sampled.map(([dateStr, r], idx) => {
            const val = r[quote];
            const prevVal = idx === 0 ? val : sampled[idx - 1][1][quote] || val;
            const ts = new Date(dateStr).getTime();
            return {
              timestamp: ts,
              label: formatChartLabel(ts, timeframe, marketId),
              open: prevVal,
              high: Math.max(val, prevVal) * 1.001,
              low: Math.min(val, prevVal) * 0.999,
              close: val,
            };
          });
          const res: ChartFeedResponse = {
            marketId,
            symbol,
            timeframe,
            currency,
            dataSource: 'live',
            quoteStatus: 'delayed',
            provider: 'Frankfurter ECB Historical Series',
            lastUpdated: new Date(points[points.length - 1].timestamp).toISOString(),
            hasVolume: false,
            points,
          };
          chartCache.set(cacheKey, { expiresAt: Date.now() + 180_000, data: res });
          return res;
        }
      } catch {
        // Error returned below
      }
    }
  }

  // 5) Alpha Vantage daily fallback when configured (US, India, Forex)
  const alphaVantageKey = getAlphaVantageApiKey();
  if (
    isProviderKeyUsable('alphaVantage', alphaVantageKey) &&
    Date.now() >= alphaVantageCooldownUntil &&
    (marketId === 'us' || marketId === 'india' || marketId === 'forex')
  ) {
    try {
      let avUrl = '';
      let seriesKey = '';
      if (marketId === 'forex') {
        const [fromCurr, toCurr] = symbol.split('/');
        if (fromCurr && toCurr) {
          avUrl = `https://www.alphavantage.co/query?function=FX_DAILY&from_symbol=${encodeURIComponent(fromCurr)}&to_symbol=${encodeURIComponent(toCurr)}&apikey=${encodeURIComponent(alphaVantageKey)}`;
          seriesKey = 'Time Series FX (Daily)';
        }
      } else {
        const cleanUpper = symbol.trim().toUpperCase();
        const avSym =
          marketId === 'india'
            ? cleanUpper.endsWith('.BO')
              ? `${cleanUpper.replace('.BO', '')}.BSE`
              : `${cleanUpper}.NS`
            : cleanUpper;
        avUrl = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(avSym)}&apikey=${encodeURIComponent(alphaVantageKey)}`;
        seriesKey = 'Time Series (Daily)';
      }

      if (avUrl && seriesKey) {
        const avRaw = await enqueueAlphaVantage(async () => {
          if (Date.now() < alphaVantageCooldownUntil) {
            return null;
          }
          return fetchJsonWithTimeout(avUrl, 6000);
        });
        if (avRaw) {
          const avErr = extractAlphaVantageError(avRaw);
          if (avErr && isAlphaVantageRateLimitError(avErr)) {
            alphaVantageCooldownUntil = Date.now() + 90_000;
            alphaVantageCooldownReason = avErr;
          }
          const rawSeries = isRecord(avRaw) ? avRaw[seriesKey] : null;
          if (!avErr && isRecord(rawSeries)) {
            const entries = Object.entries(rawSeries)
              .sort(([a], [b]) => a.localeCompare(b))
              .slice(-120);
            const mult = marketId === 'us' && currency === 'INR' ? usdInrRate : 1;
            const points: ChartPoint[] = [];
            for (const [dateStr, row] of entries) {
              if (!isRecord(row)) continue;
              const close = toSafePositiveNumber(row['4. close']);
              if (close === null) continue;
              const open = toSafePositiveNumber(row['1. open']) ?? close;
              const high = toSafePositiveNumber(row['2. high']) ?? Math.max(open, close);
              const low = toSafePositiveNumber(row['3. low']) ?? Math.min(open, close);
              const vol = toSafePositiveNumber(row['5. volume']);
              const tsMs = Date.parse(toSafeIsoTimestamp(dateStr));
              points.push({
                timestamp: tsMs,
                label: formatChartLabel(tsMs, timeframe, marketId),
                open: open * mult,
                high: high * mult,
                low: low * mult,
                close: close * mult,
                volume: vol !== null ? vol : undefined,
              });
            }
            if (points.length >= 2) {
              const hasVolume = points.some((p) => typeof p.volume === 'number' && p.volume > 0);
              const res: ChartFeedResponse = {
                marketId,
                symbol,
                timeframe,
                currency,
                dataSource: 'live',
                quoteStatus: 'delayed',
                provider: 'Alpha Vantage Daily Series',
                lastUpdated: new Date(points[points.length - 1].timestamp).toISOString(),
                hasVolume,
                points,
              };
              chartCache.set(cacheKey, { expiresAt: Date.now() + 180_000, data: res });
              return res;
            }
          }
        }
      }
    } catch {
      // Fall through to unavailable response below
    }
  }

  // Strictly NO invented chart candles when all upstream chart APIs are unavailable
  return {
    marketId,
    symbol,
    timeframe,
    currency,
    dataSource: 'demo',
    quoteStatus: 'demo',
    provider: 'Upstream Chart API Unavailable',
    lastUpdated: new Date().toISOString(),
    hasVolume: false,
    apiError: `Real ${timeframe} chart data for ${symbol} is temporarily unavailable from upstream market providers.`,
    points: [],
  };
}

let backgroundPollRunning = false;
function startBackgroundPoller() {
  setInterval(async () => {
    if (backgroundPollRunning || !wss || wss.clients.size === 0) return;
    backgroundPollRunning = true;
    try {
      const fxStatus = getMarketStatus('forex');
      const usStatus = getMarketStatus('us');
      const indiaStatus = getMarketStatus('india');
      const tasks: Promise<unknown>[] = [];

      if (fxStatus.isOpen) {
        marketCache.delete('market_forex');
        tasks.push(getForexMarketFeed());
      }
      if (usStatus.isOpen) {
        marketCache.delete('market_us');
        tasks.push(getUsStocksMarketFeed());
      }
      if (indiaStatus.isOpen) {
        marketCache.delete('market_india');
        tasks.push(getIndiaStocksMarketFeed());
      }
      if (tasks.length > 0) {
        await Promise.allSettled(tasks);
      }
      flushWsUpdates();
    } catch {
      // Ignore transient poll error
    } finally {
      backgroundPollRunning = false;
    }
  }, BACKGROUND_POLL_INTERVAL_MS);
}

async function startServer() {
  const app = express();
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin &&
      (origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('https://localhost:') ||
        origin === 'capacitor://localhost' ||
        origin === 'ionic://localhost' ||
        origin.endsWith('.run.app'))
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    const finnhub = isProviderKeyUsable('finnhub', getFinnhubApiKey());
    const twelveData = isProviderKeyUsable('twelveData', getTwelveDataApiKey());
    const alphaVantage = isProviderKeyUsable('alphaVantage', getAlphaVantageApiKey());

    res.json({
      status: 'ok',
      appName: 'Stock View 360',
      wsConnectedClients: wss?.clients.size || 0,
      configuredApis: {
        finnhub,
        twelveData,
        alphaVantage,
        coinGeckoPublic: true,
        frankfurterFxPublic: true,
      },
      upstreamStreams: {
        binanceWebSocket: binanceWsConnected,
        coinbaseWebSocket: coinbaseWsConnected,
        finnhubKey: finnhub,
        twelveDataKey: twelveData,
        alphaVantageKey: alphaVantage,
        yahooIntradayPublic: true,
        frankfurterFxPublic: true,
      },
    });
  });

  app.get('/api/markets/overview', async (_req, res) => {
    try {
      const [india, us, forex, bitcoin, crypto] = await Promise.all([
        getMarketFeed('india'),
        getMarketFeed('us'),
        getMarketFeed('forex'),
        getMarketFeed('bitcoin'),
        getMarketFeed('crypto'),
      ]);

      const btc = bitcoin.assets[0] || DEMO_BITCOIN;
      const nifty = india.indices?.[0];
      const topIndia = india.assets[0] || DEMO_INDIA_STOCKS[0];
      const topUs = us.assets[0] || DEMO_US_STOCKS[0];
      const topFx = forex.assets.find((f) => f.symbol === 'USD/INR') || forex.assets[0] || DEMO_FOREX_PAIRS[0];
      const topEth = crypto.assets.find((c) => c.symbol === 'ETH') || DEMO_CRYPTO_LIST[1];

      const overview: MarketOverviewSummary = {
        usdInrRate: forex.usdInrRate || DEFAULT_USD_INR_RATE,
        lastUpdated: new Date().toISOString(),
        markets: [
          {
            marketId: 'india',
            label: 'Indian Stock Market',
            subtitle: 'NIFTY 50, SENSEX & NSE/BSE',
            dataSource: india.dataSource,
            quoteStatus: india.quoteStatus,
            marketStatus: india.marketStatus,
            provider: india.provider,
            lastUpdated: nifty?.lastUpdated || india.lastUpdated,
            headlineSymbol: nifty ? nifty.name : topIndia.symbol,
            headlinePrice: nifty
              ? nifty.value.toLocaleString('en-IN', { maximumFractionDigits: 2 })
              : `₹${topIndia.priceInr.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
            headlineChangePercent: nifty ? nifty.changePercent : topIndia.changePercent,
            assetCount: india.assets.length,
          },
          {
            marketId: 'us',
            label: 'US Stock Market',
            subtitle: 'NASDAQ & NYSE Leaders',
            dataSource: us.dataSource,
            quoteStatus: us.quoteStatus,
            marketStatus: us.marketStatus,
            provider: us.provider,
            lastUpdated: topUs.lastUpdated || us.lastUpdated,
            headlineSymbol: topUs.symbol,
            headlinePrice: `$${topUs.priceNative.toFixed(2)}`,
            headlineChangePercent: topUs.changePercent,
            assetCount: us.assets.length,
          },
          {
            marketId: 'forex',
            label: 'Forex Market',
            subtitle: 'Major, Minor & Exotic Pairs',
            dataSource: forex.dataSource,
            quoteStatus: forex.quoteStatus,
            marketStatus: forex.marketStatus,
            provider: forex.provider,
            lastUpdated: topFx.lastUpdated || forex.lastUpdated,
            headlineSymbol: topFx.symbol,
            headlinePrice: `₹${topFx.priceNative.toFixed(2)}`,
            headlineChangePercent: topFx.changePercent,
            assetCount: forex.assets.length,
          },
          {
            marketId: 'bitcoin',
            label: 'Bitcoin Market',
            subtitle: 'BTC in INR & USD',
            dataSource: bitcoin.dataSource,
            quoteStatus: bitcoin.quoteStatus,
            marketStatus: bitcoin.marketStatus,
            provider: bitcoin.provider,
            lastUpdated: btc.lastUpdated || bitcoin.lastUpdated,
            headlineSymbol: 'BTC',
            headlinePrice: `₹${Math.round(btc.priceInr).toLocaleString('en-IN')}`,
            headlineChangePercent: btc.changePercent,
            assetCount: 1,
          },
          {
            marketId: 'crypto',
            label: 'Crypto Market',
            subtitle: 'ETH, SOL, XRP & Top Coins',
            dataSource: crypto.dataSource,
            quoteStatus: crypto.quoteStatus,
            marketStatus: crypto.marketStatus,
            provider: crypto.provider,
            lastUpdated: topEth.lastUpdated || crypto.lastUpdated,
            headlineSymbol: topEth.symbol,
            headlinePrice: `$${topEth.priceNative.toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
            headlineChangePercent: topEth.changePercent,
            assetCount: crypto.assets.length,
          },
        ],
      };
      res.json(overview);
    } catch (error) {
      res.status(500).json({
        error: 'Unable to load market overview',
        details: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  app.get('/api/markets/:marketId', async (req, res) => {
    const marketId = req.params.marketId as MarketId;
    if (!['india', 'us', 'forex', 'bitcoin', 'crypto'].includes(marketId)) {
      res.status(400).json({ error: 'Invalid market category requested.' });
      return;
    }

    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const exchange = typeof req.query.exchange === 'string' ? req.query.exchange : 'ALL';
    const category = typeof req.query.category === 'string' ? req.query.category : 'ALL';
    const sort = (typeof req.query.sort === 'string' ? req.query.sort : 'default') as SortOption;
    const hasPagination = req.query.page !== undefined || req.query.pageSize !== undefined;
    const page = Number(req.query.page) || 1;
    const pageSize = Number(req.query.pageSize) || 12;

    try {
      const feed = await getMarketFeed(marketId, marketId === 'crypto' ? search : undefined);

      if (!hasPagination && !search && exchange === 'ALL' && category === 'ALL' && sort === 'default') {
        res.json({
          ...feed,
          totalAssetsCount: feed.assets.length,
          page: 1,
          pageSize: feed.assets.length,
          totalPages: 1,
          categories: Array.from(new Set(feed.assets.map((a) => a.sectorOrCategory).filter(Boolean))).sort(),
        });
        return;
      }

      const paged = applyFilterSortPaginate(feed.assets, {
        search,
        exchange,
        category,
        sort,
        page,
        pageSize,
      });

      let pageItems = paged.items;
      if ((marketId === 'india' || marketId === 'us') && pageItems.some((i) => i.quotePending)) {
        pageItems = await hydrateAssetPageWithYahoo(pageItems, marketId, feed.usdInrRate);
      }

      res.json({
        ...feed,
        assets: pageItems,
        totalAssetsCount: paged.totalAssetsCount,
        page: paged.page,
        pageSize: paged.pageSize,
        totalPages: paged.totalPages,
        categories: paged.categories,
      });
    } catch (error) {
      res.status(500).json({
        error: 'Unable to fetch market quotes',
        details: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  app.post('/api/markets/quotes/batch', async (req, res) => {
    const rawAssets = Array.isArray(req.body?.assets) ? req.body.assets : [];
    const safeAssets = rawAssets
      .filter(
        (item: unknown): item is { assetId: string; market: MarketId; symbol: string; exchange?: string } =>
          Boolean(item && typeof item === 'object') &&
          typeof (item as { assetId?: unknown }).assetId === 'string' &&
          typeof (item as { symbol?: unknown }).symbol === 'string' &&
          ['india', 'us', 'forex', 'bitcoin', 'crypto'].includes(String((item as { market?: unknown }).market))
      )
      .slice(0, 25);

    if (safeAssets.length === 0) {
      res.json({ updates: [] });
      return;
    }

    try {
      const { rate: usdInrRate } = await getLiveUsdInrRate();
      const updates: WsQuoteUpdate[] = [];
      const yahooTargets: Array<{
        key: string;
        yahooSymbol: string;
        marketId: MarketId;
        assetId: string;
        symbol: string;
      }> = [];

      for (const item of safeAssets) {
        if (item.market === 'bitcoin' || item.market === 'crypto') {
          const tick = liveTickStore.get(item.assetId);
          if (tick && tick.priceInr > 0 && tick.priceNative > 0) {
            updates.push(tick);
            continue;
          }
        }
        yahooTargets.push({
          key: item.assetId,
          yahooSymbol: toYahooSymbol(item.market, item.symbol, item.exchange),
          marketId: item.market,
          assetId: item.assetId,
          symbol: item.symbol,
        });
      }

      if (yahooTargets.length > 0) {
        const quoteMap = await fetchYahooQuotesBatch(yahooTargets, 6);
        for (const t of yahooTargets) {
          const q = quoteMap.get(t.key);
          if (!q || !Number.isFinite(q.price) || q.price <= 0) continue;
          const isFx = t.marketId === 'forex';
          const isUs = t.marketId === 'us';
          const isCrypto = t.marketId === 'crypto' || t.marketId === 'bitcoin';
          const decimals = isFx ? (t.symbol.includes('JPY') || t.symbol.includes('INR') ? 2 : 4) : 2;
          const priceNative = Number(q.price.toFixed(decimals));
          const priceInr = isUs || isCrypto
            ? Number((q.price * usdInrRate).toFixed(2))
            : isFx
              ? t.symbol.toUpperCase().endsWith('/INR')
                ? Number(q.price.toFixed(2))
                : Number((q.price * usdInrRate).toFixed(2))
              : Number(q.price.toFixed(2));
          const update: WsQuoteUpdate = {
            assetId: t.assetId,
            symbol: t.symbol,
            market: t.marketId,
            priceNative,
            priceUsd: isUs || isCrypto ? priceNative : undefined,
            priceInr,
            changeValue: Number(q.changeValue.toFixed(isFx ? 4 : 2)),
            changePercent: Number(q.changePercent.toFixed(2)),
            dayHigh: Number(q.dayHigh.toFixed(decimals)),
            dayLow: Number(q.dayLow.toFixed(decimals)),
            quoteStatus: q.quoteStatus,
            dataSource: 'live',
            lastUpdated: q.lastUpdatedIso,
            providerLabel: q.quoteStatus === 'closed' ? 'Session Close (Yahoo API)' : 'Yahoo Finance 1m Live',
          };
          updates.push(update);
          queueWsBroadcast(update);
        }
        flushWsUpdates();
      }

      res.json({ updates, usdInrRate });
    } catch (error) {
      res.status(500).json({
        error: 'Unable to refresh batch quotes',
        details: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  app.get('/api/asset/:marketId/:symbol', async (req, res) => {
    const marketId = req.params.marketId as MarketId;
    const symbol = req.params.symbol;
    if (!['india', 'us', 'forex', 'bitcoin', 'crypto'].includes(marketId)) {
      res.status(400).json({ error: 'Invalid market category.' });
      return;
    }
    try {
      const result = await resolveSingleAssetQuote(marketId, symbol);
      if (!result.asset) {
        res.status(404).json({ error: `Asset ${symbol} was not found in ${marketId} market.` });
        return;
      }
      res.json(result);
    } catch (error) {
      res.status(500).json({
        error: 'Unable to fetch asset details',
        details: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  app.get('/api/chart/:marketId/:symbol', async (req, res) => {
    const marketId = req.params.marketId as MarketId;
    const symbol = req.params.symbol;
    const validRanges: ChartTimeframe[] = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M', '3M', '1Y'];
    const timeframe = (validRanges.includes(String(req.query.range) as ChartTimeframe)
      ? req.query.range
      : '5m') as ChartTimeframe;
    const currency = (['INR', 'USD', 'FX'].includes(String(req.query.currency))
      ? req.query.currency
      : marketId === 'india'
        ? 'INR'
        : marketId === 'forex'
          ? 'FX'
          : 'USD') as 'INR' | 'USD' | 'FX';

    if (!['india', 'us', 'forex', 'bitcoin', 'crypto'].includes(marketId)) {
      res.status(400).json({ error: 'Invalid market category for chart.' });
      return;
    }

    const rawBefore = Number(req.query.before);
    const beforeTs = Number.isFinite(rawBefore) && rawBefore > 0 ? rawBefore : undefined;

    try {
      const chart = await getChartFeed(marketId, symbol, timeframe, currency, beforeTs);
      res.json(chart);
    } catch (error) {
      res.status(500).json({
        error: 'Unable to load chart history',
        details: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  // =========================================================================
  // BACKEND POSITION MANAGEMENT & DEMO TRADING CALCULATION ENGINE APIs
  // Strictly virtual educational simulator (no real funds / brokerage orders)
  // =========================================================================

  function resolveServerQuote(rawQuote: Partial<QuoteInput> | undefined): QuoteInput | null {
    if (!rawQuote || !rawQuote.assetId || !rawQuote.symbol || !rawQuote.market) {
      return null;
    }
    const safeAssetId = sanitizeId(rawQuote.assetId);
    const liveTick = liveTickStore.get(safeAssetId);
    if (liveTick && liveTick.priceInr > 0 && liveTick.priceNative > 0) {
      return {
        assetId: safeAssetId,
        symbol: rawQuote.symbol,
        name: rawQuote.name || rawQuote.symbol,
        market: rawQuote.market,
        exchange: rawQuote.exchange || rawQuote.market.toUpperCase(),
        nativeCurrency: rawQuote.nativeCurrency || (rawQuote.market === 'india' ? 'INR' : rawQuote.market === 'forex' ? 'FX' : 'USD'),
        priceNative: liveTick.priceNative,
        priceInr: liveTick.priceInr,
        changePercent: liveTick.changePercent,
        dataSource: liveTick.dataSource,
      };
    }

    const singleCached = singleQuoteCache.get(`single_${rawQuote.market}_${rawQuote.symbol.toLowerCase()}`)?.data;
    if (singleCached && !singleCached.quotePending && singleCached.priceInr > 0) {
      return {
        assetId: safeAssetId,
        symbol: singleCached.symbol,
        name: singleCached.name,
        market: singleCached.market,
        exchange: singleCached.exchange,
        nativeCurrency: singleCached.nativeCurrency,
        priceNative: singleCached.priceNative,
        priceInr: singleCached.priceInr,
        changePercent: singleCached.changePercent,
        dataSource: singleCached.dataSource,
      };
    }

    if (
      typeof rawQuote.priceNative === 'number' &&
      Number.isFinite(rawQuote.priceNative) &&
      rawQuote.priceNative > 0 &&
      typeof rawQuote.priceInr === 'number' &&
      Number.isFinite(rawQuote.priceInr) &&
      rawQuote.priceInr > 0
    ) {
      return {
        assetId: safeAssetId,
        symbol: rawQuote.symbol,
        name: rawQuote.name || rawQuote.symbol,
        market: rawQuote.market,
        exchange: rawQuote.exchange || rawQuote.market.toUpperCase(),
        nativeCurrency: rawQuote.nativeCurrency || (rawQuote.market === 'india' ? 'INR' : rawQuote.market === 'forex' ? 'FX' : 'USD'),
        priceNative: rawQuote.priceNative,
        priceInr: rawQuote.priceInr,
        changePercent: rawQuote.changePercent,
        dataSource: rawQuote.dataSource === 'live' ? 'live' : 'demo',
      };
    }
    return null;
  }

  function validateAuthenticatedUid(rawUid: unknown): string | null {
    if (typeof rawUid !== 'string') return null;
    const trimmed = rawUid.trim();
    if (!trimmed || trimmed === 'guest_demo_trader' || trimmed === 'browse') {
      return null;
    }
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(trimmed)) {
      return null;
    }
    return trimmed;
  }

  app.post('/api/demo/orders/execute', (req, res) => {
    try {
      const body = req.body as {
        uid?: string;
        virtualBalanceInr?: number;
        realizedPnlInr?: number;
        positions?: DemoPosition[];
        pendingOrders?: DemoTrade[];
        quote?: Partial<QuoteInput>;
        side?: 'BUY' | 'SELL';
        quantity?: number;
        orderType?: OrderType;
        limitPriceNative?: number;
        stopLossNative?: number | null;
        takeProfitNative?: number | null;
      };

      const uid = validateAuthenticatedUid(body?.uid);
      if (!uid) {
        res.status(401).json({
          ok: false,
          errorCode: 'ERR_AUTH_REQUIRED',
          message: 'Please log in and verify your email before placing demo trades.',
        });
        return;
      }

      const positions = Array.isArray(body.positions) ? body.positions : [];
      const pendingOrders = Array.isArray(body.pendingOrders) ? body.pendingOrders : [];
      if (
        positions.some((p) => p?.uid && p.uid !== uid) ||
        pendingOrders.some((o) => o?.uid && o.uid !== uid)
      ) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_UID_MISMATCH',
          message: 'Cross-user portfolio access is not permitted.',
        });
        return;
      }

      const quote = resolveServerQuote(body?.quote);
      if (!quote) {
        res.status(400).json({ ok: false, errorCode: 'ERR_QUOTE_UNAVAILABLE', message: 'Valid asset quote is required.' });
        return;
      }
      if (body.side !== 'BUY' && body.side !== 'SELL') {
        res.status(400).json({ ok: false, errorCode: 'ERR_INVALID_SIDE', message: 'Order side must be BUY or SELL.' });
        return;
      }

      const result = calculateExecuteDemoOrder({
        uid,
        virtualBalanceInr: Number(body.virtualBalanceInr ?? 0),
        realizedPnlInr: Number(body.realizedPnlInr ?? 0),
        positions,
        pendingOrders,
        quote,
        side: body.side,
        quantity: Number(body.quantity),
        orderType: body.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET',
        limitPriceNative: body.limitPriceNative,
        stopLossNative: body.stopLossNative,
        takeProfitNative: body.takeProfitNative,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({
        ok: false,
        errorCode: 'ERR_ENGINE_FAILURE',
        message: error instanceof Error ? error.message : 'Unable to process demo order.',
      });
    }
  });

  app.post('/api/demo/positions/close', (req, res) => {
    try {
      const body = req.body as {
        uid?: string;
        virtualBalanceInr?: number;
        realizedPnlInr?: number;
        position?: DemoPosition;
        quote?: Partial<QuoteInput>;
        closeQuantity?: number;
        reason?: ClosePositionReason;
      };

      const uid = validateAuthenticatedUid(body?.uid);
      if (!uid) {
        res.status(401).json({
          ok: false,
          errorCode: 'ERR_AUTH_REQUIRED',
          message: 'Please log in and verify your email before managing positions.',
        });
        return;
      }

      if (!body?.position) {
        res.status(400).json({ ok: false, errorCode: 'ERR_POSITION_REQUIRED', message: 'Open position payload is required.' });
        return;
      }
      if (body.position.uid && body.position.uid !== uid) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_UID_MISMATCH',
          message: 'Cross-user position modification is not permitted.',
        });
        return;
      }

      const serverQuote = resolveServerQuote(body.quote);
      const exitPriceNative = serverQuote?.priceNative ?? body.quote?.priceNative ?? body.position.avgBuyPriceNative;
      const exitPriceInr = serverQuote?.priceInr ?? body.quote?.priceInr ?? body.position.avgBuyPriceInr;

      const result = calculateClosePosition({
        uid,
        virtualBalanceInr: Number(body.virtualBalanceInr ?? 0),
        realizedPnlInr: Number(body.realizedPnlInr ?? 0),
        position: body.position,
        exitPriceNative: Number(exitPriceNative),
        exitPriceInr: Number(exitPriceInr),
        closeQuantity: body.closeQuantity !== undefined ? Number(body.closeQuantity) : undefined,
        reason: body.reason,
        dataSource: serverQuote?.dataSource || body.quote?.dataSource || 'demo',
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({
        ok: false,
        errorCode: 'ERR_CLOSE_FAILURE',
        message: error instanceof Error ? error.message : 'Unable to close position.',
      });
    }
  });

  app.post('/api/demo/positions/sl-tp', (req, res) => {
    try {
      const body = req.body as {
        uid?: string;
        position?: DemoPosition;
        quote?: Partial<QuoteInput>;
        stopLossNative?: number | null;
        takeProfitNative?: number | null;
      };

      const uid = validateAuthenticatedUid(body?.uid);
      if (!uid) {
        res.status(401).json({
          ok: false,
          errorCode: 'ERR_AUTH_REQUIRED',
          message: 'Please log in and verify your email before editing SL/TP.',
        });
        return;
      }

      if (!body?.position) {
        res.status(400).json({ ok: false, errorCode: 'ERR_POSITION_REQUIRED', message: 'Open position payload is required.' });
        return;
      }
      if (body.position.uid && body.position.uid !== uid) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_UID_MISMATCH',
          message: 'Cross-user position modification is not permitted.',
        });
        return;
      }

      const serverQuote = resolveServerQuote(body.quote);
      const currentPriceNative = serverQuote?.priceNative ?? body.quote?.priceNative ?? body.position.avgBuyPriceNative;
      const currentPriceInr = serverQuote?.priceInr ?? body.quote?.priceInr ?? body.position.avgBuyPriceInr;

      const result = calculateUpdatePositionSlTp({
        position: body.position,
        currentPriceNative: Number(currentPriceNative),
        currentPriceInr: Number(currentPriceInr),
        stopLossNative: body.stopLossNative,
        takeProfitNative: body.takeProfitNative,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({
        ok: false,
        errorCode: 'ERR_SLTP_FAILURE',
        message: error instanceof Error ? error.message : 'Unable to update Stop Loss / Take Profit.',
      });
    }
  });

  app.post('/api/demo/orders/cancel', (req, res) => {
    try {
      const body = req.body as {
        uid?: string;
        virtualBalanceInr?: number;
        realizedPnlInr?: number;
        order?: DemoTrade;
      };

      const uid = validateAuthenticatedUid(body?.uid);
      if (!uid) {
        res.status(401).json({
          ok: false,
          errorCode: 'ERR_AUTH_REQUIRED',
          message: 'Please log in and verify your email before cancelling orders.',
        });
        return;
      }

      if (!body?.order) {
        res.status(400).json({ ok: false, errorCode: 'ERR_ORDER_NOT_FOUND', message: 'Order payload is required.' });
        return;
      }
      if (body.order.uid && body.order.uid !== uid) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_UID_MISMATCH',
          message: 'Cross-user order cancellation is not permitted.',
        });
        return;
      }

      const result = calculateCancelPendingOrder({
        virtualBalanceInr: Number(body.virtualBalanceInr ?? 0),
        realizedPnlInr: Number(body.realizedPnlInr ?? 0),
        order: body.order,
      });
      res.json(result);
    } catch (error) {
      res.status(500).json({
        ok: false,
        errorCode: 'ERR_CANCEL_FAILURE',
        message: error instanceof Error ? error.message : 'Unable to cancel order.',
      });
    }
  });

  app.post('/api/demo/positions/evaluate', (req, res) => {
    try {
      const body = req.body as {
        uid?: string;
        virtualBalanceInr?: number;
        realizedPnlInr?: number;
        positions?: DemoPosition[];
        pendingOrders?: DemoTrade[];
        quotesByAssetId?: Record<string, { priceNative: number; priceInr: number; changePercent?: number }>;
      };

      const uid = validateAuthenticatedUid(body?.uid);
      if (!uid) {
        res.status(401).json({
          ok: false,
          errorCode: 'ERR_AUTH_REQUIRED',
          message: 'Authentication is required to evaluate portfolio positions.',
        });
        return;
      }

      const positions = Array.isArray(body.positions) ? body.positions : [];
      const pendingOrders = Array.isArray(body.pendingOrders) ? body.pendingOrders : [];
      if (
        positions.some((p) => p?.uid && p.uid !== uid) ||
        pendingOrders.some((o) => o?.uid && o.uid !== uid)
      ) {
        res.status(403).json({
          ok: false,
          errorCode: 'ERR_UID_MISMATCH',
          message: 'Cross-user portfolio evaluation is not permitted.',
        });
        return;
      }

      const mergedQuotes: Record<string, { priceNative: number; priceInr: number; changePercent: number }> = {};
      if (body.quotesByAssetId && typeof body.quotesByAssetId === 'object') {
        for (const [k, q] of Object.entries(body.quotesByAssetId)) {
          if (q && typeof q.priceNative === 'number' && typeof q.priceInr === 'number') {
            mergedQuotes[k] = {
              priceNative: q.priceNative,
              priceInr: q.priceInr,
              changePercent: typeof q.changePercent === 'number' ? q.changePercent : 0,
            };
          }
        }
      }

      for (const pos of positions) {
        const tick = liveTickStore.get(sanitizeId(pos.assetId));
        if (tick && tick.priceInr > 0 && tick.priceNative > 0) {
          mergedQuotes[pos.assetId] = {
            priceNative: tick.priceNative,
            priceInr: tick.priceInr,
            changePercent: tick.changePercent,
          };
        }
      }

      const valuation = evaluatePortfolioAndPositions({
        virtualBalanceInr: Number(body.virtualBalanceInr ?? 0),
        realizedPnlInr: Number(body.realizedPnlInr ?? 0),
        positions,
        pendingOrders,
        quotesByAssetId: mergedQuotes,
      });
      res.json(valuation);
    } catch (error) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Unable to evaluate portfolio positions.',
      });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  const httpServer = http.createServer(app);
  wss = new WebSocketServer({ server: httpServer, path: '/ws/market' });

  wss.on('connection', (socket) => {
    const snapshot = Array.from(liveTickStore.values());
    socket.send(
      JSON.stringify({
        type: 'quotes:snapshot',
        serverTime: new Date().toISOString(),
        binanceWsConnected,
        coinbaseWsConnected,
        updates: snapshot,
      })
    );
  });

  startBinanceUpstreamWebSocket();
  startCoinbaseUpstreamWebSocket();
  startConfiguredEquityWebSockets();
  setInterval(flushWsUpdates, 1000);
  startBackgroundPoller();

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Stock View 360 HTTP + WebSocket server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Stock View 360 server:', err);
  process.exit(1);
});

import type { ChartPoint, MarketAsset, MarketId } from '../types/market.ts';
import { computeATR, computeEMA, computeMACD, computeRSI } from './indicators.ts';

export type AiSignalAction = 'BUY' | 'SELL' | 'HOLD';

export type AiSignalSource = 'ohlc' | 'quote';

export interface AiSignalSuggestion {
  assetId: string;
  symbol: string;
  name: string;
  market: MarketId;
  action: AiSignalAction;
  confidence: number; // 50..92
  score: number; // -100..+100
  currentPriceNative: number;
  nativeCurrency: MarketAsset['nativeCurrency'];
  suggestedEntry: number;
  suggestedStopLoss: number;
  suggestedTarget: number;
  source: AiSignalSource;
  timeframeLabel: string;
  reasons: string[];
  generatedAt: number;
  dataUpdatedAt?: string;
}

export interface AiSignalAlert {
  id: string;
  assetId: string;
  symbol: string;
  market: MarketId;
  action: Exclude<AiSignalAction, 'HOLD'>;
  confidence: number;
  priceNative: number;
  nativeCurrency: MarketAsset['nativeCurrency'];
  summary: string;
  createdAt: number;
}

export const AI_SIGNALS_STORAGE_PREFIX = 'sv360_ai_signals_pref_v1_';

/**
 * Storage key is scoped per customer account (or 'guest' when signed out)
 * so every new customer strictly starts with AI Signals turned OFF.
 */
export function getAiSignalsStorageKey(uid?: string | null): string {
  const cleanUid = typeof uid === 'string' && uid.trim().length > 0 ? uid.trim() : 'guest';
  return `${AI_SIGNALS_STORAGE_PREFIX}${cleanUid}`;
}

/**
 * Strict reader: returns true ONLY if the customer explicitly saved "true".
 * Missing, malformed, or any other value ALWAYS returns false (OFF).
 */
export function parseAiSignalsPreference(raw: string | null | undefined): boolean {
  return raw === 'true';
}

export function serializeAiSignalsPreference(enabled: boolean): string {
  return enabled === true ? 'true' : 'false';
}

const VALID_MARKETS: ReadonlySet<MarketId> = new Set<MarketId>([
  'india',
  'us',
  'bitcoin',
  'crypto',
  'forex',
]);

export function isValidMarketAssetForSignal(asset: MarketAsset | null | undefined): asset is MarketAsset {
  if (!asset || typeof asset !== 'object') return false;
  if (!VALID_MARKETS.has(asset.market)) return false;
  if (asset.quotePending === true) return false;
  if (typeof asset.symbol !== 'string' || asset.symbol.trim().length === 0) return false;
  if (typeof asset.priceNative !== 'number' || !Number.isFinite(asset.priceNative) || asset.priceNative <= 0) {
    return false;
  }
  if (typeof asset.priceInr !== 'number' || !Number.isFinite(asset.priceInr) || asset.priceInr <= 0) {
    return false;
  }
  return true;
}

export function isValidCandleBar(bar: ChartPoint | null | undefined): bar is ChartPoint {
  if (!bar || typeof bar !== 'object') return false;
  return (
    typeof bar.timestamp === 'number' &&
    Number.isFinite(bar.timestamp) &&
    bar.timestamp > 0 &&
    typeof bar.open === 'number' &&
    Number.isFinite(bar.open) &&
    bar.open > 0 &&
    typeof bar.high === 'number' &&
    Number.isFinite(bar.high) &&
    bar.high > 0 &&
    typeof bar.low === 'number' &&
    Number.isFinite(bar.low) &&
    bar.low > 0 &&
    typeof bar.close === 'number' &&
    Number.isFinite(bar.close) &&
    bar.close > 0 &&
    bar.high >= bar.low
  );
}

function clampNumber(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function roundPriceForAsset(price: number, currency: MarketAsset['nativeCurrency']): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  if (currency === 'FX') return Number(price.toFixed(5));
  if (price >= 100) return Number(price.toFixed(2));
  if (price >= 1) return Number(price.toFixed(4));
  return Number(price.toFixed(6));
}

function classifyScore(score: number): { action: AiSignalAction; confidence: number } {
  const clamped = clampNumber(score, -100, 100);
  if (clamped >= 22) {
    return {
      action: 'BUY',
      confidence: Math.round(clampNumber(56 + clamped * 0.36, 56, 92)),
    };
  }
  if (clamped <= -22) {
    return {
      action: 'SELL',
      confidence: Math.round(clampNumber(56 + Math.abs(clamped) * 0.36, 56, 92)),
    };
  }
  return {
    action: 'HOLD',
    confidence: Math.round(clampNumber(52 + (22 - Math.abs(clamped)) * 0.9, 52, 74)),
  };
}

/**
 * Generates an educational BUY / SELL / HOLD suggestion strictly from valid
 * OHLC candles. Returns null if candles are insufficient or invalid.
 * Never places or triggers any trade.
 */
export function generateAiSignalFromCandles(
  asset: MarketAsset,
  rawCandles: ChartPoint[],
  timeframeLabel = '15m',
  nowMs = Date.now()
): AiSignalSuggestion | null {
  if (!isValidMarketAssetForSignal(asset)) return null;
  if (!Array.isArray(rawCandles)) return null;

  const candles = rawCandles.filter(isValidCandleBar);
  if (candles.length < 22) return null;

  const closes = candles.map((c) => c.close);
  const lastIdx = candles.length - 1;
  const lastClose = closes[lastIdx];

  const emaFast = computeEMA(closes, 9);
  const emaSlow = computeEMA(closes, 21);
  const rsiSeries = computeRSI(closes, 14);
  const macdSeries = computeMACD(closes, 12, 26, 9);
  const atrSeries = computeATR(candles, 14);

  let score = 0;
  const reasons: string[] = [];

  const fastNow = emaFast[lastIdx];
  const slowNow = emaSlow[lastIdx];
  const fastPrev = emaFast[lastIdx - 1];
  const slowPrev = emaSlow[lastIdx - 1];
  if (fastNow !== null && slowNow !== null) {
    if (fastNow > slowNow) {
      score += 24;
      reasons.push(
        fastPrev !== null && slowPrev !== null && fastPrev <= slowPrev
          ? 'Fresh EMA 9/21 bullish crossover'
          : 'EMA 9 trading above EMA 21 (uptrend)'
      );
    } else if (fastNow < slowNow) {
      score -= 24;
      reasons.push(
        fastPrev !== null && slowPrev !== null && fastPrev >= slowPrev
          ? 'Fresh EMA 9/21 bearish crossover'
          : 'EMA 9 trading below EMA 21 (downtrend)'
      );
    }
    if (lastClose > fastNow) score += 8;
    else if (lastClose < fastNow) score -= 8;
  }

  const rsiNow = rsiSeries[lastIdx];
  if (rsiNow !== null && Number.isFinite(rsiNow)) {
    if (rsiNow <= 32) {
      score += 28;
      reasons.push(`RSI(14) oversold at ${rsiNow.toFixed(1)} (rebound watch)`);
    } else if (rsiNow >= 68) {
      score -= 28;
      reasons.push(`RSI(14) overbought at ${rsiNow.toFixed(1)} (pullback watch)`);
    } else if (rsiNow >= 52 && rsiNow <= 64) {
      score += 10;
      reasons.push(`RSI(14) healthy bullish momentum (${rsiNow.toFixed(1)})`);
    } else if (rsiNow >= 36 && rsiNow <= 48) {
      score -= 10;
      reasons.push(`RSI(14) soft bearish pressure (${rsiNow.toFixed(1)})`);
    } else {
      reasons.push(`RSI(14) neutral near ${rsiNow.toFixed(1)}`);
    }
  }

  const histNow = macdSeries.histogram[lastIdx];
  const histPrev = macdSeries.histogram[lastIdx - 1];
  if (histNow !== null && Number.isFinite(histNow)) {
    if (histNow > 0) {
      score += histPrev !== null && histNow > histPrev ? 20 : 12;
      reasons.push(
        histPrev !== null && histNow > histPrev
          ? 'MACD histogram rising above zero'
          : 'MACD positive momentum'
      );
    } else if (histNow < 0) {
      score -= histPrev !== null && histNow < histPrev ? 20 : 12;
      reasons.push(
        histPrev !== null && histNow < histPrev
          ? 'MACD histogram weakening below zero'
          : 'MACD negative momentum'
      );
    }
  }

  // Recent 5-bar price structure confirmation
  if (lastIdx >= 5) {
    const baseClose = closes[lastIdx - 5];
    if (baseClose > 0) {
      const pct5 = ((lastClose - baseClose) / baseClose) * 100;
      if (pct5 >= 1.2) score += 10;
      else if (pct5 <= -1.2) score -= 10;
    }
  }

  const { action, confidence } = classifyScore(score);
  const atrVal = atrSeries[lastIdx];
  const fallbackVol = asset.market === 'forex' ? lastClose * 0.0025 : lastClose * 0.012;
  const riskUnit =
    atrVal !== null && Number.isFinite(atrVal) && atrVal > 0 ? atrVal * 1.4 : fallbackVol;

  const entry = roundPriceForAsset(lastClose, asset.nativeCurrency);
  const stopLoss =
    action === 'SELL'
      ? roundPriceForAsset(lastClose + riskUnit, asset.nativeCurrency)
      : roundPriceForAsset(Math.max(0.000001, lastClose - riskUnit), asset.nativeCurrency);
  const target =
    action === 'SELL'
      ? roundPriceForAsset(Math.max(0.000001, lastClose - riskUnit * 1.8), asset.nativeCurrency)
      : roundPriceForAsset(lastClose + riskUnit * 1.8, asset.nativeCurrency);

  return {
    assetId: asset.assetId,
    symbol: asset.symbol,
    name: asset.name,
    market: asset.market,
    action,
    confidence,
    score: Math.round(clampNumber(score, -100, 100)),
    currentPriceNative: roundPriceForAsset(asset.priceNative, asset.nativeCurrency),
    nativeCurrency: asset.nativeCurrency,
    suggestedEntry: entry,
    suggestedStopLoss: stopLoss,
    suggestedTarget: target,
    source: 'ohlc',
    timeframeLabel,
    reasons: reasons.slice(0, 3),
    generatedAt: nowMs,
    dataUpdatedAt: asset.lastUpdated,
  };
}

/**
 * Generates an educational BUY / SELL / HOLD suggestion strictly from a valid
 * live/current market quote across any of the 5 market sections.
 * Returns null if the quote is pending or missing valid positive prices.
 * Never places or triggers any trade.
 */
export function generateAiSignalFromQuote(
  asset: MarketAsset,
  nowMs = Date.now()
): AiSignalSuggestion | null {
  if (!isValidMarketAssetForSignal(asset)) return null;

  const price = asset.priceNative;
  const prevClose =
    typeof asset.prevClose === 'number' && Number.isFinite(asset.prevClose) && asset.prevClose > 0
      ? asset.prevClose
      : null;
  const dayHigh =
    typeof asset.dayHigh === 'number' && Number.isFinite(asset.dayHigh) && asset.dayHigh > 0
      ? asset.dayHigh
      : null;
  const dayLow =
    typeof asset.dayLow === 'number' && Number.isFinite(asset.dayLow) && asset.dayLow > 0
      ? asset.dayLow
      : null;
  const changePct =
    typeof asset.changePercent === 'number' && Number.isFinite(asset.changePercent)
      ? asset.changePercent
      : prevClose
        ? ((price - prevClose) / prevClose) * 100
        : null;

  if (changePct === null && prevClose === null && !(dayHigh && dayLow && dayHigh > dayLow)) {
    return null;
  }

  let score = 0;
  const reasons: string[] = [];

  if (changePct !== null) {
    // Forex moves in smaller percentage bands than stocks/crypto
    const strongThreshold = asset.market === 'forex' ? 0.45 : asset.market === 'crypto' || asset.market === 'bitcoin' ? 2.5 : 1.5;
    const mildThreshold = asset.market === 'forex' ? 0.15 : asset.market === 'crypto' || asset.market === 'bitcoin' ? 0.8 : 0.45;

    if (changePct >= strongThreshold) {
      score += 34;
      reasons.push(`Strong session gain (+${changePct.toFixed(2)}%)`);
    } else if (changePct >= mildThreshold) {
      score += 18;
      reasons.push(`Positive session bias (+${changePct.toFixed(2)}%)`);
    } else if (changePct <= -strongThreshold) {
      score -= 34;
      reasons.push(`Strong selling pressure (${changePct.toFixed(2)}%)`);
    } else if (changePct <= -mildThreshold) {
      score -= 18;
      reasons.push(`Mild downward drift (${changePct.toFixed(2)}%)`);
    } else {
      reasons.push(`Range-bound session (${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%)`);
    }
  }

  if (dayHigh !== null && dayLow !== null && dayHigh > dayLow) {
    const pos = clampNumber((price - dayLow) / (dayHigh - dayLow), 0, 1);
    if (pos >= 0.72) {
      score += 20;
      reasons.push(`Trading near session high (${Math.round(pos * 100)}% of range)`);
    } else if (pos <= 0.28) {
      score -= 20;
      reasons.push(`Trading near session low (${Math.round(pos * 100)}% of range)`);
    } else {
      reasons.push(`Mid-range price action (${Math.round(pos * 100)}% of day range)`);
    }
  }

  if (prevClose !== null && prevClose > 0) {
    const gapPct = ((price - prevClose) / prevClose) * 100;
    if (gapPct > 0.2) score += 8;
    else if (gapPct < -0.2) score -= 8;
  }

  const { action, confidence } = classifyScore(score);
  const rangeSpan =
    dayHigh !== null && dayLow !== null && dayHigh > dayLow ? dayHigh - dayLow : 0;
  const fallbackRisk = asset.market === 'forex' ? price * 0.003 : price * 0.015;
  const riskUnit = rangeSpan > 0 ? Math.max(fallbackRisk * 0.5, rangeSpan * 0.45) : fallbackRisk;

  const entry = roundPriceForAsset(price, asset.nativeCurrency);
  const stopLoss =
    action === 'SELL'
      ? roundPriceForAsset(price + riskUnit, asset.nativeCurrency)
      : roundPriceForAsset(Math.max(0.000001, price - riskUnit), asset.nativeCurrency);
  const target =
    action === 'SELL'
      ? roundPriceForAsset(Math.max(0.000001, price - riskUnit * 1.6), asset.nativeCurrency)
      : roundPriceForAsset(price + riskUnit * 1.6, asset.nativeCurrency);

  return {
    assetId: asset.assetId,
    symbol: asset.symbol,
    name: asset.name,
    market: asset.market,
    action,
    confidence,
    score: Math.round(clampNumber(score, -100, 100)),
    currentPriceNative: entry,
    nativeCurrency: asset.nativeCurrency,
    suggestedEntry: entry,
    suggestedStopLoss: stopLoss,
    suggestedTarget: target,
    source: 'quote',
    timeframeLabel: 'Session',
    reasons: reasons.slice(0, 3),
    generatedAt: nowMs,
    dataUpdatedAt: asset.lastUpdated,
  };
}

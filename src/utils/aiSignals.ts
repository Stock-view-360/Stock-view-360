import type { ChartPoint, MarketAsset, MarketId } from '../types/market.ts';
import {
  computeADX,
  computeATR,
  computeBollingerBands,
  computeEMA,
  computeMACD,
  computeRSI,
  computeSupertrend,
} from './indicators.ts';

export type AiSignalAction = 'BUY' | 'SELL' | 'HOLD';

export type AiSignalSource = 'ohlc' | 'quote';

export type HigherTfTrend = 'UP' | 'DOWN' | 'FLAT';

export interface AiSignalBacktest {
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number; // 0..100
}

export interface AiSignalOptions {
  higherTfCandles?: ChartPoint[];
  higherTfLabel?: string;
  strictMode?: boolean;
}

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
  suggestedTarget2?: number;
  riskRewardLabel?: string;
  source: AiSignalSource;
  timeframeLabel: string;
  reasons: string[];
  reasonsHi?: string[];
  isSideways?: boolean;
  adxValue?: number | null;
  volumeConfirmed?: boolean | null;
  higherTfTrend?: HigherTfTrend | null;
  higherTfLabel?: string;
  supertrendDir?: 'UP' | 'DOWN' | null;
  rsiDivergence?: 'BULLISH' | 'BEARISH' | null;
  strictFiltered?: boolean;
  backtest?: AiSignalBacktest | null;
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

function detectHigherTfTrend(rawHigherCandles?: ChartPoint[]): HigherTfTrend | null {
  if (!Array.isArray(rawHigherCandles)) return null;
  const candles = rawHigherCandles.filter(isValidCandleBar);
  if (candles.length < 21) return null;
  const closes = candles.map((c) => c.close);
  const ema9 = computeEMA(closes, 9);
  const ema21 = computeEMA(closes, 21);
  const last = closes.length - 1;
  const f = ema9[last];
  const s = ema21[last];
  const c = closes[last];
  if (f === null || s === null || s <= 0) return null;
  const spreadPct = ((f - s) / s) * 100;
  if (spreadPct > 0.08 && c >= f * 0.997) return 'UP';
  if (spreadPct < -0.08 && c <= f * 1.003) return 'DOWN';
  return 'FLAT';
}

function detectCandlestickPattern(
  candles: ChartPoint[]
): { bias: 1 | -1; en: string; hi: string } | null {
  if (candles.length < 2) return null;
  const prev = candles[candles.length - 2];
  const cur = candles[candles.length - 1];
  const curRange = cur.high - cur.low;
  if (curRange <= 0) return null;

  const curBody = Math.abs(cur.close - cur.open);
  const prevBody = Math.abs(prev.close - prev.open);
  const upperWick = cur.high - Math.max(cur.open, cur.close);
  const lowerWick = Math.min(cur.open, cur.close) - cur.low;

  // Bullish engulfing
  if (
    prev.close < prev.open &&
    cur.close > cur.open &&
    cur.open <= prev.close &&
    cur.close >= prev.open &&
    curBody > prevBody * 1.05
  ) {
    return { bias: 1, en: 'Bullish engulfing candle pattern', hi: 'बुलिश एंगल्फिंग कैंडल पैटर्न (तेज़ी का संकेत)' };
  }

  // Bearish engulfing
  if (
    prev.close > prev.open &&
    cur.close < cur.open &&
    cur.open >= prev.close &&
    cur.close <= prev.open &&
    curBody > prevBody * 1.05
  ) {
    return { bias: -1, en: 'Bearish engulfing candle pattern', hi: 'बियरिश एंगल्फिंग कैंडल पैटर्न (गिरावट का संकेत)' };
  }

  // Hammer (bullish reversal wick)
  if (lowerWick >= curBody * 2 && upperWick <= curRange * 0.25 && curBody > 0) {
    return { bias: 1, en: 'Hammer rejection wick at low', hi: 'नीचे से हैमर रिजेक्शन (खरीद समर्थन)' };
  }

  // Shooting star (bearish rejection wick)
  if (upperWick >= curBody * 2 && lowerWick <= curRange * 0.25 && curBody > 0) {
    return { bias: -1, en: 'Shooting star rejection at high', hi: 'ऊपर से शूटिंग स्टार रिजेक्शन (बिक्री दबाव)' };
  }

  return null;
}

function detectRsiDivergence(
  candles: ChartPoint[],
  rsiSeries: (number | null)[]
): 'BULLISH' | 'BEARISH' | null {
  const n = candles.length;
  if (n < 24) return null;
  const recentStart = n - 6;
  const priorStart = Math.max(14, n - 20);
  const priorEnd = recentStart - 1;
  if (priorEnd <= priorStart + 2) return null;

  let priorHigh = -Infinity;
  let priorHighRsi: number | null = null;
  let priorLow = Infinity;
  let priorLowRsi: number | null = null;

  for (let i = priorStart; i <= priorEnd; i++) {
    const r = rsiSeries[i];
    if (r === null || !Number.isFinite(r)) continue;
    if (candles[i].high > priorHigh) {
      priorHigh = candles[i].high;
      priorHighRsi = r;
    }
    if (candles[i].low < priorLow) {
      priorLow = candles[i].low;
      priorLowRsi = r;
    }
  }

  let recHigh = -Infinity;
  let recHighRsi: number | null = null;
  let recLow = Infinity;
  let recLowRsi: number | null = null;

  for (let i = recentStart; i < n; i++) {
    const r = rsiSeries[i];
    if (r === null || !Number.isFinite(r)) continue;
    if (candles[i].high > recHigh) {
      recHigh = candles[i].high;
      recHighRsi = r;
    }
    if (candles[i].low < recLow) {
      recLow = candles[i].low;
      recLowRsi = r;
    }
  }

  if (
    priorHighRsi !== null &&
    recHighRsi !== null &&
    recHigh > priorHigh * 1.001 &&
    recHighRsi < priorHighRsi - 4
  ) {
    return 'BEARISH';
  }
  if (
    priorLowRsi !== null &&
    recLowRsi !== null &&
    recLow < priorLow * 0.999 &&
    recLowRsi > priorLowRsi + 4
  ) {
    return 'BULLISH';
  }
  return null;
}

/**
 * Evaluates how often the core EMA+RSI+MACD rule reached T1 (1.5x ATR) before SL (1.2x ATR)
 * on prior closed bars within the same chart history. Returns null if history is too short.
 */
function runRollingBacktest(candles: ChartPoint[]): AiSignalBacktest | null {
  if (candles.length < 38) return null;
  const closes = candles.map((c) => c.close);
  const emaFast = computeEMA(closes, 9);
  const emaSlow = computeEMA(closes, 21);
  const rsiSeries = computeRSI(closes, 14);
  const macdSeries = computeMACD(closes, 12, 26, 9);
  const atrSeries = computeATR(candles, 14);

  let wins = 0;
  let losses = 0;
  const horizon = 12;
  let i = 26;
  const maxStart = candles.length - horizon - 1;

  while (i <= maxStart) {
    const f = emaFast[i];
    const s = emaSlow[i];
    const r = rsiSeries[i];
    const h = macdSeries.histogram[i];
    const atr = atrSeries[i];
    if (f === null || s === null || r === null || h === null || atr === null || atr <= 0) {
      i += 1;
      continue;
    }

    let sigScore = 0;
    sigScore += f > s ? 24 : f < s ? -24 : 0;
    if (r <= 32) sigScore += 28;
    else if (r >= 68) sigScore -= 28;
    else if (r >= 52 && r <= 64) sigScore += 10;
    else if (r >= 36 && r <= 48) sigScore -= 10;
    sigScore += h > 0 ? 14 : h < 0 ? -14 : 0;

    if (Math.abs(sigScore) < 26) {
      i += 1;
      continue;
    }

    const dir = sigScore > 0 ? 1 : -1;
    const entry = candles[i].close;
    const slDist = atr * 1.2;
    const tgtDist = atr * 1.5;
    let resolved = false;

    for (let j = i + 1; j <= i + horizon; j++) {
      const b = candles[j];
      if (dir === 1) {
        if (b.low <= entry - slDist) {
          losses += 1;
          i = j + 1;
          resolved = true;
          break;
        }
        if (b.high >= entry + tgtDist) {
          wins += 1;
          i = j + 1;
          resolved = true;
          break;
        }
      } else {
        if (b.high >= entry + slDist) {
          losses += 1;
          i = j + 1;
          resolved = true;
          break;
        }
        if (b.low <= entry - tgtDist) {
          wins += 1;
          i = j + 1;
          resolved = true;
          break;
        }
      }
    }

    if (!resolved) {
      const exit = candles[i + horizon].close;
      if ((exit - entry) * dir > 0) wins += 1;
      else losses += 1;
      i += horizon;
    }
  }

  const totalTrades = wins + losses;
  if (totalTrades < 3) return null;
  return {
    totalTrades,
    wins,
    losses,
    winRate: Math.round((wins / totalTrades) * 100),
  };
}

/**
 * Generates an upgraded educational BUY / SELL / HOLD suggestion strictly from valid
 * OHLC candles with EMA/RSI/MACD, ADX sideways filter, volume confirmation, S/R proximity,
 * candlestick pattern check, optional higher-timeframe confirmation, swing SL + T1/T2,
 * rolling backtest accuracy, and Hindi reasons. Never places or triggers any trade.
 */
export function generateAiSignalFromCandles(
  asset: MarketAsset,
  rawCandles: ChartPoint[],
  timeframeLabel = '15m',
  nowMs = Date.now(),
  options?: AiSignalOptions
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
  const adxSeries = computeADX(candles, 14);
  const bbSeries = computeBollingerBands(closes, 20, 2);
  const stSeries = computeSupertrend(candles, 10, 3);

  let score = 0;
  const reasons: string[] = [];
  const reasonsHi: string[] = [];

  const fastNow = emaFast[lastIdx];
  const slowNow = emaSlow[lastIdx];
  const fastPrev = emaFast[lastIdx - 1];
  const slowPrev = emaSlow[lastIdx - 1];
  if (fastNow !== null && slowNow !== null) {
    if (fastNow > slowNow) {
      score += 24;
      if (fastPrev !== null && slowPrev !== null && fastPrev <= slowPrev) {
        reasons.push('Fresh EMA 9/21 bullish crossover');
        reasonsHi.push('ताज़ा EMA 9/21 बुलिश क्रॉसओवर (तेज़ी की शुरुआत)');
      } else {
        reasons.push('EMA 9 trading above EMA 21 (uptrend)');
        reasonsHi.push('EMA 9, EMA 21 से ऊपर है (अपट्रेंड)');
      }
    } else if (fastNow < slowNow) {
      score -= 24;
      if (fastPrev !== null && slowPrev !== null && fastPrev >= slowPrev) {
        reasons.push('Fresh EMA 9/21 bearish crossover');
        reasonsHi.push('ताज़ा EMA 9/21 बियरिश क्रॉसओवर (गिरावट की शुरुआत)');
      } else {
        reasons.push('EMA 9 trading below EMA 21 (downtrend)');
        reasonsHi.push('EMA 9, EMA 21 से नीचे है (डाउनट्रेंड)');
      }
    }
    if (lastClose > fastNow) score += 8;
    else if (lastClose < fastNow) score -= 8;
  }

  const rsiNow = rsiSeries[lastIdx];
  if (rsiNow !== null && Number.isFinite(rsiNow)) {
    if (rsiNow <= 32) {
      score += 28;
      reasons.push(`RSI(14) oversold at ${rsiNow.toFixed(1)} (rebound watch)`);
      reasonsHi.push(`RSI(14) ${rsiNow.toFixed(1)} पर ओवरसोल्ड है (उछाल की संभावना)`);
    } else if (rsiNow >= 68) {
      score -= 28;
      reasons.push(`RSI(14) overbought at ${rsiNow.toFixed(1)} (pullback watch)`);
      reasonsHi.push(`RSI(14) ${rsiNow.toFixed(1)} पर ओवरबॉट है (गिरावट का जोखिम)`);
    } else if (rsiNow >= 52 && rsiNow <= 64) {
      score += 10;
      reasons.push(`RSI(14) healthy bullish momentum (${rsiNow.toFixed(1)})`);
      reasonsHi.push(`RSI(14) मज़बूत तेज़ी में है (${rsiNow.toFixed(1)})`);
    } else if (rsiNow >= 36 && rsiNow <= 48) {
      score -= 10;
      reasons.push(`RSI(14) soft bearish pressure (${rsiNow.toFixed(1)})`);
      reasonsHi.push(`RSI(14) कमज़ोर दबाव में है (${rsiNow.toFixed(1)})`);
    } else {
      reasons.push(`RSI(14) neutral near ${rsiNow.toFixed(1)}`);
      reasonsHi.push(`RSI(14) संतुलित स्थिति में है (${rsiNow.toFixed(1)})`);
    }
  }

  const histNow = macdSeries.histogram[lastIdx];
  const histPrev = macdSeries.histogram[lastIdx - 1];
  if (histNow !== null && Number.isFinite(histNow)) {
    if (histNow > 0) {
      const rising = histPrev !== null && histNow > histPrev;
      score += rising ? 20 : 12;
      reasons.push(rising ? 'MACD histogram rising above zero' : 'MACD positive momentum');
      reasonsHi.push(rising ? 'MACD शून्य से ऊपर बढ़ रहा है' : 'MACD पॉज़िटिव रफ़्तार दिखा रहा है');
    } else if (histNow < 0) {
      const falling = histPrev !== null && histNow < histPrev;
      score -= falling ? 20 : 12;
      reasons.push(falling ? 'MACD histogram weakening below zero' : 'MACD negative momentum');
      reasonsHi.push(falling ? 'MACD शून्य से नीचे कमज़ोर हो रहा है' : 'MACD निगेटिव दबाव दिखा रहा है');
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

  // Volume confirmation (when real volume data is present)
  let volumeConfirmed: boolean | null = null;
  const volSlice = candles.slice(Math.max(0, lastIdx - 20), lastIdx);
  const validVols = volSlice
    .map((b) => (typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0))
    .filter((v) => v > 0);
  const lastVol =
    typeof candles[lastIdx].volume === 'number' && Number.isFinite(candles[lastIdx].volume)
      ? (candles[lastIdx].volume as number)
      : 0;
  if (validVols.length >= 6 && lastVol > 0) {
    const avgVol = validVols.reduce((s, v) => s + v, 0) / validVols.length;
    if (avgVol > 0) {
      const ratio = lastVol / avgVol;
      if (ratio >= 1.25 && score !== 0) {
        volumeConfirmed = true;
        score += score > 0 ? 10 : -10;
        reasons.push(`Volume surge confirms move (${ratio.toFixed(1)}x avg)`);
        reasonsHi.push(`औसत से ${ratio.toFixed(1)}× ज़्यादा वॉल्यूम — मूव को समर्थन`);
      } else if (ratio <= 0.65) {
        volumeConfirmed = false;
        score = Math.round(score * 0.85);
        reasons.push('Low volume — weak breakout conviction');
        reasonsHi.push('वॉल्यूम कम है — नकली ब्रेकआउट से सावधान रहें');
      } else {
        volumeConfirmed = null;
      }
    }
  }

  // Candlestick pattern check
  const pattern = detectCandlestickPattern(candles);
  if (pattern) {
    score += pattern.bias * 10;
    reasons.push(pattern.en);
    reasonsHi.push(pattern.hi);
  }

  // Support / Resistance proximity guard (last 20 bars)
  const srWindow = candles.slice(Math.max(0, lastIdx - 20), lastIdx);
  if (srWindow.length >= 10) {
    const swingHigh = Math.max(...srWindow.map((b) => b.high));
    const swingLow = Math.min(...srWindow.map((b) => b.low));
    const srSpan = swingHigh - swingLow;
    if (srSpan > 0) {
      const posInBox = (lastClose - swingLow) / srSpan;
      if (posInBox >= 0.94 && score > 0) {
        score = Math.round(score * 0.72);
        reasons.push('Near swing resistance — wait for breakout');
        reasonsHi.push('रेज़िस्टेंस के ठीक पास — ब्रेकआउट की पुष्टि करें');
      } else if (posInBox <= 0.06 && score < 0) {
        score = Math.round(score * 0.72);
        reasons.push('Near swing support — rebound risk');
        reasonsHi.push('सपोर्ट के ठीक पास — उछाल का जोखिम');
      }
    }
  }

  // Higher-timeframe multi-timeframe confirmation
  const higherTfTrend = detectHigherTfTrend(options?.higherTfCandles);
  const higherTfLabel = options?.higherTfLabel || '1h';
  if (higherTfTrend === 'UP' && score > 0) {
    score += 12;
    reasons.push(`${higherTfLabel} higher timeframe confirms uptrend`);
    reasonsHi.push(`${higherTfLabel} बड़े टाइमफ़्रेम का सपोर्ट (अपट्रेंड)`);
  } else if (higherTfTrend === 'DOWN' && score < 0) {
    score -= 12;
    reasons.push(`${higherTfLabel} higher timeframe confirms downtrend`);
    reasonsHi.push(`${higherTfLabel} बड़े टाइमफ़्रेम का सपोर्ट (डाउनट्रेंड)`);
  } else if (higherTfTrend === 'DOWN' && score > 15) {
    score -= 18;
    reasons.push(`Caution: ${higherTfLabel} trend is bearish`);
    reasonsHi.push(`सावधान: ${higherTfLabel} बड़ा ट्रेंड नीचे की ओर है`);
  } else if (higherTfTrend === 'UP' && score < -15) {
    score += 18;
    reasons.push(`Caution: ${higherTfLabel} trend is bullish`);
    reasonsHi.push(`सावधान: ${higherTfLabel} बड़ा ट्रेंड ऊपर की ओर है`);
  }

  // Sideways market detection via ADX(14) and Bollinger Band squeeze
  const adxNow = adxSeries.adx[lastIdx];
  const bbUpper = bbSeries.upper[lastIdx];
  const bbLower = bbSeries.lower[lastIdx];
  const bbMid = bbSeries.middle[lastIdx];
  const bbWidthPct =
    bbUpper !== null && bbLower !== null && bbMid !== null && bbMid > 0
      ? ((bbUpper - bbLower) / bbMid) * 100
      : null;

  const squeezeThreshold = asset.market === 'forex' ? 0.25 : 0.9;
  const isSideways =
    (adxNow !== null && Number.isFinite(adxNow) && adxNow < 18) ||
    (bbWidthPct !== null && bbWidthPct < squeezeThreshold);

  // Supertrend direction confirmation
  const stDirRaw = stSeries.direction[lastIdx];
  const supertrendDir: 'UP' | 'DOWN' | null =
    stDirRaw === 1 ? 'UP' : stDirRaw === -1 ? 'DOWN' : null;
  if (supertrendDir === 'UP') {
    score += 12;
    reasons.push('Supertrend bullish (UP)');
    reasonsHi.push('Supertrend ऊपर की दिशा में है (बुलिश)');
  } else if (supertrendDir === 'DOWN') {
    score -= 12;
    reasons.push('Supertrend bearish (DOWN)');
    reasonsHi.push('Supertrend नीचे की दिशा में है (बियरिश)');
  }

  // RSI Divergence early reversal warning
  const rsiDivergence = detectRsiDivergence(candles, rsiSeries);
  if (rsiDivergence === 'BEARISH') {
    score -= 16;
    reasons.push('Bearish RSI divergence — momentum weakening');
    reasonsHi.push('चेतावनी: RSI बेयरिश डायवर्जेंस — तेज़ी कमज़ोर पड़ रही है');
  } else if (rsiDivergence === 'BULLISH') {
    score += 16;
    reasons.push('Bullish RSI divergence — rebound buildup');
    reasonsHi.push('RSI बुलिश डायवर्जेंस — नीचे से मज़बूती बन रही है');
  }

  if (isSideways) {
    score = Math.round(score * 0.45);
    if (adxNow !== null && Number.isFinite(adxNow)) {
      reasons.unshift(`Sideways market (ADX ${adxNow.toFixed(1)}) — avoid forced entry`);
      reasonsHi.unshift(`बाज़ार साइडवेज़ है (ADX ${adxNow.toFixed(1)}) — जल्दबाज़ी न करें`);
    } else {
      reasons.unshift('Tight Bollinger squeeze — range-bound market');
      reasonsHi.unshift('रेंज-बाउंड बाज़ार — साफ़ ब्रेकआउट का इंतज़ार करें');
    }
  }

  let { action, confidence } = classifyScore(score);
  let strictFiltered = false;

  // Strict (conservative) mode requires multi-factor confluence before showing BUY/SELL
  if (options?.strictMode && action !== 'HOLD') {
    const adxOk = adxNow === null || !Number.isFinite(adxNow) || adxNow >= 20;
    const volOk = volumeConfirmed !== false;
    const htfOk =
      !higherTfTrend ||
      (action === 'BUY' && higherTfTrend === 'UP') ||
      (action === 'SELL' && higherTfTrend === 'DOWN');
    const stOk =
      !supertrendDir ||
      (action === 'BUY' && supertrendDir === 'UP') ||
      (action === 'SELL' && supertrendDir === 'DOWN');

    if (isSideways || !adxOk || !volOk || !htfOk || !stOk) {
      strictFiltered = true;
      action = 'HOLD';
      confidence = Math.min(confidence, 62);
      reasons.unshift('Strict mode: waiting for full trend + volume alignment');
      reasonsHi.unshift('Strict मोड: ट्रेंड, ADX और वॉल्यूम का पूरा मेल अभी नहीं है');
    }
  }
  const atrVal = atrSeries[lastIdx];
  const fallbackVol = asset.market === 'forex' ? lastClose * 0.0025 : lastClose * 0.012;
  const baseAtr = atrVal !== null && Number.isFinite(atrVal) && atrVal > 0 ? atrVal : fallbackVol;

  // Smart swing-based stop loss bounded safely within [0.8x, 2.2x] ATR
  const recentLows = candles.slice(Math.max(0, lastIdx - 6), lastIdx + 1).map((b) => b.low);
  const recentHighs = candles.slice(Math.max(0, lastIdx - 6), lastIdx + 1).map((b) => b.high);
  const rawRisk = baseAtr * 1.4;
  let riskUnit = rawRisk;
  if (action === 'SELL') {
    const swingDist = Math.max(...recentHighs) - lastClose;
    if (swingDist > 0) riskUnit = clampNumber(swingDist + baseAtr * 0.15, baseAtr * 0.85, baseAtr * 2.2);
  } else {
    const swingDist = lastClose - Math.min(...recentLows);
    if (swingDist > 0) riskUnit = clampNumber(swingDist + baseAtr * 0.15, baseAtr * 0.85, baseAtr * 2.2);
  }

  const entry = roundPriceForAsset(lastClose, asset.nativeCurrency);
  const stopLoss =
    action === 'SELL'
      ? roundPriceForAsset(lastClose + riskUnit, asset.nativeCurrency)
      : roundPriceForAsset(Math.max(0.000001, lastClose - riskUnit), asset.nativeCurrency);
  const target1 =
    action === 'SELL'
      ? roundPriceForAsset(Math.max(0.000001, lastClose - riskUnit * 1.6), asset.nativeCurrency)
      : roundPriceForAsset(lastClose + riskUnit * 1.6, asset.nativeCurrency);
  const target2 =
    action === 'SELL'
      ? roundPriceForAsset(Math.max(0.000001, lastClose - riskUnit * 2.5), asset.nativeCurrency)
      : roundPriceForAsset(lastClose + riskUnit * 2.5, asset.nativeCurrency);

  const backtest = runRollingBacktest(candles);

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
    suggestedTarget: target1,
    suggestedTarget2: target2,
    riskRewardLabel: '1 : 1.6 / 2.5',
    source: 'ohlc',
    timeframeLabel,
    reasons: reasons.slice(0, 4),
    reasonsHi: reasonsHi.slice(0, 4),
    isSideways,
    adxValue: adxNow !== null && Number.isFinite(adxNow) ? Number(adxNow.toFixed(1)) : null,
    volumeConfirmed,
    higherTfTrend,
    higherTfLabel: higherTfTrend ? higherTfLabel : undefined,
    supertrendDir,
    rsiDivergence,
    strictFiltered,
    backtest,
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
  const reasonsHi: string[] = [];

  if (changePct !== null) {
    // Forex moves in smaller percentage bands than stocks/crypto
    const strongThreshold = asset.market === 'forex' ? 0.45 : asset.market === 'crypto' || asset.market === 'bitcoin' ? 2.5 : 1.5;
    const mildThreshold = asset.market === 'forex' ? 0.15 : asset.market === 'crypto' || asset.market === 'bitcoin' ? 0.8 : 0.45;

    if (changePct >= strongThreshold) {
      score += 34;
      reasons.push(`Strong session gain (+${changePct.toFixed(2)}%)`);
      reasonsHi.push(`आज मज़बूत तेज़ी है (+${changePct.toFixed(2)}%)`);
    } else if (changePct >= mildThreshold) {
      score += 18;
      reasons.push(`Positive session bias (+${changePct.toFixed(2)}%)`);
      reasonsHi.push(`आज हल्की बढ़त का रुझान (+${changePct.toFixed(2)}%)`);
    } else if (changePct <= -strongThreshold) {
      score -= 34;
      reasons.push(`Strong selling pressure (${changePct.toFixed(2)}%)`);
      reasonsHi.push(`आज तेज़ बिक्री दबाव है (${changePct.toFixed(2)}%)`);
    } else if (changePct <= -mildThreshold) {
      score -= 18;
      reasons.push(`Mild downward drift (${changePct.toFixed(2)}%)`);
      reasonsHi.push(`आज हल्की कमज़ोरी का रुझान (${changePct.toFixed(2)}%)`);
    } else {
      reasons.push(`Range-bound session (${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%)`);
      reasonsHi.push(`भाव सीमित दायरे में है (${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%)`);
    }
  }

  if (dayHigh !== null && dayLow !== null && dayHigh > dayLow) {
    const pos = clampNumber((price - dayLow) / (dayHigh - dayLow), 0, 1);
    if (pos >= 0.72) {
      score += 20;
      reasons.push(`Trading near session high (${Math.round(pos * 100)}% of range)`);
      reasonsHi.push(`दिन के ऊपरी स्तर के पास ट्रेड (${Math.round(pos * 100)}%)`);
    } else if (pos <= 0.28) {
      score -= 20;
      reasons.push(`Trading near session low (${Math.round(pos * 100)}% of range)`);
      reasonsHi.push(`दिन के निचले स्तर के पास ट्रेड (${Math.round(pos * 100)}%)`);
    } else {
      reasons.push(`Mid-range price action (${Math.round(pos * 100)}% of day range)`);
      reasonsHi.push(`भाव दिन की रेंज के बीच में है (${Math.round(pos * 100)}%)`);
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
  const target1 =
    action === 'SELL'
      ? roundPriceForAsset(Math.max(0.000001, price - riskUnit * 1.6), asset.nativeCurrency)
      : roundPriceForAsset(price + riskUnit * 1.6, asset.nativeCurrency);
  const target2 =
    action === 'SELL'
      ? roundPriceForAsset(Math.max(0.000001, price - riskUnit * 2.4), asset.nativeCurrency)
      : roundPriceForAsset(price + riskUnit * 2.4, asset.nativeCurrency);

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
    suggestedTarget: target1,
    suggestedTarget2: target2,
    riskRewardLabel: '1 : 1.6 / 2.4',
    source: 'quote',
    timeframeLabel: 'Session',
    reasons: reasons.slice(0, 3),
    reasonsHi: reasonsHi.slice(0, 3),
    generatedAt: nowMs,
    dataUpdatedAt: asset.lastUpdated,
  };
}


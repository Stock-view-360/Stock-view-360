import type { QuoteStatus } from '../types/market.ts';

export function computeSMA(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;

  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
    }
    if (i >= period - 1) {
      result[i] = sum / period;
    }
  }
  return result;
}

export function computeEMA(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;

  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += values[i];
  }
  let ema = seedSum / period;
  result[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

export function computeRSI(closes: number[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(closes.length).fill(null);
  if (period <= 0 || closes.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    if (avgLoss === 0) {
      result[i] = 100;
    } else if (avgGain === 0) {
      result[i] = 0;
    } else {
      const rs = avgGain / avgLoss;
      result[i] = 100 - 100 / (1 + rs);
    }
  }
  return result;
}

export interface MacdSeries {
  macd: (number | null)[];
  signal: (number | null)[];
  histogram: (number | null)[];
}

export function computeMACD(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): MacdSeries {
  const len = closes.length;
  const macd: (number | null)[] = new Array(len).fill(null);
  const signal: (number | null)[] = new Array(len).fill(null);
  const histogram: (number | null)[] = new Array(len).fill(null);

  if (len < slowPeriod) {
    return { macd, signal, histogram };
  }

  const fastEma = computeEMA(closes, fastPeriod);
  const slowEma = computeEMA(closes, slowPeriod);

  const validMacdValues: number[] = [];
  const validIndices: number[] = [];

  for (let i = 0; i < len; i++) {
    const f = fastEma[i];
    const s = slowEma[i];
    if (f !== null && s !== null) {
      const val = f - s;
      macd[i] = val;
      validMacdValues.push(val);
      validIndices.push(i);
    }
  }

  if (validMacdValues.length >= signalPeriod) {
    const sigEma = computeEMA(validMacdValues, signalPeriod);
    for (let j = 0; j < sigEma.length; j++) {
      const sig = sigEma[j];
      const idx = validIndices[j];
      if (sig !== null && macd[idx] !== null) {
        signal[idx] = sig;
        histogram[idx] = (macd[idx] as number) - sig;
      }
    }
  }

  return { macd, signal, histogram };
}

export function formatCompactVolume(val: number | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) return 'N/A';
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  if (val === 0) return '0';
  return val < 10 ? val.toFixed(2) : Math.round(val).toLocaleString('en-US');
}

export interface DataFreshnessInfo {
  isOld: boolean;
  ageMs: number;
  ageLabel: string;
  formattedDateTime: string;
}

export function getDataFreshnessInfo(
  iso?: string,
  quoteStatus?: QuoteStatus
): DataFreshnessInfo {
  if (!iso) {
    return {
      isOld: true,
      ageMs: Infinity,
      ageLabel: '',
      formattedDateTime: 'Pending',
    };
  }
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) {
    return {
      isOld: true,
      ageMs: Infinity,
      ageLabel: '',
      formattedDateTime: 'Pending',
    };
  }
  const d = new Date(ts);
  const formattedDateTime = d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const ageMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(ageMs / 60_000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);

  let ageLabel = '';
  if (days >= 1) ageLabel = `${days}d ${hours % 24}h`;
  else if (hours >= 1) ageLabel = `${hours}h ${mins % 60}m`;
  else if (mins >= 1) ageLabel = `${mins}m`;
  else ageLabel = `${Math.max(1, Math.floor(ageMs / 1000))}s`;

  const isOld =
    quoteStatus === 'delayed' ||
    quoteStatus === 'closed' ||
    quoteStatus === 'demo' ||
    ageMs > 3 * 60_000;

  return {
    isOld,
    ageMs,
    ageLabel,
    formattedDateTime,
  };
}

export interface BollingerBandsSeries {
  upper: (number | null)[];
  middle: (number | null)[];
  lower: (number | null)[];
}

export function computeBollingerBands(
  closes: number[],
  period = 20,
  mult = 2
): BollingerBandsSeries {
  const len = closes.length;
  const upper: (number | null)[] = new Array(len).fill(null);
  const middle: (number | null)[] = new Array(len).fill(null);
  const lower: (number | null)[] = new Array(len).fill(null);

  if (period <= 1 || len < period) {
    return { upper, middle, lower };
  }

  for (let i = period - 1; i < len; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sum += closes[j];
    }
    const mean = sum / period;
    let sqDiffSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = closes[j] - mean;
      sqDiffSum += diff * diff;
    }
    const std = Math.sqrt(sqDiffSum / period);
    middle[i] = mean;
    upper[i] = mean + mult * std;
    lower[i] = mean - mult * std;
  }

  return { upper, middle, lower };
}

export interface OhlcBarInput {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export function computeVWAP(bars: OhlcBarInput[]): (number | null)[] {
  const len = bars.length;
  const result: (number | null)[] = new Array(len).fill(null);
  if (len === 0) return result;

  let cumPv = 0;
  let cumVol = 0;

  for (let i = 0; i < len; i++) {
    const b = bars[i];
    const typicalPrice = (b.high + b.low + b.close) / 3;
    const vol =
      typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0
        ? b.volume
        : 1;
    cumPv += typicalPrice * vol;
    cumVol += vol;
    result[i] = cumVol > 0 ? cumPv / cumVol : typicalPrice;
  }

  return result;
}

export interface SupertrendSeries {
  line: (number | null)[];
  direction: (1 | -1 | null)[];
}

export function computeSupertrend(
  bars: OhlcBarInput[],
  atrPeriod = 10,
  multiplier = 3
): SupertrendSeries {
  const len = bars.length;
  const line: (number | null)[] = new Array(len).fill(null);
  const direction: (1 | -1 | null)[] = new Array(len).fill(null);
  if (len <= atrPeriod) return { line, direction };

  const tr: number[] = new Array(len).fill(0);
  for (let i = 0; i < len; i++) {
    const b = bars[i];
    if (i === 0) {
      tr[i] = Math.max(0, b.high - b.low);
    } else {
      const prevClose = bars[i - 1].close;
      tr[i] = Math.max(
        b.high - b.low,
        Math.abs(b.high - prevClose),
        Math.abs(b.low - prevClose)
      );
    }
  }

  const atr: (number | null)[] = new Array(len).fill(null);
  let seedSum = 0;
  for (let i = 0; i < atrPeriod; i++) seedSum += tr[i];
  let currAtr = seedSum / atrPeriod;
  atr[atrPeriod - 1] = currAtr;
  for (let i = atrPeriod; i < len; i++) {
    currAtr = (currAtr * (atrPeriod - 1) + tr[i]) / atrPeriod;
    atr[i] = currAtr;
  }

  const finalUpper: number[] = new Array(len).fill(0);
  const finalLower: number[] = new Array(len).fill(0);
  let dir: 1 | -1 = 1;

  for (let i = atrPeriod - 1; i < len; i++) {
    const a = atr[i] ?? 0;
    const mid = (bars[i].high + bars[i].low) / 2;
    const basicUpper = mid + multiplier * a;
    const basicLower = mid - multiplier * a;

    if (i === atrPeriod - 1) {
      finalUpper[i] = basicUpper;
      finalLower[i] = basicLower;
      dir = bars[i].close >= mid ? 1 : -1;
    } else {
      finalUpper[i] =
        basicUpper < finalUpper[i - 1] || bars[i - 1].close > finalUpper[i - 1]
          ? basicUpper
          : finalUpper[i - 1];
      finalLower[i] =
        basicLower > finalLower[i - 1] || bars[i - 1].close < finalLower[i - 1]
          ? basicLower
          : finalLower[i - 1];

      if (dir === 1 && bars[i].close < finalLower[i]) {
        dir = -1;
      } else if (dir === -1 && bars[i].close > finalUpper[i]) {
        dir = 1;
      }
    }

    direction[i] = dir;
    line[i] = dir === 1 ? finalLower[i] : finalUpper[i];
  }

  return { line, direction };
}

export function computeHeikinAshi<T extends OhlcBarInput>(bars: T[]): T[] {
  if (bars.length === 0) return [];
  const out: T[] = new Array(bars.length);
  for (let i = 0; i < bars.length; i++) {
    const cur = bars[i];
    const haClose = (cur.open + cur.high + cur.low + cur.close) / 4;
    const haOpen =
      i === 0 ? (cur.open + cur.close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    const haHigh = Math.max(cur.high, haOpen, haClose);
    const haLow = Math.min(cur.low, haOpen, haClose);
    out[i] = {
      ...cur,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
    };
  }
  return out;
}

export function computeATR(
  bars: OhlcBarInput[],
  period = 14
): (number | null)[] {
  const len = bars.length;
  const atr: (number | null)[] = new Array(len).fill(null);
  if (period <= 0 || len < period) return atr;

  const tr: number[] = new Array(len).fill(0);
  for (let i = 0; i < len; i++) {
    const b = bars[i];
    if (i === 0) {
      tr[i] = Math.max(0, b.high - b.low);
    } else {
      const prevClose = bars[i - 1].close;
      tr[i] = Math.max(
        b.high - b.low,
        Math.abs(b.high - prevClose),
        Math.abs(b.low - prevClose)
      );
    }
  }

  let seedSum = 0;
  for (let i = 0; i < period; i++) seedSum += tr[i];
  let curr = seedSum / period;
  atr[period - 1] = curr;
  for (let i = period; i < len; i++) {
    curr = (curr * (period - 1) + tr[i]) / period;
    atr[i] = curr;
  }
  return atr;
}

export interface StochasticSeries {
  k: (number | null)[];
  d: (number | null)[];
}

export function computeStochastic(
  bars: OhlcBarInput[],
  kPeriod = 14,
  dPeriod = 3
): StochasticSeries {
  const len = bars.length;
  const k: (number | null)[] = new Array(len).fill(null);
  const d: (number | null)[] = new Array(len).fill(null);
  if (kPeriod <= 0 || dPeriod <= 0 || len < kPeriod) return { k, d };

  for (let i = kPeriod - 1; i < len; i++) {
    let lowest = Infinity;
    let highest = -Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (bars[j].low < lowest) lowest = bars[j].low;
      if (bars[j].high > highest) highest = bars[j].high;
    }
    const range = highest - lowest;
    k[i] = range > 0 ? ((bars[i].close - lowest) / range) * 100 : 50;
  }

  for (let i = kPeriod - 1 + dPeriod - 1; i < len; i++) {
    let sum = 0;
    let count = 0;
    for (let j = i - dPeriod + 1; j <= i; j++) {
      const val = k[j];
      if (val !== null) {
        sum += val;
        count++;
      }
    }
    if (count === dPeriod) {
      d[i] = sum / dPeriod;
    }
  }

  return { k, d };
}

export interface AdxSeries {
  adx: (number | null)[];
  plusDI: (number | null)[];
  minusDI: (number | null)[];
}

export function computeADX(bars: OhlcBarInput[], period = 14): AdxSeries {
  const len = bars.length;
  const adx: (number | null)[] = new Array(len).fill(null);
  const plusDI: (number | null)[] = new Array(len).fill(null);
  const minusDI: (number | null)[] = new Array(len).fill(null);

  if (period <= 1 || len < period * 2) {
    return { adx, plusDI, minusDI };
  }

  const tr: number[] = new Array(len).fill(0);
  const plusDM: number[] = new Array(len).fill(0);
  const minusDM: number[] = new Array(len).fill(0);

  for (let i = 1; i < len; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
  }

  let smoothTR = 0;
  let smoothPlusDM = 0;
  let smoothMinusDM = 0;
  for (let i = 1; i <= period; i++) {
    smoothTR += tr[i];
    smoothPlusDM += plusDM[i];
    smoothMinusDM += minusDM[i];
  }

  const dxValues: number[] = [];
  const dxIndices: number[] = [];

  for (let i = period; i < len; i++) {
    if (i > period) {
      smoothTR = smoothTR - smoothTR / period + tr[i];
      smoothPlusDM = smoothPlusDM - smoothPlusDM / period + plusDM[i];
      smoothMinusDM = smoothMinusDM - smoothMinusDM / period + minusDM[i];
    }
    const pDI = smoothTR > 0 ? (smoothPlusDM / smoothTR) * 100 : 0;
    const mDI = smoothTR > 0 ? (smoothMinusDM / smoothTR) * 100 : 0;
    plusDI[i] = pDI;
    minusDI[i] = mDI;
    const diSum = pDI + mDI;
    const dx = diSum > 0 ? (Math.abs(pDI - mDI) / diSum) * 100 : 0;
    dxValues.push(dx);
    dxIndices.push(i);
  }

  if (dxValues.length >= period) {
    let adxSum = 0;
    for (let j = 0; j < period; j++) adxSum += dxValues[j];
    let currAdx = adxSum / period;
    adx[dxIndices[period - 1]] = currAdx;
    for (let j = period; j < dxValues.length; j++) {
      currAdx = (currAdx * (period - 1) + dxValues[j]) / period;
      adx[dxIndices[j]] = currAdx;
    }
  }

  return { adx, plusDI, minusDI };
}


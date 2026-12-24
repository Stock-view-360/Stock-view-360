export interface ChartBarLike {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface VisibleHighLow {
  highIdx: number;
  highPrice: number;
  lowIdx: number;
  lowPrice: number;
}

export interface VolumeProfileBucket {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  bullVol: number;
  bearVol: number;
  totalVol: number;
}

export interface VolumeProfileResult {
  buckets: VolumeProfileBucket[];
  maxVol: number;
  pocPrice: number;
  pocBucketIdx: number;
  valueAreaLow: number;
  valueAreaHigh: number;
  usesRangeProxy: boolean;
}

export type CandlePatternPolarity = 'bull' | 'bear' | 'neutral';

export interface CandlePatternMarker {
  index: number;
  name: string;
  shortLabel: string;
  polarity: CandlePatternPolarity;
  anchorPrice: number;
  strength: number;
}

export function computeVisibleHighLow(
  bars: ChartBarLike[],
  firstIdx: number,
  lastIdx: number
): VisibleHighLow | null {
  if (bars.length === 0) return null;
  const start = Math.max(0, Math.floor(firstIdx));
  const end = Math.min(bars.length - 1, Math.ceil(lastIdx));
  if (start > end) return null;

  let highIdx = start;
  let highPrice = bars[start].high;
  let lowIdx = start;
  let lowPrice = bars[start].low;

  for (let i = start + 1; i <= end; i++) {
    const b = bars[i];
    if (b.high > highPrice) {
      highPrice = b.high;
      highIdx = i;
    }
    if (b.low < lowPrice) {
      lowPrice = b.low;
      lowIdx = i;
    }
  }

  return { highIdx, highPrice, lowIdx, lowPrice };
}

/**
 * Computes Visible-Range Volume Profile (VPVR) with Point of Control (POC)
 * and 70% Value Area from real OHLCV bars. If provider reports 0 volume
 * across the visible window, uses candle range activity (H-L) honestly.
 */
export function computeVolumeProfile(
  bars: ChartBarLike[],
  firstIdx: number,
  lastIdx: number,
  binCount = 24
): VolumeProfileResult | null {
  if (bars.length === 0 || binCount < 4) return null;
  const start = Math.max(0, Math.floor(firstIdx));
  const end = Math.min(bars.length - 1, Math.ceil(lastIdx));
  if (end - start < 3) return null;

  let minP = Infinity;
  let maxP = -Infinity;
  let realVolSum = 0;
  for (let i = start; i <= end; i++) {
    const b = bars[i];
    if (b.low < minP) minP = b.low;
    if (b.high > maxP) maxP = b.high;
    if (typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0) {
      realVolSum += b.volume;
    }
  }

  if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) return null;

  const usesRangeProxy = realVolSum <= 0;
  const step = (maxP - minP) / binCount;
  const buckets: VolumeProfileBucket[] = Array.from({ length: binCount }, (_, idx) => ({
    priceLow: minP + idx * step,
    priceHigh: minP + (idx + 1) * step,
    priceMid: minP + (idx + 0.5) * step,
    bullVol: 0,
    bearVol: 0,
    totalVol: 0,
  }));

  let totalAll = 0;
  for (let i = start; i <= end; i++) {
    const b = bars[i];
    const barWeight = usesRangeProxy
      ? Math.max(step * 0.1, b.high - b.low)
      : typeof b.volume === 'number' && Number.isFinite(b.volume) && b.volume > 0
        ? b.volume
        : 0;
    if (barWeight <= 0) continue;

    const loIdx = Math.max(0, Math.min(binCount - 1, Math.floor((b.low - minP) / step)));
    const hiIdx = Math.max(loIdx, Math.min(binCount - 1, Math.floor((b.high - minP) / step)));
    const spanBins = hiIdx - loIdx + 1;
    const share = barWeight / spanBins;
    const isBull = b.close >= b.open;

    for (let k = loIdx; k <= hiIdx; k++) {
      if (isBull) buckets[k].bullVol += share;
      else buckets[k].bearVol += share;
      buckets[k].totalVol += share;
    }
    totalAll += barWeight;
  }

  let maxVol = 0;
  let pocBucketIdx = 0;
  for (let k = 0; k < binCount; k++) {
    if (buckets[k].totalVol > maxVol) {
      maxVol = buckets[k].totalVol;
      pocBucketIdx = k;
    }
  }
  if (maxVol <= 0 || totalAll <= 0) return null;

  // Expand outward from POC until 70% of visible volume is covered (standard Market Profile Value Area)
  const targetVa = totalAll * 0.7;
  let covered = buckets[pocBucketIdx].totalVol;
  let vaLowIdx = pocBucketIdx;
  let vaHighIdx = pocBucketIdx;
  while (covered < targetVa && (vaLowIdx > 0 || vaHighIdx < binCount - 1)) {
    const nextLow = vaLowIdx > 0 ? buckets[vaLowIdx - 1].totalVol : -1;
    const nextHigh = vaHighIdx < binCount - 1 ? buckets[vaHighIdx + 1].totalVol : -1;
    if (nextHigh >= nextLow && vaHighIdx < binCount - 1) {
      vaHighIdx++;
      covered += buckets[vaHighIdx].totalVol;
    } else if (vaLowIdx > 0) {
      vaLowIdx--;
      covered += buckets[vaLowIdx].totalVol;
    } else {
      break;
    }
  }

  return {
    buckets,
    maxVol,
    pocPrice: buckets[pocBucketIdx].priceMid,
    pocBucketIdx,
    valueAreaLow: buckets[vaLowIdx].priceLow,
    valueAreaHigh: buckets[vaHighIdx].priceHigh,
    usesRangeProxy,
  };
}

/**
 * Detects classic candlestick price-action patterns over the visible bar range.
 * Pure OHLC geometry — NOT AI buy/sell trade signals.
 */
export function detectCandlestickPatterns(
  bars: ChartBarLike[],
  firstIdx: number,
  lastIdx: number,
  maxMarkers = 7
): CandlePatternMarker[] {
  const start = Math.max(1, Math.floor(firstIdx));
  const end = Math.min(bars.length - 1, Math.ceil(lastIdx));
  if (end < start) return [];

  const found: CandlePatternMarker[] = [];

  for (let i = start; i <= end; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const range = cur.high - cur.low;
    if (!(range > 0)) continue;

    const body = Math.abs(cur.close - cur.open);
    const upperWick = cur.high - Math.max(cur.open, cur.close);
    const lowerWick = Math.min(cur.open, cur.close) - cur.low;
    const prevBody = Math.abs(prev.close - prev.open);
    const prevBull = prev.close >= prev.open;
    const curBull = cur.close >= cur.open;

    // 3-candle Morning / Evening Star
    if (i >= 2) {
      const p2 = bars[i - 2];
      const p2Range = p2.high - p2.low;
      const p2Body = Math.abs(p2.close - p2.open);
      const p1Range = prev.high - prev.low;
      const p2Bear = p2.close < p2.open;
      const p2Bull = p2.close > p2.open;
      const p2Mid = (p2.open + p2.close) / 2;

      if (
        p2Range > 0 &&
        p1Range > 0 &&
        p2Bear &&
        p2Body >= p2Range * 0.5 &&
        prevBody <= p1Range * 0.35 &&
        curBull &&
        cur.close > p2Mid
      ) {
        found.push({
          index: i,
          name: 'Morning Star',
          shortLabel: 'M-Star',
          polarity: 'bull',
          anchorPrice: cur.low,
          strength: 5,
        });
        continue;
      }

      if (
        p2Range > 0 &&
        p1Range > 0 &&
        p2Bull &&
        p2Body >= p2Range * 0.5 &&
        prevBody <= p1Range * 0.35 &&
        !curBull &&
        cur.close < p2Mid
      ) {
        found.push({
          index: i,
          name: 'Evening Star',
          shortLabel: 'E-Star',
          polarity: 'bear',
          anchorPrice: cur.high,
          strength: 5,
        });
        continue;
      }
    }

    // Bullish / Bearish Engulfing
    if (
      curBull &&
      !prevBull &&
      prevBody > 0 &&
      body > prevBody * 1.15 &&
      cur.open <= prev.close &&
      cur.close >= prev.open
    ) {
      found.push({
        index: i,
        name: 'Bullish Engulfing',
        shortLabel: 'Engulf',
        polarity: 'bull',
        anchorPrice: cur.low,
        strength: 4,
      });
      continue;
    }
    if (
      !curBull &&
      prevBull &&
      prevBody > 0 &&
      body > prevBody * 1.15 &&
      cur.open >= prev.close &&
      cur.close <= prev.open
    ) {
      found.push({
        index: i,
        name: 'Bearish Engulfing',
        shortLabel: 'Engulf',
        polarity: 'bear',
        anchorPrice: cur.high,
        strength: 4,
      });
      continue;
    }

    // Hammer (strong lower rejection tail)
    if (body <= range * 0.36 && lowerWick >= body * 2.0 && lowerWick >= range * 0.55 && upperWick <= range * 0.18) {
      found.push({
        index: i,
        name: 'Hammer',
        shortLabel: 'Hammer',
        polarity: 'bull',
        anchorPrice: cur.low,
        strength: 3,
      });
      continue;
    }

    // Shooting Star (strong upper rejection tail)
    if (body <= range * 0.36 && upperWick >= body * 2.0 && upperWick >= range * 0.55 && lowerWick <= range * 0.18) {
      found.push({
        index: i,
        name: 'Shooting Star',
        shortLabel: 'Star',
        polarity: 'bear',
        anchorPrice: cur.high,
        strength: 3,
      });
      continue;
    }

    // Doji (tight body indecision)
    if (body <= range * 0.1 && upperWick >= range * 0.25 && lowerWick >= range * 0.25) {
      found.push({
        index: i,
        name: 'Doji',
        shortLabel: 'Doji',
        polarity: 'neutral',
        anchorPrice: cur.high,
        strength: 1,
      });
    }
  }

  // Keep strongest & most recent non-overlapping patterns so the chart stays razor-clean
  const minGap = Math.max(3, Math.floor((end - start + 1) / 10));
  const byStrength = [...found].sort((a, b) => b.strength - a.strength || b.index - a.index);
  const picked: CandlePatternMarker[] = [];
  for (const m of byStrength) {
    if (picked.every((x) => Math.abs(x.index - m.index) >= minGap)) {
      picked.push(m);
      if (picked.length >= maxMarkers) break;
    }
  }
  return picked.sort((a, b) => a.index - b.index);
}

export interface MarketStructureSummary {
  trend: 'Uptrend' | 'Downtrend' | 'Sideways';
  changePct: number;
  rangePct: number;
  avgBarRangePct: number;
  bullCount: number;
  bearCount: number;
  totalBars: number;
}

/**
 * Pure objective OHLC structure summary for the currently visible candles.
 * NOT an AI buy/sell trade signal.
 */
export function computeMarketStructure(
  bars: ChartBarLike[],
  firstIdx: number,
  lastIdx: number
): MarketStructureSummary | null {
  if (bars.length === 0) return null;
  const start = Math.max(0, Math.floor(firstIdx));
  const end = Math.min(bars.length - 1, Math.ceil(lastIdx));
  if (end < start) return null;

  let minLow = Infinity;
  let maxHigh = -Infinity;
  let bullCount = 0;
  let bearCount = 0;
  let rangeSumPct = 0;
  let validRangeCount = 0;

  for (let i = start; i <= end; i++) {
    const b = bars[i];
    if (b.low < minLow) minLow = b.low;
    if (b.high > maxHigh) maxHigh = b.high;
    if (b.close >= b.open) bullCount++;
    else bearCount++;
    if (b.open > 0 && b.high >= b.low) {
      rangeSumPct += ((b.high - b.low) / b.open) * 100;
      validRangeCount++;
    }
  }

  const firstClose = bars[start].close;
  const lastClose = bars[end].close;
  const changePct = firstClose > 0 ? ((lastClose - firstClose) / firstClose) * 100 : 0;
  const rangePct = minLow > 0 && Number.isFinite(maxHigh) ? ((maxHigh - minLow) / minLow) * 100 : 0;
  const avgBarRangePct = validRangeCount > 0 ? rangeSumPct / validRangeCount : 0;
  const totalBars = end - start + 1;

  const threshold = Math.max(0.25, rangePct * 0.14);
  const trend: MarketStructureSummary['trend'] =
    changePct >= threshold ? 'Uptrend' : changePct <= -threshold ? 'Downtrend' : 'Sideways';

  return {
    trend,
    changePct,
    rangePct,
    avgBarRangePct,
    bullCount,
    bearCount,
    totalBars,
  };
}

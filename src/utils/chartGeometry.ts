import type { ChartPoint } from '../types/market.ts';
import type { ChartDrawing, ChartDrawingPoint } from '../types/chartTools.ts';

const DRAWINGS_STORAGE_PREFIX = 'sv360_chart_drawings_v1:';

export function loadChartDrawings(marketId: string, symbol: string): ChartDrawing[] {
  try {
    const key = `${DRAWINGS_STORAGE_PREFIX}${marketId}:${symbol.toUpperCase()}`;
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChartDrawing[]) : [];
  } catch {
    return [];
  }
}

export function saveChartDrawings(
  marketId: string,
  symbol: string,
  drawings: ChartDrawing[]
): void {
  try {
    const key = `${DRAWINGS_STORAGE_PREFIX}${marketId}:${symbol.toUpperCase()}`;
    if (drawings.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(drawings.slice(-60)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Computes the median positive timestamp delta between adjacent candles, ignoring
 * overnight/weekend gaps that distort average step on NSE/US intraday charts.
 */
export function computeMedianBarStepMs(
  points: ChartPoint[],
  fallbackStepMs = 60_000
): number {
  const N = points.length;
  const safeFallback =
    Number.isFinite(fallbackStepMs) && fallbackStepMs > 0 ? fallbackStepMs : 60_000;
  if (N < 2) return safeFallback;
  const start = Math.max(1, N - 24);
  const deltas: number[] = [];
  for (let i = start; i < N; i++) {
    const d = points[i].timestamp - points[i - 1].timestamp;
    if (Number.isFinite(d) && d > 0) deltas.push(d);
  }
  if (deltas.length === 0) return safeFallback;
  deltas.sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  return Number.isFinite(median) && median > 0 ? median : safeFallback;
}

/**
 * Resolves a drawing point's fractional bar index against the active candle array
 * by nearest timestamp, falling back gracefully when viewing another timeframe.
 */
export function resolveDrawingBarIndex(
  pt: ChartDrawingPoint,
  points: ChartPoint[],
  fallbackStepMs?: number
): number {
  const N = points.length;
  if (N === 0) return 0;
  if (!Number.isFinite(pt.timestamp) || pt.timestamp <= 0) {
    return Math.max(0, Math.min(N - 1, pt.barIdxFallback));
  }
  if (pt.timestamp <= points[0].timestamp) {
    const step =
      typeof fallbackStepMs === 'number' && Number.isFinite(fallbackStepMs) && fallbackStepMs > 0
        ? fallbackStepMs
        : computeMedianBarStepMs(points);
    return (pt.timestamp - points[0].timestamp) / step;
  }
  if (pt.timestamp >= points[N - 1].timestamp) {
    const step =
      typeof fallbackStepMs === 'number' && Number.isFinite(fallbackStepMs) && fallbackStepMs > 0
        ? fallbackStepMs
        : computeMedianBarStepMs(points);
    return N - 1 + (pt.timestamp - points[N - 1].timestamp) / step;
  }

  // Binary search bracket
  let lo = 0;
  let hi = N - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].timestamp <= pt.timestamp) lo = mid;
    else hi = mid;
  }
  const t0 = points[lo].timestamp;
  const t1 = points[hi].timestamp;
  if (t1 <= t0) return lo;
  return lo + (pt.timestamp - t0) / (t1 - t0);
}

/**
 * Snaps a raw cursor price to nearest candle OHLC when Magnet mode is enabled.
 */
export function snapPriceToCandleOHLC(
  barIdx: number,
  rawPrice: number,
  points: ChartPoint[],
  maxSnapPct = 0.004
): number {
  const idx = Math.max(0, Math.min(points.length - 1, Math.round(barIdx)));
  const candle = points[idx];
  if (!candle) return rawPrice;
  const candidates = [candle.high, candle.low, candle.open, candle.close];
  let best = rawPrice;
  let bestDist = Infinity;
  const threshold = Math.max(Math.abs(rawPrice) * maxSnapPct, 1e-8);
  for (const c of candidates) {
    const d = Math.abs(c - rawPrice);
    if (d < bestDist && d <= threshold) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

/**
 * Computes minimum distance from point (px, py) to line segment (x1,y1)-(x2,y2).
 */
export function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function formatChartPriceInput(val: number, marketId: string): string {
  if (!Number.isFinite(val) || val <= 0) return '';
  if (marketId === 'forex') return val.toFixed(4);
  if (val >= 100) return val.toFixed(2);
  if (val >= 1) return val.toFixed(4);
  return val.toFixed(6);
}

export function clampStrokeWidth(width?: number): number {
  if (typeof width !== 'number' || !Number.isFinite(width)) return 2;
  return Math.max(1, Math.min(6, Math.round(width)));
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(56, 189, 248, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Deletes an individual vertex from a multi-point drawing (such as Zigzag).
 * Returns null when deletion would leave fewer than minPoints vertices (caller should delete the drawing).
 */
export function removeDrawingPointAt(
  drawing: ChartDrawing,
  pointIdx: number,
  minPoints = 2
): ChartDrawing | null {
  if (pointIdx < 0 || pointIdx >= drawing.points.length) return drawing;
  if (drawing.points.length <= minPoints) return null;
  const nextPoints = drawing.points.filter((_, idx) => idx !== pointIdx);
  return { ...drawing, points: nextPoints };
}

/**
 * Computes the vertical pixel offset for a 3-point Trend Channel relative to its base line (p1->p2)
 * at the horizontal position of p3.
 */
export function computeTrendChannelOffsetY(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number
): number {
  if (Math.abs(x2 - x1) < 0.001) return y3 - y1;
  const t = (x3 - x1) / (x2 - x1);
  const baseAtX3 = y1 + t * (y2 - y1);
  return y3 - baseAtX3;
}

/**
 * Converts a fractional bar index into a smoothly interpolated timestamp,
 * extrapolating cleanly past both the left edge (< 0) and right edge (>= N).
 */
export function barIndexToTimestamp(
  barIdx: number,
  points: ChartPoint[],
  fallbackStepMs?: number
): number {
  const N = points.length;
  if (N === 0) return Date.now();
  const safeStep =
    typeof fallbackStepMs === 'number' && Number.isFinite(fallbackStepMs) && fallbackStepMs > 0
      ? fallbackStepMs
      : computeMedianBarStepMs(points);
  if (barIdx <= 0) {
    return points[0].timestamp + barIdx * safeStep;
  }
  if (barIdx >= N - 1) {
    return points[N - 1].timestamp + (barIdx - (N - 1)) * safeStep;
  }
  const lo = Math.floor(barIdx);
  const hi = Math.min(N - 1, lo + 1);
  const frac = barIdx - lo;
  const t0 = points[lo].timestamp;
  const t1 = points[hi].timestamp;
  return t0 + frac * (t1 - t0);
}

/**
 * Moves a single vertex/endpoint of a drawing to (targetBar, targetPrice) without altering other points.
 */
export function moveDrawingPointAt(
  origPoints: ChartDrawingPoint[],
  pointIdx: number,
  targetBar: number,
  targetPrice: number,
  points: ChartPoint[],
  fallbackStepMs?: number
): ChartDrawingPoint[] {
  const safeStep =
    typeof fallbackStepMs === 'number' && Number.isFinite(fallbackStepMs) && fallbackStepMs > 0
      ? fallbackStepMs
      : computeMedianBarStepMs(points);
  const safePrice = Math.max(0.000001, targetPrice);
  const nextTs = barIndexToTimestamp(targetBar, points, safeStep);
  return origPoints.map((pt, idx) =>
    idx === pointIdx
      ? {
          timestamp: nextTs,
          barIdxFallback: targetBar,
          price: safePrice,
        }
      : pt
  );
}

/**
 * Translates every point in a drawing together by (dBar, dPrice) smoothly in fractional bar coordinates,
 * preserving exact Trend Line / Zigzag / Channel shape and slope.
 */
export function translateDrawingPoints(
  origPoints: ChartDrawingPoint[],
  dBar: number,
  dPrice: number,
  points: ChartPoint[],
  fallbackStepMs?: number
): ChartDrawingPoint[] {
  const safeStep =
    typeof fallbackStepMs === 'number' && Number.isFinite(fallbackStepMs) && fallbackStepMs > 0
      ? fallbackStepMs
      : computeMedianBarStepMs(points);
  return origPoints.map((pt) => {
    const origBar = resolveDrawingBarIndex(pt, points, safeStep);
    const nextBar = origBar + dBar;
    return {
      timestamp: barIndexToTimestamp(nextBar, points, safeStep),
      barIdxFallback: nextBar,
      price: Math.max(0.000001, pt.price + dPrice),
    };
  });
}

/**
 * Translates every point in a drawing by fractional bar delta (dBar) and an exact Y-space price mapper
 * (shiftPriceFn), guaranteeing 1:1 finger tracking in both Linear and Logarithmic price scales.
 */
export function translateDrawingPointsWithYMapper(
  origPoints: ChartDrawingPoint[],
  dBar: number,
  shiftPriceFn: (origPrice: number) => number,
  points: ChartPoint[],
  fallbackStepMs?: number
): ChartDrawingPoint[] {
  const safeStep =
    typeof fallbackStepMs === 'number' && Number.isFinite(fallbackStepMs) && fallbackStepMs > 0
      ? fallbackStepMs
      : computeMedianBarStepMs(points);
  return origPoints.map((pt) => {
    const origBar = resolveDrawingBarIndex(pt, points, safeStep);
    const nextBar = origBar + dBar;
    const mappedPrice = shiftPriceFn(pt.price);
    return {
      timestamp: barIndexToTimestamp(nextBar, points, safeStep),
      barIdxFallback: nextBar,
      price: Number.isFinite(mappedPrice) ? Math.max(0.000001, mappedPrice) : pt.price,
    };
  });
}

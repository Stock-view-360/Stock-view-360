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
 * Resolves a drawing point's fractional bar index against the active candle array
 * by nearest timestamp, falling back gracefully when viewing another timeframe.
 */
export function resolveDrawingBarIndex(
  pt: ChartDrawingPoint,
  points: ChartPoint[]
): number {
  const N = points.length;
  if (N === 0) return 0;
  if (!Number.isFinite(pt.timestamp) || pt.timestamp <= 0) {
    return Math.max(0, Math.min(N - 1, pt.barIdxFallback));
  }
  if (pt.timestamp <= points[0].timestamp) {
    const avgStep =
      N > 1 ? Math.max(1, (points[N - 1].timestamp - points[0].timestamp) / (N - 1)) : 60_000;
    return (pt.timestamp - points[0].timestamp) / avgStep;
  }
  if (pt.timestamp >= points[N - 1].timestamp) {
    const avgStep =
      N > 1 ? Math.max(1, (points[N - 1].timestamp - points[0].timestamp) / (N - 1)) : 60_000;
    return N - 1 + (pt.timestamp - points[N - 1].timestamp) / avgStep;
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
  maxSnapPct = 0.018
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

import type { ChartDrawing, DrawingLineStyle, DrawingToolType } from '../types/chartTools.ts';
import type { ChartPoint } from '../types/market.ts';
import { resolveDrawingBarIndex } from './chartGeometry.ts';

export const FIB_CHANNEL_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618] as const;
export const FIB_TIME_ZONES = [1, 2, 3, 5, 8, 13, 21, 34] as const;
export const GANN_RATIOS = [
  { label: '1×8', mult: 0.125 },
  { label: '1×4', mult: 0.25 },
  { label: '1×3', mult: 1 / 3 },
  { label: '1×2', mult: 0.5 },
  { label: '1×1', mult: 1 },
  { label: '2×1', mult: 2 },
  { label: '3×1', mult: 3 },
  { label: '4×1', mult: 4 },
  { label: '8×1', mult: 8 },
] as const;

export const SINGLE_POINT_TOOLS: ReadonlySet<DrawingToolType> = new Set([
  'pricemarker',
  'hline',
  'hray',
  'vline',
  'crossline',
  'avwap',
]);

export const FREEHAND_TOOLS: ReadonlySet<DrawingToolType> = new Set([
  'brush',
  'highlighter',
]);

export const BREAKOUT_ALERT_TOOLS: ReadonlySet<DrawingToolType> = new Set([
  'hline',
  'hray',
  'trendline',
  'ray',
  'extline',
  'infoline',
  'trendangle',
]);

export const FIXED_MULTIPOINT_COUNTS: Partial<Record<DrawingToolType, number>> = {
  channel: 3,
  trendchannel: 3,
  flatchannel: 3,
  disjointchannel: 3,
  pitchfork: 3,
  fibchannel: 3,
  xabcd: 5,
  headshoulders: 5,
  elliott: 6,
};

export function getDrawingLineDash(style?: DrawingLineStyle, isPreview = false): number[] {
  if (isPreview) return [4, 3];
  if (style === 'dashed') return [8, 5];
  if (style === 'dotted') return [2, 4];
  return [];
}

export function computeTrendAngleDeg(x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y1 - y2; // invert Y so upward slope is positive degrees
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return 0;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

export interface RegressionResult {
  startIdx: number;
  endIdx: number;
  startPrice: number;
  endPrice: number;
  slope: number;
  intercept: number;
  stdDev: number;
}

/**
 * Computes true OLS linear regression best-fit line and residual standard deviation
 * across close prices between startIdx and endIdx inclusive.
 */
export function computeRegressionChannel(
  points: ChartPoint[],
  idxA: number,
  idxB: number
): RegressionResult | null {
  if (points.length < 2) return null;
  const lo = Math.max(0, Math.min(points.length - 1, Math.round(Math.min(idxA, idxB))));
  const hi = Math.max(0, Math.min(points.length - 1, Math.round(Math.max(idxA, idxB))));
  const n = hi - lo + 1;
  if (n < 2) return null;

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = points[lo + i].close;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-9) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;

  let sqErr = 0;
  for (let i = 0; i < n; i++) {
    const est = intercept + slope * i;
    const diff = points[lo + i].close - est;
    sqErr += diff * diff;
  }
  const stdDev = Math.sqrt(sqErr / n);

  return {
    startIdx: lo,
    endIdx: hi,
    startPrice: intercept,
    endPrice: intercept + slope * (n - 1),
    slope,
    intercept,
    stdDev,
  };
}

export interface AnchoredVwapPoint {
  barIdx: number;
  price: number;
}

export interface AnchoredVwapResult {
  points: AnchoredVwapPoint[];
  usesTypicalMean: boolean;
}

/**
 * Computes true cumulative VWAP starting at anchorIdx.
 * If provider reports zero volume across the anchored range, honestly falls back
 * to cumulative typical-price mean and flags usesTypicalMean: true.
 */
export function computeAnchoredVwap(
  points: ChartPoint[],
  anchorIdx: number
): AnchoredVwapResult {
  const start = Math.max(0, Math.min(points.length - 1, Math.round(anchorIdx)));
  let cumPV = 0;
  let cumV = 0;
  let cumTP = 0;
  let count = 0;
  const out: AnchoredVwapPoint[] = [];

  for (let i = start; i < points.length; i++) {
    const pt = points[i];
    const tp = (pt.high + pt.low + pt.close) / 3;
    const vol = Number(pt.volume) || 0;
    if (vol > 0) {
      cumPV += tp * vol;
      cumV += vol;
    }
    cumTP += tp;
    count += 1;
    out.push({
      barIdx: i,
      price: cumV > 0 ? cumPV / cumV : cumTP / count,
    });
  }

  return {
    points: out,
    usesTypicalMean: cumV <= 0,
  };
}

/**
 * Checks if live price has crossed a horizontal or sloped alert-enabled drawing.
 */
export function detectDrawingCross(
  dr: ChartDrawing,
  prevPrice: number,
  currPrice: number,
  points: ChartPoint[],
  stepMs: number
): 'UP' | 'DOWN' | null {
  if (!dr.alertOnCross || dr.hidden || !BREAKOUT_ALERT_TOOLS.has(dr.tool)) return null;
  if (!Number.isFinite(prevPrice) || !Number.isFinite(currPrice) || prevPrice <= 0 || currPrice <= 0) {
    return null;
  }

  let levelPrice: number | null = null;
  if ((dr.tool === 'hline' || dr.tool === 'hray') && dr.points[0]) {
    levelPrice = dr.points[0].price;
  } else if (dr.points.length >= 2 && points.length >= 2) {
    const b1 = resolveDrawingBarIndex(dr.points[0], points, stepMs);
    const b2 = resolveDrawingBarIndex(dr.points[1], points, stepMs);
    const lastBar = points.length - 1;
    if (Math.abs(b2 - b1) >= 1e-6) {
      if (dr.tool === 'trendline' && (lastBar < Math.min(b1, b2) - 0.5 || lastBar > Math.max(b1, b2) + 0.5)) {
        return null;
      }
      if (dr.tool === 'ray' && (b2 >= b1 ? lastBar < b1 - 0.5 : lastBar > b1 + 0.5)) {
        return null;
      }
      const t = (lastBar - b1) / (b2 - b1);
      levelPrice = dr.points[0].price + t * (dr.points[1].price - dr.points[0].price);
    }
  }

  if (levelPrice === null || !Number.isFinite(levelPrice) || levelPrice <= 0) return null;
  if (prevPrice < levelPrice && currPrice >= levelPrice) return 'UP';
  if (prevPrice > levelPrice && currPrice <= levelPrice) return 'DOWN';
  return null;
}

export function getDrawingDisplayName(tool: DrawingToolType): string {
  switch (tool) {
    case 'pricemarker': return 'Price Mark';
    case 'trendline': return 'Trendline';
    case 'zigzag': return 'Zigzag';
    case 'hline': return 'H-Line';
    case 'hray': return 'H-Ray';
    case 'vline': return 'V-Line';
    case 'crossline': return 'Cross Line';
    case 'ray': return 'Ray';
    case 'extline': return 'Extended Line';
    case 'infoline': return 'Info Line';
    case 'trendangle': return 'Trend Angle';
    case 'channel': return 'Parallel Ch.';
    case 'trendchannel': return 'Trend Ch. (3pt)';
    case 'regchannel': return 'Regression Ch.';
    case 'flatchannel': return 'Flat Top/Bot';
    case 'disjointchannel': return 'Disjoint Ch.';
    case 'pitchfork': return 'Pitchfork';
    case 'fib': return 'Fib Retrace';
    case 'fibext': return 'Fib Extension';
    case 'fibchannel': return 'Fib Channel';
    case 'fibtimezone': return 'Fib Time Zone';
    case 'gannfan': return 'Gann Fan';
    case 'avwap': return 'Anchored VWAP';
    case 'xabcd': return 'Harmonic XABCD';
    case 'headshoulders': return 'Head & Shoulders';
    case 'elliott': return 'Elliott Wave';
    case 'rect': return 'Rectangle';
    case 'circle': return 'Circle';
    case 'brush': return 'Brush';
    case 'highlighter': return 'Highlighter';
    case 'arrow': return 'Arrow';
    case 'text': return 'Text';
    case 'callout': return 'Callout';
    case 'measure': return 'Price Range';
    case 'daterange': return 'Date Range';
    case 'longpos': return 'Long Position';
    case 'shortpos': return 'Short Position';
    default: return 'Cursor';
  }
}

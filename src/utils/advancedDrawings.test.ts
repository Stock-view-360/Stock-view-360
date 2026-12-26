import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAnchoredVwap,
  computeRegressionChannel,
  computeTrendAngleDeg,
  detectDrawingCross,
  getDrawingLineDash,
} from './advancedDrawings.ts';
import type { ChartPoint } from '../types/market.ts';

function makeBars(closes: number[], volume = 100): ChartPoint[] {
  return closes.map((c, i) => ({
    timestamp: 1_700_000_000_000 + i * 60_000,
    label: `T${i}`,
    open: c - 0.5,
    high: c + 1,
    low: c - 1,
    close: c,
    volume,
  }));
}

test('computeRegressionChannel fits exact straight line with zero residual stdDev', () => {
  const bars = makeBars([100, 102, 104, 106, 108, 110]);
  const res = computeRegressionChannel(bars, 0, 5);
  assert.ok(res);
  assert.ok(Math.abs(res.slope - 2) < 1e-6);
  assert.ok(Math.abs(res.startPrice - 100) < 1e-6);
  assert.ok(Math.abs(res.endPrice - 110) < 1e-6);
  assert.ok(res.stdDev < 1e-6);
});

test('computeAnchoredVwap uses real volume and falls back safely when volume is zero', () => {
  const barsWithVol = makeBars([100, 110, 120], 100);
  barsWithVol[2].volume = 300;
  const vwap = computeAnchoredVwap(barsWithVol, 0);
  assert.equal(vwap.usesTypicalMean, false);
  assert.equal(vwap.points.length, 3);
  assert.ok(vwap.points[2].price > 110);

  const zeroVolBars = makeBars([100, 110, 120], 0);
  const fallback = computeAnchoredVwap(zeroVolBars, 0);
  assert.equal(fallback.usesTypicalMean, true);
  assert.ok(Math.abs(fallback.points[2].price - 110) < 1e-6);
});

test('computeTrendAngleDeg and getDrawingLineDash work accurately', () => {
  assert.ok(Math.abs(computeTrendAngleDeg(0, 100, 100, 0) - 45) < 1e-6);
  assert.ok(Math.abs(computeTrendAngleDeg(0, 0, 100, 100) + 45) < 1e-6);
  assert.deepEqual(getDrawingLineDash('solid'), []);
  assert.deepEqual(getDrawingLineDash('dashed'), [8, 5]);
  assert.deepEqual(getDrawingLineDash('dotted'), [2, 4]);
});

test('detectDrawingCross detects UP and DOWN crosses across hline and hray', () => {
  const bars = makeBars([95, 100, 105]);
  const dr = {
    id: 'd1',
    tool: 'hray' as const,
    color: '#2962FF',
    alertOnCross: true,
    points: [{ timestamp: bars[0].timestamp, barIdxFallback: 0, price: 100 }],
  };
  assert.equal(detectDrawingCross(dr, 98, 101, bars, 60_000), 'UP');
  assert.equal(detectDrawingCross(dr, 102, 99, bars, 60_000), 'DOWN');
  assert.equal(detectDrawingCross(dr, 101, 103, bars, 60_000), null);
  assert.equal(detectDrawingCross({ ...dr, hidden: true }, 98, 101, bars, 60_000), null);
});

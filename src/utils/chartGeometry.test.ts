import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChartDrawing } from '../types/chartTools.ts';
import type { ChartPoint } from '../types/market.ts';
import {
  barIndexToTimestamp,
  clampStrokeWidth,
  computeMedianBarStepMs,
  computeTrendChannelOffsetY,
  distToSegment,
  hexToRgba,
  moveDrawingPointAt,
  removeDrawingPointAt,
  resolveDrawingBarIndex,
  snapPriceToCandleOHLC,
  translateDrawingPoints,
  translateDrawingPointsWithYMapper,
} from './chartGeometry.ts';

test('clampStrokeWidth bounds values to [1, 6] and defaults invalid values to 2', () => {
  assert.equal(clampStrokeWidth(undefined), 2);
  assert.equal(clampStrokeWidth(Number.NaN), 2);
  assert.equal(clampStrokeWidth(0), 1);
  assert.equal(clampStrokeWidth(-5), 1);
  assert.equal(clampStrokeWidth(2.6), 3);
  assert.equal(clampStrokeWidth(12), 6);
});

test('hexToRgba handles 6-char, 3-char, and invalid hex values', () => {
  assert.equal(hexToRgba('#2962FF', 0.5), 'rgba(41, 98, 255, 0.5)');
  assert.equal(hexToRgba('#0f8', 0.25), 'rgba(0, 255, 136, 0.25)');
  assert.equal(hexToRgba('not-a-color', 0.13), 'rgba(56, 189, 248, 0.13)');
});

test('removeDrawingPointAt removes an individual vertex while enforcing minPoints', () => {
  const zigzag: ChartDrawing = {
    id: 'zz_1',
    tool: 'zigzag',
    color: '#38BDF8',
    strokeWidth: 3,
    points: [
      { timestamp: 1000, price: 100, barIdxFallback: 0 },
      { timestamp: 2000, price: 112, barIdxFallback: 1 },
      { timestamp: 3000, price: 105, barIdxFallback: 2 },
    ],
  };

  const afterRemoveMid = removeDrawingPointAt(zigzag, 1, 2);
  assert.ok(afterRemoveMid);
  assert.equal(afterRemoveMid.points.length, 2);
  assert.equal(afterRemoveMid.points[0].price, 100);
  assert.equal(afterRemoveMid.points[1].price, 105);
  assert.equal(afterRemoveMid.strokeWidth, 3);

  // Removing again leaves fewer than 2 points -> returns null so caller deletes drawing
  assert.equal(removeDrawingPointAt(afterRemoveMid, 0, 2), null);

  // Out-of-range index returns unchanged reference
  assert.equal(removeDrawingPointAt(zigzag, -1, 2), zigzag);
  assert.equal(removeDrawingPointAt(zigzag, 9, 2), zigzag);
});

test('computeTrendChannelOffsetY calculates offset for horizontal, sloped, and vertical bases', () => {
  assert.equal(computeTrendChannelOffsetY(0, 100, 100, 100, 50, 140), 40);
  // Sloped base goes from (0, 100) to (100, 200); at x=50 base is 150
  assert.equal(computeTrendChannelOffsetY(0, 100, 100, 200, 50, 180), 30);
  // Vertical base falls back to y3 - y1
  assert.equal(computeTrendChannelOffsetY(50, 100, 50, 200, 80, 125), 25);
});

test('resolveDrawingBarIndex interpolates timestamps and extrapolates outside bounds', () => {
  const candles: ChartPoint[] = [
    { timestamp: 1000, label: 'T1', open: 10, high: 12, low: 9, close: 11, volume: 100 },
    { timestamp: 2000, label: 'T2', open: 11, high: 13, low: 10, close: 12, volume: 120 },
    { timestamp: 3000, label: 'T3', open: 12, high: 15, low: 11, close: 14, volume: 140 },
  ];

  assert.equal(resolveDrawingBarIndex({ timestamp: 1500, price: 11, barIdxFallback: 0 }, candles), 0.5);
  assert.equal(resolveDrawingBarIndex({ timestamp: 4000, price: 15, barIdxFallback: 2 }, candles), 3);
  assert.equal(resolveDrawingBarIndex({ timestamp: 0, price: 10, barIdxFallback: 1 }, candles), 1);
});

test('distToSegment computes exact perpendicular and endpoint distances', () => {
  assert.equal(distToSegment(5, 3, 0, 0, 10, 0), 3);
  assert.equal(distToSegment(-3, 4, 0, 0, 10, 0), 5);
});

test('snapPriceToCandleOHLC snaps within tight threshold and leaves distant prices intact', () => {
  const candles: ChartPoint[] = [
    { timestamp: 1000, label: 'T1', open: 100, high: 105, low: 98, close: 102, volume: 1000 },
  ];

  assert.equal(snapPriceToCandleOHLC(0, 104.7, candles), 105);
  assert.equal(snapPriceToCandleOHLC(0, 103.5, candles), 103.5);
  assert.equal(snapPriceToCandleOHLC(0, 120, candles), 120);
});

test('barIndexToTimestamp smoothly interpolates sub-bar and extrapolates left and right', () => {
  const candles: ChartPoint[] = [
    { timestamp: 1000, label: 'T1', open: 10, high: 12, low: 9, close: 11, volume: 100 },
    { timestamp: 2000, label: 'T2', open: 11, high: 13, low: 10, close: 12, volume: 120 },
    { timestamp: 3000, label: 'T3', open: 12, high: 15, low: 11, close: 14, volume: 140 },
  ];

  assert.equal(barIndexToTimestamp(0.25, candles, 1000), 1250);
  assert.equal(barIndexToTimestamp(-0.5, candles, 1000), 500);
  assert.equal(barIndexToTimestamp(3.5, candles, 1000), 4500);
});

test('moveDrawingPointAt adjusts only the targeted endpoint independently', () => {
  const candles: ChartPoint[] = [
    { timestamp: 1000, label: 'T1', open: 100, high: 105, low: 95, close: 102, volume: 100 },
    { timestamp: 2000, label: 'T2', open: 102, high: 108, low: 100, close: 107, volume: 120 },
    { timestamp: 3000, label: 'T3', open: 107, high: 112, low: 104, close: 110, volume: 140 },
  ];
  const orig = [
    { timestamp: 1000, barIdxFallback: 0, price: 100 },
    { timestamp: 3000, barIdxFallback: 2, price: 110 },
  ];
  const moved = moveDrawingPointAt(orig, 1, 1.5, 118, candles, 1000);
  assert.deepEqual(moved[0], orig[0]);
  assert.equal(moved[1].timestamp, 2500);
  assert.equal(moved[1].barIdxFallback, 1.5);
  assert.equal(moved[1].price, 118);
});

test('translateDrawingPoints shifts trend lines, channels, and zigzags smoothly preserving shape', () => {
  const candles: ChartPoint[] = [
    { timestamp: 1000, label: 'T1', open: 100, high: 105, low: 95, close: 102, volume: 100 },
    { timestamp: 2000, label: 'T2', open: 102, high: 108, low: 100, close: 107, volume: 120 },
    { timestamp: 3000, label: 'T3', open: 107, high: 112, low: 104, close: 110, volume: 140 },
  ];
  const channel = [
    { timestamp: 1000, barIdxFallback: 0, price: 100 },
    { timestamp: 2000, barIdxFallback: 1, price: 110 },
    { timestamp: 1500, barIdxFallback: 0.5, price: 115 },
  ];
  const shifted = translateDrawingPoints(channel, 0.25, -5, candles, 1000);
  assert.equal(shifted[0].timestamp, 1250);
  assert.equal(shifted[1].timestamp, 2250);
  assert.equal(shifted[2].timestamp, 1750);
  // Slope and channel height remain exact
  assert.equal(shifted[1].price - shifted[0].price, 10);
  assert.equal(shifted[2].price - shifted[0].price, 15);
  assert.equal(shifted[0].price, 95);
});

test('barIndexToTimestamp and resolveDrawingBarIndex are exact inverses across NSE intraday overnight and weekend gaps', () => {
  const FIVE_MIN = 5 * 60_000;
  const candles: ChartPoint[] = [];
  // Day 1 (Friday): 5 candles
  const day1Start = Date.UTC(2026, 0, 2, 3, 45);
  for (let i = 0; i < 5; i++) {
    candles.push({
      timestamp: day1Start + i * FIVE_MIN,
      label: `F${i}`,
      open: 24000,
      high: 24020,
      low: 23980,
      close: 24010,
      volume: 100,
    });
  }
  // Weekend gap -> Day 2 (Monday): 5 candles
  const day2Start = Date.UTC(2026, 0, 5, 3, 45);
  for (let i = 0; i < 5; i++) {
    candles.push({
      timestamp: day2Start + i * FIVE_MIN,
      label: `M${i}`,
      open: 24100,
      high: 24120,
      low: 24080,
      close: 24110,
      volume: 100,
    });
  }

  const medianStep = computeMedianBarStepMs(candles);
  assert.equal(medianStep, FIVE_MIN);

  for (const bar of [-2.5, -0.25, 0, 2.3, 4.7, 5, 7.25, 9, 12.25]) {
    const ts = barIndexToTimestamp(bar, candles, medianStep);
    const resolved = resolveDrawingBarIndex({ timestamp: ts, price: 24000, barIdxFallback: 0 }, candles, medianStep);
    assert.ok(Math.abs(resolved - bar) < 1e-6, `Expected ${bar}, got ${resolved}`);
  }

  // Dragging past left edge and right edge by +1.5 bars preserves exact width (3.5 bars -> 3.5 bars)
  const orig = [
    { timestamp: barIndexToTimestamp(0.5, candles, medianStep), barIdxFallback: 0.5, price: 24000 },
    { timestamp: barIndexToTimestamp(4.0, candles, medianStep), barIdxFallback: 4.0, price: 24050 },
  ];
  const movedLeft = translateDrawingPoints(orig, -2.0, 0, candles, medianStep);
  const b0 = resolveDrawingBarIndex(movedLeft[0], candles, medianStep);
  const b1 = resolveDrawingBarIndex(movedLeft[1], candles, medianStep);
  assert.ok(Math.abs(b0 - -1.5) < 1e-6);
  assert.ok(Math.abs(b1 - 2.0) < 1e-6);
  assert.ok(Math.abs((b1 - b0) - 3.5) < 1e-6);

  const movedRight = translateDrawingPoints(orig, 7.5, 0, candles, medianStep);
  const r0 = resolveDrawingBarIndex(movedRight[0], candles, medianStep);
  const r1 = resolveDrawingBarIndex(movedRight[1], candles, medianStep);
  assert.ok(Math.abs(r0 - 8.0) < 1e-6);
  assert.ok(Math.abs(r1 - 11.5) < 1e-6);
  assert.ok(Math.abs((r1 - r0) - 3.5) < 1e-6);
});

test('translateDrawingPointsWithYMapper preserves exact pixel displacement and slope in log scale', () => {
  const candles: ChartPoint[] = [
    { timestamp: 1000, label: 'T1', open: 100, high: 120, low: 90, close: 110, volume: 100 },
    { timestamp: 2000, label: 'T2', open: 110, high: 400, low: 105, close: 350, volume: 100 },
  ];
  const mapPriceToY = (v: number) => 400 - Math.log10(v) * 100;
  const mapYToPrice = (y: number) => Math.pow(10, (400 - y) / 100);
  const orig = [
    { timestamp: 1000, barIdxFallback: 0, price: 100 },
    { timestamp: 2000, barIdxFallback: 1, price: 400 },
  ];
  const dy = -40; // Drag up by 40 pixels
  const shifted = translateDrawingPointsWithYMapper(
    orig,
    0.5,
    (p) => mapYToPrice(mapPriceToY(p) + dy),
    candles,
    1000
  );
  const origY0 = mapPriceToY(orig[0].price);
  const origY1 = mapPriceToY(orig[1].price);
  const newY0 = mapPriceToY(shifted[0].price);
  const newY1 = mapPriceToY(shifted[1].price);
  assert.ok(Math.abs((newY0 - origY0) - dy) < 1e-6);
  assert.ok(Math.abs((newY1 - origY1) - dy) < 1e-6);
  assert.ok(Math.abs((newY1 - newY0) - (origY1 - origY0)) < 1e-6);
});


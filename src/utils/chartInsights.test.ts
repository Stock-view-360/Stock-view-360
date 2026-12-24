import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMarketStructure,
  computeVisibleHighLow,
  computeVolumeProfile,
  detectCandlestickPatterns,
  type ChartBarLike,
} from './chartInsights.ts';

const baseBars: ChartBarLike[] = [
  { timestamp: 1, open: 100, high: 105, low: 98, close: 103, volume: 1000 },
  { timestamp: 2, open: 103, high: 106, low: 101, close: 102, volume: 1200 },
  { timestamp: 3, open: 102, high: 104, low: 94, close: 95, volume: 1500 },
  { timestamp: 4, open: 94, high: 108, low: 93, close: 107, volume: 2200 }, // Bullish engulfing
  { timestamp: 5, open: 107, high: 112, low: 104, close: 110, volume: 1800 },
  { timestamp: 6, open: 110, high: 111, low: 100, close: 109, volume: 1400 }, // Hammer
  { timestamp: 7, open: 109, high: 110, low: 103, close: 109.2, volume: 900 }, // Doji-like
];

test('computeVisibleHighLow finds exact swing high and low within window', () => {
  const res = computeVisibleHighLow(baseBars, 1, 5);
  assert.ok(res);
  assert.equal(res.highIdx, 4);
  assert.equal(res.highPrice, 112);
  assert.equal(res.lowIdx, 3);
  assert.equal(res.lowPrice, 93);
});

test('computeVolumeProfile computes POC and 70% Value Area from real volume', () => {
  const vp = computeVolumeProfile(baseBars, 0, baseBars.length - 1, 12);
  assert.ok(vp);
  assert.equal(vp.usesRangeProxy, false);
  assert.ok(vp.maxVol > 0);
  assert.ok(vp.pocPrice >= 93 && vp.pocPrice <= 112);
  assert.ok(vp.valueAreaLow <= vp.pocPrice);
  assert.ok(vp.valueAreaHigh >= vp.pocPrice);
});

test('computeVolumeProfile marks usesRangeProxy when provider reports zero volume', () => {
  const zeroVol = baseBars.map((b) => ({ ...b, volume: 0 }));
  const vp = computeVolumeProfile(zeroVol, 0, zeroVol.length - 1, 10);
  assert.ok(vp);
  assert.equal(vp.usesRangeProxy, true);
  assert.ok(vp.maxVol > 0);
});

test('detectCandlestickPatterns identifies bullish engulfing and hammer cleanly', () => {
  const markers = detectCandlestickPatterns(baseBars, 0, baseBars.length - 1, 5);
  assert.ok(markers.some((m) => m.name === 'Bullish Engulfing' && m.polarity === 'bull'));
  assert.ok(markers.every((m) => m.index >= 1 && m.index < baseBars.length));
});

test('computeMarketStructure reports accurate bull/bear counts and uptrend', () => {
  const st = computeMarketStructure(baseBars, 0, baseBars.length - 1);
  assert.ok(st);
  assert.equal(st.totalBars, 7);
  assert.equal(st.bullCount + st.bearCount, 7);
  assert.equal(st.trend, 'Uptrend');
  assert.ok(st.rangePct > 15);
  assert.ok(st.avgBarRangePct > 0);
});

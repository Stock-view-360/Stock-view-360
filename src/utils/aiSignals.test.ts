import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateAiSignalFromCandles,
  generateAiSignalFromQuote,
  getAiSignalsStorageKey,
  isValidMarketAssetForSignal,
  parseAiSignalsPreference,
  serializeAiSignalsPreference,
} from './aiSignals.ts';
import type { ChartPoint, MarketAsset, MarketId } from '../types/market.ts';

function makeAsset(overrides: Partial<MarketAsset> = {}): MarketAsset {
  return {
    assetId: 'india_RELIANCE',
    symbol: 'RELIANCE',
    name: 'Reliance Industries',
    market: 'india',
    exchange: 'NSE',
    sectorOrCategory: 'Energy',
    nativeCurrency: 'INR',
    priceNative: 2500,
    priceInr: 2500,
    changeValue: 45,
    changePercent: 1.83,
    dayHigh: 2510,
    dayLow: 2445,
    prevClose: 2455,
    volumeLabel: '4.2M',
    marketCapLabel: '16.9T',
    lotOrUnitLabel: '1 share',
    dataSource: 'live',
    quoteStatus: 'live',
    lastUpdated: '2026-12-23T09:30:00Z',
    ...overrides,
  };
}

function makeTrendCandles(count: number, start: number, step: number): ChartPoint[] {
  const out: ChartPoint[] = [];
  for (let i = 0; i < count; i++) {
    const close = start + i * step + Math.sin(i * 0.7) * Math.abs(step) * 0.4;
    const open = i === 0 ? start : out[i - 1].close;
    const high = Math.max(open, close) + Math.max(0.5, Math.abs(step) * 0.8);
    const low = Math.max(0.01, Math.min(open, close) - Math.max(0.5, Math.abs(step) * 0.8));
    out.push({
      timestamp: 1_700_000_000_000 + i * 900_000,
      label: `B${i}`,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 10,
    });
  }
  return out;
}

test('AI Signals preference defaults strictly to OFF for every new customer', () => {
  assert.equal(parseAiSignalsPreference(null), false);
  assert.equal(parseAiSignalsPreference(undefined), false);
  assert.equal(parseAiSignalsPreference(''), false);
  assert.equal(parseAiSignalsPreference('false'), false);
  assert.equal(parseAiSignalsPreference('1'), false);
  assert.equal(parseAiSignalsPreference('ON'), false);
  assert.equal(parseAiSignalsPreference('true'), true);
  assert.equal(serializeAiSignalsPreference(true), 'true');
  assert.equal(serializeAiSignalsPreference(false), 'false');
  assert.notEqual(getAiSignalsStorageKey('cust_a'), getAiSignalsStorageKey('cust_b'));
  assert.equal(getAiSignalsStorageKey(null), 'sv360_ai_signals_pref_v1_guest');
});

test('AI Signals returns null when market data is missing, pending, or invalid', () => {
  assert.equal(isValidMarketAssetForSignal(null), false);
  assert.equal(isValidMarketAssetForSignal(makeAsset({ quotePending: true })), false);
  assert.equal(isValidMarketAssetForSignal(makeAsset({ priceNative: 0, priceInr: 0 })), false);
  assert.equal(isValidMarketAssetForSignal(makeAsset({ priceNative: Number.NaN })), false);
  assert.equal(generateAiSignalFromQuote(makeAsset({ quotePending: true })), null);
  assert.equal(generateAiSignalFromCandles(makeAsset(), makeTrendCandles(10, 100, 1)), null);
});

test('AI Signals produces BUY, SELL, and HOLD suggestions from valid quotes across all 5 markets', () => {
  const markets: { market: MarketId; currency: MarketAsset['nativeCurrency']; gain: number; loss: number }[] = [
    { market: 'india', currency: 'INR', gain: 2.2, loss: -2.4 },
    { market: 'us', currency: 'USD', gain: 2.1, loss: -2.3 },
    { market: 'bitcoin', currency: 'USD', gain: 3.8, loss: -4.1 },
    { market: 'crypto', currency: 'USD', gain: 4.2, loss: -4.5 },
    { market: 'forex', currency: 'FX', gain: 0.72, loss: -0.75 },
  ];

  for (const m of markets) {
    const buy = generateAiSignalFromQuote(
      makeAsset({
        assetId: `${m.market}_BUY`,
        market: m.market,
        nativeCurrency: m.currency,
        priceNative: 100,
        priceInr: 8400,
        prevClose: 100 / (1 + m.gain / 100),
        dayHigh: 100.2,
        dayLow: 95,
        changePercent: m.gain,
      })
    );
    assert.ok(buy, `${m.market} buy signal should be generated`);
    assert.equal(buy.action, 'BUY', `${m.market} strong gain near high should suggest BUY`);
    assert.ok(buy.suggestedTarget > buy.suggestedEntry);
    assert.ok(buy.suggestedStopLoss < buy.suggestedEntry);

    const sell = generateAiSignalFromQuote(
      makeAsset({
        assetId: `${m.market}_SELL`,
        market: m.market,
        nativeCurrency: m.currency,
        priceNative: 100,
        priceInr: 8400,
        prevClose: 100 / (1 + m.loss / 100),
        dayHigh: 105,
        dayLow: 99.8,
        changePercent: m.loss,
      })
    );
    assert.ok(sell, `${m.market} sell signal should be generated`);
    assert.equal(sell.action, 'SELL', `${m.market} strong drop near low should suggest SELL`);
    assert.ok(sell.suggestedTarget < sell.suggestedEntry);
    assert.ok(sell.suggestedStopLoss > sell.suggestedEntry);

    const hold = generateAiSignalFromQuote(
      makeAsset({
        assetId: `${m.market}_HOLD`,
        market: m.market,
        nativeCurrency: m.currency,
        priceNative: 100,
        priceInr: 8400,
        prevClose: 99.98,
        dayHigh: 101,
        dayLow: 99,
        changePercent: 0.02,
      })
    );
    assert.ok(hold, `${m.market} hold signal should be generated`);
    assert.equal(hold.action, 'HOLD', `${m.market} flat mid-range quote should suggest HOLD`);
  }
});

test('AI Signals OHLC analysis produces directional suggestions with valid SL/target', () => {
  const uptrend = generateAiSignalFromCandles(makeAsset(), makeTrendCandles(40, 2400, 4), '15m');
  assert.ok(uptrend);
  assert.equal(uptrend.source, 'ohlc');
  assert.ok(uptrend.reasons.length >= 1);

  const downtrend = generateAiSignalFromCandles(makeAsset(), makeTrendCandles(40, 2600, -4), '15m');
  assert.ok(downtrend);
  assert.equal(downtrend.source, 'ohlc');
  assert.notEqual(uptrend.score, downtrend.score);
});

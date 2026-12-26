import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCagrPercent,
  computeCompoundingFuture,
  computePositionSizing,
} from './calculators.ts';
import { computeAllocationSlices } from './subWallets.ts';
import { markLessonCompleted } from './learningData.ts';
import { loadAssetNotes, saveAssetNote } from './assetNotes.ts';
import { buildDailyMarketSummaryText } from './dailySummary.ts';
import type { MarketAsset } from '../types/market.ts';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

test('computePositionSizing calculates qty, risk, reward, and respects capital cap', () => {
  const res = computePositionSizing({
    capitalInr: 100000,
    riskPercent: 1,
    entryPrice: 1000,
    stopLossPrice: 980,
    targetPrice: 1060,
  });
  assert.equal(res.riskAmountInr, 1000);
  assert.equal(res.riskPerShare, 20);
  assert.equal(res.recommendedQty, 50);
  assert.equal(res.positionValueInr, 50000);
  assert.equal(res.potentialProfitInr, 3000);
  assert.equal(res.riskRewardRatio, 3);

  // When stop-loss equals entry, recommendedQty is 0
  const zero = computePositionSizing({
    capitalInr: 100000,
    riskPercent: 1,
    entryPrice: 1000,
    stopLossPrice: 1000,
  });
  assert.equal(zero.recommendedQty, 0);
});

test('computeCagrPercent and computeCompoundingFuture match standard math', () => {
  const cagr = computeCagrPercent(100000, 121000, 2);
  assert.equal(cagr, 10);
  assert.equal(computeCagrPercent(0, 100, 2), 0);

  const comp = computeCompoundingFuture(100000, 10, 2);
  assert.equal(comp.futureValue, 121000);
  assert.equal(comp.totalGain, 21000);
});

test('computeAllocationSlices aggregates by market and free cash sorted descending', () => {
  const slices = computeAllocationSlices(
    [
      { market: 'india', currentValueInr: 30000 },
      { market: 'india', currentValueInr: 20000 },
      { market: 'crypto', currentValueInr: 10000 },
    ],
    40000
  );
  assert.equal(slices.length, 3);
  assert.equal(slices[0].key, 'india');
  assert.equal(slices[0].pct, 50);
  assert.equal(slices[1].key, 'cash');
  assert.equal(slices[1].pct, 40);
  assert.equal(slices[2].key, 'crypto');
  assert.equal(slices[2].pct, 10);
});

test('markLessonCompleted increments consecutive streak and resets after missed day', () => {
  const store = createMemoryStorage();
  const day1 = markLessonCompleted({ completedIds: [], streakDays: 0, lastDate: '' }, 'risk-1pct', '2026-12-20', store);
  assert.equal(day1.streakDays, 1);
  assert.deepEqual(day1.completedIds, ['risk-1pct']);

  const day2 = markLessonCompleted(day1, 'rsi-div', '2026-12-21', store);
  assert.equal(day2.streakDays, 2);
  assert.equal(day2.completedIds.length, 2);

  // Same day does not double-increment streak
  const day2Again = markLessonCompleted(day2, 'adx-sideways', '2026-12-21', store);
  assert.equal(day2Again.streakDays, 2);

  // Missed day resets streak to 1
  const gapDay = markLessonCompleted(day2Again, 'greeks-theta', '2026-12-24', store);
  assert.equal(gapDay.streakDays, 1);
});

test('saveAssetNote trims, persists, and deletes empty notes', () => {
  const store = createMemoryStorage();
  saveAssetNote('india_RELIANCE', '  Breakout above 1450  ', store);
  assert.equal(loadAssetNotes(store).india_RELIANCE.note, 'Breakout above 1450');

  saveAssetNote('india_RELIANCE', '   ', store);
  assert.equal(loadAssetNotes(store).india_RELIANCE, undefined);
});

test('buildDailyMarketSummaryText formats bilingual portfolio and top movers summary', () => {
  const assets: MarketAsset[] = [
    {
      assetId: 'india_TCS',
      symbol: 'TCS',
      name: 'TCS',
      market: 'india',
      exchange: 'NSE',
      sectorOrCategory: 'IT',
      nativeCurrency: 'INR',
      priceNative: 4000,
      priceInr: 4000,
      changeValue: 100,
      changePercent: 2.5,
      dayHigh: 4050,
      dayLow: 3900,
      prevClose: 3900,
      volumeLabel: '1M',
      marketCapLabel: '14L Cr',
      lotOrUnitLabel: 'Share',
      dataSource: 'live',
    },
    {
      assetId: 'india_INFY',
      symbol: 'INFY',
      name: 'Infosys',
      market: 'india',
      exchange: 'NSE',
      sectorOrCategory: 'IT',
      nativeCurrency: 'INR',
      priceNative: 1500,
      priceInr: 1500,
      changeValue: -30,
      changePercent: -1.9,
      dayHigh: 1540,
      dayLow: 1490,
      prevClose: 1530,
      volumeLabel: '2M',
      marketCapLabel: '6L Cr',
      lotOrUnitLabel: 'Share',
      dataSource: 'live',
    },
  ];
  const hi = buildDailyMarketSummaryText({
    isHindi: true,
    totalPortfolioInr: 125000,
    totalPnlInr: 5000,
    openCount: 2,
    assets,
  });
  assert.match(hi, /Stock View 360/);
  assert.match(hi, /TCS/);
  assert.match(hi, /INFY/);
  assert.match(hi, /टॉप गेनर/);

  const en = buildDailyMarketSummaryText({
    isHindi: false,
    totalPortfolioInr: 125000,
    totalPnlInr: -1200,
    openCount: 1,
    assets,
  });
  assert.match(en, /Top Gainer: TCS/);
  assert.match(en, /Top Loser: INFY/);
});

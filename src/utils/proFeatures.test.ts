import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOptionPayoffCurve, computeBlackScholesGreeks } from './optionGreeks.ts';
import { buildClosedTradesCsv, sanitizeCsvCell } from './exportReport.ts';
import { evaluateAdvancedOrders, type AdvancedDemoOrder } from './advancedDemoOrders.ts';
import {
  createWatchlistFolder,
  DEFAULT_WATCHLIST_FOLDERS,
  toggleAssetInFolder,
} from './watchlistFolders.ts';

test('computeBlackScholesGreeks returns sane ATM Call/Put greeks and pricing', () => {
  const call = computeBlackScholesGreeks({
    type: 'CE',
    spot: 24500,
    strike: 24500,
    daysToExpiry: 30,
    ivPercent: 18,
  });
  const put = computeBlackScholesGreeks({
    type: 'PE',
    spot: 24500,
    strike: 24500,
    daysToExpiry: 30,
    ivPercent: 18,
  });
  assert.ok(call.price > 0 && put.price > 0);
  assert.ok(call.delta > 0.45 && call.delta < 0.7);
  assert.ok(put.delta < -0.3 && put.delta > -0.55);
  assert.ok(call.gamma > 0);
  assert.ok(call.theta < 0);
  assert.ok(call.vega > 0);
});

test('buildOptionPayoffCurve calculates breakeven and bounds accurately', () => {
  const buyCall = buildOptionPayoffCurve({
    type: 'CE',
    position: 'BUY',
    strike: 24000,
    premium: 200,
    lotSize: 50,
    lots: 2,
  });
  assert.equal(buyCall.breakeven, 24200);
  assert.equal(buyCall.maxProfit, 'UNLIMITED');
  assert.equal(buyCall.maxLoss, -20000);
});

test('sanitizeCsvCell neutralizes spreadsheet formula injection', () => {
  assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
  assert.equal(sanitizeCsvCell('+cmd|calc'), `"'+cmd|calc"`);
  assert.equal(sanitizeCsvCell('@bad'), `"'@bad"`);
  const csv = buildClosedTradesCsv([]);
  assert.ok(csv.includes('Closed At'));
  assert.ok(csv.includes('AI Assisted'));
});

test('evaluateAdvancedOrders triggers GTT and cancels opposite OCO leg atomically', () => {
  const orders: AdvancedDemoOrder[] = [
    {
      id: 'g1',
      kind: 'GTT',
      market: 'india',
      assetId: 'india_RELIANCE',
      symbol: 'RELIANCE',
      side: 'BUY',
      quantity: 2,
      triggerPrice: 3000,
      triggerCondition: 'ABOVE',
      status: 'ACTIVE',
      createdAt: '2026-12-26T00:00:00Z',
    },
    {
      id: 'o1',
      kind: 'OCO',
      market: 'india',
      assetId: 'india_TCS',
      symbol: 'TCS',
      side: 'BUY',
      quantity: 1,
      targetPrice: 4200,
      stopLossPrice: 3900,
      status: 'ACTIVE',
      createdAt: '2026-12-26T00:00:00Z',
    },
  ];

  const { updated, newlyTriggered } = evaluateAdvancedOrders(
    orders,
    (_id, _m, sym) => (sym === 'RELIANCE' ? 3010 : sym === 'TCS' ? 3890 : null),
    '2026-12-26T01:00:00Z'
  );
  assert.equal(newlyTriggered.length, 2);
  assert.equal(updated[0].status, 'TRIGGERED');
  assert.equal(updated[0].triggeredLeg, 'GTT');
  assert.equal(updated[1].status, 'TRIGGERED');
  assert.equal(updated[1].triggeredLeg, 'STOP_LOSS');
});

test('watchlist folder helpers create unique folders and toggle assets cleanly', () => {
  const withNew = createWatchlistFolder(DEFAULT_WATCHLIST_FOLDERS, 'Breakouts');
  assert.equal(withNew.length, DEFAULT_WATCHLIST_FOLDERS.length + 1);
  const dup = createWatchlistFolder(withNew, 'breakouts');
  assert.equal(dup.length, withNew.length);
  const toggled = toggleAssetInFolder(withNew, 'intraday', 'india_RELIANCE');
  assert.ok(toggled.find((f) => f.id === 'intraday')?.assetIds.includes('india_RELIANCE'));
  const untoggled = toggleAssetInFolder(toggled, 'intraday', 'india_RELIANCE');
  assert.ok(!untoggled.find((f) => f.id === 'intraday')?.assetIds.includes('india_RELIANCE'));
});

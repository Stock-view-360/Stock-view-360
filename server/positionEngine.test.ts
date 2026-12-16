import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_VIRTUAL_BALANCE_INR,
  calculateCancelPendingOrder,
  calculateClosePosition,
  calculateExecuteDemoOrder,
  calculateUpdatePositionSlTp,
  evaluatePortfolioAndPositions,
  type QuoteInput,
} from './positionEngine.ts';
import type { DemoPosition, DemoTrade } from '../src/types/market.ts';

const RELIANCE_QUOTE: QuoteInput = {
  assetId: 'india_RELIANCE_NSE',
  symbol: 'RELIANCE',
  name: 'Reliance Industries Ltd',
  market: 'india',
  exchange: 'NSE',
  nativeCurrency: 'INR',
  priceNative: 2500,
  priceInr: 2500,
  changePercent: 1.5,
  dataSource: 'demo',
};

const AAPL_QUOTE: QuoteInput = {
  assetId: 'us_AAPL',
  symbol: 'AAPL',
  name: 'Apple Inc.',
  market: 'us',
  exchange: 'NASDAQ',
  nativeCurrency: 'USD',
  priceNative: 200,
  priceInr: 17000, // fx = 85
  changePercent: -0.5,
  dataSource: 'live',
};

test('1. BUY opens LONG position and multiple BUYs compute weighted Average Entry Price', () => {
  // First Buy: 10 qty @ ₹2,500 = ₹25,000
  const buy1 = calculateExecuteDemoOrder({
    uid: 'u1',
    virtualBalanceInr: INITIAL_VIRTUAL_BALANCE_INR,
    realizedPnlInr: 0,
    positions: [],
    pendingOrders: [],
    quote: RELIANCE_QUOTE,
    side: 'BUY',
    quantity: 10,
    orderType: 'MARKET',
    stopLossNative: 2300,
    takeProfitNative: 2900,
  });

  assert.equal(buy1.ok, true);
  assert.equal(buy1.status, 'EXECUTED');
  assert.ok(buy1.upsertedPosition);
  assert.equal(buy1.upsertedPosition.positionSide, 'LONG');
  assert.equal(buy1.upsertedPosition.quantity, 10);
  assert.equal(buy1.upsertedPosition.entryPriceInr, 2500);
  assert.equal(buy1.upsertedPosition.avgBuyPriceInr, 2500);
  assert.equal(buy1.upsertedPosition.usedMarginInr, 25000);
  assert.equal(buy1.newBalanceInr, 975000);

  // Second Buy: 10 qty @ ₹2,700 = ₹27,000 => weighted avg = ₹2,600, total qty = 20, margin = ₹52,000
  const buy2 = calculateExecuteDemoOrder({
    uid: 'u1',
    virtualBalanceInr: buy1.newBalanceInr,
    realizedPnlInr: buy1.newRealizedPnlInr,
    positions: [buy1.upsertedPosition],
    pendingOrders: [],
    quote: { ...RELIANCE_QUOTE, priceNative: 2700, priceInr: 2700 },
    side: 'BUY',
    quantity: 10,
    orderType: 'MARKET',
  });

  assert.equal(buy2.ok, true);
  assert.ok(buy2.upsertedPosition);
  assert.equal(buy2.upsertedPosition.positionSide, 'LONG');
  assert.equal(buy2.upsertedPosition.quantity, 20);
  assert.equal(buy2.upsertedPosition.entryPriceInr, 2500); // Initial entry price preserved
  assert.equal(buy2.upsertedPosition.avgBuyPriceInr, 2600);
  assert.equal(buy2.upsertedPosition.usedMarginInr, 52000);
  assert.equal(buy2.newBalanceInr, 948000);
});

test('2. SELL when flat opens SHORT position and multiple SELLs compute weighted Average Entry Price', () => {
  // Sell 5 AAPL @ $200 (₹17,000) => margin locked ₹85,000
  const sell1 = calculateExecuteDemoOrder({
    uid: 'u1',
    virtualBalanceInr: INITIAL_VIRTUAL_BALANCE_INR,
    realizedPnlInr: 0,
    positions: [],
    pendingOrders: [],
    quote: AAPL_QUOTE,
    side: 'SELL',
    quantity: 5,
    orderType: 'MARKET',
    stopLossNative: 230,
    takeProfitNative: 175,
  });

  assert.equal(sell1.ok, true);
  assert.ok(sell1.upsertedPosition);
  assert.equal(sell1.upsertedPosition.positionSide, 'SHORT');
  assert.equal(sell1.upsertedPosition.quantity, 5);
  assert.equal(sell1.upsertedPosition.usedMarginInr, 85000);
  assert.equal(sell1.newBalanceInr, 915000);

  // Add SHORT 5 AAPL @ $220 (₹18,700) => avg $210 (₹17,850), qty 10, margin ₹178,500
  const sell2 = calculateExecuteDemoOrder({
    uid: 'u1',
    virtualBalanceInr: sell1.newBalanceInr,
    realizedPnlInr: 0,
    positions: [sell1.upsertedPosition],
    pendingOrders: [],
    quote: { ...AAPL_QUOTE, priceNative: 220, priceInr: 18700 },
    side: 'SELL',
    quantity: 5,
    orderType: 'MARKET',
  });

  assert.equal(sell2.ok, true);
  assert.ok(sell2.upsertedPosition);
  assert.equal(sell2.upsertedPosition.positionSide, 'SHORT');
  assert.equal(sell2.upsertedPosition.quantity, 10);
  assert.equal(sell2.upsertedPosition.entryPriceNative, 200);
  assert.equal(sell2.upsertedPosition.avgBuyPriceNative, 210);
  assert.equal(sell2.upsertedPosition.avgBuyPriceInr, 17850);
  assert.equal(sell2.upsertedPosition.usedMarginInr, 178500);
  assert.equal(sell2.newBalanceInr, 821500);
});

test('3. Live Unrealized P&L & Used Margin evaluation works for both LONG and SHORT', () => {
  const longPos: DemoPosition = {
    id: 'india_RELIANCE_NSE',
    uid: 'u1',
    assetId: 'india_RELIANCE_NSE',
    symbol: 'RELIANCE',
    name: 'Reliance Industries Ltd',
    market: 'india',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    positionSide: 'LONG',
    quantity: 10,
    entryPriceInr: 2500,
    entryPriceNative: 2500,
    avgBuyPriceInr: 2500,
    avgBuyPriceNative: 2500,
    investedInr: 25000,
    usedMarginInr: 25000,
    openedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const shortPos: DemoPosition = {
    id: 'us_AAPL',
    uid: 'u1',
    assetId: 'us_AAPL',
    symbol: 'AAPL',
    name: 'Apple Inc.',
    market: 'us',
    exchange: 'NASDAQ',
    nativeCurrency: 'USD',
    positionSide: 'SHORT',
    quantity: 5,
    entryPriceInr: 17000,
    entryPriceNative: 200,
    avgBuyPriceInr: 17000,
    avgBuyPriceNative: 200,
    investedInr: 85000,
    usedMarginInr: 85000,
    openedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Remaining available cash = 1,000,000 - 25,000 - 85,000 = 890,000
  const valuation = evaluatePortfolioAndPositions({
    virtualBalanceInr: 890000,
    realizedPnlInr: 0,
    positions: [longPos, shortPos],
    pendingOrders: [],
    quotesByAssetId: {
      india_RELIANCE_NSE: { priceNative: 2600, priceInr: 2600, changePercent: 4 }, // +₹1,000
      us_AAPL: { priceNative: 190, priceInr: 16150, changePercent: -5 }, // SHORT gain: (17000-16150)*5 = +₹4,250
    },
  });

  assert.equal(valuation.usedMarginInr, 110000);
  assert.equal(valuation.availableBalanceInr, 890000);
  assert.equal(valuation.unrealizedPnlInr, 5250);
  assert.equal(valuation.totalPortfolioValueInr, 1005250);
  assert.equal(valuation.positionMetrics['india_RELIANCE_NSE'].unrealizedPnlInr, 1000);
  assert.equal(valuation.positionMetrics['us_AAPL'].unrealizedPnlInr, 4250);
});

test('4. Partial Close & Full Close update balance, realized P&L, and Closed Positions correctly', () => {
  const longPos: DemoPosition = {
    id: 'india_RELIANCE_NSE',
    uid: 'u1',
    assetId: 'india_RELIANCE_NSE',
    symbol: 'RELIANCE',
    name: 'Reliance Industries Ltd',
    market: 'india',
    exchange: 'NSE',
    nativeCurrency: 'INR',
    positionSide: 'LONG',
    quantity: 20,
    entryPriceInr: 2500,
    entryPriceNative: 2500,
    avgBuyPriceInr: 2600,
    avgBuyPriceNative: 2600,
    investedInr: 52000,
    usedMarginInr: 52000,
    openedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Partial close 8 shares @ ₹2,800 -> PnL = (2800 - 2600) * 8 = +1600, margin released = 8/20 * 52000 = 20800
  const partial = calculateClosePosition({
    uid: 'u1',
    virtualBalanceInr: 948000,
    realizedPnlInr: 0,
    position: longPos,
    exitPriceNative: 2800,
    exitPriceInr: 2800,
    closeQuantity: 8,
  });

  assert.equal(partial.ok, true);
  assert.ok(partial.upsertedPosition);
  assert.equal(partial.deletedPositionAssetId, null);
  assert.equal(partial.upsertedPosition.quantity, 12);
  assert.equal(partial.upsertedPosition.avgBuyPriceInr, 2600);
  assert.equal(partial.upsertedPosition.usedMarginInr, 31200);
  assert.equal(partial.newRealizedPnlInr, 1600);
  assert.equal(partial.newBalanceInr, 948000 + 20800 + 1600);
  assert.ok(partial.closedPosition);
  assert.equal(partial.closedPosition.closeReason, 'PARTIAL_CLOSE');
  assert.equal(partial.closedPosition.quantity, 8);

  // Full close remaining 12 shares @ ₹2,700 -> PnL = (2700 - 2600) * 12 = +1200
  const full = calculateClosePosition({
    uid: 'u1',
    virtualBalanceInr: partial.newBalanceInr,
    realizedPnlInr: partial.newRealizedPnlInr,
    position: partial.upsertedPosition,
    exitPriceNative: 2700,
    exitPriceInr: 2700,
  });

  assert.equal(full.ok, true);
  assert.equal(full.upsertedPosition, null);
  assert.equal(full.deletedPositionAssetId, 'india_RELIANCE_NSE');
  assert.equal(full.newRealizedPnlInr, 2800);
  assert.equal(full.newBalanceInr, INITIAL_VIRTUAL_BALANCE_INR + 2800);
  assert.ok(full.closedPosition);
  assert.equal(full.closedPosition.closeReason, 'MANUAL');
  assert.equal(full.closedPosition.quantity, 12);
});

test('5. Stop Loss & Take Profit validation + auto-trigger evaluation', () => {
  const shortPos: DemoPosition = {
    id: 'us_AAPL',
    uid: 'u1',
    assetId: 'us_AAPL',
    symbol: 'AAPL',
    name: 'Apple Inc.',
    market: 'us',
    exchange: 'NASDAQ',
    nativeCurrency: 'USD',
    positionSide: 'SHORT',
    quantity: 4,
    entryPriceInr: 17000,
    entryPriceNative: 200,
    avgBuyPriceInr: 17000,
    avgBuyPriceNative: 200,
    investedInr: 68000,
    usedMarginInr: 68000,
    openedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Invalid SL for SHORT (must be > current price)
  const badSl = calculateUpdatePositionSlTp({
    position: shortPos,
    currentPriceNative: 200,
    currentPriceInr: 17000,
    stopLossNative: 190,
    takeProfitNative: 170,
  });
  assert.equal(badSl.ok, false);
  assert.equal(badSl.errorCode, 'ERR_SL_SHORT_RANGE');

  // Valid SL & TP for SHORT
  const goodSlTp = calculateUpdatePositionSlTp({
    position: shortPos,
    currentPriceNative: 200,
    currentPriceInr: 17000,
    stopLossNative: 215,
    takeProfitNative: 175,
  });
  assert.equal(goodSlTp.ok, true);
  assert.ok(goodSlTp.updatedPosition);

  // Price drops to $174 -> hits Take Profit on SHORT!
  const evalTp = evaluatePortfolioAndPositions({
    virtualBalanceInr: 932000,
    realizedPnlInr: 0,
    positions: [goodSlTp.updatedPosition],
    pendingOrders: [],
    quotesByAssetId: {
      us_AAPL: { priceNative: 174, priceInr: 14790, changePercent: -13 },
    },
  });

  assert.equal(evalTp.triggeredCloses.length, 1);
  assert.equal(evalTp.triggeredCloses[0].assetId, 'us_AAPL');
  assert.equal(evalTp.triggeredCloses[0].reason, 'TAKE_PROFIT');
});

test('6. Cancel Pending Order releases reserved funds and does not touch Executed orders or Open positions', () => {
  const buyLimit = calculateExecuteDemoOrder({
    uid: 'u1',
    virtualBalanceInr: INITIAL_VIRTUAL_BALANCE_INR,
    realizedPnlInr: 0,
    positions: [],
    pendingOrders: [],
    quote: RELIANCE_QUOTE,
    side: 'BUY',
    quantity: 10,
    orderType: 'LIMIT',
    limitPriceNative: 2400,
  });

  assert.equal(buyLimit.ok, true);
  assert.equal(buyLimit.status, 'PENDING');
  assert.equal(buyLimit.newBalanceInr, 976000);
  assert.ok(buyLimit.createdTrade);

  const cancelled = calculateCancelPendingOrder({
    virtualBalanceInr: buyLimit.newBalanceInr,
    realizedPnlInr: 0,
    order: buyLimit.createdTrade,
  });

  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(cancelled.newBalanceInr, INITIAL_VIRTUAL_BALANCE_INR);

  // Cannot cancel already EXECUTED order
  const executedOrder: DemoTrade = {
    ...buyLimit.createdTrade,
    status: 'EXECUTED',
  };
  const cancelExec = calculateCancelPendingOrder({
    virtualBalanceInr: INITIAL_VIRTUAL_BALANCE_INR,
    realizedPnlInr: 0,
    order: executedOrder,
  });
  assert.equal(cancelExec.ok, false);
  assert.equal(cancelExec.errorCode, 'ERR_CANNOT_CANCEL_NON_PENDING');
});

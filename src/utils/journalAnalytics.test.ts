import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClosedPosition } from '../types/market.ts';
import { computeJournalReport } from './journalAnalytics.ts';

function makeClosed(
  id: string,
  market: ClosedPosition['market'],
  symbol: string,
  realizedPnlInr: number,
  closedAt: string
): ClosedPosition {
  return {
    id,
    uid: 'u1',
    assetId: `${market}:${symbol}`,
    symbol,
    name: symbol,
    market,
    exchange: market === 'india' ? 'NSE' : 'BINANCE',
    nativeCurrency: market === 'india' ? 'INR' : 'USD',
    positionSide: 'LONG',
    quantity: 1,
    entryPriceNative: 100,
    entryPriceInr: 100,
    avgEntryPriceNative: 100,
    avgEntryPriceInr: 100,
    exitPriceNative: 100 + realizedPnlInr,
    exitPriceInr: 100 + realizedPnlInr,
    usedMarginInr: 100,
    realizedPnlInr,
    realizedPnlPercent: realizedPnlInr,
    closeReason: 'MANUAL',
    openedAt: closedAt,
    closedAt,
  };
}

test('computeJournalReport returns safe zeroes for empty history', () => {
  const report = computeJournalReport([]);
  assert.equal(report.totalTrades, 0);
  assert.equal(report.winRatePct, 0);
  assert.equal(report.netRealizedPnlInr, 0);
  assert.equal(report.maxDrawdownInr, 0);
  assert.equal(report.bestTrade, null);
  assert.equal(report.equityCurve.length, 0);
});

test('computeJournalReport calculates win rate, profit factor, R:R, drawdown, and market breakdown', () => {
  const items: ClosedPosition[] = [
    makeClosed('1', 'india', 'NIFTY50', 2000, '2026-12-20T09:30:00Z'),
    makeClosed('2', 'india', 'RELIANCE', -1000, '2026-12-21T10:00:00Z'),
    makeClosed('3', 'bitcoin', 'BTC', -500, '2026-12-22T11:00:00Z'),
    makeClosed('4', 'bitcoin', 'BTC', 3000, '2026-12-23T12:00:00Z'),
  ];

  const r = computeJournalReport(items);
  assert.equal(r.totalTrades, 4);
  assert.equal(r.wins, 2);
  assert.equal(r.losses, 2);
  assert.equal(r.winRatePct, 50);
  assert.equal(r.grossProfitInr, 5000);
  assert.equal(r.grossLossInr, 1500);
  assert.equal(r.netRealizedPnlInr, 3500);
  assert.equal(r.maxDrawdownInr, 1500);
  assert.equal(r.bestTrade?.symbol, 'BTC');
  assert.equal(r.worstTrade?.symbol, 'RELIANCE');
  assert.ok(r.profitFactor && Math.abs(r.profitFactor - 5000 / 1500) < 0.001);
  assert.ok(r.riskRewardRatio && Math.abs(r.riskRewardRatio - 2500 / 750) < 0.001);
  assert.equal(r.expectancyInr, 875);
  assert.equal(r.equityCurve[3].cumulativePnlInr, 3500);
  assert.equal(r.byMarket.length, 2);
  assert.equal(r.byMarket[0].market, 'bitcoin');
  assert.equal(r.byMarket[0].netPnlInr, 2500);
});

test('computeJournalReport tracks AI-assisted trade stats and matches entry window accurately', async () => {
  const { matchAiTradeForClosedPosition } = await import('./aiTradeTracker.ts');
  const tOpen = Date.parse('2026-12-24T10:00:00Z');
  const items: ClosedPosition[] = [
    makeClosed('a1', 'india', 'RELIANCE', 1500, '2026-12-24T10:00:00Z'),
    makeClosed('a2', 'india', 'TCS', -500, '2026-12-24T11:00:00Z'),
    makeClosed('a3', 'bitcoin', 'BTC', 900, '2026-12-24T12:00:00Z'),
  ];
  const records = [
    {
      id: 'r1',
      assetId: 'india:RELIANCE',
      symbol: 'RELIANCE',
      market: 'india' as const,
      side: 'BUY' as const,
      timeframe: '15m',
      confidence: 78,
      executedAtMs: tOpen + 20_000,
    },
    {
      id: 'r2',
      assetId: 'india:TCS',
      symbol: 'TCS',
      market: 'india' as const,
      side: 'SELL' as const, // opposite side should not match LONG trade
      timeframe: '15m',
      confidence: 72,
      executedAtMs: Date.parse('2026-12-24T11:00:00Z'),
    },
  ];
  const report = computeJournalReport(items, (cp) =>
    Boolean(matchAiTradeForClosedPosition(cp, records))
  );
  assert.equal(report.aiStats.trades, 1);
  assert.equal(report.aiStats.wins, 1);
  assert.equal(report.aiStats.losses, 0);
  assert.equal(report.aiStats.winRatePct, 100);
  assert.equal(report.aiStats.netPnlInr, 1500);
});

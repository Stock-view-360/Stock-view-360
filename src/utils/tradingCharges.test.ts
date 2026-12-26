import assert from 'node:assert/strict';
import test from 'node:test';
import { estimateTradingCharges, getExecutionGuardrails } from './tradingCharges.ts';

test('estimateTradingCharges computes realistic India NSE/BSE fees & GST', () => {
  const buy = estimateTradingCharges('india', 'BUY', 100_000);
  const sell = estimateTradingCharges('india', 'SELL', 100_000);
  assert.equal(buy.brokerageInr, 20); // capped at ₹20
  assert.equal(buy.sttOrRegulatoryInr, 0); // STT on sell side intraday
  assert.ok(buy.stampDutyInr > 0);
  assert.ok(sell.sttOrRegulatoryInr > 0);
  assert.ok(buy.gstInr > 0);
  assert.ok(buy.estimatedSpreadInr > 0);
  assert.ok(sell.totalChargesInr > buy.totalChargesInr);
});

test('estimateTradingCharges handles crypto, US, and forex fee schedules safely', () => {
  const btc = estimateTradingCharges('bitcoin', 'BUY', 50_000);
  const us = estimateTradingCharges('us', 'SELL', 50_000);
  const fx = estimateTradingCharges('forex', 'BUY', 50_000);
  const zero = estimateTradingCharges('india', 'BUY', 0);

  assert.equal(btc.brokerageInr, 50); // 0.10% taker
  assert.ok(us.totalChargesInr > 0);
  assert.ok(fx.estimatedSpreadInr > 0);
  assert.equal(zero.totalChargesInr, 0);
});

test('getExecutionGuardrails returns accurate lot-size hints & AMO flag', () => {
  const nifty = getExecutionGuardrails('india', 'NIFTY50');
  const sensex = getExecutionGuardrails('india', 'SENSEX');
  const btc = getExecutionGuardrails('bitcoin', 'BTC');

  assert.equal(nifty.lotSizeHint, 75);
  assert.equal(nifty.amoWhenClosed, true);
  assert.equal(sensex.lotSizeHint, 20);
  assert.equal(btc.amoWhenClosed, false);
});

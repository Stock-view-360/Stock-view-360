import test from 'node:test';
import assert from 'node:assert/strict';
import { computeRecommendedQty, hashPin, verifyAppPin } from './appLock.ts';

test('hashPin & verifyAppPin validate exact 4-digit PIN and reject wrong PIN', async () => {
  const salt = 'testsalt1234';
  const hash = await hashPin('4829', salt);
  const cfg = { enabled: true, lockOnReturn: true, salt, hash };

  assert.equal(await verifyAppPin('4829', cfg), true);
  assert.equal(await verifyAppPin('4820', cfg), false);
  assert.equal(await verifyAppPin('', cfg), false);
  assert.equal(await verifyAppPin('4829', { ...cfg, enabled: false }), false);
});

test('computeRecommendedQty returns accurate lot sizes across stocks, crypto, and invalid inputs', () => {
  // India stock: entry 1000, SL 980 (risk ₹20/share), maxRisk ₹1000 => 50 shares
  assert.equal(computeRecommendedQty(1000, 1000, 980, 1, 'india'), 50);

  // US stock with FX multiplier 84: entry 100, SL 95 (risk $5 * 84 = ₹420/share), maxRisk ₹2100 => 5 shares
  assert.equal(computeRecommendedQty(2100, 100, 95, 84, 'us'), 5);

  // Crypto allows fractional precision
  assert.equal(computeRecommendedQty(5000, 100000, 90000, 1, 'bitcoin'), 0.5);

  // Invalid or zero SL distance safely returns null
  assert.equal(computeRecommendedQty(1000, 500, 500, 1, 'india'), null);
  assert.equal(computeRecommendedQty(0, 500, 480, 1, 'india'), null);
  assert.equal(computeRecommendedQty(1000, 500, 0, 1, 'india'), null);
});

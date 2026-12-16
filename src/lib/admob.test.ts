import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adMobService,
  isValidAdMobAppId,
  isValidAdMobUnitId,
  resolveAdMobConfig,
} from './admob.ts';

test('AdMob defaults contain zero fake IDs', () => {
  const cfg = resolveAdMobConfig();
  assert.equal(cfg.appId, '');
  assert.equal(cfg.bannerAdUnitId, '');
  assert.equal(cfg.interstitialAdUnitId, '');
  assert.equal(cfg.rewardedAdUnitId, '');
});

test('AdMob ID validators accept valid format and reject invalid values', () => {
  assert.equal(isValidAdMobAppId(''), false);
  assert.equal(isValidAdMobAppId('fake-id'), false);
  assert.equal(isValidAdMobUnitId(''), false);
  assert.equal(isValidAdMobUnitId('ca-app-pub-123/456'), false);

  const syntheticAppId = `ca-app-pub-${'1'.repeat(16)}~${'2'.repeat(10)}`;
  const syntheticUnitId = `ca-app-pub-${'1'.repeat(16)}/${'3'.repeat(10)}`;
  assert.equal(isValidAdMobAppId(syntheticAppId), true);
  assert.equal(isValidAdMobUnitId(syntheticUnitId), true);
});

test('AdMob manager stays safely disabled without IDs or native bridge', async () => {
  const readiness = await adMobService.initialize();
  assert.equal(readiness.bridge, 'none');
  assert.equal(readiness.appIdConfigured, false);
  assert.equal(readiness.bannerConfigured, false);
  assert.equal(readiness.interstitialConfigured, false);
  assert.equal(readiness.rewardedConfigured, false);
  assert.equal(readiness.bannerActive, false);

  const bannerShown = await adMobService.showBanner({ placement: 'app_bottom' });
  assert.equal(bannerShown, false);

  const interstitialResult = await adMobService.showInterstitial('asset_exit');
  assert.equal(interstitialResult.shown, false);
  assert.equal(interstitialResult.reason, 'not_configured');

  const rewardedResult = await adMobService.showRewarded('ad_free_session');
  assert.equal(rewardedResult.rewarded, false);
  assert.equal(rewardedResult.reason, 'not_configured');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { clearUserLocalData } from './logoutCleanup.ts';

function createMemoryStorage(initial: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    has(k: string) {
      return map.has(k);
    },
  };
}

test('clearUserLocalData removes personal user keys and keeps non-personal UI preferences', () => {
  const storage = createMemoryStorage({
    sv360_pro_suite_v1: '{"journalNotes":{"t1":{"note":"secret"}}}',
    sv360_price_alerts_v1: '[{"symbol":"RELIANCE"}]',
    sv360_sim_stop_orders_v1: '[{}]',
    sv360_trailing_stops_v1: '[{}]',
    sv360_app_lock_v1: '{"enabled":true,"hash":"abc","salt":"def"}',
    sv360_app_lock_guard_v1: '{"attempts":5,"lockedUntil":99999}',
    sv360_trade_guard_prefs_v1: '{"dailyLossLimitInr":5000}',
    'sv360_chart_drawings_v1:india:RELIANCE': '[{"type":"trendline"}]',
    sv360_chart_layout_india: '{"timeframe":"5m"}',
    sv360_ind_cfg_crypto: '{"rsi":true}',
    sv360_ai_trades_v1: '[{"symbol":"BTC"}]',
    sv360_adv_orders_v1: '[{"kind":"GTT"}]',
    sv360_watchlist_folders_v1: '[{"id":"intraday"}]',
    sv360_asset_notes_v1: '{"india_RELIANCE":{"note":"watch breakout"}}',
    sv360_sub_wallets_v1: '[{"id":"intraday","budgetPct":30}]',
    sv360_learning_progress_v1: '{"completedIds":["risk-1pct"],"streakDays":2}',
    // Non-personal preferences must remain intact
    sv360_theme: 'dark',
    sv360_language_v1: 'hi',
    sv360_default_app: 'home',
    sv360_onboarding_done_v1: '1',
  });

  clearUserLocalData(storage);

  assert.equal(storage.has('sv360_pro_suite_v1'), false);
  assert.equal(storage.has('sv360_price_alerts_v1'), false);
  assert.equal(storage.has('sv360_sim_stop_orders_v1'), false);
  assert.equal(storage.has('sv360_trailing_stops_v1'), false);
  assert.equal(storage.has('sv360_app_lock_v1'), false);
  assert.equal(storage.has('sv360_app_lock_guard_v1'), false);
  assert.equal(storage.has('sv360_trade_guard_prefs_v1'), false);
  assert.equal(storage.has('sv360_chart_drawings_v1:india:RELIANCE'), false);
  assert.equal(storage.has('sv360_chart_layout_india'), false);
  assert.equal(storage.has('sv360_ind_cfg_crypto'), false);
  assert.equal(storage.has('sv360_ai_trades_v1'), false);
  assert.equal(storage.has('sv360_adv_orders_v1'), false);
  assert.equal(storage.has('sv360_watchlist_folders_v1'), false);
  assert.equal(storage.has('sv360_asset_notes_v1'), false);
  assert.equal(storage.has('sv360_sub_wallets_v1'), false);
  assert.equal(storage.has('sv360_learning_progress_v1'), false);

  assert.equal(storage.has('sv360_theme'), true);
  assert.equal(storage.has('sv360_language_v1'), true);
  assert.equal(storage.has('sv360_default_app'), true);
  assert.equal(storage.has('sv360_onboarding_done_v1'), true);
});

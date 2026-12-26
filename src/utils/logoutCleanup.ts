const EXACT_KEYS_TO_CLEAR = [
  'sv360_pro_suite_v1',
  'sv360_price_alerts_v1',
  'sv360_sim_stop_orders_v1',
  'sv360_trailing_stops_v1',
  'sv360_app_lock_v1',
  'sv360_app_lock_guard_v1',
  'sv360_trade_guard_prefs_v1',
  'sv360_local_demo_wallet_v1',
  'sv360_ai_trades_v1',
  'sv360_adv_orders_v1',
  'sv360_watchlist_folders_v1',
  'sv360_asset_notes_v1',
  'sv360_sub_wallets_v1',
  'sv360_learning_progress_v1',
] as const;

const KEY_PREFIXES_TO_CLEAR = [
  'sv360_chart_drawings_v1:',
  'sv360_chart_layout_',
  'sv360_ind_cfg_',
] as const;

export const DEFAULT_RESET_GUARD_PREFS = {
  dailyLossLimitInr: 0,
  checklistEnabled: true,
};

/**
 * Clears all personal/session-scoped localStorage data on logout or account deletion
 * so another user signing in on the same phone or browser never sees prior data.
 * Non-personal UI preferences (theme, language, app launcher layout) are preserved.
 */
export function clearUserLocalData(storage?: Pick<Storage, 'length' | 'key' | 'removeItem'>): void {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);

  if (target) {
    try {
      for (const key of EXACT_KEYS_TO_CLEAR) {
        target.removeItem(key);
      }
      const matchedPrefixKeys: string[] = [];
      for (let i = 0; i < target.length; i++) {
        const key = target.key(i);
        if (key && KEY_PREFIXES_TO_CLEAR.some((prefix) => key.startsWith(prefix))) {
          matchedPrefixKeys.push(key);
        }
      }
      for (const key of matchedPrefixKeys) {
        target.removeItem(key);
      }
    } catch {
      // Ignore storage errors (e.g. restricted WebView storage)
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sv360:app-lock-changed', { detail: null }));
    window.dispatchEvent(
      new CustomEvent('sv360:guard-prefs-changed', { detail: DEFAULT_RESET_GUARD_PREFS })
    );
    window.dispatchEvent(new CustomEvent('sv360:pro-extras-updated'));
    window.dispatchEvent(new CustomEvent('sv360:user-signed-out'));
  }
}

import type { MarketId } from '../types/market.ts';

const APP_LOCK_KEY = 'sv360_app_lock_v1';
const GUARD_PREFS_KEY = 'sv360_trade_guard_prefs_v1';

export interface AppLockConfig {
  enabled: boolean;
  lockOnReturn: boolean;
  salt: string;
  hash: string;
}

export interface TradeGuardPrefs {
  dailyLossLimitInr: number; // 0 = disabled
  checklistEnabled: boolean;
}

export const DEFAULT_TRADE_GUARD_PREFS: TradeGuardPrefs = {
  dailyLossLimitInr: 0,
  checklistEnabled: true,
};

function generateSalt(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
}

/** Fallback non-crypto digest only when Web Crypto subtle is unavailable (e.g. plain http). */
function simpleDigest(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fb_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const payload = `sv360:${salt}:${pin}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const encoded = new TextEncoder().encode(payload);
      const buf = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return simpleDigest(payload);
    }
  }
  return simpleDigest(payload);
}

export function loadAppLockConfig(): AppLockConfig | null {
  try {
    const raw = localStorage.getItem(APP_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    if (!parsed || typeof parsed.hash !== 'string' || typeof parsed.salt !== 'string') {
      return null;
    }
    return {
      enabled: Boolean(parsed.enabled),
      lockOnReturn: parsed.lockOnReturn !== false,
      salt: parsed.salt,
      hash: parsed.hash,
    };
  } catch {
    return null;
  }
}

export function saveAppLockConfig(cfg: AppLockConfig | null): void {
  try {
    if (!cfg) {
      localStorage.removeItem(APP_LOCK_KEY);
    } else {
      localStorage.setItem(APP_LOCK_KEY, JSON.stringify(cfg));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sv360:app-lock-changed', { detail: cfg }));
    }
  } catch {
    // Ignore storage failures
  }
}

export async function setNewAppPin(pin: string, lockOnReturn = true): Promise<AppLockConfig> {
  const salt = generateSalt();
  const hash = await hashPin(pin, salt);
  const cfg: AppLockConfig = { enabled: true, lockOnReturn, salt, hash };
  saveAppLockConfig(cfg);
  return cfg;
}

export async function verifyAppPin(pin: string, cfg: AppLockConfig | null): Promise<boolean> {
  if (!cfg || !cfg.enabled || !cfg.hash || !cfg.salt) return false;
  const candidate = await hashPin(pin, cfg.salt);
  return candidate === cfg.hash;
}

export function loadTradeGuardPrefs(): TradeGuardPrefs {
  try {
    const raw = localStorage.getItem(GUARD_PREFS_KEY);
    if (!raw) return DEFAULT_TRADE_GUARD_PREFS;
    const parsed = JSON.parse(raw) as Partial<TradeGuardPrefs>;
    const limit = Number(parsed?.dailyLossLimitInr);
    return {
      dailyLossLimitInr: Number.isFinite(limit) && limit >= 0 ? Math.round(limit) : 0,
      checklistEnabled: parsed?.checklistEnabled !== false,
    };
  } catch {
    return DEFAULT_TRADE_GUARD_PREFS;
  }
}

export function saveTradeGuardPrefs(prefs: TradeGuardPrefs): void {
  try {
    const safe: TradeGuardPrefs = {
      dailyLossLimitInr:
        Number.isFinite(prefs.dailyLossLimitInr) && prefs.dailyLossLimitInr >= 0
          ? Math.round(prefs.dailyLossLimitInr)
          : 0,
      checklistEnabled: Boolean(prefs.checklistEnabled),
    };
    localStorage.setItem(GUARD_PREFS_KEY, JSON.stringify(safe));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sv360:guard-prefs-changed', { detail: safe }));
    }
  } catch {
    // Ignore storage failures
  }
}

/**
 * Computes recommended position quantity so loss at stop-loss stays within maxRiskInr.
 */
export function computeRecommendedQty(
  maxRiskInr: number,
  entryNative: number,
  stopLossNative: number,
  fxMultiplier: number,
  market: MarketId
): number | null {
  if (
    !Number.isFinite(maxRiskInr) ||
    maxRiskInr <= 0 ||
    !Number.isFinite(entryNative) ||
    entryNative <= 0 ||
    !Number.isFinite(stopLossNative) ||
    stopLossNative <= 0 ||
    !Number.isFinite(fxMultiplier) ||
    fxMultiplier <= 0
  ) {
    return null;
  }
  const perUnitRiskInr = Math.abs(entryNative - stopLossNative) * fxMultiplier;
  if (perUnitRiskInr <= 0) return null;

  const rawQty = maxRiskInr / perUnitRiskInr;
  if (!Number.isFinite(rawQty) || rawQty <= 0) return null;

  if (market === 'bitcoin' || market === 'crypto') {
    return Math.max(0.0001, Number(rawQty.toFixed(4)));
  }
  if (market === 'forex') {
    return Math.max(1, Math.floor(rawQty));
  }
  return Math.max(1, Math.floor(rawQty));
}

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTrading } from './TradingContext.tsx';
import {
  getAiSignalsStorageKey,
  parseAiSignalsPreference,
  serializeAiSignalsPreference,
  type AiSignalAlert,
  type AiSignalSuggestion,
} from '../utils/aiSignals.ts';

interface AiSignalsContextValue {
  /** Strictly OFF (false) by default for every new customer; only changes on explicit user action. */
  aiSignalsEnabled: boolean;
  /** In-app alert banners generated ONLY while aiSignalsEnabled is true. Always empty when OFF. */
  signalAlerts: AiSignalAlert[];
  /** Explicit customer-only toggle ON/OFF. */
  toggleAiSignals: () => void;
  /** Explicit customer-only setter ON/OFF. */
  setAiSignalsEnabled: (next: boolean) => void;
  /** Record a new suggestion alert ONLY if AI Signals is currently ON (no-op when OFF). */
  pushSignalAlertFromSuggestion: (suggestion: AiSignalSuggestion) => void;
  /** Dismiss a single alert toast. */
  dismissSignalAlert: (id: string) => void;
  /** Clear all alerts immediately. */
  clearSignalAlerts: () => void;
}

const AiSignalsContext = createContext<AiSignalsContextValue | null>(null);

function readSavedPreference(storageKey: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return parseAiSignalsPreference(window.localStorage.getItem(storageKey));
  } catch {
    return false;
  }
}

function writeSavedPreference(storageKey: string, enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, serializeAiSignalsPreference(enabled));
  } catch {
    // Ignore storage quota/privacy mode failures safely
  }
}

export const AiSignalsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { firebaseUser } = useTrading();
  const customerUid = firebaseUser?.uid || null;
  const storageKey = getAiSignalsStorageKey(customerUid);

  // Restore saved preference synchronously on first mount (defaults strictly to FALSE/OFF)
  const [aiSignalsEnabled, setAiSignalsEnabledState] = useState<boolean>(() =>
    readSavedPreference(storageKey)
  );
  const enabledRef = useRef<boolean>(aiSignalsEnabled);
  enabledRef.current = aiSignalsEnabled;

  const [signalAlerts, setSignalAlerts] = useState<AiSignalAlert[]>([]);
  // Track last alerted action per asset within the current ON session so we don't spam duplicate toasts
  const lastAlertKeyRef = useRef<Map<string, string>>(new Map());
  const prevStorageKeyRef = useRef<string>(storageKey);

  // When customer account changes (sign in / sign out / switch customer),
  // restore THAT customer's saved preference (brand-new customer ALWAYS starts OFF).
  useEffect(() => {
    if (prevStorageKeyRef.current === storageKey) return;
    prevStorageKeyRef.current = storageKey;
    const restored = readSavedPreference(storageKey);
    enabledRef.current = restored;
    setAiSignalsEnabledState(restored);
    setSignalAlerts([]);
    lastAlertKeyRef.current.clear();
  }, [storageKey]);

  const setAiSignalsEnabled = useCallback(
    (next: boolean) => {
      const strictNext = next === true;
      enabledRef.current = strictNext;
      setAiSignalsEnabledState(strictNext);
      writeSavedPreference(storageKey, strictNext);
      if (!strictNext) {
        // Immediately clear and hide all alerts/notifications when turned OFF
        setSignalAlerts([]);
        lastAlertKeyRef.current.clear();
      }
    },
    [storageKey]
  );

  const toggleAiSignals = useCallback(() => {
    setAiSignalsEnabled(!enabledRef.current);
  }, [setAiSignalsEnabled]);

  const pushSignalAlertFromSuggestion = useCallback((suggestion: AiSignalSuggestion) => {
    // Hard guard: never create or display alerts while OFF
    if (!enabledRef.current) return;
    if (suggestion.action === 'HOLD') return;
    if (suggestion.confidence < 66) return;

    const dedupeKey = `${suggestion.action}:${suggestion.timeframeLabel}`;
    const prevKey = lastAlertKeyRef.current.get(suggestion.assetId);
    if (prevKey === dedupeKey) return;

    lastAlertKeyRef.current.set(suggestion.assetId, dedupeKey);
    const alert: AiSignalAlert = {
      id: `aisig_${Date.now()}_${suggestion.assetId}`,
      assetId: suggestion.assetId,
      symbol: suggestion.symbol,
      market: suggestion.market,
      action: suggestion.action,
      confidence: suggestion.confidence,
      priceNative: suggestion.currentPriceNative,
      nativeCurrency: suggestion.nativeCurrency,
      summary: suggestion.reasons[0] || `${suggestion.action} setup detected`,
      createdAt: Date.now(),
    };
    setSignalAlerts((prev) => [alert, ...prev.filter((a) => a.assetId !== alert.assetId)].slice(0, 3));
  }, []);

  const dismissSignalAlert = useCallback((id: string) => {
    setSignalAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const clearSignalAlerts = useCallback(() => {
    setSignalAlerts([]);
  }, []);

  const value = useMemo<AiSignalsContextValue>(
    () => ({
      aiSignalsEnabled,
      signalAlerts: aiSignalsEnabled ? signalAlerts : [],
      toggleAiSignals,
      setAiSignalsEnabled,
      pushSignalAlertFromSuggestion,
      dismissSignalAlert,
      clearSignalAlerts,
    }),
    [
      aiSignalsEnabled,
      signalAlerts,
      toggleAiSignals,
      setAiSignalsEnabled,
      pushSignalAlertFromSuggestion,
      dismissSignalAlert,
      clearSignalAlerts,
    ]
  );

  return <AiSignalsContext.Provider value={value}>{children}</AiSignalsContext.Provider>;
};

export function useAiSignals(): AiSignalsContextValue {
  const ctx = useContext(AiSignalsContext);
  if (!ctx) {
    throw new Error('useAiSignals must be used inside AiSignalsProvider');
  }
  return ctx;
}

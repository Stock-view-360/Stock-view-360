import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTrading } from './TradingContext.tsx';
import type { MarketId } from '../types/market.ts';

export type AlertCondition =
  | 'PRICE_ABOVE'
  | 'PRICE_BELOW'
  | 'PCT_GAIN_ABOVE'
  | 'PCT_DROP_BELOW';

export type JournalTag =
  | 'Setup'
  | 'Breakout'
  | 'Reversal'
  | 'Scalp'
  | 'FOMO'
  | 'Disciplined';

export interface PriceAlertRule {
  id: string;
  market: MarketId;
  symbol: string;
  name: string;
  currency: 'INR' | 'USD' | 'FX';
  condition: AlertCondition;
  targetValue: number;
  active: boolean;
  sound: boolean;
  createdAt: string;
  triggeredAt?: string;
}

export interface TriggeredAlertEvent {
  id: string;
  ruleId: string;
  market: MarketId;
  symbol: string;
  condition: AlertCondition;
  targetValue: number;
  observedValue: number;
  currency: 'INR' | 'USD' | 'FX';
  message: string;
  triggeredAt: string;
}

export interface JournalEntryMeta {
  note: string;
  tag: JournalTag;
  updatedAt: string;
}

interface PersistedProSuite {
  enabled: boolean;
  replayEnabled: boolean;
  splitChartEnabled: boolean;
  alertsEnabled: boolean;
  journalEnabled: boolean;
  alerts: PriceAlertRule[];
  triggeredAlerts: TriggeredAlertEvent[];
  journalNotes: Record<string, JournalEntryMeta>;
}

const STORAGE_KEY = 'sv360_pro_suite_v1';

const DEFAULT_PERSISTED: PersistedProSuite = {
  enabled: true,
  replayEnabled: true,
  splitChartEnabled: true,
  alertsEnabled: true,
  journalEnabled: true,
  alerts: [],
  triggeredAlerts: [],
  journalNotes: {},
};

function loadPersisted(): PersistedProSuite {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED;
    const parsed = JSON.parse(raw) as Partial<PersistedProSuite>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      replayEnabled: typeof parsed.replayEnabled === 'boolean' ? parsed.replayEnabled : true,
      splitChartEnabled: typeof parsed.splitChartEnabled === 'boolean' ? parsed.splitChartEnabled : true,
      alertsEnabled: typeof parsed.alertsEnabled === 'boolean' ? parsed.alertsEnabled : true,
      journalEnabled: typeof parsed.journalEnabled === 'boolean' ? parsed.journalEnabled : true,
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      triggeredAlerts: Array.isArray(parsed.triggeredAlerts) ? parsed.triggeredAlerts.slice(0, 40) : [],
      journalNotes: parsed.journalNotes && typeof parsed.journalNotes === 'object' ? parsed.journalNotes : {},
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

function playGentleChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore autoplay restriction or missing Web Audio API
  }
}

export interface AlertModalPrefill {
  market: MarketId;
  symbol: string;
  name: string;
  currency: 'INR' | 'USD' | 'FX';
  currentPrice?: number;
}

interface ProSuiteContextValue {
  enabled: boolean;
  replayEnabled: boolean;
  splitChartEnabled: boolean;
  alertsEnabled: boolean;
  journalEnabled: boolean;
  setEnabled: (val: boolean) => void;
  toggleEnabled: () => void;
  setFeatureEnabled: (feature: 'replay' | 'split' | 'alerts' | 'journal', val: boolean) => void;

  // Drawers / modals
  suiteDrawerOpen: boolean;
  setSuiteDrawerOpen: (open: boolean) => void;
  alertsModalOpen: boolean;
  alertsPrefill: AlertModalPrefill | null;
  openAlertsModal: (prefill?: AlertModalPrefill) => void;
  closeAlertsModal: () => void;

  // Alerts
  alerts: PriceAlertRule[];
  triggeredAlerts: TriggeredAlertEvent[];
  latestBanner: TriggeredAlertEvent | null;
  dismissBanner: () => void;
  addAlert: (input: Omit<PriceAlertRule, 'id' | 'active' | 'createdAt' | 'triggeredAt'>) => void;
  toggleAlertRule: (id: string) => void;
  removeAlert: (id: string) => void;
  clearTriggeredAlerts: () => void;
  activeAlertCount: number;

  // Trade Journal Notes
  journalNotes: Record<string, JournalEntryMeta>;
  saveJournalNote: (tradeId: string, note: string, tag: JournalTag) => void;
}

const ProSuiteContext = createContext<ProSuiteContextValue | null>(null);

export const ProSuiteProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { allAssetsMap } = useTrading();
  const [state, setState] = useState<PersistedProSuite>(() => loadPersisted());
  const [suiteDrawerOpen, setSuiteDrawerOpen] = useState(false);
  const [alertsModalOpen, setAlertsModalOpen] = useState(false);
  const [alertsPrefill, setAlertsPrefill] = useState<AlertModalPrefill | null>(null);
  const [latestBanner, setLatestBanner] = useState<TriggeredAlertEvent | null>(null);
  const bannerTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    };
  }, []);

  const showBanner = useCallback((evt: TriggeredAlertEvent) => {
    setLatestBanner(evt);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => {
      setLatestBanner(null);
    }, 6500);
  }, []);

  // Monitor active alerts against real live quotes strictly when Pro Suite + Alerts are ON
  useEffect(() => {
    if (!state.enabled || !state.alertsEnabled) return;
    const activeRules = state.alerts.filter((a) => a.active && !a.triggeredAt);
    if (activeRules.length === 0) return;

    const nowIso = new Date().toISOString();
    const newlyTriggered: TriggeredAlertEvent[] = [];
    const triggeredIds = new Set<string>();

    for (const rule of activeRules) {
      const asset = Array.from(allAssetsMap.values()).find(
        (item) =>
          item.market === rule.market &&
          item.symbol.toUpperCase() === rule.symbol.toUpperCase()
      );
      if (!asset || asset.quotePending || !Number.isFinite(asset.priceNative) || asset.priceNative <= 0) {
        continue;
      }

      const price =
        (rule.market === 'crypto' || rule.market === 'bitcoin') && rule.currency === 'INR'
          ? asset.priceInr
          : asset.priceNative;
      const pct = Number.isFinite(asset.changePercent) ? asset.changePercent : 0;

      let hit = false;
      let observedValue = price;
      let msg = '';

      if (rule.condition === 'PRICE_ABOVE' && price >= rule.targetValue) {
        hit = true;
        msg = `${rule.symbol} crossed above ${rule.targetValue.toLocaleString('en-IN', { maximumFractionDigits: 4 })} (now ${price.toLocaleString('en-IN', { maximumFractionDigits: 4 })})`;
      } else if (rule.condition === 'PRICE_BELOW' && price <= rule.targetValue) {
        hit = true;
        msg = `${rule.symbol} dropped below ${rule.targetValue.toLocaleString('en-IN', { maximumFractionDigits: 4 })} (now ${price.toLocaleString('en-IN', { maximumFractionDigits: 4 })})`;
      } else if (rule.condition === 'PCT_GAIN_ABOVE' && pct >= rule.targetValue) {
        hit = true;
        observedValue = pct;
        msg = `${rule.symbol} gained +${pct.toFixed(2)}% (target +${rule.targetValue}%)`;
      } else if (rule.condition === 'PCT_DROP_BELOW' && pct <= -Math.abs(rule.targetValue)) {
        hit = true;
        observedValue = pct;
        msg = `${rule.symbol} fell ${pct.toFixed(2)}% (target -${Math.abs(rule.targetValue)}%)`;
      }

      if (hit) {
        triggeredIds.add(rule.id);
        newlyTriggered.push({
          id: `trig-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          ruleId: rule.id,
          market: rule.market,
          symbol: rule.symbol,
          condition: rule.condition,
          targetValue: rule.targetValue,
          observedValue,
          currency: rule.currency,
          message: msg,
          triggeredAt: nowIso,
        });
        if (rule.sound) playGentleChime();
      }
    }

    if (newlyTriggered.length > 0) {
      setState((prev) => ({
        ...prev,
        alerts: prev.alerts.map((r) =>
          triggeredIds.has(r.id) ? { ...r, active: false, triggeredAt: nowIso } : r
        ),
        triggeredAlerts: [...newlyTriggered, ...prev.triggeredAlerts].slice(0, 40),
      }));
      showBanner(newlyTriggered[0]);
    }
  }, [allAssetsMap, state.enabled, state.alertsEnabled, state.alerts, showBanner]);

  const setEnabled = useCallback((val: boolean) => {
    setState((prev) => ({ ...prev, enabled: val }));
    if (!val) {
      setLatestBanner(null);
      setAlertsModalOpen(false);
    }
  }, []);

  const toggleEnabled = useCallback(() => {
    setState((prev) => {
      const next = !prev.enabled;
      if (!next) {
        setLatestBanner(null);
        setAlertsModalOpen(false);
      }
      return { ...prev, enabled: next };
    });
  }, []);

  const setFeatureEnabled = useCallback((feature: 'replay' | 'split' | 'alerts' | 'journal', val: boolean) => {
    setState((prev) => {
      if (feature === 'replay') return { ...prev, replayEnabled: val };
      if (feature === 'split') return { ...prev, splitChartEnabled: val };
      if (feature === 'alerts') return { ...prev, alertsEnabled: val };
      return { ...prev, journalEnabled: val };
    });
  }, []);

  const openAlertsModal = useCallback((prefill?: AlertModalPrefill) => {
    setAlertsPrefill(prefill ?? null);
    setAlertsModalOpen(true);
  }, []);

  const closeAlertsModal = useCallback(() => {
    setAlertsModalOpen(false);
  }, []);

  const addAlert = useCallback(
    (input: Omit<PriceAlertRule, 'id' | 'active' | 'createdAt' | 'triggeredAt'>) => {
      const rule: PriceAlertRule = {
        ...input,
        symbol: input.symbol.trim().toUpperCase(),
        id: `al-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        active: true,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        alerts: [rule, ...prev.alerts].slice(0, 50),
      }));
    },
    []
  );

  const toggleAlertRule = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.map((r) =>
        r.id === id ? { ...r, active: !r.active, triggeredAt: !r.active ? undefined : r.triggeredAt } : r
      ),
    }));
  }, []);

  const removeAlert = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.filter((r) => r.id !== id),
    }));
  }, []);

  const clearTriggeredAlerts = useCallback(() => {
    setState((prev) => ({ ...prev, triggeredAlerts: [] }));
  }, []);

  const saveJournalNote = useCallback((tradeId: string, note: string, tag: JournalTag) => {
    setState((prev) => ({
      ...prev,
      journalNotes: {
        ...prev.journalNotes,
        [tradeId]: {
          note: note.slice(0, 400),
          tag,
          updatedAt: new Date().toISOString(),
        },
      },
    }));
  }, []);

  const activeAlertCount = useMemo(
    () => state.alerts.filter((a) => a.active && !a.triggeredAt).length,
    [state.alerts]
  );

  const value = useMemo<ProSuiteContextValue>(
    () => ({
      enabled: state.enabled,
      replayEnabled: state.replayEnabled,
      splitChartEnabled: state.splitChartEnabled,
      alertsEnabled: state.alertsEnabled,
      journalEnabled: state.journalEnabled,
      setEnabled,
      toggleEnabled,
      setFeatureEnabled,
      suiteDrawerOpen,
      setSuiteDrawerOpen,
      alertsModalOpen,
      alertsPrefill,
      openAlertsModal,
      closeAlertsModal,
      alerts: state.alerts,
      triggeredAlerts: state.triggeredAlerts,
      latestBanner,
      dismissBanner: () => setLatestBanner(null),
      addAlert,
      toggleAlertRule,
      removeAlert,
      clearTriggeredAlerts,
      activeAlertCount,
      journalNotes: state.journalNotes,
      saveJournalNote,
    }),
    [
      state,
      setEnabled,
      toggleEnabled,
      setFeatureEnabled,
      suiteDrawerOpen,
      alertsModalOpen,
      alertsPrefill,
      openAlertsModal,
      closeAlertsModal,
      latestBanner,
      addAlert,
      toggleAlertRule,
      removeAlert,
      clearTriggeredAlerts,
      activeAlertCount,
      saveJournalNote,
    ]
  );

  return <ProSuiteContext.Provider value={value}>{children}</ProSuiteContext.Provider>;
};

export function useProSuite(): ProSuiteContextValue {
  const ctx = useContext(ProSuiteContext);
  if (!ctx) {
    throw new Error('useProSuite must be used inside ProSuiteProvider');
  }
  return ctx;
}

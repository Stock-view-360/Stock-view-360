import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useTrading } from './TradingContext.tsx';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type { MarketId } from '../types/market.ts';
import { showBackgroundSafeNotification } from '../utils/pushNotifications.ts';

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
  | 'Disciplined'
  | 'AI Signal';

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
  chargesEnabled: boolean;
  alerts: PriceAlertRule[];
  triggeredAlerts: TriggeredAlertEvent[];
  journalNotes: Record<string, JournalEntryMeta>;
}

const STORAGE_KEY = 'sv360_pro_suite_v1';
const MAX_ALERTS_JSON = 24000;
const MAX_NOTES_JSON = 32000;

const DEFAULT_PERSISTED: PersistedProSuite = {
  enabled: true,
  replayEnabled: true,
  splitChartEnabled: true,
  alertsEnabled: true,
  journalEnabled: true,
  chargesEnabled: true,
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
      chargesEnabled: typeof parsed.chargesEnabled === 'boolean' ? parsed.chargesEnabled : true,
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts.slice(0, 50) : [],
      triggeredAlerts: Array.isArray(parsed.triggeredAlerts) ? parsed.triggeredAlerts.slice(0, 40) : [],
      journalNotes: parsed.journalNotes && typeof parsed.journalNotes === 'object' ? parsed.journalNotes : {},
    };
  } catch {
    return DEFAULT_PERSISTED;
  }
}

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

function fireOsNotification(title: string, body: string, tag?: string) {
  showBackgroundSafeNotification(title, body, tag);
}

function safeTruncateAlerts(alerts: PriceAlertRule[]): string {
  let slice = alerts.slice(0, 50);
  let json = JSON.stringify(slice);
  while (json.length > MAX_ALERTS_JSON && slice.length > 0) {
    slice = slice.slice(0, slice.length - 1);
    json = JSON.stringify(slice);
  }
  return json.length <= MAX_ALERTS_JSON ? json : '[]';
}

function safeTruncateNotes(notes: Record<string, JournalEntryMeta>): string {
  const entries = Object.entries(notes)
    .sort((a, b) => (b[1]?.updatedAt || '').localeCompare(a[1]?.updatedAt || ''))
    .slice(0, 100);
  let obj = Object.fromEntries(entries);
  let json = JSON.stringify(obj);
  while (json.length > MAX_NOTES_JSON && entries.length > 0) {
    entries.pop();
    obj = Object.fromEntries(entries);
    json = JSON.stringify(obj);
  }
  return json.length <= MAX_NOTES_JSON ? json : '{}';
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
  chargesEnabled: boolean;
  setEnabled: (val: boolean) => void;
  toggleEnabled: () => void;
  setFeatureEnabled: (feature: 'replay' | 'split' | 'alerts' | 'journal' | 'charges', val: boolean) => void;

  // Cloud sync & OS Notifications
  cloudSyncStatus: 'local' | 'syncing' | 'synced';
  notificationPermission: 'default' | 'granted' | 'denied' | 'unsupported';
  requestNotificationPermission: () => Promise<void>;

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
  const { allAssetsMap, firebaseUser, authReady, isTradingUnlocked } = useTrading();
  const [state, setState] = useState<PersistedProSuite>(() => loadPersisted());
  const [suiteDrawerOpen, setSuiteDrawerOpen] = useState(false);
  const [alertsModalOpen, setAlertsModalOpen] = useState(false);
  const [alertsPrefill, setAlertsPrefill] = useState<AlertModalPrefill | null>(null);
  const [latestBanner, setLatestBanner] = useState<TriggeredAlertEvent | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'local' | 'syncing' | 'synced'>('local');
  const [notificationPermission, setNotificationPermission] = useState<
    'default' | 'granted' | 'denied' | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const bannerTimerRef = useRef<number | null>(null);
  const hydratedUidRef = useRef<string | null>(null);
  const skipNextUploadRef = useRef<boolean>(false);
  const uploadTimerRef = useRef<number | null>(null);
  const lastUploadedSigRef = useRef<string>('');

  // Persist to localStorage instantly
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  // Immediately clear in-memory alerts, journal notes, and queued cloud uploads on logout
  useEffect(() => {
    const handleSignedOut = () => {
      if (uploadTimerRef.current !== null) {
        window.clearTimeout(uploadTimerRef.current);
        uploadTimerRef.current = null;
      }
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = null;
      }
      hydratedUidRef.current = null;
      lastUploadedSigRef.current = '';
      skipNextUploadRef.current = true;
      setLatestBanner(null);
      setCloudSyncStatus('local');
      setState(DEFAULT_PERSISTED);
    };
    window.addEventListener('sv360:user-signed-out', handleSignedOut);
    return () => window.removeEventListener('sv360:user-signed-out', handleSignedOut);
  }, []);

  // One-time Firestore cloud load per verified signed-in user
  const cloudUid = authReady && firebaseUser && isTradingUnlocked ? firebaseUser.uid : null;
  useEffect(() => {
    if (!cloudUid) {
      hydratedUidRef.current = null;
      setCloudSyncStatus('local');
      return;
    }
    if (hydratedUidRef.current === cloudUid) return;

    let cancelled = false;
    const docPath = `users/${cloudUid}/proSuite/state`;
    setCloudSyncStatus('syncing');
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'users', cloudUid, 'proSuite', 'state'));
        if (cancelled) return;
        hydratedUidRef.current = cloudUid;

        if (snap.exists()) {
          const d = snap.data() as Record<string, unknown>;
          let cloudAlerts: PriceAlertRule[] = [];
          let cloudNotes: Record<string, JournalEntryMeta> = {};
          try {
            if (typeof d.alertsJson === 'string') {
              const parsed = JSON.parse(d.alertsJson);
              if (Array.isArray(parsed)) cloudAlerts = parsed as PriceAlertRule[];
            }
          } catch {
            cloudAlerts = [];
          }
          try {
            if (typeof d.journalNotesJson === 'string') {
              const parsed = JSON.parse(d.journalNotesJson);
              if (parsed && typeof parsed === 'object') cloudNotes = parsed as Record<string, JournalEntryMeta>;
            }
          } catch {
            cloudNotes = {};
          }

          skipNextUploadRef.current = true;
          setState((prev) => {
            // Merge alerts by id (preferring cloud rules + keeping unsynced local ones)
            const alertById = new Map<string, PriceAlertRule>();
            for (const a of prev.alerts) alertById.set(a.id, a);
            for (const a of cloudAlerts) alertById.set(a.id, a);
            const mergedAlerts = Array.from(alertById.values()).slice(0, 50);

            // Merge journal notes by latest updatedAt
            const mergedNotes: Record<string, JournalEntryMeta> = { ...prev.journalNotes };
            for (const [k, v] of Object.entries(cloudNotes)) {
              const existing = mergedNotes[k];
              if (!existing || (v?.updatedAt || '') >= (existing?.updatedAt || '')) {
                mergedNotes[k] = v;
              }
            }

            const next: PersistedProSuite = {
              enabled: typeof d.enabled === 'boolean' ? d.enabled : prev.enabled,
              replayEnabled: typeof d.replayEnabled === 'boolean' ? d.replayEnabled : prev.replayEnabled,
              splitChartEnabled: typeof d.splitChartEnabled === 'boolean' ? d.splitChartEnabled : prev.splitChartEnabled,
              alertsEnabled: typeof d.alertsEnabled === 'boolean' ? d.alertsEnabled : prev.alertsEnabled,
              journalEnabled: typeof d.journalEnabled === 'boolean' ? d.journalEnabled : prev.journalEnabled,
              chargesEnabled: typeof d.chargesEnabled === 'boolean' ? d.chargesEnabled : prev.chargesEnabled,
              alerts: mergedAlerts,
              triggeredAlerts: prev.triggeredAlerts,
              journalNotes: mergedNotes,
            };
            lastUploadedSigRef.current = JSON.stringify({
              e: next.enabled,
              r: next.replayEnabled,
              s: next.splitChartEnabled,
              a: next.alertsEnabled,
              j: next.journalEnabled,
              c: next.chargesEnabled,
              al: safeTruncateAlerts(next.alerts),
              jn: safeTruncateNotes(next.journalNotes),
            });
            return next;
          });
        }
        setCloudSyncStatus('synced');
      } catch (err) {
        if (!cancelled) {
          setCloudSyncStatus('local');
          try {
            handleFirestoreError(err, OperationType.GET, docPath);
          } catch {
            // Keep app responsive using localStorage when offline or account doc missing
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cloudUid]);

  // Debounced Firestore save (>= 1.5s) strictly when persisted Pro state actually changes
  useEffect(() => {
    if (!cloudUid || hydratedUidRef.current !== cloudUid) return;
    if (skipNextUploadRef.current) {
      skipNextUploadRef.current = false;
      return;
    }
    const alertsJson = safeTruncateAlerts(state.alerts);
    const journalNotesJson = safeTruncateNotes(state.journalNotes);
    const sig = JSON.stringify({
      e: state.enabled,
      r: state.replayEnabled,
      s: state.splitChartEnabled,
      a: state.alertsEnabled,
      j: state.journalEnabled,
      c: state.chargesEnabled,
      al: alertsJson,
      jn: journalNotesJson,
    });
    if (sig === lastUploadedSigRef.current) return;

    if (uploadTimerRef.current) window.clearTimeout(uploadTimerRef.current);
    uploadTimerRef.current = window.setTimeout(async () => {
      const docPath = `users/${cloudUid}/proSuite/state`;
      setCloudSyncStatus('syncing');
      try {
        await setDoc(doc(db, 'users', cloudUid, 'proSuite', 'state'), {
          uid: cloudUid,
          enabled: state.enabled,
          replayEnabled: state.replayEnabled,
          splitChartEnabled: state.splitChartEnabled,
          alertsEnabled: state.alertsEnabled,
          journalEnabled: state.journalEnabled,
          chargesEnabled: state.chargesEnabled,
          alertsJson,
          journalNotesJson,
          updatedAt: serverTimestamp(),
        });
        lastUploadedSigRef.current = sig;
        setCloudSyncStatus('synced');
      } catch (err) {
        setCloudSyncStatus('local');
        try {
          handleFirestoreError(err, OperationType.WRITE, docPath);
        } catch {
          // Graceful fallback to localStorage on network/quota error
        }
      }
    }, 1500);

    return () => {
      if (uploadTimerRef.current) window.clearTimeout(uploadTimerRef.current);
    };
  }, [
    cloudUid,
    state.enabled,
    state.replayEnabled,
    state.splitChartEnabled,
    state.alertsEnabled,
    state.journalEnabled,
    state.chargesEnabled,
    state.alerts,
    state.journalNotes,
  ]);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (uploadTimerRef.current) window.clearTimeout(uploadTimerRef.current);
    };
  }, []);

  const requestNotificationPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return;
    }
    try {
      const res = await Notification.requestPermission();
      setNotificationPermission(res);
    } catch {
      // Ignore permission rejection
    }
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
        msg = `${rule.symbol} ≥ ${rule.targetValue.toLocaleString('en-IN', { maximumFractionDigits: 4 })} (now ${price.toLocaleString('en-IN', { maximumFractionDigits: 4 })})`;
      } else if (rule.condition === 'PRICE_BELOW' && price <= rule.targetValue) {
        hit = true;
        msg = `${rule.symbol} ≤ ${rule.targetValue.toLocaleString('en-IN', { maximumFractionDigits: 4 })} (now ${price.toLocaleString('en-IN', { maximumFractionDigits: 4 })})`;
      } else if (rule.condition === 'PCT_GAIN_ABOVE' && pct >= rule.targetValue) {
        hit = true;
        observedValue = pct;
        msg = `${rule.symbol} +${pct.toFixed(2)}% (target +${rule.targetValue}%)`;
      } else if (rule.condition === 'PCT_DROP_BELOW' && pct <= -Math.abs(rule.targetValue)) {
        hit = true;
        observedValue = pct;
        msg = `${rule.symbol} ${pct.toFixed(2)}% (target -${Math.abs(rule.targetValue)}%)`;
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
        fireOsNotification(`Stock View 360 · ${rule.symbol}`, msg, `sv360-alert-${rule.id}`);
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

  const setFeatureEnabled = useCallback(
    (feature: 'replay' | 'split' | 'alerts' | 'journal' | 'charges', val: boolean) => {
      setState((prev) => {
        if (feature === 'replay') return { ...prev, replayEnabled: val };
        if (feature === 'split') return { ...prev, splitChartEnabled: val };
        if (feature === 'alerts') return { ...prev, alertsEnabled: val };
        if (feature === 'charges') return { ...prev, chargesEnabled: val };
        return { ...prev, journalEnabled: val };
      });
    },
    []
  );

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
      chargesEnabled: state.chargesEnabled,
      setEnabled,
      toggleEnabled,
      setFeatureEnabled,
      cloudSyncStatus,
      notificationPermission,
      requestNotificationPermission,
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
      cloudSyncStatus,
      notificationPermission,
      requestNotificationPermission,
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

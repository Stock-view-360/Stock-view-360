import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { apiUrl, hasConfiguredBackend, isNativeCapacitorRuntime, wsMarketUrl } from '../lib/apiBase.ts';
import {
  getFallbackMarketFeed,
  getFallbackOverview,
  openBinanceFallbackWebSocket,
} from '../lib/clientMarketFallback.ts';
import {
  calculateCancelPendingOrder,
  calculateClosePosition,
  calculateExecuteDemoOrder,
  calculateUpdatePositionSlTp,
  evaluatePortfolioAndPositions,
} from '../../server/positionEngine.ts';
import { useLanguage } from './LanguageContext.tsx';
import { isSupportedLanguage, type LanguageCode } from '../i18n/languages.ts';
import { mapFirebaseAuthErrorKey } from '../utils/authErrors.ts';
import type {
  BackendPortfolioValuation,
  ClosedPosition,
  ClosePositionReason,
  DemoPosition,
  DemoTrade,
  EvaluatedPositionMetric,
  MarketAsset,
  MarketFeedResponse,
  MarketId,
  MarketOverviewSummary,
  OrderStatus,
  OrderType,
  TradeAction,
  UserAccount,
  WatchlistItem,
  WsQuoteUpdate,
} from '../types/market.ts';
import {
  formatInr,
  INITIAL_VIRTUAL_BALANCE_INR,
  indexToSimulatedAsset,
  sanitizeFirestoreId,
} from '../utils/formatters.ts';

const BROWSE_PREFS_STORAGE_KEY = 'sv360_browse_prefs_v1';
const LOCAL_DEMO_STORAGE_KEY = 'sv360_local_demo_wallet_v1';

interface LocalDemoWalletState {
  enabled: boolean;
  account: UserAccount;
  positions: DemoPosition[];
  closedPositions: ClosedPosition[];
  trades: DemoTrade[];
}

function createInitialLocalDemoState(): LocalDemoWalletState {
  const now = new Date().toISOString();
  return {
    enabled: false,
    account: {
      uid: 'local-demo-wallet',
      displayName: 'Demo Trader',
      email: 'demo@stockview360.local',
      virtualBalanceInr: INITIAL_VIRTUAL_BALANCE_INR,
      realizedPnlInr: 0,
      currencyPreference: 'INR',
      createdAt: now,
      updatedAt: now,
    },
    positions: [],
    closedPositions: [],
    trades: [],
  };
}

function loadLocalDemoState(): LocalDemoWalletState {
  try {
    const raw = localStorage.getItem(LOCAL_DEMO_STORAGE_KEY);
    if (!raw) return createInitialLocalDemoState();
    const parsed = JSON.parse(raw) as Partial<LocalDemoWalletState>;
    const base = createInitialLocalDemoState();
    return {
      enabled: Boolean(parsed?.enabled),
      account:
        parsed?.account && typeof parsed.account.virtualBalanceInr === 'number'
          ? { ...base.account, ...parsed.account }
          : base.account,
      positions: Array.isArray(parsed?.positions)
        ? parsed.positions.map(normalizeClientPosition)
        : [],
      closedPositions: Array.isArray(parsed?.closedPositions) ? parsed.closedPositions : [],
      trades: Array.isArray(parsed?.trades) ? parsed.trades : [],
    };
  } catch {
    return createInitialLocalDemoState();
  }
}

function saveLocalDemoState(state: LocalDemoWalletState) {
  try {
    localStorage.setItem(LOCAL_DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

interface BrowsePreferencesState {
  currencyPreference: 'INR' | 'USD';
  watchlist: WatchlistItem[];
}

function createDefaultStarterWatchlist(): WatchlistItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'india_RELIANCE_NSE',
      uid: 'browse',
      assetId: 'india_RELIANCE_NSE',
      symbol: 'RELIANCE',
      name: 'Reliance Industries Ltd',
      market: 'india',
      addedAt: now,
    },
    {
      id: 'us_AAPL',
      uid: 'browse',
      assetId: 'us_AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      market: 'us',
      addedAt: now,
    },
    {
      id: 'forex_USD_INR',
      uid: 'browse',
      assetId: 'forex_USD_INR',
      symbol: 'USD/INR',
      name: 'US Dollar / Indian Rupee',
      market: 'forex',
      addedAt: now,
    },
    {
      id: 'bitcoin_BTC',
      uid: 'browse',
      assetId: 'bitcoin_BTC',
      symbol: 'BTC',
      name: 'Bitcoin',
      market: 'bitcoin',
      addedAt: now,
    },
  ];
}

function normalizeClientPosition(raw: DemoPosition): DemoPosition {
  const updatedAt = raw.updatedAt || new Date().toISOString();
  return {
    ...raw,
    positionSide: raw.positionSide === 'SHORT' ? 'SHORT' : 'LONG',
    entryPriceInr:
      typeof raw.entryPriceInr === 'number' && raw.entryPriceInr > 0
        ? raw.entryPriceInr
        : raw.avgBuyPriceInr,
    entryPriceNative:
      typeof raw.entryPriceNative === 'number' && raw.entryPriceNative > 0
        ? raw.entryPriceNative
        : raw.avgBuyPriceNative,
    usedMarginInr:
      typeof raw.usedMarginInr === 'number' && raw.usedMarginInr >= 0
        ? raw.usedMarginInr
        : raw.investedInr,
    openedAt: raw.openedAt || updatedAt,
    updatedAt,
  };
}

function loadBrowsePrefs(): BrowsePreferencesState {
  try {
    const raw = localStorage.getItem(BROWSE_PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        currencyPreference: 'INR',
        watchlist: createDefaultStarterWatchlist(),
      };
    }
    const parsed = JSON.parse(raw) as Partial<BrowsePreferencesState>;
    return {
      currencyPreference: parsed?.currencyPreference === 'USD' ? 'USD' : 'INR',
      watchlist: Array.isArray(parsed?.watchlist)
        ? parsed.watchlist
        : createDefaultStarterWatchlist(),
    };
  } catch {
    return {
      currencyPreference: 'INR',
      watchlist: createDefaultStarterWatchlist(),
    };
  }
}

function saveBrowsePrefs(state: BrowsePreferencesState) {
  try {
    localStorage.setItem(BROWSE_PREFS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function timestampToIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

async function safeReadJson<T>(res: Response): Promise<T | null> {
  try {
    const text = await res.text();
    if (!text) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export interface OrderResult {
  ok: boolean;
  message: string;
  status?: OrderStatus;
  orderId?: string;
}

export interface AuthActionResult {
  ok: boolean;
  message?: string;
  needsVerification?: boolean;
}

interface TradingContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  authError: string | null;
  isCloudSynced: boolean;
  isLocalDemoMode: boolean;
  isTradingUnlocked: boolean;
  isSyncingCloud: boolean;
  isPasswordProvider: boolean;
  activateLocalDemoMode: () => void;
  exitLocalDemoMode: () => void;
  account: UserAccount;
  positions: DemoPosition[];
  closedPositions: ClosedPosition[];
  trades: DemoTrade[];
  pendingOrders: DemoTrade[];
  cancelledOrders: DemoTrade[];
  watchlist: WatchlistItem[];
  overview: MarketOverviewSummary | null;
  feeds: Partial<Record<MarketId, MarketFeedResponse>>;
  wsConnected: boolean;
  loadingMarkets: Record<string, boolean>;
  marketErrors: Record<string, string | null>;
  allAssetsMap: Map<string, MarketAsset>;
  reservedBuyInr: number;
  getReservedSellQuantity: (assetId: string) => number;
  getAvailableSellQuantity: (assetId: string) => number;
  positionMetrics: Record<string, EvaluatedPositionMetric>;
  lastTriggerNotice: { ok: boolean; message: string } | null;
  dismissTriggerNotice: () => void;
  portfolioMetrics: {
    cashBalanceInr: number;
    reservedBuyInr: number;
    usedMarginInr: number;
    totalCashBalanceInr: number;
    investedInr: number;
    holdingsValueInr: number;
    totalPortfolioValueInr: number;
    unrealizedPnlInr: number;
    realizedPnlInr: number;
    totalPnlInr: number;
    totalPnlPercent: number;
    todayPnlInr: number;
  };
  signInWithGoogle: () => Promise<AuthActionResult>;
  signInWithEmail: (email: string, password: string) => Promise<AuthActionResult>;
  registerWithEmail: (fullName: string, email: string, password: string) => Promise<AuthActionResult>;
  sendPasswordReset: (email: string) => Promise<AuthActionResult>;
  resendVerificationEmail: () => Promise<AuthActionResult>;
  refreshVerificationStatus: () => Promise<boolean>;
  updateUserProfile: (displayName: string, photoURL?: string) => Promise<AuthActionResult>;
  changeUserPassword: (currentPassword: string, newPassword: string) => Promise<AuthActionResult>;
  deleteUserAccount: (currentPassword?: string) => Promise<AuthActionResult>;
  signOutUser: () => Promise<void>;
  refreshOverview: () => Promise<void>;
  refreshMarket: (marketId: MarketId) => Promise<void>;
  executeDemoOrder: (
    asset: MarketAsset,
    side: 'BUY' | 'SELL',
    quantity: number,
    options?: {
      orderType?: OrderType;
      limitPriceNative?: number;
      stopLossNative?: number | null;
      takeProfitNative?: number | null;
    }
  ) => Promise<OrderResult>;
  closePosition: (
    assetId: string,
    closeQuantity?: number,
    reason?: ClosePositionReason
  ) => Promise<OrderResult>;
  updatePositionSlTp: (
    assetId: string,
    stopLossNative?: number | null,
    takeProfitNative?: number | null
  ) => Promise<OrderResult>;
  cancelPendingOrder: (orderId: string) => Promise<OrderResult>;
  toggleWatchlist: (asset: MarketAsset) => Promise<void>;
  isInWatchlist: (assetId: string) => boolean;
  setCurrencyPreference: (pref: 'INR' | 'USD') => Promise<void>;
  setAppLanguage: (code: LanguageCode) => Promise<void>;
  resetDemoAccount: () => Promise<void>;
  registerAssets: (assets: MarketAsset[]) => void;
}

const TradingContext = createContext<TradingContextValue | null>(null);

export const TradingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { language, setLanguage, t } = useLanguage();
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [, setProfileVersion] = useState(0);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  const [browsePrefs, setBrowsePrefs] = useState<BrowsePreferencesState>(() => loadBrowsePrefs());
  const [localDemoState, setLocalDemoState] = useState<LocalDemoWalletState>(() => loadLocalDemoState());
  const [cloudAccount, setCloudAccount] = useState<UserAccount | null>(null);
  const [cloudPositions, setCloudPositions] = useState<DemoPosition[]>([]);
  const [cloudClosedPositions, setCloudClosedPositions] = useState<ClosedPosition[]>([]);
  const [cloudTrades, setCloudTrades] = useState<DemoTrade[]>([]);
  const [cloudWatchlist, setCloudWatchlist] = useState<WatchlistItem[]>([]);
  const [backendValuation, setBackendValuation] = useState<BackendPortfolioValuation | null>(null);
  const [lastTriggerNotice, setLastTriggerNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const triggerInFlightRef = React.useRef<Set<string>>(new Set());

  const [overview, setOverview] = useState<MarketOverviewSummary | null>(null);
  const [feeds, setFeeds] = useState<Partial<Record<MarketId, MarketFeedResponse>>>({});
  const [extraAssets, setExtraAssets] = useState<Record<string, MarketAsset>>({});
  const [liveTicks, setLiveTicks] = useState<Record<string, WsQuoteUpdate>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [loadingMarkets, setLoadingMarkets] = useState<Record<string, boolean>>({});
  const [marketErrors, setMarketErrors] = useState<Record<string, string | null>>({});

  const isCloudSynced = Boolean(firebaseUser && firebaseUser.emailVerified && cloudAccount);
  const isLocalDemoMode = Boolean(!isCloudSynced && localDemoState.enabled);
  const isTradingUnlocked = isCloudSynced || isLocalDemoMode;
  const isPasswordProvider = Boolean(
    firebaseUser?.providerData?.some((p) => p.providerId === 'password')
  );

  const activateLocalDemoMode = useCallback(() => {
    setLocalDemoState((prev) => {
      const next: LocalDemoWalletState = {
        ...prev,
        enabled: true,
      };
      saveLocalDemoState(next);
      return next;
    });
  }, []);

  const exitLocalDemoMode = useCallback(() => {
    setLocalDemoState((prev) => {
      const next: LocalDemoWalletState = {
        ...prev,
        enabled: false,
      };
      saveLocalDemoState(next);
      return next;
    });
  }, []);

  const clearCloudPortfolioState = useCallback(() => {
    setCloudAccount(null);
    setCloudPositions([]);
    setCloudClosedPositions([]);
    setCloudTrades([]);
    setCloudWatchlist([]);
    setBackendValuation(null);
    setLastTriggerNotice(null);
    triggerInFlightRef.current.clear();
  }, []);

  const loadCloudData = useCallback(async (user: User) => {
    clearCloudPortfolioState();
    setIsSyncingCloud(true);
    setAuthError(null);
    const uid = user.uid;
    const userPath = `users/${uid}`;
    try {
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef);

      if (!userSnap.exists()) {
        const safeName = (user.displayName || user.email?.split('@')[0] || 'Trader').slice(0, 100);
        const safeEmail = (user.email || 'user@stockview360.app').slice(0, 200);
        const initialDoc: Record<string, unknown> = {
          uid,
          displayName: safeName,
          email: safeEmail,
          virtualBalanceInr: INITIAL_VIRTUAL_BALANCE_INR,
          realizedPnlInr: 0,
          currencyPreference: 'INR',
          languagePreference: language,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (user.photoURL && user.photoURL.length <= 500) {
          initialDoc.photoURL = user.photoURL;
        }
        await setDoc(userRef, initialDoc);

        // Seed starter watchlist items once for new cloud user
        const starterItems = createDefaultStarterWatchlist();
        const batch = writeBatch(db);
        for (const item of starterItems) {
          const itemId = sanitizeFirestoreId(item.assetId);
          batch.set(doc(db, 'users', uid, 'watchlist', itemId), {
            uid,
            assetId: itemId,
            symbol: item.symbol,
            name: item.name,
            market: item.market,
            addedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      const freshUserSnap = await getDoc(userRef);
      if (auth.currentUser?.uid !== uid) return;
      const uData = freshUserSnap.data();
      if (uData) {
        const cloudLang = typeof uData.languagePreference === 'string' ? uData.languagePreference : undefined;
        if (isSupportedLanguage(cloudLang)) {
          setLanguage(cloudLang);
        }
        setCloudAccount({
          uid: String(uData.uid),
          displayName: String(uData.displayName),
          email: String(uData.email),
          virtualBalanceInr: Number(uData.virtualBalanceInr),
          realizedPnlInr: Number(uData.realizedPnlInr || 0),
          currencyPreference: uData.currencyPreference === 'USD' ? 'USD' : 'INR',
          languagePreference: cloudLang,
          photoURL: typeof uData.photoURL === 'string' ? uData.photoURL : user.photoURL || undefined,
          createdAt: timestampToIso(uData.createdAt),
          updatedAt: timestampToIso(uData.updatedAt),
        });
      }

      // Load positions
      const posQuery = query(
        collection(db, 'users', uid, 'positions'),
        where('uid', '==', uid),
        limit(100)
      );
      const posSnap = await getDocs(posQuery);
      setCloudPositions(
        posSnap.docs.map((d) => {
          const p = d.data();
          const updatedAt = timestampToIso(p.updatedAt);
          const avgInr = Number(p.avgBuyPriceInr);
          const avgNative = Number(p.avgBuyPriceNative);
          const invested = Number(p.investedInr);
          return {
            id: d.id,
            uid: String(p.uid),
            assetId: String(p.assetId),
            symbol: String(p.symbol),
            name: String(p.name),
            market: p.market as MarketId,
            exchange: String(p.exchange),
            nativeCurrency: p.nativeCurrency,
            positionSide: p.positionSide === 'SHORT' ? 'SHORT' : 'LONG',
            quantity: Number(p.quantity),
            entryPriceInr: typeof p.entryPriceInr === 'number' ? Number(p.entryPriceInr) : avgInr,
            entryPriceNative: typeof p.entryPriceNative === 'number' ? Number(p.entryPriceNative) : avgNative,
            avgBuyPriceInr: avgInr,
            avgBuyPriceNative: avgNative,
            investedInr: invested,
            usedMarginInr: typeof p.usedMarginInr === 'number' ? Number(p.usedMarginInr) : invested,
            stopLossNative: typeof p.stopLossNative === 'number' ? Number(p.stopLossNative) : undefined,
            stopLossInr: typeof p.stopLossInr === 'number' ? Number(p.stopLossInr) : undefined,
            takeProfitNative: typeof p.takeProfitNative === 'number' ? Number(p.takeProfitNative) : undefined,
            takeProfitInr: typeof p.takeProfitInr === 'number' ? Number(p.takeProfitInr) : undefined,
            openedAt: p.openedAt ? timestampToIso(p.openedAt) : updatedAt,
            updatedAt,
          };
        })
      );

      // Load closed positions
      const closedQuery = query(
        collection(db, 'users', uid, 'closedPositions'),
        where('uid', '==', uid),
        orderBy('closedAt', 'desc'),
        limit(150)
      );
      const closedSnap = await getDocs(closedQuery);
      setCloudClosedPositions(
        closedSnap.docs.map((d) => {
          const c = d.data();
          return {
            id: d.id,
            uid: String(c.uid),
            assetId: String(c.assetId),
            symbol: String(c.symbol),
            name: String(c.name),
            market: c.market as MarketId,
            exchange: String(c.exchange),
            nativeCurrency: c.nativeCurrency,
            positionSide: c.positionSide === 'SHORT' ? 'SHORT' : 'LONG',
            quantity: Number(c.quantity),
            entryPriceNative: Number(c.entryPriceNative),
            entryPriceInr: Number(c.entryPriceInr),
            avgEntryPriceNative: Number(c.avgEntryPriceNative),
            avgEntryPriceInr: Number(c.avgEntryPriceInr),
            exitPriceNative: Number(c.exitPriceNative),
            exitPriceInr: Number(c.exitPriceInr),
            usedMarginInr: Number(c.usedMarginInr),
            realizedPnlInr: Number(c.realizedPnlInr),
            realizedPnlPercent: Number(c.realizedPnlPercent),
            closeReason: (c.closeReason as ClosePositionReason) || 'MANUAL',
            openedAt: timestampToIso(c.openedAt),
            closedAt: timestampToIso(c.closedAt),
          };
        })
      );

      // Load trades / orders
      const tradesQuery = query(
        collection(db, 'users', uid, 'trades'),
        where('uid', '==', uid),
        orderBy('executedAt', 'desc'),
        limit(150)
      );
      const tradesSnap = await getDocs(tradesQuery);
      setCloudTrades(
        tradesSnap.docs.map((d) => {
          const raw = d.data();
          const rawStatus = String(raw.status || 'EXECUTED');
          const status: OrderStatus =
            rawStatus === 'PENDING' || rawStatus === 'CANCELLED' || rawStatus === 'REJECTED'
              ? rawStatus
              : 'EXECUTED';
          return {
            id: d.id,
            uid: String(raw.uid),
            assetId: String(raw.assetId),
            symbol: String(raw.symbol),
            name: String(raw.name),
            market: raw.market as MarketId,
            exchange: String(raw.exchange),
            side: raw.side === 'SELL' ? 'SELL' : 'BUY',
            orderType: raw.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET',
            status,
            positionSide:
              raw.positionSide === 'SHORT'
                ? 'SHORT'
                : raw.positionSide === 'LONG'
                  ? 'LONG'
                  : undefined,
            tradeAction: typeof raw.tradeAction === 'string' ? (raw.tradeAction as TradeAction) : undefined,
            quantity: Number(raw.quantity),
            priceNative: Number(raw.priceNative),
            priceInr: Number(raw.priceInr),
            limitPriceNative:
              typeof raw.limitPriceNative === 'number' ? Number(raw.limitPriceNative) : undefined,
            limitPriceInr:
              typeof raw.limitPriceInr === 'number' ? Number(raw.limitPriceInr) : undefined,
            stopLossNative:
              typeof raw.stopLossNative === 'number' ? Number(raw.stopLossNative) : undefined,
            stopLossInr:
              typeof raw.stopLossInr === 'number' ? Number(raw.stopLossInr) : undefined,
            takeProfitNative:
              typeof raw.takeProfitNative === 'number' ? Number(raw.takeProfitNative) : undefined,
            takeProfitInr:
              typeof raw.takeProfitInr === 'number' ? Number(raw.takeProfitInr) : undefined,
            totalInr: Number(raw.totalInr),
            reservedInr: typeof raw.reservedInr === 'number' ? Number(raw.reservedInr) : undefined,
            realizedPnlInr: Number(raw.realizedPnlInr || 0),
            dataSource: raw.dataSource === 'live' ? 'live' : 'demo',
            rejectionReason:
              typeof raw.rejectionReason === 'string' ? raw.rejectionReason : undefined,
            createdAt: raw.createdAt ? timestampToIso(raw.createdAt) : timestampToIso(raw.executedAt),
            executedAt: timestampToIso(raw.executedAt),
            cancelledAt: raw.cancelledAt ? timestampToIso(raw.cancelledAt) : undefined,
          };
        })
      );

      // Load watchlist
      const watchQuery = query(
        collection(db, 'users', uid, 'watchlist'),
        where('uid', '==', uid),
        limit(100)
      );
      const watchSnap = await getDocs(watchQuery);
      if (auth.currentUser?.uid !== uid) return;
      setCloudWatchlist(
        watchSnap.docs.map((d) => {
          const w = d.data();
          return {
            id: d.id,
            uid: String(w.uid),
            assetId: String(w.assetId),
            symbol: String(w.symbol),
            name: String(w.name),
            market: w.market as MarketId,
            addedAt: timestampToIso(w.addedAt),
          };
        })
      );
    } catch (error) {
      console.error('Firestore cloud sync error:', userPath, error);
      setAuthError('Unable to sync cloud portfolio. Please check your connection and retry.');
    } finally {
      setIsSyncingCloud(false);
    }
  }, [clearCloudPortfolioState, language, setLanguage]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setProfileVersion((v) => v + 1);
      setAuthReady(true);
      if (user && user.emailVerified) {
        void loadCloudData(user).catch((err) => {
          console.error(err);
        });
      } else {
        clearCloudPortfolioState();
      }
    });
    return unsubscribe;
  }, [loadCloudData, clearCloudPortfolioState]);

  const refreshMarket = useCallback(async (marketId: MarketId) => {
    setLoadingMarkets((prev) => ({ ...prev, [marketId]: true }));
    setMarketErrors((prev) => ({ ...prev, [marketId]: null }));
    try {
      let data: MarketFeedResponse | null = null;
      if (hasConfiguredBackend()) {
        try {
          const res = await fetch(apiUrl(`/api/markets/${marketId}`));
          const parsed = await safeReadJson<MarketFeedResponse & { error?: string; details?: string }>(res);
          if (res.ok && parsed && typeof parsed === 'object' && Array.isArray(parsed.assets)) {
            data = parsed;
          }
        } catch {
          data = null;
        }
      }
      if (!data) {
        data = await getFallbackMarketFeed(marketId);
      }
      setFeeds((prev) => ({ ...prev, [marketId]: data }));
    } catch (error) {
      setMarketErrors((prev) => ({
        ...prev,
        [marketId]: error instanceof Error ? error.message : 'Unable to fetch market quotes.',
      }));
    } finally {
      setLoadingMarkets((prev) => ({ ...prev, [marketId]: false }));
    }
  }, []);

  const refreshOverview = useCallback(async () => {
    setLoadingMarkets((prev) => ({ ...prev, overview: true }));
    setMarketErrors((prev) => ({ ...prev, overview: null }));
    try {
      let data: MarketOverviewSummary | null = null;
      if (hasConfiguredBackend()) {
        try {
          const res = await fetch(apiUrl('/api/markets/overview'));
          const parsed = await safeReadJson<MarketOverviewSummary & { error?: string; details?: string }>(res);
          if (res.ok && parsed && typeof parsed === 'object' && Array.isArray(parsed.markets)) {
            data = parsed;
          }
        } catch {
          data = null;
        }
      }
      if (!data) {
        data = await getFallbackOverview();
      }
      setOverview(data);
    } catch (error) {
      setMarketErrors((prev) => ({
        ...prev,
        overview: error instanceof Error ? error.message : 'Unable to load market overview.',
      }));
    } finally {
      setLoadingMarkets((prev) => ({ ...prev, overview: false }));
    }
  }, []);

  // Load overview + all 5 markets on initial mount + subscribe to real-time /ws/market WebSocket (with Binance WS fallback)
  useEffect(() => {
    void refreshOverview();
    void Promise.all([
      refreshMarket('india'),
      refreshMarket('us'),
      refreshMarket('forex'),
      refreshMarket('bitcoin'),
      refreshMarket('crypto'),
    ]);

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let cleanupFallbackWs: (() => void) | null = null;
    let closedByUnmount = false;
    let attempt = 0;

    const applyUpdates = (updates: WsQuoteUpdate[]) => {
      if (!Array.isArray(updates) || updates.length === 0) return;
      setLiveTicks((prev) => {
        const next = { ...prev };
        for (const u of updates) {
          if (
            u &&
            typeof u.assetId === 'string' &&
            typeof u.priceNative === 'number' &&
            Number.isFinite(u.priceNative) &&
            u.priceNative > 0 &&
            typeof u.priceInr === 'number' &&
            Number.isFinite(u.priceInr) &&
            u.priceInr > 0
          ) {
            next[u.assetId] = u;
          }
        }
        return next;
      });
    };

    const startFallbackWs = () => {
      if (closedByUnmount || cleanupFallbackWs) return;
      cleanupFallbackWs = openBinanceFallbackWebSocket(applyUpdates, setWsConnected);
    };

    const connectWs = () => {
      if (closedByUnmount) return;
      const wsUrl = wsMarketUrl();
      try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => {
          attempt = 0;
          setWsConnected(true);
        };
        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(String(event.data)) as {
              type?: string;
              updates?: WsQuoteUpdate[];
            };
            if (
              (payload.type === 'quotes:update' || payload.type === 'quotes:snapshot') &&
              Array.isArray(payload.updates)
            ) {
              applyUpdates(payload.updates);
            }
          } catch {
            // Ignore malformed socket message
          }
        };
        ws.onclose = () => {
          setWsConnected(false);
          if (!closedByUnmount) {
            if (attempt >= 1) {
              startFallbackWs();
              return;
            }
            const delay = Math.min(15000, 1500 * Math.pow(1.5, attempt++));
            reconnectTimer = setTimeout(connectWs, delay);
          }
        };
        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        setWsConnected(false);
        startFallbackWs();
      }
    };

    if (!hasConfiguredBackend()) {
      startFallbackWs();
    } else {
      connectWs();
    }

    // Periodic fallback refresh every 30s to keep overview/market status synced
    const pollTimer = setInterval(() => {
      void refreshOverview();
    }, 30_000);

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearInterval(pollTimer);
      ws?.close();
      cleanupFallbackWs?.();
    };
  }, [refreshOverview, refreshMarket]);

  const resolveAuthErr = useCallback(
    (err: unknown) => {
      const mapped = mapFirebaseAuthErrorKey(err);
      return t(mapped.key);
    },
    [t]
  );

  const signInWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      return { ok: true };
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code || '')
          : '';
      if (
        isNativeCapacitorRuntime() &&
        (code.includes('popup-blocked') ||
          code.includes('unauthorized-domain') ||
          code.includes('operation-not-supported-in-this-environment') ||
          code.includes('internal-error') ||
          code.includes('popup-closed-by-user'))
      ) {
        const nativeMsg =
          'Google Sign-In popup is blocked inside Android WebView. Use Email Login/Register below or tap "Start Instant Demo (₹10,00,000)" to trade immediately.';
        setAuthError(nativeMsg);
        return { ok: false, message: nativeMsg };
      }
      const msg = resolveAuthErr(error);
      setAuthError(msg);
      return { ok: false, message: msg };
    }
  }, [resolveAuthErr]);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      setAuthError(null);
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        return {
          ok: true,
          needsVerification: !cred.user.emailVerified,
        };
      } catch (error) {
        const msg = resolveAuthErr(error);
        setAuthError(msg);
        return { ok: false, message: msg };
      }
    },
    [resolveAuthErr]
  );

  const registerWithEmail = useCallback(
    async (fullName: string, email: string, password: string): Promise<AuthActionResult> => {
      setAuthError(null);
      const safeName = fullName.trim().slice(0, 100);
      if (!safeName) {
        const msg = t('authErrNameRequired');
        setAuthError(msg);
        return { ok: false, message: msg };
      }
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: safeName });
        await sendEmailVerification(cred.user);
        await cred.user.reload();
        setFirebaseUser(auth.currentUser);
        return {
          ok: true,
          needsVerification: !cred.user.emailVerified,
        };
      } catch (error) {
        const msg = resolveAuthErr(error);
        setAuthError(msg);
        return { ok: false, message: msg };
      }
    },
    [resolveAuthErr, t]
  );

  const sendPasswordReset = useCallback(
    async (email: string): Promise<AuthActionResult> => {
      setAuthError(null);
      try {
        await sendPasswordResetEmail(auth, email.trim());
        return {
          ok: true,
          message: t('resetEmailSent', { email: email.trim() }),
        };
      } catch (error) {
        const msg = resolveAuthErr(error);
        setAuthError(msg);
        return { ok: false, message: msg };
      }
    },
    [resolveAuthErr, t]
  );

  const resendVerificationEmail = useCallback(async (): Promise<AuthActionResult> => {
    setAuthError(null);
    if (!auth.currentUser) {
      return { ok: false, message: t('authErrGeneric') };
    }
    try {
      await sendEmailVerification(auth.currentUser);
      return { ok: true, message: t('verificationResent') };
    } catch (error) {
      const msg = resolveAuthErr(error);
      setAuthError(msg);
      return { ok: false, message: msg };
    }
  }, [resolveAuthErr, t]);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const refreshed = auth.currentUser;
      setFirebaseUser(refreshed);
      setProfileVersion((v) => v + 1);
      if (refreshed?.emailVerified) {
        await loadCloudData(refreshed);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [loadCloudData]);

  const updateUserProfile = useCallback(
    async (displayName: string, photoURL?: string): Promise<AuthActionResult> => {
      const cleanName = displayName.trim().slice(0, 100);
      const cleanPhoto = photoURL?.trim().slice(0, 500) || '';
      if (!cleanName) {
        return { ok: false, message: t('authErrNameRequired') };
      }
      if (!auth.currentUser) {
        return { ok: false, message: t('errAuthRequired') };
      }

      try {
        await updateProfile(auth.currentUser, {
          displayName: cleanName,
          photoURL: cleanPhoto || null,
        });
        await auth.currentUser.reload();
        setFirebaseUser(auth.currentUser);
        setProfileVersion((v) => v + 1);

        if (isCloudSynced && cloudAccount) {
          const payload: Record<string, unknown> = {
            displayName: cleanName,
            updatedAt: serverTimestamp(),
          };
          if (cleanPhoto) {
            payload.photoURL = cleanPhoto;
          }
          await updateDoc(doc(db, 'users', auth.currentUser.uid), payload);
          setCloudAccount((prev) =>
            prev
              ? {
                  ...prev,
                  displayName: cleanName,
                  photoURL: cleanPhoto || prev.photoURL,
                }
              : prev
          );
        }
        return { ok: true, message: t('profileUpdated') };
      } catch (error) {
        const msg = resolveAuthErr(error);
        return { ok: false, message: msg };
      }
    },
    [isCloudSynced, cloudAccount, resolveAuthErr, t]
  );

  const changeUserPassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<AuthActionResult> => {
      if (!auth.currentUser || !auth.currentUser.email) {
        return { ok: false, message: t('authErrGeneric') };
      }
      if (newPassword.length < 6) {
        return { ok: false, message: t('authErrWeakPassword') };
      }
      try {
        const cred = EmailAuthProvider.credential(auth.currentUser.email, currentPassword);
        await reauthenticateWithCredential(auth.currentUser, cred);
        await updatePassword(auth.currentUser, newPassword);
        return { ok: true, message: t('passwordUpdated') };
      } catch (error) {
        return { ok: false, message: resolveAuthErr(error) };
      }
    },
    [resolveAuthErr, t]
  );

  const deleteUserAccount = useCallback(
    async (currentPassword?: string): Promise<AuthActionResult> => {
      const user = auth.currentUser;
      if (!user) {
        return { ok: false, message: t('errAuthRequired') };
      }

      try {
        if (isPasswordProvider) {
          if (!currentPassword || !user.email) {
            return { ok: false, message: t('authErrRecentLogin') };
          }
          const cred = EmailAuthProvider.credential(user.email, currentPassword);
          await reauthenticateWithCredential(user, cred);
        }

        if (user.emailVerified) {
          const uid = user.uid;
          const deleteSubcollection = async (
            sub: 'positions' | 'closedPositions' | 'trades' | 'watchlist'
          ) => {
            const snap = await getDocs(
              query(collection(db, 'users', uid, sub), where('uid', '==', uid), limit(100))
            );
            if (!snap.empty) {
              const batch = writeBatch(db);
              snap.docs.forEach((d) => batch.delete(d.ref));
              await batch.commit();
            }
          };

          await deleteSubcollection('positions');
          await deleteSubcollection('closedPositions');
          await deleteSubcollection('trades');
          await deleteSubcollection('watchlist');
          const userDocRef = doc(db, 'users', uid);
          const userSnap = await getDoc(userDocRef);
          if (userSnap.exists()) {
            await deleteDoc(userDocRef);
          }
        }

        try {
          await deleteUser(user);
        } catch (err) {
          const code =
            typeof err === 'object' && err !== null && 'code' in err
              ? String((err as { code?: unknown }).code || '')
              : '';
          if (code.includes('requires-recent-login') && !isPasswordProvider) {
            await reauthenticateWithPopup(user, googleProvider);
            await deleteUser(user);
          } else {
            throw err;
          }
        }

        clearCloudPortfolioState();
        return { ok: true, message: t('accountDeletedMsg') };
      } catch (error) {
        return { ok: false, message: resolveAuthErr(error) };
      }
    },
    [isPasswordProvider, resolveAuthErr, t, clearCloudPortfolioState]
  );

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    clearCloudPortfolioState();
    await signOut(auth);
  }, [clearCloudPortfolioState]);

  const unauthenticatedAccount = useMemo<UserAccount>(
    () => ({
      uid: '',
      displayName: firebaseUser?.displayName || 'Stock View 360',
      email: firebaseUser?.email || '',
      virtualBalanceInr: 0,
      realizedPnlInr: 0,
      currencyPreference: browsePrefs.currencyPreference,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
    }),
    [firebaseUser?.displayName, firebaseUser?.email, browsePrefs.currencyPreference]
  );

  const account = isCloudSynced && cloudAccount
    ? cloudAccount
    : isLocalDemoMode
      ? localDemoState.account
      : unauthenticatedAccount;
  const positions = isCloudSynced
    ? cloudPositions
    : isLocalDemoMode
      ? localDemoState.positions
      : [];
  const closedPositions = isCloudSynced
    ? cloudClosedPositions
    : isLocalDemoMode
      ? localDemoState.closedPositions
      : [];
  const trades = isCloudSynced
    ? cloudTrades
    : isLocalDemoMode
      ? localDemoState.trades
      : [];
  const watchlist = isCloudSynced ? cloudWatchlist : browsePrefs.watchlist;

  const registerAssets = useCallback((assets: MarketAsset[]) => {
    if (!assets || assets.length === 0) return;
    setExtraAssets((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const a of assets) {
        if (!a.quotePending && a.priceInr > 0) {
          const existing = next[a.assetId];
          if (
            !existing ||
            existing.priceInr !== a.priceInr ||
            existing.dataSource !== a.dataSource ||
            existing.quoteStatus !== a.quoteStatus
          ) {
            next[a.assetId] = a;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const allAssetsMap = useMemo(() => {
    const map = new Map<string, MarketAsset>();
    Object.values(extraAssets).forEach((asset) => {
      map.set(asset.assetId, asset);
    });
    (['india', 'us', 'forex', 'bitcoin', 'crypto'] as MarketId[]).forEach((m) => {
      const feed = feeds[m];
      if (m === 'india' && Array.isArray(feed?.indices)) {
        feed.indices.forEach((idx) => {
          if (!idx) return;
          const simAsset = indexToSimulatedAsset(idx);
          map.set(simAsset.assetId, simAsset);
        });
      }
      const list = Array.isArray(feed?.assets) ? feed.assets : [];
      list.forEach((asset) => {
        if (!asset || !asset.assetId) return;
        if (!asset.quotePending || !map.has(asset.assetId)) {
          map.set(asset.assetId, asset);
        }
      });
    });

    // Apply latest live WebSocket ticks on top
    Object.values(liveTicks).forEach((tick) => {
      if (!tick || !tick.assetId) return;
      const existing = map.get(tick.assetId);
      if (existing) {
        map.set(tick.assetId, {
          ...existing,
          priceNative:
            typeof tick.priceNative === 'number' && Number.isFinite(tick.priceNative) && tick.priceNative > 0
              ? tick.priceNative
              : existing.priceNative,
          priceUsd: tick.priceUsd ?? existing.priceUsd,
          priceInr:
            typeof tick.priceInr === 'number' && Number.isFinite(tick.priceInr) && tick.priceInr > 0
              ? tick.priceInr
              : existing.priceInr,
          changeValue:
            typeof tick.changeValue === 'number' && Number.isFinite(tick.changeValue)
              ? tick.changeValue
              : existing.changeValue,
          changePercent:
            typeof tick.changePercent === 'number' && Number.isFinite(tick.changePercent)
              ? tick.changePercent
              : existing.changePercent,
          dayHigh:
            typeof tick.dayHigh === 'number' && Number.isFinite(tick.dayHigh) && tick.dayHigh > 0
              ? tick.dayHigh
              : existing.dayHigh,
          dayLow:
            typeof tick.dayLow === 'number' && Number.isFinite(tick.dayLow) && tick.dayLow > 0
              ? tick.dayLow
              : existing.dayLow,
          quoteStatus: tick.quoteStatus || existing.quoteStatus,
          dataSource: tick.dataSource || existing.dataSource,
          lastUpdated: tick.lastUpdated || existing.lastUpdated,
          providerLabel: tick.providerLabel || existing.providerLabel,
          quotePending: false,
        });
      }
    });

    return map;
  }, [feeds, extraAssets, liveTicks]);

  const pendingOrders = useMemo(
    () => trades.filter((tr) => tr.status === 'PENDING'),
    [trades]
  );

  const cancelledOrders = useMemo(
    () => trades.filter((tr) => tr.status === 'CANCELLED'),
    [trades]
  );

  const reservedBuyInr = useMemo(
    () =>
      Number(
        pendingOrders
          .reduce(
            (sum, o) =>
              sum +
              (typeof o.reservedInr === 'number'
                ? o.reservedInr
                : o.side === 'BUY'
                  ? o.totalInr
                  : 0),
            0
          )
          .toFixed(2)
      ),
    [pendingOrders]
  );

  const reservedSellQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of pendingOrders) {
      if (!o.reservedInr || o.reservedInr === 0) {
        const key = sanitizeFirestoreId(o.assetId);
        map.set(key, Number(((map.get(key) || 0) + o.quantity).toFixed(8)));
      }
    }
    return map;
  }, [pendingOrders]);

  const getReservedSellQuantity = useCallback(
    (assetId: string) => reservedSellQtyMap.get(sanitizeFirestoreId(assetId)) || 0,
    [reservedSellQtyMap]
  );

  const getAvailableSellQuantity = useCallback(
    (assetId: string) => {
      const safeId = sanitizeFirestoreId(assetId);
      const pos = positions.find((p) => p.assetId === safeId);
      if (!pos) return 0;
      const reserved = reservedSellQtyMap.get(safeId) || 0;
      return Math.max(0, Number((pos.quantity - reserved).toFixed(8)));
    },
    [positions, reservedSellQtyMap]
  );

  // Instant fallback valuation while authoritative backend evaluation completes
  const localPositionValuation = useMemo(() => {
    if (!isTradingUnlocked) {
      return {
        cashBalanceInr: 0,
        reservedBuyInr: 0,
        usedMarginInr: 0,
        totalCashBalanceInr: 0,
        investedInr: 0,
        holdingsValueInr: 0,
        totalPortfolioValueInr: 0,
        unrealizedPnlInr: 0,
        realizedPnlInr: 0,
        totalPnlInr: 0,
        totalPnlPercent: 0,
        todayPnlInr: 0,
        metrics: {} as Record<string, EvaluatedPositionMetric>,
      };
    }

    const cashBalanceInr = account.virtualBalanceInr;
    const totalCashBalanceInr = Number((cashBalanceInr + reservedBuyInr).toFixed(2));
    let usedMarginInr = 0;
    let holdingsValueInr = 0;
    let unrealizedPnlInr = 0;
    let todayPnlInr = 0;
    const metrics: Record<string, EvaluatedPositionMetric> = {};

    for (const rawPos of positions) {
      const pos = normalizeClientPosition(rawPos);
      const liveAsset = allAssetsMap.get(pos.assetId);
      const currentPriceNative = liveAsset ? liveAsset.priceNative : pos.avgBuyPriceNative;
      const currentPriceInr = liveAsset ? liveAsset.priceInr : pos.avgBuyPriceInr;
      const pnlInr =
        pos.positionSide === 'LONG'
          ? (currentPriceInr - pos.avgBuyPriceInr) * pos.quantity
          : (pos.avgBuyPriceInr - currentPriceInr) * pos.quantity;
      const pnlPct = pos.usedMarginInr > 0 ? (pnlInr / pos.usedMarginInr) * 100 : 0;
      const currentValue = pos.usedMarginInr + pnlInr;

      usedMarginInr += pos.usedMarginInr;
      holdingsValueInr += currentValue;
      unrealizedPnlInr += pnlInr;

      if (liveAsset) {
        const sign = pos.positionSide === 'LONG' ? 1 : -1;
        todayPnlInr += sign * (pos.quantity * currentPriceInr) * (liveAsset.changePercent / 100);
      }

      metrics[pos.assetId] = {
        assetId: pos.assetId,
        symbol: pos.symbol,
        positionSide: pos.positionSide,
        quantity: pos.quantity,
        entryPriceNative: pos.entryPriceNative,
        entryPriceInr: pos.entryPriceInr,
        avgPriceNative: pos.avgBuyPriceNative,
        avgPriceInr: pos.avgBuyPriceInr,
        currentPriceNative,
        currentPriceInr,
        usedMarginInr: pos.usedMarginInr,
        currentValueInr: currentValue,
        unrealizedPnlInr: pnlInr,
        unrealizedPnlPercent: pnlPct,
        stopLossNative: pos.stopLossNative,
        stopLossInr: pos.stopLossInr,
        takeProfitNative: pos.takeProfitNative,
        takeProfitInr: pos.takeProfitInr,
      };
    }

    const realizedPnlInr = account.realizedPnlInr;
    const totalPortfolioValueInr = totalCashBalanceInr + holdingsValueInr;
    const totalPnlInr = totalPortfolioValueInr - INITIAL_VIRTUAL_BALANCE_INR;
    const totalPnlPercent = (totalPnlInr / INITIAL_VIRTUAL_BALANCE_INR) * 100;

    return {
      cashBalanceInr,
      reservedBuyInr,
      usedMarginInr: Number(usedMarginInr.toFixed(2)),
      totalCashBalanceInr,
      investedInr: Number(usedMarginInr.toFixed(2)),
      holdingsValueInr: Number(holdingsValueInr.toFixed(2)),
      totalPortfolioValueInr: Number(totalPortfolioValueInr.toFixed(2)),
      unrealizedPnlInr: Number(unrealizedPnlInr.toFixed(2)),
      realizedPnlInr,
      totalPnlInr: Number(totalPnlInr.toFixed(2)),
      totalPnlPercent: Number(totalPnlPercent.toFixed(2)),
      todayPnlInr: Number((todayPnlInr + realizedPnlInr).toFixed(2)),
      metrics,
    };
  }, [isTradingUnlocked, account, positions, allAssetsMap, reservedBuyInr]);

  const portfolioMetrics = useMemo(() => {
    if (backendValuation) {
      return {
        cashBalanceInr: backendValuation.availableBalanceInr,
        reservedBuyInr: backendValuation.reservedInPendingInr,
        usedMarginInr: backendValuation.usedMarginInr,
        totalCashBalanceInr: backendValuation.totalCashBalanceInr,
        investedInr: backendValuation.investedInr,
        holdingsValueInr: backendValuation.holdingsValueInr,
        totalPortfolioValueInr: backendValuation.totalPortfolioValueInr,
        unrealizedPnlInr: backendValuation.unrealizedPnlInr,
        realizedPnlInr: backendValuation.realizedPnlInr,
        totalPnlInr: backendValuation.totalPnlInr,
        totalPnlPercent: backendValuation.totalPnlPercent,
        todayPnlInr: backendValuation.todayPnlInr,
      };
    }
    return {
      cashBalanceInr: localPositionValuation.cashBalanceInr,
      reservedBuyInr: localPositionValuation.reservedBuyInr,
      usedMarginInr: localPositionValuation.usedMarginInr,
      totalCashBalanceInr: localPositionValuation.totalCashBalanceInr,
      investedInr: localPositionValuation.investedInr,
      holdingsValueInr: localPositionValuation.holdingsValueInr,
      totalPortfolioValueInr: localPositionValuation.totalPortfolioValueInr,
      unrealizedPnlInr: localPositionValuation.unrealizedPnlInr,
      realizedPnlInr: localPositionValuation.realizedPnlInr,
      totalPnlInr: localPositionValuation.totalPnlInr,
      totalPnlPercent: localPositionValuation.totalPnlPercent,
      todayPnlInr: localPositionValuation.todayPnlInr,
    };
  }, [backendValuation, localPositionValuation]);

  const positionMetrics = useMemo(
    () => backendValuation?.positionMetrics || localPositionValuation.metrics,
    [backendValuation, localPositionValuation]
  );

  const dismissTriggerNotice = useCallback(() => {
    setLastTriggerNotice(null);
  }, []);

  interface BackendMutationResponse {
    ok: boolean;
    errorCode?: string;
    message: string;
    status?: OrderStatus;
    orderId?: string;
    newBalanceInr: number;
    newRealizedPnlInr: number;
    upsertedPosition?: DemoPosition | null;
    deletedPositionAssetId?: string | null;
    closedPosition?: ClosedPosition | null;
    createdTrade?: DemoTrade | null;
    updatedTrade?: DemoTrade | null;
  }

  const mapEngineErrorMessage = useCallback(
    (res: BackendMutationResponse, fallbackAsset?: MarketAsset): string => {
      if (res.errorCode === 'ERR_AUTH_REQUIRED' || res.errorCode === 'ERR_UID_MISMATCH') {
        return t('errAuthRequired');
      }
      if (res.errorCode === 'ERR_INVALID_QTY') return t('errInvalidQty');
      if (res.errorCode === 'ERR_QUOTE_UNAVAILABLE') return t('errQuoteUnavailable');
      if (res.errorCode === 'ERR_INVALID_LIMIT') return t('errInvalidLimitPrice');
      if (res.errorCode === 'ERR_ORDER_NOT_FOUND') return t('errOrderNotFound');
      if (res.errorCode === 'ERR_CANNOT_CANCEL_NON_PENDING') return t('errCannotCancelExecuted');
      if (res.errorCode === 'ERR_SL_LONG_RANGE') return t('errSlLongRange');
      if (res.errorCode === 'ERR_TP_LONG_RANGE') return t('errTpLongRange');
      if (res.errorCode === 'ERR_SL_SHORT_RANGE') return t('errSlShortRange');
      if (res.errorCode === 'ERR_TP_SHORT_RANGE') return t('errTpShortRange');
      if (res.errorCode === 'ERR_EXCEEDS_OPEN_QTY') return t('errExceedsOpenQty');
      if (res.errorCode === 'ERR_INVALID_CLOSE_QTY') return t('errInvalidQty');
      if (res.errorCode === 'ERR_INSUFFICIENT_BALANCE' && fallbackAsset) {
        return res.message;
      }
      return res.message || t('errQuoteUnavailable');
    },
    [t]
  );

  const commitBackendMutation = useCallback(
    async (mut: BackendMutationResponse, existedBefore?: boolean) => {
      if (!isTradingUnlocked) {
        throw new Error(t('errAuthRequired'));
      }
      const nowIso = new Date().toISOString();

      if (isLocalDemoMode || !isCloudSynced || !firebaseUser || !firebaseUser.emailVerified) {
        setLocalDemoState((prev) => {
          let nextPositions = prev.positions.slice();
          if (mut.deletedPositionAssetId) {
            const delId = sanitizeFirestoreId(mut.deletedPositionAssetId);
            nextPositions = nextPositions.filter((p) => p.assetId !== delId);
          } else if (mut.upsertedPosition) {
            const up = normalizeClientPosition(mut.upsertedPosition);
            const exists = nextPositions.some((p) => p.assetId === up.assetId);
            nextPositions = exists
              ? nextPositions.map((p) => (p.assetId === up.assetId ? up : p))
              : [up, ...nextPositions];
          }

          let nextClosed = prev.closedPositions;
          if (mut.closedPosition) {
            nextClosed = [mut.closedPosition, ...prev.closedPositions].slice(0, 200);
          }

          let nextTrades = prev.trades;
          if (mut.createdTrade) {
            nextTrades = [mut.createdTrade, ...prev.trades].slice(0, 150);
          }
          if (mut.updatedTrade) {
            nextTrades = nextTrades.map((tr) =>
              tr.id === mut.updatedTrade!.id ? mut.updatedTrade! : tr
            );
          }

          const next: LocalDemoWalletState = {
            ...prev,
            enabled: true,
            account: {
              ...prev.account,
              virtualBalanceInr: mut.newBalanceInr,
              realizedPnlInr: mut.newRealizedPnlInr,
              updatedAt: nowIso,
            },
            positions: nextPositions,
            closedPositions: nextClosed,
            trades: nextTrades,
          };
          saveLocalDemoState(next);
          return next;
        });
        return;
      }

      {
        const uid = firebaseUser.uid;
        const batch = writeBatch(db);
        const userRef = doc(db, 'users', uid);

        if (
          mut.newBalanceInr !== account.virtualBalanceInr ||
          mut.newRealizedPnlInr !== account.realizedPnlInr
        ) {
          batch.update(userRef, {
            virtualBalanceInr: mut.newBalanceInr,
            realizedPnlInr: mut.newRealizedPnlInr,
            updatedAt: serverTimestamp(),
          });
        }

        if (mut.deletedPositionAssetId) {
          batch.delete(doc(db, 'users', uid, 'positions', sanitizeFirestoreId(mut.deletedPositionAssetId)));
        } else if (mut.upsertedPosition) {
          const pos = mut.upsertedPosition;
          const posId = sanitizeFirestoreId(pos.assetId);
          const posRef = doc(db, 'users', uid, 'positions', posId);
          const hasExisting =
            existedBefore !== undefined
              ? existedBefore
              : positions.some((p) => p.assetId === posId);

          if (hasExisting) {
            const updatePayload: Record<string, unknown> = {
              positionSide: pos.positionSide,
              quantity: pos.quantity,
              entryPriceInr: pos.entryPriceInr,
              entryPriceNative: pos.entryPriceNative,
              avgBuyPriceInr: pos.avgBuyPriceInr,
              avgBuyPriceNative: pos.avgBuyPriceNative,
              investedInr: pos.investedInr,
              usedMarginInr: pos.usedMarginInr,
              stopLossNative:
                typeof pos.stopLossNative === 'number' ? pos.stopLossNative : deleteField(),
              stopLossInr: typeof pos.stopLossInr === 'number' ? pos.stopLossInr : deleteField(),
              takeProfitNative:
                typeof pos.takeProfitNative === 'number' ? pos.takeProfitNative : deleteField(),
              takeProfitInr: typeof pos.takeProfitInr === 'number' ? pos.takeProfitInr : deleteField(),
              updatedAt: serverTimestamp(),
            };
            batch.update(posRef, updatePayload);
          } else {
            const createPayload: Record<string, unknown> = {
              uid,
              assetId: posId,
              symbol: pos.symbol,
              name: pos.name,
              market: pos.market,
              exchange: pos.exchange,
              nativeCurrency: pos.nativeCurrency,
              positionSide: pos.positionSide,
              quantity: pos.quantity,
              entryPriceInr: pos.entryPriceInr,
              entryPriceNative: pos.entryPriceNative,
              avgBuyPriceInr: pos.avgBuyPriceInr,
              avgBuyPriceNative: pos.avgBuyPriceNative,
              investedInr: pos.investedInr,
              usedMarginInr: pos.usedMarginInr,
              openedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (typeof pos.stopLossNative === 'number') {
              createPayload.stopLossNative = pos.stopLossNative;
            }
            if (typeof pos.stopLossInr === 'number') {
              createPayload.stopLossInr = pos.stopLossInr;
            }
            if (typeof pos.takeProfitNative === 'number') {
              createPayload.takeProfitNative = pos.takeProfitNative;
            }
            if (typeof pos.takeProfitInr === 'number') {
              createPayload.takeProfitInr = pos.takeProfitInr;
            }
            batch.set(posRef, createPayload);
          }
        }

        if (mut.closedPosition) {
          const cp = mut.closedPosition;
          const openedDate = new Date(cp.openedAt);
          const safeOpenedTs = Number.isNaN(openedDate.getTime())
            ? Timestamp.now()
            : Timestamp.fromDate(openedDate);

          batch.set(doc(db, 'users', uid, 'closedPositions', cp.id), {
            uid,
            assetId: cp.assetId,
            symbol: cp.symbol,
            name: cp.name,
            market: cp.market,
            exchange: cp.exchange,
            nativeCurrency: cp.nativeCurrency,
            positionSide: cp.positionSide,
            quantity: cp.quantity,
            entryPriceNative: cp.entryPriceNative,
            entryPriceInr: cp.entryPriceInr,
            avgEntryPriceNative: cp.avgEntryPriceNative,
            avgEntryPriceInr: cp.avgEntryPriceInr,
            exitPriceNative: cp.exitPriceNative,
            exitPriceInr: cp.exitPriceInr,
            usedMarginInr: cp.usedMarginInr,
            realizedPnlInr: cp.realizedPnlInr,
            realizedPnlPercent: cp.realizedPnlPercent,
            closeReason: cp.closeReason,
            openedAt: safeOpenedTs,
            closedAt: serverTimestamp(),
          });
        }

        if (mut.createdTrade) {
          const tr = mut.createdTrade;
          const tradePayload: Record<string, unknown> = {
            uid,
            assetId: tr.assetId,
            symbol: tr.symbol,
            name: tr.name,
            market: tr.market,
            exchange: tr.exchange,
            side: tr.side,
            orderType: tr.orderType,
            status: tr.status,
            quantity: tr.quantity,
            priceNative: tr.priceNative,
            priceInr: tr.priceInr,
            totalInr: tr.totalInr,
            realizedPnlInr: tr.realizedPnlInr,
            dataSource: tr.dataSource,
            createdAt: serverTimestamp(),
            executedAt: serverTimestamp(),
          };
          if (tr.positionSide) tradePayload.positionSide = tr.positionSide;
          if (tr.tradeAction) tradePayload.tradeAction = tr.tradeAction;
          if (typeof tr.limitPriceNative === 'number') tradePayload.limitPriceNative = tr.limitPriceNative;
          if (typeof tr.limitPriceInr === 'number') tradePayload.limitPriceInr = tr.limitPriceInr;
          if (typeof tr.stopLossNative === 'number') tradePayload.stopLossNative = tr.stopLossNative;
          if (typeof tr.stopLossInr === 'number') tradePayload.stopLossInr = tr.stopLossInr;
          if (typeof tr.takeProfitNative === 'number') tradePayload.takeProfitNative = tr.takeProfitNative;
          if (typeof tr.takeProfitInr === 'number') tradePayload.takeProfitInr = tr.takeProfitInr;
          if (typeof tr.reservedInr === 'number') tradePayload.reservedInr = tr.reservedInr;
          if (tr.rejectionReason) tradePayload.rejectionReason = tr.rejectionReason.slice(0, 240);
          batch.set(doc(db, 'users', uid, 'trades', tr.id), tradePayload);
        }

        if (mut.updatedTrade) {
          const ut = mut.updatedTrade;
          batch.update(doc(db, 'users', uid, 'trades', ut.id), {
            status: ut.status,
            reservedInr: typeof ut.reservedInr === 'number' ? ut.reservedInr : 0,
            cancelledAt: serverTimestamp(),
          });
        }

        try {
          await batch.commit();
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
        }

        setCloudAccount((prev) =>
          prev
            ? {
                ...prev,
                virtualBalanceInr: mut.newBalanceInr,
                realizedPnlInr: mut.newRealizedPnlInr,
                updatedAt: nowIso,
              }
            : prev
        );
        if (mut.deletedPositionAssetId) {
          const delId = sanitizeFirestoreId(mut.deletedPositionAssetId);
          setCloudPositions((prev) => prev.filter((p) => p.assetId !== delId));
        } else if (mut.upsertedPosition) {
          const up = normalizeClientPosition(mut.upsertedPosition);
          setCloudPositions((prev) => {
            const exists = prev.some((p) => p.assetId === up.assetId);
            return exists ? prev.map((p) => (p.assetId === up.assetId ? up : p)) : [up, ...prev];
          });
        }
        if (mut.closedPosition) {
          setCloudClosedPositions((prev) => [mut.closedPosition!, ...prev].slice(0, 200));
        }
        if (mut.createdTrade) {
          setCloudTrades((prev) => [mut.createdTrade!, ...prev]);
        }
        if (mut.updatedTrade) {
          setCloudTrades((prev) =>
            prev.map((tr) => (tr.id === mut.updatedTrade!.id ? mut.updatedTrade! : tr))
          );
        }
      }
    },
    [
      isTradingUnlocked,
      isLocalDemoMode,
      isCloudSynced,
      firebaseUser,
      account.virtualBalanceInr,
      account.realizedPnlInr,
      positions,
      t,
    ]
  );

  const executeDemoOrder = useCallback(
    async (
      rawAsset: MarketAsset,
      side: 'BUY' | 'SELL',
      rawQty: number,
      options?: {
        orderType?: OrderType;
        limitPriceNative?: number;
        stopLossNative?: number | null;
        takeProfitNative?: number | null;
      }
    ): Promise<OrderResult> => {
      if (!isTradingUnlocked) {
        return {
          ok: false,
          status: 'REJECTED',
          message:
            firebaseUser && !firebaseUser.emailVerified
              ? t('verifyRequiredTradeDesc', { email: firebaseUser.email || '' })
              : t('errAuthRequired'),
        };
      }

      const safeAssetId = sanitizeFirestoreId(rawAsset.assetId);
      const latest = allAssetsMap.get(safeAssetId);
      const asset =
        latest && !latest.quotePending && latest.priceInr > 0
          ? latest
          : rawAsset;

      const orderType: OrderType = options?.orderType === 'LIMIT' ? 'LIMIT' : 'MARKET';
      const quantity = Number(rawQty);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return { ok: false, message: t('errInvalidQty') };
      }
      if (!Number.isFinite(asset.priceInr) || asset.priceInr <= 0 || asset.quotePending) {
        return { ok: false, message: t('errQuoteUnavailable') };
      }

      const orderPayload = {
        uid: account.uid || 'local-demo-wallet',
        virtualBalanceInr: account.virtualBalanceInr,
        realizedPnlInr: account.realizedPnlInr,
        positions,
        pendingOrders,
        quote: {
          assetId: safeAssetId,
          symbol: asset.symbol,
          name: asset.name,
          market: asset.market,
          exchange: asset.exchange,
          nativeCurrency: asset.nativeCurrency,
          priceNative: asset.priceNative,
          priceInr: asset.priceInr,
          changePercent: asset.changePercent,
          dataSource: asset.dataSource,
        },
        side,
        quantity,
        orderType,
        limitPriceNative: options?.limitPriceNative,
        stopLossNative: options?.stopLossNative,
        takeProfitNative: options?.takeProfitNative,
      };

      try {
        let result: BackendMutationResponse | null = null;
        let responseOk = true;
        if (hasConfiguredBackend()) {
          try {
            const response = await fetch(apiUrl('/api/demo/orders/execute'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(orderPayload),
            });
            const parsed = await safeReadJson<BackendMutationResponse>(response);
            if (parsed && typeof parsed.ok === 'boolean') {
              result = parsed;
              responseOk = response.ok;
            }
          } catch {
            result = null;
          }
        }

        if (!result) {
          result = calculateExecuteDemoOrder(orderPayload);
          responseOk = result.ok;
        }

        if (result.createdTrade || result.upsertedPosition || result.deletedPositionAssetId || result.closedPosition) {
          await commitBackendMutation(result, positions.some((p) => p.assetId === safeAssetId));
        }

        if (!responseOk || !result.ok) {
          return {
            ok: false,
            status: result.status || 'REJECTED',
            orderId: result.orderId,
            message: mapEngineErrorMessage(result, asset),
          };
        }

        if (result.status === 'PENDING') {
          return {
            ok: true,
            status: 'PENDING',
            orderId: result.orderId,
            message: t('pendingOrderSuccessMsg', {
              side: side === 'BUY' ? t('demoBuy') : t('demoSell'),
              qty: quantity,
              symbol: asset.symbol,
              price: formatInr(result.createdTrade?.priceInr || asset.priceInr),
            }),
          };
        }

        return {
          ok: true,
          status: 'EXECUTED',
          orderId: result.orderId,
          message: t('orderSuccessMsg', {
            side: side === 'BUY' ? t('demoBuy') : t('demoSell'),
            qty: quantity,
            symbol: asset.symbol,
            price: formatInr(result.createdTrade?.priceInr || asset.priceInr),
          }),
        };
      } catch (err) {
        return {
          ok: false,
          status: 'REJECTED',
          message: err instanceof Error ? err.message : t('errQuoteUnavailable'),
        };
      }
    },
    [
      isTradingUnlocked,
      firebaseUser,
      account.uid,
      account.virtualBalanceInr,
      account.realizedPnlInr,
      positions,
      pendingOrders,
      allAssetsMap,
      commitBackendMutation,
      mapEngineErrorMessage,
      t,
    ]
  );

  const closePosition = useCallback(
    async (
      assetId: string,
      closeQuantity?: number,
      reason?: ClosePositionReason
    ): Promise<OrderResult> => {
      if (!isTradingUnlocked) {
        return { ok: false, message: t('errAuthRequired') };
      }
      const safeAssetId = sanitizeFirestoreId(assetId);
      const pos = positions.find((p) => p.assetId === safeAssetId);
      if (!pos) {
        return { ok: false, message: t('errOrderNotFound') };
      }

      const live = allAssetsMap.get(safeAssetId);
      const exitPriceNative = live && !live.quotePending && live.priceNative > 0 ? live.priceNative : pos.avgBuyPriceNative;
      const exitPriceInr = live && !live.quotePending && live.priceInr > 0 ? live.priceInr : pos.avgBuyPriceInr;
      const uid = account.uid || 'local-demo-wallet';

      try {
        let result: BackendMutationResponse | null = null;
        let responseOk = true;
        if (hasConfiguredBackend()) {
          try {
            const response = await fetch(apiUrl('/api/demo/positions/close'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                uid,
                virtualBalanceInr: account.virtualBalanceInr,
                realizedPnlInr: account.realizedPnlInr,
                position: pos,
                quote: {
                  assetId: safeAssetId,
                  symbol: pos.symbol,
                  name: pos.name,
                  market: pos.market,
                  exchange: pos.exchange,
                  nativeCurrency: pos.nativeCurrency,
                  priceNative: exitPriceNative,
                  priceInr: exitPriceInr,
                  dataSource: live?.dataSource || 'demo',
                },
                closeQuantity,
                reason,
              }),
            });
            const parsed = await safeReadJson<BackendMutationResponse>(response);
            if (parsed && typeof parsed.ok === 'boolean') {
              result = parsed;
              responseOk = response.ok;
            }
          } catch {
            result = null;
          }
        }

        if (!result) {
          result = calculateClosePosition({
            uid,
            virtualBalanceInr: account.virtualBalanceInr,
            realizedPnlInr: account.realizedPnlInr,
            position: pos,
            exitPriceNative,
            exitPriceInr,
            closeQuantity,
            reason,
            dataSource: live?.dataSource || 'demo',
          });
          responseOk = result.ok;
        }

        if (!result || !responseOk || !result.ok) {
          return {
            ok: false,
            status: 'REJECTED',
            message: result ? mapEngineErrorMessage(result) : t('errQuoteUnavailable'),
          };
        }

        await commitBackendMutation(result, true);
        const closedPnl = result.closedPosition?.realizedPnlInr ?? 0;
        const closedQty = result.closedPosition?.quantity ?? closeQuantity ?? pos.quantity;
        const isFull = Boolean(result.deletedPositionAssetId);

        return {
          ok: true,
          status: 'EXECUTED',
          orderId: result.orderId,
          message: isFull
            ? t('positionClosedToast', {
                side: pos.positionSide,
                qty: closedQty,
                symbol: pos.symbol,
                pnl: formatInr(closedPnl),
              })
            : t('positionPartialClosedToast', {
                qty: closedQty,
                symbol: pos.symbol,
                pnl: formatInr(closedPnl),
              }),
        };
      } catch (err) {
        return {
          ok: false,
          status: 'REJECTED',
          message: err instanceof Error ? err.message : t('errQuoteUnavailable'),
        };
      }
    },
    [
      isTradingUnlocked,
      account.uid,
      positions,
      allAssetsMap,
      account.virtualBalanceInr,
      account.realizedPnlInr,
      commitBackendMutation,
      mapEngineErrorMessage,
      t,
    ]
  );

  const updatePositionSlTp = useCallback(
    async (
      assetId: string,
      stopLossNative?: number | null,
      takeProfitNative?: number | null
    ): Promise<OrderResult> => {
      if (!isTradingUnlocked) {
        return { ok: false, message: t('errAuthRequired') };
      }
      const safeAssetId = sanitizeFirestoreId(assetId);
      const pos = positions.find((p) => p.assetId === safeAssetId);
      if (!pos) {
        return { ok: false, message: t('errOrderNotFound') };
      }

      const live = allAssetsMap.get(safeAssetId);
      const currNative = live && !live.quotePending && live.priceNative > 0 ? live.priceNative : pos.avgBuyPriceNative;
      const currInr = live && !live.quotePending && live.priceInr > 0 ? live.priceInr : pos.avgBuyPriceInr;
      const uid = account.uid || 'local-demo-wallet';

      try {
        let res: {
          ok: boolean;
          errorCode?: string;
          message: string;
          updatedPosition?: DemoPosition;
        } | null = null;
        let responseOk = true;
        if (hasConfiguredBackend()) {
          try {
            const response = await fetch(apiUrl('/api/demo/positions/sl-tp'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                uid,
                position: pos,
                quote: {
                  assetId: safeAssetId,
                  symbol: pos.symbol,
                  name: pos.name,
                  market: pos.market,
                  exchange: pos.exchange,
                  nativeCurrency: pos.nativeCurrency,
                  priceNative: currNative,
                  priceInr: currInr,
                  dataSource: live?.dataSource || 'demo',
                },
                stopLossNative,
                takeProfitNative,
              }),
            });
            const parsed = await safeReadJson<{
              ok: boolean;
              errorCode?: string;
              message: string;
              updatedPosition?: DemoPosition;
            }>(response);
            if (parsed && typeof parsed.ok === 'boolean') {
              res = parsed;
              responseOk = response.ok;
            }
          } catch {
            res = null;
          }
        }

        if (!res) {
          res = calculateUpdatePositionSlTp({
            position: pos,
            currentPriceNative: currNative,
            currentPriceInr: currInr,
            stopLossNative,
            takeProfitNative,
          });
          responseOk = res.ok;
        }

        if (!res || !responseOk || !res.ok || !res.updatedPosition) {
          return {
            ok: false,
            message: res
              ? mapEngineErrorMessage(res as unknown as BackendMutationResponse)
              : t('errQuoteUnavailable'),
          };
        }

        await commitBackendMutation(
          {
            ok: true,
            message: res.message,
            newBalanceInr: account.virtualBalanceInr,
            newRealizedPnlInr: account.realizedPnlInr,
            upsertedPosition: res.updatedPosition,
          },
          true
        );

        return {
          ok: true,
          message: t('slTpSavedToast', { symbol: pos.symbol }),
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : t('errQuoteUnavailable'),
        };
      }
    },
    [
      isTradingUnlocked,
      account.uid,
      positions,
      allAssetsMap,
      account.virtualBalanceInr,
      account.realizedPnlInr,
      commitBackendMutation,
      mapEngineErrorMessage,
      t,
    ]
  );

  const cancelPendingOrder = useCallback(
    async (orderId: string): Promise<OrderResult> => {
      if (!isTradingUnlocked) {
        return { ok: false, message: t('errAuthRequired') };
      }
      const target = trades.find((tr) => tr.id === orderId);
      if (!target) {
        return { ok: false, message: t('errOrderNotFound') };
      }
      if (target.status !== 'PENDING') {
        return { ok: false, message: t('errCannotCancelExecuted') };
      }
      const uid = account.uid || 'local-demo-wallet';

      try {
        let result: BackendMutationResponse | null = null;
        let responseOk = true;
        if (hasConfiguredBackend()) {
          try {
            const response = await fetch(apiUrl('/api/demo/orders/cancel'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                uid,
                virtualBalanceInr: account.virtualBalanceInr,
                realizedPnlInr: account.realizedPnlInr,
                order: target,
              }),
            });
            const parsed = await safeReadJson<BackendMutationResponse>(response);
            if (parsed && typeof parsed.ok === 'boolean') {
              result = parsed;
              responseOk = response.ok;
            }
          } catch {
            result = null;
          }
        }

        if (!result) {
          result = calculateCancelPendingOrder({
            virtualBalanceInr: account.virtualBalanceInr,
            realizedPnlInr: account.realizedPnlInr,
            order: target,
          });
          responseOk = result.ok;
        }

        if (!result || !responseOk || !result.ok) {
          return {
            ok: false,
            message: result ? mapEngineErrorMessage(result) : t('errOrderNotFound'),
          };
        }

        await commitBackendMutation(result);

        const releaseAmount = Number((result.newBalanceInr - account.virtualBalanceInr).toFixed(2));
        const details =
          releaseAmount > 0
            ? t('releasedFundsMsg', { amount: formatInr(releaseAmount) })
            : t('restoredQtyMsg', { qty: target.quantity, symbol: target.symbol });

        return {
          ok: true,
          status: 'CANCELLED',
          orderId,
          message: t('orderCancelledToast', { details }),
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : t('errOrderNotFound'),
        };
      }
    },
    [
      isTradingUnlocked,
      account.uid,
      trades,
      account.virtualBalanceInr,
      account.realizedPnlInr,
      commitBackendMutation,
      mapEngineErrorMessage,
      t,
    ]
  );

  // Authoritative Backend Valuation & Automatic SL/TP Evaluation (with client positionEngine fallback)
  useEffect(() => {
    if (!isTradingUnlocked || (positions.length === 0 && pendingOrders.length === 0)) {
      setBackendValuation(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      const quotesByAssetId: Record<string, { priceNative: number; priceInr: number; changePercent: number }> = {};
      for (const pos of positions) {
        const live = allAssetsMap.get(pos.assetId);
        if (live && !live.quotePending && live.priceInr > 0 && live.priceNative > 0) {
          quotesByAssetId[pos.assetId] = {
            priceNative: live.priceNative,
            priceInr: live.priceInr,
            changePercent: Number.isFinite(live.changePercent) ? live.changePercent : 0,
          };
        }
      }

      let val: BackendPortfolioValuation | null = null;
      if (hasConfiguredBackend()) {
        try {
          const res = await fetch(apiUrl('/api/demo/positions/evaluate'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              uid: account.uid || 'local-demo-wallet',
              virtualBalanceInr: account.virtualBalanceInr,
              realizedPnlInr: account.realizedPnlInr,
              positions,
              pendingOrders,
              quotesByAssetId,
            }),
          });
          if (res.ok) {
            const parsed = await safeReadJson<BackendPortfolioValuation>(res);
            if (parsed && typeof parsed.totalPortfolioValueInr === 'number') {
              val = parsed;
            }
          }
        } catch {
          val = null;
        }
      }

      if (!val) {
        val = evaluatePortfolioAndPositions({
          virtualBalanceInr: account.virtualBalanceInr,
          realizedPnlInr: account.realizedPnlInr,
          positions,
          pendingOrders,
          quotesByAssetId,
        });
      }

      if (cancelled) return;
      setBackendValuation(val);

      if (Array.isArray(val.triggeredCloses) && val.triggeredCloses.length > 0) {
        for (const trig of val.triggeredCloses) {
          if (triggerInFlightRef.current.has(trig.assetId)) continue;
          triggerInFlightRef.current.add(trig.assetId);
          void closePosition(trig.assetId, undefined, trig.reason)
            .then((closeRes) => {
              if (closeRes.ok) {
                setLastTriggerNotice({
                  ok: true,
                  message: `${trig.reason === 'STOP_LOSS' ? t('stopLossLabel') : t('takeProfitLabel')}: ${closeRes.message}`,
                });
              }
            })
            .finally(() => {
              triggerInFlightRef.current.delete(trig.assetId);
            });
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isTradingUnlocked,
    account.uid,
    positions,
    pendingOrders,
    allAssetsMap,
    account.virtualBalanceInr,
    account.realizedPnlInr,
    closePosition,
    t,
  ]);

  const toggleWatchlist = useCallback(
    async (asset: MarketAsset) => {
      const safeAssetId = sanitizeFirestoreId(asset.assetId);
      const exists = watchlist.some((w) => w.assetId === safeAssetId);

      if (isCloudSynced && firebaseUser) {
        const uid = firebaseUser.uid;
        const itemPath = `users/${uid}/watchlist/${safeAssetId}`;
        const itemRef = doc(db, 'users', uid, 'watchlist', safeAssetId);
        try {
          if (exists) {
            await deleteDoc(itemRef);
            setCloudWatchlist((prev) => prev.filter((w) => w.assetId !== safeAssetId));
          } else {
            await setDoc(itemRef, {
              uid,
              assetId: safeAssetId,
              symbol: asset.symbol.slice(0, 30),
              name: asset.name.slice(0, 120),
              market: asset.market,
              addedAt: serverTimestamp(),
            });
            setCloudWatchlist((prev) => [
              {
                id: safeAssetId,
                uid,
                assetId: safeAssetId,
                symbol: asset.symbol.slice(0, 30),
                name: asset.name.slice(0, 120),
                market: asset.market,
                addedAt: new Date().toISOString(),
              },
              ...prev,
            ]);
          }
        } catch (error) {
          handleFirestoreError(error, exists ? OperationType.DELETE : OperationType.CREATE, itemPath);
        }
      } else {
        setBrowsePrefs((prev) => {
          const nextWatchlist = exists
            ? prev.watchlist.filter((w) => w.assetId !== safeAssetId)
            : [
                {
                  id: safeAssetId,
                  uid: 'browse',
                  assetId: safeAssetId,
                  symbol: asset.symbol.slice(0, 30),
                  name: asset.name.slice(0, 120),
                  market: asset.market,
                  addedAt: new Date().toISOString(),
                },
                ...prev.watchlist,
              ];
          const next: BrowsePreferencesState = { ...prev, watchlist: nextWatchlist };
          saveBrowsePrefs(next);
          return next;
        });
      }
    },
    [watchlist, isCloudSynced, firebaseUser]
  );

  const isInWatchlist = useCallback(
    (assetId: string) => watchlist.some((w) => w.assetId === sanitizeFirestoreId(assetId)),
    [watchlist]
  );

  const setCurrencyPreference = useCallback(
    async (pref: 'INR' | 'USD') => {
      if (isCloudSynced && firebaseUser && cloudAccount) {
        const uid = firebaseUser.uid;
        try {
          await updateDoc(doc(db, 'users', uid), {
            currencyPreference: pref,
            displayName: cloudAccount.displayName,
            updatedAt: serverTimestamp(),
          });
          setCloudAccount((prev) => (prev ? { ...prev, currencyPreference: pref } : prev));
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
        }
      } else {
        if (isLocalDemoMode) {
          setLocalDemoState((prev) => {
            const next: LocalDemoWalletState = {
              ...prev,
              account: { ...prev.account, currencyPreference: pref, updatedAt: new Date().toISOString() },
            };
            saveLocalDemoState(next);
            return next;
          });
        }
        setBrowsePrefs((prev) => {
          const next: BrowsePreferencesState = {
            ...prev,
            currencyPreference: pref,
          };
          saveBrowsePrefs(next);
          return next;
        });
      }
    },
    [isCloudSynced, isLocalDemoMode, firebaseUser, cloudAccount]
  );

  const setAppLanguage = useCallback(
    async (code: LanguageCode) => {
      setLanguage(code);
      if (isCloudSynced && firebaseUser) {
        try {
          await updateDoc(doc(db, 'users', firebaseUser.uid), {
            languagePreference: code,
            updatedAt: serverTimestamp(),
          });
          setCloudAccount((prev) => (prev ? { ...prev, languagePreference: code } : prev));
        } catch {
          // Language already saved locally in LanguageContext
        }
      }
    },
    [setLanguage, isCloudSynced, firebaseUser]
  );

  const resetDemoAccount = useCallback(async () => {
    if (isLocalDemoMode) {
      setLocalDemoState((prev) => {
        const fresh = createInitialLocalDemoState();
        const next: LocalDemoWalletState = {
          ...fresh,
          enabled: true,
          account: {
            ...fresh.account,
            currencyPreference: prev.account.currencyPreference,
          },
        };
        saveLocalDemoState(next);
        return next;
      });
      setBackendValuation(null);
      return;
    }

    if (!isCloudSynced || !firebaseUser) {
      return;
    }
    const uid = firebaseUser.uid;
    try {
      const batch = writeBatch(db);
      const posSnap = await getDocs(
        query(collection(db, 'users', uid, 'positions'), where('uid', '==', uid), limit(100))
      );
      posSnap.docs.forEach((d) => batch.delete(d.ref));

      const closedSnap = await getDocs(
        query(collection(db, 'users', uid, 'closedPositions'), where('uid', '==', uid), limit(150))
      );
      closedSnap.docs.forEach((d) => batch.delete(d.ref));

      const tradeSnap = await getDocs(
        query(collection(db, 'users', uid, 'trades'), where('uid', '==', uid), limit(150))
      );
      tradeSnap.docs.forEach((d) => batch.delete(d.ref));

      batch.update(doc(db, 'users', uid), {
        virtualBalanceInr: INITIAL_VIRTUAL_BALANCE_INR,
        realizedPnlInr: 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setCloudPositions([]);
      setCloudClosedPositions([]);
      setCloudTrades([]);
      setBackendValuation(null);
      setCloudAccount((prev) =>
        prev
          ? {
              ...prev,
              virtualBalanceInr: INITIAL_VIRTUAL_BALANCE_INR,
              realizedPnlInr: 0,
            }
          : prev
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }
  }, [isLocalDemoMode, isCloudSynced, firebaseUser]);

  const value: TradingContextValue = {
    authReady,
    firebaseUser,
    authError,
    isCloudSynced,
    isLocalDemoMode,
    isTradingUnlocked,
    isSyncingCloud,
    isPasswordProvider,
    activateLocalDemoMode,
    exitLocalDemoMode,
    account,
    positions,
    closedPositions,
    trades,
    pendingOrders,
    cancelledOrders,
    watchlist,
    overview,
    feeds,
    wsConnected,
    loadingMarkets,
    marketErrors,
    allAssetsMap,
    reservedBuyInr,
    getReservedSellQuantity,
    getAvailableSellQuantity,
    positionMetrics,
    lastTriggerNotice,
    dismissTriggerNotice,
    portfolioMetrics,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshVerificationStatus,
    updateUserProfile,
    changeUserPassword,
    deleteUserAccount,
    signOutUser,
    refreshOverview,
    refreshMarket,
    executeDemoOrder,
    closePosition,
    updatePositionSlTp,
    cancelPendingOrder,
    toggleWatchlist,
    isInWatchlist,
    setCurrencyPreference,
    setAppLanguage,
    resetDemoAccount,
    registerAssets,
  };

  return <TradingContext.Provider value={value}>{children}</TradingContext.Provider>;
};

export function useTrading(): TradingContextValue {
  const ctx = useContext(TradingContext);
  if (!ctx) {
    throw new Error('useTrading must be used inside TradingProvider');
  }
  return ctx;
}

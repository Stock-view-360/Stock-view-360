import type {
  AdMobBannerPosition,
  AdMobBannerSize,
  AdMobBridgeType,
  AdMobConfig,
  AdMobInterstitialResult,
  AdMobNativeEventDetail,
  AdMobPlacement,
  AdMobReadiness,
  AdMobRewardResult,
  AndroidWebViewAdMobBridge,
  CapacitorAdMobPluginLike,
} from '../types/admob.ts';

const ADMOB_APP_ID_REGEX = /^ca-app-pub-\d{16}~\d{10}$/;
const ADMOB_UNIT_ID_REGEX = /^ca-app-pub-\d{16}\/\d{10}$/;

const INTERSTITIAL_INITIAL_GRACE_MS = 45_000;
const INTERSTITIAL_COOLDOWN_MS = 120_000;
const INTERSTITIAL_MAX_PER_SESSION = 4;
const AD_FREE_STORAGE_KEY = 'sv360_ad_free_until_v1';
const AD_FREE_DURATION_MS = 24 * 60 * 60 * 1000;

export function isValidAdMobAppId(value: string | undefined | null): boolean {
  if (!value || typeof value !== 'string') return false;
  return ADMOB_APP_ID_REGEX.test(value.trim());
}

export function isValidAdMobUnitId(value: string | undefined | null): boolean {
  if (!value || typeof value !== 'string') return false;
  return ADMOB_UNIT_ID_REGEX.test(value.trim());
}

function readRuntimeEnvString(key: string): string {
  try {
    const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
    const val = meta?.env?.[key];
    return typeof val === 'string' ? val.trim() : '';
  } catch {
    return '';
  }
}

export function resolveAdMobConfig(): AdMobConfig {
  const runtimeOverride =
    typeof window !== 'undefined' && window.__STOCKVIEW_ADMOB_CONFIG__
      ? window.__STOCKVIEW_ADMOB_CONFIG__
      : undefined;

  const appId = (runtimeOverride?.appId ?? readRuntimeEnvString('VITE_ADMOB_APP_ID')).trim();
  const bannerAdUnitId = (
    runtimeOverride?.bannerAdUnitId ?? readRuntimeEnvString('VITE_ADMOB_BANNER_AD_UNIT_ID')
  ).trim();
  const interstitialAdUnitId = (
    runtimeOverride?.interstitialAdUnitId ??
    readRuntimeEnvString('VITE_ADMOB_INTERSTITIAL_AD_UNIT_ID')
  ).trim();
  const rewardedAdUnitId = (
    runtimeOverride?.rewardedAdUnitId ?? readRuntimeEnvString('VITE_ADMOB_REWARDED_AD_UNIT_ID')
  ).trim();

  return {
    appId,
    bannerAdUnitId,
    interstitialAdUnitId,
    rewardedAdUnitId,
    npa: runtimeOverride?.npa ?? false,
    tagForUnderAgeOfConsent: runtimeOverride?.tagForUnderAgeOfConsent ?? false,
  };
}

export function detectAdMobBridge(): {
  bridge: AdMobBridgeType;
  capacitorPlugin?: CapacitorAdMobPluginLike;
  androidBridge?: AndroidWebViewAdMobBridge;
} {
  if (typeof window === 'undefined') {
    return { bridge: 'none' };
  }

  const capAdMob = window.Capacitor?.Plugins?.AdMob;
  if (capAdMob && typeof capAdMob.showBanner === 'function') {
    return { bridge: 'capacitor', capacitorPlugin: capAdMob };
  }

  const androidBridge = window.StockViewAdMob || window.AndroidAdMob;
  if (
    androidBridge &&
    (typeof androidBridge.showBanner === 'function' ||
      typeof androidBridge.showInterstitial === 'function' ||
      typeof androidBridge.showRewarded === 'function')
  ) {
    return { bridge: 'android-webview', androidBridge };
  }

  return { bridge: 'none' };
}

function loadStoredAdFreeUntil(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AD_FREE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= Date.now()) {
      window.localStorage.removeItem(AD_FREE_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function persistAdFreeUntil(until: number | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (until && until > Date.now()) {
      window.localStorage.setItem(AD_FREE_STORAGE_KEY, String(until));
    } else {
      window.localStorage.removeItem(AD_FREE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

type Listener = (state: AdMobReadiness) => void;

class AdMobManager {
  private readonly sessionStartedAt = Date.now();
  private initialized = false;
  private bannerActive = false;
  private bannerShowing = false;
  private interstitialLoaded = false;
  private rewardedLoaded = false;
  private interstitialShownCount = 0;
  private lastInterstitialShownAt = 0;
  private rewardedInFlight = false;
  private adFreeUntil: number | null = loadStoredAdFreeUntil();
  private listeners = new Set<Listener>();
  private nativeListenersAttached = false;
  private pendingRewardResolver: ((result: AdMobRewardResult) => void) | null = null;
  private pendingInterstitialResolver: ((shown: boolean) => void) | null = null;

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    fn(this.getReadiness());
    return () => {
      this.listeners.delete(fn);
    };
  }

  private notify(): void {
    const snapshot = this.getReadiness();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  public isAdFreeActive(): boolean {
    if (!this.adFreeUntil) return false;
    if (Date.now() >= this.adFreeUntil) {
      this.adFreeUntil = null;
      persistAdFreeUntil(null);
      return false;
    }
    return true;
  }

  public getReadiness(): AdMobReadiness {
    const cfg = resolveAdMobConfig();
    const { bridge } = detectAdMobBridge();

    return {
      bridge,
      initialized: this.initialized,
      appIdConfigured: isValidAdMobAppId(cfg.appId),
      bannerConfigured: isValidAdMobUnitId(cfg.bannerAdUnitId),
      interstitialConfigured: isValidAdMobUnitId(cfg.interstitialAdUnitId),
      rewardedConfigured: isValidAdMobUnitId(cfg.rewardedAdUnitId),
      bannerActive: this.bannerActive,
      interstitialLoaded: this.interstitialLoaded,
      rewardedLoaded: this.rewardedLoaded,
      adFreeUntil: this.isAdFreeActive() ? this.adFreeUntil : null,
    };
  }

  public async initialize(): Promise<AdMobReadiness> {
    if (this.initialized) {
      return this.getReadiness();
    }

    const cfg = resolveAdMobConfig();
    const detected = detectAdMobBridge();

    this.attachDomBridgeListeners();

    if (detected.bridge === 'capacitor' && detected.capacitorPlugin) {
      try {
        await detected.capacitorPlugin.initialize?.({
          initializeForTesting: false,
        });
        this.attachCapacitorListeners(detected.capacitorPlugin);
        this.initialized = true;
      } catch {
        this.initialized = false;
      }
    } else if (detected.bridge === 'android-webview' && detected.androidBridge) {
      try {
        if (isValidAdMobAppId(cfg.appId)) {
          detected.androidBridge.initialize?.(cfg.appId);
        }
        this.initialized = true;
      } catch {
        this.initialized = false;
      }
    }

    if (this.initialized) {
      if (isValidAdMobUnitId(cfg.interstitialAdUnitId)) {
        void this.preloadInterstitial();
      }
      if (isValidAdMobUnitId(cfg.rewardedAdUnitId)) {
        void this.preloadRewarded();
      }
    }

    this.notify();
    return this.getReadiness();
  }

  private attachDomBridgeListeners(): void {
    if (this.nativeListenersAttached || typeof window === 'undefined') return;
    this.nativeListenersAttached = true;

    const handleNativeEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<AdMobNativeEventDetail>).detail;
      if (!detail || typeof detail.type !== 'string') return;
      this.handleNativeDetail(detail);
    };

    window.addEventListener('stockview:admob', handleNativeEvent);
    window.addEventListener('admob:event', handleNativeEvent);
  }

  private attachCapacitorListeners(plugin: CapacitorAdMobPluginLike): void {
    if (!plugin.addListener) return;
    try {
      void plugin.addListener('onBannerAdLoaded', () => {
        this.handleNativeDetail({ type: 'banner_loaded' });
      });
      void plugin.addListener('onBannerAdFailedToLoad', (info) => {
        this.handleNativeDetail({
          type: 'banner_failed',
          error: typeof info?.error === 'string' ? info.error : undefined,
        });
      });
      void plugin.addListener('onInterstitialAdLoaded', () => {
        this.handleNativeDetail({ type: 'interstitial_loaded' });
      });
      void plugin.addListener('onInterstitialAdFailedToLoad', (info) => {
        this.handleNativeDetail({
          type: 'interstitial_failed',
          error: typeof info?.error === 'string' ? info.error : undefined,
        });
      });
      void plugin.addListener('onInterstitialAdDismissed', () => {
        this.handleNativeDetail({ type: 'interstitial_dismissed' });
      });
      void plugin.addListener('onRewardedVideoAdLoaded', () => {
        this.handleNativeDetail({ type: 'rewarded_loaded' });
      });
      void plugin.addListener('onRewardedVideoAdFailedToLoad', (info) => {
        this.handleNativeDetail({
          type: 'rewarded_failed',
          error: typeof info?.error === 'string' ? info.error : undefined,
        });
      });
      void plugin.addListener('onRewardedVideoAdRewarded', (info) => {
        this.handleNativeDetail({
          type: 'rewarded_earned',
          rewardType: typeof info?.type === 'string' ? info.type : 'ad_free_session',
          rewardAmount: typeof info?.amount === 'number' ? info.amount : 1,
        });
      });
      void plugin.addListener('onRewardedVideoAdDismissed', () => {
        this.handleNativeDetail({ type: 'rewarded_dismissed' });
      });
    } catch {
      // Ignore optional listener registration failures
    }
  }

  private handleNativeDetail(detail: AdMobNativeEventDetail): void {
    switch (detail.type) {
      case 'banner_loaded':
        this.bannerActive = true;
        this.notify();
        break;
      case 'banner_failed':
        this.bannerActive = false;
        this.notify();
        break;
      case 'interstitial_loaded':
        this.interstitialLoaded = true;
        this.notify();
        break;
      case 'interstitial_failed':
        this.interstitialLoaded = false;
        if (this.pendingInterstitialResolver) {
          this.pendingInterstitialResolver(false);
          this.pendingInterstitialResolver = null;
        }
        this.notify();
        break;
      case 'interstitial_dismissed':
        this.interstitialLoaded = false;
        if (this.pendingInterstitialResolver) {
          this.pendingInterstitialResolver(true);
          this.pendingInterstitialResolver = null;
        }
        void this.preloadInterstitial();
        this.notify();
        break;
      case 'rewarded_loaded':
        this.rewardedLoaded = true;
        this.notify();
        break;
      case 'rewarded_failed':
        this.rewardedLoaded = false;
        this.rewardedInFlight = false;
        if (this.pendingRewardResolver) {
          this.pendingRewardResolver({
            rewarded: false,
            reason: 'load_failed',
            message: detail.error,
          });
          this.pendingRewardResolver = null;
        }
        this.notify();
        break;
      case 'rewarded_earned': {
        this.rewardedInFlight = false;
        this.grantAdFreeSession();
        if (this.pendingRewardResolver) {
          this.pendingRewardResolver({
            rewarded: true,
            rewardType: detail.rewardType || 'ad_free_session',
            rewardAmount: detail.rewardAmount ?? 1,
            reason: 'rewarded',
          });
          this.pendingRewardResolver = null;
        }
        this.notify();
        break;
      }
      case 'rewarded_dismissed':
        this.rewardedLoaded = false;
        this.rewardedInFlight = false;
        if (this.pendingRewardResolver) {
          this.pendingRewardResolver({
            rewarded: false,
            reason: 'dismissed_early',
          });
          this.pendingRewardResolver = null;
        }
        void this.preloadRewarded();
        this.notify();
        break;
    }
  }

  private grantAdFreeSession(): void {
    this.adFreeUntil = Date.now() + AD_FREE_DURATION_MS;
    persistAdFreeUntil(this.adFreeUntil);
    void this.hideBanner();
  }

  public async showBanner(options?: {
    placement?: AdMobPlacement;
    position?: AdMobBannerPosition;
    size?: AdMobBannerSize;
    marginPx?: number;
  }): Promise<boolean> {
    if (this.isAdFreeActive()) {
      await this.hideBanner();
      return false;
    }

    const cfg = resolveAdMobConfig();
    if (!isValidAdMobUnitId(cfg.bannerAdUnitId)) {
      return false;
    }

    const detected = detectAdMobBridge();
    if (detected.bridge === 'none') {
      return false;
    }

    if (!this.initialized) {
      await this.initialize();
    }

    const position = options?.position ?? 'BOTTOM_CENTER';
    const size = options?.size ?? 'ADAPTIVE_BANNER';
    const margin = options?.marginPx ?? 0;

    try {
      if (detected.bridge === 'capacitor' && detected.capacitorPlugin?.showBanner) {
        if (this.bannerShowing && detected.capacitorPlugin.resumeBanner) {
          await detected.capacitorPlugin.resumeBanner();
        } else {
          await detected.capacitorPlugin.showBanner({
            adId: cfg.bannerAdUnitId,
            adSize: size,
            position,
            margin,
            isTesting: false,
            npa: cfg.npa ?? false,
          });
        }
        this.bannerShowing = true;
        this.bannerActive = true;
        this.notify();
        return true;
      }

      if (detected.bridge === 'android-webview' && detected.androidBridge?.showBanner) {
        detected.androidBridge.showBanner(cfg.bannerAdUnitId, position, margin);
        this.bannerShowing = true;
        this.bannerActive = true;
        this.notify();
        return true;
      }
    } catch {
      this.bannerActive = false;
      this.notify();
    }

    return false;
  }

  public async hideBanner(): Promise<void> {
    const detected = detectAdMobBridge();
    try {
      if (detected.bridge === 'capacitor' && detected.capacitorPlugin?.hideBanner) {
        await detected.capacitorPlugin.hideBanner();
      } else if (detected.bridge === 'android-webview' && detected.androidBridge?.hideBanner) {
        detected.androidBridge.hideBanner();
      }
    } catch {
      // Ignore bridge hide errors
    } finally {
      if (this.bannerActive) {
        this.bannerActive = false;
        this.notify();
      }
    }
  }

  public async removeBanner(): Promise<void> {
    const detected = detectAdMobBridge();
    try {
      if (detected.bridge === 'capacitor' && detected.capacitorPlugin?.removeBanner) {
        await detected.capacitorPlugin.removeBanner();
      } else if (detected.bridge === 'android-webview' && detected.androidBridge?.removeBanner) {
        detected.androidBridge.removeBanner();
      }
    } catch {
      // Ignore bridge remove errors
    } finally {
      this.bannerShowing = false;
      this.bannerActive = false;
      this.notify();
    }
  }

  public async preloadInterstitial(): Promise<boolean> {
    const cfg = resolveAdMobConfig();
    if (!isValidAdMobUnitId(cfg.interstitialAdUnitId)) return false;

    const detected = detectAdMobBridge();
    if (detected.bridge === 'none') return false;

    try {
      if (detected.bridge === 'capacitor' && detected.capacitorPlugin?.prepareInterstitial) {
        await detected.capacitorPlugin.prepareInterstitial({
          adId: cfg.interstitialAdUnitId,
          isTesting: false,
          npa: cfg.npa ?? false,
        });
        this.interstitialLoaded = true;
        this.notify();
        return true;
      }
      if (detected.bridge === 'android-webview' && detected.androidBridge?.loadInterstitial) {
        detected.androidBridge.loadInterstitial(cfg.interstitialAdUnitId);
        return true;
      }
    } catch {
      this.interstitialLoaded = false;
      this.notify();
    }
    return false;
  }

  public canShowInterstitial(nowMs = Date.now()): {
    allowed: boolean;
    reason?: AdMobInterstitialResult['reason'];
  } {
    const cfg = resolveAdMobConfig();
    if (!isValidAdMobUnitId(cfg.interstitialAdUnitId)) {
      return { allowed: false, reason: 'not_configured' };
    }
    const detected = detectAdMobBridge();
    if (detected.bridge === 'none') {
      return { allowed: false, reason: 'bridge_unavailable' };
    }
    if (this.isAdFreeActive()) {
      return { allowed: false, reason: 'ad_free_active' };
    }
    if (this.interstitialShownCount >= INTERSTITIAL_MAX_PER_SESSION) {
      return { allowed: false, reason: 'session_cap_reached' };
    }
    if (nowMs - this.sessionStartedAt < INTERSTITIAL_INITIAL_GRACE_MS) {
      return { allowed: false, reason: 'cooldown_active' };
    }
    if (
      this.lastInterstitialShownAt > 0 &&
      nowMs - this.lastInterstitialShownAt < INTERSTITIAL_COOLDOWN_MS
    ) {
      return { allowed: false, reason: 'cooldown_active' };
    }
    return { allowed: true };
  }

  public async showInterstitial(_placement: AdMobPlacement): Promise<AdMobInterstitialResult> {
    const gate = this.canShowInterstitial();
    if (!gate.allowed) {
      return { shown: false, reason: gate.reason };
    }

    const detected = detectAdMobBridge();

    try {
      if (detected.bridge === 'capacitor' && detected.capacitorPlugin?.showInterstitial) {
        if (!this.interstitialLoaded) {
          const loaded = await this.preloadInterstitial();
          if (!loaded) {
            return { shown: false, reason: 'not_loaded' };
          }
        }
        await detected.capacitorPlugin.showInterstitial();
        this.interstitialShownCount += 1;
        this.lastInterstitialShownAt = Date.now();
        this.interstitialLoaded = false;
        void this.preloadInterstitial();
        this.notify();
        return { shown: true, reason: 'shown' };
      }

      if (detected.bridge === 'android-webview' && detected.androidBridge?.showInterstitial) {
        const result = await new Promise<boolean>((resolve) => {
          const timer = setTimeout(() => {
            if (this.pendingInterstitialResolver === resolve) {
              this.pendingInterstitialResolver = null;
            }
            resolve(false);
          }, 15_000);

          this.pendingInterstitialResolver = (shown) => {
            clearTimeout(timer);
            resolve(shown);
          };

          const triggered = detected.androidBridge?.showInterstitial?.();
          if (triggered === false) {
            clearTimeout(timer);
            this.pendingInterstitialResolver = null;
            resolve(false);
          }
        });

        if (result) {
          this.interstitialShownCount += 1;
          this.lastInterstitialShownAt = Date.now();
          this.notify();
          return { shown: true, reason: 'shown' };
        }
        return { shown: false, reason: 'not_loaded' };
      }
    } catch {
      this.interstitialLoaded = false;
      this.notify();
      return { shown: false, reason: 'load_failed' };
    }

    return { shown: false, reason: 'bridge_unavailable' };
  }

  public async preloadRewarded(): Promise<boolean> {
    const cfg = resolveAdMobConfig();
    if (!isValidAdMobUnitId(cfg.rewardedAdUnitId)) return false;

    const detected = detectAdMobBridge();
    if (detected.bridge === 'none') return false;

    try {
      if (detected.bridge === 'capacitor' && detected.capacitorPlugin?.prepareRewardVideoAd) {
        await detected.capacitorPlugin.prepareRewardVideoAd({
          adId: cfg.rewardedAdUnitId,
          isTesting: false,
          npa: cfg.npa ?? false,
        });
        this.rewardedLoaded = true;
        this.notify();
        return true;
      }
      if (detected.bridge === 'android-webview' && detected.androidBridge?.loadRewarded) {
        detected.androidBridge.loadRewarded(cfg.rewardedAdUnitId);
        return true;
      }
    } catch {
      this.rewardedLoaded = false;
      this.notify();
    }
    return false;
  }

  public async showRewarded(_placement: AdMobPlacement): Promise<AdMobRewardResult> {
    if (this.rewardedInFlight) {
      return { rewarded: false, reason: 'already_busy' };
    }

    const cfg = resolveAdMobConfig();
    if (!isValidAdMobUnitId(cfg.rewardedAdUnitId)) {
      return { rewarded: false, reason: 'not_configured' };
    }

    const detected = detectAdMobBridge();
    if (detected.bridge === 'none') {
      return { rewarded: false, reason: 'bridge_unavailable' };
    }

    this.rewardedInFlight = true;
    try {
      if (detected.bridge === 'capacitor' && detected.capacitorPlugin?.showRewardVideoAd) {
        if (!this.rewardedLoaded) {
          const loaded = await this.preloadRewarded();
          if (!loaded) {
            this.rewardedInFlight = false;
            return { rewarded: false, reason: 'load_failed' };
          }
        }

        const rewardOutcome = await new Promise<AdMobRewardResult>((resolve) => {
          const timeout = setTimeout(() => {
            if (this.pendingRewardResolver) {
              this.pendingRewardResolver = null;
            }
            resolve({ rewarded: false, reason: 'dismissed_early' });
          }, 90_000);

          this.pendingRewardResolver = (res) => {
            clearTimeout(timeout);
            resolve(res);
          };

          void detected.capacitorPlugin
            ?.showRewardVideoAd?.()
            .then((capReward) => {
              if (capReward && typeof capReward.amount === 'number' && capReward.amount > 0) {
                this.handleNativeDetail({
                  type: 'rewarded_earned',
                  rewardType: capReward.type || 'ad_free_session',
                  rewardAmount: capReward.amount,
                });
              }
            })
            .catch(() => {
              this.handleNativeDetail({ type: 'rewarded_failed' });
            });
        });

        this.rewardedLoaded = false;
        void this.preloadRewarded();
        return rewardOutcome;
      }

      if (detected.bridge === 'android-webview' && detected.androidBridge?.showRewarded) {
        return await new Promise<AdMobRewardResult>((resolve) => {
          const timeout = setTimeout(() => {
            if (this.pendingRewardResolver) {
              this.pendingRewardResolver = null;
            }
            this.rewardedInFlight = false;
            resolve({ rewarded: false, reason: 'dismissed_early' });
          }, 90_000);

          this.pendingRewardResolver = (res) => {
            clearTimeout(timeout);
            resolve(res);
          };

          const started = detected.androidBridge?.showRewarded?.();
          if (started === false) {
            clearTimeout(timeout);
            this.pendingRewardResolver = null;
            this.rewardedInFlight = false;
            resolve({ rewarded: false, reason: 'load_failed' });
          }
        });
      }
    } catch {
      this.rewardedLoaded = false;
      this.notify();
      return { rewarded: false, reason: 'load_failed' };
    } finally {
      this.rewardedInFlight = false;
    }

    return { rewarded: false, reason: 'bridge_unavailable' };
  }
}

export const adMobService = new AdMobManager();

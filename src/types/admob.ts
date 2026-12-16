export type AdMobBridgeType = 'capacitor' | 'android-webview' | 'none';

export type AdMobBannerPosition = 'TOP_CENTER' | 'CENTER' | 'BOTTOM_CENTER';

export type AdMobBannerSize =
  | 'ADAPTIVE_BANNER'
  | 'BANNER'
  | 'LARGE_BANNER'
  | 'MEDIUM_RECTANGLE'
  | 'FULL_BANNER'
  | 'LEADERBOARD';

export type AdMobPlacement =
  | 'app_bottom'
  | 'market_bottom'
  | 'asset_exit'
  | 'market_switch'
  | 'portfolio_view'
  | 'ad_free_session'
  | 'manual_reward';

export interface AdMobConfig {
  appId: string;
  bannerAdUnitId: string;
  interstitialAdUnitId: string;
  rewardedAdUnitId: string;
  npa?: boolean;
  tagForUnderAgeOfConsent?: boolean;
}

export interface AdMobReadiness {
  bridge: AdMobBridgeType;
  initialized: boolean;
  appIdConfigured: boolean;
  bannerConfigured: boolean;
  interstitialConfigured: boolean;
  rewardedConfigured: boolean;
  bannerActive: boolean;
  interstitialLoaded: boolean;
  rewardedLoaded: boolean;
  adFreeUntil: number | null;
}

export interface AdMobRewardResult {
  rewarded: boolean;
  rewardType?: string;
  rewardAmount?: number;
  reason?:
    | 'rewarded'
    | 'dismissed_early'
    | 'not_configured'
    | 'bridge_unavailable'
    | 'suppressed'
    | 'load_failed'
    | 'already_busy';
  message?: string;
}

export interface AdMobInterstitialResult {
  shown: boolean;
  reason?:
    | 'shown'
    | 'not_configured'
    | 'bridge_unavailable'
    | 'suppressed'
    | 'ad_free_active'
    | 'cooldown_active'
    | 'session_cap_reached'
    | 'not_loaded'
    | 'load_failed';
}

export interface CapacitorAdMobPluginLike {
  initialize?: (options?: {
    initializeForTesting?: boolean;
    testingDevices?: string[];
  }) => Promise<void>;
  showBanner?: (options: {
    adId: string;
    adSize?: AdMobBannerSize;
    position?: AdMobBannerPosition;
    margin?: number;
    isTesting?: boolean;
    npa?: boolean;
  }) => Promise<void>;
  hideBanner?: () => Promise<void>;
  resumeBanner?: () => Promise<void>;
  removeBanner?: () => Promise<void>;
  prepareInterstitial?: (options: {
    adId: string;
    isTesting?: boolean;
    npa?: boolean;
  }) => Promise<void>;
  showInterstitial?: () => Promise<void>;
  prepareRewardVideoAd?: (options: {
    adId: string;
    isTesting?: boolean;
    npa?: boolean;
  }) => Promise<void>;
  showRewardVideoAd?: () => Promise<{ type?: string; amount?: number } | void>;
  addListener?: (
    eventName: string,
    listenerFunc: (info: Record<string, unknown>) => void
  ) => Promise<{ remove: () => Promise<void> | void }> | { remove: () => void };
}

export interface AndroidWebViewAdMobBridge {
  initialize?: (appId: string) => void;
  showBanner?: (adUnitId: string, position: string, marginPx: number) => void;
  hideBanner?: () => void;
  removeBanner?: () => void;
  loadInterstitial?: (adUnitId: string) => void;
  showInterstitial?: () => boolean | void;
  loadRewarded?: (adUnitId: string) => void;
  showRewarded?: () => boolean | void;
}

export type AdMobNativeEventDetail = {
  type:
    | 'banner_loaded'
    | 'banner_failed'
    | 'banner_size'
    | 'interstitial_loaded'
    | 'interstitial_failed'
    | 'interstitial_dismissed'
    | 'rewarded_loaded'
    | 'rewarded_failed'
    | 'rewarded_earned'
    | 'rewarded_dismissed';
  rewardType?: string;
  rewardAmount?: number;
  heightPx?: number;
  error?: string;
};

declare global {
  interface Window {
    __STOCKVIEW_ADMOB_CONFIG__?: Partial<AdMobConfig>;
    Capacitor?: {
      Plugins?: {
        AdMob?: CapacitorAdMobPluginLike;
      };
      getPlatform?: () => string;
    };
    AndroidAdMob?: AndroidWebViewAdMobBridge;
    StockViewAdMob?: AndroidWebViewAdMobBridge;
  }
}

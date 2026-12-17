import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { adMobService } from '../lib/admob.ts';
import type {
  AdMobInterstitialResult,
  AdMobPlacement,
  AdMobReadiness,
  AdMobRewardResult,
} from '../types/admob.ts';

interface AdMobContextValue {
  readiness: AdMobReadiness;
  isSuppressed: boolean;
  isAdFreeActive: boolean;
  setSuppression: (reason: string, active: boolean) => void;
  maybeShowInterstitial: (placement: AdMobPlacement) => Promise<AdMobInterstitialResult>;
  requestRewardedAd: (placement: AdMobPlacement) => Promise<AdMobRewardResult>;
}

const AdMobContext = createContext<AdMobContextValue | null>(null);

export const AdMobProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [readiness, setReadiness] = useState<AdMobReadiness>(() => adMobService.getReadiness());
  const suppressionSetRef = useRef<Set<string>>(new Set());
  const [suppressionCount, setSuppressionCount] = useState(0);
  const [mobileBottomMargin, setMobileBottomMargin] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 68 : 0
  );

  useEffect(() => {
    const unsubscribe = adMobService.subscribe(setReadiness);
    const initTimer = setTimeout(() => {
      void adMobService.initialize();
    }, 400);
    return () => {
      clearTimeout(initTimer);
      unsubscribe();
      void adMobService.removeBanner();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      setMobileBottomMargin(window.innerWidth < 768 ? 68 : 0);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const setSuppression = useCallback((reason: string, active: boolean) => {
    const set = suppressionSetRef.current;
    const had = set.has(reason);
    if (active && !had) {
      set.add(reason);
      setSuppressionCount(set.size);
    } else if (!active && had) {
      set.delete(reason);
      setSuppressionCount(set.size);
    }
  }, []);

  const isSuppressed = suppressionCount > 0;
  const isAdFreeActive = Boolean(readiness.adFreeUntil && readiness.adFreeUntil > Date.now());

  // Automatically sync native AdMob banner visibility with suppression, ad-free status, and viewport margin
  useEffect(() => {
    if (!readiness.bannerConfigured || readiness.bridge === 'none') {
      return;
    }
    if (isSuppressed || isAdFreeActive) {
      void adMobService.hideBanner();
      return;
    }
    void adMobService.showBanner({
      placement: 'app_bottom',
      position: 'BOTTOM_CENTER',
      size: 'ADAPTIVE_BANNER',
      marginPx: mobileBottomMargin,
    });
  }, [
    readiness.bannerConfigured,
    readiness.bridge,
    isSuppressed,
    isAdFreeActive,
    mobileBottomMargin,
  ]);

  const maybeShowInterstitial = useCallback(
    async (placement: AdMobPlacement): Promise<AdMobInterstitialResult> => {
      if (suppressionSetRef.current.size > 0) {
        return { shown: false, reason: 'suppressed' };
      }
      return adMobService.showInterstitial(placement);
    },
    []
  );

  const requestRewardedAd = useCallback(
    async (placement: AdMobPlacement): Promise<AdMobRewardResult> => {
      if (suppressionSetRef.current.size > 0) {
        return { rewarded: false, reason: 'suppressed' };
      }
      await adMobService.hideBanner();
      const result = await adMobService.showRewarded(placement);
      if (
        !result.rewarded &&
        suppressionSetRef.current.size === 0 &&
        !adMobService.isAdFreeActive()
      ) {
        const cfg = adMobService.getReadiness();
        if (cfg.bannerConfigured && cfg.bridge !== 'none') {
          void adMobService.showBanner({
            placement: 'app_bottom',
            position: 'BOTTOM_CENTER',
            size: 'ADAPTIVE_BANNER',
            marginPx: mobileBottomMargin,
          });
        }
      }
      return result;
    },
    [mobileBottomMargin]
  );

  const value = useMemo<AdMobContextValue>(
    () => ({
      readiness,
      isSuppressed,
      isAdFreeActive,
      setSuppression,
      maybeShowInterstitial,
      requestRewardedAd,
    }),
    [
      readiness,
      isSuppressed,
      isAdFreeActive,
      setSuppression,
      maybeShowInterstitial,
      requestRewardedAd,
    ]
  );

  return <AdMobContext.Provider value={value}>{children}</AdMobContext.Provider>;
};

export function useAdMob(): AdMobContextValue {
  const ctx = useContext(AdMobContext);
  if (!ctx) {
    throw new Error('useAdMob must be used inside AdMobProvider');
  }
  return ctx;
}

export function useAdMobOptional(): AdMobContextValue | null {
  return useContext(AdMobContext);
}

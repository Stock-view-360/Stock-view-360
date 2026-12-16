import React from 'react';
import { useAdMobOptional } from '../context/AdMobContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { AdMobPlacement } from '../types/admob.ts';

interface AdBannerSlotProps {
  placement?: AdMobPlacement;
  className?: string;
}

/**
 * Reserves layout clearance for a native Google AdMob Adaptive Banner
 * only when a live native AdMob bridge + valid Ad Unit ID are active.
 * Renders nothing in unconfigured/web preview mode so no fake ads or empty boxes appear.
 */
export const AdBannerSlot: React.FC<AdBannerSlotProps> = ({
  placement = 'app_bottom',
  className = '',
}) => {
  const adMob = useAdMobOptional();
  const { t } = useLanguage();

  if (
    !adMob ||
    !adMob.readiness.bannerConfigured ||
    adMob.readiness.bridge === 'none' ||
    !adMob.readiness.bannerActive ||
    adMob.isSuppressed ||
    adMob.isAdFreeActive
  ) {
    return null;
  }

  return (
    <aside
      aria-label={t('adMobSponsoredLabel')}
      data-admob-placement={placement}
      className={`w-full h-[60px] sm:h-[68px] rounded-xl border border-slate-200 bg-slate-50/70 flex items-center justify-center px-3 ${className}`}
    >
      <span className="text-[11px] font-medium text-slate-400 select-none">
        {t('adMobSponsoredLabel')}
      </span>
    </aside>
  );
};

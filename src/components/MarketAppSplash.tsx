import React, { useEffect, useState } from 'react';
import { getMarketAppIcon } from './MarketAppChrome.tsx';
import { MARKET_APP_THEMES } from '../markets/themes.ts';
import { MARKET_SPLASH_BG } from '../utils/appLauncherPrefs.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { MarketId } from '../types/market.ts';

interface MarketAppSplashProps {
  marketId: MarketId;
  onDone: () => void;
}

/**
 * Brief native-style launch screen shown when opening or switching into one
 * of the 5 standalone market apps so each feels like its own dedicated app.
 */
export const MarketAppSplash: React.FC<MarketAppSplashProps> = ({ marketId, onDone }) => {
  const theme = MARKET_APP_THEMES[marketId];
  const Icon = getMarketAppIcon(marketId);
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const isLight = theme.visualMode === 'light';
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      onDone();
      return;
    }

    setExiting(false);
    const fadeTimer = window.setTimeout(() => setExiting(true), 360);
    const doneTimer = window.setTimeout(() => onDone(), 560);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [marketId, onDone]);

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={onDone}
      style={{ background: MARKET_SPLASH_BG[marketId] }}
      className={`fixed inset-0 z-[90] flex flex-col items-center justify-center px-6 text-center select-none transition-opacity duration-200 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        className={`w-20 h-20 rounded-[26px] flex items-center justify-center shadow-2xl mb-5 ring-1 ${
          isLight ? 'ring-black/5' : 'ring-white/15'
        } sv360-splash-pop ${theme.iconBg}`}
      >
        <Icon className="w-10 h-10" />
      </div>

      <div
        className={`text-2xl sm:text-3xl font-extrabold tracking-tight font-display ${
          isLight ? 'text-slate-900' : 'text-white'
        }`}
      >
        {theme.shortBrand}
      </div>

      <p
        className={`text-xs sm:text-sm font-medium mt-1.5 max-w-xs ${
          isLight ? 'text-slate-600' : 'text-slate-300'
        }`}
      >
        {theme.tagline}
      </p>

      <div
        className={`mt-6 w-40 h-1 rounded-full overflow-hidden ${
          isLight ? 'bg-slate-200' : 'bg-white/15'
        }`}
      >
        <div
          className={`h-full rounded-full bg-gradient-to-r ${theme.topStripe} sv360-splash-bar`}
        />
      </div>

      <span
        className={`mt-3 text-[10.5px] font-bold tracking-wide uppercase ${
          isLight ? 'text-slate-500' : 'text-slate-400'
        }`}
      >
        {isHindi ? 'अलग ऐप खुल रहा है…' : 'Launching app…'}
      </span>
    </div>
  );
};

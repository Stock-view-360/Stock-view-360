import React, { useEffect, useState } from 'react';
import { Pin, Play, Smartphone } from 'lucide-react';
import { getMarketAppIcon } from './MarketAppChrome.tsx';
import { MARKET_APP_THEMES } from '../markets/themes.ts';
import { useLanguage } from '../context/LanguageContext.tsx';
import {
  getSavedDefaultApp,
  getSavedLastMarket,
  type StartupAppTarget,
} from '../utils/appLauncherPrefs.ts';
import { getLiveMarketSession } from '../utils/marketHours.ts';
import type { MarketId } from '../types/market.ts';

const MARKET_ORDER: MarketId[] = ['india', 'us', 'bitcoin', 'crypto', 'forex'];

interface MarketAppDockProps {
  nowMs: number;
  onOpenMarket: (marketId: MarketId) => void;
}

const APP_SHORT_NAME: Record<MarketId, { en: string; hi: string }> = {
  india: { en: 'KiteIndia', hi: 'काइट इंडिया' },
  us: { en: 'WallSt Pro', hi: 'वॉलस्ट प्रो' },
  bitcoin: { en: 'BTC Vault', hi: 'BTC वॉल्ट' },
  crypto: { en: 'CryptoX', hi: 'क्रिप्टोएक्स' },
  forex: { en: 'FX Prime', hi: 'FX प्राइम' },
};

/**
 * Phone-home-screen style 5-app launcher dock that makes each market feel like
 * an independent app residing inside one unified shell.
 */
export const MarketAppDock: React.FC<MarketAppDockProps> = ({ nowMs, onOpenMarket }) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [defaultApp, setDefaultApp] = useState<StartupAppTarget>(() => getSavedDefaultApp());
  const lastMarket = getSavedLastMarket();

  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<StartupAppTarget>).detail;
      setDefaultApp(detail || getSavedDefaultApp());
    };
    window.addEventListener('sv360:default-app-changed', handler);
    return () => window.removeEventListener('sv360:default-app-changed', handler);
  }, []);

  return (
    <section
      aria-label={isHindi ? '5 अलग मार्केट ऐप लॉन्चर' : '5 Separate Market Apps Launcher'}
      className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-xs space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-slate-900 text-white inline-flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-[15px] font-extrabold text-slate-900 leading-tight truncate">
              {isHindi ? '5 अलग-अलग ऐप · एक ही घर' : '5 Separate Apps · One Roof'}
            </h2>
            <p className="text-[11px] text-slate-500 truncate">
              {isHindi
                ? 'किसी भी आइकन पर टैप करें — अपना अलग रंग, बार, चार्ट और सेटिंग्स'
                : 'Tap any icon to launch its own theme, bars, charts & settings'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenMarket(lastMarket)}
          className="min-h-[34px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Play className="w-3 h-3 text-emerald-600 fill-emerald-600" />
          <span>
            {isHindi ? 'आखिरी ऐप खोलें: ' : 'Resume: '}
            {isHindi ? APP_SHORT_NAME[lastMarket].hi : APP_SHORT_NAME[lastMarket].en}
          </span>
        </button>
      </div>

      <div className="grid grid-cols-5 gap-2 sm:gap-3">
        {MARKET_ORDER.map((mId) => {
          const theme = MARKET_APP_THEMES[mId];
          const Icon = getMarketAppIcon(mId);
          const session = getLiveMarketSession(mId, nowMs);
          const isPinned = defaultApp === mId;

          return (
            <button
              key={mId}
              type="button"
              onClick={() => onOpenMarket(mId)}
              className="group flex flex-col items-center gap-1.5 rounded-2xl p-1.5 sm:p-2 hover:bg-slate-50 active:scale-95 transition-all"
            >
              <div className="relative">
                <div
                  className={`w-12 h-12 sm:w-14 sm:h-14 rounded-[18px] sm:rounded-[20px] flex items-center justify-center shadow-md ring-1 ring-black/5 transition-transform duration-200 group-hover:scale-105 ${theme.iconBg}`}
                >
                  <Icon className="w-6 h-6 sm:w-7 sm:h-7" />
                </div>

                {/* Live status dot */}
                <span
                  title={session.statusText}
                  className={`absolute -bottom-0.5 -end-0.5 w-3.5 h-3.5 rounded-full border-2 border-white ${
                    session.tone === 'emerald'
                      ? 'bg-emerald-500'
                      : session.tone === 'cyan'
                        ? 'bg-cyan-500'
                        : session.tone === 'amber'
                          ? 'bg-amber-400'
                          : 'bg-slate-400'
                  }`}
                />

                {/* Pinned startup badge */}
                {isPinned && (
                  <span
                    title={isHindi ? 'स्टार्टअप ऐप के रूप में पिन किया गया' : 'Pinned as startup app'}
                    className="absolute -top-1 -start-1 w-4 h-4 rounded-full bg-slate-900 text-amber-300 border border-white inline-flex items-center justify-center shadow-xs"
                  >
                    <Pin className="w-2.5 h-2.5" />
                  </span>
                )}
              </div>

              <span className="text-[10.5px] sm:text-xs font-extrabold text-slate-800 leading-tight text-center truncate w-full">
                {isHindi ? APP_SHORT_NAME[mId].hi : APP_SHORT_NAME[mId].en}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

import React from 'react';
import { BellRing, Sparkles, TrendingDown, TrendingUp, X } from 'lucide-react';
import { useAiSignals } from '../context/AiSignalsContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { formatNativeAssetPrice } from '../utils/formatters.ts';

interface AiSignalsToggleButtonProps {
  /** 'light' for white headers, 'dark' for dark standalone market app headers */
  surface?: 'light' | 'dark';
  compact?: boolean;
  className?: string;
}

/**
 * Dedicated customer-controlled AI Smart Buy & Sell Signals ON/OFF button.
 * Always displays an explicit ON / OFF status indicator and never turns itself ON.
 */
export const AiSignalsToggleButton: React.FC<AiSignalsToggleButtonProps> = ({
  surface = 'light',
  compact = false,
  className = '',
}) => {
  const { aiSignalsEnabled, toggleAiSignals } = useAiSignals();
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  const onStyle =
    surface === 'dark'
      ? 'border-emerald-400/70 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100'
      : 'border-emerald-500 bg-emerald-50 hover:bg-emerald-100 text-emerald-800';

  const offStyle =
    surface === 'dark'
      ? 'border-white/15 bg-white/5 hover:bg-white/10 text-slate-200'
      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700';

  return (
    <button
      type="button"
      onClick={toggleAiSignals}
      aria-pressed={aiSignalsEnabled}
      aria-label={
        isHindi
          ? `AI स्मार्ट सिग्नल्स: ${aiSignalsEnabled ? 'चालू' : 'बंद'}। बदलने के लिए टैप करें।`
          : `AI Smart Buy & Sell Signals: ${aiSignalsEnabled ? 'ON' : 'OFF'}. Tap to turn ${aiSignalsEnabled ? 'OFF' : 'ON'}.`
      }
      title={
        isHindi
          ? `AI स्मार्ट सिग्नल्स अभी ${aiSignalsEnabled ? 'चालू (ON)' : 'बंद (OFF)'} है (केवल सुझाव, अपने आप ट्रेड नहीं)`
          : `AI Smart Buy & Sell Signals is ${aiSignalsEnabled ? 'ON' : 'OFF'} (suggestions only, no auto-trade)`
      }
      className={`min-h-[36px] ${compact ? 'px-2' : 'px-2.5 sm:px-3'} rounded-xl border text-[11px] sm:text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
        aiSignalsEnabled ? onStyle : offStyle
      } ${className}`}
    >
      <Sparkles
        className={`w-3.5 h-3.5 shrink-0 ${
          aiSignalsEnabled
            ? surface === 'dark'
              ? 'text-emerald-300'
              : 'text-emerald-600'
            : 'text-slate-400'
        }`}
      />
      <span className={compact ? 'hidden sm:inline' : ''}>AI Signals</span>
      {compact && <span className="sm:hidden">AI</span>}
      <span
        className={`inline-flex items-center gap-1 font-mono text-[10px] font-extrabold uppercase tracking-wide ${
          aiSignalsEnabled
            ? surface === 'dark'
              ? 'text-emerald-300'
              : 'text-emerald-700'
            : surface === 'dark'
              ? 'text-slate-400'
              : 'text-slate-500'
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            aiSignalsEnabled ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
          }`}
        />
        {aiSignalsEnabled ? 'ON' : 'OFF'}
      </span>
    </button>
  );
};

/**
 * In-app AI signal suggestion notification toast stack.
 * Completely unmounted and silent while AI Signals is OFF.
 */
export const AiSignalsAlertBanner: React.FC = () => {
  const { aiSignalsEnabled, signalAlerts, dismissSignalAlert, clearSignalAlerts, setAiSignalsEnabled } =
    useAiSignals();
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  if (!aiSignalsEnabled || signalAlerts.length === 0) return null;

  const latest = signalAlerts[0];
  const isBuy = latest.action === 'BUY';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-16 start-4 z-50 w-[min(340px,calc(100vw-32px))] rounded-2xl border shadow-2xl overflow-hidden bg-[#131722]/95 border-white/15 text-white backdrop-blur-md"
    >
      <div className={`h-1 w-full ${isBuy ? 'bg-emerald-500' : 'bg-red-500'}`} />
      <div className="p-3 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold">
            <BellRing className={`w-3.5 h-3.5 shrink-0 ${isBuy ? 'text-emerald-400' : 'text-red-400'}`} />
            <span className="uppercase tracking-wide text-slate-300">
              {isHindi ? 'AI सिग्नल अलर्ट' : 'AI Signal Alert'}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                isBuy ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'
              }`}
            >
              {latest.action}
            </span>
          </div>
          <button
            type="button"
            onClick={() => dismissSignalAlert(latest.id)}
            aria-label={isHindi ? 'अलर्ट बंद करें' : 'Dismiss AI signal alert'}
            className="text-slate-400 hover:text-white p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-extrabold inline-flex items-center gap-1">
            {isBuy ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-red-400" />
            )}
            {latest.symbol}
            <span className="text-[10px] font-semibold text-slate-400 uppercase">· {latest.market}</span>
          </span>
          <span className="font-mono text-[11px] text-slate-200 tabular-nums" dir="ltr">
            {formatNativeAssetPrice({
              market: latest.market,
              nativeCurrency: latest.nativeCurrency,
              symbol: latest.symbol,
              priceNative: latest.priceNative,
            })} · {latest.confidence}%
          </span>
        </div>

        <p className="text-[11px] text-slate-300 leading-snug">{latest.summary}</p>

        <div className="flex items-center justify-between gap-2 pt-1 text-[10px] text-slate-400 border-t border-white/10">
          <span>{isHindi ? 'केवल सुझाव · अपने आप ट्रेड नहीं' : 'Suggestion only · No auto-trade'}</span>
          <div className="flex items-center gap-2 shrink-0">
            {signalAlerts.length > 1 && (
              <button
                type="button"
                onClick={clearSignalAlerts}
                className="font-bold text-slate-300 hover:text-white"
              >
                {isHindi ? `साफ़ करें (${signalAlerts.length})` : `Clear (${signalAlerts.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => setAiSignalsEnabled(false)}
              className="font-bold text-red-300 hover:text-red-200"
            >
              {isHindi ? 'बंद करें' : 'Turn OFF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

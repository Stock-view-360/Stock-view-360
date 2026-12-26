import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  Bell,
  Check,
  Minus,
  Power,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useAiSignals } from '../context/AiSignalsContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useProSuite } from '../context/ProSuiteContext.tsx';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { getFallbackChart } from '../lib/clientMarketFallback.ts';
import type { ChartFeedResponse, ChartTimeframe, MarketAsset, MarketId } from '../types/market.ts';
import type { ChartPrefillPayload } from '../types/chartTools.ts';
import {
  generateAiSignalFromCandles,
  generateAiSignalFromQuote,
  isValidMarketAssetForSignal,
  type AiSignalAction,
  type AiSignalSuggestion,
} from '../utils/aiSignals.ts';
import { formatNativeAssetPrice } from '../utils/formatters.ts';

const MARKET_DISPLAY_LABELS: Record<MarketId, string> = {
  india: 'India',
  us: 'US Stocks',
  bitcoin: 'Bitcoin',
  crypto: 'Crypto',
  forex: 'Forex',
};

function getActionMeta(action: AiSignalAction) {
  if (action === 'BUY') {
    return {
      label: 'BUY',
      badge: 'bg-emerald-500/15 text-emerald-700 border border-emerald-300',
      darkBadge: 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40',
      accentText: 'text-emerald-600',
      stripe: 'bg-emerald-500',
      Icon: TrendingUp,
    };
  }
  if (action === 'SELL') {
    return {
      label: 'SELL',
      badge: 'bg-red-500/15 text-red-700 border border-red-300',
      darkBadge: 'bg-red-500/20 text-red-300 border border-red-400/40',
      accentText: 'text-red-600',
      stripe: 'bg-red-500',
      Icon: TrendingDown,
    };
  }
  return {
    label: 'HOLD',
    badge: 'bg-amber-500/15 text-amber-700 border border-amber-300',
    darkBadge: 'bg-amber-500/20 text-amber-300 border border-amber-400/40',
    accentText: 'text-amber-600',
    stripe: 'bg-amber-500',
    Icon: Minus,
  };
}

interface AiSignalInlineBadgeProps {
  asset: MarketAsset | null | undefined;
  surface?: 'light' | 'dark';
  showLevels?: boolean;
  className?: string;
}

/**
 * Compact per-instrument AI BUY / SELL / HOLD badge for indices (NIFTY 50, SENSEX,
 * NASDAQ, S&P 500, DOW), stocks, Bitcoin, Crypto, and Forex cards.
 * Returns null and executes ZERO calculations while AI Signals is OFF.
 */
export const AiSignalInlineBadge: React.FC<AiSignalInlineBadgeProps> = ({
  asset,
  surface = 'light',
  showLevels = false,
  className = '',
}) => {
  const { aiSignalsEnabled } = useAiSignals();
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  const signal = useMemo(() => {
    if (!aiSignalsEnabled || !isValidMarketAssetForSignal(asset)) return null;
    return generateAiSignalFromQuote(asset);
  }, [aiSignalsEnabled, asset]);

  if (!aiSignalsEnabled || !signal) return null;

  const meta = getActionMeta(signal.action);
  const Icon = meta.Icon;
  const isDark = surface === 'dark';

  const actionHint = isHindi
    ? signal.action === 'BUY'
      ? 'ख़रीदने का सुझाव'
      : signal.action === 'SELL'
        ? 'बेचने का सुझाव'
        : 'रुकें / इंतज़ार करें'
    : signal.action === 'BUY'
      ? 'Buy suggestion'
      : signal.action === 'SELL'
        ? 'Sell suggestion'
        : 'Wait / Hold';

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-2 py-1 text-[10px] font-bold ${
        isDark ? meta.darkBadge : meta.badge
      } ${className}`}
      title={
        isHindi
          ? `AI ${actionHint} (${signal.confidence}%) — सिर्फ़ सुझाव, अपने आप ट्रेड नहीं`
          : `AI ${actionHint} (${signal.confidence}%) — Suggestion only, no auto-trade`
      }
    >
      <span className="inline-flex items-center gap-1 font-mono font-extrabold whitespace-nowrap">
        <Sparkles className="w-2.5 h-2.5 shrink-0" />
        <Icon className="w-3 h-3 shrink-0" />
        <span>
          AI: {meta.label} · {signal.confidence}%
        </span>
      </span>
      {showLevels && (
        <span
          className={`font-mono font-semibold text-[9.5px] opacity-90 whitespace-nowrap ${
            isDark ? 'text-slate-200' : 'text-slate-700'
          }`}
          dir="ltr"
        >
          Entry{' '}
          {formatNativeAssetPrice({
            market: signal.market,
            nativeCurrency: signal.nativeCurrency,
            symbol: signal.symbol,
            priceNative: signal.suggestedEntry,
          })}{' '}
          · SL{' '}
          {formatNativeAssetPrice({
            market: signal.market,
            nativeCurrency: signal.nativeCurrency,
            symbol: signal.symbol,
            priceNative: signal.suggestedStopLoss,
          })}{' '}
          · Tgt{' '}
          {formatNativeAssetPrice({
            market: signal.market,
            nativeCurrency: signal.nativeCurrency,
            symbol: signal.symbol,
            priceNative: signal.suggestedTarget,
          })}
        </span>
      )}
    </div>
  );
};

interface AiSignalsMarketPanelProps {
  title: string;
  subtitle?: string;
  /** Optional single market scope label; omit for cross-market Home dashboard */
  marketId?: MarketId;
  assets: MarketAsset[];
  maxItems?: number;
  surface?: 'light' | 'dark';
  onSelectAsset?: (asset: MarketAsset) => void;
}

/**
 * Isolated AI Smart Buy & Sell Signals board for Home and all 5 market sections.
 * Returns null and executes ZERO signal calculations while AI Signals is OFF.
 */
export const AiSignalsMarketPanel: React.FC<AiSignalsMarketPanelProps> = ({
  title,
  subtitle,
  marketId,
  assets,
  maxItems = 6,
  surface = 'light',
  onSelectAsset,
}) => {
  const { aiSignalsEnabled, setAiSignalsEnabled, pushSignalAlertFromSuggestion } = useAiSignals();
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [filter, setFilter] = useState<'ALL' | AiSignalAction>('ALL');

  const computed = useMemo<{
    list: AiSignalSuggestion[];
    counts: Record<AiSignalAction, number>;
    assetById: Map<string, MarketAsset>;
  }>(() => {
    const emptyCounts: Record<AiSignalAction, number> = { BUY: 0, SELL: 0, HOLD: 0 };
    if (!aiSignalsEnabled) {
      return { list: [], counts: emptyCounts, assetById: new Map() };
    }

    const seen = new Set<string>();
    const list: AiSignalSuggestion[] = [];
    const assetById = new Map<string, MarketAsset>();

    for (const asset of assets) {
      if (marketId && asset.market !== marketId) continue;
      if (!isValidMarketAssetForSignal(asset)) continue;
      if (seen.has(asset.assetId)) continue;
      seen.add(asset.assetId);
      const sig = generateAiSignalFromQuote(asset);
      if (!sig) continue;
      emptyCounts[sig.action] += 1;
      list.push(sig);
      assetById.set(asset.assetId, asset);
    }

    // Rank highest conviction actionable setups first
    list.sort((a, b) => {
      const aHold = a.action === 'HOLD' ? 1 : 0;
      const bHold = b.action === 'HOLD' ? 1 : 0;
      if (aHold !== bHold) return aHold - bHold;
      return b.confidence - a.confidence;
    });

    return { list, counts: emptyCounts, assetById };
  }, [aiSignalsEnabled, assets, marketId]);

  // Push one alert notification for the strongest actionable signal ONLY while ON
  useEffect(() => {
    if (!aiSignalsEnabled) return;
    const topActionable = computed.list.find((s) => s.action !== 'HOLD' && s.confidence >= 68);
    if (topActionable) {
      pushSignalAlertFromSuggestion(topActionable);
    }
  }, [aiSignalsEnabled, computed.list, pushSignalAlertFromSuggestion]);

  // Strict hard stop: render nothing at all while OFF
  if (!aiSignalsEnabled) return null;

  const visibleSignals = computed.list
    .filter((s) => (filter === 'ALL' ? true : s.action === filter))
    .slice(0, maxItems);

  const isDark = surface === 'dark';

  return (
    <section
      aria-label="AI Smart Buy & Sell Signals"
      className={`rounded-2xl border overflow-hidden shadow-sm ${
        isDark
          ? 'bg-[#111622] border-emerald-500/30 text-slate-100'
          : 'bg-white border-emerald-200 text-slate-900'
      }`}
    >
      <div
        className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
          isDark
            ? 'bg-emerald-500/10 border-white/10'
            : 'bg-emerald-50/70 border-emerald-100'
        }`}
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className={`w-4 h-4 shrink-0 ${isDark ? 'text-emerald-300' : 'text-emerald-600'}`} />
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight">{title}</h2>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-extrabold uppercase ${
                isDark
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                  : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              ON
            </span>
          </div>
          <p className={`text-[11px] ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            {subtitle ||
              (isHindi
                ? 'सही मार्केट डेटा पर आधारित BUY, SELL व HOLD सुझाव · अपने आप ट्रेड नहीं'
                : 'Educational BUY, SELL & HOLD suggestions from valid market data · No auto-trade')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {(['ALL', 'BUY', 'SELL', 'HOLD'] as const).map((tab) => {
            const count = tab === 'ALL' ? computed.list.length : computed.counts[tab];
            const active = filter === tab;
            const tabLabel = isHindi
              ? tab === 'ALL'
                ? 'सभी'
                : tab === 'BUY'
                  ? 'BUY'
                  : tab === 'SELL'
                    ? 'SELL'
                    : 'HOLD'
              : tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[10.5px] font-bold transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : isDark
                      ? 'bg-white/5 hover:bg-white/10 text-slate-200'
                      : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200'
                }`}
              >
                {tabLabel} ({count})
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setAiSignalsEnabled(false)}
            className={`min-h-[30px] px-2.5 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 transition-colors ${
              isDark
                ? 'bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-400/30'
                : 'bg-white hover:bg-red-50 text-red-600 border border-red-200'
            }`}
          >
            <Power className="w-3 h-3" />
            <span>{isHindi ? 'बंद करें' : 'Turn OFF'}</span>
          </button>
        </div>
      </div>

      <div className="p-4">
        {computed.list.length === 0 ? (
          <div
            className={`rounded-xl border border-dashed p-5 text-center space-y-1 ${
              isDark ? 'border-white/15 text-slate-300' : 'border-slate-300 text-slate-600'
            }`}
          >
            <Activity className="w-5 h-5 mx-auto opacity-60" />
            <p className="text-xs font-bold">
              {isHindi ? 'सही मार्केट डेटा का इंतज़ार है' : 'Waiting for valid market data'}
            </p>
            <p className="text-[11px] opacity-80">
              {isHindi
                ? 'AI Signals केवल सत्यापित लाइव कीमत मिलने पर ही दिखाए जाते हैं।'
                : 'AI Signals are shown only when verified live prices are available.'}
            </p>
          </div>
        ) : visibleSignals.length === 0 ? (
          <p className={`text-xs text-center py-4 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {isHindi
              ? `अभी ${filter} श्रेणी में कोई सुझाव नहीं है।`
              : `No ${filter} suggestions in the current snapshot.`}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleSignals.map((sig) => {
              const meta = getActionMeta(sig.action);
              const Icon = meta.Icon;
              const asset = computed.assetById.get(sig.assetId);
              return (
                <button
                  key={sig.assetId}
                  type="button"
                  onClick={() => asset && onSelectAsset?.(asset)}
                  className={`text-start rounded-xl border overflow-hidden transition-all flex flex-col justify-between ${
                    isDark
                      ? 'bg-[#171E2E] border-white/10 hover:border-emerald-400/50'
                      : 'bg-slate-50/70 border-slate-200 hover:border-emerald-400 hover:bg-white'
                  }`}
                >
                  <div className={`h-1 w-full ${meta.stripe}`} />
                  <div className="p-3 space-y-2 w-full">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-extrabold truncate">{sig.symbol}</span>
                          <span
                            className={`text-[10px] font-semibold uppercase ${
                              isDark ? 'text-slate-400' : 'text-slate-500'
                            }`}
                          >
                            {MARKET_DISPLAY_LABELS[sig.market]}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] font-mono font-bold tabular-nums ${
                            isDark ? 'text-slate-200' : 'text-slate-700'
                          }`}
                          dir="ltr"
                        >
                          {formatNativeAssetPrice({
                            market: sig.market,
                            nativeCurrency: sig.nativeCurrency,
                            symbol: sig.symbol,
                            priceNative: sig.currentPriceNative,
                          })}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold font-mono inline-flex items-center gap-1 shrink-0 ${
                          isDark ? meta.darkBadge : meta.badge
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        {meta.label} · {sig.confidence}%
                      </span>
                    </div>

                    <div
                      className={`grid grid-cols-3 gap-1.5 text-[10px] font-mono tabular-nums pt-1.5 border-t ${
                        isDark ? 'border-white/10 text-slate-300' : 'border-slate-200 text-slate-600'
                      }`}
                      dir="ltr"
                    >
                      <div>
                        <div className="font-sans opacity-70">{isHindi ? 'रेफ़. एंट्री' : 'Ref Entry'}</div>
                        <div className="font-bold truncate">
                          {formatNativeAssetPrice({
                            market: sig.market,
                            nativeCurrency: sig.nativeCurrency,
                            symbol: sig.symbol,
                            priceNative: sig.suggestedEntry,
                          })}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans opacity-70">{isHindi ? 'स्टॉप ज़ोन' : 'Stop Zone'}</div>
                        <div className="font-bold text-red-500 truncate">
                          {formatNativeAssetPrice({
                            market: sig.market,
                            nativeCurrency: sig.nativeCurrency,
                            symbol: sig.symbol,
                            priceNative: sig.suggestedStopLoss,
                          })}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans opacity-70">{isHindi ? 'टारगेट' : 'Target'}</div>
                        <div className="font-bold text-emerald-500 truncate">
                          {formatNativeAssetPrice({
                            market: sig.market,
                            nativeCurrency: sig.nativeCurrency,
                            symbol: sig.symbol,
                            priceNative: sig.suggestedTarget,
                          })}
                        </div>
                      </div>
                    </div>

                    {(isHindi && sig.reasonsHi?.[0] ? sig.reasonsHi[0] : sig.reasons[0]) && (
                      <p className={`text-[11px] leading-snug ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        {isHindi && sig.reasonsHi?.[0] ? sig.reasonsHi[0] : sig.reasons[0]}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div
          className={`mt-3 pt-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-[10.5px] ${
            isDark ? 'border-white/10 text-slate-400' : 'border-slate-100 text-slate-500'
          }`}
        >
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            {isHindi
              ? 'AI केवल सुझाव देता है — असली या डेमो ट्रेड अपने आप नहीं लगाता।'
              : 'AI provides suggestions only — never executes real or demo trades automatically.'}
          </span>
          <span className="font-semibold">{isHindi ? 'यूज़र नियंत्रित' : 'Customer controlled'}</span>
        </div>
      </div>
    </section>
  );
};

interface AiSignalAssetCardProps {
  asset: MarketAsset;
  surface?: 'light' | 'dark';
  onSignalChange?: (signal: AiSignalSuggestion | null) => void;
  onApplyTrade?: (side: 'BUY' | 'SELL', prefill: ChartPrefillPayload) => void;
}

const SIGNAL_TIMEFRAMES: Array<{ tf: '5m' | '15m' | '1h' | '1D'; htf: ChartTimeframe; htfLabel: string }> = [
  { tf: '5m', htf: '1h', htfLabel: '1h' },
  { tf: '15m', htf: '1h', htfLabel: '1h' },
  { tf: '1h', htf: '4h', htfLabel: '4h' },
  { tf: '1D', htf: '1W', htfLabel: '1W' },
];

/**
 * Isolated Asset Details AI Signal suggestion card using real OHLC candles (when available)
 * or valid live quote data. Completely unmounted and does ZERO fetches while AI Signals is OFF.
 */
export const AiSignalAssetCard: React.FC<AiSignalAssetCardProps> = ({
  asset,
  surface = 'light',
  onSignalChange,
  onApplyTrade,
}) => {
  const { aiSignalsEnabled, setAiSignalsEnabled, pushSignalAlertFromSuggestion } = useAiSignals();
  const { language } = useLanguage();
  const { addAlert } = useProSuite();
  const isHindi = language === 'hi';
  const [selectedTf, setSelectedTf] = useState<'5m' | '15m' | '1h' | '1D'>('15m');
  const [strictMode, setStrictMode] = useState<boolean>(false);
  const [alertSaved, setAlertSaved] = useState<boolean>(false);
  const [ohlcSignal, setOhlcSignal] = useState<AiSignalSuggestion | null>(null);
  const [loadingOhlc, setLoadingOhlc] = useState(false);
  const onSignalChangeRef = useRef(onSignalChange);
  onSignalChangeRef.current = onSignalChange;
  const alertTimerRef = useRef<number | null>(null);

  const tfMeta = SIGNAL_TIMEFRAMES.find((x) => x.tf === selectedTf) ?? SIGNAL_TIMEFRAMES[1];
  const assetValid = isValidMarketAssetForSignal(asset);
  const chartCurrency: 'INR' | 'USD' | 'FX' =
    asset.nativeCurrency === 'INR' ? 'INR' : asset.nativeCurrency === 'FX' ? 'FX' : 'USD';

  useEffect(() => {
    setAlertSaved(false);
    if (alertTimerRef.current !== null) {
      window.clearTimeout(alertTimerRef.current);
      alertTimerRef.current = null;
    }
  }, [asset.assetId, selectedTf]);

  useEffect(() => {
    return () => {
      if (alertTimerRef.current !== null) {
        window.clearTimeout(alertTimerRef.current);
        alertTimerRef.current = null;
      }
      onSignalChangeRef.current?.(null);
    };
  }, []);

  useEffect(() => {
    // Hard guard: never fetch or generate signals while OFF
    if (!aiSignalsEnabled || !assetValid) {
      setOhlcSignal(null);
      setLoadingOhlc(false);
      onSignalChangeRef.current?.(null);
      return;
    }

    let cancelled = false;
    setLoadingOhlc(true);

    const loadTf = async (range: ChartTimeframe): Promise<ChartFeedResponse | null> => {
      let feed: ChartFeedResponse | null = null;
      if (hasConfiguredBackend()) {
        try {
          const res = await fetch(
            apiUrl(
              `/api/chart/${asset.market}/${encodeURIComponent(asset.symbol)}?range=${range}&currency=${chartCurrency}`
            )
          );
          if (res.ok) {
            const json = (await res.json()) as ChartFeedResponse;
            if (json && Array.isArray(json.points)) feed = json;
          }
        } catch {
          feed = null;
        }
      }
      if (!feed) {
        feed = await getFallbackChart(asset.market, asset.symbol, range, chartCurrency);
      }
      return feed;
    };

    const load = async () => {
      try {
        const [feedPrimary, feedHigher] = await Promise.all([
          loadTf(tfMeta.tf),
          loadTf(tfMeta.htf),
        ]);
        if (cancelled) return;
        const computed = feedPrimary?.points
          ? generateAiSignalFromCandles(asset, feedPrimary.points, tfMeta.tf, Date.now(), {
              higherTfCandles: feedHigher?.points,
              higherTfLabel: tfMeta.htfLabel,
              strictMode,
            })
          : null;
        setOhlcSignal(computed);
      } catch {
        if (!cancelled) setOhlcSignal(null);
      } finally {
        if (!cancelled) setLoadingOhlc(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [
    aiSignalsEnabled,
    assetValid,
    asset.market,
    asset.symbol,
    chartCurrency,
    asset.priceNative,
    asset.lastUpdated,
    tfMeta.tf,
    tfMeta.htf,
    tfMeta.htfLabel,
    strictMode,
  ]);

  const activeSignal = useMemo(() => {
    if (!aiSignalsEnabled || !assetValid) return null;
    return ohlcSignal ?? generateAiSignalFromQuote(asset);
  }, [aiSignalsEnabled, assetValid, ohlcSignal, asset]);

  useEffect(() => {
    onSignalChangeRef.current?.(aiSignalsEnabled ? activeSignal : null);
  }, [aiSignalsEnabled, activeSignal]);

  useEffect(() => {
    if (!aiSignalsEnabled || !activeSignal) return;
    if (activeSignal.action !== 'HOLD' && activeSignal.confidence >= 66) {
      pushSignalAlertFromSuggestion(activeSignal);
    }
  }, [aiSignalsEnabled, activeSignal, pushSignalAlertFromSuggestion]);

  if (!aiSignalsEnabled) return null;

  const isDark = surface === 'dark';

  if (!activeSignal) {
    return (
      <section
        className={`rounded-2xl border p-4 text-xs flex flex-wrap items-center justify-between gap-2 ${
          isDark
            ? 'bg-[#111622] border-white/15 text-slate-300'
            : 'bg-slate-50 border-slate-200 text-slate-600'
        }`}
      >
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
          <span className="font-bold">
            AI Signals ON · {loadingOhlc ? 'Analyzing valid market data...' : 'Waiting for valid market data'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setAiSignalsEnabled(false)}
          className="text-[11px] font-bold text-red-500 hover:text-red-600"
        >
          Turn OFF
        </button>
      </section>
    );
  }

  const meta = getActionMeta(activeSignal.action);
  const Icon = meta.Icon;

  return (
    <section
      aria-label={`AI Signal Suggestion for ${asset.symbol}`}
      className={`rounded-2xl border overflow-hidden ${
        isDark
          ? 'bg-[#111622] border-emerald-500/30 text-slate-100'
          : 'bg-white border-emerald-200 text-slate-900 shadow-sm'
      }`}
    >
      <div className={`h-1 w-full ${meta.stripe}`} />
      <div className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="text-sm font-extrabold">AI Smart Signal · {asset.symbol}</span>
            <span
              className={`px-2.5 py-0.5 rounded-md text-xs font-extrabold font-mono inline-flex items-center gap-1 ${
                isDark ? meta.darkBadge : meta.badge
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {meta.label} · {activeSignal.confidence}%
            </span>
            <span className={`text-[10.5px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {activeSignal.source === 'ohlc'
                ? `OHLC Analysis (${activeSignal.timeframeLabel})`
                : 'Live Quote Analysis'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAiSignalsEnabled(false)}
            className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
              isDark
                ? 'bg-red-500/20 hover:bg-red-500/30 text-red-200'
                : 'bg-red-50 hover:bg-red-100 text-red-600 border border-red-200'
            }`}
          >
            <Power className="w-3 h-3" />
            <span>Turn OFF</span>
          </button>
        </div>

        {/* Timeframe picker & Normal/Strict confluence switch */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="AI Signal Timeframe">
            {SIGNAL_TIMEFRAMES.map((opt) => {
              const active = selectedTf === opt.tf;
              return (
                <button
                  key={opt.tf}
                  type="button"
                  onClick={() => setSelectedTf(opt.tf)}
                  className={`px-2 py-1 rounded-md text-[10.5px] font-mono font-bold border transition-colors ${
                    active
                      ? isDark
                        ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200'
                        : 'bg-slate-900 border-slate-900 text-white'
                      : isDark
                        ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {opt.tf}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setStrictMode((v) => !v)}
            aria-pressed={strictMode}
            className={`px-2.5 py-1 rounded-md text-[10.5px] font-bold border inline-flex items-center gap-1 transition-colors ${
              strictMode
                ? isDark
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-800'
                : isDark
                  ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="w-3 h-3" />
            <span>
              {strictMode
                ? isHindi
                  ? 'Strict मोड: ON'
                  : 'Strict Mode: ON'
                : isHindi
                  ? 'Normal मोड'
                  : 'Normal Mode'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums" dir="ltr">
          <div
            className={`rounded-xl p-2.5 border ${
              isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="text-[10px] font-sans opacity-70">{isHindi ? 'एंट्री ज़ोन' : 'Entry Zone'}</div>
            <div className="font-extrabold mt-0.5">
              {formatNativeAssetPrice({
                market: activeSignal.market,
                nativeCurrency: activeSignal.nativeCurrency,
                symbol: activeSignal.symbol,
                priceNative: activeSignal.suggestedEntry,
              })}
            </div>
          </div>
          <div
            className={`rounded-xl p-2.5 border ${
              isDark ? 'bg-red-500/10 border-red-400/20' : 'bg-red-50 border-red-100'
            }`}
          >
            <div className="text-[10px] font-sans text-red-600/80">{isHindi ? 'स्टॉप-लॉस (SL)' : 'Stop-Loss (SL)'}</div>
            <div className="font-extrabold text-red-600 mt-0.5">
              {formatNativeAssetPrice({
                market: activeSignal.market,
                nativeCurrency: activeSignal.nativeCurrency,
                symbol: activeSignal.symbol,
                priceNative: activeSignal.suggestedStopLoss,
              })}
            </div>
          </div>
          <div
            className={`rounded-xl p-2.5 border ${
              isDark ? 'bg-emerald-500/10 border-emerald-400/20' : 'bg-emerald-50 border-emerald-100'
            }`}
          >
            <div className="text-[10px] font-sans text-emerald-700/80">{isHindi ? 'टारगेट 1 (T1)' : 'Target 1 (T1)'}</div>
            <div className="font-extrabold text-emerald-600 mt-0.5">
              {formatNativeAssetPrice({
                market: activeSignal.market,
                nativeCurrency: activeSignal.nativeCurrency,
                symbol: activeSignal.symbol,
                priceNative: activeSignal.suggestedTarget,
              })}
            </div>
          </div>
          <div
            className={`rounded-xl p-2.5 border ${
              isDark ? 'bg-emerald-500/10 border-emerald-400/20' : 'bg-emerald-50/70 border-emerald-100'
            }`}
          >
            <div className="text-[10px] font-sans text-emerald-700/80">{isHindi ? 'टारगेट 2 (T2)' : 'Target 2 (T2)'}</div>
            <div className="font-extrabold text-emerald-600 mt-0.5">
              {formatNativeAssetPrice({
                market: activeSignal.market,
                nativeCurrency: activeSignal.nativeCurrency,
                symbol: activeSignal.symbol,
                priceNative: activeSignal.suggestedTarget2 ?? activeSignal.suggestedTarget,
              })}
            </div>
          </div>
        </div>

        {(activeSignal.higherTfTrend ||
          activeSignal.isSideways ||
          activeSignal.volumeConfirmed !== undefined ||
          activeSignal.backtest) && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
            {activeSignal.higherTfTrend && (
              <span
                className={`px-2 py-0.5 rounded-md border ${
                  activeSignal.higherTfTrend === 'UP'
                    ? isDark
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : activeSignal.higherTfTrend === 'DOWN'
                      ? isDark
                        ? 'bg-red-500/15 border-red-400/30 text-red-300'
                        : 'bg-red-50 border-red-200 text-red-700'
                      : isDark
                        ? 'bg-white/5 border-white/10 text-slate-300'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                {activeSignal.higherTfLabel || '1h'}:{' '}
                {activeSignal.higherTfTrend === 'UP'
                  ? isHindi
                    ? 'अपट्रेंड ↑'
                    : 'Uptrend ↑'
                  : activeSignal.higherTfTrend === 'DOWN'
                    ? isHindi
                      ? 'डाउनट्रेंड ↓'
                      : 'Downtrend ↓'
                    : isHindi
                      ? 'फ़्लैट'
                      : 'Flat'}
              </span>
            )}
            {activeSignal.isSideways && (
              <span
                className={`px-2 py-0.5 rounded-md border ${
                  isDark
                    ? 'bg-amber-500/15 border-amber-400/30 text-amber-300'
                    : 'bg-amber-50 border-amber-200 text-amber-700'
                }`}
              >
                {isHindi ? 'साइडवेज़ बाज़ार' : 'Sideways'}
                {activeSignal.adxValue !== null && activeSignal.adxValue !== undefined
                  ? ` · ADX ${activeSignal.adxValue}`
                  : ''}
              </span>
            )}
            {!activeSignal.isSideways &&
              activeSignal.adxValue !== null &&
              activeSignal.adxValue !== undefined && (
                <span
                  className={`px-2 py-0.5 rounded-md border font-mono ${
                    isDark
                      ? 'bg-white/5 border-white/10 text-slate-300'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  ADX {activeSignal.adxValue}
                </span>
              )}
            {activeSignal.volumeConfirmed === true && (
              <span
                className={`px-2 py-0.5 rounded-md border ${
                  isDark
                    ? 'bg-blue-500/15 border-blue-400/30 text-blue-300'
                    : 'bg-blue-50 border-blue-200 text-blue-700'
                }`}
              >
                {isHindi ? 'मज़बूत वॉल्यूम ✓' : 'Strong Volume ✓'}
              </span>
            )}
            {activeSignal.supertrendDir && (
              <span
                className={`px-2 py-0.5 rounded-md border ${
                  activeSignal.supertrendDir === 'UP'
                    ? isDark
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : isDark
                      ? 'bg-red-500/15 border-red-400/30 text-red-300'
                      : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                Supertrend: {activeSignal.supertrendDir === 'UP' ? 'UP ↑' : 'DOWN ↓'}
              </span>
            )}
            {activeSignal.rsiDivergence && (
              <span
                className={`px-2 py-0.5 rounded-md border ${
                  activeSignal.rsiDivergence === 'BULLISH'
                    ? isDark
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : isDark
                      ? 'bg-orange-500/15 border-orange-400/30 text-orange-300'
                      : 'bg-orange-50 border-orange-200 text-orange-700'
                }`}
              >
                {activeSignal.rsiDivergence === 'BULLISH'
                  ? isHindi
                    ? 'RSI बुलिश डायवर्जेंस'
                    : 'RSI Bull Div'
                  : isHindi
                    ? 'RSI बेयरिश डायवर्जेंस'
                    : 'RSI Bear Div'}
              </span>
            )}
            {activeSignal.backtest && (
              <span
                className={`px-2 py-0.5 rounded-md border font-mono ${
                  isDark
                    ? 'bg-purple-500/15 border-purple-400/30 text-purple-200'
                    : 'bg-purple-50 border-purple-200 text-purple-700'
                }`}
                title="Rolling accuracy calculated from prior closed candles on this chart"
              >
                {isHindi ? 'पिछला स्कोर' : 'History'}: {activeSignal.backtest.winRate}% (
                {activeSignal.backtest.wins}/{activeSignal.backtest.totalTrades})
              </span>
            )}
          </div>
        )}

        {/* Quick 1-tap actions (never execute trades automatically) */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {onApplyTrade && activeSignal.action !== 'HOLD' && (
            <button
              type="button"
              onClick={() =>
                onApplyTrade(activeSignal.action === 'SELL' ? 'SELL' : 'BUY', {
                  orderType: 'MARKET',
                  stopLossNative: activeSignal.suggestedStopLoss,
                  takeProfitNative: activeSignal.suggestedTarget,
                  sourceTag: 'AI_SIGNAL',
                  aiMeta: {
                    action: activeSignal.action === 'SELL' ? 'SELL' : 'BUY',
                    timeframe: selectedTf,
                    confidence: activeSignal.confidence,
                  },
                })
              }
              className={`min-h-[34px] px-3 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                activeSignal.action === 'SELL'
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>
                {isHindi
                  ? `Demo ${activeSignal.action} में SL/T1 भरें`
                  : `Apply ${activeSignal.action} SL/T1 to Demo`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              addAlert({
                market: asset.market,
                symbol: asset.symbol,
                name: asset.name,
                currency: chartCurrency,
                condition: activeSignal.action === 'SELL' ? 'PRICE_BELOW' : 'PRICE_ABOVE',
                targetValue: activeSignal.suggestedTarget,
                sound: true,
              });
              setAlertSaved(true);
              if (alertTimerRef.current !== null) {
                window.clearTimeout(alertTimerRef.current);
              }
              alertTimerRef.current = window.setTimeout(() => {
                setAlertSaved(false);
                alertTimerRef.current = null;
              }, 3000);
            }}
            className={`min-h-[34px] px-3 rounded-lg text-[11px] font-bold border inline-flex items-center gap-1.5 transition-colors ${
              alertSaved
                ? isDark
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                : isDark
                  ? 'bg-white/5 hover:bg-white/10 border-white/15 text-slate-200'
                  : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800'
            }`}
          >
            {alertSaved ? <Check className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
            <span>
              {alertSaved
                ? isHindi
                  ? 'T1 अलर्ट लग गया ✓'
                  : 'T1 Alert Set ✓'
                : isHindi
                  ? 'T1 पर अलर्ट लगाएँ'
                  : 'Alert at Target 1'}
            </span>
          </button>
        </div>

        {(isHindi && activeSignal.reasonsHi && activeSignal.reasonsHi.length > 0
          ? activeSignal.reasonsHi
          : activeSignal.reasons
        ).length > 0 && (
          <ul className={`text-[11px] space-y-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            {(isHindi && activeSignal.reasonsHi && activeSignal.reasonsHi.length > 0
              ? activeSignal.reasonsHi
              : activeSignal.reasons
            ).map((r, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${meta.stripe}`} />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        )}

        <div
          className={`text-[10.5px] pt-2 border-t flex items-center gap-1.5 ${
            isDark ? 'border-white/10 text-slate-400' : 'border-slate-100 text-slate-500'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span>
            {isHindi
              ? 'यह सिर्फ़ सीखने व विश्लेषण के लिए सुझाव है — ऐप अपने आप कोई ट्रेड नहीं लगाता।'
              : 'Suggestion only — Stock View 360 AI never executes real or demo trades automatically.'}
          </span>
        </div>
      </div>
    </section>
  );
};

/**
 * Dedicated Settings control card for AI Smart Buy & Sell Signals.
 */
export const AiSignalsSettingsCard: React.FC = () => {
  const { aiSignalsEnabled, toggleAiSignals } = useAiSignals();
  const { language } = useLanguage();
  const isHindi = language === 'hi';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Sparkles
            className={`w-5 h-5 shrink-0 ${aiSignalsEnabled ? 'text-emerald-600' : 'text-slate-500'}`}
          />
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              {isHindi ? 'AI स्मार्ट Buy और Sell सिग्नल्स' : 'AI Smart Buy & Sell Signals'}
            </h2>
            <p className="text-xs text-slate-500">
              {isHindi
                ? 'हर नए यूज़र के लिए डिफ़ॉल्ट रूप से OFF · सामान्य चार्ट व ट्रेडिंग से अलग'
                : 'OFF by default for every customer · Separate from normal charts & trading'}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold border ${
            aiSignalsEnabled
              ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
              : 'bg-slate-100 border-slate-200 text-slate-600'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              aiSignalsEnabled ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
            }`}
          />
          {aiSignalsEnabled ? 'ON' : 'OFF'}
        </span>
      </div>

      <div className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <p className="text-xs font-semibold text-slate-800">
            {aiSignalsEnabled
              ? isHindi
                ? 'AI Signals अभी सभी 5 मार्केट सेक्शन में चालू (ON) है।'
                : 'AI Signals are currently ON across all 5 market sections.'
              : isHindi
                ? 'AI Signals अभी बंद (OFF) है। कोई भी सिग्नल, अलर्ट या नोटिफिकेशन नहीं बनेगा।'
                : 'AI Signals are currently OFF. No signals, alerts, or notifications are generated.'}
          </p>
          <p className="text-xs text-slate-500">
            {isHindi
              ? 'सही मार्केट डेटा के आधार पर केवल सुझाव (BUY / SELL / HOLD)। यह फ़ीचर असली या डेमो ट्रेड अपने आप नहीं लगाता और आपकी पसंद ऐप दोबारा खोलने पर भी याद रखता है।'
              : 'Suggestions only (BUY / SELL / HOLD) based on valid market data. This feature never places real or demo trades automatically. Your choice is saved and restored when you reopen the app.'}
          </p>
        </div>

        <button
          type="button"
          onClick={toggleAiSignals}
          aria-pressed={aiSignalsEnabled}
          className={`min-h-[42px] px-4 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 shrink-0 transition-colors ${
            aiSignalsEnabled
              ? 'bg-red-600 hover:bg-red-700 text-white'
              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
          }`}
        >
          <Power className="w-4 h-4" />
          <span>
            {aiSignalsEnabled
              ? isHindi
                ? 'AI Signals बंद (OFF) करें'
                : 'Turn AI Signals OFF'
              : isHindi
                ? 'AI Signals चालू (ON) करें'
                : 'Turn AI Signals ON'}
          </span>
        </button>
      </div>
    </section>
  );
};

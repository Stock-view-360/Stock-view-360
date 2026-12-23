import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Minus,
  Power,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useAiSignals } from '../context/AiSignalsContext.tsx';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { getFallbackChart } from '../lib/clientMarketFallback.ts';
import type { ChartFeedResponse, MarketAsset, MarketId } from '../types/market.ts';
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

  const signal = useMemo(() => {
    if (!aiSignalsEnabled || !isValidMarketAssetForSignal(asset)) return null;
    return generateAiSignalFromQuote(asset);
  }, [aiSignalsEnabled, asset]);

  if (!aiSignalsEnabled || !signal) return null;

  const meta = getActionMeta(signal.action);
  const Icon = meta.Icon;
  const isDark = surface === 'dark';

  const actionHint =
    signal.action === 'BUY'
      ? 'Buy suggestion'
      : signal.action === 'SELL'
        ? 'Sell suggestion'
        : 'Wait / Hold';

  return (
    <div
      className={`inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-2 py-1 text-[10px] font-bold ${
        isDark ? meta.darkBadge : meta.badge
      } ${className}`}
      title={`AI ${actionHint} (${signal.confidence}%) — Suggestion only, no auto-trade`}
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
            {subtitle || 'Educational BUY, SELL & HOLD suggestions from valid market data · No auto-trade'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {(['ALL', 'BUY', 'SELL', 'HOLD'] as const).map((tab) => {
            const count = tab === 'ALL' ? computed.list.length : computed.counts[tab];
            const active = filter === tab;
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
                {tab} ({count})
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
            <span>Turn OFF</span>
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
            <p className="text-xs font-bold">Waiting for valid market data</p>
            <p className="text-[11px] opacity-80">
              AI Signals are shown only when verified live prices are available.
            </p>
          </div>
        ) : visibleSignals.length === 0 ? (
          <p className={`text-xs text-center py-4 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            No {filter} suggestions in the current snapshot.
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
                        <div className="font-sans opacity-70">Ref Entry</div>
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
                        <div className="font-sans opacity-70">Stop Zone</div>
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
                        <div className="font-sans opacity-70">Target</div>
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

                    {sig.reasons[0] && (
                      <p className={`text-[11px] leading-snug ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        {sig.reasons[0]}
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
            AI provides suggestions only — never executes real or demo trades automatically.
          </span>
          <span className="font-semibold">Customer controlled</span>
        </div>
      </div>
    </section>
  );
};

interface AiSignalAssetCardProps {
  asset: MarketAsset;
  surface?: 'light' | 'dark';
}

/**
 * Isolated Asset Details AI Signal suggestion card using real OHLC candles (when available)
 * or valid live quote data. Completely unmounted and does ZERO fetches while AI Signals is OFF.
 */
export const AiSignalAssetCard: React.FC<AiSignalAssetCardProps> = ({
  asset,
  surface = 'light',
}) => {
  const { aiSignalsEnabled, setAiSignalsEnabled, pushSignalAlertFromSuggestion } = useAiSignals();
  const [ohlcSignal, setOhlcSignal] = useState<AiSignalSuggestion | null>(null);
  const [loadingOhlc, setLoadingOhlc] = useState(false);

  const assetValid = isValidMarketAssetForSignal(asset);
  const chartCurrency: 'INR' | 'USD' | 'FX' =
    asset.nativeCurrency === 'INR' ? 'INR' : asset.nativeCurrency === 'FX' ? 'FX' : 'USD';

  useEffect(() => {
    // Hard guard: never fetch or generate signals while OFF
    if (!aiSignalsEnabled || !assetValid) {
      setOhlcSignal(null);
      setLoadingOhlc(false);
      return;
    }

    let cancelled = false;
    setLoadingOhlc(true);

    const load = async () => {
      try {
        let feed: ChartFeedResponse | null = null;
        if (hasConfiguredBackend()) {
          try {
            const res = await fetch(
              apiUrl(
                `/api/chart/${asset.market}/${encodeURIComponent(asset.symbol)}?timeframe=15m&currency=${chartCurrency}`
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
          feed = await getFallbackChart(asset.market, asset.symbol, '15m', chartCurrency);
        }
        if (cancelled) return;
        const computed = feed?.points ? generateAiSignalFromCandles(asset, feed.points, '15m') : null;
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
  }, [aiSignalsEnabled, assetValid, asset.market, asset.symbol, chartCurrency, asset.priceNative, asset.lastUpdated]);

  const activeSignal = useMemo(() => {
    if (!aiSignalsEnabled || !assetValid) return null;
    return ohlcSignal ?? generateAiSignalFromQuote(asset);
  }, [aiSignalsEnabled, assetValid, ohlcSignal, asset]);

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

        <div className="grid grid-cols-3 gap-2.5 text-xs font-mono tabular-nums" dir="ltr">
          <div
            className={`rounded-xl p-2.5 border ${
              isDark ? 'bg-white/5 border-white/10' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="text-[10px] font-sans opacity-70">Suggested Entry</div>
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
            <div className="text-[10px] font-sans text-red-600/80">Stop-Loss Zone</div>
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
            <div className="text-[10px] font-sans text-emerald-700/80">Target Zone</div>
            <div className="font-extrabold text-emerald-600 mt-0.5">
              {formatNativeAssetPrice({
                market: activeSignal.market,
                nativeCurrency: activeSignal.nativeCurrency,
                symbol: activeSignal.symbol,
                priceNative: activeSignal.suggestedTarget,
              })}
            </div>
          </div>
        </div>

        {activeSignal.reasons.length > 0 && (
          <ul className={`text-[11px] space-y-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
            {activeSignal.reasons.map((r, i) => (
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
            Suggestion only — Stock View 360 AI never executes real or demo trades automatically.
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

  return (
    <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Sparkles
            className={`w-5 h-5 shrink-0 ${aiSignalsEnabled ? 'text-emerald-600' : 'text-slate-500'}`}
          />
          <div>
            <h2 className="text-sm font-bold text-slate-900">AI Smart Buy &amp; Sell Signals</h2>
            <p className="text-xs text-slate-500">
              OFF by default for every customer · Separate from normal charts &amp; trading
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
              ? 'AI Signals are currently ON across all 5 market sections.'
              : 'AI Signals are currently OFF. No signals, alerts, or notifications are generated.'}
          </p>
          <p className="text-xs text-slate-500">
            Suggestions only (BUY / SELL / HOLD) based on valid market data. This feature never places real or demo trades automatically. Your choice is saved and restored when you reopen the app.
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
          <span>{aiSignalsEnabled ? 'Turn AI Signals OFF' : 'Turn AI Signals ON'}</span>
        </button>
      </div>
    </section>
  );
};

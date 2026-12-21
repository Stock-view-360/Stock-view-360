import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  CandlestickChart,
  ChevronDown,
  ChevronsRight,
  Clock,
  Crosshair,
  Layers,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  Moon,
  MousePointer2,
  MoveVertical,
  PencilRuler,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Square,
  Sun,
  Target,
  Trash2,
  TrendingUp,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { useTrading } from '../context/TradingContext.tsx';
import { useAdMobOptional } from '../context/AdMobContext.tsx';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { getFallbackChart } from '../lib/clientMarketFallback.ts';
import type {
  ChartFeedResponse,
  ChartPoint,
  ChartTimeframe,
  MarketAsset,
  MarketId,
  OrderType,
} from '../types/market.ts';
import type {
  ChartDraftOrder,
  ChartDrawing,
  ChartDrawingPoint,
  ChartPrefillPayload,
  ChartStyle,
  DrawingToolType,
} from '../types/chartTools.ts';
import {
  formatFxPrice,
  formatInr,
  formatQuoteTimestamp,
  formatSignedInr,
  formatSignedPercent,
  formatUsd,
  sanitizeFirestoreId,
  translateQuoteStatus,
} from '../utils/formatters.ts';
import {
  computeBollingerBands,
  computeEMA,
  computeHeikinAshi,
  computeMACD,
  computeRSI,
  computeSMA,
  computeSupertrend,
  computeVWAP,
  formatCompactVolume,
  getDataFreshnessInfo,
} from '../utils/indicators.ts';
import {
  distToSegment,
  formatChartPriceInput,
  loadChartDrawings,
  resolveDrawingBarIndex,
  saveChartDrawings,
  snapPriceToCandleOHLC,
} from '../utils/chartGeometry.ts';
import { ClosePositionModal } from './ClosePositionModal.tsx';

interface InteractiveChartProps {
  marketId: MarketId;
  symbol: string;
  currency: 'INR' | 'USD' | 'FX';
  asset?: MarketAsset;
  height?: number;
  valueFormat?: 'currency' | 'index';
  timeframes?: ChartTimeframe[];
  livePrice?: number;
  liveChangePercent?: number;
  liveUpdatedAt?: string;
  assetName?: string;
  compact?: boolean;
  initialTimeframe?: ChartTimeframe;
  initialShowMA?: boolean;
  initialShowVolume?: boolean;
  initialShowRSI?: boolean;
  initialShowMACD?: boolean;
  onBuy?: (prefill?: ChartPrefillPayload) => void;
  onSell?: (prefill?: ChartPrefillPayload) => void;
}

const DEFAULT_TIMEFRAMES: ChartTimeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M', '3M', '1Y'];

const BULL_COLOR = '#089981';
const BEAR_COLOR = '#F23645';
const ENTRY_COLOR = '#2962FF';
const MA20_COLOR = '#F59E0B';
const MA50_COLOR = '#38BDF8';
const EMA9_COLOR = '#EC4899';
const EMA21_COLOR = '#14B8A6';
const BB_COLOR = '#6366F1';
const VWAP_COLOR = '#EAB308';
const RSI_COLOR = '#A855F7';
const MACD_LINE_COLOR = '#2962FF';
const MACD_SIGNAL_COLOR = '#FF6D00';
const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

interface PaneRect {
  top: number;
  height: number;
  bottom: number;
}

interface ChartHudState {
  inspectedIdx: number;
  rawMin: number;
  rawMax: number;
  visibleCount: number;
  pannedBack: boolean;
  hoverPrice: number | null;
  hoverY: number | null;
}

interface HitRegion {
  kind:
    | 'draft_entry'
    | 'draft_sl'
    | 'draft_tp'
    | 'pos_sl'
    | 'pos_tp'
    | 'pos_clear_sl'
    | 'pos_clear_tp'
    | 'pos_spawn_sl'
    | 'pos_spawn_tp'
    | 'pos_close'
    | 'pending_cancel'
    | 'axis_plus';
  x: number;
  y: number;
  w: number;
  h: number;
  lineY?: number;
  orderId?: string;
  priceVal?: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

const DEFAULT_TF_MS: Record<ChartTimeframe, number> = {
  '1m': 60_000,
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '30m': 30 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1D': 86_400_000,
  '1W': 7 * 86_400_000,
  '1M': 30 * 86_400_000,
  '3M': 86_400_000,
  '1Y': 7 * 86_400_000,
};

function getDefaultRightOffset(zoomBars: number): number {
  return Math.min(20, Math.max(8, Math.round(zoomBars * 0.24)));
}

function getMinPanBars(zoomBars: number): number {
  return -Math.max(24, Math.round(zoomBars * 0.85));
}

function estimateBarStepMs(pts: ChartPoint[], timeframe: ChartTimeframe): number {
  const N = pts.length;
  if (N >= 2) {
    const start = Math.max(1, N - 12);
    const deltas: number[] = [];
    for (let i = start; i < N; i++) {
      const d = pts[i].timestamp - pts[i - 1].timestamp;
      if (Number.isFinite(d) && d > 0) deltas.push(d);
    }
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      const median = deltas[Math.floor(deltas.length / 2)];
      if (median > 0) return median;
    }
  }
  return DEFAULT_TF_MS[timeframe] || 60_000;
}

function formatProjectedTimeLabel(
  tsMs: number,
  timeframe: ChartTimeframe,
  marketId: MarketId
): string {
  const d = new Date(tsMs);
  const isIntraday = ['1m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe);
  const timeZone =
    marketId === 'india' ? 'Asia/Kolkata' : marketId === 'us' ? 'America/New_York' : 'UTC';
  const locale = marketId === 'us' ? 'en-US' : 'en-IN';
  if (isIntraday) {
    const dayPart = d.toLocaleDateString(locale, { day: '2-digit', month: 'short', timeZone });
    const timePart = d.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone,
    });
    return `${dayPart} ${timePart}`;
  }
  return d.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: timeframe === '1M' || timeframe === '1W' || timeframe === '1Y' ? '2-digit' : undefined,
    timeZone,
  });
}

function formatCandleCountdown(nowMs: number, timeframe: ChartTimeframe): string {
  const tfMs = DEFAULT_TF_MS[timeframe] || 60_000;
  const remMs = Math.max(0, tfMs - (nowMs % tfMs));
  const totalSec = Math.floor(remMs / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hrs = Math.floor((totalSec % 86_400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hrs)}:${pad(mins)}`;
  if (hrs > 0 || timeframe === '1h' || timeframe === '4h' || timeframe === '1D') {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

function formatExchangeClock(nowMs: number, marketId: MarketId): string {
  const d = new Date(nowMs);
  const timeZone =
    marketId === 'india' ? 'Asia/Kolkata' : marketId === 'us' ? 'America/New_York' : 'UTC';
  const suffix = marketId === 'india' ? 'IST' : marketId === 'us' ? 'ET' : 'UTC';
  try {
    const tStr = d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone,
    });
    return `${tStr} ${suffix}`;
  } catch {
    return `${d.toISOString().slice(11, 19)} UTC`;
  }
}

export const InteractiveChart: React.FC<InteractiveChartProps> = ({
  marketId,
  symbol,
  currency,
  asset: assetProp,
  height = 360,
  valueFormat = 'currency',
  timeframes = DEFAULT_TIMEFRAMES,
  livePrice,
  liveChangePercent,
  liveUpdatedAt,
  assetName,
  compact = false,
  initialTimeframe,
  initialShowMA,
  initialShowVolume,
  initialShowRSI,
  initialShowMACD,
  onBuy,
  onSell,
}) => {
  const { t } = useLanguage();
  const {
    isTradingUnlocked,
    account,
    allAssetsMap,
    positions,
    pendingOrders,
    positionMetrics,
    executeDemoOrder,
    updatePositionSlTp,
    cancelPendingOrder,
  } = useTrading();
  const [liveNowMs, setLiveNowMs] = useState<number>(() => Date.now());
  const liveNowRef = useRef<number>(Date.now());

  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [timeframe, setTimeframe] = useState<ChartTimeframe>(
    initialTimeframe && timeframes.includes(initialTimeframe)
      ? initialTimeframe
      : timeframes.includes('5m')
        ? '5m'
        : timeframes[0]
  );
  const [chartStyle, setChartStyle] = useState<ChartStyle>('candle');
  const [showStyleMenu, setShowStyleMenu] = useState(false);
  const [showIndicatorsMenu, setShowIndicatorsMenu] = useState(false);
  const [darkTerminal, setDarkTerminal] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMobileTools, setShowMobileTools] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 && !compact : !compact
  );

  // Technical Indicators
  const [showMA, setShowMA] = useState(initialShowMA ?? true);
  const [showEMA, setShowEMA] = useState(false);
  const [showBB, setShowBB] = useState(false);
  const [showVWAP, setShowVWAP] = useState(false);
  const [showSupertrend, setShowSupertrend] = useState(false);
  const [showAutoSR, setShowAutoSR] = useState(false);
  const [showVolume, setShowVolume] = useState(initialShowVolume ?? true);
  const [showRSI, setShowRSI] = useState(initialShowRSI ?? !compact);
  const [showMACD, setShowMACD] = useState(initialShowMACD ?? !compact);

  // Price Scale & Crosshair
  const [autoScaleY, setAutoScaleY] = useState(true);
  const [logScale, setLogScale] = useState(false);
  const [crosshairLocked, setCrosshairLocked] = useState(false);
  const [magnetEnabled, setMagnetEnabled] = useState(true);

  // Drawing Tools state (persisted per symbol)
  const [activeTool, setActiveTool] = useState<DrawingToolType>('cursor');
  const [drawings, setDrawings] = useState<ChartDrawing[]>(() =>
    loadChartDrawings(marketId, symbol)
  );
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [pendingDrawPt, setPendingDrawPt] = useState<ChartDrawingPoint | null>(null);

  // Chart-Direct Trade Planner (Entry / Buy / Sell / SL / Target lines on chart)
  const [draftOrder, setDraftOrder] = useState<ChartDraftOrder>({
    active: false,
    side: 'BUY',
    orderType: 'MARKET',
    entryPriceChart: 0,
    slPriceChart: null,
    tpPriceChart: null,
    quantity: marketId === 'bitcoin' || marketId === 'crypto' ? '0.05' : '1',
  });
  const [entryPriceText, setEntryPriceText] = useState('');
  const [entryInputFocused, setEntryInputFocused] = useState(false);
  const [submittingChartOrder, setSubmittingChartOrder] = useState(false);
  const [chartToast, setChartToast] = useState<{ ok: boolean; message: string } | null>(null);
  const [showClosePosModal, setShowClosePosModal] = useState(false);

  // Data state
  const [chartData, setChartData] = useState<ChartFeedResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [isLandscapeLocked, setIsLandscapeLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadingOlderRef = useRef(false);
  const hasMoreHistoryRef = useRef(true);
  const maybeLoadOlderRef = useRef<() => void>(() => {});

  // Canvas logical pixel size
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({
    width: 720,
    height,
  });

  // React HUD snapshot synced from Canvas draw loop
  const [hudState, setHudState] = useState<ChartHudState>({
    inspectedIdx: 0,
    rawMin: 0,
    rawMax: 0,
    visibleCount: 0,
    pannedBack: false,
    hoverPrice: null,
    hoverY: null,
  });

  // Load persisted drawings when asset changes
  useEffect(() => {
    setDrawings(loadChartDrawings(marketId, symbol));
    setSelectedDrawingId(null);
    setPendingDrawPt(null);
    setDraftOrder((prev) => ({ ...prev, active: false }));
  }, [marketId, symbol]);

  useEffect(() => {
    saveChartDrawings(marketId, symbol, drawings);
  }, [marketId, symbol, drawings]);

  // Auto-dismiss chart toast
  useEffect(() => {
    if (!chartToast) return;
    const timer = setTimeout(() => setChartToast(null), 4000);
    return () => clearTimeout(timer);
  }, [chartToast]);

  // Resolve full MarketAsset for trading & open position integration
  const resolvedAsset: MarketAsset | undefined = useMemo(() => {
    if (assetProp) {
      const mapped = allAssetsMap.get(sanitizeFirestoreId(assetProp.assetId));
      return mapped && !mapped.quotePending && mapped.priceInr > 0 ? mapped : assetProp;
    }
    const entries = Array.from(allAssetsMap.values());
    return entries.find(
      (a) => a.market === marketId && a.symbol.toUpperCase() === symbol.toUpperCase()
    );
  }, [assetProp, allAssetsMap, marketId, symbol]);

  const openPos = useMemo(() => {
    if (!isTradingUnlocked) return undefined;
    if (resolvedAsset) {
      const byId = positions.find((p) => p.assetId === sanitizeFirestoreId(resolvedAsset.assetId));
      if (byId) return byId;
    }
    return positions.find(
      (p) => p.market === marketId && p.symbol.toUpperCase() === symbol.toUpperCase()
    );
  }, [isTradingUnlocked, resolvedAsset, positions, marketId, symbol]);

  const assetPendingOrders = useMemo(() => {
    if (!isTradingUnlocked) return [];
    const targetId = resolvedAsset ? sanitizeFirestoreId(resolvedAsset.assetId) : '';
    return pendingOrders.filter(
      (o) =>
        (targetId && o.assetId === targetId) ||
        (o.market === marketId && o.symbol.toUpperCase() === symbol.toUpperCase())
    );
  }, [isTradingUnlocked, pendingOrders, resolvedAsset, marketId, symbol]);

  // Currency conversion ratio between chart axis values and native asset order values
  const { nativeToChartRatio, chartToNativeRatio, unitInrPerChartUnit } = useMemo(() => {
    const a = resolvedAsset;
    if (!a || a.priceNative <= 0 || a.priceInr <= 0) {
      return { nativeToChartRatio: 1, chartToNativeRatio: 1, unitInrPerChartUnit: 1 };
    }
    if (currency === a.nativeCurrency || (currency === 'FX' && a.nativeCurrency === 'FX')) {
      return {
        nativeToChartRatio: 1,
        chartToNativeRatio: 1,
        unitInrPerChartUnit: a.priceInr / a.priceNative,
      };
    }
    if (currency === 'INR') {
      const n2c = a.priceInr / a.priceNative;
      return {
        nativeToChartRatio: n2c,
        chartToNativeRatio: n2c > 0 ? 1 / n2c : 1,
        unitInrPerChartUnit: 1,
      };
    }
    // currency === 'USD'
    const usdPrice = a.priceUsd || a.priceNative;
    const n2c = usdPrice / a.priceNative;
    return {
      nativeToChartRatio: n2c,
      chartToNativeRatio: n2c > 0 ? 1 / n2c : 1,
      unitInrPerChartUnit: usdPrice > 0 ? a.priceInr / usdPrice : 1,
    };
  }, [resolvedAsset, currency]);

  // 60fps imperative viewport, price scale, and drag state
  const viewRef = useRef<{
    zoomBars: number;
    panBars: number;
    hoverIdx: number | null;
    hoverRawBarIdx: number | null;
    hoverY: number | null;
    wheelHintActive: boolean;
    autoScaleY: boolean;
    logScale: boolean;
    manualMin: number;
    manualMax: number;
    dragSlChart: number | null;
    dragTpChart: number | null;
  }>({
    zoomBars: compact ? 60 : 88,
    panBars: -getDefaultRightOffset(compact ? 60 : 88),
    hoverIdx: null,
    hoverRawBarIdx: null,
    hoverY: null,
    wheelHintActive: false,
    autoScaleY: true,
    logScale: false,
    manualMin: 0,
    manualMax: 0,
    dragSlChart: null,
    dragTpChart: null,
  });

  viewRef.current.autoScaleY = autoScaleY;
  viewRef.current.logScale = logScale;

  const inertiaRafRef = useRef<number | null>(null);
  const drawRafRef = useRef<number | null>(null);
  const hitRegionsRef = useRef<HitRegion[]>([]);
  const isFullscreenRef = useRef(isFullscreen);
  const crosshairLockedRef = useRef(crosshairLocked);
  isFullscreenRef.current = isFullscreen;
  crosshairLockedRef.current = crosshairLocked;

  // Sync live drag SL/TP state with openPos when not actively dragging
  useEffect(() => {
    viewRef.current.dragSlChart = null;
    viewRef.current.dragTpChart = null;
  }, [openPos?.stopLossNative, openPos?.takeProfitNative, openPos?.assetId]);

  const adMob = useAdMobOptional();

  // Lock page scrolling and suppress AdMob banners/interstitials when fullscreen portal is active
  useEffect(() => {
    const key = `fullscreen_chart_${marketId}_${symbol}`;
    adMob?.setSuppression(key, isFullscreen);
    return () => {
      adMob?.setSuppression(key, false);
    };
  }, [adMob, isFullscreen, marketId, symbol]);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFullscreen]);

  // Escape key closes fullscreen / cancels active drawing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showIndicatorsMenu || showStyleMenu) {
          setShowIndicatorsMenu(false);
          setShowStyleMenu(false);
          return;
        }
        if (pendingDrawPt) {
          setPendingDrawPt(null);
          return;
        }
        if (activeTool !== 'cursor') {
          setActiveTool('cursor');
          return;
        }
        if (isFullscreen) {
          setIsFullscreen(false);
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingId) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        setDrawings((prev) => prev.filter((d) => d.id !== selectedDrawingId));
        setSelectedDrawingId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen, pendingDrawPt, activeTool, selectedDrawingId, showIndicatorsMenu, showStyleMenu]);

  const toggleFullscreen = async () => {
    const orientation =
      typeof screen !== 'undefined'
        ? (screen.orientation as ScreenOrientation & {
            lock?: (mode: string) => Promise<void>;
            unlock?: () => void;
          })
        : undefined;
    if (!isFullscreen) {
      setIsFullscreen(true);
      setShowMobileTools(true);
      viewRef.current.wheelHintActive = true;
      if (compact) {
        setShowRSI(true);
        setShowMACD(true);
      }
      try {
        const docEl = document.documentElement as HTMLElement & {
          requestFullscreen?: () => Promise<void>;
          webkitRequestFullscreen?: () => Promise<void>;
        };
        if (!document.fullscreenElement) {
          if (typeof docEl.requestFullscreen === 'function') {
            await docEl.requestFullscreen();
          } else if (typeof docEl.webkitRequestFullscreen === 'function') {
            await docEl.webkitRequestFullscreen();
          }
        }
      } catch {
        // Android WebView or iOS gracefully uses fixed 100dvh portal fullscreen
      }
      try {
        orientation?.unlock?.();
      } catch {
        // Ignore unsupported orientation API
      }
    } else {
      setIsFullscreen(false);
      setIsLandscapeLocked(false);
      try {
        orientation?.unlock?.();
      } catch {
        // Ignore unsupported orientation API
      }
      try {
        const doc = document as Document & {
          exitFullscreen?: () => Promise<void>;
          webkitExitFullscreen?: () => Promise<void>;
        };
        if (document.fullscreenElement) {
          if (typeof doc.exitFullscreen === 'function') {
            await doc.exitFullscreen();
          } else if (typeof doc.webkitExitFullscreen === 'function') {
            await doc.webkitExitFullscreen();
          }
        }
      } catch {
        // Ignore if not in native fullscreen
      }
    }
  };

  const toggleLandscapeRotation = async () => {
    const orientation =
      typeof screen !== 'undefined'
        ? (screen.orientation as ScreenOrientation & {
            lock?: (mode: string) => Promise<void>;
            unlock?: () => void;
          })
        : undefined;
    if (!isLandscapeLocked) {
      try {
        if (typeof orientation?.lock === 'function') {
          await orientation.lock('landscape');
          setIsLandscapeLocked(true);
          return;
        }
      } catch {
        // Fallback hint below when browser/WebView rejects programmatic lock
      }
      setChartToast({
        ok: true,
        message: 'Auto-rotation ON — rotate your phone sideways for landscape chart',
      });
    } else {
      try {
        orientation?.unlock?.();
      } catch {
        // Ignore
      }
      setIsLandscapeLocked(false);
    }
  };

  useEffect(() => {
    const onOrientationOrFsChange = () => {
      scheduleDrawRef.current();
    };
    window.addEventListener('orientationchange', onOrientationOrFsChange);
    document.addEventListener('fullscreenchange', onOrientationOrFsChange);
    return () => {
      window.removeEventListener('orientationchange', onOrientationOrFsChange);
      document.removeEventListener('fullscreenchange', onOrientationOrFsChange);
    };
  }, []);

  // Load candlestick history from verified backend API
  const loadChart = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        let data: (ChartFeedResponse & { error?: unknown }) | null = null;
        if (hasConfiguredBackend()) {
          try {
            const res = await fetch(
              apiUrl(`/api/chart/${marketId}/${encodeURIComponent(symbol)}?range=${timeframe}&currency=${currency}`)
            );
            const text = await res.text();
            if (text) {
              try {
                data = JSON.parse(text) as ChartFeedResponse & { error?: unknown };
              } catch {
                data = null;
              }
            }
            if (!res.ok || !data || typeof data !== 'object' || !Array.isArray(data.points) || data.points.length === 0) {
              data = null;
            }
          } catch {
            data = null;
          }
        }
        if (!data) {
          data = await getFallbackChart(marketId, symbol, timeframe, currency);
        }
        const validPoints = Array.isArray(data.points)
          ? data.points.filter(
              (p) =>
                p &&
                typeof p.close === 'number' &&
                Number.isFinite(p.close) &&
                typeof p.high === 'number' &&
                Number.isFinite(p.high) &&
                typeof p.low === 'number' &&
                Number.isFinite(p.low) &&
                typeof p.open === 'number' &&
                Number.isFinite(p.open)
            )
          : [];
        const normalized: ChartFeedResponse = { ...data, points: validPoints };
        hasMoreHistoryRef.current =
          normalized.hasMore !== false && validPoints.length >= 20 && normalized.dataSource === 'live';

        if (silent) {
          // Preserve any older history already paginated by the user when silent polling refreshes latest candles
          setChartData((prev) => {
            if (!prev || prev.symbol !== normalized.symbol || prev.timeframe !== normalized.timeframe) {
              return normalized;
            }
            if (prev.points.length === 0 || validPoints.length === 0) return normalized;
            const byTs = new Map<number, ChartPoint>();
            for (const pt of prev.points) byTs.set(pt.timestamp, pt);
            for (const pt of validPoints) byTs.set(pt.timestamp, pt);
            const merged = Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);
            return { ...normalized, points: merged, hasMore: prev.hasMore ?? normalized.hasMore };
          });
        } else {
          setChartData(normalized);
        }

        if (normalized.apiError || validPoints.length === 0) {
          setError(normalized.apiError || t('noChartData'));
        }
        if (!silent) {
          viewRef.current.hoverIdx = null;
          viewRef.current.hoverRawBarIdx = null;
          viewRef.current.hoverY = null;
          setAutoScaleY(true);
          viewRef.current.autoScaleY = true;
          const defaultBars = isFullscreenRef.current ? 75 : compact ? 55 : 85;
          const nextZoom = Math.min(Math.max(validPoints.length, 12), defaultBars);
          viewRef.current.zoomBars = nextZoom;
          viewRef.current.panBars = -getDefaultRightOffset(nextZoom);
        }
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : t('noChartData'));
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [marketId, symbol, timeframe, currency, t, compact]
  );

  // Auto-load older candlestick history when scrolling left toward the beginning
  const loadOlderHistory = useCallback(async () => {
    if (loadingOlderRef.current || !hasMoreHistoryRef.current) return;
    const currentPoints = renderParamsRef.current.points;
    if (currentPoints.length < 5) return;
    const oldestTs = currentPoints[0].timestamp;
    if (!Number.isFinite(oldestTs) || oldestTs <= 0) return;

    loadingOlderRef.current = true;
    setLoadingOlder(true);
    try {
      let data: (ChartFeedResponse & { error?: unknown }) | null = null;
      if (hasConfiguredBackend()) {
        try {
          const res = await fetch(
            apiUrl(
              `/api/chart/${marketId}/${encodeURIComponent(symbol)}?range=${timeframe}&currency=${currency}&before=${Math.floor(oldestTs)}`
            )
          );
          const text = await res.text();
          if (text) {
            try {
              data = JSON.parse(text) as ChartFeedResponse & { error?: unknown };
            } catch {
              data = null;
            }
          }
          if (!res.ok || !data || !Array.isArray(data.points)) {
            data = null;
          }
        } catch {
          data = null;
        }
      }
      if (!data) {
        data = await getFallbackChart(marketId, symbol, timeframe, currency, oldestTs);
      }
      const olderPoints = Array.isArray(data.points)
        ? data.points.filter(
            (p) =>
              p &&
              p.timestamp < oldestTs &&
              typeof p.close === 'number' &&
              Number.isFinite(p.close) &&
              typeof p.high === 'number' &&
              Number.isFinite(p.high) &&
              typeof p.low === 'number' &&
              Number.isFinite(p.low) &&
              typeof p.open === 'number' &&
              Number.isFinite(p.open)
          )
        : [];

      if (olderPoints.length === 0) {
        hasMoreHistoryRef.current = false;
      } else {
        setChartData((prev) => {
          if (!prev || prev.symbol !== symbol || prev.timeframe !== timeframe) return prev;
          const byTs = new Map<number, ChartPoint>();
          for (const pt of olderPoints) byTs.set(pt.timestamp, pt);
          for (const pt of prev.points) byTs.set(pt.timestamp, pt);
          const merged = Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);
          return {
            ...prev,
            hasVolume: prev.hasVolume || olderPoints.some((pt) => typeof pt.volume === 'number' && pt.volume > 0),
            hasMore: data?.hasMore !== false,
            points: merged,
          };
        });
        if (data.hasMore === false) {
          hasMoreHistoryRef.current = false;
        }
      }
    } catch {
      // Keep current candles untouched on pagination failure
    } finally {
      loadingOlderRef.current = false;
      setLoadingOlder(false);
    }
  }, [marketId, symbol, timeframe, currency]);

  maybeLoadOlderRef.current = () => {
    if (loadingOlderRef.current || !hasMoreHistoryRef.current) return;
    const N = renderParamsRef.current.points.length;
    if (N < 15) return;
    const maxPan = Math.max(0, N - viewRef.current.zoomBars);
    if (viewRef.current.panBars >= maxPan - 16) {
      void loadOlderHistory();
    }
  };

  useEffect(() => {
    void loadChart(false);
  }, [loadChart]);

  // Auto-poll intraday feeds every 20s when market is live
  useEffect(() => {
    const isIntraday = ['1m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe);
    if (!isIntraday || chartData?.quoteStatus !== 'live') return;
    const timer = setInterval(() => {
      void loadChart(true);
    }, 20_000);
    return () => clearInterval(timer);
  }, [timeframe, chartData?.quoteStatus, loadChart]);

  // Real-time 1-second clock tick for exchange time & candlestick close countdown (TradingView / Delta style)
  useEffect(() => {
    const tick = setInterval(() => {
      const now = Date.now();
      liveNowRef.current = now;
      setLiveNowMs(now);
      scheduleDrawRef.current();
    }, 1000);
    return () => clearInterval(tick);
  }, []);

  // Merge latest verified livePrice seamlessly into the rightmost active candle
  // Never overwrite a live candlestick feed with a stale demo quote or mismatched price scale (>15% gap)
  const assetIsDemoQuote = assetProp?.dataSource === 'demo' || assetProp?.quoteStatus === 'demo';
  const chartIsLive = chartData?.dataSource === 'live';
  const canMergeLivePrice = useMemo(() => {
    const raw = Array.isArray(chartData?.points) ? chartData.points : [];
    if (raw.length === 0) return false;
    if (typeof livePrice !== 'number' || !Number.isFinite(livePrice) || livePrice <= 0) return false;
    if (chartIsLive && assetIsDemoQuote) return false;
    const lastClose = raw[raw.length - 1].close;
    if (lastClose > 0 && Math.abs(livePrice - lastClose) / lastClose > 0.1) return false;
    return true;
  }, [chartData?.points, livePrice, chartIsLive, assetIsDemoQuote]);

  const points: ChartPoint[] = useMemo(() => {
    const raw = Array.isArray(chartData?.points) ? chartData.points : [];
    if (raw.length === 0) return [];
    if (canMergeLivePrice && typeof livePrice === 'number') {
      const cloned = [...raw];
      const last = cloned[cloned.length - 1];
      cloned[cloned.length - 1] = {
        ...last,
        close: livePrice,
        high: Math.max(last.high, livePrice),
        low: Math.min(last.low, livePrice),
      };
      return cloned;
    }
    return raw;
  }, [chartData?.points, livePrice, canMergeLivePrice]);

  // Display bars (apply Heikin Ashi transform when selected, keep raw OHLC for accurate indicators & SL/TP)
  const displayPoints: ChartPoint[] = useMemo(() => {
    if (chartStyle === 'heikin') {
      return computeHeikinAshi(points);
    }
    return points;
  }, [points, chartStyle]);

  // Compute full-history Technical Indicators
  const indicators = useMemo(() => {
    const closes = points.map((p) => p.close);
    return {
      ma20: computeSMA(closes, 20),
      ma50: computeSMA(closes, 50),
      ema9: computeEMA(closes, 9),
      ema21: computeEMA(closes, 21),
      bb: computeBollingerBands(closes, 20, 2),
      vwap: computeVWAP(points),
      supertrend: computeSupertrend(points, 10, 3),
      rsi14: computeRSI(closes, 14),
      macd: computeMACD(closes, 12, 26, 9),
    };
  }, [points]);

  const hasAnyVolume = useMemo(
    () => points.some((p) => typeof p.volume === 'number' && Number.isFinite(p.volume) && p.volume > 0),
    [points]
  );

  // Price formatting helpers
  const formatVal = useCallback(
    (v: number) => {
      const safeV = typeof v === 'number' && Number.isFinite(v) ? v : 0;
      if (valueFormat === 'index') {
        return new Intl.NumberFormat('en-IN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(safeV);
      }
      if (currency === 'INR') return formatInr(safeV);
      if (currency === 'FX') return formatFxPrice(symbol, safeV);
      return formatUsd(safeV);
    },
    [valueFormat, currency, symbol]
  );

  const formatAxisPrice = useCallback(
    (v: number) => {
      const safeV = typeof v === 'number' && Number.isFinite(v) ? v : 0;
      if (currency === 'FX') return formatFxPrice(symbol, safeV);
      if (valueFormat === 'index') {
        return safeV.toLocaleString('en-IN', { maximumFractionDigits: 1 });
      }
      if (currency === 'INR') {
        return safeV >= 1000
          ? `₹${Math.round(safeV).toLocaleString('en-IN')}`
          : `₹${safeV.toFixed(2)}`;
      }
      return safeV < 1 ? `$${safeV.toFixed(4)}` : safeV < 10 ? `$${safeV.toFixed(3)}` : `$${safeV.toFixed(2)}`;
    },
    [currency, symbol, valueFormat]
  );

  // Effective canvas height & dynamic right axis width
  const extraPaneCount = (showVolume ? 1 : 0) + (showRSI ? 1 : 0) + (showMACD ? 1 : 0);
  const effectiveHeight = useMemo(() => {
    if (isFullscreen) return Math.max(320, containerSize.height);
    const perExtra = compact ? 48 : 64;
    return Math.max(240, height) + extraPaneCount * perExtra;
  }, [isFullscreen, containerSize.height, compact, height, extraPaneCount]);

  const hasCanvas = !loading && !error && points.length > 0;

  // Measure canvas container accurately (including fullscreen portal resize)
  useEffect(() => {
    const el = canvasBoxRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 100) {
        setContainerSize({
          width: Math.round(rect.width),
          height: isFullscreen ? Math.max(300, Math.round(rect.height)) : Math.max(240, height),
        });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [height, isFullscreen, showVolume, showRSI, showMACD, loading, hasCanvas, showMobileTools, draftOrder.active]);

  // Resolve current price & freshness metadata
  const latestCandlePrice = points.length > 0 ? points[points.length - 1].close : undefined;
  const headerPrice =
    canMergeLivePrice && typeof livePrice === 'number'
      ? livePrice
      : latestCandlePrice ??
        (typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0 ? livePrice : undefined);
  const headerPct =
    canMergeLivePrice && typeof liveChangePercent === 'number' && Number.isFinite(liveChangePercent)
      ? liveChangePercent
      : points.length > 1 && points[0].close > 0
        ? ((points[points.length - 1].close - points[0].close) / points[0].close) * 100
        : typeof liveChangePercent === 'number' && Number.isFinite(liveChangePercent)
          ? liveChangePercent
          : 0;
  const headerIsUp = headerPct >= 0;

  // Dynamic right price scale width (wide enough for prices + draggable pill handles)
  const sampleAxisText = formatAxisPrice(headerPrice || (points[0]?.close ?? 100));
  const axisRightW = Math.max(
    containerSize.width < 460 ? 68 : 80,
    Math.min(104, Math.round(sampleAxisText.length * 6.5 + 18))
  );
  const padLeft = 8;
  const padTop = 10;
  const xAxisH = 26;
  const plotW = Math.max(150, containerSize.width - padLeft - axisRightW);
  const totalChartH = Math.max(160, effectiveHeight - padTop - xAxisH);

  // Allocate vertical pane rects (auto-compact sub-panes in short mobile landscape so candles stay tall & legible)
  const paneRects = useMemo(() => {
    const isShortLandscape = isFullscreen && containerSize.height < 460;
    const volW = showVolume ? (isShortLandscape ? 0.14 : 0.15) : 0;
    const rsiW = showRSI ? (isShortLandscape ? 0.12 : 0.16) : 0;
    const macdW = showMACD ? (isShortLandscape ? 0.12 : 0.16) : 0;
    const mainW = Math.max(isShortLandscape ? 0.62 : 0.46, 1 - volW - rsiW - macdW);
    const sum = mainW + volW + rsiW + macdW;

    const gap = isShortLandscape ? 5 : 8;
    const totalGaps = extraPaneCount * gap;
    const usableH = Math.max(120, totalChartH - totalGaps);
    let cursorY = padTop;

    const mainH = usableH * (mainW / sum);
    const main: PaneRect = { top: cursorY, height: mainH, bottom: cursorY + mainH };
    cursorY += mainH + (showVolume || showRSI || showMACD ? gap : 0);

    let vol: PaneRect | null = null;
    if (showVolume) {
      const h = usableH * (volW / sum);
      vol = { top: cursorY, height: h, bottom: cursorY + h };
      cursorY += h + (showRSI || showMACD ? gap : 0);
    }

    let rsi: PaneRect | null = null;
    if (showRSI) {
      const h = usableH * (rsiW / sum);
      rsi = { top: cursorY, height: h, bottom: cursorY + h };
      cursorY += h + (showMACD ? gap : 0);
    }

    let macd: PaneRect | null = null;
    if (showMACD) {
      const h = usableH * (macdW / sum);
      macd = { top: cursorY, height: h, bottom: cursorY + h };
    }

    return { main, vol, rsi, macd };
  }, [totalChartH, extraPaneCount, showVolume, showRSI, showMACD, isFullscreen, containerSize.height]);

  // Open draft trade lines on chart (either at tapped crosshair price or current LTP)
  const openDraftTradeAtPrice = useCallback(
    (priceChart?: number, sideOverride?: 'BUY' | 'SELL') => {
      const refPrice =
        priceChart && Number.isFinite(priceChart) && priceChart > 0
          ? priceChart
          : headerPrice || points[points.length - 1]?.close || 0;
      if (!refPrice || refPrice <= 0) return;

      const ltp = headerPrice || points[points.length - 1]?.close || refPrice;
      const side = sideOverride || draftOrder.side || 'BUY';
      const isNearLtp = Math.abs(refPrice - ltp) / ltp < 0.0025;
      const slMult = side === 'BUY' ? 0.985 : 1.015;
      const tpMult = side === 'BUY' ? 1.03 : 0.97;

      setActiveTool('cursor');
      setPendingDrawPt(null);
      setDraftOrder((prev) => ({
        ...prev,
        active: true,
        side,
        orderType: isNearLtp ? 'MARKET' : 'LIMIT',
        entryPriceChart: refPrice,
        slPriceChart: Number((refPrice * slMult).toFixed(6)),
        tpPriceChart: Number((refPrice * tpMult).toFixed(6)),
      }));
    },
    [headerPrice, points, draftOrder.side]
  );

  // Stop any running kinetic swipe inertia
  const stopInertia = useCallback(() => {
    if (inertiaRafRef.current !== null) {
      cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
  }, []);

  // Keep latest render parameters in a ref for the 60fps Canvas draw loop
  const renderParamsRef = useRef({
    points,
    displayPoints,
    timeframe,
    marketId,
    indicators,
    hasAnyVolume,
    chartStyle,
    darkTerminal,
    showMA,
    showEMA,
    showBB,
    showVWAP,
    showSupertrend,
    showAutoSR,
    showVolume,
    showRSI,
    showMACD,
    width: containerSize.width,
    height: effectiveHeight,
    axisRightW,
    padLeft,
    padTop,
    xAxisH,
    plotW,
    paneRects,
    headerPrice,
    headerIsUp,
    formatAxisPrice,
    drawings,
    selectedDrawingId,
    pendingDrawPt,
    activeTool,
    magnetEnabled,
    draftOrder,
    openPos,
    posMetric: openPos ? positionMetrics[openPos.assetId] : undefined,
    assetPendingOrders,
    nativeToChartRatio,
    chartToNativeRatio,
    unitInrPerChartUnit,
    t,
  });

  renderParamsRef.current = {
    points,
    displayPoints,
    timeframe,
    marketId,
    indicators,
    hasAnyVolume,
    chartStyle,
    darkTerminal,
    showMA,
    showEMA,
    showBB,
    showVWAP,
    showSupertrend,
    showAutoSR,
    showVolume,
    showRSI,
    showMACD,
    width: containerSize.width,
    height: effectiveHeight,
    axisRightW,
    padLeft,
    padTop,
    xAxisH,
    plotW,
    paneRects,
    headerPrice,
    headerIsUp,
    formatAxisPrice,
    drawings,
    selectedDrawingId,
    pendingDrawPt,
    activeTool,
    magnetEnabled,
    draftOrder,
    openPos,
    posMetric: openPos ? positionMetrics[openPos.assetId] : undefined,
    assetPendingOrders,
    nativeToChartRatio,
    chartToNativeRatio,
    unitInrPerChartUnit,
    t,
  };

  // Helper: map scaleMin/scaleMax <-> Y coordinate supporting Linear & Log10
  const mapPriceToY = useCallback(
    (val: number, scaleMin: number, scaleMax: number, mainPane: PaneRect, logMode: boolean) => {
      if (logMode && scaleMin > 0 && scaleMax > scaleMin && val > 0) {
        const lMin = Math.log10(scaleMin);
        const lMax = Math.log10(scaleMax);
        const lSpan = lMax - lMin || 1;
        return mainPane.top + ((lMax - Math.log10(val)) / lSpan) * mainPane.height;
      }
      const span = scaleMax - scaleMin || 1;
      return mainPane.top + ((scaleMax - val) / span) * mainPane.height;
    },
    []
  );

  const mapYToPrice = useCallback(
    (y: number, scaleMin: number, scaleMax: number, mainPane: PaneRect, logMode: boolean) => {
      const ratio = clamp((y - mainPane.top) / Math.max(1, mainPane.height), -1.5, 2.5);
      if (logMode && scaleMin > 0 && scaleMax > scaleMin) {
        const lMin = Math.log10(scaleMin);
        const lMax = Math.log10(scaleMax);
        return Math.pow(10, lMax - ratio * (lMax - lMin));
      }
      const span = scaleMax - scaleMin || 1;
      return scaleMax - ratio * span;
    },
    []
  );

  // Core High-DPI Canvas Draw Function (<1.5ms per frame at 60fps)
  const drawFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const p = renderParamsRef.current;
    const pts = p.displayPoints;
    const rawPts = p.points;
    const N = pts.length;
    const W = p.width;
    const H = p.height;
    if (W <= 0 || H <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const hits: HitRegion[] = [];
    hitRegionsRef.current = hits;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, W, H);

    if (N === 0) {
      ctx.restore();
      return;
    }

    const theme = p.darkTerminal
      ? {
          bg: '#131722',
          gridLine: '#1E222D',
          divider: '#2A2E39',
          axisText: '#9CA3AF',
          crosshair: '#787B86',
          pillText: '#E2E8F0',
          badgeBg: '#1E222D',
        }
      : {
          bg: '#FFFFFF',
          gridLine: '#E2E8F0',
          divider: '#CBD5E1',
          axisText: '#64748B',
          crosshair: '#2563EB',
          pillText: '#0F172A',
          badgeBg: '#F1F5F9',
        };

    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);

    // Viewport bar indices (negative panBars opens future projection space past the latest candle)
    const minBars = Math.min(6, N);
    const zoomBars = clamp(viewRef.current.zoomBars, minBars, N);
    const maxPan = Math.max(0, N - zoomBars);
    const minPan = getMinPanBars(zoomBars);
    const panBars = clamp(viewRef.current.panBars, minPan, maxPan);
    viewRef.current.zoomBars = zoomBars;
    viewRef.current.panBars = panBars;

    const rightIdx = N - panBars;
    const leftIdx = rightIdx - zoomBars;
    const firstVis = Math.max(0, Math.floor(leftIdx));
    const lastVis = Math.min(N - 1, Math.ceil(rightIdx) - 1);
    const barStepMs = estimateBarStepMs(rawPts, p.timeframe);
    const stepW = p.plotW / zoomBars;
    const candleW = Math.max(2, Math.min(18, stepW * 0.68));
    const getBarX = (idx: number) => p.padLeft + (idx + 0.5 - leftIdx) * stepW;

    // Visible price bounds (+ overlays + active trade levels when autoScaleY)
    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (let i = firstVis; i <= lastVis; i++) {
      const pt = pts[i];
      if (pt.low < rawMin) rawMin = pt.low;
      if (pt.high > rawMax) rawMax = pt.high;
      if (p.showMA) {
        const m20 = p.indicators.ma20[i];
        const m50 = p.indicators.ma50[i];
        if (m20 !== null) {
          if (m20 < rawMin) rawMin = m20;
          if (m20 > rawMax) rawMax = m20;
        }
        if (m50 !== null) {
          if (m50 < rawMin) rawMin = m50;
          if (m50 > rawMax) rawMax = m50;
        }
      }
      if (p.showBB) {
        const u = p.indicators.bb.upper[i];
        const l = p.indicators.bb.lower[i];
        if (u !== null && u > rawMax) rawMax = u;
        if (l !== null && l < rawMin) rawMin = l;
      }
    }
    if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
      rawMin = pts[N - 1].low;
      rawMax = pts[N - 1].high;
    }

    let scaleMin: number;
    let scaleMax: number;
    if (viewRef.current.autoScaleY || viewRef.current.manualMax <= viewRef.current.manualMin) {
      // Gently include draft/position SL & TP in auto-fit only if within reasonable 15% range of chart
      let autoLow = rawMin;
      let autoHigh = rawMax;
      const midRef = (rawMin + rawMax) / 2 || 1;
      const includeIfNear = (v: number | null | undefined) => {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
          if (Math.abs(v - midRef) / midRef < 0.18) {
            if (v < autoLow) autoLow = v;
            if (v > autoHigh) autoHigh = v;
          }
        }
      };
      if (p.draftOrder.active) {
        includeIfNear(p.draftOrder.entryPriceChart);
        includeIfNear(p.draftOrder.slPriceChart);
        includeIfNear(p.draftOrder.tpPriceChart);
      }
      if (p.openPos) {
        includeIfNear(p.openPos.avgBuyPriceNative * p.nativeToChartRatio);
        includeIfNear(
          viewRef.current.dragSlChart ??
            (p.openPos.stopLossNative ? p.openPos.stopLossNative * p.nativeToChartRatio : null)
        );
        includeIfNear(
          viewRef.current.dragTpChart ??
            (p.openPos.takeProfitNative ? p.openPos.takeProfitNative * p.nativeToChartRatio : null)
        );
      }
      const span = autoHigh - autoLow;
      const padPrice = span > 0 ? span * 0.1 : Math.max(Math.abs(autoHigh) * 0.015, 0.001);
      scaleMin = autoLow - padPrice;
      scaleMax = autoHigh + padPrice;
      viewRef.current.manualMin = scaleMin;
      viewRef.current.manualMax = scaleMax;
    } else {
      scaleMin = viewRef.current.manualMin;
      scaleMax = viewRef.current.manualMax;
    }

    const logMode = viewRef.current.logScale && scaleMin > 0;
    const getPriceY = (val: number) =>
      mapPriceToY(val, scaleMin, scaleMax, p.paneRects.main, logMode);
    const getYPrice = (y: number) =>
      mapYToPrice(y, scaleMin, scaleMax, p.paneRects.main, logMode);

    const plotRight = p.padLeft + p.plotW;
    const xAxisTop = H - p.xAxisH;

    // Axis Dividers
    ctx.strokeStyle = theme.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(plotRight) + 0.5, 0);
    ctx.lineTo(Math.round(plotRight) + 0.5, xAxisTop);
    ctx.moveTo(0, Math.round(xAxisTop) + 0.5);
    ctx.lineTo(W, Math.round(xAxisTop) + 0.5);
    ctx.stroke();

    // Vertical Time Gridlines & X-Axis Labels (including projected FUTURE timestamps past the latest candle)
    const visibleSpanCount = Math.max(1, Math.ceil(rightIdx) - Math.floor(leftIdx));
    const tickTarget = W < 480 ? 4 : 6;
    ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';

    const drawnTickIdxs = new Set<number>();
    const startTickBar = Math.floor(leftIdx);
    const endTickBar = Math.ceil(rightIdx) - 1;
    for (let k = 0; k < tickTarget; k++) {
      const idx =
        visibleSpanCount <= 1
          ? startTickBar
          : Math.round(startTickBar + (k / (tickTarget - 1)) * (endTickBar - startTickBar));
      if (drawnTickIdxs.has(idx) || idx < 0) continue;
      drawnTickIdxs.add(idx);
      const tx = getBarX(idx);
      if (tx < p.padLeft + 18 || tx > plotRight - 18) continue;

      const isFutureBar = idx >= N;
      ctx.save();
      ctx.strokeStyle = theme.gridLine;
      if (isFutureBar) ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(tx) + 0.5, p.padTop);
      ctx.lineTo(Math.round(tx) + 0.5, xAxisTop);
      ctx.stroke();
      ctx.restore();

      const lblText = isFutureBar
        ? formatProjectedTimeLabel(
            rawPts[N - 1].timestamp + (idx - (N - 1)) * barStepMs,
            p.timeframe,
            p.marketId
          )
        : rawPts[idx].label;
      ctx.fillStyle = isFutureBar ? (p.darkTerminal ? '#64748B' : '#94A3B8') : theme.axisText;
      ctx.textAlign = 'center';
      ctx.fillText(lblText, tx, H - p.xAxisH / 2 + 1);
    }

    // Subtle vertical separator marking the current live candle edge vs open future planning space
    if (panBars < -0.5) {
      const nowEdgeX = getBarX(N - 1) + stepW * 0.5;
      if (nowEdgeX > p.padLeft + 6 && nowEdgeX < plotRight - 6) {
        ctx.save();
        ctx.strokeStyle = p.darkTerminal ? 'rgba(56, 189, 248, 0.28)' : 'rgba(37, 99, 235, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(Math.round(nowEdgeX) + 0.5, p.padTop);
        ctx.lineTo(Math.round(nowEdgeX) + 0.5, xAxisTop);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Horizontal Price Gridlines & Right Y-Axis Ticks
    const yRatios = [0.12, 0.31, 0.5, 0.69, 0.88];
    for (const r of yRatios) {
      const y = p.paneRects.main.top + r * p.paneRects.main.height;
      const val = getYPrice(y);
      ctx.strokeStyle = theme.gridLine;
      ctx.beginPath();
      ctx.moveTo(p.padLeft, Math.round(y) + 0.5);
      ctx.lineTo(plotRight, Math.round(y) + 0.5);
      ctx.stroke();

      ctx.fillStyle = theme.axisText;
      ctx.textAlign = 'left';
      ctx.fillText(p.formatAxisPrice(val), plotRight + 6, y);
    }

    // CLIP MAIN PLOT REGION
    ctx.save();
    ctx.beginPath();
    ctx.rect(p.padLeft, p.paneRects.main.top, p.plotW, p.paneRects.main.height);
    ctx.clip();

    const drawLineSeries = (
      series: (number | null)[],
      yFn: (v: number) => number,
      strokeColor: string,
      widthPx = 1.4
    ) => {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = widthPx;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let penDown = false;
      const startLoop = Math.max(0, firstVis - 1);
      const endLoop = Math.min(N - 1, lastVis + 1);
      for (let i = startLoop; i <= endLoop; i++) {
        const val = series[i];
        if (val === null || !Number.isFinite(val)) {
          penDown = false;
          continue;
        }
        const x = getBarX(i);
        const y = yFn(val);
        if (!penDown) {
          ctx.moveTo(x, y);
          penDown = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    };

    // Bollinger Bands Shaded Channel
    if (p.showBB) {
      const bbU = p.indicators.bb.upper;
      const bbM = p.indicators.bb.middle;
      const bbL = p.indicators.bb.lower;
      const validPoints: Array<{ x: number; yu: number; yl: number }> = [];
      for (let i = Math.max(0, firstVis - 1); i <= Math.min(N - 1, lastVis + 1); i++) {
        const u = bbU[i];
        const l = bbL[i];
        if (u !== null && l !== null) {
          validPoints.push({ x: getBarX(i), yu: getPriceY(u), yl: getPriceY(l) });
        }
      }
      if (validPoints.length > 1) {
        ctx.beginPath();
        validPoints.forEach((vp, k) => {
          if (k === 0) ctx.moveTo(vp.x, vp.yu);
          else ctx.lineTo(vp.x, vp.yu);
        });
        for (let k = validPoints.length - 1; k >= 0; k--) {
          ctx.lineTo(validPoints[k].x, validPoints[k].yl);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(99, 102, 241, 0.09)';
        ctx.fill();
      }
      drawLineSeries(bbU, getPriceY, BB_COLOR, 1.15);
      drawLineSeries(bbM, getPriceY, 'rgba(99, 102, 241, 0.75)', 1.1);
      drawLineSeries(bbL, getPriceY, BB_COLOR, 1.15);
    }

    // Price Action Rendering (Candles / Hollow / Heikin / OHLC Bars / Area)
    const hasVisibleBars = firstVis <= lastVis && firstVis >= 0 && lastVis < N;
    const visFirstClose = hasVisibleBars ? pts[firstVis].close : pts[N - 1].close;
    const visLastClose = hasVisibleBars ? pts[lastVis].close : pts[N - 1].close;
    const visIsUp = visLastClose >= visFirstClose;

    if (p.chartStyle === 'area') {
      if (hasVisibleBars) {
        ctx.beginPath();
        for (let i = firstVis; i <= lastVis; i++) {
          const cx = getBarX(i);
          const cy = getPriceY(pts[i].close);
          if (i === firstVis) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        }
        ctx.strokeStyle = visIsUp ? BULL_COLOR : BEAR_COLOR;
        ctx.lineWidth = 2.2;
        ctx.lineJoin = 'round';
        ctx.stroke();

        const grad = ctx.createLinearGradient(0, p.paneRects.main.top, 0, p.paneRects.main.bottom);
        const baseRgb = visIsUp ? '8,153,129' : '242,54,69';
        grad.addColorStop(0, `rgba(${baseRgb},0.28)`);
        grad.addColorStop(1, `rgba(${baseRgb},0.02)`);
        ctx.lineTo(getBarX(lastVis), p.paneRects.main.bottom);
        ctx.lineTo(getBarX(firstVis), p.paneRects.main.bottom);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }
    } else if (p.chartStyle === 'bars') {
      const tickHalf = Math.max(2, candleW * 0.45);
      for (let i = firstVis; i <= lastVis; i++) {
        const pt = pts[i];
        const cx = getBarX(i);
        const yHigh = getPriceY(pt.high);
        const yLow = getPriceY(pt.low);
        const yOpen = getPriceY(pt.open);
        const yClose = getPriceY(pt.close);
        const color = pt.close >= pt.open ? BULL_COLOR : BEAR_COLOR;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.3, Math.min(2.2, candleW * 0.25));
        ctx.beginPath();
        ctx.moveTo(cx, yHigh);
        ctx.lineTo(cx, yLow);
        ctx.moveTo(cx - tickHalf, yOpen);
        ctx.lineTo(cx, yOpen);
        ctx.moveTo(cx, yClose);
        ctx.lineTo(cx + tickHalf, yClose);
        ctx.stroke();
      }
    } else {
      const isHollowMode = p.chartStyle === 'hollow';
      for (let i = firstVis; i <= lastVis; i++) {
        const pt = pts[i];
        const cx = getBarX(i);
        const yHigh = getPriceY(pt.high);
        const yLow = getPriceY(pt.low);
        const yOpen = getPriceY(pt.open);
        const yClose = getPriceY(pt.close);
        const isBull = pt.close >= pt.open;
        const color = isBull ? BULL_COLOR : BEAR_COLOR;

        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, Math.min(1.8, candleW * 0.22));
        ctx.beginPath();
        ctx.moveTo(cx, yHigh);
        ctx.lineTo(cx, yLow);
        ctx.stroke();

        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));
        if (isHollowMode && isBull) {
          ctx.fillStyle = theme.bg;
          ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);
          ctx.lineWidth = 1.2;
          ctx.strokeRect(cx - candleW / 2, bodyTop, candleW, bodyH);
        } else {
          ctx.fillStyle = color;
          ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);
        }
      }
    }

    // Overlays: MA 20/50, EMA 9/21, VWAP, Supertrend
    if (p.showMA) {
      drawLineSeries(p.indicators.ma20, getPriceY, MA20_COLOR, 1.45);
      drawLineSeries(p.indicators.ma50, getPriceY, MA50_COLOR, 1.45);
    }
    if (p.showEMA) {
      drawLineSeries(p.indicators.ema9, getPriceY, EMA9_COLOR, 1.35);
      drawLineSeries(p.indicators.ema21, getPriceY, EMA21_COLOR, 1.35);
    }
    if (p.showVWAP) {
      drawLineSeries(p.indicators.vwap, getPriceY, VWAP_COLOR, 1.6);
    }
    if (p.showSupertrend) {
      const stLine = p.indicators.supertrend.line;
      const stDir = p.indicators.supertrend.direction;
      for (let i = Math.max(1, firstVis); i <= Math.min(N - 1, lastVis); i++) {
        const cur = stLine[i];
        const prev = stLine[i - 1];
        const d = stDir[i];
        if (cur === null || prev === null || d === null || stDir[i - 1] !== d) continue;
        ctx.strokeStyle = d === 1 ? BULL_COLOR : BEAR_COLOR;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(getBarX(i - 1), getPriceY(prev));
        ctx.lineTo(getBarX(i), getPriceY(cur));
        ctx.stroke();
      }
    }

    // Technical Analysis Drawings Rendering
    const renderDrawing = (dr: ChartDrawing, isPreview = false) => {
      const isSelected = dr.id === p.selectedDrawingId;
      ctx.save();
      ctx.strokeStyle = dr.color;
      ctx.lineWidth = isSelected ? 2.2 : 1.5;
      if (isPreview) ctx.setLineDash([4, 3]);

      if (dr.tool === 'hline' && dr.points[0]) {
        const y = getPriceY(dr.points[0].price);
        ctx.beginPath();
        ctx.moveTo(p.padLeft, y);
        ctx.lineTo(plotRight, y);
        ctx.stroke();
      } else if (dr.tool === 'vline' && dr.points[0]) {
        const x = getBarX(resolveDrawingBarIndex(dr.points[0], rawPts));
        ctx.beginPath();
        ctx.moveTo(x, p.paneRects.main.top);
        ctx.lineTo(x, p.paneRects.main.bottom);
        ctx.stroke();
      } else if ((dr.tool === 'trendline' || dr.tool === 'ray') && dr.points.length >= 2) {
        const b1 = resolveDrawingBarIndex(dr.points[0], rawPts);
        const b2 = resolveDrawingBarIndex(dr.points[1], rawPts);
        const x1 = getBarX(b1);
        const y1 = getPriceY(dr.points[0].price);
        const x2 = getBarX(b2);
        const y2 = getPriceY(dr.points[1].price);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        if (dr.tool === 'ray' && Math.abs(x2 - x1) > 1) {
          const slope = (y2 - y1) / (x2 - x1);
          const farX = x2 >= x1 ? plotRight : p.padLeft;
          ctx.lineTo(farX, y1 + slope * (farX - x1));
        } else {
          ctx.lineTo(x2, y2);
        }
        ctx.stroke();
      } else if (dr.tool === 'rect' && dr.points.length >= 2) {
        const x1 = getBarX(resolveDrawingBarIndex(dr.points[0], rawPts));
        const y1 = getPriceY(dr.points[0].price);
        const x2 = getBarX(resolveDrawingBarIndex(dr.points[1], rawPts));
        const y2 = getPriceY(dr.points[1].price);
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.abs(x2 - x1);
        const rh = Math.abs(y2 - y1);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
      } else if (dr.tool === 'fib' && dr.points.length >= 2) {
        const p1 = dr.points[0].price;
        const p2 = dr.points[1].price;
        const xStart = Math.min(
          getBarX(resolveDrawingBarIndex(dr.points[0], rawPts)),
          getBarX(resolveDrawingBarIndex(dr.points[1], rawPts))
        );
        const xEnd = plotRight;
        ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        for (const lvl of FIB_LEVELS) {
          const lvlPrice = p1 + (p2 - p1) * lvl;
          const ly = getPriceY(lvlPrice);
          ctx.strokeStyle = lvl === 0.618 || lvl === 0.5 ? '#F59E0B' : 'rgba(148,163,184,0.7)';
          ctx.lineWidth = lvl === 0.618 || lvl === 0.5 ? 1.4 : 1;
          ctx.setLineDash(lvl === 0 || lvl === 1 ? [] : [4, 3]);
          ctx.beginPath();
          ctx.moveTo(xStart, ly);
          ctx.lineTo(xEnd, ly);
          ctx.stroke();
          ctx.fillStyle = lvl === 0.618 || lvl === 0.5 ? '#F59E0B' : theme.axisText;
          ctx.fillText(
            `${(lvl * 100).toFixed(1)}% (${p.formatAxisPrice(lvlPrice)})`,
            Math.max(p.padLeft + 4, xStart + 4),
            ly - 2
          );
        }
      } else if (dr.tool === 'measure' && dr.points.length >= 2) {
        const b1 = resolveDrawingBarIndex(dr.points[0], rawPts);
        const b2 = resolveDrawingBarIndex(dr.points[1], rawPts);
        const x1 = getBarX(b1);
        const y1 = getPriceY(dr.points[0].price);
        const x2 = getBarX(b2);
        const y2 = getPriceY(dr.points[1].price);
        const diff = dr.points[1].price - dr.points[0].price;
        const pct = dr.points[0].price > 0 ? (diff / dr.points[0].price) * 100 : 0;
        const barsCount = Math.round(Math.abs(b2 - b1));
        const isUp = diff >= 0;
        ctx.fillStyle = isUp ? 'rgba(8,153,129,0.18)' : 'rgba(242,54,69,0.18)';
        ctx.strokeStyle = isUp ? BULL_COLOR : BEAR_COLOR;
        ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
        ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));

        const info = `${diff >= 0 ? '+' : ''}${p.formatAxisPrice(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barsCount} bars`;
        ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
        const tw = ctx.measureText(info).width + 14;
        const bx = clamp((x1 + x2) / 2 - tw / 2, p.padLeft + 4, plotRight - tw - 4);
        const by = clamp(Math.min(y1, y2) - 22, p.paneRects.main.top + 4, p.paneRects.main.bottom - 22);
        ctx.fillStyle = isUp ? BULL_COLOR : BEAR_COLOR;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 18, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(info, bx + tw / 2, by + 9);
      }

      if (isSelected && !isPreview) {
        dr.points.forEach((pt) => {
          const hx = dr.tool === 'hline' ? p.padLeft + p.plotW * 0.5 : getBarX(resolveDrawingBarIndex(pt, rawPts));
          const hy = dr.tool === 'vline' ? p.paneRects.main.top + p.paneRects.main.height * 0.5 : getPriceY(pt.price);
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = ENTRY_COLOR;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(hx, hy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });
      }
      ctx.restore();
    };

    // Auto Support & Resistance Pivot Levels (computed from visible candles)
    if (p.showAutoSR && lastVis - firstVis >= 6) {
      const lows: number[] = [];
      const highs: number[] = [];
      for (let i = Math.max(0, firstVis); i <= Math.min(N - 1, lastVis); i++) {
        const prev = i > 0 ? rawPts[i - 1] : null;
        const next = i < N - 1 ? rawPts[i + 1] : null;
        const cur = rawPts[i];
        if (!prev || !next || (cur.low <= prev.low && cur.low <= next.low)) {
          lows.push(cur.low);
        }
        if (!prev || !next || (cur.high >= prev.high && cur.high >= next.high)) {
          highs.push(cur.high);
        }
      }
      lows.sort((a, b) => a - b);
      highs.sort((a, b) => b - a);

      const pickDistinct = (arr: number[], maxCount: number): number[] => {
        const picked: number[] = [];
        const span = Math.max(1e-9, rawMax - rawMin);
        for (const v of arr) {
          if (picked.every((x) => Math.abs(x - v) > span * 0.08)) {
            picked.push(v);
            if (picked.length >= maxCount) break;
          }
        }
        return picked;
      };

      const supports = pickDistinct(lows, 2);
      const resistances = pickDistinct(highs, 2);

      const drawSRLine = (priceVal: number, label: string, color: string) => {
        const ly = getPriceY(priceVal);
        if (ly < p.paneRects.main.top + 4 || ly > p.paneRects.main.bottom - 4) return;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(p.padLeft, ly);
        ctx.lineTo(plotRight, ly);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
        const tag = `${label} ${p.formatAxisPrice(priceVal)}`;
        const tw = ctx.measureText(tag).width + 8;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(p.padLeft + 6, ly - 15, tw, 13, 3);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, p.padLeft + 10, ly - 8.5);
        ctx.restore();
      };

      supports.forEach((s, idx) => drawSRLine(s, `S${idx + 1}`, 'rgba(16, 185, 129, 0.85)'));
      resistances.forEach((r, idx) => drawSRLine(r, `R${idx + 1}`, 'rgba(239, 68, 68, 0.85)'));
    }

    for (const dr of p.drawings) {
      renderDrawing(dr, false);
    }

    // Active 2-click drawing preview following crosshair
    if (
      p.pendingDrawPt &&
      p.activeTool !== 'cursor' &&
      p.activeTool !== 'hline' &&
      p.activeTool !== 'vline' &&
      viewRef.current.hoverIdx !== null &&
      viewRef.current.hoverY !== null
    ) {
      const hoverPrice = getYPrice(viewRef.current.hoverY);
      const hoverIdx = clamp(viewRef.current.hoverIdx, 0, N - 1);
      const previewPrice = p.magnetEnabled
        ? snapPriceToCandleOHLC(hoverIdx, hoverPrice, rawPts)
        : hoverPrice;
      renderDrawing(
        {
          id: '__preview__',
          tool: p.activeTool,
          color: '#38BDF8',
          points: [
            p.pendingDrawPt,
            {
              timestamp: rawPts[hoverIdx].timestamp,
              barIdxFallback: hoverIdx,
              price: previewPrice,
            },
          ],
        },
        true
      );
    }

    // Live Price Horizontal Dashed Line
    if (typeof p.headerPrice === 'number' && p.headerPrice > 0) {
      const liveY = getPriceY(p.headerPrice);
      if (liveY >= p.paneRects.main.top && liveY <= p.paneRects.main.bottom) {
        ctx.save();
        ctx.strokeStyle = p.headerIsUp ? BULL_COLOR : BEAR_COLOR;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(p.padLeft, Math.round(liveY) + 0.5);
        ctx.lineTo(plotRight, Math.round(liveY) + 0.5);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Helper to draw horizontal trading line + interactive draggable pill inside plot
    const drawTradeLine = (opts: {
      priceChart: number;
      color: string;
      dashed?: boolean;
      leftTagText: string;
      rightBtnText?: string;
      rightBtnKind?: HitRegion['kind'];
      extraBtnText?: string;
      extraBtnKind?: HitRegion['kind'];
      handleKind?: HitRegion['kind'];
      draggable?: boolean;
    }) => {
      const y = getPriceY(opts.priceChart);
      if (y < p.paneRects.main.top - 14 || y > p.paneRects.main.bottom + 14) return y;

      ctx.save();
      ctx.strokeStyle = opts.color;
      ctx.lineWidth = 1.6;
      if (opts.dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(p.padLeft, Math.round(y) + 0.5);
      ctx.lineTo(plotRight, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);

      // Pill badge right side inside plot
      ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
      const labelW = ctx.measureText(opts.leftTagText).width + (opts.draggable ? 22 : 12);
      const rightBtnW = opts.rightBtnText ? ctx.measureText(opts.rightBtnText).width + 12 : 0;
      const extraBtnW = opts.extraBtnText ? ctx.measureText(opts.extraBtnText).width + 12 : 0;
      const gapBtn = rightBtnW > 0 ? 4 : 0;
      const gapExtra = extraBtnW > 0 ? 4 : 0;
      const pillH = 22;
      const totalW = labelW + rightBtnW + extraBtnW + gapBtn + gapExtra;
      const pillY = clamp(y - pillH / 2, p.paneRects.main.top + 2, p.paneRects.main.bottom - pillH - 2);
      const startX = Math.max(p.padLeft + 6, plotRight - totalW - 8);

      ctx.fillStyle = opts.color;
      ctx.beginPath();
      ctx.roundRect(startX, pillY, labelW, pillH, 4);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        (opts.draggable ? '⇅ ' : '') + opts.leftTagText,
        startX + 6,
        pillY + pillH / 2 + 0.5
      );

      if (opts.handleKind) {
        // Generous hit area along the whole line + badge for effortless touch dragging
        hits.push({
          kind: opts.handleKind,
          x: p.padLeft,
          y: y - 16,
          w: p.plotW - rightBtnW - extraBtnW - 10,
          h: 32,
          lineY: y,
          priceVal: opts.priceChart,
        });
      }

      let btnCursorX = startX + labelW + gapBtn;
      if (opts.extraBtnText && opts.extraBtnKind) {
        ctx.fillStyle = theme.badgeBg;
        ctx.strokeStyle = opts.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(btnCursorX, pillY, extraBtnW, pillH, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = theme.pillText;
        ctx.textAlign = 'center';
        ctx.fillText(opts.extraBtnText, btnCursorX + extraBtnW / 2, pillY + pillH / 2 + 0.5);
        hits.push({
          kind: opts.extraBtnKind,
          x: btnCursorX - 3,
          y: pillY - 6,
          w: extraBtnW + 6,
          h: pillH + 12,
        });
        btnCursorX += extraBtnW + gapExtra;
      }

      if (opts.rightBtnText && opts.rightBtnKind) {
        ctx.fillStyle = theme.badgeBg;
        ctx.strokeStyle = opts.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(btnCursorX, pillY, rightBtnW, pillH, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = theme.pillText;
        ctx.textAlign = 'center';
        ctx.fillText(opts.rightBtnText, btnCursorX + rightBtnW / 2, pillY + pillH / 2 + 0.5);
        hits.push({
          kind: opts.rightBtnKind,
          x: btnCursorX - 3,
          y: pillY - 6,
          w: rightBtnW + 6,
          h: pillH + 12,
        });
      }

      ctx.restore();
      return y;
    };

    // DRAFT CHART TRADE PLANNER LINES (Entry + SL + Target + Profit/Risk Shaded Zones!)
    if (p.draftOrder.active && p.draftOrder.entryPriceChart > 0) {
      const entryP = p.draftOrder.entryPriceChart;
      const slP = p.draftOrder.slPriceChart;
      const tpP = p.draftOrder.tpPriceChart;
      const yEntry = getPriceY(entryP);
      const qtyNum = Number(p.draftOrder.quantity) || 1;
      const isBuy = p.draftOrder.side === 'BUY';

      if (tpP !== null && tpP > 0) {
        const yTp = getPriceY(tpP);
        ctx.fillStyle = 'rgba(8, 153, 129, 0.10)';
        ctx.fillRect(p.padLeft, Math.min(yEntry, yTp), p.plotW, Math.abs(yTp - yEntry));
      }
      if (slP !== null && slP > 0) {
        const ySl = getPriceY(slP);
        ctx.fillStyle = 'rgba(242, 54, 69, 0.10)';
        ctx.fillRect(p.padLeft, Math.min(yEntry, ySl), p.plotW, Math.abs(ySl - yEntry));
      }

      drawTradeLine({
        priceChart: entryP,
        color: ENTRY_COLOR,
        dashed: p.draftOrder.orderType === 'LIMIT',
        draggable: true,
        handleKind: 'draft_entry',
        leftTagText: `${p.t('entryLineLabel')} (${isBuy ? 'BUY' : 'SELL'} ${p.draftOrder.orderType}) ${p.formatAxisPrice(entryP)}`,
      });

      if (slP !== null && slP > 0) {
        const estPnlInr =
          (isBuy ? slP - entryP : entryP - slP) * qtyNum * p.unitInrPerChartUnit;
        const pct = entryP > 0 ? ((slP - entryP) / entryP) * 100 : 0;
        drawTradeLine({
          priceChart: slP,
          color: BEAR_COLOR,
          dashed: true,
          draggable: true,
          handleKind: 'draft_sl',
          leftTagText: `SL ${p.formatAxisPrice(slP)} (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% · ${formatSignedInr(estPnlInr)})`,
        });
      }

      if (tpP !== null && tpP > 0) {
        const estPnlInr =
          (isBuy ? tpP - entryP : entryP - tpP) * qtyNum * p.unitInrPerChartUnit;
        const pct = entryP > 0 ? ((tpP - entryP) / entryP) * 100 : 0;
        let rrText = '';
        if (slP !== null && Math.abs(entryP - slP) > 0) {
          const rr = Math.abs(tpP - entryP) / Math.abs(entryP - slP);
          rrText = ` · R:R 1:${rr.toFixed(1)}`;
        }
        drawTradeLine({
          priceChart: tpP,
          color: BULL_COLOR,
          dashed: true,
          draggable: true,
          handleKind: 'draft_tp',
          leftTagText: `${p.t('targetLineLabel')} ${p.formatAxisPrice(tpP)} (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% · ${formatSignedInr(estPnlInr)}${rrText})`,
        });
      }
    }

    // ACTIVE OPEN POSITION LINES + DRAGGABLE SL & TP
    if (p.openPos) {
      const entryChart = p.openPos.avgBuyPriceNative * p.nativeToChartRatio;
      const isLong = p.openPos.positionSide === 'LONG';
      const curChart = p.headerPrice || entryChart;
      const pnlInr =
        p.posMetric?.unrealizedPnlInr ??
        (isLong
          ? (curChart - entryChart) * p.openPos.quantity * p.unitInrPerChartUnit
          : (entryChart - curChart) * p.openPos.quantity * p.unitInrPerChartUnit);

      const activeSlChart =
        viewRef.current.dragSlChart ??
        (typeof p.openPos.stopLossNative === 'number' && p.openPos.stopLossNative > 0
          ? p.openPos.stopLossNative * p.nativeToChartRatio
          : null);
      const activeTpChart =
        viewRef.current.dragTpChart ??
        (typeof p.openPos.takeProfitNative === 'number' && p.openPos.takeProfitNative > 0
          ? p.openPos.takeProfitNative * p.nativeToChartRatio
          : null);

      drawTradeLine({
        priceChart: entryChart,
        color: '#0EA5E9',
        leftTagText: `${p.openPos.positionSide} ${p.openPos.quantity} @ ${p.formatAxisPrice(entryChart)} · ${formatSignedInr(pnlInr)}`,
        extraBtnText: activeSlChart ? undefined : p.t('addSlQuick'),
        extraBtnKind: activeSlChart ? undefined : 'pos_spawn_sl',
        rightBtnText: activeTpChart ? '× Close' : `${p.t('addTpQuick')} | ×`,
        rightBtnKind: activeTpChart ? 'pos_close' : 'pos_spawn_tp',
      });

      if (activeSlChart !== null && activeSlChart > 0) {
        const estSlPnl =
          (isLong ? activeSlChart - entryChart : entryChart - activeSlChart) *
          p.openPos.quantity *
          p.unitInrPerChartUnit;
        drawTradeLine({
          priceChart: activeSlChart,
          color: BEAR_COLOR,
          dashed: true,
          draggable: true,
          handleKind: 'pos_sl',
          leftTagText: `SL ${p.formatAxisPrice(activeSlChart)} (${formatSignedInr(estSlPnl)})`,
          rightBtnText: '×',
          rightBtnKind: 'pos_clear_sl',
        });
      }

      if (activeTpChart !== null && activeTpChart > 0) {
        const estTpPnl =
          (isLong ? activeTpChart - entryChart : entryChart - activeTpChart) *
          p.openPos.quantity *
          p.unitInrPerChartUnit;
        drawTradeLine({
          priceChart: activeTpChart,
          color: BULL_COLOR,
          dashed: true,
          draggable: true,
          handleKind: 'pos_tp',
          leftTagText: `${p.t('targetLineLabel')} ${p.formatAxisPrice(activeTpChart)} (${formatSignedInr(estTpPnl)})`,
          rightBtnText: '×',
          rightBtnKind: 'pos_clear_tp',
        });
      }
    }

    // PENDING LIMIT ORDERS
    for (const po of p.assetPendingOrders) {
      const limitNat = po.limitPriceNative || po.priceNative;
      if (!limitNat || limitNat <= 0) continue;
      const limitChart = limitNat * p.nativeToChartRatio;
      const ly = getPriceY(limitChart);
      if (ly < p.paneRects.main.top || ly > p.paneRects.main.bottom) continue;

      ctx.save();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p.padLeft, ly);
      ctx.lineTo(plotRight, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      const text = `LIMIT ${po.side} ${po.quantity} @ ${p.formatAxisPrice(limitChart)}`;
      ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
      const tw = ctx.measureText(text).width + 12;
      const cw = 20;
      const px = Math.max(p.padLeft + 6, plotRight - tw - cw - 12);
      const py = ly - 10;
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.roundRect(px, py, tw, 20, 4);
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px + 6, ly);

      ctx.fillStyle = theme.badgeBg;
      ctx.strokeStyle = '#F59E0B';
      ctx.beginPath();
      ctx.roundRect(px + tw + 3, py, cw, 20, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = theme.pillText;
      ctx.textAlign = 'center';
      ctx.fillText('×', px + tw + 3 + cw / 2, ly);
      hits.push({
        kind: 'pending_cancel',
        orderId: po.id,
        x: px + tw,
        y: py - 4,
        w: cw + 8,
        h: 28,
      });
      ctx.restore();
    }

    ctx.restore(); // End main plot clip

    // RIGHT AXIS TAGS: Draft / Pos SL & TP small price tags + Live Price Tag + Crosshair Tag + "+" Quick Order Button
    const drawAxisTag = (priceVal: number, bg: string, textColor = '#FFFFFF') => {
      const cy = clamp(getPriceY(priceVal), p.paneRects.main.top + 9, p.paneRects.main.bottom - 9);
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(plotRight + 2, cy - 9, p.axisRightW - 4, 18, 3);
      ctx.fill();
      ctx.fillStyle = textColor;
      ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.formatAxisPrice(priceVal), plotRight + 6, cy + 0.5);
    };

    if (p.draftOrder.active) {
      if (p.draftOrder.slPriceChart) drawAxisTag(p.draftOrder.slPriceChart, BEAR_COLOR);
      if (p.draftOrder.tpPriceChart) drawAxisTag(p.draftOrder.tpPriceChart, BULL_COLOR);
      if (p.draftOrder.entryPriceChart) drawAxisTag(p.draftOrder.entryPriceChart, ENTRY_COLOR);
    }
    if (p.openPos) {
      const slC =
        viewRef.current.dragSlChart ??
        (p.openPos.stopLossNative ? p.openPos.stopLossNative * p.nativeToChartRatio : null);
      const tpC =
        viewRef.current.dragTpChart ??
        (p.openPos.takeProfitNative ? p.openPos.takeProfitNative * p.nativeToChartRatio : null);
      if (slC) drawAxisTag(slC, BEAR_COLOR);
      if (tpC) drawAxisTag(tpC, BULL_COLOR);
    }

    if (typeof p.headerPrice === 'number' && p.headerPrice > 0) {
      const tagColor = p.headerIsUp ? BULL_COLOR : BEAR_COLOR;
      drawAxisTag(p.headerPrice, tagColor);
      // Draw TradingView / Delta Exchange-style live candle close countdown badge right below LTP pill
      const mainPane = p.paneRects.main;
      const cy = clamp(getPriceY(p.headerPrice), mainPane.top + 9, mainPane.bottom - 9);
      const countdownStr = formatCandleCountdown(liveNowRef.current, p.timeframe);
      const cdY = cy + 25 <= mainPane.bottom ? cy + 9 : cy - 24;
      const badgeW = p.axisRightW - 4;
      ctx.fillStyle = p.darkTerminal ? '#1E222D' : '#0F172A';
      ctx.beginPath();
      ctx.roundRect(plotRight + 2, cdY, badgeW, 15, 3);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(countdownStr, plotRight + 6, cdY + 8);
    }

    // PANE 2: Volume
    if (p.paneRects.vol) {
      const vp = p.paneRects.vol;
      ctx.strokeStyle = theme.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(vp.top - 4) + 0.5);
      ctx.lineTo(W, Math.round(vp.top - 4) + 0.5);
      ctx.stroke();

      let volMax = 0;
      for (let i = firstVis; i <= lastVis; i++) {
        const v = rawPts[i].volume;
        if (typeof v === 'number' && v > volMax) volMax = v;
      }

      if (p.hasAnyVolume && volMax > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(p.padLeft, vp.top, p.plotW, vp.height);
        ctx.clip();
        for (let i = firstVis; i <= lastVis; i++) {
          const v = rawPts[i].volume;
          if (typeof v !== 'number' || v <= 0) continue;
          const bh = Math.max(1.5, (v / volMax) * (vp.height - 14));
          const cx = getBarX(i);
          const isBull = rawPts[i].close >= rawPts[i].open;
          ctx.fillStyle = isBull ? 'rgba(8,153,129,0.68)' : 'rgba(242,54,69,0.68)';
          ctx.fillRect(cx - candleW / 2, vp.bottom - bh, candleW, bh);
        }
        ctx.restore();
      }

      ctx.fillStyle = theme.axisText;
      ctx.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        p.hasAnyVolume && volMax > 0 ? formatCompactVolume(volMax) : 'N/A',
        plotRight + 6,
        vp.top + 12
      );
    }

    // PANE 3: RSI (14)
    if (p.paneRects.rsi) {
      const rp = p.paneRects.rsi;
      const getRsiY = (val: number) => rp.top + ((100 - clamp(val, 0, 100)) / 100) * rp.height;

      ctx.strokeStyle = theme.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(rp.top - 4) + 0.5);
      ctx.lineTo(W, Math.round(rp.top - 4) + 0.5);
      ctx.stroke();

      const y70 = getRsiY(70);
      const y30 = getRsiY(30);
      ctx.fillStyle = 'rgba(168, 85, 247, 0.08)';
      ctx.fillRect(p.padLeft, y70, p.plotW, Math.max(1, y30 - y70));

      ctx.save();
      ctx.strokeStyle = theme.gridLine;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(p.padLeft, Math.round(y70) + 0.5);
      ctx.lineTo(plotRight, Math.round(y70) + 0.5);
      ctx.moveTo(p.padLeft, Math.round(y30) + 0.5);
      ctx.lineTo(plotRight, Math.round(y30) + 0.5);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = theme.axisText;
      ctx.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('70', plotRight + 6, y70);
      ctx.fillText('30', plotRight + 6, y30);

      ctx.save();
      ctx.beginPath();
      ctx.rect(p.padLeft, rp.top, p.plotW, rp.height);
      ctx.clip();
      drawLineSeries(p.indicators.rsi14, getRsiY, RSI_COLOR, 1.5);
      ctx.restore();
    }

    // PANE 4: MACD (12, 26, 9)
    if (p.paneRects.macd) {
      const mp = p.paneRects.macd;
      ctx.strokeStyle = theme.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(mp.top - 4) + 0.5);
      ctx.lineTo(W, Math.round(mp.top - 4) + 0.5);
      ctx.stroke();

      let maxAbs = 0;
      for (let i = firstVis; i <= lastVis; i++) {
        const m = p.indicators.macd.macd[i];
        const s = p.indicators.macd.signal[i];
        const h = p.indicators.macd.histogram[i];
        if (m !== null) maxAbs = Math.max(maxAbs, Math.abs(m));
        if (s !== null) maxAbs = Math.max(maxAbs, Math.abs(s));
        if (h !== null) maxAbs = Math.max(maxAbs, Math.abs(h));
      }
      const bound = maxAbs > 0 ? maxAbs * 1.15 : 1;
      const getMacdY = (val: number) => mp.top + ((bound - val) / (2 * bound)) * mp.height;
      const zeroY = getMacdY(0);

      ctx.save();
      ctx.strokeStyle = theme.gridLine;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(p.padLeft, Math.round(zeroY) + 0.5);
      ctx.lineTo(plotRight, Math.round(zeroY) + 0.5);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = theme.axisText;
      ctx.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('0', plotRight + 6, zeroY);

      ctx.save();
      ctx.beginPath();
      ctx.rect(p.padLeft, mp.top, p.plotW, mp.height);
      ctx.clip();

      for (let i = firstVis; i <= lastVis; i++) {
        const hVal = p.indicators.macd.histogram[i];
        if (hVal === null || !Number.isFinite(hVal)) continue;
        const yVal = getMacdY(hVal);
        const top = Math.min(zeroY, yVal);
        const bh = Math.max(1, Math.abs(yVal - zeroY));
        ctx.fillStyle = hVal >= 0 ? 'rgba(8,153,129,0.7)' : 'rgba(242,54,69,0.7)';
        ctx.fillRect(getBarX(i) - candleW / 2, top, candleW, bh);
      }

      drawLineSeries(p.indicators.macd.macd, getMacdY, MACD_LINE_COLOR, 1.4);
      drawLineSeries(p.indicators.macd.signal, getMacdY, MACD_SIGNAL_COLOR, 1.4);
      ctx.restore();
    }

    // Crosshair Overlay + Blue Axis Tags + "+" Quick Order Button at Crosshair Price
    const hoverIdx = viewRef.current.hoverIdx;
    const hoverY = viewRef.current.hoverY;
    let hoverPriceOut: number | null = null;
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < N) {
      const activeBarIdx =
        viewRef.current.hoverRawBarIdx !== null ? viewRef.current.hoverRawBarIdx : hoverIdx;
      const cx = clamp(getBarX(activeBarIdx), p.padLeft, plotRight);
      const isFutureHover = activeBarIdx >= N;
      const crosshairLbl = isFutureHover
        ? formatProjectedTimeLabel(
            rawPts[N - 1].timestamp + (activeBarIdx - (N - 1)) * barStepMs,
            p.timeframe,
            p.marketId
          )
        : rawPts[hoverIdx].label;

      ctx.save();
      ctx.strokeStyle = theme.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(cx) + 0.5, p.padTop);
      ctx.lineTo(Math.round(cx) + 0.5, xAxisTop);

      if (hoverY !== null && hoverY >= p.padTop && hoverY <= xAxisTop) {
        ctx.moveTo(p.padLeft, Math.round(hoverY) + 0.5);
        ctx.lineTo(plotRight, Math.round(hoverY) + 0.5);
      }
      ctx.stroke();
      ctx.restore();

      if (
        hoverY !== null &&
        hoverY >= p.paneRects.main.top &&
        hoverY <= p.paneRects.main.bottom
      ) {
        const hoverPriceVal = getYPrice(hoverY);
        hoverPriceOut = hoverPriceVal;

        // Blue price pill on right Y-axis
        ctx.fillStyle = '#2962FF';
        ctx.beginPath();
        ctx.roundRect(plotRight + 2, hoverY - 9, p.axisRightW - 4, 18, 3);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(p.formatAxisPrice(hoverPriceVal), plotRight + 6, hoverY + 0.5);

        // TradingView-style "+" button just inside right edge of main pane to set Entry at that exact price
        const plusSize = 20;
        const plusX = plotRight - plusSize - 4;
        const plusY = hoverY - plusSize / 2;
        ctx.fillStyle = '#2962FF';
        ctx.beginPath();
        ctx.roundRect(plusX, plusY, plusSize, plusSize, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 14px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('+', plusX + plusSize / 2, plusY + plusSize / 2 + 0.5);
        hits.push({
          kind: 'axis_plus',
          x: plusX - 4,
          y: plusY - 4,
          w: plusSize + 8,
          h: plusSize + 8,
          priceVal: hoverPriceVal,
        });
      }

      // Blue date pill on bottom X-axis (shows projected date/time when hovering in future space)
      const lblW = Math.max(58, crosshairLbl.length * 6.4 + 12);
      const lblX = clamp(cx - lblW / 2, p.padLeft, plotRight - lblW);
      ctx.fillStyle = '#2962FF';
      ctx.beginPath();
      ctx.roundRect(lblX, xAxisTop + 2, lblW, 20, 3);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(crosshairLbl, lblX + lblW / 2, H - p.xAxisH / 2 + 1);
    }

    ctx.restore();

    // Update lightweight React HUD
    const inspectedIdx =
      hoverIdx !== null && hoverIdx >= 0 && hoverIdx < N
        ? hoverIdx
        : hasVisibleBars
          ? lastVis
          : N - 1;
    const defaultOffset = getDefaultRightOffset(zoomBars);
    const pannedBack = panBars > 2 || panBars < -defaultOffset - 12;
    setHudState((prev) => {
      if (
        prev.inspectedIdx === inspectedIdx &&
        prev.rawMin === rawMin &&
        prev.rawMax === rawMax &&
        prev.visibleCount === visibleSpanCount &&
        prev.pannedBack === pannedBack &&
        prev.hoverPrice === hoverPriceOut &&
        prev.hoverY === hoverY
      ) {
        return prev;
      }
      return {
        inspectedIdx,
        rawMin,
        rawMax,
        visibleCount: visibleSpanCount,
        pannedBack,
        hoverPrice: hoverPriceOut,
        hoverY,
      };
    });
  }, [mapPriceToY, mapYToPrice]);

  const scheduleDrawRef = useRef<() => void>(() => {});

  const scheduleDraw = useCallback(() => {
    if (drawRafRef.current !== null) return;
    drawRafRef.current = requestAnimationFrame(() => {
      drawRafRef.current = null;
      drawFrame();
    });
  }, [drawFrame]);
  scheduleDrawRef.current = scheduleDraw;

  // Redraw whenever visual state updates
  useEffect(() => {
    if (!hasCanvas) return;
    scheduleDraw();
  }, [
    hasCanvas,
    isFullscreen,
    points,
    displayPoints,
    indicators,
    chartStyle,
    darkTerminal,
    showMA,
    showEMA,
    showBB,
    showVWAP,
    showSupertrend,
    showAutoSR,
    showVolume,
    showRSI,
    showMACD,
    autoScaleY,
    logScale,
    drawings,
    selectedDrawingId,
    pendingDrawPt,
    activeTool,
    draftOrder,
    openPos,
    positionMetrics,
    assetPendingOrders,
    containerSize.width,
    effectiveHeight,
    headerPrice,
    headerIsUp,
    scheduleDraw,
  ]);

  useEffect(() => {
    return () => {
      stopInertia();
      if (drawRafRef.current !== null) cancelAnimationFrame(drawRafRef.current);
    };
  }, [stopInertia]);

  // Kinetic swipe momentum loop
  const startInertia = useCallback(
    (initialVelBarsPerMs: number) => {
      stopInertia();
      let vel = initialVelBarsPerMs;
      let lastTime = performance.now();

      const step = (now: number) => {
        const dt = Math.min(32, Math.max(4, now - lastTime));
        lastTime = now;

        const N = renderParamsRef.current.points.length;
        const maxPan = Math.max(0, N - viewRef.current.zoomBars);
        const minPan = getMinPanBars(viewRef.current.zoomBars);
        const nextPan = viewRef.current.panBars + vel * dt;

        if (nextPan <= minPan || nextPan >= maxPan) {
          viewRef.current.panBars = clamp(nextPan, minPan, maxPan);
          scheduleDraw();
          if (nextPan >= maxPan - 16) maybeLoadOlderRef.current();
          inertiaRafRef.current = null;
          return;
        }

        viewRef.current.panBars = nextPan;
        if (nextPan >= maxPan - 16) maybeLoadOlderRef.current();
        scheduleDraw();

        vel *= Math.pow(0.93, dt / 16);
        if (Math.abs(vel) < 0.002) {
          inertiaRafRef.current = null;
          return;
        }
        inertiaRafRef.current = requestAnimationFrame(step);
      };

      inertiaRafRef.current = requestAnimationFrame(step);
    },
    [stopInertia, scheduleDraw]
  );

  // Convert client coordinates to bar index, canvas coords & main pane price
  const hitTestCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      const p = renderParamsRef.current;
      const N = p.points.length;
      if (!canvas || N === 0) {
        return {
          idx: null,
          rawBarIdx: null,
          y: null,
          relX: 0,
          relY: 0,
          price: null,
          onYAxis: false,
          onXAxis: false,
        };
      }
      const rect = canvas.getBoundingClientRect();
      const rawX = clientX - rect.left;
      const relX = rawX - p.padLeft;
      const relY = clientY - rect.top;
      const zoomBars = clamp(viewRef.current.zoomBars, Math.min(6, N), N);
      const maxPan = Math.max(0, N - zoomBars);
      const minPan = getMinPanBars(zoomBars);
      const panBars = clamp(viewRef.current.panBars, minPan, maxPan);
      const leftIdx = N - panBars - zoomBars;
      const stepW = p.plotW / zoomBars;
      const rawBarIdx = Math.floor(leftIdx + relX / stepW);
      const idx = clamp(rawBarIdx, 0, N - 1);

      const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
      const price = mapYToPrice(
        relY,
        viewRef.current.manualMin,
        viewRef.current.manualMax,
        p.paneRects.main,
        logMode
      );

      const onYAxis = rawX >= p.padLeft + p.plotW && relY <= p.height - p.xAxisH;
      const onXAxis = relY >= p.height - p.xAxisH && rawX <= p.padLeft + p.plotW;

      return { idx, rawBarIdx, y: relY, relX, rawX, price, onYAxis, onXAxis };
    },
    [mapYToPrice]
  );

  // Save SL/TP drag update for open position cleanly to backend + Firestore
  const commitPositionSlTpDrag = useCallback(
    async (kind: 'pos_sl' | 'pos_tp', newPriceChart: number) => {
      if (!openPos) return;
      const newNative = Number((newPriceChart * chartToNativeRatio).toFixed(6));
      const nextSlNative =
        kind === 'pos_sl' ? newNative : openPos.stopLossNative ?? null;
      const nextTpNative =
        kind === 'pos_tp' ? newNative : openPos.takeProfitNative ?? null;

      viewRef.current.dragSlChart = null;
      viewRef.current.dragTpChart = null;
      scheduleDraw();

      const res = await updatePositionSlTp(openPos.assetId, nextSlNative, nextTpNative);
      if (res.ok) {
        setChartToast({
          ok: true,
          message:
            kind === 'pos_sl'
              ? t('slMovedToast', { price: formatAxisPrice(newPriceChart) })
              : t('tpMovedToast', { price: formatAxisPrice(newPriceChart) }),
        });
      } else {
        setChartToast({ ok: false, message: res.message });
      }
    },
    [openPos, chartToNativeRatio, updatePositionSlTp, formatAxisPrice, t, scheduleDraw]
  );

  // Place a Chart Draft Order (Market or Limit + Entry/SL/TP)
  const submitDraftOrderFromChart = useCallback(
    async (sideOverride?: 'BUY' | 'SELL') => {
      const targetSide = sideOverride || draftOrder.side;
      const targetAsset = resolvedAsset;
      if (!targetAsset) {
        if (targetSide === 'BUY' && onBuy) onBuy();
        else if (targetSide === 'SELL' && onSell) onSell();
        return;
      }

      const entryNative = Number((draftOrder.entryPriceChart * chartToNativeRatio).toFixed(6));
      const slNative =
        draftOrder.slPriceChart && draftOrder.slPriceChart > 0
          ? Number((draftOrder.slPriceChart * chartToNativeRatio).toFixed(6))
          : null;
      const tpNative =
        draftOrder.tpPriceChart && draftOrder.tpPriceChart > 0
          ? Number((draftOrder.tpPriceChart * chartToNativeRatio).toFixed(6))
          : null;
      const qtyNum = Number(draftOrder.quantity);

      const prefill: ChartPrefillPayload = {
        orderType: draftOrder.orderType,
        limitPriceNative: draftOrder.orderType === 'LIMIT' ? entryNative : undefined,
        stopLossNative: slNative,
        takeProfitNative: tpNative,
        quantity: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : undefined,
      };

      // If user hasn't unlocked trading yet, open DemoTradeModal prefilled with exact chart setup
      if (!isTradingUnlocked) {
        if (targetSide === 'BUY' && onBuy) {
          onBuy(prefill);
          return;
        }
        if (targetSide === 'SELL' && onSell) {
          onSell(prefill);
          return;
        }
      }

      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        setChartToast({ ok: false, message: t('errInvalidQty') });
        return;
      }

      setSubmittingChartOrder(true);
      try {
        const res = await executeDemoOrder(targetAsset, targetSide, qtyNum, {
          orderType: draftOrder.orderType,
          limitPriceNative: draftOrder.orderType === 'LIMIT' ? entryNative : undefined,
          stopLossNative: slNative,
          takeProfitNative: tpNative,
        });
        setChartToast({ ok: res.ok, message: res.message });
        if (res.ok) {
          setDraftOrder((prev) => ({ ...prev, active: false }));
        }
      } finally {
        setSubmittingChartOrder(false);
      }
    },
    [
      draftOrder,
      resolvedAsset,
      chartToNativeRatio,
      isTradingUnlocked,
      onBuy,
      onSell,
      executeDemoOrder,
      t,
    ]
  );

  // Handle canvas click-tap on interactive pills (Close Pos, Cancel Limit, +SL, +TP, Axis +)
  const handleHitRegionTap = useCallback(
    (region: HitRegion) => {
      if (region.kind === 'axis_plus' && typeof region.priceVal === 'number') {
        openDraftTradeAtPrice(region.priceVal);
        return true;
      }
      if (region.kind === 'pos_close' && openPos) {
        setShowClosePosModal(true);
        return true;
      }
      if (region.kind === 'pos_spawn_sl' && openPos) {
        const entryC = openPos.avgBuyPriceNative * nativeToChartRatio;
        const slC = entryC * (openPos.positionSide === 'LONG' ? 0.985 : 1.015);
        void commitPositionSlTpDrag('pos_sl', slC);
        return true;
      }
      if (region.kind === 'pos_spawn_tp' && openPos) {
        const entryC = openPos.avgBuyPriceNative * nativeToChartRatio;
        const tpC = entryC * (openPos.positionSide === 'LONG' ? 1.025 : 0.975);
        void commitPositionSlTpDrag('pos_tp', tpC);
        return true;
      }
      if (region.kind === 'pos_clear_sl' && openPos) {
        void updatePositionSlTp(openPos.assetId, null, openPos.takeProfitNative ?? null).then((res) => {
          setChartToast({ ok: res.ok, message: res.message });
        });
        return true;
      }
      if (region.kind === 'pos_clear_tp' && openPos) {
        void updatePositionSlTp(openPos.assetId, openPos.stopLossNative ?? null, null).then((res) => {
          setChartToast({ ok: res.ok, message: res.message });
        });
        return true;
      }
      if (region.kind === 'pending_cancel' && region.orderId) {
        void cancelPendingOrder(region.orderId).then((res) => {
          setChartToast({ ok: res.ok, message: res.message });
        });
        return true;
      }
      return false;
    },
    [
      openDraftTradeAtPrice,
      openPos,
      nativeToChartRatio,
      commitPositionSlTpDrag,
      updatePositionSlTp,
      cancelPendingOrder,
    ]
  );

  // Button Zoom & Reset Controls
  const handleZoomIn = () => {
    const N = points.length;
    if (N <= 6) return;
    stopInertia();
    viewRef.current.zoomBars = Math.max(Math.min(6, N), viewRef.current.zoomBars * 0.72);
    scheduleDraw();
  };

  const handleZoomOut = () => {
    const N = points.length;
    if (N === 0) return;
    stopInertia();
    viewRef.current.zoomBars = Math.min(N, Math.max(viewRef.current.zoomBars + 6, viewRef.current.zoomBars * 1.38));
    scheduleDraw();
  };

  const handleResetZoom = () => {
    stopInertia();
    const N = points.length;
    viewRef.current.hoverIdx = null;
    viewRef.current.hoverRawBarIdx = null;
    viewRef.current.hoverY = null;
    setAutoScaleY(true);
    viewRef.current.autoScaleY = true;
    const nextZoom = Math.min(Math.max(N, 12), isFullscreen ? 75 : compact ? 55 : 85);
    viewRef.current.zoomBars = nextZoom;
    viewRef.current.panBars = -getDefaultRightOffset(nextZoom);
    scheduleDraw();
  };

  const handleJumpToLatest = () => {
    stopInertia();
    viewRef.current.panBars = -getDefaultRightOffset(viewRef.current.zoomBars);
    scheduleDraw();
  };

  // Ref wrappers so non-passive touch/wheel listeners always invoke latest actions
  const actionsRef = useRef({
    activeTool,
    magnetEnabled,
    pendingDrawPt,
    drawings,
    selectedDrawingId,
    draftOrder,
    openPos,
    handleHitRegionTap,
    commitPositionSlTpDrag,
    openDraftTradeAtPrice,
    setAutoScaleY,
    setPendingDrawPt,
    setDrawings,
    setActiveTool,
    setSelectedDrawingId,
    setDraftOrder,
  });
  actionsRef.current = {
    activeTool,
    magnetEnabled,
    pendingDrawPt,
    drawings,
    selectedDrawingId,
    draftOrder,
    openPos,
    handleHitRegionTap,
    commitPositionSlTpDrag,
    openDraftTradeAtPrice,
    setAutoScaleY,
    setPendingDrawPt,
    setDrawings,
    setActiveTool,
    setSelectedDrawingId,
    setDraftOrder,
  };

  // Place or update drawing point helper
  const placeDrawingPoint = useCallback((clientX: number, clientY: number) => {
    const p = renderParamsRef.current;
    const act = actionsRef.current;
    const hit = hitTestCanvas(clientX, clientY);
    if (hit.idx === null || hit.price === null || p.points.length === 0) return false;

    const rawIdx = hit.rawBarIdx;
    const isFutureDraw = rawIdx >= p.points.length;
    const rawPt = p.points[hit.idx];
    const futureTs = isFutureDraw
      ? p.points[p.points.length - 1].timestamp +
        (rawIdx - (p.points.length - 1)) * estimateBarStepMs(p.points, p.timeframe)
      : rawPt.timestamp;
    const snappedPrice =
      !isFutureDraw && act.magnetEnabled
        ? snapPriceToCandleOHLC(hit.idx, hit.price, p.points)
        : hit.price;
    const newPt: ChartDrawingPoint = {
      timestamp: futureTs,
      barIdxFallback: rawIdx,
      price: snappedPrice,
    };

    if (act.activeTool === 'hline' || act.activeTool === 'vline') {
      const created: ChartDrawing = {
        id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tool: act.activeTool,
        color: act.activeTool === 'vline' ? '#A855F7' : '#38BDF8',
        points: [newPt],
      };
      act.setDrawings((prev) => [...prev, created]);
      act.setSelectedDrawingId(created.id);
      act.setActiveTool('cursor');
      return true;
    }

    if (act.activeTool !== 'cursor') {
      if (!act.pendingDrawPt) {
        act.setPendingDrawPt(newPt);
      } else {
        const created: ChartDrawing = {
          id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          tool: act.activeTool,
          color:
            act.activeTool === 'fib'
              ? '#F59E0B'
              : act.activeTool === 'measure'
                ? '#089981'
                : '#38BDF8',
          points: [act.pendingDrawPt, newPt],
        };
        act.setPendingDrawPt(null);
        act.setDrawings((prev) => [...prev, created]);
        act.setSelectedDrawingId(created.id);
        act.setActiveTool('cursor');
      }
      return true;
    }
    return false;
  }, [hitTestCanvas]);

  // Select drawing on tap when cursor mode is active
  const trySelectDrawing = useCallback((clientX: number, clientY: number) => {
    const p = renderParamsRef.current;
    const act = actionsRef.current;
    const canvas = canvasRef.current;
    if (!canvas || p.points.length === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;

    const zoomBars = clamp(viewRef.current.zoomBars, Math.min(6, p.points.length), p.points.length);
    const minPan = getMinPanBars(zoomBars);
    const panBars = clamp(viewRef.current.panBars, minPan, Math.max(0, p.points.length - zoomBars));
    const leftIdx = p.points.length - panBars - zoomBars;
    const stepW = p.plotW / zoomBars;
    const getX = (idx: number) => p.padLeft + (idx + 0.5 - leftIdx) * stepW;
    const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
    const getY = (val: number) =>
      mapPriceToY(val, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode);

    for (let i = act.drawings.length - 1; i >= 0; i--) {
      const dr = act.drawings[i];
      if (dr.tool === 'hline' && dr.points[0]) {
        if (Math.abs(py - getY(dr.points[0].price)) < 12) return dr.id;
      } else if (dr.tool === 'vline' && dr.points[0]) {
        if (Math.abs(px - getX(resolveDrawingBarIndex(dr.points[0], p.points))) < 12) return dr.id;
      } else if (dr.points.length >= 2) {
        const x1 = getX(resolveDrawingBarIndex(dr.points[0], p.points));
        const y1 = getY(dr.points[0].price);
        const x2 = getX(resolveDrawingBarIndex(dr.points[1], p.points));
        const y2 = getY(dr.points[1].price);
        if (dr.tool === 'rect') {
          const minX = Math.min(x1, x2) - 8;
          const maxX = Math.max(x1, x2) + 8;
          const minY = Math.min(y1, y2) - 8;
          const maxY = Math.max(y1, y2) + 8;
          if (px >= minX && px <= maxX && py >= minY && py <= maxY) return dr.id;
        } else if (distToSegment(px, py, x1, y1, x2, y2) < 12) {
          return dr.id;
        }
      }
    }
    return null;
  }, [mapPriceToY]);

  // Attach non-passive Touch & Wheel listeners for 60fps Pinch-to-Zoom, Kinetic Swipe Pan, Price Scale Drag, SL/TP Drag, & Crosshair Scrub
  useEffect(() => {
    if (!hasCanvas) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    type DragMode =
      | 'idle'
      | 'undecided'
      | 'pan'
      | 'scroll-y'
      | 'crosshair'
      | 'pinch'
      | 'yscale'
      | 'xscale'
      | 'drag_line';

    let mode: DragMode = 'idle';
    let dragKind: HitRegion['kind'] | null = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let startPan = 0;
    let startZoom = 60;
    let startManualMin = 0;
    let startManualMax = 0;
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let lastTapTime = 0;
    let lastTapZone: 'plot' | 'yaxis' = 'plot';
    let velocitySamples: Array<{ t: number; x: number }> = [];

    let pinchStartDist = 1;
    let pinchStartZoom = 60;
    let pinchAnchorIdx = 0;
    let pinchStartMidY = 0;
    let pinchStartManualMin = 0;
    let pinchStartManualMax = 0;

    const clearLongPress = () => {
      if (longPressTimer !== null) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };

    const findDraggableHit = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      // Priority 1: explicit action buttons (Close, Clear SL/TP, +SL/+TP, Cancel Limit, Axis +)
      for (const h of hitRegionsRef.current) {
        if (
          h.kind !== 'draft_entry' &&
          h.kind !== 'draft_sl' &&
          h.kind !== 'draft_tp' &&
          h.kind !== 'pos_sl' &&
          h.kind !== 'pos_tp'
        ) {
          if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) {
            return { hit: h, isButton: true };
          }
        }
      }
      // Priority 2: draggable lines (Draft Entry/SL/TP & Open Pos SL/TP)
      for (const h of hitRegionsRef.current) {
        if (
          h.kind === 'draft_entry' ||
          h.kind === 'draft_sl' ||
          h.kind === 'draft_tp' ||
          h.kind === 'pos_sl' ||
          h.kind === 'pos_tp'
        ) {
          if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) {
            return { hit: h, isButton: false };
          }
        }
      }
      return null;
    };

    const initPinch = (t1: Touch, t2: Touch) => {
      clearLongPress();
      stopInertia();
      mode = 'pinch';
      const p = renderParamsRef.current;
      const N = p.points.length;
      if (N === 0) return;
      const rect = canvas.getBoundingClientRect();
      pinchStartDist = Math.max(12, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
      const midRelX = clamp((t1.clientX + t2.clientX) / 2 - rect.left - p.padLeft, 0, p.plotW);
      pinchStartMidY = (t1.clientY + t2.clientY) / 2;
      pinchStartManualMin = viewRef.current.manualMin;
      pinchStartManualMax = viewRef.current.manualMax;
      const ratio = p.plotW > 0 ? midRelX / p.plotW : 0.5;
      pinchStartZoom = clamp(viewRef.current.zoomBars, Math.min(6, N), N);
      const currPan = clamp(viewRef.current.panBars, getMinPanBars(pinchStartZoom), Math.max(0, N - pinchStartZoom));
      pinchAnchorIdx = N - currPan - pinchStartZoom + ratio * pinchStartZoom;
    };

    const onTouchStart = (e: TouchEvent) => {
      const p = renderParamsRef.current;
      if (p.points.length === 0) return;
      viewRef.current.wheelHintActive = true;

      if (e.touches.length >= 2) {
        e.preventDefault();
        initPinch(e.touches[0], e.touches[1]);
        return;
      }

      if (e.touches.length === 1) {
        stopInertia();
        const touch = e.touches[0];
        startX = touch.clientX;
        startY = touch.clientY;
        startTime = performance.now();
        startPan = viewRef.current.panBars;
        startZoom = viewRef.current.zoomBars;
        startManualMin = viewRef.current.manualMin;
        startManualMax = viewRef.current.manualMax;
        velocitySamples = [{ t: startTime, x: startX }];

        // Check HitRegions for Buttons or Draggable SL/TP/Entry lines
        const found = findDraggableHit(touch.clientX, touch.clientY);
        if (found) {
          e.preventDefault();
          if (found.isButton) {
            actionsRef.current.handleHitRegionTap(found.hit);
            mode = 'idle';
            return;
          }
          mode = 'drag_line';
          dragKind = found.hit.kind;
          return;
        }

        const hit = hitTestCanvas(touch.clientX, touch.clientY);
        if (hit.onYAxis) {
          e.preventDefault();
          mode = 'yscale';
          actionsRef.current.setAutoScaleY(false);
          viewRef.current.autoScaleY = false;
          return;
        }
        if (hit.onXAxis) {
          e.preventDefault();
          mode = 'xscale';
          return;
        }

        // Drawing tool tap placement
        if (actionsRef.current.activeTool !== 'cursor') {
          e.preventDefault();
          placeDrawingPoint(touch.clientX, touch.clientY);
          mode = 'idle';
          return;
        }

        if (crosshairLockedRef.current) {
          mode = 'crosshair';
          e.preventDefault();
          viewRef.current.hoverIdx = hit.idx;
          viewRef.current.hoverRawBarIdx = hit.rawBarIdx;
          viewRef.current.hoverY = hit.y;
          scheduleDraw();
          return;
        }

        mode = 'undecided';
        clearLongPress();
        longPressTimer = setTimeout(() => {
          if (mode === 'undecided') {
            mode = 'crosshair';
            if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
              navigator.vibrate(8);
            }
            const h = hitTestCanvas(startX, startY);
            viewRef.current.hoverIdx = h.idx;
            viewRef.current.hoverRawBarIdx = h.rawBarIdx;
            viewRef.current.hoverY = h.y;
            scheduleDraw();
          }
        }, 220);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const p = renderParamsRef.current;
      const N = p.points.length;
      if (N === 0) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        if (mode !== 'pinch') {
          initPinch(t1, t2);
          return;
        }
        const currDist = Math.max(12, Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY));
        const rect = canvas.getBoundingClientRect();
        const midRelX = clamp((t1.clientX + t2.clientX) / 2 - rect.left - p.padLeft, 0, p.plotW);
        const midY = (t1.clientY + t2.clientY) / 2;
        const currRatio = p.plotW > 0 ? midRelX / p.plotW : 0.5;

        const minBars = Math.min(6, N);
        const nextZoom = clamp(pinchStartZoom * (pinchStartDist / currDist), minBars, N);
        const nextLeftIdx = pinchAnchorIdx - currRatio * nextZoom;
        const maxPan = Math.max(0, N - nextZoom);
        const minPan = getMinPanBars(nextZoom);
        const nextPan = clamp(N - (nextLeftIdx + nextZoom), minPan, maxPan);

        // Smooth 2D pinch pan vertically when fingers shift up/down together
        const dyPinch = midY - pinchStartMidY;
        if (Math.abs(dyPinch) > 10 && pinchStartManualMax > pinchStartManualMin) {
          if (viewRef.current.autoScaleY) {
            viewRef.current.autoScaleY = false;
            actionsRef.current.setAutoScaleY(false);
          }
          const pSpan = pinchStartManualMax - pinchStartManualMin;
          const pShift = (dyPinch / Math.max(1, p.paneRects.main.height)) * pSpan;
          viewRef.current.manualMin = pinchStartManualMin + pShift;
          viewRef.current.manualMax = pinchStartManualMax + pShift;
        }

        viewRef.current.zoomBars = nextZoom;
        viewRef.current.panBars = nextPan;
        viewRef.current.hoverIdx = null;
        viewRef.current.hoverRawBarIdx = null;
        viewRef.current.hoverY = null;
        maybeLoadOlderRef.current();
        scheduleDraw();
        return;
      }

      if (e.touches.length === 1) {
        const touch = e.touches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;

        if (mode === 'drag_line' && dragKind) {
          e.preventDefault();
          const h = hitTestCanvas(touch.clientX, touch.clientY);
          if (h.price !== null && Number.isFinite(h.price) && h.price > 0) {
            if (dragKind === 'draft_entry') {
              actionsRef.current.setDraftOrder((prev) => ({
                ...prev,
                orderType: 'LIMIT',
                entryPriceChart: h.price!,
              }));
            } else if (dragKind === 'draft_sl') {
              actionsRef.current.setDraftOrder((prev) => ({ ...prev, slPriceChart: h.price! }));
            } else if (dragKind === 'draft_tp') {
              actionsRef.current.setDraftOrder((prev) => ({ ...prev, tpPriceChart: h.price! }));
            } else if (dragKind === 'pos_sl') {
              viewRef.current.dragSlChart = h.price;
              scheduleDraw();
            } else if (dragKind === 'pos_tp') {
              viewRef.current.dragTpChart = h.price;
              scheduleDraw();
            }
          }
          return;
        }

        if (mode === 'yscale') {
          e.preventDefault();
          const factor = clamp(Math.exp(dy * 0.006), 0.25, 4.5);
          const mid = (startManualMin + startManualMax) / 2;
          const half = Math.max(1e-8, ((startManualMax - startManualMin) / 2) * factor);
          viewRef.current.manualMin = mid - half;
          viewRef.current.manualMax = mid + half;
          scheduleDraw();
          return;
        }

        if (mode === 'xscale') {
          e.preventDefault();
          const factor = clamp(Math.exp(-dx * 0.006), 0.2, 5);
          viewRef.current.zoomBars = clamp(startZoom * factor, Math.min(8, N), N);
          scheduleDraw();
          return;
        }

        if (mode === 'undecided') {
          if (Math.hypot(dx, dy) > 6) {
            clearLongPress();
            if (isFullscreenRef.current || Math.abs(dx) >= Math.abs(dy) * 0.78) {
              mode = 'pan';
              viewRef.current.hoverIdx = null;
              viewRef.current.hoverRawBarIdx = null;
              viewRef.current.hoverY = null;
            } else {
              mode = 'scroll-y';
              return;
            }
          } else {
            return;
          }
        }

        if (mode === 'pan') {
          e.preventDefault();
          const stepW = p.plotW / Math.max(1, viewRef.current.zoomBars);
          const maxPan = Math.max(0, N - viewRef.current.zoomBars);
          const minPan = getMinPanBars(viewRef.current.zoomBars);
          const nextPan = clamp(startPan + dx / stepW, minPan, maxPan);
          viewRef.current.panBars = nextPan;

          // Smooth TradingView-style vertical Up/Down pan directly on chart (no need to touch Y-axis first)
          if (isFullscreenRef.current && startManualMax > startManualMin) {
            if (viewRef.current.autoScaleY && Math.abs(dy) > 10) {
              viewRef.current.autoScaleY = false;
              actionsRef.current.setAutoScaleY(false);
            }
            if (!viewRef.current.autoScaleY) {
              const pSpan = startManualMax - startManualMin;
              const pShift = (dy / Math.max(1, p.paneRects.main.height)) * pSpan;
              viewRef.current.manualMin = startManualMin + pShift;
              viewRef.current.manualMax = startManualMax + pShift;
            }
          }

          if (nextPan >= maxPan - 16) maybeLoadOlderRef.current();

          const now = performance.now();
          velocitySamples.push({ t: now, x: touch.clientX });
          velocitySamples = velocitySamples.filter((s) => now - s.t <= 95);
          scheduleDraw();
        } else if (mode === 'crosshair') {
          e.preventDefault();
          const h = hitTestCanvas(touch.clientX, touch.clientY);
          viewRef.current.hoverIdx = h.idx;
          viewRef.current.hoverRawBarIdx = h.rawBarIdx;
          viewRef.current.hoverY = h.y;
          scheduleDraw();
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      clearLongPress();
      const p = renderParamsRef.current;
      const N = p.points.length;

      if (mode === 'drag_line' && dragKind) {
        if (dragKind === 'pos_sl' && viewRef.current.dragSlChart !== null) {
          void actionsRef.current.commitPositionSlTpDrag('pos_sl', viewRef.current.dragSlChart);
        } else if (dragKind === 'pos_tp' && viewRef.current.dragTpChart !== null) {
          void actionsRef.current.commitPositionSlTpDrag('pos_tp', viewRef.current.dragTpChart);
        }
        mode = 'idle';
        dragKind = null;
        return;
      }

      if (e.touches.length === 1 && mode === 'pinch') {
        const rem = e.touches[0];
        mode = 'pan';
        startX = rem.clientX;
        startY = rem.clientY;
        startPan = viewRef.current.panBars;
        velocitySamples = [{ t: performance.now(), x: rem.clientX }];
        return;
      }

      if (e.touches.length === 0) {
        if (mode === 'yscale') {
          const now = performance.now();
          if (now - startTime < 220 && now - lastTapTime < 280 && lastTapZone === 'yaxis') {
            actionsRef.current.setAutoScaleY(true);
            viewRef.current.autoScaleY = true;
            scheduleDraw();
            lastTapTime = 0;
          } else {
            lastTapTime = now;
            lastTapZone = 'yaxis';
          }
          mode = 'idle';
          return;
        }

        if (mode === 'pan' && N > 0) {
          const now = performance.now();
          const recent = velocitySamples.filter((s) => now - s.t <= 95);
          if (recent.length >= 2) {
            const first = recent[0];
            const last = recent[recent.length - 1];
            const dt = last.t - first.t;
            if (dt > 8) {
              const stepW = p.plotW / Math.max(1, viewRef.current.zoomBars);
              const vxBarsPerMs = (last.x - first.x) / dt / Math.max(1, stepW);
              if (Math.abs(vxBarsPerMs) > 0.004) startInertia(vxBarsPerMs);
            }
          }
        } else if (mode === 'undecided' && N > 0) {
          const now = performance.now();
          if (now - startTime < 230) {
            // Check drawing selection first
            const tappedDrawId = trySelectDrawing(startX, startY);
            if (tappedDrawId !== null) {
              actionsRef.current.setSelectedDrawingId(tappedDrawId);
            } else {
              actionsRef.current.setSelectedDrawingId(null);
            }

            if (now - lastTapTime < 280 && lastTapZone === 'plot') {
              lastTapTime = 0;
              const nextZoom = Math.min(Math.max(N, 12), isFullscreenRef.current ? 75 : 70);
              viewRef.current.zoomBars = nextZoom;
              viewRef.current.panBars = -getDefaultRightOffset(nextZoom);
              viewRef.current.hoverIdx = null;
              viewRef.current.hoverRawBarIdx = null;
              viewRef.current.hoverY = null;
              actionsRef.current.setAutoScaleY(true);
              viewRef.current.autoScaleY = true;
              scheduleDraw();
            } else {
              lastTapTime = now;
              lastTapZone = 'plot';
              const h = hitTestCanvas(startX, startY);
              if (viewRef.current.hoverRawBarIdx === h.rawBarIdx && viewRef.current.hoverIdx === h.idx) {
                viewRef.current.hoverIdx = null;
                viewRef.current.hoverRawBarIdx = null;
                viewRef.current.hoverY = null;
              } else {
                viewRef.current.hoverIdx = h.idx;
                viewRef.current.hoverRawBarIdx = h.rawBarIdx;
                viewRef.current.hoverY = h.y;
              }
              scheduleDraw();
            }
          }
        }
        mode = 'idle';
      }
    };

    const onWheel = (e: WheelEvent) => {
      const p = renderParamsRef.current;
      const N = p.points.length;
      if (N === 0) return;

      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && Math.abs(e.deltaX) > 1) {
        e.preventDefault();
        stopInertia();
        const stepW = p.plotW / Math.max(1, viewRef.current.zoomBars);
        const maxPan = Math.max(0, N - viewRef.current.zoomBars);
        const minPan = getMinPanBars(viewRef.current.zoomBars);
        viewRef.current.panBars = clamp(viewRef.current.panBars - e.deltaX / stepW, minPan, maxPan);
        scheduleDraw();
        return;
      }

      if (!isFullscreenRef.current && !e.ctrlKey && !e.metaKey && !viewRef.current.wheelHintActive) {
        return;
      }
      if (N <= 6) return;
      e.preventDefault();
      stopInertia();

      const rect = canvas.getBoundingClientRect();
      const relX = clamp(e.clientX - rect.left - p.padLeft, 0, p.plotW);
      const ratio = p.plotW > 0 ? relX / p.plotW : 0.5;
      const currZoom = clamp(viewRef.current.zoomBars, Math.min(6, N), N);
      const currPan = clamp(viewRef.current.panBars, getMinPanBars(currZoom), Math.max(0, N - currZoom));
      const anchorIdx = N - currPan - currZoom + ratio * currZoom;

      const factor = e.deltaY < 0 ? 0.86 : 1.16;
      const nextZoom = clamp(currZoom * factor, Math.min(6, N), N);
      const nextLeft = anchorIdx - ratio * nextZoom;
      const maxPan = Math.max(0, N - nextZoom);
      viewRef.current.zoomBars = nextZoom;
      viewRef.current.panBars = clamp(N - (nextLeft + nextZoom), getMinPanBars(nextZoom), maxPan);
      maybeLoadOlderRef.current();
      scheduleDraw();
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd, { passive: true });
    canvas.addEventListener('touchcancel', onTouchEnd, { passive: true });
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      clearLongPress();
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [hasCanvas, isFullscreen, hitTestCanvas, scheduleDraw, stopInertia, placeDrawingPoint, trySelectDrawing]);

  // Desktop mouse interactions: Pan, Price Scale drag, Time Scale drag, Draggable SL/TP/Entry lines, & Drawings
  const mouseDragRef = useRef<{
    mode: 'none' | 'pan' | 'yscale' | 'xscale' | 'drag_line';
    dragKind: HitRegion['kind'] | null;
    startX: number;
    startY: number;
    startPan: number;
    startZoom: number;
    startManualMin: number;
    startManualMax: number;
    moved: boolean;
    samples: Array<{ t: number; x: number }>;
  }>({
    mode: 'none',
    dragKind: null,
    startX: 0,
    startY: 0,
    startPan: 0,
    startZoom: 60,
    startManualMin: 0,
    startManualMax: 0,
    moved: false,
    samples: [],
  });

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || points.length === 0) return;
    stopInertia();
    viewRef.current.wheelHintActive = true;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    // Priority 1: Action buttons
    for (const h of hitRegionsRef.current) {
      if (
        h.kind !== 'draft_entry' &&
        h.kind !== 'draft_sl' &&
        h.kind !== 'draft_tp' &&
        h.kind !== 'pos_sl' &&
        h.kind !== 'pos_tp'
      ) {
        if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) {
          handleHitRegionTap(h);
          return;
        }
      }
    }

    // Priority 2: Draggable Entry/SL/TP lines
    for (const h of hitRegionsRef.current) {
      if (
        h.kind === 'draft_entry' ||
        h.kind === 'draft_sl' ||
        h.kind === 'draft_tp' ||
        h.kind === 'pos_sl' ||
        h.kind === 'pos_tp'
      ) {
        if (px >= h.x && px <= h.x + h.w && py >= h.y && py <= h.y + h.h) {
          mouseDragRef.current = {
            mode: 'drag_line',
            dragKind: h.kind,
            startX: e.clientX,
            startY: e.clientY,
            startPan: viewRef.current.panBars,
            startZoom: viewRef.current.zoomBars,
            startManualMin: viewRef.current.manualMin,
            startManualMax: viewRef.current.manualMax,
            moved: false,
            samples: [],
          };
          return;
        }
      }
    }

    const hit = hitTestCanvas(e.clientX, e.clientY);

    if (hit.onYAxis) {
      setAutoScaleY(false);
      viewRef.current.autoScaleY = false;
      mouseDragRef.current = {
        mode: 'yscale',
        dragKind: null,
        startX: e.clientX,
        startY: e.clientY,
        startPan: viewRef.current.panBars,
        startZoom: viewRef.current.zoomBars,
        startManualMin: viewRef.current.manualMin,
        startManualMax: viewRef.current.manualMax,
        moved: false,
        samples: [],
      };
      return;
    }

    if (hit.onXAxis) {
      mouseDragRef.current = {
        mode: 'xscale',
        dragKind: null,
        startX: e.clientX,
        startY: e.clientY,
        startPan: viewRef.current.panBars,
        startZoom: viewRef.current.zoomBars,
        startManualMin: viewRef.current.manualMin,
        startManualMax: viewRef.current.manualMax,
        moved: false,
        samples: [],
      };
      return;
    }

    // Drawing tool active -> place point
    if (activeTool !== 'cursor') {
      placeDrawingPoint(e.clientX, e.clientY);
      return;
    }

    mouseDragRef.current = {
      mode: 'pan',
      dragKind: null,
      startX: e.clientX,
      startY: e.clientY,
      startPan: viewRef.current.panBars,
      startZoom: viewRef.current.zoomBars,
      startManualMin: viewRef.current.manualMin,
      startManualMax: viewRef.current.manualMax,
      moved: false,
      samples: [{ t: performance.now(), x: e.clientX }],
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (points.length === 0) return;
    const md = mouseDragRef.current;

    if (md.mode === 'drag_line' && md.dragKind) {
      md.moved = true;
      const h = hitTestCanvas(e.clientX, e.clientY);
      if (h.price !== null && Number.isFinite(h.price) && h.price > 0) {
        if (md.dragKind === 'draft_entry') {
          setDraftOrder((prev) => ({ ...prev, orderType: 'LIMIT', entryPriceChart: h.price! }));
        } else if (md.dragKind === 'draft_sl') {
          setDraftOrder((prev) => ({ ...prev, slPriceChart: h.price! }));
        } else if (md.dragKind === 'draft_tp') {
          setDraftOrder((prev) => ({ ...prev, tpPriceChart: h.price! }));
        } else if (md.dragKind === 'pos_sl') {
          viewRef.current.dragSlChart = h.price;
          scheduleDraw();
        } else if (md.dragKind === 'pos_tp') {
          viewRef.current.dragTpChart = h.price;
          scheduleDraw();
        }
      }
      return;
    }

    if (md.mode === 'yscale') {
      md.moved = true;
      const dy = e.clientY - md.startY;
      const factor = clamp(Math.exp(dy * 0.006), 0.25, 4.5);
      const mid = (md.startManualMin + md.startManualMax) / 2;
      const half = Math.max(1e-8, ((md.startManualMax - md.startManualMin) / 2) * factor);
      viewRef.current.manualMin = mid - half;
      viewRef.current.manualMax = mid + half;
      scheduleDraw();
      return;
    }

    if (md.mode === 'xscale') {
      md.moved = true;
      const dx = e.clientX - md.startX;
      const factor = clamp(Math.exp(-dx * 0.006), 0.2, 5);
      viewRef.current.zoomBars = clamp(md.startZoom * factor, Math.min(8, points.length), points.length);
      scheduleDraw();
      return;
    }

    if (md.mode === 'pan') {
      const dx = e.clientX - md.startX;
      const dy = e.clientY - md.startY;
      if (Math.hypot(dx, dy) > 3) md.moved = true;
      if (md.moved && plotW > 0) {
        const stepW = plotW / Math.max(1, viewRef.current.zoomBars);
        const maxPan = Math.max(0, points.length - viewRef.current.zoomBars);
        const minPan = getMinPanBars(viewRef.current.zoomBars);
        const nextPan = clamp(md.startPan + dx / stepW, minPan, maxPan);
        viewRef.current.panBars = nextPan;
        if (md.startManualMax > md.startManualMin) {
          if (viewRef.current.autoScaleY && Math.abs(dy) > 10) {
            viewRef.current.autoScaleY = false;
            setAutoScaleY(false);
          }
          if (!viewRef.current.autoScaleY) {
            const pSpan = md.startManualMax - md.startManualMin;
            const pShift = (dy / Math.max(1, paneRects.main.height)) * pSpan;
            viewRef.current.manualMin = md.startManualMin + pShift;
            viewRef.current.manualMax = md.startManualMax + pShift;
          }
        }
        if (nextPan >= maxPan - 16) maybeLoadOlderRef.current();
        const now = performance.now();
        md.samples.push({ t: now, x: e.clientX });
        md.samples = md.samples.filter((s) => now - s.t <= 95);
      }
    }

    const hit = hitTestCanvas(e.clientX, e.clientY);
    viewRef.current.hoverIdx = hit.idx;
    viewRef.current.hoverRawBarIdx = hit.rawBarIdx;
    viewRef.current.hoverY = hit.y;
    scheduleDraw();
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const md = mouseDragRef.current;
    if (md.mode === 'drag_line' && md.dragKind) {
      if (md.dragKind === 'pos_sl' && viewRef.current.dragSlChart !== null) {
        void commitPositionSlTpDrag('pos_sl', viewRef.current.dragSlChart);
      } else if (md.dragKind === 'pos_tp' && viewRef.current.dragTpChart !== null) {
        void commitPositionSlTpDrag('pos_tp', viewRef.current.dragTpChart);
      }
    } else if (md.mode === 'pan') {
      if (md.moved && points.length > 0) {
        const now = performance.now();
        const recent = md.samples.filter((s) => now - s.t <= 95);
        if (recent.length >= 2) {
          const first = recent[0];
          const last = recent[recent.length - 1];
          const dt = last.t - first.t;
          if (dt > 8) {
            const stepW = plotW / Math.max(1, viewRef.current.zoomBars);
            const vxBarsPerMs = (last.x - first.x) / dt / Math.max(1, stepW);
            if (Math.abs(vxBarsPerMs) > 0.004) startInertia(vxBarsPerMs);
          }
        }
      } else if (!md.moved) {
        const sel = trySelectDrawing(e.clientX, e.clientY);
        setSelectedDrawingId(sel);
      }
    }
    mouseDragRef.current.mode = 'none';
    mouseDragRef.current.dragKind = null;
  };

  const handleMouseLeave = () => {
    mouseDragRef.current.mode = 'none';
    mouseDragRef.current.dragKind = null;
    if (!crosshairLocked) {
      viewRef.current.hoverIdx = null;
      viewRef.current.hoverRawBarIdx = null;
      viewRef.current.hoverY = null;
      scheduleDraw();
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const h = hitTestCanvas(e.clientX, e.clientY);
    if (h.onYAxis) {
      setAutoScaleY(true);
      viewRef.current.autoScaleY = true;
      scheduleDraw();
    } else {
      handleResetZoom();
    }
  };

  // Freshness & Palette
  const effectiveUpdatedAt = liveUpdatedAt || chartData?.lastUpdated;
  const statusBadge = chartData
    ? translateQuoteStatus(t, chartData.quoteStatus, chartData.dataSource)
    : null;
  const freshness = useMemo(
    () => getDataFreshnessInfo(effectiveUpdatedAt, chartData?.quoteStatus),
    [effectiveUpdatedAt, chartData?.quoteStatus]
  );

  const palette = darkTerminal
    ? {
        shellBg: 'bg-[#131722] text-slate-100 border-[#2A2E39]',
        toolbarBg: 'bg-[#181C27] border-[#2A2E39]',
        dockBg: 'bg-[#161A25] border-[#2A2E39]',
        btnIdle: 'text-slate-300 hover:bg-[#2A2E39] hover:text-white',
        btnActive: 'bg-[#2962FF] text-white',
        indActive: 'bg-[#2A2E39] text-white border-[#434651]',
        indIdle: 'text-slate-400 hover:text-slate-200 border-transparent hover:bg-[#212633]',
        mutedText: 'text-slate-400',
        hudBg: 'bg-[#131722]/85',
        menuBg: 'bg-[#1E222D] border-[#2A2E39] text-slate-100 shadow-2xl',
        inputBg: 'bg-[#131722] border-[#363A45] text-white',
      }
    : {
        shellBg: 'bg-white text-slate-900 border-slate-200',
        toolbarBg: 'bg-slate-50 border-slate-200',
        dockBg: 'bg-slate-50 border-slate-200',
        btnIdle: 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900',
        btnActive: 'bg-blue-600 text-white',
        indActive: 'bg-white text-blue-700 border-slate-300 shadow-xs',
        indIdle: 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-slate-200/60',
        mutedText: 'text-slate-500',
        hudBg: 'bg-white/90',
        menuBg: 'bg-white border-slate-200 text-slate-900 shadow-xl',
        inputBg: 'bg-white border-slate-300 text-slate-900',
      };

  const inspectedIdx = clamp(hudState.inspectedIdx, 0, Math.max(0, points.length - 1));
  const inspectedPoint = displayPoints[inspectedIdx] || points[inspectedIdx] || null;
  const activeIndicatorsCount =
    (showMA ? 1 : 0) +
    (showEMA ? 1 : 0) +
    (showBB ? 1 : 0) +
    (showVWAP ? 1 : 0) +
    (showSupertrend ? 1 : 0) +
    (showAutoSR ? 1 : 0) +
    (showVolume ? 1 : 0) +
    (showRSI ? 1 : 0) +
    (showMACD ? 1 : 0);

  const draftRiskReward = useMemo(() => {
    if (!draftOrder.active || !draftOrder.slPriceChart || !draftOrder.tpPriceChart) return null;
    const risk = Math.abs(draftOrder.entryPriceChart - draftOrder.slPriceChart);
    const reward = Math.abs(draftOrder.tpPriceChart - draftOrder.entryPriceChart);
    if (risk <= 0) return null;
    return (reward / risk).toFixed(2);
  }, [draftOrder]);

  const draftMarginInr = useMemo(() => {
    const qty = Number(draftOrder.quantity) || 0;
    return Number((qty * draftOrder.entryPriceChart * unitInrPerChartUnit).toFixed(2));
  }, [draftOrder.quantity, draftOrder.entryPriceChart, unitInrPerChartUnit]);

  const styleOptions: Array<{ id: ChartStyle; label: string }> = [
    { id: 'candle', label: t('candleChart') },
    { id: 'hollow', label: t('chartStyleHollow') },
    { id: 'heikin', label: t('chartStyleHeikin') },
    { id: 'bars', label: t('chartStyleBars') },
    { id: 'area', label: t('lineChart') },
  ];

  const drawingToolButtons: Array<{
    id: DrawingToolType;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'cursor', label: t('toolCursor'), icon: <MousePointer2 className="w-4 h-4" /> },
    { id: 'trendline', label: t('toolTrendline'), icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'hline', label: t('toolHLine'), icon: <Minus className="w-4 h-4" /> },
    { id: 'vline', label: 'Vertical Line', icon: <MoveVertical className="w-4 h-4" /> },
    { id: 'ray', label: t('toolRay'), icon: <ChevronsRight className="w-4 h-4" /> },
    { id: 'rect', label: t('toolRect'), icon: <Square className="w-4 h-4" /> },
    { id: 'fib', label: t('toolFib'), icon: <Percent className="w-4 h-4" /> },
    { id: 'measure', label: t('toolMeasure'), icon: <Ruler className="w-4 h-4" /> },
  ];

  const terminalBody = (
    <div
      ref={rootRef}
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[60] w-screen h-[100dvh] flex flex-col rounded-none border-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]'
          : 'rounded-2xl border overflow-hidden'
      } ${palette.shellBg} transition-colors`}
    >
      {/* Top Terminal Header: Symbol, Live Market Price, Trade@Price + Theme + Refresh + Fullscreen */}
      <div
        className={`px-2.5 sm:px-4 ${isFullscreen ? 'py-1 sm:py-1.5 flex-nowrap overflow-x-auto no-scrollbar' : 'py-2 flex-wrap'} border-b flex items-center justify-between gap-2 ${palette.toolbarBg}`}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm sm:text-base font-extrabold tracking-tight" dir="ltr">
              {symbol}
            </span>
            {assetName && (
              <span className={`text-xs truncate max-w-[140px] hidden md:inline ${palette.mutedText}`}>
                {assetName}
              </span>
            )}
            <span className={`text-[11px] font-semibold ${palette.mutedText}`} dir="ltr">
              · {currency} · {timeframe}
            </span>
          </div>

          {typeof headerPrice === 'number' && headerPrice > 0 && (
            <div className="flex items-baseline gap-1.5 font-mono tabular-nums" dir="ltr">
              <span className="text-sm sm:text-lg font-extrabold">{formatVal(headerPrice)}</span>
              <span className={`text-xs font-bold ${headerIsUp ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                {formatSignedPercent(headerPct)}
              </span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {statusBadge && (
              <span
                className={`hidden sm:inline font-bold ${
                  chartData?.quoteStatus === 'live'
                    ? 'text-[#089981]'
                    : chartData?.quoteStatus === 'delayed'
                      ? 'text-amber-500'
                      : palette.mutedText
                }`}
              >
                {statusBadge.label}
              </span>
            )}
            <span
              className={`font-mono tabular-nums inline-flex items-center gap-1 font-bold ${
                chartData?.quoteStatus === 'live' ? 'text-[#089981]' : 'text-blue-400'
              }`}
              dir="ltr"
            >
              <Clock className="w-3 h-3" />
              {formatExchangeClock(liveNowMs, marketId)}
            </span>
            <span
              className="font-mono tabular-nums px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 font-bold text-[10px]"
              dir="ltr"
              title="Time left until current candle closes"
            >
              ⏳ {formatCandleCountdown(liveNowMs, timeframe)}
            </span>
            {effectiveUpdatedAt && (
              <span className={`hidden md:inline-flex items-center gap-1 font-mono tabular-nums ${palette.mutedText}`} dir="ltr">
                · {formatQuoteTimestamp(effectiveUpdatedAt)}
              </span>
            )}
          </div>
        </div>

        {/* Right Controls: Chart Trade Toggle + Demo Buy/Sell + Theme + Refresh + Fullscreen */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (draftOrder.active) {
                setDraftOrder((prev) => ({ ...prev, active: false }));
              } else {
                openDraftTradeAtPrice(headerPrice);
              }
            }}
            className={`min-h-[36px] px-2.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              draftOrder.active
                ? 'bg-[#2962FF] text-white'
                : 'border border-blue-500/40 text-blue-400 hover:bg-blue-500/15'
            }`}
          >
            <Target className="w-3.5 h-3.5" />
            <span>{t('chartTradeBtn')}</span>
          </button>

          {onBuy && onSell && !draftOrder.active && (
            <div className={`${isFullscreen ? 'hidden sm:flex' : 'hidden md:flex'} items-center gap-1 me-1`}>
              <button
                type="button"
                onClick={() => onBuy()}
                className="min-h-[36px] px-3 rounded-lg bg-[#089981] hover:bg-[#07826d] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                {t('demoBuy')}
              </button>
              <button
                type="button"
                onClick={() => onSell()}
                className="min-h-[36px] px-3 rounded-lg bg-[#F23645] hover:bg-[#d82a39] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                {t('demoSell')}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setDarkTerminal((v) => !v)}
            title={darkTerminal ? t('chartThemeLight') : t('chartThemeDark')}
            aria-label={darkTerminal ? t('chartThemeLight') : t('chartThemeDark')}
            className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${palette.btnIdle}`}
          >
            {darkTerminal ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => void loadChart(false)}
            disabled={loading}
            title={t('refresh')}
            aria-label={t('refresh')}
            className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${palette.btnIdle}`}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {isFullscreen && (
            <button
              type="button"
              onClick={() => void toggleLandscapeRotation()}
              title={isLandscapeLocked ? 'Auto Rotate' : 'Rotate Landscape'}
              aria-label={isLandscapeLocked ? 'Auto Rotate' : 'Rotate Landscape'}
              className={`min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${
                isLandscapeLocked ? palette.btnActive : palette.btnIdle
              }`}
            >
              <RotateCw className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? t('exitFullScreen') : t('fullScreen')}
            aria-label={isFullscreen ? t('exitFullScreen') : t('fullScreen')}
            className={`min-h-[36px] min-w-[36px] px-2.5 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              isFullscreen ? palette.btnActive : palette.btnIdle
            }`}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden sm:inline">
              {isFullscreen ? t('exitFullScreen') : t('fullScreen')}
            </span>
          </button>
        </div>
      </div>

      {/* Explicit Stale / Delayed Timestamp Strip */}
      {chartData && freshness.isOld && effectiveUpdatedAt && (
        <div
          className={`px-3 sm:px-4 py-1 border-b text-[11px] flex flex-wrap items-center justify-between gap-2 ${
            darkTerminal
              ? 'bg-amber-500/10 border-[#2A2E39] text-amber-300'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            {t('staleDataWarning', {
              time: freshness.formattedDateTime,
              age: freshness.ageLabel || '—',
            })}
          </span>
          <span className="text-[11px] opacity-85 hidden sm:inline">{t('demoSimulationTag')}</span>
        </div>
      )}

      {/* Toolbar Row 2: Timeframes | Chart Style | Indicators Dropdown | Tools Dock Toggle | Crosshair | Zoom */}
      <div className="relative z-40 shrink-0">
        <div
          className={`px-2 sm:px-4 ${
            isFullscreen ? 'py-1 flex-nowrap overflow-x-auto no-scrollbar' : 'py-1.5 flex-wrap'
          } border-b flex items-center justify-between gap-1.5 ${palette.toolbarBg}`}
        >
          {/* Scrollable Timeframes */}
          <div
            className={`flex items-center gap-1 ${
              isFullscreen ? 'shrink-0' : 'overflow-x-auto no-scrollbar max-w-full'
            }`}
            dir="ltr"
          >
            {timeframes.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`min-h-[34px] px-2.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf ? palette.btnActive : palette.btnIdle
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Right Toolbar Controls */}
          <div
            className={`flex items-center gap-1 ${
              isFullscreen ? 'shrink-0' : 'overflow-x-auto no-scrollbar max-w-full'
            }`}
          >
            {/* Chart Style Picker */}
            <button
              type="button"
              onClick={() => {
                setShowStyleMenu((v) => !v);
                setShowIndicatorsMenu(false);
              }}
              aria-expanded={showStyleMenu}
              className={`min-h-[32px] px-2.5 rounded-md border text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                showStyleMenu ? palette.indActive : palette.indIdle
              }`}
            >
              <CandlestickChart className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {styleOptions.find((s) => s.id === chartStyle)?.label}
              </span>
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {/* Indicators Popover Toggle */}
            <button
              type="button"
              onClick={() => {
                setShowIndicatorsMenu((v) => !v);
                setShowStyleMenu(false);
              }}
              aria-expanded={showIndicatorsMenu}
              className={`min-h-[32px] px-2.5 rounded-md border text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                showIndicatorsMenu || activeIndicatorsCount > 0 ? palette.indActive : palette.indIdle
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t('indicatorsBtn')}</span>
              <span className="text-[10px] font-mono tabular-nums opacity-75">
                ({activeIndicatorsCount})
              </span>
            </button>

          {/* Drawing Tools Sidebar Toggle */}
          <button
            type="button"
            onClick={() => setShowMobileTools((v) => !v)}
            className={`min-h-[32px] px-2.5 rounded-md border text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              showMobileTools ? palette.indActive : palette.indIdle
            }`}
          >
            <PencilRuler className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('toolsBtn')}</span>
          </button>

          {/* Quick Indicator & Pane Shortcuts (visible on mobile & landscape too) */}
          <button
            type="button"
            onClick={() => setShowMA((v) => !v)}
            className={`inline-flex min-h-[30px] px-2 rounded-md border text-[11px] font-bold items-center transition-colors whitespace-nowrap shrink-0 ${
              showMA ? palette.indActive : palette.indIdle
            }`}
          >
            MA
          </button>
          <button
            type="button"
            onClick={() => setShowVolume((v) => !v)}
            className={`inline-flex min-h-[30px] px-2 rounded-md border text-[11px] font-bold items-center transition-colors whitespace-nowrap shrink-0 ${
              showVolume ? palette.indActive : palette.indIdle
            }`}
          >
            VOL
          </button>
          <button
            type="button"
            onClick={() => setShowRSI((v) => !v)}
            className={`inline-flex min-h-[30px] px-2 rounded-md border text-[11px] font-bold items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              showRSI ? palette.indActive : palette.indIdle
            }`}
          >
            <Activity className="w-3 h-3" />
            RSI
          </button>
          <button
            type="button"
            onClick={() => setShowMACD((v) => !v)}
            className={`inline-flex min-h-[30px] px-2 rounded-md border text-[11px] font-bold items-center transition-colors whitespace-nowrap shrink-0 ${
              showMACD ? palette.indActive : palette.indIdle
            }`}
          >
            MACD
          </button>

          {/* Touch Crosshair Lock Toggle */}
          <button
            type="button"
            onClick={() => {
              setCrosshairLocked((prev) => {
                const next = !prev;
                if (!next) {
                  viewRef.current.hoverIdx = null;
                  viewRef.current.hoverRawBarIdx = null;
                  viewRef.current.hoverY = null;
                  scheduleDraw();
                }
                return next;
              });
            }}
            title={t('crosshairLabel')}
            aria-label={t('crosshairLabel')}
            className={`min-h-[32px] px-2 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              crosshairLocked ? palette.btnActive + ' border-transparent' : palette.indIdle
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t('crosshairLabel')}</span>
          </button>

          {/* Zoom Controls */}
          <div className={`flex items-center gap-0.5 p-0.5 rounded-lg border shrink-0 ${darkTerminal ? 'border-[#2A2E39] bg-[#131722]' : 'border-slate-200 bg-white'}`}>
            <button
              type="button"
              onClick={handleZoomIn}
              title={t('zoomIn')}
              aria-label={t('zoomIn')}
              className={`min-w-[30px] min-h-[30px] rounded-md flex items-center justify-center transition-colors ${palette.btnIdle}`}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              title={t('zoomOut')}
              aria-label={t('zoomOut')}
              className={`min-w-[30px] min-h-[30px] rounded-md flex items-center justify-center transition-colors ${palette.btnIdle}`}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetZoom}
              title={t('resetZoom')}
              aria-label={t('resetZoom')}
              className={`min-w-[30px] min-h-[30px] rounded-md flex items-center justify-center transition-colors ${palette.btnIdle}`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        </div>

        {/* Click-away backdrop so popovers always dismiss cleanly on mobile & fullscreen */}
        {(showStyleMenu || showIndicatorsMenu) && (
          <div
            className={`fixed inset-0 z-40 ${isFullscreen ? 'bg-black/25' : 'bg-transparent'}`}
            onClick={() => {
              setShowStyleMenu(false);
              setShowIndicatorsMenu(false);
            }}
            aria-hidden="true"
          />
        )}

        {/* Chart Style Dropdown Menu (outside overflow-x-auto so never clipped in fullscreen) */}
        {showStyleMenu && (
          <div
            className={`absolute right-3 sm:right-32 top-full mt-1 z-50 w-44 max-h-[min(65dvh,320px)] overflow-y-auto rounded-xl border p-1.5 space-y-0.5 shadow-2xl ${palette.menuBg}`}
          >
            {styleOptions.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setChartStyle(st.id);
                  setShowStyleMenu(false);
                }}
                className={`w-full text-start px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between transition-colors ${
                  chartStyle === st.id ? palette.btnActive : palette.btnIdle
                }`}
              >
                <span>{st.label}</span>
                {chartStyle === st.id && <span className="text-[10px]">✓</span>}
              </button>
            ))}
          </div>
        )}

        {/* Technical Indicators Popover Menu (outside overflow-x-auto so never clipped in fullscreen) */}
        {showIndicatorsMenu && (
          <div
            className={`absolute right-2 sm:right-3 top-full mt-1 z-50 w-64 max-w-[calc(100vw-1rem)] max-h-[min(70dvh,420px)] overflow-y-auto rounded-xl border p-2.5 space-y-2 shadow-2xl ${palette.menuBg}`}
          >
            <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-700/30">
              <span className="text-xs font-bold flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-500" />
                {t('indicatorsBtn')} ({activeIndicatorsCount})
              </span>
              <button
                type="button"
                onClick={() => setShowIndicatorsMenu(false)}
                className="p-1 rounded hover:bg-slate-700/30"
                aria-label={t('close')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1">
              {[
                { key: 'ma', label: t('maLabel'), active: showMA, toggle: () => setShowMA((v) => !v), dot: MA20_COLOR },
                { key: 'ema', label: t('emaLabel'), active: showEMA, toggle: () => setShowEMA((v) => !v), dot: EMA9_COLOR },
                { key: 'bb', label: t('bbLabel'), active: showBB, toggle: () => setShowBB((v) => !v), dot: BB_COLOR },
                { key: 'vwap', label: t('vwapLabel'), active: showVWAP, toggle: () => setShowVWAP((v) => !v), dot: VWAP_COLOR },
                { key: 'st', label: t('supertrendLabel'), active: showSupertrend, toggle: () => setShowSupertrend((v) => !v), dot: BULL_COLOR },
                { key: 'sr', label: 'Auto Support / Resistance (S/R)', active: showAutoSR, toggle: () => setShowAutoSR((v) => !v), dot: '#10B981' },
                { key: 'vol', label: t('volumeLabel'), active: showVolume, toggle: () => setShowVolume((v) => !v), dot: '#64748B' },
                { key: 'rsi', label: t('rsiLabel'), active: showRSI, toggle: () => setShowRSI((v) => !v), dot: RSI_COLOR },
                { key: 'macd', label: t('macdLabel'), active: showMACD, toggle: () => setShowMACD((v) => !v), dot: MACD_LINE_COLOR },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.toggle}
                  className={`w-full px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center justify-between transition-colors ${
                    item.active ? palette.indActive + ' border' : palette.btnIdle
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: item.dot }} />
                    <span>{item.label}</span>
                  </span>
                  <span className={`text-[11px] font-bold ${item.active ? 'text-[#089981]' : palette.mutedText}`}>
                    {item.active ? 'ON' : 'OFF'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Main Chart Body: Left Vertical Tool Dock + Center Plot + Optional Chart Trade Ticket */}
      <div className={`flex ${isFullscreen ? 'flex-1 min-h-0' : ''} relative`}>
        {/* Left Vertical Drawing & Technical Analysis Dock */}
        {showMobileTools && (
          <div
            className={`w-11 sm:w-12 border-e py-1.5 px-1 flex flex-col items-center gap-1 overflow-y-auto no-scrollbar shrink-0 ${palette.dockBg}`}
          >
            {drawingToolButtons.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setActiveTool(tool.id);
                  setPendingDrawPt(null);
                  setShowStyleMenu(false);
                  setShowIndicatorsMenu(false);
                }}
                title={tool.label}
                aria-label={tool.label}
                className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                  activeTool === tool.id ? palette.btnActive : palette.btnIdle
                }`}
              >
                {tool.icon}
              </button>
            ))}

            <div className="w-6 border-t border-slate-500/30 my-0.5" />

            <button
              type="button"
              onClick={() => setMagnetEnabled((v) => !v)}
              title={t('toolMagnet')}
              aria-label={t('toolMagnet')}
              className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                magnetEnabled ? palette.indActive + ' border' : palette.btnIdle
              }`}
            >
              <Magnet className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (selectedDrawingId) {
                  setDrawings((prev) => prev.filter((d) => d.id !== selectedDrawingId));
                  setSelectedDrawingId(null);
                } else {
                  setDrawings((prev) => prev.slice(0, -1));
                }
              }}
              disabled={drawings.length === 0}
              title={selectedDrawingId ? t('toolDeleteSelected') : t('toolUndo')}
              aria-label={selectedDrawingId ? t('toolDeleteSelected') : t('toolUndo')}
              className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 ${palette.btnIdle}`}
            >
              <Undo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setDrawings([]);
                setSelectedDrawingId(null);
                setPendingDrawPt(null);
              }}
              disabled={drawings.length === 0}
              title={t('toolClearDrawings')}
              aria-label={t('toolClearDrawings')}
              className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 text-[#F23645] hover:bg-[#F23645]/15`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Main Canvas Viewport */}
        <div
          ref={canvasBoxRef}
          onMouseLeave={() => {
            viewRef.current.wheelHintActive = false;
          }}
          className={`relative flex-1 min-w-0 ${isFullscreen ? 'h-full' : ''}`}
          style={isFullscreen ? undefined : { height: effectiveHeight }}
          dir="ltr"
        >
          {loading ? (
            <div className="w-full h-full flex items-center justify-center text-xs font-medium opacity-75">
              {t('loadingChart')}
            </div>
          ) : error || points.length === 0 ? (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2.5 p-4 text-center">
              <p className="text-xs text-[#F23645] font-semibold max-w-md">
                {error || t('noChartData')}
              </p>
              <button
                type="button"
                onClick={() => void loadChart(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2962FF] text-white text-xs font-bold hover:bg-blue-600"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {t('retryChart')}
              </button>
            </div>
          ) : (
            <>
              {/* Floating OHLCV + Change% + Indicator HUD */}
              {inspectedPoint && (() => {
                const prevPt = inspectedIdx > 0 ? (displayPoints[inspectedIdx - 1] || points[inspectedIdx - 1]) : null;
                const refBase = prevPt && prevPt.close > 0 ? prevPt.close : inspectedPoint.open;
                const barDelta = inspectedPoint.close - refBase;
                const barPct = refBase > 0 ? (barDelta / refBase) * 100 : 0;
                const barUp = inspectedPoint.close >= inspectedPoint.open;
                const deltaUp = barDelta >= 0;
                return (
                  <div
                    className={`pointer-events-none absolute top-1.5 left-2 z-10 px-2 py-1 rounded-md text-[10.5px] sm:text-[11px] font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5 max-w-[calc(100%-96px)] ${palette.hudBg}`}
                  >
                    <span className={palette.mutedText}>
                      {inspectedPoint.timestamp
                        ? new Date(inspectedPoint.timestamp).toLocaleString(
                            marketId === 'us' ? 'en-US' : 'en-IN',
                            ['1m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe)
                              ? {
                                  day: '2-digit',
                                  month: 'short',
                                  year: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: false,
                                  timeZone:
                                    marketId === 'india'
                                      ? 'Asia/Kolkata'
                                      : marketId === 'us'
                                        ? 'America/New_York'
                                        : 'UTC',
                                }
                              : {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                  timeZone:
                                    marketId === 'india'
                                      ? 'Asia/Kolkata'
                                      : marketId === 'us'
                                        ? 'America/New_York'
                                        : 'UTC',
                                }
                          )
                        : inspectedPoint.label}
                    </span>
                    <span>
                      O{' '}
                      <strong className={barUp ? 'text-[#089981]' : 'text-[#F23645]'}>
                        {formatAxisPrice(inspectedPoint.open)}
                      </strong>
                    </span>
                    <span>
                      H{' '}
                      <strong className={barUp ? 'text-[#089981]' : 'text-[#F23645]'}>
                        {formatAxisPrice(inspectedPoint.high)}
                      </strong>
                    </span>
                    <span>
                      L{' '}
                      <strong className={barUp ? 'text-[#089981]' : 'text-[#F23645]'}>
                        {formatAxisPrice(inspectedPoint.low)}
                      </strong>
                    </span>
                    <span>
                      C{' '}
                      <strong className={barUp ? 'text-[#089981]' : 'text-[#F23645]'}>
                        {formatAxisPrice(inspectedPoint.close)}
                      </strong>
                    </span>
                    <span className={`font-bold ${deltaUp ? 'text-[#089981]' : 'text-[#F23645]'}`}>
                      {deltaUp ? '+' : ''}
                      {formatAxisPrice(barDelta)} ({deltaUp ? '+' : ''}
                      {barPct.toFixed(2)}%)
                    </span>
                    {showMA && indicators.ma20[inspectedIdx] !== null && (
                      <span style={{ color: MA20_COLOR }}>
                        MA20 {formatAxisPrice(indicators.ma20[inspectedIdx]!)}
                      </span>
                    )}
                    {showEMA && indicators.ema9[inspectedIdx] !== null && (
                      <span style={{ color: EMA9_COLOR }}>
                        EMA9 {formatAxisPrice(indicators.ema9[inspectedIdx]!)}
                      </span>
                    )}
                    {showVWAP && indicators.vwap[inspectedIdx] !== null && (
                      <span style={{ color: VWAP_COLOR }}>
                        VWAP {formatAxisPrice(indicators.vwap[inspectedIdx]!)}
                      </span>
                    )}
                    {typeof inspectedPoint.volume === 'number' && (
                      <span className={palette.mutedText}>
                        Vol {formatCompactVolume(inspectedPoint.volume)}
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* Subtle pagination badge while fetching older historical candles */}
              {loadingOlder && (
                <div className="pointer-events-none absolute top-11 left-2 z-20 px-2 py-0.5 rounded bg-[#2962FF]/90 text-white text-[10px] font-bold shadow">
                  Loading older history...
                </div>
              )}

              {/* Drawing Tool Guidance Pill when placing 2-point tool */}
              {activeTool !== 'cursor' && (
                <div className="pointer-events-none absolute top-9 left-2 z-20 px-2.5 py-1 rounded-md bg-[#2962FF] text-white text-[11px] font-bold shadow-md">
                  {pendingDrawPt ? t('drawTapHint2') : t('drawTapHint1')}
                </div>
              )}

              {/* Crosshair Quick Entry Button */}
              {hudState.hoverPrice !== null && activeTool === 'cursor' && !draftOrder.active && (
                <button
                  type="button"
                  onClick={() => openDraftTradeAtPrice(hudState.hoverPrice!)}
                  className="hidden sm:inline-flex absolute bottom-8 left-2 z-20 min-h-[30px] px-2.5 rounded-lg bg-[#2962FF]/90 hover:bg-[#2962FF] text-white text-[11px] font-bold items-center gap-1 shadow-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('tradeAtCrosshair', { price: formatAxisPrice(hudState.hoverPrice) })}</span>
                </button>
              )}

              {/* Indicator Pane Readouts */}
              {paneRects.vol && (
                <div
                  className={`pointer-events-none absolute left-2 z-10 text-[10px] font-mono tabular-nums px-1.5 rounded ${palette.hudBg} ${palette.mutedText}`}
                  style={{ top: paneRects.vol.top + 2 }}
                >
                  {t('volumeLabel')}:{' '}
                  {hasAnyVolume ? formatCompactVolume(inspectedPoint?.volume) : t('volumeNa')}
                </div>
              )}
              {paneRects.rsi && (
                <div
                  className={`pointer-events-none absolute left-2 z-10 text-[10px] font-mono tabular-nums px-1.5 rounded ${palette.hudBg}`}
                  style={{ top: paneRects.rsi.top + 2 }}
                >
                  <span className={palette.mutedText}>RSI(14) </span>
                  <span style={{ color: RSI_COLOR }} className="font-bold">
                    {indicators.rsi14[inspectedIdx] !== null
                      ? indicators.rsi14[inspectedIdx]!.toFixed(2)
                      : '—'}
                  </span>
                </div>
              )}
              {paneRects.macd && (
                <div
                  className={`pointer-events-none absolute left-2 z-10 text-[10px] font-mono tabular-nums px-1.5 rounded flex items-center gap-2 ${palette.hudBg}`}
                  style={{ top: paneRects.macd.top + 2 }}
                >
                  <span className={palette.mutedText}>MACD(12,26,9)</span>
                  <span style={{ color: MACD_LINE_COLOR }} className="font-bold">
                    {indicators.macd.macd[inspectedIdx] !== null
                      ? indicators.macd.macd[inspectedIdx]!.toFixed(2)
                      : '—'}
                  </span>
                  <span style={{ color: MACD_SIGNAL_COLOR }} className="font-bold">
                    {indicators.macd.signal[inspectedIdx] !== null
                      ? indicators.macd.signal[inspectedIdx]!.toFixed(2)
                      : '—'}
                  </span>
                </div>
              )}

              {/* Floating "Jump to Latest" button */}
              {hudState.pannedBack && (
                <button
                  type="button"
                  onClick={handleJumpToLatest}
                  title={t('jumpToLatest')}
                  style={{ right: axisRightW + 10, top: Math.max(36, paneRects.main.bottom - 38) }}
                  className="absolute z-20 min-h-[32px] px-2.5 rounded-lg bg-[#2962FF]/95 hover:bg-[#2962FF] text-white text-[11px] font-bold shadow-lg inline-flex items-center gap-1 transition-transform active:scale-95"
                >
                  <span>{t('jumpToLatest')}</span>
                  <ChevronsRight className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Bottom-Right Price Scale Auto & Log Toggle Corner Buttons */}
              <div
                style={{ width: axisRightW - 2, height: xAxisH - 2 }}
                className={`absolute right-0 bottom-0 z-20 flex items-center justify-center gap-1 px-1 ${
                  darkTerminal ? 'bg-[#131722]' : 'bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setAutoScaleY((v) => {
                      const next = !v;
                      viewRef.current.autoScaleY = next;
                      return next;
                    });
                  }}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold transition-colors ${
                    autoScaleY ? 'bg-[#2962FF] text-white' : palette.btnIdle
                  }`}
                >
                  {t('priceScaleAuto')}
                </button>
                <button
                  type="button"
                  onClick={() => setLogScale((v) => !v)}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold transition-colors ${
                    logScale ? 'bg-[#2962FF] text-white' : palette.btnIdle
                  }`}
                >
                  {t('priceScaleLog')}
                </button>
              </div>

              {/* Action Feedback Toast */}
              {chartToast && (
                <div
                  className={`absolute top-12 right-24 z-30 px-3 py-2 rounded-lg text-xs font-bold shadow-lg border ${
                    chartToast.ok
                      ? 'bg-[#089981] text-white border-[#07826d]'
                      : 'bg-[#F23645] text-white border-[#d82a39]'
                  }`}
                >
                  {chartToast.message}
                </div>
              )}

              {/* High-DPI 60fps Canvas */}
              <canvas
                ref={canvasRef}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseLeave}
                onDoubleClick={handleCanvasDoubleClick}
                style={{
                  touchAction: isFullscreen || crosshairLocked || activeTool !== 'cursor' ? 'none' : 'pan-y',
                  width: '100%',
                  height: '100%',
                }}
                className={`block select-none ${activeTool === 'cursor' ? 'cursor-crosshair' : 'cursor-cell'}`}
              />
            </>
          )}
        </div>
      </div>

      {/* Interactive Chart Trade Planner Bar (Entry, Buy/Sell, SL, Target + Direct Execution) */}
      {draftOrder.active && points.length > 0 && (
        <div className={`px-3 sm:px-4 py-2.5 border-t space-y-2 ${palette.toolbarBg}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {/* BUY / SELL Side */}
              <div className={`flex items-center gap-0.5 p-0.5 rounded-lg border ${darkTerminal ? 'border-[#2A2E39] bg-[#131722]' : 'border-slate-200 bg-white'}`}>
                <button
                  type="button"
                  onClick={() => {
                    const ep = draftOrder.entryPriceChart || headerPrice || 1;
                    setDraftOrder((prev) => ({
                      ...prev,
                      side: 'BUY',
                      slPriceChart: Number((ep * 0.985).toFixed(6)),
                      tpPriceChart: Number((ep * 1.03).toFixed(6)),
                    }));
                  }}
                  className={`min-h-[32px] px-3 rounded-md text-xs font-bold transition-colors ${
                    draftOrder.side === 'BUY' ? 'bg-[#089981] text-white' : palette.btnIdle
                  }`}
                >
                  {t('demoBuy')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const ep = draftOrder.entryPriceChart || headerPrice || 1;
                    setDraftOrder((prev) => ({
                      ...prev,
                      side: 'SELL',
                      slPriceChart: Number((ep * 1.015).toFixed(6)),
                      tpPriceChart: Number((ep * 0.97).toFixed(6)),
                    }));
                  }}
                  className={`min-h-[32px] px-3 rounded-md text-xs font-bold transition-colors ${
                    draftOrder.side === 'SELL' ? 'bg-[#F23645] text-white' : palette.btnIdle
                  }`}
                >
                  {t('demoSell')}
                </button>
              </div>

              {/* MARKET vs LIMIT */}
              <div className={`flex items-center gap-0.5 p-0.5 rounded-lg border ${darkTerminal ? 'border-[#2A2E39] bg-[#131722]' : 'border-slate-200 bg-white'}`}>
                {(['MARKET', 'LIMIT'] as OrderType[]).map((ot) => (
                  <button
                    key={ot}
                    type="button"
                    onClick={() =>
                      setDraftOrder((prev) => ({
                        ...prev,
                        orderType: ot,
                        entryPriceChart:
                          ot === 'MARKET' && headerPrice ? headerPrice : prev.entryPriceChart,
                      }))
                    }
                    className={`min-h-[32px] px-2.5 rounded-md text-[11px] font-bold transition-colors ${
                      draftOrder.orderType === ot ? palette.btnActive : palette.btnIdle
                    }`}
                  >
                    {ot}
                  </button>
                ))}
              </div>

              {/* Qty & Entry Inputs */}
              <label className="inline-flex items-center gap-1 text-[11px] font-semibold">
                <span className={palette.mutedText}>{t('qtyLabel')}:</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={draftOrder.quantity}
                  onChange={(e) =>
                    setDraftOrder((prev) => ({ ...prev, quantity: e.target.value }))
                  }
                  className={`w-16 h-8 px-2 rounded-lg border text-xs font-mono tabular-nums font-bold focus:outline-none focus:ring-1 focus:ring-blue-500 ${palette.inputBg}`}
                />
              </label>

              <label className="inline-flex items-center gap-1 text-[11px] font-semibold">
                <span className={palette.mutedText}>{t('entryPriceInputLabel')}:</span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={
                    entryInputFocused
                      ? entryPriceText
                      : formatChartPriceInput(draftOrder.entryPriceChart, marketId)
                  }
                  onFocus={() => {
                    setEntryInputFocused(true);
                    setEntryPriceText(formatChartPriceInput(draftOrder.entryPriceChart, marketId));
                  }}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setEntryPriceText(raw);
                    const n = Number(raw);
                    if (Number.isFinite(n) && n > 0) {
                      setDraftOrder((prev) => ({
                        ...prev,
                        orderType: 'LIMIT',
                        entryPriceChart: n,
                      }));
                    }
                  }}
                  onBlur={() => setEntryInputFocused(false)}
                  className={`w-24 h-8 px-2 rounded-lg border text-xs font-mono tabular-nums font-bold focus:outline-none focus:ring-1 focus:ring-blue-500 ${palette.inputBg}`}
                />
              </label>
            </div>

            {/* Live R:R + Margin + Execute */}
            <div className="flex flex-wrap items-center gap-2">
              {draftRiskReward && (
                <span className="text-[11px] font-mono tabular-nums font-bold text-blue-400">
                  {t('riskRewardLabel')} 1:{draftRiskReward}
                </span>
              )}
              <span className={`text-[11px] font-mono tabular-nums ${palette.mutedText}`}>
                {formatInr(draftMarginInr)}
                {isTradingUnlocked && ` / ${formatInr(account.virtualBalanceInr)}`}
              </span>

              {(onBuy || onSell) && (
                <button
                  type="button"
                  onClick={() => {
                    const entryNative = Number(
                      (draftOrder.entryPriceChart * chartToNativeRatio).toFixed(6)
                    );
                    const prefill: ChartPrefillPayload = {
                      orderType: draftOrder.orderType,
                      limitPriceNative: draftOrder.orderType === 'LIMIT' ? entryNative : undefined,
                      stopLossNative: draftOrder.slPriceChart
                        ? Number((draftOrder.slPriceChart * chartToNativeRatio).toFixed(6))
                        : null,
                      takeProfitNative: draftOrder.tpPriceChart
                        ? Number((draftOrder.tpPriceChart * chartToNativeRatio).toFixed(6))
                        : null,
                      quantity: Number(draftOrder.quantity) || 1,
                    };
                    if (draftOrder.side === 'BUY' && onBuy) onBuy(prefill);
                    else if (draftOrder.side === 'SELL' && onSell) onSell(prefill);
                  }}
                  className={`min-h-[36px] px-2.5 rounded-lg border text-xs font-semibold ${
                    darkTerminal ? 'border-[#363A45]' : 'border-slate-300'
                  } ${palette.btnIdle}`}
                >
                  {t('fullTicketBtn')}
                </button>
              )}

              <button
                type="button"
                disabled={submittingChartOrder}
                onClick={() => void submitDraftOrderFromChart()}
                className={`min-h-[38px] px-4 rounded-xl text-white text-xs font-bold transition-colors whitespace-nowrap disabled:opacity-50 ${
                  draftOrder.side === 'BUY'
                    ? 'bg-[#089981] hover:bg-[#07826d]'
                    : 'bg-[#F23645] hover:bg-[#d82a39]'
                }`}
              >
                {submittingChartOrder
                  ? t('executing')
                  : t('placeDemoOrderBtn', {
                      side: draftOrder.side === 'BUY' ? t('demoBuy') : t('demoSell'),
                    })}
              </button>

              <button
                type="button"
                onClick={() => setDraftOrder((prev) => ({ ...prev, active: false }))}
                aria-label={t('close')}
                className={`min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center ${palette.btnIdle}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className={`text-[10.5px] ${palette.mutedText}`}>
            {t('dragLineHint')} · {t('demoSimulationTag')}
          </div>
        </div>
      )}

      {/* Mobile Fullscreen Thumb-Zone Demo Trading Bar */}
      {isFullscreen && onBuy && onSell && !draftOrder.active && (
        <div className={`sm:hidden px-3 py-2 border-t flex items-center gap-2 ${palette.toolbarBg}`}>
          <button
            type="button"
            onClick={() => onBuy()}
            className="flex-1 min-h-[44px] rounded-xl bg-[#089981] active:bg-[#07826d] text-white text-sm font-bold transition-colors"
          >
            {t('demoBuy')}
          </button>
          <button
            type="button"
            onClick={() => onSell()}
            className="flex-1 min-h-[44px] rounded-xl bg-[#F23645] active:bg-[#d82a39] text-white text-sm font-bold transition-colors"
          >
            {t('demoSell')}
          </button>
        </div>
      )}

      {/* Bottom Terminal Range & Gesture Hint Strip */}
      {points.length > 0 && (
        <div className={`px-3 sm:px-4 py-1.5 border-t text-[11px] font-mono tabular-nums flex flex-wrap items-center justify-between gap-2 ${palette.toolbarBg}`}>
          <div className={`flex flex-wrap items-center gap-2.5 ${palette.mutedText}`}>
            <span>
              {t('low')}:{' '}
              <strong className={darkTerminal ? 'text-slate-200' : 'text-slate-800'} dir="ltr">
                {formatVal(hudState.rawMin)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {t('high')}:{' '}
              <strong className={darkTerminal ? 'text-slate-200' : 'text-slate-800'} dir="ltr">
                {formatVal(hudState.rawMax)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {hudState.visibleCount}/{points.length}
            </span>
          </div>
          <span className={`text-[10.5px] font-sans ${palette.mutedText}`}>
            {t('chartTouchHint')} · {t('demoSimulationTag')}
          </span>
        </div>
      )}

      {showClosePosModal && openPos && (
        <ClosePositionModal position={openPos} onClose={() => setShowClosePosModal(false)} />
      )}
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(terminalBody, document.body);
  }

  return terminalBody;
};

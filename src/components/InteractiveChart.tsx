import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Anchor,
  ArrowUpRight,
  Bell,
  BellOff,
  Bookmark,
  Camera,
  CandlestickChart,
  Check,
  ChevronDown,
  ChevronsRight,
  Circle,
  Clock,
  Compass,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  GitBranch,
  GitFork,
  Highlighter,
  Info,
  Layers,
  Lock,
  Magnet,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Moon,
  MousePointer2,
  MoveHorizontal,
  MoveVertical,
  Paintbrush,
  PencilRuler,
  Percent,
  Plus,
  Redo2,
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
  Type,
  Undo2,
  Unlock,
  Waves,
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
import {
  DEFAULT_INDICATOR_CONFIG,
  type ChartDraftOrder,
  type ChartDrawing,
  type ChartDrawingPoint,
  type ChartPrefillPayload,
  type ChartStyle,
  type DrawingLineStyle,
  type DrawingToolType,
  type IndicatorConfig,
} from '../types/chartTools.ts';
import {
  BREAKOUT_ALERT_TOOLS,
  detectDrawingCross,
  FIXED_MULTIPOINT_COUNTS,
  FREEHAND_TOOLS,
  getDrawingLineDash,
  SINGLE_POINT_TOOLS,
} from '../utils/advancedDrawings.ts';
import { renderAdvancedDrawing } from '../utils/renderAdvancedDrawing.ts';
import { DrawingObjectTree } from './DrawingObjectTree.tsx';
import {
  loadChartDrawingsFromCloud,
  saveChartDrawingsToCloud,
} from '../utils/chartDrawingsCloud.ts';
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
  formatExchangeCandleCountdown,
  getLiveMarketSession,
} from '../utils/marketHours.ts';
import {
  computeATR,
  computeBollingerBands,
  computeEMA,
  computeHeikinAshi,
  computeMACD,
  computeRSI,
  computeSMA,
  computeStochastic,
  computeSupertrend,
  computeVWAP,
  formatCompactVolume,
  getDataFreshnessInfo,
} from '../utils/indicators.ts';
import {
  barIndexToTimestamp,
  clampStrokeWidth,
  computeMedianBarStepMs,
  computeTrendChannelOffsetY,
  distToSegment,
  formatChartPriceInput,
  hexToRgba,
  loadChartDrawings,
  moveDrawingPointAt,
  removeDrawingPointAt,
  resolveDrawingBarIndex,
  saveChartDrawings,
  snapPriceToCandleOHLC,
  translateDrawingPointsWithYMapper,
} from '../utils/chartGeometry.ts';
import { ClosePositionModal } from './ClosePositionModal.tsx';
import { setAppOrientation } from '../utils/orientation.ts';
import {
  computeMarketStructure,
  computeVisibleHighLow,
  computeVolumeProfile,
  detectCandlestickPatterns,
} from '../utils/chartInsights.ts';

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
  defaultFullscreen?: boolean;
  onExitFullscreen?: () => void;
  onBuy?: (prefill?: ChartPrefillPayload) => void;
  onSell?: (prefill?: ChartPrefillPayload) => void;
  aiSignalLevels?: {
    action: 'BUY' | 'SELL' | 'HOLD';
    entryNative: number;
    stopLossNative: number;
    target1Native: number;
    target2Native?: number;
  } | null;
}

const DEFAULT_TIMEFRAMES: ChartTimeframe[] = ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '1D', '1W', '1M', '3M', '1Y'];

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
const ATR_COLOR = '#06B6D4';
const STOCH_K_COLOR = '#3B82F6';
const STOCH_D_COLOR = '#F97316';
const MACD_LINE_COLOR = '#2962FF';
const MACD_SIGNAL_COLOR = '#FF6D00';
const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const FIB_EXT_LEVELS = [0, 0.618, 1, 1.272, 1.618, 2.0, 2.618];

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
  '3m': 3 * 60_000,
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

function isChannelTool(tool: DrawingToolType): tool is 'channel' | 'trendchannel' {
  return tool === 'channel' || tool === 'trendchannel';
}

const ChartLiveCountdown: React.FC<{ marketId: MarketId; timeframe: ChartTimeframe }> = React.memo(
  ({ marketId, timeframe }) => {
    const [now, setNow] = useState<number>(() => Date.now());
    useEffect(() => {
      const id = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(id);
    }, []);
    return <>{formatCandleCountdown(now, marketId, timeframe)}</>;
  }
);

const ChartLiveExchangeClock: React.FC<{ marketId: MarketId }> = React.memo(({ marketId }) => {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return <>{formatExchangeClock(now, marketId)}</>;
});

function isMultiPointTool(tool: DrawingToolType): tool is Exclude<DrawingToolType, 'cursor'> {
  return (
    tool === 'zigzag' ||
    tool === 'channel' ||
    tool === 'trendchannel' ||
    tool in FIXED_MULTIPOINT_COUNTS
  );
}

function isTwoPointTool(tool: DrawingToolType): tool is Exclude<DrawingToolType, 'cursor'> {
  return (
    tool !== 'cursor' &&
    !SINGLE_POINT_TOOLS.has(tool) &&
    !FREEHAND_TOOLS.has(tool) &&
    !isMultiPointTool(tool) &&
    tool !== 'text'
  );
}

function isPointInChannelBand(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  offsetPx: number,
  padPx = 10
): boolean {
  const minX = Math.min(x1, x2) - padPx;
  const maxX = Math.max(x1, x2) + padPx;
  if (px < minX || px > maxX) return false;
  if (Math.abs(x2 - x1) < 1) {
    const minY = Math.min(y1, y2, y1 + offsetPx, y2 + offsetPx) - padPx;
    const maxY = Math.max(y1, y2, y1 + offsetPx, y2 + offsetPx) + padPx;
    return py >= minY && py <= maxY;
  }
  const t = clamp((px - x1) / (x2 - x1), 0, 1);
  const baseAtX = y1 + t * (y2 - y1);
  const railAtX = baseAtX + offsetPx;
  return py >= Math.min(baseAtX, railAtX) - padPx && py <= Math.max(baseAtX, railAtX) + padPx;
}

function estimateBarStepMs(pts: ChartPoint[], timeframe: ChartTimeframe): number {
  return computeMedianBarStepMs(pts, DEFAULT_TF_MS[timeframe] || 60_000);
}

function formatProjectedTimeLabel(
  tsMs: number,
  timeframe: ChartTimeframe,
  marketId: MarketId
): string {
  const d = new Date(tsMs);
  const isIntraday = ['1m', '3m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe);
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

function formatCandleCountdown(
  nowMs: number,
  marketId: MarketId,
  timeframe: ChartTimeframe
): string {
  return formatExchangeCandleCountdown(nowMs, marketId, timeframe);
}

function formatExchangeClock(nowMs: number, marketId: MarketId): string {
  const s = getLiveMarketSession(marketId, nowMs);
  if (s.tzCode === 'IST') {
    return `${s.liveDateText} · ${s.liveClockText}`;
  }
  return `${s.liveClockText} · ${s.shortLabel}`;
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
  defaultFullscreen = false,
  onExitFullscreen,
  onBuy,
  onSell,
  aiSignalLevels = null,
}) => {
  const { t } = useLanguage();
  const {
    isTradingUnlocked,
    account,
    allAssetsMap,
    positions,
    pendingOrders,
    trades,
    positionMetrics,
    executeDemoOrder,
    updatePositionSlTp,
    cancelPendingOrder,
  } = useTrading();
  const liveNowRef = useRef<number>(Date.now());
  const chartPollInFlightRef = useRef<boolean>(false);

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
  const [isFullscreen, setIsFullscreen] = useState(defaultFullscreen);
  const [showMobileTools, setShowMobileTools] = useState(() =>
    defaultFullscreen
      ? typeof window !== 'undefined' && window.innerWidth >= 768
      : typeof window !== 'undefined'
        ? window.innerWidth >= 640 && !compact
        : !compact
  );

  // Technical Indicators
  const [showMA, setShowMA] = useState(initialShowMA ?? true);
  const [showEMA, setShowEMA] = useState(false);
  const [showBB, setShowBB] = useState(false);
  const [showVWAP, setShowVWAP] = useState(false);
  const [showSupertrend, setShowSupertrend] = useState(false);
  const [showAutoSR, setShowAutoSR] = useState(false);
  const [showVPVR, setShowVPVR] = useState(!compact);
  const [showPatterns, setShowPatterns] = useState(!compact);
  const [showVolume, setShowVolume] = useState(initialShowVolume ?? true);
  const [showRSI, setShowRSI] = useState(initialShowRSI ?? !compact);
  const [showMACD, setShowMACD] = useState(initialShowMACD ?? !compact);
  const [showATR, setShowATR] = useState(false);
  const [showStoch, setShowStoch] = useState(false);
  const [indicatorConfig, setIndicatorConfig] = useState<IndicatorConfig>(() => {
    try {
      const raw = localStorage.getItem(`sv360_ind_cfg_${marketId}`);
      if (raw) {
        return { ...DEFAULT_INDICATOR_CONFIG, ...(JSON.parse(raw) as Partial<IndicatorConfig>) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_INDICATOR_CONFIG;
  });
  const [showIndConfig, setShowIndConfig] = useState(false);

  // Price Scale & Crosshair
  const [autoScaleY, setAutoScaleY] = useState(true);
  const [logScale, setLogScale] = useState(false);
  const [crosshairLocked, setCrosshairLocked] = useState(false);
  const [magnetEnabled, setMagnetEnabled] = useState(false);

  // Drawing Tools state (persisted per symbol) + Undo / Redo Stacks + Explicit Price Marker Tool
  const [activeTool, setActiveTool] = useState<DrawingToolType>('cursor');
  const [priceMarkerMode, setPriceMarkerMode] = useState<boolean>(false);
  const [defaultDrawColor, setDefaultDrawColor] = useState<string>('#38BDF8');
  const [defaultStrokeWidth, setDefaultStrokeWidth] = useState<number>(2);
  const [drawings, setDrawings] = useState<ChartDrawing[]>(() =>
    loadChartDrawings(marketId, symbol)
  );
  const [undoStack, setUndoStack] = useState<ChartDrawing[][]>([]);
  const [redoStack, setRedoStack] = useState<ChartDrawing[][]>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [selectedPointIdx, setSelectedPointIdx] = useState<number | null>(null);
  const [pendingDrawPt, setPendingDrawPt] = useState<ChartDrawingPoint | null>(null);
  const [multiDrawPts, setMultiDrawPts] = useState<ChartDrawingPoint[]>([]);

  // 60fps imperative refs for zero-lag drawing drag & press-and-drag creation (no React re-render per frame)
  const drawingsRef = useRef<ChartDrawing[]>(drawings);
  const undoStackRef = useRef<ChartDrawing[][]>([]);
  const redoStackRef = useRef<ChartDrawing[][]>([]);
  const selectedDrawingIdRef = useRef<string | null>(null);
  const selectedPointIdxRef = useRef<number | null>(null);
  const pendingDrawPtRef = useRef<ChartDrawingPoint | null>(null);
  const multiDrawPtsRef = useRef<ChartDrawingPoint[]>([]);
  const liveMultiPreviewRef = useRef<ChartDrawingPoint | null>(null);
  const activeToolRef = useRef<DrawingToolType>('cursor');
  const priceMarkerModeRef = useRef<boolean>(false);
  const setActiveToolSync = useCallback((tool: DrawingToolType) => {
    activeToolRef.current = tool;
    setActiveTool(tool);
  }, []);
  const setPriceMarkerModeSync = useCallback((active: boolean) => {
    priceMarkerModeRef.current = active;
    setPriceMarkerMode(active);
  }, []);
  const loadedAssetKeyRef = useRef<string>(`${marketId}:${symbol.toUpperCase()}`);
  const [showObjectTree, setShowObjectTree] = useState(false);
  const cloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevCrossPriceRef = useRef<number | null>(null);
  const crossCooldownRef = useRef<Map<string, number>>(new Map());
  const [confirmClearDrawings, setConfirmClearDrawings] = useState(false);
  const confirmClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerClearAllDrawings = useCallback(() => {
    if (!confirmClearDrawings) {
      setConfirmClearDrawings(true);
      if (confirmClearTimerRef.current) clearTimeout(confirmClearTimerRef.current);
      confirmClearTimerRef.current = setTimeout(() => {
        setConfirmClearDrawings(false);
      }, 3500);
      return;
    }
    if (confirmClearTimerRef.current) {
      clearTimeout(confirmClearTimerRef.current);
      confirmClearTimerRef.current = null;
    }
    setConfirmClearDrawings(false);
    const prev = drawingsRef.current;
    if (prev.length === 0) return;
    const nextUndo = [...undoStackRef.current.slice(-29), prev];
    drawingsRef.current = [];
    undoStackRef.current = nextUndo;
    redoStackRef.current = [];
    pendingDrawPtRef.current = null;
    multiDrawPtsRef.current = [];
    liveMultiPreviewRef.current = null;
    liveCreateRef.current = null;
    liveBrushRef.current = null;
    selectedDrawingIdRef.current = null;
    selectedPointIdxRef.current = null;
    setUndoStack(nextUndo);
    setRedoStack([]);
    setDrawings([]);
    setSelectedDrawingId(null);
    setSelectedPointIdx(null);
    setPendingDrawPt(null);
    setMultiDrawPts([]);
    saveChartDrawings(marketId, symbol, []);
  }, [confirmClearDrawings, marketId, symbol]);
  useEffect(() => {
    return () => {
      if (confirmClearTimerRef.current) clearTimeout(confirmClearTimerRef.current);
    };
  }, []);
  drawingsRef.current = drawings;
  undoStackRef.current = undoStack;
  redoStackRef.current = redoStack;
  selectedDrawingIdRef.current = selectedDrawingId;
  selectedPointIdxRef.current = selectedPointIdx;
  pendingDrawPtRef.current = pendingDrawPt;
  const setMultiDrawPtsSync = useCallback((next: ChartDrawingPoint[]) => {
    multiDrawPtsRef.current = next;
    setMultiDrawPts(next);
  }, []);
  const liveDragRef = useRef<{
    id: string;
    points: ChartDrawingPoint[];
    origSnapshot: ChartDrawing[];
    undoPushed: boolean;
    moved: boolean;
  } | null>(null);
  const liveCreateRef = useRef<{
    tool: DrawingToolType;
    startPt: ChartDrawingPoint;
    endPt: ChartDrawingPoint;
    moved: boolean;
  } | null>(null);
  const liveBrushRef = useRef<{
    id: string;
    points: ChartDrawingPoint[];
    origSnapshot: ChartDrawing[];
    moved: boolean;
  } | null>(null);
  const [textModal, setTextModal] = useState<{
    mode: 'create' | 'edit';
    point?: ChartDrawingPoint;
    drawingId?: string;
    value: string;
  } | null>(null);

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

  // Load persisted drawings & chart layout when asset changes
  useEffect(() => {
    liveDragRef.current = null;
    liveCreateRef.current = null;
    liveBrushRef.current = null;
    const loaded = loadChartDrawings(marketId, symbol);
    loadedAssetKeyRef.current = `${marketId}:${symbol.toUpperCase()}`;
    setConfirmClearDrawings(false);
    if (confirmClearTimerRef.current) {
      clearTimeout(confirmClearTimerRef.current);
      confirmClearTimerRef.current = null;
    }
    drawingsRef.current = loaded;
    undoStackRef.current = [];
    redoStackRef.current = [];
    selectedDrawingIdRef.current = null;
    selectedPointIdxRef.current = null;
    pendingDrawPtRef.current = null;
    multiDrawPtsRef.current = [];
    liveMultiPreviewRef.current = null;
    activeToolRef.current = 'cursor';
    priceMarkerModeRef.current = false;
    setDrawings(loaded);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedDrawingId(null);
    setSelectedPointIdx(null);
    setPendingDrawPt(null);
    setMultiDrawPts([]);
    setPriceMarkerMode(false);
    setActiveTool('cursor');
    setTextModal(null);
    setDraftOrder((prev) => ({ ...prev, active: false }));
  }, [marketId, symbol]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(`sv360_chart_layout_${marketId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          chartStyle?: ChartStyle;
          showMA?: boolean;
          showEMA?: boolean;
          showBB?: boolean;
          showVWAP?: boolean;
          showSupertrend?: boolean;
          showAutoSR?: boolean;
          showVPVR?: boolean;
          showPatterns?: boolean;
          showVolume?: boolean;
          showRSI?: boolean;
          showMACD?: boolean;
          showATR?: boolean;
          showStoch?: boolean;
          darkTerminal?: boolean;
          indicatorConfig?: Partial<IndicatorConfig>;
        };
        if (parsed.chartStyle) setChartStyle(parsed.chartStyle);
        if (typeof parsed.showMA === 'boolean') setShowMA(parsed.showMA);
        if (typeof parsed.showEMA === 'boolean') setShowEMA(parsed.showEMA);
        if (typeof parsed.showBB === 'boolean') setShowBB(parsed.showBB);
        if (typeof parsed.showVWAP === 'boolean') setShowVWAP(parsed.showVWAP);
        if (typeof parsed.showSupertrend === 'boolean') setShowSupertrend(parsed.showSupertrend);
        if (typeof parsed.showAutoSR === 'boolean') setShowAutoSR(parsed.showAutoSR);
        if (typeof parsed.showVPVR === 'boolean') setShowVPVR(parsed.showVPVR);
        if (typeof parsed.showPatterns === 'boolean') setShowPatterns(parsed.showPatterns);
        if (typeof parsed.showVolume === 'boolean') setShowVolume(parsed.showVolume);
        if (typeof parsed.showRSI === 'boolean') setShowRSI(parsed.showRSI);
        if (typeof parsed.showMACD === 'boolean') setShowMACD(parsed.showMACD);
        if (typeof parsed.showATR === 'boolean') setShowATR(parsed.showATR);
        if (typeof parsed.showStoch === 'boolean') setShowStoch(parsed.showStoch);
        if (typeof parsed.darkTerminal === 'boolean') setDarkTerminal(parsed.darkTerminal);
        if (parsed.indicatorConfig) {
          setIndicatorConfig({ ...DEFAULT_INDICATOR_CONFIG, ...parsed.indicatorConfig });
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [marketId]);

  useEffect(() => {
    try {
      localStorage.setItem(`sv360_ind_cfg_${marketId}`, JSON.stringify(indicatorConfig));
    } catch {
      // ignore storage errors
    }
  }, [marketId, indicatorConfig]);

  useEffect(() => {
    // Prevent stale drawings from a previous symbol from overwriting the newly selected asset's storage
    if (loadedAssetKeyRef.current !== `${marketId}:${symbol.toUpperCase()}`) return;
    saveChartDrawings(marketId, symbol, drawings);
    // Debounced verified-owner Firestore cloud sync (single bounded doc per symbol)
    if (!isTradingUnlocked) return;
    if (cloudSyncTimerRef.current) clearTimeout(cloudSyncTimerRef.current);
    cloudSyncTimerRef.current = setTimeout(() => {
      void saveChartDrawingsToCloud(marketId, symbol, drawings);
    }, 1800);
    return () => {
      if (cloudSyncTimerRef.current) clearTimeout(cloudSyncTimerRef.current);
    };
  }, [marketId, symbol, drawings, isTradingUnlocked]);

  // One-time cloud hydration per verified user + symbol (merges seamlessly if local is empty)
  useEffect(() => {
    if (!isTradingUnlocked) return;
    let cancelled = false;
    void loadChartDrawingsFromCloud(marketId, symbol)
      .then((cloudList) => {
        if (cancelled || !cloudList || cloudList.length === 0) return;
        const local = drawingsRef.current;
        if (local.length === 0) {
          drawingsRef.current = cloudList;
          setDrawings(cloudList);
          saveChartDrawings(marketId, symbol, cloudList);
        }
      })
      .catch(() => {
        // Offline / unverified safely falls back to localStorage
      });
    return () => {
      cancelled = true;
    };
  }, [marketId, symbol, isTradingUnlocked]);

  const applyDrawingsMutation = useCallback(
    (updater: (prev: ChartDrawing[]) => ChartDrawing[]) => {
      liveDragRef.current = null;
      liveCreateRef.current = null;
      liveBrushRef.current = null;
      const prev = drawingsRef.current;
      const next = updater(prev);
      if (next !== prev) {
        const nextUndo = [...undoStackRef.current.slice(-29), prev];
        drawingsRef.current = next;
        undoStackRef.current = nextUndo;
        redoStackRef.current = [];
        setUndoStack(nextUndo);
        setRedoStack([]);
        setDrawings(next);
        saveChartDrawings(marketId, symbol, next);
      }
    },
    [marketId, symbol]
  );

  const pushUndoSnapshot = useCallback((snapshot: ChartDrawing[]) => {
    const nextUndo = [...undoStackRef.current.slice(-29), snapshot];
    undoStackRef.current = nextUndo;
    redoStackRef.current = [];
    setUndoStack(nextUndo);
    setRedoStack([]);
  }, []);

  const handleUndoDrawing = useCallback(() => {
    liveDragRef.current = null;
    liveCreateRef.current = null;
    liveBrushRef.current = null;
    const u = undoStackRef.current;
    if (u.length === 0) return;
    const previous = u[u.length - 1];
    const curr = drawingsRef.current;
    const nextUndo = u.slice(0, -1);
    const nextRedo = [...redoStackRef.current.slice(-29), curr];
    undoStackRef.current = nextUndo;
    redoStackRef.current = nextRedo;
    drawingsRef.current = previous;
    selectedDrawingIdRef.current = null;
    selectedPointIdxRef.current = null;
    setUndoStack(nextUndo);
    setRedoStack(nextRedo);
    setDrawings(previous);
    setSelectedDrawingId(null);
    setSelectedPointIdx(null);
    saveChartDrawings(marketId, symbol, previous);
  }, [marketId, symbol]);

  const handleRedoDrawing = useCallback(() => {
    liveDragRef.current = null;
    liveCreateRef.current = null;
    liveBrushRef.current = null;
    const r = redoStackRef.current;
    if (r.length === 0) return;
    const next = r[r.length - 1];
    const curr = drawingsRef.current;
    const nextRedo = r.slice(0, -1);
    const nextUndo = [...undoStackRef.current.slice(-29), curr];
    undoStackRef.current = nextUndo;
    redoStackRef.current = nextRedo;
    drawingsRef.current = next;
    selectedDrawingIdRef.current = null;
    selectedPointIdxRef.current = null;
    setRedoStack(nextRedo);
    setUndoStack(nextUndo);
    setDrawings(next);
    setSelectedDrawingId(null);
    setSelectedPointIdx(null);
    saveChartDrawings(marketId, symbol, next);
  }, [marketId, symbol]);

  const handleSaveLayout = useCallback(() => {
    try {
      localStorage.setItem(
        `sv360_chart_layout_${marketId}`,
        JSON.stringify({
          chartStyle,
          timeframe,
          showMA,
          showEMA,
          showBB,
          showVWAP,
          showSupertrend,
          showAutoSR,
          showVPVR,
          showPatterns,
          showVolume,
          showRSI,
          showMACD,
          showATR,
          showStoch,
          darkTerminal,
          indicatorConfig,
        })
      );
      setChartToast({ ok: true, message: `Saved chart layout for ${marketId.toUpperCase()} market.` });
    } catch {
      setChartToast({ ok: false, message: 'Could not save chart layout on this device.' });
    }
  }, [
    marketId,
    chartStyle,
    timeframe,
    showMA,
    showEMA,
    showBB,
    showVWAP,
    showSupertrend,
    showAutoSR,
    showVPVR,
    showPatterns,
    showVolume,
    showRSI,
    showMACD,
    showATR,
    showStoch,
    darkTerminal,
    indicatorConfig,
  ]);

  const handleScreenshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `StockView360_${symbol}_${timeframe}_${Date.now()}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setChartToast({ ok: true, message: `Chart screenshot saved (${symbol} ${timeframe}).` });
    } catch {
      setChartToast({ ok: false, message: 'Screenshot export unavailable on this WebView.' });
    }
  }, [symbol, timeframe]);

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

  const assetTradeMarkers = useMemo(() => {
    if (!isTradingUnlocked || !Array.isArray(trades) || trades.length === 0) return [];
    const targetId = resolvedAsset ? sanitizeFirestoreId(resolvedAsset.assetId) : '';
    return trades
      .filter(
        (tr) =>
          tr.status === 'EXECUTED' &&
          tr.priceNative > 0 &&
          ((targetId && tr.assetId === targetId) ||
            (tr.market === marketId && tr.symbol.toUpperCase() === symbol.toUpperCase()))
      )
      .slice(0, 40)
      .map((tr) => ({
        id: tr.id,
        side: tr.side,
        timeMs: Date.parse(tr.executedAt || tr.createdAt || ''),
        priceNative: tr.priceNative,
      }))
      .filter((m) => Number.isFinite(m.timeMs) && m.timeMs > 0);
  }, [isTradingUnlocked, trades, resolvedAsset, marketId, symbol]);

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
    hoverExactBarIdx: number | null;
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
    hoverExactBarIdx: null,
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
  const isLandscapeLockedRef = useRef(isLandscapeLocked);
  const enteredFsForRotateRef = useRef(false);
  const crosshairLockedRef = useRef(crosshairLocked);
  const lastTouchTsRef = useRef<number>(0);
  isFullscreenRef.current = isFullscreen;
  isLandscapeLockedRef.current = isLandscapeLocked;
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
    const prevOverscrollBody = document.body.style.overscrollBehavior;
    const prevOverscrollHtml = document.documentElement.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    document.documentElement.style.overscrollBehavior = 'none';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscrollBody;
      document.documentElement.style.overscrollBehavior = prevOverscrollHtml;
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
        if (
          activeToolRef.current === 'zigzag' &&
          multiDrawPtsRef.current.length >= 2
        ) {
          actionsRef.current.finishZigzagDrawing();
          return;
        }
        if (
          isChannelTool(activeToolRef.current) &&
          multiDrawPtsRef.current.length >= 2
        ) {
          actionsRef.current.finishChannelDrawing();
          return;
        }
        if (activeToolRef.current !== 'cursor' || priceMarkerModeRef.current) {
          actionsRef.current.exitDrawingModeSync();
          return;
        }
        if (isFullscreen) {
          setIsFullscreen(false);
          setIsLandscapeLocked(false);
          enteredFsForRotateRef.current = false;
          void setAppOrientation('portrait');
          onExitFullscreen?.();
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingId) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        applyDrawingsMutation((prev) => prev.filter((d) => d.id !== selectedDrawingId));
        setSelectedDrawingId(null);
        setSelectedPointIdx(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isFullscreen,
    pendingDrawPt,
    multiDrawPts.length,
    activeTool,
    priceMarkerMode,
    crosshairLocked,
    selectedDrawingId,
    showIndicatorsMenu,
    showStyleMenu,
    applyDrawingsMutation,
  ]);

  const enterNativeFullscreen = async () => {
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
  };

  const exitNativeFullscreen = async () => {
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
  };

  const toggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      // Keep mobile screen 100% open for candlesticks; toggle tools rail with 1 tap
      setShowMobileTools(typeof window !== 'undefined' && window.innerWidth >= 768);
      viewRef.current.wheelHintActive = true;
      if (compact) {
        setShowRSI(false);
        setShowMACD(false);
      }
      await enterNativeFullscreen();
      // Keep screen locked to portrait until the user explicitly taps the Rotate button
    } else {
      setIsFullscreen(false);
      setIsLandscapeLocked(false);
      enteredFsForRotateRef.current = false;
      void setAppOrientation('portrait');
      onExitFullscreen?.();
      await exitNativeFullscreen();
    }
  };

  const toggleLandscapeRotation = async () => {
    if (!isLandscapeLocked) {
      const wasFullscreen = isFullscreenRef.current;
      if (!wasFullscreen) {
        enteredFsForRotateRef.current = true;
        setIsFullscreen(true);
        setShowMobileTools(typeof window !== 'undefined' && window.innerWidth >= 768);
        viewRef.current.wheelHintActive = true;
        if (compact) {
          setShowRSI(false);
          setShowMACD(false);
        }
        await enterNativeFullscreen();
      } else {
        enteredFsForRotateRef.current = false;
      }

      const mode = await setAppOrientation('landscape');
      if (mode === 'native' || mode === 'web') {
        setIsLandscapeLocked(true);
      } else {
        setIsLandscapeLocked(false);
        enteredFsForRotateRef.current = false;
        setChartToast({
          ok: true,
          message: 'Auto-rotate is off. Full-screen chart opened — landscape rotate needs the updated app or a supported mobile browser.',
        });
      }
    } else {
      await setAppOrientation('portrait');
      setIsLandscapeLocked(false);
      if (enteredFsForRotateRef.current) {
        enteredFsForRotateRef.current = false;
        setIsFullscreen(false);
        onExitFullscreen?.();
        await exitNativeFullscreen();
      }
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
      if (isLandscapeLockedRef.current) {
        void setAppOrientation('portrait');
      }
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
          // Preserve any older history already paginated by the user and skip React re-render if latest candle is unchanged
          setChartData((prev) => {
            if (!prev || prev.symbol !== normalized.symbol || prev.timeframe !== normalized.timeframe) {
              return normalized;
            }
            if (prev.points.length === 0 || validPoints.length === 0) return normalized;
            const prevLast = prev.points[prev.points.length - 1];
            const nextLast = validPoints[validPoints.length - 1];
            if (
              prevLast.timestamp === nextLast.timestamp &&
              prevLast.close === nextLast.close &&
              prevLast.high === nextLast.high &&
              prevLast.low === nextLast.low &&
              prevLast.open === nextLast.open &&
              prevLast.volume === nextLast.volume &&
              prev.quoteStatus === normalized.quoteStatus
            ) {
              return prev;
            }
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

  // Auto-poll live intraday feeds every 3s (delayed at 5s) with in-flight guard so Indian/US/FX charts run smoothly like Bitcoin
  useEffect(() => {
    const isIntraday = ['1m', '3m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe);
    if (!isIntraday) return;
    if (chartData?.quoteStatus !== 'live' && chartData?.quoteStatus !== 'delayed') return;
    const pollMs = chartData.quoteStatus === 'live' ? 3_000 : 5_000;
    const timer = setInterval(() => {
      if (chartPollInFlightRef.current) return;
      chartPollInFlightRef.current = true;
      void loadChart(true).finally(() => {
        chartPollInFlightRef.current = false;
      });
    }, pollMs);
    return () => clearInterval(timer);
  }, [timeframe, chartData?.quoteStatus, loadChart]);

  // Lightweight ref-only 1s clock tick for canvas countdown (never triggers full-chart React re-render or interrupts active drags)
  useEffect(() => {
    const tick = setInterval(() => {
      liveNowRef.current = Date.now();
      if (
        !liveDragRef.current &&
        !liveCreateRef.current &&
        !liveBrushRef.current &&
        !liveMultiPreviewRef.current
      ) {
        scheduleDrawRef.current();
      }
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

  // Compute full-history Technical Indicators using configurable periods
  const indicators = useMemo(() => {
    const closes = points.map((p) => p.close);
    return {
      ma20: computeSMA(closes, Math.max(2, indicatorConfig.smaFast)),
      ma50: computeSMA(closes, Math.max(2, indicatorConfig.smaSlow)),
      ema9: computeEMA(closes, Math.max(2, indicatorConfig.emaFast)),
      ema21: computeEMA(closes, Math.max(2, indicatorConfig.emaSlow)),
      bb: computeBollingerBands(closes, Math.max(2, indicatorConfig.bbPeriod), Math.max(0.5, indicatorConfig.bbMult)),
      vwap: computeVWAP(points),
      supertrend: computeSupertrend(points, Math.max(2, indicatorConfig.stPeriod), Math.max(0.5, indicatorConfig.stMult)),
      rsi14: computeRSI(closes, Math.max(2, indicatorConfig.rsiPeriod)),
      macd: computeMACD(
        closes,
        Math.max(2, indicatorConfig.macdFast),
        Math.max(3, indicatorConfig.macdSlow),
        Math.max(2, indicatorConfig.macdSignal)
      ),
      atr: computeATR(points, Math.max(2, indicatorConfig.atrPeriod)),
      stoch: computeStochastic(points, Math.max(2, indicatorConfig.stochK), Math.max(1, indicatorConfig.stochD)),
    };
  }, [points, indicatorConfig]);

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
  const extraPaneCount =
    (showVolume ? 1 : 0) +
    (showRSI ? 1 : 0) +
    (showMACD ? 1 : 0) +
    (showATR ? 1 : 0) +
    (showStoch ? 1 : 0);
  const effectiveHeight = useMemo(() => {
    if (isFullscreen) return Math.max(320, containerSize.height);
    const perExtra = compact ? 46 : 60;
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
  }, [height, isFullscreen, showVolume, showRSI, showMACD, showATR, showStoch, loading, hasCanvas, showMobileTools, draftOrder.active]);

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

  // Live Trendline Breakout Alert Watcher (evaluates alertOnCross drawings on price ticks)
  useEffect(() => {
    if (!headerPrice || !Number.isFinite(headerPrice) || headerPrice <= 0) return;
    const prev = prevCrossPriceRef.current;
    prevCrossPriceRef.current = headerPrice;
    if (prev === null || prev === headerPrice || points.length < 2) return;
    const stepMs = estimateBarStepMs(points, timeframe);
    const now = Date.now();
    for (const dr of drawingsRef.current) {
      if (!dr.alertOnCross || dr.hidden) continue;
      const lastHit = crossCooldownRef.current.get(dr.id) ?? 0;
      if (now - lastHit < 60_000) continue;
      const cross = detectDrawingCross(dr, prev, headerPrice, points, stepMs);
      if (cross) {
        crossCooldownRef.current.set(dr.id, now);
        const dirWord = cross === 'UP' ? 'crossed ABOVE' : 'crossed BELOW';
        const msg = `${symbol} ${dirWord} ${dr.text || dr.tool.toUpperCase()} (${formatAxisPrice(headerPrice)})`;
        setChartToast({ ok: cross === 'UP', message: `Alert: ${msg}` });
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try {
            new Notification('Stock View 360 Breakout Alert', { body: msg });
          } catch {
            // Ignore notification errors in restricted WebViews
          }
        }
      }
    }
  }, [headerPrice, points, timeframe, symbol, formatAxisPrice]);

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
    const volW = showVolume ? (isShortLandscape ? 0.14 : 0.16) : 0;
    const rsiW = showRSI ? (isShortLandscape ? 0.11 : 0.14) : 0;
    const macdW = showMACD ? (isShortLandscape ? 0.11 : 0.14) : 0;
    const atrW = showATR ? (isShortLandscape ? 0.11 : 0.14) : 0;
    const stochW = showStoch ? (isShortLandscape ? 0.11 : 0.14) : 0;
    const mainW = Math.max(isShortLandscape ? 0.56 : 0.38, 1 - volW - rsiW - macdW - atrW - stochW);
    const sum = mainW + volW + rsiW + macdW + atrW + stochW;

    const gap = isShortLandscape ? 5 : 8;
    const totalGaps = extraPaneCount * gap;
    const usableH = Math.max(120, totalChartH - totalGaps);
    let cursorY = padTop;

    const mainH = usableH * (mainW / sum);
    const main: PaneRect = { top: cursorY, height: mainH, bottom: cursorY + mainH };
    cursorY += mainH + (extraPaneCount > 0 ? gap : 0);

    let remaining = extraPaneCount;
    let vol: PaneRect | null = null;
    if (showVolume) {
      remaining--;
      const h = usableH * (volW / sum);
      vol = { top: cursorY, height: h, bottom: cursorY + h };
      cursorY += h + (remaining > 0 ? gap : 0);
    }

    let rsi: PaneRect | null = null;
    if (showRSI) {
      remaining--;
      const h = usableH * (rsiW / sum);
      rsi = { top: cursorY, height: h, bottom: cursorY + h };
      cursorY += h + (remaining > 0 ? gap : 0);
    }

    let macd: PaneRect | null = null;
    if (showMACD) {
      remaining--;
      const h = usableH * (macdW / sum);
      macd = { top: cursorY, height: h, bottom: cursorY + h };
      cursorY += h + (remaining > 0 ? gap : 0);
    }

    let atr: PaneRect | null = null;
    if (showATR) {
      remaining--;
      const h = usableH * (atrW / sum);
      atr = { top: cursorY, height: h, bottom: cursorY + h };
      cursorY += h + (remaining > 0 ? gap : 0);
    }

    let stoch: PaneRect | null = null;
    if (showStoch) {
      const h = usableH * (stochW / sum);
      stoch = { top: cursorY, height: h, bottom: cursorY + h };
    }

    return { main, vol, rsi, macd, atr, stoch };
  }, [totalChartH, extraPaneCount, showVolume, showRSI, showMACD, showATR, showStoch, isFullscreen, containerSize.height]);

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

      activeToolRef.current = 'cursor';
      priceMarkerModeRef.current = false;
      pendingDrawPtRef.current = null;
      setActiveTool('cursor');
      setPriceMarkerMode(false);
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
    showVPVR,
    showPatterns,
    showVolume,
    showRSI,
    showMACD,
    showATR,
    showStoch,
    indicatorConfig,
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
    selectedPointIdx,
    pendingDrawPt,
    multiDrawPts,
    activeTool,
    priceMarkerMode,
    defaultDrawColor,
    defaultStrokeWidth,
    magnetEnabled,
    draftOrder,
    openPos,
    posMetric: openPos ? positionMetrics[openPos.assetId] : undefined,
    assetPendingOrders,
    assetTradeMarkers,
    nativeToChartRatio,
    chartToNativeRatio,
    unitInrPerChartUnit,
    aiSignalLevels,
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
    showVPVR,
    showPatterns,
    showVolume,
    showRSI,
    showMACD,
    showATR,
    showStoch,
    indicatorConfig,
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
    selectedPointIdx,
    pendingDrawPt,
    multiDrawPts,
    activeTool,
    priceMarkerMode,
    defaultDrawColor,
    defaultStrokeWidth,
    magnetEnabled,
    draftOrder,
    openPos,
    posMetric: openPos ? positionMetrics[openPos.assetId] : undefined,
    assetPendingOrders,
    assetTradeMarkers,
    nativeToChartRatio,
    chartToNativeRatio,
    unitInrPerChartUnit,
    aiSignalLevels,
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

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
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
          bg: '#0A0F1A',
          gridLine: '#151E2E',
          divider: '#1E2A40',
          axisText: '#94A3B8',
          crosshair: '#38BDF8',
          pillText: '#F1F5F9',
          badgeBg: '#131C2E',
        }
      : {
          bg: '#FAFBFD',
          gridLine: '#E8EDF5',
          divider: '#CBD5E1',
          axisText: '#475569',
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

    // Visible-Range Volume Profile (VPVR) + Value Area + Point of Control (drawn subtly behind candles)
    const hasVisibleBars = firstVis <= lastVis && firstVis >= 0 && lastVis < N;
    if (p.showVPVR && hasVisibleBars && lastVis - firstVis >= 6) {
      const vp = computeVolumeProfile(rawPts, firstVis, lastVis, 22);
      if (vp) {
        const maxProfileW = Math.min(110, Math.max(44, p.plotW * 0.16));
        ctx.save();
        // Subtle Value Area band highlight
        const vaTopY = clamp(getPriceY(vp.valueAreaHigh), p.paneRects.main.top, p.paneRects.main.bottom);
        const vaBotY = clamp(getPriceY(vp.valueAreaLow), p.paneRects.main.top, p.paneRects.main.bottom);
        ctx.fillStyle = p.darkTerminal ? 'rgba(56, 189, 248, 0.04)' : 'rgba(14, 165, 233, 0.05)';
        ctx.fillRect(p.padLeft, Math.min(vaTopY, vaBotY), p.plotW, Math.max(1, Math.abs(vaBotY - vaTopY)));

        for (let k = 0; k < vp.buckets.length; k++) {
          const b = vp.buckets[k];
          if (b.totalVol <= 0) continue;
          const yTop = getPriceY(b.priceHigh);
          const yBot = getPriceY(b.priceLow);
          const bh = Math.max(1.5, Math.abs(yBot - yTop) - 1);
          const y = Math.min(yTop, yBot) + 0.5;
          const barW = (b.totalVol / vp.maxVol) * maxProfileW;
          const bullFrac = b.totalVol > 0 ? b.bullVol / b.totalVol : 0.5;
          const bullW = barW * bullFrac;
          const bearW = barW - bullW;
          const isPoc = k === vp.pocBucketIdx;
          const xStart = plotRight - barW;
          ctx.fillStyle = isPoc
            ? 'rgba(245, 158, 11, 0.42)'
            : 'rgba(8, 153, 129, 0.20)';
          if (bullW > 0.5) ctx.fillRect(xStart, y, bullW, bh);
          ctx.fillStyle = isPoc
            ? 'rgba(245, 158, 11, 0.30)'
            : 'rgba(242, 54, 69, 0.20)';
          if (bearW > 0.5) ctx.fillRect(xStart + bullW, y, bearW, bh);
        }

        // Crisp dashed Point of Control (POC) horizontal anchor line
        const pocY = Math.round(getPriceY(vp.pocPrice)) + 0.5;
        if (pocY >= p.paneRects.main.top + 4 && pocY <= p.paneRects.main.bottom - 4) {
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(p.padLeft, pocY);
          ctx.lineTo(plotRight, pocY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
          const pocLbl = `POC ${p.formatAxisPrice(vp.pocPrice)}`;
          const tw = ctx.measureText(pocLbl).width + 6;
          ctx.fillStyle = p.darkTerminal ? 'rgba(245, 158, 11, 0.22)' : 'rgba(245, 158, 11, 0.18)';
          ctx.beginPath();
          ctx.roundRect(plotRight - tw - 4, pocY - 14, tw, 12, 3);
          ctx.fill();
          ctx.fillStyle = p.darkTerminal ? '#FCD34D' : '#92400E';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'middle';
          ctx.fillText(pocLbl, plotRight - 7, pocY - 8);
        }
        ctx.restore();
      }
    }

    // Price Action Rendering (Razor-sharp pixel-snapped Candles / Hollow / Heikin / OHLC Bars / Line / Baseline / Area)
    const visFirstClose = hasVisibleBars ? pts[firstVis].close : pts[N - 1].close;
    const visLastClose = hasVisibleBars ? pts[lastVis].close : pts[N - 1].close;
    const visIsUp = visLastClose >= visFirstClose;

    if (p.chartStyle === 'line') {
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
        ctx.lineCap = 'round';
        ctx.stroke();

        // Live terminal beacon dot at latest visible bar
        const lx = getBarX(lastVis);
        const ly = getPriceY(pts[lastVis].close);
        ctx.fillStyle = visIsUp ? 'rgba(8,153,129,0.22)' : 'rgba(242,54,69,0.22)';
        ctx.beginPath();
        ctx.arc(lx, ly, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = visIsUp ? BULL_COLOR : BEAR_COLOR;
        ctx.beginPath();
        ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (p.chartStyle === 'baseline') {
      if (hasVisibleBars) {
        const baseVal = visFirstClose;
        const baseY = getPriceY(baseVal);
        ctx.save();
        ctx.strokeStyle = theme.axisText;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(p.padLeft, baseY);
        ctx.lineTo(plotRight, baseY);
        ctx.stroke();
        ctx.restore();

        // Above baseline (green)
        ctx.save();
        ctx.beginPath();
        ctx.rect(p.padLeft, p.paneRects.main.top, p.plotW, Math.max(0, baseY - p.paneRects.main.top));
        ctx.clip();
        ctx.beginPath();
        for (let i = firstVis; i <= lastVis; i++) {
          const cx = getBarX(i);
          const cy = getPriceY(pts[i].close);
          if (i === firstVis) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        }
        ctx.strokeStyle = BULL_COLOR;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.lineTo(getBarX(lastVis), baseY);
        ctx.lineTo(getBarX(firstVis), baseY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(8,153,129,0.18)';
        ctx.fill();
        ctx.restore();

        // Below baseline (red)
        ctx.save();
        ctx.beginPath();
        ctx.rect(p.padLeft, baseY, p.plotW, Math.max(0, p.paneRects.main.bottom - baseY));
        ctx.clip();
        ctx.beginPath();
        for (let i = firstVis; i <= lastVis; i++) {
          const cx = getBarX(i);
          const cy = getPriceY(pts[i].close);
          if (i === firstVis) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        }
        ctx.strokeStyle = BEAR_COLOR;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.lineTo(getBarX(lastVis), baseY);
        ctx.lineTo(getBarX(firstVis), baseY);
        ctx.closePath();
        ctx.fillStyle = 'rgba(242,54,69,0.18)';
        ctx.fill();
        ctx.restore();
      }
    } else if (p.chartStyle === 'area') {
      if (hasVisibleBars) {
        ctx.beginPath();
        for (let i = firstVis; i <= lastVis; i++) {
          const cx = getBarX(i);
          const cy = getPriceY(pts[i].close);
          if (i === firstVis) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        }
        ctx.strokeStyle = visIsUp ? BULL_COLOR : BEAR_COLOR;
        ctx.lineWidth = 2.3;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();

        const grad = ctx.createLinearGradient(0, p.paneRects.main.top, 0, p.paneRects.main.bottom);
        const baseRgb = visIsUp ? '8,153,129' : '242,54,69';
        grad.addColorStop(0, `rgba(${baseRgb},0.32)`);
        grad.addColorStop(0.65, `rgba(${baseRgb},0.10)`);
        grad.addColorStop(1, `rgba(${baseRgb},0.01)`);
        ctx.lineTo(getBarX(lastVis), p.paneRects.main.bottom);
        ctx.lineTo(getBarX(firstVis), p.paneRects.main.bottom);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        const lx = getBarX(lastVis);
        const ly = getPriceY(pts[lastVis].close);
        ctx.fillStyle = `rgba(${baseRgb},0.26)`;
        ctx.beginPath();
        ctx.arc(lx, ly, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = visIsUp ? BULL_COLOR : BEAR_COLOR;
        ctx.beginPath();
        ctx.arc(lx, ly, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (p.chartStyle === 'bars') {
      const tickHalf = Math.max(2, candleW * 0.45);
      for (let i = firstVis; i <= lastVis; i++) {
        const pt = pts[i];
        const cx = Math.round(getBarX(i)) + 0.5;
        const yHigh = getPriceY(pt.high);
        const yLow = getPriceY(pt.low);
        const yOpen = Math.round(getPriceY(pt.open)) + 0.5;
        const yClose = Math.round(getPriceY(pt.close)) + 0.5;
        const color = pt.close >= pt.open ? BULL_COLOR : BEAR_COLOR;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.2, Math.min(2.2, candleW * 0.25));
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
      const useRoundBody = candleW >= 6;
      const wickW = Math.max(1, Math.min(1.6, candleW * 0.19));
      for (let i = firstVis; i <= lastVis; i++) {
        const pt = pts[i];
        const cx = Math.round(getBarX(i)) + 0.5;
        const yHigh = getPriceY(pt.high);
        const yLow = getPriceY(pt.low);
        const yOpen = getPriceY(pt.open);
        const yClose = getPriceY(pt.close);
        const isBull = pt.close >= pt.open;
        const isLatestBar = i === N - 1;
        const color = isBull ? BULL_COLOR : BEAR_COLOR;

        // Pixel-aligned crisp wick
        ctx.strokeStyle = color;
        ctx.lineWidth = wickW;
        ctx.beginPath();
        ctx.moveTo(cx, yHigh);
        ctx.lineTo(cx, yLow);
        ctx.stroke();

        const bodyX = Math.round(cx - candleW / 2);
        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));
        const bodyW = Math.max(1.8, Math.round(candleW));

        if (isHollowMode && isBull) {
          ctx.fillStyle = theme.bg;
          ctx.beginPath();
          if (useRoundBody) ctx.roundRect(bodyX, bodyTop, bodyW, bodyH, 1.3);
          else ctx.rect(bodyX, bodyTop, bodyW, bodyH);
          ctx.fill();
          ctx.lineWidth = 1.25;
          ctx.stroke();
        } else {
          if (p.darkTerminal && bodyH >= 8 && bodyW >= 5) {
            const cGrad = ctx.createLinearGradient(0, bodyTop, 0, bodyTop + bodyH);
            if (isBull) {
              cGrad.addColorStop(0, '#10B981');
              cGrad.addColorStop(1, '#047857');
            } else {
              cGrad.addColorStop(0, '#F43F5E');
              cGrad.addColorStop(1, '#BE123C');
            }
            ctx.fillStyle = cGrad;
          } else {
            ctx.fillStyle = color;
          }
          ctx.beginPath();
          if (useRoundBody) ctx.roundRect(bodyX, bodyTop, bodyW, bodyH, 1.4);
          else ctx.rect(bodyX, bodyTop, bodyW, bodyH);
          ctx.fill();
        }

        // Crisp subtle live highlight border on the active forming candle
        if (isLatestBar && candleW >= 4) {
          ctx.save();
          ctx.strokeStyle = isBull ? 'rgba(16, 185, 129, 0.55)' : 'rgba(244, 63, 94, 0.55)';
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.roundRect(bodyX - 1.5, bodyTop - 1.5, bodyW + 3, bodyH + 3, 2.2);
          ctx.stroke();
          ctx.restore();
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

    // Technical Analysis Drawings Rendering (always reads authoritative synchronous refs so drags never flicker)
    const activeSelId = selectedDrawingIdRef.current;
    const activeSelPtIdx = selectedPointIdxRef.current;
    const rBarDraw = (pt: ChartDrawingPoint) => resolveDrawingBarIndex(pt, rawPts, barStepMs);
    const renderDrawing = (dr: ChartDrawing, isPreview = false) => {
      if (dr.hidden && !isPreview) return;
      const isSelected = dr.id === activeSelId;
      const baseStroke = clampStrokeWidth(dr.strokeWidth);
      ctx.save();
      ctx.strokeStyle = dr.color;
      ctx.lineWidth = isSelected ? baseStroke + 0.9 : baseStroke;
      ctx.setLineDash(getDrawingLineDash(dr.lineStyle, isPreview));

      if (
        renderAdvancedDrawing({
          ctx,
          dr,
          isSelected,
          isPreview,
          baseStroke,
          rawPts,
          padLeft: p.padLeft,
          plotRight,
          mainTop: p.paneRects.main.top,
          mainBottom: p.paneRects.main.bottom,
          darkTerminal: p.darkTerminal,
          getBarX,
          getPriceY,
          rBarDraw,
          formatAxisPrice: p.formatAxisPrice,
        })
      ) {
        if (isSelected && !isPreview) {
          ctx.setLineDash([]);
          for (const pt of dr.points) {
            const hx = getBarX(rBarDraw(pt));
            const hy = getPriceY(pt.price);
            ctx.fillStyle = '#FFFFFF';
            ctx.strokeStyle = '#2962FF';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(hx, hy, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }
        ctx.restore();
        return;
      }

      if (dr.tool === 'pricemarker' && dr.points[0]) {
        const mx = getBarX(rBarDraw(dr.points[0]));
        const my = getPriceY(dr.points[0].price);
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(p.padLeft, my);
        ctx.lineTo(plotRight, my);
        ctx.stroke();
        ctx.setLineDash([]);
        // Crisp intentional "+" pin badge at exact marked coordinate
        ctx.fillStyle = dr.color;
        ctx.beginPath();
        ctx.arc(mx, my, isSelected ? 10 : 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(mx - 3.5, my);
        ctx.lineTo(mx + 3.5, my);
        ctx.moveTo(mx, my - 3.5);
        ctx.lineTo(mx, my + 3.5);
        ctx.stroke();
        // Right-edge price pill label
        const lbl = `+ ${p.formatAxisPrice(dr.points[0].price)}`;
        ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
        const tw = ctx.measureText(lbl).width + 10;
        const bx = plotRight - tw - 4;
        ctx.fillStyle = dr.color;
        ctx.beginPath();
        ctx.roundRect(bx, my - 9, tw, 18, 4);
        ctx.fill();
        ctx.fillStyle = '#0B0E11';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, bx + tw / 2, my + 0.5);
        ctx.restore();
      } else if (dr.tool === 'hline' && dr.points[0]) {
        const y = getPriceY(dr.points[0].price);
        ctx.beginPath();
        ctx.moveTo(p.padLeft, y);
        ctx.lineTo(plotRight, y);
        ctx.stroke();
        if (!isPreview) {
          ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
          const lbl = p.formatAxisPrice(dr.points[0].price);
          const tw = ctx.measureText(lbl).width + 8;
          ctx.fillStyle = dr.color;
          ctx.beginPath();
          ctx.roundRect(plotRight - tw - 4, y - 8, tw, 16, 3);
          ctx.fill();
          ctx.fillStyle = '#0B0E11';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, plotRight - tw / 2 - 4, y + 0.5);
        }
      } else if (dr.tool === 'vline' && dr.points[0]) {
        const x = getBarX(rBarDraw(dr.points[0]));
        ctx.beginPath();
        ctx.moveTo(x, p.paneRects.main.top);
        ctx.lineTo(x, p.paneRects.main.bottom);
        ctx.stroke();
      } else if (dr.tool === 'zigzag' && dr.points.length >= 2) {
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        dr.points.forEach((pt, idx) => {
          const zx = getBarX(rBarDraw(pt));
          const zy = getPriceY(pt.price);
          if (idx === 0) ctx.moveTo(zx, zy);
          else ctx.lineTo(zx, zy);
        });
        ctx.stroke();
        if (isSelected && !isPreview) {
          ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
          dr.points.forEach((pt, idx) => {
            const zx = getBarX(rBarDraw(pt));
            const zy = getPriceY(pt.price);
            ctx.fillStyle = idx === activeSelPtIdx ? '#F59E0B' : dr.color;
            ctx.beginPath();
            ctx.arc(zx, zy - 12, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#0B0E11';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(idx + 1), zx, zy - 11.5);
          });
        }
      } else if (dr.tool === 'trendline' || dr.tool === 'ray' || dr.tool === 'extline') {
        if (dr.points.length >= 2) {
          const b1 = rBarDraw(dr.points[0]);
          const b2 = rBarDraw(dr.points[1]);
          const x1 = getBarX(b1);
          const y1 = getPriceY(dr.points[0].price);
          const x2 = getBarX(b2);
          const y2 = getPriceY(dr.points[1].price);
          ctx.beginPath();
          if (dr.tool === 'extline') {
            if (Math.abs(x2 - x1) > 1) {
              const slope = (y2 - y1) / (x2 - x1);
              ctx.moveTo(p.padLeft, y1 + slope * (p.padLeft - x1));
              ctx.lineTo(plotRight, y1 + slope * (plotRight - x1));
            } else {
              ctx.moveTo(x1, p.paneRects.main.top);
              ctx.lineTo(x1, p.paneRects.main.bottom);
            }
          } else if (dr.tool === 'ray') {
            if (Math.abs(x2 - x1) > 1) {
              const slope = (y2 - y1) / (x2 - x1);
              const farX = x2 >= x1 ? plotRight : p.padLeft;
              ctx.moveTo(x1, y1);
              ctx.lineTo(farX, y1 + slope * (farX - x1));
            } else {
              const farY = y2 >= y1 ? p.paneRects.main.bottom : p.paneRects.main.top;
              ctx.moveTo(x1, y1);
              ctx.lineTo(x1, farY);
            }
          } else {
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
          }
          ctx.stroke();
        }
      } else if (dr.tool === 'arrow' && dr.points.length >= 2) {
        const x1 = getBarX(rBarDraw(dr.points[0]));
        const y1 = getPriceY(dr.points[0].price);
        const x2 = getBarX(rBarDraw(dr.points[1]));
        const y2 = getPriceY(dr.points[1].price);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const head = 9 + baseStroke * 1.4;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fillStyle = dr.color;
        ctx.fill();
      } else if ((dr.tool === 'channel' || dr.tool === 'trendchannel') && dr.points.length >= 2) {
        const x1 = getBarX(rBarDraw(dr.points[0]));
        const y1 = getPriceY(dr.points[0].price);
        const x2 = getBarX(rBarDraw(dr.points[1]));
        const y2 = getPriceY(dr.points[1].price);
        const offsetPx =
          dr.points.length >= 3
            ? computeTrendChannelOffsetY(
                x1,
                y1,
                x2,
                y2,
                getBarX(rBarDraw(dr.points[2])),
                getPriceY(dr.points[2].price)
              )
            : -38;
        ctx.fillStyle = hexToRgba(dr.color, 0.13);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x2, y2 + offsetPx);
        ctx.lineTo(x1, y1 + offsetPx);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.moveTo(x1, y1 + offsetPx);
        ctx.lineTo(x2, y2 + offsetPx);
        ctx.stroke();
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x1, y1 + offsetPx / 2);
        ctx.lineTo(x2, y2 + offsetPx / 2);
        ctx.stroke();
      } else if (dr.tool === 'circle' && dr.points.length >= 2) {
        const x1 = getBarX(rBarDraw(dr.points[0]));
        const y1 = getPriceY(dr.points[0].price);
        const x2 = getBarX(rBarDraw(dr.points[1]));
        const y2 = getPriceY(dr.points[1].price);
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;
        const rx = Math.max(4, Math.abs(x2 - x1) / 2);
        const ry = Math.max(4, Math.abs(y2 - y1) / 2);
        ctx.fillStyle = hexToRgba(dr.color, 0.14);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (dr.tool === 'brush' && dr.points.length >= 2) {
        ctx.lineWidth = isSelected ? baseStroke + 1.2 : baseStroke + 0.4;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        dr.points.forEach((pt, idx) => {
          const bx = getBarX(rBarDraw(pt));
          const by = getPriceY(pt.price);
          if (idx === 0) ctx.moveTo(bx, by);
          else ctx.lineTo(bx, by);
        });
        ctx.stroke();
      } else if (dr.tool === 'text' && dr.points[0]) {
        const tx = getBarX(rBarDraw(dr.points[0]));
        const ty = getPriceY(dr.points[0].price);
        const label = dr.text?.trim() || 'Note';
        ctx.font = '700 11px system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = darkTerminal ? 'rgba(30,34,45,0.9)' : 'rgba(255,255,255,0.92)';
        ctx.strokeStyle = dr.color;
        ctx.lineWidth = isSelected ? 2 : 1.2;
        ctx.beginPath();
        ctx.roundRect(tx - tw / 2, ty - 11, tw, 22, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = dr.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, tx, ty + 0.5);
      } else if (dr.tool === 'rect' && dr.points.length >= 2) {
        const x1 = getBarX(rBarDraw(dr.points[0]));
        const y1 = getPriceY(dr.points[0].price);
        const x2 = getBarX(rBarDraw(dr.points[1]));
        const y2 = getPriceY(dr.points[1].price);
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.abs(x2 - x1);
        const rh = Math.abs(y2 - y1);
        ctx.fillStyle = hexToRgba(dr.color, 0.14);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
      } else if ((dr.tool === 'fib' || dr.tool === 'fibext') && dr.points.length >= 2) {
        const p1 = dr.points[0].price;
        const p2 = dr.points[1].price;
        const xStart = Math.min(
          getBarX(rBarDraw(dr.points[0])),
          getBarX(rBarDraw(dr.points[1]))
        );
        const xEnd = plotRight;
        const levels = dr.tool === 'fibext' ? FIB_EXT_LEVELS : FIB_LEVELS;
        ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        for (const lvl of levels) {
          const lvlPrice = p1 + (p2 - p1) * lvl;
          const ly = getPriceY(lvlPrice);
          const isKey = lvl === 0.618 || lvl === 0.5 || lvl === 1.618;
          ctx.strokeStyle = isKey ? '#F59E0B' : 'rgba(148,163,184,0.7)';
          ctx.lineWidth = isKey ? 1.4 : 1;
          ctx.setLineDash(lvl === 0 || lvl === 1 ? [] : [4, 3]);
          ctx.beginPath();
          ctx.moveTo(xStart, ly);
          ctx.lineTo(xEnd, ly);
          ctx.stroke();
          ctx.fillStyle = isKey ? '#F59E0B' : theme.axisText;
          ctx.fillText(
            `${dr.tool === 'fibext' ? 'Ext ' : ''}${(lvl * 100).toFixed(1)}% (${p.formatAxisPrice(lvlPrice)})`,
            Math.max(p.padLeft + 4, xStart + 4),
            ly - 2
          );
        }
      } else if (dr.tool === 'daterange' && dr.points.length >= 2) {
        const b1 = rBarDraw(dr.points[0]);
        const b2 = rBarDraw(dr.points[1]);
        const x1 = getBarX(b1);
        const x2 = getBarX(b2);
        const minX = Math.min(x1, x2);
        const rw = Math.abs(x2 - x1);
        ctx.fillStyle = 'rgba(59, 130, 246, 0.14)';
        ctx.fillRect(minX, p.paneRects.main.top, rw, p.paneRects.main.height);
        ctx.strokeStyle = '#3B82F6';
        ctx.strokeRect(minX, p.paneRects.main.top, rw, p.paneRects.main.height);
        const barsCount = Math.round(Math.abs(b2 - b1));
        const hours = (Math.abs(dr.points[1].timestamp - dr.points[0].timestamp) / 3_600_000);
        const spanLbl = hours >= 48 ? `${(hours / 24).toFixed(1)}d` : `${hours.toFixed(1)}h`;
        const info = `${barsCount} bars · ${spanLbl}`;
        ctx.font = '700 10px "JetBrains Mono", ui-monospace, monospace';
        const tw = ctx.measureText(info).width + 14;
        const bx = clamp((x1 + x2) / 2 - tw / 2, p.padLeft + 4, plotRight - tw - 4);
        const by = p.paneRects.main.top + 8;
        ctx.fillStyle = '#3B82F6';
        ctx.beginPath();
        ctx.roundRect(bx, by, tw, 18, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(info, bx + tw / 2, by + 9);
      } else if ((dr.tool === 'longpos' || dr.tool === 'shortpos') && dr.points.length >= 2) {
        const isLong = dr.tool === 'longpos';
        const x1 = getBarX(rBarDraw(dr.points[0]));
        const x2 = getBarX(rBarDraw(dr.points[1]));
        const leftX = Math.min(x1, x2);
        const boxW = Math.max(48, Math.abs(x2 - x1));
        const entry = dr.points[0].price;
        const target = dr.points[1].price;
        const delta = Math.abs(target - entry);
        const stop = isLong ? entry - delta * 0.5 : entry + delta * 0.5;
        const yEntry = getPriceY(entry);
        const yTarget = getPriceY(target);
        const yStop = getPriceY(stop);
        const tpPct = entry > 0 ? ((target - entry) / entry) * 100 : 0;
        const slPct = entry > 0 ? ((stop - entry) / entry) * 100 : 0;
        const rr = Math.abs(entry - stop) > 0 ? Math.abs(target - entry) / Math.abs(entry - stop) : 0;

        ctx.fillStyle = 'rgba(8, 153, 129, 0.20)';
        ctx.fillRect(leftX, Math.min(yEntry, yTarget), boxW, Math.abs(yTarget - yEntry));
        ctx.strokeStyle = BULL_COLOR;
        ctx.strokeRect(leftX, Math.min(yEntry, yTarget), boxW, Math.abs(yTarget - yEntry));

        ctx.fillStyle = 'rgba(242, 54, 69, 0.20)';
        ctx.fillRect(leftX, Math.min(yEntry, yStop), boxW, Math.abs(yStop - yEntry));
        ctx.strokeStyle = BEAR_COLOR;
        ctx.strokeRect(leftX, Math.min(yEntry, yStop), boxW, Math.abs(yStop - yEntry));

        ctx.font = '700 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#FFFFFF';
        const tagText = `${isLong ? 'LONG' : 'SHORT'} R:R 1:${rr.toFixed(2)} · TP ${tpPct >= 0 ? '+' : ''}${tpPct.toFixed(2)}% · SL ${slPct.toFixed(2)}%`;
        const tw = ctx.measureText(tagText).width + 10;
        const bx = clamp(leftX, p.padLeft + 2, plotRight - tw - 2);
        ctx.fillStyle = isLong ? BULL_COLOR : BEAR_COLOR;
        ctx.beginPath();
        ctx.roundRect(bx, yEntry - 9, tw, 18, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(tagText, bx + 5, yEntry + 0.5);
      } else if (dr.tool === 'measure' && dr.points.length >= 2) {
        const b1 = rBarDraw(dr.points[0]);
        const b2 = rBarDraw(dr.points[1]);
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
        // Subtle glowing selection halo along the active line / zigzag / channel rails
        ctx.save();
        ctx.strokeStyle = 'rgba(41, 98, 255, 0.28)';
        ctx.lineWidth = baseStroke + 6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (dr.tool === 'zigzag' && dr.points.length >= 2) {
          ctx.beginPath();
          dr.points.forEach((pt, idx) => {
            const zx = getBarX(rBarDraw(pt));
            const zy = getPriceY(pt.price);
            if (idx === 0) ctx.moveTo(zx, zy);
            else ctx.lineTo(zx, zy);
          });
          ctx.stroke();
        } else if ((dr.tool === 'trendline' || dr.tool === 'arrow') && dr.points.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(getBarX(rBarDraw(dr.points[0])), getPriceY(dr.points[0].price));
          ctx.lineTo(getBarX(rBarDraw(dr.points[1])), getPriceY(dr.points[1].price));
          ctx.stroke();
        } else if ((dr.tool === 'channel' || dr.tool === 'trendchannel') && dr.points.length >= 2) {
          const cx1 = getBarX(rBarDraw(dr.points[0]));
          const cy1 = getPriceY(dr.points[0].price);
          const cx2 = getBarX(rBarDraw(dr.points[1]));
          const cy2 = getPriceY(dr.points[1].price);
          const off =
            dr.points.length >= 3
              ? computeTrendChannelOffsetY(
                  cx1,
                  cy1,
                  cx2,
                  cy2,
                  getBarX(rBarDraw(dr.points[2])),
                  getPriceY(dr.points[2].price)
                )
              : -38;
          ctx.beginPath();
          ctx.moveTo(cx1, cy1);
          ctx.lineTo(cx2, cy2);
          ctx.moveTo(cx1, cy1 + off);
          ctx.lineTo(cx2, cy2 + off);
          ctx.stroke();
        }
        ctx.restore();

        // Midpoint drag grip indicator for 2-pt lines and channels
        if (
          (dr.tool === 'trendline' ||
            dr.tool === 'ray' ||
            dr.tool === 'extline' ||
            dr.tool === 'arrow' ||
            dr.tool === 'channel' ||
            dr.tool === 'trendchannel') &&
          dr.points.length >= 2
        ) {
          const mx1 = getBarX(rBarDraw(dr.points[0]));
          const my1 = getPriceY(dr.points[0].price);
          const mx2 = getBarX(rBarDraw(dr.points[1]));
          const my2 = getPriceY(dr.points[1].price);
          const midX = (mx1 + mx2) / 2;
          const midY = (my1 + my2) / 2;
          ctx.save();
          ctx.fillStyle = 'rgba(41, 98, 255, 0.28)';
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(midX, midY, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(midX, midY, 1.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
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

    // Visible-Range High & Low Swing Callouts (signature TradingView / Bloomberg precision touch)
    if (hasVisibleBars && lastVis - firstVis >= 4 && p.paneRects.main.height >= 140) {
      const hl = computeVisibleHighLow(rawPts, firstVis, lastVis);
      if (hl) {
        const drawSwingTag = (barIdx: number, priceVal: number, kind: 'H' | 'L') => {
          const sx = getBarX(barIdx);
          const sy = getPriceY(priceVal);
          if (sx < p.padLeft || sx > plotRight) return;
          const lbl = `${kind}: ${p.formatAxisPrice(priceVal)}`;
          ctx.save();
          ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
          const tw = ctx.measureText(lbl).width + 8;
          const isHigh = kind === 'H';
          const tagY = isHigh
            ? Math.max(p.paneRects.main.top + 10, sy - 16)
            : Math.min(p.paneRects.main.bottom - 10, sy + 16);
          const tagX = clamp(sx - tw / 2, p.padLeft + 3, plotRight - tw - 3);
          ctx.strokeStyle = isHigh ? 'rgba(16, 185, 129, 0.5)' : 'rgba(244, 63, 94, 0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(sx, sy + (isHigh ? -2 : 2));
          ctx.lineTo(sx, tagY + (isHigh ? 6 : -6));
          ctx.stroke();
          ctx.fillStyle = p.darkTerminal ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
          ctx.strokeStyle = isHigh ? 'rgba(8, 153, 129, 0.65)' : 'rgba(242, 54, 69, 0.65)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(tagX, tagY - 7, tw, 14, 3);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isHigh ? '#089981' : '#F23645';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, tagX + tw / 2, tagY + 0.5);
          ctx.restore();
        };
        drawSwingTag(hl.highIdx, hl.highPrice, 'H');
        if (hl.lowIdx !== hl.highIdx || hl.lowPrice < hl.highPrice) {
          drawSwingTag(hl.lowIdx, hl.lowPrice, 'L');
        }
      }
    }

    // Classic Candlestick Pattern Markers (pure OHLC geometry — NOT AI Buy/Sell signals)
    if (p.showPatterns && hasVisibleBars && lastVis - firstVis >= 5 && p.paneRects.main.height >= 160) {
      const patterns = detectCandlestickPatterns(rawPts, firstVis, lastVis, 6);
      ctx.save();
      ctx.font = '700 8.5px "JetBrains Mono", ui-monospace, monospace';
      for (const m of patterns) {
        const mx = getBarX(m.index);
        if (mx < p.padLeft + 14 || mx > plotRight - 14) continue;
        const myBase = getPriceY(m.anchorPrice);
        const isBull = m.polarity === 'bull';
        const isBear = m.polarity === 'bear';
        const color = isBull ? BULL_COLOR : isBear ? BEAR_COLOR : '#94A3B8';
        const dirY = isBull ? 1 : -1;
        const triY = clamp(
          myBase + dirY * 11,
          p.paneRects.main.top + 12,
          p.paneRects.main.bottom - 14
        );
        // Tiny directional triangle
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(mx, triY - dirY * 4);
        ctx.lineTo(mx - 3.5, triY + dirY * 2.5);
        ctx.lineTo(mx + 3.5, triY + dirY * 2.5);
        ctx.closePath();
        ctx.fill();
        // Compact label (only when candle spacing is comfortable so it never crowds)
        if (stepW >= 5.5) {
          ctx.textAlign = 'center';
          ctx.textBaseline = isBull ? 'top' : 'bottom';
          ctx.fillStyle = p.darkTerminal ? (isBull ? '#6EE7B7' : isBear ? '#FDA4AF' : '#CBD5E1') : color;
          ctx.fillText(m.shortLabel, mx, triY + dirY * 4);
        }
      }
      ctx.restore();
    }

    // Executed Demo Trade Markers (B / S pins aligned to candle timestamps)
    if (
      p.assetTradeMarkers.length > 0 &&
      hasVisibleBars &&
      p.paneRects.main.height >= 130
    ) {
      ctx.save();
      const firstTime = rawPts[0]?.timestamp ?? 0;
      const lastTime = rawPts[rawPts.length - 1]?.timestamp ?? 0;
      for (const tm of p.assetTradeMarkers) {
        if (tm.timeMs < firstTime - 86_400_000 || tm.timeMs > lastTime + 86_400_000) continue;
        // Find nearest bar index via binary search
        let lo = 0;
        let hi = rawPts.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (rawPts[mid].timestamp < tm.timeMs) lo = mid + 1;
          else hi = mid;
        }
        const bestIdx =
          lo > 0 && Math.abs(rawPts[lo - 1].timestamp - tm.timeMs) < Math.abs(rawPts[lo].timestamp - tm.timeMs)
            ? lo - 1
            : lo;
        if (bestIdx < firstVis || bestIdx > lastVis) continue;
        const mx = getBarX(bestIdx);
        if (mx < p.padLeft + 10 || mx > plotRight - 10) continue;
        const isBuy = tm.side === 'BUY';
        const priceChart = tm.priceNative * p.nativeToChartRatio;
        const my = clamp(
          getPriceY(priceChart) + (isBuy ? 16 : -16),
          p.paneRects.main.top + 12,
          p.paneRects.main.bottom - 12
        );
        ctx.fillStyle = isBuy ? '#10B981' : '#EF4444';
        ctx.beginPath();
        ctx.arc(mx, my, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = p.darkTerminal ? '#0B0E11' : '#FFFFFF';
        ctx.stroke();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 9px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(isBuy ? 'B' : 'S', mx, my + 0.5);
      }
      ctx.restore();
    }

    const liveDrag = liveDragRef.current;
    const liveBrush = liveBrushRef.current;
    const activeDrawings = drawingsRef.current;
    let selectedDrawingToHandle: ChartDrawing | null = null;
    for (const dr of activeDrawings) {
      const effectiveDr =
        liveDrag && dr.id === liveDrag.id
          ? { ...dr, points: liveDrag.points }
          : liveBrush && dr.id === liveBrush.id
            ? { ...dr, points: liveBrush.points }
            : dr;
      if (effectiveDr.id === activeSelId) {
        selectedDrawingToHandle = effectiveDr;
      }
      renderDrawing(effectiveDr, false);
    }
    if (
      liveBrush &&
      !activeDrawings.some((d) => d.id === liveBrush.id)
    ) {
      renderDrawing(
        {
          id: liveBrush.id,
          tool: 'brush',
          color: p.defaultDrawColor,
          strokeWidth: p.defaultStrokeWidth,
          points: liveBrush.points,
        },
        false
      );
    }

    // Active multi-point (Zigzag / Parallel Channel / Trend Channel) drawing preview (60fps ref-driven)
    const liveActiveTool = activeToolRef.current;
    const activeMultiPts = multiDrawPtsRef.current;
    if (isMultiPointTool(liveActiveTool)) {
      // Only show a moving rubber-band segment while actively touching/dragging or hovering with a real mouse cursor
      // (never synthesize a stray forward line from a stale hover coordinate after lifting a finger).
      const livePt: ChartDrawingPoint | null = liveMultiPreviewRef.current;
      if (activeMultiPts.length > 0) {
        const previewPts: ChartDrawingPoint[] = livePt
          ? [...activeMultiPts, livePt]
          : [...activeMultiPts];
        if (previewPts.length >= 2) {
          renderDrawing(
            {
              id: '__preview_multi__',
              tool: liveActiveTool,
              color: p.defaultDrawColor,
              strokeWidth: p.defaultStrokeWidth,
              points: previewPts,
            },
            true
          );
        }
        // Show numbered vertex pins for committed points while drawing
        activeMultiPts.forEach((pt, idx) => {
          const px = getBarX(resolveDrawingBarIndex(pt, rawPts, barStepMs));
          const py = getPriceY(pt.price);
          ctx.save();
          ctx.fillStyle = p.defaultDrawColor;
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(px, py, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.font = '700 9px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.fillText(String(idx + 1), px, py - 10);
          ctx.restore();
        });
      }
      // Show live placement dot under finger/cursor before lifting
      if (livePt) {
        const lx = getBarX(resolveDrawingBarIndex(livePt, rawPts, barStepMs));
        const ly = getPriceY(livePt.price);
        ctx.save();
        ctx.fillStyle = hexToRgba(p.defaultDrawColor, 0.35);
        ctx.beginPath();
        ctx.arc(lx, ly, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = isChannelTool(liveActiveTool) && activeMultiPts.length >= 2 ? '#38BDF8' : p.defaultDrawColor;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Active press-and-drag 2-point drawing preview (60fps zero React re-render)
    const liveCreate = liveCreateRef.current;
    if (liveCreate && isTwoPointTool(liveCreate.tool)) {
      const toolColor =
        liveCreate.tool === 'longpos'
          ? '#089981'
          : liveCreate.tool === 'shortpos'
            ? '#F23645'
            : p.defaultDrawColor;
      renderDrawing(
        {
          id: '__live_create__',
          tool: liveCreate.tool,
          color: toolColor,
          strokeWidth: p.defaultStrokeWidth,
          points: [liveCreate.startPt, liveCreate.endPt],
        },
        true
      );
      [liveCreate.startPt, liveCreate.endPt].forEach((pt, idx) => {
        const px = getBarX(resolveDrawingBarIndex(pt, rawPts, barStepMs));
        const py = getPriceY(pt.price);
        ctx.save();
        ctx.fillStyle = idx === 0 ? 'rgba(41, 98, 255, 0.25)' : 'rgba(56, 189, 248, 0.25)';
        ctx.beginPath();
        ctx.arc(px, py, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = toolColor;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    } else if (pendingDrawPtRef.current && isTwoPointTool(liveActiveTool)) {
      const activePendingPt = pendingDrawPtRef.current;
      // Show crisp Point 1 anchor pin even before moving to Point 2
      const p1x = getBarX(resolveDrawingBarIndex(activePendingPt, rawPts, barStepMs));
      const p1y = getPriceY(activePendingPt.price);
      const hasHover =
        (viewRef.current.hoverExactBarIdx !== null || viewRef.current.hoverIdx !== null) &&
        viewRef.current.hoverY !== null;
      if (hasHover) {
        const hoverPrice = getYPrice(viewRef.current.hoverY!);
        const hoverExact =
          viewRef.current.hoverExactBarIdx ?? clamp(viewRef.current.hoverIdx!, 0, N - 1);
        const previewPrice = p.magnetEnabled
          ? snapPriceToCandleOHLC(hoverExact, hoverPrice, rawPts)
          : hoverPrice;
        renderDrawing(
          {
            id: '__preview__',
            tool: liveActiveTool,
            color: p.defaultDrawColor,
            strokeWidth: p.defaultStrokeWidth,
            points: [
              activePendingPt,
              {
                timestamp: barIndexToTimestamp(hoverExact, rawPts, barStepMs),
                barIdxFallback: hoverExact,
                price: previewPrice,
              },
            ],
          },
          true
        );
      }
      ctx.save();
      ctx.fillStyle = 'rgba(41, 98, 255, 0.28)';
      ctx.beginPath();
      ctx.arc(p1x, p1y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = p.defaultDrawColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(p1x, p1y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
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

    // AI SIGNAL REFERENCE LEVELS (Entry / SL / T1 / T2) — shown only while AI Signals is ON
    if (p.aiSignalLevels) {
      const lv = p.aiSignalLevels;
      const entryC = lv.entryNative * p.nativeToChartRatio;
      const slC = lv.stopLossNative * p.nativeToChartRatio;
      const t1C = lv.target1Native * p.nativeToChartRatio;
      const t2C = lv.target2Native ? lv.target2Native * p.nativeToChartRatio : null;

      if (entryC > 0 && Number.isFinite(entryC)) {
        drawTradeLine({
          priceChart: entryC,
          color: '#6366F1',
          dashed: true,
          leftTagText: `AI ${lv.action} ${p.formatAxisPrice(entryC)}`,
        });
      }
      if (slC > 0 && Number.isFinite(slC)) {
        drawTradeLine({
          priceChart: slC,
          color: '#EF4444',
          dashed: true,
          leftTagText: `AI SL ${p.formatAxisPrice(slC)}`,
        });
      }
      if (t1C > 0 && Number.isFinite(t1C)) {
        drawTradeLine({
          priceChart: t1C,
          color: '#10B981',
          dashed: true,
          leftTagText: `AI T1 ${p.formatAxisPrice(t1C)}`,
        });
      }
      if (t2C !== null && t2C > 0 && Number.isFinite(t2C)) {
        drawTradeLine({
          priceChart: t2C,
          color: '#059669',
          dashed: true,
          leftTagText: `AI T2 ${p.formatAxisPrice(t2C)}`,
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

    // High-contrast TradingView-style endpoint / vertex resize handles rendered outside main clip so never sliced off
    if (selectedDrawingToHandle && !liveCreate) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(
        Math.max(0, p.padLeft - 14),
        0,
        plotRight - Math.max(0, p.padLeft - 14) + 14,
        xAxisTop + 6
      );
      ctx.clip();
      selectedDrawingToHandle.points.forEach((pt, idx) => {
        const hx =
          selectedDrawingToHandle!.tool === 'hline'
            ? p.padLeft + p.plotW * 0.5
            : getBarX(resolveDrawingBarIndex(pt, rawPts, barStepMs));
        const hy =
          selectedDrawingToHandle!.tool === 'vline'
            ? p.paneRects.main.top + p.paneRects.main.height * 0.5
            : getPriceY(pt.price);
        if (hx < p.padLeft - 16 || hx > plotRight + 16 || hy < -16 || hy > xAxisTop + 16) return;
        const isActivePt = idx === activeSelPtIdx;
        const isWidthHandle = isChannelTool(selectedDrawingToHandle!.tool) && idx === 2;
        ctx.beginPath();
        ctx.fillStyle = isActivePt ? 'rgba(245, 158, 11, 0.34)' : isWidthHandle ? 'rgba(56, 189, 248, 0.34)' : 'rgba(41, 98, 255, 0.28)';
        ctx.arc(hx, hy, 13, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isActivePt ? '#F59E0B' : isWidthHandle ? '#38BDF8' : '#FFFFFF';
        ctx.strokeStyle = isActivePt ? '#FFFFFF' : ENTRY_COLOR;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(hx, hy, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      // Legacy 2-pt Parallel Channel: show a sky-blue virtual width handle at the parallel rail midpoint
      if (isChannelTool(selectedDrawingToHandle.tool) && selectedDrawingToHandle.points.length === 2) {
        const vx1 = getBarX(resolveDrawingBarIndex(selectedDrawingToHandle.points[0], rawPts, barStepMs));
        const vy1 = getPriceY(selectedDrawingToHandle.points[0].price);
        const vx2 = getBarX(resolveDrawingBarIndex(selectedDrawingToHandle.points[1], rawPts, barStepMs));
        const vy2 = getPriceY(selectedDrawingToHandle.points[1].price);
        const vhx = (vx1 + vx2) / 2;
        const vhy = (vy1 + vy2) / 2 - 38;
        if (vhx >= p.padLeft - 16 && vhx <= plotRight + 16 && vhy >= -16 && vhy <= xAxisTop + 16) {
          ctx.beginPath();
          ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
          ctx.arc(vhx, vhy, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#38BDF8';
          ctx.strokeStyle = ENTRY_COLOR;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(vhx, vhy, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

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
      const countdownStr = formatCandleCountdown(liveNowRef.current, p.marketId, p.timeframe);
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

    // PANE 2: Volume (real exchange volume; honest candle range-activity when provider reports 0 vol)
    if (p.paneRects.vol) {
      const vp = p.paneRects.vol;
      ctx.strokeStyle = theme.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(vp.top - 4) + 0.5);
      ctx.lineTo(W, Math.round(vp.top - 4) + 0.5);
      ctx.stroke();

      const posVols: number[] = [];
      let volMax = 0;
      for (let i = firstVis; i <= lastVis; i++) {
        const v = rawPts[i].volume;
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
          posVols.push(v);
          if (v > volMax) volMax = v;
        }
      }

      if (p.hasAnyVolume && volMax > 0) {
        // Prevent one outlier spike bar from crushing normal volume bars into invisible slivers
        let displayScaleMax = volMax;
        if (posVols.length >= 8) {
          posVols.sort((a, b) => a - b);
          const p95 = posVols[Math.min(posVols.length - 1, Math.floor(posVols.length * 0.95))];
          if (p95 > 0 && volMax > p95 * 3) {
            displayScaleMax = p95 * 1.35;
          }
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(p.padLeft, vp.top, p.plotW, vp.height);
        ctx.clip();
        for (let i = firstVis; i <= lastVis; i++) {
          const v = rawPts[i].volume;
          if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) continue;
          const norm = Math.min(1, v / displayScaleMax);
          const bh = Math.max(2, norm * Math.max(6, vp.height - 10));
          const cx = getBarX(i);
          const isBull = rawPts[i].close >= rawPts[i].open;
          ctx.fillStyle = isBull ? 'rgba(8,153,129,0.82)' : 'rgba(242,54,69,0.82)';
          ctx.fillRect(cx - candleW / 2, vp.bottom - bh, candleW, bh);
        }
        ctx.restore();

        ctx.fillStyle = theme.axisText;
        ctx.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(formatCompactVolume(volMax), plotRight + 6, vp.top + 12);
      } else {
        // Provider supplies zero exchange volume (e.g., NIFTY/SENSEX intraday, Forex spot):
        // show measured candle H-L range % activity bars from real OHLC data (no fake volume).
        let rangeMax = 0;
        for (let i = firstVis; i <= lastVis; i++) {
          const b = rawPts[i];
          const base = Math.max(Math.abs(b.open), 1e-8);
          const rPct = (Math.abs(b.high - b.low) / base) * 100;
          if (Number.isFinite(rPct) && rPct > rangeMax) rangeMax = rPct;
        }
        if (rangeMax > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(p.padLeft, vp.top, p.plotW, vp.height);
          ctx.clip();
          for (let i = firstVis; i <= lastVis; i++) {
            const b = rawPts[i];
            const base = Math.max(Math.abs(b.open), 1e-8);
            const rPct = (Math.abs(b.high - b.low) / base) * 100;
            if (!Number.isFinite(rPct) || rPct <= 0) continue;
            const bh = Math.max(2, (rPct / rangeMax) * Math.max(6, vp.height - 10));
            const cx = getBarX(i);
            const isBull = b.close >= b.open;
            ctx.fillStyle = isBull ? 'rgba(56,189,248,0.58)' : 'rgba(242,54,69,0.52)';
            ctx.fillRect(cx - candleW / 2, vp.bottom - bh, candleW, bh);
          }
          ctx.restore();
        }
        ctx.fillStyle = theme.axisText;
        ctx.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(rangeMax > 0 ? `${rangeMax.toFixed(rangeMax < 0.1 ? 3 : 2)}%` : 'N/A', plotRight + 6, vp.top + 12);
      }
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

    // PANE 5: ATR
    if (p.paneRects.atr) {
      const ap = p.paneRects.atr;
      ctx.strokeStyle = theme.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(ap.top - 4) + 0.5);
      ctx.lineTo(W, Math.round(ap.top - 4) + 0.5);
      ctx.stroke();

      let atrMin = Infinity;
      let atrMax = -Infinity;
      for (let i = firstVis; i <= lastVis; i++) {
        const v = p.indicators.atr[i];
        if (v !== null && Number.isFinite(v)) {
          if (v < atrMin) atrMin = v;
          if (v > atrMax) atrMax = v;
        }
      }
      if (!Number.isFinite(atrMin) || atrMax <= atrMin) {
        atrMin = 0;
        atrMax = 1;
      }
      const pad = (atrMax - atrMin) * 0.15;
      const aMin = Math.max(0, atrMin - pad);
      const aMax = atrMax + pad;
      const getAtrY = (val: number) => ap.top + ((aMax - val) / Math.max(1e-9, aMax - aMin)) * ap.height;

      ctx.fillStyle = theme.axisText;
      ctx.font = '500 9px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(p.formatAxisPrice(aMax), plotRight + 5, ap.top + 8);
      ctx.fillText(p.formatAxisPrice(aMin), plotRight + 5, ap.bottom - 4);

      ctx.save();
      ctx.beginPath();
      ctx.rect(p.padLeft, ap.top, p.plotW, ap.height);
      ctx.clip();
      drawLineSeries(p.indicators.atr, getAtrY, ATR_COLOR, 1.5);
      ctx.restore();
    }

    // PANE 6: Stochastic (%K / %D)
    if (p.paneRects.stoch) {
      const sp = p.paneRects.stoch;
      const getStochY = (val: number) => sp.top + ((100 - clamp(val, 0, 100)) / 100) * sp.height;

      ctx.strokeStyle = theme.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, Math.round(sp.top - 4) + 0.5);
      ctx.lineTo(W, Math.round(sp.top - 4) + 0.5);
      ctx.stroke();

      const y80 = getStochY(80);
      const y20 = getStochY(20);
      ctx.fillStyle = 'rgba(59, 130, 246, 0.08)';
      ctx.fillRect(p.padLeft, y80, p.plotW, Math.max(1, y20 - y80));

      ctx.save();
      ctx.strokeStyle = theme.gridLine;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(p.padLeft, Math.round(y80) + 0.5);
      ctx.lineTo(plotRight, Math.round(y80) + 0.5);
      ctx.moveTo(p.padLeft, Math.round(y20) + 0.5);
      ctx.lineTo(plotRight, Math.round(y20) + 0.5);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = theme.axisText;
      ctx.font = '500 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('80', plotRight + 6, y80);
      ctx.fillText('20', plotRight + 6, y20);

      ctx.save();
      ctx.beginPath();
      ctx.rect(p.padLeft, sp.top, p.plotW, sp.height);
      ctx.clip();
      drawLineSeries(p.indicators.stoch.k, getStochY, STOCH_K_COLOR, 1.4);
      drawLineSeries(p.indicators.stoch.d, getStochY, STOCH_D_COLOR, 1.4);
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

        // ONLY show the "+" price marker button when user intentionally activates the Price Marker tool.
        // Normal chart touch/hover must NEVER spawn an unwanted "+" symbol!
        if (priceMarkerModeRef.current || activeToolRef.current === 'pricemarker') {
          const plusSize = 22;
          const plusX = plotRight - plusSize - 4;
          const plusY = hoverY - plusSize / 2;
          ctx.fillStyle = '#2962FF';
          ctx.beginPath();
          ctx.roundRect(plusX, plusY, plusSize, plusSize, 5);
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '800 15px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('+', plusX + plusSize / 2, plusY + plusSize / 2 + 0.5);
          hits.push({
            kind: 'axis_plus',
            x: plusX - 6,
            y: plusY - 6,
            w: plusSize + 12,
            h: plusSize + 12,
            priceVal: hoverPriceVal,
          });
        }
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
    showVPVR,
    showPatterns,
    showVolume,
    showRSI,
    showMACD,
    showATR,
    showStoch,
    indicatorConfig,
    autoScaleY,
    logScale,
    drawings,
    selectedDrawingId,
    selectedPointIdx,
    pendingDrawPt,
    multiDrawPts,
    activeTool,
    priceMarkerMode,
    defaultDrawColor,
    defaultStrokeWidth,
    draftOrder,
    openPos,
    positionMetrics,
    assetPendingOrders,
    assetTradeMarkers,
    aiSignalLevels,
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
          exactBarIdx: 0,
          y: null,
          relX: 0,
          relY: 0,
          price: null,
          onYAxis: false,
          onXAxis: false,
        };
      }
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width > 0 ? p.width / rect.width : 1;
      const scaleY = rect.height > 0 ? p.height / rect.height : 1;
      const rawX = (clientX - rect.left) * scaleX;
      const relX = rawX - p.padLeft;
      const relY = (clientY - rect.top) * scaleY;
      const zoomBars = clamp(viewRef.current.zoomBars, Math.min(6, N), N);
      const maxPan = Math.max(0, N - zoomBars);
      const minPan = getMinPanBars(zoomBars);
      const panBars = clamp(viewRef.current.panBars, minPan, maxPan);
      const leftIdx = N - panBars - zoomBars;
      const stepW = p.plotW / zoomBars;
      const exactBarIdx = leftIdx + relX / stepW - 0.5;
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

      return { idx, rawBarIdx, exactBarIdx, y: relY, relX, rawX, price, onYAxis, onXAxis };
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

  const exitDrawingModeSync = useCallback(() => {
    activeToolRef.current = 'cursor';
    priceMarkerModeRef.current = false;
    pendingDrawPtRef.current = null;
    multiDrawPtsRef.current = [];
    liveMultiPreviewRef.current = null;
    liveCreateRef.current = null;
    liveBrushRef.current = null;
    setPendingDrawPt(null);
    setMultiDrawPts([]);
    setPriceMarkerMode(false);
    setActiveTool('cursor');
    if (!crosshairLockedRef.current) {
      viewRef.current.hoverIdx = null;
      viewRef.current.hoverRawBarIdx = null;
      viewRef.current.hoverExactBarIdx = null;
      viewRef.current.hoverY = null;
    }
    scheduleDraw();
  }, [scheduleDraw]);

  const togglePriceMarkerTool = useCallback(() => {
    pendingDrawPtRef.current = null;
    multiDrawPtsRef.current = [];
    liveMultiPreviewRef.current = null;
    liveCreateRef.current = null;
    liveBrushRef.current = null;
    selectedDrawingIdRef.current = null;
    selectedPointIdxRef.current = null;
    setPendingDrawPt(null);
    setMultiDrawPts([]);
    setSelectedDrawingId(null);
    setSelectedPointIdx(null);
    if (priceMarkerModeRef.current || activeToolRef.current === 'pricemarker') {
      exitDrawingModeSync();
    } else {
      setPriceMarkerModeSync(true);
      setActiveToolSync('pricemarker');
      scheduleDraw();
    }
  }, [exitDrawingModeSync, setPriceMarkerModeSync, setActiveToolSync, scheduleDraw]);

  const cancelActiveDrawingTool = useCallback(() => {
    exitDrawingModeSync();
  }, [exitDrawingModeSync]);

  const selectDrawingTool = useCallback(
    (toolId: DrawingToolType) => {
      if (toolId === 'pricemarker') {
        togglePriceMarkerTool();
        return;
      }
      if (toolId === 'cursor' || activeToolRef.current === toolId) {
        // When stepping back from an in-progress Zigzag or Channel with >= 2 points, save it right where it is and exit
        if (activeToolRef.current === 'zigzag' && multiDrawPtsRef.current.length >= 2) {
          actionsRef.current.finishZigzagDrawing();
          return;
        }
        if (isChannelTool(activeToolRef.current) && multiDrawPtsRef.current.length >= 2) {
          actionsRef.current.finishChannelDrawing();
          return;
        }
        exitDrawingModeSync();
        return;
      }
      priceMarkerModeRef.current = false;
      activeToolRef.current = toolId;
      pendingDrawPtRef.current = null;
      multiDrawPtsRef.current = [];
      liveMultiPreviewRef.current = null;
      liveCreateRef.current = null;
      liveBrushRef.current = null;
      selectedDrawingIdRef.current = null;
      selectedPointIdxRef.current = null;
      setPriceMarkerMode(false);
      setActiveTool(toolId);
      setPendingDrawPt(null);
      setMultiDrawPts([]);
      setSelectedDrawingId(null);
      setSelectedPointIdx(null);
      scheduleDraw();
    },
    [togglePriceMarkerTool, exitDrawingModeSync, scheduleDraw]
  );

  const undoMultiDrawPt = useCallback(() => {
    const next = multiDrawPtsRef.current.slice(0, -1);
    liveMultiPreviewRef.current = null;
    if (!crosshairLockedRef.current) {
      viewRef.current.hoverIdx = null;
      viewRef.current.hoverRawBarIdx = null;
      viewRef.current.hoverExactBarIdx = null;
      viewRef.current.hoverY = null;
    }
    setMultiDrawPtsSync(next);
    scheduleDraw();
  }, [setMultiDrawPtsSync, scheduleDraw]);

  const synthesizeChannelWidthPoint = useCallback(
    (p0: ChartDrawingPoint, p1: ChartDrawingPoint, offsetPx = -38): ChartDrawingPoint => {
      const p = renderParamsRef.current;
      const stepMs = estimateBarStepMs(p.points, p.timeframe);
      const b0 = resolveDrawingBarIndex(p0, p.points, stepMs);
      const b1 = resolveDrawingBarIndex(p1, p.points, stepMs);
      const midBar = (b0 + b1) / 2;
      const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
      const y0 = mapPriceToY(p0.price, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode);
      const y1 = mapPriceToY(p1.price, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode);
      const widthPrice = Math.max(
        0.000001,
        mapYToPrice((y0 + y1) / 2 + offsetPx, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode)
      );
      return {
        timestamp: barIndexToTimestamp(midBar, p.points, stepMs),
        barIdxFallback: midBar,
        price: Number.isFinite(widthPrice) ? widthPrice : p0.price,
      };
    },
    [mapPriceToY, mapYToPrice]
  );

  const finishZigzagDrawing = useCallback(() => {
    const pts = multiDrawPtsRef.current;
    liveMultiPreviewRef.current = null;
    if (pts.length < 2) {
      exitDrawingModeSync();
      return;
    }
    const created: ChartDrawing = {
      id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tool: 'zigzag',
      color: defaultDrawColor,
      strokeWidth: defaultStrokeWidth,
      points: pts.map((pt) => ({ ...pt })),
    };
    const prev = drawingsRef.current;
    const next = [...prev, created];
    pushUndoSnapshot(prev);
    drawingsRef.current = next;
    selectedDrawingIdRef.current = created.id;
    selectedPointIdxRef.current = created.points.length - 1;
    setDrawings(next);
    saveChartDrawings(marketId, symbol, next);
    setSelectedDrawingId(created.id);
    setSelectedPointIdx(created.points.length - 1);
    exitDrawingModeSync();
  }, [defaultDrawColor, defaultStrokeWidth, pushUndoSnapshot, marketId, symbol, exitDrawingModeSync]);

  const finishChannelDrawing = useCallback(
    (explicitPoints?: ChartDrawingPoint[], explicitTool?: DrawingToolType) => {
      const pts = explicitPoints ?? multiDrawPtsRef.current;
      const tool: 'channel' | 'trendchannel' =
        explicitTool && isChannelTool(explicitTool)
          ? explicitTool
          : isChannelTool(activeToolRef.current)
            ? activeToolRef.current
            : 'channel';
      liveMultiPreviewRef.current = null;
      if (pts.length < 2) {
        exitDrawingModeSync();
        return;
      }
      const finalPts =
        pts.length >= 3
          ? pts.slice(0, 3).map((pt) => ({ ...pt }))
          : [{ ...pts[0] }, { ...pts[1] }, synthesizeChannelWidthPoint(pts[0], pts[1], -38)];
      const created: ChartDrawing = {
        id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tool,
        color: actionsRef.current.defaultDrawColor,
        strokeWidth: actionsRef.current.defaultStrokeWidth,
        points: finalPts,
      };
      const prev = drawingsRef.current;
      const next = [...prev, created];
      pushUndoSnapshot(prev);
      drawingsRef.current = next;
      selectedDrawingIdRef.current = created.id;
      selectedPointIdxRef.current = 2;
      setDrawings(next);
      saveChartDrawings(marketId, symbol, next);
      setSelectedDrawingId(created.id);
      setSelectedPointIdx(2);
      exitDrawingModeSync();
    },
    [marketId, symbol, pushUndoSnapshot, synthesizeChannelWidthPoint, exitDrawingModeSync]
  );

  // Ref wrappers so non-passive touch/wheel listeners always invoke latest actions
  const actionsRef = useRef({
    activeTool,
    priceMarkerMode,
    defaultDrawColor,
    defaultStrokeWidth,
    magnetEnabled,
    pendingDrawPt,
    multiDrawPts,
    drawings,
    selectedDrawingId,
    draftOrder,
    openPos,
    handleHitRegionTap,
    commitPositionSlTpDrag,
    openDraftTradeAtPrice,
    setAutoScaleY,
    setPendingDrawPt,
    setMultiDrawPts,
    setMultiDrawPtsSync,
    setPriceMarkerMode: setPriceMarkerModeSync,
    setCrosshairLocked,
    setDrawings: applyDrawingsMutation,
    setRawDrawings: setDrawings,
    pushUndoSnapshot,
    setActiveTool: setActiveToolSync,
    exitDrawingModeSync,
    setSelectedDrawingId,
    setSelectedPointIdx,
    setDraftOrder,
    finishZigzagDrawing,
    finishChannelDrawing,
    undoMultiDrawPt,
    synthesizeChannelWidthPoint,
  });
  actionsRef.current = {
    activeTool,
    priceMarkerMode,
    defaultDrawColor,
    defaultStrokeWidth,
    magnetEnabled,
    pendingDrawPt,
    multiDrawPts,
    drawings,
    selectedDrawingId,
    draftOrder,
    openPos,
    handleHitRegionTap,
    commitPositionSlTpDrag,
    openDraftTradeAtPrice,
    setAutoScaleY,
    setPendingDrawPt,
    setMultiDrawPts,
    setMultiDrawPtsSync,
    setPriceMarkerMode: setPriceMarkerModeSync,
    setCrosshairLocked,
    setDrawings: applyDrawingsMutation,
    setRawDrawings: setDrawings,
    pushUndoSnapshot,
    setActiveTool: setActiveToolSync,
    exitDrawingModeSync,
    setSelectedDrawingId,
    setSelectedPointIdx,
    setDraftOrder,
    finishZigzagDrawing,
    finishChannelDrawing,
    undoMultiDrawPt,
    synthesizeChannelWidthPoint,
  };

  // Converts a client pointer/touch coordinate into an exact fractional bar + timestamp drawing point
  const buildDrawingPointFromClient = useCallback((clientX: number, clientY: number): ChartDrawingPoint | null => {
    const p = renderParamsRef.current;
    const act = actionsRef.current;
    const hit = hitTestCanvas(clientX, clientY);
    if (hit.idx === null || hit.price === null || p.points.length === 0) return null;
    const stepMs = estimateBarStepMs(p.points, p.timeframe);
    const exactBar = hit.exactBarIdx;
    const isInsideBars = exactBar >= -0.5 && exactBar <= p.points.length - 0.5;
    const snappedPrice =
      isInsideBars && act.magnetEnabled
        ? snapPriceToCandleOHLC(exactBar, hit.price, p.points)
        : hit.price;
    return {
      timestamp: barIndexToTimestamp(exactBar, p.points, stepMs),
      barIdxFallback: exactBar,
      price: Math.max(0.000001, snappedPrice),
    };
  }, [hitTestCanvas]);

  // Finalize a 2-point drawing synchronously with undo + persistence + guaranteed mode exit
  const commitTwoPointDrawing = useCallback((tool: DrawingToolType, p1: ChartDrawingPoint, p2: ChartDrawingPoint) => {
    if (tool === 'cursor') return null;
    const act = actionsRef.current;
    const toolColor =
      tool === 'longpos'
        ? '#089981'
        : tool === 'shortpos'
          ? '#F23645'
          : act.defaultDrawColor;
    const created: ChartDrawing = {
      id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tool,
      color: toolColor,
      strokeWidth: act.defaultStrokeWidth,
      points: [p1, p2],
    };
    const prev = drawingsRef.current;
    const next = [...prev, created];
    act.pushUndoSnapshot(prev);
    drawingsRef.current = next;
    selectedDrawingIdRef.current = created.id;
    selectedPointIdxRef.current = null;
    act.setRawDrawings(next);
    saveChartDrawings(marketId, symbol, next);
    act.setSelectedDrawingId(created.id);
    act.setSelectedPointIdx(null);
    // Synchronously exit active drawing mode so subsequent chart touches never start another line
    act.exitDrawingModeSync();
    return created;
  }, [marketId, symbol]);

  const finishTwoPointDrawing = useCallback(() => {
    const tool = activeToolRef.current;
    const p1 = pendingDrawPtRef.current;
    if (!isTwoPointTool(tool) || !p1) {
      exitDrawingModeSync();
      return;
    }
    const p = renderParamsRef.current;
    const stepMs = estimateBarStepMs(p.points, p.timeframe);
    let p2: ChartDrawingPoint | null = liveCreateRef.current?.endPt ?? null;
    if (
      !p2 &&
      (viewRef.current.hoverExactBarIdx !== null || viewRef.current.hoverIdx !== null) &&
      viewRef.current.hoverY !== null
    ) {
      const hoverBar = viewRef.current.hoverExactBarIdx ?? viewRef.current.hoverIdx!;
      const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
      const hoverPrice = mapYToPrice(
        viewRef.current.hoverY,
        viewRef.current.manualMin,
        viewRef.current.manualMax,
        p.paneRects.main,
        logMode
      );
      p2 = {
        timestamp: barIndexToTimestamp(hoverBar, p.points, stepMs),
        barIdxFallback: hoverBar,
        price: Math.max(0.000001, hoverPrice),
      };
    }
    if (!p2 || (Math.abs(p2.barIdxFallback - p1.barIdxFallback) < 0.5 && Math.abs(p2.price - p1.price) < p1.price * 0.0005)) {
      const baseBar = resolveDrawingBarIndex(p1, p.points, stepMs);
      const targetBar = baseBar + Math.max(4, Math.min(12, Math.round(viewRef.current.zoomBars * 0.16)));
      p2 = {
        timestamp: barIndexToTimestamp(targetBar, p.points, stepMs),
        barIdxFallback: targetBar,
        price: p1.price,
      };
    }
    commitTwoPointDrawing(tool, p1, p2);
  }, [commitTwoPointDrawing, exitDrawingModeSync, mapYToPrice]);

  // Place or update drawing point helper
  const placeDrawingPoint = useCallback((clientX: number, clientY: number) => {
    const act = actionsRef.current;
    const currentTool = activeToolRef.current;
    const newPt = buildDrawingPointFromClient(clientX, clientY);
    if (!newPt) return false;

    if (currentTool === 'pricemarker') {
      const created: ChartDrawing = {
        id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tool: 'pricemarker',
        color: act.defaultDrawColor,
        strokeWidth: act.defaultStrokeWidth,
        points: [newPt],
      };
      const prev = drawingsRef.current;
      const next = [...prev, created];
      act.pushUndoSnapshot(prev);
      drawingsRef.current = next;
      selectedDrawingIdRef.current = created.id;
      selectedPointIdxRef.current = 0;
      act.setRawDrawings(next);
      saveChartDrawings(marketId, symbol, next);
      act.setSelectedDrawingId(created.id);
      act.setSelectedPointIdx(0);
      act.exitDrawingModeSync();
      return true;
    }

    if (currentTool === 'hline' || currentTool === 'vline' || currentTool === 'hray' || currentTool === 'crossline' || currentTool === 'avwap') {
      const created: ChartDrawing = {
        id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tool: currentTool,
        color: act.defaultDrawColor,
        strokeWidth: act.defaultStrokeWidth,
        points: [newPt],
      };
      const prev = drawingsRef.current;
      const next = [...prev, created];
      act.pushUndoSnapshot(prev);
      drawingsRef.current = next;
      selectedDrawingIdRef.current = created.id;
      selectedPointIdxRef.current = 0;
      act.setRawDrawings(next);
      saveChartDrawings(marketId, symbol, next);
      act.setSelectedDrawingId(created.id);
      act.setSelectedPointIdx(0);
      act.exitDrawingModeSync();
      return true;
    }

    if (currentTool === 'zigzag') {
      act.setMultiDrawPtsSync([...multiDrawPtsRef.current, newPt]);
      scheduleDraw();
      return true;
    }

    const fixedCount = FIXED_MULTIPOINT_COUNTS[currentTool];
    if (fixedCount && !isChannelTool(currentTool)) {
      const nextPts = [...multiDrawPtsRef.current, newPt];
      if (nextPts.length < fixedCount) {
        act.setMultiDrawPtsSync(nextPts);
        scheduleDraw();
      } else {
        const created: ChartDrawing = {
          id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          tool: currentTool as Exclude<DrawingToolType, 'cursor'>,
          color: act.defaultDrawColor,
          strokeWidth: act.defaultStrokeWidth,
          points: nextPts.slice(0, fixedCount).map((pt) => ({ ...pt })),
        };
        const prev = drawingsRef.current;
        const next = [...prev, created];
        act.pushUndoSnapshot(prev);
        drawingsRef.current = next;
        selectedDrawingIdRef.current = created.id;
        selectedPointIdxRef.current = created.points.length - 1;
        act.setRawDrawings(next);
        saveChartDrawings(marketId, symbol, next);
        act.setSelectedDrawingId(created.id);
        act.setSelectedPointIdx(created.points.length - 1);
        act.exitDrawingModeSync();
      }
      return true;
    }

    if (isChannelTool(currentTool)) {
      const nextPts = [...multiDrawPtsRef.current, newPt];
      if (nextPts.length < 3) {
        act.setMultiDrawPtsSync(nextPts);
        scheduleDraw();
      } else {
        act.finishChannelDrawing(nextPts, currentTool);
      }
      return true;
    }

    if (currentTool === 'text') {
      setTextModal({ mode: 'create', point: newPt, value: '' });
      return true;
    }

    if (FREEHAND_TOOLS.has(currentTool)) {
      const created: ChartDrawing = {
        id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tool: currentTool === 'highlighter' ? 'highlighter' : 'brush',
        color: act.defaultDrawColor,
        strokeWidth: act.defaultStrokeWidth,
        points: [newPt],
      };
      const prev = drawingsRef.current;
      const next = [...prev, created];
      act.pushUndoSnapshot(prev);
      drawingsRef.current = next;
      selectedDrawingIdRef.current = created.id;
      selectedPointIdxRef.current = null;
      act.setRawDrawings(next);
      saveChartDrawings(marketId, symbol, next);
      act.setSelectedDrawingId(created.id);
      act.setSelectedPointIdx(null);
      act.exitDrawingModeSync();
      return true;
    }

    if (currentTool !== 'cursor') {
      if (!pendingDrawPtRef.current) {
        pendingDrawPtRef.current = newPt;
        act.setPendingDrawPt(newPt);
        scheduleDraw();
      } else {
        commitTwoPointDrawing(currentTool, pendingDrawPtRef.current, newPt);
      }
      return true;
    }
    return false;
  }, [buildDrawingPointFromClient, commitTwoPointDrawing, marketId, symbol, scheduleDraw]);

  // Hit-test drawing anchor handles or drawing body for selection, moving, and resizing
  const hitTestDrawingDetail = useCallback((clientX: number, clientY: number): {
    id: string;
    part: 'handle' | 'body';
    pointIdx: number;
  } | null => {
    const p = renderParamsRef.current;
    const canvas = canvasRef.current;
    if (!canvas || p.points.length === 0) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? p.width / rect.width : 1;
    const scaleY = rect.height > 0 ? p.height / rect.height : 1;
    const px = (clientX - rect.left) * scaleX;
    const py = (clientY - rect.top) * scaleY;

    const zoomBars = clamp(viewRef.current.zoomBars, Math.min(6, p.points.length), p.points.length);
    const minPan = getMinPanBars(zoomBars);
    const panBars = clamp(viewRef.current.panBars, minPan, Math.max(0, p.points.length - zoomBars));
    const leftIdx = p.points.length - panBars - zoomBars;
    const stepW = p.plotW / zoomBars;
    const stepMs = estimateBarStepMs(p.points, p.timeframe);
    const getX = (idx: number) => p.padLeft + (idx + 0.5 - leftIdx) * stepW;
    const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
    const getY = (val: number) =>
      mapPriceToY(val, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode);
    const list = drawingsRef.current;
    const selId = selectedDrawingIdRef.current;
    const rBar = (pt: ChartDrawingPoint) => resolveDrawingBarIndex(pt, p.points, stepMs);

    // Priority 1: Selected drawing — 44px endpoint touch targets with smart midpoint priority so short lines move easily
    if (selId) {
      const selDr = list.find((d) => d.id === selId);
      if (selDr && !selDr.hidden && !selDr.locked) {
        let bestIdx = -1;
        let bestDist = 26;
        for (let pi = 0; pi < selDr.points.length; pi++) {
          const pt = selDr.points[pi];
          const hx = selDr.tool === 'hline' ? p.padLeft + p.plotW * 0.5 : getX(rBar(pt));
          const hy = selDr.tool === 'vline' ? p.paneRects.main.top + p.paneRects.main.height * 0.5 : getY(pt.price);
          const dist = Math.hypot(px - hx, py - hy);
          if (dist <= bestDist) {
            bestDist = dist;
            bestIdx = pi;
          }
        }
        // Check virtual width handle on legacy 2-pt Parallel Channel drawings so dragging promotes them to 3-pt
        if (isChannelTool(selDr.tool) && selDr.points.length === 2) {
          const vhx = (getX(rBar(selDr.points[0])) + getX(rBar(selDr.points[1]))) / 2;
          const vhy = (getY(selDr.points[0].price) + getY(selDr.points[1].price)) / 2 - 38;
          const vDist = Math.hypot(px - vhx, py - vhy);
          if (vDist <= bestDist) {
            bestDist = vDist;
            bestIdx = 2;
          }
        }
        // On 2-pt lines and channels, prioritize moving the entire line when tapping near midpoint
        // (never overrides the dedicated 3rd width handle on channels).
        if (
          bestIdx !== 2 &&
          selDr.points.length >= 2 &&
          (selDr.tool === 'trendline' ||
            selDr.tool === 'ray' ||
            selDr.tool === 'extline' ||
            selDr.tool === 'arrow' ||
            selDr.tool === 'channel' ||
            selDr.tool === 'trendchannel')
        ) {
          const sx1 = getX(rBar(selDr.points[0]));
          const sy1 = getY(selDr.points[0].price);
          const sx2 = getX(rBar(selDr.points[1]));
          const sy2 = getY(selDr.points[1].price);
          const segLen = Math.hypot(sx2 - sx1, sy2 - sy1);
          const midDist = Math.hypot(px - (sx1 + sx2) / 2, py - (sy1 + sy2) / 2);
          const midRadius = Math.max(14, Math.min(20, segLen * 0.25));
          if (midDist <= midRadius && midDist <= bestDist) {
            return { id: selDr.id, part: 'body', pointIdx: -1 };
          }
        }
        if (bestIdx >= 0) {
          return { id: selDr.id, part: 'handle', pointIdx: bestIdx };
        }
      }
    }

    // Priority 2: Drawing body / handles (top-most first; unselected lines favor selecting & moving the whole line)
    for (let i = list.length - 1; i >= 0; i--) {
      const dr = list[i];
      if (dr.hidden || dr.locked) continue;
      if (dr.tool === 'pricemarker' && dr.points[0]) {
        const mx = getX(rBar(dr.points[0]));
        const my = getY(dr.points[0].price);
        if (Math.hypot(px - mx, py - my) <= 24 || Math.abs(py - my) < 16) {
          return { id: dr.id, part: 'body', pointIdx: 0 };
        }
      } else if (dr.tool === 'hline' && dr.points[0]) {
        if (Math.abs(py - getY(dr.points[0].price)) < 18) return { id: dr.id, part: 'body', pointIdx: 0 };
      } else if (dr.tool === 'vline' && dr.points[0]) {
        if (Math.abs(px - getX(rBar(dr.points[0]))) < 18) return { id: dr.id, part: 'body', pointIdx: 0 };
      } else if (dr.tool === 'text' && dr.points[0]) {
        const tx = getX(rBar(dr.points[0]));
        const ty = getY(dr.points[0].price);
        if (Math.abs(px - tx) < 48 && Math.abs(py - ty) < 22) return { id: dr.id, part: 'body', pointIdx: 0 };
      } else if ((dr.tool === 'brush' || dr.tool === 'zigzag') && dr.points.length >= 2) {
        if (dr.tool === 'zigzag' && dr.id === selId) {
          let bestVi = -1;
          let bestVd = 22;
          for (let vi = 0; vi < dr.points.length; vi++) {
            const vx = getX(rBar(dr.points[vi]));
            const vy = getY(dr.points[vi].price);
            const vd = Math.hypot(px - vx, py - vy);
            if (vd <= bestVd) {
              bestVd = vd;
              bestVi = vi;
            }
          }
          if (bestVi >= 0) return { id: dr.id, part: 'handle', pointIdx: bestVi };
        }
        for (let k = 1; k < dr.points.length; k++) {
          const x1 = getX(rBar(dr.points[k - 1]));
          const y1 = getY(dr.points[k - 1].price);
          const x2 = getX(rBar(dr.points[k]));
          const y2 = getY(dr.points[k].price);
          if (distToSegment(px, py, x1, y1, x2, y2) < 22) return { id: dr.id, part: 'body', pointIdx: -1 };
        }
      } else if (dr.points.length >= 2) {
        const x1 = getX(rBar(dr.points[0]));
        const y1 = getY(dr.points[0].price);
        const x2 = getX(rBar(dr.points[1]));
        const y2 = getY(dr.points[1].price);
        const segLen = Math.hypot(x2 - x1, y2 - y1);

        // Allow direct endpoint grab on unselected lines only on long lines when directly over an endpoint
        if (
          segLen > 48 &&
          (dr.tool === 'trendline' ||
            dr.tool === 'ray' ||
            dr.tool === 'extline' ||
            dr.tool === 'arrow' ||
            dr.tool === 'channel' ||
            dr.tool === 'trendchannel')
        ) {
          const midDist = Math.hypot(px - (x1 + x2) / 2, py - (y1 + y2) / 2);
          let bestPi = -1;
          let bestPd = 18;
          for (let pi = 0; pi < dr.points.length; pi++) {
            const hx = getX(rBar(dr.points[pi]));
            const hy = getY(dr.points[pi].price);
            const pd = Math.hypot(px - hx, py - hy);
            if (pd <= bestPd && (pi === 2 || pd < midDist)) {
              bestPd = pd;
              bestPi = pi;
            }
          }
          if (bestPi >= 0) return { id: dr.id, part: 'handle', pointIdx: bestPi };
        }

        if (isChannelTool(dr.tool)) {
          const offsetPx =
            dr.points.length >= 3
              ? computeTrendChannelOffsetY(
                  x1,
                  y1,
                  x2,
                  y2,
                  getX(rBar(dr.points[2])),
                  getY(dr.points[2].price)
                )
              : -38;
          if (
            distToSegment(px, py, x1, y1, x2, y2) < 22 ||
            distToSegment(px, py, x1, y1 + offsetPx, x2, y2 + offsetPx) < 22 ||
            distToSegment(px, py, x1, y1 + offsetPx / 2, x2, y2 + offsetPx / 2) < 22 ||
            isPointInChannelBand(px, py, x1, y1, x2, y2, offsetPx, 10)
          ) {
            return { id: dr.id, part: 'body', pointIdx: -1 };
          }
        } else if (
          dr.tool === 'rect' ||
          dr.tool === 'circle' ||
          dr.tool === 'measure' ||
          dr.tool === 'daterange' ||
          dr.tool === 'longpos' ||
          dr.tool === 'shortpos' ||
          dr.tool === 'fib' ||
          dr.tool === 'fibext'
        ) {
          const minX = Math.min(x1, x2) - 12;
          const maxX = Math.max(x1, x2) + 12;
          const minY = Math.min(y1, y2) - (dr.tool === 'longpos' || dr.tool === 'shortpos' ? 40 : 12);
          const maxY = Math.max(y1, y2) + (dr.tool === 'longpos' || dr.tool === 'shortpos' ? 40 : 12);
          if (px >= minX && px <= maxX && py >= minY && py <= maxY) return { id: dr.id, part: 'body', pointIdx: -1 };
        } else if (dr.tool === 'extline') {
          if (Math.abs(x2 - x1) > 1) {
            const slope = (y2 - y1) / (x2 - x1);
            if (distToSegment(px, py, p.padLeft, y1 + slope * (p.padLeft - x1), p.padLeft + p.plotW, y1 + slope * (p.padLeft + p.plotW - x1)) < 22) {
              return { id: dr.id, part: 'body', pointIdx: -1 };
            }
          } else if (distToSegment(px, py, x1, p.paneRects.main.top, x1, p.paneRects.main.bottom) < 22) {
            return { id: dr.id, part: 'body', pointIdx: -1 };
          }
        } else if (dr.tool === 'ray') {
          if (Math.abs(x2 - x1) > 1) {
            const slope = (y2 - y1) / (x2 - x1);
            const farX = x2 >= x1 ? p.padLeft + p.plotW : p.padLeft;
            const farY = y1 + slope * (farX - x1);
            if (distToSegment(px, py, x1, y1, farX, farY) < 22) return { id: dr.id, part: 'body', pointIdx: -1 };
          } else {
            const farY = y2 >= y1 ? p.paneRects.main.bottom : p.paneRects.main.top;
            if (distToSegment(px, py, x1, y1, x1, farY) < 22) return { id: dr.id, part: 'body', pointIdx: -1 };
          }
        } else if (distToSegment(px, py, x1, y1, x2, y2) < 22) {
          return { id: dr.id, part: 'body', pointIdx: -1 };
        }
      }
    }
    return null;
  }, [mapPriceToY]);

  // Commit active imperative drawing drag cleanly (single undo snapshot + synchronous persistence)
  const commitLiveDrag = useCallback(() => {
    const live = liveDragRef.current;
    liveDragRef.current = null;
    if (!live || !live.moved) return;
    const next = live.origSnapshot.map((dr) =>
      dr.id === live.id ? { ...dr, points: live.points } : dr
    );
    actionsRef.current.pushUndoSnapshot(live.origSnapshot);
    drawingsRef.current = next;
    actionsRef.current.setRawDrawings(next);
    saveChartDrawings(marketId, symbol, next);
  }, [marketId, symbol]);

  // Commit active freehand brush stroke cleanly (single undo snapshot + synchronous persistence + mode exit)
  const commitLiveBrush = useCallback(() => {
    const live = liveBrushRef.current;
    liveBrushRef.current = null;
    if (!live || live.points.length < 2) return;
    const act = actionsRef.current;
    const created: ChartDrawing = {
      id: live.id,
      tool: activeToolRef.current === 'highlighter' ? 'highlighter' : 'brush',
      color: act.defaultDrawColor,
      strokeWidth: act.defaultStrokeWidth,
      points: live.points,
    };
    const next = [...live.origSnapshot, created];
    act.pushUndoSnapshot(live.origSnapshot);
    drawingsRef.current = next;
    selectedDrawingIdRef.current = live.id;
    selectedPointIdxRef.current = null;
    act.setRawDrawings(next);
    saveChartDrawings(marketId, symbol, next);
    act.setSelectedDrawingId(live.id);
    act.setSelectedPointIdx(null);
    // Automatically exit brush drawing mode after releasing finger so normal chart interaction resumes
    act.exitDrawingModeSync();
  }, [marketId, symbol]);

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
      | 'drag_line'
      | 'drag_drawing'
      | 'create_2pt'
      | 'multi_place'
      | 'brush_draw';

    let mode: DragMode = 'idle';
    let dragKind: HitRegion['kind'] | null = null;
    let create2PtState: {
      tool: DrawingToolType;
      startPt: ChartDrawingPoint;
      endPt: ChartDrawingPoint;
      hadPending: boolean;
      moved: boolean;
    } | null = null;
    let multiPlaceState: {
      tool: DrawingToolType;
      startPt: ChartDrawingPoint;
      currentPt: ChartDrawingPoint;
      startClientX: number;
      startClientY: number;
      moved: boolean;
    } | null = null;
    let dragDrawingState: {
      id: string;
      part: 'handle' | 'body';
      pointIdx: number;
      startClientX: number;
      startClientY: number;
      startStepW: number;
      scaleX: number;
      scaleY: number;
      origPointBar: number;
      origPointPrice: number;
      scaleMin: number;
      scaleMax: number;
      logMode: boolean;
      mainPane: PaneRect;
      stepMs: number;
      origPoints: ChartDrawingPoint[];
      origSnapshot: ChartDrawing[];
      wasSelected: boolean;
      moved: boolean;
    } | null = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let maxMoveDist = 0;
    let crosshairMoved = false;
    let startPan = 0;
    let startZoom = 60;
    let startManualMin = 0;
    let startManualMax = 0;
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let lastTapTime = 0;
    let lastTapZone: 'plot' | 'yaxis' | 'zigzag' = 'plot';
    let lastTapX = 0;
    let lastTapY = 0;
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
      lastTouchTsRef.current = performance.now();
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
        maxMoveDist = 0;
        crosshairMoved = false;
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

        // Drawing tool tap / freehand brush drag / press-and-drag 2-pt Trend Line creation (reads authoritative synchronous ref)
        const currentTool = activeToolRef.current;
        if (FREEHAND_TOOLS.has(currentTool)) {
          e.preventDefault();
          e.stopPropagation();
          const pt = buildDrawingPointFromClient(touch.clientX, touch.clientY);
          if (pt) {
            const newId = `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            liveBrushRef.current = {
              id: newId,
              points: [pt],
              origSnapshot: drawingsRef.current,
              moved: false,
            };
            mode = 'brush_draw';
            scheduleDraw();
          }
          return;
        }
        if (isTwoPointTool(currentTool)) {
          e.preventDefault();
          e.stopPropagation();
          const pt = buildDrawingPointFromClient(touch.clientX, touch.clientY);
          if (pt) {
            const existing = pendingDrawPtRef.current;
            const startPt = existing ?? pt;
            create2PtState = {
              tool: currentTool,
              startPt,
              endPt: pt,
              hadPending: Boolean(existing),
              moved: false,
            };
            liveCreateRef.current = {
              tool: currentTool,
              startPt,
              endPt: pt,
              moved: Boolean(existing),
            };
            mode = 'create_2pt';
            viewRef.current.hoverIdx = null;
            viewRef.current.hoverRawBarIdx = null;
            viewRef.current.hoverExactBarIdx = null;
            viewRef.current.hoverY = null;
            scheduleDraw();
          }
          return;
        }
        if (isMultiPointTool(currentTool)) {
          e.preventDefault();
          e.stopPropagation();
          const pt = buildDrawingPointFromClient(touch.clientX, touch.clientY);
          if (pt) {
            multiPlaceState = {
              tool: currentTool,
              startPt: pt,
              currentPt: pt,
              startClientX: touch.clientX,
              startClientY: touch.clientY,
              moved: false,
            };
            liveMultiPreviewRef.current = pt;
            mode = 'multi_place';
            viewRef.current.hoverIdx = null;
            viewRef.current.hoverRawBarIdx = null;
            viewRef.current.hoverExactBarIdx = null;
            viewRef.current.hoverY = null;
            scheduleDraw();
          }
          return;
        }
        if (currentTool !== 'cursor') {
          e.preventDefault();
          e.stopPropagation();
          placeDrawingPoint(touch.clientX, touch.clientY);
          mode = 'idle';
          return;
        }

        // Direct touch select + drag in ONE gesture for any Trend Line, Zigzag, Channel, or drawing
        {
          const dHit = hitTestDrawingDetail(touch.clientX, touch.clientY);
          if (dHit && hit.price !== null) {
            const orig = drawingsRef.current.find((d) => d.id === dHit.id);
            if (orig) {
              e.preventDefault();
              e.stopPropagation();
              clearLongPress();
              viewRef.current.hoverIdx = null;
              viewRef.current.hoverRawBarIdx = null;
              viewRef.current.hoverExactBarIdx = null;
              viewRef.current.hoverY = null;
              const stepMs = estimateBarStepMs(p.points, p.timeframe);
              const snap = drawingsRef.current;
              const origPtsCopy = orig.points.map((pt) => ({ ...pt }));
              // Promote legacy 2-pt Parallel Channel to 3-pt when grabbing its virtual width handle
              if (
                isChannelTool(orig.tool) &&
                dHit.part === 'handle' &&
                dHit.pointIdx === 2 &&
                origPtsCopy.length === 2
              ) {
                origPtsCopy.push(
                  actionsRef.current.synthesizeChannelWidthPoint(origPtsCopy[0], origPtsCopy[1], -38)
                );
              }
              const targetPt =
                dHit.part === 'handle' && dHit.pointIdx >= 0 && origPtsCopy[dHit.pointIdx]
                  ? origPtsCopy[dHit.pointIdx]
                  : origPtsCopy[0];
              const origPointBar = targetPt ? resolveDrawingBarIndex(targetPt, p.points, stepMs) : hit.exactBarIdx;
              const origPointPrice = targetPt ? targetPt.price : hit.price;
              const rect = canvas.getBoundingClientRect();
              const scaleX = rect.width > 0 ? p.width / rect.width : 1;
              const scaleY = rect.height > 0 ? p.height / rect.height : 1;
              const activeZoom = clamp(viewRef.current.zoomBars, Math.min(6, p.points.length), p.points.length);
              const startStepW = Math.max(0.001, p.plotW / activeZoom);
              const wasSelected = selectedDrawingIdRef.current === orig.id;
              selectedDrawingIdRef.current = orig.id;
              selectedPointIdxRef.current = dHit.part === 'handle' ? dHit.pointIdx : null;
              actionsRef.current.setSelectedDrawingId(orig.id);
              actionsRef.current.setSelectedPointIdx(dHit.part === 'handle' ? dHit.pointIdx : null);
              mode = 'drag_drawing';
              dragDrawingState = {
                id: orig.id,
                part: dHit.part,
                pointIdx: dHit.pointIdx,
                startClientX: touch.clientX,
                startClientY: touch.clientY,
                startStepW,
                scaleX,
                scaleY,
                origPointBar,
                origPointPrice,
                scaleMin: viewRef.current.manualMin,
                scaleMax: viewRef.current.manualMax,
                logMode: viewRef.current.logScale && viewRef.current.manualMin > 0,
                mainPane: { ...p.paneRects.main },
                stepMs,
                origPoints: origPtsCopy,
                origSnapshot: snap,
                wasSelected,
                moved: false,
              };
              liveDragRef.current = {
                id: orig.id,
                points: origPtsCopy,
                origSnapshot: snap,
                undoPushed: false,
                moved: false,
              };
              scheduleDraw();
              return;
            }
          }
        }

        if (crosshairLockedRef.current) {
          mode = 'crosshair';
          e.preventDefault();
          viewRef.current.hoverIdx = hit.idx;
          viewRef.current.hoverRawBarIdx = hit.rawBarIdx;
          viewRef.current.hoverExactBarIdx = hit.exactBarIdx;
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
            viewRef.current.hoverExactBarIdx = h.exactBarIdx;
            viewRef.current.hoverY = h.y;
            scheduleDraw();
          }
        }, 220);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      lastTouchTsRef.current = performance.now();
      const p = renderParamsRef.current;
      const N = p.points.length;
      if (N === 0) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        if (mode === 'drag_drawing') {
          commitLiveDrag();
          dragDrawingState = null;
        } else if (mode === 'brush_draw') {
          commitLiveBrush();
        } else if (mode === 'create_2pt') {
          create2PtState = null;
          liveCreateRef.current = null;
        }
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
        viewRef.current.hoverExactBarIdx = null;
        viewRef.current.hoverY = null;
        maybeLoadOlderRef.current();
        scheduleDraw();
        return;
      }

      if (e.touches.length === 1) {
        const touch = e.touches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        const moveDist = Math.hypot(dx, dy);
        if (moveDist > maxMoveDist) maxMoveDist = moveDist;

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

        if (mode === 'create_2pt' && create2PtState) {
          e.preventDefault();
          e.stopPropagation();
          const pt = buildDrawingPointFromClient(touch.clientX, touch.clientY);
          if (pt) {
            // Require >= 22px drag on mobile so normal thumb tap wobble stays in reliable Tap-Tap mode
            if (!create2PtState.moved && Math.hypot(dx, dy) >= 22) {
              create2PtState.moved = true;
            }
            create2PtState.endPt = pt;
            liveCreateRef.current = {
              tool: create2PtState.tool,
              startPt: create2PtState.startPt,
              endPt: pt,
              moved: create2PtState.moved || create2PtState.hadPending,
            };
            scheduleDraw();
          }
          return;
        }

        if (mode === 'multi_place' && multiPlaceState) {
          e.preventDefault();
          e.stopPropagation();
          const pt = buildDrawingPointFromClient(touch.clientX, touch.clientY);
          if (pt) {
            // Generous 22px thumb-tap threshold on Android so normal taps never falsely flip to drag
            const dragThreshold = isChannelTool(multiPlaceState.tool) ? 24 : 22;
            if (!multiPlaceState.moved && Math.hypot(dx, dy) >= dragThreshold) {
              multiPlaceState.moved = true;
            }
            multiPlaceState.currentPt = pt;
            liveMultiPreviewRef.current = pt;
            scheduleDraw();
          }
          return;
        }

        if (mode === 'brush_draw' && liveBrushRef.current) {
          e.preventDefault();
          e.stopPropagation();
          const pt = buildDrawingPointFromClient(touch.clientX, touch.clientY);
          if (pt) {
            const pts = liveBrushRef.current.points;
            const last = pts[pts.length - 1];
            if (
              !last ||
              Math.abs(last.barIdxFallback - pt.barIdxFallback) >= 0.08 ||
              Math.abs(last.price - pt.price) >= pt.price * 0.0005
            ) {
              pts.push(pt);
              liveBrushRef.current.moved = true;
              scheduleDraw();
            }
          }
          return;
        }

        if (mode === 'drag_drawing' && dragDrawingState) {
          e.preventDefault();
          e.stopPropagation();
          const st = dragDrawingState;
          const moveDx = (touch.clientX - st.startClientX) * st.scaleX;
          const moveDy = (touch.clientY - st.startClientY) * st.scaleY;
          if (!st.moved && Math.hypot(moveDx, moveDy) < 2) {
            return;
          }
          if (p.points.length > 0) {
            st.moved = true;
            const dBar = moveDx / st.startStepW;
            const shiftPriceFn = (origPrice: number) => {
              const origY = mapPriceToY(origPrice, st.scaleMin, st.scaleMax, st.mainPane, st.logMode);
              return mapYToPrice(origY + moveDy, st.scaleMin, st.scaleMax, st.mainPane, st.logMode);
            };
            const nextPoints =
              st.part === 'handle' && st.pointIdx >= 0 && st.origPoints[st.pointIdx]
                ? moveDrawingPointAt(
                    st.origPoints,
                    st.pointIdx,
                    st.origPointBar + dBar,
                    shiftPriceFn(st.origPointPrice),
                    p.points,
                    st.stepMs
                  )
                : translateDrawingPointsWithYMapper(
                    st.origPoints,
                    dBar,
                    shiftPriceFn,
                    p.points,
                    st.stepMs
                  );
            liveDragRef.current = {
              id: st.id,
              points: nextPoints,
              origSnapshot: st.origSnapshot,
              undoPushed: false,
              moved: true,
            };
            scheduleDraw();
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
              viewRef.current.hoverExactBarIdx = null;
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
          if (Math.hypot(dx, dy) > 8) crosshairMoved = true;
          const h = hitTestCanvas(touch.clientX, touch.clientY);
          viewRef.current.hoverIdx = h.idx;
          viewRef.current.hoverRawBarIdx = h.rawBarIdx;
          viewRef.current.hoverExactBarIdx = h.exactBarIdx;
          viewRef.current.hoverY = h.y;
          scheduleDraw();
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      lastTouchTsRef.current = performance.now();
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

      if (mode === 'create_2pt' && create2PtState) {
        const st = create2PtState;
        create2PtState = null;
        liveCreateRef.current = null;
        if (st.hadPending || st.moved) {
          const activeZoom = clamp(viewRef.current.zoomBars, Math.min(6, N), N);
          const stepW = N > 0 ? p.plotW / activeZoom : 1;
          const stepMs = estimateBarStepMs(p.points, p.timeframe);
          const dxPx = (resolveDrawingBarIndex(st.endPt, p.points, stepMs) - resolveDrawingBarIndex(st.startPt, p.points, stepMs)) * stepW;
          const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
          const dyPx =
            mapPriceToY(st.endPt.price, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode) -
            mapPriceToY(st.startPt.price, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode);
          // Prevent accidental double-tap on Point 1 from committing an invisible zero-length line
          if (Math.hypot(dxPx, dyPx) < 6) {
            pendingDrawPtRef.current = st.startPt;
            actionsRef.current.setPendingDrawPt(st.startPt);
          } else {
            commitTwoPointDrawing(st.tool, st.startPt, st.endPt);
          }
        } else {
          pendingDrawPtRef.current = st.startPt;
          actionsRef.current.setPendingDrawPt(st.startPt);
        }
        mode = 'idle';
        scheduleDraw();
        return;
      }

      if (mode === 'multi_place' && multiPlaceState) {
        const st = multiPlaceState;
        multiPlaceState = null;
        liveMultiPreviewRef.current = null;
        const pts = multiDrawPtsRef.current;
        const activeZoom = clamp(viewRef.current.zoomBars, Math.min(6, N), N);
        const stepW = N > 0 ? p.plotW / activeZoom : 1;
        const stepMs = estimateBarStepMs(p.points, p.timeframe);
        const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
        const pxDist = (a: ChartDrawingPoint, b: ChartDrawingPoint) => {
          const dxPx = (resolveDrawingBarIndex(b, p.points, stepMs) - resolveDrawingBarIndex(a, p.points, stepMs)) * stepW;
          const dyPx =
            mapPriceToY(b.price, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode) -
            mapPriceToY(a.price, viewRef.current.manualMin, viewRef.current.manualMax, p.paneRects.main, logMode);
          return Math.hypot(dxPx, dyPx);
        };
        if (st.tool === 'zigzag') {
          const now = performance.now();
          const lastPt = pts[pts.length - 1];
          const tappedLastPt =
            !st.moved && pts.length >= 2 && Boolean(lastPt) && pxDist(lastPt, st.startPt) < 28;
          const isDoubleTap =
            !st.moved &&
            pts.length >= 2 &&
            now - lastTapTime < 650 &&
            lastTapZone === 'zigzag' &&
            Math.hypot(st.startClientX - lastTapX, st.startClientY - lastTapY) < 48;
          if (tappedLastPt || isDoubleTap) {
            lastTapTime = 0;
            actionsRef.current.finishZigzagDrawing();
          } else {
            const nextPt = st.moved ? st.currentPt : st.startPt;
            if (!lastPt || pxDist(lastPt, nextPt) >= 4) {
              actionsRef.current.setMultiDrawPtsSync([...pts, nextPt]);
            }
            lastTapTime = now;
            lastTapZone = 'zigzag';
            lastTapX = st.startClientX;
            lastTapY = st.startClientY;
          }
        } else if (isChannelTool(st.tool)) {
          if (pts.length === 0) {
            if (st.moved && pxDist(st.startPt, st.currentPt) >= 8) {
              actionsRef.current.setMultiDrawPtsSync([st.startPt, st.currentPt]);
            } else {
              actionsRef.current.setMultiDrawPtsSync([st.startPt]);
            }
          } else if (pts.length === 1) {
            const pt2 = st.moved ? st.currentPt : st.startPt;
            if (pxDist(pts[0], pt2) >= 6) {
              actionsRef.current.setMultiDrawPtsSync([pts[0], pt2]);
            }
          } else {
            const pt3 = st.moved ? st.currentPt : st.startPt;
            actionsRef.current.finishChannelDrawing([pts[0], pts[1], pt3], st.tool);
          }
        }
        // Clear hover coordinates so the line freezes cleanly at the last placed vertex with no forward rubber-band
        if (!crosshairLockedRef.current) {
          viewRef.current.hoverIdx = null;
          viewRef.current.hoverRawBarIdx = null;
          viewRef.current.hoverExactBarIdx = null;
          viewRef.current.hoverY = null;
        }
        mode = 'idle';
        scheduleDraw();
        return;
      }

      if (mode === 'brush_draw') {
        commitLiveBrush();
        mode = 'idle';
        scheduleDraw();
        return;
      }

      if (mode === 'drag_drawing') {
        const st = dragDrawingState;
        dragDrawingState = null;
        commitLiveDrag();
        // Clean tap on an already-selected drawing deselects it (hides handles & edit bar) while keeping the line on the chart
        if (
          st &&
          !st.moved &&
          st.wasSelected &&
          st.part === 'body' &&
          performance.now() - startTime < 450
        ) {
          selectedDrawingIdRef.current = null;
          selectedPointIdxRef.current = null;
          actionsRef.current.setSelectedDrawingId(null);
          actionsRef.current.setSelectedPointIdx(null);
          viewRef.current.hoverIdx = null;
          viewRef.current.hoverRawBarIdx = null;
          viewRef.current.hoverExactBarIdx = null;
          viewRef.current.hoverY = null;
        }
        mode = 'idle';
        scheduleDraw();
        return;
      }

      if (mode === 'crosshair') {
        // Simple tap while crosshair is visible/locked dismisses crosshair back to clean chart (drawings stay intact)
        if (!crosshairMoved && performance.now() - startTime < 450) {
          viewRef.current.hoverIdx = null;
          viewRef.current.hoverRawBarIdx = null;
          viewRef.current.hoverExactBarIdx = null;
          viewRef.current.hoverY = null;
          if (crosshairLockedRef.current) {
            actionsRef.current.setCrosshairLocked(false);
          }
          scheduleDraw();
        }
        mode = 'idle';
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

        const isCleanTap =
          N > 0 &&
          performance.now() - startTime < 450 &&
          (mode === 'undecided' || ((mode === 'pan' || mode === 'scroll-y') && maxMoveDist < 12));

        if (mode === 'pan' && N > 0 && !isCleanTap) {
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
        } else if (isCleanTap) {
          const now = performance.now();
          const hadSelectedDrawing = selectedDrawingIdRef.current !== null;
          const hadCrosshair =
            viewRef.current.hoverIdx !== null ||
            viewRef.current.hoverRawBarIdx !== null ||
            viewRef.current.hoverY !== null;

          // Tapping outside a selected drawing ALWAYS dismisses selection handles & edit bar while keeping every line on the chart
          const dHit = hitTestDrawingDetail(startX, startY);
          if (dHit !== null) {
            if (selectedDrawingIdRef.current === dHit.id && dHit.part === 'body') {
              selectedDrawingIdRef.current = null;
              selectedPointIdxRef.current = null;
              actionsRef.current.setSelectedDrawingId(null);
              actionsRef.current.setSelectedPointIdx(null);
            } else {
              selectedDrawingIdRef.current = dHit.id;
              selectedPointIdxRef.current = dHit.part === 'handle' ? dHit.pointIdx : null;
              actionsRef.current.setSelectedDrawingId(dHit.id);
              actionsRef.current.setSelectedPointIdx(dHit.part === 'handle' ? dHit.pointIdx : null);
            }
            viewRef.current.hoverIdx = null;
            viewRef.current.hoverRawBarIdx = null;
            viewRef.current.hoverExactBarIdx = null;
            viewRef.current.hoverY = null;
            scheduleDraw();
            mode = 'idle';
            return;
          }

          if (hadSelectedDrawing) {
            selectedDrawingIdRef.current = null;
            selectedPointIdxRef.current = null;
            actionsRef.current.setSelectedDrawingId(null);
            actionsRef.current.setSelectedPointIdx(null);
            viewRef.current.hoverIdx = null;
            viewRef.current.hoverRawBarIdx = null;
            viewRef.current.hoverExactBarIdx = null;
            viewRef.current.hoverY = null;
            lastTapTime = 0;
            scheduleDraw();
            mode = 'idle';
            return;
          }

          if (hadCrosshair) {
            // Second tap anywhere on the plot immediately dismisses crosshair back to clean chart (never resets zoom or deletes lines)
            viewRef.current.hoverIdx = null;
            viewRef.current.hoverRawBarIdx = null;
            viewRef.current.hoverExactBarIdx = null;
            viewRef.current.hoverY = null;
            if (crosshairLockedRef.current) {
              actionsRef.current.setCrosshairLocked(false);
            }
            lastTapTime = 0;
            scheduleDraw();
            mode = 'idle';
            return;
          }

          if (now - lastTapTime < 280 && lastTapZone === 'plot') {
            lastTapTime = 0;
            const nextZoom = Math.min(Math.max(N, 12), isFullscreenRef.current ? 75 : 70);
            viewRef.current.zoomBars = nextZoom;
            viewRef.current.panBars = -getDefaultRightOffset(nextZoom);
            viewRef.current.hoverIdx = null;
            viewRef.current.hoverRawBarIdx = null;
            viewRef.current.hoverExactBarIdx = null;
            viewRef.current.hoverY = null;
            actionsRef.current.setAutoScaleY(true);
            viewRef.current.autoScaleY = true;
            scheduleDraw();
          } else {
            lastTapTime = now;
            lastTapZone = 'plot';
            const h = hitTestCanvas(startX, startY);
            viewRef.current.hoverIdx = h.idx;
            viewRef.current.hoverRawBarIdx = h.rawBarIdx;
            viewRef.current.hoverExactBarIdx = h.exactBarIdx;
            viewRef.current.hoverY = h.y;
            scheduleDraw();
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

    const onTouchCancel = () => {
      lastTouchTsRef.current = performance.now();
      clearLongPress();
      if (mode === 'drag_drawing') {
        commitLiveDrag();
      } else if (mode === 'brush_draw') {
        commitLiveBrush();
      }
      liveCreateRef.current = null;
      liveMultiPreviewRef.current = null;
      create2PtState = null;
      multiPlaceState = null;
      mode = 'idle';
      dragKind = null;
      dragDrawingState = null;
      if (!crosshairLockedRef.current && !actionsRef.current.priceMarkerMode) {
        viewRef.current.hoverIdx = null;
        viewRef.current.hoverRawBarIdx = null;
        viewRef.current.hoverExactBarIdx = null;
        viewRef.current.hoverY = null;
      }
      scheduleDraw();
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd, { passive: true });
    canvas.addEventListener('touchcancel', onTouchCancel, { passive: true });
    canvas.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      clearLongPress();
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchCancel);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [
    hasCanvas,
    isFullscreen,
    marketId,
    symbol,
    hitTestCanvas,
    scheduleDraw,
    stopInertia,
    placeDrawingPoint,
    buildDrawingPointFromClient,
    commitTwoPointDrawing,
    commitLiveDrag,
    commitLiveBrush,
    hitTestDrawingDetail,
    mapPriceToY,
    mapYToPrice,
  ]);

  // Desktop mouse interactions: Pan, Price Scale drag, Time Scale drag, Draggable SL/TP/Entry lines, & Drawings
  const mouseDragRef = useRef<{
    mode: 'none' | 'pan' | 'yscale' | 'xscale' | 'drag_line' | 'drag_drawing' | 'create_2pt' | 'multi_place' | 'brush_draw';
    dragKind: HitRegion['kind'] | null;
    create2Pt?: {
      tool: DrawingToolType;
      startPt: ChartDrawingPoint;
      endPt: ChartDrawingPoint;
      hadPending: boolean;
      moved: boolean;
    };
    multiPlace?: {
      tool: DrawingToolType;
      startPt: ChartDrawingPoint;
      currentPt: ChartDrawingPoint;
      moved: boolean;
    };
    dragDrawing?: {
      id: string;
      part: 'handle' | 'body';
      pointIdx: number;
      startStepW: number;
      scaleX: number;
      scaleY: number;
      origPointBar: number;
      origPointPrice: number;
      scaleMin: number;
      scaleMax: number;
      logMode: boolean;
      mainPane: PaneRect;
      stepMs: number;
      origPoints: ChartDrawingPoint[];
      origSnapshot: ChartDrawing[];
      wasSelected: boolean;
    };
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

  const handleMouseMoveRef = useRef<(clientX: number, clientY: number) => void>(() => {});
  const handleMouseUpRef = useRef<(clientX: number, clientY: number) => void>(() => {});

  const processMouseMove = (clientX: number, clientY: number) => {
    if (points.length === 0) return;
    const md = mouseDragRef.current;

    if (md.mode === 'drag_line' && md.dragKind) {
      md.moved = true;
      const h = hitTestCanvas(clientX, clientY);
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

    if (md.mode === 'create_2pt' && md.create2Pt) {
      const pt = buildDrawingPointFromClient(clientX, clientY);
      if (pt) {
        if (!md.create2Pt.moved && Math.hypot(clientX - md.startX, clientY - md.startY) >= 12) {
          md.create2Pt.moved = true;
        }
        md.create2Pt.endPt = pt;
        md.moved = md.create2Pt.moved;
        liveCreateRef.current = {
          tool: md.create2Pt.tool,
          startPt: md.create2Pt.startPt,
          endPt: pt,
          moved: md.create2Pt.moved || md.create2Pt.hadPending,
        };
        scheduleDraw();
      }
      return;
    }

    if (md.mode === 'multi_place' && md.multiPlace) {
      const pt = buildDrawingPointFromClient(clientX, clientY);
      if (pt) {
        if (!md.multiPlace.moved && Math.hypot(clientX - md.startX, clientY - md.startY) >= 12) {
          md.multiPlace.moved = true;
        }
        md.multiPlace.currentPt = pt;
        md.moved = md.multiPlace.moved;
        liveMultiPreviewRef.current = pt;
        scheduleDraw();
      }
      return;
    }

    if (md.mode === 'brush_draw' && liveBrushRef.current) {
      md.moved = true;
      const pt = buildDrawingPointFromClient(clientX, clientY);
      if (pt) {
        const pts = liveBrushRef.current.points;
        const last = pts[pts.length - 1];
        if (
          !last ||
          Math.abs(last.barIdxFallback - pt.barIdxFallback) >= 0.08 ||
          Math.abs(last.price - pt.price) >= pt.price * 0.0005
        ) {
          pts.push(pt);
          liveBrushRef.current.moved = true;
          scheduleDraw();
        }
      }
      return;
    }

    if (md.mode === 'drag_drawing' && md.dragDrawing) {
      const st = md.dragDrawing;
      const moveDx = (clientX - md.startX) * st.scaleX;
      const moveDy = (clientY - md.startY) * st.scaleY;
      if (!md.moved && Math.hypot(moveDx, moveDy) < 2) {
        return;
      }
      if (points.length > 0) {
        md.moved = true;
        const dBar = moveDx / st.startStepW;
        const shiftPriceFn = (origPrice: number) => {
          const origY = mapPriceToY(origPrice, st.scaleMin, st.scaleMax, st.mainPane, st.logMode);
          return mapYToPrice(origY + moveDy, st.scaleMin, st.scaleMax, st.mainPane, st.logMode);
        };
        const nextPoints =
          st.part === 'handle' && st.pointIdx >= 0 && st.origPoints[st.pointIdx]
            ? moveDrawingPointAt(
                st.origPoints,
                st.pointIdx,
                st.origPointBar + dBar,
                shiftPriceFn(st.origPointPrice),
                points,
                st.stepMs
              )
            : translateDrawingPointsWithYMapper(
                st.origPoints,
                dBar,
                shiftPriceFn,
                points,
                st.stepMs
              );
        liveDragRef.current = {
          id: st.id,
          points: nextPoints,
          origSnapshot: st.origSnapshot,
          undoPushed: false,
          moved: true,
        };
        scheduleDraw();
      }
      return;
    }

    if (md.mode === 'yscale') {
      md.moved = true;
      const dy = clientY - md.startY;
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
      const dx = clientX - md.startX;
      const factor = clamp(Math.exp(-dx * 0.006), 0.2, 5);
      viewRef.current.zoomBars = clamp(md.startZoom * factor, Math.min(8, points.length), points.length);
      scheduleDraw();
      return;
    }

    if (md.mode === 'pan') {
      const dx = clientX - md.startX;
      const dy = clientY - md.startY;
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
        md.samples.push({ t: now, x: clientX });
        md.samples = md.samples.filter((s) => now - s.t <= 95);
      }
    }

    const hit = hitTestCanvas(clientX, clientY);
    viewRef.current.hoverIdx = hit.idx;
    viewRef.current.hoverRawBarIdx = hit.rawBarIdx;
    viewRef.current.hoverExactBarIdx = hit.exactBarIdx;
    viewRef.current.hoverY = hit.y;
    scheduleDraw();
  };

  const processMouseUp = (clientX: number, clientY: number) => {
    const md = mouseDragRef.current;
    if (md.mode === 'none') return;

    if (md.mode === 'drag_line' && md.dragKind) {
      if (md.dragKind === 'pos_sl' && viewRef.current.dragSlChart !== null) {
        void commitPositionSlTpDrag('pos_sl', viewRef.current.dragSlChart);
      } else if (md.dragKind === 'pos_tp' && viewRef.current.dragTpChart !== null) {
        void commitPositionSlTpDrag('pos_tp', viewRef.current.dragTpChart);
      }
    } else if (md.mode === 'create_2pt' && md.create2Pt) {
      const st = md.create2Pt;
      liveCreateRef.current = null;
      if (st.hadPending || st.moved) {
        const activeZoom = clamp(viewRef.current.zoomBars, Math.min(6, points.length), points.length);
        const stepW = points.length > 0 ? plotW / activeZoom : 1;
        const stepMs = estimateBarStepMs(points, timeframe);
        const dxPx = (resolveDrawingBarIndex(st.endPt, points, stepMs) - resolveDrawingBarIndex(st.startPt, points, stepMs)) * stepW;
        const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
        const dyPx =
          mapPriceToY(st.endPt.price, viewRef.current.manualMin, viewRef.current.manualMax, paneRects.main, logMode) -
          mapPriceToY(st.startPt.price, viewRef.current.manualMin, viewRef.current.manualMax, paneRects.main, logMode);
        if (Math.hypot(dxPx, dyPx) < 6) {
          pendingDrawPtRef.current = st.startPt;
          setPendingDrawPt(st.startPt);
        } else {
          commitTwoPointDrawing(st.tool, st.startPt, st.endPt);
        }
      } else {
        pendingDrawPtRef.current = st.startPt;
        setPendingDrawPt(st.startPt);
      }
      scheduleDraw();
    } else if (md.mode === 'multi_place' && md.multiPlace) {
      const st = md.multiPlace;
      liveMultiPreviewRef.current = null;
      const pts = multiDrawPtsRef.current;
      const activeZoom = clamp(viewRef.current.zoomBars, Math.min(6, points.length), points.length);
      const stepW = points.length > 0 ? plotW / activeZoom : 1;
      const stepMs = estimateBarStepMs(points, timeframe);
      const logMode = viewRef.current.logScale && viewRef.current.manualMin > 0;
      const pxDist = (a: ChartDrawingPoint, b: ChartDrawingPoint) => {
        const dxPx = (resolveDrawingBarIndex(b, points, stepMs) - resolveDrawingBarIndex(a, points, stepMs)) * stepW;
        const dyPx =
          mapPriceToY(b.price, viewRef.current.manualMin, viewRef.current.manualMax, paneRects.main, logMode) -
          mapPriceToY(a.price, viewRef.current.manualMin, viewRef.current.manualMax, paneRects.main, logMode);
        return Math.hypot(dxPx, dyPx);
      };
      if (st.tool === 'zigzag') {
        const lastPt = pts[pts.length - 1];
        if (!st.moved && pts.length >= 2 && lastPt && pxDist(lastPt, st.startPt) < 20) {
          finishZigzagDrawing();
        } else {
          const nextPt = st.moved ? st.currentPt : st.startPt;
          if (!lastPt || pxDist(lastPt, nextPt) >= 4) {
            setMultiDrawPtsSync([...pts, nextPt]);
          }
        }
      } else if (isChannelTool(st.tool)) {
        if (pts.length === 0) {
          if (st.moved && pxDist(st.startPt, st.currentPt) >= 8) {
            setMultiDrawPtsSync([st.startPt, st.currentPt]);
          } else {
            setMultiDrawPtsSync([st.startPt]);
          }
        } else if (pts.length === 1) {
          const pt2 = st.moved ? st.currentPt : st.startPt;
          if (pxDist(pts[0], pt2) >= 6) {
            setMultiDrawPtsSync([pts[0], pt2]);
          }
        } else {
          const pt3 = st.moved ? st.currentPt : st.startPt;
          finishChannelDrawing([pts[0], pts[1], pt3], st.tool);
        }
      }
      scheduleDraw();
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
        const dHit = hitTestDrawingDetail(clientX, clientY);
        const nextSelId = dHit ? dHit.id : null;
        const nextSelPt = dHit && dHit.part === 'handle' ? dHit.pointIdx : null;
        selectedDrawingIdRef.current = nextSelId;
        selectedPointIdxRef.current = nextSelPt;
        setSelectedDrawingId(nextSelId);
        setSelectedPointIdx(nextSelPt);
        scheduleDraw();
      }
    } else if (md.mode === 'drag_drawing') {
      const st = md.dragDrawing;
      commitLiveDrag();
      // Single click on an already-selected line deselects it while preserving the line on the chart
      if (st && !md.moved && st.wasSelected && st.part === 'body') {
        selectedDrawingIdRef.current = null;
        selectedPointIdxRef.current = null;
        setSelectedDrawingId(null);
        setSelectedPointIdx(null);
      }
      scheduleDraw();
    } else if (md.mode === 'brush_draw') {
      commitLiveBrush();
      scheduleDraw();
    }

    mouseDragRef.current.mode = 'none';
    mouseDragRef.current.dragKind = null;
    mouseDragRef.current.create2Pt = undefined;
    mouseDragRef.current.multiPlace = undefined;
    mouseDragRef.current.dragDrawing = undefined;
  };

  handleMouseMoveRef.current = processMouseMove;
  handleMouseUpRef.current = processMouseUp;

  // Keep desktop drags alive even when cursor leaves canvas bounds
  useEffect(() => {
    const onWinMove = (ev: MouseEvent) => {
      if (mouseDragRef.current.mode === 'none') return;
      if (performance.now() - lastTouchTsRef.current < 550) return;
      handleMouseMoveRef.current(ev.clientX, ev.clientY);
    };
    const onWinUp = (ev: MouseEvent) => {
      if (mouseDragRef.current.mode === 'none') return;
      if (performance.now() - lastTouchTsRef.current < 550) return;
      handleMouseUpRef.current(ev.clientX, ev.clientY);
    };
    window.addEventListener('mousemove', onWinMove);
    window.addEventListener('mouseup', onWinUp);
    return () => {
      window.removeEventListener('mousemove', onWinMove);
      window.removeEventListener('mouseup', onWinUp);
    };
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (performance.now() - lastTouchTsRef.current < 550) return;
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

    // Drawing tool active -> freehand brush, 2-pt press-and-drag/tap-tap, or single/multi-pt placement (authoritative synchronous ref)
    const currentTool = activeToolRef.current;
    if (FREEHAND_TOOLS.has(currentTool)) {
      const pt = buildDrawingPointFromClient(e.clientX, e.clientY);
      if (pt) {
        const newId = `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        liveBrushRef.current = {
          id: newId,
          points: [pt],
          origSnapshot: drawingsRef.current,
          moved: false,
        };
        mouseDragRef.current = {
          mode: 'brush_draw',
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
        scheduleDraw();
      }
      return;
    }
    if (isTwoPointTool(currentTool)) {
      const pt = buildDrawingPointFromClient(e.clientX, e.clientY);
      if (pt) {
        const existing = pendingDrawPtRef.current;
        const startPt = existing ?? pt;
        const hadPending = Boolean(existing);
        liveCreateRef.current = {
          tool: currentTool,
          startPt,
          endPt: pt,
          moved: hadPending,
        };
        mouseDragRef.current = {
          mode: 'create_2pt',
          dragKind: null,
          create2Pt: {
            tool: currentTool,
            startPt,
            endPt: pt,
            hadPending,
            moved: false,
          },
          startX: e.clientX,
          startY: e.clientY,
          startPan: viewRef.current.panBars,
          startZoom: viewRef.current.zoomBars,
          startManualMin: viewRef.current.manualMin,
          startManualMax: viewRef.current.manualMax,
          moved: false,
          samples: [],
        };
        scheduleDraw();
      }
      return;
    }
    if (isMultiPointTool(currentTool)) {
      const pt = buildDrawingPointFromClient(e.clientX, e.clientY);
      if (pt) {
        liveMultiPreviewRef.current = pt;
        mouseDragRef.current = {
          mode: 'multi_place',
          dragKind: null,
          multiPlace: {
            tool: currentTool,
            startPt: pt,
            currentPt: pt,
            moved: false,
          },
          startX: e.clientX,
          startY: e.clientY,
          startPan: viewRef.current.panBars,
          startZoom: viewRef.current.zoomBars,
          startManualMin: viewRef.current.manualMin,
          startManualMax: viewRef.current.manualMax,
          moved: false,
          samples: [],
        };
        scheduleDraw();
      }
      return;
    }
    if (currentTool !== 'cursor') {
      placeDrawingPoint(e.clientX, e.clientY);
      return;
    }

    // Direct mouse select + drag for any Trend Line, Zigzag, Channel, or drawing
    {
      const dHit = hitTestDrawingDetail(e.clientX, e.clientY);
      if (dHit && hit.price !== null) {
        const orig = drawingsRef.current.find((d) => d.id === dHit.id);
        if (orig) {
          const stepMs = estimateBarStepMs(points, timeframe);
          const snap = drawingsRef.current;
          const origPtsCopy = orig.points.map((pt) => ({ ...pt }));
          if (
            isChannelTool(orig.tool) &&
            dHit.part === 'handle' &&
            dHit.pointIdx === 2 &&
            origPtsCopy.length === 2
          ) {
            origPtsCopy.push(synthesizeChannelWidthPoint(origPtsCopy[0], origPtsCopy[1], -38));
          }
          const targetPt =
            dHit.part === 'handle' && dHit.pointIdx >= 0 && origPtsCopy[dHit.pointIdx]
              ? origPtsCopy[dHit.pointIdx]
              : origPtsCopy[0];
          const origPointBar = targetPt ? resolveDrawingBarIndex(targetPt, points, stepMs) : hit.exactBarIdx;
          const origPointPrice = targetPt ? targetPt.price : hit.price;
          const scaleX = rect.width > 0 ? containerSize.width / rect.width : 1;
          const scaleY = rect.height > 0 ? effectiveHeight / rect.height : 1;
          const activeZoom = clamp(viewRef.current.zoomBars, Math.min(6, points.length), points.length);
          const startStepW = Math.max(0.001, plotW / activeZoom);
          const wasSelected = selectedDrawingIdRef.current === orig.id;
          selectedDrawingIdRef.current = orig.id;
          selectedPointIdxRef.current = dHit.part === 'handle' ? dHit.pointIdx : null;
          setSelectedDrawingId(orig.id);
          setSelectedPointIdx(dHit.part === 'handle' ? dHit.pointIdx : null);
          mouseDragRef.current = {
            mode: 'drag_drawing',
            dragKind: null,
            dragDrawing: {
              id: orig.id,
              part: dHit.part,
              pointIdx: dHit.pointIdx,
              startStepW,
              scaleX,
              scaleY,
              origPointBar,
              origPointPrice,
              scaleMin: viewRef.current.manualMin,
              scaleMax: viewRef.current.manualMax,
              logMode: viewRef.current.logScale && viewRef.current.manualMin > 0,
              mainPane: { ...paneRects.main },
              stepMs,
              origPoints: origPtsCopy,
              origSnapshot: snap,
              wasSelected,
            },
            startX: e.clientX,
            startY: e.clientY,
            startPan: viewRef.current.panBars,
            startZoom: viewRef.current.zoomBars,
            startManualMin: viewRef.current.manualMin,
            startManualMax: viewRef.current.manualMax,
            moved: false,
            samples: [],
          };
          liveDragRef.current = {
            id: orig.id,
            points: origPtsCopy,
            origSnapshot: snap,
            undoPushed: false,
            moved: false,
          };
          scheduleDraw();
          return;
        }
      }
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
    if (performance.now() - lastTouchTsRef.current < 550) return;
    // Active drags are handled smoothly by the window mousemove listener so moving outside canvas never stalls
    if (mouseDragRef.current.mode !== 'none') return;
    if (points.length === 0) return;
    const hit = hitTestCanvas(e.clientX, e.clientY);
    viewRef.current.hoverIdx = hit.idx;
    viewRef.current.hoverRawBarIdx = hit.rawBarIdx;
    viewRef.current.hoverExactBarIdx = hit.exactBarIdx;
    viewRef.current.hoverY = hit.y;
    if (
      isMultiPointTool(activeToolRef.current) &&
      performance.now() - lastTouchTsRef.current >= 1200
    ) {
      liveMultiPreviewRef.current = buildDrawingPointFromClient(e.clientX, e.clientY);
    }
    scheduleDraw();
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (performance.now() - lastTouchTsRef.current < 550) return;
    processMouseUp(e.clientX, e.clientY);
  };

  const handleMouseLeave = () => {
    // Keep active drags alive on window mousemove/mouseup
    if (mouseDragRef.current.mode !== 'none') return;
    liveMultiPreviewRef.current = null;
    if (!crosshairLocked) {
      viewRef.current.hoverIdx = null;
      viewRef.current.hoverRawBarIdx = null;
      viewRef.current.hoverExactBarIdx = null;
      viewRef.current.hoverY = null;
      scheduleDraw();
    }
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (performance.now() - lastTouchTsRef.current < 550) return;
    if (activeToolRef.current === 'zigzag') {
      if (multiDrawPtsRef.current.length >= 2) {
        finishZigzagDrawing();
      }
      return;
    }
    if (activeToolRef.current !== 'cursor') return;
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
        shellBg: 'bg-[#0A0F1A] text-slate-100 border-[#1E2A40]',
        toolbarBg: 'bg-[#0F1626] border-[#1E2A40]',
        dockBg: 'bg-[#0C1220] border-[#1E2A40]',
        btnIdle: 'text-slate-300 hover:bg-[#1B263B] hover:text-white',
        btnActive: 'bg-[#2962FF] text-white',
        indActive: 'bg-[#1A253B] text-white border-[#334566]',
        indIdle: 'text-slate-400 hover:text-slate-100 border-transparent hover:bg-[#162033]',
        mutedText: 'text-slate-400',
        hudBg: 'bg-[#0A0F1A]/88',
        menuBg: 'bg-[#11192B] border-[#25334D] text-slate-100 shadow-2xl',
        inputBg: 'bg-[#0A0F1A] border-[#2D3E5E] text-white',
      }
    : {
        shellBg: 'bg-[#FAFBFD] text-slate-900 border-slate-200',
        toolbarBg: 'bg-slate-50 border-slate-200',
        dockBg: 'bg-slate-50 border-slate-200',
        btnIdle: 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900',
        btnActive: 'bg-blue-600 text-white',
        indActive: 'bg-white text-blue-700 border-slate-300 shadow-xs',
        indIdle: 'text-slate-600 hover:text-slate-900 border-transparent hover:bg-slate-200/60',
        mutedText: 'text-slate-500',
        hudBg: 'bg-[#FAFBFD]/92',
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
    (showVPVR ? 1 : 0) +
    (showPatterns ? 1 : 0) +
    (showVolume ? 1 : 0) +
    (showRSI ? 1 : 0) +
    (showMACD ? 1 : 0) +
    (showATR ? 1 : 0) +
    (showStoch ? 1 : 0);

  const marketStructure = useMemo(() => {
    if (points.length < 4 || compact) return null;
    const count = Math.max(4, Math.min(points.length, hudState.visibleCount || 60));
    const startIdx = Math.max(0, points.length - count);
    return computeMarketStructure(points, startIdx, points.length - 1);
  }, [points, hudState.visibleCount, compact]);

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
    { id: 'bars', label: t('chartStyleBars') },
    { id: 'line', label: 'Line Chart' },
    { id: 'area', label: 'Area Chart' },
    { id: 'baseline', label: 'Baseline' },
    { id: 'heikin', label: t('chartStyleHeikin') },
  ];

  const drawingToolButtons: Array<{
    id: DrawingToolType;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'cursor', label: t('toolCursor'), icon: <MousePointer2 className="w-4 h-4" /> },
    { id: 'pricemarker', label: 'Price Marker (+)', icon: <Plus className="w-4 h-4" /> },
    { id: 'trendline', label: t('toolTrendline'), icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'zigzag', label: 'Zigzag Trend Line', icon: <Activity className="w-4 h-4" /> },
    { id: 'hline', label: t('toolHLine'), icon: <Minus className="w-4 h-4" /> },
    { id: 'hray', label: 'Horizontal Ray', icon: <ChevronsRight className="w-4 h-4" /> },
    { id: 'vline', label: 'Vertical Line', icon: <MoveVertical className="w-4 h-4" /> },
    { id: 'crossline', label: 'Cross Line', icon: <Crosshair className="w-4 h-4" /> },
    { id: 'ray', label: t('toolRay'), icon: <ChevronsRight className="w-4 h-4 -rotate-45" /> },
    { id: 'extline', label: 'Extended Line', icon: <MoveHorizontal className="w-4 h-4" /> },
    { id: 'infoline', label: 'Info Line', icon: <Info className="w-4 h-4" /> },
    { id: 'trendangle', label: 'Trend Angle', icon: <Compass className="w-4 h-4" /> },
    { id: 'channel', label: 'Parallel Channel', icon: <GitFork className="w-4 h-4" /> },
    { id: 'trendchannel', label: 'Trend Channel (3-pt)', icon: <GitFork className="w-4 h-4 rotate-180" /> },
    { id: 'regchannel', label: 'Regression Trend (±2σ)', icon: <Activity className="w-4 h-4 text-cyan-400" /> },
    { id: 'flatchannel', label: 'Flat Top/Bottom Channel', icon: <MoveHorizontal className="w-4 h-4 text-emerald-400" /> },
    { id: 'disjointchannel', label: 'Disjoint Channel', icon: <GitBranch className="w-4 h-4 text-amber-400" /> },
    { id: 'pitchfork', label: 'Andrews Pitchfork', icon: <GitFork className="w-4 h-4 text-violet-400" /> },
    { id: 'fib', label: t('toolFib'), icon: <Percent className="w-4 h-4" /> },
    { id: 'fibext', label: 'Fib Extension', icon: <Layers className="w-4 h-4" /> },
    { id: 'fibchannel', label: 'Fib Channel', icon: <Layers className="w-4 h-4 text-amber-400" /> },
    { id: 'fibtimezone', label: 'Fib Time Zone', icon: <Clock className="w-4 h-4 text-amber-400" /> },
    { id: 'gannfan', label: 'Gann Fan', icon: <Compass className="w-4 h-4 text-rose-400" /> },
    { id: 'avwap', label: 'Anchored VWAP', icon: <Anchor className="w-4 h-4 text-sky-400" /> },
    { id: 'xabcd', label: 'Harmonic XABCD (5-pt)', icon: <Waves className="w-4 h-4 text-fuchsia-400" /> },
    { id: 'headshoulders', label: 'Head & Shoulders (5-pt)', icon: <Activity className="w-4 h-4 text-rose-400" /> },
    { id: 'elliott', label: 'Elliott Wave (6-pt)', icon: <Waves className="w-4 h-4 text-emerald-400" /> },
    { id: 'rect', label: t('toolRect'), icon: <Square className="w-4 h-4" /> },
    { id: 'circle', label: 'Circle / Ellipse', icon: <Circle className="w-4 h-4" /> },
    { id: 'brush', label: 'Brush Draw', icon: <Paintbrush className="w-4 h-4" /> },
    { id: 'highlighter', label: 'Highlighter', icon: <Highlighter className="w-4 h-4 text-yellow-400" /> },
    { id: 'arrow', label: 'Arrow', icon: <ArrowUpRight className="w-4 h-4" /> },
    { id: 'text', label: 'Text Label', icon: <Type className="w-4 h-4" /> },
    { id: 'callout', label: 'Callout Note', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'measure', label: 'Price Range', icon: <Ruler className="w-4 h-4" /> },
    { id: 'daterange', label: 'Date Range', icon: <Clock className="w-4 h-4" /> },
    { id: 'longpos', label: 'Long Position Tool', icon: <TrendingUp className="w-4 h-4 text-[#089981]" /> },
    { id: 'shortpos', label: 'Short Position Tool', icon: <TrendingUp className="w-4 h-4 text-[#F23645] rotate-90" /> },
  ];

  const terminalBody = (
    <div
      ref={rootRef}
      className={`${
        isFullscreen
          ? 'fixed inset-0 z-[100] w-screen h-[100dvh] overflow-hidden overscroll-none flex flex-col rounded-none border-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]'
          : 'rounded-2xl border overflow-hidden'
      } ${palette.shellBg} transition-colors`}
    >
      {/* Top Terminal Header: Ultra-compact pinned bar in True Fullscreen; rich header in normal mode */}
      {isFullscreen ? (
        <div
          className={`px-2 sm:px-3 h-11 shrink-0 border-b flex items-center justify-between gap-2 ${palette.toolbarBg}`}
        >
          {/* Left: Pinned Back/Exit + Symbol + Live Price + % (never wraps or pushes Exit off screen) */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              title={t('exitFullScreen')}
              aria-label={t('exitFullScreen')}
              className={`min-w-[34px] min-h-[34px] rounded-lg inline-flex items-center justify-center shrink-0 transition-colors ${palette.btnIdle}`}
            >
              <Minimize2 className="w-4 h-4" />
            </button>
            <div className="flex items-baseline gap-1.5 min-w-0 overflow-hidden" dir="ltr">
              <span className="text-sm font-extrabold tracking-tight shrink-0">{symbol}</span>
              <span className={`text-[10px] font-bold shrink-0 ${palette.mutedText}`}>{timeframe}</span>
              {typeof headerPrice === 'number' && headerPrice > 0 && (
                <>
                  <span className="text-sm font-extrabold font-mono tabular-nums truncate">
                    {formatVal(headerPrice)}
                  </span>
                  <span
                    className={`text-[11px] font-bold font-mono tabular-nums shrink-0 ${
                      headerIsUp ? 'text-[#089981]' : 'text-[#F23645]'
                    }`}
                  >
                    {formatSignedPercent(headerPct)}
                  </span>
                </>
              )}
            </div>
            <span
              className="hidden md:inline-flex font-mono tabular-nums px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 font-bold text-[10px] shrink-0"
              dir="ltr"
              title="Time left until current candle closes"
            >
              <ChartLiveCountdown marketId={marketId} timeframe={timeframe} />
            </span>
          </div>

          {/* Right: Pinned non-scrolling critical controls — ALWAYS visible on every phone */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setShowMobileTools((v) => !v)}
              title={t('toolsBtn')}
              aria-label={t('toolsBtn')}
              className={`min-w-[34px] min-h-[34px] px-2 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 shrink-0 transition-colors ${
                showMobileTools ? palette.btnActive + ' border-transparent' : palette.indIdle
              }`}
            >
              <PencilRuler className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('toolsBtn')}</span>
            </button>

            <button
              type="button"
              onClick={togglePriceMarkerTool}
              title={priceMarkerMode || activeTool === 'pricemarker' ? 'Cancel price marker (+)' : 'Mark price (+)'}
              aria-label={priceMarkerMode || activeTool === 'pricemarker' ? 'Cancel price marker' : 'Mark price'}
              aria-pressed={priceMarkerMode || activeTool === 'pricemarker'}
              className={`min-w-[34px] min-h-[34px] px-2 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 shrink-0 transition-colors ${
                priceMarkerMode || activeTool === 'pricemarker'
                  ? 'bg-[#F59E0B] text-slate-950 border-transparent'
                  : palette.indIdle
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (draftOrder.active) {
                  setDraftOrder((prev) => ({ ...prev, active: false }));
                } else {
                  openDraftTradeAtPrice(headerPrice);
                }
              }}
              title={t('chartTradeBtn')}
              aria-label={t('chartTradeBtn')}
              className={`min-w-[34px] min-h-[34px] px-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1 shrink-0 transition-colors ${
                draftOrder.active
                  ? 'bg-[#2962FF] text-white'
                  : 'border border-blue-500/40 text-blue-400 hover:bg-blue-500/15'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('chartTradeBtn')}</span>
            </button>

            <button
              type="button"
              onClick={() => void toggleLandscapeRotation()}
              title={isLandscapeLocked ? 'Rotate Back to Portrait' : 'Rotate Chart to Landscape'}
              aria-label={isLandscapeLocked ? 'Rotate Back to Portrait' : 'Rotate Chart to Landscape'}
              aria-pressed={isLandscapeLocked}
              className={`min-w-[34px] min-h-[34px] px-2 rounded-lg inline-flex items-center justify-center gap-1 shrink-0 text-xs font-bold whitespace-nowrap transition-colors ${
                isLandscapeLocked ? palette.btnActive : palette.btnIdle
              }`}
            >
              {isLandscapeLocked ? (
                <RotateCcw className="w-4 h-4" />
              ) : (
                <RotateCw className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">{isLandscapeLocked ? 'Portrait' : 'Rotate'}</span>
            </button>

            <button
              type="button"
              onClick={() => void loadChart(false)}
              disabled={loading}
              title={t('refresh')}
              aria-label={t('refresh')}
              className={`hidden sm:flex min-w-[34px] min-h-[34px] rounded-lg items-center justify-center shrink-0 transition-colors ${palette.btnIdle}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {onBuy && onSell && !draftOrder.active && (
              <div className="hidden sm:flex items-center gap-1 ms-1">
                <button
                  type="button"
                  onClick={() => onSell()}
                  className="min-h-[32px] px-3 rounded-lg bg-[#F23645] hover:bg-[#d82a39] text-white text-xs font-bold whitespace-nowrap"
                >
                  {t('demoSell')}
                </button>
                <button
                  type="button"
                  onClick={() => onBuy()}
                  className="min-h-[32px] px-3 rounded-lg bg-[#089981] hover:bg-[#07826d] text-white text-xs font-bold whitespace-nowrap"
                >
                  {t('demoBuy')}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              title={t('exitFullScreen')}
              aria-label={t('exitFullScreen')}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#F23645]/15 hover:bg-[#F23645]/25 text-[#F23645] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t('exitFullScreen')}</span>
            </button>
          </div>
        </div>
      ) : (
      <div
        className={`px-2.5 sm:px-4 py-2 flex-wrap border-b flex items-center justify-between gap-2 ${palette.toolbarBg}`}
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
              <ChartLiveExchangeClock marketId={marketId} />
            </span>
            <span
              className="font-mono tabular-nums px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 font-bold text-[10px]"
              dir="ltr"
              title="Time left until current candle closes"
            >
              <ChartLiveCountdown marketId={marketId} timeframe={timeframe} />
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
            <div className="hidden md:flex items-center gap-1 me-1">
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
            onClick={handleScreenshot}
            title="Save Chart Screenshot (PNG)"
            aria-label="Save Chart Screenshot"
            className={`min-w-[34px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${palette.btnIdle}`}
          >
            <Camera className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleSaveLayout}
            title="Save Chart Layout"
            aria-label="Save Chart Layout"
            className={`min-w-[34px] min-h-[36px] rounded-lg flex items-center justify-center transition-colors ${palette.btnIdle}`}
          >
            <Bookmark className="w-4 h-4" />
          </button>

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

          <button
            type="button"
            onClick={() => void toggleLandscapeRotation()}
            title={isLandscapeLocked ? 'Rotate Back to Portrait' : 'Rotate Chart to Landscape'}
            aria-label={isLandscapeLocked ? 'Rotate Back to Portrait' : 'Rotate Chart to Landscape'}
            aria-pressed={isLandscapeLocked}
            className={`min-w-[36px] min-h-[36px] px-2 rounded-lg inline-flex items-center justify-center gap-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              isLandscapeLocked ? palette.btnActive : palette.btnIdle
            }`}
          >
            {isLandscapeLocked ? (
              <RotateCcw className="w-4 h-4" />
            ) : (
              <RotateCw className="w-4 h-4" />
            )}
            <span className="hidden lg:inline">{isLandscapeLocked ? 'Portrait' : 'Rotate'}</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title={t('fullScreen')}
            aria-label={t('fullScreen')}
            className="min-h-[36px] min-w-[36px] px-2.5 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 bg-[#2962FF] hover:bg-[#1E4FDB] text-white"
          >
            <Maximize2 className="w-4 h-4" />
            <span className="hidden sm:inline">{t('fullScreen')}</span>
          </button>
        </div>
      </div>
      )}

      {/* Explicit Stale / Delayed Timestamp Strip (hidden in fullscreen for max candle space) */}
      {!isFullscreen && chartData && freshness.isOld && effectiveUpdatedAt && (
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

      {/* Signature Objective OHLC Market Structure Strip (hidden in compact & fullscreen for max candle space) */}
      {!isFullscreen && !compact && marketStructure && (
        <div
          className={`px-3 sm:px-4 py-1 border-b text-[10.5px] font-mono tabular-nums flex items-center justify-between gap-3 overflow-x-auto no-scrollbar ${
            darkTerminal
              ? 'bg-[#0C1322] border-[#1E2A40] text-slate-300'
              : 'bg-slate-50/90 border-slate-200 text-slate-700'
          }`}
          dir="ltr"
        >
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <span className="inline-flex items-center gap-1.5 font-sans font-semibold">
              <span className={palette.mutedText}>Structure:</span>
              <span
                className={
                  marketStructure.trend === 'Uptrend'
                    ? 'text-[#089981] font-bold'
                    : marketStructure.trend === 'Downtrend'
                      ? 'text-[#F23645] font-bold'
                      : 'text-amber-500 font-bold'
                }
              >
                {marketStructure.trend}
              </span>
            </span>
            <span className={palette.mutedText}>·</span>
            <span>
              <span className={palette.mutedText}>Move </span>
              <span
                className={
                  marketStructure.changePct >= 0
                    ? 'text-[#089981] font-bold'
                    : 'text-[#F23645] font-bold'
                }
              >
                {marketStructure.changePct >= 0 ? '+' : ''}
                {marketStructure.changePct.toFixed(2)}%
              </span>
            </span>
            <span className={palette.mutedText}>·</span>
            <span>
              <span className={palette.mutedText}>Range </span>
              <span className="font-bold">{marketStructure.rangePct.toFixed(2)}%</span>
            </span>
            <span className="hidden sm:inline text-slate-500">·</span>
            <span className="hidden sm:inline">
              <span className={palette.mutedText}>Avg Bar </span>
              <span className="font-bold">{marketStructure.avgBarRangePct.toFixed(2)}%</span>
            </span>
          </div>

          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <span className="text-[#089981] font-bold">{marketStructure.bullCount}G</span>
            <div className="w-16 h-1.5 rounded-full bg-slate-600/40 overflow-hidden flex">
              <div
                className="h-full bg-[#089981]"
                style={{
                  width: `${(marketStructure.bullCount / Math.max(1, marketStructure.totalBars)) * 100}%`,
                }}
              />
              <div
                className="h-full bg-[#F23645]"
                style={{
                  width: `${(marketStructure.bearCount / Math.max(1, marketStructure.totalBars)) * 100}%`,
                }}
              />
            </div>
            <span className="text-[#F23645] font-bold">{marketStructure.bearCount}R</span>
          </div>
        </div>
      )}

      {/* Toolbar Row 2: Shown at top in normal view; moved to slim TradingView-style bottom bar in True Fullscreen */}
      <div className={`relative z-40 shrink-0 ${isFullscreen ? 'order-last' : ''}`}>
        <div
          className={`px-2 sm:px-3 ${
            isFullscreen ? 'h-11 py-0 flex-nowrap border-t' : 'py-1.5 flex-wrap border-b'
          } flex items-center justify-between gap-1.5 ${palette.toolbarBg}`}
        >
          {/* Scrollable Timeframes */}
          <div
            className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1 min-w-0"
            dir="ltr"
          >
            {timeframes.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`min-h-[32px] px-2 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf ? palette.btnActive : palette.btnIdle
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Right Toolbar Controls (pinned non-scrolling in fullscreen so fx / Style / Tools never clip!) */}
          <div
            className={`flex items-center gap-1 ${
              isFullscreen ? 'shrink-0 ps-1 border-s border-slate-500/25' : 'overflow-x-auto no-scrollbar max-w-full'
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

          {/* Drawing Tools Sidebar Toggle (already pinned in top bar during fullscreen) */}
          {!isFullscreen && (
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
          )}

          {/* Quick Indicator & Pane Shortcuts (hidden on narrow mobile fullscreen so timeframes stay roomy; always inside fx menu) */}
          <button
            type="button"
            onClick={() => setShowMA((v) => !v)}
            className={`${isFullscreen ? 'hidden md:inline-flex' : 'inline-flex'} min-h-[30px] px-2 rounded-md border text-[11px] font-bold items-center transition-colors whitespace-nowrap shrink-0 ${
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
            className={`${isFullscreen ? 'hidden md:inline-flex' : 'inline-flex'} min-h-[30px] px-2 rounded-md border text-[11px] font-bold items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              showRSI ? palette.indActive : palette.indIdle
            }`}
          >
            <Activity className="w-3 h-3" />
            RSI
          </button>
          <button
            type="button"
            onClick={() => setShowMACD((v) => !v)}
            className={`${isFullscreen ? 'hidden md:inline-flex' : 'inline-flex'} min-h-[30px] px-2 rounded-md border text-[11px] font-bold items-center transition-colors whitespace-nowrap shrink-0 ${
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

          {/* Explicit Price Marker (+) Toggle */}
          <button
            type="button"
            onClick={togglePriceMarkerTool}
            title={priceMarkerMode || activeTool === 'pricemarker' ? 'Cancel price marker (+)' : 'Mark price (+)'}
            aria-label={priceMarkerMode || activeTool === 'pricemarker' ? 'Cancel price marker' : 'Mark price'}
            aria-pressed={priceMarkerMode || activeTool === 'pricemarker'}
            className={`min-h-[32px] px-2 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
              priceMarkerMode || activeTool === 'pricemarker'
                ? 'bg-[#F59E0B] text-slate-950 border-transparent'
                : palette.indIdle
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Mark</span>
          </button>

          {/* Zoom Controls (pinch zoom works everywhere; buttons stay on sm+ in fullscreen) */}
          <div className={`${isFullscreen ? 'hidden sm:flex' : 'flex'} items-center gap-0.5 p-0.5 rounded-lg border shrink-0 ${darkTerminal ? 'border-[#2A2E39] bg-[#131722]' : 'border-slate-200 bg-white'}`}>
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

        {/* Chart Style Dropdown Menu (opens upward in fullscreen, downward in normal mode) */}
        {showStyleMenu && (
          <div
            className={`absolute right-2 sm:right-24 ${
              isFullscreen ? 'bottom-full mb-1.5' : 'top-full mt-1'
            } z-50 w-44 max-h-[min(65dvh,320px)] overflow-y-auto rounded-xl border p-1.5 space-y-0.5 shadow-2xl ${palette.menuBg}`}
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

        {/* Technical Indicators Popover Menu (opens upward in fullscreen, downward in normal mode) */}
        {showIndicatorsMenu && (
          <div
            className={`absolute right-2 sm:right-3 ${
              isFullscreen ? 'bottom-full mb-1.5' : 'top-full mt-1'
            } z-50 w-64 max-w-[calc(100vw-1rem)] max-h-[min(70dvh,420px)] overflow-y-auto rounded-xl border p-2.5 space-y-2 shadow-2xl ${palette.menuBg}`}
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
            {/* 1-Tap Pro Indicator Presets */}
            <div className="grid grid-cols-4 gap-1 pb-1.5 border-b border-slate-700/30">
              {[
                {
                  label: 'Clean',
                  apply: () => {
                    setShowMA(false);
                    setShowEMA(false);
                    setShowBB(false);
                    setShowVWAP(false);
                    setShowSupertrend(false);
                    setShowAutoSR(false);
                    setShowVPVR(false);
                    setShowPatterns(false);
                    setShowVolume(true);
                    setShowRSI(false);
                    setShowMACD(false);
                    setShowATR(false);
                    setShowStoch(false);
                  },
                },
                {
                  label: 'Scalp',
                  apply: () => {
                    setShowMA(false);
                    setShowEMA(true);
                    setShowBB(false);
                    setShowVWAP(true);
                    setShowSupertrend(false);
                    setShowAutoSR(false);
                    setShowVPVR(true);
                    setShowPatterns(true);
                    setShowVolume(true);
                    setShowRSI(false);
                    setShowMACD(false);
                    setShowATR(false);
                    setShowStoch(false);
                  },
                },
                {
                  label: 'Swing',
                  apply: () => {
                    setShowMA(true);
                    setShowEMA(false);
                    setShowBB(true);
                    setShowVWAP(false);
                    setShowSupertrend(false);
                    setShowAutoSR(true);
                    setShowVPVR(true);
                    setShowPatterns(true);
                    setShowVolume(true);
                    setShowRSI(true);
                    setShowMACD(false);
                    setShowATR(false);
                    setShowStoch(false);
                  },
                },
                {
                  label: 'Trend',
                  apply: () => {
                    setShowMA(false);
                    setShowEMA(true);
                    setShowBB(false);
                    setShowVWAP(false);
                    setShowSupertrend(true);
                    setShowAutoSR(true);
                    setShowVPVR(true);
                    setShowPatterns(false);
                    setShowVolume(true);
                    setShowRSI(false);
                    setShowMACD(true);
                    setShowATR(false);
                    setShowStoch(false);
                  },
                },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={preset.apply}
                  className={`py-1 rounded-md text-[10.5px] font-bold border border-blue-500/30 text-blue-400 hover:bg-blue-500/15 transition-colors`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-1">
              {[
                { key: 'vpvr', label: 'Volume Profile (VPVR + POC)', active: showVPVR, toggle: () => setShowVPVR((v) => !v), dot: '#F59E0B' },
                { key: 'pat', label: 'Candle Patterns (OHLC)', active: showPatterns, toggle: () => setShowPatterns((v) => !v), dot: '#14B8A6' },
                { key: 'ma', label: `SMA (${indicatorConfig.smaFast}/${indicatorConfig.smaSlow})`, active: showMA, toggle: () => setShowMA((v) => !v), dot: MA20_COLOR },
                { key: 'ema', label: `EMA (${indicatorConfig.emaFast}/${indicatorConfig.emaSlow})`, active: showEMA, toggle: () => setShowEMA((v) => !v), dot: EMA9_COLOR },
                { key: 'bb', label: `Bollinger (${indicatorConfig.bbPeriod}, ${indicatorConfig.bbMult})`, active: showBB, toggle: () => setShowBB((v) => !v), dot: BB_COLOR },
                { key: 'vwap', label: t('vwapLabel'), active: showVWAP, toggle: () => setShowVWAP((v) => !v), dot: VWAP_COLOR },
                { key: 'st', label: `Supertrend (${indicatorConfig.stPeriod}, ${indicatorConfig.stMult})`, active: showSupertrend, toggle: () => setShowSupertrend((v) => !v), dot: BULL_COLOR },
                { key: 'sr', label: 'Auto Support / Resistance (S/R)', active: showAutoSR, toggle: () => setShowAutoSR((v) => !v), dot: '#10B981' },
                { key: 'vol', label: t('volumeLabel'), active: showVolume, toggle: () => setShowVolume((v) => !v), dot: '#64748B' },
                { key: 'rsi', label: `RSI (${indicatorConfig.rsiPeriod})`, active: showRSI, toggle: () => setShowRSI((v) => !v), dot: RSI_COLOR },
                { key: 'macd', label: `MACD (${indicatorConfig.macdFast},${indicatorConfig.macdSlow},${indicatorConfig.macdSignal})`, active: showMACD, toggle: () => setShowMACD((v) => !v), dot: MACD_LINE_COLOR },
                { key: 'atr', label: `ATR (${indicatorConfig.atrPeriod})`, active: showATR, toggle: () => setShowATR((v) => !v), dot: ATR_COLOR },
                { key: 'stoch', label: `Stochastic (${indicatorConfig.stochK},${indicatorConfig.stochD})`, active: showStoch, toggle: () => setShowStoch((v) => !v), dot: STOCH_K_COLOR },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={item.toggle}
                  className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-between transition-colors ${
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

            {/* Configurable Indicator Periods */}
            <div className="pt-1.5 border-t border-slate-700/30 space-y-1.5">
              <button
                type="button"
                onClick={() => setShowIndConfig((v) => !v)}
                className={`w-full px-2 py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-between ${palette.btnIdle}`}
              >
                <span>Configure Indicator Periods</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showIndConfig ? 'rotate-180' : ''}`} />
              </button>
              {showIndConfig && (
                <div className="grid grid-cols-2 gap-1.5 px-1 text-[10px]">
                  {(
                    [
                      ['smaFast', 'SMA Fast'],
                      ['smaSlow', 'SMA Slow'],
                      ['emaFast', 'EMA Fast'],
                      ['emaSlow', 'EMA Slow'],
                      ['rsiPeriod', 'RSI'],
                      ['bbPeriod', 'BB Len'],
                      ['atrPeriod', 'ATR'],
                      ['stochK', 'Stoch K'],
                    ] as Array<[keyof IndicatorConfig, string]>
                  ).map(([field, lbl]) => (
                    <label key={field} className="flex flex-col gap-0.5">
                      <span className={palette.mutedText}>{lbl}</span>
                      <input
                        type="number"
                        min={2}
                        max={200}
                        value={indicatorConfig[field]}
                        onChange={(e) => {
                          const v = Math.max(2, Math.min(200, Math.round(Number(e.target.value) || 2)));
                          setIndicatorConfig((prev) => ({ ...prev, [field]: v }));
                        }}
                        className="w-full px-1.5 py-1 rounded border border-slate-500/40 bg-transparent font-mono text-[11px]"
                      />
                    </label>
                  ))}
                  <button
                    type="button"
                    onClick={() => setIndicatorConfig(DEFAULT_INDICATOR_CONFIG)}
                    className="col-span-2 py-1 rounded bg-slate-500/20 hover:bg-slate-500/30 font-semibold"
                  >
                    Reset Default Periods
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main Chart Body: Left Vertical Tool Dock + Center Plot + Optional Chart Trade Ticket */}
      <div className={`flex ${isFullscreen ? 'flex-1 min-h-0' : ''} relative`}>
        {/* Left Vertical Drawing Dock (Docked in normal view; Floating glass overlay in True Fullscreen) */}
        {!isFullscreen && showMobileTools && (
          <div
            className={`w-11 sm:w-12 border-e py-1.5 px-1 flex flex-col items-center gap-1 overflow-y-auto no-scrollbar shrink-0 ${palette.dockBg}`}
          >
            {drawingToolButtons.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  selectDrawingTool(tool.id);
                  setShowStyleMenu(false);
                  setShowIndicatorsMenu(false);
                }}
                title={tool.label}
                aria-label={tool.label}
                className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                  activeTool === tool.id || (tool.id === 'pricemarker' && priceMarkerMode)
                    ? palette.btnActive
                    : palette.btnIdle
                }`}
              >
                {tool.icon}
              </button>
            ))}

            <div className="w-6 border-t border-slate-500/30 my-0.5" />

            <button
              type="button"
              onClick={() => setShowObjectTree((v) => !v)}
              title="Object Tree (Layers)"
              aria-label="Object Tree"
              className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 relative ${
                showObjectTree ? palette.btnActive : palette.btnIdle
              }`}
            >
              <Layers className="w-4 h-4" />
              {drawings.length > 0 && (
                <span className="absolute -top-0.5 -end-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-blue-600 text-[8.5px] font-bold text-white flex items-center justify-center">
                  {drawings.length}
                </span>
              )}
            </button>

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
              onClick={handleUndoDrawing}
              disabled={undoStack.length === 0}
              title="Undo drawing"
              aria-label="Undo drawing"
              className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 ${palette.btnIdle}`}
            >
              <Undo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleRedoDrawing}
              disabled={redoStack.length === 0}
              title="Redo drawing"
              aria-label="Redo drawing"
              className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 ${palette.btnIdle}`}
            >
              <Redo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={triggerClearAllDrawings}
              disabled={drawings.length === 0}
              title={confirmClearDrawings ? 'Tap again to clear all drawings' : t('toolClearDrawings')}
              aria-label={confirmClearDrawings ? 'Confirm clear all drawings' : t('toolClearDrawings')}
              className={`w-9 h-9 rounded-lg flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 ${
                confirmClearDrawings
                  ? 'bg-[#F23645] text-white animate-pulse'
                  : 'text-[#F23645] hover:bg-[#F23645]/15'
              }`}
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
          className={`relative flex-1 min-w-0 ${isFullscreen ? 'h-full w-full' : ''}`}
          style={isFullscreen ? undefined : { height: effectiveHeight }}
          dir="ltr"
        >
          {/* TRUE FULLSCREEN FLOATING DRAWING TOOLBAR (overlays canvas edge-to-edge without squeezing width) */}
          {isFullscreen && showMobileTools && (
            <div
              className={`absolute left-2 top-11 z-20 rounded-xl border p-1 flex flex-col items-center gap-0.5 max-h-[calc(100%-64px)] overflow-y-auto no-scrollbar shadow-xl backdrop-blur-md ${
                darkTerminal
                  ? 'bg-[#131722]/85 border-[#2A2E39]'
                  : 'bg-white/90 border-slate-200'
              }`}
            >
              {drawingToolButtons.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    selectDrawingTool(tool.id);
                    setShowStyleMenu(false);
                    setShowIndicatorsMenu(false);
                  }}
                  title={tool.label}
                  aria-label={tool.label}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                    activeTool === tool.id || (tool.id === 'pricemarker' && priceMarkerMode)
                      ? palette.btnActive
                      : palette.btnIdle
                  }`}
                >
                  {tool.icon}
                </button>
              ))}
              <div className="w-5 border-t border-slate-500/30 my-0.5" />
              <button
                type="button"
                onClick={() => setMagnetEnabled((v) => !v)}
                title={t('toolMagnet')}
                aria-label={t('toolMagnet')}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 ${
                  magnetEnabled ? palette.indActive + ' border' : palette.btnIdle
                }`}
              >
                <Magnet className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleUndoDrawing}
                disabled={undoStack.length === 0}
                title="Undo drawing"
                aria-label="Undo drawing"
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 ${palette.btnIdle}`}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedoDrawing}
                disabled={redoStack.length === 0}
                title="Redo drawing"
                aria-label="Redo drawing"
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 ${palette.btnIdle}`}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={triggerClearAllDrawings}
                disabled={drawings.length === 0}
                title={confirmClearDrawings ? 'Tap again to clear all drawings' : t('toolClearDrawings')}
                aria-label={confirmClearDrawings ? 'Confirm clear all drawings' : t('toolClearDrawings')}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 ${
                  confirmClearDrawings
                    ? 'bg-[#F23645] text-white animate-pulse'
                    : 'text-[#F23645] hover:bg-[#F23645]/15'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* TradingView-style Object Tree / Layer Manager */}
          {showObjectTree && (
            <DrawingObjectTree
              drawings={drawings}
              selectedId={selectedDrawingId}
              darkTerminal={darkTerminal}
              onSelect={(id) => {
                setSelectedDrawingId(id);
                selectedDrawingIdRef.current = id;
                setSelectedPointIdx(null);
                scheduleDraw();
              }}
              onToggleHide={(id) =>
                applyDrawingsMutation((prev) =>
                  prev.map((d) => (d.id === id ? { ...d, hidden: !d.hidden } : d))
                )
              }
              onToggleLock={(id) =>
                applyDrawingsMutation((prev) =>
                  prev.map((d) => (d.id === id ? { ...d, locked: !d.locked } : d))
                )
              }
              onToggleAlert={(id) =>
                applyDrawingsMutation((prev) =>
                  prev.map((d) => (d.id === id ? { ...d, alertOnCross: !d.alertOnCross } : d))
                )
              }
              onDelete={(id) => {
                applyDrawingsMutation((prev) => prev.filter((d) => d.id !== id));
                if (selectedDrawingId === id) {
                  setSelectedDrawingId(null);
                  setSelectedPointIdx(null);
                }
              }}
              onClose={() => setShowObjectTree(false)}
            />
          )}

          {/* Floating Drawing Edit Bar (Color, Thickness, Point Delete, Duplicate, Delete, Done) when any drawing is selected */}
          {selectedDrawingId && (() => {
            const selDr = drawings.find((d) => d.id === selectedDrawingId);
            if (!selDr) return null;
            const swatches = ['#38BDF8', '#2962FF', '#F59E0B', '#089981', '#F23645', '#A855F7', '#EC4899', '#FFFFFF'];
            const widths = [1, 2, 3, 4];
            const activeStroke = clampStrokeWidth(selDr.strokeWidth);
            const canDeletePoint = selDr.tool === 'zigzag' && selDr.points.length > 2;
            const targetPointIdx =
              selectedPointIdx !== null && selectedPointIdx >= 0 && selectedPointIdx < selDr.points.length
                ? selectedPointIdx
                : selDr.points.length - 1;
            return (
              <div
                className={`absolute bottom-8 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100%-16px)] overflow-x-auto no-scrollbar px-2.5 py-1.5 rounded-xl border shadow-xl backdrop-blur-md flex items-center gap-1.5 ${
                  darkTerminal
                    ? 'bg-[#1E222D]/95 border-[#363C4E] text-slate-100'
                    : 'bg-white/95 border-slate-200 text-slate-900'
                }`}
              >
                <span className="text-[10px] font-bold uppercase opacity-80 hidden sm:inline me-0.5 shrink-0">
                  {selDr.tool === 'pricemarker'
                    ? 'mark · drag dot'
                    : isChannelTool(selDr.tool)
                      ? 'channel · drag band / blue dot for width'
                      : `${selDr.tool} · drag line / dots`}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {swatches.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Color ${hex}`}
                      onClick={() => {
                        setDefaultDrawColor(hex);
                        applyDrawingsMutation((prev) =>
                          prev.map((d) => (d.id === selDr.id ? { ...d, color: hex } : d))
                        );
                      }}
                      className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full border-2 transition-transform hover:scale-110 shrink-0 ${
                        selDr.color.toLowerCase() === hex.toLowerCase()
                          ? 'border-blue-500 scale-110'
                          : 'border-slate-500/40'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <div className="h-4 w-px bg-slate-500/30 mx-0.5 shrink-0" />
                <div className="flex items-center gap-0.5 shrink-0">
                  {widths.map((w) => (
                    <button
                      key={w}
                      type="button"
                      title={`${w}px thickness`}
                      aria-label={`${w}px thickness`}
                      onClick={() => {
                        setDefaultStrokeWidth(w);
                        applyDrawingsMutation((prev) =>
                          prev.map((d) => (d.id === selDr.id ? { ...d, strokeWidth: w } : d))
                        );
                      }}
                      className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors shrink-0 ${
                        activeStroke === w ? 'bg-[#2962FF] text-white' : 'hover:bg-slate-500/20'
                      }`}
                    >
                      <span
                        className="block rounded-full bg-current"
                        style={{ width: 12, height: w }}
                      />
                    </button>
                  ))}
                </div>
                <div className="h-4 w-px bg-slate-500/30 mx-0.5 shrink-0" />
                {canDeletePoint && (
                  <button
                    type="button"
                    title={`Delete point #${targetPointIdx + 1}`}
                    aria-label={`Delete point ${targetPointIdx + 1}`}
                    onClick={() => {
                      const updated = removeDrawingPointAt(selDr, targetPointIdx, 2);
                      if (!updated) {
                        applyDrawingsMutation((prev) => prev.filter((d) => d.id !== selDr.id));
                        setSelectedDrawingId(null);
                        setSelectedPointIdx(null);
                      } else {
                        applyDrawingsMutation((prev) =>
                          prev.map((d) => (d.id === selDr.id ? updated : d))
                        );
                        setSelectedPointIdx(Math.min(targetPointIdx, updated.points.length - 1));
                      }
                    }}
                    className="px-1.5 h-6 rounded-md text-[10px] font-bold bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 shrink-0 whitespace-nowrap"
                  >
                    Del Pt #{targetPointIdx + 1}
                  </button>
                )}
                <div className="h-4 w-px bg-slate-500/30 mx-0.5 shrink-0" />
                {/* Line Style: Solid / Dashed / Dotted */}
                <div className="flex items-center gap-0.5 shrink-0">
                  {(['solid', 'dashed', 'dotted'] as DrawingLineStyle[]).map((ls) => (
                    <button
                      key={ls}
                      type="button"
                      title={`Line style: ${ls}`}
                      onClick={() =>
                        applyDrawingsMutation((prev) =>
                          prev.map((d) => (d.id === selDr.id ? { ...d, lineStyle: ls } : d))
                        )
                      }
                      className={`px-1.5 h-6 rounded-md text-[9.5px] font-bold shrink-0 ${
                        (selDr.lineStyle || 'solid') === ls
                          ? 'bg-[#2962FF] text-white'
                          : 'hover:bg-slate-500/20'
                      }`}
                    >
                      {ls === 'solid' ? '—' : ls === 'dashed' ? '- -' : '···'}
                    </button>
                  ))}
                </div>
                {BREAKOUT_ALERT_TOOLS.has(selDr.tool) && (
                  <button
                    type="button"
                    title={selDr.alertOnCross ? 'Disable breakout cross alert' : 'Alert when price crosses line'}
                    onClick={() =>
                      applyDrawingsMutation((prev) =>
                        prev.map((d) =>
                          d.id === selDr.id ? { ...d, alertOnCross: !d.alertOnCross } : d
                        )
                      )
                    }
                    className={`p-1 rounded-md shrink-0 ${
                      selDr.alertOnCross ? 'bg-amber-500/20 text-amber-400' : 'hover:bg-slate-500/20'
                    }`}
                  >
                    {selDr.alertOnCross ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  title={selDr.hidden ? 'Show drawing' : 'Hide drawing'}
                  onClick={() =>
                    applyDrawingsMutation((prev) =>
                      prev.map((d) => (d.id === selDr.id ? { ...d, hidden: !d.hidden } : d))
                    )
                  }
                  className="p-1 rounded-md hover:bg-slate-500/20 shrink-0"
                >
                  {selDr.hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  title={selDr.locked ? 'Unlock drawing' : 'Lock drawing'}
                  onClick={() =>
                    applyDrawingsMutation((prev) =>
                      prev.map((d) => (d.id === selDr.id ? { ...d, locked: !d.locked } : d))
                    )
                  }
                  className={`p-1 rounded-md shrink-0 ${
                    selDr.locked ? 'bg-blue-500/20 text-blue-400' : 'hover:bg-slate-500/20'
                  }`}
                >
                  {selDr.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                </button>
                <div className="h-4 w-px bg-slate-500/30 mx-0.5 shrink-0" />
                {(selDr.tool === 'text' || selDr.tool === 'callout') && (
                  <button
                    type="button"
                    title="Edit text"
                    aria-label="Edit text"
                    onClick={() => setTextModal({ mode: 'edit', drawingId: selDr.id, value: selDr.text || '' })}
                    className="p-1 rounded-md hover:bg-slate-500/20 shrink-0"
                  >
                    <Type className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  title="Duplicate drawing"
                  aria-label="Duplicate drawing"
                  onClick={() => {
                    const priceShift = (hudState.rawMax - hudState.rawMin || 1) * 0.03;
                    const dup: ChartDrawing = {
                      ...selDr,
                      id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      points: selDr.points.map((pt) => ({
                        ...pt,
                        price: Math.max(0.000001, pt.price + priceShift),
                      })),
                    };
                    applyDrawingsMutation((prev) => [...prev, dup]);
                    setSelectedDrawingId(dup.id);
                    setSelectedPointIdx(null);
                  }}
                  className="p-1 rounded-md hover:bg-slate-500/20 shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t('toolDeleteSelected')}
                  aria-label={t('toolDeleteSelected')}
                  onClick={() => {
                    applyDrawingsMutation((prev) => prev.filter((d) => d.id !== selDr.id));
                    setSelectedDrawingId(null);
                    setSelectedPointIdx(null);
                  }}
                  className="p-1 rounded-md text-[#F23645] hover:bg-[#F23645]/15 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Keep line & close"
                  aria-label="Done editing"
                  onClick={() => {
                    selectedDrawingIdRef.current = null;
                    selectedPointIdxRef.current = null;
                    setSelectedDrawingId(null);
                    setSelectedPointIdx(null);
                    viewRef.current.hoverIdx = null;
                    viewRef.current.hoverRawBarIdx = null;
                    viewRef.current.hoverExactBarIdx = null;
                    viewRef.current.hoverY = null;
                    scheduleDraw();
                  }}
                  className="px-2 py-1 rounded-md bg-[#089981] hover:bg-[#07826d] text-white text-[10px] font-bold inline-flex items-center gap-0.5 shrink-0"
                >
                  <Check className="w-3 h-3" />
                  <span>Done</span>
                </button>
              </div>
            );
          })()}

          {/* Inline Text Drawing Tool Modal (never uses window.prompt) */}
          {textModal && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
              <div
                className={`w-full max-w-xs rounded-2xl border p-4 space-y-3 shadow-2xl ${palette.menuBg}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold">
                    {textModal.mode === 'create' ? 'Add Chart Label' : 'Edit Chart Label'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTextModal(null)}
                    className="p-1 rounded hover:bg-slate-500/20"
                    aria-label="Close"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  type="text"
                  autoFocus
                  maxLength={48}
                  value={textModal.value}
                  onChange={(e) => setTextModal((m) => (m ? { ...m, value: e.target.value } : null))}
                  placeholder="Enter support, breakout, note..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-500/40 bg-transparent text-xs font-semibold outline-none focus:border-blue-500"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (textModal.mode === 'create') {
                        exitDrawingModeSync();
                      }
                      setTextModal(null);
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-slate-500/20"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const clean = textModal.value.trim();
                      if (!clean) {
                        if (textModal.mode === 'create') {
                          exitDrawingModeSync();
                        }
                        setTextModal(null);
                        return;
                      }
                      if (textModal.mode === 'create' && textModal.point) {
                        const created: ChartDrawing = {
                          id: `drw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                          tool: 'text',
                          color: defaultDrawColor,
                          strokeWidth: defaultStrokeWidth,
                          points: [textModal.point],
                          text: clean,
                        };
                        applyDrawingsMutation((prev) => [...prev, created]);
                        selectedDrawingIdRef.current = created.id;
                        selectedPointIdxRef.current = null;
                        setSelectedDrawingId(created.id);
                        setSelectedPointIdx(null);
                        exitDrawingModeSync();
                      } else if (textModal.mode === 'edit' && textModal.drawingId) {
                        applyDrawingsMutation((prev) =>
                          prev.map((d) => (d.id === textModal.drawingId ? { ...d, text: clean } : d))
                        );
                      }
                      setTextModal(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#2962FF] hover:bg-blue-600 text-white text-xs font-bold"
                  >
                    Save
                  </button>
                </div>
              </div>
            </div>
          )}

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
                            ['1m', '3m', '5m', '15m', '30m', '1h', '4h'].includes(timeframe)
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
                    {typeof inspectedPoint.volume === 'number' && inspectedPoint.volume > 0 && (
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

              {/* Interactive Active Drawing Tool Bar (Prompt, Color, Thickness, Undo Pt, Finish Zigzag, Cancel) */}
              {(activeTool !== 'cursor' || priceMarkerMode) && (() => {
                const swatches = ['#38BDF8', '#2962FF', '#F59E0B', '#089981', '#F23645', '#A855F7', '#EC4899', '#FFFFFF'];
                const widths = [1, 2, 3, 4];
                let promptText = pendingDrawPt ? t('drawTapHint2') : t('drawTapHint1');
                if (priceMarkerMode || activeTool === 'pricemarker') {
                  promptText = 'Tap chart to place + price mark';
                } else if (activeTool === 'zigzag') {
                  promptText =
                    multiDrawPts.length === 0
                      ? 'Zigzag: Tap start point'
                      : multiDrawPts.length === 1
                        ? 'Zigzag: 1 pt (tap next point)'
                        : `Zigzag: ${multiDrawPts.length} pts (tap next, 2x tap or Finish)`;
                } else if (isChannelTool(activeTool)) {
                  const chName = activeTool === 'channel' ? 'Parallel Channel' : 'Trend Channel';
                  promptText =
                    multiDrawPts.length === 0
                      ? `${chName} 1/3: Tap base start`
                      : multiDrawPts.length === 1
                        ? `${chName} 2/3: Tap base end`
                        : `${chName} 3/3: Tap width or Finish`;
                } else if (FREEHAND_TOOLS.has(activeTool)) {
                  promptText = activeTool === 'highlighter' ? 'Drag to highlight zone' : 'Drag on chart to draw freehand';
                } else if (SINGLE_POINT_TOOLS.has(activeTool) || activeTool === 'text') {
                  promptText = 'Tap chart to place';
                } else if (FIXED_MULTIPOINT_COUNTS[activeTool]) {
                  const need = FIXED_MULTIPOINT_COUNTS[activeTool]!;
                  promptText = `${activeTool.toUpperCase()} ${multiDrawPts.length + 1}/${need}: Tap chart point`;
                }
                return (
                  <div
                    className={`pointer-events-auto absolute top-9 ${
                      isFullscreen && showMobileTools ? 'left-12' : 'left-2'
                    } right-2 sm:right-auto z-20 max-w-[calc(100%-16px)] sm:max-w-fit px-2.5 py-1.5 rounded-xl border shadow-lg backdrop-blur-md flex flex-col gap-1.5 text-[11px] font-bold ${
                      darkTerminal
                        ? 'bg-[#131722]/95 border-[#2962FF]/60 text-white'
                        : 'bg-white/95 border-[#2962FF]/50 text-slate-900'
                    }`}
                  >
                    {/* Row 1: Prompt + always-visible action buttons (never pushed off-screen on mobile) */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[#2962FF] dark:text-[#38BDF8] text-[10px] sm:text-[11px] leading-tight">
                        {promptText}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {isMultiPointTool(activeTool) && multiDrawPts.length > 0 && (
                          <button
                            type="button"
                            onClick={undoMultiDrawPt}
                            className="min-h-[26px] px-2 rounded-md bg-slate-500/20 hover:bg-slate-500/30 inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                          >
                            <Undo2 className="w-3 h-3" />
                            <span>Undo Pt</span>
                          </button>
                        )}
                        {isTwoPointTool(activeTool) && pendingDrawPt && (
                          <button
                            type="button"
                            onClick={finishTwoPointDrawing}
                            className="min-h-[26px] px-2.5 rounded-md bg-[#089981] hover:bg-[#07826d] text-white inline-flex items-center gap-1 shrink-0 whitespace-nowrap shadow-sm"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Finish</span>
                          </button>
                        )}
                        {isMultiPointTool(activeTool) && multiDrawPts.length >= 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              activeTool === 'zigzag'
                                ? finishZigzagDrawing()
                                : finishChannelDrawing()
                            }
                            className="min-h-[26px] px-2.5 rounded-md bg-[#089981] hover:bg-[#07826d] text-white inline-flex items-center gap-1 shrink-0 whitespace-nowrap shadow-sm"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{activeTool === 'zigzag' ? 'Stop & Save' : 'Finish'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={cancelActiveDrawingTool}
                          className="min-h-[26px] px-2 rounded-md bg-[#F23645]/15 text-[#F23645] hover:bg-[#F23645]/25 inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                        >
                          <X className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                      </div>
                    </div>
                    {/* Row 2: Color swatches + stroke thickness */}
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-0.5 border-t border-slate-500/20">
                      <div className="flex items-center gap-1 shrink-0">
                        {swatches.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            aria-label={`New drawing color ${hex}`}
                            onClick={() => setDefaultDrawColor(hex)}
                            className={`w-4 h-4 rounded-full border-2 transition-transform shrink-0 ${
                              defaultDrawColor.toLowerCase() === hex.toLowerCase()
                                ? 'border-blue-500 scale-110'
                                : 'border-slate-500/40'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <div className="h-3.5 w-px bg-slate-500/30 shrink-0" />
                      <div className="flex items-center gap-0.5 shrink-0">
                        {widths.map((w) => (
                          <button
                            key={w}
                            type="button"
                            aria-label={`New drawing thickness ${w}px`}
                            onClick={() => setDefaultStrokeWidth(w)}
                            className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                              defaultStrokeWidth === w ? 'bg-[#2962FF] text-white' : 'hover:bg-slate-500/20'
                            }`}
                          >
                            <span
                              className="block rounded-full bg-current"
                              style={{ width: 10, height: w }}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Crosshair Quick Entry Button (only when explicit Price Marker tool is active) */}
              {priceMarkerMode && hudState.hoverPrice !== null && !draftOrder.active && (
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
              {paneRects.vol && (() => {
                let volReadout = '';
                if (hasAnyVolume) {
                  const rawVol = inspectedPoint?.volume;
                  if (typeof rawVol === 'number' && Number.isFinite(rawVol) && rawVol > 0) {
                    volReadout = `${t('volumeLabel')}: ${formatCompactVolume(rawVol)}`;
                  } else {
                    let prevVol: number | undefined;
                    for (let k = Math.min(inspectedIdx, points.length - 1); k >= 0; k--) {
                      const pv = points[k]?.volume;
                      if (typeof pv === 'number' && Number.isFinite(pv) && pv > 0) {
                        prevVol = pv;
                        break;
                      }
                    }
                    volReadout =
                      prevVol !== undefined
                        ? `${t('volumeLabel')}: ${formatCompactVolume(prevVol)} (prev)`
                        : `${t('volumeLabel')}: 0`;
                  }
                } else if (inspectedPoint) {
                  const base = Math.max(Math.abs(inspectedPoint.open), 1e-8);
                  const rPct = (Math.abs(inspectedPoint.high - inspectedPoint.low) / base) * 100;
                  volReadout = `Activity: ${Number.isFinite(rPct) ? rPct.toFixed(rPct < 0.1 ? 3 : 2) : '0.00'}% (range)`;
                } else {
                  volReadout = t('volumeNa');
                }
                return (
                  <div
                    className={`pointer-events-none absolute left-2 z-10 text-[10px] font-mono tabular-nums px-1.5 rounded ${palette.hudBg} ${palette.mutedText}`}
                    style={{ top: paneRects.vol.top + 2 }}
                  >
                    {volReadout}
                  </div>
                );
              })()}
              {paneRects.rsi && (
                <div
                  className={`pointer-events-none absolute left-2 z-10 text-[10px] font-mono tabular-nums px-1.5 rounded ${palette.hudBg}`}
                  style={{ top: paneRects.rsi.top + 2 }}
                >
                  <span className={palette.mutedText}>RSI({indicatorConfig.rsiPeriod}) </span>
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
                  <span className={palette.mutedText}>
                    MACD({indicatorConfig.macdFast},{indicatorConfig.macdSlow},{indicatorConfig.macdSignal})
                  </span>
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
              {paneRects.atr && (
                <div
                  className={`pointer-events-none absolute left-2 z-10 text-[10px] font-mono tabular-nums px-1.5 rounded ${palette.hudBg}`}
                  style={{ top: paneRects.atr.top + 2 }}
                >
                  <span className={palette.mutedText}>ATR({indicatorConfig.atrPeriod}) </span>
                  <span style={{ color: ATR_COLOR }} className="font-bold">
                    {indicators.atr[inspectedIdx] !== null
                      ? formatAxisPrice(indicators.atr[inspectedIdx]!)
                      : '—'}
                  </span>
                </div>
              )}
              {paneRects.stoch && (
                <div
                  className={`pointer-events-none absolute left-2 z-10 text-[10px] font-mono tabular-nums px-1.5 rounded flex items-center gap-2 ${palette.hudBg}`}
                  style={{ top: paneRects.stoch.top + 2 }}
                >
                  <span className={palette.mutedText}>
                    Stoch({indicatorConfig.stochK},{indicatorConfig.stochD})
                  </span>
                  <span style={{ color: STOCH_K_COLOR }} className="font-bold">
                    {indicators.stoch.k[inspectedIdx] !== null
                      ? indicators.stoch.k[inspectedIdx]!.toFixed(1)
                      : '—'}
                  </span>
                  <span style={{ color: STOCH_D_COLOR }} className="font-bold">
                    {indicators.stoch.d[inspectedIdx] !== null
                      ? indicators.stoch.d[inspectedIdx]!.toFixed(1)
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
                  touchAction:
                    isFullscreen ||
                    crosshairLocked ||
                    activeTool !== 'cursor' ||
                    priceMarkerMode ||
                    selectedDrawingId !== null ||
                    drawings.length > 0
                      ? 'none'
                      : 'pan-y',
                  width: '100%',
                  height: '100%',
                }}
                className={`block select-none ${
                  activeTool === 'cursor' && !priceMarkerMode ? 'cursor-crosshair' : 'cursor-cell'
                }`}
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

      {/* Mobile Fullscreen Thumb-Zone Long/Short Position & Demo Trading Bar (bottom-most for effortless thumb reach) */}
      {isFullscreen && onBuy && onSell && !draftOrder.active && (
        <div className={`sm:hidden order-[100] px-2 py-1.5 border-t flex items-center gap-1.5 shrink-0 ${palette.toolbarBg}`}>
          <button
            type="button"
            onClick={() => openDraftTradeAtPrice(headerPrice, 'BUY')}
            className="min-h-[40px] px-2.5 rounded-lg border border-[#089981]/50 text-[#089981] text-[11px] font-bold whitespace-nowrap"
          >
            + Long
          </button>
          <button
            type="button"
            onClick={() => openDraftTradeAtPrice(headerPrice, 'SELL')}
            className="min-h-[40px] px-2.5 rounded-lg border border-[#F23645]/50 text-[#F23645] text-[11px] font-bold whitespace-nowrap"
          >
            + Short
          </button>
          <button
            type="button"
            onClick={() => onBuy()}
            className="flex-1 min-h-[40px] rounded-xl bg-[#089981] active:bg-[#07826d] text-white text-xs font-bold transition-colors"
          >
            {t('demoBuy')}
          </button>
          <button
            type="button"
            onClick={() => onSell()}
            className="flex-1 min-h-[40px] rounded-xl bg-[#F23645] active:bg-[#d82a39] text-white text-xs font-bold transition-colors"
          >
            {t('demoSell')}
          </button>
        </div>
      )}

      {/* Bottom Terminal Range & Gesture Hint Strip (hidden in fullscreen so candles go edge-to-edge) */}
      {!isFullscreen && points.length > 0 && (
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

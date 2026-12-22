export type MarketId = 'india' | 'us' | 'forex' | 'bitcoin' | 'crypto';

export type DataSourceMode = 'live' | 'demo';

export type QuoteStatus = 'live' | 'delayed' | 'closed' | 'demo';

export type NativeCurrency = 'INR' | 'USD' | 'FX';

export type ChartTimeframe = '1m' | '3m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1D' | '1W' | '1M' | '3M' | '1Y';

export type SortOption =
  | 'default'
  | 'name_asc'
  | 'name_desc'
  | 'symbol_asc'
  | 'price_desc'
  | 'change_desc';

export interface MarketStatusInfo {
  isOpen: boolean;
  statusLabel: 'OPEN' | 'CLOSED' | '24/7 OPEN' | '24/5 OPEN';
  sessionHours: string;
  timezone: string;
}

export interface MarketAsset {
  assetId: string;
  symbol: string;
  name: string;
  market: MarketId;
  exchange: string;
  sectorOrCategory: string;
  nativeCurrency: NativeCurrency;
  priceNative: number;
  priceInr: number;
  priceUsd?: number;
  changeValue: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  prevClose: number;
  volumeLabel: string;
  marketCapLabel: string;
  week52High?: number;
  week52Low?: number;
  lotOrUnitLabel: string;
  coinGeckoId?: string;
  quotePending?: boolean;
  dataSource: DataSourceMode;
  quoteStatus?: QuoteStatus;
  lastUpdated?: string;
  providerLabel?: string;
  isSimulatedIndex?: boolean;
}

export interface ChartPoint {
  timestamp: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface MarketIndex {
  indexId: string;
  assetId?: string;
  symbol: string;
  name: string;
  market?: MarketId;
  nativeCurrency?: 'INR' | 'USD';
  exchange: 'NSE' | 'BSE' | 'NASDAQ' | 'S&P' | 'NYSE' | 'INDEX';
  value: number;
  pointsChange: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  prevClose: number;
  dataSource: DataSourceMode;
  quoteStatus?: QuoteStatus;
  lastUpdated?: string;
  providerLabel?: string;
  isSimulatedIndex?: boolean;
}

export interface MarketFeedResponse {
  marketId: MarketId;
  title: string;
  dataSource: DataSourceMode;
  quoteStatus: QuoteStatus;
  marketStatus: MarketStatusInfo;
  provider: string;
  lastUpdated: string;
  usdInrRate: number;
  notice: string;
  apiError?: string;
  wsSupported?: boolean;
  pollIntervalMs?: number;
  totalAssetsCount?: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  categories?: string[];
  indices?: MarketIndex[];
  assets: MarketAsset[];
}

export interface ChartFeedResponse {
  marketId: MarketId;
  symbol: string;
  timeframe: ChartTimeframe;
  currency: 'INR' | 'USD' | 'FX';
  dataSource: DataSourceMode;
  quoteStatus?: QuoteStatus;
  provider: string;
  lastUpdated?: string;
  apiError?: string;
  hasVolume?: boolean;
  hasMore?: boolean;
  points: ChartPoint[];
}

export interface MarketOverviewSummary {
  usdInrRate: number;
  lastUpdated: string;
  markets: {
    marketId: MarketId;
    label: string;
    subtitle: string;
    dataSource: DataSourceMode;
    quoteStatus: QuoteStatus;
    marketStatus: MarketStatusInfo;
    provider: string;
    lastUpdated: string;
    headlineSymbol: string;
    headlinePrice: string;
    headlineChangePercent: number;
    assetCount: number;
  }[];
}

export interface WsQuoteUpdate {
  assetId: string;
  symbol: string;
  market: MarketId;
  priceNative: number;
  priceInr: number;
  priceUsd?: number;
  changeValue: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  quoteStatus: QuoteStatus;
  dataSource: DataSourceMode;
  lastUpdated: string;
  providerLabel: string;
}

export interface UserAccount {
  uid: string;
  displayName: string;
  email: string;
  virtualBalanceInr: number;
  realizedPnlInr: number;
  currencyPreference: 'INR' | 'USD';
  languagePreference?: string;
  photoURL?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type PositionSide = 'LONG' | 'SHORT';

export type ClosePositionReason =
  | 'MANUAL'
  | 'PARTIAL_CLOSE'
  | 'STOP_LOSS'
  | 'TAKE_PROFIT'
  | 'REVERSE';

export type TradeAction =
  | 'OPEN_LONG'
  | 'ADD_LONG'
  | 'OPEN_SHORT'
  | 'ADD_SHORT'
  | 'CLOSE_LONG'
  | 'CLOSE_SHORT'
  | 'PARTIAL_CLOSE'
  | 'STOP_LOSS_CLOSE'
  | 'TAKE_PROFIT_CLOSE'
  | 'LIMIT_ORDER';

export interface DemoPosition {
  id: string;
  uid: string;
  assetId: string;
  symbol: string;
  name: string;
  market: MarketId;
  exchange: string;
  nativeCurrency: NativeCurrency;
  positionSide: PositionSide;
  quantity: number;
  entryPriceInr: number;
  entryPriceNative: number;
  avgBuyPriceInr: number;
  avgBuyPriceNative: number;
  investedInr: number;
  usedMarginInr: number;
  stopLossNative?: number;
  stopLossInr?: number;
  takeProfitNative?: number;
  takeProfitInr?: number;
  openedAt: string;
  updatedAt: string;
}

export interface ClosedPosition {
  id: string;
  uid: string;
  assetId: string;
  symbol: string;
  name: string;
  market: MarketId;
  exchange: string;
  nativeCurrency: NativeCurrency;
  positionSide: PositionSide;
  quantity: number;
  entryPriceNative: number;
  entryPriceInr: number;
  avgEntryPriceNative: number;
  avgEntryPriceInr: number;
  exitPriceNative: number;
  exitPriceInr: number;
  usedMarginInr: number;
  realizedPnlInr: number;
  realizedPnlPercent: number;
  closeReason: ClosePositionReason;
  openedAt: string;
  closedAt: string;
}

export type OrderType = 'MARKET' | 'LIMIT';

export type OrderStatus = 'PENDING' | 'EXECUTED' | 'CANCELLED' | 'REJECTED';

export interface DemoTrade {
  id: string;
  uid: string;
  assetId: string;
  symbol: string;
  name: string;
  market: MarketId;
  exchange: string;
  side: 'BUY' | 'SELL';
  orderType: OrderType;
  status: OrderStatus;
  positionSide?: PositionSide;
  tradeAction?: TradeAction;
  quantity: number;
  priceNative: number;
  priceInr: number;
  limitPriceNative?: number;
  limitPriceInr?: number;
  stopLossNative?: number;
  stopLossInr?: number;
  takeProfitNative?: number;
  takeProfitInr?: number;
  totalInr: number;
  reservedInr?: number;
  realizedPnlInr: number;
  dataSource: DataSourceMode;
  rejectionReason?: string;
  createdAt?: string;
  executedAt: string;
  cancelledAt?: string;
}

export interface WatchlistItem {
  id: string;
  uid: string;
  assetId: string;
  symbol: string;
  name: string;
  market: MarketId;
  addedAt: string;
}

export interface EvaluatedPositionMetric {
  assetId: string;
  symbol: string;
  positionSide: PositionSide;
  quantity: number;
  entryPriceNative: number;
  entryPriceInr: number;
  avgPriceNative: number;
  avgPriceInr: number;
  currentPriceNative: number;
  currentPriceInr: number;
  usedMarginInr: number;
  currentValueInr: number;
  unrealizedPnlInr: number;
  unrealizedPnlPercent: number;
  stopLossNative?: number;
  stopLossInr?: number;
  takeProfitNative?: number;
  takeProfitInr?: number;
  triggeredRule?: 'STOP_LOSS' | 'TAKE_PROFIT';
}

export interface BackendPortfolioValuation {
  availableBalanceInr: number;
  usedMarginInr: number;
  reservedInPendingInr: number;
  totalCashBalanceInr: number;
  investedInr: number;
  holdingsValueInr: number;
  unrealizedPnlInr: number;
  realizedPnlInr: number;
  totalPortfolioValueInr: number;
  totalPnlInr: number;
  totalPnlPercent: number;
  todayPnlInr: number;
  positionMetrics: Record<string, EvaluatedPositionMetric>;
  triggeredCloses: {
    assetId: string;
    reason: 'STOP_LOSS' | 'TAKE_PROFIT';
    triggerPriceNative: number;
    triggerPriceInr: number;
  }[];
}


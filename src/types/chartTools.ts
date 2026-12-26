import type { OrderType } from './market.ts';

export type ChartStyle =
  | 'candle'
  | 'hollow'
  | 'heikin'
  | 'bars'
  | 'line'
  | 'area'
  | 'baseline';

export type DrawingLineStyle = 'solid' | 'dashed' | 'dotted';

export type DrawingToolType =
  | 'cursor'
  | 'pricemarker'
  | 'trendline'
  | 'zigzag'
  | 'hline'
  | 'hray'
  | 'vline'
  | 'crossline'
  | 'ray'
  | 'extline'
  | 'infoline'
  | 'trendangle'
  | 'channel'
  | 'trendchannel'
  | 'regchannel'
  | 'flatchannel'
  | 'disjointchannel'
  | 'pitchfork'
  | 'fib'
  | 'fibext'
  | 'fibchannel'
  | 'fibtimezone'
  | 'gannfan'
  | 'avwap'
  | 'xabcd'
  | 'headshoulders'
  | 'elliott'
  | 'rect'
  | 'circle'
  | 'brush'
  | 'highlighter'
  | 'arrow'
  | 'text'
  | 'callout'
  | 'measure'
  | 'daterange'
  | 'longpos'
  | 'shortpos';

export interface ChartDrawingPoint {
  timestamp: number;
  barIdxFallback: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  tool: Exclude<DrawingToolType, 'cursor'>;
  color: string;
  strokeWidth?: number;
  lineStyle?: DrawingLineStyle;
  arrowEnd?: boolean;
  locked?: boolean;
  hidden?: boolean;
  alertOnCross?: boolean;
  points: ChartDrawingPoint[];
  text?: string;
}

export interface IndicatorConfig {
  smaFast: number;
  smaSlow: number;
  emaFast: number;
  emaSlow: number;
  bbPeriod: number;
  bbMult: number;
  rsiPeriod: number;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  atrPeriod: number;
  stochK: number;
  stochD: number;
  stPeriod: number;
  stMult: number;
}

export const DEFAULT_INDICATOR_CONFIG: IndicatorConfig = {
  smaFast: 20,
  smaSlow: 50,
  emaFast: 9,
  emaSlow: 21,
  bbPeriod: 20,
  bbMult: 2,
  rsiPeriod: 14,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  atrPeriod: 14,
  stochK: 14,
  stochD: 3,
  stPeriod: 10,
  stMult: 3,
};

export interface ChartDraftOrder {
  active: boolean;
  side: 'BUY' | 'SELL';
  orderType: OrderType;
  entryPriceChart: number;
  slPriceChart: number | null;
  tpPriceChart: number | null;
  quantity: string;
}

export interface ChartPrefillPayload {
  orderType?: OrderType;
  limitPriceNative?: number;
  stopLossNative?: number | null;
  takeProfitNative?: number | null;
  quantity?: number;
  sourceTag?: 'AI_SIGNAL';
  aiMeta?: {
    action: 'BUY' | 'SELL';
    timeframe: string;
    confidence: number;
  };
}

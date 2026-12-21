import type { OrderType } from './market.ts';

export type ChartStyle = 'candle' | 'hollow' | 'heikin' | 'bars' | 'area';

export type DrawingToolType =
  | 'cursor'
  | 'trendline'
  | 'hline'
  | 'vline'
  | 'ray'
  | 'rect'
  | 'fib'
  | 'measure';

export interface ChartDrawingPoint {
  timestamp: number;
  barIdxFallback: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  tool: Exclude<DrawingToolType, 'cursor'>;
  color: string;
  points: ChartDrawingPoint[];
}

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
}

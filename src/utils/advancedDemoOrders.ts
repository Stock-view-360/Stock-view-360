import type { MarketId } from '../types/market.ts';

export const ADV_ORDERS_STORAGE_KEY = 'sv360_adv_orders_v1';
const MAX_ORDERS = 60;

export type AdvancedOrderKind = 'GTT' | 'OCO';
export type AdvancedOrderStatus = 'ACTIVE' | 'TRIGGERED' | 'CANCELLED';

export interface AdvancedDemoOrder {
  id: string;
  kind: AdvancedOrderKind;
  market: MarketId;
  assetId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  /** Used by GTT: triggers when price crosses target in desired direction */
  triggerPrice?: number;
  triggerCondition?: 'ABOVE' | 'BELOW';
  /** Used by OCO / Bracket: whichever hits first cancels the other leg */
  targetPrice?: number;
  stopLossPrice?: number;
  triggeredLeg?: 'TARGET' | 'STOP_LOSS' | 'GTT';
  triggeredAtPrice?: number;
  status: AdvancedOrderStatus;
  createdAt: string;
  triggeredAt?: string;
}

export interface BasketOrderItem {
  id: string;
  assetId: string;
  symbol: string;
  market: MarketId;
  side: 'BUY' | 'SELL';
  quantity: number;
}

export function loadAdvancedDemoOrders(
  storage?: Pick<Storage, 'getItem'>
): AdvancedDemoOrder[] {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (!target) return [];
  try {
    const raw = target.getItem(ADV_ORDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ORDERS) : [];
  } catch {
    return [];
  }
}

export function saveAdvancedDemoOrders(
  orders: AdvancedDemoOrder[],
  storage?: Pick<Storage, 'setItem'>
): void {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (!target) return;
  try {
    target.setItem(ADV_ORDERS_STORAGE_KEY, JSON.stringify(orders.slice(0, MAX_ORDERS)));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Evaluates active GTT and OCO demo rules against live quotes.
 * For OCO orders, hitting either target or stop-loss immediately marks the order
 * triggered with that leg and cancels the opposite leg atomically.
 */
export function evaluateAdvancedOrders(
  orders: AdvancedDemoOrder[],
  priceLookup: (assetId: string, market: MarketId, symbol: string) => number | null,
  nowIso = new Date().toISOString()
): { updated: AdvancedDemoOrder[]; newlyTriggered: AdvancedDemoOrder[] } {
  const newlyTriggered: AdvancedDemoOrder[] = [];
  const updated = orders.map((ord) => {
    if (ord.status !== 'ACTIVE') return ord;
    const price = priceLookup(ord.assetId, ord.market, ord.symbol);
    if (!price || !Number.isFinite(price) || price <= 0) return ord;

    if (ord.kind === 'GTT' && ord.triggerPrice && ord.triggerPrice > 0) {
      const hit =
        ord.triggerCondition === 'BELOW' ? price <= ord.triggerPrice : price >= ord.triggerPrice;
      if (hit) {
        const next: AdvancedDemoOrder = {
          ...ord,
          status: 'TRIGGERED',
          triggeredLeg: 'GTT',
          triggeredAtPrice: price,
          triggeredAt: nowIso,
        };
        newlyTriggered.push(next);
        return next;
      }
    }

    if (ord.kind === 'OCO' && ord.targetPrice && ord.stopLossPrice) {
      const isBuy = ord.side === 'BUY';
      const targetHit = isBuy ? price >= ord.targetPrice : price <= ord.targetPrice;
      const slHit = isBuy ? price <= ord.stopLossPrice : price >= ord.stopLossPrice;
      if (targetHit || slHit) {
        const next: AdvancedDemoOrder = {
          ...ord,
          status: 'TRIGGERED',
          triggeredLeg: targetHit ? 'TARGET' : 'STOP_LOSS',
          triggeredAtPrice: price,
          triggeredAt: nowIso,
        };
        newlyTriggered.push(next);
        return next;
      }
    }
    return ord;
  });

  return { updated, newlyTriggered };
}

import type { MarketId } from '../types/market.ts';

export type AlertDirection = 'ABOVE' | 'BELOW';

export interface PriceAlert {
  id: string;
  market: MarketId;
  assetId: string;
  symbol: string;
  name: string;
  direction: AlertDirection;
  targetPrice: number;
  currency: 'INR' | 'USD' | 'FX';
  createdAt: string;
  triggeredAt?: string;
  status: 'ACTIVE' | 'TRIGGERED';
}

export interface SimulatedStopOrder {
  id: string;
  market: MarketId;
  assetId: string;
  symbol: string;
  name: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  triggerPrice: number;
  leverage: number;
  currency: 'INR' | 'USD' | 'FX';
  trailingPercent?: number | null;
  createdAt: string;
  triggeredAt?: string;
  status: 'PENDING' | 'TRIGGERED' | 'CANCELLED';
}

export interface TrailingStopConfig {
  assetId: string;
  market: MarketId;
  symbol: string;
  side: 'LONG' | 'SHORT';
  trailPercent: number;
  watermarkPrice: number;
  triggerPrice: number;
  active: boolean;
  triggeredAt?: string;
  updatedAt: string;
}

const ALERTS_KEY = 'sv360_price_alerts_v1';
const STOPS_KEY = 'sv360_sim_stop_orders_v1';
const TRAILS_KEY = 'sv360_trailing_stops_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new CustomEvent('sv360:pro-extras-updated'));
  } catch {
    // Ignore storage quota errors
  }
}

// --- Price Alerts ---
export function getPriceAlerts(market?: MarketId): PriceAlert[] {
  const all = readJson<PriceAlert[]>(ALERTS_KEY, []);
  return market ? all.filter((a) => a.market === market) : all;
}

export function addPriceAlert(
  input: Omit<PriceAlert, 'id' | 'createdAt' | 'status'>
): PriceAlert {
  const all = getPriceAlerts();
  const next: PriceAlert = {
    ...input,
    id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    status: 'ACTIVE',
  };
  writeJson(ALERTS_KEY, [next, ...all].slice(0, 100));
  return next;
}

export function deletePriceAlert(id: string): void {
  writeJson(
    ALERTS_KEY,
    getPriceAlerts().filter((a) => a.id !== id)
  );
}

// --- Simulated Stop Orders ---
export function getSimulatedStopOrders(market?: MarketId): SimulatedStopOrder[] {
  const all = readJson<SimulatedStopOrder[]>(STOPS_KEY, []);
  return market ? all.filter((o) => o.market === market) : all;
}

export function addSimulatedStopOrder(
  input: Omit<SimulatedStopOrder, 'id' | 'createdAt' | 'status'>
): SimulatedStopOrder {
  const all = getSimulatedStopOrders();
  const next: SimulatedStopOrder = {
    ...input,
    id: `stop_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    status: 'PENDING',
  };
  writeJson(STOPS_KEY, [next, ...all].slice(0, 100));
  return next;
}

export function cancelSimulatedStopOrder(id: string): void {
  const next = getSimulatedStopOrders().map((o) =>
    o.id === id && o.status === 'PENDING' ? { ...o, status: 'CANCELLED' as const } : o
  );
  writeJson(STOPS_KEY, next);
}

// --- Trailing Stops ---
export function getTrailingStops(market?: MarketId): TrailingStopConfig[] {
  const all = readJson<TrailingStopConfig[]>(TRAILS_KEY, []);
  return market ? all.filter((t) => t.market === market) : all;
}

export function setTrailingStop(
  assetId: string,
  market: MarketId,
  symbol: string,
  side: 'LONG' | 'SHORT',
  currentPrice: number,
  trailPercent: number
): TrailingStopConfig {
  const all = getTrailingStops().filter((t) => t.assetId !== assetId);
  const triggerPrice =
    side === 'LONG'
      ? currentPrice * (1 - trailPercent / 100)
      : currentPrice * (1 + trailPercent / 100);
  const next: TrailingStopConfig = {
    assetId,
    market,
    symbol,
    side,
    trailPercent,
    watermarkPrice: currentPrice,
    triggerPrice,
    active: true,
    updatedAt: new Date().toISOString(),
  };
  writeJson(TRAILS_KEY, [next, ...all]);
  return next;
}

export function removeTrailingStop(assetId: string): void {
  writeJson(
    TRAILS_KEY,
    getTrailingStops().filter((t) => t.assetId !== assetId)
  );
}

/**
 * Evaluate active alerts, simulated stop orders, and trailing stops against live prices.
 * Returns any newly triggered event messages (strictly demo/simulated, zero real execution).
 */
export function evaluateProTriggers(priceMap: Map<string, number>): string[] {
  const notices: string[] = [];
  const nowIso = new Date().toISOString();

  // Alerts
  const alerts = getPriceAlerts();
  let alertsDirty = false;
  const updatedAlerts = alerts.map((a) => {
    if (a.status !== 'ACTIVE') return a;
    const price = priceMap.get(a.assetId);
    if (typeof price !== 'number' || price <= 0) return a;
    const hit = a.direction === 'ABOVE' ? price >= a.targetPrice : price <= a.targetPrice;
    if (hit) {
      alertsDirty = true;
      notices.push(`Alert hit: ${a.symbol} ${a.direction} ${a.targetPrice} (Now ${price.toFixed(2)})`);
      return { ...a, status: 'TRIGGERED' as const, triggeredAt: nowIso };
    }
    return a;
  });
  if (alertsDirty) writeJson(ALERTS_KEY, updatedAlerts);

  // Simulated Stop Orders
  const stops = getSimulatedStopOrders();
  let stopsDirty = false;
  const updatedStops = stops.map((o) => {
    if (o.status !== 'PENDING') return o;
    const price = priceMap.get(o.assetId);
    if (typeof price !== 'number' || price <= 0) return o;
    const hit = o.side === 'BUY' ? price >= o.triggerPrice : price <= o.triggerPrice;
    if (hit) {
      stopsDirty = true;
      notices.push(`Demo STOP ${o.side} triggered: ${o.symbol} @ ${price.toFixed(2)} (virtual)`);
      return { ...o, status: 'TRIGGERED' as const, triggeredAt: nowIso };
    }
    return o;
  });
  if (stopsDirty) writeJson(STOPS_KEY, updatedStops);

  // Trailing Stops
  const trails = getTrailingStops();
  let trailsDirty = false;
  const updatedTrails = trails.map((tr) => {
    if (!tr.active) return tr;
    const price = priceMap.get(tr.assetId);
    if (typeof price !== 'number' || price <= 0) return tr;
    if (tr.side === 'LONG') {
      if (price > tr.watermarkPrice) {
        trailsDirty = true;
        return {
          ...tr,
          watermarkPrice: price,
          triggerPrice: price * (1 - tr.trailPercent / 100),
          updatedAt: nowIso,
        };
      }
      if (price <= tr.triggerPrice) {
        trailsDirty = true;
        notices.push(`Trailing SL hit: ${tr.symbol} LONG @ ${price.toFixed(2)} (Trail ${tr.trailPercent}%)`);
        return { ...tr, active: false, triggeredAt: nowIso, updatedAt: nowIso };
      }
    } else {
      if (price < tr.watermarkPrice) {
        trailsDirty = true;
        return {
          ...tr,
          watermarkPrice: price,
          triggerPrice: price * (1 + tr.trailPercent / 100),
          updatedAt: nowIso,
        };
      }
      if (price >= tr.triggerPrice) {
        trailsDirty = true;
        notices.push(`Trailing SL hit: ${tr.symbol} SHORT @ ${price.toFixed(2)} (Trail ${tr.trailPercent}%)`);
        return { ...tr, active: false, triggeredAt: nowIso, updatedAt: nowIso };
      }
    }
    return tr;
  });
  if (trailsDirty) writeJson(TRAILS_KEY, updatedTrails);

  return notices;
}

export function calcLiquidationPrice(
  side: 'BUY' | 'SELL' | 'LONG' | 'SHORT',
  entryPrice: number,
  leverage: number
): number | null {
  if (!Number.isFinite(entryPrice) || entryPrice <= 0 || leverage <= 1) return null;
  const isLong = side === 'BUY' || side === 'LONG';
  const buffer = 0.9 / leverage; // Simulated 90% maintenance margin ratio
  return isLong ? Math.max(0, entryPrice * (1 - buffer)) : entryPrice * (1 + buffer);
}

import type { ClosedPosition, MarketId } from '../types/market.ts';

export const AI_TRADES_STORAGE_KEY = 'sv360_ai_trades_v1';
const MAX_AI_TRADE_RECORDS = 150;

export interface AiTradeRecord {
  id: string;
  assetId: string;
  symbol: string;
  market: MarketId;
  side: 'BUY' | 'SELL';
  timeframe: string;
  confidence: number;
  executedAtMs: number;
}

export function loadAiTradeRecords(
  storage?: Pick<Storage, 'getItem'>
): AiTradeRecord[] {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (!target) return [];
  try {
    const raw = target.getItem(AI_TRADES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is AiTradeRecord =>
        Boolean(r) &&
        typeof r.assetId === 'string' &&
        typeof r.symbol === 'string' &&
        (r.side === 'BUY' || r.side === 'SELL') &&
        typeof r.executedAtMs === 'number' &&
        Number.isFinite(r.executedAtMs)
    );
  } catch {
    return [];
  }
}

export function recordAiAssistedTrade(
  entry: Omit<AiTradeRecord, 'id' | 'executedAtMs'> & { executedAtMs?: number },
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): AiTradeRecord | null {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  const record: AiTradeRecord = {
    id: `ait-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    assetId: entry.assetId,
    symbol: entry.symbol.toUpperCase(),
    market: entry.market,
    side: entry.side,
    timeframe: entry.timeframe || '15m',
    confidence: Math.max(0, Math.min(100, Math.round(entry.confidence || 0))),
    executedAtMs:
      typeof entry.executedAtMs === 'number' && Number.isFinite(entry.executedAtMs)
        ? entry.executedAtMs
        : Date.now(),
  };
  if (!target) return record;
  try {
    const existing = loadAiTradeRecords(target);
    const next = [record, ...existing].slice(0, MAX_AI_TRADE_RECORDS);
    target.setItem(AI_TRADES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or restricted WebView errors
  }
  return record;
}

/**
 * Matches a closed demo position to an AI-assisted entry recorded around its open window.
 */
export function matchAiTradeForClosedPosition(
  cp: ClosedPosition,
  records: AiTradeRecord[],
  windowMs = 15 * 60 * 1000
): AiTradeRecord | null {
  if (!records || records.length === 0) return null;
  const expectedSide: 'BUY' | 'SELL' = cp.positionSide === 'LONG' ? 'BUY' : 'SELL';
  const openedMs = Date.parse(cp.openedAt);
  const closedMs = Date.parse(cp.closedAt);
  if (!Number.isFinite(openedMs)) return null;

  let best: AiTradeRecord | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (const r of records) {
    if (r.side !== expectedSide) continue;
    const sameAsset = r.assetId === cp.assetId || r.symbol.toUpperCase() === cp.symbol.toUpperCase();
    if (!sameAsset) continue;
    if (Number.isFinite(closedMs) && r.executedAtMs > closedMs + 60_000) continue;
    const diff = Math.abs(r.executedAtMs - openedMs);
    if (diff <= windowMs && diff < bestDiff) {
      bestDiff = diff;
      best = r;
    }
  }
  return best;
}

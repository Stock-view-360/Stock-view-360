export const SUB_WALLETS_STORAGE_KEY = 'sv360_sub_wallets_v1';

export interface StrategySubWallet {
  id: string;
  name: string;
  budgetPct: number;
  marketScope: 'india' | 'us' | 'crypto' | 'forex' | 'all';
}

export const DEFAULT_SUB_WALLETS: StrategySubWallet[] = [
  { id: 'intraday', name: 'Intraday', budgetPct: 30, marketScope: 'india' },
  { id: 'swing', name: 'Swing / Long-Term', budgetPct: 45, marketScope: 'all' },
  { id: 'crypto', name: 'Crypto & BTC', budgetPct: 25, marketScope: 'crypto' },
];

export function loadSubWallets(storage?: Pick<Storage, 'getItem'>): StrategySubWallet[] {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (!target) return DEFAULT_SUB_WALLETS;
  try {
    const raw = target.getItem(SUB_WALLETS_STORAGE_KEY);
    if (!raw) return DEFAULT_SUB_WALLETS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_SUB_WALLETS;
    return parsed.slice(0, 6);
  } catch {
    return DEFAULT_SUB_WALLETS;
  }
}

export function saveSubWallets(
  wallets: StrategySubWallet[],
  storage?: Pick<Storage, 'setItem'>
): void {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (!target) return;
  try {
    target.setItem(SUB_WALLETS_STORAGE_KEY, JSON.stringify(wallets.slice(0, 6)));
  } catch {
    // Ignore storage errors
  }
}

export function computeAllocationSlices(
  positions: Array<{ market: string; currentValueInr: number }>,
  availableCashInr: number
): Array<{ label: string; key: string; valueInr: number; pct: number; color: string }> {
  const COLORS: Record<string, string> = {
    india: '#2563EB',
    us: '#7C3AED',
    bitcoin: '#F59E0B',
    crypto: '#10B981',
    forex: '#0EA5E9',
    cash: '#CBD5E1',
  };
  const LABELS: Record<string, string> = {
    india: 'India',
    us: 'US Stocks',
    bitcoin: 'Bitcoin',
    crypto: 'Crypto',
    forex: 'Forex',
    cash: 'Free Cash',
  };

  const totals = new Map<string, number>();
  for (const p of positions) {
    const val = Math.max(0, Number.isFinite(p.currentValueInr) ? p.currentValueInr : 0);
    if (val <= 0) continue;
    totals.set(p.market, (totals.get(p.market) || 0) + val);
  }
  const safeCash = Math.max(0, Number.isFinite(availableCashInr) ? availableCashInr : 0);
  if (safeCash > 0) totals.set('cash', safeCash);

  const grandTotal = Array.from(totals.values()).reduce((a, b) => a + b, 0);
  if (grandTotal <= 0) return [];

  return Array.from(totals.entries())
    .map(([key, valueInr]) => ({
      key,
      label: LABELS[key] || key.toUpperCase(),
      valueInr: Number(valueInr.toFixed(2)),
      pct: Number(((valueInr / grandTotal) * 100).toFixed(1)),
      color: COLORS[key] || '#64748B',
    }))
    .sort((a, b) => b.valueInr - a.valueInr);
}

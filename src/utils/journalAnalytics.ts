import type { ClosedPosition, MarketId } from '../types/market.ts';

export interface EquityPoint {
  index: number;
  closedAt: string;
  symbol: string;
  tradePnlInr: number;
  cumulativePnlInr: number;
}

export interface MarketBreakdownRow {
  market: MarketId;
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnlInr: number;
}

export interface AiPerformanceStats {
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnlInr: number;
}

export interface JournalReport {
  totalTrades: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRatePct: number;
  grossProfitInr: number;
  grossLossInr: number;
  netRealizedPnlInr: number;
  profitFactor: number | null;
  avgWinInr: number;
  avgLossInr: number;
  riskRewardRatio: number | null;
  expectancyInr: number;
  maxDrawdownInr: number;
  bestTrade: ClosedPosition | null;
  worstTrade: ClosedPosition | null;
  equityCurve: EquityPoint[];
  byMarket: MarketBreakdownRow[];
  aiStats: AiPerformanceStats;
}

export function computeJournalReport(
  closedPositions: ClosedPosition[],
  isAiAssisted?: (cp: ClosedPosition) => boolean
): JournalReport {
  if (!Array.isArray(closedPositions) || closedPositions.length === 0) {
    return {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      winRatePct: 0,
      grossProfitInr: 0,
      grossLossInr: 0,
      netRealizedPnlInr: 0,
      profitFactor: null,
      avgWinInr: 0,
      avgLossInr: 0,
      riskRewardRatio: null,
      expectancyInr: 0,
      maxDrawdownInr: 0,
      bestTrade: null,
      worstTrade: null,
      equityCurve: [],
      byMarket: [],
      aiStats: {
        trades: 0,
        wins: 0,
        losses: 0,
        winRatePct: 0,
        netPnlInr: 0,
      },
    };
  }

  // Chronological order for accurate equity curve & max drawdown
  const sorted = [...closedPositions].sort((a, b) => {
    const ta = Date.parse(a.closedAt) || 0;
    const tb = Date.parse(b.closedAt) || 0;
    return ta - tb;
  });

  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let grossProfitInr = 0;
  let grossLossInr = 0;
  let bestTrade: ClosedPosition | null = null;
  let worstTrade: ClosedPosition | null = null;

  let cumulative = 0;
  let peak = 0;
  let maxDrawdownInr = 0;
  const equityCurve: EquityPoint[] = [];

  const marketMap = new Map<MarketId, { trades: number; wins: number; losses: number; netPnlInr: number }>();
  let aiTrades = 0;
  let aiWins = 0;
  let aiLosses = 0;
  let aiNetPnlInr = 0;

  sorted.forEach((cp, idx) => {
    const pnl = Number.isFinite(cp.realizedPnlInr) ? cp.realizedPnlInr : 0;

    if (isAiAssisted && isAiAssisted(cp)) {
      aiTrades += 1;
      if (pnl > 0.005) aiWins += 1;
      else if (pnl < -0.005) aiLosses += 1;
      aiNetPnlInr += pnl;
    }

    if (pnl > 0.005) {
      wins += 1;
      grossProfitInr += pnl;
    } else if (pnl < -0.005) {
      losses += 1;
      grossLossInr += Math.abs(pnl);
    } else {
      breakeven += 1;
    }

    if (!bestTrade || pnl > bestTrade.realizedPnlInr) {
      bestTrade = cp;
    }
    if (!worstTrade || pnl < worstTrade.realizedPnlInr) {
      worstTrade = cp;
    }

    cumulative += pnl;
    if (cumulative > peak) peak = cumulative;
    const dd = peak - cumulative;
    if (dd > maxDrawdownInr) maxDrawdownInr = dd;

    equityCurve.push({
      index: idx + 1,
      closedAt: cp.closedAt,
      symbol: cp.symbol,
      tradePnlInr: pnl,
      cumulativePnlInr: cumulative,
    });

    const cur = marketMap.get(cp.market) || { trades: 0, wins: 0, losses: 0, netPnlInr: 0 };
    cur.trades += 1;
    if (pnl > 0.005) cur.wins += 1;
    else if (pnl < -0.005) cur.losses += 1;
    cur.netPnlInr += pnl;
    marketMap.set(cp.market, cur);
  });

  const totalTrades = sorted.length;
  const winRatePct = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
  const netRealizedPnlInr = grossProfitInr - grossLossInr;
  const avgWinInr = wins > 0 ? grossProfitInr / wins : 0;
  const avgLossInr = losses > 0 ? grossLossInr / losses : 0;
  const profitFactor = grossLossInr > 0 ? grossProfitInr / grossLossInr : grossProfitInr > 0 ? null : 0;
  const riskRewardRatio = avgLossInr > 0 ? avgWinInr / avgLossInr : null;
  const expectancyInr = totalTrades > 0 ? netRealizedPnlInr / totalTrades : 0;

  const byMarket: MarketBreakdownRow[] = Array.from(marketMap.entries())
    .map(([market, stats]) => ({
      market,
      trades: stats.trades,
      wins: stats.wins,
      losses: stats.losses,
      winRatePct: stats.trades > 0 ? (stats.wins / stats.trades) * 100 : 0,
      netPnlInr: stats.netPnlInr,
    }))
    .sort((a, b) => b.netPnlInr - a.netPnlInr);

  return {
    totalTrades,
    wins,
    losses,
    breakeven,
    winRatePct,
    grossProfitInr,
    grossLossInr,
    netRealizedPnlInr,
    profitFactor,
    avgWinInr,
    avgLossInr,
    riskRewardRatio,
    expectancyInr,
    maxDrawdownInr,
    bestTrade,
    worstTrade,
    equityCurve,
    byMarket,
    aiStats: {
      trades: aiTrades,
      wins: aiWins,
      losses: aiLosses,
      winRatePct: aiTrades > 0 ? (aiWins / aiTrades) * 100 : 0,
      netPnlInr: aiNetPnlInr,
    },
  };
}

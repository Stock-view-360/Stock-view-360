export interface RiskCalcResult {
  riskAmountInr: number;
  riskPerShare: number;
  recommendedQty: number;
  positionValueInr: number;
  rewardPerShare: number | null;
  potentialProfitInr: number | null;
  riskRewardRatio: number | null;
}

export function computePositionSizing(params: {
  capitalInr: number;
  riskPercent: number;
  entryPrice: number;
  stopLossPrice: number;
  targetPrice?: number;
}): RiskCalcResult {
  const capital = Math.max(0, Number.isFinite(params.capitalInr) ? params.capitalInr : 0);
  const riskPct = Math.max(0, Math.min(100, Number.isFinite(params.riskPercent) ? params.riskPercent : 0));
  const entry = Math.max(0, Number.isFinite(params.entryPrice) ? params.entryPrice : 0);
  const sl = Math.max(0, Number.isFinite(params.stopLossPrice) ? params.stopLossPrice : 0);
  const target =
    typeof params.targetPrice === 'number' && Number.isFinite(params.targetPrice) && params.targetPrice > 0
      ? params.targetPrice
      : 0;

  const riskAmountInr = (capital * riskPct) / 100;
  const riskPerShare = Math.abs(entry - sl);

  if (entry <= 0 || riskPerShare <= 0 || riskAmountInr <= 0) {
    return {
      riskAmountInr: Number(riskAmountInr.toFixed(2)),
      riskPerShare: Number(riskPerShare.toFixed(4)),
      recommendedQty: 0,
      positionValueInr: 0,
      rewardPerShare: null,
      potentialProfitInr: null,
      riskRewardRatio: null,
    };
  }

  const maxAffordableQty = capital / entry;
  const rawQty = Math.min(riskAmountInr / riskPerShare, maxAffordableQty);
  const recommendedQty = rawQty >= 1 ? Math.floor(rawQty) : Number(rawQty.toFixed(4));
  const positionValueInr = recommendedQty * entry;

  let rewardPerShare: number | null = null;
  let potentialProfitInr: number | null = null;
  let riskRewardRatio: number | null = null;

  if (target > 0) {
    rewardPerShare = Math.abs(target - entry);
    potentialProfitInr = rewardPerShare * recommendedQty;
    riskRewardRatio = riskPerShare > 0 ? rewardPerShare / riskPerShare : null;
  }

  return {
    riskAmountInr: Number(riskAmountInr.toFixed(2)),
    riskPerShare: Number(riskPerShare.toFixed(4)),
    recommendedQty,
    positionValueInr: Number(positionValueInr.toFixed(2)),
    rewardPerShare: rewardPerShare !== null ? Number(rewardPerShare.toFixed(4)) : null,
    potentialProfitInr: potentialProfitInr !== null ? Number(potentialProfitInr.toFixed(2)) : null,
    riskRewardRatio: riskRewardRatio !== null ? Number(riskRewardRatio.toFixed(2)) : null,
  };
}

export function computeCagrPercent(startValue: number, endValue: number, years: number): number {
  if (startValue <= 0 || endValue <= 0 || years <= 0) return 0;
  return Number(((Math.pow(endValue / startValue, 1 / years) - 1) * 100).toFixed(2));
}

export function computeCompoundingFuture(
  principal: number,
  annualRatePercent: number,
  years: number
): { futureValue: number; totalGain: number } {
  const p = Math.max(0, Number.isFinite(principal) ? principal : 0);
  const r = (Number.isFinite(annualRatePercent) ? annualRatePercent : 0) / 100;
  const n = Math.max(0, Number.isFinite(years) ? years : 0);
  const fv = p * Math.pow(1 + r, n);
  return {
    futureValue: Number(fv.toFixed(2)),
    totalGain: Number((fv - p).toFixed(2)),
  };
}

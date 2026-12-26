export type OptionType = 'CE' | 'PE';

export interface OptionGreeksInput {
  type: OptionType;
  spot: number;
  strike: number;
  /** Time to expiry in days (e.g. 7, 30) */
  daysToExpiry: number;
  /** Implied volatility in percent (e.g. 22 means 22%) */
  ivPercent: number;
  /** Annual risk-free rate in percent (default 6.5%) */
  riskFreeRatePercent?: number;
}

export interface OptionGreeksResult {
  price: number;
  delta: number;
  gamma: number;
  /** Daily theta (per calendar day) */
  theta: number;
  /** Vega per 1% change in implied volatility */
  vega: number;
  intrinsicValue: number;
  timeValue: number;
  d1: number;
  d2: number;
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Abramowitz & Stegun approximation for standard normal CDF (~1e-7 accuracy) */
function normCdf(x: number): number {
  const k = 1 / (1 + 0.2316419 * Math.abs(x));
  const poly =
    k *
    (0.31938153 +
      k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  const approx = 1 - normPdf(x) * poly;
  return x >= 0 ? approx : 1 - approx;
}

export function computeBlackScholesGreeks(input: OptionGreeksInput): OptionGreeksResult {
  const S = Math.max(0.0001, Number.isFinite(input.spot) ? input.spot : 0.0001);
  const K = Math.max(0.0001, Number.isFinite(input.strike) ? input.strike : 0.0001);
  const T = Math.max(1 / 3650, (Number.isFinite(input.daysToExpiry) ? input.daysToExpiry : 1) / 365);
  const sigma = Math.max(0.01, (Number.isFinite(input.ivPercent) ? input.ivPercent : 20) / 100);
  const r = (Number.isFinite(input.riskFreeRatePercent) ? input.riskFreeRatePercent! : 6.5) / 100;

  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const pdfD1 = normPdf(d1);
  const disc = Math.exp(-r * T);

  const isCall = input.type === 'CE';
  const price = isCall
    ? S * normCdf(d1) - K * disc * normCdf(d2)
    : K * disc * normCdf(-d2) - S * normCdf(-d1);
  const delta = isCall ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = pdfD1 / (S * sigma * sqrtT);
  const thetaAnnual = isCall
    ? (-S * pdfD1 * sigma) / (2 * sqrtT) - r * K * disc * normCdf(d2)
    : (-S * pdfD1 * sigma) / (2 * sqrtT) + r * K * disc * normCdf(-d2);
  const theta = thetaAnnual / 365;
  const vega = (S * pdfD1 * sqrtT) / 100;

  const intrinsicValue = isCall ? Math.max(0, S - K) : Math.max(0, K - S);
  const timeValue = Math.max(0, price - intrinsicValue);

  return {
    price: Number(price.toFixed(2)),
    delta: Number(delta.toFixed(4)),
    gamma: Number(gamma.toFixed(6)),
    theta: Number(theta.toFixed(2)),
    vega: Number(vega.toFixed(2)),
    intrinsicValue: Number(intrinsicValue.toFixed(2)),
    timeValue: Number(timeValue.toFixed(2)),
    d1,
    d2,
  };
}

export interface PayoffPoint {
  spot: number;
  pnl: number;
}

export interface OptionPayoffSummary {
  points: PayoffPoint[];
  breakeven: number;
  maxProfit: number | 'UNLIMITED';
  maxLoss: number | 'UNLIMITED';
}

export function buildOptionPayoffCurve(params: {
  type: OptionType;
  position: 'BUY' | 'SELL';
  strike: number;
  premium: number;
  lotSize: number;
  lots: number;
  rangePct?: number;
  steps?: number;
}): OptionPayoffSummary {
  const { type, position, strike, premium, lotSize, lots, rangePct = 20, steps = 40 } = params;
  const qty = Math.max(1, lotSize * Math.max(1, lots));
  const minSpot = Math.max(0, strike * (1 - rangePct / 100));
  const maxSpot = strike * (1 + rangePct / 100);
  const step = (maxSpot - minSpot) / steps;

  const points: PayoffPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const spot = minSpot + i * step;
    const intrinsic = type === 'CE' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
    const unitPnl = position === 'BUY' ? intrinsic - premium : premium - intrinsic;
    points.push({
      spot: Number(spot.toFixed(2)),
      pnl: Number((unitPnl * qty).toFixed(2)),
    });
  }

  const breakeven = type === 'CE' ? strike + premium : Math.max(0, strike - premium);
  const totalPremium = Number((premium * qty).toFixed(2));
  const maxProfit =
    position === 'SELL'
      ? totalPremium
      : type === 'CE'
        ? 'UNLIMITED'
        : Number((Math.max(0, strike - premium) * qty).toFixed(2));
  const maxLoss =
    position === 'BUY'
      ? -totalPremium
      : type === 'CE'
        ? 'UNLIMITED'
        : Number((-Math.max(0, strike - premium) * qty).toFixed(2));

  return {
    points,
    breakeven: Number(breakeven.toFixed(2)),
    maxProfit,
    maxLoss,
  };
}

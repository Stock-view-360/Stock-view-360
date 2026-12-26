import type { MarketId } from '../types/market.ts';

export interface TradingChargeBreakdown {
  market: MarketId;
  orderValueInr: number;
  brokerageInr: number;
  sttOrRegulatoryInr: number;
  exchangeAndSebiInr: number;
  stampDutyInr: number;
  gstInr: number;
  estimatedSpreadInr: number;
  totalChargesInr: number;
  effectivePct: number;
  noteLabel: string;
}

export interface ExecutionGuardrailInfo {
  lotSizeHint: number | null;
  lotLabel: string | null;
  spreadBps: number;
  circuitBandPct: number | null;
  amoWhenClosed: boolean;
}

/**
 * Educational real-world brokerage, statutory tax, and bid-ask spread estimator
 * for all 5 markets. Figures reflect typical retail fee schedules so practice
 * traders feel realistic transaction costs instead of zero-fee fills.
 */
export function estimateTradingCharges(
  market: MarketId,
  side: 'BUY' | 'SELL',
  orderValueInr: number
): TradingChargeBreakdown {
  const val = Number.isFinite(orderValueInr) && orderValueInr > 0 ? orderValueInr : 0;
  if (val === 0) {
    return {
      market,
      orderValueInr: 0,
      brokerageInr: 0,
      sttOrRegulatoryInr: 0,
      exchangeAndSebiInr: 0,
      stampDutyInr: 0,
      gstInr: 0,
      estimatedSpreadInr: 0,
      totalChargesInr: 0,
      effectivePct: 0,
      noteLabel: 'No order value',
    };
  }

  let brokerageInr = 0;
  let sttOrRegulatoryInr = 0;
  let exchangeAndSebiInr = 0;
  let stampDutyInr = 0;
  let gstInr = 0;
  let spreadBps = 2; // 0.02% default
  let noteLabel = 'Est. brokerage, tax & spread';

  if (market === 'india') {
    // Typical Indian discount broker intraday/equity schedule (e.g., ₹20 or 0.03%, whichever is lower)
    brokerageInr = Math.min(20, val * 0.0003);
    // STT: 0.025% on sell side intraday (educational estimate)
    sttOrRegulatoryInr = side === 'SELL' ? val * 0.00025 : 0;
    // NSE txn ~0.00297% + SEBI ₹10/crore (0.0001%)
    exchangeAndSebiInr = val * 0.0000307;
    // Stamp duty: 0.003% on buy side
    stampDutyInr = side === 'BUY' ? val * 0.00003 : 0;
    // GST: 18% on brokerage + exchange/SEBI fees
    gstInr = (brokerageInr + exchangeAndSebiInr) * 0.18;
    spreadBps = 2;
    noteLabel = 'NSE/BSE est. (Brokerage + STT + GST + Stamp)';
  } else if (market === 'us') {
    // Typical US retail broker + FX conversion/spread estimate
    brokerageInr = 0;
    sttOrRegulatoryInr = side === 'SELL' ? val * 0.0000278 : 0; // SEC/FINRA approx
    exchangeAndSebiInr = val * 0.0005; // modest FX conversion/routing estimate
    stampDutyInr = 0;
    gstInr = 0;
    spreadBps = 3;
    noteLabel = 'US est. (SEC/FINRA + FX routing + spread)';
  } else if (market === 'bitcoin' || market === 'crypto') {
    // Typical crypto spot taker fee (0.10%)
    brokerageInr = val * 0.001;
    sttOrRegulatoryInr = 0;
    exchangeAndSebiInr = 0;
    stampDutyInr = 0;
    gstInr = brokerageInr * 0.18;
    spreadBps = 4;
    noteLabel = 'Crypto spot est. (0.10% taker + GST + spread)';
  } else {
    // Forex ECN-style pip spread + commission
    brokerageInr = val * 0.00007;
    sttOrRegulatoryInr = 0;
    exchangeAndSebiInr = 0;
    stampDutyInr = 0;
    gstInr = 0;
    spreadBps = 1.5;
    noteLabel = 'Forex est. (pip spread + commission)';
  }

  const estimatedSpreadInr = val * (spreadBps / 10_000);
  const totalChargesInr =
    brokerageInr +
    sttOrRegulatoryInr +
    exchangeAndSebiInr +
    stampDutyInr +
    gstInr +
    estimatedSpreadInr;

  return {
    market,
    orderValueInr: val,
    brokerageInr: round2(brokerageInr),
    sttOrRegulatoryInr: round2(sttOrRegulatoryInr),
    exchangeAndSebiInr: round2(exchangeAndSebiInr),
    stampDutyInr: round2(stampDutyInr),
    gstInr: round2(gstInr),
    estimatedSpreadInr: round2(estimatedSpreadInr),
    totalChargesInr: round2(totalChargesInr),
    effectivePct: (totalChargesInr / val) * 100,
    noteLabel,
  };
}

export function getExecutionGuardrails(market: MarketId, symbol: string): ExecutionGuardrailInfo {
  const sym = symbol.trim().toUpperCase();
  if (market === 'india') {
    if (sym === 'NIFTY50' || sym === 'NIFTY100' || sym === 'NIFTY500') {
      return {
        lotSizeHint: 75,
        lotLabel: 'F&O ref lot',
        spreadBps: 2,
        circuitBandPct: 10,
        amoWhenClosed: true,
      };
    }
    if (sym === 'SENSEX') {
      return {
        lotSizeHint: 20,
        lotLabel: 'F&O ref lot',
        spreadBps: 2,
        circuitBandPct: 10,
        amoWhenClosed: true,
      };
    }
    return {
      lotSizeHint: null,
      lotLabel: null,
      spreadBps: 2,
      circuitBandPct: 20,
      amoWhenClosed: true,
    };
  }
  if (market === 'us') {
    return { lotSizeHint: null, lotLabel: null, spreadBps: 3, circuitBandPct: 10, amoWhenClosed: true };
  }
  if (market === 'forex') {
    return { lotSizeHint: 1000, lotLabel: 'micro lot', spreadBps: 1.5, circuitBandPct: null, amoWhenClosed: true };
  }
  return { lotSizeHint: null, lotLabel: null, spreadBps: 4, circuitBandPct: null, amoWhenClosed: false };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

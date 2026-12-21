import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Calculator,
  Gauge,
  Layers,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { MarketAsset } from '../types/market.ts';
import { formatInr, formatNativeAssetPrice } from '../utils/formatters.ts';

interface GrowwDeltaPanelsProps {
  asset: MarketAsset;
  hasPrice: boolean;
  defaultTab?: PanelTab;
  onSelectLimitPrice: (side: 'BUY' | 'SELL', priceNative: number) => void;
}

type PanelTab = 'groww' | 'delta_depth' | 'options';

const LEVERAGE_OPTIONS = [1, 2, 5, 10, 20, 25, 50, 100];

function formatPriceByAsset(asset: MarketAsset, price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '—';
  if (asset.isSimulatedIndex) {
    return price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return formatNativeAssetPrice({ ...asset, priceNative: price });
}

function getPriceStep(asset: MarketAsset, price: number): number {
  if (asset.market === 'forex') return asset.symbol.includes('JPY') ? 0.01 : 0.0005;
  if (price >= 50000) return 25;
  if (price >= 10000) return 5;
  if (price >= 2000) return 1;
  if (price >= 200) return 0.5;
  if (price >= 20) return 0.1;
  if (price >= 1) return 0.02;
  return Math.max(price * 0.001, 0.0001);
}

function getStrikeStep(asset: MarketAsset, spot: number): number {
  const sym = asset.symbol.toUpperCase();
  if (sym.includes('BTC')) return 1000;
  if (sym.includes('ETH')) return 50;
  if (sym.includes('NIFTY') && !sym.includes('100') && !sym.includes('500')) return 50;
  if (sym.includes('SENSEX')) return 100;
  if (asset.market === 'forex') return spot >= 50 ? 0.5 : 0.005;
  if (spot >= 10000) return 100;
  if (spot >= 2000) return 50;
  if (spot >= 500) return 10;
  if (spot >= 100) return 5;
  if (spot >= 20) return 1;
  return Number(Math.max(spot * 0.02, 0.1).toFixed(2));
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export const GrowwDeltaPanels: React.FC<GrowwDeltaPanelsProps> = ({
  asset,
  hasPrice,
  defaultTab = 'delta_depth',
  onSelectLimitPrice,
}) => {
  const [activeTab, setActiveTab] = useState<PanelTab>(defaultTab);

  // Groww Returns / SIP Calculator state
  const [investMode, setInvestMode] = useState<'SIP' | 'LUMPSUM'>('SIP');
  const [investAmount, setInvestAmount] = useState<number>(10000);
  const [expectedReturnPct, setExpectedReturnPct] = useState<number>(12);
  const [years, setYears] = useState<number>(5);

  // Delta Futures & Leverage Calculator state
  const [futSide, setFutSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [leverage, setLeverage] = useState<number>(10);
  const [marginInr, setMarginInr] = useState<number>(10000);

  // Option Chain selected contract simulator
  const [selectedOption, setSelectedOption] = useState<{
    type: 'CE' | 'PE';
    strike: number;
    premium: number;
  } | null>(null);
  const [optionLots, setOptionLots] = useState<number>(1);

  const spot = hasPrice ? asset.priceNative : 0;
  const fxRate =
    asset.nativeCurrency === 'INR' || spot <= 0 ? 1 : asset.priceInr / spot;

  // Range Bars (Groww-style Day & 52W)
  const dayLow = asset.dayLow > 0 ? Math.min(asset.dayLow, spot || asset.dayLow) : spot * 0.985;
  const dayHigh = asset.dayHigh > 0 ? Math.max(asset.dayHigh, spot || asset.dayHigh) : spot * 1.015;
  const dayPct = dayHigh > dayLow ? Math.max(0, Math.min(100, ((spot - dayLow) / (dayHigh - dayLow)) * 100)) : 50;

  const hasReal52w = Boolean(asset.week52High && asset.week52Low && asset.week52High > asset.week52Low);
  const w52Low = hasReal52w ? asset.week52Low! : spot * 0.78;
  const w52High = hasReal52w ? asset.week52High! : spot * 1.24;
  const w52Pct = w52High > w52Low ? Math.max(0, Math.min(100, ((spot - w52Low) / (w52High - w52Low)) * 100)) : 50;

  // SIP / Lumpsum calculation
  const calcResult = useMemo(() => {
    const r = expectedReturnPct / 100;
    if (investMode === 'LUMPSUM') {
      const invested = investAmount;
      const future = invested * Math.pow(1 + r, years);
      return { invested, estReturn: future - invested, total: future };
    }
    const monthlyRate = r / 12;
    const months = years * 12;
    const invested = investAmount * months;
    const future =
      monthlyRate > 0
        ? investAmount * ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate) * (1 + monthlyRate)
        : invested;
    return { invested, estReturn: future - invested, total: future };
  }, [investMode, investAmount, expectedReturnPct, years]);

  // Delta Futures metrics
  const positionSizeInr = marginInr * leverage;
  const maintMarginBuffer = 0.005; // 0.5% simulated maintenance margin
  const liqDistancePct = Math.max(0.2, (1 / leverage - maintMarginBuffer) * 100);
  const estLiqPrice =
    spot > 0
      ? futSide === 'LONG'
        ? spot * (1 - liqDistancePct / 100)
        : spot * (1 + liqDistancePct / 100)
      : 0;
  const estFeeInr = positionSizeInr * 0.0005; // 0.05% taker fee estimate
  const estQty = spot > 0 && fxRate > 0 ? positionSizeInr / (spot * fxRate) : 0;

  // Simulated Order Book / Market Depth anchored to real live spot price
  const orderBook = useMemo(() => {
    if (spot <= 0) return { asks: [], bids: [], spread: 0, maxQty: 1 };
    const step = getPriceStep(asset, spot);
    const seedBase = Math.round(spot * 100) + asset.symbol.length * 37;
    const asks: Array<{ price: number; qty: number; total: number }> = [];
    const bids: Array<{ price: number; qty: number; total: number }> = [];
    let askCum = 0;
    let bidCum = 0;
    for (let i = 1; i <= 7; i++) {
      const aQty = Number((0.4 + seededRand(seedBase + i * 11) * 9.5 * (1 + i * 0.12)).toFixed(asset.market === 'crypto' || asset.market === 'bitcoin' ? 3 : 0)) || 1;
      askCum += aQty;
      asks.push({
        price: Number((spot + step * i).toFixed(asset.market === 'forex' ? 4 : 2)),
        qty: aQty,
        total: Number(askCum.toFixed(2)),
      });
      const bQty = Number((0.4 + seededRand(seedBase + i * 17 + 99) * 9.5 * (1 + i * 0.12)).toFixed(asset.market === 'crypto' || asset.market === 'bitcoin' ? 3 : 0)) || 1;
      bidCum += bQty;
      bids.push({
        price: Number((spot - step * i).toFixed(asset.market === 'forex' ? 4 : 2)),
        qty: bQty,
        total: Number(bidCum.toFixed(2)),
      });
    }
    return {
      asks: asks.reverse(),
      bids,
      spread: step * 2,
      maxQty: Math.max(askCum, bidCum, 1),
    };
  }, [asset, spot]);

  // Simulated Option Chain (Call | Strike | Put) centered on ATM strike
  const optionChain = useMemo(() => {
    if (spot <= 0) return [];
    const step = getStrikeStep(asset, spot);
    const atm = Math.round(spot / step) * step;
    const baseIv = asset.market === 'bitcoin' || asset.market === 'crypto' ? 58 : asset.market === 'forex' ? 9 : 16;
    const rows = [];
    for (let k = -4; k <= 4; k++) {
      const strike = Number((atm + k * step).toFixed(asset.market === 'forex' ? 4 : 2));
      const moneyness = (spot - strike) / spot;
      const dist = Math.abs(k);
      const timeVal = spot * (baseIv / 100) * 0.08 * Math.exp(-dist * 0.22);
      const callIntrinsic = Math.max(0, spot - strike);
      const putIntrinsic = Math.max(0, strike - spot);
      const callLtp = Number(Math.max(step * 0.02, callIntrinsic + timeVal).toFixed(asset.market === 'forex' ? 4 : 2));
      const putLtp = Number(Math.max(step * 0.02, putIntrinsic + timeVal).toFixed(asset.market === 'forex' ? 4 : 2));
      const callDelta = Number(Math.max(0.05, Math.min(0.95, 0.5 + moneyness * 4.5)).toFixed(2));
      const putDelta = Number((callDelta - 1).toFixed(2));
      const iv = Number((baseIv + dist * 1.4).toFixed(1));
      rows.push({
        strike,
        isAtm: k === 0,
        callLtp,
        putLtp,
        callDelta,
        putDelta,
        iv,
      });
    }
    return rows;
  }, [asset, spot]);

  if (!hasPrice || spot <= 0) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      {/* Mode Switcher Tabs: Groww | Delta Futures & Depth | Option Chain */}
      <div className="p-2 border-b border-slate-200 bg-slate-50 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveTab('groww')}
          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            activeTab === 'groww'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          Groww Overview & SIP
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('delta_depth')}
          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            activeTab === 'delta_depth'
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <Gauge className="w-3.5 h-3.5" />
          Delta Futures & Depth
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('options')}
          className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
            activeTab === 'options'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          Option Chain (Practice)
        </button>
      </div>

      {/* TAB 1: GROWW OVERVIEW (DAY/52W RANGE BARS + SIP/LUMPSUM CALCULATOR) */}
      {activeTab === 'groww' && (
        <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Performance Range Bars */}
          <div className="space-y-5">
            <div className="space-y-1">
              <h3 className="text-sm font-extrabold text-slate-900">Performance Range</h3>
              <p className="text-xs text-slate-500">
                Today&apos;s and 52-week price position for {asset.symbol}
              </p>
            </div>

            {/* Day Range Bar */}
            <div className="space-y-2 p-4 rounded-xl border border-slate-200 bg-slate-50/60">
              <div className="flex items-center justify-between text-xs">
                <div>
                  <div className="text-[11px] text-slate-500">Today&apos;s Low</div>
                  <div className="font-mono font-bold text-slate-900" dir="ltr">
                    {formatPriceByAsset(asset, dayLow)}
                  </div>
                </div>
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  LTP: {formatPriceByAsset(asset, spot)}
                </span>
                <div className="text-end">
                  <div className="text-[11px] text-slate-500">Today&apos;s High</div>
                  <div className="font-mono font-bold text-slate-900" dir="ltr">
                    {formatPriceByAsset(asset, dayHigh)}
                  </div>
                </div>
              </div>
              <div className="relative h-2 rounded-full bg-slate-200">
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#F23645] via-amber-400 to-[#089981]"
                  style={{ width: `${dayPct}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-slate-900 border-2 border-white shadow"
                  style={{ left: `${dayPct}%` }}
                />
              </div>
            </div>

            {/* 52-Week Range Bar */}
            <div className="space-y-2 p-4 rounded-xl border border-slate-200 bg-slate-50/60">
              <div className="flex items-center justify-between text-xs">
                <div>
                  <div className="text-[11px] text-slate-500">
                    52W Low {!hasReal52w && '(Est.)'}
                  </div>
                  <div className="font-mono font-bold text-slate-900" dir="ltr">
                    {formatPriceByAsset(asset, w52Low)}
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-slate-600">
                  {w52Pct.toFixed(0)}% of range
                </span>
                <div className="text-end">
                  <div className="text-[11px] text-slate-500">
                    52W High {!hasReal52w && '(Est.)'}
                  </div>
                  <div className="font-mono font-bold text-slate-900" dir="ltr">
                    {formatPriceByAsset(asset, w52High)}
                  </div>
                </div>
              </div>
              <div className="relative h-2 rounded-full bg-slate-200">
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-blue-500 to-emerald-500"
                  style={{ width: `${w52Pct}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-blue-700 border-2 border-white shadow"
                  style={{ left: `${w52Pct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Groww-style SIP / Lumpsum Calculator */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Calculator className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-extrabold text-slate-900">Returns Calculator</h3>
              </div>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                {(['SIP', 'LUMPSUM'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setInvestMode(m)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors ${
                      investMode === m ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    {m === 'SIP' ? 'Monthly SIP' : 'One-Time'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-slate-600 font-semibold">
                    {investMode === 'SIP' ? 'Monthly Investment' : 'Total Investment'}
                  </span>
                  <span className="font-mono font-bold text-emerald-700">
                    {formatInr(investAmount, 0)}
                  </span>
                </div>
                <input
                  type="range"
                  min={1000}
                  max={investMode === 'SIP' ? 100000 : 500000}
                  step={1000}
                  value={Math.min(investAmount, investMode === 'SIP' ? 100000 : 500000)}
                  onChange={(e) => setInvestAmount(Number(e.target.value))}
                  className="w-full accent-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-600 font-semibold">Return (p.a.)</span>
                    <span className="font-mono font-bold text-slate-900">{expectedReturnPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={30}
                    step={1}
                    value={expectedReturnPct}
                    onChange={(e) => setExpectedReturnPct(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-600 font-semibold">Time Period</span>
                    <span className="font-mono font-bold text-slate-900">{years} Yr</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={20}
                    step={1}
                    value={years}
                    onChange={(e) => setYears(Number(e.target.value))}
                    className="w-full accent-emerald-600"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Invested</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5" dir="ltr">
                  {formatInr(calcResult.invested, 0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Est. Returns</div>
                <div className="font-mono font-bold text-emerald-600 mt-0.5" dir="ltr">
                  +{formatInr(calcResult.estReturn, 0)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Total Value</div>
                <div className="font-mono font-extrabold text-slate-900 mt-0.5" dir="ltr">
                  {formatInr(calcResult.total, 0)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DELTA EXCHANGE FUTURES LEVERAGE + SIMULATED MARKET DEPTH ORDER BOOK */}
      {activeTab === 'delta_depth' && (
        <div className="p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Simulated Order Book / Market Depth */}
          <div className="rounded-xl border border-slate-200 bg-[#131722] text-slate-100 overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-[#2A2E39] flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold">
                <Activity className="w-3.5 h-3.5 text-blue-400" />
                Order Book (Simulated Depth)
              </div>
              <span className="text-[10px] font-semibold text-slate-400">
                Tap price to set Limit Order
              </span>
            </div>

            <div className="px-3 py-1.5 grid grid-cols-3 text-[10px] font-bold text-slate-400 uppercase border-b border-[#2A2E39]">
              <span>Price</span>
              <span className="text-end">Size</span>
              <span className="text-end">Total</span>
            </div>

            {/* Asks (Sell side - Red) */}
            <div className="divide-y divide-[#1E222D]">
              {orderBook.asks.map((row) => {
                const widthPct = Math.min(100, (row.total / orderBook.maxQty) * 100);
                return (
                  <button
                    key={`ask-${row.price}`}
                    type="button"
                    onClick={() => onSelectLimitPrice('SELL', row.price)}
                    className="relative w-full px-3 py-1.5 grid grid-cols-3 text-[11px] font-mono tabular-nums hover:bg-white/5 transition-colors text-start"
                  >
                    <div
                      className="absolute inset-y-0 right-0 bg-[#F23645]/15 pointer-events-none"
                      style={{ width: `${widthPct}%` }}
                    />
                    <span className="relative text-[#F23645] font-bold" dir="ltr">
                      {formatPriceByAsset(asset, row.price)}
                    </span>
                    <span className="relative text-end text-slate-200">{row.qty}</span>
                    <span className="relative text-end text-slate-400">{row.total}</span>
                  </button>
                );
              })}
            </div>

            {/* Mid LTP Spread Bar */}
            <div className="px-3 py-2 bg-[#1E222D] flex items-center justify-between text-xs font-mono border-y border-[#2A2E39]">
              <span className="font-extrabold text-white" dir="ltr">
                LTP: {formatPriceByAsset(asset, spot)}
              </span>
              <span className="text-[10px] text-slate-400">
                Spread: {formatPriceByAsset(asset, orderBook.spread)}
              </span>
            </div>

            {/* Bids (Buy side - Green) */}
            <div className="divide-y divide-[#1E222D]">
              {orderBook.bids.map((row) => {
                const widthPct = Math.min(100, (row.total / orderBook.maxQty) * 100);
                return (
                  <button
                    key={`bid-${row.price}`}
                    type="button"
                    onClick={() => onSelectLimitPrice('BUY', row.price)}
                    className="relative w-full px-3 py-1.5 grid grid-cols-3 text-[11px] font-mono tabular-nums hover:bg-white/5 transition-colors text-start"
                  >
                    <div
                      className="absolute inset-y-0 right-0 bg-[#089981]/15 pointer-events-none"
                      style={{ width: `${widthPct}%` }}
                    />
                    <span className="relative text-[#089981] font-bold" dir="ltr">
                      {formatPriceByAsset(asset, row.price)}
                    </span>
                    <span className="relative text-end text-slate-200">{row.qty}</span>
                    <span className="relative text-end text-slate-400">{row.total}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Delta Exchange Futures Leverage & Liquidation Calculator */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Futures Leverage Calculator
                </h3>
                <p className="text-[11px] text-slate-500">
                  Delta-style simulated margin &amp; liquidation preview
                </p>
              </div>
              <div className="flex items-center gap-1 p-0.5 bg-slate-200/80 rounded-lg">
                <button
                  type="button"
                  onClick={() => setFutSide('LONG')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1 ${
                    futSide === 'LONG' ? 'bg-[#089981] text-white' : 'text-slate-700'
                  }`}
                >
                  <TrendingUp className="w-3 h-3" /> Long
                </button>
                <button
                  type="button"
                  onClick={() => setFutSide('SHORT')}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1 ${
                    futSide === 'SHORT' ? 'bg-[#F23645] text-white' : 'text-slate-700'
                  }`}
                >
                  <TrendingDown className="w-3 h-3" /> Short
                </button>
              </div>
            </div>

            {/* Leverage Selector Pills */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">Leverage</span>
                <span className="font-mono font-extrabold text-blue-700">{leverage}x</span>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                {LEVERAGE_OPTIONS.map((lev) => (
                  <button
                    key={lev}
                    type="button"
                    onClick={() => setLeverage(lev)}
                    className={`py-1.5 rounded-lg text-[11px] font-bold font-mono transition-colors ${
                      leverage === lev
                        ? 'bg-blue-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {lev}x
                  </button>
                ))}
              </div>
            </div>

            {/* Margin Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">Virtual Margin (₹)</span>
                <div className="flex items-center gap-1">
                  {[5000, 10000, 25000, 50000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setMarginInr(amt)}
                      className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      ₹{amt / 1000}K
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="number"
                min={100}
                step={500}
                value={marginInr}
                onChange={(e) => setMarginInr(Math.max(100, Number(e.target.value) || 0))}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {/* Key Risk Output Cards */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <div className="text-[11px] text-slate-500">Position Size</div>
                <div className="font-mono font-extrabold text-slate-900 mt-0.5" dir="ltr">
                  {formatInr(positionSizeInr, 0)}
                </div>
                <div className="text-[10px] text-slate-400 font-mono">
                  ≈ {estQty.toFixed(asset.market === 'crypto' || asset.market === 'bitcoin' ? 4 : 2)} {asset.symbol}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-red-50 border border-red-200">
                <div className="text-[11px] text-red-700 font-semibold flex items-center gap-1">
                  <ShieldAlert className="w-3 h-3" /> Est. Liquidation
                </div>
                <div className="font-mono font-extrabold text-red-700 mt-0.5" dir="ltr">
                  {formatPriceByAsset(asset, estLiqPrice)}
                </div>
                <div className="text-[10px] text-red-600 font-mono">
                  {futSide === 'LONG' ? '-' : '+'}
                  {liqDistancePct.toFixed(2)}% from LTP
                </div>
              </div>
            </div>

            {/* Scenario P&L Ladder */}
            <div className="grid grid-cols-4 gap-1.5 text-center text-[11px] font-mono">
              {[-5, -2, 2, 5].map((movePct) => {
                const signedMove = futSide === 'LONG' ? movePct : -movePct;
                const pnl = positionSizeInr * (signedMove / 100) - estFeeInr;
                const isProfit = pnl >= 0;
                return (
                  <div
                    key={movePct}
                    className={`p-2 rounded-lg border ${
                      isProfit
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-800'
                    }`}
                  >
                    <div className="text-[10px] font-bold">
                      {movePct > 0 ? `+${movePct}%` : `${movePct}%`}
                    </div>
                    <div className="font-extrabold mt-0.5" dir="ltr">
                      {pnl >= 0 ? '+' : ''}
                      {formatInr(pnl, 0)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PRACTICE OPTION CHAIN (DELTA / GROWW F&O STYLE) */}
      {activeTab === 'options' && (
        <div className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {asset.symbol} Practice Option Chain
              </h3>
              <p className="text-[11px] text-slate-500">
                Educational Call / Put pricing preview centered around live spot ({formatPriceByAsset(asset, spot)}). Tap any LTP to simulate payoff.
              </p>
            </div>
            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
              Simulated Estimates
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead>
                <tr className="bg-slate-100 text-[10px] uppercase text-slate-600 font-sans">
                  <th className="py-2 px-2 text-start text-emerald-700">Call Δ</th>
                  <th className="py-2 px-2 text-end text-emerald-700">Call LTP</th>
                  <th className="py-2 px-2 text-center bg-slate-200 text-slate-900">Strike</th>
                  <th className="py-2 px-2 text-start text-red-700">Put LTP</th>
                  <th className="py-2 px-2 text-end text-red-700">Put Δ</th>
                  <th className="py-2 px-2 text-end hidden sm:table-cell">IV %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {optionChain.map((row) => (
                  <tr
                    key={row.strike}
                    className={row.isAtm ? 'bg-blue-50/80 font-bold' : 'hover:bg-slate-50'}
                  >
                    <td className="py-2 px-2 text-slate-600">{row.callDelta}</td>
                    <td className="py-1.5 px-2 text-end">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedOption({ type: 'CE', strike: row.strike, premium: row.callLtp })
                        }
                        className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold border border-emerald-200"
                      >
                        {formatPriceByAsset(asset, row.callLtp)}
                      </button>
                    </td>
                    <td className="py-2 px-2 text-center bg-slate-50 font-extrabold text-slate-900">
                      {formatPriceByAsset(asset, row.strike)}
                      {row.isAtm && (
                        <span className="ms-1 text-[9px] font-sans px-1 py-0.5 rounded bg-blue-600 text-white">
                          ATM
                        </span>
                      )}
                    </td>
                    <td className="py-1.5 px-2 text-start">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedOption({ type: 'PE', strike: row.strike, premium: row.putLtp })
                        }
                        className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-800 font-bold border border-red-200"
                      >
                        {formatPriceByAsset(asset, row.putLtp)}
                      </button>
                    </td>
                    <td className="py-2 px-2 text-end text-slate-600">{row.putDelta}</td>
                    <td className="py-2 px-2 text-end text-slate-500 hidden sm:table-cell">
                      {row.iv}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Interactive Selected Contract Payoff Card */}
          {selectedOption && (
            <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-slate-900">
                  {asset.symbol} {formatPriceByAsset(asset, selectedOption.strike)}{' '}
                  <span
                    className={
                      selectedOption.type === 'CE' ? 'text-emerald-700' : 'text-red-700'
                    }
                  >
                    {selectedOption.type === 'CE' ? 'CALL (CE)' : 'PUT (PE)'}
                  </span>{' '}
                  @ {formatPriceByAsset(asset, selectedOption.premium)}
                </div>
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-slate-600 font-semibold">Qty/Lots:</span>
                  {[1, 2, 5, 10].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setOptionLots(n)}
                      className={`px-2 py-0.5 rounded font-bold ${
                        optionLots === n
                          ? 'bg-blue-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-700'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                <div className="p-2.5 rounded-lg bg-white border border-blue-100">
                  <div className="text-[10px] font-sans text-slate-500">Max Loss (Premium)</div>
                  <div className="font-extrabold text-red-700 mt-0.5">
                    {formatInr(selectedOption.premium * fxRate * optionLots, 2)}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-blue-100">
                  <div className="text-[10px] font-sans text-slate-500">Breakeven</div>
                  <div className="font-extrabold text-slate-900 mt-0.5">
                    {formatPriceByAsset(
                      asset,
                      selectedOption.type === 'CE'
                        ? selectedOption.strike + selectedOption.premium
                        : selectedOption.strike - selectedOption.premium
                    )}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white border border-blue-100">
                  <div className="text-[10px] font-sans text-slate-500">Max Profit</div>
                  <div className="font-extrabold text-emerald-700 mt-0.5">
                    {selectedOption.type === 'CE' ? 'Unlimited' : 'Strike − Prem'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CandlestickChart,
  Clock,
  Flame,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { MarketAsset, MarketIndex } from '../types/market.ts';
import {
  formatInr,
  formatNativeAssetPrice,
  formatSignedPercent,
  formatUsd,
  indexToSimulatedAsset,
} from '../utils/formatters.ts';
import { AiSignalInlineBadge } from './AiSignalsPanel.tsx';
import { getFxGlobalSessions, getLiveMarketSession } from '../utils/marketHours.ts';

function useLiveTickMs(): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return nowMs;
}

/* =====================================================================
   1. INDIAN MARKET — ZERODHA KITE / GROWW STYLE PULSE STRIP
   Crisp white surface, Kite Blue (#387ED1) & Sell Red (#EB5B3C)
   ===================================================================== */
export const IndiaKitePulseStrip: React.FC<{
  indices: MarketIndex[];
  onTrade: (asset: MarketAsset, side: 'BUY' | 'SELL') => void;
  onOpenChart: (asset: MarketAsset) => void;
}> = ({ indices, onTrade, onOpenChart }) => {
  const nowMs = useLiveTickMs();
  const indiaSession = useMemo(() => getLiveMarketSession('india', nowMs), [nowMs]);
  if (indices.length === 0) return null;
  return (
    <section className="space-y-2.5" aria-label="Indian Benchmark Indices">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-extrabold ${
              indiaSession.tone === 'emerald'
                ? 'bg-emerald-50 text-[#00B386]'
                : indiaSession.tone === 'amber'
                  ? 'bg-amber-50 text-amber-700'
                  : 'bg-slate-100 text-slate-600'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                indiaSession.tone === 'emerald'
                  ? 'bg-[#00B386] animate-pulse'
                  : indiaSession.tone === 'amber'
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-slate-400'
              }`}
            />
            {indiaSession.shortLabel}
          </span>
          <span className="text-[#0F172A]">NSE / BSE: 9:15 AM – 3:30 PM IST</span>
          <span className="hidden md:inline text-[#64748B] font-semibold">
            · Pre-Open 9:00–9:15 AM · Post-Close 3:30–4:00 PM
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#334155]" dir="ltr">
          <Clock className="w-3 h-3 text-[#64748B]" />
          <span className="font-bold">{indiaSession.liveClockText}</span>
          <span className="text-[#387ED1] font-sans font-bold">· {indiaSession.countdownText}</span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs sm:text-sm font-extrabold text-[#0F172A] tracking-tight">
          Market Pulse · NSE / BSE Indices
        </h2>
        <span className="text-[11px] font-medium text-[#64748B]">
          Kite-Style Instant B/S Desk
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {indices.slice(0, 4).map((rawIdx) => {
          const sim = indexToSimulatedAsset(rawIdx);
          const up = rawIdx.changePercent >= 0;
          return (
            <div
              key={rawIdx.indexId}
              className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-2xs hover:border-[#387ED1]/60 transition-colors space-y-2.5"
            >
              <button
                type="button"
                onClick={() => onOpenChart(sim)}
                className="w-full text-start space-y-1"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-extrabold text-[#0F172A] truncate" dir="ltr">
                    {rawIdx.name}
                  </span>
                  <span className="text-[10px] font-bold text-[#64748B] shrink-0">
                    {rawIdx.exchange}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums" dir="ltr">
                  <span className="text-base sm:text-lg font-extrabold text-[#0F172A]">
                    {rawIdx.value.toLocaleString('en-IN', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </span>
                  <span
                    className={`text-[11px] font-bold inline-flex items-center gap-0.5 ${
                      up ? 'text-[#00B386]' : 'text-[#EB5B3C]'
                    }`}
                  >
                    {up ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                    {formatSignedPercent(rawIdx.changePercent)}
                  </span>
                </div>
              </button>
              <AiSignalInlineBadge asset={sim} surface="light" />
              <div className="flex items-center gap-1.5 pt-1 border-t border-[#F1F5F9]">
                <button
                  type="button"
                  onClick={() => onTrade(sim, 'BUY')}
                  className="flex-1 h-8 rounded-lg bg-[#387ED1] hover:bg-[#2B6CB0] text-white text-[11px] font-extrabold transition-colors"
                >
                  B · Buy
                </button>
                <button
                  type="button"
                  onClick={() => onTrade(sim, 'SELL')}
                  className="flex-1 h-8 rounded-lg bg-[#EB5B3C] hover:bg-[#D94A2B] text-white text-[11px] font-extrabold transition-colors"
                >
                  S · Sell
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChart(sim)}
                  aria-label={`Chart ${rawIdx.name}`}
                  className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[#387ED1] inline-flex items-center justify-center"
                >
                  <CandlestickChart className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

/* =====================================================================
   2. US MARKET — WEBULL / IBKR WALL STREET INDEX DECK
   Midnight Navy (#0E182B), Cobalt Blue (#2563EB), Electric Lime (#22C55E)
   ===================================================================== */
export const UsWallStPulseStrip: React.FC<{
  indices: MarketIndex[];
  usdInrRate: number;
  sessionLabel?: string;
  isOpen?: boolean;
  onTrade: (asset: MarketAsset, side: 'BUY' | 'SELL') => void;
  onOpenChart: (asset: MarketAsset) => void;
}> = ({ indices, usdInrRate, onTrade, onOpenChart }) => {
  const nowMs = useLiveTickMs();
  const usSession = useMemo(() => getLiveMarketSession('us', nowMs), [nowMs]);
  return (
    <section className="space-y-3" aria-label="Wall Street Benchmark Strip">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1E3252] bg-[#0B1528] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-[11px] sm:text-xs font-bold text-[#F8FAFC]">
          <span className="text-[#60A5FA]">NYSE / NASDAQ</span>
          <span className="text-[#475569]">·</span>
          <span
            className={
              usSession.tone === 'emerald'
                ? 'text-[#22C55E]'
                : usSession.tone === 'amber'
                  ? 'text-amber-400'
                  : 'text-[#94A3B8]'
            }
          >
            {usSession.shortLabel}
          </span>
          <span className="text-[#475569]">·</span>
          <span className="text-[#CBD5E1] font-mono tabular-nums" dir="ltr">
            {usSession.sessionHoursNative} ({usSession.sessionHoursIst})
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono tabular-nums text-[#8BA3C7]" dir="ltr">
          <span className="text-[#F8FAFC] font-bold">{usSession.liveClockText}</span>
          <span className="text-[#60A5FA] font-sans font-bold">{usSession.countdownText}</span>
          <span className="hidden sm:inline">· 1 USD = ₹{usdInrRate.toFixed(2)}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {indices.slice(0, 3).map((idx) => {
          const sim = indexToSimulatedAsset(idx, usdInrRate);
          const up = idx.changePercent >= 0;
          return (
            <div
              key={idx.indexId}
              className="rounded-xl border border-[#1E3252] bg-gradient-to-br from-[#0E182B] to-[#11203A] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold text-[#60A5FA]">{idx.exchange}</div>
                  <div className="text-sm font-extrabold text-white">{idx.name}</div>
                </div>
                <span
                  className={`text-xs font-extrabold font-mono tabular-nums inline-flex items-center gap-0.5 ${
                    up ? 'text-[#22C55E]' : 'text-[#F87171]'
                  }`}
                  dir="ltr"
                >
                  {up ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                  {formatSignedPercent(idx.changePercent)}
                </span>
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums text-white" dir="ltr">
                {idx.value.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <AiSignalInlineBadge asset={sim} surface="dark" />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onTrade(sim, 'BUY')}
                  className="flex-1 h-8 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold"
                >
                  Long
                </button>
                <button
                  type="button"
                  onClick={() => onTrade(sim, 'SELL')}
                  className="flex-1 h-8 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold"
                >
                  Short
                </button>
                <button
                  type="button"
                  onClick={() => onOpenChart(sim)}
                  className="h-8 px-2.5 rounded-lg border border-[#2C4773] bg-[#0B1528] hover:bg-[#162849] text-[#93C5FD] text-xs font-bold inline-flex items-center gap-1"
                >
                  <CandlestickChart className="w-3.5 h-3.5" />
                  Chart
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

/* =====================================================================
   3. BITCOIN — SOVEREIGN BTC VAULT TERMINAL
   Pure Obsidian Black (#070709) + Bitcoin Orange (#F7931A)
   ===================================================================== */
export const BitcoinVaultHero: React.FC<{
  btc: MarketAsset;
  usdInrRate: number;
  wsConnected: boolean;
  onTrade: (side: 'BUY' | 'SELL') => void;
  onOpenFullChart: () => void;
}> = ({ btc, usdInrRate, wsConnected, onTrade, onOpenFullChart }) => {
  const up = (btc.changePercent ?? 0) >= 0;
  const priceUsd = btc.priceUsd || btc.priceNative;
  const low = btc.dayLow || priceUsd * 0.97;
  const high = btc.dayHigh || priceUsd * 1.03;
  const rangePct = high > low ? Math.max(2, Math.min(98, ((priceUsd - low) / (high - low)) * 100)) : 50;

  return (
    <section className="rounded-2xl border border-[#3F2A12] bg-gradient-to-br from-[#0B0B0F] via-[#130E08] to-[#0B0B0F] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
            <span className="text-[#F7931A]">BITCOIN · BTC</span>
            <span className="text-[#52525B]">·</span>
            <span className={wsConnected ? 'text-[#10B981]' : 'text-[#A1A1AA]'}>
              {wsConnected ? 'Live Stream' : 'Delayed Spot'}
            </span>
            <span className="text-[#52525B]">·</span>
            <span className="text-[#A1A1AA] font-mono">1 USD = ₹{usdInrRate.toFixed(2)}</span>
          </div>

          <div className="flex flex-wrap items-baseline gap-3 font-mono tabular-nums" dir="ltr">
            <span className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              {formatUsd(priceUsd)}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 text-sm font-extrabold ${
                up ? 'text-[#10B981]' : 'text-[#EF4444]'
              }`}
            >
              {up ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
              {formatSignedPercent(btc.changePercent)}
            </span>
          </div>

          <div className="text-sm font-bold font-mono tabular-nums text-[#FBBF24]" dir="ltr">
            {formatInr(btc.priceInr)} <span className="text-xs font-normal text-[#A1A1AA]">(BTC/INR)</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => onTrade('BUY')}
            className="flex-1 sm:flex-initial min-h-[42px] px-5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-extrabold transition-colors"
          >
            LONG BTC
          </button>
          <button
            type="button"
            onClick={() => onTrade('SELL')}
            className="flex-1 sm:flex-initial min-h-[42px] px-5 rounded-xl bg-[#EF4444] hover:bg-[#DC2626] text-white text-xs font-extrabold transition-colors"
          >
            SHORT BTC
          </button>
          <button
            type="button"
            onClick={onOpenFullChart}
            className="min-h-[42px] px-4 rounded-xl bg-[#F7931A] hover:bg-[#E07F0E] text-[#09090B] text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <CandlestickChart className="w-4 h-4" />
            Full Chart
          </button>
        </div>
      </div>

      <AiSignalInlineBadge asset={btc} surface="dark" showLevels />

      {/* 24h Range Meter */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#A1A1AA]" dir="ltr">
          <span>24h Low: {formatUsd(low)}</span>
          <span className="text-[#F7931A] font-bold">24h Price Range</span>
          <span>24h High: {formatUsd(high)}</span>
        </div>
        <div className="h-2 w-full rounded-full bg-[#27272A] overflow-hidden relative">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#EF4444] via-[#F7931A] to-[#10B981]"
            style={{ width: `${rangePct}%` }}
          />
        </div>
      </div>

      {/* Sovereign Supply Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
        <div className="rounded-xl border border-[#27272A] bg-[#0B0B0F] p-2.5">
          <div className="text-[10.5px] text-[#71717A]">Max Supply Cap</div>
          <div className="text-xs sm:text-sm font-extrabold font-mono text-[#F7931A] mt-0.5">
            21,000,000 BTC
          </div>
        </div>
        <div className="rounded-xl border border-[#27272A] bg-[#0B0B0F] p-2.5">
          <div className="text-[10.5px] text-[#71717A]">Market Cap</div>
          <div className="text-xs sm:text-sm font-extrabold font-mono text-white mt-0.5">
            {btc.marketCapLabel || '—'}
          </div>
        </div>
        <div className="rounded-xl border border-[#27272A] bg-[#0B0B0F] p-2.5">
          <div className="text-[10.5px] text-[#71717A]">24h Volume</div>
          <div className="text-xs sm:text-sm font-extrabold font-mono text-white mt-0.5">
            {btc.volumeLabel || '—'}
          </div>
        </div>
        <div className="rounded-xl border border-[#27272A] bg-[#0B0B0F] p-2.5">
          <div className="text-[10.5px] text-[#71717A]">Block Reward</div>
          <div className="text-xs sm:text-sm font-extrabold font-mono text-[#FBBF24] mt-0.5">
            3.125 BTC
          </div>
        </div>
      </div>
    </section>
  );
};

/* =====================================================================
   4. CRYPTO EXCHANGE — BINANCE / BYBIT PRO ALTCOIN BOARD
   Carbon Charcoal (#0B0E11) + Exchange Gold (#F0B90B) + #0ECB81 / #F6465D
   ===================================================================== */
export const CryptoExchangePulseBoard: React.FC<{
  assets: MarketAsset[];
  currency: 'INR' | 'USD';
  onSelectChart: (asset: MarketAsset) => void;
  onTrade: (asset: MarketAsset, side: 'BUY' | 'SELL') => void;
}> = ({ assets, currency, onSelectChart, onTrade }) => {
  const [boardTab, setBoardTab] = useState<'hot' | 'gainers' | 'losers'>('hot');

  const ranked = useMemo(() => {
    const clean = assets.filter((a) => a.symbol.toUpperCase() !== 'BTC' && a.priceNative > 0);
    if (boardTab === 'gainers') {
      return [...clean].sort((a, b) => (b.changePercent ?? 0) - (a.changePercent ?? 0)).slice(0, 6);
    }
    if (boardTab === 'losers') {
      return [...clean].sort((a, b) => (a.changePercent ?? 0) - (b.changePercent ?? 0)).slice(0, 6);
    }
    return clean.slice(0, 6);
  }, [assets, boardTab]);

  if (ranked.length === 0) return null;

  return (
    <section className="rounded-2xl border border-[#2B3139] bg-[#161A1E] p-4 space-y-3" aria-label="Altcoin Exchange Leaderboard">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'hot', label: 'Hot Altcoins', icon: Flame },
              { id: 'gainers', label: 'Top Gainers', icon: TrendingUp },
              { id: 'losers', label: 'Top Losers', icon: TrendingDown },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = boardTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setBoardTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#F0B90B] text-[#0B0E11]'
                    : 'bg-[#1E2329] text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
        <span className="text-[10.5px] font-mono text-[#848E9C]">
          BTC Isolated in Vault App
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {ranked.map((coin) => {
          const up = (coin.changePercent ?? 0) >= 0;
          const display = currency === 'INR' ? formatInr(coin.priceInr) : formatNativeAssetPrice(coin);
          return (
            <div
              key={coin.assetId}
              className="rounded-xl border border-[#2B3139] bg-[#0B0E11] px-3 py-2.5 flex items-center justify-between gap-2"
            >
              <button
                type="button"
                onClick={() => onSelectChart(coin)}
                className="text-start min-w-0 flex-1"
              >
                <div className="text-xs font-extrabold text-[#EAECEF] truncate" dir="ltr">
                  {coin.symbol}
                  <span className="text-[10px] font-semibold text-[#848E9C]">/{currency === 'INR' ? 'INR' : 'USDT'}</span>
                </div>
                <div className="text-sm font-extrabold font-mono tabular-nums text-white mt-0.5" dir="ltr">
                  {display}
                </div>
                <AiSignalInlineBadge asset={coin} surface="dark" className="mt-1" />
              </button>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span
                  className={`text-[11px] font-extrabold font-mono tabular-nums px-1.5 py-0.5 rounded ${
                    up ? 'bg-[#0ECB81]/15 text-[#0ECB81]' : 'bg-[#F6465D]/15 text-[#F6465D]'
                  }`}
                  dir="ltr"
                >
                  {formatSignedPercent(coin.changePercent)}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onTrade(coin, 'BUY')}
                    className="px-2 py-0.5 rounded bg-[#0ECB81] text-[#0B0E11] text-[10px] font-extrabold"
                  >
                    Long
                  </button>
                  <button
                    type="button"
                    onClick={() => onTrade(coin, 'SELL')}
                    className="px-2 py-0.5 rounded bg-[#F6465D] text-white text-[10px] font-extrabold"
                  >
                    Short
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

/* =====================================================================
   5. FOREX DESK — METATRADER 5 / INTERBANK TWO-SIDED BID/ASK BOARD
   Steel Slate (#0B1320) + Institutional Cyan (#06B6D4) + Global FX Sessions
   ===================================================================== */
export const ForexMt5QuoteBoard: React.FC<{
  pairs: MarketAsset[];
  onTrade: (asset: MarketAsset, side: 'BUY' | 'SELL') => void;
  onOpenChart: (asset: MarketAsset) => void;
}> = ({ pairs, onTrade, onOpenChart }) => {
  const nowMs = useLiveTickMs();
  const fxSession = useMemo(() => getLiveMarketSession('forex', nowMs), [nowMs]);
  const sessions = useMemo(() => getFxGlobalSessions(nowMs), [nowMs]);
  const displayPairs = pairs.filter((p) => p.priceNative > 0).slice(0, 6);

  if (displayPairs.length === 0) return null;

  return (
    <section className="space-y-3" aria-label="Interbank FX Bid Ask Quote Board">
      {/* Global FX Sessions Strip with Real DST Local Clocks & IST Windows */}
      <div className="rounded-xl border border-[#1E3A4C] bg-[#0D1726] px-3.5 py-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#67E8F9]">
            <Clock className="w-3.5 h-3.5" />
            Global FX Sessions · {fxSession.shortLabel} ({fxSession.sessionHoursIst})
          </span>
          <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]" dir="ltr">
            {fxSession.istClockText} · <span className="text-[#22D3EE] font-sans font-bold">{fxSession.countdownText}</span>
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
          {sessions.map((s) => (
            <div
              key={s.name}
              className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-1.5 ${
                s.isOpen
                  ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#ECFDF5]'
                  : 'border-[#1E3A4C] bg-[#0B1320] text-[#64748B]'
              }`}
            >
              <div className="min-w-0">
                <div className="font-extrabold truncate">{s.name}</div>
                <div className="text-[9.5px] font-mono opacity-80 truncate" dir="ltr">
                  {s.hoursIst}
                </div>
              </div>
              <div className="text-end shrink-0 font-mono tabular-nums" dir="ltr">
                <div className={`text-[10px] font-extrabold ${s.isOpen ? 'text-[#10B981]' : 'text-[#64748B]'}`}>
                  {s.isOpen ? 'OPEN' : 'OFF'}
                </div>
                <div className="text-[10px] opacity-90">{s.localTime}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* MT5-Style Two-Sided Bid / Ask Quote Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {displayPairs.map((pair) => {
          const isJpyOrInr = pair.symbol.includes('JPY') || pair.symbol.includes('INR');
          const decimals = isJpyOrInr ? 3 : 5;
          const pipSize = isJpyOrInr ? 0.01 : 0.0001;
          const spreadPips = pair.symbol.includes('INR') ? 2.0 : 1.1;
          const bid = pair.priceNative - (spreadPips * pipSize) / 2;
          const ask = pair.priceNative + (spreadPips * pipSize) / 2;
          const up = (pair.changePercent ?? 0) >= 0;

          const formatPip = (val: number) => {
            const full = val.toFixed(decimals);
            return {
              head: full.slice(0, -3),
              pips: full.slice(-3, -1),
              frac: full.slice(-1),
            };
          };
          const bParts = formatPip(bid);
          const aParts = formatPip(ask);

          return (
            <div
              key={pair.assetId}
              className="rounded-xl border border-[#1E3A4C] bg-[#121D30] p-3 space-y-2.5"
            >
              <button
                type="button"
                onClick={() => onOpenChart(pair)}
                className="w-full flex items-center justify-between gap-2 text-start"
              >
                <div>
                  <span className="text-sm font-extrabold text-white" dir="ltr">
                    {pair.symbol}
                  </span>
                  <span className="ms-2 text-[10px] font-mono text-[#7DA2B8]">
                    Spread {spreadPips.toFixed(1)}
                  </span>
                </div>
                <span
                  className={`text-[11px] font-extrabold font-mono tabular-nums ${
                    up ? 'text-[#10B981]' : 'text-[#F43F5E]'
                  }`}
                  dir="ltr"
                >
                  {formatSignedPercent(pair.changePercent)}
                </span>
              </button>

              <AiSignalInlineBadge asset={pair} surface="dark" />

              <div className="grid grid-cols-2 gap-1.5" dir="ltr">
                <button
                  type="button"
                  onClick={() => onTrade(pair, 'SELL')}
                  className="rounded-lg bg-[#F43F5E]/15 hover:bg-[#F43F5E]/25 border border-[#F43F5E]/40 py-2 px-2 text-start transition-colors"
                >
                  <div className="text-[9.5px] font-bold text-[#FDA4AF]">SELL · BID</div>
                  <div className="font-mono tabular-nums text-white font-bold leading-none mt-1">
                    <span className="text-xs opacity-80">{bParts.head}</span>
                    <span className="text-lg font-extrabold text-[#FDA4AF]">{bParts.pips}</span>
                    <sup className="text-[10px] opacity-80">{bParts.frac}</sup>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onTrade(pair, 'BUY')}
                  className="rounded-lg bg-[#0EA5E9]/15 hover:bg-[#0EA5E9]/25 border border-[#0EA5E9]/40 py-2 px-2 text-start transition-colors"
                >
                  <div className="text-[9.5px] font-bold text-[#7DD3FC]">BUY · ASK</div>
                  <div className="font-mono tabular-nums text-white font-bold leading-none mt-1">
                    <span className="text-xs opacity-80">{aParts.head}</span>
                    <span className="text-lg font-extrabold text-[#7DD3FC]">{aParts.pips}</span>
                    <sup className="text-[10px] opacity-80">{aParts.frac}</sup>
                  </div>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

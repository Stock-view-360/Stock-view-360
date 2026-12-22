import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Clock } from 'lucide-react';
import { useTrading } from '../context/TradingContext.tsx';
import type { MarketAsset } from '../types/market.ts';
import {
  formatNativeAssetPrice,
  formatSignedPercent,
  indexToSimulatedAsset,
} from '../utils/formatters.ts';
import { getLiveMarketSession } from '../utils/marketHours.ts';

interface LiveTickerStripProps {
  onSelectAsset: (asset: MarketAsset) => void;
}

interface TickerItem {
  id: string;
  symbol: string;
  displayPrice: string;
  changePct: number;
  asset: MarketAsset;
}

export const LiveTickerStrip: React.FC<LiveTickerStripProps> = ({ onSelectAsset }) => {
  const { feeds, allAssetsMap } = useTrading();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const indiaSession = useMemo(() => getLiveMarketSession('india', nowMs), [nowMs]);

  const items = useMemo<TickerItem[]>(() => {
    const out: TickerItem[] = [];

    // Indian benchmark indices (NIFTY 50, SENSEX)
    const indiaIndices = feeds.india?.indices || [];
    for (const idx of indiaIndices.slice(0, 2)) {
      const a = indexToSimulatedAsset(idx);
      out.push({
        id: `idx_${idx.symbol}`,
        symbol: idx.symbol,
        displayPrice: idx.value.toLocaleString('en-IN', { maximumFractionDigits: 2 }),
        changePct: idx.changePercent || 0,
        asset: a,
      });
    }

    // Bitcoin
    const btcRaw = feeds.bitcoin?.assets?.[0];
    if (btcRaw) {
      const btc = allAssetsMap.get(btcRaw.assetId) || btcRaw;
      if (btc.priceNative > 0) {
        out.push({
          id: btc.assetId,
          symbol: 'BTC/USD',
          displayPrice: formatNativeAssetPrice(btc),
          changePct: btc.changePercent || 0,
          asset: btc,
        });
      }
    }

    // Top Crypto
    for (const raw of (feeds.crypto?.assets || []).slice(0, 4)) {
      const a = allAssetsMap.get(raw.assetId) || raw;
      if (a.symbol === 'BTC' || a.priceNative <= 0) continue;
      out.push({
        id: a.assetId,
        symbol: a.symbol,
        displayPrice: formatNativeAssetPrice(a),
        changePct: a.changePercent || 0,
        asset: a,
      });
    }

    // Top Indian Stocks
    for (const raw of (feeds.india?.assets || []).slice(0, 3)) {
      const a = allAssetsMap.get(raw.assetId) || raw;
      if (a.priceNative <= 0) continue;
      out.push({
        id: a.assetId,
        symbol: a.symbol,
        displayPrice: formatNativeAssetPrice(a),
        changePct: a.changePercent || 0,
        asset: a,
      });
    }

    // Top US Stocks
    for (const raw of (feeds.us?.assets || []).slice(0, 3)) {
      const a = allAssetsMap.get(raw.assetId) || raw;
      if (a.priceNative <= 0) continue;
      out.push({
        id: a.assetId,
        symbol: a.symbol,
        displayPrice: formatNativeAssetPrice(a),
        changePct: a.changePercent || 0,
        asset: a,
      });
    }

    // Top Forex
    for (const raw of (feeds.forex?.assets || []).slice(0, 2)) {
      const a = allAssetsMap.get(raw.assetId) || raw;
      if (a.priceNative <= 0) continue;
      out.push({
        id: a.assetId,
        symbol: a.symbol,
        displayPrice: formatNativeAssetPrice(a),
        changePct: a.changePercent || 0,
        asset: a,
      });
    }

    return out;
  }, [feeds, allAssetsMap]);

  if (items.length === 0) return null;

  // Duplicate list for seamless infinite scrolling ticker loop
  const looped = [...items, ...items];

  return (
    <div
      className="sv360-ticker-wrap w-full overflow-hidden border-b border-[#262d3d] bg-[#0b0e11] text-slate-100 select-none flex items-center"
      dir="ltr"
    >
      <div
        className="shrink-0 z-10 px-2.5 py-1.5 bg-[#131722] border-r border-[#262d3d] inline-flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums font-bold"
        title={`${indiaSession.statusText} · ${indiaSession.countdownText}`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            indiaSession.tone === 'emerald'
              ? 'bg-[#089981] animate-pulse'
              : indiaSession.tone === 'amber'
                ? 'bg-amber-400 animate-pulse'
                : 'bg-slate-500'
          }`}
        />
        <Clock className="w-3 h-3 text-slate-400 hidden sm:block" />
        <span className="text-slate-100">{indiaSession.liveClockText}</span>
        <span
          className={`hidden sm:inline px-1 py-0.5 rounded text-[9.5px] font-sans font-extrabold ${
            indiaSession.tone === 'emerald'
              ? 'bg-emerald-500/15 text-[#089981]'
              : indiaSession.tone === 'amber'
                ? 'bg-amber-500/15 text-amber-400'
                : 'bg-slate-700/60 text-slate-300'
          }`}
        >
          NSE {indiaSession.shortLabel}
        </span>
      </div>
      <div className="overflow-hidden flex-1">
        <div className="sv360-ticker-track">
        {looped.map((item, i) => {
          const isUp = item.changePct >= 0;
          return (
            <button
              key={`${item.id}_${i}`}
              type="button"
              onClick={() => onSelectAsset(item.asset)}
              className="px-3.5 py-1.5 inline-flex items-center gap-2 text-[11px] font-mono tabular-nums whitespace-nowrap border-r border-[#1f2533] hover:bg-white/5 transition-colors"
            >
              <span className="font-sans font-bold text-slate-200">{item.symbol}</span>
              <span className="font-semibold text-white">{item.displayPrice}</span>
              <span
                className={`inline-flex items-center font-bold ${
                  isUp ? 'text-[#089981]' : 'text-[#F23645]'
                }`}
              >
                {isUp ? (
                  <ArrowUpRight className="w-3 h-3" />
                ) : (
                  <ArrowDownRight className="w-3 h-3" />
                )}
                {formatSignedPercent(item.changePct)}
              </span>
            </button>
          );
        })}
        </div>
      </div>
    </div>
  );
};

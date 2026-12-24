import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Flame } from 'lucide-react';
import type { MarketAsset, MarketId } from '../types/market.ts';
import { formatNativeAssetPrice, formatSignedPercent } from '../utils/formatters.ts';
import { LiveTickFlash } from './LiveTickValue.tsx';

type MosaicFilter = 'all' | MarketId;

interface MarketHeatMosaicProps {
  assets: MarketAsset[];
  onSelectAsset: (asset: MarketAsset) => void;
}

const FILTER_TABS: Array<{ id: MosaicFilter; label: string }> = [
  { id: 'all', label: 'All 5' },
  { id: 'india', label: 'India' },
  { id: 'us', label: 'US' },
  { id: 'bitcoin', label: 'Bitcoin' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'forex', label: 'Forex' },
];

const MARKET_SHORT_TAG: Record<MarketId, string> = {
  india: 'IN',
  us: 'US',
  bitcoin: 'BTC',
  crypto: 'ALT',
  forex: 'FX',
};

function getHeatTone(pct: number): string {
  if (pct >= 2.5) return 'bg-emerald-700 text-white border-emerald-500/60 hover:bg-emerald-600';
  if (pct >= 0.9) return 'bg-emerald-600/85 text-white border-emerald-400/40 hover:bg-emerald-600';
  if (pct > 0.08) return 'bg-emerald-950/90 text-emerald-100 border-emerald-500/35 hover:bg-emerald-900';
  if (pct <= -2.5) return 'bg-rose-700 text-white border-rose-500/60 hover:bg-rose-600';
  if (pct <= -0.9) return 'bg-rose-600/85 text-white border-rose-400/40 hover:bg-rose-600';
  if (pct < -0.08) return 'bg-rose-950/90 text-rose-100 border-rose-500/35 hover:bg-rose-900';
  return 'bg-slate-800/90 text-slate-100 border-slate-600/50 hover:bg-slate-700';
}

export const MarketHeatMosaic: React.FC<MarketHeatMosaicProps> = ({
  assets,
  onSelectAsset,
}) => {
  const [filter, setFilter] = useState<MosaicFilter>('all');

  const uniqueAssets = useMemo(() => {
    const map = new Map<string, MarketAsset>();
    for (const a of assets) {
      if (!a || !a.assetId || !(a.priceNative > 0)) continue;
      if (filter !== 'all' && a.market !== filter) continue;
      if (!map.has(a.assetId)) map.set(a.assetId, a);
    }
    return Array.from(map.values())
      .sort((a, b) => Math.abs(b.changePercent ?? 0) - Math.abs(a.changePercent ?? 0))
      .slice(0, 18);
  }, [assets, filter]);

  const breadth = useMemo(() => {
    let adv = 0;
    let dec = 0;
    let flat = 0;
    let topUp: MarketAsset | null = null;
    let topDown: MarketAsset | null = null;
    for (const a of uniqueAssets) {
      const pct = a.changePercent ?? 0;
      if (pct > 0.05) adv++;
      else if (pct < -0.05) dec++;
      else flat++;
      if (!topUp || pct > (topUp.changePercent ?? -Infinity)) topUp = a;
      if (!topDown || pct < (topDown.changePercent ?? Infinity)) topDown = a;
    }
    const total = Math.max(1, adv + dec + flat);
    return {
      adv,
      dec,
      flat,
      advPct: (adv / total) * 100,
      decPct: (dec / total) * 100,
      topUp,
      topDown,
    };
  }, [uniqueAssets]);

  if (assets.length === 0) return null;

  return (
    <section
      aria-label="Live Cross-Market Heat Mosaic"
      className="sv360-observatory-surface rounded-2xl border border-slate-800/90 p-4 sm:p-5 text-white space-y-4 overflow-hidden"
    >
      {/* Header + Segmented Market Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400 shrink-0" />
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-white">
              Live Market Heat Mosaic
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-time cross-market strength map · Tap any tile to open its full chart terminal
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-900/80 border border-slate-700/60 overflow-x-auto no-scrollbar max-w-full">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
                filter === tab.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Real Advance / Decline Breadth Ribbon */}
      {uniqueAssets.length > 0 && (
        <div className="sv360-glass-cell rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px]">
          <div className="flex items-center gap-3 min-w-[200px] flex-1">
            <span className="font-semibold text-slate-300 shrink-0">Breadth</span>
            <div className="flex-1 h-2 rounded-full bg-slate-700/70 overflow-hidden flex">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${breadth.advPct}%` }}
              />
              <div
                className="h-full bg-rose-500 transition-all duration-300 ms-auto"
                style={{ width: `${breadth.decPct}%` }}
              />
            </div>
            <span className="font-mono tabular-nums shrink-0" dir="ltr">
              <span className="text-emerald-400 font-bold">{breadth.adv} Up</span>
              <span className="text-slate-500 mx-1.5">·</span>
              <span className="text-rose-400 font-bold">{breadth.dec} Down</span>
            </span>
          </div>

          <div className="flex items-center gap-3 font-mono tabular-nums shrink-0" dir="ltr">
            {breadth.topUp && (breadth.topUp.changePercent ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => onSelectAsset(breadth.topUp as MarketAsset)}
                className="text-emerald-300 hover:text-emerald-200 font-bold whitespace-nowrap"
              >
                Leader: {breadth.topUp.symbol} {formatSignedPercent(breadth.topUp.changePercent)}
              </button>
            )}
            {breadth.topDown && (breadth.topDown.changePercent ?? 0) < 0 && (
              <button
                type="button"
                onClick={() => onSelectAsset(breadth.topDown as MarketAsset)}
                className="text-rose-300 hover:text-rose-200 font-bold whitespace-nowrap"
              >
                Laggard: {breadth.topDown.symbol} {formatSignedPercent(breadth.topDown.changePercent)}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Treemap-Style Heat Grid */}
      {uniqueAssets.length === 0 ? (
        <div className="sv360-glass-cell rounded-xl py-8 text-center text-xs text-slate-400">
          Waiting for live market quotes in this filter.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {uniqueAssets.map((asset, idx) => {
            const pct = asset.changePercent ?? 0;
            const isUp = pct >= 0;
            const isFeaturedMover = idx < 2 && uniqueAssets.length >= 6;
            return (
              <button
                key={asset.assetId}
                type="button"
                onClick={() => onSelectAsset(asset)}
                className={`${
                  isFeaturedMover ? 'sm:col-span-2 lg:col-span-2 min-h-[104px]' : 'min-h-[86px]'
                } rounded-xl border p-3 text-start flex flex-col justify-between transition-all duration-150 active:scale-[0.98] ${getHeatTone(
                  pct
                )}`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span
                    className={`${isFeaturedMover ? 'text-sm sm:text-base' : 'text-xs sm:text-sm'} font-extrabold tracking-tight truncate`}
                    dir="ltr"
                  >
                    {asset.symbol}
                  </span>
                  <span className="text-[10px] font-semibold opacity-75 shrink-0" dir="ltr">
                    {MARKET_SHORT_TAG[asset.market]}
                  </span>
                </div>

                <div className="space-y-0.5 w-full font-mono tabular-nums" dir="ltr">
                  <div className="text-[11px] opacity-90 truncate">
                    <LiveTickFlash value={asset.priceNative} tone="dark">
                      {formatNativeAssetPrice(asset)}
                    </LiveTickFlash>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`${
                        isFeaturedMover ? 'text-sm sm:text-base' : 'text-xs'
                      } font-extrabold inline-flex items-center gap-0.5`}
                    >
                      {isUp ? (
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {formatSignedPercent(pct)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};

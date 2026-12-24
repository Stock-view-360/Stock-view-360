import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, TrendingUp } from 'lucide-react';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { getFallbackChart } from '../lib/clientMarketFallback.ts';
import type { ChartFeedResponse, ChartPoint, ChartTimeframe, MarketId } from '../types/market.ts';

interface MarketSeriesConfig {
  id: MarketId;
  label: string;
  symbol: string;
  currency: 'INR' | 'USD';
  color: string;
}

const SERIES_LIST: MarketSeriesConfig[] = [
  { id: 'india', label: 'NIFTY 50', symbol: 'NIFTY50', currency: 'INR', color: '#10B981' },
  { id: 'us', label: 'NASDAQ', symbol: 'NASDAQ', currency: 'USD', color: '#38BDF8' },
  { id: 'bitcoin', label: 'BTC', symbol: 'BTC', currency: 'USD', color: '#F59E0B' },
  { id: 'crypto', label: 'ETH', symbol: 'ETH', currency: 'USD', color: '#A78BFA' },
  { id: 'forex', label: 'EUR/USD', symbol: 'EUR/USD', currency: 'USD', color: '#2DD4BF' },
];

const RANGE_OPTIONS: ChartTimeframe[] = ['1D', '1W', '1M', '3M', '1Y'];

interface SeriesState {
  id: MarketId;
  points: Array<{ t: number; pct: number }>;
  latestPct: number;
}

interface MarketCompareRadarProps {
  onOpenMarket: (market: MarketId) => void;
}

export const MarketCompareRadar: React.FC<MarketCompareRadarProps> = ({ onOpenMarket }) => {
  const [range, setRange] = useState<ChartTimeframe>('1M');
  const [enabled, setEnabled] = useState<Record<MarketId, boolean>>({
    india: true,
    us: true,
    bitcoin: true,
    crypto: true,
    forex: true,
  });
  const [seriesMap, setSeriesMap] = useState<Partial<Record<MarketId, SeriesState>>>({});
  const [loading, setLoading] = useState(true);
  const [hoverFrac, setHoverFrac] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const fetchAllSeries = useCallback(async (tf: ChartTimeframe) => {
    setLoading(true);
    const next: Partial<Record<MarketId, SeriesState>> = {};
    await Promise.all(
      SERIES_LIST.map(async (cfg) => {
        try {
          let data: ChartFeedResponse | null = null;
          if (hasConfiguredBackend()) {
            const res = await fetch(
              apiUrl(`/api/chart/${cfg.id}/${encodeURIComponent(cfg.symbol)}?range=${tf}&currency=${cfg.currency}`)
            );
            if (res.ok) {
              const json = (await res.json()) as ChartFeedResponse;
              if (json && Array.isArray(json.points) && json.points.length >= 2) {
                data = json;
              }
            }
          }
          if (!data) {
            data = await getFallbackChart(cfg.id, cfg.symbol, tf, cfg.currency);
          }
          const valid: ChartPoint[] = Array.isArray(data?.points)
            ? data.points.filter((p) => p && Number.isFinite(p.close) && p.close > 0)
            : [];
          if (valid.length >= 2) {
            const base = valid[0].close;
            const norm = valid.map((p) => ({
              t: p.timestamp,
              pct: ((p.close - base) / base) * 100,
            }));
            next[cfg.id] = {
              id: cfg.id,
              points: norm,
              latestPct: norm[norm.length - 1].pct,
            };
          }
        } catch {
          // Skip unavailable series honestly
        }
      })
    );
    setSeriesMap(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetchAllSeries(range);
  }, [range, fetchAllSeries]);

  const rankedSeries = useMemo(() => {
    return SERIES_LIST.map((cfg) => {
      const s = seriesMap[cfg.id];
      let displayPct = s?.latestPct ?? null;
      if (s && s.points.length >= 2 && hoverFrac !== null) {
        const idx = Math.max(0, Math.min(s.points.length - 1, Math.round(hoverFrac * (s.points.length - 1))));
        displayPct = s.points[idx].pct;
      }
      return { cfg, series: s, displayPct };
    }).sort((a, b) => (b.displayPct ?? -Infinity) - (a.displayPct ?? -Infinity));
  }, [seriesMap, hoverFrac]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const box = containerRef.current;
    if (!canvas || !box) return;

    const draw = () => {
      const rect = box.getBoundingClientRect();
      const W = Math.max(240, Math.round(rect.width));
      const H = 220;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, W, H);

      const padL = 10;
      const padR = 54;
      const padT = 14;
      const padB = 20;
      const plotW = Math.max(100, W - padL - padR);
      const plotH = Math.max(80, H - padT - padB);

      let minPct = -1;
      let maxPct = 1;
      for (const cfg of SERIES_LIST) {
        if (!enabled[cfg.id]) continue;
        const s = seriesMap[cfg.id];
        if (!s) continue;
        for (const pt of s.points) {
          if (pt.pct < minPct) minPct = pt.pct;
          if (pt.pct > maxPct) maxPct = pt.pct;
        }
      }
      const span = Math.max(0.5, maxPct - minPct);
      minPct -= span * 0.12;
      maxPct += span * 0.12;
      const fullSpan = maxPct - minPct;
      const toY = (v: number) => padT + ((maxPct - v) / fullSpan) * plotH;

      // Subtle horizontal gridlines + right axis labels
      ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (let g = 0; g <= 4; g++) {
        const val = minPct + (fullSpan * g) / 4;
        const y = Math.round(toY(val)) + 0.5;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(W - padR, y);
        ctx.stroke();
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(`${val >= 0 ? '+' : ''}${val.toFixed(1)}%`, W - padR + 6, y);
      }

      // Highlight 0.0% baseline clearly
      if (minPct <= 0 && maxPct >= 0) {
        const zeroY = Math.round(toY(0)) + 0.5;
        ctx.save();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(padL, zeroY);
        ctx.lineTo(W - padR, zeroY);
        ctx.stroke();
        ctx.restore();
      }

      // Plot normalized % series lines
      for (const cfg of SERIES_LIST) {
        if (!enabled[cfg.id]) continue;
        const s = seriesMap[cfg.id];
        if (!s || s.points.length < 2) continue;

        ctx.strokeStyle = cfg.color;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < s.points.length; i++) {
          const frac = i / (s.points.length - 1);
          const x = padL + frac * plotW;
          const y = toY(s.points[i].pct);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();

        // Endpoint dot
        const lastX = padL + plotW;
        const lastY = toY(s.latestPct);
        ctx.fillStyle = cfg.color;
        ctx.beginPath();
        ctx.arc(lastX, lastY, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Hover crosshair line & synced nodes
      if (hoverFrac !== null) {
        const hx = Math.round(padL + hoverFrac * plotW) + 0.5;
        ctx.save();
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(hx, padT);
        ctx.lineTo(hx, padT + plotH);
        ctx.stroke();
        ctx.restore();

        for (const cfg of SERIES_LIST) {
          if (!enabled[cfg.id]) continue;
          const s = seriesMap[cfg.id];
          if (!s || s.points.length < 2) continue;
          const idx = Math.max(0, Math.min(s.points.length - 1, Math.round(hoverFrac * (s.points.length - 1))));
          const hy = toY(s.points[idx].pct);
          ctx.fillStyle = '#070B14';
          ctx.beginPath();
          ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = cfg.color;
          ctx.beginPath();
          ctx.arc(hx, hy, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    return () => ro.disconnect();
  }, [seriesMap, enabled, hoverFrac]);

  const handlePointer = (clientX: number) => {
    const box = containerRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    const padL = 10;
    const padR = 54;
    const plotW = Math.max(100, rect.width - padL - padR);
    const frac = Math.max(0, Math.min(1, (clientX - rect.left - padL) / plotW));
    setHoverFrac(frac);
  };

  const toggleSeries = (id: MarketId) => {
    setEnabled((prev) => {
      const activeCount = Object.values(prev).filter(Boolean).length;
      if (prev[id] && activeCount <= 1) return prev;
      return { ...prev, [id]: !prev[id] };
    });
  };

  const leader = rankedSeries.find((r) => r.displayPct !== null && enabled[r.cfg.id]);

  return (
    <section
      aria-label="5-Market Relative Strength Radar"
      className="sv360-observatory-surface rounded-2xl border border-slate-800/90 p-4 sm:p-5 text-white space-y-3.5 overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-white">
              5-Market Relative Strength Radar
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            Normalized % return comparison · NIFTY 50 vs NASDAQ vs BTC vs ETH vs EUR/USD
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 p-1 rounded-xl bg-slate-900/80 border border-slate-700/60">
            {RANGE_OPTIONS.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setRange(tf)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                  range === tf ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void fetchAllSeries(range)}
            disabled={loading}
            aria-label="Refresh comparison radar"
            className="min-w-[34px] min-h-[34px] rounded-xl bg-slate-900/80 border border-slate-700/60 text-slate-300 hover:text-white flex items-center justify-center"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Synchronized Ranked Series Toggle Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {rankedSeries.map(({ cfg, displayPct }) => {
            const isOn = enabled[cfg.id];
            return (
              <button
                key={cfg.id}
                type="button"
                onClick={() => toggleSeries(cfg.id)}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono tabular-nums inline-flex items-center gap-1.5 transition-all ${
                  isOn
                    ? 'bg-slate-900/90 border-slate-600/80 text-white'
                    : 'bg-slate-900/30 border-slate-800 text-slate-500 opacity-60'
                }`}
                dir="ltr"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: cfg.color }}
                />
                <span className="font-sans font-bold">{cfg.label}</span>
                {displayPct !== null && (
                  <span
                    className={
                      displayPct >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'
                    }
                  >
                    {displayPct >= 0 ? '+' : ''}
                    {displayPct.toFixed(2)}%
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {leader && leader.displayPct !== null && (
          <button
            type="button"
            onClick={() => onOpenMarket(leader.cfg.id)}
            className="text-[11px] font-bold text-emerald-300 hover:text-emerald-200 whitespace-nowrap shrink-0"
          >
            Open {leader.cfg.label} Terminal →
          </button>
        )}
      </div>

      {/* High-DPI Normalized Canvas */}
      <div
        ref={containerRef}
        className="relative w-full h-[220px] rounded-xl bg-slate-950/55 border border-slate-800/80 overflow-hidden cursor-crosshair touch-none"
        onMouseMove={(e) => handlePointer(e.clientX)}
        onMouseLeave={() => setHoverFrac(null)}
        onTouchStart={(e) => {
          if (e.touches[0]) handlePointer(e.touches[0].clientX);
        }}
        onTouchMove={(e) => {
          if (e.touches[0]) handlePointer(e.touches[0].clientX);
        }}
        onTouchEnd={() => setHoverFrac(null)}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />
        {loading && Object.keys(seriesMap).length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
            Loading 5-market performance curves...
          </div>
        )}
      </div>
    </section>
  );
};

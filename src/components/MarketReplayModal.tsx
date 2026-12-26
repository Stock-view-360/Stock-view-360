import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';
import { getProLabels } from '../utils/proLabels.ts';
import { apiUrl, hasConfiguredBackend } from '../lib/apiBase.ts';
import { getFallbackChart } from '../lib/clientMarketFallback.ts';
import type { ChartPoint, ChartTimeframe, MarketId } from '../types/market.ts';

interface MarketReplayModalProps {
  marketId: MarketId;
  symbol: string;
  currency: 'INR' | 'USD' | 'FX';
  assetName?: string;
  onClose: () => void;
}

interface ReplayTrade {
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  entryBar: number;
  qty: number;
}

const REPLAY_TFS: ChartTimeframe[] = ['1m', '5m', '15m', '1h', '1D'];

export const MarketReplayModal: React.FC<MarketReplayModalProps> = ({
  marketId,
  symbol,
  currency,
  assetName,
  onClose,
}) => {
  const [tf, setTf] = useState<ChartTimeframe>('5m');
  const [bars, setBars] = useState<ChartPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cursor, setCursor] = useState(60);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<0.5 | 1 | 2 | 4>(1);
  const [position, setPosition] = useState<ReplayTrade | null>(null);
  const [realizedPnl, setRealizedPnl] = useState(0);
  const [tradeCount, setTradeCount] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError('');
    setPlaying(false);
    setPosition(null);
    try {
      let data: { points?: ChartPoint[] } | null = null;
      if (hasConfiguredBackend()) {
        try {
          const res = await fetch(
            apiUrl(`/api/chart/${marketId}/${encodeURIComponent(symbol)}?range=${tf}&currency=${currency}`)
          );
          if (res.ok) data = (await res.json()) as { points?: ChartPoint[] };
        } catch {
          data = null;
        }
      }
      if (!data?.points || data.points.length < 15) {
        data = await getFallbackChart(marketId, symbol, tf, currency);
      }
      const clean = (data.points || []).filter(
        (p) =>
          p &&
          Number.isFinite(p.open) &&
          Number.isFinite(p.high) &&
          Number.isFinite(p.low) &&
          Number.isFinite(p.close)
      );
      if (clean.length < 20) {
        setError('Not enough historical candles available for replay.');
        setBars([]);
      } else {
        setBars(clean);
        // Start ~45% into history so the user immediately has plenty of room to practice stepping forward
        setCursor(Math.max(30, Math.min(clean.length - 20, Math.floor(clean.length * 0.55))));
      }
    } catch {
      setError('Could not load historical candles.');
      setBars([]);
    } finally {
      setLoading(false);
    }
  }, [marketId, symbol, tf, currency]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!playing || bars.length === 0) return;
    const ms = Math.round(900 / speed);
    const id = window.setInterval(() => {
      setCursor((prev) => {
        if (prev >= bars.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, ms);
    return () => window.clearInterval(id);
  }, [playing, speed, bars.length]);

  const currentBar = bars[cursor];
  const visibleSlice = useMemo(() => {
    if (bars.length === 0) return [];
    const end = cursor + 1;
    const start = Math.max(0, end - 72);
    return bars.slice(start, end);
  }, [bars, cursor]);

  const unrealizedPnl = useMemo(() => {
    if (!position || !currentBar) return 0;
    const diff =
      position.side === 'LONG'
        ? currentBar.close - position.entryPrice
        : position.entryPrice - currentBar.close;
    return diff * position.qty;
  }, [position, currentBar]);

  // Draw crisp candlestick replay chart + SMA20 + entry line
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || visibleSlice.length === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(260, Math.floor(rect.width));
    const h = Math.max(220, Math.floor(rect.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Obsidian canvas background
    ctx.fillStyle = '#0A0F1A';
    ctx.fillRect(0, 0, w, h);

    const padL = 8;
    const padR = 68;
    const padT = 16;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    let minP = Infinity;
    let maxP = -Infinity;
    for (const p of visibleSlice) {
      if (p.low < minP) minP = p.low;
      if (p.high > maxP) maxP = p.high;
    }
    if (position) {
      minP = Math.min(minP, position.entryPrice);
      maxP = Math.max(maxP, position.entryPrice);
    }
    const span = Math.max(1e-6, maxP - minP);
    const pad = span * 0.08;
    const lo = minP - pad;
    const hi = maxP + pad;
    const yOf = (price: number) => padT + ((hi - price) / (hi - lo)) * plotH;

    // Grid lines & right price axis
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 1;
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#94A3B8';
    ctx.textAlign = 'left';
    for (let i = 0; i <= 4; i++) {
      const y = Math.round(padT + (plotH * i) / 4) + 0.5;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      const val = hi - ((hi - lo) * i) / 4;
      ctx.fillText(
        currency === 'FX' ? val.toFixed(4) : val.toLocaleString('en-IN', { maximumFractionDigits: 1 }),
        w - padR + 6,
        y + 3
      );
    }

    // Candles
    const step = plotW / Math.max(visibleSlice.length, 1);
    const bodyW = Math.max(2, Math.floor(step * 0.68));
    visibleSlice.forEach((p, idx) => {
      const cx = Math.round(padL + idx * step + step / 2) + 0.5;
      const isUp = p.close >= p.open;
      const color = isUp ? '#10B981' : '#F43F5E';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(p.high));
      ctx.lineTo(cx, yOf(p.low));
      ctx.stroke();
      const yO = yOf(p.open);
      const yC = yOf(p.close);
      const top = Math.min(yO, yC);
      const bh = Math.max(1.5, Math.abs(yC - yO));
      ctx.fillRect(cx - bodyW / 2, top, bodyW, bh);
    });

    // SMA 20 overlay
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < visibleSlice.length; i++) {
      if (i < 19) continue;
      let sum = 0;
      for (let j = i - 19; j <= i; j++) sum += visibleSlice[j].close;
      const x = padL + i * step + step / 2;
      const y = yOf(sum / 20);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    // Entry line when in a replay practice trade
    if (position) {
      const yE = yOf(position.entryPrice);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = position.side === 'LONG' ? '#38BDF8' : '#FB923C';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padL, yE);
      ctx.lineTo(w - padR, yE);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = position.side === 'LONG' ? '#0284C7' : '#EA580C';
      ctx.fillRect(w - padR + 2, yE - 8, padR - 4, 16);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 9.5px ui-monospace, monospace';
      ctx.fillText(position.side, w - padR + 6, yE + 3);
    }

    // Current bar price marker
    const last = visibleSlice[visibleSlice.length - 1];
    const yL = yOf(last.close);
    ctx.fillStyle = last.close >= last.open ? '#10B981' : '#F43F5E';
    ctx.fillRect(w - padR + 2, yL - 8, padR - 4, 16);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 9.5px ui-monospace, monospace';
    ctx.fillText(
      currency === 'FX' ? last.close.toFixed(4) : last.close.toLocaleString('en-IN', { maximumFractionDigits: 1 }),
      w - padR + 5,
      yL + 3
    );

    // Date label on bottom
    ctx.fillStyle = '#94A3B8';
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(visibleSlice[0].label, padL, h - 8);
    ctx.textAlign = 'right';
    ctx.fillText(last.label, w - padR, h - 8);
  }, [visibleSlice, position, currency]);

  const handleReplayTrade = (side: 'LONG' | 'SHORT') => {
    if (!currentBar) return;
    if (position) {
      // Close existing replay position first
      setRealizedPnl((p) => p + unrealizedPnl);
      setTradeCount((c) => c + 1);
      if (position.side === side) {
        setPosition(null);
        return;
      }
    }
    setPosition({ side, entryPrice: currentBar.close, entryBar: cursor, qty: 1 });
  };

  const handleCloseReplayPos = () => {
    if (!position) return;
    setRealizedPnl((p) => p + unrealizedPnl);
    setTradeCount((c) => c + 1);
    setPosition(null);
  };

  const { language } = useLanguage();
  const L = getProLabels(language);
  const pricePrefix = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : '';
  const fmtPnl = (v: number) =>
    `${v >= 0 ? '+' : '-'}${pricePrefix}${Math.abs(v).toLocaleString('en-IN', {
      minimumFractionDigits: currency === 'FX' ? 4 : 2,
      maximumFractionDigits: currency === 'FX' ? 4 : 2,
    })}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-xs p-2 sm:p-4">
      <div className="w-full max-w-4xl max-h-[94vh] flex flex-col rounded-2xl border border-white/15 bg-[#0F172A] text-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/10 bg-[#0A0F1A]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-extrabold uppercase tracking-wide">
              {L.replayTitle}
            </span>
            <span className="text-sm font-extrabold truncate" dir="ltr">
              {symbol} {assetName ? `· ${assetName}` : ''}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {REPLAY_TFS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setTf(item)}
                className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                  tf === item ? 'bg-blue-600 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {item}
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Replay"
              className="ms-1 p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Chart Body */}
        <div className="relative flex-1 min-h-[260px] bg-[#0A0F1A]">
          {loading ? (
            <div className="h-[300px] flex items-center justify-center text-xs text-slate-400">
              Loading real historical candles…
            </div>
          ) : error ? (
            <div className="h-[300px] flex items-center justify-center text-xs text-red-400 px-4 text-center">
              {error}
            </div>
          ) : (
            <canvas ref={canvasRef} className="w-full h-[300px] sm:h-[360px] block" />
          )}

          {currentBar && (
            <div className="absolute top-2 left-3 flex flex-wrap items-center gap-2 text-[10.5px] font-mono tabular-nums bg-[#0A0F1A]/85 px-2.5 py-1 rounded-lg border border-white/10">
              <span className="text-slate-400">{currentBar.label}</span>
              <span>O:{currentBar.open.toFixed(currency === 'FX' ? 4 : 2)}</span>
              <span className="text-emerald-400">H:{currentBar.high.toFixed(currency === 'FX' ? 4 : 2)}</span>
              <span className="text-rose-400">L:{currentBar.low.toFixed(currency === 'FX' ? 4 : 2)}</span>
              <span className="font-bold">C:{currentBar.close.toFixed(currency === 'FX' ? 4 : 2)}</span>
            </div>
          )}
        </div>

        {/* Playback Controls + Practice Order Bar */}
        <div className="p-3 sm:p-4 border-t border-white/10 bg-[#0F172A] space-y-3">
          {/* Timeline scrubber */}
          {bars.length > 0 && (
            <div className="flex items-center gap-3">
              <span className="text-[10.5px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                Bar {cursor + 1}/{bars.length}
              </span>
              <input
                type="range"
                min={20}
                max={Math.max(20, bars.length - 1)}
                value={cursor}
                onChange={(e) => {
                  setPlaying(false);
                  setCursor(Number(e.target.value));
                }}
                className="flex-1 accent-amber-500"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Step / Play / Speed */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setCursor((c) => Math.max(20, c - 1));
                }}
                aria-label="Previous candle"
                className="min-h-[36px] min-w-[36px] rounded-xl bg-white/10 hover:bg-white/20 inline-flex items-center justify-center"
              >
                <SkipBack className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className="min-h-[36px] px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {playing ? L.pause : L.play}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setCursor((c) => Math.min(bars.length - 1, c + 1));
                }}
                aria-label="Next candle"
                className="min-h-[36px] min-w-[36px] rounded-xl bg-white/10 hover:bg-white/20 inline-flex items-center justify-center"
              >
                <SkipForward className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1 ms-1">
                {([0.5, 1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-bold font-mono ${
                      speed === s ? 'bg-white text-slate-950' : 'bg-white/5 text-slate-300'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setPosition(null);
                  setRealizedPnl(0);
                  setTradeCount(0);
                  setCursor(Math.max(30, Math.min(bars.length - 20, Math.floor(bars.length * 0.55))));
                }}
                title="Reset Replay"
                className="p-2 rounded-xl bg-white/5 hover:bg-white/15 text-slate-300"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Isolated Replay-Only Practice Trading */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-[11px] font-mono tabular-nums text-end me-1">
                <span className="text-slate-400">Replay P&amp;L ({tradeCount}): </span>
                <span className={realizedPnl + unrealizedPnl >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                  {fmtPnl(realizedPnl + unrealizedPnl)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleReplayTrade('LONG')}
                className="min-h-[36px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                {L.practiceBuy}
              </button>
              <button
                type="button"
                onClick={() => handleReplayTrade('SHORT')}
                className="min-h-[36px] px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                {L.practiceSell}
              </button>
              {position && (
                <button
                  type="button"
                  onClick={handleCloseReplayPos}
                  className="min-h-[36px] px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  {L.close} ({fmtPnl(unrealizedPnl)})
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

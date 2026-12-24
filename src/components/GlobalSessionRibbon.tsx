import React, { useMemo } from 'react';
import { getLiveMarketSession } from '../utils/marketHours.ts';
import type { MarketId } from '../types/market.ts';

interface GlobalSessionRibbonProps {
  nowMs: number;
  onJumpMarket: (market: MarketId) => void;
}

function getIstMinutes(nowMs: number): number {
  const istMs = nowMs + 330 * 60_000; // IST = UTC+05:30
  const d = new Date(istMs);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

function getUsSessionIstRange(nowMs: number): { startMin: number; endMin: number } {
  // Determine current NY DST offset dynamically (EST = -5h, EDT = -4h)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'shortOffset',
  }).formatToParts(new Date(nowMs));
  const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT-5';
  const match = tzPart.match(/GMT([+-]\d+)/);
  const nyOffsetHours = match ? Number(match[1]) : -5;
  // NYSE regular session: 09:30–16:00 New York time -> convert to IST (+5:30)
  const diffToIstMins = (5.5 - nyOffsetHours) * 60;
  const startMin = ((9 * 60 + 30 + diffToIstMins) % 1440 + 1440) % 1440;
  const endMin = ((16 * 60 + diffToIstMins) % 1440 + 1440) % 1440;
  return { startMin, endMin };
}

function renderWindowBars(startMin: number, endMin: number, className: string) {
  if (endMin > startMin) {
    return (
      <div
        className={`absolute inset-y-0 rounded-full ${className}`}
        style={{
          left: `${(startMin / 1440) * 100}%`,
          width: `${((endMin - startMin) / 1440) * 100}%`,
        }}
      />
    );
  }
  // Overnight wrap across 00:00 IST (e.g. US regular session)
  return (
    <>
      <div
        className={`absolute inset-y-0 rounded-l-full ${className}`}
        style={{
          left: `${(startMin / 1440) * 100}%`,
          width: `${((1440 - startMin) / 1440) * 100}%`,
        }}
      />
      <div
        className={`absolute inset-y-0 rounded-r-full ${className}`}
        style={{
          left: '0%',
          width: `${(endMin / 1440) * 100}%`,
        }}
      />
    </>
  );
}

export const GlobalSessionRibbon: React.FC<GlobalSessionRibbonProps> = ({
  nowMs,
  onJumpMarket,
}) => {
  const istMin = getIstMinutes(nowMs);
  const nowPct = (istMin / 1440) * 100;
  const usWindow = useMemo(() => getUsSessionIstRange(nowMs), [nowMs]);

  const rows: Array<{
    id: MarketId;
    label: string;
    isOpen: boolean;
    toneClass: string;
    hoursLabel: string;
    window: 'india' | 'us' | 'full' | 'fx';
  }> = [
    {
      id: 'india',
      label: 'India',
      isOpen: getLiveMarketSession('india', nowMs).isOpen,
      toneClass: 'bg-emerald-500/85',
      hoursLabel: '09:15–15:30',
      window: 'india',
    },
    {
      id: 'us',
      label: 'US',
      isOpen: getLiveMarketSession('us', nowMs).isOpen,
      toneClass: 'bg-sky-500/85',
      hoursLabel: `${String(Math.floor(usWindow.startMin / 60)).padStart(2, '0')}:${String(
        usWindow.startMin % 60
      ).padStart(2, '0')}–${String(Math.floor(usWindow.endMin / 60)).padStart(2, '0')}:${String(
        usWindow.endMin % 60
      ).padStart(2, '0')}`,
      window: 'us',
    },
    {
      id: 'forex',
      label: 'Forex',
      isOpen: getLiveMarketSession('forex', nowMs).isOpen,
      toneClass: 'bg-teal-400/70',
      hoursLabel: '24/5',
      window: 'fx',
    },
    {
      id: 'bitcoin',
      label: 'BTC/Crypto',
      isOpen: true,
      toneClass: 'bg-amber-400/75',
      hoursLabel: '24/7',
      window: 'full',
    },
  ];

  const istHh = String(Math.floor(istMin / 60)).padStart(2, '0');
  const istMm = String(istMin % 60).padStart(2, '0');

  return (
    <div className="sv360-glass-cell rounded-xl px-3.5 py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[10.5px]">
        <span className="font-semibold text-slate-300">Global Exchange Hours (24h IST)</span>
        <span className="font-mono tabular-nums text-sky-300 font-bold" dir="ltr">
          Now {istHh}:{istMm} IST
        </span>
      </div>

      <div className="space-y-1.5 relative">
        {rows.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => onJumpMarket(r.id)}
            className="w-full grid grid-cols-[68px_minmax(0,1fr)_68px] sm:grid-cols-[78px_minmax(0,1fr)_82px] items-center gap-2 group text-start"
          >
            <span className="text-[10.5px] font-bold text-slate-200 group-hover:text-white truncate">
              {r.label}
            </span>
            <div className="relative h-2 rounded-full bg-slate-800/90 overflow-hidden">
              {r.window === 'india' && renderWindowBars(9 * 60 + 15, 15 * 60 + 30, r.isOpen ? r.toneClass : 'bg-emerald-500/35')}
              {r.window === 'us' && renderWindowBars(usWindow.startMin, usWindow.endMin, r.isOpen ? r.toneClass : 'bg-sky-500/35')}
              {r.window === 'fx' && (
                <div className={`absolute inset-0 rounded-full ${r.isOpen ? r.toneClass : 'bg-teal-500/20'}`} />
              )}
              {r.window === 'full' && (
                <div className={`absolute inset-0 rounded-full ${r.toneClass}`} />
              )}
              <div
                className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                style={{ left: `${nowPct}%` }}
              />
            </div>
            <span
              className={`text-[10px] font-mono tabular-nums text-end whitespace-nowrap ${
                r.isOpen ? 'text-emerald-300 font-bold' : 'text-slate-400'
              }`}
              dir="ltr"
            >
              {r.isOpen ? 'OPEN' : r.hoursLabel}
            </span>
          </button>
        ))}

        {/* Axis ticks */}
        <div className="grid grid-cols-[68px_minmax(0,1fr)_68px] sm:grid-cols-[78px_minmax(0,1fr)_82px] gap-2 pt-0.5">
          <span />
          <div className="flex justify-between text-[9px] font-mono tabular-nums text-slate-500" dir="ltr">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>24:00</span>
          </div>
          <span />
        </div>
      </div>
    </div>
  );
};

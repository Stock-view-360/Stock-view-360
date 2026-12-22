import type { ChartTimeframe, MarketId } from '../types/market.ts';

export type MarketSessionPhase =
  | 'OPEN'
  | 'PRE_OPEN'
  | 'PRE_MARKET'
  | 'POST_CLOSE'
  | 'AFTER_HOURS'
  | 'OPEN_24_7'
  | 'OPEN_24_5'
  | 'WEEKEND'
  | 'HOLIDAY'
  | 'CLOSED';

export interface LiveMarketSessionInfo {
  marketId: MarketId;
  /** True during continuous regular trading (or 24/7 / 24/5 live trading) */
  isOpen: boolean;
  /** True during Pre-Open / Pre-Market / After-Hours / Post-Close */
  isExtended: boolean;
  phase: MarketSessionPhase;
  /** Short crisp status label e.g. "OPEN", "PRE-OPEN", "CLOSED", "24/7 LIVE" */
  shortLabel: string;
  /** Human-readable status detail */
  statusText: string;
  /** Native exchange timezone IANA name */
  timeZoneIana: string;
  /** Short timezone code */
  tzCode: 'IST' | 'ET' | 'UTC';
  /** Official regular session hours in native exchange timezone */
  sessionHoursNative: string;
  /** Official regular session hours automatically converted to IST (for Indian traders) */
  sessionHoursIst: string;
  /** Current live clock formatted with seconds (e.g. "02:41:09 PM IST") */
  liveClockText: string;
  /** Current live weekday + short date in native TZ (e.g. "Tue, 22 Dec") */
  liveDateText: string;
  /** Current live IST clock formatted with seconds */
  istClockText: string;
  /** Countdown text to next close or next open (e.g. "Closes in 01h 12m 30s") */
  countdownText: string;
  /** Next event label ("Open" | "Close" | null for 24/7) */
  nextEventKind: 'OPEN' | 'CLOSE' | null;
  /** Milliseconds remaining until next event (0 for 24/7) */
  nextEventInMs: number;
  /** Color tone helper */
  tone: 'emerald' | 'amber' | 'slate' | 'cyan';
}

export interface FxGlobalSession {
  name: 'Sydney' | 'Tokyo' | 'London' | 'New York';
  timeZone: string;
  hoursUtc: string;
  hoursIst: string;
  localTime: string;
  isOpen: boolean;
}

const INDIA_FIXED_HOLIDAYS = new Set(['01-26', '08-15', '10-02', '12-25']);
const US_FIXED_HOLIDAYS = new Set(['01-01', '07-04', '12-25']);

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  weekday: string; // 'Mon'..'Sun'
  dayOfWeek: number; // 0=Sun..6=Sat
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  totalSeconds: number;
  totalMinutes: number;
  mmdd: string;
}

function getZonedParts(nowMs: number, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(new Date(nowMs));
  const grab = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const year = Number(grab('year')) || 2026;
  const month = Number(grab('month')) || 1;
  const day = Number(grab('day')) || 1;
  const weekday = grab('weekday') || 'Mon';
  const rawHour = Number(grab('hour')) || 0;
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(grab('minute')) || 0;
  const second = Number(grab('second')) || 0;
  const mmdd = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    weekday,
    dayOfWeek: WEEKDAY_INDEX[weekday] ?? 1,
    hour,
    minute,
    second,
    totalSeconds: hour * 3600 + minute * 60 + second,
    totalMinutes: hour * 60 + minute,
    mmdd,
  };
}

/** Return offset in milliseconds such that `utcMs + offsetMs` looks like local time in `timeZone` */
function getTzOffsetMs(nowMs: number, timeZone: string): number {
  const p = getZonedParts(nowMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - nowMs;
}

/** Convert a wall-clock time (hour, minute) on a given date in `fromTz` into an IST clock label */
function formatWallTimeInIst(nowMs: number, fromTz: string, hour: number, minute: number): string {
  try {
    const p = getZonedParts(nowMs, fromTz);
    const approxUtc = Date.UTC(p.year, p.month - 1, p.day, hour, minute, 0);
    const offset = getTzOffsetMs(approxUtc, fromTz);
    const realUtc = approxUtc - offset;
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(realUtc));
  } catch {
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
}

export function formatClock12h(nowMs: number, timeZone: string, tzCode: string): string {
  try {
    const timeStr = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date(nowMs));
    return `${timeStr} ${tzCode}`;
  } catch {
    return `${new Date(nowMs).toISOString().slice(11, 19)} UTC`;
  }
}

export function formatDateShort(nowMs: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    }).format(new Date(nowMs));
  } catch {
    return new Date(nowMs).toISOString().slice(0, 10);
  }
}

export function formatCountdownDuration(ms: number): string {
  const safeMs = Math.max(0, ms);
  const totalSec = Math.floor(safeMs / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hrs = Math.floor((totalSec % 86_400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hrs)}h ${pad(mins)}m`;
  if (hrs > 0) return `${pad(hrs)}h ${pad(mins)}m ${pad(secs)}s`;
  return `${pad(mins)}m ${pad(secs)}s`;
}

/** Compute next trading-day open timestamp (in UTC ms) skipping weekends and fixed holidays */
function findNextEquityOpenUtcMs(
  nowMs: number,
  timeZone: string,
  openHour: number,
  openMin: number,
  fixedHolidays: Set<string>
): number {
  const offset = getTzOffsetMs(nowMs, timeZone);
  const localNow = getZonedParts(nowMs, timeZone);
  const baseDateUtc = Date.UTC(localNow.year, localNow.month - 1, localNow.day, openHour, openMin, 0);

  for (let dayShift = 0; dayShift <= 10; dayShift++) {
    const candidateLocalAsUtc = baseDateUtc + dayShift * 86_400_000;
    const candidateUtc = candidateLocalAsUtc - offset;
    if (candidateUtc <= nowMs + 1000) continue;
    const cp = getZonedParts(candidateUtc, timeZone);
    if (cp.dayOfWeek === 0 || cp.dayOfWeek === 6) continue;
    if (fixedHolidays.has(cp.mmdd)) continue;
    // Re-adjust offset precisely for DST transitions (e.g. US ET)
    const exactOffset = getTzOffsetMs(candidateUtc, timeZone);
    return Date.UTC(cp.year, cp.month - 1, cp.day, openHour, openMin, 0) - exactOffset;
  }
  return nowMs + 86_400_000;
}

/** Compute exact real-world live session info for any of the 5 markets */
export function getLiveMarketSession(marketId: MarketId, nowMs: number = Date.now()): LiveMarketSessionInfo {
  const istClockText = formatClock12h(nowMs, 'Asia/Kolkata', 'IST');

  // 1. BITCOIN (24/7 Continuous Global Market)
  if (marketId === 'bitcoin') {
    return {
      marketId,
      isOpen: true,
      isExtended: false,
      phase: 'OPEN_24_7',
      shortLabel: '24/7 LIVE',
      statusText: 'Open 24/7 · 365 days continuous trading',
      timeZoneIana: 'UTC',
      tzCode: 'UTC',
      sessionHoursNative: '24/7 Continuous (UTC)',
      sessionHoursIst: '24/7 Continuous (IST)',
      liveClockText: formatClock12h(nowMs, 'UTC', 'UTC'),
      liveDateText: formatDateShort(nowMs, 'Asia/Kolkata'),
      istClockText,
      countdownText: 'Never closes (24/7)',
      nextEventKind: null,
      nextEventInMs: 0,
      tone: 'emerald',
    };
  }

  // 2. CRYPTO MARKET (24/7 Continuous Altcoin Exchange)
  if (marketId === 'crypto') {
    return {
      marketId,
      isOpen: true,
      isExtended: false,
      phase: 'OPEN_24_7',
      shortLabel: '24/7 LIVE',
      statusText: 'Open 24/7 · 365 days altcoin exchange',
      timeZoneIana: 'UTC',
      tzCode: 'UTC',
      sessionHoursNative: '24/7 Continuous (UTC)',
      sessionHoursIst: '24/7 Continuous (IST)',
      liveClockText: formatClock12h(nowMs, 'UTC', 'UTC'),
      liveDateText: formatDateShort(nowMs, 'Asia/Kolkata'),
      istClockText,
      countdownText: 'Never closes (24/7)',
      nextEventKind: null,
      nextEventInMs: 0,
      tone: 'emerald',
    };
  }

  // 3. FOREX MARKET (24/5 Global Interbank: Sun 22:00 UTC – Fri 22:00 UTC)
  if (marketId === 'forex') {
    const d = new Date(nowMs);
    const utcDay = d.getUTCDay(); // 0=Sun..6=Sat
    const utcSec = d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
    const isClosed =
      utcDay === 6 ||
      (utcDay === 5 && utcSec >= 22 * 3600) ||
      (utcDay === 0 && utcSec < 22 * 3600);

    let nextEventInMs = 0;
    let countdownText = '';
    if (isClosed) {
      // Find next Sunday 22:00 UTC
      const daysUntilSun = utcDay === 0 ? 0 : 7 - utcDay;
      const targetUtc = Date.UTC(
        d.getUTCFullYear(),
        d.getUTCMonth(),
        d.getUTCDate() + daysUntilSun,
        22,
        0,
        0
      );
      nextEventInMs = Math.max(0, targetUtc - nowMs);
      countdownText = `Opens in ${formatCountdownDuration(nextEventInMs)}`;
    } else {
      // Find upcoming Friday 22:00 UTC
      const daysUntilFri = (5 - utcDay + 7) % 7;
      const targetUtc = Date.UTC(
        d.getUTCFullYear(),
        d.getUTCMonth(),
        d.getUTCDate() + daysUntilFri,
        22,
        0,
        0
      );
      nextEventInMs = Math.max(0, targetUtc - nowMs);
      countdownText = `Closes Fri in ${formatCountdownDuration(nextEventInMs)}`;
    }

    return {
      marketId,
      isOpen: !isClosed,
      isExtended: false,
      phase: isClosed ? 'WEEKEND' : 'OPEN_24_5',
      shortLabel: isClosed ? 'CLOSED' : '24/5 OPEN',
      statusText: isClosed
        ? 'Weekend Close · Reopens Sun 22:00 UTC (Mon 3:30 AM IST)'
        : '24/5 Interbank FX Live · Mon–Fri',
      timeZoneIana: 'UTC',
      tzCode: 'UTC',
      sessionHoursNative: 'Sun 22:00 – Fri 22:00 UTC',
      sessionHoursIst: 'Mon 3:30 AM – Sat 3:30 AM IST',
      liveClockText: formatClock12h(nowMs, 'UTC', 'UTC'),
      liveDateText: formatDateShort(nowMs, 'Asia/Kolkata'),
      istClockText,
      countdownText,
      nextEventKind: isClosed ? 'OPEN' : 'CLOSE',
      nextEventInMs,
      tone: isClosed ? 'slate' : 'cyan',
    };
  }

  // 4. INDIAN MARKET — NSE & BSE (NIFTY 50, SENSEX, Indian Equities)
  if (marketId === 'india') {
    const tz = 'Asia/Kolkata';
    const p = getZonedParts(nowMs, tz);
    const isWeekend = p.dayOfWeek === 0 || p.dayOfWeek === 6;
    const isHoliday = !isWeekend && INDIA_FIXED_HOLIDAYS.has(p.mmdd);
    const tSec = p.totalSeconds;
    const preOpenStart = 9 * 3600; // 09:00 AM IST
    const openStart = 9 * 3600 + 15 * 60; // 09:15 AM IST
    const closeEnd = 15 * 3600 + 30 * 60; // 03:30 PM IST
    const postCloseEnd = 16 * 3600; // 04:00 PM IST

    const offset = getTzOffsetMs(nowMs, tz);
    const todayOpenUtc = Date.UTC(p.year, p.month - 1, p.day, 9, 15, 0) - offset;
    const todayCloseUtc = Date.UTC(p.year, p.month - 1, p.day, 15, 30, 0) - offset;

    let phase: MarketSessionPhase = 'CLOSED';
    let shortLabel = 'CLOSED';
    let statusText = 'NSE/BSE Closed · Opens 9:15 AM IST';
    let isOpen = false;
    let isExtended = false;
    let nextEventKind: 'OPEN' | 'CLOSE' = 'OPEN';
    let nextEventInMs = 0;
    let tone: LiveMarketSessionInfo['tone'] = 'slate';

    if (isWeekend) {
      phase = 'WEEKEND';
      shortLabel = 'WEEKEND';
      statusText = 'Weekend Closed · NSE/BSE Mon–Fri 9:15 AM – 3:30 PM IST';
      const nextOpen = findNextEquityOpenUtcMs(nowMs, tz, 9, 15, INDIA_FIXED_HOLIDAYS);
      nextEventInMs = Math.max(0, nextOpen - nowMs);
    } else if (isHoliday) {
      phase = 'HOLIDAY';
      shortLabel = 'HOLIDAY';
      statusText = 'NSE/BSE Market Holiday · Trading Closed';
      const nextOpen = findNextEquityOpenUtcMs(nowMs, tz, 9, 15, INDIA_FIXED_HOLIDAYS);
      nextEventInMs = Math.max(0, nextOpen - nowMs);
    } else if (tSec >= preOpenStart && tSec < openStart) {
      phase = 'PRE_OPEN';
      shortLabel = 'PRE-OPEN';
      statusText = 'NSE/BSE Pre-Open Session (9:00 – 9:15 AM IST)';
      isExtended = true;
      nextEventInMs = Math.max(0, todayOpenUtc - nowMs);
      tone = 'amber';
    } else if (tSec >= openStart && tSec < closeEnd) {
      phase = 'OPEN';
      shortLabel = 'LIVE OPEN';
      statusText = 'NSE/BSE Live Regular Trading (9:15 AM – 3:30 PM IST)';
      isOpen = true;
      nextEventKind = 'CLOSE';
      nextEventInMs = Math.max(0, todayCloseUtc - nowMs);
      tone = 'emerald';
    } else if (tSec >= closeEnd && tSec < postCloseEnd) {
      phase = 'POST_CLOSE';
      shortLabel = 'POST-CLOSE';
      statusText = 'NSE/BSE Post-Close Session (3:30 – 4:00 PM IST)';
      isExtended = true;
      const nextOpen = findNextEquityOpenUtcMs(nowMs, tz, 9, 15, INDIA_FIXED_HOLIDAYS);
      nextEventInMs = Math.max(0, nextOpen - nowMs);
      tone = 'amber';
    } else {
      phase = 'CLOSED';
      shortLabel = 'CLOSED';
      statusText = 'NSE/BSE Closed · Next session 9:15 AM IST';
      const nextOpen = findNextEquityOpenUtcMs(nowMs, tz, 9, 15, INDIA_FIXED_HOLIDAYS);
      nextEventInMs = Math.max(0, nextOpen - nowMs);
    }

    const countdownText =
      nextEventKind === 'CLOSE'
        ? `Closes in ${formatCountdownDuration(nextEventInMs)}`
        : `Opens in ${formatCountdownDuration(nextEventInMs)}`;

    return {
      marketId,
      isOpen,
      isExtended,
      phase,
      shortLabel,
      statusText,
      timeZoneIana: tz,
      tzCode: 'IST',
      sessionHoursNative: '9:15 AM – 3:30 PM IST (Mon–Fri)',
      sessionHoursIst: '9:15 AM – 3:30 PM IST (Mon–Fri)',
      liveClockText: istClockText,
      liveDateText: formatDateShort(nowMs, tz),
      istClockText,
      countdownText,
      nextEventKind,
      nextEventInMs,
      tone,
    };
  }

  // 5. US MARKET — NYSE & NASDAQ (S&P 500, DOW JONES, US Stocks)
  const tz = 'America/New_York';
  const p = getZonedParts(nowMs, tz);
  const isWeekend = p.dayOfWeek === 0 || p.dayOfWeek === 6;
  const isHoliday = !isWeekend && US_FIXED_HOLIDAYS.has(p.mmdd);
  const tSec = p.totalSeconds;
  const preMktStart = 4 * 3600; // 04:00 AM ET
  const openStart = 9 * 3600 + 30 * 60; // 09:30 AM ET
  const closeEnd = 16 * 3600; // 04:00 PM ET
  const afterEnd = 20 * 3600; // 08:00 PM ET

  const offset = getTzOffsetMs(nowMs, tz);
  const todayOpenUtc = Date.UTC(p.year, p.month - 1, p.day, 9, 30, 0) - offset;
  const todayCloseUtc = Date.UTC(p.year, p.month - 1, p.day, 16, 0, 0) - offset;

  const istOpen = formatWallTimeInIst(nowMs, tz, 9, 30);
  const istClose = formatWallTimeInIst(nowMs, tz, 16, 0);
  const sessionHoursIst = `${istOpen} – ${istClose} IST`;

  let phase: MarketSessionPhase = 'CLOSED';
  let shortLabel = 'CLOSED';
  let statusText = `NYSE/NASDAQ Closed · Regular ${sessionHoursIst}`;
  let isOpen = false;
  let isExtended = false;
  let nextEventKind: 'OPEN' | 'CLOSE' = 'OPEN';
  let nextEventInMs = 0;
  let tone: LiveMarketSessionInfo['tone'] = 'slate';

  if (isWeekend) {
    phase = 'WEEKEND';
    shortLabel = 'WEEKEND';
    statusText = `Weekend Closed · Mon–Fri ${sessionHoursIst}`;
    const nextOpen = findNextEquityOpenUtcMs(nowMs, tz, 9, 30, US_FIXED_HOLIDAYS);
    nextEventInMs = Math.max(0, nextOpen - nowMs);
  } else if (isHoliday) {
    phase = 'HOLIDAY';
    shortLabel = 'HOLIDAY';
    statusText = 'US Market Holiday · NYSE/NASDAQ Closed';
    const nextOpen = findNextEquityOpenUtcMs(nowMs, tz, 9, 30, US_FIXED_HOLIDAYS);
    nextEventInMs = Math.max(0, nextOpen - nowMs);
  } else if (tSec >= preMktStart && tSec < openStart) {
    phase = 'PRE_MARKET';
    shortLabel = 'PRE-MARKET';
    statusText = `US Pre-Market Active · Regular opens ${istOpen} IST`;
    isExtended = true;
    nextEventInMs = Math.max(0, todayOpenUtc - nowMs);
    tone = 'amber';
  } else if (tSec >= openStart && tSec < closeEnd) {
    phase = 'OPEN';
    shortLabel = 'LIVE OPEN';
    statusText = `NYSE/NASDAQ Live (${sessionHoursIst})`;
    isOpen = true;
    nextEventKind = 'CLOSE';
    nextEventInMs = Math.max(0, todayCloseUtc - nowMs);
    tone = 'emerald';
  } else if (tSec >= closeEnd && tSec < afterEnd) {
    phase = 'AFTER_HOURS';
    shortLabel = 'AFTER-HRS';
    statusText = 'US After-Hours Session (4:00 – 8:00 PM ET)';
    isExtended = true;
    const nextOpen = findNextEquityOpenUtcMs(nowMs, tz, 9, 30, US_FIXED_HOLIDAYS);
    nextEventInMs = Math.max(0, nextOpen - nowMs);
    tone = 'amber';
  } else {
    phase = 'CLOSED';
    shortLabel = 'CLOSED';
    statusText = `NYSE/NASDAQ Closed · Opens ${istOpen} IST`;
    const nextOpen = findNextEquityOpenUtcMs(nowMs, tz, 9, 30, US_FIXED_HOLIDAYS);
    nextEventInMs = Math.max(0, nextOpen - nowMs);
  }

  const countdownText =
    nextEventKind === 'CLOSE'
      ? `Closes in ${formatCountdownDuration(nextEventInMs)}`
      : `Opens in ${formatCountdownDuration(nextEventInMs)}`;

  return {
    marketId,
    isOpen,
    isExtended,
    phase,
    shortLabel,
    statusText,
    timeZoneIana: tz,
    tzCode: 'ET',
    sessionHoursNative: '9:30 AM – 4:00 PM ET (Mon–Fri)',
    sessionHoursIst,
    liveClockText: formatClock12h(nowMs, tz, 'ET'),
    liveDateText: formatDateShort(nowMs, tz),
    istClockText,
    countdownText,
    nextEventKind,
    nextEventInMs,
    tone,
  };
}

/** Real-world 4 global Forex trading centers (auto-accounts for DST in each city) */
export function getFxGlobalSessions(nowMs: number = Date.now()): FxGlobalSession[] {
  const isLocalOpen = (tz: string, startH: number, endH: number) => {
    const p = getZonedParts(nowMs, tz);
    if (p.dayOfWeek === 0 || p.dayOfWeek === 6) return false;
    return p.hour >= startH && p.hour < endH;
  };
  const fmtLocal = (tz: string) => {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date(nowMs));
    } catch {
      return '--:--';
    }
  };
  const fmtRangeIst = (tz: string, sh: number, eh: number) =>
    `${formatWallTimeInIst(nowMs, tz, sh, 0)} – ${formatWallTimeInIst(nowMs, tz, eh, 0)}`;

  return [
    {
      name: 'Sydney',
      timeZone: 'Australia/Sydney',
      hoursUtc: '08:00–17:00 AEST',
      hoursIst: fmtRangeIst('Australia/Sydney', 8, 17),
      localTime: fmtLocal('Australia/Sydney'),
      isOpen: isLocalOpen('Australia/Sydney', 8, 17),
    },
    {
      name: 'Tokyo',
      timeZone: 'Asia/Tokyo',
      hoursUtc: '09:00–18:00 JST',
      hoursIst: fmtRangeIst('Asia/Tokyo', 9, 18),
      localTime: fmtLocal('Asia/Tokyo'),
      isOpen: isLocalOpen('Asia/Tokyo', 9, 18),
    },
    {
      name: 'London',
      timeZone: 'Europe/London',
      hoursUtc: '08:00–17:00 LON',
      hoursIst: fmtRangeIst('Europe/London', 8, 17),
      localTime: fmtLocal('Europe/London'),
      isOpen: isLocalOpen('Europe/London', 8, 17),
    },
    {
      name: 'New York',
      timeZone: 'America/New_York',
      hoursUtc: '08:00–17:00 NY',
      hoursIst: fmtRangeIst('America/New_York', 8, 17),
      localTime: fmtLocal('America/New_York'),
      isOpen: isLocalOpen('America/New_York', 8, 17),
    },
  ];
}

const TF_SECONDS: Record<ChartTimeframe, number> = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14_400,
  '1D': 86_400,
  '1W': 7 * 86_400,
  '1M': 30 * 86_400,
  '3M': 86_400,
  '1Y': 7 * 86_400,
};

/**
 * Exchange-aligned live candle countdown!
 * Fixes the real-world bug where NSE/BSE 1h candles aligned to UTC :00 instead of 09:15 IST!
 */
export function formatExchangeCandleCountdown(
  nowMs: number,
  marketId: MarketId,
  timeframe: ChartTimeframe
): string {
  const session = getLiveMarketSession(marketId, nowMs);
  if (!session.isOpen) {
    return session.shortLabel;
  }

  const tfSec = TF_SECONDS[timeframe] || 60;
  const pad = (n: number) => String(n).padStart(2, '0');

  if (marketId === 'india' || marketId === 'us') {
    const p = getZonedParts(nowMs, session.timeZoneIana);
    const sessionOpenSec = marketId === 'india' ? 9 * 3600 + 15 * 60 : 9 * 3600 + 30 * 60;
    const sessionCloseSec = marketId === 'india' ? 15 * 3600 + 30 * 60 : 16 * 3600;
    const elapsedSinceOpen = Math.max(0, p.totalSeconds - sessionOpenSec);
    let remSec: number;
    if (timeframe === '1D' || timeframe === '3M') {
      remSec = Math.max(0, sessionCloseSec - p.totalSeconds);
    } else if (timeframe === '1W' || timeframe === '1M' || timeframe === '1Y') {
      const daysLeft = Math.max(0, 5 - p.dayOfWeek);
      remSec = daysLeft * 86_400 + Math.max(0, sessionCloseSec - p.totalSeconds);
    } else {
      const nextBucketElapsed = (Math.floor(elapsedSinceOpen / tfSec) + 1) * tfSec;
      const targetSec = Math.min(sessionCloseSec, sessionOpenSec + nextBucketElapsed);
      remSec = Math.max(0, targetSec - p.totalSeconds);
    }
    const hrs = Math.floor(remSec / 3600);
    const mins = Math.floor((remSec % 3600) / 60);
    const secs = remSec % 60;
    if (hrs > 0 || timeframe === '1h' || timeframe === '4h' || timeframe === '1D') {
      return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    }
    return `${pad(mins)}:${pad(secs)}`;
  }

  // Continuous 24/7 (Bitcoin/Crypto) or 24/5 (Forex) aligned to exact UTC bar close
  const tfMs = tfSec * 1000;
  const remMs = Math.max(0, tfMs - (nowMs % tfMs));
  const totalSec = Math.floor(remMs / 1000);
  const days = Math.floor(totalSec / 86_400);
  const hrs = Math.floor((totalSec % 86_400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${pad(hrs)}:${pad(mins)}`;
  if (hrs > 0 || timeframe === '1h' || timeframe === '4h' || timeframe === '1D') {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

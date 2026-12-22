import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatExchangeCandleCountdown,
  getFxGlobalSessions,
  getLiveMarketSession,
} from './marketHours.ts';

// Helper: UTC ms from an explicit IST wall-clock timestamp (IST = UTC+05:30)
function istMs(year: number, month: number, day: number, hour: number, minute = 0, second = 0): number {
  return Date.UTC(year, month - 1, day, hour - 5, minute - 30, second);
}

test('India NSE/BSE session phases match real market hours (IST)', () => {
  // Tuesday 22 Dec 2026
  const preOpen = getLiveMarketSession('india', istMs(2026, 12, 22, 9, 5));
  assert.equal(preOpen.phase, 'PRE_OPEN');
  assert.equal(preOpen.isOpen, false);
  assert.equal(preOpen.isExtended, true);
  assert.equal(preOpen.shortLabel, 'PRE-OPEN');
  assert.equal(preOpen.nextEventKind, 'OPEN');

  const open = getLiveMarketSession('india', istMs(2026, 12, 22, 10, 0));
  assert.equal(open.phase, 'OPEN');
  assert.equal(open.isOpen, true);
  assert.equal(open.shortLabel, 'LIVE OPEN');
  assert.equal(open.nextEventKind, 'CLOSE');
  assert.match(open.countdownText, /^Closes in 05h 30m/);

  const postClose = getLiveMarketSession('india', istMs(2026, 12, 22, 15, 40));
  assert.equal(postClose.phase, 'POST_CLOSE');
  assert.equal(postClose.isOpen, false);
  assert.equal(postClose.isExtended, true);
  assert.equal(postClose.shortLabel, 'POST-CLOSE');

  const eveningClosed = getLiveMarketSession('india', istMs(2026, 12, 22, 20, 0));
  assert.equal(eveningClosed.phase, 'CLOSED');
  assert.equal(eveningClosed.isOpen, false);
  assert.equal(eveningClosed.shortLabel, 'CLOSED');

  // Saturday 26 Dec 2026
  const weekend = getLiveMarketSession('india', istMs(2026, 12, 26, 11, 0));
  assert.equal(weekend.phase, 'WEEKEND');
  assert.equal(weekend.isOpen, false);

  // Republic Day holiday (Monday 26 Jan 2026)
  const holiday = getLiveMarketSession('india', istMs(2026, 1, 26, 11, 0));
  assert.equal(holiday.phase, 'HOLIDAY');
  assert.equal(holiday.isOpen, false);
});

test('US NYSE/NASDAQ phases & DST-aware IST conversion are accurate', () => {
  // Winter EST (UTC-5): 9:30 AM ET = 8:00 PM IST, 4:00 PM ET = 2:30 AM IST
  const winterOpen = getLiveMarketSession('us', Date.UTC(2026, 11, 22, 15, 0, 0)); // Tue 10:00 AM ET
  assert.equal(winterOpen.phase, 'OPEN');
  assert.equal(winterOpen.isOpen, true);
  assert.match(winterOpen.sessionHoursIst, /8:00 pm/i);
  assert.match(winterOpen.sessionHoursIst, /2:30 am/i);

  // Summer EDT (UTC-4): 9:30 AM ET = 7:00 PM IST, 4:00 PM ET = 1:30 AM IST
  const summerPre = getLiveMarketSession('us', Date.UTC(2026, 6, 15, 11, 0, 0)); // Wed 7:00 AM EDT
  assert.equal(summerPre.phase, 'PRE_MARKET');
  assert.equal(summerPre.isExtended, true);
  assert.match(summerPre.sessionHoursIst, /7:00 pm/i);
  assert.match(summerPre.sessionHoursIst, /1:30 am/i);

  // After hours Tue 5:00 PM EST = 22:00 UTC
  const afterHrs = getLiveMarketSession('us', Date.UTC(2026, 11, 22, 22, 0, 0));
  assert.equal(afterHrs.phase, 'AFTER_HOURS');
  assert.equal(afterHrs.isOpen, false);
  assert.equal(afterHrs.isExtended, true);

  // Closed overnight Tue 1:00 AM EST = 06:00 UTC
  const closed = getLiveMarketSession('us', Date.UTC(2026, 11, 22, 6, 0, 0));
  assert.equal(closed.phase, 'CLOSED');
});

test('Bitcoin and Crypto remain 24/7 LIVE; Forex follows 24/5 interbank hours', () => {
  const satUtc = Date.UTC(2026, 11, 26, 12, 0, 0);
  const btc = getLiveMarketSession('bitcoin', satUtc);
  assert.equal(btc.phase, 'OPEN_24_7');
  assert.equal(btc.isOpen, true);

  const crypto = getLiveMarketSession('crypto', satUtc);
  assert.equal(crypto.phase, 'OPEN_24_7');
  assert.equal(crypto.isOpen, true);

  const fxClosed = getLiveMarketSession('forex', satUtc);
  assert.equal(fxClosed.phase, 'WEEKEND');
  assert.equal(fxClosed.isOpen, false);

  const wedUtc = Date.UTC(2026, 11, 23, 12, 0, 0);
  const fxOpen = getLiveMarketSession('forex', wedUtc);
  assert.equal(fxOpen.phase, 'OPEN_24_5');
  assert.equal(fxOpen.isOpen, true);

  const sessions = getFxGlobalSessions(wedUtc);
  assert.equal(sessions.length, 4);
  const london = sessions.find((s) => s.name === 'London');
  assert.ok(london && london.isOpen, 'London should be open at 12:00 UTC on Wednesday');
});

test('India 1h candle countdown aligns to 09:15 IST exchange open and stops when closed', () => {
  // At 09:30 AM IST, the first 1h NSE candle runs 09:15 -> 10:15 IST => 45:00 remaining
  const cd = formatExchangeCandleCountdown(istMs(2026, 12, 22, 9, 30, 0), 'india', '1h');
  assert.equal(cd, '00:45:00');

  // At 03:15 PM IST, last 1h NSE candle closes at 03:30 PM IST => 15:00 remaining
  const cdClose = formatExchangeCandleCountdown(istMs(2026, 12, 22, 15, 15, 0), 'india', '1h');
  assert.equal(cdClose, '00:15:00');

  // When NSE is closed at 08:00 PM IST, countdown returns CLOSED instead of ticking falsely
  const cdClosed = formatExchangeCandleCountdown(istMs(2026, 12, 22, 20, 0, 0), 'india', '1h');
  assert.equal(cdClosed, 'CLOSED');
});

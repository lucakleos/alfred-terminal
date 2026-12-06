// Every time on the site is shown in New York AND Spain (Madrid) time.
// The browser's built-in time-zone database handles summer/winter time for both,
// including the weeks when the US and Europe switch on different dates.
export const NY = 'America/New_York';
export const ES = 'Europe/Madrid';

// NYSE full-day holidays. 2026 is the exchange's published list. 2027 is calculated from
// the standard rules (marked guess until checked against nyse.com).
const HOLIDAYS = new Set([
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03',
  '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05',
  '2027-09-06', '2027-11-25', '2027-12-24',
]);
// Early closes (1:00 PM New York).
const EARLY = new Set(['2026-11-27', '2026-12-24', '2027-11-26']);

const partsCache = {};
function fmtr(tz) {
  return partsCache[tz] || (partsCache[tz] = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    second: '2-digit', hourCycle: 'h23', weekday: 'short',
  }));
}

// Wall-clock parts of a moment in a time zone.
export function wall(date, tz) {
  const o = {};
  for (const p of fmtr(tz).formatToParts(date)) o[p.type] = p.value;
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second, wd: o.weekday,
    ymd: `${o.year}-${o.month}-${o.day}` };
}

// The moment when the wall clock in `tz` shows y-m-d h:mi.
export function fromWall(ymd, hhmm, tz) {
  const [y, m, d] = ymd.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  let guess = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const w = wall(new Date(guess), tz);
    const shown = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi);
    guess += Date.UTC(y, m - 1, d, h, mi) - shown;
  }
  return new Date(guess);
}

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function hm(w, secs) { return `${pad(w.h)}:${pad(w.mi)}${secs ? ':' + pad(w.s) : ''}`; }

// "09:30 NY · 15:30 ES" (adds the date when it isn't today in New York).
export function both(input, { secs = false, date = 'auto' } = {}) {
  if (input == null || input === '') return '';
  const t = input instanceof Date ? input : new Date(typeof input === 'number' && input < 1e12 ? input * 1000 : input);
  if (isNaN(t)) return String(input);
  const n = wall(t, NY), e = wall(t, ES);
  const today = wall(new Date(), NY).ymd;
  const showDate = date === true || (date === 'auto' && n.ymd !== today);
  const dNY = showDate ? `${n.d} ${MONTHS[n.m - 1]} ` : '';
  const dES = showDate && e.ymd !== n.ymd ? `${e.d} ${MONTHS[e.m - 1]} ` : '';
  return `<span class="tz"><span class="ny">${dNY}${hm(n, secs)}<i>NY</i></span><span class="es">${dES}${hm(e, secs)}<i>ES</i></span></span>`;
}

// A New York wall time (e.g. a release at 08:30 NY on a date) shown in both zones.
export function bothWall(ymd, hhmm) { return both(fromWall(ymd, hhmm, NY), { date: true }); }

// Plain date (no time) for daily data.
export function day(ymd) {
  if (!ymd) return '';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return `${+d} ${MONTHS[+m - 1]} ${y}`;
}

export function offsets(now = new Date()) {
  const n = wall(now, NY), e = wall(now, ES);
  const diff = Math.round((Date.UTC(e.y, e.m - 1, e.d, e.h, e.mi) - Date.UTC(n.y, n.m - 1, n.d, n.h, n.mi)) / 3600000);
  return diff; // normally 6, 5 during the DST gap weeks
}

export function isTradingDay(ymd) {
  const d = new Date(ymd + 'T12:00:00Z').getUTCDay();
  return d !== 0 && d !== 6 && !HOLIDAYS.has(ymd);
}

export function addDays(ymd, k) {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + k);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- exact days and times for "today", "last session", "3h ago"...
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// "Fri 5 Dec 2026"
export function dayName(ymd, { year = true } = {}) {
  if (!ymd) return '';
  const d = new Date(ymd.slice(0, 10) + 'T12:00:00Z');
  return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${year ? ' ' + d.getUTCFullYear() : ''}`;
}
// "Fri 5 Dec 2026, 16:00 New York · 22:00 Spain" (the Spain date is added when it is already the next day there)
export function exact(input) {
  const t = input instanceof Date ? input : new Date(typeof input === 'number' && input < 1e12 ? input * 1000 : input);
  if (isNaN(t)) return '';
  const n = wall(t, NY), e = wall(t, ES);
  return `${dayName(n.ymd)}, ${hm(n)} New York · ${hm(e)}${e.ymd !== n.ymd ? ' on ' + dayName(e.ymd, { year: false }) : ''} Spain`;
}
export const nyToday = (now = new Date()) => wall(now, NY).ymd;
export function prevSession(ymd) { let d = addDays(ymd, -1); while (!isTradingDay(d)) d = addDays(d, -1); return d; }
export function nextSession(ymd) { let d = addDays(ymd, 1); while (!isTradingDay(d)) d = addDays(d, 1); return d; }
export const closeTime = (ymd) => (EARLY.has(ymd) ? '13:00' : '16:00');
// the latest session that has started (today once the bell has rung, otherwise the one before)
export function lastSession(now = new Date()) {
  const t = nyToday(now);
  return isTradingDay(t) && now >= fromWall(t, '09:30', NY) ? t : prevSession(t);
}
// the session still to come or under way (today until the close, otherwise the next one)
export function upcomingSession(now = new Date()) {
  const t = nyToday(now);
  return isTradingDay(t) && now < fromWall(t, closeTime(t), NY) ? t : nextSession(t);
}
// "09:30-16:00 New York · 15:30-22:00 Spain" for that day (clock changes included)
export function sessionHours(ymd) {
  const o = wall(fromWall(ymd, '09:30', NY), ES), c = wall(fromWall(ymd, closeTime(ymd), NY), ES);
  return `09:30-${closeTime(ymd)} New York · ${hm(o)}-${hm(c)} Spain${EARLY.has(ymd) ? ' (early close)' : ''}`;
}
// first day of a window of n sessions that ends on ymd (or, ahead, the last day of n sessions that start on ymd)
export function sessionsBack(ymd, n) { let d = ymd; for (let i = 1; i < n; i++) d = prevSession(d); return d; }
export function sessionsAhead(ymd, n) { let d = ymd; for (let i = 1; i < n; i++) d = nextSession(d); return d; }
export const isHoliday = (ymd) => HOLIDAYS.has(ymd);
export const isEarly = (ymd) => EARLY.has(ymd);

// Session state: pre-market 04:00-09:30, regular 09:30-16:00 (13:00 early close), after-hours to 20:00 (NY time).
export function session(now = new Date()) {
  const w = wall(now, NY);
  const ymd = w.ymd;
  const closeT = EARLY.has(ymd) ? '13:00' : '16:00';
  const at = (d, t) => fromWall(d, t, NY);
  let state = 'closed', next, nextLabel;
  if (isTradingDay(ymd)) {
    if (now < at(ymd, '04:00')) { state = 'closed'; next = at(ymd, '09:30'); nextLabel = 'Open'; }
    else if (now < at(ymd, '09:30')) { state = 'pre'; next = at(ymd, '09:30'); nextLabel = 'Open'; }
    else if (now < at(ymd, closeT)) { state = 'open'; next = at(ymd, closeT); nextLabel = 'Close'; }
    else if (now < at(ymd, '20:00')) { state = 'after'; }
  }
  if (!next) {
    let d = addDays(ymd, 1);
    while (!isTradingDay(d)) d = addDays(d, 1);
    next = at(d, '09:30'); nextLabel = 'Open';
  }
  const label = { pre: 'PRE-MARKET', open: 'MARKET OPEN', after: 'AFTER HOURS', closed: 'MARKET CLOSED' }[state];
  return { state, label, next, nextLabel, ms: next - now, early: EARLY.has(ymd), holiday: HOLIDAYS.has(ymd) };
}

export function countdown(ms) {
  if (ms < 0) ms = 0;
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${pad(m)}m ${pad(s)}s`;
}

// Minutes since the NY open (for intraday volume pacing), or null outside the session.
export function minutesIntoSession(now = new Date()) {
  const w = wall(now, NY);
  const open = fromWall(w.ymd, '09:30', NY);
  const m = (now - open) / 60000;
  return m >= 0 && m <= 390 ? m : null;
}

// Typical share of a day's volume traded by each minute of the session (U-shape).
// Built from the well-known intraday pattern; good enough for "is volume running hot?" pacing.
export function expectedVolumeShare(minute) {
  if (minute == null) return 1;
  const x = Math.min(Math.max(minute, 0), 390) / 390;
  // integral of a U-shaped curve: heavier first 30 min and last 30 min
  const f = (u) => 0.6 * u + 0.2 * (1 - Math.pow(1 - u, 6)) + 0.2 * Math.pow(u, 6);
  return Math.max(f(x), 0.02);
}

// Data loading, live prices and on-site live alerts.
import { expectedVolumeShare, minutesIntoSession, nyToday } from './time.js';

const listeners = new Set();
export const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = (what) => listeners.forEach((fn) => { try { fn(what); } catch (e) { console.error(e); } });

export const S = {
  meta: null, overview: null, alerts: [], checks: [], graph: null, corr: null, macro: null, news: null, people: null,
  byT: {}, live: {}, liveAlerts: JSON.parse(localStorage.getItem('tt.liveAlerts') || '[]'),
  feed: { state: 'off', msg: 'No price key yet (Settings)' }, company: {}, bars: {},
};

export const settings = {
  get(k, d = '') { return localStorage.getItem('tt.' + k) ?? d; },
  set(k, v) { v ? localStorage.setItem('tt.' + k, v) : localStorage.removeItem('tt.' + k); },
};

export const safe = (t) => t.replace(/\./g, '_').replace(/\^/g, '_');

async function j(path) {
  const r = await fetch(`data/${path}?v=${Math.floor(Date.now() / 30000)}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

export async function loadCore() {
  const [meta, overview, alerts, checks] = await Promise.all([j('meta.json'), j('overview.json'), j('alerts.json'), j('checks.json')]);
  Object.assign(S, { meta, overview, alerts, checks });
  S.byT = Object.fromEntries(overview.tickers.map((f) => [f.t, f]));
  emit('core');
}

export async function lazy(key, path) {
  if (!S[key]) { S[key] = await j(path); emit(key); }
  return S[key];
}

export async function company(t, force) {
  if (!S.company[t] || force) S.company[t] = await j(`company/${safe(t)}.json`);
  return S.company[t];
}

export async function bars(t) {
  if (!S.bars[t]) S.bars[t] = await j(`bars/${safe(t)}.json`);
  return S.bars[t];
}

// Refresh collected data every minute (the robots update it during the session).
export function startRefresh() {
  setInterval(async () => {
    try {
      const meta = await j('meta.json');
      if (!S.meta || meta.generated !== S.meta.generated) {
        S.company = {}; S.bars = {}; S.graph = null; S.corr = null; S.macro = null; S.news = null; S.people = null; S.timeline = null; S.calendar = null; S.aitech = null; S.intl = null; S.countries = null; S.markets = null;
        await loadCore();
        emit('refreshed');
      }
    } catch (e) { /* offline for a moment: try again next minute */ }
  }, 60000);
}

// ---------------------------------------------------------------- live prices
// Finnhub free websocket: real-time US trades for up to 50 symbols. Quotes (open/high/low/prev close)
// are polled from Finnhub's REST API in the background (free limit 60 calls/minute).
let ws, wsTimer, pollTimer, backoff = 2000;

function liveRow(t) {
  return S.live[t] || (S.live[t] = { p: null, t: 0, day: null, dayVol: 0, volFrom: null, minute: null, minVol: 0, mins: [], o: null, h: null, l: null, pc: null });
}

// Previous session's close for a stock. The hourly robot can store today's unfinished bar as the
// "last" bar, so only use "last" as the base when it is from an earlier day.
function baseClose(f) {
  if (!f) return null;
  if (f.date && f.date === nyToday()) return f.prevClose ?? null;
  return f.last ?? null;
}
// Yesterday's high/low (null when the stored bar is today's unfinished one).
function prevDayRange(f) {
  if (!f || (f.date && f.date === nyToday())) return {};
  return { high: f.high, low: f.low };
}

export function symbols() {
  return [...(S.overview?.tickers || []).map((f) => f.t), 'SPY', 'QQQ', 'IWM'];
}

export function startLive() {
  stopLive();
  const key = settings.get('finnhub');
  if (!key) { S.feed = { state: 'off', msg: 'Live prices off: showing last close (add key in Settings)' }; emit('feed'); return; }
  S.feed = { state: 'connecting', msg: 'Connecting…' }; emit('feed');
  ws = new WebSocket(`wss://ws.finnhub.io?token=${encodeURIComponent(key)}`);
  ws.onopen = () => {
    backoff = 2000;
    S.feed = { state: 'live', msg: 'Live (Finnhub trades)' }; emit('feed');
    for (const s of symbols()) ws.send(JSON.stringify({ type: 'subscribe', symbol: s }));
  };
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === 'error') { S.feed = { state: 'error', msg: 'Feed error: ' + (m.msg || 'check the key in Settings') }; emit('feed'); return; }
    if (m.type !== 'trade' || !Array.isArray(m.data)) return;
    const touched = new Set();
    const today = nyToday();
    for (const tr of m.data.slice().sort((a, b) => a.t - b.t)) {
      const r = liveRow(tr.s);
      if (tr.t < r.t - 5000) { // late, out-of-order print: count its volume but don't let it move the price back
        if (r.day === today && minutesIntoSession(new Date(tr.t)) != null) r.dayVol += tr.v || 0;
        continue;
      }
      const minute = Math.floor(tr.t / 60000);
      if (r.minute !== minute) {
        // close the finished minute with ITS last price (before this new trade changes r.p)
        if (r.minute != null) { r.mins.push([r.minute, r.minVol, r.minOpen, r.p, r.minHigh, r.minLow]); if (r.mins.length > 400) r.mins.shift(); }
        r.minute = minute; r.minVol = 0; r.minOpen = tr.p; r.minHigh = tr.p; r.minLow = tr.p;
      }
      r.p = tr.p; r.t = Math.max(r.t, tr.t);
      r.minHigh = Math.max(r.minHigh, tr.p); r.minLow = Math.min(r.minLow, tr.p);
      r.minVol += tr.v || 0;
      // day volume: regular session only, restarted each new day (the page may stay open overnight)
      if (r.day !== today) { r.day = today; r.dayVol = 0; r.volFrom = null; }
      const sm = minutesIntoSession(new Date(tr.t));
      if (sm != null) { if (r.volFrom == null) r.volFrom = sm; r.dayVol += tr.v || 0; }
      touched.add(tr.s);
    }
    touched.forEach(checkLive);
    emit('live');
  };
  ws.onclose = () => {
    S.feed = { state: 'reconnecting', msg: 'Reconnecting…' }; emit('feed');
    wsTimer = setTimeout(startLive, backoff); backoff = Math.min(backoff * 2, 60000);
  };
  ws.onerror = () => { S.feed = { state: 'error', msg: 'Feed error (check the key in Settings)' }; emit('feed'); };
  pollQuotes(key);
}

export function stopLive() {
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  clearTimeout(wsTimer); clearTimeout(pollTimer);
}

function pollQuotes(key) {
  const list = symbols();
  let i = 0;
  const step = async () => {
    const s = list[i++ % list.length];
    try {
      const q = await (await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(s)}&token=${encodeURIComponent(key)}`)).json();
      if (q && q.c && q.pc) {
        const r = liveRow(s);
        Object.assign(r, { o: q.o, h: q.h, l: q.l, pc: q.pc });
        if (!r.p || (q.t * 1000 > r.t)) { r.p = q.c; r.t = q.t * 1000; }
        emit('live');
      }
    } catch (e) { /* ignore single failures */ }
    pollTimer = setTimeout(step, 1100);
  };
  step();
}

// Current price info combining live feed (if any) with the last collected close.
export function px(t) {
  const f = S.byT[t] || (S.overview?.benchmarks || []).find((b) => b.t === t) || {};
  const r = S.live[t];
  if (r && r.p) {
    const pc = r.pc || baseClose(f) || (f.last && f.chg != null ? f.last / (1 + f.chg / 100) : null);
    return { p: r.p, chg: pc ? (r.p / pc - 1) * 100 : null, live: Date.now() - r.t < 120000, ts: r.t, o: r.o, h: r.h, l: r.l, pc };
  }
  return { p: f.last, chg: f.chg, live: false, ts: null, o: f.open, h: f.high, l: f.low, pc: f.prevClose };
}

// Intraday "volume pace": today's live volume vs what's normal by this time of day.
export function volPace(t) {
  const r = S.live[t]; const f = S.byT[t];
  if (!r || !f || !f.avgVol20 || r.day !== nyToday() || r.volFrom == null) return null;
  const m = minutesIntoSession();
  // The feed only sees trades since this page opened, so compare with the normal volume for that same stretch.
  if (m == null || m - r.volFrom < 5) return null;
  const share = expectedVolumeShare(m) - (r.volFrom > 0 ? expectedVolumeShare(r.volFrom) : 0);
  return share > 0.005 ? r.dayVol / (f.avgVol20 * share) : null;
}

// ---------------------------------------------------------------- live alerts (kept on this browser only)
const lastFired = {};
export function addLive(id, sev, t, title, detail) {
  if (lastFired[id] && Date.now() - lastFired[id] < 30 * 60000) return; // at most once per 30 min per type
  lastFired[id] = Date.now();
  S.liveAlerts.unshift({ id: id + ':' + Date.now(), ts: new Date().toISOString(), sev, kind: 'live', t, title, detail });
  S.liveAlerts = S.liveAlerts.filter((a) => Date.now() - new Date(a.ts) < 86400000).slice(0, 200);
  localStorage.setItem('tt.liveAlerts', JSON.stringify(S.liveAlerts));
  emit('alerts');
}

function checkLive(t) {
  const r = S.live[t]; const f = S.byT[t];
  if (!r || !f) return;
  // 1) one-minute volume burst vs the last 20 minutes
  const prev = r.mins.slice(-20);
  if (prev.length >= 10) {
    const avg = prev.reduce((a, x) => a + x[1], 0) / prev.length;
    if (avg > 0 && r.minVol > 4 * avg) addLive(`burst:${t}`, 'med', t, `${t} volume burst: ${(r.minVol / avg).toFixed(1)}x the last 20 min`, `Price ${r.p}`);
  }
  // 2) day volume running hot vs normal pace
  const pace = volPace(t);
  if (pace && pace >= 2.5) addLive(`pace:${t}`, 'high', t, `${t} unusual volume: ${pace.toFixed(1)}x normal for this time of day`, '');
  // 3) fast move: 5-minute change
  const five = r.mins.slice(-5)[0];
  if (five && five[2]) {
    const ch = (r.p / five[2] - 1) * 100;
    const lim = Math.max(1.2, (f.atrPct || 2) * 0.6);
    if (Math.abs(ch) >= lim) addLive(`fast:${t}:${ch > 0 ? 'u' : 'd'}`, 'med', t, `${t} moved ${ch > 0 ? '+' : ''}${ch.toFixed(1)}% in 5 min`, `Now ${r.p}`);
  }
  // 4) breaking yesterday's high/low (key levels)
  const prevBar = prevDayRange(f);
  if (prevBar.high && r.p > prevBar.high * 1.001) addLive(`pdh:${t}`, 'low', t, `${t} above yesterday's high (${prevBar.high})`, '');
  if (prevBar.low && r.p < prevBar.low * 0.999) addLive(`pdl:${t}`, 'low', t, `${t} below yesterday's low (${prevBar.low})`, '');
}

export function allAlerts() {
  return [...S.liveAlerts, ...(S.alerts || [])].sort((a, b) => (a.ts < b.ts ? 1 : -1));
}

export function seen(id) {
  const s = JSON.parse(localStorage.getItem('tt.seen') || '{}');
  if (id) { s[id] = 1; localStorage.setItem('tt.seen', JSON.stringify(s)); }
  return s;
}

// Site-wide finishing touches, run after every page render (and on the side rail):
// - explainTimes: point at (or tap) any relative time such as "today", "since the open", "3h ago", "next session",
//   "last 20 sessions" to see the exact day and the New York + Spain time it means
// - linkify: your 41 tickers and company names written in plain text become quiet links to the company page
// - foldCards: every card title opens and closes its card (the choice is remembered); cards marked "shut" start closed
// - foldRows: long tables show their first rows, with a button for the rest
// - wrapTables: wide tables scroll sideways inside their card with the first column (the stock) frozen, and long ones
//   keep their header row in view
import { NY, ES, addDays, dayName, exact, fromWall, isTradingDay, lastSession, nextSession, nyToday, prevSession, sessionHours,
  sessionsAhead, sessionsBack, upcomingSession, wall, closeTime } from './time.js';
import { S } from './store.js';
import { esc } from './ui.js';

// skipped: headlines and source text (their "today" is the day they were written), report text, old alert titles
const SKIP_TXT = 'a.tk, a[target], .when, .nowhen, input, textarea, select, option, script, style, svg, code, pre, #nav, #tape, .help, .navbtn, .ev-day, .wk, #gtip, .noiso, .ev-h, .md, .src, .al-list';
const pad = (n) => String(n).padStart(2, '0');
const hmIn = (d, tz) => { const w = wall(d, tz); return `${pad(w.h)}:${pad(w.mi)}`; };
const range = (a, b) => `${dayName(a, { year: a.slice(0, 4) !== b.slice(0, 4) })} to ${dayName(b)}`;
const inOutlook = () => location.hash.startsWith('#/outlook');

// ---------------------------------------------------------------- what a relative phrase means right now
function todayTip() {
  const now = new Date(), t = nyToday(now);
  const es = wall(now, ES);
  const head = `Today is ${dayName(t)} in New York (${pad(es.h)}:${pad(es.mi)} in Spain).`;
  if (isTradingDay(t)) return `${head} Session ${sessionHours(t)}.${now < fromWall(t, '09:30', NY) ? ` Before the open, "today" numbers are still from ${dayName(prevSession(t))}.` : ''}`;
  return `${head} The market is closed today, so "today" numbers are from the latest session, ${dayName(prevSession(t))}.`;
}
function yesterdayTip() {
  // on the outlook pages "yesterday" is the close just before the session being forecast; elsewhere it is the session before the latest one
  const d = inOutlook() ? prevSession(upcomingSession()) : prevSession(lastSession());
  return `Here "yesterday" means the previous session: ${dayName(d)} (${sessionHours(d)}).`;
}
const sessTip = (d, what) => `${what}: ${dayName(d)}, ${sessionHours(d)}.`;
function agoTip(n, unit) {
  const ms = { min: 6e4, h: 36e5, d: 864e5, w: 6048e5, mo: 2629.8e6, y: 31557.6e6 }[unit] * n;
  const t = new Date(Date.now() - ms);
  return unit === 'min' || unit === 'h' ? `About ${exact(t)}.` : `About ${dayName(nyToday(t))}.`;
}
function inTip(n, unit) {
  const t = new Date(Date.now() + { min: 6e4, h: 36e5, d: 864e5 }[unit] * n);
  return unit === 'd' ? `${dayName(nyToday(t))}.` : `About ${exact(t)}.`;
}
function weekOf(ymd) { const wd = new Date(ymd + 'T12:00:00Z').getUTCDay(); const mon = addDays(ymd, wd === 0 ? -6 : 1 - wd); return [mon, addDays(mon, 4)]; }
function lastN(n, unit) {
  const ls = lastSession();
  if (unit.startsWith('session') || unit.startsWith('trading')) return `The ${n} sessions from ${range(sessionsBack(ls, n), ls)}.`;
  if (unit.startsWith('day')) { const t = nyToday(); return `The ${n} days from ${range(addDays(t, -n + 1), t)}.`; }
  if (unit.startsWith('week')) { const t = nyToday(); return `From ${range(addDays(t, -7 * n), t)}.`; }
  if (unit.startsWith('month')) return `About the last ${Math.round(n * 21)} sessions: ${range(sessionsBack(ls, Math.round(n * 21)), ls)}.`;
  if (unit.startsWith('year')) return `About the last ${252 * n} sessions: ${range(sessionsBack(ls, 252 * n), ls)}.`;
  if (unit.startsWith('hour')) return `Since about ${exact(new Date(Date.now() - n * 36e5))}.`;
  return '';
}
function nextN(n, unit) {
  const up = upcomingSession(), t = nyToday();
  if (unit.startsWith('session') || unit.startsWith('trading')) return `The ${n} sessions from ${range(up, sessionsAhead(up, n))}.`;
  if (unit.startsWith('day')) return `From ${range(t, addDays(t, n))}.`;
  if (unit.startsWith('week')) return `From ${range(t, addDays(t, 7 * n))}.`;
  if (unit.startsWith('month')) return `About the next ${Math.round(n * 21)} sessions: ${range(up, sessionsAhead(up, Math.round(n * 21)))}.`;
  if (unit.startsWith('hour')) return `Until about ${exact(new Date(Date.now() + n * 36e5))}.`;
  return '';
}
function hoursTip(which) {
  const d = upcomingSession(), at = (hhmm) => fromWall(d, hhmm, NY), es = (hhmm) => hmIn(at(hhmm), ES);
  const c = closeTime(d);
  return {
    open: `The New York open: 09:30 New York · ${es('09:30')} Spain.`,
    close: `The New York close: ${c} New York · ${es(c)} Spain${c !== '16:00' ? ' (early close that day)' : ''}.`,
    o2c: `From the 09:30 open (${es('09:30')} Spain) to the ${c} close (${es(c)} Spain), New York time.`,
    pre: `Pre-market: 04:00 to 09:30 New York · ${es('04:00')} to ${es('09:30')} Spain.`,
    after: `After hours: ${c} to 20:00 New York · ${es(c)} to ${es('20:00')} Spain.`,
    night: `Overnight: from the ${c} New York close (${es(c)} Spain) to the next 09:30 open (${es('09:30')} Spain).`,
  }[which];
}
const N = (s) => (/^(a|an|one)$/i.test(s) ? 1 : +s);

// [pattern, tip]. Every pattern is matched as whole words, case-insensitive.
const RULES = [
  [/\bsince the open\b/gi, () => `Since the New York open: ${dayName(lastSession())} at 09:30 New York · ${hmIn(fromWall(lastSession(), '09:30', NY), ES)} Spain.`],
  [/\bjust now\b/gi, () => `${exact(new Date())}.`],
  [/\b(\d+)\s*(?:min|mins|minutes?)\s+ago\b/gi, (m) => agoTip(+m[1], 'min')],
  [/\b(\d+)h(?:\s*(\d+)m)?\s+ago\b/gi, (m) => agoTip(+m[1] + (+m[2] || 0) / 60, 'h')],
  [/\b(\d+|an?|one)\s+(hour|day|week|month|year)s?\s+ago\b/gi, (m) => agoTip(N(m[1]), { hour: 'h', day: 'd', week: 'w', month: 'mo', year: 'y' }[m[2].toLowerCase()])],
  [/\bin\s+(\d+)\s*(min|days?|hours?)\b/gi, (m) => inTip(+m[1], m[2].startsWith('min') ? 'min' : m[2].startsWith('h') ? 'h' : 'd')],
  [/\bin\s+(\d+)h(?:\s*(\d+)m)?\b/gi, (m) => inTip(+m[1] + (+m[2] || 0) / 60, 'h')],
  [/\b(?:last|past|previous)\s+(\d+)\s+(sessions|trading days|days|weeks|months|years|hours)\b/gi, (m) => lastN(+m[1], m[2].toLowerCase())],
  [/\b(?:next|coming)\s+(\d+)\s+(sessions|trading days|days|weeks|months|hours)\b/gi, (m) => nextN(+m[1], m[2].toLowerCase())],
  [/\b(\d+)[- ]?(?:day|d)\s+(?:average|avg|high|low|breakout|mean|range|return)\b/gi, (m) => lastN(+m[1], 'sessions')],
  [/\b52[- ]?(?:week|w)\s+(?:high|low|range)\b/gi, () => lastN(1, 'years')],
  [/\b(?:year to date|YTD)\b/g, () => `Since the last close of ${+nyToday().slice(0, 4) - 1} (${dayName(prevSession(`${nyToday().slice(0, 4)}-01-02`))}).`],
  [/\btoday(?:'s)?\b/gi, todayTip],
  [/\byesterday(?:'s)?\b/gi, yesterdayTip],
  [/\btomorrow(?:'s)?\b/gi, () => { const d = addDays(nyToday(), 1); return `Tomorrow is ${dayName(d)}${isTradingDay(d) ? ` (${sessionHours(d)})` : ', no session that day'}.`; }],
  [/\b(?:last|latest|this)\s+session(?:'s)?\b/gi, () => sessTip(lastSession(), 'The latest session')],
  [/\bnext\s+(?:New York\s+)?(?:session|trading day)\b/gi, () => sessTip(upcomingSession(), 'The next session')],
  [/\bnext\s+week\b/gi, () => { if (inOutlook()) return nextN(5, 'sessions'); const [a, b] = weekOf(addDays(nyToday(), 7)); return `${range(a, b)}.`; }],
  [/\bnext\s+month\b/gi, () => (inOutlook() ? nextN(21, 'sessions') : nextN(1, 'months'))],
  [/\bthis\s+week\b/gi, () => { const [a, b] = weekOf(nyToday()); return `${range(a, b)}.`; }],
  [/\blast\s+week\b/gi, () => { const [a, b] = weekOf(addDays(nyToday(), -7)); return `${range(a, b)}.`; }],
  [/\blast\s+month\b/gi, () => lastN(1, 'months')],
  [/\bopen\s*(?:to|→|->|-)\s*close\b/gi, () => hoursTip('o2c')],
  [/\b(?:at |before |after )?the\s+open\b(?![- ]?(?:market|models?|source|interest|positions?|web|weights?|AI|ended|letter)\b)/gi, () => hoursTip('open')],
  [/\b(?:at |before |after )?the\s+close\b(?! (?:of|to|link|ties)\b)/gi, () => hoursTip('close')],
  [/\bpre-?market\b/gi, () => hoursTip('pre')],
  [/\bafter[- ]hours\b/gi, () => hoursTip('after')],
  [/\bovernight\b/gi, () => hoursTip('night')],
  [/\b(?:this morning|tonight|this evening)\b/gi, () => `${dayName(nyToday())} (New York date).`],
];
const QUICK = /today|yesterday|tomorrow|ago|session|week|month|year|YTD|open|close|market|hours|overnight|night|morning|evening|\d\s*(?:d|day)\b|\bin \d|just now/i;

function scan(text) {
  const hits = [];
  for (const [rx, fn] of RULES) {
    rx.lastIndex = 0; let m;
    while ((m = rx.exec(text))) { hits.push({ i: m.index, j: m.index + m[0].length, m, fn }); if (!m[0].length) rx.lastIndex++; }
  }
  hits.sort((a, b) => a.i - b.i || b.j - b.i - (a.j - a.i));
  const out = []; let end = -1;
  for (const h of hits) if (h.i >= end) { out.push(h); end = h.j; }
  return out;
}

export function explainTimes(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeValue.length > 2 && QUICK.test(n.nodeValue) && !n.parentElement?.closest(SKIP_TXT) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes = []; let n;
  while ((n = w.nextNode())) nodes.push(n);
  for (const t of nodes) {
    const text = t.nodeValue, hits = scan(text);
    if (!hits.length) continue;
    const frag = document.createDocumentFragment(); let at = 0;
    for (const h of hits) {
      let tip = '';
      try { tip = h.fn(h.m); } catch (e) { tip = ''; }
      if (!tip) continue;
      if (h.i > at) frag.append(text.slice(at, h.i));
      const s = document.createElement('span');
      s.className = 'when'; s.dataset.tip = tip; s.textContent = text.slice(h.i, h.j);
      frag.append(s); at = h.j;
    }
    if (!at) continue;
    if (at < text.length) frag.append(text.slice(at));
    t.replaceWith(frag);
  }
}

// ---------------------------------------------------------------- quiet links: tickers and company names in plain text
const NAME_ALIASES = { NVDA: ['Nvidia', 'NVIDIA'], GOOGL: ['Alphabet', 'Google'], META: ['Meta Platforms', 'Meta'], AMZN: ['Amazon'], MSFT: ['Microsoft'], AAPL: ['Apple'],
  TSLA: ['Tesla'], PLTR: ['Palantir'], AVGO: ['Broadcom'], ORCL: ['Oracle'], MU: ['Micron'], SMCI: ['Super Micro', 'Supermicro'], IONQ: ['IonQ'], SOUN: ['SoundHound'],
  CEG: ['Constellation Energy'], VST: ['Vistra'], SMR: ['NuScale'], XOM: ['Exxon Mobil', 'ExxonMobil', 'Exxon'], LLY: ['Eli Lilly', 'Lilly'], AMGN: ['Amgen'], VRTX: ['Vertex Pharmaceuticals'],
  REGN: ['Regeneron'], MRNA: ['Moderna'], BEAM: ['Beam Therapeutics'], VKTX: ['Viking Therapeutics'], HIMS: ['Hims & Hers', 'Hims'], LMT: ['Lockheed Martin', 'Lockheed'],
  RKLB: ['Rocket Lab'], ASTS: ['AST SpaceMobile'], JPM: ['JPMorgan Chase', 'JPMorgan', 'J.P. Morgan'], 'BRK.B': ['Berkshire Hathaway', 'Berkshire'], PGR: ['Progressive Corp'],
  WMT: ['Walmart'], KO: ['Coca-Cola'], PG: ['Procter & Gamble'], MCD: ["McDonald's", 'McDonald’s'], UNH: ['UnitedHealth'], NEM: ['Newmont'], UNP: ['Union Pacific'], USAR: ['USA Rare Earth'], WRBY: ['Warby Parker'], UMAC: ['Unusual Machines'], FLY: ['Firefly Aerospace', 'Firefly'] };
const PAGES = [["What's coming", '#/calendar'], ['What happened', '#/news'], ['Smart-money radar', '#/radar'], ['Session outlook', '#/outlook'], ['Volume streaks', '#/volume'],
  ['Congress trades', '#/congress'], ['Insider trades', '#/insiders'], ['Daily reports', '#/report'], ['My trades', '#/journal'], ['Sector rotation', '#/markets'], ['Glossary', '#/glossary'], ['Market Overview', '#/'], ['Big companies', '#/big']];
const SKIP_LN = 'a, button, select, option, input, textarea, label, script, style, svg, code, pre, h2, th, .tk, .help, .when, .noln, #nav, #tape, #rail, .chips, .seg, .seg2, .tabs, #gtip, .wk, .lg';
let LRX = null, LMAP = null, LKEY = '';
function linkRx() {
  const list = S.overview?.tickers || [];
  const key = list.map((f) => f.t).join(',');
  if (LRX && key === LKEY) return LRX;
  LMAP = new Map();
  for (const f of list) { LMAP.set(f.t, `#/c/${encodeURIComponent(f.t)}`); for (const a of NAME_ALIASES[f.t] || []) LMAP.set(a, `#/c/${encodeURIComponent(f.t)}`); }
  for (const [l, h] of PAGES) LMAP.set(l, h);
  const words = [...LMAP.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\&’']/g, (c) => (c === '&' ? '&' : '\\' + c)));
  LRX = new RegExp(`(?<![\\w./&-])(?:${words.join('|')})(?![\\w&-]|\\.\\w)`, 'g');
  LKEY = key;
  return LRX;
}
export function linkify(root) {
  if (!root || !S.overview) return;
  const rx = linkRx();
  const here = decodeURIComponent((location.hash.match(/^#\/c\/([^/]+)/) || [])[1] || '');
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeValue.length > 1 && /[A-Z]/.test(n.nodeValue) && !n.parentElement?.closest(SKIP_LN) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const nodes = []; let n;
  while ((n = w.nextNode())) nodes.push(n);
  for (const t of nodes) {
    const text = t.nodeValue; rx.lastIndex = 0;
    // a row or item that already links to that company (its ticker) gets no second link
    const item = t.parentElement.closest('tr, li, article, .lrow, .row, .news, .upn, .ev, .kpi, .pt, .tkc, .sig');
    let m, at = 0; const frag = document.createDocumentFragment(); const done = new Set();
    while ((m = rx.exec(text))) {
      const href = LMAP.get(m[0]);
      if (!href || done.has(href) || href === `#/c/${encodeURIComponent(here)}` || (location.hash.startsWith(href) && href.length > 3)
        || item?.querySelector(`a[href="${href}"]`)) continue;
      done.add(href);   // one link per target per text piece is enough
      if (m.index > at) frag.append(text.slice(at, m.index));
      const a = document.createElement('a'); a.className = 'ql'; a.href = href; a.textContent = m[0];
      frag.append(a); at = m.index + m[0].length;
    }
    if (!at) continue;
    if (at < text.length) frag.append(text.slice(at));
    t.replaceWith(frag);
  }
}

// ---------------------------------------------------------------- cards that open and close
const FOLD = JSON.parse(localStorage.getItem('tt.fold') || '{}');
function foldKey(c, h) {
  const route = location.hash.replace(/^#\/?/, '').split('/');
  const page = route[0] === 'c' ? `c/*/${route[2] || 'overview'}` : route.slice(0, 2).join('/');
  const title = [...h.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent).join(' ').replace(/\d[\d,.]*/g, '#').trim().slice(0, 48);
  return `${page}|${title || c.className}`;
}
export function foldCards(root) {
  if (!root) return;
  for (const c of root.querySelectorAll('section.card')) {
    if (c.dataset.fold) continue;
    const h = c.querySelector(':scope > h3');
    if (!h || c.classList.contains('nofold')) { c.dataset.fold = 'x'; continue; }
    c.dataset.fold = foldKey(c, h);
    c.classList.add('fc');
    const st = FOLD[c.dataset.fold];
    if (st === 0 || (st == null && c.classList.contains('shut'))) c.classList.add('closed');
    h.setAttribute('aria-expanded', c.classList.contains('closed') ? 'false' : 'true');
    h.tabIndex = 0;
    h.insertAdjacentHTML('beforeend', '<i class="fold-i" aria-hidden="true"></i>');
  }
}
function toggleCard(h) {
  const c = h.parentElement, closed = c.classList.toggle('closed');
  h.setAttribute('aria-expanded', closed ? 'false' : 'true');
  FOLD[c.dataset.fold] = closed ? 0 : 1;
  localStorage.setItem('tt.fold', JSON.stringify(FOLD));
}

// ---------------------------------------------------------------- long tables: first rows + "Show all"
const ROWS_SHOWN = 25, ROWS_LIMIT = 45;
export function foldRows(root) {
  if (!root) return;
  for (const tb of root.querySelectorAll('table > tbody')) {
    const tbl = tb.parentElement;
    if (tbl.dataset.rows || tbl.closest('.nofold, #rail') || tbl.classList.contains('nofold')) continue;
    const rows = [...tb.rows].filter((r) => !r.classList.contains('grp'));
    tbl.dataset.rows = String(rows.length);
    const want = +((tbl.className.match(/\bshow-(\d+)\b/) || [])[1] || 0);   // a table can ask for fewer rows up front (class show-8)
    const shown = want || ROWS_SHOWN;
    if (want ? rows.length <= want + 2 : rows.length <= ROWS_LIMIT) continue;
    rows.slice(shown).forEach((r) => r.classList.add('rx'));
    tbl.classList.add('rfold');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn more rows-more';
    b.textContent = `Show all ${rows.length.toLocaleString()} rows`;
    b.onclick = () => { const open = tbl.classList.toggle('rfold'); b.textContent = open ? `Show all ${rows.length.toLocaleString()} rows` : `Show only the first ${shown}`; if (open) tbl.scrollIntoView({ block: 'nearest' }); };
    (tbl.closest('.tsw') || tbl).after(b);
  }
}

// ---------------------------------------------------------------- wide tables: sideways scroll with the first column frozen
export function wrapTables(root) {
  if (!root) return;
  for (const tbl of root.querySelectorAll('table')) {
    if (tbl.dataset.wrap || tbl.closest('#rail, .tsw, .nowrap') || tbl.classList.contains('nowrap')) continue;
    tbl.dataset.wrap = '1';
    const host = tbl.parentElement;
    // already inside its own sideways scroller (old .scrollx boxes): just add the frozen column there
    const own = host && host.children.length === 1 && /(auto|scroll)/.test(getComputedStyle(host).overflowX) ? host : null;
    let box = own;
    if (!box) { box = document.createElement('div'); box.className = 'tscroll'; tbl.before(box); box.append(tbl); }
    else box.classList.add('tscroll');
    const wrap = document.createElement('div'); wrap.className = 'tsw'; box.before(wrap); wrap.append(box);
    // freeze the first column when it is a short label (a ticker, a name); measured when visible, else judged by its text
    const firsts = [...tbl.querySelectorAll('tbody tr td:first-child')].slice(0, 30);
    const fw = firsts[0] ? firsts[0].getBoundingClientRect().width : 0;
    const short = fw ? fw <= (innerWidth <= 760 ? Math.max(box.clientWidth, 300) * 0.52 : Math.min(190, Math.max(box.clientWidth, 300) * 0.42)) : firsts.length && Math.max(...firsts.map((td) => td.textContent.trim().length)) <= 24;
    if (short && !tbl.classList.contains('nofreeze')) wrap.classList.add('frz');
    const nRows = tbl.tBodies[0]?.rows.length || 0;
    if (nRows > 22 && innerWidth > 760 && tbl.tHead) wrap.classList.add('tall');
    const edges = () => {
      const max = box.scrollWidth - box.clientWidth;
      wrap.classList.toggle('sl', box.scrollLeft > 2);
      wrap.classList.toggle('sr', max > 2 && box.scrollLeft < max - 2);
    };
    box.addEventListener('scroll', edges, { passive: true });
    new ResizeObserver(edges).observe(box);
    edges();
  }
}

// ---------------------------------------------------------------- page-wide: back-to-top button, card toggles, tooltip taps
let topBtn;
export function initPolish() {
  document.addEventListener('click', (e) => {
    const h = e.target.closest?.('section.card.fc > h3');
    if (h && !e.target.closest('a, button, .help, input, select, label, .seg, .seg2, .chips, .when')) toggleCard(h);
  });
  document.addEventListener('keydown', (e) => {
    const h = e.target.closest?.('section.card.fc > h3');
    if (h && (e.key === 'Enter' || e.key === ' ') && e.target === h) { e.preventDefault(); toggleCard(h); }
  });
  topBtn = document.createElement('button');
  topBtn.id = 'totop'; topBtn.type = 'button'; topBtn.setAttribute('aria-label', 'Back to the top');
  topBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 14l6-6 6 6"/></svg>';
  document.body.append(topBtn);
  const view = document.getElementById('view');
  const y = () => (innerWidth <= 760 ? scrollY : view.scrollTop);
  const upd = () => topBtn.classList.toggle('on', y() > 900);
  view.addEventListener('scroll', upd, { passive: true });
  addEventListener('scroll', upd, { passive: true });
  topBtn.onclick = () => { (innerWidth <= 760 ? window : view).scrollTo({ top: 0, behavior: 'smooth' }); };
}

export function polish(root) {
  if (!root) return;
  wrapTables(root);
  foldRows(root);
  foldCards(root);
  explainTimes(root);
  linkify(root);
}

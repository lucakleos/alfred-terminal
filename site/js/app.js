// Black Terminal: layout, command line, router, watchlist monitor and alerts panel.
import { both, countdown, day, exact, offsets, session } from './time.js';
import { S, allAlerts, loadCore, on, px, seen, startLive, startRefresh, volPace } from './store.js';
import { esc, num, pct, rvolCell, sevDot, tk, trendBar } from './ui.js';
import * as V from './views.js';
import { countUp, flashPrices, flow, initGlow } from './fx.js';
import { fitCharts } from './charts.js';
import { journalPage } from './journal.js';
import { annotate, initInfo } from './info.js';
import { initPolish, polish } from './polish.js';
import { glossaryPage } from './learn.js';
import { alertsPage, comingPage, happenedPage } from './timeline.js';
import { aiPage } from './aitech.js';
import { worldPage } from './world.js';
import { radarPage } from './radar.js';
import { outlookPage } from './outlook.js';
import { focusPage, focusTick } from './focus.js';
import { overviewPage } from './overview.js';

const $ = (s) => document.querySelector(s);


// ---------------------------------------------------------------- side navigation
const ICON = {
  outlook: '<path d="M3 17l5-6 4 3 5-7 4 4"/><path d="M17 7h4v4"/>',
  radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-6"/><circle cx="12" cy="12" r="1"/>',
  vol: '<path d="M5 20V12M10 20V6M15 20v-9M20 20V9"/>',
  ins: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M17 7v6M14 10h6"/>',
  cap: '<path d="M3 21h18M5 21V11M9.5 21V11M14.5 21V11M19 21V11M2 11h20L12 4z"/>',
  today: '<path d="M3 12l9-8 9 8"/><path d="M5 10v10h14V10"/>', list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  heat: '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
  markets: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  sectors: '<path d="M12 3v9l7 4"/><circle cx="12" cy="12" r="9"/>', screen: '<path d="M4 5h16M7 12h10M10 19h4"/>',
  net: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h10M6 8l5 8M18 8l-5 8"/>',
  corr: '<path d="M4 20L20 4"/><circle cx="7" cy="14" r="1.5"/><circle cx="12" cy="10" r="1.5"/><circle cx="16" cy="7" r="1.5"/>',
  news: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>', bell: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  check: '<path d="M4 12l5 5L20 6"/>', people: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2"/><path d="M15 15c3 0 6 1.5 6 4"/>',
  doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/>', tools: '<path d="M14 6l4 4-8 8H6v-4z"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  learn: '<path d="M3 7l9-4 9 4-9 4z"/><path d="M7 9v5c0 1.5 2.2 3 5 3s5-1.5 5-3V9M21 7v6"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2"/>',
  journal: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6"/>',
  ai: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4M10 10h4v4h-4z"/>',
  world: '<circle cx="12" cy="12" r="9"/><path d="M4 9h16M4 15h16M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.8.4-1 1-1 1.7M12 17h.01"/>',
};
const NAV = [['', [['#/', 'Market Overview', 'today'], ['#/watchlist', 'Watchlist', 'list']]],
  ['Trading', [['#/today', 'Session dashboard', 'markets'], ['#/outlook', 'Session outlook', 'outlook'], ['#/big', 'Big companies', 'list'], ['#/heat', 'Heatmap', 'heat'], ['#/volume', 'Volume', 'vol'], ['#/news', 'What happened', 'news'], ['#/calendar', "What's coming", 'cal'], ['#/alerts', 'Alerts', 'bell'], ['#/report', 'Daily reports', 'doc'], ['#/journal', 'My trades', 'journal']]],
  ['Macro', [['#/ai', 'AI & Tech', 'ai'], ['#/world', 'World', 'world'], ['#/markets', 'Markets', 'markets'], ['#/economy', 'Economy', 'globe'], ['#/sectors', 'Sectors & valuation', 'sectors'], ['#/screener', 'Screener', 'screen']]],
  ['Research', [['#/radar', 'Smart-money radar', 'radar'], ['#/insiders', 'Insider trades', 'ins'], ['#/congress', 'Congress trades', 'cap'], ['#/net', 'Connections', 'net'], ['#/people', 'People', 'people'], ['#/corr', 'Correlations', 'corr'], ['#/checks', 'Checks', 'check']]],
  ['', [['#/tools', 'Tools', 'tools'], ['#/glossary', 'Glossary', 'learn'], ['#/settings', 'Settings', 'gear'], ['#/help', 'Help', 'help']]]];
function renderNav() {
  const cur = location.hash || '#/';
  const curName = NAV.flatMap(([, items]) => items).find(([h]) => (h === '#/' ? cur === '#/' || cur === '' || cur === '#' : cur.startsWith(h)))?.[1] || '';
  $('#nav').innerHTML = `<div class="brand"><span class="logo"><img src="img/logo.svg" alt=""></span><div class="wordmark">Black <span>Terminal</span></div>` +
    `<button class="navbtn" type="button" aria-label="Open the menu" aria-expanded="false"><span>${curName || 'Menu'}</span><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button></div>` +
    `<div class="navlinks">` + NAV.map(([sect, items]) => (sect ? `<div class="sect">${sect}</div>` : '<div class="sect"></div>') + items.map(([h, l, ic]) =>
      `<a href="${h}" class="${(h === '#/' ? cur === '#/' || cur === '' || cur === '#' : cur.startsWith(h)) ? 'on' : ''}"><svg viewBox="0 0 24 24">${ICON[ic]}</svg><span>${l}</span></a>`).join('')).join('') + `</div>`;
  const nav = $('#nav'), btn = nav.querySelector('.navbtn');
  nav.classList.remove('open');
  btn.onclick = () => { const o = nav.classList.toggle('open'); btn.setAttribute('aria-expanded', o ? 'true' : 'false'); };
}

// ---------------------------------------------------------------- command line
const GLOBAL = { HOME: '#/', H: '#/', CORR: '#/corr', NET: '#/net', MAP: '#/net', ECO: '#/eco', NEWS: '#/news', N: '#/news',
  ALRT: '#/alerts', ALERTS: '#/alerts', CHK: '#/checks', CHECKS: '#/checks', RPT: '#/report', REPORT: '#/report',
  SET: '#/settings', SETTINGS: '#/settings', HELP: '#/help', OPP: '#/', HEAT: '#/heat', PPL: '#/people',
  MKT: '#/markets', MARKETS: '#/markets', WEI: '#/markets', ECON: '#/economy', COUNTRY: '#/economy/countries', SECT: '#/sectors', SECTORS: '#/sectors',
  SCRN: '#/screener', OUTLOOK: '#/outlook', FORECAST: '#/outlook', COUNCIL: '#/outlook', MODELSREC: '#/outlook/record', RADAR: '#/radar', SMART: '#/radar', SIGNALS: '#/radar', PDUFA: '#/radar/catalysts', FDA: '#/radar/catalysts', CATALYSTS: '#/radar/catalysts', TRACK: '#/radar/tracks', INSIDER: '#/insiders', INS: '#/insiders', CONGRESS: '#/congress', CONG: '#/congress', VOL: '#/volume', EQS: '#/screener', WL: '#/watchlist', BIG: '#/big', OVERVIEW: '#/', TODAY: '#/today', TOOLS: '#/tools', SIZE: '#/tools',
  GLOSSARY: '#/glossary', GLOSS: '#/glossary', LEARN: '#/glossary', DEF: '#/glossary',
  CAL: '#/calendar', CALENDAR: '#/calendar', EVENTS: '#/calendar', EVTS: '#/calendar', COMING: '#/calendar',
  AI: '#/ai', TECH: '#/ai', MODELS: '#/ai/race', CAPEX: '#/ai/spend', WORLD: '#/world', INTL: '#/world', GLOBAL: '#/world', CHINA: '#/world',
  OIL: '#/world/energy', ENERGY: '#/world/energy', CMDTY: '#/world/energy', TRADE: '#/world/trade', TARIFF: '#/world/trade', TARIFFS: '#/world/trade',
  GEO: '#/world/risk', RISK: '#/world/risk', FX: '#/world/fx', BANKS: '#/world/fx', CB: '#/world/fx',
  JOURNAL: '#/journal', TRADES: '#/journal', JRNL: '#/journal', PNL: '#/journal' };
const FUNCS = { DES: 'overview', GO: 'overview', GP: 'overview', FA: 'fin', FIN: 'fin', IS: 'fin', BS: 'fin', CF: 'fin', VOL: 'volume', HP: 'volume', CONG: 'politics', PPL: 'people', MGMT: 'people', BOARD: 'people',
  NET: 'network', REL: 'network', SPLC: 'network', FIL: 'filings', SEC: 'filings', INS: 'insiders', N: 'news', NEWS: 'news',
  POL: 'politics', CHK: 'checks' };

function runCommand(raw) {
  const words = raw.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!words.length) return;
  if (GLOBAL[words[0]] && !(S.byT[words[0]])) { location.hash = GLOBAL[words[0]]; return; }
  let t = words[0];
  if (!S.byT[t]) {
    const q = raw.trim().toLowerCase();
    const hit = (S.overview?.tickers || []).find((f) => f.name.toLowerCase().includes(q) || f.t.toLowerCase() === q.replace(/\s/g, ''));
    if (!hit) { flash(`Unknown: ${raw}. Type HELP for commands.`); return; }
    t = hit.t;
  }
  const tab = FUNCS[words[1]] || 'overview';
  location.hash = `#/c/${encodeURIComponent(t)}/${tab}`;
}

function flash(msg) {
  const el = $('#flash'); el.textContent = msg; el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 3500);
}

// ---------------------------------------------------------------- header (clocks, session, feed)
function tickHeader() {
  const now = new Date();
  const s = session(now);
  $('#clocks').innerHTML = `${both(now, { secs: true, date: false })}<span class="dim small" title="Spain is ahead of New York by this many hours">+${offsets(now)}h</span>`;
  $('#session').className = `session ${s.state}`;
  $('#session').innerHTML = `<b>${s.label.charAt(0) + s.label.slice(1).toLowerCase()}</b>${s.holiday ? ' holiday' : ''}${s.early ? ' early close' : ''}
    <span>${s.nextLabel.toLowerCase()} in ${countdown(s.ms)}</span>`;
  $('#session').title = `${s.nextLabel}: ${exact(s.next)}`;
  const f = S.feed;
  $('#feed').className = `feed ${f.state}`;
  $('#feed').innerHTML = `<span class="dot"></span>${esc(f.msg)}`;
  if (S.meta) {
    const age = Math.round((now - new Date(S.meta.generated)) / 60000);
    $('#dataage').innerHTML = `<span class="when" data-tip="Robots' last update: ${exact(new Date(S.meta.generated))}">Updated ${age < 90 ? age + 'm' : Math.round(age / 60) + 'h'} ago</span>`;
  }
}

// ---------------------------------------------------------------- watchlist monitor (left)
let sortBy = localStorage.getItem('tt.sort') || 'group';
function renderWatch() {
  const ov = S.overview; if (!ov) return;
  const rows = [...ov.tickers];
  const val = (f) => ({ chg: -(px(f.t).chg ?? -99), att: -(f.attention || 0), rvol: -((volPace(f.t) ?? f.rvol) || 0), trend: -(f.trend || 0), t: f.t })[sortBy];
  let html = `<div class="wl-head"><span>${ov.tickers.length} stocks · <a href="#/big">full table</a></span><select id="sort">${[['group', 'By group'], ['chg', 'Biggest move'], ['att', 'Attention'], ['rvol', 'Volume'], ['trend', 'Trend']]
    .map(([k, l]) => `<option value="${k}" ${k === sortBy ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <table class="wl"><thead><tr><th>Tkr</th><th class="r">Last</th><th class="r">Chg</th><th class="r" title="Volume vs normal. During the session: today's volume vs what's normal by this time of day">Vol</th><th title="Trend score: left red = down, right green = up">Trend</th><th class="r" title="Attention score 0-100: how much is going on today">Att</th></tr></thead><tbody>`;
  const row = (f) => {
    const p = px(f.t); const pace = volPace(f.t);
    return `<tr data-t="${f.t}" class="${location.hash.includes(`/c/${encodeURIComponent(f.t)}`) ? 'sel' : ''}">
      <td>${tk(f.t)}${(f.setups || []).length ? '<span class="tag-dot" title="' + esc(f.setups.join(', ')) + '">•</span>' : ''}</td>
      <td class="r ${p.live ? 'live' : ''}" id="p-${f.t.replace('.', '_')}" data-px="${f.t}">${num(p.p)}</td><td class="r">${pct(p.chg)}</td>
      <td class="r">${rvolCell(pace ?? f.rvol)}</td><td>${trendBar(f.trend, f.trendLabel)}</td>
      <td class="r"><span class="att a${Math.min(4, Math.floor((f.attention || 0) / 20))}">${f.attention ?? ''}</span></td></tr>`;
  };
  if (sortBy === 'group') {
    const focus = ov.focus || [];
    const mine = focus.map((t) => rows.find((f) => f.t === t)).filter(Boolean);
    if (mine.length) html += `<tr class="grp"><td colspan="6"><a href="#/watchlist">My 4 (live watchlist)</a></td></tr>` + mine.map(row).join('');
    for (const [g, label] of Object.entries(ov.groups)) {
      const lst = rows.filter((f) => f.group === g && !focus.includes(f.t));
      if (!lst.length) continue;
      const gv = ov.vibe?.groups?.find((x) => x.g === g);
      html += `<tr class="grp"><td colspan="6">${esc(label)} ${gv ? pct(gv.chg) : ''}</td></tr>` + lst.map(row).join('');
    }
  } else {
    rows.sort((a, b) => (val(a) > val(b) ? 1 : -1));
    html += rows.map(row).join('');
  }
  html += '</tbody></table><div class="bench">' + (ov.benchmarks || []).map((b) => {
    const p = px(b.t);
    return `<div><span class="dim">${esc(b.t)}</span> ${num(p.p)} ${pct(p.chg)}</div>`;
  }).join('') + '</div>';
  $('#watch').innerHTML = html;
  flashPrices($('#watch'));
  $('#sort').onchange = (e) => { sortBy = e.target.value; localStorage.setItem('tt.sort', sortBy); renderWatch(); };
  $('#watch tbody').onclick = (e) => { const tr = e.target.closest('tr[data-t]'); if (tr && !e.target.closest('a')) location.hash = `#/c/${encodeURIComponent(tr.dataset.t)}`; };
}

// cheap live update of price cells only
let liveQueued = false;
function liveTick() {
  if (liveQueued) return; liveQueued = true;
  setTimeout(() => { liveQueued = false; if (document.activeElement?.id !== 'sort') renderWatch(); renderTape(); V.onLive?.(); focusTick(); }, 1000);
}

// ---------------------------------------------------------------- alerts panel (right)
let alertFilter = 'all';
function renderAlerts() {
  // the side panel shows the last 7 days; the Alerts page has the full 4-month history
  const cut7 = new Date(Date.now() - 7 * 864e5).toISOString();
  const list = allAlerts().filter((a) => (a.ts || '') >= cut7);
  const read = seen();
  const kinds = [['all', 'All'], ['high', 'Important'], ['live', 'Live'], ['insider', 'Insiders'], ['filing', 'Filings'], ['price', 'Price/vol'], ['macro', 'Macro']];
  const f = list.filter((a) => alertFilter === 'all' || (alertFilter === 'high' ? a.sev === 'high' : alertFilter === 'price' ? ['price', 'volume', 'setup', 'live'].includes(a.kind) : a.kind === alertFilter));
  const unread = list.filter((a) => !read[a.id]).length;
  $('#alertcount').textContent = unread || '';
  $('#alerts').innerHTML = `<div class="al-head"><span>${unread} unread · 7 days</span><a href="#/alerts" class="small">All 4 months</a></div>
    <div class="chips">${kinds.map(([k, l]) => `<button data-k="${k}" class="${k === alertFilter ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="al-list">${f.slice(0, 120).map((a) => V.alertItem(a, read)).join('') || '<div class="dim pad">Nothing yet.</div>'}</div>
    <div class="al-foot"><button id="markall">Mark all as read</button></div>`;
  $('#alerts .chips').onclick = (e) => { const b = e.target.closest('button'); if (b) { alertFilter = b.dataset.k; renderAlerts(); } };
  $('#markall').onclick = () => { list.forEach((a) => seen(a.id)); renderAlerts(); };
  $('#alerts .al-list').onclick = (e) => { const it = e.target.closest('[data-id]'); if (it) { seen(it.dataset.id); it.classList.remove('unread'); } };
}

// ---------------------------------------------------------------- router
// dates written by the robots as 2026-11-30 read as 30 Nov 2026 everywhere (text only: links, inputs and code are left alone)
const ISO_RX = /\b(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b(?![-:T\d])/g;
function readableDates(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (/\b20\d\d-\d\d-\d\d\b/.test(n.nodeValue) && !n.parentElement?.closest('input,textarea,pre,code,script,style,svg,.noiso') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const hits = []; let n;
  while ((n = w.nextNode())) hits.push(n);
  for (const t of hits) { ISO_RX.lastIndex = 0; t.nodeValue = t.nodeValue.replace(ISO_RX, (m, y, mo, d) => day(`${y}-${mo}-${d}`)); }
}

async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const view = $('#view');
  view.scrollTop = 0;
  // some words mean something else on these pages (e.g. "Reported" on Congress trades)
  view.dataset.gl = parts[0] === 'journal' ? 'journal' : parts[0] === 'congress' || (parts[0] === 'c' && parts[2] === 'politics') ? 'congress' : '';
  try {
    switch (parts[0]) {
      case '': case undefined: await overviewPage(view); break;
      case 'today': await V.home(view); break;
      case 'big': await V.watchTable(view); break;
      case 'c': await V.company(view, parts[1], parts[2] || 'overview'); break;
      case 'p': await V.personView(view, parts[1]); break;
      case 'e': await V.entityView(view, parts[1]); break;
      case 'net': await V.network(view); break;
      case 'corr': await V.corr(view); break;
      case 'eco': await V.eco(view); break;
      case 'news': await happenedPage(view); break;
      case 'calendar': await comingPage(view); break;
      case 'alerts': await alertsPage(view); break;
      case 'checks': await V.checksView(view); break;
      case 'report': await V.report(view, parts[1]); break;
      case 'journal': await journalPage(view, parts[1] || 'overview', parts[2]); break;
      case 'people': await V.peopleIndex(view); break;
      case 'heat': await V.heat(view); break;
      case 'watchlist': await focusPage(view); break;
      case 'ai': await aiPage(view, parts[1]); break;
      case 'world': await worldPage(view, parts[1]); break;
      case 'markets': await V.markets(view, parts[1]); break;
      case 'economy': await V.economy(view, parts[1]); break;
      case 'sectors': await V.sectors(view, parts[1], parts[2]); break;
      case 'screener': await V.screener(view); break;
      case 'tools': await V.tools(view); break;
      case 'radar': await radarPage(view, parts[1], parts[2]); break;
      case 'outlook': await outlookPage(view, parts[1], parts[2]); break;
      case 'insiders': await V.insidersPage(view); break;
      case 'congress': await V.congressPage(view, parts[1]); break;
      case 'volume': await V.volumePage(view); break;
      case 'settings': await V.settingsView(view, startLive); break;
      case 'help': V.helpView(view); break;
      case 'glossary': glossaryPage(view); break;
      default: view.innerHTML = '<div class="pad">Unknown page.</div>';
    }
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="pad err">Couldn't load this page: ${esc(e.message)}</div>`;
  }
  renderWatch();
  renderNav();
  flow(view.querySelector('.vibe'));
  countUp(view);
}

// ---------------------------------------------------------------- live tape (scrolls under the top bar)
function renderTape() {
  const ov = S.overview; if (!ov) return;
  const list = [...(ov.benchmarks || []).map((b) => b.t), ...ov.tickers.map((f) => f.t)];
  const item = (t) => { const p = px(t); return `<a href="#/c/${encodeURIComponent(t)}" data-tape="${esc(t)}"><b>${esc(t)}</b><span class="p">${num(p.p)}</span> ${pct(p.chg)}</a>`; };
  const track = $('#tape .track');
  if (!track.children.length) { const one = list.map(item).join(''); track.innerHTML = one + one; return; }
  track.querySelectorAll('[data-tape]').forEach((a) => { const p = px(a.dataset.tape); a.innerHTML = `<b>${esc(a.dataset.tape)}</b><span class="p">${num(p.p)}</span> ${pct(p.chg)}`; });
}

// ---------------------------------------------------------------- start
async function start() {
  $('#cmd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { runCommand(e.target.value); e.target.value = ''; e.target.blur(); } });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('#cmd').focus(); }
    if (e.key === 'Escape') $('#cmd').blur();
  });
  renderNav();
  $('#railseg').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $('#railseg').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    $('#watch').hidden = b.dataset.r !== 'watch'; $('#alerts').hidden = b.dataset.r !== 'alerts';
  };
  setInterval(tickHeader, 1000); tickHeader();
  try {
    await loadCore();
  } catch (e) {
    $('#view').innerHTML = `<div class="pad"><h2>Waiting for the first data run</h2><p>The data robots haven't filled the site yet.
      Once the GitHub "Collect data" job has run, refresh this page.</p><p class="dim">${esc(e.message)}</p></div>`;
    return;
  }
  if (S.meta?.sample) $('#banner').innerHTML = 'Sample data: the numbers on this preview are made up to show the layout. Real data appears once the robots have run.';
  on((what) => {
    if (what === 'live') liveTick();
    if (what === 'feed') tickHeader();
    if (what === 'alerts' || what === 'core') renderAlerts();
    if (what === 'refreshed') route();
  });
  window.addEventListener('hashchange', route);
  { // keep SVG chart text readable whatever the card width
    // and add the "i" explanation icons to any new labels
    let tm = 0; const fit = () => { clearTimeout(tm); tm = setTimeout(() => { fitCharts(document.getElementById('view') || document); annotate(document.getElementById('view')); annotate(document.getElementById('rail')); readableDates(document.getElementById('view')); readableDates(document.getElementById('rail')); polish(document.getElementById('view')); }, 60); };
    new MutationObserver(fit).observe(document.getElementById('view') || document.body, { childList: true, subtree: true });
    new MutationObserver(fit).observe(document.getElementById('rail') || document.body, { childList: true, subtree: true });
    initInfo();
    initPolish();
    window.addEventListener('resize', fit);
  }
  renderAlerts();
  renderTape();
  initGlow();
  await route();
  startRefresh();
  startLive();
}

start();

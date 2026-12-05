// Alfred Terminal: layout, command line, router, watchlist monitor and alerts panel.
import { both, countdown, offsets, session } from './time.js';
import { S, allAlerts, loadCore, on, px, seen, startLive, startRefresh, volPace } from './store.js';
import { esc, num, pct, rvolCell, sevDot, tk, trendBar } from './ui.js';
import * as V from './views.js';

const $ = (s) => document.querySelector(s);

// ---------------------------------------------------------------- command line
const GLOBAL = { HOME: '#/', H: '#/', CORR: '#/corr', NET: '#/net', MAP: '#/net', ECO: '#/eco', NEWS: '#/news', N: '#/news',
  ALRT: '#/alerts', ALERTS: '#/alerts', CHK: '#/checks', CHECKS: '#/checks', RPT: '#/report', REPORT: '#/report',
  SET: '#/settings', SETTINGS: '#/settings', HELP: '#/help', OPP: '#/', HEAT: '#/heat', PPL: '#/people' };
const FUNCS = { DES: 'overview', GO: 'overview', GP: 'overview', FA: 'fin', FIN: 'fin', PPL: 'people', MGMT: 'people', BOARD: 'people',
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
  $('#clocks').innerHTML = `${both(now, { secs: true, date: false })}<span class="dim small">ES = NY +${offsets(now)}h</span>`;
  $('#session').className = `session ${s.state}`;
  $('#session').innerHTML = `<b>${s.label}</b>${s.holiday ? ' (holiday)' : ''}${s.early ? ' (early close 13:00 NY)' : ''}
    <span class="dim">${s.nextLabel} in</span> ${countdown(s.ms)} <span class="dim">at</span> ${both(s.next, { date: 'auto' })}`;
  const f = S.feed;
  $('#feed').className = `feed ${f.state}`;
  $('#feed').innerHTML = `<span class="dot"></span>${esc(f.msg)}`;
  if (S.meta) {
    const age = Math.round((now - new Date(S.meta.generated)) / 60000);
    $('#dataage').innerHTML = `Data ${age < 90 ? age + ' min' : Math.round(age / 60) + ' h'} old`;
  }
}

// ---------------------------------------------------------------- watchlist monitor (left)
let sortBy = localStorage.getItem('tt.sort') || 'group';
function renderWatch() {
  const ov = S.overview; if (!ov) return;
  const rows = [...ov.tickers];
  const val = (f) => ({ chg: -(px(f.t).chg ?? -99), att: -(f.attention || 0), rvol: -((volPace(f.t) ?? f.rvol) || 0), trend: -(f.trend || 0), t: f.t })[sortBy];
  let html = `<div class="wl-head"><span>WATCHLIST</span><select id="sort">${[['group', 'By group'], ['chg', 'Biggest move'], ['att', 'Attention'], ['rvol', 'Volume'], ['trend', 'Trend']]
    .map(([k, l]) => `<option value="${k}" ${k === sortBy ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <table class="wl"><thead><tr><th>Tkr</th><th class="r">Last</th><th class="r">Chg</th><th class="r" title="Volume vs normal. During the session: today's volume vs what's normal by this time of day">Vol</th><th title="Trend score: left red = down, right green = up">Trend</th><th class="r" title="Attention score 0-100: how much is going on today">Att</th></tr></thead><tbody>`;
  const row = (f) => {
    const p = px(f.t); const pace = volPace(f.t);
    return `<tr data-t="${f.t}" class="${location.hash.includes(`/c/${encodeURIComponent(f.t)}`) ? 'sel' : ''}">
      <td>${tk(f.t)}${(f.setups || []).length ? '<span class="tag-dot" title="' + esc(f.setups.join(', ')) + '">•</span>' : ''}</td>
      <td class="r ${p.live ? 'live' : ''}" id="p-${f.t.replace('.', '_')}">${num(p.p)}</td><td class="r">${pct(p.chg)}</td>
      <td class="r">${rvolCell(pace ?? f.rvol)}</td><td>${trendBar(f.trend, f.trendLabel)}</td>
      <td class="r"><span class="att a${Math.min(4, Math.floor((f.attention || 0) / 20))}">${f.attention ?? ''}</span></td></tr>`;
  };
  if (sortBy === 'group') {
    for (const [g, label] of Object.entries(ov.groups)) {
      const lst = rows.filter((f) => f.group === g);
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
  $('#sort').onchange = (e) => { sortBy = e.target.value; localStorage.setItem('tt.sort', sortBy); renderWatch(); };
  $('#watch tbody').onclick = (e) => { const tr = e.target.closest('tr[data-t]'); if (tr && !e.target.closest('a')) location.hash = `#/c/${encodeURIComponent(tr.dataset.t)}`; };
}

// cheap live update of price cells only
let liveQueued = false;
function liveTick() {
  if (liveQueued) return; liveQueued = true;
  setTimeout(() => { liveQueued = false; if (document.activeElement?.id !== 'sort') renderWatch(); V.onLive?.(); }, 1000);
}

// ---------------------------------------------------------------- alerts panel (right)
let alertFilter = 'all';
function renderAlerts() {
  const list = allAlerts();
  const read = seen();
  const kinds = [['all', 'All'], ['high', 'Important'], ['live', 'Live'], ['insider', 'Insiders'], ['filing', 'Filings'], ['price', 'Price/vol'], ['macro', 'Macro']];
  const f = list.filter((a) => alertFilter === 'all' || (alertFilter === 'high' ? a.sev === 'high' : alertFilter === 'price' ? ['price', 'volume', 'setup', 'live'].includes(a.kind) : a.kind === alertFilter));
  const unread = list.filter((a) => !read[a.id]).length;
  $('#alerts').innerHTML = `<div class="al-head"><span>ALERTS <b class="badge">${unread}</b></span><a href="#/alerts" class="dim small">all ›</a></div>
    <div class="chips">${kinds.map(([k, l]) => `<button data-k="${k}" class="${k === alertFilter ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="al-list">${f.slice(0, 120).map((a) => V.alertItem(a, read)).join('') || '<div class="dim pad">Nothing yet.</div>'}</div>
    <div class="al-foot"><button id="markall">Mark all as read</button></div>`;
  $('#alerts .chips').onclick = (e) => { const b = e.target.closest('button'); if (b) { alertFilter = b.dataset.k; renderAlerts(); } };
  $('#markall').onclick = () => { list.forEach((a) => seen(a.id)); renderAlerts(); };
  $('#alerts .al-list').onclick = (e) => { const it = e.target.closest('[data-id]'); if (it) { seen(it.dataset.id); it.classList.remove('unread'); } };
}

// ---------------------------------------------------------------- router
async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const view = $('#view');
  view.scrollTop = 0;
  try {
    switch (parts[0]) {
      case '': case undefined: await V.home(view); break;
      case 'c': await V.company(view, parts[1], parts[2] || 'overview'); break;
      case 'p': await V.personView(view, parts[1]); break;
      case 'e': await V.entityView(view, parts[1]); break;
      case 'net': await V.network(view); break;
      case 'corr': await V.corr(view); break;
      case 'eco': await V.eco(view); break;
      case 'news': await V.newsView(view); break;
      case 'alerts': await V.alertsView(view); break;
      case 'checks': await V.checksView(view); break;
      case 'report': await V.report(view, parts[1]); break;
      case 'people': await V.peopleIndex(view); break;
      case 'heat': await V.heat(view); break;
      case 'settings': await V.settingsView(view, startLive); break;
      case 'help': V.helpView(view); break;
      default: view.innerHTML = '<div class="pad">Unknown page.</div>';
    }
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="pad err">Couldn't load this page: ${esc(e.message)}</div>`;
  }
  renderWatch();
  document.querySelectorAll('#fkeys a').forEach((a) => a.classList.toggle('on', location.hash === a.getAttribute('href') || (a.getAttribute('href') === '#/' && !location.hash.replace('#/', ''))));
}

// ---------------------------------------------------------------- start
async function start() {
  $('#cmd').addEventListener('keydown', (e) => { if (e.key === 'Enter') { runCommand(e.target.value); e.target.value = ''; e.target.blur(); } });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('#cmd').focus(); }
    if (e.key === 'Escape') $('#cmd').blur();
  });
  setInterval(tickHeader, 1000); tickHeader();
  try {
    await loadCore();
  } catch (e) {
    $('#view').innerHTML = `<div class="pad"><h2>Waiting for the first data run</h2><p>The data robots haven't filled the site yet.
      Once the GitHub "Collect data" job has run, refresh this page.</p><p class="dim">${esc(e.message)}</p></div>`;
    return;
  }
  if (S.meta?.sample) $('#banner').innerHTML = 'SAMPLE DATA: everything you see is made up to preview the layout. Real data appears after the robots run.';
  on((what) => {
    if (what === 'live') liveTick();
    if (what === 'feed') tickHeader();
    if (what === 'alerts' || what === 'core') renderAlerts();
    if (what === 'refreshed') route();
  });
  window.addEventListener('hashchange', route);
  renderAlerts();
  await route();
  startRefresh();
  startLive();
}

start();

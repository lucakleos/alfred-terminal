// News & events ("What happened"), the calendar ("What's coming") and the Alerts page.
// Data: data/feed.json and data/calendar.json, built by the robots (collector/feed.py), plus the
// live alerts this browser raises itself. Every item says: when (New York + Spain), what kind of thing it is,
// where it came from, how reliable that source is, who it affects, how it compares with before and
// how the price reacted since. Calendar items add how sure the date is, the estimate vs the previous
// number, and what usually happens on such days (measured on ~5 years of prices).
import { ES, NY, exact, fromWall, wall } from './time.js';
import { S, allAlerts, lazy, on, px, seen } from './store.js';
import { esc, help, tk } from './ui.js';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
const toMs = (x) => (typeof x === 'number' ? (x < 1e12 ? x * 1000 : x) : Date.parse(x));
const signed = (x, d = 1) => (x == null ? '–' : `${x > 0 ? '+' : ''}${Number(x).toFixed(d)}%`);
const cls = (x) => (x > 0 ? 'up' : x < 0 ? 'dn' : '');

// The number on the right of a news item = how much the stock moved SINCE the item came out
// (price then vs now). It is not a good/bad score for the news. With live prices on, it is
// recomputed from the live price; otherwise it is as of the robots' last run (hourly).
const MOVE_TIP = 'How much the stock moved since this came out (price then vs price now). It is not a good or bad score for the news: big news is often already in the price, because the stock moved before the article was written.';
function moveNow(r) {
  if (!r || r.pct == null) return null;
  if (r.p0 && /^since/i.test(r.label || '')) { const q = px(r.t); if (q.live && q.p) return { pct: (q.p / r.p0 - 1) * 100, live: true }; }
  return { pct: r.pct, live: false };
}
function moveHtml(r, cssBox) {
  const m = moveNow(r);
  if (!m) return '';
  const since = /^since/i.test(r.label || '');
  const lab = since ? `since news${m.live ? ' · live' : ''}` : (r.label || '').toLowerCase();
  return `<span class="${cssBox}" title="${esc(since ? MOVE_TIP : r.label || '')}" ${since && r.p0 ? `data-mv="${esc(r.t)}" data-p0="${r.p0}"` : ''}><span class="dim small">${esc(r.t)}</span><b class="${cls(m.pct)}">${signed(m.pct)}</b><span class="dim small mv-l">${esc(lab)}</span></span>`;
}
// keep the "since news" numbers moving with the live feed (at most every 2 s)
let mvT = 0;
on((what) => {
  if (what !== 'live' || Date.now() - mvT < 2000) return;
  mvT = Date.now();
  document.querySelectorAll('[data-mv]').forEach((el) => {
    const q = px(el.dataset.mv); const p0 = +el.dataset.p0;
    if (!q.live || !q.p || !p0) return;
    const pct = (q.p / p0 - 1) * 100; const b = el.querySelector('b');
    b.textContent = signed(pct); b.className = cls(pct); el.querySelector('.mv-l').textContent = 'since news · live';
  });
});

function clock(ms) {
  const d = new Date(ms), n = wall(d, NY), e = wall(d, ES);
  return { ny: `${pad(n.h)}:${pad(n.mi)}`, es: `${pad(e.h)}:${pad(e.mi)}`, nyDay: n.ymd, esDay: e.ymd };
}
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60 ? `${m % 60}m ` : ''}ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d > 1 ? 's' : ''} ago`;
}
function until(ms) {
  const m = Math.round((ms - Date.now()) / 60000);
  if (m < 0) return m > -120 ? 'just passed' : 'passed';
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `in ${h}h ${pad(m % 60)}m`;
  return `in ${Math.round(h / 24)} days`;
}
const todayNY = () => wall(new Date(), NY).ymd;
function addDays(ymd, k) { const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); }
function dayHead(ymd) {
  const t = todayNY();
  const rel = ymd === t ? 'Today' : ymd === addDays(t, -1) ? 'Yesterday' : ymd === addDays(t, 1) ? 'Tomorrow' : '';
  const d = new Date(ymd + 'T12:00:00Z');
  const label = `${d.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
  return rel ? `${rel} <span class="dim">· ${label}</span>` : label;
}

// ---------------------------------------------------------------- labels
const KIND = {
  news: ['News', 'k-news'], econ: ['Economic data', 'k-econ'], earnings: ['Earnings', 'k-earn'], filing: ['SEC filing', 'k-sec'],
  insider: ['Insider trade', 'k-ins'], congress: ['Congress trade', 'k-cong'], alert: ['Robot alert', 'k-alert'], live: ['Live alert', 'k-alert'],
  fed: ['Federal Reserve', 'k-econ'], dividend: ['Dividend', 'k-div'], market: ['Market calendar', 'k-mkt'], company: ['Company', 'k-sec'],
  tech: ['Tech event', 'k-tech'], world: ['World event', 'k-world'],
};
const TRUST = {
  official: ['✓ Official', 't-off'], confirmed: ['✓✓ Confirmed', 't-conf'], reliable: ['✓ Reliable newsroom', 't-rel'], measured: ['= Measured', 't-off'],
  unconfirmed: ['? Unconfirmed', 't-unc'], unverified: ['· Not verified', 't-unv'], opinion: ['” Opinion', 't-op'],
};
const TIER = { official: 'official source', major: 'major newsroom', trade: 'specialist trade press', analysis: 'analysis / opinion site', aggregator: 'republishes other sites', unknown: 'unknown or small publisher' };
const REL = { supplier: 'supply chain', customer: 'supply chain', peer: 'peer', partner: 'partner', competitor: 'competitor', investor: 'investor link', regulator: 'regulator' };
const CERT = {
  scheduled: ['✓ Scheduled', 'c-sch', 'The date and time are officially fixed.'],
  expected: ['≈ Expected', 'c-exp', 'Very likely, but the exact date or time is not officially confirmed yet.'],
  possible: ['? Possible', 'c-pos', 'May or may not happen. The chance is measured from what happened in the past.'],
};
const IMPACT = { high: ['High impact', 3], med: ['Medium impact', 2], low: ['Low impact', 1] };

const links = (i) => (i.linked || []).slice(0, 4).map((l) => `${tk(l.t)} <span class="dim">(${esc(REL[l.rel] || l.rel)})</span>`).join(' · ');
const sensitive = (lst) => (lst || []).slice(0, 5).map((s) => `${tk(s.t)} <span class="dim">${s.ratio}×</span>`).join(' · ');

// ---------------------------------------------------------------- one timeline item
export function feedItem(i, { unread = false, explain = '', compact = false } = {}) {
  const ms = toMs(i.ts), c = clock(ms);
  const k = KIND[i.kind] || [i.kind, ''];
  const tr = TRUST[i.trust?.level] || TRUST.unverified;
  const imp = i.importance || 1;
  const url = i.source?.url;
  const title = url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(i.title)}</a>` : esc(i.title);
  const srcs = i.nSources > 1 ? (i.sources || []).map((s) =>
    `<div>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>` : esc(s.name)} <span class="dim">${esc(TIER[s.tier] || '')}</span></div>`).join('') : '';
  const r = i.reaction;
  // always visible: source + reliability badge + the stocks it affects; the rest opens under "Details"
  const affects = i.tickers?.length && !(compact && i.tickers.length === 1 && i.title.startsWith(i.tickers[0])) ? i.tickers.map((t) => tk(t)).join(' · ') : '';
  const meta = `<div class="ev-meta"><span class="dim">${esc(i.source?.name || 'Unknown')}${i.nSources > 1 ? ` + ${i.nSources - 1} more` : ''}</span> <span class="tb ${tr[1]}" title="${esc(i.trust?.why || '')}">${tr[0]}</span>${affects ? ` <span class="dim">·</span> ${affects}` : ''}</div>`;
  const facts = [
    ['Reliability', `<span class="tb ${tr[1]}">${tr[0]}</span> <span class="dim">${esc(i.trust?.why || '')}</span>`],
    i.nSources > 1 ? ['Sources', srcs] : null,
    i.linked?.length ? ['Linked', links(i)] : null,
    i.sensitive?.length ? ['Moves most', `${sensitive(i.sensitive)} <span class="dim">(how much more than on a normal day your stocks moved on past releases like this)</span>`] : null,
    i.compare?.length ? ['Compared', i.compare.map(esc).join('<br>')] : null,
    explain ? ['What it means', esc(explain)] : null,
  ].filter(Boolean);
  const what = [explain ? 'what it means' : '', i.linked?.length ? `linked stocks (${i.linked.length})` : '', i.sensitive?.length ? 'who moves most' : '', i.compare?.length ? 'compared with before' : ''].filter(Boolean);
  return `<article class="ev imp${imp}${unread ? ' unread' : ''}" ${i.alertId ? `data-id="${esc(i.alertId)}"` : ''}>
    <div class="ev-t"><b>${c.ny}<i>NY</i></b><span>${c.es}<i>ES</i></span><em class="when" data-tip="${esc(exact(ms))}">${ago(ms)}</em></div>
    <div class="ev-m">
      <div class="ev-tags"><span class="kb ${k[1]}">${k[0]}</span>${i.topic && i.topic !== k[0] ? `<span class="tg">${esc(i.topic)}</span>` : ''}${imp === 3 ? '<span class="tg imp">Important</span>' : ''}${i.tone != null && Math.abs(i.tone) >= 0.2 ? `<span class="tg ${cls(i.tone)}">${i.tone > 0 ? 'Positive tone' : 'Negative tone'}</span>` : ''}</div>
      <div class="ev-h">${title}</div>
      ${i.sub ? `<div class="ev-s${i.kind === 'news' ? ' src' : ''}">${esc(i.sub)}</div>` : ''}
      ${meta}
      <details class="ev-more"><summary>Details${what.length ? `<span class="dim">: ${what.join(', ')}</span>` : ''}</summary><dl class="ev-f">${facts.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></details>
    </div>
    <div class="ev-r">${moveHtml(r, 'mv')}</div>
  </article>`;
}

function grouped(list, render) {
  let out = '', cur = '';
  for (const i of list) {
    const d = clock(toMs(i.ts)).nyDay;
    if (d !== cur) { cur = d; const n = list.filter((x) => clock(toMs(x.ts)).nyDay === d); out += `<div class="ev-day"><span>${dayHead(d)}</span><span class="dim small">${n.length} item${n.length > 1 ? 's' : ''}${n.filter((x) => x.importance === 3).length ? ` · ${n.filter((x) => x.importance === 3).length} important` : ''}</span></div>`; }
    out += render(i);
  }
  return out;
}

const chip = (key, val, label, cur) => `<button data-${key}="${val}" class="${cur === val ? 'on' : ''}">${label}</button>`;

// ---------------------------------------------------------------- WHAT HAPPENED
const H_RANGE = [['1h', 'Last hour', 3600], ['today', 'Today', 0], ['3d', '3 days', 3 * 86400], ['7d', '7 days', 7 * 86400], ['30d', '30 days', 30 * 86400]];
const H_KIND = [['all', 'All'], ['news', 'News'], ['econ', 'Economic data'], ['earnings', 'Earnings'], ['filing', 'SEC filings'], ['insider', 'Insiders'], ['congress', 'Congress'], ['alert', 'Robot alerts']];
let hq = { range: '3d', kind: 'all', imp: false, hideOp: localStorage.getItem('tt.hideOp') !== '0', hideUnv: false, q: '', n: 40 };

export async function happenedPage(el) {
  const f = await lazy('timeline', 'feed.json').catch(() => null);
  if (!f) { el.innerHTML = '<h2>What happened</h2><p class="dim">The news timeline is built by the robots on their next run. Check back in a few minutes.</p>'; return; }
  const items = f.items || [];
  const now = Date.now() / 1000;
  const cal = await lazy('calendar', 'calendar.json').catch(() => null);
  const draw = () => {
    const r = H_RANGE.find((x) => x[0] === hq.range);
    const lo = hq.range === 'today' ? Date.parse(new Date().toISOString().slice(0, 10)) / 1000 - 0 : now - r[2];
    const tdy = todayNY();
    const inRange = items.filter((i) => (hq.range === 'today' ? clock(i.ts * 1000).nyDay === tdy : i.ts >= lo));
    const q = hq.q.trim().toLowerCase();
    let hiddenOp = 0, hiddenUnv = 0;
    const list = inRange.filter((i) => {
      if (hq.kind !== 'all' && i.kind !== hq.kind) return false;
      if (hq.imp && i.importance < 3) return false;
      if (q && !(i.tickers || []).some((t) => t.toLowerCase() === q) && !i.title.toLowerCase().includes(q) && !(i.source?.name || '').toLowerCase().includes(q)) return false;
      if (hq.hideOp && i.trust?.level === 'opinion') { hiddenOp++; return false; }
      if (hq.hideUnv && i.trust?.level === 'unverified') { hiddenUnv++; return false; }
      return true;
    });
    const count = (s) => items.filter((i) => i.ts >= now - s).length;
    const impToday = items.filter((i) => clock(i.ts * 1000).nyDay === tdy && i.importance === 3).length;
    const next = (cal?.events || []).filter((e) => e.impact === 'high' && e.certainty !== 'possible' && e.ts && e.ts * 1000 > Date.now())[0];
    el.innerHTML = `<h2>What happened ${help('Everything that came out about your stocks and the market, newest first: news, economic data, earnings, SEC filings, insider and Congress trades and the robots\' alerts. Each item shows the source, how reliable it is, who it affects, how it compares with before and how the price moved since.')}</h2>
      <p class="lede">One timeline for news, data and filings. Times are New York and Spain. Robots refresh it every hour during the session.</p>
      <div class="ev-sum">
        <div><span class="l">Last hour</span><b>${count(3600)}</b></div>
        <div><span class="l">Last 24 hours</span><b>${count(86400)}</b></div>
        <div><span class="l">Important today</span><b>${impToday}</b></div>
        <a href="#/calendar"><span class="l">Next big event</span><b class="nx">${next ? `${esc(next.title)}` : '–'}</b>${next ? `<span class="dim small">${until(next.ts * 1000)}</span>` : ''}</a>
      </div>
      <div class="ev-bar">
        <div class="seg2">${H_RANGE.map(([k, l]) => chip('r', k, l, hq.range)).join('')}</div>
        <div class="chips flat">${H_KIND.map(([k, l]) => chip('k', k, l, hq.kind)).join('')}</div>
        <div class="ev-tg">
          <label><input type="checkbox" id="h-imp" ${hq.imp ? 'checked' : ''}> Important only</label>
          <label><input type="checkbox" id="h-op" ${hq.hideOp ? 'checked' : ''}> Hide opinion pieces</label>
          <label><input type="checkbox" id="h-unv" ${hq.hideUnv ? 'checked' : ''}> Hide not verified</label>
          <input type="text" id="h-q" placeholder="Ticker, word or source" value="${esc(hq.q)}">
        </div>
      </div>
      <div class="ev-count dim small">${list.length.toLocaleString()} items${hiddenOp ? ` · ${hiddenOp} opinion pieces hidden` : ''}${hiddenUnv ? ` · ${hiddenUnv} not-verified stories hidden` : ''} · updated ${ago(Date.parse(f.generated))}</div>
      ${trustLegend()}
      <div class="ev-list">${grouped(list.slice(0, hq.n), (i) => feedItem(i)) || '<div class="dim pad">Nothing in this window. Try a longer time range or fewer filters.</div>'}</div>
      ${list.length > hq.n ? `<button class="btn more">Show ${Math.min(60, list.length - hq.n)} older (${(list.length - hq.n).toLocaleString()} left)</button>` : ''}`;
    el.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { hq = { ...hq, range: b.dataset.r, n: 40 }; draw(); }));
    el.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { hq = { ...hq, kind: b.dataset.k, n: 40 }; draw(); }));
    el.querySelector('#h-imp').onchange = (e) => { hq.imp = e.target.checked; draw(); };
    el.querySelector('#h-op').onchange = (e) => { hq.hideOp = e.target.checked; localStorage.setItem('tt.hideOp', hq.hideOp ? '1' : '0'); draw(); };
    el.querySelector('#h-unv').onchange = (e) => { hq.hideUnv = e.target.checked; draw(); };
    el.querySelector('#h-q').onchange = (e) => { hq = { ...hq, q: e.target.value, n: 40 }; draw(); };
    const m = el.querySelector('.more'); if (m) m.onclick = () => { hq.n += 60; draw(); };
  };
  draw();
}

function trustLegend() {
  const rows = [['official', 'From the company itself, an official body (SEC, Fed, government statistics) or a legal filing.'],
    ['confirmed', 'At least two major newsrooms reported the same story.'], ['reliable', 'One major newsroom with editors (Reuters, Bloomberg, CNBC, WSJ...).'],
    ['measured', 'Calculated by the robots from prices and volumes: a fact, not an opinion.'], ['unconfirmed', 'Based on unnamed sources or plans not decided yet ("in talks", "considering").'],
    ['unverified', 'Small or unknown publisher, or the feed did not say who wrote it. Check before acting.'], ['opinion', 'A view or analysis, not new facts.']];
  return `<details class="ev-legend"><summary>How reliability is judged</summary>${rows.map(([k, t]) => `<div><span class="tb ${TRUST[k][1]}">${TRUST[k][0]}</span> <span class="dim">${t}</span></div>`).join('')}</details>`;
}

// ---------------------------------------------------------------- WHAT'S COMING
const C_RANGE = [['today', 'Today', 0], ['week', '7 days', 7], ['2w', '14 days', 14], ['all', '45 days', 45]];
const C_KIND = [['all', 'All'], ['econ', 'Economic data'], ['fed', 'Fed'], ['world', 'World & central banks'], ['tech', 'Tech & medical events'], ['earnings', 'Earnings'], ['dividend', 'Dividends'], ['market', 'Market days'], ['maybe', 'Expected & possible']];
let cq = { range: '2w', kind: 'all', high: false, q: '' };

function bar(v, max, cls2 = '') { return `<span class="hbar ${cls2}"><span style="width:${Math.max(2, Math.min(100, (v / max) * 100))}%"></span></span>`; }

function effectBox(e) {
  const b = e.effect?.base;
  if (!b) return '';
  const mx = Math.max(b.avgAbs, b.normalAbs) * 1.15, mp = Math.max(b.bigPct, b.normalBigPct, 1) * 1.15;
  return `<div class="ev-box"><div class="bx-h">What usually happens ${help('Measured, not predicted: how the S&P 500 (SPY) moved on the past days with this same event, compared with all other trading days, over the last ~5 years.')}
      <span class="dim small">S&P 500 on the last ${b.n} of these days${b.since ? `, since ${b.since.slice(0, 4)}` : ''}</span></div>
    <div class="bx-g">
      <span>Average move</span><b>±${b.avgAbs.toFixed(2)}%</b>${bar(b.avgAbs, mx, 'acc')}
      <span class="dim">Normal day</span><b class="dim">±${b.normalAbs.toFixed(2)}%</b>${bar(b.normalAbs, mx)}
      <span>Chance of a 1%+ move</span><b>${b.bigPct}%</b>${bar(b.bigPct, mp, 'acc')}
      <span class="dim">Normal day</span><b class="dim">${b.normalBigPct}%</b>${bar(b.normalBigPct, mp)}
      <span>S&P closed higher</span><b>${b.upPct}%</b><span class="dim small">of these days</span>
    </div>
    ${e.effect.sensitive?.length ? `<div class="bx-s"><span class="dim">Your stocks that move most on these days:</span> ${sensitive(e.effect.sensitive)} <span class="dim small">(× their normal daily move)</span></div>` : ''}
  </div>`;
}

function earnBox(e) {
  const h = e.earn?.hist || [], st = e.earn?.stats;
  if (!h.length) return '';
  const mx = Math.max(...h.map((x) => Math.abs(x.move)), 1);
  const cols = h.map((x) => {
    const hpx = Math.round((Math.abs(x.move) / mx) * 46) + 2, d = new Date(x.date + 'T12:00:00Z');
    const s = x.surprise == null ? '' : x.surprise > 0 ? `<span class="up">beat</span>` : `<span class="dn">miss</span>`;
    return `<div class="erx-c" title="${esc(x.date)}: opened ${signed(x.gap)}, closed ${signed(x.move)}${x.surprise != null ? `, EPS ${x.surprise > 0 ? 'beat' : 'missed'} by ${Math.abs(x.surprise).toFixed(1)}%` : ''}">
      <span class="v ${cls(x.move)}">${signed(x.move)}</span><span class="col"><span class="b ${cls(x.move)}" style="height:${hpx}px;${x.move < 0 ? 'top:50%' : 'bottom:50%'}"></span></span>
      <span class="d">${MON[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}</span><span class="d">${s}</span></div>`;
  }).join('');
  const nm = e.normalMove;
  return `<div class="ev-box"><div class="bx-h">Past reactions ${help('How the stock moved in the session right after each of its last reports (close vs the close before the report). "Beat" or "miss" compares the reported earnings per share with what analysts expected.')}
      <span class="dim small">next session after each of the last ${h.length} reports</span></div>
    <div class="erx">${cols}</div>
    ${st ? `<div class="bx-g bx-g2">
      <span>Average move after results</span><b>±${st.avgAbsMove}%</b><span class="dim small">${nm ? `a normal day is ±${nm}%, so about ${(st.avgAbsMove / nm).toFixed(1)}× bigger` : ''}</span>
      <span>Average opening gap</span><b>±${st.avgAbsGap}%</b><span></span>
      <span>Closed higher</span><b>${st.up} of ${st.n}</b><span class="dim small">times</span>
      ${st.nSurp ? `<span>Beat the estimate</span><b>${st.beats} of ${st.nSurp}</b><span class="dim small">${st.beats ? `and rose after ${st.upAfterBeat} of those ${st.beats} beats` : ''}</span>` : ''}
      <span>Biggest move</span><b class="${cls(st.maxMove)}">${signed(st.maxMove)}</b><span></span>
    </div>` : ''}
  </div>`;
}

function timeCol(e, c, hasTime) {
  if (e.kind === 'earnings' && /after|before/i.test(e.when || '')) {
    const after = /after/i.test(e.when), k = clock(fromWall(e.date, after ? '16:00' : '09:30', NY).getTime());
    return `<b class="sm">${after ? 'After close' : 'Before open'}</b><span>${after ? 'from' : 'by'} ${k.ny}<i>NY</i></span><span>${after ? 'from' : 'by'} ${k.es}<i>ES</i></span>`;
  }
  if (hasTime && c) return `<b>${c.ny}<i>NY</i></b><span>${c.es}<i>ES</i></span>`;
  if (e.end && e.end !== e.date) { const [, m, d] = e.end.split('-'); return `<b class="sm">All day</b><span class="dim">until ${+d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]}</span>`; }
  if (e.certainty === 'possible') return '<b class="sm dim">Any day</b><span class="dim">from this date</span>';
  return `<b class="sm dim">${e.kind === 'market' && /closed/i.test(e.title) ? 'All day' : 'Time not set'}</b>`;
}

export function calItem(e) {
  const hasTime = !!e.nyTime, ms = e.ts ? e.ts * 1000 : null;
  const c = ms ? clock(ms) : null;
  const k = KIND[e.kind] || [e.kind, ''];
  const ce = CERT[e.certainty] || CERT.scheduled, im = IMPACT[e.impact] || IMPACT.low;
  const out = e.actual != null && e.actual !== '';
  const nums = [
    out ? ['Actual', `<b class="hl">${esc(e.actual)}</b>`] : null,
    e.consensus ? [e.kind === 'dividend' ? 'Dividend' : 'Estimate', `${esc(e.consensus)}${e.analysts ? ` <span class="dim">(${e.analysts} analysts)</span>` : ''}`] : null,
    e.revenueEst ? ['Revenue estimate', `$${(e.revenueEst / 1e9).toFixed(2)}B`] : null,
    e.previous ? [e.kind === 'dividend' ? 'Payment' : 'Previous', esc(e.previous)] : null,
    e.last ? ['Last time', `${esc(e.last.actual)}${e.last.consensus ? ` vs ${esc(e.last.consensus)} expected` : ''} on ${esc(e.last.date)}${e.last.spy != null ? ` · S&P <span class="${cls(e.last.spy)}">${signed(e.last.spy, 2)}</span> that day` : ''}`] : null,
  ].filter(Boolean);
  const facts = [
    e.certaintyWhy ? ['How sure', `<span class="cb ${ce[1]}">${ce[0]}</span> <span class="dim">${esc(e.certaintyWhy)}</span>`] : null,
    e.chanceWhy ? ['Chance', `${e.chance != null ? `<b>${e.chance}%</b> ` : ''}<span class="dim">${esc(e.chanceWhy || '')}</span>`] : null,
    e.when ? ['When', esc(e.when)] : null,
    e.linked?.length ? ['Linked', links(e)] : null,
    e.where ? ['Where', esc(e.where)] : null,
  ].filter(Boolean);
  const right = e.certainty === 'possible'
    ? `<b class="big2">${e.chance != null ? `${e.chance}%` : '?'}</b><span class="dim small">chance</span>`
    : `<span class="imp-m i${im[1]}"><i></i><i></i><i></i></span><span class="dim small">${im[0].replace(' impact', '')}<br>impact</span>`;
  // always visible: what, when, the numbers, who it affects and the source; history and the fine print open under "Details"
  const b = e.effect?.base, st = e.earn?.stats;
  const peek = [b ? `S&P usually ±${b.avgAbs.toFixed(2)}% on these days (±${b.normalAbs.toFixed(2)}% normal)` : '', st ? `after past reports ±${st.avgAbsMove}% on average` : '',
    e.scenarios ? 'scenarios' : '', e.linked?.length ? `linked stocks (${e.linked.length})` : ''].filter(Boolean);
  const src = e.source?.url ? `<a href="${esc(e.source.url)}" target="_blank" rel="noopener">${esc(e.source.name)} ↗</a>` : esc(e.source?.name || '');
  const meta = `<div class="ev-meta">${e.tickers?.length ? `${e.tickers.map((t) => tk(t)).join(' · ')} <span class="dim">·</span> ` : ''}<span class="dim">${src}</span></div>`;
  const more = effectBox(e) + earnBox(e) + (e.scenarios ? `<div class="ev-scen">${e.scenarios.map(([a, b2]) => `<div><b>${esc(a)}:</b> <span class="dim">${esc(b2)}</span></div>`).join('')}</div>` : '')
    + (facts.length ? `<dl class="ev-f">${facts.map(([a, b2]) => `<dt>${a}</dt><dd>${b2}</dd>`).join('')}</dl>` : '');
  return `<article class="ev cal imp${im[1]} ${e.certainty}${out ? ' out' : ''}">
    <div class="ev-t">${timeCol(e, c, hasTime)}<em${ms ? ` class="when" data-tip="${esc(exact(ms))}"` : ''}>${out ? 'out now' : ms ? until(ms) : ''}</em></div>
    <div class="ev-m">
      <div class="ev-tags"><span class="cb ${ce[1]}">${ce[0]}</span><span class="kb ${k[1]}">${k[0]}</span><span class="tg">${im[0]}</span></div>
      <div class="ev-h">${esc(e.title)}</div>
      ${e.plain ? `<div class="ev-s">${esc(e.plain)}</div>` : ''}
      ${nums.length ? `<div class="ev-nums">${nums.map(([a, b2]) => `<div><span class="l">${a}</span><span>${b2}</span></div>`).join('')}</div>` : ''}
      ${meta}
      ${more ? `<details class="ev-more"><summary>Details${peek.length ? `<span class="dim">: ${esc(peek.join(' · '))}</span>` : ''}</summary>${more}</details>` : ''}
    </div>
    <div class="ev-r">${right}</div>
  </article>`;
}

// two trading weeks at a glance: one box per weekday, the busiest boxes brighter, click a day to jump to it
function weekStrip(ev) {
  const tdy = todayNY(), d0 = new Date(tdy + 'T12:00:00Z'), wd = d0.getUTCDay();
  const mon = addDays(tdy, wd === 0 ? 1 : wd === 6 ? 2 : 1 - wd);
  const days = []; for (let w = 0; w < 2; w++) for (let k = 0; k < 5; k++) days.push(addDays(mon, w * 7 + k));
  const short = (e) => (e.kind === 'earnings' && e.tickers?.length ? `${e.tickers.join(', ')} earnings`
    : e.title.replace(/\s*\(.*?\)\s*/g, ' ').replace(/^(US|U\.S\.)\s+/, '').trim());
  const rank = (e) => (e.impact === 'high' ? 0 : e.kind === 'earnings' ? 1 : e.impact === 'med' ? 2 : 3);
  const cells = days.map((d) => {
    const list = ev.filter((e) => e.date === d).sort((a, b) => rank(a) - rank(b) || (a.ts || 0) - (b.ts || 0));
    const hiN = list.filter((e) => e.impact === 'high').length, closed = list.some((e) => e.kind === 'market' && /closed|holiday/i.test(e.title));
    const dt = new Date(d + 'T12:00:00Z');
    const head = `${dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}`;
    const seen = new Set(), uniq = list.filter((e) => { const k = short(e).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
    const items = uniq.slice(0, 4).map((e) => `<span class="wk-i ${(KIND[e.kind] || [])[1] || ''}${e.impact === 'high' ? ' hi' : ''}" title="${esc(e.title)}">${esc(short(e))}</span>`).join('');
    return `<button class="wk-d${d < tdy ? ' past' : ''}${d === tdy ? ' now' : ''}${closed ? ' closed' : ''}" data-day="${d}" style="--heat:${Math.min(hiN, 3) / 3}">
      <span class="wk-h"><b>${head}</b></span>
      ${items || '<span class="dim small">quiet</span>'}${uniq.length > 4 ? `<span class="dim small">+${uniq.length - 4} more</span>` : ''}</button>`;
  });
  return `<div class="wk"><span class="dim small">${wd === 0 || wd === 6 ? 'Coming week' : 'This week'}</span><div class="wk-row">${cells.slice(0, 5).join('')}</div><span class="dim small">The week after</span><div class="wk-row">${cells.slice(5).join('')}</div></div>`;
}

export async function comingPage(el) {
  const cal = await lazy('calendar', 'calendar.json').catch(() => null);
  if (!cal) { el.innerHTML = '<h2>What\'s coming</h2><p class="dim">The calendar is built by the robots on their next run. Check back in a few minutes.</p>'; return; }
  const ev = cal.events || [];
  const draw = () => {
    const tdy = todayNY(), r = C_RANGE.find((x) => x[0] === cq.range), hi = addDays(tdy, r[2]);
    const q = cq.q.trim().toLowerCase();
    const list = ev.filter((e) => e.date >= tdy && e.date <= hi
      && (cq.kind === 'all' || (cq.kind === 'maybe' ? e.certainty !== 'scheduled' : e.kind === cq.kind || (cq.kind === 'market' && e.kind === 'market')))
      && (!cq.high || e.impact === 'high')
      && (!q || (e.tickers || []).some((t) => t.toLowerCase() === q) || e.title.toLowerCase().includes(q)));
    const next = ev.filter((e) => e.impact === 'high' && e.certainty !== 'possible' && e.ts && e.ts * 1000 > Date.now())[0];
    const nc = next ? clock(next.ts * 1000) : null;
    let html = '', cur = '';
    for (const e of list) {
      if (e.date !== cur) {
        cur = e.date;
        const n = list.filter((x) => x.date === cur);
        html += `<div class="ev-day" id="day-${cur}"><span>${dayHead(cur)}</span><span class="dim small">${n.length} event${n.length > 1 ? 's' : ''}${n.filter((x) => x.impact === 'high').length ? ` · ${n.filter((x) => x.impact === 'high').length} high impact` : ''}</span></div>`;
      }
      html += calItem(e);
    }
    el.innerHTML = `<h2>What's coming ${help('Everything scheduled or likely in the next weeks: economic data, Fed events, earnings of your stocks, dividends, options expiry, holidays and clock changes, plus events that might happen with a measured chance.')}</h2>
      <p class="lede">What is fixed, what is likely and what might happen, with the estimate, the previous number and what usually happens to prices on such days.</p>
      ${next ? `<div class="ev-next"><span class="dim small">Next big event</span><b>${esc(next.title)}</b><span>${dayHead(next.date)} · ${nc.ny} New York · ${nc.es} Spain</span><span class="cd">${until(next.ts * 1000)}</span></div>` : ''}
      <section class="card tight"><h3>Two weeks at a glance ${help('One box per trading day. Brighter boxes have more high-impact events (bold). Click a day to jump to its details below.')}</h3>${weekStrip(ev)}</section>
      <details class="ev-legend"><summary>What <span class="cb c-sch">✓ Scheduled</span> <span class="cb c-exp">≈ Expected</span> <span class="cb c-pos">? Possible</span> mean</summary><div class="ev-legend2">${Object.values(CERT).map(([l, c2, t]) => `<span><span class="cb ${c2}">${l}</span> <span class="dim small">${t}</span></span>`).join('')}</div></details>
      <div class="ev-bar">
        <div class="seg2">${C_RANGE.map(([k, l]) => chip('r', k, l, cq.range)).join('')}</div>
        <div class="chips flat">${C_KIND.map(([k, l]) => chip('k', k, l, cq.kind)).join('')}</div>
        <div class="ev-tg"><label><input type="checkbox" id="c-hi" ${cq.high ? 'checked' : ''}> High impact only</label>
          <input type="text" id="c-q" placeholder="Ticker or word" value="${esc(cq.q)}"></div>
      </div>
      <div class="ev-count dim small">${list.length} events · ${esc(cal.baseNote || '')} · updated ${ago(Date.parse(cal.generated))}</div>
      <div class="ev-list">${html || '<div class="dim pad">Nothing in this window. Try a longer range or fewer filters.</div>'}</div>`;
    el.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { cq.range = b.dataset.r; draw(); }));
    el.querySelectorAll('.wk-d').forEach((b) => (b.onclick = () => {
      const go = () => el.querySelector(`#day-${b.dataset.day}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (!el.querySelector(`#day-${b.dataset.day}`)) { cq.range = '2w'; cq.kind = 'all'; cq.high = false; cq.q = ''; draw(); }
      setTimeout(go, 30);
    }));
    el.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { cq.kind = b.dataset.k; draw(); }));
    el.querySelector('#c-hi').onchange = (e) => { cq.high = e.target.checked; draw(); };
    el.querySelector('#c-q').onchange = (e) => { cq.q = e.target.value; draw(); };
  };
  draw();
}

// small "Coming up" list for the Today page
export async function comingUpCard() {
  const cal = await lazy('calendar', 'calendar.json').catch(() => null);
  if (!cal) return null;
  const list = (cal.events || []).filter((e) => e.date >= todayNY() && (e.impact !== 'low' || e.kind === 'earnings') && e.certainty !== 'possible'
    && !(e.ts && e.ts * 1000 < Date.now() - 3600e3)).slice(0, 9);
  return list.map((e) => {
    const c = e.ts && e.nyTime ? clock(e.ts * 1000) : null;
    const ce = CERT[e.certainty] || CERT.scheduled;
    return `<a class="upn" href="#/calendar"><span class="cdot ${ce[1]}" title="${esc(ce[0])}"></span><span class="t ${e.impact === 'high' ? 'hi' : ''}">${esc(e.title)}</span>
      <span class="w">${dayHead(e.date).replace(/<[^>]+>/g, '').replace(/ · .*/, '').replace(/^(\w{3})\w* (\d+ \w+)$/, '$1 $2')}${c ? ` · ${c.ny} NY · ${c.es} ES` : ''}</span></a>`;
  }).join('');
}

// ---------------------------------------------------------------- ALERTS
const ALX = {
  gap: 'The stock opened far from yesterday\'s close, usually because of news overnight. Big gaps often keep running in the first 30 minutes, or "fill" back towards the old price.',
  rvol: 'Much more trading than normal: big investors or news are active. Moves on high volume are more meaningful.',
  setup: 'A price pattern many traders watch. Breakouts on high volume are stronger than on low volume.',
  ins: 'A company insider (director, top manager or 10% owner) reported a trade to the SEC. Purchases with their own money are the strongest signal; pre-planned sales (10b5-1) mean little.',
  news: 'Far more stories than usual in 24 hours: something is going on. Open News & events and filter by this ticker.',
  '8k': 'An 8-K is the official notice a company must file within 4 business days of an important event.',
  f: 'A new official filing with the SEC.',
  earn: 'Results are close. The stock usually moves several times its normal daily range after earnings.',
  macro: 'An important economic release or Fed event is due. See What\'s coming for the estimate and what usually happens.',
  burst: 'Live: trading in the last minutes jumped far above its recent pace.', pace: 'Live: today\'s volume is running far above normal for this time of day.',
  fast: 'Live: a quick move in a few minutes. Often news or a large order.', pdh: 'Live: price broke above yesterday\'s high, a level many traders watch.',
  pdl: 'Live: price broke below yesterday\'s low, a level many traders watch.',
};
const A_KIND = [['all', 'All'], ['high', 'Important'], ['price', 'Price & volume'], ['setup', 'Setups'], ['insider', 'Insiders'], ['filing', 'Filings'], ['news', 'News spikes'], ['earnings', 'Earnings & macro'], ['world', 'World & AI'], ['live', 'Live (this browser)']];
const A_RANGE = [['1', 'Today', 1], ['7', '7 days', 7], ['30', '30 days', 30], ['120', '4 months', 120]];
let aq = { range: '7', kind: 'all', q: '', unread: false, n: 50 };
const SEVW = { high: 'Important', med: 'Worth a look', low: 'FYI' };

function alertAsItem(a, fx) {
  const pre = (a.id || '').split(':')[0];
  const live = !!a.live || ['burst', 'pace', 'fast', 'pdh', 'pdl'].includes(pre);
  const src = a.kind === 'insider' ? 'SEC Form 4 (insider filing)' : a.kind === 'filing' ? 'SEC EDGAR' : live ? 'Live prices in this browser (Finnhub)' : 'Black Terminal robots, from exchange prices, volumes and filings';
  return {
    ...(fx || {}), ts: a.ts, kind: live ? 'live' : a.kind === 'insider' ? 'insider' : 'alert', importance: { high: 3, med: 2, low: 1 }[a.sev] || 1,
    title: a.title, sub: a.detail || fx?.sub || '', topic: SEVW[a.sev] || '', alertId: a.id,
    source: { name: src, url: a.url || fx?.source?.url }, trust: fx?.trust || { level: ['insider', 'filing'].includes(a.kind) ? 'official' : 'measured', why: ['insider', 'filing'].includes(a.kind) ? 'Legal filing with the US market regulator.' : 'Calculated from prices and volumes; no opinion involved.' },
    tickers: a.t ? [a.t] : [], explain: ALX[pre] || '',
  };
}

export async function alertsPage(el) {
  const f = await lazy('timeline', 'feed.json').catch(() => null);
  const fx = Object.fromEntries((f?.items || []).filter((i) => i.alertId).map((i) => [i.alertId, i]));
  const draw = () => {
    const all = allAlerts(), read = seen();
    const cut = new Date(Date.now() - A_RANGE.find((x) => x[0] === aq.range)[2] * 864e5).toISOString();
    const q = aq.q.trim().toUpperCase();
    const list = all.filter((a) => (a.ts || '') >= cut
      && (aq.kind === 'all' || (aq.kind === 'high' ? a.sev === 'high' : aq.kind === 'price' ? ['price', 'volume'].includes(a.kind) : aq.kind === 'earnings' ? ['earnings', 'macro'].includes(a.kind) : aq.kind === 'live' ? a.kind === 'live' || a.live : a.kind === aq.kind))
      && (!aq.unread || !read[a.id])
      && (!q || (a.t || '').toUpperCase() === q || (a.title || '').toUpperCase().includes(q)));
    const unread = all.filter((a) => (a.ts || '') >= cut && !read[a.id]).length;
    const items = list.slice(0, aq.n).map((a) => alertAsItem(a, fx[a.id]));
    el.innerHTML = `<h2>Alerts ${help('Things the robots spotted (gaps, unusual volume, breakouts, insider trades, filings, news spikes) plus live alerts raised by this browser from real-time prices. Kept 4 months.')}</h2>
      <p class="lede">What the robots and the live price feed flagged. Unread alerts have a blue edge; click one to mark it read.</p>
      <div class="ev-sum">
        <div><span class="l">Unread</span><b>${unread}</b></div>
        ${['high', 'med', 'low'].map((s) => `<div><span class="l">${SEVW[s]}</span><b>${all.filter((a) => (a.ts || '') >= cut && a.sev === s).length}</b></div>`).join('')}
      </div>
      <div class="ev-bar">
        <div class="seg2">${A_RANGE.map(([k, l]) => chip('r', k, l, aq.range)).join('')}</div>
        <div class="chips flat">${A_KIND.map(([k, l]) => chip('k', k, l, aq.kind)).join('')}</div>
        <div class="ev-tg"><label><input type="checkbox" id="a-un" ${aq.unread ? 'checked' : ''}> Unread only</label>
          <input type="text" id="a-q" placeholder="Ticker or word" value="${esc(aq.q)}"><button class="lnk" id="a-all">Mark all as read</button></div>
      </div>
      <div class="ev-count dim small">${list.length} alerts</div>
      <div class="ev-list">${grouped(items, (i) => feedItem(i, { unread: !read[i.alertId], explain: i.explain, compact: true })) || '<div class="dim pad">No alerts in this window.</div>'}</div>
      ${list.length > aq.n ? `<button class="btn more">Show ${Math.min(100, list.length - aq.n)} older (${list.length - aq.n} left)</button>` : ''}`;
    el.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { aq = { ...aq, range: b.dataset.r, n: 50 }; draw(); }));
    el.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { aq = { ...aq, kind: b.dataset.k, n: 50 }; draw(); }));
    el.querySelector('#a-un').onchange = (e) => { aq.unread = e.target.checked; draw(); };
    el.querySelector('#a-q').onchange = (e) => { aq = { ...aq, q: e.target.value, n: 50 }; draw(); };
    el.querySelector('#a-all').onclick = () => { list.forEach((a) => seen(a.id)); draw(); };
    el.querySelector('.ev-list').onclick = (e) => { const it = e.target.closest('[data-id]'); if (it) { seen(it.dataset.id); it.classList.remove('unread'); } };
    const m = el.querySelector('.more'); if (m) m.onclick = () => { aq.n += 100; draw(); };
  };
  draw();
}

// ---------------------------------------------------------------- per company (News tab)
export async function companyTimeline(t, n = 40) {
  const f = await lazy('timeline', 'feed.json').catch(() => null);
  const cal = await lazy('calendar', 'calendar.json').catch(() => null);
  const mine = (f?.items || []).filter((i) => (i.tickers || []).includes(t) && i.trust?.level !== 'opinion');
  const coming = (cal?.events || []).filter((e) => (e.tickers || []).includes(t));
  return { past: grouped(mine.slice(0, n), (i) => feedItem(i)), pastList: (k) => grouped(mine.slice(0, k), (i) => feedItem(i)), coming: coming.map(calItem).join(''), nPast: mine.length, nComing: coming.length };
}

// compact rows for the Today page: the latest important things, with source reliability and the move since
export async function latestRows(n = 10) {
  const f = await lazy('timeline', 'feed.json').catch(() => null);
  if (!f) return null;
  const lo = Date.now() / 1000 - 3 * 86400;
  const list = (f.items || []).filter((i) => i.ts >= lo && i.importance >= 2 && i.trust?.level !== 'opinion').slice(0, n);
  return list.map((i) => {
    const c = clock(i.ts * 1000), k = KIND[i.kind] || [i.kind, ''], tr = TRUST[i.trust?.level] || TRUST.unverified, r = i.reaction;
    return `<div class="lrow imp${i.importance}"><span class="w">${c.ny} NY<br><span class="dim">${c.es} ES</span></span>
      <div><div><span class="kb ${k[1]}">${k[0]}</span> <span class="tb ${tr[1]}" title="${esc(i.trust?.why || '')}">${tr[0]}</span> ${(i.tickers || []).slice(0, 3).map((t) => tk(t)).join(' ')}</div>
      <a href="${i.source?.url ? esc(i.source.url) : '#/news'}" ${i.source?.url ? 'target="_blank" rel="noopener"' : ''}>${esc(i.title)}</a>
      <div class="dim small">${esc(i.source?.name || '')}${i.nSources > 1 ? ` + ${i.nSources - 1} more` : ''} · ${ago(i.ts * 1000)}</div></div>
      <span class="r">${moveHtml(r, 'mv')}</span></div>`;
  }).join('');
}

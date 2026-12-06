// AI & Tech page (#/ai/<tab>): the pulse, the live AI supply chain, theme baskets, then tabs for the wire,
// the model race, open models, builders, AI spending and tech events. Data: data/aitech.json (collector/aitech.py).
// Also exports the shared pieces the World page uses (story wire, odds, tiles, small charts).
import { ES, NY, wall } from './time.js';
import { S, lazy, px } from './store.js';
import { esc, help, num, pct, spark, tk } from './ui.js';
import { lineChart } from './charts.js';

export const C = { US: '#8b93ff', China: '#f2c94c', Europe: '#5ec8e5', Other: '#5c6068' };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
export const card = (title, body, extra = '') => `<section class="card ${extra}">${title ? `<h3>${title}</h3>` : ''}${body}</section>`;
export const signed = (x, d = 1, unit = '%') => (x == null || isNaN(x) ? '<span class="dim">–</span>' : `<span class="${x > 0 ? 'up' : x < 0 ? 'dn' : ''}">${x > 0 ? '+' : ''}${Number(x).toFixed(d)}${unit}</span>`);
export const dshort = (ymd) => { if (!ymd) return ''; const d = new Date(String(ymd).slice(0, 10) + 'T12:00:00Z'); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]}${String(ymd).slice(0, 4) !== String(new Date().getFullYear()) ? ' ' + String(ymd).slice(0, 4) : ''}`; };
export const mshort = (ym) => `${MON[+ym.slice(5, 7) - 1]} '${ym.slice(2, 4)}`;
export const pshort = (ymd) => (ymd && String(ymd).slice(8, 10) === '01' ? 'data for ' + mshort(String(ymd).slice(0, 7)) : dshort(ymd));
export function twoClock(ms) {
  const d = new Date(ms), n = wall(d, NY), e = wall(d, ES);
  return `<b>${pad(n.h)}:${pad(n.mi)}</b><i>NY</i><span>${pad(e.h)}:${pad(e.mi)}<i>ES</i></span>`;
}
export function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.floor(m / 60); if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)} days ago`;
}
export function until(ymd) {
  const days = Math.round((Date.parse(ymd + 'T12:00:00Z') - Date.now()) / 864e5);
  return days <= 0 ? (days === 0 ? 'today' : 'now on') : days === 1 ? 'tomorrow' : `in ${days} days`;
}
export const stale = (st, key) => { const s = st?.[key]; if (!s) return ''; if (s.kept) return `<span class="tg" title="The source failed in the latest run; showing the last good copy">from ${esc(dshort(s.kept))}</span>`; if (s.err && !s.ok) return '<span class="tg dn">source failed</span>'; return ''; };

// ---------------------------------------------------------------- tiles, toggles
export function pulseTile({ label, value, sub = '', spark: sp, href, tip, cls = '' }) {
  const inner = `<span class="l">${esc(label)}${tip ? ' ' + help(tip) : ''}</span><span class="v ${cls}">${value}</span><span class="s">${sub}</span>${sp?.length > 2 ? `<span class="sp">${spark(sp, { w: 120, h: 26 })}</span>` : ''}`;
  return href ? `<a class="pt" href="${href}">${inner}</a>` : `<div class="pt">${inner}</div>`;
}
export const seg = (name, opts, cur) => `<div class="seg2" data-seg="${name}">${opts.map(([k, l]) => `<button data-v="${k}" class="${k === cur ? 'on' : ''}">${l}</button>`).join('')}</div>`;
export function onSeg(root, fn) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-seg] button'); if (!b) return;
    const g = b.closest('[data-seg]'); g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    fn(g.dataset.seg, b.dataset.v);
  });
}
// move colour on a dark background: red ... grey ... green
export function heat(v, span = 3) {
  if (v == null || isNaN(v)) return 'rgba(255,255,255,.04)';
  const t = Math.max(-1, Math.min(1, v / span)), a = 0.1 + Math.abs(t) * 0.55;
  return t >= 0 ? `rgba(76,195,138,${a.toFixed(2)})` : `rgba(240,97,109,${a.toFixed(2)})`;
}
const SPAN = { d1: 3, w1: 6, m1: 12, ytd: 40, y1: 50, m3: 20 };
const PER = [['d1', '1D'], ['w1', '1W'], ['m1', '1M'], ['ytd', 'YTD']];

// a ticker chip that shows today's move (live for watchlist names)
export function chip(t, mine, fallback) {
  const live = mine ? px(t) : null;
  const ch = live?.chg ?? fallback;
  return `${mine ? `<a class="tkc" href="#/c/${encodeURIComponent(t)}">` : '<span class="tkc o" title="Not on your watchlist">'}${esc(t)}${ch != null ? ` <span class="${ch >= 0 ? 'up' : 'dn'}">${ch > 0 ? '+' : ''}${num(ch, 1)}%</span>` : ''}${mine ? '</a>' : '</span>'}`;
}

// ---------------------------------------------------------------- story wire (shared with World)
const TRUST = { official: ['✓ Official', 't-off'], confirmed: ['✓✓ Confirmed', 't-conf'], reliable: ['✓ Reliable newsroom', 't-rel'],
  unconfirmed: ['? Unconfirmed', 't-unc'], unverified: ['· Not verified', 't-unv'], opinion: ['” Opinion', 't-op'] };
const TRUSTWHY = { confirmed: 'At least two major newsrooms reported it.', reliable: 'From a major newsroom with editors and fact-checking.', official: 'From the company itself or an official body.',
  unconfirmed: 'Based on unnamed sources or plans not decided yet.', unverified: 'Small, unknown or republishing site. Check before acting.', opinion: 'Opinion or analysis, not new facts.' };
export function story(s, themeName) {
  const tr = TRUST[s.trust] || TRUST.unverified;
  const mine = (s.tickers || []).map((t) => chip(t, true)).join('');
  const others = (s.others || []).map((t) => chip(t, false)).join('');
  return `<div class="ev ${s.n >= 4 ? 'imp3' : s.n >= 2 ? 'imp2' : ''}">
    <div class="ev-t">${twoClock(s.ts * 1000)}<em>${ago(s.ts * 1000)}</em></div>
    <div><div class="ev-tags">${(s.themes || []).filter((k) => themeName[k]).map((k) => `<span class="kb k-news">${esc(themeName[k])}</span>`).join('')}
      <span class="tb ${tr[1]}" title="${esc(TRUSTWHY[s.trust] || '')}">${tr[0]}</span>${s.n > 1 ? `<span class="tg imp">${s.n} sources</span>` : ''}</div>
      <div class="ev-h"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></div>
      ${s.summary && s.summary.length > 40 && !s.summary.startsWith(s.title.slice(0, 30)) ? `<div class="ev-s">${esc(s.summary.slice(0, 240))}</div>` : ''}
      <dl class="ev-f"><dt>Source</dt><dd>${esc(s.pub)}${s.sources?.length > 1 ? ` <details class="srcs"><summary>+${s.sources.length - 1} more</summary><div>${s.sources.slice(1).map((x) => `<div><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.pub)}</a></div>`).join('')}</div></details>` : ''}</dd>
      ${mine || others ? `<dt>Could move</dt><dd class="tkcs">${mine}${others}</dd>` : ''}</dl></div>
    <div class="ev-r"></div></div>`;
}
export function wire(el, items, themes, { key = 'w', note = '' } = {}) {
  const themeName = Object.fromEntries(themes.map((t) => [t.k, t.name]));
  const st = (wire.st[key] = wire.st[key] || { th: 'all', win: 72, mine: false, big: false, n: 30 });
  const draw = () => {
    const cut = Date.now() / 1000 - st.win * 3600;
    let list = items.filter((s) => s.ts >= cut);
    const counts = {}; list.forEach((s) => (s.themes || []).forEach((k) => (counts[k] = (counts[k] || 0) + 1)));
    if (st.th !== 'all') list = list.filter((s) => (s.themes || []).includes(st.th));
    if (st.mine) list = list.filter((s) => (s.tickers || []).length);
    if (st.big) list = list.filter((s) => s.n >= 2 || s.trust === 'confirmed');
    el.innerHTML = `<div class="wire-f">
        <div class="chips flat">${[['all', `All ${items.filter((s) => s.ts >= cut).length}`], ...themes.filter((t) => counts[t.k]).map((t) => [t.k, `${t.name} ${counts[t.k]}`])]
          .map(([k, l]) => `<button data-th="${k}" class="${k === st.th ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
        <div class="wire-o">${seg(`win-${key}`, [['24', '24h'], ['72', '3 days'], ['168', '7 days'], ['336', '14 days']], String(st.win))}
          <label><input type="checkbox" data-o="mine" ${st.mine ? 'checked' : ''}> Only stories touching my stocks</label>
          <label><input type="checkbox" data-o="big" ${st.big ? 'checked' : ''}> Only stories several outlets reported</label></div>
        ${note ? `<div class="dim small">${note}</div>` : ''}</div>
      <div class="ev-list">${list.slice(0, st.n).map((s) => story(s, themeName)).join('') || '<div class="dim pad">Nothing in this window. Try a longer time range or another theme.</div>'}</div>
      ${list.length > st.n ? `<button class="btn more">Show more (${list.length - st.n})</button>` : ''}`;
  };
  el.onclick = (e) => {
    const b = e.target.closest('[data-th]'); if (b) { st.th = b.dataset.th; st.n = 30; draw(); return; }
    const w = e.target.closest(`[data-seg="win-${key}"] button`); if (w) { st.win = +w.dataset.v; draw(); return; }
    if (e.target.closest('.more')) { st.n += 60; draw(); }
  };
  el.onchange = (e) => { const o = e.target.dataset.o; if (o) { st[o] = e.target.checked; draw(); } };
  draw();
}
wire.st = {};

// ---------------------------------------------------------------- betting odds (shared)
export function oddsList(events, { n = 6, empty = 'No open markets right now.' } = {}) {
  if (!events?.length) return `<div class="dim small">${empty}</div>`;
  return events.slice(0, n).map((e) => `<div class="odd"><a class="odd-t" href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title)}</a>
    <div class="odd-m">${e.markets.slice(0, 4).map((m) => `<div class="odd-r"><span>${esc(m.q)}</span><span class="hbar acc"><span style="width:${Math.max(2, m.yes)}%"></span></span><b>${num(m.yes, 0)}%</b>${m.chg1d ? `<i class="${m.chg1d > 0 ? 'up' : 'dn'}">${m.chg1d > 0 ? '▲' : '▼'}${num(Math.abs(m.chg1d), 0)}</i>` : '<i></i>'}</div>`).join('')}</div>
    <div class="dim small">$${(e.vol / 1e6).toFixed(e.vol >= 1e7 ? 0 : 1)}M bet · closes ${esc(dshort(e.end))}${e.n > 4 ? ` · ${e.n} options` : ''}</div></div>`).join('');
}

// ---------------------------------------------------------------- small charts
export function stackBars(rows, keys, { h = 170, W = 600, label = (r) => r.m } = {}) {
  if (!rows?.length) return '<div class="dim small">No data</div>';
  const tot = rows.map((r) => keys.reduce((a, k) => a + (r[k] || 0), 0)), mx = Math.max(...tot, 1), bw = W / rows.length;
  return `<svg class="svgc" data-n="${rows.length}" viewBox="0 0 ${W} ${h}">${rows.map((r, i) => {
    let y = h - 18;
    return keys.map((k) => { const v = r[k] || 0; const hh = v / mx * (h - 36); y -= hh; return v ? `<rect x="${i * bw + bw * 0.15}" y="${y}" width="${bw * 0.7}" height="${hh}" rx="2" fill="${C[k] || '#8b93ff'}"><title>${esc(label(r))} · ${k}: ${v}</title></rect>` : ''; }).join('')
      + `<text x="${i * bw + bw / 2}" y="${h - 22 - tot[i] / mx * (h - 36)}" text-anchor="middle" class="vl">${tot[i]}</text><text x="${i * bw + bw / 2}" y="${h - 3}" text-anchor="middle">${esc(label(r))}</text>`;
  }).join('')}</svg><div class="legend">${keys.map((k) => `<span><i style="background:${C[k]}"></i>${k}</span>`).join('')}</div>`;
}
export function tug(share, { l = 'US', r = 'China', lc = C.US, rc = C.China } = {}) {
  if (share == null) return '';
  return `<div class="tug" title="${l} ${share}% · ${r} ${100 - share}%"><span style="width:${share}%;background:${lc}"></span><span style="width:${100 - share}%;background:${rc}"></span><i style="left:50%"></i></div>`;
}
export function obsChart(series, { h = 150, fmt = (v) => num(v, 1), ref = null, every = 1 } = {}) {
  // series: [{name, color, obs:[[date, v],...], area?}] -> one line chart on the union of dates
  const dates = [...new Set(series.flatMap((s) => s.obs.map((o) => o[0])))].sort();
  const keep = dates.filter((_, i) => i % every === 0 || i === dates.length - 1);
  const long = dates.length > 1 && (Date.parse(dates.at(-1)) - Date.parse(dates[0])) > 200 * 864e5;
  const labels = keep.map((d) => (d.length <= 7 ? mshort(d.slice(0, 7)) : long ? mshort(d.slice(0, 7)) : dshort(d)));
  return lineChart(labels, series.map((s) => { const m = Object.fromEntries(s.obs); let last = null; return { name: s.name, color: s.color, area: s.area, dash: s.dash, values: keep.map((d) => { if (m[d] != null) last = m[d]; return m[d] ?? (s.fill ? last : null); }) }; }), { h, fmt, refLine: ref });
}

// ---------------------------------------------------------------- the AI page
let D = null;
async function data() { try { return await lazy('aitech', 'aitech.json'); } catch { return null; } }
const TABS = [['wire', 'Wire'], ['race', 'Model race'], ['open', 'Open models'], ['builders', 'Builders'], ['spend', 'AI spending'], ['events', 'Events']];
let per = 'd1';

export async function aiPage(el, tab = 'wire') {
  D = await data();
  if (!D) { el.innerHTML = '<h2>AI &amp; Tech</h2><div class="card"><p class="dim">This page fills in after the next data run.</p></div>'; return; }
  if (!TABS.some(([k]) => k === tab)) tab = 'wire';
  const m = D.market || {}, b = Object.fromEntries((m.baskets || []).map((x) => [x.k, x]));
  const flag = (D.models?.recent || []).find((r) => ['OpenAI', 'Anthropic', 'Google', 'xAI', 'Meta', 'DeepSeek', 'Alibaba Qwen', 'Moonshot (Kimi)', 'Mistral', 'Zhipu (GLM)'].includes(r.lab));
  const by30 = D.models?.by30 || {};
  const cap = (D.capex || []).map((c) => c.q.at(-1)?.[1] || 0).reduce((a, v) => a + v, 0);
  const capPrev = (D.capex || []).map((c) => c.q.at(-5)?.[1] || 0).reduce((a, v) => a + v, 0);
  const hot = (D.hype || [])[0];
  el.innerHTML = `<h2>AI &amp; Tech</h2><p class="lede">What is happening in AI and technology that moves markets: who is ahead, what launched, where the money goes, and which of your stocks it touches. News and odds refresh every hour; prices, models and spending once a day.</p>
    <div class="pulse">
      ${pulseTile({ label: 'AI chip stocks', value: signed(b.chips?.d1, 2), sub: `1 month ${signed(b.chips?.m1)} · vs S&amp;P ${signed(b.chips?.vsSpy?.m1)}`, spark: b.chips?.line, tip: 'Average move of NVIDIA, AMD, Broadcom, Micron, TSMC and ASML on the last trading day.' })}
      ${pulseTile({ label: 'AI software stocks', value: signed(b.software?.d1, 2), sub: `1 month ${signed(b.software?.m1)} · vs S&amp;P ${signed(b.software?.vsSpy?.m1)}`, spark: b.software?.line, tip: 'Average move of Microsoft, Alphabet, Meta, Palantir, Oracle, Salesforce and ServiceNow.' })}
      ${pulseTile({ label: 'Newest big-lab model', value: `<span class="sm">${esc(flag?.name || '–')}</span>`, sub: flag ? `${esc(flag.lab)} · ${ago(flag.created * 1000)}` : '', href: '#/ai/race' })}
      ${pulseTile({ label: 'New models, 30 days', value: `<span style="color:${C.US}">${by30.US ?? '–'}</span> <span class="dim">vs</span> <span style="color:${C.China}">${by30.China ?? '–'}</span>`, sub: 'US labs vs Chinese labs', href: '#/ai/race', tip: 'New models from US and Chinese labs added to OpenRouter, the big marketplace developers use to pick AI models.' })}
      ${pulseTile({ label: 'Big Tech AI spending', value: cap ? `$${num(cap, 0)}B` : '–', sub: cap && capPrev ? `last quarter · ${signed((cap / capPrev - 1) * 100, 0)} vs a year ago` : 'last quarter', href: '#/ai/spend', tip: 'Money Microsoft, Amazon, Alphabet, Meta and Oracle spent on buildings and equipment (mostly AI data centers) last quarter, from their SEC filings.' })}
      ${pulseTile({ label: 'Hottest topic', value: `<span class="sm">${esc(hot?.label || '–')}</span>`, sub: hot ? `Wikipedia views ${hot.ratio >= 1 ? '×' + num(hot.ratio, 1) : num(hot.ratio * 100, 0) + '%'} vs normal` : '', spark: hot?.series?.slice(-45).map((x) => x[1]), tip: 'The AI subject whose Wikipedia page people are reading most compared with its usual level. A simple measure of public attention.' })}
    </div>
    ${card(`The AI supply chain, live ${help('Each column is one step in making AI: from the machines that print chips to the companies that sell AI software. Colour = how much each stock moved. Click a watchlist name to open it.')} <span class="h3r">${seg('per', PER, per)}</span>`, '<div id="chain"></div>', 'chaincard')}
    ${card(`Theme baskets ${help('Small groups of stocks that ride the same theme, averaged with equal weight. The line is the last 6 months; the big number is the move in the period chosen above, and the small one is the difference vs the S&P 500.')}`, '<div id="baskets" class="bkgrid"></div>')}
    <div class="cols2e">
      ${card(`Betting odds on AI ${help('Prices on Polymarket, a betting market: 70% means people betting real money think there is a 70% chance. Useful as a live crowd forecast, not a certainty.')} ${stale(D.status, 'odds')}`, oddsList(D.odds, { n: 5 }))}
      ${card(`Hype meter ${help('Daily Wikipedia readers of each topic, last 7 days compared with the 4 weeks before. Above 1× = attention rising. Attention often peaks before or around big stock moves.')} ${stale(D.status, 'hype')}`, hypeList(D.hype))}
    </div>
    <div class="tabs">${TABS.map(([k, l]) => `<a href="#/ai/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div id="aitab"></div>
    <p class="dim small">Sources: Google News and tech newsrooms (wire), OpenRouter, Epoch AI and Hugging Face (models), Hacker News, GitHub and arXiv (builders), Wikipedia (attention), Polymarket (odds), SEC filings (spending), Nasdaq (prices). Updated ${esc(dshort(D.generated))} ${twoClock(Date.parse(D.generated)).replace(/<[^>]+>/g, ' ')}.</p>`;
  drawMarket(el);
  onSeg(el, (name, v) => { if (name === 'per') { per = v; drawMarket(el); } });
  const body = el.querySelector('#aitab');
  ({ wire: tabWire, race: tabRace, open: tabOpen, builders: tabBuilders, spend: tabSpend, events: tabEvents })[tab](body);
}

function drawMarket(el) {
  const m = D.market || {};
  const ch = el.querySelector('#chain');
  if (!m.chain?.length) { ch.innerHTML = '<div class="dim small">Prices appear after the next daily run.</div>'; }
  else {
    const stepAvg = (s) => { const v = s.names.map((n) => n[per]).filter((x) => x != null); return v.length ? v.reduce((a, x) => a + x, 0) / v.length : null; };
    ch.innerHTML = `<div class="chain">${m.chain.map((s, i) => `<div class="cstep">
        <div class="cs-h"><b>${esc(s.name)}</b><span class="dim small">${esc(s.what)}</span><span class="cs-a">${signed(stepAvg(s), 1)}</span></div>
        ${s.names.map((n) => `<${n.mine ? `a href="#/c/${encodeURIComponent(n.t)}"` : 'div'} class="cn${n.mine ? ' mine' : ''}" style="background:${heat(n[per], SPAN[per])}" title="${esc(n.name)}: 1D ${n.d1 ?? '–'}% · 1W ${n.w1 ?? '–'}% · 1M ${n.m1 ?? '–'}% · YTD ${n.ytd ?? '–'}%${n.mine ? '' : ' (not on your watchlist)'}"><b>${esc(n.t)}</b><span>${n[per] == null ? '–' : (n[per] > 0 ? '+' : '') + num(n[per], 1) + '%'}</span></${n.mine ? 'a' : 'div'}>`).join('')}
      </div>${i < m.chain.length - 1 ? '<div class="carrow"><i></i></div>' : ''}`).join('')}</div>
      <div class="dim small" style="margin-top:8px">Bright names are on your watchlist. Prices are closing prices from the last trading day; your watchlist names update live elsewhere on the site.</div>`;
  }
  const bk = el.querySelector('#baskets');
  bk.innerHTML = (m.baskets || []).map((b) => `<div class="bkt"><div class="bk-n"><b>${esc(b.name)}</b><span class="dim small">${b.names.map((n) => esc(n.t)).join(' ')}</span></div>
      <div class="bk-v"><b class="big3">${signed(b[per], 1)}</b><span class="dim small" title="Difference vs the S&P 500 over the same period">${b.vsSpy?.[per] != null ? `${b.vsSpy[per] > 0 ? '+' : ''}${num(b.vsSpy[per], 1)} vs S&amp;P` : ''}</span></div>
      ${spark(b.line, { w: 220, h: 34, color: (b[per] ?? 0) >= 0 ? '#4cc38a' : '#f0616d' })}</div>`).join('') || '<div class="dim small">Prices appear after the next daily run.</div>';
}

function hypeList(h) {
  if (!h?.length) return '<div class="dim small">Appears after the next daily run.</div>';
  return `<div class="hype">${h.slice(0, 12).map((x) => `<div class="hy"><span>${esc(x.label)}</span>${spark(x.series.slice(-60).map((p) => p[1]), { w: 90, h: 20, color: x.ratio >= 1.3 ? '#f2c94c' : '#5c6068' })}<b class="${x.ratio >= 1.3 ? 'warm' : x.ratio < 0.8 ? 'dim' : ''}">${num(x.ratio, 1)}×</b></div>`).join('')}</div>
    <div class="dim small">${'×'} = last 7 days vs the 4 weeks before. Yellow = clearly rising.</div>`;
}

// ---------------------------------------------------------------- tabs
function tabWire(el) {
  const sub = document.createElement('div'); el.appendChild(sub);
  wire(sub, D.news || [], D.themes || [], { key: 'ai', note: 'One card per story: when several outlets report the same thing they are grouped, and the most reliable one is shown first.' });
}

function tabRace(el) {
  const mo = D.models || {}, ep = D.epoch || {};
  const keys = ['US', 'China', 'Europe', 'Other'];
  const yrs = ep.notable?.years || [];
  const l12 = ep.notable?.last12, lg = ep.large?.last12;
  const flag = [...(mo.flagship || [])].sort((a, b) => (b.out || 0) - (a.out || 0));
  el.innerHTML = `${card(`Who is ahead ${help('Counts of models, by the country of the lab that made them. US vs China, the two leaders. Europe and others shown in the charts.')} ${stale(D.status, 'epoch')}`, `
      <div class="race">
        ${l12 ? `<div class="rr"><span>Notable models, last 12 months ${help('Epoch AI, a research group, lists models that were state of the art, widely used or important. This counts the ones published in the last 12 months.')}</span>${tug(Math.round(l12.US / Math.max(1, l12.US + l12.China) * 100))}<b style="color:${C.US}">${l12.US}</b><b style="color:${C.China}">${l12.China}</b></div>` : ''}
        ${lg ? `<div class="rr"><span>Very large models, last 12 months ${help('Models trained with more than 10^23 computer operations: only labs with huge budgets and many chips can do this.')}</span>${tug(Math.round(lg.US / Math.max(1, lg.US + lg.China) * 100))}<b style="color:${C.US}">${lg.US}</b><b style="color:${C.China}">${lg.China}</b></div>` : ''}
        ${mo.by90 ? `<div class="rr"><span>New models for developers, 90 days ${help('New models from each country\'s labs on OpenRouter, a marketplace developers use to call AI models.')}</span>${tug(Math.round(mo.by90.US / Math.max(1, mo.by90.US + mo.by90.China) * 100))}<b style="color:${C.US}">${mo.by90.US}</b><b style="color:${C.China}">${mo.by90.China}</b></div>` : ''}
        ${D.open?.by ? `<div class="rr"><span>Top-50 trending open models ${help('Open models can be downloaded and run by anyone. This counts who made the 50 most popular ones on Hugging Face this week.')}</span>${tug(Math.round(D.open.by.US / Math.max(1, D.open.by.US + D.open.by.China) * 100))}<b style="color:${C.US}">${D.open.by.US}</b><b style="color:${C.China}">${D.open.by.China}</b></div>` : ''}
        <div class="legend"><span><i style="background:${C.US}"></i>US labs</span><span><i style="background:${C.China}"></i>Chinese labs</span></div>
      </div>`)}
    <div class="cols2e">
      ${card(`New models each month (OpenRouter) ${help('How many new AI models each country\'s labs released for developers each month.')}`, stackBars((mo.months || []).slice(-12), keys, { label: (r) => mshort(r.m), h: 190 }))}
      ${card(`Notable models per year (Epoch AI) ${help('How many notable AI models each country produced per year. The current year is not finished yet.')}`, yrs.length ? stackBars(yrs.filter((y) => y.y >= 2018), keys, { label: (r) => String(r.y), h: 190 }) : '<div class="dim small">Appears after the next daily run.</div>')}
    </div>
    ${card(`Price of AI: the newest top model from each lab ${help('Price in US dollars per million tokens (about 750,000 words). "In" = what you send the model, "out" = what it writes. Cheaper models spread AI faster; Chinese labs often charge far less.')}`, flag.length ? `<table class="grid"><tr><th>Lab</th><th>Model</th><th>Country</th><th class="r">$ in / 1M tokens</th><th class="r">$ out / 1M tokens</th><th class="r">Models in 90 days</th><th>Released</th></tr>
      ${flag.map((f) => `<tr><td><b>${esc(f.lab)}</b></td><td>${esc(f.name)}${f.open ? ' <span class="tg">open</span>' : ''}</td><td><span class="ccd" style="background:${C[f.country]}"></span>${esc(f.country)}</td><td class="r">${num(f.in, 2)}</td><td class="r">${num(f.out, 2)}</td><td class="r">${f.models90}</td><td class="dim">${dshort(new Date(f.created * 1000).toISOString())}</td></tr>`).join('')}</table>` : '<div class="dim small">Appears after the next daily run.</div>')}
    ${card(`Latest model releases ${help('Newest models added to OpenRouter. Open = the weights can be downloaded (anyone can run it).')} ${stale(D.status, 'models')}`, (mo.recent || []).length ? `<div class="scrollx"><table class="grid"><tr><th>Released</th><th>Model</th><th>Lab</th><th>Country</th><th>Type</th><th class="r">$ in / out per 1M</th><th class="r">Memory (tokens)</th></tr>
      ${mo.recent.filter((r) => !String(r.lab).startsWith('~')).slice(0, 40).map((r) => `<tr><td class="dim" style="white-space:nowrap">${dshort(new Date(r.created * 1000).toISOString())}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.lab)}</td><td><span class="ccd" style="background:${C[r.country]}"></span>${esc(r.country)}</td><td>${r.open ? '<span class="tg">open</span>' : '<span class="dim small">closed</span>'}${(r.mods || []).includes('image') ? ' <span class="tg" title="Understands pictures">vision</span>' : ''}</td><td class="r" style="white-space:nowrap">${r.in == null ? '–' : r.in === 0 ? 'free' : `${num(r.in, 2)} / ${num(r.out, 2)}`}</td><td class="r">${r.ctx ? num(r.ctx / 1000, 0) + 'K' : '–'}</td></tr>`).join('')}</table></div>` : '<div class="dim small">Appears after the next daily run.</div>')}
    ${(ep.notable?.recent || []).length ? card(`Latest notable models (Epoch AI) ${help('Training compute = how much computing went into building the model, a rough measure of how ambitious it is.')}`, `<div class="scrollx"><table class="grid"><tr><th>Date</th><th>Model</th><th>Organisation</th><th>Country</th><th class="r">Training compute</th><th>Access</th></tr>
      ${ep.notable.recent.slice(0, 20).map((r) => `<tr><td class="dim" style="white-space:nowrap">${dshort(r.date)}</td><td><b>${esc(r.model)}</b>${r.frontier ? ' <span class="tg imp">frontier</span>' : ''}</td><td>${esc(r.org)}</td><td>${r.groups.map((g) => `<span class="ccd" style="background:${C[g]}"></span>${g}`).join(' ')}</td><td class="r">${r.flop ? r.flop.toExponential(1).replace('e+', '×10^') : '–'}</td><td class="dim small">${esc(r.access)}</td></tr>`).join('')}</table></div>`) : ''}`;
}

function tabOpen(el) {
  const o = D.open || {};
  const by = o.by || {};
  el.innerHTML = `${card(`Most popular open models this week (Hugging Face) ${help('Open models can be downloaded and run by anyone, for free. Popularity here shows which labs developers trust, and Chinese labs have become strong at this.')} ${stale(D.status, 'open')}`,
    `<div class="race"><div class="rr"><span>Who made the top 50</span>${tug(Math.round((by.US || 0) / Math.max(1, (by.US || 0) + (by.China || 0)) * 100))}<b style="color:${C.US}">${by.US ?? '–'}</b><b style="color:${C.China}">${by.China ?? '–'}</b></div>
      <div class="legend">${['US', 'China', 'Europe', 'Other'].map((k) => `<span><i style="background:${C[k]}"></i>${k} ${by[k] ?? 0}</span>`).join('')}</div></div>
     <div class="scrollx"><table class="grid"><tr><th>#</th><th>Model</th><th>Made by</th><th>Country</th><th>Does</th><th class="r">Likes</th><th class="r">Downloads (30d)</th><th>Published</th></tr>
      ${(o.trending || []).slice(0, 40).map((m, i) => `<tr><td class="dim">${i + 1}</td><td><a href="https://huggingface.co/${esc(m.id)}" target="_blank" rel="noopener">${esc(m.id.split('/')[1] || m.id)}</a></td><td>${esc(m.lab)}</td><td><span class="ccd" style="background:${C[m.country]}"></span>${esc(m.country)}</td><td class="dim small">${esc((m.task || '').replace(/-/g, ' '))}</td><td class="r">${num(m.likes, 0)}</td><td class="r">${m.downloads >= 1e6 ? num(m.downloads / 1e6, 1) + 'M' : num((m.downloads || 0) / 1e3, 0) + 'K'}</td><td class="dim">${dshort(m.created)}</td></tr>`).join('')}</table></div>`)}`;
}

function tabBuilders(el) {
  const r = D.research || [];
  el.innerHTML = `${card(`What builders are talking about (Hacker News) ${help('Hacker News is where engineers and founders share tech news. Stories with many points in the last 3 days. Builders often notice shifts before Wall Street.')} ${stale(D.status, 'hn')}`,
      `<table class="grid"><tr><th class="r">Points</th><th>Story</th><th>Theme</th><th>Could move</th></tr>${(D.hn || []).slice(0, 25).map((h) => `<tr><td class="r"><b>${h.points}</b><div class="dim small">${h.comments} comments</div></td><td><a href="${esc(h.url)}" target="_blank" rel="noopener">${esc(h.title)}</a> <a class="dim small" href="${esc(h.hn)}" target="_blank" rel="noopener">discussion</a><div class="dim small">${ago(h.ts * 1000)}</div></td><td class="dim small">${(h.themes || []).filter((t) => t !== 'other').map((t) => esc((D.themes || []).find((x) => x.k === t)?.name || t)).join(', ')}</td><td class="tkcs">${(h.tickers || []).map((t) => chip(t, true)).join('')}</td></tr>`).join('')}</table>`)}
    ${card(`New projects developers are starring (GitHub, last 30 days) ${help('Stars are like bookmarks on GitHub. Fast-rising new projects show which tools and AI ideas are catching on.')} ${stale(D.status, 'github')}`,
      `<table class="grid"><tr><th class="r">Stars</th><th>Project</th><th>Language</th><th>Started</th></tr>${(D.github || []).slice(0, 20).map((g) => `<tr><td class="r"><b>${num(g.stars / 1000, 1)}K</b></td><td><a href="${esc(g.url)}" target="_blank" rel="noopener">${esc(g.name)}</a><div class="dim small">${esc(g.desc)}</div></td><td class="dim">${esc(g.lang || '')}</td><td class="dim">${dshort(g.created)}</td></tr>`).join('')}</table>`)}
    ${r.length ? card(`Research pace: AI papers per week (arXiv) ${help('Number of new AI and machine learning research papers (and robotics papers) posted each week on arXiv, the main free paper site. A rough gauge of how fast the field is moving.')}`,
      lineChart(r.map((x) => dshort(x.w)), [{ name: 'AI & machine learning', color: '#8b93ff', values: r.map((x) => x.ai), area: true }, { name: 'Robotics', color: '#5ec8e5', values: r.map((x) => x.robots) }], { h: 160, fmt: (v) => num(v, 0) })) : ''}`;
}

function tabSpend(el) {
  const cx = D.capex || [];
  if (!cx.length) { el.innerHTML = card('AI spending', '<div class="dim small">Appears after the next daily run.</div>'); return; }
  // Oracle's quarters end a month before the others (Aug, Nov, Feb, May): put each quarter with the calendar quarter it ends in or just before
  const cq = (d) => `${d.slice(0, 4)}-${String(Math.ceil(+d.slice(5, 7) / 3) * 3).padStart(2, "0")}`;
  const qs = [...new Set(cx.flatMap((c) => c.q.map((x) => cq(x[0]))))].sort().slice(-10);
  const col = { MSFT: '#8b93ff', AMZN: '#f2c94c', GOOGL: '#4cc38a', META: '#5ec8e5', ORCL: '#ff8a65' };
  const W = 600, h = 220, tot = qs.map((q) => cx.reduce((a, c) => a + (c.q.find((x) => cq(x[0]) === q)?.[1] || 0), 0)), mx = Math.max(...tot, 1), bw = W / qs.length;
  const svg = `<svg class="svgc" data-n="${qs.length}" viewBox="0 0 ${W} ${h}">${qs.map((q, i) => { let y = h - 18; return cx.map((c) => { const v = c.q.find((x) => cq(x[0]) === q)?.[1] || 0; const hh = v / mx * (h - 40); y -= hh; return v ? `<rect x="${i * bw + bw * .15}" y="${y}" width="${bw * .7}" height="${hh}" rx="2" fill="${col[c.t]}"><title>${esc(c.name)} ${q}: $${num(v, 1)}B</title></rect>` : ''; }).join('') + `<text class="vl" x="${i * bw + bw / 2}" y="${h - 24 - tot[i] / mx * (h - 40)}" text-anchor="middle">$${num(tot[i], 0)}B</text><text x="${i * bw + bw / 2}" y="${h - 3}" text-anchor="middle">Q${+q.slice(5, 7) / 3} '${q.slice(2, 4)}</text>`; }).join('')}</svg>
    <div class="legend">${cx.map((c) => `<span><i style="background:${col[c.t]}"></i>${esc(c.name)}</span>`).join('')}</div>`;
  el.innerHTML = `${card(`Big Tech spending on AI data centers, per quarter ${help('Capital spending (capex): money spent on buildings, servers, chips and power equipment, taken from each company\'s SEC filings. Most of it now goes to AI. This money becomes revenue for chip makers (NVDA, AMD, AVGO, MU) and power companies (CEG, VST). Quarters are calendar quarters; Oracle\'s end a month earlier and are shown with the nearest one.')} ${stale(D.status, 'capex')}`, svg)}
    ${card('By company', `<table class="grid"><tr><th>Company</th><th class="r">Last quarter</th><th>Quarter ended</th><th class="r">vs a year before</th><th>Trend</th></tr>${cx.map((c) => { const l = c.q.at(-1), y = c.q.at(-5); return `<tr><td>${tk(c.t, c.name)}</td><td class="r"><b>$${num(l[1], 1)}B</b></td><td class="dim">${dshort(l[0])}</td><td class="r">${y ? signed((l[1] / y[1] - 1) * 100, 0) : '–'}</td><td>${spark(c.q.map((x) => x[1]), { w: 120, h: 24 })}</td></tr>`; }).join('')}</table>
      <p class="dim small">Who gets this money: AI chips and memory (NVDA, AMD, AVGO, MU), servers (SMCI), and electricity (CEG, VST, SMR). When these numbers rise faster than expected, those stocks usually benefit; a slowdown is the main risk for the AI trade.</p>`)}`;
}

async function tabEvents(el) {
  let cal = null; try { cal = await lazy('calendar', 'calendar.json'); } catch { /* optional */ }
  const aiT = new Set((S.overview?.tickers || []).filter((f) => ['AI', 'HW'].includes(f.group)).map((f) => f.t));
  const earn = (cal?.events || []).filter((e) => e.kind === 'earnings' && (e.tickers || []).some((t) => aiT.has(t)));
  el.innerHTML = `${card(`Tech conferences and launches ${help('Big scheduled tech events. Companies often time product news for them, and the stocks named here tend to move around those days.')}`,
      (D.events || []).length ? `<div class="evl">${D.events.map((e) => `<div class="evc"><div class="evd"><b>${dshort(e.date)}</b>${e.end ? `<span>to ${dshort(e.end)}</span>` : ''}<em>${until(e.date)}</em></div>
        <div><div class="ev-h">${esc(e.title)}</div><div class="ev-s">${esc(e.plain || '')}</div><div class="tkcs">${(e.tickers || []).map((t) => chip(t, true)).join('')}</div>
        <div class="dim small">Date confirmed by <a href="${esc(e.source?.url)}" target="_blank" rel="noopener">${esc(e.source?.name)}</a></div></div></div>`).join('')}</div>` : '<div class="dim small">None listed yet.</div>')}
    ${card(`Earnings from your AI and chip stocks ${help('Company results dates from the Calendar page (next 45 days).')}`, earn.length ? `<div class="evl">${earn.map((e) => `<div class="evc"><div class="evd"><b>${dshort(e.date)}</b><em>${until(e.date)}</em></div><div><div class="ev-h">${esc(e.title)}</div><div class="dim small">${esc(e.certaintyWhy || '')}</div></div></div>`).join('')}</div>` : '<div class="dim small">None in the next 45 days. See the <a href="#/calendar">Calendar</a> for everything.</div>')}`;
}

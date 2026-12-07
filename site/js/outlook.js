// Session outlook: 17 models (10 built here, 6 from published research, 1 pretrained neural forecaster) that each
// think differently about the NEXT session, the next week and the next month; event forecasts (volume spike, trend
// change, 5% drop, Bollinger breakout, stormy market); the economy backdrop; which models think alike; betting markets.
// Data: data/outlook.json (collector/outlook.py + outlook_more.py). Every number is tested walk-forward on ~10 years.
import { S, lazy, safe } from './store.js';
import { esc, help, num, tabs, tk } from './ui.js';
import { card, dshort, onSeg, seg, signed } from './aitech.js';
import { lineChart } from './charts.js';
import { bothWall } from './time.js';

const TABS = [['today', 'Today'], ['record', 'Track record'], ['score', 'Weekly scorecard'], ['map', 'Who thinks alike'], ['how', 'How they work'], ['crowd', 'Betting markets']];
const HZ = [['next', 'Next session'], ['week', 'Next week'], ['month', 'Next month']];
const HW = { next: 'session', week: 'week', month: 'month' };
const HWHAT = { next: 'from the open to the close', week: 'over the next 5 sessions, close to close', month: 'over the next 21 sessions, close to close' };
const HSHORT = { next: 'open → close', week: '5 sessions', month: '21 sessions' };
// model types (validated colour order for the dark panel: dataviz validator, all checks pass)
const GROUPS = [['trend', 'Trend & momentum'], ['rev', 'Mean reversion'], ['flow', 'Volume & cross-market'], ['vol', 'Fear & volatility'],
  ['cal', 'Calendar'], ['news', 'News'], ['learn', 'Learned & AI']];
const GCOL = { trend: '#338ced', rev: '#e76624', flow: '#00a888', vol: '#d28e05', cal: '#e24d8b', news: '#0aac23', learn: '#9887ef' };
const GROUP_OF = { tide: 'trend', faber: 'trend', gem: 'trend', coppock: 'trend', band: 'rev', connors: 'rev', demark: 'rev', flow: 'flow', rotation: 'flow',
  fear: 'vol', regime: 'vol', almanac: 'cal', halloween: 'cal', news: 'news', historian: 'learn', quant: 'learn', chronos: 'learn' };
const HCOL = { next: '#338ced', week: '#e76624', month: '#00a888' };
const BUCKET = {
  allUp: ['All our models with a view say up', 'up'], mostUp: ['Most of our models lean up', 'up'], split: ['Our models disagree', ''],
  mostDown: ['Most of our models lean down', 'dn'], allDown: ['All our models with a view say down', 'dn'],
};
let D = null, DS = null;
const CUR = { stock: false, det: null };   // the market on screen: an index fund, or one watchlist stock (det = its file)
const IDX = ['SPY', 'QQQ'];
const st = JSON.parse(sessionStorage.getItem('tt.outlook') || '{}');
st.t ??= 'SPY'; st.h ??= 'next'; st.rm ??= 'quant';
const save = () => sessionStorage.setItem('tt.outlook', JSON.stringify(st));
const P = (x, d = 0) => (x == null ? '–' : x > 0 && x < 0.5 * 10 ** (-d - 2) ? `<${(10 ** -d).toFixed(d)}%` : `${(x * 100).toFixed(d)}%`);
const bp = (x) => (x == null ? '–' : `${x > 0 ? '+' : ''}${num(x / 100, 2)}%`);
const VIEW = (v) => (v > 0 ? '<span class="vw up">▲ Up</span>' : v < 0 ? '<span class="vw dn">▼ Down</span>' : '<span class="vw">No view</span>');
const allMeta = (D) => [...D.models, ...(D.published || [])];
const hzOf = (x, h) => (!x ? null : h === 'next' ? x : x.hz?.[h]);
const gdot = (id) => `<span class="gdot" style="background:${GCOL[GROUP_OF[id]] || '#888'}" title="${esc((GROUPS.find(([k]) => k === GROUP_OF[id]) || [])[1] || '')}"></span>`;

function luck(s) {
  if (!s || !s.calls) return '<span class="lk">not enough days</span>';
  const z = s.z ?? 0;
  if (z >= 2) return `<span class="lk lk-g" title="z = ${z}">beats chance</span>`;
  if (z >= 1) return `<span class="lk lk-m" title="z = ${z}">maybe real</span>`;
  if (z > -1) return `<span class="lk" title="z = ${z}">could be luck</span>`;
  return `<span class="lk lk-b" title="z = ${z}">worse than chance</span>`;
}

// opinion on a -3..+3 scale, with the "no view" zone shaded
function meter(op) {
  if (op == null) return '<div class="opm"><div class="opm-z"></div></div>';
  const x = (v) => ((Math.max(-3, Math.min(3, v)) + 3) / 6) * 100;
  return `<div class="opm" title="Opinion ${op > 0 ? '+' : ''}${op} (0 = no view, ±0.5 or more = a view)"><div class="opm-z" style="left:${x(-0.5)}%;width:${x(0.5) - x(-0.5)}%"></div>
    <div class="opm-0"></div><div class="opm-m ${op >= 0.5 ? 'up' : op <= -0.5 ? 'dn' : ''}" style="left:${x(op)}%"></div>
    <span class="opm-l">down</span><span class="opm-r">up</span></div>`;
}

// last 60 sessions of a model's opinion: above the band = up view, below = down view
function opSpark(vals) {
  const v = (vals || []).map((x) => (x == null ? null : Math.max(-3, Math.min(3, x))));
  if (v.filter((x) => x != null).length < 3) return '';
  const W = 300, H = 46, n = v.length, y = (a) => H / 2 - (a / 3) * (H / 2 - 3), x = (i) => (i / Math.max(1, n - 1)) * W;
  let d = '', pen = false;
  v.forEach((a, i) => { if (a == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(a).toFixed(1)}`; pen = true; });
  const last = v[n - 1];
  return `<svg class="osp" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-label="Opinion over the last ${n} sessions">
    <rect x="0" y="${y(0.5)}" width="${W}" height="${y(-0.5) - y(0.5)}" fill="rgba(255,255,255,.05)"/><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="rgba(255,255,255,.12)"/>
    <path d="${d}" fill="none" stroke="#8b93ff" stroke-width="2" vector-effect="non-scaling-stroke"/>
    ${last != null ? `<circle cx="${x(n - 1)}" cy="${y(last)}" r="3" fill="${last >= 0.5 ? '#4cc38a' : last <= -0.5 ? '#f0616d' : '#8a8f98'}"/>` : ''}</svg>`;
}

function dots(list) {
  if (!list?.length) return '';
  return `<div class="odots">${list.map(([d, v, r]) => {
    const ok = r == null ? null : (v > 0) === (r > 0);
    return `<i class="${ok == null ? '' : ok ? 'ok' : 'bad'}" title="${esc(dshort(d))}: said ${v > 0 ? 'up' : 'down'}, session ${r == null ? '?' : (r > 0 ? '+' : '') + (r * 100).toFixed(2) + '%'}">${v > 0 ? '▲' : '▼'}</i>`;
  }).join('')}</div>`;
}

function hzPills(x, T) {
  return `<div class="hzp">${HZ.map(([h, lab]) => {
    const y = hzOf(x, h) || {}, b = T.hz?.[h]?.base;
    const c = y.view > 0 ? 'up' : y.view < 0 ? 'dn' : '';
    return `<span class="${c}" title="${esc(lab)}: ${y.p != null ? P(y.p, 1) + ' chance of an up ' + HW[h] : 'no chance yet'} (usual ${P(b, 1)}), opinion ${y.op ?? '–'}"><em>${esc(lab.replace('Next ', ''))}</em><b>${y.p != null ? P(y.p) : '–'}</b><i>${y.view > 0 ? '▲' : y.view < 0 ? '▼' : '·'}</i></span>`;
  }).join('')}</div>`;
}

function modelCard(m, x, T, h) {
  if (!x) return '';
  const y = hzOf(x, h) || {}, s = y.stats, base = T.hz?.[h]?.base;
  const by = m.author ? `<div class="small dim">By ${esc(m.author)} (${esc(m.year)}) · <a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.source)} ↗</a></div>` : '';
  const rec = !s && m.id === 'news' ? 'The free news database only reaches back 3 months, so this model builds its track record day by day from now on.'
    : s ? `${HZ.find(([k]) => k === h)[1]}: when it had a view (${P(s.coverage)} of ${num(s.days, 0)} test days since ${esc(String(s.from).slice(0, 4))}) it was right <b>${P(s.hit, 1)}</b> vs ${P(s.expected, 1)} expected ${luck(s)}` : 'Not enough history yet.';
  return `<section class="card mcard">
    <div class="mc-h"><div>${gdot(m.id)}<b class="mc-n">${esc(m.name)}</b> <span class="dim small">${esc(m.style)}</span></div>${VIEW(y.view)}</div>
    ${by}
    ${meter(y.op)}
    ${hzPills(x, T)}
    <div class="mc-p">Chance of an up ${HW[h]} ${help('The opinion turned into a chance using only past days: how often the market actually went up when this model said what it says today. If its logic has not worked for this horizon, it stays at the usual rate.')}: ${y.p != null ? `<b>${P(y.p, 1)}</b> <span class="dim">(usual ${P(base, 1)})</span>` : y.op != null ? '<span class="dim">still learning: it needs about a year of its own history first</span>' : '–'}</div>
    <ul class="mc-w">${(x.why || []).map((w) => `<li>${esc(w)}</li>`).join('') || '<li class="dim">No data today</li>'}</ul>
    <div class="mc-r small">${rec}</div>
    <details class="mc-f"><summary>Opinion over the last 60 sessions${h === 'next' && x.dots?.length ? ' and its last calls' : ''}</summary>
    <div class="mc-sp"><span class="dim small">Opinion, last 60 sessions ${help('Above the grey band = an up view, below = a down view, inside = no view. Shown for the next session.')}</span>${opSpark(x.spark)}</div>
    ${h === 'next' ? dots(x.dots) : ''}</details>
    ${CUR.stock && MARKET_WIDE[m.id] ? `<div class="small dim" style="margin-top:6px">${esc(MARKET_WIDE[m.id])}</div>` : ''}
    <details class="mc-f"><summary>How it thinks</summary><p>${esc(m.idea)}</p><pre class="fml">${(m.formula || []).map(esc).join('\n')}</pre><div class="dim small">Method: ${esc(m.method)} · Data: ${esc(CUR.stock ? String(m.data || '').replace(/SPY \/ QQQ/g, CUR.det?.t || 'the stock') : m.data)}</div></details>
  </section>`;
}

// models whose inputs are the whole market, not the stock itself (they still learn separately how each stock reacts)
const MARKET_WIDE = {
  rotation: 'Reads the whole market (sector and bond funds), not this stock alone. It learned on this stock how much that matters.',
  news: 'Reads the mood of market news, not news about this stock.',
  fear: 'Reads the VIX (fear in the whole market) and learned how this stock reacts to it.',
  halloween: 'A calendar rule: the same for every stock.',
};

function seats(list, T, h) {
  return `<div class="seats">${list.filter((m) => m.id !== 'quant').map((m) => {
    const y = hzOf(T.models[m.id], h) || {};
    const c = y.op == null ? 'na' : y.view > 0 ? 'up' : y.view < 0 ? 'dn' : 'nv';
    return `<a class="seat ${c}" href="#m-${m.id}" title="${esc(m.name)}: ${y.op == null ? 'no data' : y.view > 0 ? 'up' : y.view < 0 ? 'down' : 'no view'}"><i>${y.view > 0 ? '▲' : y.view < 0 ? '▼' : '•'}</i><span>${esc(m.name)}</span></a>`;
  }).join('')}</div>`;
}

function rangeCard(T, label) {
  const r = T.range || {};
  if (r.range == null) return card('How big the session should be', '<div class="dim">Not enough data yet.</div>');
  const px = T.prevClose;
  const pos = Math.round((r.pctile ?? 0.5) * 100);
  return card(`How big the next session should be ${help(`The Range model: GARCH volatility + the VIX, scaled to the typical session${CUR.stock ? ', with an extra factor on earnings days measured on this stock' : ''}. It does not say up or down, only how much movement to expect.`)}`,
    `<div class="rg">
      <div><span class="dim small">Typical high-low range</span><b>${P(r.range, 2)}</b><span class="dim small">≈ $${num(px * r.range, 2)} on ${esc(label)} at $${num(px, 2)}</span></div>
      <div><span class="dim small">Typical open-to-close move</span><b>±${P(r.move, 2)}</b><span class="dim small">half of sessions move less</span></div>
      <div><span class="dim small">Chance of a ${P(r.bigThr ?? 0.01)}+ session</span><b>${P(r.bigDay)}</b><span class="dim small">open to close, from similar past forecasts</span></div>
    </div>
    <div class="rgbar"><div class="rgfill" style="left:${pos}%"></div><span>calm</span><span>normal</span><span>lively</span><span>wild</span></div>
    <div class="small dim" style="margin-top:8px">Busier than ${pos}% of past sessions → <b class="${r.word === 'wild' || r.word === 'lively' ? 'warm' : ''}">${esc(r.word || '')}</b>.
      ${r.event ? `A Fed, CPI or jobs event is scheduled: ranges on those days have been ${num(r.eventMult, 2)}× normal (already included).` : ''}
      ${r.earn ? `<b class="warm">Earnings reaction session:</b> ranges on those days have been ${num(r.earnMult, 1)}× normal (already included).` : ''}
      VIX-implied daily move: ±${P(r.vixMove, 2)}${r.vix1dMove != null ? ` · 1-day VIX: ±${P(r.vix1dMove, 2)}` : ''}.
      Test: forecast vs actual range correlation ${num(r.corr, 2)}; the actual range was within 0.67× to 1.5× of the forecast on ${P(r.inside)} of sessions.</div>`);
}

function historyStrip(T) {
  const h = (T.history || []).slice(-40);
  if (!h.length) return '';
  const W = 600, H = 120, bw = W / h.length, mid = 60;
  let right = 0, total = 0;
  const cols = h.map(([d, u, dn, q, r], i) => {
    const net = u - dn, x = i * bw + bw * 0.15, w = bw * 0.7;
    const hh = Math.min(50, Math.abs(net) * 8);
    if (r != null && net !== 0) { total += 1; if ((net > 0) === (r > 0)) right += 1; }
    const dot = r == null ? '' : `<circle cx="${x + w / 2}" cy="${r > 0 ? 8 : H - 8}" r="3.2" fill="${r > 0 ? '#4cc38a' : '#f0616d'}"/>`;
    return `<g><title>${esc(dshort(d))}: ${u} up · ${dn} down${r != null ? ` · session ${(r * 100).toFixed(2)}%` : ' · not traded yet'}</title>
      <rect x="${x}" y="${net >= 0 ? mid - hh : mid}" width="${w}" height="${Math.max(1, hh)}" rx="2" fill="${net > 0 ? 'rgba(76,195,138,.55)' : net < 0 ? 'rgba(240,97,109,.55)' : 'rgba(255,255,255,.15)'}"/>${dot}</g>`;
  }).join('');
  return card(`Last ${h.length} sessions: what our models said and what happened ${help('Bars: our models leaning up minus those leaning down the evening before. Dots: the session itself (green dot on top = closed above its open, red dot at the bottom = below).')}`,
    `<svg class="svgc" viewBox="0 0 ${W} ${H}"><line x1="0" x2="${W}" y1="${mid}" y2="${mid}" class="axis"/>${cols}</svg>
    <div class="small dim">When more models leaned one way, the session went that way ${right} times out of ${total} in this window (${total ? Math.round((right / total) * 100) : 0}%).</div>`);
}

function crowdLine(c) {
  const parts = [];
  if (c?.kalshi?.p != null) parts.push(`Kalshi <b>${P(c.kalshi.p)}</b>`);
  if (c?.polymarket?.p != null) parts.push(`Polymarket <b>${P(c.polymarket.p)}</b>`);
  return parts.length ? parts.join(' · ') : '<span class="dim">no market open yet</span>';
}

// every model x every horizon: chance of up, coloured by how far it is from the usual rate
function hzGrid(D, T) {
  const cell = (m, h) => {
    const y = hzOf(T.models[m.id], h) || {}, b = T.hz?.[h]?.base, s = y.stats;
    if (y.p == null && y.op == null) return '<td class="hc na">–</td>';
    const e = y.p != null && b != null ? y.p - b : 0, a = Math.min(1, Math.abs(e) / 0.08) * 0.55;
    const bg = y.view === 0 ? 'transparent' : e >= 0 ? `rgba(76,195,138,${a.toFixed(2)})` : `rgba(240,97,109,${a.toFixed(2)})`;
    const star = s?.z >= 2 ? '<sup title="Its record at this horizon beats chance">●</sup>' : s?.z >= 1 ? '<sup class="m" title="Its record at this horizon may be real">●</sup>' : '';
    const tip = `${m.name} · ${HZ.find(([k]) => k === h)[1]}: ${y.p != null ? P(y.p, 1) + ' chance up' : 'still learning'} (usual ${P(b, 1)}); opinion ${y.op ?? '–'}${s ? `; record: right ${P(s.hit, 1)} vs ${P(s.expected, 1)} expected (z ${s.z})` : ''}`;
    return `<td class="hc ${y.view > 0 ? 'up' : y.view < 0 ? 'dn' : 'nv'}" style="background:${bg}" title="${esc(tip)}"><b>${y.p != null ? P(y.p) : '…'}</b><i>${y.view > 0 ? '▲' : y.view < 0 ? '▼' : ''}</i>${star}</td>`;
  };
  const row = (m) => `<tr${m.id === 'quant' ? ' class="qrow"' : ''}><th>${gdot(m.id)}<a href="#m-${m.id}">${esc(m.name)}</a> <span class="dim small">${esc(m.family || m.style)}</span></th>${HZ.map(([h]) => cell(m, h)).join('')}</tr>`;
  const ours = D.models.filter((m) => m.id !== 'quant'), imp = D.published || [], q = D.models.find((m) => m.id === 'quant');
  const tally = (h, key) => { const v = key ? T.hz?.[h]?.[key] : T.hz?.[h]; return v ? `<span class="up">${v.up}▲</span> <span class="dn">${v.down}▼</span>` : '–'; };
  return card(`Every model, every horizon ${help('Each cell: the model\'s chance that the index is higher at the end of that horizon, learned from its own history. Green = more likely up than usual, red = less. Blank = no view. ● = its record at that horizon is probably not luck (● yellow = maybe).')}`,
    `<div class="scrollx"><table class="hzg"><thead><tr><th></th>${HZ.map(([h, l]) => `<th>${esc(l)}<div class="dim small">${esc(HSHORT[h])}</div></th>`).join('')}</tr></thead><tbody>
      <tr class="sec"><td colspan="4">Built by us</td></tr>${ours.map(row).join('')}
      <tr class="sec"><td colspan="4">Imported: published research and a pretrained forecaster</td></tr>${imp.map(row).join('')}
      <tr class="sec"><td colspan="4">Combined</td></tr>${q ? row(q) : ''}
      <tr class="tot"><th>Our nine: up ▲ / down ▼</th>${HZ.map(([h]) => `<td>${tally(h)}</td>`).join('')}</tr>
      <tr class="tot"><th>Imported seven: up ▲ / down ▼</th>${HZ.map(([h]) => `<td>${tally(h, 'imported')}</td>`).join('')}</tr>
      <tr class="tot"><th>Usual rate (last 3 years)</th>${HZ.map(([h]) => `<td>${P(T.hz?.[h]?.base)}</td>`).join('')}</tr>
    </tbody></table></div>`);
}

// semicircle gauge: filled to p, white tick at the usual rate
function gauge(p, base, max = 1) {
  const f = (v) => Math.max(0, Math.min(1, (v ?? 0) / max));
  const cx = 60, cy = 58, r = 46;
  const pt = (v, rr = r) => [cx - rr * Math.cos(Math.PI * f(v)), cy - rr * Math.sin(Math.PI * f(v))];
  const arc = (v) => { const [x, y] = pt(v); return `M${cx - r},${cy} A${r},${r} 0 0 1 ${x.toFixed(1)},${y.toFixed(1)}`; };
  const hot = base != null && p != null && p >= base * 1.5 && p >= 0.1;
  const [bx1, by1] = pt(base, r - 9), [bx2, by2] = pt(base, r + 9);
  return `<svg class="gsvg" viewBox="0 0 120 66" aria-hidden="true"><path d="${arc(max)}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="10" stroke-linecap="round"/>
    ${p != null && p > 0 ? `<path d="${arc(p)}" fill="none" stroke="${hot ? '#f2c94c' : '#8b93ff'}" stroke-width="10" stroke-linecap="round"/>` : ''}
    ${base != null ? `<line x1="${bx1}" y1="${by1}" x2="${bx2}" y2="${by2}" stroke="#f7f8f8" stroke-width="2"/>` : ''}</svg>`;
}

function gaugeTile({ label, p, base, sub, tip, max = 1, big }) {
  const ratio = p != null && base ? p / base : null;
  return `<div class="gt" title="${esc(tip || '')}">${gauge(p, base, max)}<b class="${ratio != null && ratio >= 1.5 && p >= 0.1 ? 'warm' : ''}">${big ?? P(p)}</b>
    <span class="gl">${esc(label)}${tip ? ' ' + help(tip) : ''}</span><span class="dim small">${sub ?? (base != null ? `usual ${P(base)}${ratio != null ? ` · ${num(ratio, 1)}×` : ''}` : '')}</span></div>`;
}

function riskCard(D, T, t) {
  const E = T.events || {}, r = T.range || {}, M = D.macro || {};
  const ev = (k, label, extra = {}) => (E[k] ? gaugeTile({ label, p: E[k].p, base: E[k].base, tip: `${(D.eventsInfo?.[k] || {}).idea || ''} ${E[k].stats?.auc != null ? `Test: AUC ${E[k].stats.auc} (0.5 = guessing, 1 = perfect).` : ''}`, ...extra }) : '');
  const sq = E.squeeze;
  const thr = P(r.bigThr ?? 0.01);
  const tiles = [
    ev('volSpike', 'Volume spike next session'),
    CUR.stock ? ev('bigMove', 'Unusually big move next session') : '',
    r.bigDay != null ? gaugeTile({ label: `${thr}+ move next session`, p: r.bigDay, base: null, sub: `range forecast: ${esc(r.word || '')}`, tip: `From the Range model: share of past sessions with a similar forecast that moved ${thr} or more from open to close.` }) : '',
    ev('trendFlip', 'Trend change in 2 weeks'),
    CUR.stock ? ev('drop10', '10% drop within a month') : ev('drop5', '5% drop within a month'),
    sq ? gaugeTile({ label: 'Bollinger breakout in 2 weeks', p: sq.p, base: sq.base, sub: sq.on ? `<span class="warm">squeeze ON (${sq.days} d)</span>` : `no squeeze · usual ${P(sq.base)}`, tip: (D.eventsInfo?.squeeze || {}).idea }) : '',
    ev('storm', 'Stormy market in 2 weeks'),
  ].join('');
  const rec = M.recession, sahm = M.sahm, nf = M.nfci, sf = M.stlfsi, gd = M.gdpnow, sk = M.skew;
  const eco = CUR.stock ? '' : [
    rec ? gaugeTile({ label: 'US recession within 12 months', p: rec.p, base: null, sub: `NY Fed model · 10y−3m spread ${num(rec.spread, 2)}`, tip: `${D.macroInfo?.recession?.formula || ''}. Above 30% has come before every recession since 1968.` }) : '',
    sahm ? gaugeTile({ label: 'Sahm rule', p: Math.min(1, sahm.v / 1), base: 0.5, big: num(sahm.v, 2), sub: `${sahm.v >= 0.5 ? '<span class="dn">triggered</span>' : 'not triggered'} · trigger 0.50 · ${esc(dshort(sahm.d))}`, tip: D.macroInfo?.sahm?.formula }) : '',
    nf ? gaugeTile({ label: 'Financial conditions', p: nf.pct, base: 0.5, big: `${nf.v > 0 ? '+' : ''}${num(nf.v, 2)}`, sub: `${nf.v > 0 ? 'tighter' : 'looser'} than average · ${esc(dshort(nf.d))}`, tip: `${D.macroInfo?.nfci?.formula || ''}. Gauge = where today sits in the last 10 years.` }) : '',
    sf ? gaugeTile({ label: 'Financial stress', p: sf.pct, base: 0.5, big: `${sf.v > 0 ? '+' : ''}${num(sf.v, 2)}`, sub: `${sf.v > 0 ? 'above' : 'below'} normal · ${esc(dshort(sf.d))}`, tip: `${D.macroInfo?.stlfsi?.formula || ''}. Gauge = where today sits in the last 10 years.` }) : '',
    gd ? gaugeTile({ label: `GDPNow ${esc(gd.quarter)}`, p: Math.max(0, Math.min(1, (gd.v + 2) / 8)), base: 0.5, big: `${gd.v > 0 ? '+' : ''}${num(gd.v, 1)}%`, sub: 'growth estimate, annual rate', tip: D.macroInfo?.gdpnow?.formula }) : '',
    sk ? gaugeTile({ label: 'Cboe SKEW', p: sk.pct, base: 0.5, big: num(sk.v, 0), sub: `crash insurance: higher than ${P(sk.pct)} of the last year`, tip: D.macroInfo?.skew?.formula }) : '',
  ].join('');
  return card(`Risk radar for ${esc(t)} ${help('Not up or down: the chance that something specific happens. Each gauge fills to today\'s chance; the white tick is the usual rate. Yellow = at least 1.5× usual. Each forecast is tested on past days (Track record tab).')}`,
    `<div class="gauges">${tiles}</div>${eco ? `<div class="gsub dim small">Economy backdrop (published models, same for SPY and QQQ)</div><div class="gauges">${eco}</div>` : ''}
    ${CUR.stock ? '<div class="gsub dim small">The economy backdrop (recession odds, financial stress) is the same for every stock: see the SPY view.</div>' : ''}`);
}

// Chronos: last 60 closes and the forecast fan for the next 21 sessions
function fanCard(D, T, t) {
  const x = T.models.chronos, f = x?.extra?.fan;
  if (!f?.q || !T.closes?.length) {
    return card('Chronos forecast fan', `<p class="dim">${esc((x?.why || [])[0] || 'The pretrained forecaster runs in the daily robot; its fan appears after the next run.')}</p>`);
  }
  const past = T.closes.slice(-60), n = past.length, k = f.dates.length;
  const all = [...past.map((p) => p[1]), ...f.q['10'], ...f.q['90']].filter((v) => v != null);
  let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
  const W = 600, H = 220, L = 8, Rr = 52, N = n + k;
  const xx = (i) => L + (i / (N - 1)) * (W - L - Rr), yy = (v) => 10 + ((hi - v) / (hi - lo)) * (H - 34);
  const line = (pts) => pts.map(([i, v], j) => `${j ? 'L' : 'M'}${xx(i).toFixed(1)},${yy(v).toFixed(1)}`).join('');
  const band = (a, b) => { const up = f.q[b].map((v, i) => [n + i, v]), dn = f.q[a].map((v, i) => [n + i, v]).reverse();
    return `${line([[n - 1, f.c0], ...up])}L${dn.map(([i, v]) => `${xx(i).toFixed(1)},${yy(v).toFixed(1)}`).join('L')}Z`; };
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
  const hov = f.dates.map((d, i) => `<rect x="${xx(n + i) - (W - L - Rr) / N / 2}" y="0" width="${(W - L - Rr) / N}" height="${H - 24}" fill="transparent"><title>${esc(dshort(d))}: middle ${num(f.q['50'][i], 2)} · 80% range ${num(f.q['10'][i], 2)} to ${num(f.q['90'][i], 2)}</title></rect>`).join('');
  const hv = past.map(([d, v], i) => `<circle cx="${xx(i)}" cy="${yy(v)}" r="5" fill="transparent"><title>${esc(dshort(d))}: ${num(v, 2)}</title></circle>`).join('');
  const lab = (v, txt) => `<text x="${W - Rr + 6}" y="${yy(v) + 4}" class="fl">${txt}</text>`;
  return card(`Chronos forecast fan: ${esc(t)} over the next 21 sessions ${help('Amazon\'s pretrained forecaster, given only the last 2 years of closes. Dark band: the middle 40% of its outcomes; light band: the middle 80%. It is a statistical spread, not a target.')}`,
    `<svg class="svgc fan" viewBox="0 0 ${W} ${H}">
      ${ticks.map((v) => `<line class="axis" x1="${L}" x2="${W - Rr}" y1="${yy(v)}" y2="${yy(v)}"/><text x="${L}" y="${yy(v) - 3}">${num(v, 0)}</text>`).join('')}
      <line x1="${xx(n - 1)}" x2="${xx(n - 1)}" y1="6" y2="${H - 24}" stroke="rgba(255,255,255,.18)" stroke-dasharray="3 4"/>
      <path d="${band('10', '90')}" fill="rgba(139,147,255,.16)"/><path d="${band('30', '70')}" fill="rgba(139,147,255,.32)"/>
      <path d="${line(past.map((p, i) => [i, p[1]]))}" fill="none" stroke="#f7f8f8" stroke-width="2" vector-effect="non-scaling-stroke"/>
      <path d="${line([[n - 1, f.c0], ...f.q['50'].map((v, i) => [n + i, v])])}" fill="none" stroke="#8b93ff" stroke-width="2" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>
      ${lab(f.q['90'][k - 1], '90%')}${lab(f.q['50'][k - 1], 'middle')}${lab(f.q['10'][k - 1], '10%')}
      <text x="${xx(0)}" y="${H - 6}">${esc(dshort(past[0][0]))}</text><text x="${xx(n - 1)}" y="${H - 6}" text-anchor="middle">today</text><text x="${xx(N - 1)}" y="${H - 6}" text-anchor="end">${esc(dshort(f.dates[k - 1]))}</text>
      ${hv}${hov}</svg>
    <div class="small dim">${(x.why || []).slice(0, 3).map(esc).join(' · ')}</div>`);
}

function hero(D, T, t, h) {
  const v = T.hz?.[h] || T.votes || {}, b = BUCKET[v.bucket] || ['Not enough models yet', ''];
  const hist = (h === 'next' ? T.buckets : T.hzBuckets?.[h])?.[v.bucket];
  const c = (D.crowd || {})[t] || {}, im = v.imported || {};
  const ch = T.models.chronos?.why?.[0];
  return `<section class="card ol-hero">
      <div class="olh-a">
        <div class="row" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div class="dim small">The council for ${esc(t)}: ${esc(HZ.find(([k]) => k === h)[1].toLowerCase())}, ${esc(HWHAT[h])} ${help('Nine models we built, each with its own logic, plus seven imported ones, give an opinion the evening before. Quant weighs all of them by how right they have been.')}</div>${seg('olh', HZ, h)}</div>
        <div class="olh-big ${b[1]}">${esc(b[0])}</div>
        <div class="olh-cnt">Ours: <span class="up">${v.up ?? 0} up</span> · <span class="dn">${v.down ?? 0} down</span> · <span class="dim">${(v.have ?? 0) - (v.up ?? 0) - (v.down ?? 0)} no view</span></div>
        ${seats(D.models, T, h)}
        <div class="olh-cnt" style="margin-top:10px">Imported: <span class="up">${im.up ?? 0} up</span> · <span class="dn">${im.down ?? 0} down</span> · <span class="dim">${(im.have ?? 0) - (im.up ?? 0) - (im.down ?? 0)} no view</span></div>
        ${seats(D.published || [], T, h)}
      </div>
      <div class="olh-b">
        ${hist ? `<div class="olh-stat"><span class="dim small">Past days like this ${help('Every past test day was put in the same group by how many of our models agreed. This is what happened next on those days.')}</span>
          <b>${t} ${HW[h]} up ${P(hist.upRate)} of ${num(hist.n, 0)} days</b><span class="dim small">usual ${P(hist.base)} · average ${bp((hist.avg || 0) * 1e4)} · ${P(hist.share, 1)} of days look like this</span></div>` : ''}
        <div class="olh-stat"><span class="dim small">Quant (weighs all the others)</span><b>${P(v.quant, 1)} chance of an up ${HW[h]}</b><span class="dim small">usual ${P(v.base, 1)}</span></div>
        ${CUR.stock ? earnStat(CUR.det?.earnings) : ''}
        ${h === 'next' && !CUR.stock ? `<div class="olh-stat"><span class="dim small">Betting markets</span><b>${crowdLine(c)}</b><span class="dim small">chance of closing above yesterday's close (not the open)</span></div>`
    : `<div class="olh-stat"><span class="dim small">Chronos (pretrained forecaster)</span><b>${esc(ch || '–')}</b></div>`}
      </div>
    </section>`;
}

function today_(el, D, T, t) {
  const h = st.h;
  el.innerHTML = `${hero(D, T, t, h)}
    <div class="cols2e">${hzGrid(D, T)}<div>${riskCard(D, T, t)}${fanCard(D, T, t)}</div></div>
    ${CUR.stock ? `<div class="cols2e">${earnCard(CUR.det?.earnings, t)}<div>${rangeCard(T, t)}${historyStrip(T)}</div></div>` : `<div class="cols2e">${rangeCard(T, t)}${historyStrip(T)}</div>`}
    <h3 class="olsec">Built by us <span class="dim small">${esc(HZ.find(([k]) => k === h)[1])}</span></h3>
    <div class="mgrid">${D.models.map((m) => `<div id="m-${m.id}">${modelCard(m, T.models[m.id], T, h)}</div>`).join('')}</div>
    <h3 class="olsec">Imported <span class="dim small">published research and a pretrained forecaster</span></h3>
    <div class="mgrid">${(D.published || []).map((m) => `<div id="m-${m.id}">${modelCard(m, T.models[m.id], T, h)}</div>`).join('')}</div>
    <p class="small dim">Read this as weather, not a promise. Even the best published day-ahead signals are right 52 to 56% of the time; a model that claimed 70% would be fooling itself. Week and month forecasts start from a higher usual rate because markets drift up over time. The value is in the days when several independent ways of thinking agree, and in the risk gauges.</p>`;
}

// ---------------------------------------------------------------- single stocks: earnings
const whenTxt = (w) => (!w ? '' : /after/i.test(w) ? 'after the close' : /before/i.test(w) ? 'before the open' : w);
function earnWhen(nx, withTime) {
  if (!nx?.date) return 'date not announced yet';
  const w = whenTxt(nx.when);
  const tm = withTime && w === 'after the close' ? ` (${bothWall(nx.date, '16:00')})` : withTime && w === 'before the open' ? ` (${bothWall(nx.date, '09:30')})` : '';
  return `${esc(dshort(nx.date))}${w ? ' ' + w : ''}${tm}${nx.est ? ' <span class="dim">(estimated from past dates)</span>' : ''}`;
}
const reactIn = (nx) => (!nx?.k ? '' : nx.k === 1 ? '<span class="warm">reacts next session</span>' : `reacts in ${nx.k} sessions (${esc(dshort(nx.session))})`);

function earnStat(E) {
  const nx = E?.next, sm = E?.summ;
  return `<div class="olh-stat"><span class="dim small">Next earnings report ${help('Earnings days move single stocks far more than anything the models read. The date comes from the Nasdaq earnings calendar; when it is not announced yet it is estimated from the usual gap between reports.')}</span>
    <b>${earnWhen(nx)}</b><span class="dim small">${[reactIn(nx), sm ? `typical reaction ±${P(sm.medAbs, 1)} vs ±${P(sm.normal, 1)} on a normal day` : ''].filter(Boolean).join(' · ')}</span></div>`;
}

function earnBars(rows) {
  const r = (rows || []).slice().reverse();
  if (r.length < 2) return '';
  const W = 600, H = 150, mid = H / 2, bw = W / r.length, mx = Math.max(0.02, ...r.map((x) => Math.abs(x.day || 0)));
  return `<svg class="svgc" viewBox="0 0 ${W} ${H}"><line class="axis" x1="0" x2="${W}" y1="${mid}" y2="${mid}"/>
    ${r.map((x, i) => {
      const v = x.day || 0, hh = Math.max(1, (Math.abs(v) / mx) * (mid - 14)), xx = i * bw + bw * 0.18;
      return `<g><title>${esc(dshort(x.d))}: whole day ${signed(v * 100, 1)} · gap at the open ${signed((x.gap || 0) * 100, 1)} · open to close ${signed((x.sess || 0) * 100, 1)} · volume ${num(x.vol, 1)}× normal${x.sur != null ? ` · EPS surprise ${signed(x.sur, 1)}` : ''}</title>
        <rect x="${xx}" y="${v >= 0 ? mid - hh : mid}" width="${bw * 0.64}" height="${hh}" rx="3" fill="${v >= 0 ? 'rgba(76,195,138,.7)' : 'rgba(240,97,109,.7)'}"/>
        ${Math.abs(v) >= 0.02 ? `<text x="${xx + bw * 0.32}" y="${v >= 0 ? mid - hh - 4 : mid + hh + 11}" text-anchor="middle">${(v * 100).toFixed(0)}%</text>` : ''}</g>`;
    }).join('')}
    <text x="0" y="${H - 2}">${esc(dshort(r[0].d))}</text><text x="${W}" y="${H - 2}" text-anchor="end">${esc(dshort(r[r.length - 1].d))}</text></svg>`;
}

function earnCard(E, t) {
  if (!E) return card('Earnings', '<p class="dim">No earnings data yet.</p>');
  const nx = E.next, sm = E.summ, rows = E.rows || [];
  const tbl = rows.slice(0, 8).map((x) => `<tr><td>${esc(dshort(x.d))}</td><td class="r ${x.gap > 0 ? 'up' : x.gap < 0 ? 'dn' : ''}">${signed((x.gap || 0) * 100, 1)}</td>
    <td class="r ${x.sess > 0 ? 'up' : x.sess < 0 ? 'dn' : ''}">${signed((x.sess || 0) * 100, 1)}</td><td class="r ${x.day > 0 ? 'up' : 'dn'}" title="${x.x != null ? `${num(x.x, 1)}× its typical daily move before the report` : ''}"><b>${signed((x.day || 0) * 100, 1)}</b></td>
    <td class="r">${x.vol != null ? num(x.vol, 1) + '×' : '–'}</td><td class="r">${x.sur != null ? signed(x.sur, 1) : '<span class="dim">–</span>'}</td></tr>`).join('');
  return card(`Earnings: how ${esc(t)} reacts ${help('Each past report and the session that reacted to it (a report after the close moves the next session). Gap = open vs the previous close; the rest happened during the session. × normal = the day\'s move divided by the typical daily move before it.')}`,
    `<div class="rg">
      <div><span class="dim small">Next report</span><b style="font-size:15px">${earnWhen(nx)}</b><span class="dim small">${nx?.date && /after|before/i.test(nx.when || '') ? `${bothWall(nx.date, /after/i.test(nx.when) ? '16:00' : '09:30')} · ` : ''}${reactIn(nx) || '&nbsp;'}</span></div>
      <div><span class="dim small">Typical reaction (median)</span><b>±${P(sm?.medAbs, 1)}</b><span class="dim small">${sm ? `${num(sm.ratio, 1)}× a normal day (±${P(sm.normal, 1)}) · ${sm.n} reports` : ''}</span></div>
      <div><span class="dim small">Up after the report</span><b>${P(sm?.up)}</b><span class="dim small">${sm ? `moved 5%+ ${P(sm.big)} of the time · volume ${num(sm.vol, 1)}× normal` : ''}</span></div>
    </div>
    ${earnBars(rows)}
    ${tbl ? `<div class="scrollx"><table class="grid stbl"><thead><tr><th>Session</th><th class="r">Gap</th><th class="r">Open→close</th><th class="r">Day</th><th class="r">Volume</th><th class="r" title="Reported earnings per share vs analysts' estimate, in %">EPS vs est.</th></tr></thead><tbody>${tbl}</tbody></table></div>` : ''}
    <p class="small dim">${sm?.gapShare != null ? `Typically ${P(Math.min(1, sm.gapShare))} of the reaction is already in the opening gap, before you can trade it. ` : ''}Report days: ${esc(E.src || 'SEC filings')}; next date: Nasdaq earnings calendar. The models know these days: the Range model and the volume, big-move and trend-change forecasts include them.</p>`);
}

// ---------------------------------------------------------------- all 41 stocks at a glance
const SORTS = [['list', 'Watchlist order'], ['up', 'Most models up'], ['down', 'Most models down'], ['qup', 'Quant: most above usual'], ['qdn', 'Quant: most below usual'],
  ['move', 'Biggest expected move'], ['vol', 'Volume spike chance'], ['big', 'Big-move chance'], ['drop', '10% drop risk'], ['earn', 'Earnings soonest']];
const tally = (v) => (v ? `<span class="up">${v.up}▲</span> <span class="dn">${v.down}▼</span>` : '–');
const BSHORT = { allUp: ['All up', 'up'], mostUp: ['Most up', 'up'], split: ['Split', ''], mostDown: ['Most down', 'dn'], allDown: ['All down', 'dn'] };

function evCell(e, warmAt = 1.5) {
  if (!e || e.p == null) return '<td class="r dim">–</td>';
  const ratio = e.base ? e.p / e.base : null;
  return `<td class="r" title="usual ${P(e.base, 1)}${ratio != null ? ` (today ${num(ratio, 1)}× usual)` : ''}${e.auc != null ? ` · test AUC ${e.auc}` : ''}"><span class="${ratio != null && ratio >= warmAt && e.p >= 0.05 ? 'warm' : ratio != null && ratio <= 0.6 ? 'dim' : ''}">${P(e.p)}</span></td>`;
}

function stockRow(x, h, M) {
  const v = x.hz?.[h] || {}, b = BSHORT[v.bucket] || ['–', ''], q = v.quant, base = v.base, e = x.events || {}, nx = x.earn?.next, sm = x.earn?.summ, lk = v.like;
  const qe = q != null && base != null ? q - base : null, be = x.best;
  const bm = be ? (M[be.id]?.name || be.id) : null;
  return `<tr><td class="nw" title="${esc(x.name)}"><a href="#/outlook/today/${encodeURIComponent(x.t)}"><b>${esc(x.t)}</b></a>
      <div class="small">${num(x.close, 2)} <span class="${x.chg > 0 ? 'up' : x.chg < 0 ? 'dn' : ''}">${signed((x.chg || 0) * 100, 1)}</span></div></td>
    <td><b class="${b[1]}">${b[0]}</b> <span class="small">${tally(v)}</span><div class="small dim">imported ${tally(v.imported)}</div></td>
    <td class="r"><b class="${qe >= 0.015 ? 'up' : qe <= -0.015 ? 'dn' : ''}">${P(q)}</b> <span class="dim small">vs ${P(base)}</span></td>
    <td class="r">±${P(x.range?.move, 1)}<div class="dim small">${x.range?.earn ? '<span class="warm">earnings</span>' : esc(x.range?.word || '')}</div></td>
    ${evCell(e.volSpike)}${evCell(e.bigMove, 2)}${evCell(e.trendFlip)}${evCell(e.drop10)}
    <td>${nx?.date ? `${esc(dshort(nx.date).replace(/ \d{4}$/, ''))}${nx.est ? '<span class="dim">*</span>' : ''}<div class="small ${nx.k && nx.k <= 5 ? 'warm' : 'dim'}">${nx.k ? `in ${nx.k} session${nx.k === 1 ? '' : 's'}` : ''}${sm ? ` · ±${P(sm.medAbs, 0)}` : ''}</div>` : '<span class="dim">–</span>'}</td>
    <td class="small wr">${be && be.z >= 1 ? `${gdot(be.id)}${esc(bm)}<div class="dim">${esc({ next: 'session', week: 'week', month: 'month' }[be.h] || be.h)} · ${be.z >= 2 ? '<span class="up">beats chance</span>' : 'maybe'}</div>` : '<span class="dim">none yet</span>'}</td></tr>`;
}

function sortStocks(list, key, h) {
  const v = (x) => x.hz?.[h] || {};
  const f = {
    up: (x) => -((v(x).up || 0) - (v(x).down || 0)), down: (x) => (v(x).up || 0) - (v(x).down || 0),
    qup: (x) => -((v(x).quant ?? 0) - (v(x).base ?? 0)), qdn: (x) => (v(x).quant ?? 0) - (v(x).base ?? 0),
    move: (x) => -(x.range?.move || 0), vol: (x) => -((x.events?.volSpike?.p || 0) / (x.events?.volSpike?.base || 1)),
    big: (x) => -(x.events?.bigMove?.p || 0), drop: (x) => -(x.events?.drop10?.p || 0), earn: (x) => x.earn?.next?.k ?? 999,
  }[key];
  return f ? list.slice().sort((a, b) => f(a) - f(b)) : list;
}

// 40 tiles grouped by theme: tile colour = how our models lean for the chosen horizon, three small squares = next session / week / month
function leanColor(x) {
  if (!x || !x.have) return 'rgba(255,255,255,.04)';
  const sc = (x.up - x.down) / x.have, a = Math.min(1, Math.abs(sc)) * 0.55 + 0.06;
  return Math.abs(sc) < 0.12 ? 'rgba(255,255,255,.07)' : sc > 0 ? `rgba(76,195,138,${a})` : `rgba(240,97,109,${a})`;
}
function leanGrid(list, h) {
  const groups = [...new Set(list.map((x) => x.group || 'Other'))];
  const HN = { next: 'next session', week: 'week', month: 'month' };
  const tile = (x) => {
    const z = x.hz?.[h], ev = x.events?.volSpike, hot = ev?.p != null && ev.base && ev.p / ev.base >= 1.5;
    const tip = ['next', 'week', 'month'].map((k) => { const y = x.hz?.[k]; return y?.have ? `${HN[k]}: ${y.up} up, ${y.down} down of ${y.have}` : `${HN[k]}: no data`; }).join(' · ');
    return `<a class="lg-t" href="#/outlook/today/${encodeURIComponent(x.t)}" style="background:${leanColor(z)}" title="${esc(x.name || x.t)}. ${esc(tip)}${hot ? '. Volume spike more likely than usual' : ''}">
      <b>${esc(x.t)}</b><span class="small">${z?.have ? `${z.up}↑ ${z.down}↓` : '–'}</span>
      <span class="lg-m">${['next', 'week', 'month'].map((k) => `<i style="background:${leanColor(x.hz?.[k])}"></i>`).join('')}${hot ? '<em title="Volume spike more likely than usual">●</em>' : ''}</span></a>`;
  };
  return `<div class="lg">${groups.map((g) => `<div class="lg-g"><span class="dim small">${esc(S.overview?.groups?.[g] || g)}</span><div class="lg-row">${list.filter((x) => (x.group || 'Other') === g).map(tile).join('')}</div></div>`).join('')}</div>
    <div class="legend small"><span><i style="background:rgba(76,195,138,.6)"></i>most models up</span><span><i style="background:rgba(255,255,255,.07)"></i>split</span><span><i style="background:rgba(240,97,109,.6)"></i>most models down</span><span class="dim">small squares: next session, week, month</span><span><em style="color:#f2c94c;font-style:normal">●</em> volume spike more likely than usual</span></div>`;
}

function stocksToday(el, D, DS) {
  const h = st.h, list = Object.values(DS.stocks || {}), M = Object.fromEntries(allMeta(D).map((m) => [m.id, m]));
  const cnt = { allUp: 0, mostUp: 0, split: 0, mostDown: 0, allDown: 0 };
  list.forEach((x) => { const b = x.hz?.[h]?.bucket; if (b in cnt) cnt[b] += 1; });
  const n = list.length || 1;
  const COLS = { allUp: '#4cc38a', mostUp: 'rgba(76,195,138,.5)', split: 'rgba(255,255,255,.18)', mostDown: 'rgba(240,97,109,.5)', allDown: '#f0616d' };
  const bar = `<div class="stkbar">${Object.entries(cnt).filter(([, c]) => c).map(([k, c]) => `<span style="width:${(c / n) * 100}%;background:${COLS[k]}" title="${esc(BUCKET[k][0])}: ${c} stocks">${c}</span>`).join('')}</div>
    <div class="legend">${Object.keys(cnt).map((k) => `<span><i style="background:${COLS[k]}"></i>${esc(BSHORT[k][0])} ${cnt[k]}</span>`).join('')}</div>`;
  const soon = list.filter((x) => x.earn?.next?.k && x.earn.next.k <= 10).sort((a, b) => a.earn.next.k - b.earn.next.k);
  const ern = soon.length ? `<ul class="olist">${soon.map((x) => { const nx = x.earn.next; return `<li><a href="#/outlook/today/${encodeURIComponent(x.t)}"><b>${esc(x.t)}</b></a> ${esc(dshort(nx.date))}${nx.est ? '*' : ''}${nx.when ? ' ' + esc(whenTxt(nx.when)) : ''} · ${reactIn(nx)}${x.earn.summ ? ` · typical ±${P(x.earn.summ.medAbs, 1)}` : ''}</li>`; }).join('')}</ul>${soon.some((x) => x.earn.next.est) ? '<p class="small dim">* not announced yet: estimated from the usual gap between reports.</p>' : ''}` : '<p class="dim">No watchlist company reports in the next 10 sessions.</p>';
  const top = (key, lab) => list.filter((x) => x.events?.[key]?.p != null).sort((a, b) => (b.events[key].p / (b.events[key].base || 1)) - (a.events[key].p / (a.events[key].base || 1))).slice(0, 4)
    .map((x) => `<span class="pill"><a href="#/outlook/today/${encodeURIComponent(x.t)}">${esc(x.t)}</a> ${P(x.events[key].p)} <span class="dim">(${num(x.events[key].p / (x.events[key].base || 1), 1)}×)</span></span>`).join(' ') || '<span class="dim">–</span>';
  const rows = sortStocks(list, st.ss || 'list', h).map((x) => stockRow(x, h, M)).join('');
  const P0 = DS.pooled?.[h]?.buckets || {};
  el.innerHTML = `
    <div class="cols3e">
      ${card(`The council on 41 stocks: ${esc(HZ.find(([k]) => k === h)[1].toLowerCase())} ${help('For each stock, how many of our nine models lean up or down for this horizon. Across all 41 stocks and all test days, days where the models agreed have not been much better than the rest (Track record tab).')}`,
        `${bar}<p class="small dim" style="margin-top:8px">Across all 41 stocks' test days, "most up" days went up ${P(P0.mostUp?.upRate)} vs ${P(P0.mostUp?.base)} usual; "most down" days ${P(P0.mostDown?.upRate)} vs ${P(P0.mostDown?.base)}.</p>`)}
      ${card(`Earnings in the next 2 weeks ${help('The session that reacts: a report after the close moves the next session. * = date estimated from past reports.')}`, ern)}
      ${card('Most unusual risk today', `<div class="small" style="display:grid;gap:8px"><div><span class="dim">Volume spike next session:</span> ${top('volSpike')}</div><div><span class="dim">Unusually big move:</span> ${top('bigMove')}</div><div><span class="dim">10% drop within a month:</span> ${top('drop10')}</div><div><span class="dim">Trend change in 2 weeks:</span> ${top('trendFlip')}</div></div>`)}
    </div>
    ${card(`The 41 at a glance: ${esc(HZ.find(([k]) => k === h)[1].toLowerCase())} ${help('Each tile is one stock, grouped by theme. The stronger the green or red, the more of our nine models agree on up or down for the horizon picked below. The three small squares show next session, week and month side by side. Click a tile for the details. A lean, not a forecast you can trade on by itself: see the Track record tab.')}`, leanGrid(list, h))}
    ${card(`All 41 stocks ${help('Click a stock for every model, its risk gauges, its earnings history and its track record. Colours: green/red when a chance is clearly above/below the usual rate; yellow when a risk is at least 1.5× its usual rate.')}`,
      `<div class="row" style="gap:10px;align-items:center;margin-bottom:8px;flex-wrap:wrap">${seg('olh', HZ, h)}<span class="dim small">Sort</span><select id="olsort">${SORTS.map(([k, l]) => `<option value="${k}" ${k === (st.ss || 'list') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <div class="scrollx"><table class="grid stbl"><thead><tr><th>Stock</th><th title="Our nine models: how many lean up ▲ and down ▼ for this horizon. Second line: the seven imported models.">Our 9 models</th>
        <th class="r" title="Quant weighs all the other models by how right they have been on this stock: its chance of an up session / week / month vs the usual rate.">Quant</th>
        <th class="r" title="Range model: typical open-to-close move for the next session, and how busy vs its own past.">Session size</th>
        <th class="r" title="Chance of a volume spike next session (1.5× the 20-day average). Yellow = at least 1.5× its usual chance, grey = well below usual. Hover a number for the usual rate.">Volume spike</th><th class="r" title="Chance of an unusually big next session for this stock (3× its typical daily move).">Big move</th><th class="r" title="Chance of crossing to the other side of the 50-day average within 2 weeks.">Trend flip</th><th class="r" title="Chance of a close 10% below today&#39;s at some point in the next month.">10% drop</th><th title="Next report and, after the dot, the typical move on past reports. * = date estimated from past reports.">Earnings</th><th title="The model with the strongest track record on this stock (any horizon), shown only if it passed at least the "maybe real" luck test.">Best record</th></tr></thead>
      <tbody>${rows}</tbody></table></div>${Object.keys(DS.young || {}).length ? `<p class="small dim" style="margin-top:8px">Not here yet: ${Object.entries(DS.young).map(([t, y]) => `${tk(t)} (trading since ${esc(dshort(y.first))}, ${num(y.sessions, 0)} of the ${num(y.needs, 0)} sessions the models need to test themselves first)`).join(', ')}.</p>` : ''}`)}
    <p class="small dim">Same models as for SPY and QQQ, each run on the stock's own daily prices (up to 10 years, less for younger listings) and tested walk-forward. Built ${esc(dshort(String(DS.generated).slice(0, 10)))} from closes up to ${esc(dshort(DS.lastBar))}. Single stocks react to their own news, which no model here reads: treat this as a second opinion next to the daily report.</p>`;
  el.querySelector('#olsort')?.addEventListener('change', (e) => { st.ss = e.target.value; save(); stocksToday(el, D, DS); });
}

// how each model did across all 41 stocks
function pbar(x, n) {
  const w = (v) => `${(v / (n || 1)) * 100}%`;
  return `<div class="pbar" title="Better than chance on ${x.pos} of ${n} stocks; beats chance (strong) on ${x.beat}, maybe on ${x.maybe}, worse on ${x.worse}">
    <span class="g" style="width:${w(x.beat)}"></span><span class="m" style="width:${w(x.maybe)}"></span><span class="p" style="width:${w(Math.max(0, x.pos - x.beat - x.maybe))}"></span><i style="left:50%"></i></div>`;
}

function stocksRecord(el, D, DS) {
  const h = st.h, PL = DS.pooled?.[h] || {}, M = PL.models || {};
  const row = (m) => {
    const x = M[m.id];
    if (!x) return `<tr><td>${gdot(m.id)}${esc(m.name)}</td><td colspan="6" class="dim">not enough history yet</td></tr>`;
    const edge = x.hit != null && x.expected != null ? x.hit - x.expected : null;
    return `<tr><td>${gdot(m.id)}${esc(m.name)}<div class="dim small">${esc(m.family || m.style)}</div></td>
      <td>${pbar(x, x.stocks)}<div class="small"><b>${x.pos}</b> of ${x.stocks} better than chance <span class="dim">· ${x.beat} strong, ${x.maybe} maybe, ${x.worse} worse</span></div></td>
      <td class="r">${num(x.medZ, 2)}</td><td class="r"><b>${P(x.hit, 1)}</b><div class="dim small">expected ${P(x.expected, 1)}</div></td>
      <td class="r ${edge >= 0.01 ? 'up' : edge <= -0.01 ? 'dn' : ''}">${edge != null ? signed(edge * 100, 1, '') : '–'}</td><td class="r">${num(x.calls, 0)}</td></tr>`;
  };
  const bk = ['allUp', 'mostUp', 'split', 'mostDown', 'allDown'].filter((k) => PL.buckets?.[k]).map((k) => {
    const x = PL.buckets[k];
    return `<tr><td class="${BUCKET[k][1]} wr">${esc(BUCKET[k][0])}</td><td class="r">${num(x.n, 0)}</td><td class="r"><b>${P(x.upRate, 1)}</b></td><td class="r">${P(x.base, 1)}</td><td class="r">${signed((x.upRate - x.base) * 100, 1, '')}</td></tr>`;
  }).join('');
  const E = DS.pooled?.events || {}, EI = D.eventsInfo || {};
  el.innerHTML = `
    <div class="row" style="gap:10px;align-items:center;margin:4px 0 10px">${seg('olh', HZ, h)}<span class="dim small">${esc(HWHAT[h])}</span></div>
    ${card(`Each model across the 41 stocks: ${esc(HZ.find(([k]) => k === h)[1].toLowerCase())} ${help('Every model was tested on each stock separately (walk-forward, like the index). If a model had no real skill it would look better than chance on about half the stocks (the white tick) just by luck. Stocks move together, so these are not 41 independent tests: a real edge should show up as clearly more than half, with a pooled hit rate above the expected one.')}`,
      `<div class="scrollx"><table class="grid"><thead><tr><th>Model</th><th>Stocks where it did better than chance ${help('Green = beats chance (luck test z ≥ 2), yellow = maybe (z 1 to 2), blue = better but could be luck. White tick = half the stocks, what luck alone gives.')}</th><th class="r">Median z</th><th class="r">Hit rate, all stocks</th><th class="r">Edge (points)</th><th class="r">Calls</th></tr></thead>
      <tbody><tr class="sec"><td colspan="6">Built by us</td></tr>${D.models.map(row).join('')}<tr class="sec"><td colspan="6">Imported</td></tr>${(D.published || []).map(row).join('')}</tbody></table></div>`)}
    <div class="cols2e">
      ${card(`When our models agree, all 41 stocks pooled ${help('Every test day of every stock, grouped by how many of our nine models leaned the same way on that stock.')}`,
        `<div class="scrollx"><table class="grid stbl"><thead><tr><th>Agreement</th><th class="r">Days</th><th class="r">Up</th><th class="r">Usual</th><th class="r">Diff.</th></tr></thead><tbody>${bk}</tbody></table></div>`)}
      ${card(`Event forecasts across the 41 ${help('Median AUC over the stocks: 0.5 = guessing, 0.6 = useful, 0.7+ = good.')}`,
        `<table class="grid"><thead><tr><th>Event</th><th class="r">Median AUC</th><th class="r">Stocks</th></tr></thead><tbody>${['volSpike', 'bigMove', 'trendFlip', 'drop10'].filter((k) => E[k]).map((k) => `<tr><td>${esc(EI[k]?.name || k)}<div class="dim small">${esc(EI[k]?.horizon || '')}</div></td><td class="r"><b>${num(E[k].medAuc, 2)}</b></td><td class="r">${E[k].n}</td></tr>`).join('')}</tbody></table>`)}
    </div>`;
}

// mini "if you had followed it" line for the record table (next session, + when it said up, − when down)
function followMini(curve, always) {
  const c = curve || [];
  if (c.length < 3) return '';
  const al = Object.fromEntries((always || []).map((p) => [p[0], p[1]]));
  const a = c.map((p) => al[p[0]] ?? null);
  const vals = [...c.map((p) => p[1]), ...a.filter((v) => v != null), 0];
  const lo = Math.min(...vals), hi = Math.max(...vals), W = 120, H = 30;
  const x = (i) => (i / (c.length - 1)) * W, y = (v) => H - 2 - ((v - lo) / (hi - lo || 1)) * (H - 4);
  const path = (arr) => arr.map((v, i) => (v == null ? '' : `${i && arr[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join('');
  const last = c[c.length - 1][1];
  return `<svg class="fmini" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><title>If followed since ${esc(dshort(c[0][0]))}: ${last > 0 ? '+' : ''}${num(last, 1)}% (white dashed: always buying the open, ${num(a[a.length - 1], 1)}%)</title>
    <line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="rgba(255,255,255,.1)"/>
    <path d="${path(a)}" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="1.2" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>
    <path d="${path(c.map((p) => p[1]))}" fill="none" stroke="${last >= 0 ? '#4cc38a' : '#f0616d'}" stroke-width="1.8" vector-effect="non-scaling-stroke"/></svg>`;
}

// calibration check: forecast chance vs what happened, one line per horizon
function relChart(mx) {
  const ser = HZ.map(([h, l]) => ({ h, l, pts: (hzOf(mx, h)?.stats?.rel) || [] })).filter((s) => s.pts.length >= 2);
  if (!ser.length) return '<p class="dim small">This model\'s chances barely move (it went quiet or is still learning), so there is nothing to check.</p>';
  const vals = ser.flatMap((s) => s.pts.flatMap((p) => [p[0], p[1]]));
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.1 || 0.02; lo = Math.max(0, lo - pad); hi = Math.min(1, hi + pad);
  const W = 420, H = 300, L = 40, B = 34, T0 = 10, R0 = 12;
  const x = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R0), y = (v) => T0 + ((hi - v) / (hi - lo)) * (H - T0 - B);
  const tk = [lo, (lo + hi) / 2, hi];
  return `<svg class="svgc rel" viewBox="0 0 ${W} ${H}">
    ${tk.map((v) => `<line class="axis" x1="${L}" x2="${W - R0}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 4}" y="${y(v) + 3}" text-anchor="end">${P(v)}</text><text x="${x(v)}" y="${H - B + 14}" text-anchor="middle">${P(v)}</text>`).join('')}
    <line x1="${x(lo)}" y1="${y(lo)}" x2="${x(hi)}" y2="${y(hi)}" stroke="rgba(255,255,255,.35)" stroke-dasharray="4 4"/>
    <text x="${(L + W - R0) / 2}" y="${H - 4}" text-anchor="middle">forecast chance</text>
    ${ser.map((s) => `<path d="${s.pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('')}" fill="none" stroke="${HCOL[s.h]}" stroke-width="2" vector-effect="non-scaling-stroke"/>
      ${s.pts.map((p) => `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="4.5" fill="${HCOL[s.h]}" stroke="#0f1011" stroke-width="2"><title>${esc(s.l)}: said ${P(p[0], 1)}, happened ${P(p[1], 1)} (${num(p[2], 0)} days)</title></circle>`).join('')}`).join('')}
  </svg><div class="legend">${ser.map((s) => `<span><i style="background:${HCOL[s.h]}"></i>${esc(s.l)}</span>`).join('')}<span><i style="background:rgba(255,255,255,.35)"></i>perfect calibration</span></div>`;
}

function record(el, D, T, t) {
  const h = st.h, L = D.live?.[t] || {}, A = allMeta(D);
  const row = (m) => {
    const x = T.models[m.id] || {}, s = hzOf(x, h)?.stats || {}, lv = L.models?.[m.id];
    return `<tr><td>${gdot(m.id)}<a href="#/outlook/today/${t}">${esc(m.name)}</a><div class="dim small">${esc(m.family || m.style)}${m.origin !== 'ours' ? ` · ${esc(m.author || '')}` : ''}</div></td>
      <td class="r">${s.calls != null ? `${num(s.calls, 0)}<div class="dim small nw">${P(s.coverage)} of days</div>` : '–'}</td>
      <td class="r">${P(s.hitUp, 1)} <span class="dim small">(${s.nUp ?? 0})</span><div>${P(s.hitDown, 1)} <span class="dim small">(${s.nDown ?? 0})</span></div></td>
      <td class="r"><b>${P(s.hit, 1)}</b><div class="dim small">expected ${P(s.expected, 1)}</div></td><td>${luck(s)}${h !== 'next' && s.neff ? `<div class="dim small">${num(s.neff, 0)} independent</div>` : ''}</td>
      <td class="r">${s.skill != null ? signed(s.skill * 100, 2, '') : '–'}</td><td class="r">${s.edgeBp != null ? signed(s.edgeBp / 100, 3) : '–'}</td>
      ${h === 'next' ? `<td class="r">${P(s.recentHit)} <span class="dim small">of ${s.recentN ?? 0}</span></td>${CUR.stock ? '' : `<td>${followMini(x.curve, T.always)}</td>
      <td class="r">${lv?.calls ? `${lv.hits}/${lv.calls}` : '<span class="dim">starts now</span>'}</td>`}` : ''}</tr>`;
  };
  const bks = h === 'next' ? T.buckets : T.hzBuckets?.[h];
  const bk = ['allUp', 'mostUp', 'split', 'mostDown', 'allDown'].filter((k) => bks?.[k]).map((k) => {
    const x = bks[k];
    return `<tr><td class="${BUCKET[k][1]} wr">${esc(BUCKET[k][0])}</td><td class="r">${num(x.n, 0)}${h !== 'next' ? `<div class="dim small nw">≈ ${Math.max(1, Math.round(x.n / (h === 'week' ? 5 : 21)))} independent</div>` : ''}</td><td class="r">${P(x.share, 1)}</td><td class="r"><b>${P(x.upRate, 1)}</b></td><td class="r">${P(x.base, 1)}</td><td class="r">${signed((x.avg || 0) * 100, 3)}</td></tr>`;
  }).join('');
  const E = T.events || {}, EI = D.eventsInfo || {};
  const evRows = ['volSpike', 'bigMove', 'trendFlip', 'drop5', 'drop10'].filter((k) => E[k]).map((k) => {
    const s = E[k].stats || {};
    return `<tr><td><b>${esc(E[k].name)}</b><div class="dim small">${esc(E[k].horizon)}</div></td><td class="r">${P(E[k].p, 1)}<div class="dim small">usual ${P(E[k].base, 1)}</div></td>
      <td class="r"><b>${num(s.auc, 2)}</b></td><td class="r">${s.skill != null ? signed(s.skill * 100, 1, '') : '–'}</td>
      <td class="r">${P(s.top, 1)}<div class="dim small">vs ${P(s.rate, 1)} overall</div></td><td class="r">${P(s.bottom, 1)}</td><td class="r">${num(s.n, 0)}<div class="dim small">${num(s.neff, 0)} independent</div></td></tr>`;
  }).join('');
  const sel = `<select id="relm">${A.map((m) => `<option value="${m.id}" ${m.id === st.rm ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>`;
  const qc = T.models.quant?.curve || [], al = Object.fromEntries((T.always || []).map((p) => [p[0], p[1]]));
  el.innerHTML = `
    <div class="row" style="gap:10px;align-items:center;margin:4px 0 10px">${seg('olh', HZ, h)}<span class="dim small">${esc(HWHAT[h])}</span></div>
    ${card(`Each model's record on ${esc(t)}: ${esc(HZ.find(([k]) => k === h)[1].toLowerCase())} ${help('Test days only: each forecast was made with data available that evening, and anything learned was re-learned only from earlier days (walk-forward). "Expected" is what you would get by just knowing the usual up-rate. For a week or a month, forecasts made on neighbouring days overlap, so the luck test only counts one independent forecast per week or month.')}`,
      `<div class="scrollx"><table class="grid"><thead><tr><th>Model</th><th class="r">Calls</th><th class="r">Right: up calls<br>down calls</th><th class="r">Right overall</th><th>Luck test ${help('Could the hit rate be luck? Compares the hits with what the usual up-rate alone would give. Beats chance = less than ~2.5% likely to be luck.')}</th><th class="r">Brier skill ${help('How good its chances were vs always saying the usual rate, in percent. Above 0 = better.')}</th><th class="r">Avg per call ${help('Average move in your favour per call (long when up, short when down), before costs.')}</th>${h === 'next' ? `<th class="r">Last 60</th>${CUR.stock ? '' : `<th>If followed ${help('Running total of session moves: + the session when it said up, − when it said down. White dashed line: buying every open.')}</th><th class="r">Live ${help('Calls made on this site before the open, graded after the close.')}</th>`}` : ''}</tr></thead>
      <tbody><tr class="sec"><td colspan="10">Built by us</td></tr>${D.models.map(row).join('')}<tr class="sec"><td colspan="10">Imported</td></tr>${(D.published || []).map(row).join('')}</tbody></table></div>`)}
    <div class="cols2e">
      ${card(`Are the chances honest? ${help('Test days split into 5 equal groups by the chance the model gave. If a model says 60% and it happens 60% of the time, its points sit on the dashed line. Points steeper than the line = the model is too shy; flatter = overconfident.')}`, `<div class="row" style="gap:8px;align-items:center;margin-bottom:6px"><span class="dim small">Model</span>${sel}</div><div id="relc">${relChart(T.models[st.rm])}</div>`)}
      ${card(`When our models agree: ${esc(HZ.find(([k]) => k === h)[1].toLowerCase())} ${help('Every test day grouped by how many of our nine models leaned the same way. If agreement means something, the top and bottom rows should be further from the usual rate than the middle one.')}`,
        `<div class="scrollx"><table class="grid stbl"><thead><tr><th>Agreement</th><th class="r">Days</th><th class="r">Share</th><th class="r">Up</th><th class="r">Usual</th><th class="r">Average</th></tr></thead><tbody>${bk}</tbody></table></div>
        <p class="small dim">"All" needs at least 5 models with a view and none against. Today: <b>${esc((BUCKET[T.hz?.[h]?.bucket] || ['–'])[0])}</b>.</p>`)}
    </div>
    ${card(`Event forecasts ${help('AUC: how well the chance ranks risky days above calm ones (0.5 = guessing, 0.6 = useful, 0.7+ = good). Top 20%: how often the event happened on the days it rated riskiest. Bottom 20%: on the days it rated safest.')}`,
      `<div class="scrollx"><table class="grid"><thead><tr><th>Event</th><th class="r">Chance now</th><th class="r">AUC</th><th class="r">Brier skill</th><th class="r">Top 20% days</th><th class="r">Bottom 20%</th><th class="r">Test days</th></tr></thead><tbody>${evRows}</tbody></table></div>
      ${E.squeeze ? `<p class="small dim">Bollinger squeeze (measured, not learned): after squeezes a close outside the bands came within 10 sessions ${P(E.squeeze.rateSqueeze)} of the time vs ${P(E.squeeze.base)} on all days; breakouts went up ${P(E.squeeze.upShare)} of the time.</p>` : ''}
      <p class="small dim">${['volSpike', 'bigMove', 'trendFlip', 'drop5', 'drop10'].filter((k) => E[k]).map((k) => esc(EI[k]?.formula?.[0] || '')).join(' · ')}</p>`)}
    ${qc.length ? card(`Quant vs always buying the open ${help('Running total of session moves in percent, no costs: Quant goes long when its view is up and short when down.')}`, lineChart(qc.map((p) => dshort(p[0])), [
    { name: 'Quant', color: '#8b93ff', values: qc.map((p) => p[1]) }, { name: 'Always buy the open', color: 'rgba(255,255,255,.45)', dash: true, values: qc.map((p) => al[p[0]] ?? null) }], { h: 200, fmt: (v) => v.toFixed(0) + '%', refLine: 0, showLast: false })) : ''}
    <p class="small dim">Test period ${esc(dshort(T.models.band?.stats?.from))} to ${esc(dshort(T.models.band?.stats?.to))}.${CUR.stock ? ` One stock has fewer test days than the index and moves more on its own news, so single-stock records are noisier: the <a href="#/outlook/record/STOCKS">record across all 41 stocks</a> is a better guide.` : ` Live record: ${num(L.days || 0, 0)} graded sessions so far.`}</p>`;
  el.querySelector('#relm')?.addEventListener('change', (e) => { st.rm = e.target.value; save(); el.querySelector('#relc').innerHTML = relChart(T.models[st.rm]); });
}

// ---------------------------------------------------------------- who thinks alike
function heatmap(D, T) {
  const M = T.map, A = Object.fromEntries(allMeta(D).map((m) => [m.id, m]));
  const ids = M.ids;
  const col = (r) => (r == null ? 'transparent' : r >= 0 ? `rgba(139,147,255,${Math.min(1, Math.abs(r)).toFixed(2)})` : `rgba(231,102,36,${Math.min(1, Math.abs(r)).toFixed(2)})`);
  return `<div class="scrollx"><table class="heat"><thead><tr><th></th>${ids.map((k, i) => `<th title="${esc(A[k]?.name)}">${i + 1}</th>`).join('')}</tr></thead><tbody>
    ${ids.map((a, i) => `<tr><th>${gdot(a)}<span class="hn">${i + 1}</span> ${esc(A[a]?.name || a)}</th>${M.corr[i].map((r, j) => `<td style="background:${i === j ? 'rgba(255,255,255,.06)' : col(r)}" title="${esc(A[a]?.name)} vs ${esc(A[ids[j]]?.name)}: ${r == null ? 'no overlap' : r}">${i !== j && r != null && Math.abs(r) >= 0.3 ? (r > 0 ? '' : '−') + Math.abs(r).toFixed(1).replace(/^0/, '') : ''}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div>
  <div class="legend"><span><i style="background:#8b93ff"></i>think alike (same days up / down)</span><span><i style="background:#e76624"></i>think opposite</span><span><i style="background:rgba(255,255,255,.1)"></i>unrelated</span></div>`;
}

function mapScatter(D, T) {
  const M = T.map, A = Object.fromEntries(allMeta(D).map((m) => [m.id, m]));
  const pts = Object.entries(M.xy || {}).filter(([, p]) => p[0] != null);
  if (pts.length < 3) return '<p class="dim">Not enough models yet.</p>';
  const mx = Math.max(0.3, ...pts.map(([, p]) => Math.abs(p[0]))) * 1.15, my = Math.max(0.3, ...pts.map(([, p]) => Math.abs(p[1]))) * 1.15;
  const W = 600, H = 460, x = (v) => 20 + ((v + mx) / (2 * mx)) * (W - 40), y = (v) => 16 + ((my - v) / (2 * my)) * (H - 40);
  // labels: try right or left of the dot, then nudged up/down, until a spot that touches no other label and no dot
  const placed = [], lab = {}, hgt = 16;
  const dots = pts.map(([, p]) => ({ cx: x(p[0]), cy: y(p[1]) }));
  for (const [k, p] of [...pts].sort((a, b) => b[1][1] - a[1][1])) {
    const name = A[k]?.name || k, w = name.length * 8, cx = x(p[0]), cy = y(p[1]);
    const cands = [];
    for (const dy of [0, -16, 16, -32, 32, -48, 48, -64, 64, -80, 80]) {
      cands.push({ x0: cx + 10, y: cy + 4 + dy, anchor: 'start' }, { x0: cx - 10 - w, y: cy + 4 + dy, anchor: 'end' });
    }
    const free = (c) => c.x0 >= 2 && c.x0 + w <= W - 2 && c.y - hgt >= 0 && c.y <= H - 2 &&
      !placed.some((q) => q.x0 < c.x0 + w && c.x0 < q.x0 + q.w && q.y - hgt < c.y && c.y - hgt < q.y) &&
      !dots.some((d) => d.cx + 8 > c.x0 && d.cx - 8 < c.x0 + w && d.cy + 8 > c.y - hgt && d.cy - 8 < c.y);
    const c = cands.find(free) || cands.find((q) => q.x0 >= 2 && q.x0 + w <= W - 2) || cands[0];
    placed.push({ x0: c.x0, w, y: c.y });
    lab[k] = { x: c.anchor === 'end' ? c.x0 + w : c.x0, y: c.y, anchor: c.anchor };
  }
  return `<svg class="svgc mapc" viewBox="0 0 ${W} ${H}">
    <line class="axis" x1="${x(-mx)}" x2="${x(mx)}" y1="${y(0)}" y2="${y(0)}"/><line class="axis" x1="${x(0)}" x2="${x(0)}" y1="${y(my)}" y2="${y(-my)}"/>
    ${pts.map(([k, p]) => (Math.abs(lab[k].y - 4 - y(p[1])) > 6 ? `<line x1="${x(p[0])}" y1="${y(p[1])}" x2="${lab[k].x + (lab[k].anchor === 'end' ? 2 : -2)}" y2="${lab[k].y - 4}" stroke="rgba(255,255,255,.25)"/>` : '')).join('')}
    ${pts.map(([k, p]) => `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="7" fill="${GCOL[GROUP_OF[k]] || '#888'}" stroke="#0f1011" stroke-width="2"><title>${esc(A[k]?.name)} · ${esc((GROUPS.find(([g]) => g === GROUP_OF[k]) || [])[1])} · independence ${M.indep?.[k] ?? '–'}</title></circle>`).join('')}
    ${pts.map(([k]) => `<text class="ml" x="${lab[k].x}" y="${lab[k].y}" text-anchor="${lab[k].anchor}" paint-order="stroke" stroke="#0f1011" stroke-width="3">${esc(A[k]?.name || k)}</text>`).join('')}
  </svg>
  <div class="legend">${GROUPS.filter(([g]) => pts.some(([k]) => GROUP_OF[k] === g)).map(([g, l]) => `<span><i class="dot" style="background:${GCOL[g]}"></i>${esc(l)}</span>`).join('')}</div>
  <p class="small dim">Models close together give the same opinions on the same days; far apart = they see the market differently. Left to right is the biggest difference between the models (${P(M.explained?.[0])} of how their opinions vary; here mostly trend followers on one side), top to bottom the second biggest (${P(M.explained?.[1])}). From ${num(M.n, 0)} test sessions, next-session opinions.</p>`;
}

function mapTab(el, D, T, t) {
  const M = T.map;
  if (!M) { el.innerHTML = card('Who thinks alike', '<p class="dim">Fills in after the next daily robot run.</p>'); return; }
  const A = Object.fromEntries(allMeta(D).map((m) => [m.id, m]));
  const nm = (k) => esc(A[k]?.name || k);
  const groups = (M.groups || []).filter((g) => g.length > 1), solo = (M.groups || []).filter((g) => g.length === 1).map((g) => g[0]);
  const best = (x) => {
    let b = null;
    for (const [h, l] of HZ) { const s = hzOf(x, h)?.stats; if (s?.z != null && (!b || s.z > b.z)) b = { h, l, z: s.z, s }; }
    return b;
  };
  const rows = allMeta(D).map((m) => {
    const x = T.models[m.id], b = best(x);
    return `<tr><td>${gdot(m.id)}${esc(m.name)}</td><td>${m.origin === 'ours' ? 'Built here' : m.origin === 'pretrained' ? 'Amazon (pretrained)' : `${esc(m.author)}, ${esc(m.year)}`}</td>
      <td>${esc((GROUPS.find(([g]) => g === GROUP_OF[m.id]) || [])[1] || '')}${m.family && !((GROUPS.find(([g]) => g === GROUP_OF[m.id]) || [])[1] || '').includes(m.family) ? `<div class="dim small">${esc(m.family)}</div>` : ''}</td>
      <td>${esc((HZ.find(([k]) => k === m.built) || [, '–'])[1])}</td><td>${(m.inputs || []).map((i) => `<span class="tg">${esc(i)}</span>`).join(' ')}</td><td>${esc(m.kind || m.method)}</td>
      <td>${b ? `${esc(b.l)} ${luck(b.s)}` : '<span class="dim">–</span>'}</td><td class="r">${M.indep?.[m.id] != null ? P(M.indep[m.id]) : '–'}</td><td class="r">${M.viewShare?.[m.id] != null ? P(M.viewShare[m.id]) : '–'}</td></tr>`;
  }).join('');
  el.innerHTML = `
    <div class="cols2e">
      ${card(`How alike their opinions are (${esc(t)}) ${help('Correlation of the models\' daily opinions on the test days: 1 = always say the same, 0 = unrelated, −1 = always opposite. Numbers shown when 0.3 or more either way. Order: similar models next to each other.')}`, heatmap(D, T))}
      ${card(`Model map ${help('Each dot is a model. The positions come from the table on the left (principal components): models that think alike sit together.')}`, mapScatter(D, T))}
    </div>
    ${card('What the map says', `<ul class="how">
      ${groups.map((g) => `<li><b>Think alike:</b> ${g.map(nm).join(', ')}. When they agree it counts as one opinion, not ${g.length}.</li>`).join('')}
      ${solo.length ? `<li><b>Independent thinkers:</b> ${solo.map(nm).join(', ')}. Their agreement with the rest adds real information.</li>` : ''}
      ${(M.closest || []).length ? `<li><b>Closest pairs:</b> ${M.closest.map(([a, b, r]) => `${nm(a)} and ${nm(b)} (${r})`).join(' · ')}</li>` : ''}
      ${(M.opposite || []).length ? `<li><b>Most opposite:</b> ${M.opposite.map(([a, b, r]) => `${nm(a)} and ${nm(b)} (${r})`).join(' · ')}</li>` : ''}
      ${(M.missing || []).length ? `<li class="dim">Not on the map yet (not enough history or never changes its mind in the test period): ${M.missing.map(nm).join(', ')}</li>` : ''}</ul>`)}
    ${card(`All models by type ${help('Built for: the horizon the logic was designed for. Best measured: the horizon where its record looks strongest. Independence: 1 − its average correlation with the others (higher = more original). Has a view: share of days its opinion was strong enough to count.')}`,
      `<div class="scrollx"><table class="grid"><thead><tr><th>Model</th><th>Made by</th><th>Type</th><th>Built for</th><th>Looks at</th><th>Method</th><th>Best measured</th><th class="r">Independence</th><th class="r">Has a view</th></tr></thead><tbody>${rows}</tbody></table></div>`)}`;
}

function how(el, D) {
  const ri = D.rangeInfo || {}, EI = D.eventsInfo || {}, MI = D.macroInfo || {};
  const mc = (m) => card(`${gdot(m.id)}${esc(m.name)} <span class="dim small">${esc(m.style)}</span>`,
    `${m.author ? `<div class="small" style="margin-bottom:6px">By <b>${esc(m.author)}</b> (${esc(m.year)}) · <a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.source)} ↗</a></div>` : ''}
    <p>${esc(m.idea)}</p><pre class="fml">${(m.formula || []).map(esc).join('\n')}</pre><div class="dim small">Method: ${esc(m.method)}<br>Data: ${esc(m.data)}</div>`);
  el.innerHTML = `
    <div class="cols2e">
    ${card('How the testing works', `<ol class="how">
      <li><b>Three horizons.</b> Every model forecasts the next session (open to close), the next week (5 sessions) and the next month (21 sessions), made the evening before. It never "describes" today: the Today page vibe does that.</li>
      <li><b>No peeking.</b> For each of ~2,500 past days, the models only see data up to that evening, and anything they learn (weights, calibration) is re-learned from days whose outcome was already known. This is called a walk-forward test.</li>
      <li><b>Opinion vs chance.</b> The <i>opinion</i> is what the model's own logic says (scale −3 to +3; a view needs ±0.5). The <i>chance</i> is the opinion translated with history, separately for each horizon. If a logic hasn't worked at a horizon, its chance stays at the usual rate there.</li>
      <li><b>Usual rate.</b> Markets drift up: SPY closed above its open ${P(D.targets?.SPY?.hz?.next?.base)} of sessions, was higher a week later ${P(D.targets?.SPY?.hz?.week?.base)} of the time and a month later ${P(D.targets?.SPY?.hz?.month?.base)} (last 3 years). Beating these, not 50%, is the real test.</li>
      <li><b>Luck test.</b> With a few hundred calls, 53% can be pure luck. Week and month forecasts made on neighbouring days overlap, so they count as one forecast per week or month.</li>
      <li><b>Imported models</b> are copied exactly as their authors published them (author, year and source on each), then tested the same way. Chronos is a ready-made neural network from Amazon that only reads past closes.</li>
      <li><b>Event forecasts</b> give the chance of something specific (a volume spike, a trend change, a 5% drop) and are graded with AUC: can they tell risky days from calm ones?</li>
      <li><b>Live record.</b> From launch, every next-session forecast is frozen before the open and graded after the close.</li>
      <li><b>The 41 stocks.</b> The same models run on each watchlist stock's own prices (up to 10 years) and are tested the same way. Earnings days come from SEC filings: the earnings release (8-K item 2.02) that came before each quarterly 10-Q or annual 10-K, so other 2.02 filings such as delivery numbers don't count; the session that reacted is the report day or the next one, whichever traded more. Stocks get two extra forecasts (an unusually big move, a 10% drop instead of 5%) and the Range model adds a factor for earnings days measured on each stock. A 10% drop is too rare for one stock to learn from, so that forecast learns from all 41 stocks together.</li></ol>`)}
    <div>
    ${card(`${esc(ri.name || 'Range')} <span class="dim small">${esc(ri.style || '')}</span>`, `<p>${esc(ri.idea || '')}</p><pre class="fml">${(ri.formula || []).map(esc).join('\n')}</pre><div class="dim small">Method: ${esc(ri.method || '')} · Data: ${esc(ri.data || '')}</div>`)}
    ${card('Model types', `<div class="legend" style="margin:0">${GROUPS.map(([g, l]) => `<span><i class="dot" style="background:${GCOL[g]}"></i>${esc(l)}</span>`).join('')}</div>`)}
    </div></div>
    <h3 class="olsec">Built by us</h3><div class="mgrid">${D.models.map(mc).join('')}</div>
    <h3 class="olsec">Imported</h3><div class="mgrid">${(D.published || []).map(mc).join('')}</div>
    <h3 class="olsec">Event forecasts</h3><div class="mgrid">${Object.entries(EI).map(([, e]) => card(`${esc(e.name)} <span class="dim small">${esc(e.horizon)}${e.stock ? ' · single stocks only' : ''}</span>`,
    `${e.author ? `<div class="small" style="margin-bottom:6px">By <b>${esc(e.author)}</b> (${esc(e.year)}) · <a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.source)} ↗</a></div>` : ''}<p>${esc(e.idea)}</p><pre class="fml">${(e.formula || []).map(esc).join('\n')}</pre><div class="dim small">Method: ${esc(e.method)}</div>`)).join('')}</div>
    <h3 class="olsec">Economy backdrop</h3><div class="mgrid">${Object.entries(MI).map(([, e]) => card(`${esc(e.name)}`,
    `<div class="small" style="margin-bottom:6px">By <b>${esc(e.author)}</b> (${esc(e.year)}) · <a href="${esc(e.url)}" target="_blank" rel="noopener">source ↗</a></div><pre class="fml">${esc(e.formula)}</pre>`)).join('')}</div>`;
}

function crowd(el, D, t) {
  const c = D.crowd || {}, L = D.live?.[t]?.models || {};
  const k = c[t]?.kalshi, pm = c[t]?.polymarket, fg = c.fearGreed;
  const kc = k?.levels?.length ? lineChart(k.levels.map((x) => num(x[0], 0)), [{ name: 'Chance of closing above', color: '#8b93ff', area: true, values: k.levels.map((x) => x[1] * 100) }], { h: 200, fmt: (v) => v.toFixed(0) + '%', refLine: 50 }) : '';
  el.innerHTML = `<div class="cols2e">
    ${card(`Kalshi ${help('A regulated US exchange where people bet real money on where the index closes. The prices are the crowd\'s chances.')}`, k ? `
      <div class="rg"><div><span class="dim small">Chance ${t === 'QQQ' ? 'Nasdaq 100' : 'S&amp;P 500'} closes above ${num(k.prev, 0)} (yesterday)</span><b>${P(k.p)}</b></div>
      <div><span class="dim small">Most likely close (middle of the bets)</span><b>${num(k.median, 0)}</b><span class="dim small">${k.prev ? signed(((k.median / k.prev) - 1) * 100, 2) : ''}</span></div>
      ${k.vol ? `<div><span class="dim small">Volume</span><b>${num(k.vol, 0)}</b><span class="dim small">contracts</span></div>` : ''}</div>${kc}
      <p class="small"><a href="${esc(k.url)}" target="_blank" rel="noopener">${esc(k.title || 'Kalshi market')} ↗</a> · live record ${L.kalshi?.calls ? `${L.kalshi.hits}/${L.kalshi.calls}` : 'starts now'}</p>` : '<p class="dim">No Kalshi market open for this session yet. They usually open the afternoon before.</p>')}
    ${card(`Polymarket ${help('A prediction market where people bet on whether the index ends the day up or down.')}`, pm ? `
      <div class="rg"><div><span class="dim small">Chance of an up day</span><b>${P(pm.p)}</b></div><div><span class="dim small">Volume</span><b>$${num(pm.vol, 0)}</b></div></div>
      <p class="small"><a href="${esc(pm.url)}" target="_blank" rel="noopener">${esc(pm.title)} ↗</a> · live record ${L.polymarket?.calls ? `${L.polymarket.hits}/${L.polymarket.calls}` : 'starts now'}</p>` : '<p class="dim">No Polymarket "up or down" market found for this session.</p>')}
    </div>
    ${fg ? card(`CNN Fear &amp; Greed (today's mood, not a forecast) ${help('This describes the mood now. Extreme fear has often come before rebounds and extreme greed before pullbacks, but only over weeks.')}`, `<div class="rg"><div><span class="dim small">Score</span><b>${num(fg.score, 0)}</b><span class="dim small">${esc(fg.rating || '')} · ${esc(dshort(fg.asOf))}</span></div></div>`) : ''}
    <p class="small dim">Betting markets price the close vs yesterday's close, which includes the overnight gap. The models forecast the session from the open. Markets refresh every hour before the open.</p>`;
}

const TABS_STK = [['today', 'Today'], ['record', 'Track record'], ['score', 'Weekly scorecard'], ['map', 'Who thinks alike'], ['how', 'How they work']];
const TABS_ALL = [['today', 'All 41 at a glance'], ['record', 'Track record across 41'], ['score', 'Weekly scorecard'], ['how', 'How they work']];

export async function outlookPage(el, tab = 'today', t = '') {
  try { D = await lazy('outlook', 'outlook.json'); } catch { D = null; }
  if (!D?.targets) { el.innerHTML = '<h2>Session outlook</h2><div class="card"><p class="dim">The models fill in after the next daily robot run.</p></div>'; return; }
  try { DS = await lazy('outlookStocks', 'outlook_stocks.json'); } catch { DS = null; }
  t = decodeURIComponent(t || '').toUpperCase();
  if (t && (D.targets[t] || t === 'STOCKS' || DS?.stocks?.[t])) { st.t = t; save(); }
  if (!D.targets[st.t] && st.t !== 'STOCKS' && !DS?.stocks?.[st.t]) st.t = 'SPY';
  if (!HZ.some(([k]) => k === st.h)) st.h = 'next';
  const kind = IDX.includes(st.t) ? 'idx' : st.t === 'STOCKS' ? 'all' : 'stk';
  const TB = kind === 'idx' ? TABS : kind === 'stk' ? TABS_STK : TABS_ALL;
  if (!TB.some(([k]) => k === tab)) tab = 'today';
  let det = null;
  if (kind === 'stk') {
    try { det = await lazy(`ol_${st.t}`, `outlook/${safe(st.t)}.json`); } catch { det = null; }
  }
  CUR.stock = kind === 'stk' && !!det?.target; CUR.det = det;
  const nModels = allMeta(D).length;
  const stocks = Object.values(DS?.stocks || {});
  const groups = [...new Set(stocks.map((x) => x.group))];
  const pick = DS ? `<select id="olstk"><option value="STOCKS" ${kind === 'all' ? 'selected' : ''}>All 41 at a glance</option>${groups.map((g) => `<optgroup label="${esc(g)}">${stocks.filter((x) => x.group === g).map((x) => `<option value="${esc(x.t)}" ${x.t === st.t ? 'selected' : ''}>${esc(x.t)} · ${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}</select>` : '';
  const who = kind === 'idx' ? 'the index funds' : kind === 'all' ? 'each of your 41 watchlist stocks' : `<b>${esc(st.t)}</b> (${esc(det?.name || '')})`;
  el.innerHTML = `<h2>Session outlook</h2>
    <p class="lede">What ${nModels} models that think differently expect for ${who}: the <b>next New York session</b> (${esc(dshort(D.session))}, opening ${bothWall(D.session, '09:30')}), the <b>next week</b> and the <b>next month</b>, plus the chance of a volume spike, a trend change or a ${kind === 'idx' ? '5' : '10'}% drop${kind === 'idx' ? '' : ', and how earnings move each stock'}. They look forward, not at today's mood. Built ${esc(dshort(String((kind === 'idx' ? D : DS || D).generated).slice(0, 10)))} from closes up to ${esc(dshort(kind === 'idx' ? D.lastBar : DS?.lastBar || D.lastBar))}.</p>
    <div class="row" style="gap:12px;align-items:center;margin-bottom:6px;flex-wrap:wrap">${seg('olt', [['SPY', 'SPY (S&amp;P 500)'], ['QQQ', 'QQQ (Nasdaq 100)'], ...(DS ? [['STOCKS', '41 stocks']] : [])], kind === 'idx' ? st.t : 'STOCKS')}${kind !== 'idx' ? pick : ''}</div>
    ${tabs(TB, tab, '#/outlook')}<div id="olb"></div>`;
  const body = el.querySelector('#olb');
  const draw = () => {
    if (kind === 'all') {
      if (tab === 'score') scorecardTab(body, '');
      else if (!DS?.stocks) body.innerHTML = '<div class="card"><p class="dim">The stock models fill in after the next evening robot run.</p></div>';
      else if (tab === 'record') stocksRecord(body, D, DS);
      else if (tab === 'how') how(body, D);
      else stocksToday(body, D, DS);
    } else if (tab === 'score') {
      scorecardTab(body, kind === 'stk' ? st.t : '');
    } else if (kind === 'stk' && !CUR.stock) {
      body.innerHTML = `<div class="card"><p class="dim">No model results for ${esc(st.t)} yet. They fill in after the next evening robot run.</p></div>`;
    } else {
      const TT = kind === 'stk' ? det.target : D.targets[st.t];
      if (tab === 'today') today_(body, D, TT, st.t);
      else if (tab === 'record') record(body, D, TT, st.t);
      else if (tab === 'map') mapTab(body, D, TT, st.t);
      else if (tab === 'how') how(body, D);
      else crowd(body, D, st.t);
    }
    import('./charts.js').then((c) => c.fitCharts(body)).catch(() => {});
  };
  onSeg(el, (name, v) => {
    if (name === 'olt') {
      if (v === 'STOCKS' && kind === 'all') return;
      location.hash = `#/outlook/${tab === 'crowd' || (v === 'STOCKS' && tab === 'map') ? 'today' : tab}/${v}`;
    }
    if (name === 'olh') { st.h = v; save(); draw(); }
  });
  el.querySelector('#olstk')?.addEventListener('change', (e) => { location.hash = `#/outlook/${kind === 'all' && e.target.value !== 'STOCKS' ? 'today' : tab === 'map' && e.target.value === 'STOCKS' ? 'today' : tab}/${e.target.value}`; });
  draw();
}

// ---------------------------------------------------------------- WEEKLY SCORECARD (S6)
// What each model called on the 41 stocks last week (next-session calls, open to close) and how it went.
// Data: data/scorecard/<Monday>.json + index.json (collector/scorecard.py, after each evening run).
let SCW = '';
function hitBar(hit, calls, long) {
  // 30%..70% scale; grey band = what luck alone gives around 50% with this many calls (±2 standard errors)
  const x = (v) => Math.max(0, Math.min(100, ((v - 0.3) / 0.4) * 100));
  const se = calls ? 2 * Math.sqrt(0.25 / calls) : 0.2;
  return `<span class="scbar" title="This week ${P(hit)} right of ${calls} calls. Grey band: 50% ± what luck alone gives with ${calls} calls. Tick: its long-run record.">
    <i class="band" style="left:${x(0.5 - se)}%;width:${x(0.5 + se) - x(0.5 - se)}%"></i><i class="mid"></i>
    ${long != null ? `<i class="lt" style="left:${x(long)}%"></i>` : ''}${hit != null ? `<i class="dot ${hit >= 0.5 ? 'up' : 'dn'}" style="left:${x(hit)}%"></i>` : ''}</span>`;
}
const VERD = { good: ['Better than a coin', 'v-good'], bad: ['Worse than a coin', 'v-bad'], luck: ['Within luck', 'v-luck'], few: ['Too few calls', 'v-few'] };
const cellCol = (o, n) => (!n ? 'rgba(255,255,255,.03)' : o / n > 0.5 ? `rgba(76,195,138,${0.18 + 0.6 * (o / n - 0.5) * 2})` : o / n < 0.5 ? `rgba(240,97,109,${0.18 + 0.6 * (0.5 - o / n) * 2})` : 'rgba(255,255,255,.12)');

async function scorecardTab(body, stock) {
  let ix; try { ix = await lazy('scIndex', 'scorecard/index.json'); } catch { ix = null; }
  if (!ix?.weeks?.length) {
    body.innerHTML = card('Weekly scorecard', '<p class="dim">The first scorecard appears after the next evening robot run: every week the robots check what each model called on your 41 stocks and how it went.</p>');
    return;
  }
  const wk = ix.weeks.find((w) => w.week === SCW) ? SCW : ix.weeks[0].week;
  let W; try { W = await lazy(`sc_${wk}`, `scorecard/${wk}.json`); } catch { W = null; }
  if (!W) { body.innerHTML = card('Weekly scorecard', '<p class="dim">Could not load this week.</p>'); return; }
  const models = W.models || [], council = models.find((m) => m.id === 'council'), rest = models.filter((m) => m.id !== 'council');
  const tickers = Object.keys(W.stocks || {}).sort((a, b) => (S.overview?.tickers || []).findIndex((f) => f.t === a) - (S.overview?.tickers || []).findIndex((f) => f.t === b));
  const pick = `<select id="scw">${ix.weeks.map((w) => `<option value="${esc(w.week)}" ${w.week === wk ? 'selected' : ''}>Week of ${esc(dshort(w.week))}${w.hit != null ? ` · ${P(w.hit)} right` : ''}</option>`).join('')}</select>`;
  const tkCell = (t, o, n) => (n ? `<span class="small">${S.byT?.[t] ? `<a class="tk" href="#/outlook/score/${encodeURIComponent(t)}">${esc(t)}</a>` : esc(t)} ${o}/${n}</span>` : '');
  const one = stock && W.stocks?.[stock];
  // the table of models (for one stock: that stock's calls only)
  const rows = (stock ? models.map((m) => ({ ...m, right: m.cells?.[stock]?.[0] ?? 0, calls: m.cells?.[stock]?.[1] ?? 0 })).filter((m) => m.calls) : [council, ...rest].filter(Boolean));
  const tbl = `<table class="grid sctab"><thead><tr><th>Model</th><th class="r">Calls</th><th class="r">Right</th><th>This week ${help('Dot: share of calls that were right this week. Grey band: what luck alone gives around 50% with that many calls. White tick: the model\'s long-run record on these stocks (walk-forward test over about 7 years).')}</th>
      ${stock ? '' : `<th>Verdict ${help('Did the model beat a coin flip last week by more than luck can explain? Within luck is the usual answer for one week. Too few calls: under 12, too little to judge.')}</th><th class="r">If followed ${help('Average open-to-close move per call if you had bought when it said up and sold short when it said down. Before costs.')}</th><th>Best / worst stock</th>`}</tr></thead><tbody>
    ${rows.map((m) => {
      const hit = m.calls ? m.right / m.calls : null, v = VERD[m.verdict] || VERD.luck;
      const nm = m.id === 'council' ? 'Council' : m.name, sty = m.id === 'council' ? 'Majority of our models' : m.style;
      return `<tr class="${m.id === 'council' ? 'sc-council' : ''}"><td><b>${esc(nm)}</b>${sty ? `<div class="dim small">${esc(sty)}</div>` : ''}</td>
        <td class="r">${m.calls}${stock ? '' : `<div class="dim small">${m.up}↑ ${m.down}↓</div>`}</td><td class="r"><b>${m.right}</b><div class="dim small">${P(hit)}</div></td>
        <td>${hitBar(hit, m.calls, m.longHit)}<div class="dim small">long run ${P(m.longHit, 1)}</div></td>
        ${stock ? '' : `<td><span class="vchip ${v[1]}" title="${esc(m.verdictText || '')}">${v[0]}</span></td>
        <td class="r"><span class="${(m.perCall || 0) > 0 ? 'up' : (m.perCall || 0) < 0 ? 'dn' : ''}">${m.perCall == null ? '–' : `${m.perCall > 0 ? '+' : ''}${num(m.perCall, 2)}%`}</span></td>
        <td class="scbw">${(m.best || []).slice(0, 1).map(([t, o, n]) => `<div><span class="dim small">best</span> ${tkCell(t, o, n)}</div>`).join('')}${(m.worst || []).slice(0, 1).map(([t, o, n]) => `<div><span class="dim small">worst</span> ${tkCell(t, o, n)}</div>`).join('')}</td>`}</tr>`;
    }).join('')}</tbody></table>`;
  // model x stock grid
  const grid = `<table class="vstreak scgrid"><thead><tr><th></th>${tickers.map((t) => `<th title="${esc(t)}"><span>${esc(t)}</span></th>`).join('')}</tr></thead><tbody>
    ${[council, ...rest].filter(Boolean).map((m) => `<tr><td class="small">${esc(m.id === 'council' ? 'Council' : m.name)}</td>${tickers.map((t) => {
      const [o, n] = m.cells?.[t] || [0, 0];
      return `<td><i style="background:${cellCol(o, n)}" title="${esc(m.name)} on ${esc(t)}: ${n ? `${o} of ${n} calls right` : 'no call this week'}"></i></td>`;
    }).join('')}</tr>`).join('')}</tbody></table>
    <div class="vlegend small"><span><i style="background:rgba(76,195,138,.7)"></i>mostly right</span><span><i style="background:rgba(255,255,255,.12)"></i>half</span><span><i style="background:rgba(240,97,109,.7)"></i>mostly wrong</span><span><i style="background:rgba(255,255,255,.03)"></i>no call</span></div>`;
  // each stock's week
  const stk = `<table class="grid"><thead><tr><th>Stock</th><th class="r">Week</th><th>Each session (open → close)</th><th class="r">Council right</th></tr></thead><tbody>${tickers.map((t) => {
    const x = W.stocks[t] || {};
    const days = (W.sessions || []).map((d) => { const r = x.days?.[d]; return `<i class="${r > 0 ? 'up' : r < 0 ? 'dn' : ''}" title="${esc(dshort(d))}: ${r == null ? 'no data' : signed(r * 100, 2)}" style="height:${r == null ? 2 : Math.max(2, Math.min(18, Math.abs(r) * 400))}px"></i>`; }).join('');
    return `<tr><td>${S.byT?.[t] ? `<a class="tk" href="#/outlook/score/${encodeURIComponent(t)}">${esc(t)}</a>` : esc(t)}</td><td class="r">${x.week == null ? '–' : signed(x.week * 100, 1)}</td><td><span class="scdays">${days}</span></td>
      <td class="r">${x.council?.[1] ? `${x.council[0]} of ${x.council[1]}` : '<span class="dim">no call</span>'}</td></tr>`;
  }).join('')}</tbody></table>`;
  const wv = W.weekView;
  const weekCard = wv ? card(`Whole-week calls ${help('The call each model made for the whole week (5 sessions, close to close) on the evening before the week began, checked against how the week ended.')}`,
    `<table class="grid"><thead><tr><th>Model</th><th class="r">Right</th><th class="r">Calls</th><th>Share</th></tr></thead><tbody>${Object.entries(wv.models || {}).sort((a, b) => b[1].right / b[1].calls - a[1].right / a[1].calls).map(([k, c]) =>
      `<tr><td>${esc(k === 'council' ? 'Council' : (models.find((m) => m.id === k) || {}).name || k)}</td><td class="r">${c.right}</td><td class="r">${c.calls}</td><td>${hitBar(c.right / c.calls, c.calls, null)}</td></tr>`).join('')}</tbody></table>`, 'shut')
    : card('Whole-week calls', '<p class="dim small">From the next scorecard on: every weekend the robots save what each model expects for the whole coming week, and grade it the weekend after.</p>', 'shut');
  const tot = W.total || {};
  body.innerHTML = `<div class="row" style="gap:12px;align-items:center;flex-wrap:wrap;margin:4px 0 12px">${pick}
      <span class="small">Week of <b>${esc(dshort(W.week))}</b> to ${esc(dshort(W.to))} · ${(W.sessions || []).length} sessions${W.complete ? '' : ' (week not finished)'} ·
      ${stock ? `<b>${esc(stock)}</b>: ${one?.week == null ? '' : `week ${signed(one.week * 100, 1)}`}` : `${num(tot.calls, 0)} calls by ${rest.length} models on ${tickers.length} stocks · <b>${P(tot.hit, 1)}</b> right (a coin: 50%)`}</span></div>
    ${card(`${stock ? `How each model did on ${esc(stock)}` : 'How each model did'} ${help('Every evening each model says up, down or no view for the next session of each stock (open to close). Here: how many of last week\'s calls were right. One week is a tiny sample, so the grey band shows what luck alone would give.')}`, tbl)}
    ${stock ? '' : card(`Model × stock ${help('One row per model, one square per stock: green = most of its calls on that stock were right last week, red = mostly wrong. Hover a square for the count.')}`, grid, 'shut')}
    ${stock ? '' : card('Each stock last week', stk, 'shut')}
    ${weekCard}
    <p class="small dim">One week is a small test: even a useless model is right more than 55% of the time in some weeks. Use this page to spot a model that has gone off, not to crown a winner; the Track record tab has the 7-year test.</p>`;
  body.querySelector('#scw')?.addEventListener('change', (e) => { SCW = e.target.value; scorecardTab(body, stock); });
}

// compact outlook box for a company page (watchlist stocks only)
export async function stockOutlookCard(t) {
  let ds; try { ds = await lazy('outlookStocks', 'outlook_stocks.json'); } catch { return ''; }
  const x = ds?.stocks?.[t]; if (!x) return '';
  const e = x.events || {}, nx = x.earn?.next, sm = x.earn?.summ;
  const hzb = HZ.map(([h, lab]) => {
    const v = x.hz?.[h] || {}, b = BSHORT[v.bucket] || ['–', ''], qe = v.quant != null && v.base != null ? v.quant - v.base : null;
    return `<div><span class="dim small">${esc(lab)}</span><b class="${b[1]}">${b[0]}</b><span class="small">${tally(v)} · Quant <span class="${qe >= 0.015 ? 'up' : qe <= -0.015 ? 'dn' : ''}">${P(v.quant)}</span> <span class="dim">(usual ${P(v.base)})</span></span></div>`;
  }).join('');
  const risk = [['volSpike', 'Volume spike'], ['bigMove', 'Big move'], ['trendFlip', 'Trend change'], ['drop10', '10% drop']].filter(([k]) => e[k]?.p != null)
    .map(([k, l]) => { const r = e[k].base ? e[k].p / e[k].base : null; return `<span class="pill">${l} <b class="${r >= 1.5 && e[k].p >= 0.05 ? 'warm' : ''}">${P(e[k].p)}</b> <span class="dim">usual ${P(e[k].base)}</span></span>`; }).join(' ');
  return card(`Model outlook <a href="#/outlook/today/${encodeURIComponent(t)}" class="small" style="float:right;text-transform:none;letter-spacing:0">All 17 models →</a>`,
    `<div class="rg">${hzb}</div>
    <div class="small" style="margin-top:10px">Expected next session: <b>±${P(x.range?.move, 1)}</b> open to close (${esc(x.range?.word || '')})${x.chronos?.month != null ? ` · Chronos 21 sessions: ${signed(x.chronos.month * 100, 1)}` : ''}</div>
    <div class="small" style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px">${risk}</div>
    <div class="small" style="margin-top:8px">Next earnings: <b>${earnWhen(nx)}</b>${nx?.k ? ` · ${reactIn(nx)}` : ''}${sm ? ` · typical reaction ±${P(sm.medAbs, 1)}, up ${P(sm.up)} of ${sm.n} reports` : ''}</div>`, 'tight');
}

// compact line for the Today page
export async function outlookStrip() {
  let d; try { d = await lazy('outlook', 'outlook.json'); } catch { return null; }
  const T = d?.targets?.SPY; if (!T) return null;
  const v = T.votes || {}, b = BUCKET[v.bucket] || ['–', ''], r = T.range || {}, k = d.crowd?.SPY?.kalshi;
  const w = T.hz?.week, m = T.hz?.month, dr = T.events?.drop5;
  let ds = null; try { ds = await lazy('outlookStocks', 'outlook_stocks.json'); } catch { ds = null; }
  const sc = { up: 0, dn: 0, split: 0, earn: 0 };
  Object.values(ds?.stocks || {}).forEach((x) => {
    const b = x.hz?.next?.bucket;
    if (b === 'allUp' || b === 'mostUp') sc.up += 1; else if (b === 'allDown' || b === 'mostDown') sc.dn += 1; else sc.split += 1;
    if (x.earn?.next?.k && x.earn.next.k <= 5) sc.earn += 1;
  });
  return `<a class="olstrip" href="#/outlook">
    <span><span class="dim small">Next session · ${esc(dshort(d.session))}</span><b class="${b[1]}">${esc(b[0])}</b><span class="small"><span class="up">${v.up} up</span> · <span class="dn">${v.down} down</span> · ${v.have - v.up - v.down} no view</span></span>
    <span><span class="dim small">Quant: session · week · month</span><b>${P(T.models.quant?.p)} · ${P(w?.quant)} · ${P(m?.quant)}</b><span class="dim small">usual ${P(T.base)} · ${P(w?.base)} · ${P(m?.base)}</span></span>
    <span><span class="dim small">Expected session</span><b>${esc(r.word || '–')}</b><span class="dim small">range ${P(r.range, 1)}${dr?.p != null ? ` · 5% drop risk ${P(dr.p)}` : ''}</span></span>
    ${k?.p != null ? `<span><span class="dim small">Kalshi</span><b>${P(k.p)}</b><span class="dim small">close above yesterday</span></span>` : ''}
    ${ds?.stocks ? `<span><span class="dim small">41 stocks, next session</span><b><span class="up">${sc.up} up</span> · <span class="dn">${sc.dn} down</span></b><span class="dim small">${sc.split} split${sc.earn ? ` · ${sc.earn} report${sc.earn === 1 ? '' : 's'} within 5 sessions` : ''}</span></span>` : ''}
  </a>`;
}

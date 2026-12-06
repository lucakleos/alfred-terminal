// Session outlook: ten models that each think differently about the NEXT New York session (open to close),
// how much they agree, how big the session should be, and what betting markets say.
// Data: data/outlook.json (collector/outlook.py). Every number is tested day by day on ~10 years of history.
import { lazy } from './store.js';
import { esc, help, num, tabs } from './ui.js';
import { card, dshort, onSeg, seg, signed } from './aitech.js';
import { lineChart } from './charts.js';
import { bothWall } from './time.js';

const TABS = [['today', 'Today'], ['record', 'Track record'], ['how', 'How they work'], ['crowd', 'Betting markets']];
const COLORS = ['#8b93ff', '#5ec8e5', '#4cc38a', '#f2c94c', '#ff8a65', '#c792ea', '#f06292', '#9ccc65', '#4dd0e1', '#ffffff'];
const BUCKET = {
  allUp: ['All models with a view say up', 'up'], mostUp: ['Most models lean up', 'up'], split: ['Models disagree', ''],
  mostDown: ['Most models lean down', 'dn'], allDown: ['All models with a view say down', 'dn'],
};
let D = null;
const st = JSON.parse(sessionStorage.getItem('tt.outlook') || '{}');
st.t ??= 'SPY';
const save = () => sessionStorage.setItem('tt.outlook', JSON.stringify(st));
const P = (x, d = 0) => (x == null ? '–' : `${(x * 100).toFixed(d)}%`);
const bp = (x) => (x == null ? '–' : `${x > 0 ? '+' : ''}${num(x / 100, 2)}%`);
const VIEW = (v) => (v > 0 ? '<span class="vw up">▲ Up</span>' : v < 0 ? '<span class="vw dn">▼ Down</span>' : '<span class="vw">No view</span>');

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

function dots(list) {
  if (!list?.length) return '';
  return `<div class="odots">${list.map(([d, v, r]) => {
    const ok = r == null ? null : (v > 0) === (r > 0);
    return `<i class="${ok == null ? '' : ok ? 'ok' : 'bad'}" title="${esc(dshort(d))}: said ${v > 0 ? 'up' : 'down'}, session ${r == null ? '?' : (r > 0 ? '+' : '') + (r * 100).toFixed(2) + '%'}">${v > 0 ? '▲' : '▼'}</i>`;
  }).join('')}</div>`;
}

function modelCard(m, x, base) {
  if (!x) return '';
  const s = x.stats;
  const rec = !s && m.id === 'news' ? 'The free news database only reaches back 3 months, so this model builds its track record day by day from now on.' : s ? `When it had a view (${P(s.coverage)} of ${num(s.days, 0)} test days since ${esc(String(s.from).slice(0, 4))}): right <b>${P(s.hit, 1)}</b> vs ${P(s.expected, 1)} expected ${luck(s)}` : 'Not enough history yet.';
  return `<section class="card mcard">
    <div class="mc-h"><div><b class="mc-n">${esc(m.name)}</b> <span class="dim small">${esc(m.style)}</span></div>${VIEW(x.view)}</div>
    ${meter(x.op)}
    <div class="mc-p">Chance of an up session ${help('The opinion turned into a chance using only past days: how often sessions actually went up when this model said what it says today. If its logic has not worked, this stays at the usual up-rate.')}: ${x.p != null ? `<b>${P(x.p, 1)}</b> <span class="dim">(usual ${P(base, 1)})</span>` : x.op != null ? '<span class="dim">still learning: it needs about a year of its own history first</span>' : '–'}</div>
    <ul class="mc-w">${(x.why || []).map((w) => `<li>${esc(w)}</li>`).join('') || '<li class="dim">No data today</li>'}</ul>
    <div class="mc-r small">${rec}</div>
    ${dots(x.dots)}
    <details class="mc-f"><summary>How it thinks</summary><p>${esc(m.idea)}</p><pre class="fml">${(m.formula || []).map(esc).join('\n')}</pre><div class="dim small">Method: ${esc(m.method)} · Data: ${esc(m.data)}</div></details>
  </section>`;
}

function seats(D, T) {
  return `<div class="seats">${D.models.filter((m) => m.id !== 'quant').map((m) => {
    const x = T.models[m.id] || {};
    const c = x.op == null ? 'na' : x.view > 0 ? 'up' : x.view < 0 ? 'dn' : 'nv';
    return `<a class="seat ${c}" href="#m-${m.id}" title="${esc(m.name)}: ${x.op == null ? 'no data' : x.view > 0 ? 'up' : x.view < 0 ? 'down' : 'no view'}"><i>${x.view > 0 ? '▲' : x.view < 0 ? '▼' : '•'}</i><span>${esc(m.name)}</span></a>`;
  }).join('')}</div>`;
}

function rangeCard(T, label) {
  const r = T.range || {};
  if (r.range == null) return card('How big the session should be', '<div class="dim">Not enough data yet.</div>');
  const px = T.prevClose;
  const pos = Math.round((r.pctile ?? 0.5) * 100);
  return card(`How big the session should be ${help('The Range model: GARCH volatility + the VIX, scaled to the typical session. It does not say up or down, only how much movement to expect.')}`,
    `<div class="rg">
      <div><span class="dim small">Typical high-low range</span><b>${P(r.range, 2)}</b><span class="dim small">≈ $${num(px * r.range, 2)} on ${esc(label)} at $${num(px, 2)}</span></div>
      <div><span class="dim small">Typical open-to-close move</span><b>±${P(r.move, 2)}</b><span class="dim small">half of sessions move less</span></div>
      <div><span class="dim small">Chance of a 1%+ session</span><b>${P(r.bigDay)}</b><span class="dim small">from similar past forecasts</span></div>
    </div>
    <div class="rgbar"><div class="rgfill" style="left:${pos}%"></div><span>calm</span><span>normal</span><span>lively</span><span>wild</span></div>
    <div class="small dim" style="margin-top:8px">Busier than ${pos}% of past sessions → <b class="${r.word === 'wild' || r.word === 'lively' ? 'warm' : ''}">${esc(r.word || '')}</b>.
      ${r.event ? `A Fed, CPI or jobs event is scheduled: ranges on those days have been ${num(r.eventMult, 2)}× normal (already included).` : ''}
      VIX-implied daily move: ±${P(r.vixMove, 2)}${r.vix1dMove != null ? ` · 1-day VIX: ±${P(r.vix1dMove, 2)}` : ''}.
      Test: forecast vs actual range correlation ${num(r.corr, 2)}; the actual range was within 0.67× to 1.5× of the forecast on ${P(r.inside)} of sessions.</div>`);
}

function historyStrip(T) {
  const h = (T.history || []).slice(-40);
  if (!h.length) return '';
  const W = 600, H = 120, bw = W / h.length, mid = 60;
  let right = 0, total = 0;
  const cols = h.map(([d, u, dn, q, r, b], i) => {
    const net = u - dn, x = i * bw + bw * 0.15, w = bw * 0.7;
    const hh = Math.min(50, Math.abs(net) * 8);
    if (r != null && net !== 0) { total += 1; if ((net > 0) === (r > 0)) right += 1; }
    const dot = r == null ? '' : `<circle cx="${x + w / 2}" cy="${r > 0 ? 8 : H - 8}" r="3.2" fill="${r > 0 ? '#4cc38a' : '#f0616d'}"/>`;
    return `<g><title>${esc(dshort(d))}: ${u} up · ${dn} down${r != null ? ` · session ${(r * 100).toFixed(2)}%` : ' · not traded yet'}</title>
      <rect x="${x}" y="${net >= 0 ? mid - hh : mid}" width="${w}" height="${Math.max(1, hh)}" rx="2" fill="${net > 0 ? 'rgba(76,195,138,.55)' : net < 0 ? 'rgba(240,97,109,.55)' : 'rgba(255,255,255,.15)'}"/>${dot}</g>`;
  }).join('');
  return card(`Last ${h.length} sessions: what the models said and what happened ${help('Bars: models leaning up minus models leaning down the evening before. Dots: the session itself (green dot on top = SPY closed above its open, red dot at the bottom = below).')}`,
    `<svg class="svgc" viewBox="0 0 ${W} ${H}"><line x1="0" x2="${W}" y1="${mid}" y2="${mid}" class="axis"/>${cols}</svg>
    <div class="small dim">When more models leaned one way, the session went that way ${right} times out of ${total} in this window (${total ? Math.round((right / total) * 100) : 0}%).</div>`);
}

function crowdLine(c) {
  const parts = [];
  if (c?.kalshi?.p != null) parts.push(`Kalshi <b>${P(c.kalshi.p)}</b>`);
  if (c?.polymarket?.p != null) parts.push(`Polymarket <b>${P(c.polymarket.p)}</b>`);
  return parts.length ? parts.join(' · ') : '<span class="dim">no market open yet</span>';
}

function today_(el, D, T, t) {
  const v = T.votes || {}, b = BUCKET[v.bucket] || ['Not enough models yet', ''], hist = T.buckets?.[v.bucket];
  const q = T.models.quant || {};
  const c = (D.crowd || {})[t] || {};
  el.innerHTML = `
    <section class="card ol-hero">
      <div class="olh-a">
        <div class="dim small">The council for ${esc(t)} ${help('Nine models, each with its own logic, give an opinion on the next session the evening before. The tenth (Quant) weighs the others by how right they have been.')}</div>
        <div class="olh-big ${b[1]}">${esc(b[0])}</div>
        <div class="olh-cnt"><span class="up">${v.up ?? 0} up</span> · <span class="dn">${v.down ?? 0} down</span> · <span class="dim">${(v.have ?? 0) - (v.up ?? 0) - (v.down ?? 0)} no view</span></div>
        ${seats(D, T)}
      </div>
      <div class="olh-b">
        ${hist ? `<div class="olh-stat"><span class="dim small">Past days like this ${help('Every past test day was put in the same group by how many models agreed. This is what happened in the next session on those days.')}</span>
          <b>${t} session up ${P(hist.upRate)} of ${num(hist.n, 0)} days</b><span class="dim small">usual ${P(hist.base)} · average session ${bp((hist.avg || 0) * 1e4)} · ${P(hist.share, 1)} of days look like this</span></div>` : ''}
        <div class="olh-stat"><span class="dim small">Quant (weighs the others)</span><b>${P(q.p, 1)} chance of an up session</b><span class="dim small">usual ${P(T.base, 1)}</span></div>
        <div class="olh-stat"><span class="dim small">Betting markets</span><b>${crowdLine(c)}</b><span class="dim small">chance of closing above yesterday's close (not the open)</span></div>
      </div>
    </section>
    <div class="cols2e">${rangeCard(T, t)}${historyStrip(T)}</div>
    <div class="mgrid">${D.models.map((m) => `<div id="m-${m.id}">${modelCard(m, T.models[m.id], T.base)}</div>`).join('')}</div>
    <p class="small dim">Read this as weather, not a promise. Even the best published day-ahead signals are right 52 to 56% of the time; a model that claimed 70% would be fooling itself. The value is in the days when several independent ways of thinking agree, and in knowing how big the session should be.</p>`;
}

function record(el, D, T, t) {
  const L = D.live?.[t] || {};
  const rows = D.models.map((m, i) => {
    const x = T.models[m.id] || {}, s = x.stats || {}, lv = L.models?.[m.id];
    return `<tr><td><span class="sw" style="background:${COLORS[i]}"></span><a href="#/outlook/today/${t}">${esc(m.name)}</a><div class="dim small">${esc(m.style)}</div></td>
      <td class="r">${s.calls != null ? `${num(s.calls, 0)}<div class="dim small">${P(s.coverage)} of days</div>` : '–'}</td>
      <td class="r">${P(s.hitUp, 1)} <span class="dim small">(${s.nUp ?? 0})</span><div>${P(s.hitDown, 1)} <span class="dim small">(${s.nDown ?? 0})</span></div></td>
      <td class="r"><b>${P(s.hit, 1)}</b><div class="dim small">expected ${P(s.expected, 1)}</div></td><td>${luck(s)}</td>
      <td class="r">${s.skill != null ? signed(s.skill * 100, 2, '') : '–'}</td><td class="r">${s.edgeBp != null ? signed(s.edgeBp / 100, 3) : '–'}</td>
      <td class="r">${P(s.recentHit)} <span class="dim small">of ${s.recentN ?? 0}</span></td>
      <td class="r">${lv?.calls ? `${lv.hits}/${lv.calls}` : '<span class="dim">starts now</span>'}</td></tr>`;
  }).join('');
  const bk = ['allUp', 'mostUp', 'split', 'mostDown', 'allDown'].filter((k) => T.buckets?.[k]).map((k) => {
    const x = T.buckets[k];
    return `<tr><td class="${BUCKET[k][1]}">${esc(BUCKET[k][0])}</td><td class="r">${num(x.n, 0)}</td><td class="r">${P(x.share, 1)}</td><td class="r"><b>${P(x.upRate, 1)}</b></td><td class="r">${P(x.base, 1)}</td><td class="r">${signed((x.avg || 0) * 100, 3)}</td></tr>`;
  }).join('');
  // "if you had followed it" curves
  const base = T.models.band?.curve || [];
  const labels = base.map((p) => dshort(p[0]));
  const ser = D.models.map((m, i) => {
    const mp = Object.fromEntries((T.models[m.id]?.curve || []).map((p) => [p[0], p[1]]));
    return { name: m.name, color: COLORS[i], values: base.map((p) => mp[p[0]] ?? null) };
  });
  const al = Object.fromEntries((T.always || []).map((p) => [p[0], p[1]]));
  ser.push({ name: 'Always buy the open', color: 'rgba(255,255,255,.45)', dash: true, values: base.map((p) => al[p[0]] ?? null) });
  el.innerHTML = `
    ${card(`Each model's record on ${esc(t)} ${help('Test days only: each forecast was made with data available that evening, and the model was re-learned only from earlier days (walk-forward). "Expected" is what you would get by just knowing that sessions go up a bit more often than down.')}`,
      `<div class="scrollx"><table class="grid"><thead><tr><th>Model</th><th class="r">Calls</th><th class="r">Right: up calls<br>down calls</th><th class="r">Right overall</th><th>Luck test ${help('Could the hit rate be luck? Compares the hits with what the usual up-rate alone would give, given how many calls it made. Beats chance = less than ~2.5% likely to be luck.')}</th><th class="r">Brier skill ${help('How good its chances were vs always saying the usual up-rate, in percent. Above 0 = better.')}</th><th class="r">Avg per call ${help('Average session move in your favour if you had followed each call (long when up, short when down), before costs.')}</th><th class="r">Last 60</th><th class="r">Live ${help('Calls made on this site before the open, graded after the close. Starts counting from the launch day.')}</th></tr></thead><tbody>${rows}</tbody></table></div>`)}
    <div>
      ${card(`When the models agree ${help('Every test day grouped by how many models leaned the same way. If agreement means something, the top and bottom rows should be further from the usual up-rate than the middle one.')}`,
        `<table class="grid"><thead><tr><th>Agreement</th><th class="r">Days</th><th class="r">Share</th><th class="r">Session up</th><th class="r">Usual</th><th class="r">Avg session</th></tr></thead><tbody>${bk}</tbody></table>
        <p class="small dim">"All" needs at least 5 models with a view and none against. The current group is <b>${esc((BUCKET[T.votes?.bucket] || ['–'])[0])}</b>.</p>`)}
      ${card(`If you had followed each model ${help('Running total of session moves (open to close) in percent: + the session when the model said up, − when it said down, nothing when it had no view. No costs, no compounding. The dashed line buys every open and sells every close.')}`,
        lineChart(labels, ser, { h: 230, fmt: (v) => v.toFixed(0) + '%', refLine: 0, showLast: false }))}
    </div>
    <p class="small dim">Test period ${esc(dshort(T.models.band?.stats?.from))} to ${esc(dshort(T.models.band?.stats?.to))}. Live record: ${num(L.days || 0, 0)} graded sessions so far.</p>`;
}

function how(el, D) {
  const ri = D.rangeInfo || {};
  el.innerHTML = `
    <div class="cols2e">
    ${card('How the testing works', `<ol class="how">
      <li><b>Only the next session counts.</b> Every model forecasts the session from the open to the close, made the evening before (and refreshed before the open). It never "describes" today: the Today page vibe does that.</li>
      <li><b>No peeking.</b> For each of ~2,500 past days, the models only see data up to that evening, and anything they learn (weights, calibration) is re-learned from earlier days only. This is called a walk-forward test.</li>
      <li><b>Opinion vs chance.</b> The <i>opinion</i> is what the model's own logic says (scale −3 to +3; a view needs ±0.5). The <i>chance</i> is the opinion translated with history: how often the session went up when it said this. If a logic hasn't worked, its chance stays at the usual up-rate.</li>
      <li><b>Usual up-rate.</b> ${D.targets?.SPY ? `SPY sessions closed above their open ${P(D.targets.SPY.base)} of the time in the last 3 years` : 'Sessions close above the open a bit more often than not'}. Beating this, not 50%, is the real test.</li>
      <li><b>Luck test.</b> With a few hundred calls, 53% can be pure luck. Each model shows whether its record is unlikely to be luck.</li>
      <li><b>Agreement.</b> The nine models look at different things (prices, volume, fear, other markets, the calendar, the news, history, hidden states). When most of them agree, the Track record tab shows how those days went.</li>
      <li><b>Live record.</b> From launch, every forecast is frozen before the open and graded after the close.</li></ol>`)}
    ${card(`${esc(ri.name || 'Range')} <span class="dim small">${esc(ri.style || '')}</span>`, `<p>${esc(ri.idea || '')}</p><pre class="fml">${(ri.formula || []).map(esc).join('\n')}</pre><div class="dim small">Method: ${esc(ri.method || '')} · Data: ${esc(ri.data || '')}</div>`)}
    </div>
    <div class="mgrid">${D.models.map((m, i) => card(`<span class="sw" style="background:${COLORS[i]}"></span>${esc(m.name)} <span class="dim small">${esc(m.style)}</span>`,
      `<p>${esc(m.idea)}</p><pre class="fml">${(m.formula || []).map(esc).join('\n')}</pre><div class="dim small">Method: ${esc(m.method)}<br>Data: ${esc(m.data)}</div>`)).join('')}</div>`;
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

export async function outlookPage(el, tab = 'today', t = '') {
  try { D = await lazy('outlook', 'outlook.json'); } catch { D = null; }
  if (!D?.targets) { el.innerHTML = '<h2>Session outlook</h2><div class="card"><p class="dim">The models fill in after the next daily robot run.</p></div>'; return; }
  if (!TABS.some(([k]) => k === tab)) tab = 'today';
  if (t && D.targets[t]) { st.t = t; save(); }
  if (!D.targets[st.t]) st.t = Object.keys(D.targets)[0];
  const T = D.targets[st.t];
  el.innerHTML = `<h2>Session outlook</h2>
    <p class="lede">What ten models that think differently expect for the <b>next New York session</b> (open to close): <b>${esc(dshort(D.session))}</b>, opening ${bothWall(D.session, '09:30')}. They look forward, not at today's mood. Built ${esc(dshort(String(D.generated).slice(0, 10)))} from closes up to ${esc(dshort(D.lastBar))}.</p>
    <div class="row" style="gap:12px;align-items:center;margin-bottom:6px">${seg('olt', Object.keys(D.targets).map((k) => [k, k === 'SPY' ? 'SPY (S&amp;P 500)' : 'QQQ (Nasdaq 100)']), st.t)}</div>
    ${tabs(TABS, tab, '#/outlook')}<div id="olb"></div>`;
  const body = el.querySelector('#olb');
  const draw = () => {
    const TT = D.targets[st.t];
    if (tab === 'today') today_(body, D, TT, st.t);
    else if (tab === 'record') record(body, D, TT, st.t);
    else if (tab === 'how') how(body, D);
    else crowd(body, D, st.t);
  };
  onSeg(el, (name, v) => { if (name === 'olt') { st.t = v; save(); draw(); } });
  void T;
  draw();
}

// compact line for the Today page
export async function outlookStrip() {
  let d; try { d = await lazy('outlook', 'outlook.json'); } catch { return null; }
  const T = d?.targets?.SPY; if (!T) return null;
  const v = T.votes || {}, b = BUCKET[v.bucket] || ['–', ''], r = T.range || {}, k = d.crowd?.SPY?.kalshi;
  return `<a class="olstrip" href="#/outlook">
    <span><span class="dim small">Next session · ${esc(dshort(d.session))}</span><b class="${b[1]}">${esc(b[0])}</b><span class="small"><span class="up">${v.up} up</span> · <span class="dn">${v.down} down</span> · ${v.have - v.up - v.down} no view</span></span>
    <span><span class="dim small">Quant</span><b>${P(T.models.quant?.p)}</b><span class="dim small">usual ${P(T.base)}</span></span>
    <span><span class="dim small">Expected session</span><b>${esc(r.word || '–')}</b><span class="dim small">range ${P(r.range, 1)}</span></span>
    ${k?.p != null ? `<span><span class="dim small">Kalshi</span><b>${P(k.p)}</b><span class="dim small">close above yesterday</span></span>` : ''}
  </a>`;
}

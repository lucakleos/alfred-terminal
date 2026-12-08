// All the pages of the terminal.
import { both, bothWall, day, wall, NY } from './time.js';
import { S, allAlerts, bars, company as loadCompany, lazy, px, seen, settings, volPace } from './store.js';
import * as CO from './company.js';
import { comingUpCard, companyTimeline, latestRows } from './timeline.js';
import { worldStrip } from './world.js';
import { outlookStrip } from './outlook.js';
import { pulse } from './pchart.js';
import { bars as barSpark, big, entity, esc, help, meter, niceName, num, pct, person, rvolCell, sevDot, spark, table, tabs, tk, trendBar } from './ui.js';

let liveHook = null;
export const onLive = () => liveHook && liveHook();
const card = (title, body, extra = '') => `<section class="card ${extra}"><h3>${title}</h3>${body}</section>`;
const ITEM = { '1.01': 'Material agreement', '1.02': 'Agreement ended', '2.01': 'Acquisition/disposal', '2.02': 'Earnings results',
  '2.05': 'Restructuring', '2.06': 'Impairment', '4.02': 'Restatement warning', '5.02': 'Leadership change', '5.03': 'Bylaws change',
  '5.07': 'Shareholder vote', '7.01': 'Reg FD disclosure', '8.01': 'Other event', '9.01': 'Exhibits' };
const items = (s) => (s || '').split(',').filter((x) => x && x !== '9.01').map((x) => ITEM[x] || x).join(', ');

// ---------------------------------------------------------------- alerts
export function alertItem(a, read = seen()) {
  return `<div class="al ${a.sev} ${read[a.id] ? '' : 'unread'}" data-id="${esc(a.id)}">
    <div class="al-top">${sevDot(a.sev)} ${a.t ? tk(a.t) : '<span class="dim">MKT</span>'} <span class="kind">${esc(a.kind)}</span> <span class="when">${both(a.ts)}</span></div>
    <div class="al-title">${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.title)} ↗</a>` : esc(a.title)}</div>
    ${a.detail ? `<div class="al-detail">${esc(a.detail)}</div>` : ''}</div>`;
}

// ---------------------------------------------------------------- home / market
export async function home(el) {
  const ov = S.overview, v = ov.vibe || {};
  const opp = ov.opportunities.slice(0, 15);
  const macro = await lazy('macro', 'macro.json').catch(() => ({ events: [] }));
  const news = await lazy('news', 'news.json').catch(() => ({ market: [], watchlist: [] }));
  const upcoming = (macro.events || []).slice(0, 8);
  const coming = await comingUpCard().catch(() => null);
  const latest = await latestRows(6).catch(() => null);
  const wstrip = await worldStrip().catch(() => null);
  const ostrip = await outlookStrip().catch(() => null);
  const earn = ov.tickers.filter((f) => f.earnings && !f.earnings.est && f.earnings.days <= 14).sort((a, b) => a.earnings.days - b.earnings.days);
  const vibeCls = /on/i.test(v.label) ? 'up' : /off/i.test(v.label) ? 'dn' : 'neu';
  el.innerHTML = `
  <div class="vibe ${vibeCls}"><div><div class="dim small">Session vibe ${help('Blend of: how many watchlist stocks are up, how many are above their 50-day average, the S&P 500 trend, news tone and the VIX. A starting point for the day, not a prediction.')}</div>
    <div class="big">${esc(v.label || '–')} <span class="small">(${v.score ?? ''})</span></div></div>
    <div class="vstats">
      <div><span class="dim">Up today</span><b>${v.upPct ?? '–'}%</b></div>
      <div><span class="dim">Above 50-day avg</span><b>${v.above50Pct ?? '–'}%</b></div>
      <div><span class="dim">Avg trend</span><b>${v.avgTrend ?? '–'}</b></div>
      <div><span class="dim">News tone</span><b class="${(v.newsTone || 0) > 0 ? 'up' : (v.newsTone || 0) < 0 ? 'dn' : ''}">${v.newsTone ?? '–'}</b></div>
      <div><span class="dim">Unusual volume</span><b>${(v.unusualVolume || []).map((t) => tk(t)).join(' ') || '–'}</b></div>
      <div><span class="dim">Events today</span><b>${(v.eventsToday || []).map((e) => esc(e.name)).join(', ') || 'none'}</b></div>
    </div></div>
  ${card(`Market pulse ${help('The latest session of the three index funds in 5-minute steps (New York time). Dashed purple line: VWAP, the average price paid today weighted by volume; many intraday traders treat it as fair value, so price above it means buyers are in control. Dotted lines: yesterday\'s high (green), low (red) and close (grey). Breaking yesterday\'s high or low is a common intraday trigger. Bars come from the robots every hour during the session, or live when the price feed is on.')}`,
    '<div class="pulse3"><div id="pl-SPY"></div><div id="pl-QQQ"></div><div id="pl-IWM"></div></div>', 'tight')}
  <div class="groups">${(v.groups || []).map((g) => `<a href="#/heat" class="gtile ${g.chg > 0 ? 'up' : 'dn'}"><span>${esc(g.label)}</span><b>${pct(g.chg)}</b><span class="dim small">trend ${g.trend}</span></a>`).join('')}</div>
  <div class="cols2" style="align-items:start">
    <div>${card(`Opportunity board ${help('Ranked by how much is happening (trend strength, volume, gaps, catalysts, insider buys, news). It tells you where to look; you pick entries from the candles.')}`,
    table([{ h: 'Tkr', f: (o) => tk(o.t) }, { h: 'Att', r: 1, f: (o) => `<span class="att a${Math.min(4, Math.floor(o.attention / 20))}">${o.attention}</span>` },
      { h: 'Bias', f: (o) => `<span class="${/ull/.test(o.bias) ? 'up' : /ear/.test(o.bias) ? 'dn' : 'dim'}">${esc(o.bias)}</span>` },
      { h: 'Why', f: (o) => `<span class="small">${esc((o.reasons || []).join(' · '))}</span>` }], opp, { cls: 'show-8' }))}
    ${latest != null ? card(`What happened (last 3 days, important only) <a href="#/news" class="small" style="float:right;text-transform:none;letter-spacing:0">All news &amp; events →</a>`, latest || '<div class="dim">Nothing important in the last 3 days.</div>')
      : card('Watchlist news', (news.watchlist || []).slice(0, 12).map((n) => newsRow(n, true)).join('') || '<div class="dim">No news yet</div>')}</div>
    <div>
    ${coming != null ? card(`Coming up <a href="#/calendar" class="small" style="float:right;text-transform:none;letter-spacing:0">Calendar →</a>`, coming || '<div class="dim">Nothing scheduled.</div>', 'tight')
      : card('Coming up (economy)', upcoming.length ? upcoming.map((e) => `<div class="row upc"><span class="${e.kind === 'fomc' ? 'hot' : ''}">${esc(e.name)}</span>${bothWall(e.date, e.nyTime)}</div>`).join('') : '<div class="dim">No data yet</div>', 'tight')}
    ${ostrip ? card(`Session outlook <a href="#/outlook" class="small" style="float:right;text-transform:none;letter-spacing:0">All 17 models →</a>`, ostrip, 'tight') : ''}
    ${wstrip ? card(`World &amp; AI <span style="float:right;text-transform:none;letter-spacing:0" class="small"><a href="#/world">World →</a> · <a href="#/ai">AI &amp; Tech →</a></span>`, wstrip, 'tight') : ''}
    ${card('Earnings (next 14 days)', earn.length ? earn.map((f) => `<div class="row">${tk(f.t)} <span>${day(f.earnings.date)} · ${{ bmo: 'before open', amc: 'after close' }[f.earnings.hour] || 'time tbc'}</span><span class="dim">in ${f.earnings.days}d</span></div>`).join('') : '<div class="dim">None in your watchlist</div>', 'tight')}
    ${card('Market news', (news.market || []).slice(0, 5).map(newsRow).join('') || '<div class="dim">No news yet</div>', 'tight')}
    </div>
  </div>
  ${await reportTeaser()}`;
  for (const [t, l] of [['SPY', 'S&P 500 (SPY)'], ['QQQ', 'Nasdaq 100 (QQQ)'], ['IWM', 'Small caps (IWM)']]) pulse(el.querySelector('#pl-' + t), t, l).catch(() => {});
  liveHook = null;
}

// plain-English summary of a source's problems (no raw error pages)
function errSummary(errors) {
  const e = Object.entries(errors || {}); if (!e.length) return '<span class="up">no problems</span>';
  const why = (m) => /skipped|failed too often|gave up|429|403|blocked/i.test(m) ? 'source refused or rate-limited us' : /not a stock/i.test(m) ? 'not available from the free feeds' : /timed? ?out/i.test(m) ? 'timed out' : 'could not be read';
  const groups = {}; for (const [k, m] of e) { const w = why(String(m)); (groups[w] = groups[w] || []).push(k.replace(/^y_/, '').replace(/_lobby$/, '')); }
  return Object.entries(groups).map(([w, ks]) => `<span title="${esc(ks.join(', '))}">${ks.length} item${ks.length > 1 ? 's' : ''}: ${w} (${esc(ks.slice(0, 5).join(', '))}${ks.length > 5 ? '…' : ''})</span>`).join('<br>');
}

function newsRow(n, withT) {
  const s = n.sent || 0;
  return `<div class="news"><span class="sent ${s > 0.2 ? 'up' : s < -0.2 ? 'dn' : 'dim'}" title="tone ${s}">${s > 0.2 ? '▲' : s < -0.2 ? '▼' : '■'}</span>
    <div class="nh">${withT && n.t ? tk(n.t) + ' ' : ''}<a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.headline)}</a></div>
    <span class="dim small meta">${esc(n.source || '')} · ${both(n.ts)}</span></div>`;
}

async function reportTeaser() {
  try {
    if (!(await reportIndex()).length) throw 0;   // no report written yet: don't ask for a file that isn't there
    const r = await fetch('data/report/latest.md?v=' + Date.now());
    if (!r.ok) throw 0;
    const md = await r.text();
    return card(`Latest daily report <a class="small" href="#/report">all reports ›</a>`, `<div class="md">${markdown(md.split('\n').slice(0, 25).join('\n'))}</div>`);
  } catch { return card('Latest daily report', '<div class="dim">No report archived yet. Daily reports are written in the Claude app; each one is saved here once it is done.</div>'); }
}

export async function heat(el) {
  liveHook = () => heat(el);
  const ov = S.overview;
  el.innerHTML = `<h2>Heatmap</h2><p class="lede">Today's move for each stock in your watchlist, grouped by theme. It updates live when the price feed is on.</p>` +
    Object.entries(ov.groups).map(([g, label]) => `<div class="heatg"><div class="dim small">${esc(label)}</div><div class="heatrow">${
      ov.tickers.filter((f) => f.group === g).map((f) => {
        const c = px(f.t).chg ?? 0; const a = Math.min(Math.abs(c) / 4, 1);
        return `<a href="#/c/${encodeURIComponent(f.t)}" class="ht" style="background:${c >= 0 ? `rgba(46,160,105,${0.18 + a * 0.62})` : `rgba(210,64,78,${0.18 + a * 0.62})`}"><b>${f.t}</b><span>${c >= 0 ? '+' : ''}${c.toFixed(2)}%</span><span class="small">${rvolCell(volPace(f.t) ?? f.rvol)}</span></a>`;
      }).join('')}</div></div>`).join('');
}

// ---------------------------------------------------------------- company
const CTABS = [['overview', 'Overview'], ['fin', 'Financials'], ['volume', 'Volume'], ['insiders', 'Insiders'], ['politics', 'Politics'],
  ['people', 'People'], ['network', 'Connections'], ['news', 'News'], ['filings', 'Filings'], ['checks', 'Checks']];

export async function company(el, t, tab) {
  liveHook = null;
  const c = await loadCompany(t);
  const f = c.factors;
  const checks = c.checks || [];
  const header = () => {
    const p = px(t);
    return `<div class="chead"><div><span class="ctk">${esc(t)}</span> <span class="cname">${esc(c.profile?.name || c.name)}</span>
      <span class="dim small">${esc(S.overview.groups[c.group] || '')} · ${esc(c.profile?.industry || c.profile?.sicDescription || '')} · mkt cap ${big((c.profile?.mcap || 0) * 1e6, '$')}</span></div>
      <div class="cpx"><span class="${p.live ? 'live' : ''}">${num(p.p)}</span> ${pct(p.chg)} <span class="dim small">${p.live ? 'live ' + both(p.ts, { secs: true }) : 'close ' + day(f.date)}</span></div></div>`;
  };
  el.innerHTML = `<div id="chead">${header()}</div>${tabs(CTABS.map(([k, l]) => [k, k === 'checks' && checks.length ? `${l} (${checks.length})` : l]), tab, `#/c/${encodeURIComponent(t)}`)}<div id="ctab"></div>`;
  const body = el.querySelector('#ctab');
  liveHook = () => { const h = el.querySelector('#chead'); if (h) h.innerHTML = header(); };
  await ({ overview: CO.cOverview, people: cPeople, network: cNetwork, fin: CO.cFin, filings: cFilings, insiders: CO.cInsiders, news: cNews,
    volume: CO.cVolume, politics: (b, cc, ff) => CO.cPolitics(b, cc, ff, cPolitics), checks: cChecks })[tab]?.(body, c, f);
}

export function factorTiles(f) {
  const tile = (label, value, tip, extra = '') => `<div class="ft ${extra}" title="${esc(tip)}"><span class="dim">${label}</span><b>${value}</b></div>`;
  const e = f.earnings;
  const ins = f.insider || {};
  const rng = f.hi52 && f.lo52 ? ((f.last - f.lo52) / (f.hi52 - f.lo52)) * 100 : null;
  return `<div class="ftiles">
    ${tile('Trend', `${trendBar(f.trend, f.trendLabel)} ${esc(f.trendLabel || '')} (${f.trend ?? '–'})`, 'Price vs 20/50/200-day averages, their direction and strength vs S&P 500', 'wide')}
    ${tile('Attention', `${f.attention ?? '–'} ${meter(f.attention)}`, 'How much is going on today (0-100)')}
    ${tile('Bias', `<span class="${/ull/.test(f.bias) ? 'up' : /ear/.test(f.bias) ? 'dn' : ''}">${esc(f.bias || '–')}</span>`, 'Direction suggested by trend + news tone + insider buying')}
    ${tile('Volume vs normal', `${rvolCell(volPace(f.t) ?? f.rvol)}`, 'Last session volume / 20-day average (live: pace vs normal for this time of day)')}
    ${tile('Gap', pct(f.gap), 'Open vs previous close')}
    ${tile('ATR (daily range)', `${num(f.atr)} <span class="dim">(${num(f.atrPct, 1)}%)</span>`, 'Average true range over 14 days: a normal day move')}
    ${tile('RSI 14', `${num(f.rsi, 0)} ${meter(f.rsi, 100, f.rsi >= 70 ? 'hot' : f.rsi <= 30 ? 'cold' : '')}`, 'Above 70 overbought, below 30 oversold')}
    ${tile('vs 20 / 50 / 200 day', `${pct(f.vsSma20, 1)} ${pct(f.vsSma50, 1)} ${pct(f.vsSma200, 1)}`, 'Distance from moving averages', 'wide')}
    ${tile('52-week range', `${meter(rng)} <span class="small dim">${num(f.lo52)} – ${num(f.hi52)}</span>`, `${num(f.fromHi52, 1)}% from the high`, 'wide')}
    ${tile('5d / 20d / 60d', `${pct(f.ret5, 1)} ${pct(f.ret20, 1)} ${pct(f.ret60, 1)}`, 'Returns', 'wide')}
    ${tile('vs S&P (20d)', pct(f.rs20, 1), 'Relative strength: performance vs SPY over 20 days')}
    ${tile('Beta', `${num(f.beta)} <span class="small dim">last 6 months</span>`, 'How much it moves vs the S&P 500 (1 = same), measured on the last 120 daily moves. Key statistics shows Finnhub\'s longer-term beta, which can differ.')}
    ${tile('Volatility', `${num(f.vol20, 0)}%`, 'Annualised volatility, last 20 days')}
    ${tile('Insiders 90d', `<span class="${ins.net90 > 0 ? 'up' : ins.net90 < 0 ? 'dn' : ''}">${big(ins.net90, '$')}</span> <span class="small dim">${ins.buys90 || 0} buys · ${ins.sells90 || 0} sells${ins.cluster ? ' · CLUSTER' : ''}</span>`, 'Open-market buys minus sells by insiders (SEC Form 4)', 'wide')}
    ${tile('News 24h', `${f.news24h ?? 0} <span class="small dim">(${f.newsSpike ?? '–'}x usual) tone ${f.sent24h ?? '–'}</span>`, 'Stories in the last 24h vs the 7-day average; tone -1..+1')}
    ${tile('Earnings', e ? `${e.est ? '≈ ' : ''}${day(e.date)} <span class="small dim">in ${e.days}d · ${e.est ? 'estimated from past report dates' : { bmo: 'before open', amc: 'after close' }[e.hour] || 'time tbc'}</span>` : '<span class="dim">date not known yet</span>', 'Next earnings date', 'wide')}
  </div>
  ${(f.setups || []).length ? `<div class="setups">${f.setups.map((s) => `<span class="pill">${esc(s)}</span>`).join('')}</div>` : ''}
  ${(f.reasons || []).length ? `<div class="reasons"><span class="dim">Why it's on the radar:</span> ${f.reasons.map(esc).join(' · ')}</div>` : ''}`;
}

async function cOverview(body, c, f) {
  await lazy('graph', 'graph.json').catch(() => null);
  const rels = groupRels(c);
  const tAlerts = allAlerts().filter((a) => a.t === c.t).slice(0, 8);
  const recs = (c.recs || [])[0];
  body.innerHTML = `${factorTiles(f)}
    <div class="charthead"><div class="tabs mini" id="tf">${['1D', '5m', '15m'].map((x, i) => `<a data-tf="${x}" class="${i ? '' : 'on'}">${x === '1D' ? 'Daily' : x}</a>`).join('')}</div>
    <span class="dim small" id="chartnote">Daily candles · lines: 20 / 50 / 200-day averages</span></div>
    <div id="chart" class="chart"></div>
    <div class="cols3">
      ${card('Connections', rels || '<div class="dim">No mapped connections yet</div>', 'tight')}
      ${card('Recent alerts', tAlerts.map((a) => alertItem(a)).join('') || '<div class="dim">None</div>', 'tight')}
      ${card('Analysts', recs ? recBar(recs) : '<div class="dim">No data</div>', 'tight')}
    </div>`;
  const ch = await drawDaily(body.querySelector('#chart'), c.t);
  body.querySelector('#tf').onclick = async (e) => {
    const a = e.target.closest('a'); if (!a) return;
    body.querySelectorAll('#tf a').forEach((x) => x.classList.toggle('on', x === a));
    ch?.remove?.();
    if (a.dataset.tf === '1D') { await drawDaily(body.querySelector('#chart'), c.t); body.querySelector('#chartnote').textContent = 'Daily candles · lines: 20 / 50 / 200-day averages'; }
    else await drawIntraday(body.querySelector('#chart'), c.t, a.dataset.tf, body.querySelector('#chartnote'));
  };
}

export function recBar(r) {
  const tot = r.strongBuy + r.buy + r.hold + r.sell + r.strongSell || 1;
  const seg = (n, cls, l) => n ? `<span class="${cls}" style="width:${(n / tot) * 100}%" title="${l}: ${n}">${n}</span>` : '';
  return `<div class="recbar">${seg(r.strongBuy, 'sb', 'Strong buy')}${seg(r.buy, 'b', 'Buy')}${seg(r.hold, 'h', 'Hold')}${seg(r.sell, 's', 'Sell')}${seg(r.strongSell, 'ss', 'Strong sell')}</div>
    <div class="dim small">${day(r.period)} · strong buy / buy / hold / sell / strong sell</div>`;
}

export function groupRels(c) {
  const name = (id) => { const n = S.graph?.nodes?.find((x) => x.id === id); return n ? n.label : id; };
  const out = { 'Suppliers': [], 'Customers': [], 'Partners': [], 'Investors / owns': [], 'Competitors & peers': [], 'Regulators': [] };
  for (const e of c.relationships || []) {
    const other = e.from === c.t ? e.to : e.from;
    const link = entity(other, name(other)) + `<span class="dim small"> ${esc(e.what || '')}${e.verified ? '' : ' <i title="not yet verified">(unverified)</i>'}</span>`;
    if (e.type === 'supplier') (e.to === c.t ? out.Suppliers : out.Customers).push(link);
    else if (e.type === 'customer') (e.to === c.t ? out.Customers : out.Suppliers).push(link);
    else if (e.type === 'investor') out['Investors / owns'].push((e.from === c.t ? 'owns/invests in ' : 'investor: ') + link);
    else if (e.type === 'partner') out.Partners.push(link);
    else if (e.type === 'regulator') out.Regulators.push(link);
    else out['Competitors & peers'].push(link);
  }
  return Object.entries(out).filter(([, v]) => v.length).map(([k, v]) => `<div class="relg"><div class="dim small">${k}</div>${v.map((x) => `<div>${x}</div>`).join('')}</div>`).join('');
}

const chartOpts = (el) => ({
  width: el.clientWidth, height: el.clientHeight || 340,
  layout: { background: { color: '#0b0c0d' }, textColor: '#8a8f98', fontFamily: 'Inter, -apple-system, sans-serif' },
  grid: { vertLines: { color: 'rgba(255,255,255,.04)' }, horzLines: { color: 'rgba(255,255,255,.04)' } },
  rightPriceScale: { borderColor: 'rgba(255,255,255,.08)' }, timeScale: { borderColor: 'rgba(255,255,255,.08)' }, crosshair: { mode: 0 },
});

async function drawDaily(el, t) {
  el.innerHTML = '';
  const LC = window.LightweightCharts;
  if (!LC) { el.innerHTML = '<div class="dim pad">Chart library missing</div>'; return; }
  const b = await bars(t);
  const chart = LC.createChart(el, chartOpts(el));
  const cs = chart.addCandlestickSeries({ upColor: '#4cc38a', downColor: '#f0616d', borderVisible: false, wickUpColor: '#4cc38a', wickDownColor: '#f0616d' });
  cs.setData(b.map((x) => ({ time: x[0], open: x[1], high: x[2], low: x[3], close: x[4] })));
  const vs = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'v' });
  chart.priceScale('v').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  vs.setData(b.map((x) => ({ time: x[0], value: x[5], color: x[4] >= x[1] ? 'rgba(76,195,138,.28)' : 'rgba(240,97,109,.28)' })));
  for (const [n, col] of [[20, '#f3d38a'], [50, '#8b93ff'], [200, '#e6e7ea']]) {
    const s = chart.addLineSeries({ color: col, lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
    const d = [];
    for (let i = n - 1; i < b.length; i++) { let sum = 0; for (let k = i - n + 1; k <= i; k++) sum += b[k][4]; d.push({ time: b[i][0], value: sum / n }); }
    s.setData(d);
  }
  chart.timeScale().setVisibleLogicalRange({ from: b.length - 130, to: b.length + 3 });
  new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth })).observe(el);
  return chart;
}

// Intraday candles: Alpaca free IEX bars when a key is saved, otherwise built from the live feed.
async function drawIntraday(el, t, tf, note) {
  el.innerHTML = '';
  const LC = window.LightweightCharts;
  const key = settings.get('alpacaKey'), sec = settings.get('alpacaSecret');
  let rows = [], src = '';
  if (key && sec) {
    try {
      const start = new Date(Date.now() - 5 * 86400000).toISOString();
      const r = await fetch(`https://data.alpaca.markets/v2/stocks/${encodeURIComponent(t)}/bars?timeframe=${tf === '5m' ? '5Min' : '15Min'}&start=${start}&limit=10000&feed=iex`,
        { headers: { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': sec } });
      const jj = await r.json();
      rows = (jj.bars || []).map((x) => ({ time: Math.floor(new Date(x.t) / 1000), open: x.o, high: x.h, low: x.l, close: x.c, v: x.v }));
      src = 'Alpaca IEX (volume = IEX exchange only, so lower than total; shape is what matters)';
    } catch (e) { src = 'Alpaca request failed (' + e.message + ')'; }
  }
  if (!rows.length) {
    const r = S.live[t];
    const step = tf === '5m' ? 5 : 15;
    const agg = {};
    for (const [m, v, o, c, hi, lo] of r?.mins || []) {
      const k = Math.floor(m / step) * step * 60;
      const a = agg[k] || (agg[k] = { time: k, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c, v: 0 });
      a.high = Math.max(a.high, o, c, hi ?? c); a.low = Math.min(a.low, o, c, lo ?? c); a.close = c; a.v += v;
    }
    rows = Object.values(agg);
    src = src || 'Built from the live feed since this page opened (add an Alpaca key in Settings for full history)';
  }
  note.textContent = `${tf} candles · New York time · ${src}`;
  if (!rows.length) { el.innerHTML = '<div class="dim pad">No intraday data yet.</div>'; return; }
  const chart = LC.createChart(el, { ...chartOpts(el), localization: { timeFormatter: (s) => { const w = wall(new Date(s * 1000), NY); return `${w.d}/${w.m} ${String(w.h).padStart(2, '0')}:${String(w.mi).padStart(2, '0')} NY`; } },
    timeScale: { borderColor: 'rgba(255,255,255,.08)', timeVisible: true, tickMarkFormatter: (s) => { const w = wall(new Date(s * 1000), NY); return `${String(w.h).padStart(2, '0')}:${String(w.mi).padStart(2, '0')}`; } } });
  const cs = chart.addCandlestickSeries({ upColor: '#4cc38a', downColor: '#f0616d', borderVisible: false, wickUpColor: '#4cc38a', wickDownColor: '#f0616d' });
  cs.setData(rows);
  const vs = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'v' });
  chart.priceScale('v').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  vs.setData(rows.map((x) => ({ time: x.time, value: x.v, color: x.close >= x.open ? 'rgba(76,195,138,.28)' : 'rgba(240,97,109,.28)' })));
  // VWAP of the latest session
  const lastDay = wall(new Date(rows[rows.length - 1].time * 1000), NY).ymd;
  let pv = 0, vv = 0; const vw = [];
  for (const x of rows) { if (wall(new Date(x.time * 1000), NY).ymd !== lastDay) continue; pv += ((x.high + x.low + x.close) / 3) * x.v; vv += x.v; if (vv) vw.push({ time: x.time, value: pv / vv }); }
  chart.addLineSeries({ color: '#f3d38a', lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(vw);
  const f = S.byT[t];
  if (f?.high) { cs.createPriceLine({ price: f.high, color: '#8b93ff', lineStyle: 2, title: 'prev high' }); cs.createPriceLine({ price: f.low, color: '#8b93ff', lineStyle: 2, title: 'prev low' }); }
  chart.timeScale().fitContent();
  new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth })).observe(el);
}

// other companies where a person filed as an insider in the last 4 months (whole market): your 41 open here, the rest open SEC's insider list
export function elsewhereChips(list, n = 6) {
  if (!list?.length) return '';
  const mine = (t) => !!S.byT[t];
  const chip = ([t, name, last, cik]) => (mine(t) ? tk(t)
    : `<a class="tkc o" href="https://www.sec.gov/cgi-bin/own-disp?action=getissuer&CIK=${esc(cik || '')}" target="_blank" rel="noopener" title="${esc(name)}: last insider filing ${esc(day(last))}. Opens SEC's list of insider trades for this company.">${esc(t)}</a>`);
  return `<span class="tkcs">${list.slice(0, n).map(chip).join('')}${list.length > n ? `<span class="dim small">+${list.length - n}</span>` : ''}</span>`;
}

async function cPeople(body, c) {
  const pidx = await lazy('people', 'people.json');
  const others = (cik) => [(pidx[cik]?.roles || []).filter((r) => r.t !== c.t).map((r) => tk(r.t)).join(' '), elsewhereChips(pidx[cik]?.elsewhere, 5)].filter(Boolean).join(' ');
  const cut = new Date(Date.now() - 460 * 86400000).toISOString().slice(0, 10);
  const cur = c.people.filter((p) => p.last >= cut && (p.director || p.officer));
  const past = c.people.filter((p) => !(p.last >= cut && (p.director || p.officer)));
  const cols = [{ h: 'Name', f: (p) => person(p.cik, p.name) }, { h: 'Role', f: (p) => esc(p.title || (p.director ? 'Director' : p.tenPct ? '10% owner' : '')) },
    { h: '', f: (p) => `${p.officer ? '<span class="pill">Officer</span>' : ''}${p.director ? '<span class="pill">Board</span>' : ''}${p.tenPct ? '<span class="pill">10%+</span>' : ''}` },
    { h: 'First / last SEC filing', f: (p) => `${day(p.first)} – ${day(p.last)}` }, { h: 'Also insider at', f: (p) => others(p.cik) || '<span class="dim small">nowhere else (4 months of filings)</span>' }];
  body.innerHTML = `<p class="dim small">Built automatically from SEC insider filings (Forms 3/4/5), so it updates by itself when someone joins or leaves. ${help('A new name appears after their first Form 3. If someone stops filing for 15 months they move to "past" and a check is raised.')}</p>
    ${card(`Current directors & officers (${cur.length})`, table(cols, cur))}
    ${past.length ? card(`Past / other filers (${past.length})`, table(cols, past)) : ''}`;
}

async function cNetwork(body, c) {
  body.innerHTML = `<p class="dim small">Click a box or dot to open it. Light indigo boxes = your watchlist, grey = other companies, dots = people, purple = government. Dashed line = not yet verified. Scroll to zoom, drag to move.</p><div id="net" class="net"></div><div id="netside"></div>`;
  const g = await lazy('graph', 'graph.json');
  const ids = new Set([c.t]);
  const firstHop = g.edges.filter((e) => e.from === c.t || e.to === c.t);
  firstHop.forEach((e) => { ids.add(e.from); ids.add(e.to); });
  // second hop through suppliers/partners (shows shared suppliers and their other customers)
  g.edges.filter((e) => e.type !== 'person' && e.type !== 'peer' && (ids.has(e.from) || ids.has(e.to)) && [...ids].some((i) => i !== c.t && (e.from === i || e.to === i)))
    .forEach((e) => { ids.add(e.from); ids.add(e.to); });
  drawGraph(body.querySelector('#net'), g, (n) => ids.has(n.id), c.t);
  const shared = (g.shared || []).filter((s) => s.companies.includes(c.t) || s.id === c.t);
  body.querySelector('#netside').innerHTML = card('Shared links with your other stocks', shared.map((s) => `<div class="row">${entity(s.id, s.name)} <span class="dim small">${esc(s.kind)}</span> ${s.companies.map((x) => tk(x)).join(' ')}</div>`).join('') || '<div class="dim">None found yet</div>');
}

const KCOL = { company: '#2a2c33', private: '#22242a', government: '#3a3566', person: '#8b93ff' };
const ECOL = { supplier: '#4cc38a', customer: '#4cc38a', partner: '#f3d38a', investor: '#8b93ff', competitor: '#f0616d', regulator: '#c7b8ff', peer: '#3a3d45', person: '#5e6ad2' };

function drawGraph(el, g, keep, focus, edgeFilter = () => true) {
  if (!window.vis) { el.innerHTML = '<div class="dim pad">Graph library missing</div>'; return; }
  const nodes = g.nodes.filter(keep).map((n) => ({
    id: n.id, label: n.kind === 'person' ? niceName(n.label).split(' ').slice(0, 3).join(' ') : n.label, title: `${n.name}${n.kind === 'person' ? ' (person)' : ''}`,
    shape: n.kind === 'person' ? 'dot' : 'box', size: n.kind === 'person' ? 8 : 12,
    color: { background: n.watch ? (n.id === focus ? '#ffffff' : '#8b93ff') : KCOL[n.kind] || '#2a2c33', border: n.id === focus ? '#8b93ff' : '#0000', highlight: { background: '#c4c8ff', border: '#fff' } },
    shapeProperties: { borderRadius: 6 }, margin: 7,
    font: { color: n.kind === 'person' ? '#c4c8ff' : n.watch ? '#08090a' : '#d0d6e0', face: 'Inter, sans-serif', size: n.kind === 'person' ? 13 : 15 },
  }));
  const ids = new Set(nodes.map((n) => n.id));
  const edges = g.edges.filter((e) => ids.has(e.from) && ids.has(e.to) && edgeFilter(e)).map((e) => ({
    from: e.from, to: e.to, arrows: ['supplier', 'investor', 'customer', 'regulator'].includes(e.type) ? 'to' : '',
    color: { color: ECOL[e.type] || '#555', opacity: 0.8 }, dashes: !e.verified && !['person', 'peer'].includes(e.type),
    title: `${e.type}: ${e.what || ''}${e.verified ? ` (verified ${e.verified})` : e.confidence === 'sec' || e.confidence === 'auto' ? '' : ' (unverified)'}`,
    width: e.type === 'peer' ? 0.5 : 1.3,
  }));
  const net = new window.vis.Network(el, { nodes, edges }, {
    physics: { solver: 'forceAtlas2Based', stabilization: { iterations: 200 }, forceAtlas2Based: { gravitationalConstant: -60, springLength: 90 } },
    interaction: { hover: true, tooltipDelay: 100 }, edges: { smooth: false },
  });
  // the whole graph is often too spread out to read: zoom in to a readable size around the focus company
  net.once('stabilizationIterationsDone', () => {
    net.fit({ animation: false });
    if (net.getScale() < 0.8) {
      const pos = focus && ids.has(focus) ? net.getPositions([focus])[focus] : undefined;
      net.moveTo({ position: pos, scale: 0.8, animation: { duration: 400 } });
    }
  });
  net.on('doubleClick', (p) => p.nodes[0] && go(p.nodes[0]));
  net.on('click', (p) => p.nodes[0] && go(p.nodes[0]));
  return net;
}

function go(id) {
  if (S.byT[id]) location.hash = `#/c/${encodeURIComponent(id)}/network`;
  else if (id.startsWith('P:')) location.hash = `#/p/${id.slice(2)}`;
  else location.hash = `#/e/${encodeURIComponent(id)}`;
}

async function cFin(body, c) {
  const q = c.financials?.quarterly || [], a = c.financials?.annual || [];
  if (!q.length && !a.length) { body.innerHTML = '<div class="dim pad">No XBRL financial data from the SEC yet.</div>'; return; }
  const rows = [['revenue', 'Revenue'], ['grossProfit', 'Gross profit'], ['operatingIncome', 'Operating income'], ['netIncome', 'Net income'], ['eps', 'EPS (diluted)'],
    ['opCashFlow', 'Operating cash flow'], ['capex', 'Capital spending'], ['rnd', 'R&D'], ['cash', 'Cash'], ['assets', 'Total assets'], ['liabilities', 'Total liabilities'], ['equity', 'Equity'], ['longTermDebt', 'Long-term debt']];
  const tableFor = (list, label) => {
    const L = list.slice(-8);
    return card(label, `<div class="scrollx"><table class="grid fin"><thead><tr><th>Period ending</th>${L.map((x) => `<th class="r">${day(x.end)}</th>`).join('')}<th>Trend</th><th class="r" title="vs same period a year earlier">YoY</th></tr></thead><tbody>${
      rows.filter(([k]) => list.some((x) => x[k] != null)).map(([k, l]) => {
        const vals = L.map((x) => x[k]);
        const yoyBase = label.startsWith('Q') ? list[list.length - 5]?.[k] : list[list.length - 2]?.[k];
        const last = list[list.length - 1]?.[k];
        const yoy = yoyBase && last != null ? ((last - yoyBase) / Math.abs(yoyBase)) * 100 : null;
        return `<tr><td>${l}</td>${vals.map((v) => `<td class="r">${k === 'eps' ? num(v) : big(v)}</td>`).join('')}<td>${barSpark(vals)}</td><td class="r">${pct(yoy, 0)}</td></tr>`;
      }).join('')}</tbody></table></div>`);
  };
  const lastQ = q[q.length - 1] || {};
  const margins = lastQ.revenue ? `<div class="ftiles">${[['Gross margin', lastQ.grossProfit], ['Operating margin', lastQ.operatingIncome], ['Net margin', lastQ.netIncome], ['Free cash flow margin', lastQ.opCashFlow != null ? lastQ.opCashFlow - (lastQ.capex || 0) : null]]
    .map(([l, v]) => `<div class="ft"><span class="dim">${l}</span><b>${v != null ? pct((v / lastQ.revenue) * 100, 1, false) : '–'}</b></div>`).join('')}</div>` : '';
  body.innerHTML = `<p class="dim small">From the SEC's XBRL data (exactly what the company filed). Q4 is calculated as full year minus the first three quarters. Full documents are in the SEC filings tab.</p>${margins}${tableFor(q, 'Quarterly')}${tableFor(a, 'Annual')}`;
}

async function cFilings(body, c) {
  const forms = [['All', 'All'], ['8-K', '8-K news'], ['10-Q', '10-Q quarterly'], ['10-K', '10-K annual'], ['4', 'Form 4 insiders'], ['DEF 14A', 'Proxy'], ['SC 13', '13D/G big holders'], ['S-', 'S-1/S-3/S-8 share offerings'], ['424', '424 prospectus'], ['144', '144 planned sales']];
  const FORM_DESC = { '4': 'Insider trade', '4/A': 'Insider trade (amended)', '3': 'New insider: first holdings report', '5': 'Insider annual report', '144': 'Notice of planned insider share sale',
    '13F-HR': 'Quarterly report of stocks the company holds as an investor', 'NT 10-Q': 'Notice: quarterly report will be late', 'NT 10-K': 'Notice: annual report will be late',
    'DEF 14A': 'Proxy: board, pay and shareholder vote', 'DEFA14A': 'Extra proxy material', '10-Q': 'Quarterly report', '10-K': 'Annual report', 'S-8': 'Registers shares for employee stock plans',
    'S-3': 'Shelf registration (can sell new shares)', 'S-3ASR': 'Shelf registration (can sell new shares)', '424B2': 'Prospectus (bond or share offering)', '424B5': 'Prospectus (share offering)',
    'SC 13G': 'Big holder (5%+) report, passive', 'SC 13G/A': 'Big holder (5%+) report, passive', 'SC 13D': 'Big holder (5%+) report, activist', 'SC 13D/A': 'Big holder (5%+) report, activist', 'SD': 'Conflict minerals report', 'ARS': 'Annual report to shareholders', '11-K': 'Employee savings plan report', 'FWP': 'Offering term sheet' };
  const what = (x) => { const it = items(x.items); if (it) return it; const d = (x.desc || '').trim(); return !d || d.toUpperCase() === x.form.toUpperCase() || /^FORM /i.test(d) ? FORM_DESC[x.form] || d : d; };
  let sel = 'All';
  const draw = () => {
    const list = c.filings.filter((x) => sel === 'All' || x.form.startsWith(sel));
    body.innerHTML = `<div class="chips">${forms.map(([f, l]) => `<button class="${f === sel ? 'on' : ''}" data-f="${f}">${l}</button>`).join('')}</div>
      <p class="dim small">Archive of everything ${esc(c.t)} filed with the SEC in the last 3 years (${c.filings.length} shown). 8-K = news events, 10-Q/10-K = quarterly/annual reports with full financial statements, 4 = insider trades, DEF 14A = board & pay (proxy).</p>
      ${table([{ h: 'Filed', f: (x) => day(x.date) }, { h: 'Form', f: (x) => `<b>${esc(x.form)}</b>` },
        { h: 'What', f: (x) => esc(what(x)) }, { h: '', f: (x) => x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">open ↗</a>` : '' }], list.slice(0, 300))}`;
    body.querySelector('.chips').onclick = (e) => { const b = e.target.closest('button'); if (b) { sel = b.dataset.f; draw(); } };
  };
  draw();
}

async function cInsiders(body, c) {
  const s = c.factors.insider || {};
  body.innerHTML = `<div class="ftiles">
    <div class="ft"><span class="dim">Buys (90d)</span><b class="up">${s.buys90 || 0} · ${big(s.buyValue90, '$')}</b></div>
    <div class="ft"><span class="dim">Sells (90d)</span><b class="dn">${s.sells90 || 0} · ${big(s.sellValue90, '$')}</b></div>
    <div class="ft"><span class="dim">Net</span><b>${big(s.net90, '$')}</b></div>
    <div class="ft"><span class="dim">Buyers in 30d</span><b>${s.buyers30 || 0}${s.cluster ? ' <span class="hot">CLUSTER</span>' : ''}</b></div>
    <div class="ft" title="Pre-planned sales (10b5-1 plans) are scheduled in advance and mean less."><span class="dim">Sales pre-planned</span><b>${s.planSellPct ?? '–'}%</b></div></div>
    <p class="dim small">Open-market buys (P) are the strongest signal: insiders spend their own money. Sales are often taxes or planned diversification.</p>
    ${table([{ h: 'Date', f: (x) => day(x.date) }, { h: 'Who', f: (x) => person(x.cik, x.who) }, { h: 'Role', f: (x) => esc(x.role || '') },
      { h: 'Type', f: (x) => `<span class="${x.code === 'P' ? 'up' : x.code === 'S' ? 'dn' : 'dim'}">${esc(x.what)}</span>${x.plan && x.code === 'S' ? ' <span class="pill">planned</span>' : ''}` },
      { h: 'Shares', r: 1, f: (x) => num(x.shares, 0) }, { h: 'Price', r: 1, f: (x) => num(x.price) }, { h: 'Value', r: 1, f: (x) => big(x.value, '$') },
      { h: 'Owns after', r: 1, f: (x) => num(x.after, 0) }, { h: '', f: (x) => x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">SEC ↗</a>` : '' }], c.insiderTxns)}`;
}

async function cNews(body, c) {
  let n = 15, np = 15;
  const tl0 = await companyTimeline(c.t, 1).catch(() => null);
  const draw = () => {
    const tl = tl0 && { ...tl0, past: tl0.pastList ? tl0.pastList(np) : tl0.past };
    body.innerHTML = (tl && tl.nComing ? card(`Coming up for ${esc(c.t)} (${tl.nComing})`, `<div class="ev-list">${tl.coming}</div>`) : '')
      + (tl ? card(`What happened, last 30 days (${tl.nPast}) ${help('News, filings, earnings, insider and Congress trades and robot alerts about this company, with the source, how reliable it is and how the stock moved since. Opinion pieces are left out here.')}`, `<div class="ev-list">${tl.past || '<div class="dim">Nothing yet.</div>'}</div>${tl.nPast > np ? `<button class="btn more" id="pmore" style="margin-top:10px">Show ${Math.min(25, tl.nPast - np)} older</button>` : ''}`) : '')
      + card(`News, last 3 months (${c.news.length}) ${help('Stories that mention this company, kept 3 months here (6 months in the robots\' memory for Alfred). Tone is a simple word-based score from -1 (negative) to +1 (positive).')}`,
      (c.news.slice(0, n).map((x) => newsRow(x)).join('') || '<div class="dim">No news</div>') + (c.news.length > n ? `<button class="btn more" id="nmore" style="margin-top:10px">Show ${Math.min(30, c.news.length - n)} older</button>` : ''), 'shut');
    const m = body.querySelector('#nmore'); if (m) m.onclick = () => { n += 30; draw(); };
    const mp = body.querySelector('#pmore'); if (mp) mp.onclick = () => { np += 25; draw(); };
  };
  draw();
}

async function cPolitics(body, c) {
  const p = c.politics || {}, lob = p.lobbying || {}, con = p.contracts || {};
  body.innerHTML = `<p class="dim small">Matched by name ("${esc(p.searchName || '')}") in the US Senate lobbying database and USAspending.gov, refreshed weekly. Name matching can include similarly named firms.</p>
    <div class="ftiles"><div class="ft"><span class="dim">Lobbying spend (last 4 reports)</span><b>${lob.filings ? big(lob.total_recent, '$') : '<span class="dim small">not available</span>'}</b></div>
    <div class="ft"><span class="dim">Top federal contracts (12 months)</span><b>${con.top_total ? big(con.top_total, '$') : '<span class="dim small">none found</span>'}</b></div></div>
    ${card('Lobbying reports', table([{ h: 'Period', f: (x) => esc(x.period) }, { h: 'Lobbying firm', f: (x) => esc(x.registrant) }, { h: 'Amount', r: 1, f: (x) => big(x.amount, '$') },
      { h: 'Issues', f: (x) => `<span class="small">${esc((x.issues || []).join(', '))}</span>` }, { h: '', f: (x) => x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">report ↗</a>` : '' }], lob.filings || [], { empty: lob.filings ? 'No lobbying reports found under this name.' : 'The Senate lobbying database is refusing our free robot right now. It retries every week.' }))}
    ${card('Government contracts', table([{ h: 'Agency', f: (x) => esc(x.agency) }, { h: 'Amount', r: 1, f: (x) => big(x.amount, '$') }, { h: 'Start', f: (x) => day(x.start) },
      { h: 'Description', f: (x) => `<span class="small">${esc(x.desc)}</span>` }, { h: '', f: (x) => x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">award ↗</a>` : '' }], con.awards || [], { empty: `No federal contracts found under the name "${esc(p.searchName || c.name)}" in the last 12 months.` }))}
`;
}

async function cChecks(body, c) {
  body.innerHTML = checksList(c.checks || []) || '<div class="dim pad">No open inconsistencies for this company.</div>';
}

// ---------------------------------------------------------------- person / entity
export async function personView(el, cik) {
  liveHook = null;
  const pidx = await lazy('people', 'people.json');
  const p = pidx[cik];
  if (!p) { el.innerHTML = '<div class="pad">Person not found.</div>'; return; }
  el.innerHTML = `<h2>${esc(niceName(p.name))} <span class="dim small">SEC id ${esc(cik)}</span></h2>
    ${card('Roles at your watchlist companies', table([{ h: 'Company', f: (r) => tk(r.t) }, { h: 'Role', f: (r) => esc(r.title || (r.director ? 'Director' : r.tenPct ? '10% owner' : '')) },
      { h: 'First / last filing', f: (r) => `${day(r.first)} – ${day(r.last)}` }], p.roles))}
    ${card(`Also insider at (whole market) ${help('Other listed companies where this person filed an insider form (3, 4 or 5) in the last 4 months, from SEC\'s daily index of all filings. Your 41 open in the terminal; the others open SEC\'s list of insider trades for that company.')}`,
      p.elsewhere?.length ? table([{ h: 'Company', f: (x) => elsewhereChips([x], 1) }, { h: 'Name', f: (x) => esc(x[1]) }, { h: 'Last insider filing', f: (x) => day(x[2]) }], p.elsewhere)
        : '<div class="dim small">No other company in the last 4 months of SEC insider filings.</div>')}
    ${card('Trades', table([{ h: 'Date', f: (x) => day(x.date) }, { h: 'Company', f: (x) => tk(x.t) }, { h: 'Type', f: (x) => esc(x.what) },
      { h: 'Shares', r: 1, f: (x) => num(x.shares, 0) }, { h: 'Value', r: 1, f: (x) => big(x.value, '$') }, { h: '', f: (x) => x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">SEC ↗</a>` : '' }], p.txns || []))}
    <p><a href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${esc(cik)}&type=&dateb=&owner=include&count=40" target="_blank" rel="noopener">All of this person's SEC filings ↗</a> (shows every company they are an insider at, not only your watchlist)</p>`;
}

export async function entityView(el, id) {
  liveHook = null;
  const g = await lazy('graph', 'graph.json');
  const n = g.nodes.find((x) => x.id === id);
  if (!n) { el.innerHTML = '<div class="pad">Not found.</div>'; return; }
  const links = g.edges.filter((e) => e.from === id || e.to === id);
  el.innerHTML = `<h2>${esc(n.name)} <span class="dim small">${esc(n.kind)}${n.ticker ? ' · ' + esc(n.ticker) : ''}${n.country ? ' · ' + esc(n.country) : ''}</span></h2>
    ${card('Connections to your watchlist', table([{ h: 'Company', f: (e) => entity(e.from === id ? e.to : e.from, (g.nodes.find((x) => x.id === (e.from === id ? e.to : e.from)) || {}).label) },
      { h: 'Relationship', f: (e) => `${esc(e.type)}${e.from === id ? ' →' : ' ←'}` }, { h: 'Detail', f: (e) => esc(e.what || '') },
      { h: 'Status', f: (e) => (e.verified ? `verified ${day(e.verified)}` : '<span class="dim">unverified</span>') }], links))}
    <div id="net" class="net"></div>`;
  const ids = new Set([id]); links.forEach((e) => { ids.add(e.from); ids.add(e.to); });
  drawGraph(el.querySelector('#net'), g, (x) => ids.has(x.id), id);
}

export async function peopleIndex(el) {
  const pidx = await lazy('people', 'people.json');
  const list = Object.values(pidx).filter((p) => p.roles.some((r) => r.director || r.officer)).sort((a, b) => b.roles.length - a.roles.length || a.name.localeCompare(b.name));
  el.innerHTML = `<h2>People <span class="dim small">${list.length} directors & officers across your watchlist</span></h2>` +
    table([{ h: 'Name', f: (p) => person(p.cik, p.name) }, { h: 'Companies', f: (p) => p.roles.map((r) => tk(r.t)).join(' ') },
      { h: 'Roles', f: (p) => `<span class="small">${esc(p.roles.map((r) => r.title || (r.director ? 'Director' : '')).filter(Boolean).join(' · '))}</span>` }], list);
}

// ---------------------------------------------------------------- global network
export async function network(el) {
  liveHook = null;
  const g = await lazy('graph', 'graph.json');
  const types = ['supplier', 'customer', 'partner', 'investor', 'competitor', 'regulator', 'peer', 'person'];
  const on = new Set(JSON.parse(localStorage.getItem('tt.netTypes') || '["supplier","customer","partner","investor","competitor","regulator"]'));
  let allPeople = false;
  const draw = () => {
    const keepEdges = g.edges.filter((e) => on.has(e.type));
    const used = new Set(); keepEdges.forEach((e) => { used.add(e.from); used.add(e.to); });
    drawGraph(el.querySelector('#net'), g, (n) => (n.kind === 'person' ? on.has('person') && (allPeople || n.multi) : n.watch || used.has(n.id)), null, (e) => on.has(e.type));
  };
  el.innerHTML = `<h2>Connections map <span class="dim small">click a dot to open it · arrows point from supplier to customer, investor to company</span></h2>
    <div class="chips" id="types">${types.map((t) => `<label><input type="checkbox" value="${t}" ${on.has(t) ? 'checked' : ''}> <span style="color:${ECOL[t]}">■</span> ${t}</label>`).join('')}
      <label><input type="checkbox" id="allp"> all people (default: only people at 2+ of your companies)</label></div>
    <div id="net" class="net big"></div>
    ${card(`Shared links ${help('Suppliers, customers, investors and people that connect two or more of your stocks. Bad news at a shared supplier can hit several of your names at once.')}`,
    (g.shared || []).map((s) => `<div class="row">${entity(s.id, s.name)} <span class="dim small">${esc(s.kind)}</span> <span>${s.companies.map((x) => tk(x)).join(' ')}</span></div>`).join('') || '<div class="dim">None</div>')}`;
  el.querySelector('#types').onchange = (e) => {
    if (e.target.id === 'allp') allPeople = e.target.checked;
    else { e.target.checked ? on.add(e.target.value) : on.delete(e.target.value); localStorage.setItem('tt.netTypes', JSON.stringify([...on])); }
    draw();
  };
  draw();
}

// ---------------------------------------------------------------- correlations
export async function corr(el) {
  liveHook = null;
  const c = await lazy('corr', 'correlations.json');
  if (!c.order) { el.innerHTML = '<div class="pad dim">Not enough price history yet.</div>'; return; }
  const col = (v) => v == null ? '#111' : v >= 0 ? `rgba(240,97,109,${Math.min(1, v) * 0.9})` : `rgba(139,147,255,${Math.min(1, -v) * 0.9})`;
  el.innerHTML = `<h2>Correlations <span class="dim small">${esc(c.window)} · as of ${day(c.asOf)}</span></h2>
    <p class="dim small">1.0 = move exactly together, 0 = unrelated, negative = opposite. Two stocks above ~0.7 are nearly the same bet.</p>
    <div class="cols2">${card('Do the diversifiers diversify?', table([{ h: 'Stock', f: (d) => tk(d.t) }, { h: 'Avg vs AI names', r: 1, f: (d) => num(d.avgVsAI) },
      { h: 'vs Nasdaq 100', r: 1, f: (d) => num(d.vsQQQ) }, { h: 'Closest AI names', f: (d) => `<span class="small">${d.closest.map(([t, v]) => `${tk(t)} ${num(v)}`).join(' · ')}</span>` },
      { h: 'Verdict', f: (d) => `<span style="white-space:nowrap" class="${/Good/.test(d.verdict) ? 'up' : /Too/.test(d.verdict) ? 'dn' : 'warm'}">${esc(d.verdict)}</span>` }], c.diversifiers || []).replace('<table', '<div class="scrollx"><table') + '</div>')}
    ${card('Most similar pairs', table([{ h: 'Pair', f: (p) => `${tk(p[0])} + ${tk(p[1])}` }, { h: 'Correlation', r: 1, f: (p) => num(p[2]) }], c.topPairs || []))}</div>
    <div class="scrollx"><table class="heat"><thead><tr><th></th>${c.order.map((t) => `<th class="vert">${tk(t)}</th>`).join('')}</tr></thead><tbody>${
    c.order.map((a, i) => `<tr><th>${tk(a)}</th>${c.matrix[i].map((v, j) => `<td style="background:${col(i === j ? null : v)}" title="${a} vs ${c.order[j]}: ${v}">${i === j ? '' : v == null ? '' : Math.round(v * 100)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ---------------------------------------------------------------- economy
export async function eco(el) {
  liveHook = null;
  const m = await lazy('macro', 'macro.json');
  el.innerHTML = `<h2>Economy</h2>
    ${card('Calendar (market-moving releases)', table([{ h: 'Date & time', f: (e) => bothWall(e.date, e.nyTime) }, { h: 'Release', f: (e) => `<span class="${e.kind === 'fomc' ? 'hot' : ''}">${esc(e.name)}</span>` },
      { h: 'In', f: (e) => `${Math.round((new Date(e.date) - new Date(new Date().toISOString().slice(0, 10))) / 86400000)} days` }], (m.events || []).slice(0, 25)))}
    <div class="ecogrid">${(m.series || []).map((s) => {
      const o = s.obs; const last = o[o.length - 1]; const prev = o[Math.max(0, o.length - 13)];
      return `<div class="eco"><div class="dim small">${esc(s.label)} <a href="https://fred.stlouisfed.org/series/${esc(s.id)}" target="_blank" rel="noopener">${esc(s.id)} ↗</a></div>
        <div><b>${num(last?.[1], 2)}${esc(s.unit === '%' ? '%' : '')}</b> <span class="dim small">${day(last?.[0])}</span></div>
        ${spark(o.slice(-60).map((x) => x[1]), { w: 180, h: 34, color: '#8b93ff' })}
        <div class="dim small">change vs ~1 year ago: ${prev ? num(last[1] - prev[1], 2) : '–'}</div></div>`;
    }).join('') || '<div class="dim">No data yet</div>'}</div>`;
}

// ---------------------------------------------------------------- change detection
function checksList(list) {
  if (!list.length) return '';
  const groups = {};
  list.forEach((c) => (groups[c.kind] = groups[c.kind] || []).push(c));
  return Object.entries(groups).map(([k, v]) => `<details ${v[0].sev !== 'low' ? 'open' : ''} class="chk"><summary>${sevDot(v[0].sev)} <b>${esc(k)}</b> <span class="dim">(${v.length})</span></summary>
    ${v.map((c) => `<div class="chkrow">${c.t ? tk(c.t) : '<span class="dim">site</span>'} ${esc(c.msg)} <div class="dim small">How to check: ${esc(c.how)} ${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener">source ↗</a>` : ''} · found ${day(c.found)} · id <code>${esc(c.id)}</code></div></div>`).join('')}</details>`).join('');
}

export async function checksView(el) {
  liveHook = null;
  const list = S.checks || [];
  el.innerHTML = `<h2>Checks <span class="dim small">inconsistencies between what the site shows and the official sources</span></h2>
    <p class="small">Every run, the robots compare stored facts (company details, directors & officers, relationships, data freshness) with the SEC and other sources, and list anything that changed or disagrees.
    Alfred reviews these in the daily report. When one is confirmed or fixed, its id goes into <code>curated/checks_resolved.json</code> and it disappears.</p>
    ${checksList(list) || '<div class="dim pad">All clear.</div>'}`;
}

// ---------------------------------------------------------------- report
// ---------------------------------------------------------------- daily report library
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const rNotes = () => JSON.parse(localStorage.getItem('tt.rnotes') || '{}');
let rQ = { q: '', t: '' };
async function reportIndex() {
  let idx = [];
  try { idx = await (await fetch('data/report/index.json?v=' + Date.now())).json(); } catch { /* none yet */ }
  return (idx || []).map((e) => (typeof e === 'string' ? { date: e, title: `Report ${e}`, tickers: [] } : e)).sort((a, b) => (a.date < b.date ? 1 : -1));
}
const fetchMd = async (d) => { try { const r = await fetch(`data/report/${d}.md?v=${Date.now()}`); return r.ok ? await r.text() : ''; } catch { return ''; } };
function download(name, text, type = 'text/markdown') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const hitBadge = (h) => (h && h.of ? `<span class="pill ${h.hit / h.of >= 0.5 ? 'up' : h.hit + h.partial ? 'warm' : 'dn'}" title="Report day, measured from the open (the gap is not counted): Hit = moved at least its usual daily range from the open in the called direction and closed that way; Partial = only one of the two">${h.hit}/${h.of} hit${h.partial ? ` · ${h.partial} partial` : ''}</span>` : '');
const gradeCell = (p) => (p.grade ? `<span class="${p.grade === 'Hit' ? 'up' : p.grade === 'Partial' ? 'warm' : p.grade === 'Miss' ? 'dn' : 'dim'}">${esc(p.grade)}</span>` : '<span class="dim">later</span>');
const pctL = (v) => (v == null ? '<span class="dim">later</span>' : pct(v));

export async function report(el, which) {
  liveHook = null;
  const idx = await reportIndex();
  const cur = which || idx[0]?.date;
  const md = cur ? await fetchMd(cur) : '';
  const pos = idx.findIndex((e) => e.date === cur), e = idx[pos] || {};
  const prev = idx[pos + 1], next = pos > 0 ? idx[pos - 1] : null;
  const graded = idx.flatMap((x) => x.picks || []).filter((p) => 'right5' in p);
  const right = graded.filter((p) => p.right5).length;
  const ses = idx.flatMap((x) => x.picks || []).filter((p) => ['Hit', 'Partial', 'Miss'].includes(p.grade));
  const sHit = ses.filter((p) => p.grade === 'Hit').length, sPart = ses.filter((p) => p.grade === 'Partial').length;
  const notes = rNotes();
  const dlabel = (d) => { const x = new Date(d + 'T12:00:00Z'); return `${DOW[x.getUTCDay()]} ${day(d)}`; };
  const allT = [...new Set(idx.flatMap((x) => x.tickers || []))].sort();
  const listHtml = () => {
    const q = rQ.q.trim().toLowerCase();
    const f = idx.filter((x) => (!rQ.t || (x.tickers || []).includes(rQ.t) || (x.picks || []).some((p) => p.t === rQ.t)) &&
      (!q || `${x.title} ${x.summary || ''} ${(x.tickers || []).join(' ')} ${notes[x.date] || ''}`.toLowerCase().includes(q)));
    const months = {}; f.forEach((x) => (months[x.date.slice(0, 7)] = months[x.date.slice(0, 7)] || []).push(x));
    return Object.entries(months).map(([m, xs]) => `<div class="rmonth">${new Date(m + '-15T12:00:00Z').toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })} <span class="dim">(${xs.length})</span></div>` +
      xs.map((x) => `<a class="ritem ${x.date === cur ? 'on' : ''}" href="#/report/${esc(x.date)}"><span class="rd">${dlabel(x.date)}${notes[x.date] ? ' <span title="You wrote notes">✎</span>' : ''}</span>
        <span class="rt">${esc(x.title)}</span><span class="rx">${(x.tickers || []).slice(0, 6).map((t) => `<i>${esc(t)}</i>`).join('')}${hitBadge(x.session)}</span></a>`).join('')).join('') || '<div class="dim small">No reports match.</div>';
  };
  el.innerHTML = `<h2>Daily reports</h2>
    <p class="lede">The archive of past daily reports. Alfred writes each report in the Claude app; once saved, it is kept here for good (and in the daily archive on GitHub). Search them, see how each call turned out, add your own notes, and download everything to review or to train Alfred.</p>
    <div class="kpis"><div class="kpi"><span class="l">Reports</span><span class="v">${idx.length}</span></div>
      <div class="kpi"><span class="l">Since</span><span class="v" style="font-size:16px">${idx.length ? day(idx[idx.length - 1].date) : '–'}</span></div>
      <div class="kpi"><span class="l">Report-day hits ${help('Graded from the OPEN, because the report comes out before the open and the gap is already known. Hit = the stock moved at least its usual daily range (ATR) from the open in the called direction AND closed that way. Partial = only one of the two. The opening gap never counts.')}</span><span class="v ${ses.length ? (sHit / ses.length >= 0.5 ? 'up' : 'dn') : ''}">${ses.length ? `${sHit}/${ses.length}` : '–'}</span>${ses.length ? `<span class="small dim">${sPart} partial</span>` : ''}</div>
      <div class="kpi"><span class="l">Right after 5 days ${help('From the report day\'s open to the close 5 trading days later (gap excluded): did the stock move the called way?')}</span><span class="v ${graded.length ? (right / graded.length >= 0.5 ? 'up' : 'dn') : ''}">${graded.length ? Math.round((right / graded.length) * 100) + '%' : '–'}</span></div></div>
    <div class="rlib">
      <div>
        <section class="card">
          <div class="rbar"><b>${cur ? dlabel(cur) : 'Latest'}</b>${hitBadge(e.session)}<span style="margin-left:auto"></span>
            ${prev ? `<a class="btn ghost" href="#/report/${prev.date}">‹ Older</a>` : ''}${next ? `<a class="btn ghost" href="#/report/${next.date}">Newer ›</a>` : ''}
            ${md ? '<button class="btn ghost" id="rcopy">Copy</button><button class="btn ghost" id="rdl">Download</button>' : ''}</div>
          <div class="md">${md ? markdown(md) : '<p class="dim">No reports archived yet. Reports are written in the Claude app, and every one that is saved shows up here.</p>'}</div>
        </section>
        ${(e.picks || []).length ? card(`How these calls did ${help('Gap = prior close to the open: it happened BEFORE the report could be used, so it is shown apart and never counts. Everything else starts at the open: open to close, the best run from the open in the called direction vs the usual daily range (ATR), the grade, and the change from that open to the close 5 and 20 trading days later.')}`,
          table([{ h: 'Stock', f: (p) => tk(p.t) }, { h: 'Call', f: (p) => `<span title="${esc(p.why || '')}" class="${/bull/i.test(p.bias) ? 'up' : /bear/i.test(p.bias) ? 'dn' : 'dim'}">${esc(p.bias || '')}</span>` },
            { h: 'Grade', f: gradeCell },
            { h: `Gap ${help('Prior close to the open. Not counted in the grade.')}`, r: 1, f: (p) => (p.gap == null ? '<span class="dim">later</span>' : `<span class="dim">${pct(p.gap)}</span>`) },
            { h: 'Open → close', r: 1, f: (p) => pctL(p.oc) },
            { h: `Best run ${help('How far the stock went from the open in the called direction (to the high for bullish calls, to the low for bearish ones), next to its usual daily range (ATR %).')}`, r: 1, f: (p) => (p.run == null ? (p.oh == null ? '<span class="dim">later</span>' : `<span class="small">${pct(p.ol)} / ${pct(p.oh)}</span>`) : `${pct(/bull/i.test(p.bias) ? p.oh : p.ol)}<br><span class="dim small">usual ${p.atrPct}%</span>`) },
            { h: '5 days', r: 1, f: (p) => pctL(p.r5) }, { h: '20 days', r: 1, f: (p) => pctL(p.r20) }], e.picks).replace('<table', '<div class="scrollx"><table') + '</div>') : ''}
        ${cur ? card(`Your notes on this report ${help('Saved in this browser. Write what was right, wrong or missing; your notes are included when you download the reports, so you can hand them back to Alfred.')}`,
          `<textarea id="rnote" rows="4" placeholder="What did Alfred get right or wrong? What should he look at next time?">${esc(notes[cur] || '')}</textarea><div class="dim small" id="rnsaved"></div>`) : ''}
      </div>
      <section class="card rside"><h3>Library</h3>
        <div class="filters" style="margin:0 0 10px"><input type="text" id="rq" placeholder="Search titles, tickers, notes" value="${esc(rQ.q)}">
          <select id="rt"><option value="">All stocks</option>${allT.map((t) => `<option ${rQ.t === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
        <div id="rlist">${listHtml()}</div>
        <div class="rdl"><button class="btn ghost" id="rall">Download all reports</button><button class="btn ghost" id="rcsv">Download scorecard (CSV)</button></div>
      </section>
    </div>`;
  const $ = (q) => el.querySelector(q);
  const rq = $('#rq'), rt = $('#rt');
  rq.oninput = () => { rQ.q = rq.value; $('#rlist').innerHTML = listHtml(); };
  rt.onchange = () => { rQ.t = rt.value; $('#rlist').innerHTML = listHtml(); };
  if ($('#rcopy')) $('#rcopy').onclick = async () => { try { await navigator.clipboard.writeText(md); $('#rcopy').textContent = 'Copied'; } catch { $('#rcopy').textContent = 'Copy failed'; } };
  if ($('#rdl')) $('#rdl').onclick = () => download(`black-terminal-report-${cur}.md`, md + (notes[cur] ? `\n\n---\n## Luca's notes\n${notes[cur]}\n` : ''));
  if ($('#rnote')) { let tm; $('#rnote').oninput = () => { clearTimeout(tm); tm = setTimeout(() => { const n = rNotes(); n[cur] = $('#rnote').value; if (!n[cur]) delete n[cur]; localStorage.setItem('tt.rnotes', JSON.stringify(n)); $('#rnsaved').textContent = 'Saved in this browser'; }, 400); }; }
  $('#rall').onclick = async () => {
    const b = $('#rall'); b.disabled = true; const n = rNotes(); const parts = [];
    for (let i = 0; i < idx.length; i++) { b.textContent = `Collecting ${i + 1}/${idx.length}…`; const t = await fetchMd(idx[i].date); parts.push(`\n\n# ===== ${idx[i].date} =====\n\n${t}${n[idx[i].date] ? `\n\n## Luca's notes\n${n[idx[i].date]}` : ''}`); }
    download(`black-terminal-reports-${idx[idx.length - 1]?.date || ''}-to-${idx[0]?.date || ''}.md`, `# Black Terminal daily reports (${idx.length})\n` + parts.join('\n'));
    b.disabled = false; b.textContent = 'Download all reports';
  };
  $('#rcsv').onclick = () => {
    const rows = [['report_date', 'ticker', 'call', 'why', 'gap_pct', 'open_to_close_pct', 'open_to_high_pct', 'open_to_low_pct', 'atr_pct', 'grade', 'open_to_5d_close_pct', 'open_to_20d_close_pct', 'right_after_5d']];
    idx.forEach((x) => (x.picks || []).forEach((p) => rows.push([x.date, p.t, p.bias || '', (p.why || '').replace(/"/g, "'"), p.gap ?? '', p.oc ?? '', p.oh ?? '', p.ol ?? '', p.atrPct ?? '', p.grade || '', p.r5 ?? '', p.r20 ?? '', 'right5' in p ? (p.right5 ? 'yes' : 'no') : ''])));
    download('black-terminal-scorecard.csv', rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n'), 'text/csv');
  };
}

// past calls on one stock, for the company page
export async function pastCalls(t) {
  const idx = await reportIndex().catch(() => []);
  const rows = idx.flatMap((x) => (x.picks || []).filter((p) => p.t === t).map((p) => ({ ...p, date: x.date })));
  const mentions = idx.filter((x) => (x.tickers || []).includes(t) && !(x.picks || []).some((p) => p.t === t));
  if (!rows.length && !mentions.length) return '';
  return card(`Past daily-report views on ${esc(t)} ${help('From the daily reports. Grade = report day measured from the open (gap not counted). 5 days = from that open to the close 5 trading days later.')}`,
    (rows.length ? table([{ h: 'Report', f: (p) => `<a href="#/report/${p.date}">${day(p.date)}</a>` }, { h: 'Call', f: (p) => `<span class="${/bull/i.test(p.bias) ? 'up' : /bear/i.test(p.bias) ? 'dn' : 'dim'}">${esc(p.bias || '')}</span>` },
      { h: 'Why', f: (p) => `<span class="small">${esc(p.why || '')}</span>` }, { h: 'Grade', f: gradeCell }, { h: '5 days', r: 1, f: (p) => pctL(p.r5) }], rows.slice(0, 12)) : '') +
    (mentions.length ? `<div class="small dim" style="margin-top:8px">Also mentioned in: ${mentions.slice(0, 10).map((x) => `<a href="#/report/${x.date}">${day(x.date)}</a>`).join(', ')}</div>` : ''));
}

// tiny markdown renderer (headings, bold, italics, links, lists, tables, tickers like $NVDA)
export function markdown(md) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/\[(.+?)\]\((https?:[^)]+|#[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\$([A-Z]{1,5}(?:\.[A-Z])?)\b/g, (m, t) => (S.byT[t] ? tk(t) : m));
  const out = []; let list = false, tbl = null;
  const flush = () => { if (list) { out.push('</ul>'); list = false; } if (tbl) { out.push(`<table class="grid">${tbl.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`)).join('')}</tr>`).join('')}</table>`); tbl = null; } };
  for (const line of md.split('\n')) {
    if (/^\s*\|/.test(line)) { if (/^\s*\|[\s:-]+\|/.test(line) && !/[a-z0-9]/i.test(line)) continue; (tbl = tbl || []).push(line.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim())); continue; }
    if (/^\s*[-*] /.test(line)) { if (!list) { flush(); out.push('<ul>'); list = true; } out.push(`<li>${inline(line.replace(/^\s*[-*] /, ''))}</li>`); continue; }
    flush();
    const h = line.match(/^(#{1,4}) (.*)/);
    if (h) out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('');
}

// ---------------------------------------------------------------- settings & help
export async function settingsView(el, restartLive) {
  liveHook = null;
  el.innerHTML = `<h2>Settings</h2>
    <p class="small">Your keys are saved <b>only in this browser</b> (not on GitHub, not on the website). Each device needs them entered once.</p>
    ${card('Live prices: Finnhub (free)', `<label>Finnhub API key <input id="fh" type="password" value="${esc(settings.get('finnhub'))}" placeholder="paste your Finnhub key"></label>
      <p class="dim small">Gives live trades for all your stocks with a few seconds' delay, plus today's open/high/low.</p>`)}
    ${card('Intraday charts: Alpaca (free)', `<label>Alpaca API key ID <input id="ak" type="password" value="${esc(settings.get('alpacaKey'))}"></label>
      <label>Alpaca secret key <input id="as" type="password" value="${esc(settings.get('alpacaSecret'))}"></label>
      <p class="dim small">Gives 5- and 15-minute candles for the last days (free IEX data).</p>`)}
    <button id="save" class="btn">Save and reconnect</button> <span id="saved" class="dim"></span>
    ${card('Data status', `<table class="grid">${Object.entries(S.meta?.sources || {}).map(([k, s]) => `<tr><td>${esc(k)}</td><td>${s.ok ? 'updated ' + both(s.ok) : '<span class="dn">never</span>'}</td><td class="small dim">${errSummary(s.errors)}</td></tr>`).join('')}</table><p class="small dim" style="margin-top:10px">Archive: one snapshot of everything per trading day, kept forever in <a href="https://github.com/lucakleos/black-terminal/releases" target="_blank" rel="noopener">GitHub Releases ↗</a> (monthly folders, open while signed in to GitHub).</p>
      <p class="dim small">Site data generated ${both(S.meta?.generated)} (${esc(S.meta?.mode || '')} run).</p>`)}`;
  el.querySelector('#save').onclick = () => {
    settings.set('finnhub', el.querySelector('#fh').value.trim());
    settings.set('alpacaKey', el.querySelector('#ak').value.trim());
    settings.set('alpacaSecret', el.querySelector('#as').value.trim());
    el.querySelector('#saved').textContent = 'Saved.';
    restartLive();
  };
}

export function helpView(el) {
  liveHook = null;
  el.innerHTML = `<h2>How to use the terminal</h2>
  <p class="lede">Hover (or tap) any <span class="help" tabindex="0" data-tip="Explanations like this one sit next to finance words all over the site.">i</span> icon to see what a word means in plain English. The <a href="#/glossary">Glossary</a> lists all of them in one place.</p>
  ${card('Command line (press / to jump there)', `<table class="grid">
    <tr><td><code>NVDA</code></td><td>Open a company</td></tr>
    <tr><td><code>NVDA FA</code></td><td>Financial statements (also: <code>PPL</code> people, <code>NET</code> connections, <code>FIL</code> SEC filings, <code>INS</code> insiders, <code>N</code> news, <code>POL</code> politics, <code>CHK</code> checks)</td></tr>
    <tr><td><code>HOME</code></td><td>Market overview, session vibe, opportunity board</td></tr>
    <tr><td><code>HEAT</code></td><td>Heatmap of today's moves</td></tr>
    <tr><td><code>NET</code></td><td>Connections map of everything</td></tr>
    <tr><td><code>CORR</code></td><td>Correlations</td></tr><tr><td><code>ECO</code></td><td>Economy & calendar</td></tr>
    <tr><td><code>OUTLOOK</code> · <code>FORECAST</code></td><td>Session outlook: what ten forecasting models expect for the next session, how much they agree, expected range, betting markets</td></tr>
    <tr><td><code>RADAR</code> · <code>PDUFA</code></td><td>Smart-money radar: politician and insider trades checked against FDA dates, trials, contracts and committees</td></tr>
    <tr><td><code>AI</code> · <code>MODELS</code> · <code>CAPEX</code></td><td>AI &amp; Tech: AI news, who leads (US vs China), open models, builders, AI spending, tech events</td></tr>
    <tr><td><code>WORLD</code> · <code>OIL</code> · <code>TRADE</code> · <code>FX</code> · <code>RISK</code> · <code>CB</code></td><td>World: map, US vs China, energy and metals, trade and tariffs, war and risk gauges, currencies, central banks</td></tr>
    <tr><td><code>NEWS</code> · <code>CAL</code> · <code>ALRT</code></td><td>What happened (news &amp; events timeline) · what's coming (calendar) · alerts</td></tr>
    <tr><td><code>CHK</code> · <code>RPT</code> · <code>PPL</code></td><td>Checks · daily report · all people</td></tr>
    <tr><td><code>GLOSSARY</code> · <code>LEARN</code></td><td>Every finance word on the site explained in plain English</td></tr>
    <tr><td><code>JOURNAL</code> · <code>TRADES</code></td><td>My trades: your own trade journal, stats and prop-account rules</td></tr>
    <tr><td><code>SET</code></td><td>Settings (price keys)</td></tr></table>
    <p class="dim small">You can also type a company name, e.g. <code>palantir</code>.</p>`)}
  ${card('Reading the watchlist', `<p><b>Vol</b>: volume vs normal. Before the open it's yesterday's; during the session it's today's pace vs what's normal by this time of day (2.0x = twice as busy).<br>
    <b>Trend</b>: bar to the right/green = uptrend, left/red = downtrend.<br><b>Att</b>: attention score, how much is happening (0-100). The dot after a ticker means there's a technical setup (hover it).</p>`)}
  ${card('Times', '<p>Every time shows New York (NY) and Spain (ES). The clocks follow summer/winter time automatically, including the few weeks a year when the US and Europe switch on different dates (then the gap is 5 hours instead of 6).</p>')}`;
}

export { markets, economy, sectors, screener, tools, watchTable } from './macro.js';
export { congressPage, insidersPage, volumePage } from './company.js';

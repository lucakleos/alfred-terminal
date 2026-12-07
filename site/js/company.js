// Company deep-dive tabs: overview (chart + profile + key stats), textbook financial statements, volume, insiders, Congress.
import { partyChip, radarFor, sigCard } from './radar.js';
import { signed } from './aitech.js';
import { both, day, bothWall, dayName, nyToday, sessionsAhead, upcomingSession } from './time.js';
import { S, allAlerts, bars, lazy, safe, volPace } from './store.js';
import { big, esc, help, niceName, num, pct, person, rvolCell, table, tk } from './ui.js';
import { priceChart } from './pchart.js';
import { barChart, fmtBig, groupBars, hbars, lineChart, ACC, DN, UP } from './charts.js';
import { alertItem, factorTiles, groupRels, pastCalls, recBar } from './views.js';
import { stockOutlookCard } from './outlook.js';

// marks for the price chart: earnings reaction days, insider buys and unplanned sales, Congress trades
async function chartEvents(c) {
  const ev = [], money = (v) => (v ? '$' + big(v) : '');
  try {
    const o = await lazy(`ol_${c.t}`, `outlook/${safe(c.t)}.json`);
    for (const r of o?.earnings?.rows || []) ev.push({ date: r.d, k: 'E', html: `Earnings reaction day: ${pct(r.day * 100, 1)} (opened ${pct(r.gap * 100, 1)})${r.vol ? `, volume ${r.vol}x normal` : ''}` });
  } catch { /* no earnings history */ }
  for (const x of c.insiderTxns || []) {
    if (x.code === 'P') ev.push({ date: x.date, k: 'B', html: `Insider buy: ${esc(niceName(x.who))} ${money(x.value)}` });
    else if (x.code === 'S' && !x.plan) ev.push({ date: x.date, k: 'S', html: `Insider sale: ${esc(niceName(x.who))} ${money(x.value)}` });
  }
  for (const x of (Array.isArray(c.congress) ? c.congress : []) ) {
    const buy = /buy/i.test(x.type || ''), sell = /sell/i.test(x.type || '');
    if (buy || sell) ev.push({ date: x.date, k: 'C', dir: buy ? 'b' : 's', html: `Congress: ${esc(x.who)} ${buy ? 'bought' : 'sold'} ${esc(x.amount || '')}` });
  }
  return ev;
}

const card = (title, body, extra = '') => `<section class="card ${extra}">${title ? `<h3>${title}</h3>` : ''}${body}</section>`;
const P = (v, d = 1) => (v == null || isNaN(v) ? '<span class="dim">–</span>' : `${Number(v).toFixed(d)}%`);
const X = (v, d = 1) => (v == null || isNaN(v) ? '<span class="dim">–</span>' : `${Number(v).toFixed(d)}x`);
const qLabel = (end) => { const d = new Date(end + 'T00:00:00Z'); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`; };
const fyLabel = (end) => `FY${end.slice(2, 4)}`;

// ---------------------------------------------------------------- overview
const wikiCache = {};
async function wiki(name) {
  if (wikiCache[name] !== undefined) return wikiCache[name];
  const tries = [name, name.replace(/,? (Inc|Corp|Corporation|Co|Company|Holdings|Ltd|plc|Group)\.?$/i, ''), name + ' (company)'];
  for (const q of tries) {
    try {
      const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(q.replace(/ /g, '_'))}`);
      if (!r.ok) continue;
      const j = await r.json();
      if (j.type === 'standard' && j.extract && /compan|corporation|manufactur|bank|firm|conglomerate|retailer|insurer|developer|maker|operator|provider/i.test(j.extract)) return (wikiCache[name] = j);
    } catch { /* offline */ }
  }
  return (wikiCache[name] = null);
}

function keyStats(c, f) {
  const m = c.metrics || {};
  const fin = c.financials || {}, q = fin.quarterly || [];
  const ttm = (k) => (q.length >= 4 ? q.slice(-4).reduce((s, x) => (x[k] == null || s == null ? null : s + x[k]), 0) : null);
  const mcap = (m.marketCapitalization || c.profile?.mcap || 0) * 1e6;
  const rev = ttm('revenue'), ni = ttm('netIncome'), fcf = ttm('opCashFlow') != null ? ttm('opCashFlow') - (ttm('capex') || 0) : null;
  const groups = {
    Valuation: [['Market cap', big(mcap, '$')], ['Enterprise value', big(m.enterpriseValue != null ? m.enterpriseValue * 1e6 : null, '$')], ['P/E (trailing)', X(m.peTTM ?? m.peBasicExclExtraTTM)],
      ['Price / sales', X(m.psTTM)], ['Price / book', X(m.pbAnnual ?? m.pbQuarterly)], ['EV / EBITDA', X(m.evEbitdaTTM ?? m['currentEv/freeCashFlowTTM'])],
      ['FCF yield', P(fcf != null && mcap ? fcf / mcap * 100 : null)], ['Dividend yield', P(m.dividendYieldIndicatedAnnual ?? m.currentDividendYieldTTM, 2)]],
    Profitability: [['Gross margin', P(m.grossMarginTTM)], ['Operating margin', P(m.operatingMarginTTM)], ['Net margin', P(m.netProfitMarginTTM)],
      ['Return on equity', P(m.roeTTM)], ['Return on assets', P(m.roaTTM)], ['Revenue (12m)', big(rev, '$')], ['Net income (12m)', big(ni, '$')], ['Free cash flow (12m)', big(fcf, '$')]],
    Growth: [['Revenue growth (1y)', P(m.revenueGrowthTTMYoy)], ['EPS growth (1y)', P(m.epsGrowthTTMYoy)], ['Revenue growth (5y/yr)', P(m.revenueGrowth5Y)],
      ['EPS growth (5y/yr)', P(m.epsGrowth5Y)], ['Revenue growth (last qtr)', P(m.revenueGrowthQuarterlyYoy)], ['EPS growth (last qtr)', P(m.epsGrowthQuarterlyYoy)]],
    'Balance sheet': [['Current ratio', X(m.currentRatioQuarterly, 2)], ['Debt / equity', X(m['totalDebt/totalEquityQuarterly'], 2)], ['Interest cover', X(m.netInterestCoverageTTM)],
      ['Payout ratio', P(m.payoutRatioTTM)], ['Cash', big(q[q.length - 1]?.cash, '$')], ['Long-term debt', big(q[q.length - 1]?.longTermDebt, '$')]],
    'Trading': [['52-week high', num(m['52WeekHigh'] ?? f.hi52)], ['52-week low', num(m['52WeekLow'] ?? f.lo52)], [m.beta != null ? 'Beta (Finnhub, long-term)' : 'Beta (last 6 months)', num(m.beta ?? f.beta)],
      ['Avg volume 10d', m['10DayAverageTradingVolume'] ? `${num(m['10DayAverageTradingVolume'], 1)}M` : '–'], ['Avg volume 3m', m['3MonthAverageTradingVolume'] ? `${num(m['3MonthAverageTradingVolume'], 1)}M` : '–'],
      ['YTD return', P(m.ytdPriceReturnDaily)], ['1-year return', P(m['52WeekPriceReturnDaily'])], ['vs S&P (1y)', P(m['priceRelativeToS&P50052Week'])]],
  };
  return Object.entries(groups).map(([g, rows]) => `<div><div class="dim small" style="margin:10px 0 2px;font:500 10.5px var(--mono);letter-spacing:.1em;text-transform:uppercase">${g}</div>
    ${rows.map(([l, v]) => `<div class="row"><span>${l}</span><span>${v}</span></div>`).join('')}</div>`).join('');
}

async function vsSector(c) {
  let d, u;
  try { d = await lazy('companies', 'macro/companies.json'); u = await lazy('universe', 'macro/universe.json'); } catch { return ''; }
  const C = Object.fromEntries(d.cols.map((k, i) => [k, i]));
  const row = d.rows.find((r) => r[C.t] === c.t || r[C.t] === c.t.replace('.', '/'));
  if (!row) return '';
  const sec = u.sector?.[row[C.sector]] || {};
  const ks = [['pe', 'P/E', 'x', true], ['ps', 'Price / sales', 'x', true], ['evEbitda', 'EV / EBITDA', 'x', true], ['fcfYield', 'FCF yield', '%', false],
    ['grossMargin', 'Gross margin', '%', false], ['opMargin', 'Operating margin', '%', false], ['roe', 'Return on equity', '%', false], ['revGrowth', 'Revenue growth', '%', false],
    ['debtEquity', 'Debt / equity', 'x', true]];
  const fmt = (v, u) => (v == null ? '–' : u === '%' ? (Math.abs(v) > 9.99 ? `${v < 0 ? '< −999' : '> 999'}%` : `${(v * 100).toFixed(1)}%`) : (Math.abs(v) > 999 ? `${v < 0 ? '< −999' : '> 999'}x` : `${v.toFixed(1)}x`));
  // when the SEC yearly data lacks a figure (e.g. equity filed under another date), fall back to Finnhub's
  const m = c.metrics || {}, pc = (x) => (x == null ? null : x / 100);
  const FB = { pe: m.peTTM, ps: m.psTTM, roe: pc(m.roeTTM), grossMargin: pc(m.grossMarginTTM), opMargin: pc(m.operatingMarginTTM), revGrowth: pc(m.revenueGrowthTTMYoy),
    debtEquity: m['totalDebt/totalEquityQuarterly'] ?? m['totalDebt/totalEquityAnnual'] };
  const val = (k) => row[C[k]] ?? FB[k] ?? null;
  return card(`Valuation vs ${esc(row[C.sector])} sector <span class="small dim" style="text-transform:none;letter-spacing:0">last full fiscal year</span> ${help('This company vs the median company in its sector (all US-listed companies, SEC data). Uses each company\'s last full fiscal year (annual report) at today\'s market value, so it can differ from Key statistics, which uses the last 12 months. Green = better than the sector for that measure.')}`,
    table([{ h: 'Measure', f: (k) => k[1] }, { h: esc(c.t), r: 1, f: (k) => `<b>${fmt(val(k[0]), k[2])}</b>` }, { h: 'Sector median', r: 1, f: (k) => fmt(sec[k[0]]?.med, k[2]) },
      { h: '', r: 1, f: (k) => { const a = val(k[0]), b = sec[k[0]]?.med; if (a == null || b == null) return ''; const better = k[3] ? a < b : a > b; return `<span class="${better ? 'up' : 'dn'} small">${better ? 'better' : 'worse'}</span>`; } }], ks));
}

// ---------------------------------------------------------------- before you trade (pre-trade checklist)
// Facts only, no advice: what is coming, how much it normally moves, what moves with it, fresh filings, insiders, where price sits.
async function preTrade(c, f) {
  const t = c.t, today = nyToday(), sess = upcomingSession(), soon = sessionsAhead(sess, 3);
  const [cal, ds, cor] = await Promise.all([lazy('calendar', 'calendar.json').catch(() => null), lazy('outlookStocks', 'outlook_stocks.json').catch(() => null), lazy('corr', 'correlations.json').catch(() => null)]);
  const x = ds?.stocks?.[t] || {}, rows = [];
  const dot = (k) => `<i class="pt-dot ${k}"></i>`;
  // 1) next event for this stock, and market-wide high-impact events in the next 3 sessions
  const evs = (cal?.events || []).filter((e) => e.date >= today && e.certainty !== 'possible');
  const mine = evs.find((e) => (e.tickers || []).includes(t));
  const nx = x.earn?.next;
  if (nx?.date && (!mine || nx.date <= mine.date) && nx.k) rows.push([nx.k <= 3 ? 'warn' : nx.k <= 10 ? 'watch' : 'ok', 'Earnings', `${esc(dayName(nx.date, { year: false }))}${/after|amc/i.test(nx.when || '') ? ' after the close' : /before|bmo/i.test(nx.when || '') ? ' before the open' : ''}${nx.est ? ' <span class="dim">(estimated)</span>' : ''} · ${nx.k === 1 ? '<b class="warm">reacts next session</b>' : `${nx.k} sessions away`}${x.earn?.summ?.medAbs ? ` · usual reaction ±${num(x.earn.summ.medAbs * 100, 1)}%` : ''}`]);
  else if (mine) rows.push([mine.date <= soon ? 'warn' : 'watch', 'Next event', `<a href="#/calendar">${esc(mine.title)}</a> · ${esc(dayName(mine.date, { year: false }))}${mine.nyTime ? ` · ${bothWall(mine.date, mine.nyTime)}` : ''}`]);
  const mkt = evs.filter((e) => e.impact === 'high' && e.date <= soon && !(e.tickers || []).length).slice(0, 3);
  rows.push([mkt.length ? 'watch' : 'ok', 'Market events', mkt.length ? mkt.map((e) => `<a href="#/calendar">${esc(e.title.replace(/\s*\(.*?\)\s*$/, ''))}</a> <span class="dim">${e.nyTime ? bothWall(e.date, e.nyTime) : esc(dayName(e.date, { year: false }))}</span>`).join(' · ') : 'No high-impact data or Fed events in the next 3 sessions']);
  const idx = evs.filter((e) => /rebalance|reconstitution|witching|options expiry/i.test(e.title) && e.date <= sessionsAhead(sess, 5))[0];
  if (idx) rows.push(['watch', 'Busy close', `<a href="#/calendar">${esc(idx.title)}</a> · ${esc(dayName(idx.date, { year: false }))}: expect heavy volume at 16:00 NY / 22:00 Spain`]);
  // 2) how much it normally moves
  if (f?.atrPct != null || x.range?.move != null) rows.push([(x.range?.pctile || 0) >= 0.8 ? 'watch' : 'ok', 'Normal move', `${x.range?.move != null ? `next session ±${num(x.range.move * 100, 1)}% open to close${x.range.word ? ` (${esc(x.range.word)})` : ''}` : ''}${f?.atrPct != null ? ` · daily range (ATR 14) ${num(f.atr, 2)} = ${num(f.atrPct, 1)}% of price` : ''} · <a href="#/tools">size the position</a>`]);
  // 3) what moves with it
  const o = cor?.order || [], i = o.indexOf(t);
  if (i >= 0) {
    const row = cor.matrix[i], pairs = o.map((u, j) => [u, row[j]]).filter(([u]) => u !== t && u !== 'SPY' && u !== 'QQQ').sort((a, b) => b[1] - a[1]).slice(0, 3);
    const spy = row[o.indexOf('SPY')], qqq = row[o.indexOf('QQQ')];
    rows.push(['ok', 'Moves with', `${pairs.map(([u, r]) => `${tk(u)} <span class="dim">${num(r, 2)}</span>`).join(' · ')}${spy != null ? ` · S&P 500 <span class="dim">${num(spy, 2)}</span>` : ''}${qqq != null ? ` · Nasdaq 100 <span class="dim">${num(qqq, 2)}</span>` : ''} <a href="#/corr" class="dim small">(60 days)</a>`]);
  }
  // 4) fresh primary-source filings (company's own SEC filings, last 5 days)
  const cut = (d) => { const z = new Date(d + 'T12:00:00Z'); z.setUTCDate(z.getUTCDate() - 5); return z.toISOString().slice(0, 10); };
  const fresh = (c.filings || []).filter((g) => g.date >= cut(today) && !/^(4|3|5|144|SC 13G.*)$/.test(g.form)).slice(0, 3);
  const late = fresh.some((g) => /^NT /.test(g.form));
  rows.push([late ? 'warn' : fresh.length ? 'watch' : 'ok', 'New filings', fresh.length ? fresh.map((g) => `<a href="${esc(g.url)}" target="_blank" rel="noopener">${esc(g.form)}</a> <span class="dim">${esc(dayName(g.date, { year: false }))}${/^NT /.test(g.form) ? ' · late-filing notice' : g.items ? ` · items ${esc(g.items)}` : ''}</span>`).join(' · ') : `None in the last 5 days <a href="#/c/${encodeURIComponent(t)}/filings" class="dim small">(all filings)</a>`]);
  // 5) insiders, last 30 days (unplanned trades only count as a signal)
  const c30 = (() => { const z = new Date(today + 'T12:00:00Z'); z.setUTCDate(z.getUTCDate() - 30); return z.toISOString().slice(0, 10); })();
  const ins = (c.insiderTxns || []).filter((q) => q.date >= c30);
  const buys = ins.filter((q) => q.code === 'P'), sells = ins.filter((q) => q.code === 'S' && !q.plan), planned = ins.filter((q) => q.code === 'S' && q.plan);
  const sum = (a) => a.reduce((s2, q) => s2 + (q.value || 0), 0);
  rows.push([buys.length ? 'good' : sells.length ? 'watch' : 'ok', 'Insiders (30 days)', `${buys.length ? `<b class="up">${buys.length} buy${buys.length > 1 ? 's' : ''} $${big(sum(buys))}</b>` : 'no buys'} · ${sells.length ? `<span class="dn">${sells.length} unplanned sale${sells.length > 1 ? 's' : ''} $${big(sum(sells))}</span>` : 'no unplanned sales'}${planned.length ? ` · <span class="dim">${planned.length} pre-planned sale${planned.length > 1 ? 's' : ''}</span>` : ''} <a href="#/c/${encodeURIComponent(t)}/insiders" class="dim small">(details)</a>`]);
  // 6) where the price sits
  if (f?.last != null) {
    const above = [['20', f.vsSma20], ['50', f.vsSma50], ['200', f.vsSma200]].filter(([, v]) => v != null);
    const up = above.filter(([, v]) => v > 0).length;
    rows.push([up === above.length ? 'good' : up === 0 ? 'warn' : 'watch', 'Trend', `${above.map(([n, v]) => `${n}-day avg <span class="${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '+' : ''}${num(v, 1)}%</span>`).join(' · ')}${f.rsi != null ? ` · RSI ${num(f.rsi, 0)}${f.rsi >= 70 ? ' <span class="warm">(stretched up)</span>' : f.rsi <= 30 ? ' <span class="warm">(stretched down)</span>' : ''}` : ''}${f.fromHi52 != null ? ` · ${num(f.fromHi52, 0)}% from 52w high` : ''}`]);
  }
  if (x.events?.volSpike?.p != null) {
    const v = x.events.volSpike, r = v.base ? v.p / v.base : 1;
    rows.push([r >= 1.5 ? 'watch' : 'ok', 'Volume spike odds', `${num(v.p * 100, 0)}% next session <span class="dim">(usual ${num(v.base * 100, 0)}%)</span> · last session ${f?.rvol != null ? `${num(f.rvol, 1)}x normal volume` : ''}`]);
  }
  return card(`Before you trade ${esc(t)} ${help('A quick checklist built from the site\'s own data: what is coming, how much the stock normally moves, what moves with it, fresh SEC filings, insider trades and where the price sits. Facts only, not advice. Yellow = worth a look, red = handle with care.')}`,
    `<div class="pt-list">${rows.map(([k, l, v]) => `<div class="pt-row">${dot(k)}<span class="pt-l">${l}</span><span class="pt-v">${v}</span></div>`).join('')}</div>`, 'tight pretrade');
}

export async function cOverview(body, c, f) {
  await lazy('graph', 'graph.json').catch(() => null);
  const rels = groupRels(c);
  const tAlerts = allAlerts().filter((a) => a.t === c.t).slice(0, 8);
  const recs = (c.recs || [])[0];
  const pr = c.profile || {};
  const ceo = (c.people || []).find((p) => /chief executive|ceo/i.test(p.title || ''));
  const eh = (c.earningsHist || []).slice().reverse();
  body.innerHTML = `<div id="pchart"></div>${factorTiles(f)}
    ${card(`Key statistics <span class="small dim" style="text-transform:none;letter-spacing:0">last 12 months</span> ${help('Mostly from Finnhub: trailing 12 months (the last four quarters) and today\'s price. The Valuation vs sector card below uses the last full fiscal year instead, so the same ratio can differ.')}`, `<div class="statgrid5">${keyStats(c, f)}</div>`)}
    <div id="ptcard"></div>
    <div id="olcard"></div>
    <div class="cols2e">
      ${card('Profile', `<div class="profile" id="wiki"><p class="dim">Loading description…</p></div>
        <div class="statgrid">${[['Industry', esc(pr.industry || pr.sicDescription || '–')], ['SEC industry code', esc(`${pr.sic || ''} ${pr.sicDescription || ''}`)],
          ['CEO', ceo ? person(ceo.cik, ceo.name) : '–'], ['Headquarters', esc([pr.city, pr.stateOrCountry].filter(Boolean).join(', ') || (pr.address || '').split(',').slice(-2).join(',') || '–')],
          ['Listed on', esc((pr.exchanges || []).join(', ') || '–')], ['Public since', esc(pr.ipo || '–')], ['Fiscal year ends', pr.fiscalYearEnd ? `${pr.fiscalYearEnd.slice(2)}/${pr.fiscalYearEnd.slice(0, 2)}` : '–'],
          ['Incorporated in', esc(pr.stateOfIncorporation || '–')], ['Phone', esc(pr.phone || '–')], ['Website', pr.weburl ? `<a href="${esc(pr.weburl)}" target="_blank" rel="noopener">${esc(pr.weburl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))} ↗</a>` : '–'],
          ['Directors & officers', `${(c.people || []).filter((p) => p.director || p.officer).length} <a href="#/c/${encodeURIComponent(c.t)}/people">see all</a>`], ['SEC filer id', esc(pr.cik || '')]]
          .map(([l, v]) => `<div class="row"><span>${l}</span><span>${v}</span></div>`).join('')}</div>`)}
      <div id="vssector"></div>
    </div>
    <div class="cols2e">
      ${card(`Earnings: actual vs expected EPS ${help('Bars = earnings per share the company reported; the line = what analysts expected. Green text = beat.')}`,
        eh.length ? groupBars(eh.map((e) => `Q${e.quarter} ${String(e.year).slice(2)}`), [{ name: 'Expected', color: 'rgba(255,255,255,.25)', values: eh.map((e) => e.estimate) }, { name: 'Actual', color: ACC, values: eh.map((e) => e.actual) }], { h: 150, fmt: (v) => v.toFixed(2) })
          + `<div class="small" style="margin-top:6px">${eh.map((e) => `<span class="pill">Q${e.quarter}: <span class="${(e.surprisePercent || 0) >= 0 ? 'up' : 'dn'}">${(e.surprisePercent || 0) >= 0 ? 'beat' : 'miss'} ${num(e.surprisePercent, 1)}%</span></span>`).join('')}</div>` : '<div class="dim small">No earnings history yet</div>')}
      ${card('Analysts', recs ? recBar(recs) + `<div style="margin-top:12px">${groupBars((c.recs || []).slice().reverse().map((r) => r.period.slice(5, 7) + '/' + r.period.slice(2, 4)),
        [{ name: 'Buy', color: UP, values: (c.recs || []).slice().reverse().map((r) => r.strongBuy + r.buy) }, { name: 'Hold', color: 'rgba(255,255,255,.3)', values: (c.recs || []).slice().reverse().map((r) => r.hold) },
          { name: 'Sell', color: DN, values: (c.recs || []).slice().reverse().map((r) => r.sell + r.strongSell) }], { h: 120, fmt: (v) => String(v) })}</div>` : '<div class="dim">No data</div>', 'tight')}
    </div>
    <div class="cols2e">
      ${card('Connections', rels || '<div class="dim">No mapped connections yet</div>', 'tight')}
      ${card('Recent alerts', tAlerts.map((a) => alertItem(a)).join('') || '<div class="dim">None</div>', 'tight')}
    </div><div id="pastcalls"></div>`;
  pastCalls(c.t).then((h) => { const el = body.querySelector('#pastcalls'); if (el) el.innerHTML = h; });
  stockOutlookCard(c.t).then((h) => { const el = body.querySelector('#olcard'); if (el) el.innerHTML = h; }).catch(() => {});
  preTrade(c, f).then((h) => { const el = body.querySelector('#ptcard'); if (el) el.innerHTML = h; }).catch((e) => console.warn('pre-trade', e));
  priceChart(body.querySelector('#pchart'), c.t, { events: () => chartEvents(c) });
  vsSector(c).then((h) => { const el = body.querySelector('#vssector'); if (el) el.innerHTML = h; });
  wiki(pr.name ? (c.name || pr.name) : c.name).then((w) => {
    const el = body.querySelector('#wiki'); if (!el) return;
    el.innerHTML = w ? `<p>${esc(w.extract)}</p><p class="small"><a href="${esc(w.content_urls?.desktop?.page || '#')}" target="_blank" rel="noopener">Wikipedia ↗</a></p>` : '<p class="dim small">No description found.</p>';
  });
}

// ---------------------------------------------------------------- financial statements
// [key, label, kind, sign, explanation]. kind: line | sub (subtotal) | tot (total) | sec (section) | calc (derived) ; sign: + / − shown in front
const IS = [
  ['§', 'Revenue'],
  ['revenue', 'Revenue (sales)', 'sub', '', 'Everything customers paid for products and services in the period. The "top line".'],
  ['costOfRevenue', 'Cost of revenue', 'line', '−', 'Direct cost of making what was sold: materials, factories, hosting, shipping.'],
  ['grossProfit', 'Gross profit', 'sub', '=', 'Revenue minus cost of revenue. What is left to pay for running the business.', 'revenue'],
  ['§', 'Operating expenses'],
  ['rnd', 'Research & development', 'line', '−', 'Spending on new products and technology.'],
  ['sga', 'Selling, general & admin', 'line', '−', 'Sales teams, marketing, management, offices, lawyers.'],
  ['_otherOp', 'Other operating items', 'calc', '±', 'Anything else between gross profit and operating income (calculated so the statement adds up).'],
  ['operatingIncome', 'Operating income (EBIT)', 'sub', '=', 'Profit from the core business before interest and tax.', 'revenue'],
  ['§', 'Below the line'],
  ['interestExpense', 'Interest expense', 'line', '−', 'Cost of the company\'s debt.'],
  ['_otherNonOp', 'Other income / expense', 'calc', '±', 'Interest earned on cash, investment gains/losses, currency effects (calculated).'],
  ['pretaxIncome', 'Income before tax', 'sub', '=', 'Profit before the tax bill.'],
  ['incomeTax', 'Income tax', 'line', '−', 'Tax expense for the period.', null, 'pretaxIncome', 'Effective tax rate'],
  ['netIncome', 'Net income', 'tot', '=', 'The "bottom line": profit that belongs to shareholders.', 'revenue'],
  ['§', 'Per share & extras'],
  ['eps', 'EPS (diluted)', 'line', '', 'Net income divided by all shares including options. The number analysts compare to expectations.', null, null, null, 'eps'],
  ['sharesDiluted', 'Diluted shares (weighted)', 'line', '', 'Average number of shares, counting options and convertibles. Falling = buybacks.', null, null, null, 'shares'],
  ['_ebitda', 'EBITDA', 'calc', '', 'Operating income + depreciation & amortisation. A rough cash-profit measure used for valuation.', 'revenue'],
];
const BS = [
  ['§', 'Assets: what the company owns'],
  ['cash', 'Cash & equivalents', 'line', '', 'Money in the bank and very short-term deposits.'],
  ['shortInvest', 'Short-term investments', 'line', '', 'Treasury bills, bonds and other investments maturing within a year.'],
  ['receivables', 'Accounts receivable', 'line', '', 'Money customers still owe for things already delivered.'],
  ['inventory', 'Inventory', 'line', '', 'Products and materials not yet sold.'],
  ['_otherCA', 'Other current assets', 'calc', '', 'Prepaid expenses and other items (calculated).'],
  ['curAssets', 'Total current assets', 'sub', '', 'Assets that turn into cash within a year.'],
  ['ppe', 'Property, plant & equipment', 'line', '', 'Factories, data centres, buildings, machines, after depreciation.'],
  ['goodwill', 'Goodwill', 'line', '', 'The premium paid above fair value when buying other companies.'],
  ['intangibles', 'Other intangible assets', 'line', '', 'Patents, brands, customer lists bought in acquisitions.'],
  ['_otherNCA', 'Other long-term assets', 'calc', '', 'Long-term investments, deferred tax, leases (calculated).'],
  ['assets', 'Total assets', 'tot', '', 'Everything the company owns.'],
  ['§', 'Liabilities: what it owes'],
  ['payables', 'Accounts payable', 'line', '', 'Bills owed to suppliers.'],
  ['deferredRev', 'Deferred revenue', 'line', '', 'Cash received for things not yet delivered (e.g. subscriptions).'],
  ['shortDebt', 'Short-term debt', 'line', '', 'Borrowings due within a year.'],
  ['_otherCL', 'Other current liabilities', 'calc', '', 'Accrued wages, taxes and other short-term obligations (calculated).'],
  ['curLiab', 'Total current liabilities', 'sub', '', 'Obligations due within a year.'],
  ['longTermDebt', 'Long-term debt', 'line', '', 'Bonds and loans due after more than a year.'],
  ['_otherNCL', 'Other long-term liabilities', 'calc', '', 'Leases, pensions, deferred tax (calculated).'],
  ['liabilities', 'Total liabilities', 'sub', '', 'Everything the company owes.'],
  ['§', 'Shareholders\' equity: what belongs to owners'],
  ['retained', 'Retained earnings', 'line', '', 'All past profits kept in the business (not paid out).'],
  ['_otherEq', 'Paid-in capital & other', 'calc', '', 'Money raised from shareholders, minus buybacks, plus other items (calculated).'],
  ['equity', 'Total shareholders\' equity', 'sub', '', 'Assets minus liabilities: the accounting value of the owners\' stake ("book value").'],
  ['liabEquity', 'Total liabilities + equity', 'tot', '', 'Always equals total assets. That is why it\'s called a balance sheet.'],
];
const CF = [
  ['§', 'Operating activities: cash from the business'],
  ['netIncome', 'Net income', 'line', '', 'Starting point: the profit from the income statement.'],
  ['dna', 'Depreciation & amortisation', 'line', '+', 'A cost on paper but no cash left the building this period, so it is added back.'],
  ['sbc', 'Stock-based compensation', 'line', '+', 'Employees paid in shares: a real cost to owners (dilution) but not cash, so added back.'],
  ['_wc', 'Working capital & other', 'calc', '±', 'Changes in receivables, inventory, payables etc. (calculated).'],
  ['opCashFlow', 'Cash from operations', 'sub', '=', 'Cash the business actually generated.'],
  ['§', 'Investing activities'],
  ['capex', 'Capital expenditure', 'line', '−', 'Spending on factories, data centres, equipment.'],
  ['acquisitions', 'Acquisitions', 'line', '−', 'Cash paid to buy other companies.'],
  ['_otherInv', 'Investments & other', 'calc', '±', 'Buying/selling securities and other items (calculated).'],
  ['investCashFlow', 'Cash from investing', 'sub', '=', 'Usually negative: money put back into the business.'],
  ['§', 'Financing activities'],
  ['buybacks', 'Share buybacks', 'line', '−', 'Cash used to buy back the company\'s own shares.'],
  ['dividendsPaid', 'Dividends paid', 'line', '−', 'Cash paid to shareholders.'],
  ['debtIssued', 'New debt raised', 'line', '+', 'Cash borrowed.'],
  ['debtRepaid', 'Debt repaid', 'line', '−', 'Loans and bonds paid back.'],
  ['_otherFin', 'Other financing', 'calc', '±', 'Share issuance, option exercises, leases (calculated).'],
  ['finCashFlow', 'Cash from financing', 'sub', '=', 'Net cash to/from shareholders and lenders.'],
  ['§', 'The number investors care about'],
  ['_fcf', 'Free cash flow', 'tot', '=', 'Cash from operations minus capital expenditure: cash the company could hand back to owners.', 'revenue'],
];

function derive(p) {
  const v = (k) => p[k] ?? null, n = (k) => p[k] ?? 0, has = (...ks) => ks.every((k) => p[k] != null);
  const d = { ...p };
  if (d.grossProfit == null && has('revenue', 'costOfRevenue')) d.grossProfit = d.revenue - d.costOfRevenue;
  if (d.costOfRevenue == null && has('revenue', 'grossProfit')) d.costOfRevenue = d.revenue - d.grossProfit;
  if (has('operatingIncome')) d._otherOp = d.grossProfit != null ? -(d.grossProfit - n('rnd') - n('sga') - d.operatingIncome) : null;
  if (d._otherOp != null && Math.abs(d._otherOp) < 1) d._otherOp = 0;
  if (has('pretaxIncome', 'operatingIncome')) d._otherNonOp = d.pretaxIncome - d.operatingIncome + n('interestExpense');
  if (has('operatingIncome', 'dna')) d._ebitda = d.operatingIncome + d.dna;
  if (has('curAssets')) d._otherCA = d.curAssets - n('cash') - n('shortInvest') - n('receivables') - n('inventory');
  if (has('assets', 'curAssets')) d._otherNCA = d.assets - d.curAssets - n('ppe') - n('goodwill') - n('intangibles');
  if (has('curLiab')) d._otherCL = d.curLiab - n('payables') - n('deferredRev') - n('shortDebt');
  if (d.liabilities == null && has('liabEquity', 'equity')) d.liabilities = d.liabEquity - d.equity;
  if (d.liabEquity == null && has('liabilities', 'equity')) d.liabEquity = d.liabilities + d.equity;
  if (has('liabilities', 'curLiab')) d._otherNCL = d.liabilities - d.curLiab - n('longTermDebt');
  if (has('equity')) d._otherEq = d.equity - n('retained');
  if (has('opCashFlow', 'netIncome')) d._wc = d.opCashFlow - d.netIncome - n('dna') - n('sbc');
  if (has('investCashFlow')) d._otherInv = d.investCashFlow + n('capex') + n('acquisitions');
  if (has('finCashFlow')) d._otherFin = d.finCashFlow + n('buybacks') + n('dividendsPaid') - n('debtIssued') + n('debtRepaid');
  if (has('opCashFlow')) d._fcf = d.opCashFlow - n('capex');
  return d;
}

const RATIOS = [
  ['§', 'Margins: how much of each $ of sales is kept'],
  ['Gross margin', (d) => d.grossProfit / d.revenue, '%', 'Gross profit ÷ revenue'],
  ['Operating margin', (d) => d.operatingIncome / d.revenue, '%', 'Operating income ÷ revenue'],
  ['Net margin', (d) => d.netIncome / d.revenue, '%', 'Net income ÷ revenue'],
  ['Free cash flow margin', (d) => d._fcf / d.revenue, '%', 'Free cash flow ÷ revenue'],
  ['R&D intensity', (d) => d.rnd / d.revenue, '%', 'R&D ÷ revenue'],
  ['Stock comp / revenue', (d) => d.sbc / d.revenue, '%', 'Stock-based compensation ÷ revenue'],
  ['§', 'Returns: how well capital is used'],
  ['Return on equity (ROE)', (d, a) => d.netIncome * a / d.equity, '%', 'Net income ÷ equity (annualised)'],
  ['Return on assets (ROA)', (d, a) => d.netIncome * a / d.assets, '%', 'Net income ÷ total assets (annualised)'],
  ['Asset turnover', (d, a) => d.revenue * a / d.assets, 'x', 'Revenue ÷ assets: sales produced per $ of assets'],
  ['§', 'Safety: can it pay its bills?'],
  ['Current ratio', (d) => d.curAssets / d.curLiab, 'x', 'Current assets ÷ current liabilities. Above 1 = short-term bills covered'],
  ['Quick ratio', (d) => ((d.cash || 0) + (d.shortInvest || 0) + (d.receivables || 0)) / d.curLiab, 'x', '(Cash + investments + receivables) ÷ current liabilities'],
  ['Debt / equity', (d) => ((d.longTermDebt || 0) + (d.shortDebt || 0)) / d.equity, 'x', 'Total debt ÷ equity'],
  ['Net cash (debt)', (d) => (d.cash || 0) + (d.shortInvest || 0) - (d.longTermDebt || 0) - (d.shortDebt || 0), '$', 'Cash + investments − all debt. Positive = more cash than debt'],
  ['Interest cover', (d) => d.operatingIncome / d.interestExpense, 'x', 'Operating income ÷ interest. How many times profits cover interest'],
  ['§', 'Shareholder returns'],
  ['Effective tax rate', (d) => d.incomeTax / d.pretaxIncome, '%', 'Income tax ÷ pre-tax income'],
  ['Cash returned to owners', (d) => (d.buybacks || 0) + (d.dividendsPaid || 0), '$', 'Buybacks + dividends'],
  ['Payout of free cash flow', (d) => ((d.buybacks || 0) + (d.dividendsPaid || 0)) / d._fcf, '%', '(Buybacks + dividends) ÷ free cash flow'],
];

let finState = { per: 'annual', stmt: 'is', pick: 'revenue', pct: true };

// ---------------------------------------------------------------- 10-minute earnings check (Financials tab)
// The latest quarter in SEC data against the same quarter a year earlier: the few numbers worth checking after a report.
async function earnCheck(c) {
  const q = (c.financials?.quarterly || []).filter((x) => x.revenue != null);
  if (q.length < 5) return '';
  const L = q[q.length - 1], Y = q[q.length - 5], P0 = q[q.length - 2];
  const chg = (a, b) => (a != null && b ? ((a - b) / Math.abs(b)) * 100 : null);
  const mg = (x, k) => (x[k] != null && x.revenue ? (x[k] / x.revenue) * 100 : null);
  const sg = (v, d = 1) => (v == null ? '–' : `<span class="${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '+' : ''}${num(v, d)}%</span>`);
  const pp = (v) => (v == null ? '–' : `<span class="${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '+' : ''}${num(v, 1)} pts</span>`);
  const rows = [];
  const eh = (c.earningsHist || [])[0];
  if (eh?.actual != null) {
    const s2 = eh.surprisePercent;
    rows.push([s2 >= 0 ? 'good' : 'warn', 'EPS vs expected', `Q${eh.quarter} ${eh.year}: <b>${num(eh.actual, 2)}</b> vs ${num(eh.estimate, 2)} expected · ${s2 >= 0 ? `<span class="up">beat ${num(s2, 1)}%</span>` : `<span class="dn">missed ${num(-s2, 1)}%</span>`}`]);
  }
  const ry = chg(L.revenue, Y.revenue), rq = chg(L.revenue, P0.revenue), ry0 = q.length >= 6 ? chg(P0.revenue, q[q.length - 6].revenue) : null;
  rows.push([ry == null ? 'ok' : ry < 0 ? 'warn' : ry0 != null && ry < ry0 - 5 ? 'watch' : 'good', 'Sales growth', `${sg(ry)} vs a year ago · ${sg(rq)} vs the quarter before${ry0 != null ? ` · <span class="dim">previous quarter grew ${num(ry0, 1)}% a year</span>` : ''}`]);
  const gmL = mg(L, 'grossProfit'), gmY = mg(Y, 'grossProfit'), omL = mg(L, 'operatingIncome'), omY = mg(Y, 'operatingIncome');
  if (gmL != null) rows.push([gmY != null && gmL < gmY - 2 ? 'watch' : 'ok', 'Gross margin', `${num(gmL, 1)}% · ${pp(gmY != null ? gmL - gmY : null)} vs a year ago`]);
  if (omL != null) rows.push([omY != null && omL < omY - 3 ? 'watch' : omL < 0 ? 'warn' : 'ok', 'Operating margin', `${num(omL, 1)}% · ${pp(omY != null ? omL - omY : null)} vs a year ago`]);
  const iy = chg(L.inventory, Y.inventory), ay = chg(L.receivables, Y.receivables);
  if (iy != null || ay != null) {
    const flag = ry != null && ((iy != null && iy > ry + 15) || (ay != null && ay > ry + 15));
    rows.push([flag ? 'watch' : 'ok', 'Stock & unpaid bills', `inventory ${sg(iy, 0)} · receivables ${sg(ay, 0)} vs sales ${sg(ry, 0)} a year${flag ? ' <span class="warm">(growing faster than sales)</span>' : ''}`]);
  }
  const lastCF = [...q].reverse().find((x) => x.opCashFlow != null && x.netIncome != null);
  if (lastCF) {
    const fcf = lastCF.opCashFlow - (lastCF.capex || 0), r = lastCF.netIncome ? lastCF.opCashFlow / lastCF.netIncome : null;
    rows.push([r != null && r < 0.8 && lastCF.netIncome > 0 ? 'watch' : 'ok', 'Cash vs profit', `cash from operations ${big(lastCF.opCashFlow, '$')} vs profit ${big(lastCF.netIncome, '$')}${r != null ? ` (${num(r, 2)}×)` : ''} · free cash flow ${big(fcf, '$')} <span class="dim">(${esc(qLabel(lastCF.end))})</span>`]);
  }
  const sh = chg(L.sharesDiluted, Y.sharesDiluted);
  if (sh != null) rows.push([sh > 2 ? 'watch' : 'ok', 'Share count', `${sg(sh)} in a year ${sh > 2 ? '<span class="warm">(dilution: each share owns less)</span>' : sh < -0.5 ? '<span class="dim">(buybacks)</span>' : ''}`]);
  const cashT = (L.cash || 0) + (L.shortInvest || 0), debt = (L.shortDebt || 0) + (L.longTermDebt || 0);
  if (cashT || debt) rows.push([debt > cashT * 3 ? 'watch' : 'ok', 'Cash vs debt', `cash and short-term investments ${big(cashT, '$')} · debt ${big(debt, '$')}`]);
  try {
    const o = await lazy(`ol_${c.t}`, `outlook/${safe(c.t)}.json`), r = [...(o?.earnings?.rows || [])].sort((a, b) => (b.d || '').localeCompare(a.d || ''))[0];
    if (r) rows.push([Math.abs(r.day) >= 0.05 ? 'watch' : 'ok', 'Price reaction', `${esc(dayName(r.d, { year: false }))}: ${pct(r.day * 100, 1)} (opened ${pct(r.gap * 100, 1)})${r.vol ? ` on ${num(r.vol, 1)}× normal volume` : ''}`]);
  } catch { /* no reaction history */ }
  const rep = (c.filings || []).find((g) => /^10-[QK]$/.test(g.form));
  const behind = eh?.period && (new Date(eh.period) - new Date(L.end)) / 864e5 > 45;
  return `<section class="card tight pretrade"><h3>10-minute earnings check <span class="small dim" style="text-transform:none;letter-spacing:0">quarter ending ${esc(dayName(L.end))} vs a year earlier</span> ${help('The handful of numbers worth checking after a report, from the company\'s own SEC filings: did it beat, is growth speeding up or slowing, are margins holding, is cash coming in like the profits say, are shares being diluted. Yellow = worth a look.')}</h3>
    ${behind ? `<p class="small warm" style="margin:0 0 6px">The newest report is not in the SEC numbers yet${(c.filings || []).some((g) => /^NT 10-/.test(g.form)) ? ' (the company filed a late-filing notice)' : ''}; the lines below use the last quarter that is.</p>` : ''}
    <div class="pt-list">${rows.map(([k, l, v]) => `<div class="pt-row"><i class="pt-dot ${k}"></i><span class="pt-l">${l}</span><span class="pt-v">${v}</span></div>`).join('')}</div>
    ${rep ? `<p class="small dim" style="margin:8px 0 0">Source: <a href="${esc(rep.url)}" target="_blank" rel="noopener">${esc(rep.form)} filed ${esc(dayName(rep.date, { year: true }))} ↗</a></p>` : ''}</section>`;
}

export async function cFin(body, c) {
  const fin = c.financials || {};
  if (!(fin.quarterly || []).length && !(fin.annual || []).length) { body.innerHTML = '<div class="dim pad">No XBRL financial data from the SEC yet.</div>'; return; }
  const ECK = { html: await earnCheck(c).catch(() => '') };
  const draw = () => {
    const raw = finState.per === 'annual' ? (fin.annual || []).slice(-5) : (fin.quarterly || []).slice(-8);
    const all = (finState.per === 'annual' ? fin.annual : fin.quarterly) || [];
    const P_ = raw.map(derive);
    const lab = (x) => (finState.per === 'annual' ? fyLabel(x.end) : qLabel(x.end));
    const yoyOf = (k, i) => {
      const idx = all.length - raw.length + i, back = finState.per === 'annual' ? 1 : 4;
      const prev = all[idx - back] ? derive(all[idx - back])[k] : null, cur = P_[i][k];
      return prev && cur != null ? (cur - prev) / Math.abs(prev) * 100 : null;
    };
    const fmtCell = (k, v, kind) => {
      if (v == null || isNaN(v)) return '<span class="dim">–</span>';
      if (kind === 'eps') return v < 0 ? `<span class="neg">(${Math.abs(v).toFixed(2)})</span>` : v.toFixed(2);
      if (kind === 'shares') return fmtBig(v);
      const s = fmtBig(Math.abs(v));
      return v < 0 ? `<span class="neg">(${s})</span>` : s;
    };
    const stmtRows = (def) => def.map((r) => {
      if (r[0] === '§') return `<tr class="sec"><td colspan="${raw.length + 2}">${esc(r[1])}</td></tr>`;
      const [k, l, kind, sign, tip, pctOf, rateOf, rateLabel, fk] = r;
      if (!P_.some((p) => p[k] != null && p[k] !== 0)) return '';
      const cls = kind === 'sub' ? 'sub' : kind === 'tot' ? 'tot' : 'ind1';
      const vals = P_.map((p) => p[k]);
      const yoy = yoyOf(k, raw.length - 1);
      let out = `<tr class="${cls} ${k === finState.pick ? 'picked' : ''} ${k === '_fcf' || k === 'netIncome' ? 'key' : ''}" data-k="${k}"><td><span class="op">${sign || ''}</span>${esc(l)} ${tip ? `<span class="help" tabindex="0" data-tip="${esc(tip)}">i</span>` : ''}</td>
        ${vals.map((v) => `<td>${fmtCell(k, v, fk)}</td>`).join('')}<td class="tr">${yoy == null ? '' : `<span class="${yoy >= 0 ? 'up' : 'dn'} small">${yoy >= 0 ? '+' : ''}${yoy.toFixed(0)}%</span>`}</td></tr>`;
      if (finState.pct && pctOf) out += `<tr class="pctrow"><td>${esc(l.split(' (')[0])} margin</td>${P_.map((p) => `<td>${p[k] != null && p[pctOf] ? (p[k] / p[pctOf] * 100).toFixed(1) + '%' : ''}</td>`).join('')}<td></td></tr>`;
      if (finState.pct && rateOf) out += `<tr class="pctrow"><td>${esc(rateLabel)}</td>${P_.map((p) => `<td>${p[k] != null && p[rateOf] ? (p[k] / p[rateOf] * 100).toFixed(1) + '%' : ''}</td>`).join('')}<td></td></tr>`;
      return out;
    }).join('');
    const ann = finState.per === 'annual' ? 1 : 4;
    const ratioRows = RATIOS.map((r) => {
      if (r[0] === '§') return `<tr class="sec"><td colspan="${raw.length + 2}">${esc(r[1])}</td></tr>`;
      const [l, fn, u, how] = r;
      const vals = P_.map((d) => { try { const v = fn(d, ann); return isFinite(v) ? v : null; } catch { return null; } });
      if (!vals.some((v) => v != null)) return '';
      return `<tr class="ind1"><td>${esc(l)} <span class="help" tabindex="0" data-tip="${esc(how)}">i</span></td>${vals.map((v) => `<td>${v == null ? '<span class="dim">–</span>' : u === '%' ? `${(v * 100).toFixed(1)}%` : u === '$' ? fmtCell('', v) : `${v.toFixed(2)}x`}</td>`).join('')}<td></td></tr>`;
    }).join('');
    const defs = { is: IS, bs: BS, cf: CF };
    const titles = { is: 'Income statement', bs: 'Balance sheet', cf: 'Cash flow statement', ratios: 'Key ratios' };
    const intro = {
      is: '<b>Income statement</b> = how much the company sold and how much profit was left after every cost, over a period.<div class="eqn">Revenue − costs = profit</div>',
      bs: '<b>Balance sheet</b> = a snapshot on the last day of the period: what it owns, what it owes, and what is left for shareholders.<div class="eqn">Assets = Liabilities + Equity</div>',
      cf: '<b>Cash flow statement</b> = where cash actually came from and went. Profit can be an accounting number; cash is harder to fake.<div class="eqn">Operating + Investing + Financing = change in cash</div>',
      ratios: '<b>Ratios</b> turn the three statements into comparable numbers: margins (how profitable), returns (how efficient), safety (how risky).',
    };
    const pickDef = [...IS, ...BS, ...CF].find((r) => r[0] === finState.pick) || IS[1];
    const chartVals = P_.map((p) => p[finState.pick]);
    body.innerHTML = `<div id="echeck">${ECK.html || ''}</div><div class="filters">
        <div class="seg2" id="fper"><button data-v="annual" class="${finState.per === 'annual' ? 'on' : ''}">Annual</button><button data-v="quarterly" class="${finState.per === 'quarterly' ? 'on' : ''}">Quarterly</button></div>
        <div class="seg2" id="fstmt">${Object.entries(titles).map(([k, l]) => `<button data-v="${k}" class="${finState.stmt === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <button class="tgl ${finState.pct ? 'on' : ''}" id="fpct">Show margins</button>
        <span class="dim small">US$ · negative numbers in (brackets) · click a line to chart it</span></div>
      <div class="finlayout">
        <section class="card"><h3>${titles[finState.stmt]} · ${finState.per === 'annual' ? 'fiscal years' : 'quarters'}</h3><div class="scrollx"><table class="stmt"><thead><tr><th></th>${raw.map((x) => `<th>${lab(x)}<div style="font-size:9.5px;color:var(--faint)">${day(x.end)}</div></th>`).join('')}<th title="Change vs the same period a year earlier">YoY</th></tr></thead>
          <tbody>${finState.stmt === 'ratios' ? ratioRows : stmtRows(defs[finState.stmt])}</tbody></table></div></section>
        <div>
          ${card('How to read it', `<div class="explain">${intro[finState.stmt]}</div>`)}
          ${finState.stmt !== 'ratios' ? card(esc(pickDef[1] || ''), barChart(raw.map((x, i) => ({ label: lab(x), v: chartVals[i] })), { h: 160, color: ACC }) + `<div class="explain" style="margin-top:8px">${esc(pickDef[4] || '')}</div>`) : ''}
        </div></div>
      <div class="cgrid">
        ${card('Revenue & net income', groupBars(raw.map(lab), [{ name: 'Revenue', color: 'rgba(139,147,255,.55)', values: P_.map((p) => p.revenue) }, { name: 'Net income', color: UP, neg: DN, values: P_.map((p) => p.netIncome) }]))}
        ${card('Margins', lineChart(raw.map(lab), [{ name: 'Gross', color: '#c4c8ff', values: P_.map((p) => p.grossProfit / p.revenue * 100) },
          { name: 'Operating', color: ACC, values: P_.map((p) => p.operatingIncome / p.revenue * 100) }, { name: 'Net', color: UP, values: P_.map((p) => p.netIncome / p.revenue * 100) }], { fmt: (v) => v.toFixed(0) + '%' }))}
        ${card('Cash flow: operations vs capex vs free cash flow', groupBars(raw.map(lab), [{ name: 'Operating cash flow', color: 'rgba(139,147,255,.55)', values: P_.map((p) => p.opCashFlow) },
          { name: 'Capex', color: 'rgba(255,255,255,.3)', values: P_.map((p) => p.capex != null ? -p.capex : null) }, { name: 'Free cash flow', color: UP, neg: DN, values: P_.map((p) => p._fcf) }]))}
        ${card('Cash returned to shareholders', groupBars(raw.map(lab), [{ name: 'Buybacks', color: ACC, values: P_.map((p) => p.buybacks) }, { name: 'Dividends', color: '#f2c94c', values: P_.map((p) => p.dividendsPaid) }]))}
        ${card('Cash vs debt', groupBars(raw.map(lab), [{ name: 'Cash + investments', color: UP, values: P_.map((p) => (p.cash || 0) + (p.shortInvest || 0)) }, { name: 'Total debt', color: DN, values: P_.map((p) => (p.longTermDebt || 0) + (p.shortDebt || 0)) }]))}
        ${card('EPS (diluted) & share count', groupBars(raw.map(lab), [{ name: 'EPS', color: ACC, neg: DN, values: P_.map((p) => p.eps) }], { fmt: (v) => v.toFixed(2) }) + lineChart(raw.map(lab), [{ name: 'Diluted shares', color: 'rgba(255,255,255,.6)', values: P_.map((p) => p.sharesDiluted) }], { h: 90, fmt: fmtBig }))}
      </div>
      <p class="dim small">Source: the company's own SEC filings (XBRL). Lines marked "calculated" are worked out so each statement adds up. Q4 = full year minus the first three quarters. Full documents are in the SEC filings tab.</p>`;
    body.querySelector('#fper').onclick = (e) => { const b = e.target.closest('button'); if (b) { finState.per = b.dataset.v; draw(); } };
    body.querySelector('#fstmt').onclick = (e) => { const b = e.target.closest('button'); if (b) { finState.stmt = b.dataset.v; draw(); } };
    body.querySelector('#fpct').onclick = () => { finState.pct = !finState.pct; draw(); };
    body.querySelector('table.stmt tbody').onclick = (e) => { const tr = e.target.closest('tr[data-k]'); if (tr) { finState.pick = tr.dataset.k; draw(); } };
  };
  draw();
}

// ---------------------------------------------------------------- volume
export async function cVolume(body, c, f) {
  const b = await bars(c.t);
  const L = b.slice(-120);
  const avg = (arr) => arr.reduce((s, x) => s + x, 0) / (arr.length || 1);
  const v20 = L.map((_, i) => (i >= 19 ? avg(L.slice(i - 19, i + 1).map((x) => x[5])) : null));
  const sh = (c.shortHist || []).slice(-40);
  const big5 = [...b.slice(-60)].sort((x, y) => y[5] - x[5]).slice(0, 8);
  const pace = volPace(c.t);
  const lab = (d) => d.slice(5);
  body.innerHTML = `<div class="kpis">
      <div class="kpi"><span class="l">Volume vs normal ${help('Last session (or live pace during the session) vs the 20-day average')}</span><span class="v">${rvolCell(pace ?? f.rvol)}</span></div>
      <div class="kpi"><span class="l">Last session volume</span><span class="v">${fmtBig(f.vol)}</span></div>
      <div class="kpi"><span class="l">Average 20 days</span><span class="v">${fmtBig(f.avgVol20)}</span></div>
      <div class="kpi"><span class="l">Average 50 days</span><span class="v">${fmtBig(f.avgVol50)}</span></div>
      <div class="kpi"><span class="l">Volume trend ${help('20-day average ÷ 50-day average. Above 1 = interest rising')}</span><span class="v">${f.volTrend != null ? f.volTrend.toFixed(2) + 'x' : '–'}</span></div>
      <div class="kpi"><span class="l">Up / down volume (20d) ${help('Volume on up days ÷ volume on down days. Above 1 = buyers more active (accumulation), below 1 = distribution')}</span><span class="v ${f.upDownVol20 >= 1 ? 'up' : 'dn'}">${f.upDownVol20 != null ? f.upDownVol20.toFixed(2) : '–'}</span></div>
      <div class="kpi"><span class="l">On-balance volume (20d) ${help('Net volume flow over 20 days as % of total volume: + means volume leaned to up days')}</span><span class="v ${f.obvTrend >= 0 ? 'up' : 'dn'}">${f.obvTrend != null ? (f.obvTrend > 0 ? '+' : '') + f.obvTrend.toFixed(0) + '%' : '–'}</span></div>
      <div class="kpi"><span class="l">$ traded per day (20d)</span><span class="v">${big(f.dollarVol20, '$')}</span></div>
    </div>
    ${card('Daily volume, last 6 months (bars green on up days, red on down days; line = 20-day average)', barChart(L.map((x, i) => ({ label: lab(x[0]), v: x[5], color: x[4] >= (b[b.length - L.length + i - 1]?.[4] ?? x[1]) ? 'rgba(76,195,138,.7)' : 'rgba(240,97,109,.7)' })), { h: 260, labelEvery: 20, valueLabels: false, W: 1150 })
      + lineChart(L.map((x) => lab(x[0])), [{ name: '20-day average volume', color: '#f2c94c', values: v20 }], { h: 90, fmt: fmtBig, showLast: false, W: 1150 }))}
    <div class="cols2e">
      ${card(`Short selling: % of daily volume ${help('FINRA daily short-sale volume. 40-50% is normal for big stocks. A rising share can mean pressure building, or fuel for a squeeze if price rises.')}`,
        sh.length ? lineChart(sh.map((x) => lab(x[0])), [{ name: 'Short %', color: DN, values: sh.map((x) => x[1]), area: true }], { fmt: (v) => v.toFixed(0) + '%', refLine: 50 })
          + `<div class="small dim">Latest ${sh[sh.length - 1][1]}% · ${sh.length}-day average ${avg(sh.map((x) => x[1])).toFixed(1)}%</div>` : '<div class="dim small">Short-volume history builds after the next data runs.</div>')}
      ${card('Biggest volume days (60 days)', table([{ h: 'Date', f: (x) => day(x[0]) }, { h: 'Volume', r: 1, f: (x) => fmtBig(x[5]) }, { h: 'vs avg', r: 1, f: (x) => `${(x[5] / (f.avgVol20 || 1)).toFixed(1)}x` },
        { h: 'Move', r: 1, f: (x) => { const i = b.indexOf(x); const p = b[i - 1]?.[4]; return p ? pct((x[4] / p - 1) * 100) : ''; } }], big5))}
    </div>`;
}

// ---------------------------------------------------------------- insiders (company)
export async function cInsiders(body, c) {
  const s = c.factors.insider || {};
  const tx = c.insiderTxns || [];
  const months = {};
  for (const x of tx) { if (!['P', 'S'].includes(x.code)) continue; const m = (x.date || '').slice(0, 7); const o = months[m] || (months[m] = { buy: 0, sell: 0 }); if (x.code === 'P') o.buy += x.value; else o.sell += x.value; }
  const mk = Object.keys(months).sort().slice(-12);
  const who = {};
  for (const x of tx) { if (x.code !== 'S' && x.code !== 'P') continue; const w = who[x.cik] || (who[x.cik] = { label: niceName(x.who), sub: x.role || '', v: 0, href: `#/p/${x.cik}` }); w.v += x.code === 'P' ? x.value : -x.value; }
  const since = tx.filter((x) => x.code === 'P' || x.code === 'S').map((x) => x.date).filter(Boolean).sort()[0];
  body.innerHTML = `<div class="kpis">
    <div class="kpi"><span class="l">Buys (90d)</span><span class="v up">${s.buys90 || 0} · ${big(s.buyValue90, '$')}</span></div>
    <div class="kpi"><span class="l">Sells (90d)</span><span class="v dn">${s.sells90 || 0} · ${big(s.sellValue90, '$')}</span></div>
    <div class="kpi"><span class="l">Net</span><span class="v">${big(s.net90, '$')}</span></div>
    <div class="kpi"><span class="l">Buyers in 30d</span><span class="v">${s.buyers30 || 0}${s.cluster ? ' <span class="hot">CLUSTER</span>' : ''}</span></div>
    <div class="kpi" title="Pre-planned sales (10b5-1 plans) are scheduled in advance and mean less."><span class="l">Sales pre-planned (90d, by $)</span><span class="v">${s.planSellPct ?? '–'}%</span></div></div>
    <div class="cols2e">
      ${card('Insider buying vs selling by month ($)', groupBars(mk.map((m) => m.slice(2).replace('-', '/')), [{ name: 'Bought', color: UP, values: mk.map((m) => months[m].buy) }, { name: 'Sold', color: DN, values: mk.map((m) => months[m].sell) }]))}
      ${card(`Net by person since ${since ? day(since) : '–'} (buys − sells, $)`, hbars(Object.values(who).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 10)))}
    </div>
    <p class="dim small">Open-market buys (P) are the strongest signal: insiders spend their own money. Sales are often taxes or planned diversification. <a href="#/insiders">See insider buying across the whole market →</a></p>
    ${card('All insider transactions', table([{ h: 'Date', f: (x) => day(x.date) }, { h: 'Who', f: (x) => `${person(x.cik, x.who)}<div class="dim small">${esc(x.role || '')}</div>` },
      { h: 'Type', f: (x) => `<span style="white-space:nowrap" class="${x.code === 'P' ? 'up' : x.code === 'S' ? 'dn' : 'dim'}">${esc(x.code === 'S' ? 'Sell' : x.code === 'P' ? 'Buy' : x.what)}</span>${x.plan && x.code === 'S' ? ' <span class="pill" title="Pre-planned 10b5-1 sale">planned</span>' : ''}` },
      { h: 'Shares', r: 1, f: (x) => fmtBig(x.shares) }, { h: 'Price', r: 1, f: (x) => num(x.price) }, { h: 'Value', r: 1, f: (x) => big(x.value, '$') },
      { h: 'Owns after', r: 1, f: (x) => fmtBig(x.after) }, { h: '', f: (x) => x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">SEC ↗</a>` : '' }], tx))}`;
}

// ---------------------------------------------------------------- Congress (shared)
const cgCols = (withT = true) => [{ h: 'Traded', f: (x) => day(x.date) }, { h: 'Reported', f: (x) => `<span class="dim">${day(x.filed)}</span>` },
  { h: 'Member', f: (x) => `<a href="#/congress/${encodeURIComponent(x.who)}">${esc(x.who)}</a> ${partyChip(x.party, x.state)} <span class="dim small">${esc(x.chamber)}</span>` },
  ...(withT ? [{ h: 'Stock', f: (x) => (x.t ? (S.byT[x.t] ? tk(x.t) : `<b>${esc(x.t)}</b>`) : '<span class="dim">–</span>') }] : []),
  { h: 'Asset', f: (x) => `<span class="small dim">${esc((x.asset || '').slice(0, 50))}</span>` },
  { h: 'Type', f: (x) => `<span class="${/Buy/.test(x.type) ? 'up' : /Sell/.test(x.type) ? 'dn' : ''}">${esc(x.type)}</span>${/option/i.test(x.kind || '') ? ' <span class="pill">options</span>' : ''}` },
  { h: 'Amount', r: 1, f: (x) => esc(x.amount || '') }, { h: 'Owner', f: (x) => `<span class="small dim">${esc(x.owner || '')}</span>${x.managed ? ' <span class="pill" title="A professional manages this account; the politician usually does not choose the trades">managed</span>' : ''}` },
  { h: '', f: (x) => `<a href="${esc(x.url)}" target="_blank" rel="noopener">filing ↗</a>` }];

export async function cPolitics(body, c, f, oldPolitics) {
  const cg = c.congress || [];
  const buys = cg.filter((x) => /Buy/.test(x.type)), sells = cg.filter((x) => /Sell/.test(x.type));
  body.innerHTML = `<div class="kpis"><div class="kpi"><span class="l">Congress trades (12m)</span><span class="v">${cg.length}</span></div>
      <div class="kpi"><span class="l">Buys</span><span class="v up">${buys.length} · ~${big(buys.reduce((s, x) => s + (x.mid || 0), 0), '$')}</span></div>
      <div class="kpi"><span class="l">Sells</span><span class="v dn">${sells.length} · ~${big(sells.reduce((s, x) => s + (x.mid || 0), 0), '$')}</span></div>
      <div class="kpi"><span class="l">Members trading it</span><span class="v">${new Set(cg.map((x) => x.who)).size}</span></div></div>
    ${card(`Members of Congress trading ${esc(c.t)} ${help('From official STOCK Act reports (House Clerk and Senate eFD). They must report within 45 days, so this lags. Amounts are ranges; ~ values use the middle of the range.')}`,
      cg.length ? table(cgCols(false), cg) : '<div class="dim">No reported trades in this stock yet.</div>')}
    <p class="small"><a href="#/congress">All Congress trades →</a></p><div id="oldpol"></div>`;
  const rd = await radarFor(c.t);
  if (rd) body.insertAdjacentHTML('afterbegin', rd);
  await oldPolitics(body.querySelector('#oldpol'), c);
}

export async function congressPage(el, who) {
  let d;
  try { d = await lazy('congress', 'congress.json'); } catch { el.innerHTML = '<h2>Congress trades</h2><div class="card"><p class="dim">Appears after the next daily data run.</p></div>'; return; }
  let memberBox = '';
  if (who) {
    try {
      const R = await lazy('signals', 'signals.json');
      const m = (R.members || {})[who], tr = (R.tracks || []).find((r) => r.who === who);
      const cases = (R.signals || []).filter((s) => s.who === who && s.level !== 'low').slice(0, 5);
      memberBox = `${m ? card(`${partyChip(m.party, m.state)} ${esc(m.full)} · ${esc(m.chamber)}`, `<div class="small dim" style="margin-bottom:6px">Committees ${help('Committees decide laws and hold hearings for certain industries. Members can hear about problems or decisions before the public.')}</div>
          <div class="cchips">${m.committees.filter((c) => !c.sub).map((c) => `<span class="cchip">${esc(c.name.replace(/^(House |Senate |Joint )?((Permanent|Select|Special) )*(Committee|Subcommittee) (on|to) (the )?/, ''))}${c.title ? ` <b>${esc(c.title)}</b>` : ''}${c.oversees?.length ? ` <span class="dim">· oversees ${esc(c.oversees.join(', '))}</span>` : ''}</span>`).join('') || '<span class="dim">None listed</span>'}</div>
          ${tr && tr.n20 ? `<p class="small" style="margin-top:10px">Track record: ${tr.n20} buys measured. One month later they were ${signed(tr.avg20)} vs the S&amp;P 500 on average (${tr.hit20}% beat it); three months later ${signed(tr.avg60)}.</p>` : ''}`) : ''}
        ${cases.length ? card('Radar cases for this member', `<div class="sigs">${cases.map((x) => sigCard(x, true)).join('')}</div>`) : ''}`;
    } catch { /* radar not built yet */ }
  }
  const st = JSON.parse(sessionStorage.getItem('tt.cg') || '{}');
  st.scope ??= 'all'; st.type ??= 'all'; st.ch ??= 'all'; st.q ??= ''; st.kind ??= 'stocks';
  const draw = () => {
    sessionStorage.setItem('tt.cg', JSON.stringify(st));
    let list = d.trades;
    if (who) list = list.filter((x) => x.who === who);
    if (st.scope === 'mine') list = list.filter((x) => S.byT[x.t]);
    if (st.type !== 'all') list = list.filter((x) => (st.type === 'buy' ? /Buy/.test(x.type) : /Sell/.test(x.type)));
    if (st.ch !== 'all') list = list.filter((x) => x.chamber === st.ch);
    if (st.kind === 'stocks') list = list.filter((x) => x.t && !/bond|government|municipal|asset-backed|corporate bond/i.test(x.kind || ''));
    if (st.kind === 'own') list = list.filter((x) => x.t && !x.managed);
    if (st.q) { const q = st.q.toUpperCase(); list = list.filter((x) => (x.t || '').toUpperCase() === q || (x.who || '').toUpperCase().includes(q) || (x.asset || '').toUpperCase().includes(q)); }
    const cut = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
    const recent = d.trades.filter((x) => (x.filed || '') >= cut && x.t);
    const agg = (arr, key, filt) => { const m = {}; for (const x of arr.filter(filt)) { const k = x[key]; if (!k) continue; const o = m[k] || (m[k] = { label: k, v: 0, n: 0 }); o.v += x.mid || 0; o.n++; } return Object.values(m).sort((a, b) => b.v - a.v); };
    const topBuy = agg(recent, 't', (x) => /Buy/.test(x.type)).slice(0, 12).map((x) => ({ ...x, sub: `${x.n} trades`, href: S.byT[x.label] ? `#/c/${x.label}` : null }));
    const topSell = agg(recent, 't', (x) => /Sell/.test(x.type)).slice(0, 12).map((x) => ({ ...x, sub: `${x.n} trades`, href: S.byT[x.label] ? `#/c/${x.label}` : null }));
    const members = agg(recent, 'who', () => true).slice(0, 12).map((x) => ({ ...x, sub: `${x.n} trades`, href: `#/congress/${encodeURIComponent(x.label)}` }));
    const wk = {}; for (const x of d.trades) { const k = (x.filed || '').slice(0, 7); if (!k) continue; const o = wk[k] || (wk[k] = { b: 0, s: 0 }); if (/Buy/.test(x.type)) o.b += x.mid || 0; else if (/Sell/.test(x.type)) o.s += x.mid || 0; }
    const mk = Object.keys(wk).sort().slice(-12);
    el.innerHTML = `<h2>${who ? esc(who) : 'Congress trades'}</h2><p class="lede">${who ? `Every reported trade by ${esc(who)}. <a href="#/congress">← all members</a>` : 'Stock trades that US senators and representatives must report under the STOCK Act (within 45 days). Your 41 stocks are highlighted. Amounts are ranges; totals use the middle of each range. <a href="#/radar">The Smart-money radar</a> scores these trades against FDA dates, contracts, committees and track records.'}</p>
      ${who ? memberBox : `<div class="cgrid">${card('Most bought (90 days, est. $)', hbars(topBuy, { color: UP }))}${card('Most sold (90 days, est. $)', hbars(topSell, { color: DN }))}${card('Most active members (90 days)', hbars(members))}
        ${card('Reported buying vs selling by month (est. $)', groupBars(mk.map((m) => m.slice(2).replace('-', '/')), [{ name: 'Buys', color: UP, values: mk.map((m) => wk[m].b) }, { name: 'Sells', color: DN, values: mk.map((m) => wk[m].s) }]))}</div>`}
      <div class="filters"><input type="text" id="cgq" placeholder="Ticker or member" value="${esc(st.q)}">
        <div class="seg2" data-k="scope"><button data-v="all">All stocks</button><button data-v="mine">My 41</button></div>
        <div class="seg2" data-k="type"><button data-v="all">Buys & sells</button><button data-v="buy">Buys</button><button data-v="sell">Sells</button></div>
        <div class="seg2" data-k="ch"><button data-v="all">Both chambers</button><button data-v="Senate">Senate</button><button data-v="House">House</button></div>
        <div class="seg2" data-k="kind"><button data-v="stocks">Stocks only</button><button data-v="own">Not managed accounts</button><button data-v="all">Everything (bonds, funds…)</button></div>
        <span class="dim small">${list.length} trades</span></div>
      ${card('', `<div class="scrollx">${table(cgCols(true), list.slice(0, 400))}</div>`)}
      <p class="dim small">${esc(d.notes || '')}</p>`;
    el.querySelectorAll('.seg2[data-k]').forEach((g) => { g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', st[g.dataset.k] === b.dataset.v)); g.onclick = (e) => { const b = e.target.closest('button'); if (b) { st[g.dataset.k] = b.dataset.v; draw(); } }; });
    el.querySelector('#cgq').onchange = (e) => { st.q = e.target.value.trim(); draw(); };
  };
  draw();
}

// ---------------------------------------------------------------- market-wide insiders
export async function insidersPage(el) {
  let d;
  try { d = await lazy('insmkt', 'insiders_market.json'); } catch { el.innerHTML = '<h2>Insider trades</h2><div class="card"><p class="dim">Appears after the next daily data run.</p></div>'; return; }
  let tab = sessionStorage.getItem('tt.ins') || 'buys', per = +(sessionStorage.getItem('tt.insper') || 30), funds = sessionStorage.getItem('tt.insf') === '1';
  let R = null; try { R = await lazy('signals', 'signals.json'); } catch { /* radar not built yet */ }
  const rscore = {}; for (const s of R?.signals || []) if (s.src === 'insider') { const k = `${s.cik}|${s.t}|${s.side}`; if (!rscore[k] || rscore[k].score < s.score) rscore[k] = s; }
  const draw = () => {
    sessionStorage.setItem('tt.ins', tab); sessionStorage.setItem('tt.insper', per); sessionStorage.setItem('tt.insf', funds ? '1' : '0');
    const cutP = new Date(Date.now() - per * 864e5).toISOString().slice(0, 10);
    const all = (d.txns || []).filter((x) => (x.filed || '') >= cutP).map((x) => (/^(NONE|N\/?A|-+)$/i.test(x.t || '') ? { ...x, t: '' } : x));
    const hidden = all.filter((x) => x.flag || !x.t).length;
    const tx = funds ? all : all.filter((x) => !x.flag && x.t);
    const buys = tx.filter((x) => x.code === 'P').sort((a, b) => b.value - a.value);
    const sells = tx.filter((x) => x.code === 'S' && !x.plan).sort((a, b) => b.value - a.value);
    const mine = tx.filter((x) => S.byT[x.t]);
    const byT = (arr) => { const m = {}; for (const x of arr) { const k = x.t || x.co || '?'; const o = m[k] || (m[k] = { label: x.t || (x.co || '?').slice(0, 14), sub: (x.co || '').slice(0, 26), v: 0, href: S.byT[x.t] ? `#/c/${x.t}` : null }); o.v += x.value; } return Object.values(m).sort((a, b) => b.v - a.v).slice(0, 12); };
    const days = {}; for (const x of tx) { const k = x.filed; const o = days[k] || (days[k] = { b: 0, s: 0 }); if (x.code === 'P') o.b += x.value; else o.s += x.value; }
    const dk = Object.keys(days).sort().slice(-40);
    const cols = [{ h: 'Filed', f: (x) => day(x.filed) }, { h: 'Stock', f: (x) => (S.byT[x.t] ? tk(x.t) : `<b>${esc(x.t)}</b>`) + ` <span class="dim small">${esc((x.co || '').slice(0, 28))}</span>` },
      { h: 'Insider', f: (x) => `${esc(x.who || '')} <span class="dim small">${esc(x.role || '')}</span>` },
      { h: 'Type', f: (x) => `<span class="${x.code === 'P' ? 'up' : 'dn'}">${x.code === 'P' ? 'Buy' : 'Sell'}</span>${x.plan ? ' <span class="pill">planned</span>' : ''}` },
      { h: 'Shares', r: 1, f: (x) => num(x.shares, 0) }, { h: 'Price', r: 1, f: (x) => num(x.price) }, { h: 'Value', r: 1, f: (x) => `<b>${big(x.value, '$')}</b>` },
      { h: 'Stake change', r: 1, f: (x) => { if (!x.after) return ''; const before = x.after - (x.code === 'P' ? x.shares : -x.shares); if (before <= 0) return '<span class="pill">new stake</span>'; const c = (x.code === 'P' ? 1 : -1) * x.shares / before * 100; return Math.abs(c) > 1000 ? `<span class="${c > 0 ? 'up' : 'dn'}">×${num(x.after / before, 0)}</span>` : pct(c, 0); } },
      { h: 'Radar', r: 1, f: (x) => { const s = rscore[`${x.cik}|${x.t}|${x.code === 'P' ? 'buy' : 'sell'}`]; return s ? `<a class="rsc ${s.level}" href="#/radar/radar/${encodeURIComponent(x.t)}" title="Smart-money radar score">${s.score}</a>` : ''; } },
      { h: '', f: (x) => `${x.flag === 'price' ? '<span class="pill" title="The price in the filing is far from the market price that day: probably a typo or a special deal">price?</span> ' : ''}<a href="${esc(x.url)}" target="_blank" rel="noopener">SEC ↗</a>` }];
    const lists = { buys: ['Biggest open-market buys', buys], clusters: null, sells: ['Biggest unplanned sales', sells], mine: ['Your 41 stocks', mine], all: ['Everything', tx] };
    el.innerHTML = `<h2>Insider trades</h2><p class="lede">Every open-market buy and sale that company insiders filed with the SEC, across all US-listed companies (kept 4 months). Buys matter most: insiders buy for one reason. Funds and trusts are hidden by default. The <a href="#/radar">Smart-money radar</a> scores each trade.</p>
      <div class="filters"><div class="seg2">${[[7, '7 days'], [30, '30 days'], [120, '4 months']].map(([k, l]) => `<button data-per="${k}" class="${per === k ? 'on' : ''}">${l}</button>`).join('')}</div><label class="tg2"><input type="checkbox" id="insf" ${funds ? 'checked' : ''}> Show funds, trusts and odd prices (${hidden})</label><span class="dim">${tx.length.toLocaleString()} trades</span></div>
      <div class="kpis"><div class="kpi"><span class="l">Insider buys</span><span class="v up">${buys.length}</span></div><div class="kpi"><span class="l">$ bought</span><span class="v up">${big(buys.reduce((s, x) => s + x.value, 0), '$')}</span></div>
        <div class="kpi"><span class="l">Insider sales</span><span class="v dn">${tx.filter((x) => x.code === 'S').length}</span></div><div class="kpi"><span class="l">$ sold</span><span class="v dn">${big(tx.filter((x) => x.code === 'S').reduce((s, x) => s + x.value, 0), '$')}</span></div>
        <div class="kpi"><span class="l">Cluster buys ${help('3 or more different insiders buying the same stock: one of the strongest insider signals')}</span><span class="v">${(d.clusters || []).length}</span></div></div>
      <div class="cgrid">${card('Most bought by insiders ($)', hbars(byT(buys), { color: UP }))}${card('Most sold (unplanned, $)', hbars(byT(sells), { color: DN }))}
        ${card('Daily $ bought vs sold', groupBars(dk.map((k) => k.slice(5)), [{ name: 'Bought', color: UP, values: dk.map((k) => days[k].b) }, { name: 'Sold', color: DN, values: dk.map((k) => days[k].s) }]))}</div>
      <div class="tabs">${[['buys', 'Biggest buys'], ['clusters', 'Cluster buys'], ['sells', 'Biggest sales'], ['mine', 'My 41'], ['all', 'All']].map(([k, l]) => `<a data-k="${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
      ${tab === 'clusters' ? card('', table([{ h: 'Stock', f: (x) => (S.byT[x.t] ? tk(x.t) : `<b>${esc(x.t)}</b>`) + ` <span class="dim small">${esc(x.co || '')}</span>` }, { h: 'Insiders buying', r: 1, f: (x) => x.buyers }, { h: 'Total bought', r: 1, f: (x) => big(x.value, '$') }], d.clusters || []))
        : card(lists[tab][0], `<div class="scrollx">${table(cols, lists[tab][1].slice(0, 300))}</div>`)}
      <p class="dim small">Source: SEC Form 4 filings (daily index). Updated ${esc(d.generated || '')}. "Planned" = 10b5-1 plan, scheduled in advance.</p>`;
    el.querySelector('.tabs').onclick = (e) => { const a = e.target.closest('a[data-k]'); if (a) { tab = a.dataset.k; draw(); } };
    el.querySelectorAll('[data-per]').forEach((b) => (b.onclick = () => { per = +b.dataset.per; draw(); }));
    el.querySelector('#insf').onchange = (e) => { funds = e.target.checked; draw(); };
  };
  draw();
}

// ---------------------------------------------------------------- volume across the watchlist
// 41 stocks x last 20 sessions: cell shade = volume vs the 20 sessions before it, bar under the cell = price up or down more than 1%
const VB = [[3, 'rgba(242,201,76,.95)', '3x+'], [2, 'rgba(242,201,76,.7)', '2-3x'], [1.5, 'rgba(242,201,76,.45)', '1.5-2x'], [1.2, 'rgba(242,201,76,.22)', '1.2-1.5x'], [0, 'rgba(255,255,255,.05)', 'normal or less']];
function volStreaks(list) {
  const rows = list.filter((f) => f.volDays?.length);
  if (!rows.length) return '<div class="dim small">Fills in after the next data run.</div>';
  const dates = rows[0].volDays.map((x) => x[0]);
  const hot = (f, n) => f.volDays.slice(-n).filter((x) => (x[1] || 0) >= 1.5).length;
  rows.sort((a, b) => hot(b, 5) - hot(a, 5) || hot(b, 20) - hot(a, 20) || (b.volDays.at(-1)[1] || 0) - (a.volDays.at(-1)[1] || 0));
  const cell = (f, x) => {
    const r = x[1] || 0, c = VB.find(([lo]) => r >= lo)[1], ch = x[2] ?? 0;
    const dir = ch >= 2 ? 'var(--up)' : ch <= -2 ? 'var(--dn)' : 'transparent';
    return `<td title="${esc(f.t)} ${esc(day(x[0]))}: volume ${x[1] ?? '–'}x normal, price ${ch > 0 ? '+' : ''}${ch}%"><i style="background:${c};box-shadow:inset 0 -2px 0 ${dir}"></i></td>`;
  };
  return `<div class="scrollx"><table class="vstreak"><thead><tr><th></th>${dates.map((d, i) => `<th>${i % 5 === 4 ? `<span>${esc(day(d).replace(/ \d{4}$/, ''))}</span>` : ''}</th>`).join('')}<th class="r" title="Days with volume 1.5x normal or more in the last 20">Busy days</th></tr></thead>
    <tbody>${rows.map((f) => `<tr><td>${tk(f.t)}</td>${f.volDays.map((x) => cell(f, x)).join('')}<td class="r small">${hot(f, 20) || '<span class="dim">0</span>'}</td></tr>`).join('')}</tbody></table></div>
    <div class="vlegend small dim">${VB.map(([, c, l]) => `<span><i style="background:${c}"></i>${l}</span>`).join('')}<span><i style="background:rgba(255,255,255,.05);box-shadow:inset 0 -2px 0 var(--up)"></i>price up 2%+</span><span><i style="background:rgba(255,255,255,.05);box-shadow:inset 0 -2px 0 var(--dn)"></i>down 2%+</span></div>`;
}

export async function volumePage(el) {
  const rows = [...S.overview.tickers];
  const cols = [['t', 'Stock', (f) => tk(f.t)], ['rvol', 'Vol vs normal', (f) => rvolCell(volPace(f.t) ?? f.rvol), (f) => volPace(f.t) ?? f.rvol],
    ['vol', 'Last volume', (f) => fmtBig(f.vol)], ['avgVol20', 'Avg 20d', (f) => fmtBig(f.avgVol20)], ['volTrend', '20d vs 50d', (f) => (f.volTrend != null ? f.volTrend.toFixed(2) + 'x' : '–')],
    ['upDownVol20', 'Up/down vol', (f) => `<span class="${f.upDownVol20 >= 1 ? 'up' : 'dn'}">${f.upDownVol20 != null ? f.upDownVol20.toFixed(2) : '–'}</span>`],
    ['obvTrend', 'Volume flow 20d', (f) => `<span class="${f.obvTrend >= 0 ? 'up' : 'dn'}">${f.obvTrend != null ? (f.obvTrend > 0 ? '+' : '') + f.obvTrend.toFixed(0) + '%' : '–'}</span>`],
    ['dollarVol20', '$ per day', (f) => big(f.dollarVol20, '$')], ['chg', 'Price chg', (f) => pct(f.chg)]];
  let sort = { k: 'rvol', dir: -1 };
  const draw = () => {
    const c = cols.find((x) => x[0] === sort.k); const val = c[3] || ((f) => f[c[0]]);
    rows.sort((a, b) => ((val(a) ?? -1e18) > (val(b) ?? -1e18) ? 1 : -1) * sort.dir);
    el.innerHTML = `<h2>Volume</h2><p class="lede">Where the money is moving in your 41 stocks. Unusual volume often comes before or confirms a move; up/down volume shows whether it is buying or selling.</p>
      <div class="cgrid">${card('Volume vs normal (live pace during the session)', hbars([...S.overview.tickers].map((f) => ({ label: f.t, v: volPace(f.t) ?? f.rvol ?? 0, href: `#/c/${f.t}`, color: (volPace(f.t) ?? f.rvol) >= 1.5 ? '#f2c94c' : ACC })).sort((a, b) => b.v - a.v).slice(0, 15), { fmt: (v) => v.toFixed(1) + 'x' }))}
        ${card('Accumulation vs distribution (up ÷ down volume, 20d)', hbars([...S.overview.tickers].filter((f) => f.upDownVol20 != null).map((f) => ({ label: f.t, v: f.upDownVol20 - 1, href: `#/c/${f.t}`, color: f.upDownVol20 >= 1 ? UP : DN })).sort((a, b) => b.v - a.v).slice(0, 15), { fmt: (v) => (v + 1).toFixed(2) }))}</div>
      ${card(`Volume streaks, last 20 sessions ${help('One row per stock, one square per trading day (oldest on the left). The brighter the square, the more shares traded compared with the 20 days before. A green or red line under a square means the price closed up or down 2% or more that day. Several bright squares in a row, with the price going one way, usually means big buyers or sellers are still working. Stocks with the most busy days in the last week are at the top.')}`, volStreaks([...S.overview.tickers]))}
      ${card('All 41', `<div class="scrollx"><table class="grid"><thead><tr>${cols.map(([k, l]) => `<th class="sortable ${k === 't' ? '' : 'r'}" data-k="${k}">${l}${sort.k === k ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((f) => `<tr>${cols.map(([k, , fn]) => `<td class="${k === 't' ? '' : 'r'}">${fn(f)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)}`;
    el.querySelector('thead').onclick = (e) => { const th = e.target.closest('th'); if (!th) return; sort = { k: th.dataset.k, dir: sort.k === th.dataset.k ? -sort.dir : -1 }; draw(); };
  };
  draw();
}

// World page (#/world/<tab>): the pulse (energy, metals, the dollar, the euro, fear and geopolitical risk),
// an interactive world map, the US vs China scoreboard, then tabs: wire, regions, energy & resources,
// trade & tariffs, geopolitics & risk, currencies & central banks, calendar.
// Data: data/intl.json (collector/intl.py) + data/macro/countries.json and markets.json (collector/world.py).
import { lazy } from './store.js';
import { esc, help, num, spark } from './ui.js';
import { lineChart } from './charts.js';
import { C, card, chip, dshort, pshort, heat, obsChart, oddsList, onSeg, pulseTile, seg, signed, stale, tug, twoClock, until, wire } from './aitech.js';

async function opt(key, path) { try { return await lazy(key, path); } catch { return null; } }
let W = null, CT = null, MK = null;
const TABS = [['wire', 'Wire'], ['regions', 'Regions'], ['energy', 'Energy & resources'], ['trade', 'Trade & tariffs'], ['risk', 'Geopolitics & risk'], ['fx', 'Currencies & central banks'], ['cal', 'Calendar']];

// tile-map positions (column, row): roughly where each country sits on a world map
const POS = { CA: [0, 0], US: [0, 1], MX: [0, 2], BR: [1, 3], AR: [1, 4], GB: [3, 0], NL: [4, 0], DE: [5, 0], ES: [3, 1], FR: [4, 1], CH: [5, 1], IT: [5, 2],
  TR: [6, 1], IL: [6, 2], SA: [7, 2], ZA: [5, 4], IN: [8, 2], CN: [9, 1], KR: [10, 0], JP: [11, 0], TW: [10, 2], SG: [9, 3], ID: [10, 3], AU: [11, 4] };
const CLI3 = { US: 'USA', CN: 'CHN', DE: 'DEU', JP: 'JPN', GB: 'GBR', FR: 'FRA', IT: 'ITA', IN: 'IND', BR: 'BRA', KR: 'KOR', CA: 'CAN', ES: 'ESP', MX: 'MEX', AU: 'AUS' };
// group the days of the last year that were at least double the 3-year average into tense periods (gaps under 3 weeks join)
function gprEpisodes(g) {
  const eps = [];
  for (const [d, v] of g.obs.slice(-365)) {
    if (v < g.avg3y * 2) continue;
    const e = eps.at(-1);
    if (e && (Date.parse(d) - Date.parse(e.end)) / 864e5 <= 21) { e.end = d; e.days++; if (v > e.peak) { e.peak = v; e.peakDate = d; } }
    else eps.push({ start: d, end: d, peak: v, peakDate: d, days: 1 });
  }
  return eps.sort((a, b) => b.peak - a.peak).slice(0, 5).sort((a, b) => a.start.localeCompare(b.start));
}
const METRICS = [['stocks', 'Stock market'], ['gdp', 'Growth'], ['infl', 'Inflation'], ['cli', 'Leading indicator'], ['y10', '10y yield']];
let metric = 'stocks', per = 'm1', sel = 'CN';

const lastImf = (c, k) => (c?.imf?.[k] || []).filter((x) => x[0] <= new Date().getFullYear()).at(-1);
function val(c, m) {
  if (!c) return null;
  if (m === 'stocks') return c.market?.[per] ?? null;
  if (m === 'gdp') return lastImf(c, 'NGDP_RPCH')?.[1] ?? null;
  if (m === 'infl') return lastImf(c, 'PCPIPCH')?.[1] ?? null;
  if (m === 'y10') return c.yield10?.at(-1)?.[1] ?? null;
  if (m === 'cli') { const x = W?.cli?.[CLI3[c.iso2]]; return x ? x.last - 100 : null; }
  return null;
}
function colour(v, m) {
  if (v == null) return 'rgba(255,255,255,.035)';
  if (m === 'stocks') return heat(v, { d1: 2, w1: 4, m1: 8, ytd: 30, y1: 35 }[per] || 8);
  if (m === 'gdp') return heat(v - 2, 3);
  if (m === 'cli') return heat(v, 1.5);
  if (m === 'infl') { const t = Math.max(0, Math.min(1, Math.abs(v - 2) / 6)); return v < 0 ? `rgba(94,200,229,${0.15 + t * 0.5})` : `rgba(242,201,76,${0.1 + t * 0.6})`; }
  if (m === 'y10') { const t = Math.max(0, Math.min(1, v / 10)); return `rgba(139,147,255,${0.1 + t * 0.6})`; }
  return 'rgba(255,255,255,.05)';
}
const fmtV = (v, m) => (v == null ? '–' : m === 'stocks' ? `${v > 0 ? '+' : ''}${num(v, 1)}%` : m === 'cli' ? `${v >= 0 ? '+' : ''}${num(v, 2)}` : `${num(v, 1)}%`);

export async function worldPage(el, tab = 'wire') {
  [W, CT, MK] = await Promise.all([opt('intl', 'intl.json'), opt('countries', 'macro/countries.json'), opt('markets', 'macro/markets.json')]);
  if (!W) { el.innerHTML = '<h2>World</h2><div class="card"><p class="dim">This page fills in after the next data run.</p></div>'; return; }
  if (!TABS.some(([k]) => k === tab)) tab = 'wire';
  const R = Object.fromEntries((W.resources || []).map((r) => [r.k, r]));
  const fx = Object.fromEntries((W.fx || []).map((r) => [r.pair, r]));
  const cross = Object.fromEntries((MK?.cross || []).map((x) => [x.t, x]));
  const rt = (r) => r?.move ? signed(r.move.d1, 2) : r?.m1 != null ? signed(r.m1, 1) : '–';
  const per1 = (u) => ({ '$ per barrel': '/bbl', '$ per MMBtu': '/MMBtu', '$ per tonne': '/t', '$ per pound': '/lb' }[u] || '');
  const price = (r, d = 2) => (r?.last != null ? `${r.unit.startsWith('$') ? '$' : ''}${num(r.last, r.last > 1000 ? 0 : d)}<span class="u">${per1(r.unit)}</span>` : r?.move ? `ETF $${num(r.move.last, 2)}` : '–');
  const fg = W.fearGreed, gp = W.gpr;
  el.innerHTML = `<h2>World</h2><p class="lede">The outside forces on your stocks: energy and raw materials, trade and tariffs, wars and politics, other economies and their central banks, and how the US and China compare. News and odds refresh every hour; prices and data once a day.</p>
    <div class="pulse p8">
      ${pulseTile({ label: 'Oil (WTI)', value: price(R.oil), sub: `day ${rt(R.oil)} · year ${signed(R.oil?.y1, 0)}`, spark: R.oil?.obs?.slice(-60).map((x) => x[1]), href: '#/world/energy', tip: 'US crude oil price per barrel (FRED, a day or two behind). The day move is from the USO oil fund.' })}
      ${pulseTile({ label: 'Natural gas (US)', value: price(R.gas), sub: `day ${rt(R.gas)} · year ${signed(R.gas?.y1, 0)}`, spark: R.gas?.obs?.slice(-60).map((x) => x[1]), href: '#/world/energy' })}
      ${pulseTile({ label: 'Gold', value: R.gold?.move ? signed(R.gold.move.d1, 2) : '–', sub: R.gold?.move ? `month ${signed(R.gold.move.m1)} · YTD ${signed(R.gold.move.ytd, 0)}` : '', spark: R.gold?.move?.spark, href: '#/world/energy', tip: 'Moves of the GLD gold fund, which tracks the gold price.' })}
      ${pulseTile({ label: 'Copper', value: price(R.copper, 0), sub: `day ${rt(R.copper)} · year ${signed(R.copper?.y1, 0)}`, spark: R.copper?.move?.spark, href: '#/world/energy', tip: 'Copper is used in almost everything that gets built, so traders watch it as a gauge of the world economy.' })}
      ${pulseTile({ label: 'Dollar', value: cross['DX-Y.NYB'] ? signed(cross['DX-Y.NYB'].d1, 2) : '–', sub: cross['DX-Y.NYB'] ? `month ${signed(cross['DX-Y.NYB'].m1)} · YTD ${signed(cross['DX-Y.NYB'].ytd)}` : '', spark: cross['DX-Y.NYB']?.spark, href: '#/world/fx', tip: 'The US dollar against other big currencies (via the UUP dollar fund). A strong dollar hurts US companies that sell abroad.' })}
      ${pulseTile({ label: 'EUR/USD', value: fx['EUR/USD'] ? num(fx['EUR/USD'].last, 4) : '–', sub: fx['EUR/USD'] ? `week ${signed(fx['EUR/USD'].w1, 2)} · ${esc(dshort(fx['EUR/USD'].asOf))}` : '', spark: fx['EUR/USD']?.obs?.slice(-60).map((x) => x[1]), href: '#/world/fx', tip: 'Dollars per euro, from the European Central Bank. Up = your euros buy more US stock.' })}
      ${pulseTile({ label: 'Fear & Greed', value: fg ? `${num(fg.score, 0)} <span class="sm dim">${esc(fg.rating || '')}</span>` : '–', sub: fg ? `a week ago ${num(fg.prev?.['1_week'], 0)} · a month ago ${num(fg.prev?.['1_month'], 0)}` : '', spark: fg?.hist?.slice(-60).map((x) => x[1]), href: '#/world/risk', tip: 'CNN\'s 0-100 mood gauge for US stocks, built from 7 market signals. Under 25 = extreme fear, over 75 = extreme greed.' })}
      ${pulseTile({ label: 'Geopolitical risk', value: gp ? num(gp.ma7 ?? gp.last, 0) : '–', sub: gp ? `7-day average · normal ≈ ${num(gp.avg3y, 0)}` : '', spark: gp?.obs?.slice(-60).map((x) => x[1]), href: '#/world/risk', cls: gp && (gp.ma7 ?? gp.last) > gp.avg3y * 1.3 ? 'warm' : '', tip: 'How much newspapers write about wars, terrorism and military tension (Federal Reserve researchers\' index). Spikes often come with sell-offs and higher oil and gold.' })}
    </div>
    <div class="cols2 aitop">
      ${card(`World map ${help('Each square is a country. Colour shows the chosen measure: green = good/up, red = bad/down. Stock markets are measured with US-listed country funds (in dollars). Click a country for its details.')}`,
        `<div class="mapper">${seg('metric', METRICS, metric)}<span id="perseg"${metric === 'stocks' ? '' : ' hidden'}>${seg('per', [['d1', '1D'], ['w1', '1W'], ['m1', '1M'], ['ytd', 'YTD'], ['y1', '1Y']], per)}</span></div><div id="map"></div><div id="cty"></div>`, 'mapcard')}
      ${card(`US vs China ${help('A quick scorecard of the two biggest economies across stocks, AI and trade. Each bar shows how the two compare; the source and the measure used are under each row.')} ${stale(W.status, 'vs')}`, vsCard(W.vs))}
    </div>
    <div class="cols2e">
      ${card(`Betting odds ${help('Polymarket prices: 70% means people betting real money think there is a 70% chance. A live crowd forecast for tariffs, wars and the economy, not a certainty.')} ${stale(W.status, 'odds')}`, oddsList(W.odds, { n: 6 }))}
      ${fg ? card(`Market mood: Fear &amp; Greed ${help('CNN combines 7 signals into one 0-100 score. Each part below also runs 0 (fear) to 100 (greed).')}`, fgParts(fg)) : ''}
    </div>
    <div class="tabs">${TABS.map(([k, l]) => `<a href="#/world/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
    <div id="wtab"></div>
    <p class="dim small">Sources: FRED / St. Louis Fed (prices and economic data), European Central Bank (currencies), OECD (leading indicators), World Bank, NY Fed (supply chains), Caldara &amp; Iacoviello (geopolitical risk), CNN (Fear &amp; Greed), Polymarket (odds), Google News (wire), Nasdaq (prices). Updated ${esc(dshort(W.generated))} ${twoClock(Date.parse(W.generated)).replace(/<[^>]+>/g, ' ')}.</p>`;
  drawMap(el);
  onSeg(el, (name, v) => { if (name === 'metric') { metric = v; const ps = el.querySelector('#perseg'); if (ps) ps.hidden = v !== 'stocks'; } if (name === 'per') per = v; drawMap(el); });
  const body = el.querySelector('#wtab');
  ({ wire: tWire, regions: tRegions, energy: tEnergy, trade: tTrade, risk: tRisk, fx: tFx, cal: tCal })[tab](body);
}

// ---------------------------------------------------------------- map
function drawMap(el) {
  const cs = Object.values(CT?.countries || {});
  const by2 = Object.fromEntries(cs.map((c) => [c.iso2, c]));
  el.querySelector('.mapper').style.display = metric === 'stocks' ? '' : 'none';
  const S = 66, G = 6, X0 = 4, Y0 = 24;
  const xs = (cx) => X0 + cx * (S + G), ys = (cy) => Y0 + cy * (S + G);
  const tiles = Object.entries(POS).map(([k, [cx, cy]]) => {
    const c = by2[k]; const v = val(c, metric);
    return `<g class="mt${k === sel ? ' sel' : ''}" data-c="${k}" transform="translate(${xs(cx)},${ys(cy)})"><rect width="${S}" height="${S}" rx="10" fill="${colour(v, metric)}"/>
      <text x="8" y="22" class="mt-k">${k}</text><text x="${S - 7}" y="${S - 9}" text-anchor="end" class="mt-v">${fmtV(v, metric)}</text><title>${esc(c?.name || k)}: ${fmtV(v, metric)}</title></g>`;
  }).join('');
  const lab = (x, y, t) => `<text x="${x}" y="${y}" class="mt-r">${t}</text>`;
  el.querySelector('#map').innerHTML = `<svg viewBox="0 0 ${X0 * 2 + 12 * (S + G)} ${Y0 + 5 * (S + G) + 4}" class="wmap">
    ${lab(xs(0), 16, 'AMERICAS')}${lab(xs(3), 16, 'EUROPE')}${lab(xs(6), ys(1) - 7, 'MIDDLE EAST')}${lab(xs(8), ys(1) - 7, 'ASIA')}${lab(xs(5), ys(4) - 7, 'AFRICA')}${lab(xs(11), ys(4) - 7, 'OCEANIA')}
    ${tiles}</svg>
    <div class="legend">${metric === 'stocks' ? 'Country stock fund move (US$)' : metric === 'gdp' ? 'Real GDP growth, latest year (green = above 2%)' : metric === 'infl' ? 'Inflation, latest year (yellow = above the usual 2% target, blue = prices falling)' : metric === 'cli' ? 'OECD leading indicator vs 100 (above = economy expected to grow above trend in 6-9 months)' : 'Government 10-year bond yield (darker = higher)'}</div>`;
  el.querySelector('#map svg').onclick = (e) => { const g = e.target.closest('[data-c]'); if (g) { sel = g.dataset.c; drawMap(el); } };
  drawCountry(el.querySelector('#cty'), by2[sel]);
}
function drawCountry(el, c) {
  if (!c) { el.innerHTML = ''; return; }
  const cli = W.cli?.[CLI3[c.iso2]], m = c.market;
  const row = (l, v) => `<div class="row"><span>${l}</span><span>${v}</span></div>`;
  el.innerHTML = `<div class="ctycard"><div class="cty-h"><b>${esc(c.name)}</b>${m ? `<span class="dim small">stock fund ${esc(m.etf)}</span>` : ''}</div>
    <div class="statgrid">${m ? row('Stocks 1 day', signed(m.d1)) + row('Stocks 1 month', signed(m.m1)) + row('Stocks this year', signed(m.ytd)) : ''}
      ${row(`Growth ${lastImf(c, 'NGDP_RPCH')?.[0] || ''}`, lastImf(c, 'NGDP_RPCH') ? num(lastImf(c, 'NGDP_RPCH')[1], 1) + '%' : '–')}
      ${row(`Inflation ${lastImf(c, 'PCPIPCH')?.[0] || ''}`, lastImf(c, 'PCPIPCH') ? num(lastImf(c, 'PCPIPCH')[1], 1) + '%' : '–')}
      ${row('Unemployment', lastImf(c, 'LUR') ? num(lastImf(c, 'LUR')[1], 1) + '%' : '–')}
      ${row('Government debt / GDP', lastImf(c, 'GGXWDG_NGDP') ? num(lastImf(c, 'GGXWDG_NGDP')[1], 0) + '%' : '–')}
      ${row('10-year bond yield', c.yield10?.length ? num(c.yield10.at(-1)[1], 2) + '%' : '–')}
      ${row('Leading indicator', cli ? `${num(cli.last, 1)} <span class="${cli.state === 'Expanding' || cli.state === 'Recovering' ? 'up' : 'dn'}">${esc(cli.state)}</span>` : '–')}</div>
    ${m?.spark ? `<div style="margin-top:8px">${spark(m.spark, { w: 300, h: 40, color: (m.m6 ?? 0) >= 0 ? '#4cc38a' : '#f0616d' })} <span class="dim small">stock fund, last 6 months</span></div>` : ''}</div>`;
}

// ---------------------------------------------------------------- US vs China
function vsCard(v) {
  if (!v?.rows?.length) return '<div class="dim small">Appears after the next daily run.</div>';
  const fmt = (r, x) => (r.text && x == null ? '' : r.unit === '% in US$' || r.unit === '% a year' ? signed(x, 1) : r.unit === '$bn' ? '$' + num(x, 0) + 'B' : num(x, 0));
  const ch = v.chart || {};
  return `<div class="vs-h"><span style="color:${C.US}">US leads ${v.lead.US}</span><span class="dim">of ${v.rows.length}</span><span style="color:${C.China}">China leads ${v.lead.China}</span></div>
    <div class="race">${v.rows.map((r) => `<div class="rr vs"><span>${esc(r.area)} ${help(r.how + ' Source: ' + r.src + '.')}</span>${tug(r.share)}${r.text ? `<b class="small" style="grid-column:span 2">${esc(r.text)}</b>` : `<b style="color:${C.US}">${fmt(r, r.us)}</b><b style="color:${C.China}">${fmt(r, r.cn)}</b>`}</div>`).join('')}</div>
    ${ch.SPY ? `<div style="margin-top:10px">${obsChart([{ name: 'US (SPY)', color: C.US, obs: ch.SPY }, { name: 'China large caps (FXI)', color: C.China, obs: ch.FXI || [] }, { name: 'China internet (KWEB)', color: '#ff8a65', obs: ch.KWEB || [], dash: true }], { h: 140, fmt: (x) => num(x - 100, 0) + '%', ref: 100, every: 5 })}<div class="dim small">Last 12 months, all start at 0%, in dollars.</div></div>` : ''}`;
}
function fgParts(fg) {
  const names = { market_momentum_sp500: 'Market momentum', stock_price_strength: 'Stocks at highs vs lows', stock_price_breadth: 'How many stocks rise', put_call_options: 'Options: protection buying', market_volatility_vix: 'Volatility (VIX)', junk_bond_demand: 'Demand for risky bonds', safe_haven_demand: 'Stocks vs safe bonds' };
  const p = Object.entries(fg.parts || {}).filter(([k]) => names[k]);
  return `${p.map(([k, x]) => `<div class="odd-r"><span>${esc(names[k] || k.replace(/_/g, ' '))}</span><span class="hbar"><span style="width:${x.score}%;background:${x.score < 25 ? '#f0616d' : x.score > 75 ? '#4cc38a' : '#8b93ff'}"></span></span><b>${num(x.score, 0)}</b><i class="dim">${esc(x.rating || '')}</i></div>`).join('')}
    ${fg.hist?.length ? `<div style="margin-top:8px">${obsChart([{ name: 'Fear & Greed', color: '#8b93ff', obs: fg.hist.slice(-180), area: true }], { h: 110, fmt: (x) => num(x, 0), ref: 50, every: 3 })}</div>` : ''}`;
}

// ---------------------------------------------------------------- tabs
function tWire(el) {
  const sub = document.createElement('div'); el.appendChild(sub);
  wire(sub, W.news || [], W.themes || [], { key: 'world', note: 'Stories about trade, energy, China, Europe, wars and central banks, grouped when several outlets report the same thing.' });
}

function tRegions(el) {
  const cs = Object.values(CT?.countries || {});
  const e = W.euro || {};
  const lst = (c, k) => lastImf(c, k)?.[1];
  const sorted = [...cs].sort((a, b) => (b.market?.ytd ?? -999) - (a.market?.ytd ?? -999));
  el.innerHTML = `${card(`Economies side by side ${help('Stocks = the US-listed fund that tracks each country\'s market (in dollars). Growth, inflation, unemployment and debt are the latest full-year figures (World Bank). Leading indicator = OECD forecast gauge: above 100 and rising means faster growth ahead.')}`,
      `<div class="scrollx"><table class="grid"><tr><th>Country</th><th class="r">Stocks 1D</th><th class="r">1M</th><th class="r">YTD</th><th class="r">Growth</th><th class="r">Inflation</th><th class="r">Unemployment</th><th class="r">Debt / GDP</th><th class="r">10y yield</th><th>Leading indicator</th></tr>
      ${sorted.map((c) => { const cli = W.cli?.[CLI3[c.iso2]]; return `<tr><td><b>${esc(c.name)}</b> <span class="dim small">${esc(c.market?.etf || '')}</span></td><td class="r">${signed(c.market?.d1)}</td><td class="r">${signed(c.market?.m1)}</td><td class="r">${signed(c.market?.ytd)}</td>
        <td class="r">${lst(c, 'NGDP_RPCH') != null ? num(lst(c, 'NGDP_RPCH'), 1) + '%' : '–'}</td><td class="r">${lst(c, 'PCPIPCH') != null ? num(lst(c, 'PCPIPCH'), 1) + '%' : '–'}</td><td class="r">${lst(c, 'LUR') != null ? num(lst(c, 'LUR'), 1) + '%' : '–'}</td>
        <td class="r">${lst(c, 'GGXWDG_NGDP') != null ? num(lst(c, 'GGXWDG_NGDP'), 0) + '%' : '–'}</td><td class="r">${c.yield10?.length ? num(c.yield10.at(-1)[1], 2) + '%' : '–'}</td>
        <td class="nowrap">${cli ? `${spark(cli.obs.slice(-24).map((x) => x[1]), { w: 56, h: 16, color: cli.state === 'Expanding' || cli.state === 'Recovering' ? '#4cc38a' : '#f0616d' })} <span class="small ${cli.state === 'Expanding' || cli.state === 'Recovering' ? 'up' : 'dn'}">${esc(cli.state)}</span>` : '<span class="dim">–</span>'}</td></tr>`; }).join('')}</table></div>
      <p class="dim small">${esc(CT?.note || '')}. More detail per country on the <a href="#/economy/countries">Economy page</a>.</p>`)}
    ${Object.keys(e).length ? card(`Europe's economy ${help('Euro area = the 20 countries that use the euro. Growth and inflation are compared with a year earlier.')}`, `<div class="ecogrid">${['ea_gdp', 'ea_hicp', 'de10'].filter((k) => e[k]).map((k) => `<div class="eco"><div class="dim small">${esc(e[k].label)}${k !== 'de10' ? ' (vs a year ago)' : ''}</div><div><b>${num(e[k].last, 2)}%</b> <span class="dim small">${esc(pshort(e[k].asOf))}</span></div>${spark(e[k].obs.slice(-40).map((x) => x[1]), { w: 200, h: 34, color: '#8b93ff' })}</div>`).join('')}
      ${(W.banks || []).filter((b) => b.bank === 'ECB').map((b) => `<div class="eco"><div class="dim small">ECB deposit rate</div><div><b>${num(b.rate, 2)}%</b> <span class="dim small">next decision ${esc(dshort(b.next))}</span></div>${spark((b.obs || []).slice(-60).map((x) => x[1]), { w: 200, h: 34, color: '#8b93ff' })}</div>`).join('')}</div>`) : ''}
    ${W.cli ? card(`Leading indicators: where economies are heading ${help('The OECD combines early signals (orders, building permits, confidence, stock prices) into one number per country. 100 = normal growth. It tends to turn 6 to 9 months before the economy does.')} ${stale(W.status, 'cli')}`,
      obsChart(['USA', 'CHN', 'DEU', 'JPN', 'IND'].filter((k) => W.cli[k]).map((k, i) => ({ name: { USA: 'US', CHN: 'China', DEU: 'Germany', JPN: 'Japan', IND: 'India' }[k], color: ['#8b93ff', '#f2c94c', '#5ec8e5', '#ff8a65', '#4cc38a'][i], obs: W.cli[k].obs, fill: true })), { h: 180, fmt: (x) => num(x, 1), ref: 100 })) : ''}`;
}

function tEnergy(el) {
  const rs = W.resources || [];
  el.innerHTML = `${card(`Energy, metals and food ${help('Real prices from FRED (the St. Louis Fed). Daily ones (oil, US gas) lag a day or two; metals and food are monthly averages. The day move comes from an exchange-traded fund that tracks the same thing.')} ${stale(W.status, 'resources')}`,
    `<div class="rgrid">${rs.map((r) => `<div class="eco res"><div class="res-h"><b>${esc(r.name)}</b>${r.move ? `<span class="small">day ${signed(r.move.d1, 1)} · month ${signed(r.move.m1, 1)}</span>` : ''}</div>
      <div>${r.last != null ? `<b class="big3">${r.unit.startsWith('$') ? '$' : ''}${num(r.last, r.last > 1000 ? 0 : 2)}</b> <span class="dim small">${esc(r.unit.replace('$ ', ''))} · ${esc(/USDM$/.test(r.series || "") ? pshort(r.asOf) : dshort(r.asOf))}</span>` : `<b class="big3">${r.move ? signed(r.move.ytd, 1) : '–'}</b> <span class="dim small">this year (${esc(r.etf)} fund)</span>`}</div>
      ${r.obs ? `<div class="small">1 month ${signed(r.m1)} · 1 year ${signed(r.y1)}</div>${spark(r.obs.slice(-150).map((x) => x[1]), { w: 260, h: 40, color: '#8b93ff' })}` : r.move?.spark ? spark(r.move.spark, { w: 260, h: 40, color: '#8b93ff' }) : ''}
      <div class="dim small">${esc(r.why)}</div>${r.tickers?.length ? `<div class="tkcs">${r.tickers.map((t) => chip(t, true)).join('')}</div>` : ''}</div>`).join('')}</div>`)}
    ${card('Energy news', '<div id="ewire"></div>')}`;
  wire(el.querySelector('#ewire'), (W.news || []).filter((s) => (s.themes || []).some((t) => t === 'energy' || t === 'resources')), (W.themes || []).filter((t) => ['energy', 'resources'].includes(t.k)), { key: 'energy' });
}

function tTrade(el) {
  const T = Object.fromEntries((W.trade || []).map((r) => [r.k, r]));
  const big = (r, d = 1, unit = '', pre = '') => (r ? `<b class="big3">${r.last < 0 && pre ? '-' + pre + num(-r.last, d) : pre + num(r.last, d)}${unit}</b> <span class="dim small">${esc(pshort(r.asOf))}</span>` : '–');
  el.innerHTML = `${card(`US and China: how much they trade ${help('Monthly goods trade between the US and China, in millions of dollars (Census data via FRED). Falling imports from China = tariffs biting or supply chains moving to other countries.')} ${stale(W.status, 'trade')}`,
      T.imp_cn ? `${obsChart([{ name: 'US imports from China', color: C.China, obs: T.imp_cn.obs.slice(-60) }, { name: 'US exports to China', color: C.US, obs: (T.exp_cn?.obs || []).slice(-60) }], { h: 170, fmt: (x) => '$' + num(x / 1000, 0) + 'B' })}
        <div class="small">Imports vs a year earlier: ${signed(T.imp_cn.yoy)} · exports: ${signed(T.exp_cn?.yoy)}</div>` : '<div class="dim small">Appears after the next daily run.</div>')}
    <div class="cols2e">
      ${T.customs ? card(`Tariff money collected ${help(T.customs.plain + ' Quarterly, at a yearly rate, in billions of dollars.')}`, `<div>${big(T.customs, 0, "B a year", "$")} ${signed(T.customs.yoy, 0)} <span class="dim small">vs a year ago</span></div>${obsChart([{ name: 'Customs duties', color: '#f2c94c', obs: T.customs.obs.slice(-24), area: true }], { h: 130, fmt: (x) => '$' + num(x, 0) + 'B' })}`) : ''}
      ${T.tpu ? card(`Trade-policy uncertainty ${help(T.tpu.plain + ' The dashed line is its average over the last 3 years.')}`, `<div>${big(T.tpu, 0)} <span class="dim small">3-year average ${num(T.tpu.avg3y, 0)}</span></div>${obsChart([{ name: 'Trade-policy uncertainty', color: '#ff8a65', obs: T.tpu.obs.slice(-60), area: true }], { h: 130, fmt: (x) => num(x, 0), ref: T.tpu.avg3y })}`) : ''}
      ${T.cn_exports ? card(`China's exports to the world ${help(T.cn_exports.plain)}`, `<div>${big({ ...T.cn_exports, last: T.cn_exports.last / 1e9 }, 0, 'B', '$')} ${signed(T.cn_exports.yoy)} <span class="dim small">vs a year ago</span></div>${obsChart([{ name: 'China exports', color: C.China, obs: T.cn_exports.obs.slice(-48).map(([d, v]) => [d, v / 1e9]) }], { h: 130, fmt: (x) => '$' + num(x, 0) + 'B' })}`) : ''}
      ${T.balance ? card(`US trade balance ${help(T.balance.plain)}`, `<div>${big({ ...T.balance, last: T.balance.last / 1000 }, 1, 'B', '$')}</div>${obsChart([{ name: 'Trade balance', color: '#8b93ff', obs: T.balance.obs.slice(-48).map(([d, v]) => [d, v / 1000]) }], { h: 130, fmt: (x) => '$' + num(x, 0) + 'B', ref: 0 })}`) : ''}
    </div>
    ${card('Trade &amp; tariff news', '<div id="twire"></div>')}`;
  wire(el.querySelector('#twire'), (W.news || []).filter((s) => (s.themes || []).includes('trade')), (W.themes || []).filter((t) => t.k === 'trade' || t.k === 'china'), { key: 'trade' });
}

function tRisk(el) {
  const g = W.gpr, s = W.gscpi, T = Object.fromEntries((W.trade || []).map((r) => [r.k, r]));
  const eps = g ? (g.episodes || gprEpisodes(g)) : [];
  el.innerHTML = `${g ? card(`Geopolitical risk, daily ${help(g.plain + ' The dashed line is the 3-year average. Below the chart: the tense periods of the last year.')} ${stale(W.status, 'gpr')}`,
      `<div><b class="big3">${num(g.ma7 ?? g.last, 0)}</b> <span class="dim small">7-day average · ${esc(dshort(g.asOf))} · 3-year average ${num(g.avg3y, 0)}</span></div>
      ${obsChart([{ name: 'Daily', color: 'rgba(255,138,101,.45)', obs: g.obs.slice(-365).map((x) => [x[0], x[1]]) }, { name: '7-day average', color: '#ff8a65', obs: g.obs.slice(-365).filter((x) => x[2] != null).map((x) => [x[0], x[2]]) }], { h: 190, fmt: (x) => num(x, 0), ref: g.avg3y, every: 3 })}
      ${eps.length ? `<div class="dim small" style="margin-top:6px">Tense periods in the last year (days at least double the normal level):</div><div class="spikes">${eps.map((x) => `<div><b>${esc(dshort(x.start))}${x.end !== x.start ? ' – ' + esc(dshort(x.end)) : ''}</b> <span class="dim">peak ${num(x.peak, 0)} on ${esc(dshort(x.peakDate))} · ${x.days} tense day${x.days > 1 ? 's' : ''}</span></div>`).join('')}</div>` : ''}`) : ''}
    <div class="cols2e">
      ${s ? card(`Global supply-chain pressure ${help(s.plain + ' From the New York Fed, monthly.')} ${stale(W.status, 'gscpi')}`, `<div><b class="big3">${num(s.last, 2)}</b> <span class="dim small">${esc(pshort(s.asOf))}</span></div>${obsChart([{ name: 'Supply-chain pressure', color: '#5ec8e5', obs: s.obs.slice(-72), area: true }], { h: 140, fmt: (x) => num(x, 1), ref: 0 })}`) : ''}
      ${T.gepu ? card(`World economic uncertainty ${help(T.gepu.plain + ' The dashed line is its 3-year average.')}`, `<div><b class="big3">${num(T.gepu.last, 0)}</b> <span class="dim small">${esc(pshort(T.gepu.asOf))} · 3-year average ${num(T.gepu.avg3y, 0)}</span></div>${obsChart([{ name: 'Global uncertainty', color: '#f2c94c', obs: T.gepu.obs.slice(-60), area: true }], { h: 140, fmt: (x) => num(x, 0), ref: T.gepu.avg3y })}`) : ''}
    </div>
    ${card('Wars, sanctions and politics news', '<div id="gwire"></div>')}`;
  wire(el.querySelector('#gwire'), (W.news || []).filter((s) => (s.themes || []).includes('geo')), (W.themes || []).filter((t) => ['geo', 'energy', 'europe', 'china'].includes(t.k)), { key: 'geo' });
}

function tFx(el) {
  const bs = W.banks || [], fx = W.fx || [];
  el.innerHTML = `${card(`Central banks ${help('Each central bank sets the basic interest rate for its currency. Higher rates slow the economy and usually weigh on stocks; cuts do the opposite. For Japan, China and the UK the line is the overnight market rate, which follows the official rate.')} ${stale(W.status, 'banks')}`,
      `<table class="grid"><tr><th>Bank</th><th class="r">Rate</th><th>Last change</th><th>Next decision</th><th>Last 3 years</th></tr>
      ${bs.map((b) => `<tr><td><b>${esc(b.bank)}</b> <span class="dim small">${esc(b.country)}</span><div class="dim small">${esc(b.what)}</div></td><td class="r"><b>${b.rate != null ? num(b.rate, 2) + '%' : '–'}</b><div class="dim small">${esc(dshort(b.asOf))}</div></td>
        <td>${b.lastChange ? `${esc(dshort(b.lastChange.date))}: ${num(b.lastChange.from, 2)}% → ${num(b.lastChange.to, 2)}% <span class="${b.lastChange.to > b.lastChange.from ? 'dn' : 'up'}">${b.lastChange.to > b.lastChange.from ? 'raised' : 'cut'}</span>` : '<span class="dim">no change in 3 years</span>'}</td>
        <td>${b.next ? `<b>${esc(dshort(b.next))}</b> <span class="dim small">${until(b.next)}</span>` : '<span class="dim">not published</span>'}</td><td>${spark((b.obs || []).map((x) => x[1]), { w: 130, h: 26, color: '#8b93ff' })}</td></tr>`).join('')}</table>`)}
    ${card(`Currencies ${help('Daily reference rates from the European Central Bank. USD/JPY = yen per dollar: up means a stronger dollar. EUR/USD = dollars per euro: up means a stronger euro.')} ${stale(W.status, 'fx')}`,
      `<table class="grid"><tr><th>Currency pair</th><th class="r">Last</th><th class="r">1 week</th><th class="r">1 month</th><th class="r">1 year</th><th>Last year</th></tr>${fx.map((r) => `<tr><td><b>${esc(r.pair)}</b> <span class="dim small">${esc(r.name)}</span></td><td class="r">${num(r.last, r.last > 100 ? 1 : 4)}</td><td class="r">${signed(r.w1)}</td><td class="r">${signed(r.m1)}</td><td class="r">${signed(r.y1)}</td><td>${spark(r.obs.slice(-250).map((x) => x[1]), { w: 130, h: 24, color: '#8b93ff' })}</td></tr>`).join('')}</table>
      <p class="dim small">${esc(fx[0]?.note || '')} Dates: ${esc(dshort(fx[0]?.asOf))}.</p>`)}
    ${card('Central bank and currency news', '<div id="fwire"></div>')}`;
  wire(el.querySelector('#fwire'), (W.news || []).filter((s) => (s.themes || []).includes('banks')), (W.themes || []).filter((t) => ['banks', 'europe', 'china'].includes(t.k)), { key: 'fx' });
}

function tCal(el) {
  const ev = W.events || [];
  el.innerHTML = card(`World calendar ${help('Central bank decisions and big summits, with the time in New York and Spain. Every date was checked on the organiser\'s own website. US economic data and Fed events are on the main Calendar page.')}`,
    `<div class="evl">${ev.map((e) => `<div class="evc"><div class="evd"><b>${esc(dshort(e.date))}</b>${e.end ? `<span>to ${esc(dshort(e.end))}</span>` : ''}${e.ts ? `<span class="ev-t">${twoClock(e.ts * 1000)}</span>` : e.kind === 'bank' && e.tz === 'Asia/Tokyo' ? '<span class="dim small">time not fixed, usually the night before in NY</span>' : ''}<em>${until(e.date)}</em></div>
      <div><div class="ev-tags"><span class="kb ${e.kind === 'bank' ? 'k-econ' : e.area === 'tech' || e.area === 'health' ? 'k-news' : 'k-mkt'}">${e.kind === 'bank' ? 'Central bank' : e.area === 'tech' ? 'Tech' : e.area === 'health' ? 'Medical' : 'Summit'}</span></div><div class="ev-h">${esc(e.title)}</div>${e.plain ? `<div class="ev-s">${esc(e.plain)}</div>` : ''}
      <div class="dim small">Source: <a href="${esc(e.source?.url)}" target="_blank" rel="noopener">${esc(e.source?.name)}</a></div></div></div>`).join('')}</div>
    <p class="dim small">US data releases, Fed speeches and earnings are on the <a href="#/calendar">Calendar</a> page.</p>`);
}

// ---------------------------------------------------------------- small "World & AI" card for the Today page
export async function worldStrip() {
  const [w, a] = await Promise.all([opt('intl', 'intl.json'), opt('aitech', 'aitech.json')]);
  if (!w && !a) return null;
  const R = Object.fromEntries((w?.resources || []).map((r) => [r.k, r]));
  const fg = w?.fearGreed, gp = w?.gpr, b = Object.fromEntries((a?.market?.baskets || []).map((x) => [x.k, x]));
  const flag = (a?.models?.recent || [])[0];
  const mv = (r) => (r?.move ? signed(r.move.d1, 1) : r?.m1 != null ? signed(r.m1, 1) : '–');
  const cell = (href, label, val, sub = '') => `<a class="wsc" href="${href}"><span class="dim small">${label}</span><b>${val}</b>${sub ? `<span class="dim small">${sub}</span>` : ''}</a>`;
  return `<div class="wstrip">
    ${R.oil ? cell('#/world/energy', 'Oil (WTI)', `$${num(R.oil.last, 2)}`, `day ${mv(R.oil)}`) : ''}
    ${R.gas ? cell('#/world/energy', 'Natural gas (US)', `$${num(R.gas.last, 2)}`, `day ${mv(R.gas)}`) : ''}
    ${R.gold?.move ? cell('#/world/energy', 'Gold', signed(R.gold.move.d1, 2), `month ${signed(R.gold.move.m1)}`) : ''}
    ${fg ? cell('#/world/risk', 'Fear &amp; Greed', `${num(fg.score, 0)} <span class="small dim">${esc(fg.rating || '')}</span>`) : ''}
    ${gp ? cell('#/world/risk', 'Geopolitical risk', `<span class="${(gp.ma7 ?? gp.last) > gp.avg3y * 1.3 ? 'warm' : ''}">${num(gp.ma7 ?? gp.last, 0)}</span>`, `normal ≈ ${num(gp.avg3y, 0)}`) : ''}
    ${b.chips ? cell('#/ai', 'AI chip stocks', signed(b.chips.d1, 2), `month ${signed(b.chips.m1)}`) : ''}
    ${b.software ? cell('#/ai', 'AI software stocks', signed(b.software.d1, 2), `month ${signed(b.software.m1)}`) : ''}
    ${flag ? cell('#/ai/race', 'Newest AI model', `<span class="small">${esc(flag.name)}</span>`, esc(flag.lab)) : ''}
  </div>`;
}

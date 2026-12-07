// Macro pages: Markets, Economy, Sectors, Screener, plus the full Watchlist table and Tools.
import { bothWall, day } from './time.js';
import { S, lazy, px, settings, volPace } from './store.js';
import { big, esc, help, num, pct, rvolCell, spark, tk, trendBar } from './ui.js';

const card = (title, body, extra = '') => `<section class="card ${extra}">${title ? `<h3>${title}</h3>` : ''}${body}</section>`;
const tabs = (list, active, base) => `<div class="tabs">${list.map(([k, l]) => `<a href="${base}/${k}" class="${k === active ? 'on' : ''}">${l}</a>`).join('')}</div>`;
const none = (what) => `<div class="card"><p class="dim">${what} appears after the next daily data run.</p></div>`;
async function opt(key, path) { try { return await lazy(key, path); } catch { return null; } }

// colour a value on a blue (low) ... white ... rose/mint scale for tables
function shade(v, lo, hi, goodHigh = true) {
  if (v == null || isNaN(v)) return '';
  const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
  const good = goodHigh ? t : 1 - t;
  const a = Math.abs(good - 0.5) * 0.5;
  return good >= 0.5 ? `background:rgba(76,195,138,${a})` : `background:rgba(240,97,109,${a})`;
}
const fmtM = (v, unit) => v == null ? '<span class="dim">–</span>' : unit === '%' ? `${(v * 100).toFixed(1)}%` : `${v.toFixed(1)}x`;

// ---------------------------------------------------------------- watchlist table (everything, sortable)
let wSort = { k: 'attention', dir: -1 };
// how many of our models lean up / down for the next session: a small split bar plus the counts
function leanCell(h) {
  if (!h || !h.have) return '<span class="dim">–</span>';
  const u = h.up / h.have * 100, d = h.down / h.have * 100;
  return `<span class="lean" title="${h.up} of ${h.have} models lean up, ${h.down} lean down, the rest have no opinion"><i style="width:${u}%;background:var(--up)"></i><i style="width:${100 - u - d}%;background:rgba(255,255,255,.12)"></i><i style="width:${d}%;background:var(--dn)"></i></span> <span class="small">${h.up}↑ ${h.down}↓</span>`;
}

export async function watchTable(el) {
  const ols = (await opt('outlookStocks', 'outlook_stocks.json'))?.stocks || {};
  const hz = (f) => ols[f.t]?.hz?.next;
  const cols = [
    ['t', 'Ticker', (f) => tk(f.t)], ['name', 'Name', (f) => `<span class="dim">${esc(f.name)}</span>`],
    ['p', 'Price', (f) => num(px(f.t).p), (f) => px(f.t).p], ['chg', 'Chg', (f) => pct(px(f.t).chg), (f) => px(f.t).chg],
    ['spark', 'Last month', (f) => (f.spark ? spark(f.spark, { w: 84, h: 22 }) : '<span class="dim">–</span>'), (f) => f.ret20],
    ['lean', `Models, next day ${help('How many of our 9 forecast models expect this stock to rise (green) or fall (red) in the next session; grey means no opinion. Most of them are only slightly better than a coin flip on single stocks, so read it as a lean, not a call. Details and track record on the Session outlook page.')}`, (f) => leanCell(hz(f)), (f) => (hz(f)?.have ? (hz(f).up - hz(f).down) / hz(f).have : null)],
    ['gap', 'Gap', (f) => pct(f.gap, 1)], ['rvol', 'Vol vs avg', (f) => rvolCell(volPace(f.t) ?? f.rvol), (f) => volPace(f.t) ?? f.rvol],
    ['trend', 'Trend', (f) => `${trendBar(f.trend, f.trendLabel)} <span class="small">${f.trend ?? ''}</span>`], ['attention', 'Attention', (f) => f.attention ?? ''],
    ['bias', 'Bias', (f) => `<span class="${/ull/.test(f.bias) ? 'up' : /ear/.test(f.bias) ? 'dn' : 'dim'}">${esc(f.bias || '')}</span>`],
    ['rsi', 'RSI', (f) => num(f.rsi, 0)], ['atrPct', 'ATR %', (f) => num(f.atrPct, 1)], ['vsSma20', 'vs 20d', (f) => pct(f.vsSma20, 1)],
    ['vsSma50', 'vs 50d', (f) => pct(f.vsSma50, 1)], ['vsSma200', 'vs 200d', (f) => pct(f.vsSma200, 1)], ['ret5', '5d', (f) => pct(f.ret5, 1)],
    ['ret20', '1m', (f) => pct(f.ret20, 1)], ['ret60', '3m', (f) => pct(f.ret60, 1)], ['fromHi52', 'From 52w high', (f) => pct(f.fromHi52, 1)],
    ['rs20', 'vs S&P 1m', (f) => pct(f.rs20, 1)], ['beta', 'Beta', (f) => num(f.beta)], ['vol20', 'Volatility', (f) => `${num(f.vol20, 0)}%`],
    ['ins', 'Insiders 90d', (f) => big(f.insider?.net90, '$'), (f) => f.insider?.net90], ['news24h', 'News 24h', (f) => f.news24h ?? 0],
    ['sent24h', 'Tone', (f) => num(f.sent24h)], ['earn', 'Earnings in', (f) => (f.earnings ? `<span title="${esc(f.earnings.date)}${f.earnings.est ? ' (estimated from past report dates)' : ''}">${f.earnings.est ? '≈' : ''}${f.earnings.days}d</span>` : '<span class="dim">–</span>'), (f) => f.earnings?.days ?? 999],
    ['mcap', 'Mkt cap', (f) => big((f.mcap || 0) * 1e6, '$')],
  ];
  const draw = () => {
    const c = cols.find((x) => x[0] === wSort.k) || cols[0];
    const val = c[3] || ((f) => f[c[0]]);
    const rows = [...S.overview.tickers].sort((a, b) => {
      const x = val(a), y = val(b);
      if (x == null) return 1; if (y == null) return -1;
      return (x > y ? 1 : x < y ? -1 : 0) * wSort.dir;
    });
    el.innerHTML = `<h2>Watchlist</h2><p class="lede">Every number the robots calculate for your 41 stocks, in one table. Click a column to sort it, or a ticker to open the company.</p>
      <div class="card scrollx"><table class="grid"><thead><tr>${cols.map(([k, l]) => `<th class="sortable ${k === 'name' || k === 't' ? '' : 'r'}" data-k="${k}">${l}${wSort.k === k ? (wSort.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((f) => `<tr>${cols.map(([k, , fn]) => `<td class="${k === 'name' || k === 't' ? '' : 'r'}" style="white-space:nowrap">${fn(f)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    el.querySelector('thead').onclick = (e) => {
      const th = e.target.closest('th'); if (!th || e.target.closest('.help')) return;
      wSort = { k: th.dataset.k, dir: wSort.k === th.dataset.k ? -wSort.dir : -1 }; draw();
    };
  };
  draw();
}

// ---------------------------------------------------------------- markets
export async function markets(el) {
  const m = await opt('markets', 'macro/markets.json');
  if (!m) { el.innerHTML = `<h2>Markets</h2>${none('Cross-asset data')}`; return; }
  const emptyRow = '<tr><td colspan="10" class="dim small">No prices yet: the free price sources refused this group in the last data run.</td></tr>';
  const chg = (x, k) => (x.unit === 'pt' ? (x[k] == null ? '<span class="dim">–</span>' : `<span class="${x[k] > 0 ? 'up' : x[k] < 0 ? 'dn' : 'dim'}">${x[k] > 0 ? '+' : ''}${num(x[k], 2)}</span>`) : pct(x[k], 1));
  const row = (x) => `<tr><td class="wr">${esc(x.name)}<div class="dim small">${x.via ? `via ${esc(x.via)} · ` : ''}${esc(x.t)}</div></td><td class="r">${num(x.last, x.last >= 10 ? 2 : x.unit === 'pt' ? 2 : 4)}${x.unit === 'pt' ? '%' : ''}</td>
    ${['d1', 'w1', 'm1', 'm3', 'ytd', 'y1'].map((k) => `<td class="r">${chg(x, k)}</td>`).join('')}<td class="r">${chg(x, 'fromHigh')}</td><td>${spark(x.spark || [], { w: 96, h: 24 })}</td></tr>`;
  const head = '<tr><th>Asset</th><th class="r">Last</th><th class="r">1D</th><th class="r">1W</th><th class="r">1M</th><th class="r">3M</th><th class="r">YTD</th><th class="r">1Y</th><th class="r">From high</th><th>6 months</th></tr>';
  const grp = (names) => names.map((n) => (m.cross || []).find((x) => x.t === n)).filter(Boolean);
  const quad = {}; (m.sectors || []).forEach((s) => (quad[s.quadrant] = quad[s.quadrant] || []).push(s));
  const curve = m.curve || [];
  el.innerHTML = `<h2>Markets</h2><p class="lede">Everything that moves your stocks from the outside: indexes, rates, the dollar, commodities, crypto, sectors and investment styles.</p>
    ${m.vixTerm ? `<div class="kpis">
      <div class="kpi"><span class="l">VIX (fear index)</span><span class="v">${num(m.vixTerm['30d'], 1)}</span></div>
      <div class="kpi"><span class="l">VIX 9-day / 3-month</span><span class="v">${num(m.vixTerm['9d'], 1)} / ${num(m.vixTerm['3m'], 1)}</span></div>
      <div class="kpi"><span class="l">Volatility curve ${help('Normally short-term fear is lower than 3-month fear (contango). When short-term is higher (backwardation), the market is stressed.')}</span><span class="v" style="font-size:15px">${esc(m.vixTerm.state)}</span></div>
      ${curve.length ? `<div class="kpi"><span class="l">10y minus 2y</span><span class="v">${num((curve.find((c) => c.id === 'DGS10')?.now ?? 0) - (curve.find((c) => c.id === 'DGS2')?.now ?? 0), 2)}%</span></div>` : ''}
    </div>` : ''}
    ${card('Indexes', `<div class="scrollx"><table class="grid">${head}${grp(['^GSPC', '^NDX', '^RUT', '^DJI', 'RSP', '^STOXX50E', '^GDAXI', '^FTSE', '^IBEX', '^N225', '^HSI']).map(row).join('')}</table></div>`)}
    ${card(`Rates, dollar & volatility ${help('The 10-year yield row shows changes in percentage points (+0.10 = the yield rose a tenth of a point). The rows marked via ETF are funds that stand in when the real index is blocked: bond funds fall when yields rise, and the yen fund rises when the yen gets stronger (USD/JPY falls).')}`, `<div class="scrollx"><table class="grid">${head}${grp(['DGS10', '^TNX', 'TLT', 'HYG', 'DX-Y.NYB', 'EURUSD=X', 'USDJPY=X', '^VIX', '^VIX9D', '^VIX3M']).map(row).join('') || emptyRow}</table></div>`)}
      ${card('Commodities & crypto', `<div class="scrollx"><table class="grid">${head}${grp(['GC=F', 'SI=F', 'CL=F', 'NG=F', 'HG=F', 'BTC-USD', 'ETH-USD']).map(row).join('') || emptyRow}</table></div>`)}
    ${card(`Sector rotation ${help('Each sector ETF vs the S&P 500. Leading: beating it over 3 months and still gaining. Weakening: beat it over 3 months but losing steam. Improving: behind over 3 months but gaining lately. Lagging: behind on both. Sectors tend to move round the graph clockwise: Improving, Leading, Weakening, Lagging.')}`,
    `<div class="mapper"><div class="seg2" data-seg="rot">${[['sectors', '11 sectors'], ['industries', 'Industries'], ['styles', 'Styles & size']].map(([k, l]) => `<button data-v="${k}" class="${k === rotG ? 'on' : ''}">${l}</button>`).join('')}</div></div><div id="rotc">${rotationChart(m, rotG)}</div>` +
    (!Object.keys(quad).length || Object.keys(quad).every((k) => !k || k === 'undefined' || k === 'null') ? '<div class="dim small">Needs the S&P 500 price history, which the free sources refused in the last data run. It fills in once that comes through.</div>' : `<div class="quad">${['Improving', 'Leading', 'Lagging', 'Weakening'].map((q) => `<div><div class="small ${q === 'Leading' ? 'up' : q === 'Lagging' ? 'dn' : 'dim'}" style="font-weight:600;margin-bottom:6px">${q}</div>${(quad[q] || []).map((s) => `<span class="pill" title="3m vs S&P ${s.rsVsSpx3m}%, 1m ${s.rsVsSpx1m}%">${esc(s.name)} <span class="${s.m1 >= 0 ? 'up' : 'dn'}">${s.m1 > 0 ? '+' : ''}${num(s.m1, 1)}%</span></span>`).join('') || '<span class="dim small">none</span>'}</div>`).join('')}</div>`))}
    ${card('Sectors, industries & styles (ETFs)', `<div class="scrollx"><table class="grid">${head}${(m.sectors || []).map(row).join('')}</table></div>`)}
    ${curve.length ? card(`US Treasury yield curve ${help('Interest rates for lending to the US government for different lengths of time. An upside-down curve (short rates above long rates) has often come before recessions.')}`, curveChart(curve)) : ''}
    ${(m.risk || []).length ? card('Risk & liquidity gauges', `<div class="ecogrid">${m.risk.map(ecoTile).join('')}</div>`) : ''}
    <div class="cols2e">
      ${m.reddit ? card(`Most talked-about on Reddit ${help('From ApeWisdom: mentions across r/wallstreetbets, r/stocks and others in the last 24h. Good for spotting what retail traders are piling into.')}`, `<div class="scrollx"><table class="grid"><tr><th>#</th><th>Ticker</th><th class="r">Mentions</th><th class="r">vs day before</th><th class="r">Rank change</th></tr>${m.reddit.slice(0, 25).map((r) => `<tr><td class="dim">${r.rank}</td><td class="wr">${r.mine ? tk(r.t) : `<b>${esc(r.t)}</b>`}<div class="dim small">${esc((r.name || '').slice(0, 28))}</div></td><td class="r">${r.mentions}</td><td class="r">${r.mentions24hAgo ? pct((r.mentions / r.mentions24hAgo - 1) * 100, 0) : ''}</td><td class="r">${r.rank24hAgo ? (r.rank24hAgo - r.rank > 0 ? `<span class="up">▲${r.rank24hAgo - r.rank}</span>` : r.rank24hAgo - r.rank < 0 ? `<span class="dn">▼${r.rank - r.rank24hAgo}</span>` : '–') : 'new'}</td></tr>`).join('')}</table></div>`) : ''}
      ${m.shortVolume ? card(`Short-sale volume, your stocks (${day(m.shortVolume.date)}) ${help(m.shortVolume.note)}`, `<table class="grid"><tr><th>Ticker</th><th class="r">Short %</th><th class="r">Short volume</th></tr>${Object.entries(m.shortVolume.data).sort((a, b) => b[1].pct - a[1].pct).map(([t, v]) => `<tr><td>${tk(t === 'BRKB' ? 'BRK.B' : t)}</td><td class="r"><span class="cell" style="${shade(v.pct, 30, 65, false)}">${v.pct}%</span></td><td class="r">${big(v.short)}</td></tr>`).join('')}</table>`) : ''}
    </div>
    <p class="dim small">Sources: Nasdaq / Yahoo Finance (prices), FRED / St. Louis Fed (rates and gauges), ApeWisdom (Reddit), FINRA (short volume). Updated ${day(m.generated)}.</p>`;
  const rs = el.querySelector('[data-seg="rot"]');
  if (rs) rs.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return; rotG = b.dataset.v;
    rs.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    el.querySelector('#rotc').innerHTML = rotationChart(m, rotG);
  };
}

let rotG = 'sectors';
// Sector rotation graph: x = 3-month return minus the S&P 500's, y = 1-month. Tail = where it stood 1, 2, 3 and 4 weeks ago.
// x and y are each ETF's return minus SPY's, on the same days, in percentage points
const ROT_GROUPS = { sectors: ['XLK', 'XLC', 'XLY', 'XLP', 'XLF', 'XLV', 'XLI', 'XLE', 'XLB', 'XLU', 'XLRE'],
  industries: ['SMH', 'IGV', 'XBI', 'ITA', 'KRE', 'XHB', 'URA', 'ARKK'], styles: ['IWM', 'MTUM', 'QUAL', 'VLUE', 'USMV', 'RSP'] };
const SHORT = { 'Consumer discretionary': 'Discretionary', 'Consumer staples': 'Staples', 'Aerospace & defense': 'Aerospace', 'Innovation (ARK)': 'ARK Innovation',
  'Low volatility factor': 'Low volatility', 'Uranium/nuclear': 'Uranium', 'Equal-weight S&P 500': 'Equal weight' };
const QC = { Leading: '#4cc38a', Weakening: '#f2c94c', Lagging: '#f0616d', Improving: '#8b93ff' };
const quadOf = (x, y) => (x >= 0 ? (y >= 0 ? 'Leading' : 'Weakening') : (y >= 0 ? 'Improving' : 'Lagging'));
function rotationChart(m, group) {
  const pool = [...(m.sectors || []), ...(m.cross || [])];
  const items = ROT_GROUPS[group].map((t) => pool.find((x) => x.t === t)).filter(Boolean).map((s) => {
    const tail = s.trail || [];   // robot: where it stood 20, 15, 10 and 5 sessions ago
    const x = s.rsVsSpx3m ?? (s.m3 != null ? s.m3 - ((m.cross || []).find((c) => c.t === '^GSPC')?.m3 || 0) : null);
    const y = s.rsVsSpx1m ?? (s.m1 != null ? s.m1 - ((m.cross || []).find((c) => c.t === '^GSPC')?.m1 || 0) : null);
    return x == null || y == null ? null : { t: s.t, name: s.name, x, y, tail };
  }).filter(Boolean);
  if (!items.length) return '';
  const W = 720, H = 440, P = 34;
  const all = items.flatMap((i) => [[i.x, i.y], ...i.tail]);
  const mx = Math.max(2, ...all.map((p) => Math.abs(p[0]))) * 1.12, my = Math.max(2, ...all.map((p) => Math.abs(p[1]))) * 1.12;
  const X = (v) => P + ((v + mx) / (2 * mx)) * (W - 2 * P), Y = (v) => H - P - ((v + my) / (2 * my)) * (H - 2 * P);
  const cx = X(0), cy = Y(0);
  const tint = (x0, y0, x1, y1, c) => `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="${c}" opacity=".06"/>`;
  let svg = tint(cx, P, W - P, cy, QC.Leading) + tint(cx, cy, W - P, H - P, QC.Weakening) + tint(P, cy, cx, H - P, QC.Lagging) + tint(P, P, cx, cy, QC.Improving);
  svg += `<line x1="${P}" x2="${W - P}" y1="${cy}" y2="${cy}" stroke="rgba(255,255,255,.18)"/><line x1="${cx}" x2="${cx}" y1="${P}" y2="${H - P}" stroke="rgba(255,255,255,.18)"/>`;
  const ql = (x, y, a, q) => `<text x="${x}" y="${y}" text-anchor="${a}" fill="${QC[q]}" font-size="11" font-weight="600" opacity=".85">${q}</text>`;
  svg += ql(W - P - 6, P + 14, 'end', 'Leading') + ql(W - P - 6, H - P - 8, 'end', 'Weakening') + ql(P + 6, H - P - 8, 'start', 'Lagging') + ql(P + 6, P + 14, 'start', 'Improving');
  svg += `<text x="${W - P}" y="${cy - 6}" text-anchor="end" fill="#5c6068" font-size="10">3 months vs S&amp;P →</text><text x="${cx + 6}" y="${P - 8}" fill="#5c6068" font-size="10">↑ 1 month vs S&amp;P</text>`;
  const fmt = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
  svg += `<text x="${P}" y="${cy + 14}" fill="#5c6068" font-size="10">${fmt(-mx)}</text><text x="${W - P}" y="${cy + 14}" text-anchor="end" fill="#5c6068" font-size="10">${fmt(mx)}</text>`;
  svg += `<text x="${cx - 6}" y="${P + 4}" text-anchor="end" fill="#5c6068" font-size="10">${fmt(my)}</text><text x="${cx - 6}" y="${H - P}" text-anchor="end" fill="#5c6068" font-size="10">${fmt(-my)}</text>`;
  // keep labels off the axis titles, the quadrant names and the end values
  const placed = [[W - P - 118, cy - 17, 118, 14], [cx + 2, P - 20, 110, 14], [W - P - 76, P + 2, 76, 16], [W - P - 76, H - P - 20, 76, 16], [P, H - P - 20, 60, 16], [P, P + 2, 70, 16],
    [P, cy + 3, 34, 14], [W - P - 34, cy + 3, 34, 14]], dots = items.map((i) => [X(i.x), Y(i.y)]);
  for (const i of items) {
    const pts = [...i.tail, [i.x, i.y]].map(([a, b]) => [X(a), Y(b)]), q = quadOf(i.x, i.y), c = QC[q];
    const tip = `${i.name} (${i.t}): last 3 months ${fmt(i.x)} points vs the S&P 500, last month ${fmt(i.y)}. ${q}.`;
    svg += `<g><title>${esc(tip)}</title>`;
    if (pts.length > 1) svg += `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-opacity=".45" stroke-width="1.5"/>`;
    svg += pts.slice(0, -1).map(([a, b], k) => `<circle cx="${a}" cy="${b}" r="${1.5 + k * 0.5}" fill="${c}" opacity="${0.3 + k * 0.12}"/>`).join('');
    const [hx, hy] = pts[pts.length - 1];
    svg += `<circle cx="${hx}" cy="${hy}" r="5.5" fill="${c}" stroke="#08090a" stroke-width="2"/>`;
    // label: first free spot around the dot
    const label = SHORT[i.name] || i.name.replace(/ factor$/, ''), w = label.length * 6.4 + 4, h = 13;
    let best = null;
    for (const dy of [0, -14, 14, -28, 28]) for (const side of [1, -1]) {
      const lx = side > 0 ? hx + 9 : hx - 9 - w, ly = hy - h / 2 + dy;
      if (lx < P || lx + w > W - P + 30 || ly < 4 || ly + h > H - 4) continue;
      const hit = placed.some((b) => lx < b[0] + b[2] && lx + w > b[0] && ly < b[1] + b[3] && ly + h > b[1]) || dots.some(([a, b]) => a > lx - 4 && a < lx + w + 4 && b > ly - 4 && b < ly + h + 4);
      if (!hit) { best = [lx, ly, w, h]; break; }
    }
    best = best || [hx + 9, hy - h / 2, w, h]; placed.push(best);
    const ly = best[1] + h / 2;
    if (Math.abs(ly - hy) > 8) svg += `<line x1="${hx}" y1="${hy}" x2="${best[0] > hx ? best[0] : best[0] + best[2]}" y2="${ly}" stroke="rgba(255,255,255,.25)"/>`;
    svg += `<text x="${best[0] + 2}" y="${best[1] + 10}" fill="#d6d8dc" font-size="11">${esc(label)}</text></g>`;
  }
  return `<div class="scrollx"><svg class="rot" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sector rotation graph">${svg}</svg></div>
    <div class="dim small">Big dot: the last close. Small dots and line: where it stood 1, 2, 3 and 4 weeks ago. Moving up and to the right means it is gaining on the S&amp;P 500. Point at a dot for the numbers.</div>`;
}

function curveChart(curve) {
  const W = 640, H = 220, P = 36;
  const all = curve.flatMap((c) => [c.now, c.m1, c.y1]).filter((v) => v != null);
  const lo = Math.floor(Math.min(...all) * 2) / 2 - 0.25, hi = Math.ceil(Math.max(...all) * 2) / 2 + 0.25;
  const x = (i) => P + (i / (curve.length - 1)) * (W - P * 2), y = (v) => H - P + 10 - ((v - lo) / (hi - lo)) * (H - P * 1.6);
  const line = (k, col, dash = '') => `<polyline fill="none" stroke="${col}" stroke-width="2" ${dash} points="${curve.map((c, i) => (c[k] != null ? `${x(i)},${y(c[k])}` : '')).join(' ')}"/>`;
  const ticks = []; for (let v = Math.ceil(lo); v <= hi; v += 0.5) ticks.push(v);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">
    ${ticks.map((v) => `<line x1="${P}" x2="${W - P}" y1="${y(v)}" y2="${y(v)}" stroke="rgba(255,255,255,.06)"/><text x="${P - 6}" y="${y(v) + 4}" fill="#8a8f98" font-size="10" text-anchor="end">${v.toFixed(1)}%</text>`).join('')}
    ${line('y1', '#5c6068', 'stroke-dasharray="4 4"')}${line('m1', '#5e6ad2')}${line('now', '#ffffff')}
    ${curve.map((c, i) => `<circle cx="${x(i)}" cy="${y(c.now)}" r="3" fill="#ffffff"/><text x="${x(i)}" y="${H - 6}" fill="#8a8f98" font-size="10" text-anchor="middle">${c.label.replace(' month', 'm').replace(' year', 'y')}</text>`).join('')}
  </svg><div class="legend"><span><i style="background:#ffffff"></i>Now</span><span><i style="background:#5e6ad2"></i>1 month ago</span><span><i style="background:#5c6068"></i>1 year ago</span></div>`;
}

function ecoTile(s) {
  const o = s.obs || []; const last = o[o.length - 1]; const prev = o[Math.max(0, o.length - 13)];
  return `<div class="eco"><div class="dim small">${esc(s.label)} <a href="https://fred.stlouisfed.org/series/${esc(s.id)}" target="_blank" rel="noopener">${esc(s.id)} ↗</a></div>
    <div><b>${num(last?.[1], Math.abs(last?.[1] ?? 0) >= 1000 ? 0 : 2)}${s.unit === '%' ? '%' : ''}</b> <span class="dim small">${day(last?.[0])}</span></div>
    ${spark(o.slice(-80).map((x) => x[1]), { w: 200, h: 34, color: '#8b93ff' })}
    <div class="dim small">vs a year ago: ${prev ? (last[1] - prev[1] > 0 ? '+' : '') + num(last[1] - prev[1], Math.abs(last[1]) >= 1000 ? 0 : 2) : '–'}</div></div>`;
}

// ---------------------------------------------------------------- economy
export async function economy(el, tab = 'us') {
  const base = '#/economy';
  el.innerHTML = `<h2>Economy</h2><p class="lede">The US economy in detail, how other countries compare, and when the next market-moving numbers come out.</p>
    ${tabs([['us', 'United States'], ['countries', 'Countries'], ['calendar', 'Calendar']], tab, base)}<div id="ecobody"></div>`;
  const body = el.querySelector('#ecobody');
  if (tab === 'countries') return countries(body);
  const m = await opt('macro', 'macro.json');
  if (tab === 'calendar') {
    body.innerHTML = card('Market-moving releases', `<table class="grid"><tr><th>When</th><th>Release</th><th>In</th></tr>${(m?.events || []).slice(0, 40).map((e) => `<tr><td>${bothWall(e.date, e.nyTime)}</td><td class="${e.kind === 'fomc' ? 'hot' : ''}">${esc(e.name)}</td><td class="dim">${Math.round((new Date(e.date) - new Date(new Date().toISOString().slice(0, 10))) / 86400000)} days</td></tr>`).join('')}</table>`);
    return;
  }
  const mk = await opt('markets', 'macro/markets.json');
  body.innerHTML = `<div class="ecogrid">${(m?.series || []).map(ecoTile).join('')}</div>
    ${mk?.risk?.length ? `<h3 style="margin-top:22px">Credit, liquidity & sentiment</h3><div class="ecogrid">${mk.risk.map(ecoTile).join('')}</div>` : ''}
    ${mk?.curve?.length ? card('Yield curve', curveChart(mk.curve)) : ''}`;
}

const IMF_SHOW = [['NGDP_RPCH', 'GDP growth', '%', true], ['PCPIPCH', 'Inflation', '%', false], ['LUR', 'Unemployment', '%', false],
  ['GGXWDG_NGDP', 'Debt / GDP', '%', false], ['GGXCNL_NGDP', 'Budget balance', '%', true], ['BCA_NGDPD', 'Current account', '%', true], ['NGDPDPC', 'GDP / person', '$', true]];
let cSort = { k: 'NGDPD', dir: -1 };
async function countries(body) {
  const c = await opt('countries', 'macro/countries.json');
  if (!c) { body.innerHTML = none('Country data'); return; }
  const yr = new Date().getFullYear();
  // latest value up to this year (World Bank data lags 1-2 years; IMF has estimates for the current year)
  const lastPt = (cn, k, y) => { const s = (cn.imf[k] || []).filter((x) => x[0] <= y && x[1] != null); return s.length ? s[s.length - 1] : null; };
  const at = (cn, k, y) => lastPt(cn, k, y)?.[1];
  const prevOf = (cn, k, y) => { const l = lastPt(cn, k, y); return l ? at(cn, k, l[0] - 1) : undefined; };
  const yrOf = (cn, k) => lastPt(cn, k, yr)?.[0];
  const list = Object.entries(c.countries).map(([code, cn]) => ({ code, ...cn }));
  const val = (cn, k) => (k === 'yield' ? cn.yield10?.[cn.yield10.length - 1]?.[1] : k === 'mkt' ? cn.market?.ytd : k === 'mkt1y' ? cn.market?.y1 : at(cn, k, yr));
  list.sort((a, b) => ((val(a, cSort.k) ?? -1e9) - (val(b, cSort.k) ?? -1e9)) * cSort.dir);
  const th = (k, l) => `<th class="r sortable" data-k="${k}">${l}${cSort.k === k ? (cSort.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`;
  body.innerHTML = card(`Latest snapshot and markets ${help('Latest available yearly figure (IMF estimate for this year when available, otherwise the latest World Bank year; hover a number to see its year). Arrows compare with the year before. Stock market = that country\'s main ETF in US dollars. 10y yield = government bond yield (OECD via FRED).')}`,
    `<div class="scrollx"><table class="grid" id="ctab"><thead><tr><th>Country</th>${th('NGDPD', 'GDP $bn')}${IMF_SHOW.map(([k, l]) => th(k, l)).join('')}${th('yield', '10y yield')}${th('mkt', 'Stocks YTD')}${th('mkt1y', 'Stocks 1Y')}<th>Stocks, 3 months</th></tr></thead><tbody>${
      list.map((cn) => `<tr><td style="white-space:nowrap"><a href="#/economy/countries" data-c="${cn.code}">${esc(cn.name)}</a></td><td class="r">${num(at(cn, 'NGDPD', yr), 0)}</td>${IMF_SHOW.map(([k, , u, goodHigh]) => {
        const v = at(cn, k, yr), p = prevOf(cn, k, yr), vy = yrOf(cn, k);
        const arrow = v != null && p != null ? (v > p ? '<span class="small ' + (goodHigh ? 'up' : 'dn') + '">▲</span>' : v < p ? '<span class="small ' + (goodHigh ? 'dn' : 'up') + '">▼</span>' : '') : '';
        return `<td class="r" style="white-space:nowrap"${vy && vy < yr ? ` title="${vy} figure"` : ''}>${v == null ? '<span class="dim">–</span>' : u === '$' ? big(v, '$') : num(v, 1) + '%'} ${arrow}</td>`;
      }).join('')}<td class="r">${cn.yield10?.length ? num(cn.yield10[cn.yield10.length - 1][1], 2) + '%' : '<span class="dim">–</span>'}</td>
      <td class="r">${pct(cn.market?.ytd, 1)}</td><td class="r">${pct(cn.market?.y1, 1)}</td><td>${cn.market ? spark(cn.market.spark || [], { w: 90, h: 20 }) : ''}</td></tr>`).join('')}</tbody></table></div>`) +
    `<div id="cdetail"></div><p class="dim small">${esc(c.note || '')}. Sources: IMF / World Bank, OECD via FRED, country ETFs.</p>`;
  body.querySelector('thead').onclick = (e) => { const t = e.target.closest('th[data-k]'); if (t) { cSort = { k: t.dataset.k, dir: cSort.k === t.dataset.k ? -cSort.dir : -1 }; countries(body); } };
  body.querySelector('tbody').onclick = (e) => {
    const a = e.target.closest('a[data-c]'); if (!a) return; e.preventDefault();
    const cn = c.countries[a.dataset.c];
    body.querySelector('#cdetail').innerHTML = card(`${esc(cn.name)}: history and IMF forecast`, `<div class="ecogrid">${IMF_SHOW.map(([k, l, u]) => {
      const ser = cn.imf[k] || [];
      return `<div class="eco"><div class="dim small">${l}</div><b>${ser.length ? (u === '$' ? big(at(cn, k, yr), '$') : num(at(cn, k, yr), 1) + '%') : '–'}</b>
        ${spark(ser.map((x) => x[1]), { w: 200, h: 34, color: '#8b93ff' })}<div class="dim small">${ser[0]?.[0] ?? ''} → ${ser[ser.length - 1]?.[0] ?? ''} (later years are forecasts)</div></div>`;
    }).join('')}${cn.yield10 ? `<div class="eco"><div class="dim small">10-year government bond yield</div><b>${num(cn.yield10[cn.yield10.length - 1][1], 2)}%</b>${spark(cn.yield10.map((x) => x[1]), { w: 200, h: 34, color: '#8b93ff' })}</div>` : ''}</div>`);
    body.querySelector('#cdetail').scrollIntoView({ behavior: 'smooth' });
  };
}

// ---------------------------------------------------------------- sectors (whole US-listed market)
export async function sectors(el, tab = 'sector', metric = 'pe') {
  const u = await opt('universe', 'macro/universe.json');
  el.innerHTML = `<h2>Sectors & valuation</h2><p class="lede">${u ? `${u.total.n.toLocaleString()} US-listed companies (${u.total.withFin.toLocaleString()} with SEC financials for ${u.fiscalYear}), grouped by sector, industry, size and location. "Index" values weight companies by size (like an index); "median" is the typical company.` : ''}</p>
    ${tabs([['sector', 'By sector'], ['industry', 'By industry'], ['size', 'By size'], ['country', 'By country (HQ)'], ['state', 'By US state'], ['matrix', 'Sector × size'], ['history', 'Over time']], tab, '#/sectors')}<div id="secbody"></div>`;
  const body = el.querySelector('#secbody');
  if (!u) { body.innerHTML = none('Sector data'); return; }
  if (tab === 'matrix') return matrix(body, u, metric);
  if (tab === 'history') return secHistory(body);
  const groups = u[tab] || {};
  const metrics = u.metrics;
  const sel = localStorage.getItem('tt.secMode') || 'agg';
  const rows = Object.entries(groups).sort((a, b) => b[1].mcap - a[1].mcap).slice(0, tab === 'industry' ? 150 : 80);
  const ranges = {};
  metrics.forEach((m) => { const vs = rows.map(([, g]) => g[m.k]?.[sel] ?? g[m.k]?.med).filter((v) => v != null).sort((a, b) => a - b); ranges[m.k] = [vs[Math.floor(vs.length * 0.1)] ?? 0, vs[Math.floor(vs.length * 0.9)] ?? 1]; });
  const lowGood = new Set(['pe', 'ps', 'pb', 'evEbitda', 'evSales', 'debtEquity', 'sbcSales']);
  body.innerHTML = `<div class="filters"><span class="dim">Show</span><select id="mode"><option value="agg" ${sel === 'agg' ? 'selected' : ''}>Index (size-weighted)</option><option value="med" ${sel === 'med' ? 'selected' : ''}>Median company</option></select>
    <span class="dim small">Green = cheaper / stronger than other groups, rose = pricier / weaker. Hover a value for how many companies it uses.</span></div>
    <div class="card scrollx"><table class="grid"><thead><tr><th>${tab === 'sector' ? 'Sector' : tab === 'size' ? 'Size' : tab === 'industry' ? 'Industry' : tab === 'country' ? 'Country' : 'State'}</th><th class="r">Companies</th><th class="r">Market cap</th><th class="r">Today</th><th class="r">Up today</th>
    ${metrics.map((m) => `<th class="r">${esc(m.label)}</th>`).join('')}<th>Largest</th></tr></thead><tbody>${rows.map(([name, g]) => `<tr><td style="white-space:nowrap"><b>${esc(name)}</b></td><td class="r">${g.n}</td><td class="r">${big(g.mcap, '$')}</td><td class="r">${pct(g.chg)}</td><td class="r">${g.upPct ?? '–'}%</td>
      ${metrics.map((m) => { const v = g[m.k]?.[sel] ?? g[m.k]?.med ?? null; return `<td class="r" title="${g[m.k]?.n ?? 0} companies"><span class="cell" style="${shade(v, ...ranges[m.k], !lowGood.has(m.k))}">${fmtM(v, m.unit)}</span></td>`; }).join('')}
      <td class="small" style="white-space:nowrap">${(g.top || []).slice(0, 5).map((t) => (S.byT[t] ? tk(t) : esc(t))).join(' ')}</td></tr>`).join('')}</tbody></table></div>`;
  body.querySelector('#mode').onchange = (e) => { localStorage.setItem('tt.secMode', e.target.value); sectors(el, tab, metric); };
}

function matrix(body, u, metric) {
  const opts = [['pe', 'P/E', 'x'], ['ps', 'Price / sales', 'x'], ['opMargin', 'Operating margin', '%'], ['revGrowth', 'Revenue growth', '%'], ['roe', 'Return on equity', '%'], ['chg', 'Today %', 'c'], ['n', 'Companies', 'n']];
  const m = opts.find((o) => o[0] === metric) || opts[0];
  const cell = (v) => (v == null ? '' : m[2] === 'n' ? v.n : m[2] === 'c' ? pct(v.chg) : fmtM(v[m[0]]?.agg ?? v[m[0]]?.med, m[2]));
  body.innerHTML = `<div class="filters"><span class="dim">Metric</span>${opts.map(([k, l]) => `<a class="pill" href="#/sectors/matrix/${k}" style="${k === m[0] ? 'background:var(--navy);color:#fff' : ''}">${l}</a>`).join('')}</div>
    <div class="card scrollx"><table class="grid"><tr><th>Sector</th>${u.sizes.map((s) => `<th class="r">${esc(s)}</th>`).join('')}</tr>${Object.entries(u.sectorSize).map(([s, row]) => `<tr><td><b>${esc(s)}</b></td>${u.sizes.map((z) => `<td class="r">${cell(row[z])}</td>`).join('')}</tr>`).join('')}</table></div>`;
}

async function secHistory(body) {
  const h = await opt('secHist', 'macro/sector_history.json');
  if (!h || !Object.keys(h).length) { body.innerHTML = none('History'); return; }
  const days = (h.ALL || []).length;
  body.innerHTML = `<p class="dim">The robots save a snapshot every day, so these lines get longer over time (${days} day${days === 1 ? '' : 's'} so far). For long price history by sector, see the sector ETFs on the Markets page.</p>
    <div class="card scrollx"><table class="grid"><tr><th>Sector</th><th>Market cap</th><th>P/E (index)</th><th>Price / sales</th><th>Operating margin</th><th>Revenue growth</th></tr>${Object.entries(h).map(([s, rows]) => {
      const col = (i, f = (v) => v) => { const v = rows.map((r) => r[i]).filter((x) => x != null); return `<td style="white-space:nowrap">${spark(v, { w: 110, h: 22, color: '#8b93ff' })} <span class="small">${v.length ? f(v[v.length - 1]) : '–'}</span></td>`; };
      return `<tr><td><b>${esc(s === 'ALL' ? 'All companies' : s)}</b></td>${col(1, (v) => big(v * 1e9, '$'))}${col(3, (v) => v.toFixed(1) + 'x')}${col(4, (v) => v.toFixed(1) + 'x')}${col(5, (v) => (v * 100).toFixed(1) + '%')}${col(6, (v) => (v * 100).toFixed(1) + '%')}</tr>`;
    }).join('')}</table></div>`;
}

// ---------------------------------------------------------------- screener
let scr = { sort: 'mcapM', dir: -1, page: 0, q: '', sector: '', size: '', country: '' };
export async function screener(el) {
  const d = await opt('companies', 'macro/companies.json');
  if (!d) { el.innerHTML = `<h2>Screener</h2>${none('The screener')}`; return; }
  const C = Object.fromEntries(d.cols.map((c, i) => [c, i]));
  const opts = (k) => [...new Set(d.rows.map((r) => r[C[k]]))].filter(Boolean).sort();
  const LABEL = { t: 'Ticker', name: 'Name', sector: 'Sector', industry: 'Industry', country: 'Country', size: 'Size', mcapM: 'Mkt cap', price: 'Price', chg: 'Today', pe: 'P/E', ps: 'P/S', pb: 'P/B',
    evEbitda: 'EV/EBITDA', fcfYield: 'FCF yield', divYield: 'Div yield', grossMargin: 'Gross mgn', opMargin: 'Op mgn', netMargin: 'Net mgn', roe: 'ROE', revGrowth: 'Rev growth', debtEquity: 'Debt/Eq' };
  const pctCols = new Set(['fcfYield', 'divYield', 'grossMargin', 'opMargin', 'netMargin', 'roe', 'revGrowth']);
  const show = ['t', 'name', 'sector', 'industry', 'country', 'mcapM', 'price', 'chg', 'pe', 'ps', 'pb', 'evEbitda', 'fcfYield', 'divYield', 'grossMargin', 'opMargin', 'netMargin', 'roe', 'revGrowth', 'debtEquity'];
  const draw = () => {
    const q = scr.q.toLowerCase();
    let rows = d.rows.filter((r) => (!q || r[C.t].toLowerCase().startsWith(q) || r[C.name].toLowerCase().includes(q)) && (!scr.sector || r[C.sector] === scr.sector) && (!scr.size || r[C.size] === scr.size) && (!scr.country || r[C.country] === scr.country));
    const i = C[scr.sort];
    rows.sort((a, b) => { const x = a[i], y = b[i]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * scr.dir; });
    const total = rows.length; rows = rows.slice(scr.page * 100, scr.page * 100 + 100);
    const fmt = (k, v) => v == null ? '<span class="dim">–</span>' : k === 't' ? (S.byT[v] ? tk(v) : `<b>${esc(v)}</b>`) : k === 'mcapM' ? big(v * 1e6, '$') : k === 'chg' ? pct(v) : k === 'price' ? num(v)
      : pctCols.has(k) ? `${(v * 100).toFixed(1)}%` : typeof v === 'number' ? v.toFixed(1) : `<span class="${k === 'name' ? '' : 'dim'}">${esc(String(v).slice(0, k === 'name' ? 34 : 26))}</span>`;
    el.innerHTML = `<h2>Screener</h2><p class="lede">The 3,000 largest US-listed companies with their valuation and quality ratios, from SEC filings. Filter, sort, and click a column header.</p>
      <div class="filters"><input type="text" id="q" placeholder="Ticker or name" value="${esc(scr.q)}">
      ${['sector', 'size', 'country'].map((k) => `<select data-f="${k}"><option value="">All ${k === 'size' ? 'sizes' : k === 'country' ? 'countries' : 'sectors'}</option>${opts(k).map((o) => `<option ${scr[k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`).join('')}
      <span class="dim">${total.toLocaleString()} companies</span>
      <span style="margin-left:auto">${scr.page > 0 ? '<button class="chips-btn btn" id="prev" style="margin:0">‹ Prev</button>' : ''} ${(scr.page + 1) * 100 < total ? '<button class="btn" id="next" style="margin:0">Next ›</button>' : ''}</span></div>
      <div class="card scrollx"><table class="grid"><thead><tr>${show.map((k) => `<th class="sortable ${['t', 'name', 'sector', 'industry', 'country'].includes(k) ? '' : 'r'}" data-k="${k}">${LABEL[k]}${scr.sort === k ? (scr.dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${show.map((k) => `<td class="${['t', 'name', 'sector', 'industry', 'country'].includes(k) ? '' : 'r'}" style="white-space:nowrap">${fmt(k, r[C[k]])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    el.querySelector('thead').onclick = (e) => { const th = e.target.closest('th'); if (th) { scr = { ...scr, sort: th.dataset.k, dir: scr.sort === th.dataset.k ? -scr.dir : -1, page: 0 }; draw(); } };
    el.querySelectorAll('select[data-f]').forEach((s) => (s.onchange = () => { scr = { ...scr, [s.dataset.f]: s.value, page: 0 }; draw(); }));
    const qi = el.querySelector('#q'); qi.onchange = () => { scr = { ...scr, q: qi.value.trim(), page: 0 }; draw(); };
    el.querySelector('#next')?.addEventListener('click', () => { scr.page++; draw(); });
    el.querySelector('#prev')?.addEventListener('click', () => { scr.page--; draw(); });
  };
  draw();
}

// ---------------------------------------------------------------- tools: position size for prop-firm rules
export async function tools(el) {
  const g = (k, d) => settings.get('tool.' + k, d);
  el.innerHTML = `<h2>Tools</h2><p class="lede">Position size from your risk rules. Your inputs are remembered on this browser.</p>
    <div class="cols2e">${card('Position size calculator', `
      <label>Stock <select id="t">${S.overview.tickers.map((f) => `<option ${f.t === g('t', 'NVDA') ? 'selected' : ''}>${f.t}</option>`).join('')}</select></label>
      <label>Account size ($) <input type="number" id="acct" value="${esc(g('acct', '50000'))}"></label>
      <label>Risk per trade (% of account) <input type="number" id="risk" step="0.05" value="${esc(g('risk', '0.5'))}"></label>
      <label>Max daily loss allowed by the prop firm ($) <input type="number" id="dll" value="${esc(g('dll', '1000'))}"></label>
      <label>Entry price <input type="number" id="entry" step="0.01" placeholder="blank = current price"></label>
      <label>Stop distance <select id="mode"><option value="atr">Fraction of ATR (normal daily range)</option><option value="price">Stop price I type</option></select></label>
      <label id="atrl">ATR multiple <input type="number" id="k" step="0.05" value="${esc(g('k', '0.5'))}"></label>
      <label id="stopl" hidden>Stop price <input type="number" id="stop" step="0.01"></label>
      <label>Target (R multiple) <input type="number" id="rr" step="0.5" value="${esc(g('rr', '2'))}"></label>`)}
      <div id="out"></div></div>`;
  const $ = (id) => el.querySelector('#' + id);
  const calc = () => {
    ['t', 'acct', 'risk', 'dll', 'k', 'rr'].forEach((k) => settings.set('tool.' + k, $(k).value));
    const f = S.byT[$('t').value]; const p = px(f.t);
    const entry = parseFloat($('entry').value) || p.p;
    const atr = f.atr || 0;
    const byAtr = $('mode').value === 'atr';
    $('atrl').hidden = !byAtr; $('stopl').hidden = byAtr;
    const stopDist = byAtr ? atr * parseFloat($('k').value || 0) : Math.abs(entry - parseFloat($('stop').value || entry));
    const riskUsd = parseFloat($('acct').value || 0) * parseFloat($('risk').value || 0) / 100;
    const shares = stopDist > 0 ? Math.floor(riskUsd / stopDist) : 0;
    const rr = parseFloat($('rr').value || 0);
    $('out').innerHTML = card(`${esc(f.t)} at ${num(entry)}`, `<div class="kpis">
      <div class="kpi"><span class="l">Shares</span><span class="v">${shares.toLocaleString()}</span></div>
      <div class="kpi"><span class="l">Position value</span><span class="v">${big(shares * entry, '$')}</span></div>
      <div class="kpi"><span class="l">Risk if stopped</span><span class="v dn">$${(shares * stopDist).toFixed(0)}</span></div>
      <div class="kpi"><span class="l">Stop (long / short)</span><span class="v" style="font-size:15px">${num(entry - stopDist)} / ${num(entry + stopDist)}</span></div>
      <div class="kpi"><span class="l">Target ${rr}R (long / short)</span><span class="v" style="font-size:15px">${num(entry + stopDist * rr)} / ${num(entry - stopDist * rr)}</span></div>
      <div class="kpi"><span class="l">Losing trades to hit daily limit</span><span class="v">${shares * stopDist > 0 ? Math.floor(parseFloat($('dll').value || 0) / (shares * stopDist)) : '–'}</span></div></div>
      <p class="dim small">ATR ${num(atr)} (${num(f.atrPct, 1)}% of price) is the stock's normal daily range over 14 days. A stop at ${$('k').value}× ATR is ${num(stopDist)} away. Check your prop firm's rules on max position size and buying power.</p>`);
  };
  el.querySelectorAll('input,select').forEach((i) => i.addEventListener('input', calc));
  calc();
}

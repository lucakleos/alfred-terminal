// Watchlist page: Luca's 4 trading stocks, live. Prices, minute chart with VWAP, news, SEC filings, insider trades,
// halts, StockTwits chatter, big holders. Live data comes from the site's own helper (/api/..., see worker.js),
// prices also from the Finnhub feed when a key is saved. Refreshes every 20 s in the session, every 2 min outside it.
import { S, addLive, company, lazy, px, settings } from './store.js';
import { NY, both, fromWall, session, minutesIntoSession, expectedVolumeShare } from './time.js';
import { esc, help, num, pct } from './ui.js';
import { HALT_REASON, TYPE_LABEL, filingItems } from './livesrc.js';

export const FOCUS_DEFAULT = ['USAR', 'WRBY', 'UMAC', 'FLY'];
const NAMES = { USAR: 'USA Rare Earth', WRBY: 'Warby Parker', UMAC: 'Unusual Machines', FLY: 'Firefly Aerospace' };
const L = { live: {}, slow: {}, chart: {}, seen: null, timer: null, slowAt: 0, err: null, filter: { s: 'ALL', k: 'all' }, side: null, el: null };

export const focusList = () => S.overview?.focus || FOCUS_DEFAULT;
const fhHeader = () => { const k = settings.get('finnhub'); return k ? { 'X-Fh': k } : {}; };

async function api(path) {
  const r = await fetch(path, { headers: fhHeader() });
  if (!r.ok) throw new Error(`${path.split('?')[0]}: ${r.status}`);
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('json')) throw new Error('live helper not running (site is serving files only)');
  return r.json();
}

async function refresh(force) {
  const list = focusList();
  const jobs = list.flatMap((s) => [
    api(`/api/live?s=${s}`).then((d) => { L.live[s] = d; }),
    api(`/api/chart?s=${s}`).then((d) => { if (!d.err) L.chart[s] = d; }),
  ]);
  if (force || Date.now() - L.slowAt > 15 * 60000) { L.slowAt = Date.now(); jobs.push(...list.map((s) => api(`/api/slow?s=${s}`).then((d) => { L.slow[s] = d; }))); }
  const res = await Promise.allSettled(jobs);
  // SEC can refuse the live helper: use the filings the hourly robots collected instead
  await Promise.all(list.map(async (s) => {
    const d = L.live[s]; if (!d || d.src?.sec === 'ok' || d.robotSec) return;
    try { const c = await company(s); d.feed = [...d.feed, ...filingItems(c.filings).filter((f) => Date.now() / 1000 - f.ts < 30 * 86400)].sort((a, b) => b.ts - a.ts); d.robotSec = true; delete d.src.sec; } catch { /* no company file yet */ }
  }));
  const bad = res.filter((r) => r.status === 'rejected');
  L.err = bad.length === res.length ? bad[0].reason.message : null;
  noticeNew();
}

// --------------------------------------------------------------- live alerts from what just arrived
function noticeNew() {
  const items = allItems();
  if (!L.seen) { L.seen = new Set(items.map((i) => i.key)); return; }
  for (const it of items) {
    if (L.seen.has(it.key)) continue;
    L.seen.add(it.key); it.fresh = Date.now();
    if (Date.now() / 1000 - it.ts < 3 * 3600) addLive(`focus:${it.key}`, it.level >= 3 || it.tone < 0 ? 'high' : 'med', it.s, `${it.s}: ${TYPE_LABEL[it.type] || 'News'}: ${it.title}`, it.source || '');
  }
  for (const s of focusList()) {
    const d = L.live[s];
    for (const h of d?.halts || []) if (!h.resumeTrade) addLive(`halt:${s}:${h.time}`, 'high', s, `${s} trading halted at ${h.time} NY`, HALT_REASON[h.reason] || h.reason);
    const c = d?.chatter;
    if (c && c.perHour && c.last1h >= 6 && c.last1h >= 3 * c.perHour) addLive(`chat:${s}`, 'med', s, `${s} chatter spike: ${c.last1h} StockTwits posts in the last hour (usual ${c.perHour}/h)`, '');
    const ch = L.chart[s], q = price(s);
    if (ch?.vwap?.length > 15 && q.p) {
      const v = ch.vwap.at(-1)[1], side = q.p > v ? 'above' : 'below', key = `vw:${s}`;
      if (L[key] && L[key] !== side) addLive(`vwap:${s}:${side}`, 'low', s, `${s} crossed ${side} VWAP (${num(v)})`, `Now ${num(q.p)}`);
      L[key] = side;
    }
  }
}

// --------------------------------------------------------------- data helpers
function price(s) {
  const f = px(s), q = L.live[s]?.quote;
  if (f.live && f.p) return { p: f.p, pct: f.chg, src: 'Finnhub live trades', ts: f.ts };
  if (q?.p) return { p: q.p, pct: q.pct, chg: q.chg, src: `Nasdaq ${q.realtime ? 'real-time' : 'delayed'} last sale`, when: q.when, q };
  return { p: f.p, pct: f.chg, src: 'last close (robots)' };
}

function insiderItems(s) {
  return (L.slow[s]?.insiders || []).map((x) => {
    const ts = Math.round(Date.parse(`${x.filed || x.date}T17:00:00Z`) / 1000), val = x.shares && x.price ? x.shares * x.price : null;
    return { kind: 'insider', s, ts, type: x.buy ? 'insider_buy' : 'insider_sell', tone: x.buy ? 1 : -1, level: x.buy ? 3 : 2, trust: 'official', source: 'SEC Form 4',
      title: `${x.name}${x.role ? ` (${x.role})` : ''} ${x.buy ? 'bought' : 'sold'} ${num(x.shares, 0)} shares${x.price ? ` at $${num(x.price)}` : ''}${val ? ` (${big(val)})` : ''}`,
      url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${s}&type=4`, dateOnly: true };
  });
}
const big = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);

function allItems() {
  const out = [];
  for (const s of focusList()) {
    const ins = insiderItems(s), insDays = new Set(ins.map((i) => new Date(i.ts * 1000).toISOString().slice(0, 10)));
    for (const it of L.live[s]?.feed || []) {
      if (it.kind === 'filing' && it.form === '4' && insDays.has(new Date(it.ts * 1000).toISOString().slice(0, 10))) continue;
      out.push({ ...it, s, key: `${s}|${it.kind}|${it.ts}|${it.title}` });
    }
    for (const it of ins) if (Date.now() / 1000 - it.ts < 45 * 86400) out.push({ ...it, key: `${s}|ins|${it.title}` });
    for (const h of L.live[s]?.halts || []) {
      const [m, d, y] = h.date.split('/'), ts = Math.round(fromWall(`${y}-${m}-${d}`, h.time.slice(0, 5), NY) / 1000);
      out.push({ kind: 'halt', s, ts, type: 'halt', tone: 0, level: 3, trust: 'official', source: 'Nasdaq Trader', url: 'https://www.nasdaqtrader.com/trader.aspx?id=TradeHalts',
        title: `Trading halted at ${h.time} NY: ${HALT_REASON[h.reason] || h.reason}${h.resumeTrade ? `, resumed ${h.resumeTrade}` : ', not resumed yet'}`, key: `${s}|halt|${h.time}` });
    }
  }
  const seenT = new Set();
  return out.filter((i) => i.ts && !seenT.has(i.key) && seenT.add(i.key)).sort((a, b) => b.ts - a.ts);
}

// price at a past moment (today's minute bars), for "since news"
function priceAt(s, ts) {
  const b = L.chart[s]?.bars; if (!b?.length || ts < b[0][0]) return null;
  let p = null; for (const x of b) { if (x[0] > ts) break; p = x[1]; } return p;
}

// --------------------------------------------------------------- the odds line
const KIND_KIND = { insider: 'insider', halt: 'halt' };
function impactLine(it) {
  const I = S.impact, st = I?.types?.[it.type], nd = I?.normalDay;
  const how = st ? esc(`${st.how || ''} ${I.note || ''}`) : '';
  if (it.type === 'other') return '';
  if (st && st.n >= 20) {
    if (st.afterTheFact) return `<span class="odds tested" title="${how}">Tested on ${st.n} past cases: after stories like this the next close was a coin flip (${100 - st.downPct}% up). The move already happened.</span>`;
    if (st.clear && Math.abs(st.med) >= 0.5) {
      const neg = st.med < 0, share = neg ? st.downPct : 100 - st.downPct;
      return `<span class="odds tested" title="${how}">Tested on ${st.n} past cases: ${share}% ${neg ? 'fell' : 'rose'} by the next close, typical move ${pct(st.med, 1)}${nd ? ` (a normal day moves about ${num(nd, 1)}% either way)` : ''}.</span>`;
    }
    return `<span class="odds tested" title="${how}">Tested on ${st.n} past cases: no reliable lean (${st.downPct}% fell, ${100 - st.downPct}% rose by the next close). Expect a normal-sized move either way.</span>`;
  }
  if (it.type === 'halt') return '<span class="odds rough">Halts in small stocks often reopen with a big gap. Wait for the reopen before acting.</span>';
  const rough = { '-1': 'news like this usually pushes the price down', 1: 'news like this usually helps the price' }[String(it.tone)];
  if (!rough) return '';
  return `<span class="odds rough">Rough guess${st ? ` (only ${st.n} past cases, too few to test)` : ', not tested yet'}: ${rough}.</span>`;
}

// --------------------------------------------------------------- drawing
function mini(s) {
  const c = L.chart[s]; if (!c?.bars?.length) return '<div class="fw-chart dim small">No minute data yet</div>';
  const today = c.bars.filter((b) => b[0] >= c.open - 6 * 3600);
  const pts = today.length > 2 ? today : c.bars;
  const W = 300, H = 74, xs = pts.map((b) => b[0]), ys = pts.map((b) => b[1]).concat(c.prevClose ? [c.prevClose] : []);
  const x0 = Math.min(c.open - 30 * 60, xs[0]), x1 = Math.max(c.close, xs.at(-1)), lo = Math.min(...ys), hi = Math.max(...ys), r = hi - lo || 1;
  const X = (t) => ((t - x0) / (x1 - x0)) * W, Y = (v) => H - 4 - ((v - lo) / r) * (H - 8);
  const line = (arr) => arr.map((b, i) => `${i ? 'L' : 'M'}${X(b[0]).toFixed(1)},${Y(b[1]).toFixed(1)}`).join('');
  const last = pts.at(-1)[1], up = c.prevClose ? last >= c.prevClose : true;
  return `<svg class="fw-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <rect x="${X(c.open)}" y="0" width="${X(c.close) - X(c.open)}" height="${H}" fill="rgba(255,255,255,.025)"/>
    ${c.prevClose ? `<line x1="0" x2="${W}" y1="${Y(c.prevClose)}" y2="${Y(c.prevClose)}" stroke="#5c6068" stroke-dasharray="2 3" stroke-width="1"/>` : ''}
    ${c.vwap?.length > 1 ? `<path d="${line(c.vwap)}" fill="none" stroke="#8b93ff" stroke-width="1.2" stroke-dasharray="4 3"/>` : ''}
    <path d="${line(pts)}" fill="none" stroke="${up ? '#4cc38a' : '#f0616d'}" stroke-width="1.6"/></svg>`;
}

function volNow(s) {
  const q = L.live[s]?.quote, f = S.byT[s], m = minutesIntoSession();
  const nas = L.chart[s]?.volume;
  // Nasdaq's free chart only counts trades on Nasdaq (often under half the market). Scale it up to the whole
  // market with the share measured on recent days, so it compares fairly with the 20-day average.
  const k = nas ? f?.nasdaqShare : 1, vol = nas ? (k ? Math.round(nas / k) : nas) : q?.vol;
  if (!vol) return null;
  const avg = f?.avgVol20, share = m != null ? expectedVolumeShare(m) : 1;
  return { vol, est: !!(nas && k), x: avg && k ? vol / (avg * share) : null };
}

function cardHtml(s) {
  const d = L.live[s], p = price(s), c = L.chart[s], ch = d?.chatter, v = volNow(s);
  const vw = c?.vwap?.length ? c.vwap.at(-1)[1] : null, vsV = vw && p.p ? (p.p / vw - 1) * 100 : null;
  const q = d?.quote, rngPos = q?.hi > q?.lo && p.p ? Math.max(0, Math.min(100, ((p.p - q.lo) / (q.hi - q.lo)) * 100)) : null;
  const halt = (d?.halts || []).find((h) => !h.resumeTrade);
  const top = (d?.feed || []).find((i) => i.kind === 'news');
  const bullPct = ch && ch.bull + ch.bear ? Math.round((ch.bull / (ch.bull + ch.bear)) * 100) : null;
  const chatX = ch?.perHour ? ch.last1h / ch.perHour : null;
  return `<a class="fw-card ${p.pct > 0 ? 'up' : p.pct < 0 ? 'dn' : ''}" href="#/c/${s}">
    <div class="fw-h"><b>${s}</b><span class="dim small">${esc(NAMES[s] || S.byT[s]?.name || '')}</span>${halt ? '<span class="badge halt">HALTED</span>' : ''}</div>
    <div class="fw-p"><span class="big">${p.p != null ? num(p.p) : '–'}</span> <span class="${p.pct > 0 ? 'up' : p.pct < 0 ? 'dn' : 'dim'}">${pct(p.pct)}</span></div>
    ${mini(s)}
    <div class="fw-stats">
      <div><span class="dim">vs VWAP ${help('VWAP: the average price paid today, weighted by volume (dashed purple line). Above it, buyers are in control today; below it, sellers.')}</span><b class="${vsV > 0 ? 'up' : vsV < 0 ? 'dn' : ''}">${vsV != null ? pct(vsV, 1) : '–'}</b></div>
      <div><span class="dim">Volume ${help('Shares traded today in the regular session across the whole market, and how that compares with a normal day by this time (20-day average, adjusted for the usual busy open and close). ~ means estimated: the free live feed only sees Nasdaq trades, so it is scaled up using the share Nasdaq had on recent days.')}</span><b>${v ? `${v.est ? '~' : ''}${bigN(v.vol)}${v.x ? ` <span class="${v.x >= 2 ? 'hot' : v.x >= 1.3 ? 'warm' : 'dim'}">${v.x.toFixed(1)}×</span>` : ''}` : '–'}</b></div>
      <div><span class="dim">Day range ${help("Where the price sits between today's low (left) and high (right).")}</span><b>${rngPos != null ? `<span class="rng"><i style="left:${rngPos}%"></i></span>` : '–'}</b></div>
      <div><span class="dim">Chatter ${help('StockTwits posts in the last hour, compared with the usual pace, and the share of bullish tags among the posts that have one.')}</span><b>${ch ? `${ch.last1h}/h${chatX != null && chatX >= 2 && ch.last1h >= 4 ? ` <span class="hot">${chatX.toFixed(1)}×</span>` : ''}${bullPct != null ? ` <span class="dim">· ${bullPct}% bull</span>` : ''}` : '–'}</b></div>
    </div>
    ${top ? `<div class="fw-top small"><span class="badge t-${top.type}">${esc(TYPE_LABEL[top.type] || 'News')}</span> ${esc(top.title)} <span class="dim">· ${agoTxt(top.ts)}</span></div>` : '<div class="fw-top small dim">No news in the last days</div>'}
    <div class="fw-src dim">${esc(p.src)}${p.when ? ' · ' + esc(p.when) : ''}</div></a>`;
}
const bigN = (v) => (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? Math.round(v / 1e3) + 'k' : Math.round(v));
function agoTxt(ts) {
  const m = Math.round((Date.now() / 1000 - ts) / 60);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 24 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}

const KINDS = [['all', 'Everything'], ['news', 'News'], ['filing', 'SEC filings'], ['insider', 'Insiders'], ['halt', 'Halts']];
const TRUST = { official: 'Official', reliable: 'Reliable newsroom', opinion: 'Opinion', unverified: 'Unverified' };

function itemHtml(it) {
  const now = price(it.s).p, then = priceAt(it.s, it.ts), since = now && then ? (now / then - 1) * 100 : null;
  const fresh = it.fresh && Date.now() - it.fresh < 10 * 60000;
  return `<div class="fi ${it.tone < 0 ? 'neg' : it.tone > 0 ? 'pos' : ''} ${fresh ? 'fresh' : ''} ${it.level >= 3 ? 'big' : ''}">
    <div class="fi-l"><a class="tk" href="#/c/${it.s}">${it.s}</a><div class="small">${it.dateOnly ? `<span class="dim">filed ${new Date(it.ts * 1000).toISOString().slice(0, 10)}</span>` : both(it.ts)}</div></div>
    <div class="fi-m"><span class="badge t-${it.type}">${esc(TYPE_LABEL[it.type] || (it.kind === 'insider' ? 'Insider trade' : 'News'))}</span>${fresh ? ' <span class="badge new">NEW</span>' : ''}
      ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener">${esc(it.title)}</a>` : esc(it.title)}
      <div class="fi-s dim small">${esc(it.source || '')}${it.trust ? ` · ${TRUST[it.trust] || it.trust}` : ''}${it.also?.length ? ` · also in ${esc(it.also.join(', '))}` : ''}</div>
      ${impactLine(it) ? `<div class="fi-i small">${impactLine(it)}</div>` : ''}</div>
    <div class="fi-r">${since != null ? `<span class="${since > 0 ? 'up' : since < 0 ? 'dn' : 'dim'}">${pct(since, 1)}</span><div class="dim small">since</div>` : ''}</div></div>`;
}

function feedHtml() {
  const f = L.filter;
  const list = allItems().filter((i) => (f.s === 'ALL' || i.s === f.s) && (f.k === 'all' || i.kind === f.k)).slice(0, 80);
  return `<div class="fw-filter">${['ALL', ...focusList()].map((s) => `<button data-fs="${s}" class="chip ${f.s === s ? 'on' : ''}">${s === 'ALL' ? 'All 4' : s}</button>`).join('')}
    <span class="sep"></span>${KINDS.map(([k, l]) => `<button data-fk="${k}" class="chip ${f.k === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${list.length ? list.map(itemHtml).join('') : '<div class="dim pad">Nothing yet.</div>'}`;
}

function sideHtml() {
  const s = L.side || focusList()[0], sl = L.slow[s] || {}, ch = L.live[s]?.chatter, h = sl.holders;
  const tabsH = `<div class="fw-filter">${focusList().map((x) => `<button data-side="${x}" class="chip ${x === s ? 'on' : ''}">${x}</button>`).join('')}</div>`;
  const ins = (sl.insiders || []).slice(0, 8).map((x) => `<div class="row small"><span><b class="${x.buy ? 'up' : 'dn'}">${x.buy ? 'BUY' : 'SELL'}</b> ${esc(x.name)}${x.role ? ` <span class="dim">${esc(x.role)}</span>` : ''}</span><span class="dim">${esc(x.date)}</span><span>${num(x.shares, 0)} @ ${num(x.price)}</span></div>`).join('');
  const cnt = sl.insiderCounts ? `<div class="small dim" style="margin:4px 0 8px">Last 3 months: ${sl.insiderCounts['Number of Open Market Buys']?.m3 ?? 0} buys, ${sl.insiderCounts['Number of Sells']?.m3 ?? 0} sells · 12 months: ${sl.insiderCounts['Number of Open Market Buys']?.m12 ?? 0} buys, ${sl.insiderCounts['Number of Sells']?.m12 ?? 0} sells</div>` : '';
  const hold = h ? `<div class="small dim" style="margin-bottom:6px">Funds own ${h.pct ?? '–'}% of the shares. Last quarter ${h.increased} added, ${h.decreased} cut, ${h.newPos} new, ${h.soldOut} sold out.</div>
    ${h.top.slice(0, 8).map((x) => `<div class="row small"><span>${esc(x.name)}</span><span class="${x.chg > 0 ? 'up' : x.chg < 0 ? 'dn' : 'dim'}">${x.chg > 0 ? '+' : ''}${num(x.chgPct, 0)}%</span><span class="dim">${bigN(x.shares)} sh · ${esc(x.date)}</span></div>`).join('')}` : '<div class="dim small">Not loaded yet.</div>';
  const si = sl.shortInterest?.[0];
  const sh = si ? `<div class="small">Short interest ${bigN(si.shares)} shares on ${esc(si.date)}${h?.sharesOut ? ` (about ${((si.shares / (h.sharesOut * 1e6)) * 100).toFixed(1)}% of all shares)` : ''}, ${num(si.days, 1)} days to cover${sl.shortInterest[1] ? `, ${si.shares > sl.shortInterest[1].shares ? 'up' : 'down'} from ${bigN(sl.shortInterest[1].shares)} two weeks before` : ''}.</div>`
    : '<div class="small dim">Short interest: Nasdaq only publishes it for Nasdaq-listed stocks.</div>';
  const rec = sl.recs?.[0];
  const recH = rec ? `<div class="small">Analysts (${esc(rec.period)}): ${rec.strongBuy + rec.buy} buy, ${rec.hold} hold, ${rec.sell + rec.strongSell} sell</div>` : '';
  const posts = (ch?.posts || []).slice(0, 8).map((p) => `<div class="post small"><span class="${p.sent === 'Bullish' ? 'up' : p.sent === 'Bearish' ? 'dn' : 'dim'}">${p.sent ? p.sent.slice(0, 4) : '····'}</span> <span class="dim">${agoTxt(p.ts)} · ${esc(p.user || '')}${p.followers > 1000 ? ` (${bigN(p.followers)} followers)` : ''}</span><div>${esc(p.body)}</div></div>`).join('');
  return `${tabsH}
    <section class="card tight"><h3>Insider trades ${help('Officers, directors and 10%+ owners must report their trades within 2 business days (SEC Form 4). Open-market buys with their own money are the strongest signal.')}</h3>${cnt}${ins || '<div class="dim small">None reported recently.</div>'}</section>
    <section class="card tight"><h3>Big investors ${help('Funds that manage over $100M report what they hold every quarter (13F), up to 45 days late. A 13G/13D filing means someone crossed 5% of the company.')}</h3>${hold}</section>
    <section class="card tight"><h3>Short sellers and analysts</h3>${sh}${recH}</section>
    <section class="card tight"><h3>What people say (StockTwits) ${help('The latest posts from StockTwits. Posters tag themselves Bullish or Bearish. Useful to sense the crowd, never as a fact.')}</h3>${ch ? `<div class="small dim" style="margin-bottom:6px">${ch.watchers ? `${bigN(ch.watchers)} people watch it · ` : ''}${ch.last1h} posts in the last hour, usual ${ch.perHour}/h</div>` : ''}${posts || '<div class="dim small">No posts loaded.</div>'}</section>`;
}

function headerHtml() {
  const ss = session();
  const items = allItems(), hot = items.find((i) => i.kind !== 'insider' && Date.now() / 1000 - i.ts < 6 * 3600 && (i.level >= 3 || i.tone));
  const src = focusList().map((s) => L.live[s]?.src).filter(Boolean);
  const bad = new Set(); src.forEach((o) => Object.entries(o).forEach(([k, v]) => v !== 'ok' && bad.add(k)));
  const SRCN = { info: 'Nasdaq quotes', nqnews: 'Nasdaq news', gnews: 'Google News', sa: 'Seeking Alpha', st: 'StockTwits', halts: 'halts', sec: 'SEC', fhnews: 'Finnhub news' };
  return `<div class="fw-head">
    <div><span class="badge ${ss.state === 'open' ? 'live' : ''}">${ss.label}</span> <span class="dim small">${L.err ? `<span class="dn">${esc(L.err)}</span>` : `updated ${both(new Date(), { secs: true })} · every ${ss.state === 'open' || ss.state === 'pre' ? '20 s' : '2 min'}`}</span>
      ${bad.size ? ` <span class="small warm" title="These sources did not answer on the last refresh">not answering: ${[...bad].map((k) => SRCN[k] || k).join(', ')}</span>` : ''}</div>
    ${hot ? `<div class="fw-hot">${hot.s} · ${esc(TYPE_LABEL[hot.type] || 'News')} in at ${both(hot.ts)}: ${esc(hot.title)}<div class="small">${impactLine(hot) || ''}</div></div>` : ''}</div>`;
}

function render() {
  const el = L.el; if (!el || !document.body.contains(el)) return stop();
  const keep = el.querySelector('.fw-feed')?.scrollTop;
  el.querySelector('#fw-head').innerHTML = headerHtml();
  el.querySelector('#fw-cards').innerHTML = focusList().map(cardHtml).join('');
  el.querySelector('.fw-feed').innerHTML = feedHtml();
  el.querySelector('#fw-side').innerHTML = sideHtml();
  if (keep) el.querySelector('.fw-feed').scrollTop = keep;
}

function stop() { clearTimeout(L.timer); L.timer = null; L.el = null; }

async function loop() {
  if (!L.el || !document.body.contains(L.el) || !location.hash.startsWith('#/watchlist')) return stop();
  await refresh().catch((e) => { L.err = e.message; });
  render();
  const st = session().state;
  L.timer = setTimeout(loop, st === 'open' || st === 'pre' ? 20000 : 120000);
}

export async function focusPage(el) {
  stop();
  L.el = el;
  lazy('impact', 'impact.json').catch(() => null);
  el.innerHTML = `<h2>Watchlist <span class="dim small" style="font-weight:400">· your 4 trading stocks, live</span></h2>
    <div id="fw-head"></div>
    <div id="fw-cards" class="fw-cards">${focusList().map((s) => `<div class="fw-card"><b>${s}</b><div class="dim small">loading…</div></div>`).join('')}</div>
    <div class="fw-cols"><div><h3 style="margin-top:6px">Live feed ${help('Everything touching your 4 stocks, newest first: news from Nasdaq, Seeking Alpha, Google News and Finnhub; SEC filings straight from EDGAR (share sales flagged in red); insider trades; trading halts. "since" = how the price moved after the item came out (today only). The odds line under an item says what usually happened after this type of news.')}</h3><div class="fw-feed"></div></div>
    <div id="fw-side"></div></div>
    <p class="small dim">The 41 big companies you followed before are still on <a href="#/big">Big companies</a> and on Market Overview.</p>`;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.fs) L.filter.s = b.dataset.fs; else if (b.dataset.fk) L.filter.k = b.dataset.fk; else if (b.dataset.side) L.side = b.dataset.side; else return;
    render();
  });
  await refresh(true).catch((e) => { L.err = e.message; });
  render();
  const st = session().state;
  L.timer = setTimeout(loop, st === 'open' || st === 'pre' ? 20000 : 120000);
}

// live price ticks from the Finnhub feed redraw the cards only (cheap)
export function focusTick() {
  if (!L.el || !document.body.contains(L.el)) return;
  const c = L.el.querySelector('#fw-cards'); if (c) c.innerHTML = focusList().map(cardHtml).join('');
}

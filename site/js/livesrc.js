// Parsers for the live sources of the focus stocks. Shared by the Cloudflare helper (worker.js) and the browser,
// so no DOM here: plain regex and JSON only. Also holds the news "type" rules used for the impact odds
// (collector/impact.py has the same rules in Python; keep them in step).

export const ALIAS = {
  USAR: ['usa rare earth'], WRBY: ['warby parker', 'warby'], UMAC: ['unusual machines'],
  FLY: ['firefly aerospace', 'firefly', 'blue ghost', 'alpha rocket'],
};

// News types, checked in this order. tone = the usual direction people expect (a rough guess, not a measurement).
export const TYPES = [
  ['lawfirm', 'Law-firm advert', 0, /\b(class action|law firm|shareholder alert|investor alert|lead plaintiff|rosen law|pomerantz|levi & korsinsky|bragar|faruqi|glancy|bronstein|kessler topaz|schall law|gross law|robbins geller|portnoy|block & leviton|johnson fistel|halper sadeh|hagens berman|securities fraud (lawsuit|investigation)|reminds .* (investors|shareholders))\b/i],
  ['offering', 'Share sale (dilution)', -1, /\b(public offering|registered direct|private placement|at[- ]the[- ]market|atm (program|offering|facility)|equity (offering|raise)|prices? .{0,40}offering|priced .{0,40}offering|offering of .{0,30}(shares|common stock|units|warrants)|convertible (notes?|senior notes?) offering|shelf registration|dilut\w*)\b/i],
  ['setback', 'Setback / problem', -1, /\b(anomaly|mishap|failure|failed|fails|explo\w+|scrub(bed|s)?|delay(s|ed)?|postpone\w*|recall\w*|going concern|delist\w*|non-?compliance|short[- ]seller|short report|subpoena|probe|investigation|lawsuit|sued|resign\w*|steps down|guidance cut|cuts? (guidance|outlook|forecast)|lowers? (guidance|outlook|forecast)|misses|missed|layoffs?|restructur\w*)\b/i],
  ['downgrade', 'Analyst downgrade', -1, /\b(downgrade\w*|cuts? .{0,20}(price )?target|lowers? .{0,20}(price )?target|underperform|underweight|sell rating)\b/i],
  ['upgrade', 'Analyst upgrade / bullish call', 1, /\b(upgrade\w*|raises? .{0,20}(price )?target|lifts? .{0,20}(price )?target|price target (raised|hike)|(initiat|reiterat|maintain)\w* .{0,40}(buy|outperform|overweight)|buy rating|strong buy|top pick)\b/i],
  ['insider_buy', 'Insider buying', 1, /\b(insiders?|ceo|cfo|chair\w*|director|founder|executive)s?\b.{0,40}\b(buy|buys|bought|purchas\w*|adds?|scoops? up)\b/i],
  ['insider_sell', 'Insider selling', -1, /\b(insiders?|ceo|cfo|chair\w*|director|founder|executive)s?\b.{0,40}\b(sell|sells|sold|unload\w*|dump\w*|trims?)\b/i],
  ['earnings', 'Results / guidance', 0, /\b(earnings|results|quarter(ly)?|q[1-4]\b|revenue|guidance|outlook|eps|fiscal (year|20\d\d))\b/i],
  ['move', 'Price-move story', 0, /\b(shares?|stock)\b.{0,30}\b(jump\w*|soar\w*|surg\w*|ris(e|es|ing)|climb\w*|rall\w*|pop\w*|fall\w*|drop\w*|slid\w*|slide|plung\w*|sink\w*|sank|tumbl\w*|shed\w*|sheds|crater\w*|gain\w*|los(e|es|ing))\b|\b(jump|soar|surg|plung|tumbl|sink|sank|slid|climb|rall|shed|crater|spik|skyrocket)\w*\s+(\d+(\.\d+)?%\s+)?(as|after|on|amid|following)\b|\bwhy .{0,40}(stock|shares)\b|\b(up|down) \d+(\.\d+)?%/i],
  ['contract', 'Contract / order win', 1, /\b(contract|awarded|award|purchase order|orders?|selected (by|for)|task order|idiq|backlog|army|navy|air force|pentagon|department of (war|defense)|nasa|space force|dod)\b/i],
  ['deal', 'Deal / M&A', 0, /\b(acquir\w*|acquisition|merger|merge|buyout|takeover|to buy|stake in|spin[- ]?off|divest\w*)\b/i],
  ['partner', 'Partnership / agreement', 1, /\b(partner\w*|collaborat\w*|agreement|teaming|mou|memorandum|joint venture|supply deal|offtake|alliance)\b/i],
  ['policy', 'Government / policy', 0, /\b(executive order|tariffs?|export (ban|control)s?|white house|trump|congress|ndaa|chips act|department of commerce|government stake|stockpile|subsid\w*|ban)\b/i],
  ['launch', 'Product / mission news', 1, /\b(launch\w*|unveil\w*|introduc\w*|debut\w*|mission|lander|rocket|opens? .{0,20}(store|plant|factory)|new (product|store|plant|factory)|production|ships?|shipment|deliver\w*)\b/i],
  ['opinion', 'Opinion / analysis', 0, /\b(should you|is it (time|too late)|buy or sell|undervalued|overvalued|bull case|bear case|my (take|view)|here's why|could (soar|surge|double|crash)|\d+ reasons?|millionaire|best .{0,20}stocks?|stocks? to (buy|watch))\b/i],
];
export const TYPE_LABEL = Object.fromEntries(TYPES.map(([k, l]) => [k, l]));
TYPE_LABEL.other = 'Company news';
TYPE_LABEL.filing = 'SEC filing';
TYPE_LABEL.insider = 'Insider trade';
TYPE_LABEL.holder = 'Big holder';
TYPE_LABEL.halt = 'Trading halt';

export function classify(title) {
  for (const [k, , tone, rx] of TYPES) if (rx.test(title || '')) return { type: k, tone };
  return { type: 'other', tone: 0 };
}

// SEC forms that matter for a small stock. level 3 = red flag / big, 2 = worth reading, 1 = background.
const FORM = {
  '424B1': ['Offering priced: final terms of a share sale (424B)', 'offering', 3], '424B2': ['Offering terms (424B)', 'offering', 2],
  '424B3': ['Prospectus update: shares that can be sold (424B3)', 'offering', 2], '424B4': ['Offering priced: final terms of a share sale (424B4)', 'offering', 3],
  '424B5': ['Share sale terms under a shelf (424B5)', 'offering', 3], '424B7': ['Resale prospectus (424B7)', 'offering', 2],
  'S-1': ['Registration of new shares (S-1)', 'offering', 3], 'S-1/A': ['Updated share registration (S-1/A)', 'offering', 2],
  'S-3': ['Shelf: shares it may sell later (S-3)', 'offering', 2], 'S-3/A': ['Updated shelf (S-3/A)', 'offering', 2], 'S-3ASR': ['Instant shelf: can sell shares any time (S-3ASR)', 'offering', 3],
  EFFECT: ['Registration now effective: those shares can be sold', 'offering', 2], 'S-8': ['Shares for staff pay plans (S-8)', 'filing', 1],
  '10-Q': ['Quarterly report (10-Q)', 'earnings', 2], '10-K': ['Annual report (10-K)', 'earnings', 2], 'NT 10-Q': ['Late quarterly report notice', 'setback', 3], 'NT 10-K': ['Late annual report notice', 'setback', 3],
  4: ['Insider trade report (Form 4)', 'insider', 1], 3: ['New insider joined (Form 3)', 'filing', 1], 144: ['Insider plans to sell shares (Form 144)', 'insider_sell', 2],
  'SCHEDULE 13D': ['Big holder (5%+) who may push for changes (13D)', 'holder', 3], 'SCHEDULE 13D/A': ['Update from an activist 5%+ holder (13D/A)', 'holder', 2],
  'SCHEDULE 13G': ['New passive big holder, 5%+ (13G)', 'holder', 2], 'SCHEDULE 13G/A': ['Big holder update, 5%+ (13G/A)', 'holder', 1],
  'SC 13D': ['Big holder (5%+) who may push for changes (13D)', 'holder', 3], 'SC 13D/A': ['Update from an activist 5%+ holder (13D/A)', 'holder', 2],
  'SC 13G': ['New passive big holder, 5%+ (13G)', 'holder', 2], 'SC 13G/A': ['Big holder update, 5%+ (13G/A)', 'holder', 1],
  'DEF 14A': ['Shareholder meeting papers (proxy)', 'filing', 1], 'PRE 14A': ['Draft shareholder meeting papers', 'filing', 1],
};
const ITEM = {
  '1.01': ['Signed a major agreement', 'partner', 3], '1.02': ['Ended a major agreement', 'setback', 3], '1.03': ['Bankruptcy', 'setback', 3],
  '2.01': ['Completed a purchase or sale of a business', 'deal', 3], '2.02': ['Results (earnings)', 'earnings', 3], '2.03': ['Took on new debt', 'filing', 2],
  '2.05': ['Restructuring / layoffs', 'setback', 3], '2.06': ['Wrote down assets', 'setback', 3], '3.01': ['Exchange listing warning', 'setback', 3],
  '3.02': ['Sold unregistered shares (dilution)', 'offering', 3], '3.03': ['Changed shareholder rights', 'filing', 2], '4.01': ['Changed auditor', 'setback', 3],
  '4.02': ['Past accounts can no longer be relied on', 'setback', 3], '5.01': ['Change of control', 'deal', 3], '5.02': ['Director or top manager change', 'filing', 2],
  '5.07': ['Shareholder vote results', 'filing', 1], '7.01': ['Announcement or presentation', 'filing', 2], '8.01': ['Other important event', 'filing', 2],
};

const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[$,%\s]/g, '')); return Number.isFinite(n) ? n : null; };
const words = (s) => new Set((s || '').toLowerCase().replace(/&#?\w+;/g, ' ').match(/[a-z0-9$%]{3,}/g) || []);
const jacc = (a, b) => { let i = 0; for (const w of a) if (b.has(w)) i++; return i / Math.max(1, a.size + b.size - i); };
const unxml = (s) => (s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, '').trim();
const tag = (block, name) => { const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? unxml(m[1]) : ''; };
const items = (xml) => (xml || '').match(/<item>[\s\S]*?<\/item>/g) || [];
const mentions = (s, text) => { const low = ` ${(text || '').toLowerCase()} `; return low.includes(`$${s.toLowerCase()}`) || new RegExp(`\\b${s}\\b`).test(text || '') || (ALIAS[s] || []).some((a) => low.includes(a)); };

// "Dec 8, 2026" + "3 hours ago" (Nasdaq news) -> unix seconds
function nqTime(created, ago, now) {
  const m = /(\d+)\s+(minute|hour|day)s?\s+ago/i.exec(ago || '');
  if (m) return Math.round(now / 1000 - (+m[1]) * { minute: 60, hour: 3600, day: 86400 }[m[2].toLowerCase()]);
  const d = Date.parse(`${created} 12:00 GMT-0500`);
  return Number.isFinite(d) ? Math.round(d / 1000) : null;
}

const TRUSTED = /\b(reuters|bloomberg|wall street journal|wsj|cnbc|financial times|associated press|ap news|barron'?s|marketwatch|the information|axios|politico|spacenews|defense news|breaking defense|business wire|globenewswire|pr newswire|accesswire|sec)\b/i;
const OPINIONY = /\b(motley fool|zacks|seeking alpha|benzinga|insidermonkey|simply wall st|investorplace|24\/7 wall st|tipranks|marketbeat|gurufocus|fintel|bnk invest|stocktwits|merlin)\b/i;

function newsItem(s, { ts, title, source, url, via }) {
  const c = classify(title);
  const src = source || via || '';
  const trust = /newswire|business wire|accesswire|globenewswire/i.test(src) ? 'official' : TRUSTED.test(src) ? 'reliable' : OPINIONY.test(src) || c.type === 'opinion' ? 'opinion' : 'unverified';
  return { kind: 'news', ts, title, source: src, url, via, ...c, trust };
}

export function parseQuote(info) {
  const d = info?.data, p = d?.primaryData;
  if (!p) return null;
  const [lo, hi] = String(d.keyStats?.dayrange?.value || '').split('-').map(num);
  const [l52, h52] = String(d.keyStats?.fiftyTwoWeekHighLow?.value || '').split('-').map(num);
  return { p: num(p.lastSalePrice), chg: num(p.netChange), pct: num(p.percentageChange), bid: num(p.bidPrice), ask: num(p.askPrice),
    bidSize: num(p.bidSize), askSize: num(p.askSize), vol: num(p.volume), when: p.lastTradeTimestamp, realtime: !!p.isRealTime,
    status: d.marketStatus, lo, hi, lo52: l52, hi52: h52, exchange: d.exchange };
}

export function parseHalts(xml) {
  return items(xml).map((b) => ({ s: tag(b, 'ndaq:IssueSymbol'), name: tag(b, 'ndaq:IssueName'), date: tag(b, 'ndaq:HaltDate'), time: tag(b, 'ndaq:HaltTime').slice(0, 8),
    reason: tag(b, 'ndaq:ReasonCode'), resumeQuote: tag(b, 'ndaq:ResumptionQuoteTime'), resumeTrade: tag(b, 'ndaq:ResumptionTradeTime'), market: tag(b, 'ndaq:Market') }));
}
export const HALT_REASON = { LUDP: 'Volatility pause (price moved too fast, 5 min)', LUDS: 'Volatility pause (straddle)', T1: 'News pending', T2: 'News released',
  T3: 'News and resumption times', T12: 'More information requested', H10: 'SEC trading suspension', H11: 'Regulatory concern', M: 'Volatility pause',
  MWC1: 'Market-wide circuit breaker', IPO1: 'IPO not yet trading', D: 'Delisted' };

// filings as [{form, accepted (ISO time), items, url}] -> feed items
export function filingItems(list) {
  const out = [];
  for (const f of (list || []).slice(0, 60)) {
    const form = f.form, ts = Math.round(Date.parse(f.accepted) / 1000);
    if (!ts) continue;
    let title, type, level;
    if (form === '8-K' || form === '8-K/A') {
      const its = (f.items || '').split(',').filter((x) => ITEM[x]);
      const top = its.map((x) => ITEM[x]).sort((a, b) => b[2] - a[2])[0] || ['Company update', 'filing', 2];
      title = `8-K: ${its.map((x) => ITEM[x][0]).join(' · ') || 'company update'}`; type = top[1]; level = top[2];
    } else if (FORM[form]) [title, type, level] = FORM[form];
    else continue;
    out.push({ kind: 'filing', ts, title, form, source: 'SEC EDGAR', url: f.url, type, tone: { offering: -1, setback: -1, insider_sell: -1, partner: 1 }[type] || 0, level, trust: 'official' });
  }
  return out;
}

function parseSec(s, sec) {
  const r = sec?.filings?.recent; if (!r) return [];
  const cik = String(sec.cik).replace(/^0+/, '');
  return filingItems(r.form.slice(0, 60).map((form, i) => ({ form, accepted: r.acceptanceDateTime[i], items: r.items[i],
    url: `https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, '')}/${r.primaryDocument[i].replace(/^xsl[^/]+\//, '')}` })));
}

function parseChatter(st, now) {
  const m = st?.messages || [];
  const t = (x) => Date.parse(x.created_at) / 1000, n = now / 1000;
  const last1 = m.filter((x) => n - t(x) <= 3600).length, last24 = m.filter((x) => n - t(x) <= 86400).length;
  const span = m.length > 1 ? (t(m[0]) - t(m[m.length - 1])) / 3600 : null;   // hours the last 30 posts cover
  const sent = (x) => x.entities?.sentiment?.basic || null;
  const bull = m.filter((x) => sent(x) === 'Bullish').length, bear = m.filter((x) => sent(x) === 'Bearish').length;
  return { watchers: st?.symbol?.watchlist_count ?? null, n: m.length, last1h: last1, last24h: last24, spanHours: span && +span.toFixed(1),
    perHour: span ? +(m.length / Math.max(span, 0.1)).toFixed(1) : null, bull, bear,
    posts: m.slice(0, 12).map((x) => ({ ts: Math.round(t(x)), body: unxml(x.body).slice(0, 280), user: x.user?.username, followers: x.user?.followers ?? 0, sent: sent(x) })) };
}

// raw = {info, nqnews, gnews, sa, st, halts, sec, fhnews}: each {ok, data} or {ok:false, err}
export function parseLive(s, raw, now = Date.now()) {
  const src = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v.ok ? 'ok' : v.err]));
  const news = [];
  if (raw.fhnews?.ok) for (const n of raw.fhnews.data || []) if (mentions(s, `${n.headline} ${n.summary}`)) news.push(newsItem(s, { ts: n.datetime, title: n.headline, source: n.source, url: n.url, via: 'Finnhub' }));
  if (raw.nqnews?.ok) for (const n of raw.nqnews.data?.data?.rows || []) if (mentions(s, `${n.title} ${n.description}`)) news.push(newsItem(s, { ts: nqTime(n.created, n.ago, now), title: unxml(n.title), source: n.publisher, url: 'https://www.nasdaq.com' + n.url, via: 'Nasdaq' }));
  if (raw.sa?.ok) for (const b of items(raw.sa.data)) news.push(newsItem(s, { ts: Math.round(Date.parse(tag(b, 'pubDate')) / 1000), title: tag(b, 'title'), source: tag(b, 'sa:author_name') || 'Seeking Alpha', url: tag(b, 'link'), via: 'Seeking Alpha' }));
  if (raw.gnews?.ok) for (const b of items(raw.gnews.data)) {
    const full = tag(b, 'title'), source = tag(b, 'source') || (full.match(/ - ([^-]+)$/) || [])[1] || '';
    const title = full.replace(/ - [^-]+$/, '');
    if (mentions(s, title)) news.push(newsItem(s, { ts: Math.round(Date.parse(tag(b, 'pubDate')) / 1000), title, source, url: tag(b, 'link'), via: 'Google News' }));
  }
  // same story from several places: keep the earliest, remember the others
  news.sort((a, b) => a.ts - b.ts);
  const kept = [];
  for (const n of news) {
    if (!n.ts || now / 1000 - n.ts > 5 * 86400) continue;
    const w = words(n.title), dup = kept.find((k) => Math.abs(k.ts - n.ts) < 2 * 86400 && jacc(k.w, w) > 0.5);
    if (dup) { dup.also = [...(dup.also || []), n.source].slice(0, 5); if (n.trust === 'official' || (n.trust === 'reliable' && dup.trust !== 'official')) dup.trust = n.trust; continue; }
    kept.push({ ...n, w });
  }
  kept.forEach((k) => delete k.w);
  const filings = raw.sec?.ok ? parseSec(s, raw.sec.data).filter((f) => now / 1000 - f.ts < 30 * 86400) : [];
  const halts = raw.halts?.ok ? parseHalts(raw.halts.data).filter((h) => h.s === s) : [];
  const feed = [...kept, ...filings].sort((a, b) => b.ts - a.ts);
  feed.forEach((f, i) => { f.id = `${f.kind}:${f.ts}:${(f.title || '').slice(0, 24)}:${i}`; });
  return { s, at: now, src, quote: raw.info?.ok ? parseQuote(raw.info.data) : null, halts, chatter: raw.st?.ok ? parseChatter(raw.st.data, now) : null, feed };
}

export function parseSlow(s, raw) {
  const src = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v.ok ? 'ok' : v.err]));
  const out = { s, at: Date.now(), src };
  const inst = raw.inst?.ok && raw.inst.data?.data;
  if (inst) {
    const row = (t, k) => (inst[t]?.rows || []).find((r) => r.positions === k) || {};
    out.holders = { pct: num(inst.ownershipSummary?.SharesOutstandingPCT?.value), sharesOut: num(inst.ownershipSummary?.ShareoutstandingTotal?.value),
      increased: num(row('activePositions', 'Increased Positions').holders), decreased: num(row('activePositions', 'Decreased Positions').holders),
      newPos: num(row('newSoldOutPositions', 'New Positions').holders), soldOut: num(row('newSoldOutPositions', 'Sold Out Positions').holders),
      top: (inst.holdingsTransactions?.table?.rows || []).slice(0, 12).map((r) => ({ name: r.ownerName, date: r.date, shares: num(r.sharesHeld), chg: num(r.sharesChange), chgPct: num(r.sharesChangePCT), value: num(r.marketValue) })) };
  }
  if (raw.fhins?.ok) {
    out.insiders = (raw.fhins.data?.data || []).filter((x) => !x.isDerivative && /^[PS]$/.test(x.transactionCode)).slice(0, 20)
      .map((x) => ({ name: x.name, date: x.transactionDate, filed: x.filingDate, buy: x.transactionCode === 'P', shares: Math.abs(x.change), price: x.transactionPrice, held: x.share }));
  } else if (raw.insider?.ok) {
    out.insiders = (raw.insider.data?.data?.transactionTable?.table?.rows || []).filter((r) => /^(buy|sell)$/i.test(r.transactionType)).slice(0, 20)
      .map((r) => { const [m, d, y] = String(r.lastDate).split('/'); return { name: r.insider, role: r.relation, date: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`, buy: /buy/i.test(r.transactionType), shares: num(r.sharesTraded), price: num(r.lastPrice), held: num(r.sharesHeld) }; });
  }
  const nt = raw.insider?.ok && raw.insider.data?.data?.numberOfTrades?.rows;
  if (nt) out.insiderCounts = Object.fromEntries(nt.map((r) => [r.insiderTrade, { m3: num(r.months3), m12: num(r.months12) }]));
  const si = raw.short?.ok && raw.short.data?.data?.shortInterestTable?.rows;
  if (si) out.shortInterest = si.slice(0, 6).map((r) => ({ date: r.settlementDate, shares: num(r.interest), avgVol: num(r.avgDailyShareVolume), days: num(r.daysToCover) }));
  if (raw.recs?.ok && Array.isArray(raw.recs.data) && raw.recs.data[0]) out.recs = raw.recs.data.slice(0, 4);
  return out;
}

// New York offset from UTC in seconds at a moment (DST-aware), e.g. -18000 in winter
export function nyOffset(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms) / 1000);
}

// Nasdaq minute chart -> bars [unix s, price, shares] (real time), regular-session VWAP.
// Nasdaq writes New York wall-clock times as if they were UTC, so they are shifted back here.
export function parseChart(j) {
  const d = j?.data; if (!d?.chart) return { err: 'no chart' };
  const open = d.chartOpenTime, close = d.chartCloseTime, off = nyOffset(open);
  const fix = (ms) => Math.round(ms / 1000) - off;
  const bars = d.chart.map((c) => [fix(c.x), c.y, Math.round(c.w || 0), c.x >= open && c.x <= close ? 1 : 0]);
  let pv = 0, v = 0;
  const vwap = [];
  for (const b of bars) if (b[3]) { pv += b[1] * b[2]; v += b[2]; vwap.push([b[0], v ? +(pv / v).toFixed(4) : b[1]]); }
  return { prevClose: d.chartPrevClose, open: fix(open), close: fix(close), bars, vwap, volume: v };
}

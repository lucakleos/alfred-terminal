// Black Terminal live helper (Cloudflare Worker, free plan).
// Serves the static site from site/ and adds a few /api/ routes that fetch sources a browser can't read directly
// (no CORS): Nasdaq quotes and minute chart, SEC filings, trading halts, StockTwits, news feeds.
// No keys are stored here. If the browser has a Finnhub key (Settings page) it sends it in the X-Fh header.
// Every upstream answer is cached for a short time so the free limits are never close.

import { parseLive, parseSlow, parseChart, parseHalts } from './site/js/livesrc.js';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const SEC_UA = 'BlackTerminal personal research site (github.com/lucakleos/black-terminal)';
const NQ = { Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' };
// SEC company ids for the focus stocks (from sec.gov/files/company_tickers.json, 2026-12-08)
const CIK = { USAR: 1970622, WRBY: 1504776, UMAC: 1956955, FLY: 1860160 };
const NAME = { USAR: 'USA Rare Earth', WRBY: 'Warby Parker', UMAC: 'Unusual Machines', FLY: 'Firefly Aerospace' };
const SYM = /^[A-Z]{1,5}$/;

async function grab(ctx, url, { ttl = 30, headers = {}, type = 'json' } = {}) {
  const cache = globalThis.caches?.default;
  const key = new Request(url.replace(/token=[^&]+/, 'token=x'), { method: 'GET' });
  let r = cache ? await cache.match(key) : null;
  if (!r) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: type === 'json' ? 'application/json' : '*/*', ...headers }, cf: { cacheTtl: 0 } });
      const body = await res.text();
      r = new Response(body, { status: res.status, headers: { 'Cache-Control': `max-age=${ttl}`, 'X-Fetched': String(Date.now()) } });
      if (cache && res.ok) ctx.waitUntil(cache.put(key, r.clone()));
    } catch (e) { return { ok: false, err: String(e).slice(0, 120) }; }
  }
  if (!r.ok) return { ok: false, err: `HTTP ${r.status}` };
  const text = await r.text();
  if (type !== 'json') return { ok: true, data: text, at: +r.headers.get('X-Fetched') || Date.now() };
  try { return { ok: true, data: JSON.parse(text), at: +r.headers.get('X-Fetched') || Date.now() }; } catch { return { ok: false, err: 'bad JSON' }; }
}

const ymd = (d) => d.toISOString().slice(0, 10);

async function live(s, req, ctx) {
  const fh = req.headers.get('X-Fh') || '';
  const q = encodeURIComponent(`"${NAME[s] || s}" when:3d`);
  const now = new Date(), from = new Date(now - 4 * 864e5);
  const jobs = {
    info: grab(ctx, `https://api.nasdaq.com/api/quote/${s}/info?assetclass=stocks`, { ttl: 10, headers: NQ }),
    nqnews: grab(ctx, `https://api.nasdaq.com/api/news/topic/articlebysymbol?q=${s}|stocks&offset=0&limit=20`, { ttl: 60, headers: NQ }),
    gnews: grab(ctx, `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`, { ttl: 90, type: 'text' }),
    sa: grab(ctx, `https://seekingalpha.com/api/sa/combined/${s}.xml`, { ttl: 90, type: 'text' }),
    st: grab(ctx, `https://api.stocktwits.com/api/2/streams/symbol/${s}.json`, { ttl: 45 }),
    halts: grab(ctx, 'https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts', { ttl: 20, type: 'text' }),
  };
  if (CIK[s]) jobs.sec = grab(ctx, `https://data.sec.gov/submissions/CIK${String(CIK[s]).padStart(10, '0')}.json`, { ttl: 60, headers: { 'User-Agent': SEC_UA } });
  if (fh) jobs.fhnews = grab(ctx, `https://finnhub.io/api/v1/company-news?symbol=${s}&from=${ymd(from)}&to=${ymd(now)}&token=${encodeURIComponent(fh)}`, { ttl: 60 });
  const raw = Object.fromEntries(await Promise.all(Object.entries(jobs).map(async ([k, p]) => [k, await p])));
  return parseLive(s, raw);
}

async function slow(s, req, ctx) {
  const fh = req.headers.get('X-Fh') || '';
  const jobs = {
    inst: grab(ctx, `https://api.nasdaq.com/api/company/${s}/institutional-holdings?limit=15&type=TOTAL&sortColumn=marketValue`, { ttl: 3600, headers: NQ }),
    insider: grab(ctx, `https://api.nasdaq.com/api/company/${s}/insider-trades?limit=20&type=ALL`, { ttl: 900, headers: NQ }),
    short: grab(ctx, `https://api.nasdaq.com/api/quote/${s}/short-interest?assetClass=stocks`, { ttl: 3600, headers: NQ }),
  };
  if (fh) {
    jobs.fhins = grab(ctx, `https://finnhub.io/api/v1/stock/insider-transactions?symbol=${s}&token=${encodeURIComponent(fh)}`, { ttl: 900 });
    jobs.recs = grab(ctx, `https://finnhub.io/api/v1/stock/recommendation?symbol=${s}&token=${encodeURIComponent(fh)}`, { ttl: 3600 });
  }
  const raw = Object.fromEntries(await Promise.all(Object.entries(jobs).map(async ([k, p]) => [k, await p])));
  return parseSlow(s, raw);
}

async function chart(s, ctx) {
  const r = await grab(ctx, `https://api.nasdaq.com/api/quote/${s}/chart?assetclass=stocks&charttype=rs`, { ttl: 30, headers: NQ });
  return r.ok ? parseChart(r.data) : { err: r.err };
}

async function halts(ctx) {
  const r = await grab(ctx, 'https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts', { ttl: 20, type: 'text' });
  return r.ok ? { halts: parseHalts(r.data) } : { err: r.err };
}

function reply(obj, ttl = 10) {
  return new Response(JSON.stringify(obj), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `max-age=${ttl}` } });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const s = (url.searchParams.get('s') || '').toUpperCase();
    // finished answers are cached too, so the parsing work runs at most once per few seconds per stock
    const cache = globalThis.caches?.default;
    const ckey = new Request(`https://cache.local${url.pathname}?s=${s}&k=${req.headers.get('X-Fh') ? 1 : 0}`);
    const hit = cache && url.pathname !== '/api/ping' ? await cache.match(ckey) : null;
    if (hit) return hit;
    const out = await answer(url, s, req, ctx);
    if (cache && out.ok && url.pathname !== '/api/ping') ctx.waitUntil(cache.put(ckey, out.clone()));
    return out;
  },
};

async function answer(url, s, req, ctx) {
    try {
      switch (url.pathname) {
        case '/api/ping': return reply({ ok: true, at: Date.now() }, 0);
        case '/api/halts': return reply(await halts(ctx), 15);
        case '/api/live': if (!SYM.test(s)) break; return reply(await live(s, req, ctx), 10);
        case '/api/slow': if (!SYM.test(s)) break; return reply(await slow(s, req, ctx), 300);
        case '/api/chart': if (!SYM.test(s)) break; return reply(await chart(s, ctx), 20);
      }
      return reply({ err: 'unknown request' });
    } catch (e) {
      return reply({ err: String(e).slice(0, 200) }, 5);
    }
}

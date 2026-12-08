// Market Overview: one calm page that sums up the day. Markets, economy and the Fed, world, AI and tech,
// big companies (only the ones that matter today), what's coming. Built only from data the robots already collect;
// the summary sentences are written by fixed rules, not by an AI.
import { S, lazy, px } from './store.js';
import { both, bothWall } from './time.js';
import { esc, help, num, pct, tk } from './ui.js';
import { comingUpCard, latestRows } from './timeline.js';
import { outlookStrip } from './outlook.js';
import { intradayNow, pulse } from './pchart.js';
import { focusList } from './focus.js';

const card = (title, body, extra = '') => `<section class="card ${extra}"><h3>${title}</h3>${body}</section>`;
const more = (href, label) => `<a href="${href}" class="small" style="float:right;text-transform:none;letter-spacing:0">${label} →</a>`;
const opt = (k, f) => lazy(k, f).catch(() => null);
const last = (s) => (s?.obs?.length ? s.obs[s.obs.length - 1] : null);
const prev = (s, back = 1) => (s?.obs?.length > back ? s.obs[s.obs.length - 1 - back] : null);
const word = (x, a, b, c = 'flat') => (x == null ? '' : x > 0.15 ? a : x < -0.15 ? b : c);

// live feed if on, else today's 5-minute bars from the robots, else the last close
async function now(t) {
  const p = px(t); if (p.live) return p;
  const b = await intradayNow(t);
  return b && b.chg != null && Date.now() / 1000 - b.ts < 20 * 3600 ? { p: b.p, chg: b.chg, live: Date.now() / 1000 - b.ts < 20 * 60, today: true } : p;
}

async function marketSentence(fg) {
  const [spy, qqq, iwm] = await Promise.all(['SPY', 'QQQ', 'IWM'].map(now)), vix = px('^VIX');
  const parts = [`S&P 500 ${pct(spy.chg)}, Nasdaq 100 ${pct(qqq.chg)}, small caps ${pct(iwm.chg)}`];
  if (vix.p) parts.push(`VIX fear gauge ${num(vix.p, 1)}${vix.p >= 25 ? ' (nervous)' : vix.p <= 15 ? ' (calm)' : ''}`);
  let s = `<b>Stocks are ${word(spy.chg, 'up', 'down', 'flat')}${spy.live ? ' right now' : spy.today ? ' today' : ' (last session)'}.</b> ${parts.join(' · ')}.`;
  if (fg) s += ` Fear &amp; Greed index ${Math.round(fg.score)} (${esc(fg.rating)})${fg.prev?.['1_week'] != null ? `, ${fg.score > fg.prev['1_week'] ? 'up' : 'down'} from ${Math.round(fg.prev['1_week'])} a week ago` : ''}.`;
  return s;
}

async function bigMovers() {
  const focus = new Set(focusList());
  const list = (S.overview?.tickers || []).filter((f) => !focus.has(f.t));
  const ps = await Promise.all(list.map((f) => now(f.t)));
  const all = list.map((f, i) => ({ f, p: ps[i] })).filter((x) => x.p.chg != null);
  all.sort((a, b) => Math.abs(b.p.chg) - Math.abs(a.p.chg));
  return all;
}

function ratesSentence(m, odds) {
  const S2 = Object.fromEntries((m?.series || []).map((s) => [s.id, s]));
  const ten = last(S2.DGS10), ten0 = prev(S2.DGS10, 5), ff = last(S2.DFF), un = last(S2.UNRATE), oil = last(S2.DCOILWTICO);
  const bits = [];
  if (ff) bits.push(`Fed rate ${num(ff[1])}%`);
  if (ten) bits.push(`10-year yield ${num(ten[1])}%${ten0 ? ` (${ten[1] > ten0[1] ? 'up' : 'down'} from ${num(ten0[1])}% a week before)` : ''}`);
  if (un) bits.push(`unemployment ${num(un[1], 1)}%`);
  if (oil) bits.push(`oil $${num(oil[1], 0)}`);
  const fed = (odds || []).find((o) => /fed/i.test(o.title));
  const top = fed ? [...fed.markets].sort((a, b) => b.yes - a.yes)[0] : null;
  return `<b>Economy:</b> ${bits.join(' · ')}.${top ? ` Betting markets: ${esc(fed.title.replace(/\?$/, ''))}: "${esc(top.q)}" at ${num(top.yes, 0)}%.` : ''}`;
}

function newsList(list, n) {
  return list.slice(0, n).map((x) => `<div class="ov-n"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>
    <span class="dim small">${esc(x.pub || x.source?.name || '')} · ${both(x.ts)}</span></div>`).join('') || '<div class="dim">Nothing yet.</div>';
}

export async function overviewPage(el) {
  const [macro, intl, ai, cal] = await Promise.all([opt('macro', 'macro.json'), opt('intl', 'intl.json'), opt('aitech', 'aitech.json'), opt('calendar', 'calendar.json')]);
  const [coming, latest, ostrip] = await Promise.all([comingUpCard().catch(() => null), latestRows(7).catch(() => null), outlookStrip().catch(() => null)]);
  const movers = await bigMovers();
  const when = movers.some((x) => x.p.today || x.p.live) ? 'today' : 'last session';
  const hot = movers.filter((x) => Math.abs(x.p.chg) >= 3 || (x.f.rvol || 0) >= 1.8).slice(0, 8);
  const today = (cal?.events || []).filter((e) => e.impact === 'high' && e.ts && e.ts * 1000 > Date.now() - 3600e3 && e.ts * 1000 < Date.now() + 36 * 3600e3).slice(0, 3);
  const worldTop = [...(intl?.news || [])].filter((n) => n.trust !== 'opinion').sort((a, b) => (b.score || 0) - (a.score || 0) || b.ts - a.ts);
  const aiTop = [...(ai?.news || [])].filter((n) => n.trust !== 'opinion').sort((a, b) => (b.score || 0) - (a.score || 0) || b.ts - a.ts);
  const models = (ai?.models?.recent || []).slice(0, 4);
  const geo = (intl?.odds || []).filter((o) => o.tag === 'geopolitics' && o.markets?.[0]?.yes > 3 && o.markets[0].yes < 97).slice(0, 3);
  const focusP = await Promise.all(focusList().map(async (t) => ({ t, p: await now(t) })));

  const bullets = [
    await marketSentence(intl?.fearGreed),
    ratesSentence(macro, intl?.odds),
    today.length ? `<b>Today and tomorrow:</b> ${today.map((e) => `${esc(e.title)} at ${both(e.ts)}`).join(' · ')}.` : '',
    hot.length ? `<b>Big companies moving (${when}):</b> ${hot.slice(0, 5).map((x) => `${tk(x.f.t)} ${pct(x.p.chg, 1)}`).join(', ')}.` : `<b>Big companies:</b> no large moves among the ${movers.length} big names.`,
    worldTop[0] ? `<b>World:</b> <a href="${esc(worldTop[0].url)}" target="_blank" rel="noopener">${esc(worldTop[0].title)}</a> <span class="dim small">(${esc(worldTop[0].pub)})</span>` : '',
    aiTop[0] ? `<b>AI &amp; tech:</b> <a href="${esc(aiTop[0].url)}" target="_blank" rel="noopener">${esc(aiTop[0].title)}</a> <span class="dim small">(${esc(aiTop[0].pub)})</span>` : '',
    `<b>Your 4:</b> ${focusP.map((x) => `${tk(x.t)} ${pct(x.p.chg, 1)}`).join(' · ')} <a href="#/watchlist" class="small">live watchlist →</a>`,
  ].filter(Boolean);

  el.innerHTML = `<h2>Market Overview</h2>
  <section class="card ov-brief"><h3>In one minute ${help('A short summary written by fixed rules from the data the robots collect (prices, Fed data, betting markets, news ranked by how many trusted sources carry it). It is not an AI opinion.')}</h3>
    <ul>${bullets.map((b) => `<li>${b}</li>`).join('')}</ul></section>
  ${card(`Markets now ${help('The three index funds in 5-minute steps, New York time. Dashed purple line: VWAP, the average price paid today. Dotted lines: yesterday high, low and close.')}`, '<div class="pulse3"><div id="pl-SPY"></div><div id="pl-QQQ"></div><div id="pl-IWM"></div></div>', 'tight')}
  <div class="cols2" style="align-items:start"><div>
    ${card(`Top news ${more('#/news', 'All news')}`, latest || '<div class="dim">Nothing important in the last 3 days.</div>', 'tight')}
    ${card(`World ${more('#/world', 'World')}`, newsList(worldTop, 5) + (geo.length ? `<div class="small dim" style="margin-top:8px">Betting markets: ${geo.map((o) => `${esc(o.title)} <b>${num(o.markets[0].yes, 0)}%</b>`).join(' · ')}</div>` : ''), 'tight')}
    ${card(`AI &amp; tech ${more('#/ai', 'AI & Tech')}`, newsList(aiTop, 5) + (models.length ? `<div class="small" style="margin-top:8px"><span class="dim">Newest AI models:</span> ${models.map((m) => `${esc(m.name)} <span class="dim">(${esc(m.lab)}, ${esc(m.country)}${m.open ? ', open' : ''})</span>`).join(' · ')}</div>` : ''), 'tight')}
  </div><div>
    ${card(`Coming up ${more('#/calendar', 'Calendar')}`, coming || '<div class="dim">Nothing scheduled.</div>', 'tight')}
    ${card(`Big companies that matter today ${more('#/big', 'All 41')}`, hot.length ? hot.map((x) => `<div class="row">${tk(x.f.t)} <span class="dim small">${esc(x.f.name)}</span><span>${pct(x.p.chg, 1)}${(x.f.rvol || 0) >= 1.8 ? ` <span class="warm small">${num(x.f.rvol, 1)}× volume</span>` : ''}</span></div>`).join('')
      : `<div class="dim">Quiet: none of the ${movers.length} big names moved 3% or traded unusual volume.</div><div class="small" style="margin-top:6px">Largest: ${movers.slice(0, 4).map((x) => `${tk(x.f.t)} ${pct(x.p.chg, 1)}`).join(' · ')}</div>`, 'tight')}
    ${card(`Economy ${more('#/economy', 'Economy')}`, econTiles(macro), 'tight')}
    ${ostrip ? card(`Forecast models ${more('#/outlook', 'Session outlook')}`, ostrip, 'tight') : ''}
  </div></div>`;
  for (const [t, l] of [['SPY', 'S&P 500 (SPY)'], ['QQQ', 'Nasdaq 100 (QQQ)'], ['IWM', 'Small caps (IWM)']]) pulse(el.querySelector('#pl-' + t), t, l).catch(() => {});
}

function econTiles(m) {
  const S2 = Object.fromEntries((m?.series || []).map((s) => [s.id, s]));
  const rows = [['DFF', 'Fed funds rate', '%'], ['DGS2', '2-year yield', '%'], ['DGS10', '10-year yield', '%'], ['UNRATE', 'Unemployment', '%'], ['ICSA', 'Weekly jobless claims', ''], ['DCOILWTICO', 'Oil (WTI)', '$']];
  const ev = (m?.events || []).slice(0, 3);
  return rows.map(([id, l, u]) => { const a = last(S2[id]), b = prev(S2[id]); if (!a) return ''; const d = b ? a[1] - b[1] : null;
    return `<div class="row"><span>${l}</span><span><b>${u === '$' ? '$' : ''}${id === 'ICSA' ? Math.round(a[1] / 1000) + 'k' : num(a[1])}${u === '%' ? '%' : ''}</b> ${d ? `<span class="${d > 0 ? 'up' : 'dn'} small">${d > 0 ? '▲' : '▼'}</span>` : ''}</span><span class="dim small">${esc(a[0])}</span></div>`; }).join('')
    + (ev.length ? `<div class="small" style="margin-top:8px"><span class="dim">Next:</span> ${ev.map((e) => `${esc(e.name)} ${bothWall(e.date, e.nyTime)}`).join(' · ')}</div>` : '');
}

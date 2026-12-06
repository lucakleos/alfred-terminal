// My trades: Luca's own trade journal (logged by Alfred from screenshots), stats, prop-firm rule tracking,
// and a shelf for feedback documents. Data lives in data/journal/ (trades.json, accounts.json, feedback/index.json).
import { both, day } from './time.js';
import { S } from './store.js';
import { big, esc, help, num, pct, table, tabs, tk } from './ui.js';
import { barChart, hbars, lineChart, ACC, DN, UP } from './charts.js';
import { markdown } from './views.js';

const card = (title, body, extra = '') => `<section class="card ${extra}">${title ? `<h3>${title}</h3>` : ''}${body}</section>`;
const money = (v, d = 2) => (v == null || isNaN(v) ? '–' : `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`);
const signed = (v) => `<span class="${v > 0 ? 'up' : v < 0 ? 'dn' : 'dim'}">${v > 0 ? '+' : ''}${money(v)}</span>`;
const sym = (t) => (S.byT?.[t] ? tk(t) : `<b>${esc(t)}</b>`);
const short = (k) => { const [, m, d] = k.split('-'); return `${+d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]}`; };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NYfmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' });
function ny(ts) { // parts of a timestamp in New York time
  const p = Object.fromEntries(NYfmt.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour % 24, min: +p.minute, dow: p.weekday };
}

async function getJSON(path, dflt) { try { const r = await fetch(`data/${path}?v=${Date.now()}`); return r.ok ? await r.json() : dflt; } catch { return dflt; } }

// one trade: {id, account, symbol, side: long|short, open, close (ISO with offset), entry, exit, qty, fee, pnl?, tags[], setup, notes, screenshot}
function norm(t) {
  const dir = /short|sell/i.test(t.side) ? -1 : 1;
  const gross = t.pnl != null ? +t.pnl + (+t.fee || 0) : (t.exit != null && t.entry != null ? (t.exit - t.entry) * t.qty * dir : 0);
  const pnl = t.pnl != null ? +t.pnl : gross - (+t.fee || 0);
  const o = t.open ? ny(t.open) : null, c = t.close ? ny(t.close) : o;
  return { ...t, side: dir > 0 ? 'Long' : 'Short', pnl, gross, fee: +t.fee || 0, size: (t.entry || 0) * (t.qty || 0),
    setupKey: t.setup || (t.tags || [])[0] || 'No setup noted', day: c?.date || (t.close || t.open || '').slice(0, 10), hour: o?.hour, dow: o?.dow, hold: t.open && t.close ? (new Date(t.close) - new Date(t.open)) / 60000 : null };
}

export function stats(trades) {
  const T = trades.map(norm).sort((a, b) => ((a.close || a.open) > (b.close || b.open) ? 1 : -1));
  const wins = T.filter((t) => t.pnl > 0), losses = T.filter((t) => t.pnl < 0);
  const gp = wins.reduce((s, t) => s + t.pnl, 0), gl = losses.reduce((s, t) => s + t.pnl, 0), net = gp + gl;
  let eq = 0, peak = 0, mdd = 0, curW = 0, curL = 0, maxW = 0, maxL = 0;
  const curve = T.map((t) => { eq += t.pnl; peak = Math.max(peak, eq); mdd = Math.min(mdd, eq - peak);
    if (t.pnl > 0) { curW++; curL = 0; } else if (t.pnl < 0) { curL++; curW = 0; } maxW = Math.max(maxW, curW); maxL = Math.max(maxL, curL); return eq; });
  const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const days = {}; T.forEach((t) => { const d = days[t.day] || (days[t.day] = { pnl: 0, n: 0, w: 0, worst: 0, run: 0 }); d.n++; d.pnl += t.pnl; if (t.pnl > 0) d.w++; d.run += t.pnl; d.worst = Math.min(d.worst, d.run); });
  const group = (k) => { const g = {}; T.forEach((t) => { const x = g[t[k]] || (g[t[k]] = { n: 0, pnl: 0, w: 0 }); x.n++; x.pnl += t.pnl; if (t.pnl > 0) x.w++; }); return g; };
  const decided = wins.length + losses.length;
  return { T, n: T.length, wins: wins.length, losses: losses.length, net, gp, gl, fees: T.reduce((s, t) => s + t.fee, 0),
    winRate: decided ? wins.length / decided : null, pf: gl ? gp / -gl : (gp ? Infinity : null),
    avgWin: avg(wins.map((t) => t.pnl)), avgLoss: avg(losses.map((t) => t.pnl)), expectancy: T.length ? net / T.length : null,
    best: T.length ? Math.max(...T.map((t) => t.pnl)) : null, worst: T.length ? Math.min(...T.map((t) => t.pnl)) : null,
    avgSize: avg(T.map((t) => t.size)), mdd, hwm: peak, curve, maxW, maxL, days,
    holdWin: avg(wins.map((t) => t.hold).filter((x) => x != null)), holdLoss: avg(losses.map((t) => t.hold).filter((x) => x != null)),
    bySym: group('symbol'), bySetup: group('setupKey'), bySide: group('side'), byDow: group('dow'), byHour: group('hour'), byDay: days };
}

// example data so the layout can be previewed before real trades exist (clearly marked, never saved)
function demoTrades() {
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const syms = ['NVDA', 'TSLA', 'AMD', 'PLTR', 'META', 'IONQ', 'SMCI', 'MU'], out = [];
  const start = new Date('2026-10-01T00:00:00Z');
  for (let d = 0, id = 1; d < 60; d++) {
    const dt = new Date(start.getTime() + d * 864e5); if ([0, 6].includes(dt.getUTCDay())) continue;
    const n = Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const s = syms[Math.floor(r() * syms.length)], px = 20 + r() * 300, long = r() > 0.35, qty = Math.max(5, Math.round(2500 / px));
      const move = (r() - 0.44) * px * 0.012, h = 9 + Math.floor(r() * 6), m = h === 9 ? 30 + Math.floor(r() * 29) : Math.floor(r() * 59);
      const o = new Date(`${dt.toISOString().slice(0, 10)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00${dt < new Date('2026-11-01') ? '-04:00' : '-05:00'}`);
      const c = new Date(o.getTime() + (5 + r() * 90) * 60000);
      out.push({ id: `demo-${id++}`, account: 'demo', symbol: s, side: long ? 'long' : 'short', open: o.toISOString(), close: c.toISOString(),
        entry: +px.toFixed(2), exit: +(px + (long ? move : -move)).toFixed(2), qty, fee: +(qty * 0.005).toFixed(2), tags: [r() > 0.5 ? 'breakout' : 'pullback'] });
    }
  }
  return out;
}

// semicircle win-rate gauge
function gauge(v) {
  const a = Math.PI * (1 - (v ?? 0)), x = 100 + 80 * Math.cos(a), y = 100 - 80 * Math.sin(a);
  return `<svg viewBox="0 0 200 115" style="width:100%;max-width:260px;display:block;margin:auto">
    <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="16" stroke-linecap="round"/>
    ${v != null ? `<path d="M20 100 A80 80 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="${v >= 0.5 ? UP : DN}" stroke-width="16" stroke-linecap="round"/>` : ''}
    <text x="100" y="96" text-anchor="middle" fill="#f7f8f8" style="font:600 26px var(--font)">${v == null ? '–' : Math.round(v * 100) + '%'}</text></svg>`;
}

// month calendar of daily P&L
function calendar(days) {
  const keys = Object.keys(days).sort(); if (!keys.length) return '<div class="dim small">No trading days yet.</div>';
  const months = [...new Set(keys.map((k) => k.slice(0, 7)))].slice(-6);
  const maxAbs = Math.max(...Object.values(days).map((d) => Math.abs(d.pnl)), 1);
  return `<div class="jcal">${months.map((m) => {
    const first = new Date(m + '-01T12:00:00Z'), n = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const cells = []; for (let i = 0; i < first.getUTCDay(); i++) cells.push('<i></i>');
    let tot = 0;
    for (let d = 1; d <= n; d++) {
      const k = `${m}-${String(d).padStart(2, '0')}`, x = days[k]; if (x) tot += x.pnl;
      const a = x ? Math.min(1, Math.abs(x.pnl) / maxAbs) * 0.75 + 0.12 : 0;
      cells.push(`<i class="${x ? 'has' : ''}" style="${x ? `background:rgba(${x.pnl >= 0 ? '76,195,138' : '240,97,109'},${a.toFixed(2)})` : ''}" title="${x ? `${k}: ${money(x.pnl)} · ${x.n} trades` : k}"><b>${d}</b>${x ? `<span>${x.pnl >= 0 ? '+' : '-'}${Math.abs(x.pnl) >= 1000 ? (Math.abs(x.pnl) / 1000).toFixed(1) + 'k' : Math.round(Math.abs(x.pnl))}</span>` : ''}</i>`);
    }
    return `<div class="jmonth"><div class="jmh">${first.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })} <span class="${tot >= 0 ? 'up' : 'dn'}">${money(tot, 0)}</span></div>
      <div class="jdow">${DOW.map((d) => `<i>${d[0]}</i>`).join('')}</div><div class="jgrid">${cells.join('')}</div></div>`;
  }).join('')}</div>`;
}

const tile = (l, v, tip) => `<div class="kpi"><span class="l">${l}${tip ? ' ' + help(tip) : ''}</span><span class="v">${v}</span></div>`;

function overview(st) {
  const dk = Object.keys(st.days).sort();
  const pfTxt = st.pf == null ? '–' : st.pf === Infinity ? '∞' : st.pf.toFixed(2);
  const groupBars = (g, order) => barChart((order || Object.keys(g)).filter((k) => g[k]).map((k) => ({ label: String(k), v: g[k].pnl, tip: `${money(g[k].pnl)} · ${g[k].n} trades · ${Math.round((g[k].w / g[k].n) * 100)}% wins` })), { h: 150, fmt: (v) => money(v, 0) });
  const hours = Object.keys(st.byHour).map(Number).sort((a, b) => a - b);
  let run = 0, top = 0; const eqDays = dk.map((k) => (run += st.days[k].pnl)), hwmDays = eqDays.map((v) => (top = Math.max(top, v)));
  return `<div class="kpis jk">${tile('Net P&L', signed(st.net))}${tile('Win rate', st.winRate == null ? '–' : Math.round(st.winRate * 100) + '%', 'Winning trades ÷ trades that won or lost')}
      ${tile('Profit factor', pfTxt, 'Gross profit ÷ gross loss. Above 1.5 is good, above 2 is strong.')}${tile('Expectancy', signed(st.expectancy ?? 0), 'Average result per trade, after fees')}
      ${tile('Trades', st.n)}${tile('Max drawdown', `<span class="${st.mdd < 0 ? 'dn' : ''}">${money(st.mdd)}</span>`, 'Biggest drop from a peak in your running P&L')}</div>
    <div class="jgrid2">
      ${card(`Equity curve ${help('Running total of your P&L at the end of each trading day. The dashed line is your high-water mark (best level reached).')}`, lineChart(dk.map(short), [{ name: 'P&L', color: ACC, values: eqDays, area: true }, { name: 'High-water mark', color: 'rgba(255,255,255,.35)', values: hwmDays, dash: true }], { fmt: (v) => money(v, 0), refLine: 0, h: 200 }))}
      ${card(`Win / loss ${help('Share of decided trades that made money')}`, `${gauge(st.winRate)}<div class="jwl"><span class="up">${st.wins} wins</span><span class="dn">${st.losses} losses</span><span class="dim">${st.n - st.wins - st.losses} flat</span></div>`)}
    </div>
    <div class="jstats">${[
      ['Gross profit', signed(st.gp)], ['Gross loss', signed(st.gl)], ['Fees', money(st.fees)], ['Average win', signed(st.avgWin ?? 0)], ['Average loss', signed(st.avgLoss ?? 0)],
      ['Win/loss size ratio', st.avgWin && st.avgLoss ? (st.avgWin / -st.avgLoss).toFixed(2) : '–'], ['Best trade', signed(st.best ?? 0)], ['Worst trade', signed(st.worst ?? 0)],
      ['Average position', money(st.avgSize, 0)], ['High-water mark', money(st.hwm, 0)], ['Longest win streak', st.maxW], ['Longest loss streak', st.maxL],
      ['Avg hold, winners', st.holdWin == null ? '–' : `${Math.round(st.holdWin)} min`], ['Avg hold, losers', st.holdLoss == null ? '–' : `${Math.round(st.holdLoss)} min`],
      ['Trading days', dk.length], ['Green days', `${dk.filter((k) => st.days[k].pnl > 0).length} / ${dk.length}`]].map(([l, v]) => `<div><span>${l}</span><b>${v}</b></div>`).join('')}</div>
    <div class="cgrid">
      ${card('Daily P&L', barChart(dk.slice(-40).map((k) => ({ label: short(k), v: st.days[k].pnl, tip: `${money(st.days[k].pnl)} · ${st.days[k].n} trades` })), { h: 160, labelEvery: Math.ceil(Math.min(40, dk.length) / 8), valueLabels: false }))}
      ${card('P&L by stock', hbars(Object.entries(st.bySym).map(([k, g]) => ({ label: k, sub: `${g.n} · ${Math.round((g.w / g.n) * 100)}% won`, v: g.pnl, color: g.pnl >= 0 ? UP : DN, href: S.byT?.[k] ? `#/c/${k}` : null })).sort((a, b) => b.v - a.v).slice(0, 12), { fmt: (v) => money(v, 0) }))}
      ${card('By weekday', groupBars(st.byDow, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']))}
      ${card('By entry hour (New York)', barChart(hours.map((h) => ({ label: `${h}:00`, v: st.byHour[h].pnl, tip: `${money(st.byHour[h].pnl)} · ${st.byHour[h].n} trades` })), { h: 150, fmt: (v) => money(v, 0) }))}
      ${card('Long vs short', table([{ h: 'Side', f: (k) => k }, { h: 'Trades', r: 1, f: (k) => st.bySide[k].n }, { h: 'Win rate', r: 1, f: (k) => Math.round((st.bySide[k].w / st.bySide[k].n) * 100) + '%' }, { h: 'P&L', r: 1, f: (k) => signed(st.bySide[k].pnl) }], Object.keys(st.bySide)))}
      ${card(`By setup ${help('Grouped by the setup or first tag on each trade, so you can see which kinds of trade work best for you')}`, hbars(Object.entries(st.bySetup).map(([k, g]) => ({ label: k, sub: `${g.n} · ${Math.round((g.w / g.n) * 100)}% won`, v: g.pnl, color: g.pnl >= 0 ? UP : DN })).sort((a, b) => b.v - a.v).slice(0, 10), { fmt: (v) => money(v, 0) }))}
      ${card('Calendar (daily result)', calendar(st.days), 'jwide')}
    </div>`;
}

let fl = { acc: '', sym: '', side: '', res: '' };
function tradesTab(st, accounts) {
  const T = st.T.slice().reverse().filter((t) => (!fl.acc || t.account === fl.acc) && (!fl.sym || t.symbol === fl.sym) && (!fl.side || t.side === fl.side) && (!fl.res || (fl.res === 'win' ? t.pnl > 0 : t.pnl < 0)));
  const syms = [...new Set(st.T.map((t) => t.symbol))].sort();
  const sel = (k, opts, label) => `<select data-fl="${k}"><option value="">${label}</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${fl[k] === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `<div class="filters">${sel('acc', accounts.map((a) => [a.id, `${a.firm} ${a.plan}`]), 'All accounts')}${sel('sym', syms.map((s) => [s, s]), 'All stocks')}
      ${sel('side', [['Long', 'Long'], ['Short', 'Short']], 'Long & short')}${sel('res', [['win', 'Winners'], ['loss', 'Losers']], 'Wins & losses')}<span class="dim">${T.length} trades · ${money(T.reduce((s, t) => s + t.pnl, 0))}</span></div>
    ${card('', `<div class="scrollx">${table([
      { h: 'Opened', f: (t) => (t.open ? both(t.open, { date: true }) : '') }, { h: 'Stock', f: (t) => sym(t.symbol) }, { h: 'Side', f: (t) => `<span class="${t.side === 'Long' ? 'up' : 'dn'}">${t.side}</span>` },
      { h: 'Entry', r: 1, f: (t) => num(t.entry) }, { h: 'Exit', r: 1, f: (t) => num(t.exit) }, { h: 'Qty', r: 1, f: (t) => num(t.qty, 0) }, { h: 'Hold', r: 1, f: (t) => (t.hold == null ? '' : `${Math.round(t.hold)}m`) },
      { h: 'Fee', r: 1, f: (t) => money(t.fee) }, { h: 'P&L', r: 1, f: (t) => `<b>${signed(t.pnl)}</b>` }, { h: 'Setup / notes', f: (t) => `<span class="small">${esc([t.setup, ...(t.tags || [])].filter(Boolean).join(' · '))}${t.notes ? ` <span class="dim">${esc(t.notes)}</span>` : ''}</span>` },
      { h: '', f: (t) => (t.screenshot ? `<a href="${esc(t.screenshot)}" target="_blank" rel="noopener">image ↗</a>` : '') }], T, { empty: 'No trades match.' })}</div>`)}`;
}

function accountsTab(accounts, st) {
  if (!accounts.length) return '<div class="card"><p class="dim">No accounts yet.</p></div>';
  const today = new Date().toISOString().slice(0, 10);
  return accounts.map((a) => {
    const T = st.T.filter((t) => t.account === a.id), net = T.reduce((s, t) => s + t.pnl, 0);
    const days = {}; T.forEach((t) => { const d = days[t.day] || (days[t.day] = { n: 0, pnl: 0, run: 0, worst: 0 }); d.n++; d.pnl += t.pnl; d.run += t.pnl; d.worst = Math.min(d.worst, d.run); });
    const last = T.length ? T[T.length - 1].day : a.opened;
    const idle = Math.floor((Date.now() - new Date(last + 'T12:00:00Z')) / 864e5);
    const todayLoss = Math.min(0, days[today]?.worst || 0);
    let peak = 0, eq = 0, dd = 0; T.forEach((t) => { eq += t.pnl; peak = Math.max(peak, eq); dd = Math.min(dd, eq - peak); });
    const lossUsed = a.maxLossType === 'trailing' ? -dd : Math.max(0, -Math.min(0, net)), lossLeft = a.maxLoss - lossUsed; // static = from starting balance, trailing = from the high-water mark
    const best = T.length ? Math.max(...T.map((t) => t.pnl)) : 0, bestShare = net > 0 ? best / net * 100 : null;
    const obj = (name, ok, main, sub, frac, tip, tag) => `<div class="jobj ${ok === false ? 'bad' : ''}">${tag ? `<span class="jtag">${tag}</span>` : ''}<div class="l">${name} ${help(tip)}</div>
      <div class="v">${main}</div><div class="dim small">${sub}</div><div class="jbar"><i style="width:${Math.max(0, Math.min(100, frac * 100)).toFixed(0)}%;background:${ok === false ? DN : ACC}"></i></div></div>`;
    const pos = Math.max(0, Math.min(1, net / a.profitGoal));
    return `<section class="card jacc">
      <div class="jah"><div><span class="pill">${esc(a.market || '')}</span> <span class="pill ${a.status === 'Active' ? 'up' : ''}">${esc(a.status)}</span> <span class="pill">${esc(a.phase)}</span>
        <h2 style="margin:8px 0 2px">${esc(a.firm)} · ${esc(a.plan)}</h2><div class="dim small">${esc((a.rules || []).join(' · '))}</div></div>
        <div class="jbal"><div><span>Starting balance</span><b>${money(a.startBalance, 0)}</b></div><div><span>Net profit</span><b>${signed(net)}</b></div><div><span>Target</span><b>${money(a.startBalance + a.profitGoal, 0)}</b></div></div></div>
      <div class="jsteps">${(a.steps || []).map(([l, v], i) => `<div class="${i === 0 ? 'on' : ''}"><i></i><span>${esc(l)}</span><b>${money(v, 0)}</b></div>`).join('')}</div>
      <div class="jobjs">
        ${obj('Profit goal', net >= a.profitGoal ? true : null, money(Math.max(0, net), 0), `Target ${money(a.profitGoal, 0)} · ${money(Math.max(0, a.profitGoal - net), 0)} to go`, pos, 'Profit needed to pass this phase')}
        ${obj('Max loss', lossLeft > 0, `${money(lossLeft, 0)} left`, `Limit ${money(a.maxLoss, 0)} (${(a.maxLoss / a.startBalance * 100).toFixed(0)}%) · biggest drop from a peak ${money(-dd, 0)}`, lossUsed / a.maxLoss, a.maxLossType === 'trailing' ? 'Total loss allowed below your best balance so far (trailing)' : 'Total loss allowed below the starting balance')}
        ${obj('Daily pause', -todayLoss < a.dailyPause, `${money(todayLoss, 0)} today`, `Pause at ${money(a.startBalance - a.dailyPause, 0)} (−${money(a.dailyPause, 0)} in a day)`, -todayLoss / a.dailyPause, 'Trading pauses for the day if the day\'s loss reaches this')}
        ${obj('Minimum trades', T.length >= a.minTrades ? true : null, `${T.length} / ${a.minTrades}`, T.length >= a.minTrades ? 'Done' : `Need ${a.minTrades - T.length} more`, T.length / a.minTrades, 'Trades required before passing', 'Consistency')}
        ${obj('Best trade', bestShare == null ? null : bestShare <= a.bestTradeMaxPct, bestShare == null ? '–' : `${bestShare.toFixed(0)}%`, `Max ${a.bestTradeMaxPct}% of total profit`, (bestShare || 0) / 100, 'Your single best trade may be at most this share of total profit', 'Consistency')}
        ${obj('Inactivity', idle < a.inactivityDays, `${idle} / ${a.inactivityDays}`, `Trade within ${a.inactivityDays} days`, idle / a.inactivityDays, 'Days since your last trade')}
      </div>
      ${card('Daily summary', table([{ h: 'Date', f: (k) => day(k) }, { h: 'Trades', r: 1, f: (k) => days[k].n }, { h: 'Worst point', r: 1, f: (k) => signed(days[k].worst) }, { h: 'Result', r: 1, f: (k) => signed(days[k].pnl) }],
        Object.keys(days).sort().reverse(), { empty: 'No trades on this account yet.' }), 'tight')}
    </section>`;
  }).join('');
}

function feedbackTab(docs) {
  return `<p class="lede">Feedback documents about your trading (for example reviews written with Claude in a chat). Upload a file in Alfred's thread and he files it here with a title, date and tags.</p>
    ${docs.length ? `<div class="jdocs">${docs.map((d) => `<a class="jdoc" href="${/\.md$/i.test(d.file) ? `#/journal/feedback/${encodeURIComponent(d.id)}` : `data/journal/feedback/${esc(d.file)}`}" ${/\.md$/i.test(d.file) ? '' : 'target="_blank" rel="noopener"'}>
        <span class="dim small">${day(d.date)} · ${esc((d.file.split('.').pop() || '').toUpperCase())}</span><b>${esc(d.title)}</b><span class="small dim">${esc(d.summary || '')}</span>
        <span class="rx">${(d.tags || []).map((t) => `<i>${esc(t)}</i>`).join('')}</span></a>`).join('')}</div>`
      : card('', `<div class="jempty"><svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h7"/></svg><b>No feedback documents yet</b><span class="dim">When you have one, upload it in Alfred's thread. Markdown, PDF and Word files all work.</span></div>`)}`;
}

let demo = false;
export async function journalPage(el, tab = 'overview', arg) {
  const [real, accounts, docs] = await Promise.all([getJSON('journal/trades.json', []), getJSON('journal/accounts.json', []), getJSON('journal/feedback/index.json', [])]);
  if (tab === 'feedback' && arg) {
    const d = docs.find((x) => x.id === decodeURIComponent(arg));
    let md = ''; try { const r = await fetch(`data/journal/feedback/${d?.file}`); md = r.ok ? await r.text() : ''; } catch { /* missing */ }
    el.innerHTML = `<p><a href="#/journal/feedback">‹ All feedback documents</a></p>${card('', `<div class="dim small">${d ? day(d.date) : ''}</div><div class="md">${md ? markdown(md) : '<p class="dim">Document not found.</p>'}</div>`)}`;
    return;
  }
  const useDemo = demo && !real.length;
  const st = stats(useDemo ? demoTrades() : real);
  const body = tab === 'trades' ? tradesTab(st, accounts) : tab === 'accounts' ? accountsTab(useDemo ? accounts.map((a) => ({ ...a, id: 'demo' })) : accounts, st) : tab === 'feedback' ? feedbackTab(docs) : overview(st);
  el.innerHTML = `<h2>My trades</h2><p class="lede">Your own trading journal. Send Alfred a screenshot of your trades or your prop-firm dashboard and he logs them here. Stats, charts and rule tracking update by themselves.</p>
    ${!real.length && tab !== 'feedback' ? `<div class="jbanner"><span>${useDemo ? '<b>Showing example data</b> so you can see the layout. None of these trades are real.' : 'No trades logged yet.'}</span><button class="btn ghost" id="jdemo">${useDemo ? 'Hide example data' : 'Preview with example data'}</button></div>` : ''}
    ${tabs([['overview', 'Overview'], ['trades', `Trades (${st.n})`], ['accounts', 'Prop accounts'], ['feedback', `Feedback documents (${docs.length})`]], tab, '#/journal')}
    <div id="jbody">${body}</div>`;
  const b = el.querySelector('#jdemo'); if (b) b.onclick = () => { demo = !demo; journalPage(el, tab); };
  el.querySelectorAll('[data-fl]').forEach((s) => (s.onchange = () => { fl[s.dataset.fl] = s.value; journalPage(el, tab); }));
}

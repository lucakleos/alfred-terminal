// Price chart: clean line (default) or candles, any range from 1 day to 5 years, intervals 5m / 15m / 1h / 4h / 1D / 1W.
// Intraday bars: Alpaca (if a key is saved) > robot-collected 5-minute bars > the live feed. Times on the axis are New York.
import { NY, both, wall } from './time.js';
import { S, bars, safe, settings } from './store.js';
import { esc, num, pct } from './ui.js';

const RANGES = [['1D', 1], ['5D', 5], ['1M', 22], ['3M', 64], ['6M', 127], ['YTD', 'ytd'], ['1Y', 252], ['2Y', 504], ['5Y', 1260]];
const AUTO = { '1D': '5m', '5D': '15m', '1M': '1h', '3M': '1D', '6M': '1D', YTD: '1D', '1Y': '1D', '2Y': '1W', '5Y': '1W' };
const IVL = ['5m', '15m', '1h', '4h', '1D', '1W'];
const MIN = { '5m': 5, '15m': 15, '1h': 60, '4h': 240 };
const UP = '#4cc38a', DN = '#f0616d';
const EVC = { E: '#8b93ff', B: UP, S: DN, C: '#f2c94c' };
const EVN = { E: 'earnings day', B: 'insider buy', S: 'insider sale (not pre-planned)', C: 'Congress trade' };

// put each event on the bar it belongs to: the same or next trading day (daily), the week that holds it (weekly)
function snapEvents(evs, data, weekly) {
  const times = data.map((x) => x.time), n = times.length, out = new Map();
  if (!n || typeof times[0] !== 'string') return out;
  const lb = (v) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] < v) lo = m + 1; else hi = m; } return lo; };
  const lastPlus = new Date(Date.parse(times[n - 1] + 'T00:00:00Z') + (weekly ? 6 : 0) * 86400000).toISOString().slice(0, 10);
  for (const e of evs) {
    if (!e.date || e.date < times[0] || e.date > lastPlus) continue;
    let i = lb(e.date); if (weekly && (i >= n || times[i] !== e.date)) i -= 1; if (i < 0 || i >= n) continue;
    const time = times[i]; if (!out.has(time)) out.set(time, []); out.get(time).push(e);
  }
  return out;
}
function markersFor(snapped) {
  const m = [];
  for (const [time, list] of snapped) {
    const seen = new Set();
    for (const e of list) {
      const key = e.k + (e.k === 'C' ? e.dir : ''); if (seen.has(key)) continue; seen.add(key);
      const below = e.k === 'B' || (e.k === 'C' && e.dir === 'b');
      m.push({ time, position: below ? 'belowBar' : 'aboveBar', color: EVC[e.k], text: e.k,
        shape: e.k === 'E' ? 'circle' : e.k === 'C' ? 'square' : below ? 'arrowUp' : 'arrowDown', size: e.k === 'E' ? 1 : 0.8 });
    }
  }
  return m.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

const intraCache = {};
export async function intraday(t) {
  if (intraCache[t]) return intraCache[t];
  let rows = [];
  const key = settings.get('alpacaKey'), sec = settings.get('alpacaSecret');
  if (key && sec) {
    try {
      const start = new Date(Date.now() - 35 * 86400000).toISOString();
      let token = '', out = [];
      for (let i = 0; i < 6; i++) {
        const r = await fetch(`https://data.alpaca.markets/v2/stocks/${encodeURIComponent(t)}/bars?timeframe=5Min&start=${start}&limit=10000&feed=iex${token ? '&page_token=' + token : ''}`,
          { headers: { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': sec } });
        const j = await r.json();
        out = out.concat((j.bars || []).map((x) => [Math.floor(new Date(x.t) / 1000), x.o, x.h, x.l, x.c, x.v]));
        token = j.next_page_token; if (!token) break;
      }
      rows = out;
    } catch { /* fall back */ }
  }
  if (!rows.length) {
    try { rows = await (await fetch(`data/intraday/${safe(t)}.json?v=${Math.floor(Date.now() / 300000)}`)).json(); } catch { rows = []; }
  }
  // add what the live feed collected since the page opened
  const live = S.live?.[t]?.mins || [];
  if (live.length) {
    const have = new Set(rows.map((r) => r[0]));
    const add = {};
    for (const [m, v, o, c, hi, lo] of live) {
      const k = m * 60 - ((m * 60) % 300);
      if (have.has(k)) continue;
      const b = add[k];
      if (!b) add[k] = [k, o, Math.max(o, c, hi ?? c), Math.min(o, c, lo ?? c), c, v];
      else { b[2] = Math.max(b[2], o, c, hi ?? c); b[3] = Math.min(b[3], o, c, lo ?? c); b[4] = c; b[5] += v; }
    }
    rows.push(...Object.values(add));
    rows.sort((a, b) => a[0] - b[0]);
  }
  return (intraCache[t] = rows.filter((r) => { const w = wall(new Date(r[0] * 1000), NY); const m = w.h * 60 + w.mi; return m >= 570 && m < 960; }));
}

// shift a real timestamp so the chart's UTC axis shows New York wall-clock time
const nyShift = (ts) => { const w = wall(new Date(ts * 1000), NY); return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi) / 1000; };

function aggIntra(rows, mins) {
  const out = []; let cur = null, key = '';
  for (const r of rows) {
    const w = wall(new Date(r[0] * 1000), NY);
    const k = `${w.ymd}|${Math.floor((w.h * 60 + w.mi - 570) / mins)}`;
    if (k !== key) { cur = { ts: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }; out.push(cur); key = k; }
    else { cur.h = Math.max(cur.h, r[2]); cur.l = Math.min(cur.l, r[3]); cur.c = r[4]; cur.v += r[5]; }
  }
  return out.map((x) => ({ time: nyShift(x.ts), real: x.ts, open: x.o, high: x.h, low: x.l, close: x.c, v: x.v }));
}

function aggWeek(d) {
  const out = []; let cur = null, key = '';
  for (const r of d) {
    const dt = new Date(r[0] + 'T00:00:00Z'); const mon = new Date(dt - ((dt.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    if (mon !== key) { cur = { time: r[0], open: r[1], high: r[2], low: r[3], close: r[4], v: r[5] }; out.push(cur); key = mon; }
    else { cur.high = Math.max(cur.high, r[2]); cur.low = Math.min(cur.low, r[3]); cur.close = r[4]; cur.v += r[5]; }
  }
  return out;
}

function sliceDaily(d, range) {
  if (range === 'ytd') { const y = `${new Date().getFullYear()}-01-01`; const i = d.findIndex((r) => r[0] >= y); return d.slice(Math.max(0, i - 1)); }
  return d.slice(-(range + 1));
}

const opts = (el, intra) => ({
  width: el.clientWidth, height: el.clientHeight || 380,
  layout: { attributionLogo: false, background: { color: 'transparent' }, textColor: '#5c6068', fontFamily: 'Inter, -apple-system, sans-serif', fontSize: 11 },
  grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(255,255,255,.035)' } },
  rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.18 } },
  timeScale: { borderVisible: false, timeVisible: intra, secondsVisible: false, rightOffset: 2, fixLeftEdge: true,
    // label day ticks "4 Jun" instead of a bare "4"
    tickMarkFormatter: (time, type) => {
      const d = typeof time === 'number' ? new Date(time * 1000) : typeof time === 'string' ? new Date(time + 'T00:00:00Z') : new Date(Date.UTC(time.year, time.month - 1, time.day));
      const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
      if (type === 0) return String(d.getUTCFullYear());
      if (type === 1) return M;
      if (type === 2) return `${d.getUTCDate()} ${M}`;
      return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    } },
  crosshair: { mode: 0, vertLine: { color: 'rgba(255,255,255,.25)', style: 3, width: 1, labelBackgroundColor: '#1c1d20' },
    horzLine: { color: 'rgba(255,255,255,.15)', style: 3, width: 1, labelBackgroundColor: '#1c1d20' } },
  handleScale: { axisPressedMouseMove: false }, localization: { priceFormatter: (p) => num(p) },
});

export async function priceChart(host, t, { height = 400, defRange = '6M', events = null } = {}) {
  const pref = JSON.parse(localStorage.getItem('tt.chart') || '{}');
  const st = { range: pref.range || defRange, ivl: 'auto', type: pref.type || 'line', cmp: false, ma: pref.ma ?? true, ev: pref.ev ?? true };
  let evList = null;
  host.innerHTML = `<div class="pc">
    <div class="pc-bar"><div class="seg2" data-g="range">${RANGES.map(([k]) => `<button data-v="${k}">${k}</button>`).join('')}</div>
      <div class="pc-right"><select data-g="ivl" title="Candle / point size"><option value="auto">Auto</option>${IVL.map((k) => `<option value="${k}">${k}</option>`).join('')}</select>
      <div class="seg2" data-g="type"><button data-v="line">Line</button><button data-v="candle">Candles</button></div>
      <button class="tgl" data-g="cmp" title="Compare with the S&P 500 in %">vs S&P</button><button class="tgl" data-g="ma" title="20 / 50 / 200 day averages">Averages</button>${events ? '<button class="tgl" data-g="ev" title="Marks on the chart: E earnings day, B insider buy, S insider sale (not pre-planned), C Congress trade">Events</button>' : ''}</div></div>
    <div class="pc-legend"></div><div class="pc-canvas" style="height:${height}px"></div><div class="pc-note dim small"></div></div>`;
  const canvas = host.querySelector('.pc-canvas'), legend = host.querySelector('.pc-legend'), note = host.querySelector('.pc-note');
  let chart = null, ro = null;
  const sync = () => {
    host.querySelectorAll('[data-g="range"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.range));
    host.querySelectorAll('[data-g="type"] button').forEach((b) => b.classList.toggle('on', b.dataset.v === st.type));
    host.querySelector('[data-g="cmp"]').classList.toggle('on', st.cmp); host.querySelector('[data-g="ma"]').classList.toggle('on', st.ma); host.querySelector('[data-g="ev"]')?.classList.toggle('on', st.ev);
    host.querySelector('[data-g="ivl"]').value = st.ivl;
  };
  const draw = async () => {
    sync();
    localStorage.setItem('tt.chart', JSON.stringify({ range: st.range, type: st.type, ma: st.ma, ev: st.ev }));
    chart?.remove(); ro?.disconnect(); chart = null;
    const LC = window.LightweightCharts; if (!LC) { canvas.innerHTML = '<div class="dim pad">Chart library missing</div>'; return; }
    const ivl = st.ivl === 'auto' ? AUTO[st.range] : st.ivl;
    const intra = !!MIN[ivl];
    const rangeN = RANGES.find((r) => r[0] === st.range)[1];
    let data = [], src = '';
    if (intra) {
      const rows = await intraday(t);
      const days = [...new Set(rows.map((r) => wall(new Date(r[0] * 1000), NY).ymd))];
      const want = typeof rangeN === 'number' ? Math.min(rangeN, days.length) : days.length;
      const keep = new Set(days.slice(-want));
      data = aggIntra(rows.filter((r) => keep.has(wall(new Date(r[0] * 1000), NY).ymd)), MIN[ivl]);
      src = `${ivl} bars · New York time · ${days.length} sessions stored${typeof rangeN === 'number' && rangeN > days.length ? ' (intraday history builds up day by day; add an Alpaca key in Settings for more)' : ''}`;
    } else {
      const d = await bars(t);
      const sl = sliceDaily(d, rangeN);
      data = ivl === '1W' ? aggWeek(sl) : sl.map((r) => ({ time: r[0], open: r[1], high: r[2], low: r[3], close: r[4], v: r[5] }));
      src = `${ivl === '1W' ? 'Weekly' : 'Daily'} bars · ${d.length} days of history`;
    }
    canvas.innerHTML = '';
    if (data.length < 2) { canvas.innerHTML = `<div class="pc-empty dim">No ${ivl} data for this range yet. ${intra ? 'Intraday bars are collected by the robots each session, or add a free Alpaca key in Settings.' : ''}</div>`; legend.innerHTML = ''; note.textContent = src; return; }
    chart = LC.createChart(canvas, opts(canvas, intra));
    const first = data[0].open ?? data[0].close, lastC = data[data.length - 1].close;
    const col = lastC >= first ? UP : DN;
    let main;
    if (st.type === 'line') {
      main = chart.addAreaSeries({ lineColor: col, topColor: col + '38', bottomColor: col + '00', lineWidth: 2, priceLineVisible: false,
        lastValueVisible: true, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: '#08090a', crosshairMarkerBackgroundColor: col });
      main.setData(data.map((x) => ({ time: x.time, value: x.close })));
      if (st.range === '1D') { const f = S.byT?.[t]; const pc = f?.prevClose; if (pc) main.createPriceLine({ price: pc, color: 'rgba(255,255,255,.25)', lineStyle: 2, lineWidth: 1, title: 'prev close', axisLabelVisible: false }); }
    } else {
      main = chart.addCandlestickSeries({ upColor: UP, downColor: DN, borderVisible: false, wickUpColor: UP, wickDownColor: DN, priceLineVisible: false });
      main.setData(data.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    }
    const vs = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'v', lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('v').applyOptions({ scaleMargins: { top: 0.86, bottom: 0 }, visible: false });
    vs.setData(data.map((x) => ({ time: x.time, value: x.v, color: x.close >= x.open ? 'rgba(76,195,138,.22)' : 'rgba(240,97,109,.22)' })));
    if (st.ma && !intra && ivl === '1D') {
      const d = await bars(t); const idx = new Map(d.map((r, i) => [r[0], i]));
      for (const [n, c] of [[20, '#f2c94c'], [50, '#8b93ff'], [200, 'rgba(255,255,255,.55)']]) {
        const s = chart.addLineSeries({ color: c, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        s.setData(data.map((x) => { const i = idx.get(x.time); if (i == null || i < n - 1) return null; let sum = 0; for (let k = i - n + 1; k <= i; k++) sum += d[k][4]; return { time: x.time, value: sum / n }; }).filter(Boolean));
      }
    }
    if (st.cmp && t !== 'SPY') {
      try {
        let ref = [];
        if (intra) ref = aggIntra((await intraday('SPY')), MIN[ivl]); else { const sd = await bars('SPY'); ref = (ivl === '1W' ? aggWeek(sliceDaily(sd, rangeN)) : sliceDaily(sd, rangeN).map((r) => ({ time: r[0], close: r[4] }))); }
        const times = new Set(data.map((x) => x.time));
        const s = chart.addLineSeries({ color: 'rgba(255,255,255,.45)', lineWidth: 1, lineStyle: 0, priceLineVisible: false, lastValueVisible: true, title: 'S&P' });
        s.setData(ref.filter((x) => times.has(x.time)).map((x) => ({ time: x.time, value: x.close })));
        chart.priceScale('right').applyOptions({ mode: 2 });
      } catch { /* no SPY data */ }
    }
    let evAt = new Map(), evNote = '';
    if (events && st.ev && !intra) {
      if (!evList) { try { evList = await events(); } catch { evList = []; } }
      evAt = snapEvents(evList, data, ivl === '1W');
      const mk = markersFor(evAt); if (mk.length) main.setMarkers(mk);
      const kinds = [...new Set([...evAt.values()].flat().map((e) => e.k))];
      if (kinds.length) evNote = ' · marks: ' + ['E', 'B', 'S', 'C'].filter((k) => kinds.includes(k)).map((k) => `${k} ${EVN[k]}`).join(', ');
    }
    chart.timeScale().fitContent();
    const byTime = new Map(data.map((x) => [typeof x.time === 'object' ? JSON.stringify(x.time) : x.time, x]));
    const showLegend = (x) => {
      if (!x) return;
      const ch = (x.close / first - 1) * 100;
      const when = x.real ? both(x.real, { date: true }) : `<span class="dim">${esc(x.time)}</span>`;
      legend.innerHTML = `<b>${num(x.close)}</b> <span class="${ch >= 0 ? 'up' : 'dn'}">${pct(ch)}</span> <span class="dim small">${st.range}</span>
        <span class="dim small">O ${num(x.open)} H ${num(x.high)} L ${num(x.low)} · Vol ${Number(x.v || 0).toLocaleString('en-US')}</span> ${when}`;
      const ev = evAt.get(x.time);
      if (ev?.length) legend.innerHTML += `<div class="pc-ev">${ev.slice(0, 4).map((e) => `<span><i style="background:${EVC[e.k]}">${e.k}</i>${e.html}</span>`).join('')}${ev.length > 4 ? `<span class="dim">+${ev.length - 4} more</span>` : ''}</div>`;
    };
    showLegend(data[data.length - 1]);
    chart.subscribeCrosshairMove((p) => { showLegend(p?.time != null ? byTime.get(typeof p.time === 'object' ? JSON.stringify(p.time) : p.time) : data[data.length - 1]); });
    note.textContent = src + evNote + ' · charts: TradingView Lightweight Charts';
    ro = new ResizeObserver(() => chart?.applyOptions({ width: canvas.clientWidth })); ro.observe(canvas);
  };
  host.querySelector('.pc-bar').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const g = b.closest('[data-g]')?.dataset.g || b.dataset.g;
    if (g === 'range') { st.range = b.dataset.v; st.ivl = 'auto'; } else if (g === 'type') st.type = b.dataset.v; else if (g === 'cmp') st.cmp = !st.cmp; else if (g === 'ma') st.ma = !st.ma; else if (g === 'ev') st.ev = !st.ev;
    draw();
  };
  host.querySelector('[data-g="ivl"]').onchange = (e) => {
    st.ivl = e.target.value;
    // pick a range that fits the interval
    if (MIN[st.ivl] && !['1D', '5D', '1M'].includes(st.range)) st.range = st.ivl === '4h' || st.ivl === '1h' ? '1M' : '5D';
    if (st.ivl === '1W' && ['1D', '5D', '1M'].includes(st.range)) st.range = '1Y';
    if (st.ivl === '1D' && ['1D', '5D'].includes(st.range)) st.range = '3M';
    draw();
  };
  await draw();
  return { remove: () => { chart?.remove(); ro?.disconnect(); } };
}

// Market pulse: the latest session of an index fund in 5-minute steps, with VWAP and the previous session's high, low and close.
// latest intraday price and change vs the previous session's close (for summaries); null if no bars
export async function intradayNow(t) {
  const rows = await intraday(t).catch(() => []);
  if (!rows?.length) return null;
  const lastDay = wall(new Date(rows[rows.length - 1][0] * 1000), NY).ymd;
  const prev = rows.filter((r) => wall(new Date(r[0] * 1000), NY).ymd < lastDay);
  const last = rows[rows.length - 1], pc = prev.length ? prev[prev.length - 1][4] : null;
  return { p: last[4], chg: pc ? (last[4] / pc - 1) * 100 : null, ts: last[0], day: lastDay };
}

export async function pulse(host, t, label) {
  const LC = window.LightweightCharts; if (!LC || !host) return;
  const rows = await intraday(t);
  const byDay = new Map();
  for (const r of rows) { const d = wall(new Date(r[0] * 1000), NY).ymd; if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(r); }
  const days = [...byDay.keys()].sort();
  if (!days.length) { host.innerHTML = `<div class="dim small">${esc(t)}: no 5-minute bars yet</div>`; return; }
  const cur = byDay.get(days[days.length - 1]), prev = days.length > 1 ? byDay.get(days[days.length - 2]) : null;
  const data = aggIntra(cur, 5);
  let pv = 0, vv = 0; const vwap = data.map((x) => { const tp = (x.high + x.low + x.close) / 3; pv += tp * (x.v || 0); vv += x.v || 0; return { time: x.time, value: vv ? pv / vv : x.close }; });
  const last = data[data.length - 1], vw = vwap[vwap.length - 1].value;
  const pH = prev ? Math.max(...prev.map((r) => r[2])) : null, pL = prev ? Math.min(...prev.map((r) => r[3])) : null, pC = prev ? prev[prev.length - 1][4] : null;
  const ref = pC ?? data[0].open, ch = (last.close / ref - 1) * 100, vsV = (last.close / vw - 1) * 100;
  const hi = Math.max(...data.map((x) => x.high)), lo = Math.min(...data.map((x) => x.low));
  const where = pH == null ? '' : last.close > pH ? '<span class="up">above yesterday\'s high</span>' : last.close < pL ? '<span class="dn">below yesterday\'s low</span>' : 'inside yesterday\'s range';
  const live = (Date.now() / 1000 - last.real) < 15 * 60;
  host.innerHTML = `<div class="pulse-h"><b>${esc(label || t)}</b> <span class="mono">${num(last.close)}</span> ${pct(ch)}${pC == null ? ' <span class="dim small">since the open</span>' : ''}
      <span class="dim small">${vsV >= 0 ? 'above' : 'below'} VWAP by ${Math.abs(vsV).toFixed(2)}%${where ? ' · ' + where : ''}</span></div>
    <div class="pulse-c"></div>
    <div class="dim small">${live ? 'Live, last bar' : 'Last bar'} ${both(last.real, { date: true })}</div>
    <div class="dim small">Range ${num(lo)} to ${num(hi)}${pH != null ? `, yesterday ${num(pL)} to ${num(pH)}` : ''}</div>`;
  const el = host.querySelector('.pulse-c');
  const o = opts(el, true); o.height = 170; o.rightPriceScale.scaleMargins = { top: 0.1, bottom: 0.1 }; o.handleScroll = false; o.handleScale = false;
  const chart = LC.createChart(el, o);
  const col = ch >= 0 ? UP : DN;
  const s = chart.addAreaSeries({ lineColor: col, topColor: col + '30', bottomColor: col + '00', lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerRadius: 3 });
  s.setData(data.map((x) => ({ time: x.time, value: x.close })));
  const v = chart.addLineSeries({ color: '#8b93ff', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  v.setData(vwap);
  const line = (price, color, title) => price != null && s.createPriceLine({ price, color, lineStyle: 3, lineWidth: 1, axisLabelVisible: false, title });
  line(pH, 'rgba(76,195,138,.55)', 'prev high'); line(pL, 'rgba(240,97,109,.55)', 'prev low'); line(pC, 'rgba(255,255,255,.3)', 'prev close');
  // keep yesterday's high and low on screen even if today never reached them
  if (pH != null) { const pad = chart.addLineSeries({ color: 'rgba(0,0,0,0)', lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    pad.setData([{ time: data[0].time, value: pH }, { time: last.time, value: pL }]); }
  chart.timeScale().fitContent();
  const ro = new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth })); ro.observe(el);
}

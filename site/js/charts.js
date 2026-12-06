// Small, quiet SVG charts: bars (with negatives), grouped bars, lines. Hover any bar/point for its value.
import { esc } from './ui.js';

const UP = '#4cc38a', DN = '#f0616d', ACC = '#8b93ff';
export const fmtBig = (v) => {
  if (v == null || isNaN(v)) return '–';
  const a = Math.abs(v);
  return (v < 0 ? '-' : '') + (a >= 1e12 ? (a / 1e12).toFixed(2) + 'T' : a >= 1e9 ? (a / 1e9).toFixed(1) + 'B' : a >= 1e6 ? (a / 1e6).toFixed(0) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(0) + 'K' : a.toFixed(a < 10 ? 2 : 0));
};

function scale(vals, h, padTop = 14, padBot = 18) {
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  return { y: (v) => padTop + (hi - v) / span * (h - padTop - padBot), zero: padTop + hi / span * (h - padTop - padBot) };
}

// bars: [{label, v, color?, tip?}]
export function barChart(items, { h = 170, fmt = fmtBig, color, signColor = true, labelEvery = 1, valueLabels = true, W = 600 } = {}) {
  items = items.filter((x) => x.v != null && !isNaN(x.v));
  if (!items.length) return '<div class="dim small">No data</div>';
  const n = items.length, gap = 0.28, bw = W / n;
  const roomBelow = valueLabels && n <= 14 && items.some((x) => x.v < 0); // keep negative value labels off the axis labels
  const { y, zero } = scale(items.map((x) => x.v), h, 14, roomBelow ? 38 : 18);
  return `<svg class="svgc" data-n="${n}" viewBox="0 0 ${W} ${h}"><line class="axis" x1="0" x2="${W}" y1="${zero}" y2="${zero}"/>
    ${items.map((x, i) => {
      const c = x.color || color || (signColor ? (x.v >= 0 ? ACC : DN) : ACC);
      const top = Math.min(y(x.v), zero), hh = Math.max(1, Math.abs(y(x.v) - zero));
      return `<g><rect class="bar" x="${i * bw + bw * gap / 2}" y="${top}" width="${bw * (1 - gap)}" height="${hh}" rx="2" fill="${c}"><title>${esc(x.label)}: ${esc(x.tip || fmt(x.v))}</title></rect>
        ${valueLabels && n <= 14 ? `<text class="vl" x="${i * bw + bw / 2}" y="${x.v >= 0 ? top - 4 : top + hh + 13}" text-anchor="middle">${esc(fmt(x.v))}</text>` : ''}
        ${i % labelEvery === 0 ? `<text x="${i * bw + bw / 2}" y="${h - 3}" text-anchor="middle">${esc(x.label)}</text>` : ''}</g>`;
    }).join('')}</svg>`;
}

// grouped bars: labels[], series [{name, color, values[]}]
export function groupBars(labels, series, { h = 180, fmt = fmtBig } = {}) {
  const all = series.flatMap((s) => s.values).filter((v) => v != null && !isNaN(v));
  if (!all.length) return '<div class="dim small">No data</div>';
  const W = 600, n = labels.length, k = series.length, bw = W / n, inner = bw * 0.72 / k;
  const { y, zero } = scale(all, h);
  return `<svg class="svgc" viewBox="0 0 ${W} ${h}"><line class="axis" x1="0" x2="${W}" y1="${zero}" y2="${zero}"/>
    ${labels.map((l, i) => series.map((s, j) => {
      const v = s.values[i]; if (v == null || isNaN(v)) return '';
      const top = Math.min(y(v), zero), hh = Math.max(1, Math.abs(y(v) - zero));
      return `<rect class="bar" x="${i * bw + bw * 0.14 + j * inner}" y="${top}" width="${inner * 0.9}" height="${hh}" rx="2" fill="${v < 0 && s.neg ? s.neg : s.color}"><title>${esc(l)} · ${esc(s.name)}: ${esc(fmt(v))}</title></rect>`;
    }).join('') + `<text x="${i * bw + bw / 2}" y="${h - 3}" text-anchor="middle">${esc(l)}</text>`).join('')}</svg>
    <div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}

// lines: labels[], series [{name, color, values[], dash?}]
export function lineChart(labels, series, { h = 170, fmt = (v) => v.toFixed(1), refLine = null, showLast = true, W = 600 } = {}) {
  const all = series.flatMap((s) => s.values).filter((v) => v != null && !isNaN(v));
  if (all.length < 2) return '<div class="dim small">No data</div>';
  const P = 14, n = labels.length;
  let lo = Math.min(...all), hi = Math.max(...all);
  if (refLine != null) { lo = Math.min(lo, refLine); hi = Math.max(hi, refLine); }
  const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
  const x = (i) => P + i * (W - 2 * P) / Math.max(1, n - 1), y = (v) => 10 + (hi - v) / (hi - lo) * (h - 30);
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
  const step = Math.ceil(n / 7);
  return `<svg class="svgc" viewBox="0 0 ${W} ${h}">
    ${ticks.map((v) => `<line class="axis" x1="${P}" x2="${W - P}" y1="${y(v)}" y2="${y(v)}"/><text x="${W - P}" y="${y(v) - 3}" text-anchor="end">${esc(fmt(v))}</text>`).join('')}
    ${refLine != null ? `<line x1="${P}" x2="${W - P}" y1="${y(refLine)}" y2="${y(refLine)}" stroke="rgba(255,255,255,.3)" stroke-dasharray="3 4"/>` : ''}
    ${series.map((s) => {
      const pts = s.values.map((v, i) => (v == null || isNaN(v) ? null : [x(i), y(v), v, i])).filter(Boolean);
      if (!pts.length) return '';
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
      const area = s.area ? `<path d="${d}L${pts[pts.length - 1][0]},${h - 20}L${pts[0][0]},${h - 20}Z" fill="${s.color}" opacity=".12"/>` : '';
      const last = pts[pts.length - 1];
      return `${area}<path d="${d}" fill="none" stroke="${s.color}" stroke-width="1.8" ${s.dash ? 'stroke-dasharray="4 4"' : ''} vector-effect="non-scaling-stroke"/>
        ${pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="6" fill="transparent"><title>${esc(labels[p[3]])} · ${esc(s.name)}: ${esc(fmt(p[2]))}</title></circle>`).join('')}
        ${showLast ? `<circle cx="${last[0]}" cy="${last[1]}" r="3" fill="${s.color}"/>` : ''}`;
    }).join('')}
    ${labels.map((l, i) => ((i % step === 0 && (i === 0 || n - 1 - i >= step * 0.6)) || i === n - 1 ? `<text x="${x(i)}" y="${h - 4}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}">${esc(l)}</text>` : '')).join('')}</svg>
    ${series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : ''}`;
}

// horizontal bars for rankings: [{label, v, sub?, href?}]
export function hbars(items, { fmt = fmtBig, color = ACC, max } = {}) {
  if (!items.length) return '<div class="dim small">None</div>';
  const m = max || Math.max(...items.map((x) => Math.abs(x.v))) || 1;
  return `<div class="hbars">${items.map((x) => `<div class="hb"><span class="hb-l">${x.href ? `<a href="${x.href}">${esc(x.label)}</a>` : esc(x.label)}${x.sub ? ` <span class="dim small">${esc(x.sub)}</span>` : ''}</span>
    <span class="hb-b"><i style="width:${Math.abs(x.v) / m * 100}%;background:${x.color || (x.v < 0 ? DN : color)}"></i></span><span class="hb-v">${esc(fmt(x.v))}</span></div>`).join('')}</div>`;
}
export { UP, DN, ACC };

// SVG charts scale with their box, so a 600-wide chart in a 400px card would shrink its text to ~7px.
// Keep chart text at a readable ~11px whatever the card width, and drop value labels when bars get too thin.
export function fitCharts(root = document) {
  for (const svg of root.querySelectorAll('svg.svgc')) {
    const vb = svg.viewBox?.baseVal; const w = svg.getBoundingClientRect().width;
    if (!vb || !vb.width || !w) continue;
    const k = vb.width / w;
    svg.style.setProperty('--fs', `${(11 * k).toFixed(1)}px`);
    const n = +svg.dataset.n || 0;
    if (n) svg.classList.toggle('novl', w / n < 40);
    // hide bottom axis labels that would overlap the one before them (the last label always stays)
    const lab = [...svg.querySelectorAll(':scope > text')].filter((t) => +t.getAttribute('y') > vb.height - 12);
    if (lab.length > 2) {
      lab.forEach((t) => t.style.removeProperty('display'));
      const box = (t) => { try { return t.getBBox(); } catch { return null; } };
      const gap = 6 * k, last = box(lab.at(-1));
      let prev = box(lab[0]);
      for (const t of lab.slice(1, -1)) {
        const b = box(t); if (!b || !prev) continue;
        if (b.x < prev.x + prev.width + gap || (last && b.x + b.width + gap > last.x)) t.style.display = 'none'; else prev = b;
      }
    }
  }
}

// Small display helpers shared by all views.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function num(x, d = 2) {
  if (x == null || isNaN(x)) return '<span class="dim">–</span>';
  return Number(x).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function big(x, cur = '') {
  if (x == null || isNaN(x)) return '<span class="dim">–</span>';
  const a = Math.abs(x), s = x < 0 ? '-' : '';
  if (a >= 1e12) return `${s}${cur}${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${s}${cur}${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}${cur}${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${s}${cur}${(a / 1e3).toFixed(0)}K`;
  return `${s}${cur}${a.toFixed(0)}`;
}

export function pct(x, d = 2, plus = true) {
  if (x == null || isNaN(x)) return '<span class="dim">–</span>';
  return `<span class="${x > 0 ? 'up' : x < 0 ? 'dn' : ''}">${plus && x > 0 ? '+' : ''}${Number(x).toFixed(d)}%</span>`;
}

export const tk = (t, label) => `<a class="tk" href="#/c/${encodeURIComponent(t)}">${esc(label || t)}</a>`;
// SEC filer names come as "HUANG JEN HSUN" or "Kress Colette": show them as "Huang Jen Hsun" (SEC order: last name first)
export function niceName(n) {
  if (!n) return '';
  return String(n).toLowerCase().replace(/(^|[\s\-'(])([a-z])/g, (m, a, b) => a + b.toUpperCase())
    .replace(/\bMc([a-z])/g, (m, a) => 'Mc' + a.toUpperCase()).replace(/\b(Ii|Iii|Iv)\b/g, (m) => m.toUpperCase())
    .replace(/\b(Llc|Lp|Inc|Corp|Co|Ltd|Plc|Sa|Nv|Ag)\b\.?/g, (m) => m.length <= 3 && m !== 'Co' ? m.toUpperCase() : m);
}
export const person = (cik, name) => `<a class="pp" href="#/p/${cik}" title="${esc(name)}">${esc(niceName(name))}</a>`;
export function entity(id, label) {
  if (id.startsWith('P:')) return person(id.slice(2), label);
  return `<a class="en" href="#/e/${encodeURIComponent(id)}">${esc(label || id)}</a>`;
}

// trend meter -100..100
export function trendBar(v, label) {
  if (v == null) return '<span class="dim">–</span>';
  const w = Math.min(Math.abs(v), 100) / 2;
  const cls = v >= 20 ? 'up' : v <= -20 ? 'dn' : 'neu';
  return `<span class="tbar" title="Trend score ${v} (${label || ''})"><span class="mid"></span><span class="fill ${cls}" style="${v >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%"></span></span>`;
}

// 0-100 gauge
export function meter(v, max = 100, cls = '') {
  if (v == null) return '<span class="dim">–</span>';
  const w = Math.max(0, Math.min(1, v / max)) * 100;
  return `<span class="meter ${cls}"><span style="width:${w}%"></span></span>`;
}

export function rvolCell(r) {
  if (r == null) return '<span class="dim">–</span>';
  const cls = r >= 2 ? 'hot' : r >= 1.4 ? 'warm' : r < 0.6 ? 'dim' : '';
  return `<span class="${cls}">${r.toFixed(1)}x</span>`;
}

export function spark(values, { w = 90, h = 22, color } = {}) {
  const v = values.filter((x) => x != null);
  if (v.length < 2) return '';
  const mn = Math.min(...v), mx = Math.max(...v), rg = mx - mn || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${h - ((x - mn) / rg) * (h - 2) - 1}`).join(' ');
  const c = color || (v[v.length - 1] >= v[0] ? 'var(--up)' : 'var(--dn)');
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${c}" stroke-width="1.3" points="${pts}"/></svg>`;
}

export function bars(values, { w = 120, h = 28 } = {}) {
  const v = values.map((x) => x ?? 0);
  if (!v.length) return '';
  const allPos = v.every((x) => x > 0);
  const lo = allPos ? Math.min(...v) * 0.85 : 0;
  const mx = Math.max(...v.map((x) => Math.abs(x - lo))) || 1, bw = w / v.length;
  return `<svg class="spark" width="${w}" height="${h}">${v.map((x, i) => {
    const bh = (Math.abs(x - lo) / mx) * (allPos ? h - 2 : h / 2 - 1);
    return `<rect x="${i * bw + 1}" y="${allPos ? h - bh : x >= 0 ? h / 2 - bh : h / 2}" width="${bw - 2}" height="${Math.max(bh, 0.5)}" fill="${x >= 0 ? 'var(--up)' : 'var(--dn)'}"/>`;
  }).join('')}</svg>`;
}

export const sevDot = (s) => `<span class="sev ${s}">${s === 'high' ? '●' : s === 'med' ? '◐' : '○'}</span>`;

export function tabs(list, active, base) {
  return `<div class="tabs">${list.map(([k, label]) => `<a href="${base}/${k}" class="${k === active ? 'on' : ''}">${label}</a>`).join('')}</div>`;
}

export const help = (text, title = '') => `<span class="help" tabindex="0" data-tip="${esc(text)}"${title ? ` data-tt="${esc(title)}"` : ''}>i</span>`;

export function table(cols, rows, { cls = '', empty = 'Nothing to show yet.' } = {}) {
  if (!rows || !rows.length) return `<div class="dim small">${empty}</div>`;
  return `<table class="grid ${cls}"><thead><tr>${cols.map((c) => `<th class="${c.r ? 'r' : ''}" ${c.tip ? `title="${esc(c.tip)}"` : ''}>${c.h}</th>`).join('')}</tr></thead><tbody>${
    rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.r ? 'r' : ''}">${c.f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

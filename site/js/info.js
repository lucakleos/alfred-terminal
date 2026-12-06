// "i" info icons: adds one next to every label, heading or table header whose text is in the glossary,
// and shows a small explanation box when the mouse is over any "i" (or it is tapped / focused).
import { lookup } from './glossary.js';
import { esc } from './ui.js';

const SEL = ['th', '.kpi .l', '.card > h3', 'h2', '.row > span:first-child', 'td:first-child', '.ft .dim', '.gtile > span:first-child', '.eco > .dim:first-child', '.vstats span.dim',
  '.jstats span', '.jobj .l', '.jbal span', 'label', '.legend span', '.hb-l', 'dt', '.stat .l', '.sect-h', '.ev-nums .l', '.ev-sum .l', '.bx-g > span'].join(',');
const ONCE = 'th, dt, .ev-nums .l, .bx-g > span';
const SKIP = '#nav, .tape, #tape, .help, a.ritem, .md, .news, select, button, .tz, input, textarea';

export function annotate(root) {
  if (!root) return;
  for (const el of root.querySelectorAll(SEL)) {
    if (el.dataset.gi) continue;
    el.dataset.gi = '1';
    if (el.querySelector('.help') || el.closest(SKIP)) continue;
    const text = el.textContent;
    if (!text || text.length > 90) continue;
    const ctx = el.closest('[data-gl]')?.dataset.gl;
    // try the whole text, then only the element's own words (without a small ticker or a source link next to them)
    const own = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
    let hit = text.length <= 70 && lookup(text, ctx), after = null;
    if (!hit && own.length) { hit = lookup(own.map((n) => n.textContent).join(' '), ctx); after = own[own.length - 1]; }
    if (!hit) continue;
    // a column header repeated in several tables on one page gets the icon only once
    // (also labels repeated on every item of a list, like "Source" or "Estimate")
    const once = el.matches(ONCE);
    if (once && root.querySelector(`.help.auto.once[data-tt="${CSS.escape(hit[0])}"]`)) continue;
    const icon = `<span class="help auto${once ? ' once' : ''}" tabindex="0" data-tt="${esc(hit[0])}" data-tip="${esc(hit[1])}">i</span>`;
    if (after) { const t = document.createElement('template'); t.innerHTML = icon; after.after(t.content); } else el.insertAdjacentHTML('beforeend', icon);
  }
}

// one shared explanation box
let box, cur, hideT;
function show(icon) {
  clearTimeout(hideT);
  if (icon.title) { icon.dataset.tip = icon.dataset.tip || icon.title; icon.removeAttribute('title'); }
  const tip = icon.dataset.tip; if (!tip) return;
  if (!box) { box = document.createElement('div'); box.id = 'gtip'; box.setAttribute('role', 'tooltip'); document.body.appendChild(box); }
  box.innerHTML = `${icon.dataset.tt ? `<b>${esc(icon.dataset.tt)}</b>` : ''}<span>${esc(tip)}</span>`;
  box.className = 'on';
  cur = icon;
  const r = icon.getBoundingClientRect(), bw = box.offsetWidth, bh = box.offsetHeight, vw = innerWidth, vh = innerHeight;
  let x = r.left + r.width / 2 - bw / 2; x = Math.max(8, Math.min(vw - bw - 8, x));
  let y = r.bottom + 8; if (y + bh > vh - 8) y = Math.max(8, r.top - bh - 8);
  box.style.left = `${x}px`; box.style.top = `${y}px`;
}
function hide() { hideT = setTimeout(() => { if (box) box.className = ''; cur = null; }, 60); }

export function initInfo() {
  // "i" icons and relative times ("today", "3h ago": class .when) share the same box
  document.addEventListener('mouseover', (e) => { const i = e.target.closest?.('.help, .when'); if (i) show(i); else if (cur) hide(); });
  document.addEventListener('focusin', (e) => { const i = e.target.closest?.('.help'); if (i) show(i); });
  document.addEventListener('focusout', (e) => { if (e.target.closest?.('.help')) hide(); });
  // a tap on a phone shows the box; a click on an icon inside a sortable header or link must not sort / navigate
  document.addEventListener('click', (e) => {
    const i = e.target.closest?.('.help'); if (i) { e.preventDefault(); e.stopPropagation(); show(i); return; }
    const w = e.target.closest?.('.when'); if (w && !w.closest('a, button')) show(w);
  }, true);
  addEventListener('scroll', () => cur && hide(), true);
}

// Motion: cursor light on cards, flowing market lines behind the session vibe, count-up numbers, price flashes.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const GLOW = '.card, .kpi, .gtile, .ft, .eco, .vibe, .quad > div';

export function initGlow() {
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest?.(GLOW); if (!el) return;
    const r = el.getBoundingClientRect();
    el.classList.add('glow');
    el.style.setProperty('--mx', `${e.clientX - r.left}px`); el.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, { passive: true });
}

// flowing lines: a few noisy waves drifting slowly, tinted by the session vibe
let flowStop = null;
export function flow(host) {
  flowStop?.(); flowStop = null;
  if (!host) return;
  const c = document.createElement('canvas'); c.className = 'flow'; host.prepend(c);
  const ctx = c.getContext('2d');
  const tint = host.classList.contains('up') ? [76, 195, 138] : host.classList.contains('dn') ? [240, 97, 109] : [139, 147, 255];
  let w = 0, h = 0, raf = 0, t = Math.random() * 100, mx = 0.7, my = 0.5;
  const size = () => { const d = devicePixelRatio || 1; w = host.clientWidth; h = host.clientHeight; c.width = w * d; c.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0); };
  size(); const ro = new ResizeObserver(size); ro.observe(host);
  host.addEventListener('pointermove', (e) => { const r = host.getBoundingClientRect(); mx = (e.clientX - r.left) / r.width; my = (e.clientY - r.top) / r.height; });
  const N = 22;
  const draw = () => {
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < N; i++) {
      const k = i / (N - 1);
      ctx.beginPath();
      for (let x = 0; x <= w; x += 6) {
        const u = x / w;
        const pull = Math.exp(-((u - mx) ** 2) * 18) * (my - 0.5) * 40;
        const y = h * (0.15 + k * 0.75) + Math.sin(u * 6 + t * 0.6 + i * 0.5) * 10 * (1 - k * 0.4)
          + Math.sin(u * 15 - t * 0.9 + i) * 4 + Math.sin(u * 2.3 + t * 0.25) * 18 * k + pull * (1 - k);
        x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      const a = 0.12 + 0.5 * Math.pow(1 - Math.abs(k - 0.5) * 2, 2);
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, `rgba(${tint},0)`); g.addColorStop(0.55, `rgba(${tint},${a})`); g.addColorStop(1, `rgba(255,255,255,${a * 0.8})`);
      ctx.strokeStyle = g; ctx.lineWidth = 1; ctx.stroke();
    }
    t += 0.012;
    if (!reduce) raf = requestAnimationFrame(draw);
  };
  draw();
  flowStop = () => { cancelAnimationFrame(raf); ro.disconnect(); };
}

// numbers count up from zero when a page opens
export function countUp(root) {
  if (reduce) return;
  root.querySelectorAll('.kpi .v, .vstats b, .gtile b, .vibe .big, .ft b').forEach((el) => {
    if (el.children.length) return;
    const m = el.textContent.match(/^([^\d-+]*)([-+]?[\d,]*\.?\d+)(.*)$/s); if (!m) return;
    const target = parseFloat(m[2].replace(/,/g, '')); if (!isFinite(target)) return;
    const dec = (m[2].split('.')[1] || '').length, sign = m[2].startsWith('+') ? '+' : '', comma = m[2].includes(',');
    const t0 = performance.now(), dur = 700;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3), v = target * e;
      let s = Math.abs(v).toFixed(dec); if (comma) s = Number(s).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
      el.textContent = m[1] + (v < 0 ? '-' : sign) + s + m[3];
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// green / red flash on a cell when its live price changes
const last = new Map();
export function flashPrices(root) {
  root.querySelectorAll('[data-px]').forEach((el) => {
    const k = el.dataset.px, v = parseFloat(el.textContent.replace(/,/g, ''));
    const p = last.get(k);
    if (p != null && v !== p && isFinite(v)) { el.classList.remove('fl-up', 'fl-dn'); void el.offsetWidth; el.classList.add(v > p ? 'fl-up' : 'fl-dn'); }
    last.set(k, v);
  });
}

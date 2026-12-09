// Lightweight SVG charts (no library). Values are BDT unless a formatter is given.
import { short, esc, tk } from './ui.js';

const PALETTE = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)'];
export const color = (i) => PALETTE[i % PALETTE.length];

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

let tipEl; let tipTimer;
const NO_HOVER = window.matchMedia && matchMedia('(hover: none)').matches; // phones fake mouse events after a tap
// Any scroll, page change or tap elsewhere hides the bubble (it used to stay stuck on the screen while scrolling).
const hideTip = () => { if (tipEl) tipEl.style.display = 'none'; };
window.addEventListener('scroll', hideTip, { passive: true, capture: true });
window.addEventListener('hashchange', hideTip);
document.addEventListener('touchstart', (e) => { if (!e.target.closest || !e.target.closest('[data-tip]')) hideTip(); }, { passive: true });
function tip(e, html) {
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'chart-tip'; document.body.appendChild(tipEl); }
  if (!html) { tipEl.style.display = 'none'; return; }
  tipEl.innerHTML = html; tipEl.style.display = 'block';
  const x = Math.min(e.clientX + 14, window.innerWidth - tipEl.offsetWidth - 8);
  tipEl.style.left = x + 'px'; tipEl.style.top = (e.clientY - 40) + 'px';
}
// Attach hover handlers after the SVG is in the DOM.
const registry = new Map(); let seq = 0;
function slot(kind, opts) {
  const id = 'c' + (++seq);
  registry.set(id, { kind, opts });
  return `<div class="chart-slot" data-chart="${id}" style="min-height:${opts.height || 220}px"></div>`;
}
function drawSlots(root) {
  root.querySelectorAll('[data-chart]').forEach((el) => {
    const r = registry.get(el.dataset.chart); if (!r) return;
    const w = Math.max(260, Math.round(el.clientWidth || 600));
    if (el.dataset.w === String(w)) return;
    el.dataset.w = String(w);
    el.innerHTML = (r.kind === 'line' ? lineChart : barChart)({ ...r.opts, width: w });
    bindTips(el);
  });
}
let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => drawSlots(document), 150); });
export function wireCharts(root) {
  drawSlots(root);
  bindTips(root);
}
function bindTips(root) {
  root.querySelectorAll('[data-tip]').forEach((el) => {
    if (el._tip) return; el._tip = 1;
    if (!NO_HOVER) {
      el.addEventListener('mousemove', (e) => tip(e, el.dataset.tip));
      el.addEventListener('mouseleave', (e) => tip(e, null));
    }
    // Phones: show only on a real tap (not while scrolling), and hide again by itself.
    el.addEventListener('touchstart', (e) => { el._t = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
    el.addEventListener('touchmove', () => { el._t = null; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      const t = el._t; el._t = null; if (!t) return;
      const c = e.changedTouches[0]; if (Math.abs(c.clientX - t.x) > 8 || Math.abs(c.clientY - t.y) > 8) return;
      tip(c, el.dataset.tip); clearTimeout(tipTimer); tipTimer = setTimeout(() => tip(null, null), 2500);
    }, { passive: true });
  });
}

// series: [{name, values:[], color, dash, area}] ; labels: []
export function lineChart(opts) {
  if (!opts.width) return slot('line', opts);
  const { series, labels, height = 220, fmt = tk, every } = opts;
  const W = opts.width; const H = height; const L = 44; const R = 10; const T = 12; const B = 26;
  const n = Math.max(...series.map((s) => s.values.length), 1);
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values.filter((v) => v != null))));
  const x = (i) => L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i; const yy = y(v);
    g += `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end">${short(v)}</text>`;
  }
  const step = Math.max(every || 1, Math.ceil(n / Math.max(2, Math.floor((W - L) / 56))));
  labels.forEach((lb, i) => { if (i % step === 0 || i === n - 1) g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${esc(lb)}</text>`; });
  series.forEach((s, si) => {
    const c = s.color || color(si);
    const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
    if (!pts.length) return;
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
    if (s.area) g += `<path d="${d}L${pts[pts.length - 1][0]},${y(0)}L${pts[0][0]},${y(0)}Z" fill="${c}" opacity=".10"/>`;
    g += `<path d="${d}" fill="none" stroke="${c}" stroke-width="${s.dash ? 2 : 2.6}" ${s.dash ? 'stroke-dasharray="5 5" opacity=".7"' : ''} stroke-linejoin="round" stroke-linecap="round"/>`;
    if (pts.length <= 14 && !s.dash) pts.forEach((p) => { g += `<circle cx="${p[0]}" cy="${p[1]}" r="3.2" fill="var(--surface)" stroke="${c}" stroke-width="2"/>`; });
  });
  // hover columns
  for (let i = 0; i < n; i++) {
    const w = (W - L - R) / Math.max(1, n - 1);
    const html = `<b>${esc(labels[i] || '')}</b><br>` + series.map((s) => `${esc(s.name)}: ${s.values[i] == null ? '—' : fmt(s.values[i])}`).join('<br>');
    g += `<rect x="${x(i) - w / 2}" y="${T}" width="${w}" height="${H - T - B}" fill="transparent" data-tip="${esc(html)}"/>`;
  }
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${g}</svg>`;
}

// Vertical bars. items: [{label, value, color}] or stacked: [{label, parts:[{name,value,color}]}]
export function barChart(opts) {
  if (!opts.width) return slot('bar', opts);
  const { items, height = 220, fmt = tk, stacked = false } = opts;
  const W = opts.width; const H = height; const L = 44; const R = 8; const T = 12; const B = 30;
  const totals = items.map((it) => (stacked ? it.parts.reduce((a, p) => a + p.value, 0) : it.value));
  const max = niceMax(Math.max(1, ...totals));
  const n = Math.max(1, items.length);
  const band = (W - L - R) / n; const bw = Math.min(46, band * 0.62);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; const yy = y(v); g += `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end">${short(v)}</text>`; }
  items.forEach((it, i) => {
    const cx = L + band * i + band / 2;
    if (stacked) {
      let acc = 0;
      it.parts.forEach((p, pi) => {
        if (!p.value) return;
        const y1 = y(acc + p.value); const y0 = y(acc); acc += p.value;
        g += `<rect x="${cx - bw / 2}" y="${y1}" width="${bw}" height="${Math.max(0, y0 - y1)}" rx="${pi === it.parts.length - 1 ? 5 : 0}" fill="${p.color || color(pi)}" data-tip="${esc(`<b>${esc(it.label)}</b><br>${esc(p.name)}: ${fmt(p.value)}`)}"/>`;
      });
    } else {
      const yy = y(it.value);
      g += `<rect x="${cx - bw / 2}" y="${yy}" width="${bw}" height="${Math.max(0, y(0) - yy)}" rx="6" fill="${it.color || color(0)}" data-tip="${esc(`<b>${esc(it.label)}</b><br>${fmt(it.value)}`)}"/>`;
    }
    const lb = String(it.label); const t = lb.length > 11 ? lb.slice(0, 10) + '…' : lb;
    if (band < 34 && i % 2) return;
    g += `<text x="${cx}" y="${H - 9}" text-anchor="middle">${esc(t)}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${g}</svg>`;
}

// Horizontal ranked bars (good for "by service", "by member")
export function hbars(items, fmt = tk) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return '<div class="empty small">এখনো ডেটা নেই</div>';
  return `<div class="stack">${items.map((it, i) => `
    <div data-tip="${esc(`${esc(it.label)}: ${fmt(it.value)}`)}">
      <div class="row between small"><span>${esc(it.label)}</span><b class="num">${fmt(it.value)}</b></div>
      <div class="bar" style="margin-top:5px"><i style="width:${(it.value / max) * 100}%;background:${it.color || color(i)}"></i></div>
    </div>`).join('')}</div>`;
}

// Donut for small part-of-whole sets (e.g. margin bands)
export function donut(parts, { size = 150, label = '' } = {}) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const r = 52; const C = 2 * Math.PI * r; let off = 0;
  let segs = '';
  if (!total) segs = `<circle r="${r}" cx="70" cy="70" fill="none" stroke="var(--border)" stroke-width="18"/>`;
  parts.forEach((p) => {
    if (!p.value) return;
    const len = (p.value / total) * C;
    segs += `<circle r="${r}" cx="70" cy="70" fill="none" stroke="${p.color}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)" data-tip="${esc(`${esc(p.name)}: ${p.value}`)}"/>`;
    off += len;
  });
  return `<svg viewBox="0 0 140 140" width="${size}" height="${size}">${segs}<text x="70" y="68" text-anchor="middle" style="font-size:22px;font-weight:700;fill:var(--text)">${total}</text><text x="70" y="86" text-anchor="middle" style="font-size:10px;fill:var(--muted)">${esc(label)}</text></svg>`;
}

export function legend(items) {
  return `<div class="legend">${items.map((i) => `<span><i class="dot" style="background:${i.color}"></i>${esc(i.name)}</span>`).join('')}</div>`;
}

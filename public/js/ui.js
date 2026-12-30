// a phone (touch + narrow screen): money is shown without the eye there
export const IS_PHONE = () => { try { return matchMedia('(max-width: 860px) and (pointer: coarse)').matches; } catch { return false; } };
import { getLang } from './i18n.js';
// Shared helpers: API, state, formatting, modal/drawer/toast, icons.
export const S = {
  user: null, settings: {}, services: [], vendors: [], teams: [], members: [], closedMonths: [], today: '',
  month: localStorage.getItem('mst.month') || '', team: '',
};

export async function api(method, path, body) {
  const r = await fetch(path, {
    method, credentials: 'same-origin',
    headers: { 'x-mst': '1', ...(IS_PHONE() ? { 'x-mst-phone': '1' } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(path.startsWith('/api/salary') && sessionStorage.getItem('mst.salaryKey') ? { 'x-salary-key': sessionStorage.getItem('mst.salaryKey') } : {}), ...(sessionStorage.getItem('mst.profitKey') && Number(sessionStorage.getItem('mst.profitUntil')) > Date.now() ? { 'x-profit-key': sessionStorage.getItem('mst.profitKey') } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (r.status === 401 && !path.includes('/auth/')) { location.hash = '#/login'; S.user = null; throw new Error((data && data.error) || 'লগইন করুন'); }
  if (!r.ok) { const e = new Error((data && data.error) || 'কিছু একটা সমস্যা হয়েছে'); e.status = r.status; e.data = data; throw e; }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b) => api('POST', p, b || {});
export const put = (p, b) => api('PUT', p, b || {});
export const del = (p) => api('DELETE', p);

export function qs(obj) {
  const p = new URLSearchParams();
  Object.entries(obj).forEach(([k, v]) => { if (v != null && v !== '') p.set(k, v); });
  const s = p.toString();
  return s ? '?' + s : '';
}

// ---------- formatting ----------
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const tk = (n) => (n == null || isNaN(n) ? '—' : (n < 0 ? '−' : '') + '৳' + Math.round(Math.abs(n)).toLocaleString('en-IN'));
export const usd = (n) => (n == null || isNaN(n) ? '—' : (n < 0 ? '−$' : '$') + (Math.round(Math.abs(n) * 100) / 100).toLocaleString('en-US'));
export const pct = (n, d = 0) => (n == null || isNaN(n) ? '—' : `${Number(n).toFixed(d)}%`);
export const short = (n) => {
  if (n == null) return '—';
  const a = Math.abs(n);
  if (a >= 1e7) return (n / 1e7).toFixed(1).replace(/\.0$/, '') + 'Cr';
  if (a >= 1e5) return (n / 1e5).toFixed(1).replace(/\.0$/, '') + 'L';
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
};
const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const BN_SHORT = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলাই', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
const MN = () => (getLang() === 'en' ? EN_MONTHS : BN_MONTHS);
const MS = () => (getLang() === 'en' ? EN_MONTHS.map((x) => x.slice(0, 3)) : BN_SHORT);
export const monthName = (m) => { if (!m) return ''; const [y, mo] = m.split('-'); return `${MN()[Number(mo) - 1]} ${y}`; };
export const monthShort = (m) => { const [y, mo] = m.split('-'); return `${MS()[Number(mo) - 1]} ${y.slice(2)}`; };
export const dateFmt = (d) => { if (!d) return '—'; if (d.length > 10) d = new Date(new Date(d).getTime() + 6 * 36e5).toISOString(); const [y, m, dd] = d.slice(0, 10).split('-'); return `${Number(dd)} ${MS()[Number(m) - 1]} ${y}`; };
export const timeAgo = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'এইমাত্র'; if (s < 3600) return `${Math.floor(s / 60)} মিনিট আগে`;
  if (s < 86400) return `${Math.floor(s / 3600)} ঘণ্টা আগে`; return dateFmt(iso);
};
export const BAND = { low: ['Low', 'band-low'], good: ['Good', 'band-good'], excellent: ['Excellent', 'band-excellent'], na: ['—', ''] };
export const bandChip = (b) => { const [l, c] = BAND[b] || BAND.na; return `<span class="chip ${c}">${l}</span>`; };
export const STATUS = {
  pending: ['Pending', 'warn'], running: ['Running', 'info'], completed: ['Completed', 'good'], cancelled: ['Cancelled', ''], refunded: ['Refunded', 'bad'],
};
export const statusChip = (s) => { const [l, c] = STATUS[s] || [s, '']; return `<span class="chip ${c}">${l}</span>`; };
export const deltaHtml = (d) => (d == null ? '<span class="faint">নতুন</span>' : `<span class="delta ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(0)}%</span>`);
export const initials = (n) => String(n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export const avatar = (m) => `<span class="avatar" data-ini="${esc(initials(m && m.name))}">${m && m.photo ? `<img src="${esc(m.photo)}" alt="" loading="lazy" data-fb>` : esc(initials(m && m.name))}</span>`;
export const barHtml = (p, cls = '') => `<div class="bar ${cls || (p >= 100 ? 'good' : p >= 60 ? '' : 'warn')}"><i style="width:${Math.max(0, Math.min(100, p || 0))}%"></i></div>`;

export const isCeo = () => S.user && S.user.role === 'ceo';
export const isStaff = () => S.user && (S.user.role === 'ceo' || S.user.role === 'accounts');
export const isTeam = () => S.user && S.user.role === 'team';
export const teamById = (id) => S.teams.find((t) => t._id === id) || {};
export const memberById = (id) => S.members.find((m) => m._id === id) || {};
export const serviceById = (id) => S.services.find((s) => s._id === id) || {};
export const myTeam = () => (isTeam() ? teamById(S.user.teamId) : null);
export const monthClosed = (m) => S.closedMonths.includes(m);

// ---------- toast ----------
export function toast(msg, type = '', ms = 0) {
  const el = document.createElement('div');
  el.className = `toast ${type}`; el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), ms || (type === 'err' ? 5000 : 2800));
}
export const errToast = (e) => toast(e.message || String(e), 'err');

// ---------- modal / drawer ----------
// Freeze the page behind a pop-up / side menu (iPhone ignores overflow:hidden alone, so the body is pinned in place)
let scrollLocked = false; let savedY = 0;
export function lockScroll() {
  if (scrollLocked) return; scrollLocked = true; savedY = window.scrollY;
  document.body.style.top = `-${savedY}px`; document.documentElement.classList.add('noscroll');
}
export function unlockScroll(restore = true) {
  if (!scrollLocked) return; scrollLocked = false;
  document.documentElement.classList.remove('noscroll'); document.body.style.top = '';
  if (restore) window.scrollTo(0, savedY);
}
export function modal({ title, body, foot = '', wide = false, drawer = false, onMount }) {
  const ov = document.createElement('div');
  ov.className = 'overlay' + (drawer ? ' drawer-overlay' : '');
  ov.innerHTML = `<div class="${drawer ? 'drawer' : 'modal' + (wide ? ' wide' : '')}" role="dialog" aria-modal="true">
    <div class="modal-head"><h2>${title}</h2><button class="btn ghost icon" data-close aria-label="বন্ধ">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); if (!document.querySelector('.overlay') && !document.querySelector('.sidebar.open')) unlockScroll(true); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-close]')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(ov); lockScroll(); // page behind stays still
  const root = ov.firstElementChild;
  root.close = close;
  if (onMount) onMount(root, close);
  const f = root.querySelector('input:not([type=hidden]):not([readonly]), select, textarea');
  if (f && !drawer && window.innerWidth > 860) setTimeout(() => f.focus(), 50);
  return root;
}
export function confirmBox(text, okLabel = 'হ্যাঁ, নিশ্চিত') {
  return new Promise((res) => {
    modal({
      title: 'নিশ্চিত করুন', body: `<p>${text}</p>`,
      foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>${okLabel}</button>`,
      onMount: (m, close) => { m.querySelector('[data-ok]').onclick = () => { close(); res(true); }; m.parentElement.addEventListener('click', (e) => { if (e.target.closest('[data-close]') || e.target === m.parentElement) res(false); }); },
    });
  });
}
export function formData(form) {
  const o = {};
  new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; });
  return o;
}
export async function withBusy(btn, fn) {
  if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; btn.innerHTML = 'অপেক্ষা করুন…'; }
  try { return await fn(); } finally { if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.label; } }
}
// Pictures are shrunk on the phone/PC before upload (photos → max 512px, posters → max 1400px, WebP/JPEG)
export async function uploadImage(file, max = 1400, opts = {}) {
  if (!file) return '';
  if (!/^image\//.test(file.type || '') && !/\.(jpe?g|png|webp|heic)$/i.test(file.name || '')) throw new Error('শুধু ছবি দিন');
  let dataUrl;
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('ছবিটা খোলা যায়নি — JPG বা PNG দিন')); i.src = URL.createObjectURL(file); });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); if (!opts.alpha) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } g.drawImage(img, 0, 0, c.width, c.height);
    dataUrl = c.toDataURL('image/webp', 0.82);
    if (!dataUrl.startsWith('data:image/webp')) dataUrl = opts.alpha ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.84); // logos keep their transparent background
  } catch (e) {
    if (file.size > 3 * 1024 * 1024) throw e;
    dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  }
  const out = await post('/api/upload', { dataUrl });
  return out.url;
}
export function download(url) { const a = document.createElement('a'); a.href = url; a.download = ''; document.body.appendChild(a); a.click(); a.remove(); }

// Delegated events on a root element: data-act="name"
export function bind(root, handlers) {
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    const fn = handlers[el.dataset.act];
    if (fn) { e.preventDefault(); Promise.resolve(fn(el, e)).catch(errToast); }
  });
}

export const teamOptions = (sel, allLabel = 'সব টিম') => `<option value="">${allLabel}</option>` + S.teams.filter((t) => t.active !== false).map((t) => `<option value="${t._id}" ${t._id === sel ? 'selected' : ''}>${esc(t.name)}</option>`).join('');

// ---------- icons (inline SVG, stroke) ----------
const P = {
  megaphone: 'M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1zM16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14',
  pin: 'M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z',
  smile: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  reply: 'M9 17l-5-5 5-5M4 12h11a5 5 0 0 1 5 5v2',
  hash: 'M4 9h16M4 15h16M10 3 8 21M16 3l-2 18',
  clip: 'M21.4 11.05 12.2 20.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  chat: 'M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.2a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5 8.4 8.4 0 0 1 8.4 9z',
  chevDown: 'M6 9l6 6 6-6',
  chevLeft: 'M15 18l-6-6 6-6',
  layers: 'M12 2l10 5-10 5L2 7l10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
  arrowRight: 'M5 12h14M13 6l6 6-6 6',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  flame: 'M12 22c4 0 7-3 7-7 0-4-3-6-4-9-1 2-2 3-4 3 0-2-1-4-3-6 0 4-3 6-3 11 0 5 3 8 7 8z',
  circleDot: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  xCircle: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM15 9l-6 6M9 9l6 6',
  mic: 'M12 15a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v7a3 3 0 0 0 3 3zM19 11a7 7 0 0 1-14 0M12 18v4',
  camera: 'M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  clipboard: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 2h6v4H9z',
  message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  type: 'M4 7V4h16v3M9 20h6M12 4v16',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',

  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  sales: 'M3 3v18h18M7 15l4-4 3 3 6-7',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  funnel: 'M3 4h18l-7 8v6l-4 2v-8z',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16 14h.01',
  target: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  report: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5',
  team: 'M17 20h5v-2a3 3 0 0 0-5.36-1.86M17 20H7m10 0v-2c0-.66-.13-1.28-.36-1.86M7 20H2v-2a3 3 0 0 1 5.36-1.86M7 20v-2c0-.66.13-1.28.36-1.86m0 0a5 5 0 0 1 9.28 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  check: 'M20 6 9 17l-5-5',
  checkCircle: 'M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3',
  x: 'M18 6 6 18M6 6l12 12',
  plus: 'M12 5v14M5 12h14',
  bell: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0',
  menu: 'M3 12h18M3 6h18M3 18h18',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  spark: 'M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  send: 'M22 2L11 13M22 2l-7 20-4-9-9-4z',
  back: 'M19 12H5M12 19l-7-7 7-7',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  print: 'M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M6 14h12v8H6z',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
  edit: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z',
  trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  store: 'M3 9l1-5h16l1 5M3 9h18v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM9 21v-6h6v6',
  tag: 'M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82zM7 7h.01',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  card: 'M2 5h20v14H2zM2 10h20',
  whatsapp: 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z',
  arrowUp: 'M12 19V5M5 12l7-7 7 7', arrowDown: 'M12 5v14M19 12l-7 7-7-7',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  layout: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4', unlock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.9-1',
  key: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78zM15.5 7.5l3 3L22 7l-3-3',
  activity: 'M22 12h-4l-3 9L9 3l-3 9H2', inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  dollar: 'M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6', more: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  trophy: 'M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3',
  sidebar: 'M3 3h18v18H3zM9 3v18',
  eyeOff: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24M1 1l22 22',
  receipt: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6M9 16h3',
  gift: 'M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z',
  phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 9h8M8 13h5',
  userPlus: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M22 11h-6',
  award: 'M12 15a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM8.21 13.89 7 23l5-3 5 3-1.21-9.12',
  crown: 'M2 19h20M3 7l4.5 5L12 4l4.5 8L21 7l-2 12H5z',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
  image: 'M3 3h18v18H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9z',
  radio: 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14',
  barChart: 'M12 20V10M18 20V4M6 20v-4M3 20h18',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  call: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z',
  banknote: 'M2 6h20v12H2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 12h.01M18 12h.01',
  alert: 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4M12 17h.01',
  rules: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  rocket: 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2zM9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5',
  calendar: 'M3 4h18v18H3zM16 2v4M8 2v4M3 10h18',
  hourglass: 'M6 2h12M6 22h12M7 2v4a5 5 0 0 0 10 0V2M7 22v-4a5 5 0 0 1 10 0v4',
  bot: 'M4 8h16v12H4zM12 4v4M9 13h.01M15 13h.01M9 17h6',
  grip: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01',
};
// icon in a soft tinted square — the app's standard "feature" glyph
export const ibox = (name, color = 'var(--accent)', cls = '') => `<span class="ibx ${cls}" style="--ic:${color}">${icon(name)}</span>`;
// 1 / 2 / 3 medal badge (gold, silver, bronze), plain number after
export const rankBadge = (i) => `<span class="rkb r${i + 1}">${i + 1}</span>`;
export function icon(name, cls = 'ico') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name] || P.more}"/></svg>`;
}

// Page mount helper: set HTML now, attach delegated handlers once the node is in the DOM.
export function mount(el, html, handlers = {}, after) {
  el.innerHTML = html;
  el._bindTo = (root) => { bind(root, handlers); if (after) after(root); };
}

// A picture that can't load (old deleted file) → show the person's initials instead of a broken image
document.addEventListener('error', (e) => {
  const img = e.target; if (!(img instanceof HTMLImageElement) || !img.hasAttribute('data-fb')) return;
  const box = img.parentNode; const ini = (box && box.dataset && box.dataset.ini) || img.dataset.fb || '';
  img.replaceWith(document.createTextNode(ini));
}, true);

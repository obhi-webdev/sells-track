// New Year 2027 countdown — shows once a day when the software is opened (until 1 Jan), then a greeting on 1 Jan.
// Plus today's date for the top bar.
import { S } from './ui.js';

const NY = Date.parse('2027-01-01T00:00:00+06:00');
const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const DAYS = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
const MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const dhaka = () => new Date(Date.now() + 6 * 36e5);

export function todayLabel(short = false) {
  const d = dhaka();
  return short ? `${bn(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]}` : `${DAYS[d.getUTCDay()]}, ${bn(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${bn(d.getUTCFullYear())}`;
}

export function showNewYear(force = false) {
  const now = Date.now(); const day = dhaka().toISOString().slice(0, 10);
  const after = now >= NY;
  if (after && day !== '2027-01-01') return; // greeting only on the day itself
  const key = `mst.ny.${S.user ? S.user._id : ''}.${day}`;
  if (!force) { try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { return; } }
  if (document.getElementById('nyPop')) return;
  const el = document.createElement('div'); el.id = 'nyPop'; el.className = 'ny-wrap no-print';
  el.innerHTML = `<div class="ny-card" role="dialog" aria-label="নতুন বছর">
    <button class="ny-x" aria-label="বন্ধ">✕</button>
    <div class="ny-spark" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--a:${i * 20}deg;--d:${(i % 6) * 0.35}s"></i>`).join('')}</div>
    <small class="ny-k">${after ? 'শুভ নববর্ষ' : 'Coming soon'}</small>
    <h2>${after ? 'Happy New Year' : 'Happy New Year'} <span>2027</span></h2>
    ${after ? `<p class="ny-sub">নতুন বছর, নতুন টার্গেট — MOAS BD টিমের সবার জন্য শুভকামনা</p>` : `<div class="ny-cd"><div><b data-u="d">0</b><small>দিন</small></div><div><b data-u="h">0</b><small>ঘণ্টা</small></div><div><b data-u="m">0</b><small>মিনিট</small></div><div><b data-u="s">0</b><small>সেকেন্ড</small></div></div>
    <p class="ny-sub">২০২৭ আসতে আর বাকি — এই বছরের শেষ টার্গেটগুলো শেষ করে ফেলি</p>`}
    <button class="ny-go">${after ? 'শুরু করি' : 'ঠিক আছে'}</button></div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  const close = () => { el.classList.remove('on'); setTimeout(() => el.remove(), 300); clearInterval(t); };
  el.querySelector('.ny-x').onclick = close; el.querySelector('.ny-go').onclick = close;
  el.onclick = (e) => { if (e.target === el) close(); };
  const set = (u, v) => { const b = el.querySelector(`[data-u="${u}"]`); if (b) b.textContent = bn(String(v).padStart(2, '0')); };
  const tick = () => { const ms = Math.max(0, NY - Date.now()); set('d', Math.floor(ms / 864e5)); set('h', Math.floor(ms / 36e5) % 24); set('m', Math.floor(ms / 6e4) % 60); set('s', Math.floor(ms / 1e3) % 60); };
  tick(); const t = setInterval(tick, 1000);
}

import { S, get, post, put, esc, icon, mount, toast, errToast, withBusy, formData, isCeo, monthName, confirmBox } from '../ui.js';

const ACCENTS = ['#FF5C00', '#2563EB', '#16A34A', '#9333EA', '#DB2777', '#0891B2', '#CA8A04', '#0F172A'];

function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}

let mq;
export function applyPrefs(p = {}) {
  const de = document.documentElement;
  const theme = p.theme || 'auto';
  const dark = theme === 'dark' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  de.dataset.theme = dark ? 'dark' : 'light';
  if (!mq) { mq = window.matchMedia('(prefers-color-scheme: dark)'); mq.addEventListener('change', () => applyPrefs((S.user && S.user.prefs) || {})); }
  de.dataset.density = p.density || 'comfortable';
  de.dataset.font = p.font || 'md';
  de.dataset.sidebar = p.sidebar || 'full';
  const a = /^#[0-9a-fA-F]{6}$/.test(p.accent || '') ? p.accent : '#FF5C00';
  const L = lum(a);
  de.style.setProperty('--accent', a);
  de.style.setProperty('--on-accent', L > 0.45 ? '#111827' : '#ffffff');
  // Text-coloured accent must stay readable on the page background.
  let ink = a;
  if (!dark) { let i = 0; while (lum(ink) > 0.18 && i < 8) { ink = shade(ink, -0.12); i++; } } else { let i = 0; while (lum(ink) < 0.2 && i < 8) { ink = shade(ink, 0.15); i++; } }
  de.style.setProperty('--accent-ink', ink);
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = a;
}

export async function settingsPage(el) {
  const p = { theme: 'auto', accent: '#FF5C00', density: 'comfortable', font: 'md', sidebar: 'full', ...(S.user.prefs || {}) };
  const ceo = isCeo();
  const months = ceo ? await get('/api/months') : [];
  const recent = []; { const d = new Date(S.today + 'T00:00:00Z'); for (let i = 0; i < 12; i++) { recent.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() - 1); } }
  const st = S.settings; const c = st.company || {};
  const seg = (name, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${p[name] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const html = `<div class="page-head"><div><h1>সেটিংস</h1><p>${ceo ? 'আপনার চেহারা, ব্যবসার নিয়ম আর নিরাপত্তা' : 'আপনার টিম পোর্টাল যেমন চান তেমন সাজান — সেভ থাকবে যেকোনো ডিভাইসে'}</p></div></div>
  <div class="grid g2">
    <div class="card stack"><h2>${icon('layout', 'ico')} চেহারা</h2>
      <div><div class="small muted" style="margin-bottom:6px">থিম</div>${seg('theme', [['light', '☀️ লাইট'], ['dark', '🌙 ডার্ক'], ['auto', 'অটো']])}</div>
      <div><div class="small muted" style="margin-bottom:6px">রং</div><div class="swatches">${ACCENTS.map((a) => `<button type="button" class="swatch ${p.accent.toLowerCase() === a.toLowerCase() ? 'on' : ''}" data-accent="${a}" style="background:${a}" aria-label="${a}"></button>`).join('')}
        <label class="swatch" style="display:grid;place-items:center;border:1px dashed var(--border);overflow:hidden" title="যেকোনো রং"><input type="color" id="customAccent" value="${p.accent}" style="opacity:0;position:absolute;width:34px;height:34px">${icon('plus')}</label></div></div>
      <div><div class="small muted" style="margin-bottom:6px">ঘনত্ব</div>${seg('density', [['comfortable', 'আরামদায়ক'], ['compact', 'কমপ্যাক্ট']])}</div>
      <div><div class="small muted" style="margin-bottom:6px">লেখার সাইজ</div>${seg('font', [['sm', 'ছোট'], ['md', 'মাঝারি'], ['lg', 'বড়']])}</div>
      <div class="hide-m"><div class="small muted" style="margin-bottom:6px">সাইডবার</div>${seg('sidebar', [['full', 'পুরো'], ['mini', 'ছোট (শুধু আইকন)']])}</div>
      <div class="row"><button class="btn primary" data-act="savePrefs">${icon('check')} সেভ করুন</button><button class="btn" data-act="resetPrefs">ডিফল্টে ফিরুন</button></div>
      <p class="small muted">ড্যাশবোর্ডের কার্ড সাজাতে ড্যাশবোর্ডে "সাজান" বাটনে চাপুন।</p>
    </div>
    <div class="card"><h2>${icon('key', 'ico')} পাসওয়ার্ড বদল</h2>${S.user.role === 'team' ? '<p class="small muted">এই লগইন পুরো টিম শেয়ার করে — বদলালে টিমের সবাইকে জানিয়ে দিন।</p>' : ''}
      <form id="pw" class="stack" style="margin-top:10px"><label class="field">বর্তমান পাসওয়ার্ড<input type="password" name="current" autocomplete="current-password" required></label>
      <label class="field">নতুন পাসওয়ার্ড (৮+ অক্ষর)<input type="password" name="next" autocomplete="new-password" minlength="8" required></label><button class="btn primary">পাসওয়ার্ড বদলান</button></form></div>
    ${ceo ? `
    <div class="card"><h2>${icon('dollar', 'ico')} ব্যবসার নিয়ম</h2>
      <form id="biz" class="form-grid" style="margin-top:10px">
        <label class="field">ক্লায়েন্ট ডলার রেট (৳/$) <span class="hint">সব টিমের জন্য ফিক্সড</span><input name="clientRate" type="number" step="0.01" value="${st.clientRate}"></label><div></div>
        <label class="field">Low ব্যান্ড — এর নিচে (%)<input name="low" type="number" step="0.1" value="${st.bands.low}"></label>
        <label class="field">Excellent ব্যান্ড — এর উপরে (%)<input name="high" type="number" step="0.1" value="${st.bands.high}"></label>
        <label class="field full">পেমেন্ট মাধ্যম (প্রতি লাইনে একটা)<textarea name="paymentMethods" rows="6">${esc((st.paymentMethods || []).join('\n'))}</textarea></label>
      </form><button class="btn primary" data-act="saveBiz" style="margin-top:12px">সেভ</button></div>
    <div class="card"><h2>${icon('store', 'ico')} ইনভয়েসের তথ্য</h2>
      <form id="co" class="form-grid" style="margin-top:10px">${[['name', 'নাম'], ['tagline', 'ট্যাগলাইন'], ['address', 'ঠিকানা'], ['phone', 'ফোন'], ['email', 'ইমেইল'], ['site', 'ওয়েবসাইট']].map(([k, l]) => `<label class="field">${l}<input name="${k}" value="${esc(c[k] || '')}"></label>`).join('')}</form>
      <button class="btn primary" data-act="saveCo" style="margin-top:12px">সেভ</button></div>
    <div class="card"><h2>${icon('lock', 'ico')} মাস লক</h2><p class="small muted">লক করা মাসে টিম আর এন্ট্রি বদলাতে পারবে না। PDF রিপোর্ট নেওয়ার আগে লক করুন।</p>
      ${recent.map((m) => { const closed = (months.find((x) => x._id === m) || {}).closed; return `<div class="list-item"><div class="grow">${monthName(m)}</div>${closed ? '<span class="chip">লক</span>' : ''}<button class="btn sm" data-act="${closed ? 'open' : 'close'}" data-m="${m}">${icon(closed ? 'unlock' : 'lock')} ${closed ? 'আনলক' : 'লক করুন'}</button></div>`; }).join('')}</div>
    <div class="card"><h2>${icon('download', 'ico')} ব্যাকআপ</h2><p class="small muted">পুরো ডেটাবেস একটা ফাইলে ডাউনলোড করুন। সপ্তাহে একবার রাখা ভালো।</p><a class="btn" href="/api/backup">${icon('download')} ব্যাকআপ ডাউনলোড</a></div>` : ''}
  </div>`;
  const cur = { ...p };
  mount(el, html, {
    savePrefs: async (b) => withBusy(b, async () => { const r = await put('/api/me/prefs', { ...S.user.prefs, ...cur }); S.user.prefs = r.user.prefs; applyPrefs(S.user.prefs); toast('সেভ হয়েছে', 'ok'); }),
    resetPrefs: async () => { const r = await put('/api/me/prefs', { theme: 'auto', accent: '#FF5C00', density: 'comfortable', font: 'md', sidebar: 'full', cards: [] }); S.user.prefs = r.user.prefs; applyPrefs(S.user.prefs); window.dispatchEvent(new Event('mst:refresh')); },
    saveBiz: async (b) => withBusy(b, async () => {
      try {
        const d = formData(document.getElementById('biz'));
        await put('/api/settings', { clientRate: d.clientRate, bands: { low: d.low, high: d.high }, paymentMethods: d.paymentMethods.split('\n').map((x) => x.trim()).filter(Boolean) });
        Object.assign(S.settings, { clientRate: Number(d.clientRate), bands: { low: Number(d.low), high: Number(d.high) }, paymentMethods: d.paymentMethods.split('\n').map((x) => x.trim()).filter(Boolean) });
        toast('সেভ হয়েছে — নতুন সেলে নতুন রেট প্রযোজ্য হবে', 'ok');
      } catch (e) { errToast(e); }
    }),
    saveCo: async () => { const d = formData(document.getElementById('co')); await put('/api/settings', { company: d }); S.settings.company = { ...S.settings.company, ...d }; toast('সেভ হয়েছে', 'ok'); },
    close: async (b) => { if (await confirmBox(`${monthName(b.dataset.m)} লক করবেন?`)) { await post(`/api/months/${b.dataset.m}/close`); S.closedMonths.push(b.dataset.m); window.dispatchEvent(new Event('mst:refresh')); } },
    open: async (b) => { await post(`/api/months/${b.dataset.m}/open`); S.closedMonths = S.closedMonths.filter((x) => x !== b.dataset.m); window.dispatchEvent(new Event('mst:refresh')); },
  }, (root) => {
    root.querySelectorAll('[data-seg] button').forEach((bt) => bt.addEventListener('click', () => {
      const g = bt.closest('[data-seg]'); g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === bt));
      cur[g.dataset.seg] = bt.dataset.v; applyPrefs(cur);
    }));
    const pick = (a) => { cur.accent = a; root.querySelectorAll('[data-accent]').forEach((s) => s.classList.toggle('on', s.dataset.accent === a)); applyPrefs(cur); };
    root.querySelectorAll('[data-accent]').forEach((s) => s.addEventListener('click', () => pick(s.dataset.accent)));
    root.querySelector('#customAccent').addEventListener('input', (e) => pick(e.target.value));
    root.querySelector('#pw').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await put('/api/me/password', formData(e.target)); e.target.reset(); toast('পাসওয়ার্ড বদলানো হয়েছে', 'ok'); } catch (err) { errToast(err); }
    });
  });
}

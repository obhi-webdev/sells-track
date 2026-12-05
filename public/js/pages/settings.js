import { S, get, post, put, esc, icon, mount, toast, errToast, withBusy, formData, isCeo, monthName, confirmBox } from '../ui.js';
import { setLang, getLang } from '../i18n.js';

export const PRESETS = [
  { id: 'moas', name: 'MOAS Sunset', a: '#FF5C00', b: '#EF4444' },
  { id: 'ocean', name: 'Ocean', a: '#0EA5E9', b: '#2563EB' },
  { id: 'royal', name: 'Royal', a: '#7C3AED', b: '#DB2777' },
  { id: 'emerald', name: 'Emerald', a: '#10B981', b: '#0D9488' },
  { id: 'gold', name: 'Golden Hour', a: '#F59E0B', b: '#EA580C' },
  { id: 'berry', name: 'Berry', a: '#E11D48', b: '#9333EA' },
  { id: 'aurora', name: 'Aurora', a: '#06B6D4', b: '#8B5CF6' },
  { id: 'midnight', name: 'Midnight', a: '#475569', b: '#0F172A' },
];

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
  de.dataset.sidebar = 'full';
  de.dataset.bg = p.bg || 'soft';
  const a = /^#[0-9a-fA-F]{6}$/.test(p.accent || '') ? p.accent : '#FF5C00';
  const a2 = /^#[0-9a-fA-F]{6}$/.test(p.accent2 || '') ? p.accent2 : shade(a, -0.25);
  de.style.setProperty('--accent2', a2);
  de.style.setProperty('--accent-grad', p.grad === false ? a : `linear-gradient(135deg, ${a} 0%, ${a2} 100%)`);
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
  const p = { theme: 'auto', accent: '#FF5C00', accent2: '#EF4444', grad: true, bg: 'soft', density: 'comfortable', font: 'md', preset: 'moas', ...(S.user.prefs || {}) };
  p.grad = p.grad === false ? '0' : '1';
  const ceo = isCeo();
  const months = ceo ? await get('/api/months') : [];
  const recent = []; { const d = new Date(S.today + 'T00:00:00Z'); for (let i = 0; i < 12; i++) { recent.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() - 1); } }
  const st = S.settings; const c = st.company || {};
  const seg = (name, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${p[name] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const html = `<div class="page-head"><div><h1>সেটিংস</h1><p>${ceo ? 'আপনার চেহারা, ব্যবসার নিয়ম আর নিরাপত্তা' : 'আপনার টিম পোর্টাল যেমন চান তেমন সাজান — সেভ থাকবে যেকোনো ডিভাইসে'}</p></div></div>
  <div class="grid g2">
    <div class="card stack span2 appearance"><div class="row between"><h2>${icon('layout', 'ico')} চেহারা ও ভাষা</h2><span class="small muted">পরিবর্তন সাথে সাথে দেখা যায় — পছন্দ হলে সেভ করুন</span></div>
      <div class="grid g2">
        <div class="stack">
          <div><div class="small muted lbl">ভাষা</div><div class="seg" data-lang>${[['bn', 'বাংলা'], ['en', 'English']].map(([v, l]) => `<button type="button" data-v="${v}" class="${getLang() === v ? 'on' : ''}" data-noi18n>${l}</button>`).join('')}</div></div>
          <div><div class="small muted lbl">মোড</div>${seg('theme', [['light', '☀️ লাইট'], ['dark', '🌙 ডার্ক'], ['auto', 'অটো']])}</div>
          <div><div class="small muted lbl">ব্যাকগ্রাউন্ড</div>${seg('bg', [['plain', 'সাধারণ'], ['soft', 'হালকা গ্রেডিয়েন্ট'], ['mesh', 'রঙিন মেশ']])}</div>
          <div><div class="small muted lbl">বাটন ও কার্ড</div>${seg('grad', [['1', 'গ্রেডিয়েন্ট'], ['0', 'এক রং']])}</div>
          <div><div class="small muted lbl">ঘনত্ব</div>${seg('density', [['comfortable', 'আরামদায়ক'], ['compact', 'কমপ্যাক্ট']])}</div>
          <div><div class="small muted lbl">লেখার সাইজ</div>${seg('font', [['sm', 'ছোট'], ['md', 'মাঝারি'], ['lg', 'বড়']])}</div>
        </div>
        <div class="stack">
          <div><div class="small muted lbl">থিম</div><div class="presets">${PRESETS.map((t) => `<button type="button" class="preset ${p.preset === t.id || (!p.preset && t.id === 'moas') ? 'on' : ''}" data-preset="${t.id}"><span class="pv" style="background:linear-gradient(135deg,${t.a},${t.b})"></span><span data-noi18n>${t.name}</span></button>`).join('')}</div></div>
          <div><div class="small muted lbl">নিজের রং বানান</div><div class="row"><label class="row small">রং ১ <input type="color" id="c1" value="${p.accent}"></label><label class="row small">রং ২ <input type="color" id="c2" value="${p.accent2 || '#EF4444'}"></label><span class="pv big" id="pvCustom" style="background:linear-gradient(135deg,${p.accent},${p.accent2 || '#EF4444'})"></span></div></div>
          <div class="preview-card"><div class="kpi accent card"><div class="label">প্রিভিউ</div><div class="value">৳1,25,000</div><div class="foot">এভাবে দেখাবে</div></div><button type="button" class="btn primary">${icon('plus')} নতুন সেল</button></div>
        </div>
      </div>
      <div class="row"><button class="btn primary" data-act="savePrefs">${icon('check')} সেভ করুন</button><button class="btn" data-act="resetPrefs">ডিফল্টে ফিরুন</button></div>
      <p class="small muted">ড্যাশবোর্ডের কার্ড সাজাতে ড্যাশবোর্ডে "সাজান" বাটনে চাপুন। প্রত্যেকের পছন্দ তার নিজের লগইনে সেভ থাকে।</p>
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
      <label class="field full" style="margin-top:12px">ইনভয়েসের শর্তাবলি <span class="hint">প্রতি লাইনে একটা শর্ত · **লেখা** দিলে বোল্ড হবে</span><textarea id="invTerms" rows="9">${esc(st.invoiceTerms || '')}</textarea></label>
      <button class="btn primary" data-act="saveCo" style="margin-top:12px">সেভ</button></div>
    <div class="card"><h2>${icon('lock', 'ico')} মাস লক</h2><p class="small muted">লক করা মাসে টিম আর এন্ট্রি বদলাতে পারবে না। PDF রিপোর্ট নেওয়ার আগে লক করুন।</p>
      ${recent.map((m) => { const closed = (months.find((x) => x._id === m) || {}).closed; return `<div class="list-item"><div class="grow">${monthName(m)}</div>${closed ? '<span class="chip">লক</span>' : ''}<button class="btn sm" data-act="${closed ? 'open' : 'close'}" data-m="${m}">${icon(closed ? 'unlock' : 'lock')} ${closed ? 'আনলক' : 'লক করুন'}</button></div>`; }).join('')}</div>
    <div class="card"><h2>${icon('download', 'ico')} ব্যাকআপ</h2><p class="small muted">পুরো ডেটাবেস একটা ফাইলে ডাউনলোড করুন। সপ্তাহে একবার রাখা ভালো।</p><a class="btn" href="/api/backup">${icon('download')} ব্যাকআপ ডাউনলোড</a></div>` : ''}
  </div>`;
  const cur = { ...p };
  mount(el, html, {
    savePrefs: async (b) => withBusy(b, async () => { const r = await put('/api/me/prefs', { ...S.user.prefs, ...cur, grad: cur.grad !== '0', lang: getLang() }); S.user.prefs = r.user.prefs; applyPrefs(S.user.prefs); toast('সেভ হয়েছে', 'ok'); }),
    resetPrefs: async () => { const r = await put('/api/me/prefs', { theme: 'auto', accent: '#FF5C00', accent2: '#EF4444', grad: true, bg: 'soft', preset: 'moas', density: 'comfortable', font: 'md', cards: [], lang: getLang() }); S.user.prefs = r.user.prefs; applyPrefs(S.user.prefs); window.dispatchEvent(new Event('mst:refresh')); },
    saveBiz: async (b) => withBusy(b, async () => {
      try {
        const d = formData(document.getElementById('biz'));
        await put('/api/settings', { clientRate: d.clientRate, bands: { low: d.low, high: d.high }, paymentMethods: d.paymentMethods.split('\n').map((x) => x.trim()).filter(Boolean) });
        Object.assign(S.settings, { clientRate: Number(d.clientRate), bands: { low: Number(d.low), high: Number(d.high) }, paymentMethods: d.paymentMethods.split('\n').map((x) => x.trim()).filter(Boolean) });
        toast('সেভ হয়েছে — নতুন সেলে নতুন রেট প্রযোজ্য হবে', 'ok');
      } catch (e) { errToast(e); }
    }),
    saveCo: async () => { const d = formData(document.getElementById('co')); const invoiceTerms = document.getElementById('invTerms').value; await put('/api/settings', { company: d, invoiceTerms }); S.settings.company = { ...S.settings.company, ...d }; S.settings.invoiceTerms = invoiceTerms; toast('সেভ হয়েছে', 'ok'); },
    close: async (b) => { if (await confirmBox(`${monthName(b.dataset.m)} লক করবেন?`)) { await post(`/api/months/${b.dataset.m}/close`); S.closedMonths.push(b.dataset.m); window.dispatchEvent(new Event('mst:refresh')); } },
    open: async (b) => { await post(`/api/months/${b.dataset.m}/open`); S.closedMonths = S.closedMonths.filter((x) => x !== b.dataset.m); window.dispatchEvent(new Event('mst:refresh')); },
  }, (root) => {
    root.querySelectorAll('[data-seg] button').forEach((bt) => bt.addEventListener('click', () => {
      const g = bt.closest('[data-seg]'); g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === bt));
      cur[g.dataset.seg] = bt.dataset.v; applyPrefs({ ...cur, grad: cur.grad !== '0' });
    }));
    root.querySelectorAll('[data-lang] button').forEach((bt) => bt.addEventListener('click', () => {
      root.querySelectorAll('[data-lang] button').forEach((x) => x.classList.toggle('on', x === bt));
      setLang(bt.dataset.v);
      put('/api/me/prefs', { ...S.user.prefs, lang: bt.dataset.v }).then((r) => { S.user.prefs = r.user.prefs; }).catch(() => {});
    }));
    const live = () => { applyPrefs({ ...cur, grad: cur.grad !== '0' }); const pv = root.querySelector('#pvCustom'); pv.style.background = `linear-gradient(135deg,${cur.accent},${cur.accent2})`; };
    root.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const t = PRESETS.find((x) => x.id === b.dataset.preset);
      Object.assign(cur, { accent: t.a, accent2: t.b, preset: t.id });
      root.querySelector('#c1').value = t.a; root.querySelector('#c2').value = t.b;
      root.querySelectorAll('[data-preset]').forEach((x) => x.classList.toggle('on', x === b)); live();
    }));
    root.querySelector('#c1').addEventListener('input', (e) => { cur.accent = e.target.value; cur.preset = 'custom'; root.querySelectorAll('[data-preset]').forEach((x) => x.classList.remove('on')); live(); });
    root.querySelector('#c2').addEventListener('input', (e) => { cur.accent2 = e.target.value; cur.preset = 'custom'; root.querySelectorAll('[data-preset]').forEach((x) => x.classList.remove('on')); live(); });
    root.querySelector('#pw').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await put('/api/me/password', formData(e.target)); e.target.reset(); toast('পাসওয়ার্ড বদলানো হয়েছে', 'ok'); } catch (err) { errToast(err); }
    });
  });
}

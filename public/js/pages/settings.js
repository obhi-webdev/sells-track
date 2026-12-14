import { uiMode } from '../look.js';
import { S, get, post, put, esc, icon, mount, toast, errToast, withBusy, formData, isCeo, monthName, confirmBox, uploadImage } from '../ui.js';
import { setLang, getLang } from '../i18n.js';

// Ready-made themes (Settings → Appearance). `mode` is the light/dark mode the theme switches to.
export const PRESETS = [
  { id: 'moas', name: 'MOAS কমলা', a: '#FF5C00', b: '#EF4444', mode: 'light', bg: '#F6F6F5', card: '#FFFFFF' },
  { id: 'graphite', name: 'গ্রাফাইট', a: '#FF6A1A', b: '#F59E0B', mode: 'dark', bg: '#121315', card: '#1F2024' },
  { id: 'ocean', name: 'ওশান', a: '#2F6BFF', b: '#0EA5E9', mode: 'light', bg: '#F2F5F9', card: '#FFFFFF' },
  { id: 'forest', name: 'ফরেস্ট', a: '#0F8A5F', b: '#10B981', mode: 'light', bg: '#F2F5F2', card: '#FFFFFF' },
  { id: 'rose', name: 'রোজ', a: '#E11D48', b: '#DB2777', mode: 'light', bg: '#FBF3F4', card: '#FFFFFF' },
];
const SWATCHES = ['#FF5C00', '#F59E0B', '#E11D48', '#0F8A5F', '#0891B2', '#2F6BFF', '#7C3AED', '#18191B'];
// Bangla + English fonts are chosen separately; English (and digits) are drawn first, Bangla falls back to the Bangla font.
export const BN_FONTS = [['noto', 'Noto Sans Bengali', 'পরিষ্কার, যুক্তাক্ষর ভাঙে না — সুপারিশ', "'Noto Sans Bengali'"], ['anek', 'Anek Bangla', 'আধুনিক, একটু চাপা — বেশি লেখা ধরে', "'Anek Bangla'"], ['baloo', 'Baloo Da 2', 'গোলগাল, নরম', "'Baloo Da 2'"], ['hind', 'Hind Siliguri', 'আগের ফন্ট — কিছু যুক্তাক্ষর ভেঙে দেখায়', "'Hind Siliguri'"]];
export const EN_FONTS = [['inter', 'Inter', 'Clean and clear — recommended', "'Inter'"], ['poppins', 'Poppins', 'Round and friendly', "'Poppins'"], ['manrope', 'Manrope', 'Modern and compact', "'Manrope'"], ['dmsans', 'DM Sans', 'Soft and simple', "'DM Sans'"]];
const GF = { noto: 'Noto+Sans+Bengali', anek: 'Anek+Bangla', baloo: 'Baloo+Da+2', hind: 'Hind+Siliguri', inter: 'Inter', poppins: 'Poppins', manrope: 'Manrope', dmsans: 'DM+Sans' };
function loadFont(id) {
  if (!GF[id] || document.getElementById('gf-' + id)) return;
  const l = document.createElement('link'); l.id = 'gf-' + id; l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${GF[id]}:wght@400;500;600;700&display=swap`;
  document.head.appendChild(l);
}
// What the CEO allows: one locked look for everyone, and whether employees may change colours / set a picture.
export function effectivePrefs(p = {}) {
  const look = (S.settings && S.settings.look) || {};
  if (!S.user || S.user.role === 'ceo') return p;
  let q = { ...p };
  if (look.lock && look.prefs) q = { ...q, ...look.prefs };
  else if (look.allowColor === false) { delete q.accent; delete q.accent2; delete q.preset; }
  if (look.allowBg === false) q.bgImage = '';
  return q;
}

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
  p = effectivePrefs(p);
  const de = document.documentElement;
  de.dataset.ui = uiMode(p);
  const bf = BN_FONTS.find((f) => f[0] === p.bnFont) || BN_FONTS[0]; const ef = EN_FONTS.find((f) => f[0] === p.enFont) || EN_FONTS[0];
  loadFont(bf[0]); loadFont(ef[0]);
  de.style.setProperty('--font', `${ef[3]}, ${bf[3]}, system-ui, -apple-system, 'Segoe UI', sans-serif`);
  de.dataset.chart = p.chart === 'bars' ? 'bars' : 'line';
  if (p.bgImage) { de.dataset.bgimg = '1'; de.style.setProperty('--bg-img', `url("${p.bgImage}")`); de.style.setProperty('--veil', `${Math.max(50, Math.min(95, Number(p.veil) || 85))}%`); } else { delete de.dataset.bgimg; de.style.removeProperty('--bg-img'); }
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
  const ceo = isCeo();
  const p = { theme: 'auto', accent: '#FF5C00', accent2: '#EF4444', grad: true, bg: 'soft', density: 'comfortable', font: 'md', preset: 'moas', bnFont: 'noto', enFont: 'inter', chart: 'line', bgImage: '', veil: 85, ...(S.user.prefs || {}) };
  p.ui = uiMode(p);
  p.card = { style: 'plain', c1: '#FF5C00', c2: '#EF4444', logo: '', image: '', veil: 45, text: '', ...(p.card || {}) };
  const look = (S.settings && S.settings.look) || {};
  const locked = !ceo && !!look.lock; const canColor = ceo || look.allowColor !== false; const canBg = ceo || look.allowBg !== false;
  p.grad = p.grad === false ? '0' : '1';
  const months = ceo ? await get('/api/months') : [];
  const recent = []; { const d = new Date(S.today + 'T00:00:00Z'); for (let i = 0; i < 12; i++) { recent.push(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() - 1); } }
  const st = S.settings; const c = st.company || {};
  const seg = (name, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button type="button" data-v="${v}" class="${p[name] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const html = `<div class="page-head"><div><h1>সেটিংস</h1><p>${ceo ? 'আপনার চেহারা, ব্যবসার নিয়ম আর নিরাপত্তা' : 'আপনার টিম পোর্টাল যেমন চান তেমন সাজান — সেভ থাকবে যেকোনো ডিভাইসে'}</p></div></div>
  <div class="grid g2">
    <div class="card span2 appearance">
      <div class="row between"><div><h2>${icon('layout', 'ico')} চেহারা ও ভাষা</h2><div class="small muted">পরিবর্তন সাথে সাথে দেখা যায় — পছন্দ হলে সেভ করুন</div></div>
        <div class="row"><button class="btn" data-act="resetPrefs">ডিফল্টে ফিরুন</button><button class="btn primary" data-act="savePrefs">${icon('check')} সেভ করুন</button></div></div>
      ${locked ? '<div class="ap-lockmsg" style="margin-top:12px">CEO সবার জন্য একই চেহারা ঠিক করে দিয়েছেন — আপনি ভাষা আর লেখার সাইজ বদলাতে পারবেন।</div>' : ''}
      <div class="ap" style="margin-top:14px">
        <div class="ap-col">
          ${locked ? '' : `<div class="ap-sec"><h3>ডিজাইন</h3><div class="ap-sub">যার যেটা পছন্দ — সেভ করলে সেটাই থাকবে। শুধু চেহারা বদলায়, কোনো হিসাব বা ডেটা না।</div>
            <div class="ap-grid c2">${[['classic', 'ক্লাসিক', 'নতুন পরিষ্কার চেহারা — কোম্পানি ও টিমের টার্গেট আলাদা কার্ডে', 'layout'], ['dynamic', 'ডাইনামিক', 'আগের চেহারা — বড় কমলা ইনকাম বক্স', 'spark']].map(([v, l, note, ic]) => `<button type="button" class="ap-opt ap-font ${p.ui === v ? 'on' : ''}" data-k="ui" data-v="${v}"><span class="rd"></span><span class="nm"><b>${l}</b><small>${note}</small></span>${icon(ic)}</button>`).join('')}</div></div>
          <div class="ap-sec"><h3>মোড</h3>
            <div class="ap-grid c3">${[['light', 'লাইট', 'sun'], ['dark', 'ডার্ক', 'moon'], ['auto', 'অটো', 'monitor']].map(([v, l, ic]) => `<button type="button" class="ap-opt ap-mode ${p.theme === v ? 'on' : ''}" data-k="theme" data-v="${v}">${icon(ic)}<span>${l}</span></button>`).join('')}</div></div>
          ${canColor ? `<div class="ap-sec"><h3>থিম</h3><div class="ap-sub">একটায় চাপ দিলেই পুরো সফটওয়্যারে বদলাবে</div>
            <div class="ap-grid c5">${PRESETS.map((t) => `<button type="button" class="ap-opt ap-theme ${p.preset === t.id ? 'on' : ''}" data-theme-id="${t.id}"><span class="tp" style="background:${t.bg}"><i style="background:${t.card};border-right:1px solid ${t.mode === 'dark' ? '#2E2F34' : '#ECECEA'}"></i><b><u style="background:${t.a}"></u><s style="background:${t.card}"></s></b></span><span data-noi18n>${t.name}</span></button>`).join('')}</div>
            <div class="ap-sw"><span class="small muted" style="margin-right:4px">নিজের রং</span>${SWATCHES.map((c) => `<button type="button" aria-label="রং" data-sw="${c}" class="${p.accent === c ? 'on' : ''}" style="background:${c}"></button>`).join('')}<label title="অন্য রং"><input type="color" id="apColor" value="${p.accent}">অন্য রং</label></div></div>` : ''}
          <div class="ap-sec"><h3>ফন্ট — বাংলা ও ইংরেজি</h3><div class="ap-sub">বাংলা আর ইংরেজি আলাদা করে বাছুন — দুটো মিলিয়ে দেখাবে</div>
            <div class="small muted lbl" style="margin-top:12px">বাংলা ফন্ট</div>
            <div class="ap-grid">${BN_FONTS.map(([v, n, note, fam]) => `<button type="button" class="ap-opt ap-font ${p.bnFont === v ? 'on' : ''}" data-k="bnFont" data-v="${v}"><span class="rd"></span><span class="nm"><b data-noi18n>${n}</b><small>${note}</small></span><span class="smp" data-noi18n style="font-family:${fam},sans-serif">ক্ষ্ম ন্ত্র স্ট্র · আজকের সেল</span></button>`).join('')}</div>
            <div class="small muted lbl" style="margin-top:14px">ইংরেজি ফন্ট (সংখ্যাও এই ফন্টে)</div>
            <div class="ap-grid c2">${EN_FONTS.map(([v, n, note, fam]) => `<button type="button" class="ap-opt ap-font ${p.enFont === v ? 'on' : ''}" data-k="enFont" data-v="${v}" data-noi18n><span class="rd"></span><span class="nm"><b>${n}</b><small>${note}</small></span><span class="smp" style="font-family:${fam},sans-serif">Sales ৳42,500</span></button>`).join('')}</div>
          </div>` }
          <div class="ap-sec"><div class="ap-grid c2" style="margin-top:0">
            <div><h3>লেখার সাইজ</h3><div class="ap-seg">${[['sm', 'ছোট'], ['md', 'মাঝারি'], ['lg', 'বড়']].map(([v, l]) => `<button type="button" class="${p.font === v ? 'on' : ''}" data-k="font" data-v="${v}">${l}</button>`).join('')}</div></div>
            <div><h3>ভাষা</h3><div class="ap-seg" data-lang>${[['bn', 'বাংলা'], ['en', 'English']].map(([v, l]) => `<button type="button" data-v="${v}" class="${getLang() === v ? 'on' : ''}" data-noi18n>${l}</button>`).join('')}</div></div>
          </div></div>
          ${locked ? '' : `<div class="ap-sec"><h3>চার্টের ধরন</h3><div class="ap-sub">ড্যাশবোর্ডের আয়ের চার্ট কেমন দেখাবে</div>
            <div class="ap-grid c2">${[['line', 'লাইন', '<path d="M4 40 C20 30 28 36 40 26 S64 30 76 16 S100 20 116 8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'], ['bars', 'বার', '<path d="M12 50V30M30 50V20M48 50V32M66 50V12M84 50V26M102 50V16" stroke="currentColor" stroke-width="9" stroke-linecap="round"/>']].map(([v, l, svg]) => `<button type="button" class="ap-opt ap-chart ${p.chart === v ? 'on' : ''}" data-k="chart" data-v="${v}" style="color:var(--accent)"><svg viewBox="0 0 120 54" aria-hidden="true">${svg}</svg><span style="color:var(--text)">${l}</span></button>`).join('')}</div></div>
          <details class="ap-sec ap-more"><summary>${icon('sliders', 'ico')} আরও অপশন</summary>
            <div class="ap-grid c3">
              <div><div class="small muted lbl">ব্যাকগ্রাউন্ড</div><div class="ap-seg">${[['plain', 'সাধারণ'], ['soft', 'হালকা'], ['mesh', 'রঙিন']].map(([v, l]) => `<button type="button" class="${p.bg === v ? 'on' : ''}" data-k="bg" data-v="${v}">${l}</button>`).join('')}</div></div>
              <div><div class="small muted lbl">বাটন ও কার্ড</div><div class="ap-seg">${[['1', 'গ্রেডিয়েন্ট'], ['0', 'এক রং']].map(([v, l]) => `<button type="button" class="${p.grad === v ? 'on' : ''}" data-k="grad" data-v="${v}">${l}</button>`).join('')}</div></div>
              <div><div class="small muted lbl">ঘনত্ব</div><div class="ap-seg">${[['comfortable', 'আরামদায়ক'], ['compact', 'কমপ্যাক্ট']].map(([v, l]) => `<button type="button" class="${p.density === v ? 'on' : ''}" data-k="density" data-v="${v}">${l}</button>`).join('')}</div></div>
            </div></details>`}
        </div>
        <div class="ap-col">
          ${canBg && !locked ? `<div class="ap-sec"><h3>ব্যাকগ্রাউন্ড ছবি</h3>
            <label class="ap-up ${p.bgImage ? 'has' : ''}" id="apUp" style="${p.bgImage ? `background-image:url('${esc(p.bgImage)}')` : ''}"><input type="file" accept="image/*" hidden id="apFile">${icon('image')}<b>${p.bgImage ? 'ছবি বদলাতে চাপুন' : 'ছবি আপলোড করুন'}</b><span>ড্যাশবোর্ডের পেছনে হালকা করে বসবে</span></label>
            <div class="row between small" style="margin-top:12px"><span>ছবির উপর পর্দা</span><b id="apVeilN">${p.veil}%</b></div>
            <input type="range" class="ap-range" id="apVeil" min="50" max="95" step="5" value="${p.veil}">
            ${p.bgImage ? '<button class="btn sm" data-act="bgRemove" style="margin-top:8px">ছবি সরান</button>' : ''}</div>` : ''}
          <div class="ap-sec" id="cardSec"><h3>ইনকাম কার্ড সাজান</h3><div class="ap-sub">ক্লাসিক ড্যাশবোর্ডের "আজকের ইনকাম" বক্স — রং, ছবি, লোগো, নিজের লেখা</div>
            <div class="ap-seg" style="margin-top:12px">${[['plain', 'সাদা'], ['accent', 'থিমের রং'], ['custom', 'নিজের রং'], ['image', 'ছবি']].map(([v, l]) => `<button type="button" class="${p.card.style === v ? 'on' : ''}" data-ck="${v}">${l}</button>`).join('')}</div>
            <div class="ckp" id="ckPrev"></div>
            <div class="ck-row" data-ckshow="custom"><label>রং ১ <input type="color" id="ckC1" value="${p.card.c1}"></label><label>রং ২ <input type="color" id="ckC2" value="${p.card.c2}"></label></div>
            <div class="ck-row" data-ckshow="image"><label class="btn sm"><input type="file" accept="image/*" hidden id="ckImg">${icon('image')} ব্যাকগ্রাউন্ড ছবি</label><span class="small muted" style="flex:1">উপরে কালো পর্দা</span><input type="range" class="ap-range" id="ckVeil" min="0" max="85" step="5" value="${p.card.veil}" style="width:110px"></div>
            <div class="ck-row"><label class="btn sm"><input type="file" accept="image/*" hidden id="ckLogo">${icon('upload')} লোগো দিন</label><button type="button" class="btn sm ghost" id="ckLogoX" ${p.card.logo ? '' : 'hidden'}>লোগো সরান</button></div>
            <input type="text" id="ckText" maxlength="60" placeholder="নিজের লেখা (যেমন: MOAS BD — একসাথে এগিয়ে যাই)" value="${esc(p.card.text)}" style="margin-top:10px">
          </div>
          <div class="ap-sec"><h3>লাইভ প্রিভিউ</h3>
            <div class="ap-pv"><div class="small muted">আজকের সেল · Today's sales</div><div class="v">৳42,500</div><div class="small muted">ক্লায়েন্ট: Rakib Fashion — প্রিমিয়াম প্যাকেজ</div><div class="bar"><i></i></div>
              <div class="row" style="margin-top:12px"><button type="button" class="btn primary sm" style="flex:1">${icon('plus')} নতুন সেল</button><button type="button" class="btn sm">রিপোর্ট</button></div></div></div>
          ${ceo ? `<div class="ap-sec" id="lookCard"><h3>সবার চেহারা — CEO কন্ট্রোল</h3><div class="ap-sub">এমপ্লয়িরা কী বদলাতে পারবে</div>
            <label class="ap-tg"><span>আমার এই চেহারা সবার জন্য লক করুন</span><input type="checkbox" id="lkLock" ${look.lock ? 'checked' : ''}></label>
            <label class="ap-tg"><span>এমপ্লয়িরা রং বদলাতে পারবে</span><input type="checkbox" id="lkColor" ${look.allowColor !== false ? 'checked' : ''}></label>
            <label class="ap-tg"><span>এমপ্লয়িরা ব্যাকগ্রাউন্ড ছবি দিতে পারবে</span><input type="checkbox" id="lkBg" ${look.allowBg !== false ? 'checked' : ''}></label>
            <button class="btn primary sm" data-act="saveLook" style="margin-top:10px">সবার জন্য সেভ</button></div>` : ''}
        </div>
      </div>
    </div>
    <div class="card"><h2>${icon('key', 'ico')} পাসওয়ার্ড বদল</h2>${S.user.role === 'team' ? '<p class="small muted">এই লগইন পুরো টিম শেয়ার করে — বদলালে টিমের সবাইকে জানিয়ে দিন।</p>' : ''}
      <form id="pw" class="stack" style="margin-top:10px"><label class="field">বর্তমান পাসওয়ার্ড<input type="password" name="current" autocomplete="current-password" required></label>
      <label class="field">নতুন পাসওয়ার্ড (৪+ অক্ষর)<input type="password" name="next" autocomplete="new-password" minlength="4" required></label><button class="btn primary">পাসওয়ার্ড বদলান</button></form></div>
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
    ${ceo ? `<div class="card span2" id="ntCard"><h2>${icon('send', 'ico')} টিমকে SMS নোটিফিকেশন</h2><div class="small muted">লোড হচ্ছে…</div></div>` : ''}
    ${ceo ? `<div class="card span2" id="dsCard"><h2>${icon('clock', 'ico')} প্রতিদিনের সারাংশ SMS</h2><div class="small muted">লোড হচ্ছে…</div></div>` : ''}
    ${ceo ? `<div class="card span2" id="aiCard"><h2>${icon('spark', 'ico')} AI (Gemini)</h2><div class="small muted">লোড হচ্ছে…</div></div>` : ''}
    <div class="card span2" id="smsCard"><h2>${icon('send', 'ico')} SMS</h2><div class="small muted">লোড হচ্ছে…</div></div>
    <div class="card"><h2>${icon('lock', 'ico')} মাস লক</h2><p class="small muted">লক করা মাসে টিম আর এন্ট্রি বদলাতে পারবে না। PDF রিপোর্ট নেওয়ার আগে লক করুন।</p>
      ${recent.map((m) => { const closed = (months.find((x) => x._id === m) || {}).closed; return `<div class="list-item"><div class="grow">${monthName(m)}</div>${closed ? '<span class="chip">লক</span>' : ''}<button class="btn sm" data-act="${closed ? 'open' : 'close'}" data-m="${m}">${icon(closed ? 'unlock' : 'lock')} ${closed ? 'আনলক' : 'লক করুন'}</button></div>`; }).join('')}</div>
    <div class="card span2" id="bkCard"><h2>${icon('shield', 'ico')} ব্যাকআপ — Google Drive</h2><div class="small muted">লোড হচ্ছে…</div></div>` : ''}
  </div>`;
  const cur = { ...p };
  mount(el, html, {
    savePrefs: async (b) => withBusy(b, async () => { const r = await put('/api/me/prefs', { ...S.user.prefs, ...cur, grad: cur.grad !== '0', lang: getLang() }); S.user.prefs = r.user.prefs; applyPrefs(S.user.prefs); toast('সেভ হয়েছে', 'ok'); }),
    resetPrefs: async () => { const r = await put('/api/me/prefs', { theme: 'auto', accent: '#FF5C00', accent2: '#EF4444', grad: true, bg: 'soft', preset: 'moas', density: 'comfortable', font: 'md', bnFont: 'noto', enFont: 'inter', chart: 'line', bgImage: '', veil: 85, cards: [], lang: getLang() }); S.user.prefs = r.user.prefs; applyPrefs(S.user.prefs); window.dispatchEvent(new Event('mst:refresh')); },
    bgRemove: (b) => { cur.bgImage = ''; applyPrefs({ ...cur, grad: cur.grad !== '0' }); const up = b.closest('.appearance').querySelector('#apUp'); b.remove(); if (up) { up.classList.remove('has'); up.style.backgroundImage = ''; up.querySelector('b').textContent = 'ছবি আপলোড করুন'; } toast('ছবি সরানো হয়েছে — সেভ করুন', 'ok'); },
    saveLook: async (b) => withBusy(b, async () => {
      const lc = b.closest('#lookCard'); const lookNew = { lock: lc.querySelector('#lkLock').checked, allowColor: lc.querySelector('#lkColor').checked, allowBg: lc.querySelector('#lkBg').checked, prefs: { ...cur, grad: cur.grad !== '0' } };
      try { await put('/api/settings', { look: lookNew }); S.settings.look = { ...lookNew, prefs: lookNew.lock ? lookNew.prefs : null }; toast(lookNew.lock ? 'সবার চেহারা লক হয়েছে — এমপ্লয়িরা আপনার এই চেহারা দেখবেন' : 'সেভ হয়েছে', 'ok', 5000); } catch (e) { errToast(e); }
    }),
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
    if (ceo) smsSettings(root.querySelector('#smsCard'));
    if (ceo) aiSettings(root.querySelector('#aiCard'));
    if (ceo) dailySmsSettings(root.querySelector('#dsCard'));
    if (ceo) notifySettings(root.querySelector('#ntCard'));
    if (ceo) backupSettings(root.querySelector('#bkCard'));
    const ap = root.querySelector('.appearance');
    const live = () => applyPrefs({ ...cur, grad: cur.grad !== '0' });
    const mark = (sel, el) => ap.querySelectorAll(sel).forEach((x) => x.classList.toggle('on', x === el));
    ap.querySelectorAll('[data-k]').forEach((bt) => bt.addEventListener('click', () => {
      cur[bt.dataset.k] = bt.dataset.v; mark(`[data-k="${bt.dataset.k}"]`, bt); live();
    }));
    ap.querySelectorAll('[data-theme-id]').forEach((bt) => bt.addEventListener('click', () => {
      const t = PRESETS.find((x) => x.id === bt.dataset.themeId);
      Object.assign(cur, { accent: t.a, accent2: t.b, preset: t.id, theme: t.mode });
      mark('[data-theme-id]', bt); mark('[data-k="theme"]', ap.querySelector(`[data-k="theme"][data-v="${t.mode}"]`)); mark('[data-sw]', null); live();
    }));
    const pickColor = (c) => { Object.assign(cur, { accent: c, accent2: shade(c, -0.25), preset: 'custom' }); mark('[data-theme-id]', null); mark('[data-sw]', ap.querySelector(`[data-sw="${c}"]`)); live(); };
    ap.querySelectorAll('[data-sw]').forEach((bt) => bt.addEventListener('click', () => pickColor(bt.dataset.sw)));
    const col = ap.querySelector('#apColor'); if (col) col.addEventListener('input', (e) => pickColor(e.target.value));
    ap.querySelectorAll('[data-lang] button').forEach((bt) => bt.addEventListener('click', () => {
      mark('[data-lang] button', bt);
      setLang(bt.dataset.v);
      put('/api/me/prefs', { ...S.user.prefs, lang: bt.dataset.v }).then((r) => { S.user.prefs = r.user.prefs; }).catch(() => {});
    }));
    const file = ap.querySelector('#apFile');
    if (file) file.addEventListener('change', async () => {
      const up = ap.querySelector('#apUp'); up.querySelector('b').textContent = 'আপলোড হচ্ছে…';
      try { cur.bgImage = await uploadImage(file.files[0], 1920); up.classList.add('has'); up.style.backgroundImage = `url('${cur.bgImage}')`; up.querySelector('b').textContent = 'ছবি বদলাতে চাপুন'; live(); toast('ছবি বসেছে — পছন্দ হলে সেভ করুন', 'ok'); } catch (e) { up.querySelector('b').textContent = 'ছবি আপলোড করুন'; errToast(e); }
    });
    const veil = ap.querySelector('#apVeil');
    if (veil) veil.addEventListener('input', () => { cur.veil = Number(veil.value); ap.querySelector('#apVeilN').textContent = `${veil.value}%`; live(); });
    // Income card designer
    const cs = ap.querySelector('#cardSec');
    if (cs) {
      cur.card = { ...p.card };
      const drawCard = () => {
        const c = cur.card; const v = (c.veil / 100).toFixed(2);
        const bg = c.style === 'accent' ? 'linear-gradient(150deg,var(--accent),color-mix(in srgb,var(--accent) 72%,#5A1200))' : c.style === 'custom' ? `linear-gradient(135deg,${c.c1},${c.c2})` : c.style === 'image' && c.image ? `linear-gradient(rgba(10,10,12,${v}),rgba(10,10,12,${v})),url('${c.image}') center/cover` : 'var(--surface)';
        const light = c.style !== 'plain';
        cs.querySelector('#ckPrev').innerHTML = `<div class="ckc ${light ? 'lt' : ''}" style="background:${bg}">${c.logo ? `<img src="${esc(c.logo)}" alt="">` : ''}<small>আজকের ইনকাম</small>${c.text ? `<b class="t">${esc(c.text)}</b>` : ''}<b class="v">৳43,261</b><div class="m"><span>ইনভয়েস<br><b>৳43,821</b></span><span>ভেরিফাইড<br><b>৳12,000</b></span><span>বাকি<br><b>৳0</b></span><span>প্রফিট<br><b>••••</b></span></div></div>`;
        cs.querySelectorAll('[data-ckshow]').forEach((r) => { r.hidden = r.dataset.ckshow !== c.style; });
        cs.querySelectorAll('[data-ck]').forEach((b) => b.classList.toggle('on', b.dataset.ck === c.style));
        cs.querySelector('#ckLogoX').hidden = !c.logo;
      };
      cs.querySelectorAll('[data-ck]').forEach((b) => b.addEventListener('click', () => { cur.card.style = b.dataset.ck; if (b.dataset.ck === 'image' && !cur.card.image) cs.querySelector('#ckImg').click(); drawCard(); }));
      cs.querySelector('#ckC1').addEventListener('input', (e) => { cur.card.c1 = e.target.value; drawCard(); });
      cs.querySelector('#ckC2').addEventListener('input', (e) => { cur.card.c2 = e.target.value; drawCard(); });
      cs.querySelector('#ckVeil').addEventListener('input', (e) => { cur.card.veil = Number(e.target.value); drawCard(); });
      cs.querySelector('#ckText').addEventListener('input', (e) => { cur.card.text = e.target.value; drawCard(); });
      const upl = (inp, key, max) => inp.addEventListener('change', async () => { if (!inp.files[0]) return; try { cur.card[key] = await uploadImage(inp.files[0], max, { alpha: key === 'logo' }); if (key === 'image') cur.card.style = 'image'; drawCard(); toast('বসেছে — পছন্দ হলে উপরের "সেভ করুন" চাপুন', 'ok'); } catch (e) { errToast(e); } inp.value = ''; });
      upl(cs.querySelector('#ckImg'), 'image', 1600); upl(cs.querySelector('#ckLogo'), 'logo', 400);
      cs.querySelector('#ckLogoX').addEventListener('click', () => { cur.card.logo = ''; drawCard(); });
      drawCard();
    }
    root.querySelector('#pw').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await put('/api/me/password', formData(e.target)); e.target.reset(); toast('পাসওয়ার্ড বদলানো হয়েছে', 'ok'); } catch (err) { errToast(err); }
    });
  });
}

// ---------- SMS gateway (CEO) ----------
const PLACEHOLDERS = [['{name}', 'ক্লায়েন্টের নাম'], ['{amount}', 'টাকা'], ['{method}', 'মাধ্যম'], ['{trx}', '(TrxID: …)'], ['{invoice}', 'ইনভয়েস নং'], ['{due}', 'বাকি'], ['{total}', 'মোট'], ['{date}', 'তারিখ']];
const smsParts = (t) => { const uni = /[^\x00-\x7F]/.test(t); const n = t.length; const one = uni ? 70 : 160; const multi = uni ? 67 : 153; return { n, uni, parts: n <= one ? 1 : Math.ceil(n / multi) }; };
// Gemini key: the CEO copies it from aistudio.google.com and pastes it here (stored on the server, never shown again).
async function aiSettings(box) {
  const c = await get('/api/ai-key').catch(() => ({}));
  box.innerHTML = `<h2>${icon('spark', 'ico')} AI (Gemini) — CEO AI, স্ক্রিনশট পড়া ও ভয়েস</h2>
    <p class="small muted">${c.set ? `✓ চালু আছে <b>${esc(c.masked)}</b>${c.source === 'env' ? ' (Render থেকে)' : ''}` : 'এখনো দেওয়া হয়নি — মোবাইলে ভয়েস আর স্ক্রিনশট ঠিকমতো পড়তে এটা লাগবে।'}</p>
    <ol class="small muted" style="margin:6px 0 12px 18px;padding:0"><li><a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> খুলুন (Google দিয়ে লগইন)</li><li>key-এর পাশে কপি আইকনে চাপুন (না থাকলে "Create API key")</li><li>নিচে পেস্ট করে সেভ দিন — ঠিক key কিনা নিজে যাচাই করে নেবে</li></ol>
    ${c.source === 'env' ? '' : `<div class="row"><input id="aiKey" type="password" autocomplete="off" placeholder="Gemini API key পেস্ট করুন" style="max-width:360px"><button class="btn primary" data-ai="save">সেভ</button>${c.set ? '<button class="btn" data-ai="del">মুছুন</button>' : ''}</div>`}`;
  box.onclick = (e) => {
    const b = e.target.closest('[data-ai]'); if (!b) return;
    withBusy(b, async () => {
      try {
        if (b.dataset.ai === 'del') { if (!(await confirmBox('AI key মুছে ফেলবেন?'))) return; await put('/api/ai-key', { key: '' }); }
        else { const k = box.querySelector('#aiKey').value.trim(); if (!k) return toast('key পেস্ট করুন', 'err'); await put('/api/ai-key', { key: k }); toast('AI চালু হয়েছে ✓', 'ok'); }
        aiSettings(box);
      } catch (err) { errToast(err); }
    });
  };
}
// ---------- team SMS notifications ----------
async function notifySettings(box) {
  if (!box) return;
  let c; try { c = await get('/api/notify'); } catch (e) { box.innerHTML = `<div class="small muted">${esc(e.message)}</div>`; return; }
  const teams = S.teams.filter((t) => t.active !== false && t.kind !== 'ceo');
  const missing = c.members.filter((m) => !m.phone).length;
  box.innerHTML = `<h2>${icon('send', 'ico')} টিমকে SMS নোটিফিকেশন</h2>
    <p class="small muted">টাস্ক বা নোট দিলে সেই টিমের সবার ফোনে ছোট একটা SMS যাবে, আর অফার চললে সকালে সবার ফোনে স্বাগতম SMS।${c.smsReady ? '' : ' <b style="color:var(--bad)">উপরের SMS এখনো চালু নেই — আগে ওটা চালু করুন।</b>'}</p>
    <div class="nt-sw">
      <label class="switch"><input type="checkbox" id="ntTask" ${c.taskSms ? 'checked' : ''}><span></span><b>টাস্ক / নোট দিলে SMS</b></label>
      <label class="switch"><input type="checkbox" id="ntOffer" ${c.offerSms ? 'checked' : ''}><span></span><b>অফারের স্বাগতম SMS</b></label>
      <label class="field" style="max-width:170px">স্বাগতম SMS-এর সময়<input id="ntTime" type="time" value="${esc(c.offerTime)}"></label>
    </div>
    <h3 class="nt-h">মেম্বারদের ফোন নাম্বার ${missing ? `<span class="chip warn">${missing}জনের নাম্বার নেই</span>` : '<span class="chip good">সবার আছে</span>'}</h3>
    <div class="nt-phones">${teams.map((t) => { const ms = c.members.filter((m) => m.teamId === t._id); return ms.length ? `<div class="nt-team"><b style="color:${t.color || 'inherit'}">${esc(t.name)}</b>${ms.map((m) => `<label><span>${esc(m.name)}</span><input data-mid="${m._id}" value="${esc(m.phone)}" inputmode="tel" placeholder="01XXXXXXXXX"></label>`).join('')}</div>` : ''; }).join('')}
      <div class="nt-team"><b>Accounts</b><label><span>Accounts</span><input id="ntAcc" value="${esc(c.accountsPhone || '')}" inputmode="tel" placeholder="01XXXXXXXXX"></label></div></div>
    <details class="small" style="margin-top:10px"><summary>SMS-এর লেখা বদলান</summary>
      <p class="muted" style="margin:6px 0">{title} = টাস্ক/অফারের নাম, {link} = সফটওয়্যারের ঠিকানা</p>
      <div class="form-grid">
        <label class="field full">টাস্ক<textarea id="ntT1" rows="2">${esc(c.taskTpl)}</textarea></label>
        <label class="field full">নোট<textarea id="ntT2" rows="2">${esc(c.noteTpl)}</textarea></label>
        <label class="field full">অফার<textarea id="ntT3" rows="2">${esc(c.offerTpl)}</textarea></label>
        <label class="field">সফটওয়্যারের ঠিকানা ({link})<input id="ntUrl" value="${esc(c.appUrl)}"></label>
      </div></details>
    <div class="row" style="margin-top:12px"><button class="btn primary" data-nt="save">সেভ করুন</button></div>`;
  box.onclick = (e) => {
    const b = e.target.closest('[data-nt]'); if (!b) return;
    withBusy(b, async () => {
      try {
        const v = (id) => box.querySelector(id).value;
        const r = await put('/api/notify', {
          taskSms: box.querySelector('#ntTask').checked, offerSms: box.querySelector('#ntOffer').checked, offerTime: v('#ntTime'), accountsPhone: v('#ntAcc'), appUrl: v('#ntUrl'),
          taskTpl: v('#ntT1'), noteTpl: v('#ntT2'), offerTpl: v('#ntT3'),
          phones: [...box.querySelectorAll('[data-mid]')].map((i) => ({ _id: i.dataset.mid, phone: i.value.trim() })),
        });
        toast(`সেভ হয়েছে${r.phonesUpdated ? ` · ${r.phonesUpdated}জনের নাম্বার আপডেট` : ''}`, 'ok'); notifySettings(box);
      } catch (err) { errToast(err); }
    });
  };
}
// ---------- Google Drive backup ----------
const gsCode = (url, key) => `// MOAS Sales Track → Google Drive অটো ব্যাকআপ
// প্রথমবার উপরে "setup" বেছে ▶ Run চাপুন — এরপর প্রতি ৩ দিন পর রাতে নিজে নিজে চলবে।
const BACKUP_URL = '${url}/api/backup/drive?key=${key}';
const FOLDER_NAME = 'MOAS Sales Track Backups';
const KEEP = 40; // সর্বশেষ কয়টা ব্যাকআপ রাখবে

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('backup').timeBased().everyDays(3).atHour(3).inTimezone('Asia/Dhaka').create();
  backup();
}

function backup() {
  UrlFetchApp.fetch(BACKUP_URL + '&ping=1', { muteHttpExceptions: true }); // ঘুমন্ত সার্ভার জাগানো
  var res = null;
  for (var i = 0; i < 6; i++) {
    try { res = UrlFetchApp.fetch(BACKUP_URL, { muteHttpExceptions: true }); if (res.getResponseCode() === 200) break; } catch (e) {}
    Utilities.sleep(20000);
  }
  if (!res || res.getResponseCode() !== 200) throw new Error('ব্যাকআপ নামানো যায়নি: ' + (res ? res.getResponseCode() + ' ' + res.getContentText().slice(0, 200) : 'no response'));
  var folders = DriveApp.getFoldersByName(FOLDER_NAME);
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(FOLDER_NAME);
  var name = 'moas-sales-backup-' + Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd_HH-mm') + '.json.gz';
  folder.createFile(res.getBlob().setName(name));
  var files = []; var it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(KEEP).forEach(function (f) { f.setTrashed(true); });
}
`;
async function backupSettings(box) {
  if (!box) return;
  let c; try { c = await get('/api/backup/status'); } catch (e) { box.innerHTML = `<div class="small muted">${esc(e.message)}</div>`; return; }
  const code = gsCode(location.origin, c.token);
  const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB');
  const last = c.lastAt ? new Date(Date.parse(c.lastAt) + 6 * 36e5).toISOString().replace('T', ' ').slice(0, 16) : '';
  const stale = c.lastAt && Date.now() - Date.parse(c.lastAt) > 4.5 * 864e5;
  box.innerHTML = `<h2>${icon('shield', 'ico')} ব্যাকআপ — Google Drive</h2>
    <div class="bk-status ${c.lastAt ? (stale ? 'warn' : 'ok') : ''}">${c.lastAt ? `${icon(stale ? 'alert' : 'checkCircle')} শেষ অটো ব্যাকআপ: <b>${last}</b> · ${kb(c.lastSize || 0)} · মোট ${c.count || 0} বার${stale ? ' — ৪ দিনের বেশি হয়ে গেছে, Google Script চেক করুন' : ''}` : `${icon('alert')} অটো ব্যাকআপ এখনো চালু হয়নি — নিচের ৪টা ধাপ একবার করলেই হবে`}</div>
    <ol class="bk-steps">
      <li><a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a> খুলুন — যে Google অ্যাকাউন্টের Drive-এ ব্যাকআপ রাখবেন সেটা দিয়ে লগইন। নতুন প্রজেক্ট খুলবে।</li>
      <li>সেখানে যা লেখা আছে সব মুছে নিচের কোডটা পেস্ট করুন <button class="btn sm" data-bk="copy">${icon('download')} কোড কপি</button> তারপর 💾 Save।</li>
      <li>উপরের ফাংশন লিস্ট থেকে <b>setup</b> বেছে <b>▶ Run</b> চাপুন। Google অনুমতি চাইবে → নিজের অ্যাকাউন্ট বাছাই → "Advanced" → "Go to … (unsafe)" → Allow। (এটা আপনার নিজের স্ক্রিপ্ট, তাই Google এভাবে জিজ্ঞেস করে।)</li>
      <li>১–২ মিনিট পর Drive-এ <b>MOAS Sales Track Backups</b> ফোল্ডারে প্রথম ব্যাকআপ দেখবেন, আর এই কার্ডে "শেষ অটো ব্যাকআপ" দেখাবে। এরপর প্রতি ৩ দিন পর রাত ৩টায় নিজে থেকে হবে, পুরোনো ৪০টার বেশি হলে নিজে মুছে যাবে।</li>
    </ol>
    <details class="small"><summary>কোডটা দেখুন</summary><pre class="bk-code">${esc(code)}</pre></details>
    <p class="small muted" style="margin-top:10px">ব্যাকআপে সব সেল, ক্লায়েন্ট, লিড, খরচ, স্যালারি, সেটিংস আর রসিদ/ফলো-আপের স্ক্রিনশট থাকে। ফাইলটা শুধু আপনার Drive-এ যায় — ফোল্ডারটা কারো সাথে শেয়ার করবেন না। কোডের key ফাঁস হয়েছে মনে হলে "key বদলান" চেপে নতুন কোড বসান।</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
      <a class="btn" href="/api/backup/full">${icon('download')} এখনই ব্যাকআপ ডাউনলোড</a>
      <label class="btn">${icon('upload')} ব্যাকআপ থেকে ফেরত আনুন<input type="file" accept=".gz,.json,application/gzip,application/json" id="bkFile" hidden></label>
      <button class="btn ghost" data-bk="rotate">key বদলান</button>
    </div>`;
  box.onclick = async (e) => {
    const b = e.target.closest('[data-bk]'); if (!b) return;
    if (b.dataset.bk === 'copy') { try { await navigator.clipboard.writeText(code); toast('কোড কপি হয়েছে — Apps Script-এ পেস্ট করুন', 'ok'); } catch { toast('কপি হয়নি — "কোডটা দেখুন" খুলে হাতে কপি করুন', 'err'); } }
    if (b.dataset.bk === 'rotate') { if (!(await confirmBox('নতুন key বানালে আগের Google Script আর কাজ করবে না — নতুন কোড কপি করে Script-এ আবার বসাতে হবে। বদলাবেন?'))) return; await post('/api/backup/rotate'); toast('key বদলানো হয়েছে — নতুন কোড কপি করে বসান', 'ok'); backupSettings(box); }
  };
  box.querySelector('#bkFile').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try {
      let text;
      if (/\.gz$/i.test(file.name) || file.type.includes('gzip')) {
        if (!window.DecompressionStream) throw new Error('এই ব্রাউজারে .gz খোলা যায় না — Chrome দিয়ে চেষ্টা করুন');
        text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
      } else text = await file.text();
      let bk = JSON.parse(text);
      const data = bk.data || bk; const blobs = bk.blobs || {};
      if (!Array.isArray(data.sales) || !Array.isArray(data.users)) throw new Error('এটা MOAS Sales Track-এর ব্যাকআপ ফাইল নয়');
      const when = bk.at ? new Date(Date.parse(bk.at) + 6 * 36e5).toISOString().replace('T', ' ').slice(0, 16) : 'অজানা সময়';
      if (!(await confirmBox(`<b>সতর্কতা:</b> এখনকার সব ডেটা মুছে ${when}-এর ব্যাকআপের ডেটা বসবে (${data.sales.length}টা সেল, ${(data.clients || []).length}টা ক্লায়েন্ট)। ব্যাকআপের পরে যা যোগ হয়েছে সব হারাবে। নিশ্চিত?`, 'হ্যাঁ, ফেরত আনুন'))) return;
      const password = prompt('নিশ্চিত করতে আপনার CEO পাসওয়ার্ড দিন'); if (!password) return;
      toast('ফেরত আনা হচ্ছে… পেজ বন্ধ করবেন না', '', 8000);
      await post('/api/backup/restore', { data, password });
      const ids = Object.keys(blobs); let batch = {}; let size = 0;
      for (const id of ids) {
        batch[id] = blobs[id]; size += (blobs[id].data || '').length;
        if (size > 3.5e6) { await post('/api/backup/restore-blobs', { blobs: batch, password }); batch = {}; size = 0; }
      }
      if (Object.keys(batch).length) await post('/api/backup/restore-blobs', { blobs: batch, password });
      toast('ডেটা ফেরত আনা হয়েছে ✓ — আবার লগইন করতে হতে পারে', 'ok', 6000);
      setTimeout(() => location.reload(), 1500);
    } catch (err) { errToast(err); }
  };
}
async function dailySmsSettings(box) {
  if (!box) return;
  let c; try { c = await get('/api/daily-sms'); } catch (e) { box.innerHTML = `<div class="small muted">${esc(e.message)}</div>`; return; }
  const cron = `${location.origin}/api/cron/daily-sms?key=${c.token}`;
  box.innerHTML = `<div class="row between"><h2>${icon('clock', 'ico')} প্রতিদিনের সারাংশ SMS</h2>
      <label class="switch"><input type="checkbox" id="dsOn" ${c.on ? 'checked' : ''}><span></span><b>${c.on ? 'চালু' : 'বন্ধ'}</b></label></div>
    <p class="small muted">প্রতিদিন রাতে আপনার ফোনে আজকের মোট সেল আর কোন টিম কত সেল করেছে — একটা SMS-এ চলে আসবে।${c.lastSent ? ` শেষ পাঠানো: <b>${esc(c.lastSent)}</b> ${c.lastOk ? '✓' : '(পাঠানো যায়নি)'}` : ''}</p>
    <div class="form-grid" style="margin-top:8px">
      <label class="field">ফোন নাম্বার <span class="hint">একাধিক হলে কমা দিন</span><input id="dsPh" value="${esc(c.phones || '')}" inputmode="tel" placeholder="01XXXXXXXXX"></label>
      <label class="field">কখন পাঠাবে (বাংলাদেশ সময়)<input id="dsTime" type="time" value="${esc(c.time || '23:58')}"></label>
      <label class="field full" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="dsMonth" ${c.month !== false ? 'checked' : ''} style="width:auto"> সাথে এই মাসের মোট সেলও দেখাবে</label>
    </div>
    <div class="ds-prev"><small class="muted">আজ পাঠালে যেমন দেখাবে:</small><pre>${esc(c.preview)}</pre></div>
    <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn primary" data-ds="save">সেভ করুন</button><button class="btn" data-ds="test">এখনই একটা টেস্ট SMS পাঠান</button></div>
    <details class="small muted" style="margin-top:10px"><summary>সার্ভার ঘুমিয়ে থাকলেও যেন SMS যায় (ঐচ্ছিক)</summary>
      <p style="margin:6px 0">Render-এর ফ্রি প্ল্যানে কেউ ব্যবহার না করলে সার্ভার ঘুমিয়ে যায়, তখন রাতের SMS মিস হতে পারে। নিশ্চিত হতে <a href="https://cron-job.org" target="_blank" rel="noopener">cron-job.org</a>-এ ফ্রি অ্যাকাউন্ট খুলে প্রতিদিন ${esc(c.time || '23:58')}-এ (Asia/Dhaka) এই লিংকটা কল করার জব দিন — একই দিনে দুবার যাবে না:</p>
      <div class="row" style="gap:6px"><input readonly value="${esc(cron)}" id="dsCron" style="font-size:.78rem"><button class="btn sm" data-ds="copy">কপি</button></div>
      <p style="margin:10px 0 6px">সবচেয়ে ভালো: নিচের লিংকটা প্রতি ১৫ মিনিটে একবার কল করার জব দিন — তাহলে সার্ভার সবসময় জেগে থাকবে, আর রাতের সারাংশ ও অফারের সকালের SMS দুটোই ঠিক সময়ে যাবে:</p>
      <div class="row" style="gap:6px"><input readonly value="${esc(location.origin + '/api/cron/tick?key=' + c.token)}" style="font-size:.78rem"><button class="btn sm" data-ds="copy2">কপি</button></div></details>`;
  box.onclick = (e) => {
    const b = e.target.closest('[data-ds]'); if (!b) return;
    if (b.dataset.ds === 'copy') { navigator.clipboard.writeText(cron).then(() => toast('লিংক কপি হয়েছে', 'ok')); return; }
    if (b.dataset.ds === 'copy2') { navigator.clipboard.writeText(location.origin + '/api/cron/tick?key=' + c.token).then(() => toast('লিংক কপি হয়েছে', 'ok')); return; }
    withBusy(b, async () => {
      try {
        const body = { on: box.querySelector('#dsOn').checked, phones: box.querySelector('#dsPh').value, time: box.querySelector('#dsTime').value, month: box.querySelector('#dsMonth').checked };
        if (b.dataset.ds === 'save') { await put('/api/daily-sms', body); toast(body.on ? `সেভ হয়েছে — প্রতিদিন ${body.time}-এ SMS যাবে` : 'সেভ হয়েছে (বন্ধ আছে)', 'ok'); dailySmsSettings(box); }
        if (b.dataset.ds === 'test') { await put('/api/daily-sms', body); const r = await post('/api/daily-sms/test'); toast(r.ok ? 'টেস্ট SMS পাঠানো হয়েছে ✓' : 'পাঠানো যায়নি: ' + (((r.results || [])[0] || {}).error || r.error || ''), r.ok ? 'ok' : 'err', 6000); }
      } catch (err) { errToast(err); }
    });
  };
  box.querySelector('#dsOn').onchange = (e) => { e.target.parentElement.querySelector('b').textContent = e.target.checked ? 'চালু' : 'বন্ধ'; };
}
async function smsSettings(box) {
  if (!box) return;
  let c;
  try { c = await get('/api/sms'); } catch (e) { box.innerHTML = `<h2>SMS</h2><div class="small muted">${esc(e.message)}</div>`; return; }
  const sample = (tpl) => tpl.replace(/\{name\}/g, 'Rahim').replace(/\{amount\}/g, '5,000').replace(/\{method\}/g, 'City Bank').replace(/\{trx\}/g, ' (TrxID: CB12345678)').replace(/\{trxid\}/g, 'CB12345678').replace(/\{invoice\}/g, 'MB-261206-A1B2').replace(/\{due\}/g, '0').replace(/\{total\}/g, '5,000').replace(/\{date\}/g, S.today).replace(/\{company\}/g, 'MOAS BD').replace(/\s+/g, ' ').trim();
  box.innerHTML = `<div class="row between"><h2>${icon('send', 'ico')} SMS</h2>
      <label class="switch"><input type="checkbox" id="smsOn" ${c.enabled ? 'checked' : ''}><span></span><b>${c.enabled ? 'চালু' : 'বন্ধ'}</b></label></div>
    <p class="small muted">পেমেন্ট কনফার্মেশন, ইনভয়েস আর ঈদ/অফারের SMS — সব আপনার মাস্কিং SMS দিয়ে যাবে। সব ইতিহাস আর ক্যাম্পেইন <a href="#/sms">SMS রুমে</a>।</p>
    <form id="smsF" class="form-grid" style="margin-top:8px">
      <label class="field">SMS কোম্পানি<select name="provider">${Object.entries(c.presets).map(([k, v]) => `<option value="${k}" ${c.provider === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
      <label class="field">নতুন ইনভয়েসের SMS<select name="invoiceMode">
        <option value="optional" ${c.invoiceMode !== 'always' ? 'selected' : ''}>টিম নিজে ঠিক করবে (হ্যাঁ / না)</option>
        <option value="always" ${c.invoiceMode === 'always' ? 'selected' : ''}>সবসময় যাবে — বাধ্যতামূলক, কেউ বন্ধ করতে পারবে না</option></select>
        <span class="hint">পেমেন্ট SMS শুধু কেউ নিজে পাঠালে যায়</span></label>
      <label class="field">API Key<input name="apiKey" value="${esc(c.apiKey)}" placeholder="${c.hasKey ? '' : 'SMS প্যানেল থেকে API key'}" autocomplete="off"></label>
      <label class="field sms-reve ${c.provider === 'reve' ? '' : 'hide'}">Secret Key <span class="hint">REVE → Client → HTTP Profile → MOAS_BD → view</span><input name="secretKey" value="${esc(c.secretKey)}" placeholder="${c.hasSecret ? '' : 'REVE প্যানেল থেকে Secret key'}" autocomplete="off"></label>
      <label class="field">Sender ID (মাস্কিং নাম)<input name="senderId" value="${esc(c.senderId)}" placeholder="যেমন MOAS BD."></label>
      <label class="field full sms-reve ${c.provider === 'reve' ? '' : 'hide'}">REVE API URL <span class="hint">সাধারণত বদলাতে হয় না</span><input name="reveUrl" value="${esc(c.provider === 'reve' && /revesms|sendtext/i.test(c.url) ? c.url : c.reveUrl)}"></label>
      <div class="full sms-custom ${c.provider === 'custom' ? '' : 'hide'}">
        <div class="form-grid">
          <label class="field full">API URL <span class="hint">{number} {message} {key} {sender} বসিয়ে দিন</span><input name="url" value="${esc(c.url)}" placeholder="https://example.com/api/send?api_key={key}&to={number}&sender={sender}&message={message}"></label>
          <label class="field">Method<select name="method"><option ${c.method === 'GET' ? 'selected' : ''}>GET</option><option ${c.method === 'POST' ? 'selected' : ''}>POST</option></select></label>
          <label class="field">সফল হলে উত্তরে যা থাকে <span class="hint">ঐচ্ছিক</span><input name="okText" value="${esc(c.okText)}" placeholder="যেমন success"></label>
        </div>
      </div>
      <label class="field full">পেমেন্ট SMS (ম্যানুয়াল) <span class="hint" id="smsCount"></span><textarea name="template" rows="3">${esc(c.template)}</textarea>
        <span class="ph-chips">${PLACEHOLDERS.map(([k, l]) => `<button type="button" class="chip" data-ph="${k}" title="${esc(l)}">${k}</button>`).join('')}<button type="button" class="chip" data-reset>ডিফল্ট মেসেজ</button></span></label>
      <div class="full sms-preview"><small>ক্লায়েন্ট যা পাবে (উদাহরণ)</small><div id="smsPrev"></div></div>
      <label class="field full">ইনভয়েস SMS <span class="hint">নতুন ইনভয়েসে "হ্যাঁ" দিলে বা "SMS-এ ইনভয়েস" চাপলে যায় · {name} {invoice} {total} {paid} {due} {link}</span><textarea name="invoiceTemplate" rows="2">${esc(c.invoiceTemplate)}</textarea></label>
    </form>
    <div class="row" style="margin-top:12px"><button class="btn primary" data-sms-save>${icon('check')} সেভ</button></div>
    <div class="sms-testbox"><label for="smsTestNo"><b>টেস্ট SMS</b> <span class="small muted">যে নাম্বারে টেস্ট যাবে (যেমন 01XXXXXXXXX)</span></label>
      <div class="sms-testrow"><input id="smsTestNo" type="tel" inputmode="tel" autocomplete="tel" placeholder="01XXXXXXXXX"><button class="btn" data-sms-test>${icon('send')} টেস্ট পাঠান</button></div></div>
    <details class="sms-log" ${c.log.length ? '' : 'hidden'}><summary>শেষ ${c.log.length}টা SMS</summary>
      ${c.log.map((l) => `<div class="sms-row ${l.ok ? 'ok' : 'bad'}"><span>${l.ok ? '✓' : '✕'}</span><div class="grow"><b>${esc(l.client || l.kind || '')}</b> <small>${esc(l.to || '')} · ${esc(String(l.at || '').slice(0, 16).replace('T', ' '))}</small><div class="small muted">${esc(l.ok ? l.message : l.result)}</div></div></div>`).join('')}</details>`;
  const f = box.querySelector('#smsF');
  const upd = () => {
    const t = f.template.value; const msg = sample(t); const pc = smsParts(msg);
    box.querySelector('#smsPrev').textContent = msg;
    box.querySelector('#smsCount').textContent = `${pc.n} অক্ষর · ${pc.parts}টা SMS${pc.uni ? ' (বাংলা/ইমোজি থাকলে প্রতি SMS ৭০ অক্ষর)' : ''}`;
    box.querySelector('.sms-custom').classList.toggle('hide', f.provider.value !== 'custom');
    box.querySelectorAll('.sms-reve').forEach((el) => el.classList.toggle('hide', f.provider.value !== 'reve'));
  };
  f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
  box.querySelector('#smsOn').addEventListener('change', (e) => { e.target.parentElement.querySelector('b').textContent = e.target.checked ? 'চালু' : 'বন্ধ'; });
  const payload = () => { const d = formData(f); if (d.provider === 'reve') d.url = d.reveUrl || c.reveUrl; delete d.reveUrl; return { ...d, enabled: box.querySelector('#smsOn').checked }; };
  box.onclick = async (e) => { // onclick (not addEventListener): re-renders must not stack old handlers
    const ph = e.target.closest('[data-ph]');
    if (ph) { const ta = f.template; const i = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, i) + ph.dataset.ph + ta.value.slice(i); ta.focus(); upd(); return; }
    if (e.target.closest('[data-reset]')) { f.template.value = c.defaultTemplate; upd(); return; }
    const sv = e.target.closest('[data-sms-save]');
    if (sv) return withBusy(sv, async () => { try { await put('/api/sms', payload()); toast('SMS সেটিংস সেভ হয়েছে', 'ok'); smsSettings(box); } catch (err) { errToast(err); } });
    const ts = e.target.closest('[data-sms-test]');
    if (ts) return withBusy(ts, async () => {
      try {
        await put('/api/sms', payload());
        await post('/api/sms/test', { phone: box.querySelector('#smsTestNo').value, message: sample(f.template.value) });
        toast('টেস্ট SMS পাঠানো হয়েছে — ফোন চেক করুন', 'ok'); smsSettings(box);
      } catch (err) { errToast(err); smsSettings(box); }
    });
  };
}

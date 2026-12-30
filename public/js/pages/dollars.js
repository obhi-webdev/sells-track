// ডলার টপ-আপ রিকোয়েস্ট — teams ask for ad dollars by a deadline, the CEO tops up (all or part), the team is told.
import { S, get, post, put, esc, usd, icon, mount, modal, toast, errToast, withBusy, dateFmt, confirmBox } from '../ui.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
const boss = () => S.user && (S.user.role === 'ceo' || S.user.role === 'accounts');
const pad = (n) => String(n).padStart(2, '0');
const bnNum = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
export function leftText(needBy) {
  const ms = Date.parse(needBy) - Date.now(); const m = Math.round(Math.abs(ms) / 60e3);
  const txt = m < 60 ? `${bnNum(m)} মিনিট` : m < 1440 ? `${bnNum(Math.floor(m / 60))} ঘণ্টা ${m % 60 ? bnNum(m % 60) + ' মি' : ''}` : `${bnNum(Math.floor(m / 1440))} দিন`;
  return ms >= 0 ? { t: `${txt} বাকি`, cls: ms < 15 * 60e3 ? 'soon' : '' } : { t: `${txt} পার হয়েছে`, cls: 'late' };
}
const timeOf = (iso) => { const d = new Date(Date.parse(iso) + 6 * 36e5); const h = d.getUTCHours(); return `${(h % 12) || 12}:${pad(d.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`; };
const whenText = (iso) => { const day = new Date(Date.parse(iso) + 6 * 36e5).toISOString().slice(0, 10); return `${day === S.today ? 'আজ' : dateFmt(day)} ${timeOf(iso)}`; };

const STAT = { open: ['অপেক্ষায়', ''], approved: ['অনুমোদিত · পাঠানো বাকি', 'ap'], partial: ['আংশিক পাঠানো', 'pa'], done: ['পাঠানো হয়েছে', 'ok'], cancelled: ['বাতিল', ''], rejected: ['ফেরত দেওয়া', 'no'] };
const chip = (st) => `<span class="dr-st ${STAT[st] ? STAT[st][1] : ''}">${STAT[st] ? STAT[st][0] : st}</span>`;
function card(r) {
  const lt = leftText(r.needBy); const pctv = Math.min(100, Math.round(((r.givenUsd || 0) / r.usd) * 100));
  const own = r.mine && !boss();
  const acts = boss()
    ? `${r.status === 'open' ? `<button class="btn sm" data-act="approve" data-id="${r._id}">${icon('check')} অনুমোদন</button>` : ''}<button class="btn primary sm" data-act="give" data-id="${r._id}">${icon('dollar')} ডলার পাঠান</button><button class="btn sm ghost" data-act="reject" data-id="${r._id}">${r.givenUsd ? 'বন্ধ' : 'ফেরত দিন'}</button>`
    : own ? `<button class="btn sm" data-act="more" data-id="${r._id}">${icon('plus')} আরও বাড়ান</button><button class="btn sm ghost" data-act="cancel" data-id="${r._id}">বাতিল</button>` : '';
  return `<div class="dr-card ${lt.cls} ${own ? 'own' : ''}" data-id="${r._id}">
    <div class="dr-top"><span class="dr-team">${esc(r.teamName || '—')}${own ? ' <small>আপনার টিম</small>' : ''}</span><span class="dr-time ${lt.cls}" data-due="${esc(r.needBy)}">${icon('clock')} ${lt.t}</span></div>
    <div class="dr-stl">${chip(r.status)}${(r.increases || []).length ? `<span class="dr-inc">${r.increases.length} বার বাড়ানো হয়েছে</span>` : ''}</div>
    <div class="dr-amt"><b>${usd(r.left)}</b><span>${r.givenUsd ? `চেয়েছে ${usd(r.usd)} · দেওয়া ${usd(r.givenUsd)}` : 'চেয়েছে'}</span></div>
    <div class="dr-bar"><i style="width:${pctv}%"></i></div>
    <div class="dr-meta">${whenText(r.needBy)}-এর মধ্যে${r.account ? ' · ' + esc(r.account) : ''}${r.byName ? ' · ' + esc(r.byName) : ''}</div>
    ${r.note ? `<p class="dr-note">${esc(r.note)}</p>` : ''}
    ${(r.given || []).length ? `<div class="dr-gl">${r.given.map((g) => `<span>${icon('check')} ${usd(g.usd)} পাঠানো · ${whenText(g.at)}${g.note ? ' · ' + esc(g.note) : ''}</span>`).join('')}</div>` : ''}
    ${acts ? `<div class="dr-acts">${acts}</div>` : ''}
  </div>`;
}

export async function dollarsPage(el) {
  const D = await get('/api/dollar-requests');
  const B = boss();
  const late = D.open.filter((r) => Date.parse(r.needBy) < Date.now()).length;
  const hist = (r) => `<div class="dr-h">${chip(r.status)}<b>${esc(r.teamName)}</b><span>${usd(r.givenUsd || 0)} / ${usd(r.usd)}</span><small>${(r.given || []).map((g) => `${usd(g.usd)} · ${whenText(g.at)}`).join(' · ') || whenText(r.createdAt)}</small></div>`;
  mount(el, `
  <div class="page-head"><div><h1>ডলার টপ-আপ</h1><p>${B ? 'সব টিমের ডলার রিকোয়েস্ট — অনুমোদন দিন, পুরো বা আংশিক পাঠান; টিম সাথে সাথে জানতে পারবে' : 'সব টিমের রিকোয়েস্ট এখানে দেখা যায় — কেউ আগেই চেয়ে থাকলে আবার না চেয়ে সেটাতে "আরও বাড়ান" দিন'}</p></div>
    <div class="row-gap"><button class="btn primary" data-act="new">${icon('plus')} নতুন রিকোয়েস্ট</button></div></div>
  ${S.user.role === 'ceo' ? smsCard(D.settings || {}) : ''}
  <div class="dr-kpi"><div><small>খোলা রিকোয়েস্ট</small><b>${D.open.length}</b></div><div><small>মোট বাকি</small><b>${usd(D.openUsd)}</b></div><div class="${late ? 'late' : ''}"><small>সময় পার</small><b>${late}</b></div></div>
  ${D.open.length ? `<div class="dr-grid">${D.open.map(card).join('')}</div>` : `<div class="card dr-empty">${icon('checkCircle')}<b>কোনো খোলা রিকোয়েস্ট নেই</b><span>${B ? 'টিম রিকোয়েস্ট দিলে এখানে আর ড্যাশবোর্ডের পাশে দেখাবে, সময়ের আগে শব্দ হবে' : 'ডলার লাগলে "নতুন রিকোয়েস্ট" চাপুন'}</span></div>`}
  ${D.closed.length ? `<div class="card dr-hist"><div class="lg-ch"><b>গত ৩০ দিন</b><span>${D.closed.length}টা</span></div>${D.closed.map(hist).join('')}</div>` : ''}`, {
    new: () => requestModal(),
    give: (b) => giveModal(D.open.find((r) => r._id === b.dataset.id)),
    more: (b) => moreModal(D.open.find((r) => r._id === b.dataset.id)),
    approve: async (b) => { try { await post(`/api/dollar-requests/${b.dataset.id}/approve`); toast('অনুমোদিত — টিম দেখবে "পাঠানো বাকি"', 'ok'); refresh(); } catch (e) { errToast(e); } },
    cancel: async (b) => { if (!(await confirmBox('রিকোয়েস্টটা বাতিল করবেন?'))) return; try { await post(`/api/dollar-requests/${b.dataset.id}/cancel`); toast('বাতিল হয়েছে', 'ok'); refresh(); } catch (e) { errToast(e); } },
    reject: async (b) => { if (!(await confirmBox('রিকোয়েস্টটা বন্ধ করবেন? টিম নোটিফিকেশন পাবে।'))) return; try { await post(`/api/dollar-requests/${b.dataset.id}/cancel`, { reject: true }); toast('বন্ধ করা হয়েছে', 'ok'); refresh(); } catch (e) { errToast(e); } },
  }, (root) => {
    tickTimes(root); wireSms(root, D.settings || {});
    if (!B) D.closed.concat(D.open).filter((r) => r.unseen).forEach((r) => post(`/api/dollar-requests/${r._id}/seen`).catch(() => {}));
  });
}
function tickTimes(root) {
  const t = setInterval(() => {
    if (!root.isConnected) return clearInterval(t);
    root.querySelectorAll('[data-due]').forEach((x) => { const lt = leftText(x.dataset.due); x.innerHTML = `${icon('clock')} ${lt.t}`; x.className = `dr-time ${lt.cls}`; });
  }, 30000);
}

export function requestModal() {
  const base = new Date(Date.now() + 6 * 36e5 + 60 * 60e3); // Dhaka time + 1 hour
  const def = `${base.toISOString().slice(0, 11)}${pad(base.getUTCHours())}:${pad(Math.floor(base.getUTCMinutes() / 5) * 5)}`;
  modal({
    title: 'ডলার রিকোয়েস্ট',
    body: `<form id="drF" class="lg-form">
      <label class="lg-big"><small>কত ডলার লাগবে</small><div class="lg-tkin"><em>$</em><input name="usd" type="number" min="1" step="0.01" placeholder="100" required></div></label>
      <div class="dr-quick">${[50, 100, 200, 500].map((n) => `<button type="button" data-q="${n}">$${n}</button>`).join('')}</div>
      <label><small>কখনের মধ্যে লাগবে</small><input name="needBy" type="datetime-local" value="${def}" required></label>
      <div class="dr-quick" id="drIn">${[[30, '৩০ মিনিটে'], [60, '১ ঘণ্টায়'], [180, '৩ ঘণ্টায়'], [0, 'আজ রাত ১০টা']].map(([m, l]) => `<button type="button" data-m="${m}">${l}</button>`).join('')}</div>
      <label><small>কোন অ্যাড অ্যাকাউন্ট / ক্লায়েন্ট <span class="hint">ঐচ্ছিক</span></small><input name="account" placeholder="যেমন: Leventia BM-2"></label>
      <label><small>নোট <span class="hint">ঐচ্ছিক</span></small><input name="note" placeholder="কেন লাগবে"></label>
      ${boss() ? `<label><small>কোন টিমের জন্য</small><select name="teamId"><option value="">—</option>${(S.teams || []).filter((t) => t.active !== false).map((t) => `<option value="${t._id}">${esc(t.name)}</option>`).join('')}</select></label>` : ''}
    </form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>রিকোয়েস্ট পাঠান</button>',
    onMount: (m, close) => {
      const f = m.querySelector('#drF');
      m.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { f.usd.value = b.dataset.q; }; });
      m.querySelectorAll('[data-m]').forEach((b) => { b.onclick = () => {
        let d = new Date(Date.now() + 6 * 36e5 + Number(b.dataset.m) * 60e3);
        if (b.dataset.m === '0') { d = new Date(Date.now() + 6 * 36e5); d.setUTCHours(22, 0, 0, 0); }
        f.needBy.value = `${d.toISOString().slice(0, 11)}${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
      }; });
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        if (!f.reportValidity()) return;
        try {
          await post('/api/dollar-requests', { usd: f.usd.value, needBy: f.needBy.value + ':00+06:00', account: f.account.value, note: f.note.value, teamId: f.teamId ? f.teamId.value : '' });
          toast('রিকোয়েস্ট গেছে — CEO দেখতে পাবেন', 'ok'); close(); refresh();
        } catch (e) { errToast(e); }
      });
    },
  });
}

export function giveModal(r) {
  if (!r) return;
  modal({
    title: `${r.teamName} — ডলার দিন`,
    body: `<form id="dgF" class="lg-form">
      <div class="lg-ckres">চেয়েছে <b>${usd(r.usd)}</b>${r.givenUsd ? ` · আগে দেওয়া ${usd(r.givenUsd)}` : ''} · বাকি <b>${usd(r.left)}</b><br><small class="muted">${whenText(r.needBy)}-এর মধ্যে${r.account ? ' · ' + esc(r.account) : ''}</small></div>
      <label class="lg-big"><small>এখন কত দিলেন</small><div class="lg-tkin"><em>$</em><input name="usd" type="number" min="0.01" step="0.01" max="${r.left}" value="${r.left}" required></div></label>
      <div class="dr-quick"><button type="button" data-v="${r.left}">পুরোটা ${usd(r.left)}</button>${r.left >= 20 ? `<button type="button" data-v="${Math.round(r.left / 2 * 100) / 100}">অর্ধেক</button>` : ''}</div>
      <div class="lg-f2"><label><small>কোথা থেকে <span class="hint">ঐচ্ছিক</span></small><input name="from" placeholder="যেমন: কার্ড / BM-2"></label>
      <label><small>নোট <span class="hint">টিম দেখবে</span></small><input name="note" placeholder="যেমন: বাকিটা রাতে দেব"></label></div>
      <p class="small muted" style="margin:0">পাঠানো ডলার লেজারের ডলার ওয়ালেট থেকে নিজে থেকে বাদ যাবে।</p></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>পাঠিয়েছি</button>',
    onMount: (m, close) => {
      const f = m.querySelector('#dgF');
      m.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { f.usd.value = b.dataset.v; }; });
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        if (!f.reportValidity()) return;
        try { const d = await post(`/api/dollar-requests/${r._id}/give`, { usd: f.usd.value, note: f.note.value, from: f.from.value }); toast(d.status === 'done' ? 'পুরোটা দেওয়া হলো — টিম নোটিফিকেশন পাবে' : `আংশিক দেওয়া হলো — বাকি ${usd(d.left)}`, 'ok'); close(); refresh(); watchNow(); } catch (e) { errToast(e); }
      });
    },
  });
}

function smsCard(c) {
  const set = c.sms && c.phone;
  return `<div class="card dr-sms ${set ? 'folded' : ''}" id="drSms">
    <div class="dr-smsh"><div>${icon('phone')}<span><b>SMS অ্যালার্ট</b><small>${set ? `${esc(c.phone)} · ${c.before !== false ? `${c.leadMin || 10} মিনিট আগে` : ''}${c.before !== false && c.late !== false ? ' ও ' : ''}${c.late !== false ? 'সময় পার হলে' : ''} <a href="#" data-smsopen>বদলান</a>` : 'ডলার সময়মতো না পাঠালে আপনার ফোনে SMS যাবে; পাঠিয়ে দিলে যাবে না'}</small></span></div>
      <label class="dr-sw"><input type="checkbox" name="sms" ${c.sms ? 'checked' : ''}><i></i><em>${c.sms ? 'চালু' : 'বন্ধ'}</em></label></div>
    <div class="dr-smsb ${c.sms ? '' : 'off'}">
      <label><small>আপনার ফোন নম্বর</small><input name="phone" value="${esc(c.phone || '')}" placeholder="01XXXXXXXXX" inputmode="tel"></label>
      <label class="dr-ck"><input type="checkbox" name="before" ${c.before !== false ? 'checked' : ''}> সময়ের <input name="leadMin" type="number" min="1" max="120" value="${c.leadMin || 10}"> মিনিট আগে</label>
      <label class="dr-ck"><input type="checkbox" name="late" ${c.late !== false ? 'checked' : ''}> সময় পার হয়ে গেলে</label>
      <div class="dr-smsf"><button class="btn sm primary" data-sms="save">সেভ</button><button class="btn sm" data-sms="test">টেস্ট SMS</button>${c.ready === false ? '<span class="warn small">SMS (REVE) এখনো সেটআপ হয়নি — সেটআপ → SMS-এ গিয়ে চালু করুন, নইলে SMS যাবে না</span>' : ''}</div>
    </div></div>`;
}
function wireSms(root, c) {
  const box = root.querySelector('#drSms'); if (!box) return;
  const op = box.querySelector('[data-smsopen]'); if (op) op.onclick = (e) => { e.preventDefault(); box.classList.remove('folded'); };
  const val = () => ({ sms: box.querySelector('[name=sms]').checked, phone: box.querySelector('[name=phone]').value, leadMin: box.querySelector('[name=leadMin]').value, before: box.querySelector('[name=before]').checked, late: box.querySelector('[name=late]').checked });
  const save = async (quiet) => { try { const r = await put('/api/dollar-requests/settings', val()); if (!quiet) toast(r.sms ? 'SMS অ্যালার্ট চালু ✓' : 'SMS অ্যালার্ট বন্ধ', 'ok'); return true; } catch (e) { errToast(e); return false; } };
  box.querySelector('[name=sms]').addEventListener('change', async (e) => {
    const on = e.target.checked; box.querySelector('.dr-sw em').textContent = on ? 'চালু' : 'বন্ধ'; box.querySelector('.dr-smsb').classList.toggle('off', !on);
    if (on) box.classList.remove('folded');
    if (on && !box.querySelector('[name=phone]').value) { box.querySelector('[name=phone]').focus(); toast('ফোন নম্বর দিয়ে সেভ চাপুন', ''); return; }
    if (!(await save())) { e.target.checked = !on; box.querySelector('.dr-sw em').textContent = !on ? 'চালু' : 'বন্ধ'; }
  });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sms]'); if (!b) return;
    withBusy(b, async () => {
      if (b.dataset.sms === 'save') return save();
      if (await save(true)) { try { await post('/api/dollar-requests/sms-test'); toast('টেস্ট SMS পাঠানো হয়েছে — ফোন দেখুন', 'ok'); } catch (err) { errToast(err); } }
    });
  });
  void c;
}
function moreModal(r) {
  if (!r) return;
  modal({
    title: `আরও ডলার লাগবে — ${r.teamName}`,
    body: `<form id="dmF" class="lg-form"><div class="lg-ckres">এখন চাওয়া আছে <b>${usd(r.usd)}</b>${r.givenUsd ? ` · পাঠানো ${usd(r.givenUsd)}` : ''}</div>
      <label class="lg-big"><small>আরও কত লাগবে</small><div class="lg-tkin"><em>$</em><input name="usd" type="number" min="1" step="0.01" required placeholder="50"></div></label>
      <div class="dr-quick">${[20, 50, 100].map((n) => `<button type="button" data-q="${n}">+$${n}</button>`).join('')}</div>
      <label><small>কেন <span class="hint">ঐচ্ছিক</span></small><input name="note" placeholder="যেমন: বাজেট বাড়ানো হয়েছে"></label></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>বাড়ান</button>',
    onMount: (m, close) => {
      const f = m.querySelector('#dmF');
      m.querySelectorAll('[data-q]').forEach((b) => { b.onclick = () => { f.usd.value = b.dataset.q; }; });
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => { if (!f.reportValidity()) return; try { await post(`/api/dollar-requests/${r._id}/increase`, { usd: f.usd.value, note: f.note.value }); toast('বাড়ানো হয়েছে — CEO দেখতে পাবেন', 'ok'); close(); refresh(); } catch (e) { errToast(e); } });
    },
  });
}

// ---------- alarm + floating side panel (every page) ----------
let ctxA = null; let timer = 0; let snoozeUntil = Number(sessionStorage.getItem('mst.drSnooze') || 0); let lastBeep = 0; const seenNews = new Set();
let dismissed = sessionStorage.getItem('mst.drHide') || ''; // newest request seen when the panel was closed
function chime(urgent) {
  try {
    ctxA = ctxA || new (window.AudioContext || window.webkitAudioContext)();
    const notes = urgent ? [880, 660, 880, 660] : [660, 880];
    notes.forEach((f, i) => {
      const o = ctxA.createOscillator(); const g = ctxA.createGain(); const t = ctxA.currentTime + i * 0.22;
      o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g).connect(ctxA.destination); o.start(t); o.stop(t + 0.22);
    });
    if (navigator.vibrate) navigator.vibrate(urgent ? [180, 90, 180] : 120);
  } catch { /* sound blocked until the first tap */ }
}
document.addEventListener('pointerdown', () => { try { ctxA = ctxA || new (window.AudioContext || window.webkitAudioContext)(); if (ctxA.state === 'suspended') ctxA.resume(); } catch { /* */ } }, { once: true });

async function pulse() {
  if (!S.user || document.hidden) return;
  let p; try { p = await get('/api/dollar-requests/pulse'); } catch { return; }
  drawFloat(p);
  if (boss()) {
    if (p.due.length && Date.now() > snoozeUntil && Date.now() - lastBeep > 55e3) { lastBeep = Date.now(); chime(true); }
  } else {
    const fresh = p.news.filter((n) => !seenNews.has(n._id + (n.givenUsd || 0)));
    if (fresh.length) {
      fresh.forEach((n) => seenNews.add(n._id + (n.givenUsd || 0)));
      chime(false);
      const n = fresh[0];
      toast(n.status === 'cancelled' ? 'আপনার ডলার রিকোয়েস্ট বাতিল হয়েছে' : `CEO ${usd(n.last ? n.last.usd : n.givenUsd)} ডলার দিয়েছেন${n.status === 'partial' ? ` — আরও ${usd(n.usd - n.givenUsd)} বাকি` : ' ✓'}`, 'ok', 8000);
    }
  }
}
function drawFloat(p) {
  let f = document.getElementById('drFloat');
  if (!boss() || !p.open || location.hash.startsWith('#/dollars') || (dismissed && dismissed >= p.newest)) { if (f) f.remove(); return; }
  if (!f) { f = document.createElement('div'); f.id = 'drFloat'; f.className = 'dr-float no-print'; document.body.appendChild(f); f.onclick = onFloat; }
  const urgent = p.due.length > 0;
  f.classList.toggle('urgent', urgent);
  f.innerHTML = `<button class="dr-fx" data-f="hide" title="লুকান — নতুন রিকোয়েস্ট এলে আবার দেখাবে" aria-label="লুকান">${icon('x')}</button><button class="dr-fpill" data-f="open">${icon('dollar')}<span><b>${p.open}টা ডলার রিকোয়েস্ট</b><small>${usd(p.openUsd)} বাকি${urgent ? ` · ${p.due.some((d) => d.overdue) ? 'সময় পার!' : 'সময় কাছে'}` : ''}</small></span></button>
  `;
}
function onFloat(e) {
  const b = e.target.closest('[data-f]'); if (!b) return;
  if (b.dataset.f === 'open') location.hash = '#/dollars';
  if (b.dataset.f === 'hide') { dismissed = new Date().toISOString(); sessionStorage.setItem('mst.drHide', dismissed); snoozeUntil = Date.now() + 15 * 60e3; sessionStorage.setItem('mst.drSnooze', String(snoozeUntil)); watchNow(); return; }
  if (b.dataset.f === 'snooze') { snoozeUntil = Date.now() + 5 * 60e3; sessionStorage.setItem('mst.drSnooze', String(snoozeUntil)); watchNow(); }
}
export function watchNow() { pulse(); }
export function startDollarWatch() {
  if (timer) return;
  pulse(); timer = setInterval(pulse, 30000);
  window.addEventListener('hashchange', () => setTimeout(pulse, 300));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pulse(); });
}
export function stopDollarWatch() { clearInterval(timer); timer = 0; const f = document.getElementById('drFloat'); if (f) f.remove(); }

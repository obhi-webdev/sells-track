// ডলার টপ-আপ রিকোয়েস্ট — teams ask for ad dollars by a deadline, the CEO tops up (all or part), the team is told.
import { S, get, post, put, esc, usd, icon, mount, modal, toast, errToast, withBusy, dateFmt } from '../ui.js';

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

function card(r) {
  const lt = leftText(r.needBy); const pctv = Math.min(100, Math.round(((r.givenUsd || 0) / r.usd) * 100));
  return `<div class="dr-card ${lt.cls}" data-id="${r._id}">
    <div class="dr-top"><span class="dr-team">${esc(r.teamName || '—')}</span><span class="dr-time ${lt.cls}" data-due="${esc(r.needBy)}">${icon('clock')} ${lt.t}</span></div>
    <div class="dr-amt"><b>${usd(r.left)}</b><span>${r.givenUsd ? `চেয়েছে ${usd(r.usd)} · দেওয়া ${usd(r.givenUsd)}` : 'চেয়েছে'}</span></div>
    <div class="dr-bar"><i style="width:${pctv}%"></i></div>
    <div class="dr-meta">${whenText(r.needBy)}-এর মধ্যে${r.account ? ' · ' + esc(r.account) : ''}${r.byName ? ' · ' + esc(r.byName) : ''}</div>
    ${r.note ? `<p class="dr-note">${esc(r.note)}</p>` : ''}
    <div class="dr-acts">${boss() ? `<button class="btn primary sm" data-act="give" data-id="${r._id}">${icon('dollar')} ডলার দিন</button>` : ''}<button class="btn sm ghost" data-act="cancel" data-id="${r._id}">বাতিল</button></div>
  </div>`;
}

export async function dollarsPage(el) {
  const D = await get('/api/dollar-requests');
  const B = boss();
  const late = D.open.filter((r) => Date.parse(r.needBy) < Date.now()).length;
  const hist = (r) => `<div class="dr-h"><span class="dr-hs ${r.status}">${{ done: 'দেওয়া হয়েছে', cancelled: 'বাতিল', partial: 'আংশিক' }[r.status] || r.status}</span><b>${esc(r.teamName)}</b><span>${usd(r.givenUsd || 0)} / ${usd(r.usd)}</span><small>${(r.given || []).map((g) => `${usd(g.usd)} · ${whenText(g.at)}`).join(' · ') || whenText(r.createdAt)}</small></div>`;
  mount(el, `
  <div class="page-head"><div><h1>ডলার টপ-আপ</h1><p>${B ? 'টিমের ডলার রিকোয়েস্ট — সময়ের আগে দিন, আংশিক দিলেও টিম জানতে পারবে' : 'অ্যাডের জন্য ডলার লাগলে এখানে রিকোয়েস্ট দিন — CEO দিলেই নোটিফিকেশন পাবেন'}</p></div>
    <div class="row-gap">${B && S.user.role === 'ceo' ? `<button class="btn" data-act="settings">${icon('gear')} SMS রিমাইন্ডার</button>` : ''}<button class="btn primary" data-act="new">${icon('plus')} নতুন রিকোয়েস্ট</button></div></div>
  <div class="dr-kpi"><div><small>খোলা রিকোয়েস্ট</small><b>${D.open.length}</b></div><div><small>মোট বাকি</small><b>${usd(D.openUsd)}</b></div><div class="${late ? 'late' : ''}"><small>সময় পার</small><b>${late}</b></div></div>
  ${D.open.length ? `<div class="dr-grid">${D.open.map(card).join('')}</div>` : `<div class="card dr-empty">${icon('checkCircle')}<b>কোনো খোলা রিকোয়েস্ট নেই</b><span>${B ? 'টিম রিকোয়েস্ট দিলে এখানে আর ড্যাশবোর্ডের পাশে দেখাবে, সময়ের আগে শব্দ হবে' : 'ডলার লাগলে "নতুন রিকোয়েস্ট" চাপুন'}</span></div>`}
  ${D.closed.length ? `<div class="card dr-hist"><div class="lg-ch"><b>গত ৩০ দিন</b><span>${D.closed.length}টা</span></div>${D.closed.map(hist).join('')}</div>` : ''}`, {
    new: () => requestModal(),
    give: (b) => giveModal(D.open.find((r) => r._id === b.dataset.id)),
    cancel: async (b) => { try { await post(`/api/dollar-requests/${b.dataset.id}/cancel`); toast('বন্ধ করা হয়েছে', 'ok'); refresh(); } catch (e) { errToast(e); } },
    settings: () => settingsModal(D.settings || {}),
  }, (root) => {
    tickTimes(root);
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
      <label><small>নোট <span class="hint">টিম দেখবে</span></small><input name="note" placeholder="যেমন: বাকিটা রাতে দেব"></label></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>দিয়েছি</button>',
    onMount: (m, close) => {
      const f = m.querySelector('#dgF');
      m.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { f.usd.value = b.dataset.v; }; });
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        if (!f.reportValidity()) return;
        try { const d = await post(`/api/dollar-requests/${r._id}/give`, { usd: f.usd.value, note: f.note.value }); toast(d.status === 'done' ? 'পুরোটা দেওয়া হলো — টিম নোটিফিকেশন পাবে' : `আংশিক দেওয়া হলো — বাকি ${usd(d.left)}`, 'ok'); close(); refresh(); watchNow(); } catch (e) { errToast(e); }
      });
    },
  });
}

function settingsModal(c) {
  modal({
    title: 'ডলার রিকোয়েস্টের SMS রিমাইন্ডার',
    body: `<form id="dsF" class="lg-form"><p class="small muted">টিমের দেওয়া সময়ের এতো মিনিট আগে আপনার ফোনে SMS যাবে (যদি তখনো পুরো ডলার দেওয়া না হয়)। SMS সেটিংসে REVE চালু থাকতে হবে।</p>
      <div class="lg-f2"><label><small>আপনার ফোন নম্বর</small><input name="phone" value="${esc(c.phone || '')}" placeholder="01XXXXXXXXX"></label>
      <label><small>কত মিনিট আগে</small><input name="leadMin" type="number" min="1" max="120" value="${c.leadMin || 10}"></label></div>
      <label class="lg-ckadj"><input type="checkbox" name="sms" ${c.sms !== false ? 'checked' : ''}> SMS রিমাইন্ডার চালু</label></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (m, close) => {
      const f = m.querySelector('#dsF');
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => { try { await put('/api/dollar-requests/settings', { phone: f.phone.value, leadMin: f.leadMin.value, sms: f.sms.checked }); toast('সেভ হয়েছে', 'ok'); close(); } catch (e) { errToast(e); } });
    },
  });
}

// ---------- alarm + floating side panel (every page) ----------
let ctxA = null; let timer = 0; let snoozeUntil = Number(sessionStorage.getItem('mst.drSnooze') || 0); let lastBeep = 0; const seenNews = new Set();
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
  if (!boss() || !p.open || location.hash.startsWith('#/dollars')) { if (f) f.remove(); return; }
  if (!f) { f = document.createElement('div'); f.id = 'drFloat'; f.className = 'dr-float no-print'; document.body.appendChild(f); f.onclick = onFloat; }
  const urgent = p.due.length > 0;
  f.classList.toggle('urgent', urgent);
  f.innerHTML = `<button class="dr-fpill" data-f="open">${icon('dollar')}<span><b>${p.open}টা ডলার রিকোয়েস্ট</b><small>${usd(p.openUsd)} বাকি${urgent ? ` · ${p.due.some((d) => d.overdue) ? 'সময় পার!' : 'সময় কাছে'}` : ''}</small></span></button>
    ${urgent && Date.now() > snoozeUntil ? `<div class="dr-fdue">${p.due.slice(0, 3).map((d) => `<div><b>${esc(d.team)}</b> ${usd(d.left)} <em class="${d.overdue ? 'late' : 'soon'}">${leftText(d.needBy).t}</em></div>`).join('')}<div class="dr-fbtn"><button class="btn sm primary" data-f="open">দিন</button><button class="btn sm" data-f="snooze">৫ মিনিট পরে মনে করাও</button></div></div>` : ''}`;
}
function onFloat(e) {
  const b = e.target.closest('[data-f]'); if (!b) return;
  if (b.dataset.f === 'open') location.hash = '#/dollars';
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

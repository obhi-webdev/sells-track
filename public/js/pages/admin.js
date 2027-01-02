import { S, get, post, put, qs, esc, tk, icon, mount, modal, confirmBox, toast, errToast, withBusy, formData, uploadImage, avatar, isCeo, isTeam, teamById, dateFmt, timeAgo } from '../ui.js';
import { reloadBoot } from '../app.js';

const refresh = async () => { await reloadBoot(); window.dispatchEvent(new Event('mst:refresh')); };

// ---------- member profile form (used by CEO and teams) ----------
export function memberForm(m, teamId) {
  modal({
    title: m ? 'প্রোফাইল আপডেট' : 'নতুন মেম্বার',
    body: `<form id="mf" class="form-grid">
      <div class="full row">${avatar(m)}<label class="field grow">ছবি<input type="file" name="photoFile" accept="image/*"></label></div>
      <label class="field">পুরো নাম<input name="name" value="${esc(m ? m.name : '')}" required></label>
      <label class="field">পদবি<input name="designation" value="${esc(m ? m.designation || '' : '')}" placeholder="Sales Executive"></label>
      <label class="field">ফোন<input name="phone" value="${esc(m ? m.phone || '' : '')}" inputmode="tel"></label>
      <label class="field">ইমেইল<input name="email" type="email" value="${esc(m ? m.email || '' : '')}"></label>
      <label class="field full">ঠিকানা<input name="address" value="${esc(m ? m.address || '' : '')}"></label>
      <label class="field">জরুরি যোগাযোগ (নাম ও ফোন)<input name="emergency" value="${esc(m ? m.emergency || '' : '')}"></label>
      <label class="field">জয়েনিং তারিখ<input name="joinDate" type="date" value="${esc(m ? m.joinDate || '' : '')}"></label>
      <label class="field full">বোনাস পাঠানোর বিকাশ/ব্যাংক নম্বর <span class="hint">শুধু CEO ও Accounts দেখবে</span><input name="payNumber" value="${esc(m ? m.payNumber || '' : '')}"></label>
      ${isCeo() && m ? `<div class="field full"><span>টিম বদল</span><button type="button" class="btn" data-xfer>${icon('arrowRight')} অন্য টিমে ট্রান্সফার — সেল ও ক্লায়েন্টসহ</button></div>` : ''}
    </form>`,
    foot: `${m ? `<button class="btn danger" data-off>${m.active === false ? 'আবার সক্রিয় করুন' : 'নিষ্ক্রিয় করুন'}</button>` : ''}<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>`,
    onMount: (el, close) => {
      el.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try {
          const f = el.querySelector('#mf'); const d = formData(f); delete d.photoFile;
          const file = f.querySelector('[name=photoFile]').files[0];
          if (file) d.photo = await uploadImage(file, 512);
          if (m) await put('/api/members/' + m._id, d); else await post('/api/members', { ...d, teamId });
          toast('সেভ হয়েছে — CEO পোর্টালে আপডেট চলে গেছে', 'ok'); close(); refresh();
        } catch (err) { errToast(err); }
      });
      const xf = el.querySelector('[data-xfer]'); if (xf) xf.onclick = () => { close(); transferMember(m); };
      const off = el.querySelector('[data-off]');
      if (off) off.onclick = async () => { if (await confirmBox(m.active === false ? 'আবার সক্রিয় করবেন?' : 'নিষ্ক্রিয় করলে আগের সেলের হিসাব থাকবে, নতুন সেলে নাম আসবে না। ঠিক আছে?')) { await put('/api/members/' + m._id, { active: m.active === false }); close(); refresh(); } };
    },
  });
}

const memberCard = (m) => `<div class="list-item" style="${m.active === false ? 'opacity:.5' : ''}">${avatar(m)}<div class="grow"><b>${esc(m.name)}</b> ${m.active === false ? '<span class="chip">নিষ্ক্রিয়</span>' : ''}<div class="small muted">${esc([m.designation, m.phone, m.email].filter(Boolean).join(' · ') || 'প্রোফাইল অসম্পূর্ণ')}</div>${isCeo() && m.payNumber ? `<div class="tiny muted">পেমেন্ট: ${esc(m.payNumber)}</div>` : ''}</div>
  ${!m.phone || !m.address ? '<span class="chip warn">Incomplete</span>' : ''}${isCeo() && m.active !== false ? `<button class="btn sm" data-act="xferMember" data-id="${m._id}" title="অন্য টিমে ট্রান্সফার">${icon('arrowRight')}</button>` : ''}${isCeo() && lastXfer(m) ? `<button class="btn sm ghost" data-act="unxfer" data-id="${m._id}" title="${esc(lastXfer(m).fromName)} থেকে এসেছে — ফেরত পাঠান">ফেরান</button>` : ''}<button class="btn sm" data-act="editMember" data-id="${m._id}">${icon('edit')}</button></div>`;
const lastXfer = (m) => { const t = (m.transfers || []).slice(-1)[0]; return t && !t.undone && t.into === m.teamId ? t : null; };

// One person moves to another team with their own sales, clients, leads and targets (from a date)
export function transferMember(m) {
  const others = S.teams.filter((x) => x._id !== m.teamId && x.active !== false && x.kind !== 'ceo');
  const from = S.teams.find((x) => x._id === m.teamId);
  const first = (S.today || new Date().toISOString().slice(0, 10)).slice(0, 8) + '01';
  modal({
    title: `${m.name} — অন্য টিমে ট্রান্সফার`,
    body: `<form id="xff" class="form-grid"><label class="field">কোন টিমে যাবে<select name="into">${others.map((x) => `<option value="${x._id}">${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field">কোন তারিখ থেকের সেল যাবে<input type="date" name="since" value="${first}"></label></form>
      <div id="xfp" class="small muted" style="margin-top:12px">লোড হচ্ছে…</div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok disabled>ট্রান্সফার করুন</button>',
    onMount: (el, close) => {
      const f = el.querySelector('#xff'); const box = el.querySelector('#xfp'); const ok = el.querySelector('[data-ok]');
      const picked = new Set();
      const body = () => ({ into: f.into.value, since: f.since.value, saleIds: [...picked] });
      const preview = async () => {
        ok.disabled = true; box.textContent = 'হিসাব হচ্ছে…';
        try {
          const r = await post('/api/members/' + m._id + '/transfer', body());
          const un = r.unassigned.length ? `<div class="xf-pick"><b>টিমের নামে থাকা সেল — কোনগুলো ${esc(r.name)}-এর, টিক দিন</b><small>এই সেলগুলোতে কোন মেম্বারের সেল লেখা নেই, তাই নিজে থেকে বোঝা যায় না। টিক দেওয়াগুলো তার সাথে যাবে।</small>
            ${r.unassigned.map((x) => `<label><input type="checkbox" data-sid="${x.id}" ${x.picked ? 'checked' : ''}><span>${dateFmt(x.date)}</span><b>${esc(x.client || '—')}</b><em>${tk(x.amount)}</em></label>`).join('')}</div>` : '';
          box.innerHTML = `<div class="card" style="padding:12px 14px;margin:0"><b>${esc(r.from)} → ${esc(r.into)}</b>
            <ul style="margin:8px 0 0 18px;line-height:1.8">
              <li>${dateFmt(r.since)} থেকে ${esc(r.name)}-এর নিজের সেল যাবে: <b>${r.sales}টা · ${tk(r.salesAmount)}</b> (পেমেন্ট, রিফান্ডসহ)</li>
              ${r.clients ? `<li>তার ${r.clients}জন ক্লায়েন্টও যাবে (যাদের সব সেল তার)</li>` : ''}
              ${r.leads ? `<li>তার ${r.leads}টা লিড যাবে</li>` : ''}
              ${r.targets ? `<li>তার নিজের টার্গেট (${r.targets}টা মাস) যাবে</li>` : ''}
              ${r.shared ? `<li class="warn">অন্যের সাথে ভাগের ${r.shared}টা সেল (${tk(r.sharedAmount)}) ${esc(r.from)}-এই থাকবে${r.sharedList.length ? ': ' + esc(r.sharedList.map((x) => `${x.client || '—'} (${x.with})`).join(', ')) : ''}</li>` : ''}
              <li class="muted">${dateFmt(r.since)}-এর আগের সেল ${esc(r.from)}-এ থাকবে। ভুল হলে পরে "ফেরান" দিয়ে আগের মতো করা যাবে।</li>
            </ul>${un}</div>`;
          box.querySelectorAll('[data-sid]').forEach((c) => { c.onchange = () => { if (c.checked) picked.add(c.dataset.sid); else picked.delete(c.dataset.sid); preview(); }; });
          ok.disabled = false;
        } catch (e) { box.textContent = e.message || 'হিসাব করা যায়নি'; }
      };
      if (!others.length) { box.textContent = 'পাঠানোর মতো অন্য কোনো সক্রিয় টিম নেই'; return; }
      f.onchange = preview; preview();
      ok.onclick = (ev) => withBusy(ev.target, async () => {
        try { const r = await post('/api/members/' + m._id + '/transfer', { ...body(), confirm: true }); close(); toast(`${r.name} এখন ${r.into}-এ — ${r.sales}টা সেল সাথে গেছে`, 'ok'); refresh(); } catch (e) { errToast(e); }
      });
      void from;
    },
  });
}

// ======================= TEAM PAGE (team login) =======================
export async function myTeamPage(el) {
  const team = teamById(S.user.teamId);
  const members = S.members.filter((m) => m.teamId === team._id);
  const html = `<div class="page-head"><div><h1>${esc(team.name)}</h1><p>${team.mode === 'shared' ? 'শেয়ার্ড টিম — সেল টিমের নামে যায়' : 'ইন্ডিভিজুয়াল — প্রতিটা সেলে কার ক্লায়েন্ট লেখা থাকে'} · লগইন আইডি: <b>${esc(S.user.username)}</b></p></div>
    <button class="btn primary" data-act="add">${icon('plus')} মেম্বার যোগ করুন</button></div>
  <div class="grid g2"><div class="card"><div class="card-head"><h2>টিম মেম্বার (${members.filter((m) => m.active !== false).length})</h2></div>${members.map(memberCard).join('')}</div>
  <div class="card"><h2>টিমের রং</h2><p class="small muted">রিপোর্ট ও চার্টে আপনার টিম এই রঙে দেখাবে।</p><div class="row"><input type="color" id="tc" value="${team.color}"><button class="btn" data-act="color">সেভ</button></div>
    <h2 style="margin-top:20px">প্রোফাইল কেন আপডেট করবেন</h2><p class="small muted">নাম, ফোন, ঠিকানা আর বোনাসের নম্বর এখানে দিলে সেটা সাথে সাথে CEO পোর্টালে জমা হয়। বোনাস পাঠাতে এটা লাগবে।</p></div></div>`;
  mount(el, html, {
    add: () => memberForm(null, team._id),
    editMember: (b) => memberForm(members.find((m) => m._id === b.dataset.id)),
    color: async () => { await put('/api/teams/' + team._id, { color: document.getElementById('tc').value }); toast('সেভ হয়েছে', 'ok'); refresh(); },
  });
}

// ======================= TEAMS & LOGINS (CEO) =======================
function showPassword(username, password) {
  modal({
    title: 'নতুন পাসওয়ার্ড',
    body: `<p>এটা শুধু একবার দেখানো হবে। কপি করে টিমকে দিন।</p><div class="card" style="font-family:monospace;font-size:1.1em;box-shadow:none;background:var(--surface-2)">ইউজার: <b>${esc(username)}</b><br>পাসওয়ার্ড: <b>${esc(password)}</b></div>`,
    foot: '<button class="btn primary" data-copy>কপি করুন</button>',
    onMount: (m) => { m.querySelector('[data-copy]').onclick = () => { navigator.clipboard.writeText(`ইউজার: ${username}\nপাসওয়ার্ড: ${password}`).then(() => toast('কপি হয়েছে', 'ok')); }; },
  });
}
// CEO sets a login's password: type one, or let the app make one
function setPwModal(userId, username, after) {
  modal({
    title: `পাসওয়ার্ড সেট — ${esc(username || '')}`,
    body: `<div class="stack"><p class="small muted">নিজে একটা সহজ পাসওয়ার্ড লিখে দিন, অথবা "অটো বানান" চাপুন। পুরোনো পাসওয়ার্ড আর কাজ করবে না। সেট করা পাসওয়ার্ড "সব পাসওয়ার্ড দেখুন"-এ সেভ থাকবে।</p>
      <label class="field">নতুন পাসওয়ার্ড <span class="hint">অন্তত ৪ অক্ষর, স্পেস ছাড়া</span><div class="row" style="gap:6px"><input id="npw" type="text" autocomplete="off" placeholder="যেমন alpha2026" style="flex:1"><button type="button" class="btn" data-gen>অটো বানান</button></div></label></div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ করুন</button>',
    onMount: (m, close) => {
      m.querySelector('[data-gen]').onclick = () => { const c = 'abcdefghjkmnpqrstuvwxyz23456789'; let x = ''; const a = crypto.getRandomValues(new Uint8Array(8)); a.forEach((n) => { x += c[n % c.length]; }); m.querySelector('#npw').value = x; };
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        const pw = m.querySelector('#npw').value.trim(); if (!pw) return toast('পাসওয়ার্ড লিখুন বা "অটো বানান" চাপুন', 'err');
        try { const r = await post(`/api/users/${userId}/reset`, { password: pw }); close(); showPassword(r.username, r.password); after && after(); } catch (err) { errToast(err); }
      });
    },
  });
}
// CEO: every saved login password (asks for the CEO password first)
async function viewPasswords() {
  const pw = prompt('নিশ্চিত করতে আপনার CEO পাসওয়ার্ড দিন'); if (!pw) return;
  let list; try { list = await post('/api/users/passwords', { password: pw }); } catch (e) { return errToast(e); }
  modal({
    title: 'সেভ করা পাসওয়ার্ড', wide: true,
    body: `<p class="small muted">শুধু আপনি দেখতে পাচ্ছেন। কেউ নিজে পাসওয়ার্ড বদলালে এখানে নতুনটা চলে আসে। "জানা নেই" মানে আগের সিস্টেমে সেট — সে পরের বার লগইন করলেই এখানে চলে আসবে, অথবা "পাসওয়ার্ড সেট" দিয়ে নতুন দিন।</p>
      <div class="pwv">${list.map((u) => `<div class="pwv-r"><div><b>${esc(u.name || u.username)}</b><small>${esc(u.username)}${u.passSetAt ? ` · ${u.passSetBy === 'self' ? 'নিজে বদলেছে' : 'CEO সেট'} ${dateFmt(u.passSetAt)}` : ''}</small></div>
        ${u.password ? `<code data-pw="${esc(u.password)}">••••••</code><button class="btn sm" data-show>দেখুন</button><button class="btn sm" data-cp="${esc(u.username)}">কপি</button>` : '<span class="faint small">জানা নেই</span>'}</div>`).join('')}</div>`,
    onMount: (m) => m.addEventListener('click', (e) => {
      const r = e.target.closest('.pwv-r'); if (!r) return; const code = r.querySelector('code');
      if (e.target.closest('[data-show]')) { const on = code.textContent !== code.dataset.pw; code.textContent = on ? code.dataset.pw : '••••••'; e.target.textContent = on ? 'লুকান' : 'দেখুন'; }
      const cp = e.target.closest('[data-cp]'); if (cp) navigator.clipboard.writeText(`ইউজার: ${cp.dataset.cp}\nপাসওয়ার্ড: ${code.dataset.pw}`).then(() => toast('কপি হয়েছে', 'ok'));
    }),
  });
}
const MERGE_NAMES = { members: 'মেম্বার', clients: 'ক্লায়েন্ট', sales: 'সেল', payments: 'পেমেন্ট', refunds: 'রিফান্ড', expenses: 'খরচ', burns: 'অ্যাড বার্ন', leads: 'লিড', tasks: 'টাস্ক', followups: 'ফলোআপ', offers: 'অফার' };
function mergeTeam(t) {
  const others = S.teams.filter((x) => x._id !== t._id && x.active !== false && x.kind !== 'ceo');
  const first = (S.today || new Date().toISOString().slice(0, 10)).slice(0, 8) + '01';
  modal({
    title: `${t.name} — অন্য টিমে মার্জ`,
    body: `<form id="mgf" class="form-grid"><label class="field">কোন টিমে যোগ হবে<select name="into">${others.map((x) => `<option value="${x._id}">${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field">কোন তারিখ থেকের সেল যাবে<input type="date" name="since" value="${first}"></label></form>
      <div id="mgp" class="small muted" style="margin-top:12px">লোড হচ্ছে…</div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok disabled>মার্জ করুন</button>',
    onMount: (m, close) => {
      const f = m.querySelector('#mgf'); const box = m.querySelector('#mgp'); const ok = m.querySelector('[data-ok]');
      const body = () => ({ into: f.into.value, since: f.since.value });
      const preview = async () => {
        ok.disabled = true; box.textContent = 'হিসাব হচ্ছে…';
        try {
          const r = await post('/api/teams/' + t._id + '/merge', body());
          const extra = Object.entries(r.counts).filter(([k]) => !['members', 'sales'].includes(k) && MERGE_NAMES[k]).map(([k, n]) => `${n}টা ${MERGE_NAMES[k]}`);
          box.innerHTML = `<div class="card" style="padding:12px 14px;margin:0"><b>${esc(r.from)} → ${esc(r.into)}</b>
            <ul style="margin:8px 0 0 18px;line-height:1.8">
              <li>মেম্বার যাবে: <b>${esc(r.members.join(', ') || 'কেউ নেই')}</b></li>
              <li>${dateFmt(r.since)} থেকের সেল: <b>${r.sales}টা · ${tk(r.salesAmount)}</b></li>
              ${extra.length ? `<li>সাথে যাবে: ${esc(extra.join(', '))}</li>` : ''}
              ${r.targets ? `<li>এই মাসের টার্গেট ${esc(r.into)}-এর টার্গেটের সাথে যোগ হবে</li>` : ''}
              ${r.budgets ? `<li>অ্যাড বাজেট ${esc(r.into)}-এর বাজেটের সাথে যোগ হবে</li>` : ''}
              <li>${esc(r.from)} টিম তালিকা থেকে সরে যাবে${r.logins.length ? `, লগইন <b>${esc(r.logins.join(', '))}</b> বন্ধ হবে — এখন থেকে ${esc(r.into)}-এর লগইনে কাজ করবে` : ''}</li>
              <li class="muted">আগের মাসের হিসাব রিপোর্টে "${esc(r.from)} (পুরনো)" নামে থাকবে। দরকার হলে পরে মার্জ বাতিল করা যাবে।</li>
            </ul></div>`;
          ok.disabled = false;
        } catch (e) { box.textContent = e.message || 'হিসাব করা যায়নি'; }
      };
      f.onchange = preview; preview();
      ok.onclick = (ev) => withBusy(ev.target, async () => {
        try { const r = await post('/api/teams/' + t._id + '/merge', { ...body(), confirm: true }); close(); toast(`${r.from} এখন ${r.into}-এর সাথে`, 'ok'); refresh(); } catch (e) { errToast(e); }
      });
    },
  });
}
export async function teamsPage(el) {
  const users = await get('/api/users');
  const pwInfo = (u) => `${u.resetRequestedAt ? '<span class="chip bad">পাসওয়ার্ড ভুলে গেছে</span> ' : ''}<span class="muted">${u.passSetAt ? `পাসওয়ার্ড ${u.passSetBy === 'self' ? 'নিজে বদলেছে' : 'CEO সেট করেছেন'} · ${dateFmt(u.passSetAt)}` : 'পাসওয়ার্ড আগের সিস্টেমে সেট'}</span>`;
  const html = `<div class="page-head"><div><h1>টিম ও লগইন</h1><p>প্রতিটা টিমের একটা লগইন। মেম্বার যোগ/বাদ, টিম বদল, পাসওয়ার্ড সেট এখান থেকে।</p></div>
    <div class="row"><button class="btn" data-act="viewPw">${icon('key')} সব পাসওয়ার্ড দেখুন</button><button class="btn primary" data-act="addTeam">${icon('plus')} নতুন টিম</button></div></div>
  <div class="tm-grid">${S.teams.filter((t) => t.active !== false || !t.merge).map((t) => {
    const u = users.find((x) => x.teamId === t._id);
    const mem = S.members.filter((m) => m.teamId === t._id);
    const act = mem.filter((m) => m.active !== false).length;
    return `<div class="card tm-card ${t.active === false ? 'off' : ''}" style="--tc:${t.color}">
      <div class="tm-head"><span class="tm-mark">${esc((t.name || '?').replace(/^Team\s+/i, '').trim()[0] || '?')}</span>
        <div class="grow"><h2>${esc(t.name)}</h2><div class="tm-sub">${t.mode === 'shared' ? 'শেয়ার্ড টিম' : 'ইন্ডিভিজুয়াল টিম'} · ${act} জন মেম্বার${t.active === false ? ' · নিষ্ক্রিয়' : ''}</div></div>
        <button class="btn sm icon" data-act="editTeam" data-id="${t._id}" title="টিম এডিট">${icon('edit')}</button></div>
      ${u ? `<div class="tm-login">
          <div><span>লগইন আইডি</span><b>${esc(u.username)}</b></div>
          <div><span>অবস্থা</span><b class="tm-st ${u.active ? 'on' : 'off'}">${u.active ? 'চালু' : 'বন্ধ'}</b></div>
          <div><span>শেষ লগইন</span><b>${u.lastLogin ? timeAgo(u.lastLogin) : 'কখনো না'}</b></div>
          <div class="tm-pw"><span>পাসওয়ার্ড</span>${pwInfo(u)}</div>
          <div class="tm-acts"><button class="btn sm ${u.resetRequestedAt ? 'primary' : ''}" data-act="reset" data-id="${u._id}" data-user="${esc(u.username)}">${icon('key')} পাসওয়ার্ড সেট</button><button class="btn sm" data-act="toggleUser" data-id="${u._id}" data-on="${u.active ? 1 : 0}">${u.active ? 'লগইন বন্ধ' : 'চালু করুন'}</button></div>
        </div>` : t.kind === 'ceo' ? '<div class="tm-note">CEO লগইন দিয়েই এই টিমে সেল এন্ট্রি দিন।</div>' : ''}
      <div class="tm-mem">${mem.map(memberCard).join('') || '<div class="small muted">কোনো মেম্বার নেই</div>'}</div>
      <button class="btn sm ghost tm-add" data-act="addMember" data-team="${t._id}">${icon('plus')} মেম্বার যোগ করুন</button></div>`;
  }).join('')}
  ${S.teams.filter((t) => t.merge).map((t) => `<div class="card tm-card off" style="--tc:${t.color}"><div class="tm-head"><span class="tm-mark">${esc((t.name || '?').replace(/^Team\s+/i, '').trim()[0] || '?')}</span>
    <div class="grow"><h2>${esc(t.name)}</h2><div class="tm-sub">${esc(t.merge.intoName || '')}-এ মার্জ করা · ${dateFmt(t.merge.since)} থেকে</div></div></div>
    <p class="small muted">মেম্বার, ক্লায়েন্ট আর ${dateFmt(t.merge.since)} থেকের সেল এখন ${esc(t.merge.intoName || '')}-এ। আগের মাসের হিসাব রিপোর্টে "${esc(t.name)} (পুরনো)" নামে আছে।</p>
    <button class="btn sm" data-act="unmerge" data-id="${t._id}">মার্জ বাতিল করে আলাদা করুন</button></div>`).join('')}
  <div class="card tm-card"><div class="tm-head"><span class="tm-mark" style="--tc:#18191B">${icon('shield')}</span><div class="grow"><h2>অন্যান্য লগইন</h2><div class="tm-sub">CEO আর Accounts</div></div></div>
    ${users.filter((u) => !u.teamId).map((u) => `<div class="tm-other"><span class="avatar">${icon(u.role === 'ceo' ? 'shield' : 'card')}</span><div class="grow"><b>${esc(u.name)}</b><div class="small muted">${esc(u.username)} · ${u.role === 'ceo' ? 'CEO' : 'Accounts — পেমেন্ট ভেরিফাই, রিফান্ড, বোনাস'}</div>${u.role !== 'ceo' ? `<div class="tiny" style="margin-top:3px">${pwInfo(u)}</div>` : ''}</div>${u.role !== 'ceo' ? `<button class="btn sm ${u.resetRequestedAt ? 'primary' : ''}" data-act="reset" data-id="${u._id}" data-user="${esc(u.username)}">${icon('key')} পাসওয়ার্ড সেট</button>` : ''}</div>`).join('')}</div></div>`;
  mount(el, html, {
    addTeam: () => modal({
      title: 'নতুন টিম',
      body: `<form id="tf" class="form-grid"><label class="field">টিমের নাম<input name="name" placeholder="Team Delta" required></label><label class="field">লগইন ইউজারনেম (ইংরেজি)<input name="username" placeholder="delta"></label>
        <label class="field">ধরন<select name="mode"><option value="individual">ইন্ডিভিজুয়াল — কে কোন ক্লায়েন্ট লেখা থাকবে</option><option value="shared">শেয়ার্ড — পুরো টিমের নামে</option></select></label>
        <label class="field">রং<input type="color" name="color" value="#0EA5E9"></label><label class="field full">মেম্বার (কমা দিয়ে)<input name="members" placeholder="নাম ১, নাম ২"></label></form>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>তৈরি করুন</button>',
      onMount: (m, close) => { m.querySelector('[data-ok]').onclick = async () => { try { const d = formData(m.querySelector('#tf')); const r = await post('/api/teams', { ...d, members: d.members.split(',') }); close(); await refresh(); showPassword(r.login.username, r.login.password); } catch (e) { errToast(e); } }; },
    }),
    editTeam: (b) => {
      const t = teamById(b.dataset.id);
      modal({
        title: 'টিম এডিট',
        body: `<form id="tf" class="form-grid"><label class="field">নাম<input name="name" value="${esc(t.name)}"></label><label class="field">রং<input type="color" name="color" value="${t.color}"></label>
          <label class="field full">ধরন<select name="mode"><option value="individual" ${t.mode === 'individual' ? 'selected' : ''}>ইন্ডিভিজুয়াল</option><option value="shared" ${t.mode === 'shared' ? 'selected' : ''}>শেয়ার্ড</option></select></label>
          <label class="row full"><input type="checkbox" name="active" ${t.active !== false ? 'checked' : ''}> সক্রিয়</label></form>`,
        foot: `${t.kind !== 'ceo' && t.active !== false ? `<button class="btn" data-merge style="margin-right:auto">${icon('layers')} অন্য টিমে মার্জ</button>` : ''}<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>`,
        onMount: (m, close) => {
          m.querySelector('[data-ok]').onclick = async () => { try { const f = m.querySelector('#tf'); await put('/api/teams/' + t._id, { ...formData(f), active: f.active.checked }); close(); refresh(); } catch (e) { errToast(e); } };
          const mg = m.querySelector('[data-merge]'); if (mg) mg.onclick = () => { close(); mergeTeam(t); };
        },
      });
    },
    unmerge: async (b) => { const t = teamById(b.dataset.id); if (!(await confirmBox(`${t.name} আবার আলাদা টিম হবে — মেম্বার, ক্লায়েন্ট, সেল আর লগইন আগের মতো ফিরে যাবে। ঠিক আছে?`))) return; try { await post('/api/teams/' + t._id + '/unmerge', {}); toast('আলাদা করা হয়েছে', 'ok'); refresh(); } catch (e) { errToast(e); } },
    reset: (b) => setPwModal(b.dataset.id, b.dataset.user, refresh),
    viewPw: () => viewPasswords(),
    toggleUser: async (b) => { await put('/api/users/' + b.dataset.id, { active: b.dataset.on !== '1' }); refresh(); },
    addMember: (b) => memberForm(null, b.dataset.team),
    editMember: (b) => memberForm(S.members.find((m) => m._id === b.dataset.id)),
    xferMember: (b) => transferMember(S.members.find((m) => m._id === b.dataset.id)),
    unxfer: async (b) => {
      const m = S.members.find((x) => x._id === b.dataset.id); const t = lastXfer(m);
      if (!(await confirmBox(`${m.name}-কে আবার ${t.fromName}-এ ফেরত পাঠাবেন? তার সাথে যাওয়া সেল, ক্লায়েন্ট, লিডও ফিরবে।`))) return;
      try { const r = await post('/api/members/' + m._id + '/untransfer'); toast(`${m.name} আবার ${r.into}-এ`, 'ok'); refresh(); } catch (e) { errToast(e); }
    },
  });
}

// ======================= VENDORS =======================
export async function vendorsPage(el) {
  const vendors = S.vendors;
  const rate = S.settings.clientRate;
  const html = `<div class="page-head"><div><h1>ভ্যান্ডর ও ডলার রেট</h1><p>যে রেটে ডলার কিনছেন সেটা এখানে। টিম শুধু ভ্যান্ডরের নাম দেখে, রেট দেখে না। ক্লায়েন্ট রেট এখন ৳${rate}।</p></div>
    <button class="btn primary" data-act="add">${icon('plus')} নতুন ভ্যান্ডর</button></div>
  <div class="grid g2">${vendors.map((v) => `<div class="card"><div class="card-head"><h2>${esc(v.name)}</h2><span class="chip accent">আজকের রেট ৳${v.currentRate}</span></div>
    <div class="small muted">প্রতি ডলারে মার্জিন: ৳${(rate - v.currentRate).toFixed(2)} (${(((rate - v.currentRate) / rate) * 100).toFixed(1)}%)</div>
    <table class="t" style="margin-top:10px"><thead><tr><th>কবে থেকে</th><th class="num">রেট</th></tr></thead><tbody>${[...(v.rates || [])].reverse().map((r) => `<tr><td>${dateFmt(r.from)}</td><td class="num">৳${r.rate}</td></tr>`).join('')}</tbody></table>
    <form class="row" data-rate="${v._id}" style="margin-top:12px"><input type="number" step="0.01" name="rate" placeholder="নতুন রেট ৳" style="width:130px" required><input type="date" name="from" value="${S.today}" style="width:auto"><button class="btn">রেট আপডেট</button></form>
    <div class="tiny faint" style="margin-top:6px">পুরানো সেলের হিসাব পুরানো রেটেই থাকবে। খরচে এই ভ্যান্ডরকে টাকা দিলে ডলার এই রেটে নিজে থেকে হিসাব হয়।</div>
    <form class="row" data-kw="${v._id}" style="margin-top:12px"><input name="keywords" value="${esc(v.keywords || '')}" placeholder="স্ক্রিনশট চেনার শব্দ: যেমন shopperg, শপারজি, 017xxxxxxxx" style="flex:1;min-width:0"><button class="btn sm">সেভ</button></form></div>`).join('') || '<div class="card empty"><div class="big">💵</div>এখনো কোনো ভ্যান্ডর নেই। ডলার সেলের আগে অন্তত একটা যোগ করুন।</div>'}</div>
  ${unitSection()}`;
  mount(el, html, {
    addUnit: () => unitForm(null),
    editUnit: (b) => unitForm(S.services.find((x) => x._id === b.dataset.id)),
    add: () => modal({
      title: 'নতুন ভ্যান্ডর', body: `<form id="vf" class="form-grid"><label class="field">নাম<input name="name" required></label><label class="field">কেনার রেট (৳/$)<input name="rate" type="number" step="0.01" required></label><label class="field full">নোট<input name="note" placeholder="যোগাযোগ, পেমেন্ট মাধ্যম…"></label></form>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
      onMount: (m, close) => { m.querySelector('[data-ok]').onclick = async () => { try { await post('/api/vendors', formData(m.querySelector('#vf'))); close(); refresh(); } catch (e) { errToast(e); } }; },
    }),
  }, (root) => {
    root.querySelectorAll('[data-rate]').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault(); try { await post(`/api/vendors/${f.dataset.rate}/rate`, formData(f)); toast('রেট আপডেট হয়েছে', 'ok'); refresh(); } catch (err) { errToast(err); }
    }));
    root.querySelectorAll('[data-kw]').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault(); try { await put(`/api/vendors/${f.dataset.kw}`, formData(f)); toast('সেভ হয়েছে — এই শব্দ থাকলে স্ক্রিনশট এই ভ্যান্ডরের ধরা হবে', 'ok'); refresh(); } catch (err) { errToast(err); }
    }));
  });
}

// ---------- panel services: likes / followers / reviews ----------
const UNIT_PRESETS = [
  ['Facebook Page Like', 'লাইক', 1000], ['Facebook Follower', 'ফলোয়ার', 1000], ['Facebook Page Review', 'রিভিউ', 1],
  ['Google Map Review', 'রিভিউ', 1], ['Facebook Page Verified', 'পেজ', 1], ['Instagram Follower', 'ফলোয়ার', 1000],
];
function unitSection() {
  const list = S.services.filter((x) => x.pricing === 'unit');
  return `<div class="page-head" style="margin-top:26px"><div><h2 style="margin:0">প্যানেল সার্ভিস ও রেট</h2><p>পেজ লাইক, ফলোয়ার, রিভিউ, গুগল ম্যাপ রিভিউ, ভেরিফাইড… — প্রতিটার বিক্রির ডিফল্ট দাম আর কোন প্যানেল থেকে কত টাকায় কেনেন সেটা এখানে। টিম শুধু দাম আর প্যানেলের নাম দেখে, কেনার রেট দেখে না।</p></div>
    <button class="btn primary" data-act="addUnit">${icon('plus')} নতুন প্যানেল সার্ভিস</button></div>
  <div class="grid g2">${list.map((x) => {
    const per = x.per || 1;
    return `<div class="card unit-card ${x.active === false ? 'off' : ''}"><div class="card-head"><h2>${esc(x.name)}</h2><button class="btn sm" data-act="editUnit" data-id="${x._id}">${icon('edit')} এডিট</button></div>
      <div class="unit-price"><small>বিক্রির ডিফল্ট দাম</small><b>৳${x.price || 0}</b><span>প্রতি ${per} ${esc(x.unit || '')}</span>${x.active === false ? '<em class="chip">বন্ধ</em>' : ''}</div>
      <table class="t" style="margin-top:10px"><thead><tr><th>প্যানেল</th><th class="num">কেনা (প্রতি ${per})</th><th class="num">মার্জিন</th></tr></thead><tbody>
      ${(x.sources || []).map((src) => { const m = (x.price || 0) - src.rate; return `<tr><td>${esc(src.name)}</td><td class="num">৳${src.rate}</td><td class="num ${m < 0 ? 'neg' : ''}">৳${m.toFixed(0)}${x.price ? ` (${((m / x.price) * 100).toFixed(0)}%)` : ''}</td></tr>`; }).join('') || '<tr><td colspan="3" class="muted small">এখনো কোনো প্যানেল যোগ করা হয়নি</td></tr>'}
      </tbody></table></div>`;
  }).join('') || '<div class="card empty">এখনো কোনো প্যানেল সার্ভিস নেই। "নতুন প্যানেল সার্ভিস" চেপে পেজ লাইক, ফলোয়ার, রিভিউ যোগ করুন।</div>'}</div>`;
}
function unitForm(x) {
  const srcRow = (src = {}) => `<div class="src-row" data-srow><input type="hidden" name="sid" value="${esc(src._id || '')}"><input name="sname" placeholder="প্যানেলের নাম (যেমন SMM Panel A)" value="${esc(src.name || '')}"><input name="srate" type="number" step="0.01" min="0" placeholder="কেনার দাম ৳" value="${src.rate != null ? src.rate : ''}"><button type="button" class="btn icon danger" data-rm title="বাদ">${icon('trash')}</button></div>`;
  modal({
    title: x ? `${esc(x.name)} — এডিট` : 'নতুন প্যানেল সার্ভিস',
    body: `<form id="uf">
      ${x ? '' : `<div class="field">দ্রুত বাছাই<div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap">${UNIT_PRESETS.map(([n, u, p]) => `<button type="button" class="chip" data-preset="${esc(n)}|${esc(u)}|${p}">${esc(n)}</button>`).join('')}</div></div>`}
      <div class="form-grid" style="margin-top:12px">
        <label class="field">সার্ভিসের নাম<input name="name" value="${esc(x ? x.name : '')}" required></label>
        <label class="field">ক্যাটাগরি<input name="category" value="${esc(x ? x.category : 'Social Growth')}"></label>
        <label class="field">কিসের হিসাব (একক)<input name="unit" value="${esc(x ? x.unit || '' : 'ফলোয়ার')}" placeholder="লাইক / ফলোয়ার / রিভিউ"></label>
        <label class="field">কতগুলোর দাম ধরবেন <span class="hint">যেমন ১০০০ ফলোয়ার = এক প্যাক, রিভিউ হলে ১</span><input name="per" type="number" min="1" value="${x ? x.per || 1 : 1000}"></label>
        <label class="field">বিক্রির ডিফল্ট দাম (৳) <span class="hint">টিম দরকার হলে বদলাতে পারবে</span><input name="price" type="number" step="0.01" min="0" value="${x ? x.price || '' : ''}"></label>
        ${x ? `<label class="field">অবস্থা<select name="active"><option value="1" ${x.active !== false ? 'selected' : ''}>চালু</option><option value="0" ${x.active === false ? 'selected' : ''}>বন্ধ</option></select></label>` : ''}
      </div>
      <div class="field" style="margin-top:14px">কোন প্যানেল থেকে কত টাকায় কেনেন <span class="hint" data-perhint>প্রতি ${x ? x.per || 1 : 1000} এককের কেনা দাম</span></div>
      <div id="srcs">${(x && x.sources && x.sources.length ? x.sources : [{}]).map(srcRow).join('')}</div>
      <button type="button" class="sf-link" data-addsrc>${icon('plus')} আরেকটা প্যানেল</button>
    </form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (m, close) => {
      const f = m.querySelector('#uf');
      f.per.addEventListener('input', () => { m.querySelector('[data-perhint]').textContent = `প্রতি ${f.per.value || 1} এককের কেনা দাম`; });
      m.addEventListener('click', (e) => {
        const pr = e.target.closest('[data-preset]');
        if (pr) { const [n, u, p] = pr.dataset.preset.split('|'); f.name.value = n; f.unit.value = u; f.per.value = p; f.per.dispatchEvent(new Event('input')); f.price.focus(); }
        if (e.target.closest('[data-addsrc]')) m.querySelector('#srcs').insertAdjacentHTML('beforeend', srcRow());
        const rm = e.target.closest('[data-rm]'); if (rm) rm.closest('[data-srow]').remove();
      });
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try {
          const sources = [...m.querySelectorAll('[data-srow]')].map((r) => ({ _id: r.querySelector('[name=sid]').value, name: r.querySelector('[name=sname]').value.trim(), rate: r.querySelector('[name=srate]').value })).filter((r) => r.name);
          const body = { name: f.name.value, category: f.category.value, unit: f.unit.value, per: f.per.value, price: f.price.value, sources, pricing: 'unit' };
          if (!body.name.trim()) throw new Error('নাম দিন');
          if (x) await put('/api/services/' + x._id, { ...body, active: f.active.value === '1' }); else await post('/api/services', body);
          toast('সেভ হয়েছে', 'ok'); close(); refresh();
        } catch (err) { errToast(err); }
      });
    },
  });
}

// ======================= SERVICES =======================
const PRICING_OPTS = [['fixed', 'ফিক্সড দাম (ওয়েব, ডিজাইন, মেকওভার…)'], ['usd', 'ডলার × ফিক্সড রেট'], ['usd_custom', 'ডলার × নিজের রেট (অ্যাড অ্যাকাউন্ট)'], ['unit', 'পরিমাণ × রেট (লাইক/ফলোয়ার/রিভিউ)']];
const costCell = (s) => {
  if (s.pricing !== 'fixed') return `<span class="small muted">${s.pricing === 'unit' ? 'প্যানেল রেট থেকে (ভ্যান্ডর পেজ)' : 'ভ্যান্ডর ডলার রেট থেকে'}</span>`;
  const pct = s.costMode === 'pct';
  return `<div class="costcell"><div class="seg sm" data-cm><button type="button" data-mode="pct" class="${pct ? 'on' : ''}">প্রফিট %</button><button type="button" data-mode="flat" class="${pct ? '' : 'on'}">ফিক্সড খরচ ৳</button></div>
    <input type="hidden" name="costMode" value="${pct ? 'pct' : 'flat'}">
    <div class="cc-in ${pct ? '' : 'hide'}" data-for="pct"><input name="profitPct" type="number" min="0" max="100" value="${s.profitPct != null ? s.profitPct : 70}"><span>% প্রফিট</span></div>
    <div class="cc-in ${pct ? 'hide' : ''}" data-for="flat"><span>৳</span><input name="standardCost" type="number" min="0" value="${s.standardCost || 0}"><span>খরচ</span></div>
    <small class="cc-eg" data-eg></small></div>`;
};
const egText = (tr) => {
  const mode = tr.querySelector('[name=costMode]'); if (!mode) return;
  const eg = tr.querySelector('[data-eg]');
  if (mode.value === 'pct') {
    const p = Math.max(0, Math.min(100, Number(tr.querySelector('[name=profitPct]').value) || 0));
    eg.innerHTML = `যত টাকাতেই বিক্রি হোক, ${p}% প্রফিট · যেমন ৳5,000 → প্রফিট <b>${tk(5000 * p / 100)}</b>, খরচ ${tk(5000 * (100 - p) / 100)}`;
  } else {
    const c = Number(tr.querySelector('[name=standardCost]').value) || 0;
    eg.innerHTML = `প্রতি সেলে খরচ ${tk(c)} ধরা হবে · ৳5,000 বিক্রি হলে প্রফিট <b>${tk(5000 - c)}</b>`;
  }
};
export async function servicesPage(el) {
  const html = `<div class="page-head"><div><h1>সার্ভিস ও খরচ</h1><p>ডলার সার্ভিসের খরচ ভ্যান্ডর রেট থেকে আসে। ওয়েবসাইট, পেজ মেকওভার, ডিজাইনের মতো ফিক্সড সার্ভিসে <b>প্রফিট %</b> দিন — টিম যত টাকাতেই বিক্রি করুক, প্রফিট সেই % হিসাবে নিজে থেকে বসবে।</p></div>
    <button class="btn primary" data-act="add">${icon('plus')} নতুন সার্ভিস</button></div>
  <div class="card"><div class="table-wrap"><table class="t cards svc-t"><thead><tr><th>সার্ভিস</th><th>ক্যাটাগরি</th><th>দামের ধরন</th><th>খরচ / প্রফিট</th><th>সক্রিয়</th><th></th></tr></thead><tbody>
    ${S.services.map((s) => `<tr data-svc="${s._id}"><td data-l="সার্ভিস"><input name="name" value="${esc(s.name)}"></td><td data-l="ক্যাটাগরি"><input name="category" value="${esc(s.category)}" style="max-width:140px"></td>
      <td data-l="ধরন"><select name="pricing" style="max-width:190px">${PRICING_OPTS.map(([k, l]) => `<option value="${k}" ${s.pricing === k ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td data-l="খরচ / প্রফিট">${costCell(s)}</td>
      <td data-l="সক্রিয়"><input type="checkbox" name="active" ${s.active !== false ? 'checked' : ''}></td><td><button class="btn sm" data-act="save" data-id="${s._id}">সেভ</button></td></tr>`).join('')}
  </tbody></table></div></div>`;
  mount(el, html, {
    save: async (b) => {
      const tr = b.closest('tr'); const v = (n) => tr.querySelector(`[name=${n}]`);
      const svc = S.services.find((x) => x._id === b.dataset.id) || {};
      const body = { name: v('name').value, category: v('category').value, pricing: v('pricing').value, active: v('active').checked };
      if (v('costMode')) {
        Object.assign(body, { costMode: v('costMode').value, profitPct: v('profitPct').value, standardCost: v('standardCost').value });
        const changed = body.costMode !== (svc.costMode || 'flat') || Number(body.profitPct) !== Number(svc.profitPct ?? 70) || Number(body.standardCost) !== Number(svc.standardCost || 0);
        if (changed && body.pricing === 'fixed') body.applyPast = await confirmBox(`<b>${esc(body.name)}</b>-এর নতুন খরচ/প্রফিটের হিসাব কি আগের সেলগুলোতেও বসাবেন?<br><span class="small muted">"না" দিলে শুধু এখন থেকে নতুন সেলে বসবে।</span>`, 'হ্যাঁ, আগের সেলেও বসান');
      }
      const out = await put('/api/services/' + b.dataset.id, body);
      toast(out.updated ? `সেভ হয়েছে · ${out.updated}টা আগের সেলের প্রফিট আপডেট হলো` : 'সেভ হয়েছে', 'ok'); refresh();
    },
    add: () => modal({
      title: 'নতুন সার্ভিস',
      body: `<form id="sf" class="form-grid"><label class="field">নাম<input name="name" required placeholder="যেমন পেজ মেকওভার"></label><label class="field">ক্যাটাগরি<input name="category" list="cats"><datalist id="cats">${[...new Set(S.services.map((s) => s.category))].map((c) => `<option>${esc(c)}</option>`).join('')}</datalist></label>
        <label class="field">দামের ধরন<select name="pricing">${PRICING_OPTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <div class="field full" id="nsCost">${costCell({ pricing: 'fixed', costMode: 'pct', profitPct: 70 })}</div></form>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
      onMount: (m, close) => {
        const f = m.querySelector('#sf'); const box = m.querySelector('#nsCost');
        wireCost(m); egText(box);
        f.pricing.onchange = () => box.classList.toggle('hide', f.pricing.value !== 'fixed');
        m.querySelector('[data-ok]').onclick = async () => { try { await post('/api/services', formData(f)); close(); refresh(); } catch (e) { errToast(e); } };
      },
    }),
  }, (root) => { wireCost(root); root.querySelectorAll('tr[data-svc]').forEach(egText); });
}
function wireCost(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cm] [data-mode]'); if (!b) return;
    const cell = b.closest('.costcell');
    cell.querySelector('[name=costMode]').value = b.dataset.mode;
    cell.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
    cell.querySelectorAll('.cc-in').forEach((x) => x.classList.toggle('hide', x.dataset.for !== b.dataset.mode));
    egText(cell.closest('tr') || cell.parentElement);
  });
  root.addEventListener('input', (e) => { if (e.target.closest('.costcell')) egText(e.target.closest('tr') || e.target.closest('.costcell').parentElement); });
}

// ======================= ACTIVITY =======================
export async function activityPage(el) {
  const list = await get('/api/activity?limit=500');
  const html = `<div class="page-head"><div><h1>অ্যাক্টিভিটি লগ</h1><p>কে, কখন, কী করেছে — শেষ ৫০০টা কাজ</p></div></div>
  <div class="card"><div class="toolbar"><div class="search grow">${icon('search')}<input id="q" placeholder="খুঁজুন"></div></div><div id="rows"></div></div>`;
  mount(el, html, {}, (root) => {
    const draw = () => {
      const q = root.querySelector('#q').value.toLowerCase();
      root.querySelector('#rows').innerHTML = list.filter((a) => !q || (a.summary + a.who).toLowerCase().includes(q)).map((a) => `<div class="list-item"><span class="avatar" style="width:32px;height:32px;font-size:.8em">${esc((a.who || '?').slice(0, 2))}</span><div class="grow"><div>${esc(a.summary)}</div><div class="tiny muted">${esc(a.who)} · ${timeAgo(a.at)}</div></div><span class="chip">${esc(a.action)}</span></div>`).join('') || '<div class="empty">কিছু নেই</div>';
    };
    root.querySelector('#q').addEventListener('input', draw); draw();
  });
}

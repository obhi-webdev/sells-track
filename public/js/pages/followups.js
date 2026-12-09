// Lead room → ফলো-আপ: staff upload conversation screenshots of old-client follow-ups.
// The number is read from the picture (AI when a key is set, else on-device OCR), each one is saved
// separately with its screenshot, and the CEO verifies them (valid → counts for the ৳ incentive).
import { S, get, post, put, del, qs, esc, icon, ibox, mount, modal, confirmBox, toast, errToast, withBusy, isCeo, isStaff, teamById, dateFmt, timeAgo } from '../ui.js';
import { extractPhones, normPhone } from './leads.js';
import { shrink } from './expense-scan.js';

const CH = { whatsapp: ['whatsapp', 'WhatsApp'], messenger: ['chat', 'Messenger'], call: ['call', 'কল'], other: ['more', 'অন্যান্য'] };
const chLabel = (k) => (CH[k] ? `${icon(CH[k][0], 'ico xs')} ${CH[k][1]}` : '');
const ST = { pending: ['যাচাই বাকি', 'warn'], valid: ['Valid', 'good'], invalid: ['Invalid', 'bad'] };

export function memberSelect(teamId, sel) {
  const list = S.members.filter((m) => m.teamId === teamId && m.active !== false);
  if (sel === undefined) sel = localStorage.getItem('mst.lastMember') || '';
  if (!list.some((m) => m._id === sel)) sel = list.length === 1 ? list[0]._id : '';
  return `<option value="">— নাম বাছাই করুন —</option>` + list.map((m) => `<option value="${m._id}" ${m._id === sel ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
}
export const rememberMember = (id) => { try { if (id) localStorage.setItem('mst.lastMember', id); } catch { /* ignore */ } };

// ---------- on-device OCR fallback ----------
let tessP = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tessP) {
    tessP = new Promise((res, rej) => {
      const add = (src, next) => { const s = document.createElement('script'); s.src = src; s.onload = () => res(window.Tesseract); s.onerror = () => (next ? add(next) : (tessP = null, rej(new Error('স্ক্রিনশট পড়ার টুল লোড হয়নি')))); document.head.appendChild(s); };
      add('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
    });
  }
  return tessP;
}
const guessChannel = (t) => (/whats\s?app|end-to-end|last seen|online/i.test(t) ? 'whatsapp' : /messenger|facebook|active now|sent|seen by/i.test(t) ? 'messenger' : /call|incoming|outgoing|missed|dialed|mins?\b|secs?\b/i.test(t) ? 'call' : 'other');

async function readFollowup(file, dataUrl, onStep) {
  onStep('AI দিয়ে পড়ছি…');
  try {
    const r = await post('/api/followups/scan', { dataUrl });
    if (r.ai) return { phones: r.phones || [], name: r.name || '', pageName: r.pageName || '', channel: r.channel || 'other', summary: r.summary || '', twoWay: r.twoWay, via: 'ai' };
  } catch { /* fall back */ }
  onStep('ছবি থেকে লেখা পড়ছি…');
  try {
    const T = await loadTesseract();
    const { data } = await T.recognize(file, 'eng', { logger: (m) => { if (m.status === 'recognizing text') onStep(`পড়ছি ${Math.round(m.progress * 100)}%`); } });
    const text = data.text || '';
    return { phones: extractPhones(text), name: '', pageName: '', channel: guessChannel(text), summary: '', twoWay: null, via: 'ocr' };
  } catch { return { phones: [], name: '', channel: 'other', summary: '', twoWay: null, via: 'none' }; }
}

// ======================= PAGE =======================
export async function followupsPage(el, tabsHtml) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/followups' + qs({ teamId }));
  const canAdd = S.user.role !== 'accounts';
  const counts = { all: list.length, pending: list.filter((f) => f.status === 'pending').length, valid: list.filter((f) => f.status === 'valid').length, invalid: list.filter((f) => f.status === 'invalid').length };
  const todayN = list.filter((f) => f.createdAt && new Date(Date.parse(f.createdAt) + 6 * 36e5).toISOString().slice(0, 10) === S.today).length;
  const html = `${tabsHtml}
  <div class="page-head"><div><h1>ফলো-আপ</h1><p>পুরাতন / নিষ্ক্রিয় ক্লায়েন্টের সাথে কথার স্ক্রিনশট দিন — নাম্বার নিজে থেকে বের হয়ে আলাদা আলাদা সেভ হবে, CEO যাচাই করবেন</p></div>
    ${canAdd ? `<button class="btn primary" data-act="add">${icon('upload')} স্ক্রিনশট জমা দিন</button>` : ''}</div>
  <div class="lr-kpis">
    <div class="lr-kpi"><small>আজ জমা</small><b>${todayN}</b></div>
    <div class="lr-kpi warm"><small>যাচাই বাকি</small><b>${counts.pending}</b></div>
    <div class="lr-kpi won"><small>Valid</small><b>${counts.valid}</b></div>
    <div class="lr-kpi"><small>Invalid</small><b>${counts.invalid}</b></div>
  </div>
  ${canAdd ? `<label class="fu-drop" id="fuDrop"><input type="file" accept="image/*" multiple hidden id="fuFiles">${ibox('image')}<b>কনভারসেশনের স্ক্রিনশট এখানে ছাড়ুন, বেছে নিন বা Ctrl+V</b><small>WhatsApp / Messenger চ্যাট বা কল লগ — একসাথে অনেকগুলো দেওয়া যাবে</small></label>` : ''}
  <div class="card lr-card">
    <div class="lr-tools"><div class="search grow">${icon('search')}<input id="fq" placeholder="নাম্বার বা নাম দিয়ে খুঁজুন"></div>
      <div class="lr-tabs" id="ftabs">${[['', 'সব', counts.all], ['pending', 'যাচাই বাকি', counts.pending], ['valid', 'Valid', counts.valid], ['invalid', 'Invalid', counts.invalid]].map(([k, l, n]) => `<button data-f="${k}" class="${k === (isCeo() && counts.pending ? 'pending' : '') ? 'on' : ''}">${l} <i>${n}</i></button>`).join('')}</div></div>
    <div id="frows" class="fu-list"></div>
  </div>`;
  mount(el, html, { add: () => document.getElementById('fuFiles').click() }, (root) => {
    let f = isCeo() && counts.pending ? 'pending' : ''; const q = root.querySelector('#fq'); const box = root.querySelector('#frows');
    const draw = () => {
      const s = q.value.trim().toLowerCase(); const sd = s.replace(/\D/g, '');
      const rows = list.filter((x) => (!f || x.status === f) && (!s || [x.name, x.pageName, x.note, x.memberName].join(' ').toLowerCase().includes(s) || (sd.length >= 3 && x.phone.replace(/\D/g, '').includes(sd))));
      box.innerHTML = rows.length ? rows.map((x) => `<div class="fu-row ${x.status}" data-id="${x._id}">
          <button class="fu-thumb" data-shot="${x._id}" title="স্ক্রিনশট দেখুন">${icon('image')}</button>
          <div class="grow"><b>${esc(x.phone)}</b> ${x.name ? `<span class="muted">· ${esc(x.name)}</span>` : ''}
            <small>${chLabel(x.channel)} · ${esc(x.memberName || x.byName || '')}${isStaff() ? ` · ${esc(x.teamName)}` : ''} · ${timeAgo(x.createdAt)}</small>
            ${x.note || x.aiSummary ? `<p>${esc(x.note || x.aiSummary)}</p>` : ''}${x.aiTwoWay === false ? `<small class="fu-ai-warn">${icon('alert', 'ico xs')} AI: ক্লায়েন্টের উত্তর তেমন দেখা যাচ্ছে না</small>` : ''}
            ${x.reviewNote ? `<small class="faint">CEO: ${esc(x.reviewNote)}</small>` : ''}</div>
          <span class="chip ${ST[x.status][1]}">${ST[x.status][0]}</span>
          <div class="fu-acts">${isCeo() ? `<button class="btn sm ${x.status === 'valid' ? 'primary' : ''}" data-st="valid" title="Valid">${icon('check')}</button><button class="btn sm ${x.status === 'invalid' ? 'danger' : ''}" data-st="invalid" title="Invalid">${icon('x')}</button>` : ''}
            ${(isCeo() || x.status === 'pending') && S.user.role !== 'accounts' ? `<button class="btn sm ghost icon" data-rm title="মুছুন">${icon('trash')}</button>` : ''}</div>
        </div>`).join('') : `<div class="empty">${list.length ? 'এই ফিল্টারে কিছু নেই' : 'এখনো কোনো ফলো-আপ জমা হয়নি'}</div>`;
    };
    root.querySelector('#ftabs').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; root.querySelectorAll('#ftabs button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    q.addEventListener('input', draw);
    box.addEventListener('click', async (e) => {
      const row = e.target.closest('[data-id]'); if (!row) return;
      const x = list.find((y) => y._id === row.dataset.id);
      if (e.target.closest('[data-shot]')) return showShot(x);
      const stb = e.target.closest('[data-st]');
      if (stb) {
        const status = x.status === stb.dataset.st ? 'pending' : stb.dataset.st;
        let reviewNote = '';
        if (status === 'invalid') { reviewNote = prompt('কেন Invalid? (শুধু সালাম, উত্তর নেই, Active client…)') || ''; }
        try { Object.assign(x, await put('/api/followups/' + x._id, { status, reviewNote })); toast(status === 'valid' ? 'Valid করা হয়েছে' : status === 'invalid' ? 'Invalid করা হয়েছে' : 'আবার যাচাই বাকি', 'ok'); draw(); } catch (err) { errToast(err); }
        return;
      }
      if (e.target.closest('[data-rm]')) { if (await confirmBox('এই ফলো-আপ মুছে ফেলবেন?')) { try { await del('/api/followups/' + x._id); list.splice(list.indexOf(x), 1); draw(); } catch (err) { errToast(err); } } }
    });
    draw();
    if (!canAdd) return;
    const fi = root.querySelector('#fuFiles'); const drop = root.querySelector('#fuDrop');
    fi.addEventListener('change', () => { const files = [...fi.files]; fi.value = ''; if (files.length) openUpload(files); });
    ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
    drop.addEventListener('drop', (e) => { e.preventDefault(); const files = [...e.dataTransfer.files].filter((x) => x.type.startsWith('image/')); if (files.length) openUpload(files); });
    const onPaste = (e) => { if (!root.isConnected) return document.removeEventListener('paste', onPaste); if (document.querySelector('.overlay')) return; const files = [...((e.clipboardData || {}).files || [])].filter((x) => x.type.startsWith('image/')); if (files.length) { e.preventDefault(); openUpload(files); } };
    document.addEventListener('paste', onPaste);
  });
}

async function showShot(x) {
  const m = modal({ title: `${esc(x.phone)} — স্ক্রিনশট`, body: '<div class="empty">লোড হচ্ছে…</div>' });
  try { const { dataUrl } = await get(`/api/followups/${x._id}/shot`); m.querySelector('.modal-body').innerHTML = `<img src="${dataUrl}" alt="" class="fu-big">${x.note ? `<p style="margin-top:10px">${esc(x.note)}</p>` : ''}`; } catch (e) { m.querySelector('.modal-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

// ---------- upload: one card per screenshot, each read on its own ----------
function openUpload(files) {
  let teamId = isStaff() ? S.team || (S.teams.find((t) => t.kind === 'sales') || {})._id : S.user.teamId;
  const items = files.slice(0, 20).map((file, i) => ({ i, file, url: URL.createObjectURL(file), state: 'reading', step: 'অপেক্ষা…', phones: [], phone: '', name: '', pageName: '', channel: 'other', note: '', summary: '', twoWay: null }));
  const m = modal({
    title: `ফলো-আপ জমা (${items.length}টা স্ক্রিনশট)`, wide: true,
    body: `<div class="fu-up">
      <div class="form-grid">
        ${isCeo() ? `<label class="field">টিম<select id="fuTeam">${S.teams.filter((t) => t.active !== false).map((t) => `<option value="${t._id}" ${t._id === teamId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}
        <label class="field">কে ফলো-আপ করেছেন <span class="hint">ইনসেনটিভ এই নামে</span><select id="fuMem">${memberSelect(teamId)}</select></label>
      </div>
      <p class="small muted">Valid হতে হলে: সালাম দিয়ে শুরু, ক্লায়েন্টের সাথে অর্থবহ দুই দিকের কথা। শুধু Hi/সালাম বা উত্তর না পেলে Invalid। একই ক্লায়েন্ট একবারই গণ্য।</p>
      <div id="fuCards" class="fu-cards"></div>
    </div>`,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" id="fuSave" disabled>সব জমা দিন</button>`,
    onMount: (root) => {
      root.addEventListener('change', (e) => {
        if (e.target.id === 'fuTeam') { teamId = e.target.value; root.querySelector('#fuMem').innerHTML = memberSelect(teamId); }
      });
    },
  });
  const cards = m.querySelector('#fuCards'); const save = m.querySelector('#fuSave');
  const card = (it) => `<div class="fu-card ${it.state}" data-i="${it.i}">
      <img src="${it.url}" alt="" data-zoom>
      <div class="fu-card-b">
        ${it.state === 'reading' ? `<div class="fu-reading"><span class="spin"></span>${esc(it.step)}</div>` : it.state === 'done' ? `<div class="fu-done">${icon('checkCircle')} জমা হয়েছে</div>` : `
        ${it.phones.length > 1 ? `<div class="fu-ph-pick">${it.phones.map((p) => `<button type="button" class="chip ${p === it.phone ? 'on' : ''}" data-ph="${esc(p)}">${esc(p)}</button>`).join('')}</div>` : ''}
        <label class="field">ক্লায়েন্টের নাম্বার *<input data-k="phone" value="${esc(it.phone)}" inputmode="tel" placeholder="${it.phones.length ? '' : 'নাম্বার পাওয়া যায়নি — লিখে দিন'}"></label>
        <div class="form-grid">
          <label class="field">নাম<input data-k="name" value="${esc(it.name)}"></label>
          <label class="field">মাধ্যম<select data-k="channel">${Object.entries(CH).map(([k, [, l]]) => `<option value="${k}" ${it.channel === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        </div>
        <label class="field">কী কথা হলো <span class="hint">সংক্ষেপে</span><textarea data-k="note" rows="2" placeholder="যেমন আগে Ads চালাতেন, বাজেট কম ছিল — নতুন প্যাকেজে আগ্রহী">${esc(it.note || it.summary)}</textarea></label>
        ${it.twoWay === false ? `<small class="fu-ai-warn">${icon('alert', 'ico xs')} AI: ক্লায়েন্টের উত্তর তেমন দেখা যাচ্ছে না — Invalid হতে পারে</small>` : ''}
        ${it.err ? `<small class="fu-err">${esc(it.err)}</small>` : ''}
        <div class="row" style="gap:6px"><button type="button" class="btn sm primary" data-one>জমা দিন</button><button type="button" class="btn sm ghost" data-skip>বাদ দিন</button></div>`}
      </div></div>`;
  const paint = (it) => { const old = cards.querySelector(`[data-i="${it.i}"]`); const tmp = document.createElement('div'); tmp.innerHTML = card(it); if (old) old.replaceWith(tmp.firstElementChild); else cards.appendChild(tmp.firstElementChild); updSave(); };
  const updSave = () => { const n = items.filter((x) => x.state === 'ready').length; save.disabled = !n; save.textContent = n ? `${n}টা জমা দিন` : 'সব জমা দিন'; };
  items.forEach(paint);
  cards.addEventListener('input', (e) => { const c = e.target.closest('[data-i]'); const k = e.target.dataset.k; if (c && k) items[c.dataset.i][k] = e.target.value; });
  cards.addEventListener('change', (e) => { const c = e.target.closest('[data-i]'); const k = e.target.dataset.k; if (c && k) items[c.dataset.i][k] = e.target.value; });
  const submit = async (it) => {
    const memberId = m.querySelector('#fuMem').value;
    if (!normPhone(it.phone)) { it.err = 'সঠিক ফোন নাম্বার দিন'; paint(it); return false; }
    try {
      await post('/api/followups', { teamId, memberId, phone: it.phone, name: it.name, pageName: it.pageName, channel: it.channel, note: it.note, aiSummary: it.summary, aiTwoWay: it.twoWay, dataUrl: it.dataUrl });
      rememberMember(memberId); it.state = 'done'; it.err = ''; paint(it); return true;
    } catch (e) { it.err = e.message; paint(it); return false; }
  };
  cards.addEventListener('click', async (e) => {
    const c = e.target.closest('[data-i]'); if (!c) return; const it = items[c.dataset.i];
    if (e.target.closest('[data-zoom]')) { window.open(it.url, '_blank'); return; }
    const ph = e.target.closest('[data-ph]'); if (ph) { it.phone = ph.dataset.ph; paint(it); return; }
    if (e.target.closest('[data-skip]')) { it.state = 'skip'; c.remove(); updSave(); return; }
    if (e.target.closest('[data-one]')) await withBusy(e.target.closest('button'), () => submit(it));
  });
  save.onclick = () => withBusy(save, async () => {
    if (!m.querySelector('#fuMem').value && !(await confirmBox('কে ফলো-আপ করেছেন বাছাই করা হয়নি — নাম ছাড়াই জমা দেবেন?', 'হ্যাঁ, জমা দিন'))) return;
    let ok = 0; for (const it of items.filter((x) => x.state === 'ready')) if (await submit(it)) ok++;
    const left = items.filter((x) => x.state === 'ready').length;
    toast(`${ok}টা ফলো-আপ জমা হয়েছে${left ? ` · ${left}টা ঠিক করতে হবে` : ''}`, ok ? 'ok' : 'err');
    if (!left) { m.close(); window.dispatchEvent(new Event('mst:refresh')); }
  });
  m.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) setTimeout(() => window.dispatchEvent(new Event('mst:refresh')), 0); });
  // read 2 at a time
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const it = items[next++];
      try {
        it.dataUrl = await shrink(it.file, 1600, 0.8);
        const r = await readFollowup(it.file, it.dataUrl, (s) => { it.step = s; const el = cards.querySelector(`[data-i="${it.i}"] .fu-reading`); if (el) el.lastChild.textContent = s; });
        Object.assign(it, { phones: r.phones, phone: r.phones[0] || '', name: r.name, pageName: r.pageName || '', channel: r.channel, summary: r.summary, twoWay: r.twoWay, state: 'ready' });
      } catch (e) { Object.assign(it, { state: 'ready', err: e.message || 'ছবি পড়া যায়নি' }); }
      if (it.state !== 'skip') paint(it);
    }
  };
  worker(); worker();
}

export { dateFmt, teamById };

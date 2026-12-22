// Lead room: quick capture of WhatsApp numbers (paste text or screenshots),
// a clean list with status, last talk and follow-ups, and a talk history per lead.
import { S, get, post, put, del, qs, esc, tk, icon, mount, modal, confirmBox, toast, errToast, withBusy, formData, isCeo, isStaff, teamById, dateFmt } from '../ui.js';
import { openSaleForm } from './sales.js';
import { followupsPage, memberSelect, rememberMember } from './followups.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
export const STAGES = [
  ['new', 'নতুন', '#64748B', 'circleDot'],
  ['talking', 'ওয়ার্ম', '#F59E0B', 'flame'],
  ['proposal', 'হট', '#EF4444', 'zap'],
  ['won', 'ক্লায়েন্ট হয়েছে', '#16A34A', 'checkCircle'],
  ['lost', 'হারিয়েছে', '#94A3B8', 'xCircle'],
];
const stageOf = (k) => STAGES.find((s) => s[0] === k) || STAGES[0];
const toAscii = (s) => String(s || '').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));

// ---------- phone helpers (same rules as the server) ----------
export function normPhone(v) {
  let d = toAscii(v).replace(/[^\d+]/g, '');
  const plus = d.startsWith('+'); d = d.replace(/\D/g, '');
  if (/^(?:88)?01[3-9]\d{8}$/.test(d)) return d.slice(-11);
  if (/^1[3-9]\d{8}$/.test(d)) return '0' + d;
  if (d.length >= 8 && d.length <= 15) return (plus || d.length > 11 ? '+' : '') + d;
  return '';
}
const key = (p) => String(p || '').replace(/\D/g, '').slice(-10);
export function extractPhones(text) {
  // OCR often reads 0 as O and 1 as l / I inside numbers
  const t = toAscii(text).replace(/(?<=\d)[Oo](?=[\d\s-])|(?<=[\d\s-])[Oo](?=\d)/g, '0').replace(/(?<=\d)[lI|](?=\d)/g, '1');
  const found = [];
  const add = (raw) => { const p = normPhone(raw); if (p && !found.some((x) => key(x) === key(p))) found.push(p); };
  (t.match(/(?:\+\s*)?(?:8\s*8\s*)?0\s*1\s*[3-9](?:[\s\-().]*\d){8}(?!\d)/g) || []).forEach(add);
  (t.match(/\+\s?\d(?:[\s\-().]?\d){7,14}(?!\d)/g) || []).filter((x) => !/^\+\s?8\D?8\D?0/.test(x)).forEach(add);
  return found;
}
const waLink = (p) => { const d = String(p || '').replace(/\D/g, ''); const full = /^01\d{9}$/.test(d) ? '88' + d : d; return `https://wa.me/${full}`; };
const ago = (d) => {
  if (!d) return '';
  const days = Math.round((new Date(S.today + 'T00:00:00Z') - new Date(d.slice(0, 10) + 'T00:00:00Z')) / 864e5);
  return days <= 0 ? 'আজ' : days === 1 ? 'গতকাল' : `${days} দিন আগে`;
};

// ---------- OCR (screenshots) ----------
let tessP = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tessP) {
    tessP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.onload = () => res(window.Tesseract); s.onerror = () => { tessP = null; rej(new Error('স্ক্রিনশট পড়ার টুল লোড হয়নি — ইন্টারনেট দেখুন')); };
      document.head.appendChild(s);
    });
  }
  return tessP;
}
async function readImage(file, onProgress) {
  const T = await loadTesseract();
  const { data } = await T.recognize(file, 'eng', { logger: (m) => { if (m.status === 'recognizing text' && onProgress) onProgress(Math.round(m.progress * 100)); } });
  return data.text || '';
}

// ======================= PAGE =======================
export const roomTabs = (on) => `<div class="lr-switch"><a href="#/leads" class="${on === 'leads' ? 'on' : ''}">${icon('list')} লিড</a><a href="#/leads?tab=fu" class="${on === 'fu' ? 'on' : ''}">${icon('chat')} ফলো-আপ</a></div>`;
const linkOk = (v) => /^(https?:\/\/)?(www\.|m\.|web\.|business\.)?(facebook\.com|fb\.com|fb\.me|fb\.watch|instagram\.com)\/\S{2,}/i.test(String(v || '').trim());
const leadPay = (l) => (l.name && l.phone && (l.pageName || l.pageLink) ? (linkOk(l.pageLink) ? 2 : 1) : 0);
export async function leadsPage(el, { query = {} } = {}) {
  if (query.tab === 'fu') return followupsPage(el, roomTabs('fu'));
  const teamId = isStaff() ? S.team : '';
  const leads = await get('/api/leads' + qs({ teamId }));
  const showTeam = isStaff() && !teamId;
  const canEdit = S.user.role !== 'accounts';
  const today = S.today;
  const month = leads.filter((l) => (l.createdAt || '').startsWith(S.month));
  const kpi = {
    today: leads.filter((l) => (l.createdAt || '').slice(0, 10) === today).length,
    month: month.length,
    warm: leads.filter((l) => l.stage === 'talking' || l.stage === 'proposal').length,
    won: month.filter((l) => l.stage === 'won').length,
    follow: leads.filter((l) => l.nextFollowUp && l.nextFollowUp <= today && l.stage !== 'won' && l.stage !== 'lost').length,
  };
  const html = `${roomTabs('leads')}
  <div class="page-head"><div><h1>লিড রুম</h1><p>হোয়াটসঅ্যাপের নাম্বার এখানে তুলুন — কার সাথে কী কথা হলো, কে ওয়ার্ম, কে ক্লায়েন্ট হলো সব এক জায়গায়</p></div>
    ${canEdit ? `<div class="row"><button class="btn" data-act="one">${icon('plus')} একটা লিড</button><button class="btn primary" data-act="capture">${icon('download')} নাম্বার যোগ করুন</button></div>` : ''}</div>
  <div class="lr-kpis">
    <div class="lr-kpi"><small>আজ নতুন</small><b>${kpi.today}</b></div>
    <div class="lr-kpi"><small>এই মাসে লিড</small><b>${kpi.month}</b></div>
    <div class="lr-kpi warm"><small>ওয়ার্ম / হট</small><b>${kpi.warm}</b></div>
    <div class="lr-kpi won"><small>এই মাসে ক্লায়েন্ট</small><b>${kpi.won}<em>${kpi.month ? Math.round((kpi.won / kpi.month) * 100) + '%' : ''}</em></b></div>
    <div class="lr-kpi follow" data-act="fFollow" role="button"><small>ফলোআপ বাকি</small><b>${kpi.follow}</b></div>
  </div>
  <div class="card lr-card">
    <div class="lr-tools">
      <div class="search grow">${icon('search')}<input id="lq" placeholder="নাম্বার, নাম বা সার্ভিস দিয়ে খুঁজুন"></div>
      <div class="lr-tabs" id="ltabs">
        <button data-f="" class="on">সব <i>${leads.length}</i></button>
        ${STAGES.map(([k, l, c, e]) => `<button data-f="${k}" style="--c:${c}">${icon(e)} ${l} <i>${leads.filter((x) => x.stage === k).length}</i></button>`).join('')}
        <button data-f="follow" style="--c:#DC2626">${icon('clock')} ফলোআপ <i>${kpi.follow}</i></button>
      </div>
    </div>
    <div id="lrows" class="lr-list"></div>
  </div>`;
  mount(el, html, {
    capture: () => openCapture(leads),
    one: () => leadForm(null),
    fFollow: () => { const t = document.querySelector('[data-f="follow"]'); if (t) t.click(); },
  }, (root) => {
    let f = ''; const q = root.querySelector('#lq'); const box = root.querySelector('#lrows');
    const draw = () => {
      const s = toAscii(q.value.trim().toLowerCase()); const sd = s.replace(/\D/g, '');
      const list = leads.filter((l) => (f === 'follow' ? l.nextFollowUp && l.nextFollowUp <= today && l.stage !== 'won' && l.stage !== 'lost' : !f || l.stage === f)
        && (!s || [l.name, l.pageName, l.service, l.note].join(' ').toLowerCase().includes(s) || (sd.length >= 3 && String(l.phone || '').replace(/\D/g, '').includes(sd))));
      box.innerHTML = list.length ? list.slice(0, 300).map((l) => {
        const [k, label, c] = stageOf(l.stage);
        const last = (l.logs || [])[l.logs ? l.logs.length - 1 : 0];
        const due = l.nextFollowUp && l.nextFollowUp <= today && k !== 'won' && k !== 'lost';
        return `<div class="lr-row" data-open="${l._id}">
          <div class="lr-who">
            <span class="lr-av" style="--c:${c}">${l.name ? esc(l.name.trim()[0].toUpperCase()) : icon('phone')}</span>
            <div class="grow"><b>${esc(l.phone || l.name || l.pageName)}</b><small>${esc([l.phone ? l.name : '', l.pageName, l.service].filter(Boolean).join(' · ') || 'নাম/সার্ভিস যোগ করা হয়নি')}</small></div>
          </div>
          <div class="lr-talk">${last ? `<small>${icon('message')} ${ago(last.date || last.at)}</small><span>${esc(last.text)}</span>` : `<small class="faint">এখনো কথা লেখা হয়নি</small>`}</div>
          <div class="lr-meta">
            ${canEdit ? `<select class="lr-stage" data-stage="${l._id}" style="--c:${c}">${STAGES.map(([sk, sl]) => `<option value="${sk}" ${sk === k ? 'selected' : ''}>${sl}</option>`).join('')}</select>` : `<span class="lr-stage" style="--c:${c}">${label}</span>`}
            ${l.nextFollowUp && k !== 'won' && k !== 'lost' ? `<small class="${due ? 'due' : ''}">${icon('clock')} ${due ? 'ফলোআপ ' : ''}${dateFmt(l.nextFollowUp)}</small>` : ''}
            ${showTeam ? `<small class="faint">${esc(teamById(l.teamId).name || '')}</small>` : ''}
          </div>
          <div class="lr-acts">
            ${l.phone ? `<a class="btn sm icon lr-wa" href="${waLink(l.phone)}" target="_blank" rel="noopener" title="WhatsApp" data-stop>${icon('whatsapp')}</a><a class="btn sm icon" href="tel:${esc(l.phone)}" title="কল" data-stop>${icon('phone')}</a>` : ''}
            ${canEdit && k !== 'won' ? `<button class="btn sm primary" data-act="convert" data-id="${l._id}" data-stop>সেল করুন</button>` : ''}
          </div>
        </div>`;
      }).join('') : `<div class="empty">${leads.length ? 'এই ফিল্টারে কোনো লিড নেই' : 'এখনো কোনো লিড নেই — "নাম্বার যোগ করুন" চেপে হোয়াটসঅ্যাপের নাম্বারগুলো তুলে ফেলুন'}</div>`;
    };
    root.querySelector('#ltabs').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; root.querySelectorAll('#ltabs button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    q.addEventListener('input', draw);
    box.addEventListener('click', async (e) => {
      if (e.target.closest('[data-stop]') && !e.target.closest('[data-act=convert]')) return;
      const cv = e.target.closest('[data-act=convert]');
      if (cv) { e.stopPropagation(); return convert(leads.find((x) => x._id === cv.dataset.id)); }
      if (e.target.closest('select')) return;
      const r = e.target.closest('[data-open]'); if (r) openLead(leads.find((x) => x._id === r.dataset.open));
    });
    box.addEventListener('change', async (e) => {
      const s = e.target.closest('[data-stage]'); if (!s) return;
      const l = leads.find((x) => x._id === s.dataset.stage);
      if (s.value === 'won') { s.value = l.stage; return convert(l); }
      let lostReason;
      if (s.value === 'lost') { lostReason = prompt('কেন হারালেন? (দাম বেশি, সাড়া দেয়নি, অন্য এজেন্সি…)'); if (!lostReason) { s.value = l.stage; return; } }
      try { await post(`/api/leads/${l._id}/log`, { stage: s.value, lostReason }); l.stage = s.value; toast('স্ট্যাটাস আপডেট হয়েছে', 'ok'); refresh(); } catch (err) { errToast(err); s.value = l.stage; }
    });
    draw();
  });
}

async function convert(l) {
  try {
    const { client } = await post(`/api/leads/${l._id}/convert`);
    openSaleForm({ clientId: client._id, leadId: l._id, onSaved: refresh });
  } catch (e) { errToast(e); }
}

// ======================= QUICK CAPTURE =======================
async function openCapture(leads) {
  const known = new Map(leads.map((l) => [key(l.phone), 'lead']));
  let teamId = isStaff() ? S.team || (S.teams.find((t) => t.kind === 'ceo') || {})._id : S.user.teamId;
  try { (await get('/api/clients' + qs({ teamId: isStaff() ? teamId : '' }))).forEach((c) => { if (c.phone && !known.has(key(c.phone))) known.set(key(c.phone), 'client'); }); } catch { /* ignore */ }
  const svcNames = [...new Set(S.services.filter((s) => s.active !== false).map((s) => s.name))];
  let phones = []; // [{phone, on}]
  modal({
    title: 'নাম্বার যোগ করুন', wide: true,
    body: `<div class="cap">
      ${isCeo() ? `<label class="field">কোন টিমের লিড<select id="capTeam">${S.teams.filter((t) => t.active !== false).map((t) => `<option value="${t._id}" ${t._id === teamId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}
      <div class="seg cap-tabs"><button type="button" data-tab="text" class="on">${icon('clipboard')} টেক্সট পেস্ট</button><button type="button" data-tab="img">${icon('camera')} স্ক্রিনশট</button></div>
      <div data-pane="text">
        <textarea id="capText" rows="5" placeholder="হোয়াটসঅ্যাপ থেকে কপি করা মেসেজ, নাম্বারের লিস্ট — যা আছে সব এখানে পেস্ট করুন। নাম্বারগুলো নিজে থেকে আলাদা হয়ে যাবে।"></textarea>
      </div>
      <div data-pane="img" class="hide">
        <label class="cap-drop" id="capDrop">
          <input type="file" accept="image/*" multiple id="capFiles" hidden>
          <span class="cap-ic">${icon('image')}</span><b>স্ক্রিনশট এখানে ছাড়ুন, বেছে নিন বা Ctrl+V দিয়ে পেস্ট করুন</b>
          <small>হোয়াটসঅ্যাপের চ্যাট লিস্ট বা মেসেজের স্ক্রিনশট — একসাথে অনেকগুলো দেওয়া যাবে</small>
        </label>
        <div id="capProg" class="cap-prog"></div>
      </div>
      <div class="cap-found">
        <div class="row between"><b id="capCount">কোনো নাম্বার পাওয়া যায়নি</b><button type="button" class="sf-link" data-act="capAll" style="margin:0">সব বাছাই / বাদ</button></div>
        <div id="capList" class="cap-list"></div>
      </div>
      <div class="form-grid">
        <label class="field full">কে সংগ্রহ করেছেন <span class="hint">ইনসেনটিভ এই নামে যাবে</span><select id="capMem">${memberSelect(teamId)}</select></label>
        <label class="field">কী সার্ভিস চায় <span class="hint">ঐচ্ছিক · সবার জন্য</span><input id="capSvc" list="capSvcList" placeholder="যেমন Facebook Ads"><datalist id="capSvcList">${svcNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></label>
        <label class="field">কী কথা হয়েছে <span class="hint">ঐচ্ছিক · সবার জন্য</span><input id="capNote" placeholder="যেমন প্যাকেজের দাম জানতে চেয়েছে"></label>
      </div>
    </div>`,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-act="capSave" id="capSave" disabled>লিড যোগ করুন</button>`,
    onMount: (m, close) => {
      const list = m.querySelector('#capList'); const cnt = m.querySelector('#capCount'); const save = m.querySelector('#capSave');
      const draw = () => {
        const fresh = phones.filter((p) => !known.has(key(p.phone)));
        const on = phones.filter((p) => p.on && !known.has(key(p.phone)));
        cnt.textContent = phones.length ? `${phones.length}টা নাম্বার পাওয়া গেছে · ${fresh.length}টা নতুন` : 'কোনো নাম্বার পাওয়া যায়নি';
        list.innerHTML = phones.map((p, i) => {
          const k = known.get(key(p.phone));
          return `<label class="cap-chip ${k ? 'old' : ''} ${p.on && !k ? 'on' : ''}"><input type="checkbox" data-i="${i}" ${p.on && !k ? 'checked' : ''} ${k ? 'disabled' : ''}>
            <span>${esc(p.phone)}</span>${k ? `<em>${k === 'client' ? 'ক্লায়েন্ট' : 'আগেই আছে'}</em>` : ''}</label>`;
        }).join('');
        save.disabled = !on.length;
        save.textContent = on.length ? `✓ ${on.length}টা লিড যোগ করুন` : 'লিড যোগ করুন';
      };
      const addFound = (arr) => { arr.forEach((p) => { if (!phones.some((x) => key(x.phone) === key(p))) phones.push({ phone: p, on: true }); }); draw(); };
      const ta = m.querySelector('#capText');
      ta.addEventListener('input', () => { const fromText = extractPhones(ta.value); phones = phones.filter((p) => p.img || fromText.some((x) => key(x) === key(p.phone))); addFound(fromText); });
      list.addEventListener('change', (e) => { const i = e.target.dataset.i; if (i != null) { phones[i].on = e.target.checked; draw(); } });
      const ts = m.querySelector('#capTeam');
      if (ts) ts.addEventListener('change', async () => {
        teamId = ts.value; known.clear(); m.querySelector('#capMem').innerHTML = memberSelect(teamId);
        try {
          (await get('/api/leads' + qs({ teamId }))).forEach((l) => known.set(key(l.phone), 'lead'));
          (await get('/api/clients' + qs({ teamId }))).forEach((c) => { if (c.phone && !known.has(key(c.phone))) known.set(key(c.phone), 'client'); });
        } catch { /* ignore */ }
        draw();
      });
      // screenshots
      const prog = m.querySelector('#capProg');
      const doImages = async (files) => {
        const imgs = [...files].filter((f) => f.type.startsWith('image/'));
        if (!imgs.length) return;
        m.querySelector('[data-tab=img]').click();
        for (const [i, file] of imgs.entries()) {
          const row = document.createElement('div'); row.className = 'cap-pr';
          row.innerHTML = `<span>${icon('image')} ছবি ${i + 1}</span><i><b style="width:0%"></b></i><em>পড়ছি…</em>`; prog.appendChild(row);
          try {
            const text = await readImage(file, (p) => { row.querySelector('b').style.width = p + '%'; });
            const found = extractPhones(text);
            found.forEach((p) => { if (!phones.some((x) => key(x.phone) === key(p))) phones.push({ phone: p, on: true, img: true }); });
            row.querySelector('b').style.width = '100%'; row.querySelector('em').textContent = found.length ? `✓ ${found.length}টা নাম্বার` : 'নাম্বার পাওয়া যায়নি';
            draw();
          } catch (err) { row.querySelector('em').textContent = '✖ ' + err.message; row.classList.add('err'); }
        }
      };
      const fi = m.querySelector('#capFiles'); fi.addEventListener('change', () => { doImages(fi.files); fi.value = ''; });
      const drop = m.querySelector('#capDrop');
      ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
      drop.addEventListener('drop', (e) => { e.preventDefault(); doImages(e.dataTransfer.files); });
      const onPaste = (e) => { if (!m.isConnected) return document.removeEventListener('paste', onPaste); const files = [...(e.clipboardData || {}).files || []]; if (files.length) { e.preventDefault(); doImages(files); } };
      document.addEventListener('paste', onPaste);
      m.addEventListener('click', async (e) => {
        const tab = e.target.closest('[data-tab]');
        if (tab) { m.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b === tab)); m.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hide', p.dataset.pane !== tab.dataset.tab)); return; }
        const a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'capAll') { const any = phones.some((p) => p.on && !known.has(key(p.phone))); phones.forEach((p) => { p.on = !any; }); draw(); }
        if (a.dataset.act === 'capSave') {
          await withBusy(a, async () => {
            try {
              const items = phones.filter((p) => p.on && !known.has(key(p.phone))).map((p) => ({ phone: p.phone }));
              const memberId = m.querySelector('#capMem').value; rememberMember(memberId);
              const r = await post('/api/leads/bulk', { teamId, items, memberId, service: m.querySelector('#capSvc').value, note: m.querySelector('#capNote').value });
              toast(`${r.added}টা নতুন লিড যোগ হয়েছে${r.skipped.length ? ` · ${r.skipped.length}টা আগেই ছিল` : ''}`, 'ok');
              close(); refresh();
            } catch (err) { errToast(err); }
          });
        }
      });
      setTimeout(() => ta.focus(), 60);
    },
  });
}

// ======================= ONE LEAD (drawer) =======================
function openLead(l) {
  const canEdit = S.user.role !== 'accounts';
  const [k, label, c] = stageOf(l.stage);
  const logs = (l.logs || []).slice().reverse();
  modal({
    title: esc(l.phone || l.name || 'লিড'), drawer: true,
    body: `<div class="ld">
      <div class="ld-top">
        <span class="lr-stage big" style="--c:${c}">${label}</span>
        ${l.phone ? `<a class="btn sm lr-wa" href="${waLink(l.phone)}" target="_blank" rel="noopener">${icon('whatsapp')} WhatsApp</a><a class="btn sm" href="tel:${esc(l.phone)}">${icon('phone')} কল</a>` : ''}
      </div>
      <div class="ld-info">
        <div><small>নাম</small><b>${esc(l.name || '—')}</b></div>
        <div><small>পেজ</small><b>${esc(l.pageName || '—')}${l.pageLink ? ` <a href="${esc(l.pageLink)}" target="_blank" rel="noopener">খুলুন ↗</a>` : ''}</b></div>
        ${l.memberId ? `<div><small>সংগ্রহ করেছেন</small><b>${esc((S.members.find((x) => x._id === l.memberId) || {}).name || '')}</b></div>` : ''}
        <div><small>সার্ভিস</small><b>${esc(l.service || '—')}</b></div>
        <div><small>লিড এসেছে</small><b>${dateFmt((l.createdAt || '').slice(0, 10))}</b></div>
        <div><small>শেষ কথা</small><b>${l.lastContact ? ago(l.lastContact) : '—'}</b></div>
        ${l.nextFollowUp ? `<div><small>পরের ফলোআপ</small><b>${dateFmt(l.nextFollowUp)}</b></div>` : ''}
        ${l.value ? `<div><small>আনুমানিক মূল্য</small><b>${tk(l.value)}</b></div>` : ''}
        ${isStaff() ? `<div><small>টিম</small><b>${esc(teamById(l.teamId).name || '')}</b></div>` : ''}
      </div>
      ${canEdit && k !== 'won' ? `<form id="talk" class="ld-talk">
        <h3>${icon('message')} কী কথা হলো?</h3>
        <textarea name="text" rows="3" placeholder="যেমন: ১০ হাজার টাকার প্যাকেজ নিতে চায়, কাল ফাইনাল জানাবে"></textarea>
        <div class="form-grid">
          <label class="field">স্ট্যাটাস<select name="stage">${STAGES.filter(([sk]) => sk !== 'won').map(([sk, sl]) => `<option value="${sk}" ${sk === k ? 'selected' : ''}>${sl}</option>`).join('')}</select></label>
          <label class="field">পরের ফলোআপ<input name="nextFollowUp" type="date" value="${l.nextFollowUp || ''}"></label>
        </div>
        <div class="row" style="gap:6px;margin-top:-4px">${[['কাল', 1], ['৩ দিন পর', 3], ['১ সপ্তাহ পর', 7]].map(([t, n]) => `<button type="button" class="chip" data-fu="${n}">${t}</button>`).join('')}</div>
        <button type="button" class="btn primary" data-act="saveTalk">${icon('check')} সেভ করুন</button>
      </form>` : ''}
      <h3 style="margin-top:18px">কথার ইতিহাস</h3>
      <div class="ld-tl">${logs.length ? logs.map((x) => `<div class="ld-ev"><i></i><div><small>${dateFmt(x.date || (x.at || '').slice(0, 10))} · ${esc(x.by || '')}</small><p>${esc(x.text)}</p></div></div>`).join('') : `<p class="muted small">এখনো কিছু লেখা হয়নি</p>`}
        ${l.note ? `<div class="ld-ev"><i></i><div><small>নোট</small><p>${esc(l.note)}</p></div></div>` : ''}</div>
    </div>`,
    foot: canEdit ? `<button class="btn danger" data-del>মুছুন</button><button class="btn" data-edit>এডিট</button>${k !== 'won' ? `<button class="btn primary" data-conv>সেল করুন</button>` : ''}` : '',
    onMount: (m, close) => {
      const f = m.querySelector('#talk');
      m.addEventListener('click', async (e) => {
        const fu = e.target.closest('[data-fu]');
        if (fu) { const d = new Date(S.today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + Number(fu.dataset.fu)); f.nextFollowUp.value = d.toISOString().slice(0, 10); return; }
        if (e.target.closest('[data-act=saveTalk]')) {
          await withBusy(e.target.closest('button'), async () => {
            try {
              const d = formData(f);
              if (!d.text && d.stage === l.stage && d.nextFollowUp === (l.nextFollowUp || '')) throw new Error('কী কথা হলো লিখুন');
              let lostReason; if (d.stage === 'lost' && !l.lostReason) { lostReason = prompt('কেন হারালেন?'); if (!lostReason) return; }
              await post(`/api/leads/${l._id}/log`, { ...d, lostReason });
              toast('সেভ হয়েছে', 'ok'); close(); refresh();
            } catch (err) { errToast(err); }
          });
        }
        if (e.target.closest('[data-conv]')) { close(); convert(l); }
        if (e.target.closest('[data-edit]')) { close(); leadForm(l); }
        if (e.target.closest('[data-del]') && await confirmBox('লিড মুছে ফেলবেন?')) { await del('/api/leads/' + l._id); close(); refresh(); }
      });
    },
  });
}

function leadForm(l) {
  const teamOf = () => (l ? l.teamId : isCeo() ? (document.querySelector('#lf [name=teamId]') || {}).value || S.team || (S.teams.find((t) => t.kind === 'ceo') || {})._id : S.user.teamId);
  modal({
    title: l ? 'লিড এডিট' : 'নতুন লিড',
    body: `<form id="lf" class="lf">
      ${!l && isCeo() ? `<label class="field">টিম<select name="teamId">${S.teams.filter((t) => t.active !== false).map((t) => `<option value="${t._id}" ${t._id === S.team ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}
      <div class="lf-main">
        <div class="lf-h"><b>ক্লায়েন্টের তথ্য</b><span class="lf-pay" id="lfPay"></span></div>
        <div class="form-grid">
          <label class="field">ক্লায়েন্টের নাম *<input name="name" value="${esc(l ? l.name : '')}" placeholder="যেমন রাকিব হাসান" autocomplete="off"></label>
          <label class="field">ফোন / WhatsApp *<input name="phone" value="${esc(l ? l.phone : '')}" inputmode="tel" placeholder="01XXXXXXXXX" autocomplete="off"></label>
          <label class="field">বিজনেস / পেজের নাম *<input name="pageName" value="${esc(l ? l.pageName : '')}" placeholder="যেমন Rakib Fashion House" autocomplete="off"></label>
          <label class="field">ফেসবুক পেজ লিংক <span class="hint">থাকলে ৳২</span><input name="pageLink" value="${esc(l ? l.pageLink || '' : '')}" inputmode="url" placeholder="facebook.com/yourpage" autocomplete="off"></label>
        </div>
        <small class="lf-hint" id="lfHint"></small>
      </div>
      <div class="form-grid">
        <label class="field">কে সংগ্রহ করেছেন<select name="memberId" id="lfMem">${memberSelect(teamOf(), l ? l.memberId : undefined)}</select></label>
        <label class="field">কী সার্ভিস চায়<input name="service" value="${esc(l ? l.service : '')}"></label>
        <label class="field">স্ট্যাটাস<select name="stage">${STAGES.filter(([k]) => k !== 'won' || (l && l.stage === 'won')).map(([k, s]) => `<option value="${k}" ${(l ? l.stage : 'new') === k ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
        <label class="field">পরের ফলোআপ<input name="nextFollowUp" type="date" value="${l ? l.nextFollowUp || '' : ''}"></label>
        <label class="field">আনুমানিক মূল্য (৳)<input name="value" type="number" value="${l ? l.value || '' : ''}"></label>
        <label class="field">সোর্স<input name="source" value="${esc(l ? l.source : 'WhatsApp')}"></label>
        ${l ? '' : `<label class="field full">কী কথা হয়েছে<textarea name="firstTalk" rows="2"></textarea></label>`}
        <label class="field full">হারানোর কারণ (যদি হারায়)<input name="lostReason" value="${esc(l ? l.lostReason || '' : '')}"></label>
        <label class="field full">নোট<textarea name="note">${esc(l ? l.note : '')}</textarea></label>
      </div></form>`,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>`,
    onMount: (m, close) => {
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try { const d = formData(m.querySelector('#lf')); rememberMember(d.memberId); if (l) await put('/api/leads/' + l._id, d); else await post('/api/leads', d); toast(l ? 'সেভ হয়েছে' : `লিড যোগ হয়েছে${leadPay(d) ? ` · ৳${leadPay(d)} ইনসেনটিভ লিড` : ''}`, 'ok'); close(); refresh(); } catch (err) { errToast(err); }
      });
      const f = m.querySelector('#lf');
      const hint = () => {
        const d = formData(f); const p = leadPay(d);
        m.querySelector('#lfPay').innerHTML = p ? `<em class="${p === 2 ? 'gold' : ''}">${p === 2 ? `${icon('link', 'ico xs')} প্রিমিয়াম লিড · ৳২` : `${icon('check', 'ico xs')} ভ্যালিড লিড · ৳১`}</em>` : '<em class="no">অসম্পূর্ণ</em>';
        const miss = [!d.name && 'নাম', !d.phone && 'ফোন', !d.pageName && !d.pageLink && 'পেজের নাম'].filter(Boolean);
        m.querySelector('#lfHint').textContent = miss.length ? `ইনসেনটিভের জন্য বাকি: ${miss.join(', ')}` : d.pageLink && !linkOk(d.pageLink) ? 'পেজ লিংকটা ঠিক মনে হচ্ছে না — facebook.com/… দিন' : !d.pageLink ? 'পেজ লিংক দিলে ৳২ পাবেন' : '';
      };
      f.addEventListener('input', hint); hint();
      const ts = f.querySelector('[name=teamId]'); if (ts) ts.addEventListener('change', () => { f.querySelector('#lfMem').innerHTML = memberSelect(ts.value); });
    },
  });
}

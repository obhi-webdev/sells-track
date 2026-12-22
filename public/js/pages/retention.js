// পুরোনো ক্লায়েন্ট — clients who bought before but have gone quiet. Filter by days, send the
// "we miss you" SMS in one click (one or many), log calls / notes with the reason, see full history.
import { S, get, post, put, del, esc, tk, icon, mount, modal, confirmBox, toast, errToast, withBusy, isCeo, initials } from '../ui.js';

const BUCKETS = [[7, '৭+ দিন'], [15, '১৫+ দিন'], [20, '২০+ দিন'], [30, '৩০+ দিন'], [60, '৬০+ দিন'], [0, 'সব']];
const KIND = { sms: ['send', 'SMS'], call: ['call', 'কল'], whatsapp: ['whatsapp', 'WhatsApp'], meeting: ['team', 'মিটিং'], note: ['edit', 'নোট'] };
const STATUS = { interested: ['আগ্রহী', 'good'], later: ['পরে করবে', 'warn'], lost: ['হারিয়েছি', 'bad'] };
const heat = (d) => (d >= 60 ? 'h4' : d >= 30 ? 'h3' : d >= 15 ? 'h2' : d >= 7 ? 'h1' : 'h0');
const ago = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 60 ? `${Math.max(1, m)} মিনিট আগে` : m < 1440 ? `${Math.round(m / 60)} ঘণ্টা আগে` : `${Math.round(m / 1440)} দিন আগে`; };
const dmy = (d) => { if (!d) return ''; const [y, m, dd] = d.split('-'); return `${+dd} ${['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'][+m - 1]} ${y.slice(2)}`; };

export async function retentionPage(el) {
  const D = await get('/api/retention');
  let min = +(localStorage.getItem('mst.retMin') || 15); let q = ''; let team = ''; let sort = 'days'; let untouched = false; let hideRunning = true;
  const sel = new Set();
  const K = D.kpi; REASONS = D.reasons;
  let draw = () => {}; let filtered = () => [];
  mount(el, `
  <div class="page-head"><div><h1>পুরোনো ক্লায়েন্ট</h1><p>যারা আগে কাজ করিয়েছেন কিন্তু অনেকদিন চুপ — খুঁজে বের করুন, SMS দিন, কল করুন, কেন থেমেছে লিখে রাখুন</p></div>
    ${isCeo() ? `<button class="btn" data-act="tpl">${icon('edit')} SMS-এর লেখা</button>` : ''}</div>
  <div class="rt-kpis">
    <div><small>চুপ আছেন (৭+ দিন)</small><b>${K.quiet}</b><span>মোট ${K.total} জন কাজ করিয়েছেন</span></div>
    <div class="warn"><small>ঝুঁকিতে (৩০+ দিন)</small><b>${K.risk}</b><span>এখনই ফোকাস দরকার</span></div>
    <div><small>তাদের আগের মোট ব্যবসা</small><b>${tk(K.atRiskValue)}</b><span>ফিরলে এই টাকা আবার আসবে</span></div>
    <div class="good"><small>ফিরে এসেছেন</small><b>${K.wonBack}</b><span>যোগাযোগের পর নতুন সেল · এ মাসে ${K.touchedThisMonth} জনে নক</span></div>
  </div>
  <div class="card rt-card">
    <div class="rt-tools">
      <div class="rt-seg" id="rtSeg">${BUCKETS.map(([d, l]) => `<button data-min="${d}">${l}</button>`).join('')}</div>
      <div class="search grow">${icon('search')}<input id="rtQ" placeholder="নাম, পেজ বা নাম্বার"></div>
      <select id="rtTeam"><option value="">সব টিম</option>${S.teams.filter((t) => t.kind !== 'ceo' && t.active !== false).map((t) => `<option value="${t._id}">${esc(t.name)}</option>`).join('')}</select>
      <select id="rtSort"><option value="days">সবচেয়ে বেশি দিন চুপ</option><option value="value">সবচেয়ে বড় ক্লায়েন্ট</option><option value="recent">সম্প্রতি চুপ</option></select>
      <label class="rt-chk"><input type="checkbox" id="rtUn"> নক দেওয়া হয়নি</label>
      <label class="rt-chk"><input type="checkbox" id="rtRun" checked> চলমান সার্ভিস বাদ</label>
    </div>
    <div class="rt-bulk" id="rtBulk" hidden><b></b><button class="btn sm" data-act="selAll">সব সিলেক্ট</button><button class="btn sm ghost" data-act="selNone">বাতিল</button><button class="btn sm primary" data-act="bulkSms">${icon('send')} সবাইকে SMS</button></div>
    <div id="rtList" class="rt-list"></div>
  </div>`, {
    tpl: () => tplModal(),
    selAll: () => { filtered().forEach((r) => r.phone && sel.add(r._id)); draw(); },
    selNone: () => { sel.clear(); draw(); },
    bulkSms: () => sendSms([...sel], () => { sel.clear(); retentionPage(el); }),
  }, (root) => {
    const list = root.querySelector('#rtList');
    const segBtns = root.querySelectorAll('[data-min]');
    root.querySelector('#rtSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-min]'); if (!b) return; min = +b.dataset.min; localStorage.setItem('mst.retMin', min); draw(); });
    root.querySelector('#rtQ').addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); draw(); });
    root.querySelector('#rtTeam').addEventListener('change', (e) => { team = e.target.value; draw(); });
    root.querySelector('#rtSort').addEventListener('change', (e) => { sort = e.target.value; draw(); });
    root.querySelector('#rtUn').addEventListener('change', (e) => { untouched = e.target.checked; draw(); });
    root.querySelector('#rtRun').addEventListener('change', (e) => { hideRunning = e.target.checked; draw(); });
    function filteredRows() {
      const qd = q.replace(/\D/g, '');
      return D.rows.filter((r) => r.days >= min && (!hideRunning || !r.running) && (!team || r.teamId === team) && (!untouched || !r.knocks)
        && (!q || `${r.name} ${r.pageName}`.toLowerCase().includes(q) || (qd.length >= 3 && r.phone.replace(/\D/g, '').includes(qd))))
        .sort((a, b) => (sort === 'value' ? b.lifetime - a.lifetime : sort === 'recent' ? a.days - b.days : b.days - a.days));
    }
    filtered = filteredRows;
    draw = () => {
      segBtns.forEach((b) => b.classList.toggle('on', +b.dataset.min === min));
      const rows = filteredRows();
      const bulk = root.querySelector('#rtBulk'); bulk.hidden = !sel.size; bulk.querySelector('b').textContent = `${sel.size} জন সিলেক্ট করা`;
      list.innerHTML = rows.length ? rows.map((r) => `
        <div class="rt-row ${sel.has(r._id) ? 'sel' : ''}" data-id="${r._id}">
          <label class="rt-cb"><input type="checkbox" ${sel.has(r._id) ? 'checked' : ''} ${r.phone ? '' : 'disabled'}></label>
          <button class="rt-av ${heat(r.days)}" data-open>${esc(initials(r.name))}</button>
          <div class="rt-main" data-open>
            <div class="rt-l1"><b>${esc(r.name)}</b>${r.pageName && r.pageName !== r.name ? `<small>${esc(r.pageName)}</small>` : ''}${r.running ? '<span class="rt-tag run">চলমান</span>' : ''}${r.wonBack ? '<span class="rt-tag good">ফিরে এসেছেন</span>' : ''}</div>
            <div class="rt-l2"><span class="rt-days ${heat(r.days)}">${r.days} দিন চুপ</span><span>শেষ কাজ ${dmy(r.lastWork)}</span><span>${esc(r.team.replace(/^Team\s+/i, ''))}</span><span>${r.sales}টা সেল · ${tk(r.lifetime)}</span></div>
            <div class="rt-l3"><span title="SMS">${icon('send', 'ico xs')} ${r.sms}</span><span title="কল">${icon('call', 'ico xs')} ${r.calls}</span><span title="মোট নক">${icon('chat', 'ico xs')} ${r.knocks}</span>${r.lastTouch ? `<span class="faint">শেষ নক ${ago(r.lastTouch.at)}</span>` : '<span class="rt-none">এখনো নক দেওয়া হয়নি</span>'}${r.reason ? `<span class="rt-reason">${esc(r.reason)}</span>` : ''}</div>
          </div>
          <div class="rt-acts">
            <button class="rt-btn" data-sms title="${r.phone ? 'এক ক্লিকে SMS' : 'ফোন নাম্বার নেই'}" ${r.phone ? '' : 'disabled'}>${icon('send')}<span>SMS</span></button>
            <a class="rt-btn" ${r.phone ? `href="tel:${esc(r.phone)}"` : ''} data-call title="কল">${icon('call')}<span>কল</span></a>
            <button class="rt-btn" data-open title="হিস্ট্রি">${icon('list')}<span>হিস্ট্রি</span></button>
          </div>
        </div>`).join('') : `<div class="empty">${min ? `${min}+ দিন চুপ এমন কোনো ক্লায়েন্ট নেই` : 'কোনো ক্লায়েন্ট নেই'}</div>`;
    };
    list.addEventListener('click', (e) => {
      const row = e.target.closest('[data-id]'); if (!row) return;
      const id = row.dataset.id; const r = D.rows.find((x) => x._id === id);
      if (e.target.closest('.rt-cb')) { const cb = row.querySelector('input'); if (e.target !== cb) return; if (cb.checked) sel.add(id); else sel.delete(id); draw(); return; }
      if (e.target.closest('[data-sms]')) return sendSms([id], () => retentionPage(el));
      if (e.target.closest('[data-call]')) { setTimeout(() => logModal(r, 'call', () => retentionPage(el)), 600); return; }
      if (e.target.closest('[data-open]')) return historyModal(id, () => retentionPage(el));
    });
    draw();
  });

  function tplModal() {
    get('/api/retention-settings').then((c) => modal({
      title: 'SMS-এর লেখা',
      body: `<p class="small muted">{name} = ক্লায়েন্টের নাম, {page} = পেজের নাম, {phone} = নিচের কলব্যাক নাম্বার</p>
        <label class="field">লেখা<textarea id="rtTpl" rows="5">${esc(c.smsTpl)}</textarea></label>
        <label class="field">কলব্যাক নাম্বার<input id="rtCb" value="${esc(c.callback || '')}" placeholder="01XXXXXXXXX"></label>
        <small class="muted" id="rtLen"></small>`,
      foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>`,
      onMount: (m, close) => {
        const len = () => { const n = m.querySelector('#rtTpl').value.length; m.querySelector('#rtLen').textContent = `${n} অক্ষর · বাংলায় ~${Math.max(1, Math.ceil(n / 67))}টা SMS-এর খরচ`; };
        m.querySelector('#rtTpl').addEventListener('input', len); len();
        m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => { try { const r = await put('/api/retention/settings', { smsTpl: m.querySelector('#rtTpl').value, callback: m.querySelector('#rtCb').value }); D.tpl = r.smsTpl; toast('সেভ হয়েছে', 'ok'); close(); } catch (err) { errToast(err); } });
      },
    })).catch(errToast);
  }
  async function sendSms(ids, done) {
    if (!D.smsReady) return toast('SMS চালু নেই — সেটিংস থেকে চালু করুন', 'err');
    const one = ids.length === 1 ? D.rows.find((x) => x._id === ids[0]) : null;
    const recent = ids.map((id) => D.rows.find((x) => x._id === id)).filter((r) => r && r.lastTouch && r.lastTouch.kind === 'sms' && Date.now() - Date.parse(r.lastTouch.at) < 7 * 864e5);
    const preview = (one ? D.tpl.replace(/\{name\}/g, one.name).replace(/\{page\}/g, one.pageName) : D.tpl).replace(/\{phone\}/g, '…');
    if (!(await confirmBox(`<b>${one ? esc(one.name) + '-কে' : ids.length + ' জনকে'} SMS যাবে:</b><div class="rt-prev">${esc(preview)}</div>${recent.length ? `<small style="color:var(--warn)">${recent.length} জনকে গত ৭ দিনে একবার SMS দেওয়া হয়েছে</small>` : ''}`, 'পাঠান'))) return;
    toast('পাঠানো হচ্ছে…', '', 5000);
    try { const r = await post('/api/retention/sms', { ids }); toast(`${r.ok} জনের কাছে SMS গেছে${r.failed ? ` · ${r.failed} ব্যর্থ` : ''}${r.skipped ? ` · ${r.skipped} জনের নাম্বার নেই` : ''}`, r.ok ? 'ok' : 'err', 6000); done && done(); } catch (err) { errToast(err); }
  }
}

function logModal(r, kind, done) {
  modal({
    title: `${esc(r.name)} — যোগাযোগ লিখুন`,
    body: logForm(kind),
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>`,
    onMount: (m, close) => wireLog(m, r._id, () => { close(); done && done(); }),
  });
}
const logForm = (kind = 'call') => `<form class="rt-log">
    <div class="rt-kinds">${['call', 'whatsapp', 'meeting', 'note'].map((k) => `<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${icon(KIND[k][0], 'ico xs')} ${KIND[k][1]}</span></label>`).join('')}</div>
    <div class="form-grid">
      <label class="field">কেন কাজ করাচ্ছেন না<select name="reason"><option value="">— জানা যায়নি —</option>${REASONS_OPTS()}</select></label>
      <label class="field">অবস্থা<select name="status"><option value="">—</option>${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      <label class="field full">কী কথা হলো<textarea name="note" rows="3" placeholder="যেমন: বাজেট কম, জানুয়ারিতে আবার Ads চালাবে"></textarea></label>
    </div></form>`;
let REASONS = [];
const REASONS_OPTS = () => REASONS.map((x) => `<option>${esc(x)}</option>`).join('');
function wireLog(m, clientId, after) {
  m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
    const f = m.querySelector('.rt-log'); const d = Object.fromEntries(new FormData(f));
    if (!d.note && !d.reason && !d.status) return toast('কিছু একটা লিখুন বা বাছাই করুন', 'err');
    try { await post(`/api/retention/${clientId}/touch`, d); toast('লেখা হয়েছে', 'ok'); after(); } catch (err) { errToast(err); }
  });
}

async function historyModal(id, done) {
  let H; try { H = await get('/api/retention/' + id); } catch (e) { return errToast(e); }
  REASONS = H.reasons; const r = H.client;
  modal({
    title: esc(r.name), wide: true,
    body: `<div class="rt-h">
      <div class="rt-h-top">
        <span class="rt-av big ${heat(r.days)}">${esc(initials(r.name))}</span>
        <div><b>${esc(r.name)}</b><small>${esc([r.pageName, r.phone, r.team].filter(Boolean).join(' · '))}</small></div>
        ${r.phone ? `<a class="btn sm" href="tel:${esc(r.phone)}">${icon('call')} কল</a><a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/88${esc(r.phone.replace(/\D/g, '').replace(/^88/, ''))}">${icon('whatsapp')} WhatsApp</a>` : ''}
      </div>
      <div class="rt-h-stats">
        <div><small>চুপ আছেন</small><b class="rt-days ${heat(r.days)}">${r.days} দিন</b></div>
        <div><small>শেষ কাজ</small><b>${dmy(r.lastWork)}</b></div>
        <div><small>মোট ব্যবসা</small><b>${tk(r.lifetime)}</b></div>
        <div><small>SMS · কল · মোট নক</small><b>${r.sms} · ${r.calls} · ${r.knocks}</b></div>
      </div>
      <div class="rt-h-cols">
        <div><h4>নতুন যোগাযোগ লিখুন</h4>${logForm('call')}<button class="btn primary sm" data-ok>সেভ করুন</button>
          <h4 style="margin-top:16px">আগের সেল</h4>${H.sales.map((s) => `<div class="rt-sale"><span>${dmy(s.date)}</span><b>${esc(s.services)}</b><em>${tk(s.net)}</em></div>`).join('') || '<p class="muted small">—</p>'}</div>
        <div><h4>পুরো হিস্ট্রি (${H.history.length})</h4><div class="rt-tl">${H.history.length ? H.history.map((t) => `
          <div class="rt-ev ${t.kind}"><span class="rt-ev-ic">${icon((KIND[t.kind] || KIND.note)[0], 'ico xs')}</span>
            <div><div class="rt-ev-h"><b>${(KIND[t.kind] || KIND.note)[1]}</b><small>${ago(t.createdAt)} · ${esc(t.byName || '')}</small>${isCeo() ? `<button class="lnk" data-rm="${t._id}">মুছুন</button>` : ''}</div>
            ${t.reason ? `<span class="rt-reason">${esc(t.reason)}</span>` : ''}${t.status && STATUS[t.status] ? `<span class="chip ${STATUS[t.status][1]}">${STATUS[t.status][0]}</span>` : ''}
            ${t.note ? `<p>${esc(t.note)}</p>` : ''}</div></div>`).join('') : '<p class="muted small">এখনো কোনো যোগাযোগ হয়নি — প্রথম নক দিন!</p>'}</div></div>
      </div></div>`,
    onMount: (m, close) => {
      wireLog(m, id, () => { close(); done && done(); setTimeout(() => historyModal(id, done), 150); });
      m.addEventListener('click', async (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; if (!(await confirmBox('এই লেখাটা মুছে ফেলবেন?'))) return; await del('/api/retention/touch/' + b.dataset.rm); close(); historyModal(id, done); });
    },
  });
}

// SMS room (CEO): every SMS sent, who got it, success / failed, and campaigns for Eid, offers etc.
import { S, get, post, esc, icon, mount, modal, confirmBox, toast, errToast, withBusy, dateFmt, isCeo, teamById } from '../ui.js';

const KIND = { payment: 'পেমেন্ট', invoice: 'ইনভয়েস', campaign: 'ক্যাম্পেইন', test: 'টেস্ট' };
const OCCASIONS = [
  ['ঈদ মোবারক', 'Eid Mubarak, {name}! May this Eid bring joy and success to you and your business. Thank you for being with us. - MOAS BD'],
  ['ঈদুল আজহা', 'Eid-ul-Adha Mubarak, {name}! Wishing you and your family peace and happiness. Thank you for trusting MOAS BD.'],
  ['পহেলা বৈশাখ', 'Shubho Noboborsho, {name}! Wishing you a prosperous new year and great business ahead. - MOAS BD'],
  ['নতুন বছর', 'Happy New Year, {name}! Thank you for growing with us. We look forward to an even better year together. - MOAS BD'],
  ['অফার', 'Dear {name}, special offer from MOAS BD: get extra benefits on Facebook ads this week. Call 01792226558 to know more.'],
  ['ধন্যবাদ', 'Dear {name}, thank you for working with MOAS BD. For any help with your page or ads, call us anytime: 01792226558'],
];
const parts = (t) => { const uni = /[^\x00-\x7F]/.test(t); const n = t.length; return { n, uni, p: n <= (uni ? 70 : 160) ? 1 : Math.ceil(n / (uni ? 67 : 153)) }; };
const when = (iso) => { const d = String(iso || ''); return d ? `${dateFmt(d.slice(0, 10))} · ${d.slice(11, 16)}` : ''; };
const bdOk = (p) => /^(?:\+?88)?01[3-9]\d{8}$/.test(String(p || '').replace(/[^\d+]/g, ''));

export async function smsPage(el) {
  const ceo = isCeo();
  const [log, camps] = await Promise.all([get('/api/sms/log?limit=300'), ceo ? get('/api/sms/campaigns') : Promise.resolve([])]);
  const st = log.stats;
  const ready = S.settings.smsReady;
  const html = `
  <div class="page-head"><div><h1>SMS রুম</h1><p>${ceo ? 'কাকে কবে কোন SMS গেছে, কোনটা যায়নি — আর ঈদ, অফার বা যেকোনো উপলক্ষে একসাথে অনেক ক্লায়েন্টকে SMS' : 'আপনার টিম থেকে ক্লায়েন্টদের কাছে কোন SMS গেছে, কোনটা যায়নি'}</p></div>
    ${ceo ? `<button class="btn primary" data-act="compose" ${ready ? '' : 'disabled'}>${icon('send')} নতুন SMS ক্যাম্পেইন</button>` : ''}</div>
  ${ready ? '' : `<div class="card sms-warn">${icon('send')}<div><b>SMS এখনো চালু হয়নি</b><span>${ceo ? 'সেটিংস → SMS থেকে API key দিয়ে চালু করুন, তারপর পাঠাতে পারবেন।' : 'CEO সেটিংস থেকে SMS চালু করলে সেল আর পেমেন্ট থেকে SMS পাঠাতে পারবেন।'}</span></div>${ceo ? '<a class="btn sm" href="#/settings">সেটিংসে যান</a>' : ''}</div>`}
  <div class="sms-kpis">
    <div class="sk"><small>মোট পাঠানো</small><b>${st.ok}</b><span>${st.parts} SMS খরচ</span></div>
    <div class="sk"><small>এই মাসে</small><b>${st.month}</b><span>সফল</span></div>
    <div class="sk ok"><small>সফল</small><b>${st.ok}</b><span>${st.total ? Math.round((st.ok / st.total) * 100) : 0}%</span></div>
    <div class="sk bad"><small>যায়নি</small><b>${st.failed}</b><span>কারণ দেখতে নিচে দেখুন</span></div>
    <div class="sk"><small>ক্লায়েন্ট পেয়েছে</small><b>${st.clients}</b><span>আলাদা নাম্বার</span></div>
  </div>
  ${camps.length ? `<div class="card" style="margin-bottom:14px"><div class="card-head"><h2>ক্যাম্পেইন</h2></div><div class="camp-list">
    ${camps.map((c) => { const done = c.sent + c.failed; const pctDone = c.total ? Math.round((done / c.total) * 100) : 0; return `<div class="camp" data-camp="${c._id}">
      <div class="grow"><b>${esc(c.name)}</b><small>${when(c.createdAt)} · ${c.total} জন · ${esc(c.message.slice(0, 80))}${c.message.length > 80 ? '…' : ''}</small>
        <div class="camp-bar"><i style="width:${pctDone}%"></i></div></div>
      <div class="camp-num"><span class="ok">✓ ${c.sent}</span><span class="bad">✕ ${c.failed}</span></div>
      <span class="chip ${c.status === 'done' ? 'good' : c.status === 'sending' ? 'warn' : ''}">${c.status === 'done' ? 'শেষ' : c.status === 'sending' ? `পাঠানো হচ্ছে ${pctDone}%` : c.status === 'stopped' ? 'থামানো' : 'সমস্যা'}</span>
      ${c.status === 'sending' ? `<button class="btn sm" data-act="stop" data-id="${c._id}">থামান</button>` : ''}
    </div>`; }).join('')}</div></div>` : ''}
  <div class="card lr-card">
    <div class="lr-tools">
      <div class="row" style="gap:10px;flex-wrap:wrap"><div class="search grow">${icon('search')}<input id="sq" placeholder="ক্লায়েন্ট, নাম্বার বা মেসেজ দিয়ে খুঁজুন"></div>
        <select id="sk" style="max-width:170px"><option value="">সব ধরন</option>${Object.entries(KIND).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
      <div class="lr-tabs" id="stabs"><button data-f="" class="on">সব <i>${st.total}</i></button><button data-f="ok" style="--c:#16A34A">✓ গেছে <i>${st.ok}</i></button><button data-f="bad" style="--c:#DC2626">✕ যায়নি <i>${st.failed}</i></button></div>
    </div>
    <div id="srows" class="sms-list"></div>
  </div>`;
  mount(el, html, {
    compose: () => compose(),
    stop: async (b) => { if (await confirmBox('ক্যাম্পেইন থামাবেন? যাদের এখনো যায়নি তারা পাবে না।')) { await post(`/api/sms/campaigns/${b.dataset.id}/stop`, {}); toast('থামানো হয়েছে'); window.dispatchEvent(new Event('mst:refresh')); } },
  }, (root) => {
    let f = ''; const q = root.querySelector('#sq'); const k = root.querySelector('#sk'); const box = root.querySelector('#srows');
    const draw = () => {
      const t = q.value.trim().toLowerCase();
      const rows = log.rows.filter((l) => (!f || (f === 'ok' ? l.ok : !l.ok)) && (!k.value || l.kind === k.value) && (!t || [l.client, l.to, l.message, l.campaign].join(' ').toLowerCase().includes(t)));
      box.innerHTML = rows.length ? rows.map((l) => `<div class="sms-item ${l.ok ? 'ok' : 'bad'}">
        <span class="st">${l.ok ? '✓' : '✕'}</span>
        <div class="who"><b>${esc(l.client || (l.kind === 'test' ? 'টেস্ট' : '—'))}</b><small>${esc(l.to || '')}</small>${ceo && l.teamId ? `<small class="tm">${esc(teamById(l.teamId).name || '')}</small>` : ''}</div>
        <div class="msg"><span class="kind">${esc(KIND[l.kind] || l.kind || '')}${l.campaign ? ' · ' + esc(l.campaign) : ''}</span><p>${esc(l.message || '')}</p>${l.ok ? '' : `<em>যায়নি: ${esc(l.result || '')}</em>`}</div>
        <time>${when(l.at)}</time></div>`).join('') : `<div class="empty">${log.rows.length ? 'এই ফিল্টারে কিছু নেই' : 'এখনো কোনো SMS পাঠানো হয়নি'}</div>`;
    };
    root.querySelector('#stabs').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (!b) return; f = b.dataset.f; root.querySelectorAll('#stabs button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
    q.addEventListener('input', draw); k.addEventListener('change', draw); draw();
    // live progress while a campaign is sending
    if (camps.some((c) => c.status === 'sending')) {
      const timer = setInterval(async () => {
        if (!root.isConnected) return clearInterval(timer);
        const fresh = await get('/api/sms/campaigns').catch(() => null); if (!fresh) return;
        if (!fresh.some((c) => c.status === 'sending')) { clearInterval(timer); window.dispatchEvent(new Event('mst:refresh')); return; }
        fresh.forEach((c) => { const row = root.querySelector(`[data-camp="${c._id}"]`); if (!row) return; const done = c.sent + c.failed; const p = c.total ? Math.round((done / c.total) * 100) : 0;
          row.querySelector('.camp-bar i').style.width = p + '%'; row.querySelector('.camp-num').innerHTML = `<span class="ok">✓ ${c.sent}</span><span class="bad">✕ ${c.failed}</span>`; const ch = row.querySelector('.chip'); if (ch) ch.textContent = `পাঠানো হচ্ছে ${p}%`; });
      }, 3000);
    }
  });
}

async function compose() {
  const clients = await get('/api/clients');
  const withPhone = clients.filter((c) => bdOk(c.phone));
  const teams = S.teams.filter((t) => t.active !== false);
  const picked = new Set();
  modal({
    title: '📣 নতুন SMS ক্যাম্পেইন', wide: true,
    body: `<form id="cf" class="cmp">
      <div class="field">উপলক্ষ<div class="occ">${OCCASIONS.map(([n], i) => `<button type="button" class="chip" data-occ="${i}">${esc(n)}</button>`).join('')}</div></div>
      <label class="field">ক্যাম্পেইনের নাম<input name="name" placeholder="যেমন ঈদ শুভেচ্ছা ২০২৭"></label>
      <label class="field">মেসেজ <span class="hint" id="cCount"></span><textarea name="message" rows="4" placeholder="{name} লিখলে প্রত্যেকের নিজের নাম বসবে"></textarea>
        <span class="ph-chips"><button type="button" class="chip" data-ins="{name}">{name} — ক্লায়েন্টের নাম</button></span></label>
      <div class="sms-preview"><small>ক্লায়েন্ট যা পাবে (উদাহরণ)</small><div id="cPrev">—</div></div>
      <div class="field">কাদের পাঠাবেন
        <div class="seg aud" style="margin-top:6px"><button type="button" data-aud="all" class="on">সব ক্লায়েন্ট (${withPhone.length})</button><button type="button" data-aud="team">টিম অনুযায়ী</button><button type="button" data-aud="pick">নিজে বাছাই করব</button></div></div>
      <div data-pane="team" class="hide"><select id="cTeam">${teams.map((t) => `<option value="${t._id}">${esc(t.name)} (${withPhone.filter((c) => c.teamId === t._id).length})</option>`).join('')}</select></div>
      <div data-pane="pick" class="hide">
        <div class="row" style="gap:8px"><div class="search grow">${icon('search')}<input id="cq" placeholder="ক্লায়েন্ট খুঁজুন"></div><button type="button" class="btn sm" data-all>সব বাছাই</button><button type="button" class="btn sm" data-none>সব বাদ</button></div>
        <div class="pick-list" id="cList"></div>
      </div>
      <div class="cmp-sum" id="cSum"></div>
    </form>`,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-go>${icon('send')} পাঠান</button>`,
    onMount: (m, close) => {
      const f = m.querySelector('#cf'); let aud = 'all';
      const list = m.querySelector('#cList'); const cq = m.querySelector('#cq');
      const recip = () => (aud === 'all' ? withPhone : aud === 'team' ? withPhone.filter((c) => c.teamId === m.querySelector('#cTeam').value) : withPhone.filter((c) => picked.has(c._id)));
      const drawList = () => {
        const t = cq.value.trim().toLowerCase();
        list.innerHTML = withPhone.filter((c) => !t || [c.name, c.pageName, c.phone].join(' ').toLowerCase().includes(t)).slice(0, 400)
          .map((c) => `<label class="pick ${picked.has(c._id) ? 'on' : ''}"><input type="checkbox" data-id="${c._id}" ${picked.has(c._id) ? 'checked' : ''}><b>${esc(c.name)}</b><small>${esc(c.phone)}</small></label>`).join('') || '<div class="muted small" style="padding:10px">কেউ নেই</div>';
      };
      const upd = () => {
        const msg = f.message.value.trim(); const sample = msg.replace(/\{name\}/g, 'Rahim').replace(/\{fullname\}/g, 'Rahim Uddin');
        const pc = parts(sample || ' ');
        m.querySelector('#cPrev').textContent = sample || '—';
        m.querySelector('#cCount').textContent = msg ? `${pc.n} অক্ষর · প্রতি জনে ${pc.p}টা SMS${pc.uni ? ' (বাংলায় প্রতি SMS ৭০ অক্ষর)' : ''}` : '';
        const n = recip().length;
        m.querySelector('#cSum').innerHTML = `<b>${n} জন</b> ক্লায়েন্ট পাবে · আনুমানিক <b>${n * pc.p}টা SMS</b> খরচ হবে<small>যাদের ফোন নাম্বার নেই বা ভুল, তারা বাদ যাবে · একই নাম্বারে একবারই যাবে</small>`;
      };
      m.addEventListener('click', (e) => {
        const o = e.target.closest('[data-occ]'); if (o) { const [n, txt] = OCCASIONS[o.dataset.occ]; f.message.value = txt; if (!f.name.value) f.name.value = n; upd(); return; }
        const ins = e.target.closest('[data-ins]'); if (ins) { const ta = f.message; const i = ta.selectionStart ?? ta.value.length; ta.value = ta.value.slice(0, i) + ins.dataset.ins + ta.value.slice(i); ta.focus(); upd(); return; }
        const a = e.target.closest('[data-aud]'); if (a) { aud = a.dataset.aud; m.querySelectorAll('[data-aud]').forEach((b) => b.classList.toggle('on', b === a)); m.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hide', p.dataset.pane !== aud)); if (aud === 'pick') drawList(); upd(); return; }
        if (e.target.closest('[data-all]')) { const t = cq.value.trim().toLowerCase(); withPhone.filter((c) => !t || [c.name, c.pageName, c.phone].join(' ').toLowerCase().includes(t)).forEach((c) => picked.add(c._id)); drawList(); upd(); }
        if (e.target.closest('[data-none]')) { picked.clear(); drawList(); upd(); }
      });
      list.addEventListener('change', (e) => { const id = e.target.dataset.id; if (!id) return; if (e.target.checked) picked.add(id); else picked.delete(id); e.target.closest('.pick').classList.toggle('on', e.target.checked); upd(); });
      cq.addEventListener('input', drawList);
      f.addEventListener('input', upd); m.querySelector('#cTeam').addEventListener('change', upd); upd();
      m.querySelector('[data-go]').onclick = (e) => withBusy(e.target, async () => {
        try {
          const n = recip().length;
          if (!f.message.value.trim()) throw new Error('মেসেজ লিখুন');
          if (!n) throw new Error('কাউকে বাছাই করা হয়নি');
          if (!(await confirmBox(`${n} জন ক্লায়েন্টকে SMS পাঠাবেন?`))) return;
          await post('/api/sms/campaigns', { name: f.name.value, message: f.message.value, audience: aud, teamId: m.querySelector('#cTeam').value, clientIds: [...picked] });
          toast(`📣 ${n} জনকে SMS পাঠানো শুরু হয়েছে`, 'ok'); close(); window.dispatchEvent(new Event('mst:refresh'));
        } catch (err) { errToast(err); }
      });
    },
  });
}

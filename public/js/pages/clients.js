import { S, get, post, put, del, qs, esc, tk, icon, mount, modal, confirmBox, toast, errToast, withBusy, formData, isCeo, isStaff, isTeam, teamById, dateFmt, monthName, statusChip, bandChip } from '../ui.js';
import { openSaleForm, openSaleDrawer } from './sales.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));

export async function clientsPage(el) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/clients' + qs({ teamId }));
  const showTeam = isStaff() && !teamId;
  const html = `
  <div class="page-head"><div><h1>ক্লায়েন্ট</h1><p>${list.length} জন ক্লায়েন্ট · নতুন/পুরাতন হিসাব নিজে থেকেই হয়</p></div>
    ${S.user.role !== 'accounts' ? `<button class="btn primary" data-act="add">${icon('plus')} নতুন ক্লায়েন্ট</button>` : ''}</div>
  <div class="card">
    <div class="toolbar">
      <div class="search grow">${icon('search')}<input id="q" placeholder="নাম, পেজ বা ফোন"></div>
      <select id="f"><option value="">সবাই</option><option value="new">${monthName(S.month)}-এ নতুন</option><option value="active">${monthName(S.month)}-এ কিনেছে</option><option value="due">টাকা বাকি</option><option value="sleep">৩০+ দিন কেনেনি</option></select>
    </div>
    <div class="table-wrap"><table class="t cards"><thead><tr><th>ক্লায়েন্ট</th><th>ফোন</th>${showTeam ? '<th>টিম</th>' : ''}<th>প্রথম কেনা</th><th>শেষ কেনা</th><th class="num">মোট সেল</th><th class="num">লাইফটাইম</th>${isCeo() ? '<th class="num">Profit</th>' : ''}<th class="num">বাকি</th></tr></thead><tbody id="rows"></tbody></table></div>
  </div>`;
  const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const apply = (root) => {
    const q = root.querySelector('#q').value.toLowerCase(); const f = root.querySelector('#f').value;
    const rows = list.filter((c) => (!q || [c.name, c.pageName, c.phone].join(' ').toLowerCase().includes(q))
      && (!f || (f === 'new' ? c.firstMonth === S.month : f === 'active' ? (c.lastSale || '').startsWith(S.month) : f === 'due' ? c.due > 0 : c.lastSale && c.lastSale < cutoff)));
    root.querySelector('#rows').innerHTML = rows.length ? rows.map((c) => `<tr class="click" data-act="open" data-id="${c._id}">
      <td data-l="ক্লায়েন্ট"><b>${esc(c.name)}</b> ${c.firstMonth === S.month ? '<span class="chip accent">নতুন</span>' : ''}<div class="small muted">${esc(c.pageName || '')}</div></td>
      <td data-l="ফোন">${esc(c.phone || '—')}</td>
      ${showTeam ? `<td data-l="টিম">${esc(teamById(c.teamId).name || '')}</td>` : ''}
      <td data-l="প্রথম কেনা">${c.firstMonth ? monthName(c.firstMonth) : '<span class="faint">এখনো না</span>'}</td>
      <td data-l="শেষ কেনা">${dateFmt(c.lastSale)}</td>
      <td data-l="মোট সেল" class="num">${c.salesCount}</td>
      <td data-l="লাইফটাইম" class="num"><b>${tk(c.lifetime)}</b></td>
      ${isCeo() ? `<td data-l="Profit" class="num">${tk(c.lifetimeProfit)}</td>` : ''}
      <td data-l="বাকি" class="num">${c.due ? `<span style="color:var(--warn)">${tk(c.due)}</span>` : '—'}</td></tr>`).join('') : '<tr><td colspan="9"><div class="empty">কোনো ক্লায়েন্ট পাওয়া যায়নি</div></td></tr>';
  };
  mount(el, html, {
    add: () => clientForm(null),
    open: (r) => clientDrawer(list.find((c) => c._id === r.dataset.id)),
  }, (root) => { root.querySelector('#q').addEventListener('input', () => apply(root)); root.querySelector('#f').addEventListener('change', () => apply(root)); apply(root); });
}

function clientForm(c) {
  modal({
    title: c ? 'ক্লায়েন্ট এডিট' : 'নতুন ক্লায়েন্ট',
    body: `<form id="cf" class="form-grid">
      ${!c && isCeo() ? `<label class="field full">টিম<select name="teamId">${S.teams.filter((t) => t.active !== false).map((t) => `<option value="${t._id}" ${t._id === S.team ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}
      <label class="field">নাম<input name="name" value="${esc(c ? c.name : '')}"></label>
      <label class="field">ফেসবুক পেজ<input name="pageName" value="${esc(c ? c.pageName || '' : '')}"></label>
      <label class="field">ফোন<input name="phone" value="${esc(c ? c.phone || '' : '')}" inputmode="tel"></label>
      <label class="field">WhatsApp<input name="whatsapp" value="${esc(c ? c.whatsapp || '' : '')}" inputmode="tel"></label>
      <label class="field">পেজ লিংক<input name="pageLink" value="${esc(c ? c.pageLink || '' : '')}"></label>
      <label class="field">ব্যবসার ধরন<input name="businessType" value="${esc(c ? c.businessType || '' : '')}"></label>
      <label class="field">এলাকা<input name="area" value="${esc(c ? c.area || '' : '')}"></label>
      <label class="field">সোর্স<input name="source" value="${esc(c ? c.source || '' : '')}" placeholder="Facebook Ad, Referral…"></label>
      <label class="field full">নোট<textarea name="note">${esc(c ? c.note || '' : '')}</textarea></label></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (m, close) => {
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try { const d = formData(m.querySelector('#cf')); if (c) await put('/api/clients/' + c._id, d); else await post('/api/clients', d); toast('সেভ হয়েছে', 'ok'); close(); refresh(); } catch (err) { errToast(err); }
      });
    },
  });
}

async function clientDrawer(c) {
  const sales = await get('/api/sales' + qs({ all: '1', clientId: c._id, teamId: c.teamId }));
  modal({
    title: esc(c.name), drawer: true,
    body: `<div class="stack">
      <div class="small muted">${esc(c.pageName || '')} ${c.phone ? '· ' + esc(c.phone) : ''} ${c.businessType ? '· ' + esc(c.businessType) : ''} ${c.source ? '· সোর্স: ' + esc(c.source) : ''}</div>
      ${c.pageLink ? `<a href="${esc(c.pageLink)}" target="_blank" rel="noopener">${esc(c.pageLink)}</a>` : ''}
      <div class="grid g3"><div class="card kpi" style="padding:12px"><div class="label">লাইফটাইম</div><div class="value" style="font-size:1.2em">${tk(c.lifetime)}</div></div>
        <div class="card kpi" style="padding:12px"><div class="label">মোট সেল</div><div class="value" style="font-size:1.2em">${c.salesCount}</div></div>
        <div class="card kpi" style="padding:12px"><div class="label">বাকি</div><div class="value" style="font-size:1.2em">${tk(c.due)}</div></div></div>
      ${c.note ? `<div class="small"><b>নোট:</b> ${esc(c.note)}</div>` : ''}
      <h3>সেলের ইতিহাস</h3>
      ${sales.length ? sales.map((s) => `<div class="list-item" data-sale="${s._id}" style="cursor:pointer"><div class="grow"><b>${dateFmt(s.date)}</b> <span class="small muted">${esc(s.items.map((i) => i.name).join(', '))}</span></div><div class="right"><b class="num">${tk(s.total)}</b><div>${statusChip(s.status)}</div></div></div>`).join('') : '<div class="small muted">এখনো কোনো সেল নেই</div>'}
    </div>`,
    foot: `${S.user.role !== 'accounts' ? `<button class="btn" data-act="edit">${icon('edit')} এডিট</button><button class="btn primary" data-act="sell">${icon('plus')} নতুন সেল</button>` : ''}${isCeo() && !sales.length ? `<button class="btn danger" data-act="del">${icon('trash')}</button>` : ''}`,
    onMount: (m, close) => {
      m.addEventListener('click', async (e) => {
        const sale = e.target.closest('[data-sale]'); if (sale) { close(); openSaleDrawer(sale.dataset.sale); return; }
        const a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'edit') { close(); clientForm(c); }
        if (a.dataset.act === 'sell') { close(); openSaleForm({ clientId: c._id, onSaved: refresh }); }
        if (a.dataset.act === 'del' && await confirmBox('ক্লায়েন্ট মুছে ফেলবেন?')) { try { await del('/api/clients/' + c._id); close(); refresh(); } catch (err) { errToast(err); } }
      });
    },
  });
}

// ======================= LEADS =======================
const STAGES = [['new', 'নতুন লিড', 'var(--c2)'], ['talking', 'কথা চলছে', 'var(--c7)'], ['proposal', 'প্রপোজাল দেওয়া', 'var(--c4)'], ['won', 'ক্লায়েন্ট হয়েছে', 'var(--good)'], ['lost', 'হারিয়েছি', 'var(--bad)']];
export async function leadsPage(el) {
  const teamId = isStaff() ? S.team : '';
  const leads = await get('/api/leads' + qs({ teamId }));
  const thisMonth = leads.filter((l) => (l.createdAt || '').startsWith(S.month));
  const won = thisMonth.filter((l) => l.stage === 'won').length;
  const html = `
  <div class="page-head"><div><h1>লিড পাইপলাইন</h1><p>এই মাসে ${thisMonth.length}টা লিড · ${won}টা ক্লায়েন্ট হয়েছে${thisMonth.length ? ` (${Math.round((won / thisMonth.length) * 100)}% কনভার্শন)` : ''}</p></div>
    ${S.user.role !== 'accounts' ? `<button class="btn primary" data-act="add">${icon('plus')} নতুন লিড</button>` : ''}</div>
  <div class="kanban">${STAGES.map(([k, label, c]) => {
    const items = leads.filter((l) => l.stage === k);
    return `<div class="kcol"><div class="row between"><b class="row"><i class="dot" style="background:${c}"></i>${label}</b><span class="chip">${items.length}</span></div>
      ${items.slice(0, k === 'won' || k === 'lost' ? 15 : 100).map((l) => `<div class="kcard">
        <b>${esc(l.name || l.pageName)}</b>${l.value ? `<span class="chip" style="float:right">${tk(l.value)}</span>` : ''}
        <div class="small muted">${esc([l.pageName && l.name ? l.pageName : '', l.phone, l.service].filter(Boolean).join(' · '))}</div>
        ${l.nextFollowUp ? `<div class="tiny" style="margin-top:4px;color:${l.nextFollowUp <= S.today ? 'var(--bad)' : 'var(--muted)'}">${icon('clock', 'ico')} ফলোআপ ${dateFmt(l.nextFollowUp)}</div>` : ''}
        ${l.stage === 'lost' && l.lostReason ? `<div class="tiny muted">কারণ: ${esc(l.lostReason)}</div>` : ''}
        ${isStaff() && !teamId ? `<div class="tiny faint">${esc(teamById(l.teamId).name || '')}</div>` : ''}
        ${S.user.role !== 'accounts' ? `<div class="row" style="margin-top:8px;gap:6px">
          ${k !== 'won' && k !== 'lost' ? `<select class="btn sm" data-stage="${l._id}" style="height:31px;width:auto">${STAGES.map(([sk, sl]) => `<option value="${sk}" ${sk === k ? 'selected' : ''}>${sl}</option>`).join('')}</select>
          <button class="btn sm primary" data-act="convert" data-id="${l._id}">সেল করুন</button>` : ''}
          <button class="btn sm icon ghost" data-act="edit" data-id="${l._id}">${icon('edit')}</button></div>` : ''}
      </div>`).join('')}</div>`;
  }).join('')}</div>`;
  mount(el, html, {
    add: () => leadForm(null),
    edit: (b) => leadForm(leads.find((l) => l._id === b.dataset.id)),
    convert: async (b) => {
      const l = leads.find((x) => x._id === b.dataset.id);
      const { client } = await post(`/api/leads/${l._id}/convert`);
      openSaleForm({ clientId: client._id, leadId: l._id, onSaved: refresh });
    },
  }, (root) => {
    root.querySelectorAll('[data-stage]').forEach((s) => s.addEventListener('change', async () => {
      let lostReason;
      if (s.value === 'lost') { lostReason = prompt('কেন হারালেন? (দাম বেশি, সাড়া দেয়নি, অন্য এজেন্সি…)'); if (!lostReason) { s.value = leads.find((l) => l._id === s.dataset.stage).stage; return; } }
      if (s.value === 'won') { s.closest('.kcard').querySelector('[data-act=convert]').click(); return; }
      try { await put('/api/leads/' + s.dataset.stage, { stage: s.value, lostReason }); refresh(); } catch (e) { errToast(e); }
    }));
  });
}

function leadForm(l) {
  modal({
    title: l ? 'লিড এডিট' : 'নতুন লিড',
    body: `<form id="lf" class="form-grid">
      ${!l && isCeo() ? `<label class="field full">টিম<select name="teamId">${S.teams.filter((t) => t.active !== false).map((t) => `<option value="${t._id}" ${t._id === S.team ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : ''}
      <label class="field">নাম<input name="name" value="${esc(l ? l.name : '')}"></label>
      <label class="field">পেজ<input name="pageName" value="${esc(l ? l.pageName : '')}"></label>
      <label class="field">ফোন<input name="phone" value="${esc(l ? l.phone : '')}" inputmode="tel"></label>
      <label class="field">কী সার্ভিস চায়<input name="service" value="${esc(l ? l.service : '')}"></label>
      <label class="field">আনুমানিক মূল্য (৳)<input name="value" type="number" value="${l ? l.value || '' : ''}"></label>
      <label class="field">পরের ফলোআপ<input name="nextFollowUp" type="date" value="${l ? l.nextFollowUp || '' : ''}"></label>
      <label class="field">স্টেজ<select name="stage">${STAGES.map(([k, s]) => `<option value="${k}" ${(l ? l.stage : 'new') === k ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <label class="field">সোর্স<input name="source" value="${esc(l ? l.source : '')}"></label>
      <label class="field full">হারানোর কারণ (যদি হারায়)<input name="lostReason" value="${esc(l ? l.lostReason || '' : '')}"></label>
      <label class="field full">নোট<textarea name="note">${esc(l ? l.note : '')}</textarea></label></form>`,
    foot: `${l ? '<button class="btn danger" data-del>মুছুন</button>' : ''}<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>`,
    onMount: (m, close) => {
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try { const d = formData(m.querySelector('#lf')); if (l) await put('/api/leads/' + l._id, d); else await post('/api/leads', d); close(); refresh(); } catch (err) { errToast(err); }
      });
      const dl = m.querySelector('[data-del]');
      if (dl) dl.onclick = async () => { if (await confirmBox('লিড মুছে ফেলবেন?')) { await del('/api/leads/' + l._id); close(); refresh(); } };
    },
  });
}

import {
  S, get, post, put, del, qs, esc, tk, usd, pct, icon, mount, modal, confirmBox, toast, errToast, withBusy, uploadImage, formData, download,
  isCeo, isStaff, isTeam, teamById, memberById, monthName, dateFmt, bandChip, statusChip, STATUS, monthClosed,
} from '../ui.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));

// ======================= SALES LIST =======================
export async function salesPage(el, { query }) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/sales' + qs({ month: S.month, teamId }));
  const showTeam = isStaff() && !teamId;
  const team = isTeam() ? teamById(S.user.teamId) : teamId ? teamById(teamId) : null;
  const members = team && team.mode === 'individual' ? S.members.filter((m) => m.teamId === team._id) : [];
  const closed = monthClosed(S.month);
  const html = `
  <div class="page-head"><div><h1>সেলস</h1><p>${monthName(S.month)}${closed ? ' · <span class="chip">' + icon('lock') + ' লক করা</span>' : ''}</p></div>
    <div class="row">
      <a class="btn" href="/api/export/sales.csv${qs({ month: S.month, teamId })}">${icon('download')} Excel (CSV)</a>
      ${S.user.role !== 'accounts' ? `<button class="btn primary" data-act="new">${icon('plus')} নতুন সেল</button>` : ''}
    </div></div>
  <div class="grid g4" style="margin-bottom:16px" id="summary"></div>
  <div class="card">
    <div class="toolbar">
      <div class="search grow">${icon('search')}<input id="q" placeholder="ক্লায়েন্ট, পেজ, ফোন বা TrxID খুঁজুন"></div>
      <select id="fType"><option value="">সব ক্লায়েন্ট</option><option value="new">শুধু নতুন ক্লায়েন্ট (এই মাসে)</option><option value="old">শুধু পুরাতন ক্লায়েন্ট</option></select>
      <select id="fStatus"><option value="">সব স্ট্যাটাস</option>${Object.entries(STATUS).map(([k, [l]]) => `<option value="${k}">${l}</option>`).join('')}<option value="due">টাকা বাকি আছে</option><option value="renew">৩ দিনে রিনিউ</option></select>
      ${members.length ? `<select id="fMember"><option value="">সব মেম্বার</option>${members.map((m) => `<option value="${m._id}">${esc(m.name)}</option>`).join('')}</select>` : ''}
      <select id="fSvc"><option value="">সব সার্ভিস</option>${[...new Set(S.services.map((x) => x.category))].map((c) => `<option>${esc(c)}</option>`).join('')}</select>
    </div>
    <div class="table-wrap"><table class="t cards"><thead><tr>
      <th>তারিখ</th><th>ক্লায়েন্ট</th><th>সার্ভিস</th>${showTeam ? '<th>টিম</th>' : ''}<th>কে</th><th class="num">মোট</th><th class="num">পেমেন্ট</th><th>মার্জিন</th>${isCeo() ? '<th class="num">Profit</th>' : ''}<th>স্ট্যাটাস</th>
    </tr></thead><tbody id="rows"></tbody></table></div>
  </div>`;
  const in3 = new Date(Date.now() + 3 * 864e5 + 6 * 36e5).toISOString().slice(0, 10);
  function apply(root) {
    const q = root.querySelector('#q').value.toLowerCase();
    const ft = root.querySelector('#fType').value; const fs = root.querySelector('#fStatus').value;
    const fm = root.querySelector('#fMember') ? root.querySelector('#fMember').value : '';
    const fc = root.querySelector('#fSvc').value;
    const rows = list.filter((s) => {
      if (q && ![s.client.name, s.client.pageName, s.client.phone, ...(s.payments || []).map((p) => p.trxId)].join(' ').toLowerCase().includes(q)) return false;
      if (ft === 'new' && !s.isNew) return false; if (ft === 'old' && s.isNew) return false;
      if (fs === 'due' ? !(s.due > 0) : fs === 'renew' ? !(s.endDate && s.endDate >= S.today && s.endDate <= in3) : fs && s.status !== fs) return false;
      if (fm && !s.members.some((m) => m.memberId === fm)) return false;
      if (fc && !s.items.some((i) => i.category === fc)) return false;
      return true;
    });
    const sum = (k) => rows.reduce((a, s) => a + (s[k] || 0), 0);
    const newRows = rows.filter((s) => s.isNew);
    const newClients = new Set(newRows.map((s) => s.clientId)).size;
    root.querySelector('#summary').innerHTML = `
      <div class="card kpi"><div class="label">মোট সেল (${rows.length}টা)</div><div class="value">${tk(sum('net'))}</div><div class="foot">${usd(sum('usd'))} ডলার সেল</div></div>
      <div class="card kpi"><div class="label">নতুন ক্লায়েন্ট এই মাসে</div><div class="value">${newClients} জন</div><div class="foot">${tk(newRows.reduce((a, s) => a + s.net, 0))} এসেছে নতুনদের থেকে</div></div>
      <div class="card kpi"><div class="label">পাওয়া গেছে</div><div class="value">${tk(sum('paid'))}</div><div class="foot">ভেরিফাইড ${tk(sum('verified'))}</div></div>
      <div class="card kpi"><div class="label">বাকি</div><div class="value" style="color:${sum('due') ? 'var(--warn)' : 'inherit'}">${tk(sum('due'))}</div><div class="foot">${rows.filter((s) => s.due > 0).length}টা সেলে টাকা বাকি</div></div>`;
    root.querySelector('#rows').innerHTML = rows.length ? rows.map((s) => `
      <tr class="click" data-act="open" data-id="${s._id}">
        <td data-l="তারিখ" class="num">${dateFmt(s.date)}</td>
        <td data-l="ক্লায়েন্ট"><b>${esc(s.client.name)}</b> ${s.isNew ? '<span class="chip accent">নতুন</span>' : ''}<div class="small muted hide-m">${esc(s.client.pageName || s.client.phone || '')}</div></td>
        <td data-l="সার্ভিস" class="small">${esc(s.items.map((i) => i.name + (i.usd ? ` ($${i.usd})` : '')).join(', '))}</td>
        ${showTeam ? `<td data-l="টিম"><span class="row nowrap small"><i class="dot" style="background:${s.teamColor}"></i>${esc(s.teamName)}</span></td>` : ''}
        <td data-l="কে" class="small">${s.members.length ? esc(s.members.map((m) => m.name + (m.pct < 100 ? ` ${m.pct}%` : '')).join(', ')) : '<span class="faint">টিম</span>'}</td>
        <td data-l="মোট" class="num"><b>${tk(s.total)}</b>${s.refunded ? `<div class="tiny" style="color:var(--bad)">−${tk(s.refunded)} রিফান্ড</div>` : ''}</td>
        <td data-l="পেমেন্ট" class="num">${s.due > 0 ? `<span style="color:var(--warn)">বাকি ${tk(s.due)}</span>` : '<span style="color:var(--good)">পরিশোধ ✓</span>'}${s.payments.some((p) => !p.verified) ? '<div class="tiny faint">ভেরিফাই বাকি</div>' : ''}</td>
        <td data-l="মার্জিন">${bandChip(s.band)}</td>
        ${isCeo() ? `<td data-l="Profit" class="num">${tk(s.profit)}<div class="tiny faint">${pct(s.margin, 1)}</div></td>` : ''}
        <td data-l="স্ট্যাটাস">${statusChip(s.status)}</td>
      </tr>`).join('') : `<tr><td colspan="10"><div class="empty"><div class="big">🔍</div>কোনো সেল পাওয়া যায়নি</div></td></tr>`;
  }
  mount(el, html, {
    new: () => openSaleForm({ onSaved: refresh }),
    open: (r) => openSaleDrawer(r.dataset.id),
  }, (root) => {
    if (query.due) root.querySelector('#fStatus').value = 'due';
    if (query.renewals) root.querySelector('#fStatus').value = 'renew';
    if (query.type) root.querySelector('#fType').value = query.type;
    ['#q', '#fType', '#fStatus', '#fMember', '#fSvc'].forEach((id) => { const e = root.querySelector(id); if (e) e.addEventListener(id === '#q' ? 'input' : 'change', () => apply(root)); });
    apply(root);
  });
}

// ======================= SALE FORM =======================
function serviceOptions(sel) {
  const groups = {};
  S.services.filter((s) => s.active !== false || s._id === sel).forEach((s) => { (groups[s.category] = groups[s.category] || []).push(s); });
  return '<option value="">সার্ভিস বাছাই করুন</option>' + Object.entries(groups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((s) => `<option value="${s._id}" data-pricing="${s.pricing}" ${s._id === sel ? 'selected' : ''}>${esc(s.name)}${s.pricing === 'usd' ? ' ($)' : s.pricing === 'usd_custom' ? ' ($ · নিজের রেট)' : ''}</option>`).join('')}</optgroup>`).join('');
}
const vendorOptions = (sel) => '<option value="">ভ্যান্ডর</option>' + S.vendors.map((v) => `<option value="${v._id}" ${v._id === sel ? 'selected' : ''}>${esc(v.name)}</option>`).join('');

function itemRow(it = {}) {
  const svc = S.services.find((s) => s._id === it.serviceId);
  const isUsd = svc && (svc.pricing === 'usd' || svc.pricing === 'usd_custom');
  const isCustom = svc && svc.pricing === 'usd_custom';
  const ovr = svc && svc.pricing === 'usd' && it.clientRate && Number(it.clientRate) !== Number(S.settings.clientRate);
  return `<div class="item-line ${isCustom || ovr ? 'custom' : ''}" data-item ${ovr ? 'data-unlocked="1"' : ''}>
    <label class="field">সার্ভিস<select name="serviceId">${serviceOptions(it.serviceId)}</select></label>
    <label class="field ${isUsd ? '' : 'hide'}" data-usd>ডলার ($)<input name="usd" type="number" step="0.01" min="0" inputmode="decimal" value="${it.usd || ''}"></label>
    <label class="field ${isCustom || ovr ? '' : 'hide'}" data-crate>রেট (৳/$)<input name="clientRate" type="number" step="0.01" min="50" inputmode="decimal" placeholder="যেমন 142" value="${it.pricing === 'usd_custom' || ovr ? it.clientRate : ''}"></label>
    <label class="field ${isUsd ? '' : 'hide'}" data-usd>কোন ভ্যান্ডর থেকে<select name="vendorId">${vendorOptions(it.vendorId || (S.vendors.length === 1 ? S.vendors[0]._id : ''))}</select></label>
    <label class="field ${isUsd || !svc ? 'hide' : ''}" data-fixed style="grid-column: span 2">দাম (৳)<input name="price" type="number" step="1" min="0" inputmode="numeric" value="${it.pricing === 'fixed' ? it.price : ''}"></label>
    <button type="button" class="btn icon danger" data-act="rmItem" title="বাদ দিন" style="align-self:end">${icon('trash')}</button>
    <div class="calc-line" data-calc></div>
    <button type="button" class="rate-unlock ${svc && svc.pricing === 'usd' ? '' : 'hide'}" data-act="unlockRate" data-unlockbtn></button>
  </div>`;
}

export async function openSaleForm({ sale = null, clientId = '', leadId = '', onSaved } = {}) {
  if (S.user.role === 'accounts') return toast('Accounts সেল এন্ট্রি দিতে পারে না', 'err');
  const editing = !!sale;
  const ceoTeam = S.teams.find((t) => t.kind === 'ceo');
  let teamId = sale ? sale.teamId : isTeam() ? S.user.teamId : (S.team || (ceoTeam && ceoTeam._id));
  let clients = await get('/api/clients' + qs({ teamId }));
  const rate = S.settings.clientRate;
  const pm = S.settings.paymentMethods || [];
  const teamSelect = isCeo() && !editing ? `<label class="field">কোন টিমের সেল<select name="teamId">${S.teams.filter((t) => t.active !== false).map((t) => `<option value="${t._id}" ${t._id === teamId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : '';
  const body = `<form id="saleForm" class="stack">
    <div class="form-grid">
      ${teamSelect}
      <label class="field ${teamSelect ? '' : 'full'}">ক্লায়েন্ট <span class="hint">নাম/ফোন লিখে খুঁজুন অথবা নতুন যোগ করুন</span>
        <div class="row nowrap"><select name="clientId" class="grow" id="clientSel"></select><button type="button" class="btn" data-act="newClient">${icon('plus')} নতুন</button></div>
      </label>
      <div class="full hide card" id="newClientBox" style="background:var(--surface-2);box-shadow:none">
        <div class="form-grid">
          <label class="field">ক্লায়েন্টের নাম<input name="c_name"></label>
          <label class="field">ফেসবুক পেজের নাম<input name="c_pageName"></label>
          <label class="field">ফোন / WhatsApp<input name="c_phone" inputmode="tel"></label>
          <label class="field">পেজ লিংক<input name="c_pageLink" placeholder="https://facebook.com/..."></label>
          <label class="field">ব্যবসার ধরন<input name="c_businessType" placeholder="ক্লোথিং, ফুড, রিয়েল এস্টেট…"></label>
          <label class="field">কোথা থেকে এসেছে<select name="c_source"><option>Facebook Ad</option><option>Referral</option><option>Organic</option><option>Old client</option><option>Walk-in</option><option>Other</option></select></label>
        </div>
      </div>
      <label class="field">তারিখ<input name="date" type="date" value="${sale ? sale.date : S.today}" required></label>
      <label class="field">স্ট্যাটাস<select name="status">${Object.entries(STATUS).filter(([k]) => k !== 'refunded').map(([k, [l]]) => `<option value="${k}" ${(sale ? sale.status : 'running') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <div><div class="row between"><h3>সার্ভিস</h3><span class="small muted">সাধারণ ডলার রেট ৳${rate}/$ · অ্যাড অ্যাকাউন্টে নিজের রেট</span></div>
      <div id="items" style="margin-top:8px">${(sale ? sale.items : [{}]).map(itemRow).join('')}</div>
      <button type="button" class="btn sm" data-act="addItem">${icon('plus')} আরেকটা সার্ভিস</button></div>
    <div class="form-grid">
      <label class="field">ডিসকাউন্ট (৳)<input name="discount" type="number" min="0" value="${sale ? sale.discount || '' : ''}"></label>
      <label class="field">ডিসকাউন্টের কারণ<input name="discountReason" value="${esc(sale ? sale.discountReason || '' : '')}"></label>
      <label class="field">সার্ভিস শেষ হবে <span class="hint">রিনিউ রিমাইন্ডারের জন্য</span><input name="endDate" type="date" value="${sale && sale.endDate ? sale.endDate : ''}"></label>
      <label class="field">নোট<input name="note" value="${esc(sale ? sale.note || '' : '')}"></label>
    </div>
    <div id="splitBox"></div>
    ${editing ? '' : `<details ${''}><summary style="cursor:pointer;font-weight:650">পেমেন্ট পেয়েছেন? এখনই যোগ করুন</summary>
      <div class="form-grid" style="margin-top:12px">
        <label class="field">টাকা (৳)<input name="p_amount" type="number" min="0" inputmode="numeric"></label>
        <label class="field">মাধ্যম<select name="p_method"><option value="">বাছাই করুন</option>${pm.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
        <label class="field">TrxID / রেফারেন্স<input name="p_trxId"></label>
        <label class="field">স্ক্রিনশট<input name="p_proof" type="file" accept="image/*"></label>
      </div></details>`}
    <div class="total-box"><span>মোট <span id="bandPrev"></span></span><span class="amt num" id="totalPrev">৳0</span></div>
  </form>`;
  modal({
    title: editing ? 'সেল এডিট' : 'নতুন সেল', wide: true, body,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-act="save">${icon('check')} সেভ করুন</button>`,
    onMount: (m, close) => {
      const f = m.querySelector('#saleForm');
      const sel = m.querySelector('#clientSel');
      const fillClients = (keep) => {
        sel.innerHTML = '<option value="">ক্লায়েন্ট বাছাই করুন</option>' + clients.map((c) => `<option value="${c._id}">${esc(c.name)}${c.pageName && c.pageName !== c.name ? ' · ' + esc(c.pageName) : ''}${c.phone ? ' · ' + esc(c.phone) : ''}</option>`).join('');
        sel.value = keep || '';
      };
      fillClients(sale ? sale.clientId : clientId);
      const splitBox = m.querySelector('#splitBox');
      const renderSplit = () => {
        const t = teamById(teamId);
        const mem = S.members.filter((x) => x.teamId === teamId && x.active !== false);
        if (t.mode !== 'individual' || !mem.length) { splitBox.innerHTML = t.mode === 'shared' ? '<div class="small muted">এই টিমের সেল পুরো টিমের নামে যায় (শেয়ার্ড)।</div>' : ''; return; }
        const cur = sale && sale.teamId === teamId ? sale.members : (mem.length === 1 ? [{ memberId: mem[0]._id, pct: 100 }] : []);
        splitBox.innerHTML = `<h3>কার ক্লায়েন্ট? <span class="small muted">দুজন মিলে আনলে ভাগ করে দিন (মোট ১০০%)</span></h3><div class="row" style="margin-top:8px">
          ${mem.map((x) => { const c = cur.find((y) => y.memberId === x._id); return `<label class="chip" style="padding:6px 10px;font-size:.9em"><input type="checkbox" data-mem="${x._id}" ${c ? 'checked' : ''}> ${esc(x.name)} <input type="number" data-pct="${x._id}" value="${c ? c.pct : ''}" min="0" max="100" style="width:64px;height:28px;padding:0 6px" ${c ? '' : 'disabled'}>%</label>`; }).join('')}</div>`;
        splitBox.querySelectorAll('[data-mem]').forEach((cb) => cb.addEventListener('change', () => {
          const boxes = [...splitBox.querySelectorAll('[data-mem]')]; const on = boxes.filter((b) => b.checked);
          boxes.forEach((b) => { const inp = splitBox.querySelector(`[data-pct="${b.dataset.mem}"]`); inp.disabled = !b.checked; inp.value = b.checked ? Math.round(100 / on.length) : ''; });
          if (on.length === 3) splitBox.querySelector(`[data-pct="${on[2].dataset.mem}"]`).value = 34;
        }));
      };
      renderSplit();
      const ts = f.querySelector('[name=teamId]');
      if (ts) ts.addEventListener('change', async () => { teamId = ts.value; clients = await get('/api/clients' + qs({ teamId })); fillClients(''); renderSplit(); });

      const readItems = () => [...m.querySelectorAll('[data-item]')].map((row) => {
        const sid = row.querySelector('[name=serviceId]').value; const svc = S.services.find((s) => s._id === sid);
        if (!svc) return null;
        if (svc.pricing === 'usd_custom') return { serviceId: sid, usd: Number(row.querySelector('[name=usd]').value), clientRate: Number(row.querySelector('[name=clientRate]').value), vendorId: row.querySelector('[name=vendorId]').value };
        if (svc.pricing === 'usd') {
          const o = { serviceId: sid, usd: Number(row.querySelector('[name=usd]').value), vendorId: row.querySelector('[name=vendorId]').value };
          const cr = Number(row.querySelector('[name=clientRate]').value);
          if (row.dataset.unlocked === '1' && cr > 0) o.clientRate = cr;
          else if (row.dataset.relocked === '1') o.clientRate = rate; // back to the default rate
          return o;
        }
        return { serviceId: sid, price: Number(row.querySelector('[name=price]').value) };
      });
      let t;
      const recalc = () => {
        m.querySelectorAll('[data-item]').forEach((row) => {
          const sid = row.querySelector('[name=serviceId]').value; const svc = S.services.find((s) => s._id === sid);
          const isUsd = svc && (svc.pricing === 'usd' || svc.pricing === 'usd_custom');
          const isCustom = svc && svc.pricing === 'usd_custom';
          const isStd = svc && svc.pricing === 'usd';
          const unlocked = isStd && row.dataset.unlocked === '1';
          const r = isCustom || unlocked ? Number(row.querySelector('[name=clientRate]').value) || 0 : rate;
          row.classList.toggle('custom', !!(isCustom || unlocked));
          row.querySelectorAll('[data-usd]').forEach((x) => x.classList.toggle('hide', !isUsd));
          row.querySelectorAll('[data-crate]').forEach((x) => x.classList.toggle('hide', !(isCustom || unlocked)));
          row.querySelectorAll('[data-fixed]').forEach((x) => x.classList.toggle('hide', !svc || isUsd));
          const ub = row.querySelector('[data-unlockbtn]');
          ub.classList.toggle('hide', !isStd); ub.classList.toggle('on', !!unlocked);
          ub.textContent = unlocked ? `🔓 বিশেষ রেট চালু · ডিফল্ট ৳${rate}-এ ফেরত যেতে চাপুন` : `🔒 ডিফল্ট ৳${rate}/$ · বিশেষ রেট দিতে আনলক করুন`;
          const u = Number(row.querySelector('[name=usd]').value) || 0;
          const tag = unlocked && r && r !== rate ? `<span class="rate-tag">বিশেষ রেট ৳${r}</span>` : '';
          row.querySelector('[data-calc]').innerHTML = isUsd && u ? (r ? `$${u} × ৳${r} = <b>${tk(u * r)}</b> ${tag}` : (unlocked ? 'বিশেষ রেট (৳/$) লিখুন' : 'এই ক্লায়েন্টের সাথে ঠিক করা রেট (৳/$) লিখুন')) : '';
        });
        const items = readItems().filter(Boolean);
        const gross = items.reduce((a, i) => a + (i.usd ? i.usd * (i.clientRate || rate) : i.price || 0), 0);
        m.querySelector('#totalPrev').textContent = tk(Math.max(0, gross - (Number(f.discount.value) || 0)));
        clearTimeout(t);
        t = setTimeout(async () => {
          try { const p = await post('/api/sales/preview', { items, discount: f.discount.value, date: f.date.value }); m.querySelector('#bandPrev').innerHTML = p.total ? '· মার্জিন ' + bandChip(p.band) : ''; } catch { /* ignore */ }
        }, 350);
      };
      m.addEventListener('input', recalc); m.addEventListener('change', recalc);
      recalc();
      m.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-act]'); if (!a) return;
        const act = a.dataset.act;
        if (act === 'addItem') { m.querySelector('#items').insertAdjacentHTML('beforeend', itemRow()); recalc(); }
        if (act === 'unlockRate') {
          const row = a.closest('[data-item]'); const inp = row.querySelector('[name=clientRate]');
          if (row.dataset.unlocked === '1') { delete row.dataset.unlocked; row.dataset.relocked = '1'; inp.value = ''; }
          else { row.dataset.unlocked = '1'; delete row.dataset.relocked; inp.value = ''; inp.placeholder = `যেমন ${rate - 10}`; recalc(); inp.focus(); }
          recalc();
        }
        if (act === 'rmItem') { if (m.querySelectorAll('[data-item]').length > 1) a.closest('[data-item]').remove(); recalc(); }
        if (act === 'newClient') { const box = m.querySelector('#newClientBox'); box.classList.toggle('hide'); if (!box.classList.contains('hide')) { sel.value = ''; box.querySelector('input').focus(); } }
        if (act === 'save') {
          e.preventDefault();
          await withBusy(a, async () => {
            try {
              const d = formData(f);
              let cid = d.clientId;
              if (!m.querySelector('#newClientBox').classList.contains('hide') && (d.c_name || d.c_pageName)) {
                try {
                  const c = await post('/api/clients', { teamId, name: d.c_name, pageName: d.c_pageName, phone: d.c_phone, pageLink: d.c_pageLink, businessType: d.c_businessType, source: d.c_source });
                  cid = c._id;
                } catch (err) { if (err.status === 409 && err.data && err.data.existing) { cid = err.data.existing._id; toast('এই নাম্বারের ক্লায়েন্ট আগে থেকেই ছিল — সেটাই ব্যবহার হলো'); } else throw err; }
              }
              if (!cid) throw new Error('ক্লায়েন্ট বাছাই করুন বা নতুন যোগ করুন');
              const items = readItems();
              if (items.some((x) => !x)) throw new Error('প্রতিটা লাইনে সার্ভিস বাছাই করুন');
              const splits = [...splitBox.querySelectorAll('[data-mem]')].filter((b) => b.checked).map((b) => ({ memberId: b.dataset.mem, pct: Number(splitBox.querySelector(`[data-pct="${b.dataset.mem}"]`).value) }));
              const payload = { teamId, clientId: cid, date: d.date, status: d.status, items, discount: d.discount, discountReason: d.discountReason, endDate: d.endDate || null, note: d.note, memberSplits: splits, leadId };
              if (!editing && Number(d.p_amount) > 0) {
                const file = f.querySelector('[name=p_proof]').files[0];
                payload.payment = { amount: d.p_amount, method: d.p_method, trxId: d.p_trxId, date: d.date, proof: file ? await uploadImage(file) : '' };
              }
              const out = editing ? await put('/api/sales/' + sale._id, payload) : await post('/api/sales', payload);
              toast(editing ? 'সেল আপডেট হয়েছে' : `সেল সেভ হয়েছে — ${tk(out.total)}`, 'ok');
              close();
              if (onSaved) onSaved(out);
            } catch (err) { errToast(err); }
          });
        }
      });
    },
  });
}

// ======================= SALE DRAWER =======================
export async function openSaleDrawer(id) {
  const s = await get('/api/sales/' + id);
  const ceo = isCeo(); const staff = isStaff();
  const canEdit = S.user.role !== 'accounts' && (!monthClosed(s.date.slice(0, 7)) || ceo);
  const pm = S.settings.paymentMethods || [];
  const wa = s.client.phone ? `https://wa.me/88${String(s.client.phone).replace(/\D/g, '').slice(-11)}?text=${encodeURIComponent(`আসসালামু আলাইকুম ${s.client.name}, MOAS BD থেকে আপনার ইনভয়েস: মোট ${tk(s.total)}, পরিশোধ ${tk(s.paid)}, বাকি ${tk(s.due)}। ধন্যবাদ!`)}` : '';
  const body = `
    <div class="stack">
      <div class="row between"><div><h2>${esc(s.client.name)} ${s.isNew ? '<span class="chip accent">নতুন ক্লায়েন্ট</span>' : '<span class="chip">পুরাতন ক্লায়েন্ট</span>'}</h2>
        <div class="small muted">${esc(s.client.pageName || '')} ${s.client.phone ? '· ' + esc(s.client.phone) : ''} ${s.client.pageLink ? `· <a href="${esc(s.client.pageLink)}" target="_blank" rel="noopener">পেজ</a>` : ''}</div></div>${statusChip(s.status)}</div>
      <div class="row small muted">${dateFmt(s.date)} · <i class="dot" style="background:${s.teamColor}"></i> ${esc(s.teamName)} ${s.members.length ? '· ' + esc(s.members.map((m) => `${m.name} ${m.pct}%`).join(', ')) : ''} ${s.endDate ? `· শেষ ${dateFmt(s.endDate)}` : ''}</div>
      <table class="t"><thead><tr><th>সার্ভিস</th><th class="num">হিসাব</th><th class="num">দাম</th>${ceo ? '<th class="num">খরচ</th>' : ''}</tr></thead><tbody>
        ${s.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="num small">${i.usd ? `$${i.usd} × ৳${i.clientRate}${i.rateOverride ? '<span class="rate-tag">বিশেষ রেট</span>' : ''}${ceo ? `<div class="tiny faint">${esc((S.vendors.find((v) => v._id === i.vendorId) || {}).name || '')} @ ৳${i.vendorRate}</div>` : `<div class="tiny faint">${esc((S.vendors.find((v) => v._id === i.vendorId) || {}).name || '')}</div>`}` : 'ফিক্সড'}</td><td class="num">${tk(i.price)}</td>${ceo ? `<td class="num">${tk(i.cost)}</td>` : ''}</tr>`).join('')}
      </tbody><tfoot>
        ${s.discount ? `<tr><td colspan="2">ডিসকাউন্ট <span class="small muted">${esc(s.discountReason || '')}</span></td><td class="num">−${tk(s.discount)}</td>${ceo ? '<td></td>' : ''}</tr>` : ''}
        <tr><td colspan="2">মোট</td><td class="num">${tk(s.total)}</td>${ceo ? `<td class="num">${tk(s.cost)}</td>` : ''}</tr></tfoot></table>
      <div class="grid g3">
        <div class="card kpi" style="padding:12px"><div class="label">পেয়েছি</div><div class="value" style="font-size:1.2em">${tk(s.paid)}</div></div>
        <div class="card kpi" style="padding:12px"><div class="label">বাকি</div><div class="value" style="font-size:1.2em;color:${s.due ? 'var(--warn)' : 'var(--good)'}">${tk(s.due)}</div></div>
        <div class="card kpi" style="padding:12px"><div class="label">মার্জিন</div><div class="value" style="font-size:1.2em">${bandChip(s.band)}</div>${ceo ? `<div class="foot">Profit ${tk(s.profit)} · ${pct(s.margin, 1)}</div>` : ''}</div>
      </div>
      ${s.refunded ? `<div class="chip bad" style="padding:8px 12px">রিফান্ড হয়েছে ${tk(s.refunded)} · নেট সেল ${tk(s.net)}</div>` : ''}
      ${s.note ? `<div class="small"><b>নোট:</b> ${esc(s.note)}</div>` : ''}
      <div><div class="row between"><h3>পেমেন্ট</h3></div>
        ${s.payments.length ? s.payments.map((p) => `<div class="list-item"><span class="avatar">${icon('card')}</span><div class="grow"><b class="num">${tk(p.amount)}</b> <span class="small muted">${esc(p.method)} · ${dateFmt(p.date)}</span><div class="tiny muted">${p.trxId ? 'TrxID: ' + esc(p.trxId) : ''} ${p.proof ? `· <a href="${esc(p.proof)}" target="_blank">স্ক্রিনশট</a>` : ''}</div></div>
          ${p.verified ? '<span class="chip good">ভেরিফাইড</span>' : staff ? `<button class="btn sm" data-act="verify" data-id="${p._id}">${icon('check')} ভেরিফাই</button>` : '<span class="chip warn">ভেরিফাই বাকি</span>'}
          ${(staff || (!p.verified && canEdit)) ? `<button class="btn sm icon ghost danger" data-act="delPay" data-id="${p._id}" title="মুছুন">${icon('trash')}</button>` : ''}</div>`).join('') : '<div class="small muted">এখনো কোনো পেমেন্ট নেই</div>'}
        ${s.due > 0 && S.user.role !== 'accounts' || (s.due > 0 && staff) ? `<form id="payForm" class="card" style="margin-top:10px;background:var(--surface-2);box-shadow:none"><div class="form-grid">
          <label class="field">টাকা<input name="amount" type="number" value="${s.due}" min="1" max="${s.due}"></label>
          <label class="field">মাধ্যম<select name="method" required><option value="">বাছাই করুন</option>${pm.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>
          <label class="field">TrxID<input name="trxId"></label>
          <label class="field">তারিখ<input name="date" type="date" value="${S.today}"></label>
          <label class="field full">স্ক্রিনশট (ঐচ্ছিক)<input name="proof" type="file" accept="image/*"></label>
        </div><button class="btn primary sm" style="margin-top:10px" data-act="addPay">${icon('plus')} পেমেন্ট যোগ করুন</button></form>` : ''}
      </div>
      ${s.refunds.length ? `<div><h3>রিফান্ড</h3>${s.refunds.map((r) => `<div class="list-item"><div class="grow"><b>${tk(r.amount)}</b> <span class="small muted">${esc(r.reason || '')}</span></div><span class="chip ${r.status === 'pending' ? 'warn' : r.status === 'rejected' ? '' : 'bad'}">${r.status}</span></div>`).join('')}</div>` : ''}
    </div>`;
  const foot = `
    <a class="btn" href="#/invoice/${s._id}" target="_blank">${icon('print')} ইনভয়েস</a>
    ${wa ? `<a class="btn" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp')} WhatsApp</a>` : ''}
    ${S.user.role !== 'accounts' && s.paid - s.refunded > 0 ? `<button class="btn" data-act="refund">${icon('undo')} রিফান্ড</button>` : ''}
    ${canEdit ? `<button class="btn" data-act="edit">${icon('edit')} এডিট</button><button class="btn danger" data-act="delete">${icon('trash')}</button>` : ''}`;
  modal({
    title: 'সেলের বিস্তারিত', body, foot, drawer: true,
    onMount: (m, close) => {
      m.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-act]'); if (!a) return;
        e.preventDefault();
        try {
          const act = a.dataset.act;
          if (act === 'verify') { await put(`/api/payments/${a.dataset.id}/verify`, {}); toast('ভেরিফাইড ✓', 'ok'); close(); openSaleDrawer(id); refresh(); }
          if (act === 'delPay') { if (!(await confirmBox('এই পেমেন্টটা মুছে ফেলবেন?'))) return; await del('/api/payments/' + a.dataset.id); close(); openSaleDrawer(id); refresh(); }
          if (act === 'addPay') {
            await withBusy(a, async () => {
              const f = m.querySelector('#payForm'); const d = formData(f);
              const file = f.querySelector('[name=proof]').files[0];
              await post(`/api/sales/${id}/payments`, { amount: d.amount, method: d.method, trxId: d.trxId, date: d.date, proof: file ? await uploadImage(file) : '' });
              toast('পেমেন্ট যোগ হয়েছে', 'ok'); close(); openSaleDrawer(id); refresh();
            });
          }
          if (act === 'edit') { close(); openSaleForm({ sale: s, onSaved: () => { refresh(); openSaleDrawer(id); } }); }
          if (act === 'delete') { if (!(await confirmBox('পুরো সেলটা (পেমেন্টসহ) মুছে ফেলবেন? এটা ফেরত আনা যাবে না।', 'মুছে ফেলুন'))) return; await del('/api/sales/' + id); toast('সেল মুছে ফেলা হয়েছে'); close(); refresh(); }
          if (act === 'refund') { close(); openRefundForm(s); }
        } catch (err) { errToast(err); }
      });
    },
  });
}

export function openRefundForm(s) {
  const max = s.paid - s.refunded;
  modal({
    title: 'রিফান্ড রিকোয়েস্ট',
    body: `<form id="rf" class="stack"><p class="small muted">${esc(s.client.name)} · সর্বোচ্চ ${tk(max)} ফেরত দেওয়া যাবে। ${isCeo() ? 'CEO হিসেবে দিলে সাথে সাথে অ্যাপ্রুভ হবে।' : 'CEO অ্যাপ্রুভ করলে কার্যকর হবে।'}</p>
      <label class="field">টাকা (৳)<input name="amount" type="number" min="1" max="${max}" value="${max}" required></label>
      <label class="field">কারণ<select name="reasonType"><option value="client_cancel">ক্লায়েন্ট বাতিল করেছে</option><option value="ad_rejected">অ্যাড রিজেক্ট হয়েছে</option><option value="unused_dollar">খরচ না হওয়া ডলার ফেরত</option><option value="delivery_issue">সার্ভিস ডেলিভারিতে সমস্যা</option><option value="other">অন্যান্য</option></select></label>
      <label class="field">বিস্তারিত<textarea name="reason" placeholder="কী হয়েছিল সংক্ষেপে লিখুন"></textarea></label></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>রিকোয়েস্ট পাঠান</button>',
    onMount: (m, close) => {
      m.querySelector('[data-ok]').onclick = async (e) => {
        await withBusy(e.target, async () => {
          try { await post('/api/refunds', { saleId: s._id, ...formData(m.querySelector('#rf')) }); toast('রিফান্ড রিকোয়েস্ট পাঠানো হয়েছে', 'ok'); close(); refresh(); } catch (err) { errToast(err); }
        });
      };
    },
  });
}

// ======================= INVOICE =======================
export async function invoicePage(el, { arg }) {
  const s = await get('/api/sales/' + arg);
  const c = s.company || {};
  const no = `MB-${s.date.replace(/-/g, '').slice(2)}-${s._id.slice(0, 4).toUpperCase()}`;
  el.innerHTML = `
  <div class="row between no-print" style="max-width:820px;margin:0 auto 14px"><a class="btn" href="#/sales">← ফিরে যান</a><button class="btn primary" data-print>${icon('print')} প্রিন্ট / PDF</button></div>
  <div class="invoice">
    <div class="row between" style="align-items:flex-start">
      <div><span class="wordmark"><img src="/img/logo-icon.webp" alt=""><span><b>MOAS BD</b><small>Get started with your online advertising here</small></span></span></div>
      <div class="right"><h2 style="color:#FF5C00">ইনভয়েস</h2><div class="small">নং: <b>${no}</b></div><div class="small">তারিখ: ${dateFmt(s.date)}</div></div>
    </div>
    <div class="grid g2" style="margin:28px 0">
      <div><div class="tiny" style="color:#64748B;text-transform:uppercase;letter-spacing:.05em">বিল প্রাপক</div><b>${esc(s.client.name)}</b><div class="small">${esc(s.client.pageName || '')}</div><div class="small">${esc(s.client.phone || '')}</div></div>
      <div class="right"><div class="tiny" style="color:#64748B;text-transform:uppercase;letter-spacing:.05em">প্রেরক</div><div class="small">${esc(c.address || '')}</div><div class="small">${esc(c.phone || '')} · ${esc(c.email || '')}</div><div class="small">${esc(c.site || '')}</div></div>
    </div>
    <table class="t"><thead><tr><th>#</th><th>সার্ভিস</th><th class="num">বিবরণ</th><th class="num">টাকা</th></tr></thead><tbody>
      ${s.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.name)}</td><td class="num">${i.usd ? `$${i.usd} × ৳${i.clientRate}` : ''}</td><td class="num">${tk(i.price)}</td></tr>`).join('')}
    </tbody><tfoot>
      ${s.discount ? `<tr><td colspan="3">ডিসকাউন্ট</td><td class="num">−${tk(s.discount)}</td></tr>` : ''}
      <tr><td colspan="3">মোট</td><td class="num">${tk(s.total)}</td></tr>
      <tr><td colspan="3" style="font-weight:500">পরিশোধিত</td><td class="num" style="font-weight:500">${tk(s.paid)}</td></tr>
      ${s.refunded ? `<tr><td colspan="3" style="font-weight:500">ফেরত</td><td class="num" style="font-weight:500">−${tk(s.refunded)}</td></tr>` : ''}
      <tr><td colspan="3" style="color:#FF5C00">বাকি</td><td class="num" style="color:#FF5C00">${tk(s.due)}</td></tr>
    </tfoot></table>
    ${s.payments.length ? `<div class="small" style="margin-top:18px;color:#64748B">পেমেন্ট: ${s.payments.map((p) => `${dateFmt(p.date)} — ${tk(p.amount)} (${esc(p.method)}${p.trxId ? ', ' + esc(p.trxId) : ''})`).join(' · ')}</div>` : ''}
    <div style="margin-top:40px;padding-top:14px;border-top:1px solid #E5E7EB" class="row between small"><span style="color:#64748B">MOAS BD-এর সাথে কাজ করার জন্য ধন্যবাদ।</span><span style="color:#64748B">${esc(c.site || '')}</span></div>
  </div>`;
  el.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => window.print()));
}

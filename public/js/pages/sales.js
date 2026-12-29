import { renderInvoice } from '../invoice-view.js';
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
      <button class="btn" data-act="export">${icon('download')} Excel ডাউনলোড</button>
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
      <th>তারিখ</th><th>ক্লায়েন্ট</th><th>সার্ভিস</th>${showTeam ? '<th>টিম</th>' : ''}<th>কে</th><th class="num">মোট</th><th class="num">পেমেন্ট</th><th>মার্জিন</th>${isCeo() ? '<th class="num">Profit</th>' : ''}<th>স্ট্যাটাস</th><th></th>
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
        <td data-l="সার্ভিস" class="small">${esc(s.items.map((i) => i.name + (i.usd ? ` ($${i.usd})` : i.qty ? ` (${i.qty} ${i.unit || ''})` : '')).join(', '))}</td>
        ${showTeam ? `<td data-l="টিম"><span class="row nowrap small"><i class="dot" style="background:${s.teamColor}"></i>${esc(s.teamName)}</span></td>` : ''}
        <td data-l="কে" class="small">${s.members.length ? esc(s.members.map((m) => m.name + (m.pct < 100 ? ` ${m.pct}%` : '')).join(', ')) : '<span class="faint">টিম</span>'}</td>
        <td data-l="মোট" class="num"><b>${tk(s.total)}</b>${s.refunded ? `<div class="tiny" style="color:var(--bad)">−${tk(s.refunded)} রিফান্ড</div>` : ''}</td>
        <td data-l="পেমেন্ট" class="num">${s.due > 0 ? `<span style="color:var(--warn)">বাকি ${tk(s.due)}</span>` : '<span style="color:var(--good)">পরিশোধ ✓</span>'}${s.payments.some((p) => !p.verified) ? '<div class="tiny faint">ভেরিফাই বাকি</div>' : ''}</td>
        <td data-l="মার্জিন">${bandChip(s.band)}</td>
        ${isCeo() ? `<td data-l="Profit" class="num">${tk(s.profit)}<div class="tiny faint">${pct(s.margin, 1)}</div></td>` : ''}
        <td data-l="স্ট্যাটাস">${statusChip(s.status)}</td>
        <td class="row-acts"><button class="wa-mini" data-wa="${s._id}" title="WhatsApp-এ ইনভয়েস পাঠান">${icon('whatsapp')}</button></td>
      </tr>`).join('') : `<tr><td colspan="11"><div class="empty"><div class="big">${icon('search')}</div>কোনো সেল পাওয়া যায়নি</div></td></tr>`;
  }
  mount(el, html, {
    export: () => exportModal(teamId),
    new: () => openSaleForm({ onSaved: refresh }),
    open: (r) => openSaleDrawer(r.dataset.id),
  }, (root) => {
    root.addEventListener('click', (e) => { const b = e.target.closest('[data-wa]'); if (!b) return; e.preventDefault(); e.stopPropagation(); sendInvoiceWA(b.dataset.wa); }, true);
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

const unitQtyLabel = (svc) => `কতগুলো ${svc && svc.unit ? svc.unit : ''}`.trim();
const unitRateLabel = (svc) => `প্রতি ${svc && svc.per ? svc.per : 1} ${svc && svc.unit ? svc.unit : ''}-এর দাম (৳)`;
const srcOptions = (svc, sel) => (svc && svc.sources ? svc.sources : []).map((x) => `<option value="${x._id}" ${x._id === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
function itemRow(it = {}) {
  const svc = S.services.find((s) => s._id === it.serviceId);
  const isUsd = svc && (svc.pricing === 'usd' || svc.pricing === 'usd_custom');
  const isCustom = svc && svc.pricing === 'usd_custom';
  const ovr = svc && svc.pricing === 'usd' && it.clientRate && Number(it.clientRate) !== Number(S.settings.clientRate);
  const isUnit = svc && svc.pricing === 'unit';
  return `<div class="item-line ${isCustom || ovr ? 'custom' : ''}" data-item ${ovr ? 'data-unlocked="1"' : ''}>
    <label class="field">সার্ভিস<select name="serviceId">${serviceOptions(it.serviceId)}</select></label>
    <label class="field ${isUsd ? '' : 'hide'}" data-usd>ডলার ($)<input name="usd" type="number" step="0.01" min="0" inputmode="decimal" value="${it.usd || ''}"></label>
    <label class="field ${isCustom || ovr ? '' : 'hide'}" data-crate>রেট (৳/$)<input name="clientRate" type="number" step="0.01" min="50" inputmode="decimal" placeholder="যেমন 142" value="${it.pricing === 'usd_custom' || ovr ? it.clientRate : ''}"></label>
    <label class="field ${isUsd ? '' : 'hide'}" data-usd>কোন ভ্যান্ডর থেকে<select name="vendorId">${vendorOptions(it.vendorId || (S.vendors.length === 1 ? S.vendors[0]._id : ''))}</select></label>
    <label class="field ${isUsd || !svc || isUnit ? 'hide' : ''}" data-fixed style="grid-column: span 2">দাম (৳)<input name="price" type="number" step="1" min="0" inputmode="numeric" value="${it.pricing === 'fixed' ? it.price : ''}"></label>
    <label class="field ${isUnit ? '' : 'hide'}" data-unit><span data-qtylbl>${unitQtyLabel(svc)}</span><input name="qty" type="number" step="1" min="0" inputmode="numeric" value="${it.qty || ''}"></label>
    <label class="field ${isUnit ? '' : 'hide'}" data-unit><span data-ratelbl>${unitRateLabel(svc)}</span><input name="unitRate" type="number" step="0.01" min="0" inputmode="decimal" value="${it.pricing === 'unit' ? it.unitRate : (isUnit ? svc.price || '' : '')}"></label>
    <label class="field ${isUnit && (svc.sources || []).length > 1 ? '' : 'hide'}" data-src>কোন প্যানেল থেকে<select name="sourceId">${srcOptions(svc, it.sourceId)}</select></label>
    <button type="button" class="btn icon danger" data-act="rmItem" title="বাদ দিন" style="align-self:end">${icon('trash')}</button>
    <div class="calc-line" data-calc></div>
    <button type="button" class="rate-unlock ${svc && svc.pricing === 'usd' ? '' : 'hide'}" data-act="unlockRate" data-unlockbtn></button>
  </div>`;
}

const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const hue = (n) => { let h = 0; for (const ch of String(n || '')) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
const bnDigits = (v) => String(v || '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d));

// Open the client's WhatsApp with a ready invoice message + link (no copy-paste).
// Excel download with a period picker: today / yesterday / last 5 or 7 days / this month / custom
function exportModal(teamId) {
  const RANGES = [['today', 'আজ'], ['yesterday', 'গতকাল'], ['5d', 'শেষ ৫ দিন'], ['7d', 'শেষ ৭ দিন'], ['month', 'এই মাস'], ['custom', 'তারিখ বাছাই']];
  let range = 'today'; let kind = 'payments';
  modal({
    title: 'Excel ডাউনলোড',
    body: `<div class="xp">
      <b>কী ডাউনলোড করবেন</b>
      <div class="xp-kinds">
        <button type="button" data-k="payments" class="on"><span>${icon('banknote')}</span><div><b>লেনদেন (টাকা পাওয়া)</b><small>ঐ সময়ে যত টাকা এসেছে — প্রতিটা পেমেন্ট আলাদা লাইনে, TrxID, মাধ্যমসহ</small></div></button>
        <button type="button" data-k="sales"><span>${icon('receipt')}</span><div><b>সেলস (ইনভয়েস)</b><small>ঐ সময়ে যত ইনভয়েস হয়েছে — মোট, পাওয়া, বাকিসহ</small></div></button>
      </div>
      <b>সময়</b>
      <div class="xp-ranges">${RANGES.map(([k, l]) => `<button type="button" data-r="${k}" class="${k === range ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="form-grid xp-custom" hidden><label class="field">শুরু<input type="date" id="xpFrom" value="${S.today}"></label><label class="field">শেষ<input type="date" id="xpTo" value="${S.today}"></label></div>
    </div>`,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>${icon('download')} ডাউনলোড</button>`,
    onMount: (m, close) => {
      m.addEventListener('click', (e) => {
        const k = e.target.closest('[data-k]'); if (k) { kind = k.dataset.k; m.querySelectorAll('[data-k]').forEach((x) => x.classList.toggle('on', x === k)); }
        const r = e.target.closest('[data-r]'); if (r) { range = r.dataset.r; m.querySelectorAll('[data-r]').forEach((x) => x.classList.toggle('on', x === r)); m.querySelector('.xp-custom').hidden = range !== 'custom'; }
      });
      m.querySelector('[data-ok]').onclick = () => {
        const p = { teamId };
        if (range === 'month') p.month = S.month; else if (range === 'custom') { p.from = m.querySelector('#xpFrom').value; p.to = m.querySelector('#xpTo').value; if (!p.from || !p.to) return toast('শুরু আর শেষের তারিখ দিন', 'err'); } else p.range = range;
        location.href = `/api/export/${kind === 'sales' ? 'sales' : 'payments'}.csv${qs(p)}`;
        close();
      };
    },
  });
}
export async function sendInvoiceWA(saleId) {
  const w = window.open('about:blank', '_blank'); // open now so the browser doesn't block it
  try {
    const inv = await get(`/api/sales/${saleId}/invoice`);
    if (!inv.waPhone) { if (w) w.close(); return toast('ক্লায়েন্টের WhatsApp নাম্বার নেই — ক্লায়েন্টের প্রোফাইলে নাম্বার যোগ করুন', 'err'); }
    const url = `https://wa.me/${inv.waPhone}?text=${encodeURIComponent(inv.waText)}`;
    if (w) w.location.href = url; else window.location.href = url;
  } catch (e) { if (w) w.close(); errToast(e); }
}
async function sendInvoiceSms(saleId, btn) {
  await withBusy(btn, async () => {
    try { await post(`/api/sales/${saleId}/sms`, {}); toast('SMS পাঠানো হয়েছে ✓', 'ok'); if (btn) { btn.disabled = true; btn.innerHTML = `${icon('check')} SMS গেছে`; } } catch (e) { errToast(e); }
  });
}
function savedModal(out) {
  modal({
    title: 'সেল সেভ হয়েছে',
    body: `<div class="saved-box"><div class="saved-ic">${icon('check')}</div>
      <b>${esc((out.client && out.client.name) || '')}</b><span>মোট ${tk(out.total)} · ${out.due > 0 ? `বাকি ${tk(out.due)}` : 'সম্পূর্ণ পরিশোধিত'}</span>
      <p>ক্লায়েন্টকে এখনই ইনভয়েস পাঠিয়ে দিন — এক ক্লিকে WhatsApp খুলবে, মেসেজ আর লিংক রেডি থাকবে।</p>
      ${out.sms ? (out.sms.ok ? `<div class="saved-note">${icon('check')} ইনভয়েসের SMS ক্লায়েন্টের নাম্বারে চলে গেছে</div>` : `<div class="saved-note bad">SMS যায়নি: ${esc(out.sms.error || '')}</div>`) : ''}</div>`,
    foot: `<button class="btn" data-close>পরে</button><a class="btn" href="#/invoice/${out._id}" data-close>${icon('eye')} ইনভয়েস</a>${S.settings.smsReady && !(out.sms && out.sms.ok) ? `<button class="btn" data-sms>${icon('send')} SMS-এ ইনভয়েস</button>` : ''}<button class="btn wa-primary" data-wa>${icon('whatsapp')} WhatsApp-এ পাঠান</button>`,
    onMount: (m, close) => {
      m.querySelector('[data-wa]').onclick = () => { sendInvoiceWA(out._id); close(); };
      const sb = m.querySelector('[data-sms]'); if (sb) sb.onclick = () => sendInvoiceSms(out._id, sb);
    },
  });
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
  const sec = (n, title, sub, inner, extra = '') => `<section class="sf-sec" ${extra}><div class="sf-sec-h"><span class="sf-num">${n}</span><div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div></div>${inner}</section>`;
  const aiBox = ''; // smart entry box removed on request
  const body = `<div class="sf no-ai ${editing ? 'editing' : ''}">${aiBox}
  <form id="saleForm" class="sf-main">
    ${sec('১', 'ক্লায়েন্ট', 'নাম, পেজ বা ফোন লিখে খুঁজুন — না পেলে নতুন যোগ করুন', `
      ${teamSelect ? `<div class="form-grid" style="margin-bottom:10px">${teamSelect}</div>` : ''}
      <input type="hidden" name="clientId">
      <div class="cbox" id="cbox">
        <div class="cbox-in">${icon('search')}<input id="cq" autocomplete="off" placeholder="ক্লায়েন্ট খুঁজুন… (নাম / পেজ / ফোন)"><span class="cbox-count" id="ccount"></span></div>
        <div class="cbox-list hide" id="clist" role="listbox"></div>
        <div class="cbox-sel hide" id="csel"></div>
      </div>
      <button type="button" class="sf-link" data-act="newClient">${icon('plus')} নতুন ক্লায়েন্ট যোগ করুন</button>
      <div class="hide sf-sub" id="newClientBox">
        <div class="sf-sub-h"><b>নতুন ক্লায়েন্ট</b><button type="button" class="sf-link" data-act="cancelNew">বাতিল</button></div>
        <div class="form-grid">
          <label class="field">ক্লায়েন্টের নাম<input name="c_name"></label>
          <label class="field">ফেসবুক পেজের নাম<input name="c_pageName"></label>
          <label class="field">ফোন / WhatsApp<input name="c_phone" inputmode="tel"></label>
          <label class="field">পেজ লিংক<input name="c_pageLink" placeholder="https://facebook.com/..."></label>
          <label class="field">ব্যবসার ধরন<input name="c_businessType" placeholder="ক্লোথিং, ফুড, রিয়েল এস্টেট…"></label>
          <label class="field">কোথা থেকে এসেছে<select name="c_source"><option>Facebook Ad</option><option>Referral</option><option>Organic</option><option>Old client</option><option>Walk-in</option><option>Other</option></select></label>
        </div>
      </div>
      <div id="splitBox"></div>`)}
    ${sec('২', 'সার্ভিস', `সাধারণ ডলার রেট ৳${rate}/$ · অ্যাড অ্যাকাউন্টে নিজের রেট`, `
      <div id="items">${(sale ? sale.items : [{}]).map(itemRow).join('')}</div>
      <button type="button" class="sf-link" data-act="addItem">${icon('plus')} আরেকটা সার্ভিস</button>`)}
    ${editing ? '' : sec('৩', 'পেমেন্ট', 'টাকা পেয়ে থাকলে এখনই যোগ করুন — পরেও করা যাবে', `
      <input type="hidden" name="p_on" value="">
      <div class="seg" id="paySeg"><button type="button" data-pay="0" class="on">এখনো পাইনি</button><button type="button" data-pay="1">✓ টাকা পেয়েছি</button></div>
      <div id="payBox" class="hide">
        <div class="form-grid" style="margin-top:12px">
          <label class="field">কত টাকা পেয়েছেন (৳)<input name="p_amount" type="number" min="0" inputmode="numeric">
            <span class="quick"><button type="button" data-act="payFull">পুরো টাকা</button><button type="button" data-act="payHalf">অর্ধেক</button></span></label>
          <label class="field">TrxID / রেফারেন্স<input name="p_trxId" placeholder="ঐচ্ছিক"></label>
        </div>
        <div class="field" style="margin-top:10px">কোন মাধ্যমে<input type="hidden" name="p_method">
          <div class="mchips">${pm.map((x) => `<button type="button" data-method="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>
        <label class="field" style="margin-top:10px">স্ক্রিনশট <span class="hint">ঐচ্ছিক</span><input name="p_proof" type="file" accept="image/*"></label>
        
      </div>`)}
    ${sec(editing ? '৩' : '৪', 'অন্যান্য', '', `
      <div class="form-grid">
        <label class="field">তারিখ<input name="date" type="date" value="${sale ? sale.date : S.today}" required></label>
        <label class="field">স্ট্যাটাস<select name="status">${Object.entries(STATUS).filter(([k]) => k !== 'refunded').map(([k, [l]]) => `<option value="${k}" ${(sale ? sale.status : 'running') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field">ডিসকাউন্ট (৳)<input name="discount" type="number" min="0" value="${sale ? sale.discount || '' : ''}"></label>
        <label class="field">ডিসকাউন্টের কারণ<input name="discountReason" value="${esc(sale ? sale.discountReason || '' : '')}"></label>
        <label class="field">সার্ভিস শেষ হবে <span class="hint">রিনিউ রিমাইন্ডারের জন্য</span><input name="endDate" type="date" value="${sale && sale.endDate ? sale.endDate : ''}"></label>
        <label class="field">নোট<input name="note" value="${esc(sale ? sale.note || '' : '')}"></label>
      </div>`)}
    ${editing ? '' : `<section class="sf-sec sf-smsq ${S.settings.smsReady ? '' : 'off'}">
      <div class="sf-sms-row">
        <span class="sf-sms-ic">${icon('send')}</span>
        <div class="grow"><b>ক্লায়েন্টকে SMS পাঠাবেন?${S.settings.smsInvoiceAlways ? ' <span class="chip">বাধ্যতামূলক</span>' : ''}</b><small id="smsTo">${S.settings.smsInvoiceAlways ? 'CEO চালু করে রেখেছেন — প্রতিটা নতুন ইনভয়েসের SMS নিজে থেকে ক্লায়েন্টের নাম্বারে যাবে' : S.settings.smsReady ? 'হ্যাঁ দিলে সাবমিট করার সাথে সাথে ইনভয়েসের SMS (মোট, পরিশোধ, বাকি আর লিংক) ক্লায়েন্টের নাম্বারে যাবে' : 'SMS এখনো চালু হয়নি — CEO সেটিংস → SMS থেকে চালু করলে এখান থেকে পাঠানো যাবে'}</small></div>
        <input type="hidden" name="sendSms" value="${S.settings.smsInvoiceAlways ? '1' : ''}">
        ${S.settings.smsInvoiceAlways ? `<div class="seg" id="smsSeg" title="CEO বাধ্যতামূলক করেছেন"><button type="button" disabled>না</button><button type="button" class="on" disabled>🔒 হ্যাঁ</button></div>`
          : `<div class="seg" id="smsSeg"><button type="button" data-sms="0" class="on">না</button><button type="button" data-sms="1" ${S.settings.smsReady ? '' : 'disabled'}>হ্যাঁ</button></div>`}
      </div></section>`}
    <div class="sf-sum">
      <div><small>মোট বিল <span id="bandPrev"></span></small><b class="num" id="totalPrev">৳0</b></div>
      ${editing ? '' : `<div><small>পেমেন্ট</small><b class="num" id="payPrev">৳0</b></div><div><small>বাকি</small><b class="num" id="duePrev">৳0</b></div>`}
    </div>
  </form></div>`;
  modal({
    title: editing ? 'সেল এডিট' : 'নতুন সেল', wide: true, body,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary sf-save" data-act="save">${icon('check')} সেভ করুন</button>`,
    onMount: (m, close) => {
      m.classList.add('sf-modal');
      const f = m.querySelector('#saleForm');
      const cq = m.querySelector('#cq'); const clist = m.querySelector('#clist'); const csel = m.querySelector('#csel');
      const cIn = m.querySelector('.cbox-in'); const cIdInput = f.querySelector('[name=clientId]');
      const newBox = m.querySelector('#newClientBox');
      let active = 0; let shown = [];
      const norm = (x) => bnDigits(x).toLowerCase();
      const avatar = (c) => `<span class="cav" style="--h:${hue(c.name)}">${esc(initials(c.name))}</span>`;
      const sub = (c) => [c.pageName && c.pageName !== c.name ? c.pageName : '', c.phone].filter(Boolean).map(esc).join(' · ');
      const setClient = (id) => {
        const c = clients.find((x) => x._id === id);
        cIdInput.value = c ? c._id : '';
        clist.classList.add('hide');
        csel.classList.toggle('hide', !c); cIn.classList.toggle('hide', !!c);
        if (c) {
          newBox.classList.add('hide');
          csel.innerHTML = `${avatar(c)}<div class="grow"><b>${esc(c.name)}</b><small>${sub(c) || 'পুরনো ক্লায়েন্ট'}</small></div>
            <span class="cmeta">${c.salesCount ? `${c.salesCount}টা সেল` : 'নতুন'}${c.due > 0 ? ` · <em>বাকি ${tk(c.due)}</em>` : ''}</span>
            <button type="button" class="sf-link" data-act="changeClient">বদলান</button>`;
        }
        try { showSmsTo(); } catch { /* defined a few lines later */ }
      };
      const renderList = () => {
        const q = norm(cq.value.trim());
        const qd = q.replace(/\D/g, '');
        shown = (q ? clients.filter((c) => norm([c.name, c.pageName, c.businessType].join(' ')).includes(q) || (qd.length >= 3 && String(c.phone || '').replace(/\D/g, '').includes(qd))) : clients).slice(0, q ? 30 : 8);
        active = Math.min(active, Math.max(0, shown.length - 1));
        clist.innerHTML = (q ? '' : `<div class="clabel">সাম্প্রতিক ক্লায়েন্ট</div>`)
          + shown.map((c, i) => `<button type="button" class="citem ${i === active ? 'on' : ''}" data-cid="${c._id}">${avatar(c)}<span class="grow"><b>${esc(c.name)}</b><small>${sub(c)}</small></span><span class="cmeta">${c.lastSale ? dateFmt(c.lastSale) : 'নতুন'}</span></button>`).join('')
          + (q && !shown.length ? `<div class="cempty">"${esc(cq.value)}" নামে কাউকে পাওয়া যায়নি</div>` : '')
          + (q ? `<button type="button" class="citem add" data-act="newFromQuery">${icon('plus')} <span class="grow"><b>"${esc(cq.value.trim())}"</b> নামে নতুন ক্লায়েন্ট যোগ করুন</span></button>` : '');
        clist.classList.remove('hide');
      };
      m.querySelector('#ccount').textContent = clients.length ? `${clients.length} জন` : '';
      cq.addEventListener('click', renderList);
      cq.addEventListener('input', () => { active = 0; renderList(); });
      cq.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, shown.length - 1); renderList(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); renderList(); }
        else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) setClient(shown[active]._id); }
        else if (e.key === 'Escape') { e.stopPropagation(); clist.classList.add('hide'); }
      });
      document.addEventListener('mousedown', function off(e) { if (!m.isConnected) return document.removeEventListener('mousedown', off); if (!e.target.closest('#cbox')) clist.classList.add('hide'); });
      const openNew = (name = '', phone = '') => {
        setClient(''); cIn.classList.remove('hide'); clist.classList.add('hide');
        newBox.classList.remove('hide');
        if (name) newBox.querySelector('[name=c_name]').value = name;
        if (phone) newBox.querySelector('[name=c_phone]').value = phone;
        (name ? newBox.querySelector('[name=c_phone]') : newBox.querySelector('input')).focus();
      };
      const showSmsTo = () => {
        const el2 = m.querySelector('#smsTo'); if (!el2 || !S.settings.smsReady) return;
        if (!f.sendSms.value) { el2.textContent = 'হ্যাঁ দিলে সাবমিট করার সাথে সাথে ইনভয়েসের SMS (মোট, পরিশোধ, বাকি আর লিংক) ক্লায়েন্টের নাম্বারে যাবে'; return; }
        const c = clients.find((x) => x._id === cIdInput.value);
        const ph = !newBox.classList.contains('hide') ? newBox.querySelector('[name=c_phone]').value.trim() : (c && c.phone) || '';
        el2.innerHTML = ph ? `✓ সাবমিট করলে <b>${esc(ph)}</b> নাম্বারে ইনভয়েসের SMS যাবে` : '<span style="color:#DC2626">⚠ এই ক্লায়েন্টের ফোন নাম্বার নেই — নাম্বার দিন, নাহলে SMS যাবে না</span>';
      };
      m.addEventListener('input', (e) => { if (e.target.name === 'c_phone') showSmsTo(); });
      setClient(sale ? sale.clientId : clientId);

      const splitBox = m.querySelector('#splitBox');
      const renderSplit = () => {
        const t = teamById(teamId);
        const mem = S.members.filter((x) => x.teamId === teamId && x.active !== false);
        if (t.mode !== 'individual' || !mem.length) { splitBox.innerHTML = t.mode === 'shared' ? '<div class="small muted" style="margin-top:10px">এই টিমের সেল পুরো টিমের নামে যায় (শেয়ার্ড)।</div>' : ''; return; }
        const cur = sale && sale.teamId === teamId ? sale.members : (mem.length === 1 ? [{ memberId: mem[0]._id, pct: 100 }] : []);
        splitBox.innerHTML = `<div class="sf-split"><b>কার ক্লায়েন্ট?</b> <span class="small muted">দুজন মিলে আনলে ভাগ করে দিন (মোট ১০০%)</span><div class="row" style="margin-top:8px">
          ${mem.map((x) => { const c = cur.find((y) => y.memberId === x._id); return `<label class="chip" style="padding:6px 10px;font-size:.9em"><input type="checkbox" data-mem="${x._id}" ${c ? 'checked' : ''}> ${esc(x.name)} <input type="number" data-pct="${x._id}" value="${c ? c.pct : ''}" min="0" max="100" style="width:64px;height:28px;padding:0 6px" ${c ? '' : 'disabled'}>%</label>`; }).join('')}</div></div>`;
        splitBox.querySelectorAll('[data-mem]').forEach((cb) => cb.addEventListener('change', () => {
          const boxes = [...splitBox.querySelectorAll('[data-mem]')]; const on = boxes.filter((b) => b.checked);
          boxes.forEach((b) => { const inp = splitBox.querySelector(`[data-pct="${b.dataset.mem}"]`); inp.disabled = !b.checked; inp.value = b.checked ? Math.round(100 / on.length) : ''; });
          if (on.length === 3) splitBox.querySelector(`[data-pct="${on[2].dataset.mem}"]`).value = 34;
        }));
      };
      renderSplit();
      const ts = f.querySelector('[name=teamId]');
      if (ts) ts.addEventListener('change', async () => { teamId = ts.value; clients = await get('/api/clients' + qs({ teamId })); m.querySelector('#ccount').textContent = clients.length ? `${clients.length} জন` : ''; setClient(''); cq.value = ''; renderSplit(); });

      // payment toggle + method chips
      const paySeg = m.querySelector('#paySeg'); const payBox = m.querySelector('#payBox');
      const setPay = (on) => {
        if (!paySeg) return;
        f.p_on.value = on ? '1' : '';
        paySeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', (b.dataset.pay === '1') === !!on));
        payBox.classList.toggle('hide', !on);
      };
      const setMethod = (v) => {
        if (!paySeg) return;
        f.p_method.value = v || '';
        m.querySelectorAll('[data-method]').forEach((b) => b.classList.toggle('on', b.dataset.method === v));
      };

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
        if (svc.pricing === 'unit') return { serviceId: sid, qty: Number(row.querySelector('[name=qty]').value), unitRate: row.querySelector('[name=unitRate]').value, sourceId: row.querySelector('[name=sourceId]').value };
        return { serviceId: sid, price: Number(row.querySelector('[name=price]').value) };
      });
      let t; let lastTotal = 0;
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
          const isUnit = svc && svc.pricing === 'unit';
          row.querySelectorAll('[data-fixed]').forEach((x) => x.classList.toggle('hide', !svc || isUsd || isUnit));
          row.querySelectorAll('[data-unit]').forEach((x) => x.classList.toggle('hide', !isUnit));
          const srcBox = row.querySelector('[data-src]');
          if (isUnit && row.dataset.svc !== sid) {
            // service just changed: refresh labels, default price and panel list
            row.querySelector('[data-qtylbl]').textContent = unitQtyLabel(svc);
            row.querySelector('[data-ratelbl]').textContent = unitRateLabel(svc);
            const ur = row.querySelector('[name=unitRate]'); if (!ur.value && svc.price) ur.value = svc.price;
            srcBox.querySelector('select').innerHTML = srcOptions(svc, '');
          }
          row.dataset.svc = sid || '';
          const multi = isUnit && (svc.sources || []).length > 1;
          srcBox.classList.toggle('hide', !multi);
          row.classList.toggle('unit', !!isUnit); row.classList.toggle('multi', !!multi);
          const ub = row.querySelector('[data-unlockbtn]');
          ub.classList.toggle('hide', !isStd); ub.classList.toggle('on', !!unlocked);
          ub.textContent = unlocked ? `🔓 বিশেষ রেট চালু · ডিফল্ট ৳${rate}-এ ফেরত যেতে চাপুন` : `🔒 ডিফল্ট ৳${rate}/$ · বিশেষ রেট দিতে আনলক করুন`;
          const u = Number(row.querySelector('[name=usd]').value) || 0;
          const tag = unlocked && r && r !== rate ? `<span class="rate-tag">বিশেষ রেট ৳${r}</span>` : '';
          if (isUnit) {
            const qn = Number(row.querySelector('[name=qty]').value) || 0; const ur = Number(row.querySelector('[name=unitRate]').value) || 0; const per = Number(svc.per) || 1;
            row.querySelector('[data-calc]').innerHTML = qn && ur ? `${qn.toLocaleString('en-IN')} ${esc(svc.unit || '')} ÷ ${per} × ৳${ur} = <b>${tk((qn / per) * ur)}</b>` : `<span class="muted">প্রতি ${per} ${esc(svc.unit || '')} = ৳${svc.price || '?'} (ডিফল্ট) — দরকার হলে দাম বদলাতে পারেন</span>`;
            return;
          }
          row.querySelector('[data-calc]').innerHTML = isUsd && u ? (r ? `$${u} × ৳${r} = <b>${tk(u * r)}</b> ${tag}` : (unlocked ? 'বিশেষ রেট (৳/$) লিখুন' : 'এই ক্লায়েন্টের সাথে ঠিক করা রেট (৳/$) লিখুন')) : '';
        });
        const items = readItems().filter(Boolean);
        const gross = items.reduce((a, i) => { if (i.qty != null) { const sv = S.services.find((x) => x._id === i.serviceId) || {}; return a + ((Number(i.qty) || 0) / (Number(sv.per) || 1)) * (Number(i.unitRate) || 0); } return a + (i.usd ? i.usd * (i.clientRate || rate) : i.price || 0); }, 0);
        lastTotal = Math.max(0, gross - (Number(f.discount.value) || 0));
        m.querySelector('#totalPrev').textContent = tk(lastTotal);
        if (m.querySelector('#payPrev')) {
          const paid = f.p_on.value ? Number(f.p_amount.value) || 0 : 0;
          m.querySelector('#payPrev').textContent = tk(paid);
          const due = Math.max(0, lastTotal - paid);
          const dEl = m.querySelector('#duePrev'); dEl.textContent = tk(due); dEl.classList.toggle('ok', lastTotal > 0 && due === 0);
        }
        clearTimeout(t);
        t = setTimeout(async () => {
          try { const p = await post('/api/sales/preview', { items, discount: f.discount.value, date: f.date.value }); m.querySelector('#bandPrev').innerHTML = p.total ? '· মার্জিন ' + bandChip(p.band) : ''; } catch { /* ignore */ }
        }, 350);
      };
      // a price the AI found before a service was chosen
      m.addEventListener('change', (e) => {
        if (e.target.name !== 'serviceId') return;
        const row = e.target.closest('[data-item]'); const pend = Number(row.dataset.pending || 0); if (!pend) return;
        const svc = S.services.find((x) => x._id === e.target.value); if (!svc) return;
        if (svc.pricing === 'fixed') { const pi = row.querySelector('[name=price]'); if (!pi.value) pi.value = pend; }
        else { const ui = row.querySelector('[name=usd]'); if (!ui.value) ui.value = Math.round((pend / rate) * 100) / 100; }
        delete row.dataset.pending;
      });
      m.addEventListener('input', recalc); m.addEventListener('change', recalc);
      recalc();

      // ---------- smart entry ----------
      const flash = (el) => { if (!el) return; el.classList.remove('ai-flash'); void el.offsetWidth; el.classList.add('ai-flash'); };
      const applyDraft = (d) => {
        const lines = [];
        if (d.client) {
          if (d.client.id && clients.some((c) => c._id === d.client.id)) { setClient(d.client.id); lines.push(['ok', `👤 ${esc(d.client.name)} — পুরনো ক্লায়েন্ট পাওয়া গেছে`]); flash(csel); }
          else { openNew(d.client.name, d.client.phone); lines.push(['new', `👤 ${esc(d.client.name)} — নতুন ক্লায়েন্ট হিসেবে যোগ হবে`]); flash(newBox); }
        }
        if (d.items && d.items.length) {
          const box = m.querySelector('#items');
          box.innerHTML = d.items.map((it) => { const svc = S.services.find((x) => x._id === it.serviceId); return itemRow({ ...it, pricing: svc ? svc.pricing : '' }); }).join('');
          [...box.querySelectorAll('[data-item]')].forEach((row, i) => {
            const it = d.items[i];
            if (!it.serviceId) row.dataset.pending = it.price || (it.usd ? it.usd * rate : 0);
            const svc = S.services.find((x) => x._id === it.serviceId);
            if (svc && svc.pricing === 'usd' && it.clientRate && it.clientRate !== rate) { row.dataset.unlocked = '1'; row.querySelector('[name=clientRate]').value = it.clientRate; }
            lines.push(it.serviceId ? ['ok', `🧾 ${esc(it.serviceName)} · ${it.usd ? `$${it.usd}${it.clientRate ? ` × ৳${it.clientRate}` : ''}` : tk(it.price)}`] : ['warn', `🧾 ${tk(it.price || 0)} — কোন সার্ভিস সেটা বাছাই করুন`]);
          });
          flash(box);
        }
        if (d.discount) { f.discount.value = d.discount; lines.push(['ok', `🏷️ ডিসকাউন্ট ${tk(d.discount)}`]); }
        if (d.date) f.date.value = d.date;
        if (d.payment && paySeg) {
          setPay(true); f.p_amount.value = d.payment.amount; setMethod(d.payment.method); if (d.payment.trxId) f.p_trxId.value = d.payment.trxId;
          lines.push([d.payment.method ? 'ok' : 'warn', `💳 ${tk(d.payment.amount)} পেমেন্ট${d.payment.method ? ' · ' + esc(d.payment.method) : ' — মাধ্যম বাছাই করুন'}`]);
          flash(payBox);
        } else if (paySeg) { setPay(false); lines.push(['muted', '💳 পেমেন্ট এখনো পাওয়া যায়নি (বাকি)']); }
        renderSplit(); recalc();
        (d.notes || []).filter((n) => !/সার্ভিস বুঝতে|মাধ্যম বুঝতে/.test(n)).forEach((n) => lines.push(['warn', '⚠️ ' + esc(n)]));
        m.querySelector('#aiOut').innerHTML = `<div class="ai-res"><div class="ai-res-h">${d.engine === 'rules' ? 'পূরণ হয়েছে' : 'AI পূরণ করেছে'} — দেখে নিয়ে <b>সেভ</b> চাপুন</div>
          ${lines.map(([k, v]) => `<div class="ai-li ${k}">${v}</div>`).join('')}</div>`;
      };
      const aiText = m.querySelector('#aiText');
      const aiFill = async (btn) => {
        const text = (aiText.value || '').trim();
        if (!text) { aiText.focus(); return toast('আগে কিছু লিখুন', 'err'); }
        await withBusy(btn, async () => {
          try { applyDraft(await post('/api/ai/sale-draft', { text, teamId })); } catch (err) { errToast(err); }
        });
      };
      if (aiText) aiText.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); aiFill(m.querySelector('[data-act=aiFill]')); } });

      m.addEventListener('click', async (e) => {
        const sb = e.target.closest('[data-sms]');
        if (sb && !sb.disabled) { f.sendSms.value = sb.dataset.sms === '1' ? '1' : ''; m.querySelectorAll('[data-sms]').forEach((x) => x.classList.toggle('on', x === sb)); showSmsTo(); return; }
        const pb = e.target.closest('[data-pay]'); if (pb) { setPay(pb.dataset.pay === '1'); if (pb.dataset.pay === '1' && !f.p_amount.value && lastTotal) f.p_amount.value = Math.round(lastTotal); recalc(); return; }
        const mb = e.target.closest('[data-method]'); if (mb) { setMethod(mb.dataset.method); return; }
        const ci = e.target.closest('[data-cid]'); if (ci) { setClient(ci.dataset.cid); return; }
        const a = e.target.closest('[data-act]'); if (!a) return;
        const act = a.dataset.act;
        if (act === 'aiFill') aiFill(a);
        if (act === 'aiEx') { aiText.value = a.textContent; aiText.focus(); }
        if (act === 'aiMic') {
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition; const r = new SR();
          r.lang = 'bn-BD'; r.interimResults = false; a.classList.add('rec');
          r.onresult = (ev) => { aiText.value = (aiText.value ? aiText.value + ' ' : '') + ev.results[0][0].transcript; };
          r.onend = () => a.classList.remove('rec'); r.onerror = () => a.classList.remove('rec'); r.start();
        }
        if (act === 'changeClient') { setClient(''); cq.value = ''; cq.focus(); }
        if (act === 'newFromQuery') { const q = cq.value.trim(); const isPhone = /^[+\d\s-]{6,}$/.test(bnDigits(q)); openNew(isPhone ? '' : q, isPhone ? bnDigits(q) : ''); }
        if (act === 'payFull') { f.p_amount.value = Math.round(lastTotal); recalc(); }
        if (act === 'payHalf') { f.p_amount.value = Math.round(lastTotal / 2); recalc(); }
        if (act === 'addItem') { m.querySelector('#items').insertAdjacentHTML('beforeend', itemRow()); recalc(); }
        if (act === 'unlockRate') {
          const row = a.closest('[data-item]'); const inp = row.querySelector('[name=clientRate]');
          if (row.dataset.unlocked === '1') { delete row.dataset.unlocked; row.dataset.relocked = '1'; inp.value = ''; }
          else { row.dataset.unlocked = '1'; delete row.dataset.relocked; inp.value = ''; inp.placeholder = `যেমন ${rate - 10}`; recalc(); inp.focus(); }
          recalc();
        }
        if (act === 'rmItem') { if (m.querySelectorAll('[data-item]').length > 1) a.closest('[data-item]').remove(); recalc(); }
        if (act === 'newClient') { if (newBox.classList.contains('hide')) openNew(); else newBox.classList.add('hide'); }
        if (act === 'cancelNew') newBox.classList.add('hide');
        if (act === 'save') {
          e.preventDefault();
          await withBusy(a, async () => {
            try {
              const d = formData(f);
              let cid = d.clientId;
              if (!newBox.classList.contains('hide') && (d.c_name || d.c_pageName)) {
                try {
                  const c = await post('/api/clients', { teamId, name: d.c_name, pageName: d.c_pageName, phone: d.c_phone, pageLink: d.c_pageLink, businessType: d.c_businessType, source: d.c_source });
                  cid = c._id;
                } catch (err) { if (err.status === 409 && err.data && err.data.existing) { cid = err.data.existing._id; toast('এই নাম্বারের ক্লায়েন্ট আগে থেকেই ছিল — সেটাই ব্যবহার হলো'); } else throw err; }
              }
              if (!cid) throw new Error('ক্লায়েন্ট বাছাই করুন বা নতুন যোগ করুন');
              const items = readItems();
              if (items.some((x) => !x)) throw new Error('প্রতিটা লাইনে সার্ভিস বাছাই করুন');
              const splits = [...splitBox.querySelectorAll('[data-mem]')].filter((b) => b.checked).map((b) => ({ memberId: b.dataset.mem, pct: Number(splitBox.querySelector(`[data-pct="${b.dataset.mem}"]`).value) }));
              const payload = { sendSms: !editing && !!d.sendSms, teamId, clientId: cid, date: d.date, status: d.status, items, discount: d.discount, discountReason: d.discountReason, endDate: d.endDate || null, note: d.note, memberSplits: splits, leadId };
              if (!editing && d.p_on && Number(d.p_amount) > 0) {
                if (!d.p_method) throw new Error('পেমেন্টের মাধ্যম বাছাই করুন');
                const file = f.querySelector('[name=p_proof]').files[0];
                payload.payment = { amount: d.p_amount, method: d.p_method, trxId: d.p_trxId, date: d.date, proof: file ? await uploadImage(file) : '', };
              }
              const out = editing ? await put('/api/sales/' + sale._id, payload) : await post('/api/sales', payload);
              if (editing) toast('সেল আপডেট হয়েছে', 'ok');
              close();
              if (onSaved) onSaved(out);
              if (!editing && out.sms) {
                if (out.sms.ok) toast(`✓ SMS পাঠানো হয়েছে${out.sms.to ? ' — ' + out.sms.to : ''}`, 'ok', 4500);
                else toast(`SMS যায়নি: ${out.sms.error || ''}`, 'err', 7000);
              }
              if (!editing) savedModal(out);
            } catch (err) { errToast(err); }
          });
        }
      });
      if (!editing && window.innerWidth > 860) setTimeout(() => (cIdInput.value ? null : cq.focus()), 60);
    },
  });
}

// ======================= SALE DRAWER =======================
// CEO-only: fix a payment that was entered wrong — the method most of all (bKash CEO ↔ bKash Nafi)
export function editPaymentModal(p, done) {
  if (!p) return;
  const pm = [...new Set([...(S.settings.paymentMethods || []), p.method].filter(Boolean))];
  modal({
    title: 'পেমেন্ট এডিট',
    body: `<form id="epF" class="form-grid">
      <label class="field">মাধ্যম<select name="method">${pm.map((x) => `<option ${x === p.method ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label class="field">টাকা<input name="amount" type="number" step="0.01" min="1" value="${p.amount}"></label>
      <label class="field">তারিখ<input name="date" type="date" value="${p.date}"></label>
      <label class="field">TrxID<input name="trxId" value="${esc(p.trxId || '')}"></label>
      <label class="field full">নোট<input name="note" value="${esc(p.note || '')}" placeholder="কেন বদলানো হলো (ঐচ্ছিক)"></label></form>
      ${(p.edits || []).length ? `<div class="small muted" style="margin-top:12px"><b>আগের এডিট</b>${p.edits.slice().reverse().map((e) => `<div>${dateFmt(e.at.slice(0, 10))} · ${esc(e.by)}: ${e.changes.map((c) => `${esc(c.field)} ${esc(String(c.from))} → ${esc(String(c.to))}`).join(', ')}</div>`).join('')}</div>` : ''}
      <p class="small muted" style="margin-top:10px">মাধ্যম বদলালে লেজারে টাকাটা সাথে সাথে ঠিক অ্যাকাউন্টে চলে যাবে। সব বদল অ্যাক্টিভিটি লগে থাকে।</p>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ করুন</button>',
    onMount: (m, close) => {
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        try { await put('/api/payments/' + p._id, formData(m.querySelector('#epF'))); toast('পেমেন্ট ঠিক করা হয়েছে', 'ok'); close(); if (done) done(); } catch (err) { errToast(err); }
      });
    },
  });
}

export async function openSaleDrawer(id) {
  const s = await get('/api/sales/' + id);
  const ceo = isCeo(); const staff = isStaff();
  const canEdit = S.user.role !== 'accounts' && (!monthClosed(s.date.slice(0, 7)) || ceo);
  const pm = S.settings.paymentMethods || [];
  const body = `
    <div class="stack">
      <div class="row between"><div><h2>${esc(s.client.name)} ${s.isNew ? '<span class="chip accent">নতুন ক্লায়েন্ট</span>' : '<span class="chip">পুরাতন ক্লায়েন্ট</span>'}</h2>
        <div class="small muted">${esc(s.client.pageName || '')} ${s.client.phone ? '· ' + esc(s.client.phone) : ''} ${s.client.pageLink ? `· <a href="${esc(s.client.pageLink)}" target="_blank" rel="noopener">পেজ</a>` : ''}</div></div>${statusChip(s.status)}</div>
      <div class="row small muted">${dateFmt(s.date)} · <i class="dot" style="background:${s.teamColor}"></i> ${esc(s.teamName)} ${s.members.length ? '· ' + esc(s.members.map((m) => `${m.name} ${m.pct}%`).join(', ')) : ''} ${s.endDate ? `· শেষ ${dateFmt(s.endDate)}` : ''}</div>
      <table class="t"><thead><tr><th>সার্ভিস</th><th class="num">হিসাব</th><th class="num">দাম</th>${ceo ? '<th class="num">খরচ</th>' : ''}</tr></thead><tbody>
        ${s.items.map((i) => `<tr><td>${esc(i.name)}</td><td class="num small">${i.usd ? `$${i.usd} × ৳${i.clientRate}${i.rateOverride ? '<span class="rate-tag">বিশেষ রেট</span>' : ''}${ceo ? `<div class="tiny faint">${esc((S.vendors.find((v) => v._id === i.vendorId) || {}).name || '')} @ ৳${i.vendorRate}</div>` : `<div class="tiny faint">${esc((S.vendors.find((v) => v._id === i.vendorId) || {}).name || '')}</div>`}` : i.pricing === 'unit' ? `${i.qty} ${esc(i.unit)} × ৳${i.unitRate}/${i.per}${i.sourceName ? `<div class="tiny faint">${esc(i.sourceName)}${ceo ? ` @ ৳${i.buyRate}/${i.per}` : ''}</div>` : ''}` : 'ফিক্সড'}</td><td class="num">${tk(i.price)}</td>${ceo ? `<td class="num">${tk(i.cost)}</td>` : ''}</tr>`).join('')}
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
        ${s.payments.length ? s.payments.map((p) => `<div class="list-item"><span class="avatar">${icon('card')}</span><div class="grow"><b class="num">${tk(p.amount)}</b> <span class="small muted">${esc(p.method)} · ${dateFmt(p.date)}</span><div class="tiny muted">${(p.edits || []).length ? `<span title="${esc(p.edits.map((e) => e.changes.map((c) => c.field + ': ' + c.from + ' → ' + c.to).join(', ')).join(' | '))}">এডিট হয়েছে · </span>` : ''}${p.trxId ? 'TrxID: ' + esc(p.trxId) : ''} ${p.proof ? `· <a href="${esc(p.proof)}" target="_blank">স্ক্রিনশট</a>` : ''}</div></div>
          ${p.verified ? '<span class="chip good">ভেরিফাইড</span>' : staff ? `<button class="btn sm" data-act="verify" data-id="${p._id}">${icon('check')} ভেরিফাই</button>` : '<span class="chip warn">ভেরিফাই বাকি</span>'}
          ${p.smsSentAt ? '<span class="chip" title="ক্লায়েন্টকে কনফার্মেশন SMS গেছে">SMS ✓</span>' : staff ? `<button class="btn sm ghost" data-act="sms" data-id="${p._id}" title="${p.smsError ? 'আগের চেষ্টা: ' + esc(p.smsError) : 'ক্লায়েন্টকে কনফার্মেশন SMS পাঠান'}">SMS</button>` : ''}
          ${isCeo() ? `<button class="btn sm icon ghost" data-act="editPay" data-id="${p._id}" title="পেমেন্ট এডিট (মাধ্যম, টাকা, তারিখ)">${icon('edit')}</button>` : ''}
          ${(staff || (!p.verified && canEdit)) ? `<button class="btn sm icon ghost danger" data-act="delPay" data-id="${p._id}" title="মুছুন">${icon('trash')}</button>` : ''}</div>`).join('') : '<div class="small muted">এখনো কোনো পেমেন্ট নেই</div>'}
        ${s.due > 0 && S.user.role !== 'accounts' || (s.due > 0 && staff) ? `<form id="payForm" class="card" style="margin-top:10px;background:var(--surface-2);box-shadow:none"><div class="form-grid">
          <label class="field">টাকা<input name="amount" type="number" value="${s.due}" min="1" max="${s.due}"></label>
          <label class="field">মাধ্যম<select name="method" required><option value="">বাছাই করুন</option>${pm.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>
          <label class="field">TrxID<input name="trxId"></label>
          <label class="field">তারিখ<input name="date" type="date" value="${S.today}"></label>
          <label class="field full">স্ক্রিনশট (ঐচ্ছিক)<input name="proof" type="file" accept="image/*"></label>
        </div><label class="sms-opt ${S.settings.smsReady ? '' : 'off'}"><input type="checkbox" name="sendSms" ${S.settings.smsReady ? '' : 'disabled'}><span>${icon('send')}</span><div><b>ক্লায়েন্টকে কনফার্মেশন SMS পাঠান</b><small>${S.settings.smsReady ? 'টিক দিলে পেমেন্ট সেভ হওয়ার সাথে সাথে SMS যাবে' : 'SMS এখনো চালু হয়নি — CEO সেটিংস থেকে চালু করলে পাঠানো যাবে'}</small></div></label><button class="btn primary sm" style="margin-top:10px" data-act="addPay">${icon('plus')} পেমেন্ট যোগ করুন</button></form>` : ''}
      </div>
      ${s.refunds.length ? `<div><h3>রিফান্ড</h3>${s.refunds.map((r) => `<div class="list-item"><div class="grow"><b>${tk(r.amount)}</b> <span class="small muted">${esc(r.reason || '')}</span></div><span class="chip ${r.status === 'pending' ? 'warn' : r.status === 'rejected' ? '' : 'bad'}">${r.status}</span></div>`).join('')}</div>` : ''}
    </div>`;
  const foot = `
    <a class="btn" href="#/invoice/${s._id}" target="_blank">${icon('print')} ইনভয়েস</a>
    <button class="btn wa-primary" data-act="wa">${icon('whatsapp')} WhatsApp-এ ইনভয়েস</button>
    ${S.settings.smsReady ? `<button class="btn" data-act="invsms" title="${s.invoiceSmsAt ? 'আগে পাঠানো হয়েছে' : 'ক্লায়েন্টকে ইনভয়েস SMS'}">${icon('send')} SMS${s.invoiceSmsAt ? ' ✓' : ''}</button>` : ''}
    ${S.user.role !== 'accounts' && s.paid - s.refunded > 0 ? `<button class="btn" data-act="refund">${icon('undo')} রিফান্ড</button>` : ''}
    ${canEdit ? `<button class="btn" data-act="edit">${icon('edit')} এডিট</button><button class="btn danger" data-act="delete">${icon('trash')}</button>` : ''}`;
  modal({
    title: 'সেলের বিস্তারিত', body, foot, drawer: true,
    onMount: (m, close) => {
      m.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-act]'); if (!a) return;
        e.preventDefault();
        if (a.dataset.act === 'wa') return sendInvoiceWA(s._id);
        if (a.dataset.act === 'invsms') return sendInvoiceSms(s._id, a);
        try {
          const act = a.dataset.act;
          if (act === 'verify') { await put(`/api/payments/${a.dataset.id}/verify`, {}); toast('ভেরিফাইড ✓', 'ok'); close(); openSaleDrawer(id); refresh(); }
          if (act === 'sms') { await withBusy(a, async () => { await post(`/api/payments/${a.dataset.id}/sms`, {}); }); toast('SMS পাঠানো হয়েছে ✓', 'ok'); close(); openSaleDrawer(id); }
          if (act === 'editPay') { const pay = s.payments.find((x) => x._id === a.dataset.id); return editPaymentModal(pay, () => { close(); openSaleDrawer(id); refresh(); }); }
          if (act === 'delPay') { if (!(await confirmBox('এই পেমেন্টটা মুছে ফেলবেন?'))) return; await del('/api/payments/' + a.dataset.id); close(); openSaleDrawer(id); refresh(); }
          if (act === 'addPay') {
            await withBusy(a, async () => {
              const f = m.querySelector('#payForm'); const d = formData(f);
              const file = f.querySelector('[name=proof]').files[0];
              await post(`/api/sales/${id}/payments`, { amount: d.amount, method: d.method, trxId: d.trxId, date: d.date, proof: file ? await uploadImage(file) : '', sendSms: !!d.sendSms });
              toast(d.sendSms ? 'পেমেন্ট যোগ হয়েছে · SMS যাচ্ছে' : 'পেমেন্ট যোগ হয়েছে', 'ok'); close(); openSaleDrawer(id); refresh();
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

export { openRefundForm } from './refunds.js';

// ======================= INVOICE =======================
export async function invoicePage(el, { arg }) {
  const inv = await get(`/api/sales/${arg}/invoice`);
  const waNum = inv.waPhone; const msg = inv.waText;
  el.innerHTML = `
  <div class="inv-bar no-print">
    <a class="ib" href="#/sales" title="ফিরে যান">${icon('back')}<span>ফিরে যান</span></a>
    <span class="grow"></span>
    <div class="ib-group">
      <button class="ib" data-copy title="লিংক কপি">${icon('link')}<span>লিংক কপি</span></button>
      <a class="ib" href="${esc(inv.url)}" target="_blank" rel="noopener" title="ক্লায়েন্ট যেভাবে দেখবে">${icon('eye')}<span>প্রিভিউ</span></a>
      <a class="ib" href="https://wa.me/${esc(waNum)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener" title="WhatsApp-এ পাঠান">${icon('whatsapp')}<span>WhatsApp</span></a>
    </div>
    <button class="ib dark" data-print title="PDF ডাউনলোড / প্রিন্ট">${icon('download')}<span>PDF</span></button>
  </div>
  ${renderInvoice(inv)}`;
  el.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => window.print()));
  el.querySelector('[data-copy]').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(inv.url); toast('লিংক কপি হয়েছে — ক্লায়েন্টকে পাঠিয়ে দিন', 'ok'); } catch { prompt('লিংকটা কপি করুন:', inv.url); }
  });
}

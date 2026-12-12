// রিফান্ড রুম — one record per refund with everything in one place:
// client + phone, where the money must go (bKash/Nagad number or bank), which of our accounts pays,
// status steps (request → CEO approve → paid with proof → team confirms client got it).
import { S, get, post, put, qs, esc, tk, icon, mount, modal, confirmBox, toast, errToast, withBusy, isCeo, isStaff, monthName, dateFmt, formData } from '../ui.js';
import { openSaleDrawer } from './sales.js';

export const REASONS = { client_cancel: 'ক্লায়েন্ট বাতিল', ad_rejected: 'অ্যাড রিজেক্ট', unused_dollar: 'অব্যবহৃত ডলার', delivery_issue: 'ডেলিভারি সমস্যা', other: 'অন্যান্য' };
const CH = { bkash: ['bKash', '#E2136E'], nagad: ['Nagad', '#F15A22'], rocket: ['Rocket', '#8C3494'], upay: ['Upay', '#00A0E3'], bank: ['ব্যাংক', '#0F766E'], cash: ['ক্যাশ (হাতে)', '#16A34A'] };
const WT = { personal: 'পার্সোনাল', agent: 'এজেন্ট', merchant: 'মার্চেন্ট' };
const STEPS = [['pending', 'রিকোয়েস্ট'], ['approved', 'অ্যাপ্রুভ'], ['paid', 'টাকা দেওয়া'], ['confirmed', 'ক্লায়েন্ট পেয়েছে']];
const stageOf = (r) => (r.status === 'rejected' ? -1 : r.status === 'pending' ? 0 : r.status === 'approved' ? 1 : r.confirmed ? 3 : 2);
const ourAccounts = () => [...new Set([...(S.settings.paymentMethods || []), ...(S.settings.expenseMethods || [])])];
const time = (iso) => (iso ? `${dateFmt(iso)}, ${new Date(Date.parse(iso) + 6 * 36e5).toISOString().slice(11, 16)}` : '');

function payToHtml(p, big = false) {
  if (!p) return '<span class="faint">দেওয়া হয়নি</span>';
  const [label, color] = CH[p.channel] || [p.channel, '#64748B'];
  const main = p.channel === 'bank' ? `${esc(p.bankName)} · ${esc(p.accountNo)}` : p.channel === 'cash' ? 'হাতে নগদ' : esc(p.number);
  const sub = p.channel === 'bank' ? [p.name, p.branch, p.routing && 'Routing ' + p.routing].filter(Boolean).map(esc).join(' · ') : [p.name, WT[p.walletType]].filter(Boolean).map(esc).join(' · ');
  const copy = p.channel === 'bank' ? p.accountNo : p.number;
  return `<div class="rf-to ${big ? 'big' : ''}"><span class="rf-ch" style="--c:${color}">${esc(label)}</span><div><b>${main}</b>${sub ? `<small>${sub}</small>` : ''}</div>${copy ? `<button class="rf-copy" data-copy="${esc(copy)}" title="কপি">${icon('report', 'ico xs')}</button>` : ''}</div>`;
}
const steps = (r) => { const st = stageOf(r); if (st < 0) return '<span class="chip">রিজেক্টেড</span>'; return `<div class="rf-steps">${STEPS.map(([, l], i) => `<span class="${i < st ? 'done' : i === st ? (i === 3 ? 'done' : 'now') : ''}" title="${l}"><i></i><em>${l}</em></span>`).join('')}</div>`; };

export async function refundsPage(el) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/refunds' + qs({ month: S.month, teamId }));
  let tab = isCeo() ? (list.some((r) => r.status === 'pending') ? 'pending' : 'all') : S.user.role === 'accounts' ? 'topay' : 'all';
  let q = '';
  const TABS = [['all', 'সব', () => true], ['pending', 'অ্যাপ্রুভ বাকি', (r) => r.status === 'pending'], ['topay', 'টাকা দেওয়া বাকি', (r) => r.status === 'approved'],
    ['toconfirm', 'নিশ্চিত করা বাকি', (r) => r.status === 'paid' && !r.confirmed], ['done', 'সম্পন্ন', (r) => r.status === 'paid' && r.confirmed], ['rejected', 'রিজেক্টেড', (r) => r.status === 'rejected']];
  const sum = (f) => list.filter(f).reduce((a, r) => a + r.amount, 0);
  const html = `
  <div class="page-head"><div><h1>রিফান্ড রুম</h1><p>${monthName(S.month)} · অসম্পূর্ণ রিফান্ড সব মাসেরই এখানে থাকে</p></div>
    <div class="row">${isStaff() ? `<button class="btn" data-act="csv">${icon('download')} Excel</button>` : ''}${S.user.role !== 'accounts' ? `<button class="btn primary" data-act="newRefund">${icon('plus')} নতুন রিফান্ড</button>` : ''}</div></div>
  <div class="rf-kpis">
    <div><small>অ্যাপ্রুভ বাকি</small><b>${list.filter(TABS[1][2]).length}</b><span>${tk(sum(TABS[1][2]))}</span></div>
    <div class="warn"><small>টাকা দেওয়া বাকি</small><b>${list.filter(TABS[2][2]).length}</b><span>${tk(sum(TABS[2][2]))}</span></div>
    <div><small>ক্লায়েন্ট পেয়েছে কিনা নিশ্চিত বাকি</small><b>${list.filter(TABS[3][2]).length}</b><span>${tk(sum(TABS[3][2]))}</span></div>
    <div class="good"><small>এই মাসে ফেরত দেওয়া</small><b>${list.filter((r) => r.status === 'paid' && (r.paidAt || '').slice(0, 7) === S.month).length}</b><span>${tk(sum((r) => r.status === 'paid' && (r.paidAt || '').slice(0, 7) === S.month))}</span></div>
  </div>
  <div class="card rf-card">
    <div class="rf-tools"><div class="rt-seg" id="rfTabs">${TABS.map(([k, l, f]) => `<button data-tab="${k}">${l} <i>${list.filter(f).length}</i></button>`).join('')}</div>
      <div class="search grow">${icon('search')}<input id="rfQ" placeholder="ক্লায়েন্ট, ফোন বা bKash নাম্বার"></div></div>
    <div id="rfList"></div>
  </div>`;
  mount(el, html, {
    newRefund: () => pickSaleForRefund(teamId),
    csv: () => csv(list),
  }, (root) => {
    const box = root.querySelector('#rfList');
    const draw = () => {
      root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
      const f = TABS.find(([k]) => k === tab)[2]; const qd = q.replace(/\D/g, '');
      const rows = list.filter(f).filter((r) => !q || `${r.clientName} ${r.clientPage} ${r.teamName}`.toLowerCase().includes(q) || (qd.length >= 3 && `${r.clientPhone} ${(r.payTo || {}).number || ''} ${(r.payTo || {}).accountNo || ''}`.replace(/\D/g, '').includes(qd)));
      box.innerHTML = rows.length ? `<div class="rf-list">${rows.map((r) => `
        <div class="rf-row" data-id="${r._id}">
          <div class="rf-c1" data-open>
            <b>${esc(r.clientName || '—')}</b>
            <small>${esc(r.clientPhone || '')}${isStaff() ? ` · ${esc((r.teamName || '').replace(/^Team\s+/i, ''))}` : ''} · ${dateFmt(r.requestedAt)}</small>
            <small class="faint">${REASONS[r.reasonType] || ''}${r.reason ? ' — ' + esc(r.reason) : ''}</small>
          </div>
          <div class="rf-amt" data-open>${tk(r.amount)}</div>
          <div class="rf-c2"><small class="rf-lbl">যেখানে যাবে</small>${payToHtml(r.payTo)}</div>
          <div class="rf-c3"><small class="rf-lbl">যেখান থেকে</small>${r.payFrom || r.method ? `<b class="rf-from">${esc(r.method || r.payFrom)}</b>${r.trxId ? `<small>TrxID ${esc(r.trxId)}</small>` : ''}` : '<span class="faint">ঠিক হয়নি</span>'}${r.hasProof ? `<button class="rf-proof" data-proof>${icon('image', 'ico xs')} প্রুফ</button>` : ''}</div>
          <div class="rf-c4">${steps(r)}${actions(r)}</div>
        </div>`).join('')}</div>` : `<div class="empty">${tab === 'all' ? 'এই মাসে কোনো রিফান্ড নেই' : 'এখানে কিছু নেই'}</div>`;
    };
    root.querySelector('#rfTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; draw(); } });
    root.querySelector('#rfQ').addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); draw(); });
    box.addEventListener('click', async (e) => {
      const cp = e.target.closest('[data-copy]'); if (cp) { e.stopPropagation(); try { await navigator.clipboard.writeText(cp.dataset.copy); toast(`${cp.dataset.copy} কপি হয়েছে`, 'ok'); } catch { /* ignore */ } return; }
      const row = e.target.closest('[data-id]'); if (!row) return;
      const r = list.find((x) => x._id === row.dataset.id);
      const a = e.target.closest('[data-a]');
      try {
        if (e.target.closest('[data-proof]')) return showProof(r);
        if (!a) { if (e.target.closest('[data-open]')) detail(r); return; }
        const act = a.dataset.a;
        if (act === 'approve') return approveModal(r);
        if (act === 'reject') { const n = prompt('রিজেক্টের কারণ (ঐচ্ছিক)'); if (n === null) return; await put('/api/refunds/' + r._id, { status: 'rejected', ceoNote: n }); toast('রিজেক্ট করা হয়েছে'); return reload(); }
        if (act === 'pay') return payModal(r);
        if (act === 'confirm') { if (!(await confirmBox(`<b>${esc(r.clientName)}</b> ${tk(r.amount)} হাতে পেয়েছেন — আপনি ক্লায়েন্টের সাথে কথা বলে নিশ্চিত হয়েছেন?`, 'হ্যাঁ, পেয়েছেন'))) return; await put('/api/refunds/' + r._id, { confirm: true }); toast('নিশ্চিত করা হয়েছে ✓', 'ok'); return reload(); }
        if (act === 'edit') return editPayTo(r);
        if (act === 'sale') return openSaleDrawer(r.saleId);
      } catch (err) { errToast(err); }
    });
    draw();
  });
  const reload = () => window.dispatchEvent(new Event('mst:refresh'));

  function actions(r) {
    const b = [];
    if (isCeo() && r.status === 'pending') b.push(`<button class="btn sm primary" data-a="approve">অ্যাপ্রুভ</button><button class="btn sm" data-a="reject">রিজেক্ট</button>`);
    if (isStaff() && r.status === 'approved') b.push(`<button class="btn sm primary" data-a="pay">${icon('send', 'ico xs')} টাকা দিয়েছি</button>`);
    if (r.status === 'paid' && !r.confirmed && S.user.role !== 'accounts') b.push(`<button class="btn sm good" data-a="confirm">${icon('checkCircle', 'ico xs')} ক্লায়েন্ট পেয়েছে</button>`);
    if (r.status === 'paid' && r.confirmed) b.push(`<span class="rf-ok">${icon('checkCircle', 'ico xs')} ${esc(r.confirmedByName || '')} নিশ্চিত করেছেন</span>`);
    if ((r.status === 'pending' || r.status === 'approved') && (isStaff() || r.teamId === S.user.teamId)) b.push(`<button class="btn sm ghost" data-a="edit">নাম্বার বদলান</button>`);
    return b.length ? `<div class="rf-acts">${b.join('')}</div>` : '';
  }
  function approveModal(r) {
    modal({
      title: `অ্যাপ্রুভ — ${esc(r.clientName)} · ${tk(r.amount)}`,
      body: `<div class="stack">${payToHtml(r.payTo, true)}
        <label class="field">কোন অ্যাকাউন্ট থেকে দেওয়া হবে <span class="hint">Accounts এটা দেখে টাকা পাঠাবে</span><select id="apFrom"><option value="">— পরে ঠিক হবে —</option>${ourAccounts().map((m) => `<option ${m === r.payFrom ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
        <label class="field">নোট <span class="hint">ঐচ্ছিক</span><input id="apNote"></label></div>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>অ্যাপ্রুভ করুন</button>',
      onMount: (m, close) => { m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => { try { await put('/api/refunds/' + r._id, { status: 'approved', payFrom: m.querySelector('#apFrom').value, ceoNote: m.querySelector('#apNote').value }); toast('অ্যাপ্রুভড', 'ok'); close(); reload(); } catch (err) { errToast(err); } }); },
    });
  }
  function payModal(r) {
    let proof = '';
    modal({
      title: `টাকা দেওয়া হয়েছে — ${tk(r.amount)}`,
      body: `<div class="stack">
        <div><small class="rf-lbl">যেখানে পাঠাবেন</small>${payToHtml(r.payTo, true)}</div>
        <div class="form-grid">
          <label class="field">যে অ্যাকাউন্ট থেকে দিলেন *<select id="pyFrom">${ourAccounts().map((m) => `<option ${m === r.payFrom ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></label>
          <label class="field">TrxID / রেফারেন্স<input id="pyTrx" placeholder="যেমন 9KD7XXXX"></label>
          <label class="field full">নোট <span class="hint">ঐচ্ছিক</span><input id="pyNote"></label>
        </div>
        <label class="rf-drop" id="pyDrop"><input type="file" accept="image/*" hidden id="pyFile">${icon('upload')}<b>পাঠানোর প্রুফ (স্ক্রিনশট) দিন</b><small>বেছে নিন, টেনে ছাড়ুন বা Ctrl+V</small></label>
      </div>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ করুন</button>',
      onMount: (m, close) => {
        const setFile = async (f) => { if (!f || !f.type.startsWith('image/')) return; proof = await shrink(f); m.querySelector('#pyDrop').innerHTML = `<img src="${proof}" alt=""><small>ছবি বদলাতে চাপুন</small>`; m.querySelector('#pyDrop').appendChild(Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', hidden: true, id: 'pyFile', onchange: (ev) => setFile(ev.target.files[0]) })); };
        m.querySelector('#pyFile').onchange = (ev) => setFile(ev.target.files[0]);
        const drop = m.querySelector('#pyDrop');
        drop.addEventListener('dragover', (ev) => ev.preventDefault()); drop.addEventListener('drop', (ev) => { ev.preventDefault(); setFile(ev.dataTransfer.files[0]); });
        m.addEventListener('paste', (ev) => { const f = [...((ev.clipboardData || {}).files || [])][0]; if (f) setFile(f); });
        m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
          if (!proof && !(await confirmBox('প্রুফের স্ক্রিনশট ছাড়াই সেভ করবেন?', 'হ্যাঁ, প্রুফ ছাড়া'))) return;
          try { await put('/api/refunds/' + r._id, { status: 'paid', method: m.querySelector('#pyFrom').value, trxId: m.querySelector('#pyTrx').value, paidNote: m.querySelector('#pyNote').value, proof }); toast('সেভ হয়েছে — এখন টিম ক্লায়েন্টের সাথে কথা বলে নিশ্চিত করবে', 'ok', 5000); close(); reload(); } catch (err) { errToast(err); }
        });
      },
    });
  }
  function editPayTo(r) {
    modal({
      title: 'কোথায় টাকা যাবে — বদলান', body: `<form id="ep">${payToFields(r.payTo, r.clientPhone)}</form>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
      onMount: (m, close) => { wirePayTo(m); m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => { try { await put('/api/refunds/' + r._id, { payTo: readPayTo(m) }); toast('সেভ হয়েছে', 'ok'); close(); reload(); } catch (err) { errToast(err); } }); },
    });
  }
  function detail(r) {
    const line = (label, val) => (val ? `<div class="rf-d-r"><span>${label}</span><b>${val}</b></div>` : '');
    modal({
      title: `রিফান্ড — ${esc(r.clientName)}`, wide: true,
      body: `<div class="rf-detail">
        <div class="rf-d-head"><div><small>রিফান্ডের টাকা</small><b>${tk(r.amount)}</b></div>${steps(r)}</div>
        <div class="rf-d-cols">
          <div><h4>ক্লায়েন্ট ও সেল</h4>${line('নাম', esc(r.clientName))}${line('পেজ', esc(r.clientPage))}${line('ফোন', esc(r.clientPhone))}${line('টিম', esc(r.teamName))}${line('সেলের তারিখ', dateFmt(r.saleDate))}${line('সেলের মোট', tk(r.saleNet))}
            ${line('কারণ', esc(REASONS[r.reasonType] || ''))}${line('বিস্তারিত', esc(r.reason))}<button class="btn sm" data-sale style="margin-top:8px">সেলটা খুলুন</button></div>
          <div><h4>টাকা কোথায় যাবে</h4>${payToHtml(r.payTo, true)}
            <h4 style="margin-top:16px">হিস্ট্রি</h4><div class="rf-tl">
              ${[['রিকোয়েস্ট', r.requestedAt, r.requestedByName], [r.status === 'rejected' ? 'রিজেক্ট' : 'অ্যাপ্রুভ', r.decidedAt, r.decidedByName, r.ceoNote], ['টাকা দেওয়া', r.paidAt, r.paidByName, [r.method && `${r.method}`, r.trxId && `TrxID ${r.trxId}`, r.paidNote].filter(Boolean).join(' · ')], ['ক্লায়েন্ট পেয়েছে — নিশ্চিত', r.confirmedAt, r.confirmedByName]]
                .filter(([, at]) => at).map(([l, at, by, note]) => `<div class="rf-ev"><i></i><div><b>${l}</b><small>${time(at)}${by ? ' · ' + esc(by) : ''}</small>${note ? `<p>${esc(note)}</p>` : ''}</div></div>`).join('')}
            </div>${r.hasProof ? `<div id="rfProofBox" class="rf-proof-box">প্রুফ লোড হচ্ছে…</div>` : ''}</div>
        </div></div>`,
      onMount: async (m) => {
        m.addEventListener('click', (e) => { if (e.target.closest('[data-sale]')) openSaleDrawer(r.saleId); const cp = e.target.closest('[data-copy]'); if (cp) navigator.clipboard.writeText(cp.dataset.copy).then(() => toast('কপি হয়েছে', 'ok')); });
        if (r.hasProof) { try { const { dataUrl } = await get(`/api/refunds/${r._id}/proof`); m.querySelector('#rfProofBox').innerHTML = `<h4>প্রুফ</h4><img src="${dataUrl}" alt="">`; } catch { m.querySelector('#rfProofBox').textContent = 'প্রুফ খোলা যায়নি'; } }
      },
    });
  }
}

async function showProof(r) {
  const m = modal({ title: `প্রুফ — ${esc(r.clientName)} · ${tk(r.amount)}`, body: '<div class="empty">লোড হচ্ছে…</div>' });
  try { const { dataUrl } = await get(`/api/refunds/${r._id}/proof`); m.querySelector('.modal-body').innerHTML = `<img src="${dataUrl}" alt="" style="width:100%;border-radius:12px">`; } catch (e) { m.querySelector('.modal-body').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
async function shrink(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const s = Math.min(1, 1600 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.82);
}

// ---------- "where should the money go" fields (used by the request form and edit) ----------
export function payToFields(p = {}, clientPhone = '') {
  p = p || {}; const ch = p.channel || 'bkash';
  return `<div class="rf-pt">
    <small class="rf-lbl">টাকা কোথায় পাঠাতে হবে *</small>
    <div class="rf-chs">${Object.entries(CH).map(([k, [l, c]]) => `<label><input type="radio" name="ptCh" value="${k}" ${k === ch ? 'checked' : ''}><span style="--c:${c}">${l}</span></label>`).join('')}</div>
    <div class="form-grid rf-wallet">
      <label class="field">নাম্বার *<input name="ptNumber" inputmode="tel" value="${esc(p.number || clientPhone || '')}" placeholder="01XXXXXXXXX"></label>
      <label class="field">ধরন<select name="ptWt">${Object.entries(WT).map(([k, l]) => `<option value="${k}" ${p.walletType === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field full">অ্যাকাউন্টের নাম <span class="hint">ঐচ্ছিক</span><input name="ptName" value="${esc(p.name || '')}"></label>
    </div>
    <div class="form-grid rf-bank">
      <label class="field">ব্যাংকের নাম *<input name="ptBank" value="${esc(p.bankName || '')}" placeholder="যেমন Dutch-Bangla Bank"></label>
      <label class="field">অ্যাকাউন্ট নাম্বার *<input name="ptAcc" value="${esc(p.accountNo || '')}"></label>
      <label class="field">অ্যাকাউন্টের নাম *<input name="ptBName" value="${esc(p.name || '')}"></label>
      <label class="field">ব্রাঞ্চ<input name="ptBranch" value="${esc(p.branch || '')}"></label>
      <label class="field">Routing নাম্বার<input name="ptRouting" value="${esc(p.routing || '')}"></label>
    </div></div>`;
}
export function wirePayTo(root) {
  const sync = () => { const ch = (root.querySelector('[name=ptCh]:checked') || {}).value; root.querySelector('.rf-wallet').hidden = !['bkash', 'nagad', 'rocket', 'upay'].includes(ch); root.querySelector('.rf-bank').hidden = ch !== 'bank'; };
  root.addEventListener('change', (e) => { if (e.target.name === 'ptCh') sync(); }); sync();
}
export function readPayTo(root) {
  const v = (n) => (root.querySelector(`[name=${n}]`) || {}).value || '';
  const channel = (root.querySelector('[name=ptCh]:checked') || {}).value;
  return channel === 'bank' ? { channel, bankName: v('ptBank'), accountNo: v('ptAcc'), name: v('ptBName'), branch: v('ptBranch'), routing: v('ptRouting') }
    : channel === 'cash' ? { channel } : { channel, number: v('ptNumber'), walletType: v('ptWt'), name: v('ptName') };
}

// ---------- request form ----------
export function openRefundForm(s) {
  const max = s.paid - s.refunded;
  modal({
    title: 'রিফান্ড রিকোয়েস্ট',
    body: `<form id="rf" class="stack"><p class="small muted">${esc(s.client.name)}${s.client.phone ? ' · ' + esc(s.client.phone) : ''} · সর্বোচ্চ ${tk(max)} ফেরত দেওয়া যাবে। ${isCeo() ? 'CEO হিসেবে দিলে সাথে সাথে অ্যাপ্রুভ হবে।' : 'CEO অ্যাপ্রুভ করলে কার্যকর হবে।'}</p>
      <div class="form-grid">
        <label class="field">টাকা (৳)<input name="amount" type="number" min="1" max="${max}" value="${max}" required></label>
        <label class="field">কারণ<select name="reasonType">${Object.entries(REASONS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
      </div>
      <label class="field">বিস্তারিত<textarea name="reason" rows="2" placeholder="কী হয়েছিল সংক্ষেপে লিখুন"></textarea></label>
      ${payToFields({}, s.client.phone)}
      ${isCeo() ? `<label class="field">কোন অ্যাকাউন্ট থেকে দেওয়া হবে<select name="payFrom"><option value="">— পরে ঠিক হবে —</option>${ourAccounts().map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>` : ''}</form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>রিকোয়েস্ট পাঠান</button>',
    onMount: (m, close) => {
      wirePayTo(m);
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        const f = m.querySelector('#rf'); const d = formData(f);
        try { await post('/api/refunds', { saleId: s._id, amount: d.amount, reasonType: d.reasonType, reason: d.reason, payFrom: d.payFrom, payTo: readPayTo(m) }); toast('রিফান্ড রিকোয়েস্ট পাঠানো হয়েছে', 'ok'); close(); window.dispatchEvent(new Event('mst:refresh')); } catch (err) { errToast(err); }
      });
    },
  });
}

// Pick a paid sale from the last 3 months, then open the refund form.
async function pickSaleForRefund(teamId) {
  const m = S.today.slice(0, 7);
  const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 3);
  const sales = (await get('/api/sales' + qs({ from: d.toISOString().slice(0, 7), to: m, teamId }))).filter((s) => s.status !== 'refunded');
  modal({
    title: 'কোন সেলের রিফান্ড?',
    body: `<p class="small muted">গত ৩ মাসের সেল। রিফান্ড দেওয়া যায় শুধু যে সেলে পেমেন্ট এন্ট্রি আছে।</p>
      <div class="search" style="margin:10px 0">${icon('search')}<input id="rq" placeholder="ক্লায়েন্টের নাম, পেজ বা ফোন"></div>
      <div id="rl" style="max-height:55vh;overflow-y:auto"></div>`,
    onMount: (mEl, close) => {
      const draw = () => {
        const q = mEl.querySelector('#rq').value.toLowerCase();
        const rows = sales.filter((s) => !q || [s.client.name, s.client.pageName, s.client.phone].join(' ').toLowerCase().includes(q));
        mEl.querySelector('#rl').innerHTML = rows.length ? rows.map((s) => `<div class="list-item" data-pick="${s._id}" style="cursor:pointer"><div class="grow"><b>${esc(s.client.name)}</b>${isStaff() && !teamId ? ` <span class="small muted">(${esc(s.teamName)})</span>` : ''}<div class="small muted">${dateFmt(s.date)} · ${esc(s.items.map((i) => i.name).join(', '))}</div></div><div class="right">${s.paid - s.refunded > 0 ? `<b class="num">${tk(s.paid - s.refunded)}</b><div class="tiny muted">পাওয়া গেছে</div>` : `<b class="num">${tk(s.total)}</b><div><span class="chip warn">পেমেন্ট নেই</span></div>`}</div></div>`).join('')
          : '<div class="empty small">কোনো সেল পাওয়া যায়নি</div>';
      };
      mEl.querySelector('#rq').addEventListener('input', draw);
      mEl.addEventListener('click', (e) => { const r = e.target.closest('[data-pick]'); if (r) { const s = sales.find((x) => x._id === r.dataset.pick); close(); if (s.paid - s.refunded > 0) openRefundForm(s); else { toast('এই সেলে এখনো পেমেন্ট এন্ট্রি নেই — আগে পেমেন্ট যোগ করুন', 'err'); openSaleDrawer(s._id); } } });
      draw();
    },
  });
}

function csv(list) {
  const qv = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const head = ['তারিখ', 'ক্লায়েন্ট', 'ফোন', 'টিম', 'টাকা', 'কারণ', 'যেখানে যাবে', 'নাম্বার/অ্যাকাউন্ট', 'অ্যাকাউন্টের নাম', 'যেখান থেকে', 'TrxID', 'স্ট্যাটাস', 'দেওয়ার সময়', 'দিয়েছেন', 'ক্লায়েন্ট পেয়েছে', 'নিশ্চিত করেছেন'];
  const st = (r) => (r.status === 'paid' ? (r.confirmed ? 'সম্পন্ন' : 'দেওয়া হয়েছে') : r.status === 'approved' ? 'দেওয়া বাকি' : r.status === 'pending' ? 'অ্যাপ্রুভ বাকি' : 'রিজেক্টেড');
  const rows = list.map((r) => { const p = r.payTo || {}; return [dateFmt(r.requestedAt), r.clientName, r.clientPhone, r.teamName, r.amount, REASONS[r.reasonType] || '', (CH[p.channel] || [''])[0], p.channel === 'bank' ? `${p.bankName} ${p.accountNo}` : p.number || '', p.name || '', r.method || r.payFrom || '', r.trxId || '', st(r), r.paidAt ? time(r.paidAt) : '', r.paidByName || '', r.confirmed ? 'হ্যাঁ' : 'না', r.confirmedByName || '']; });
  const blob = new Blob(['﻿' + [head, ...rows].map((r) => r.map(qv).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `refunds-${S.month}.csv`; document.body.appendChild(a); a.click(); a.remove();
}

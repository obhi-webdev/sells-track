import { S, get, post, put, del, qs, esc, tk, usd, pct, icon, mount, modal, confirmBox, toast, errToast, withBusy, formData, uploadImage, isCeo, isStaff, isTeam, teamById, dateFmt, monthName, barHtml } from '../ui.js';
import { openSaleDrawer, openRefundForm } from './sales.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));

// ======================= PAYMENTS (Accounts / CEO) =======================
export async function paymentsPage(el, { query }) {
  const unverified = query.unverified === '1';
  const list = await get('/api/payments' + qs({ month: S.month, teamId: S.team, unverified: unverified ? '1' : '' }));
  const byMethod = {};
  list.forEach((p) => { byMethod[p.method] = (byMethod[p.method] || 0) + p.amount; });
  const total = list.reduce((a, p) => a + p.amount, 0);
  const html = `
  <div class="page-head"><div><h1>পেমেন্ট</h1><p>${unverified ? 'সব ভেরিফাই-বাকি পেমেন্ট' : monthName(S.month) + '-এ যত টাকা এসেছে'} · ব্যাংক/বিকাশ স্টেটমেন্টের সাথে মিলিয়ে ভেরিফাই করুন</p></div>
    <div class="seg"><button class="${unverified ? '' : 'on'}" data-act="tab" data-v="">এই মাসের সব</button><button class="${unverified ? 'on' : ''}" data-act="tab" data-v="1">ভেরিফাই বাকি</button></div></div>
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card kpi"><div class="label">মোট</div><div class="value">${tk(total)}</div><div class="foot">${list.length}টা পেমেন্ট</div></div>
    ${Object.entries(byMethod).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m, v]) => `<div class="card kpi"><div class="label">${esc(m)}</div><div class="value">${tk(v)}</div></div>`).join('')}
  </div>
  <div class="card"><div class="table-wrap"><table class="t cards"><thead><tr><th>তারিখ</th><th>ক্লায়েন্ট</th><th>টিম</th><th>মাধ্যম</th><th>TrxID</th><th class="num">টাকা</th><th>প্রমাণ</th><th></th></tr></thead><tbody>
    ${list.length ? list.map((p) => `<tr><td data-l="তারিখ">${dateFmt(p.date)}</td><td data-l="ক্লায়েন্ট"><a href="#" data-act="sale" data-id="${p.saleId}">${esc(p.clientName || '')}</a></td><td data-l="টিম">${esc(p.teamName || '')}</td><td data-l="মাধ্যম">${esc(p.method)}</td><td data-l="TrxID" class="small">${esc(p.trxId || '—')}</td><td data-l="টাকা" class="num"><b>${tk(p.amount)}</b></td>
      <td data-l="প্রমাণ">${p.proof ? `<a href="${esc(p.proof)}" target="_blank">স্ক্রিনশট</a>` : '<span class="faint">—</span>'}</td>
      <td data-l="">${p.verified ? `<button class="btn sm" data-act="unverify" data-id="${p._id}" title="আনভেরিফাই">✓ ভেরিফাইড</button>` : `<button class="btn sm primary" data-act="verify" data-id="${p._id}">${icon('check')} ভেরিফাই</button>`}</td></tr>`).join('') : '<tr><td colspan="8"><div class="empty">কোনো পেমেন্ট নেই ✓</div></td></tr>'}
  </tbody></table></div></div>`;
  mount(el, html, {
    tab: (b) => { location.hash = '#/payments' + (b.dataset.v ? '?unverified=1' : ''); },
    verify: async (b) => { await put(`/api/payments/${b.dataset.id}/verify`, {}); toast('ভেরিফাইড ✓', 'ok'); refresh(); },
    unverify: async (b) => { if (await confirmBox('ভেরিফিকেশন তুলে নেবেন?')) { await put(`/api/payments/${b.dataset.id}/verify`, { verified: false }); refresh(); } },
    sale: (b) => openSaleDrawer(b.dataset.id),
  });
}

// ======================= REFUNDS =======================
const REASONS = { client_cancel: 'ক্লায়েন্ট বাতিল', ad_rejected: 'অ্যাড রিজেক্ট', unused_dollar: 'অব্যবহৃত ডলার', delivery_issue: 'ডেলিভারি সমস্যা', other: 'অন্যান্য' };
const RSTAT = { pending: ['অপেক্ষমাণ', 'warn'], approved: ['অ্যাপ্রুভড — টাকা ফেরত বাকি', 'info'], paid: ['ফেরত দেওয়া হয়েছে', 'bad'], rejected: ['রিজেক্টেড', ''] };
export async function refundsPage(el) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/refunds' + qs({ month: S.month, teamId }));
  const done = list.filter((r) => r.status === 'approved' || r.status === 'paid');
  const byReason = {};
  done.forEach((r) => { byReason[r.reasonType] = (byReason[r.reasonType] || 0) + 1; });
  const html = `
  <div class="page-head"><div><h1>রিফান্ড রুম</h1><p>${monthName(S.month)} · অপেক্ষমাণ রিকোয়েস্ট সব মাসেরই এখানে দেখা যায়</p></div>
    ${S.user.role !== 'accounts' ? `<button class="btn primary" data-act="newRefund">${icon('plus')} নতুন রিফান্ড রিকোয়েস্ট</button>` : ''}</div>
  <div class="card" style="margin-bottom:16px;background:var(--accent-soft);border:0;box-shadow:none">
    <div class="row" style="gap:18px">
      <span class="row nowrap small"><span class="badge" style="background:var(--accent)">১</span> টিম "নতুন রিফান্ড রিকোয়েস্ট" থেকে সেল বেছে কারণসহ পাঠায়</span>
      <span class="row nowrap small"><span class="badge" style="background:var(--accent)">২</span> CEO এখানে বা "অ্যাপ্রুভাল" পেজে অ্যাপ্রুভ/রিজেক্ট করে</span>
      <span class="row nowrap small"><span class="badge" style="background:var(--accent)">৩</span> Accounts টাকা ফেরত দিয়ে "টাকা ফেরত দিয়েছি" চাপে</span>
    </div></div>
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card kpi"><div class="label">এই মাসে রিফান্ড</div><div class="value">${done.length}টা</div><div class="foot">${tk(done.reduce((a, r) => a + r.amount, 0))}</div></div>
    <div class="card kpi"><div class="label">অপেক্ষমাণ</div><div class="value">${list.filter((r) => r.status === 'pending').length}টা</div></div>
    <div class="card kpi span2"><div class="label">কারণ অনুযায়ী</div><div class="row" style="margin-top:8px">${Object.entries(byReason).map(([k, n]) => `<span class="chip">${REASONS[k] || k}: ${n}</span>`).join('') || '<span class="faint">—</span>'}</div></div>
  </div>
  <div class="card"><div class="table-wrap"><table class="t cards"><thead><tr><th>তারিখ</th><th>ক্লায়েন্ট</th>${isStaff() ? '<th>টিম</th>' : ''}<th>কারণ</th><th class="num">টাকা</th><th>স্ট্যাটাস</th><th></th></tr></thead><tbody>
    ${list.length ? list.map((r) => `<tr><td data-l="তারিখ">${dateFmt(r.requestedAt)}</td><td data-l="ক্লায়েন্ট"><a href="#" data-act="sale" data-id="${r.saleId}">${esc(r.clientName || '')}</a></td>${isStaff() ? `<td data-l="টিম">${esc(r.teamName)}</td>` : ''}
      <td data-l="কারণ"><b class="small">${REASONS[r.reasonType] || ''}</b><div class="small muted">${esc(r.reason || '')}</div>${r.ceoNote ? `<div class="tiny">CEO: ${esc(r.ceoNote)}</div>` : ''}</td>
      <td data-l="টাকা" class="num"><b>${tk(r.amount)}</b></td><td data-l="স্ট্যাটাস"><span class="chip ${RSTAT[r.status][1]}">${RSTAT[r.status][0]}</span>${r.trxId ? `<div class="tiny muted">${esc(r.method)} · ${esc(r.trxId)}</div>` : ''}</td>
      <td data-l="">${isCeo() && r.status === 'pending' ? `<div class="row nowrap"><button class="btn sm primary" data-act="approve" data-id="${r._id}">অ্যাপ্রুভ</button><button class="btn sm" data-act="reject" data-id="${r._id}">রিজেক্ট</button></div>` : ''}
        ${isStaff() && r.status === 'approved' ? `<button class="btn sm" data-act="paid" data-id="${r._id}">টাকা ফেরত দিয়েছি</button>` : ''}</td></tr>`).join('') : '<tr><td colspan="7"><div class="empty">এই মাসে কোনো রিফান্ড নেই 🎉</div></td></tr>'}
  </tbody></table></div></div>`;
  mount(el, html, {
    newRefund: () => pickSaleForRefund(teamId),
    sale: (b) => openSaleDrawer(b.dataset.id),
    approve: async (b) => { await put('/api/refunds/' + b.dataset.id, { status: 'approved' }); toast('অ্যাপ্রুভড', 'ok'); refresh(); },
    reject: async (b) => { const n = prompt('রিজেক্টের কারণ (ঐচ্ছিক)') || ''; await put('/api/refunds/' + b.dataset.id, { status: 'rejected', ceoNote: n }); refresh(); },
    paid: (b) => modal({
      title: 'টাকা ফেরত দেওয়া হয়েছে',
      body: `<form id="pf" class="form-grid"><label class="field">মাধ্যম<select name="method">${(S.settings.paymentMethods || []).map((m) => `<option>${esc(m)}</option>`).join('')}</select></label><label class="field">TrxID<input name="trxId"></label></form>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
      onMount: (m, close) => { m.querySelector('[data-ok]').onclick = async () => { try { await put('/api/refunds/' + b.dataset.id, { status: 'paid', ...formData(m.querySelector('#pf')) }); close(); refresh(); } catch (e) { errToast(e); } }; },
    }),
  });
}

// Pick a paid sale from the last 3 months, then open the refund form.
async function pickSaleForRefund(teamId) {
  const m = S.today.slice(0, 7);
  const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 3);
  const sales = (await get('/api/sales' + qs({ from: d.toISOString().slice(0, 7), to: m, teamId })))
    .filter((s) => s.status !== 'refunded');
  modal({
    title: 'কোন সেলের রিফান্ড?',
    body: `<p class="small muted">গত ৩ মাসের সব সেল। রিফান্ড দেওয়া যায় শুধু যে সেলে পেমেন্ট এন্ট্রি আছে।</p>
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
      mEl.addEventListener('click', (e) => { const r = e.target.closest('[data-pick]'); if (r) { const s = sales.find((x) => x._id === r.dataset.pick); close(); if (s.paid - s.refunded > 0) openRefundForm(s); else { toast('এই সেলে এখনো পেমেন্ট এন্ট্রি নেই — আগে পেমেন্ট যোগ করুন, তারপর রিফান্ড দিন', 'err'); openSaleDrawer(s._id); } } });
      draw();
    },
  });
}

// ======================= TARGETS & BONUS =======================
export async function targetsPage(el) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/targets' + qs({ month: S.month, teamId }));
  const teams = S.teams.filter((t) => t.active !== false && t.kind !== 'ceo' && (!teamId || t._id === teamId) && (!isTeam() || t._id === S.user.teamId));
  const ceo = isCeo();
  const row = (t, team, member) => {
    const tg = list.find((x) => x.teamId === team._id && (x.memberId || null) === (member ? member._id : null));
    const label = member ? esc(member.name) : `<b>পুরো টিম</b>`;
    if (ceo) {
      return `<tr data-team="${team._id}" data-member="${member ? member._id : ''}"><td data-l="কে">${label}</td>
        <td data-l="সেলস টার্গেট (৳)"><input type="number" name="salesTarget" value="${tg ? tg.salesTarget : ''}" placeholder="0" style="max-width:140px"></td>
        <td data-l="নতুন ক্লায়েন্ট"><input type="number" name="clientTarget" value="${tg ? tg.clientTarget || '' : ''}" placeholder="0" style="max-width:90px"></td>
        <td data-l="বোনাস (৳)"><input type="number" name="bonus" value="${tg ? tg.bonus || '' : ''}" placeholder="0" style="max-width:120px"></td>
        <td data-l="অর্জন">${tg ? `<div class="small num">${tk(tg.achieved)} · ${pct(tg.pct)}</div>${barHtml(tg.pct)}` : '<span class="faint">—</span>'}</td>
        <td data-l="বোনাস">${tg && tg.bonusDue ? (tg.bonusPaid ? '<span class="chip good">দেওয়া হয়েছে</span>' : `<button class="btn sm primary" data-act="paid" data-id="${tg._id}">দিয়েছি</button>`) : tg ? '<span class="faint small">এখনো না</span>' : ''}</td></tr>`;
    }
    if (!tg) return '';
    return `<tr><td data-l="কে">${label}</td><td data-l="টার্গেট" class="num">${tk(tg.salesTarget)}${tg.clientTarget ? `<div class="tiny muted">+ ${tg.clientTarget} নতুন ক্লায়েন্ট</div>` : ''}</td>
      <td data-l="অর্জন" style="min-width:180px"><div class="row between small"><span class="num">${tk(tg.achieved)}</span><b>${pct(tg.pct)}</b></div>${barHtml(tg.pct)}${tg.clientTarget ? `<div class="tiny muted">নতুন ক্লায়েন্ট ${tg.newClients}/${tg.clientTarget}</div>` : ''}</td>
      <td data-l="বোনাস" class="num">${tk(tg.bonus)}</td>
      <td data-l="অবস্থা">${tg.bonusDue ? (tg.bonusPaid ? '<span class="chip good">বোনাস দেওয়া হয়েছে</span>' : `<span class="chip accent">অর্জিত 🎉</span>${isStaff() ? ` <button class="btn sm" data-act="paid" data-id="${tg._id}">দিয়েছি</button>` : ''}`) : `<span class="chip">${tk(Math.max(0, tg.salesTarget - tg.achieved))} বাকি</span>`}</td></tr>`;
  };
  const totalBonus = list.reduce((a, t) => a + t.bonusDue, 0);
  const html = `
  <div class="page-head"><div><h1>টার্গেট ও বোনাস</h1><p>${monthName(S.month)} · অর্জন হিসাব হয় শুধু <b>ভেরিফাইড</b> টাকা থেকে (রিফান্ড বাদে)। বোনাস প্রত্যেকের জন্য আলাদা, ফিক্সড অঙ্ক।</p></div>
    ${ceo ? `<div class="row"><button class="btn" data-act="copy">গত মাসের টার্গেট কপি</button><button class="btn primary" data-act="saveAll">${icon('check')} সব সেভ করুন</button></div>` : ''}</div>
  ${isStaff() ? `<div class="grid g3" style="margin-bottom:16px"><div class="card kpi"><div class="label">এ মাসে অর্জিত বোনাস</div><div class="value">${tk(totalBonus)}</div><div class="foot">${list.filter((t) => t.bonusDue).length} জন/টিম</div></div><div class="card kpi"><div class="label">দেওয়া হয়েছে</div><div class="value">${tk(list.filter((t) => t.bonusPaid).reduce((a, t) => a + t.bonusDue, 0))}</div></div><div class="card kpi"><div class="label">দেওয়া বাকি</div><div class="value">${tk(list.filter((t) => t.bonusDue && !t.bonusPaid).reduce((a, t) => a + t.bonusDue, 0))}</div></div></div>` : ''}
  <div class="stack">${teams.map((team) => {
    const mem = S.members.filter((m) => m.teamId === team._id && m.active !== false);
    const rows = [row(null, team, null), ...mem.map((m) => row(null, team, m))].join('');
    if (!ceo && !rows) return `<div class="card"><h2>${esc(team.name)}</h2><div class="empty small">এই মাসের টার্গেট এখনো সেট হয়নি</div></div>`;
    return `<div class="card"><div class="card-head"><h2 class="row"><i class="dot" style="background:${team.color}"></i>${esc(team.name)}</h2><span class="chip">${team.mode === 'shared' ? 'শেয়ার্ড টিম — মেম্বার টার্গেট টিমের মোট ধরে' : 'ইন্ডিভিজুয়াল'}</span></div>
      <div class="table-wrap"><table class="t cards"><thead><tr>${ceo ? '<th>কে</th><th>সেলস টার্গেট (৳)</th><th>নতুন ক্লায়েন্ট</th><th>বোনাস (৳)</th><th>অর্জন</th><th>বোনাস</th>' : '<th>কে</th><th class="num">টার্গেট</th><th>অর্জন</th><th class="num">বোনাস</th><th>অবস্থা</th>'}</tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }).join('')}</div>`;
  mount(el, html, {
    saveAll: (b) => withBusy(b, async () => {
      let n = 0;
      for (const tr of document.querySelectorAll('tr[data-team]')) {
        const v = (k) => tr.querySelector(`[name=${k}]`).value;
        const existing = list.find((x) => x.teamId === tr.dataset.team && (x.memberId || '') === tr.dataset.member);
        if (!v('salesTarget') && !v('bonus') && !existing) continue;
        await put('/api/targets', { month: S.month, teamId: tr.dataset.team, memberId: tr.dataset.member || null, salesTarget: v('salesTarget'), clientTarget: v('clientTarget'), bonus: v('bonus') }); n++;
      }
      toast(`${n}টা টার্গেট সেভ হয়েছে`, 'ok'); refresh();
    }),
    copy: async () => { const r = await post('/api/targets/copy', { month: S.month }); toast(`${r.copied}টা টার্গেট কপি হয়েছে`, 'ok'); refresh(); },
    paid: async (b) => { await put('/api/bonus/' + b.dataset.id, { paid: true }); toast('বোনাস দেওয়া হিসেবে মার্ক হয়েছে', 'ok'); refresh(); },
  });
}

// ======================= BUDGET & WEEKLY BURN =======================
export async function budgetPage(el) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/budget' + qs({ month: S.month, teamId }));
  const ceo = isCeo();
  const canBurn = S.user.role !== 'accounts';
  const html = `
  <div class="page-head"><div><h1>মার্কেটিং বাজেট</h1><p>${monthName(S.month)} · প্রতি সপ্তাহে একবার কত ডলার বার্ন হলো এন্ট্রি দিন (সপ্তাহ শুরু শনিবার)</p></div>
    ${ceo ? `<button class="btn primary" data-act="saveBudgets">${icon('check')} বাজেট সেভ</button>` : ''}</div>
  <div class="grid ${list.length > 1 ? 'g2' : ''}">${list.map((b) => `
    <div class="card"><div class="card-head"><h2 class="row"><i class="dot" style="background:${b.color}"></i>${esc(b.teamName)}</h2>
      ${ceo ? `<label class="row small">বাজেট $<input type="number" data-budget="${b.teamId}" value="${b.usd || ''}" style="width:100px;height:32px"></label>` : `<span class="chip accent">বাজেট ${usd(b.usd)}</span>`}</div>
      <div class="row between"><span><b class="num" style="font-size:1.4em">${usd(b.burned)}</b> <span class="muted">বার্ন</span></span><span class="muted">বাকি ${usd(b.left)}</span></div>
      <div style="margin:8px 0 14px">${barHtml(b.pct, b.pct >= 100 ? 'bad' : b.pct >= 80 ? 'warn' : 'good')}</div>
      <div class="grid g3 small" style="margin-bottom:12px"><div><div class="muted">নতুন ক্লায়েন্ট</div><b>${b.newClients}</b></div><div><div class="muted">খরচ/নতুন ক্লায়েন্ট</div><b>${b.costPerClient != null ? usd(b.costPerClient) : '—'}</b></div><div><div class="muted">Return</div><b>${b.returnOnBudget != null ? b.returnOnBudget + 'x' : '—'}</b></div></div>
      <table class="t"><thead><tr><th>সপ্তাহ</th><th class="num">ডলার</th><th>নোট</th><th></th></tr></thead><tbody>
        ${b.burns.length ? b.burns.map((x) => `<tr><td>${dateFmt(x.weekStart)}${x.overBudget ? ` <span class="chip ${x.approved ? '' : 'bad'}">${x.approved ? 'ওভার — অ্যাপ্রুভড' : 'বাজেট ছাড়িয়েছে'}</span>` : ''}</td><td class="num"><b>${usd(x.usd)}</b></td><td class="small">${esc(x.note || '')} ${x.proof ? `<a href="${esc(x.proof)}" target="_blank">প্রমাণ</a>` : ''}</td>
          <td class="right">${ceo && x.overBudget && !x.approved ? `<button class="btn sm" data-act="approve" data-id="${x._id}">অ্যাপ্রুভ</button>` : ''}${canBurn ? `<button class="btn sm icon ghost danger" data-act="delBurn" data-id="${x._id}">${icon('trash')}</button>` : ''}</td></tr>`).join('') : '<tr><td colspan="4" class="muted small">এখনো কোনো এন্ট্রি নেই</td></tr>'}
      </tbody></table>
      ${canBurn ? `<form class="row" data-burn="${b.teamId}" style="margin-top:12px"><input type="date" name="date" value="${S.today.startsWith(S.month) ? S.today : S.month + '-01'}" style="width:auto"><input type="number" name="usd" step="0.01" placeholder="ডলার $" style="width:110px" required><input name="note" placeholder="কোন ক্যাম্পেইন, নোট" class="grow"><input type="file" name="proof" accept="image/*" class="hide-m" style="width:auto;padding-top:6px"><button class="btn primary">এন্ট্রি দিন</button></form>
        <div class="tiny faint" style="margin-top:6px">একই সপ্তাহে আবার এন্ট্রি দিলে আগেরটা আপডেট হবে।</div>` : ''}
    </div>`).join('') || '<div class="card empty">কোনো টিম নেই</div>'}</div>`;
  mount(el, html, {
    saveBudgets: (b) => withBusy(b, async () => {
      for (const i of document.querySelectorAll('[data-budget]')) await put('/api/budgets', { month: S.month, teamId: i.dataset.budget, usd: i.value || 0 });
      toast('বাজেট সেভ হয়েছে', 'ok'); refresh();
    }),
    approve: async (b) => { await put(`/api/burns/${b.dataset.id}/approve`); refresh(); },
    delBurn: async (b) => { if (await confirmBox('এন্ট্রি মুছবেন?')) { await del('/api/burns/' + b.dataset.id); refresh(); } },
  }, (root) => {
    root.querySelectorAll('[data-burn]').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = f.querySelector('button');
      await withBusy(btn, async () => {
        try {
          const d = formData(f); const file = f.querySelector('[name=proof]').files[0];
          const r = await post('/api/burns', { teamId: f.dataset.burn, date: d.date, usd: d.usd, note: d.note, proof: file ? await uploadImage(file) : '' });
          toast(r.overBudget ? 'সেভ হয়েছে — তবে বাজেট ছাড়িয়ে গেছে, CEO অ্যাপ্রুভাল লাগবে' : 'সেভ হয়েছে', r.overBudget ? 'err' : 'ok'); refresh();
        } catch (err) { errToast(err); }
      });
    }));
  });
}

// ======================= APPROVALS (CEO) =======================
export async function approvalsPage(el) {
  const [refunds, budgets, reports, pays] = await Promise.all([get('/api/refunds'), get('/api/budget' + qs({ month: S.month })), get('/api/reports' + qs({ month: S.month })), get('/api/payments?unverified=1')]);
  const pr = refunds.filter((r) => r.status === 'pending');
  const ob = budgets.flatMap((b) => b.burns.filter((x) => x.overBudget && !x.approved).map((x) => ({ ...x, teamName: b.teamName, budget: b.usd, burned: b.burned })));
  const rs = reports.filter((r) => r.report && r.report.status === 'submitted');
  const sec = (title, n, body) => `<div class="card"><div class="card-head"><h2>${title}</h2><span class="chip ${n ? 'warn' : 'good'}">${n || '✓'}</span></div>${body}</div>`;
  const html = `<div class="page-head"><div><h1>অ্যাপ্রুভাল</h1><p>যেসব কাজে আপনার সিদ্ধান্ত দরকার</p></div></div>
  <div class="grid g2">
    ${sec('রিফান্ড রিকোয়েস্ট', pr.length, pr.length ? pr.map((r) => `<div class="list-item"><div class="grow"><b>${tk(r.amount)}</b> · ${esc(r.clientName)} <span class="small muted">(${esc(r.teamName)})</span><div class="small muted">${esc(REASONS[r.reasonType] || '')} — ${esc(r.reason || '')}</div></div><button class="btn sm primary" data-act="rApprove" data-id="${r._id}">অ্যাপ্রুভ</button><button class="btn sm" data-act="rReject" data-id="${r._id}">রিজেক্ট</button></div>`).join('') : '<div class="small muted">কিছু নেই</div>')}
    ${sec('বাজেট ছাড়িয়ে যাওয়া বার্ন', ob.length, ob.length ? ob.map((x) => `<div class="list-item"><div class="grow"><b>${esc(x.teamName)}</b> · সপ্তাহ ${dateFmt(x.weekStart)}<div class="small muted">${usd(x.usd)} — মোট ${usd(x.burned)} / বাজেট ${usd(x.budget)}</div></div><button class="btn sm primary" data-act="bApprove" data-id="${x._id}">অ্যাপ্রুভ</button></div>`).join('') : '<div class="small muted">কিছু নেই</div>')}
    ${sec('মাসিক রিপোর্ট রিভিউ', rs.length, rs.length ? rs.map((r) => `<div class="list-item"><div class="grow"><b>${esc(r.teamName)}</b><div class="small muted">সাবমিট ${dateFmt(r.report.submittedAt)}</div></div><a class="btn sm" href="#/reports">দেখুন</a></div>`).join('') : '<div class="small muted">কিছু নেই</div>')}
    ${sec('পেমেন্ট ভেরিফিকেশন', pays.length, pays.length ? `<div class="small">${pays.length}টা পেমেন্ট (${tk(pays.reduce((a, p) => a + p.amount, 0))}) ভেরিফাই বাকি।</div><a class="btn sm" style="margin-top:10px" href="#/payments?unverified=1">ভেরিফাই করুন</a>` : '<div class="small muted">কিছু নেই</div>')}
  </div>`;
  mount(el, html, {
    rApprove: async (b) => { await put('/api/refunds/' + b.dataset.id, { status: 'approved' }); toast('অ্যাপ্রুভড', 'ok'); refresh(); },
    rReject: async (b) => { await put('/api/refunds/' + b.dataset.id, { status: 'rejected', ceoNote: prompt('কারণ (ঐচ্ছিক)') || '' }); refresh(); },
    bApprove: async (b) => { await put(`/api/burns/${b.dataset.id}/approve`); refresh(); },
  });
}

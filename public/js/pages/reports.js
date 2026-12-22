import { S, get, put, qs, esc, tk, usd, pct, icon, mount, toast, errToast, withBusy, formData, isCeo, isStaff, isTeam, dateFmt, monthName, timeAgo, statusChip } from '../ui.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
const FIELDS = [
  ['leads', 'এই মাসে মোট কতগুলো লিড এসেছে?', 'input'],
  ['talked', 'কতজনের সাথে কথা হয়েছে / ফলোআপ', 'input'],
  ['wentWell', 'কী ভালো গেছে', 'textarea'],
  ['problems', 'কী সমস্যা হয়েছে', 'textarea'],
  ['nextPlan', 'পরের মাসের প্ল্যান', 'textarea'],
  ['budgetRequest', 'পরের মাসের বাজেট রিকোয়েস্ট ($) ও কেন', 'input'],
];

function autoGrid(a) {
  const cell = (l, v) => `<div class="card kpi" style="padding:12px;box-shadow:none"><div class="label">${l}</div><div class="value" style="font-size:1.15em">${v}</div></div>`;
  return `<div class="grid g4">${cell('নতুন ক্লায়েন্ট', a.newClients)}${cell('নতুন ক্লায়েন্টের সেল', tk(a.newClientSales))}${cell('মোট সেল', tk(a.sales))}${cell('টাকা পেয়েছি', tk(a.collected))}
    ${cell('বাকি', tk(a.due))}${cell('রিফান্ড', tk(a.refunds))}${cell('ডলার বার্ন', `${usd(a.burnedUsd)} / ${usd(a.budgetUsd)}`)}${cell('খরচ/নতুন ক্লায়েন্ট', a.costPerClient != null ? usd(a.costPerClient) : '—')}</div>`;
}

export async function reportsPage(el) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/reports' + qs({ month: S.month, teamId }));
  const html = `<div class="page-head"><div><h1>রিপোর্টিং রুম</h1><p>${monthName(S.month)} · মাস শেষে একবার রিপোর্ট সাবমিট করুন। সংখ্যাগুলো সিস্টেম থেকে নিজেই আসে।</p></div></div>
  <div class="stack">${list.map((r) => {
    const rep = r.report || {}; const st = rep.status || 'none';
    const locked = isTeam() && (st === 'submitted' || st === 'reviewed');
    const chip = { none: ['শুরু হয়নি', ''], draft: ['ড্রাফট', 'warn'], submitted: ['সাবমিট হয়েছে', 'info'], reviewed: ['CEO রিভিউ করেছে', 'good'] }[st];
    const editable = isTeam() && !locked;
    return `<div class="card"><div class="card-head"><h2 class="row"><i class="dot" style="background:${r.color}"></i>${esc(r.teamName)}</h2><span class="chip ${chip[1]}">${chip[0]}</span></div>
      ${autoGrid(r.auto)}
      <form class="form-grid" style="margin-top:14px" data-report="${r.teamId}">
        ${FIELDS.map(([k, l, t]) => `<label class="field ${t === 'textarea' ? 'full' : ''}">${l}${t === 'textarea' ? `<textarea name="${k}" ${editable ? '' : 'readonly'}>${esc(rep[k] || '')}</textarea>` : `<input name="${k}" value="${esc(rep[k] || '')}" ${editable ? '' : 'readonly'}>`}</label>`).join('')}
      </form>
      ${rep.ceoComment ? `<div class="card" style="margin-top:12px;background:var(--accent-soft);box-shadow:none;border:0"><b>CEO-র মন্তব্য:</b> ${esc(rep.ceoComment)}</div>` : ''}
      <div class="row end" style="margin-top:12px">
        ${editable ? `<button class="btn" data-act="save" data-team="${r.teamId}">ড্রাফট সেভ</button><button class="btn primary" data-act="submit" data-team="${r.teamId}">${icon('check')} সাবমিট করুন</button>` : ''}
        ${locked ? '<span class="small muted">সাবমিট হয়ে গেছে — বদলাতে হলে CEO-কে রিওপেন করতে বলুন</span>' : ''}
        ${isCeo() && rep._id && st !== 'draft' ? `<input placeholder="মন্তব্য লিখুন" data-comment="${rep._id}" class="grow" value="${esc(rep.ceoComment || '')}"><button class="btn primary" data-act="review" data-id="${rep._id}">রিভিউ করেছি</button><button class="btn" data-act="reopen" data-id="${rep._id}">রিওপেন</button>` : ''}
        ${isCeo() && !rep._id ? '<span class="small muted">এখনো কিছু লেখেনি</span>' : ''}
      </div></div>`;
  }).join('')}</div>`;
  const send = (b, submit) => withBusy(b, async () => {
    try {
      const f = document.querySelector(`[data-report="${b.dataset.team}"]`);
      await put('/api/reports', { month: S.month, teamId: b.dataset.team, ...formData(f), submit });
      toast(submit ? 'রিপোর্ট সাবমিট হয়েছে ✓' : 'ড্রাফট সেভ হয়েছে', 'ok'); refresh();
    } catch (e) { errToast(e); }
  });
  mount(el, html, {
    save: (b) => send(b, false),
    submit: (b) => { if (confirm('সাবমিট করলে আর এডিট করা যাবে না। সাবমিট করবেন?')) send(b, true); },
    review: async (b) => { await put(`/api/reports/${b.dataset.id}/review`, { comment: document.querySelector(`[data-comment="${b.dataset.id}"]`).value }); toast('রিভিউ সেভ হয়েছে', 'ok'); refresh(); },
    reopen: async (b) => { await put(`/api/reports/${b.dataset.id}/review`, { reopen: true }); refresh(); },
  });
}

// ======================= PRINTABLE MONTHLY REPORT (CEO) =======================
export async function printPage(el, { query }) {
  const month = query.month || S.month;
  const copy = query.copy === 'team' ? 'team' : 'ceo';
  const teamId = query.teamId || '';
  const r = await get('/api/print' + qs({ month, copy: copy === 'team' ? 'team' : '', teamId }));
  const ceo = copy === 'ceo';
  const c = r.company || {};
  const o = r.overall;
  const kp = (l, v) => `<div><span>${l}</span><b>${v}</b></div>`;
  const saleRows = (rows, withMembers) => rows.length ? `<table class="t"><thead><tr><th>তারিখ</th><th>ক্লায়েন্ট</th><th>সার্ভিস</th>${withMembers ? '<th>কে</th>' : ''}<th class="num">মোট</th><th class="num">পেয়েছি</th><th class="num">বাকি</th><th>মার্জিন</th>${ceo ? '<th class="num">Profit</th>' : ''}</tr></thead><tbody>
    ${rows.map((s) => `<tr><td>${dateFmt(s.date)}</td><td><b>${esc(s.client.name)}</b>${s.client.phone ? `<div class="tiny" style="color:#64748B">${esc(s.client.phone)}</div>` : ''}</td><td class="small">${esc(s.items.map((i) => i.name + (i.usd ? ` $${i.usd}` : '')).join(', '))}</td>${withMembers ? `<td class="small">${esc(s.members.map((m) => m.name).join(', ') || '—')}</td>` : ''}<td class="num">${tk(s.net)}</td><td class="num">${tk(s.paid)}</td><td class="num">${s.due ? tk(s.due) : '—'}</td><td>${s.band}</td>${ceo ? `<td class="num">${tk(s.profit)}</td>` : ''}</tr>`).join('')}
    </tbody><tfoot><tr><td colspan="${withMembers ? 4 : 3}">মোট (${rows.length}টা)</td><td class="num">${tk(rows.reduce((a, s) => a + s.net, 0))}</td><td class="num">${tk(rows.reduce((a, s) => a + s.paid, 0))}</td><td class="num">${tk(rows.reduce((a, s) => a + s.due, 0))}</td><td></td>${ceo ? `<td class="num">${tk(rows.reduce((a, s) => a + s.profit, 0))}</td>` : ''}</tr></tfoot></table>` : '<p class="small" style="color:#64748B">— নেই —</p>';
  const teamPages = r.teams.filter((t) => t.sales.length || t.team.kind !== 'ceo').map((t) => {
    const st = t.stats; const newS = t.sales.filter((s) => s.isNew); const oldS = t.sales.filter((s) => !s.isNew);
    const tt = st.teamTarget; const indiv = t.team.mode === 'individual';
    const memberRows = indiv ? Object.entries(st.byMember).filter(([k]) => k !== '_team').map(([id, v]) => [t.members.find((m) => m._id === id), v]).filter(([m]) => m) : [];
    return `<section class="report-page">
      <div class="row between"><h2><span style="color:${t.team.color}">●</span> ${esc(t.team.name)}</h2><span class="small" style="color:#64748B">${monthName(month)}</span></div>
      <div class="kpis">${kp('মোট সেলস', tk(st.net))}${kp('নতুন ক্লায়েন্ট', `${st.newClients} জন · ${tk(st.newClientSales)}`)}${kp('টার্গেট', tt ? pct(tt.pct) + ' of ' + tk(tt.salesTarget) : '—')}${kp('বাজেট বার্ন', st.budget.usd ? `${usd(st.budget.burned)} / ${usd(st.budget.usd)}` : '—')}${ceo ? kp('প্রফিট', `${tk(st.profit)} · ${pct(st.margin, 1)}`) : kp('রিফান্ড', `${st.refunds.count} · ${tk(st.refunds.amount)}`)}</div>
      ${memberRows.length ? `<p class="small"><b>মেম্বার অনুযায়ী:</b> ${memberRows.map(([m, v]) => `${esc(m.name)} ${tk(v)}`).join(' · ')}</p>` : ''}
      <h3 style="margin:14px 0 6px">নতুন ক্লায়েন্ট</h3>${saleRows(newS, indiv)}
      <h3 style="margin:14px 0 6px">পুরাতন ক্লায়েন্ট</h3>${saleRows(oldS, indiv)}
      ${t.refunds.length ? `<h3 style="margin:14px 0 6px">রিফান্ড</h3><p class="small">${t.refunds.map((x) => `${dateFmt(x.requestedAt)} — ${tk(x.amount)} (${x.status})`).join(' · ')}</p>` : ''}
    </section>`;
  }).join('');
  const bonus = r.targets.filter((t) => t.bonusDue);
  const vendors = r.vendors ? Object.entries(r.vendors) : [];
  el.innerHTML = `
  <div class="no-print card" style="max-width:1000px;margin:0 auto 16px"><div class="row between">
    <a class="btn" href="#/">← ড্যাশবোর্ড</a>
    <div class="row"><input type="month" id="pm" value="${month}" style="width:auto"><select id="pc" style="width:auto"><option value="ceo" ${ceo ? 'selected' : ''}>CEO কপি (raw profit সহ)</option><option value="team" ${!ceo ? 'selected' : ''}>টিম কপি (profit ছাড়া)</option></select>
    <select id="pt" style="width:auto"><option value="">সব টিম</option>${S.teams.map((t) => `<option value="${t._id}" ${t._id === teamId ? 'selected' : ''}>${esc(t.name)}${t.active === false ? ' (পুরনো)' : ''}</option>`).join('')}</select>
    <button class="btn primary" data-print>${icon('print')} প্রিন্ট / PDF সেভ</button></div></div>
    <p class="small muted" style="margin:8px 0 0">প্রিন্ট ডায়ালগে "Save as PDF" বেছে নিন। প্রতিটা টিম আলাদা পাতায় আসবে।</p></div>
  <div style="max-width:1000px;margin:0 auto">
    <section class="report-page report-cover">
      <div style="display:flex;justify-content:center;margin-bottom:14px"><span class="wordmark big"><img src="/img/logo-icon.webp" alt=""><span><b>MOAS BD</b><small>Get started with your online advertising here</small></span></span></div><p style="color:#64748B">মাসিক সেলস রিপোর্ট — ${monthName(month)}${ceo ? '' : ' (টিম কপি)'}</p>
      <div class="kpis" style="text-align:left;margin-top:26px">${kp('মোট সেলস', tk(o.net))}${kp('নতুন ক্লায়েন্ট', `${o.newClients} জন`)}${kp('নতুনদের থেকে', tk(o.newClientSales))}${kp('বাকি', tk(o.due))}${ceo ? kp('প্রফিট', `${tk(o.profit)} · ${pct(o.margin, 1)}`) : kp('রিফান্ড', tk(o.refunds.amount))}</div>
      <table class="t" style="margin-top:20px;text-align:left"><thead><tr><th>টিম</th><th class="num">সেলস</th><th class="num">নতুন ক্লায়েন্ট</th><th class="num">টার্গেট</th><th class="num">বাকি</th>${ceo ? '<th class="num">Profit</th><th class="num">মার্জিন</th>' : ''}</tr></thead><tbody>
        ${r.teams.map((t) => `<tr><td>${esc(t.team.name)}</td><td class="num">${tk(t.stats.net)}</td><td class="num">${t.stats.newClients}</td><td class="num">${t.stats.teamTarget ? pct(t.stats.teamTarget.pct) : '—'}</td><td class="num">${tk(t.stats.due)}</td>${ceo ? `<td class="num">${tk(t.stats.profit)}</td><td class="num">${pct(t.stats.margin, 1)}</td>` : ''}</tr>`).join('')}
      </tbody></table>
      <p class="tiny" style="color:#94A3B8;margin-top:22px">তৈরি: ${new Date(r.generatedAt).toLocaleString('en-GB')}</p>
    </section>
    ${teamPages}
    <section class="report-page">
      <h2>বোনাস ও ${ceo ? 'ডলার কেনা' : 'সারাংশ'}</h2>
      <h3 style="margin:14px 0 6px">যাদের বোনাস হয়েছে</h3>
      ${bonus.length ? `<table class="t"><thead><tr><th>টিম</th><th>কে</th><th class="num">টার্গেট</th><th class="num">অর্জন</th><th class="num">বোনাস</th><th>দেওয়া হয়েছে</th></tr></thead><tbody>${bonus.map((b) => `<tr><td>${esc(b.teamName)}</td><td>${esc(b.memberName || 'পুরো টিম')}</td><td class="num">${tk(b.salesTarget)}</td><td class="num">${tk(b.achieved)}</td><td class="num">${tk(b.bonusDue)}</td><td>${b.bonusPaid ? '✓' : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="small">এই মাসে কেউ টার্গেট পূরণ করেনি।</p>'}
      ${ceo ? `<h3 style="margin:18px 0 6px">ভ্যান্ডর অনুযায়ী ডলার</h3>${vendors.length ? `<table class="t"><thead><tr><th>ভ্যান্ডর</th><th class="num">ডলার</th><th class="num">খরচ</th><th class="num">গড় রেট</th></tr></thead><tbody>${vendors.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="num">${usd(v.usd)}</td><td class="num">${tk(v.cost)}</td><td class="num">৳${(v.cost / v.usd).toFixed(2)}</td></tr>`).join('')}</tbody></table>` : '<p class="small">—</p>'}` : ''}
      <div class="row between" style="margin-top:60px"><div style="border-top:1px solid #94A3B8;padding-top:6px;width:200px" class="small center">প্রস্তুতকারী</div><div style="border-top:1px solid #94A3B8;padding-top:6px;width:200px" class="small center">CEO</div></div>
    </section>
  </div>`;
  const go = () => { location.hash = '#/print' + qs({ month: el.querySelector('#pm').value, copy: el.querySelector('#pc').value, teamId: el.querySelector('#pt').value }); };
  ['#pm', '#pc', '#pt'].forEach((id) => el.querySelector(id).addEventListener('change', go));
  el.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => window.print()));
}

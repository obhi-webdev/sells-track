// Offer final report: printable (PDF), Excel/CSV, CEO locks the numbers and ticks payouts as paid.
import { S, get, post, esc, tk, icon, toast, errToast, withBusy, isCeo, confirmBox } from '../ui.js';
import { dhakaTime } from '../offers.js';

export async function offerReportPage(el, { arg }) {
  const { offer: o, report: R, final } = await get(`/api/offers/${arg}/report`);
  const people = R.payouts.filter((x) => x.kind === 'person');
  const teamPay = R.payouts.filter((x) => x.kind === 'team');
  const paidSum = R.payouts.filter((x) => x.paid).reduce((a, x) => a + x.amount, 0);
  const co = (S.settings && S.settings.company) || {};
  const ended = Date.parse(o.endAt) <= Date.now();
  el.innerHTML = `
  <div class="orp-bar no-print">
    <a class="btn" href="#/offers/${o._id}">${icon('back')} অফারে ফিরুন</a>
    <div class="row" style="gap:6px;flex-wrap:wrap">
      ${isCeo() && final ? `<button class="btn" data-a="sms">${icon('send')} ${o.resultSms ? 'আবার SMS পাঠান' : 'সবার ফোনে ফলাফল SMS'}</button>` : ''}
      ${isCeo() ? (final ? `<button class="btn" data-a="undo">আবার হিসাব করুন</button>` : `<button class="btn primary" data-a="final">${icon('lock')} রিপোর্ট চূড়ান্ত করুন</button>`) : ''}
      <button class="btn" data-a="csv">${icon('download')} Excel</button>
      <button class="btn primary" data-a="print">${icon('print')} PDF / প্রিন্ট</button>
    </div>
  </div>
  ${!final ? `<div class="orp-note no-print">${icon('alert', 'ico xs')} এটা খসড়া — সংখ্যাগুলো এখনো লাইভ বদলাচ্ছে। ${ended ? 'অফার শেষ হয়েছে, ফলো-আপ যাচাই শেষ করে' : 'অফার শেষ হলে'} "রিপোর্ট চূড়ান্ত করুন" চাপুন — তারপর সংখ্যা আর বদলাবে না আর পেমেন্ট টিক দিতে পারবেন।</div>` : ''}
  ${isCeo() && final ? `<div class="orp-note ok no-print">${icon('send', 'ico xs')} ${o.resultSms ? `ফলাফলের SMS গেছে ${o.resultSms.ok}/${o.resultSms.total} জনের কাছে · ${dhakaTime(o.resultSms.at)}` : 'সবার নোটিফিকেশনে (ঘণ্টা আইকন) ফলাফল চলে গেছে। ফোনেও জানাতে "সবার ফোনে ফলাফল SMS" চাপুন।'}</div>` : ''}
  ${S.user.role === 'team' && final ? myBanner(R) : ''}
  <div class="orp">
    <header class="orp-h">
      <div class="orp-brand"><img src="/img/logo-icon.webp" alt=""><div><b>${esc(co.name || 'MOAS BD')}</b><small>অফার ও ইনসেনটিভ রিপোর্ট</small></div></div>
      <div class="orp-stamp ${final ? 'ok' : ''}">${final ? 'চূড়ান্ত' : 'খসড়া'}</div>
    </header>
    <h1>${esc(o.title)}</h1>
    <p class="orp-sub">${dhakaTime(o.startAt)} — ${dhakaTime(o.endAt)} · অংশগ্রহণ: ${o.teams.map((t) => esc(t.name)).join(', ')}${R.option ? ` · <b>Option ${R.option} (${R.option === 'A' ? 'United' : 'Individual'})</b>` : ' · অপশন বাছাই হয়নি'}</p>

    <div class="orp-kpis">
      <div><small>মোট সেলস (টাকা পাওয়া গেছে)</small><b>${tk(R.combined)}</b></div>
      <div><small>Valid লিড</small><b>${R.leads.valid}</b><em>${R.leads.withLink} লিংকসহ</em></div>
      <div><small>Valid ফলো-আপ</small><b>${R.followups.valid}</b>${R.followups.pending ? `<em>${R.followups.pending}টা যাচাই বাকি</em>` : ''}</div>
      <div><small>নতুন পেইড ক্লায়েন্ট</small><b>${R.newClients.count}</b></div>
      <div class="hi"><small>মোট ইনসেনটিভ</small><b>${tk(R.total)}</b>${final ? `<em>পেইড ${tk(paidSum)} · বাকি ${tk(R.total - paidSum)}</em>` : ''}</div>
    </div>

    <h2>টিম অনুযায়ী</h2>
    <table class="orp-t"><thead><tr><th>#</th><th>টিম</th><th class="n">সেলস</th><th class="n">পেমেন্ট</th><th class="n">নতুন ক্লায়েন্ট</th><th class="n">লিড</th><th class="n">ফলো-আপ</th><th class="n">টিম বোনাস${R.option === 'A' ? ' *' : ''}</th></tr></thead><tbody>
      ${R.teams.map((t, i) => `<tr><td>${i + 1}</td><td><b style="color:${t.color}">${esc(t.name)}</b></td><td class="n">${tk(t.sales)}</td><td class="n">${t.payments}</td><td class="n">${t.newClients}</td><td class="n">${t.leads}</td><td class="n">${t.followups}</td><td class="n">${R.option === 'B' ? tk(t.bonus) : '—'}</td></tr>`).join('')}
      <tr class="tot"><td></td><td>মোট</td><td class="n">${tk(R.combined)}</td><td class="n">${R.teams.reduce((a, t) => a + t.payments, 0)}</td><td class="n">${R.newClients.count}</td><td class="n">${R.leads.valid}</td><td class="n">${R.followups.valid}</td><td class="n">${R.option === 'A' ? tk(R.A.bonus) : R.option === 'B' ? tk(R.teams.reduce((a, t) => a + t.bonus, 0)) : '—'}</td></tr>
    </tbody></table>
    ${R.option === 'A' ? `<p class="orp-fn">* Option A: চার টিম মিলে ${tk(R.combined)} সেল — সম্মিলিত বোনাস ${tk(R.A.bonus)}</p>` : ''}

    <h2>পেমেন্ট তালিকা</h2>
    ${R.payouts.length ? `<table class="orp-t"><thead><tr><th>#</th><th>নাম</th><th>টিম</th><th class="n">লিড</th><th class="n">ফলো-আপ</th><th class="n">নতুন ক্লায়েন্ট</th><th class="n">মোট</th><th class="c">${final && isCeo() ? `<button class="lnk no-print" data-a="allpaid">সব পেইড</button>` : ''}পেইড</th></tr></thead><tbody>
      ${teamPay.concat(people).map((x, i) => `<tr class="${x.paid ? 'paid' : ''} ${S.user.teamId && (x.teamId === S.user.teamId || x.key === 'salesA') ? 'mine' : ''}"><td>${i + 1}</td><td><b>${esc(x.name)}</b></td><td>${esc(x.teamName || '')}</td>
        <td class="n">${x.kind === 'person' ? `${x.leads} <small>(${tk(x.leadTk)})</small>` : '—'}</td>
        <td class="n">${x.kind === 'person' ? `${x.fuValid} <small>(${tk(x.fuTk)})</small>` : '—'}</td>
        <td class="n">${x.kind === 'person' ? `${x.newClients} <small>(${tk(x.ncTk)})</small>` : '—'}</td>
        <td class="n"><b>${tk(x.amount)}</b></td>
        <td class="c">${final && isCeo() ? `<input type="checkbox" data-paid="${esc(x.key)}" ${x.paid ? 'checked' : ''}>` : x.paid ? '✓' : '☐'}</td></tr>`).join('')}
      <tr class="tot"><td></td><td colspan="5">মোট ইনসেনটিভ</td><td class="n">${tk(R.total)}</td><td></td></tr>
    </tbody></table>` : '<p class="muted">কোনো ইনসেনটিভ হয়নি।</p>'}

    ${R.newClients.list.length ? `<h2>নতুন পেইড ক্লায়েন্ট</h2><table class="orp-t"><thead><tr><th>#</th><th>ক্লায়েন্ট</th><th>টিম</th><th>কে এনেছেন</th><th>তারিখ</th></tr></thead><tbody>
      ${R.newClients.list.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(c.name)}</td><td>${esc((o.teams.find((t) => t._id === c.teamId) || {}).name || '')}</td><td>${esc(c.memberName || '—')}</td><td>${esc(c.date)}</td></tr>`).join('')}</tbody></table>` : ''}

    <footer class="orp-f">
      <div><span></span>প্রস্তুতকারী</div><div><span></span>Accounts</div><div><span></span>CEO অনুমোদন</div>
    </footer>
    <p class="orp-meta">${final ? `চূড়ান্ত করেছেন ${esc(R.by || '')} · ${dhakaTime(R.at)}` : `তৈরি: ${dhakaTime(R.at)} (খসড়া)`} · MOAS Sales Track</p>
  </div>`;

  const sendSms = async () => { toast('SMS পাঠানো হচ্ছে…', '', 6000); const r = await post(`/api/offers/${o._id}/result-sms`); toast(`${r.ok}/${r.total} জনের কাছে ফলাফল SMS গেছে${r.total ? '' : ' — মেম্বারদের ফোন নাম্বার দিন (সেটিংস)'}`, r.ok ? 'ok' : 'err', 6000); };
  el.onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'print') return window.print();
    if (a === 'csv') return csv(o, R);
    try {
      if (a === 'final') {
        if (!ended && !(await confirmBox('অফার এখনো চলছে। এখনই চূড়ান্ত করলে এরপরের সেল/লিড রিপোর্টে আসবে না। তবুও করবেন?', 'হ্যাঁ, চূড়ান্ত করুন'))) return;
        if (R.followups.pending && !(await confirmBox(`${R.followups.pending}টা ফলো-আপ এখনো যাচাই বাকি — ওগুলো ইনসেনটিভে ধরা হবে না। চালিয়ে যাবেন?`))) return;
        await withBusy(b, () => post(`/api/offers/${o._id}/finalize`)); toast('রিপোর্ট চূড়ান্ত হয়েছে — সবার নোটিফিকেশনে ফলাফল চলে গেছে', 'ok', 5000);
        if (S.settings.smsReady && (await confirmBox('প্রত্যেকের ফোনে তার নিজের ইনসেনটিভের পরিমাণসহ SMS পাঠাবেন?', 'হ্যাঁ, SMS পাঠান'))) await sendSms();
      }
      if (a === 'sms') { if (!(await confirmBox(o.resultSms ? 'আবার সবার ফোনে ফলাফল SMS পাঠাবেন? (আগে একবার গেছে)' : 'প্রত্যেকের ফোনে তার নিজের ইনসেনটিভের পরিমাণসহ SMS পাঠাবেন?', 'হ্যাঁ, পাঠান'))) return; await withBusy(b, sendSms); }
      if (a === 'undo') { if (!(await confirmBox('চূড়ান্ত রিপোর্ট বাতিল করে আবার লাইভ হিসাব দেখাবে (পেইড টিকগুলোও মুছে যাবে)। করবেন?'))) return; await post(`/api/offers/${o._id}/finalize`, { undo: true }); }
      if (a === 'allpaid') { if (!(await confirmBox('সবাইকে পেইড হিসেবে টিক দেবেন?'))) return; await post(`/api/offers/${o._id}/payout`, { keys: R.payouts.map((x) => x.key), paid: true }); }
      offerReportPage(el, { arg });
    } catch (err) { errToast(err); }
  };
  el.onchange = async (e) => {
    const c = e.target.closest('[data-paid]'); if (!c) return;
    try { await post(`/api/offers/${o._id}/payout`, { key: c.dataset.paid, paid: c.checked }); c.closest('tr').classList.toggle('paid', c.checked); toast(c.checked ? 'পেইড ✓' : 'আনটিক করা হয়েছে', 'ok'); } catch (err) { errToast(err); c.checked = !c.checked; }
  };
}

function myBanner(R) {
  const mine = R.payouts.filter((x) => x.teamId === S.user.teamId || x.key === 'salesA');
  const total = mine.filter((x) => x.key !== 'salesA').reduce((a, x) => a + x.amount, 0);
  const t = (R.teams || []).find((x) => x._id === S.user.teamId) || {};
  return `<div class="orp-mine no-print"><div><small>আপনার টিমের ফলাফল</small><b>${tk(total)}</b><span>টিমের সেল ${tk(t.sales || 0)}</span></div>
    <ul>${mine.map((x) => `<li><span>${esc(x.name)}</span><b>${tk(x.amount)}</b>${x.paid ? '<em>পেইড</em>' : ''}</li>`).join('') || '<li>এবার কোনো ইনসেনটিভ হয়নি — পরের চ্যালেঞ্জে!</li>'}</ul></div>`;
}
function csv(o, R) {
  const q = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const rows = [[o.title], [`${dhakaTime(o.startAt)} — ${dhakaTime(o.endAt)}`, R.option ? `Option ${R.option}` : ''], [],
    ['টিম', 'সেলস', 'পেমেন্ট', 'নতুন ক্লায়েন্ট', 'লিড', 'ফলো-আপ', 'টিম বোনাস'],
    ...R.teams.map((t) => [t.name, t.sales, t.payments, t.newClients, t.leads, t.followups, R.option === 'B' ? t.bonus : '']),
    ['মোট', R.combined, '', R.newClients.count, R.leads.valid, R.followups.valid, R.option === 'A' ? R.A.bonus : ''], [],
    ['নাম', 'টিম', 'লিড', 'লিড ৳', 'ফলো-আপ', 'ফলো-আপ ৳', 'নতুন ক্লায়েন্ট', 'নতুন ক্লায়েন্ট ৳', 'মোট ৳', 'পেইড'],
    ...R.payouts.map((x) => [x.name, x.teamName || '', x.leads ?? '', x.leadTk ?? '', x.fuValid ?? '', x.fuTk ?? '', x.newClients ?? '', x.ncTk ?? '', x.amount, x.paid ? 'হ্যাঁ' : 'না']),
    ['মোট ইনসেনটিভ', '', '', '', '', '', '', '', R.total, '']];
  const blob = new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${o.title.replace(/[^\w\- ]+/g, '').trim() || 'offer'}-report.csv`; document.body.appendChild(a); a.click(); a.remove();
}

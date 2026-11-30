import { S, get, put, qs, esc, tk, usd, pct, icon, mount, isCeo, isStaff, isTeam, teamById, monthName, monthShort, dateFmt, deltaHtml, barHtml, bandChip, statusChip, BAND } from '../ui.js';
import { lineChart, barChart, hbars, donut, legend, color } from '../charts.js';
import { openSaleDrawer } from './sales.js';
import { applyPrefs } from './settings.js';

const kpi = (label, value, foot = '', cls = '', ic = '') => `<div class="card kpi ${cls}"><div class="label">${ic ? icon(ic, 'ico') : ''}${label}</div><div class="value">${value}</div>${foot ? `<div class="foot">${foot}</div>` : ''}</div>`;

function widgetShell(id, title, body, sub = '', span = '') {
  return `<div class="card widget ${span}" data-w="${id}">
    <div class="card-head"><div><h2>${title}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
    <div class="widget-tools"><button class="btn sm icon" data-act="wUp" data-id="${id}" title="উপরে">${icon('arrowUp')}</button><button class="btn sm icon" data-act="wDown" data-id="${id}" title="নিচে">${icon('arrowDown')}</button><button class="btn sm icon" data-act="wToggle" data-id="${id}" title="দেখান/লুকান">${icon('eye')}</button></div></div>
    ${body}</div>`;
}

// Order + visibility from prefs.cards: ["trend","-bands",...]
function arrange(widgets) {
  const pref = (S.user.prefs && S.user.prefs.cards) || [];
  const order = pref.map((x) => x.replace(/^-/, ''));
  const hidden = new Set(pref.filter((x) => x.startsWith('-')).map((x) => x.slice(1)));
  const ids = Object.keys(widgets);
  const sorted = [...ids].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));
  return sorted.map((id) => widgets[id].replace('class="card widget', `class="card widget${hidden.has(id) ? ' off' : ''}`)).join('');
}
async function savePrefsFromDom(root) {
  const cards = [...root.querySelectorAll('[data-w]')].map((w) => (w.classList.contains('off') ? '-' : '') + w.dataset.w);
  const prefs = { ...(S.user.prefs || {}), cards };
  S.user.prefs = prefs;
  await put('/api/me/prefs', prefs);
}
const customizeHandlers = {
  customize: (el) => { const root = el.closest('#view') || document; const g = root.querySelector('#wgrid'); g.classList.toggle('customizing'); el.classList.toggle('primary'); if (!g.classList.contains('customizing')) savePrefsFromDom(g); },
  wUp: (el) => { const w = el.closest('[data-w]'); if (w.previousElementSibling) w.parentNode.insertBefore(w, w.previousElementSibling); },
  wDown: (el) => { const w = el.closest('[data-w]'); if (w.nextElementSibling) w.parentNode.insertBefore(w.nextElementSibling, w); },
  wToggle: (el) => el.closest('[data-w]').classList.toggle('off'),
  wReset: async (el) => { S.user.prefs = { ...(S.user.prefs || {}), cards: [] }; await put('/api/me/prefs', S.user.prefs); window.dispatchEvent(new Event('mst:refresh')); },
};

export async function dashboardPage(el) {
  const teamId = isStaff() ? S.team : '';
  const d = await get('/api/dashboard' + qs({ month: S.month, teamId }));
  if (isTeam() || teamId) return teamDashboard(el, d);
  return agencyDashboard(el, d);
}

function trendBlock(d, days) {
  const s = d.stats;
  const labels = Array.from({ length: Math.max(s.daily.length, s.prevDaily.length) }, (_, i) => String(i + 1));
  const today = Number(S.today.slice(8, 10));
  const cur = S.today.slice(0, 7) === S.month ? s.daily.map((v, i) => (i < today ? v : null)) : s.daily;
  return lineChart({ labels, series: [{ name: 'এই মাস', values: cur, color: 'var(--accent)', area: true }, { name: 'গত মাস', values: s.prevDaily, color: 'var(--faint)', dash: true }], every: days > 20 ? 5 : 2 })
    + legend([{ name: monthName(S.month), color: 'var(--accent)' }, { name: 'গত মাস', color: 'var(--faint)' }]);
}

async function teamDashboard(el, d) {
  const s = d.stats;
  const team = teamById(d.teamId || S.user.teamId);
  const tt = s.teamTarget;
  const recent = await get('/api/sales' + qs({ month: S.month, teamId: d.teamId }));
  const svc = Object.entries(s.byService).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const mem = Object.entries(s.byMember).map(([id, value]) => ({ label: id === '_team' ? 'টিম (শেয়ার্ড)' : (d.memberNames || {})[id] || '—', value })).sort((a, b) => b.value - a.value);
  const bandParts = [{ name: 'Excellent', value: s.bands.excellent, color: 'var(--good)' }, { name: 'Good', value: s.bands.good, color: 'var(--info)' }, { name: 'Low', value: s.bands.low, color: 'var(--bad)' }];
  const hist = barChart({ stacked: true, items: d.trend.map((t) => ({ label: monthShort(t.month), parts: [{ name: 'নতুন ক্লায়েন্ট', value: t.newSales, color: 'var(--accent)' }, { name: 'পুরাতন ক্লায়েন্ট', value: t.returningSales, color: 'var(--c2)' }] })) });
  const b = s.budget;
  const widgets = {
    trend: widgetShell('trend', 'সেলস কেমন যাচ্ছে', trendBlock(d, s.daily.length), 'মাসের শুরু থেকে জমা সেলস — এই মাস বনাম গত মাস', 'span2'),
    target: widgetShell('target', 'টার্গেট', tt ? `
      <div class="row between"><b class="num" style="font-size:1.4em">${tk(tt.achieved)}</b><span class="muted">/ ${tk(tt.salesTarget)}</span></div>
      <div style="margin:10px 0">${barHtml(tt.pct)}</div>
      <div class="small muted">${pct(tt.pct)} পূরণ · ভেরিফাইড টাকা ধরে · পূরণ হলে বোনাস ${tk(tt.bonus)}</div>
      ${tt.clientTarget ? `<div class="small muted" style="margin-top:6px">নতুন ক্লায়েন্ট ${tt.newClients} / ${tt.clientTarget}</div>` : ''}
      <div class="small" style="margin-top:8px">${s.pace.elapsed < s.pace.days ? `এই গতিতে মাস শেষে আনুমানিক <b>${tk(s.pace.forecast)}</b>` : ''}</div>
      ${(s.targets || []).filter((t) => t.memberId).map((t) => `<div style="margin-top:12px"><div class="row between small"><span>${esc(t.memberName)}</span><span class="num">${tk(t.achieved)} / ${tk(t.salesTarget)}</span></div>${barHtml(t.pct)}</div>`).join('')}
      ` : '<div class="empty small">এই মাসের টার্গেট এখনো সেট হয়নি</div>'),
    services: widgetShell('services', 'সার্ভিস অনুযায়ী সেলস', hbars(svc)),
    members: team.mode === 'individual' || mem.length > 1 ? widgetShell('members', 'মেম্বার অনুযায়ী সেলস', hbars(mem.map((m, i) => ({ ...m, color: color(i + 1) })))) : '',
    budget: widgetShell('budget', 'মার্কেটিং বাজেট', b.usd ? `
      <div class="row between"><b class="num" style="font-size:1.3em">${usd(b.burned)}</b><span class="muted">/ ${usd(b.usd)}</span></div>
      <div style="margin:10px 0">${barHtml(b.pct, b.pct >= 100 ? 'bad' : b.pct >= 80 ? 'warn' : 'good')}</div>
      <div class="grid g2 small"><div><div class="muted">বাকি</div><b>${usd(b.left)}</b></div><div><div class="muted">প্রতি নতুন ক্লায়েন্টে খরচ</div><b>${s.costPerClient != null ? usd(s.costPerClient) : '—'}</b></div></div>
      <a class="btn sm" style="margin-top:12px" href="#/budget">সাপ্তাহিক বার্ন এন্ট্রি</a>` : '<div class="empty small">এই মাসের বাজেট সেট হয়নি</div>'),
    bands: widgetShell('bands', 'মার্জিন ব্যান্ড', `<div class="row nowrap">${donut(bandParts, { label: 'সেল' })}<div class="stack small grow">
      ${bandParts.map((p) => `<div class="row between"><span class="row"><i class="dot" style="background:${p.color}"></i>${p.name}</span><b>${p.value}</b></div>`).join('')}
      <div class="muted tiny">Low = ${S.settings.bands.low}% এর কম, Excellent = ${S.settings.bands.high}% এর বেশি মার্জিন</div></div></div>`),
    history: widgetShell('history', 'গত ৬ মাস', hist + legend([{ name: 'নতুন ক্লায়েন্ট', color: 'var(--accent)' }, { name: 'পুরাতন ক্লায়েন্ট', color: 'var(--c2)' }]), 'নতুন বনাম পুরাতন ক্লায়েন্টের সেলস', 'span2'),
    renewals: widgetShell('renewals', 'রিনিউয়ের সময় হয়েছে', s.renewals.length ? s.renewals.map((r) => `<div class="list-item"><span class="avatar">${icon('clock')}</span><div class="grow"><b>${esc(r.client)}</b><div class="small muted">শেষ হবে ${dateFmt(r.endDate)}</div></div><button class="btn sm" data-act="openSale" data-id="${r.saleId}">দেখুন</button></div>`).join('') : '<div class="empty small">৩ দিনের মধ্যে কোনো সার্ভিস শেষ হচ্ছে না</div>'),
    recent: widgetShell('recent', 'সাম্প্রতিক সেল', recent.length ? recent.slice(0, 6).map((x) => `<div class="list-item click" data-act="openSale" data-id="${x._id}" style="cursor:pointer"><div class="grow"><b>${esc(x.client.name)}</b> ${x.isNew ? '<span class="chip accent">নতুন</span>' : ''}<div class="small muted">${dateFmt(x.date)} · ${esc(x.items.map((i) => i.name).join(', '))}</div></div><div class="right"><b class="num">${tk(x.total)}</b><div>${x.due > 0 ? `<span class="chip warn">বাকি ${tk(x.due)}</span>` : bandChip(x.band)}</div></div></div>`).join('') + '<a class="btn sm" style="margin-top:10px" href="#/sales">সব সেল দেখুন</a>' : `<div class="empty"><div class="big">🧾</div>এই মাসে এখনো কোনো সেল নেই<br><button class="btn primary" style="margin-top:12px" data-act="newSaleInline">${icon('plus')} প্রথম সেল যোগ করুন</button></div>`, '', 'span2'),
  };
  if (!widgets.members) delete widgets.members;
  const html = `
    <div class="page-head"><div><h1>${esc(team.name || '')}${isCeo() ? '' : ''}</h1><p>${monthName(S.month)} — এক নজরে আপনার টিম</p></div>
      <div class="row"><button class="btn sm" data-act="customize">${icon('layout')} সাজান</button><button class="btn sm ghost" data-act="wReset">রিসেট</button></div></div>
    ${d.teamOfMonth ? `<div class="trophy" style="margin-bottom:16px">${icon('trophy')} এই মাসের সেরা টিম: ${esc(d.teamOfMonth.name)}</div>` : ''}
    <div class="grid g4" style="margin-bottom:16px">
      ${kpi('এই মাসের সেলস', tk(s.net), `${deltaHtml(s.change)} গত মাসের তুলনায়`, 'accent')}
      ${kpi('টার্গেট পূরণ', tt ? pct(tt.pct) : '—', tt ? barHtml(tt.pct) : 'টার্গেট সেট হয়নি')}
      ${kpi('নতুন ক্লায়েন্ট', s.newClients, `${tk(s.newClientSales)} · মোট ${s.clients} জন ক্লায়েন্ট`)}
      ${kpi('বাকি টাকা (ডিউ)', tk(s.due), `সংগ্রহ ${tk(s.collected)} · ভেরিফাইড ${tk(s.verified)}`)}
    </div>
    ${isCeo() ? `<div class="grid g4" style="margin-bottom:16px">${kpi('Raw profit (শুধু CEO)', tk(s.profit), `মার্জিন ${pct(s.margin, 1)}`, '', 'shield')}${kpi('ডলার সেল', usd(s.usd))}${kpi('রিফান্ড', tk(s.refunds.amount), `${s.refunds.count}টা · রেট ${pct(s.refundRate, 1)}`)}${kpi('Return on budget', s.returnOnBudget != null ? s.returnOnBudget + 'x' : '—', 'নতুন ক্লায়েন্টের সেলস ÷ বাজেট খরচ')}</div>` : ''}
    <div class="grid g2" id="wgrid">${arrange(widgets)}</div>`;
  mount(el, html, {
    ...customizeHandlers,
    openSale: (b) => openSaleDrawer(b.dataset.id),
    newSaleInline: async () => { const { openSaleForm } = await import('./sales.js'); openSaleForm({ onSaved: () => window.dispatchEvent(new Event('mst:refresh')) }); },
  });
}

async function agencyDashboard(el, d) {
  const s = d.stats; const ceo = isCeo();
  const teams = (d.teams || []).filter((t) => t.net > 0 || t.kind !== 'ceo');
  const svc = Object.entries(s.byService).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const trendSeries = [{ name: 'সেলস', values: d.trend.map((t) => t.net), color: 'var(--accent)', area: true }];
  if (ceo) trendSeries.push({ name: 'Raw profit', values: d.trend.map((t) => t.profit), color: 'var(--good)' });
  const nvr = barChart({ stacked: true, items: d.trend.map((t) => ({ label: monthShort(t.month), parts: [{ name: 'নতুন ক্লায়েন্ট', value: t.newSales, color: 'var(--accent)' }, { name: 'পুরাতন ক্লায়েন্ট', value: t.returningSales, color: 'var(--c2)' }] })) });
  const checklist = [];
  if (ceo) {
    if (!S.vendors.length) checklist.push(['ভ্যান্ডর ও ডলার কেনার রেট যোগ করুন', '#/vendors']);
    if (!S.services.some((x) => x.pricing === 'fixed' && x.standardCost > 0)) checklist.push(['ডিজাইন/ওয়েব সার্ভিসের স্ট্যান্ডার্ড খরচ বসান', '#/services']);
    if (!(s.targets || []).length) checklist.push([`${monthName(S.month)} মাসের টার্গেট ও বোনাস সেট করুন`, '#/targets']);
    if (!s.budget.usd) checklist.push(['টিমগুলোর মার্কেটিং বাজেট সেট করুন', '#/budget']);
  }
  const widgets = {
    board: widgetShell('board', 'টিম লিডারবোর্ড', `<div class="table-wrap"><table class="t cards"><thead><tr><th>টিম</th><th class="num">সেলস</th><th class="num">পরিবর্তন</th><th class="num">টার্গেট</th><th class="num">নতুন ক্লায়েন্ট</th><th class="num">বাকি</th><th class="num">বাজেট বার্ন</th><th class="num">খরচ/ক্লায়েন্ট</th>${ceo ? '<th class="num">Raw profit</th><th class="num">মার্জিন</th>' : '<th>ব্যান্ড</th>'}</tr></thead><tbody>
      ${teams.sort((a, b) => b.net - a.net).map((t) => `<tr class="click" data-act="pickTeam" data-id="${t.teamId}"><td data-l="টিম"><span class="row nowrap"><i class="dot" style="background:${t.color}"></i><b>${esc(t.name)}</b></span></td>
        <td class="num" data-l="সেলস"><b>${tk(t.net)}</b></td><td class="num" data-l="পরিবর্তন">${deltaHtml(t.change)}</td>
        <td class="num" data-l="টার্গেট">${t.targetPct != null ? pct(t.targetPct) : '—'}</td><td class="num" data-l="নতুন ক্লায়েন্ট">${t.newClients}</td>
        <td class="num" data-l="বাকি">${t.due ? `<span style="color:var(--warn)">${tk(t.due)}</span>` : '—'}</td>
        <td class="num" data-l="বাজেট বার্ন">${t.budget.usd ? `${usd(t.budget.burned)} / ${usd(t.budget.usd)}` : '—'}</td><td class="num" data-l="খরচ/ক্লায়েন্ট">${t.costPerClient != null ? usd(t.costPerClient) : '—'}</td>
        ${ceo ? `<td class="num" data-l="Raw profit"><b style="color:var(--good)">${tk(t.profit)}</b></td><td class="num" data-l="মার্জিন">${pct(t.margin, 1)}</td>` : `<td data-l="ব্যান্ড">${bandChip(t.band)}</td>`}</tr>`).join('')}
      </tbody></table></div><div class="small muted" style="margin-top:8px">কোনো টিমে ক্লিক করলে সেই টিমের ড্যাশবোর্ড খুলবে।</div>`, '', 'span2'),
    trend: widgetShell('trend', '১২ মাসের ট্রেন্ড', lineChart({ labels: d.trend.map((t) => monthShort(t.month)), series: trendSeries }) + legend(trendSeries.map((x) => ({ name: x.name, color: x.color }))), '', 'span2'),
    month: widgetShell('month', 'এই মাসের গতি', trendBlock(d, s.daily.length)),
    nvr: widgetShell('nvr', 'নতুন বনাম পুরাতন ক্লায়েন্ট', nvr + legend([{ name: 'নতুন', color: 'var(--accent)' }, { name: 'পুরাতন', color: 'var(--c2)' }])),
    share: widgetShell('share', 'টিম অনুযায়ী সেলস', hbars(teams.filter((t) => t.net > 0).map((t) => ({ label: t.name, value: t.net, color: t.color })))),
    services: widgetShell('services', 'সার্ভিস অনুযায়ী সেলস', hbars(svc)),
    vendors: ceo ? widgetShell('vendors', 'ভ্যান্ডর থেকে ডলার কেনা', Object.keys(d.vendors || {}).length ? `<table class="t"><thead><tr><th>ভ্যান্ডর</th><th class="num">ডলার</th><th class="num">খরচ</th><th class="num">গড় রেট</th></tr></thead><tbody>${Object.entries(d.vendors).map(([n, v]) => `<tr><td>${esc(n)}</td><td class="num">${usd(v.usd)}</td><td class="num">${tk(v.cost)}</td><td class="num">৳${(v.cost / v.usd).toFixed(2)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty small">এই মাসে কোনো ডলার সেল নেই</div>') : '',
    reports: widgetShell('reports', 'মাসিক রিপোর্ট', d.reportsPending && d.reportsPending.length ? `<div class="small muted">এখনো সাবমিট করেনি:</div><div class="row" style="margin-top:8px">${d.reportsPending.map((n) => `<span class="chip warn">${esc(n)}</span>`).join('')}</div><a class="btn sm" style="margin-top:12px" href="#/reports">রিপোর্টিং রুম</a>` : '<div class="empty small">সব টিম রিপোর্ট সাবমিট করেছে ✓</div>'),
  };
  if (!ceo) delete widgets.vendors;
  const html = `
    <div class="page-head"><div><h1>${ceo ? 'CEO ওভারভিউ' : 'Accounts ওভারভিউ'}</h1><p>${monthName(S.month)} — সব টিম মিলিয়ে</p></div>
      <div class="row"><button class="btn sm" data-act="customize">${icon('layout')} সাজান</button><button class="btn sm ghost" data-act="wReset">রিসেট</button>${ceo ? `<a class="btn sm primary" href="#/print">${icon('print')} মাসিক PDF</a>` : ''}</div></div>
    ${checklist.length ? `<div class="card" style="margin-bottom:16px;border-color:var(--accent)"><h3>শুরু করার আগে ${checklist.length}টা কাজ বাকি</h3><div class="stack" style="margin-top:10px">${checklist.map(([t, l]) => `<a href="${l}" class="row">${icon('checkCircle')} ${esc(t)}</a>`).join('')}</div></div>` : ''}
    ${d.teamOfMonth ? `<div class="trophy" style="margin-bottom:16px">${icon('trophy')} এই মাসের সেরা টিম: ${esc(d.teamOfMonth.name)} — টার্গেটের ${pct(d.teamOfMonth.pct)}</div>` : ''}
    <div class="grid g4" style="margin-bottom:16px">
      ${kpi('মোট সেলস', tk(s.net), `${deltaHtml(s.change)} গত মাসের তুলনায়`, 'accent')}
      ${ceo ? kpi('Raw profit', tk(s.profit), `গড় মার্জিন ${pct(s.margin, 1)} ${bandChip(s.band)}`, '', 'shield') : kpi('সংগ্রহ (ভেরিফাইড)', tk(s.verified), `মোট পাওয়া ${tk(s.collected)}`)}
      ${kpi('নতুন ক্লায়েন্ট', s.newClients, `${tk(s.newClientSales)} এসেছে নতুনদের থেকে`)}
      ${kpi('বাকি টাকা', tk(s.due), `রিফান্ড ${tk(s.refunds.amount)} (${s.refunds.count}টা)`)}
    </div>
    <div class="grid g4" style="margin-bottom:16px">
      ${kpi('মাস শেষের অনুমান', tk(s.pace.forecast), s.pace.elapsed < s.pace.days ? `${s.pace.elapsed}/${s.pace.days} দিনের গতিতে` : 'মাস শেষ')}
      ${kpi('ক্লায়েন্ট ধরে রাখা', s.retention != null ? pct(s.retention) : '—', 'গত মাসের ক্লায়েন্টদের মধ্যে এ মাসেও কিনেছে')}
      ${kpi('মার্কেটিং বাজেট', s.budget.usd ? `${usd(s.budget.burned)}` : '—', s.budget.usd ? `/ ${usd(s.budget.usd)} · প্রতি নতুন ক্লায়েন্ট ${s.costPerClient != null ? usd(s.costPerClient) : '—'}` : 'সেট করা হয়নি')}
      ${kpi('রিফান্ড রেট', pct(s.refundRate, 1), `${s.refunds.pending}টা অপেক্ষমাণ`)}
    </div>
    <div class="grid g2" id="wgrid">${arrange(widgets)}</div>`;
  mount(el, html, {
    ...customizeHandlers,
    pickTeam: (r) => { S.team = r.dataset.id; const tp = document.getElementById('teamPick'); if (tp) tp.value = S.team; window.dispatchEvent(new Event('mst:refresh')); },
  });
}

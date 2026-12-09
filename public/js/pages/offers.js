// অফার — CEO-run challenges: list, detail with countdown, Option A/B, live board, incentives, rules and history.
import { S, get, post, put, del, esc, tk, icon, ibox, rankBadge, mount, modal, confirmBox, toast, errToast, withBusy, isCeo, isStaff, teamById, uploadImage } from '../ui.js';
import { getLive, dropLive, boardHtml, countdownHtml, startCountdowns, dhakaTime, stateOf, lakh, checkCelebrate } from '../offers.js';

const STATE = { live: ['LIVE', 'live'], upcoming: ['আসছে', 'up'], ended: ['শেষ', 'end'], cancelled: ['বাতিল', 'end'] };
const KIND = { daily: 'দৈনিক', weekly: 'সাপ্তাহিক', monthly: 'মাসিক', custom: 'কাস্টম' };
const stateChip = (s) => `<span class="of-state ${STATE[s][1]}"><i></i>${STATE[s][0]}</span>`;
const reloadBoot = () => window.dispatchEvent(new Event('mst:offers'));

export async function offersPage(el, { arg }) {
  if (arg) return offerDetail(el, arg);
  const list = await get('/api/offers');
  list.forEach((o) => { o.state = stateOf(o); });
  const order = { live: 0, upcoming: 1, ended: 2, cancelled: 3 };
  list.sort((a, b) => order[a.state] - order[b.state] || b.startAt.localeCompare(a.startAt));
  mount(el, `
  <div class="page-head"><div><h1>অফার ও চ্যালেঞ্জ</h1><p>চলমান চ্যালেঞ্জ, নিয়ম, লাইভ রেজাল্ট আর আগের সব অফারের হিস্ট্রি</p></div>
    ${isCeo() ? `<button class="btn primary" data-act="new">${icon('plus')} নতুন অফার</button>` : ''}</div>
  ${list.length ? `<div class="of-list">${list.map((o) => `
    <a class="of-card ${o.state}" href="#/offers/${o._id}">
      <div class="of-card-img">${o.poster ? `<img src="${esc(o.poster)}" alt="" loading="lazy">` : ibox('gift')}</div>
      <div class="of-card-b">
        <div class="row between">${stateChip(o.state)}<small class="faint">${KIND[o.kind] || ''}</small></div>
        <h3>${esc(o.title)}</h3>
        <small class="muted">${dhakaTime(o.startAt)} → ${dhakaTime(o.endAt)}</small>
        ${o.state === 'live' || o.state === 'upcoming' ? countdownHtml(o) : `<small class="muted">${o.option ? `Option ${o.option} · ` : ''}রেজাল্ট দেখুন →</small>`}
      </div>
    </a>`).join('')}</div>` : `<div class="card empty"><div class="big">${ibox('gift')}</div>এখনো কোনো অফার নেই${isCeo() ? ' — "নতুন অফার" দিয়ে শুরু করুন' : ''}</div>`}`,
  { new: () => offerForm(null) }, () => startCountdowns());
}

// ---------- detail ----------
async function offerDetail(el, id) {
  const [o, L] = await Promise.all([get('/api/offers/' + id), (dropLive(id), getLive(id))]);
  const st = stateOf(o);
  const R = L.rules;
  const mine = S.user.teamId && (o.teamIds || []).includes(S.user.teamId);
  const canPick = (isCeo() || (mine && !o.option)) && st !== 'ended';
  const tiersTable = (tiers, extra, unit = '৳') => `<table class="of-tbl"><tr><th>সেলস</th><th>বোনাস</th></tr>${tiers.map(([a, b]) => `<tr><td>${unit === '৳' ? tk(a) : a + ' জন'}</td><td><b>${tk(b)}</b></td></tr>`).join('')}${extra ? `<tr class="x"><td colspan="2">${extra}</td></tr>` : ''}</table>`;
  const lastA = R.A.tiers[R.A.tiers.length - 1]; const lastB = R.B.tiers[R.B.tiers.length - 1];
  const optCard = (k, title, tag, body, table) => `<div class="of-opt ${o.option === k ? 'on' : o.option ? 'off' : ''}" data-opt="${k}">
      <div class="of-opt-h"><span class="of-opt-k">${k}</span><div><b>${title}</b><small>${tag}</small></div>${o.option === k ? `<span class="of-opt-ok">${icon('check', 'ico xs')} বাছাই করা</span>` : ''}</div>
      <p>${body}</p>${table}
      ${canPick && o.option !== k ? `<button class="btn ${o.option ? '' : 'primary'} sm" data-act="pick" data-k="${k}">Option ${k} বাছাই করুন</button>` : ''}
    </div>`;
  const people = L.people.filter((p) => p.total > 0 || p.leads || p.fuPending || p.newClients);
  const myLeads = L.leadRows.filter((r) => isStaff() || r.teamId === S.user.teamId);
  const html = `
  <div class="page-head"><div><a href="#/offers" class="muted small">← সব অফার</a><h1>${esc(o.title)}</h1><p>${esc(o.subtitle || '')}</p></div>
    ${isStaff() || o.final ? `<a class="btn ${st === 'ended' ? 'primary' : ''}" href="#/offer-report/${o._id}">${icon('report')} ${o.final ? 'ফাইনাল রিপোর্ট' : 'রিপোর্ট'}</a>` : ''}
    ${isCeo() ? `<div class="row"><button class="btn" data-act="edit">${icon('edit')} এডিট</button>${st === 'live' ? `<button class="btn danger" data-act="end">এখনই শেষ করুন</button>` : ''}<button class="btn ghost icon" data-act="del" title="মুছুন">${icon('trash')}</button></div>` : ''}</div>

  <div class="of-hero ${st}">
    ${o.poster ? `<button class="of-hero-img" data-act="poster"><img src="${esc(o.poster)}" alt=""></button>` : ''}
    <div class="of-hero-b">
      <div class="row" style="gap:8px;flex-wrap:wrap">${stateChip(st)}<span class="chip">${KIND[o.kind] || ''}</span>${o.option ? `<span class="chip of-chip-opt">Option ${o.option} · ${o.option === 'A' ? 'United' : 'Individual'}</span>` : ''}</div>
      ${countdownHtml(o, true)}
      <div class="of-when"><div><small>শুরু</small><b>${dhakaTime(o.startAt)}</b></div><div><small>শেষ</small><b>${dhakaTime(o.endAt)}</b></div></div>
      ${isCeo() ? `<div class="of-sms">${icon('send', 'ico xs')} ${o.welcomeSentAt ? `স্বাগতম SMS গেছে ${dhakaTime(o.welcomeSentAt)}${o.welcomeResult ? ` · ${o.welcomeResult.ok}/${o.welcomeResult.total} জন` : ''}` : o.welcomeSms === false ? 'স্বাগতম SMS বন্ধ' : 'স্বাগতম SMS যাবে সকাল ১০টায়'} <button class="lnk" data-act="welcome">${o.welcomeSentAt ? 'আবার পাঠান' : 'এখনই পাঠান'}</button></div>` : ''}
      <div class="of-teams">${o.teams.map((t) => `<span style="--c:${t.color}">${esc(t.name.replace(/^Team\s+/i, ''))}</span>`).join('')}</div>
    </div>
  </div>

  <section class="of-sec">
    <h2>${st === 'ended' ? `${ibox('barChart', '#0F172A', 'sm')} ফাইনাল রেজাল্ট` : `${ibox('radio', '#DC2626', 'sm')} লাইভ স্কোরবোর্ড`} <small class="muted">${st === 'live' ? 'প্রতি ৩০ সেকেন্ডে আপডেট' : ''}</small></h2>
    <div class="card" id="ofBoard">${boardHtml(o, L)}</div>
  </section>

  <section class="of-sec">
    <h2>${ibox('award', '#D97706', 'sm')} সেলস চ্যালেঞ্জ — Option ${o.option || 'A / B'}</h2>
    ${!o.option ? `<p class="of-warn">${mine || isCeo() ? 'চার টিম আলোচনা করে একটা অপশন বাছাই করুন। <b>একবার বাছাই করলে পরিবর্তন করা যাবে না</b> — সবাই সেটা নিয়েই কাজ করবে।' : 'টিমগুলো এখনো অপশন বাছাই করেনি।'}</p>` : `<p class="muted small">Option ${o.option} বাছাই করেছে: <b>${esc(o.optionBy || '')}</b>${o.optionAt ? ` · ${dhakaTime(o.optionAt)}` : ''}${isCeo() ? ` · <a href="#" data-act="reset">রিসেট</a>` : ''}</p>`}
    <div class="of-opts">
      ${optCard('A', 'United Team Challenge', '4 Teams. 1 Target. Unlimited Rewards.', `চার টিমের <b>মোট সেলস</b>-এর ওপর সম্মিলিত বোনাস। ন্যূনতম টার্গেট ${tk(R.A.tiers[0][0])}।`, tiersTable(R.A.tiers, `${tk(lastA[0])}-এর পর প্রতি পূর্ণ ${tk(R.A.stepEvery)}-এ +${tk(R.A.stepBonus)}`))}
      ${optCard('B', 'Individual Team Challenge', 'Your Team. Your Target. Your Reward.', `প্রত্যেক টিম <b>নিজের সেলস</b> অনুযায়ী বোনাস পাবে। ন্যূনতম টার্গেট ${tk(R.B.tiers[0][0])}।`, tiersTable(R.B.tiers, `${tk(lastB[0])}-এর পর প্রতি পূর্ণ ${tk(R.B.stepEvery)}-এ +${tk(R.B.stepBonus)}`))}
    </div>
  </section>

  <section class="of-sec">
    <h2>${ibox('zap', '#2563EB', 'sm')} বাকি চ্যালেঞ্জ <small class="muted">ব্যক্তিগত ইনসেনটিভ</small></h2>
    <div class="of-chs">
      ${o.challenges.followup ? `<div class="of-ch c2">${ibox('chat', '#2563EB')}<b>ক্লায়েন্ট ফলো-আপ</b><em>প্রতি Valid ফলো-আপ ${tk(R.followup)}</em><small>পুরাতন/নিষ্ক্রিয় ক্লায়েন্টের সাথে অর্থবহ কথা — স্ক্রিনশট লিড রুম → ফলো-আপে জমা দিন</small><a class="btn sm" href="#/leads?tab=fu">ফলো-আপ জমা দিন →</a></div>` : ''}
      ${o.challenges.lead ? `<div class="of-ch c3">${ibox('phone', '#16A34A')}<b>লিড কালেকশন</b><em>${tk(R.lead.basic)} – ${tk(R.lead.link)} প্রতি লিড</em><small>নাম + ফোন + পেজের নাম = ${tk(R.lead.basic)} · সাথে Valid পেজ লিংক = ${tk(R.lead.link)}</small><a class="btn sm" href="#/leads">লিড যোগ করুন →</a></div>` : ''}
      ${o.challenges.newClient ? `<div class="of-ch c4">${ibox('userPlus', '#9333EA')}<b>নতুন ক্লায়েন্ট বোনাস</b><em>${R.newClient.map(([n, b]) => `${n}জন ${tk(b)}`).join(' · ')}</em><small>সম্পূর্ণ নতুন ক্লায়েন্ট, Payment Received হতে হবে · Option A/B-এর অতিরিক্ত</small><a class="btn sm" href="#/sales">সেল যোগ করুন →</a></div>` : ''}
    </div>
  </section>

  <section class="of-sec">
    <h2>${ibox('banknote', '#16A34A', 'sm')} ইনসেনটিভ — কে কত পেলেন</h2>
    <div class="card of-people">${people.length ? `<table class="tbl"><thead><tr><th>নাম</th><th>লিড</th><th>ফলো-আপ</th><th>নতুন ক্লায়েন্ট</th><th class="num">মোট</th></tr></thead><tbody>
      ${people.map((p, i) => `<tr class="${p.teamId === S.user.teamId ? 'me' : ''}"><td><span class="of-pr">${p.total ? rankBadge(i) : ''}</span><b>${esc(p.name)}</b><small class="faint"> · ${esc((teamById(p.teamId).name || '').replace(/^Team\s+/i, ''))}</small></td>
        <td>${p.leads}${p.leadsLink ? `<small class="faint"> (${p.leadsLink} লিংক)</small>` : ''}<br><small class="good-t">${tk(p.leadTk)}</small></td>
        <td>${p.fuValid}${p.fuPending ? `<small class="faint"> +${p.fuPending} বাকি</small>` : ''}<br><small class="good-t">${tk(p.fuTk)}</small></td>
        <td>${p.newClients}<br><small class="good-t">${tk(p.ncTk)}</small></td><td class="num"><b>${tk(p.total)}</b></td></tr>`).join('')}
      </tbody></table><p class="small muted" style="padding:8px 4px 0">লিড/ফলো-আপ যোগ করার সময় "কে এনেছে" বাছাই করলে নামের পাশে হিসাব যায়। "বাকি" = CEO যাচাই বাকি।</p>` : '<div class="empty">এখনো কোনো লিড, ফলো-আপ বা নতুন ক্লায়েন্ট নেই — শুরু করে দিন!</div>'}</div>
  </section>

  ${L.newClients.count ? `<section class="of-sec"><h2>${ibox('userPlus', '#9333EA', 'sm')} নতুন পেইড ক্লায়েন্ট (${L.newClients.count})</h2><div class="card of-nc">${L.newClients.list.map((c) => `<div><b>${esc(c.name)}</b><small>${esc((teamById(c.teamId).name || ''))}${c.memberName ? ' · ' + esc(c.memberName) : ''}</small></div>`).join('')}</div></section>` : ''}

  ${myLeads.length ? `<section class="of-sec"><h2>${ibox('phone', '#16A34A', 'sm')} এই চ্যালেঞ্জের লিড (${myLeads.length}) <small class="muted">${L.leads.valid} গণ্য · ${tk(L.leads.tk)}</small></h2>
    <div class="card of-leads">${myLeads.map((r) => `<div class="of-lr ${r.ok ? '' : 'bad'}"><div class="grow"><b>${esc(r.name || '—')}</b> <small>${esc(r.phone || '')}</small><small class="faint">${esc(r.pageName || '')}${r.memberName ? ' · ' + esc(r.memberName) : ''}${isStaff() ? ' · ' + esc((teamById(r.teamId).name || '')) : ''}</small></div>
      ${r.ok ? `<span class="of-pay">${r.link ? icon('link', 'ico xs') + ' ' : ''}${tk(r.pay)}</span>` : `<span class="of-why">${esc(r.why)}</span>`}
      ${isCeo() ? `<button class="btn sm ghost" data-act="leadToggle" data-id="${r._id}" data-inv="${r.why === 'CEO বাতিল করেছেন' ? '0' : '1'}">${r.why === 'CEO বাতিল করেছেন' ? 'ফেরত' : 'বাতিল'}</button>` : ''}</div>`).join('')}</div></section>` : ''}

  ${o.details ? `<section class="of-sec"><h2>${ibox('rules', '#0891B2', 'sm')} বিস্তারিত নিয়ম</h2><div class="of-details">${renderDetails(o.details)}</div></section>` : ''}`;

  mount(el, html, {
    pick: async (b) => {
      const k = b.dataset.k;
      if (!await confirmBox(`<b>Option ${k}</b> বাছাই করবেন? ${isCeo() ? '' : 'একবার বাছাই করলে চ্যালেঞ্জ চলাকালীন আর পরিবর্তন করা যাবে না — সব টিম এটা নিয়েই কাজ করবে।'}`, `হ্যাঁ, Option ${k}`)) return;
      await post(`/api/offers/${o._id}/option`, { option: k }); toast(`Option ${k} বাছাই হয়েছে`, 'ok'); dropLive(o._id); window.dispatchEvent(new Event('hashchange'));
    },
    reset: async () => { if (!await confirmBox('অপশন রিসেট করবেন? টিমগুলো আবার বাছাই করতে পারবে।')) return; await post(`/api/offers/${o._id}/option`, { option: null }); dropLive(o._id); window.dispatchEvent(new Event('hashchange')); },
    edit: () => offerForm(o),
    welcome: async () => { if (!(await confirmBox('অংশগ্রহণকারী সব টিমের মেম্বারদের ফোনে এখনই স্বাগতম SMS পাঠাবেন?', 'হ্যাঁ, পাঠান'))) return; toast('SMS পাঠানো হচ্ছে…'); const r = await post(`/api/offers/${o._id}/welcome-sms`); toast(`${r.ok}/${r.total} জনের কাছে SMS গেছে${r.total ? '' : ' — মেম্বারদের ফোন নাম্বার দিন (সেটিংস)'}`, r.ok ? 'ok' : 'err', 6000); window.dispatchEvent(new Event('hashchange')); },
    end: async () => { if (!await confirmBox('অফারটা এখনই শেষ করবেন? রেজাল্ট হিস্ট্রিতে থেকে যাবে।')) return; await post(`/api/offers/${o._id}/end`); reloadBoot(); },
    del: async () => { if (!await confirmBox('অফারটা পুরোপুরি মুছে ফেলবেন? এটা ফেরানো যাবে না।', 'হ্যাঁ, মুছুন')) return; await del('/api/offers/' + o._id); location.hash = '#/offers'; reloadBoot(); },
    poster: () => modal({ title: esc(o.title), wide: true, body: `<img src="${esc(o.poster)}" alt="" style="width:100%;border-radius:12px;display:block">` }),
    leadToggle: async (b) => { await post(`/api/offers/${o._id}/lead/${b.dataset.id}`, { invalid: b.dataset.inv === '1' }); dropLive(o._id); window.dispatchEvent(new Event('hashchange')); },
  }, (root) => {
    startCountdowns(); checkCelebrate(o, L);
    if (st === 'ended') return;
    const box = root.querySelector('#ofBoard');
    const t = setInterval(async () => {
      if (!box.isConnected) return clearInterval(t);
      if (document.hidden) return;
      try { dropLive(o._id); const L2 = await getLive(o._id); box.innerHTML = boardHtml(o, L2); checkCelebrate(o, L2); } catch { /* ignore */ }
    }, 30000);
  });
}

// "## title / ### sub / > callout / - bullet / 1. step / **bold**" → colourful cards
export function renderDetails(text) {
  const EMO = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;
  const inline = (s) => esc(String(s).replace(EMO, '').replace(/\s{2,}/g, ' ').trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const ICO = [['সেলস', 'award'], ['ফলো', 'chat'], ['লিড', 'phone'], ['ক্লায়েন্ট', 'userPlus'], ['শর্ত', 'rules'], ['FINAL', 'rocket']];
  const COL = ['#FF5C00', '#2563EB', '#16A34A', '#9333EA', '#0891B2', '#DB2777'];
  const secs = String(text || '').split(/\n(?=## )/);
  return secs.map((sec, i) => {
    const lines = sec.split('\n');
    let title = '';
    if (lines[0].startsWith('## ')) title = lines.shift().slice(3);
    let html = ''; let list = null;
    const flush = () => { if (list) { html += `</${list}>`; list = null; } };
    lines.forEach((ln) => {
      const t = ln.trim();
      if (!t) { flush(); return; }
      if (t.startsWith('### ')) { flush(); html += `<h4>${inline(t.slice(4))}</h4>`; return; }
      if (t.startsWith('> ')) { flush(); html += `<div class="of-call">${inline(t.slice(2))}</div>`; return; }
      if (/^[-*•] /.test(t)) { if (list !== 'ul') { flush(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(t.replace(/^[-*•] /, ''))}</li>`; return; }
      if (/^\d+[.)] /.test(t)) { if (list !== 'ol') { flush(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(t.replace(/^\d+[.)] /, ''))}</li>`; return; }
      flush(); html += `<p>${inline(t)}</p>`;
    });
    flush();
    const ic = (ICO.find(([k]) => title.includes(k)) || [0, 'list'])[1];
    return `<div class="of-dsec c${(i % 6) + 1}">${title ? `<h3>${ibox(ic, COL[i % 6], 'sm')}<span>${inline(title)}</span></h3>` : ''}${html}</div>`;
  }).join('');
}

// ---------- CEO: create / edit ----------
const toLocal = (iso) => (iso ? new Date(Date.parse(iso) + 6 * 36e5).toISOString().slice(0, 16) : '');
const fromLocal = (v) => (v ? new Date(v + ':00+06:00').toISOString() : '');
const tiersTxt = (t) => (t || []).map(([a, b]) => `${a}=${b}`).join(', ');
const parseTiers = (s) => String(s || '').split(/[,\n]/).map((x) => x.split('=').map((y) => Number(String(y).replace(/[^\d.]/g, '')))).filter((x) => x.length === 2 && x[0] > 0);

async function offerForm(o) {
  let tpl = null;
  try { tpl = await get('/api/offers-template'); } catch (e) { return errToast(e); }
  const R = (o && o.rules) || tpl.rules;
  const teamsSel = new Set(o ? o.teamIds : tpl.teams);
  const tomorrow = new Date(Date.now() + 6 * 36e5 + 864e5).toISOString().slice(0, 10);
  let poster = o ? o.poster || '' : '';
  modal({
    title: o ? 'অফার এডিট' : 'নতুন অফার', wide: true,
    body: `<form id="ofF" class="of-form">
      <div class="form-grid">
        <label class="field full">অফারের নাম<input name="title" value="${esc(o ? o.title : '')}" placeholder="যেমন 24 Hours Dhamaka Sales Challenge" required></label>
        <label class="field full">ট্যাগলাইন <span class="hint">ঐচ্ছিক</span><input name="subtitle" value="${esc(o ? o.subtitle || '' : '')}" placeholder="Sell More. Achieve More. Earn More!"></label>
        <label class="field">ধরন<select name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${(o ? o.kind : 'daily') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field">শুরু (বাংলাদেশ সময়)<input name="startAt" type="datetime-local" value="${o ? toLocal(o.startAt) : tomorrow + 'T00:00'}" required></label>
        <label class="field">শেষ (বাংলাদেশ সময়)<input name="endAt" type="datetime-local" value="${o ? toLocal(o.endAt) : ''}" required></label>
      </div>
      <div class="of-f-poster"><div class="of-f-prev" id="ofPrev">${poster ? `<img src="${esc(poster)}">` : icon('image')}</div>
        <div><b>পোস্টার</b><p class="small muted">লগইন করলেই সবার সামনে পপ-আপে এই ছবিটা আসবে</p><label class="btn sm">${icon('plus')} ছবি বাছাই<input type="file" accept="image/*" id="ofPoster" hidden></label> ${poster ? '<button type="button" class="btn sm ghost" data-np>সরান</button>' : ''}</div></div>
      <div><b>অংশগ্রহণকারী টিম</b><div class="of-f-teams">${S.teams.filter((t) => t.active !== false && t.kind !== 'ceo').map((t) => `<label class="chip-check"><input type="checkbox" name="teamIds" value="${t._id}" ${teamsSel.has(t._id) ? 'checked' : ''}><span>${esc(t.name)}</span></label>`).join('')}</div></div>
      <details class="of-f-rules" ${o ? '' : 'open'}><summary>বোনাসের নিয়ম <small class="muted">— "টার্গেট=বোনাস" কমা দিয়ে</small></summary>
        <div class="form-grid">
          <label class="field full">Option A (চার টিম মিলে)<input name="aT" value="${tiersTxt(R.A.tiers)}"></label>
          <label class="field">শেষ ধাপের পর প্রতি (৳)<input name="aE" type="number" value="${R.A.stepEvery}"></label><label class="field">যোগ হবে (৳)<input name="aB" type="number" value="${R.A.stepBonus}"></label>
          <label class="field full">Option B (প্রতি টিম)<input name="bT" value="${tiersTxt(R.B.tiers)}"></label>
          <label class="field">শেষ ধাপের পর প্রতি (৳)<input name="bE" type="number" value="${R.B.stepEvery}"></label><label class="field">যোগ হবে (৳)<input name="bB" type="number" value="${R.B.stepBonus}"></label>
          <label class="field">প্রতি Valid ফলো-আপ (৳)<input name="fu" type="number" value="${R.followup}"></label>
          <label class="field">লিড: নাম+ফোন+পেজ (৳)<input name="lb" type="number" value="${R.lead.basic}"></label>
          <label class="field">লিড: সাথে পেজ লিংক (৳)<input name="ll" type="number" value="${R.lead.link}"></label>
          <label class="field full">নতুন ক্লায়েন্ট (জন=বোনাস)<input name="nc" value="${tiersTxt(R.newClient)}"></label>
        </div></details>
      <label class="tsms"><input type="checkbox" name="welcomeSms" ${!o || o.welcomeSms !== false ? 'checked' : ''}> <span>${icon('send')} অফারের দিন সকাল ১০টায় সব অংশগ্রহণকারীর ফোনে স্বাগতম SMS যাবে</span></label>
      <label class="field full">বিস্তারিত নিয়ম <span class="hint">## শিরোনাম · - পয়েন্ট · 1. নিয়ম · > হাইলাইট</span>
        <textarea name="details" rows="10">${esc(o ? o.details || '' : tpl.details)}</textarea></label>
      <button type="button" class="sf-link" data-tpl>↺ ধামাকা টেমপ্লেটের নিয়ম বসান</button>
    </form>`,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>${o ? 'সেভ করুন' : 'অফার চালু করুন'}</button>`,
    onMount: (m, close) => {
      const f = m.querySelector('#ofF');
      const setEnd = () => {
        const s = f.startAt.value; if (!s) return;
        const d = new Date(s + ':00Z'); const k = f.kind.value;
        if (k === 'daily') d.setUTCDate(d.getUTCDate() + 1); else if (k === 'weekly') d.setUTCDate(d.getUTCDate() + 7); else if (k === 'monthly') d.setUTCMonth(d.getUTCMonth() + 1); else return;
        f.endAt.value = d.toISOString().slice(0, 16);
      };
      if (!o) setEnd();
      f.kind.addEventListener('change', setEnd); f.startAt.addEventListener('change', setEnd);
      m.querySelector('#ofPoster').addEventListener('change', async (e) => {
        const file = e.target.files[0]; if (!file) return;
        try { toast('ছবি আপলোড হচ্ছে…'); poster = await uploadImage(await shrinkImg(file)); m.querySelector('#ofPrev').innerHTML = `<img src="${esc(poster)}">`; } catch (err) { errToast(err); }
      });
      m.addEventListener('click', (e) => {
        if (e.target.closest('[data-np]')) { poster = ''; m.querySelector('#ofPrev').innerHTML = icon('image'); }
        if (e.target.closest('[data-tpl]')) f.details.value = tpl.details;
      });
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try {
          const g = (n) => f[n].value;
          const body = {
            title: g('title'), subtitle: g('subtitle'), kind: g('kind'), startAt: fromLocal(g('startAt')), endAt: fromLocal(g('endAt')), poster,
            teamIds: [...f.querySelectorAll('[name=teamIds]:checked')].map((x) => x.value), details: g('details'), welcomeSms: f.welcomeSms.checked,
            rules: { A: { tiers: parseTiers(g('aT')), stepEvery: +g('aE'), stepBonus: +g('aB') }, B: { tiers: parseTiers(g('bT')), stepEvery: +g('bE'), stepBonus: +g('bB') }, followup: +g('fu'), lead: { basic: +g('lb'), link: +g('ll') }, newClient: parseTiers(g('nc')) },
          };
          const d = o ? await put('/api/offers/' + o._id, body) : await post('/api/offers', body);
          toast(o ? 'সেভ হয়েছে' : 'অফার তৈরি হয়েছে', 'ok'); close();
          dropLive(d._id); reloadBoot(); location.hash = '#/offers/' + d._id;
        } catch (err) { errToast(err); }
      });
    },
  });
}

// big phone photos → ≤1600px JPEG so the upload stays small
async function shrinkImg(file) {
  if (file.size < 900 * 1024) return file;
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.86));
  return new File([blob], 'poster.jpg', { type: 'image/jpeg' });
}

export { lakh };

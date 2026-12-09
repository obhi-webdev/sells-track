// সম্মাননা — monthly awards everyone can see: Employee of the Month, Team of the Month,
// best in each team, service champions, lead / new-client / follow-up champions, and a hall of fame.
import { S, get, put, esc, tk, icon, ibox, rankBadge, mount, modal, toast, errToast, withBusy, isCeo, monthName, initials } from '../ui.js';

const val = (x) => (x.unit === 'tk' ? tk(x.value) : `${x.value}টা`);
const av = (p, size = '') => `<span class="aw-av ${size}" style="--c:${p.color}">${p.photo ? `<img src="${esc(p.photo)}" alt="">` : esc(initials(p.name))}</span>`;
const reward = (A, k) => (A.rewards[k] ? `<span class="aw-reward">${icon('gift', 'ico xs')} পুরস্কার: ${esc(A.rewards[k])}</span>` : '');

function podium(list, kind) {
  if (!list.length) return `<div class="aw-empty">এই মাসে এখনো কোনো ডেটা নেই</div>`;
  const order = [list[1], list[0], list[2]];
  return `<div class="aw-podium">${order.map((p, j) => {
    if (!p) return '<div class="aw-step ghost"></div>';
    const r = j === 1 ? 0 : j === 0 ? 1 : 2;
    return `<div class="aw-step r${r + 1}" style="--c:${p.color}">
      ${r === 0 ? `<span class="aw-crown">${icon('crown')}</span>` : ''}
      ${kind === 'team' ? `<span class="aw-av big" style="--c:${p.color}">${icon('team')}</span>` : av(p, 'big')}
      <b>${esc(p.name)}</b><small>${esc(kind === 'team' ? (p.members || []).join(', ') : p.team)}</small>
      <em>${val(p)}</em>
      <div class="aw-block">${rankBadge(r)}</div>
    </div>`;
  }).join('')}</div>`;
}
const mini = (list) => (list.length ? `<ol class="aw-mini">${list.map((p, i) => `<li>${rankBadge(i)}${av(p)}<div><b>${esc(p.name)}</b><small>${esc(p.team)}</small></div><em>${val(p)}</em></li>`).join('')}</ol>` : '<div class="aw-empty sm">এখনো কেউ নেই</div>');

export async function awardsPage(el) {
  const A = await get('/api/awards?month=' + S.month);
  const html = `
  <div class="aw-hero">
    <div class="aw-hero-ic">${icon('award')}</div>
    <div><small>${monthName(A.month)}</small><h1>সম্মাননা — মাসের সেরা</h1><p>প্রতি মাসের সেরা কর্মী আর সেরা টিম। টাকা পাওয়া গেছে এমন সেলস দিয়ে হিসাব হয়, তাই সবার জন্য একই নিয়ম।</p></div>
    ${isCeo() ? `<button class="btn" data-act="rewards">${icon('gift')} পুরস্কার সেট করুন</button>` : ''}
  </div>

  <div class="aw-grid2">
    <section class="card aw-sec gold"><div class="aw-sh">${ibox('award', '#D97706')}<div><h2>Employee of the Month</h2><small>মাসে সবচেয়ে বেশি সেলস এনেছেন</small></div>${reward(A, 'employee')}</div>${podium(A.employee)}</section>
    <section class="card aw-sec blue"><div class="aw-sh">${ibox('team', '#2563EB')}<div><h2>Team of the Month</h2><small>সবচেয়ে বেশি সেলস করা টিম</small></div>${reward(A, 'team')}</div>${podium(A.team, 'team')}</section>
  </div>

  <section class="aw-block-sec"><div class="aw-sh">${ibox('crown', '#9333EA')}<div><h2>Employee of the Team</h2><small>প্রতিটা টিমের ভেতরে সেরা</small></div>${reward(A, 'teamStar')}</div>
    <div class="aw-cards">${A.teamStar.length ? A.teamStar.map((t) => `<div class="card aw-card" style="--c:${t.color}"><div class="aw-card-h"><b>${esc(t.team)}</b></div>${mini(t.list)}</div>`).join('') : '<div class="aw-empty">এখনো ডেটা নেই</div>'}</div></section>

  <section class="aw-block-sec"><div class="aw-sh">${ibox('tag', '#0891B2')}<div><h2>Service Champion</h2><small>কোন সার্ভিসে কে সবচেয়ে বেশি বিক্রি করেছেন</small></div>${reward(A, 'service')}</div>
    <div class="aw-cards">${A.service.length ? A.service.map((s) => `<div class="card aw-card" style="--c:#0891B2"><div class="aw-card-h"><b>${esc(s.service)}</b><small>${tk(s.total)}</small></div>${mini(s.list)}</div>`).join('') : '<div class="aw-empty">এখনো ডেটা নেই</div>'}</div></section>

  <section class="aw-block-sec"><div class="aw-cards three">
    <div class="card aw-card" style="--c:#16A34A"><div class="aw-sh sm">${ibox('phone', '#16A34A', 'sm')}<div><h3>Lead Champion</h3><small>সবচেয়ে বেশি লিড</small></div></div>${reward(A, 'lead')}${mini(A.lead)}</div>
    <div class="card aw-card" style="--c:#9333EA"><div class="aw-sh sm">${ibox('userPlus', '#9333EA', 'sm')}<div><h3>New Client Hunter</h3><small>সবচেয়ে বেশি নতুন ক্লায়েন্ট</small></div></div>${reward(A, 'newClient')}${mini(A.newClient)}</div>
    <div class="card aw-card" style="--c:#2563EB"><div class="aw-sh sm">${ibox('chat', '#2563EB', 'sm')}<div><h3>Follow-up Star</h3><small>সবচেয়ে বেশি Valid ফলো-আপ</small></div></div>${reward(A, 'followup')}${mini(A.followup)}</div>
  </div></section>

  ${A.history.length ? `<section class="aw-block-sec"><div class="aw-sh">${ibox('trophy', '#D97706')}<div><h2>Hall of Fame</h2><small>আগের মাসগুলোর বিজয়ী</small></div></div>
    <div class="card aw-hof">${A.history.map((h) => `<div class="aw-hof-r"><span class="aw-hof-m">${monthName(h.month)}</span>
      ${h.employee ? `<span class="aw-hof-w">${av(h.employee)}<span><small>Employee of the Month</small><b>${esc(h.employee.name)}</b> <i>${tk(h.employee.value)}</i></span></span>` : ''}
      ${h.team ? `<span class="aw-hof-w"><span class="aw-av" style="--c:${h.team.color}">${icon('team')}</span><span><small>Team of the Month</small><b>${esc(h.team.name)}</b> <i>${tk(h.team.value)}</i></span></span>` : ''}</div>`).join('')}</div></section>` : ''}
  <p class="small muted center" style="margin-top:6px">শেয়ারে করা সেলে মেম্বারদের ভাগ অনুযায়ী, ভাগ না থাকলে টিমের সবার মধ্যে সমানভাবে হিসাব হয়। লিড/ফলো-আপে "কে সংগ্রহ করেছেন" বাছাই করলে নামে যোগ হয়।</p>`;
  mount(el, html, {
    rewards: () => modal({
      title: 'পুরস্কার সেট করুন',
      body: `<p class="small muted">প্রতিটা সম্মাননার পাশে পুরস্কারটা সবাই দেখবে (যেমন "৳১,০০০ বোনাস + সার্টিফিকেট")। খালি রাখলে দেখাবে না।</p>
        <form id="rwF" class="form-grid">${Object.entries(A.cats).map(([k, l]) => `<label class="field full">${esc(l)}<input name="${k}" value="${esc(A.rewards[k] || '')}" placeholder="যেমন ৳১,০০০ বোনাস"></label>`).join('')}</form>`,
      foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>`,
      onMount: (m, close) => { m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => { try { const d = Object.fromEntries(new FormData(m.querySelector('#rwF'))); await put('/api/awards/rewards', d); toast('সেভ হয়েছে', 'ok'); close(); window.dispatchEvent(new Event('mst:refresh')); } catch (err) { errToast(err); } }); },
    }),
  });
}

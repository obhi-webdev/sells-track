// সম্মাননা — monthly awards everyone can see: Employee of the Month, Team of the Month,
// best in each team, service champions, lead / new-client / follow-up champions, and a hall of fame.
import { S, get, put, esc, tk, icon, ibox, rankBadge, mount, modal, toast, errToast, withBusy, isCeo, monthName, initials } from '../ui.js';

const val = (x) => (x.unit === 'tk' ? tk(x.value) : `${x.value}টা`);
const av = (p, size = '') => `<span class="aw-av ${size}" style="--c:${p.color}">${p.photo ? `<img src="${esc(p.photo)}" alt="" data-fb="${esc(initials(p.name))}">` : esc(initials(p.name))}</span>`;
const reward = (A, k) => (A.rewards[k] ? `<span class="aw-reward">${icon('gift', 'ico xs')} পুরস্কার: ${esc(A.rewards[k])}</span>` : '');

function podium(list, kind) {
  if (!list.length) return `<div class="aw-empty">${podium.notStarted ? 'সম্মাননা শুরু হয়েছে ডিসেম্বর ২০২৬ থেকে' : 'এই মাসে এখনো কোনো ডেটা নেই'}</div>`;
  const order = [list[1], list[0], list[2]];
  return `<div class="aw-podium">${order.map((p, j) => {
    if (!p) return '<div class="aw-step ghost"></div>';
    const r = j === 1 ? 0 : j === 0 ? 1 : 2;
    return `<div class="aw-step r${r + 1}" style="--c:${p.color}">
      ${r === 0 ? `<span class="aw-crown">${icon('crown')}</span>` : ''}
      ${kind === 'team' || p.shared ? `<span class="aw-av big" style="--c:${p.color}">${icon('team')}</span>` : av(p, 'big')}
      <b>${esc(p.name)}</b><small>${esc(kind === 'team' ? (p.members || []).join(', ') : p.team)}</small>
      <em>${val(p)}</em>
      <div class="aw-block">${rankBadge(r)}</div>
    </div>`;
  }).join('')}</div>`;
}
const mini = (list) => (list.length ? `<ol class="aw-mini">${list.map((p, i) => `<li>${rankBadge(i)}${av(p)}<div><b>${esc(p.name)}</b><small>${esc(p.team)}</small></div><em>${val(p)}</em></li>`).join('')}</ol>` : '<div class="aw-empty sm">এখনো কেউ নেই</div>');

export async function awardsPage(el) {
  const A = await get('/api/awards?month=' + S.month);
  podium.notStarted = !!A.notStarted;
  const html = `
  <div class="aw-hero">
    <div class="aw-hero-ic">${icon('award')}</div>
    <div><small>${monthName(A.month)}</small><h1>সম্মাননা — মাসের সেরা</h1><p>টাকা পাওয়া গেছে এমন সেলস দিয়ে হিসাব। Team Alpha সবসময় একসাথে একটা টিম হিসেবে গণ্য।</p></div>
    ${isCeo() ? `<button class="btn" data-act="rewards">${icon('gift')} পুরস্কার সেট করুন</button>` : ''}
  </div>

  <div class="aw-grid2">
    <section class="card aw-sec gold"><div class="aw-sh">${ibox('award', '#D97706')}<div><h2>Employee of the Month</h2><small>মাসে সবচেয়ে বেশি সেলস এনেছেন</small></div>${reward(A, 'employee')}</div>${podium(A.employee)}</section>
    <section class="card aw-sec blue"><div class="aw-sh">${ibox('team', '#2563EB')}<div><h2>Team of the Month</h2><small>সবচেয়ে বেশি সেলস করা টিম</small></div>${reward(A, 'team')}</div>${podium(A.team, 'team')}</section>
  </div>

  ${A.history.length ? `<section class="aw-block-sec"><div class="aw-sh">${ibox('trophy', '#D97706')}<div><h2>Hall of Fame</h2><small>আগের মাসগুলোর বিজয়ী</small></div></div>
    <div class="card aw-hof">${A.history.map((h) => `<div class="aw-hof-r"><span class="aw-hof-m">${monthName(h.month)}</span>
      ${h.employee ? `<span class="aw-hof-w">${h.employee.shared ? `<span class="aw-av" style="--c:${h.employee.color}">${icon('team')}</span>` : av(h.employee)}<span><small>Employee of the Month</small><b>${esc(h.employee.name)}</b> <i>${tk(h.employee.value)}</i></span></span>` : ''}
      ${h.team ? `<span class="aw-hof-w"><span class="aw-av" style="--c:${h.team.color}">${icon('team')}</span><span><small>Team of the Month</small><b>${esc(h.team.name)}</b> <i>${tk(h.team.value)}</i></span></span>` : ''}</div>`).join('')}</div></section>` : ''}
  `;
  mount(el, html, {
    rewards: () => modal({
      title: 'পুরস্কার সেট করুন',
      body: `<p class="small muted">প্রতিটা সম্মাননার পাশে পুরস্কারটা সবাই দেখবে (যেমন "৳১,০০০ বোনাস + সার্টিফিকেট")। খালি রাখলে দেখাবে না।</p>
        <form id="rwF" class="form-grid">${Object.entries(A.cats).filter(([k]) => k === 'employee' || k === 'team').map(([k, l]) => `<label class="field full">${esc(l)}<input name="${k}" value="${esc(A.rewards[k] || '')}" placeholder="যেমন ৳১,০০০ বোনাস"></label>`).join('')}</form>`,
      foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>`,
      onMount: (m, close) => { m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => { try { const d = Object.fromEntries(new FormData(m.querySelector('#rwF'))); await put('/api/awards/rewards', d); toast('সেভ হয়েছে', 'ok'); close(); window.dispatchEvent(new Event('mst:refresh')); } catch (err) { errToast(err); } }); },
    }),
  });
}

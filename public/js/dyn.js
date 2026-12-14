// "Dynamic" design (new look) — an opt-in layer on top of the classic app.
// Classic = the old look, untouched. Dynamic = html[data-ui="dynamic"] + css/dynamic.css + the goal cards below.
import { S, put, esc, tk, icon, modal, toast } from './ui.js';

export const uiMode = (prefs = (S.user && S.user.prefs) || {}) => {
  if (prefs.ui === 'dynamic' || prefs.ui === 'classic') return prefs.ui;
  return (S.settings && S.settings.uiDefault) === 'dynamic' ? 'dynamic' : 'classic';
};
export const isDyn = () => document.documentElement.dataset.ui === 'dynamic';

// Save the user's choice and redraw the whole app in that design.
export async function setUi(mode) {
  const prefs = { ...(S.user.prefs || {}), ui: mode };
  document.documentElement.dataset.ui = mode;
  try { const r = await put('/api/me/prefs', prefs); S.user.prefs = r.user.prefs; } catch { S.user.prefs = prefs; }
  window.dispatchEvent(new Event('mst:shell'));
  toast(mode === 'dynamic' ? 'নতুন ডিজাইন চালু — পছন্দ না হলে উপরের বাটনে চাপুন' : 'আগের ডিজাইনে ফিরে গেছেন', 'ok', 4500);
}

// After an update: ask once whether to try the new design (only when the CEO turned the question on).
export function maybeAskUi() {
  if (!S.user || !S.settings || !S.settings.uiAsk) return;
  const p = S.user.prefs || {};
  const key = 'mst.uiAsked.' + S.user._id;
  if (p.ui || localStorage.getItem(key)) return;
  localStorage.setItem(key, '1');
  modal({
    title: 'নতুন ডিজাইন এসেছে',
    body: `<div class="stack"><p>সফটওয়্যারের নতুন চেহারা তৈরি — টার্গেট, টিম আর কোম্পানির অবস্থা আরও পরিষ্কার দেখা যায়।</p>
      <div class="ui-pick">
        <button type="button" class="ui-opt" data-ui="classic"><b>ক্লাসিক</b><span>আগের ডিজাইনেই থাকুন</span></button>
        <button type="button" class="ui-opt hot" data-ui="dynamic"><b>ডাইনামিক</b><span>নতুন ডিজাইন ট্রাই করুন</span></button>
      </div><p class="small muted">যেকোনো সময় উপরের বাটন বা সেটিংস → চেহারা থেকে বদলাতে পারবেন।</p></div>`,
    foot: '<button class="btn" data-close>পরে</button>',
    onMount: (m, close) => m.querySelectorAll('[data-ui]').forEach((b) => b.addEventListener('click', () => { close(); setUi(b.dataset.ui); })),
  });
}

// ---------- goal cards (Dynamic only) ----------
const bn = (n) => String(n); // digits stay as the rest of the app shows them
const pc = (v) => `${bn(Math.round(Math.max(0, v || 0)))}%`;
const ring = (p, color, size = 104, w = 11) => {
  const r = (size - w) / 2; const c = 2 * Math.PI * r; const v = Math.max(0, Math.min(100, p || 0));
  return `<svg class="dg-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".14" stroke-width="${w}"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${((v / 100) * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`;
};
function pace(c) {
  const live = c.elapsed < c.days;
  const expect = live ? Math.round((c.elapsed / c.days) * 100) : 100;
  const daysLeft = Math.max(0, c.days - c.elapsed);
  const perDay = daysLeft > 0 ? Math.max(0, c.left) / daysLeft : 0;
  const forecast = c.elapsed > 0 ? (c.achieved / c.elapsed) * c.days : 0;
  return { live, expect, daysLeft, perDay, forecast };
}

// CEO / Accounts: the company target as a wide card, with each team's share in the bar.
export function dynCompanyHero(c, teams = []) {
  if (!isDyn() || !c || !(c.target > 0)) return '';
  const p = c.pct || 0; const k = pace(c);
  const ahead = p >= k.expect;
  const list = teams.filter((t) => t.net > 0 && t.kind !== 'ceo');
  const sum = list.reduce((a, t) => a + t.net, 0) || 1;
  const segs = list.map((t) => `<i style="width:${((t.net / sum) * Math.min(100, p)).toFixed(2)}%;background:${t.color}" title="${esc(t.name)} ${tk(t.net)}"></i>`).join('');
  return `<section class="card dg-hero">
    <div class="dg-head"><span class="dg-ic">${icon('target')}</span><div class="grow"><h2>কোম্পানির টার্গেট</h2><div class="sub">সব টিমের সেল মিলে · ভেরিফাইড টাকা ধরে</div></div>
      <span class="dg-tag ${p >= 100 ? 'good' : ahead ? 'good' : 'bad'}">${p >= 100 ? 'টার্গেট পূরণ ✓' : ahead ? 'সময়ের চেয়ে এগিয়ে' : 'সময়ের চেয়ে পিছিয়ে'}</span>
      ${k.live ? `<span class="dg-pill">${bn(k.daysLeft)} দিন বাকি</span>` : ''}</div>
    <div class="dg-hero-body">
      <div class="dg-main">
        <div class="dg-big"><b class="num">${tk(c.achieved)}</b><span>/ <span class="num">${tk(c.target)}</span> টার্গেট</span><em class="num">${pc(p)}</em></div>
        <div class="dg-bar"><div class="dg-segs">${segs || `<i style="width:${Math.min(100, p)}%;background:var(--accent)"></i>`}</div>${k.live ? `<span class="dg-mark" style="left:${k.expect}%"><small>আজ পর্যন্ত লাগার কথা ${pc(k.expect)}</small></span>` : ''}</div>
        <div class="dg-legend">${list.map((t) => `<span><i style="background:${t.color}"></i>${esc(t.name)} <b class="num">${tk(t.net)}</b></span>`).join('')}</div>
      </div>
      <div class="dg-stats">
        <div><span>বাকি আছে</span><b class="num">${tk(Math.max(0, c.left))}</b><small>টার্গেট ছুঁতে</small></div>
        <div><span>প্রতিদিন লাগবে</span><b class="num accent">${tk(k.perDay)}</b><small>বাকি ${bn(k.daysLeft)} দিনে</small></div>
        <div><span>এই গতিতে মাস শেষে</span><b class="num ${k.forecast >= c.target ? 'good' : ''}">${tk(k.forecast)}</b><small>টার্গেটের ${pc((k.forecast / c.target) * 100)}</small></div>
        <div><span>পূরণ হয়েছে</span><b class="num">${pc(p)}</b><small>গতি অনুযায়ী ${pc(k.expect)} লাগার কথা</small></div>
      </div>
    </div></section>`;
}

// Team portal: three rings — team target, each member, company target.
export function dynTeamGoals(d, team) {
  if (!isDyn()) return '';
  const s = d.stats || {}; const tt = s.teamTarget; const c = d.company;
  const cards = [];
  if (tt && tt.salesTarget > 0) {
    const left = Math.max(0, tt.salesTarget - tt.achieved);
    const k = c ? pace(c) : { daysLeft: 0 };
    cards.push(`<div class="card dg-goal hot"><div class="dg-gh"><b>টিমের টার্গেট</b><span>${esc(team.name || '')}</span></div>
      <div class="dg-gb">${ring(tt.pct, '#fff')}<div class="dg-rn num">${pc(tt.pct)}</div><div><small>অর্জিত</small><b class="num">${tk(tt.achieved)}</b><small>টার্গেট <span class="num">${tk(tt.salesTarget)}</span></small></div></div>
      <div class="dg-gf"><div><small>বাকি</small><b class="num">${tk(left)}</b></div><div><small>${k.daysLeft ? 'প্রতিদিন লাগবে' : 'বোনাস'}</small><b class="num">${k.daysLeft ? tk(left / k.daysLeft) : tk(tt.bonus || 0)}</b></div></div></div>`);
  }
  const mem = (s.targets || []).filter((t) => t.memberId && t.salesTarget > 0);
  if (mem.length) {
    cards.push(`<div class="card dg-goal"><div class="dg-gh"><b>মেম্বারদের অবস্থা</b><span>নিজের টার্গেট</span></div>
      <div class="dg-mem">${mem.map((t, i) => `<div class="dg-mrow"><div class="dg-mring">${ring(t.pct, i % 2 ? 'var(--text)' : 'var(--accent)', 46, 6)}<span class="num">${pc(t.pct)}</span></div><div class="grow"><b>${esc(t.memberName)}</b><small class="num">${tk(t.achieved)} / ${tk(t.salesTarget)}</small></div><small class="num">বাকি ${tk(Math.max(0, t.salesTarget - t.achieved))}</small></div>`).join('')}</div></div>`);
  }
  if (c && c.target > 0) {
    const k = pace(c);
    cards.push(`<div class="card dg-goal"><div class="dg-gh"><b>কোম্পানির টার্গেট</b><span>সবাই মিলে</span></div>
      <div class="dg-gb">${ring(c.pct, 'var(--accent)')}<div class="dg-rn num">${pc(c.pct)}</div><div><small>অর্জিত</small><b class="num">${tk(c.achieved)}</b><small>টার্গেট <span class="num">${tk(c.target)}</span></small></div></div>
      <div class="dg-gf"><div><small>বাকি</small><b class="num">${tk(Math.max(0, c.left))}</b></div><div><small>প্রতিদিন লাগবে</small><b class="num">${tk(k.perDay)}</b></div></div></div>`);
  }
  if (!cards.length) return '';
  return `<section class="dg-goals n${cards.length}">${cards.join('')}</section>`;
}

// The switch button shown in the top bar.
export const uiSwitchBtn = () => `<button class="btn sm ui-switch hide-m" data-act="uiSwitch" title="ডিজাইন বদলান">${icon('layout')}<span>${isDyn() ? 'আগের ডিজাইন' : 'নতুন ডিজাইন'}</span></button>`;

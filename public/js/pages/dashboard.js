import { dynCompanyHero, dynTeamGoals, isClassic } from '../look.js';
import { moneyInShell, wireMoneyIn } from '../money-in.js';
import { S, get, put, post, qs, modal, toast, errToast, withBusy, formData, esc, tk, usd, pct, icon, mount, isCeo, isStaff, isTeam, teamById, monthName, monthShort, dateFmt, deltaHtml, barHtml, bandChip, statusChip, BAND, IS_PHONE } from '../ui.js';
import { lineChart, barChart, hbars, donut, legend, color, wireCharts } from '../charts.js';
import { openSaleDrawer } from './sales.js';
import { applyPrefs } from './settings.js';

const kpi = (label, value, foot = '', cls = '', ic = '') => `<div class="card kpi ${cls}"><div class="label">${ic ? icon(ic, 'ico') : ''}${label}</div><div class="value">${value}</div>${foot ? `<div class="foot">${foot}</div>` : ''}</div>`;

function widgetShell(id, title, body, sub = '', span = '', extra = '') {
  return `<div class="card widget ${span}" data-w="${id}">
    <div class="card-head"><div><h2>${title}</h2>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
    ${extra ? `<div class="row nowrap widget-extra">${extra}</div>` : ''}
    <div class="widget-tools"><span class="w-grip" title="ধরে টেনে সরান">${icon('grip')}</span><button class="btn sm icon" data-act="wUp" data-id="${id}" title="উপরে">${icon('arrowUp')}</button><button class="btn sm icon" data-act="wDown" data-id="${id}" title="নিচে">${icon('arrowDown')}</button><button class="btn sm icon" data-act="wToggle" data-id="${id}" title="দেখান/লুকান">${icon('eye')}</button></div></div>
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
  customize: (el) => {
    const root = el.closest('#view') || document; const g = root.querySelector('#wgrid');
    const on = g.classList.toggle('customizing'); el.classList.toggle('primary', on);
    el.lastChild.textContent = on ? ' সাজানো শেষ' : ' সাজান';
    g.querySelectorAll('[data-w]').forEach((w) => { w.draggable = on; });
    if (on) dragSort(g); else savePrefsFromDom(g);
    requestAnimationFrame(() => masonry(g));
  },
  wUp: (el) => { const w = el.closest('[data-w]'); if (w.previousElementSibling) w.parentNode.insertBefore(w, w.previousElementSibling); },
  wDown: (el) => { const w = el.closest('[data-w]'); if (w.nextElementSibling) w.parentNode.insertBefore(w.nextElementSibling, w); },
  wToggle: (el) => { el.closest('[data-w]').classList.toggle('off'); masonry(el.closest('#wgrid')); },
  wReset: async (el) => { S.user.prefs = { ...(S.user.prefs || {}), cards: [] }; await put('/api/me/prefs', S.user.prefs); window.dispatchEvent(new Event('mst:refresh')); },
};

// Drag a widget card to a new place while "সাজান" is on (desktop). Phones use the ↑ ↓ buttons.
function dragSort(g) {
  if (g._drag) return; g._drag = true;
  let src = null;
  g.addEventListener('dragstart', (e) => { const w = e.target.closest('[data-w]'); if (!w || !g.classList.contains('customizing')) return; src = w; w.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', w.dataset.w); } catch { /* old browsers */ } });
  g.addEventListener('dragend', () => { if (src) src.classList.remove('dragging'); src = null; g.querySelectorAll('.drop-to').forEach((x) => x.classList.remove('drop-to')); });
  g.addEventListener('dragover', (e) => {
    if (!src) return; e.preventDefault();
    const over = e.target.closest('[data-w]'); if (!over || over === src) return;
    const r = over.getBoundingClientRect();
    const after = (e.clientY - r.top) > r.height / 2 || (e.clientX - r.left) > r.width * 0.66;
    over.parentNode.insertBefore(src, after ? over.nextSibling : over);
  });
  g.addEventListener('drop', (e) => { if (src) e.preventDefault(); });
}

// Money that office visitors shouldn't see: hidden until the CEO taps the eye.
const secret = (v) => (S.showMoney ? tk(v) : '<span class="masked" title="দেখতে চোখে চাপুন">৳ ••••••</span>');
const eyeBtn = () => `<button class="btn sm icon eye-btn ${S.showMoney ? 'on' : ''}" data-act="money" title="${S.showMoney ? 'লুকান' : 'দেখুন'}">${icon(S.showMoney ? 'eye' : 'eyeOff')}</button>`;
// The eye needs the CEO's password: the server only sends profit numbers with a 30-minute unlock key.
const moneyOpen = () => IS_PHONE() || !!sessionStorage.getItem('mst.profitKey') && Number(sessionStorage.getItem('mst.profitUntil')) > Date.now();
const lockMoney = () => { sessionStorage.removeItem('mst.profitKey'); sessionStorage.removeItem('mst.profitUntil'); };
const moneyHandler = {
  money: () => {
    if (moneyOpen()) { lockMoney(); S.showMoney = false; return window.dispatchEvent(new Event('mst:refresh')); }
    modal({
      title: 'প্রফিট দেখতে পাসওয়ার্ড দিন',
      body: '<form id="pfk" class="stack"><p class="small muted">আপনার সফটওয়্যার লগইনের পাসওয়ার্ড। ৩০ মিনিট পর বা চোখে আবার চাপলে লুকিয়ে যাবে।</p><input type="password" name="password" autocomplete="current-password" required></form>',
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>দেখুন</button>',
      onMount: (root, close) => {
        const f = root.querySelector('#pfk'); setTimeout(() => f.password.focus(), 50);
        const go = (ev) => { if (ev) ev.preventDefault(); withBusy(root.querySelector('[data-ok]'), async () => {
          try { const r = await post('/api/profit/unlock', { password: f.password.value }); sessionStorage.setItem('mst.profitKey', r.key); sessionStorage.setItem('mst.profitUntil', String(r.until)); S.showMoney = true; close(); window.dispatchEvent(new Event('mst:refresh')); } catch (err) { errToast(err); f.password.value = ''; f.password.focus(); }
        }); };
        f.onsubmit = go; root.querySelector('[data-ok]').onclick = go;
      },
    });
  },
};

// ---------- Company target (everyone sees; CEO sets) ----------
const lakh = (v) => { v = Number(v) || 0; if (v >= 1e7) return `৳${+(v / 1e7).toFixed(2)} কোটি`; if (v >= 1e5) return `৳${+(v / 1e5).toFixed(1)} লাখ`; return tk(v); };
// Company target — a big ring inside the income box (right side), for everyone to see.
function companyBar(c) {
  if (!c || !(c.target > 0)) return isCeo() ? `<button type="button" class="ctbig empty" data-act="companyTarget">${icon('target')}<span>কোম্পানির টার্গেট দিন</span></button>` : '';
  const p = Math.max(0, c.pct || 0);
  const live = c.elapsed < c.days;
  const expect = live ? Math.round((c.elapsed / c.days) * 100) : 100;
  const gap = Math.round(p - expect);
  const daysLeft = Math.max(0, c.days - c.elapsed);
  const perDay = daysLeft > 0 ? c.left / daysLeft : 0;
  const R = 46; const C = 2 * Math.PI * R;
  const ang = (Math.min(100, expect) / 100) * 2 * Math.PI; // pace tick on the ring
  const tx = 55 + R * Math.cos(ang); const ty = 55 + R * Math.sin(ang);
  const st = p >= 100 ? ['done', 'টার্গেট পূরণ ✓'] : !live ? ['behind', 'মাস শেষ'] : gap >= 0 ? ['ahead', `▲ গতির চেয়ে ${gap}% এগিয়ে`] : ['behind', `▼ গতির চেয়ে ${-gap}% পিছিয়ে`];
  const tip = `টার্গেট ${tk(c.target)} · অর্জন ${tk(c.achieved)} · বাকি ${tk(c.left)}${live ? ` · আজ পর্যন্ত হওয়ার কথা ${expect}%` : ''} · ভেরিফাইড টাকা ধরে`;
  return `<div class="ctbig" data-ct title="${esc(tip)}" ${isCeo() ? 'data-act="companyTarget"' : ''}>
    <div class="ctb-ring"><svg viewBox="0 0 110 110"><circle cx="55" cy="55" r="${R}" class="ct-track"/><circle cx="55" cy="55" r="${R}" class="ct-fill" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}" data-off="${(C * (1 - Math.min(100, p) / 100)).toFixed(1)}"/>${live ? `<circle cx="${tx.toFixed(1)}" cy="${ty.toFixed(1)}" r="3.5" class="ct-pace"/>` : ''}</svg>
      <div class="ctb-in"><b class="num" data-count="${p}">0%</b><small>পূরণ</small></div></div>
    <div class="ctb-txt"><span class="ctb-label">${icon('target', 'ico')} কোম্পানির টার্গেট</span>
      <b class="num">${lakh(c.achieved)}</b><span class="ctb-of">/ ${lakh(c.target)}</span>
      <span class="ctb-chip ${st[0]}">${st[1]}</span>
      <small>${live && c.left > 0 ? `বাকি ${lakh(c.left)} · দিনে ${lakh(perDay)} দরকার` : `বাকি ${lakh(c.left)}`}</small></div>
  </div>`;
}
// Ring + bar fill and the % counting up, once the dashboard is on screen.
function animateCompany(root) {
  const box = root.querySelector('[data-ct]'); if (!box) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    box.classList.add('go');
    const f = box.querySelector('.ct-fill'); if (f) f.style.strokeDashoffset = f.dataset.off;
    const n = box.querySelector('[data-count]'); const end = Number(n.dataset.count) || 0; const t0 = performance.now();
    const step = (t) => { const k = Math.min(1, (t - t0) / 900); const e = 1 - Math.pow(1 - k, 3); n.textContent = `${Math.round(end * e)}%`; if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }));
}
function companyTargetModal(c) {
  modal({
    title: `কোম্পানির টার্গেট — ${monthName(S.month)}`,
    body: `<form id="ctf" class="stack"><label class="field">এই মাসে সব টিম মিলিয়ে টার্গেট (৳)<input name="target" type="number" min="0" step="1000" value="${c && c.custom ? c.target : ''}" placeholder="যেমন 6000000 (৬০ লাখ)"></label>
      <p class="small muted">খালি বা ০ রাখলে টিমগুলোর টার্গেটের যোগফল ধরা হবে${c && c.teamSum ? ` (এখন ${tk(c.teamSum)})` : ''}। সবাই ড্যাশবোর্ডের উপরে কত % হলো আর কত বাকি দেখতে পাবে।</p></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (m, close) => { m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
      try { await put('/api/company-target', { month: S.month, target: m.querySelector('[name=target]').value }); toast('টার্গেট সেভ হয়েছে', 'ok'); close(); window.dispatchEvent(new Event('mst:refresh')); } catch (err) { errToast(err); }
    }); },
  });
}

// ---------- Income for a period (today / yesterday / last N days / custom) ----------
const RANGES = [['today', 'আজ'], ['yesterday', 'গতকাল'], ['5d', 'শেষ ৫ দিন'], ['7d', 'শেষ ৭ দিন'], ['30d', 'শেষ ৩০ দিন'], ['month', 'এই মাস'], ['custom', 'নিজে বাছাই']];
const RANGE_TITLE = { today: 'আজকের ইনকাম', yesterday: 'গতকালের ইনকাম', '5d': 'শেষ ৫ দিনের ইনকাম', '7d': 'শেষ ৭ দিনের ইনকাম', '30d': 'শেষ ৩০ দিনের ইনকাম', month: 'এই মাসের ইনকাম', custom: 'বাছাই করা সময়ের ইনকাম' };
const periodShell = (company) => `<section class="period" id="period">
  <div class="period-head"><div class="period-tabs" role="tablist">${RANGES.map(([v, l]) => `<button type="button" data-range="${v}">${l}</button>`).join('')}</div>
  <div class="period-custom hide"><input type="date" id="pFrom"><span>→</span><input type="date" id="pTo"><button type="button" class="btn sm" id="pGo">দেখুন</button></div></div>
  <div id="periodBody" class="period-body"><div class="period-skel"></div></div></section>`;
async function loadPeriod(root, teamId, company) {
  const box = root.querySelector('#period'); if (!box) return;
  let range = localStorage.getItem('mst.range') || 'today';
  const body = box.querySelector('#periodBody');
  const draw = async () => {
    box.querySelectorAll('[data-range]').forEach((b) => b.classList.toggle('on', b.dataset.range === range));
    box.querySelector('.period-custom').classList.toggle('hide', range !== 'custom');
    body.classList.add('loading');
    try {
      const q = { range, teamId };
      if (range === 'custom') { q.from = box.querySelector('#pFrom').value || S.today; q.to = box.querySelector('#pTo').value || S.today; }
      const p = await get('/api/period' + qs(q));
      const span = p.from === p.to ? dateFmt(p.from) : `${dateFmt(p.from)} – ${dateFmt(p.to)}`;
      const spark = p.days > 1 ? barChart({ height: 120, items: p.daily.map((x) => ({ label: x.date.slice(8), value: x.sales, color: 'rgba(255,255,255,.85)' })) }) : '';
      body.innerHTML = `
        <div class="period-main"><div class="period-label">${RANGE_TITLE[range]} <span>${span}</span></div>
          <div class="period-value num">${tk(p.sales)}</div>
          <div class="period-sub">${p.count}টা সেল · ${p.newClients} জন নতুন ক্লায়েন্ট${p.usd ? ` · ${usd(p.usd)} ডলার` : ''}</div></div>
        <div class="period-stats">
          <div><span>ইনভয়েস হয়েছে</span><b class="num">${tk(p.invoiced != null ? p.invoiced : p.sales)}</b></div>
          <div><span>ভেরিফাইড</span><b class="num">${tk(p.verified)}</b></div>
          <div><span>বাকি</span><b class="num">${tk(p.due)}</b></div>
          ${'profit' in p ? `<div><span>প্রফিট</span><b class="num">${secret(p.profit)}</b></div>` : ''}
        </div>
        <div class="period-ct">${companyBar(company)}</div>
        ${spark ? `<div class="period-spark">${spark}</div>` : ''}
        ${p.byTeam && p.byTeam.length ? `<div class="period-teams">${p.byTeam.map((t) => `<span><i class="dot" style="background:${t.color}"></i>${esc(t.name)} <b class="num">${tk(t.sales)}</b></span>`).join('')}</div>` : ''}`;
      body.classList.toggle('no-spark', !spark); body.classList.toggle('has-ct', !!body.querySelector('.ctbig'));
      animateCompany(body);
      const { wireCharts } = await import('../charts.js'); wireCharts(body);
    } catch (e) { body.innerHTML = `<div class="period-main">${esc(e.message)}</div>`; }
    body.classList.remove('loading');
  };
  box.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => { range = b.dataset.range; localStorage.setItem('mst.range', range); if (range !== 'custom') draw(); else { box.querySelector('.period-custom').classList.remove('hide'); box.querySelectorAll('[data-range]').forEach((x) => x.classList.toggle('on', x === b)); } }));
  box.querySelector('#pFrom').value = S.today.slice(0, 8) + '01'; box.querySelector('#pTo').value = S.today;
  box.querySelector('#pGo').addEventListener('click', draw);
  draw();
}

// ---------- CEO profit steps (hidden behind the eye) — the original tier card, movable up/down ----------
function profitSection(s) {
  if (!isCeo() || !('grossProfit' in s)) return '';
  const tile = (cls, label, val, foot) => `<div class="tier ${cls}"><span>${esc(label)}</span><b class="num">${val}</b><small>${foot}</small></div>`;
  const steps = s.steps || [];
  const tiles = [
    tile('', 'মোট সেলস', tk(s.net), `${s.salesCount}টা সেল`),
    tile('t-gross', 'Gross profit', secret(s.grossProfit), S.showMoney ? `মার্জিন ${pct(s.margin, 1)} · সেল − সরাসরি খরচ` : 'সেল − সরাসরি খরচ'),
    ...steps.map((x) => (x.kind === 'total'
      ? tile('t-net', x.label, secret(x.amount), S.showMoney && s.net > 0 ? `নেট মার্জিন ${pct((x.amount / s.net) * 100, 1)}` : 'এই ধাপ পর্যন্ত যা থাকে')
      : tile('t-opex', x.label, secret(x.amount), x.mode === 'pct' ? `${x.value}% · বাকি থেকে` : 'বাদ যায়'))),
  ];
  if (!steps.length || steps[steps.length - 1].kind !== 'total') tiles.push(tile('t-founder', 'শেষে থাকে', secret(s.finalProfit), 'সব ধাপের পরে'));
  else tiles[tiles.length - 1] = tiles[tiles.length - 1].replace('class="tier t-net"', 'class="tier t-founder"');
  return `<section class="tiers card" data-sec="profit">
    <div class="card-head"><div><h2>${icon('shield', 'ico')} প্রফিট হিসাব — শুধু CEO</h2><div class="sub">সেলস থেকে ধাপে ধাপে আপনার হাতে কত থাকে</div></div>
      <div class="row nowrap widget-extra">${eyeBtn()}<button class="btn sm icon" data-act="secUp" title="উপরে নিন">${icon('arrowUp')}</button><button class="btn sm icon" data-act="secDown" title="নিচে নিন">${icon('arrowDown')}</button><button class="btn sm" data-act="profitSetup">${icon('gear')} সেটআপ</button></div></div>
    <div class="tier-row" style="--n:${tiles.length}">${tiles.join('')}</div></section>`;
}
// Page sections in the saved order (only the profit card moves; others keep their order).
function sections(list) {
  const keep = list.filter((x) => x.html);
  let at = Number(localStorage.getItem('mst.profitAt'));
  const prof = keep.find((x) => x.id === 'profit');
  if (!prof) return keep.map((x) => x.html).join('');
  const rest = keep.filter((x) => x.id !== 'profit');
  if (!Number.isFinite(at) || localStorage.getItem('mst.profitAt') == null) at = rest.findIndex((x) => x.id === 'kpi1') + 1;
  at = Math.max(0, Math.min(rest.length, at));
  rest.splice(at, 0, prof);
  return rest.map((x) => `<div class="dsec" data-dsec="${x.id}">${x.html}</div>`).join('');
}
const secHandlers = {
  secUp: (b) => moveSec(b, -1), secDown: (b) => moveSec(b, 1),
};
function moveSec(b, dir) {
  const me = b.closest('.dsec'); const sib = dir < 0 ? me.previousElementSibling : me.nextElementSibling;
  if (!sib || !sib.classList.contains('dsec')) return;
  if (dir < 0) me.parentNode.insertBefore(me, sib); else me.parentNode.insertBefore(sib, me);
  const all = [...me.parentNode.querySelectorAll(':scope > .dsec')];
  localStorage.setItem('mst.profitAt', String(all.indexOf(me)));
  me.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  requestAnimationFrame(() => masonry(me.parentNode.querySelector('#wgrid')));
}

// Fill the empty holes in the 2-column widget grid (cards of different heights pack like bricks).
function masonry(g) {
  if (!g) return;
  const one = getComputedStyle(g).gridTemplateColumns.split(' ').length < 2;
  g.classList.toggle('masonry', !one);
  g.querySelectorAll(':scope > [data-w]').forEach((w) => {
    w.style.gridRowEnd = '';
    if (one || w.classList.contains('off')) return;
    w.style.gridRowEnd = `span ${Math.ceil((w.getBoundingClientRect().height + 16) / 8)}`;
  });
}
function wireMasonry(root) {
  const g = root.querySelector('#wgrid'); if (!g) return;
  const run = () => masonry(g);
  requestAnimationFrame(run); setTimeout(run, 400);
  if (window.ResizeObserver) { const ro = new ResizeObserver(() => { if (!g.isConnected) return ro.disconnect(); run(); }); g.querySelectorAll("[data-w]").forEach((w) => ro.observe(w)); }
}

async function openProfitSetup() {
  const cur = await get('/api/profit-setup' + qs({ month: S.month }));
  let steps = cur.steps.map((x) => ({ ...x }));
  const rowHtml = (x, i) => `<div class="pstep" draggable="true" data-i="${i}">
    <span class="ps-grip" title="ধরে টেনে আগে-পিছে নিন">⋮⋮</span>
    <input class="ps-label" data-k="label" value="${esc(x.label)}" placeholder="নাম, যেমন অফিস সেভিংস">
    <select data-k="kind"><option value="deduct" ${x.kind === 'deduct' ? 'selected' : ''}>বাদ যাবে (−)</option><option value="total" ${x.kind === 'total' ? 'selected' : ''}>এখানে মোট দেখাবে (=)</option></select>
    <span class="ps-val ${x.kind === 'total' ? 'hide' : ''}"><select data-k="mode"><option value="amount" ${x.mode === 'amount' ? 'selected' : ''}>৳ টাকা</option><option value="pct" ${x.mode === 'pct' ? 'selected' : ''}>% বাকির</option></select><input type="number" min="0" data-k="value" value="${x.value || ''}" placeholder="${x.mode === 'pct' ? '%' : '৳'}"></span>
    <span class="ps-mv"><button type="button" class="btn sm icon" data-mv="-1" title="উপরে">${icon('arrowUp')}</button><button type="button" class="btn sm icon" data-mv="1" title="নিচে">${icon('arrowDown')}</button><button type="button" class="btn sm icon danger" data-del title="মুছুন">${icon('trash')}</button></span></div>`;
  modal({
    title: `প্রফিটের ধাপ — ${monthName(S.month)}`, wide: true,
    body: `<div class="stack">
      <p class="small muted">Gross profit (সেল − সরাসরি খরচ) থেকে শুরু করে ধাপে ধাপে কত বাদ যায়, আর কোথায় কত থাকে। যেমন: অপারেটিং খরচ → অফিস সেভিংস → <b>Net profit</b> → CEO-র ভাগ। "% বাকির" মানে ঐ ধাপে যত টাকা বাকি আছে তার %।</p>
      <div class="pstep-start"><b>শুরু:</b> Gross profit</div>
      <div id="psList" class="pstep-list"></div>
      <div class="row"><button type="button" class="btn sm" data-add="deduct">${icon('plus')} খরচ / ভাগ যোগ</button><button type="button" class="btn sm" data-add="total">${icon('plus')} মোট (=) যোগ</button></div>
      <label class="row small"><input type="checkbox" id="psDefault" checked> পরের মাসগুলোতেও এই ধাপগুলো থাকবে</label></div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (m, close) => {
      const list = m.querySelector('#psList');
      const draw = () => { list.innerHTML = steps.map(rowHtml).join('') || '<div class="empty small">কোনো ধাপ নেই — নিচ থেকে যোগ করুন</div>'; };
      const idx = (el) => Number(el.closest('.pstep').dataset.i);
      list.addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; const x = steps[idx(e.target)]; x[k] = k === 'value' ? Number(e.target.value) || 0 : e.target.value; });
      list.addEventListener('change', (e) => { if (e.target.dataset.k === 'kind' || e.target.dataset.k === 'mode') draw(); });
      list.addEventListener('click', (e) => {
        const mv = e.target.closest('[data-mv]'); const del = e.target.closest('[data-del]');
        if (mv) { const i = idx(mv); const j = i + Number(mv.dataset.mv); if (j >= 0 && j < steps.length) { [steps[i], steps[j]] = [steps[j], steps[i]]; draw(); } }
        if (del) { steps.splice(idx(del), 1); draw(); }
      });
      let from = null;
      list.addEventListener('dragstart', (e) => { const r = e.target.closest('.pstep'); if (!r) return; from = Number(r.dataset.i); r.classList.add('dragging'); try { e.dataTransfer.setData('text/plain', String(from)); } catch { /* ignore */ } });
      list.addEventListener('dragover', (e) => { if (from != null) e.preventDefault(); });
      list.addEventListener('drop', (e) => { e.preventDefault(); const r = e.target.closest('.pstep'); if (from == null || !r) return; const to = Number(r.dataset.i); const [x] = steps.splice(from, 1); steps.splice(to, 0, x); from = null; draw(); });
      list.addEventListener('dragend', () => { from = null; list.querySelectorAll('.dragging').forEach((x) => x.classList.remove('dragging')); });
      m.addEventListener('click', (e) => { const a = e.target.closest('[data-add]'); if (!a) return; steps.push(a.dataset.add === 'total' ? { label: 'Net profit', kind: 'total', mode: 'amount', value: 0 } : { label: '', kind: 'deduct', mode: 'pct', value: 0 }); draw(); const ins = list.querySelectorAll('.ps-label'); if (ins.length) ins[ins.length - 1].focus(); });
      draw();
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try { await put('/api/profit-setup', { month: S.month, steps, makeDefault: m.querySelector('#psDefault').checked }); toast('প্রফিটের ধাপ সেভ হয়েছে', 'ok'); close(); window.dispatchEvent(new Event('mst:refresh')); } catch (err) { errToast(err); }
      });
    },
  });
}

export async function dashboardPage(el) {
  const teamId = isStaff() ? S.team : '';
  if (!moneyOpen()) lockMoney();
  const d = await get('/api/dashboard' + qs({ month: S.month, teamId }));
  S.showMoney = isCeo() && moneyOpen() && !d.profitLocked; // numbers are on screen only when the server sent them
  if (isTeam() || teamId) return teamDashboard(el, d);
  return agencyDashboard(el, d);
}

const wantBars = () => document.documentElement.dataset.chart === 'bars'; // Settings → Appearance → chart style

// Sales trend: by day (last 30 days), by week (last 12 weeks) or by month (12 months). Day is the default —
// with only a few months of data the monthly view is mostly empty.
const TR_KEY = 'mst.trendBy';
const trendBy = () => { try { return localStorage.getItem(TR_KEY) || 'day'; } catch { return 'day'; } };
const trendSeg = () => `<div class="seg sm" data-trseg>${[['day', 'দিন'], ['week', 'সপ্তাহ'], ['month', 'মাস']].map(([v, l]) => `<button type="button" data-v="${v}" class="${trendBy() === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
function monthTrend(d, series) {
  return (wantBars() ? barChart({ items: d.trend.map((t) => ({ label: monthShort(t.month), value: t.net, color: 'var(--accent)' })) }) : lineChart({ labels: d.trend.map((t) => monthShort(t.month)), series }))
    + legend([{ name: '১২ মাস — মাসিক সেলস', color: 'var(--accent)' }]);
}
const MSB = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলা', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
const shortDate = (iso) => `${Number(iso.slice(8, 10))} ${MSB[Number(iso.slice(5, 7)) - 1]}`;
async function drawTrend(root, d, series) {
  const box = root.querySelector('[data-trbody]'); if (!box) return;
  const by = trendBy();
  root.querySelectorAll('[data-trseg] button').forEach((b) => b.classList.toggle('on', b.dataset.v === by));
  if (by === 'month') { box.innerHTML = monthTrend(d, series); wireCharts(box); return; }
  box.style.opacity = '.5';
  try {
    const q = new URLSearchParams({ by, month: S.month }); if (S.team) q.set('teamId', S.team);
    const r = await get('/api/trend?' + q);
    const labels = r.list.map((x) => (by === 'week' ? `${shortDate(x.from)}–${shortDate(x.to)}` : shortDate(x.from)));
    const vals = r.list.map((x) => x.net);
    const total = vals.reduce((a, v) => a + v, 0);
    const chart = wantBars() || by === 'week'
      ? barChart({ items: r.list.map((x) => ({ label: by === 'week' ? shortDate(x.from) : String(Number(x.from.slice(8, 10))), value: x.net, color: 'var(--accent)' })) })
      : lineChart({ labels, series: [{ name: 'সেলস', values: vals, color: 'var(--accent)', area: true }], every: 5 });
    box.innerHTML = chart + legend([{ name: `${by === 'week' ? 'শেষ ১২ সপ্তাহ — সাপ্তাহিক' : 'শেষ ৩০ দিন — প্রতিদিনের'} সেলস · মোট ${tk(total)}`, color: 'var(--accent)' }]);
  } catch (e) { box.innerHTML = monthTrend(d, series); }
  wireCharts(box);
  box.style.opacity = '';
}
function wireTrend(root, d, series) {
  root.querySelectorAll('[data-trseg] button').forEach((b) => b.addEventListener('click', () => { try { localStorage.setItem(TR_KEY, b.dataset.v); } catch {} drawTrend(root, d, series); }));
  drawTrend(root, d, series);
}
function trendBlock(d, days) {
  const s = d.stats;
  if (wantBars()) { // day-by-day sales as bars (the line shows the running total)
    const today = Number(S.today.slice(8, 10)); const live = S.today.slice(0, 7) === S.month;
    const items = s.daily.map((v, i) => ({ label: String(i + 1), value: (live && i >= today) ? 0 : Math.max(0, v - (i ? s.daily[i - 1] : 0)), color: 'var(--accent)' }));
    return barChart({ items, every: days > 20 ? 5 : 2 }) + legend([{ name: `${monthName(S.month)} — প্রতিদিনের সেল`, color: 'var(--accent)' }]);
  }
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
  if (isClassic()) return classicTeam(el, d, { team, tt, recent, svc, mem });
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
    ${periodShell(d.company)}
    ${dynTeamGoals(d, team)}
    ${d.teamOfMonth ? `<div class="trophy" style="margin-bottom:16px">${icon('trophy')} এই মাসের সেরা টিম: ${esc(d.teamOfMonth.name)}</div>` : ''}
    ${sections([
      { id: 'kpi1', html: `<div class="grid g4">
      ${kpi('এই মাসের সেলস', tk(s.net), `${deltaHtml(s.change)} · ইনভয়েস ${tk(s.invoiced || 0)}, বাকি ${tk(s.due)}`, 'accent')}
      ${kpi('টার্গেট পূরণ', tt ? pct(tt.pct) : '—', tt ? barHtml(tt.pct) : 'টার্গেট সেট হয়নি')}
      ${kpi('নতুন ক্লায়েন্ট', s.newClients, `${tk(s.newClientSales)} · মোট ${s.clients} জন ক্লায়েন্ট`)}
      ${kpi('বাকি টাকা (ডিউ)', tk(s.due), `সংগ্রহ ${tk(s.collected)} · ভেরিফাইড ${tk(s.verified)}`)}
    </div>` },
      { id: 'profit', html: profitSection(s) },
      { id: 'kpi2', html: isCeo() ? `<div class="grid g4">${kpi('ডলার সেল', usd(s.usd))}${kpi('রিফান্ড', tk(s.refunds.amount), `${s.refunds.count}টা · রেট ${pct(s.refundRate, 1)}`)}${kpi('Return on budget', s.returnOnBudget != null ? s.returnOnBudget + 'x' : '—', 'নতুন ক্লায়েন্টের সেলস ÷ বাজেট খরচ')}</div>` : '' },
      { id: 'grid', html: `<div class="grid g2" id="wgrid">${arrange(widgets)}</div>` },
    ])}`;
  mount(el, html, {
    ...customizeHandlers,
    ...moneyHandler,
    openSale: (b) => openSaleDrawer(b.dataset.id),
    profitSetup: () => openProfitSetup(),
    companyTarget: () => companyTargetModal(d.company),
    newSaleInline: async () => { const { openSaleForm } = await import('./sales.js'); openSaleForm({ onSaved: () => window.dispatchEvent(new Event('mst:refresh')) }); },
    ...secHandlers,
  }, (root) => { loadPeriod(root, d.teamId, d.company); wireMasonry(root); });
}

async function agencyDashboard(el, d) {
  const s = d.stats; const ceo = isCeo();
  const teams = (d.teams || []).filter((t) => t.net > 0 || t.kind !== 'ceo');
  const svc = Object.entries(s.byService).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const trendSeries = [{ name: 'সেলস', values: d.trend.map((t) => t.net), color: 'var(--accent)', area: true }];
  if (ceo && S.showMoney) trendSeries.push({ name: 'প্রফিট', values: d.trend.map((t) => t.profit), color: 'var(--good)' });
  const nvr = barChart({ stacked: true, items: d.trend.map((t) => ({ label: monthShort(t.month), parts: [{ name: 'নতুন ক্লায়েন্ট', value: t.newSales, color: 'var(--accent)' }, { name: 'পুরাতন ক্লায়েন্ট', value: t.returningSales, color: 'var(--c2)' }] })) });
  const checklist = [];
  if (ceo) {
    if (!S.vendors.length) checklist.push(['ভ্যান্ডর ও ডলার কেনার রেট যোগ করুন', '#/vendors']);
    if (!S.services.some((x) => x.pricing === 'fixed' && (x.standardCost > 0 || x.costMode === 'pct'))) checklist.push(['ওয়েব/ডিজাইন/মেকওভার সার্ভিসের প্রফিট % বসান', '#/services']);
    if (!(s.targets || []).length) checklist.push([`${monthName(S.month)} মাসের টার্গেট ও বোনাস সেট করুন`, '#/targets']);
    if (!s.budget.usd) checklist.push(['টিমগুলোর মার্কেটিং বাজেট সেট করুন', '#/budget']);
  }
  if (isClassic()) return classicAgency(el, d, { teams, svc, trendSeries, checklist, ceo });
  const widgets = {
    board: widgetShell('board', 'টিম লিডারবোর্ড', `<div class="table-wrap"><table class="t cards"><thead><tr><th>টিম</th><th class="num">সেলস</th><th class="num">পরিবর্তন</th><th class="num">টার্গেট</th><th class="num">নতুন ক্লায়েন্ট</th><th class="num">বাকি</th><th class="num">বাজেট বার্ন</th><th class="num">খরচ/ক্লায়েন্ট</th>${ceo ? '<th class="num">প্রফিট</th><th class="num">মার্জিন</th>' : '<th>ব্যান্ড</th>'}</tr></thead><tbody>
      ${teams.sort((a, b) => b.net - a.net).map((t) => `<tr class="click" data-act="pickTeam" data-id="${t.teamId}"><td data-l="টিম"><span class="row nowrap"><i class="dot" style="background:${t.color}"></i><b>${esc(t.name)}</b></span></td>
        <td class="num" data-l="সেলস"><b>${tk(t.net)}</b></td><td class="num" data-l="পরিবর্তন">${deltaHtml(t.change)}</td>
        <td class="num" data-l="টার্গেট">${t.targetPct != null ? pct(t.targetPct) : '—'}</td><td class="num" data-l="নতুন ক্লায়েন্ট">${t.newClients}</td>
        <td class="num" data-l="বাকি">${t.due ? `<span style="color:var(--warn)">${tk(t.due)}</span>` : '—'}</td>
        <td class="num" data-l="বাজেট বার্ন">${t.budget.usd ? `${usd(t.budget.burned)} / ${usd(t.budget.usd)}` : '—'}</td><td class="num" data-l="খরচ/ক্লায়েন্ট">${t.costPerClient != null ? usd(t.costPerClient) : '—'}</td>
        ${ceo ? `<td class="num" data-l="প্রফিট"><b style="color:var(--good)">${secret(t.profit)}</b></td><td class="num" data-l="মার্জিন">${S.showMoney ? pct(t.margin, 1) : '••'}</td>` : `<td data-l="ব্যান্ড">${bandChip(t.band)}</td>`}</tr>`).join('')}
      </tbody></table></div><div class="small muted" style="margin-top:8px">কোনো টিমে ক্লিক করলে সেই টিমের ড্যাশবোর্ড খুলবে।</div>`, '', 'span2'),
    trend: widgetShell('trend', 'সেলসের ট্রেন্ড', `<div data-trbody>${monthTrend(d, trendSeries)}</div>`, '', 'span2', trendSeg()),
    month: widgetShell('month', 'এই মাসের গতি', trendBlock(d, s.daily.length)),
    nvr: widgetShell('nvr', 'নতুন বনাম পুরাতন ক্লায়েন্ট', nvr + legend([{ name: 'নতুন', color: 'var(--accent)' }, { name: 'পুরাতন', color: 'var(--c2)' }])),
    share: widgetShell('share', 'টিম অনুযায়ী সেলস', hbars(teams.filter((t) => t.net > 0).map((t) => ({ label: t.name, value: t.net, color: t.color })))),
    services: widgetShell('services', 'সার্ভিস অনুযায়ী সেলস', hbars(svc)),
    vendors: ceo ? widgetShell('vendors', 'ভ্যান্ডর থেকে ডলার কেনা', Object.keys(d.vendors || {}).length ? `<table class="t"><thead><tr><th>ভ্যান্ডর</th><th class="num">ডলার</th><th class="num">খরচ</th><th class="num">গড় রেট</th></tr></thead><tbody>${Object.entries(d.vendors).map(([n, v]) => `<tr><td>${esc(n)}</td><td class="num">${usd(v.usd)}</td><td class="num">${tk(v.cost)}</td><td class="num">৳${(v.cost / v.usd).toFixed(2)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty small">এই মাসে কোনো ডলার সেল নেই</div>') : '',
    reports: widgetShell('reports', 'মাসিক রিপোর্ট', d.reportsPending && d.reportsPending.length ? `<div class="small muted">এখনো সাবমিট করেনি:</div><div class="row" style="margin-top:8px">${d.reportsPending.map((n) => `<span class="chip warn">${esc(n)}</span>`).join('')}</div><a class="btn sm" style="margin-top:12px" href="#/reports">রিপোর্টিং রুম</a>` : '<div class="empty small">সব টিম রিপোর্ট সাবমিট করেছে ✓</div>'),
  };
  if (!ceo) delete widgets.vendors;
  if (!Object.keys(d.vendors || {}).length) delete widgets.vendors; // no empty card
  const html = `
    <div class="page-head"><div><h1>${ceo ? 'CEO ওভারভিউ' : 'Accounts ওভারভিউ'}</h1><p>${monthName(S.month)} — সব টিম মিলিয়ে</p></div>
      <div class="row"><button class="btn sm" data-act="customize">${icon('layout')} সাজান</button><button class="btn sm ghost" data-act="wReset">রিসেট</button>${ceo ? `<a class="btn sm primary" href="#/print">${icon('print')} মাসিক PDF</a>` : ''}</div></div>
    ${periodShell(d.company)}
    ${dynCompanyHero(d.company, teams)}
    ${checklist.length ? `<div class="card" style="margin-bottom:16px;border-color:var(--accent)"><h3>শুরু করার আগে ${checklist.length}টা কাজ বাকি</h3><div class="stack" style="margin-top:10px">${checklist.map(([t, l]) => `<a href="${l}" class="row">${icon('checkCircle')} ${esc(t)}</a>`).join('')}</div></div>` : ''}
    ${d.teamOfMonth ? `<div class="trophy" style="margin-bottom:16px">${icon('trophy')} এই মাসের সেরা টিম: ${esc(d.teamOfMonth.name)} — টার্গেটের ${pct(d.teamOfMonth.pct)}</div>` : ''}
    ${sections([
      { id: 'kpi1', html: `<div class="grid g4">
      ${kpi('মোট সেলস', tk(s.net), `${deltaHtml(s.change)} · ইনভয়েস ${tk(s.invoiced || 0)}, বাকি ${tk(s.due)}`, 'accent')}
      ${kpi('সংগ্রহ (ভেরিফাইড)', tk(s.verified), `মোট পাওয়া ${tk(s.collected)}`)}
      ${kpi('নতুন ক্লায়েন্ট', s.newClients, `${tk(s.newClientSales)} এসেছে নতুনদের থেকে`)}
      ${kpi('বাকি টাকা', tk(s.due), `রিফান্ড ${tk(s.refunds.amount)} (${s.refunds.count}টা)`)}
    </div>` },
      { id: 'profit', html: profitSection(s) },
      { id: 'kpi2', html: `<div class="grid g4">
      ${kpi('মাস শেষের অনুমান', tk(s.pace.forecast), s.pace.elapsed < s.pace.days ? `${s.pace.elapsed}/${s.pace.days} দিনের গতিতে` : 'মাস শেষ')}
      ${kpi('ক্লায়েন্ট ধরে রাখা', s.retention != null ? pct(s.retention) : '—', 'গত মাসের ক্লায়েন্টদের মধ্যে এ মাসেও কিনেছে')}
      ${kpi('মার্কেটিং বাজেট', s.budget.usd ? `${usd(s.budget.burned)}` : '—', s.budget.usd ? `/ ${usd(s.budget.usd)} · প্রতি নতুন ক্লায়েন্ট ${s.costPerClient != null ? usd(s.costPerClient) : '—'}` : 'সেট করা হয়নি')}
      ${kpi('রিফান্ড রেট', pct(s.refundRate, 1), `${s.refunds.pending}টা অপেক্ষমাণ`)}
    </div>` },
      { id: 'grid', html: `<div class="grid g2" id="wgrid">${arrange(widgets)}</div>` },
      { id: 'moneyin', html: moneyInShell() },
    ])}`;
  mount(el, html, {
    ...customizeHandlers,
    ...moneyHandler,
    ...secHandlers,
    openSale: (b) => openSaleDrawer(b.dataset.id),
    companyTarget: () => companyTargetModal(d.company),
    pickTeam: (r) => { S.team = r.dataset.id; const tp = document.getElementById('teamPick'); if (tp) tp.value = S.team; window.dispatchEvent(new Event('mst:refresh')); },
    profitSetup: () => openProfitSetup(),
  }, (root) => { loadPeriod(root, '', d.company); wireMasonry(root); wireMoneyIn(root); wireTrend(root, d, trendSeries); });
}

// =================== CLASSIC design: CEO / Accounts overview ===================
// Numbers count up from 0 when the page opens (skipped when the device asks for less motion).
function countUp(root) {
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  root.querySelectorAll('[data-count],[data-tk]').forEach((el) => {
    if (el.dataset.counted || el.closest('.cx-wait')) return; el.dataset.counted = '1';
    const money = el.dataset.tk != null; const end = Number(money ? el.dataset.tk : el.dataset.count) || 0;
    const fmt = (v) => (money ? tk(Math.round(v)) : `${Math.round(v)}${el.dataset.suffix || ''}`);
    if (calm || !end || !S.showMoney && el.querySelector('.masked')) return;
    const t0 = performance.now() + 300; const dur = 3000;
    const step = (t) => { const k = Math.max(0, Math.min(1, (t - t0) / dur)); el.textContent = fmt(end * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    el.textContent = fmt(0); requestAnimationFrame(step);
  });
}
// The "today's income" card can be dressed up from Settings → Appearance → ইনকাম কার্ড (colour, picture, logo, own line).
const cardPref = () => ({ style: 'plain', c1: '#FF5C00', c2: '#EF4444', logo: '', image: '', veil: 45, text: '', ...((S.user.prefs || {}).card || {}) });
function cardClass() { const c = cardPref(); return c.style === 'plain' ? '' : `deco ink-light deco-${c.style}`; }
function cardStyle() {
  const c = cardPref();
  if (c.style === 'accent') return 'background:linear-gradient(150deg,var(--accent),color-mix(in srgb,var(--accent) 72%,#5A1200));';
  if (c.style === 'custom') return `background:linear-gradient(135deg,${c.c1},${c.c2});`;
  if (c.style === 'image' && c.image) return `background:linear-gradient(rgba(10,10,12,${(c.veil / 100).toFixed(2)}),rgba(10,10,12,${(c.veil / 100).toFixed(2)})),url('${c.image}') center/cover;`;
  return '';
}
function cardDeco() { const c = cardPref(); return c.logo ? `<img class="cx-logo" src="${esc(c.logo)}" alt="">` : ''; }
function cardTagline() { const c = cardPref(); return c.text ? `<div class="cx-tagline">${esc(c.text)}</div>` : ''; }
// Same data as the dynamic overview, laid out like the approved design (white cards, gauge, clean table).
const ARC = Math.PI * 78;
function cxGauge(c) {
  const p = Math.max(0, Math.min(100, c.pct || 0));
  const live = c.elapsed < c.days; const exp = live ? Math.round((c.elapsed / c.days) * 100) : 100;
  const a = Math.PI * (1 - exp / 100); const mk = (r) => `${(100 + r * Math.cos(a)).toFixed(1)},${(100 - r * Math.sin(a)).toFixed(1)}`;
  return `<svg width="200" height="112" viewBox="0 0 200 112" aria-hidden="true"><path d="M22 100 A78 78 0 0 1 178 100" fill="none" stroke="var(--border)" stroke-width="16" stroke-linecap="round"/><path class="cx-arc" d="M22 100 A78 78 0 0 1 178 100" fill="none" stroke="var(--accent)" stroke-width="16" stroke-linecap="round" style="--L:${((p / 100) * ARC).toFixed(1)}" stroke-dasharray="${((p / 100) * ARC).toFixed(1)} 999"/>${live ? `<circle class="cx-pace-ring" cx="${mk(78).split(',')[0]}" cy="${mk(78).split(',')[1]}" r="7" fill="none" stroke="var(--text)" stroke-width="1.5"/><circle class="cx-pace" cx="${mk(78).split(',')[0]}" cy="${mk(78).split(',')[1]}" r="6" fill="var(--surface)" stroke="var(--text)" stroke-width="3"/>` : ''}</svg>`;
}
function cxTarget(c) {
  if (!c || !(c.target > 0)) {
    return `<div class="card cx-target cx-empty">${icon('target')}<b>কোম্পানির টার্গেট দেওয়া হয়নি</b><span class="small muted">মাসের টার্গেট দিলে এখানে মিটারে দেখাবে — কতটা হলো, প্রতিদিন কত লাগবে</span>${isCeo() ? '<button class="btn primary sm" data-act="companyTarget">টার্গেট দিন</button>' : ''}</div>`;
  }
  const p = c.pct || 0; const live = c.elapsed < c.days;
  const exp = live ? Math.round((c.elapsed / c.days) * 100) : 100;
  const daysLeft = Math.max(0, c.days - c.elapsed); const perDay = daysLeft ? Math.max(0, c.left) / daysLeft : 0;
  const diff = Math.round(p - exp);
  const tag = p >= 100 ? ['good', 'টার্গেট পূরণ ✓'] : diff >= 0 ? ['good', `গতির চেয়ে ${diff}% এগিয়ে`] : ['bad', `গতির চেয়ে ${-diff}% পিছিয়ে`];
  return `<div class="card cx-target">
    <div class="cx-th"><h2>কোম্পানির টার্গেট</h2><span class="cx-tag ${tag[0]}">${tag[1]}</span>${isCeo() ? `<button class="btn sm icon" data-act="companyTarget" title="টার্গেট বদলান">${icon('edit')}</button>` : ''}</div>
    <div class="cx-gauge">${cxGauge(c)}<div class="cx-gv"><b class="num" data-count="${Math.round(p)}" data-suffix="%">${pct(p)}</b><span>পূরণ</span></div></div>
    <div class="cx-gt"><b class="num" data-tk="${c.achieved}">${tk(c.achieved)}</b> <span>/ <span class="num">${tk(c.target)}</span></span></div>
    ${live ? `<div class="cx-gn"><i class="cx-gdot"></i>আজ পর্যন্ত লাগার কথা ${pct(exp)}</div>` : ''}
    <div class="cx-gs"><div><span>বাকি</span><b class="num">${tk(Math.max(0, c.left))}</b></div><div class="hot"><span>${live ? 'প্রতিদিন লাগবে' : 'মাস শেষ'}</span><b class="num">${live ? tk(perDay) : pct(p)}</b></div></div>
  </div>`;
}
const CX_KPI = [['sales', 'sales', 'সব সেলস', '#/sales'], ['card', 'card', 'পেমেন্ট', '#/payments'], ['userPlus', 'users', 'ক্লায়েন্ট', '#/clients'], ['clock', 'sales', 'বাকির তালিকা', '#/sales']];
const WAVE = '<svg class="cx-wave" viewBox="0 0 240 24" preserveAspectRatio="none" aria-hidden="true"><path d="M0 12 C20 2 40 2 60 12 S100 22 120 12 S160 2 180 12 S220 22 240 12 V24 H0Z"/></svg>';
function cxKpi(i, label, value, foot, raw) {
  const [ic, , link, href] = CX_KPI[i];
  return `<a class="cx-kpi ${i === 0 ? 'hot' : ''}" href="${href}">${i === 0 ? `<span class="cx-fill" aria-hidden="true">${WAVE}</span>` : ''}<div class="cx-kb"><div class="cx-kh"><span class="cx-ki">${icon(ic)}</span><span>${label}</span></div><div class="cx-kv num"${raw != null ? ` data-tk="${raw}"` : ''}>${value}</div><div class="cx-kf">${foot}</div></div><div class="cx-kl"><span>${link}</span>${icon('arrowRight')}</div></a>`;
}
function cxProfit(s) {
  if (!isCeo() || !('grossProfit' in s)) return '';
  const cost = S.showMoney ? tk(s.net - s.grossProfit) : null; const opex = S.showMoney ? tk(s.grossProfit - s.finalProfit) : null;
  const val = (v) => v != null ? `<b class="num">${v}</b>` : '<b class="cx-mask">••••••</b>';
  const tile = (label, v, sub, cls = '') => `<div class="cx-pt ${cls}"><span>${label}</span>${val(v)}<small>${sub}</small></div>`;
  return `<section class="card cx-profit"><div class="cx-ph"><div class="grow"><h2>প্রফিট হিসাব — শুধু CEO</h2><div class="sub">সেলস থেকে ধাপে ধাপে আপনার হাতে কত থাকে</div></div>${eyeBtn()}<button class="btn sm" data-act="profitSetup">${icon('gear')} সেটআপ</button></div>
    <div class="cx-prow">${tile('মোট সেলস', tk(s.net), `${s.salesCount}টা সেল`)}<i>−</i>${tile('সরাসরি খরচ', cost, 'মালামাল, ডলার, প্যানেল')}<i>−</i>${tile('অপারেটিং খরচ', opex, 'বেতন, অফিস, বিল')}<i>=</i>${tile('নেট প্রফিট', S.showMoney ? tk(s.finalProfit) : null, S.showMoney && s.net > 0 ? `নেট মার্জিন ${pct((s.finalProfit / s.net) * 100, 1)}` : 'সব বাদে যা থাকে', 'net')}</div></section>`;
}
// Below-the-fold cards wait (animations paused) until they scroll into view, then play.
function cxReveal(root) {
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const els = [...root.querySelectorAll('.cx-top > *, .cx-kpis, .cx-best, .cx-profit, .cx-board, .cx-two > *, .cx-vendor')].filter((e, i, a) => !a.some((p) => p !== e && p.contains(e)));
  if (calm || !('IntersectionObserver' in window)) { countUp(root); return; }
  const vh = window.innerHeight || 800;
  els.forEach((e) => { if (e.getBoundingClientRect().top > vh * 0.92) e.classList.add('cx-wait'); });
  const io = new IntersectionObserver((list) => list.forEach((en) => {
    if (!en.isIntersecting) return; io.unobserve(en.target);
    en.target.classList.remove('cx-wait'); countUp(en.target);
  }), { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });
  els.filter((e) => e.classList.contains('cx-wait')).forEach((e) => io.observe(e));
  countUp(root);
}
function cxBoard(teams, ceo) {
  const list = teams.slice().sort((a, b) => b.net - a.net);
  return `<section class="card cx-board"><div class="cx-bh"><div class="grow"><h2>টিম লিডারবোর্ড</h2><div class="sub">কোনো টিমে চাপ দিলে সেই টিমের ড্যাশবোর্ড খুলবে</div></div></div>
    <div class="cx-tr cx-thd"><span>#</span><span>টিম</span><span>সেলস</span><span>পরিবর্তন</span><span>টার্গেট পূরণ</span><span>নতুন ক্লায়েন্ট</span><span>বাকি</span><span>${ceo ? 'প্রফিট' : 'ব্যান্ড'}</span></div>
    ${list.map((t, i) => `<div class="cx-tr click" data-act="pickTeam" data-id="${t.teamId}"><span class="cx-rk ${i === 0 ? 'top' : ''}">${i + 1}</span><span class="cx-tn"><i class="dot" style="background:${t.color}"></i>${esc(t.name)}</span>
      <b class="num">${tk(t.net)}</b><span class="num">${deltaHtml(t.change)}</span>
      <span class="cx-tp">${t.targetPct != null ? `<span class="cx-tb"><i style="width:${Math.min(100, t.targetPct)}%;background:${t.color}"></i></span><span class="num">${pct(t.targetPct)}</span>` : '<span class="muted">—</span>'}</span>
      <span class="num">${t.newClients}</span><span class="num">${t.due ? `<span style="color:var(--warn)">${tk(t.due)}</span>` : '—'}</span><span class="num">${ceo ? secret(t.profit) : bandChip(t.band)}</span></div>`).join('')}</section>`;
}
function cxServices(svc) {
  const total = svc.reduce((a, x) => a + x.value, 0) || 1;
  const top = svc.slice(0, 3); const cols = ['var(--accent)', '#FF9F0A', '#30B0C7'];
  const rings = top.map((x, i) => { const r = 48 - i * 14; const c = 2 * Math.PI * r; return `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${cols[i]}" stroke-opacity=".15" stroke-width="11"/><circle class="cx-rg" cx="60" cy="60" r="${r}" fill="none" stroke="${cols[i]}" stroke-width="11" stroke-linecap="round" style="--L:${((x.value / total) * c).toFixed(1)};animation-delay:${0.25 + i * 0.18}s" stroke-dasharray="${((x.value / total) * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 60 60)"/>`; }).join('');
  return `<div class="card cx-svc"><h2>সার্ভিস অনুযায়ী সেলস</h2><div class="sub">মোট সেলসের কত ভাগ কোন সার্ভিস থেকে</div>
    ${top.length ? `<div class="cx-sv"><svg width="120" height="120" viewBox="0 0 120 120" aria-hidden="true">${rings}</svg><div>${top.map((x, i) => `<div class="cx-sl"><span>${esc(x.label)}</span><div><b class="num" style="color:${cols[i]}" data-count="${Math.round((x.value / total) * 100)}" data-suffix="%">${pct((x.value / total) * 100)}</b> <small class="num">${tk(x.value)}</small></div></div>`).join('')}</div></div>
    ${svc.length > 3 ? `<div class="small muted" style="margin-top:10px">আরও ${svc.length - 3}টা সার্ভিস · মোট ${tk(total)}</div>` : ''}` : '<div class="empty small">এই মাসে কোনো সেল নেই</div>'}</div>`;
}
async function cxLoadIncome(root, company, teamId = '') {
  const box = root.querySelector('#cxIncome'); const tabs = root.querySelector('#cxTabs'); if (!box || !tabs) return;
  let range = localStorage.getItem('mst.range') || 'today';
  const draw = async () => {
    tabs.querySelectorAll('[data-range]').forEach((b) => b.classList.toggle('on', b.dataset.range === range));
    tabs.querySelector('.cx-custom').classList.toggle('hide', range !== 'custom');
    box.classList.add('loading');
    try {
      const q = { range }; if (teamId) q.teamId = teamId;
      if (range === 'custom') { q.from = tabs.querySelector('#cxFrom').value || S.today; q.to = tabs.querySelector('#cxTo').value || S.today; }
      const p = await get('/api/period' + qs(q));
      const span = p.from === p.to ? dateFmt(p.from) : `${dateFmt(p.from)} – ${dateFmt(p.to)}`;
      box.innerHTML = `<div class="cx-ih"><div><div class="cx-il">${RANGE_TITLE[range]} · ${span}</div>${cardTagline()}<div class="cx-iv num" data-tk="${p.sales}">${tk(p.sales)}</div>
          <div class="cx-is">${p.count}টা সেল · ${p.newClients} জন নতুন ক্লায়েন্ট${p.usd ? ` · ${usd(p.usd)} ডলার কেনা` : ''}</div></div>
          <div class="cx-ihr">${cardDeco()}${company && company.target > 0 ? `<span class="cx-tag good">মাসের টার্গেটের ${pct(company.pct)}</span>` : ''}</div></div>
        <div class="cx-mini"><div><span>ইনভয়েস হয়েছে</span><b class="num">${tk(p.invoiced != null ? p.invoiced : p.sales)}</b></div><div><span>ভেরিফাইড</span><b class="num">${tk(p.verified)}</b></div><div><span>বাকি</span><b class="num">${tk(p.due)}</b></div>${'profit' in p ? `<div><span>প্রফিট</span><b class="num">${secret(p.profit)}</b></div>` : ''}</div>
        ${p.byTeam && p.byTeam.length > 1 ? `<div class="cx-chips">${p.byTeam.map((t) => `<span><i class="dot" style="background:${t.color}"></i>${esc(t.name)} <b class="num">${tk(t.sales)}</b></span>`).join('')}</div>` : ''}`;
    } catch (e) { box.innerHTML = `<div class="small muted">${esc(e.message)}</div>`; }
    box.classList.remove('loading'); countUp(box);
  };
  tabs.querySelectorAll('[data-range]').forEach((b) => b.addEventListener('click', () => { range = b.dataset.range; localStorage.setItem('mst.range', range); if (range !== 'custom') draw(); else { tabs.querySelector('.cx-custom').classList.remove('hide'); tabs.querySelectorAll('[data-range]').forEach((x) => x.classList.toggle('on', x === b)); } }));
  tabs.querySelector('#cxFrom').value = S.today.slice(0, 8) + '01'; tabs.querySelector('#cxTo').value = S.today;
  tabs.querySelector('#cxGo').addEventListener('click', draw);
  draw();
}
// CEO: dollars bought from each vendor this month, with a total row (as in the Dynamic view)
function cxVendors(d, s, ceo) {
  if (!ceo) return '';
  const rows = Object.entries(d.vendors || {}).sort((a, b) => b[1].usd - a[1].usd);
  const tu = rows.reduce((a, [, v]) => a + v.usd, 0); const tc = rows.reduce((a, [, v]) => a + v.cost, 0);
  return `<section class="card cx-vendor"><div class="cx-bh" style="padding:0 0 12px"><div class="grow"><h2>ভ্যান্ডর থেকে ডলার কেনা</h2><div class="sub">${monthName(S.month)} — কোন ভ্যান্ডর থেকে কত ডলার, কত টাকায়</div></div><a class="btn sm" href="#/vendors">ভ্যান্ডর</a></div>
    ${rows.length ? `<div class="cx-vt"><div class="cx-vr cx-thd"><span>ভ্যান্ডর</span><span>ডলার</span><span>খরচ</span><span>গড় রেট</span></div>
      ${rows.map(([n, v]) => `<div class="cx-vr"><span class="cx-tn">${esc(n)}</span><span class="num">${usd(v.usd)}</span><span class="num">${tk(v.cost)}</span><span class="num">৳${(v.cost / (v.usd || 1)).toFixed(2)}</span></div>`).join('')}
      <div class="cx-vr cx-vtot"><span>মোট</span><b class="num">${usd(tu)}</b><b class="num">${tk(tc)}</b><b class="num">৳${(tc / (tu || 1)).toFixed(2)}</b></div></div>
      ${s.budget && s.budget.usd ? `<div class="cx-vbud"><span>মার্কেটিং বাজেট</span><b class="num">${usd(s.budget.burned)} / ${usd(s.budget.usd)}</b><span class="cx-tb"><i style="width:${Math.min(100, (s.budget.burned / s.budget.usd) * 100)}%;background:var(--accent)"></i></span></div>` : ''}`
    : '<div class="empty small">এই মাসে কোনো ডলার কেনা হয়নি</div>'}</section>`;
}
// ---------- Classic look for a team's dashboard (team logins, or the CEO opening one team) ----------
// Same building blocks as the CEO overview: the custom income card, the company target, wave KPIs, trend, rings.
function cxTeamTarget(tt, s) {
  if (!tt || !(tt.salesTarget > 0)) return `<div class="card cx-target cx-empty">${icon('target')}<b>এই মাসের টিম টার্গেট সেট হয়নি</b><span class="small muted">টার্গেট দিলে এখানে মিটারে দেখাবে — কতটা হলো, প্রতিদিন কত লাগবে</span></div>`;
  const c = { pct: tt.pct, elapsed: s.pace.elapsed, days: s.pace.days, achieved: tt.achieved, target: tt.salesTarget, left: Math.max(0, tt.salesTarget - tt.achieved) };
  const live = c.elapsed < c.days; const exp = live ? Math.round((c.elapsed / c.days) * 100) : 100;
  const daysLeft = Math.max(0, c.days - c.elapsed); const perDay = daysLeft ? c.left / daysLeft : 0;
  const diff = Math.round(c.pct - exp);
  const tag = c.pct >= 100 ? ['good', 'টার্গেট পূরণ ✓'] : diff >= 0 ? ['good', `গতির চেয়ে ${diff}% এগিয়ে`] : ['bad', `গতির চেয়ে ${-diff}% পিছিয়ে`];
  const people = (s.targets || []).filter((t) => t.memberId);
  return `<div class="card cx-target cx-team-target">
    <div class="cx-th"><h2>টিমের টার্গেট</h2><span class="cx-tag ${tag[0]}">${tag[1]}</span></div>
    <div class="cx-gauge">${cxGauge(c)}<div class="cx-gv"><b class="num" data-count="${Math.round(c.pct)}" data-suffix="%">${pct(c.pct)}</b><span>পূরণ</span></div></div>
    <div class="cx-gt"><b class="num" data-tk="${c.achieved}">${tk(c.achieved)}</b> <span>/ <span class="num">${tk(c.target)}</span></span></div>
    ${live ? `<div class="cx-gn"><i class="cx-gdot"></i>আজ পর্যন্ত লাগার কথা ${pct(exp)}</div>` : ''}
    <div class="cx-gs"><div><span>${live ? 'প্রতিদিন লাগবে' : 'বাকি'}</span><b class="num">${tk(live ? perDay : c.left)}</b></div><div class="hot"><span>পূরণ হলে বোনাস</span><b class="num">${tk(tt.bonus || 0)}</b></div></div>
    ${tt.clientTarget ? `<div class="cx-pr2"><span>নতুন ক্লায়েন্ট</span><b class="num">${tt.newClients} / ${tt.clientTarget}</b><span class="cx-tb"><i style="width:${Math.min(100, (tt.newClients / tt.clientTarget) * 100)}%;background:var(--accent)"></i></span></div>` : ''}
    ${people.map((t) => `<div class="cx-pr2"><span>${esc(t.memberName)}</span><b class="num">${tk(t.achieved)} / ${tk(t.salesTarget)}</b><span class="cx-tb"><i style="width:${Math.min(100, t.pct)}%;background:var(--accent)"></i></span></div>`).join('')}
  </div>`;
}
function cxMembers(mem) {
  const total = mem.reduce((a, x) => a + x.value, 0) || 1; const max = Math.max(1, ...mem.map((x) => x.value));
  return `<section class="card cx-board cx-mem"><div class="cx-bh"><div class="grow"><h2>মেম্বার অনুযায়ী সেলস</h2><div class="sub">${monthName(S.month)} — কে কত সেল করেছে</div></div></div>
    ${mem.length ? mem.map((m, i) => `<div class="cx-mr"><span class="cx-rk ${i === 0 ? 'top' : ''}">${i + 1}</span><span class="cx-tn">${esc(m.label)}</span><span class="cx-tb"><i style="width:${Math.max(3, (m.value / max) * 100)}%;background:${i === 0 ? 'var(--accent)' : 'color-mix(in srgb, var(--accent) 45%, var(--surface-2))'}"></i></span><b class="num">${tk(m.value)}</b><small class="num">${pct((m.value / total) * 100)}</small></div>`).join('') : '<div class="empty small">এই মাসে এখনো সেল নেই</div>'}</section>`;
}
function cxRecent(recent) {
  return `<div class="card cx-recent"><div class="cx-bh" style="padding:0 0 10px"><div class="grow"><h2>সাম্প্রতিক সেল</h2></div><a class="btn sm" href="#/sales">সব সেল</a></div>
    ${recent.length ? recent.slice(0, 6).map((x) => `<div class="cx-rs click" data-act="openSale" data-id="${x._id}"><span class="cx-ra">${esc((x.client.name || '?').trim().charAt(0).toUpperCase())}</span><div class="grow"><b>${esc(x.client.name)}</b>${x.isNew ? ' <span class="chip accent">নতুন</span>' : ''}<small>${dateFmt(x.date)} · ${esc(x.items.map((i) => i.name).join(', '))}</small></div><div class="right"><b class="num">${tk(x.total)}</b>${x.due > 0 ? `<small class="warn">বাকি ${tk(x.due)}</small>` : ''}</div></div>`).join('')
    : `<div class="empty small">এই মাসে এখনো কোনো সেল নেই<br><button class="btn primary sm" style="margin-top:10px" data-act="newSaleInline">${icon('plus')} প্রথম সেল যোগ করুন</button></div>`}</div>`;
}
function classicTeam(el, d, { team, tt, recent, svc, mem }) {
  const s = d.stats; const b = s.budget;
  const trendSeries = [{ name: 'সেলস', values: d.trend.map((t) => t.net), color: 'var(--accent)', area: true }];
  const html = `
    <div class="cx-tabs cx-bar" id="cxTabs"><div class="cx-bt"><h1>${esc(team.name || 'টিম')}</h1><span>${monthName(S.month)} — এক নজরে আপনার টিম</span></div>
      <div class="cx-seg">${RANGES.map(([v, l]) => `<button type="button" data-range="${v}">${l}</button>`).join('')}</div>
      <div class="cx-custom hide"><input type="date" id="cxFrom"><span>→</span><input type="date" id="cxTo"><button type="button" class="btn sm" id="cxGo">দেখুন</button></div></div>
    <section class="cx-top"><div class="card cx-income ${cardClass()}" id="cxIncome" style="${cardStyle()}"><div class="period-skel"></div></div>${cxTarget(d.company)}</section>
    ${d.teamOfMonth ? `<div class="cx-best"><span class="cx-ki">${icon('trophy')}</span><div class="grow">এই মাসের সেরা টিম: <b>${esc(d.teamOfMonth.name)}</b> <span class="muted">— টার্গেটের ${pct(d.teamOfMonth.pct)}</span></div></div>` : ''}
    <div class="cx-kpis">
      ${cxKpi(0, 'এই মাসের সেলস', tk(s.net), `ইনভয়েস ${tk(s.invoiced || 0)} · গত মাস থেকে ${s.change != null ? (s.change >= 0 ? '▲' : '▼') + pct(Math.abs(s.change)) : '—'}`, s.net)}
      ${cxKpi(1, 'সংগ্রহ (ভেরিফাইড)', tk(s.verified), `মোট পাওয়া ${tk(s.collected)}`, s.verified)}
      ${cxKpi(2, 'নতুন ক্লায়েন্ট', `${s.newClients} জন`, `${tk(s.newClientSales)} · মোট ${s.clients} জন ক্লায়েন্ট`)}
      ${cxKpi(3, 'বাকি টাকা', tk(s.due), tt ? `টিম টার্গেটের ${pct(tt.pct)} পূরণ` : 'টার্গেট সেট হয়নি', s.due)}
    </div>
    <div class="cx-two">${cxTeamTarget(tt, s)}${cxMembers(mem)}</div>
    <div class="cx-two"><div class="card cx-chart"><div class="cx-ch"><div class="grow"><h2>সেলসের ট্রেন্ড</h2></div>${trendSeg()}</div><div data-trbody>${monthTrend(d, trendSeries)}</div></div>
      <div class="card cx-chart"><h2>এই মাসের গতি</h2><div class="sub" style="margin-bottom:8px">মাসের শুরু থেকে জমা সেলস — টার্গেটের সোজা পথের সাথে</div>${trendBlock(d, s.daily.length)}</div></div>
    <div class="cx-two">${cxRecent(recent)}${cxServices(svc)}</div>
    <div class="cx-two">
      <div class="card cx-chart"><h2>রিনিউয়ের সময় হয়েছে</h2><div class="sub" style="margin-bottom:8px">৩ দিনের মধ্যে যাদের সার্ভিস শেষ</div>${s.renewals.length ? s.renewals.map((r) => `<div class="cx-rs click" data-act="openSale" data-id="${r.saleId}"><span class="cx-ra">${icon('clock')}</span><div class="grow"><b>${esc(r.client)}</b><small>শেষ হবে ${dateFmt(r.endDate)}</small></div></div>`).join('') : '<div class="empty small">কোনো সার্ভিস শেষ হচ্ছে না</div>'}</div>
      <div class="card cx-chart"><h2>মার্কেটিং বাজেট</h2>${b.usd ? `<div class="cx-gt" style="justify-content:flex-start;margin-top:10px"><b class="num">${usd(b.burned)}</b> <span>/ <span class="num">${usd(b.usd)}</span></span></div>
        <div class="cx-pr2"><span>খরচ হয়েছে</span><b class="num">${pct(b.pct)}</b><span class="cx-tb"><i style="width:${Math.min(100, b.pct)}%;background:${b.pct >= 100 ? 'var(--bad)' : 'var(--accent)'}"></i></span></div>
        <div class="cx-gs"><div><span>বাকি</span><b class="num">${usd(b.left)}</b></div><div><span>প্রতি নতুন ক্লায়েন্টে</span><b class="num">${s.costPerClient != null ? usd(s.costPerClient) : '—'}</b></div></div>
        <a class="btn sm" style="margin-top:12px" href="#/budget">সাপ্তাহিক বার্ন এন্ট্রি</a>` : '<div class="empty small">এই মাসের বাজেট সেট হয়নি</div>'}</div>
    </div>`;
  mount(el, html, {
    openSale: (x) => openSaleDrawer(x.dataset.id),
    companyTarget: () => companyTargetModal(d.company),
    newSaleInline: async () => { const { openSaleForm } = await import('./sales.js'); openSaleForm({ onSaved: () => window.dispatchEvent(new Event('mst:refresh')) }); },
  }, (root) => { cxLoadIncome(root, d.company, d.teamId || ''); wireTrend(root, d, trendSeries); wireCharts(root); cxReveal(root); });
}
function classicAgency(el, d, { teams, svc, trendSeries, checklist, ceo }) {
  const s = d.stats;
  const html = `
    <div class="cx-tabs cx-bar" id="cxTabs"><div class="cx-bt"><h1>${ceo ? 'CEO ওভারভিউ' : 'Accounts ওভারভিউ'}</h1><span>${monthName(S.month)} · সব টিম</span></div>
      <div class="cx-seg">${RANGES.map(([v, l]) => `<button type="button" data-range="${v}">${l}</button>`).join('')}</div>
      ${ceo ? `<a class="btn sm cx-dark" href="#/print" title="মাসিক PDF">${icon('print')} PDF</a>` : ''}
      <div class="cx-custom hide"><input type="date" id="cxFrom"><span>→</span><input type="date" id="cxTo"><button type="button" class="btn sm" id="cxGo">দেখুন</button></div></div>
    <section class="cx-top"><div class="card cx-income ${cardClass()}" id="cxIncome" style="${cardStyle()}"><div class="period-skel"></div></div>${cxTarget(d.company)}</section>
    ${checklist.length ? `<div class="card cx-check"><b>শুরু করার আগে ${checklist.length}টা কাজ বাকি</b>${checklist.map(([t, l]) => `<a href="${l}">${icon('checkCircle')} ${esc(t)}</a>`).join('')}</div>` : ''}
    ${d.teamOfMonth ? `<div class="cx-best"><span class="cx-ki">${icon('trophy')}</span><div class="grow">এই মাসের সেরা টিম: <b>${esc(d.teamOfMonth.name)}</b> <span class="muted">— টার্গেটের ${pct(d.teamOfMonth.pct)}</span></div></div>` : ''}
    <div class="cx-kpis">
      ${cxKpi(0, 'মোট সেলস', tk(s.net), `ইনভয়েস ${tk(s.invoiced || 0)} · বাকি ${tk(s.due)}`, s.net)}
      ${cxKpi(1, 'সংগ্রহ (ভেরিফাইড)', tk(s.verified), `মোট পাওয়া ${tk(s.collected)}`, s.verified)}
      ${cxKpi(2, 'নতুন ক্লায়েন্ট', `${s.newClients} জন`, `${tk(s.newClientSales)} এসেছে নতুনদের থেকে`)}
      ${cxKpi(3, 'বাকি টাকা', tk(s.due), `রিফান্ড ${tk(s.refunds.amount)} (${s.refunds.count}টা)`, s.due)}
    </div>
    ${cxProfit(s)}
    ${cxBoard(teams, ceo)}
    <div class="cx-two"><div class="card cx-chart"><div class="cx-ch"><div class="grow"><h2>সেলসের ট্রেন্ড</h2></div>${trendSeg()}</div><div data-trbody>${monthTrend(d, trendSeries)}</div></div>
      <div class="card cx-chart"><h2>এই মাসের গতি</h2><div class="sub" style="margin-bottom:8px">মাসের শুরু থেকে জমা সেলস — টার্গেটের সোজা পথের সাথে</div>${trendBlock(d, s.daily.length)}</div></div>
    <div class="cx-two">${moneyInShell()}${cxServices(svc)}</div>
    ${cxVendors(d, s, ceo)}`;
  mount(el, html, {
    ...moneyHandler,
    openSale: (b) => openSaleDrawer(b.dataset.id),
    companyTarget: () => companyTargetModal(d.company),
    pickTeam: (r) => { S.team = r.dataset.id; const tp = document.getElementById('teamPick'); if (tp) tp.value = S.team; window.dispatchEvent(new Event('mst:refresh')); },
    profitSetup: () => openProfitSetup(),
  }, (root) => { cxLoadIncome(root, d.company); wireMoneyIn(root); wireTrend(root, d, trendSeries); wireCharts(root); cxReveal(root); });
}

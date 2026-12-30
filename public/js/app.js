import { S, get, post, put, esc, icon, modal, toast, errToast, isCeo, isStaff, isTeam, myTeam, monthName, teamOptions, bind, formData, lockScroll, unlockScroll } from './ui.js';
import { dashboardPage } from './pages/dashboard.js';
import { salesPage, openSaleForm, invoicePage } from './pages/sales.js';
import { clientsPage } from './pages/clients.js';
import { leadsPage } from './pages/leads.js';
import { ceoAiPage } from './pages/ceoai.js';
import { smsPage } from './pages/sms.js';
import { paymentsPage, targetsPage, approvalsPage } from './pages/money.js';
import { budgetPage } from './pages/budget.js';
import { ledgerPage, quickLedgerEntry } from './pages/ledger.js';
import { dollarsPage, requestModal as dollarRequest, startDollarWatch, stopDollarWatch } from './pages/dollars.js';
import { quickExpense } from './pages/expense.js';
import { dockHtml, renderDock, syncDock } from './dock.js';
import { showNewYear, todayLabel } from './newyear.js';
import { refundsPage } from './pages/refunds.js';
import { reportsPage, printPage } from './pages/reports.js';
import { teamsPage, vendorsPage, servicesPage, activityPage, myTeamPage } from './pages/admin.js';
import { settingsPage, applyPrefs } from './pages/settings.js';
import { startChat, stopChat, openChat } from './chat.js';
import { wireCharts } from './charts.js';
import { tasksPage } from './pages/tasks.js';
import { expensePage } from './pages/expense.js';
import { initI18n, setLang, getLang } from './i18n.js';
import { mountLeaderboard, refreshLeaderboard } from './leaderboard.js';
import { offersPage } from './pages/offers.js';
import { offerReportPage } from './pages/offer-report.js';
import { awardsPage } from './pages/awards.js';
import { retentionPage } from './pages/retention.js';
import { reconcilePage } from './pages/reconcile.js';
import { mountOfferWidget, showOfferPopup, startOfferWatcher, markNav, flushCeleb } from './offers.js';
import { startLiveFeed, stopLiveFeed } from './live-feed.js';

const ROUTES = {
  '': { page: dashboardPage, title: 'ড্যাশবোর্ড' },
  sales: { page: salesPage, title: 'সেলস' },
  clients: { page: clientsPage, title: 'ক্লায়েন্ট' },
  leads: { page: leadsPage, title: 'লিড রুম' },
  offers: { page: offersPage, title: 'অফার' },
  'offer-report': { page: offerReportPage, title: 'অফার রিপোর্ট', bare: true },
  awards: { page: awardsPage, title: 'সম্মাননা' },
  retention: { page: retentionPage, title: 'পুরোনো ক্লায়েন্ট' },
  reconcile: { page: reconcilePage, title: 'মিলিয়ে দেখুন', staff: true },
  ai: { page: ceoAiPage, title: 'CEO AI', ceo: true },
  sms: { page: smsPage, title: 'SMS রুম' },
  payments: { page: paymentsPage, title: 'পেমেন্ট', staff: true },
  refunds: { page: refundsPage, title: 'রিফান্ড রুম' },
  targets: { page: targetsPage, title: 'টার্গেট ও বোনাস' },
  budget: { page: budgetPage, title: 'মার্কেটিং বাজেট' },
  ledger: { page: ledgerPage, title: 'লেজার', ledger: true },
  dollars: { page: dollarsPage, title: 'ডলার টপ-আপ' },
  reports: { page: reportsPage, title: 'রিপোর্টিং রুম' },
  approvals: { page: approvalsPage, title: 'অ্যাপ্রুভাল', ceo: true },
  teams: { page: teamsPage, title: 'টিম ও লগইন', ceo: true },
  vendors: { page: vendorsPage, title: 'ভ্যান্ডর ও রেট', ceo: true },
  services: { page: servicesPage, title: 'সার্ভিস ও খরচ', ceo: true },
  activity: { page: activityPage, title: 'অ্যাক্টিভিটি লগ', ceo: true },
  team: { page: myTeamPage, title: 'আমার টিম' },
  tasks: { page: tasksPage, title: 'টাস্ক ও নোট' },
  settings: { page: settingsPage, title: 'সেটিংস' },
  expense: { page: expensePage, title: 'খরচ' },
  print: { page: printPage, title: 'মাসিক PDF রিপোর্ট', ceo: true, bare: true },
  invoice: { page: invoicePage, title: 'ইনভয়েস', bare: true },
};

// Side menu: a few everyday links on top, the rest in folding groups (only the open group shows its links).
// Each group: [title, icon, links]; a group with no title is always open.
function navFor() {
  const r = S.user.role;
  const L = (h, ic, lbl, extra = '') => ({ h, ic, lbl, extra });
  if (r === 'ceo') return [
    ['', '', [L('', 'home', 'ওভারভিউ'), L('ai', 'spark', 'CEO AI'), L('approvals', 'inbox', 'অ্যাপ্রুভাল', 'approvals'), L('dollars', 'dollar', 'ডলার টপ-আপ'), L('tasks', 'check', 'টাস্ক ও নোট', 'tasks')]],
    ['সেলস', 'sales', [L('sales', 'sales', 'সব সেলস'), L('clients', 'users', 'ক্লায়েন্ট'), L('retention', 'undo', 'পুরোনো ক্লায়েন্ট'), L('leads', 'funnel', 'লিড রুম'), L('sms', 'send', 'SMS রুম'), L('payments', 'card', 'পেমেন্ট'), L('refunds', 'undo', 'রিফান্ড রুম'), L('reconcile', 'checkCircle', 'মিলিয়ে দেখুন')]],
    ['টিম ও পুরস্কার', 'trophy', [L('offers', 'gift', 'অফার'), L('awards', 'award', 'সম্মাননা'), L('targets', 'target', 'টার্গেট ও বোনাস')]],
    ['হিসাব', 'wallet', [L('ledger', 'banknote', 'লেজার'), L('expense', 'receipt', 'খরচ', 'expense'), L('budget', 'wallet', 'মার্কেটিং বাজেট'), L('reports', 'report', 'রিপোর্টিং রুম'), L('print', 'print', 'PDF রিপোর্ট')]],
    ['সেটআপ', 'gear', [L('teams', 'team', 'টিম ও লগইন'), L('vendors', 'dollar', 'ভ্যান্ডর ও রেট'), L('services', 'tag', 'সার্ভিস ও খরচ'), L('activity', 'activity', 'অ্যাক্টিভিটি লগ'), L('settings', 'gear', 'সেটিংস')]],
  ];
  if (r === 'accounts') return [
    ['', '', [L('', 'home', 'ওভারভিউ'), L('payments', 'card', 'পেমেন্ট ভেরিফাই', 'payments'), L('dollars', 'dollar', 'ডলার টপ-আপ'), L('tasks', 'check', 'টাস্ক ও নোট', 'tasks')]],
    ['হিসাব', 'wallet', [...(S.settings && S.settings.ledgerAccess ? [L('ledger', 'banknote', 'লেজার')] : []), L('sales', 'sales', 'সব সেলস'), L('reconcile', 'checkCircle', 'মিলিয়ে দেখুন'), L('clients', 'users', 'ক্লায়েন্ট'), L('refunds', 'undo', 'রিফান্ড রুম'), L('targets', 'target', 'বোনাস'), L('budget', 'wallet', 'বাজেট'), L('expense', 'receipt', 'খরচ ও ভ্যান্ডর', 'expense')]],
    ['টিম ও পুরস্কার', 'trophy', [L('offers', 'gift', 'অফার'), L('awards', 'award', 'সম্মাননা')]],
    ['', '', [L('settings', 'gear', 'সেটিংস')]],
  ];
  return [
    ['', '', [L('', 'home', 'ড্যাশবোর্ড'), L('sales', 'sales', 'সেলস'), L('dollars', 'dollar', 'ডলার রিকোয়েস্ট'), L('leads', 'funnel', 'লিড রুম'), L('tasks', 'check', 'টাস্ক ও নোট', 'tasks')]],
    ['ক্লায়েন্ট', 'users', [L('clients', 'users', 'ক্লায়েন্ট'), L('sms', 'send', 'SMS রুম'), L('refunds', 'undo', 'রিফান্ড')]],
    ['টিম ও পুরস্কার', 'trophy', [L('offers', 'gift', 'অফার'), L('awards', 'award', 'সম্মাননা'), L('targets', 'target', 'টার্গেট ও বোনাস'), L('team', 'team', 'টিম ও প্রোফাইল')]],
    ['হিসাব', 'wallet', [L('expense', 'receipt', 'খরচ ও ভ্যান্ডর'), L('budget', 'wallet', 'বাজেট ও বার্ন'), L('reports', 'report', 'রিপোর্টিং রুম')]],
    ['', '', [L('settings', 'gear', 'সেটিংস')]],
  ];
}
const SEC_KEY = 'mst.navOpen';
const secOpen = () => { try { return JSON.parse(localStorage.getItem(SEC_KEY) || '{}'); } catch { return {}; } };
function navHtml() {
  const open = secOpen();
  const link = (l) => `<a href="#/${l.h}" data-nav="${l.h}" data-tip="${l.lbl}">${icon(l.ic)}<span class="lbl">${l.lbl}</span>${l.extra ? `<span class="badge hide" data-badge="${l.extra}"></span>` : ''}</a>`;
  return navFor().map(([g, gi, links], i) => {
    if (!g) return `<div class="nav-plain">${links.map(link).join('')}</div>`;
    const id = 's' + i;
    return `<div class="nav-sec ${open[g] ? 'open' : ''}" data-sec="${esc(g)}"><button type="button" class="nav-sh" data-act="navSec" aria-expanded="${open[g] ? 'true' : 'false'}" aria-controls="${id}" data-tip="${g}">${icon(gi)}<span class="lbl">${g}</span><span class="nav-n">${links.length}</span>${icon('chevDown', 'ico nav-chev')}</button>
      <div class="nav-sb" id="${id}"><div class="nav-si">${links.map(link).join('')}</div></div></div>`;
  }).join('');
}
// open the group that holds the current page (so the highlighted link is always visible)
function openActiveSec() {
  const a = document.querySelector('.sidebar .nav-sec a.active'); if (!a) return;
  const sec = a.closest('.nav-sec'); if (sec && !sec.classList.contains('open')) { sec.classList.add('open'); sec.querySelector('.nav-sh').setAttribute('aria-expanded', 'true'); }
}
const RAIL_KEY = 'mst.rail';
function applyRail(on) { document.documentElement.toggleAttribute('data-rail', !!on); }
function setMode(theme) {
  const p = { ...(S.user.prefs || {}), theme }; S.user.prefs = p; applyPrefs(p); syncModeSeg();
  put('/api/me/prefs', p).catch(() => {});
}
// Rail mode: labels are hidden, so show the name in a small bubble beside the icon (fixed, so the menu's scroll can't clip it)
function wireRailTips() {
  if (document._railTips) return; document._railTips = true;
  let tip = null;
  const hide = () => { if (tip) { tip.remove(); tip = null; } };
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest('.sidebar [data-tip]');
    if (!t || !document.documentElement.hasAttribute('data-rail') || window.innerWidth <= 860) return hide();
    if (!tip) { tip = document.createElement('div'); tip.className = 'sb-tip'; document.body.appendChild(tip); }
    tip.textContent = t.dataset.tip; const r = t.getBoundingClientRect();
    tip.style.top = `${r.top + r.height / 2}px`; tip.style.left = `${r.right + 12}px`;
  });
  document.addEventListener('scroll', hide, true);
}
function syncModeSeg() {
  const dark = document.documentElement.dataset.theme === 'dark';
  document.querySelectorAll('.sb-mode button').forEach((b) => b.classList.toggle('on', (b.dataset.mode === 'dark') === dark));
}

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [p, q] = h.split('?');
  const parts = p.split('/');
  return { name: parts[0] || '', arg: parts[1] || '', query: Object.fromEntries(new URLSearchParams(q || '')) };
}

async function loadBoot() {
  const b = await get('/api/bootstrap');
  Object.assign(S, b);
  if (!S.month) S.month = b.today.slice(0, 7);
  applyPrefs(S.user.prefs || {});
  if (S.user.prefs && S.user.prefs.lang && S.user.prefs.lang !== getLang()) setLang(S.user.prefs.lang);
}
export async function reloadBoot() { await loadBoot(); }

function loginView() {
  document.documentElement.removeAttribute('data-theme');
  document.getElementById('root').innerHTML = `
  <div class="login-wrap">
    <div class="login-art">
      <div class="login-logo"><span class="wordmark"><img src="/img/logo-icon.webp" alt=""><span><b>MOAS BD</b><small>Get started with your online advertising here</small></span></span></div>
      <div><h1>সেলস, পেমেন্ট আর টার্গেট — এক জায়গায়।</h1><p style="opacity:.85;max-width:420px">প্রতিটা টিমের নিজস্ব পোর্টাল। সব ডেটা নিরাপদে CEO পোর্টালে জমা হয়।</p></div>
      <div class="small" style="opacity:.75">© MOAS BD · Sales Track</div>
    </div>
    <div class="login-box" style="position:relative">
      <div class="seg lang-switch" data-noi18n><button type="button" data-l="bn" class="${getLang() === 'bn' ? 'on' : ''}">বাংলা</button><button type="button" data-l="en" class="${getLang() === 'en' ? 'on' : ''}">English</button></div>
      <form id="loginForm" class="stack" autocomplete="on">
        <div><h1>লগইন করুন</h1><p class="muted">টিম, Accounts বা CEO আইডি দিয়ে</p></div>
        <label class="field">ইউজার আইডি<input name="username" autocomplete="username" required autocapitalize="none"></label>
        <label class="field">পাসওয়ার্ড<input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn primary" style="width:100%;height:44px">লগইন</button>
        <p class="small muted center"><a href="#" id="forgotPw">পাসওয়ার্ড ভুলে গেছেন?</a></p>
      </form>
    </div>
  </div>`;
  document.querySelectorAll('.lang-switch button').forEach((b) => b.addEventListener('click', () => { setLang(b.dataset.l); document.querySelectorAll('.lang-switch button').forEach((x) => x.classList.toggle('on', x === b)); }));
  document.getElementById('forgotPw').onclick = (e) => { e.preventDefault(); forgotModal(document.querySelector('#loginForm [name=username]').value); };
  const f = document.getElementById('loginForm');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button');
    btn.disabled = true;
    try {
      await post('/api/auth/login', formData(f));
      await loadBoot();
      location.hash = '#/';
      render();
    } catch (err) { errToast(err); } finally { btn.disabled = false; }
  };
}

function forgotModal(username) {
  modal({
    title: 'পাসওয়ার্ড ভুলে গেছেন?',
    body: `<div class="stack"><p class="small muted">আপনার ইউজার আইডি দিন। CEO-র কাছে নোটিফিকেশন যাবে, উনি নতুন পাসওয়ার্ড সেট করে আপনাকে জানাবেন।</p>
      <label class="field">ইউজার আইডি<input id="fgU" value="${esc(username || '')}" autocapitalize="none"></label></div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>CEO-কে জানান</button>',
    onMount: (m, close) => { m.querySelector('[data-ok]').onclick = async () => { const u = m.querySelector('#fgU').value.trim(); if (!u) return toast('ইউজার আইডি দিন', 'err'); try { await post('/api/auth/forgot', { username: u }); close(); toast('CEO-কে জানানো হয়েছে — নতুন পাসওয়ার্ড পেলে সেটা দিয়ে লগইন করুন', 'ok', 6000); } catch (err) { errToast(err); } }; },
  });
}
function changePwModal() {
  modal({
    title: 'পাসওয়ার্ড বদলান',
    body: `<form id="cpw" class="stack">
      <label class="field">বর্তমান পাসওয়ার্ড<input type="password" name="current" autocomplete="current-password" required></label>
      <label class="field">নতুন পাসওয়ার্ড <span class="hint">অন্তত ৪ অক্ষর</span><input type="password" name="next" autocomplete="new-password" required></label>
      <label class="field">আবার নতুন পাসওয়ার্ড<input type="password" name="again" autocomplete="new-password" required></label>
      <label class="row small"><input type="checkbox" id="cpwShow" style="width:auto"> পাসওয়ার্ড দেখান</label></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>বদলান</button>',
    onMount: (m, close) => {
      m.querySelector('#cpwShow').onchange = (e) => m.querySelectorAll('#cpw input[name]').forEach((i) => { i.type = e.target.checked ? 'text' : 'password'; });
      m.querySelector('[data-ok]').onclick = async () => {
        const d = formData(m.querySelector('#cpw'));
        if (d.next !== d.again) return toast('দুইবার একই নতুন পাসওয়ার্ড দিন', 'err');
        try { await put('/api/me/password', { current: d.current, next: d.next }); close(); toast('পাসওয়ার্ড বদলানো হয়েছে ✓', 'ok'); } catch (err) { errToast(err); }
      };
    },
  });
}
let shellMounted = false;
function shell() {
  const team = myTeam();
  const r = S.user.role;
  const nav = navHtml();
  const sub = r === 'ceo' ? 'CEO পোর্টাল' : r === 'accounts' ? 'Accounts পোর্টাল' : esc(team ? team.name : '');
  document.getElementById('root').innerHTML = `
  <div class="app">
    <aside class="sidebar" id="sidebar">
      <div class="brand"><img class="brand-logo" src="/img/logo-icon.webp" alt=""><div class="brand-text"><div class="brand-name">MOAS BD</div><div class="brand-sub">${sub}</div></div>
        <button type="button" class="sb-rail" data-act="rail" title="মেনু ছোট / বড় করুন" aria-label="মেনু ছোট বা বড় করুন">${icon('chevLeft')}</button></div>
      <div class="lb-slot" id="lbSide"></div>
      <nav class="nav">${nav}</nav>
      <div class="sb-foot">
        ${S.user.role !== 'ceo' && (S.settings.look || {}).lock ? '' : `<div class="sb-mode" role="group" aria-label="লাইট বা ডার্ক"><button type="button" data-mode="light" data-act="mode" data-tip="লাইট">${icon('sun')}<span class="lbl">লাইট</span></button><button type="button" data-mode="dark" data-act="mode" data-tip="ডার্ক">${icon('moon')}<span class="lbl">ডার্ক</span></button></div>`}
        <div class="sb-user"><span class="sb-av">${esc((S.user.name || '?').trim().charAt(0).toUpperCase())}</span><div class="sb-who"><b>${esc(S.user.name || '')}</b><small>${r === 'ceo' ? 'CEO' : r === 'accounts' ? 'Accounts' : 'টিম লগইন'}${S.user.username ? ' · ' + esc(S.user.username) : ''}</small></div><button type="button" class="sb-out" data-act="logout" title="লগআউট" aria-label="লগআউট" data-tip="লগআউট">${icon('logout')}</button></div>
      </div>
      <div class="sidebar-foot nav"><a href="#" data-act="logout">${icon('logout')}<span class="lbl">লগআউট</span></a></div>
    </aside>
    <div class="main">
      <header class="topbar no-print">
        <button class="btn ghost icon menu-btn" data-act="menu" aria-label="মেনু">${icon('menu')}</button>
        <div class="tt-wrap grow"><div class="title" id="pageTitle"></div><small class="tb-dm">${todayLabel()}</small></div>
        <span class="tb-date" title="আজ">${icon('calendar')}<span class="tb-dl">${todayLabel()}</span><span class="tb-ds">${todayLabel(true)}</span></span>
        <label class="mchip" title="মাস"><span id="monthChip">${monthChipText(S.month)}</span><input type="month" id="monthPick" value="${S.month}" style="width:auto;height:36px"></label>
        ${isStaff() ? `<select id="teamPick" class="hide-m" style="width:auto;height:36px">${teamOptions(S.team)}</select>` : ''}
        ${r !== 'accounts' ? `<button class="btn primary hide-m" data-act="newSale">${icon('plus')} নতুন সেল</button>` : ''}
        <div class="rel tb-chat"><button class="btn icon" data-act="chat" aria-label="টিম চ্যাট" title="টিম চ্যাট">${icon('chat')}</button><span class="badge hide" data-chat-badge style="position:absolute;top:-6px;right:-6px"></span></div>
        <div class="rel"><button class="btn icon" data-act="alerts" aria-label="নোটিফিকেশন">${icon('bell')}</button><span class="badge hide" id="alertBadge" style="position:absolute;top:-6px;right:-6px"></span><div class="menu hide" id="alertMenu"></div></div>
      </header>
      <main class="content" id="view"></main>
    </div>
  </div>
  ${dockHtml()}`;
  const root = document.getElementById('root');
  // Bind the shell's click handlers ONCE. The shell is rebuilt after full-screen pages (invoice view);
  // binding again stacked a second listener, so the bell opened and closed on one tap and "নতুন সেল" opened twice.
  if (!root._shellBound) { root._shellBound = true; bind(root, {
    myPw: () => changePwModal(),
    logout: async () => { await post('/api/auth/logout'); Object.keys(sessionStorage).filter((k) => k.startsWith('mst.offerPop.')).forEach((k) => sessionStorage.removeItem(k)); S.user = null; S.liveOffer = null; stopLiveFeed(); stopChat(); stopDollarWatch(); shellMounted = false; location.hash = '#/login'; render(); },
    menu: () => toggleSidebar(),
    navSec: (b) => {
      const sec = b.closest('.nav-sec'); if (document.documentElement.hasAttribute('data-rail') && window.innerWidth > 860) { applyRail(false); try { localStorage.setItem(RAIL_KEY, '0'); } catch { /* */ } }
      const open = !sec.classList.contains('open'); sec.classList.toggle('open', open); b.setAttribute('aria-expanded', String(open));
      const st = secOpen(); st[sec.dataset.sec] = open; try { localStorage.setItem(SEC_KEY, JSON.stringify(st)); } catch { /* */ }
    },
    rail: () => { const on = !document.documentElement.hasAttribute('data-rail'); applyRail(on); try { localStorage.setItem(RAIL_KEY, on ? '1' : '0'); } catch { /* */ } },
    mode: (b) => setMode(b.dataset.mode),
    newSale: () => openSaleForm({ onSaved: () => { refreshLeaderboard(); render(); } }),
    chat: () => openChat(),
    alerts: () => { const m = document.getElementById('alertMenu'); m.classList.toggle('hide'); if (!m.classList.contains('hide')) loadAlerts(); },
  }); }
  document.getElementById('monthPick').onchange = (e) => { if (!e.target.value) return; S.month = e.target.value; const mc = document.getElementById('monthChip'); if (mc) mc.textContent = monthChipText(S.month); localStorage.setItem('mst.month', S.month); render(); };
  const tp = document.getElementById('teamPick');
  if (tp) tp.onchange = (e) => { S.team = e.target.value; render(); };
  renderDock(navFor().flatMap(([, , links]) => links).map((l) => ({ h: l.h, ic: l.ic, lbl: l.lbl.replace(/ ও .*$/, '') })), dockRun);
  try { applyRail(localStorage.getItem(RAIL_KEY) === '1'); } catch { /* */ }
  wireRailTips();
  syncModeSeg();
  if (!document._alertsOutside) { document._alertsOutside = true; document.addEventListener('click', (e) => { if (!e.target.closest('.rel')) { const m = document.getElementById('alertMenu'); if (m) m.classList.add('hide'); } }); }
  shellMounted = true;
}
// what the phone tab bar's + button does
async function dockRun(k) {
  try {
    if (k === '_menu') return toggleSidebar();
    if (k === 'sale') return openSaleForm({ onSaved: () => { refreshLeaderboard(); render(); } });
    if (k === 'expense') return await quickExpense();
    if (k === 'dollar') return dollarRequest();
    if (k === 'credit') return await quickLedgerEntry('in');
    if (k === 'debit') return await quickLedgerEntry('out');
    if (k === 'task') { location.hash = '#/tasks'; return; }
  } catch (e) { toast(e.message || 'খোলা গেল না', 'err'); }
}
// phone top bar: the month as a short chip ("ডিসে ২০২৬")
function monthChipText(m) {
  const M = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রি', 'মে', 'জুন', 'জুলা', 'আগ', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'];
  const [y, mo] = String(m || '').split('-').map(Number); if (!y) return 'মাস';
  return `${M[mo - 1]} ${String(y).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d])}`;
}
function toggleSidebar(force) {
  const sb = document.getElementById('sidebar');
  if (!sb) return;
  const open = force != null ? force : !sb.classList.contains('open');
  if (window.innerWidth > 860) { sb.classList.remove('open'); const sc = document.querySelector('.scrim'); if (sc) sc.remove(); return; } // desktop: always fixed
  sb.classList.toggle('open', open);
  let scrim = document.querySelector('.scrim');
  if (open) {
    if (!scrim) {
      scrim = document.createElement('div'); scrim.className = 'scrim';
      scrim.onclick = () => toggleSidebar(false);
      scrim.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false }); // the page behind must not move
      document.body.appendChild(scrim); requestAnimationFrame(() => scrim.classList.add('on'));
    }
    lockScroll();
    wireSidebarSwipe(sb);
  } else {
    if (scrim) { scrim.classList.remove('on'); setTimeout(() => scrim.remove(), 250); }
    if (!document.querySelector('.overlay')) unlockScroll(true);
  }
}
// Swipe the side menu to the left to close it (like iPhone apps)
function wireSidebarSwipe(sb) {
  if (sb._swipe) return; sb._swipe = true;
  let x0 = null; let y0 = 0; let dx = 0;
  sb.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; }, { passive: true });
  sb.addEventListener('touchmove', (e) => {
    if (x0 == null) return;
    dx = e.touches[0].clientX - x0; const dy = e.touches[0].clientY - y0;
    if (Math.abs(dy) > Math.abs(dx)) { x0 = null; sb.style.transform = ''; return; } // vertical = scrolling the menu
    if (dx < 0) { sb.style.transition = 'none'; sb.style.transform = `translateX(${dx}px)`; }
  }, { passive: true });
  sb.addEventListener('touchend', () => {
    sb.style.transition = ''; sb.style.transform = '';
    if (x0 != null && dx < -70) toggleSidebar(false);
    x0 = null;
  });
}

// ---- Tab bar: a soft water drop appears under the finger while touching (slide across to switch), then fades ----
function moveNavDrop() { /* active tab is shown by colour only; the drop is touch feedback */ }
function wireBottomNav() {
  const nav = document.querySelector('.bottom-nav'); if (!nav || nav._wired) return; nav._wired = true;
  const items = () => [...nav.querySelectorAll('a')];
  nav.style.setProperty('--n', items().length);
  const at = (x) => { const r = nav.getBoundingClientRect(); const n = items().length; return Math.max(0, Math.min(n - 1, Math.floor(((x - r.left) / r.width) * n))); };
  let drag = null;
  const show = (i) => { const a = items()[i]; nav.style.setProperty('--i', i); nav.classList.toggle('touching', !!a && !a.classList.contains('fab')); };
  nav.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, i: at(e.clientX), moved: false }; show(drag.i); });
  nav.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerType === 'mouse') return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) < 12) return;
    drag.moved = true; const i = at(e.clientX); if (i !== drag.i) { drag.i = i; show(i); }
  });
  const end = () => {
    if (!drag) return; const d = drag; drag = null;
    setTimeout(() => nav.classList.remove('touching'), 180);
    if (d.moved) { const a = items()[d.i]; if (a && !a.classList.contains('fab') && !a.dataset.act) a.click(); }
  };
  nav.addEventListener('pointerup', end); nav.addEventListener('pointercancel', () => { drag = null; nav.classList.remove('touching'); });
  nav.addEventListener('pointerleave', () => { if (drag && !drag.moved) { drag = null; nav.classList.remove('touching'); } });
}

async function loadAlerts() {
  try {
    const list = await get('/api/alerts');
    const badge = document.getElementById('alertBadge');
    const menu = document.getElementById('alertMenu');
    if (!badge) return;
    const n = list.filter((a) => a.type !== 'success').length;
    badge.textContent = n; badge.classList.toggle('hide', !n);
    const cls = { warn: 'warn', danger: 'bad', info: 'info', success: 'good', reward: 'good' };
    menu.innerHTML = list.length ? list.map((a) => `<a class="item" href="${a.link}"><span class="dot" style="margin-top:7px;background:var(--${cls[a.type] || 'info'})"></span><span>${esc(a.text)}</span></a>`).join('')
      : '<div class="item muted">সব ঠিক আছে — নতুন কিছু নেই ✓</div>';
    // Same page as now → hashchange won't fire, so re-render by hand (it looked like the tap did nothing).
    menu.querySelectorAll('a').forEach((a) => a.addEventListener('click', (e) => { menu.classList.add('hide'); if (a.getAttribute('href') === location.hash) { e.preventDefault(); render(); } }));
    const tk = list.find((a) => a.link === '#/tasks');
    const counts = { approvals: list.filter((a) => a.link === '#/approvals').length, payments: list.filter((a) => a.link.startsWith('#/payments')).length, tasks: tk ? Number((tk.text.match(/\d+/) || [0])[0]) : 0, expense: (() => { const x = list.find((a) => a.link.startsWith('#/expense')); return x ? Number((x.text.match(/\d+/) || [0])[0]) : 0; })() };
    document.querySelectorAll('[data-badge]').forEach((b) => { const c = counts[b.dataset.badge]; b.textContent = c; b.classList.toggle('hide', !c); });
  } catch { /* ignore */ }
}

let renderSeq = 0;
export async function render() {
  const seq = ++renderSeq;
  const { name, arg, query } = parseHash();
  if (!S.user) {
    try { await loadBoot(); } catch { return loginView(); }
  }
  if (name === 'login') { location.hash = '#/'; return; }
  const def = ROUTES[name] || ROUTES[''];
  if ((def.ceo && !isCeo()) || (def.staff && !isStaff()) || (def.ledger && !(isCeo() || (S.user && S.user.role === 'accounts' && S.settings && S.settings.ledgerAccess)))) { location.hash = '#/'; return; }
  if (def.bare) {
    shellMounted = false;
    const root = document.getElementById('root');
    root.innerHTML = '<main class="content" id="view" style="margin:0 auto"></main>';
    const view = document.getElementById('view');
    try { await def.page(view, { arg, query }); if (view._bindTo) view._bindTo(view); wireCharts(view); } catch (e) { view.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
    return;
  }
  if (!shellMounted || !document.getElementById('view')) shell();
  document.getElementById('pageTitle').innerHTML = `${esc(def.title)}<span class="pt-m"> · ${esc(monthName(S.month))}</span>`;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
  openActiveSec(); syncModeSeg();
  moveNavDrop(); syncDock();
  { const am = document.getElementById('alertMenu'); if (am) am.classList.add('hide'); }

  const mp = document.getElementById('monthPick'); if (mp && mp.value !== S.month) mp.value = S.month; const mc = document.getElementById('monthChip'); if (mc) mc.textContent = monthChipText(S.month);
  toggleSidebar(false);
  const view = document.getElementById('view');
  view.innerHTML = '<div class="card empty">লোড হচ্ছে…</div>';
  try {
    const fresh = document.createElement('div');
    await def.page(fresh, { arg, query, rerender: render });
    if (seq !== renderSeq) return;
    const fresh2 = view.cloneNode(false); // drop listeners left by the previous page
    view.replaceWith(fresh2);
    fresh2.replaceChildren(...fresh.childNodes);
    if (fresh._bindTo) fresh._bindTo(fresh2);
    wireCharts(fresh2);
    if (name === '') { const slot = document.createElement('div'); slot.className = 'lb-mobile'; fresh2.prepend(slot); mountLeaderboard(slot); }
    if (name === '' && S.liveOffer) { const os = document.createElement('div'); os.className = 'of-slot'; fresh2.prepend(os); mountOfferWidget(os); }
  } catch (e) {
    if (seq !== renderSeq) return;
    document.getElementById('view').innerHTML = `<div class="card empty"><div class="big">⚠️</div>${esc(e.message)}</div>`;
  }
  loadAlerts();
  mountLeaderboard(document.getElementById('lbSide'));
  markNav(); syncDock(); showOfferPopup(); startOfferWatcher(); flushCeleb(); startLiveFeed(); startChat(); startDollarWatch(); showNewYear();
}

// New page → close any open pop-up (it would otherwise float over the next page)
window.addEventListener('hashchange', () => { document.querySelectorAll('.overlay').forEach((o) => o.remove()); unlockScroll(false); window.scrollTo(0, 0); render(); });
// New notifications show up without a reload (every 60s while the tab is open and visible).
setInterval(() => { if (S.user && !document.hidden && document.getElementById('alertBadge')) loadAlerts(); }, 60000);
window.addEventListener('mst:refresh', () => { refreshLeaderboard(); render(); });
// An offer was created / ended / edited → refresh the "live offer" flag, then redraw
window.addEventListener('mst:offers', async () => {
  try { const c = await get('/api/offers/current'); S.liveOffer = c ? { _id: c._id, title: c.title, endAt: c.endAt, startAt: c.startAt, poster: c.poster } : null; } catch { /* ignore */ }
  markNav(); render();
});
initI18n();
render().catch((e) => { console.error(e); toast(e.message, 'err'); });

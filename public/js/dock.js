// Phone tab bar — an iOS-style floating dock. The highlight slides to the tab you tap.
// Middle button: CEO → new expense, team → new sale (long-press to change it).
// Long-press any tab to choose which pages sit in the dock. Saved on this phone.
import { S, esc, icon, modal, toast } from './ui.js';

const KEY = () => `mst.dock.${S.user ? S.user._id : ''}`;
const load = () => { try { return JSON.parse(localStorage.getItem(KEY()) || '{}'); } catch { return {}; } };
const save = (o) => { try { localStorage.setItem(KEY(), JSON.stringify(o)); } catch { /* storage off */ } };

// what the middle + can do
export const ACTIONS = {
  sale: { lbl: 'নতুন সেল', ic: 'sales', who: (r) => r !== 'accounts' },
  expense: { lbl: 'নতুন খরচ', ic: 'receipt', who: () => true },
  dollar: { lbl: 'ডলার রিকোয়েস্ট', ic: 'dollar', who: () => true },
  credit: { lbl: 'লেজারে জমা (ক্রেডিট)', ic: 'banknote', who: (r) => r === 'ceo' || (r === 'accounts' && S.settings.ledgerAccess) },
  debit: { lbl: 'লেজারে খরচ (ডেবিট)', ic: 'banknote', who: (r) => r === 'ceo' || (r === 'accounts' && S.settings.ledgerAccess) },
  task: { lbl: 'নতুন টাস্ক', ic: 'check', who: () => true },
};
const defCenter = (r) => (r === 'team' ? 'sale' : 'expense');
const defTabs = (r) => (r === 'accounts' ? ['', 'payments', 'dollars', '_more'] : ['', 'sales', 'dollars', '_more']);

let opts = { pages: [], run: () => {} };
export function dockHtml() { return '<nav class="dock no-print" id="dock" aria-label="মেনু"></nav>'; }

// pages: [{h, ic, lbl}] that this login may open; run(action) does the middle button's job
export function renderDock(pages, run) {
  opts = { pages, run };
  const nav = document.getElementById('dock'); if (!nav) return;
  const r = S.user.role; const st = load();
  const avail = new Map([...pages.map((p) => [p.h, p]), ['_more', { h: '_more', ic: 'menu', lbl: 'আরও' }]]);
  let tabs = (st.tabs || defTabs(r)).filter((h) => avail.has(h));
  defTabs(r).forEach((h) => { if (tabs.length < 4 && !tabs.includes(h) && avail.has(h)) tabs.push(h); });
  tabs = tabs.slice(0, 4);
  const center = ACTIONS[st.center] && ACTIONS[st.center].who(r) ? st.center : defCenter(r);
  const tab = (h) => { const p = avail.get(h); return `<a href="${h === '_more' ? '#' : '#/' + h}" class="dk-t" draggable="false" ${h === '_more' ? 'data-dk="more"' : `data-nav="${h}"`}>${icon(p.ic)}<span>${esc(p.lbl)}</span></a>`; };
  nav.innerHTML = `<i class="dk-ind" aria-hidden="true"></i>${tabs.slice(0, 2).map(tab).join('')}
    <button type="button" class="dk-fab" data-dk="fab" aria-label="${esc(ACTIONS[center].lbl)}" title="${esc(ACTIONS[center].lbl)} — চেপে ধরে বদলান">${icon('plus')}</button>
    ${tabs.slice(2).map(tab).join('')}`;
  nav.dataset.center = center;
  document.body.classList.toggle('dock-nomore', !tabs.includes('_more'));
  wire(nav);
  syncDock();
}

// Move the glass highlight under the active tab (called after every page change)
export function syncDock() {
  const nav = document.getElementById('dock'); if (!nav || nav.classList.contains('drag')) return;
  const a = nav.querySelector('a.active'); const ind = nav.querySelector('.dk-ind');
  if (!ind) return;
  if (!a) { ind.style.opacity = '0'; return; }
  ind.style.opacity = '1';
  ind.style.width = a.offsetWidth + 'px';
  ind.style.setProperty('--x', a.offsetLeft + 'px');
}

// iOS-style: press a tab and slide the finger — the glass lens follows the finger and lands on the tab you let go on
function wire(nav) {
  if (nav._wired) return; nav._wired = true;
  let pressT = 0; let longDone = false; let drag = null; let dragged = false;
  const tabs = () => [...nav.querySelectorAll('a.dk-t')];
  const under = (x) => { let best = null; let bd = 1e9; for (const t of tabs()) { const r = t.getBoundingClientRect(); const d = Math.abs(x - (r.left + r.width / 2)); if (d < bd) { bd = d; best = t; } } return best; };
  const place = (x) => {
    const ind = nav.querySelector('.dk-ind'); const nr = nav.getBoundingClientRect(); const w = ind.offsetWidth || 64;
    const ts = tabs(); if (!ts.length) return;
    const min = ts[0].offsetLeft; const max = ts[ts.length - 1].offsetLeft + ts[ts.length - 1].offsetWidth - w;
    ind.style.setProperty('--x', Math.max(min, Math.min(max, x - nr.left - w / 2)) + 'px');
    const t = under(x); ts.forEach((a) => a.classList.toggle('hov', a === t));
  };
  nav.addEventListener('pointerdown', (e) => {
    const t = e.target.closest('[data-dk="fab"], .dk-t'); if (!t) return;
    longDone = false; dragged = false; clearTimeout(pressT);
    pressT = setTimeout(() => { if (dragged) return; longDone = true; drag = null; nav.classList.remove('drag', 'press'); if (navigator.vibrate) navigator.vibrate(12); if (t.dataset.dk === 'fab') centerSheet(); else tabSheet(); }, 480);
    if (t.classList.contains('dk-t')) {
      drag = { x0: e.clientX, id: e.pointerId };
      nav.classList.add('press');
      const ind = nav.querySelector('.dk-ind'); ind.style.opacity = '1'; ind.style.width = t.offsetWidth + 'px';
      place(e.clientX);
    }
  });
  nav.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!dragged && Math.abs(e.clientX - drag.x0) > 6) { dragged = true; clearTimeout(pressT); nav.classList.add('drag'); try { nav.setPointerCapture(e.pointerId); } catch { /* */ } }
    if (dragged) place(e.clientX);
  });
  const end = (e, cancel) => {
    clearTimeout(pressT);
    if (!drag) return;
    const was = dragged; const t = was && !cancel ? under(e.clientX) : null;
    drag = null; nav.classList.remove('drag', 'press'); tabs().forEach((a) => a.classList.remove('hov'));
    if (t) {
      tabs().forEach((a) => a.classList.toggle('active', a === t));
      if (navigator.vibrate) navigator.vibrate(8);
      if (t.dataset.dk === 'more') { syncDock(); opts.run('_menu'); setTimeout(syncDock, 50); } else { syncDock(); location.hash = t.getAttribute('href'); }
    } else syncDock();
  };
  nav.addEventListener('pointerup', (e) => end(e, false));
  nav.addEventListener('pointercancel', (e) => end(e, true));
  nav.addEventListener('contextmenu', (e) => e.preventDefault());
  nav.addEventListener('dragstart', (e) => e.preventDefault()); // links must not start a browser drag
  nav.addEventListener('click', (e) => {
    if (longDone || dragged) { e.preventDefault(); e.stopPropagation(); longDone = false; dragged = false; return; }
    const t = e.target.closest('[data-dk]'); const a = e.target.closest('a.dk-t');
    if (t && t.dataset.dk === 'fab') { e.preventDefault(); opts.run(nav.dataset.center); return; }
    if (t && t.dataset.dk === 'more') { e.preventDefault(); opts.run('_menu'); return; }
    if (a) { // slide the highlight right away, before the page loads
      nav.querySelectorAll('a.dk-t').forEach((x) => x.classList.toggle('active', x === a)); syncDock();
      if (a.getAttribute('href') === location.hash || (a.getAttribute('href') === '#/' && (location.hash === '' || location.hash === '#/'))) { e.preventDefault(); window.dispatchEvent(new Event('mst:refresh')); }
    }
  });
  window.addEventListener('resize', syncDock);
}

function centerSheet() {
  const r = S.user.role; const cur = document.getElementById('dock').dataset.center;
  modal({
    title: 'মাঝের + বাটন',
    body: `<p class="small muted" style="margin-top:0">যেটা বাছবেন, সেটা এখনই খুলবে আর মাঝের বাটনে থেকে যাবে।</p>
      <div class="dk-sheet">${Object.entries(ACTIONS).filter(([, a]) => a.who(r)).map(([k, a]) => `<button type="button" data-k="${k}" class="${k === cur ? 'on' : ''}">${icon(a.ic)}<span>${esc(a.lbl)}</span>${k === cur ? '<em>এখন</em>' : ''}</button>`).join('')}</div>`,
    foot: '<button class="btn" data-close>বন্ধ</button>',
    onMount: (m, close) => {
      m.querySelector('.dk-sheet').onclick = (e) => {
        const b = e.target.closest('[data-k]'); if (!b) return;
        const st = load(); st.center = b.dataset.k; save(st); close();
        renderDock(opts.pages, opts.run); toast(`মাঝের বাটন এখন: ${ACTIONS[b.dataset.k].lbl}`, 'ok');
        setTimeout(() => opts.run(b.dataset.k), 250);
      };
    },
  });
}

function tabSheet() {
  const r = S.user.role; const st = load();
  const pages = [...opts.pages, { h: '_more', ic: 'menu', lbl: 'আরও (পুরো মেনু)' }];
  let pick = (st.tabs || defTabs(r)).filter((h) => pages.some((p) => p.h === h)).slice(0, 4);
  modal({
    title: 'মেনু সাজান',
    body: `<p class="small muted" style="margin-top:0">নিচের বারে ৪টা পেজ রাখতে পারবেন (মাঝে + বাটন)। যে ক্রমে চাপবেন সেই ক্রমে বসবে।</p><div class="dk-pick" id="dkPick"></div>`,
    foot: '<button class="btn" data-reset style="margin-right:auto">আগের মতো</button><button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (m, close) => {
      const box = m.querySelector('#dkPick');
      const draw = () => { box.innerHTML = pages.map((p) => { const i = pick.indexOf(p.h); return `<button type="button" data-h="${esc(p.h)}" class="${i >= 0 ? 'on' : ''}">${icon(p.ic)}<span>${esc(p.lbl)}</span>${i >= 0 ? `<em>${i + 1}</em>` : ''}</button>`; }).join(''); };
      box.onclick = (e) => { const b = e.target.closest('[data-h]'); if (!b) return; const h = b.dataset.h; const i = pick.indexOf(h); if (i >= 0) pick.splice(i, 1); else if (pick.length < 4) pick.push(h); else return toast('৪টার বেশি রাখা যাবে না — আগে একটা সরান', 'err'); draw(); };
      draw();
      m.querySelector('[data-ok]').onclick = () => { if (pick.length < 2) return toast('অন্তত ২টা বাছুন', 'err'); if (!pick.includes('_more')) toast('পুরো মেনু উপরের ☰ বাটন থেকে খোলা যাবে', ''); const s2 = load(); s2.tabs = pick; save(s2); close(); renderDock(opts.pages, opts.run); };
      m.querySelector('[data-reset]').onclick = () => { const s2 = load(); delete s2.tabs; delete s2.center; save(s2); close(); renderDock(opts.pages, opts.run); };
    },
  });
}

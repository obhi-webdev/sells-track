// লেজার — CEO's cash book. Sale payments come in and paid expenses go out by themselves; anything else
// (owner's money, loans, bank charges, transfers between accounts) the CEO adds by hand.
import { S, get, post, put, del, qs, esc, tk, icon, mount, modal, confirmBox, toast, errToast, withBusy, uploadImage, dateFmt } from '../ui.js';
import { openSaleDrawer } from './sales.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
const KIND = { bank: ['ব্যাংক', 'banknote'], mobile: ['মোবাইল ব্যাংকিং', 'phone'], cash: ['ক্যাশ', 'wallet'], other: ['অন্যান্য', 'layers'] };
const SRC = { sale: 'সেল', expense: 'খরচ রুম', manual: 'হাতে দেওয়া' };
const LS = 'mst.ledger';
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const money = (n) => tk(n);
const signed = (n) => (n < 0 ? '−' : '') + tk(Math.abs(n));
const loadState = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } };
const saveState = (s) => { try { localStorage.setItem(LS, JSON.stringify(s)); } catch { /* storage off */ } };

function rangeOf(k, start) {
  const t = new Date((S.today || iso(new Date())) + 'T00:00:00');
  const add = (n) => { const x = new Date(t); x.setDate(x.getDate() + n); return iso(x); };
  if (k === 'today') return [add(0), add(0)];
  if (k === 'week') return [add(-6), add(0)];
  if (k === 'month') return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), add(0)];
  if (k === 'last') return [iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))];
  if (k === 'all') return [start, add(0)];
  return null;
}

export async function ledgerPage(el) {
  const st = { range: 'month', account: '', dir: '', src: '', q: '', ...loadState() };
  let [from, to] = st.range === 'custom' && st.from ? [st.from, st.to] : rangeOf(st.range, '2000-01-01') || rangeOf('month');
  const L = await get('/api/ledger' + qs({ from, to, account: st.account, dir: st.dir, src: st.src, q: st.q }));
  if (!L.setup) return intro(el);
  if (st.range === 'all') { from = L.start; }
  const accName = (id) => (L.accounts.find((a) => a._id === id) || {}).name || 'অনির্ধারিত';
  const T = L.totals;
  const sel = L.accounts.find((a) => a._id === st.account);
  let box = el;

  // rows grouped by day (newest first)
  const days = []; let cur = null;
  for (const r of L.rows) { if (!cur || cur.date !== r.date) { cur = { date: r.date, rows: [], in: 0, out: 0 }; days.push(cur); } cur.rows.push(r); if (!(r.transfer && !st.account)) cur[r.dir] += r.amount; }

  const rowHtml = (r) => {
    const credit = r.dir === 'in' && !(r.transfer && !st.account); const debit = r.dir === 'out' && !(r.transfer && !st.account);
    const click = r.src === 'sale' ? `data-act="sale" data-id="${r.saleId}"` : r.src === 'manual' ? `data-act="edit" data-id="${r.entryId}"` : `data-act="exp"`;
    return `<tr class="lg-r ${r.transfer ? 'tr' : ''}" ${click}>
      <td class="lg-d">${esc(r.party || r.title)}${r.party ? `<small>${esc(r.title)}</small>` : ''}
        <div class="lg-tags"><span class="lg-src ${r.src}">${r.transfer ? 'ট্রান্সফার' : r.adjust ? 'সমন্বয়' : SRC[r.src]}</span>${r.team ? `<span>${esc(r.team)}</span>` : ''}${r.ref ? `<span>${esc(r.ref)}</span>` : ''}${r.unverified ? '<span class="warn">যাচাই হয়নি</span>' : ''}${r.note && r.src !== 'sale' ? `<span class="note">${esc(r.note)}</span>` : ''}${(r.proofs || []).length ? `<span>${icon('image')} ${r.proofs.length}</span>` : ''}</div></td>
      <td class="lg-a">${esc(r.transfer && !st.account ? `${accName(r.account)} → ${esc(r.title.replace(/^ট্রান্সফার → /, ''))}` : accName(r.account))}${r.method && r.src !== 'manual' && r.method.toLowerCase() !== accName(r.account).toLowerCase() ? `<small>${esc(r.method)}</small>` : ''}</td>
      <td class="num cr">${credit ? money(r.amount) : r.transfer && !st.account ? `<span class="faint">${money(r.amount)}</span>` : ''}</td>
      <td class="num dr">${debit ? money(r.amount) : ''}</td>
      <td class="num bal ${r.bal < 0 ? 'neg' : ''}">${signed(r.bal)}</td></tr>`;
  };

  const brk = (title, list, cls) => {
    const max = Math.max(1, ...list.map((x) => x.amount));
    return `<div class="card lg-brk"><h3>${title}</h3>${list.length ? list.slice(0, 8).map((x) => `<div class="lg-bi"><span>${esc(x.name)}</span><b>${money(x.amount)}</b><i class="${cls}" style="width:${(x.amount / max) * 100}%"></i></div>`).join('') : '<p class="muted small">এই সময়ে কিছু নেই</p>'}</div>`;
  };

  mount(el, `
  <div class="page-head"><div><h1>লেজার</h1><p>${dateFmt(L.start)} থেকে শুরু · সেলের পেমেন্ট আর খরচ নিজে থেকে ঢোকে, বাকিটা নিজে দিন</p></div>
    <div class="row-gap"><button class="btn" data-act="setup">${icon('gear')} সেটআপ</button><button class="btn primary" data-act="add">${icon('plus')} নতুন এন্ট্রি</button></div></div>

  <div class="lg-bar">
    <div class="lg-seg">${[['today', 'আজ'], ['week', '৭ দিন'], ['month', 'এই মাস'], ['last', 'গত মাস'], ['all', 'শুরু থেকে'], ['custom', 'নিজে বাছুন']].map(([k, l]) => `<button type="button" data-act="range" data-r="${k}" class="${st.range === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="lg-dates ${st.range === 'custom' ? '' : 'hide'}"><input type="date" id="lgF" value="${from}" min="${L.start}"><span>–</span><input type="date" id="lgT" value="${to}"><button class="btn sm" data-act="custom">দেখুন</button></div>
  </div>

  ${L.unmapped.length ? `<div class="lg-warn">${icon('alert')}<div><b>${L.unmapped.length}টা পেমেন্ট মাধ্যম কোনো অ্যাকাউন্টে বসানো নেই</b> — ${esc(L.unmapped.map((x) => x.method).join(', '))}। এগুলোর টাকা "অনির্ধারিত" ঘরে যাচ্ছে।</div><button class="btn sm" data-act="setup">ঠিক করুন</button></div>` : ''}

  <div class="lg-sum">
    <div><small>শুরুর ব্যালেন্স</small><b>${signed(T.open)}</b><span>${dateFmt(from)}</span></div>
    <div class="in"><small>জমা · ক্রেডিট</small><b>+${money(T.in)}</b><span>সেল ${money(T.sales)}${T.manualIn ? ` · হাতে ${money(T.manualIn)}` : ''}</span></div>
    <div class="out"><small>খরচ · ডেবিট</small><b>−${money(T.out)}</b><span>খরচ রুম ${money(T.expenses)}${T.manualOut ? ` · হাতে ${money(T.manualOut)}` : ''}</span></div>
    <div class="close"><small>শেষ ব্যালেন্স</small><b>${signed(T.close)}</b><span>${dateFmt(to)} · নিট ${T.in - T.out >= 0 ? '+' : '−'}${money(Math.abs(T.in - T.out))}</span></div>
  </div>

  <div class="lg-accs">
    <button type="button" class="lg-acc ${st.account ? '' : 'on'}" data-act="acc" data-id=""><div class="lg-ah"><span class="lg-ai">${icon('layers')}</span><span>সব অ্যাকাউন্ট</span></div><b>${signed(T.close)}</b><small>${L.accounts.length}টা অ্যাকাউন্ট</small></button>
    ${L.accounts.map((a) => `<button type="button" class="lg-acc ${st.account === a._id ? 'on' : ''} ${a.virtual ? 'virt' : ''}" data-act="acc" data-id="${a._id}">
      <div class="lg-ah"><span class="lg-ai">${icon((KIND[a.kind] || KIND.other)[1])}</span><span>${esc(a.name)}</span>${a.number ? `<em>${esc(a.number)}</em>` : ''}</div>
      <b class="${a.close < 0 ? 'neg' : ''}">${signed(a.close)}</b>
      <small><span class="in">+${money(a.in)}</span> <span class="out">−${money(a.out)}</span></small>
      ${a.virtual ? '<small class="warn">মাধ্যম বসানো বাকি</small>' : `<small class="lg-chk" data-act="check" data-id="${a._id}">${a.lastCheck ? (Math.abs(a.lastCheck.diff) < 1 ? `${icon('check')} মিলেছে ${dateFmt(a.lastCheck.date)}` : `${icon('alert')} ${signed(a.lastCheck.diff)} পার্থক্য · ${dateFmt(a.lastCheck.date)}`) : 'ব্যালেন্স মিলান'}</small>`}
    </button>`).join('')}
  </div>

  <div class="card lg-book">
    <div class="lg-tools">
      <div class="lg-tabs">${[['', 'সব'], ['in', 'জমা'], ['out', 'খরচ']].map(([k, l]) => `<button type="button" data-act="dir" data-d="${k}" class="${st.dir === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <select id="lgSrc"><option value="">সব উৎস</option>${Object.entries(SRC).map(([k, l]) => `<option value="${k}" ${st.src === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="search">${icon('search')}<input id="lgQ" placeholder="নাম, TrxID বা খাত খুঁজুন" value="${esc(st.q)}"></div>
      <button class="btn sm" data-act="csv">${icon('download')} CSV</button><button class="btn sm" data-act="print">${icon('print')} প্রিন্ট</button>
    </div>
    ${sel ? `<div class="lg-selh">${esc(sel.name)} · শুরুর ব্যালেন্স ${signed(sel.open)} → শেষ ${signed(sel.close)}</div>` : ''}
    <div class="table-wrap"><table class="lg-t"><thead><tr><th>বিবরণ</th><th>অ্যাকাউন্ট</th><th class="num">ক্রেডিট (জমা)</th><th class="num">ডেবিট (খরচ)</th><th class="num">ব্যালেন্স</th></tr></thead>
      <tbody>${days.map((d) => `<tr class="lg-day"><td colspan="2">${dateFmt(d.date)}</td><td class="num">${d.in ? '+' + money(d.in) : ''}</td><td class="num">${d.out ? '−' + money(d.out) : ''}</td><td></td></tr>${d.rows.map(rowHtml).join('')}`).join('') || `<tr><td colspan="5" class="lg-empty">${st.q || st.dir || st.src ? 'এই খোঁজে কিছু পাওয়া যায়নি' : 'এই সময়ে কোনো লেনদেন নেই'}</td></tr>`}</tbody></table></div>
    ${L.total > L.rows.length ? `<p class="small muted lg-more">সবচেয়ে নতুন ${L.rows.length}টা দেখাচ্ছে (মোট ${L.total}টা) — সময় ছোট করে বাকিগুলো দেখুন</p>` : ''}
  </div>

  <div class="lg-brks">${brk('জমা কোথা থেকে', L.inBy, 'in')}${brk('খরচ কোথায় গেল', L.outBy, 'out')}</div>`, {
    range: (b) => { st.range = b.dataset.r; if (st.range === 'custom') { box.querySelector('.lg-dates').classList.remove('hide'); box.querySelectorAll('.lg-seg button').forEach((x) => x.classList.toggle('on', x === b)); return; } save(); },
    custom: () => { const f = box.querySelector('#lgF').value; const t = box.querySelector('#lgT').value; if (!f || !t || t < f) return toast('তারিখ ঠিক করুন', 'err'); Object.assign(st, { range: 'custom', from: f, to: t }); save(); },
    acc: (b) => { st.account = b.dataset.id; save(); },
    check: (b) => checkModal(L.accounts.find((a) => a._id === b.dataset.id)),
    dir: (b) => { st.dir = b.dataset.d; save(); },
    add: () => entryModal(L),
    edit: async (b) => { const r = L.rows.find((x) => x.entryId === b.dataset.id); entryModal(L, r); },
    sale: (b) => openSaleDrawer(b.dataset.id),
    exp: () => { location.hash = '#/expense'; },
    setup: () => setupModal(),
    csv: () => csv(L, from, to, accName),
    print: () => printBook(L, from, to, accName, sel),
  }, (root) => {
    box = root;
    const srcSel = root.querySelector('#lgSrc'); if (srcSel) srcSel.onchange = () => { st.src = srcSel.value; save(); };
    const qi = root.querySelector('#lgQ'); let tmr;
    if (qi) {
      qi.oninput = () => { clearTimeout(tmr); tmr = setTimeout(() => { st.q = qi.value.trim(); save(); }, 500); };
      if (st.q) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }
  });
  function save() { saveState({ range: st.range, from: st.from, to: st.to, account: st.account, dir: st.dir, src: st.src, q: st.q }); refresh(); }
}

function intro(el) {
  mount(el, `
  <div class="page-head"><div><h1>লেজার</h1><p>কোম্পানির সব অ্যাকাউন্টের টাকার হিসাব এক খাতায়</p></div></div>
  <div class="card lg-intro">
    <span class="lg-ii">${icon('banknote')}</span>
    <h2>লেজার চালু করুন</h2>
    <p>কোন তারিখ থেকে হিসাব শুরু, আর সেদিন কোন অ্যাকাউন্টে কত টাকা ছিল — এটুকু দিলেই হবে। তারপর থেকে:</p>
    <ul><li>${icon('check')} টিম সেল এন্ট্রি দিলে পেমেন্টের টাকা নিজে থেকে <b>ক্রেডিট</b> হবে</li><li>${icon('check')} খরচ রুমে খরচ দিলে নিজে থেকে <b>ডেবিট</b> হবে</li><li>${icon('check')} বাকি লেনদেন — নিজের টাকা, লোন, ব্যাংক চার্জ, এক অ্যাকাউন্ট থেকে আরেকটায় — আপনি হাতে দেবেন</li><li>${icon('check')} প্রতিটা অ্যাকাউন্টের চলতি ব্যালেন্স, দিন ধরে হিসাব, CSV আর প্রিন্ট</li></ul>
    <button class="btn primary" data-act="setup">${icon('plus')} শুরু করুন</button>
  </div>`, { setup: () => setupModal() });
}

async function setupModal() {
  const s = await get('/api/ledger/setup');
  const rows = s.accounts.map((a) => ({ ...a })); if (!rows.length) rows.push({ name: 'Cash', kind: 'cash', opening: '' }, { name: '', kind: 'bank', opening: '' });
  const map = { ...s.map };
  modal({
    title: 'লেজার সেটআপ', wide: true,
    body: `<div class="lg-setup">
      <section><h4><span>১</span> কোন তারিখ থেকে হিসাব শুরু</h4><p class="small muted">এই তারিখের আগের সেল-খরচ লেজারে আসবে না। শুরুর ব্যালেন্স হবে এই তারিখের সকালের ব্যালেন্স।</p>
        <input type="date" id="lsStart" value="${s.start || s.today}" style="max-width:220px"></section>
      <section><h4><span>২</span> অ্যাকাউন্ট আর শুরুর ব্যালেন্স</h4><p class="small muted">যেমন: City Bank, BRAC Bank, bKash Merchant, অফিস ক্যাশ।</p>
        <div id="lsAccs"></div><button type="button" class="btn sm" id="lsAdd">${icon('plus')} অ্যাকাউন্ট যোগ</button>
        <div class="lg-stot">মোট শুরুর ব্যালেন্স <b id="lsTot"></b></div></section>
      <section><h4><span>৩</span> কোন পেমেন্ট মাধ্যমের টাকা কোন অ্যাকাউন্টে যায়</h4><p class="small muted">সেল আর খরচে যে মাধ্যম লেখা হয় (bKash, Bank Transfer …), সেটার টাকা কোন অ্যাকাউন্টে উঠবে।</p>
        <div id="lsMap" class="lg-map"></div></section></div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ করুন</button>',
    onMount: (m, close) => {
      const box = m.querySelector('#lsAccs');
      const drawAccs = () => {
        box.innerHTML = rows.map((a, i) => a.del ? '' : `<div class="lg-arow" data-i="${i}">
          <input data-f="name" value="${esc(a.name || '')}" placeholder="অ্যাকাউন্টের নাম">
          <select data-f="kind">${Object.entries(KIND).map(([k, [l]]) => `<option value="${k}" ${a.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input data-f="number" value="${esc(a.number || '')}" placeholder="শেষ ৪ ডিজিট (ঐচ্ছিক)">
          <div class="lg-tkin"><em>৳</em><input data-f="opening" type="number" step="0.01" value="${a.opening === '' || a.opening == null ? '' : a.opening}" placeholder="0"></div>
          <button type="button" class="btn sm icon ghost danger" data-rm="${i}" title="সরান">${icon('trash')}</button></div>`).join('');
        tot(); drawMap();
      };
      const tot = () => { m.querySelector('#lsTot').textContent = tk(rows.filter((a) => !a.del).reduce((x, a) => x + (Number(a.opening) || 0), 0)); };
      const drawMap = () => {
        const names = rows.filter((a) => !a.del && String(a.name || '').trim()).map((a) => a.name.trim());
        m.querySelector('#lsMap').innerHTML = s.methods.length ? s.methods.map((x) => {
          const curId = map[x.key]; const curName = (rows.find((a) => a._id === curId) || {}).name || '';
          return `<label><span><b>${esc(x.method)}</b><small>${x.n ? `${x.n}টা লেনদেন` : 'এখনো ব্যবহার হয়নি'}</small></span>
            <select data-m="${esc(x.key)}"><option value="">— বাছুন —</option>${names.map((n) => `<option ${n === curName || (!curName && n.toLowerCase() === x.key) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
        }).join('') : '<p class="small muted">এখনো কোনো পেমেন্ট মাধ্যম পাওয়া যায়নি</p>';
      };
      box.oninput = (e) => { const r = e.target.closest('.lg-arow'); if (!r) return; rows[r.dataset.i][e.target.dataset.f] = e.target.value; if (e.target.dataset.f === 'opening') tot(); };
      box.onchange = (e) => { if (e.target.dataset.f === 'name') drawMap(); };
      box.onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; const a = rows[b.dataset.rm]; if (a._id) a.del = true; else rows.splice(b.dataset.rm, 1); drawAccs(); };
      m.querySelector('#lsAdd').onclick = () => { rows.push({ name: '', kind: 'bank', opening: '' }); drawAccs(); box.querySelector('.lg-arow:last-child input').focus(); };
      drawAccs();
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try {
          const start = m.querySelector('#lsStart').value; if (!start) return toast('শুরুর তারিখ দিন', 'err');
          const pick = {}; m.querySelectorAll('[data-m]').forEach((x) => { pick[x.dataset.m] = x.value; });
          const ids = {};
          for (const a of rows) {
            const name = String(a.name || '').trim();
            if (a.del) { await del('/api/ledger/accounts/' + a._id); continue; }
            if (!name) continue;
            const body = { name, kind: a.kind, number: a.number || '', opening: Number(a.opening) || 0 };
            const r = a._id ? await put('/api/ledger/accounts/' + a._id, body) : await post('/api/ledger/accounts', body);
            ids[name] = r._id;
          }
          const finalMap = {}; for (const [k, n] of Object.entries(pick)) if (n && ids[n]) finalMap[k] = ids[n];
          await put('/api/ledger/setup', { start, map: finalMap });
          toast('লেজার সেভ হয়েছে', 'ok'); close(); refresh();
        } catch (err) { errToast(err); }
      });
    },
  });
}

async function entryModal(L, cur) {
  const accs = L.accounts.filter((a) => !a.virtual && a.active !== false);
  if (!accs.length) { toast('আগে সেটআপে একটা অ্যাকাউন্ট যোগ করুন', 'err'); return setupModal(); }
  const e = cur ? { type: cur.type || (cur.transfer ? 'transfer' : cur.dir), date: cur.date, amount: cur.amount, accountId: cur.accountId || cur.account, toAccountId: cur.toAccountId, title: cur.rawTitle || '', cat: cur.cat, party: cur.party, ref: cur.ref, note: cur.note, proofs: [...(cur.proofs || [])] } : { type: 'in', date: S.today, proofs: [] };
  let type = e.type; const proofs = e.proofs;
  const accOpts = (v) => accs.map((a) => `<option value="${a._id}" ${a._id === v ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  modal({
    title: cur ? 'এন্ট্রি বদলান' : 'নতুন এন্ট্রি',
    body: `<form id="leF" class="lg-form">
      <div class="lg-type">${[['in', 'জমা', 'arrowUp'], ['out', 'খরচ', 'arrowUp'], ['transfer', 'ট্রান্সফার', 'arrowRight']].map(([k, l, ic]) => `<button type="button" data-t="${k}" class="${type === k ? 'on' : ''} ${k}">${icon(ic)} ${l}</button>`).join('')}</div>
      <label class="lg-big"><small>টাকার অংক</small><div class="lg-tkin"><em>৳</em><input name="amount" type="number" step="0.01" min="0" value="${e.amount || ''}" placeholder="0" required></div></label>
      <div class="lg-f2"><label><small>তারিখ</small><input type="date" name="date" value="${e.date}" min="${L.start}" required></label>
        <label><small id="leAccL">কোন অ্যাকাউন্টে</small><select name="accountId">${accOpts(e.accountId)}</select></label></div>
      <label class="lg-to"><small>কোন অ্যাকাউন্টে যাবে</small><select name="toAccountId">${accOpts(e.toAccountId || (accs[1] && accs[1]._id))}</select></label>
      <div class="lg-f2 lg-nt"><label><small>খাত</small><input name="cat" list="leCats" value="${esc(e.cat || '')}" placeholder="বাছুন বা লিখুন"><datalist id="leCats"></datalist></label>
        <label><small id="lePartyL">কার কাছ থেকে</small><input name="party" value="${esc(e.party || '')}" placeholder="নাম (ঐচ্ছিক)"></label></div>
      <label><small>বিবরণ</small><input name="title" value="${esc(e.title || '')}" placeholder="যেমন: ব্যাংক থেকে অফিসের জন্য তোলা"></label>
      <div class="lg-f2"><label><small>রেফ / TrxID</small><input name="ref" value="${esc(e.ref || '')}"></label><label><small>নোট</small><input name="note" value="${esc(e.note || '')}"></label></div>
      <div><small class="lg-lbl">ছবি / স্লিপ (ঐচ্ছিক)</small><div class="lg-pv" id="lePv"></div><label class="btn sm"><input type="file" accept="image/*" multiple hidden id="leFile">${icon('upload')} ছবি দিন</label></div>
    </form>`,
    foot: `${cur ? `<button class="btn danger" data-del style="margin-right:auto">${icon('trash')} বাতিল করুন</button>` : ''}<button class="btn" data-close>বন্ধ</button><button class="btn primary" data-ok>সেভ করুন</button>`,
    onMount: (m, close) => {
      const f = m.querySelector('#leF');
      const setType = (t) => {
        type = t; m.querySelectorAll('.lg-type button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
        m.querySelector('.lg-to').style.display = t === 'transfer' ? '' : 'none';
        m.querySelector('.lg-nt').style.display = t === 'transfer' ? 'none' : '';
        m.querySelector('#leAccL').textContent = t === 'in' ? 'কোন অ্যাকাউন্টে জমা' : t === 'out' ? 'কোন অ্যাকাউন্ট থেকে খরচ' : 'কোন অ্যাকাউন্ট থেকে';
        m.querySelector('#lePartyL').textContent = t === 'in' ? 'কার কাছ থেকে' : 'কাকে দেওয়া';
        m.querySelector('#leCats').innerHTML = (t === 'in' ? L.inCats : L.outCats).map((c) => `<option value="${esc(c)}">`).join('');
      };
      m.querySelector('.lg-type').onclick = (ev) => { const b = ev.target.closest('[data-t]'); if (b && !cur) setType(b.dataset.t); };
      setType(type);
      const pv = m.querySelector('#lePv');
      const draw = () => { pv.innerHTML = proofs.map((u, i) => `<span><img src="${esc(u)}" alt=""><button type="button" data-rm="${i}">${icon('x')}</button></span>`).join(''); };
      pv.onclick = (ev) => { const b = ev.target.closest('[data-rm]'); if (b) { proofs.splice(b.dataset.rm, 1); draw(); } };
      m.querySelector('#leFile').onchange = async (ev) => { for (const file of ev.target.files) { try { proofs.push(await uploadImage(file, 1800)); draw(); } catch (err) { errToast(err); } } ev.target.value = ''; };
      draw();
      const dl = m.querySelector('[data-del]');
      if (dl) dl.onclick = async () => { if (!(await confirmBox('এই এন্ট্রিটা বাতিল করবেন? লেজার থেকে সরে যাবে, অ্যাক্টিভিটি লগে থাকবে।'))) return; try { await del('/api/ledger/entries/' + cur.entryId); toast('বাতিল হয়েছে', 'ok'); close(); refresh(); } catch (err) { errToast(err); } };
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        if (!f.reportValidity()) return;
        const body = { type, date: f.date.value, amount: f.amount.value, accountId: f.accountId.value, toAccountId: f.toAccountId.value, cat: f.cat.value, party: f.party.value, title: f.title.value, ref: f.ref.value, note: f.note.value, proofs };
        try { cur ? await put('/api/ledger/entries/' + cur.entryId, body) : await post('/api/ledger/entries', body); toast('সেভ হয়েছে', 'ok'); close(); refresh(); } catch (err) { errToast(err); }
      });
    },
  });
}

function checkModal(a) {
  if (!a) return;
  modal({
    title: `${a.name} — ব্যালেন্স মিলান`,
    body: `<div class="lg-form">
      <p class="small muted">ব্যাংক স্টেটমেন্ট, অ্যাপ বা ক্যাশ গুনে আসল ব্যালেন্স লিখুন। সফটওয়্যারের হিসাবের সাথে পার্থক্য থাকলে দেখাবে।</p>
      <div class="lg-f2"><label><small>কোন দিনের শেষে</small><input type="date" id="ckD" value="${S.today}"></label>
        <label><small>আসল ব্যালেন্স</small><div class="lg-tkin"><em>৳</em><input type="number" step="0.01" id="ckA" placeholder="0"></div></label></div>
      <div class="lg-ckres" id="ckR">এখন হিসাবে আছে <b>${signed(a.close)}</b></div>
      <label class="lg-ckadj"><input type="checkbox" id="ckJ"> পার্থক্য থাকলে সেটা "সমন্বয়" এন্ট্রি হিসেবে বসিয়ে দিন</label></div>`,
    foot: '<button class="btn" data-close>বন্ধ</button><button class="btn primary" data-ok>মিলিয়ে দেখুন</button>',
    onMount: (m, close) => {
      const inp = m.querySelector('#ckA');
      inp.oninput = () => { const d = (Number(inp.value) || 0) - a.close; m.querySelector('#ckR').innerHTML = `এখন হিসাবে আছে <b>${signed(a.close)}</b>${inp.value ? ` · পার্থক্য <b class="${Math.abs(d) < 1 ? 'ok' : 'bad'}">${Math.abs(d) < 1 ? 'নেই ✓' : signed(d)}</b>` : ''}`; };
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        if (inp.value === '') return toast('আসল ব্যালেন্স লিখুন', 'err');
        try {
          const r = await post('/api/ledger/check', { accountId: a._id, date: m.querySelector('#ckD').value, actual: inp.value, adjust: m.querySelector('#ckJ').checked });
          toast(Math.abs(r.diff) < 1 ? 'মিলে গেছে ✓' : `পার্থক্য ${signed(r.diff)}${r.adjusted ? ' — সমন্বয় এন্ট্রি বসানো হয়েছে' : ''}`, Math.abs(r.diff) < 1 ? 'ok' : 'err');
          close(); refresh();
        } catch (err) { errToast(err); }
      });
    },
  });
}

function csv(L, from, to, accName) {
  const out = [['তারিখ', 'উৎস', 'নাম', 'বিবরণ', 'খাত', 'অ্যাকাউন্ট', 'মাধ্যম', 'রেফ', 'টিম', 'ক্রেডিট (জমা)', 'ডেবিট (খরচ)', 'ব্যালেন্স', 'নোট']];
  [...L.rows].reverse().forEach((r) => out.push([r.date, r.transfer ? 'ট্রান্সফার' : SRC[r.src], r.party, r.title, r.cat, accName(r.account), r.method || '', r.ref, r.team || '', r.dir === 'in' ? r.amount : '', r.dir === 'out' ? r.amount : '', r.bal, r.note || '']));
  const txt = '\ufeff' + out.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })); a.download = `ledger-${from}_${to}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function printBook(L, from, to, accName, sel) {
  const T = L.totals; const rows = [...L.rows].reverse();
  const w = window.open('', '_blank'); if (!w) return toast('পপআপ চালু করুন', 'err');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>লেজার ${from} – ${to}</title><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600&display=swap"><style>
    body{font-family:'Noto Sans Bengali',system-ui,sans-serif;color:#111;margin:28px;font-size:12px}h1{font-size:20px;margin:0}p{margin:2px 0 14px;color:#555}
    .s{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid #ddd;border-radius:6px;margin-bottom:14px}.s div{padding:8px 10px;border-left:1px solid #ddd}.s div:first-child{border:0}.s small{color:#666;display:block}.s b{font-size:15px}
    table{width:100%;border-collapse:collapse}th,td{padding:5px 6px;border-bottom:1px solid #e5e5e5;text-align:left;vertical-align:top}th{background:#f5f5f5;font-weight:600}.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}small{color:#777}
    @media print{body{margin:10mm}}</style></head><body>
    <h1>MOAS BD — লেজার${sel ? ' · ' + esc(sel.name) : ''}</h1><p>${dateFmt(from)} – ${dateFmt(to)} · প্রিন্ট ${dateFmt(S.today)}</p>
    <div class="s"><div><small>শুরুর ব্যালেন্স</small><b>${signed(sel ? sel.open : T.open)}</b></div><div><small>জমা</small><b>${tk(sel ? sel.in : T.in)}</b></div><div><small>খরচ</small><b>${tk(sel ? sel.out : T.out)}</b></div><div><small>শেষ ব্যালেন্স</small><b>${signed(sel ? sel.close : T.close)}</b></div></div>
    <table><thead><tr><th>তারিখ</th><th>বিবরণ</th><th>অ্যাকাউন্ট</th><th class="n">ক্রেডিট</th><th class="n">ডেবিট</th><th class="n">ব্যালেন্স</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${dateFmt(r.date)}</td><td>${esc(r.party || r.title)}${r.party ? `<br><small>${esc(r.title)}${r.ref ? ' · ' + esc(r.ref) : ''}</small>` : ''}</td><td>${esc(accName(r.account))}</td><td class="n">${r.dir === 'in' ? tk(r.amount) : ''}</td><td class="n">${r.dir === 'out' ? tk(r.amount) : ''}</td><td class="n">${signed(r.bal)}</td></tr>`).join('')}
    </tbody></table></body></html>`);
  w.document.close(); setTimeout(() => { try { w.focus(); w.print(); } catch { /* closed */ } }, 700);
}

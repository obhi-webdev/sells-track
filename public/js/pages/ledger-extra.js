// Ledger sections beside the cash book: bank statement matching, dollar wallet, budget vs actual, reports.
// They read the cash book and compare — nothing here changes a balance in the cash book.
import { S, get, post, put, del, qs, esc, tk, usd, icon, mount, modal, toast, errToast, withBusy, dateFmt, confirmBox } from '../ui.js';
import { readSheet, cellDate, cellAmount } from './expense-scan.js';
import { openSaleDrawer } from './sales.js';
import { ledgerShown, toggleLedgerShow, report, entryModal, MASK, ledgerState, saveLedgerState } from './ledger.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
const money = (n) => tk(n);
const signed = (n) => (n < 0 ? '−' : '') + tk(Math.abs(n));
const hb = (n) => (ledgerShown() ? signed(n) : MASK);
const pad = (n) => String(n).padStart(2, '0');
const SECTIONS = [['book', 'ক্যাশ বুক', 'wallet'], ['bank', 'ব্যাংক স্টেটমেন্ট', 'banknote'], ['usd', 'ডলার ওয়ালেট', 'dollar'], ['budget', 'বাজেট', 'target'], ['reports', 'রিপোর্ট', 'barChart']];

export function sectionNav(cur) {
  return `<div class="lgx-nav" role="tablist">${SECTIONS.map(([k, l, ic]) => `<button type="button" data-act="view" data-v="${k}" class="${cur === k ? 'on' : ''}">${icon(ic)}<span>${l}</span></button>`).join('')}</div>`;
}
const head = (title, sub, extra = '') => `<div class="page-head"><div><h1>লেজার <span class="lg-h1s">${title}</span></h1><p>${sub}</p></div>
  <div class="lg-acts"><button class="btn lg-eye ${ledgerShown() ? 'on' : ''}" data-act="eye">${icon(ledgerShown() ? 'eyeOff' : 'eye')} <span>${ledgerShown() ? 'লুকান' : 'ব্যালেন্স'}</span></button>${extra}</div></div>`;

export async function extraView(el, view, go) {
  const common = { view: (b) => go(b.dataset.v), eye: () => toggleLedgerShow() };
  if (view === 'bank') return bankView(el, common);
  if (view === 'usd') return usdView(el, common);
  if (view === 'budget') return budgetView(el, common);
  if (view === 'reports') return reportsView(el, common);
  return go('book');
}

// ======================= bank statement =======================
const GUESS = {
  date: /date|তারিখ|দিন/i, desc: /desc|narrat|particular|details|remark|বিবরণ|purpose/i,
  debit: /debit|withdraw|\bdr\b|ডেবিট|উত্তোলন|out/i, credit: /credit|deposit|\bcr\b|ক্রেডিট|জমা|\bin\b/i,
  amount: /amount|টাকা|পরিমাণ/i, type: /dr\s*\/\s*cr|type|ধরন/i, balance: /balance|ব্যালেন্স|bal\b/i, ref: /ref|cheque|chq|trx|instrument|txn id|transaction id/i,
};
function guessCols(head) {
  const used = new Set(); const map = {};
  ['balance', 'debit', 'credit', 'date', 'desc', 'ref', 'type', 'amount'].forEach((k) => { const i = head.findIndex((h, j) => !used.has(j) && GUESS[k].test(h)); if (i >= 0) { map[k] = i; used.add(i); } });
  return map;
}
function rowsFromSheet(sheet, map) {
  const out = [];
  for (const r of sheet.rows) {
    const date = cellDate(r[map.date]); if (!date) continue;
    let debit = map.debit != null ? cellAmount(r[map.debit]) : 0; let credit = map.credit != null ? cellAmount(r[map.credit]) : 0;
    if (!debit && !credit && map.amount != null) {
      const raw = String(r[map.amount] || ''); const amt = cellAmount(raw); const t = String(r[map.type] || '') + raw;
      if (/cr|credit|জমা|\+/i.test(t) && !/^-/.test(raw.trim())) credit = amt; else debit = amt;
    }
    if (!debit && !credit) continue;
    const bal = map.balance != null && String(r[map.balance]).trim() !== '' ? Number(String(r[map.balance]).replace(/[^\d.-]/g, '')) : null;
    out.push({ date, desc: String(r[map.desc] ?? '').slice(0, 160), ref: map.ref != null ? String(r[map.ref] ?? '').slice(0, 60) : '', debit, credit, balance: Number.isFinite(bal) ? bal : null });
  }
  return out;
}
const fileUrl = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });

async function bankView(el, common) {
  const ls = ledgerState();
  let accId = ls.bankAcc || '';
  let R = await get('/api/ledger/statement/last' + qs({ accountId: accId }));
  const banks = R.list;
  if (!accId) { const first = banks.find((a) => a.at) || banks.find((a) => a.kind === 'bank') || banks[0]; accId = first ? first.accountId : ''; if (accId) R = await get('/api/ledger/statement/last' + qs({ accountId: accId })); }
  let sheet = null; let map = {}; let fileName = '';
  const okSet = () => new Set(R.ok || []);
  const resultHtml = () => {
    if (!R.from) return `<div class="card lgx-empty">${icon('upload')}<b>${esc((banks.find((a) => a.accountId === accId) || {}).name || '')} — এখনো কোনো স্টেটমেন্ট মেলানো হয়নি</b><span>ব্যাংক / বিকাশের স্টেটমেন্ট (Excel, CSV, PDF বা ছবি) দিন — সফটওয়্যারের এন্ট্রির সাথে মিলিয়ে কোনগুলো মেলেনি দেখাবে</span></div>`;
    const ok = okSet();
    const oBank = R.onlyBank.filter((s) => !ok.has('s' + s.i)); const oBook = R.onlyBook.filter((m) => !ok.has('b' + m.id));
    const sRow = (s) => `<div class="lgx-r"><span class="d">${dateFmt(s.date)}</span><span class="t"><b>${esc(s.desc || '—')}</b>${s.ref ? `<small>${esc(s.ref)}</small>` : ''}</span><span class="a ${s.credit ? 'cr' : 'dr'}">${s.credit ? 'ক্রেডিট +' + money(s.credit) : 'ডেবিট −' + money(s.debit)}</span>
      <span class="b"><button class="btn sm" data-act="addFrom" data-i="${s.i}">${icon('plus')} লেজারে যোগ</button><button class="btn sm ghost" data-act="okRow" data-k="s${s.i}">ঠিক আছে</button></span></div>`;
    const bRow = (m) => `<div class="lgx-r"><span class="d">${dateFmt(m.date)}</span><span class="t"><b>${esc(m.party || m.title)}</b><small>${esc(m.title)}${m.method ? ' · ' + esc(m.method) : ''}${m.ref ? ' · ' + esc(m.ref) : ''}</small></span><span class="a ${m.dir === 'in' ? 'cr' : 'dr'}">${m.dir === 'in' ? 'ক্রেডিট +' : 'ডেবিট −'}${money(m.amount)}</span>
      <span class="b">${m.saleId ? `<button class="btn sm" data-act="sale" data-id="${m.saleId}">সেল দেখুন</button>` : m.src === 'expense' ? '<button class="btn sm" data-act="exp">খরচ রুম</button>' : ''}<button class="btn sm ghost" data-act="okRow" data-k="b${esc(m.id)}">ঠিক আছে</button></span></div>`;
    const diffIn = R.stmt.in - R.book.in; const diffOut = R.stmt.out - R.book.out;
    return `
    <div class="lgx-sum">
      <div><small>স্টেটমেন্ট</small><b>${dateFmt(R.from)} – ${dateFmt(R.to)}</b><span>${R.stmt.n}টা লেনদেন${R.file ? ' · ' + esc(R.file) : ''}</span></div>
      <div><small>ক্রেডিট (জমা)</small><b class="cr">${money(R.stmt.in)}</b><span>সফটওয়্যারে ${money(R.book.in)}${Math.abs(diffIn) > 0.5 ? ` · <em class="bad">${signed(diffIn)}</em>` : ' · <em class="ok">মিলেছে</em>'}</span></div>
      <div><small>ডেবিট (খরচ)</small><b class="dr">${money(R.stmt.out)}</b><span>সফটওয়্যারে ${money(R.book.out)}${Math.abs(diffOut) > 0.5 ? ` · <em class="bad">${signed(diffOut)}</em>` : ' · <em class="ok">মিলেছে</em>'}</span></div>
      <div><small>ব্যালেন্স ${dateFmt(R.to)}</small><b>${R.bankBal == null ? '—' : hb(R.bankBal)}</b><span>সফটওয়্যারে ${hb(R.bookBal)}${R.balDiff ? ` · <em class="bad">${ledgerShown() ? signed(R.balDiff) : 'পার্থক্য আছে'}</em>` : R.bankBal == null ? '' : ' · <em class="ok">মিলেছে</em>'}</span></div>
    </div>
    <div class="lgx-state ${R.open ? 'bad' : 'ok'}">${icon(R.open ? 'alert' : 'checkCircle')}<b>${R.open ? `${R.open}টা লেনদেন মেলেনি` : 'সব মিলেছে'}</b><span>${R.matched.length}টা মিলেছে · শেষ মেলানো ${new Date(R.at).toLocaleString('bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div>
    <div class="card lgx-list"><div class="lg-ch"><b>ব্যাংকে আছে, সফটওয়্যারে নেই</b><span>${oBank.length}টা</span></div>
      ${oBank.length ? oBank.map(sRow).join('') : '<div class="lg-empty">নেই ✓</div>'}
      <p class="lgx-hint">হয় এন্ট্রি দেওয়া বাকি (ব্যাংক চার্জ, ট্রান্সফার, সরাসরি জমা), নয়তো এন্ট্রিটা অন্য অ্যাকাউন্টে বসেছে।</p></div>
    <div class="card lgx-list"><div class="lg-ch"><b>সফটওয়্যারে আছে, ব্যাংকে নেই</b><span>${oBook.length}টা</span></div>
      ${oBook.length ? oBook.map(bRow).join('') : '<div class="lg-empty">নেই ✓</div>'}
      <p class="lgx-hint">টাকা আসলে অন্য অ্যাকাউন্টে গেছে (মাধ্যম ভুল), অংক ভুল লেখা হয়েছে, নয়তো ডাবল এন্ট্রি।</p></div>
    <details class="card lgx-list"><summary class="lg-ch"><b>মিলেছে</b><span>${R.matched.length}টা</span></summary>
      ${R.matched.map((p) => `<div class="lgx-r m"><span class="d">${dateFmt(p.s.date)}</span><span class="t"><b>${esc(p.b.party || p.b.title)}</b><small>${esc(p.s.desc)}</small></span><span class="a ${p.s.credit ? 'cr' : 'dr'}">${p.s.credit ? '+' + money(p.s.credit) : '−' + money(p.s.debit)}</span><span class="b"><small class="muted">${p.how === 'ref' ? 'রেফ মিলেছে' : p.how === 'same' ? 'একই দিন' : 'তারিখ ' + p.how.replace('date±', '±') + ' দিন'}</small></span></div>`).join('')}</details>`;
  };
  const mapHtml = () => sheet ? `<div class="lgx-map">${[['date', 'তারিখ'], ['desc', 'বিবরণ'], ['debit', 'ডেবিট / উত্তোলন'], ['credit', 'ক্রেডিট / জমা'], ['amount', 'অংক (এক কলামে হলে)'], ['type', 'Dr/Cr কলাম'], ['balance', 'ব্যালেন্স'], ['ref', 'রেফ / চেক নং']].map(([k, l]) => `<label><small>${l}</small><select data-col="${k}"><option value="">—</option>${sheet.head.map((h, i) => `<option value="${i}" ${map[k] === i ? 'selected' : ''}>${esc(h || 'কলাম ' + (i + 1))}</option>`).join('')}</select></label>`).join('')}</div>
    <div class="lgx-go"><span>${rowsFromSheet(sheet, map).length}টা লেনদেন পাওয়া গেছে</span><button class="btn primary" data-act="match">${icon('check')} মিলিয়ে দেখুন</button></div>` : '';
  let live = null; // the page's live root (mount renders into a detached element first)
  const host = () => live || el;
  const page = () => `
    ${head('ব্যাংক স্টেটমেন্ট', 'ব্যাংক বা বিকাশের আসল স্টেটমেন্ট দিন — প্রতিটা ক্রেডিট আর ডেবিট সফটওয়্যারের সাথে মিলিয়ে অমিলগুলো দেখাবে')}
    ${sectionNav('bank')}
    <div class="lgx-accs">${banks.map((a) => `<button type="button" data-act="acc" data-id="${a.accountId}" class="${a.accountId === accId ? 'on' : ''}"><b>${esc(a.name)}</b><small>${a.at ? (a.open ? `<em class="bad">${a.open}টা অমিল</em>` : '<em class="ok">মিলেছে</em>') + ' · ' + dateFmt(a.to) : 'মেলানো হয়নি'}</small></button>`).join('')}</div>
    <div class="card lgx-up"><label class="xdrop" id="lgxDrop"><input type="file" id="lgxFile" accept=".xlsx,.xls,.csv,.pdf,image/*" hidden>${icon('upload')}<b>${fileName ? esc(fileName) : 'স্টেটমেন্ট ফাইল দিন'}</b><small>Excel / CSV সাথে সাথে পড়ে · PDF বা স্ক্রিনশট AI দিয়ে পড়ে (একটু সময় লাগে)</small></label>${mapHtml()}</div>
    <div id="lgxRes">${resultHtml()}</div>`;
  const H = {
    ...common,
    acc: async (b) => { accId = b.dataset.id; saveLedgerState({ ...ledgerState(), bankAcc: accId }); R = { ...(await get('/api/ledger/statement/last' + qs({ accountId: accId }))), list: banks }; draw(); },
    match: (b) => withBusy(b, () => runMatch(rowsFromSheet(sheet, map))),
    okRow: async (b) => { try { const r = await post('/api/ledger/statement/ok', { recId: R.recId, key: b.dataset.k }); R.ok = r.ok; R.open = Math.max(0, R.open - 1); host().querySelector('#lgxRes').innerHTML = resultHtml(); } catch (e) { errToast(e); } },
    addFrom: (b) => { const s = R.onlyBank.find((x) => String(x.i) === b.dataset.i); entryModal({ ...L0, accounts: L0.accounts }, null, { type: s.credit ? 'in' : 'out', amount: s.credit || s.debit, date: s.date, accountId: accId, title: s.desc, ref: s.ref, note: 'ব্যাংক স্টেটমেন্ট থেকে' }); },
    sale: (b) => openSaleDrawer(b.dataset.id),
    exp: () => { location.hash = '#/expense'; },
  };
  const wireInputs = (root) => {
    const inp = root.querySelector('#lgxFile'); const drop = root.querySelector('#lgxDrop');
    inp.onchange = () => inp.files[0] && take(inp.files[0]);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); }; drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) take(f); };
    root.querySelectorAll('[data-col]').forEach((s) => { s.onchange = () => { if (s.value === '') delete map[s.dataset.col]; else map[s.dataset.col] = Number(s.value); draw(); }; });
  };
  const draw = () => { if (live) { live.innerHTML = page(); wireInputs(live); } else mount(el, page(), H, (root) => { live = root; wireInputs(root); }); };
  // the cash book's accounts are needed to add a missing entry
  const L0 = await get('/api/ledger' + qs({ from: S.today, to: S.today, limit: 1 }));
  async function take(f) { 
    fileName = f.name;
    if (!accId) return toast('আগে অ্যাকাউন্ট বাছাই করুন', 'err');
    try {
      if (/\.(xlsx|xls|csv)$/i.test(f.name)) { sheet = await readSheet(f); map = guessCols(sheet.head); draw(); return; }
      if (f.size > 10e6) return toast('ফাইল ১০ MB-এর কম দিন', 'err');
      sheet = null; draw();
      const resBox = host().querySelector('#lgxRes'); resBox.innerHTML = `<div class="card lgx-empty"><span class="spin"></span><b>AI স্টেটমেন্ট পড়ছে…</b><span>পাতা বেশি হলে ২০–৬০ সেকেন্ড লাগতে পারে</span></div>`;
      const d = await post('/api/ledger/statement/read', { dataUrl: await fileUrl(f) });
      if (!d.rows.length) { toast('স্টেটমেন্টে কোনো লেনদেন পড়া গেল না', 'err'); resBox.innerHTML = resultHtml(); return; }
      toast(`${d.rows.length}টা লেনদেন পড়া গেছে`, 'ok');
      await runMatch(d.rows);
    } catch (e) { errToast(e); draw(); }
  }
  async function runMatch(rows) {
    if (!rows.length) return toast('কোনো লেনদেন নেই — কলামগুলো ঠিক করুন', 'err');
    try {
      const r = await post('/api/ledger/statement/match', { accountId: accId, rows, file: fileName });
      R = { ...r, list: banks }; sheet = null;
      const a = banks.find((x) => x.accountId === accId); if (a) { a.at = r.at; a.open = r.open; a.to = r.to; }
      toast(r.open ? `${r.open}টা অমিল পাওয়া গেছে` : 'সব মিলেছে ✓', r.open ? 'err' : 'ok'); draw();
    } catch (e) { errToast(e); }
  }
  draw();
}

// ======================= dollar wallet =======================
async function usdView(el, common) {
  const ls = ledgerState(); const mode = ls.usdMode || 'month';
  const from = mode === 'month' ? S.today.slice(0, 8) + '01' : mode === 'all' ? '2000-01-01' : S.today;
  const U = await get('/api/ledger/usd' + qs({ from, to: S.today }));
  if (!U.setup) return el.innerHTML = '<div class="card lgx-empty">আগে ক্যাশ বুকে লেজার সেটআপ করুন</div>';
  const src = { buy: 'কেনা', topup: 'টিমকে পাঠানো', manual: 'হাতে' };
  const list = (o) => Object.entries(o).sort((a, b) => (b[1].usd || b[1]) - (a[1].usd || a[1]));
  mount(el, `
    ${head('ডলার ওয়ালেট', 'কেনা ডলার আর টিমকে পাঠানো ডলারের আলাদা হিসাব — শুধু ডলারে চলে, মূল ক্যাশ বুকের টাকার ব্যালেন্সে কোনো প্রভাব ফেলে না', `<button class="btn" data-act="uadd" data-t="in">${icon('plus')} ডলার জমা</button><button class="btn" data-act="uadd" data-t="out">${icon('arrowUp')} ডলার খরচ</button>${S.user.role === 'ceo' ? `<button class="btn icon" data-act="uopen" title="শুরুর ডলার">${icon('gear')}</button>` : ''}`)}
    ${sectionNav('usd')}
    <div class="lg-per"><div class="seg">${[['month', 'এই মাস'], ['all', 'শুরু থেকে'], ['day', 'আজ']].map(([k, l]) => `<button type="button" data-act="umode" data-m="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="lg-kpi">
      <div><small>ওপেনিং</small><b>$${U.open.toLocaleString('en-US')}</b><span>${dateFmt(U.from)} শুরুতে</span></div>
      <div><small>ডলার এসেছে <em>কেনা</em></small><b class="cr">+$${U.in.toLocaleString('en-US')}</b><span>${U.bought.usd ? `${money(U.bought.bdt)} · গড় রেট ৳${U.avgRate}` : '—'}</span></div>
      <div><small>ডলার গেছে <em>টিমকে / খরচ</em></small><b class="dr">−$${U.out.toLocaleString('en-US')}</b><span>${U.pendingUsd ? `আরও $${U.pendingUsd} রিকোয়েস্ট বাকি` : 'কোনো রিকোয়েস্ট বাকি নেই'}</span></div>
      <div><small>হাতে আছে</small><b>${ledgerShown() ? '$' + U.close.toLocaleString('en-US') : MASK}</b><span>${U.avgRate && ledgerShown() ? '≈ ' + money(U.close * U.avgRate) : 'ডলার ব্যালেন্স'}</span></div>
    </div>
    ${U.close < 0 ? '<div class="lgx-state bad">' + icon('alert') + '<b>ডলার ব্যালেন্স মাইনাস</b><span>যত ডলার পাঠানো হয়েছে, তত কেনার এন্ট্রি নেই — খরচ রুমে ভ্যান্ডর পেমেন্টে ডলারের পরিমাণ লেখা আছে কি না দেখুন, বা "শুরুর ডলার" দিন</span></div>' : ''}
    <div class="lgx-2">
      <div class="card"><div class="lg-ch"><b>কার কাছ থেকে কেনা</b></div>${list(U.byVendor).map(([k, v]) => `<div class="lgx-kv"><span>${esc(k)}</span><b>$${v.usd}</b><small>${money(v.bdt)} · ৳${v.usd ? Math.round((v.bdt / v.usd) * 100) / 100 : 0}</small></div>`).join('') || '<div class="lg-empty">এই সময়ে কেনা হয়নি</div>'}</div>
      <div class="card"><div class="lg-ch"><b>কোন টিমকে পাঠানো</b></div>${list(U.byTeam).map(([k, v]) => `<div class="lgx-kv"><span>${esc(k)}</span><b>$${v}</b></div>`).join('') || '<div class="lg-empty">এই সময়ে পাঠানো হয়নি</div>'}</div>
    </div>
    <div class="card lg-book"><table class="lg-t"><thead><tr><th>তারিখ</th><th>বিবরণ</th><th class="num">এসেছে</th><th class="num">গেছে</th><th class="num">ব্যালেন্স</th></tr></thead><tbody>
      ${U.rows.map((m) => `<tr><td class="lg-tm">${dateFmt(m.date)}</td><td class="lg-d"><b>${esc(m.title)}</b><small>${src[m.src]}${m.bdt ? ' · ' + money(m.bdt) + ' · ৳' + m.rate : ''}${m.note ? ' · ' + esc(m.note) : ''}${m.src === 'manual' ? ` · <a href="#" data-act="udel" data-id="${m.entryId}">মুছুন</a>` : ''}</small></td><td class="num cr">${m.dir === 'in' ? '$' + m.usd : ''}</td><td class="num dr">${m.dir === 'out' ? '$' + m.usd : ''}</td><td class="num bal">${ledgerShown() ? '$' + m.bal : MASK}</td></tr>`).join('') || '<tr><td colspan="5" class="lg-empty">এই সময়ে কোনো ডলার লেনদেন নেই</td></tr>'}
    </tbody></table></div>
    <p class="lgx-hint">খরচ রুমে ভ্যান্ডর পেমেন্টে ডলার লেখা থাকলে নিজে থেকে "এসেছে" হয় · ডলার টপ-আপ থেকে টিমকে পাঠালে নিজে থেকে "গেছে" হয়।</p>`, {
    ...common,
    umode: (b) => { saveLedgerState({ ...ledgerState(), usdMode: b.dataset.m }); refresh(); },
    uadd: (b) => usdEntryModal(b.dataset.t),
    uopen: () => usdOpeningModal(U.usdOpening, U.start),
    udel: async (b, e) => { e.preventDefault(); if (!(await confirmBox('এই ডলার এন্ট্রি মুছবেন?'))) return; try { await del('/api/ledger/usd/entries/' + b.dataset.id); refresh(); } catch (er) { errToast(er); } },
  });
}
function usdEntryModal(type) {
  modal({
    title: type === 'in' ? 'ডলার জমা' : 'ডলার খরচ',
    body: `<form id="ueF" class="lg-form"><label class="lg-big"><small>কত ডলার</small><div class="lg-tkin"><em>$</em><input name="usd" type="number" step="0.01" min="0.01" required></div></label>
      <div class="lg-f2"><label><small>তারিখ</small><input type="date" name="date" value="${S.today}"></label><label><small>${type === 'in' ? 'কত টাকায় কেনা' : 'বিবরণ'}</small>${type === 'in' ? '<input name="bdt" type="number" step="0.01" placeholder="ঐচ্ছিক">' : '<input name="title" placeholder="যেমন: কার্ড থেকে Meta বিল">'}</label></div>
      ${type === 'in' ? '<label><small>বিবরণ</small><input name="title" placeholder="যেমন: বন্ধুর কাছ থেকে ডলার"></label>' : ''}
      <label><small>নোট</small><input name="note"></label>
      <p class="small muted" style="margin:0">শুধু ডলার ওয়ালেটে বসবে — ক্যাশ বুকের টাকার ব্যালেন্স বদলাবে না। টাকা দিয়ে ডলার কিনলে খরচ রুমে ভ্যান্ডর পেমেন্ট দিন, তাহলে দুই জায়গাতেই ঠিকভাবে বসবে।</p></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (m, close) => {
      const f = m.querySelector('#ueF');
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => { if (!f.reportValidity()) return; try { await post('/api/ledger/usd/entries', { type, usd: f.usd.value, date: f.date.value, bdt: f.bdt ? f.bdt.value : 0, title: f.title.value, note: f.note.value }); toast('সেভ হয়েছে', 'ok'); close(); refresh(); } catch (e) { errToast(e); } });
    },
  });
}
function usdOpeningModal(cur, start) {
  modal({
    title: 'শুরুর ডলার',
    body: `<form id="uoF" class="lg-form"><p class="small muted" style="margin-top:0">লেজার শুরুর দিন (${dateFmt(start)}) হাতে / কার্ডে কত ডলার ছিল</p><label class="lg-big"><small>ডলার</small><div class="lg-tkin"><em>$</em><input name="usd" type="number" step="0.01" min="0" value="${cur || ''}"></div></label></form>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (m, close) => { m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => { try { await put('/api/ledger/usd/opening', { usd: m.querySelector('[name=usd]').value }); close(); refresh(); } catch (e) { errToast(e); } }); },
  });
}

// ======================= budget vs actual =======================
async function budgetView(el, common) {
  const ls = ledgerState(); const month = ls.budgetMonth || S.today.slice(0, 7);
  const B = await get('/api/ledger/budget' + qs({ month }));
  const [y, mo] = month.split('-').map(Number);
  const shift = (n) => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };
  const pace = B.days ? B.dayNo / B.days : 0;
  const monthName = new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('bn-BD', { month: 'long', year: 'numeric' });
  const bar = (r) => { const p = r.budget ? Math.min(100, (r.spent / r.budget) * 100) : 0; const over = r.budget && r.spent > r.budget; const hot = r.budget && !over && pace && r.spent / r.budget > pace + 0.1; return `<i class="${over ? 'over' : hot ? 'hot' : ''}"><em style="width:${p}%"></em>${pace && r.budget ? `<u style="left:${pace * 100}%"></u>` : ''}</i>`; };
  const tot = B.total;
  mount(el, `
    ${head('বাজেট', 'প্রতি খাতে মাসে কত খরচ করবেন ঠিক করুন — আসল খরচের সাথে তুলনা দেখাবে, বাজেট পার হলে লাল হবে')}
    ${sectionNav('budget')}
    <div class="lgx-mo"><button class="btn icon" data-act="bm" data-m="${shift(-1)}">${icon('chevLeft')}</button><b>${monthName}</b><button class="btn icon" data-act="bm" data-m="${shift(1)}">${icon('arrowRight')}</button>${B.own ? '<span class="lgx-tag">এই মাসের আলাদা বাজেট</span>' : ''}</div>
    <div class="lg-kpi">
      <div><small>মোট বাজেট</small><b>${money(tot.budget)}</b><span>${B.rows.filter((r) => r.budget).length}টা খাতে</span></div>
      <div><small>খরচ হয়েছে</small><b class="dr">${money(tot.spent)}</b><span>${tot.budget ? Math.round((tot.spent / tot.budget) * 100) + '% ব্যবহার' : 'বাজেট দেওয়া নেই'}</span></div>
      <div><small>বাকি</small><b class="${tot.budget - tot.spent < 0 ? 'dr' : 'cr'}">${signed(tot.budget - tot.spent)}</b><span>${B.dayNo ? `মাসের ${B.dayNo}/${B.days} দিন গেছে` : 'মাস শুরু হয়নি'}</span></div>
      <div><small>বাজেট পার</small><b class="${B.rows.some((r) => r.budget && r.spent > r.budget) ? 'dr' : ''}">${B.rows.filter((r) => r.budget && r.spent > r.budget).length}টা খাত</b><span>${B.rows.filter((r) => !r.budget && r.spent).length}টা খাতে বাজেট নেই</span></div>
    </div>
    <div class="card lgx-bud"><div class="lgx-bh"><span>খাত</span><span class="num">বাজেট</span><span class="num">খরচ</span><span class="num">বাকি</span><span></span></div>
      ${B.rows.map((r) => `<div class="lgx-br ${r.budget && r.spent > r.budget ? 'over' : ''}"><span><b>${esc(r.cat)}</b>${r.kind ? `<small>${esc(B.kindLabels[r.kind] || '')}</small>` : ''}</span>
        <span class="num"><input type="number" min="0" step="100" data-cat="${esc(r.cat)}" value="${r.budget || ''}" placeholder="—"></span><span class="num">${money(r.spent)}</span><span class="num ${r.left < 0 ? 'dr' : ''}">${r.budget ? signed(r.left) : '—'}</span><span>${bar(r)}</span></div>`).join('')}
      <div class="lgx-br add"><span><select id="bAdd"><option value="">+ আরেকটা খাত যোগ করুন</option>${B.names.filter((n) => !B.rows.some((r) => r.cat === n)).map((n) => `<option>${esc(n)}</option>`).join('')}</select></span></div>
      <div class="lgx-bf"><label class="lg-ckadj"><input type="checkbox" id="bOnly" ${B.own ? 'checked' : ''}> শুধু ${monthName}-এর জন্য (না দিলে প্রতি মাসে একই বাজেট)</label><button class="btn primary" data-act="bsave">বাজেট সেভ</button></div>
    </div>
    <p class="lgx-hint">খাতের ঘরে দাগটা দেখায় মাসের কতটা গেছে — দাগের আগেই বার ভরে গেলে খরচ বাজেটের চেয়ে দ্রুত হচ্ছে।</p>`, {
    ...common,
    bm: (b) => { saveLedgerState({ ...ledgerState(), budgetMonth: b.dataset.m }); refresh(); },
    bsave: (b) => withBusy(b, async () => {
      const box = b.closest('.lgx-bud'); const budgets = {}; box.querySelectorAll('[data-cat]').forEach((x) => { if (Number(x.value) > 0) budgets[x.dataset.cat] = Number(x.value); });
      const only = box.querySelector('#bOnly').checked;
      try { await put('/api/ledger/budget', only ? { month, budgets } : { budgets, clearMonth: B.own ? month : undefined }); toast('বাজেট সেভ হয়েছে', 'ok'); refresh(); } catch (e) { errToast(e); }
    }),
  }, (root) => {
    const sel = root.querySelector('#bAdd');
    if (sel) sel.onchange = () => { if (!sel.value) return; const row = document.createElement('div'); row.className = 'lgx-br'; row.innerHTML = `<span><b>${esc(sel.value)}</b></span><span class="num"><input type="number" min="0" step="100" data-cat="${esc(sel.value)}" placeholder="টাকা"></span><span class="num">${money(0)}</span><span class="num">—</span><span></span>`; sel.closest('.lgx-br').before(row); row.querySelector('input').focus(); sel.querySelector(`option[value="${CSS.escape(sel.value)}"]`)?.remove(); sel.value = ''; };
  });
}

// ======================= reports =======================
async function reportsView(el, common) {
  const ls = ledgerState(); const mode = ls.repMode || 'month';
  let from; let to = S.today;
  if (mode === 'month') from = S.today.slice(0, 8) + '01';
  else if (mode === 'last') { const d = new Date(Date.UTC(Number(S.today.slice(0, 4)), Number(S.today.slice(5, 7)) - 2, 1)); from = d.toISOString().slice(0, 10); to = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); }
  else from = '2000-01-01';
  const [R, L] = await Promise.all([get('/api/ledger/reports' + qs({ from, to })), get('/api/ledger' + qs({ from, to, limit: 1 }))]);
  if (!R.setup) return el.innerHTML = '<div class="card lgx-empty">আগে ক্যাশ বুকে লেজার সেটআপ করুন</div>';
  const period = `${dateFmt(R.from)} – ${dateFmt(R.to)}`;
  const C = R.cashflow; const Bs = R.balance;
  const ln = (l, v, cls = '', hint = '') => `<div class="lg-pl ${cls}"><span>${l}${hint ? `<small>${hint}</small>` : ''}</span><b>${v}</b></div>`;
  const pm = (n) => (n >= 0 ? '+' : '−') + money(Math.abs(n));
  const mx = Math.max(1, ...C.months.map((m) => Math.max(m.in, m.out)));
  mount(el, `
    ${head('রিপোর্ট', 'লাভ-ক্ষতি, ক্যাশ ফ্লো আর আর্থিক অবস্থা (ব্যালান্স শিট) — সব লেজারের এন্ট্রি থেকে হিসাব')}
    ${sectionNav('reports')}
    <div class="lg-per"><div class="seg">${[['month', 'এই মাস'], ['last', 'গত মাস'], ['all', 'শুরু থেকে']].map(([k, l]) => `<button type="button" data-act="rmode" data-m="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div><span class="muted small">${period}</span><button class="btn sm" data-act="rprint">${icon('print')} প্রিন্ট</button></div>
    <div class="card lg-book">${report(L, period)}</div>
    <div class="lgx-2">
      <div class="card lgx-rep"><h4>ক্যাশ ফ্লো <span>${period}</span></h4>
        ${ln('শুরুর ক্যাশ (সব অ্যাকাউন্ট)', ledgerShown() ? money(C.openingCash) : MASK, 'tot')}
        <div class="lgx-sec">পরিচালন থেকে</div>
        ${ln('সেল ও অন্যান্য আয় এসেছে', '+' + money(C.op.sales + C.op.otherIn), 'sub')}
        ${ln('ডলার / সরাসরি খরচ', '−' + money(C.op.cogs), 'sub')}
        ${ln('পরিচালন খরচ', '−' + money(C.op.expense), 'sub', 'অফিস, স্যালারি, সফটওয়্যার …')}
        ${C.op.refund ? ln('রিফান্ড', '−' + money(C.op.refund), 'sub') : ''}${C.op.tax ? ln('ট্যাক্স / ভ্যাট', '−' + money(C.op.tax), 'sub') : ''}
        ${ln('পরিচালন থেকে নিট', pm(C.op.net), 'tot')}
        <div class="lgx-sec">বিনিয়োগ (সম্পদ)</div>
        ${ln('সম্পদ কেনা', '−' + money(C.inv.bought), 'sub')}${C.inv.sold ? ln('সম্পদ বিক্রি', '+' + money(C.inv.sold), 'sub') : ''}
        <div class="lgx-sec">মালিক ও লোন</div>
        ${ln('মালিকের বিনিয়োগ', '+' + money(C.fin.capital), 'sub')}${ln('মালিকের উত্তোলন', '−' + money(C.fin.drawings), 'sub')}
        ${C.fin.loanIn || C.fin.loanOut ? ln('লোন নেওয়া / দেওয়া (নিট)', pm(C.fin.loanIn - C.fin.loanOut), 'sub') : ''}
        ${ln('মোট ক্যাশ বদল', pm(C.net), 'tot')}
        ${ln('শেষের ক্যাশ', ledgerShown() ? money(C.closingCash) : MASK, 'tot big')}
        ${C.months.length > 1 ? `<div class="lgx-mbars">${C.months.map((m) => `<div><i><em class="in" style="height:${(m.in / mx) * 100}%"></em><em class="out" style="height:${(m.out / mx) * 100}%"></em></i><small>${m.month.slice(5)}/${m.month.slice(2, 4)}</small></div>`).join('')}</div><p class="small muted"><span class="lgx-dot in"></span>এসেছে <span class="lgx-dot out"></span>গেছে</p>` : ''}
      </div>
      <div class="card lgx-rep"><h4>আর্থিক অবস্থা <span>${dateFmt(R.to)} পর্যন্ত · ব্যালান্স শিট</span></h4>
        <div class="lgx-sec">সম্পদ (Assets)</div>
        ${Bs.cash.map((a) => ln(esc(a.name), hb(a.bal), 'sub')).join('')}
        ${Bs.usd.usd ? ln('হাতে থাকা ডলার', ledgerShown() ? money(Bs.usd.value) : MASK, 'sub', `$${Bs.usd.usd} × গড় ৳${Bs.usd.rate}`) : ''}
        ${Bs.fixed ? ln('স্থায়ী সম্পদ (কেনা)', money(Bs.fixed), 'sub', 'ল্যাপটপ, ক্যামেরা, ফার্নিচার …') : ''}
        ${Bs.receivable ? ln('ধার দেওয়া (পাওনা)', money(Bs.receivable), 'sub') : ''}
        ${ln('মোট সম্পদ', hb(Bs.assets), 'tot')}
        <div class="lgx-sec">দায় (Liabilities)</div>
        ${ln('লোন বাকি', money(Bs.loans), 'sub')}
        ${ln('মোট দায়', money(Bs.liabilities), 'tot')}
        ${ln('মালিকানা (সম্পদ − দায়)', hb(Bs.equity), 'tot big')}
        <p class="small muted">শুধু লেজারে যা আছে তা থেকে হিসাব। ক্লায়েন্টের বাকি বা ভ্যান্ডরের বাকি এখানে ধরা হয় না।</p>
      </div>
    </div>`, {
    ...common,
    rmode: (b) => { saveLedgerState({ ...ledgerState(), repMode: b.dataset.m }); refresh(); },
    rprint: () => window.print(),
  });
}

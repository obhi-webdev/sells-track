// লেজার — CEO's cash book. Sale payments come in and paid expenses go out by themselves; anything else
// (owner's money, loans, bank charges, transfers between accounts) the CEO adds by hand.
import { S, get, post, put, del, qs, esc, tk, icon, mount, modal, confirmBox, toast, errToast, withBusy, uploadImage, dateFmt, IS_PHONE } from '../ui.js';
import { openSaleDrawer, editPaymentModal } from './sales.js';
import { sectionNav, extraView } from './ledger-extra.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
const KIND = { bank: ['ব্যাংক', 'banknote'], mobile: ['মোবাইল ব্যাংকিং', 'phone'], cash: ['ক্যাশ', 'wallet'], other: ['অন্যান্য', 'layers'] };
const SRC = { sale: 'সেল', expense: 'খরচ রুম', manual: 'হাতে দেওয়া' };
const LS = 'mst.ledger2';
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const money = (n) => tk(n);
const dShort = (d) => dateFmt(d).replace(/\s\d{4}$/, '');
const signed = (n) => (n < 0 ? '−' : '') + tk(Math.abs(n));
// Balances stay hidden on screen until the CEO taps the eye (office screens) — and hide again by themselves after 2 minutes
let SHOW = IS_PHONE(); let hideT = 0;
const MASK = '<span class="lg-mask" title="দেখতে উপরের চোখে চাপ দিন">৳ ••••••</span>';
const hb = (n) => (SHOW ? signed(n) : MASK);
const loadState = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } };
const saveState = (s) => { try { localStorage.setItem(LS, JSON.stringify(s)); } catch { /* storage off */ } };

const bdTime = (iso) => { if (!iso) return ''; const d = new Date(new Date(iso).getTime() + 6 * 36e5); const h = d.getUTCHours(); return `${(h % 12) || 12}:${pad(d.getUTCMinutes())} ${h < 12 ? 'AM' : 'PM'}`; };
const shift = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export async function ledgerPage(el) {
  const saved = loadState();
  const st = { mode: 'day', day: S.today, from: '', to: '', account: '', tab: 'statement', q: '', view: 'book', ...saved };
  if (st.tab === 'report') st.tab = 'statement';
  if (st.view && st.view !== 'book') return extraView(el, st.view, (v) => { saveState({ ...loadState(), view: v }); refresh(); });
  if (st.mode === 'day' && (!st.day || st.dayFor !== S.today)) { st.day = S.today; st.dayFor = S.today; }
  let from; let to;
  if (st.mode === 'day') { from = st.day; to = st.day; }
  else if (st.mode === 'month') { from = S.today.slice(0, 8) + '01'; to = S.today; }
  else if (st.mode === 'all') { from = '2000-01-01'; to = S.today; }
  else { from = st.from || S.today; to = st.to || S.today; }
  const L = await get('/api/ledger' + qs({ from, to, account: st.account, q: st.q, limit: 3000 }));
  if (!L.setup) return intro(el);
  from = L.from; to = L.to;
  if (st.mode === 'day' && st.day < L.start) { st.day = L.start; }
  const accName = (id) => (L.accounts.find((a) => a._id === id) || {}).name || 'অনির্ধারিত';
  const T = L.totals;
  const sel = L.accounts.find((a) => a._id === st.account);
  const rowsAsc = [...L.rows].reverse();
  const real = rowsAsc.filter((r) => !r.transfer);
  const outs = real.filter((r) => r.dir === 'out'); const ins = real.filter((r) => r.dir === 'in');
  const trs = rowsAsc.filter((r) => r.transfer && (st.account || r.dir === 'out'));
  const sumOf = (list) => list.reduce((x, r) => x + r.amount, 0);
  const one = from === to;
  const period = one ? dateFmt(from) : `${dateFmt(from)} – ${dateFmt(to)}`;
  let box = el;

  // ---------- statement (oldest first, like a bank passbook)
  const openBal = sel ? sel.open : T.open; const closeBal = sel ? sel.close : T.close;
  const stmtRow = (r) => {
    const neutral = r.transfer && !st.account;
    const trTo = r.transfer ? (r.dir === 'out' ? r.title.replace(/^ট্রান্সফার → /, '') : r.title.replace(/^ট্রান্সফার ← /, '')) : '';
    const click = r.src === 'sale' ? `data-act="sale" data-id="${r.saleId}"` : r.src === 'manual' ? `data-act="edit" data-id="${r.entryId}"` : 'data-act="exp"';
    return `<tr class="lg-r ${neutral ? 'tr' : ''}" ${click}>
      <td class="lg-tm">${bdTime(r.at)}</td>
      <td class="lg-d"><b>${esc(r.transfer ? (neutral ? `${accName(r.account)} → ${trTo}` : r.dir === 'out' ? `${trTo}-এ পাঠানো` : `${trTo} থেকে এসেছে`) : r.party || r.title)}</b>
        <small>${esc(r.transfer ? 'ট্রান্সফার' + (r.party || r.note ? ' · ' + (r.party || r.note) : '') : r.party ? r.title : SRC[r.src])}${!st.account && !r.transfer ? ` · <span class="lg-acn">${esc(accName(r.account))}</span>` : ''}${r.ref ? ' · ' + esc(r.ref) : ''}${r.unverified ? ' · <span class="warn">যাচাই হয়নি</span>' : ''}${r.moved ? ' · হাতে সরানো' : ''}${kchip(r)}</small></td>
      <td class="num cr">${!neutral && r.dir === 'in' ? money(r.amount) : ''}</td>
      <td class="num dr">${!neutral && r.dir === 'out' ? money(r.amount) : neutral ? `<span class="faint">${money(r.amount)}</span>` : ''}</td>
      <td class="num bal ${SHOW && r.bal < 0 ? 'neg' : ''}">${hb(r.bal)}${r.payId ? `<button class="lg-mv" data-act="payfix" data-ref="${esc(r.id)}" title="পেমেন্টের মাধ্যম ঠিক করুন">${icon('edit')}</button>` : r.src !== 'manual' ? `<button class="lg-mv" data-act="move" data-ref="${esc(r.id)}" title="শুধু এই লেনদেনের অ্যাকাউন্ট বদলান">${icon('edit')}</button>` : ''}</td></tr>`;
  };
  let lastDay = '';
  const stmt = `<table class="lg-t lg-st"><thead><tr><th>${one ? 'সময়' : 'তারিখ'}</th><th>বিবরণ</th><th class="num">ক্রেডিট <small>জমা</small></th><th class="num">ডেবিট <small>খরচ</small></th><th class="num">ব্যালেন্স</th></tr></thead><tbody>
    <tr class="lg-ob"><td></td><td><b>ওপেনিং ব্যালেন্স</b><small>${dateFmt(from)} দিনের শুরুতে${sel ? ' · ' + esc(sel.name) : ' · সব অ্যাকাউন্ট মিলিয়ে'}</small></td><td></td><td></td><td class="num bal">${hb(openBal)}</td></tr>
    ${rowsAsc.map((r) => { const h = !one && r.date !== lastDay ? `<tr class="lg-day"><td colspan="5">${dateFmt(r.date)}</td></tr>` : ''; lastDay = r.date; return h + stmtRow(r); }).join('') || `<tr><td colspan="5" class="lg-empty">${st.q ? 'এই খোঁজে কিছু পাওয়া যায়নি' : 'এই সময়ে কোনো লেনদেন নেই'}</td></tr>`}
    <tr class="lg-ob end"><td></td><td><b>ক্লোজিং ব্যালেন্স</b><small>${dateFmt(to)}${one && to === S.today ? ' · এখন পর্যন্ত' : ' দিনের শেষে'}</small></td><td class="num cr">${money(sel ? sel.in : T.in)}</td><td class="num dr">${money(sel ? sel.out : T.out)}</td><td class="num bal ${SHOW && closeBal < 0 ? 'neg' : ''}">${hb(closeBal)}</td></tr>
  </tbody></table>`;

  // ---------- grouped lists
  const grouped = (list, keyOf, emptyTxt) => {
    const g = new Map(); list.forEach((r) => { const k = keyOf(r); if (!g.has(k)) g.set(k, []); g.get(k).push(r); });
    const groups = [...g.entries()].map(([k, rs]) => ({ k, rs, sum: sumOf(rs) })).sort((x, y) => y.sum - x.sum);
    return groups.length ? groups.map((x) => `<div class="lg-grp"><div class="lg-gh"><b>${esc(x.k)}</b><span>${x.rs.length}টা</span><em>${money(x.sum)}</em></div>
      ${x.rs.map((r) => `<div class="lg-gi" ${r.src === 'sale' ? `data-act="sale" data-id="${r.saleId}"` : r.src === 'manual' ? `data-act="edit" data-id="${r.entryId}"` : 'data-act="exp"'}><span class="lg-gt">${one ? bdTime(r.at) : dShort(r.date)}</span><span class="lg-gn">${esc(r.party || r.title)}${r.note && r.src !== 'sale' ? `<small>${esc(r.note)}</small>` : ''}</span><span class="lg-ga">${esc(accName(r.account))}${r.method && r.method.toLowerCase() !== accName(r.account).toLowerCase() ? `<small>${esc(r.method)}</small>` : ''}</span><b>${money(r.amount)}</b></div>`).join('')}</div>`).join('') : `<div class="lg-empty">${emptyTxt}</div>`;
  };
  const tabs = [['statement', 'স্টেটমেন্ট', rowsAsc.length], ['out', 'ডেবিট', outs.length], ['in', 'ক্রেডিট', ins.length], ['tr', 'ট্রান্সফার', trs.length]];
  const body = st.tab === 'report' ? report(L, period)
    : st.tab === 'out' ? `<div class="lg-gtot">মোট ডেবিট (খরচ) <b class="dr">${money(sumOf(outs))}</b></div>${grouped(outs, (r) => `${(L.kindLabels || {})[r.kind] || 'খরচ'} · ${r.cat || 'অন্যান্য'}`, 'এই সময়ে কোনো খরচ নেই')}`
    : st.tab === 'in' ? `<div class="lg-gtot">মোট ক্রেডিট (জমা) <b class="cr">${money(sumOf(ins))}</b></div>${grouped(ins, (r) => (r.src === 'sale' ? r.team || 'সেল' : r.cat || 'অন্যান্য জমা'), 'এই সময়ে কোনো জমা নেই')}`
    : st.tab === 'tr' ? `<div class="lg-gtot">মোট ট্রান্সফার <b>${money(sumOf(trs))}</b></div>${trs.length ? trs.map((r) => `<div class="lg-gi" data-act="edit" data-id="${r.entryId}"><span class="lg-gt">${one ? bdTime(r.at) : dShort(r.date)}</span><span class="lg-gn">${esc(r.dir === 'out' ? accName(r.account) : r.title.replace(/^ট্রান্সফার ← /, ''))} → ${esc(r.dir === 'out' ? r.title.replace(/^ট্রান্সফার → /, '') : accName(r.account))}${r.party || r.note ? `<small>${esc(r.party || r.note)}</small>` : ''}</span><span class="lg-ga"></span><b>${money(r.amount)}</b></div>`).join('') : '<div class="lg-empty">এই সময়ে কোনো ট্রান্সফার নেই — bKash থেকে City-তে টাকা আনলে উপরের <b>ট্রান্সফার</b> বাটন দিয়ে দিন</div>'}`
    : stmt;

  const mapHot = L.issues.some((x) => x.k === 'map' || x.k === 'unmapped');
  mount(el, `
  <div class="page-head"><div><h1>লেজার <span class="lg-h1s">ক্যাশ বুক</span></h1><p>${dateFmt(L.start)} থেকে · সেলের পেমেন্ট নিজে থেকে ক্রেডিট হয়, খরচ রুমের পরিশোধিত খরচ নিজে থেকে ডেবিট হয়</p></div>
    <div class="lg-acts"><button class="btn lg-eye ${SHOW ? 'on' : ''}" data-act="eye" title="ব্যালেন্স দেখান / লুকান">${icon(SHOW ? 'eyeOff' : 'eye')} <span>${SHOW ? 'লুকান' : 'ব্যালেন্স'}</span></button><button class="btn" data-act="add" data-t="in">${icon('plus')} ক্রেডিট <small>জমা</small></button><button class="btn" data-act="add" data-t="out">${icon('plus')} ডেবিট <small>খরচ</small></button><button class="btn primary" data-act="add" data-t="transfer">${icon('arrowRight')} ট্রান্সফার</button><button class="btn icon" data-act="setup" title="সেটআপ">${icon('gear')}</button></div></div>
  ${sectionNav('book')}

  <div class="lg-kpi">
    <div><small>মোট ক্রেডিট <em>জমা</em></small><b class="cr">${money(T.in)}</b><span>সেল ${money(T.sales)}${T.manualIn ? ' · অন্যান্য ' + money(T.manualIn) : ''}</span></div>
    <div><small>মোট ডেবিট <em>খরচ</em></small><b class="dr">${money(T.out)}</b><span>খরচ রুম ${money(T.expenses)}${T.manualOut ? ' · হাতে ' + money(T.manualOut) : ''}</span></div>
    <div><small>ডলার কেনা</small><b>${L.dollars && L.dollars.usd ? '$' + L.dollars.usd.toLocaleString('en-US') : money(L.dollars ? L.dollars.bdt : 0)}</b><span>${L.dollars && L.dollars.n ? `${money(L.dollars.bdt)}${L.dollars.rate ? ' · গড় রেট ৳' + L.dollars.rate : ''} · ${L.dollars.n}টা` : 'এই সময়ে কেনা হয়নি'}</span></div>
    <div><small>ক্লোজিং ব্যালেন্স <em>সব অ্যাকাউন্ট</em></small><b>${hb(T.close)}</b><span>ওপেনিং ${hb(T.open)}</span></div>
  </div>

  <div class="lg-bar">
    <div class="lg-dnav ${st.mode === 'day' ? 'on' : ''}"><button class="btn sm icon ghost" data-act="day" data-n="-1" title="আগের দিন">${icon('chevLeft')}</button><button type="button" class="lg-dlab" data-act="mode" data-m="day">${st.mode === 'day' ? (from === S.today ? 'আজ · ' : '') + dateFmt(from) : 'দিন ধরে'}</button><button class="btn sm icon ghost lg-next" data-act="day" data-n="1" title="পরের দিন" ${st.mode === 'day' && from >= S.today ? 'disabled' : ''}>${icon('chevLeft')}</button></div>
    <div class="lg-seg">${[['month', 'এই মাস'], ['all', 'শুরু থেকে'], ['custom', 'তারিখ বাছুন']].map(([k, l]) => `<button type="button" data-act="mode" data-m="${k}" class="${st.mode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="lg-dates ${st.mode === 'custom' ? '' : 'hide'}"><input type="date" id="lgF" value="${from}" min="${L.start}"><span>–</span><input type="date" id="lgT" value="${to}"><button class="btn sm" data-act="custom">দেখুন</button></div>
  </div>

  ${L.issues.length ? `<details class="card lg-iss" ${L.issues.some((x) => x.level === 'bad') ? 'open' : ''}><summary class="lg-ish">${icon('alert')} <b>যা চোখে পড়ছে</b><span>${L.issues.length}টা</span></summary>${L.issues.map((x) => `<div class="lg-isr ${x.level}"><i></i><p>${esc(SHOW ? x.t : x.t.replace(/ \(-?[\d.,]+\)/g, ''))}</p>${x.btn ? `<button class="btn sm" data-act="fix" data-k="${x.act}" data-id="${esc(x.id || '')}">${esc(x.btn)}</button>` : ''}</div>`).join('')}</details>` : ''}

  <div class="card lg-acl">
    <div class="lg-ch"><b>অ্যাকাউন্ট ব্যালেন্স</b><span>${period}</span></div>
    <div class="table-wrap"><table class="lg-at"><thead><tr><th>অ্যাকাউন্ট</th><th class="num">ওপেনিং ব্যালেন্স</th><th class="num">ক্রেডিট <small>জমা</small></th><th class="num">ডেবিট <small>খরচ</small></th><th class="num">ক্লোজিং ব্যালেন্স</th><th class="lg-acth">অ্যাকশন</th></tr></thead><tbody>
    ${L.accounts.map((a) => `<tr class="${st.account === a._id ? 'on' : ''} ${a.virtual ? 'virt' : ''}" data-act="acc" data-id="${a._id}">
      <td><span class="lg-an"><span class="lg-ai">${icon((KIND[a.kind] || KIND.other)[1])}</span><span><b>${esc(a.name)}</b>${a.in || a.out ? `<small class="lg-mob">${a.in ? `<button class="lg-hb in" data-act="hist" data-id="${a._id}" data-dir="in">+${money(a.in)}</button>` : ''} ${a.out ? `<button class="lg-hb out" data-act="hist" data-id="${a._id}" data-dir="out">−${money(a.out)}</button>` : ''}</small>` : ''}${a.virtual ? '<small class="warn">মাধ্যম বসানো বাকি</small>' : a.lastCheck ? `<small class="${Math.abs(a.lastCheck.diff) < 1 ? 'ok' : 'bad'}">${Math.abs(a.lastCheck.diff) < 1 ? '✓ স্টেটমেন্টের সাথে মিলেছে' : (SHOW ? signed(a.lastCheck.diff) : '') + ' পার্থক্য'} · ${dateFmt(a.lastCheck.date)}</small>` : '<small class="muted">এখনো মেলানো হয়নি</small>'}</span></span></td>
      <td class="num muted">${hb(a.open)}</td>
      <td class="num in">${a.in ? `<button class="lg-hb" data-act="hist" data-id="${a._id}" data-dir="in" title="কোথা থেকে ঢুকেছে দেখুন">+${money(a.in)}</button>` : '—'}${a.tin ? `<small>ট্রান্সফার ${money(a.tin)}</small>` : ''}</td>
      <td class="num out">${a.out ? `<button class="lg-hb" data-act="hist" data-id="${a._id}" data-dir="out" title="কোথায় গেছে দেখুন">−${money(a.out)}</button>` : '—'}${a.tout ? `<small>ট্রান্সফার ${money(a.tout)}</small>` : ''}</td>
      <td class="num bal ${SHOW && a.close < 0 ? 'neg' : ''}">${hb(a.close)}</td>
      <td class="lg-rowact">${a.virtual ? '' : `<button class="lg-ra" data-act="tr" data-id="${a._id}" title="এই অ্যাকাউন্ট থেকে অন্য অ্যাকাউন্টে টাকা পাঠানো">${icon('arrowRight')}<span>ট্রান্সফার</span></button><button class="lg-ra" data-act="check" data-id="${a._id}" title="ব্যাংক/অ্যাপের আসল ব্যালেন্স লিখে মিলিয়ে দেখুন">${icon('checkCircle')}<span>মিলান</span></button>`}</td></tr>`).join('')}
    </tbody><tfoot><tr class="${st.account ? '' : 'on'}" data-act="acc" data-id=""><td><b>মোট</b></td><td class="num">${hb(T.open)}</td><td class="num in">+${money(T.in)}</td><td class="num out">−${money(T.out)}</td><td class="num bal ${SHOW && T.close < 0 ? 'neg' : ''}">${hb(T.close)}</td><td></td></tr></tfoot></table></div>
    <p class="lg-legend"><b>ক্রেডিট</b> = অ্যাকাউন্টে টাকা ঢুকেছে · <b>ডেবিট</b> = অ্যাকাউন্ট থেকে টাকা বেরিয়েছে · <b>ট্রান্সফার</b> = এক অ্যাকাউন্ট থেকে আরেকটায় পাঠানো · <b>মিলান</b> = আসল স্টেটমেন্টের ব্যালেন্সের সাথে মেলানো</p>
  </div>

  <div class="card lg-book">
    <div class="lg-tools">
      <div class="lg-tabs">${tabs.map(([k, l, n]) => `<button type="button" data-act="tab" data-t="${k}" class="${st.tab === k ? 'on' : ''}">${l}${n === '' ? '' : `<em>${n}</em>`}</button>`).join('')}</div>
      ${sel ? `<span class="lg-selc">${esc(sel.name)} <button data-act="acc" data-id="" title="সব অ্যাকাউন্ট">${icon('x')}</button></span>` : ''}
      <div class="search">${icon('search')}<input id="lgQ" placeholder="নাম, TrxID বা খাত" value="${esc(st.q)}"></div>
      <button class="btn sm icon" data-act="csv" title="CSV">${icon('download')}</button><button class="btn sm icon" data-act="print" title="প্রিন্ট">${icon('print')}</button>
    </div>
    <div class="lg-body">${body}</div>
    ${L.total > L.rows.length ? `<p class="small muted lg-more">সবচেয়ে নতুন ${L.rows.length}টা দেখাচ্ছে (মোট ${L.total}টা)</p>` : ''}
  </div>

  <details class="card lg-mth ${mapHot ? 'hot' : ''}" id="lgMap" ${mapHot ? 'open' : ''}>
    <summary class="lg-ch"><b>পেমেন্ট মাধ্যম কোন অ্যাকাউন্টে যায়</b>${L.methods.some((m) => m.suggest && m.suggest !== m.account) ? '<button class="btn sm" data-act="applyAll">সব আন্দাজ বসান</button>' : `<span>${L.methods.length}টা মাধ্যম</span>`}</summary>
    <p class="small muted">সেল বা খরচে যে মাধ্যম লেখা হয়, তার টাকা কোন অ্যাকাউন্টে ওঠে-নামে। বদলালে পুরো লেজার সাথে সাথে ঠিক হয়।</p>
    <div class="lg-ml">${L.methods.map((m) => `<div class="lg-mr ${m.account === '_unmapped' ? 'none' : ''}">
      <span><b>${esc(m.method)}</b><small>${m.n}টা${m.in ? ' · +' + money(m.in) : ''}${m.out ? ' · −' + money(m.out) : ''}</small></span>
      <select data-map="${esc(m.method)}"><option value="">— অনির্ধারিত —</option>${L.accounts.filter((a) => !a.virtual).map((a) => `<option value="${a._id}" ${a._id === m.account ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
      ${m.suggest && m.suggest !== m.account ? `<button class="lg-sug" data-act="sug" data-m="${esc(m.method)}" data-id="${m.suggest}">আন্দাজ: ${esc(accName(m.suggest))} — বসান</button>` : ''}</div>`).join('') || '<p class="small muted" style="padding:0 16px">এই সময়ে সেল বা খরচের লেনদেন নেই</p>'}</div>
  </details>`, {
    mode: (b) => { st.mode = b.dataset.m; if (st.mode === 'day') st.day = st.day || S.today; if (st.mode === 'custom') { box.querySelector('.lg-dates').classList.remove('hide'); box.querySelectorAll('.lg-seg button').forEach((x) => x.classList.toggle('on', x === b)); return; } save(); },
    day: (b) => { const base = st.mode === 'day' ? from : S.today; const d = shift(base, Number(b.dataset.n)); if (d > S.today || d < L.start) return; Object.assign(st, { mode: 'day', day: d, dayFor: S.today }); save(); },
    custom: () => { const f = box.querySelector('#lgF').value; const t = box.querySelector('#lgT').value; if (!f || !t || t < f) return toast('তারিখ ঠিক করুন', 'err'); Object.assign(st, { mode: 'custom', from: f, to: t }); save(); },
    acc: (b) => { st.account = st.account === b.dataset.id ? '' : b.dataset.id; if (st.account) st.tab = 'statement'; save(); },
    tab: (b) => { st.tab = b.dataset.t; save(); },
    view: (b) => { saveState({ ...st, view: b.dataset.v }); refresh(); },
    eye: () => { SHOW = !SHOW; clearTimeout(hideT); if (SHOW && !IS_PHONE()) hideT = setTimeout(() => { SHOW = false; if (location.hash.startsWith('#/ledger')) refresh(); }, 120000); refresh(); },
    check: (b, e) => { e.stopPropagation(); checkModal(L.accounts.find((a) => a._id === b.dataset.id)); },
    add: (b) => entryModal(L, null, { type: b.dataset.t || 'in', accountId: st.account }),
    tr: (b, e) => { e.stopPropagation(); entryModal(L, null, { type: 'transfer', accountId: b.dataset.id }); },
    hist: (b, e) => { e.stopPropagation(); historyModal(L, L.accounts.find((a) => a._id === b.dataset.id), b.dataset.dir, from, to); },
    fix: (b) => {
      const k = b.dataset.k;
      if (k === 'map') { const d = box.querySelector('#lgMap'); d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      else if (k === 'acc') { st.account = b.dataset.id; st.tab = 'statement'; save(); }
      else if (k === 'src') { st.tab = 'in'; save(); }
      else if (k === 'exp') location.hash = '#/expense';
      else if (k === 'bank') { saveState({ ...loadState(), view: 'bank', bankAcc: b.dataset.id }); refresh(); }
      else if (k === 'check') checkModal(L.accounts.find((a) => a._id === b.dataset.id));
    },
    sug: async (b, e) => { e.stopPropagation(); await put('/api/ledger/map', { method: b.dataset.m, accountId: b.dataset.id }); toast(`${b.dataset.m} → ${accName(b.dataset.id)}`, 'ok'); refresh(); },
    applyAll: async (b, e) => { e.stopPropagation(); for (const m of L.methods.filter((x) => x.suggest && x.suggest !== x.account)) await put('/api/ledger/map', { method: m.method, accountId: m.suggest }); toast('আন্দাজগুলো বসানো হয়েছে', 'ok'); refresh(); },
    move: (b, e) => { e.stopPropagation(); moveModal(L, L.rows.find((r) => r.id === b.dataset.ref)); },
    payfix: (b, e) => { e.stopPropagation(); const r = L.rows.find((x) => x.id === b.dataset.ref); editPaymentModal({ _id: r.payId, amount: r.amount, method: r.method, date: r.date, trxId: r.ref, note: r.pnote, edits: [] }, refresh); },
    edit: (b) => { const r = L.rows.find((x) => x.entryId === b.dataset.id); if (r) entryModal(L, r); },
    sale: (b) => openSaleDrawer(b.dataset.id),
    exp: () => { location.hash = '#/expense'; },
    setup: () => setupModal(),
    csv: () => csv(L, from, to, accName),
    print: () => printBook(L, from, to, accName, sel),
  }, (root) => {
    box = root;
    root.querySelectorAll('[data-map]').forEach((x) => { x.onchange = async () => { try { await put('/api/ledger/map', { method: x.dataset.map, accountId: x.value }); toast('বসানো হয়েছে', 'ok'); refresh(); } catch (err) { errToast(err); } }; });
    const qi = root.querySelector('#lgQ'); let tmr;
    if (qi) {
      qi.oninput = () => { clearTimeout(tmr); tmr = setTimeout(() => { st.q = qi.value.trim(); save(); }, 500); };
      if (st.q) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }
  });
  function save() { saveState({ mode: st.mode, day: st.day, dayFor: st.dayFor || S.today, from: st.from, to: st.to, account: st.account, tab: st.tab, q: st.q }); refresh(); }
}

const KCLS = { cogs: 'c', expense: 'e', asset: 'a', drawings: 'd', capital: 'd', loan: 'l', refund: 'r', tax: 't', income: 'i', other: 'o' };
function kchip(r) {
  if (r.transfer || r.src === 'sale' || !r.kind) return '';
  const lab = { income: 'আয়', expense: 'পরিচালন খরচ', cogs: 'ডলার/সরাসরি', asset: 'সম্পদ', drawings: 'মালিকের উত্তোলন', capital: 'বিনিয়োগ', loan: 'লোন/ধার', refund: 'রিফান্ড', tax: 'ট্যাক্স', other: 'অন্যান্য' }[r.kind] || r.kind;
  return ` <span class="lg-k k${KCLS[r.kind] || 'o'}">${lab}</span>${r.usd ? ` <span class="lg-k kc">$${r.usd}</span>` : ''}`;
}
// Cash-basis profit & loss + where the money went by kind — only numbers that are already in the ledger
function report(L, period) {
  const P = L.pl || {}; const D = L.dollars || {};
  const line = (l, v, cls = '', hint = '') => `<div class="lg-pl ${cls}"><span>${l}${hint ? `<small>${hint}</small>` : ''}</span><b>${v}</b></div>`;
  const ks = (L.kinds || []).filter((k) => k.kind !== 'transfer').sort((a, b) => (b.out + b.in) - (a.out + a.in));
  const tot = ks.reduce((x, k) => x + k.out, 0) || 1;
  return `<div class="lg-rep">
    <section><h4>লাভ-ক্ষতি <span>${period} · ক্যাশ ভিত্তিক</span></h4>
      ${line('সেল থেকে জমা', money(P.sales || 0))}
      ${line('− ক্লায়েন্ট রিফান্ড', money(P.refunds || 0), 'sub')}
      ${line('− ডলার / সরাসরি খরচ', money(P.cogs || 0), 'sub', 'ভ্যান্ডর, ডলার, আউটসোর্সিং')}
      ${line('গ্রস প্রফিট', SHOW ? signed(P.gross || 0) : MASK, 'tot')}
      ${line('− পরিচালন খরচ', money(P.expense || 0), 'sub', 'অফিস, স্যালারি, সফটওয়্যার, মার্কেটিং')}
      ${line('− ট্যাক্স / ভ্যাট', money(P.tax || 0), 'sub')}
      ${line('নিট প্রফিট', SHOW ? signed(P.net || 0) : MASK, 'tot big')}
      <p class="small muted">সম্পদ কেনা, মালিকের উত্তোলন, লোন আর ট্রান্সফার লাভ-ক্ষতিতে ধরা হয় না — এগুলো খরচ না, টাকার জায়গা বদল।</p></section>
    <section><h4>টাকা কোন ধরনে গেছে</h4>
      ${ks.length ? ks.map((k) => `<div class="lg-kr"><span class="lg-k k${KCLS[k.kind] || 'o'}">${esc(k.label)}</span><i><em style="width:${Math.round((k.out / tot) * 100)}%"></em></i><b>${k.out ? '−' + money(k.out) : ''}${k.in ? ` <span class="cr">+${money(k.in)}</span>` : ''}</b><small>${k.n}টা</small></div>`).join('') : '<div class="lg-empty">এই সময়ে কিছু নেই</div>'}
      <h4 style="margin-top:18px">ডলার কেনা</h4>
      <div class="lg-dl"><div><small>ডলার</small><b>$${(D.usd || 0).toLocaleString('en-US')}</b></div><div><small>টাকা</small><b>${money(D.bdt || 0)}</b></div><div><small>গড় রেট</small><b>${D.rate ? '৳' + D.rate : '—'}</b></div></div>
      ${D.noUsd ? `<p class="small warn">${D.noUsd}টা ভ্যান্ডর পেমেন্টে ডলারের পরিমাণ লেখা নেই — খরচ রুমে ঠিক করলে গড় রেট ঠিক হবে</p>` : ''}
      <p class="small muted">কোন খাত কোন ধরনে পড়বে, সেটআপ (⚙) থেকে বদলাতে পারবেন।</p></section></div>`;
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
        <div id="lsMap" class="lg-map"></div></section>
      <section><h4><span>৪</span> কোন খাত কোন ধরনের</h4><p class="small muted">সব টাকা বের হওয়া "খরচ" না — ডলার কেনা সরাসরি খরচ, ল্যাপটপ কেনা সম্পদ, নিজের জন্য তোলা মালিকের উত্তোলন। রিপোর্টের লাভ-ক্ষতি এখান থেকে হিসাব হয়।</p>
        <div class="lg-map">${(s.cats || []).map((c) => `<label><span><b>${esc(c.name)}</b>${c.set ? '' : '<small>আন্দাজ</small>'}</span><select data-kind="${esc(c.name)}">${Object.entries(s.kindLabels || {}).filter(([k]) => k !== 'transfer').map(([k, l]) => `<option value="${k}" ${c.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`).join('')}</div></section>
      ${s.ceo ? `<section><h4><span>৫</span> কে লেজার দেখবে</h4><label class="lg-ckadj"><input type="checkbox" id="lsAcc" ${s.accountsAccess ? 'checked' : ''}> Accounts লগইনকে (অ্যাকাউন্টস ম্যানেজার) লেজার দেখতে ও এন্ট্রি দিতে দিন</label><p class="small muted">বন্ধ থাকলে শুধু CEO দেখবেন। খরচ এন্ট্রি সবাই দিতে পারে — কিন্তু লেজার, ব্যালেন্স আর লাভ-ক্ষতি দেখতে পারে না।</p></section>` : ''}</div>`,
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
          const curId = map[x.key] || x.suggest; const curName = (rows.find((a) => a._id === curId) || {}).name || '';
          return `<label><span><b>${esc(x.method)}</b><small>${x.n ? `${x.n}টা লেনদেন` : 'এখনো ব্যবহার হয়নি'}${!map[x.key] && x.suggest ? ' · আন্দাজ' : ''}</small></span>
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
          const kinds = {}; m.querySelectorAll('[data-kind]').forEach((x) => { kinds[x.dataset.kind] = x.value; });
          const accBox = m.querySelector('#lsAcc');
          await put('/api/ledger/setup', { start, map: finalMap, kinds, ...(accBox ? { accountsAccess: accBox.checked } : {}) });
          toast('লেজার সেভ হয়েছে', 'ok'); close(); refresh();
        } catch (err) { errToast(err); }
      });
    },
  });
}

async function entryModal(L, cur, preset = {}) {
  const accs = L.accounts.filter((a) => !a.virtual && a.active !== false);
  if (!accs.length) { toast('আগে সেটআপে একটা অ্যাকাউন্ট যোগ করুন', 'err'); return setupModal(); }
  const e = cur ? { type: cur.type || (cur.transfer ? 'transfer' : cur.dir), date: cur.date, amount: cur.amount, accountId: cur.accountId || cur.account, toAccountId: cur.toAccountId, title: cur.rawTitle || '', cat: cur.cat, party: cur.party, ref: cur.ref, note: cur.note, proofs: [...(cur.proofs || [])] } : { type: preset.type || 'in', date: preset.date || S.today, accountId: preset.accountId || '', amount: preset.amount || '', title: preset.title || '', cat: preset.cat || '', party: preset.party || '', ref: preset.ref || '', note: preset.note || '', proofs: [] };
  let type = e.type; const proofs = e.proofs;
  const accOpts = (v) => accs.map((a) => `<option value="${a._id}" ${a._id === v ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
  modal({
    title: cur ? 'এন্ট্রি বদলান' : 'নতুন এন্ট্রি',
    body: `<form id="leF" class="lg-form">
      <div class="lg-type">${[['in', 'ক্রেডিট · জমা', 'arrowUp'], ['out', 'ডেবিট · খরচ', 'arrowUp'], ['transfer', 'ট্রান্সফার', 'arrowRight']].map(([k, l, ic]) => `<button type="button" data-t="${k}" class="${type === k ? 'on' : ''} ${k}">${icon(ic)} ${l}</button>`).join('')}</div>
      <label class="lg-big"><small>টাকার অংক</small><div class="lg-tkin"><em>৳</em><input name="amount" type="number" step="0.01" min="0" value="${e.amount || ''}" placeholder="0" required></div></label>
      <div class="lg-f2"><label><small>তারিখ</small><input type="date" name="date" value="${e.date}" min="${L.start}" required></label>
        <label><small id="leAccL">কোন অ্যাকাউন্টে</small><select name="accountId">${accOpts(e.accountId)}</select></label></div>
      <label class="lg-to"><small>কোন অ্যাকাউন্টে যাবে</small><select name="toAccountId">${accOpts(e.toAccountId || (accs.find((a) => a._id !== (e.accountId || accs[0]._id)) || {})._id)}</select></label>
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
      f.accountId.onchange = () => { if (f.toAccountId.value === f.accountId.value) { const o = accs.find((a) => a._id !== f.accountId.value); if (o) f.toAccountId.value = o._id; } };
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

// Click "+৳50,000" on an account → every entry behind that number, with the fix right there
async function historyModal(L, acc, dir0, from, to) {
  if (!acc) return;
  let dir = dir0 || 'in';
  const accName = (id) => (L.accounts.find((a) => a._id === id) || {}).name || 'অনির্ধারিত';
  const one = from === to;
  const load = () => get('/api/ledger' + qs({ from, to, account: acc._id, limit: 3000 }));
  let D = await load();
  modal({
    title: `${acc.name} — ${one ? dateFmt(from) : dateFmt(from) + ' – ' + dateFmt(to)}`, wide: true,
    body: '<div id="hsB"></div>',
    foot: '<button class="btn" data-close>বন্ধ</button><button class="btn" data-stmt>পুরো স্টেটমেন্ট দেখুন</button>',
    onMount: (m, close) => {
      const draw = () => {
        const a = D.accounts.find((x) => x._id === acc._id) || acc;
        const rows = [...D.rows].reverse().filter((r) => dir === 'all' || r.dir === dir);
        const by = {}; rows.forEach((r) => { const k = r.transfer ? 'ট্রান্সফার' : r.src === 'manual' ? (r.cat || 'হাতে দেওয়া') : r.method || '(মাধ্যম লেখা নেই)'; by[k] = by[k] || { n: 0, sum: 0 }; by[k].n++; by[k].sum += r.amount; });
        m.querySelector('#hsB').innerHTML = `
          <div class="lg-hs">
            <div><small>ওপেনিং ব্যালেন্স</small><b>${hb(a.open)}</b></div><div class="in"><small>ক্রেডিট (জমা)</small><b>+${money(a.in)}</b></div><div class="out"><small>ডেবিট (খরচ)</small><b>−${money(a.out)}</b></div><div><small>ক্লোজিং ব্যালেন্স</small><b class="${SHOW && a.close < 0 ? 'neg' : ''}">${hb(a.close)}</b></div></div>
          <div class="lg-hst">${[['in', 'ক্রেডিট'], ['out', 'ডেবিট'], ['all', 'সব']].map(([k, l]) => `<button type="button" data-d="${k}" class="${dir === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          ${Object.keys(by).length ? `<div class="lg-hby">${Object.entries(by).sort((x, y) => y[1].sum - x[1].sum).map(([k, v]) => `<span><b>${esc(k)}</b> ${money(v.sum)} · ${v.n}টা</span>`).join('')}</div>` : ''}
          <div class="lg-hl">${rows.map((r) => `<div class="lg-hr">
            <span class="lg-gt">${one ? bdTime(r.at) : dShort(r.date) + ' · ' + bdTime(r.at)}</span>
            <span class="lg-hn"><b>${esc(r.transfer ? r.title : r.party || r.title)}</b><small>${esc(r.transfer ? (r.party || r.note || '') : (r.party ? r.title : SRC[r.src]))}${r.src !== 'manual' ? ' · ' + esc(r.method || 'মাধ্যম নেই') : ''}${r.team ? ' · ' + esc(r.team) : ''}${r.ref ? ' · ' + esc(r.ref) : ''}${r.edited ? ' · এডিট হয়েছে' : ''}${r.moved ? ' · হাতে সরানো' : ''}${r.unverified ? ' · <span class="warn">যাচাই হয়নি</span>' : ''}</small></span>
            <b class="${r.dir === 'in' ? 'cr' : 'dr'}">${r.dir === 'in' ? '+' : '−'}${money(r.amount)}</b>
            <span class="lg-hx">${r.payId ? `<button class="btn sm" data-pay="${r.id}">${icon('edit')} মাধ্যম ঠিক করুন</button>` : ''}${r.src !== 'manual' ? `<button class="btn sm ghost" data-mv="${r.id}" title="শুধু লেজারে অন্য অ্যাকাউন্টে সরান">${icon('arrowRight')}</button>` : ''}${r.saleId ? `<button class="btn sm ghost" data-sale="${r.saleId}" title="সেল দেখুন">${icon('eye')}</button>` : ''}${r.src === 'manual' ? `<button class="btn sm ghost" data-ed="${r.entryId}">${icon('edit')}</button>` : ''}</span></div>`).join('') || '<div class="lg-empty">কিছু নেই</div>'}</div>`;
      };
      const reload = async () => { D = await load(); draw(); refresh(); };
      m.querySelector('#hsB').onclick = (e) => {
        const t = e.target.closest('button'); if (!t) return;
        if (t.dataset.d) { dir = t.dataset.d; return draw(); }
        const row = (id) => D.rows.find((r) => r.id === id);
        if (t.dataset.pay) { const r = row(t.dataset.pay); return editPaymentModal({ _id: r.payId, amount: r.amount, method: r.method, date: r.date, trxId: r.ref, note: r.pnote, edits: [] }, reload); }
        if (t.dataset.mv) return moveModal(D, row(t.dataset.mv), reload);
        if (t.dataset.sale) return openSaleDrawer(t.dataset.sale);
        if (t.dataset.ed) { const r = D.rows.find((x) => x.entryId === t.dataset.ed); return entryModal(D, r); }
      };
      m.querySelector('[data-stmt]').onclick = () => { try { const st = JSON.parse(localStorage.getItem(LS) || '{}'); st.account = acc._id; st.tab = 'statement'; localStorage.setItem(LS, JSON.stringify(st)); } catch { /* storage off */ } close(); refresh(); };
      draw();
    },
  });
}

function moveModal(L, r, done) {
  if (!r) return;
  const accs = L.accounts.filter((a) => !a.virtual);
  modal({
    title: 'এই লেনদেনের অ্যাকাউন্ট',
    body: `<div class="lg-form"><div class="lg-ckres"><b>${esc(r.party || r.title)}</b> · ${tk(r.amount)} · ${dateFmt(r.date)}<br><small class="muted">মাধ্যম: ${esc(r.method || '(লেখা নেই)')}</small></div>
      <label><small>টাকাটা আসলে কোন অ্যাকাউন্টে ${r.dir === 'in' ? 'ঢুকেছে' : 'থেকে গেছে'}</small><select id="mvA">${accs.map((a) => `<option value="${a._id}" ${a._id === r.account ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <p class="small muted">শুধু এই একটা লেনদেন বদলাবে। একই মাধ্যমের সব লেনদেন বদলাতে "পেমেন্ট মাধ্যম → অ্যাকাউন্ট" থেকে বদলান। সেল বা খরচের আসল এন্ট্রি বদলায় না।</p></div>`,
    foot: `${r.moved ? '<button class="btn" data-reset style="margin-right:auto">আগের মতো করুন</button>' : ''}<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ করুন</button>`,
    onMount: (m, close) => {
      m.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => { try { await put('/api/ledger/assign', { ref: r.id, accountId: m.querySelector('#mvA').value }); toast('সরানো হয়েছে', 'ok'); close(); if (done) done(); else refresh(); } catch (err) { errToast(err); } });
      const rs = m.querySelector('[data-reset]'); if (rs) rs.onclick = async () => { await put('/api/ledger/assign', { ref: r.id, accountId: '' }); close(); if (done) done(); else refresh(); };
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
      <div class="lg-ckres" id="ckR">সফটওয়্যারের হিসাবে আছে <b>${hb(a.close)}</b></div>
      <label class="lg-ckadj"><input type="checkbox" id="ckJ"> পার্থক্য থাকলে সেটা "সমন্বয়" এন্ট্রি হিসেবে বসিয়ে দিন</label></div>`,
    foot: '<button class="btn" data-close>বন্ধ</button><button class="btn primary" data-ok>মিলিয়ে দেখুন</button>',
    onMount: (m, close) => {
      const inp = m.querySelector('#ckA');
      inp.oninput = () => { const d = (Number(inp.value) || 0) - a.close; m.querySelector('#ckR').innerHTML = `সফটওয়্যারের হিসাবে আছে <b>${signed(a.close)}</b>${inp.value ? ` · পার্থক্য <b class="${Math.abs(d) < 1 ? 'ok' : 'bad'}">${Math.abs(d) < 1 ? 'নেই ✓' : signed(d)}</b>` : ''}`; };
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
    <div class="s"><div><small>ওপেনিং ব্যালেন্স</small><b>${signed(sel ? sel.open : T.open)}</b></div><div><small>ক্রেডিট (জমা)</small><b>${tk(sel ? sel.in : T.in)}</b></div><div><small>ডেবিট (খরচ)</small><b>${tk(sel ? sel.out : T.out)}</b></div><div><small>ক্লোজিং ব্যালেন্স</small><b>${signed(sel ? sel.close : T.close)}</b></div></div>
    <table><thead><tr><th>তারিখ</th><th>বিবরণ</th><th>অ্যাকাউন্ট</th><th class="n">ক্রেডিট</th><th class="n">ডেবিট</th><th class="n">ব্যালেন্স</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${dateFmt(r.date)}</td><td>${esc(r.party || r.title)}${r.party ? `<br><small>${esc(r.title)}${r.ref ? ' · ' + esc(r.ref) : ''}</small>` : ''}</td><td>${esc(accName(r.account))}</td><td class="n">${r.dir === 'in' ? tk(r.amount) : ''}</td><td class="n">${r.dir === 'out' ? tk(r.amount) : ''}</td><td class="n">${signed(r.bal)}</td></tr>`).join('')}
    </tbody></table></body></html>`);
  w.document.close(); setTimeout(() => { try { w.focus(); w.print(); } catch { /* closed */ } }, 700);
}

// The phone tab bar's + button: a ledger credit / debit from any page
export async function quickLedgerEntry(type) {
  const L = await get('/api/ledger' + qs({ from: S.today, to: S.today, limit: 1 }));
  if (!L.setup) { location.hash = '#/ledger'; return; }
  entryModal(L, null, { type });
}

// shared with the ledger's other sections (bank statement, dollar wallet, budget, reports)
export const ledgerShown = () => SHOW;
export function toggleLedgerShow() { SHOW = !SHOW; clearTimeout(hideT); if (SHOW && !IS_PHONE()) hideT = setTimeout(() => { SHOW = false; if (location.hash.startsWith('#/ledger')) refresh(); }, 120000); refresh(); }
export { report, entryModal, MASK, loadState as ledgerState, saveState as saveLedgerState };

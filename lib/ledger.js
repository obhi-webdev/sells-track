// লেজার — the company's cash book across its accounts (banks, bKash, cash …).
// Money in (ক্রেডিট) comes by itself from sale payments; money out (ডেবিট) comes by itself from paid
// expenses (salary, vendors, refunds …). Both are read live, so fixing a payment or an expense fixes the
// ledger too. The CEO adds anything else by hand: money in, money out, or a transfer between accounts.
// Only the CEO can see or change it.
'use strict';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const KINDS = ['bank', 'mobile', 'cash', 'other'];
const IN_CATS = ['সেল পেমেন্ট', 'মালিকের বিনিয়োগ (Capital)', 'লোন গ্রহণ', 'ধার ফেরত পাওয়া', 'ব্যাংক সুদ / প্রফিট', 'সম্পদ বিক্রি', 'অন্যান্য আয়'];
const OUT_CATS = ['মালিকের উত্তোলন (Drawings)', 'লোন পরিশোধ', 'ধার দেওয়া (Advance)', 'ব্যাংক চার্জ', 'সম্পদ কেনা (ল্যাপটপ, ক্যামেরা …)', 'ট্যাক্স / ভ্যাট', 'অফিস খরচ', 'অন্যান্য খরচ'];
// What kind of money movement a category is — so the CEO sees real spending apart from dollar stock, owner's money and loans
const KIND_LABEL = { income: 'আয়', expense: 'পরিচালন খরচ', cogs: 'ডলার / সরাসরি খরচ', asset: 'সম্পদ কেনা', drawings: 'মালিকের উত্তোলন', capital: 'মালিকের বিনিয়োগ', loan: 'লোন / ধার', refund: 'রিফান্ড', tax: 'ট্যাক্স', transfer: 'ট্রান্সফার', other: 'অন্যান্য' };
function guessKind(cat, dir) {
  const c = String(cat || '').toLowerCase();
  if (/ট্রান্সফার/.test(c)) return 'transfer';
  if (/vendor|dollar|ডলার|ad account|boost|outsourc/.test(c)) return 'cogs';
  if (/refund|রিফান্ড/.test(c)) return 'refund';
  if (/drawing|উত্তোলন|private|ব্যক্তিগত/.test(c)) return 'drawings';
  if (/capital|বিনিয়োগ/.test(c)) return 'capital';
  if (/loan|লোন|ধার|advance/.test(c)) return 'loan';
  if (/সম্পদ|asset|laptop|camera|furniture/.test(c)) return 'asset';
  if (/tax|vat|ট্যাক্স|ভ্যাট/.test(c)) return 'tax';
  if (dir === 'in') return /সেল|sale/.test(c) ? 'income' : /সুদ|প্রফিট|আয়/.test(c) ? 'income' : 'other';
  return 'expense';
}

function register({ route, db, calc, fail, str, log }) {
  const conf = () => calc.settings().ledger || {};
  // CEO always; the Accounts login only when the CEO has handed the ledger to the accounts manager
  const ceo = (ctx) => { const r = ctx.user && ctx.user.role; if (r === 'ceo' || (r === 'accounts' && conf().accountsAccess)) return; fail(403, 'লেজার শুধু CEO দেখতে পারেন'); };
  const ceoReal = (ctx) => { if (!ctx.user || ctx.user.role !== 'ceo') fail(403, 'এটা শুধু CEO বদলাতে পারেন'); };
  const kindOf = (cat, dir) => (conf().kinds || {})[cat] || guessKind(cat, dir);
  const kindFor = (m) => (m.transfer ? 'transfer' : m.adjust ? 'other' : (conf().kinds || {})[m.cat] ? kindOf(m.cat, m.dir) : m.ekind === 'vendor' ? 'cogs' : m.ekind === 'refund' ? 'refund' : kindOf(m.cat, m.dir));
  const key = (m) => String(m || '').trim().toLowerCase();
  const accounts = () => db.all('ledgerAccounts').sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const UNMAPPED = '_unmapped';
  const accountFor = (method) => { const m = conf().map || {}; const id = m[key(method)]; return id && db.get('ledgerAccounts', id) ? id : UNMAPPED; };
  // one transaction moved to another account by hand ("Bank Transfer" that really went to BRAC)
  const overrides = () => new Map(db.all('ledgerOverrides').map((o) => [o.ref, o.accountId]));
  const pick = (ov, ref, method) => { const o = ov.get(ref); return o && db.get('ledgerAccounts', o) ? o : accountFor(method); };
  // best guess of the account a payment method belongs to: "bKash (NAFI Personal)" → "bkash nafi"
  const ALIAS = [[/dutch|dbbl/, 'dbbl dutch'], [/brac/, 'brac'], [/city/, 'city'], [/pubali/, 'pubali'], [/islami|ibbl/, 'islami ibbl'], [/eastern|ebl/, 'ebl eastern'], [/bkash|bikash/, 'bkash'], [/nagad/, 'nagad'], [/rocket/, 'rocket'], [/upay/, 'upay'], [/cash|hand|ক্যাশ|নগদ টাকা/, 'cash']];
  const words = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ').split(' ').filter((w) => w && !['personal', 'payment', 'account', 'bank', 'ltd', 'plc', 'merchant'].includes(w));
  function suggest(method, accs) {
    const m = String(method || '').toLowerCase(); let best = null; let bs = 0; let tie = false;
    const fam = (t) => { const x = ALIAS.find(([re]) => re.test(String(t).toLowerCase())); return x ? x[1].split(' ')[0] : ''; };
    const mf = fam(m); const mw = words(m);
    for (const a of accs) {
      const af = fam(a.name); const aw = words(a.name);
      let sc = 0;
      if (mf && af && mf === af) sc += 5; else if (mf && af && mf !== af) continue;
      sc += mw.filter((w) => aw.includes(w)).length * 3;
      if (a.name.toLowerCase() === m) sc += 10;
      if (sc > bs) { bs = sc; best = a; tie = false; } else if (sc === bs && sc > 0) tie = true;
    }
    return bs >= 5 && !tie ? best._id : ''; // two bKash accounts and a plain "bKash" → don't guess
  }
  const dhakaDay = (iso) => new Date(new Date(iso).getTime() + 6 * 36e5).toISOString().slice(0, 10);

  // every movement since the ledger's start, newest data each time
  function movements() {
    const start = conf().start; if (!start) return [];
    const out = []; const ov = overrides();
    const teams = new Map(db.all('teams').map((t) => [t._id, t.name]));
    for (const p of db.all('payments', (x) => x.date >= start && Number(x.amount) > 0)) {
      const s = db.get('sales', p.saleId) || {}; const c = db.get('clients', s.clientId) || {};
      out.push({
        id: 'p:' + p._id, src: 'sale', date: p.date, at: p.createdAt || '', dir: 'in', amount: r2(p.amount), account: pick(ov, 'p:' + p._id, p.method), moved: ov.has('p:' + p._id), method: p.method || '',
        party: c.name || c.pageName || '', title: 'সেল পেমেন্ট' + ((s.items || []).length ? ' — ' + s.items.map((i) => i.name).filter(Boolean).slice(0, 2).join(', ') : ''),
        cat: 'সেল পেমেন্ট', ref: p.trxId || '', team: teams.get(p.teamId) || '', saleId: p.saleId, payId: p._id, pnote: p.note || '', note: p.verified ? '' : 'যাচাই হয়নি', unverified: !p.verified, edited: (p.edits || []).length > 0,
      });
    }
    for (const e of db.all('expenses', (x) => x.date >= start && x.status === 'approved' && x.paymentStatus !== 'unpaid' && Number(x.paisa) > 0)) {
      out.push({
        id: 'e:' + e._id, src: 'expense', date: e.date, at: e.createdAt || '', dir: 'out', amount: r2(e.paisa / 100), account: pick(ov, 'e:' + e._id, e.method), moved: ov.has('e:' + e._id), method: e.method || '',
        party: e.payee || e.vendorName || e.clientName || '', title: e.categoryName || 'খরচ', cat: e.categoryName || 'খরচ', ref: e.ref || '', expenseNo: e.no || '', note: e.note || '',
        team: e.teamId ? teams.get(e.teamId) || '' : '', ekind: e.kind || '', usd: Number(e.usd) > 0 ? Number(e.usd) : 0,
      });
    }
    for (const m of db.all('ledgerEntries', (x) => x.date >= start && !x.void)) {
      const base = { src: 'manual', date: m.date, at: m.createdAt || '', amount: r2(m.amount), party: m.party || '', cat: m.cat || '', ref: m.ref || '', note: m.note || '', entryId: m._id, by: m.by || '', proofs: m.proofs || [], type: m.type, accountId: m.accountId, toAccountId: m.toAccountId || null, rawTitle: m.title || '' };
      if (m.type === 'transfer') {
        const a = (db.get('ledgerAccounts', m.accountId) || {}).name || ''; const b = (db.get('ledgerAccounts', m.toAccountId) || {}).name || '';
        out.push({ ...base, id: 'm:' + m._id + ':o', dir: 'out', account: m.accountId, title: `ট্রান্সফার → ${b}`, cat: 'ট্রান্সফার', transfer: true });
        out.push({ ...base, id: 'm:' + m._id + ':i', dir: 'in', account: m.toAccountId, title: `ট্রান্সফার ← ${a}`, cat: 'ট্রান্সফার', transfer: true });
      } else {
        out.push({ ...base, id: 'm:' + m._id, dir: m.type === 'in' ? 'in' : 'out', account: m.accountId, title: m.title || m.cat || (m.type === 'in' ? 'জমা' : 'খরচ'), adjust: !!m.adjust });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.at).localeCompare(String(b.at)) || (a.dir === b.dir ? 0 : a.dir === 'in' ? -1 : 1)); // a day reads in the order it happened
  }

  const methodsSeen = () => {
    const start = conf().start || '0000';
    const seen = new Map();
    const add = (m, dir, amt) => { const k = key(m) || '(খালি)'; const x = seen.get(k) || { method: String(m || '').trim() || '(খালি)', key: k, in: 0, out: 0, n: 0 }; x[dir] += amt; x.n++; seen.set(k, x); };
    db.all('payments', (p) => p.date >= start).forEach((p) => add(p.method, 'in', Number(p.amount) || 0));
    db.all('expenses', (e) => e.date >= start && e.status === 'approved' && e.paymentStatus !== 'unpaid').forEach((e) => add(e.method, 'out', (Number(e.paisa) || 0) / 100));
    (calc.settings().paymentMethods || []).forEach((m) => { if (!seen.has(key(m))) seen.set(key(m), { method: m, key: key(m), in: 0, out: 0, n: 0 }); });
    return [...seen.values()].map((x) => ({ ...x, in: r2(x.in), out: r2(x.out) })).sort((a, b) => b.n - a.n);
  };

  route('GET', '/api/ledger/setup', async (ctx) => {
    ceo(ctx);
    const accs = accounts().filter((a) => a.active !== false);
    const cats = [...new Set([...db.all('expenseCategories').map((c) => c.name), ...OUT_CATS, ...IN_CATS])];
    return { start: conf().start || '', map: conf().map || {}, accounts: accounts(), methods: methodsSeen().map((m) => ({ ...m, suggest: suggest(m.method, accs) })), inCats: IN_CATS, outCats: OUT_CATS, today: calc.today(),
      accountsAccess: !!conf().accountsAccess, kindLabels: KIND_LABEL, cats: cats.map((c) => ({ name: c, kind: kindOf(c, IN_CATS.includes(c) ? 'in' : 'out'), set: !!(conf().kinds || {})[c] })), ceo: ctx.user.role === 'ceo' };
  });
  route('PUT', '/api/ledger/setup', async (ctx) => {
    ceo(ctx);
    const b = ctx.body || {}; const cur = conf(); const next = { ...cur };
    if (b.start != null) { if (!isDate(b.start)) fail(400, 'শুরুর তারিখ দিন'); next.start = b.start; }
    if (b.accountsAccess != null) { ceoReal(ctx); next.accountsAccess = !!b.accountsAccess; }
    if (b.kinds && typeof b.kinds === 'object') { const k = {}; for (const [c, v] of Object.entries(b.kinds)) if (KIND_LABEL[v]) k[String(c).slice(0, 80)] = v; next.kinds = k; }
    if (b.map && typeof b.map === 'object') {
      const map = {};
      for (const [k, v] of Object.entries(b.map)) if (v && db.get('ledgerAccounts', v)) map[key(k)] = v;
      next.map = map;
    }
    await db.update('settings', 'main', { ledger: next });
    await log(ctx, 'update', 'ledger', 'setup', `লেজার সেটআপ বদলানো${b.start ? ' — শুরু ' + b.start : ''}`);
    return next;
  });

  route('PUT', '/api/ledger/map', async (ctx) => {
    ceo(ctx);
    const b = ctx.body || {}; const k = key(b.method); if (!k) fail(400, 'মাধ্যম দিন');
    if (b.accountId && !db.get('ledgerAccounts', b.accountId)) fail(400, 'অ্যাকাউন্ট পাওয়া যায়নি');
    const map = { ...(conf().map || {}) }; if (b.accountId) map[k] = b.accountId; else delete map[k];
    await db.update('settings', 'main', { ledger: { ...conf(), map } });
    await log(ctx, 'update', 'ledger', 'map', `লেজার: "${b.method}" → ${b.accountId ? db.get('ledgerAccounts', b.accountId).name : 'অনির্ধারিত'}`);
    return { ok: true };
  });
  route('PUT', '/api/ledger/assign', async (ctx) => {
    ceo(ctx);
    const b = ctx.body || {}; const ref = String(b.ref || '');
    if (!/^[pe]:[\w-]+$/.test(ref)) fail(400, 'লেনদেন পাওয়া যায়নি');
    const cur = db.find('ledgerOverrides', (o) => o.ref === ref);
    if (!b.accountId) { if (cur) await db.remove('ledgerOverrides', cur._id); return { ok: true }; }
    const acc = db.get('ledgerAccounts', b.accountId) || fail(400, 'অ্যাকাউন্ট পাওয়া যায়নি');
    if (cur) await db.update('ledgerOverrides', cur._id, { accountId: acc._id }); else await db.insert('ledgerOverrides', { ref, accountId: acc._id });
    await log(ctx, 'update', 'ledger', ref, `লেজার: একটা লেনদেন ${acc.name}-এ সরানো`);
    return { ok: true };
  });

  // ---- accounts
  function accInput(b) {
    const name = str(b.name, 60).trim() || fail(400, 'অ্যাকাউন্টের নাম দিন');
    return { name, kind: KINDS.includes(b.kind) ? b.kind : 'bank', number: str(b.number, 40), opening: r2(b.opening), note: str(b.note, 200), active: b.active !== false };
  }
  route('POST', '/api/ledger/accounts', async (ctx) => {
    ceo(ctx);
    const v = accInput(ctx.body || {});
    if (db.find('ledgerAccounts', (a) => a.name.toLowerCase() === v.name.toLowerCase())) fail(400, 'এই নামে অ্যাকাউন্ট আগেই আছে');
    const d = await db.insert('ledgerAccounts', { ...v, order: accounts().length, createdAt: new Date().toISOString() });
    // a method with the same name goes to this account by itself
    const map = { ...(conf().map || {}) };
    if (!map[key(v.name)]) { map[key(v.name)] = d._id; await db.update('settings', 'main', { ledger: { ...conf(), map } }); }
    await log(ctx, 'create', 'ledger', d._id, `লেজার অ্যাকাউন্ট: ${v.name} (শুরুর ব্যালেন্স ৳${v.opening})`);
    return d;
  });
  route('PUT', '/api/ledger/accounts/:id', async (ctx) => {
    ceo(ctx);
    const a = db.get('ledgerAccounts', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    const v = accInput({ ...a, ...ctx.body });
    if (db.find('ledgerAccounts', (x) => x._id !== a._id && x.name.toLowerCase() === v.name.toLowerCase())) fail(400, 'এই নামে অ্যাকাউন্ট আগেই আছে');
    const d = await db.update('ledgerAccounts', a._id, v);
    if (r2(a.opening) !== v.opening) await log(ctx, 'update', 'ledger', a._id, `${v.name} শুরুর ব্যালেন্স ৳${a.opening} → ৳${v.opening}`);
    return d;
  });
  route('DELETE', '/api/ledger/accounts/:id', async (ctx) => {
    ceo(ctx);
    const a = db.get('ledgerAccounts', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    const used = movements().some((m) => m.account === a._id);
    if (used) { await db.update('ledgerAccounts', a._id, { active: false }); return { ok: true, archived: true }; }
    await db.remove('ledgerAccounts', a._id);
    const map = { ...(conf().map || {}) }; for (const k of Object.keys(map)) if (map[k] === a._id) delete map[k];
    await db.update('settings', 'main', { ledger: { ...conf(), map } });
    await log(ctx, 'delete', 'ledger', a._id, `লেজার অ্যাকাউন্ট মোছা: ${a.name}`);
    return { ok: true };
  });

  // ---- manual entries
  function entryInput(b) {
    const type = ['in', 'out', 'transfer'].includes(b.type) ? b.type : fail(400, 'ধরন বাছুন');
    const date = isDate(b.date) ? b.date : fail(400, 'তারিখ দিন');
    if (conf().start && date < conf().start) fail(400, `লেজার ${conf().start} থেকে শুরু — তার আগের তারিখ দেওয়া যাবে না`);
    const amount = r2(b.amount); if (!(amount > 0)) fail(400, 'টাকার অংক দিন');
    const acc = db.get('ledgerAccounts', b.accountId) || fail(400, 'অ্যাকাউন্ট বাছুন');
    const doc = { type, date, amount, accountId: acc._id, title: str(b.title, 120), cat: str(b.cat, 60), party: str(b.party, 120), ref: str(b.ref, 80), note: str(b.note, 300),
      proofs: (Array.isArray(b.proofs) ? b.proofs : []).map((u) => str(u, 200)).filter((u) => /^\/(media|uploads)\/[\w.-]+$/.test(u)).slice(0, 10) };
    if (type === 'transfer') {
      const to = db.get('ledgerAccounts', b.toAccountId) || fail(400, 'কোন অ্যাকাউন্টে যাবে বাছুন');
      if (to._id === acc._id) fail(400, 'একই অ্যাকাউন্টে ট্রান্সফার হয় না');
      doc.toAccountId = to._id;
    }
    return doc;
  }
  route('POST', '/api/ledger/entries', async (ctx) => {
    ceo(ctx);
    const v = entryInput(ctx.body || {});
    const d = await db.insert('ledgerEntries', { ...v, by: ctx.user.name || 'CEO', createdAt: new Date().toISOString() });
    await log(ctx, 'create', 'ledger', d._id, `লেজার ${v.type === 'in' ? 'জমা' : v.type === 'out' ? 'খরচ' : 'ট্রান্সফার'} ৳${v.amount} ${v.title || v.cat || ''}`);
    return d;
  });
  route('PUT', '/api/ledger/entries/:id', async (ctx) => {
    ceo(ctx);
    const cur = db.get('ledgerEntries', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    const v = entryInput({ ...cur, ...ctx.body });
    const d = await db.update('ledgerEntries', cur._id, { ...v, editedAt: new Date().toISOString() });
    await log(ctx, 'update', 'ledger', d._id, `লেজার এন্ট্রি বদলানো: ৳${cur.amount} → ৳${v.amount}`);
    return d;
  });
  route('DELETE', '/api/ledger/entries/:id', async (ctx) => {
    ceo(ctx);
    const cur = db.get('ledgerEntries', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    await db.update('ledgerEntries', cur._id, { void: true, voidAt: new Date().toISOString(), voidBy: ctx.user.name || 'CEO' });
    await log(ctx, 'delete', 'ledger', cur._id, `লেজার এন্ট্রি বাতিল: ৳${cur.amount} ${cur.title || cur.cat || ''}`);
    return { ok: true };
  });

  // ---- balance check: count the real balance, see the gap, post it as an adjustment if wanted
  route('POST', '/api/ledger/check', async (ctx) => {
    ceo(ctx);
    const b = ctx.body || {};
    const acc = db.get('ledgerAccounts', b.accountId) || fail(400, 'অ্যাকাউন্ট বাছুন');
    const date = isDate(b.date) ? b.date : calc.today();
    const actual = r2(b.actual);
    const sys = r2(acc.opening + movements().filter((m) => m.account === acc._id && m.date <= date).reduce((s, m) => s + (m.dir === 'in' ? m.amount : -m.amount), 0));
    const diff = r2(actual - sys);
    const rec = await db.insert('ledgerChecks', { accountId: acc._id, date, actual, system: sys, diff, by: ctx.user.name || 'CEO', at: new Date().toISOString() });
    if (b.adjust && Math.abs(diff) >= 0.01) {
      await db.insert('ledgerEntries', { type: diff > 0 ? 'in' : 'out', date, amount: Math.abs(diff), accountId: acc._id, title: 'ব্যালেন্স মিলানো (সমন্বয়)', cat: 'সমন্বয়', party: '', ref: '', note: `গুনে পাওয়া ৳${actual}, হিসাবে ছিল ৳${sys}`, proofs: [], adjust: true, by: ctx.user.name || 'CEO', createdAt: new Date().toISOString() });
      await log(ctx, 'create', 'ledger', rec._id, `${acc.name} ব্যালেন্স সমন্বয় ৳${diff}`);
    }
    return { ...rec, adjusted: !!(b.adjust && Math.abs(diff) >= 0.01) };
  });

  // ---- the book itself
  route('GET', '/api/ledger', async (ctx) => {
    ceo(ctx);
    const c = conf(); if (!c.start) return { setup: false };
    const q = ctx.query || {};
    const from = isDate(q.from) && q.from > c.start ? q.from : c.start;
    const to = isDate(q.to) ? q.to : calc.today();
    const accs = accounts();
    const all = movements();
    const known = new Set(accs.map((a) => a._id));
    const hasUnmapped = all.some((m) => !known.has(m.account));
    const accList = [...accs, ...(hasUnmapped ? [{ _id: UNMAPPED, name: 'অনির্ধারিত', kind: 'other', opening: 0, active: true, virtual: true }] : [])];
    const per = new Map(accList.map((a) => [a._id, { opening: r2(a.opening), in: 0, out: 0, tin: 0, tout: 0 }]));
    for (const m of all) {
      const p = per.get(known.has(m.account) ? m.account : UNMAPPED); if (!p) continue;
      if (m.date < from) p.opening += m.dir === 'in' ? m.amount : -m.amount;
      else if (m.date <= to) { p[m.dir] += m.amount; if (m.transfer) p[m.dir === 'in' ? 'tin' : 'tout'] += m.amount; }
    }
    const acctOut = accList.map((a) => { const p = per.get(a._id); return { ...a, open: r2(p.opening), in: r2(p.in), out: r2(p.out), tin: r2(p.tin), tout: r2(p.tout), close: r2(p.opening + p.in - p.out), lastCheck: db.all('ledgerChecks', (x) => x.accountId === a._id).sort((x, y) => String(y.at).localeCompare(String(x.at)))[0] || null }; })
      .filter((a) => a.active !== false || a.open || a.in || a.out);
    // rows in the window, with the running balance of whatever is selected
    const acc = q.account && per.has(q.account) ? q.account : '';
    const dir = q.dir === 'in' || q.dir === 'out' ? q.dir : '';
    const src = ['sale', 'expense', 'manual'].includes(q.src) ? q.src : '';
    const term = String(q.q || '').trim().toLowerCase();
    all.forEach((m) => { m.kind = kindFor(m); });
    let running = acc ? acctOut.find((a) => a._id === acc).open : r2(acctOut.reduce((s, a) => s + a.open, 0));
    const rows = [];
    for (const m of all) {
      if (m.date < from || m.date > to) continue;
      const mAcc = known.has(m.account) ? m.account : UNMAPPED;
      if (acc && mAcc !== acc) continue;
      if (!acc && m.transfer && m.dir === 'in') continue; // with all accounts a transfer moves nothing in total: show it once
      running = r2(running + (!acc && m.transfer ? 0 : m.dir === 'in' ? m.amount : -m.amount));
      if (dir && (m.dir !== dir || (!acc && m.transfer))) continue;
      if (src && m.src !== src) continue;
      if (term && ![m.party, m.title, m.ref, m.note, m.cat, m.team, m.method].some((x) => String(x || '').toLowerCase().includes(term))) continue;
      rows.push({ ...m, account: mAcc, bal: running });
    }
    const real = all.filter((m) => m.date >= from && m.date <= to && !m.transfer);
    const kindSum = {}; real.forEach((m) => { const k = m.kind; kindSum[k] = kindSum[k] || { kind: k, label: KIND_LABEL[k] || k, in: 0, out: 0, n: 0 }; kindSum[k][m.dir] = r2(kindSum[k][m.dir] + m.amount); kindSum[k].n++; });
    const dol = db.all('expenses', (e) => e.date >= from && e.date <= to && e.date >= c.start && e.status === 'approved' && e.paymentStatus !== 'unpaid' && e.kind === 'vendor');
    const dollars = { bdt: r2(dol.reduce((x, e) => x + e.paisa / 100, 0)), usd: r2(dol.reduce((x, e) => x + (Number(e.usd) || 0), 0)), n: dol.length, noUsd: dol.filter((e) => !(Number(e.usd) > 0)).length };
    dollars.rate = dollars.usd ? r2(dol.filter((e) => Number(e.usd) > 0).reduce((x, e) => x + e.paisa / 100, 0) / dollars.usd) : 0;
    const sales = r2(real.filter((m) => m.kind === 'income' && m.src === 'sale').reduce((x, m) => x + m.amount, 0));
    const pick2 = (k) => r2(real.filter((m) => m.kind === k && m.dir === 'out').reduce((x, m) => x + m.amount, 0));
    const pl = { sales, refunds: pick2('refund'), cogs: pick2('cogs'), expense: pick2('expense'), tax: pick2('tax') };
    pl.gross = r2(pl.sales - pl.refunds - pl.cogs); pl.net = r2(pl.gross - pl.expense - pl.tax);
    const sum = (f) => r2(real.filter(f).reduce((s, m) => s + m.amount, 0));
    const group = (dirx) => { const g = {}; real.filter((m) => m.dir === dirx).forEach((m) => { const k = m.src === 'sale' ? (m.team || 'সেল') : m.cat || 'অন্যান্য'; g[k] = r2((g[k] || 0) + m.amount); }); return Object.entries(g).sort((a, b) => b[1] - a[1]).map(([name, amount]) => ({ name, amount })); };
    const unmapped = methodsSeen().filter((x) => x.n && !(c.map || {})[x.key]);
    // money per payment method in this window, and where it went
    const mSum = {};
    for (const m of all) {
      if (m.src === 'manual' || m.date < from || m.date > to) continue;
      const k = key(m.method) || '(খালি)'; const x = mSum[k] || (mSum[k] = { method: m.method || '(খালি)', key: k, in: 0, out: 0, n: 0, account: accountFor(m.method) });
      x[m.dir] = r2(x[m.dir] + m.amount); x.n++;
    }
    const liveAccs = accs.filter((a) => a.active !== false);
    const methodList = Object.values(mSum).sort((a, b) => b.n - a.n).map((x) => ({ ...x, suggest: suggest(x.method, liveAccs) }));
    // things that usually mean a missing or wrong entry
    const issues = [];
    const live = accs.filter((a) => a.active !== false);
    const usedAccs = new Set(Object.values(c.map || {}));
    const mappedCount = Object.keys(c.map || {}).length;
    if (live.length > 2 && mappedCount >= 4 && usedAccs.size === 1) issues.push({ k: 'map', level: 'bad', t: `সব ${mappedCount}টা পেমেন্ট মাধ্যম একটাই অ্যাকাউন্টে (${(db.get('ledgerAccounts', [...usedAccs][0]) || {}).name || ''}) যাচ্ছে — তাই বাকি অ্যাকাউন্টের ব্যালেন্স নড়ছে না`, act: 'map', btn: 'মাধ্যম ঠিক করুন' });
    if (unmapped.length) issues.push({ k: 'unmapped', level: 'warn', t: `${unmapped.length}টা পেমেন্ট মাধ্যম কোনো অ্যাকাউন্টে বসানো নেই: ${unmapped.map((x) => x.method).join(', ')}`, act: 'map', btn: 'বসিয়ে দিন' });
    acctOut.filter((a) => !a.virtual && a.close < -0.5).forEach((a) => issues.push({ k: 'neg', level: 'bad', t: `${a.name}-এর ব্যালেন্স মাইনাস (${r2(a.close)}) — আছে তার চেয়ে বেশি খরচ দেখাচ্ছে; কোনো জমা বা ট্রান্সফার এন্ট্রি বাকি, নয়তো খরচটা অন্য অ্যাকাউন্টের`, act: 'acc', id: a._id, btn: 'দেখুন' }));
    const unv = all.filter((m) => m.unverified && m.date >= from && m.date <= to);
    if (unv.length) issues.push({ k: 'unv', level: 'warn', t: `${unv.length}টা সেল পেমেন্ট এখনো যাচাই হয়নি (৳${r2(unv.reduce((x, m) => x + m.amount, 0))}) — টাকা সত্যিই অ্যাকাউন্টে এসেছে কি না মিলিয়ে নিন`, act: 'src', id: 'sale', btn: 'দেখুন' });
    const noM = all.filter((m) => m.src !== 'manual' && !m.method && m.date >= from && m.date <= to);
    if (noM.length) issues.push({ k: 'nomethod', level: 'warn', t: `${noM.length}টা লেনদেনে পেমেন্ট মাধ্যম লেখা নেই — কোন অ্যাকাউন্টের বোঝা যাচ্ছে না`, act: 'map', btn: 'দেখুন' });
    const pend = db.all('expenses', (e) => e.date >= c.start && e.date <= to && (e.status === 'pending' || (e.status === 'approved' && e.paymentStatus === 'unpaid')));
    if (pend.length) issues.push({ k: 'pend', level: 'info', t: `${pend.length}টা খরচ অ্যাপ্রুভাল বা পেমেন্টের অপেক্ষায় (৳${r2(pend.reduce((x, e) => x + e.paisa / 100, 0))}) — পরিশোধ হলে লেজারে নামবে`, act: 'exp', btn: 'খরচ রুম' });
    const stale = live.filter((a) => { const lc = db.all('ledgerChecks', (x) => x.accountId === a._id).sort((x, y) => String(y.date).localeCompare(String(x.date)))[0]; return !lc || lc.date < new Date(Date.parse(calc.today()) - 7 * 864e5).toISOString().slice(0, 10); });
    if (stale.length && all.length) issues.push({ k: 'check', level: 'info', t: `${stale.length}টা অ্যাকাউন্টের ব্যালেন্স গত ৭ দিনে আসল স্টেটমেন্টের সাথে মেলানো হয়নি: ${stale.map((a) => a.name).join(', ')}`, act: 'check', id: stale[0]._id, btn: 'মিলান' });
    // last bank-statement check per account: anything that didn't match is a warning until the next check
    for (const a of live) {
      const rec = db.all('bankRecs', (x) => x.accountId === a._id).sort((x, y) => String(y.at).localeCompare(String(x.at)))[0];
      if (rec && rec.open > 0) issues.unshift({ k: 'bank', level: 'bad', t: `${a.name}: ব্যাংক স্টেটমেন্টের সাথে ${rec.open}টা লেনদেন মেলেনি (${rec.from} – ${rec.to})${rec.balDiff ? ' · ব্যালেন্সে পার্থক্য আছে' : ''}`, act: 'bank', id: a._id, btn: 'দেখুন' });
    }
    return {
      setup: true, start: c.start, from, to, accounts: acctOut,
      totals: { open: r2(acctOut.reduce((s, a) => s + a.open, 0)), in: sum((m) => m.dir === 'in'), out: sum((m) => m.dir === 'out'), close: r2(acctOut.reduce((s, a) => s + a.close, 0)),
        sales: sum((m) => m.src === 'sale'), expenses: sum((m) => m.src === 'expense'), manualIn: sum((m) => m.src === 'manual' && m.dir === 'in'), manualOut: sum((m) => m.src === 'manual' && m.dir === 'out') },
      inBy: group('in'), outBy: group('out'), unmapped, issues, methods: methodList, kinds: Object.values(kindSum), kindLabels: KIND_LABEL, dollars, pl, role: ctx.user.role, accountsAccess: !!c.accountsAccess,
      rows: rows.reverse().slice(0, Math.min(3000, Number(q.limit) || 1500)), total: rows.length,
      inCats: IN_CATS, outCats: OUT_CATS,
    };
  });

  require('./ledger-extra').register({ route, db, calc, fail, str, log, L: { movements, accounts, conf, ceo, ceoReal, kindFor, KIND_LABEL, UNMAPPED, r2, isDate } });
}

module.exports = { register };

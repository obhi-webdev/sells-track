// লেজার — the company's cash book across its accounts (banks, bKash, cash …).
// Money in (ক্রেডিট) comes by itself from sale payments; money out (ডেবিট) comes by itself from paid
// expenses (salary, vendors, refunds …). Both are read live, so fixing a payment or an expense fixes the
// ledger too. The CEO adds anything else by hand: money in, money out, or a transfer between accounts.
// Only the CEO can see or change it.
'use strict';

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const KINDS = ['bank', 'mobile', 'cash', 'other'];
const IN_CATS = ['সেল পেমেন্ট', 'মালিকের বিনিয়োগ', 'লোন নেওয়া', 'ধার ফেরত পাওয়া', 'অন্যান্য আয়'];
const OUT_CATS = ['মালিকের উত্তোলন', 'লোন পরিশোধ', 'ধার দেওয়া', 'ব্যাংক চার্জ', 'অফিস খরচ', 'অন্যান্য খরচ'];

function register({ route, db, calc, fail, str, log }) {
  const ceo = (ctx) => { if (!ctx.user || ctx.user.role !== 'ceo') fail(403, 'লেজার শুধু CEO দেখতে পারেন'); };
  const conf = () => calc.settings().ledger || {};
  const key = (m) => String(m || '').trim().toLowerCase();
  const accounts = () => db.all('ledgerAccounts').sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const UNMAPPED = '_unmapped';
  const accountFor = (method) => { const m = conf().map || {}; const id = m[key(method)]; return id && db.get('ledgerAccounts', id) ? id : UNMAPPED; };
  const dhakaDay = (iso) => new Date(new Date(iso).getTime() + 6 * 36e5).toISOString().slice(0, 10);

  // every movement since the ledger's start, newest data each time
  function movements() {
    const start = conf().start; if (!start) return [];
    const out = [];
    const teams = new Map(db.all('teams').map((t) => [t._id, t.name]));
    for (const p of db.all('payments', (x) => x.date >= start && Number(x.amount) > 0)) {
      const s = db.get('sales', p.saleId) || {}; const c = db.get('clients', s.clientId) || {};
      out.push({
        id: 'p:' + p._id, src: 'sale', date: p.date, at: p.createdAt || '', dir: 'in', amount: r2(p.amount), account: accountFor(p.method), method: p.method || '',
        party: c.name || c.pageName || '', title: 'সেল পেমেন্ট' + ((s.items || []).length ? ' — ' + s.items.map((i) => i.name).filter(Boolean).slice(0, 2).join(', ') : ''),
        cat: 'সেল পেমেন্ট', ref: p.trxId || '', team: teams.get(p.teamId) || '', saleId: p.saleId, note: p.verified ? '' : 'যাচাই হয়নি', unverified: !p.verified,
      });
    }
    for (const e of db.all('expenses', (x) => x.date >= start && x.status === 'approved' && x.paymentStatus !== 'unpaid' && Number(x.paisa) > 0)) {
      out.push({
        id: 'e:' + e._id, src: 'expense', date: e.date, at: e.createdAt || '', dir: 'out', amount: r2(e.paisa / 100), account: accountFor(e.method), method: e.method || '',
        party: e.payee || e.vendorName || e.clientName || '', title: e.categoryName || 'খরচ', cat: e.categoryName || 'খরচ', ref: e.ref || '', expenseNo: e.no || '', note: e.note || '',
        team: e.teamId ? teams.get(e.teamId) || '' : '',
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
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.dir === b.dir ? 0 : a.dir === 'in' ? -1 : 1) || String(a.at).localeCompare(String(b.at)));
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
    return { start: conf().start || '', map: conf().map || {}, accounts: accounts(), methods: methodsSeen(), inCats: IN_CATS, outCats: OUT_CATS, today: calc.today() };
  });
  route('PUT', '/api/ledger/setup', async (ctx) => {
    ceo(ctx);
    const b = ctx.body || {}; const cur = conf(); const next = { ...cur };
    if (b.start != null) { if (!isDate(b.start)) fail(400, 'শুরুর তারিখ দিন'); next.start = b.start; }
    if (b.map && typeof b.map === 'object') {
      const map = {};
      for (const [k, v] of Object.entries(b.map)) if (v && db.get('ledgerAccounts', v)) map[key(k)] = v;
      next.map = map;
    }
    await db.update('settings', 'main', { ledger: next });
    await log(ctx, 'update', 'ledger', 'setup', `লেজার সেটআপ বদলানো${b.start ? ' — শুরু ' + b.start : ''}`);
    return next;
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
    const per = new Map(accList.map((a) => [a._id, { opening: r2(a.opening), in: 0, out: 0 }]));
    for (const m of all) {
      const p = per.get(known.has(m.account) ? m.account : UNMAPPED); if (!p) continue;
      if (m.date < from) p.opening += m.dir === 'in' ? m.amount : -m.amount;
      else if (m.date <= to) p[m.dir] += m.amount;
    }
    const acctOut = accList.map((a) => { const p = per.get(a._id); return { ...a, open: r2(p.opening), in: r2(p.in), out: r2(p.out), close: r2(p.opening + p.in - p.out), lastCheck: db.all('ledgerChecks', (x) => x.accountId === a._id).sort((x, y) => String(y.at).localeCompare(String(x.at)))[0] || null }; })
      .filter((a) => a.active !== false || a.open || a.in || a.out);
    // rows in the window, with the running balance of whatever is selected
    const acc = q.account && per.has(q.account) ? q.account : '';
    const dir = q.dir === 'in' || q.dir === 'out' ? q.dir : '';
    const src = ['sale', 'expense', 'manual'].includes(q.src) ? q.src : '';
    const term = String(q.q || '').trim().toLowerCase();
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
    const sum = (f) => r2(real.filter(f).reduce((s, m) => s + m.amount, 0));
    const group = (dirx) => { const g = {}; real.filter((m) => m.dir === dirx).forEach((m) => { const k = m.src === 'sale' ? (m.team || 'সেল') : m.cat || 'অন্যান্য'; g[k] = r2((g[k] || 0) + m.amount); }); return Object.entries(g).sort((a, b) => b[1] - a[1]).map(([name, amount]) => ({ name, amount })); };
    const unmapped = methodsSeen().filter((x) => x.n && !(c.map || {})[x.key]);
    return {
      setup: true, start: c.start, from, to, accounts: acctOut,
      totals: { open: r2(acctOut.reduce((s, a) => s + a.open, 0)), in: sum((m) => m.dir === 'in'), out: sum((m) => m.dir === 'out'), close: r2(acctOut.reduce((s, a) => s + a.close, 0)),
        sales: sum((m) => m.src === 'sale'), expenses: sum((m) => m.src === 'expense'), manualIn: sum((m) => m.src === 'manual' && m.dir === 'in'), manualOut: sum((m) => m.src === 'manual' && m.dir === 'out') },
      inBy: group('in'), outBy: group('out'), unmapped,
      rows: rows.reverse().slice(0, Math.min(3000, Number(q.limit) || 1500)), total: rows.length,
      inCats: IN_CATS, outCats: OUT_CATS,
    };
  });
}

module.exports = { register };

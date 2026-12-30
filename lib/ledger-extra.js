'use strict';
// Ledger extras — bank statement matching, the dollar wallet, budget vs actual, cash flow and balance sheet.
// None of these change the main cash book: they read it (and the expense room / dollar requests) and compare.

const dhakaDate = (iso) => new Date(Date.parse(iso) + 6 * 36e5).toISOString().slice(0, 10);
const dayDiff = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const monthOf = (d) => String(d).slice(0, 7);

function register({ route, db, calc, fail, str, log, L }) {
  const { movements, accounts, conf, ceo, ceoReal, kindFor, KIND_LABEL, UNMAPPED, r2, isDate } = L;
  const toEn = (t) => String(t || '').replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d));

  // ================= bank statement =================
  // read a PDF / photo of a statement with Gemini → rows
  route('POST', '/api/ledger/statement/read', async (ctx) => {
    ceo(ctx);
    const dataUrl = String(ctx.body.dataUrl || '');
    const m = /^data:(application\/pdf|image\/(?:png|jpe?g|webp));base64,(.+)$/i.exec(dataUrl);
    if (!m) fail(400, 'PDF বা ছবি দিন (Excel / CSV হলে সরাসরি পড়া যায়)');
    if (m[2].length > 14e6) fail(400, 'ফাইল খুব বড় — ১০ MB-এর কম দিন');
    const gem = require('./gemini');
    if (!gem.key()) fail(400, 'AI key সেট করা নেই — Excel / CSV স্টেটমেন্ট দিন');
    const prompt = `This is a Bangladeshi bank / mobile wallet account statement. Extract EVERY transaction row. Return ONLY JSON:
{"account":"bank/account name"|null,"opening":number|null,"closing":number|null,"rows":[{"date":"YYYY-MM-DD","desc":"narration (short)","ref":"cheque/ref/trx id"|null,"debit":number,"credit":number,"balance":number|null}]}
- debit = money OUT of the account (withdrawal), credit = money IN (deposit). Use 0 when empty. Numbers only, no commas.
- Dates in statements are usually DD/MM/YYYY or DD-MMM-YY: convert correctly. Skip headers, totals and "balance brought forward" lines (put that in opening).`;
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 90000);
    try {
      const main = process.env.AI_VISION_MODEL || await gem.model();
      for (const model of [...new Set([main, 'gemini-2.5-flash'])]) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': gem.key() }, body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: m[1].toLowerCase(), data: m[2] } }, { text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 32000 } }) });
        const j = await r.json().catch(() => ({}));
        if (j.error) { if ([429, 500, 503, 404, 400].includes(j.error.code)) continue; fail(502, 'AI পড়তে পারেনি: ' + j.error.message); }
        const txt = (((j.candidates || [])[0] || {}).content || {}).parts?.map((p) => p.text || '').join('') || '';
        let d; try { d = JSON.parse(txt.replace(/^```json|```$/g, '').trim()); } catch { continue; }
        const rows = (d.rows || []).map((x) => ({ date: isDate(x.date) ? x.date : '', desc: str(x.desc, 160), ref: str(x.ref, 60), debit: r2(Math.abs(Number(x.debit) || 0)), credit: r2(Math.abs(Number(x.credit) || 0)), balance: x.balance == null || x.balance === '' ? null : r2(x.balance) })).filter((x) => x.date && (x.debit || x.credit));
        return { rows, opening: d.opening == null ? null : r2(d.opening), closing: d.closing == null ? null : r2(d.closing), account: str(d.account, 80), model };
      }
      fail(502, 'AI এখন ব্যস্ত — একটু পরে আবার চেষ্টা করুন, বা Excel / CSV দিন');
    } finally { clearTimeout(t); }
  });

  // compare statement rows with the software's entries for that account
  function matchStatement(accountId, rows) {
    const dates = rows.map((r) => r.date).sort();
    const from = dates[0]; const to = dates[dates.length - 1];
    const all = movements();
    const book = all.filter((m) => m.account === accountId && m.date >= from && m.date <= to);
    const used = new Set(); const pairs = []; const onlyBank = [];
    const refHit = (s, b) => { const ref = toEn(b.ref || '').toLowerCase(); return ref.length >= 5 && toEn(`${s.desc} ${s.ref}`).toLowerCase().includes(ref); };
    // pass 1: same amount + same ref; pass 2: same amount, nearest date within 3 days
    const order = rows.map((r, i) => ({ ...r, i, dir: r.credit > 0 ? 'in' : 'out', amount: r.credit > 0 ? r.credit : r.debit }));
    const left = [];
    for (const s of order) {
      const b = book.find((x) => !used.has(x.id) && x.dir === s.dir && Math.abs(x.amount - s.amount) < 0.51 && refHit(s, x));
      if (b) { used.add(b.id); pairs.push({ s, b, how: 'ref' }); } else left.push(s);
    }
    for (const s of left) {
      let best = null; let bd = 99;
      for (const x of book) { if (used.has(x.id) || x.dir !== s.dir || Math.abs(x.amount - s.amount) > 0.51) continue; const d = dayDiff(x.date, s.date); if (d <= 3 && d < bd) { best = x; bd = d; } }
      if (best) { used.add(best.id); pairs.push({ s, b: best, how: bd ? 'date±' + bd : 'same' }); } else onlyBank.push(s);
    }
    const onlyBook = book.filter((x) => !used.has(x.id));
    // balance: statement's last running balance vs the software's balance at the end of that day
    const acc = db.get('ledgerAccounts', accountId) || {};
    let bal = r2(acc.opening);
    for (const m of all) { if (m.account !== accountId || m.date > to) continue; bal = r2(bal + (m.dir === 'in' ? m.amount : -m.amount)); }
    const lastWithBal = [...rows].reverse().find((r) => r.balance != null && r.date === to);
    const bankBal = lastWithBal ? lastWithBal.balance : null;
    const slim = (m) => ({ id: m.id, date: m.date, dir: m.dir, amount: m.amount, title: m.title, party: m.party, ref: m.ref, src: m.src, saleId: m.saleId, payId: m.payId, entryId: m.entryId, expenseNo: m.expenseNo, method: m.method });
    return {
      accountId, accountName: acc.name || '', from, to,
      stmt: { n: rows.length, in: r2(rows.reduce((x, r) => x + r.credit, 0)), out: r2(rows.reduce((x, r) => x + r.debit, 0)) },
      book: { n: book.length, in: r2(book.filter((m) => m.dir === 'in').reduce((x, m) => x + m.amount, 0)), out: r2(book.filter((m) => m.dir === 'out').reduce((x, m) => x + m.amount, 0)) },
      matched: pairs.map((p) => ({ s: p.s, b: slim(p.b), how: p.how })),
      onlyBank, onlyBook: onlyBook.map(slim),
      bankBal, bookBal: bal, balDiff: bankBal == null ? null : r2(bankBal - bal),
    };
  }
  route('POST', '/api/ledger/statement/match', async (ctx) => {
    ceo(ctx);
    const b = ctx.body || {};
    const acc = db.get('ledgerAccounts', b.accountId) || fail(400, 'কোন অ্যাকাউন্টের স্টেটমেন্ট — বাছাই করুন');
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 5000).map((x) => ({ date: isDate(x.date) ? x.date : '', desc: str(x.desc, 160), ref: str(x.ref, 60), debit: r2(Math.abs(Number(x.debit) || 0)), credit: r2(Math.abs(Number(x.credit) || 0)), balance: x.balance == null || x.balance === '' || isNaN(Number(x.balance)) ? null : r2(x.balance) })).filter((x) => x.date && (x.debit || x.credit));
    if (!rows.length) fail(400, 'স্টেটমেন্টে কোনো লেনদেন পাওয়া যায়নি — কলামগুলো ঠিক আছে কি না দেখুন');
    const res = matchStatement(acc._id, rows);
    const ok = new Set((b.ok || []).map(String));
    const open = res.onlyBank.length + res.onlyBook.length - ok.size;
    const rec = await db.insert('bankRecs', { accountId: acc._id, from: res.from, to: res.to, rows, open: Math.max(0, open), balDiff: res.balDiff ? res.balDiff : 0, ok: [...ok], at: new Date().toISOString(), by: ctx.user.name || '', file: str(b.file, 120) });
    // keep the last 5 per account
    const old = db.all('bankRecs', (x) => x.accountId === acc._id).sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(5);
    for (const o of old) await db.remove('bankRecs', o._id);
    await log(ctx, 'create', 'ledger', rec._id, `ব্যাংক স্টেটমেন্ট মেলানো: ${acc.name} ${res.from}–${res.to}, অমিল ${open}`);
    return { ...res, recId: rec._id, ok: [...ok], open: rec.open, at: rec.at, file: rec.file };
  });
  // the last check of an account, matched again against today's ledger (so fixes show up)
  route('GET', '/api/ledger/statement/last', async (ctx) => {
    ceo(ctx);
    const id = String((ctx.query || {}).accountId || '');
    const recs = db.all('bankRecs', (x) => !id || x.accountId === id).sort((x, y) => String(y.at).localeCompare(String(x.at)));
    const list = accounts().map((a) => { const r = recs.find((x) => x.accountId === a._id); return { accountId: a._id, name: a.name, kind: a.kind, at: r ? r.at : null, open: r ? r.open : null, from: r ? r.from : null, to: r ? r.to : null }; });
    if (!id || !recs[0]) return { list };
    const rec = recs[0];
    const res = matchStatement(id, rec.rows);
    const ok = new Set(rec.ok || []);
    const open = Math.max(0, res.onlyBank.filter((s) => !ok.has('s' + s.i)).length + res.onlyBook.filter((m) => !ok.has('b' + m.id)).length);
    if (open !== rec.open || (res.balDiff || 0) !== rec.balDiff) await db.update('bankRecs', rec._id, { open, balDiff: res.balDiff || 0 });
    return { list, ...res, recId: rec._id, ok: [...ok], open, at: rec.at, file: rec.file || '' };
  });
  // "this one is fine" (bank charge already known, etc.) — stops it counting as a mismatch
  route('POST', '/api/ledger/statement/ok', async (ctx) => {
    ceo(ctx);
    const rec = db.get('bankRecs', ctx.body.recId) || fail(404, 'পাওয়া যায়নি');
    const k = str(ctx.body.key, 120); if (!k) fail(400, 'কোনটা');
    const ok = new Set(rec.ok || []); if (ctx.body.on === false) ok.delete(k); else ok.add(k);
    await db.update('bankRecs', rec._id, { ok: [...ok], open: Math.max(0, (rec.open || 0) + (ctx.body.on === false ? 1 : -1)) });
    return { ok: [...ok] };
  });

  // ================= dollar wallet =================
  // In: dollars bought (expense room vendor payments with $). Out: dollars sent to teams (dollar requests) and
  // manual entries. Only dollars move here — the taka side is already in the cash book, so nothing changes there.
  function usdMoves() {
    const c = conf(); const start = c.start || '0000';
    const out = [];
    for (const e of db.all('expenses', (x) => x.date >= start && x.status === 'approved' && x.paymentStatus !== 'unpaid' && Number(x.usd) > 0)) {
      out.push({ id: 'e:' + e._id, date: e.date, at: e.createdAt || '', dir: 'in', usd: r2(e.usd), bdt: r2(e.paisa / 100), rate: r2((e.paisa / 100) / e.usd), title: `ডলার কেনা — ${e.vendorName || e.payee || ''}`, src: 'buy', ref: e.ref || '', expenseNo: e.no });
    }
    for (const r of db.all('dollarRequests')) {
      (r.given || []).forEach((g, i) => { const d = dhakaDate(g.at); if (d >= start) out.push({ id: `r:${r._id}:${i}`, date: d, at: g.at, dir: 'out', usd: r2(g.usd), title: `${r.teamName} — ডলার টপ-আপ`, src: 'topup', note: [r.account, g.note].filter(Boolean).join(' · '), team: r.teamName, reqId: r._id }); });
    }
    for (const m of db.all('usdEntries', (x) => !x.void && x.date >= start)) {
      out.push({ id: 'u:' + m._id, date: m.date, at: m.createdAt || '', dir: m.type === 'in' ? 'in' : 'out', usd: r2(m.usd), bdt: m.bdt ? r2(m.bdt) : 0, title: m.title || (m.type === 'in' ? 'ডলার জমা' : 'ডলার খরচ'), src: 'manual', note: m.note || '', entryId: m._id });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || String(a.at).localeCompare(String(b.at)));
  }
  route('GET', '/api/ledger/usd', async (ctx) => {
    ceo(ctx);
    const c = conf(); if (!c.start) return { setup: false };
    const q = ctx.query || {};
    const from = isDate(q.from) && q.from > c.start ? q.from : c.start; const to = isDate(q.to) ? q.to : calc.today();
    const all = usdMoves();
    let open = r2(c.usdOpening || 0); let inn = 0; let out = 0; const rows = [];
    for (const m of all) {
      if (m.date < from) { open = r2(open + (m.dir === 'in' ? m.usd : -m.usd)); continue; }
      if (m.date > to) continue;
      if (m.dir === 'in') inn += m.usd; else out += m.usd;
      rows.push(m);
    }
    let run = open; rows.forEach((m) => { run = r2(run + (m.dir === 'in' ? m.usd : -m.usd)); m.bal = run; });
    const buys = rows.filter((m) => m.dir === 'in' && m.bdt > 0);
    const bu = buys.reduce((x, m) => x + m.usd, 0); const bb = buys.reduce((x, m) => x + m.bdt, 0);
    const byTeam = {}; rows.filter((m) => m.src === 'topup').forEach((m) => { byTeam[m.team] = r2((byTeam[m.team] || 0) + m.usd); });
    const byVendor = {}; rows.filter((m) => m.src === 'buy').forEach((m) => { const v = m.title.replace(/^ডলার কেনা — /, '') || '—'; byVendor[v] = byVendor[v] || { usd: 0, bdt: 0 }; byVendor[v].usd = r2(byVendor[v].usd + m.usd); byVendor[v].bdt = r2(byVendor[v].bdt + m.bdt); });
    const pending = db.all('dollarRequests', (r) => ['open', 'approved', 'partial'].includes(r.status)).reduce((x, r) => x + r.usd - (r.givenUsd || 0), 0);
    return { setup: true, from, to, start: c.start, usdOpening: r2(c.usdOpening || 0), open, in: r2(inn), out: r2(out), close: r2(open + inn - out), avgRate: bu ? r2(bb / bu) : 0, bought: { usd: r2(bu), bdt: r2(bb) }, byTeam, byVendor, pendingUsd: r2(pending), rows: rows.reverse() };
  });
  route('POST', '/api/ledger/usd/entries', async (ctx) => {
    ceo(ctx);
    const b = ctx.body || {}; const usd = r2(b.usd);
    if (!(usd > 0)) fail(400, 'কত ডলার লিখুন');
    const date = isDate(b.date) ? b.date : calc.today();
    const d = await db.insert('usdEntries', { type: b.type === 'in' ? 'in' : 'out', usd, bdt: r2(b.bdt), date, title: str(b.title, 120), note: str(b.note, 200), by: ctx.user.name || '' });
    await log(ctx, 'create', 'ledger', d._id, `ডলার ওয়ালেট: ${d.type === 'in' ? '+' : '−'}$${usd}`);
    return d;
  });
  route('DELETE', '/api/ledger/usd/entries/:id', async (ctx) => {
    ceo(ctx);
    const e = db.get('usdEntries', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    await db.update('usdEntries', e._id, { void: true });
    return { ok: true };
  });
  route('PUT', '/api/ledger/usd/opening', async (ctx) => {
    ceoReal(ctx);
    const cur = calc.settings().ledger || {};
    await db.update('settings', 'main', { ledger: { ...cur, usdOpening: r2(ctx.body.usd) } });
    return { ok: true };
  });

  // ================= budget vs actual =================
  // a monthly amount per expense head (same every month unless a month has its own)
  route('GET', '/api/ledger/budget', async (ctx) => {
    ceo(ctx);
    const c = conf();
    const month = /^\d{4}-\d{2}$/.test(String((ctx.query || {}).month)) ? ctx.query.month : monthOf(calc.today());
    const plan = { ...(c.budgets || {}), ...((c.budgetMonths || {})[month] || {}) };
    const spent = {}; const kinds = {};
    for (const m of movements()) {
      if (m.dir !== 'out' || m.transfer || monthOf(m.date) !== month) continue;
      const k = kindFor(m); if (k === 'transfer') continue;
      spent[m.cat || 'অন্যান্য'] = r2((spent[m.cat || 'অন্যান্য'] || 0) + m.amount); kinds[m.cat || 'অন্যান্য'] = k;
    }
    const cats = [...new Set([...Object.keys(plan), ...Object.keys(spent)])];
    const rows = cats.map((cat) => ({ cat, kind: kinds[cat] || '', budget: r2(plan[cat] || 0), spent: spent[cat] || 0 })).map((r) => ({ ...r, left: r2(r.budget - r.spent), pct: r.budget ? Math.round((r.spent / r.budget) * 100) : null }))
      .sort((a, b) => (b.budget ? 1 : 0) - (a.budget ? 1 : 0) || b.spent - a.spent);
    const [y, mo] = month.split('-').map(Number); const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const today = calc.today(); const dayNo = monthOf(today) === month ? Number(today.slice(8)) : monthOf(today) > month ? days : 0;
    const names = [...new Set([...db.all('expenseCategories').map((x) => x.name), ...cats])];
    return { month, rows, total: { budget: r2(rows.reduce((x, r) => x + r.budget, 0)), spent: r2(rows.reduce((x, r) => x + r.spent, 0)) }, dayNo, days, names, own: !!(c.budgetMonths || {})[month], kindLabels: KIND_LABEL };
  });
  route('PUT', '/api/ledger/budget', async (ctx) => {
    ceoReal(ctx);
    const b = ctx.body || {}; const cur = calc.settings().ledger || {};
    const clean = {}; for (const [k, v] of Object.entries(b.budgets || {})) { const n = r2(v); if (n > 0) clean[str(k, 80)] = n; }
    const next = { ...cur };
    if (b.month && /^\d{4}-\d{2}$/.test(b.month)) next.budgetMonths = { ...(cur.budgetMonths || {}), [b.month]: clean };
    else next.budgets = clean;
    if (b.clearMonth && /^\d{4}-\d{2}$/.test(b.clearMonth)) { const bm = { ...(cur.budgetMonths || {}) }; delete bm[b.clearMonth]; next.budgetMonths = bm; }
    await db.update('settings', 'main', { ledger: next });
    return { ok: true };
  });

  // ================= cash flow + balance sheet =================
  const LIAB_IN = /লোন গ্রহণ|loan taken|ঋণ গ্রহণ/i; const LIAB_OUT = /লোন পরিশোধ|loan repay/i;
  const RECV_OUT = /ধার দেওয়া|advance/i; const RECV_IN = /ধার ফেরত/i;
  route('GET', '/api/ledger/reports', async (ctx) => {
    ceo(ctx);
    const c = conf(); if (!c.start) return { setup: false };
    const q = ctx.query || {};
    const from = isDate(q.from) && q.from > c.start ? q.from : c.start; const to = isDate(q.to) ? q.to : calc.today();
    const accs = accounts(); const known = new Set(accs.map((a) => a._id));
    const all = movements().filter((m) => !m.transfer); all.forEach((m) => { m.kind = kindFor(m); });
    const openingCash = r2(accs.reduce((x, a) => x + (Number(a.opening) || 0), 0) + all.filter((m) => m.date < from).reduce((x, m) => x + (m.dir === 'in' ? m.amount : -m.amount), 0));
    const win = all.filter((m) => m.date >= from && m.date <= to);
    const sumIf = (f) => r2(win.filter(f).reduce((x, m) => x + m.amount, 0));
    const op = {
      sales: sumIf((m) => m.dir === 'in' && m.kind === 'income'), otherIn: sumIf((m) => m.dir === 'in' && m.kind === 'other'),
      cogs: sumIf((m) => m.dir === 'out' && m.kind === 'cogs'), expense: sumIf((m) => m.dir === 'out' && (m.kind === 'expense' || m.kind === 'other')), refund: sumIf((m) => m.dir === 'out' && m.kind === 'refund'), tax: sumIf((m) => m.kind === 'tax' && m.dir === 'out'),
    };
    op.net = r2(op.sales + op.otherIn - op.cogs - op.expense - op.refund - op.tax);
    const inv = { bought: sumIf((m) => m.dir === 'out' && m.kind === 'asset'), sold: sumIf((m) => m.dir === 'in' && m.kind === 'asset') }; inv.net = r2(inv.sold - inv.bought);
    const fin = { capital: sumIf((m) => m.dir === 'in' && m.kind === 'capital'), drawings: sumIf((m) => m.dir === 'out' && m.kind === 'drawings'), loanIn: sumIf((m) => m.dir === 'in' && m.kind === 'loan'), loanOut: sumIf((m) => m.dir === 'out' && m.kind === 'loan') };
    fin.net = r2(fin.capital - fin.drawings + fin.loanIn - fin.loanOut);
    const net = r2(op.net + inv.net + fin.net);
    // monthly in/out for the chart
    const months = {}; win.forEach((m) => { const k = monthOf(m.date); months[k] = months[k] || { month: k, in: 0, out: 0 }; months[k][m.dir] = r2(months[k][m.dir] + m.amount); });

    // balance sheet on `to`
    const upto = all.filter((m) => m.date <= to);
    const cash = accs.filter((a) => a.active !== false || true).map((a) => ({ name: a.name, kind: a.kind, bal: r2((Number(a.opening) || 0) + upto.filter((m) => m.account === a._id).reduce((x, m) => x + (m.dir === 'in' ? m.amount : -m.amount), 0)) })).filter((a) => a.bal);
    const unm = r2(upto.filter((m) => !known.has(m.account)).reduce((x, m) => x + (m.dir === 'in' ? m.amount : -m.amount), 0));
    if (unm) cash.push({ name: 'অনির্ধারিত', kind: 'other', bal: unm });
    const s = (f) => r2(upto.filter(f).reduce((x, m) => x + m.amount, 0));
    const fixed = r2(s((m) => m.kind === 'asset' && m.dir === 'out') - s((m) => m.kind === 'asset' && m.dir === 'in'));
    const recv = r2(s((m) => m.dir === 'out' && m.kind === 'loan' && RECV_OUT.test(m.cat)) - s((m) => m.dir === 'in' && m.kind === 'loan' && RECV_IN.test(m.cat)));
    const loans = r2(s((m) => m.dir === 'in' && m.kind === 'loan' && !RECV_IN.test(m.cat)) - s((m) => m.dir === 'out' && m.kind === 'loan' && !RECV_OUT.test(m.cat)));
    // dollar stock still in hand, valued at the average buying rate
    let usd = r2(c.usdOpening || 0); let bu = 0; let bb = 0;
    for (const m of usdMoves()) { if (m.date > to) continue; usd = r2(usd + (m.dir === 'in' ? m.usd : -m.usd)); if (m.dir === 'in' && m.bdt) { bu += m.usd; bb += m.bdt; } }
    const rate = bu ? bb / bu : 0; const usdValue = r2(Math.max(0, usd) * rate);
    const cashTotal = r2(cash.reduce((x, a) => x + a.bal, 0));
    const assets = r2(cashTotal + usdValue + Math.max(0, fixed) + Math.max(0, recv));
    const liab = r2(Math.max(0, loans));
    const ownOpen = r2(accs.reduce((x, a) => x + (Number(a.opening) || 0), 0) + r2(c.usdOpening || 0) * rate);
    return {
      setup: true, from, to,
      cashflow: { openingCash, op, inv, fin, net, closingCash: r2(openingCash + net), months: Object.values(months).sort((a, b) => a.month.localeCompare(b.month)) },
      balance: { cash, cashTotal, usd: { usd, rate: r2(rate), value: usdValue }, fixed: Math.max(0, fixed), receivable: Math.max(0, recv), assets, loans: liab, liabilities: liab, equity: r2(assets - liab),
        equityParts: { opening: ownOpen, capital: s((m) => m.dir === 'in' && m.kind === 'capital'), drawings: s((m) => m.dir === 'out' && m.kind === 'drawings') } },
    };
  });
}

module.exports = { register };

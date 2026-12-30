// Expense module — fully separate from sales. Nothing here touches sales, revenue or profit numbers.
// Who sees what (checked here on the server, not just hidden in the UI):
//   team logins  → only vendor payments (dollar buying): add them and see the vendor payment list
//   accounts     → only vendor payments too (review/approve, totals, import)
//   CEO          → everything: salary, office and every other expense, salary room, categories, exports
// Money is kept in poisha (integer) so totals never drift.
'use strict';
const crypto = require('crypto');

const DEFAULT_CATEGORIES = [
  ['Vendor Payment', 'vendor', 'all'], ['Client Refund', 'refund', 'all'], ['Outsourcing Cost', 'general', 'all'],
  ['Office Expense', 'general', 'all'], ['Employee Salary', 'salary', 'ceo'], ['Asset Purchase', 'general', 'all'],
  ['Software & Subscription', 'general', 'all'], ['Food & Entertainment', 'general', 'all'], ['Marketing Expense', 'general', 'all'],
  ['Private Expense', 'general', 'ceo'], ['Other Expense', 'general', 'all'],
];
const BASE_METHODS = ['Cash', 'Bank Transfer', 'bKash', 'Nagad', 'Rocket'];
const DEFAULT_BANKS = ['City Bank', 'BRAC Bank', 'Dutch-Bangla Bank'];
const STATUSES = ['pending', 'approved', 'rejected', 'correction', 'void'];
const KINDS = ['vendor', 'refund', 'salary', 'general'];

const geminiKeyOf = (calc) => process.env.GEMINI_API_KEY || (calc.settings().ai || {}).geminiKey || '';
function register(h) {
  const { route, db, calc, fail, str, num, isDate, isMonth, isCeo, log, auth } = h;
  // Payment methods = basic ones + the banks/wallets already set for sales + the CEO's own expense list.
  const methods = () => {
    const s = calc.settings();
    const extra = s.expenseMethods || DEFAULT_BANKS;
    const seen = new Set(); const out = [];
    [...BASE_METHODS, ...(s.paymentMethods || []), ...extra, 'Other'].forEach((m) => { const k = String(m).trim().toLowerCase(); if (m && !seen.has(k)) { seen.add(k); out.push(String(m).trim()); } });
    return out;
  };
  const today = calc.today;
  const geminiKey = () => geminiKeyOf(calc);
  const isTeam = (u) => u.role === 'team';
  const isAdmin = (u) => u.role === 'ceo' || u.role === 'accounts';
  const adminOnly = (ctx) => { if (!isAdmin(ctx.user)) fail(403, 'অনুমতি নেই'); };
  const ceoOnly = (ctx) => { if (!isCeo(ctx.user)) fail(403, 'শুধু CEO'); };
  const toP = (v) => Math.round(num(v) * 100); // taka → poisha
  const tk = (p) => Math.round(p) / 100;
  const now = () => new Date().toISOString();

  // ---------- categories ----------
  async function ensureCategories() {
    if (db.all('expenseCategories').length) return;
    let i = 0;
    for (const [name, kind, visibility] of DEFAULT_CATEGORIES) await db.insert('expenseCategories', { name, kind, visibility, active: true, order: i++ });
  }
  // Recurring screenshot sources: built-in spellings for the usual vendors + whatever words the CEO adds on the vendor page
  const ALIASES = { shopperg: ['shopperg', 'shopper g', 'shoppers g', 'শপারজি', 'শপার জি'], binance: ['binance', 'বাইনান্স', 'usdt', 'p2p'], encode: ['encode', 'এনকোড'], ibrahim: ['ibrahim', 'ইব্রাহিম', 'ইব্রাহীম'], nirmishad: ['nirmishad', 'নির্মিশাদ', 'নিরমিশাদ'] };
  const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9\u0980-\u09ff]+/g, ' ').trim();
  function vendorWords(v) {
    const n = norm(v.name); const flat = n.replace(/ /g, '');
    const w = [n, flat, ...String(v.keywords || '').split(/[,\n]/).map(norm)];
    for (const [k, list] of Object.entries(ALIASES)) if (flat.includes(k) || list.some((a) => n.includes(norm(a)))) w.push(...list.map(norm));
    return [...new Set(w.filter((x) => x && x.length >= 3))];
  }
  function vendorFromText(text) {
    const t = ' ' + norm(text) + ' '; const tf = t.replace(/ /g, '');
    let best = null; let bl = 0;
    for (const v of db.all('vendors', (x) => x.active !== false)) for (const w of vendorWords(v)) { const hit = w.includes(' ') ? t.includes(w) : (t.includes(' ' + w + ' ') || (w.length >= 6 && tf.includes(w))); if (hit && w.length > bl) { best = v; bl = w.length; } }
    return best;
  }
  const usdFor = (vendorId, date, taka) => { const r = vendorId ? Number(calc.vendorRateOn(vendorId, date)) : 0; return r > 0 && taka > 0 ? Math.round((taka / r) * 100) / 100 : 0; };
  const cats = () => db.all('expenseCategories').sort((a, b) => (a.order || 0) - (b.order || 0));
  const catVisible = (c, u) => !!c && (isCeo(u) || (c.kind !== 'salary' && c.visibility !== 'ceo')); // everyone can enter any open category; salary and CEO-only ones stay with the CEO
  // Can this login see this record at all?
  const canSee = (e, u) => {
    if (isCeo(u)) return true;
    return e.kind === 'vendor' || e.submittedBy === u._id; // vendor payments are open to all; other expenses only to whoever entered them
  };
  const view = (e, u) => {
    const o = { ...e, amount: tk(e.paisa) };
    delete o.paisa;
    if (!isAdmin(u)) { delete o.audit; delete o.dupOf; }
    o.hasReceipt = !!e.receiptId; delete o.receiptId;
    return o;
  };
  const nextNo = (date) => `EX-${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  // Build the stored record from a form body (used for both create and edit).
  function fromBody(b, u, base = {}) {
    const cat = db.get('expenseCategories', b.categoryId || base.categoryId);
    if (!cat || cat.active === false) fail(400, 'ক্যাটাগরি বাছাই করুন');
    if (!catVisible(cat, u)) fail(403, 'এই ক্যাটাগরিতে খরচ দেওয়ার অনুমতি নেই');
    if (cat.kind === 'salary' && !base.salaryRecordId) fail(400, 'স্যালারি দিন স্যালারি সেকশন থেকে');
    const date = isDate(b.date) ? b.date : (base.date || today());
    if (date > today()) fail(400, 'ভবিষ্যতের তারিখ দেওয়া যাবে না');
    const paisa = toP(b.amount);
    if (!(paisa > 0)) fail(400, 'টাকার পরিমাণ দিন');
    if (paisa > 100000000 * 100) fail(400, 'পরিমাণ ঠিক নেই');
    const method = methods().includes(b.method) || (base.method && base.method === b.method) || b._import ? str(b.method, 40) || 'Other' : fail(400, 'পেমেন্ট মেথড বাছাই করুন');
    const out = {
      date, categoryId: cat._id, categoryName: cat.name, kind: cat.kind, ceoOnly: cat.visibility === 'ceo',
      paisa, method, ref: str(b.ref, 80), note: str(b.note, 500), payee: str(b.payee, 120),
      vendorId: null, vendorName: '', serviceId: null, serviceName: '', clientId: null, clientName: '', saleRef: '',
    };
    if (b.receiptId != null) out.receiptId = str(b.receiptId, 40) || null;
    if (cat.kind === 'vendor') {
      const v = db.get('vendors', b.vendorId);
      if (v) { out.vendorId = v._id; out.vendorName = v.name; } else if (!out.payee) fail(400, 'ভ্যান্ডর বাছাই করুন বা নাম লিখুন');
      // dollars bought: typed by the CEO, else worked out from the vendor's buying rate on that day
      const typed = Number(b.usd);
      out.usd = typed > 0 && typed < 1e7 ? Math.round(typed * 100) / 100 : (b.usd === undefined && base.usd && base.paisa === paisa && base.vendorId === out.vendorId ? base.usd : usdFor(out.vendorId, date, paisa / 100));
      const s = db.get('services', b.serviceId);
      if (s) { out.serviceId = s._id; out.serviceName = s.name; }
    }
    if (cat.kind === 'refund') {
      const c = db.get('clients', b.clientId);
      if (c) {
        if (isTeam(u) && c.teamId !== u.teamId) fail(403, 'অন্য টিমের ক্লায়েন্ট');
        out.clientId = c._id; out.clientName = c.name;
      }
      out.saleRef = str(b.saleRef, 60);
      if (!out.clientId && !out.saleRef) fail(400, 'ক্লায়েন্ট বা সেল/ইনভয়েস নম্বর দিন');
    }
    if (!out.payee) out.payee = out.vendorName || out.clientName || '';
    return out;
  }
  // Same payment entered twice? Same trx/reference is blocked; same payee+amount+date is flagged.
  function dupCheck(rec, selfId) {
    const live = db.all('expenses', (e) => e._id !== selfId && e.status !== 'void' && e.status !== 'rejected');
    if (rec.ref) {
      const same = live.find((e) => e.ref && e.ref.toLowerCase() === rec.ref.toLowerCase() && e.method === rec.method);
      if (same) fail(409, `এই ট্রানজেকশন আইডি আগেই দেওয়া হয়েছে (${same.no})`);
    }
    const near = live.find((e) => e.paisa === rec.paisa && e.date === rec.date && ((rec.vendorId && e.vendorId === rec.vendorId) || (rec.payee && e.payee && e.payee.toLowerCase() === rec.payee.toLowerCase())));
    return near ? near.no : null;
  }
  const audit = (e, u, action, note, changes) => [...(e.audit || []), { at: now(), by: u.name, userId: u._id, action, note: str(note, 300), changes: changes || null }];
  const diff = (a, b) => {
    const keys = ['date', 'categoryName', 'paisa', 'method', 'ref', 'payee', 'vendorName', 'serviceName', 'clientName', 'saleRef', 'note'];
    const ch = {};
    keys.forEach((k) => { if ((a[k] || '') !== (b[k] || '')) ch[k] = [k === 'paisa' ? tk(a[k] || 0) : a[k], k === 'paisa' ? tk(b[k] || 0) : b[k]]; });
    return Object.keys(ch).length ? ch : null;
  };

  // ---------- Sales Track refunds show up here by themselves once paid (shown only — sales maths untouched) ----------
  async function syncRefund(r) {
    if (!r || r.status !== 'paid') return null;
    if (db.find('expenses', (e) => e.refundId === r._id)) return null;
    const cat = cats().find((c) => c.kind === 'refund'); if (!cat) return null;
    const sale = db.get('sales', r.saleId) || {}; const c = db.get('clients', sale.clientId) || {};
    const at = r.paidAt || r.decidedAt || r.requestedAt; const date = at ? new Date(new Date(at).getTime() + 6 * 36e5).toISOString().slice(0, 10) : today(); // Dhaka day
    const paisa = Math.round(Number(r.amount) * 100); if (!(paisa > 0)) return null;
    return db.insert('expenses', {
      date, categoryId: cat._id, categoryName: cat.name, kind: 'refund', ceoOnly: cat.visibility === 'ceo', paisa, method: str(r.method, 40) || 'Other', ref: str(r.trxId, 80),
      note: `Sales Track রিফান্ড${r.reason ? ' — ' + str(r.reason, 200) : ''}`, payee: c.name || '', vendorId: null, vendorName: '', serviceId: null, serviceName: '',
      clientId: c._id || null, clientName: c.name || '', saleRef: sale.invoiceNo || '', no: nextNo(date), status: 'approved', paymentStatus: 'paid',
      submittedBy: 'system', submittedByName: 'Sales Track (অটো)', teamId: sale.teamId || null, member: '', approvedBy: 'অটো', approvedAt: now(),
      refundId: r._id, source: 'refund', audit: [{ at: now(), by: 'Sales Track', action: 'auto-from-refund', note: '' }],
    });
  }
  let synced = false;
  async function syncAll() {
    if (synced) return; synced = true;
    for (const r of db.all('refunds', (x) => x.status === 'paid')) await syncRefund(r);
  }

  // ---------- form data ----------
  route('GET', '/api/expense/meta', async (ctx) => {
    await ensureCategories(); await syncAll();
    const u = ctx.user;
    return {
      categories: cats().filter((c) => c.active !== false && catVisible(c, u) && c.kind !== 'salary').map((c) => ({ _id: c._id, name: c.name, kind: c.kind, visibility: c.visibility })),
      vendors: db.all('vendors', (v) => v.active !== false).map((v) => ({ _id: v._id, name: v.name, ...(isCeo(u) ? { rate: Number(calc.vendorRateOn(v._id, today())) || 0 } : {}) })),
      services: db.all('services', (s) => s.active !== false).map((s) => ({ _id: s._id, name: s.name, pricing: s.pricing, vendorIds: Object.keys(s.unitRates || {}) })),
      clients: db.all('clients', (c) => !isTeam(u) || c.teamId === u.teamId).map((c) => ({ _id: c._id, name: c.name, phone: c.phone || '' })),
      methods: methods(), customMethods: isCeo(u) ? (calc.settings().expenseMethods || DEFAULT_BANKS) : undefined, today: today(), admin: isAdmin(u), ceo: isCeo(u), ai: !!aiProvider(), audioAi: !!geminiKey(),
      members: isCeo(u) ? db.all('members', (x) => x.active !== false).map((x) => ({ _id: x._id, name: x.name })) : undefined,
    };
  });

  // ---------- receipt upload (kept outside memory, readable only by owner/admins) ----------
  route('POST', '/api/expense/receipt', async (ctx) => {
    const m = /^data:(image\/(?:png|jpe?g|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(String(ctx.body.dataUrl || ''));
    if (!m) fail(400, 'শুধু ছবি (PNG/JPG/WEBP) বা PDF');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 2.5 * 1024 * 1024) fail(400, 'ফাইল ২.৫MB এর কম হতে হবে');
    // check the real file signature, not just the label
    const sig = buf.slice(0, 4).toString('hex');
    const ok = sig.startsWith('89504e47') || sig.startsWith('ffd8ff') || sig === '52494646' || sig === '25504446';
    if (!ok) fail(400, 'ফাইলটা ঠিক ছবি/PDF না');
    const id = 'rc_' + db.newId();
    await db.blobPut(id, { type: m[1], data: m[2], owner: ctx.user._id, at: now() });
    return { receiptId: id };
  });
  route('GET', '/api/expenses/:id/receipt', async (ctx) => {
    const e = db.get('expenses', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!canSee(e, ctx.user)) fail(403, 'অনুমতি নেই');
    if (!e.receiptId) fail(404, 'রসিদ নেই');
    const b = await db.blobGet(e.receiptId); if (!b) fail(404, 'রসিদ পাওয়া যায়নি');
    ctx.raw(200, Buffer.from(b.data, 'base64'), { 'Content-Type': b.type, 'Content-Disposition': 'inline', 'X-Content-Type-Options': 'nosniff' });
  });

  // ---------- submit / edit / delete ----------
  route('POST', '/api/expenses', async (ctx) => {
    await ensureCategories();
    const u = ctx.user; const b = ctx.body;
    const rec = fromBody(b, u);
    if (rec.receiptId) { const blob = await db.blobGet(rec.receiptId); if (!blob || (blob.owner !== u._id && !isAdmin(u))) fail(400, 'রসিদ ঠিক নেই'); }
    const dup = dupCheck(rec);
    const direct = isAdmin(u) && b.approve !== false; // admins' own entries are approved straight away
    const e = await db.insert('expenses', {
      ...rec, no: nextNo(rec.date), status: direct ? 'approved' : 'pending', paymentStatus: b.paymentStatus === 'unpaid' ? 'unpaid' : 'paid',
      submittedBy: u._id, submittedByName: u.name, teamId: u.teamId || null, member: str(b.member, 60),
      approvedBy: direct ? u.name : null, approvedAt: direct ? now() : null, dupOf: dup,
      audit: [{ at: now(), by: u.name, userId: u._id, action: 'submitted', note: '' }],
    });
    await log(ctx, 'expense', 'expense', e._id, `খরচ ${e.no}: ${e.categoryName} ৳${tk(e.paisa)}${direct ? ' (অ্যাপ্রুভড)' : ''}`);
    return view(e, u);
  });
  route('PUT', '/api/expenses/:id', async (ctx) => {
    const u = ctx.user; const e = db.get('expenses', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!canSee(e, u)) fail(403, 'অনুমতি নেই');
    const own = e.submittedBy === u._id;
    if (!isAdmin(u)) {
      if (!own) fail(403, 'অনুমতি নেই');
      if (!['pending', 'correction'].includes(e.status)) fail(423, 'অ্যাপ্রুভ হওয়া খরচ আর বদলানো যাবে না');
    }
    if (e.salaryRecordId && !isCeo(u)) fail(403, 'অনুমতি নেই');
    if (e.status === 'void') fail(423, 'বাতিল খরচ বদলানো যাবে না');
    const rec = fromBody(ctx.body, u, e);
    if (rec.receiptId === undefined) delete rec.receiptId;
    if (e.salaryRecordId) { rec.kind = 'salary'; rec.categoryId = e.categoryId; rec.categoryName = e.categoryName; rec.ceoOnly = true; }
    dupCheck(rec, e._id);
    const ch = diff(e, rec);
    const patch = { ...rec, audit: audit(e, u, isAdmin(u) && !own ? 'corrected' : 'edited', ctx.body.reason, ch) };
    if (!isAdmin(u) && e.status === 'correction') patch.status = 'pending'; // resubmitted
    const d = await db.update('expenses', e._id, patch);
    await log(ctx, 'expense', 'expense', e._id, `খরচ ${e.no} এডিট`);
    return view(d, u);
  });
  route('DELETE', '/api/expenses/:id', async (ctx) => {
    const u = ctx.user; const e = db.get('expenses', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!canSee(e, u)) fail(403, 'অনুমতি নেই');
    if (!isAdmin(u)) {
      if (e.submittedBy !== u._id || !['pending', 'correction'].includes(e.status)) fail(423, 'শুধু রিভিউ-বাকি নিজের খরচ মুছতে পারবেন');
      await db.remove('expenses', e._id);
      await log(ctx, 'expense', 'expense', e._id, `খরচ ${e.no} মুছে ফেলা হলো`);
      return { ok: true };
    }
    // Admins never hard-delete: the record is voided and stays in the audit trail.
    if (e.salaryRecordId) { ceoOnly(ctx); await unlinkSalary(e); }
    const d = await db.update('expenses', e._id, { status: 'void', audit: audit(e, u, 'voided', ctx.query.reason || '') });
    await log(ctx, 'expense', 'expense', e._id, `খরচ ${e.no} বাতিল (void)`);
    return view(d, u);
  });
  route('POST', '/api/expenses/:id/review', async (ctx) => {
    adminOnly(ctx);
    const u = ctx.user; const e = db.get('expenses', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!canSee(e, u)) fail(403, 'অনুমতি নেই');
    const act = ctx.body.action;
    const map = { approve: 'approved', reject: 'rejected', correction: 'correction', pending: 'pending' };
    if (!map[act]) fail(400, 'ঠিক অ্যাকশন দিন');
    if (e.status === 'void') fail(423, 'বাতিল খরচ');
    if ((act === 'reject' || act === 'correction') && !str(ctx.body.note)) fail(400, 'কারণ লিখুন');
    const patch = { status: map[act], reviewNote: str(ctx.body.note, 300), audit: audit(e, u, map[act], ctx.body.note) };
    if (act === 'approve') Object.assign(patch, { approvedBy: u.name, approvedAt: now() });
    if (ctx.body.paymentStatus === 'paid' || ctx.body.paymentStatus === 'unpaid') patch.paymentStatus = ctx.body.paymentStatus;
    const d = await db.update('expenses', e._id, patch);
    await log(ctx, 'expense', 'expense', e._id, `খরচ ${e.no} → ${map[act]}`);
    return view(d, u);
  });

  // A salary expense is going away → take it back out of that month's salary record.
  async function unlinkSalary(e) {
    const sr = e.salaryRecordId && db.get('salaryRecords', e.salaryRecordId); if (!sr) return;
    const parts = (sr.parts || []).filter((x) => x.expenseId !== e._id);
    if (sr.parts && parts.length) {
      const sum = (f) => parts.filter((x) => x.field === f).reduce((a, x) => a + x.p, 0);
      const basicP = sum('basicP'); const bonusP = sum('bonusP');
      await db.update('salaryRecords', sr._id, { parts, basicP, bonusP, commissionP: 0, deductionP: 0, payableP: basicP + bonusP, expenseId: parts[0].expenseId, expenseIds: parts.map((x) => x.expenseId) });
    } else await db.update('salaryRecords', sr._id, { status: 'unpaid', expenseId: null, expenseIds: [], parts: [], paidDate: null });
  }
  // CEO: delete many at once (picked with checkboxes). Gone for good; refunds from Sales Track are only voided (they would come back on their own).
  route('POST', '/api/expenses/bulk-delete', async (ctx) => {
    ceoOnly(ctx);
    const ids = [...new Set((Array.isArray(ctx.body.ids) ? ctx.body.ids : []).map(String))].slice(0, 2000);
    if (!ids.length) fail(400, 'কিছু বাছাই করা হয়নি');
    let deleted = 0; let voided = 0;
    for (const id of ids) {
      const e = db.get('expenses', id); if (!e) continue;
      if (e.salaryRecordId) await unlinkSalary(e);
      if (e.refundId) { if (e.status !== 'void') { await db.update('expenses', e._id, { status: 'void', audit: audit(e, ctx.user, 'voided', 'একসাথে মুছে ফেলা') }); voided++; } continue; }
      await db.remove('expenses', e._id); deleted++;
    }
    await log(ctx, 'expense', 'expense', 'bulk', `একসাথে ${deleted}টা খরচ মুছে ফেলা হলো${voided ? `, ${voided}টা রিফান্ড Void` : ''}`);
    return { deleted, voided };
  });

  // ---------- employee: my records only ----------
  route('GET', '/api/expenses/mine', async (ctx) => {
    const u = ctx.user;
    return db.all('expenses', (e) => e.submittedBy === u._id).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).slice(0, 300).map((e) => view(e, u));
  });

  // ---------- admin: list, summary, export ----------
  function filtered(ctx) {
    const u = ctx.user; const q = ctx.query;
    const from = isDate(q.from) ? q.from : '0000-00-00'; const to = isDate(q.to) ? q.to : '9999-12-31';
    const needle = String(q.q || '').toLowerCase().trim();
    return db.all('expenses', (e) => canSee(e, u) && e.date >= from && e.date <= to
      && (!q.category || e.categoryId === q.category) && (!q.kind || e.kind === q.kind)
      && (!q.vendor || e.vendorId === q.vendor) && (!q.by || e.submittedBy === q.by)
      && (!q.method || e.method === q.method) && (!q.status ? e.status !== 'void' : (q.status === 'all' || e.status === q.status))
      && (!needle || [e.no, e.payee, e.ref, e.note, e.categoryName, e.vendorName, e.clientName, e.submittedByName, e.saleRef].join(' ').toLowerCase().includes(needle)))
      .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  }
  route('GET', '/api/expenses', async (ctx) => {
    const list = filtered(ctx); // canSee() keeps non-CEO logins to vendor payments
    const sum = (arr) => tk(arr.reduce((a, e) => a + e.paisa, 0));
    return {
      rows: list.slice(0, 1000).map((e) => view(e, ctx.user)),
      count: list.length, approved: sum(list.filter((e) => e.status === 'approved')), pending: sum(list.filter((e) => e.status === 'pending')),
      submitters: [...new Map(db.all('expenses', (e) => canSee(e, ctx.user)).map((e) => [e.submittedBy, e.submittedByName])).entries()].map(([id, name]) => ({ id, name })),
    };
  });
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  route('GET', '/api/expense/summary', async (ctx) => {
    adminOnly(ctx);
    await ensureCategories();
    const u = ctx.user; const t = today(); const y = addDays(t, -1);
    const m = t.slice(0, 7); const pm = calc.prevMonth ? calc.prevMonth(m) : m;
    const ok = db.all('expenses', (e) => canSee(e, u) && e.status === 'approved');
    const tot = (f, to2) => tk(ok.filter((e) => e.date >= f && e.date <= to2).reduce((a, e) => a + e.paisa, 0));
    const from = isDate(ctx.query.from) ? ctx.query.from : `${m}-01`; const to = isDate(ctx.query.to) ? ctx.query.to : t;
    const win = ok.filter((e) => e.date >= from && e.date <= to);
    const group = (key) => Object.entries(win.reduce((o, e) => { const k = key(e) || '—'; o[k] = (o[k] || 0) + e.paisa; return o; }, {})).map(([name, p]) => ({ name, amount: tk(p) })).sort((a, b) => b.amount - a.amount);
    const days = []; for (let d = from; d <= to && days.length < 92; d = addDays(d, 1)) days.push(d);
    return {
      cards: {
        today: tot(t, t), yesterday: tot(y, y), last7: tot(addDays(t, -6), t),
        month: tot(`${m}-01`, `${m}-31`), lastMonth: tot(`${pm}-01`, `${pm}-31`), range: tk(win.reduce((a, e) => a + e.paisa, 0)),
      },
      from, to,
      pending: { count: db.all('expenses', (e) => canSee(e, u) && e.status === 'pending').length, amount: tk(db.all('expenses', (e) => canSee(e, u) && e.status === 'pending').reduce((a, e) => a + e.paisa, 0)) },
      daily: days.map((d) => ({ date: d, amount: tk(win.filter((e) => e.date === d).reduce((a, e) => a + e.paisa, 0)) })),
      byCategory: group((e) => e.categoryName), byVendor: group((e) => (e.kind === 'vendor' ? e.vendorName || e.payee : null)).filter((x) => x.name !== '—'),
      byMethod: group((e) => e.method), byEmployee: group((e) => e.submittedByName),
    };
  });
  route('GET', '/api/expenses/export.csv', async (ctx) => {
    adminOnly(ctx);
    const list = filtered(ctx);
    const head = ['No', 'Date', 'Category', 'Payee', 'Vendor', 'Service', 'Client', 'Sale ref', 'Amount (BDT)', 'Method', 'Reference', 'Status', 'Payment', 'Submitted by', 'Approved by', 'Note'];
    const esc = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const rows = list.map((e) => [e.no, e.date, e.categoryName, e.payee, e.vendorName, e.serviceName, e.clientName, e.saleRef, tk(e.paisa).toFixed(2), e.method, e.ref, e.status, e.paymentStatus, e.submittedByName, e.approvedBy || '', e.note]);
    ctx.raw(200, '﻿' + [head, ...rows].map((r) => r.map(esc).join(',')).join('\n'), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="expenses-${today()}.csv"` });
  });

  // ---------- banks / payment methods for expenses (CEO adds or removes) ----------
  route('PUT', '/api/expense/methods', async (ctx) => {
    ceoOnly(ctx);
    const list = (Array.isArray(ctx.body.methods) ? ctx.body.methods : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 40);
    await db.update('settings', 'main', { expenseMethods: list });
    return { methods: methods(), custom: list };
  });

  // ---------- Excel / CSV import (admin): rows already parsed in the browser ----------
  route('POST', '/api/expenses/import', async (ctx) => {
    adminOnly(ctx); await ensureCategories();
    const u = ctx.user; const rows = Array.isArray(ctx.body.rows) ? ctx.body.rows.slice(0, 3000) : [];
    if (!rows.length) fail(400, 'কোনো লাইন নেই');
    const vendorCat = cats().find((c) => c.kind === 'vendor');
    const fallback = isCeo(u) ? (cats().find((c) => c.name === 'Other Expense') || cats().find((c) => c.kind === 'general')) : vendorCat;
    const onlyVendor = ctx.body.only === 'vendor' || !isCeo(u);
    const defDate = isDate(ctx.body.defaultDate) && ctx.body.defaultDate <= today() ? ctx.body.defaultDate : today();
    let added = 0; const skipped = [];
    for (let [i, x] of rows.entries()) { // eslint-disable-line prefer-const
      try {
        let cat = cats().find((c) => c.name.toLowerCase() === String(x.category || '').trim().toLowerCase());
        if (!cat && x.category && ctx.body.createCats && isCeo(u) && !onlyVendor) cat = await db.insert('expenseCategories', { name: str(x.category, 60), kind: 'general', visibility: 'ceo', active: true, order: cats().length });
        if (!cat || cat.kind === 'salary' || !catVisible(cat, u)) cat = fallback;
        if (onlyVendor) cat = vendorCat;
        if (!isDate(x.date)) x = { ...x, date: defDate };
        const v = x.vendor ? db.find('vendors', (y) => y.name.toLowerCase() === String(x.vendor).trim().toLowerCase()) : null;
        if (cat.kind === 'vendor' && x.usd > 0 && !String(x.note || '').includes('$')) x = { ...x, note: `$${Math.round(Number(x.usd) * 100) / 100}${x.note ? ' · ' + x.note : ''}` };
        const rec = fromBody({ ...x, categoryId: cat._id, vendorId: v && cat.kind === 'vendor' ? v._id : '', payee: x.payee || x.vendor || '', _import: true, saleRef: x.saleRef || (cat.kind === 'refund' ? 'import' : '') }, u);
        rec.method = str(x.method, 40) || 'Other';
        // File import takes every row as it is — no duplicate rules here (single entries still check the TrxID).
        await db.insert('expenses', { ...rec, ...(x.usd > 0 ? { usd: Math.round(Number(x.usd) * 100) / 100 } : {}), no: nextNo(rec.date), status: 'approved', paymentStatus: 'paid', submittedBy: u._id, submittedByName: u.name, teamId: null, member: '', approvedBy: u.name, approvedAt: now(), source: 'import', audit: [{ at: now(), by: u.name, userId: u._id, action: 'imported', note: '' }] });
        added++;
      } catch (e) { skipped.push({ row: i + 1, reason: e.message }); }
    }
    await log(ctx, 'expense', 'expense', 'import', `এক্সেল থেকে ${added}টা খরচ ইমপোর্ট${skipped.length ? `, ${skipped.length}টা বাদ` : ''}`);
    return { added, skipped };
  });

  // ---------- screenshot reading ----------
  // With an AI key on the server (GEMINI_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY) we read the picture with AI;
  // without one the browser reads the text itself (OCR) and guesses the fields.
  function aiProvider() {
    if (geminiKey()) return 'gemini';
    if (process.env.OPENAI_API_KEY) return 'openai';
    if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
    return null;
  }
  async function aiRead(dataUrl) {
    const p = aiProvider(); const m = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl || ''); if (!p || !m) return null;
    const vendors = db.all('vendors').map((v) => v.name).join(', ');
    const prompt = `Bangladeshi payment screenshot. Be quick. Return ONLY JSON:
{"isPayment":true|false,"direction":"out"|"in"|"unknown","date":"YYYY-MM-DD"|null,"time":"HH:MM"|null,"amount":number|null,"trxId":"string"|null,"payee":"receiver name"|null,"payeeAccount":"phone/account"|null,"method":"bank or wallet used"|null,"app":"app or brand shown (e.g. Binance, Citytouch, bKash)"|null,"usd":number|null,"words":"up to 12 key words seen (names, brands)"|null,"purpose":"short note"|null}
- trxId: TrxID / Transaction ID / Ref No / UTR / Order No, copied exactly. amount: BDT sent, not balance or fee. usd: USDT / $ amount if shown.
- method: Citytouch="City Bank", Astha="BRAC Bank", NexusPay/DBBL="Dutch-Bangla Bank", Cellfin="Islami Bank". Prefer: ${methods().join(', ')}.
- Known vendors: ${vendors || 'none'} (ShopperG may be written শপারজি). Today is ${today()}.
- If the phone's status bar / Dynamic Island at the very top shows a green round "T" (Tether/USDT logo) or a red countdown timer, this is a Binance P2P dollar purchase: set app to "Binance".`;
    const promptOld = `This is a Bangladeshi payment screenshot (bank app, bKash, Nagad, Rocket, card or a vendor/exchanger like ShopperG, Encode). Read it and return ONLY JSON:
{"isPayment":true|false,"direction":"out"|"in"|"unknown","date":"YYYY-MM-DD"|null,"time":"HH:MM"|null,"amount":number|null,"fee":number|null,"trxId":"string"|null,"payee":"who received the money (name / shop / company)"|null,"payeeAccount":"phone or account no"|null,"method":"bank or wallet used, e.g. City Bank, BRAC Bank, Dutch-Bangla Bank, bKash, Nagad, Rocket, Cash"|null,"purpose":"short note e.g. dollar purchase"|null}
Rules:
- trxId: the transaction / reference number. Look for labels like TrxID, Transaction ID, Txn ID, Reference No, Ref No, Ref, UTR, RRN, Trace No, Approval Code, Order ID, Voucher No (the value may be on the next line). Copy it exactly, no spaces.
- method: identify the bank or wallet from the app header, logo or text (Citytouch / "The City Bank" = City Bank, Astha = BRAC Bank, NexusPay / DBBL = Dutch-Bangla Bank, Cellfin = Islami Bank, bKash, Nagad, Rocket). Prefer one of: ${methods().join(', ')}.
- payee: the receiver (shop, person, company). Known vendors: ${vendors || 'none'} — use the vendor's exact name if it matches (ShopperG may be written শপারজি).
- amount: the money sent in BDT, number only, no commas (not the balance, not the fee).
- date: transaction date. Today is ${today()}.`;
    void promptOld;
    const d = await aiImageJson(dataUrl, prompt, 'expense-scan', 20000, true); if (!d) return null;
    try {
      return {
        isPayment: d.isPayment !== false, direction: d.direction || 'unknown', date: isDate(d.date) ? d.date : null, time: str(d.time, 8),
        amount: Number(d.amount) > 0 ? Math.round(Number(d.amount) * 100) / 100 : null, trxId: str(d.trxId, 80), payee: str(d.payee, 120), payeeAccount: str(d.payeeAccount, 40),
        method: str(d.method, 40), note: str(d.purpose, 200), app: str(d.app, 40), usdSeen: Number(d.usd) > 0 ? Math.round(Number(d.usd) * 100) / 100 : 0, words: str(d.words, 300),
      };
    } catch (e) { console.warn('[expense-scan]', e.message); return null; }
  }
  // Any picture + prompt → JSON (used by expense scan and the follow-up screenshots)
  async function aiImageJson(dataUrl, prompt, tag = 'ai-image', timeoutMs = 25000, fast = false) {
    const p = aiProvider(); const m = /^data:(image\/[a-z0-9.+-]+|application\/pdf);base64,(.+)$/i.exec(dataUrl || ''); if (!p || !m) return null;
    if (/pdf/i.test(m[1]) && p !== 'gemini') return null; // PDFs are read by Gemini only
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      let out = '';
      if (p === 'gemini') {
        // busy / over quota → try the lighter model once
        // screenshots: the light model with thinking off answers in ~1–2 s; the main model is the fallback
        const main = process.env.AI_VISION_MODEL || await require('./gemini').model();
        const order = fast ? [process.env.AI_SCAN_MODEL || 'gemini-2.5-flash-lite', main, 'gemini-2.5-flash'] : [main, 'gemini-2.5-flash'];
        for (const model of [...new Set(order)]) {
          const gc = { temperature: 0, responseMimeType: 'application/json' };
          if (fast && /2\.5-flash/.test(model)) gc.thinkingConfig = { thinkingBudget: 0 };
          else if (fast && /gemini-3/.test(model)) gc.thinkingConfig = { thinkingLevel: 'low' };
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': require('./gemini').key() }, body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: m[1].toLowerCase(), data: m[2] } }, { text: prompt }] }], generationConfig: gc }) });
          const j = await r.json().catch(() => ({}));
          if (j.error) { console.warn('[' + tag + ']', model, j.error.code, j.error.message); if ([429, 500, 503, 404, 400].includes(j.error.code)) continue; break; }
          out = j.candidates && j.candidates[0] && j.candidates[0].content ? j.candidates[0].content.parts.map((x) => x.text || '').join('') : ''; break;
        }
      } else if (p === 'openai') {
        const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY }, body: JSON.stringify({ model: process.env.AI_VISION_MODEL || 'gpt-4o-mini', temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: dataUrl } }] }] }) });
        const j = await r.json(); out = j.choices && j.choices[0].message.content;
      } else {
        const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: process.env.AI_VISION_MODEL || 'claude-haiku-4-5', max_tokens: 700, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }, { type: 'text', text: prompt }] }] }) });
        const j = await r.json(); out = j.content && j.content.map((x) => x.text || '').join('');
      }
      const mm = String(out || '').match(/\{[\s\S]*\}/); return mm ? JSON.parse(mm[0]) : null;
    } catch (e) { console.warn('[' + tag + ']', e.message); return null; } finally { clearTimeout(timer); }
  }
  // Vendor payments from a PDF / statement photo → rows the browser shows for checking before import.
  route('POST', '/api/expense/vendor-rows', async (ctx) => {
    adminOnly(ctx);
    if (!geminiKey()) fail(400, 'PDF পড়তে সেটিংসে Gemini key দিন');
    const dataUrl = String(ctx.body.dataUrl || '');
    if (dataUrl.length > 14 * 1024 * 1024) fail(400, 'ফাইল ১০MB এর কম হতে হবে');
    const vendors = db.all('vendors').map((v) => v.name).join(', ');
    const prompt = `This file lists payments a Bangladeshi digital agency made to dollar vendors / exchangers (buying Facebook ad dollars). Extract EVERY payment row. Return ONLY JSON: {"rows":[{"date":"YYYY-MM-DD"|null,"vendor":"string"|null,"amount":number,"usd":number|null,"rate":number|null,"method":"bank or wallet"|null,"ref":"transaction id"|null,"note":"short"|null}]}
- amount = Taka (BDT) paid, number only. usd = dollars bought if shown. Do not invent rows; skip totals / balance lines.
- Known vendors: ${vendors || 'none'} — use the exact name when one matches. Today is ${today()}; dates without a year are in ${today().slice(0, 4)}.`;
    const d = await aiImageJson(dataUrl, prompt, 'vendor-rows', 90000);
    if (!d || !Array.isArray(d.rows)) fail(502, 'ফাইলটা পড়া গেল না — আবার চেষ্টা করুন বা CSV দিন');
    return { rows: d.rows.slice(0, 1000).map((x) => ({ date: isDate(x.date) ? x.date : '', vendor: str(x.vendor, 120), amount: Math.round(Number(x.amount) * 100) / 100 || 0, usd: Number(x.usd) > 0 ? Math.round(Number(x.usd) * 100) / 100 : 0, method: str(x.method, 40), ref: str(x.ref, 80), note: str(x.note, 200) })).filter((x) => x.amount > 0) };
  });
  route('POST', '/api/expense/scan', async (ctx) => {
    if (!aiProvider()) return { ai: false };
    const t0 = Date.now();
    const r = await aiRead(String(ctx.body.dataUrl || ''));
    if (!r) return { ai: false, busy: true };
    // recognise the usual sources (Binance, ShopperG, Encode, Ibrahim, Nirmishad …) and work out the dollars
    // Binance P2P: the phone shows the Tether "T" + timer at the top (seen by the app or the AI) → always the Binance vendor
    const binance = ctx.body.hint === 'binance' || /binance/i.test(String(r.app || ''));
    let v = binance ? vendorFromText('binance') : null;
    if (binance && !v) v = db.all('vendors', (x) => x.active !== false && /binance/i.test(x.name))[0] || (isCeo(ctx.user) ? await db.insert('vendors', { name: 'Binance', active: true, rates: [], note: 'স্ক্রিনশট থেকে নিজে তৈরি' }) : null);
    if (binance) { r.app = 'Binance'; r.note = r.note || `Binance P2P — ${r.payee || ''}`.trim(); }
    if (!v) v = vendorFromText([r.app, r.payee, r.payeeAccount, r.words, r.note].join(' '));
    if (v) { r.vendorId = v._id; r.vendorName = v.name; r.payee = r.payee || v.name; }
    const day = r.date && r.date <= today() ? r.date : today();
    r.usd = r.usdSeen || (v && r.amount ? usdFor(v._id, day, r.amount) : 0);
    if (!isCeo(ctx.user) && !r.usdSeen) delete r.usd; // the rate stays with the CEO
    r.ms = Date.now() - t0;
    return { ai: true, ...r };
  });
  // Voice / typed sentence → expense items (AI when a key is set; the browser has its own rule-based reader too)
  async function aiText(prompt) {
    const p = aiProvider(); if (!p) return null;
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 20000);
    try {
      let out = '';
      if (p === 'gemini') {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${await require('./gemini').model()}:generateContent`, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': require('./gemini').key() }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }) });
        const j = await r.json(); out = j.candidates && j.candidates[0].content.parts.map((x) => x.text || '').join('');
      } else if (p === 'openai') {
        const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY }, body: JSON.stringify({ model: process.env.AI_MODEL || 'gpt-4o-mini', temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }) });
        const j = await r.json(); out = j.choices && j.choices[0].message.content;
      } else {
        const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-4-5', max_tokens: 900, messages: [{ role: 'user', content: prompt }] }) });
        const j = await r.json(); out = j.content && j.content.map((x) => x.text || '').join('');
      }
      const mm = String(out || '').match(/\{[\s\S]*\}/); return mm ? JSON.parse(mm[0]) : null;
    } catch (e) { console.warn('[expense-voice]', e.message); return null; } finally { clearTimeout(timer); }
  }
  route('POST', '/api/expense/voice', async (ctx) => {
    const text = str(ctx.body.text, 1500); if (!text) fail(400, 'কিছু বলুন বা লিখুন');
    if (!aiProvider()) return { ai: false };
    const u = ctx.user;
    const d = await aiText(voicePrompt(u, text));
    if (!d || !Array.isArray(d.items)) return { ai: false };
    return { ai: true, items: mapItems(d.items, u) };
  });
  function voicePrompt(u, text) {
    const vend = db.all('vendors').map((v) => v.name).join(', ');
    const mem = isCeo(u) ? db.all('members', (x) => x.active !== false).map((x) => x.name).join(', ') : '';
    const catList = cats().filter((c) => c.active !== false && catVisible(c, u) && c.kind !== 'salary').map((c) => c.name).join(', ');
    return `The user (a Bangladeshi agency) ${text ? 'spoke or typed' : 'speaks in the attached audio (Bangla, Banglish or English)'} about money they paid. ${text ? '' : 'First write down exactly what was said (in Bangla script) as "text". '}Split into separate items and return ONLY JSON {${text ? '' : '"text":"transcript",'}"items":[{"type":"expense"${isCeo(u) ? '|"salary"' : ''},"date":"YYYY-MM-DD","amount":number|null,"category":one of [${catList}],"vendor":exact name from [${vend || 'none'}] or null,${isCeo(u) ? `"member":exact name from [${mem}] or null (for salary),` : ''}"payee":"who got the money" or null,"method":one of [${methods().join(', ')}] or null,"note":"short note"}]}
Today is ${today()} (আজ/আজকে = today, গতকাল = yesterday). "হাজার" = x1000, "লাখ" = x100000. Dollar bought from a vendor (e.g. শপারজি = ShopperG) = category "Vendor Payment" with that vendor.${isCeo(u) ? ' "X-কে স্যালারি/বেতন দিলাম" = type salary for member X (amount null if not said).' : ''}${text ? `\nTEXT: ${JSON.stringify(text)}` : ''}`;
  }
  function mapItems(list, u) {
    const vByName = (n) => db.find('vendors', (v) => v.name.toLowerCase() === String(n || '').toLowerCase());
    const mByName = (n) => db.find('members', (m) => m.name.toLowerCase() === String(n || '').toLowerCase());
    const cByName = (n) => cats().find((c) => c.name.toLowerCase() === String(n || '').toLowerCase());
    return list.slice(0, 30).map((x) => {
        const v = vByName(x.vendor); const m = isCeo(u) ? mByName(x.member) : null; const c = cByName(x.category);
        return { type: x.type === 'salary' && m ? 'salary' : 'expense', date: isDate(x.date) && x.date <= today() ? x.date : today(), amount: Number(x.amount) > 0 ? Number(x.amount) : null,
          categoryId: v ? (cats().find((y) => y.kind === 'vendor') || {})._id : (c && c.kind !== 'salary' ? c._id : null), vendorId: v ? v._id : '', memberId: m ? m._id : '', payee: str(x.payee, 120), method: methods().includes(x.method) ? x.method : '', note: str(x.note, 200) };
    });
  }
  // Phones where the browser can't do speech-to-text (iPhone home-screen app): record audio, Gemini listens.
  route('POST', '/api/expense/voice-audio', async (ctx) => {
    const m = /^data:(audio\/[a-z0-9.+-]+)(?:;[^;,]*)*;base64,([A-Za-z0-9+/=]+)$/i.exec(String(ctx.body.dataUrl || ''));
    if (!m) fail(400, 'রেকর্ডিং পাওয়া যায়নি');
    if (!geminiKey()) fail(400, 'ভয়েস রেকর্ড বুঝতে সার্ভারে GEMINI_API_KEY লাগবে');
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 45000);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${await require('./gemini').model()}:generateContent`, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': require('./gemini').key() }, body: JSON.stringify({ contents: [{ parts: [{ text: voicePrompt(ctx.user, null) }, { inline_data: { mime_type: m[1].toLowerCase().replace('audio/x-m4a', 'audio/mp4'), data: m[2] } }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }) });
      const j = await r.json();
      if (j.error) fail(502, 'AI: ' + str(j.error.message, 120));
      const out = j.candidates && j.candidates[0].content.parts.map((x) => x.text || '').join('');
      const mm = String(out || '').match(/\{[\s\S]*\}/); const d = mm ? JSON.parse(mm[0]) : null;
      if (!d) fail(502, 'রেকর্ডিং বোঝা যায়নি — আবার বলুন');
      return { ai: true, text: str(d.text, 1500), items: mapItems(Array.isArray(d.items) ? d.items : [], ctx.user) };
    } catch (e) { if (e.status) throw e; fail(502, e.name === 'AbortError' ? 'সময় লেগে গেল — ছোট করে আবার বলুন' : 'AI সমস্যা: ' + e.message); } finally { clearTimeout(timer); }
  });

  // Which of these are already in the books? (same TrxID, or same date + amount + payee)
  route('POST', '/api/expense/check', async (ctx) => {
    const u = ctx.user; const items = Array.isArray(ctx.body.items) ? ctx.body.items.slice(0, 200) : [];
    const live = db.all('expenses', (e) => e.status !== 'void' && e.status !== 'rejected' && (isAdmin(u) ? canSee(e, u) : e.submittedBy === u._id));
    return items.map((x) => {
      const ref = String(x.ref || '').trim().toLowerCase(); const p = toP(x.amount);
      const hit = live.find((e) => (ref && e.ref && e.ref.toLowerCase() === ref) || (p && e.paisa === p && e.date === x.date && x.payee && (e.payee || '').toLowerCase() === String(x.payee).toLowerCase()));
      return hit ? hit.no : null;
    });
  });

  // ---------- categories (CEO) ----------
  route('GET', '/api/expense/categories', async (ctx) => { ceoOnly(ctx); await ensureCategories(); return cats(); });
  route('POST', '/api/expense/categories', async (ctx) => {
    ceoOnly(ctx); await ensureCategories();
    const name = str(ctx.body.name, 60); if (!name) fail(400, 'নাম দিন');
    if (cats().some((c) => c.name.toLowerCase() === name.toLowerCase())) fail(409, 'এই নামে ক্যাটাগরি আছে');
    return db.insert('expenseCategories', { name, kind: KINDS.includes(ctx.body.kind) && ctx.body.kind !== 'salary' ? ctx.body.kind : 'general', visibility: ctx.body.visibility === 'ceo' ? 'ceo' : 'all', active: true, order: cats().length });
  });
  route('PUT', '/api/expense/categories/:id', async (ctx) => {
    ceoOnly(ctx);
    const c = db.get('expenseCategories', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    const patch = {};
    if (ctx.body.name != null) { const n = str(ctx.body.name, 60); if (n) patch.name = n; }
    if (ctx.body.visibility) patch.visibility = c.kind === 'salary' ? 'ceo' : (ctx.body.visibility === 'ceo' ? 'ceo' : 'all');
    if (ctx.body.active != null) patch.active = !!ctx.body.active;
    return db.update('expenseCategories', c._id, patch);
  });

  // ---------- salary (CEO only, and locked: the CEO re-enters his login password to open it) ----------
  const LOCK_KEY = crypto.randomBytes(32); // restart = locked again
  const salaryToken = (uid, exp) => `${exp}.${crypto.createHmac('sha256', LOCK_KEY).update(uid + '|' + exp).digest('hex').slice(0, 32)}`;
  const salaryOpen = (ctx) => {
    ceoOnly(ctx);
    const t = String(ctx.headers['x-salary-key'] || ''); const exp = Number(t.split('.')[0]);
    if (!exp || exp < Date.now() || t !== salaryToken(ctx.user._id, exp)) fail(423, 'স্যালারি লক করা — পাসওয়ার্ড দিন');
  };
  route('POST', '/api/salary/unlock', async (ctx) => {
    ceoOnly(ctx);
    const u = db.get('users', ctx.user._id);
    if (!u || !auth.checkPassword(String(ctx.body.password || ''), u.passHash)) { await new Promise((r) => setTimeout(r, 600)); fail(403, 'পাসওয়ার্ড মেলেনি'); }
    const exp = Date.now() + 30 * 60 * 1000;
    return { key: salaryToken(u._id, exp), until: exp };
  });
  const members = () => db.all('members', (m) => m.active !== false);
  const teamName = (id) => (db.get('teams', id) || {}).name || '';
  const salaryCat = async () => { await ensureCategories(); return cats().find((c) => c.kind === 'salary'); };
  const recView = (r) => ({ ...r, basic: tk(r.basicP), bonus: tk(r.bonusP), commission: tk(r.commissionP), deduction: tk(r.deductionP), payable: tk(r.payableP) });
  route('GET', '/api/salary', async (ctx) => {
    salaryOpen(ctx);
    const month = isMonth(ctx.query.month) ? ctx.query.month : today().slice(0, 7);
    const rows = members().map((m) => {
      const cfg = db.get('salaryConfigs', m._id);
      const rec = db.find('salaryRecords', (r) => r.memberId === m._id && r.month === month);
      return { memberId: m._id, name: m.name, team: teamName(m.teamId), basic: cfg ? tk(cfg.basicP) : 0, record: rec ? recView(rec) : null };
    });
    const recs = db.all('salaryRecords', (r) => r.month === month);
    return { month, rows, total: tk(recs.reduce((a, r) => a + r.payableP, 0)), paid: tk(recs.filter((r) => r.status === 'paid').reduce((a, r) => a + r.payableP, 0)) };
  });
  route('PUT', '/api/salary/config/:memberId', async (ctx) => {
    salaryOpen(ctx);
    const m = db.get('members', ctx.params.memberId) || fail(404, 'কর্মী পাওয়া যায়নি');
    const basicP = toP(ctx.body.basic); if (basicP < 0) fail(400, 'ঠিক অংক দিন');
    const cur = db.get('salaryConfigs', m._id);
    const hist = [...((cur && cur.history) || []), { basicP, from: today(), by: ctx.user.name }];
    const d = cur ? await db.update('salaryConfigs', m._id, { basicP, history: hist }) : await db.insert('salaryConfigs', { _id: m._id, basicP, history: hist });
    await log(ctx, 'salary', 'salary', m._id, `স্যালারি সেটআপ আপডেট: ${m.name}`);
    return { memberId: m._id, basic: tk(d.basicP) };
  });
  // Create/update one month's record (unpaid only). Basic is copied in, so later salary changes don't rewrite history.
  route('POST', '/api/salary/records', async (ctx) => {
    salaryOpen(ctx);
    const b = ctx.body; const m = db.get('members', b.memberId) || fail(404, 'কর্মী পাওয়া যায়নি');
    const month = isMonth(b.month) ? b.month : fail(400, 'মাস দিন');
    const cfg = db.get('salaryConfigs', m._id);
    const basicP = b.basic != null && b.basic !== '' ? toP(b.basic) : (cfg ? cfg.basicP : 0);
    const bonusP = toP(b.bonus); const commissionP = toP(b.commission); const deductionP = toP(b.deduction);
    if ([basicP, bonusP, commissionP, deductionP].some((x) => x < 0)) fail(400, 'ঋণাত্মক অংক দেওয়া যাবে না');
    const payableP = basicP + bonusP + commissionP - deductionP;
    if (payableP < 0) fail(400, 'কর্তন বেতনের চেয়ে বেশি');
    const cur = db.find('salaryRecords', (r) => r.memberId === m._id && r.month === month);
    if (cur && cur.status === 'paid') fail(423, 'এই মাসের বেতন দেওয়া হয়ে গেছে');
    const doc = { memberId: m._id, memberName: m.name, team: teamName(m.teamId), month, basicP, bonusP, commissionP, deductionP, payableP, note: str(b.note, 200) };
    const d = cur ? await db.update('salaryRecords', cur._id, doc) : await db.insert('salaryRecords', { ...doc, status: 'unpaid' });
    return recView(d);
  });
  route('POST', '/api/salary/generate', async (ctx) => {
    salaryOpen(ctx);
    const month = isMonth(ctx.body.month) ? ctx.body.month : fail(400, 'মাস দিন');
    let n = 0;
    for (const m of members()) {
      const cfg = db.get('salaryConfigs', m._id);
      if (!cfg || !(cfg.basicP > 0) || db.find('salaryRecords', (r) => r.memberId === m._id && r.month === month)) continue;
      await db.insert('salaryRecords', { memberId: m._id, memberName: m.name, team: teamName(m.teamId), month, basicP: cfg.basicP, bonusP: 0, commissionP: 0, deductionP: 0, payableP: cfg.basicP, status: 'unpaid', note: '' });
      n++;
    }
    await log(ctx, 'salary', 'salary', month, `${month} বেতনের ${n}টা রেকর্ড তৈরি`);
    return { created: n };
  });
  // Voice "রিজুকে স্যালারি দিলাম": make/adjust that month's record so it pays exactly this amount, then pay it.
  route('POST', '/api/salary/quick-pay', async (ctx) => {
    salaryOpen(ctx);
    const b = ctx.body; const m = db.get('members', b.memberId) || fail(404, 'কর্মী পাওয়া যায়নি');
    const date = isDate(b.date) && b.date <= today() ? b.date : today(); const month = date.slice(0, 7);
    let r = db.find('salaryRecords', (x) => x.memberId === m._id && x.month === month);
    if (r && r.status === 'paid') fail(409, `${m.name}-এর ${month} বেতন আগেই দেওয়া হয়েছে`);
    const cfg = db.get('salaryConfigs', m._id); const want = b.amount != null && b.amount !== '' ? toP(b.amount) : null;
    if (!r) {
      const basicP = want != null ? want : (cfg ? cfg.basicP : 0);
      if (!(basicP > 0)) fail(400, `${m.name}-এর বেতনের অংক বলুন বা স্যালারি ট্যাবে বেসিক বসান`);
      r = await db.insert('salaryRecords', { memberId: m._id, memberName: m.name, team: teamName(m.teamId), month, basicP, bonusP: 0, commissionP: 0, deductionP: 0, payableP: basicP, status: 'unpaid', note: 'ভয়েস থেকে' });
    } else if (want != null && want !== r.payableP) {
      const basicP = want - r.bonusP - r.commissionP + r.deductionP;
      if (basicP < 0) fail(400, 'অংক মিলছে না');
      r = await db.update('salaryRecords', r._id, { basicP, payableP: want });
    }
    return payRecord(ctx, r, { date, method: b.method, ref: b.ref });
  });
  // Mark paid → creates exactly one approved expense (CEO-only). Paying twice is refused.
  let paying = new Set();
  async function payRecord(ctx, r, b) {
    if (r.status === 'paid' || r.expenseId || paying.has(r._id)) fail(409, 'এই বেতন আগেই দেওয়া হয়েছে');
    if (!(r.payableP > 0)) fail(400, 'দেওয়ার মতো অংক নেই');
    paying.add(r._id);
    try {
      const cat = await salaryCat();
      const date = isDate(b.date) && b.date <= today() ? b.date : today();
      const method = methods().includes(b.method) ? b.method : 'Bank Transfer';
      const e = await db.insert('expenses', {
        date, categoryId: cat._id, categoryName: cat.name, kind: 'salary', ceoOnly: true, paisa: r.payableP, method, ref: str(b.ref, 80),
        note: `${r.month} বেতন — ${r.memberName}`, payee: r.memberName, vendorId: null, vendorName: '', serviceId: null, serviceName: '', clientId: null, clientName: '', saleRef: '',
        receiptId: str(b.receiptId, 40) || null, no: nextNo(date), status: 'approved', paymentStatus: 'paid',
        submittedBy: ctx.user._id, submittedByName: ctx.user.name, teamId: null, member: '', approvedBy: ctx.user.name, approvedAt: now(),
        salaryRecordId: r._id, audit: [{ at: now(), by: ctx.user.name, userId: ctx.user._id, action: 'salary-paid', note: '' }],
      });
      const d = await db.update('salaryRecords', r._id, { status: 'paid', paidDate: date, method, ref: str(b.ref, 80), expenseId: e._id, paidBy: ctx.user.name });
      await log(ctx, 'salary', 'salary', r._id, `${r.memberName}-এর ${r.month} বেতন দেওয়া হলো`);
      return recView(d);
    } finally { paying.delete(r._id); }
  }
  // ---------- salary from already-entered expenses (e.g. an imported Excel with "Salary" / "Incentive" rows) ----------
  const SAL_RE = /salary|salaries|incentive|bonus|commission|wage|payroll|বেতন|স্যালারি|ইনসেন্টিভ|বোনাস|কমিশন/i;
  const BONUS_RE = /incentive|bonus|commission|ইনসেন্টিভ|বোনাস|কমিশন/i;
  const { phon } = require('./ceoai');
  const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
  function guessMember(text) {
    let best = null;
    for (const m of members()) for (const w of String(m.name).split(/\s+/)) for (const pw of String(text || '').split(/[\s,/()-]+/)) {
      const a = phon(w); const b = phon(pw); if (a.length < 2 || b.length < 2) continue;
      const d = lev(a, b); const n = Math.min(a.length, b.length);
      if ((a === b || (n >= 3 && d <= 1) || (n >= 5 && d <= 2)) && (!best || d < best.d)) best = { id: m._id, d };
    }
    return best ? best.id : '';
  }
  route('GET', '/api/salary/from-expenses', async (ctx) => {
    salaryOpen(ctx);
    const rows = db.all('expenses', (e) => e.status !== 'void' && !e.salaryRecordId && e.kind !== 'vendor' && e.kind !== 'refund' && (e.kind === 'salary' || SAL_RE.test(`${e.categoryName} ${e.note}`)))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => ({ _id: e._id, date: e.date, category: e.categoryName, payee: e.payee, note: e.note, amount: tk(e.paisa), memberId: guessMember(`${e.payee} ${e.note}`), as: BONUS_RE.test(`${e.categoryName} ${e.note}`) ? 'bonus' : 'basic' }));
    return { rows, members: members().map((m) => ({ _id: m._id, name: m.name, team: teamName(m.teamId), hasBasic: !!(db.get('salaryConfigs', m._id) || {}).basicP })) };
  });
  route('POST', '/api/salary/from-expenses', async (ctx) => {
    salaryOpen(ctx);
    const items = (Array.isArray(ctx.body.items) ? ctx.body.items : []).slice(0, 500);
    const setBasic = ctx.body.setBasic !== false;
    const cat = await salaryCat(); let done = 0; const skipped = [];
    for (const it of items) {
      const e = db.get('expenses', it.expenseId); const m = db.get('members', it.memberId);
      if (!e || !m || e.status === 'void' || e.salaryRecordId) { skipped.push({ name: e ? e.payee : '?', reason: 'পাওয়া যায়নি বা আগেই যোগ হয়েছে' }); continue; }
      const month = isMonth(it.month) ? it.month : e.date.slice(0, 7);
      const field = it.as === 'bonus' ? 'bonusP' : 'basicP';
      let r = db.find('salaryRecords', (x) => x.memberId === m._id && x.month === month);
      if (r && r.status === 'paid' && !r.parts) { skipped.push({ name: m.name, reason: `${month} বেতন আগেই অন্যভাবে Paid করা` }); continue; }
      const parts = [...((r && r.parts) || []), { expenseId: e._id, field, p: e.paisa }];
      const sum = (f) => parts.filter((x) => x.field === f).reduce((a, x) => a + x.p, 0);
      const doc = { memberId: m._id, memberName: m.name, team: teamName(m.teamId), month, basicP: sum('basicP'), bonusP: sum('bonusP'), commissionP: 0, deductionP: 0, payableP: sum('basicP') + sum('bonusP'), status: 'paid', paidDate: e.date, method: e.method, ref: e.ref || '', parts, expenseId: parts[0].expenseId, expenseIds: parts.map((x) => x.expenseId), paidBy: ctx.user.name, note: 'খরচ থেকে নেওয়া' };
      r = r ? await db.update('salaryRecords', r._id, doc) : await db.insert('salaryRecords', doc);
      await db.update('expenses', e._id, { kind: 'salary', categoryId: cat._id, categoryName: cat.name, ceoOnly: true, salaryRecordId: r._id, payee: m.name, note: `${month} ${field === 'bonusP' ? 'ইনসেন্টিভ/বোনাস' : 'বেতন'} — ${m.name}${e.note ? ' · ' + e.note : ''}`, audit: audit(e, ctx.user, 'to-salary', `${e.categoryName} → স্যালারি (${m.name}, ${month})`) });
      if (setBasic && field === 'basicP' && !(db.get('salaryConfigs', m._id) || {}).basicP) {
        const cur = db.get('salaryConfigs', m._id); const hist = [...((cur && cur.history) || []), { basicP: e.paisa, from: today(), by: ctx.user.name }];
        if (cur) await db.update('salaryConfigs', m._id, { basicP: e.paisa, history: hist }); else await db.insert('salaryConfigs', { _id: m._id, basicP: e.paisa, history: hist });
      }
      done++;
    }
    await log(ctx, 'salary', 'salary', 'from-expenses', `খরচ থেকে ${done}টা স্যালারি যোগ হলো`);
    return { done, skipped };
  });

  route('POST', '/api/salary/records/:id/pay', async (ctx) => {
    salaryOpen(ctx);
    const r = db.get('salaryRecords', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    return payRecord(ctx, r, ctx.body);
  });
  return { syncRefund, aiImageJson, aiProvider };
}

module.exports = { register };

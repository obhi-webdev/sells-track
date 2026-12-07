// Expense module — fully separate from sales. Nothing here touches sales, revenue or profit numbers.
// Who sees what (checked here on the server, not just hidden in the UI):
//   team logins  → add expenses, see ONLY their own submissions (no totals, no charts)
//   accounts     → review/approve employee-visible categories, see their totals
//   CEO          → everything, incl. CEO-only categories (salary, private), salary room, categories, exports
// Money is kept in poisha (integer) so totals never drift.
'use strict';
const crypto = require('crypto');

const DEFAULT_CATEGORIES = [
  ['Vendor Payment', 'vendor', 'all'], ['Client Refund', 'refund', 'all'], ['Outsourcing Cost', 'general', 'all'],
  ['Office Expense', 'general', 'all'], ['Employee Salary', 'salary', 'ceo'], ['Asset Purchase', 'general', 'all'],
  ['Software & Subscription', 'general', 'all'], ['Food & Entertainment', 'general', 'all'], ['Marketing Expense', 'general', 'all'],
  ['Private Expense', 'general', 'ceo'], ['Other Expense', 'general', 'all'],
];
const METHODS = ['Cash', 'Bank Transfer', 'bKash', 'Nagad', 'Rocket', 'Other'];
const STATUSES = ['pending', 'approved', 'rejected', 'correction', 'void'];
const KINDS = ['vendor', 'refund', 'salary', 'general'];

function register(h) {
  const { route, db, calc, fail, str, num, isDate, isMonth, isCeo, log } = h;
  const today = calc.today;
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
  const cats = () => db.all('expenseCategories').sort((a, b) => (a.order || 0) - (b.order || 0));
  const catVisible = (c, u) => !!c && (isCeo(u) || c.visibility !== 'ceo');
  // Can this login see this record at all?
  const canSee = (e, u) => {
    if (isCeo(u)) return true;
    if (u.role === 'accounts') return !e.ceoOnly || e.submittedBy === u._id;
    return e.submittedBy === u._id;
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
    const method = METHODS.includes(b.method) ? b.method : fail(400, 'পেমেন্ট মেথড বাছাই করুন');
    const out = {
      date, categoryId: cat._id, categoryName: cat.name, kind: cat.kind, ceoOnly: cat.visibility === 'ceo',
      paisa, method, ref: str(b.ref, 80), note: str(b.note, 500), payee: str(b.payee, 120),
      vendorId: null, vendorName: '', serviceId: null, serviceName: '', clientId: null, clientName: '', saleRef: '',
    };
    if (b.receiptId != null) out.receiptId = str(b.receiptId, 40) || null;
    if (cat.kind === 'vendor') {
      const v = db.get('vendors', b.vendorId);
      if (v) { out.vendorId = v._id; out.vendorName = v.name; } else if (!out.payee) fail(400, 'ভ্যান্ডর বাছাই করুন বা নাম লিখুন');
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

  // ---------- form data ----------
  route('GET', '/api/expense/meta', async (ctx) => {
    await ensureCategories();
    const u = ctx.user;
    return {
      categories: cats().filter((c) => c.active !== false && catVisible(c, u) && c.kind !== 'salary').map((c) => ({ _id: c._id, name: c.name, kind: c.kind, visibility: c.visibility })),
      vendors: db.all('vendors', (v) => v.active !== false).map((v) => ({ _id: v._id, name: v.name })),
      services: db.all('services', (s) => s.active !== false).map((s) => ({ _id: s._id, name: s.name, pricing: s.pricing, vendorIds: Object.keys(s.unitRates || {}) })),
      clients: db.all('clients', (c) => !isTeam(u) || c.teamId === u.teamId).map((c) => ({ _id: c._id, name: c.name, phone: c.phone || '' })),
      methods: METHODS, today: today(), admin: isAdmin(u), ceo: isCeo(u),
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
    if (e.salaryRecordId) {
      ceoOnly(ctx);
      const sr = db.get('salaryRecords', e.salaryRecordId);
      if (sr) await db.update('salaryRecords', sr._id, { status: 'unpaid', expenseId: null, paidDate: null });
    }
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
    adminOnly(ctx);
    const list = filtered(ctx);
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

  // ---------- salary (CEO only — never in any employee response) ----------
  const members = () => db.all('members', (m) => m.active !== false);
  const teamName = (id) => (db.get('teams', id) || {}).name || '';
  const salaryCat = async () => { await ensureCategories(); return cats().find((c) => c.kind === 'salary'); };
  const recView = (r) => ({ ...r, basic: tk(r.basicP), bonus: tk(r.bonusP), commission: tk(r.commissionP), deduction: tk(r.deductionP), payable: tk(r.payableP) });
  route('GET', '/api/salary', async (ctx) => {
    ceoOnly(ctx);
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
    ceoOnly(ctx);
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
    ceoOnly(ctx);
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
    ceoOnly(ctx);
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
  // Mark paid → creates exactly one approved expense (CEO-only). Paying twice is refused.
  let paying = new Set();
  route('POST', '/api/salary/records/:id/pay', async (ctx) => {
    ceoOnly(ctx);
    const r = db.get('salaryRecords', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (r.status === 'paid' || r.expenseId || paying.has(r._id)) fail(409, 'এই বেতন আগেই দেওয়া হয়েছে');
    if (!(r.payableP > 0)) fail(400, 'দেওয়ার মতো অংক নেই');
    paying.add(r._id);
    try {
      const b = ctx.body; const cat = await salaryCat();
      const date = isDate(b.date) && b.date <= today() ? b.date : today();
      const method = METHODS.includes(b.method) ? b.method : 'Bank Transfer';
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
  });
}

module.exports = { register, METHODS };

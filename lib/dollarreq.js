'use strict';
// ডলার রিকোয়েস্ট — a team asks for ad dollars by a deadline; the CEO tops up (all or part); the team is told.
// An SMS goes to the CEO's phone a few minutes before the deadline while it is still not fully given.
const sms = require('./sms');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const nowIso = () => new Date().toISOString();
// open = waiting · approved = OK'd by the CEO, not sent yet · partial = part sent · done / cancelled / rejected = closed
const ACTIVE = ['open', 'approved', 'partial'];
const isActive = (r) => ACTIVE.includes(r.status);

function register({ route, db, calc, fail, str, log }) {
  const conf = () => ({ leadMin: 10, phone: '', sms: false, before: true, late: true, ...(calc.settings().dollarReq || {}) });
  const isBoss = (u) => u.role === 'ceo' || u.role === 'accounts';
  const teamName = (id) => (db.get('teams', id) || {}).name || '';
  const left = (r) => r2(r.usd - (r.givenUsd || 0));
  const view = (r, u) => {
    const o = { ...r, left: left(r), mine: mine(r, u) };
    if (!isBoss(u)) delete o.smsLog;
    return o;
  };
  // every team sees every request (most teams share the same ad accounts); only the own team can add to or close its own
  const visible = () => true;
  const mine = (r, u) => isBoss(u) || (u.teamId && r.teamId === u.teamId) || r.by === u._id;

  route('GET', '/api/dollar-requests', async (ctx) => {
    const u = ctx.user; const q = ctx.query || {};
    const all = db.all('dollarRequests', (r) => visible(r, u));
    const open = all.filter((r) => isActive(r)).sort((a, b) => String(a.needBy).localeCompare(String(b.needBy)));
    const days = Math.min(90, Number(q.days) || 30);
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const closed = all.filter((r) => !isActive(r) && String(r.updatedAt || r.createdAt) >= since).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
    return {
      open: open.map((r) => view(r, u)), closed: closed.slice(0, 200).map((r) => view(r, u)),
      openUsd: r2(open.reduce((s, r) => s + left(r), 0)), now: nowIso(),
      settings: isBoss(u) ? { ...conf(), ready: sms.ready() } : undefined, teams: isBoss(u) ? db.all('teams', (t) => t.active !== false).map((t) => ({ _id: t._id, name: t.name })) : undefined,
    };
  });

  // Light poll for the bell / alarm: what's open, what's due soon, what's newly given to my team
  route('GET', '/api/dollar-requests/pulse', async (ctx) => {
    const u = ctx.user; const now = Date.now();
    const open = db.all('dollarRequests', (r) => visible(r, u) && isActive(r));
    const due = open.filter((r) => Date.parse(r.needBy) - now <= 15 * 60e3).map((r) => ({ _id: r._id, team: r.teamName, left: left(r), needBy: r.needBy, overdue: Date.parse(r.needBy) < now }));
    const news = isBoss(u) ? [] : db.all('dollarRequests', (r) => mine(r, u) && r.unseen).map((r) => ({ _id: r._id, last: (r.given || []).slice(-1)[0] || null, status: r.status, usd: r.usd, givenUsd: r.givenUsd || 0 }));
    return { open: open.length, openUsd: r2(open.reduce((s, r) => s + left(r), 0)), due, news, newest: open.map((r) => r.createdAt).sort().pop() || '' };
  });

  route('POST', '/api/dollar-requests', async (ctx) => {
    const u = ctx.user; const b = ctx.body || {};
    const usd = r2(b.usd);
    if (!(usd > 0) || usd > 1e6) fail(400, 'কত ডলার লাগবে লিখুন');
    const needBy = new Date(b.needBy || '');
    if (isNaN(needBy)) fail(400, 'কখনের মধ্যে লাগবে দিন');
    if (needBy.getTime() < Date.now() - 5 * 60e3) fail(400, 'সময়টা পার হয়ে গেছে — সামনের সময় দিন');
    const teamId = isBoss(u) ? (db.get('teams', b.teamId) ? b.teamId : null) : u.teamId || null;
    const d = await db.insert('dollarRequests', {
      teamId, teamName: teamId ? teamName(teamId) : (u.name || ''), by: u._id, byName: u.name || u.username || '',
      usd, needBy: needBy.toISOString(), note: str(b.note, 300), account: str(b.account, 120), urgent: !!b.urgent,
      status: 'open', given: [], givenUsd: 0, smsSent: false, updatedAt: nowIso(),
    });
    await log(ctx, 'create', 'dollarRequest', d._id, `ডলার রিকোয়েস্ট $${usd} — ${d.teamName}`);
    return d;
  });

  route('POST', '/api/dollar-requests/:id/give', async (ctx) => {
    const u = ctx.user; if (!isBoss(u)) fail(403, 'শুধু CEO / Accounts ডলার দিতে পারেন');
    const r = db.get('dollarRequests', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!isActive(r)) fail(400, 'এই রিকোয়েস্ট আর খোলা নেই');
    const usd = r2(ctx.body.usd);
    if (!(usd > 0)) fail(400, 'কত ডলার দিলেন লিখুন');
    if (usd > left(r) + 0.001) fail(400, `বাকি মাত্র $${left(r)}`);
    const given = [...(r.given || []), { usd, at: nowIso(), by: u.name || 'CEO', note: str(ctx.body.note, 200), from: str(ctx.body.from, 80) }];
    const givenUsd = r2((r.givenUsd || 0) + usd);
    const status = givenUsd + 0.001 >= r.usd ? 'done' : 'partial';
    const d = await db.update('dollarRequests', r._id, { given, givenUsd, status, unseen: true, updatedAt: nowIso() });
    await log(ctx, 'update', 'dollarRequest', r._id, `$${usd} দেওয়া হলো — ${r.teamName} (${givenUsd}/${r.usd})`);
    return view(d, u);
  });

  route('POST', '/api/dollar-requests/:id/cancel', async (ctx) => {
    const u = ctx.user; const r = db.get('dollarRequests', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!mine(r, u)) fail(403, 'শুধু যে টিম চেয়েছে বা CEO বন্ধ করতে পারে');
    if (!isActive(r)) fail(400, 'আর খোলা নেই');
    const reject = isBoss(u) && ctx.body && ctx.body.reject;
    const d = await db.update('dollarRequests', r._id, { status: r.givenUsd ? 'done' : reject ? 'rejected' : 'cancelled', cancelledBy: u.name || '', reason: str((ctx.body || {}).reason, 200), updatedAt: nowIso(), unseen: isBoss(u) });
    await log(ctx, 'update', 'dollarRequest', r._id, `ডলার রিকোয়েস্ট বন্ধ — ${r.teamName}`);
    return view(d, u);
  });

  // CEO: OK'd — will send (the team sees "অনুমোদিত, পাঠানো বাকি")
  route('POST', '/api/dollar-requests/:id/approve', async (ctx) => {
    const u = ctx.user; if (!isBoss(u)) fail(403, 'শুধু CEO / Accounts');
    const r = db.get('dollarRequests', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (r.status !== 'open') fail(400, 'এটা আগেই অনুমোদিত বা বন্ধ');
    const d = await db.update('dollarRequests', r._id, { status: 'approved', approvedBy: u.name || 'CEO', approvedAt: nowIso(), unseen: true, updatedAt: nowIso() });
    await log(ctx, 'update', 'dollarRequest', r._id, `ডলার রিকোয়েস্ট অনুমোদিত — ${r.teamName} $${r.usd}`);
    return view(d, u);
  });
  // the same team asks for more on its open request (budget went up)
  route('POST', '/api/dollar-requests/:id/increase', async (ctx) => {
    const u = ctx.user; const r = db.get('dollarRequests', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!mine(r, u)) fail(403, 'শুধু যে টিম চেয়েছে সে বাড়াতে পারে');
    if (!isActive(r)) fail(400, 'এই রিকোয়েস্ট বন্ধ — নতুন রিকোয়েস্ট দিন');
    const add = r2(ctx.body.usd); if (!(add > 0) || add > 1e6) fail(400, 'কত ডলার বাড়াবেন লিখুন');
    const patch = { usd: r2(r.usd + add), increases: [...(r.increases || []), { usd: add, at: nowIso(), by: u.name || '', note: str(ctx.body.note, 200) }], status: r.status === 'approved' ? 'open' : r.status === 'partial' ? 'partial' : 'open', smsSent: false, smsLate: false, updatedAt: nowIso() };
    const nb = new Date(ctx.body.needBy || ''); if (!isNaN(nb) && nb.getTime() > Date.now()) patch.needBy = nb.toISOString();
    const d = await db.update('dollarRequests', r._id, patch);
    await log(ctx, 'update', 'dollarRequest', r._id, `ডলার রিকোয়েস্ট বাড়ানো +$${add} — ${r.teamName}`);
    return view(d, u);
  });

  route('POST', '/api/dollar-requests/:id/seen', async (ctx) => {
    const r = db.get('dollarRequests', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!visible(r, ctx.user)) fail(403, 'অনুমতি নেই');
    if (r.unseen) await db.update('dollarRequests', r._id, { unseen: false });
    return { ok: true };
  });

  route('PUT', '/api/dollar-requests/settings', async (ctx) => {
    if (ctx.user.role !== 'ceo') fail(403, 'শুধু CEO');
    const b = ctx.body || {}; const cur = conf();
    const next = { leadMin: Math.max(1, Math.min(120, Number(b.leadMin) || cur.leadMin)), phone: b.phone != null ? str(b.phone, 20).replace(/[^\d+]/g, '') : cur.phone, sms: b.sms != null ? !!b.sms : cur.sms, before: b.before != null ? !!b.before : cur.before, late: b.late != null ? !!b.late : cur.late };
    if (next.sms && !next.phone) fail(400, 'SMS চালু করতে আপনার ফোন নম্বর দিন');
    await db.update('settings', 'main', { dollarReq: next });
    return { ...next, ready: sms.ready() };
  });
  route('POST', '/api/dollar-requests/sms-test', async (ctx) => {
    if (ctx.user.role !== 'ceo') fail(403, 'শুধু CEO');
    const c = conf(); if (!c.phone) fail(400, 'আগে ফোন নম্বর সেভ করুন');
    if (!sms.ready()) fail(400, 'SMS (REVE) সেটআপ করা নেই — সেটআপ → SMS থেকে চালু করুন');
    const r = await sms.send(c.phone, 'MOAS Sales Track: ডলার টপ-আপ SMS অ্যালার্ট চালু আছে ✓', { kind: 'summary', sub: 'dollar-test' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) fail(502, 'SMS যায়নি: ' + (r.error || 'অজানা'));
    return { ok: true };
  });

  // SMS to the CEO: a few minutes before the deadline, and once more when it has passed — only while dollars are still owed
  async function tick() {
    const c = conf(); if (!c.sms || !c.phone || !sms.ready()) return;
    const now = Date.now();
    for (const r of db.all('dollarRequests', (x) => isActive(x))) {
      const t = Date.parse(r.needBy); if (isNaN(t) || left(r) <= 0) continue;
      let kind = '';
      if (c.before && !r.smsSent && t > now && t - now <= c.leadMin * 60e3) kind = 'before';
      else if (c.late && !r.smsLate && t <= now && now - t < 6 * 36e5) kind = 'late';
      if (!kind) continue;
      const mins = Math.round(Math.abs(t - now) / 60e3);
      const msg = kind === 'before'
        ? `MOAS: ${r.teamName} $${left(r)} ডলার চেয়েছে${r.account ? ' (' + r.account + ')' : ''} — ${mins} মিনিটের মধ্যে দিতে হবে।`
        : `MOAS: সময় শেষ! ${r.teamName}-এর $${left(r)} ডলার এখনো দেওয়া হয়নি${r.account ? ' (' + r.account + ')' : ''}।`;
      const res = await sms.send(c.phone, msg, { kind: 'summary', sub: 'dollar-request', requestId: r._id }).catch((e) => ({ ok: false, error: e.message }));
      await db.update('dollarRequests', r._id, { [kind === 'before' ? 'smsSent' : 'smsLate']: true, smsLog: [...(r.smsLog || []), { at: nowIso(), kind, ok: !!res.ok, error: res.error || '' }].slice(-5) });
    }
  }
  let busy = false;
  setInterval(async () => { if (busy) return; busy = true; try { await tick(); } catch (e) { console.warn('[dollar-req]', e.message); } finally { busy = false; } }, 60000).unref?.();
}

module.exports = { register };

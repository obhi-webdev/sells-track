'use strict';
// ডলার রিকোয়েস্ট — a team asks for ad dollars by a deadline; the CEO tops up (all or part); the team is told.
// An SMS goes to the CEO's phone a few minutes before the deadline while it is still not fully given.
const sms = require('./sms');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const nowIso = () => new Date().toISOString();

function register({ route, db, calc, fail, str, log }) {
  const conf = () => ({ leadMin: 10, phone: '', sms: true, ...(calc.settings().dollarReq || {}) });
  const isBoss = (u) => u.role === 'ceo' || u.role === 'accounts';
  const teamName = (id) => (db.get('teams', id) || {}).name || '';
  const left = (r) => r2(r.usd - (r.givenUsd || 0));
  const view = (r, u) => {
    const o = { ...r, left: left(r) };
    if (!isBoss(u)) delete o.smsLog;
    return o;
  };
  const visible = (r, u) => isBoss(u) || (u.teamId && r.teamId === u.teamId) || r.by === u._id;

  route('GET', '/api/dollar-requests', async (ctx) => {
    const u = ctx.user; const q = ctx.query || {};
    const all = db.all('dollarRequests', (r) => visible(r, u));
    const open = all.filter((r) => r.status === 'open' || r.status === 'partial').sort((a, b) => String(a.needBy).localeCompare(String(b.needBy)));
    const days = Math.min(90, Number(q.days) || 30);
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const closed = all.filter((r) => !(r.status === 'open' || r.status === 'partial') && String(r.updatedAt || r.createdAt) >= since).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
    return {
      open: open.map((r) => view(r, u)), closed: closed.slice(0, 200).map((r) => view(r, u)),
      openUsd: r2(open.reduce((s, r) => s + left(r), 0)), now: nowIso(),
      settings: isBoss(u) ? conf() : undefined, teams: isBoss(u) ? db.all('teams', (t) => t.active !== false).map((t) => ({ _id: t._id, name: t.name })) : undefined,
    };
  });

  // Light poll for the bell / alarm: what's open, what's due soon, what's newly given to my team
  route('GET', '/api/dollar-requests/pulse', async (ctx) => {
    const u = ctx.user; const now = Date.now();
    const open = db.all('dollarRequests', (r) => visible(r, u) && (r.status === 'open' || r.status === 'partial'));
    const due = open.filter((r) => Date.parse(r.needBy) - now <= 15 * 60e3).map((r) => ({ _id: r._id, team: r.teamName, left: left(r), needBy: r.needBy, overdue: Date.parse(r.needBy) < now }));
    const news = isBoss(u) ? [] : db.all('dollarRequests', (r) => visible(r, u) && r.unseen).map((r) => ({ _id: r._id, last: (r.given || []).slice(-1)[0] || null, status: r.status, usd: r.usd, givenUsd: r.givenUsd || 0 }));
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
    if (!(r.status === 'open' || r.status === 'partial')) fail(400, 'এই রিকোয়েস্ট আর খোলা নেই');
    const usd = r2(ctx.body.usd);
    if (!(usd > 0)) fail(400, 'কত ডলার দিলেন লিখুন');
    if (usd > left(r) + 0.001) fail(400, `বাকি মাত্র $${left(r)}`);
    const given = [...(r.given || []), { usd, at: nowIso(), by: u.name || 'CEO', note: str(ctx.body.note, 200) }];
    const givenUsd = r2((r.givenUsd || 0) + usd);
    const status = givenUsd + 0.001 >= r.usd ? 'done' : 'partial';
    const d = await db.update('dollarRequests', r._id, { given, givenUsd, status, unseen: true, updatedAt: nowIso() });
    await log(ctx, 'update', 'dollarRequest', r._id, `$${usd} দেওয়া হলো — ${r.teamName} (${givenUsd}/${r.usd})`);
    return view(d, u);
  });

  route('POST', '/api/dollar-requests/:id/cancel', async (ctx) => {
    const u = ctx.user; const r = db.get('dollarRequests', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!isBoss(u) && r.by !== u._id && r.teamId !== u.teamId) fail(403, 'অনুমতি নেই');
    if (!(r.status === 'open' || r.status === 'partial')) fail(400, 'আর খোলা নেই');
    const d = await db.update('dollarRequests', r._id, { status: r.givenUsd ? 'done' : 'cancelled', cancelledBy: u.name || '', updatedAt: nowIso(), unseen: isBoss(u) });
    await log(ctx, 'update', 'dollarRequest', r._id, `ডলার রিকোয়েস্ট বন্ধ — ${r.teamName}`);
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
    const next = { leadMin: Math.max(1, Math.min(120, Number(b.leadMin) || cur.leadMin)), phone: b.phone != null ? str(b.phone, 20) : cur.phone, sms: b.sms != null ? !!b.sms : cur.sms };
    await db.update('settings', 'main', { dollarReq: next });
    return next;
  });

  // SMS to the CEO a few minutes before the deadline (once per request)
  async function tick() {
    const c = conf(); if (!c.sms || !c.phone) return;
    const now = Date.now();
    for (const r of db.all('dollarRequests', (x) => (x.status === 'open' || x.status === 'partial') && !x.smsSent)) {
      const t = Date.parse(r.needBy); if (isNaN(t)) continue;
      if (t - now > c.leadMin * 60e3) continue;
      if (now - t > 60 * 60e3) { await db.update('dollarRequests', r._id, { smsSent: true }); continue; } // too old — don't wake anyone
      const mins = Math.max(0, Math.round((t - now) / 60e3));
      const msg = `MOAS: ${r.teamName} $${left(r)} ডলার চেয়েছে${r.account ? ' (' + r.account + ')' : ''} — ${mins ? mins + ' মিনিটের মধ্যে' : 'সময় শেষ'} দিতে হবে।`;
      const res = await sms.send(c.phone, msg, { kind: 'summary', sub: 'dollar-request', requestId: r._id }).catch((e) => ({ ok: false, error: e.message }));
      await db.update('dollarRequests', r._id, { smsSent: true, smsLog: [{ at: nowIso(), ok: !!res.ok, error: res.error || '' }] });
    }
  }
  let busy = false;
  setInterval(async () => { if (busy) return; busy = true; try { await tick(); } catch (e) { console.warn('[dollar-req]', e.message); } finally { busy = false; } }, 60000).unref?.();
}

module.exports = { register };

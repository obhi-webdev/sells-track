'use strict';
// Client retention: clients who bought before but have gone quiet. Shows how long since their last
// sale / payment, and keeps a full history of every SMS, call and note used to win them back.
const DAY = 864e5;
const REASONS = ['বাজেট নেই এখন', 'রেজাল্টে খুশি না', 'অন্য এজেন্সিতে গেছে', 'নিজে চালাচ্ছে', 'ব্যবসা বন্ধ / সিজনাল', 'পরে আবার করবে', 'আবার শুরু করবে', 'ফোন ধরে না / নাম্বার বন্ধ', 'অন্যান্য'];
const KINDS = ['sms', 'call', 'whatsapp', 'meeting', 'note'];
const DEF_TPL = 'আসসালামু আলাইকুম {name}, MOAS BD থেকে বলছি। অনেকদিন আপনার সাথে কাজ হয় না — আপনার ব্যবসা কেমন চলছে? নতুন অফার ও আপডেট জানতে কল দিন: {phone}। ধন্যবাদ!';

function register(h) {
  const { route, db, calc, fail, str, isCeo, isStaff, log, sms, phoneKey } = h;
  const staffOnly = (ctx) => { if (!isStaff(ctx.user)) fail(403, 'অনুমতি নেই'); };
  const cfg = () => ({ smsTpl: DEF_TPL, callback: '', ...(calc.settings().retention || {}) });
  const today = () => calc.today();
  const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
  const tName = (id) => (db.get('teams', id) || {}).name || '';

  function rows(teamId) {
    const t = today();
    const sales = db.all('sales', (x) => x.status !== 'cancelled' && (!teamId || x.teamId === teamId));
    const per = {};
    sales.forEach((x) => {
      const v = calc.saleView(x);
      const p = per[x.clientId] || (per[x.clientId] = { lastSale: '', firstSale: x.date, count: 0, net: 0, running: false, services: {} });
      if (x.date > p.lastSale) p.lastSale = x.date;
      if (x.date < p.firstSale) p.firstSale = x.date;
      p.count += 1; p.net += v.net || 0;
      if (x.status === 'running' && (!x.endDate || x.endDate >= t)) p.running = true;
      (v.items || []).forEach((i) => { p.services[i.name] = 1; });
    });
    const lastPay = {};
    db.all('payments').forEach((p) => { const x = db.get('sales', p.saleId); if (x && per[x.clientId] && (!lastPay[x.clientId] || p.date > lastPay[x.clientId])) lastPay[x.clientId] = p.date; });
    const touches = {};
    db.all('touches').forEach((tc) => { (touches[tc.clientId] = touches[tc.clientId] || []).push(tc); });
    return Object.entries(per).map(([clientId, p]) => {
      const c = db.get('clients', clientId); if (!c) return null;
      const lastWork = [p.lastSale, lastPay[clientId] || ''].sort().pop();
      const tl = (touches[clientId] || []).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const count = (k) => tl.filter((x) => x.kind === k).length;
      const lastTouch = tl[0] || null;
      const reason = (tl.find((x) => x.reason) || {}).reason || '';
      // won back = a new sale after we reached out
      const firstTouch = tl.length ? tl[tl.length - 1].createdAt.slice(0, 10) : '';
      const wonBack = !!(firstTouch && p.lastSale >= firstTouch);
      return {
        _id: clientId, name: c.name || c.pageName || '—', pageName: c.pageName || '', phone: c.phone || '', teamId: c.teamId, team: tName(c.teamId),
        lastWork, days: daysBetween(lastWork, t), firstSale: p.firstSale, sales: p.count, lifetime: Math.round(p.net), running: p.running,
        services: Object.keys(p.services).slice(0, 4),
        sms: count('sms'), calls: count('call'), knocks: tl.length, lastTouch: lastTouch ? { kind: lastTouch.kind, at: lastTouch.createdAt, by: lastTouch.byName } : null,
        reason, wonBack, status: (tl.find((x) => x.status) || {}).status || '',
      };
    }).filter(Boolean);
  }

  route('GET', '/api/retention', async (ctx) => {
    staffOnly(ctx);
    const list = rows(ctx.query.teamId || null);
    const quiet = list.filter((r) => !r.running && r.days >= 7);
    const month = today().slice(0, 7);
    const touchedThisMonth = new Set(db.all('touches', (x) => String(x.createdAt).slice(0, 7) === month).map((x) => x.clientId)).size;
    return {
      rows: list, reasons: REASONS, tpl: cfg().smsTpl, smsReady: sms.ready(),
      kpi: { total: list.length, quiet: quiet.length, risk: quiet.filter((r) => r.days >= 30).length, atRiskValue: quiet.reduce((a, r) => a + r.lifetime, 0), touchedThisMonth, wonBack: list.filter((r) => r.wonBack).length },
    };
  });
  route('GET', '/api/retention/:id', async (ctx) => {
    staffOnly(ctx);
    const c = db.get('clients', ctx.params.id) || fail(404, 'ক্লায়েন্ট পাওয়া যায়নি');
    const r = rows(null).find((x) => x._id === c._id);
    const history = db.all('touches', (x) => x.clientId === c._id).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const sales = db.all('sales', (x) => x.clientId === c._id && x.status !== 'cancelled').map((x) => calc.saleView(x)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8)
      .map((v) => ({ _id: v._id, date: v.date, total: v.total, net: v.net, status: v.status, services: (v.items || []).map((i) => i.name).join(' + ') }));
    return { client: r, history, sales, reasons: REASONS };
  });
  // log a call / WhatsApp / meeting / note (with an optional reason)
  route('POST', '/api/retention/:id/touch', async (ctx) => {
    staffOnly(ctx);
    const c = db.get('clients', ctx.params.id) || fail(404, 'ক্লায়েন্ট পাওয়া যায়নি');
    const b = ctx.body;
    const kind = KINDS.includes(b.kind) ? b.kind : 'note';
    const d = await db.insert('touches', {
      clientId: c._id, kind, note: str(b.note, 1000), reason: REASONS.includes(b.reason) ? b.reason : '', outcome: str(b.outcome, 40),
      status: ['interested', 'later', 'lost', ''].includes(b.status) ? b.status : '', by: ctx.user._id, byName: ctx.user.name || ctx.user.username,
    });
    return d;
  });
  route('DELETE', '/api/retention/touch/:id', async (ctx) => {
    if (!isCeo(ctx.user)) fail(403, 'শুধু CEO মুছতে পারবেন');
    await db.remove('touches', ctx.params.id); return { ok: true };
  });
  // one click (or many): send the "we miss you" SMS and log it
  route('POST', '/api/retention/sms', async (ctx) => {
    staffOnly(ctx);
    if (!sms.ready()) fail(400, 'SMS চালু নেই — সেটিংস থেকে SMS চালু করুন');
    const ids = (Array.isArray(ctx.body.ids) ? ctx.body.ids : []).slice(0, 300);
    if (!ids.length) fail(400, 'কোনো ক্লায়েন্ট বাছাই করা হয়নি');
    const tpl = str(ctx.body.text, 600) || cfg().smsTpl;
    const out = { ok: 0, failed: 0, skipped: 0, errors: [] };
    for (const id of ids) {
      const c = db.get('clients', id); if (!c) continue;
      if (!c.phone) { out.skipped++; continue; }
      const cb = cfg().callback || ((calc.settings().company || {}).phone || '');
      const base = cb ? tpl : tpl.replace(/[^।.!?]*\{phone\}[^।.!?]*[।.!?]\s*/g, ''); // no number set → drop that sentence
      const text = base.replace(/\{name\}/g, c.name || c.pageName || '').replace(/\{page\}/g, c.pageName || '').replace(/\{phone\}/g, cb).replace(/\s+/g, ' ').trim();
      const r = await sms.send(c.phone, text, { kind: 'retention', client: c.name || '', teamId: c.teamId }).catch((e) => ({ ok: false, error: e.message }));
      if (r && r.ok) { out.ok++; await db.insert('touches', { clientId: c._id, kind: 'sms', note: text, smsOk: true, by: ctx.user._id, byName: ctx.user.name || ctx.user.username }); }
      else { out.failed++; if (out.errors.length < 3) out.errors.push(`${c.name}: ${(r && r.error) || 'পাঠানো যায়নি'}`); }
    }
    await log(ctx, 'create', 'touch', '', `রিটেনশন SMS: ${out.ok} জনকে`);
    return out;
  });
  route('PUT', '/api/retention/settings', async (ctx) => {
    if (!isCeo(ctx.user)) fail(403, 'শুধু CEO');
    const r = { ...cfg(), smsTpl: str(ctx.body.smsTpl, 600) || DEF_TPL, callback: str(ctx.body.callback, 20) };
    await db.update('settings', 'main', { retention: r });
    return r;
  });
  route('GET', '/api/retention-settings', async (ctx) => { staffOnly(ctx); return cfg(); });
}
module.exports = { register };

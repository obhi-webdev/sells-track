'use strict';
// SMS notifications to the team: new task / note → the assigned team's members get a short SMS;
// an offer that is running → a welcome SMS to every participating member at 10:00 AM (Dhaka).
const crypto = require('crypto');

const DEF = {
  taskSms: true, offerSms: true, offerTime: '10:00', appUrl: 'sells-track.onrender.com', accountsPhone: '',
  taskTpl: 'MOAS BD: নতুন টাস্ক — "{title}"। সফটওয়্যারে লগইন করে টাস্ক চেক করুন। {link}',
  noteTpl: 'MOAS BD: নতুন নোট — "{title}"। সফটওয়্যারে লগইন করে নোট চেক করুন। {link}',
  offerTpl: 'MOAS BD: নতুন অফার "{title}" চলছে! সফটওয়্যার খুলে আপনার অফার ও চ্যালেঞ্জ দেখে নিন। শুভকামনা! {link}',
};
const dhakaNow = () => new Date(Date.now() + 6 * 36e5);
const hm = (d) => d.toISOString().slice(11, 16);

function register(h) {
  const { route, db, calc, fail, str, isCeo, log, sms, dailyTick } = h;
  const ceoOnly = (ctx) => { if (!isCeo(ctx.user)) fail(403, 'শুধু CEO এটা করতে পারবেন'); };
  const cfg = () => ({ ...DEF, ...(calc.settings().notify || {}) });
  const fill = (tpl, o) => String(tpl || '').replace(/\{title\}/g, o.title || '').replace(/\{link\}/g, cfg().appUrl || '').replace(/\s+$/, '').trim();
  const memberPhones = (pred) => db.all('members', (m) => m.active !== false && m.phone && pred(m)).map((m) => ({ phone: m.phone, name: m.name, teamId: m.teamId }));

  async function blast(list, text, meta) {
    const seen = new Set(); let ok = 0; let failN = 0;
    for (const r of list) {
      const k = String(r.phone).replace(/\D/g, '').slice(-10); if (!k || seen.has(k)) continue; seen.add(k);
      const res = await sms.send(r.phone, text, { ...meta, client: r.name || '', teamId: r.teamId || '' }).catch((e) => ({ ok: false, error: e.message }));
      if (res && res.ok) ok++; else failN++;
    }
    return { ok, failed: failN, total: seen.size };
  }

  // ---------- tasks & notes ----------
  function taskRecipients(t) {
    const a = t.assign || {};
    if (a.type === 'member') return memberPhones((m) => m._id === a.memberId);
    if (a.type === 'team') return memberPhones((m) => m.teamId === a.teamId);
    if (a.type === 'all') { const list = memberPhones(() => true); if (cfg().accountsPhone) list.push({ phone: cfg().accountsPhone, name: 'Accounts' }); return list; }
    if (a.type === 'accounts') return cfg().accountsPhone ? [{ phone: cfg().accountsPhone, name: 'Accounts' }] : [];
    return [];
  }
  async function onTask(t, wantSms) {
    const c = cfg();
    if (!c.taskSms || wantSms === false || !sms.ready()) return null;
    const list = taskRecipients(t); if (!list.length) return { ok: 0, total: 0 };
    const r = await blast(list, fill(t.kind === 'note' ? c.noteTpl : c.taskTpl, t), { kind: 'task', taskId: t._id });
    await db.update('tasks', t._id, { smsSent: r });
    return r;
  }

  // ---------- offer welcome ----------
  async function offerWelcome(o, force = false) {
    const c = cfg();
    if (!force && (!c.offerSms || o.welcomeSms === false || o.welcomeSentAt)) return null;
    const teams = new Set((o.teamIds || []).length ? o.teamIds : db.all('teams', (t) => t.kind === 'sales' && t.active !== false).map((t) => t._id));
    const r = await blast(memberPhones((m) => teams.has(m.teamId)), fill(c.offerTpl, o), { kind: 'offer', offerId: o._id });
    await db.update('offers', o._id, { welcomeSentAt: new Date().toISOString(), welcomeResult: r });
    console.log('[offer-sms]', o.title, r);
    return r;
  }
  async function tick() {
    const c = cfg(); if (!c.offerSms || !sms.ready()) return;
    const now = Date.now(); const d = dhakaNow(); const today = d.toISOString().slice(0, 10);
    for (const o of db.all('offers', (x) => !x.cancelled && !x.welcomeSentAt && x.welcomeSms !== false && Date.parse(x.startAt) <= now && Date.parse(x.endAt) > now)) {
      const startDay = new Date(Date.parse(o.startAt) + 6 * 36e5).toISOString().slice(0, 10);
      // 10 AM on the first day; an offer that starts later in the day (or was missed) goes out right away
      if (hm(d) >= c.offerTime || startDay < today || Date.parse(o.startAt) > Date.parse(`${startDay}T${c.offerTime}:00+06:00`)) await offerWelcome(o);
    }
  }
  let busy = false;
  setInterval(async () => { if (busy) return; busy = true; try { await tick(); } catch (e) { console.warn('[notify]', e.message); } finally { busy = false; } }, 60000);

  // ---------- routes ----------
  route('GET', '/api/notify', async (ctx) => {
    ceoOnly(ctx);
    const teams = db.all('teams', (t) => t.active !== false && t.kind !== 'ceo');
    return { ...cfg(), smsReady: sms.ready(), members: db.all('members', (m) => m.active !== false && teams.some((t) => t._id === m.teamId)).map((m) => ({ _id: m._id, name: m.name, teamId: m.teamId, phone: m.phone || '' })) };
  });
  route('PUT', '/api/notify', async (ctx) => {
    ceoOnly(ctx);
    const b = ctx.body; const c = cfg();
    if (b.accountsPhone && !sms.bdNumber(b.accountsPhone)) fail(400, 'Accounts-এর ফোন নাম্বার ঠিক নয়');
    const next = {
      ...c, taskSms: !!b.taskSms, offerSms: !!b.offerSms,
      offerTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(b.offerTime || '') ? b.offerTime : c.offerTime,
      appUrl: str(b.appUrl != null ? b.appUrl : c.appUrl, 80), accountsPhone: str(b.accountsPhone != null ? b.accountsPhone : c.accountsPhone, 20),
      taskTpl: str(b.taskTpl, 300) || DEF.taskTpl, noteTpl: str(b.noteTpl, 300) || DEF.noteTpl, offerTpl: str(b.offerTpl, 300) || DEF.offerTpl,
    };
    await db.update('settings', 'main', { notify: next });
    // member phones (one save for everyone)
    let n = 0;
    for (const x of Array.isArray(b.phones) ? b.phones : []) {
      const m = db.get('members', x._id); if (!m) continue;
      const p = str(x.phone, 20);
      if (p && !sms.bdNumber(p)) fail(400, `${m.name}-এর ফোন নাম্বার ঠিক নয়: ${p}`);
      if ((m.phone || '') !== p) { await db.update('members', m._id, { phone: p }); n++; }
    }
    await log(ctx, 'update', 'settings', 'main', `SMS নোটিফিকেশন সেটিংস আপডেট${n ? ` · ${n}জনের ফোন` : ''}`);
    return { ok: true, phonesUpdated: n };
  });
  route('POST', '/api/offers/:id/welcome-sms', async (ctx) => {
    ceoOnly(ctx);
    if (!sms.ready()) fail(400, 'SMS চালু নেই — সেটিংস থেকে SMS চালু করুন');
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    return offerWelcome(o, true);
  });
  // outside scheduler (cron-job.org) can call this every 10–15 min: keeps the server awake and runs the timed SMS
  route('GET', '/api/cron/tick', async (ctx) => {
    const t = (calc.settings().dailySms || {}).token;
    if (!t || String(ctx.query.key || '').length !== t.length || !crypto.timingSafeEqual(Buffer.from(String(ctx.query.key)), Buffer.from(t))) fail(403, 'key ঠিক নয়');
    await tick(); if (dailyTick) await dailyTick();
    return { ok: true };
  }, { public: true });

  return { onTask, tick };
}
module.exports = { register };

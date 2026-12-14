'use strict';
// (1) Daily sales summary SMS to the CEO at night (default 23:58 Dhaka).
// (2) Awards — Employee of the Month, Team of the Month, best in each team, service champions, lead / follow-up / new-client champions.
const crypto = require('crypto');

const dhakaNow = () => new Date(Date.now() + 6 * 36e5); // read with getUTC*
const hm = (d) => `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
const money = (n) => '৳' + Math.round(n || 0).toLocaleString('en-IN');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MON_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const AWARDS_START = '2026-12'; // awards & hall of fame count from December 2026 (earlier months were demo data)
const dhakaDay = (iso) => new Date(Date.parse(iso) + 6 * 36e5).toISOString().slice(0, 10);

function register(h) {
  const { route, db, calc, fail, str, isCeo, log, sms } = h;
  const ceoOnly = (ctx) => { if (!isCeo(ctx.user)) fail(403, 'শুধু CEO এটা করতে পারবেন'); };
  const cfg = () => ({ on: false, phones: '', time: '23:58', month: true, ...(calc.settings().dailySms || {}) });
  const workTeams = () => db.all('teams', (t) => t.kind !== 'ceo' && t.active !== false);

  // ================= DAILY SMS =================
  function summaryText(day, late = false) {
    const rows = calc.realizedIn(day, day, null);
    const by = {}; let total = 0; const salesSet = new Set();
    rows.forEach((r) => { by[r.v.teamId] = (by[r.v.teamId] || 0) + r.amount; total += r.amount; if (r.amount > 0) salesSet.add(r.v._id); });
    const teams = db.all('teams', (t) => t.active !== false && (t.kind === 'sales' || by[t._id]));
    const list = teams.map((t) => ({ name: String(t.name).replace(/^Team\s+/i, ''), amt: Math.round(by[t._id] || 0) })).sort((a, b) => b.amt - a.amt);
    const [y, m, d] = day.split('-');
    const lines = [`MOAS BD · ${Number(d)} ${MON[Number(m) - 1]} সেলস রিপোর্ট${late ? ' (গতকালের)' : ''}`, `${late ? 'সেদিন' : 'আজ'} মোট: ${money(total)} (${salesSet.size}টা সেল)`, ''];
    list.forEach((t, i) => lines.push(`${i + 1}. ${t.name}: ${money(t.amt)}`));
    if (cfg().month) {
      const mTot = calc.realizedIn(`${y}-${m}-01`, day, null).reduce((a, r) => a + r.amount, 0);
      lines.push('', `${MON_BN[Number(m) - 1]} মাসে মোট: ${money(mTot)}`);
    }
    return lines.join('\n');
  }
  async function sendSummary(day, why = 'auto') {
    const c = cfg();
    const phones = String(c.phones || '').split(/[,\s]+/).filter(Boolean);
    if (!phones.length) return { ok: false, error: 'ফোন নাম্বার দেওয়া হয়নি' };
    const text = summaryText(day, why === 'late');
    const out = [];
    for (const p of phones) out.push({ to: p, ...(await sms.send(p, text, { kind: why === 'test' ? 'test' : 'summary', client: 'CEO সারাংশ' })) });
    const ok = out.some((x) => x.ok);
    if (why !== 'test') await db.update('settings', 'main', { dailySms: { ...c, lastSent: day, lastAt: new Date().toISOString(), lastOk: ok } });
    return { ok, text, results: out };
  }
  // check every 30s; sends once per day at/after the set time (needs the server to be awake then)
  let busy = false;
  // Render's free plan puts the server to sleep, so at night it may not be awake. If the night's SMS was missed,
  // it is sent as soon as the server wakes up the next day (marked "গতকালের"), so no day is ever skipped.
  async function dailyTick() {
    const c = cfg(); if (!c.on || busy) return { ok: false, error: c.on ? 'busy' : 'বন্ধ আছে' };
    const now = dhakaNow(); const day = now.toISOString().slice(0, 10);
    const y = new Date(now); y.setUTCDate(y.getUTCDate() - 1); const yest = y.toISOString().slice(0, 10);
    let target = null; let why = 'auto';
    if (hm(now) >= (c.time || '23:58') && c.lastSent !== day) target = day;
    else if ((c.lastSent || '') < yest && (!c.onSince || c.onSince <= yest)) { target = yest; why = 'late'; }
    if (!target) return { ok: true, already: true };
    busy = true;
    try { const r = await sendSummary(target, why); console.log('[daily-sms]', target, why, r.ok ? 'sent' : r.error || 'failed'); return { ok: r.ok, day: target, late: why === 'late' }; } catch (e) { console.warn('[daily-sms]', e.message); return { ok: false, error: e.message }; } finally { busy = false; }
  }
  setTimeout(dailyTick, 15000); // right after a wake-up
  setInterval(dailyTick, 30000);

  route('GET', '/api/daily-sms', async (ctx) => {
    ceoOnly(ctx);
    const c = cfg();
    if (!c.token) { c.token = crypto.randomBytes(12).toString('hex'); await db.update('settings', 'main', { dailySms: c }); }
    return { ...c, preview: summaryText(dhakaNow().toISOString().slice(0, 10)) };
  });
  route('PUT', '/api/daily-sms', async (ctx) => {
    ceoOnly(ctx);
    const b = ctx.body; const c = cfg();
    const phones = String(b.phones || '').split(/[,\s]+/).filter(Boolean).map((p) => sms.bdNumber(p) ? p.trim() : fail(400, `ফোন নাম্বার ঠিক নয়: ${p}`)).join(', ');
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || '') ? b.time : c.time;
    const next = { ...c, on: !!b.on, phones, time, month: b.month !== false };
    if (next.on && !c.on) next.onSince = dhakaNow().toISOString().slice(0, 10); // no catch-up for days before it was turned on
    if (next.on && !phones) fail(400, 'ফোন নাম্বার দিন');
    await db.update('settings', 'main', { dailySms: next });
    await log(ctx, 'update', 'settings', 'main', `প্রতিদিনের সারাংশ SMS ${next.on ? 'চালু' : 'বন্ধ'} (${time})`);
    return next;
  });
  route('POST', '/api/daily-sms/test', async (ctx) => { ceoOnly(ctx); return sendSummary(dhakaNow().toISOString().slice(0, 10), 'test'); });
  // Backup trigger for a free outside scheduler (e.g. cron-job.org) in case the server was asleep at that time
  route('GET', '/api/cron/daily-sms', async (ctx) => {
    const c = cfg();
    if (!c.token || String(ctx.query.key || '') !== c.token) fail(403, 'key ঠিক নয়');
    return dailyTick();
  }, { public: true });

  // ================= AWARDS =================
  const CATS = {
    employee: 'Employee of the Month', team: 'Team of the Month', teamStar: 'Employee of the Team', service: 'Service Champion',
    lead: 'Lead Champion', newClient: 'New Client Hunter', followup: 'Follow-up Star',
  };
  function awards(month) {
    const [from, to] = [month + '-01', month + '-' + String(calc.daysInMonth(month)).padStart(2, '0')];
    const teams = workTeams(); const teamIds = new Set(teams.map((t) => t._id));
    const members = db.all('members', (m) => teamIds.has(m.teamId) && m.active !== false);
    const mem = Object.fromEntries(members.map((m) => [m._id, m]));
    const tm = Object.fromEntries(teams.map((t) => [t._id, t]));
    const msales = {}; const tsales = {}; const svc = {}; // svc[serviceId][memberId]
    const firstSale = {}; db.all('sales', (x) => x.status !== 'cancelled').forEach((x) => { if (!firstSale[x.clientId] || x.date < firstSale[x.clientId]) firstSale[x.clientId] = x.date; });
    const nc = {}; const ncSeen = new Set();
    calc.realizedIn(from, to, null).forEach((r) => {
      const v = r.v; if (!teamIds.has(v.teamId)) return;
      tsales[v.teamId] = (tsales[v.teamId] || 0) + r.amount;
      let shares = calc.memberShares(v);
      if (!shares) { const ms = members.filter((m) => m.teamId === v.teamId); shares = ms.map((m) => ({ memberId: m._id, share: 1 / (ms.length || 1) })); }
      const gross = (v.items || []).reduce((a, it) => a + (Number(it.price) || 0), 0);
      shares.forEach(({ memberId, share }) => {
        if (!mem[memberId]) return;
        msales[memberId] = (msales[memberId] || 0) + r.amount * share;
        (v.items || []).forEach((it) => { if (!it.serviceId || !gross) return; const w = (Number(it.price) || 0) / gross; svc[it.serviceId] = svc[it.serviceId] || {}; svc[it.serviceId][memberId] = (svc[it.serviceId][memberId] || 0) + r.amount * share * w; });
      });
      if (r.amount > 0 && firstSale[v.clientId] >= from && !ncSeen.has(v.clientId)) {
        ncSeen.add(v.clientId);
        const top = shares.slice().sort((a, b) => b.share - a.share)[0];
        if (top && mem[top.memberId]) nc[top.memberId] = (nc[top.memberId] || 0) + 1;
      }
    });
    const inMonth = (iso) => { const d = iso ? dhakaDay(iso) : ''; return d >= from && d <= to; };
    const leads = {}; db.all('leads', (l) => l.memberId && mem[l.memberId] && inMonth(l.createdAt) && l.name && l.phone).forEach((l) => { leads[l.memberId] = (leads[l.memberId] || 0) + 1; });
    const fus = {}; db.all('followups', (f) => f.memberId && mem[f.memberId] && f.status === 'valid' && inMonth(f.createdAt)).forEach((f) => { fus[f.memberId] = (fus[f.memberId] || 0) + 1; });

    const person = (id, value, unit) => { const m = mem[id]; const t = tm[m.teamId] || {}; return { id, name: m.name, photo: m.photo || '', team: t.name || '', color: t.color || '#64748B', value: Math.round(value), unit }; };
    const top = (obj, unit, n = 3) => Object.entries(obj).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([id, v]) => person(id, v, unit));
    // Shared teams (e.g. Team Alpha) are never split — they compete as one entry under the team name.
    const ent = {};
    Object.entries(msales).forEach(([id, v]) => { const t = tm[mem[id].teamId] || {}; const k = t.mode === 'shared' ? 'team:' + t._id : id; ent[k] = (ent[k] || 0) + v; });
    const employee = Object.entries(ent).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => {
      if (!k.startsWith('team:')) return person(k, v, 'tk');
      const t = tm[k.slice(5)];
      return { id: k, name: t.name, photo: '', team: members.filter((m) => m.teamId === t._id).map((m) => m.name).join(' · '), color: t.color || '#64748B', value: Math.round(v), unit: 'tk', shared: true };
    });
    const out = {
      month,
      employee,
      team: Object.entries(tsales).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, v]) => ({ id, name: tm[id].name, color: tm[id].color || '#64748B', value: Math.round(v), unit: 'tk', members: members.filter((m) => m.teamId === id).map((m) => m.name) })),
      teamStar: teams.map((t) => { const best = top(Object.fromEntries(Object.entries(msales).filter(([id]) => mem[id].teamId === t._id)), 'tk', 3); return { teamId: t._id, team: t.name, color: t.color || '#64748B', list: best }; }).filter((x) => x.list.length),
      service: Object.entries(svc).map(([sid, o]) => { const s = db.get('services', sid) || {}; const list = top(o, 'tk', 3); return { serviceId: sid, service: s.name || '?', total: Math.round(Object.values(o).reduce((a, x) => a + x, 0)), list }; }).filter((x) => x.list.length).sort((a, b) => b.total - a.total).slice(0, 8),
      lead: top(leads, 'n'), newClient: top(nc, 'n'), followup: top(fus, 'n'),
      rewards: (calc.settings().awards || {}).rewards || {},
      cats: CATS,
    };
    return out;
  }
  route('GET', '/api/awards', async (ctx) => {
    const month = /^\d{4}-\d{2}$/.test(ctx.query.month || '') ? ctx.query.month : calc.today().slice(0, 7);
    const out = month < AWARDS_START ? { ...awards(month), employee: [], team: [], notStarted: true } : awards(month);
    // hall of fame: winners of the 6 months before (only from AWARDS_START on)
    out.history = calc.lastMonths(month, 7).filter((m) => m < month && m >= AWARDS_START).reverse().slice(0, 6).map((m) => { const a = awards(m); return { month: m, employee: a.employee[0] || null, team: a.team[0] || null }; }).filter((x) => x.employee || x.team);
    return out;
  });
  route('PUT', '/api/awards/rewards', async (ctx) => {
    ceoOnly(ctx);
    const r = {}; Object.keys(CATS).forEach((k) => { r[k] = str(ctx.body[k], 120); });
    const a = calc.settings().awards || {};
    await db.update('settings', 'main', { awards: { ...a, rewards: r } });
    return r;
  });
  return { summaryText, dailyTick };
}
module.exports = { register };

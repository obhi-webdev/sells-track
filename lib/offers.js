'use strict';
// Offers & challenges: the CEO runs time-boxed sales challenges (daily / weekly / monthly).
// Everyone sees a live board while an offer runs; when it ends the results stay as history.
// Also holds the lead-room follow-ups (conversation screenshots the CEO verifies).

const DAY = 864e5;
const dhakaDate = (iso) => new Date(new Date(iso).getTime() + 6 * 36e5).toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString();

// ---------- default rules = the 24h Dhamaka challenge ----------
const DEFAULT_RULES = {
  A: { tiers: [[100000, 1000], [150000, 2000], [200000, 3000]], stepEvery: 5000, stepBonus: 200 },
  B: { tiers: [[50000, 500], [100000, 1200]], stepEvery: 10000, stepBonus: 500 },
  followup: 5,
  lead: { basic: 1, link: 2 },
  newClient: [[1, 50], [5, 300], [10, 700], [20, 1500]],
};

const DHAMAKA_DETAILS = `## চ্যালেঞ্জ ০১ — সেলস ইনসেনটিভ
> চারটি টিম আলোচনা করে Option A অথবা Option B — যেকোনো একটি বেছে নেবে। একসাথে দুটি অপশন নেওয়া যাবে না।
- **Option A — United Team Challenge:** 4 Teams. 1 Target. Unlimited Rewards. চার টিমের মোট সেলসের ওপর বোনাস। বোনাসটা চার টিমের সম্মিলিত, আলাদা টিমের নয়।
- **Option B — Individual Team Challenge:** Your Team. Your Target. Your Reward. প্রত্যেক টিম নিজের সেলস অনুযায়ী বোনাস পাবে।
- Option B-তে ৳১,০৯,৯৯৯ সেল হলেও অতিরিক্ত বোনাস হবে না — অতিরিক্ত বোনাসের জন্য ৳১,১০,০০০ পূর্ণ করতে হবে।

## চ্যালেঞ্জ ০২ — ক্লায়েন্ট ফলো-আপ
> Reconnect. Rebuild. Reactivate. পুরাতন ও নিষ্ক্রিয় ক্লায়েন্টদের সাথে আবার যোগাযোগ।
### কারা গণ্য হবে
- পুরাতন ক্লায়েন্ট, যারা এখন আমাদের সাথে কাজ করছেন না
- আগে সার্ভিস নিয়েছেন কিন্তু পরে নিষ্ক্রিয় হয়ে গেছেন
- আগে যোগাযোগ করেছেন কিন্তু সার্ভিস নেননি
- আগের কথা অসম্পূর্ণ, বা দীর্ঘদিন রেসপন্স দিচ্ছেন না
### Valid Follow-up নিয়ম
1. সালাম ও প্রফেশনাল অভিবাদন দিয়ে শুরু
2. ক্লায়েন্টের বর্তমান ব্যবসার অবস্থা জানা
3. কেন এখন আমাদের সাথে কাজ করছেন না জানার চেষ্টা
4. আগের সার্ভিস নিয়ে কোনো সমস্যা/অসন্তুষ্টি থাকলে জানা
5. কী পেলে আবার কাজ করতে আগ্রহী হবেন বোঝা
6. Messenger, WhatsApp বা ফোনে অর্থবহ Two-way Conversation
### Invalid
- শুধু সালাম বা Hi/Hello পাঠানো, বা কোনো রেসপন্স না পাওয়া
- শুধু সালামের উত্তর পাওয়া, পরে কোনো আলোচনা নেই
- একই ক্লায়েন্টকে একাধিকবার গণনা, বা Active Client-এর সাধারণ কথা
> কনভারসেশনের স্ক্রিনশট লিড রুম → ফলো-আপে জমা দিন। ফোন কল হলে Call Log স্ক্রিনশট + সংক্ষিপ্ত বিবরণ। ম্যানেজমেন্ট যাচাই করে চূড়ান্ত করবে।

## চ্যালেঞ্জ ০৩ — লিড ও নাম্বার কালেকশন
> Collect More. Connect More. Earn More. সব লিড সফটওয়্যারের লিড রুমে এন্ট্রি করতে হবে।
1. নাম ও সঠিক ফোন নম্বর বাধ্যতামূলক
2. পেজের নাম অথবা পেজ লিংক থাকতে হবে
3. Valid Page Link না থাকলে প্রতি লিড ৳১, লিংকসহ সম্পূর্ণ তথ্য থাকলে ৳২
4. ভুল, ভুয়া, অসম্পূর্ণ বা Duplicate লিড গ্রহণযোগ্য নয়
5. সফটওয়্যারে আগে থেকে থাকা লিড আবার এন্ট্রি করলে ইনসেনটিভ হবে না

## চ্যালেঞ্জ ০৪ — নতুন ক্লায়েন্ট বোনাস
> New Clients. New Opportunities. Extra Rewards.
1. সম্পূর্ণ নতুন ক্লায়েন্ট হতে হবে — আগে MOAS BD থেকে সার্ভিস নেননি
2. শুধু কথা, লিড বা কনফার্মেশন নয় — Payment Received ও Onboarding নিশ্চিত হতে হবে
3. নির্ধারিত সময়ের মধ্যে সেল কনফার্ম হতে হবে; একই ক্লায়েন্ট একবারই গণ্য
> Option A বা B যেটাই হোক — এই বোনাস নিয়মিত সেলস ইনসেনটিভের অতিরিক্ত।

## শর্তাবলি
1. শুধু নির্ধারিত সময়ের মধ্যে সম্পন্ন কাজ গণ্য হবে
2. সেলস চ্যালেঞ্জে শুধু Confirmed ও Payment Received সেল গণ্য
3. একবার Option বেছে নিলে চ্যালেঞ্জ চলাকালীন পরিবর্তন করা যাবে না
4. Ad Account Sales-এর জন্য আলাদা বিশেষ পলিসি নেই
5. ফলো-আপ, লিড ও নতুন ক্লায়েন্ট ইনসেনটিভ ব্যক্তিগত পারফরম্যান্স অনুযায়ী
6. Fake Sales, Fake Conversation, Duplicate Lead বা ভুল তথ্য গ্রহণযোগ্য নয়
7. চূড়ান্ত হিসাব, বোনাস বিতরণ ও পেমেন্ট ম্যানেজমেন্টের অনুমোদন অনুযায়ী

## THE FINAL CHALLENGE
> 24 HOURS · 4 TEAMS · 4 CHALLENGES · UNLIMITED POSSIBILITIES
- প্রতিটি লিড গুরুত্বপূর্ণ, প্রতিটি ফলো-আপ একটি নতুন সুযোগ
- প্রতিটি Confirmed Sale আপনাকে নিয়ে যাবে পরের বোনাস লেভেলে
- **PUSH YOUR LIMITS. BREAK YOUR RECORDS. MAXIMIZE YOUR EARNINGS.** `;

// ---------- bonus maths ----------
function tierBonus(rule, amount) {
  const tiers = (rule.tiers || []).slice().sort((a, b) => a[0] - b[0]);
  let bonus = 0; let reached = null;
  tiers.forEach(([at, b]) => { if (amount >= at) { bonus = b; reached = at; } });
  const last = tiers[tiers.length - 1];
  let steps = 0;
  if (last && amount >= last[0] && rule.stepEvery > 0) { steps = Math.floor((amount - last[0]) / rule.stepEvery); bonus = last[1] + steps * (rule.stepBonus || 0); }
  // next milestone
  let next = null;
  const up = tiers.find(([at]) => amount < at);
  if (up) next = { at: up[0], bonus: up[1] };
  else if (last && rule.stepEvery > 0) { const at = last[0] + (steps + 1) * rule.stepEvery; next = { at, bonus: last[1] + (steps + 1) * (rule.stepBonus || 0) }; }
  return { bonus, reached, next, need: next ? Math.max(0, next.at - amount) : 0, min: tiers.length ? tiers[0][0] : 0 };
}
function countBonus(tiers, n) { let b = 0; (tiers || []).forEach(([at, x]) => { if (n >= at) b = x; }); return b; }

function register(h) {
  const { route, db, calc, fail, str, num, isCeo, isStaff, log, normPhone, phoneKey, normLink, ai } = h;
  const ceoOnly = (ctx) => { if (!isCeo(ctx.user)) fail(403, 'শুধু CEO এটা করতে পারবেন'); };

  // an offer saved with no teams (e.g. created before the teams had loaded) counts every sales team
  const teamsOf = (o) => ((o.teamIds || []).length ? o.teamIds : salesTeams().map((t) => t._id));
  const stateOf = (o, t = Date.now()) => (o.cancelled ? 'cancelled' : t < Date.parse(o.startAt) ? 'upcoming' : t >= Date.parse(o.endAt) ? 'ended' : 'live');
  const salesTeams = () => db.all('teams', (t) => t.kind === 'sales' && t.active !== false);
  const view = (o) => ({ ...o, teamIds: teamsOf(o), state: stateOf(o), now: nowIso(), teams: teamsOf(o).map((id) => { const t = db.get('teams', id) || {}; return { _id: id, name: t.name || '?', color: t.color || '#64748B' }; }) });
  const current = () => {
    const list = db.all('offers', (o) => !o.cancelled && o.published !== false);
    const live = list.filter((o) => stateOf(o) === 'live').sort((a, b) => a.endAt.localeCompare(b.endAt));
    return live[0] || null;
  };

  // ---------- one-time: the 24h Dhamaka challenge (10 Dec 2026) ----------
  const SEED_START = '2026-12-09T18:00:00.000Z';
  const isSeedTwin = (o) => o.title === '24 Hours Dhamaka Sales Challenge' && o.startAt === SEED_START;
  async function seed() {
    // the same challenge could get created twice if it ran before the database finished loading — keep one
    const twins = db.all('offers', isSeedTwin);
    if (twins.length > 1) {
      const score = (o) => (o.final ? 8 : 0) + (o.option ? 4 : 0) + (o.welcomeSentAt ? 2 : 0) + ((o.invalidLeads || []).length ? 1 : 0);
      twins.sort((a, b) => score(b) - score(a) || String(a.createdAt).localeCompare(String(b.createdAt)));
      const keep = twins[0];
      const merged = { option: keep.option || (twins.find((o) => o.option) || {}).option || null, invalidLeads: [...new Set(twins.flatMap((o) => o.invalidLeads || []))] };
      await db.update('offers', keep._id, merged);
      for (const o of twins.slice(1)) await db.remove('offers', o._id);
      console.log('[offers] removed', twins.length - 1, 'duplicate offer(s)');
    }
    // repair: the seeded challenge saved without teams
    const pick4 = ['alpha', 'beta', 'rising', 'starter'].map((c) => (db.find('teams', (t) => t.code === c) || {})._id).filter(Boolean);
    for (const o of db.all('offers', (x) => !(x.teamIds || []).length && pick4.length)) { await db.update('offers', o._id, { teamIds: isSeedTwin(o) ? pick4 : salesTeams().map((t) => t._id) }); console.log('[offers] fixed empty team list on', o.title); }
    if (db.get('settings', 'main') && (db.get('settings', 'main').offerSeeded || db.all('offers').length)) {
      if (!db.get('settings', 'main').offerSeeded) await db.update('settings', 'main', { offerSeeded: true });
      return;
    }
    const pick = ['alpha', 'beta', 'rising', 'starter'];
    const teamIds = pick.map((c) => (db.find('teams', (t) => t.code === c) || {})._id).filter(Boolean);
    await db.insert('offers', {
      title: '24 Hours Dhamaka Sales Challenge', subtitle: 'Sell More. Achieve More. Earn More!', kind: 'daily',
      startAt: SEED_START, endAt: '2026-12-10T18:00:00.000Z', poster: '/img/offers/dhamaka-24h.jpg',
      teamIds: teamIds.length ? teamIds : salesTeams().map((t) => t._id), option: null, rules: DEFAULT_RULES, details: DHAMAKA_DETAILS,
      challenges: { sales: true, followup: true, lead: true, newClient: true }, invalidLeads: [], published: true, createdBy: 'seed',
    });
    if (db.get('settings', 'main')) await db.update('settings', 'main', { offerSeeded: true });
  }
  // wait until the database has fully loaded before checking anything
  (function waitReady(n = 0) {
    if (db.ready && db.get('settings', 'main')) return void seed().catch((e) => console.warn('[offers seed]', e.message));
    if (n < 240) setTimeout(() => waitReady(n + 1), 1000);
  })();

  // ---------- live numbers ----------
  function live(o) {
    const from = dhakaDate(o.startAt); const to = dhakaDate(new Date(Date.parse(o.endAt) - 1).toISOString());
    const s = Date.parse(o.startAt); const e = Date.parse(o.endAt);
    const inWin = (iso) => { const t = Date.parse(iso || ''); return t >= s && t < e; };
    const teamIds = teamsOf(o);
    const R = { ...DEFAULT_RULES, ...(o.rules || {}) };
    const memberName = (id) => (db.get('members', id) || {}).name || '';
    const people = {}; // memberId|team:<id> → row
    const person = (teamId, memberId) => {
      const k = memberId || 'team:' + teamId;
      if (!people[k]) people[k] = { key: k, memberId: memberId || null, teamId, name: memberId ? memberName(memberId) : 'টিম (নাম ছাড়া)', leads: 0, leadsLink: 0, leadTk: 0, fuValid: 0, fuPending: 0, fuTk: 0, newClients: 0, ncTk: 0, total: 0 };
      return people[k];
    };

    // sales (money received in the window)
    const rows = calc.realizedIn(from, to, null);
    const teams = teamIds.map((id) => { const t = db.get('teams', id) || {}; return { _id: id, name: t.name || '?', color: t.color || '#64748B', sales: 0, payments: 0, newClients: 0, leads: 0, followups: 0 }; });
    const byTeam = Object.fromEntries(teams.map((t) => [t._id, t]));
    const firstSale = {};
    db.all('sales', (x) => x.status !== 'cancelled').forEach((x) => { if (!firstSale[x.clientId] || x.date < firstSale[x.clientId]) firstSale[x.clientId] = x.date; });
    const ncSeen = new Set(); const newClients = [];
    rows.forEach((r) => {
      const t = byTeam[r.v.teamId]; if (!t) return;
      t.sales += r.amount; if (r.amount > 0) t.payments += 1;
      if (r.amount > 0 && firstSale[r.v.clientId] >= from && !ncSeen.has(r.v.clientId)) {
        ncSeen.add(r.v.clientId);
        const shares = calc.memberShares(r.v) || [];
        const top = shares.slice().sort((a, b) => b.share - a.share)[0];
        const c = db.get('clients', r.v.clientId) || {};
        newClients.push({ clientId: r.v.clientId, name: c.name || c.pageName || '?', teamId: t._id, memberId: top ? top.memberId : null, memberName: top ? memberName(top.memberId) : '', date: r.date });
        t.newClients += 1; person(t._id, top ? top.memberId : null).newClients += 1;
      }
    });
    teams.forEach((t) => { t.sales = Math.round(t.sales); });
    const combined = teams.reduce((a, t) => a + t.sales, 0);

    // leads collected in the window (complete + not seen before = counted)
    const invalid = new Set(o.invalidLeads || []);
    const allLeads = db.all('leads');
    const earliest = {}; allLeads.forEach((l) => { const k = phoneKey(l.phone); if (k && (!earliest[k] || String(l.createdAt) < earliest[k])) earliest[k] = String(l.createdAt); });
    const clientBefore = {}; db.all('clients').forEach((c) => { const k = phoneKey(c.phone); if (k && (!clientBefore[k] || String(c.createdAt) < clientBefore[k])) clientBefore[k] = String(c.createdAt); });
    const leadRows = allLeads.filter((l) => teamIds.includes(l.teamId) && inWin(l.createdAt)).map((l) => {
      const k = phoneKey(l.phone);
      let why = '';
      if (invalid.has(l._id)) why = 'CEO বাতিল করেছেন';
      else if (!k || !normPhone(l.phone)) why = 'ফোন নাম্বার নেই';
      else if (!l.name) why = 'নাম নেই';
      else if (!l.pageName && !l.pageLink) why = 'পেজের নাম/লিংক নেই';
      else if (earliest[k] && earliest[k] < String(l.createdAt)) why = 'আগে থেকেই সফটওয়্যারে ছিল';
      else if (clientBefore[k] && clientBefore[k] < String(l.createdAt) && !(l.clientId && db.get('clients', l.clientId) && String(db.get('clients', l.clientId).createdAt) >= String(l.createdAt))) why = 'আগে থেকেই ক্লায়েন্ট';
      const link = !why && !!normLink(l.pageLink);
      const pay = why ? 0 : link ? R.lead.link : R.lead.basic;
      return { _id: l._id, teamId: l.teamId, memberId: l.memberId || null, memberName: l.memberId ? memberName(l.memberId) : '', name: l.name, phone: l.phone, pageName: l.pageName, pageLink: l.pageLink, at: l.createdAt, ok: !why, why, link, pay };
    });
    leadRows.forEach((r) => { const t = byTeam[r.teamId]; if (t) t.leads += r.ok ? 1 : 0; if (r.ok) { const p = person(r.teamId, r.memberId); p.leads += 1; if (r.link) p.leadsLink += 1; p.leadTk += r.pay; } });

    // follow-ups submitted in the window
    const fus = db.all('followups', (f) => teamIds.includes(f.teamId) && inWin(f.createdAt));
    fus.forEach((f) => {
      const p = person(f.teamId, f.memberId);
      if (f.status === 'valid') { p.fuValid += 1; p.fuTk += R.followup; if (byTeam[f.teamId]) byTeam[f.teamId].followups += 1; } else if (f.status === 'pending') p.fuPending += 1;
    });

    // per person totals
    Object.values(people).forEach((p) => { p.ncTk = countBonus(R.newClient, p.newClients); p.total = p.leadTk + p.fuTk + p.ncTk; });
    const A = tierBonus(R.A, combined);
    teams.forEach((t) => { t.b = tierBonus(R.B, t.sales); });
    const ranked = teams.slice().sort((a, b) => b.sales - a.sales);
    const leadsOk = leadRows.filter((r) => r.ok);
    return {
      state: stateOf(o), now: nowIso(), from, to, option: o.option || null,
      combined, A, teams: ranked, leader: ranked[0] && ranked[0].sales > 0 ? ranked[0]._id : null,
      leads: { total: leadRows.length, valid: leadsOk.length, withLink: leadsOk.filter((r) => r.link).length, tk: leadsOk.reduce((a, r) => a + r.pay, 0) },
      followups: { total: fus.length, valid: fus.filter((f) => f.status === 'valid').length, pending: fus.filter((f) => f.status === 'pending').length, tk: fus.filter((f) => f.status === 'valid').length * R.followup },
      newClients: { count: newClients.length, list: newClients },
      people: Object.values(people).sort((a, b) => b.total - a.total || b.leads - a.leads),
      leadRows, rules: R,
      bonus: { sales: o.option === 'A' ? A.bonus : o.option === 'B' ? teams.reduce((a, t) => a + t.b.bonus, 0) : null },
    };
  }

  // ---------- routes ----------
  route('GET', '/api/offers', async () => db.all('offers').map(view).sort((a, b) => b.startAt.localeCompare(a.startAt)));
  route('GET', '/api/offers/current', async () => { const o = current(); return o ? view(o) : null; });
  route('GET', '/api/offers/:id', async (ctx) => { const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি'); return view(o); });
  route('GET', '/api/offers/:id/live', async (ctx) => {
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    const out = live(o);
    if (!isStaff(ctx.user)) { // teams see the board, not other teams' contact lists
      out.leadRows = out.leadRows.filter((r) => r.teamId === ctx.user.teamId);
      out.newClients.list = out.newClients.list.map((x) => (x.teamId === ctx.user.teamId ? x : { ...x, name: '•••' }));
    }
    return out;
  });

  function fromBody(b, prev = {}) {
    const title = str(b.title, 120) || prev.title; if (!title) fail(400, 'অফারের নাম দিন');
    const startAt = b.startAt ? new Date(b.startAt).toISOString() : prev.startAt;
    const endAt = b.endAt ? new Date(b.endAt).toISOString() : prev.endAt;
    if (!startAt || !endAt || isNaN(Date.parse(startAt)) || isNaN(Date.parse(endAt))) fail(400, 'শুরু ও শেষের সময় দিন');
    if (Date.parse(endAt) <= Date.parse(startAt)) fail(400, 'শেষের সময় শুরুর পরে হতে হবে');
    const teamIds = Array.isArray(b.teamIds) ? b.teamIds.filter((id) => db.get('teams', id)) : prev.teamIds || [];
    if (!teamIds.length) fail(400, 'অন্তত একটা টিম বাছাই করুন');
    const tiers = (v, def) => { if (!Array.isArray(v)) return def; const out = v.map((x) => [num(x[0]), num(x[1])]).filter((x) => x[0] > 0 && x[1] >= 0).sort((a, c) => a[0] - c[0]); return out.length ? out : def; };
    const r = b.rules || {}; const pr = prev.rules || DEFAULT_RULES;
    const rules = {
      A: { tiers: tiers(r.A && r.A.tiers, pr.A.tiers), stepEvery: r.A ? num(r.A.stepEvery) : pr.A.stepEvery, stepBonus: r.A ? num(r.A.stepBonus) : pr.A.stepBonus },
      B: { tiers: tiers(r.B && r.B.tiers, pr.B.tiers), stepEvery: r.B ? num(r.B.stepEvery) : pr.B.stepEvery, stepBonus: r.B ? num(r.B.stepBonus) : pr.B.stepBonus },
      followup: r.followup != null ? num(r.followup) : pr.followup,
      lead: r.lead ? { basic: num(r.lead.basic), link: num(r.lead.link) } : pr.lead,
      newClient: tiers(r.newClient, pr.newClient),
    };
    const ch = b.challenges || prev.challenges || {};
    return {
      title, subtitle: str(b.subtitle != null ? b.subtitle : prev.subtitle, 200), kind: ['daily', 'weekly', 'monthly', 'custom'].includes(b.kind) ? b.kind : prev.kind || 'custom',
      startAt, endAt, poster: str(b.poster != null ? b.poster : prev.poster, 300), teamIds, rules,
      details: str(b.details != null ? b.details : prev.details, 20000),
      challenges: { sales: ch.sales !== false, followup: ch.followup !== false, lead: ch.lead !== false, newClient: ch.newClient !== false },
      published: b.published != null ? !!b.published : prev.published !== false,
      welcomeSms: b.welcomeSms != null ? !!b.welcomeSms : prev.welcomeSms !== false,
    };
  }
  route('POST', '/api/offers', async (ctx) => {
    ceoOnly(ctx);
    const d = await db.insert('offers', { ...fromBody(ctx.body), option: null, invalidLeads: [], createdBy: ctx.user._id });
    await log(ctx, 'create', 'offer', d._id, `নতুন অফার: ${d.title}`);
    return view(d);
  });
  route('GET', '/api/offers-template', async (ctx) => { ceoOnly(ctx); return { rules: DEFAULT_RULES, details: DHAMAKA_DETAILS, teams: salesTeams().map((t) => t._id) }; });
  route('PUT', '/api/offers/:id', async (ctx) => {
    ceoOnly(ctx);
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    const d = await db.update('offers', o._id, fromBody(ctx.body, o));
    await log(ctx, 'update', 'offer', o._id, `অফার আপডেট: ${d.title}`);
    return view(d);
  });
  route('POST', '/api/offers/:id/end', async (ctx) => {
    ceoOnly(ctx);
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    const d = await db.update('offers', o._id, { endAt: nowIso() < o.endAt ? nowIso() : o.endAt, endedEarly: true });
    await log(ctx, 'update', 'offer', o._id, `অফার শেষ করা হয়েছে: ${o.title}`);
    return view(d);
  });
  route('DELETE', '/api/offers/:id', async (ctx) => {
    ceoOnly(ctx);
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    await db.remove('offers', o._id);
    await log(ctx, 'delete', 'offer', o._id, `অফার মুছে ফেলা: ${o.title}`);
    return { ok: true };
  });
  // Option A / B — the first pick locks it for everyone (CEO can change or reset)
  route('POST', '/api/offers/:id/option', async (ctx) => {
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    const opt = ctx.body.option === 'A' || ctx.body.option === 'B' ? ctx.body.option : ctx.body.option === null && isCeo(ctx.user) ? null : fail(400, 'Option A বা B বাছাই করুন');
    if (ctx.user.role === 'accounts') fail(403, 'অনুমতি নেই');
    if (!isCeo(ctx.user)) {
      if (!teamsOf(o).includes(ctx.user.teamId)) fail(403, 'আপনার টিম এই চ্যালেঞ্জে নেই');
      if (o.option) fail(409, `Option ${o.option} আগেই বাছাই করা হয়েছে — পরিবর্তন করা যাবে না`);
      if (stateOf(o) === 'ended') fail(400, 'অফার শেষ হয়ে গেছে');
    }
    const team = ctx.user.teamId ? db.get('teams', ctx.user.teamId) : null;
    const d = await db.update('offers', o._id, { option: opt, optionAt: opt ? nowIso() : null, optionBy: opt ? (team ? team.name : 'CEO') : null });
    await log(ctx, 'update', 'offer', o._id, opt ? `${o.title}: Option ${opt} বাছাই (${d.optionBy})` : `${o.title}: অপশন রিসেট`);
    return view(d);
  });
  route('POST', '/api/offers/:id/lead/:leadId', async (ctx) => {
    ceoOnly(ctx);
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    const set = new Set(o.invalidLeads || []);
    if (ctx.body.invalid) set.add(ctx.params.leadId); else set.delete(ctx.params.leadId);
    await db.update('offers', o._id, { invalidLeads: [...set] });
    return { ok: true };
  });

  // ---------- final report: CEO locks the numbers, then marks each payout as paid ----------
  function snapshot(o) {
    const L = live(o);
    const teamName = (id) => (db.get('teams', id) || {}).name || '';
    const payouts = L.people.filter((p) => p.total > 0).map((p) => ({ key: p.key, kind: 'person', name: p.name, teamId: p.teamId, teamName: teamName(p.teamId), leads: p.leads, leadsLink: p.leadsLink, leadTk: p.leadTk, fuValid: p.fuValid, fuTk: p.fuTk, newClients: p.newClients, ncTk: p.ncTk, amount: p.total, paid: false }));
    if (o.option === 'A' && L.A.bonus > 0) payouts.unshift({ key: 'salesA', kind: 'team', name: 'United সেলস বোনাস (৪ টিম মিলে)', teamId: null, teamName: teamsOf(o).map(teamName).join(', '), amount: L.A.bonus, paid: false });
    if (o.option === 'B') L.teams.filter((t) => t.b.bonus > 0).forEach((t) => payouts.unshift({ key: 'salesB:' + t._id, kind: 'team', name: `${t.name} — টিম সেলস বোনাস`, teamId: t._id, teamName: t.name, amount: t.b.bonus, paid: false }));
    return {
      at: nowIso(), option: o.option || null, combined: L.combined, A: L.A, teams: L.teams.map((t) => ({ _id: t._id, name: t.name, color: t.color, sales: t.sales, payments: t.payments, bonus: t.b.bonus, newClients: t.newClients, leads: t.leads, followups: t.followups })),
      leads: L.leads, followups: L.followups, newClients: L.newClients, payouts, total: payouts.reduce((a, x) => a + x.amount, 0),
    };
  }
  route('GET', '/api/offers/:id/report', async (ctx) => {
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    if (o.final) return { offer: view(o), report: o.final, final: true };
    if (!isStaff(ctx.user)) fail(403, 'রিপোর্ট এখনো চূড়ান্ত হয়নি');
    return { offer: view(o), report: snapshot(o), final: false };
  });
  route('POST', '/api/offers/:id/finalize', async (ctx) => {
    ceoOnly(ctx);
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    if (ctx.body.undo) { await db.update('offers', o._id, { final: null }); await log(ctx, 'update', 'offer', o._id, `${o.title}: চূড়ান্ত রিপোর্ট বাতিল`); return { ok: true }; }
    const fin = { ...snapshot(o), by: ctx.user.name || 'CEO' };
    await db.update('offers', o._id, { final: fin });
    await log(ctx, 'update', 'offer', o._id, `${o.title}: চূড়ান্ত রিপোর্ট — মোট ইনসেনটিভ ৳${fin.total}`);
    return fin;
  });
  route('POST', '/api/offers/:id/payout', async (ctx) => {
    ceoOnly(ctx);
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    if (!o.final) fail(400, 'আগে রিপোর্ট চূড়ান্ত করুন');
    const keys = Array.isArray(ctx.body.keys) ? ctx.body.keys : [ctx.body.key];
    const payouts = o.final.payouts.map((x) => (keys.includes(x.key) ? { ...x, paid: !!ctx.body.paid, paidAt: ctx.body.paid ? nowIso() : null } : x));
    await db.update('offers', o._id, { final: { ...o.final, payouts } });
    return { ok: true, payouts };
  });

  // ================= FOLLOW-UPS (screenshots) =================
  const fuView = (f) => ({ ...f, teamName: (db.get('teams', f.teamId) || {}).name || '', memberName: f.memberId ? (db.get('members', f.memberId) || {}).name || '' : '' });
  route('GET', '/api/followups', async (ctx) => {
    const u = ctx.user;
    const teamId = u.role === 'team' ? u.teamId : str(ctx.query.teamId, 40) || null;
    const status = str(ctx.query.status, 20);
    let list = db.all('followups', (f) => (!teamId || f.teamId === teamId) && (!status || f.status === status));
    if (ctx.query.offerId) { const o = db.get('offers', ctx.query.offerId); if (o) list = list.filter((f) => f.createdAt >= o.startAt && f.createdAt < o.endAt); }
    return list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 500).map(fuView);
  });
  route('GET', '/api/followups/:id/shot', async (ctx) => {
    const f = db.get('followups', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (ctx.user.role === 'team' && f.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
    const b = await db.blobGet(f.shotId); if (!b) fail(404, 'স্ক্রিনশট পাওয়া যায়নি');
    return { dataUrl: `data:${b.type};base64,${b.data}` };
  });
  // AI read of a conversation screenshot (falls back to the browser's OCR when no AI key)
  route('POST', '/api/followups/scan', async (ctx) => {
    if (!ai || !ai.aiProvider()) return { ai: false };
    const prompt = `This is a screenshot of a business conversation (WhatsApp, Facebook Messenger, or a phone call log) from a Bangladeshi digital marketing agency (MOAS BD) following up with an old client. Return ONLY JSON:
{"phones":["client phone numbers visible, Bangladeshi format 01XXXXXXXXX or +country"],"name":"client / contact name shown at the top"|null,"pageName":"business or Facebook page name if visible"|null,"channel":"whatsapp"|"messenger"|"call"|"other","twoWay":true|false,"clientReplies":number,"summary":"one short Bangla sentence: what was discussed"}
twoWay = true only if the client replied with more than a greeting (a real back-and-forth). Do not invent numbers.`;
    const d = await ai.aiImageJson(String(ctx.body.dataUrl || ''), prompt, 'followup-scan');
    if (!d) return { ai: false, busy: true };
    const phones = [...new Set((Array.isArray(d.phones) ? d.phones : []).map((p) => normPhone(p)).filter(Boolean))].slice(0, 5);
    return { ai: true, phones, name: str(d.name, 120), pageName: str(d.pageName, 160), channel: ['whatsapp', 'messenger', 'call'].includes(d.channel) ? d.channel : 'other', twoWay: !!d.twoWay, clientReplies: num(d.clientReplies), summary: str(d.summary, 300) };
  });
  route('POST', '/api/followups', async (ctx) => {
    const u = ctx.user; const b = ctx.body;
    if (u.role === 'accounts') fail(403, 'অনুমতি নেই');
    const teamId = u.role === 'team' ? u.teamId : (db.get('teams', b.teamId) ? b.teamId : fail(400, 'টিম দিন'));
    let memberId = b.memberId || null;
    if (memberId) { const m = db.get('members', memberId); if (!m || m.teamId !== teamId) fail(400, 'মেম্বার এই টিমের নয়'); }
    const phone = normPhone(b.phone); if (!phone) fail(400, 'ক্লায়েন্টের ফোন নাম্বার দিন');
    const m = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(String(b.dataUrl || ''));
    if (!m) fail(400, 'কনভারসেশনের স্ক্রিনশট দিন');
    if (Buffer.byteLength(m[2], 'base64') > 2.5 * 1024 * 1024) fail(400, 'ছবি অনেক বড় (২.৫MB এর কম)');
    // same client counted once: no second follow-up for this number within 30 days
    const k = phoneKey(phone); const since = new Date(Date.now() - 30 * DAY).toISOString();
    const dup = db.find('followups', (f) => phoneKey(f.phone) === k && f.status !== 'invalid' && f.createdAt >= since);
    if (dup) fail(409, `${phone} — এই ক্লায়েন্টের ফলো-আপ আগেই জমা হয়েছে (${(db.get('teams', dup.teamId) || {}).name || ''})`);
    const shotId = db.newId();
    await db.blobPut(shotId, { type: m[1].toLowerCase(), data: m[2], owner: u._id, at: nowIso() });
    const lead = db.find('leads', (l) => phoneKey(l.phone) === k);
    const client = db.find('clients', (c) => phoneKey(c.phone) === k);
    const d = await db.insert('followups', {
      teamId, memberId, phone, name: str(b.name, 120), pageName: str(b.pageName, 160), channel: ['whatsapp', 'messenger', 'call', 'other'].includes(b.channel) ? b.channel : 'other',
      note: str(b.note, 1000), aiSummary: str(b.aiSummary, 300), aiTwoWay: b.aiTwoWay == null ? null : !!b.aiTwoWay,
      shotId, status: 'pending', by: u._id, byName: u.name || u.username, leadId: lead ? lead._id : null, clientId: client ? client._id : null,
    });
    // keep the lead's talk history in step
    if (lead && (b.note || b.aiSummary)) {
      await db.update('leads', lead._id, { logs: [...(lead.logs || []), { at: nowIso(), date: calc.today(), text: '🔁 ফলো-আপ: ' + str(b.note || b.aiSummary, 600), by: u.name || u.username }].slice(-100), lastContact: calc.today() });
    }
    await log(ctx, 'create', 'followup', d._id, `ফলো-আপ জমা: ${phone}`);
    return fuView(d);
  });
  route('PUT', '/api/followups/:id', async (ctx) => {
    const f = db.get('followups', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    const u = ctx.user; const b = ctx.body; const patch = {};
    if (b.status) {
      ceoOnly(ctx);
      if (!['pending', 'valid', 'invalid'].includes(b.status)) fail(400, 'স্ট্যাটাস ঠিক নয়');
      Object.assign(patch, { status: b.status, reviewNote: str(b.reviewNote, 300), reviewedBy: u.name || u.username, reviewedAt: nowIso() });
    } else {
      if (u.role === 'team' && f.teamId !== u.teamId) fail(403, 'অনুমতি নেই');
      if (!isCeo(u) && f.status !== 'pending') fail(400, 'যাচাই হয়ে গেছে — এডিট করা যাবে না');
      if (b.phone != null) { const p = normPhone(b.phone); if (!p) fail(400, 'ফোন নাম্বার ঠিক নয়'); patch.phone = p; }
      ['name', 'pageName', 'note'].forEach((x) => { if (b[x] != null) patch[x] = str(b[x], x === 'note' ? 1000 : 160); });
      if (b.memberId !== undefined) { if (b.memberId) { const m = db.get('members', b.memberId); if (!m || m.teamId !== f.teamId) fail(400, 'মেম্বার এই টিমের নয়'); } patch.memberId = b.memberId || null; }
    }
    return fuView(await db.update('followups', f._id, patch));
  });
  route('DELETE', '/api/followups/:id', async (ctx) => {
    const f = db.get('followups', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
    if (!isCeo(ctx.user) && (ctx.user.role !== 'team' || f.teamId !== ctx.user.teamId || f.status !== 'pending')) fail(403, 'অনুমতি নেই');
    await db.remove('followups', f._id);
    return { ok: true };
  });

  const brief = () => { const o = current(); return o ? { _id: o._id, title: o.title, endAt: o.endAt, startAt: o.startAt, poster: o.poster } : null; };
  const pendingFollowups = () => db.all('followups', (f) => f.status === 'pending').length;
  // ---------- results to everyone: inbox notice per team + SMS per person ----------
  // what one team login should see from a finalised offer
  function teamResult(o, teamId) {
    const f = o.final; if (!f) return null;
    const people = f.payouts.filter((x) => x.kind === 'person' && x.teamId === teamId);
    const teamBonus = f.payouts.filter((x) => x.kind === 'team' && x.teamId === teamId).reduce((a, x) => a + x.amount, 0);
    const united = f.payouts.find((x) => x.key === 'salesA');
    const t = (f.teams || []).find((x) => x._id === teamId);
    return { people, teamBonus, united: united ? united.amount : 0, sales: t ? t.sales : 0, total: people.reduce((a, x) => a + x.amount, 0) + teamBonus };
  }
  function inbox(user) {
    const since = new Date(Date.now() - 14 * DAY).toISOString(); const out = [];
    db.all('offers', (o) => o.final && o.final.at >= since).forEach((o) => {
      if (user.role === 'team') {
        if (!teamsOf(o).includes(user.teamId)) return;
        const r = teamResult(o, user.teamId);
        const parts = r.people.map((p) => `${p.name} ৳${p.amount.toLocaleString('en-IN')}`);
        if (r.teamBonus) parts.push(`টিম বোনাস ৳${r.teamBonus.toLocaleString('en-IN')}`);
        if (r.united) parts.push(`United বোনাস ৳${r.united.toLocaleString('en-IN')} (৪ টিম মিলে)`);
        out.push({ type: 'reward', text: `🎉 ${o.title} — ফলাফল: ${parts.length ? parts.join(', ') : 'এবার কোনো ইনসেনটিভ হয়নি, পরের বার!'} · আপনার টিমের সেল ৳${r.sales.toLocaleString('en-IN')}`, link: `#/offer-report/${o._id}` });
      } else {
        const paid = o.final.payouts.filter((x) => x.paid).length;
        out.push({ type: 'reward', text: `${o.title} — মোট ইনসেনটিভ ৳${o.final.total.toLocaleString('en-IN')} · ${paid}/${o.final.payouts.length} পেইড`, link: `#/offer-report/${o._id}` });
      }
    });
    return out;
  }
  // SMS to every person with their own amount (team-level bonuses go to each member of that team)
  async function smsResults(o, sms) {
    const f = o.final; if (!f) fail(400, 'আগে রিপোর্ট চূড়ান্ত করুন');
    const fmt = (n) => '৳' + Math.round(n).toLocaleString('en-IN');
    const teamsIn = teamsOf(o);
    const msgs = new Map(); // phone → {name, lines[]}
    const add = (m, line) => { if (!m || !m.phone || m.active === false) return; const k = String(m.phone).replace(/\D/g, '').slice(-10); if (!msgs.has(k)) msgs.set(k, { phone: m.phone, name: m.name, lines: [] }); msgs.get(k).lines.push(line); };
    const membersOf = (teamId) => db.all('members', (m) => m.teamId === teamId);
    f.payouts.forEach((x) => {
      if (x.kind === 'person' && x.key && !x.key.startsWith('team:')) {
        const bits = [x.leadTk ? `লিড ${fmt(x.leadTk)}` : '', x.fuTk ? `ফলো-আপ ${fmt(x.fuTk)}` : '', x.ncTk ? `নতুন ক্লায়েন্ট ${fmt(x.ncTk)}` : ''].filter(Boolean).join(', ');
        add(db.get('members', x.key), `আপনার ইনসেনটিভ ${fmt(x.amount)}${bits ? ` (${bits})` : ''}`);
      } else if (x.kind === 'person') membersOf(x.teamId).forEach((m) => add(m, `টিমের ইনসেনটিভ ${fmt(x.amount)}`));
      else if (x.key === 'salesA') teamsIn.forEach((tid) => membersOf(tid).forEach((m) => add(m, `৪ টিম মিলে United বোনাস ${fmt(x.amount)}`)));
      else membersOf(x.teamId).forEach((m) => add(m, `টিম সেলস বোনাস ${fmt(x.amount)}`));
    });
    // everyone who took part hears the result, even with ৳0
    teamsIn.forEach((tid) => membersOf(tid).forEach((m) => { if (m.phone && m.active !== false) { const k = String(m.phone).replace(/\D/g, '').slice(-10); if (!msgs.has(k)) msgs.set(k, { phone: m.phone, name: m.name, lines: [] }); } }));
    let ok = 0; let failed = 0;
    for (const v of msgs.values()) {
      const text = v.lines.length
        ? `MOAS BD: ${o.title} শেষ! অভিনন্দন ${v.name} — ${v.lines.join('; ')}। মোট সেল ${fmt(f.combined)}। বিস্তারিত সফটওয়্যারে।`
        : `MOAS BD: ${o.title} শেষ! মোট সেল ${fmt(f.combined)}। ধন্যবাদ ${v.name}, পরের চ্যালেঞ্জে আরও ভালো হবে!`;
      const r = await sms.send(v.phone, text, { kind: 'offer', offerId: o._id, client: v.name }).catch(() => ({ ok: false }));
      if (r && r.ok) ok++; else failed++;
    }
    const res = { ok, failed, total: msgs.size, at: nowIso() };
    await db.update('offers', o._id, { resultSms: res });
    return res;
  }
  route('POST', '/api/offers/:id/result-sms', async (ctx) => {
    ceoOnly(ctx);
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    if (!h.sms || !h.sms.ready()) fail(400, 'SMS চালু নেই — সেটিংস থেকে SMS চালু করুন');
    return smsResults(o, h.sms);
  });
  route('GET', '/api/offers/:id/my-result', async (ctx) => {
    const o = db.get('offers', ctx.params.id) || fail(404, 'অফার পাওয়া যায়নি');
    return ctx.user.role === 'team' ? teamResult(o, ctx.user.teamId) : null;
  });

  return { brief, live, pendingFollowups, tierBonus, inbox };
}

module.exports = { register, tierBonus, DEFAULT_RULES };

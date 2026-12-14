'use strict';
// CEO AI v2 — a Gemini "agent" that answers any question about the software's data.
// Gemini never sees the raw database and never invents numbers: it can only call the
// read-only tools below; the server computes every figure and Gemini writes the answer.
// Nothing here can create, change or delete data.
const db = require('./db');
const calc = require('./calc');
const gem = require('./gemini');
const ceoai = require('./ceoai');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pctOf = (a, b) => (b ? r2((a / b) * 100) : null);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const isMonth = (s) => /^\d{4}-\d{2}$/.test(String(s || ''));
const monthEnd = (m) => `${m}-${String(calc.daysInMonth(m)).padStart(2, '0')}`;
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayOf = (x) => String(x || '').slice(0, 10);

function win(a) {
  const t = calc.today();
  let from = isDate(a.from) ? a.from : `${t.slice(0, 7)}-01`;
  let to = isDate(a.to) ? a.to : t;
  if (to > t) to = t; if (from > to) [from, to] = [to, from];
  if (addDays(from, 800) < to) from = addDays(to, -800); // keep it bounded
  return { from, to };
}
const monthArg = (m) => (isMonth(m) ? m : calc.today().slice(0, 7));
const norm = (s) => String(s || '').toLowerCase().replace(/^team\s+/i, '').replace(/\s+/g, ' ').trim();
function findTeam(x) {
  if (!x) return null;
  const all = db.all('teams');
  return all.find((t) => t._id === x) || all.find((t) => norm(t.name) === norm(x) || norm(t.code) === norm(x))
    || all.find((t) => ceoai.phon(norm(t.name)) === ceoai.phon(norm(x))) || null;
}
function findMember(x) {
  if (!x) return null;
  const all = db.all('members');
  return all.find((m) => m._id === x) || all.find((m) => norm(m.name) === norm(x)) || all.find((m) => ceoai.phon(m.name) === ceoai.phon(x)) || null;
}
function findClient(x) {
  if (!x) return null;
  const all = db.all('clients'); const q = norm(x);
  return all.find((c) => c._id === x) || all.find((c) => norm(c.name) === q || norm(c.pageName) === q)
    || all.find((c) => norm(c.name).includes(q) || norm(c.pageName).includes(q) || (q.length > 5 && String(c.phone || '').includes(q))) || null;
}
const teamName = (id) => (db.get('teams', id) || {}).name || '';
const clientName = (id) => { const c = db.get('clients', id); return c ? c.name || c.pageName || '' : ''; };
const LOCK = 'LOCKED (CEO must unlock profit with the eye button / password first)';

// ---------------- tools ----------------
const TOOLS = {
  sales_summary: {
    desc: 'Headline numbers for a date range, for the whole agency or one team or one member: sales (cash received, refunds subtracted), number of sales, average sale, collected, due, profit, profit margin %, ad dollars sold, refunds, new clients, new leads. Use for totals, averages, "how much", profit %, comparisons (call twice for two periods).',
    params: { from: 'date', to: 'date', team: 'string', member: 'string' },
    run(a, c) {
      const w = win(a); const t = findTeam(a.team); const m = findMember(a.member);
      const subject = m ? { type: 'member', id: m._id, teamId: m.teamId, name: m.name } : t ? { type: 'team', id: t._id, name: t.name } : null;
      const v = ceoai.compute(w, subject);
      const note = m && (db.get('teams', m.teamId) || {}).mode === 'shared' ? `${m.name}'s team is a shared team: sales are not split per person, so member numbers may be 0. Use the team instead.` : undefined;
      return {
        period: w, subject: subject ? subject.name : 'whole agency', note,
        sales: r2(v.sales), salesCount: v.count, averageSale: v.count ? r2(v.sales / v.count) : 0, collected: r2(v.collected), due: r2(v.due),
        profit: c.profit ? r2(v.profit) : LOCK, profitMarginPct: c.profit ? pctOf(v.profit, v.sales) : LOCK,
        adDollarsSold: r2(v.usd), refunds: r2(v.refund), newClients: v.newClients, newLeads: subject && subject.type === 'member' ? undefined : v.leads,
      };
    },
  },
  breakdown: {
    desc: 'Split sales for a date range by team, member, client, service, day or month (ranked). Includes profit and margin per row when unlocked.',
    params: { from: 'date', to: 'date', by: 'team|member|client|service|day|month', team: 'string', top: 'number' },
    run(a, c) {
      const w = win(a); const by = String(a.by || 'team'); const top = Math.min(50, Math.max(1, Number(a.top) || 15));
      const t = findTeam(a.team);
      if (by === 'team' || by === 'member') {
        const subs = by === 'team' ? db.all('teams', (x) => x.active !== false).map((x) => ({ type: 'team', id: x._id, name: x.name }))
          : db.all('members', (x) => x.active !== false && (!t || x.teamId === t._id)).map((x) => ({ type: 'member', id: x._id, name: x.name, teamId: x.teamId }));
        const rows = subs.map((s) => { const v = ceoai.compute(w, s); return { name: s.name, team: s.teamId ? teamName(s.teamId) : undefined, sales: r2(v.sales), count: v.count, newClients: v.newClients, profit: c.profit ? r2(v.profit) : undefined, marginPct: c.profit ? pctOf(v.profit, v.sales) : undefined }; })
          .sort((x, y) => y.sales - x.sales);
        return { period: w, by, rows: rows.slice(0, top), note: by === 'member' ? 'Shared teams do not split sales per person; those members show 0.' : undefined, profit: c.profit ? undefined : LOCK };
      }
      const real = calc.realizedIn(w.from, w.to, t ? t._id : null);
      const agg = {};
      const add = (k, amt, pr) => { agg[k] = agg[k] || { sales: 0, profit: 0 }; agg[k].sales += amt; agg[k].profit += pr; };
      real.forEach((x) => {
        if (by === 'client') add(clientName(x.v.clientId) || '—', x.amount, x.profit);
        else if (by === 'day') add(x.date, x.amount, x.profit);
        else if (by === 'month') add(x.date.slice(0, 7), x.amount, x.profit);
        else { const items = x.v.items || []; const sum = items.reduce((s, it) => s + it.price, 0); items.forEach((it) => add(it.name, sum ? x.amount * it.price / sum : 0, sum ? x.profit * it.price / sum : 0)); }
      });
      let rows = Object.entries(agg).map(([name, o]) => ({ name, sales: r2(o.sales), profit: c.profit ? r2(o.profit) : undefined, marginPct: c.profit ? pctOf(o.profit, o.sales) : undefined }));
      rows = by === 'day' || by === 'month' ? rows.sort((x, y) => x.name.localeCompare(y.name)) : rows.sort((x, y) => y.sales - x.sales).slice(0, top);
      return { period: w, by, team: t ? t.name : undefined, rows, profit: c.profit ? undefined : LOCK };
    },
  },
  list_sales: {
    desc: 'List individual sales (invoices) in a date range, newest first. Filter by team, client or service name.',
    params: { from: 'date', to: 'date', team: 'string', client: 'string', service: 'string', limit: 'number' },
    run(a, c) {
      const w = win(a); const t = findTeam(a.team); const cl = a.client ? findClient(a.client) : null; const svc = norm(a.service);
      if (a.client && !cl) return { error: `No client matching "${a.client}"` };
      const list = db.all('sales', (s) => s.date >= w.from && s.date <= w.to && (!t || s.teamId === t._id) && (!cl || s.clientId === cl._id))
        .map(calc.saleView).filter((v) => !svc || (v.items || []).some((it) => norm(it.name).includes(svc) || norm(it.category).includes(svc)))
        .sort((x, y) => y.date.localeCompare(x.date));
      const lim = Math.min(40, Math.max(1, Number(a.limit) || 15));
      return {
        period: w, total: list.length, shown: Math.min(lim, list.length),
        sales: list.slice(0, lim).map((v) => ({ date: v.date, no: v.no || v.invoiceNo || undefined, client: clientName(v.clientId), team: teamName(v.teamId), services: (v.items || []).map((it) => it.name).join(', '), amount: r2(v.net), paid: r2(v.paid), due: r2(v.due), status: v.status || 'active', profit: c.profit ? r2(v.profit) : undefined, marginPct: c.profit ? r2(v.margin) : undefined })),
      };
    },
  },
  clients: {
    desc: 'Find clients or rank them: by total spent ("spent"), most recent purchase ("recent"), or longest without buying ("inactive"). Optional search text (name, page or phone). Shows lifetime totals, first and last purchase, team.',
    params: { query: 'string', sortBy: 'spent|recent|inactive', team: 'string', limit: 'number' },
    run(a) {
      const t = findTeam(a.team); const q = norm(a.query);
      const agg = {};
      db.all('sales', (s) => s.status !== 'cancelled').forEach((s) => {
        const v = calc.saleView(s); const o = agg[s.clientId] = agg[s.clientId] || { spent: 0, count: 0, first: s.date, last: s.date };
        o.spent += v.paid - (v.refunded || 0); o.count++; if (s.date < o.first) o.first = s.date; if (s.date > o.last) o.last = s.date;
      });
      let list = db.all('clients', (c) => (!t || c.teamId === t._id) && (!q || [c.name, c.pageName, c.phone].some((x) => norm(x).includes(q))))
        .map((c) => ({ name: c.name, page: c.pageName || undefined, phone: c.phone || undefined, team: teamName(c.teamId), businessType: c.businessType || undefined, area: c.area || undefined, ...(agg[c._id] ? { spent: r2(agg[c._id].spent), purchases: agg[c._id].count, firstPurchase: agg[c._id].first, lastPurchase: agg[c._id].last } : { spent: 0, purchases: 0 }) }));
      const sb = a.sortBy || 'spent';
      list.sort(sb === 'recent' ? (x, y) => String(y.lastPurchase || '').localeCompare(String(x.lastPurchase || '')) : sb === 'inactive' ? (x, y) => String(x.lastPurchase || '9').localeCompare(String(y.lastPurchase || '9')) : (x, y) => y.spent - x.spent);
      if (sb === 'inactive') list = list.filter((x) => x.purchases > 0);
      return { totalClients: db.all('clients').length, matched: list.length, clients: list.slice(0, Math.min(40, Number(a.limit) || 15)) };
    },
  },
  targets: {
    desc: 'Company target and every team/member target for a month with progress %, pace and forecast, bonus due.',
    params: { month: 'month' },
    run(a) {
      const m = monthArg(a.month); const ct = calc.companyTarget(m);
      return {
        month: m, company: { target: ct.target, achieved: ct.achieved, pct: ct.pct, left: ct.left, daysElapsed: ct.elapsed, daysInMonth: ct.days, forecastAtCurrentPace: ct.forecast, neededPerDay: ct.days > ct.elapsed ? r2(ct.left / (ct.days - ct.elapsed)) : ct.left },
        teams: calc.targetsWithProgress(m).map((t) => ({ team: t.teamName, member: t.memberName || undefined, target: t.salesTarget, achieved: t.achieved, pct: t.pct, clientTarget: t.clientTarget || undefined, newClients: t.newClients, achievedAll: t.achievedAll, bonusDue: t.bonusDue || undefined })),
      };
    },
  },
  leaderboard: {
    desc: 'Live team race / ranking for a month and who has held #1 and for how many days.',
    params: { month: 'month' },
    run(a) { const d = calc.leaderboard(monthArg(a.month)); return { month: monthArg(a.month), leader: d.leader ? { name: d.leader.name, days: d.leader.days } : null, rows: (d.rows || []).map((r) => ({ rank: r.rank, team: r.name, sales: r.sales, sharePct: r.pct })), history: (d.history || []).map((h) => ({ team: h.name, days: h.days })) }; },
  },
  leads: {
    desc: 'Leads (lead room) created in a date range: count by stage (new, talking, proposal, won, lost), by team and source, conversion rate, top lost reasons, overdue next follow-ups.',
    params: { from: 'date', to: 'date', team: 'string' },
    run(a) {
      const w = win(a); const t = findTeam(a.team); const today = calc.today();
      const all = db.all('leads', (l) => (!t || l.teamId === t._id));
      const list = all.filter((l) => dayOf(l.createdAt) >= w.from && dayOf(l.createdAt) <= w.to);
      const count = (arr, k) => arr.reduce((o, x) => { const v = (typeof k === 'function' ? k(x) : x[k]) || '—'; o[v] = (o[v] || 0) + 1; return o; }, {});
      const won = list.filter((l) => l.stage === 'won').length;
      return {
        period: w, total: list.length, byStage: count(list, 'stage'), byTeam: count(list, (l) => teamName(l.teamId)), bySource: count(list, 'source'),
        conversionPct: pctOf(won, list.length), lostReasons: count(list.filter((l) => l.stage === 'lost'), 'lostReason'),
        openLeadsAllTime: all.filter((l) => !['won', 'lost'].includes(l.stage)).length,
        overdueFollowUps: all.filter((l) => !['won', 'lost'].includes(l.stage) && isDate(l.nextFollowUp) && l.nextFollowUp < today).length,
        dueToday: all.filter((l) => !['won', 'lost'].includes(l.stage) && l.nextFollowUp === today).length,
      };
    },
  },
  followups: {
    desc: 'Follow-up submissions (screenshots of client conversations) in a date range: count by status (pending/valid/invalid), team, member and channel.',
    params: { from: 'date', to: 'date', team: 'string' },
    run(a) {
      const w = win(a); const t = findTeam(a.team);
      const list = db.all('followups', (f) => (!t || f.teamId === t._id) && dayOf(f.createdAt) >= w.from && dayOf(f.createdAt) <= w.to);
      const count = (k) => list.reduce((o, x) => { const v = k(x) || '—'; o[v] = (o[v] || 0) + 1; return o; }, {});
      return { period: w, total: list.length, byStatus: count((f) => f.status), byTeam: count((f) => teamName(f.teamId)), byMember: count((f) => (db.get('members', f.memberId) || {}).name || f.byName), byChannel: count((f) => f.channel) };
    },
  },
  money_in: {
    desc: 'Payments received in a date range split by payment method / bank account, plus how much is verified.',
    params: { from: 'date', to: 'date', team: 'string' },
    run(a) {
      const w = win(a); const t = findTeam(a.team);
      const pays = db.all('payments', (p) => p.date >= w.from && p.date <= w.to && (!t || p.teamId === t._id));
      const by = {}; pays.forEach((p) => { by[p.method || '—'] = r2((by[p.method || '—'] || 0) + p.amount); });
      return { period: w, total: r2(pays.reduce((s, p) => s + p.amount, 0)), verified: r2(pays.filter((p) => p.verified).reduce((s, p) => s + p.amount, 0)), count: pays.length, byMethod: by };
    },
  },
  refunds: {
    desc: 'Refunds requested in a date range with status, amount, reason, client and team.',
    params: { from: 'date', to: 'date' },
    run(a) {
      const w = win(a);
      const list = db.all('refunds', (r) => dayOf(r.createdAt) >= w.from && dayOf(r.createdAt) <= w.to);
      return { period: w, total: r2(list.reduce((s, r) => s + r.amount, 0)), count: list.length, list: list.slice(0, 30).map((r) => { const s = db.get('sales', r.saleId) || {}; return { date: dayOf(r.createdAt), amount: r.amount, status: r.status, reason: r.reason || r.reasonType, client: clientName(s.clientId), team: teamName(r.teamId) }; }) };
    },
  },
  ad_dollars: {
    desc: 'Facebook ad dollars sold in a month, by vendor, with the taka cost.',
    params: { month: 'month' },
    run(a, c) { const u = calc.vendorUsage(monthArg(a.month)); return { month: monthArg(a.month), byVendor: Object.entries(u).map(([vendor, o]) => ({ vendor, usd: o.usd, costTaka: c.profit ? o.cost : undefined })), totalUsd: r2(Object.values(u).reduce((s, o) => s + o.usd, 0)) }; },
  },
  expenses: {
    desc: 'Company expenses (from the expense section) in a date range: total and by category, payee/vendor and payment method. Salary is included only when profit is unlocked.',
    params: { from: 'date', to: 'date' },
    run(a, c) {
      const w = win(a);
      const list = db.all('expenses', (e) => e.status === 'approved' && e.date >= w.from && e.date <= w.to && (c.profit || e.kind !== 'salary'));
      const by = (k) => Object.entries(list.reduce((o, e) => { const v = k(e) || '—'; o[v] = (o[v] || 0) + e.paisa; return o; }, {})).map(([name, p]) => ({ name, amount: r2(p / 100) })).sort((x, y) => y.amount - x.amount).slice(0, 15);
      return { period: w, total: r2(list.reduce((s, e) => s + e.paisa, 0) / 100), count: list.length, byCategory: by((e) => e.categoryName), byPayee: by((e) => e.vendorName || e.payee), byMethod: by((e) => e.method), salary: c.profit ? undefined : LOCK };
    },
  },
  offers: {
    desc: 'Sales offers / challenges: title, type, start and end time, whether running now.',
    params: {},
    run() { const now = new Date().toISOString(); return { offers: db.all('offers').sort((x, y) => String(y.startAt).localeCompare(String(x.startAt))).slice(0, 10).map((o) => ({ title: o.title, kind: o.kind, startAt: o.startAt, endAt: o.endAt, running: o.startAt <= now && o.endAt >= now, ended: o.endAt < now })) }; },
  },
  tasks: {
    desc: 'Open tasks and notes (task list): title, who, due date, done or not.',
    params: { includeDone: 'boolean' },
    run(a) {
      const open = (t) => (t.assignees || []).some((x) => x.status !== 'done');
      return { tasks: db.all('tasks', (t) => a.includeDone || open(t)).sort((x, y) => String(x.dueDate || '9').localeCompare(String(y.dueDate || '9'))).slice(0, 40).map((t) => ({ title: t.title, kind: t.kind, priority: t.priority, due: t.dueDate || undefined, by: t.creatorName, assignees: (t.assignees || []).map((x) => `${(db.get('members', x.memberId) || {}).name || teamName(x.teamId) || (db.get('users', x.userId) || {}).name || ''}: ${x.status}`).join(', ') })) };
    },
  },
  recent_activity: {
    desc: 'The latest actions in the software (who added a sale, payment, lead, edit, approval ...).',
    params: { limit: 'number', team: 'string' },
    run(a) { const t = findTeam(a.team); return { activity: db.all('activity', (x) => !t || x.teamId === t._id).sort((x, y) => String(y.at || y.createdAt).localeCompare(String(x.at || x.createdAt))).slice(0, Math.min(40, Number(a.limit) || 15)).map((x) => ({ at: x.at || x.createdAt, who: x.who, what: x.summary })) }; },
  },
};

// Gemini function declarations (OpenAPI subset).
function declarations() {
  const typeOf = (t) => {
    if (t === 'number') return { type: 'NUMBER' };
    if (t === 'boolean') return { type: 'BOOLEAN' };
    if (t === 'date') return { type: 'STRING', description: 'YYYY-MM-DD' };
    if (t === 'month') return { type: 'STRING', description: 'YYYY-MM' };
    if (t.includes('|')) return { type: 'STRING', enum: t.split('|') };
    return { type: 'STRING' };
  };
  return Object.entries(TOOLS).map(([name, t]) => {
    const props = Object.fromEntries(Object.entries(t.params).map(([k, v]) => [k, typeOf(v)]));
    return { name, description: t.desc, ...(Object.keys(props).length ? { parameters: { type: 'OBJECT', properties: props } } : {}) };
  });
}

function systemPrompt(c) {
  const t = calc.today(); const s = calc.settings();
  const teams = db.all('teams', (x) => x.active !== false).map((x) => `${x.name} (${x.mode === 'shared' ? 'shared team: sales not split per member' : 'individual'})`).join('; ');
  const members = db.all('members', (x) => x.active !== false).map((m) => `${m.name} → ${teamName(m.teamId)}${m.designation ? ' (' + m.designation + ')' : ''}`).join('; ');
  const services = db.all('services', (x) => x.active !== false).map((x) => `${x.name} [${x.category}]`).join('; ');
  return `You are "CEO AI", the private business assistant inside MOAS BD's Sales Track software (a Bangladeshi digital marketing agency). You talk only to the CEO.
Today is ${t} (Asia/Dhaka). This month = ${t.slice(0, 7)}-01 to ${t}. Currency is Bangladeshi Taka, write it as ৳ with thousands separators (৳1,25,000 style is fine).
DATA RULES
- Get every number from the tools. Never guess, estimate or invent a figure, name or date. If the tools return nothing, say so plainly.
- Call as many tools as needed (several in one turn is fine). For comparisons call the same tool for each period.
- "Sales" = cash received in the period (refunds subtracted); "invoiced" is the billed amount. Profit = sales minus the service's direct cost (ad dollars, panel, materials). Margin % = profit / sales.
- Average profit % for a period = total profit / total sales of that period (from sales_summary.profitMarginPct). You may also compute simple averages from tool rows yourself; show the formula briefly.
- If a value says LOCKED, tell the CEO to unlock profit with the lock/eye button (password) and give everything else.
- If asked what you can do or what you know, briefly list the areas you can answer (sales, profit & margin, teams/members, clients, targets, team race, leads, follow-ups, payments by account, refunds, ad dollars, expenses, offers, tasks, recent activity) with 2-3 example questions. Do not call tools for that.
- Prefer one round of tool calls: request all the tools you need at once.
- You cannot change anything in the software. If asked to add/edit/delete, explain where in the software to do it.
- Resolve names across scripts (নাফি = Nafi, আলফা = Alpha). If a name is ambiguous, ask a short question.
TEAMS: ${teams || '—'}
MEMBERS: ${members || '—'}
SERVICES: ${services || '—'}
Payment methods: ${(s.paymentMethods || []).join(', ')}
ANSWER STYLE
- Reply in the CEO's language (Bangla, Banglish or English); default Bangla. Short and clear, mobile friendly.
- Lead with the direct answer in one line with the key number in **bold**. Then up to a few bullets or a small markdown table (| a | b |) when comparing.
- Mention the period you used. Add one short insight or next step only when it is genuinely useful.
${c.profit ? '' : 'NOTE: profit is currently locked for this session.'}`;
}

const MAX_ROUNDS = 7;
let noThinkCfg = false; // set once if this model rejects thinkingConfig
async function ask(question, history, c) {
  const contents = [];
  (Array.isArray(history) ? history : []).slice(-12).forEach((h) => {
    const text = String(h && h.text || '').slice(0, 2000); if (!text) return;
    contents.push({ role: h.role === 'model' ? 'model' : 'user', parts: [{ text }] });
  });
  while (contents.length && contents[0].role !== 'user') contents.shift();
  contents.push({ role: 'user', parts: [{ text: String(question).slice(0, 1500) }] });
  const used = []; let model = '';
  const started = Date.now();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (Date.now() - started > 80000) break;
    const body = (think) => ({
      systemInstruction: { parts: [{ text: systemPrompt(c) }] },
      contents, tools: [{ functionDeclarations: declarations() }],
      // Thinking tokens count toward maxOutputTokens, so keep it roomy; "low" thinking keeps answers fast.
      generationConfig: { temperature: 0.2, maxOutputTokens: 8192, ...(think ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) },
    });
    let res;
    try { res = await gem.generate(body(noThinkCfg !== true), { timeout: 45000 }); }
    catch (e) { if (e.status === 400 && /think/i.test(e.message) && noThinkCfg !== true) { noThinkCfg = true; res = await gem.generate(body(false), { timeout: 45000 }); } else throw e; }
    const { json, model: m } = res;
    model = m;
    const cand = (json.candidates || [])[0];
    const parts = (cand && cand.content && cand.content.parts) || [];
    const calls = parts.filter((p) => p.functionCall);
    if (!calls.length) {
      const text = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
      if (!text) throw new Error(cand && cand.finishReason ? `AI উত্তর দেয়নি (${cand.finishReason})` : 'AI উত্তর দেয়নি');
      return { mode: 'agent', text, tools: used, model, profitLocked: !c.profit };
    }
    contents.push({ role: 'model', parts }); // keep as-is (thought signatures)
    const responses = calls.map(({ functionCall: fc }) => {
      const tool = TOOLS[fc.name]; let result;
      try { result = tool ? tool.run(fc.args || {}, c) : { error: 'unknown tool' }; } catch (e) { result = { error: String(e.message || e).slice(0, 200) }; }
      used.push(fc.name);
      return { functionResponse: { name: fc.name, response: { result: JSON.parse(JSON.stringify(result)) } } };
    });
    contents.push({ role: 'user', parts: responses });
  }
  throw new Error('AI অনেক সময় নিচ্ছে — প্রশ্নটা একটু নির্দিষ্ট করে আবার করুন');
}

module.exports = { ask, TOOLS, declarations, systemPrompt };

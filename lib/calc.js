'use strict';
// All money maths lives here, on the server. Teams never receive cost/profit.
const db = require('./db');

const monthOf = (date) => String(date || '').slice(0, 7);
// Local business day (Bangladesh = UTC+6 by default).
const OFFSET_MIN = Number(process.env.TZ_OFFSET_MIN || 360);
const localNow = () => new Date(Date.now() + OFFSET_MIN * 60e3);
const today = (plusDays = 0) => new Date(localNow().getTime() + plusDays * 864e5).toISOString().slice(0, 10);
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

function settings() {
  return db.get('settings', 'main') || {};
}

function prevMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 2, 1));
  return d.toISOString().slice(0, 7);
}
function daysInMonth(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}
function lastMonths(m, n) {
  const out = [m];
  while (out.length < n) out.unshift(prevMonth(out[0]));
  return out;
}

function vendorRateOn(vendorId, date) {
  const v = db.get('vendors', vendorId);
  if (!v || !v.rates || !v.rates.length) return 0;
  const sorted = [...v.rates].sort((a, b) => a.from.localeCompare(b.from));
  let rate = sorted[0].rate;
  for (const r of sorted) if (r.from <= date) rate = r.rate;
  return Number(rate) || 0;
}

// Build priced items from what the user entered. Server decides cost.
// Fixed-price service cost: either a flat ৳ amount, or a profit % set by the CEO
// (web dev 70% profit → cost is 30% of whatever price the team agreed; page makeover 100% → cost 0).
function fixedCost(svc, price) {
  if (svc.costMode === 'pct') {
    const pp = Math.max(0, Math.min(100, Number(svc.profitPct) || 0));
    return round(price * (100 - pp) / 100);
  }
  return round(svc.standardCost);
}
function priceItems(rawItems, date, prevItems) {
  const s = settings();
  const clientRate = Number(s.clientRate) || 160;
  return (rawItems || []).map((it, i) => {
    const svc = db.get('services', it.serviceId);
    if (!svc) throw new Error('সার্ভিস পাওয়া যায়নি');
    const prev = (prevItems || [])[i];
    if (svc.pricing === 'usd') {
      const usd = round(it.usd);
      if (!(usd > 0)) throw new Error(`${svc.name}: ডলার অ্যামাউন্ট দিন`);
      if (!db.get('vendors', it.vendorId)) throw new Error(`${svc.name}: ভ্যান্ডর বাছাই করুন`);
      // Keep the original rates when nothing money-related changed.
      const same = prev && prev.serviceId === it.serviceId && prev.vendorId === it.vendorId && prev.usd === usd;
      const vRate = same ? prev.vendorRate : vendorRateOn(it.vendorId, date);
      // Optional special rate for a client (unlocked in the form). Default stays the settings rate.
      const hasOvr = it.clientRate != null && it.clientRate !== '' && Number(it.clientRate) > 0;
      const ovr = hasOvr ? round(it.clientRate) : null;
      if (hasOvr && !(ovr >= 100 && ovr <= 300)) throw new Error(`${svc.name}: বিশেষ রেট ৳100–৳300 এর মধ্যে দিন`);
      const cRate = hasOvr ? ovr : (same ? prev.clientRate : clientRate);
      return {
        serviceId: svc._id, name: svc.name, category: svc.category, pricing: 'usd',
        usd, vendorId: it.vendorId, vendorRate: vRate, clientRate: cRate,
        ...(cRate !== clientRate ? { rateOverride: true } : {}),
        price: round(usd * cRate), cost: round(usd * vRate), note: it.note || '',
      };
    }
    if (svc.pricing === 'usd_custom') {
      // Ad-account dollars: rate is agreed per client, typed by the employee.
      const usd = round(it.usd);
      const cRate = round(it.clientRate);
      if (!(usd > 0)) throw new Error(`${svc.name}: ডলার অ্যামাউন্ট দিন`);
      if (!(cRate >= 50 && cRate <= 500)) throw new Error(`${svc.name}: ক্লায়েন্ট রেট (৳/$) দিন`);
      if (!db.get('vendors', it.vendorId)) throw new Error(`${svc.name}: ভ্যান্ডর বাছাই করুন`);
      const same = prev && prev.serviceId === it.serviceId && prev.vendorId === it.vendorId && prev.usd === usd;
      const vRate = same ? prev.vendorRate : vendorRateOn(it.vendorId, date);
      return {
        serviceId: svc._id, name: svc.name, category: svc.category, pricing: 'usd_custom',
        usd, vendorId: it.vendorId, vendorRate: vRate, clientRate: cRate,
        price: round(usd * cRate), cost: round(usd * vRate), note: it.note || '',
      };
    }
    if (svc.pricing === 'unit') {
      // Likes / followers / reviews: quantity × price per pack. Buy rate comes from the chosen panel.
      const qty = round(it.qty);
      const per = Number(svc.per) > 0 ? Number(svc.per) : 1;
      if (!(qty > 0)) throw new Error(`${svc.name}: কতগুলো (${svc.unit || 'পরিমাণ'}) দিন`);
      const unitRate = round(it.unitRate != null && it.unitRate !== '' ? it.unitRate : svc.price);
      if (!(unitRate > 0)) throw new Error(`${svc.name}: প্রতি ${per} ${svc.unit || ''}-এর দাম দিন`);
      const srcs = svc.sources || [];
      const src = srcs.find((x) => x._id === it.sourceId) || (srcs.length === 1 ? srcs[0] : null);
      if (srcs.length > 1 && !src) throw new Error(`${svc.name}: কোন প্যানেল থেকে নেবেন বাছাই করুন`);
      const same = prev && prev.serviceId === it.serviceId && prev.sourceId === (src ? src._id : '') && prev.qty === qty;
      const buyRate = same && prev.buyRate != null ? prev.buyRate : (src ? Number(src.rate) || 0 : 0);
      return {
        serviceId: svc._id, name: svc.name, category: svc.category, pricing: 'unit',
        qty, unit: svc.unit || '', per, unitRate, sourceId: src ? src._id : '', sourceName: src ? src.name : '', buyRate,
        price: round((qty / per) * unitRate), cost: round((qty / per) * buyRate), note: it.note || '',
      };
    }
    const price = round(it.price);
    if (!(price > 0)) throw new Error(`${svc.name}: দাম দিন`);
    const same = prev && prev.serviceId === it.serviceId && prev.price === price;
    return {
      serviceId: svc._id, name: svc.name, category: svc.category, pricing: 'fixed',
      price, cost: same && prev.cost != null ? prev.cost : fixedCost(svc, price), note: it.note || '',
    };
  });
}

function bandFor(marginPct) {
  const s = settings();
  const b = s.bands || { low: 5, high: 15 };
  if (marginPct == null || !isFinite(marginPct)) return 'na';
  if (marginPct < b.low) return 'low';
  if (marginPct <= b.high) return 'good';
  return 'excellent';
}

// Full computed view of one sale (CEO shape).
function saleView(sale) {
  const pays = db.all('payments', (p) => p.saleId === sale._id);
  const refs = db.all('refunds', (r) => r.saleId === sale._id);
  const gross = round((sale.items || []).reduce((a, it) => a + it.price, 0));
  const total = round(Math.max(0, gross - (Number(sale.discount) || 0)));
  const cost = round((sale.items || []).reduce((a, it) => a + (it.cost || 0), 0));
  const paid = round(pays.reduce((a, p) => a + p.amount, 0));
  const verified = round(pays.filter((p) => p.verified).reduce((a, p) => a + p.amount, 0));
  const refunded = round(refs.filter((r) => r.status === 'approved' || r.status === 'paid').reduce((a, r) => a + r.amount, 0));
  const net = round(total - refunded);
  // A refund cancels the matching part of the cost only for unspent dollars, so profit uses net revenue
  // minus cost scaled by the share of the sale that stayed.
  const keptShare = total > 0 ? net / total : 0;
  const netCost = round(cost * keptShare);
  const profit = round(net - netCost);
  const margin = net > 0 ? round((profit / net) * 100) : (total > 0 ? round(((total - cost) / total) * 100) : null);
  const due = sale.status === 'refunded' ? 0 : round(Math.max(0, total - paid));
  const usd = round((sale.items || []).reduce((a, it) => a + (it.usd || 0), 0));
  return {
    ...sale, gross, total, cost, netCost, paid, verified, refunded, net, profit, margin, band: bandFor(margin), due, usd,
    payments: pays.sort((a, b) => a.date.localeCompare(b.date)),
    refunds: refs,
  };
}

const HIDDEN_ITEM = ['vendorRate', 'cost', 'buyRate'];
function forRole(view, role) {
  if (role === 'ceo') return view;
  const out = { ...view };
  delete out.cost; delete out.netCost; delete out.profit; delete out.margin;
  out.items = (view.items || []).map((it) => {
    const c = { ...it };
    HIDDEN_ITEM.forEach((k) => delete c[k]);
    return c;
  });
  return out;
}

// First month each client bought anything (any team).
function clientFirstMonths() {
  const first = {};
  db.all('sales').forEach((s) => {
    const m = monthOf(s.date);
    if (!first[s.clientId] || m < first[s.clientId]) first[s.clientId] = m;
  });
  return first;
}

function teamMembers(teamId) {
  return db.all('members', (m) => m.teamId === teamId);
}

// Share of a sale credited to each member.
function memberShares(sale) {
  const team = db.get('teams', sale.teamId);
  if (!team || team.mode === 'shared') return null; // whole team
  const splits = (sale.memberSplits || []).filter((x) => x.memberId && x.pct > 0);
  if (!splits.length) return null;
  const sum = splits.reduce((a, x) => a + Number(x.pct), 0) || 1;
  return splits.map((x) => ({ memberId: x.memberId, share: Number(x.pct) / sum }));
}

// Money actually received, dated by the payment (refunds count back on the day they were approved).
// An unpaid invoice adds nothing to sales until the client pays; it sits in "বাকি" (due) meanwhile.
function realizedIn(from, to, teamId) {
  const inWin = (d) => d >= from && d <= to;
  const cache = {};
  const view = (id) => { if (!(id in cache)) { const x = db.get('sales', id); cache[id] = x ? saleView(x) : null; } return cache[id]; };
  const out = [];
  const add = (saleId, date, amount, verified) => {
    const v = view(saleId);
    if (!v || v.status === 'cancelled' || (teamId && v.teamId !== teamId)) return;
    const ratio = v.net > 0 ? v.profit / v.net : (v.total > 0 ? (v.total - v.cost) / v.total : 1);
    out.push({ v, date, amount, verified: !!verified, profit: round(amount * ratio), cost: round(amount * (1 - ratio)) });
  };
  db.all('payments', (p) => inWin(p.date)).forEach((p) => add(p.saleId, p.date, p.amount, p.verified));
  db.all('refunds', (r) => r.status === 'approved' || r.status === 'paid').forEach((r) => {
    const d = String(r.decidedAt || r.requestedAt || '').slice(0, 10);
    if (inWin(d)) add(r.saleId, d, -r.amount, true);
  });
  return out;
}
const monthRange = (m) => [m + '-01', m + '-' + String(daysInMonth(m)).padStart(2, '0')];

function salesIn(month, teamId) {
  return db.all('sales', (s) => monthOf(s.date) === month && (!teamId || s.teamId === teamId)).map(saleView);
}

function budgetFor(month, teamId) {
  const list = db.all('budgets', (b) => b.month === month && (!teamId || b.teamId === teamId));
  const usd = round(list.reduce((a, b) => a + (Number(b.usd) || 0), 0));
  const burns = db.all('burns', (b) => b.month === month && (!teamId || b.teamId === teamId));
  const burned = round(burns.reduce((a, b) => a + (Number(b.usd) || 0), 0));
  return { usd, burned, left: round(usd - burned), pct: usd > 0 ? round((burned / usd) * 100) : 0, burns };
}

// Target achievement counts verified money only (minus refunds).
function achievement(month, teamId, memberId) {
  let sum = 0; let clients = new Set();
  const first = clientFirstMonths();
  salesIn(month, teamId).forEach((v) => {
    const got = Math.max(0, v.verified - v.refunded);
    let share = 1;
    if (memberId) {
      const shares = memberShares(v);
      if (shares) { const m = shares.find((x) => x.memberId === memberId); share = m ? m.share : 0; }
    }
    sum += got * share;
    if (share > 0 && first[v.clientId] === month && v.status !== 'refunded') clients.add(v.clientId);
  });
  return { amount: round(sum), newClients: clients.size };
}

function targetsWithProgress(month, teamId) {
  return db.all('targets', (t) => t.month === month && (!teamId || t.teamId === teamId)).map((t) => {
    const a = achievement(month, t.teamId, t.memberId || null);
    const pct = t.salesTarget > 0 ? round((a.amount / t.salesTarget) * 100) : 0;
    const clientOk = !(t.clientTarget > 0) || a.newClients >= t.clientTarget;
    const achieved = t.salesTarget > 0 && a.amount >= t.salesTarget && clientOk;
    const payout = db.find('bonusPayouts', (b) => b.targetId === t._id);
    const member = t.memberId ? db.get('members', t.memberId) : null;
    const team = db.get('teams', t.teamId);
    return {
      ...t, achieved: a.amount, newClients: a.newClients, pct, achievedAll: achieved,
      bonusDue: achieved ? Number(t.bonus) || 0 : 0, bonusPaid: !!(payout && payout.paid),
      memberName: member ? member.name : null, teamName: team ? team.name : '',
    };
  });
}

function pace(month, amount) {
  const t = today();
  const dim = daysInMonth(month);
  if (monthOf(t) !== month) return { elapsed: dim, days: dim, forecast: amount };
  const elapsed = Number(t.slice(8, 10));
  return { elapsed, days: dim, forecast: round((amount / Math.max(1, elapsed)) * dim) };
}

// Dashboard numbers for one team (teamId) or the whole agency (null).
function stats(month, teamId) {
  const s = settings();
  const first = clientFirstMonths();
  const cur = salesIn(month, teamId).filter((v) => v.status !== 'cancelled');
  const prev = salesIn(prevMonth(month), teamId).filter((v) => v.status !== 'cancelled');
  const sum = (list, k) => round(list.reduce((a, v) => a + (v[k] || 0), 0));
  const real = realizedIn(...monthRange(month), teamId);
  const prevReal = realizedIn(...monthRange(prevMonth(month)), teamId);
  const rsum = (list, k = 'amount') => round(list.reduce((a, x) => a + x[k], 0));
  const net = rsum(real); const prevNet = rsum(prevReal); // money received, not just invoiced
  const invoiced = sum(cur, 'net');
  const newSales = cur.filter((v) => first[v.clientId] === month);
  const newClientIds = new Set(newSales.map((v) => v.clientId));
  const allClientIds = new Set(cur.map((v) => v.clientId));
  const dim = daysInMonth(month); const pdim = daysInMonth(prevMonth(month));
  const daily = Array(dim).fill(0); const prevDaily = Array(pdim).fill(0);
  real.forEach((x) => { daily[Number(x.date.slice(8, 10)) - 1] += x.amount; });
  prevReal.forEach((x) => { prevDaily[Number(x.date.slice(8, 10)) - 1] += x.amount; });
  const cum = (arr) => { let t = 0; return arr.map((x) => round((t += x))); };
  const byService = {};
  real.forEach(({ v, amount }) => {
    const itemsSum = (v.items || []).reduce((a, it) => a + it.price, 0);
    (v.items || []).forEach((it) => {
      const k = it.category || it.name;
      byService[k] = round((byService[k] || 0) + (itemsSum > 0 ? amount * (it.price / itemsSum) : 0));
    });
  });
  const byMember = {};
  real.forEach(({ v, amount }) => {
    const shares = memberShares(v);
    if (!shares) { byMember._team = round((byMember._team || 0) + amount); return; }
    shares.forEach((x) => { byMember[x.memberId] = round((byMember[x.memberId] || 0) + amount * x.share); });
  });
  const bands = { low: 0, good: 0, excellent: 0, na: 0 };
  cur.forEach((v) => { bands[v.band] = (bands[v.band] || 0) + 1; });
  const budget = budgetFor(month, teamId);
  const rate = Number(s.clientRate) || 160;
  const newClientSales = round(real.filter((x) => first[x.v.clientId] === month).reduce((a, x) => a + x.amount, 0));
  const refunds = db.all('refunds', (r) => monthOf(r.requestedAt) === month && (!teamId || r.teamId === teamId));
  const approvedRefunds = refunds.filter((r) => r.status === 'approved' || r.status === 'paid');
  const profit = rsum(real, 'profit');
  // Retention: clients of last month who bought again this month.
  const prevClients = new Set(prev.map((v) => v.clientId));
  const retained = [...prevClients].filter((c) => allClientIds.has(c)).length;
  const t0 = today(); const in3 = today(3);
  const renewals = db.all('sales', (x) => x.endDate && x.endDate >= t0 && x.endDate <= in3 && (!teamId || x.teamId === teamId) && x.status !== 'refunded')
    .map((x) => { const c = db.get('clients', x.clientId); return { saleId: x._id, endDate: x.endDate, client: c ? c.name : '', teamId: x.teamId }; });
  const targets = targetsWithProgress(month, teamId);
  const teamTarget = teamId ? targets.find((t) => !t.memberId) || null : null;
  return {
    month,
    net, prevNet, change: prevNet > 0 ? round(((net - prevNet) / prevNet) * 100) : null,
    salesCount: cur.length, clients: allClientIds.size,
    newClients: newClientIds.size, newClientSales, returningClients: allClientIds.size - newClientIds.size,
    returningSales: round(net - newClientSales),
    due: sum(cur, 'due'), invoiced, collected: rsum(real.filter((x) => x.amount > 0)), verified: rsum(real.filter((x) => x.amount > 0 && x.verified)),
    usd: sum(cur, 'usd'),
    daily: cum(daily), prevDaily: cum(prevDaily),
    byService, byMember, bands,
    budget: { usd: budget.usd, burned: budget.burned, left: budget.left, pct: budget.pct },
    costPerClient: newClientIds.size ? round(budget.burned / newClientIds.size) : null,
    returnOnBudget: budget.burned > 0 ? round(newClientSales / (budget.burned * rate)) : null,
    refunds: { count: approvedRefunds.length, amount: round(approvedRefunds.reduce((a, r) => a + r.amount, 0)), pending: refunds.filter((r) => r.status === 'pending').length },
    refundRate: net > 0 ? round((approvedRefunds.reduce((a, r) => a + r.amount, 0) / (net + approvedRefunds.reduce((a, r) => a + r.amount, 0))) * 100) : 0,
    retention: prevClients.size ? round((retained / prevClients.size) * 100) : null,
    pace: pace(month, net),
    renewals,
    targets, teamTarget,
    // CEO-only (stripped for others)
    profit, cost: rsum(real, 'cost'), margin: net > 0 ? round((profit / net) * 100) : null,
    ...profitTiers(month, net, profit, teamId),
    band: bandFor(net > 0 ? (profit / net) * 100 : null),
  };
}

// Profit steps after gross profit — the CEO's own list, in his order:
// e.g. Operating cost (−৳) → Office savings (−10%) → Net profit (= total) → CEO share (−20%) …
// kind 'deduct' takes ৳amount or % of the running balance; kind 'total' just shows the balance there.
const STEP_KINDS = ['deduct', 'total'];
function cleanSteps(list) {
  return (Array.isArray(list) ? list : []).slice(0, 15).map((x, i) => ({
    id: String(x.id || 'st' + i + Math.random().toString(36).slice(2, 6)).slice(0, 20),
    label: String(x.label || '').trim().slice(0, 40) || (x.kind === 'total' ? 'মোট' : 'খরচ'),
    kind: STEP_KINDS.includes(x.kind) ? x.kind : 'deduct',
    mode: x.mode === 'pct' ? 'pct' : 'amount',
    value: Math.max(0, Number(x.value) || 0),
  }));
}
function profitSetup(month) {
  const s = settings();
  const m = db.get('months', month) || {};
  let steps = m.profitSteps || s.profitSteps;
  if (!steps) { // first time: start from the old "operating cost → net profit" pair
    steps = [{ id: 'opex', label: 'অপারেটিং খরচ', kind: 'deduct', mode: 'amount', value: Number(m.opex) || 0 }, { id: 'net', label: 'Net profit', kind: 'total' }];
  } else if (!m.profitSteps && m.opex != null) {
    steps = steps.map((x) => (x.id === 'opex' ? { ...x, value: Number(m.opex) || 0 } : x));
  }
  return { steps: cleanSteps(steps), opex: Number(m.opex) || 0 };
}
function profitTiers(month, net, gross, teamId) {
  if (teamId) return { grossProfit: gross, steps: [], opex: 0, netProfit: gross, netMargin: net > 0 ? round((gross / net) * 100) : null, finalProfit: gross };
  const p = profitSetup(month);
  let bal = gross; let opex = 0; let firstTotal = null;
  const steps = p.steps.map((x) => {
    if (x.kind === 'total') { if (firstTotal == null) firstTotal = bal; return { ...x, amount: round(bal), balance: round(bal) }; }
    const amt = round(x.mode === 'pct' ? Math.max(0, bal) * x.value / 100 : x.value);
    bal -= amt; if (firstTotal == null) opex += amt;
    return { ...x, amount: amt, balance: round(bal) };
  });
  const netProfit = round(firstTotal != null ? firstTotal : bal);
  return { grossProfit: gross, steps, opex: round(opex), netProfit, netMargin: net > 0 ? round((netProfit / net) * 100) : null, finalProfit: round(bal) };
}
// Company-wide monthly target everyone sees: CEO sets it, else the sum of the team targets.
function companyTarget(month) {
  const m = db.get('months', month) || {};
  const teamSum = db.all('targets', (t) => t.month === month && !t.memberId).reduce((a, t) => a + (Number(t.salesTarget) || 0), 0);
  const target = Number(m.companyTarget) > 0 ? Number(m.companyTarget) : teamSum;
  const achieved = achievement(month, null, null).amount;
  return { target: round(target), custom: Number(m.companyTarget) > 0, teamSum: round(teamSum), achieved, pct: target > 0 ? round((achieved / target) * 100) : null, left: round(Math.max(0, target - achieved)), ...pace(month, achieved) };
}

function firstSaleDates() {
  const first = {};
  db.all('sales').forEach((s) => { if (s.status === 'cancelled') return; if (!first[s.clientId] || s.date < first[s.clientId]) first[s.clientId] = s.date; });
  return first;
}
// Income for any date window (today, last 7 days ...).
function period(from, to, teamId) {
  const inWin = (d) => d >= from && d <= to;
  const sales = db.all('sales', (s) => inWin(s.date) && (!teamId || s.teamId === teamId) && s.status !== 'cancelled').map(saleView);
  const pays = db.all('payments', (p) => inWin(p.date) && (!teamId || p.teamId === teamId));
  const first = firstSaleDates();
  const days = [];
  for (let d = new Date(from + 'T00:00:00Z'); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) days.push(d.toISOString().slice(0, 10));
  const real = realizedIn(from, to, teamId);
  const daily = days.map((d) => ({
    date: d,
    sales: round(real.filter((x) => x.date === d).reduce((a, x) => a + x.amount, 0)),
    collected: round(pays.filter((p) => p.date === d).reduce((a, p) => a + p.amount, 0)),
  }));
  const byTeam = {};
  if (!teamId) real.forEach((x) => { byTeam[x.v.teamId] = round((byTeam[x.v.teamId] || 0) + x.amount); });
  const newClients = new Set(sales.filter((s) => inWin(first[s.clientId] || '') && first[s.clientId] === s.date).map((s) => s.clientId));
  return {
    from, to, days: days.length,
    sales: round(real.reduce((a, x) => a + x.amount, 0)), count: sales.length, invoiced: round(sales.reduce((a, s) => a + s.net, 0)),
    collected: round(pays.reduce((a, p) => a + p.amount, 0)), verified: round(pays.filter((p) => p.verified).reduce((a, p) => a + p.amount, 0)),
    due: round(sales.reduce((a, s) => a + s.due, 0)), usd: round(sales.reduce((a, s) => a + s.usd, 0)),
    newClients: newClients.size, daily, byTeam,
    profit: round(real.reduce((a, x) => a + x.profit, 0)),
    // For short windows (today / yesterday) the side panel lists the money that came in.
    byMethod: Object.entries(pays.reduce((o, p) => { o[p.method || '—'] = round((o[p.method || '—'] || 0) + p.amount); return o; }, {})).map(([method, amount]) => ({ method, amount })).sort((a, b) => b.amount - a.amount),
    payments: days.length <= 2 ? pays.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).slice(0, 6).map((p) => {
      const sale = db.get('sales', p.saleId) || {}; const c = db.get('clients', sale.clientId) || {};
      return { amount: p.amount, method: p.method, verified: !!p.verified, client: c.name || '', saleId: p.saleId };
    }) : [],
    pending: round(pays.filter((p) => !p.verified).reduce((a, p) => a + p.amount, 0)),
  };
}

function trend(month, teamId, n = 12) {
  const first = clientFirstMonths();
  return lastMonths(month, n).map((m) => {
    const list = realizedIn(...monthRange(m), teamId);
    const net = round(list.reduce((a, x) => a + x.amount, 0));
    const profit = round(list.reduce((a, x) => a + x.profit, 0));
    const newS = round(list.filter((x) => first[x.v.clientId] === m).reduce((a, x) => a + x.amount, 0));
    return { month: m, net, profit, newSales: newS, returningSales: round(net - newS) };
  });
}

// Sales by day (last 30 days) or by week (last 12 weeks) up to `end` — same money rule as the monthly trend (read-only).
function trendBy(by, end, teamId) {
  const addD = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const week = by === 'week'; const n = week ? 12 : 30; const span = week ? 7 : 1;
  const from = addD(end, -(n * span - 1));
  const first = clientFirstMonths();
  const buckets = Array.from({ length: n }, (_, i) => { const start = addD(from, i * span); return { from: start, to: addD(start, span - 1), net: 0, newSales: 0 }; });
  realizedIn(from, end, teamId).forEach((x) => {
    const i = Math.floor((Date.parse(x.date + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5 / span);
    const b = buckets[i]; if (!b) return;
    b.net += x.amount; if (first[x.v.clientId] === monthOf(x.date)) b.newSales += x.amount;
  });
  return buckets.map((b) => ({ from: b.from, to: b.to, net: round(b.net), newSales: round(b.newSales), returningSales: round(b.net - b.newSales) }));
}

function vendorUsage(month) {
  const out = {};
  salesIn(month).forEach((v) => (v.items || []).forEach((it) => {
    if (it.pricing !== 'usd' && it.pricing !== 'usd_custom') return;
    const ven = db.get('vendors', it.vendorId);
    const k = ven ? ven.name : 'Unknown';
    out[k] = out[k] || { usd: 0, cost: 0 };
    out[k].usd = round(out[k].usd + it.usd);
    out[k].cost = round(out[k].cost + it.cost);
  }));
  return out;
}

// Live team ranking for the month (net sales), with how long the leader has held #1.
function leaderboard(month) {
  const t = today();
  const live = monthOf(t) === month;
  const dim = daysInMonth(month);
  const upto = live ? Number(t.slice(8, 10)) : dim;
  const teams = db.all('teams', (x) => x.active !== false && x.kind !== 'ceo');
  const ids = teams.map((x) => x._id);
  const daily = {}; ids.forEach((id) => { daily[id] = Array(dim).fill(0); });
  realizedIn(...monthRange(month)).forEach((x) => {
    if (!daily[x.v.teamId]) return;
    const d = Number(x.date.slice(8, 10)) - 1;
    if (d >= 0 && d < dim) daily[x.v.teamId][d] += x.amount;
  });
  const cum = {}; ids.forEach((id) => { cum[id] = 0; });
  const leaders = []; let cur = null;
  const ranksAt = (c) => [...ids].sort((a, b) => c[b] - c[a]);
  let prevCum = null;
  for (let d = 0; d < upto; d++) {
    if (d === upto - 1) prevCum = { ...cum };
    ids.forEach((id) => { cum[id] += daily[id][d]; });
    const max = Math.max(0, ...ids.map((id) => cum[id]));
    if (max > 0) {
      const top = ids.filter((id) => cum[id] === max);
      cur = cur && top.includes(cur) ? cur : top[0];
    }
    leaders.push(cur);
  }
  // Consecutive runs of the same leader, latest last.
  const runs = [];
  leaders.forEach((id, i) => {
    if (!id) return;
    const last = runs[runs.length - 1];
    if (last && last.teamId === id && last.end === i - 1) { last.days++; last.end = i; } else runs.push({ teamId: id, days: 1, start: i, end: i });
  });
  const total = ids.reduce((a, id) => a + cum[id], 0);
  const order = ranksAt(cum);
  const prevOrder = prevCum ? ranksAt(prevCum) : order;
  const name = (id) => { const x = teams.find((tm) => tm._id === id) || {}; return { name: x.name || '', color: x.color || '#FF5C00' }; };
  const rows = order.map((id, i) => {
    const pi = prevOrder.indexOf(id);
    return {
      teamId: id, ...name(id), rank: i + 1, sales: round(cum[id]),
      pct: total > 0 ? round((cum[id] / total) * 100) : 0,
      move: prevCum && upto > 1 && (prevCum[id] > 0 || cum[id] > 0) ? pi - i : 0,
    };
  });
  const lastRun = runs[runs.length - 1] || null;
  const day = (i) => `${month}-${String(i + 1).padStart(2, '0')}`;
  return {
    month, live, day: upto, total: round(total), rows,
    leader: lastRun && total > 0 ? { teamId: lastRun.teamId, ...name(lastRun.teamId), days: lastRun.days, since: day(lastRun.start) } : null,
    history: runs.slice(-5).map((r) => ({ teamId: r.teamId, ...name(r.teamId), days: r.days, from: day(r.start), to: day(r.end) })),
  };
}

const CEO_STAT_KEYS = ['profit', 'cost', 'margin', 'grossProfit', 'opex', 'netProfit', 'netMargin', 'steps', 'finalProfit'];
function statsForRole(st, role) {
  if (role === 'ceo') return st;
  const o = { ...st };
  CEO_STAT_KEYS.forEach((k) => delete o[k]);
  return o;
}

module.exports = {
  fixedCost, cleanSteps, companyTarget, realizedIn, trendBy,
  today, monthOf, prevMonth, daysInMonth, lastMonths, round,
  vendorRateOn, priceItems, bandFor, saleView, forRole, clientFirstMonths, teamMembers,
  memberShares, salesIn, budgetFor, period, profitSetup, achievement, targetsWithProgress, stats, statsForRole, trend, vendorUsage, settings, leaderboard,
};

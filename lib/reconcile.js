// মিলিয়ে দেখুন — compare the sales the old software exported (Excel/CSV, parsed in the browser)
// with the sales in Sales Track for the same dates, and say which entry is missing on which side.
// Read-only: nothing here writes to the database.
'use strict';
const { phon } = require('./ceoai');

function lev(a, b) {
  if (a === b) return 0;
  if (!a.length || !b.length) return Math.max(a.length, b.length);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const phone = (p) => { const d = String(p || '').replace(/[০-৯]/g, (c) => '০১২৩৪৫৬৭৮৯'.indexOf(c)).replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };
const days = (a, b) => (isDate(a) && isDate(b) ? Math.round((Date.parse(a) - Date.parse(b)) / 864e5) : null);
const STOP = /\b(ltd|limited|bd|com|page|shop|store|official|the|and|mr|mrs|md|vai|bhai|apu)\b|ভাই|আপু|লিমিটেড/gi;
const key = (s) => phon(String(s || '').replace(STOP, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' '));
// how alike two names are, 0–1 (Bangla and English spellings meet through phon)
function nameSim(a, b) {
  const x = key(a); const y = key(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length >= 4 && y.length >= 4 && (x.includes(y) || y.includes(x))) return 0.9;
  // Bangla script drops the inherent vowel, so also compare the consonants alone
  const sk = (w) => w.replace(/j(?=[aeiou]|$)/g, '').replace(/[aeiou]/g, '').replace(/(.)\1+/g, '$1');
  const cx = sk(x); const cy = sk(y);
  const full = 1 - lev(x, y) / Math.max(x.length, y.length);
  const cons = cx.length >= 3 && cy.length >= 3 ? 1 - lev(cx, cy) / Math.max(cx.length, cy.length) : 0;
  return Math.max(0, full, cons);
}
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

function register({ route, db, calc, fail }) {
  const staff = (ctx) => { if (!ctx.user || !['ceo', 'accounts'].includes(ctx.user.role)) fail(403, 'শুধু CEO আর Accounts এটা দেখতে পারেন'); };

  route('POST', '/api/reconcile', async (ctx) => {
    staff(ctx);
    const b = ctx.body || {};
    const from = isDate(b.from) ? b.from : fail(400, 'শুরুর তারিখ দিন');
    const to = isDate(b.to) ? b.to : fail(400, 'শেষের তারিখ দিন');
    if (to < from) fail(400, 'শেষের তারিখ শুরুর আগে হতে পারে না');
    const rows = Array.isArray(b.rows) ? b.rows.slice(0, 5000) : [];
    if (!rows.length) fail(400, 'ফাইলে কোনো লাইন পাওয়া যায়নি');
    const inWin = (d) => d >= from && d <= to;
    const teamName = (id) => (db.get('teams', id) || {}).name || '';

    // ---- old software rows inside the dates (a row with no readable date is kept and flagged)
    const old = rows.map((r, i) => ({
      i: Number.isInteger(r.i) ? r.i : i, date: isDate(r.date) ? r.date : '', client: String(r.client || '').slice(0, 160),
      phone: phone(r.phone), amount: r2(Math.abs(Number(r.amount) || 0)), ref: String(r.ref || '').trim().slice(0, 80),
      team: String(r.team || '').slice(0, 60), service: String(r.service || '').slice(0, 120),
    })).filter((r) => (r.client || r.amount || r.phone || r.ref) && (!r.date || inWin(r.date)));
    const fileTotal = rows.length;

    // ---- Sales Track: sales dated in the window, or paid in it
    const paidIn = new Set(db.all('payments', (p) => inWin(p.date)).map((p) => p.saleId));
    const ours = db.all('sales', (s) => (inWin(s.date) || paidIn.has(s._id)) && s.status !== 'cancelled').map((s) => {
      const v = calc.saleView(s); const c = db.get('clients', s.clientId) || {};
      return {
        id: s._id, date: s.date, client: c.name || '', page: c.pageName || '', clientId: s.clientId, phone: phone(c.phone) || phone(c.whatsapp),
        team: teamName(s.teamId), teamId: s.teamId, services: (s.items || []).map((x) => x.name).filter(Boolean).join(', '),
        total: v.total, net: v.net, paid: v.paid, status: s.status || '',
        pays: v.payments.map((p) => ({ date: p.date, amount: p.amount, trx: String(p.trxId || '').trim() })),
      };
    });

    // ---- score every likely pair, then take the best ones one to one
    const pairs = [];
    for (const o of old) {
      for (const s of ours) {
        const why = []; let score = 0;
        const byPhone = !!(o.phone && s.phone && o.phone === s.phone);
        const byRef = !!(o.ref && o.ref.length >= 4 && s.pays.some((p) => p.trx && p.trx.toLowerCase() === o.ref.toLowerCase()));
        const sim = Math.max(nameSim(o.client, s.client), nameSim(o.client, s.page));
        if (byPhone) { score += 50; why.push('phone'); }
        if (byRef) { score += 60; why.push('ref'); }
        if (sim >= 0.65) score += Math.round(45 * sim);
        if (!byPhone && !byRef && sim < 0.65) continue;
        const amounts = [s.total, s.net, s.paid, ...s.pays.map((p) => p.amount)].filter((x) => x > 0);
        const exact = o.amount > 0 && amounts.some((x) => Math.abs(x - o.amount) <= 1);
        const near = !exact && o.amount > 0 && amounts.some((x) => Math.abs(x - o.amount) / Math.max(x, o.amount) <= 0.05);
        score += exact ? 35 : near ? 15 : 0;
        const dd = [days(o.date, s.date), ...s.pays.map((p) => days(o.date, p.date))].filter((x) => x != null).map(Math.abs);
        const dmin = dd.length ? Math.min(...dd) : null;
        score += dmin == null ? 0 : dmin === 0 ? 20 : dmin === 1 ? 12 : dmin <= 3 ? 5 : dmin <= 7 ? 0 : -25;
        if (score < 55) continue;
        pairs.push({ o, s, score, sim, byPhone, byRef, exact, near, dmin });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    const usedO = new Set(); const usedS = new Set(); const matched = [];
    for (const p of pairs) {
      if (usedO.has(p.o.i) || usedS.has(p.s.id)) continue;
      usedO.add(p.o.i); usedS.add(p.s.id);
      const issues = [];
      if (!p.exact) issues.push({ k: 'amount', t: p.o.amount ? `টাকা মেলেনি: পুরনোতে ${p.o.amount}, এখানে ${p.s.total}` : 'পুরনো ফাইলে টাকার অংক নেই' });
      if (p.dmin != null && p.dmin > 0) issues.push({ k: 'date', t: `তারিখ ${p.dmin} দিন আগে-পরে` });
      if (!p.byPhone && !p.byRef && p.sim < 0.85) issues.push({ k: 'name', t: 'নাম পুরোপুরি মেলেনি — একই ক্লায়েন্ট কি না দেখুন' });
      matched.push({ old: p.o, ours: p.s, issues, score: p.score });
    }

    // ---- left over on each side; for old rows say whether the client is in Sales Track at all
    const clients = db.all('clients');
    const findClient = (o) => {
      if (o.phone) { const c = clients.find((x) => phone(x.phone) === o.phone || phone(x.whatsapp) === o.phone); if (c) return c; }
      let best = null; let bs = 0;
      for (const c of clients) { const s = Math.max(nameSim(o.client, c.name), nameSim(o.client, c.pageName)); if (s > bs) { bs = s; best = c; } }
      return bs >= 0.82 ? best : null;
    };
    const missingHere = old.filter((o) => !usedO.has(o.i)).map((o) => {
      const c = findClient(o);
      return { old: o, client: c ? { id: c._id, name: c.name, page: c.pageName || '', team: teamName(c.teamId) } : null };
    });
    const missingOld = ours.filter((s) => !usedS.has(s.id));

    const sum = (a) => r2(a.reduce((x, y) => x + y, 0));
    return {
      from, to, fileTotal, oldCount: old.length, oursCount: ours.length,
      oldSum: sum(old.map((o) => o.amount)), oursSum: sum(ours.map((s) => s.total)), oursPaid: sum(ours.map((s) => s.paid)),
      noDate: old.filter((o) => !o.date).length,
      matched, missingHere, missingOld,
    };
  });
}

module.exports = { register, nameSim, phone };

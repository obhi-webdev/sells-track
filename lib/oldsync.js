// পুরনো সফটওয়্যার (moasbd.xyz, CloudOnex) থেকে ইনভয়েস টেনে আনা — শুধু পড়া, ওখানে কিছু লেখা হয় না।
// ওদের API শুধু একটা একটা ইনভয়েস দেয় (GET ?ng=api/v3/<key>/invoice/<id>), তালিকা দেয় না।
// id গুলো মোটামুটি তারিখের ক্রমে বাড়ে, তাই:
//   1. শেষ id খুঁজি (মাঝে মাঝে মোছা id ফাঁকা থাকে, তাই আশেপাশের কয়েকটা দেখি)
//   2. বাইনারি সার্চে যে তারিখ থেকে দরকার তার কাছাকাছি id বের করি
//   3. সেখান থেকে শেষ পর্যন্ত টেনে এনে oldInvoices-এ রেখে দিই (পরের বার আবার আনতে হয় না)
// চাবি থাকে Render-এর Environment-এ: OLD_SOFTWARE_KEY (আর চাইলে OLD_SOFTWARE_URL)।
'use strict';

const BASE = () => String(process.env.OLD_SOFTWARE_URL || 'https://moasbd.xyz').replace(/\/+$/, '');
const KEY = () => String(process.env.OLD_SOFTWARE_KEY || '').trim();
const RECENT_DAYS = 4; // এর ভেতরের ইনভয়েস প্রতিবার আবার আনা হয় (স্ট্যাটাস বা টাকা বদলাতে পারে)

const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const todayBD = () => new Date(Date.now() + 6 * 36e5).toISOString().slice(0, 10);

function register({ route, db, fail }) {
  const staff = (ctx) => { if (!ctx.user || !['ceo', 'accounts'].includes(ctx.user.role)) fail(403, 'শুধু CEO আর Accounts এটা দেখতে পারেন'); };
  let busy = null;

  async function getOne(id) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 15000);
    try {
      const r = await fetch(`${BASE()}/?ng=api/v3/${encodeURIComponent(KEY())}/invoice/${id}`, { signal: ac.signal, headers: { accept: 'application/json' } });
      if (r.status === 401 || r.status === 404) {
        const t2 = await r.text();
        if (/not found/i.test(t2)) return null;
        throw Object.assign(new Error('পুরনো সফটওয়্যার API key মানছে না — Render-এ OLD_SOFTWARE_KEY ঠিক আছে কি না দেখুন'), { status: 502 });
      }
      if (!r.ok) throw Object.assign(new Error(`পুরনো সফটওয়্যার উত্তর দেয়নি (${r.status})`), { status: 502 });
      const j = await r.json().catch(() => null);
      const v = j && j.invoice; if (!v || !v.id) return null;
      return {
        oid: Number(v.id), no: String(v.invoice_number || ''), date: String(v.date || '').slice(0, 10), status: String(v.status || ''),
        amount: Number(v.amount) || 0, client: (v.contact && v.contact.name) || '', phone: (v.contact && v.contact.phone) || '',
        items: (v.items || []).map((x) => String(x.name || '').trim()).filter(Boolean).slice(0, 12),
      };
    } catch (e) {
      if (e.name === 'AbortError') throw Object.assign(new Error('পুরনো সফটওয়্যার সময়মতো উত্তর দেয়নি — একটু পরে আবার চেষ্টা করুন'), { status: 504 });
      throw e;
    } finally { clearTimeout(t); }
  }
  async function save(inv) {
    const id = 'o' + inv.oid; const doc = { ...inv, fetchedAt: new Date().toISOString() };
    if (db.get('oldInvoices', id)) await db.update('oldInvoices', id, doc); else await db.insert('oldInvoices', { _id: id, ...doc });
    return inv;
  }
  // id বা তার পরের কয়েকটার মধ্যে প্রথম যেটা আছে (মোছা id পার হতে)
  async function near(id, span = 6) {
    for (let i = 0; i < span; i++) { const x = await getOne(id + i); if (x) return x; }
    return null;
  }
  async function findMax() {
    const known = db.all('oldInvoices').reduce((m, x) => Math.max(m, x.oid || 0), 0);
    let lo = Math.max(1, known || 1);
    if (!(await near(lo))) lo = 1;
    let step = 256; let hi = lo + step;
    while (await near(hi)) { lo = hi; step *= 2; hi = lo + step; if (hi > 5e6) break; }
    while (hi - lo > 8) { const mid = Math.floor((lo + hi) / 2); if (await near(mid)) lo = mid; else hi = mid; }
    let last = lo; let miss = 0;
    for (let id = lo; miss < 12; id++) { const x = await getOne(id); if (x) { last = id; miss = 0; await save(x); } else miss++; }
    return last;
  }
  // `day`-এর আগের দিনগুলোর শেষ দিকের id (একটু আগে থেকে শুরু করি, তারিখ একটু এলোমেলো থাকতে পারে)
  async function idBefore(day, max) {
    let lo = 1; let hi = max;
    while (hi - lo > 10) {
      const mid = Math.floor((lo + hi) / 2); const x = await near(mid);
      if (!x) { hi = mid; continue; }
      if (x.date < day) lo = mid; else hi = mid;
    }
    return Math.max(1, lo - 40);
  }
  async function pull(from, to) {
    if (!KEY()) fail(400, 'পুরনো সফটওয়্যারের API key বসানো নেই — Render-এ OLD_SOFTWARE_KEY যোগ করুন');
    const max = await findMax();
    const recent = addDays(todayBD(), -RECENT_DAYS);
    const cached = new Map(db.all('oldInvoices').map((x) => [x.oid, x]));
    const start = await idBefore(addDays(from, -2), max);
    const ids = []; for (let id = start; id <= max; id++) { const c = cached.get(id); if (!c || c.date >= recent) ids.push(id); }
    let fetched = 0; let pastEnd = 0; let i = 0;
    const worker = async () => {
      while (i < ids.length && pastEnd < 60) {
        const id = ids[i++]; const x = await getOne(id);
        if (x) { await save(x); fetched++; if (x.date > addDays(to, 2)) pastEnd++; else pastEnd = 0; }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return { max, fetched };
  }

  route('GET', '/api/reconcile/old', async (ctx) => {
    staff(ctx);
    const q = ctx.query || {};
    const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
    if (!ok(q.from) || !ok(q.to)) fail(400, 'তারিখ দিন');
    if (q.to < q.from) fail(400, 'শেষের তারিখ শুরুর আগে হতে পারে না');
    if (busy) await busy.catch(() => {});
    busy = pull(q.from, q.to);
    let info; try { info = await busy; } finally { busy = null; }
    const list = db.all('oldInvoices', (x) => x.date >= q.from && x.date <= q.to && !/cancel|draft/i.test(x.status))
      .sort((a, b) => (a.date + String(a.oid).padStart(9, '0')).localeCompare(b.date + String(b.oid).padStart(9, '0')));
    return {
      source: BASE().replace(/^https?:\/\//, ''), fetched: info.fetched, lastId: info.max,
      cancelled: db.all('oldInvoices', (x) => x.date >= q.from && x.date <= q.to && /cancel|draft/i.test(x.status)).length,
      rows: list.map((x, n) => ({ i: n, date: x.date, client: x.client, phone: x.phone, amount: x.amount, ref: x.no, service: x.items.join(', '), status: x.status })),
    };
  });
  route('GET', '/api/reconcile/old/status', async (ctx) => { staff(ctx); return { configured: !!KEY(), source: BASE().replace(/^https?:\/\//, '') }; });
}

module.exports = { register };

'use strict';
// CEO AI: answers questions like "আজকে নাফির সেলস কত", "এই মাসে টিম আলফার প্রফিট",
// "গত মাসে কোন টিম সবচেয়ে বেশি সেল করেছে" straight from the live data.
// Numbers are ALWAYS computed here from the database. An optional AI key
// (GEMINI_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY) only helps understand
// the question; it never makes up figures.
const db = require('./db');
const calc = require('./calc');
const geminiKey = () => process.env.GEMINI_API_KEY || (calc.settings().ai || {}).geminiKey || '';

const BN = '০১২৩৪৫৬৭৮৯';
const toAscii = (s) => String(s || '').replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
const tk = (n) => '৳' + Math.round(n).toLocaleString('en-IN');
const pad = (n) => String(n).padStart(2, '0');
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

// ---------- phonetic matching (Bangla ↔ Banglish) ----------
const MAP = {
  'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', 'ৃ': 'ri',
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'ch', 'ছ': 'ch', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
  'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n', 'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
  'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh',
  'স': 's', 'হ': 'h', 'ড়': 'r', 'ঢ়': 'r', 'য়': 'y', 'ৎ': 't', 'ং': 'ng', 'ঃ': 'h', 'ঁ': '', '্': '',
};
function phon(w) {
  let s = String(w || '').toLowerCase().normalize('NFC');
  s = s.replace(/[ঀ-৿]/g, (c) => (MAP[c] != null ? MAP[c] : ''));
  return s.replace(/[^a-z]/g, '')
    .replace(/bh|v|w/g, 'b').replace(/ph/g, 'f').replace(/kh|q/g, 'k').replace(/gh/g, 'g').replace(/jh|z|y/g, 'j')
    .replace(/sh|ch|c/g, 's').replace(/th/g, 't').replace(/dh/g, 'd')
    .replace(/o/g, 'a').replace(/e/g, 'i').replace(/u/g, 'a')
    .replace(/(.)\1+/g, '$1');
}
function lev(a, b) {
  if (a === b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// question words, with Bangla/English possessive endings stripped
function words(q) {
  return toAscii(q).toLowerCase().split(/[\s,.?।!:;()'"]+/).filter(Boolean).flatMap((w) => {
    const out = [w];
    const st = w.replace(/(এর|ের|র|কে|দের|য়ের|er|r|ke|der|s)$/u, '');
    if (st && st !== w) out.push(st);
    return out;
  });
}
function nameHit(name, ws) {
  const n = String(name || '').toLowerCase().trim();
  if (!n) return false;
  const first = n.split(/\s+/)[0];
  if (ws.some((w) => w === n || w === first)) return true;
  const p = phon(first); if (p.length < 2) return false;
  return ws.some((w) => { const q = phon(w); if (!q) return false; return q === p || (p.length >= 4 && q.length >= 4 && lev(p, q) <= 1); });
}
const TEAM_ALIAS = { alpha: ['আলফা'], beta: ['বেটা', 'বিটা'], rising: ['রাইজিং'], starter: ['স্টার্টার', 'স্টাটার'], firoz: ['ফিরোজ'], creative: ['ক্রিয়েটিভ', 'ক্রিয়েটিভ'], ceo: ['সিইও', 'ceo', 'নিজের', 'আমার'] };

// ---------- periods ----------
const MONTHS = [
  ['জানুয়ারি', 'জানুয়ারি', 'january', 'jan'], ['ফেব্রুয়ারি', 'ফেব্রুয়ারি', 'february', 'feb'], ['মার্চ', 'march', 'mar'], ['এপ্রিল', 'april', 'apr'],
  ['মে', 'may'], ['জুন', 'june', 'jun'], ['জুলাই', 'july', 'jul'], ['আগস্ট', 'অগাস্ট', 'august', 'aug'], ['সেপ্টেম্বর', 'september', 'sep', 'sept'],
  ['অক্টোবর', 'october', 'oct'], ['নভেম্বর', 'november', 'nov'], ['ডিসেম্বর', 'december', 'dec'],
];
const BN_MONTH = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const fmtDate = (iso) => `${Number(iso.slice(8, 10))} ${BN_MONTH[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
function monthIndex(w) { const x = w.toLowerCase(); return MONTHS.findIndex((alts) => alts.some((a) => x === a || (a.length > 3 && x.startsWith(a)))); }

function parsePeriod(q, today) {
  const t = toAscii(q).toLowerCase();
  const y = Number(today.slice(0, 4)); const mo = Number(today.slice(5, 7));
  const monthRange = (yy, mm) => ({ from: `${yy}-${pad(mm)}-01`, to: `${yy}-${pad(mm)}-${pad(lastDay(yy, mm))}` });
  const cap = (r) => ({ ...r, to: r.to > today ? today : r.to });
  // explicit ISO date(s)
  const iso = t.match(/\d{4}-\d{2}-\d{2}/g);
  if (iso && iso.length >= 2) return { from: iso[0], to: iso[1], label: `${fmtDate(iso[0])} – ${fmtDate(iso[1])}` };
  if (iso) return { from: iso[0], to: iso[0], label: fmtDate(iso[0]) };
  if (/(আজকে|আজ|today|ajke|aj\b)/.test(t)) return { from: today, to: today, label: 'আজ' };
  if (/(গতকাল|কালকে|yesterday|gotokal|kalke)/.test(t)) { const d = addDays(today, -1); return { from: d, to: d, label: 'গতকাল' }; }
  const nd = t.match(/(?:গত|last|শেষ)\s*(\d+)\s*(দিন|day)/);
  if (nd) return { from: addDays(today, -(Number(nd[1]) - 1)), to: today, label: `গত ${nd[1]} দিন` };
  if (/(এই সপ্তাহ|this week|এ সপ্তাহ)/.test(t)) return { from: addDays(today, -6), to: today, label: 'গত ৭ দিন' };
  if (/(গত সপ্তাহ|last week)/.test(t)) return { from: addDays(today, -13), to: addDays(today, -7), label: 'আগের সপ্তাহ' };
  if (/(গত মাস|আগের মাস|last month|previous month)/.test(t)) { const d = new Date(Date.UTC(y, mo - 2, 1)); return { ...monthRange(d.getUTCFullYear(), d.getUTCMonth() + 1), label: `${BN_MONTH[d.getUTCMonth()]} ${d.getUTCFullYear()}` }; }
  if (/(এই বছর|this year|চলতি বছর)/.test(t)) return cap({ from: `${y}-01-01`, to: `${y}-12-31`, label: `${y} সাল` });
  if (/(গত বছর|last year)/.test(t)) return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31`, label: `${y - 1} সাল` };
  // "5 ডিসেম্বর", "1 থেকে 10 ডিসেম্বর", "ডিসেম্বর 2025", "november"
  const ws = t.split(/[\s,]+/);
  for (let i = 0; i < ws.length; i++) {
    const mi = monthIndex(ws[i]); if (mi < 0) continue;
    const yy = Number((ws[i + 1] || '').match(/^\d{4}$/) ? ws[i + 1] : (mi + 1 > mo ? y - 1 : y));
    const nums = [];
    for (let k = i - 1; k >= Math.max(0, i - 4); k--) { const n = ws[k].match(/^(\d{1,2})(?:st|nd|rd|th|তারিখ)?$/); if (n) nums.unshift(Number(n[1])); }
    if (nums.length >= 2) { const a = `${yy}-${pad(mi + 1)}-${pad(nums[0])}`; const b = `${yy}-${pad(mi + 1)}-${pad(nums[nums.length - 1])}`; return { from: a, to: b, label: `${fmtDate(a)} – ${fmtDate(b)}` }; }
    if (nums.length === 1) { const a = `${yy}-${pad(mi + 1)}-${pad(nums[0])}`; return { from: a, to: a, label: fmtDate(a) }; }
    return cap({ ...monthRange(yy, mi + 1), label: `${BN_MONTH[mi]} ${yy}` });
  }
  // "5/12", "05-12-2026"
  const dm = t.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/);
  if (dm && Number(dm[2]) <= 12) { const yy = dm[3] ? (dm[3].length === 2 ? 2000 + Number(dm[3]) : Number(dm[3])) : y; const a = `${yy}-${pad(dm[2])}-${pad(dm[1])}`; return { from: a, to: a, label: fmtDate(a) }; }
  return cap({ ...monthRange(y, mo), label: `এই মাস (${BN_MONTH[mo - 1]})` });
}

// ---------- what is being asked ----------
const METRICS = {
  sales: /(সেল|বিক্রি|sale|sell|income|ইনকাম|আয়|revenue|রেভিনিউ)/i,
  profit: /(প্রফিট|প্রোফিট|লাভ|profit|মুনাফা|margin|মার্জিন)/i,
  collected: /(কালেকশন|collection|collect|পেমেন্ট|payment|জমা|পেয়েছি|পাইছি|received|ক্যাশ ইন)/i,
  due: /(বাকি|due|পাওনা|outstanding)/i,
  count: /(কয়টা|কতগুলো|কতটা|কয়টি|how many|count|সংখ্যা)/i,
  newClients: /(নতুন ক্লায়েন্ট|new client|নিউ ক্লায়েন্ট)/i,
  usd: /(ডলার|dollar|usd|\$)/i,
  refund: /(রিফান্ড|refund|ফেরত)/i,
  leads: /(লিড|lead)/i,
};
function parse(q, today) {
  const ws = words(q);
  const lower = toAscii(q).toLowerCase();
  const teams = db.all('teams', (x) => x.active !== false);
  const members = db.all('members', (x) => x.active !== false);
  const subjects = [];
  teams.forEach((tm) => {
    const names = [tm.name.replace(/^team\s+/i, ''), tm.code, ...(TEAM_ALIAS[tm.code] || [])].filter((n) => n && n.toLowerCase() !== 'team');
    if (names.some((n) => lower.includes(String(n).toLowerCase()) || nameHit(n, ws))) subjects.push({ type: 'team', id: tm._id, name: tm.name });
  });
  members.forEach((m) => {
    if (nameHit(m.name, ws)) {
      const tm = teams.find((x) => x._id === m.teamId);
      // a solo team named after the person (Firoz) — keep just one subject
      if (tm && subjects.some((s) => s.id === tm._id) && (tm.mode === 'shared' || members.filter((x) => x.teamId === tm._id).length === 1)) return;
      subjects.push({ type: 'member', id: m._id, name: m.name, teamId: m.teamId });
    }
  });
  const metrics = Object.keys(METRICS).filter((k) => METRICS[k].test(q));
  let groupBy = null;
  if (/(সব টিম|টিম ওয়াইজ|টিমওয়াইজ|কোন টিম|প্রতিটা টিম|each team|all team|team wise|by team|টিমগুলো)/i.test(q)) groupBy = 'team';
  else if (/(সবার|মেম্বার|কে সবচেয়ে|কার সবচেয়ে|প্রত্যেক|each member|by member|everyone|সবাই)/i.test(q)) groupBy = 'member';
  if (/(টপ ক্লায়েন্ট|বড় ক্লায়েন্ট|সবচেয়ে বড় ক্লায়েন্ট|top client|best client)/i.test(q)) groupBy = 'client';
  if (/(সার্ভিস ওয়াইজ|কোন সার্ভিস|by service|service wise)/i.test(q)) groupBy = 'service';
  return { period: parsePeriod(q, today), subjects, metrics, groupBy };
}

// ---------- numbers ----------
function firstSaleDates() {
  const f = {};
  db.all('sales', (s) => s.status !== 'cancelled').forEach((s) => { if (!f[s.clientId] || s.date < f[s.clientId]) f[s.clientId] = s.date; });
  return f;
}
function compute(period, subject) {
  const { from, to } = period;
  const inWin = (d) => d >= from && d <= to;
  const share = (sale) => {
    if (!subject || subject.type === 'all') return 1;
    if (subject.type === 'team') return sale.teamId === subject.id ? 1 : 0;
    if (sale.teamId !== subject.teamId) return 0;
    const sh = calc.memberShares(sale);
    if (!sh) return 0;
    const m = sh.find((x) => x.memberId === subject.id); return m ? m.share : 0;
  };
  const raw = db.all('sales', (s) => s.status !== 'cancelled');
  const views = {}; const view = (s) => (views[s._id] = views[s._id] || calc.saleView(s));
  const out = { sales: 0, profit: 0, collected: 0, due: 0, count: 0, usd: 0, refund: 0, newClients: 0, leads: 0, byClient: {}, byService: {} };
  const first = firstSaleDates(); const newSet = new Set();
  raw.filter((s) => inWin(s.date)).forEach((s) => {
    const w = share(s); if (!w) return;
    const v = view(s);
    out.due += v.due * w; out.usd += v.usd * w; out.count += w;
    if (first[s.clientId] === s.date) newSet.add(s.clientId);
  });
  out.newClients = newSet.size;
  const saleById = {}; raw.forEach((s) => { saleById[s._id] = s; });
  // Sales = money received in the window (an unpaid invoice counts only once it is paid).
  db.all('payments', (p) => inWin(p.date)).forEach((p) => {
    const s = saleById[p.saleId]; if (!s) return; const w = share(s); if (!w) return;
    const v = view(s); const amt = p.amount * w; const ratio = v.net > 0 ? v.profit / v.net : 1;
    out.collected += amt; out.sales += amt; out.profit += amt * ratio;
    out.byClient[v.clientId] = (out.byClient[v.clientId] || 0) + amt;
    const itemsSum = (v.items || []).reduce((a, it) => a + it.price, 0);
    (v.items || []).forEach((it) => { out.byService[it.name] = (out.byService[it.name] || 0) + (itemsSum ? amt * it.price / itemsSum : 0); });
  });
  // Refunds: same rule as calc.realizedIn — dated by the decision, taking back sales and the matching profit.
  db.all('refunds', (r) => (r.status === 'approved' || r.status === 'paid') && inWin(String(r.decidedAt || r.requestedAt || r.updatedAt || r.createdAt || '').slice(0, 10))).forEach((r) => { const s = saleById[r.saleId] || db.get('sales', r.saleId); if (!s) return; const w = share(s); if (!w) return; const v = view(s); const ratio = v.net > 0 ? v.profit / v.net : 1; out.refund += r.amount * w; out.sales -= r.amount * w; out.profit -= r.amount * w * ratio; });
  if (!subject || subject.type !== 'member') out.leads = db.all('leads', (l) => inWin(String(l.createdAt || '').slice(0, 10)) && (!subject || subject.type === 'all' || l.teamId === subject.id)).length;
  ['sales', 'profit', 'collected', 'due', 'usd', 'refund'].forEach((k) => { out[k] = round(out[k]); });
  out.count = Math.round(out.count * 10) / 10;
  return out;
}

const LABEL = { sales: 'সেলস', profit: 'প্রফিট', collected: 'কালেকশন', due: 'বাকি', count: 'সেলের সংখ্যা', newClients: 'নতুন ক্লায়েন্ট', usd: 'ডলার', refund: 'রিফান্ড', leads: 'নতুন লিড' };
const fmt = (k, v) => (k === 'count' || k === 'newClients' || k === 'leads' ? `${v}টা` : k === 'usd' ? `$${Math.round(v).toLocaleString('en-IN')}` : tk(v));

function answer(q, today, hint) {
  const p = hint || parse(q, today);
  const metrics = p.metrics.length ? p.metrics : ['sales', 'count', 'collected', 'profit'];
  const subjects = p.subjects.length ? p.subjects : [{ type: 'all', name: 'পুরো এজেন্সি' }];
  const notes = [];
  const teamsAll = db.all('teams', (x) => x.active !== false);
  subjects.filter((s) => s.type === 'member').forEach((s) => {
    const tm = teamsAll.find((x) => x._id === s.teamId);
    if (tm && tm.mode === 'shared') notes.push(`${s.name} ${tm.name}-এ শেয়ার্ড — আলাদা হিসাব নেই, তাই ${tm.name}-এর পুরো হিসাব দেখানো হলো।`);
  });
  const subs = subjects.map((s) => {
    if (s.type !== 'member') return s;
    const tm = teamsAll.find((x) => x._id === s.teamId);
    return tm && tm.mode === 'shared' ? { type: 'team', id: tm._id, name: tm.name } : s;
  }).filter((s, i, a) => a.findIndex((x) => x.type === s.type && x.id === s.id) === i);

  const res = { period: p.period, blocks: [], notes };
  if (p.groupBy === 'team' || p.groupBy === 'member') {
    const rows = (p.groupBy === 'team' ? teamsAll.map((t) => ({ type: 'team', id: t._id, name: t.name }))
      : db.all('members', (m) => m.active !== false).map((m) => ({ type: 'member', id: m._id, name: m.name, teamId: m.teamId })))
      .map((s) => ({ s, v: compute(p.period, s) }));
    const key = metrics[0] === 'count' && metrics.length === 1 ? 'count' : metrics.find((k) => ['sales', 'profit', 'collected', 'due', 'newClients'].includes(k)) || 'sales';
    rows.sort((a, b) => b.v[key] - a.v[key]);
    const shown = rows.filter((r) => r.v.count || r.v.collected || r.v[key]);
    const cols = ['sales', 'count', 'collected', 'profit'].filter((k) => k !== key); cols.unshift(key);
    res.table = { head: [p.groupBy === 'team' ? 'টিম' : 'মেম্বার', ...cols.map((k) => LABEL[k])], rows: shown.map((r) => [r.s.name, ...cols.map((k) => fmt(k, r.v[k]))]) };
    res.text = shown.length ? `${p.period.label} · ${LABEL[key]}-এ সবার আগে **${shown[0].s.name}** — ${fmt(key, shown[0].v[key])}` : `${p.period.label} · কোনো সেল নেই`;
    if (p.groupBy === 'member') notes.push('শেয়ার্ড টিমের (যেমন টিম আলফা) সেল কোনো একজনের নামে যায় না, তাই মেম্বার লিস্টে আসে না।');
    return res;
  }
  subs.forEach((s) => {
    const v = compute(p.period, s.type === 'all' ? null : s);
    const block = { title: s.name, cards: metrics.map((k) => ({ label: LABEL[k], value: fmt(k, v[k]) })) };
    if (p.groupBy === 'client' || p.groupBy === 'service') {
      const src = p.groupBy === 'client' ? v.byClient : v.byService;
      const name = (id) => (p.groupBy === 'client' ? (db.get('clients', id) || {}).name || '—' : id);
      block.list = Object.entries(src).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, amt]) => [name(id), tk(amt)]);
      block.listTitle = p.groupBy === 'client' ? 'টপ ক্লায়েন্ট' : 'সার্ভিস অনুযায়ী';
    }
    res.blocks.push(block);
  });
  const b0 = res.blocks[0];
  res.text = res.blocks.length === 1
    ? `**${b0.title}** · ${p.period.label} — ${b0.cards.map((c) => `${c.label} ${c.value}`).join(', ')}`
    : `${p.period.label}-এর হিসাব`;
  return res;
}

// ---------- optional AI help for understanding the question ----------
function provider() {
  if (geminiKey()) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  return null;
}
async function aiParse(q, today) {
  const p = provider(); if (!p || typeof fetch !== 'function') return null;
  const teams = db.all('teams', (x) => x.active !== false).map((t) => `${t._id} | ${t.name}`).join('\n');
  const members = db.all('members', (x) => x.active !== false).map((m) => `${m._id} | ${m.name} | team ${m.teamId}`).join('\n');
  const prompt = `Turn the CEO's question (Bangla/Banglish/English) into a JSON query. Today is ${today}.
TEAMS (id | name):\n${teams}\nMEMBERS (id | name | team):\n${members}
Return ONLY JSON: {"from":"YYYY-MM-DD","to":"YYYY-MM-DD","label":"short Bangla label for the period","teams":[ids],"members":[ids],"metrics":[any of "sales","profit","collected","due","count","newClients","usd","refund","leads"],"groupBy":null|"team"|"member"|"client"|"service"}
If no period is given use this month (from the 1st to today). Match names even across scripts (নাফি = Nafi).
QUESTION: """${q}"""`;
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 12000);
  try {
    let out = '';
    if (p === 'gemini') {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${await require('./gemini').model()}:generateContent`, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': require('./gemini').key() }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }) });
      const j = await r.json(); out = j.candidates && j.candidates[0].content.parts.map((x) => x.text).join('');
    } else if (p === 'openai') {
      const r = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY }, body: JSON.stringify({ model: process.env.AI_MODEL || 'gpt-4o-mini', temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }) });
      const j = await r.json(); out = j.choices && j.choices[0].message.content;
    } else {
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-4-5', max_tokens: 400, messages: [{ role: 'user', content: prompt }] }) });
      const j = await r.json(); out = j.content && j.content.map((x) => x.text || '').join('');
    }
    const m = String(out || '').match(/\{[\s\S]*\}/); if (!m) return null;
    const d = JSON.parse(m[0]);
    const okDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || '');
    if (!okDate(d.from) || !okDate(d.to)) return null;
    const teams2 = (d.teams || []).map((id) => db.get('teams', id)).filter(Boolean).map((t) => ({ type: 'team', id: t._id, name: t.name }));
    const mem2 = (d.members || []).map((id) => db.get('members', id)).filter(Boolean).map((x) => ({ type: 'member', id: x._id, name: x.name, teamId: x.teamId }));
    return {
      period: { from: d.from, to: d.to > today ? today : d.to, label: String(d.label || `${fmtDate(d.from)} – ${fmtDate(d.to)}`).slice(0, 40) },
      subjects: [...teams2, ...mem2], metrics: (d.metrics || []).filter((k) => LABEL[k]),
      groupBy: ['team', 'member', 'client', 'service'].includes(d.groupBy) ? d.groupBy : null,
    };
  } catch (e) { console.warn('[ceo-ai] rules only:', e.message); return null; } finally { clearTimeout(timer); }
}

async function ask(q) {
  const today = calc.today();
  const text = String(q || '').slice(0, 500);
  const rules = parse(text, today);
  const ai = await aiParse(text, today);
  // trust the rules for names they found; let the AI fill what the rules missed
  const hint = ai ? { ...ai, subjects: rules.subjects.length ? rules.subjects : ai.subjects, metrics: rules.metrics.length ? rules.metrics : ai.metrics, groupBy: rules.groupBy || ai.groupBy } : rules;
  return { ...answer(text, today, hint), engine: ai ? provider() : 'rules' };
}

module.exports = { ask, parse, parsePeriod, phon, compute };

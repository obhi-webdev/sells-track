'use strict';
const fs = require('fs');
const path = require('path');
const db = require('./db');
const auth = require('./auth');
const nodeCrypto = require('crypto');
const calc = require('./calc');
const ai = require('./ai');
const ceoai = require('./ceoai');
const invoice = require('./invoice');
const sms = require('./sms');

const { monthOf, round } = calc;
const routes = [];
const route = (method, pattern, ...handlers) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handlers });
};

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

// ---------- permission helpers ----------
const isCeo = (u) => u.role === 'ceo';
const isStaff = (u) => u.role === 'ceo' || u.role === 'accounts';
const ceoOnly = (ctx) => { if (!isCeo(ctx.user)) fail(403, 'শুধু CEO এটা করতে পারবেন'); };
// Password copy the CEO can look at later (AES-256-GCM; key from VAULT_KEY / APP_SECRET env, else a random key kept in settings)
const nodeCryptoV = require('crypto');
function vaultKey() {
  const base = process.env.VAULT_KEY || process.env.APP_SECRET || (calc.settings() || {}).vaultSeed;
  return nodeCryptoV.createHash('sha256').update('mst-vault:' + (base || 'x')).digest();
}
async function ensureVaultSeed() { const st = db.get('settings', 'main'); if (st && !process.env.VAULT_KEY && !process.env.APP_SECRET && !st.vaultSeed) await db.update('settings', 'main', { vaultSeed: nodeCryptoV.randomBytes(24).toString('hex') }); }
function sealPw(pw) {
  const iv = nodeCryptoV.randomBytes(12); const c = nodeCryptoV.createCipheriv('aes-256-gcm', vaultKey(), iv);
  const enc = Buffer.concat([c.update(String(pw), 'utf8'), c.final()]);
  return [iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
function openPw(sealed) {
  try { const [iv, tag, enc] = String(sealed || '').split('.'); const d = nodeCryptoV.createDecipheriv('aes-256-gcm', vaultKey(), Buffer.from(iv, 'base64')); d.setAuthTag(Buffer.from(tag, 'base64')); return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8'); } catch { return null; }
}
async function setPassword(userId, pw, by) {
  await ensureVaultSeed();
  return db.update('users', userId, { passHash: auth.hashPassword(pw), passVault: sealPw(pw), passSetAt: new Date().toISOString(), passSetBy: by, failed: 0, lockedUntil: null, resetRequestedAt: null });
}
const PW_MIN = 4;
function checkNewPw(pw) { pw = String(pw || ''); if (pw.length < PW_MIN) fail(400, `পাসওয়ার্ড অন্তত ${PW_MIN} অক্ষর`); if (pw.length > 64) fail(400, 'পাসওয়ার্ড অনেক বড়'); if (/\s/.test(pw)) fail(400, 'পাসওয়ার্ডে স্পেস দেওয়া যাবে না'); return pw; }
const staffOnly = (ctx) => { if (!isStaff(ctx.user)) fail(403, 'অনুমতি নেই'); };
// Teams only ever see their own team; CEO/Accounts can pick one or see all.
function scopeTeam(ctx, requested) {
  if (ctx.user.role === 'team') return ctx.user.teamId;
  return requested || null;
}
function writeTeam(ctx, teamId) {
  if (!teamId || !db.get('teams', teamId)) fail(400, 'টিম পাওয়া যায়নি');
  if (ctx.user.role === 'team' && ctx.user.teamId !== teamId) fail(403, 'অন্য টিমের ডেটা');
  if (ctx.user.role === 'accounts') fail(403, 'Accounts এই এন্ট্রি দিতে পারবে না');
  return teamId;
}
function ceoTeamId() { const t = db.find('teams', (x) => x.kind === 'ceo'); return t && t._id; }
function defaultTeamFor(ctx, body) {
  if (ctx.user.role === 'team') return ctx.user.teamId;
  return body.teamId || ceoTeamId();
}
function monthOpen(ctx, month) {
  if (isCeo(ctx.user)) return;
  const m = db.get('months', month);
  if (m && m.closed) fail(423, `${month} মাস লক করা আছে — CEO আনলক করলে এডিট করা যাবে`);
}
const today = calc.today;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const isMonth = (s) => /^\d{4}-\d{2}$/.test(String(s || ''));
const curMonth = () => today().slice(0, 7);
const qMonth = (q) => (isMonth(q.month) ? q.month : curMonth());
const str = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);

async function log(ctx, action, entity, entityId, summary) {
  await db.insert('activity', {
    userId: ctx.user._id, who: ctx.user.name, role: ctx.user.role, teamId: ctx.user.teamId || null,
    action, entity, entityId, summary: str(summary, 400), at: new Date().toISOString(),
  });
}

function publicUser(u) {
  return { _id: u._id, username: u.username, name: u.name, role: u.role, teamId: u.teamId || null, prefs: u.prefs || {} };
}

// ================= AUTH =================
route('POST', '/api/auth/login', async (ctx) => {
  const username = str(ctx.body.username, 40).toLowerCase();
  const u = db.find('users', (x) => x.username === username);
  if (!u || !u.active) fail(401, 'ইউজার বা পাসওয়ার্ড ভুল');
  if (u.lockedUntil && u.lockedUntil > Date.now()) fail(429, 'অনেকবার ভুল হয়েছে — ১০ মিনিট পর চেষ্টা করুন');
  if (!auth.checkPassword(ctx.body.password, u.passHash)) {
    const failed = (u.failed || 0) + 1;
    await db.update('users', u._id, { failed, lockedUntil: failed >= 5 ? Date.now() + 10 * 60e3 : null });
    fail(401, 'ইউজার বা পাসওয়ার্ড ভুল');
  }
  const keep = {};
  if (u.role !== 'ceo' && (!u.passVault || openPw(u.passVault) !== String(ctx.body.password))) { await ensureVaultSeed(); keep.passVault = sealPw(String(ctx.body.password)); } // fills the CEO's saved copy for older logins
  await db.update('users', u._id, { failed: 0, lockedUntil: null, lastLogin: new Date().toISOString(), ...keep });
  ctx.setCookie(auth.sign({ uid: u._id }));
  return { user: publicUser(u) };
}, { public: true });

// "Forgot password" from the login page → the CEO gets a notice and sets a new one
route('POST', '/api/auth/forgot', async (ctx) => {
  const username = str(ctx.body.username, 40).toLowerCase();
  const u = username && db.find('users', (x) => x.username === username);
  await new Promise((r) => setTimeout(r, 400));
  if (u && u.role !== 'ceo' && (!u.resetRequestedAt || Date.now() - Date.parse(u.resetRequestedAt) > 10 * 60e3)) await db.update('users', u._id, { resetRequestedAt: new Date().toISOString() });
  return { ok: true }; // same answer either way
}, { public: true });
route('POST', '/api/auth/logout', async (ctx) => { ctx.clearCookie(); return { ok: true }; }, { public: true });

route('GET', '/api/me', async (ctx) => ({ user: publicUser(ctx.user) }));

// Income card decoration (Settings → Appearance → ইনকাম কার্ড). Only colours, our own /media pictures and a short line.
function cleanCard(c) {
  if (!c || typeof c !== 'object') return undefined;
  const hex = (v, d) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v : d);
  const media = (v) => (/^\/media\/[A-Za-z0-9_-]{4,64}$/.test(v || '') ? v : '');
  return { style: ['plain', 'accent', 'custom', 'image'].includes(c.style) ? c.style : 'plain', c1: hex(c.c1, '#FF5C00'), c2: hex(c.c2, '#EF4444'),
    logo: media(c.logo), image: media(c.image), veil: Math.max(0, Math.min(85, Math.round(Number(c.veil) || 0))), text: String(c.text || '').slice(0, 60) };
}
route('PUT', '/api/me/prefs', async (ctx) => {
  const p = ctx.body || {};
  const prefs = {
    theme: ['light', 'dark', 'auto'].includes(p.theme) ? p.theme : 'auto',
    accent: /^#[0-9a-fA-F]{6}$/.test(p.accent || '') ? p.accent : '#FF5C00',
    accent2: /^#[0-9a-fA-F]{6}$/.test(p.accent2 || '') ? p.accent2 : '#EF4444',
    grad: p.grad !== false,
    bg: ['plain', 'soft', 'mesh'].includes(p.bg) ? p.bg : 'soft',
    lang: p.lang === 'en' ? 'en' : 'bn',
    preset: str(p.preset, 30),
    density: p.density === 'compact' ? 'compact' : 'comfortable',
    font: ['sm', 'md', 'lg'].includes(p.font) ? p.font : 'md',
    sidebar: p.sidebar === 'mini' ? 'mini' : 'full',
    cards: Array.isArray(p.cards) ? p.cards.slice(0, 20).map((x) => str(x, 30)) : undefined,
    ui: p.ui === 'dynamic' ? 'dynamic' : 'classic', // design: classic = new clean look (default), dynamic = earlier look
    bnFont: ['noto', 'anek', 'hind', 'baloo'].includes(p.bnFont) ? p.bnFont : 'noto',
    enFont: ['inter', 'poppins', 'manrope', 'dmsans'].includes(p.enFont) ? p.enFont : 'inter',
    chart: p.chart === 'bars' ? 'bars' : 'line',
    bgImage: /^\/media\/[A-Za-z0-9_-]{4,64}$/.test(p.bgImage || '') ? p.bgImage : '',
    veil: Math.max(50, Math.min(95, Math.round(Number(p.veil) || 85))),
    card: cleanCard(p.card), // look of the "today's income" card on the Classic dashboard
  };
  const u = await db.update('users', ctx.user._id, { prefs });
  return { user: publicUser(u) };
});

route('PUT', '/api/me/password', async (ctx) => {
  const { current, next } = ctx.body;
  if (!auth.checkPassword(current, ctx.user.passHash)) fail(400, 'বর্তমান পাসওয়ার্ড ভুল');
  await setPassword(ctx.user._id, checkNewPw(next), 'self');
  await log(ctx, 'password', 'user', ctx.user._id, 'পাসওয়ার্ড বদলানো হয়েছে');
  return { ok: true };
});

// ================= BOOTSTRAP =================
route('GET', '/api/bootstrap', async (ctx) => {
  const u = ctx.user;
  const s = calc.settings();
  const teams = db.all('teams').filter((t) => u.role !== 'team' || t._id === u.teamId)
    .map((t) => (t.merge ? { ...t, merge: { into: t.merge.into, intoName: t.merge.intoName, since: t.merge.since, at: t.merge.at } } : t));
  const teamIds = new Set(teams.map((t) => t._id));
  const vendors = db.all('vendors', (v) => v.active !== false).map((v) => (isCeo(u)
    ? { ...v, currentRate: calc.vendorRateOn(v._id, today()) }
    : { _id: v._id, name: v.name }));
  return {
    user: publicUser(u),
    settings: { clientRate: s.clientRate, bands: s.bands, paymentMethods: s.paymentMethods, company: s.company, smsReady: sms.ready(), ledgerAccess: !!((s.ledger || {}).accountsAccess), smsInvoiceAlways: sms.ready() && sms.config().invoiceMode === 'always', invoiceTerms: s.invoiceTerms != null ? s.invoiceTerms : invoice.DEFAULT_TERMS, look: s.look || { lock: false, allowColor: true, allowBg: true, prefs: null } },
    services: db.all('services').map((x) => (isCeo(u) ? x : { _id: x._id, name: x.name, category: x.category, pricing: x.pricing, active: x.active, ...(x.pricing === 'unit' ? { unit: x.unit, per: x.per, price: x.price, sources: (x.sources || []).map((src) => ({ _id: src._id, name: src.name })) } : {}) })),
    vendors,
    teams,
    members: db.all('members', (m) => teamIds.has(m.teamId)).map((m) => (isStaff(u) || m.teamId === u.teamId ? { ...m, transfers: (m.transfers || []).map(({ undo, ...t }) => t) } : { _id: m._id, name: m.name, teamId: m.teamId })),
    closedMonths: db.all('months', (m) => m.closed).map((m) => m._id),
    today: today(),
    liveOffer: offers.brief(),
  };
});

// ================= SETTINGS (CEO) =================
route('PUT', '/api/settings', async (ctx) => {
  ceoOnly(ctx);
  const b = ctx.body; const s = calc.settings();
  const patch = {};
  if (b.clientRate != null) { const r = num(b.clientRate); if (r <= 0) fail(400, 'রেট ঠিক নয়'); patch.clientRate = r; }
  if (b.bands) {
    const low = num(b.bands.low); const high = num(b.bands.high);
    if (!(low >= 0 && high > low)) fail(400, 'ব্যান্ডের সীমা ঠিক নয়');
    patch.bands = { low, high };
  }
  if (Array.isArray(b.paymentMethods)) patch.paymentMethods = b.paymentMethods.map((x) => str(x, 40)).filter(Boolean);
  if (b.look) { // CEO: one look for everyone (optional) + what employees may change
    const L = b.look; const keep = ['ui', 'theme', 'accent', 'accent2', 'preset', 'bnFont', 'enFont', 'bg', 'grad', 'density', 'chart'];
    patch.look = { lock: !!L.lock, allowColor: L.allowColor !== false, allowBg: L.allowBg !== false, prefs: L.lock && L.prefs ? Object.fromEntries(keep.filter((k) => L.prefs[k] != null).map((k) => [k, String(L.prefs[k]).slice(0, 30)])) : null };
  }
  if (b.invoiceTerms != null) patch.invoiceTerms = String(b.invoiceTerms).slice(0, 5000);
  if (b.company) patch.company = { ...s.company, ...Object.fromEntries(Object.entries(b.company).map(([k, v]) => [k, str(v, 120)])) };
  await db.update('settings', 'main', patch);
  await log(ctx, 'update', 'settings', 'main', `সেটিংস আপডেট: ${Object.keys(patch).join(', ')}`);
  return { ok: true };
});

const PRICING = ['usd', 'usd_custom', 'fixed', 'unit'];
// Panel sources for unit services (likes/followers/reviews): [{_id, name, rate}] — rate = buy price per pack.
function cleanSources(list, cur) {
  if (!Array.isArray(list)) return cur || [];
  return list.slice(0, 20).map((x) => ({ _id: str(x._id, 40) || ('src_' + Math.random().toString(36).slice(2, 10)), name: str(x.name, 60), rate: num(x.rate) })).filter((x) => x.name);
}
function unitFields(b, cur = {}) {
  const o = {};
  if (b.unit != null) o.unit = str(b.unit, 30);
  if (b.per != null) o.per = Math.max(1, Math.round(num(b.per)) || 1);
  if (b.price != null) o.price = num(b.price);
  if (b.sources != null) o.sources = cleanSources(b.sources, cur.sources);
  return o;
}
route('POST', '/api/services', async (ctx) => {
  ceoOnly(ctx);
  const b = ctx.body;
  if (!str(b.name)) fail(400, 'নাম দিন');
  const d = await db.insert('services', {
    name: str(b.name, 80), category: str(b.category, 40) || 'Other', pricing: PRICING.includes(b.pricing) ? b.pricing : 'fixed',
    standardCost: num(b.standardCost), costMode: b.costMode === 'pct' ? 'pct' : 'flat', profitPct: Math.max(0, Math.min(100, num(b.profitPct))), active: true,
    ...(b.pricing === 'unit' ? { unit: 'পিস', per: 1000, price: 0, sources: [], ...unitFields(b) } : {}),
  });
  await log(ctx, 'create', 'service', d._id, `নতুন সার্ভিস: ${d.name}`);
  return d;
});
route('PUT', '/api/services/:id', async (ctx) => {
  ceoOnly(ctx);
  const cur = db.get('services', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  const b = ctx.body; const patch = {};
  if (b.name != null) patch.name = str(b.name, 80);
  if (b.category != null) patch.category = str(b.category, 40);
  if (b.pricing) patch.pricing = PRICING.includes(b.pricing) ? b.pricing : 'fixed';
  if (b.standardCost != null) patch.standardCost = num(b.standardCost);
  if (b.active != null) patch.active = !!b.active;
  if (b.costMode != null) patch.costMode = b.costMode === 'pct' ? 'pct' : 'flat';
  if (b.profitPct != null) patch.profitPct = Math.max(0, Math.min(100, num(b.profitPct)));
  Object.assign(patch, unitFields(b, cur));
  const d = await db.update('services', cur._id, patch);
  // Optional: put the new cost rule on sales already made with this service (fixed-price lines only).
  let updated = 0;
  if (b.applyPast && d.pricing === 'fixed') {
    for (const sale of db.all('sales', (x) => (x.items || []).some((it) => it.serviceId === d._id && it.pricing === 'fixed'))) {
      const items = sale.items.map((it) => (it.serviceId === d._id && it.pricing === 'fixed' ? { ...it, cost: calc.fixedCost(d, it.price) } : it));
      await db.update('sales', sale._id, { items }); updated++;
    }
  }
  await log(ctx, 'update', 'service', d._id, `সার্ভিস আপডেট: ${d.name}${d.pricing === 'fixed' ? (d.costMode === 'pct' ? ` (প্রফিট ${d.profitPct}%)` : ` (খরচ ৳${d.standardCost})`) : ''}${updated ? ` · ${updated}টা আগের সেলে বসানো হলো` : ''}`);
  return { ...d, updated };
});

route('POST', '/api/vendors', async (ctx) => {
  ceoOnly(ctx);
  const b = ctx.body;
  if (!str(b.name)) fail(400, 'নাম দিন');
  if (!(num(b.rate) > 0)) fail(400, 'রেট দিন');
  const d = await db.insert('vendors', { name: str(b.name, 60), note: str(b.note, 200), rates: [{ rate: num(b.rate), from: isDate(b.from) ? b.from : today() }], active: true });
  await log(ctx, 'create', 'vendor', d._id, `নতুন ভ্যান্ডর: ${d.name} @ ৳${b.rate}`);
  return d;
});
route('PUT', '/api/vendors/:id', async (ctx) => {
  ceoOnly(ctx);
  const cur = db.get('vendors', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  const b = ctx.body; const patch = {};
  if (b.name != null) patch.name = str(b.name, 60);
  if (b.note != null) patch.note = str(b.note, 200);
  if (b.keywords != null) patch.keywords = str(b.keywords, 300);
  if (b.active != null) patch.active = !!b.active;
  return db.update('vendors', cur._id, patch);
});
route('POST', '/api/vendors/:id/rate', async (ctx) => {
  ceoOnly(ctx);
  const cur = db.get('vendors', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  const rate = num(ctx.body.rate); const from = isDate(ctx.body.from) ? ctx.body.from : today();
  if (!(rate > 0)) fail(400, 'রেট দিন');
  const rates = (cur.rates || []).filter((r) => r.from !== from).concat([{ rate, from }]).sort((a, z) => a.from.localeCompare(z.from));
  const d = await db.update('vendors', cur._id, { rates });
  await log(ctx, 'rate', 'vendor', d._id, `${d.name}: ৳${rate} (${from} থেকে)`);
  return d;
});

// ================= TEAMS, MEMBERS, USERS =================
route('POST', '/api/teams', async (ctx) => {
  ceoOnly(ctx);
  const b = ctx.body;
  const name = str(b.name, 40); if (!name) fail(400, 'টিমের নাম দিন');
  const username = str(b.username || name.replace(/^team\s+/i, ''), 30).toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (!username) fail(400, 'ইংরেজি ইউজারনেম দিন');
  if (db.find('users', (u) => u.username === username)) fail(409, 'এই ইউজারনেম আগে থেকেই আছে');
  const team = await db.insert('teams', { name, code: username, mode: b.mode === 'shared' ? 'shared' : 'individual', color: /^#[0-9a-fA-F]{6}$/.test(b.color || '') ? b.color : '#FF5C00', kind: b.kind === 'creative' ? 'creative' : 'sales', active: true });
  const password = auth.randomPassword();
  await ensureVaultSeed();
  await db.insert('users', { username, name, role: 'team', teamId: team._id, passHash: auth.hashPassword(password), passVault: sealPw(password), passSetAt: new Date().toISOString(), passSetBy: 'ceo', active: true, prefs: {} });
  for (const m of (b.members || []).map((x) => str(x, 60)).filter(Boolean)) await db.insert('members', { teamId: team._id, name: m, active: true });
  await log(ctx, 'create', 'team', team._id, `নতুন টিম: ${name}`);
  return { team, login: { username, password } };
});
route('PUT', '/api/teams/:id', async (ctx) => {
  const team = db.get('teams', ctx.params.id) || fail(404, 'টিম পাওয়া যায়নি');
  const b = ctx.body; const patch = {};
  if (isCeo(ctx.user)) {
    if (b.name != null) patch.name = str(b.name, 40);
    if (b.mode) patch.mode = b.mode === 'shared' ? 'shared' : 'individual';
    if (b.active != null) patch.active = !!b.active;
  } else if (ctx.user.teamId !== team._id) fail(403, 'অনুমতি নেই');
  if (b.color && /^#[0-9a-fA-F]{6}$/.test(b.color)) patch.color = b.color;
  if (b.logo != null) patch.logo = str(b.logo, 200);
  const d = await db.update('teams', team._id, patch);
  await log(ctx, 'update', 'team', d._id, `টিম আপডেট: ${d.name}`);
  return d;
});

// ---- merge one team into another (e.g. Team Firoz → Team Rising) ----
// Moves the members and every ongoing record; sales, payments, refunds, expenses and ad
// burns move only from `since` on, so older months stay in the old team's history.
// Targets and ad budgets from that month on are added into the receiving team's.
// Every change is written to the old team's `merge.undo` so it can be put back.
const MERGE_KEEP = new Set(['teams', 'users', 'activity', 'smslog', 'settings', 'months', 'reports', 'salaryRecords', 'chatMsgs', 'chatReads', 'chatProfiles', 'teamProfiles', 'targets', 'budgets']);
const MERGE_DATED = new Set(['sales', 'payments', 'refunds', 'expenses', 'burns']);
function mergePlan(from, into, since) {
  const month = since.slice(0, 7); const moves = []; const counts = {};
  const dayOf = (d) => String(d.date || d.createdAt || '').slice(0, 10);
  const saleIds = new Set(db.all('sales', (x) => x.teamId === from._id && dayOf(x) >= since).map((x) => x._id));
  for (const c of db.collections) {
    if (MERGE_KEEP.has(c)) continue;
    for (const d of db.all(c, (x) => x.teamId === from._id)) {
      if (MERGE_DATED.has(c) && !(d.saleId && saleIds.has(d.saleId)) && dayOf(d) < since) continue;
      moves.push({ c, id: d._id }); counts[c] = (counts[c] || 0) + 1;
    }
    for (const d of db.all(c, (x) => Array.isArray(x.teamIds) && x.teamIds.includes(from._id))) { moves.push({ c, id: d._id, list: true }); counts[c] = (counts[c] || 0) + 1; }
  }
  const targets = db.all('targets', (t) => t.teamId === from._id && t.month >= month);
  const budgets = db.all('budgets', (b) => b.teamId === from._id && b.month >= month);
  const sales = db.all('sales', (x) => saleIds.has(x._id));
  return { moves, counts, targets, budgets, month,
    summary: { members: db.all('members', (m) => m.teamId === from._id).map((m) => m.name), sales: sales.length, salesAmount: round(sales.reduce((a, x) => a + num(calc.saleView(x).net), 0)), counts, targets: targets.length, budgets: budgets.length, logins: db.all('users', (u) => u.teamId === from._id && u.active).map((u) => u.username) } };
}
route('POST', '/api/teams/:id/merge', async (ctx) => {
  ceoOnly(ctx);
  const from = db.get('teams', ctx.params.id) || fail(404, 'টিম পাওয়া যায়নি');
  const into = db.get('teams', ctx.body.into) || fail(400, 'কোন টিমে যোগ হবে সেটা বাছুন');
  if (from._id === into._id) fail(400, 'একই টিমে মার্জ করা যায় না');
  if (from.active === false || into.active === false) fail(400, 'দুটো টিমই সক্রিয় থাকতে হবে');
  const since = isDate(ctx.body.since) ? ctx.body.since : today().slice(0, 8) + '01';
  const plan = mergePlan(from, into, since);
  if (!ctx.body.confirm) return { preview: true, from: from.name, into: into.name, since, ...plan.summary };
  const undo = { moves: [], targets: [], budgets: [], users: [] };
  for (const m of plan.moves) {
    const d = db.get(m.c, m.id); if (!d) continue;
    if (m.list) { undo.moves.push({ c: m.c, id: m.id, teamIds: d.teamIds }); await db.update(m.c, m.id, { teamIds: [...new Set(d.teamIds.map((t) => (t === from._id ? into._id : t)))] }); }
    else { undo.moves.push({ c: m.c, id: m.id }); await db.update(m.c, m.id, { teamId: into._id }); }
  }
  for (const t of plan.targets) {
    if (t.memberId) { undo.moves.push({ c: 'targets', id: t._id }); await db.update('targets', t._id, { teamId: into._id }); continue; }
    const cur = db.find('targets', (x) => x.teamId === into._id && x.month === t.month && !x.memberId);
    if (cur) { undo.targets.push({ id: cur._id, prev: { salesTarget: cur.salesTarget, clientTarget: cur.clientTarget, bonus: cur.bonus } }); await db.update('targets', cur._id, { salesTarget: round(num(cur.salesTarget) + num(t.salesTarget)), clientTarget: num(cur.clientTarget) + num(t.clientTarget), bonus: num(cur.bonus) || num(t.bonus) }); }
    else { undo.moves.push({ c: 'targets', id: t._id }); await db.update('targets', t._id, { teamId: into._id }); }
  }
  for (const b of plan.budgets) {
    const cur = db.find('budgets', (x) => x.teamId === into._id && x.month === b.month);
    if (cur) { undo.budgets.push({ id: cur._id, prev: cur.usd }); await db.update('budgets', cur._id, { usd: round(num(cur.usd) + num(b.usd)) }); }
    else { undo.moves.push({ c: 'budgets', id: b._id }); await db.update('budgets', b._id, { teamId: into._id }); }
  }
  for (const u of db.all('users', (x) => x.teamId === from._id && x.active)) { undo.users.push(u._id); await db.update('users', u._id, { active: false }); }
  await db.update('teams', from._id, { active: false, merge: { into: into._id, intoName: into.name, since, at: new Date().toISOString(), by: ctx.user.name || ctx.user.username, undo } });
  await log(ctx, 'update', 'team', from._id, `${from.name} → ${into.name}-এ মার্জ (${since} থেকে): ${plan.summary.members.length} মেম্বার, ${plan.summary.sales}টা সেল`);
  return { ok: true, from: from.name, into: into.name, since, ...plan.summary };
});
route('POST', '/api/teams/:id/unmerge', async (ctx) => {
  ceoOnly(ctx);
  const from = db.get('teams', ctx.params.id) || fail(404, 'টিম পাওয়া যায়নি');
  const mg = from.merge || fail(400, 'এই টিম মার্জ করা হয়নি');
  const u = mg.undo || {};
  for (const m of u.moves || []) { if (!db.get(m.c, m.id)) continue; await db.update(m.c, m.id, m.teamIds ? { teamIds: m.teamIds } : { teamId: from._id }); }
  for (const t of u.targets || []) if (db.get('targets', t.id)) await db.update('targets', t.id, t.prev);
  for (const b of u.budgets || []) if (db.get('budgets', b.id)) await db.update('budgets', b.id, { usd: b.prev });
  for (const id of u.users || []) if (db.get('users', id)) await db.update('users', id, { active: true });
  await db.update('teams', from._id, { active: true, merge: null, unmergedAt: new Date().toISOString() });
  await log(ctx, 'update', 'team', from._id, `${from.name} আলাদা করা হলো (মার্জ বাতিল)`);
  return { ok: true };
});

// ===== one person moves to another team, with their own work =====
// From `since`: sales that are only theirs (all member splits = this person) move with everything hanging off them
// (payments, refunds …). Shared sales stay — the other person's part is in the old team. Their leads and their own
// targets move too. The undo is kept on the member, so the move can be put back.
function transferPlan(m, into, since, picked) {
  const month = since.slice(0, 7);
  const mine = (s) => { const sp = (s.memberSplits || []).filter((x) => x.memberId && num(x.pct) > 0); return sp.length > 0 && sp.every((x) => x.memberId === m._id); };
  const touches = (s) => (s.memberSplits || []).some((x) => x.memberId === m._id && num(x.pct) > 0);
  const inRange = (s) => String(s.date || s.createdAt || '').slice(0, 10) >= since;
  const teamSales = db.all('sales', (s) => s.teamId === m.teamId && inRange(s) && touches(s));
  // sales in the team's name (shared team, or no member marked) can't tell whose they were — the CEO ticks them
  const noName = db.all('sales', (s) => s.teamId === m.teamId && inRange(s) && !(s.memberSplits || []).some((x) => x.memberId && num(x.pct) > 0));
  const pick = new Set((picked || []).map(String));
  const solo = [...teamSales.filter(mine), ...noName.filter((s) => pick.has(s._id))]; const shared = teamSales.filter((s) => !mine(s));
  const ids = new Set(solo.map((s) => s._id));
  const moves = solo.map((s) => ({ c: 'sales', id: s._id }));
  for (const c of db.collections) {
    if (c === 'sales' || MERGE_KEEP.has(c)) continue;
    for (const d of db.all(c, (x) => x.saleId && ids.has(x.saleId) && x.teamId === m.teamId)) moves.push({ c, id: d._id });
  }
  // a client goes too when every sale of theirs in the old team is one of the moving sales
  const cids = new Set(solo.map((s) => s.clientId).filter(Boolean)); let clients = 0;
  for (const cid of cids) {
    const c = db.get('clients', cid); if (!c || c.teamId !== m.teamId) continue;
    if (db.all('sales', (x) => x.clientId === cid && x.teamId === m.teamId).every((x) => ids.has(x._id))) { moves.push({ c: 'clients', id: cid }); clients++; }
  }
  const leads = db.all('leads', (l) => l.memberId === m._id && l.teamId === m.teamId);
  leads.forEach((l) => moves.push({ c: 'leads', id: l._id }));
  const targets = db.all('targets', (t) => t.memberId === m._id && t.teamId === m.teamId && t.month >= month);
  const sum = (list) => round(list.reduce((a, x) => a + num(calc.saleView(x).net), 0));
  return { moves, targets, summary: { name: m.name, sales: solo.length, salesAmount: sum(solo), shared: shared.length, sharedAmount: sum(shared), unassigned: noName.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 300).map((s) => ({ id: s._id, date: s.date, client: (db.get('clients', s.clientId) || {}).name || '', amount: num(calc.saleView(s).net), picked: pick.has(s._id) })), clients, sharedList: shared.slice(0, 10).map((s) => ({ client: (db.get('clients', s.clientId) || {}).name || '', date: s.date, with: (s.memberSplits || []).filter((x) => x.memberId !== m._id).map((x) => (db.get('members', x.memberId) || {}).name || '?').join(', ') })), leads: leads.length, targets: targets.length } };
}
route('POST', '/api/members/:id/transfer', async (ctx) => {
  ceoOnly(ctx);
  const m = db.get('members', ctx.params.id) || fail(404, 'মেম্বার পাওয়া যায়নি');
  const from = db.get('teams', m.teamId) || fail(400, 'মেম্বারের টিম পাওয়া যায়নি');
  const into = db.get('teams', ctx.body.into) || fail(400, 'কোন টিমে যাবে সেটা বাছুন');
  if (into._id === from._id) fail(400, 'একই টিমে পাঠানো যায় না');
  if (into.active === false) fail(400, 'ওই টিম সক্রিয় নয়');
  const since = isDate(ctx.body.since) ? ctx.body.since : today().slice(0, 8) + '01';
  const plan = transferPlan(m, into, since, Array.isArray(ctx.body.saleIds) ? ctx.body.saleIds : []);
  const out = { from: from.name, into: into.name, since, ...plan.summary };
  if (!ctx.body.confirm) return { preview: true, ...out };
  const undo = { from: from._id, moves: [], at: new Date().toISOString() };
  for (const mv of [...plan.moves, ...plan.targets.map((t) => ({ c: 'targets', id: t._id }))]) {
    if (!db.get(mv.c, mv.id)) continue;
    undo.moves.push(mv); await db.update(mv.c, mv.id, { teamId: into._id });
  }
  const history = [...(m.transfers || []), { from: from._id, fromName: from.name, into: into._id, intoName: into.name, since, at: undo.at, by: ctx.user.name || ctx.user.username, sales: plan.summary.sales, undo }].slice(-5);
  await db.update('members', m._id, { teamId: into._id, transfers: history });
  await log(ctx, 'update', 'member', m._id, `${m.name}: ${from.name} → ${into.name} (${since} থেকে) · ${plan.summary.sales}টা সেল, ${plan.summary.leads}টা লিড`);
  return { ok: true, ...out };
});
route('POST', '/api/members/:id/untransfer', async (ctx) => {
  ceoOnly(ctx);
  const m = db.get('members', ctx.params.id) || fail(404, 'মেম্বার পাওয়া যায়নি');
  const list = m.transfers || []; const last = list[list.length - 1];
  if (!last || !last.undo || last.undone) fail(400, 'ফেরানোর মতো কোনো ট্রান্সফার নেই');
  if (m.teamId !== last.into) fail(400, 'এরপর আবার টিম বদলানো হয়েছে — আগে সেটা ফেরান');
  const back = db.get('teams', last.from) || fail(400, 'আগের টিম আর নেই');
  for (const mv of last.undo.moves) if (db.get(mv.c, mv.id)) await db.update(mv.c, mv.id, { teamId: back._id });
  await db.update('members', m._id, { teamId: back._id, transfers: list.map((x, i) => (i === list.length - 1 ? { ...x, undone: new Date().toISOString() } : x)) });
  await log(ctx, 'update', 'member', m._id, `${m.name}: ট্রান্সফার বাতিল — আবার ${back.name}-এ`);
  return { ok: true, into: back.name };
});

const MEMBER_FIELDS = ['name', 'phone', 'email', 'address', 'emergency', 'joinDate', 'payNumber', 'photo', 'designation', 'nid'];
route('POST', '/api/members', async (ctx) => {
  const teamId = ctx.user.role === 'team' ? ctx.user.teamId : ctx.body.teamId;
  if (ctx.user.role === 'accounts') fail(403, 'অনুমতি নেই');
  if (!db.get('teams', teamId)) fail(400, 'টিম পাওয়া যায়নি');
  const doc = { teamId, active: true };
  MEMBER_FIELDS.forEach((k) => { if (ctx.body[k] != null) doc[k] = str(ctx.body[k], 200); });
  if (!doc.name) fail(400, 'নাম দিন');
  const d = await db.insert('members', doc);
  await log(ctx, 'create', 'member', d._id, `নতুন মেম্বার: ${d.name} (${db.get('teams', teamId).name})`);
  return d;
});
route('PUT', '/api/members/:id', async (ctx) => {
  const m = db.get('members', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  if (ctx.user.role === 'team' && m.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
  if (ctx.user.role === 'accounts') fail(403, 'অনুমতি নেই');
  const patch = {};
  MEMBER_FIELDS.forEach((k) => { if (ctx.body[k] != null) patch[k] = str(ctx.body[k], 200); });
  if (ctx.body.active != null) patch.active = !!ctx.body.active;
  if (ctx.body.teamId && isCeo(ctx.user) && db.get('teams', ctx.body.teamId)) patch.teamId = ctx.body.teamId;
  const d = await db.update('members', m._id, patch);
  await log(ctx, 'update', 'member', d._id, `প্রোফাইল আপডেট: ${d.name}`);
  return d;
});

route('GET', '/api/users', async (ctx) => {
  ceoOnly(ctx);
  return db.all('users').map((u) => ({ ...publicUser(u), active: u.active, lastLogin: u.lastLogin || null, passSetAt: u.passSetAt || null, passSetBy: u.passSetBy || null, hasVault: !!u.passVault, resetRequestedAt: u.resetRequestedAt || null }));
});
// CEO: see the saved passwords (asks for the CEO password again)
route('POST', '/api/users/passwords', async (ctx) => {
  ceoOnly(ctx);
  const me = db.get('users', ctx.user._id);
  if (!auth.checkPassword(String(ctx.body.password || ''), me.passHash)) { await new Promise((r) => setTimeout(r, 600)); fail(403, 'আপনার পাসওয়ার্ড মেলেনি'); }
  await log(ctx, 'view', 'user', '', 'সেভ করা পাসওয়ার্ড দেখা হয়েছে');
  return db.all('users', (u) => u.role !== 'ceo').map((u) => ({ _id: u._id, username: u.username, name: u.name, password: u.passVault ? openPw(u.passVault) : null, passSetAt: u.passSetAt || null, passSetBy: u.passSetBy || null }));
});
route('POST', '/api/users/:id/reset', async (ctx) => {
  ceoOnly(ctx);
  const u = db.get('users', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  const password = ctx.body && ctx.body.password ? checkNewPw(ctx.body.password) : auth.randomPassword();
  await setPassword(u._id, password, 'ceo');
  await log(ctx, 'reset', 'user', u._id, `পাসওয়ার্ড রিসেট: ${u.username}`);
  return { username: u.username, password };
});
route('PUT', '/api/users/:id', async (ctx) => {
  ceoOnly(ctx);
  const u = db.get('users', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  if (u._id === ctx.user._id && ctx.body.active === false) fail(400, 'নিজের লগইন বন্ধ করা যাবে না');
  const patch = {};
  if (ctx.body.active != null) patch.active = !!ctx.body.active;
  if (ctx.body.name != null) patch.name = str(ctx.body.name, 60);
  const d = await db.update('users', u._id, patch);
  return publicUser(d);
});

// ================= CLIENTS =================
route('GET', '/api/clients', async (ctx) => {
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const first = calc.clientFirstMonths();
  const sales = db.all('sales').map(calc.saleView);
  return db.all('clients', (c) => !teamId || c.teamId === teamId).map((c) => {
    const mine = sales.filter((s) => s.clientId === c._id && s.status !== 'cancelled');
    const last = mine.map((s) => s.date).sort().pop() || null;
    const o = {
      ...c, firstMonth: first[c._id] || null, lastSale: last, salesCount: mine.length,
      lifetime: round(mine.reduce((a, s) => a + s.net, 0)), due: round(mine.reduce((a, s) => a + s.due, 0)),
    };
    if (isCeo(ctx.user)) o.lifetimeProfit = round(mine.reduce((a, s) => a + s.profit, 0));
    return o;
  }).sort((a, b) => String(b.lastSale || b.createdAt).localeCompare(String(a.lastSale || a.createdAt)));
});

const CLIENT_FIELDS = ['name', 'pageName', 'pageLink', 'phone', 'whatsapp', 'businessType', 'area', 'source', 'note', 'email'];
route('POST', '/api/clients', async (ctx) => {
  const teamId = writeTeam(ctx, defaultTeamFor(ctx, ctx.body));
  const doc = { teamId };
  CLIENT_FIELDS.forEach((k) => { doc[k] = str(ctx.body[k], k === 'note' ? 500 : 160); });
  if (!doc.name && !doc.pageName) fail(400, 'ক্লায়েন্ট বা পেজের নাম দিন');
  if (!doc.name) doc.name = doc.pageName;
  const ph = digits(doc.phone);
  if (ph.length >= 10) {
    const dup = db.find('clients', (c) => c.teamId === teamId && digits(c.phone) === ph);
    if (dup) { const e = new HttpError(409, `এই নাম্বারে আগে থেকেই ক্লায়েন্ট আছে: ${dup.name}`); e.extra = { existing: dup }; throw e; }
  }
  const d = await db.insert('clients', doc);
  await log(ctx, 'create', 'client', d._id, `নতুন ক্লায়েন্ট: ${d.name}`);
  return d;
});
route('PUT', '/api/clients/:id', async (ctx) => {
  const c = db.get('clients', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  writeTeam(ctx, c.teamId);
  const patch = {};
  CLIENT_FIELDS.forEach((k) => { if (ctx.body[k] != null) patch[k] = str(ctx.body[k], k === 'note' ? 500 : 160); });
  const d = await db.update('clients', c._id, patch);
  await log(ctx, 'update', 'client', d._id, `ক্লায়েন্ট আপডেট: ${d.name}`);
  return d;
});
route('DELETE', '/api/clients/:id', async (ctx) => {
  ceoOnly(ctx);
  const c = db.get('clients', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  if (db.find('sales', (s) => s.clientId === c._id)) fail(400, 'এই ক্লায়েন্টের সেল আছে — আগে সেল মুছুন');
  await db.remove('clients', c._id);
  await log(ctx, 'delete', 'client', c._id, `ক্লায়েন্ট মুছে ফেলা: ${c.name}`);
  return { ok: true };
});

// ================= SALES =================
const STATUSES = ['pending', 'running', 'completed', 'cancelled', 'refunded'];
function enrichSale(v, role, first) {
  const c = db.get('clients', v.clientId) || {};
  const t = db.get('teams', v.teamId) || {};
  first = first || calc.clientFirstMonths();
  const out = calc.forRole(v, role);
  out.client = { _id: c._id, name: c.name, pageName: c.pageName, phone: c.phone, pageLink: c.pageLink };
  out.teamName = t.name; out.teamColor = t.color;
  out.isNew = first[v.clientId] === monthOf(v.date);
  out.members = (calc.memberShares(v) || []).map((x) => { const m = db.get('members', x.memberId); return { memberId: x.memberId, name: m ? m.name : '?', pct: Math.round(x.share * 100) }; });
  return out;
}

route('GET', '/api/sales', async (ctx) => {
  const q = ctx.query;
  const teamId = scopeTeam(ctx, q.teamId);
  let list;
  if (q.all === '1') list = db.all('sales', (s) => !teamId || s.teamId === teamId).map(calc.saleView);
  else if (isMonth(q.from) && isMonth(q.to)) list = db.all('sales', (s) => (!teamId || s.teamId === teamId) && monthOf(s.date) >= q.from && monthOf(s.date) <= q.to).map(calc.saleView);
  else list = calc.salesIn(qMonth(q), teamId);
  if (q.clientId) list = list.filter((s) => s.clientId === q.clientId);
  const first = calc.clientFirstMonths();
  return list.sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).map((v) => enrichSale(v, ctx.user.role, first));
});

route('GET', '/api/sales/:id', async (ctx) => {
  const s = db.get('sales', ctx.params.id) || fail(404, 'সেল পাওয়া যায়নি');
  if (ctx.user.role === 'team' && s.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
  const v = enrichSale(calc.saleView(s), ctx.user.role);
  v.company = calc.settings().company;
  return v;
});

// Invoice for staff (with share link + QR). Creates the share token the first time.
route('GET', '/api/sales/:id/invoice', async (ctx) => {
  const s = db.get('sales', ctx.params.id) || fail(404, 'সেল পাওয়া যায়নি');
  if (ctx.user.role === 'team' && s.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
  await invoice.ensureToken(s);
  return invoice.build(db.get('sales', s._id), { origin: ctx.origin });
});
// Public invoice link / QR — no login. Only client-safe fields.
route('GET', '/api/public/invoice/:token', async (ctx) => {
  const tok = String(ctx.params.token || '');
  if (!/^[\w-]{16,40}$/.test(tok)) fail(404, 'Invoice not found');
  const s = db.find('sales', (x) => x.shareToken === tok);
  if (!s) fail(404, 'Invoice not found');
  return { ...invoice.build(s, { origin: ctx.origin, pub: true }), verified: true, checkedAt: new Date().toISOString() };
}, { public: true });

function cleanSplits(teamId, splits) {
  const team = db.get('teams', teamId);
  if (!team || team.mode === 'shared') return [];
  const out = (splits || []).filter((x) => x && x.memberId).map((x) => ({ memberId: x.memberId, pct: Math.max(0, Math.min(100, num(x.pct))) }))
    .filter((x) => x.pct > 0);
  out.forEach((x) => { const m = db.get('members', x.memberId); if (!m || m.teamId !== teamId) fail(400, 'মেম্বার এই টিমের নয়'); });
  if (!out.length) fail(400, 'কোন মেম্বারের সেল সেটা বাছাই করুন');
  const sum = out.reduce((a, x) => a + x.pct, 0);
  if (Math.abs(sum - 100) > 0.5) fail(400, 'মেম্বারদের ভাগ মিলে ১০০% হতে হবে');
  return out;
}

route('POST', '/api/sales', async (ctx) => {
  const b = ctx.body;
  const teamId = writeTeam(ctx, defaultTeamFor(ctx, b));
  const client = db.get('clients', b.clientId);
  if (!client || client.teamId !== teamId) fail(400, 'ক্লায়েন্ট বাছাই করুন');
  const date = isDate(b.date) ? b.date : today();
  monthOpen(ctx, monthOf(date));
  const items = calc.priceItems(b.items, date);
  if (!items.length) fail(400, 'অন্তত একটা সার্ভিস যোগ করুন');
  const gross = items.reduce((a, x) => a + x.price, 0);
  const discount = Math.max(0, num(b.discount));
  if (discount > gross) fail(400, 'ডিসকাউন্ট মোট দামের বেশি');
  if (discount > 0 && !str(b.discountReason)) fail(400, 'ডিসকাউন্টের কারণ লিখুন');
  if (b.payment && num(b.payment.amount) > 0) {
    if (!(calc.settings().paymentMethods || []).includes(b.payment.method)) fail(400, 'পেমেন্ট মেথড বাছাই করুন');
    if (num(b.payment.amount) > gross - discount + 0.5) fail(400, 'পেমেন্ট মোট দামের বেশি');
  }
  const d = await db.insert('sales', {
    teamId, clientId: client._id, date, items, discount, discountReason: str(b.discountReason, 200),
    memberSplits: cleanSplits(teamId, b.memberSplits), status: STATUSES.includes(b.status) && b.status !== 'refunded' ? b.status : 'pending',
    endDate: isDate(b.endDate) ? b.endDate : null, note: str(b.note, 500), createdBy: ctx.user._id, leadId: b.leadId || null,
  });
  // Optional first payment in the same step
  if (b.payment && num(b.payment.amount) > 0) {
    // payment SMS is skipped here: the invoice SMS already covers this payment
    try { await addPayment(ctx, d, { ...b.payment, sendSms: false }); } catch (e) { await db.remove('sales', d._id); throw e; }
  }
  if (b.leadId) { const l = db.get('leads', b.leadId); if (l && l.teamId === teamId) await db.update('leads', l._id, { stage: 'won', saleId: d._id }); }
  const v = calc.saleView(d);
  await log(ctx, 'create', 'sale', d._id, `নতুন সেল: ${client.name} — ৳${v.total}`);
  const out = enrichSale(calc.saleView(db.get('sales', d._id)), ctx.user.role);
  // "SMS পাঠাবেন? হ্যাঁ" in the form → invoice SMS to the client's number right away
  // CEO can make it mandatory (settings → SMS → "সবসময় যাবে"): then it goes no matter what the form said.
  if (b.sendSms || (sms.ready() && sms.config().invoiceMode === 'always')) {
    const r = await sendInvoiceSms(ctx, db.get('sales', d._id));
    out.sms = r.ok ? { ok: true, to: client.phone || '' } : { ok: false, error: r.error, to: client.phone || '' };
  }
  return out;
});

// Live total + margin band while typing (no cost/profit returned).
route('POST', '/api/sales/preview', async (ctx) => {
  const date = isDate(ctx.body.date) ? ctx.body.date : today();
  let items;
  try { items = calc.priceItems((ctx.body.items || []).filter((i) => i && i.serviceId), date); } catch { return { total: 0, band: 'na' }; }
  const gross = items.reduce((a, x) => a + x.price, 0);
  const total = Math.max(0, gross - num(ctx.body.discount));
  const cost = items.reduce((a, x) => a + x.cost, 0);
  return { gross: round(gross), total: round(total), band: total > 0 ? calc.bandFor(((total - cost) / total) * 100) : 'na' };
});

route('PUT', '/api/sales/:id', async (ctx) => {
  const s = db.get('sales', ctx.params.id) || fail(404, 'সেল পাওয়া যায়নি');
  writeTeam(ctx, s.teamId);
  monthOpen(ctx, monthOf(s.date));
  const b = ctx.body; const patch = {};
  const date = isDate(b.date) ? b.date : s.date;
  if (date !== s.date) { monthOpen(ctx, monthOf(date)); patch.date = date; }
  if (b.clientId) {
    const c = db.get('clients', b.clientId);
    if (!c || c.teamId !== s.teamId) fail(400, 'ক্লায়েন্ট বাছাই করুন');
    patch.clientId = c._id;
  }
  if (b.items) patch.items = calc.priceItems(b.items, date, s.items);
  const items = patch.items || s.items;
  const gross = items.reduce((a, x) => a + x.price, 0);
  if (b.discount != null) {
    patch.discount = Math.max(0, num(b.discount));
    if (patch.discount > 0 && !str(b.discountReason != null ? b.discountReason : s.discountReason)) fail(400, 'ডিসকাউন্টের কারণ লিখুন');
  }
  if ((patch.discount != null ? patch.discount : s.discount || 0) > gross) fail(400, 'ডিসকাউন্ট মোট দামের বেশি');
  if (b.discountReason != null) patch.discountReason = str(b.discountReason, 200);
  if (b.memberSplits) patch.memberSplits = cleanSplits(s.teamId, b.memberSplits);
  if (b.status && STATUSES.includes(b.status) && b.status !== 'refunded') patch.status = b.status;
  if (b.endDate !== undefined) patch.endDate = isDate(b.endDate) ? b.endDate : null;
  if (b.note != null) patch.note = str(b.note, 500);
  const preview = calc.saleView({ ...s, ...patch });
  if (preview.paid > preview.total + 0.5) fail(400, 'নতুন মোট দাম ইতিমধ্যে পাওয়া টাকার চেয়ে কম');
  const d = await db.update('sales', s._id, patch);
  const v = calc.saleView(d);
  await log(ctx, 'update', 'sale', d._id, `সেল আপডেট: ${(db.get('clients', d.clientId) || {}).name} — ৳${v.total}`);
  return enrichSale(v, ctx.user.role);
});

route('DELETE', '/api/sales/:id', async (ctx) => {
  const s = db.get('sales', ctx.params.id) || fail(404, 'সেল পাওয়া যায়নি');
  if (!isCeo(ctx.user)) {
    writeTeam(ctx, s.teamId);
    monthOpen(ctx, monthOf(s.date));
    if (db.find('payments', (p) => p.saleId === s._id && p.verified)) fail(400, 'ভেরিফাইড পেমেন্ট আছে — CEO ছাড়া মোছা যাবে না');
  }
  for (const p of db.all('payments', (x) => x.saleId === s._id)) await db.remove('payments', p._id);
  for (const r of db.all('refunds', (x) => x.saleId === s._id)) await db.remove('refunds', r._id);
  await db.remove('sales', s._id);
  await log(ctx, 'delete', 'sale', s._id, `সেল মুছে ফেলা: ${(db.get('clients', s.clientId) || {}).name} (${s.date})`);
  return { ok: true };
});

// ================= SMS (payment confirmation) =================
const maskKey = (k) => (k ? k.slice(0, 4) + '••••••' + k.slice(-3) : '');
route('GET', '/api/sms', async (ctx) => {
  ceoOnly(ctx);
  const c = sms.config();
  return {
    ...c, apiKey: maskKey(c.apiKey), hasKey: !!c.apiKey, secretKey: maskKey(c.secretKey), hasSecret: !!c.secretKey, reveUrl: sms.REVE_URL, presets: sms.PRESETS, defaultTemplate: sms.DEFAULT_TEMPLATE,
    preview: sms.render(c.template, { name: 'Rahim', amount: '5,000', method: 'City Bank', trx: ' (TrxID: CB12345678)', trxid: 'CB12345678', invoice: 'MB-261206-A1B2', due: '0', total: '5,000', date: today(), company: 'MOAS BD' }),
    defaultInvoiceTemplate: sms.INVOICE_TEMPLATE,
    log: db.all('smslog').sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30),
  };
});
route('PUT', '/api/sms', async (ctx) => {
  ceoOnly(ctx);
  const b = ctx.body; const cur = calc.settings().sms || {};
  const next = { ...cur };
  if (b.enabled != null) next.enabled = !!b.enabled;
  if (b.provider != null) next.provider = sms.PRESETS[b.provider] ? b.provider : 'reve';
  if (b.apiKey != null && String(b.apiKey).trim() && !String(b.apiKey).includes('••')) next.apiKey = str(b.apiKey, 200);
  if (b.secretKey != null && String(b.secretKey).trim() && !String(b.secretKey).includes('••')) next.secretKey = str(b.secretKey, 200);
  if (b.senderId != null) next.senderId = str(b.senderId, 40);
  if (b.url != null) next.url = str(b.url, 500);
  if (b.method != null) next.method = b.method === 'POST' ? 'POST' : 'GET';
  if (b.okText != null) next.okText = str(b.okText, 60);
  if (b.invoiceMode != null) next.invoiceMode = b.invoiceMode === 'always' ? 'always' : 'optional';
  if (b.trigger != null) next.trigger = ['added', 'verified'].includes(b.trigger) ? b.trigger : 'manual';
  if (b.invoiceTemplate != null) next.invoiceTemplate = String(b.invoiceTemplate).slice(0, 480);
  if (b.template != null) next.template = String(b.template).slice(0, 480);
  await db.update('settings', 'main', { sms: next });
  await log(ctx, 'update', 'settings', 'main', 'SMS সেটিংস আপডেট');
  return { ok: true };
});
route('POST', '/api/sms/test', async (ctx) => {
  ceoOnly(ctx);
  const r = await sms.send(ctx.body.phone, str(ctx.body.message, 480) || 'Test SMS from MOAS BD Sales Track. SMS is working!', { kind: 'test' });
  if (!r.ok) fail(400, 'SMS যায়নি: ' + r.error);
  return r;
});
// Invoice SMS for one sale (total / paid / due + verify link). Anyone who can see the sale.
async function sendInvoiceSms(ctx, s) {
  const token = await invoice.ensureToken(s);
  const c = db.get('clients', s.clientId) || {};
  const link = `${String(ctx.origin || '').replace(/\/$/, '')}/v/${token}`;
  const r = await sms.send(c.phone, sms.invoiceMessage(db.get('sales', s._id), link), { kind: 'invoice', saleId: s._id, teamId: s.teamId, client: c.name || '', clientId: c._id || '', by: ctx.user.name || ctx.user.username });
  if (r.ok) await db.update('sales', s._id, { invoiceSmsAt: new Date().toISOString() });
  return r;
}
route('POST', '/api/sales/:id/sms', async (ctx) => {
  const s = db.get('sales', ctx.params.id) || fail(404, 'সেল পাওয়া যায়নি');
  if (ctx.user.role === 'team' && s.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
  const r = await sendInvoiceSms(ctx, s);
  if (!r.ok) fail(400, 'SMS যায়নি: ' + r.error);
  return r;
});
// SMS room: history, stats, campaigns (CEO)
route('GET', '/api/sms/log', async (ctx) => {
  if (ctx.user.role === 'accounts') fail(403, 'অনুমতি নেই');
  const q = ctx.query; const term = String(q.q || '').toLowerCase();
  const own = ctx.user.role === 'team' ? ctx.user.teamId : (q.teamId || '');
  const teamOf = (l) => l.teamId || (l.saleId && (db.get('sales', l.saleId) || {}).teamId) || '';
  const mine = (l) => !own || teamOf(l) === own;
  let list = db.all('smslog', (l) => mine(l) && (!q.status || (q.status === 'ok' ? l.ok : !l.ok)) && (!q.kind || l.kind === q.kind) && (!q.campaignId || l.campaignId === q.campaignId)
    && (!term || [l.client, l.to, l.message, l.campaign].join(' ').toLowerCase().includes(term)));
  list = list.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const all = db.all('smslog', mine); const m = today().slice(0, 7);
  const parts = (t) => { const uni = /[^\x00-\x7F]/.test(t || ''); const n = String(t || '').length; return n <= (uni ? 70 : 160) ? 1 : Math.ceil(n / (uni ? 67 : 153)); };
  return {
    stats: {
      total: all.length, ok: all.filter((l) => l.ok).length, failed: all.filter((l) => !l.ok).length,
      month: all.filter((l) => String(l.at).slice(0, 7) === m && l.ok).length,
      parts: all.filter((l) => l.ok).reduce((a, l) => a + parts(l.message), 0),
      clients: new Set(all.filter((l) => l.ok && l.to).map((l) => l.to)).size,
    },
    total: list.length, rows: list.slice(0, Math.min(500, Number(q.limit) || 200)),
  };
});
route('GET', '/api/sms/campaigns', async (ctx) => {
  ceoOnly(ctx);
  return db.all('campaigns').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 50)
    .map((c) => ({ ...c, recipients: undefined, total: (c.recipients || []).length }));
});
route('POST', '/api/sms/campaigns', async (ctx) => {
  ceoOnly(ctx);
  if (!sms.ready()) fail(400, 'আগে সেটিংস → SMS থেকে API key দিয়ে SMS চালু করুন');
  const b = ctx.body;
  const message = String(b.message || '').trim().slice(0, 600);
  if (!message) fail(400, 'মেসেজ লিখুন');
  let clients;
  if (b.audience === 'team') clients = db.all('clients', (c) => c.teamId === b.teamId);
  else if (b.audience === 'pick') { const ids = new Set(Array.isArray(b.clientIds) ? b.clientIds : []); clients = db.all('clients', (c) => ids.has(c._id)); }
  else clients = db.all('clients');
  const seen = new Set(); const recipients = [];
  clients.forEach((c) => { const n = sms.bdNumber(c.phone); if (n && !seen.has(n)) { seen.add(n); recipients.push({ clientId: c._id, name: c.name || '', phone: n }); } });
  if (!recipients.length) fail(400, 'বাছাই করা ক্লায়েন্টদের কারো সঠিক ফোন নাম্বার নেই');
  const camp = await db.insert('campaigns', { name: str(b.name, 80) || 'SMS ক্যাম্পেইন', message, audience: b.audience || 'all', recipients, sent: 0, failed: 0, status: 'sending', by: ctx.user.name || ctx.user.username });
  await log(ctx, 'create', 'campaign', camp._id, `SMS ক্যাম্পেইন: ${camp.name} (${recipients.length} জন)`);
  sms.runCampaign(camp._id);
  return { ...camp, recipients: undefined, total: recipients.length };
});
route('POST', '/api/sms/campaigns/:id/stop', async (ctx) => {
  ceoOnly(ctx);
  const c = db.get('campaigns', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  return db.update('campaigns', c._id, { status: 'stopped' });
});
route('POST', '/api/payments/:id/sms', async (ctx) => {
  if (ctx.user.role === 'accounts') fail(403, 'অনুমতি নেই');
  const p = db.get('payments', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  const s = db.get('sales', p.saleId) || fail(404, 'সেল পাওয়া যায়নি');
  if (ctx.user.role === 'team' && s.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
  const c = db.get('clients', s.clientId) || {};
  const r = await sms.send(c.phone, sms.messageFor(p), { kind: 'payment', paymentId: p._id, saleId: s._id, teamId: s.teamId, client: c.name || '', manual: true });
  if (!r.ok) fail(400, 'SMS যায়নি: ' + r.error);
  await db.update('payments', p._id, { smsSentAt: new Date().toISOString() });
  return r;
});

// ================= PAYMENTS =================
async function addPayment(ctx, sale, p) {
  const s = calc.settings();
  const amount = round(num(p.amount));
  if (!(amount > 0)) fail(400, 'টাকার পরিমাণ দিন');
  if (!(s.paymentMethods || []).includes(p.method)) fail(400, 'পেমেন্ট মেথড বাছাই করুন');
  const trxId = str(p.trxId, 60);
  if (trxId && db.find('payments', (x) => x.trxId && x.trxId.toLowerCase() === trxId.toLowerCase())) fail(409, 'এই TrxID আগে একবার এন্ট্রি হয়েছে');
  const v = calc.saleView(sale);
  if (v.paid + amount > v.total + 0.5) fail(400, `বাকি আছে মাত্র ৳${round(v.total - v.paid)}`);
  const date = isDate(p.date) ? p.date : today();
  const staff = isStaff(ctx.user);
  const d = await db.insert('payments', {
    saleId: sale._id, teamId: sale.teamId, date, amount, method: p.method, trxId, proof: str(p.proof, 200), note: str(p.note, 200),
    receivedBy: str(p.receivedBy, 60), verified: staff, verifiedBy: staff ? ctx.user._id : null, verifiedAt: staff ? new Date().toISOString() : null,
    addedBy: ctx.user._id,
  });
  await log(ctx, 'create', 'payment', d._id, `পেমেন্ট ৳${amount} (${p.method}) — ${(db.get('clients', sale.clientId) || {}).name}`);
  sms.onPayment(d, 'added', !!p.sendSms); // confirmation SMS (background) — when ticked, or by the auto rule
  return d;
}
route('POST', '/api/sales/:id/payments', async (ctx) => {
  const s = db.get('sales', ctx.params.id) || fail(404, 'সেল পাওয়া যায়নি');
  if (ctx.user.role === 'team' && s.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
  if (ctx.user.role === 'team') monthOpen(ctx, monthOf(isDate(ctx.body.date) ? ctx.body.date : today()));
  await addPayment(ctx, s, ctx.body);
  return enrichSale(calc.saleView(db.get('sales', s._id)), ctx.user.role);
});
route('GET', '/api/payments', async (ctx) => {
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const month = qMonth(ctx.query);
  let list = db.all('payments', (p) => (!teamId || p.teamId === teamId) && (ctx.query.unverified === '1' ? !p.verified : monthOf(p.date) === month));
  return list.sort((a, b) => b.date.localeCompare(a.date)).map((p) => {
    const s = db.get('sales', p.saleId) || {}; const c = db.get('clients', s.clientId) || {}; const t = db.get('teams', p.teamId) || {};
    return { ...p, clientName: c.name, teamName: t.name, saleDate: s.date };
  });
});
// CEO fixes a payment entered wrong — mostly the method ("bKash CEO" that really went to Nafi's bKash).
// Every change is kept on the payment (edits) and in the activity log.
route('PUT', '/api/payments/:id', async (ctx) => {
  ceoOnly(ctx);
  const p = db.get('payments', ctx.params.id) || fail(404, 'পেমেন্ট পাওয়া যায়নি');
  const sale = db.get('sales', p.saleId) || fail(404, 'সেল পাওয়া যায়নি');
  const b = ctx.body || {}; const methods = calc.settings().paymentMethods || [];
  const next = {
    method: b.method != null ? str(b.method, 60) : p.method,
    amount: b.amount != null ? round(num(b.amount)) : p.amount,
    date: b.date != null ? (isDate(b.date) ? b.date : fail(400, 'তারিখ ঠিক নয়')) : p.date,
    trxId: b.trxId != null ? str(b.trxId, 60) : (p.trxId || ''),
    note: b.note != null ? str(b.note, 200) : (p.note || ''),
  };
  if (!next.method || (!methods.includes(next.method) && next.method !== p.method)) fail(400, 'পেমেন্ট মাধ্যম বাছাই করুন');
  if (!(next.amount > 0)) fail(400, 'টাকার পরিমাণ দিন');
  if (next.trxId && next.trxId.toLowerCase() !== String(p.trxId || '').toLowerCase() && db.find('payments', (x) => x._id !== p._id && x.trxId && x.trxId.toLowerCase() === next.trxId.toLowerCase())) fail(409, 'এই TrxID অন্য একটা পেমেন্টে আছে');
  const v = calc.saleView(sale);
  if (v.paid - num(p.amount) + next.amount > v.total + 0.5) fail(400, `এই সেলে সর্বোচ্চ ৳${round(v.total - v.paid + num(p.amount))} নেওয়া যায়`);
  const NAMES = { method: 'মাধ্যম', amount: 'টাকা', date: 'তারিখ', trxId: 'TrxID', note: 'নোট' };
  const changes = Object.keys(next).filter((k) => String(next[k] ?? '') !== String(p[k] ?? '')).map((k) => ({ field: k, from: p[k] ?? '', to: next[k] }));
  if (!changes.length) return p;
  const edits = [...(p.edits || []), { at: new Date().toISOString(), by: ctx.user.name || 'CEO', changes }].slice(-30);
  const d = await db.update('payments', p._id, { ...next, edits });
  const c = db.get('clients', sale.clientId) || {};
  await log(ctx, 'update', 'payment', p._id, `পেমেন্ট এডিট (${c.name || ''}): ` + changes.map((x) => `${NAMES[x.field]} ${x.from || '—'} → ${x.to || '—'}`).join(', '));
  return d;
});
route('PUT', '/api/payments/:id/verify', async (ctx) => {
  staffOnly(ctx);
  const p = db.get('payments', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  const verified = ctx.body.verified !== false;
  const d = await db.update('payments', p._id, { verified, verifiedBy: verified ? ctx.user._id : null, verifiedAt: verified ? new Date().toISOString() : null });
  await log(ctx, verified ? 'verify' : 'unverify', 'payment', p._id, `পেমেন্ট ${verified ? 'ভেরিফাইড' : 'আনভেরিফাইড'}: ৳${p.amount} ${p.trxId || ''}`);
  if (verified) sms.onPayment(d, 'verified');
  return d;
});
route('DELETE', '/api/payments/:id', async (ctx) => {
  const p = db.get('payments', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  if (ctx.user.role === 'team') {
    if (p.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
    if (p.verified) fail(400, 'ভেরিফাইড পেমেন্ট টিম মুছতে পারবে না');
    monthOpen(ctx, monthOf(p.date));
  }
  await db.remove('payments', p._id);
  await log(ctx, 'delete', 'payment', p._id, `পেমেন্ট মুছে ফেলা: ৳${p.amount}`);
  return { ok: true };
});

// ================= REFUNDS =================
// Where the client wants the money: mobile wallet number or bank details
const WALLETS = ['bkash', 'nagad', 'rocket', 'upay'];
function payToFrom(b, required) {
  const x = b.payTo || {};
  const channel = [...WALLETS, 'bank', 'cash'].includes(x.channel) ? x.channel : '';
  if (!channel) { if (required) fail(400, 'কোথায় টাকা যাবে (bKash/Nagad/ব্যাংক) বাছাই করুন'); return null; }
  const out = { channel, name: str(x.name, 120) };
  if (WALLETS.includes(channel)) {
    out.number = normPhone(x.number) || ''; if (!out.number) fail(400, 'যে নাম্বারে টাকা যাবে সেটা ঠিকভাবে দিন (01XXXXXXXXX)');
    out.walletType = ['personal', 'agent', 'merchant'].includes(x.walletType) ? x.walletType : 'personal';
  } else if (channel === 'bank') {
    out.bankName = str(x.bankName, 80); out.accountNo = str(x.accountNo, 40); out.branch = str(x.branch, 80); out.routing = str(x.routing, 20);
    if (!out.bankName || !out.accountNo || !out.name) fail(400, 'ব্যাংকের নাম, অ্যাকাউন্ট নাম্বার আর অ্যাকাউন্টের নাম দিন');
  }
  return out;
}
const refundView = (r) => {
  const s = db.get('sales', r.saleId) || {}; const c = db.get('clients', s.clientId) || {}; const t = db.get('teams', r.teamId) || {};
  const uName = (id) => { const u = id && db.get('users', id); return u ? u.name || u.username : ''; };
  const { proofId, ...rest } = r;
  return { ...rest, hasProof: !!proofId, clientName: c.name, clientPage: c.pageName || '', clientPhone: c.phone || '', teamName: t.name, saleDate: s.date, saleNet: calc.saleView(s).net || 0,
    requestedByName: uName(r.requestedBy), decidedByName: uName(r.decidedBy), paidByName: uName(r.paidBy), confirmedByName: uName(r.confirmedBy) };
};
route('GET', '/api/refunds', async (ctx) => {
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const month = ctx.query.month;
  // open work (waiting / to pay / to confirm) shows whatever the month
  const open = (r) => r.status === 'pending' || r.status === 'approved' || (r.status === 'paid' && !r.confirmed);
  return db.all('refunds', (r) => (!teamId || r.teamId === teamId) && (!isMonth(month) || monthOf(r.requestedAt) === month || open(r)))
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)).map(refundView);
});
route('GET', '/api/refunds/:id/proof', async (ctx) => {
  const r = db.get('refunds', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  if (ctx.user.role === 'team' && r.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
  const b = r.proofId && await db.blobGet(r.proofId); if (!b) fail(404, 'প্রুফ নেই');
  return { dataUrl: `data:${b.type};base64,${b.data}` };
});
route('POST', '/api/refunds', async (ctx) => {
  const s = db.get('sales', ctx.body.saleId) || fail(404, 'সেল পাওয়া যায়নি');
  if (ctx.user.role === 'team' && s.teamId !== ctx.user.teamId) fail(403, 'অনুমতি নেই');
  const v = calc.saleView(s);
  const pendingAmt = db.all('refunds', (r) => r.saleId === s._id && r.status === 'pending').reduce((a, r) => a + r.amount, 0);
  const amount = round(num(ctx.body.amount));
  const max = round(v.paid - v.refunded - pendingAmt);
  if (!(amount > 0)) fail(400, 'রিফান্ডের টাকা দিন');
  if (amount > max + 0.5) fail(400, `সর্বোচ্চ রিফান্ড করা যাবে ৳${max}`);
  const reasonType = ['client_cancel', 'ad_rejected', 'delivery_issue', 'unused_dollar', 'other'].includes(ctx.body.reasonType) ? ctx.body.reasonType : 'other';
  const payTo = payToFrom(ctx.body, true);
  const d = await db.insert('refunds', {
    saleId: s._id, teamId: s.teamId, amount, reasonType, reason: str(ctx.body.reason, 400), status: isCeo(ctx.user) ? 'approved' : 'pending',
    payTo, payFrom: isCeo(ctx.user) ? str(ctx.body.payFrom, 60) : '',
    requestedAt: new Date().toISOString(), requestedBy: ctx.user._id, decidedAt: isCeo(ctx.user) ? new Date().toISOString() : null, decidedBy: isCeo(ctx.user) ? ctx.user._id : null,
  });
  await syncRefundStatus(s._id);
  await log(ctx, 'create', 'refund', d._id, `রিফান্ড রিকোয়েস্ট ৳${amount} — ${(db.get('clients', s.clientId) || {}).name}`);
  return refundView(d);
});
async function syncRefundStatus(saleId) {
  const v = calc.saleView(db.get('sales', saleId));
  if (v.total > 0 && v.refunded >= v.total - 0.5 && v.status !== 'refunded') await db.update('sales', saleId, { status: 'refunded', statusBeforeRefund: v.status });
  else if (v.status === 'refunded' && v.refunded < v.total - 0.5) await db.update('sales', saleId, { status: v.statusBeforeRefund || 'completed' });
}
route('PUT', '/api/refunds/:id', async (ctx) => {
  const r = db.get('refunds', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  const b = ctx.body; const patch = {}; const now = new Date().toISOString();
  const ownTeam = ctx.user.role === 'team' && r.teamId === ctx.user.teamId;
  if (b.status === 'approved' || b.status === 'rejected') {
    ceoOnly(ctx);
    if (r.status !== 'pending') fail(400, 'আগেই সিদ্ধান্ত নেওয়া হয়েছে');
    Object.assign(patch, { status: b.status, decidedAt: now, decidedBy: ctx.user._id, ceoNote: str(b.ceoNote, 300) });
    if (b.status === 'approved' && b.payFrom != null) patch.payFrom = str(b.payFrom, 60);
  } else if (b.status === 'paid') {
    staffOnly(ctx);
    if (r.status !== 'approved') fail(400, 'আগে CEO অ্যাপ্রুভ করবে');
    const method = str(b.method, 60); if (!method) fail(400, 'কোন অ্যাকাউন্ট থেকে টাকা দিলেন বাছাই করুন');
    Object.assign(patch, { status: 'paid', method, payFrom: method, trxId: str(b.trxId, 60), paidNote: str(b.paidNote, 300), paidAt: now, paidBy: ctx.user._id });
    const m = /^data:(image\/(?:png|jpe?g|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(String(b.proof || ''));
    if (m) {
      if (Buffer.byteLength(m[2], 'base64') > 2.5 * 1024 * 1024) fail(400, 'প্রুফের ছবি অনেক বড়');
      patch.proofId = db.newId(); await db.blobPut(patch.proofId, { type: m[1].toLowerCase(), data: m[2], owner: ctx.user._id, at: now });
    }
  } else if (b.confirm != null) {
    // the team that asked confirms the client actually got the money
    if (!ownTeam && !isStaff(ctx.user)) fail(403, 'অনুমতি নেই');
    if (r.status !== 'paid') fail(400, 'টাকা দেওয়ার পরেই নিশ্চিত করা যাবে');
    Object.assign(patch, b.confirm ? { confirmed: true, confirmedAt: now, confirmedBy: ctx.user._id, confirmNote: str(b.confirmNote, 300) } : { confirmed: false, confirmedAt: null, confirmedBy: null });
  } else if (b.payTo || b.payFrom != null) {
    // fix the details before the money goes out
    if (!(ownTeam || isStaff(ctx.user))) fail(403, 'অনুমতি নেই');
    if (r.status === 'paid' || r.status === 'rejected') fail(400, 'এখন আর বদলানো যাবে না');
    if (b.payTo) patch.payTo = payToFrom(b, true);
    if (b.payFrom != null && isStaff(ctx.user)) patch.payFrom = str(b.payFrom, 60);
  } else fail(400, 'স্ট্যাটাস ঠিক নয়');
  const d = await db.update('refunds', r._id, patch);
  await syncRefundStatus(r.saleId);
  if (d.status === 'paid' && expense) { try { await expense.syncRefund(d); } catch (e) { console.warn('[expense] refund sync', e.message); } }
  await log(ctx, patch.status || (b.confirm != null ? 'confirm' : 'update'), 'refund', r._id, `রিফান্ড ${patch.status || (b.confirm ? 'ক্লায়েন্ট পেয়েছে — নিশ্চিত' : 'আপডেট')}: ৳${r.amount}`);
  return refundView(d);
});

// ================= LEADS =================
const STAGES = ['new', 'talking', 'proposal', 'won', 'lost'];
route('GET', '/api/leads', async (ctx) => {
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  return db.all('leads', (l) => !teamId || l.teamId === teamId).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
});
const LEAD_FIELDS = ['name', 'pageName', 'pageLink', 'phone', 'service', 'source', 'note', 'lostReason', 'nextFollowUp'];
// Facebook page link → https://facebook.com/... ('' when it isn't a real page link)
function normLink(v) {
  let x = String(v || '').trim(); if (!x) return '';
  if (!/^https?:\/\//i.test(x)) x = 'https://' + x.replace(/^\/+/, '');
  return /^https?:\/\/(www\.|m\.|web\.|business\.)?(facebook\.com|fb\.com|fb\.me|fb\.watch|instagram\.com)\/[^\s]{2,}/i.test(x) ? x.slice(0, 300) : '';
}
// Who on the team brought the lead (incentives are per person)
function leadMember(teamId, id) {
  if (!id) return null;
  const m = db.get('members', id); if (!m || m.teamId !== teamId) fail(400, 'মেম্বার এই টিমের নয়');
  return m._id;
}
// Bangladeshi numbers → 01XXXXXXXXX; other countries keep +country format.
function normPhone(v) {
  let d = String(v || '').replace(/[০-৯]/g, (x) => String('০১২৩৪৫৬৭৮৯'.indexOf(x))).replace(/[^\d+]/g, '');
  const plus = d.startsWith('+'); d = d.replace(/\D/g, '');
  if (/^(?:88)?01[3-9]\d{8}$/.test(d)) return d.slice(-11);
  if (/^1[3-9]\d{8}$/.test(d)) return '0' + d;
  if (d.length >= 8 && d.length <= 15) return (plus || d.length > 11 ? '+' : '') + d;
  return '';
}
const phoneKey = (v) => String(v || '').replace(/\D/g, '').slice(-10);
route('POST', '/api/leads', async (ctx) => {
  const teamId = writeTeam(ctx, defaultTeamFor(ctx, ctx.body));
  const doc = { teamId, stage: STAGES.includes(ctx.body.stage) ? ctx.body.stage : 'new', value: num(ctx.body.value) };
  LEAD_FIELDS.forEach((k) => { doc[k] = str(ctx.body[k], 300); });
  if (doc.phone) doc.phone = normPhone(doc.phone) || doc.phone;
  if (doc.pageLink) { doc.pageLink = normLink(doc.pageLink); if (!doc.pageLink) fail(400, 'পেজ লিংক ঠিক নয় — facebook.com/... লিংক দিন'); }
  doc.memberId = leadMember(teamId, ctx.body.memberId); doc.by = ctx.user._id; doc.byName = ctx.user.name || ctx.user.username;
  if (!doc.name && !doc.pageName && !doc.phone) fail(400, 'নাম বা ফোন নাম্বার দিন');
  if (doc.phone && db.find('leads', (l) => l.teamId === teamId && phoneKey(l.phone) === phoneKey(doc.phone))) fail(409, 'এই নাম্বারের লিড আগে থেকেই আছে');
  doc.logs = [];
  if (ctx.body.firstTalk) { doc.logs.push({ at: new Date().toISOString(), date: today(), text: str(ctx.body.firstTalk, 1000), by: ctx.user.name || ctx.user.username }); doc.lastContact = today(); }
  const d = await db.insert('leads', doc);
  await log(ctx, 'create', 'lead', d._id, `নতুন লিড: ${d.name || d.pageName}`);
  return d;
});
// Many numbers at once (pasted WhatsApp text / screenshot). Skips numbers already in leads or clients.
route('POST', '/api/leads/bulk', async (ctx) => {
  const teamId = writeTeam(ctx, defaultTeamFor(ctx, ctx.body));
  const list = Array.isArray(ctx.body.items) ? ctx.body.items.slice(0, 300) : [];
  const service = str(ctx.body.service, 120); const note = str(ctx.body.note, 1000); const source = str(ctx.body.source, 60) || 'WhatsApp';
  const known = new Set(db.all('leads', (l) => l.teamId === teamId).map((l) => phoneKey(l.phone)).filter(Boolean));
  const clientKeys = new Set(db.all('clients', (c) => c.teamId === teamId).map((c) => phoneKey(c.phone)).filter(Boolean));
  const added = []; const skipped = [];
  const bulkMember = leadMember(teamId, ctx.body.memberId);
  for (const it of list) {
    const phone = normPhone(it.phone);
    if (!phone) continue;
    const k = phoneKey(phone);
    if (known.has(k)) { skipped.push({ phone, why: 'lead' }); continue; }
    if (clientKeys.has(k)) { skipped.push({ phone, why: 'client' }); continue; }
    known.add(k);
    const doc = { teamId, stage: 'new', value: 0, name: str(it.name, 120), pageName: str(it.pageName, 160), pageLink: normLink(it.pageLink), phone, service, source, note: '', lostReason: '', nextFollowUp: '', logs: [], memberId: bulkMember, by: ctx.user._id, byName: ctx.user.name || ctx.user.username };
    if (note) { doc.logs.push({ at: new Date().toISOString(), date: today(), text: note, by: ctx.user.name || ctx.user.username }); doc.lastContact = today(); }
    added.push(await db.insert('leads', doc));
  }
  if (added.length) await log(ctx, 'create', 'lead', added[0]._id, `${added.length}টা নতুন লিড (একসাথে)`);
  return { added: added.length, skipped };
});
// "What did we talk about" — adds to the lead's conversation history.
route('POST', '/api/leads/:id/log', async (ctx) => {
  const l = db.get('leads', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  writeTeam(ctx, l.teamId);
  const text = str(ctx.body.text, 1000);
  const patch = { logs: [...(l.logs || []), ...(text ? [{ at: new Date().toISOString(), date: today(), text, by: ctx.user.name || ctx.user.username }] : [])].slice(-100), lastContact: today() };
  if (ctx.body.stage && STAGES.includes(ctx.body.stage)) patch.stage = ctx.body.stage;
  if (ctx.body.nextFollowUp != null) patch.nextFollowUp = str(ctx.body.nextFollowUp, 10);
  if (ctx.body.service != null) patch.service = str(ctx.body.service, 120);
  if (patch.stage === 'lost' && !(ctx.body.lostReason || l.lostReason)) fail(400, 'কেন হারালেন লিখুন');
  if (ctx.body.lostReason) patch.lostReason = str(ctx.body.lostReason, 300);
  return db.update('leads', l._id, patch);
});
// CEO AI — questions about sales, answered from the live data.
route('POST', '/api/ceo-ai', async (ctx) => {
  if (!isCeo(ctx.user)) fail(403, 'শুধু CEO');
  const q = str(ctx.body.q, 1500);
  if (!q) fail(400, 'প্রশ্ন লিখুন');
  if (require('./gemini').key()) {
    try { return await require('./agent').ask(q, ctx.body.history, { profit: profitOpen(ctx) }); }
    catch (e) { console.warn('[ceo-ai] agent failed:', e.message); const why = e.name === 'AbortError' || /abort/i.test(e.message) ? 'Google থেকে উত্তর আসতে বেশি সময় লাগছিল' : String(e.message).slice(0, 140); const r = await ceoai.ask(q); return { ...r, notes: [...(r.notes || []), `AI এই মুহূর্তে কাজ করেনি (${why}) — সাধারণ হিসাব দেখানো হলো। আবার চেষ্টা করুন।`] }; }
  }
  return ceoai.ask(q);
});
route('PUT', '/api/leads/:id', async (ctx) => {
  const l = db.get('leads', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  writeTeam(ctx, l.teamId);
  const patch = {};
  LEAD_FIELDS.forEach((k) => { if (ctx.body[k] != null) patch[k] = str(ctx.body[k], 300); });
  if (patch.phone) patch.phone = normPhone(patch.phone) || patch.phone;
  if (patch.pageLink) { patch.pageLink = normLink(patch.pageLink); if (!patch.pageLink) fail(400, 'পেজ লিংক ঠিক নয় — facebook.com/... লিংক দিন'); }
  if (ctx.body.memberId !== undefined) patch.memberId = leadMember(l.teamId, ctx.body.memberId);
  if (ctx.body.stage && STAGES.includes(ctx.body.stage)) patch.stage = ctx.body.stage;
  if (ctx.body.value != null) patch.value = num(ctx.body.value);
  if (patch.stage === 'lost' && !(patch.lostReason || l.lostReason)) fail(400, 'কেন হারালেন লিখুন');
  return db.update('leads', l._id, patch);
});
route('DELETE', '/api/leads/:id', async (ctx) => {
  const l = db.get('leads', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  writeTeam(ctx, l.teamId);
  await db.remove('leads', l._id);
  return { ok: true };
});
route('POST', '/api/leads/:id/convert', async (ctx) => {
  const l = db.get('leads', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  writeTeam(ctx, l.teamId);
  const ph = digits(l.phone);
  let c = ph.length >= 10 ? db.find('clients', (x) => x.teamId === l.teamId && digits(x.phone) === ph) : null;
  if (!c) c = await db.insert('clients', { teamId: l.teamId, name: l.name || l.pageName || l.phone, pageName: l.pageName, phone: l.phone, source: l.source || 'Lead', note: l.note });
  await db.update('leads', l._id, { clientId: c._id });
  return { client: c };
});

// ================= TARGETS & BONUS =================
route('GET', '/api/targets', async (ctx) => {
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  return calc.targetsWithProgress(qMonth(ctx.query), teamId);
});
route('PUT', '/api/targets', async (ctx) => {
  ceoOnly(ctx);
  const b = ctx.body;
  if (!isMonth(b.month)) fail(400, 'মাস দিন');
  if (!db.get('teams', b.teamId)) fail(400, 'টিম দিন');
  const memberId = b.memberId || null;
  if (memberId) { const m = db.get('members', memberId); if (!m || m.teamId !== b.teamId) fail(400, 'মেম্বার এই টিমের নয়'); }
  const doc = { month: b.month, teamId: b.teamId, memberId, salesTarget: num(b.salesTarget), clientTarget: num(b.clientTarget), bonus: num(b.bonus), note: str(b.note, 200) };
  const cur = db.find('targets', (t) => t.month === doc.month && t.teamId === doc.teamId && (t.memberId || null) === memberId);
  const d = cur ? await db.update('targets', cur._id, doc) : await db.insert('targets', doc);
  await log(ctx, 'target', 'target', d._id, `টার্গেট ${doc.month}: ৳${doc.salesTarget}, বোনাস ৳${doc.bonus}`);
  return d;
});
route('DELETE', '/api/targets/:id', async (ctx) => { ceoOnly(ctx); await db.remove('targets', ctx.params.id); return { ok: true }; });
route('POST', '/api/targets/copy', async (ctx) => {
  ceoOnly(ctx);
  const to = ctx.body.month; if (!isMonth(to)) fail(400, 'মাস দিন');
  const from = calc.prevMonth(to); let n = 0;
  for (const t of db.all('targets', (x) => x.month === from)) {
    if (db.find('targets', (x) => x.month === to && x.teamId === t.teamId && (x.memberId || null) === (t.memberId || null))) continue;
    const { _id, createdAt, updatedAt, ...rest } = t;
    await db.insert('targets', { ...rest, month: to }); n++;
  }
  return { copied: n };
});
route('PUT', '/api/bonus/:targetId', async (ctx) => {
  staffOnly(ctx);
  const t = db.get('targets', ctx.params.targetId) || fail(404, 'পাওয়া যায়নি');
  const cur = db.find('bonusPayouts', (b) => b.targetId === t._id);
  const doc = { targetId: t._id, month: t.month, paid: !!ctx.body.paid, paidAt: ctx.body.paid ? new Date().toISOString() : null, by: ctx.user._id };
  const d = cur ? await db.update('bonusPayouts', cur._id, doc) : await db.insert('bonusPayouts', doc);
  await log(ctx, 'bonus', 'target', t._id, `বোনাস ${doc.paid ? 'দেওয়া হয়েছে' : 'বাকি'}: ৳${t.bonus}`);
  return d;
});

// ================= BUDGET & WEEKLY BURN =================
function weekStartOf(date) {
  const d = new Date(date + 'T00:00:00Z');
  const day = d.getUTCDay(); // Saturday-start week (office week Sat–Thu)
  const diff = (day + 1) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}
// A burn is one period's ad spend for a team: "1–5 Dec: $65". Periods are free-form (a week, 10 days, anything)
// and never overwrite each other. Each can carry any number of screenshots. Older weekly entries
// (weekStart/date/proof) are read as periods too.
const burnView = (x) => {
  const from = x.from || x.weekStart || x.date; const to = x.to || x.date || from;
  const proofs = Array.isArray(x.proofs) ? x.proofs : (x.proof ? [x.proof] : []);
  return { ...x, from, to, proofs };
};
const proofList = (v) => (Array.isArray(v) ? v : []).map((u) => str(u, 200)).filter((u) => /^\/(media|uploads)\/[\w.-]+$/.test(u)).slice(0, 30);
function overlapsOf(teamId, month, from, to, skipId) {
  return db.all('burns', (x) => x.teamId === teamId && x._id !== skipId).map(burnView)
    .filter((x) => x.from <= to && x.to >= from && (x.month === month || monthOf(x.from) === month));
}
route('GET', '/api/budget', async (ctx) => {
  const month = qMonth(ctx.query);
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const teams = db.all('teams', (t) => (!teamId || t._id === teamId) && t.active !== false && t.kind !== 'ceo');
  return teams.map((t) => {
    const b = calc.budgetFor(month, t._id);
    const st = calc.stats(month, t._id);
    const burns = b.burns.map(burnView).sort((a, z) => (a.from + a.to).localeCompare(z.from + z.to));
    burns.forEach((x, i) => { x.overlap = burns.some((y, j) => j !== i && y.from <= x.to && y.to >= x.from); });
    return {
      teamId: t._id, teamName: t.name, color: t.color, ...b, burns,
      newClients: st.newClients, newClientSales: st.newClientSales, costPerClient: st.costPerClient, returnOnBudget: st.returnOnBudget,
    };
  });
});
route('PUT', '/api/budgets', async (ctx) => {
  ceoOnly(ctx);
  const { month, teamId } = ctx.body;
  if (!isMonth(month) || !db.get('teams', teamId)) fail(400, 'মাস ও টিম দিন');
  const usd = num(ctx.body.usd);
  const cur = db.find('budgets', (b) => b.month === month && b.teamId === teamId);
  const d = cur ? await db.update('budgets', cur._id, { usd }) : await db.insert('budgets', { month, teamId, usd });
  await log(ctx, 'budget', 'budget', d._id, `${db.get('teams', teamId).name} বাজেট ${month}: $${usd}`);
  return d;
});
function burnInput(ctx) {
  const b = ctx.body || {};
  const from = isDate(b.from) ? b.from : isDate(b.date) ? b.date : today();
  const to = isDate(b.to) ? b.to : from;
  if (to < from) fail(400, 'শেষের তারিখ শুরুর আগে হতে পারে না');
  if ((Date.parse(to) - Date.parse(from)) / 864e5 > 45) fail(400, 'একটা হিসাব ৪৫ দিনের বেশি লম্বা হতে পারে না');
  const usd = round(num(b.usd));
  if (!(usd > 0)) fail(400, 'কত ডলার বার্ন হয়েছে দিন');
  return { from, to, usd, note: str(b.note, 300), proofs: proofList(b.proofs).concat(b.proof ? proofList([b.proof]) : []) };
}
route('POST', '/api/burns', async (ctx) => {
  const teamId = writeTeam(ctx, defaultTeamFor(ctx, ctx.body));
  const v = burnInput(ctx);
  const month = monthOf(v.from);
  monthOpen(ctx, month);
  const b = calc.budgetFor(month, teamId);
  const after = round(b.burned + v.usd);
  const doc = { teamId, month, ...v, weekStart: v.from, date: v.to, by: ctx.user.name || ctx.user.username, overBudget: b.usd > 0 ? after > b.usd : false };
  if (doc.overBudget) doc.approved = isCeo(ctx.user);
  const d = await db.insert('burns', doc);
  await log(ctx, 'burn', 'burn', d._id, `অ্যাড বার্ন $${v.usd} (${v.from} – ${v.to})${doc.overBudget ? ' — বাজেট ছাড়িয়েছে' : ''}`);
  return { ...burnView(d), overlaps: overlapsOf(teamId, month, v.from, v.to, d._id).length };
});
route('PUT', '/api/burns/:id', async (ctx) => {
  const cur = db.get('burns', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  writeTeam(ctx, cur.teamId); monthOpen(ctx, cur.month);
  const v = burnInput(ctx);
  const month = monthOf(v.from); monthOpen(ctx, month);
  const b = calc.budgetFor(month, cur.teamId);
  const after = round(b.burned - (cur.month === month ? num(cur.usd) : 0) + v.usd);
  const over = b.usd > 0 ? after > b.usd : false;
  const patch = { month, ...v, weekStart: v.from, date: v.to, proof: '', overBudget: over, approved: over ? (cur.approved && num(cur.usd) >= v.usd) || isCeo(ctx.user) : undefined };
  const d = await db.update('burns', cur._id, patch);
  await log(ctx, 'burn', 'burn', d._id, `অ্যাড বার্ন বদলানো: $${v.usd} (${v.from} – ${v.to})`);
  return { ...burnView(d), overlaps: overlapsOf(cur.teamId, month, v.from, v.to, d._id).length };
});
route('PUT', '/api/burns/:id/approve', async (ctx) => {
  ceoOnly(ctx);
  const b = db.get('burns', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  return db.update('burns', b._id, { approved: true });
});
route('DELETE', '/api/burns/:id', async (ctx) => {
  const b = db.get('burns', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  writeTeam(ctx, b.teamId); monthOpen(ctx, b.month);
  await db.remove('burns', b._id);
  await log(ctx, 'burn', 'burn', b._id, `অ্যাড বার্ন মোছা: $${b.usd} (${b.from || b.weekStart} – ${b.to || b.date})`);
  return { ok: true };
});

// ================= MONTHLY REPORTS =================
function autoReport(month, teamId) {
  const st = calc.stats(month, teamId);
  return {
    newClients: st.newClients, newClientSales: st.newClientSales, totalClients: st.clients, sales: st.net, collected: st.collected,
    due: st.due, refunds: st.refunds.amount, budgetUsd: st.budget.usd, burnedUsd: st.budget.burned, costPerClient: st.costPerClient,
  };
}
route('GET', '/api/reports', async (ctx) => {
  const month = qMonth(ctx.query);
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const teams = db.all('teams', (t) => (!teamId || t._id === teamId) && t.active !== false && t.kind !== 'ceo');
  return teams.map((t) => {
    const r = db.find('reports', (x) => x.month === month && x.teamId === t._id);
    return { teamId: t._id, teamName: t.name, color: t.color, month, auto: r && r.status !== 'draft' && r.auto ? r.auto : autoReport(month, t._id), report: r || null };
  });
});
const REPORT_FIELDS = ['leads', 'talked', 'wentWell', 'problems', 'nextPlan', 'budgetRequest'];
route('PUT', '/api/reports', async (ctx) => {
  const b = ctx.body; const month = b.month;
  if (!isMonth(month)) fail(400, 'মাস দিন');
  const teamId = writeTeam(ctx, ctx.user.role === 'team' ? ctx.user.teamId : b.teamId);
  const cur = db.find('reports', (x) => x.month === month && x.teamId === teamId);
  if (cur && cur.status !== 'draft' && !isCeo(ctx.user)) fail(423, 'রিপোর্ট সাবমিট হয়ে গেছে — CEO রিওপেন করলে এডিট করা যাবে');
  const doc = { month, teamId, status: b.submit ? 'submitted' : 'draft' };
  REPORT_FIELDS.forEach((k) => { doc[k] = str(b[k], 1500); });
  if (b.submit) { doc.submittedAt = new Date().toISOString(); doc.auto = autoReport(month, teamId); }
  const d = cur ? await db.update('reports', cur._id, doc) : await db.insert('reports', doc);
  if (b.submit) await log(ctx, 'submit', 'report', d._id, `${db.get('teams', teamId).name} — ${month} রিপোর্ট সাবমিট`);
  return d;
});
route('PUT', '/api/reports/:id/review', async (ctx) => {
  ceoOnly(ctx);
  const r = db.get('reports', ctx.params.id) || fail(404, 'পাওয়া যায়নি');
  const patch = ctx.body.reopen ? { status: 'draft' } : { status: 'reviewed', ceoComment: str(ctx.body.comment, 1000), reviewedAt: new Date().toISOString() };
  return db.update('reports', r._id, patch);
});

// ================= DASHBOARD =================
// ================= PROFIT LOCK =================
// Profit numbers leave the server only after the CEO re-enters his password (30 min, lost on restart).
const PROFIT_SECRET = nodeCrypto.randomBytes(32);
const profitToken = (uid, exp) => `${exp}.${nodeCrypto.createHmac('sha256', PROFIT_SECRET).update(uid + '|profit|' + exp).digest('hex').slice(0, 32)}`;
function profitOpen(ctx) {
  if (!isCeo(ctx.user)) return false;
  // the CEO's own phone: numbers stay open there (he asked for no hiding on mobile); desktops still need the password
  if (String((ctx.headers || {})['x-mst-phone'] || '') === '1') return true;
  const t = String((ctx.headers || {})['x-profit-key'] || ''); const exp = Number(t.split('.')[0]);
  return !!exp && exp > Date.now() && t === profitToken(ctx.user._id, exp);
}
route('POST', '/api/profit/unlock', async (ctx) => {
  ceoOnly(ctx);
  const u = db.get('users', ctx.user._id);
  if (!u || !auth.checkPassword(String(ctx.body.password || ''), u.passHash)) { await new Promise((r) => setTimeout(r, 600)); fail(403, 'পাসওয়ার্ড মেলেনি'); }
  const exp = Date.now() + 30 * 60 * 1000;
  await log(ctx, 'login', 'user', u._id, 'প্রফিট দেখার জন্য আনলক');
  return { key: profitToken(u._id, exp), until: exp };
});
const PROFIT_STAT_KEYS = ['profit', 'cost', 'margin', 'grossProfit', 'opex', 'netProfit', 'netMargin', 'finalProfit'];
function hideProfit(out) {
  if (out.stats) {
    PROFIT_STAT_KEYS.forEach((k) => { if (k in out.stats) out.stats[k] = null; });
    if (Array.isArray(out.stats.steps)) out.stats.steps = out.stats.steps.map((x) => ({ id: x.id, label: x.label, kind: x.kind, mode: x.mode, value: x.mode === 'pct' ? x.value : null, amount: null, balance: null }));
  }
  if (Array.isArray(out.trend)) out.trend.forEach((t) => { delete t.profit; delete t.cost; delete t.margin; });
  if (Array.isArray(out.teams)) out.teams.forEach((t) => { if ('profit' in t) { t.profit = null; t.margin = null; } });
  out.profitLocked = true;
  return out;
}

// Day / week trend for the dashboard chart (months come with /api/dashboard)
route('GET', '/api/trend', async (ctx) => {
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const by = ctx.query.by === 'week' ? 'week' : 'day';
  const m = qMonth(ctx.query); const t = calc.today();
  const end = calc.monthOf(t) === m ? t : m + '-' + String(calc.daysInMonth(m)).padStart(2, '0');
  return { by, list: calc.trendBy(by, end, teamId) };
});

route('GET', '/api/dashboard', async (ctx) => {
  const month = qMonth(ctx.query);
  const role = ctx.user.role;
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const st = calc.statsForRole(calc.stats(month, teamId), role);
  const trend = calc.trend(month, teamId, role === 'team' ? 6 : 12).map((t) => (role === 'ceo' ? t : { month: t.month, net: t.net, newSales: t.newSales, returningSales: t.returningSales }));
  const out = { month, teamId, stats: st, trend, company: calc.companyTarget(month) };
  if (role === 'team' || teamId) {
    out.memberNames = Object.fromEntries(calc.teamMembers(teamId).map((m) => [m._id, m.name]));
  }
  if (!teamId && isStaff(ctx.user)) {
    const teams = db.all('teams', (t) => t.active !== false);
    out.teams = teams.map((t) => {
      const s = calc.stats(month, t._id);
      const row = {
        teamId: t._id, name: t.name, color: t.color, kind: t.kind, net: s.net, change: s.change, newClients: s.newClients, due: s.due,
        targetPct: s.teamTarget ? s.teamTarget.pct : null, budget: s.budget, costPerClient: s.costPerClient, refunds: s.refunds, band: s.band,
      };
      if (isCeo(ctx.user)) { row.profit = s.profit; row.margin = s.margin; }
      return row;
    });
    const sales = out.teams.filter((t) => t.kind !== 'ceo' && t.targetPct != null).sort((a, b) => b.targetPct - a.targetPct);
    out.teamOfMonth = sales.length && sales[0].targetPct > 0 ? { name: sales[0].name, pct: sales[0].targetPct } : null;
    if (isCeo(ctx.user)) out.vendors = calc.vendorUsage(month);
    out.reportsPending = teams.filter((t) => t.kind !== 'ceo' && !db.find('reports', (r) => r.month === month && r.teamId === t._id && r.status !== 'draft')).map((t) => t.name);
  }
  if (role === 'team') {
    // Team of the month badge is public, other teams' numbers are not.
    const teams = db.all('teams', (t) => t.active !== false && t.kind !== 'ceo');
    const best = teams.map((t) => { const tt = calc.targetsWithProgress(month, t._id).find((x) => !x.memberId); return { name: t.name, pct: tt ? tt.pct : 0 }; })
      .sort((a, b) => b.pct - a.pct)[0];
    out.teamOfMonth = best && best.pct > 0 ? { name: best.name } : null;
  }
  return isCeo(ctx.user) && !profitOpen(ctx) ? hideProfit(out) : out;
});

// ================= ALERTS =================
route('GET', '/api/alerts', async (ctx) => {
  const u = ctx.user; const out = [];
  const teamId = u.role === 'team' ? u.teamId : null;
  const month = curMonth();
  out.push(...offers.inbox(u));
  { // dollar requests: open ones for the CEO / accounts, fresh top-ups for the team
    const boss = isStaff(u);
    const open = db.all('dollarRequests', (r) => ['open', 'approved', 'partial'].includes(r.status) && (boss || r.teamId === u.teamId));
    if (boss && open.length) { const left = open.reduce((s, r) => s + r.usd - (r.givenUsd || 0), 0); const late = open.filter((r) => Date.parse(r.needBy) < Date.now()).length; out.push({ type: late ? 'danger' : 'warn', text: `${open.length}টা ডলার রিকোয়েস্ট — মোট $${Math.round(left * 100) / 100} বাকি${late ? ` (${late}টার সময় পার)` : ''}`, link: '#/dollars' }); }
    if (!boss) db.all('dollarRequests', (r) => r.unseen && r.teamId === u.teamId).forEach((r) => { const g = (r.given || []).slice(-1)[0]; out.push({ type: 'success', text: r.status === 'cancelled' ? `ডলার রিকোয়েস্ট $${r.usd} বাতিল করা হয়েছে` : `CEO $${g ? g.usd : r.givenUsd} ডলার দিয়েছেন${r.status === 'partial' ? ` — আরও $${Math.round((r.usd - r.givenUsd) * 100) / 100} বাকি` : ' — পুরোটা পেয়েছেন'}`, link: '#/dollars' }); });
  }
  if (isCeo(u)) db.all('users', (x) => x.resetRequestedAt).forEach((x) => out.push({ type: 'danger', text: `${x.name || x.username} পাসওয়ার্ড ভুলে গেছে — নতুন পাসওয়ার্ড দিন`, link: '#/teams' }));
  { const unc = db.all('refunds', (r) => r.status === 'paid' && !r.confirmed && (u.role !== 'team' || r.teamId === u.teamId)).length;
    if (unc && u.role !== 'accounts') out.push({ type: 'warn', text: `${unc}টা রিফান্ডের টাকা ক্লায়েন্ট পেয়েছে কিনা নিশ্চিত করা বাকি`, link: '#/refunds' }); }
  if (isCeo(u)) { const fu = offers.pendingFollowups(); if (fu) out.push({ type: 'warn', text: `${fu}টা ফলো-আপ স্ক্রিনশট যাচাই বাকি`, link: '#/leads?tab=fu' }); }
  if (isStaff(u)) {
    const unv = db.all('payments', (p) => !p.verified).length;
    if (unv) out.push({ type: 'warn', text: `${unv}টা পেমেন্ট ভেরিফাই বাকি`, link: '#/payments?unverified=1' });
  }
  if (isCeo(u)) {
    const pr = db.all('refunds', (r) => r.status === 'pending').length;
    if (pr) out.push({ type: 'warn', text: `${pr}টা রিফান্ড অ্যাপ্রুভাল বাকি`, link: '#/approvals' });
    const ob = db.all('burns', (b) => b.overBudget && !b.approved).length;
    if (ob) out.push({ type: 'warn', text: `${ob}টা বাজেট-ওভার বার্ন অ্যাপ্রুভাল বাকি`, link: '#/approvals' });
    const subm = db.all('reports', (r) => r.status === 'submitted').length;
    if (subm) out.push({ type: 'info', text: `${subm}টা মাসিক রিপোর্ট রিভিউ বাকি`, link: '#/reports' });
    if (!db.all('vendors').length) out.push({ type: 'info', text: 'এখনো কোনো ভ্যান্ডর নেই — ডলার সেলের আগে ভ্যান্ডর ও রেট যোগ করুন', link: '#/vendors' });
  }
  if (isStaff(u)) {
    const pe = db.all('expenses', (e) => e.status === 'pending' && (isCeo(u) || !e.ceoOnly)).length;
    if (pe) out.push({ type: 'warn', text: `${pe}টা খরচ রিভিউ বাকি`, link: '#/expense?tab=all&status=pending' });
  }
  if (u.role === 'team') {
    const fix = db.all('expenses', (e) => e.submittedBy === u._id && e.status === 'correction').length;
    if (fix) out.push({ type: 'warn', text: `${fix}টা খরচ ঠিক করে আবার দিতে বলা হয়েছে`, link: '#/expense' });
  }
  if (u.role === 'accounts') {
    const ap = db.all('refunds', (r) => r.status === 'approved').length;
    if (ap) out.push({ type: 'warn', text: `${ap}টা অ্যাপ্রুভড রিফান্ড ফেরত দেওয়া বাকি`, link: '#/refunds' });
  }
  if (teamId) {
    const b = calc.budgetFor(month, teamId);
    if (b.usd > 0 && b.pct >= 100) out.push({ type: 'danger', text: `বাজেট শেষ: $${b.burned} / $${b.usd}`, link: '#/budget' });
    else if (b.usd > 0 && b.pct >= 80) out.push({ type: 'warn', text: `বাজেটের ${Math.round(b.pct)}% খরচ হয়েছে`, link: '#/budget' });
    const weekAgo = new Date(Date.parse(today()) - 7 * 864e5).toISOString().slice(0, 10);
    if (b.usd > 0 && !db.find('burns', (x) => x.teamId === teamId && (x.to || x.date || '') >= weekAgo)) out.push({ type: 'info', text: 'গত ৭ দিনের অ্যাড বার্ন এন্ট্রি দেওয়া হয়নি', link: '#/budget' });
    const dayOfMonth = Number(today().slice(8, 10));
    if (dayOfMonth >= calc.daysInMonth(month) - 2 && !db.find('reports', (r) => r.month === month && r.teamId === teamId && r.status !== 'draft')) out.push({ type: 'warn', text: 'মাসিক রিপোর্ট সাবমিট করার সময় হয়েছে', link: '#/reports' });
    const tt = calc.targetsWithProgress(month, teamId).find((x) => !x.memberId);
    if (tt && tt.pct >= 100) out.push({ type: 'success', text: 'অভিনন্দন! এই মাসের টার্গেট পূরণ হয়েছে 🎉', link: '#/targets' });
  }
  const myOpen = db.all('tasks', (t) => (t.assignees || []).some((x) => x.userId === u._id && x.status !== 'done'));
  if (myOpen.length) {
    const od = myOpen.filter((t) => t.dueDate && t.dueDate < today()).length;
    out.unshift({ type: od ? 'danger' : 'info', text: `আপনার ${myOpen.length}টা টাস্ক বাকি${od ? ` (${od}টার সময় পার হয়ে গেছে)` : ''}`, link: '#/tasks' });
  }
  const in3 = today(3);
  const ren = db.all('sales', (s) => s.endDate && s.endDate >= today() && s.endDate <= in3 && s.status !== 'refunded' && (!teamId || s.teamId === teamId));
  if (ren.length && u.role !== 'accounts') out.push({ type: 'info', text: `${ren.length}জন ক্লায়েন্টের সার্ভিস ৩ দিনের মধ্যে শেষ — রিনিউয়ের জন্য নক করুন`, link: '#/sales?renewals=1' });
  const overdue = db.all('sales', (s) => (!teamId || s.teamId === teamId) && s.status !== 'refunded' && s.status !== 'cancelled' && s.date <= today(-7))
    .map(calc.saleView).filter((v) => v.due > 0);
  if (overdue.length && u.role !== 'ceo') out.push({ type: 'warn', text: `${overdue.length}টা সেলে ৭ দিনের বেশি টাকা বাকি`, link: '#/sales?due=1' });
  return out;
});

// ================= MONTHS, ACTIVITY, PRINT, EXPORT =================
route('GET', '/api/months', async (ctx) => { ceoOnly(ctx); return db.all('months'); });

// Profit steps per month (CEO): operating cost, savings, net profit, CEO share … in any order.
route('GET', '/api/profit-setup', async (ctx) => {
  ceoOnly(ctx);
  const month = qMonth(ctx.query);
  const m = db.get('months', month) || {};
  return { month, ...calc.profitSetup(month), companyTarget: Number(m.companyTarget) || 0, teamTargetSum: calc.companyTarget(month).teamSum };
});
route('PUT', '/api/profit-setup', async (ctx) => {
  ceoOnly(ctx);
  const b = ctx.body; const m = b.month;
  if (!isMonth(m)) fail(400, 'মাস দিন');
  const steps = calc.cleanSteps(b.steps);
  const opexRow = steps.find((x) => x.id === 'opex');
  const patch = { profitSteps: steps, opex: opexRow && opexRow.mode === 'amount' ? opexRow.value : 0 };
  const cur = db.get('months', m);
  if (cur) await db.update('months', m, patch); else await db.insert('months', { _id: m, closed: false, ...patch });
  if (b.makeDefault) await db.update('settings', 'main', { profitSteps: steps });
  await log(ctx, 'profit', 'month', m, `${m} প্রফিট ধাপ আপডেট: ${steps.map((x) => x.label).join(' → ')}`);
  return { month: m, ...calc.profitSetup(m) };
});
// Company target for the month (everyone sees progress; only CEO sets it). 0 = sum of team targets.
route('PUT', '/api/company-target', async (ctx) => {
  ceoOnly(ctx);
  const m = ctx.body.month; if (!isMonth(m)) fail(400, 'মাস দিন');
  const v = Math.max(0, num(ctx.body.target));
  const cur = db.get('months', m);
  if (cur) await db.update('months', m, { companyTarget: v }); else await db.insert('months', { _id: m, closed: false, companyTarget: v });
  await log(ctx, 'target', 'month', m, `${m} কোম্পানির টার্গেট: ৳${v}`);
  return calc.companyTarget(m);
});

// Smart entry: casual text → sale draft (fills the form; never saves by itself).
route('POST', '/api/ai/sale-draft', async (ctx) => {
  if (ctx.user.role === 'accounts') fail(403, 'Accounts সেল এন্ট্রি দিতে পারে না');
  const text = str(ctx.body.text, 1000);
  if (!text) fail(400, 'কিছু লিখুন');
  const teamId = scopeTeam(ctx, ctx.body.teamId);
  const st = calc.settings();
  return ai.parseSale(text, {
    services: db.all('services', (x) => x.active !== false),
    clients: db.all('clients', (c) => !teamId || c.teamId === teamId),
    methods: st.paymentMethods || [], rate: st.clientRate, today: today(),
  });
});
// Team leaderboard — every login sees who is ahead, with amounts (the CEO wants the race open).
route('GET', '/api/leaderboard', async (ctx) => {
  const m = isMonth(ctx.query.month) ? ctx.query.month : today().slice(0, 7);
  const out = calc.leaderboard(m);
  out.mine = ctx.user.teamId || null;
  return out;
});
// Income for a date window: today, yesterday, last 5/7/30 days, this month, custom.
route('GET', '/api/period', async (ctx) => {
  const q = ctx.query; const t = today();
  let from; let to = t;
  switch (q.range) {
    case 'yesterday': from = to = today(-1); break;
    case '5d': from = today(-4); break;
    case '7d': from = today(-6); break;
    case '30d': from = today(-29); break;
    case 'month': from = t.slice(0, 8) + '01'; break;
    case 'custom': from = isDate(q.from) ? q.from : t; to = isDate(q.to) ? q.to : t; break;
    default: from = t;
  }
  if (from > to) [from, to] = [to, from];
  if ((new Date(to) - new Date(from)) / 864e5 > 370) fail(400, 'সর্বোচ্চ ১ বছরের হিসাব দেখা যায়');
  const teamId = scopeTeam(ctx, q.teamId);
  const out = calc.period(from, to, teamId);
  out.byTeam = Object.entries(out.byTeam).map(([id, v]) => { const tm = db.get('teams', id) || {}; return { teamId: id, name: tm.name, color: tm.color, sales: v }; }).sort((a, b) => b.sales - a.sales);
  if (!isCeo(ctx.user)) delete out.profit;
  else if (!profitOpen(ctx)) { out.profit = null; out.profitLocked = true; }
  return out;
});
route('POST', '/api/months/:m/:action', async (ctx) => {
  ceoOnly(ctx);
  const { m, action } = ctx.params;
  if (!isMonth(m) || !['close', 'open'].includes(action)) fail(400, 'ভুল রিকোয়েস্ট');
  const closed = action === 'close';
  const cur = db.get('months', m);
  const d = cur ? await db.update('months', m, { closed, at: new Date().toISOString() }) : await db.insert('months', { _id: m, closed, at: new Date().toISOString() });
  await log(ctx, action, 'month', m, `${m} মাস ${closed ? 'লক' : 'আনলক'} করা হয়েছে`);
  return d;
});
route('GET', '/api/activity', async (ctx) => {
  ceoOnly(ctx);
  const lim = Math.min(500, num(ctx.query.limit) || 200);
  return db.all('activity').sort((a, b) => b.at.localeCompare(a.at)).slice(0, lim);
});

route('GET', '/api/print', async (ctx) => {
  ceoOnly(ctx);
  const month = qMonth(ctx.query);
  const teamCopy = ctx.query.copy === 'team';
  const role = teamCopy ? 'team' : 'ceo';
  const onlyTeam = ctx.query.teamId || null;
  const overall = calc.statsForRole(calc.stats(month, null), role);
  const teams = db.all('teams', (t) => t.active !== false && (!onlyTeam || t._id === onlyTeam)).map((t) => {
    const st = calc.statsForRole(calc.stats(month, t._id), role);
    const first = calc.clientFirstMonths();
    const sales = calc.salesIn(month, t._id).map((v) => enrichSale(v, role, first)).sort((a, b) => a.date.localeCompare(b.date));
    const refunds = db.all('refunds', (r) => r.teamId === t._id && monthOf(r.requestedAt) === month);
    return { team: t, stats: st, sales, refunds, members: calc.teamMembers(t._id) };
  });
  return {
    month, copy: role, company: calc.settings().company, overall, teams,
    vendors: teamCopy ? null : calc.vendorUsage(month),
    targets: calc.targetsWithProgress(month, onlyTeam),
    generatedAt: new Date().toISOString(),
  };
});

const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// Date range for exports: ?range=today|yesterday|5d|7d|month or ?from=&to= (default: the selected month)
function exportRange(q) {
  const t = today(); const shift = (n) => new Date(Date.parse(t + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  if (q.range === 'today') return [t, t, t];
  if (q.range === 'yesterday') return [shift(1), shift(1), shift(1)];
  if (q.range === '5d') return [shift(4), t, `${shift(4)}_to_${t}`];
  if (q.range === '7d') return [shift(6), t, `${shift(6)}_to_${t}`];
  if (isDate(q.from) && isDate(q.to)) { const [a, b] = q.from <= q.to ? [q.from, q.to] : [q.to, q.from]; return [a, b, a === b ? a : `${a}_to_${b}`]; }
  const m = qMonth(q); return [m + '-01', m + '-31', m];
}
const csvOut = (ctx, name, head, rows) => ctx.raw(200, '\ufeff' + [head.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n'), {
  'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"`,
});
route('GET', '/api/export/sales.csv', async (ctx) => {
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const [from, to, label] = exportRange(ctx.query);
  const ceo = isCeo(ctx.user);
  const head = ['Date', 'Team', 'Client', 'Page', 'Phone', 'New/Returning', 'Services', 'USD', 'Total (BDT)', 'Paid', 'Due', 'Refunded', 'Net', 'Margin band', 'Status', 'Members'];
  if (ceo) head.push('Cost', 'Profit', 'Margin %');
  const first = calc.clientFirstMonths();
  const list = db.all('sales', (x) => x.date >= from && x.date <= to && (!teamId || x.teamId === teamId)).map((x) => calc.saleView(x)).sort((a, b) => a.date.localeCompare(b.date));
  const rows = list.map((v) => enrichSale(v, ctx.user.role, first)).map((s) => {
    const r = [s.date, s.teamName, s.client.name, s.client.pageName, s.client.phone, s.isNew ? 'New' : 'Returning', s.items.map((i) => i.name).join(' + '), s.usd, s.total, s.paid, s.due, s.refunded, s.net, s.band, s.status, s.members.map((m) => `${m.name} ${m.pct}%`).join(', ')];
    if (ceo) r.push(s.netCost, s.profit, s.margin);
    return r;
  });
  const sum = (k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  if (rows.length) rows.push(['মোট', '', `${rows.length}টা সেল`, '', '', '', '', sum(7), sum(8), sum(9), sum(10), sum(11), sum(12)]);
  csvOut(ctx, `sales-${label}`, head, rows);
});
// Dashboard: where today's money came in — grouped by account / method (bKash, DBBL, BRAC…)
route('GET', '/api/money-in', async (ctx) => {
  if (!isStaff(ctx.user)) fail(403, 'অনুমতি নেই');
  const [from, to] = exportRange(ctx.query.range === 'month' ? { month: today().slice(0, 7) } : ctx.query);
  const tName = (id) => (db.get('teams', id) || {}).name || '';
  const time = (iso) => (iso ? new Date(Date.parse(iso) + 6 * 36e5).toISOString().slice(11, 16) : '');
  const groups = {};
  db.all('payments', (p) => p.date >= from && p.date <= to && p.amount > 0).forEach((p) => {
    const sale = db.get('sales', p.saleId); if (!sale || sale.status === 'cancelled') return;
    const c = db.get('clients', sale.clientId) || {};
    const k = String(p.method || 'অন্যান্য').trim() || 'অন্যান্য';
    const g = groups[k] || (groups[k] = { method: k, total: 0, count: 0, payments: [] });
    g.total += p.amount; g.count += 1;
    g.payments.push({ id: p._id, saleId: sale._id, date: p.date, time: time(p.createdAt), amount: p.amount, client: c.name || c.pageName || '—', team: tName(sale.teamId).replace(/^Team\s+/i, ''), trxId: p.trxId || '', verified: !!p.verified });
  });
  const methods = Object.values(groups).sort((a, b) => b.total - a.total);
  methods.forEach((g) => g.payments.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)));
  return { from, to, total: methods.reduce((a, g) => a + g.total, 0), count: methods.reduce((a, g) => a + g.count, 0), methods, logos: calc.settings().methodLogos || {}, canEdit: isCeo(ctx.user) };
});
// Live feed for the bottom notifications: invoices and payments added since `since` (by other people)
route('GET', '/api/feed', async (ctx) => {
  const u = ctx.user; const now = new Date().toISOString();
  const since = /^\d{4}-\d\d-\d\dT/.test(ctx.query.since || '') ? ctx.query.since : now;
  const mineOnly = u.role === 'team' ? u.teamId : null;
  const tName = (id) => (db.get('teams', id) || {}).name || '';
  const uName = (id) => { const x = id && db.get('users', id); return x ? x.name || x.username : ''; };
  const ev = [];
  db.all('sales', (x) => String(x.createdAt) > since && x.createdBy !== u._id && (!mineOnly || x.teamId === mineOnly)).forEach((x) => {
    const v = calc.saleView(x); const c = db.get('clients', x.clientId) || {};
    ev.push({ kind: 'sale', at: x.createdAt, saleId: x._id, team: tName(x.teamId), teamColor: (db.get('teams', x.teamId) || {}).color || '', client: c.name || c.pageName || '', amount: v.total, paid: v.paid, by: uName(x.createdBy), service: (v.items || []).map((i) => i.name).join(' + ') });
  });
  db.all('payments', (p) => String(p.createdAt) > since && p.addedBy !== u._id).forEach((p) => {
    const x = db.get('sales', p.saleId); if (!x || (mineOnly && x.teamId !== mineOnly)) return;
    if (Math.abs(Date.parse(p.createdAt) - Date.parse(x.createdAt)) < 15000) return; // the invoice's own first payment
    const c = db.get('clients', x.clientId) || {};
    ev.push({ kind: 'payment', at: p.createdAt, saleId: x._id, team: tName(x.teamId), teamColor: (db.get('teams', x.teamId) || {}).color || '', client: c.name || c.pageName || '', amount: p.amount, method: p.method || '', by: uName(p.addedBy) });
  });
  ev.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  return { now, events: ev.slice(-8) };
});
// CEO: own logo picture for an account (bKash, DBBL…) shown in "টাকা কোথায় এলো"
route('PUT', '/api/method-logo', async (ctx) => {
  if (!isCeo(ctx.user)) fail(403, 'শুধু CEO এটা করতে পারবেন');
  const method = str(ctx.body.method, 80); if (!method) fail(400, 'অ্যাকাউন্টের নাম নেই');
  // stored inside settings (small PNG) so it survives redeploys
  const url = String(ctx.body.url || '');
  if (url && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) fail(400, 'ছবি ঠিক নয়');
  if (url.length > 120000) fail(400, 'ছবিটা অনেক বড়');
  const logos = { ...(calc.settings().methodLogos || {}) };
  if (url) logos[method] = url; else delete logos[method];
  await db.update('settings', 'main', { methodLogos: logos });
  return logos;
});
// Money actually received (and refunds paid back) in the period — one row per transaction
route('GET', '/api/export/payments.csv', async (ctx) => {
  const teamId = scopeTeam(ctx, ctx.query.teamId);
  const [from, to, label] = exportRange(ctx.query);
  const tName = (id) => (db.get('teams', id) || {}).name || '';
  const uName = (id) => { const u = id && db.get('users', id); return u ? u.name || u.username : ''; };
  const time = (iso) => (iso ? new Date(Date.parse(iso) + 6 * 36e5).toISOString().slice(11, 16) : '');
  const rows = [];
  db.all('payments', (p) => p.date >= from && p.date <= to).forEach((p) => {
    const sale = db.get('sales', p.saleId); if (!sale || (teamId && sale.teamId !== teamId)) return;
    const c = db.get('clients', sale.clientId) || {};
    rows.push([p.date, time(p.createdAt), 'Payment', tName(sale.teamId), c.name || '', c.pageName || '', c.phone || '', sale.date, p.method || '', p.trxId || '', p.amount, p.verified ? 'Verified' : 'Pending', p.receivedBy || uName(p.addedBy), p.note || '']);
  });
  db.all('refunds', (r) => r.status === 'approved' || r.status === 'paid').forEach((r) => {
    const d = String(r.decidedAt || r.requestedAt || '').slice(0, 10); if (d < from || d > to) return;
    const sale = db.get('sales', r.saleId); if (!sale || (teamId && sale.teamId !== teamId)) return;
    const c = db.get('clients', sale.clientId) || {};
    rows.push([d, time(r.decidedAt), 'Refund', tName(sale.teamId), c.name || '', c.pageName || '', c.phone || '', sale.date, r.method || '', '', -Math.abs(r.amount), r.status, '', r.reason || '']);
  });
  rows.sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
  const total = rows.reduce((a, r) => a + (Number(r[10]) || 0), 0);
  if (rows.length) rows.push(['মোট', '', `${rows.length}টা লেনদেন`, '', '', '', '', '', '', '', total, '', '', '']);
  csvOut(ctx, `transactions-${label}`, ['Date', 'Time', 'Type', 'Team', 'Client', 'Page', 'Phone', 'Invoice date', 'Method', 'TrxID', 'Amount (BDT)', 'Status', 'Received / added by', 'Note'], rows);
});
route('GET', '/api/backup', async (ctx) => {
  ceoOnly(ctx);
  ctx.raw(200, JSON.stringify(db.dump(), null, 1), {
    'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="moas-sales-backup-${today()}.json"`,
  });
});

// ================= UPLOAD =================
route('POST', '/api/upload', async (ctx) => {
  const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(ctx.body.dataUrl || ''));
  if (!m) fail(400, 'শুধু PNG/JPG/WEBP ছবি');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 3 * 1024 * 1024) fail(400, 'ছবি ৩MB এর কম হতে হবে');
  // kept in the database (not on the server's disk, which is wiped on every deploy)
  const id = db.newId();
  await db.blobPut(id, { type: 'image/' + (m[1] === 'jpg' ? 'jpeg' : m[1]), data: m[2], owner: ctx.user._id, at: new Date().toISOString() });
  return { url: `/media/${id}` };
});


// ================= TASKS & NOTES =================
// Names only, so anyone can pick who to assign a task to.
route('GET', '/api/directory', async () => ({
  teams: db.all('teams', (t) => t.active !== false).map((t) => ({ _id: t._id, name: t.name, color: t.color, kind: t.kind })),
  members: db.all('members', (m) => m.active !== false).map((m) => ({ _id: m._id, name: m.name, teamId: m.teamId, photo: m.photo || '' })),
  hasAccounts: !!db.find('users', (u) => u.role === 'accounts' && u.active),
}));

const teamUser = (teamId) => {
  const t = db.get('teams', teamId);
  if (t && t.kind === 'ceo') return db.find('users', (u) => u.role === 'ceo');
  return db.find('users', (u) => u.role === 'team' && u.teamId === teamId);
};
function resolveAssignees(a) {
  a = a || {};
  if (a.type === 'all') return db.all('users', (u) => u.active && u.role !== 'ceo').map((u) => ({ userId: u._id, teamId: u.teamId || null }));
  if (a.type === 'accounts') { const u = db.find('users', (x) => x.role === 'accounts'); return u ? [{ userId: u._id, teamId: null }] : []; }
  if (a.type === 'ceo') { const u = db.find('users', (x) => x.role === 'ceo'); return u ? [{ userId: u._id, teamId: null }] : []; }
  if (a.type === 'member') { const m = db.get('members', a.memberId); if (!m) fail(400, 'মেম্বার পাওয়া যায়নি'); const u = teamUser(m.teamId); return u ? [{ userId: u._id, teamId: m.teamId, memberId: m._id }] : []; }
  const u = teamUser(a.teamId); if (!u) fail(400, 'টিম পাওয়া যায়নি');
  return [{ userId: u._id, teamId: a.teamId }];
}
function assigneeLabel(t) {
  const a = t.assign || {};
  if (a.type === 'all') return 'সবাই';
  if (a.type === 'accounts') return 'Accounts';
  if (a.type === 'ceo') return 'CEO';
  if (a.type === 'member') { const m = db.get('members', a.memberId); const tm = m && db.get('teams', m.teamId); return `${m ? m.name : '?'}${tm ? ' · ' + tm.name : ''}`; }
  const tm = db.get('teams', a.teamId); return tm ? tm.name : '?';
}
function taskStatus(t) {
  const list = t.assignees || [];
  if (list.length && list.every((x) => x.status === 'done')) return 'done';
  if (list.some((x) => x.status === 'doing' || x.status === 'done')) return 'doing';
  return 'todo';
}
function taskView(t, u) {
  const mine = (t.assignees || []).find((x) => x.userId === u._id);
  return {
    ...t, label: assigneeLabel(t), status: taskStatus(t), myStatus: mine ? mine.status : null,
    doneCount: (t.assignees || []).filter((x) => x.status === 'done').length, total: (t.assignees || []).length,
    assignees: (t.assignees || []).map((x) => { const usr = db.get('users', x.userId) || {}; return { ...x, name: usr.name || '?' }; }),
    canEdit: isCeo(u) || t.createdBy === u._id,
  };
}
const canSeeTask = (t, u) => isCeo(u) || t.createdBy === u._id || (t.assignees || []).some((x) => x.userId === u._id);

route('GET', '/api/tasks', async (ctx) => {
  const u = ctx.user;
  return db.all('tasks', (t) => canSeeTask(t, u))
    .map((t) => taskView(t, u))
    .sort((a, b) => (a.status === 'done') - (b.status === 'done') || String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')) || String(b.createdAt).localeCompare(String(a.createdAt)));
});
route('POST', '/api/tasks', async (ctx) => {
  const b = ctx.body;
  const title = str(b.title, 200); if (!title) fail(400, 'টাস্কের শিরোনাম দিন');
  const assign = { type: ['all', 'team', 'member', 'accounts', 'ceo'].includes(b.assign && b.assign.type) ? b.assign.type : 'team', teamId: b.assign && b.assign.teamId || null, memberId: b.assign && b.assign.memberId || null };
  if (assign.type === 'all' && !isStaff(ctx.user)) fail(403, 'সবাইকে একসাথে টাস্ক শুধু CEO/Accounts দিতে পারবে');
  const assignees = resolveAssignees(assign).map((x) => ({ ...x, status: 'todo', at: null }));
  if (!assignees.length) fail(400, 'কাকে দেবেন বাছাই করুন');
  const d = await db.insert('tasks', {
    title, note: str(b.note, 3000), kind: b.kind === 'note' ? 'note' : 'task', priority: ['low', 'normal', 'high'].includes(b.priority) ? b.priority : 'normal',
    dueDate: isDate(b.dueDate) ? b.dueDate : null, assign, assignees, createdBy: ctx.user._id, creatorName: ctx.user.name, comments: [],
  });
  await log(ctx, 'create', 'task', d._id, `টাস্ক দেওয়া হয়েছে: "${title}" → ${assigneeLabel(d)}`);
  notify.onTask(d, b.sms).catch((e) => console.warn('[task-sms]', e.message)); // SMS goes out in the background
  return taskView(d, ctx.user);
});
route('PUT', '/api/tasks/:id', async (ctx) => {
  const t = db.get('tasks', ctx.params.id) || fail(404, 'টাস্ক পাওয়া যায়নি');
  const u = ctx.user; const b = ctx.body;
  if (!canSeeTask(t, u)) fail(403, 'অনুমতি নেই');
  const patch = {};
  if (b.status && ['todo', 'doing', 'done'].includes(b.status)) {
    const mine = (t.assignees || []).find((x) => x.userId === u._id);
    if (mine) patch.assignees = t.assignees.map((x) => (x.userId === u._id ? { ...x, status: b.status, at: new Date().toISOString() } : x));
    else if (isCeo(u) || t.createdBy === u._id) patch.assignees = t.assignees.map((x) => ({ ...x, status: b.status, at: new Date().toISOString() }));
    else fail(403, 'অনুমতি নেই');
  }
  if (isCeo(u) || t.createdBy === u._id) {
    if (b.title != null) patch.title = str(b.title, 200);
    if (b.note != null) patch.note = str(b.note, 3000);
    if (b.dueDate !== undefined) patch.dueDate = isDate(b.dueDate) ? b.dueDate : null;
    if (b.priority && ['low', 'normal', 'high'].includes(b.priority)) patch.priority = b.priority;
  }
  const d = await db.update('tasks', t._id, patch);
  if (b.status) await log(ctx, 'task', 'task', t._id, `টাস্ক "${t.title}" → ${b.status === 'done' ? 'সম্পন্ন' : b.status === 'doing' ? 'চলছে' : 'বাকি'}`);
  return taskView(d, u);
});
route('POST', '/api/tasks/:id/comments', async (ctx) => {
  const t = db.get('tasks', ctx.params.id) || fail(404, 'টাস্ক পাওয়া যায়নি');
  if (!canSeeTask(t, ctx.user)) fail(403, 'অনুমতি নেই');
  const text = str(ctx.body.text, 1000); if (!text) fail(400, 'কিছু লিখুন');
  const d = await db.update('tasks', t._id, { comments: [...(t.comments || []), { by: ctx.user.name, userId: ctx.user._id, text, at: new Date().toISOString() }] });
  return taskView(d, ctx.user);
});
route('DELETE', '/api/tasks/:id', async (ctx) => {
  const t = db.get('tasks', ctx.params.id) || fail(404, 'টাস্ক পাওয়া যায়নি');
  if (!(isCeo(ctx.user) || t.createdBy === ctx.user._id)) fail(403, 'শুধু যিনি দিয়েছেন তিনি মুছতে পারবেন');
  await db.remove('tasks', t._id);
  return { ok: true };
});

// ================= AI KEY (CEO pastes it in Settings; env var wins if set) =================
route('GET', '/api/ai-key', async (ctx) => {
  ceoOnly(ctx);
  const k = process.env.GEMINI_API_KEY || ((calc.settings().ai || {}).geminiKey) || '';
  return { set: !!k, source: process.env.GEMINI_API_KEY ? 'env' : (k ? 'app' : ''), masked: k ? k.slice(0, 4) + '••••••' + k.slice(-3) : '', model: k ? await require('./gemini').model() : '' };
});
route('PUT', '/api/ai-key', async (ctx) => {
  ceoOnly(ctx);
  const key = str(ctx.body.key, 220).replace(/\s+/g, '');
  // Google keys used to start with "AIza"; newer ones can look different, so only check the shape loosely and let Google decide.
  if (key && !/^[0-9A-Za-z._-]{20,200}$/.test(key)) fail(400, 'এটা Gemini API key মনে হচ্ছে না — পুরো key-টা কপি করেছেন কিনা দেখুন');
  if (key) { // check it works before saving
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models', { headers: { 'x-goog-api-key': key } }).catch(() => null);
    if (!r || !r.ok) fail(400, 'Google এই key গ্রহণ করেনি — ঠিক key কপি করেছেন কিনা দেখুন');
  }
  await db.update('settings', 'main', { ai: { ...(calc.settings().ai || {}), geminiKey: key } });
  await log(ctx, 'update', 'settings', 'main', key ? 'AI (Gemini) key সেট হলো' : 'AI key মুছে ফেলা হলো');
  return { set: !!key };
});

// ================= EXPENSE MODULE (separate from sales) =================
const expense = require('./expense').register({ route, db, calc, fail, str, num, isDate, isMonth, isCeo, log, auth });
require('./backup').register({ route, db, calc, fail, isCeo, log, auth });
const extras = require('./extras').register({ route, db, calc, fail, str, isCeo, log, sms });
require('./retention').register({ route, db, calc, fail, str, isCeo, isStaff, log, sms, phoneKey });
const notify = require('./notify').register({ route, db, calc, fail, str, isCeo, log, sms, dailyTick: extras.dailyTick });
require('./chat').register({ route, db, calc, fail, str, isCeo, log });
require('./reconcile').register({ route, db, calc, fail });
require('./oldsync').register({ route, db, fail });
require('./ledger').register({ route, db, calc, fail, str, log });
require('./dollarreq').register({ route, db, calc, fail, str, log });
const offers = require('./offers').register({ route, db, calc, fail, str, num, isCeo, isStaff, log, normPhone, phoneKey, normLink, ai: expense, sms });

module.exports = { routes, HttpError };

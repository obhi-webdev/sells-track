'use strict';
// First-run data: teams, members, logins, services, payment methods.
const fs = require('fs');
const path = require('path');
const db = require('./db');
const { hashPassword, randomPassword } = require('./auth');

const TEAMS = [
  { code: 'alpha', name: 'Team Alpha', mode: 'shared', color: '#FF5C00', kind: 'sales', members: ['মুগ্ধ', 'সাদ'] },
  { code: 'beta', name: 'Team Beta', mode: 'individual', color: '#2563EB', kind: 'sales', members: ['অনন্যা', 'রিজু'] },
  { code: 'rising', name: 'Team Rising', mode: 'individual', color: '#16A34A', kind: 'sales', members: ['অভি', 'নাফি'] },
  { code: 'starter', name: 'Team Starter', mode: 'individual', color: '#9333EA', kind: 'sales', members: ['শ্রাবণ', 'সেজান'] },
  { code: 'firoz', name: 'Team Firoz', mode: 'individual', color: '#0891B2', kind: 'sales', members: ['ফিরোজ'] },
  { code: 'creative', name: 'Creative', mode: 'individual', color: '#DB2777', kind: 'creative', members: ['ইব্রাহিম'] },
  { code: 'ceo', name: 'CEO Personal', mode: 'shared', color: '#0F172A', kind: 'ceo', members: ['CEO'] },
];

const SERVICES = [
  ['Ad Account Dollar', 'Ads', 'usd_custom'], ['Facebook / Instagram Ads', 'Ads', 'usd'], ['Google Ads', 'Ads', 'usd'], ['YouTube Ads', 'Ads', 'usd'], ['TikTok Ads', 'Ads', 'usd'],
  ['Logo Design', 'Design', 'fixed'], ['Cover Design', 'Design', 'fixed'], ['Post Design', 'Design', 'fixed'], ['Page Makeover', 'Design', 'fixed'],
  ['Website Development', 'Web', 'fixed'], ['Landing Page', 'Web', 'fixed'], ['Domain & Hosting', 'Web', 'fixed'],
  ['SEO', 'Growth', 'fixed'], ['Page Management (Monthly)', 'Growth', 'fixed'],
  ['Content Creation', 'Content', 'fixed'], ['Video Content / Reels', 'Content', 'fixed'], ['Product Photography', 'Content', 'fixed'],
  ['Consultancy — Standard', 'Consultancy', 'fixed'], ['Consultancy — Premium', 'Consultancy', 'fixed'],
];

async function seedIfEmpty(dataDir) {
  if (db.get('settings', 'main')) return null;
  await db.insert('settings', {
    _id: 'main',
    migrations: ['adAccount1'],
    founderPct: 5, founderBasis: 'sales',
    clientRate: 160,
    bands: { low: 5, high: 15 },
    paymentMethods: ['bKash (Personal)', 'bKash (Merchant)', 'Nagad', 'Rocket', 'Dutch-Bangla Bank', 'City Bank', 'Bangla QR', 'Cash'],
    company: {
      name: 'MOAS BD', tagline: 'Digital Marketing & Branding Agency',
      address: '38/A R.K Mission Road, Mymensingh', phone: '01792226558', email: 'moasbdofficial@gmail.com', site: 'moasbd.site',
    },
  });
  for (const [name, category, pricing] of SERVICES) {
    await db.insert('services', { name, category, pricing, standardCost: 0, active: true });
  }
  const logins = [];
  const ceoPass = process.env.CEO_PASSWORD || randomPassword();
  await db.insert('users', { username: 'ceo', name: 'CEO', role: 'ceo', passHash: hashPassword(ceoPass), active: true, prefs: {} });
  logins.push(['CEO পোর্টাল', 'ceo', ceoPass]);
  const accPass = randomPassword();
  await db.insert('users', { username: 'accounts', name: 'মুগ্ধ (Accounts)', role: 'accounts', passHash: hashPassword(accPass), active: true, prefs: {} });
  logins.push(['Accounts (মুগ্ধ)', 'accounts', accPass]);
  for (const t of TEAMS) {
    const team = await db.insert('teams', { name: t.name, code: t.code, mode: t.mode, color: t.color, kind: t.kind, active: true });
    for (const m of t.members) await db.insert('members', { teamId: team._id, name: m, active: true });
    if (t.kind === 'ceo') continue; // CEO uses the CEO login for personal sales
    const pass = randomPassword();
    await db.insert('users', { username: t.code, name: t.name, role: 'team', teamId: team._id, passHash: hashPassword(pass), active: true, prefs: {} });
    logins.push([t.name, t.code, pass]);
  }
  const lines = ['MOAS BD Sales Track — প্রথম লগইন তথ্য', 'লগইন করে পাসওয়ার্ড বদলে নিন, তারপর এই ফাইলটা মুছে দিন।', ''];
  logins.forEach(([who, u, p]) => lines.push(`${who.padEnd(22)} ইউজার: ${u.padEnd(10)} পাসওয়ার্ড: ${p}`));
  const file = path.join(dataDir, 'FIRST_LOGINS.txt');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600 });
  console.log('\n' + lines.join('\n') + '\n');
  return logins;
}

// Safe upgrades for an existing database: only adds, never changes or removes data.
async function migrate() {
  const s = db.get('settings', 'main');
  if (!s) return;
  const done = new Set(s.migrations || []);
  const patch = {};
  if (s.founderPct == null) { patch.founderPct = 5; patch.founderBasis = 'sales'; }
  if (!done.has('adAccount1')) {
    if (!db.find('services', (x) => x.pricing === 'usd_custom')) await db.insert('services', { name: 'Ad Account Dollar', category: 'Ads', pricing: 'usd_custom', standardCost: 0, active: true });
    done.add('adAccount1');
  }
  patch.migrations = [...done];
  await db.update('settings', 'main', patch);
}

module.exports = { seedIfEmpty, migrate };

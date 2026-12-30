// Data store: in-memory cache + write-through persistence.
// Uses MongoDB when MONGODB_URI is set (needs `npm install mongodb`),
// otherwise a JSON file in ./data (good for small teams and testing).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const COLLECTIONS = [
  'settings', 'users', 'teams', 'members', 'services', 'vendors', 'clients',
  'sales', 'payments', 'refunds', 'leads', 'targets', 'bonusPayouts',
  'budgets', 'burns', 'reports', 'months', 'activity', 'tasks', 'smslog', 'campaigns',
  'expenses', 'expenseCategories', 'salaryConfigs', 'salaryRecords', 'offers', 'followups', 'touches',
  'chatMsgs', 'chatReads', 'chatProfiles', 'teamProfiles', 'oldInvoices', 'ledgerAccounts', 'ledgerEntries', 'ledgerChecks', 'ledgerOverrides', 'dollarRequests', 'bankRecs', 'usdEntries',
];
// Receipts/screenshots are NOT kept in memory: they live in a separate store and are read on demand.

const cache = {};
COLLECTIONS.forEach((c) => { cache[c] = new Map(); });

let adapter = null;

function newId() {
  return crypto.randomBytes(9).toString('base64url');
}

// ---------- JSON file adapter ----------
function jsonAdapter(dir) {
  const file = path.join(dir, 'db.json');
  let timer = null;
  let writing = Promise.resolve();
  function flush() {
    const out = {};
    COLLECTIONS.forEach((c) => { out[c] = [...cache[c].values()]; });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out));
    fs.renameSync(tmp, file);
  }
  return {
    name: 'json',
    async load() {
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(file)) return;
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      COLLECTIONS.forEach((c) => (data[c] || []).forEach((d) => cache[c].set(d._id, d)));
    },
    schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => { writing = writing.then(flush).catch((e) => console.error('DB write failed', e)); }, 150);
    },
    async insert() { this.schedule(); },
    async update() { this.schedule(); },
    async remove() { this.schedule(); },
    async blobPut(id, doc) { const d = path.join(dir, 'blobs'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, id + '.json'), JSON.stringify(doc)); },
    async blobGet(id) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'blobs', path.basename(id) + '.json'), 'utf8')); } catch { return null; } },
    async close() { clearTimeout(timer); flush(); },
  };
}

// ---------- MongoDB adapter ----------
function mongoAdapter(uri, dbName) {
  let client; let db;
  return {
    name: 'mongodb',
    async load() {
      let mongodb;
      try { mongodb = require('mongodb'); } catch (e) {
        throw new Error('MONGODB_URI is set but the "mongodb" package is missing. Run: npm install mongodb');
      }
      client = new mongodb.MongoClient(uri);
      await client.connect();
      db = client.db(dbName || 'moas_sales_track');
      for (const c of COLLECTIONS) {
        const docs = await db.collection(c).find({}).toArray();
        docs.forEach((d) => cache[c].set(d._id, d));
      }
    },
    async insert(c, doc) { await db.collection(c).insertOne({ ...doc }); },
    async update(c, doc) { await db.collection(c).replaceOne({ _id: doc._id }, { ...doc }, { upsert: true }); },
    async remove(c, id) { await db.collection(c).deleteOne({ _id: id }); },
    async blobPut(id, doc) { await db.collection('blobs').replaceOne({ _id: id }, { _id: id, ...doc }, { upsert: true }); },
    async blobGet(id) { return db.collection('blobs').findOne({ _id: String(id) }); },
    async close() { if (client) await client.close(); },
  };
}

async function init(opts = {}) {
  adapter = opts.mongoUri ? mongoAdapter(opts.mongoUri, opts.mongoDb) : jsonAdapter(opts.dataDir);
  await adapter.load();
  db.ready = true;
  return adapter.name;
}

const clone = (o) => JSON.parse(JSON.stringify(o));

const db = {
  init,
  ready: false,
  collections: COLLECTIONS,
  newId,
  all(c, pred) {
    const list = [...cache[c].values()];
    return pred ? list.filter(pred) : list;
  },
  get(c, id) { return id ? cache[c].get(id) || null : null; },
  find(c, pred) { for (const d of cache[c].values()) if (pred(d)) return d; return null; },
  async insert(c, doc) {
    const d = { _id: doc._id || newId(), createdAt: new Date().toISOString(), ...doc };
    cache[c].set(d._id, d);
    await adapter.insert(c, d);
    return d;
  },
  async update(c, id, patch) {
    const cur = cache[c].get(id);
    if (!cur) return null;
    const d = { ...cur, ...patch, _id: id, updatedAt: new Date().toISOString() };
    cache[c].set(id, d);
    await adapter.update(c, d);
    return d;
  },
  async remove(c, id) {
    cache[c].delete(id);
    await adapter.remove(c, id);
  },
  async blobPut(id, doc) { await adapter.blobPut(id, doc); },
  async blobGet(id) { return adapter.blobGet(id); },
  dump() {
    const out = {};
    COLLECTIONS.forEach((c) => { out[c] = clone([...cache[c].values()]); });
    return out;
  },
  async close() { if (adapter) await adapter.close(); },
};

module.exports = db;

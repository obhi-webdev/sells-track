'use strict';
// Automatic backups to the CEO's own Google Drive.
// A small Google Apps Script (runs in the CEO's Google account, every 3 days at night) calls
// GET /api/backup/drive?key=… and saves the returned .json.gz file into a Drive folder.
// Nothing about Google is stored here — only a random key that lets the script download the backup.
const zlib = require('zlib');
const crypto = require('crypto');

const BLOB_LIMIT = 40 * 1024 * 1024; // receipts / follow-up screenshots included up to ~40MB

function register(h) {
  const { route, db, calc, fail, isCeo, log, auth } = h;
  const ceoOnly = (ctx) => { if (!isCeo(ctx.user)) fail(403, 'শুধু CEO এটা করতে পারবেন'); };
  const cfg = () => ({ ...(calc.settings().backup || {}) });
  const dhaka = () => new Date(Date.now() + 6 * 36e5).toISOString().replace('T', '_').slice(0, 16).replace(':', '-');

  async function build() {
    const data = db.dump();
    const ids = new Set();
    (data.expenses || []).forEach((e) => e.receiptId && ids.add(e.receiptId));
    (data.followups || []).forEach((f) => f.shotId && ids.add(f.shotId));
    const blobs = {}; let size = 0; let skipped = 0;
    for (const id of ids) {
      const b = await db.blobGet(id); if (!b) continue;
      const n = String(b.data || '').length;
      if (size + n > BLOB_LIMIT) { skipped++; continue; }
      size += n; const { _id, ...rest } = b; blobs[id] = rest;
    }
    const counts = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length]));
    const payload = { app: 'moas-sales-track', version: 1, at: new Date().toISOString(), counts, blobCount: Object.keys(blobs).length, blobsSkipped: skipped, data, blobs };
    return zlib.gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 });
  }

  // Google Apps Script pulls this (public, protected by the long random key)
  route('GET', '/api/backup/drive', async (ctx) => {
    const c = cfg();
    const ok = c.token && ctx.query.key && ctx.query.key.length === c.token.length && crypto.timingSafeEqual(Buffer.from(String(ctx.query.key)), Buffer.from(c.token));
    if (!ok) { await new Promise((r) => setTimeout(r, 800)); fail(403, 'key ঠিক নয়'); }
    if (ctx.query.ping) return { ok: true }; // wake-up call
    const gz = await build();
    await db.update('settings', 'main', { backup: { ...c, lastAt: new Date().toISOString(), lastSize: gz.length, count: (c.count || 0) + 1 } });
    ctx.raw(200, gz, { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="moas-sales-backup-${dhaka()}.json.gz"` });
  }, { public: true });

  route('GET', '/api/backup/status', async (ctx) => {
    ceoOnly(ctx);
    let c = cfg();
    if (!c.token) { c = { ...c, token: crypto.randomBytes(24).toString('base64url') }; await db.update('settings', 'main', { backup: c }); }
    return c;
  });
  route('POST', '/api/backup/rotate', async (ctx) => {
    ceoOnly(ctx);
    const c = { ...cfg(), token: crypto.randomBytes(24).toString('base64url') };
    await db.update('settings', 'main', { backup: c });
    await log(ctx, 'update', 'settings', 'main', 'ব্যাকআপ key বদলানো হয়েছে');
    return c;
  });
  // manual download of the same full file (with screenshots)
  route('GET', '/api/backup/full', async (ctx) => {
    ceoOnly(ctx);
    const gz = await build();
    ctx.raw(200, gz, { 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="moas-sales-backup-${dhaka()}.json.gz"` });
  });

  // ---------- restore (CEO password required) ----------
  const checkPw = async (ctx) => {
    const u = db.get('users', ctx.user._id);
    if (!u || !auth.checkPassword(String(ctx.body.password || ''), u.passHash)) { await new Promise((r) => setTimeout(r, 700)); fail(403, 'পাসওয়ার্ড মেলেনি'); }
  };
  route('POST', '/api/backup/restore', async (ctx) => {
    ceoOnly(ctx); await checkPw(ctx);
    const d = ctx.body.data;
    if (!d || typeof d !== 'object' || !Array.isArray(d.users) || !Array.isArray(d.sales)) fail(400, 'ব্যাকআপ ফাইল ঠিক নয়');
    const keepBackupCfg = cfg(); const stats = {};
    for (const c of db.collections) {
      if (!Array.isArray(d[c])) continue;
      const incoming = new Map(d[c].filter((x) => x && x._id).map((x) => [x._id, x]));
      for (const cur of db.all(c)) if (!incoming.has(cur._id)) await db.remove(c, cur._id);
      for (const [id, doc] of incoming) {
        if (db.get(c, id)) await db.remove(c, id);
        await db.insert(c, doc);
      }
      stats[c] = incoming.size;
    }
    // keep the current Drive key working after a restore
    const s = db.get('settings', 'main'); if (s) await db.update('settings', 'main', { backup: keepBackupCfg });
    await log(ctx, 'update', 'settings', 'main', 'ব্যাকআপ থেকে ডেটা ফেরত আনা হয়েছে');
    return { ok: true, stats };
  });
  route('POST', '/api/backup/restore-blobs', async (ctx) => {
    ceoOnly(ctx); await checkPw(ctx);
    const blobs = ctx.body.blobs && typeof ctx.body.blobs === 'object' ? ctx.body.blobs : {};
    let n = 0;
    for (const [id, b] of Object.entries(blobs)) { if (b && b.data) { await db.blobPut(id, b); n++; } }
    return { ok: true, n };
  });
}
module.exports = { register };

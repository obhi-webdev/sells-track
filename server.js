'use strict';
// MOAS BD Sales Track — server entry. Run: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');

// ---- tiny .env loader (no dependency) ----
(function loadEnv() {
  const f = path.join(__dirname, '.env');
  if (!fs.existsSync(f)) return;
  fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((line) => {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  });
})();

const db = require('./lib/db');
const auth = require('./lib/auth');
const { seedIfEmpty, migrate } = require('./lib/seed');
const { routes, HttpError } = require('./lib/routes');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, process.env.DATA_DIR || 'data');
const UPLOAD_DIR = path.resolve(__dirname, process.env.UPLOAD_DIR || 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 6 * 1024 * 1024;
const COOKIE = 'mst';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; worker-src 'self' blob: https://cdn.jsdelivr.net; connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com; frame-ancestors 'none'",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}
function json(res, status, obj, headers = {}) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'ফাইল খুব বড়')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function serveFile(res, file, cache) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    res.writeHead(200, {
      ...SECURITY_HEADERS, 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size, 'Cache-Control': cache || 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
}

function currentUser(req) {
  const token = auth.parseCookies(req.headers.cookie)[COOKIE];
  const p = auth.verify(token);
  if (!p) return null;
  const u = db.get('users', p.uid);
  return u && u.active ? u : null;
}

async function handleApi(req, res, url) {
  const method = req.method;
  const pathname = url.pathname;
  const isHttps = req.headers['x-forwarded-proto'] === 'https' || process.env.COOKIE_SECURE === '1';
  const ctx = {
    query: Object.fromEntries(url.searchParams), params: {}, body: {}, uploadDir: UPLOAD_DIR, user: null, headers: req.headers,
    origin: process.env.PUBLIC_URL || `${(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers['x-forwarded-host'] || req.headers.host}`,
    setCookie(token) {
      res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${auth.TOKEN_HOURS * 3600}${isHttps ? '; Secure' : ''}`);
    },
    clearCookie() { res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`); },
    _raw: null,
    raw(status, body, headers) { this._raw = { status, body, headers }; },
  };
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(pathname);
    if (!m) continue;
    r.keys.forEach((k, i) => { ctx.params[k] = decodeURIComponent(m[i + 1]); });
    const opts = r.handlers.find((h) => typeof h === 'object') || {};
    const handler = r.handlers.find((h) => typeof h === 'function');
    try {
      // CSRF guard: every state-changing call must come from our own JS.
      if (method !== 'GET' && req.headers['x-mst'] !== '1') throw new HttpError(403, 'Bad request origin');
      if (method !== 'GET') ctx.body = await readBody(req);
      if (!opts.public) {
        ctx.user = currentUser(req);
        if (!ctx.user) throw new HttpError(401, 'আবার লগইন করুন');
      }
      const out = await handler(ctx);
      if (ctx._raw) return send(res, ctx._raw.status, ctx._raw.body, { 'Cache-Control': 'no-store', ...ctx._raw.headers });
      return json(res, 200, out === undefined ? { ok: true } : out);
    } catch (e) {
      if (e instanceof HttpError) return json(res, e.status, { error: e.message, ...(e.extra || {}) });
      if (e && e.message && !e.status && /[ঀ-৿]/.test(e.message)) return json(res, 400, { error: e.message });
      console.error(e);
      return json(res, 500, { error: 'সার্ভারে সমস্যা হয়েছে' });
    }
  }
  return json(res, 404, { error: 'Not found' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  const p = decodeURIComponent(url.pathname);
  if (p.startsWith('/api/')) return handleApi(req, res, url);
  if (p.startsWith('/uploads/')) {
    if (!currentUser(req)) return send(res, 401, 'Login required', { 'Content-Type': 'text/plain' });
    const name = path.basename(p);
    return serveFile(res, path.join(UPLOAD_DIR, name), 'private, max-age=86400');
  }
  // static
  let file = path.normalize(path.join(PUBLIC_DIR, p));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 400, 'Bad path');
  if (/^\/v\/[\w-]+\/?$/.test(p)) file = path.join(PUBLIC_DIR, 'v.html'); // public invoice link
  else if (p === '/' || !path.extname(p)) file = path.join(PUBLIC_DIR, 'index.html');
  return serveFile(res, file, p.startsWith('/js/') || p.startsWith('/css/') ? 'no-cache' : 'public, max-age=3600');
});

async function start() {
  if (!process.env.APP_SECRET) console.warn('⚠ APP_SECRET সেট করা নেই — .env ফাইলে একটা লম্বা র‍্যান্ডম APP_SECRET দিন');
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const kind = await db.init({ mongoUri: process.env.MONGODB_URI, mongoDb: process.env.MONGODB_DB, dataDir: DATA_DIR });
  await seedIfEmpty(DATA_DIR);
  await migrate();
  require('./lib/sms').resume();
  server.listen(PORT, () => console.log(`MOAS Sales Track চালু: http://localhost:${PORT}  (database: ${kind})`));
}

const shutdown = async () => { try { await db.close(); } finally { process.exit(0); } };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (require.main === module) start().catch((e) => { console.error(e); process.exit(1); });
module.exports = { server, start };

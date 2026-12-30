// Reading payment screenshots and Excel files for the expense module.
// Screenshot: AI on the server if a key is set, otherwise OCR in the browser + pattern guessing.
import { post } from '../ui.js';

// ---------- image → small JPEG data URL ----------
export async function shrink(file, max = 1600, q = 0.82) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('ছবি পড়া যায়নি')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  } finally { URL.revokeObjectURL(url); }
}

// Binance P2P screenshots: the iPhone's Dynamic Island at the top shows the green Tether "T" and a red countdown.
// Look at the top strip of the picture for both colours — cheap, instant and needs no AI.
export async function looksBinance(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    if (img.height < img.width * 1.3) return false; // phone screenshots only
    const W = 300; const H = Math.round((img.height * W) / img.width); const top = Math.round(H * 0.07);
    const c = document.createElement('canvas'); c.width = W; c.height = top;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, img.width, img.height * (top / H), 0, 0, W, top);
    const d = g.getImageData(Math.round(W * 0.18), 0, Math.round(W * 0.64), top).data;
    let green = 0; let red = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i]; const gg = d[i + 1]; const b = d[i + 2];
      if (gg > 120 && gg - r > 50 && gg - b > 10) green++;
      else if (r > 150 && r - gg > 60 && r - b > 50) red++;
    }
    return green / n > 0.004 && red / n > 0.0003;
  } catch { return false; } finally { URL.revokeObjectURL(url); }
}

// The receipt copy we keep: same width × height as the screenshot, re-saved as a light JPEG
// (a 3 MB PNG screenshot usually becomes 200–400 KB and still opens sharp)
export async function archiveCopy(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('ছবি পড়া যায়নি')); i.src = url; });
    const k = Math.min(1, 3200 / Math.max(img.width, img.height)); // only giant photos are scaled
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    let out = '';
    for (const q of [0.72, 0.6, 0.48]) { out = c.toDataURL('image/jpeg', q); if (out.length * 0.75 < 2.2e6) break; }
    return out;
  } finally { URL.revokeObjectURL(url); }
}

// ---------- OCR fallback ----------
// Bigger, grey, high-contrast copy reads much better (small phone text, coloured bank headers).
async function forOcr(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.max(1, Math.min(2.5, 1800 / img.width));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height); const a = d.data;
    let sum = 0; for (let i = 0; i < a.length; i += 4) sum += 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
    const dark = sum / (a.length / 4) < 110; // dark-mode screenshot → invert
    for (let i = 0; i < a.length; i += 4) {
      let y = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]; if (dark) y = 255 - y;
      y = Math.max(0, Math.min(255, (y - 128) * 1.5 + 128));
      a[i] = a[i + 1] = a[i + 2] = y;
    }
    g.putImageData(d, 0, 0); return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}
let tessP = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tessP) {
    tessP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.onload = () => res(window.Tesseract);
      s.onerror = () => { // second source
        const s2 = document.createElement('script'); s2.src = 'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js';
        s2.onload = () => res(window.Tesseract); s2.onerror = () => { tessP = null; rej(new Error('tool')); };
        document.head.appendChild(s2);
      };
      document.head.appendChild(s);
    });
  }
  return tessP;
}
const BN = '০১২৩৪৫৬৭৮৯';
const toEn = (t) => String(t || '').replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
function guessDate(t) {
  let m = t.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = t.match(/\b(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/., ]+(20\d{2}|\d{2})\b/);
  if (m && MON[m[2].slice(0, 3).toLowerCase()]) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${pad(MON[m[2].slice(0, 3).toLowerCase()])}-${pad(m[1])}`; }
  m = t.match(/\b([A-Za-z]{3,9})\.? (\d{1,2}),? (20\d{2})\b/);
  if (m && MON[m[1].slice(0, 3).toLowerCase()]) return `${m[3]}-${pad(MON[m[1].slice(0, 3).toLowerCase()])}-${pad(m[2])}`;
  m = t.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b/); // dd/mm/yyyy (BD style)
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${pad(m[2])}-${pad(m[1])}`; }
  return null;
}
function guessAmount(t) {
  const lines = t.split('\n');
  const money = (s) => { const m = s.match(/(?:৳|tk\.?|bdt|taka)\s*([\d,]+(?:\.\d{1,2})?)|([\d,]+(?:\.\d{1,2})?)\s*(?:৳|tk\.?|bdt|taka)\b/i); return m ? Number((m[1] || m[2]).replace(/,/g, '')) : null; };
  for (const l of lines) if (/amount|total|paid|sent|send money|payment|transferred|debited/i.test(l)) { const v = money(l) ?? (l.match(/([\d,]{3,}(?:\.\d{1,2})?)/) ? Number(l.match(/([\d,]{3,}(?:\.\d{1,2})?)/)[1].replace(/,/g, '')) : null); if (v) return v; }
  const all = lines.map(money).filter((v) => v > 0);
  return all.length ? Math.max(...all) : null;
}
// Labels banks / wallets / exchangers use for the transaction number. Value can be on the same line or the next one.
const TRX_LABEL = /(trx\s*id|txn\s*(?:id|no|ref)?|transaction\s*(?:id|no\.?|number|ref(?:erence)?(?:\s*no\.?)?)|trans(?:action)?\s*ref|ref(?:erence)?\s*(?:no\.?|number|id)?|reference|utr|rrn|trace\s*(?:no|number)?|stan|approval\s*code|auth(?:orization)?\s*code|order\s*(?:id|no\.?)|invoice\s*(?:id|no\.?)|voucher\s*no\.?|tracking\s*(?:id|no\.?)|payment\s*id|receipt\s*no\.?|ট্রানজেকশন\s*(?:আইডি|নং)|রেফারেন্স)/i;
const looksId = (v) => /^[A-Z0-9][A-Z0-9\-/]{4,}$/i.test(v) && /\d/.test(v) && !/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(v) && !/^01[3-9]\d{8}$/.test(v);
function guessTrx(t) {
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(TRX_LABEL); if (!m) continue;
    const after = lines[i].slice(m.index + m[0].length).replace(/^[\s:#.\-–]+/, '').trim();
    const cand = [after.split(/\s+/)[0], ...(lines[i + 1] ? [lines[i + 1].split(/\s+/)[0]] : [])].map((x) => String(x || '').replace(/[.,;:]+$/, ''));
    const hit = cand.find(looksId); if (hit) return hit.toUpperCase();
  }
  const m2 = t.match(/\b([A-Z0-9]{10})\b/); // bKash / Nagad style
  return m2 && /\d/.test(m2[1]) && /[A-Z]/.test(m2[1]) ? m2[1] : null;
}
// Every token that could be an ID — shown as tap-to-use chips when the guess is wrong.
export function idCandidates(t) {
  const seen = new Set();
  return (toEn(t).match(/\b[A-Z0-9][A-Z0-9\-/]{5,}\b/gi) || []).map((x) => x.toUpperCase()).filter((x) => looksId(x) && !/^20\d{2}[-/]/.test(x) && !seen.has(x) && seen.add(x)).slice(0, 12);
}
function guessPayee(t) {
  const m = t.match(/(?:\bto\b|receiver|recipient|beneficiary|merchant|account name|paid to|sent to)\s*[:\-]?\s*([^\n]{3,60})/i);
  return m ? m[1].replace(/\s{2,}/g, ' ').trim() : null;
}
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Bank / wallet names and their app names — the header of a screenshot usually tells which bank it is.
const BANK_HINTS = [
  ['city', /city\s*bank|citytouch|the\s*city|সিটি/i], ['brac', /brac|astha|ব্র্যাক/i], ['dutch', /dutch|dbbl|nexus|ডাচ/i],
  ['bkash', /bkash|বিকাশ/i], ['nagad', /nagad|নগদ/i], ['rocket', /rocket|রকেট/i], ['upay', /upay|উপায়/i],
  ['islami', /islami|cellfin|ইসলামী/i], ['eastern', /\bebl\b|eastern\s*bank|skybanking/i], ['mutual', /\bmtb\b|mutual\s*trust|smart\s*banking/i],
  ['pubali', /pubali|pi\s*banking|পূবালী/i], ['prime', /prime\s*bank|mybank/i], ['ucb', /\bucb\b|united\s*commercial|upay/i], ['sonali', /sonali|সোনালী/i],
  ['bank asia', /bank\s*asia/i], ['dhaka bank', /dhaka\s*bank/i], ['standard chartered', /standard\s*chartered|\bscb\b/i], ['bangla qr', /bangla\s*qr/i],
];
export function matchMethod(text, methods) {
  const raw = String(text || ''); const t = norm(raw);
  for (const m of methods) { const k = norm(m); if (k.length >= 4 && t.includes(k)) return m; }
  if (/নগদ টাকা|নগদে দিলাম|ক্যাশ|\bcash\b|হাতে দিলাম/i.test(raw)) { const c = methods.find((m) => /cash/i.test(m)); if (c) return c; }
  const head = raw.split('\n').slice(0, 8).join(' '); // top of the screenshot first
  for (const src of [head, raw]) {
    for (const [key, re] of BANK_HINTS) if (re.test(src)) { const hit = methods.find((m) => norm(m).includes(norm(key))); if (hit) return hit; }
  }
  if (/\bcash\b|ক্যাশ|নগদ টাকা/i.test(raw)) return methods.find((m) => /cash/i.test(m)) || '';
  return '';
}
export function matchVendor(text, vendors) {
  const t = norm(text);
  return vendors.find((v) => { const k = norm(v.name); return k.length >= 3 && t.includes(k); }) || null;
}
export function parseText(raw, meta) {
  const t = toEn(raw);
  return {
    date: guessDate(t), amount: guessAmount(t), trxId: guessTrx(t), payee: guessPayee(t),
    method: matchMethod(t, meta.methods), vendor: matchVendor(t, meta.vendors), text: t,
  };
}

// Same picture uploaded twice? (exact file fingerprint)
export async function fileHash(file) {
  try { const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer()); return [...new Uint8Array(h)].slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join(''); } catch { return `${file.name}|${file.size}|${file.lastModified}`; }
}
const asDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))]);

// One screenshot → fields { date, amount, trxId, payee, method, vendorId, note, dataUrl, via }.
// Never throws: if nothing can be read it returns { failed, reason } with the picture kept, so it can be typed by hand.
export async function readShot(file, meta, onProgress) {
  let dataUrl = null;
  try { dataUrl = await shrink(file, 1100, 0.74); } catch { /* e.g. iPhone HEIC on a Windows PC */ }
  if (!dataUrl && meta.ai && file.size < 4.5e6) { try { dataUrl = await asDataUrl(file); } catch { /* ignore */ } }
  if (!dataUrl) return { failed: true, reason: 'এই ছবি খোলা যায়নি (HEIC?) — স্ক্রিনশটটা PNG/JPG হিসেবে দিন', dataUrl: null };
  const keep = archiveCopy(file).catch(() => dataUrl); // made while the AI reads
  meta.__binance = await looksBinance(file);
  const res = await readShotInner(file, meta, onProgress, dataUrl);
  return { ...res, archive: res.dataUrl ? await keep : null };
}
async function readShotInner(file, meta, onProgress, dataUrl) {
  if (meta.ai) {
    for (let t = 0; t < 2; t++) { // one retry when the AI is busy
      const r = await post('/api/expense/scan', { dataUrl, hint: meta.__binance ? 'binance' : '' }).catch(() => null);
      if (r && r.ai) {
        const v = r.vendorId ? { _id: r.vendorId } : matchVendor(`${r.app || ''} ${r.payee || ''} ${r.note || ''}`, meta.vendors);
        return { ...r, method: matchMethod(r.method || '', meta.methods) || r.method || '', vendorId: v ? v._id : '', dataUrl, via: r.vendorName ? `AI (${r.vendorName} চেনা গেছে${r.ms ? ', ' + (r.ms / 1000).toFixed(1) + 's' : ''})` : 'AI' };
      }
      if (r && r.ai === false && !r.busy) break;
    }
  }
  if (!/^data:image\/(png|jpe?g|webp)/.test(dataUrl)) return { failed: true, reason: 'AI পড়তে পারেনি — হাতে লিখুন', dataUrl };
  try {
    const T = await withTimeout(loadTesseract(), 20000, 'tool');
    const clean = await forOcr(file).catch(() => dataUrl);
    const { data } = await withTimeout(T.recognize(clean, 'eng', { logger: (m) => { if (m.status === 'recognizing text' && onProgress) onProgress(Math.round(m.progress * 100)); } }), 90000, 'slow');
    const p = parseText(data.text || '', meta);
    if (!p.amount && !p.trxId) return { failed: true, reason: 'লেখা পড়া গেল না — হাতে লিখুন', dataUrl, ids: idCandidates(data.text || ''), date: p.date, method: p.method };
    return { ids: idCandidates(data.text || ''), isPayment: true, date: p.date, amount: p.amount, trxId: p.trxId, payee: p.vendor ? p.vendor.name : p.payee, method: p.method, vendorId: p.vendor ? p.vendor._id : '', note: '', dataUrl, via: 'স্ক্যান' };
  } catch (e) {
    return { failed: true, reason: e.message === 'tool' ? 'পড়ার টুল লোড হলো না (ইন্টারনেট ধীর) — হাতে লিখুন' : 'পড়তে বেশি সময় লাগছে — হাতে লিখুন', dataUrl };
  }
}
// Pictures from a paste (Ctrl+V) or drop
export const imagesFrom = (dt) => [...((dt && dt.files) || [])].filter((f) => /^image\//.test(f.type));

// ---------- Excel / CSV ----------
let xlsxP = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxP) {
    xlsxP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
      s.onload = () => res(window.XLSX); s.onerror = () => { xlsxP = null; rej(new Error('এক্সেল পড়ার টুল লোড হয়নি — ইন্টারনেট দেখুন')); };
      document.head.appendChild(s);
    });
  }
  return xlsxP;
}
export async function readSheet(file) {
  const X = await loadXlsx();
  const wb = X.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const grid = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  // header = first row with 2+ text cells
  const hi = grid.findIndex((r) => r.filter((c) => typeof c === 'string' && c.trim()).length >= 2);
  const head = (grid[hi] || []).map((c) => String(c).trim());
  const rows = grid.slice(hi + 1).filter((r) => r.some((c) => String(c).trim() !== ''));
  return { head, rows };
}
const GUESS = {
  date: /date|তারিখ|day/i, amount: /amount|টাকা|পরিমাণ|total|bdt|tk|debit|খরচ/i, category: /categ|ক্যাটাগরি|type|ধরন|head/i,
  payee: /payee|vendor|name|বিবরণ|description|details|particular|to\b|কাকে|purpose/i, method: /method|মাধ্যম|bank|account|via|payment/i,
  ref: /trx|ref|transaction|txn|id/i, note: /note|নোট|remark|comment|memo/i,
};
export function guessColumns(head) {
  const used = new Set(); const map = {};
  Object.entries(GUESS).forEach(([k, re]) => { const i = head.findIndex((h, j) => !used.has(j) && re.test(h)); if (i >= 0) { map[k] = i; used.add(i); } });
  return map;
}
export function cellDate(v) {
  if (v instanceof Date && !isNaN(v)) { const d = new Date(v.getTime() + 6 * 36e5); return d.toISOString().slice(0, 10); }
  if (typeof v === 'number' && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
  return guessDate(toEn(String(v || '')));
}
export const cellAmount = (v) => { const n = typeof v === 'number' ? v : Number(toEn(String(v || '')).replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? Math.abs(Math.round(n * 100) / 100) : 0; };

// ---------- voice / typed sentence → expense items (rule-based; the server AI is used first when it has a key) ----------
// Bangla → rough Latin so "শপারজি" can meet "ShopperG", "এনকোড" meet "Encode".
const BL = { 'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou', 'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'ch', 'ছ': 'ch', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n', 'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n', 'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n', 'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'v', 'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h', 'ড়': 'r', 'ঢ়': 'r', 'য়': 'y', 'ৎ': 't', 'ং': 'ng', 'ঃ': 'h', 'ঁ': '', 'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', '্': '', 'ক্ষ': 'kkh' };
const latin = (s) => String(s || '').normalize('NFC').replace(/[ঀ-৿]/g, (c) => (BL[c] != null ? BL[c] : c)).toLowerCase();
// consonant skeleton with sound-alike letters merged (g/j/z, s/sh, k/c/q, f/ph, b/v, w/o)
const skel = (s) => latin(s).replace(/ph/g, 'f').replace(/sh|ch/g, 's').replace(/[cq]/g, 'k').replace(/[gz]/g, 'j').replace(/v/g, 'b').replace(/w/g, '').replace(/[^a-z]/g, '').replace(/[aeiouyh]/g, '').replace(/(.)\1+/g, '$1');
function lev(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; }
// Find a known name (vendor / member) spoken inside the sentence
export function findName(text, list) {
  const words = String(text || '').replace(/(কে|কেও|এর|ের|র|থেকে|দের|কাছে|ভাই|আপু|ভাইকে)$/u, '').split(/[\s,।.]+/).filter(Boolean)
    .map((w) => w.replace(/(কে|কেও|এর|ের|থেকে|দের|কাছ|ভাইকে|ভাই|আপুকে|আপু)$/u, ''));
  let best = null; let bestScore = 0;
  for (const it of list) {
    const target = skel(it.name); const tLow = String(it.name).toLowerCase(); if (!target) continue;
    for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= words.length; i++) {
      const w = words.slice(i, i + n).join(' ');
      if (w.toLowerCase() === tLow || w === it.name) return it;
      const sw = skel(w); if (!sw || sw.length < 2) continue;
      const score = 1 - lev(sw, target) / Math.max(sw.length, target.length);
      if (score > bestScore) { bestScore = score; best = it; }
    }
  }
  return bestScore >= 0.75 ? best : null;
}
const NUMW = { 'এক': 1, 'দুই': 2, 'তিন': 3, 'চার': 4, 'পাঁচ': 5, 'ছয়': 6, 'সাত': 7, 'আট': 8, 'নয়': 9, 'দশ': 10, 'পনেরো': 15, 'বিশ': 20, 'পঁচিশ': 25, 'ত্রিশ': 30, 'চল্লিশ': 40, 'পঞ্চাশ': 50, 'ষাট': 60, 'সত্তর': 70, 'আশি': 80, 'নব্বই': 90, 'দেড়': 1.5, 'আড়াই': 2.5 };
function sayAmount(t) {
  let s = toEn(t).replace(/(\d),(\d)/g, '$1$2');
  Object.entries(NUMW).forEach(([w, n]) => { s = s.replace(new RegExp(`(^|\\s)${w}(?=\\s*(হাজার|লাখ|লক্ষ|শো|শত))`, 'g'), `$1${n}`); });
  const m = s.match(/(\d+(?:\.\d+)?)\s*(হাজার|thousand|k\b|লাখ|লক্ষ|lakh|lac|শো|শত)?/i);
  if (!m) return null;
  let n = Number(m[1]); const u = (m[2] || '').toLowerCase();
  if (/হাজার|thousand|^k$/.test(u)) n *= 1000; else if (/লাখ|লক্ষ|lakh|lac/.test(u)) n *= 100000; else if (/শো|শত/.test(u)) n *= 100;
  return n > 0 ? n : null;
}
function sayDate(t, today) {
  const add = (n) => { const x = new Date(today + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  if (/গতকাল|yesterday/i.test(t)) return add(-1);
  if (/পরশু/.test(t)) return add(-2);
  const m = toEn(t).match(/(\d{1,2})\s*(?:তারিখ|th|st|nd|rd)/);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 31) { const d = `${today.slice(0, 8)}${pad(m[1])}`; return d <= today ? d : add(0); }
  return today;
}
const CAT_HINTS = [[/ডলার|dollar|usd/i, 'vendor'], [/রিফান্ড|refund/i, 'Client Refund'], [/চা|নাস্তা|খাবার|লাঞ্চ|ডিনার|food|lunch|snacks/i, 'Food & Entertainment'], [/ভাড়া|বিদ্যুৎ|কারেন্ট|গ্যাস|পানি|ইন্টারনেট|অফিস|rent|bill|office|wifi/i, 'Office Expense'], [/সফটওয়্যার|সাবস্ক্রিপশন|ডোমেইন|হোস্টিং|software|subscription|domain|hosting|canva|chatgpt/i, 'Software & Subscription'], [/বিজ্ঞাপন|মার্কেটিং|boost|ads?\b|marketing/i, 'Marketing Expense'], [/কিনলাম|কেনা|ল্যাপটপ|মনিটর|চেয়ার|টেবিল|laptop|monitor|chair|table/i, 'Asset Purchase']];
export function parseVoice(text, meta) {
  const segs = String(text || '').split(/[,।\n;]+|\s+(?:আর|এবং|and|তারপর)\s+/).map((x) => x.trim()).filter((x) => x.length > 2);
  const vendorCat = meta.categories.find((c) => c.kind === 'vendor');
  const byName = (n) => meta.categories.find((c) => c.name === n);
  const other = byName('Other Expense') || meta.categories.find((c) => c.kind === 'general');
  return segs.map((seg) => {
    const salary = /স্যালারি|সেলারি|বেতন|salary/i.test(seg);
    const member = salary && meta.members ? findName(seg, meta.members) : null;
    const vendor = !member ? findName(seg, meta.vendors) : null;
    let cat = vendor ? vendorCat : null;
    if (!cat) for (const [re, n] of CAT_HINTS) if (re.test(seg)) { cat = n === 'vendor' ? vendorCat : byName(n); if (cat) break; }
    return {
      type: member ? 'salary' : 'expense', date: sayDate(seg, meta.today), amount: sayAmount(seg),
      categoryId: (cat || other || {})._id, vendorId: vendor ? vendor._id : '', memberId: member ? member._id : '',
      method: matchMethod(seg, meta.methods), payee: '', note: seg.slice(0, 200),
    };
  }).filter((x) => x.amount || x.type === 'salary');
}

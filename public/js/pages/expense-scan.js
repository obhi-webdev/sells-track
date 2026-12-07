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

// ---------- OCR fallback ----------
let tessP = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tessP) {
    tessP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.onload = () => res(window.Tesseract); s.onerror = () => { tessP = null; rej(new Error('স্ক্রিনশট পড়ার টুল লোড হয়নি — ইন্টারনেট দেখুন')); };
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
function guessTrx(t) {
  const m = t.match(/(?:trx\s*id|transaction\s*(?:id|no|number|ref(?:erence)?)|txn\s*id|ref(?:erence)?\s*(?:no|id)?|order\s*(?:id|no))\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{5,})/i);
  if (m) return m[1];
  const m2 = t.match(/\b([A-Z0-9]{10})\b/); // bKash style
  return m2 && /\d/.test(m2[1]) && /[A-Z]/.test(m2[1]) ? m2[1] : null;
}
function guessPayee(t) {
  const m = t.match(/(?:\bto\b|receiver|recipient|beneficiary|merchant|account name|paid to|sent to)\s*[:\-]?\s*([^\n]{3,60})/i);
  return m ? m[1].replace(/\s{2,}/g, ' ').trim() : null;
}
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function matchMethod(text, methods) {
  const t = norm(text);
  const alias = { dbbl: 'dutch', dutchbangla: 'dutch', brac: 'brac', city: 'city', bkash: 'bkash', nagad: 'nagad', rocket: 'rocket', pubali: 'pubali', islami: 'islami', ebl: 'eastern', eastern: 'eastern', ucb: 'ucb', cash: 'cash' };
  for (const m of methods) { const k = norm(m); if (k && t.includes(k)) return m; }
  for (const [a, key] of Object.entries(alias)) if (t.includes(a)) { const hit = methods.find((m) => norm(m).includes(key)); if (hit) return hit; }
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

// One screenshot → fields { date, amount, trxId, payee, method, vendorId, note, dataUrl, via }
export async function readShot(file, meta, onProgress) {
  const dataUrl = await shrink(file);
  if (meta.ai) {
    const r = await post('/api/expense/scan', { dataUrl }).catch(() => ({ ai: false }));
    if (r.ai) {
      const v = matchVendor(`${r.payee || ''} ${r.note || ''}`, meta.vendors);
      return { ...r, method: matchMethod(r.method || '', meta.methods) || r.method || '', vendorId: v ? v._id : '', dataUrl, via: 'AI' };
    }
  }
  const T = await loadTesseract();
  const { data } = await T.recognize(dataUrl, 'eng', { logger: (m) => { if (m.status === 'recognizing text' && onProgress) onProgress(Math.round(m.progress * 100)); } });
  const p = parseText(data.text || '', meta);
  return { isPayment: !!(p.amount || p.trxId), date: p.date, amount: p.amount, trxId: p.trxId, payee: p.vendor ? p.vendor.name : p.payee, method: p.method, vendorId: p.vendor ? p.vendor._id : '', note: '', dataUrl, via: 'OCR' };
}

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

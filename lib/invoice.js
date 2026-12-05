'use strict';
// Client-facing invoice: safe data only (no cost, vendor, profit), a share link
// and a QR code that opens the live, verified copy of the invoice.
const crypto = require('crypto');
const db = require('./db');
const calc = require('./calc');
const { qrSvg } = require('./qrsvg');

const DEFAULT_TERMS = [
  'যেকোনো প্রয়োজনে আমাদের সাথে যোগাযোগ করতে কল করুন — 01792226558',
  'অ্যাড ক্যাম্পেইন চালু হওয়ার পর যদি ক্লায়েন্ট নিজ উদ্যোগে ক্যাম্পেইন বন্ধ করার সিদ্ধান্ত নেন, তাহলে অবশিষ্ট বাজেটের উপর ২০% সার্ভিস চার্জ প্রযোজ্য হবে।',
  'যদি কোনো কারণে অগ্রিম অর্থ ফেরত দিতে হয়, তাহলে সেই রিফান্ড প্রক্রিয়া সম্পন্ন হতে ৭ থেকে ১০ কার্যদিবস সময় লাগতে পারে।',
  '**For Facebook marketing, payment must be 100% in advance.**',
  'We are not responsible if the page gets restricted by Facebook while boosting.',
  'Advertising on Facebook does not guarantee sales, so please do not hold our agency responsible for sales results.',
  'It is our responsibility to keep the page safe while we have access to it.',
  'Where a refund applies, it will be processed within 7 days after all requirements are completed.',
  '**Late fee:** if payment is not made within 5 days of the end of the ad session, a fee of ৳20 per ৳1,000 per day will be charged.',
  '**Office hours:** 12 PM – 11 PM',
].join('\n');

const invoiceNo = (s) => `MB-${s.date.replace(/-/g, '').slice(2)}-${s._id.slice(0, 4).toUpperCase()}`;
const maskPhone = (p) => { const d = String(p || ''); return d.length >= 8 ? d.slice(0, 3) + '•••••' + d.slice(-3) : d; };

async function ensureToken(sale) {
  if (sale.shareToken) return sale.shareToken;
  const token = crypto.randomBytes(15).toString('base64url');
  await db.update('sales', sale._id, { shareToken: token });
  return token;
}

function statusOf(v) {
  if (v.status === 'cancelled') return ['cancelled', 'Cancelled'];
  if (v.status === 'refunded' || (v.refunded > 0 && v.refunded >= v.total)) return ['refunded', 'Refunded'];
  if (v.total > 0 && v.due <= 0) return ['paid', 'Paid'];
  if (v.paid > 0) return ['partial', 'Partially Paid'];
  return ['unpaid', 'Unpaid'];
}

function lineOf(i) {
  if (i.pricing === 'usd' || i.pricing === 'usd_custom') return { name: i.name, desc: 'Ad budget (USD)', rate: `৳${i.clientRate} / $`, qty: `$${Number(i.usd).toFixed(2)}`, amount: i.price };
  if (i.pricing === 'unit') return { name: i.name, desc: '', rate: `৳${i.unitRate} / ${i.per} ${i.unit || ''}`.trim(), qty: `${Number(i.qty).toLocaleString('en-IN')} ${i.unit || ''}`.trim(), amount: i.price };
  return { name: i.name, desc: i.note || '', rate: `৳${Number(i.price).toLocaleString('en-IN')}`, qty: '1', amount: i.price };
}

// Everything the invoice shows. `pub` = public link: hides trx ids and masks phone.
function build(sale, { origin, pub = false } = {}) {
  const v = calc.saleView(sale);
  const st = calc.settings();
  const c = db.get('clients', v.clientId) || {};
  const t = db.get('teams', v.teamId) || {};
  const [statusKey, statusLabel] = statusOf(v);
  const url = sale.shareToken ? `${String(origin || '').replace(/\/$/, '')}/v/${sale.shareToken}` : '';
  return {
    no: invoiceNo(sale), date: v.date, dueDate: v.date, endDate: v.endDate || '',
    status: statusKey, statusLabel,
    client: { name: c.name || '', pageName: c.pageName || '', phone: pub ? maskPhone(c.phone) : (c.phone || ''), address: c.address || '' },
    items: (v.items || []).map(lineOf),
    subtotal: v.gross, discount: v.discount || 0, discountReason: v.discountReason || '', total: v.total,
    paid: v.paid, refunded: v.refunded || 0, due: v.due,
    payments: (v.payments || []).map((p) => ({ date: p.date, method: p.method, amount: p.amount, trx: pub ? '' : (p.trxId || ''), verified: !!p.verified })),
    company: st.company || {}, team: t.name || '',
    terms: String(st.invoiceTerms != null && String(st.invoiceTerms).trim() ? st.invoiceTerms : DEFAULT_TERMS).split('\n').map((x) => x.trim()).filter(Boolean),
    url, qr: url ? qrSvg(url) : '', updatedAt: sale.updatedAt || sale.createdAt || '',
  };
}

module.exports = { build, ensureToken, DEFAULT_TERMS, invoiceNo };

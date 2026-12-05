'use strict';
// Payment-confirmation SMS through the agency's own masking-SMS gateway.
// Works with BulkSMSBD, Alpha SMS (sms.net.bd) or any gateway that takes a URL
// with {number} {message} {key} {sender}. Sending never blocks or breaks a payment.
const db = require('./db');
const calc = require('./calc');

const DEFAULT_TEMPLATE = 'Dear {name}, payment of Tk {amount} received via {method}{trx}. Invoice {invoice}. Due: Tk {due}. Thank you - MOAS BD';
const PRESETS = {
  bulksmsbd: { label: 'BulkSMSBD (bulksmsbd.net)' },
  smsnetbd: { label: 'Alpha SMS (sms.net.bd)' },
  custom: { label: 'অন্য কোম্পানি (Custom URL)' },
};

function config() {
  const s = calc.settings().sms || {};
  return {
    enabled: !!s.enabled, provider: PRESETS[s.provider] ? s.provider : 'bulksmsbd', apiKey: s.apiKey || '', senderId: s.senderId || '',
    url: s.url || '', method: s.method === 'POST' ? 'POST' : 'GET', okText: s.okText || '',
    trigger: s.trigger === 'added' ? 'added' : 'verified', template: s.template || DEFAULT_TEMPLATE,
  };
}
// 01XXXXXXXXX → 8801XXXXXXXXX
function bdNumber(p) {
  const d = String(p || '').replace(/[০-৯]/g, (x) => String('০১২৩৪৫৬৭৮৯'.indexOf(x))).replace(/\D/g, '');
  if (/^8801[3-9]\d{8}$/.test(d)) return d;
  if (/^01[3-9]\d{8}$/.test(d)) return '88' + d;
  if (/^1[3-9]\d{8}$/.test(d)) return '880' + d;
  return '';
}
const money = (n) => Math.round(Number(n) || 0).toLocaleString('en-IN');

function render(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m)).replace(/\s+/g, ' ').trim();
}
function messageFor(payment, cfg = config()) {
  const sale = db.get('sales', payment.saleId) || {};
  const c = db.get('clients', sale.clientId) || {};
  const v = sale._id ? calc.saleView(sale) : { due: 0 };
  const inv = sale._id ? `MB-${sale.date.replace(/-/g, '').slice(2)}-${sale._id.slice(0, 4).toUpperCase()}` : '';
  return render(cfg.template, {
    name: (c.name || 'Sir').slice(0, 30), amount: money(payment.amount), method: payment.method || '',
    trx: payment.trxId ? ` (TrxID: ${payment.trxId})` : '', trxid: payment.trxId || '', invoice: inv,
    due: money(v.due), total: money(v.total), date: payment.date || '', company: (calc.settings().company || {}).name || 'MOAS BD',
  });
}

async function call(cfg, number, message) {
  if (typeof fetch !== 'function') throw new Error('Node 18+ দরকার');
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 15000);
  try {
    let res; let text;
    if (cfg.provider === 'bulksmsbd') {
      const q = new URLSearchParams({ api_key: cfg.apiKey, type: 'text', number, senderid: cfg.senderId, message });
      res = await fetch('http://bulksmsbd.net/api/smsapi?' + q, { signal: ac.signal });
      text = await res.text();
      let j = {}; try { j = JSON.parse(text); } catch { /* not json */ }
      if (Number(j.response_code) !== 202) throw new Error(j.error_message || j.success_message || text.slice(0, 160) || ('HTTP ' + res.status));
    } else if (cfg.provider === 'smsnetbd') {
      const body = new URLSearchParams({ api_key: cfg.apiKey, msg: message, to: number });
      if (cfg.senderId) body.set('sender_id', cfg.senderId);
      res = await fetch('https://api.sms.net.bd/sendsms', { method: 'POST', body, signal: ac.signal });
      text = await res.text();
      let j = {}; try { j = JSON.parse(text); } catch { /* not json */ }
      if (Number(j.error) !== 0) throw new Error(j.msg || text.slice(0, 160) || ('HTTP ' + res.status));
    } else {
      if (!/^https?:\/\//.test(cfg.url)) throw new Error('Custom URL দিন');
      const fill = (s, enc) => s.replace(/\{number\}/g, enc(number)).replace(/\{message\}/g, enc(message)).replace(/\{key\}/g, enc(cfg.apiKey)).replace(/\{sender\}/g, enc(cfg.senderId));
      if (cfg.method === 'POST') {
        const [base, qs] = cfg.url.split('?');
        const body = new URLSearchParams(fill(qs || '', encodeURIComponent));
        res = await fetch(base, { method: 'POST', body, signal: ac.signal });
      } else {
        res = await fetch(fill(cfg.url, encodeURIComponent), { signal: ac.signal });
      }
      text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
      if (cfg.okText && !text.toLowerCase().includes(cfg.okText.toLowerCase())) throw new Error(text.slice(0, 160));
    }
    return String(text || '').slice(0, 300);
  } finally { clearTimeout(timer); }
}

async function logIt(doc) {
  try {
    await db.insert('smslog', { ...doc, at: new Date().toISOString() });
    const all = db.all('smslog').sort((a, b) => String(b.at).localeCompare(String(a.at)));
    for (const old of all.slice(300)) await db.remove('smslog', old._id); // keep the newest 300
  } catch (e) { console.warn('[sms] log failed', e.message); }
}

async function send(number, message, meta = {}) {
  const cfg = config();
  const to = bdNumber(number);
  if (!to) { await logIt({ ...meta, to: number || '', message, ok: false, result: 'ফোন নাম্বার নেই বা ঠিক নয়' }); return { ok: false, error: 'ফোন নাম্বার ঠিক নয়' }; }
  if (!cfg.apiKey && cfg.provider !== 'custom') { await logIt({ ...meta, to, message, ok: false, result: 'API key দেওয়া হয়নি' }); return { ok: false, error: 'API key দেওয়া হয়নি' }; }
  try {
    const result = await call(cfg, to, message);
    await logIt({ ...meta, to, message, ok: true, result });
    return { ok: true, result };
  } catch (e) {
    const err = e.name === 'AbortError' ? 'সময় শেষ (timeout)' : e.message;
    await logIt({ ...meta, to, message, ok: false, result: err });
    return { ok: false, error: err };
  }
}

// Called after a payment is added or verified. Fire-and-forget; one SMS per payment.
async function onPayment(payment, event) {
  try {
    const cfg = config();
    if (!cfg.enabled || !payment || payment.smsSentAt) return;
    if (cfg.trigger === 'verified' && !payment.verified) return;
    if (cfg.trigger === 'added' && event !== 'added') return;
    const sale = db.get('sales', payment.saleId); if (!sale) return;
    const c = db.get('clients', sale.clientId) || {};
    await db.update('payments', payment._id, { smsSentAt: new Date().toISOString() });
    const r = await send(c.phone, messageFor(payment, cfg), { kind: 'payment', paymentId: payment._id, saleId: sale._id, client: c.name || '' });
    if (!r.ok) await db.update('payments', payment._id, { smsSentAt: null, smsError: r.error });
  } catch (e) { console.warn('[sms]', e.message); }
}

module.exports = { config, send, onPayment, messageFor, render, bdNumber, DEFAULT_TEMPLATE, PRESETS };

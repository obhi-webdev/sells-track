'use strict';
// Smart sale entry: turns a casual Bangla / Banglish / English sentence into a
// sale draft (client, services, payment). Works with NO API key using rules;
// if GEMINI_API_KEY, OPENAI_API_KEY or ANTHROPIC_API_KEY is set on the server
// it asks that model first and falls back to the rules if anything fails.
// The draft only FILLS the form — a person still reviews and presses Save.

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toAscii = (s) => String(s || '').replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
const norm = (s) => toAscii(s).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const digits = (s) => toAscii(s).replace(/\D/g, '');

function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---------- payment method aliases ----------
const METHOD_HINTS = [
  [/(city|সিটি)/i, /city/i],
  [/(dutch|ডাচ|dbbl)/i, /dutch/i],
  [/(merchant|মার্চেন্ট)/i, /merchant/i],
  [/(bkash|b kash|বিকাশ|bikash)/i, /bkash/i],
  [/(nagad|নগদ অ্যাকাউন্ট|নগদ একাউন্ট|nogod|নগদে)/i, /nagad/i],
  [/(rocket|রকেট)/i, /rocket/i],
  [/(qr|কিউআর)/i, /qr/i],
  [/(cash|ক্যাশ|হাতে হাতে|হাতে দিয়েছে)/i, /cash/i],
  [/(bank|ব্যাংক|ব্যাঙ্ক)/i, /bank/i],
];
function findMethod(text, methods) {
  const t = String(text);
  for (const m of methods) { if (m && t.toLowerCase().includes(m.toLowerCase())) return m; }
  for (const [say, want] of METHOD_HINTS) {
    if (!say.test(t)) continue;
    // "bkash" alone → prefer Personal, "merchant" handled above
    const hit = methods.filter((m) => want.test(m));
    if (hit.length) return hit.find((m) => /personal/i.test(m)) || hit[0];
  }
  // plain Bangla "নগদ" usually means the Nagad wallet in payment talk
  if (/নগদ/.test(t)) { const n = methods.find((m) => /nagad/i.test(m)); if (n) return n; }
  return '';
}

// ---------- money ----------
// Returns [{value, kind:'tk'|'usd', idx, raw}]
function findMoney(text) {
  const t = toAscii(text).replace(/(\d),(?=\d{2,3}\b)/g, '$1');
  const out = [];
  const re = /(\$\s*)?(\d+(?:\.\d+)?)\s*(k\b|কে\b|হাজার|hajar|lakh|লাখ|লক্ষ)?\s*(\$|usd|dollar|ডলার|ডলারের|taka|টাকা|টাকার|tk|৳)?/gi;
  let m;
  while ((m = re.exec(t))) {
    if (!m[2]) continue;
    let v = Number(m[2]);
    const mult = (m[3] || '').toLowerCase();
    if (/^(k|কে|হাজার|hajar)$/.test(mult)) v *= 1000;
    if (/^(lakh|লাখ|লক্ষ)$/.test(mult)) v *= 100000;
    const unit = (m[4] || '').toLowerCase();
    const usd = !!m[1] || /^(\$|usd|dollar|ডলার|ডলারের)$/.test(unit);
    // skip phone numbers, dates, trx ids
    if (m[2].length >= 9 && !mult) { re.lastIndex = m.index + (m[1] || '').length + m[2].length; continue; }
    if (!usd && !unit && !mult && v < 100) { re.lastIndex = m.index + (m[1] || '').length + m[2].length; continue; }
    if (/[a-z]/i.test(t[m.index + (m[1] || '').length + m[2].length] || '') && !mult && !unit) { re.lastIndex = m.index + (m[1] || '').length + m[2].length; continue; }
    if (/[a-z0-9]/i.test(t[m.index - 1] || '') && !m[1]) continue;
    // a number glued to a percentage / day count is not money
    const after = t.slice(m.index + m[0].length, m.index + m[0].length + 6);
    if (/^\s*(%|দিন|din|day|তারিখ)/i.test(after)) continue;
    out.push({ value: v, kind: usd ? 'usd' : 'tk', idx: m.index, raw: m[0].trim() });
  }
  return out;
}

// ---------- services ----------
const SVC_HINTS = [
  { say: /(ad ?account|অ্যাড ?অ্যাকাউন্ট|এড ?একাউন্ট|অ্যাড একাউন্ট|ডলার সেল|dollar sell|ad acc)/i, pick: (s) => s.pricing === 'usd_custom' },
  { say: /(boost|বুস্ট|বুষ্ট|ads?\b|অ্যাড|এড|campaign|ক্যাম্পেইন|ফেসবুক|facebook|fb|meta|marketing|মার্কেটিং|প্রমোশন|promotion)/i, pick: (s) => s.pricing === 'usd' },
  { say: /(logo|লোগো)/i, pick: (s) => /logo|লোগো/i.test(s.name) },
  { say: /(design|ডিজাইন|post|পোস্ট|banner|ব্যানার|creative|ক্রিয়েটিভ)/i, pick: (s) => /design|ডিজাইন|creative|post|graphic/i.test(s.name + ' ' + s.category) },
  { say: /(video|ভিডিও|reel|রিল|edit|এডিট)/i, pick: (s) => /video|ভিডিও|reel|edit/i.test(s.name + ' ' + s.category) },
  { say: /(web|ওয়েব|site|সাইট|landing|ল্যান্ডিং)/i, pick: (s) => /web|ওয়েব|site|landing/i.test(s.name + ' ' + s.category) },
  { say: /(seo|এসইও)/i, pick: (s) => /seo/i.test(s.name + ' ' + s.category) },
  { say: /(consult|কনসাল|session|সেশন)/i, pick: (s) => /consult|কনসাল|session/i.test(s.name + ' ' + s.category) },
  { say: /(page setup|পেজ সেটআপ|setup|সেটআপ)/i, pick: (s) => /setup|সেটআপ/i.test(s.name) },
];
function findServices(text, services) {
  const t = norm(text);
  const found = [];
  // exact service-name match first
  services.forEach((s) => { const n = norm(s.name); if (n.length >= 3 && t.includes(n)) found.push(s); });
  if (found.length) return found;
  for (const h of SVC_HINTS) {
    if (!h.say.test(text)) continue;
    const s = services.find(h.pick);
    if (s && !found.includes(s)) found.push(s);
    if (found.length) break;
  }
  return found;
}


// Rough Bangla → Latin so "সুমন" can match "Sumon" and "ইউনিক" can match "Unique".
const BN2L = { 'ক': 'k', 'খ': 'k', 'গ': 'g', 'ঘ': 'g', 'ঙ': 'n', 'চ': 'c', 'ছ': 'c', 'জ': 'j', 'ঝ': 'j', 'ঞ': 'n', 'ট': 't', 'ঠ': 't', 'ড': 'd', 'ঢ': 'd', 'ণ': 'n', 'ত': 't', 'থ': 't', 'দ': 'd', 'ধ': 'd', 'ন': 'n', 'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'b', 'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 's', 'ষ': 's', 'স': 's', 'হ': 'h', 'ড়': 'r', 'ঢ়': 'r', 'য়': 'y', 'ৎ': 't', 'ং': 'n', 'ঁ': '' };
function skeleton(w) {
  let s = String(w || '').toLowerCase();
  s = s.replace(/[\u0980-\u09FF]/g, (ch) => (BN2L[ch] != null ? BN2L[ch] : ''));
  s = s.replace(/ph/g, 'f').replace(/bh/g, 'b').replace(/sh|ch/g, 's').replace(/kh/g, 'k').replace(/q|c(?!h)/g, 'k').replace(/x/g, 'ks').replace(/z/g, 'j').replace(/v/g, 'b').replace(/w/g, '');
  return s.replace(/[^a-z]/g, '').replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1');
}

// ---------- client ----------
const STOP = /(হচ্ছে|হলো|হল|দিচ্ছে|দিছে|দিয়েছে|দিয়েছেন|দিলো|দিল|দিবে|দিবেন|করেছে|করছে|করেছেন|পেমেন্ট|payment|paid|পেইড|এর|er|ke|কে|থেকে|theke|নতুন|new|client|ক্লায়েন্ট|ক্লাইন্ট|কাজ|kaj|টাকা|taka|tk|ডলার|dollar|আজ|ajke|আজকে|গতকাল|kalke|\d)/i;
const HONOR = /\s*(ভাইয়া|ভাই|আপা|আপু|ভাবি|স্যার|সাহেব|bhaiya|bhai|vai|apu|apa|sir|vabi|bhabi|ji)(?=\s|$|[,.।])/gi;
function guessName(text) {
  let s = toAscii(text).trim();
  s = s.replace(/^((new|নতুন)\s+)?(sale|সেল|client|ক্লায়েন্ট|ক্লাইন্ট)?\s*[:\-–]?\s*/i, '');
  s = s.replace(/^(আজকে|আজ|ajke|aj|today|গতকাল|kalke|yesterday|পরশু)\s+/i, '');
  const words = s.split(/\s+/);
  const keep = [];
  for (const w of words) {
    if (STOP.test(w) || SVC_HINTS.some((h) => h.say.test(w))) break;
    keep.push(w);
    if (keep.length >= 4) break;
  }
  return keep.join(' ').replace(HONOR, '').replace(/[,.:;।]+$/, '').trim();
}
function matchClient(text, clients) {
  const ph = (toAscii(text).match(/(?:\+?88)?0?1[3-9]\d{8}/) || [])[0];
  if (ph) {
    const d = digits(ph).slice(-10);
    const c = clients.find((x) => [x.phone, x.whatsapp].some((p) => p && digits(p).slice(-10) === d));
    if (c) return { client: c, phone: ph };
  }
  const t = ' ' + norm(text) + ' ';
  let best = null; let score = 0;
  clients.forEach((c) => {
    [c.name, c.pageName].filter(Boolean).forEach((n) => {
      const nn = norm(n).replace(HONOR, ' ').trim();
      if (nn.length < 2) return;
      let sc = 0;
      if (t.includes(' ' + nn + ' ')) sc = 100 + nn.length;
      else {
        const toks = nn.split(' ').filter((x) => x.length >= 3);
        const hit = toks.filter((x) => t.includes(' ' + x + ' ') || t.includes(' ' + x));
        if (hit.length) sc = (hit.length / toks.length) * 60 + hit.join('').length;
        else {
          // cross-script: compare consonant skeletons of the first name word
          const sk = skeleton(nn.split(' ')[0]);
          const words = t.trim().split(' ').slice(0, 5).map(skeleton);
          if (sk.length >= 2 && words.includes(sk)) sc = 45 + sk.length;
        }
      }
      if (sc > score) { score = sc; best = c; }
    });
  });
  return { client: score >= 40 ? best : null, phone: ph || '' };
}

// ---------- the rules engine ----------
function ruleParse(text, ctx) {
  const { services, clients, methods, rate, today } = ctx;
  const raw = String(text || '');
  const notes = [];
  const draft = { client: null, items: [], payment: null, discount: 0, date: today, status: 'running' };

  // date
  if (/(গতকাল|kalke|kal\b|yesterday)/i.test(raw)) draft.date = addDays(today, -1);
  if (/(পরশু|porshu)/i.test(raw)) draft.date = addDays(today, -2);
  const dm = toAscii(raw).match(/\b(\d{4}-\d{2}-\d{2})\b/); if (dm) draft.date = dm[1];

  // client
  const { client, phone } = matchClient(raw, clients);
  if (client) draft.client = { id: client._id, name: client.name, pageName: client.pageName || '', phone: client.phone || '' };
  else {
    const name = guessName(raw);
    if (name) draft.client = { id: null, name, phone: phone || '' };
  }

  // money
  const money = findMoney(raw);
  const discM = toAscii(raw).match(/(ডিসকাউন্ট|discount|ছাড়|chhar|char)\s*(\d+(?:\.\d+)?)/i) || toAscii(raw).match(/(\d+(?:\.\d+)?)\s*(টাকা|taka|tk)?\s*(ডিসকাউন্ট|discount|ছাড়)/i);
  const discVal = discM ? Number(discM[2] && !isNaN(discM[2]) ? discM[2] : discM[1]) : 0;
  if (discVal) draft.discount = discVal;
  const usdAmt = money.find((x) => x.kind === 'usd');
  let tkList = money.filter((x) => x.kind === 'tk' && x.value !== discVal);

  // services
  let svcs = findServices(raw, services);
  if (!svcs.length && usdAmt) { const s = services.find((x) => x.pricing === 'usd'); if (s) svcs = [s]; }
  const svc = svcs[0] || null;
  const item = { serviceId: svc ? svc._id : '', serviceName: svc ? svc.name : '' };
  let usedTk = null;
  if (svc && (svc.pricing === 'usd' || svc.pricing === 'usd_custom')) {
    const rateM = toAscii(raw).match(/(\d{3}(?:\.\d+)?)\s*(টাকা|taka|tk|৳)?\s*(রেট|rate|করে|kore)/i);
    if (rateM && Number(rateM[1]) >= 100 && Number(rateM[1]) <= 300) { item.clientRate = Number(rateM[1]); tkList = tkList.filter((x) => x.value !== item.clientRate); }
    if (usdAmt) item.usd = usdAmt.value;
    else if (tkList[0]) { usedTk = tkList[0]; const r = item.clientRate || rate; item.usd = Math.round((tkList[0].value / r) * 100) / 100; notes.push(`৳${tkList[0].value} ÷ ৳${r} = $${item.usd} ধরা হয়েছে`); }
  } else if (tkList[0]) { item.price = tkList[0].value; usedTk = tkList[0]; }
  else if (usdAmt) item.price = Math.round(usdAmt.value * rate);
  if (item.serviceId || item.price || item.usd) draft.items.push(item);
  const total = item.usd ? item.usd * (item.clientRate || rate) : (item.price || 0);

  // payment
  const paidWords = /(paid|পেইড|পেমেন্ট|payment|দিয়েছে|দিয়েছেন|দিছে|দিলো|দিল|পেয়েছি|পাইছি|পাঠিয়েছে|পাঠাইছে|received|রিসিভ|জমা|অ্যাডভান্স|advance|অগ্রিম)/i;
  const method = findMethod(raw, methods);
  if (paidWords.test(raw) || method) {
    let amount = 0;
    const adv = toAscii(raw).match(/(\d+(?:\.\d+)?)\s*(k|হাজার)?\s*(টাকা|tk|taka)?\s*(অ্যাডভান্স|advance|অগ্রিম|জমা)/i);
    const dueM = toAscii(raw).match(/(\d+(?:\.\d+)?)\s*(k|হাজার)?\s*(টাকা|tk|taka)?\s*(বাকি|baki|due)/i) || toAscii(raw).match(/(বাকি|baki|due)\s*(\d+(?:\.\d+)?)/i);
    const k = (v, m) => Number(v) * (/^(k|হাজার)$/i.test(m || '') ? 1000 : 1);
    if (adv) amount = k(adv[1], adv[2]);
    else if (dueM) { const dv = dueM[1] && !isNaN(dueM[1]) ? k(dueM[1], dueM[2]) : Number(dueM[2]); amount = Math.max(0, total - draft.discount - dv); }
    else if (tkList.filter((x) => x !== usedTk).length) {
      // a taka amount that wasn't the bill itself is what was paid ("50 dollar boost, 5000 paid")
      const rest = tkList.filter((x) => x !== usedTk);
      amount = usedTk && rest[0].value === usedTk.value ? Math.max(0, total - draft.discount) : rest[0].value;
    }
    else amount = Math.max(0, total - draft.discount);
    if (/(বাকি|baki|due|দেয় নাই|দেয়নি|দেয় নি|not paid|unpaid)/i.test(raw) && !dueM && !adv && !/(পেইড|paid|দিয়েছে|পেয়েছি)/i.test(raw)) amount = 0;
    if (amount > 0) {
      const trx = (raw.match(/(?:trx|txn|trxid|ট্রানজেকশন|tran)\s*(?:id)?\s*[:#-]?\s*([A-Z0-9]{6,})/i) || raw.match(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8,12}\b/) || [])[1] || '';
      draft.payment = { amount: Math.round(amount), method, trxId: trx };
      if (!method) notes.push('পেমেন্টের মাধ্যম বুঝতে পারিনি — বাছাই করে দিন');
    }
  }
  if (!svc) notes.push('সার্ভিস বুঝতে পারিনি — বাছাই করে দিন');
  if (!draft.client) notes.push('ক্লায়েন্টের নাম বুঝতে পারিনি');
  draft.notes = notes;
  return draft;
}

// ---------- optional LLM ----------
function provider() {
  if (require('./gemini').key()) return 'gemini';
  if (process.env.OPENAI_API_KEY) return 'openai';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  return null;
}
function prompt(text, ctx) {
  const svc = ctx.services.map((s) => `${s._id} | ${s.name} | ${s.category} | ${s.pricing}`).join('\n');
  const cl = ctx.clients.slice(0, 400).map((c) => `${c._id} | ${c.name}${c.pageName ? ' / ' + c.pageName : ''}${c.phone ? ' | ' + c.phone : ''}`).join('\n');
  return `You fill a sales form for a Bangladeshi digital agency. The user writes casually in Bangla, Banglish or English.
Today is ${ctx.today}. Standard dollar rate: ৳${ctx.rate} per $. Bangla digits/words (৫ হাজার = 5000, 5k = 5000) are numbers.
SERVICES (id | name | category | pricing). pricing "usd" = Facebook ad dollars billed at the standard rate (give "usd"); "usd_custom" = ad-account dollars at a per-client rate (give "usd" and "clientRate"); "fixed" = taka price (give "price").
${svc}
EXISTING CLIENTS (id | name / page | phone) — match even if spelled in another script (ইউনিক = Unique):
${cl || '(none)'}
PAYMENT METHODS (use exactly one of these strings or ""): ${ctx.methods.join(', ')}
Return ONLY JSON:
{"client":{"id":"<existing id or null>","name":"<name if new>","phone":""},
 "items":[{"serviceId":"<id>","usd":0,"clientRate":0,"price":0}],
 "payment":{"amount":0,"method":"","trxId":""} or null,
 "discount":0,"date":"YYYY-MM-DD","notes":["short Bangla notes about anything unclear"]}
Rules: payment only if money was actually received; if only a part was paid, amount = that part. If a taka amount is given for an ads service, usd = taka / ${ctx.rate}. Never invent phone numbers or trx ids.
TEXT: """${text}"""`;
}
async function llm(text, ctx) {
  const p = provider(); if (!p || typeof fetch !== 'function') return null;
  const body = prompt(text, ctx);
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), 15000);
  try {
    let out = '';
    if (p === 'gemini') {
      const model = await require('./gemini').model();
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': require('./gemini').key() },
        body: JSON.stringify({ contents: [{ parts: [{ text: body }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }),
      });
      const j = await r.json(); out = j.candidates && j.candidates[0] && j.candidates[0].content.parts.map((x) => x.text).join('');
    } else if (p === 'openai') {
      const r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
        body: JSON.stringify({ model: process.env.AI_MODEL || 'gpt-4o-mini', temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'user', content: body }] }),
      });
      const j = await r.json(); out = j.choices && j.choices[0].message.content;
    } else {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-4-5', max_tokens: 800, messages: [{ role: 'user', content: body }] }),
      });
      const j = await r.json(); out = j.content && j.content.map((x) => x.text || '').join('');
    }
    const m = String(out || '').match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch (e) {
    console.warn('[ai] fallback to rules:', e.message);
    return null;
  } finally { clearTimeout(timer); }
}

// Keep only ids/values that really exist, so the model can never inject anything.
function clean(d, ctx, rules) {
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v) * 100) / 100 : 0);
  const out = { client: null, items: [], payment: null, discount: num(d.discount), date: /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') ? d.date : ctx.today, status: 'running', notes: [] };
  const c = d.client || {};
  const ex = c.id && ctx.clients.find((x) => x._id === c.id);
  if (ex) out.client = { id: ex._id, name: ex.name, pageName: ex.pageName || '', phone: ex.phone || '' };
  else if (c.name) out.client = { id: null, name: String(c.name).slice(0, 80), phone: String(c.phone || '').replace(/[^\d+]/g, '').slice(0, 16) };
  (Array.isArray(d.items) ? d.items : []).slice(0, 6).forEach((it) => {
    const s = ctx.services.find((x) => x._id === it.serviceId);
    const o = { serviceId: s ? s._id : '', serviceName: s ? s.name : '' };
    if (s && s.pricing !== 'fixed') { o.usd = num(it.usd); if (num(it.clientRate) >= 100 && num(it.clientRate) <= 300) o.clientRate = num(it.clientRate); } else o.price = num(it.price);
    if (o.serviceId || o.price || o.usd) out.items.push(o);
  });
  if (d.payment && num(d.payment.amount)) {
    out.payment = { amount: Math.round(num(d.payment.amount)), method: ctx.methods.includes(d.payment.method) ? d.payment.method : '', trxId: String(d.payment.trxId || '').replace(/[^\w-]/g, '').slice(0, 30) };
  }
  out.notes = (Array.isArray(d.notes) ? d.notes : []).map((x) => String(x).slice(0, 140)).slice(0, 4);
  // fill gaps from the rules engine
  if (!out.client && rules.client) out.client = rules.client;
  if (!out.items.length && rules.items.length) out.items = rules.items;
  if (!out.payment && rules.payment) out.payment = rules.payment;
  return out;
}

async function parseSale(text, ctx) {
  const t = String(text || '').slice(0, 1000);
  const rules = ruleParse(t, ctx);
  const ai = await llm(t, ctx);
  if (ai) return { ...clean(ai, ctx, rules), engine: provider() };
  return { ...rules, engine: 'rules' };
}

module.exports = { parseSale, ruleParse, aiEnabled: () => !!provider() };

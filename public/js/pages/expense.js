// Expense module — its own page, separate from sales. Employees: add + my records only.
// CEO/Accounts: overview, all expenses (review), vendor payments, refunds, reports; CEO also salary + categories.
import { S, get, post, put, del, qs, esc, tk, icon, mount, modal, confirmBox, toast, errToast, withBusy, formData, isCeo, dateFmt, monthName } from '../ui.js';
import { readShot, readSheet, guessColumns, cellDate, cellAmount, matchMethod, matchVendor, parseVoice, fileHash, imagesFrom } from './expense-scan.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
const ST = {
  pending: ['রিভিউ বাকি', 'warn'], approved: ['অ্যাপ্রুভড', 'good'], rejected: ['বাতিল', 'bad'],
  correction: ['ঠিক করতে হবে', 'info'], void: ['Void', ''],
};
const chip = (s) => { const [l, c] = ST[s] || [s, '']; return `<span class="chip ${c}">${l}</span>`; };
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
let META = null;
// Small text prompt in our own modal (browser prompt() looks out of place)
const askText = (title, ph = '') => new Promise((res) => {
  let done = false;
  modal({
    title, body: `<textarea id="askT" rows="3" placeholder="${esc(ph)}" style="width:100%"></textarea>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>ঠিক আছে</button>',
    onMount: (root, close) => {
      root.querySelector('[data-ok]').onclick = () => { const v = root.querySelector('#askT').value.trim(); if (!v) return; done = true; close(); res(v); };
      root.parentElement.addEventListener('click', (e) => { if (!done && (e.target === root.parentElement || e.target.closest('[data-close]'))) res(''); });
    },
  });
});

// ---------- receipt: shrink photos on the phone before upload ----------
async function prepFile(file) {
  if (!file) return null;
  if (file.type === 'application/pdf') {
    if (file.size > 2.5 * 1024 * 1024) throw new Error('PDF ২.৫MB এর কম হতে হবে');
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  }
  if (!/^image\//.test(file.type)) throw new Error('শুধু ছবি বা PDF');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('ছবি পড়া যায়নি')); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally { URL.revokeObjectURL(url); }
}

// ---------- the add / edit form (same for everyone) ----------
function formHtml(m, e = {}) {
  const cat = m.categories.find((c) => c._id === e.categoryId) || null;
  return `<form class="xform" autocomplete="off">
    <label class="xscan"><input type="file" accept="image/*" data-scan hidden>${icon('spark', 'ico')}<span><b>স্ক্রিনশট থেকে নিজে থেকে পূরণ</b><small>চাপ দিয়ে ছবি দিন — কম্পিউটারে Ctrl+V দিয়ে পেস্ট বা টেনে এনেও দেওয়া যায়। তারিখ, টাকা, TrxID, নাম তুলে নেবে; আপনি মিলিয়ে জমা দিন।</small></span></label>
    <div class="xf-row2">
      <label class="field">তারিখ<input type="date" name="date" value="${esc(e.date || m.today)}" max="${m.today}" required></label>
      <label class="field">টাকা (৳)<input name="amount" type="number" inputmode="decimal" min="0" step="0.01" value="${e.amount != null ? e.amount : ''}" placeholder="0" required></label>
    </div>
    <label class="field">ক্যাটাগরি<select name="categoryId" required><option value="">বাছাই করুন</option>${m.categories.map((c) => `<option value="${c._id}" data-kind="${c.kind}" ${c._id === e.categoryId || (m.categories.length === 1 && !e.categoryId) ? 'selected' : ''}>${esc(c.name)}${c.visibility === 'ceo' ? ' 🔒' : ''}</option>`).join('')}</select></label>
    <div class="xk xk-vendor ${cat && cat.kind === 'vendor' ? '' : 'hide'}">
      <div class="xf-row2">
        <label class="field">ভ্যান্ডর<select name="vendorId"><option value="">— বাছাই করুন —</option>${m.vendors.map((v) => `<option value="${v._id}" ${v._id === e.vendorId ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        <label class="field">সার্ভিস <span class="hint">ঐচ্ছিক</span><select name="serviceId"><option value="">—</option>${m.services.map((s) => `<option value="${s._id}" data-v="${s.vendorIds.join(' ')}" ${s._id === e.serviceId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      </div>
      ${m.ceo ? `<label class="field">ডলার ($) <span class="hint xusd-h">ভ্যান্ডরের রেটে নিজে থেকে হিসাব হয়</span><input name="usd" type="number" step="0.01" min="0" value="${e.usd || ''}" placeholder="0"></label>` : '<p class="small muted xusd-note">ডলারের পরিমাণ ভ্যান্ডরের রেটে নিজে থেকে হিসাব হবে</p>'}
    </div>
    <div class="xk xk-refund ${cat && cat.kind === 'refund' ? '' : 'hide'}">
      <div class="xf-row2">
        <label class="field">ক্লায়েন্ট<input name="clientName" list="xClients" value="${esc(e.clientName || '')}" placeholder="নাম লিখে খুঁজুন"><datalist id="xClients">${m.clients.map((c) => `<option value="${esc(c.name)}">${esc(c.phone)}</option>`).join('')}</datalist></label>
        <label class="field">সেল / ইনভয়েস নম্বর <span class="hint">ঐচ্ছিক</span><input name="saleRef" value="${esc(e.saleRef || '')}" placeholder="MB-…"></label>
      </div>
    </div>
    <label class="field xk-payee">কাকে দেওয়া হলো <span class="hint">নাম</span><input name="payee" value="${esc(e.payee || '')}" placeholder="যেমন দোকান / ব্যক্তির নাম"></label>
    <label class="field">পেমেন্ট মেথড / ব্যাংক<select name="method" required><option value="">বাছাই করুন</option>${[...m.methods, ...(e.method && !m.methods.includes(e.method) ? [e.method] : [])].map((x) => `<option ${x === e.method ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
    <label class="field">ট্রানজেকশন আইডি / রেফারেন্স<input name="ref" value="${esc(e.ref || '')}" placeholder="TrxID, চেক নং …"><div class="xids hide"></div></label>
    <label class="field">রসিদ / স্ক্রিনশট <span class="hint">ছবি বা PDF</span>
      <div class="xfile"><input type="file" name="file" accept="image/*,application/pdf"><span class="xfile-name">${e.hasReceipt ? '✓ আগের রসিদ আছে' : ''}</span></div></label>
    <label class="field">নোট <span class="hint">ঐচ্ছিক</span><textarea name="note" rows="2">${esc(e.note || '')}</textarea></label>
  </form>`;
}
function wireForm(root, m) {
  const f = root.querySelector('.xform');
  const kind = () => (f.categoryId.selectedOptions[0] || {}).dataset?.kind || '';
  const sync = () => {
    const k = kind();
    f.querySelector('.xk-vendor').classList.toggle('hide', k !== 'vendor');
    f.querySelector('.xk-refund').classList.toggle('hide', k !== 'refund');
    f.querySelector('.xk-payee').classList.toggle('hide', k === 'refund');
  };
  f.categoryId.addEventListener('change', sync); sync();
  // CEO: dollars follow amount ÷ vendor's buying rate until typed by hand
  let usdTyped = !!(f.usd && f.usd.value);
  const autoUsd = () => {
    if (!f.usd || usdTyped) return;
    const v = m.vendors.find((x) => x._id === f.vendorId.value); const a = Number(f.amount.value);
    f.usd.value = v && v.rate && a > 0 ? Math.round((a / v.rate) * 100) / 100 : '';
    const h = f.querySelector('.xusd-h'); if (h) h.textContent = v && v.rate ? `৳${v.rate} রেটে` : 'ভ্যান্ডরের রেটে নিজে থেকে হিসাব হয়';
  };
  if (f.usd) { f.usd.addEventListener('input', () => { usdTyped = !!f.usd.value; }); f.amount.addEventListener('input', autoUsd); f.vendorId.addEventListener('change', autoUsd); }
  f.__autoUsd = autoUsd;
  f.vendorId.addEventListener('change', () => { // vendor's own services first
    const v = f.vendorId.value;
    [...f.serviceId.options].forEach((o) => { if (o.value) o.hidden = !!v && !!o.dataset.v && !o.dataset.v.split(' ').includes(v); });
  });
  let shotData = null; // the scanned screenshot doubles as the receipt
  f.file.addEventListener('change', () => { shotData = null; f.querySelector('.xfile-name').textContent = f.file.files[0] ? f.file.files[0].name : ''; });
  const scanIn = f.querySelector('[data-scan]'); const scanBox = f.querySelector('.xscan');
  f.querySelector('.xids').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (!b) return; e.preventDefault(); f.ref.value = b.dataset.id; f.querySelectorAll('.xids button').forEach((x) => x.classList.toggle('on', x === b)); });
  const scanFile = async (file) => {
    if (!file) return;
    const small = scanBox.querySelector('small');
    scanBox.classList.add('busy'); small.textContent = 'পড়ছে…';
    try {
      const r = await readShot(file, m, (p) => { small.textContent = `পড়ছে… ${p}%`; });
      if (r.dataUrl) {
        shotData = r.archive || r.dataUrl; f.file.value = '';
        // the screenshot is the receipt — no second upload; a small preview to open it
        const fld = f.querySelector('.xfile').closest('.field'); fld.classList.add('xr-auto');
        let pv = f.querySelector('.xr-prev'); if (!pv) { pv = document.createElement('div'); pv.className = 'xr-prev'; fld.after(pv); }
        pv.innerHTML = `<img src="${shotData}" alt=""><span><b>স্ক্রিনশটটাই রসিদ হিসেবে সেভ হবে</b><small>${Math.round(shotData.length * 0.75 / 1024)} KB · আসল মাপেই</small></span><button type="button" class="btn sm" data-xprev>দেখুন</button>`;
        pv.querySelector('[data-xprev]').onclick = () => { const w = window.open(); if (w) w.document.write(`<title>রসিদ</title><body style="margin:0;background:#111;display:grid;place-items:center"><img src="${shotData}" style="max-width:100%">`); };
      }
      fill(f, m, r);
      const ids = f.querySelector('.xids');
      if (r.ids && r.ids.length) { ids.innerHTML = `<small>স্ক্রিনশটে পাওয়া নম্বর — ঠিকটায় চাপুন:</small>${r.ids.map((x) => `<button type="button" data-id="${esc(x)}" class="${x === f.ref.value ? 'on' : ''}">${esc(x)}</button>`).join('')}`; ids.classList.remove('hide'); } else ids.classList.add('hide');
      small.textContent = r.failed ? `⚠ ${r.reason}` : `${r.via} দিয়ে পূরণ হলো — একবার মিলিয়ে নিন${r.isPayment === false ? ' (পেমেন্টের স্ক্রিনশট মনে হচ্ছে না)' : ''}`;
      scanBox.classList.toggle('warn', !!r.failed);
      if (r.failed) f.amount.focus();
      sync();
    } finally { scanBox.classList.remove('busy'); scanIn.value = ''; }
  };
  scanIn.addEventListener('change', () => scanFile(scanIn.files[0]));
  // Computer: paste a screenshot (Ctrl+V) or drop it on the box
  const onPaste = (e) => { if (!f.isConnected) return document.removeEventListener('paste', onPaste); const img = imagesFrom(e.clipboardData)[0]; if (img) { e.preventDefault(); scanFile(img); } };
  document.addEventListener('paste', onPaste);
  scanBox.addEventListener('dragover', (e) => { e.preventDefault(); scanBox.classList.add('over'); });
  scanBox.addEventListener('dragleave', () => scanBox.classList.remove('over'));
  scanBox.addEventListener('drop', (e) => { e.preventDefault(); scanBox.classList.remove('over'); scanFile(imagesFrom(e.dataTransfer)[0]); });
  // Build the request body (uploads the receipt first)
  return async () => {
    const d = formData(f);
    if (!d.categoryId) throw new Error('ক্যাটাগরি বাছাই করুন');
    if (!(Number(d.amount) > 0)) throw new Error('টাকার পরিমাণ দিন');
    if (!d.method) throw new Error('পেমেন্ট মেথড বাছাই করুন');
    if (kind() === 'refund') {
      const c = m.clients.find((x) => x.name.toLowerCase() === String(d.clientName || '').toLowerCase());
      d.clientId = c ? c._id : '';
      if (!d.clientId && !d.saleRef) throw new Error('তালিকা থেকে ক্লায়েন্ট বাছাই করুন বা সেল নম্বর দিন');
    }
    delete d.clientName; delete d.file;
    if (f.file.files[0]) { const dataUrl = await prepFile(f.file.files[0]); d.receiptId = (await post('/api/expense/receipt', { dataUrl })).receiptId; } else if (shotData) d.receiptId = (await post('/api/expense/receipt', { dataUrl: shotData })).receiptId;
    return d;
  };
}
// Put scanned values into the form (only what was found)
function fill(f, m, r) {
  if (r.date && r.date <= m.today) f.date.value = r.date;
  if (r.amount) f.amount.value = r.amount;
  if (r.trxId) f.ref.value = r.trxId;
  if (r.method) { const opt = [...f.method.options].find((o) => o.value.toLowerCase() === String(r.method).toLowerCase()); if (opt) f.method.value = opt.value; }
  if (r.vendorId) {
    const vc = [...f.categoryId.options].find((o) => o.dataset.kind === 'vendor');
    if (vc) { f.categoryId.value = vc.value; f.vendorId.value = r.vendorId; }
  } else if (r.payee) f.payee.value = r.payee;
  if (r.note && !f.note.value) f.note.value = r.note;
  if (f.usd && r.usd) f.usd.value = r.usd; else if (f.__autoUsd) f.__autoUsd();
}
function openForm(m, e, done) {
  modal({
    title: e ? `খরচ এডিট — ${esc(e.no)}` : 'নতুন খরচ', body: formHtml(m, e || {}) + (e && m.admin && e.submittedBy !== S.user._id ? '<label class="field">কেন বদলালেন <span class="hint">অডিটে থাকবে</span><input id="xReason"></label>' : ''),
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>${e ? 'সেভ' : 'জমা দিন'}</button>`,
    onMount: (root, close) => {
      const build = wireForm(root, m);
      root.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        try {
          const body = await build(); const r = root.querySelector('#xReason'); if (r) body.reason = r.value;
          if (e) await put('/api/expenses/' + e._id, body); else await post('/api/expenses', body);
          toast(e ? 'সেভ হয়েছে' : (m.admin ? 'খরচ যোগ হয়েছে ✓' : 'জমা হয়েছে — রিভিউর অপেক্ষায়'), 'ok'); close(); done && done();
        } catch (err) { errToast(err); }
      });
    },
  });
}

// ---------- employee view: vendor payments (dollar buying) only ----------
async function employeeView(el, m) {
  const t = m.today;
  const [mine, all] = await Promise.all([get('/api/expenses/mine'), get('/api/expenses' + qs({ kind: 'vendor', from: addDays(t, -59), to: t }))]);
  const mineIds = new Set(mine.map((x) => x._id));
  const html = `<div class="page-head"><div><h1>খরচ ও ভ্যান্ডর পেমেন্ট</h1><p>ডলার কেনা, ভ্যান্ডর বা অফিসের যেকোনো খরচ এখানে দিন — ভ্যান্ডর পেমেন্ট সবাই দেখে, অন্য খরচ শুধু আপনি আর CEO</p></div><button class="btn" data-act="voice">${icon('mic')} ভয়েসে বলুন</button></div>
  <div class="xgrid">
    <div class="card"><div class="card-head"><h2>${icon('plus', 'ico')} ভ্যান্ডর পেমেন্ট যোগ করুন</h2></div>${formHtml(m)}
      <div class="row" style="margin-top:12px"><button class="btn primary" data-act="submit">${icon('check')} জমা দিন</button></div></div>
    <div class="card"><div class="card-head"><div><h2>সব ভ্যান্ডর পেমেন্ট</h2><div class="sub">শেষ ৬০ দিন · ${all.count}টা · অ্যাপ্রুভড <span class="num">${tk(all.approved)}</span></div></div></div>${mineList(all.rows, mineIds)}</div>
  </div>`;
  mount(el, html, {
    voice: () => voiceEntry(m),
    submit: (b) => withBusy(b, async () => { try { await post('/api/expenses', await el._build()); toast('জমা হয়েছে — রিভিউর অপেক্ষায়', 'ok'); refresh(); } catch (err) { errToast(err); } }),
    edit: (b) => openForm(m, mine.find((x) => x._id === b.dataset.id), refresh),
    remove: async (b) => { if (await confirmBox('খরচটা মুছে ফেলবেন?')) { try { await del('/api/expenses/' + b.dataset.id); toast('মুছে ফেলা হলো'); refresh(); } catch (err) { errToast(err); } } },
    receipt: (b) => window.open('/api/expenses/' + b.dataset.id + '/receipt', '_blank'),
  }, (root) => { el._build = wireForm(root.querySelector('.card'), m); });
}
const mineList = (list, mineIds) => (list.length ? `<div class="xlist">${list.map((e) => `
  <div class="xrow"><div class="xr-main"><b>${esc(e.vendorName || e.payee || e.categoryName)}</b><small>${dateFmt(e.date)}${e.usd ? ` · $${e.usd}` : ''} · ${esc(e.method)}${e.ref ? ' · ' + esc(e.ref) : ''}${mineIds && !mineIds.has(e._id) ? ` · ${esc(e.submittedByName)}` : ''}</small>
    ${e.reviewNote && e.status !== 'approved' ? `<small class="xnote">↻ ${esc(e.reviewNote)}</small>` : ''}</div>
    <div class="xr-side"><b class="num">${tk(e.amount)}</b>${chip(e.status)}
      <span class="row nowrap">${e.hasReceipt ? `<button class="btn sm ghost icon" data-act="receipt" data-id="${e._id}" title="রসিদ">${icon('report')}</button>` : ''}
      ${['pending', 'correction'].includes(e.status) && (!mineIds || mineIds.has(e._id)) ? `<button class="btn sm ghost icon" data-act="edit" data-id="${e._id}" title="এডিট">${icon('edit')}</button><button class="btn sm ghost icon" data-act="remove" data-id="${e._id}" title="মুছুন">${icon('trash')}</button>` : ''}</span></div></div>`).join('')}</div>`
  : '<div class="empty">এখনো কোনো ভ্যান্ডর পেমেন্ট নেই</div>');

// ---------- admin view ----------
const TABS = [['overview', 'ওভারভিউ'], ['all', 'সব খরচ'], ['vendor', 'ভ্যান্ডর পেমেন্ট'], ['refund', 'ক্লায়েন্ট রিফান্ড'], ['salary', 'স্যালারি', true], ['categories', 'ক্যাটাগরি', true], ['reports', 'রিপোর্ট']];
export async function expensePage(el, { query }) {
  META = await get('/api/expense/meta');
  if (!META.admin) return employeeView(el, META);
  const ACC = ['overview', 'vendor', 'reports']; // accounts: vendor payments only
  const okTab = ([k, , c]) => (isCeo() ? true : !c && ACC.includes(k));
  const tab = TABS.some((x) => x[0] === query.tab && okTab(x)) ? query.tab : 'overview';
  const head = `<div class="page-head"><div><h1>খরচ</h1><p>সেলসের হিসাব থেকে আলাদা · ${isCeo() ? 'স্যালারি, অফিস খরচ সব শুধু আপনি দেখেন — বাকিরা শুধু ভ্যান্ডর পেমেন্ট' : 'আপনি শুধু ভ্যান্ডর পেমেন্ট দেখেন ও দেন'}</p></div>
    <div class="row"><button class="btn" data-act="voice">${icon('mic')} ভয়েসে বলুন</button><button class="btn" data-act="bulk">${icon('spark')} স্ক্রিনশট থেকে (একসাথে)</button>${isCeo() ? `<button class="btn" data-act="import">${icon('download')} এক্সেল ইমপোর্ট</button>` : `<button class="btn" data-act="vimport">${icon('download')} ফাইল থেকে ভ্যান্ডর পেমেন্ট</button>`}<button class="btn primary" data-act="add">${icon('plus')} নতুন খরচ</button></div></div>
    <div class="xtabs">${TABS.filter(okTab).map(([k, l]) => `<a href="#/expense?tab=${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>`;
  const common = { voice: () => voiceEntry(META), add: () => openForm(META, null, refresh), bulk: () => bulkScan(META), import: () => importExcel(META), vimport: () => vendorImport(META) };
  if (tab === 'overview') return overview(el, head, common);
  if (tab === 'salary') return salary(el, head, common, query);
  if (tab === 'categories') return categories(el, head, common);
  if (tab === 'reports') return reports(el, head, common, query);
  return listTab(el, head, common, query, tab === 'all' ? '' : tab);
}

function bars(rows, max) {
  if (!rows.length) return '<div class="empty small">এখনো কিছু নেই</div>';
  const top = max || Math.max(...rows.map((r) => r.amount), 1);
  return `<div class="xbars">${rows.slice(0, 8).map((r) => `<div class="xbar"><span>${esc(r.name)}</span><b class="num">${tk(r.amount)}</b><i style="width:${Math.max(2, (r.amount / top) * 100)}%"></i></div>`).join('')}</div>`;
}
function trendSvg(daily) {
  const W = 600; const H = 120; const n = daily.length; const max = Math.max(...daily.map((d) => d.amount), 1);
  const bw = W / Math.max(1, n);
  return `<svg class="xtrend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${daily.map((d, i) => { const h = (d.amount / max) * H; const w = Math.min(bw * 0.64, 26); return `<rect x="${(i * bw + (bw - w) / 2).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(d.amount ? 2 : 0, h).toFixed(1)}" rx="2"><title>${d.date}: ${tk(d.amount)}</title></rect>`; }).join('')}
</svg><div class="xtrend-x"><span>${dateFmt(daily[0] && daily[0].date)}</span><span>${dateFmt(daily[n - 1] && daily[n - 1].date)}</span></div>`;
}
async function overview(el, head, common) {
  const t = META.today;
  const q = { from: sessionStorage.getItem('xFrom') || `${t.slice(0, 7)}-01`, to: sessionStorage.getItem('xTo') || t };
  const s = await get('/api/expense/summary' + qs(q));
  const card = (l, v, extra = '', ic = 'calendar', hot = false) => `<div class="card kpi xk ${hot ? 'hot' : ''}"><div class="label"><span class="xk-i">${icon(ic)}</span>${l}</div><div class="value num">${tk(v)}</div>${extra}</div>`;
  const html = `${head}
  ${s.pending.count ? `<a class="xpending" href="#/expense?tab=all&status=pending">${icon('inbox', 'ico')} <b>${s.pending.count}টা খরচ রিভিউ বাকি</b> · ${tk(s.pending.amount)} <span>দেখুন →</span></a>` : ''}
  <div class="grid g3 xcards">
    ${card('এই মাস', s.cards.month, `<small class="xk-s">গত মাস ${tk(s.cards.lastMonth)}</small>`, 'wallet', true)}${card('আজ', s.cards.today, '', 'clock')}${card('গতকাল', s.cards.yesterday, '', 'calendar')}
    ${card('শেষ ৭ দিন', s.cards.last7, '', 'sales')}${card('গত মাস', s.cards.lastMonth, '', 'report')}
    ${card('নিজে বাছাই', s.cards.range, `<div class="xrange"><input type="date" id="xF" value="${s.from}"><span>→</span><input type="date" id="xT" value="${s.to}"></div>`, 'funnel')}
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card span2"><div class="card-head"><div><h2>দিনভিত্তিক খরচ</h2><div class="sub">${dateFmt(s.from)} – ${dateFmt(s.to)} · শুধু অ্যাপ্রুভড</div></div></div>${trendSvg(s.daily)}</div>
    <div class="card"><div class="card-head"><h2>ক্যাটাগরি অনুযায়ী</h2></div>${bars(s.byCategory)}</div>
    <div class="card"><div class="card-head"><h2>ভ্যান্ডর অনুযায়ী</h2></div>${bars(s.byVendor)}</div>
    <div class="card"><div class="card-head"><h2>পেমেন্ট মেথড</h2></div>${bars(s.byMethod)}</div>
    <div class="card"><div class="card-head"><h2>কে জমা দিয়েছে</h2></div>${bars(s.byEmployee)}</div>
  </div>`;
  mount(el, html, common, (root) => {
    const go = () => { sessionStorage.setItem('xFrom', root.querySelector('#xF').value); sessionStorage.setItem('xTo', root.querySelector('#xT').value); refresh(); };
    root.querySelector('#xF').onchange = go; root.querySelector('#xT').onchange = go;
  });
}

async function listTab(el, head, common, query, kind) {
  const t = META.today;
  const f = { from: query.from || addDays(t, -29), to: query.to || t, category: query.category || '', vendor: query.vendor || '', by: query.by || '', method: query.method || '', status: query.status || '', q: query.q || '', kind };
  const [d, s] = await Promise.all([get('/api/expenses' + qs(f)), kind === 'vendor' ? get('/api/expense/summary' + qs({ from: f.from, to: f.to })) : null]);
  const cats = await get('/api/expense/categories').catch(() => META.categories);
  const tab = kind || 'all';
  const sel = (name, opts, cur, all) => `<select name="${name}"><option value="">${all}</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const html = `${head}
  ${s ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><div><h2>ভ্যান্ডর অনুযায়ী মোট</h2><div class="sub">এই সময়ের অ্যাপ্রুভড পেমেন্ট</div></div><button class="btn sm primary" data-act="vimport">${icon('download')} CSV / Excel / PDF থেকে ইমপোর্ট</button></div>${bars(s.byVendor)}</div>` : ''}
  ${isCeo() ? `<div class="xbulk" id="xBulk" hidden><b id="xBulkN">0টা বাছাই</b><button type="button" class="btn sm" data-act="selAll">এই পেজের সব</button><button type="button" class="btn sm ghost" data-act="selNone">বাছাই বাতিল</button><span class="grow"></span><button type="button" class="btn sm danger" data-act="bulkDel">${icon('trash')} মুছে ফেলুন</button></div>` : ''}
  <form class="card xfilters" id="xf">
    <input type="date" name="from" value="${f.from}"><input type="date" name="to" value="${f.to}">
    ${kind ? '' : sel('category', cats.map((c) => [c._id, c.name]), f.category, 'সব ক্যাটাগরি')}
    ${kind === 'refund' ? '' : sel('vendor', META.vendors.map((v) => [v._id, v.name]), f.vendor, 'সব ভ্যান্ডর')}
    ${sel('by', d.submitters.map((x) => [x.id, x.name]), f.by, 'সবাই')}
    ${sel('method', META.methods.map((x) => [x, x]), f.method, 'সব মেথড')}
    ${sel('status', Object.entries(ST).map(([k, [l]]) => [k, l]).concat([['all', 'সব (Void সহ)']]), f.status, 'Void ছাড়া সব')}
    <input name="q" value="${esc(f.q)}" placeholder="খুঁজুন: নাম, TrxID, নম্বর…">
    <button class="btn sm primary">ফিল্টার</button>
    <a class="btn sm" href="/api/expenses/export.csv${qs(f)}">${icon('download')} Excel (CSV)</a>
  </form>
  <div class="xsum"><span>${d.count}টা</span><span>অ্যাপ্রুভড <b class="num">${tk(d.approved)}</b></span><span>রিভিউ বাকি <b class="num">${tk(d.pending)}</b></span></div>
  <div class="card"><div class="table-wrap"><table class="t cards"><thead><tr>${isCeo() ? '<th class="xck"><input type="checkbox" id="xAll" title="সব বাছাই"></th>' : ''}<th>তারিখ</th><th>ক্যাটাগরি</th><th>কাকে</th><th>মেথড / রেফ</th><th>জমা দিয়েছেন</th><th class="num">টাকা</th><th>স্ট্যাটাস</th><th></th></tr></thead><tbody>
    ${d.rows.length ? d.rows.map((e) => `<tr data-act="open" data-id="${e._id}" class="xclick">
      ${isCeo() ? `<td class="xck"><input type="checkbox" class="xsel" value="${e._id}" aria-label="বাছাই"></td>` : ''}<td data-l="তারিখ">${dateFmt(e.date)}<div class="small faint">${esc(e.no)}</div></td>
      <td data-l="ক্যাটাগরি">${esc(e.categoryName)}${e.ceoOnly ? ` ${icon('lock')}` : ''}</td>
      <td data-l="কাকে">${esc(e.vendorName || e.clientName || e.payee || '—')}${e.serviceName ? `<div class="small faint">${esc(e.serviceName)}</div>` : ''}${e.saleRef ? `<div class="small faint">${esc(e.saleRef)}</div>` : ''}</td>
      <td data-l="মেথড">${esc(e.method)}<div class="small faint">${esc(e.ref || '')}</div></td>
      <td data-l="জমা">${esc(e.submittedByName)}</td>
      <td data-l="টাকা" class="num"><b>${tk(e.amount)}</b>${e.dupOf ? `<div class="small" style="color:var(--warn)" title="একই দিনে একই অংক ও প্রাপক: ${esc(e.dupOf)}">⚠ ডুপ্লিকেট?</div>` : ''}</td>
      <td data-l="স্ট্যাটাস">${chip(e.status)}${e.paymentStatus === 'unpaid' ? ' <span class="chip">দেওয়া বাকি</span>' : ''}</td>
      <td>${e.status === 'pending' ? `<span class="row nowrap"><button class="btn sm primary" data-act="approve" data-id="${e._id}">${icon('check')}</button><button class="btn sm" data-act="correct" data-id="${e._id}" title="ঠিক করতে বলুন">${icon('edit')}</button><button class="btn sm" data-act="reject" data-id="${e._id}" title="বাতিল">${icon('x')}</button></span>` : ''}</td></tr>`).join('')
    : `<tr><td colspan="${isCeo() ? 9 : 8}"><div class="empty">কোনো খরচ নেই</div></td></tr>`}
  </tbody></table></div></div>`;
  const byId = (id) => d.rows.find((x) => x._id === id);
  const review = async (id, action) => {
    let note = '';
    if (action !== 'approve') { note = await askText(action === 'reject' ? 'বাতিলের কারণ' : 'কী ঠিক করতে হবে', 'কর্মী এই লেখাটা দেখবে'); if (!note) return; }
    try { await post(`/api/expenses/${id}/review`, { action, note }); toast('আপডেট হয়েছে', 'ok'); refresh(); } catch (err) { errToast(err); }
  };
  mount(el, html, {
    ...common,
    approve: (b) => review(b.dataset.id, 'approve'), reject: (b) => review(b.dataset.id, 'reject'), correct: (b) => review(b.dataset.id, 'correction'),
    open: (b, ev) => { if (ev && ev.target.closest('button, input, .xck')) return; detail(byId(b.dataset.id), review); },
    selAll: (b) => { const r = b.closest('#view') || document; r.querySelectorAll('.xsel').forEach((c) => { c.checked = true; }); syncBulk(r); },
    selNone: (b) => { const r = b.closest('#view') || document; r.querySelectorAll('.xsel, #xAll').forEach((c) => { c.checked = false; }); syncBulk(r); },
    bulkDel: async (b) => {
      const r = b.closest('#view') || document; const ids = [...r.querySelectorAll('.xsel:checked')].map((c) => c.value); if (!ids.length) return;
      const amt = ids.reduce((a, id) => a + ((byId(id) || {}).amount || 0), 0);
      if (!(await confirmBox(`${ids.length}টা খরচ (মোট ${tk(amt)}) একেবারে মুছে ফেলবেন? এটা আর ফেরানো যাবে না। স্যালারির খরচ হলে সেই মাসের স্যালারি রেকর্ড থেকেও বাদ যাবে।`))) return;
      withBusy(b, async () => { try { const x = await post('/api/expenses/bulk-delete', { ids }); toast(`${x.deleted}টা মুছে ফেলা হলো${x.voided ? `, ${x.voided}টা রিফান্ড Void` : ''}`, 'ok'); refresh(); } catch (err) { errToast(err); } });
    },
  }, (root) => {
    const all = root.querySelector('#xAll');
    if (all) all.onchange = () => { root.querySelectorAll('.xsel').forEach((c) => { c.checked = all.checked; }); syncBulk(root); };
    // the row opens on click; keep checkbox clicks to themselves so they tick normally
    root.querySelectorAll('.xck').forEach((td) => td.addEventListener('click', (ev) => ev.stopPropagation()));
    root.querySelectorAll('.xsel').forEach((c) => { c.onchange = () => syncBulk(root); });
    root.querySelector('#xf').onsubmit = (ev) => { ev.preventDefault(); const v = formData(ev.target); location.hash = `#/expense${qs({ tab, ...v })}`; };
  });
}
function syncBulk(root) {
  const bar = root.querySelector('#xBulk'); if (!bar) return;
  const n = root.querySelectorAll('.xsel:checked').length;
  bar.hidden = !n; root.querySelector('#xBulkN').textContent = `${n}টা বাছাই`;
  root.querySelectorAll('.xsel').forEach((c) => c.closest('tr').classList.toggle('xpicked', c.checked));
}
function detail(e, review) {
  const row = (l, v) => (v ? `<div class="xd"><span>${l}</span><b>${v}</b></div>` : '');
  modal({
    title: `${esc(e.no)} · ${esc(e.categoryName)}`,
    body: `<div class="xdetail">
      ${row('টাকা', `<span class="num">${tk(e.amount)}</span>`)}${row('তারিখ', dateFmt(e.date))}${row('স্ট্যাটাস', chip(e.status) + (e.paymentStatus === 'unpaid' ? ' <span class="chip">দেওয়া বাকি</span>' : ''))}
      ${row('ভ্যান্ডর', esc(e.vendorName))}${row('সার্ভিস', esc(e.serviceName))}${row('ক্লায়েন্ট', esc(e.clientName))}${row('সেল রেফ', esc(e.saleRef))}${row('কাকে', esc(e.payee))}
      ${row('মেথড', esc(e.method))}${row('রেফারেন্স', esc(e.ref))}${row('নোট', esc(e.note))}
      ${row('জমা দিয়েছেন', esc(e.submittedByName) + (e.member ? ` (${esc(e.member)})` : ''))}${row('অ্যাপ্রুভ', e.approvedBy ? `${esc(e.approvedBy)} · ${dateFmt(e.approvedAt)}` : '')}${row('রিভিউ নোট', esc(e.reviewNote))}
      ${e.dupOf ? `<div class="xwarn">⚠ একই দিনে একই অংক ও প্রাপকের আরেকটা খরচ আছে: ${esc(e.dupOf)}</div>` : ''}
      ${e.hasReceipt ? `<a class="btn sm" target="_blank" href="/api/expenses/${e._id}/receipt">${icon('report')} রসিদ দেখুন</a>` : ''}
      <details class="xaudit"><summary>অডিট ট্রেইল (${(e.audit || []).length})</summary>${(e.audit || []).map((a) => `<div><b>${esc(a.by)}</b> · ${esc(a.action)} · ${dateFmt(a.at)}${a.note ? ` — ${esc(a.note)}` : ''}${a.changes ? `<div class="small faint">${Object.entries(a.changes).map(([k, [x, y]]) => `${esc(k)}: ${esc(x)} → ${esc(y)}`).join(' · ')}</div>` : ''}</div>`).join('')}</details>
    </div>`,
    foot: `${e.status !== 'void' ? `<button class="btn danger" data-v>Void</button>` : ''}<span class="grow"></span>
      ${e.status !== 'void' && (!e.salaryRecordId || isCeo()) ? `<button class="btn" data-e>${icon('edit')} ঠিক করুন</button>` : ''}
      ${e.status === 'pending' || e.status === 'correction' ? `<button class="btn" data-c>ঠিক করতে বলুন</button><button class="btn primary" data-a>${icon('check')} অ্যাপ্রুভ</button>` : ''}`,
    onMount: (root, close) => {
      const on = (sel, fn) => { const b = root.querySelector(sel); if (b) b.onclick = fn; };
      on('[data-a]', () => { close(); review(e._id, 'approve'); });
      on('[data-c]', () => { close(); review(e._id, 'correction'); });
      on('[data-e]', () => { close(); openForm({ ...META, categories: META.categories.concat(META.categories.some((c) => c._id === e.categoryId) ? [] : [{ _id: e.categoryId, name: e.categoryName, kind: e.kind, visibility: 'ceo' }]) }, e, refresh); });
      on('[data-v]', async () => {
        const why = await askText('কেন Void করছেন?', 'অডিটে থাকবে'); if (!why) return;
        try { await del(`/api/expenses/${e._id}?reason=${encodeURIComponent(why)}`); toast('Void করা হলো'); close(); refresh(); } catch (err) { errToast(err); }
      });
    },
  });
}

// ---------- salary (CEO only) ----------
async function salary(el, head, common, query) {
  const key = sessionStorage.getItem('mst.salaryKey'); const until = Number(sessionStorage.getItem('mst.salaryUntil'));
  if (!key || !(until > Date.now())) return salaryLock(el, head, common);
  const month = /^\d{4}-\d{2}$/.test(query.month || '') ? query.month : S.month || META.today.slice(0, 7);
  let d;
  try { d = await get('/api/salary' + qs({ month })); } catch (err) { if (err.status === 423) { sessionStorage.removeItem('mst.salaryKey'); return salaryLock(el, head, common); } throw err; }
  const html = `${head}
  <div class="card" style="margin-bottom:16px"><div class="card-head"><div><h2>${icon('shield', 'ico')} স্যালারি — ${monthName(month)}</h2><div class="sub">শুধু CEO দেখেন · Paid করলে খরচে নিজে থেকে যোগ হয় (একবারই)</div></div>
    <div class="row nowrap"><input type="month" id="sMonth" value="${month}"><button class="btn sm primary" data-act="fromExp">${icon('download')} খরচ থেকে স্যালারি আনুন</button><button class="btn sm" data-act="gen">${icon('plus')} এই মাসের রেকর্ড বানান</button><button class="btn sm" data-act="lock" title="এখনই লক করুন">🔒 লক</button></div></div>
    <div class="xsum"><span>মোট দেয় <b class="num">${tk(d.total)}</b></span><span>দেওয়া হয়েছে <b class="num">${tk(d.paid)}</b></span><span>বাকি <b class="num">${tk(d.total - d.paid)}</b></span></div></div>
  <div class="card"><div class="table-wrap"><table class="t cards xsal"><thead><tr><th>কর্মী</th><th class="num">বেসিক (স্থায়ী)</th><th class="num">এই মাসের বেসিক</th><th class="num">বোনাস</th><th class="num">কমিশন</th><th class="num">কর্তন</th><th class="num">দেয়</th><th>স্ট্যাটাস</th><th></th></tr></thead><tbody>
    ${d.rows.map((r) => { const x = r.record; const paid = x && x.status === 'paid'; return `<tr data-m="${r.memberId}">
      <td data-l="কর্মী"><b>${esc(r.name)}</b><div class="small faint">${esc(r.team)}</div></td>
      <td data-l="বেসিক"><span class="row nowrap"><input type="number" min="0" name="cfg" value="${r.basic || ''}" placeholder="0"><button class="btn sm ghost icon" data-act="saveCfg" title="স্থায়ী বেতন সেভ">${icon('check')}</button></span></td>
      <td data-l="এই মাসের বেসিক"><input type="number" min="0" name="basic" value="${x ? x.basic : r.basic || ''}" ${paid ? 'disabled' : ''}></td>
      <td data-l="বোনাস"><input type="number" min="0" name="bonus" value="${x ? x.bonus || '' : ''}" ${paid ? 'disabled' : ''}></td>
      <td data-l="কমিশন"><input type="number" min="0" name="commission" value="${x ? x.commission || '' : ''}" ${paid ? 'disabled' : ''}></td>
      <td data-l="কর্তন"><input type="number" min="0" name="deduction" value="${x ? x.deduction || '' : ''}" ${paid ? 'disabled' : ''}></td>
      <td data-l="দেয়" class="num"><b data-pay>${tk(x ? x.payable : r.basic)}</b></td>
      <td data-l="স্ট্যাটাস">${paid ? `<span class="chip good">Paid · ${dateFmt(x.paidDate)}</span>` : x ? '<span class="chip warn">বাকি</span>' : '<span class="chip">রেকর্ড নেই</span>'}</td>
      <td>${paid ? '' : `<span class="row nowrap"><button class="btn sm" data-act="saveRec">সেভ</button>${x ? `<button class="btn sm primary" data-act="pay" data-id="${x._id}">Paid</button>` : ''}</span>`}</td></tr>`; }).join('') || '<tr><td colspan="9"><div class="empty">কোনো কর্মী নেই — টিম পেজ থেকে মেম্বার যোগ করুন</div></td></tr>'}
  </tbody></table></div></div>`;
  const val = (tr, n) => tr.querySelector(`[name=${n}]`).value;
  mount(el, html, {
    ...common,
    lock: () => { sessionStorage.removeItem('mst.salaryKey'); sessionStorage.removeItem('mst.salaryUntil'); refresh(); },
    fromExp: () => salaryFromExpenses(month),
    gen: (b) => withBusy(b, async () => { try { const r = await post('/api/salary/generate', { month }); toast(`${r.created}টা রেকর্ড তৈরি হলো`, 'ok'); refresh(); } catch (err) { errToast(err); } }),
    saveCfg: async (b) => { const tr = b.closest('tr'); try { await put('/api/salary/config/' + tr.dataset.m, { basic: val(tr, 'cfg') }); toast('স্থায়ী বেতন সেভ হলো — আগের মাসের রেকর্ড বদলায়নি', 'ok'); } catch (err) { errToast(err); } },
    saveRec: async (b) => { const tr = b.closest('tr'); try { await post('/api/salary/records', { memberId: tr.dataset.m, month, basic: val(tr, 'basic'), bonus: val(tr, 'bonus'), commission: val(tr, 'commission'), deduction: val(tr, 'deduction') }); toast('সেভ হয়েছে', 'ok'); refresh(); } catch (err) { errToast(err); } },
    pay: (b) => modal({
      title: 'বেতন দেওয়া হলো', body: `<form id="pf" class="stack"><label class="field">তারিখ<input type="date" name="date" value="${META.today}" max="${META.today}"></label>
        <label class="field">মেথড<select name="method">${META.methods.map((x) => `<option ${x === 'Bank Transfer' ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
        <label class="field">রেফারেন্স <span class="hint">ঐচ্ছিক</span><input name="ref"></label>
        <label class="field">প্রমাণ <span class="hint">ঐচ্ছিক</span><input type="file" name="file" accept="image/*,application/pdf"></label></form>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>Paid করুন</button>',
      onMount: (root, close) => { root.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        try {
          const f = root.querySelector('#pf'); const body = formData(f); delete body.file;
          if (f.file.files[0]) body.receiptId = (await post('/api/expense/receipt', { dataUrl: await prepFile(f.file.files[0]) })).receiptId;
          await post(`/api/salary/records/${b.dataset.id}/pay`, body); toast('Paid ✓ — খরচে যোগ হয়েছে', 'ok'); close(); refresh();
        } catch (err) { errToast(err); }
      }); },
    }),
  }, (root) => {
    root.querySelector('#sMonth').onchange = (e) => { location.hash = `#/expense?tab=salary&month=${e.target.value}`; };
    root.querySelectorAll('tr[data-m]').forEach((tr) => tr.addEventListener('input', () => {
      const n = (k) => Number((tr.querySelector(`[name=${k}]`) || {}).value) || 0;
      tr.querySelector('[data-pay]').textContent = tk(n('basic') + n('bonus') + n('commission') - n('deduction'));
    }));
  });
}

function salaryLock(el, head, common) {
  mount(el, `${head}<div class="card xlock"><div class="xlock-ico">${icon('lock')}</div><h2>স্যালারি লক করা</h2><p>খুলতে আপনার সফটওয়্যার লগইনের পাসওয়ার্ড দিন। ৩০ মিনিট পর বা ট্যাব বন্ধ করলে আবার লক হয়ে যাবে।</p>
    <form id="lk" class="row" style="justify-content:center"><input type="password" name="password" autocomplete="current-password" placeholder="পাসওয়ার্ড" required style="max-width:240px"><button class="btn primary">খুলুন</button></form></div>`, common, (root) => {
    root.querySelector('#lk').onsubmit = (e) => { e.preventDefault(); const b = e.target.querySelector('button'); withBusy(b, async () => {
      try { const r = await post('/api/salary/unlock', { password: e.target.password.value }); sessionStorage.setItem('mst.salaryKey', r.key); sessionStorage.setItem('mst.salaryUntil', String(r.until)); refresh(); } catch (err) { errToast(err); e.target.password.value = ''; }
    }); };
  });
}

// ---------- categories (CEO) ----------
async function categories(el, head, common) {
  const list = await get('/api/expense/categories');
  const KIND = { vendor: 'ভ্যান্ডর', refund: 'রিফান্ড', salary: 'স্যালারি', general: 'সাধারণ' };
  const html = `${head}
  <div class="card"><div class="card-head"><div><h2>খরচের ক্যাটাগরি</h2><div class="sub">"শুধু CEO" ক্যাটাগরি কর্মীরা দেখতেও পায় না</div></div></div>
  <div class="table-wrap"><table class="t cards"><thead><tr><th>নাম</th><th>ধরন</th><th>কে দেখবে</th><th>সক্রিয়</th><th></th></tr></thead><tbody>
    ${list.map((c) => `<tr data-id="${c._id}"><td data-l="নাম"><input name="name" value="${esc(c.name)}"></td><td data-l="ধরন">${KIND[c.kind] || c.kind}</td>
      <td data-l="কে দেখবে"><select name="visibility" ${c.kind === 'salary' ? 'disabled' : ''}><option value="all" ${c.visibility !== 'ceo' ? 'selected' : ''}>সবাই (কর্মীরা দিতে পারবে)</option><option value="ceo" ${c.visibility === 'ceo' ? 'selected' : ''}>শুধু CEO 🔒</option></select></td>
      <td data-l="সক্রিয়"><input type="checkbox" name="active" ${c.active !== false ? 'checked' : ''}></td><td><button class="btn sm" data-act="save">সেভ</button></td></tr>`).join('')}
    <tr><td data-l="নতুন"><input id="nName" placeholder="নতুন ক্যাটাগরির নাম"></td><td><select id="nKind"><option value="general">সাধারণ</option><option value="vendor">ভ্যান্ডর</option><option value="refund">রিফান্ড</option></select></td>
      <td><select id="nVis"><option value="all">সবাই</option><option value="ceo">শুধু CEO</option></select></td><td></td><td><button class="btn sm primary" data-act="new">${icon('plus')} যোগ</button></td></tr>
  </tbody></table></div></div>
  <div class="card" style="margin-top:16px"><div class="card-head"><div><h2>ব্যাংক ও পেমেন্ট মেথড</h2><div class="sub">সেলসে যেগুলো আছে সেগুলো নিজে থেকে আসে · এখানে খরচের জন্য বাড়তি ব্যাংক/ওয়ালেট যোগ বা বাদ দিন</div></div></div>
    <div class="xchips">${META.methods.map((x) => `<span class="chip">${esc(x)}${(META.customMethods || []).includes(x) ? ` <button type="button" class="xchip-x" data-act="rmMethod" data-v="${esc(x)}" title="বাদ দিন">×</button>` : ''}</span>`).join('')}</div>
    <div class="row" style="margin-top:12px"><input id="nMethod" placeholder="যেমন Islami Bank, EBL, Upay" style="max-width:280px"><button class="btn sm primary" data-act="addMethod">${icon('plus')} যোগ</button></div></div>`;
  const saveMethods = async (list) => { try { const r = await put('/api/expense/methods', { methods: list }); META.methods = r.methods; META.customMethods = r.custom; toast('সেভ হয়েছে', 'ok'); refresh(); } catch (err) { errToast(err); } };
  mount(el, html, {
    ...common,
    addMethod: () => { const v = el.querySelector('#nMethod').value.trim(); if (v) saveMethods([...(META.customMethods || []), v]); },
    rmMethod: (b) => saveMethods((META.customMethods || []).filter((x) => x !== b.dataset.v)),
    save: async (b) => { const tr = b.closest('tr'); const v = (n) => tr.querySelector(`[name=${n}]`); try { await put('/api/expense/categories/' + tr.dataset.id, { name: v('name').value, visibility: v('visibility').value, active: v('active').checked }); toast('সেভ হয়েছে', 'ok'); } catch (err) { errToast(err); } },
    new: async () => { try { await post('/api/expense/categories', { name: el.querySelector('#nName').value, kind: el.querySelector('#nKind').value, visibility: el.querySelector('#nVis').value }); toast('যোগ হয়েছে', 'ok'); refresh(); } catch (err) { errToast(err); } },
  });
}

// ---------- reports ----------
const REPORTS = [['daily', 'দৈনিক'], ['weekly', 'সাপ্তাহিক'], ['monthly', 'মাসিক'], ['vendor', 'ভ্যান্ডর অনুযায়ী'], ['category', 'ক্যাটাগরি অনুযায়ী'], ['employee', 'কে জমা দিয়েছে'], ['salary', 'স্যালারি', true], ['list', 'পুরো তালিকা']];
async function reports(el, head, common, query) {
  const t = META.today;
  const type = REPORTS.some(([k, , c]) => k === query.type && (!c || isCeo())) ? query.type : 'monthly';
  const from = query.from || `${t.slice(0, 4)}-01-01`; const to = query.to || t;
  let rows = []; let cols = []; let total = 0;
  if (type === 'salary') {
    const months = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7) && months.length < 24;) { months.push(m); const [y, mo] = m.split('-').map(Number); m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; }
    const all = await Promise.all(months.map((m) => get('/api/salary' + qs({ month: m }))));
    cols = ['মাস', 'কর্মী', 'বেসিক', 'বোনাস', 'কমিশন', 'কর্তন', 'দেয়', 'স্ট্যাটাস'];
    all.forEach((d) => d.rows.filter((r) => r.record).forEach((r) => { const x = r.record; rows.push([monthName(d.month), r.name, tk(x.basic), tk(x.bonus), tk(x.commission), tk(x.deduction), tk(x.payable), x.status === 'paid' ? 'Paid' : 'বাকি']); total += x.payable; }));
  } else {
    const d = await get('/api/expenses' + qs({ from, to, status: 'approved' }));
    const list = d.rows;
    total = list.reduce((a, e) => a + e.amount, 0);
    const weekOf = (ds) => { const x = new Date(ds + 'T00:00:00Z'); const k = (x.getUTCDay() + 1) % 7; x.setUTCDate(x.getUTCDate() - k); return x.toISOString().slice(0, 10); }; // week starts Saturday
    const keyFn = { daily: (e) => e.date, weekly: (e) => weekOf(e.date), monthly: (e) => e.date.slice(0, 7), vendor: (e) => e.vendorName || (e.kind === 'vendor' ? e.payee : ''), category: (e) => e.categoryName, employee: (e) => e.submittedByName }[type];
    if (type === 'list') { cols = ['তারিখ', 'নম্বর', 'ক্যাটাগরি', 'কাকে', 'মেথড', 'রেফ', 'টাকা']; rows = list.map((e) => [dateFmt(e.date), e.no, e.categoryName, e.vendorName || e.clientName || e.payee, e.method, e.ref, tk(e.amount)]); } else {
      const g = {}; list.forEach((e) => { const k = keyFn(e); if (!k) return; g[k] = g[k] || { n: 0, a: 0 }; g[k].n++; g[k].a += e.amount; });
      const label = { daily: (k) => dateFmt(k), weekly: (k) => `${dateFmt(k)} সপ্তাহ`, monthly: (k) => monthName(k) }[type] || ((k) => k);
      const order = ['daily', 'weekly', 'monthly'].includes(type) ? Object.keys(g).sort().reverse() : Object.keys(g).sort((a, b) => g[b].a - g[a].a);
      cols = [REPORTS.find((r) => r[0] === type)[1], 'কয়টা', 'টাকা', '%'];
      rows = order.map((k) => [label(k), g[k].n, tk(g[k].a), total ? `${((g[k].a / total) * 100).toFixed(1)}%` : '—']);
      if (type === 'vendor') total = Object.values(g).reduce((a, x) => a + x.a, 0);
    }
  }
  const title = `${REPORTS.find((r) => r[0] === type)[1]} খরচ রিপোর্ট · ${dateFmt(from)} – ${dateFmt(to)}`;
  const table = `<table class="t"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}"><div class="empty">এই সময়ে কিছু নেই</div></td></tr>`}</tbody>
    <tfoot><tr><th colspan="${cols.length - 1}">মোট</th><th>${tk(total)}</th></tr></tfoot></table>`;
  const html = `${head}
  <form class="card xfilters" id="rf"><select name="type">${REPORTS.filter(([, , c]) => !c || isCeo()).map(([k, l]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <input type="date" name="from" value="${from}"><input type="date" name="to" value="${to}"><button class="btn sm primary">দেখুন</button>
    <span class="grow"></span><button type="button" class="btn sm" data-act="pdf">${icon('print')} PDF</button>${type !== 'salary' ? `<a class="btn sm" href="/api/expenses/export.csv${qs({ from, to, status: 'approved' })}">${icon('download')} Excel (CSV)</a>` : `<button type="button" class="btn sm" data-act="csv">${icon('download')} Excel (CSV)</button>`}</form>
  <div class="card"><div class="card-head"><h2>${title}</h2></div><div class="table-wrap">${table}</div></div>`;
  mount(el, html, {
    ...common,
    pdf: () => {
      const w = window.open('', '_blank'); if (!w) return toast('পপআপ চালু করুন', 'err');
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>body{font-family:'Hind Siliguri',system-ui,sans-serif;padding:28px;color:#111}h1{font-size:18px;margin:0 0 4px}p{color:#666;margin:0 0 16px;font-size:12px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border-bottom:1px solid #e5e7eb;padding:7px 8px;text-align:left}thead th{background:#FFF4EC;color:#C2410C}tfoot th{border-top:2px solid #FF5C00}.empty{color:#999}</style></head><body><h1>MOAS BD · ${esc(title)}</h1><p>তৈরি: ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} · গোপনীয়</p>${table}<script>onload=()=>setTimeout(()=>print(),300)<\/script></body></html>`);
      w.document.close();
    },
    csv: () => {
      const esc2 = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
      const blob = new Blob(['﻿' + [cols, ...rows].map((r) => r.map(esc2).join(',')).join('\n')], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `salary-${from}-${to}.csv`; a.click();
    },
  }, (root) => { root.querySelector('#rf').onsubmit = (e) => { e.preventDefault(); location.hash = `#/expense${qs({ tab: 'reports', ...formData(e.target) })}`; }; });
}

// ---------- many screenshots at once: read all, keep one of each payment, review, submit ----------
function bulkScan(m) {
  let rows = []; let busy = false;
  const seenHash = new Map();
  const catOpts = (sel) => m.categories.map((c) => `<option value="${c._id}" data-kind="${c.kind}" ${c._id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const vendorCat = m.categories.find((c) => c.kind === 'vendor');
  const otherCat = m.categories.find((c) => c.name === 'Other Expense') || m.categories.find((c) => c.kind === 'general');
  const payeeKey = (r) => String(r.vendorId || r.payee || '').toLowerCase().replace(/[^a-z0-9ঀ-৿]/g, '');
  // Mark repeats: same picture, same TrxID, or same date + amount + payee → keep the first, set the rest aside.
  const dedupe = () => {
    rows.forEach((r) => { if (r.dupOf != null && !r.manual) { r.dupOf = null; } });
    rows.forEach((r, i) => {
      if (r.done || r.manual) return;
      const k1 = String(r.ref || '').toUpperCase().replace(/\s/g, '');
      const j = rows.findIndex((x, n) => n < i && x.dupOf == null && !x.skip && (
        (r.hash && x.hash === r.hash) || (k1 && k1.length >= 5 && String(x.ref || '').toUpperCase().replace(/\s/g, '') === k1)
        || (!k1 && r.amount && Number(x.amount) === Number(r.amount) && x.date === r.date && payeeKey(x) && payeeKey(x) === payeeKey(r))));
      r.dupOf = j >= 0 ? j : null;
    });
  };
  const keep = () => rows.filter((r) => !r.done && r.dupOf == null && !r.exists && !r.skip);
  const row = (r, i) => `<tr data-i="${i}">
      <td data-l="ছবি">${r.dataUrl ? `<img src="${r.dataUrl}" class="xthumb" data-big>` : '<span class="xthumb ph">?</span>'}</td>
      <td data-l="তারিখ"><input type="date" data-k="date" value="${esc(r.date || '')}" max="${m.today}"></td>
      <td data-l="টাকা"><input type="number" data-k="amount" value="${r.amount || ''}" step="0.01" placeholder="টাকা"></td>
      <td data-l="ক্যাটাগরি"><select data-k="categoryId">${catOpts(r.categoryId)}</select></td>
      <td data-l="কাকে">${(m.categories.find((c) => c._id === r.categoryId) || {}).kind === 'vendor'
        ? `<select data-k="vendorId"><option value="">—</option>${m.vendors.map((v) => `<option value="${v._id}" ${v._id === r.vendorId ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>`
        : `<input data-k="payee" value="${esc(r.payee || '')}">`}</td>
      <td data-l="মেথড"><select data-k="method"><option value="">—</option>${m.methods.map((x) => `<option ${x === r.method ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></td>
      <td data-l="TrxID"><input data-k="ref" value="${esc(r.ref || '')}" list="ids${i}">${r.ids && r.ids.length ? `<datalist id="ids${i}">${r.ids.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}</td>
      <td>${r.done ? '<span class="chip good">✓ জমা</span>' : r.err ? `<span class="chip bad" title="${esc(r.err)}">${esc(r.err.slice(0, 40))}</span>` : r.failed ? `<span class="chip warn" title="${esc(r.reason)}">হাতে লিখুন</span>` : `<span class="chip info">${esc(r.via)}</span>`}
        ${r.done ? '' : `<button type="button" class="btn sm ghost icon" data-skip title="বাদ দিন">${icon('x')}</button>`}</td></tr>`;
  const draw = (root) => {
    dedupe();
    const ok = keep(); const dups = rows.map((r, i) => [r, i]).filter(([r]) => !r.done && (r.dupOf != null || r.exists || r.skip));
    const done = rows.filter((r) => r.done).length;
    root.querySelector('#bqSum').innerHTML = rows.length ? `<span>${rows.length}টা ছবি</span><span>জমা হবে <b>${ok.length}টা</b> · <b>${tk(ok.reduce((a, r) => a + (Number(r.amount) || 0), 0))}</b></span>${dups.length ? `<span>বাদ <b>${dups.length}টা</b></span>` : ''}${done ? `<span>জমা হয়েছে <b>${done}টা</b></span>` : ''}${ok.some((r) => !(Number(r.amount) > 0)) ? '<span style="color:var(--warn)">⚠ কয়েকটায় টাকা লিখতে হবে</span>' : ''}` : '';
    const head = '<thead><tr><th>ছবি</th><th>তারিখ</th><th>টাকা</th><th>ক্যাটাগরি</th><th>কাকে / ভ্যান্ডর</th><th>মেথড</th><th>TrxID</th><th></th></tr></thead>';
    root.querySelector('#bq').innerHTML = (ok.length || done ? `<div class="table-wrap"><table class="t cards xbulk">${head}<tbody>${rows.map((r, i) => (r.done || (r.dupOf == null && !r.exists && !r.skip) ? row(r, i) : '')).join('')}</tbody></table></div>` : '')
      + (dups.length ? `<details class="xdups" open><summary>বাদ পড়েছে ${dups.length}টা — একই পেমেন্ট দুইবার বা আগেই খাতায় আছে</summary>
        ${dups.map(([r, i]) => `<div class="xdup" data-i="${i}">${r.dataUrl ? `<img src="${r.dataUrl}" class="xthumb" data-big>` : ''}<span><div>${dateFmt(r.date)} · <b>${r.amount ? tk(r.amount) : '—'}</b>${r.ref || r.payee ? ` · ${esc(r.ref || r.payee)}` : ''}</div><small>${r.exists ? `আগেই আছে: ${esc(r.exists)}` : r.skip ? 'আপনি বাদ দিয়েছেন' : r.sameFile ? `একই ছবি আবার দেওয়া হয়েছে` : `${r.dupOf + 1} নম্বর ছবির সাথে একই পেমেন্ট`}</small></span><button type="button" class="btn sm" data-restore>রাখুন</button></div>`).join('')}</details>` : '');
    root.querySelector('[data-ok]').disabled = busy || !ok.length;
  };
  modal({
    title: 'স্ক্রিনশট থেকে খরচ — একসাথে', wide: true,
    body: `<div class="stack"><label class="xdrop" id="bqDrop"><input type="file" accept="image/*" multiple id="bqFiles" hidden>${icon('spark', 'ico')}<b>স্ক্রিনশটগুলো দিন</b><small>চাপ দিয়ে বাছাই করুন, টেনে এনে ছাড়ুন, বা কম্পিউটারে Ctrl+V দিয়ে পেস্ট করুন — একসাথে ৫০টা পর্যন্ত। একই পেমেন্ট দুইবার থাকলে একটা রেখে বাকিগুলো নিজে থেকে আলাদা হয়ে যাবে।${m.ai ? '' : '<br>⚠ AI key দেওয়া নেই, তাই পড়া কম নির্ভুল হবে — সেটিংস → AI (Gemini)-তে key দিন।'}</small></label>
      <div id="bqProg" class="small muted"></div><div id="bqSum" class="xsum"></div><div id="bq"></div></div>`,
    foot: '<button class="btn" data-close>বন্ধ</button><button class="btn primary" data-ok disabled>জমা দিন</button>',
    onMount: (root) => {
      const okBtn = root.querySelector('[data-ok]'); const prog = root.querySelector('#bqProg');
      const addFiles = async (list) => {
        const files = list.filter((f) => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name)).slice(0, 50 - rows.length);
        if (!files.length) return;
        busy = true; let doneN = 0;
        const start = rows.length;
        files.forEach((f) => rows.push({ via: '…', reading: true, date: m.today, categoryId: otherCat._id, file: f }));
        draw(root);
        const work = async (r) => {
          r.hash = await fileHash(r.file);
          if (seenHash.has(r.hash)) { r.sameFile = true; }
          seenHash.set(r.hash, true);
          const x = await readShot(r.file, m);
          Object.assign(r, { reading: false, via: x.via || '—', failed: !!x.failed, reason: x.reason || '', ids: x.ids || [], dataUrl: x.dataUrl, date: x.date && x.date <= m.today ? x.date : m.today, amount: x.amount || '', ref: x.trxId || '', payee: x.payee || '', vendorId: x.vendorId || '', method: x.method || '', note: x.note || '', categoryId: x.vendorId && vendorCat ? vendorCat._id : otherCat._id, notPay: x.isPayment === false });
          if (r.notPay) r.skip = true;
          delete r.file; doneN++; prog.textContent = `পড়ছে ${doneN}/${files.length}…`; draw(root);
        };
        const queue = rows.slice(start); // 3 at a time
        await Promise.all([0, 1, 2].map(async () => { while (queue.length) await work(queue.shift()); }));
        const hits = await post('/api/expense/check', { items: rows.map((r) => ({ ref: r.ref, amount: r.amount, date: r.date, payee: r.payee || (m.vendors.find((v) => v._id === r.vendorId) || {}).name })) }).catch(() => []);
        hits.forEach((h, i) => { if (h && !rows[i].done) rows[i].exists = h; });
        busy = false; prog.textContent = 'পড়া শেষ — মিলিয়ে নিন। হলুদ চিহ্নগুলোতে টাকা নিজে লিখে দিন।'; draw(root);
      };
      root.querySelector('#bqFiles').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
      const drop = root.querySelector('#bqDrop');
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); });
      const onPaste = (e) => { if (!root.isConnected) return document.removeEventListener('paste', onPaste); const imgs = imagesFrom(e.clipboardData); if (imgs.length) { e.preventDefault(); addFiles(imgs); } };
      document.addEventListener('paste', onPaste);
      const q = root.querySelector('#bq');
      q.addEventListener('input', (e) => { const tr = e.target.closest('[data-i]'); const k = e.target.dataset.k; if (!tr || !k) return; rows[Number(tr.dataset.i)][k] = e.target.value; });
      q.addEventListener('change', (e) => { const k = e.target.dataset.k; if (k === 'categoryId' || k === 'ref' || k === 'amount') draw(root); });
      q.addEventListener('click', (e) => {
        const img = e.target.closest('[data-big]'); if (img) return modal({ title: 'স্ক্রিনশট', body: `<img src="${img.src}" style="width:100%;border-radius:12px">` });
        const it = e.target.closest('[data-i]'); if (!it) return; const r = rows[Number(it.dataset.i)];
        if (e.target.closest('[data-skip]')) { r.skip = true; draw(root); }
        if (e.target.closest('[data-restore]')) { r.skip = false; r.exists = null; r.manual = true; r.dupOf = null; draw(root); }
      });
      okBtn.onclick = (ev) => withBusy(ev.target, async () => {
        const list = keep();
        const noAmt = list.filter((r) => !(Number(r.amount) > 0));
        if (noAmt.length) return toast(`${noAmt.length}টায় টাকার অংক লিখুন, বা বাদ দিন`, 'err');
        let ok = 0; let bad = 0;
        for (const r of list) {
          try {
            const rc = r.dataUrl ? (await post('/api/expense/receipt', { dataUrl: r.archive || r.dataUrl })).receiptId : '';
            await post('/api/expenses', { date: r.date, amount: r.amount, categoryId: r.categoryId, vendorId: r.vendorId, payee: r.payee || (m.vendors.find((v) => v._id === r.vendorId) || {}).name || '', method: r.method || 'Other', ref: r.ref, note: r.note || 'স্ক্রিনশট থেকে', receiptId: rc });
            r.done = true; r.err = ''; ok++;
          } catch (err) { r.err = err.message; bad++; }
        }
        draw(root); toast(`${ok}টা খরচ যোগ হলো${bad ? ` · ${bad}টায় সমস্যা (লাল চিহ্ন দেখুন)` : ''}`, bad ? 'err' : 'ok');
        if (!bad) refresh();
      });
    },
  });
}

// ---------- Excel / CSV import ----------
// ---------- salary: pick up salary / incentive rows already in the expenses (e.g. from an Excel import) ----------
const prevMonthOf = (mo) => { const [y, m] = mo.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
async function salaryFromExpenses(curMonth) {
  let d; try { d = await get('/api/salary/from-expenses'); } catch (err) { errToast(err); return; }
  if (!d.rows.length) { modal({ title: 'খরচ থেকে স্যালারি', body: '<p>খরচের মধ্যে নতুন কোনো স্যালারি / ইনসেন্টিভ পাওয়া যায়নি। (ক্যাটাগরি বা নোটে "Salary", "Incentive", "Bonus", "বেতন" থাকলে এখানে আসে)</p>' }); return; }
  const memOpts = (sel) => `<option value="">— বাদ দিন —</option>${d.members.map((m) => `<option value="${m._id}" ${m._id === sel ? 'selected' : ''}>${esc(m.name)}${m.team ? ' · ' + esc(m.team) : ''}</option>`).join('')}`;
  const mOf = (date) => (Number(date.slice(8, 10)) <= 10 ? prevMonthOf(date.slice(0, 7)) : date.slice(0, 7)); // paid in the first days → last month's salary
  modal({
    title: 'খরচ থেকে স্যালারি আনুন', wide: true,
    body: `<p class="small muted">খরচে যেসব Salary / Incentive লেখা আছে, নিচে সেগুলো — কার নামে আর কোন মাসের, মিলিয়ে নিন। নাম নিজে থেকে মেলানো হয়েছে; ভুল হলে বদলে দিন, কর্মী না হলে "বাদ দিন"। যোগ করলে সেই মাসের স্যালারিতে Paid হিসেবে বসবে, আর খরচটা "Employee Salary" হয়ে যাবে (শুধু আপনি দেখবেন)। কোনো টাকা নতুন করে খরচ হিসেবে যোগ হবে না।</p>
      <div class="table-wrap"><table class="t xsfe"><thead><tr><th>তারিখ</th><th>খরচে লেখা</th><th class="num">টাকা</th><th>কর্মী</th><th>কী হিসেবে</th><th>কোন মাসের বেতন</th></tr></thead><tbody>
      ${d.rows.map((r) => `<tr data-id="${r._id}"><td>${dateFmt(r.date)}</td><td><b>${esc(r.payee || '—')}</b><div class="small faint">${esc(r.category)}${r.note ? ' · ' + esc(r.note) : ''}</div></td><td class="num">${tk(r.amount)}</td>
        <td><select name="mem">${memOpts(r.memberId)}</select></td>
        <td><select name="as"><option value="basic" ${r.as === 'basic' ? 'selected' : ''}>বেতন</option><option value="bonus" ${r.as === 'bonus' ? 'selected' : ''}>ইনসেন্টিভ / বোনাস</option></select></td>
        <td><input type="month" name="mo" value="${mOf(r.date)}"></td></tr>`).join('')}
      </tbody></table></div>
      <label class="row small" style="margin-top:10px"><input type="checkbox" id="sfeBasic" checked> যাদের স্থায়ী বেসিক বসানো নেই, তাদের এই বেতনটাই স্থায়ী বেসিক হিসেবে বসান</label>
      <p class="small faint" style="margin-top:6px">মাস: মাসের ১–১০ তারিখে দেওয়া বেতন আগের মাসের ধরা হয়েছে — দরকার হলে বদলান।</p>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>স্যালারিতে যোগ করুন</button>',
    onMount: (root, close) => {
      const count = () => { const n = [...root.querySelectorAll('select[name=mem]')].filter((x) => x.value).length; root.querySelector('[data-ok]').textContent = `${n}টা স্যালারিতে যোগ করুন`; root.querySelector('[data-ok]').disabled = !n; };
      root.addEventListener('change', count); count();
      root.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        const items = [...root.querySelectorAll('tr[data-id]')].map((tr) => ({ expenseId: tr.dataset.id, memberId: tr.querySelector('[name=mem]').value, as: tr.querySelector('[name=as]').value, month: tr.querySelector('[name=mo]').value })).filter((x) => x.memberId);
        try {
          const r = await post('/api/salary/from-expenses', { items, setBasic: root.querySelector('#sfeBasic').checked });
          close(); refresh();
          toast(`${r.done}টা স্যালারিতে যোগ হলো${r.skipped.length ? `, ${r.skipped.length}টা বাদ` : ''}`, 'ok');
          if (r.skipped.length) modal({ title: 'যেগুলো যোগ হয়নি', body: r.skipped.map((x) => `<div>${esc(x.name)}: ${esc(x.reason)}</div>`).join('') });
        } catch (err) { errToast(err); }
      });
    },
  });
}

// ---------- vendor payments from a CSV / Excel / PDF file ----------
function vendorImport(m) {
  const FIELDS = [['date', 'তারিখ'], ['amount', 'টাকা *'], ['vendor', 'ভ্যান্ডর / কাকে'], ['usd', 'ডলার ($)'], ['method', 'মেথড / ব্যাংক'], ['ref', 'TrxID / রেফ'], ['note', 'নোট']];
  let sheet = null; let map = {}; let pdfRows = null;
  const build = () => {
    if (pdfRows) return pdfRows.map((x) => { const v = matchVendor(x.vendor, m.vendors); return { ...x, vendor: v ? v.name : x.vendor, payee: x.vendor, method: matchMethod(x.method || '', m.methods) || x.method }; });
    if (!sheet) return [];
    return sheet.rows.map((r) => {
      const g = (k) => (map[k] != null && map[k] !== '' ? r[map[k]] : '');
      const payee = String(g('vendor') || '').trim(); const v = matchVendor(payee, m.vendors);
      return { date: cellDate(g('date')) || '', amount: cellAmount(g('amount')), usd: cellAmount(g('usd')), payee, vendor: v ? v.name : payee, method: matchMethod(String(g('method') || ''), m.methods) || String(g('method') || '').trim(), ref: String(g('ref') || '').trim(), note: String(g('note') || '').trim() };
    }).filter((x) => x.amount > 0);
  };
  const draw = (root) => {
    const list = build(); const noDate = list.filter((x) => !x.date).length;
    root.querySelector('#viMap').innerHTML = sheet && !pdfRows ? `<div class="xmap">${FIELDS.map(([k, l]) => `<label class="field">${l}<select data-f="${k}"><option value="">— নেই —</option>${sheet.head.map((h, i) => `<option value="${i}" ${map[k] === i ? 'selected' : ''}>${esc(h || `কলাম ${i + 1}`)}</option>`).join('')}</select></label>`).join('')}</div>` : '';
    root.querySelector('#viDate').hidden = !noDate;
    root.querySelector('#viDateN').textContent = noDate ? `${noDate}টা লাইনে তারিখ নেই বা পড়া যায়নি —` : '';
    root.querySelector('#viPrev').innerHTML = list.length ? `<div class="xsum"><span>ইমপোর্ট হবে <b>${list.length}টা</b></span><span>মোট <b>${tk(list.reduce((a, x) => a + x.amount, 0))}</b></span>${list.some((x) => x.usd) ? `<span>ডলার <b>$${Math.round(list.reduce((a, x) => a + (x.usd || 0), 0) * 100) / 100}</b></span>` : ''}</div>
      <div class="table-wrap"><table class="t"><thead><tr><th>তারিখ</th><th>ভ্যান্ডর</th><th class="num">টাকা</th><th class="num">ডলার</th><th>মেথড</th><th>রেফ</th></tr></thead><tbody>${list.slice(0, 10).map((x) => `<tr><td>${x.date ? dateFmt(x.date) : '<span class="faint">ডিফল্ট</span>'}</td><td>${esc(x.vendor || '—')}</td><td class="num">${tk(x.amount)}</td><td class="num">${x.usd ? '$' + x.usd : ''}</td><td>${esc(x.method)}</td><td>${esc(x.ref)}</td></tr>`).join('')}</tbody></table></div>${list.length > 10 ? `<p class="small muted">… আরও ${list.length - 10}টা</p>` : ''}` : '';
    root.querySelector('[data-ok]').disabled = !list.length;
  };
  modal({
    title: 'ফাইল থেকে ভ্যান্ডর পেমেন্ট', wide: true,
    body: `<div class="stack"><label class="xdrop"><input type="file" accept=".csv,.xlsx,.xls,application/pdf,image/*" id="viFile" hidden>${icon('download', 'ico')}<b>CSV / Excel / PDF ফাইল বাছাই করুন</b><small>CSV/Excel-এ কোন কলামে কী আছে নিজে থেকে ধরবে। PDF বা স্ক্রিনশট হলে AI (Gemini) পড়ে লাইনগুলো বের করবে — ইমপোর্টের আগে নিচে মিলিয়ে নিন। সব লাইন "Vendor Payment" হিসেবে ঢুকবে — ফাইলের সব লাইন যেমন আছে তেমন নেবে, ডুপ্লিকেট চেক করবে না (একই ফাইল দুবার দেবেন না)।</small></label>
      <div id="viMap"></div>
      <div id="viDate" class="row small" hidden><span id="viDateN"></span><span>এই তারিখ বসবে:</span><input type="date" id="viDef" value="${m.today}" max="${m.today}"></div>
      <div id="viPrev"></div></div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok disabled>ইমপোর্ট করুন</button>',
    onMount: (root, close) => {
      root.querySelector('#viFile').onchange = async (e) => {
        const file = e.target.files[0]; if (!file) return; const lab = root.querySelector('.xdrop small');
        try {
          if (file.type === 'application/pdf' || /^image\//.test(file.type)) {
            if (file.size > 10 * 1024 * 1024) throw new Error('ফাইল ১০MB এর কম হতে হবে');
            lab.textContent = 'AI ফাইলটা পড়ছে… (৩০-৬০ সেকেন্ড লাগতে পারে)';
            const dataUrl = file.type === 'application/pdf' ? await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }) : await prepFile(file);
            const r = await post('/api/expense/vendor-rows', { dataUrl }); pdfRows = r.rows; sheet = null;
            lab.textContent = `✓ ${file.name} — ${pdfRows.length}টা পেমেন্ট পাওয়া গেছে`;
          } else {
            sheet = await readSheet(file); pdfRows = null; map = guessColumns(sheet.head);
            const ui = sheet.head.findIndex((h) => /usd|dollar|\$|ডলার/i.test(h)); if (ui >= 0) { map.usd = ui; if (map.amount === ui) delete map.amount; }
            const vi = sheet.head.findIndex((h) => /vendor|ভ্যান্ডর|payee|name|নাম|কাকে|to\b/i.test(h)); if (vi >= 0) map.vendor = vi;
            lab.textContent = `✓ ${file.name}`;
          }
          draw(root);
        } catch (err) { lab.textContent = 'আবার চেষ্টা করুন'; errToast(err); }
      };
      root.querySelector('#viMap').addEventListener('change', (e) => { const f = e.target.dataset.f; if (!f) return; map[f] = e.target.value === '' ? null : Number(e.target.value); draw(root); });
      root.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        try {
          const list = build(); let added = 0; const skipped = [];
          for (let i = 0; i < list.length; i += 400) {
            const r = await post('/api/expenses/import', { rows: list.slice(i, i + 400), only: 'vendor', defaultDate: root.querySelector('#viDef').value });
            added += r.added; r.skipped.forEach((x) => skipped.push({ ...x, row: x.row + i }));
          }
          close(); refresh();
          modal({ title: 'ইমপোর্ট শেষ', body: `<p><b>${added}টা</b> ভ্যান্ডর পেমেন্ট যোগ হলো${skipped.length ? `, <b>${skipped.length}টা</b> বাদ গেল:` : '।'}</p>${skipped.length ? `<div class="xskip">${skipped.slice(0, 100).map((x) => `<div>লাইন ${x.row}: ${esc(x.reason)}</div>`).join('')}</div>` : ''}` });
        } catch (err) { errToast(err); }
      });
    },
  });
}

function importExcel(m) {
  const FIELDS = [['date', 'তারিখ *'], ['amount', 'টাকা *'], ['category', 'ক্যাটাগরি'], ['payee', 'কাকে / বিবরণ'], ['method', 'মেথড / ব্যাংক'], ['ref', 'TrxID / রেফ'], ['note', 'নোট']];
  let sheet = null; let map = {};
  const build = () => sheet.rows.map((r) => {
    const g = (k) => (map[k] != null && map[k] !== '' ? r[map[k]] : '');
    const payee = String(g('payee') || '').trim();
    const v = matchVendor(payee, m.vendors);
    return { date: cellDate(g('date')), amount: cellAmount(g('amount')), category: String(g('category') || '').trim(), payee, vendor: v ? v.name : '', method: matchMethod(String(g('method') || ''), m.methods) || String(g('method') || '').trim(), ref: String(g('ref') || '').trim(), note: String(g('note') || '').trim() };
  }).filter((x) => x.date && x.amount > 0);
  const draw = (root) => {
    if (!sheet) return;
    const list = build();
    root.querySelector('#imMap').innerHTML = `<div class="xmap">${FIELDS.map(([k, l]) => `<label class="field">${l}<select data-f="${k}"><option value="">— নেই —</option>${sheet.head.map((h, i) => `<option value="${i}" ${map[k] === i ? 'selected' : ''}>${esc(h || `কলাম ${i + 1}`)}</option>`).join('')}</select></label>`).join('')}</div>`;
    root.querySelector('#imPrev').innerHTML = `<div class="xsum"><span>${sheet.rows.length}টা লাইন</span><span>ইমপোর্ট হবে <b>${list.length}টা</b></span><span>মোট <b>${tk(list.reduce((a, x) => a + x.amount, 0))}</b></span></div>
      <div class="table-wrap"><table class="t"><thead><tr><th>তারিখ</th><th>টাকা</th><th>ক্যাটাগরি</th><th>কাকে</th><th>মেথড</th><th>রেফ</th></tr></thead><tbody>${list.slice(0, 8).map((x) => `<tr><td>${dateFmt(x.date)}</td><td>${tk(x.amount)}</td><td>${esc(x.category || '—')}</td><td>${esc(x.vendor || x.payee)}</td><td>${esc(x.method)}</td><td>${esc(x.ref)}</td></tr>`).join('')}</tbody></table></div>
      ${list.length > 8 ? `<p class="small muted">… আরও ${list.length - 8}টা</p>` : ''}`;
    root.querySelector('[data-ok]').disabled = !list.length;
  };
  modal({
    title: 'এক্সেল থেকে খরচ ইমপোর্ট', wide: true,
    body: `<div class="stack"><label class="xdrop"><input type="file" accept=".xlsx,.xls,.csv" id="imFile" hidden>${icon('download', 'ico')}<b>এক্সেল / CSV ফাইল বাছাই করুন</b><small>পুরনো Expense সফটওয়্যার থেকে নামানো ফাইল দিন। কোন কলামে কী আছে নিজে থেকে ধরবে — দরকার হলে নিচে বদলে দিন। ফাইলের সব লাইন যেমন আছে তেমন নেবে — ডুপ্লিকেট চেক করবে না, তাই একই ফাইল দুবার দেবেন না।</small></label>
      <div id="imMap"></div>${isCeo() ? '<label class="row small"><input type="checkbox" id="imCats" checked> ফাইলে নতুন ক্যাটাগরির নাম থাকলে সেগুলো বানিয়ে নিন</label>' : ''}<div id="imPrev"></div></div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok disabled>ইমপোর্ট করুন</button>',
    onMount: (root, close) => {
      root.querySelector('#imFile').onchange = async (e) => {
        try { sheet = await readSheet(e.target.files[0]); map = guessColumns(sheet.head); root.querySelector('.xdrop small').textContent = `✓ ${e.target.files[0].name}`; draw(root); } catch (err) { errToast(err); }
      };
      root.querySelector('#imMap').addEventListener('change', (e) => { const f = e.target.dataset.f; if (!f) return; map[f] = e.target.value === '' ? null : Number(e.target.value); draw(root); });
      root.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        try {
          const list = build(); let added = 0; const skipped = [];
          for (let i = 0; i < list.length; i += 400) {
            const r = await post('/api/expenses/import', { rows: list.slice(i, i + 400), createCats: !!(root.querySelector('#imCats') || {}).checked });
            added += r.added; r.skipped.forEach((x) => skipped.push({ ...x, row: x.row + i }));
          }
          close(); refresh();
          modal({ title: 'ইমপোর্ট শেষ', body: `<p><b>${added}টা</b> খরচ যোগ হলো${skipped.length ? `, <b>${skipped.length}টা</b> বাদ গেল:` : '।'}</p>${skipped.length ? `<div class="xskip">${skipped.slice(0, 100).map((x) => `<div>লাইন ${x.row}: ${esc(x.reason)}</div>`).join('')}</div>` : ''}` });
        } catch (err) { errToast(err); }
      });
    },
  });
}

// ---------- voice: say it (or type it), check the cards, submit ----------
function voiceEntry(m) {
  // iPhone home-screen app / some phones have no speech-to-text in the browser → record audio and let the server's AI listen.
  const SR0 = window.SpeechRecognition || window.webkitSpeechRecognition;
  const standalone = window.navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const canRec = !!(m.audioAi && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  const SR = SR0 && !(standalone && /iPhone|iPad|iPod/i.test(navigator.userAgent)) ? SR0 : null; // iPhone home-screen app has it but it never starts
  let items = []; let rec = null; let listening = false;
  const catOpts = (sel) => m.categories.map((c) => `<option value="${c._id}" ${c._id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const nameOf = (list, id) => ((list || []).find((x) => x._id === id) || {}).name || '';
  const card = (x, i) => `<div class="vcard ${x.done ? 'done' : ''}" data-i="${i}">
    <div class="vc-top"><span class="chip ${x.type === 'salary' ? 'accent' : ''}">${x.type === 'salary' ? 'স্যালারি' : 'খরচ'}</span>${x.done ? '<span class="chip good">✓ জমা হয়েছে</span>' : x.err ? `<span class="chip bad">${esc(x.err)}</span>` : ''}<button type="button" class="btn sm ghost icon" data-del title="বাদ দিন">${icon('x')}</button></div>
    <div class="vc-grid">
      <label>তারিখ<input type="date" data-k="date" value="${esc(x.date)}" max="${m.today}"></label>
      <label>টাকা<input type="number" data-k="amount" value="${x.amount || ''}" placeholder="${x.type === 'salary' ? 'বেসিক থেকে' : '0'}"></label>
      ${x.type === 'salary'
        ? `<label class="span2">কর্মী<select data-k="memberId">${(m.members || []).map((p) => `<option value="${p._id}" ${p._id === x.memberId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`
        : `<label>ক্যাটাগরি<select data-k="categoryId">${catOpts(x.categoryId)}</select></label>
           ${(m.categories.find((c) => c._id === x.categoryId) || {}).kind === 'vendor'
             ? `<label>ভ্যান্ডর<select data-k="vendorId"><option value="">—</option>${m.vendors.map((v) => `<option value="${v._id}" ${v._id === x.vendorId ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>`
             : `<label>কাকে<input data-k="payee" value="${esc(x.payee || '')}"></label>`}`}
      <label class="span2">মেথড / ব্যাংক<select data-k="method"><option value="">বাছাই করুন</option>${m.methods.map((y) => `<option ${y === x.method ? 'selected' : ''}>${esc(y)}</option>`).join('')}</select></label>
      <label class="span2">নোট<input data-k="note" value="${esc(x.note || '')}"></label>
    </div></div>`;
  modal({
    title: 'ভয়েসে খরচ', wide: true,
    body: `<div class="stack">
      <div class="vmic"><button type="button" class="vmic-btn" id="vMic">${icon('mic')}</button>
        <div><b id="vState">চাপ দিয়ে বলুন</b>
        <small>যেমন: "আজকে শপারজি থেকে ২০ হাজার টাকার ডলার নিলাম সিটি ব্যাংক থেকে"${m.ceo ? ', "রিজুকে স্যালারি দিলাম, মুগ্ধকে ১৮ হাজার টাকা স্যালারি দিলাম"' : ''}</small></div></div>
      <textarea id="vText" rows="3" placeholder="এখানে লেখা আসবে — চাইলে নিজেও লিখতে / ঠিক করতে পারেন"></textarea>
      <div id="vTip" class="vtip hide">📱 <b>iPhone:</b> কিবোর্ডের নিচে 🎤 চাপুন (বাংলায় বলতে কিবোর্ডে বাংলা ভাষা যোগ করা থাকতে হবে)। <b>Android:</b> Gboard-এর 🎤 চাপুন। বলা শেষে <b>বুঝে নিন</b> চাপুন।</div>
      <div class="row"><button type="button" class="btn primary" id="vParse">${icon('spark')} বুঝে নিন</button><span class="small muted" id="vInfo"></span></div>
      <div id="vItems" class="vitems"></div></div>`,
    foot: '<button class="btn" data-close>বন্ধ</button><button class="btn primary" data-ok disabled>সব জমা দিন</button>',
    onMount: (root, close) => {
      const T = root.querySelector('#vText'); const st = root.querySelector('#vState'); const mic = root.querySelector('#vMic'); const okBtn = root.querySelector('[data-ok]');
      const draw = () => { root.querySelector('#vItems').innerHTML = items.map(card).join(''); okBtn.disabled = !items.some((x) => !x.done); };
      const stop = () => { listening = false; mic.classList.remove('on'); st.textContent = 'চাপ দিয়ে বলুন'; try { rec && rec.stop(); } catch { /* ignore */ } };
      let recorder = null; let chunks = []; let streamRef = null;
      const setItems = (got, info) => {
        got.forEach((x) => { if (!x.categoryId) x.categoryId = (m.categories.find((c) => c.name === 'Other Expense') || m.categories[0] || {})._id; if (x.type === 'salary' && !m.ceo) x.type = 'expense'; });
        items = items.filter((x) => x.done).concat(got);
        root.querySelector('#vInfo').textContent = got.length ? `${got.length}টা পাওয়া গেল${info || ''} — মিলিয়ে নিন` : 'কিছু বোঝা যায়নি — টাকার অংকসহ আবার বলুন';
        draw();
      };
      const startRec = async () => {
        st.textContent = 'মাইক চালু হচ্ছে…';
        try { streamRef = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) {
          const denied = err && /NotAllowed|Permission|Security/i.test(err.name);
          return keyboard(denied ? 'মাইকের অনুমতি বন্ধ — iPhone: Settings → Safari → Microphone → Allow। এখন কিবোর্ডের 🎤 দিয়ে বলুন' : 'মাইক পাওয়া যায়নি — কিবোর্ডের 🎤 দিয়ে বলুন');
        }
        const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'].find((t) => window.MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
        recorder = new MediaRecorder(streamRef, type ? { mimeType: type } : undefined); chunks = [];
        recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
        recorder.onstop = async () => {
          streamRef.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: recorder.mimeType || type || 'audio/mp4' });
          if (blob.size < 1500) { st.textContent = 'কিছু শোনা যায়নি — আবার চাপ দিয়ে বলুন'; return; }
          st.textContent = 'বুঝছে…';
          try {
            const dataUrl = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
            const out = await post('/api/expense/voice-audio', { dataUrl });
            if (out.text) T.value = (T.value ? T.value.trim() + ' ' : '') + out.text;
            setItems(out.items || [], ' (AI)'); st.textContent = 'আবার বলতে চাপ দিন';
          } catch (err) { errToast(err); st.textContent = 'চাপ দিয়ে বলুন'; }
        };
        recorder.start(); listening = true; mic.classList.add('on'); st.textContent = 'রেকর্ড হচ্ছে… শেষ হলে আবার চাপুন';
        setTimeout(() => { if (recorder && recorder.state === 'recording') { listening = false; mic.classList.remove('on'); recorder.stop(); } }, 90000);
      };
      // One tap handler for every phone:
      //  1) server AI key set → record audio and let Gemini listen (works on iPhone home-screen app too)
      //  2) else browser speech-to-text, with a 3-second check that it really started
      //  3) else / on failure → open the keyboard so its own 🎤 can be used
      const keyboard = (why) => {
        stop(); st.textContent = why || 'কিবোর্ডের 🎤 বাটন চেপে বলুন';
        root.querySelector('#vTip').classList.remove('hide'); T.focus();
      };
      mic.onclick = () => {
        if (listening) { if (recorder && recorder.state === 'recording') { listening = false; mic.classList.remove('on'); recorder.stop(); } else stop(); return; }
        if (canRec) return startRec();
        if (!SR) return keyboard(m.ceo ? 'এই ফোনে সরাসরি মাইক চলছে না — সেটিংসে AI key দিলে চলবে। এখন কিবোর্ডের 🎤 দিয়ে বলুন' : 'কিবোর্ডের 🎤 বাটন চেপে বলুন');
        let started = false;
        rec = new SR(); rec.lang = 'bn-BD'; rec.continuous = true; rec.interimResults = true;
        const base = T.value ? T.value.trim() + ' ' : '';
        rec.onstart = () => { started = true; };
        rec.onaudiostart = () => { started = true; };
        rec.onresult = (e) => { started = true; if (!root.isConnected) return stop(); let fin = ''; let tmp = ''; for (let i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) fin += e.results[i][0].transcript + ' '; else tmp += e.results[i][0].transcript; } T.value = (base + fin + tmp).trim(); };
        rec.onerror = (e) => { if (e.error === 'no-speech' || e.error === 'aborted') return stop(); keyboard(e.error === 'not-allowed' ? 'মাইকের অনুমতি বন্ধ — ফোনের Settings থেকে চালু করুন, অথবা কিবোর্ডের 🎤 দিয়ে বলুন' : 'মাইক চালু হলো না — কিবোর্ডের 🎤 দিয়ে বলুন'); };
        rec.onend = () => { if (listening) stop(); };
        try { rec.start(); } catch { return keyboard(); }
        listening = true; mic.classList.add('on'); st.textContent = 'শুনছি… শেষ হলে আবার চাপুন';
        setTimeout(() => { if (listening && !started) keyboard('এই ফোনের ব্রাউজার মাইক দিচ্ছে না — কিবোর্ডের 🎤 দিয়ে বলুন'); }, 3000);
      };
      root.querySelector('#vParse').onclick = (ev) => withBusy(ev.target, async () => {
        stop(); const text = T.value.trim(); if (!text) return toast('কিছু বলুন বা লিখুন', 'err');
        let out = null;
        if (m.ai) out = await post('/api/expense/voice', { text }).catch(() => null);
        setItems(out && out.ai ? out.items : parseVoice(text, m), out && out.ai ? ' (AI)' : '');
      });
      const box = root.querySelector('#vItems');
      box.addEventListener('input', (e) => { const c = e.target.closest('.vcard'); const k = e.target.dataset.k; if (!c || !k) return; items[Number(c.dataset.i)][k] = e.target.value; });
      box.addEventListener('change', (e) => { if (e.target.dataset.k === 'categoryId') draw(); });
      box.addEventListener('click', (e) => { const d = e.target.closest('[data-del]'); if (!d) return; items.splice(Number(d.closest('.vcard').dataset.i), 1); draw(); });
      okBtn.onclick = (ev) => withBusy(ev.target, async () => {
        const todo = items.filter((x) => !x.done);
        if (todo.some((x) => x.type === 'salary') && !(sessionStorage.getItem('mst.salaryKey') && Number(sessionStorage.getItem('mst.salaryUntil')) > Date.now())) {
          const pw = await askPassword(); if (!pw) return;
          try { const r = await post('/api/salary/unlock', { password: pw }); sessionStorage.setItem('mst.salaryKey', r.key); sessionStorage.setItem('mst.salaryUntil', String(r.until)); } catch (err) { return errToast(err); }
        }
        let ok = 0; let bad = 0;
        for (const x of todo) {
          try {
            if (x.type === 'salary') await post('/api/salary/quick-pay', { memberId: x.memberId, date: x.date, amount: x.amount, method: x.method });
            else await post('/api/expenses', { date: x.date, amount: x.amount, categoryId: x.categoryId, vendorId: x.vendorId, payee: x.payee || nameOf(m.vendors, x.vendorId), method: x.method || 'Other', note: x.note });
            x.done = true; x.err = ''; ok++;
          } catch (err) { x.err = err.message; bad++; }
        }
        draw(); toast(`${ok}টা জমা হলো${bad ? ` · ${bad}টায় সমস্যা` : ''}`, bad ? 'err' : 'ok');
        if (!bad) { close(); refresh(); }
      });
      const _close = root.close; root.close = () => { stop(); if (recorder && recorder.state === 'recording') recorder.stop(); _close(); };
    },
  });
}
const askPassword = () => new Promise((res) => {
  let done = false;
  modal({
    title: 'স্যালারির জন্য পাসওয়ার্ড', body: '<p class="small muted">স্যালারি দিতে আপনার লগইন পাসওয়ার্ড দিন (৩০ মিনিট খোলা থাকবে)</p><input type="password" id="apw" autocomplete="current-password">',
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>খুলুন</button>',
    onMount: (root, close) => {
      const go = () => { const v = root.querySelector('#apw').value; if (!v) return; done = true; close(); res(v); };
      root.querySelector('[data-ok]').onclick = go; root.querySelector('#apw').onkeydown = (e) => { if (e.key === 'Enter') go(); };
      root.parentElement.addEventListener('click', (e) => { if (!done && (e.target === root.parentElement || e.target.closest('[data-close]'))) res(''); });
    },
  });
});

// The phone tab bar's + button: open the expense form from any page
export async function quickExpense() {
  const m = await get('/api/expense/meta');
  openForm(m, null, () => window.dispatchEvent(new Event('mst:refresh')));
}

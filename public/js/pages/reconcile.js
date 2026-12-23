// মিলিয়ে দেখুন — upload the old software's sales export (Excel/CSV), pick the dates, and see which
// entry is missing in Sales Track, which is missing in the old software, and which differ.
// Read-only: it only compares, it never adds or changes a sale.
import { S, get, post, esc, tk, icon, mount, toast, errToast, withBusy, dateFmt } from '../ui.js';
import { readSheet, cellDate, cellAmount } from './expense-scan.js';
import { openSaleForm, openSaleDrawer } from './sales.js';

const FIELDS = [
  ['date', 'তারিখ', /date|তারিখ|day|time/i, true],
  ['client', 'ক্লায়েন্ট / পেজ', /client|customer|name|ক্লায়েন্ট|গ্রাহক|নাম|page|পেজ|company|party/i, true],
  ['amount', 'টাকা', /amount|total|টাকা|পরিমাণ|bill|price|paid|payment|bdt|tk|grand|net|জমা/i, true],
  ['phone', 'ফোন', /phone|mobile|number|contact|ফোন|মোবাইল|নাম্বার|whats/i, false],
  ['ref', 'TrxID / ইনভয়েস নং', /trx|txn|transaction|invoice|inv|ref|voucher|receipt|bill no|no\b|#/i, false],
  ['team', 'টিম', /team|টিম|sales ?(man|person)|seller|agent|by\b|staff|executive/i, false],
  ['service', 'সার্ভিস', /service|সার্ভিস|item|product|package|details|description|বিবরণ/i, false],
];
const LS = 'mst.recMap';
const ph = (p) => (p && p.length === 10 ? '0' + p : p || '');
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function range(k) {
  const t = new Date((S.today || iso(new Date())) + 'T00:00:00');
  const add = (n) => { const x = new Date(t); x.setDate(x.getDate() + n); return iso(x); };
  if (k === 'today') return [add(0), add(0)];
  if (k === 'yday') return [add(-1), add(-1)];
  if (k === 'two') return [add(-1), add(0)];
  if (k === 'week') return [add(-6), add(0)];
  if (k === 'month') return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), add(0)];
  return null;
}
function guess(head) {
  const used = new Set(); const map = {};
  const saved = (() => { try { return JSON.parse(localStorage.getItem(LS) || '{}')[head.join('|')]; } catch { return null; } })();
  if (saved) return saved;
  FIELDS.forEach(([k, , re]) => { const i = head.findIndex((h, j) => !used.has(j) && re.test(h)); if (i >= 0) { map[k] = i; used.add(i); } });
  return map;
}
function remember(head, map) { try { const all = JSON.parse(localStorage.getItem(LS) || '{}'); all[head.join('|')] = map; localStorage.setItem(LS, JSON.stringify(all)); } catch { /* storage off */ } }

export async function reconcilePage(el) {
  const st = { file: null, head: [], rows: [], map: {}, res: null, tab: 'problems', q: '' };
  let [from, to] = range('today');
  let box = el; // the page's live root once mounted
  mount(el, `
  <div class="page-head"><div><h1>মিলিয়ে দেখুন</h1><p>পুরনো সফটওয়্যার (moasbd.xyz) আর Sales Track-এর সেল মিলিয়ে দেখুন — কোন এন্ট্রি কোথায় মিস, এক নজরে ধরা পড়বে। এখানে কিছু বদলায় না, শুধু মেলায়।</p></div></div>
  <div class="card rc-setup">
    <div class="rc-step"><span class="rc-n">১</span><div class="grow"><b>তারিখ বাছুন</b>
      <div class="rc-seg" id="rcSeg">${[['today', 'আজ'], ['yday', 'গতকাল'], ['two', 'গতকাল + আজ'], ['week', '৭ দিন'], ['month', 'এই মাস'], ['custom', 'নিজে বাছুন']].map(([k, l]) => `<button type="button" data-r="${k}" class="${k === 'today' ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="rc-dates" id="rcDates"><input type="date" id="rcFrom" value="${from}"><span>থেকে</span><input type="date" id="rcTo" value="${to}"></div></div></div>
    <div class="rc-step"><span class="rc-n">২</span><div class="grow"><b>পুরনো সফটওয়্যারের সেল আনুন</b>
      <div class="rc-api" id="rcApi"><div class="grow"><b>${icon('zap')} <span id="rcSrc">moasbd.xyz</span> থেকে সরাসরি</b><small id="rcApiNote">ফাইল নামাতে হবে না — বাটন চাপলেই ওই তারিখের ইনভয়েস টেনে এনে মিলিয়ে দেবে</small></div>
        <button class="btn primary" data-act="api" id="rcApiBtn">${icon('zap')} এনে মিলিয়ে দেখুন</button></div>
      <div class="rc-or"><span>অথবা Excel / CSV ফাইল দিন</span></div>
      <label class="xdrop rc-drop" id="rcDrop"><input type="file" accept=".xlsx,.xls,.csv" id="rcFile" hidden>${icon('upload', 'ico')}<b id="rcFileName">Excel / CSV ফাইল বাছাই করুন বা এখানে টেনে আনুন</b><small>কোন কলামে কী আছে নিজে থেকে ধরবে, দরকার হলে নিচে বদলে দিন</small></label>
      <div id="rcMap"></div></div></div>
    <div class="rc-go"><button class="btn primary" data-act="run" id="rcRun" disabled>${icon('checkCircle')} মিলিয়ে দেখুন</button></div>
  </div>
  <div id="rcOut"></div>`, {
    run: (b) => withBusy(b, run),
    api: (b) => withBusy(b, runApi),
    tab: (b) => { st.tab = b.dataset.t; draw(); },
    add: (b) => { const r = find(b.dataset.i); openSaleForm({ clientId: (r && r.client && r.client.id) || '', onSaved: () => toast('সেল যোগ হয়েছে — আবার মিলিয়ে দেখুন', 'ok') }); },
    open: (b) => openSaleDrawer(b.dataset.id),
    csv: () => csv(),
  }, (root) => {
    box = root;
    const seg = root.querySelector('#rcSeg'); const f = root.querySelector('#rcFrom'); const t = root.querySelector('#rcTo');
    seg.onclick = (e) => {
      const b = e.target.closest('[data-r]'); if (!b) return;
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      const r = range(b.dataset.r); if (r) { [f.value, t.value] = r; } else f.focus();
    };
    const custom = () => seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.r === 'custom'));
    f.onchange = custom; t.onchange = custom;
    const input = root.querySelector('#rcFile'); const drop = root.querySelector('#rcDrop');
    input.onchange = () => input.files[0] && load(input.files[0]);
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); const x = e.dataTransfer.files[0]; if (x) load(x); };
  });

  const $ = (s) => box.querySelector(s);
  async function load(file) {
    try {
      $('#rcFileName').textContent = 'পড়া হচ্ছে…';
      const { head, rows } = await readSheet(file);
      if (!head.length || !rows.length) throw new Error('ফাইলে কোনো লাইন পাওয়া যায়নি');
      Object.assign(st, { file, head, rows, map: guess(head), res: null });
      $('#rcFileName').textContent = `${file.name} · ${rows.length}টা লাইন`;
      $('#rcDrop').classList.add('done');
      drawMap(); $('#rcOut').innerHTML = '';
    } catch (e) { $('#rcFileName').textContent = 'Excel / CSV ফাইল বাছাই করুন বা এখানে টেনে আনুন'; errToast(e); }
  }
  function drawMap() {
    const opt = (k) => `<option value="">— নেই —</option>` + st.head.map((h, i) => `<option value="${i}" ${st.map[k] === i ? 'selected' : ''}>${esc(h || `কলাম ${i + 1}`)}</option>`).join('');
    const sample = st.rows.slice(0, 3);
    $('#rcMap').innerHTML = `<div class="rc-map">${FIELDS.map(([k, l, , need]) => `<label class="${need ? 'need' : ''}"><small>${l}${need ? ' *' : ''}</small><select data-k="${k}">${opt(k)}</select>
      <em>${esc(st.map[k] != null ? sample.map((r) => String(r[st.map[k]] instanceof Date ? cellDate(r[st.map[k]]) : r[st.map[k]] ?? '').slice(0, 22)).filter(Boolean).join(' · ') : '')}</em></label>`).join('')}</div>`;
    $('#rcMap').querySelectorAll('select').forEach((s) => { s.onchange = () => { st.map[s.dataset.k] = s.value === '' ? undefined : Number(s.value); remember(st.head, st.map); drawMap(); }; });
    const ok = ['date', 'client', 'amount'].every((k) => st.map[k] != null);
    $('#rcRun').disabled = !ok;
    if (!ok) $('#rcMap').insertAdjacentHTML('beforeend', '<p class="small rc-warn">* চিহ্ন দেওয়া তিনটা কলাম বাছাই করুন</p>');
  }
  async function run() {
    const m = st.map; const pick = (r, k) => (m[k] == null ? '' : r[m[k]]);
    const rows = st.rows.map((r, i) => ({
      i, date: cellDate(pick(r, 'date')) || '', client: String(pick(r, 'client') || '').trim(), amount: cellAmount(pick(r, 'amount')),
      phone: String(pick(r, 'phone') || ''), ref: String(pick(r, 'ref') || '').trim(), team: String(pick(r, 'team') || '').trim(), service: String(pick(r, 'service') || '').trim(),
    })).filter((r) => r.client || r.amount);
    from = $('#rcFrom').value; to = $('#rcTo').value;
    remember(st.head, st.map);
    st.res = await post('/api/reconcile', { from, to, rows });
    st.tab = 'problems'; draw();
    $('#rcOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function runApi() {
    from = $('#rcFrom').value; to = $('#rcTo').value;
    const note = $('#rcApiNote'); note.textContent = 'পুরনো সফটওয়্যার থেকে ইনভয়েস আনা হচ্ছে… প্রথমবার একটু সময় লাগতে পারে';
    try {
      const o = await get(`/api/reconcile/old?from=${from}&to=${to}`);
      note.textContent = `${o.rows.length}টা ইনভয়েস পাওয়া গেছে${o.cancelled ? ` (${o.cancelled}টা বাতিল ইনভয়েস বাদ)` : ''} — মেলানো হচ্ছে…`;
      if (!o.rows.length) { note.textContent = 'এই তারিখে পুরনো সফটওয়্যারে কোনো ইনভয়েস পাওয়া যায়নি'; }
      st.res = await post('/api/reconcile', { from, to, rows: o.rows.length ? o.rows : [{ i: 0, client: '', amount: 0 }] });
      st.res.source = o.source; st.tab = 'problems'; draw();
      note.textContent = `শেষবার আনা হয়েছে: ${o.rows.length}টা ইনভয়েস · ${new Date().toLocaleTimeString('bn-BD', { hour: 'numeric', minute: '2-digit' })}`;
      $('#rcOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { note.textContent = e.message || 'আনা যায়নি'; throw e; }
  }
  get('/api/reconcile/old/status').then((s) => {
    if (s.source) $('#rcSrc').textContent = s.source;
    if (!s.configured) { $('#rcApi').classList.add('off'); $('#rcApiBtn').disabled = true; $('#rcApiNote').textContent = 'API key বসানো নেই — Render → Environment-এ OLD_SOFTWARE_KEY যোগ করলে চালু হবে'; }
  }).catch(() => {});
  const find = (i) => st.res.missingHere.find((x) => String(x.old.i) === String(i));

  function oldBox(o) {
    return `<div class="rc-side old"><small>পুরনো সফটওয়্যার${o.date ? ' · ' + dateFmt(o.date) : ''}</small><b>${esc(o.client || '(নাম নেই)')}</b>
      <span>${tk(o.amount)}${o.phone ? ' · ' + esc(ph(o.phone)) : ''}${o.ref ? ' · ' + esc(o.ref) : ''}</span>${o.team || o.service ? `<em>${esc([o.team, o.service].filter(Boolean).join(' · '))}</em>` : ''}</div>`;
  }
  function oursBox(s) {
    return `<div class="rc-side ours"><small>Sales Track · ${dateFmt(s.date)}</small><b>${esc(s.client || s.page || '(নাম নেই)')}</b>
      <span>${tk(s.total)}${s.paid !== s.total ? ` · জমা ${tk(s.paid)}` : ''}${s.phone ? ' · ' + esc(ph(s.phone)) : ''}</span><em>${esc([s.team, s.services].filter(Boolean).join(' · '))}</em></div>`;
  }
  const none = (t) => `<div class="rc-side none"><small>${t}</small><b>এন্ট্রি নেই</b></div>`;

  function draw() {
    const R = st.res; if (!R) return;
    const diff = R.matched.filter((x) => x.issues.length); const ok = R.matched.filter((x) => !x.issues.length);
    const gap = Math.round(R.oldSum - R.oursSum);
    const tabs = [['problems', 'সব সমস্যা', R.missingHere.length + R.missingOld.length + diff.length, 'bad'], ['here', 'Sales Track-এ নেই', R.missingHere.length, 'bad'], ['old', 'পুরনোতে নেই', R.missingOld.length, 'warn'], ['diff', 'পার্থক্য আছে', diff.length, 'warn'], ['ok', 'মিলেছে', ok.length, 'good']];
    const q = st.q.toLowerCase(); const hit = (...xs) => !q || xs.some((x) => String(x || '').toLowerCase().includes(q));
    const cards = [];
    const wantHere = st.tab === 'problems' || st.tab === 'here'; const wantOld = st.tab === 'problems' || st.tab === 'old';
    if (wantHere) R.missingHere.filter((x) => hit(x.old.client, x.old.phone, x.old.ref)).forEach((x) => cards.push(`<div class="rc-row bad">
      <div class="rc-tag">${icon('alert')} Sales Track-এ এন্ট্রি নেই</div>
      <div class="rc-pair">${oldBox(x.old)}<span class="rc-vs">${icon('arrowRight')}</span>${none('Sales Track')}</div>
      <div class="rc-foot"><span>${x.client ? `ক্লায়েন্ট আছে: <b>${esc(x.client.name)}</b>${x.client.team ? ' (' + esc(x.client.team) + ')' : ''} — শুধু এই সেলটা মিস` : '<b>ক্লায়েন্টও নেই</b> — নতুন ক্লায়েন্ট সহ এন্ট্রি দিতে হবে'}</span>
        <button class="btn sm primary" data-act="add" data-i="${x.old.i}">${icon('plus')} সেল এন্ট্রি দিন</button></div></div>`));
    if (wantOld) R.missingOld.filter((s) => hit(s.client, s.page, s.phone, s.team)).forEach((s) => cards.push(`<div class="rc-row warn">
      <div class="rc-tag">${icon('alert')} পুরনো সফটওয়্যারে এন্ট্রি নেই</div>
      <div class="rc-pair">${none('পুরনো সফটওয়্যার')}<span class="rc-vs">${icon('arrowRight')}</span>${oursBox(s)}</div>
      <div class="rc-foot"><span>পুরনো সফটওয়্যারে এই সেলটা তুলে দিন</span><button class="btn sm" data-act="open" data-id="${s.id}">${icon('eye')} সেল দেখুন</button></div></div>`));
    if (st.tab === 'problems' || st.tab === 'diff') diff.filter((x) => hit(x.old.client, x.ours.client, x.ours.page)).forEach((x) => cards.push(`<div class="rc-row warn">
      <div class="rc-tag">${icon('alert')} দুই জায়গাতেই আছে, কিন্তু মেলেনি</div>
      <div class="rc-pair">${oldBox(x.old)}<span class="rc-vs">≠</span>${oursBox(x.ours)}</div>
      <div class="rc-foot"><span class="rc-iss">${x.issues.map((i) => `<i>${esc(i.t)}</i>`).join('')}</span><button class="btn sm" data-act="open" data-id="${x.ours.id}">${icon('eye')} সেল দেখুন</button></div></div>`));
    if (st.tab === 'ok') ok.filter((x) => hit(x.old.client, x.ours.client)).forEach((x) => cards.push(`<div class="rc-row good"><div class="rc-pair">${oldBox(x.old)}<span class="rc-vs">${icon('check')}</span>${oursBox(x.ours)}</div></div>`));

    $('#rcOut').innerHTML = `
    <div class="rc-sum">
      <div><small>পুরনো সফটওয়্যার</small><b>${tk(R.oldSum)}</b><span>${R.oldCount}টা এন্ট্রি${R.fileTotal > R.oldCount ? ` (ফাইলে মোট ${R.fileTotal})` : ''}</span></div>
      <div><small>Sales Track</small><b>${tk(R.oursSum)}</b><span>${R.oursCount}টা সেল · জমা ${tk(R.oursPaid)}</span></div>
      <div class="${Math.abs(gap) <= 1 ? 'good' : 'bad'}"><small>পার্থক্য</small><b>${Math.abs(gap) <= 1 ? 'মিলে গেছে ✓' : (gap > 0 ? '+' : '−') + tk(Math.abs(gap)).slice(1)}</b><span>${Math.abs(gap) <= 1 ? 'মোট টাকা সমান' : gap > 0 ? 'পুরনোতে বেশি — Sales Track-এ এন্ট্রি মিস থাকতে পারে' : 'Sales Track-এ বেশি — পুরনোতে এন্ট্রি মিস থাকতে পারে'}</span></div>
      <div class="${R.missingHere.length + R.missingOld.length + diff.length ? 'bad' : 'good'}"><small>ধরা পড়া সমস্যা</small><b>${R.missingHere.length + R.missingOld.length + diff.length}টা</b><span>${dateFmt(R.from)}${R.to !== R.from ? ' – ' + dateFmt(R.to) : ''}</span></div>
    </div>
    ${R.noDate ? `<p class="small rc-warn">${R.noDate}টা লাইনে তারিখ পড়া যায়নি — সেগুলোও মেলানো হয়েছে, তারিখ কলামটা ঠিক আছে কি না দেখুন।</p>` : ''}
    <div class="card rc-res">
      <div class="rc-tools"><div class="rc-tabs">${tabs.map(([k, l, n, c]) => `<button type="button" data-act="tab" data-t="${k}" class="${st.tab === k ? 'on' : ''}">${l}<em class="${n ? c : ''}">${n}</em></button>`).join('')}</div>
        <div class="search">${icon('search')}<input id="rcQ" placeholder="নাম বা নাম্বার খুঁজুন" value="${esc(st.q)}"></div>
        <button class="btn sm" data-act="csv">${icon('download')} সমস্যার তালিকা (CSV)</button></div>
      <div class="rc-list">${cards.join('') || `<div class="rc-empty">${icon('checkCircle')}<b>${st.tab === 'ok' ? 'কিছু মেলেনি' : 'এখানে কোনো সমস্যা নেই'}</b><span>${st.tab === 'ok' ? '' : 'এই ভাগে সব ঠিক আছে'}</span></div>`}</div>
    </div>`;
    const qi = $('#rcQ'); qi.oninput = () => { st.q = qi.value; const p = qi.selectionStart; draw(); const n = $('#rcQ'); n.focus(); n.setSelectionRange(p, p); };
  }

  function csv() {
    const R = st.res; if (!R) return;
    const out = [['সমস্যা', 'পুরনো: তারিখ', 'পুরনো: ক্লায়েন্ট', 'পুরনো: টাকা', 'পুরনো: ফোন', 'পুরনো: রেফ', 'Sales Track: তারিখ', 'Sales Track: ক্লায়েন্ট', 'Sales Track: টাকা', 'Sales Track: টিম', 'বিস্তারিত']];
    R.missingHere.forEach((x) => out.push(['Sales Track-এ নেই', x.old.date, x.old.client, x.old.amount, x.old.phone, x.old.ref, '', '', '', '', x.client ? 'ক্লায়েন্ট আছে: ' + x.client.name : 'ক্লায়েন্টও নেই']));
    R.missingOld.forEach((s) => out.push(['পুরনোতে নেই', '', '', '', '', '', s.date, s.client || s.page, s.total, s.team, s.services]));
    R.matched.filter((x) => x.issues.length).forEach((x) => out.push(['পার্থক্য', x.old.date, x.old.client, x.old.amount, x.old.phone, x.old.ref, x.ours.date, x.ours.client || x.ours.page, x.ours.total, x.ours.team, x.issues.map((i) => i.t).join('; ')]));
    const txt = '\ufeff' + out.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
    a.download = `milano-${R.from}${R.to !== R.from ? '_' + R.to : ''}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
}

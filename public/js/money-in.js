// "টাকা কোথায় এলো" — today's (or a period's) received money grouped by account: bKash, DBBL, BRAC…
// Tap an account to see every payment in it.
import { get, put, esc, tk, toast, errToast } from './ui.js';

const RANGES = [['today', 'আজ'], ['yesterday', 'গতকাল'], ['7d', '৭ দিন'], ['month', 'এই মাস']];
// brand-ish colours + short marks; anything unknown gets a calm colour from its name
const BRANDS = [ // soft, Apple-like tints
  [/bkash|বিকাশ/i, '#F49AB9', 'bK'], [/nagad|নগদ/i, '#FFB88A', 'N'], [/rocket|রকেট/i, '#C7A6F2', 'R'], [/upay/i, '#86C9F2', 'U'],
  [/dutch|dbbl/i, '#86D4A2', 'DB'], [/brac/i, '#8FB4F5', 'BR'], [/city/i, '#FF9E97', 'CB'], [/islami|ibbl/i, '#7ED3A8', 'IB'],
  [/pubali|puball/i, '#A3AEF5', 'PB'], [/ebl|eastern/i, '#F7CF6E', 'EB'], [/sonali/i, '#EBCB7A', 'SB'], [/cash|নগদ টাকা|ক্যাশ/i, '#9ED9B5', 'CA'],
  [/bank|ব্যাংক/i, '#B4BFCD', 'BT'], [/card|visa|master/i, '#AEB6C4', 'CD'],
];
const PALETTE = ['#8FCBF0', '#B0A8F2', '#8ED8D2', '#F7C98A', '#F2A8CF', '#B8DC8E'];
function brand(name) {
  const b = BRANDS.find(([re]) => re.test(name));
  if (b) return { color: b[1], mark: b[2] };
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { color: PALETTE[h % PALETTE.length], mark: name.replace(/[^A-Za-zঀ-৿]/g, '').slice(0, 2).toUpperCase() || '•' };
}

export function moneyInShell() {
  return `<section class="mx" id="moneyIn">
    <div class="mx-head"><div><h3>টাকা কোথায় এলো</h3><p>অ্যাকাউন্ট অনুযায়ী পেমেন্ট</p></div>
      <div class="mx-seg">${RANGES.map(([k, l]) => `<button data-mir="${k}">${l}</button>`).join('')}<i class="mx-thumb"></i></div></div>
    <div class="mx-body"><div class="mx-skel"></div></div></section>`;
}

const fmtTk = (n) => '৳' + Math.round(n).toLocaleString('en-IN');
export function wireMoneyIn(root) {
  const box = root.querySelector('#moneyIn'); if (!box) return;
  let range = localStorage.getItem('mst.miRange') || 'today';
  let openKey = null;
  const seg = () => {
    const btns = [...box.querySelectorAll('[data-mir]')]; const on = btns.find((b) => b.dataset.mir === range) || btns[0];
    btns.forEach((b) => b.classList.toggle('on', b === on));
    const th = box.querySelector('.mx-thumb'); th.style.width = on.offsetWidth + 'px'; th.style.transform = `translateX(${on.offsetLeft - 3}px)`;
  };
  const draw = async () => {
    seg();
    const body = box.querySelector('.mx-body');
    let d; try { d = await get('/api/money-in?range=' + range); } catch (e) { body.innerHTML = `<div class="mx-empty">${esc(e.message)}</div>`; return; }
    if (!d.count) { body.innerHTML = `<div class="mx-empty"><b>${fmtTk(0)}</b>${range === 'today' ? 'আজ এখনো কোনো পেমেন্ট আসেনি' : 'এই সময়ে কোনো পেমেন্ট নেই'}</div>`; return; }
    // one calm colour family (brand orange → light), biggest account darkest
    const ramp = (i, n) => `hsl(22 ${92 - i * 6}% ${54 + (n > 1 ? (i / (n - 1)) * 30 : 0)}%)`;
    const rows = d.methods.map((g, i, all) => ({ ...g, ...brand(g.method), color: ramp(i, all.length), pct: g.total / d.total }));
    // donut: conic segments with tiny gaps
    let acc = 0; const gap = rows.length > 1 ? 0.6 : 0;
    const stops = rows.map((r) => { const a0 = acc * 360 + gap; acc += r.pct; const a1 = acc * 360 - gap; return `${r.color} ${a0}deg ${a1}deg, transparent ${a1}deg ${acc * 360 + gap}deg`; }).join(', ');
    const label = RANGES.find(([k]) => k === range)[1];
    body.innerHTML = `
      <div class="mx-grid">
        <div class="mx-sum">
          <div class="mx-ring" style="background:conic-gradient(${stops})"><div><small>${label}</small><b>${fmtTk(d.total)}</b><span>${d.count}টা পেমেন্ট</span></div></div>
          <ul class="mx-legend">${rows.slice(0, 6).map((r) => `<li><i style="background:${r.color}"></i><span>${esc(r.method)}</span><em>${Math.round(r.pct * 100)}%</em></li>`).join('')}</ul>
        </div>
        <div class="mx-list">${rows.map((r) => `
          <div class="mx-row ${openKey === r.method ? 'open' : ''}" data-mim="${esc(r.method)}">
            <button class="mx-main" type="button">
              <span class="mx-ic ${d.logos[r.method] ? 'img' : ''}" style="--c:${r.color}" ${d.canEdit ? `data-logo="${esc(r.method)}" title="ছবি বসাতে চাপুন"` : ''}>${d.logos[r.method] ? `<img src="${esc(d.logos[r.method])}" alt="">` : esc(r.mark)}${d.canEdit ? '<u></u>' : ''}</span>
              <span class="mx-name"><b>${esc(r.method)}</b><small>${r.count}টা পেমেন্ট · ${Math.round(r.pct * 100)}%</small><i class="mx-share"><i style="width:${Math.max(3, r.pct * 100)}%;background:${r.color}"></i></i></span>
              <span class="mx-amt">${fmtTk(r.total)}</span>
              <svg class="mx-chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>
            </button>
            <div class="mx-pays"><div>${r.payments.map((p) => `<a class="mx-pay" data-act="openSale" data-id="${p.saleId}">
                <span class="mx-who"><b>${esc(p.client)}</b><small>${esc(p.team)}${p.trxId ? ` · ${esc(p.trxId)}` : ''}</small></span>
                <span class="mx-right"><b>${fmtTk(p.amount)}</b><small>${range === 'today' || range === 'yesterday' ? esc(p.time || '') : esc(p.date.slice(8) + '/' + p.date.slice(5, 7))}${p.verified ? '' : ' · <em>ভেরিফাই বাকি</em>'}</small></span></a>`).join('')}</div></div>
          </div>`).join('')}</div>
      </div>`;
  };
  box.addEventListener('click', (e) => {
    const r = e.target.closest('[data-mir]');
    if (r) { range = r.dataset.mir; localStorage.setItem('mst.miRange', range); openKey = null; draw(); return; }
    const lg = e.target.closest('[data-logo]');
    if (lg) { e.stopPropagation(); pickLogo(lg.dataset.logo, !!lg.querySelector('img')); return; }
    const m = e.target.closest('.mx-main');
    if (m) {
      const row = m.closest('[data-mim]'); const k = row.dataset.mim;
      box.querySelectorAll('.mx-row.open').forEach((x) => { if (x !== row) x.classList.remove('open'); });
      row.classList.toggle('open'); openKey = row.classList.contains('open') ? k : null;
    }
  });
  // CEO: tap an account icon → choose a picture (or remove it)
  const pickLogo = (method, has) => {
    if (has && confirm(`${method}-এর ছবি সরিয়ে দেবেন? (বাতিল চাপলে নতুন ছবি বাছাই করতে পারবেন)`)) {
      put('/api/method-logo', { method, url: '' }).then(() => { toast('ছবি সরানো হয়েছে', 'ok'); draw(); }).catch(errToast); return;
    }
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      try { toast('ছবি আপলোড হচ্ছে…'); const url = await squareLogo(f); await put('/api/method-logo', { method, url }); toast(`${method}-এর আইকন বসানো হয়েছে`, 'ok'); draw(); } catch (err) { errToast(err); }
    };
    inp.click();
  };
  addEventListener('resize', () => { if (box.isConnected) seg(); });
  const onFeed = () => { if (!box.isConnected) return removeEventListener('mst:feed', onFeed); draw(); };
  addEventListener('mst:feed', onFeed);
  draw();
}

// any logo → 160×160 square PNG (centred, transparent edges kept)
async function squareLogo(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('ছবিটা খোলা যায়নি')); i.src = URL.createObjectURL(file); });
  const S = 160; const c = document.createElement('canvas'); c.width = S; c.height = S;
  const k = Math.min(S / img.width, S / img.height); const w = img.width * k; const h = img.height * k;
  c.getContext('2d').drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
  return c.toDataURL('image/png');
}

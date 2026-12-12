// "টাকা কোথায় এলো" — today's (or a period's) received money grouped by account: bKash, DBBL, BRAC…
// Tap an account to see every payment in it.
import { get, esc, tk } from './ui.js';

const RANGES = [['today', 'আজ'], ['yesterday', 'গতকাল'], ['7d', '৭ দিন'], ['month', 'এই মাস']];
// brand-ish colours + short marks; anything unknown gets a calm colour from its name
const BRANDS = [
  [/bkash|বিকাশ/i, '#E2136E', 'bK'], [/nagad|নগদ/i, '#F15A22', 'N'], [/rocket|রকেট/i, '#8C3494', 'R'], [/upay/i, '#00A0E3', 'U'],
  [/dutch|dbbl/i, '#00703C', 'DB'], [/brac/i, '#0B4EA2', 'BR'], [/city/i, '#D6202A', 'CB'], [/islami|ibbl/i, '#0F7A3D', 'IB'],
  [/pubali/i, '#1D4E89', 'PB'], [/ebl|eastern/i, '#F28C00', 'EB'], [/sonali/i, '#D4A017', 'SB'], [/cash|নগদ টাকা|ক্যাশ/i, '#16A34A', 'CA'],
  [/bank|ব্যাংক/i, '#475569', 'BT'], [/card|visa|master/i, '#1E293B', 'CD'],
];
const PALETTE = ['#0EA5E9', '#6366F1', '#14B8A6', '#F59E0B', '#EC4899', '#84CC16'];
function brand(name) {
  const b = BRANDS.find(([re]) => re.test(name));
  if (b) return { color: b[1], mark: b[2] };
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { color: PALETTE[h % PALETTE.length], mark: name.replace(/[^A-Za-zঀ-৿]/g, '').slice(0, 2).toUpperCase() || '•' };
}

export function moneyInShell() {
  return `<div class="card mi" id="moneyIn"><div class="mi-head"><div><h3>টাকা কোথায় এলো</h3><small>কোন অ্যাকাউন্টে কত পেমেন্ট</small></div>
    <div class="mi-tabs">${RANGES.map(([k, l]) => `<button data-mir="${k}">${l}</button>`).join('')}</div></div><div class="mi-body"><div class="mi-skel"></div></div></div>`;
}

export function wireMoneyIn(root) {
  const box = root.querySelector('#moneyIn'); if (!box) return;
  let range = localStorage.getItem('mst.miRange') || 'today';
  const open = new Set();
  const draw = async () => {
    box.querySelectorAll('[data-mir]').forEach((b) => b.classList.toggle('on', b.dataset.mir === range));
    const body = box.querySelector('.mi-body');
    let d; try { d = await get('/api/money-in?range=' + range); } catch (e) { body.innerHTML = `<div class="mi-empty">${esc(e.message)}</div>`; return; }
    if (!d.count) { body.innerHTML = `<div class="mi-empty">${range === 'today' ? 'আজ এখনো কোনো পেমেন্ট আসেনি' : 'এই সময়ে কোনো পেমেন্ট নেই'}</div>`; return; }
    const rows = d.methods.map((g) => ({ ...g, ...brand(g.method), pct: g.total / d.total }));
    body.innerHTML = `
      <div class="mi-total"><small>${RANGES.find(([k]) => k === range)[1]} মোট এসেছে</small><b>${tk(d.total)}</b><span>${d.count}টা পেমেন্ট · ${rows.length}টা অ্যাকাউন্টে</span>
      <div class="mi-bar">${rows.map((r) => `<i style="flex:${r.total};background:${r.color}" title="${esc(r.method)} ${Math.round(r.pct * 100)}%"></i>`).join('')}</div></div>
      <div class="mi-list">${rows.map((r) => `
        <div class="mi-row ${open.has(r.method) ? 'open' : ''}" data-mim="${esc(r.method)}" style="--c:${r.color}">
          <button class="mi-main" type="button">
            <span class="mi-mark">${esc(r.mark)}</span>
            <span class="mi-name"><b>${esc(r.method)}</b><small>${r.count}টা পেমেন্ট · ${Math.round(r.pct * 100)}%</small></span>
            <span class="mi-amt">${tk(r.total)}</span>
            <svg class="mi-chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>
          </button>
          <div class="mi-pays">${r.payments.map((p) => `<a class="mi-pay" data-act="openSale" data-id="${p.saleId}">
              <span class="mi-when">${range === 'today' || range === 'yesterday' ? esc(p.time || '') : esc(p.date.slice(8) + '/' + p.date.slice(5, 7))}</span>
              <span class="mi-who"><b>${esc(p.client)}</b><small>${esc(p.team)}${p.trxId ? ` · ${esc(p.trxId)}` : ''}</small></span>
              <span class="mi-pamt">+${tk(p.amount)}${p.verified ? '' : '<i title="ভেরিফাই বাকি"></i>'}</span></a>`).join('')}</div>
        </div>`).join('')}</div>`;
  };
  box.addEventListener('click', (e) => {
    const r = e.target.closest('[data-mir]');
    if (r) { range = r.dataset.mir; localStorage.setItem('mst.miRange', range); open.clear(); draw(); return; }
    const m = e.target.closest('.mi-main');
    if (m) { const row = m.closest('[data-mim]'); const k = row.dataset.mim; if (open.has(k)) open.delete(k); else open.add(k); row.classList.toggle('open'); }
  });
  draw();
}

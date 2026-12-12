// Live notifications at the bottom: someone adds an invoice or a payment → a small card slides in.
import { S, get, esc } from './ui.js';
import { openSaleDrawer } from './pages/sales.js';

const fmt = (n) => '৳' + Math.round(n || 0).toLocaleString('en-IN');
let since = null; let timer = null; let wrap = null;

function host() {
  if (wrap && wrap.isConnected) return wrap;
  wrap = document.createElement('div'); wrap.className = 'lf-stack'; document.body.appendChild(wrap);
  wrap.addEventListener('click', (e) => {
    const card = e.target.closest('.lf-card'); if (!card) return;
    if (e.target.closest('.lf-x')) return dismiss(card);
    dismiss(card); openSaleDrawer(card.dataset.id);
  });
  return wrap;
}
function dismiss(card) { card.classList.add('out'); setTimeout(() => card.remove(), 260); }

function show(ev) {
  const w = host();
  const isSale = ev.kind === 'sale';
  const card = document.createElement('div');
  card.className = 'lf-card'; card.dataset.id = ev.saleId;
  card.style.setProperty('--tc', ev.teamColor || '#FF5C00');
  card.innerHTML = `
    <span class="lf-ic ${isSale ? 'sale' : 'pay'}">${isSale
      ? '<svg viewBox="0 0 24 24"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h3"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M12 19V5M5 12l7 7 7-7"/></svg>'}</span>
    <div class="lf-txt">
      <div class="lf-top"><b>${isSale ? 'নতুন ইনভয়েস' : 'পেমেন্ট এলো'}</b><small>এইমাত্র</small></div>
      <p><i></i>${esc(ev.team.replace(/^Team\s+/i, ''))}${ev.client ? ` · ${esc(ev.client)}` : ''}</p>
      <small class="lf-sub">${isSale ? `${esc(ev.service || '')}${ev.paid ? ` · পেইড ${fmt(ev.paid)}` : ' · এখনো বাকি'}` : `${esc(ev.method)}${ev.by ? ` · ${esc(ev.by)}` : ''}`}</small>
    </div>
    <div class="lf-amt">${isSale ? '' : '+'}${fmt(ev.amount)}</div>
    <button class="lf-x" aria-label="বন্ধ">×</button>
    <span class="lf-bar"></span>`;
  w.appendChild(card);
  while (w.children.length > 3) w.firstElementChild.remove();
  let t = setTimeout(() => dismiss(card), 7000);
  card.addEventListener('mouseenter', () => { clearTimeout(t); card.classList.add('hold'); });
  card.addEventListener('mouseleave', () => { card.classList.remove('hold'); t = setTimeout(() => dismiss(card), 3000); });
  if (navigator.vibrate) try { navigator.vibrate(30); } catch { /* ignore */ }
}

async function poll() {
  if (!S.user || document.hidden) return;
  try {
    const r = await get('/api/feed' + (since ? '?since=' + encodeURIComponent(since) : ''));
    if (since) r.events.forEach((ev, i) => setTimeout(() => show(ev), i * 450));
    if (since && r.events.length) window.dispatchEvent(new Event('mst:feed')); // money-in card refreshes itself
    since = r.now;
  } catch { /* offline — try next time */ }
}
export function startLiveFeed() {
  if (timer) return;
  poll(); timer = setInterval(poll, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
}
export function stopLiveFeed() { clearInterval(timer); timer = null; since = null; }
// for trying the look: window.__lfDemo()
window.__lfDemo = () => show({ kind: 'sale', saleId: '', team: 'Team Beta', teamColor: '#2563EB', client: 'Rakib Fashion', amount: 3000, paid: 3000, service: 'Page Makeover' });

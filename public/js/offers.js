// Offers: shared pieces — live numbers cache, countdown, the live board, poster pop-up and the celebration.
import { S, get, esc, tk, icon, ibox, rankBadge } from './ui.js';

let skew = 0; // server clock − device clock
const nowMs = () => Date.now() + skew;
const cache = new Map(); // id → {at, data, p}
export async function getLive(id, maxAge = 12000) {
  const c = cache.get(id);
  if (c && c.data && Date.now() - c.at < maxAge) return c.data;
  if (c && c.p) return c.p;
  const p = get(`/api/offers/${id}/live`).then((d) => { skew = Date.parse(d.now) - Date.now(); cache.set(id, { at: Date.now(), data: d }); return d; })
    .catch((e) => { cache.delete(id); throw e; });
  cache.set(id, { ...(c || {}), p });
  return p;
}
export const dropLive = (id) => cache.delete(id);

export const lakh = (n) => {
  n = Math.round(n || 0);
  if (Math.abs(n) >= 100000) return '৳' + (n / 100000).toFixed(n % 100000 === 0 ? 0 : 2).replace(/\.?0+$/, '') + ' লাখ';
  if (Math.abs(n) >= 1000) return '৳' + (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1).replace(/\.0$/, '') + 'K';
  return tk(n);
};
const two = (n) => String(n).padStart(2, '0');
export function splitTime(ms) {
  ms = Math.max(0, ms); const s = Math.floor(ms / 1000);
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
}
export const dhakaTime = (iso) => { const d = new Date(Date.parse(iso) + 6 * 36e5); const h = d.getUTCHours(); const m = d.getUTCMinutes(); return `${d.getUTCDate()} ${['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্ট', 'অক্টো', 'নভে', 'ডিসে'][d.getUTCMonth()]}, ${h % 12 || 12}:${two(m)} ${h < 12 ? 'AM' : 'PM'}`; };
export const stateOf = (o) => { const t = nowMs(); return o.cancelled ? 'cancelled' : t < Date.parse(o.startAt) ? 'upcoming' : t >= Date.parse(o.endAt) ? 'ended' : 'live'; };

// <div data-cd="endISO" data-cd-start="startISO"> → ticking HH:MM:SS boxes
export function countdownHtml(o, big = false) {
  return `<div class="of-cd ${big ? 'big' : ''}" data-cd-start="${o.startAt}" data-cd-end="${o.endAt}"><small class="of-cd-l"></small><div class="of-cd-n"></div></div>`;
}
function paintCd(el) {
  const st = Date.parse(el.dataset.cdStart); const en = Date.parse(el.dataset.cdEnd); const t = nowMs();
  const lab = el.querySelector('.of-cd-l'); const n = el.querySelector('.of-cd-n');
  if (t >= en) { el.classList.add('done'); lab.textContent = 'অফার শেষ'; n.innerHTML = '<b class="of-cd-over">সময় শেষ</b>'; return false; }
  const up = t < st; const x = splitTime(up ? st - t : en - t);
  lab.textContent = up ? 'শুরু হতে বাকি' : 'শেষ হতে বাকি';
  const box = (v, l) => `<span><b>${two(v)}</b><i>${l}</i></span>`;
  n.innerHTML = (x.d ? box(x.d, 'দিন') : '') + box(x.h, 'ঘণ্টা') + box(x.m, 'মিনিট') + box(x.s, 'সেকেন্ড');
  el.classList.toggle('hot', !up && en - t < 3 * 36e5);
  return true;
}
let cdTimer = null;
export function startCountdowns() {
  const tick = () => { const els = document.querySelectorAll('[data-cd-end]'); if (!els.length) { clearInterval(cdTimer); cdTimer = null; return; } els.forEach(paintCd); };
  tick(); if (!cdTimer) cdTimer = setInterval(tick, 1000);
}

// ---------- the live board (dashboard widget + offer page) ----------
const tierMarks = (tiers, max) => tiers.map(([at, b]) => `<i class="of-mark" style="left:${Math.min(100, (at / max) * 100)}%"><em>${lakh(at)}</em><u>+${tk(b)}</u></i>`).join('');
export function boardHtml(o, L, { compact = false } = {}) {
  const R = L.rules; const opt = L.option;
  const aMax = Math.max(R.A.tiers[R.A.tiers.length - 1][0] * 1.15, L.combined * 1.08, 1);
  const bTop = R.B.tiers[R.B.tiers.length - 1][0];
  const bMax = Math.max(bTop * 1.2, ...L.teams.map((t) => t.sales * 1.08), 1);
  const showA = opt !== 'B'; const showB = opt !== 'A';
  const myTeam = S.user && S.user.teamId;
  const united = showA ? `<div class="of-unit ${opt === 'A' ? 'chosen' : ''}">
      <div class="of-unit-h"><div><small>${opt === 'A' ? `${icon('checkCircle', 'ico xs')} Option A · United` : 'Option A · চার টিম মিলে'}</small><b>${tk(L.combined)}</b></div>
        <div class="of-bonus"><small>বোনাস</small><b>${tk(L.A.bonus)}</b></div></div>
      <div class="of-track"><div class="of-fill" style="width:${Math.min(100, (L.combined / aMax) * 100)}%"></div>${tierMarks(R.A.tiers, aMax)}</div>
      <p class="of-next">${L.A.next ? `${icon('target', 'ico xs')} আর <b>${tk(L.A.need)}</b> হলে বোনাস <b>${tk(L.A.next.bonus)}</b>` : ''}</p>
    </div>` : '';
  const race = showB ? `<div class="of-race ${opt === 'B' ? 'chosen' : ''}">
      <div class="of-race-h"><small>${opt === 'B' ? `${icon('checkCircle', 'ico xs')} Option B · টিম আলাদা` : 'Option B · টিম আলাদা'}</small>${L.leader ? `<span class="of-lead">${icon('crown', 'ico xs')} এগিয়ে: ${esc((L.teams.find((t) => t._id === L.leader) || {}).name || '')}</span>` : ''}</div>
      ${L.teams.map((t, i) => `<div class="of-lane ${t._id === myTeam ? 'me' : ''}" style="--c:${t.color}">
        <span class="of-rank">${t.sales > 0 ? rankBadge(i) : '<span class="rkb">–</span>'}</span>
        <div class="of-lane-b"><div class="of-lane-t"><b>${esc(t.name.replace(/^Team\s+/i, ''))}</b><span>${tk(t.sales)}${t.b.bonus ? ` · <em>+${tk(t.b.bonus)}</em>` : ''}</span></div>
          <div class="of-track sm"><div class="of-fill" style="width:${Math.min(100, (t.sales / bMax) * 100)}%"></div>${tierMarks(R.B.tiers, bMax)}</div>
          ${compact ? '' : `<small class="of-lane-n">${t.b.next ? `আর ${tk(t.b.need)} → ${tk(t.b.next.bonus)}` : ''}${t.newClients ? ` · ${t.newClients} নতুন ক্লায়েন্ট` : ''}</small>`}
        </div></div>`).join('')}
    </div>` : '';
  const stats = `<div class="of-stats">
      <div>${ibox('phone', '#16A34A')}<b>${L.leads.valid}</b><small>লিড${L.leads.withLink ? ` · ${L.leads.withLink} লিংকসহ` : ''}</small></div>
      <div>${ibox('chat', '#2563EB')}<b>${L.followups.valid}${L.followups.pending ? `<em>+${L.followups.pending}</em>` : ''}</b><small>ফলো-আপ${L.followups.pending ? ' (যাচাই বাকি)' : ''}</small></div>
      <div>${ibox('userPlus', '#9333EA')}<b>${L.newClients.count}</b><small>নতুন পেইড ক্লায়েন্ট</small></div>
      <div>${ibox('award', '#D97706')}<b>${L.bonus.sales != null ? tk(L.bonus.sales) : '—'}</b><small>সেলস বোনাস</small></div>
    </div>`;
  return `${opt ? '' : `<div class="of-pick-note">${icon('alert', 'ico xs')} টিমগুলো এখনো Option A/B বাছাই করেনি — দুটোর হিসাবই দেখানো হচ্ছে</div>`}
    <div class="of-board ${showA && showB ? 'both' : ''}">${united}${race}</div>${stats}`;
}

export function widgetHtml(o, L) {
  return `<div class="of-widget ${L.state}">
    <div class="of-w-head">
      <a href="#/offers/${o._id}" class="of-w-title"><span class="of-live-dot"></span><div><small>${L.state === 'live' ? 'LIVE চ্যালেঞ্জ' : L.state === 'ended' ? 'চ্যালেঞ্জ শেষ' : 'আসছে'}</small><b>${esc(o.title)}</b></div></a>
      ${countdownHtml(o)}
    </div>
    ${boardHtml(o, L, { compact: true })}
    <a class="of-w-more" href="#/offers/${o._id}">বিস্তারিত, নিয়ম ও আমার ইনসেনটিভ →</a>
  </div>`;
}

// Dashboard slot: draws now, refreshes every 30s while visible
export async function mountOfferWidget(slot) {
  const brief = S.liveOffer; if (!brief || !slot) return;
  const draw = async (fresh) => {
    try {
      if (fresh) dropLive(brief._id);
      const L = await getLive(brief._id);
      if (!slot.isConnected) return;
      slot.innerHTML = widgetHtml(brief, L); startCountdowns(); checkCelebrate(brief, L);
    } catch { /* ignore */ }
  };
  await draw();
  const t = setInterval(() => { if (!slot.isConnected) return clearInterval(t); if (!document.hidden) draw(true); }, 30000);
}

// ---------- poster pop-up: once per login session ----------
export function showOfferPopup(force = false) {
  const o = S.liveOffer; if (!o) return;
  const k = 'mst.offerPop.' + o._id;
  if (!force && sessionStorage.getItem(k)) return;
  sessionStorage.setItem(k, '1');
  const ov = document.createElement('div');
  ov.className = 'overlay of-pop-ov';
  ov.innerHTML = `<div class="of-pop" role="dialog" aria-label="${esc(o.title)}">
      <button class="of-pop-x" aria-label="বন্ধ">${icon('x')}</button>
      <a href="#/offers/${o._id}" class="of-pop-img">${o.poster ? `<img src="${esc(o.poster)}" alt="${esc(o.title)}">` : `<div class="of-pop-ph">${icon('gift', 'ico xl')}<b>${esc(o.title)}</b></div>`}</a>
      <div class="of-pop-foot">${countdownHtml(o)}<a class="btn primary" href="#/offers/${o._id}">চ্যালেঞ্জ দেখুন →</a></div>
    </div>`;
  const close = () => { ov.remove(); if (pendingCeleb) { const [m, c] = pendingCeleb; pendingCeleb = null; setTimeout(() => celebrate(m, c), 250); } };
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('.of-pop-x')) { e.preventDefault(); close(); } else if (e.target.closest('a[href^="#/offers"]')) setTimeout(close, 300); });
  document.body.appendChild(ov); startCountdowns();
}

// ---------- celebrations ----------
function milestones(L) {
  const out = [];
  const R = L.rules;
  if (L.option !== 'B') {
    R.A.tiers.forEach(([at, b]) => { if (L.combined >= at) out.push({ key: 'A' + at, big: true, title: `${lakh(at)} ছুঁয়েছে!`, text: `চার টিম মিলে ${tk(L.combined)} — United বোনাস ${tk(b)} আনলক` }); });
    const last = R.A.tiers[R.A.tiers.length - 1];
    if (last && L.combined >= last[0] + 50000) { const k = Math.floor((L.combined - last[0]) / 50000); out.push({ key: 'A+' + k, big: true, title: `${lakh(last[0] + k * 50000)} পার!`, text: `United বোনাস এখন ${tk(L.A.bonus)}` }); }
  }
  if (L.option !== 'A') {
    L.teams.forEach((t) => {
      R.B.tiers.forEach(([at, b]) => { if (t.sales >= at) out.push({ key: 'B' + t._id + at, big: at >= R.B.tiers[R.B.tiers.length - 1][0], title: `${t.name} — ${lakh(at)}!`, text: `টিম বোনাস ${tk(b)} আনলক`, color: t.color }); });
    });
  }
  return out;
}
export function checkCelebrate(o, L) {
  if (!L || L.state === 'upcoming') return;
  const k = 'mst.celeb.' + o._id;
  let seen; try { seen = new Set(JSON.parse(localStorage.getItem(k) || '[]')); } catch { seen = new Set(); }
  const all = milestones(L); const fresh = all.filter((m) => !seen.has(m.key));
  if (!fresh.length) return;
  all.forEach((m) => seen.add(m.key));
  try { localStorage.setItem(k, JSON.stringify([...seen])); } catch { /* ignore */ }
  if (L.state === 'ended' && !S._celebEnded) return; // late visitors don't get a flood after the end
  celebrate(fresh[fresh.length - 1], fresh.length);
}

let pendingCeleb = null;
export function celebrate(m, count = 1) {
  if (document.querySelector('.of-celeb')) return;
  if (document.querySelector('.of-pop-ov')) { pendingCeleb = [m, count]; return; } // after the poster is closed
  const wrap = document.createElement('div');
  wrap.className = 'of-celeb';
  wrap.innerHTML = `<canvas></canvas><div class="of-celeb-card" style="${m.color ? `--c:${m.color}` : ''}"><div class="of-celeb-ic">${icon('award')}</div><h2>${esc(m.title)}</h2><p>${esc(m.text)}</p>${count > 1 ? `<small>আরও ${count - 1}টা মাইলস্টোন পার হয়েছে</small>` : ''}<button class="btn primary">দারুণ!</button></div>`;
  document.body.appendChild(wrap);
  if (navigator.vibrate) try { navigator.vibrate([80, 60, 120]); } catch { /* ignore */ }
  const cv = wrap.querySelector('canvas'); const ctx = cv.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
  size(); addEventListener('resize', size);
  const colors = ['#FF5C00', '#FFB020', '#16A34A', '#2563EB', '#DB2777', '#9333EA', '#FACC15', '#06B6D4'];
  const parts = [];
  const confetti = (n) => { for (let i = 0; i < n; i++) parts.push({ k: 'c', x: Math.random() * cv.width, y: -20 * dpr - Math.random() * cv.height * 0.5, vx: (Math.random() - 0.5) * 3 * dpr, vy: (2 + Math.random() * 3) * dpr, r: (5 + Math.random() * 6) * dpr, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, c: colors[i % colors.length], life: 1 }); };
  const burst = () => {
    const x = (0.15 + Math.random() * 0.7) * cv.width; const y = (0.12 + Math.random() * 0.4) * cv.height; const c = colors[Math.floor(Math.random() * colors.length)];
    for (let i = 0; i < 70; i++) { const ang = (Math.PI * 2 * i) / 70; const sp = (2 + Math.random() * 4.5) * dpr; parts.push({ k: 'f', x, y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: 2.4 * dpr, c, life: 1 }); }
  };
  confetti(m.big ? 220 : 140); burst(); burst();
  let frames = 0; let raf;
  const step = () => {
    frames++;
    if (frames % 28 === 0 && frames < 260) burst();
    if (frames === 90 && m.big) confetti(120);
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      if (p.k === 'c') { p.x += p.vx; p.y += p.vy; p.a += p.va; p.vx *= 0.995; if (p.y > cv.height + 30) { parts.splice(i, 1); continue; }
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); ctx.restore();
      } else { p.x += p.vx; p.y += p.vy; p.vy += 0.06 * dpr; p.vx *= 0.985; p.life -= 0.013; if (p.life <= 0) { parts.splice(i, 1); continue; }
        ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
    }
    if (parts.length || frames < 300) raf = requestAnimationFrame(step); else close();
  };
  const close = () => { cancelAnimationFrame(raf); removeEventListener('resize', size); wrap.classList.add('out'); setTimeout(() => wrap.remove(), 300); };
  wrap.querySelector('button').onclick = close;
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target === cv) close(); });
  raf = requestAnimationFrame(step);
  setTimeout(() => { if (wrap.isConnected) close(); }, 9000);
}

// Background watcher: celebrations reach everyone, whatever page they are on.
let watchT = null;
export function startOfferWatcher() {
  if (watchT) return;
  let n = 0;
  const run = async () => {
    if (!S.user || document.hidden) return;
    if (!S.liveOffer) { // an offer may start while the app is open
      if (n++ % 4) return;
      try { const c = await get('/api/offers/current'); if (c) { S.liveOffer = { _id: c._id, title: c.title, endAt: c.endAt, startAt: c.startAt, poster: c.poster }; markNav(); showOfferPopup(); } } catch { /* ignore */ }
      return;
    }
    const o = S.liveOffer;
    try {
      const L = await getLive(o._id, 20000); checkCelebrate(o, L);
      if (L.state === 'ended') { S.liveOffer = null; markNav(); }
    } catch { /* ignore */ }
  };
  run(); watchT = setInterval(run, 30000);
}

export function markNav() {
  document.querySelectorAll('[data-nav="offers"]').forEach((a) => {
    a.classList.toggle('nav-live', !!S.liveOffer);
    let pill = a.querySelector('.live-pill');
    if (S.liveOffer && !pill) { pill = document.createElement('span'); pill.className = 'live-pill'; pill.textContent = 'LIVE'; a.appendChild(pill); }
    if (!S.liveOffer && pill) pill.remove();
  });
}
export function flushCeleb() {
  if (!pendingCeleb || document.querySelector('.of-pop-ov')) return;
  const [m, c] = pendingCeleb; pendingCeleb = null; setTimeout(() => celebrate(m, c), 400);
}

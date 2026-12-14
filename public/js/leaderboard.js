// Team leaderboard: small glossy "race" card shown in the sidebar (desktop)
// and at the top of the dashboard (mobile). Every login sees it.
import { S, get, esc, tk, modal, icon } from './ui.js';
import { getLang } from './i18n.js';

const T = {
  bn: {
    title: 'টিম রেস', live: 'লাইভ', tap: 'পুরো র‍্যাংকিং দেখুন', none: 'টিম রেস — এখনো কেউ লিডে নেই', winner: 'উইনার', lead: (d) => `🔥 ${d} দিন ধরে ১ নম্বরে`, leadToday: '⚡ আজই ১ নম্বরে উঠেছে',
    empty: 'এই মাসে এখনো সেল নেই — প্রথম সেলটা দিয়েই লিড নিন!', you: 'আপনি', history: 'লিডের ইতিহাস', d: 'দিন',
    ranks: ['১ম', '২য়', '৩য়', '৪র্থ', '৫ম', '৬ষ্ঠ', '৭ম', '৮ম'], share: 'মোট সেলের ভাগ',
  },
  en: {
    title: 'Team Race', live: 'LIVE', tap: 'See full ranking', none: 'Team Race — no leader yet', winner: 'WINNER', lead: (d) => `🔥 #1 for ${d} day${d > 1 ? 's' : ''}`, leadToday: '⚡ Took #1 today',
    empty: 'No sales yet this month — first sale takes the lead!', you: 'You', history: 'Lead history', d: 'd',
    ranks: ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'], share: 'share of total sales',
  },
};
const bnNum = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);

let cache = { key: '', at: 0, p: null };
function load() {
  const key = S.month;
  if (cache.p && cache.key === key && Date.now() - cache.at < 30000) return cache.p;
  const p = get('/api/leaderboard?month=' + encodeURIComponent(key));
  cache = { key, at: Date.now(), p };
  p.catch(() => { cache.at = 0; });
  return p;
}
export function refreshLeaderboard() { cache.at = 0; }

// Glossy race card (opens from the sidebar pill). Icons are clean SVG instead of emoji; amounts for everyone.
const stripEmoji = (x) => String(x).replace(/^[^\p{L}\p{N}#]+/u, '');
function html(d, compact) {
  const L = getLang() === 'en' ? 'en' : 'bn';
  const t = T[L]; const n = (x) => (L === 'bn' ? bnNum(x) : String(x));
  const lead = d.leader;
  const hero = lead ? `
    <div class="lb-hero" style="--tc:${esc(lead.color)}">
      <div class="lb-crown">${icon('trophy')}</div>
      <div class="grow" style="min-width:0">
        <div class="lb-badge">${t.winner}</div>
        <div class="lb-team">${esc(lead.name)}</div>
        <div class="lb-streak">${icon(lead.days > 1 ? 'spark' : 'arrowUp', 'ico')}${stripEmoji(lead.days > 1 ? t.lead(n(lead.days)) : t.leadToday)}</div>
      </div>
      ${d.total != null ? `<div class="lb-total"><small>${L === 'bn' ? 'মোট সেল' : 'Total'}</small><b class="num">${tk(d.total)}</b></div>` : ''}
    </div>` : `<div class="lb-empty">${t.empty}</div>`;
  const list = compact ? d.rows.filter((r) => r.rank <= 3 || r.teamId === d.mine) : d.rows;
  const rows = list.map((r) => `
    <div class="lb-row ${r.rank === 1 && lead ? 'first' : ''} ${d.mine && r.teamId === d.mine ? 'mine' : ''}" style="--tc:${esc(r.color)}">
      <span class="lb-rank r${r.rank <= 3 && r.pct > 0 ? r.rank : 0}">${n(r.rank)}</span>
      <span class="lb-name">${esc(r.name.replace(/^Team\s+/i, ''))}${d.mine && r.teamId === d.mine ? `<em>${t.you}</em>` : ''}</span>
      <span class="lb-pct" data-v="${Math.round(r.pct)}">${n(Math.round(r.pct))}%</span>
      ${r.move > 0 ? `<span class="lb-mv up">▲${n(r.move)}</span>` : r.move < 0 ? `<span class="lb-mv down">▼${n(-r.move)}</span>` : '<span class="lb-mv"></span>'}
      <span class="lb-bar"><i style="width:${Math.max(r.pct > 0 ? 4 : 0, Math.min(100, r.pct))}%"></i></span>
      ${r.sales != null && !compact ? `<span class="lb-amt num">${tk(r.sales)}</span>` : ''}
    </div>`).join('');
  const hist = (d.history || []).length > 1 ? `
    <div class="lb-hist"><span>${t.history}</span>${d.history.slice(compact ? -3 : 0).reverse().map((h, i) => `<b style="--tc:${esc(h.color)}" class="${i === 0 ? 'now' : ''}">${esc(h.name.replace(/^Team\s+/i, ''))} ${n(h.days)}${t.d}</b>`).join('<span class="arr">←</span>')}</div>` : '';
  return `<div class="lb" data-noi18n>
    <div class="lb-head"><span>${icon('trophy', 'ico')} ${t.title}</span>${d.live ? `<span class="lb-live"><i></i>${t.live}</span>` : ''}</div>
    ${hero}
    <div class="lb-list" title="${t.share}">${rows}</div>
    ${hist}
  </div>`;
}

// Small one-line winner pill. Tap it to see the full race.
function pill(d) {
  const L = getLang() === 'en' ? 'en' : 'bn';
  const t = T[L]; const n = (x) => (L === 'bn' ? bnNum(x) : String(x));
  const lead = d.leader; const top = lead ? d.rows.find((r) => r.teamId === lead.teamId) : null;
  return `<button type="button" class="lb-pill" data-noi18n title="${t.tap}" style="--tc:${esc(lead ? lead.color : '#FF5C00')}">
    <span class="lb-pill-crown">${icon('trophy')}</span>
    <span class="lb-pill-txt">${lead ? `<b>${esc(lead.name)}</b><small>${stripEmoji(lead.days > 1 ? t.lead(n(lead.days)) : t.leadToday)}${top && top.sales != null ? ` · ${tk(top.sales)}` : ''}</small>` : `<small>${t.none}</small>`}</span>
    ${d.live ? `<span class="lb-live"><i></i>${t.live}</span>` : ''}
  </button>`;
}
function openFull() {
  const L = getLang() === 'en' ? 'en' : 'bn';
  load().then((d) => modal({
    title: T[L].title, body: html(d, false),
    // Classic look: percentages count up as the bars fill.
    onMount: (root) => {
      if (document.documentElement.dataset.ui !== 'classic' || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
      root.querySelectorAll('.lb-pct[data-v]').forEach((el, i) => {
        const end = Number(el.dataset.v) || 0; const t0 = performance.now() + 650 + i * 120; const dur = 1600;
        const f = (v) => (L === 'bn' ? bnNum(v) : String(v)) + '%';
        const step = (t) => { const k = Math.max(0, Math.min(1, (t - t0) / dur)); el.textContent = f(Math.round(end * (1 - Math.pow(1 - k, 3)))); if (k < 1) requestAnimationFrame(step); };
        el.textContent = f(0); requestAnimationFrame(step);
      });
    },
  })).catch(() => {});
}

export async function mountLeaderboard(el) {
  if (!el) return;
  try {
    const d = await load();
    if (!el.isConnected) return;
    el.innerHTML = d.rows.length ? pill(d) : '';
    const b = el.querySelector('.lb-pill'); if (b) b.onclick = openFull;
  } catch { el.innerHTML = ''; }
}

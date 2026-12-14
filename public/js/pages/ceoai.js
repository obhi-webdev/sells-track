// CEO AI — ask in plain Bangla/Banglish, get numbers straight from the live data.
import { S, post, get, esc, icon, mount, errToast, modal, withBusy } from '../ui.js';

const SUGGEST = [
  'এই মাসের অ্যাভারেজ প্রফিট পার্সেন্টেজ কত?',
  'এই মাস আর গত মাসের সেলস তুলনা করো',
  'কোন সার্ভিস থেকে সবচেয়ে বেশি লাভ হচ্ছে?',
  'টার্গেট পূরণ করতে প্রতিদিন কত সেল লাগবে?',
  'এই মাসে কোন টিম এগিয়ে, কে পিছিয়ে?',
  'যেসব ক্লায়েন্ট ৬০ দিন ধরে কিছু কেনেনি',
  'এই মাসে লিড কতগুলো এলো, কনভার্শন কত?',
  'আজ কোন অ্যাকাউন্টে কত টাকা এলো?',
];
const TOOL_BN = { sales_summary: 'সেলস সারাংশ', breakdown: 'ভাগ করে হিসাব', list_sales: 'সেলের তালিকা', clients: 'ক্লায়েন্ট', targets: 'টার্গেট', leaderboard: 'টিম রেস', leads: 'লিড', followups: 'ফলো-আপ', money_in: 'পেমেন্ট', refunds: 'রিফান্ড', ad_dollars: 'ডলার', expenses: 'খরচ', offers: 'অফার', tasks: 'টাস্ক', recent_activity: 'অ্যাক্টিভিটি' };
const convo = []; // {role:'user'|'model', text} sent back so follow-up questions work
const profitOpen = () => !!sessionStorage.getItem('mst.profitKey') && Number(sessionStorage.getItem('mst.profitUntil')) > Date.now();
// Small safe markdown: **bold**, bullet/numbered lists, | tables |, line breaks. Text is escaped first.
function mdx(src) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const lines = String(src || '').replace(/\r/g, '').split('\n'); let out = ''; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(lines[i]); i++; }
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r)).map(cells);
      if (body.length) out += `<div class="table-wrap"><table class="t ca-t"><thead><tr>${body[0].map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l); const items = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, '')); i++; }
      out += `<${ordered ? 'ol' : 'ul'} class="ca-ul">${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`;
      continue;
    }
    if (/^#{1,4}\s+/.test(l)) { out += `<div class="ca-h">${inline(l.replace(/^#+\s+/, ''))}</div>`; i++; continue; }
    if (l.trim()) out += `<p>${inline(l)}</p>`;
    i++;
  }
  return out;
}
function agentHtml(a) {
  const used = [...new Set(a.tools || [])].map((t) => TOOL_BN[t] || t);
  return `<div class="ca-ans ca-agent">${mdx(a.text)}
    <div class="ca-foot">${icon('spark')} ${used.length ? `ডেটা: ${esc(used.join(' · '))}` : 'সরাসরি উত্তর'}${a.profitLocked ? ` · ${icon('lock')} প্রফিট লক` : ''}</div></div>`;
}
const history = []; // kept while the app is open

const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
function answerHtml(a) {
  return `<div class="ca-ans">
    <div class="ca-text">${md(a.text || '')}</div>
    ${(a.blocks || []).length > 1 || (a.blocks || []).some((b) => b.cards.length > 1) ? (a.blocks || []).map((b) => `
      <div class="ca-block">${a.blocks.length > 1 ? `<div class="ca-bt">${esc(b.title)}</div>` : ''}
        <div class="ca-cards">${b.cards.map((c) => `<div class="ca-card"><small>${esc(c.label)}</small><b>${esc(c.value)}</b></div>`).join('')}</div>
        ${b.list && b.list.length ? `<div class="ca-bt" style="margin-top:10px">${esc(b.listTitle)}</div><ol class="ca-list">${b.list.map(([n, v]) => `<li><span>${esc(n)}</span><b>${esc(v)}</b></li>`).join('')}</ol>` : ''}
      </div>`).join('') : (a.blocks || []).map((b) => (b.list && b.list.length ? `<div class="ca-bt" style="margin-top:10px">${esc(b.listTitle)}</div><ol class="ca-list">${b.list.map(([n, v]) => `<li><span>${esc(n)}</span><b>${esc(v)}</b></li>`).join('')}</ol>` : '')).join('')}
    ${a.table && a.table.rows.length ? `<div class="table-wrap"><table class="t ca-t"><thead><tr>${a.table.head.map((h, i) => `<th class="${i ? 'num' : ''}">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${a.table.rows.map((r, ri) => `<tr>${r.map((c, i) => `<td class="${i ? 'num' : ''}">${i === 0 && ri < 3 ? `${ri + 1}. ` : ''}${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
    ${(a.notes || []).map((n) => `<div class="ca-note">ℹ️ ${esc(n)}</div>`).join('')}
    <div class="ca-foot">${icon('calendar')} ${esc(a.period.label)}${a.period.from !== a.period.to ? ` (${esc(a.period.from)} → ${esc(a.period.to)})` : ` (${esc(a.period.from)})`}</div>
  </div>`;
}

export async function ceoAiPage(el) {
  const html = `
  <div class="ca">
    <div class="ca-hero">
      <span class="ai-spark">${icon('spark')}</span>
      <div class="grow"><h1>CEO AI</h1><p>সেলস, প্রফিট, টার্গেট, ক্লায়েন্ট, লিড, পেমেন্ট, খরচ — যেকোনো প্রশ্ন বাংলা বা Banglish-এ। সব সংখ্যা আসে সরাসরি সফটওয়্যারের ডেটা থেকে।</p></div>
      <div class="ca-tools"><button type="button" class="btn sm ${profitOpen() ? 'on' : ''}" data-x="lock">${icon(profitOpen() ? 'unlock' : 'lock')} ${profitOpen() ? 'প্রফিট খোলা' : 'প্রফিট লক'}</button><button type="button" class="btn sm" data-x="new">${icon('plus')} নতুন চ্যাট</button></div>
    </div>
    <div class="ca-model" id="caModel"></div>
    <div class="ca-chat" id="caChat">
      ${history.length ? '' : `<div class="ca-empty">
        <p>যেমন জিজ্ঞেস করতে পারেন:</p>
        <div class="ca-sugs">${SUGGEST.map((s) => `<button type="button" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        <small>আগের প্রশ্ন মনে রাখে — যেমন জিজ্ঞেস করার পর লিখুন "আর গত মাসে?" বা "শুধু Alpha-র টা দেখাও"। কোনো ডেটা বদলাতে পারে না, শুধু পড়ে।</small>
      </div>`}
    </div>
    <form class="ca-input" id="caForm">
      <textarea id="caQ" rows="1" placeholder="প্রশ্ন লিখুন… যেমন: এই মাসে নাফির সেলস কত?"></textarea>
      <button class="btn primary" type="submit" id="caSend">${icon('send') || '➤'}</button>
    </form>
  </div>`;
  mount(el, html, {}, (root) => {
    const chat = root.querySelector('#caChat'); const q = root.querySelector('#caQ'); const form = root.querySelector('#caForm');
    const push = (role, inner) => { const d = document.createElement('div'); d.className = 'ca-msg ' + role; d.innerHTML = inner; chat.appendChild(d); d.scrollIntoView({ behavior: 'smooth', block: 'end' }); return d; };
    history.forEach((h) => push(h.role, h.html));
    const ask = async (text) => {
      text = text.trim(); if (!text) return;
      const empty = chat.querySelector('.ca-empty'); if (empty) empty.remove();
      const qh = esc(text); push('me', qh); history.push({ role: 'me', html: qh });
      const wait = push('bot', '<div class="ca-typing"><i></i><i></i><i></i></div>');
      q.value = ''; q.style.height = '';
      try {
        const a = await post('/api/ceo-ai', { q: text, history: convo });
        const h = a.mode === 'agent' ? agentHtml(a) : answerHtml(a); wait.innerHTML = h; history.push({ role: 'bot', html: h });
        convo.push({ role: 'user', text }, { role: 'model', text: a.mode === 'agent' ? a.text : String(a.text || '').replace(/\*\*/g, '') }); if (convo.length > 16) convo.splice(0, convo.length - 16);
        wait.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) { wait.remove(); errToast(err); }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); ask(q.value); });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(q.value); } });
    q.addEventListener('input', () => { q.style.height = ''; q.style.height = Math.min(140, q.scrollHeight) + 'px'; });
    chat.addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) ask(b.dataset.q); });
    root.querySelector('[data-x="new"]').onclick = () => { history.length = 0; convo.length = 0; ceoAiPage(el); };
    root.querySelector('[data-x="lock"]').onclick = () => {
      if (profitOpen()) { sessionStorage.removeItem('mst.profitKey'); sessionStorage.removeItem('mst.profitUntil'); S.showMoney = false; return ceoAiPage(el); }
      modal({
        title: 'প্রফিট দেখতে পাসওয়ার্ড দিন',
        body: '<form id="pfk" class="stack"><p class="small muted">আপনার লগইনের পাসওয়ার্ড। ৩০ মিনিট খোলা থাকবে — তখন AI প্রফিট, মার্জিন আর স্যালারির প্রশ্নেরও উত্তর দেবে।</p><input type="password" name="password" autocomplete="current-password" required></form>',
        foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>খুলুন</button>',
        onMount: (m, close) => {
          const f = m.querySelector('#pfk'); setTimeout(() => f.password.focus(), 50);
          const go = (ev) => { if (ev) ev.preventDefault(); withBusy(m.querySelector('[data-ok]'), async () => {
            try { const r = await post('/api/profit/unlock', { password: f.password.value }); sessionStorage.setItem('mst.profitKey', r.key); sessionStorage.setItem('mst.profitUntil', String(r.until)); S.showMoney = true; close(); ceoAiPage(el); } catch (err) { errToast(err); f.password.value = ''; }
          }); };
          f.onsubmit = go; m.querySelector('[data-ok]').onclick = go;
        },
      });
    };
    get('/api/ai-key').then((k) => { const b = root.querySelector('#caModel'); if (b) b.innerHTML = k.set ? `${icon('spark')} Gemini যুক্ত আছে${k.model ? ` · ${esc(k.model)}` : ''}` : `${icon('alert')} AI key দেওয়া নেই — এখন শুধু সাধারণ হিসাবের প্রশ্ন বুঝবে। সেটিংসে Gemini key দিন।`; }).catch(() => {});
    if (window.innerWidth > 860) setTimeout(() => q.focus(), 50);
  });
}

// CEO AI — ask in plain Bangla/Banglish, get numbers straight from the live data.
import { S, post, esc, icon, mount, errToast } from '../ui.js';

const SUGGEST = [
  'আজকে সবার সেলস কত?',
  'এই মাসে কোন টিম সবচেয়ে বেশি সেল করেছে?',
  'এই মাসে নাফির সেলস কত?',
  'এই মাসে টিম আলফার সেলস আর প্রফিট কত?',
  'গত মাসে মোট প্রফিট কত?',
  'গত ৭ দিনের কালেকশন কত?',
  'এই মাসের টপ ক্লায়েন্ট',
  'এই মাসে মেম্বার ওয়াইজ সেলস',
];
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
      <div><h1>CEO AI</h1><p>যেকোনো প্রশ্ন বাংলা বা Banglish-এ লিখুন — উত্তর আসবে সরাসরি আপনার সার্ভারের ডেটা থেকে</p></div>
    </div>
    <div class="ca-chat" id="caChat">
      ${history.length ? '' : `<div class="ca-empty">
        <p>যেমন জিজ্ঞেস করতে পারেন:</p>
        <div class="ca-sugs">${SUGGEST.map((s) => `<button type="button" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        <small>তারিখ দিয়েও প্রশ্ন করা যায়: "৫ ডিসেম্বর অভির সেল", "১ থেকে ১০ নভেম্বর বেটার কালেকশন", "নভেম্বরে প্রফিট কত"</small>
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
        const a = await post('/api/ceo-ai', { q: text });
        const h = answerHtml(a); wait.innerHTML = h; history.push({ role: 'bot', html: h });
        wait.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) { wait.remove(); errToast(err); }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); ask(q.value); });
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(q.value); } });
    q.addEventListener('input', () => { q.style.height = ''; q.style.height = Math.min(140, q.scrollHeight) + 'px'; });
    chat.addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) ask(b.dataset.q); });
    if (window.innerWidth > 860) setTimeout(() => q.focus(), 50);
  });
}

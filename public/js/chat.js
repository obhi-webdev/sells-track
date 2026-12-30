// ================= TEAM CHAT (floating button → panel) =================
// Channels on the left, the conversation in the middle, channel / team info or a thread on the right.
// New messages arrive through a long-poll; mentions, জরুরি messages and DMs ring a soft sound.
import { S, get, post, put, del, esc, icon, toast, errToast, modal, uploadImage, withBusy, confirmBox, tk } from './ui.js';

const MID_KEY = 'mst.chatMid';
const SOUND_KEY = 'mst.chatSound';
const FUN = ['😀', '😂', '🤣', '😍', '😎', '🤩', '🥳', '😅', '🤔', '😴', '🙄', '😤', '🙌', '👏', '👍', '👎', '🙏', '💪', '🔥', '💯', '🎉', '🎯', '🚀', '💰', '📈', '📉', '✅', '❌', '⚡', '☕', '🍕', '🎂', '❤️', '💔', '👀', '🤝', '🫡', '🏆', '🥇', '⏰'];
const ST_PRESETS = ['🟢 কাজে আছি', '📞 ক্লায়েন্ট কলে', '🗓️ মিটিংয়ে', '🍽️ লাঞ্চে', '🏃 বাইরে আছি', '🌙 আজ ছুটি'];

const C = { boot: null, open: false, ch: 'all', msgs: [], thread: null, threadMsgs: [], seq: 0, polling: false, info: innerWidth > 1100, view: 'msgs', search: '' };
const mid = () => { try { return localStorage.getItem(MID_KEY) || ''; } catch { return ''; } };
const soundOn = () => { try { return localStorage.getItem(SOUND_KEY) !== '0'; } catch { return true; } };
const hm = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' });
const dayKey = (iso) => new Date(new Date(iso).getTime() + 6 * 36e5).toISOString().slice(0, 10);
const dayLabel = (k) => { const t = dayKey(new Date().toISOString()); const y = dayKey(new Date(Date.now() - 864e5).toISOString()); if (k === t) return 'আজ'; if (k === y) return 'গতকাল'; const [yy, m, d] = k.split('-'); return `${Number(d)} ${['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে'][Number(m) - 1]} ${yy}`; };
const ini = (n) => String(n || '?').trim().replace(/^team\s+/i, '').charAt(0).toUpperCase() || '?';
const av = (p, cls = '') => `<span class="ct-av ${cls}" style="--c:${esc(p.color || '#FF5C00')}">${p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy">` : p.bot ? icon('spark') : esc(ini(p.name))}</span>`;

// ---------- sound + desktop notification ----------
let actx = null;
function ding(strong) {
  if (!soundOn()) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime; const notes = strong ? [880, 1175, 1568] : [988, 1319];
    notes.forEach((f, i) => { const o = actx.createOscillator(); const g = actx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t + i * 0.11); g.gain.linearRampToValueAtTime(0.16, t + i * 0.11 + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.11 + 0.32); o.connect(g); g.connect(actx.destination); o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.34); });
  } catch { /* no sound on this device */ }
}
function notify(title, body) {
  try { if ('Notification' in window && Notification.permission === 'granted' && document.hidden) { const n = new Notification(title, { body, icon: '/img/logo-icon.webp', tag: 'mst-chat' }); n.onclick = () => { window.focus(); openChat(); n.close(); }; } } catch { /* ignore */ }
}

// ---------- floating button ----------
function fab() {
  let b = document.getElementById('ctFab');
  if (!b) {
    b = document.createElement('button'); b.id = 'ctFab'; b.type = 'button'; b.className = 'ct-fab no-print'; b.setAttribute('aria-label', 'টিম চ্যাট');
    b.innerHTML = `${icon('chat')}<span class="ct-fab-n hide"></span><span class="ct-fab-x" role="button" aria-label="বাটন লুকান" title="ভাসমান বাটন লুকান — চ্যাট উপরের বারের আইকন থেকে খুলবে">${icon('x')}</span>`;
    b.onclick = (e) => { if (e.target.closest('.ct-fab-x')) { e.stopPropagation(); setFabHidden(true); return; } C.open ? closeChat() : openChat(); };
    document.body.appendChild(b);
    b.classList.toggle('gone', fabHidden());
  }
  return b;
}
// the floating chat button can be put away; chat still opens from the top bar icon
const FKEY = 'mst.chatFab.off';
export const fabHidden = () => { try { return localStorage.getItem(FKEY) === '1'; } catch { return false; } };
export function setFabHidden(on) {
  try { if (on) localStorage.setItem(FKEY, '1'); else localStorage.removeItem(FKEY); } catch { /* storage off */ }
  const b = document.getElementById('ctFab'); if (b) b.classList.toggle('gone', on);
  document.querySelectorAll('[data-fab-toggle]').forEach((x) => { x.textContent = on ? 'ভাসমান বাটন দেখান' : 'ভাসমান বাটন লুকান'; });
  if (on) import('./ui.js').then(({ toast }) => toast('চ্যাট বাটন লুকানো হলো — উপরের বারের চ্যাট আইকন থেকে খুলবে', 'ok'));
}
function setBadge() {
  const u = C.boot && C.boot.unread; const n = u ? u.total : 0; const m = u ? u.mentions : 0;
  const el = fab().querySelector('.ct-fab-n'); el.textContent = n > 99 ? '99+' : String(n); el.classList.toggle('hide', !n); el.classList.toggle('hot', !!m);
  document.querySelectorAll('[data-chat-badge]').forEach((x) => { x.textContent = n; x.classList.toggle('hide', !n); });
  if (C.open) drawSide();
}

// ---------- start / poll ----------
export async function startChat() {
  if (!S.user || C.polling) return;
  fab();
  try { C.boot = await get('/api/chat/boot?mid=' + encodeURIComponent(mid())); C.seq = C.boot.seq; setBadge(); } catch { return; }
  C.polling = true; loop();
}
export function stopChat() { C.polling = false; C.boot = null; closeChat(); const b = document.getElementById('ctFab'); if (b) b.remove(); }
// a profile photo that no longer loads falls back to the initial
document.addEventListener('error', (e) => {
  const im = e.target; if (!(im instanceof HTMLImageElement)) return;
  const a = im.closest('.ct-av, .ct-tlogo'); if (!a) return;
  const nm = a.closest('[data-person], .ct-pp, .ct-me, .ct-tp'); const b = nm && nm.querySelector('b');
  im.remove(); a.textContent = ini(b ? b.textContent : '?');
}, true);
async function loop() {
  let fails = 0;
  while (C.polling && S.user) {
    try {
      const r = await get('/api/chat/wait?since=' + C.seq); fails = 0;
      C.seq = r.seq;
      if (r.unread && C.boot) C.boot.unread = r.unread;
      (r.msgs || []).forEach(upsert);
      (r.pings || []).forEach(ping);
      if (r.unread) setBadge();
    } catch { fails++; await new Promise((res) => setTimeout(res, Math.min(30000, 2000 * fails))); }
  }
}
function chName(id) {
  const b = C.boot; if (!b) return '';
  const c = b.channels.find((x) => x.id === id) || b.dms.find((x) => x.id === id); return c ? c.name : '';
}
function ping(p) {
  const here = C.open && C.ch === p.ch && !document.hidden;
  if (here) { post('/api/chat/read', { ch: p.ch }).then((u) => { if (C.boot) { C.boot.unread = u; setBadge(); } }).catch(() => {}); return; }
  if (p.bot) return;
  const m = (C.msgs.find((x) => x._id === p.id)) || {};
  if (p.mention || p.urgent || p.dm) {
    ding(p.urgent);
    const who = m.from ? m.from.name : chName(p.ch);
    notify(p.urgent ? `জরুরি · ${chName(p.ch)}` : p.mention ? `${who} আপনাকে মেনশন করেছে` : `${who}-এর মেসেজ`, m.text ? m.text.slice(0, 120) : 'নতুন মেসেজ');
    const f = fab(); f.classList.remove('bump'); void f.offsetWidth; f.classList.add('bump');
  }
}
function upsert(m) {
  if (C.thread && (m.parent === C.thread._id || m._id === C.thread._id)) {
    if (m._id === C.thread._id) C.thread = m; else { const i = C.threadMsgs.findIndex((x) => x._id === m._id); if (i >= 0) C.threadMsgs[i] = m; else C.threadMsgs.push(m); }
    if (C.open) drawThread();
  }
  if (m.ch !== C.ch || m.parent) return;
  const i = C.msgs.findIndex((x) => x._id === m._id);
  const feed = document.getElementById('ctFeed');
  const atBottom = feed ? feed.scrollHeight - feed.scrollTop - feed.clientHeight < 120 : true;
  const pinChanged = i >= 0 ? C.msgs[i].pinned !== m.pinned : m.pinned;
  if (i >= 0) C.msgs[i] = m; else C.msgs.push(m);
  if (C.open && C.view === 'msgs') { drawFeed(atBottom || m.mine); if (pinChanged && C.info && !C.thread) drawInfo(); }
}

// ---------- open / close ----------
export function openChat(ch) {
  if (!C.boot) { startChat().then(() => C.boot && openChat(ch)); return; }
  if (ch) C.ch = ch;
  let o = document.getElementById('ctWrap');
  if (!o) {
    o = document.createElement('div'); o.id = 'ctWrap'; o.className = 'ct-wrap';
    o.innerHTML = `<div class="ct-scrim" data-x="close"></div><div class="ct-panel" role="dialog" aria-label="টিম চ্যাট">
      <aside class="ct-side" id="ctSide"></aside>
      <section class="ct-main"><header class="ct-hd" id="ctHd"></header><div class="ct-tabs" id="ctTabs"></div><div class="ct-feed" id="ctFeed"></div><div class="ct-comp" id="ctComp"></div></section>
      <aside class="ct-info" id="ctInfo"></aside></div>`;
    document.body.appendChild(o);
    wire(o);
  }
  C.open = true; document.documentElement.classList.add('ct-on');
  requestAnimationFrame(() => o.classList.add('on'));
  fab().classList.add('on');
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* ignore */ }
  drawSide(); drawComposer(); selectCh(C.ch, true);
}
export function closeChat() {
  C.open = false; document.documentElement.classList.remove('ct-on');
  const o = document.getElementById('ctWrap'); if (o) { o.classList.remove('on'); }
  const f = document.getElementById('ctFab'); if (f) f.classList.remove('on');
}
async function selectCh(ch, keepMobile) {
  C.ch = ch; C.thread = null; C.view = 'msgs'; C.msgs = [];
  const p = document.querySelector('.ct-panel'); if (p && !keepMobile) p.classList.add('in-ch');
  drawSide(); drawHead(); drawTabs(); drawComposer();
  document.getElementById('ctFeed').innerHTML = '<div class="ct-load"><i></i><i></i><i></i></div>';
  try {
    const r = await get('/api/chat/msgs?ch=' + encodeURIComponent(ch)); if (C.ch !== ch) return;
    C.msgs = r.msgs; C.more = r.more; drawFeed(true); drawInfo();
    if (C.boot && C.boot.unread.byCh[ch]) { C.boot.unread.total -= C.boot.unread.byCh[ch].n; C.boot.unread.mentions -= C.boot.unread.byCh[ch].at; delete C.boot.unread.byCh[ch]; setBadge(); }
  } catch (e) { document.getElementById('ctFeed').innerHTML = `<div class="ct-empty">${esc(e.message)}</div>`; }
}

// ---------- drawing ----------
const chIcon = (c) => (c.kind === 'announce' ? 'megaphone' : c.kind === 'meet' ? 'calendar' : c.kind === 'all' ? 'users' : 'hash');
function drawSide() {
  const el = document.getElementById('ctSide'); if (!el || !C.boot) return;
  const b = C.boot; const un = b.unread.byCh; const me = b.me.profile;
  const teamLogo = (id) => (b.teams.find((t) => t._id === id) || {}).logo;
  const chRow = (c) => { const u = un[c.id]; const logo = c.teamId && teamLogo(c.teamId);
    return `<button type="button" class="ct-ch ${C.ch === c.id ? 'on' : ''}" data-ch="${c.id}"><span class="ct-ci" style="${c.color ? `--c:${esc(c.color)}` : ''}">${logo ? `<img src="${esc(logo)}" alt="">` : c.kind === 'team' ? esc(ini(String(c.name).replace(/^team\s+/i, ''))) : icon(chIcon(c))}</span><span class="ct-cn ${u ? 'b' : ''}">${esc(c.name)}</span>${u ? `<span class="ct-un ${u.at ? 'hot' : ''}">${u.at ? '@' : ''}${u.n}</span>` : ''}</button>`; };
  const dmRow = (d) => { const u = un[d.id];
    return `<button type="button" class="ct-ch ${C.ch === d.id ? 'on' : ''}" data-ch="${d.id}">${av({ name: d.name, photo: d.photo, color: d.color }, 'sm')}<span class="ct-cn ${u ? 'b' : ''}">${esc(d.name)}</span>${u ? `<span class="ct-un hot">${u.n}</span>` : ''}</button>`; };
  const mentions = b.unread.mentions;
  el.innerHTML = `<div class="ct-top"><span class="ct-logo">${icon('chat')}</span><b>টিম চ্যাট</b><button type="button" class="ct-fabt" data-x="fabtoggle" data-fab-toggle>${fabHidden() ? 'ভাসমান বাটন দেখান' : 'ভাসমান বাটন লুকান'}</button><button type="button" class="ct-ib ct-close-m" data-x="close" aria-label="বন্ধ">${icon('x')}</button></div>
    <label class="ct-search">${icon('search')}<input id="ctSearch" placeholder="মেসেজ খুঁজুন…" value="${esc(C.search)}" autocomplete="off"></label>
    ${mentions ? `<div class="ct-alert">${icon('bell')} ${mentions}টা মেসেজে আপনাকে ডাকা হয়েছে</div>` : ''}
    <div class="ct-sec">চ্যানেল</div>${b.channels.map(chRow).join('')}
    <div class="ct-sec">সরাসরি মেসেজ</div>${b.dms.map(dmRow).join('')}
    <button type="button" class="ct-me" data-x="profile">${av(me)}<span class="ct-who"><b>${esc(me.name)}</b><small>${esc(me.status || me.title || 'প্রোফাইল সাজান')}</small></span>${icon('edit')}</button>`;
}
function curCh() { const b = C.boot; return b.channels.find((x) => x.id === C.ch) || b.dms.find((x) => x.id === C.ch) || { id: C.ch, name: '' }; }
function drawHead() {
  const c = curCh(); const el = document.getElementById('ctHd'); if (!el) return;
  const tp = c.teamId && C.boot.teams.find((t) => t._id === c.teamId);
  el.innerHTML = `<button type="button" class="ct-ib ct-back" data-x="back" aria-label="পেছনে">${icon('chevLeft')}</button>
    ${c.kind === 'dm' ? av({ name: c.name, photo: c.photo, color: c.color }) : `<span class="ct-ci big" style="${c.color ? `--c:${esc(c.color)}` : ''}">${tp && tp.logo ? `<img src="${esc(tp.logo)}" alt="">` : c.kind === 'team' ? esc(ini(String(c.name).replace(/^team\s+/i, ''))) : icon(chIcon(c))}</span>`}
    <div class="ct-ht"><b>${esc(c.name)}</b><small>${esc(tp && tp.motto ? tp.motto : c.about || (c.kind === 'dm' ? 'সরাসরি মেসেজ' : ''))}</small></div>
    <span class="grow"></span>
    <button type="button" class="ct-ib ${soundOn() ? '' : 'off'}" data-x="sound" title="সাউন্ড চালু / বন্ধ">${icon('bell')}</button>
    <button type="button" class="ct-ib ${C.info ? 'on' : ''}" data-x="info" title="তথ্য">${icon('layout')}</button>
    <button type="button" class="ct-ib" data-x="close" title="বন্ধ" aria-label="বন্ধ">${icon('x')}</button>`;
}
function drawTabs() {
  const el = document.getElementById('ctTabs'); if (!el) return;
  el.innerHTML = [['msgs', 'মেসেজ'], ['pins', '📌 পিন'], ['media', '🖼 ছবি']].map(([k, l]) => `<button type="button" class="${C.view === k ? 'on' : ''}" data-view="${k}">${l}</button>`).join('');
}
const MENTION_NAMES = () => {
  const b = C.boot; if (!b) return [];
  return ['সবাই', 'CEO', ...b.teams.map((t) => t.name), ...b.people.map((p) => p.name)].filter(Boolean).sort((a, c) => c.length - a.length);
};
function rich(text) {
  let h = esc(text);
  h = h.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  MENTION_NAMES().forEach((n) => { const e = esc(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); h = h.replace(new RegExp('@' + e + '(?![\\wঀ-৿])', 'gi'), (x) => `<span class="ct-mn">${x}</span>`); });
  h = h.replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
  return h.replace(/\n/g, '<br>');
}
function msgHtml(m, prev, inThread) {
  const grouped = prev && !prev.deleted && prev.from.key === m.from.key && !m.urgent && !prev.urgent && Date.parse(m.at) - Date.parse(prev.at) < 5 * 60e3 && m.kind !== 'bot';
  if (m.kind === 'bot' && m.card) {
    const c = m.card;
    return `<div class="ct-m bot" data-id="${m._id}">${av(m.from)}<div class="ct-body"><div class="ct-nm"><b>Sales Track</b><span class="ct-tag bot">বট</span><time>${hm(m.at)}</time></div>
      <button type="button" class="ct-sale" data-sale="${esc(c.saleId)}" style="--c:${esc(c.color || '#FF5C00')}"><span class="ct-conf">🎉</span><span class="grow"><small>নতুন সেল · ${esc(c.team)}${c.by && c.by !== c.team ? ' · ' + esc(c.by) : ''}</small><b class="num">${tk(c.amount)}</b><em>${esc(c.client)}${c.service ? ' — ' + esc(c.service) : ''}</em></span><span class="ct-open">দেখুন</span></button>
      ${reactsHtml(m)}</div>${actionsHtml(m, inThread)}</div>`;
  }
  const ack = m.acks ? `<div class="ct-ack"><span class="ct-ackbar"><i style="width:${m.acks.total ? Math.round((m.acks.n / m.acks.total) * 100) : 0}%"></i></span><span>${m.acks.n}/${m.acks.total} জন বুঝেছে${m.acks.left.length && m.acks.left.length <= 6 ? ` · বাকি: ${esc(m.acks.left.join(', '))}` : ''}</span>${!m.mine && m.acks.mustAck ? (m.acks.me ? '<span class="ct-ok">✓ আপনি বুঝেছেন</span>' : `<button type="button" class="ct-ackbtn" data-a="ack">✓ বুঝেছি</button>`) : ''}</div>` : '';
  return `<div class="ct-m ${grouped ? 'g' : ''} ${m.urgent ? 'urgent' : ''} ${m.mine ? 'mine' : ''}" data-id="${m._id}">${grouped ? '<span class="ct-avsp"></span>' : `<button type="button" class="ct-avb" data-person="${esc(m.from.key)}">${av(m.from)}</button>`}
    <div class="ct-body">${grouped ? '' : `<div class="ct-nm"><b>${esc(m.from.name)}</b>${m.from.team && m.from.title !== m.from.team ? `<span class="ct-tag" style="--c:${esc(m.from.color || '#999')}">${esc(m.from.team.replace(/^Team\s+/i, ''))}</span>` : m.from.title ? `<span class="ct-tag">${esc(m.from.title)}</span>` : ''}${m.urgent ? '<span class="ct-tag hot">জরুরি</span>' : ''}${m.pinned ? '<span class="ct-tag pin">📌</span>' : ''}<time>${hm(m.at)}</time></div>`}
      ${m.deleted ? '<div class="ct-txt del">মেসেজটা মুছে ফেলা হয়েছে</div>' : `${m.text ? `<div class="ct-txt">${rich(m.text)}${m.edited ? ' <small class="ct-ed">(এডিট)</small>' : ''}</div>` : ''}${m.img ? `<button type="button" class="ct-img" data-img="${esc(m.img)}"><img src="${esc(m.img)}" alt="" loading="lazy"></button>` : ''}`}
      ${ack}${reactsHtml(m)}
      ${!inThread && m.replies ? `<button type="button" class="ct-thr" data-a="thread">${icon('reply')} ${m.replies}টা রিপ্লাই <small>· শেষ ${hm(m.lastReply)}</small></button>` : ''}
    </div>${m.deleted ? '' : actionsHtml(m, inThread)}</div>`;
}
function reactsHtml(m) {
  const r = Object.entries(m.reacts || {}); if (!r.length) return '';
  return `<div class="ct-rx">${r.map(([e, x]) => `<button type="button" class="${x.mine ? 'mine' : ''}" data-a="react" data-e="${e}" title="${esc(x.who.join(', '))}">${e} <b>${x.n}</b></button>`).join('')}<button type="button" class="add" data-a="emo" aria-label="রিঅ্যাকশন">${icon('smile')}</button></div>`;
}
function actionsHtml(m, inThread) {
  const ceo = S.user.role === 'ceo'; const fresh = Date.now() - Date.parse(m.at) < 5 * 60e3;
  return `<div class="ct-act">
    ${(C.boot.emoji || []).slice(0, 4).map((e) => `<button type="button" data-a="react" data-e="${e}" title="${e}">${e}</button>`).join('')}
    <button type="button" data-a="emo" title="আরও রিঅ্যাকশন">${icon('smile')}</button>
    ${inThread ? '' : `<button type="button" data-a="thread" title="রিপ্লাই">${icon('reply')}</button>`}
    ${m.text ? `<button type="button" data-a="copy" title="কপি">${icon('copy')}</button>` : ''}
    ${!inThread ? `<button type="button" data-a="pin" title="${m.pinned ? 'পিন সরান' : 'পিন করুন'}">${icon('pin')}</button>` : ''}
    ${m.mine && fresh && m.text ? `<button type="button" data-a="edit" title="এডিট">${icon('edit')}</button>` : ''}
    ${(m.mine && fresh) || ceo ? `<button type="button" data-a="del" title="মুছুন">${icon('trash')}</button>` : ''}</div>`;
}
function listHtml(list, inThread) {
  let out = ''; let prev = null; let day = '';
  list.forEach((m) => { const k = dayKey(m.at); if (k !== day) { day = k; prev = null; out += `<div class="ct-day"><span>${dayLabel(k)}</span></div>`; } out += msgHtml(m, prev, inThread); prev = m; });
  return out;
}
function drawFeed(toBottom) {
  const el = document.getElementById('ctFeed'); if (!el) return;
  if (C.view === 'msgs') {
    const c = curCh();
    el.innerHTML = C.msgs.length ? `${C.more ? '<button type="button" class="ct-more" data-x="older">আগের মেসেজ দেখুন</button>' : ''}${listHtml(C.msgs)}`
      : `<div class="ct-empty"><span>${c.kind === 'dm' ? '👋' : c.kind === 'announce' ? '📢' : '💬'}</span><b>${esc(c.name)}-এ এখনো কোনো মেসেজ নেই</b><small>${c.kind === 'announce' && S.user.role !== 'ceo' ? 'এখানে শুধু CEO লেখেন' : 'প্রথম মেসেজটা আপনিই দিন — @ লিখে কাউকে বা কোনো টিমকে ডাকুন'}</small></div>`;
    if (toBottom) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
  }
}
async function drawView() {
  const el = document.getElementById('ctFeed'); drawTabs();
  if (C.view === 'msgs') return drawFeed(true);
  el.innerHTML = '<div class="ct-load"><i></i><i></i><i></i></div>';
  if (C.view === 'pins') {
    const r = await get(`/api/chat/msgs?ch=${encodeURIComponent(C.ch)}&pinned=1`).catch(() => ({ msgs: [] }));
    el.innerHTML = r.msgs.length ? listHtml(r.msgs) : '<div class="ct-empty"><span>📌</span><b>কোনো পিন করা মেসেজ নেই</b><small>দরকারি মেসেজের পাশে পিন চাপলে এখানে থাকবে</small></div>';
  } else {
    const imgs = C.msgs.filter((m) => m.img && !m.deleted);
    el.innerHTML = imgs.length ? `<div class="ct-grid">${imgs.map((m) => `<button type="button" class="ct-img" data-img="${esc(m.img)}"><img src="${esc(m.img)}" alt="" loading="lazy"></button>`).join('')}</div>` : '<div class="ct-empty"><span>🖼</span><b>এখনো কোনো ছবি নেই</b></div>';
  }
}
function drawComposer(target = 'ctComp', parent = '') {
  const el = document.getElementById(target); if (!el || !C.boot) return;
  const c = curCh(); const blocked = c.id === 'announce' && S.user.role !== 'ceo';
  if (blocked) { el.innerHTML = '<div class="ct-ro">📢 এই চ্যানেলে শুধু CEO লেখেন — আপনি রিঅ্যাকশন দিতে পারেন</div>'; return; }
  el.innerHTML = `<div class="ct-box" data-parent="${parent}">
    <div class="ct-pre hide"></div>
    <div class="ct-mlist hide"></div>
    <textarea rows="1" placeholder="${parent ? 'থ্রেডে রিপ্লাই লিখুন…' : `${esc(c.name)}-এ লিখুন… @ দিয়ে কাউকে ডাকুন`}"></textarea>
    <div class="ct-tools">
      <button type="button" class="ct-ib" data-c="emoji" title="ইমোজি">${icon('smile')}</button>
      <label class="ct-ib" title="ছবি">${icon('image')}<input type="file" accept="image/*" hidden data-c="file"></label>
      <button type="button" class="ct-ib" data-c="at" title="মেনশন">@</button>
      ${parent ? '' : `<button type="button" class="ct-urg" data-c="urgent" title="জরুরি — সবাইকে ✓ বুঝেছি চাপতে হবে">🔴 জরুরি</button>`}
      <span class="grow"></span><small class="ct-hint">Enter = পাঠান · Shift+Enter = নতুন লাইন</small>
      <button type="button" class="ct-send" data-c="send" aria-label="পাঠান">${icon('send')}</button></div></div>`;
  wireComposer(el.querySelector('.ct-box'));
}
async function drawInfo() {
  const el = document.getElementById('ctInfo'); const p = document.querySelector('.ct-panel'); if (!el || !p) return;
  p.classList.toggle('no-info', !C.info && !C.thread);
  if (C.thread) return drawThread();
  if (!C.info) { el.innerHTML = ''; return; }
  const c = curCh(); const b = C.boot;
  const pins = C.msgs.filter((m) => m.pinned && !m.deleted).slice(-3);
  const pinHtml = pins.length ? `<div class="ct-is"><h4>📌 পিন করা</h4>${pins.map((m) => `<div class="ct-pin">${rich(m.text || '🖼 ছবি').slice(0, 300)}<small>${esc(m.from.name)}</small></div>`).join('')}</div>` : '';
  if (c.kind === 'team') {
    const t = b.teams.find((x) => x._id === c.teamId) || {}; const canEdit = S.user.role === 'ceo' || S.user.teamId === c.teamId;
    const people = b.people.filter((x) => x.teamId === c.teamId);
    el.innerHTML = `<div class="ct-cover" style="${t.cover ? `background-image:url('${esc(t.cover)}')` : `--c:${esc(t.color || '#FF5C00')}`}">${canEdit ? `<button type="button" class="ct-edit" data-x="teamEdit" data-team="${esc(c.teamId)}">${icon('edit')} সাজান</button>` : ''}</div>
      <div class="ct-tp"><span class="ct-tlogo" style="--c:${esc(t.color || '#FF5C00')}">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : esc(ini(String(t.name || '').replace(/^team\s+/i, '')))}</span><b>${esc(t.name || '')}</b><small>${esc(t.motto || 'টিমের মটো এখনো দেওয়া হয়নি')}</small></div>
      <div class="ct-stats" id="ctStats"><div><small>আজকের সেল</small><b>…</b></div><div class="hot"><small>এই মাস</small><b>…</b></div></div>
      ${pinHtml}<div class="ct-is"><h4>মেম্বার · ${people.length}</h4>${people.map((x) => `<button type="button" class="ct-pp" data-person="${esc(x.key)}">${av(x, 'sm')}<span><b>${esc(x.name)}</b><small>${esc(x.status || x.title || '')}</small></span></button>`).join('') || '<small class="faint">মেম্বার যোগ করা হয়নি</small>'}</div>`;
    Promise.all([get(`/api/period?range=today&teamId=${encodeURIComponent(c.teamId)}`), get(`/api/period?range=month&teamId=${encodeURIComponent(c.teamId)}`)]).then(([d, m]) => {
      const s = document.getElementById('ctStats'); if (s) s.innerHTML = `<div><small>আজকের সেল</small><b class="num">${tk(d.sales)}</b><em>${d.count}টা সেল</em></div><div class="hot"><small>এই মাস</small><b class="num">${tk(m.sales)}</b><em>${m.newClients} নতুন ক্লায়েন্ট</em></div>`;
    }).catch(() => { const s = document.getElementById('ctStats'); if (s) s.remove(); });
  } else if (c.kind === 'dm') {
    const x = b.people.find((q) => q.userId === c.userId) || { name: c.name, photo: c.photo, color: c.color, title: c.role === 'team' ? 'টিম লগইন' : c.role };
    const mem = c.role === 'team' ? b.people.filter((q) => q.teamId === c.teamId) : [];
    el.innerHTML = `<div class="ct-dmcard">${av(x, 'xl')}<b>${esc(x.name)}</b><small>${esc(x.title || '')}</small>${x.status ? `<span class="ct-st">${esc(x.status)}</span>` : ''}${x.bio ? `<p>${esc(x.bio)}</p>` : ''}</div>
      ${mem.length ? `<div class="ct-is"><h4>এই লগইনে যারা আছে</h4>${mem.map((q) => `<button type="button" class="ct-pp" data-person="${esc(q.key)}">${av(q, 'sm')}<span><b>${esc(q.name)}</b><small>${esc(q.status || q.title || '')}</small></span></button>`).join('')}</div>` : ''}${pinHtml}`;
  } else {
    el.innerHTML = `<div class="ct-dmcard"><span class="ct-ci xl">${icon(chIcon(c))}</span><b>${esc(c.name)}</b><small>${esc(c.about || '')}</small></div>
      <div class="ct-is"><h4>টিমগুলো</h4>${b.teams.filter((t) => t.kind !== 'ceo').map((t) => `<button type="button" class="ct-pp" data-ch="team:${esc(t._id)}"><span class="ct-ci" style="--c:${esc(t.color || '#FF5C00')}">${t.logo ? `<img src="${esc(t.logo)}" alt="">` : esc(ini(String(t.name).replace(/^team\s+/i, '')))}</span><span><b>${esc(t.name)}</b><small>${esc(t.motto || '')}</small></span></button>`).join('')}</div>${pinHtml}
      <div class="ct-is ct-tips"><h4>টিপস</h4><small>• <b>@সবাই</b>, <b>@Team Alpha</b> বা কারো নাম লিখলে তার কাছে সাউন্ডসহ নোটিফিকেশন যাবে<br>• 🔴 জরুরি দিলে সবাইকে "✓ বুঝেছি" চাপতে হবে — কে কে চেপেছে দেখা যায়<br>• *লেখা* দিলে মোটা অক্ষর হবে</small></div>`;
  }
}
async function openThread(id) {
  const root = C.msgs.find((m) => m._id === id); if (!root) return;
  C.thread = root; C.threadMsgs = [];
  document.querySelector('.ct-panel').classList.add('thread-on');
  drawThread();
  const r = await get(`/api/chat/msgs?ch=${encodeURIComponent(C.ch)}&parent=${encodeURIComponent(id)}`).catch(() => ({ msgs: [] }));
  C.threadMsgs = r.msgs.filter((m) => m._id !== id); drawThread(true);
}
function drawThread(toBottom) {
  const el = document.getElementById('ctInfo'); if (!el || !C.thread) return;
  document.querySelector('.ct-panel').classList.remove('no-info');
  const keep = el.querySelector('.ct-box textarea'); const draft = keep ? keep.value : '';
  el.innerHTML = `<div class="ct-th"><b>থ্রেড</b><small>${C.threadMsgs.length}টা রিপ্লাই</small><span class="grow"></span><button type="button" class="ct-ib" data-x="closeThread" aria-label="থ্রেড বন্ধ">${icon('x')}</button></div>
    <div class="ct-tfeed" id="ctTFeed">${msgHtml(C.thread, null, true)}<div class="ct-day"><span>রিপ্লাই</span></div>${C.threadMsgs.map((m, i) => msgHtml(m, C.threadMsgs[i - 1] || null, true)).join('')}</div><div id="ctTComp"></div>`;
  drawComposer('ctTComp', C.thread._id);
  const ta = el.querySelector('.ct-box textarea'); if (ta && draft) ta.value = draft;
  const f = document.getElementById('ctTFeed'); if (f) requestAnimationFrame(() => { f.scrollTop = f.scrollHeight; });
  void toBottom;
}

// ---------- composer ----------
function mentionOptions(q) {
  const b = C.boot; q = q.toLowerCase();
  const opts = [{ label: 'সবাই', sub: 'সবার কাছে নোটিফিকেশন', ins: 'সবাই' }, ...b.teams.filter((t) => t.kind !== 'ceo').map((t) => ({ label: t.name, sub: 'পুরো টিম', ins: t.name, color: t.color, logo: t.logo })), ...b.people.map((p) => ({ label: p.name, sub: p.title || p.team, ins: p.name, photo: p.photo, color: p.color }))];
  return opts.filter((o) => !q || o.label.toLowerCase().includes(q)).slice(0, 8);
}
function wireComposer(box) {
  const ta = box.querySelector('textarea'); const list = box.querySelector('.ct-mlist'); const pre = box.querySelector('.ct-pre');
  const parent = box.dataset.parent; let img = ''; let urgent = false; let pick = 0; let opts = [];
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; };
  const atQuery = () => { const v = ta.value.slice(0, ta.selectionStart); const m = /(^|\s)@([^\s@]{0,30})$/.exec(v); return m ? m[2] : null; };
  const showList = () => {
    const q = atQuery(); if (q == null) { list.classList.add('hide'); return; }
    opts = mentionOptions(q); pick = 0;
    if (!opts.length) { list.classList.add('hide'); return; }
    list.innerHTML = opts.map((o, i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-i="${i}">${o.logo || o.photo ? `<span class="ct-av sm"><img src="${esc(o.logo || o.photo)}" alt=""></span>` : `<span class="ct-av sm" style="--c:${esc(o.color || '#FF5C00')}">${o.label === 'সবাই' ? '@' : esc(ini(String(o.label).replace(/^team\s+/i, '')))}</span>`}<b>${esc(o.label)}</b><small>${esc(o.sub || '')}</small></button>`).join('');
    list.classList.remove('hide');
  };
  const insert = (o) => {
    const pos = ta.selectionStart; const before = ta.value.slice(0, pos).replace(/@([^\s@]{0,30})$/, '@' + o.ins + ' ');
    ta.value = before + ta.value.slice(pos); ta.focus(); ta.selectionStart = ta.selectionEnd = before.length; list.classList.add('hide'); grow();
  };
  const send = async () => {
    const text = ta.value.trim(); if (!text && !img) return;
    const btn = box.querySelector('[data-c=send]'); btn.disabled = true;
    try {
      const m = await post('/api/chat/msgs', { ch: C.ch, text, img, parent, urgent, mid: mid() });
      ta.value = ''; img = ''; urgent = false; pre.classList.add('hide'); pre.innerHTML = ''; box.querySelector('[data-c=urgent]')?.classList.remove('on'); grow();
      if (parent) { if (!C.threadMsgs.some((x) => x._id === m._id)) C.threadMsgs.push(m); drawThread(true); } else upsert(m);
    } catch (e) { errToast(e); }
    btn.disabled = false; ta.focus();
  };
  ta.addEventListener('input', () => { grow(); showList(); });
  ta.addEventListener('keydown', (e) => {
    if (!list.classList.contains('hide') && opts.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); pick = (pick + (e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length; list.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === pick)); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insert(opts[pick]); return; }
      if (e.key === 'Escape') { list.classList.add('hide'); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  list.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); insert(opts[Number(b.dataset.i)]); } });
  ta.addEventListener('paste', async (e) => { const f = [...(e.clipboardData || {}).files || []].find((x) => /^image\//.test(x.type)); if (f) { e.preventDefault(); attach(f); } });
  const attach = async (f) => {
    pre.classList.remove('hide'); pre.innerHTML = '<span class="ct-up">ছবি আপলোড হচ্ছে…</span>';
    try { img = await uploadImage(f, 1600); pre.innerHTML = `<span class="ct-thumb"><img src="${esc(img)}" alt=""><button type="button" data-c="unimg" aria-label="ছবি বাদ">×</button></span>`; } catch (err) { img = ''; pre.classList.add('hide'); errToast(err); }
  };
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    const k = b.dataset.c;
    if (k === 'send') send();
    else if (k === 'at') { ta.focus(); const p = ta.selectionStart; ta.value = ta.value.slice(0, p) + (p && !/\s$/.test(ta.value.slice(0, p)) ? ' @' : '@') + ta.value.slice(p); ta.selectionStart = ta.selectionEnd = p + (p && !/\s$/.test(ta.value.slice(0, p - 0)) ? 2 : 1); showList(); }
    else if (k === 'urgent') { urgent = !urgent; b.classList.toggle('on', urgent); ta.focus(); if (urgent) toast('জরুরি: সবাইকে "✓ বুঝেছি" চাপতে হবে'); }
    else if (k === 'unimg') { img = ''; pre.classList.add('hide'); pre.innerHTML = ''; ta.focus(); }
    else if (k === 'emoji') emojiPop(b, (em) => { const p = ta.selectionStart; ta.value = ta.value.slice(0, p) + em + ta.value.slice(p); ta.focus(); ta.selectionStart = ta.selectionEnd = p + em.length; }, FUN);
  });
  box.querySelector('[data-c=file]').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) attach(f); });
}
function emojiPop(anchor, onPick, set) {
  document.querySelectorAll('.ct-emo').forEach((x) => x.remove());
  const pop = document.createElement('div'); pop.className = 'ct-emo';
  pop.innerHTML = set.map((e) => `<button type="button">${e}</button>`).join('');
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect(); const w = pop.offsetWidth; const h = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + 'px';
  pop.style.top = (r.top - h - 8 > 8 ? r.top - h - 8 : r.bottom + 8) + 'px';
  pop.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { onPick(b.textContent); pop.remove(); } });
  setTimeout(() => document.addEventListener('click', function off(ev) { if (!pop.contains(ev.target)) { pop.remove(); document.removeEventListener('click', off); } }), 0);
}

// ---------- clicks inside the panel ----------
function findMsg(id) { return C.msgs.find((m) => m._id === id) || C.threadMsgs.find((m) => m._id === id) || (C.thread && C.thread._id === id ? C.thread : null); }
function wire(o) {
  o.addEventListener('click', async (e) => {
    const t = e.target;
    const x = t.closest('[data-x]');
    if (x) {
      const k = x.dataset.x;
      if (k === 'close') return closeChat();
      if (k === 'fabtoggle') return setFabHidden(!fabHidden());
      if (k === 'back') return document.querySelector('.ct-panel').classList.remove('in-ch');
      if (k === 'info') { C.info = !C.info; C.thread = null; drawHead(); return drawInfo(); }
      if (k === 'sound') { try { localStorage.setItem(SOUND_KEY, soundOn() ? '0' : '1'); } catch { /* */ } if (soundOn()) ding(); drawHead(); return toast(soundOn() ? 'সাউন্ড চালু' : 'সাউন্ড বন্ধ'); }
      if (k === 'closeThread') { C.thread = null; document.querySelector('.ct-panel').classList.remove('thread-on'); return drawInfo(); }
      if (k === 'profile') return profileModal();
      if (k === 'teamEdit') return teamModal(x.dataset.team);
      if (k === 'older') {
        const r = await get(`/api/chat/msgs?ch=${encodeURIComponent(C.ch)}&before=${encodeURIComponent(C.msgs[0].at)}`).catch(() => null);
        if (r) { const feed = document.getElementById('ctFeed'); const h = feed.scrollHeight; C.msgs = [...r.msgs, ...C.msgs]; C.more = r.more; drawFeed(); feed.scrollTop = feed.scrollHeight - h; }
        return;
      }
    }
    const ch = t.closest('[data-ch]'); if (ch && !t.closest('.ct-feed')) return selectCh(ch.dataset.ch);
    const v = t.closest('[data-view]'); if (v) { C.view = v.dataset.view; return drawView(); }
    const im = t.closest('[data-img]'); if (im) return modal({ title: 'ছবি', wide: true, body: `<img src="${esc(im.dataset.img)}" alt="" style="width:100%;border-radius:12px">`, foot: `<a class="btn" href="${esc(im.dataset.img)}" target="_blank" rel="noopener">নতুন ট্যাবে খুলুন</a>` });
    const sale = t.closest('[data-sale]'); if (sale) { const { openSaleDrawer } = await import('./pages/sales.js'); return openSaleDrawer(sale.dataset.sale); }
    const per = t.closest('[data-person]'); if (per) return personCard(per.dataset.person);
    const a = t.closest('[data-a]'); if (!a) return;
    const row = a.closest('[data-id]'); const m = row && findMsg(row.dataset.id); if (!m) return;
    const k = a.dataset.a;
    try {
      if (k === 'react') upsert(await post(`/api/chat/msgs/${m._id}/react`, { e: a.dataset.e, mid: mid() }));
      else if (k === 'emo') emojiPop(a, async (em) => { try { upsert(await post(`/api/chat/msgs/${m._id}/react`, { e: em, mid: mid() })); } catch (err) { errToast(err); } }, C.boot.emoji);
      else if (k === 'ack') upsert(await post(`/api/chat/msgs/${m._id}/ack`));
      else if (k === 'pin') { upsert(await post(`/api/chat/msgs/${m._id}/pin`)); toast(m.pinned ? 'পিন সরানো হলো' : '📌 পিন করা হলো'); }
      else if (k === 'thread') openThread(m.parent || m._id);
      else if (k === 'copy') { await navigator.clipboard.writeText(m.text); toast('কপি হয়েছে'); }
      else if (k === 'edit') editModal(m);
      else if (k === 'del') { if (await confirmBox('মেসেজটা মুছে ফেলবেন?', 'মুছুন')) { await del(`/api/chat/msgs/${m._id}`); } }
    } catch (err) { errToast(err); }
  });
  o.addEventListener('input', (e) => {
    if (e.target.id !== 'ctSearch') return;
    C.search = e.target.value; clearTimeout(o._st);
    o._st = setTimeout(async () => {
      const q = C.search.trim(); if (q.length < 2) { C.view = 'msgs'; return drawFeed(true); }
      const r = await get('/api/chat/search?q=' + encodeURIComponent(q)).catch(() => ({ msgs: [] }));
      C.view = 'search'; drawTabs();
      const el = document.getElementById('ctFeed');
      el.innerHTML = `<div class="ct-sr"><b>"${esc(q)}" — ${r.msgs.length}টা মেসেজ</b>${r.msgs.map((m) => `<button type="button" class="ct-srr" data-ch="${esc(m.ch)}">${av(m.from, 'sm')}<span><small>${esc(m.from.name)} · ${esc(chName(m.ch))} · ${dayLabel(dayKey(m.at))} ${hm(m.at)}</small>${rich(m.text).slice(0, 400)}</span></button>`).join('')}</div>`;
      el.querySelectorAll('.ct-srr').forEach((b) => b.addEventListener('click', () => { C.search = ''; selectCh(b.dataset.ch); }));
    }, 300);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && C.open && !document.querySelector('.overlay')) closeChat(); });
}
function editModal(m) {
  modal({
    title: 'মেসেজ এডিট', body: `<textarea id="ctEd" rows="4" style="width:100%">${esc(m.text)}</textarea>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (root, close) => { root.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => { try { upsert(await put(`/api/chat/msgs/${m._id}`, { text: root.querySelector('#ctEd').value })); close(); } catch (err) { errToast(err); } }); },
  });
}
function personCard(key) {
  const p = C.boot.people.find((x) => x.key === key) || (C.msgs.find((m) => m.from.key === key) || {}).from; if (!p) return;
  const dm = p.userId ? `dm:${[S.user._id, p.userId].sort().join('|')}` : '';
  const teamUser = !p.userId && C.boot.dms.find((d) => d.role === 'team' && d.teamId === p.teamId);
  const target = dm || (teamUser && teamUser.id);
  modal({
    title: '', body: `<div class="ct-pcard">${p.photo ? `<div class="ct-pbg" style="background-image:url('${esc(p.photo)}')"></div>` : `<div class="ct-pbg" style="--c:${esc(p.color || '#FF5C00')}"></div>`}${av(p, 'xl')}<b>${esc(p.name)}</b><small>${esc([p.title, p.team && p.team !== p.title ? p.team : ''].filter(Boolean).join(' · '))}</small>${p.status ? `<span class="ct-st">${esc(p.status)}</span>` : ''}${p.bio ? `<p>${esc(p.bio)}</p>` : ''}</div>`,
    foot: target && target !== C.ch && !(p.userId === S.user._id) ? `<button class="btn primary" data-ok>${icon('chat')} মেসেজ দিন</button>` : '',
    onMount: (root, close) => { const b = root.querySelector('[data-ok]'); if (b) b.onclick = () => { close(); selectCh(target); }; },
  });
}
function profileModal() {
  const me = C.boot.me; const isTeamLogin = me.role === 'team';
  let photo = me.profile.photo || '';
  const body = `<div class="stack">
    ${isTeamLogin ? `<label class="field">আমি কে? <small class="muted">(এই ডিভাইস থেকে যে লিখবে — তার নাম আর ছবি দেখাবে)</small><select id="ctMid"><option value="">${esc(me.name)} (পুরো টিম)</option>${me.members.map((m) => `<option value="${m._id}" ${m._id === me.mid ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}
    <div class="ct-pedit"><label class="ct-pph">${photo ? `<img src="${esc(photo)}" alt="">` : icon('image')}<input type="file" accept="image/*" hidden id="ctPF"><span>ছবি বদলান</span></label>
      <div class="grow stack"><label class="field">স্ট্যাটাস<input id="ctSt" maxlength="60" value="${esc(me.profile.status || '')}" placeholder="যেমন: ক্লায়েন্ট কলে আছি"></label>
      <div class="ct-sts">${ST_PRESETS.map((s) => `<button type="button" class="chip" data-st="${esc(s)}">${esc(s)}</button>`).join('')}<button type="button" class="chip" data-st="">মুছুন</button></div></div></div>
    <label class="field">আমার সম্পর্কে <small class="muted">(ঐচ্ছিক)</small><textarea id="ctBio" rows="2" maxlength="200" placeholder="কী কাজ করি, কোন সার্ভিসে এক্সপার্ট…">${esc(me.profile.bio || '')}</textarea></label></div>`;
  modal({
    title: 'আমার চ্যাট প্রোফাইল', body, foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (root, close) => {
      const midSel = root.querySelector('#ctMid');
      if (midSel) midSel.onchange = async () => { try { localStorage.setItem(MID_KEY, midSel.value); } catch { /* */ } C.boot = await get('/api/chat/boot?mid=' + encodeURIComponent(midSel.value)); close(); drawSide(); profileModal(); };
      root.querySelectorAll('[data-st]').forEach((b) => { b.onclick = () => { root.querySelector('#ctSt').value = b.dataset.st; }; });
      root.querySelector('#ctPF').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { photo = await uploadImage(f, 512); const ph = root.querySelector('.ct-pph'); ph.querySelectorAll('img, svg').forEach((x) => x.remove()); ph.insertAdjacentHTML('afterbegin', `<img src="${esc(photo)}" alt="">`); } catch (err) { errToast(err); } };
      root.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        try {
          await put('/api/chat/profile', { mid: mid(), photo, status: root.querySelector('#ctSt').value, bio: root.querySelector('#ctBio').value });
          C.boot = await get('/api/chat/boot?mid=' + encodeURIComponent(mid())); close(); drawSide(); drawInfo(); toast('প্রোফাইল সেভ হয়েছে', 'ok');
        } catch (err) { errToast(err); }
      });
    },
  });
}
function teamModal(teamId) {
  const t = C.boot.teams.find((x) => x._id === teamId); if (!t) return;
  let logo = t.logo; let cover = t.cover;
  modal({
    title: `${t.name} — টিম প্রোফাইল`,
    body: `<div class="stack"><label class="ct-cov" id="ctCov" style="${cover ? `background-image:url('${esc(cover)}')` : `--c:${esc(t.color || '#FF5C00')}`}"><input type="file" accept="image/*" hidden id="ctCF"><span>${icon('image')} কভার ছবি</span></label>
      <div class="ct-pedit"><label class="ct-pph" id="ctLogo">${logo ? `<img src="${esc(logo)}" alt="">` : icon('image')}<input type="file" accept="image/*" hidden id="ctLF"><span>টিম লোগো</span></label>
      <label class="field grow">টিমের মটো / স্লোগান<input id="ctMotto" maxlength="80" value="${esc(t.motto || '')}" placeholder="যেমন: আমরাই এক নম্বর 🔥"></label></div></div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ</button>',
    onMount: (root, close) => {
      root.querySelector('#ctCF').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { cover = await uploadImage(f, 1400); root.querySelector('#ctCov').style.backgroundImage = `url('${cover}')`; } catch (err) { errToast(err); } };
      root.querySelector('#ctLF').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { logo = await uploadImage(f, 400, { alpha: true }); const l = root.querySelector('#ctLogo'); const img = l.querySelector('img') || document.createElement('img'); img.src = logo; if (!img.isConnected) { l.querySelector('svg')?.remove(); l.prepend(img); } } catch (err) { errToast(err); } };
      root.querySelector('[data-ok]').onclick = (ev) => withBusy(ev.target, async () => {
        try { await put('/api/chat/team/' + teamId, { logo, cover, motto: root.querySelector('#ctMotto').value }); C.boot = await get('/api/chat/boot?mid=' + encodeURIComponent(mid())); close(); drawSide(); drawHead(); drawInfo(); toast('টিম প্রোফাইল সেভ হয়েছে', 'ok'); } catch (err) { errToast(err); }
      });
    },
  });
}

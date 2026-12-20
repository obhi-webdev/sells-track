'use strict';
// ================= TEAM CHAT =================
// Channels: সবাই (everyone), ঘোষণা (only the CEO writes), মিটিং, one channel per team (that team + CEO + Accounts),
// and direct messages between two logins. Messages arrive live through a long-poll (/api/chat/wait),
// so nothing extra is needed on the server. Pictures use the existing /api/upload (stored in the database).
// Who is writing: the login, plus (for a shared team login) the member who picked "আমি কে" on that device.

const EMOJI = ['👍', '❤️', '😂', '🎉', '🔥', '👏', '💪', '👀', '🙏', '✅', '😮', '😢'];
const EDIT_MS = 5 * 60 * 1000;

function register(h) {
  const { route, db, calc, fail, str, isCeo, log } = h;
  const now = () => new Date().toISOString();
  const team = (id) => db.get('teams', id) || null;
  const activeTeams = () => db.all('teams', (t) => t.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name)));
  const userName = (u) => (u.role === 'team' ? (team(u.teamId) || {}).name || u.name : u.name || u.username);

  // ---------- channels ----------
  const BASE = [
    { id: 'all', name: 'সবাই', icon: 'users', kind: 'all', about: 'পুরো MOAS BD টিম' },
    { id: 'announce', name: 'ঘোষণা', icon: 'megaphone', kind: 'announce', about: 'শুধু CEO লেখেন — বাকিরা রিঅ্যাকশন দিতে পারেন' },
    { id: 'meet', name: 'মিটিং', icon: 'calendar', kind: 'meet', about: 'মিটিংয়ের সময়, এজেন্ডা আর আলোচনা' },
  ];
  const dmId = (a, b) => 'dm:' + [a, b].sort().join('|');
  function channelsFor(u) {
    const list = [...BASE];
    activeTeams().filter((t) => t.kind !== 'ceo').forEach((t) => {
      if (u.role === 'team' && u.teamId !== t._id) return;
      list.push({ id: 'team:' + t._id, name: t.name, kind: 'team', teamId: t._id, color: t.color || '', about: `${t.name}-এর নিজের চ্যানেল` });
    });
    return list;
  }
  function canSee(u, ch) {
    if (!ch) return false;
    if (BASE.some((b) => b.id === ch)) return true;
    if (ch.startsWith('team:')) { const t = team(ch.slice(5)); return !!t && (u.role !== 'team' || u.teamId === t._id); }
    if (ch.startsWith('dm:')) return ch.slice(3).split('|').includes(u._id);
    return false;
  }
  // who must press "বুঝেছি" on a জরুরি message: the logins it mentions, else everyone in the channel
  function ackUsers(ch, mentions, fromUid) {
    const aud = audience(ch).filter((x) => x._id !== fromUid);
    if (!mentions || mentions.all) return aud;
    const teams = new Set([...(mentions.teams || []), ...(mentions.members || []).map((id) => (db.get('members', id) || {}).teamId)]);
    const picked = aud.filter((x) => (x.role === 'team' && teams.has(x.teamId)) || (mentions.users || []).includes(x._id));
    return picked.length ? picked : aud;
  }
  const canWrite = (u, ch) => canSee(u, ch) && (ch !== 'announce' || isCeo(u));
  // the users who should hear about a message in this channel
  function audience(ch) {
    const users = db.all('users', (x) => x.active !== false);
    if (ch.startsWith('team:')) { const tid = ch.slice(5); return users.filter((x) => x.role !== 'team' || x.teamId === tid); }
    if (ch.startsWith('dm:')) { const ids = ch.slice(3).split('|'); return users.filter((x) => ids.includes(x._id)); }
    return users;
  }

  // ---------- people / profiles ----------
  const profKey = (u, mid) => (mid ? 'm:' + mid : 'u:' + u._id);
  const prof = (key) => db.get('chatProfiles', key) || {};
  function memberOf(u, mid) {
    if (!mid || u.role !== 'team') return null;
    const m = db.get('members', mid); return m && m.teamId === u.teamId && m.active !== false ? m : null;
  }
  function person(key) { // display info for a sender key ("u:<id>" or "m:<id>")
    if (key === 'bot') return { key, name: 'Sales Track', photo: '', title: 'বট', bot: true, team: '', teamId: '', color: '#16A34A', status: '', bio: '' };
    const p = prof(key);
    if (key.startsWith('m:')) {
      const m = db.get('members', key.slice(2)) || {}; const t = team(m.teamId) || {};
      return { key, name: m.name || '—', photo: p.photo || m.photo || '', title: m.designation || t.name || '', team: t.name || '', teamId: m.teamId || '', color: t.color || '', status: p.status || '', bio: p.bio || '' };
    }
    const u = db.get('users', key.slice(2)) || {}; const t = team(u.teamId) || {};
    return { key, name: userName(u), photo: p.photo || '', title: u.role === 'ceo' ? 'CEO' : u.role === 'accounts' ? 'Accounts' : t.name || '', team: t.name || '', teamId: u.teamId || '', color: t.color || '', status: p.status || '', bio: p.bio || '', userId: u._id, role: u.role };
  }
  function teamProfile(t) {
    const p = db.get('teamProfiles', t._id) || {};
    return { _id: t._id, name: t.name, color: t.color || '', logo: p.logo || '', cover: p.cover || '', motto: p.motto || '', kind: t.kind || '' };
  }
  const imgOk = (x) => !x || /^\/media\/[A-Za-z0-9_-]{6,40}$/.test(x) || /^\/uploads\/[A-Za-z0-9_.-]{3,80}$/.test(x); // older member photos live under /uploads

  // ---------- live delivery (long-poll) ----------
  let seq = 0; const events = []; const waiters = new Set();
  function emit(ev) {
    ev.seq = ++seq; ev.at = now(); events.push(ev); if (events.length > 500) events.splice(0, events.length - 500);
    waiters.forEach((w) => w.check());
  }
  function view(m, u) {
    const r = {};
    Object.entries(m.reacts || {}).forEach(([e, ks]) => { if (ks.length) r[e] = { n: ks.length, mine: ks.some((k) => k === 'u:' + u._id || k.startsWith('u:' + u._id + '/')), who: ks.slice(0, 12).map((k) => person(k.split('/')[1] || k).name) }; });
    const replies = m.parent ? 0 : db.all('chatMsgs', (x) => x.parent === m._id && !x.deleted);
    return {
      _id: m._id, ch: m.ch, at: m.at, from: person(m.from), text: m.deleted ? '' : m.text, img: m.deleted ? '' : m.img || '', deleted: !!m.deleted, edited: !!m.edited,
      parent: m.parent || '', urgent: !!m.urgent, kind: m.kind || 'text', card: m.card || null, pinned: !!m.pinned,
      reacts: r, mine: m.uid === u._id,
      acks: m.urgent ? { n: (m.acks || []).length, total: m.ackTotal || 0, me: (m.acks || []).includes(u._id), who: (m.acks || []).map((id) => userName(db.get('users', id) || {})), left: ackUsers(m.ch, m.mentions, m.uid).filter((x) => !(m.acks || []).includes(x._id)).map(userName), mustAck: ackUsers(m.ch, m.mentions, m.uid).some((x) => x._id === u._id) } : null,
      replies: m.parent ? 0 : replies.length, lastReply: m.parent ? '' : (replies.sort((a, b) => b.at.localeCompare(a.at))[0] || {}).at || '',
      mentions: m.mentions || null,
    };
  }
  // does this message call out this login?
  function mentionsUser(m, u) {
    const mt = m.mentions || {}; if (!mt) return false;
    if (mt.all) return true;
    if (u.role === 'team' && (mt.teams || []).includes(u.teamId)) return true;
    if ((mt.users || []).includes(u._id)) return true;
    if (u.role === 'team' && (mt.members || []).some((id) => (db.get('members', id) || {}).teamId === u.teamId)) return true;
    return false;
  }
  function parseMentions(text) {
    const out = { all: false, teams: [], members: [], users: [] };
    const low = String(text).toLowerCase();
    if (/@(সবাই|all|everyone|everybody)\b/i.test(text) || /@সবাই/.test(text)) out.all = true;
    activeTeams().forEach((t) => { const n = String(t.name).toLowerCase(); if (low.includes('@' + n) || low.includes('@' + n.replace(/^team\s+/, ''))) out.teams.push(t._id); });
    db.all('members', (m) => m.active !== false).forEach((m) => { if (m.name && low.includes('@' + String(m.name).toLowerCase())) out.members.push(m._id); });
    db.all('users', (x) => x.active !== false && x.role !== 'team').forEach((x) => { const n = String(x.name || x.username || '').toLowerCase(); if (n && low.includes('@' + n)) out.users.push(x._id); });
    if (/@ceo\b/i.test(text)) { const c = db.find('users', (x) => x.role === 'ceo'); if (c) out.users.push(c._id); }
    return out.all || out.teams.length || out.members.length || out.users.length ? out : null;
  }

  // ---------- unread ----------
  const readsOf = (u) => (db.get('chatReads', u._id) || {}).ch || {};
  function unread(u) {
    const r = readsOf(u); const out = {}; let mentions = 0;
    db.all('chatMsgs', (m) => !m.deleted && !m.parent && m.uid !== u._id && canSee(u, m.ch) && m.at > (r[m.ch] || u.chatSince || '')).forEach((m) => {
      const o = out[m.ch] = out[m.ch] || { n: 0, at: 0 }; o.n++; if (mentionsUser(m, u) || (m.urgent && !(m.acks || []).includes(u._id) && ackUsers(m.ch, m.mentions, m.uid).some((x) => x._id === u._id))) { o.at++; mentions++; }
    });
    return { byCh: out, total: Object.values(out).reduce((a, x) => a + x.n, 0), mentions };
  }
  async function markRead(u, ch) {
    const cur = db.get('chatReads', u._id); const map = { ...((cur && cur.ch) || {}), [ch]: now() };
    if (cur) await db.update('chatReads', u._id, { ch: map }); else await db.insert('chatReads', { _id: u._id, ch: map });
  }

  // ---------- routes ----------
  route('GET', '/api/chat/boot', async (ctx) => {
    const u = ctx.user;
    if (!u.chatSince) await db.update('users', u._id, { chatSince: now() }).catch(() => {}); // old messages don't count as unread on the first day
    const others = db.all('users', (x) => x.active !== false && x._id !== u._id);
    const dms = others.map((x) => ({ id: dmId(u._id, x._id), name: userName(x), kind: 'dm', userId: x._id, role: x.role, teamId: x.teamId || '', color: (team(x.teamId) || {}).color || '', photo: prof('u:' + x._id).photo || (team(x.teamId) && (db.get('teamProfiles', x.teamId) || {}).logo) || '' }));
    const mid = memberOf(u, ctx.query.mid) ? ctx.query.mid : '';
    return {
      me: { userId: u._id, role: u.role, teamId: u.teamId || '', name: userName(u), mid, profile: person(profKey(u, mid)), members: u.role === 'team' ? db.all('members', (m) => m.teamId === u.teamId && m.active !== false).map((m) => ({ _id: m._id, name: m.name, photo: prof('m:' + m._id).photo || m.photo || '' })) : [] },
      channels: channelsFor(u), dms, unread: unread(u), seq, emoji: EMOJI,
      teams: activeTeams().map(teamProfile),
      people: [...db.all('members', (m) => m.active !== false).map((m) => person('m:' + m._id)), ...db.all('users', (x) => x.active !== false && x.role !== 'team').map((x) => person('u:' + x._id))],
    };
  });
  route('GET', '/api/chat/msgs', async (ctx) => {
    const u = ctx.user; const ch = String(ctx.query.ch || ''); if (!canSee(u, ch)) fail(403, 'এই চ্যানেল দেখা যাবে না');
    const parent = String(ctx.query.parent || ''); const before = String(ctx.query.before || '');
    let list = db.all('chatMsgs', (m) => m.ch === ch && (parent ? m.parent === parent || m._id === parent : !m.parent) && (!before || m.at < before));
    if (ctx.query.pinned) list = db.all('chatMsgs', (m) => m.ch === ch && m.pinned && !m.deleted);
    list.sort((a, b) => a.at.localeCompare(b.at));
    const more = list.length > 60; list = list.slice(-60);
    if (!parent && !before) await markRead(u, ch);
    return { msgs: list.map((m) => view(m, u)), more };
  });
  route('POST', '/api/chat/msgs', async (ctx) => {
    const u = ctx.user; const b = ctx.body; const ch = String(b.ch || '');
    if (!canWrite(u, ch)) fail(403, ch === 'announce' ? 'ঘোষণা চ্যানেলে শুধু CEO লিখতে পারেন' : 'এই চ্যানেলে লেখা যাবে না');
    const text = str(b.text, 4000); const img = String(b.img || '');
    if (!text && !img) fail(400, 'কিছু লিখুন');
    if (!imgOk(img)) fail(400, 'ছবি ঠিক নয়');
    const parent = String(b.parent || '');
    if (parent) { const p = db.get('chatMsgs', parent); if (!p || p.ch !== ch) fail(400, 'মূল মেসেজ পাওয়া যায়নি'); }
    const m = memberOf(u, b.mid); const urgent = !!b.urgent && !parent; const mentions = parseMentions(text);
    const doc = await db.insert('chatMsgs', { ch, at: now(), uid: u._id, from: profKey(u, m && m._id), text, img, parent, urgent, acks: [], ackTotal: urgent ? ackUsers(ch, mentions, u._id).length : 0, reacts: {}, mentions });
    await markRead(u, ch);
    emit({ type: 'msg', ch, id: doc._id, parent });
    if (parent) emit({ type: 'upd', ch, id: parent, parent: '' }); // the reply count under the first message
    return view(doc, u);
  });
  const own = (ctx) => {
    const m = db.get('chatMsgs', ctx.params.id); if (!m || !canSee(ctx.user, m.ch)) fail(404, 'মেসেজ পাওয়া যায়নি'); return m;
  };
  route('PUT', '/api/chat/msgs/:id', async (ctx) => {
    const m = own(ctx); if (m.uid !== ctx.user._id) fail(403, 'শুধু নিজের মেসেজ এডিট করা যায়');
    if (Date.now() - Date.parse(m.at) > EDIT_MS) fail(400, '৫ মিনিট পার হয়ে গেছে — এখন আর এডিট করা যাবে না');
    const text = str(ctx.body.text, 4000); if (!text && !m.img) fail(400, 'কিছু লিখুন');
    await db.update('chatMsgs', m._id, { text, edited: true, mentions: parseMentions(text) });
    emit({ type: 'upd', ch: m.ch, id: m._id, parent: m.parent || '' });
    return view(db.get('chatMsgs', m._id), ctx.user);
  });
  route('DELETE', '/api/chat/msgs/:id', async (ctx) => {
    const m = own(ctx); const mine = m.uid === ctx.user._id;
    if (!isCeo(ctx.user) && !(mine && Date.now() - Date.parse(m.at) <= EDIT_MS)) fail(403, mine ? '৫ মিনিট পার হয়ে গেছে — এখন শুধু CEO মুছতে পারেন' : 'অন্যের মেসেজ মোছা যায় না');
    await db.update('chatMsgs', m._id, { deleted: true, text: '', img: '', pinned: false, deletedBy: ctx.user._id });
    if (!mine) await log(ctx, 'delete', 'chat', m._id, 'চ্যাটের একটা মেসেজ মুছে ফেলা হলো');
    emit({ type: 'upd', ch: m.ch, id: m._id, parent: m.parent || '' });
    return { ok: true };
  });
  route('POST', '/api/chat/msgs/:id/react', async (ctx) => {
    const m = own(ctx); const e = String(ctx.body.e || ''); if (!EMOJI.includes(e)) fail(400, 'ইমোজি ঠিক নয়');
    const mm = memberOf(ctx.user, ctx.body.mid); const key = 'u:' + ctx.user._id + (mm ? '/m:' + mm._id : '');
    const reacts = { ...(m.reacts || {}) }; const list = [...(reacts[e] || [])];
    const i = list.findIndex((k) => k === key || k.startsWith('u:' + ctx.user._id + '/') || k === 'u:' + ctx.user._id);
    if (i >= 0) list.splice(i, 1); else list.push(key);
    reacts[e] = list; await db.update('chatMsgs', m._id, { reacts });
    emit({ type: 'upd', ch: m.ch, id: m._id, parent: m.parent || '' });
    return view(db.get('chatMsgs', m._id), ctx.user);
  });
  route('POST', '/api/chat/msgs/:id/ack', async (ctx) => {
    const m = own(ctx); if (!m.urgent) fail(400, 'এটা জরুরি মেসেজ নয়');
    if (!(m.acks || []).includes(ctx.user._id)) { await db.update('chatMsgs', m._id, { acks: [...(m.acks || []), ctx.user._id] }); emit({ type: 'upd', ch: m.ch, id: m._id, parent: '' }); }
    return view(db.get('chatMsgs', m._id), ctx.user);
  });
  route('POST', '/api/chat/msgs/:id/pin', async (ctx) => {
    const m = own(ctx); const t = m.ch.startsWith('team:') ? m.ch.slice(5) : '';
    if (!isCeo(ctx.user) && !(t && ctx.user.role === 'team' && ctx.user.teamId === t) && !m.ch.startsWith('dm:')) fail(403, 'এখানে শুধু CEO পিন করতে পারেন');
    await db.update('chatMsgs', m._id, { pinned: !m.pinned });
    emit({ type: 'upd', ch: m.ch, id: m._id, parent: m.parent || '' });
    return view(db.get('chatMsgs', m._id), ctx.user);
  });
  route('POST', '/api/chat/read', async (ctx) => { const ch = String(ctx.body.ch || ''); if (canSee(ctx.user, ch)) await markRead(ctx.user, ch); return unread(ctx.user); });
  route('GET', '/api/chat/search', async (ctx) => {
    const q = String(ctx.query.q || '').trim().toLowerCase(); if (q.length < 2) return { msgs: [] };
    const u = ctx.user;
    return { msgs: db.all('chatMsgs', (m) => !m.deleted && canSee(u, m.ch) && String(m.text || '').toLowerCase().includes(q)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40).map((m) => view(m, u)) };
  });
  // Long-poll: answers as soon as something new is visible to this login (or after ~25 s with nothing).
  route('GET', '/api/chat/wait', async (ctx) => {
    const u = ctx.user; const since = Number(ctx.query.since) || 0;
    const pick = () => events.filter((e) => e.seq > since && canSee(u, e.ch));
    const ready = () => { const list = pick(); return list.length || since > seq ? list : null; };
    let got = ready();
    if (!got) {
      got = await new Promise((resolve) => {
        const w = { check: () => { const l = ready(); if (l) { cleanup(); resolve(l); } } };
        const timer = setTimeout(() => { cleanup(); resolve([]); }, 25000);
        const cleanup = () => { clearTimeout(timer); waiters.delete(w); };
        waiters.add(w);
        if (ctx.req && ctx.req.on) ctx.req.on('close', () => { cleanup(); resolve([]); });
      });
      got = pick(); // events emitted in the same tick (a reply and its parent's count) go out together
    }
    const ids = [...new Set(got.map((e) => e.id))];
    const msgs = ids.map((id) => db.get('chatMsgs', id)).filter(Boolean).map((m) => view(m, u));
    const pings = got.filter((e) => e.type === 'msg').map((e) => db.get('chatMsgs', e.id)).filter((m) => m && m.uid !== u._id && !m.parent)
      .map((m) => ({ id: m._id, ch: m.ch, mention: mentionsUser(m, u), urgent: !!m.urgent, dm: m.ch.startsWith('dm:'), bot: m.kind === 'bot' }));
    return { seq, msgs, pings, unread: got.length ? unread(u) : null };
  });

  // ---------- profiles ----------
  route('PUT', '/api/chat/profile', async (ctx) => {
    const u = ctx.user; const m = memberOf(u, ctx.body.mid);
    if (u.role === 'team' && ctx.body.mid && !m) fail(400, 'মেম্বার পাওয়া যায়নি');
    const key = profKey(u, m && m._id); const photo = String(ctx.body.photo || '');
    if (!imgOk(photo)) fail(400, 'ছবি ঠিক নয়');
    const doc = { photo, status: str(ctx.body.status, 60), bio: str(ctx.body.bio, 200) };
    if (db.get('chatProfiles', key)) await db.update('chatProfiles', key, doc); else await db.insert('chatProfiles', { _id: key, ...doc });
    return person(key);
  });
  route('PUT', '/api/chat/team/:id', async (ctx) => {
    const u = ctx.user; const t = team(ctx.params.id); if (!t) fail(404, 'টিম পাওয়া যায়নি');
    if (!isCeo(u) && !(u.role === 'team' && u.teamId === t._id)) fail(403, 'শুধু এই টিম বা CEO বদলাতে পারে');
    const logo = String(ctx.body.logo || ''); const cover = String(ctx.body.cover || '');
    if (!imgOk(logo) || !imgOk(cover)) fail(400, 'ছবি ঠিক নয়');
    const doc = { logo, cover, motto: str(ctx.body.motto, 80) };
    if (db.get('teamProfiles', t._id)) await db.update('teamProfiles', t._id, doc); else await db.insert('teamProfiles', { _id: t._id, ...doc });
    await log(ctx, 'update', 'team', t._id, `${t.name}-এর টিম প্রোফাইল বদলানো হলো`);
    return teamProfile(t);
  });

  // ---------- Sales Track bot: a card in "সবাই" for every new sale ----------
  let botSince = now();
  async function botTick() {
    const t = now(); const since = botSince; botSince = t;
    const list = db.all('sales', (x) => String(x.createdAt) > since && String(x.createdAt) <= t && x.status !== 'cancelled');
    for (const x of list) {
      const v = calc.saleView(x); const c = db.get('clients', x.clientId) || {}; const tm = team(x.teamId) || {};
      const by = db.get('users', x.createdBy);
      const card = { type: 'sale', saleId: x._id, team: tm.name || '', color: tm.color || '', client: c.name || c.pageName || '', amount: v.total, service: (v.items || []).map((i) => i.name).join(' + '), isNew: !!x.isNewClient, by: by ? userName(by) : '' };
      const doc = await db.insert('chatMsgs', { ch: 'all', at: now(), uid: 'bot', from: 'bot', kind: 'bot', text: '', card, reacts: {}, acks: [] });
      emit({ type: 'msg', ch: 'all', id: doc._id, parent: '' });
    }
  }
  setInterval(() => { botTick().catch(() => {}); }, 15000).unref?.();

  return { emit };
}

module.exports = { register, EMOJI };

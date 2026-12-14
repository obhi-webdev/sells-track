import { S, get, post, put, del, esc, icon, mount, modal, confirmBox, toast, errToast, withBusy, formData, isCeo, isStaff, dateFmt, timeAgo, avatar } from '../ui.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
const PRI = { high: ['জরুরি', 'bad'], normal: ['সাধারণ', 'info'], low: ['পরে করলেও চলবে', ''] };
const ST = { todo: ['বাকি', 'warn'], doing: ['চলছে', 'info'], done: ['সম্পন্ন', 'good'] };
let tab = 'mine';

export async function tasksPage(el) {
  const [list, dir] = await Promise.all([get('/api/tasks'), get('/api/directory')]);
  const me = S.user._id;
  const mine = list.filter((t) => t.myStatus && t.myStatus !== 'done');
  const given = list.filter((t) => t.createdBy === me);
  const doneMine = list.filter((t) => t.myStatus === 'done');
  const overdue = mine.filter((t) => t.dueDate && t.dueDate < S.today);
  const tabs = [['mine', 'আমার কাজ', mine.length], ['given', 'আমি যা দিয়েছি', given.filter((t) => t.status !== 'done').length], ['done', 'সম্পন্ন', doneMine.length]];
  if (isCeo()) tabs.push(['all', 'সব টাস্ক', list.filter((t) => t.status !== 'done').length]);
  if (!tabs.some(([k]) => k === tab)) tab = 'mine';
  const pick = { mine, given, done: doneMine, all: list }[tab];

  const card = (t) => {
    const od = t.status !== 'done' && t.dueDate && t.dueDate < S.today;
    const myDone = t.myStatus === 'done';
    return `<article class="task ${t.status === 'done' ? 'is-done' : ''} ${od ? 'is-late' : ''}" data-act="open" data-id="${t._id}">
      ${t.myStatus ? `<button class="tick ${myDone ? 'on' : ''}" data-act="toggle" data-id="${t._id}" title="${myDone ? 'আবার খুলুন' : 'সম্পন্ন করুন'}">${icon('check')}</button>` : `<span class="tick ghost">${icon(t.kind === 'note' ? 'report' : 'check')}</span>`}
      <div class="grow">
        <div class="row" style="gap:6px"><b class="task-title">${esc(t.title)}</b>${t.kind === 'note' ? '<span class="chip accent">নোট</span>' : ''}<span class="chip ${PRI[t.priority][1]}">${PRI[t.priority][0]}</span></div>
        ${t.note ? `<div class="small muted task-note">${esc(t.note)}</div>` : ''}
        <div class="task-meta">
          <span>${icon('users', 'ico')} ${esc(t.label)}</span>
          <span>${icon('edit', 'ico')} ${esc(t.creatorName)}</span>
          ${t.dueDate ? `<span class="${od ? 'late' : ''}">${icon('clock', 'ico')} ${dateFmt(t.dueDate)}${od ? ' — সময় পার' : ''}</span>` : ''}
          ${t.total > 1 ? `<span>${t.doneCount}/${t.total} সম্পন্ন</span>` : ''}
          ${t.comments && t.comments.length ? `<span>${icon('message')} ${t.comments.length}</span>` : ''}
        </div>
      </div>
      <span class="chip ${ST[t.status][1]}">${ST[t.status][0]}</span>
    </article>`;
  };
  const html = `
  <div class="page-head"><div><h1>টাস্ক ও নোট</h1><p>${isCeo() ? 'যেকোনো টিম, মেম্বার বা সবাইকে কাজ ও নোট দিন — কে শেষ করল এখানেই দেখবেন' : 'আপনাকে দেওয়া কাজ শেষ হলে টিক দিন — যিনি দিয়েছেন তিনি সাথে সাথে দেখবেন'}</p></div>
    <button class="btn primary" data-act="new">${icon('plus')} নতুন টাস্ক / নোট</button></div>
  <div class="grid g4" style="margin-bottom:16px">
    <div class="card kpi"><div class="label">আমার বাকি কাজ</div><div class="value">${mine.length}</div></div>
    <div class="card kpi"><div class="label">সময় পার হয়ে গেছে</div><div class="value" style="color:${overdue.length ? 'var(--bad)' : 'inherit'}">${overdue.length}</div></div>
    <div class="card kpi"><div class="label">আমি দিয়েছি (চলমান)</div><div class="value">${given.filter((t) => t.status !== 'done').length}</div></div>
    <div class="card kpi"><div class="label">শেষ করেছি</div><div class="value">${doneMine.length}</div></div>
  </div>
  <div class="card">
    <div class="tabs">${tabs.map(([k, l, n]) => `<button class="${tab === k ? 'on' : ''}" data-act="tab" data-t="${k}">${l}${n ? ` <span class="badge" style="background:var(--accent)">${n}</span>` : ''}</button>`).join('')}</div>
    <div class="task-list">${pick.length ? pick.map(card).join('') : `<div class="empty"><div class="big">${icon('checkCircle')}</div>${tab === 'mine' ? 'আপনার কোনো কাজ বাকি নেই' : 'কিছু নেই'}</div>`}</div>
  </div>`;
  mount(el, html, {
    tab: (b) => { tab = b.dataset.t; refresh(); },
    new: () => taskForm(dir),
    toggle: async (b, e) => {
      e.stopPropagation();
      const t = list.find((x) => x._id === b.dataset.id);
      await put('/api/tasks/' + t._id, { status: t.myStatus === 'done' ? 'todo' : 'done' });
      toast(t.myStatus === 'done' ? 'আবার খোলা হলো' : 'সম্পন্ন ✓', 'ok'); refresh();
    },
    open: (b) => taskDrawer(list.find((x) => x._id === b.dataset.id), dir),
  });
}

function taskForm(dir, t = null) {
  const teamOpts = dir.teams.map((x) => `<option value="${x._id}">${esc(x.name)}</option>`).join('');
  const memOpts = dir.teams.map((tm) => { const ms = dir.members.filter((m) => m.teamId === tm._id); return ms.length ? `<optgroup label="${esc(tm.name)}">${ms.map((m) => `<option value="${m._id}">${esc(m.name)}</option>`).join('')}</optgroup>` : ''; }).join('');
  modal({
    title: t ? 'টাস্ক এডিট' : 'নতুন টাস্ক / নোট',
    body: `<form id="tf" class="stack">
      ${t ? '' : `<div class="seg" data-kind><button type="button" class="on" data-v="task">${icon('check')} টাস্ক</button><button type="button" data-v="note">${icon('report')} নোট</button></div>`}
      <label class="field">শিরোনাম<input name="title" required value="${esc(t ? t.title : '')}" placeholder="যেমন: Rahim Fashion-কে ইনভয়েস পাঠান"></label>
      <label class="field">বিস্তারিত / নোট<textarea name="note" placeholder="কী করতে হবে, কোনো লিংক বা নির্দেশনা">${esc(t ? t.note : '')}</textarea></label>
      ${t ? '' : `<div class="form-grid">
        <label class="field">কাকে দেবেন<select name="atype">
          <option value="team">একটা টিমকে</option><option value="member">নির্দিষ্ট একজনকে</option>
          ${isStaff() ? '<option value="all">সবাইকে</option>' : ''}${dir.hasAccounts ? '<option value="accounts">Accounts</option>' : ''}${!isCeo() ? '<option value="ceo">CEO</option>' : ''}</select></label>
        <label class="field" data-w="team">টিম<select name="teamId">${teamOpts}</select></label>
        <label class="field hide" data-w="member">মেম্বার<select name="memberId">${memOpts}</select></label>
      </div>`}
      <div class="form-grid">
        <label class="field">গুরুত্ব<select name="priority">${Object.entries(PRI).map(([k, [l]]) => `<option value="${k}" ${(t ? t.priority : 'normal') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field">শেষ তারিখ<input name="dueDate" type="date" value="${t && t.dueDate ? t.dueDate : ''}"></label>
      </div>
      ${!t && S.settings.smsReady ? `<label class="tsms"><input type="checkbox" name="sms" checked> <span>${icon('send')} টিমের ফোনে SMS-ও যাবে <small>(যাদের ফোন নাম্বার দেওয়া আছে)</small></span></label>` : ''}</form>`,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>${t ? 'সেভ' : 'পাঠান'}</button>`,
    onMount: (m, close) => {
      let kind = 'task';
      m.querySelectorAll('[data-kind] button').forEach((b) => b.addEventListener('click', () => { kind = b.dataset.v; m.querySelectorAll('[data-kind] button').forEach((x) => x.classList.toggle('on', x === b)); }));
      const at = m.querySelector('[name=atype]');
      if (at) at.addEventListener('change', () => { m.querySelector('[data-w=team]').classList.toggle('hide', at.value !== 'team'); m.querySelector('[data-w=member]').classList.toggle('hide', at.value !== 'member'); });
      m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
        try {
          const d = formData(m.querySelector('#tf'));
          if (t) await put('/api/tasks/' + t._id, { title: d.title, note: d.note, priority: d.priority, dueDate: d.dueDate || null });
          else await post('/api/tasks', { title: d.title, note: d.note, priority: d.priority, dueDate: d.dueDate, kind, sms: !!m.querySelector('[name=sms]:checked'), assign: { type: d.atype, teamId: d.teamId, memberId: d.memberId } });
          toast(t ? 'সেভ হয়েছে' : m.querySelector('[name=sms]:checked') ? 'পাঠানো হয়েছে ✓ — SMS-ও যাচ্ছে' : 'পাঠানো হয়েছে ✓', 'ok'); close(); refresh();
        } catch (err) { errToast(err); }
      });
    },
  });
}

function taskDrawer(t, dir) {
  modal({
    title: esc(t.title), drawer: true,
    body: `<div class="stack">
      <div class="row"><span class="chip ${ST[t.status][1]}">${ST[t.status][0]}</span><span class="chip ${PRI[t.priority][1]}">${PRI[t.priority][0]}</span>${t.kind === 'note' ? '<span class="chip accent">নোট</span>' : ''}${t.dueDate ? `<span class="chip">${icon('clock', 'ico')} ${dateFmt(t.dueDate)}</span>` : ''}</div>
      <div class="small muted">${esc(t.creatorName)} দিয়েছেন · ${timeAgo(t.createdAt)} · পাবেন: <b>${esc(t.label)}</b></div>
      ${t.note ? `<div class="card" style="box-shadow:none;background:var(--surface-2);white-space:pre-wrap">${esc(t.note)}</div>` : ''}
      ${t.myStatus ? `<div class="row"><span class="small muted">আমার অবস্থা:</span><div class="seg" data-my>${Object.entries(ST).map(([k, [l]]) => `<button type="button" data-v="${k}" class="${t.myStatus === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}
      ${t.total > 1 || t.canEdit ? `<div><h3>কে কতদূর</h3>${t.assignees.map((a) => `<div class="list-item"><span class="avatar">${esc(a.name.slice(0, 2))}</span><div class="grow">${esc(a.name)}${a.at ? `<div class="tiny muted">${timeAgo(a.at)}</div>` : ''}</div><span class="chip ${ST[a.status][1]}">${ST[a.status][0]}</span></div>`).join('')}</div>` : ''}
      <div><h3>মন্তব্য</h3><div class="comments">${(t.comments || []).map((c) => `<div class="comment"><b>${esc(c.by)}</b> <span class="tiny muted">${timeAgo(c.at)}</span><div>${esc(c.text)}</div></div>`).join('') || '<div class="small muted">এখনো কোনো মন্তব্য নেই</div>'}</div>
        <form id="cm" class="row nowrap" style="margin-top:10px"><input name="text" placeholder="মন্তব্য বা আপডেট লিখুন" class="grow"><button class="btn primary">পাঠান</button></form></div>
    </div>`,
    foot: t.canEdit ? `<button class="btn danger" data-del>${icon('trash')} মুছুন</button><button class="btn" data-edit>${icon('edit')} এডিট</button>` : '',
    onMount: (m, close) => {
      m.querySelectorAll('[data-my] button').forEach((b) => b.addEventListener('click', async () => { try { await put('/api/tasks/' + t._id, { status: b.dataset.v }); toast('আপডেট হয়েছে', 'ok'); close(); refresh(); } catch (e) { errToast(e); } }));
      m.querySelector('#cm').addEventListener('submit', async (e) => { e.preventDefault(); try { const d = formData(e.target); const nt = await post(`/api/tasks/${t._id}/comments`, d); close(); taskDrawer(nt, dir); refresh(); } catch (err) { errToast(err); } });
      const dl = m.querySelector('[data-del]'); if (dl) dl.onclick = async () => { if (await confirmBox('টাস্কটা মুছে ফেলবেন?')) { await del('/api/tasks/' + t._id); close(); refresh(); } };
      const ed = m.querySelector('[data-edit]'); if (ed) ed.onclick = () => { close(); taskForm(dir, t); };
    },
  });
}

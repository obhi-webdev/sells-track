// মার্কেটিং বাজেট — every team's monthly ad budget and the spend entered against it.
// A spend entry is any period the team chooses (1–5 Dec: $65, 6–14 Dec: $90 …); entries never
// overwrite each other, and each can hold as many screenshots as needed.
import { S, get, post, put, del, qs, esc, usd, icon, mount, modal, confirmBox, toast, errToast, withBusy, uploadImage, isCeo, isStaff, dateFmt, monthName } from '../ui.js';

const refresh = () => window.dispatchEvent(new Event('mst:refresh'));
const pad = (n) => String(n).padStart(2, '0');
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const daysIn = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const dShort = (d) => dateFmt(d).replace(/\s\d{4}$/, '');
const period = (a, b) => (a === b ? dShort(a) : a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))} – ${dShort(b)}` : `${dShort(a)} – ${dShort(b)}`);
const toneOf = (p) => (p >= 100 ? 'bad' : p >= 85 ? 'warn' : 'good');

export async function budgetPage(el) {
  const teamId = isStaff() ? S.team : '';
  const list = await get('/api/budget' + qs({ month: S.month, teamId }));
  const ceo = isCeo();
  const canBurn = S.user.role !== 'accounts';
  const month = S.month; const nDays = daysIn(month);
  const isNow = S.today.startsWith(month);
  const dayNo = isNow ? Number(S.today.slice(8)) : S.today > month ? nDays : 0;

  const tot = list.reduce((a, b) => ({ usd: a.usd + b.usd, burned: a.burned + b.burned }), { usd: 0, burned: 0 });
  const left = tot.usd - tot.burned; const p = tot.usd > 0 ? Math.round((tot.burned / tot.usd) * 100) : 0;
  const daysLeft = Math.max(0, nDays - dayNo);
  const perDay = daysLeft > 0 && left > 0 ? left / daysLeft : null;
  const shots = (b) => b.burns.reduce((a, x) => a + x.proofs.length, 0);

  // which days of the month already have an entry
  const coverage = (b) => {
    const on = new Array(nDays).fill(false);
    b.burns.forEach((x) => { for (let d = x.from; d <= x.to; d = addDays(d, 1)) if (d.startsWith(month)) on[Number(d.slice(8)) - 1] = true; });
    const lastIn = on.lastIndexOf(true) + 1;
    const gaps = []; let i = 0; const upto = Math.max(lastIn, isNow ? dayNo - 1 : nDays);
    while (i < upto) { if (!on[i]) { const s = i; while (i < upto && !on[i]) i++; gaps.push([s + 1, i]); } else i++; }
    return { on, lastIn, gaps };
  };

  const card = (b) => {
    const cv = coverage(b); const tp = b.usd > 0 ? Math.min(100, (b.burned / b.usd) * 100) : 0;
    const gapTxt = cv.gaps.length ? cv.gaps.map(([a, z]) => (a === z ? `${a}` : `${a}–${z}`)).join(', ') + ` ${dShort(month + '-01').split(' ')[1]}` : '';
    return `
    <section class="card bm-team" style="--tc:${esc(b.color || '#FF5C00')}">
      <header class="bm-th">
        <div class="bm-tn"><i></i><div><h2>${esc(b.teamName)}</h2><small>${b.burns.length ? `${b.burns.length}টা হিসাব · ${shots(b)}টা স্ক্রিনশট` : 'এখনো কোনো হিসাব নেই'}</small></div></div>
        <div class="bm-ta">${shots(b) ? `<button class="btn sm" data-act="gallery" data-team="${b.teamId}">${icon('image')} স্ক্রিনশট</button>` : ''}${canBurn ? `<button class="btn sm primary" data-act="add" data-team="${b.teamId}">${icon('plus')} হিসাব যোগ</button>` : ''}</div>
      </header>
      <div class="bm-nums">
        <div><small>বার্ন হয়েছে</small><b>${usd(b.burned)}</b></div>
        <div><small>বাজেট</small><b>${b.usd ? usd(b.usd) : '—'}</b>${ceo ? `<button class="bm-ed" data-act="budgets" title="বাজেট বদলান">${icon('edit')}</button>` : ''}</div>
        <div class="${b.usd && b.left < 0 ? 'bad' : ''}"><small>${b.usd && b.left < 0 ? 'বাজেটের বেশি' : 'বাকি'}</small><b>${b.usd ? usd(Math.abs(b.left)) : '—'}</b></div>
      </div>
      <div class="bm-bar ${b.usd ? toneOf(b.pct) : ''}"><span style="width:${tp}%"></span></div>
      <div class="bm-barl"><span>${b.usd ? `${Math.round(b.pct)}% খরচ হয়েছে` : ceo ? 'এই মাসের বাজেট এখনো ঠিক করা হয়নি' : 'বাজেট ঠিক করা হয়নি'}</span>${b.usd && isNow && daysLeft ? `<span>বাকি ${daysLeft} দিনে দিনে ~${usd(Math.max(0, b.left) / daysLeft)}</span>` : ''}</div>

      <div class="bm-cov" title="মাসের কোন দিনগুলোর হিসাব দেওয়া হয়েছে">
        <div class="bm-days">${cv.on.map((x, i) => `<i class="${x ? 'on' : ''}${isNow && i + 1 === dayNo ? ' today' : ''}${i + 1 > (isNow ? dayNo : nDays) ? ' fut' : ''}"></i>`).join('')}</div>
        <small>${cv.lastIn ? `১ থেকে ${cv.lastIn} তারিখ পর্যন্ত হিসাব আছে` : 'এই মাসের কোনো দিনের হিসাব নেই'}${gapTxt ? ` · <b>বাকি: ${esc(gapTxt)}</b>` : cv.lastIn ? ' · <b class="ok">কোনো দিন বাদ নেই</b>' : ''}</small>
      </div>

      <div class="bm-kpi"><div><small>নতুন ক্লায়েন্ট</small><b>${b.newClients}</b></div><div><small>খরচ / নতুন ক্লায়েন্ট</small><b>${b.costPerClient != null ? usd(b.costPerClient) : '—'}</b></div><div><small>Return</small><b>${b.returnOnBudget != null ? b.returnOnBudget + 'x' : '—'}</b></div></div>

      <div class="bm-list">${b.burns.length ? [...b.burns].reverse().map((x) => `
        <div class="bm-row">
          <div class="bm-when"><b>${esc(period(x.from, x.to))}</b><small>${span(x.from, x.to)} দিন${x.by ? ' · ' + esc(x.by) : ''}</small></div>
          <div class="bm-mid">
            ${x.note ? `<div class="bm-note">${esc(x.note)}</div>` : ''}
            <div class="bm-flags">${x.overBudget ? `<span class="chip ${x.approved ? '' : 'bad'}">${x.approved ? 'বাজেটের বেশি — অ্যাপ্রুভড' : 'বাজেট ছাড়িয়েছে'}</span>` : ''}${x.overlap ? '<span class="chip warn">অন্য হিসাবের সাথে তারিখ মিলে যাচ্ছে</span>' : ''}</div>
            ${x.proofs.length ? `<div class="bm-thumbs">${x.proofs.slice(0, 4).map((u, i) => `<button type="button" data-act="view" data-team="${b.teamId}" data-id="${x._id}" data-i="${i}"><img src="${esc(u)}" alt="" loading="lazy">${i === 3 && x.proofs.length > 4 ? `<em>+${x.proofs.length - 4}</em>` : ''}</button>`).join('')}</div>` : ''}
          </div>
          <div class="bm-amt"><b>${usd(x.usd)}</b>
            <div class="bm-acts">${ceo && x.overBudget && !x.approved ? `<button class="btn sm" data-act="approve" data-id="${x._id}">অ্যাপ্রুভ</button>` : ''}${canBurn ? `<button class="btn sm icon ghost" data-act="edit" data-team="${b.teamId}" data-id="${x._id}" title="বদলান">${icon('edit')}</button><button class="btn sm icon ghost danger" data-act="delBurn" data-id="${x._id}" title="মুছুন">${icon('trash')}</button>` : ''}</div></div>
        </div>`).join('') : `<div class="bm-empty">${canBurn ? 'উপরের <b>হিসাব যোগ</b> চেপে প্রথম হিসাব দিন — যেমন ১ থেকে ৫ তারিখ $৬৫' : 'এখনো কোনো হিসাব নেই'}</div>`}</div>
    </section>`;
  };

  const html = `
  <div class="page-head"><div><h1>মার্কেটিং বাজেট</h1><p>${monthName(month)} · যেকোনো সময়ের হিসাব দিন — ৫ দিন, ১ সপ্তাহ বা ১০ দিন। সব স্ক্রিনশট জমা থাকে।</p></div>
    ${ceo ? `<button class="btn" data-act="budgets">${icon('edit')} বাজেট ঠিক করুন</button>` : ''}</div>
  <div class="bm-sum">
    <div><small>মোট বাজেট</small><b>${tot.usd ? usd(tot.usd) : '—'}</b><span>${list.length}টা টিম</span></div>
    <div><small>বার্ন হয়েছে</small><b>${usd(tot.burned)}</b><span>${tot.usd ? p + '% খরচ' : '&nbsp;'}</span></div>
    <div class="${tot.usd && left < 0 ? 'bad' : ''}"><small>${tot.usd && left < 0 ? 'বাজেটের বেশি' : 'বাকি আছে'}</small><b>${tot.usd ? usd(Math.abs(left)) : '—'}</b><span>${perDay != null ? `দিনে ~${usd(perDay)} করে খরচ করা যাবে` : '&nbsp;'}</span></div>
    <div><small>মাসের বাকি</small><b>${daysLeft} দিন</b><span>${dayNo ? `${dayNo}/${nDays} দিন গেছে` : 'মাস শুরু হয়নি'}</span></div>
    <div class="bm-sbar"><span class="${toneOf(p)}" style="width:${Math.min(100, p)}%"></span><i style="left:${(dayNo / nDays) * 100}%" title="আজ পর্যন্ত মাসের যতটুকু গেছে"></i></div>
  </div>
  <div class="bm-grid ${list.length > 1 ? 'two' : ''}">${list.map(card).join('') || '<div class="card empty">কোনো টিম নেই</div>'}</div>`;

  const byTeam = (id) => list.find((b) => b.teamId === id);
  const entry = (id) => list.flatMap((b) => b.burns).find((x) => x._id === id);
  mount(el, html, {
    budgets: () => budgetsModal(list),
    add: (b) => entryModal(byTeam(b.dataset.team)),
    edit: (b) => entryModal(byTeam(b.dataset.team), entry(b.dataset.id)),
    view: (b) => { const t = byTeam(b.dataset.team); const all = gallery(t); const k = all.findIndex((g) => g.id === b.dataset.id && g.i === Number(b.dataset.i)); lightbox(all, Math.max(0, k)); },
    gallery: (b) => galleryModal(byTeam(b.dataset.team)),
    approve: async (b) => { await put(`/api/burns/${b.dataset.id}/approve`); refresh(); },
    delBurn: async (b) => { const x = entry(b.dataset.id); if (await confirmBox(`${period(x.from, x.to)}-এর ${usd(x.usd)} হিসাবটা মুছবেন?${x.proofs.length ? ` এর ${x.proofs.length}টা স্ক্রিনশটও মুছে যাবে।` : ''}`)) { await del('/api/burns/' + b.dataset.id); toast('মুছে ফেলা হয়েছে', 'ok'); refresh(); } },
  });

  function budgetsModal(teams) {
    modal({
      title: `${monthName(month)} — টিমের বাজেট`,
      body: `<div class="bm-bform">${teams.map((b) => `<label><span><i style="background:${esc(b.color || '#FF5C00')}"></i>${esc(b.teamName)}</span><div class="bm-usd"><em>$</em><input type="number" min="0" step="1" data-budget="${b.teamId}" value="${b.usd || ''}" placeholder="0"></div></label>`).join('')}
        <div class="bm-btot"><span>মোট</span><b id="bmTot">${usd(tot.usd)}</b></div></div>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>সেভ করুন</button>',
      onMount: (m, close) => {
        const ins = [...m.querySelectorAll('[data-budget]')];
        const sum = () => { m.querySelector('#bmTot').textContent = usd(ins.reduce((a, i) => a + (Number(i.value) || 0), 0)); };
        ins.forEach((i) => { i.oninput = sum; });
        m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
          try { for (const i of ins) await put('/api/budgets', { month, teamId: i.dataset.budget, usd: i.value || 0 }); toast('বাজেট সেভ হয়েছে', 'ok'); close(); refresh(); } catch (err) { errToast(err); }
        });
      },
    });
  }

  function entryModal(team, cur) {
    const last = team.burns.reduce((a, x) => (x.to > a ? x.to : a), '');
    const start = cur ? cur.from : last && addDays(last, 1) <= S.today ? addDays(last, 1) : last ? S.today : (isNow ? month + '-01' : S.today);
    const end = cur ? cur.to : (isNow || S.today < month + '-01' ? S.today : addDays(month + '-01', nDays - 1));
    const proofs = cur ? [...cur.proofs] : [];
    let uploading = 0;
    modal({
      title: `${cur ? 'হিসাব বদলান' : 'নতুন হিসাব'} — ${team.teamName}`,
      body: `<form id="bmF" class="bm-form">
        <div class="bm-f2">
          <label><small>কোন তারিখ থেকে</small><input type="date" name="from" value="${start}" required></label>
          <label><small>কোন তারিখ পর্যন্ত</small><input type="date" name="to" value="${end < start ? start : end}" required></label>
        </div>
        <div class="bm-quick"><span>দ্রুত:</span>${[[5, '৫ দিন'], [7, '৭ দিন'], [10, '১০ দিন']].map(([n, l]) => `<button type="button" data-n="${n}">${l}</button>`).join('')}<em id="bmSpan"></em></div>
        <label class="bm-big"><small>কত ডলার বার্ন হয়েছে</small><div class="bm-usd"><em>$</em><input type="number" name="usd" min="0" step="0.01" value="${cur ? cur.usd : ''}" placeholder="0.00" required></div></label>
        <label><small>নোট <span class="faint">(ঐচ্ছিক)</span></small><input name="note" value="${esc(cur ? cur.note || '' : '')}" placeholder="কোন ক্যাম্পেইন, কোন অ্যাড অ্যাকাউন্ট…" maxlength="300"></label>
        <div><small class="bm-lbl">স্ক্রিনশট <span class="faint">— যতগুলো দরকার, পরে চেক করার জন্য</span></small>
          <label class="bm-drop" id="bmDrop"><input type="file" accept="image/*" multiple hidden id="bmFile">${icon('upload')}<span><b>ছবি বাছাই করুন</b>, টেনে আনুন বা <b>Ctrl + V</b> দিয়ে পেস্ট করুন</span></label>
          <div class="bm-pv" id="bmPv"></div></div>
        <p class="bm-warn" id="bmWarn"></p>
      </form>`,
      foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-ok>' + (cur ? 'সেভ করুন' : 'হিসাব যোগ করুন') + '</button>',
      onMount: (m, close) => {
        const f = m.querySelector('#bmF');
        const others = team.burns.filter((x) => !cur || x._id !== cur._id);
        const check = () => {
          const a = f.from.value; const z = f.to.value;
          m.querySelector('#bmSpan').textContent = a && z && z >= a ? `${period(a, z)} · ${span(a, z)} দিন` : '';
          const hit = a && z ? others.filter((x) => x.from <= z && x.to >= a) : [];
          m.querySelector('#bmWarn').innerHTML = z && a && z < a ? 'শেষের তারিখ শুরুর আগে হতে পারে না' : hit.length ? `${icon('alert')} এই তারিখগুলোর হিসাব আগেই আছে: ${hit.map((x) => `${period(x.from, x.to)} (${usd(x.usd)})`).join(', ')} — একই খরচ দুইবার যোগ হচ্ছে কি না দেখুন` : '';
        };
        f.from.onchange = () => { if (f.to.value < f.from.value) f.to.value = f.from.value; check(); };
        f.to.onchange = check; check();
        m.querySelector('.bm-quick').onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; f.to.value = addDays(f.from.value, Number(b.dataset.n) - 1); check(); };
        const pv = m.querySelector('#bmPv');
        const draw = () => { pv.innerHTML = proofs.map((u, i) => `<div class="bm-pi"><img src="${esc(u)}" alt=""><button type="button" data-rm="${i}" title="সরান">${icon('x')}</button></div>`).join('') + (uploading ? `<div class="bm-pi load"><span></span></div>`.repeat(uploading) : ''); };
        pv.onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { proofs.splice(Number(b.dataset.rm), 1); draw(); } };
        const addFiles = async (files) => {
          const imgs = [...files].filter((x) => /^image\//.test(x.type || '') || /\.(jpe?g|png|webp|heic)$/i.test(x.name || ''));
          if (!imgs.length) return;
          if (proofs.length + imgs.length > 30) { toast('একটা হিসাবে সর্বোচ্চ ৩০টা স্ক্রিনশট', 'err'); return; }
          uploading += imgs.length; draw();
          for (const file of imgs) { try { proofs.push(await uploadImage(file, 1800)); } catch (err) { errToast(err); } uploading--; draw(); }
        };
        m.querySelector('#bmFile').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
        const drop = m.querySelector('#bmDrop');
        drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
        drop.ondragleave = () => drop.classList.remove('over');
        drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); };
        const onPaste = (e) => { const fs = [...(e.clipboardData || {}).files || []]; if (fs.length) { e.preventDefault(); addFiles(fs); } };
        document.addEventListener('paste', onPaste);
        const obs = new MutationObserver(() => { if (!document.body.contains(m)) { document.removeEventListener('paste', onPaste); obs.disconnect(); } });
        obs.observe(document.body, { childList: true, subtree: true });
        draw();
        m.querySelector('[data-ok]').onclick = (e) => withBusy(e.target, async () => {
          if (uploading) { toast('স্ক্রিনশট আপলোড শেষ হওয়া পর্যন্ত একটু অপেক্ষা করুন', 'err'); return; }
          if (!f.reportValidity()) return;
          try {
            const body = { teamId: team.teamId, from: f.from.value, to: f.to.value, usd: f.usd.value, note: f.note.value, proofs };
            const r = cur ? await put('/api/burns/' + cur._id, body) : await post('/api/burns', body);
            toast(r.overBudget && !r.approved ? 'সেভ হয়েছে — তবে বাজেট ছাড়িয়ে গেছে, CEO অ্যাপ্রুভাল লাগবে' : 'সেভ হয়েছে', r.overBudget && !r.approved ? 'err' : 'ok');
            close(); refresh();
          } catch (err) { errToast(err); }
        });
      },
    });
  }

  function gallery(t) { return [...t.burns].reverse().flatMap((x) => x.proofs.map((u, i) => ({ u, id: x._id, i, cap: `${period(x.from, x.to)} · ${usd(x.usd)}${x.note ? ' · ' + x.note : ''}` }))); }
  function galleryModal(t) {
    const all = gallery(t);
    const groups = [...t.burns].reverse().filter((x) => x.proofs.length);
    modal({
      title: `${t.teamName} — সব স্ক্রিনশট (${all.length})`, wide: true,
      body: `<div class="bm-gal">${groups.map((x) => `<div class="bm-gg"><div class="bm-gh"><b>${esc(period(x.from, x.to))}</b><span>${usd(x.usd)}${x.note ? ' · ' + esc(x.note) : ''}</span></div>
        <div class="bm-gi">${x.proofs.map((u, i) => `<button type="button" data-g="${all.findIndex((g) => g.id === x._id && g.i === i)}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join('')}</div></div>`).join('')}</div>`,
      foot: '<button class="btn" data-close>বন্ধ করুন</button>',
      onMount: (m) => { m.querySelector('.bm-gal').onclick = (e) => { const b = e.target.closest('[data-g]'); if (b) lightbox(all, Number(b.dataset.g)); }; },
    });
  }
}

function lightbox(items, start) {
  if (!items.length) return;
  let k = start;
  const ov = document.createElement('div'); ov.className = 'bm-lb';
  ov.innerHTML = `<button class="bm-lx" data-x title="বন্ধ">${icon('x')}</button><button class="bm-lp" data-p>${icon('chevLeft')}</button><figure><img alt=""><figcaption></figcaption></figure><button class="bm-ln" data-n>${icon('chevLeft')}</button>`;
  const show = () => { const it = items[k]; ov.querySelector('img').src = it.u; ov.querySelector('figcaption').textContent = `${k + 1}/${items.length} · ${it.cap}`; ov.querySelector('[data-p]').style.visibility = k > 0 ? '' : 'hidden'; ov.querySelector('[data-n]').style.visibility = k < items.length - 1 ? '' : 'hidden'; };
  const close = () => { ov.remove(); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowLeft' && k > 0) { k--; show(); } else if (e.key === 'ArrowRight' && k < items.length - 1) { k++; show(); } };
  ov.onclick = (e) => { if (e.target.closest('[data-x]') || e.target === ov) close(); else if (e.target.closest('[data-p]') && k > 0) { k--; show(); } else if (e.target.closest('[data-n]') && k < items.length - 1) { k++; show(); } else if (e.target.tagName === 'IMG') window.open(items[k].u, '_blank'); };
  document.addEventListener('keydown', key);
  document.body.appendChild(ov); show();
}

// Public invoice page: /v/<token> — opened from the link or by scanning the QR.
import { renderInvoice } from './invoice-view.js';
const app = document.getElementById('app');
const token = (location.pathname.match(/\/v\/([\w-]+)/) || [])[1];
const fmt = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
async function load() {
  try {
    const r = await fetch('/api/public/invoice/' + encodeURIComponent(token || ''), { headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(r.status === 404 ? 'notfound' : 'error');
    const inv = await r.json();
    document.title = `Invoice ${inv.no} · MOAS BD`;
    app.innerHTML = `
      <div class="inv-ok"><span class="ic">✅</span><div><b>Verified invoice — issued by ${inv.company && inv.company.name ? inv.company.name.replace(/[<>&]/g, '') : 'MOAS BD'}</b>
        <span>This is the original, live copy from our system · checked ${fmt(inv.checkedAt)}</span></div></div>
      <div class="inv-bar"><span class="grow"></span><button class="btn primary" id="pr">⬇ Download / Print PDF</button></div>
      ${renderInvoice(inv, { publicView: true })}`;
    document.getElementById('pr').onclick = () => window.print();
  } catch (e) {
    app.innerHTML = `<div class="msg"><div class="big">⚠️</div><h2>${e.message === 'notfound' ? 'Invoice not found' : 'Could not load the invoice'}</h2>
      <p>${e.message === 'notfound' ? 'This link is not valid. Please check the link or contact MOAS BD at 01792226558.' : 'Please check your internet connection and try again.'}</p></div>`;
  }
}
load();

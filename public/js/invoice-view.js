// Shared invoice renderer — used inside the app and on the public /v/<link> page.
// No imports on purpose, so the public page stays tiny.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tk = (n) => '৳' + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const d8 = (iso) => (iso ? `${Number(iso.slice(8, 10))} ${MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : '—');
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

// 12,345 → "Twelve Thousand Three Hundred Forty-Five" (South-Asian grouping: lakh, crore)
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function two(n) { return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : ''); }
function three(n) { return (n >= 100 ? ONES[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? two(n % 100) : ''); }
export function inWords(amount) {
  let n = Math.floor(Math.abs(Number(amount) || 0));
  if (!n) return 'Zero Taka Only';
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thou = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(three(crore) + ' Crore');
  if (lakh) parts.push(two(lakh) + ' Lakh');
  if (thou) parts.push(two(thou) + ' Thousand');
  if (n) parts.push(three(n));
  return parts.join(' ') + ' Taka Only';
}

export function renderInvoice(inv, { publicView = false } = {}) {
  const c = inv.company || {};
  const stamp = { paid: 'PAID', partial: 'PARTIAL', unpaid: 'DUE', refunded: 'REFUNDED', cancelled: 'CANCELLED' }[inv.status] || '';
  return `<article class="inv inv-${esc(inv.status)}">
  <div class="inv-stripe"></div>
  ${stamp ? `<div class="inv-stamp">${stamp}</div>` : ''}
  <header class="inv-head">
    <div class="inv-brand">
      <img src="/img/logo-icon.webp" alt="MOAS BD">
      <div><b>${esc(c.name || 'MOAS BD')}</b><small>Get started with your online advertising here</small></div>
    </div>
    <div class="inv-title">
      <h1>INVOICE</h1>
      <div class="inv-no">${esc(inv.no)}</div>
      <span class="inv-status s-${esc(inv.status)}">${esc(inv.statusLabel)}</span>
    </div>
  </header>

  <section class="inv-meta">
    <div class="inv-box">
      <small>Billed To</small>
      <b>${esc(inv.client.name || '—')}</b>
      ${inv.client.pageName && inv.client.pageName !== inv.client.name ? `<span>${esc(inv.client.pageName)}</span>` : ''}
      ${inv.client.phone ? `<span>${esc(inv.client.phone)}</span>` : ''}
      <span>Bangladesh</span>
    </div>
    <div class="inv-box">
      <small>From</small>
      <b>${esc(c.name || 'MOAS BD')}</b>
      ${c.address ? `<span>${esc(c.address)}, Bangladesh</span>` : ''}
      ${c.phone ? `<span>${esc(c.phone)}</span>` : ''}
      ${c.email ? `<span>${esc(c.email)}</span>` : ''}
    </div>
    <div class="inv-facts">
      <div><small>Invoice Date</small><b>${d8(inv.date)}</b></div>
      <div><small>Due Date</small><b>${d8(inv.dueDate)}</b></div>
      ${inv.endDate ? `<div><small>Service Until</small><b>${d8(inv.endDate)}</b></div>` : ''}
      <div class="due"><small>Amount Due</small><b>${tk(inv.due)}</b></div>
    </div>
    ${inv.qr ? `<div class="inv-qr">${inv.qr}<small>Scan to verify</small></div>` : ''}
  </section>

  <table class="inv-items">
    <thead><tr><th>#</th><th>Item</th><th class="r">Price</th><th class="r">Qty</th><th class="r">Total</th></tr></thead>
    <tbody>${inv.items.map((i, n) => `<tr><td>${n + 1}</td><td><b>${esc(i.name)}</b>${i.desc ? `<small>${esc(i.desc)}</small>` : ''}</td><td class="r">${esc(i.rate)}</td><td class="r">${esc(i.qty)}</td><td class="r"><b>${tk(i.amount)}</b></td></tr>`).join('')}</tbody>
  </table>

  <section class="inv-sum">
    <div class="inv-words"><small>Amount in words</small><b>${esc(inWords(inv.total))}</b>
      ${inv.payments.length ? `<div class="inv-tx"><small>Related Transactions</small>
        <table><thead><tr><th>Date</th><th>Account</th><th>Description</th><th class="r">Amount</th></tr></thead>
        <tbody>${inv.payments.map((p) => `<tr><td>${d8(p.date)}</td><td>${esc(p.method)}</td><td>${esc(inv.no)} Payment${p.trx ? ` · ${esc(p.trx)}` : ''}</td><td class="r">${tk(p.amount)}</td></tr>`).join('')}</tbody></table></div>` : ''}
    </div>
    <div class="inv-totals">
      <div><span>Sub Total</span><b>${tk(inv.subtotal)}</b></div>
      ${inv.discount ? `<div><span>Discount${inv.discountReason ? ` <i>(${esc(inv.discountReason)})</i>` : ''}</span><b>−${tk(inv.discount)}</b></div>` : ''}
      <div class="strong"><span>Invoice Total</span><b>${tk(inv.total)}</b></div>
      <div><span>Total Paid</span><b>${tk(inv.paid)}</b></div>
      ${inv.refunded ? `<div><span>Refunded</span><b>−${tk(inv.refunded)}</b></div>` : ''}
      <div class="due"><span>Amount Due</span><b>${tk(inv.due)}</b></div>
    </div>
  </section>

  <section class="inv-terms">
    <h3>Terms &amp; Conditions</h3>
    <ol>${inv.terms.map((t) => `<li>${md(t)}</li>`).join('')}</ol>
  </section>

  <footer class="inv-foot">
    <div><b>Thank you for choosing ${esc(c.name || 'MOAS BD')}!</b><span>${[c.site, c.email, c.phone].filter(Boolean).map(esc).join(' · ')}</span></div>
    <div class="inv-sign"><i></i><span>Authorized by ${esc(c.name || 'MOAS BD')}</span></div>
  </footer>
  ${inv.url ? `<div class="inv-verify">🔒 This invoice can be verified online: <a href="${esc(inv.url)}" target="_blank" rel="noopener">${esc(inv.url)}</a>${publicView ? '' : ''}</div>` : ''}
</article>`;
}

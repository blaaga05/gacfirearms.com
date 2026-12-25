// Owner: Orders & Shipping > Sales receipts.
// Make a receipt for a sale done outside the website, print it (or save as PDF), email it, and find or reprint old ones.
// Totals are always computed by the database, so the printed, saved and emailed numbers match.
const usd = c => '$' + (Number(c || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAID = { cash: 'Cash', card: 'Card', check: 'Check', other: 'Other' };
const dayText = d => { const t = new Date(String(d) + 'T12:00:00Z'); return Number.isFinite(t.getTime()) ? t.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }) : ''; };
const pct = bps => (Number(bps || 0) / 100).toLocaleString('en-US', { maximumFractionDigits: 3 }) + '%';
const todayET = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const toCents = v => { const n = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN; };
const store = { get(k) { try { return localStorage.getItem(k) } catch { return null } }, set(k, v) { try { localStorage.setItem(k, v) } catch { } } };

// Printable receipt (white paper, black text). Also used for the on-screen preview.
export function receiptHtml(r, { logo = '/assets/gac-receipt-logo.webp' } = {}) {
  const rows = (r.items || []).map(i => `<tr><td>${esc(i.name)}</td><td class="n">${Number(i.quantity)}</td><td class="n">${usd(i.unit_cents)}</td><td class="n">${usd(i.unit_cents * i.quantity)}</td></tr>`).join('');
  const sums = (r.tax_cents ? `<tr><td colspan="3">Subtotal</td><td class="n">${usd(r.subtotal_cents)}</td></tr><tr><td colspan="3">Sales tax (${pct(r.tax_bps)})</td><td class="n">${usd(r.tax_cents)}</td></tr>` : '') + `<tr class="t"><td colspan="3">Total</td><td class="n">${usd(r.total_cents)}</td></tr>`;
  return `<div class="rcpt"><div class="rh"><img src="${esc(logo)}" alt="Gassett Arms Company"><div><b>Gassett Arms Company</b><br>gacfirearms.com · sales@gacfirearms.com</div></div>
<div class="rm"><div><span>Receipt</span><b>${esc(r.reference)}</b></div><div><span>Date</span><b>${esc(dayText(r.sale_date))}</b></div><div><span>Paid by</span><b>${esc(PAID[r.payment_method] || 'Other')}</b></div></div>
${r.customer_name || r.customer_email ? `<div class="rc"><span>Customer</span>${esc(r.customer_name || '')}${r.customer_name && r.customer_email ? '<br>' : ''}${esc(r.customer_email || '')}</div>` : ''}
<table><thead><tr><th>Item</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody><tfoot>${sums}</tfoot></table>
${r.note ? `<p class="rn">${esc(r.note)}</p>` : ''}<p class="rt">Thank you for your business.</p></div>`;
}
export const RECEIPT_CSS = `.rcpt{font:14px/1.45 Arial,Helvetica,sans-serif;color:#111;background:#fff;max-width:640px;margin:0 auto;padding:24px}
.rcpt .rh{display:flex;align-items:center;gap:14px;padding-bottom:14px;border-bottom:2px solid #111}.rcpt .rh img{width:170px;height:auto;background:#000;border-radius:4px;display:block;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.rcpt .rm{display:flex;gap:28px;flex-wrap:wrap;margin:16px 0}.rcpt .rm span,.rcpt .rc span{display:block;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#555}
.rcpt .rc{margin:0 0 14px}.rcpt table{width:100%;border-collapse:collapse}.rcpt th{text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.06em;border-bottom:1px solid #111;padding:6px 4px}
.rcpt td{padding:7px 4px;border-bottom:1px solid #ddd;vertical-align:top}.rcpt .n{text-align:right;white-space:nowrap}.rcpt tfoot td{border-bottom:0}.rcpt tr.t td{font-weight:700;font-size:16px;border-top:2px solid #111}
.rcpt .rn{margin:14px 0 0;padding:10px;border:1px solid #ddd;border-radius:6px;color:#111}.rcpt .rt{margin:22px 0 0;text-align:center;color:#444}.rcpt b{color:#111}`;

export function mountOwnerReceipts({ client, addAdmin, action, status }) {
  const panel = addAdmin('receipts', 'Sales receipts', `<div class="card orc">
<style>
.orc h2{margin-top:0}.orc h3{margin:22px 0 8px}
.orc-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.orc-grid label,.orc-item label{display:grid;gap:4px;margin:0;font-size:13px}
.orc input:not([type=checkbox]),.orc select,.orc textarea{width:100%;box-sizing:border-box;margin:0}.orc label.check{margin:14px 0 0}
.orc-item{display:grid;grid-template-columns:minmax(0,1fr) 72px 110px 36px;gap:8px;align-items:end;margin:0 0 8px}
.orc-item button{min-height:40px;padding:0;margin:0}
.orc-sum{display:grid;grid-template-columns:1fr auto;gap:4px 0;max-width:340px;margin:12px 0 0 auto;font-variant-numeric:tabular-nums}.orc-sum b{text-align:right;padding-left:14px}.orc-sum .t{font-size:18px;border-top:1px solid #485c4c;padding-top:6px}
.orc-actions{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 0}.orc-actions button{margin:0}
.orc-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:10px 0;border-bottom:1px solid #35473b}
.orc-row small{color:#b7c3bb}.orc-row b{font-variant-numeric:tabular-nums}.orc-row .orc-actions{grid-column:1/-1;margin:4px 0 0}.orc-row .orc-actions button{padding:6px 12px;min-height:0}
.orc-preview{margin:14px 0 0;border-radius:10px;overflow:hidden;border:1px solid #485c4c}
${RECEIPT_CSS}
@media(max-width:560px){.orc-grid{grid-template-columns:1fr}.orc-item{grid-template-columns:70px minmax(0,1fr) 40px;padding:0 0 10px;border-bottom:1px solid #35473b}.orc-item>label:first-child{grid-column:1/-1}}
</style>
<h2>Sales receipts</h2>
<p class="small">For sales outside the website. Print a receipt or save it as a PDF, email it to the customer, and reprint it any time. Receipts are for the customer and your records only; they don't replace your bound book or firearm paperwork.</p>
<details id="orcNew" open><summary><b>New receipt</b></summary>
<form id="orcForm" autocomplete="off">
<div class="orc-grid">
<label>Sale date<input id="orcDate" type="date" required></label>
<label>Paid by<select id="orcPaid"><option value="cash">Cash</option><option value="card">Card</option><option value="check">Check</option><option value="other">Other</option></select></label>
<label>Customer name (optional)<input id="orcName" maxlength="120"></label>
<label>Customer email (optional)<input id="orcEmail" type="email" maxlength="200" placeholder="for emailing the receipt"></label>
</div>
<h3>Items</h3>
<div id="orcItems"></div>
<button id="orcAdd" type="button" class="secondary">+ Add item</button>
<div class="orc-grid" style="margin-top:12px">
<label>Sales tax rate (%)<input id="orcTax" type="number" min="0" max="20" step="0.001" value="0"></label>
<label>Note on receipt (optional)<input id="orcNote" maxlength="500" placeholder="e.g. Serial number, warranty, pickup details"></label>
</div>
<div class="orc-sum" id="orcSum"></div>
<label class="check"><input id="orcSend" type="checkbox"><span>Email the receipt to the customer</span></label>
<div class="orc-actions"><button id="orcSavePrint" type="submit">Save &amp; print</button><button id="orcSave" type="button" class="secondary">Save</button></div>
<p id="orcStatus" class="small" role="status" aria-live="polite"></p>
</form>
<div id="orcLast" hidden><div class="orc-actions"><button id="orcLastPrint" type="button">Print again</button><button id="orcLastEmail" type="button" class="secondary">Email receipt</button><button id="orcAnother" type="button" class="secondary">Start a new receipt</button></div><div class="orc-preview" id="orcPreview"></div></div>
</details>
<h3>Past receipts</h3>
<input id="orcSearch" type="search" placeholder="Search name, email, item or receipt #">
<div id="orcList"><p class="small">Loading…</p></div>
</div>`);
  const $ = id => panel.querySelector('#' + id);
  let last = null, list = [];

  function itemRow(it = {}) {
    const d = document.createElement('div'); d.className = 'orc-item';
    d.innerHTML = `<label>Item<input data-k="name" maxlength="160" required></label><label>Qty<input data-k="qty" type="number" min="1" max="999" step="1" value="1" required></label><label>Price ($)<input data-k="price" inputmode="decimal" placeholder="0.00" required></label><button type="button" class="secondary" aria-label="Remove item">✕</button>`;
    d.querySelector('[data-k=name]').value = it.name || ''; if (it.quantity) d.querySelector('[data-k=qty]').value = it.quantity; if (it.unit_cents != null) d.querySelector('[data-k=price]').value = (it.unit_cents / 100).toFixed(2);
    d.querySelector('button').onclick = () => { if ($('orcItems').children.length > 1) { d.remove(); totals(); } };
    d.addEventListener('input', totals); $('orcItems').append(d);
  }
  const items = () => [...$('orcItems').children].map(d => ({ name: d.querySelector('[data-k=name]').value.trim(), quantity: Math.floor(Number(d.querySelector('[data-k=qty]').value)), unit_cents: toCents(d.querySelector('[data-k=price]').value) }));
  const taxBps = () => Math.round(Number($('orcTax').value || 0) * 100);
  function totals() {
    const sub = items().reduce((s, i) => s + (Number.isFinite(i.unit_cents) && i.quantity > 0 ? i.unit_cents * i.quantity : 0), 0), tax = Math.round(sub * taxBps() / 10000);
    $('orcSum').innerHTML = `<span>Subtotal</span><b>${usd(sub)}</b><span>Tax (${pct(taxBps())})</span><b>${usd(tax)}</b><span class="t">Total</span><b class="t">${usd(sub + tax)}</b>`;
  }
  function reset() {
    $('orcForm').reset(); $('orcDate').value = todayET(); $('orcTax').value = store.get('gac-receipt-tax') || '0'; $('orcPaid').value = store.get('gac-receipt-paid') || 'cash';
    $('orcItems').replaceChildren(); itemRow(); totals(); $('orcStatus').textContent = ''; $('orcForm').hidden = false; $('orcLast').hidden = true; last = null;
  }

  function print(r) {
    const f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${esc(r.reference)}</title><style>@page{margin:14mm}body{margin:0;background:#fff}${RECEIPT_CSS}</style></head><body>${receiptHtml(r, { logo: new URL('/assets/gac-receipt-logo.webp', location.href).href })}</body></html>`;
    f.onload = () => { const w = f.contentWindow, img = f.contentDocument.querySelector('img'); const go = () => { try { w.focus(); w.print(); } finally { setTimeout(() => f.remove(), 60000); } }; if (img && !img.complete) { img.onload = img.onerror = go; } else go(); };
    document.body.append(f);
  }
  async function email(r) {
    let to = r.customer_email;
    if (!to) { const box = $('orcEmail'); to = (r === last ? box.value : '').trim(); }
    let ok = false;
    await action(async () => {
      const { data, error } = await client.rpc('gac_owner_email_receipt', { p_id: r.id, p_email: to || null });
      if (error) throw error;
      ok = !!data;
      status(data ? 'Receipt ' + r.reference + ' is being emailed.' : 'Order emails are turned off, so the receipt was not emailed.');
    });
    await load(); return ok;
  }

  async function save(andPrint) {
    const its = items();
    if (!its.length || its.some(i => !i.name || !(i.quantity >= 1) || !Number.isFinite(i.unit_cents))) { $('orcStatus').textContent = 'Every item needs a name, a quantity and a price.'; return; }
    if (!$('orcDate').value) { $('orcStatus').textContent = 'Choose the sale date.'; return; }
    await action(async () => {
      const { data, error } = await client.rpc('gac_owner_save_receipt', { p_sale_date: $('orcDate').value, p_customer_name: $('orcName').value, p_customer_email: $('orcEmail').value, p_items: its, p_tax_bps: taxBps(), p_payment_method: $('orcPaid').value, p_note: $('orcNote').value, p_send_email: $('orcSend').checked });
      if (error) throw error;
      store.set('gac-receipt-tax', $('orcTax').value || '0'); store.set('gac-receipt-paid', $('orcPaid').value);
      last = data; $('orcForm').hidden = true; $('orcLast').hidden = false; $('orcPreview').innerHTML = receiptHtml(data);
      $('orcLastEmail').textContent = data.email_queued ? 'Email again' : 'Email receipt';
      const msg = 'Receipt ' + data.reference + ' saved' + (data.email_queued ? ' and is being emailed.' : $('orcSend').checked ? '. Order emails are turned off, so it was not emailed.' : '.');
      status(msg);
      if (andPrint) print(data);
    });
    await load();
  }

  function render() {
    const box = $('orcList'); box.replaceChildren();
    if (!list.length) { box.innerHTML = '<p class="small">No receipts yet.</p>'; return; }
    for (const r of list) {
      const row = document.createElement('div'); row.className = 'orc-row';
      row.innerHTML = `<div><b>${esc(r.reference)}</b> · ${esc(dayText(r.sale_date))}<br><small>${esc(r.customer_name || r.customer_email || 'No customer name')} · ${esc((r.items || []).map(i => i.name).join(', '))}</small></div><div style="text-align:right"><b>${usd(r.total_cents)}</b><br><small>${esc(PAID[r.payment_method] || 'Other')}${r.emailed_at ? ' · emailed' : ''}</small></div><div class="orc-actions"><button type="button" data-a="print">Print</button><button type="button" class="secondary" data-a="email"${r.customer_email ? '' : ' disabled title="No customer email on this receipt"'}>Email</button></div>`;
      row.querySelector('[data-a=print]').onclick = () => print(r);
      row.querySelector('[data-a=email]').onclick = () => email(r);
      box.append(row);
    }
  }
  let searchTimer = 0;
  async function load() {
    const { data, error } = await client.rpc('gac_owner_receipts', { p_search: $('orcSearch').value.trim() || null, p_limit: 50 });
    if (error) { $('orcList').innerHTML = '<p class="small">Receipts could not load. ' + esc(error.message) + '</p>'; return; }
    list = Array.isArray(data) ? data : []; render();
  }

  $('orcAdd').onclick = () => { itemRow(); totals(); };
  $('orcTax').addEventListener('input', totals);
  $('orcForm').onsubmit = e => { e.preventDefault(); save(true); };
  $('orcSave').onclick = () => save(false);
  $('orcLastPrint').onclick = () => last && print(last);
  $('orcLastEmail').onclick = async () => { if (last && await email(last)) $('orcLastEmail').textContent = 'Email again'; };
  $('orcAnother').onclick = reset;
  $('orcSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(load, 300); });
  reset();
  // Load the list the first time the page is actually shown (owner only), not at sign-in.
  let loaded = false;
  const seen = new IntersectionObserver(es => { if (!loaded && es.some(e => e.isIntersecting)) { loaded = true; load(); } });
  seen.observe(panel);
  return { refresh: load };
}

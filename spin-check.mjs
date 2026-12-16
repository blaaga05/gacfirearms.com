// Compact "Check payments" for the picked group, shown on Collections → Schedule & rules right above
// the recognition time (wheel full → check payments → set the time). The full report opens in a popup,
// so it never pushes the Save button down. Uses the existing gac_owner_collection_payment_readiness check.
const money = (c) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((Number(c) || 0) / 100);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const STYLE = ".sc-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:12px;border:1px solid #485c4c;border-radius:8px;background:#0d150f;margin:4px 0 14px}.sc-row p{margin:0;font-size:14px;color:#d5e3c9}.sc-row button{margin:0;min-height:40px}.sc-row[data-ready=true]{border-color:#86b495;background:#13251a}.sc-row[data-ready=false]{border-color:#b27b58;background:#241810}dialog.sc-dialog{width:min(94vw,560px);max-height:85dvh;overflow:auto;background:#101711;color:#f3f4ed;border:1px solid #c6a65a;border-radius:12px;padding:20px}dialog.sc-dialog::backdrop{background:#000b}.sc-dialog h2{margin:0 0 6px;font-size:22px}.sc-banner{padding:12px;border-radius:8px;margin:10px 0;font-weight:700}.sc-banner[data-ready=true]{background:#13251a;border:1px solid #86b495;color:#cfe6d4}.sc-banner[data-ready=false]{background:#241810;border:1px solid #b27b58;color:#ffe1a6}.sc-order{border-bottom:1px solid #35473b;padding:9px 0;font-size:14px;overflow-wrap:anywhere}.sc-order span{display:block;color:#b7c3bb;font-size:13px}.sc-close{margin-top:14px;width:100%}";

export function mountSpinCheck({ client, getGroup, action }) {
  if (!document.getElementById("scStyle")) { const s = el("style", STYLE); s.id = "scStyle"; document.head.append(s); }
  const row = el("div", null, "sc-row"), text = el("p", "Before setting the recognition time, check this group's payments."), run = el("button", "Check payments", "secondary");
  run.type = "button"; row.append(text, run);
  const dialog = el("dialog", null, "sc-dialog"); document.body.append(dialog);
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });

  function report(g, d) {
    dialog.replaceChildren(el("h2", "Payment check · " + (d.callsign || g.callsign)));
    const ready = !!d.ready, captured = Math.max(0, Number(d.paid_orders || 0) - Number(d.uncaptured_orders || 0));
    const banner = el("div", ready ? (d.is_test ? "Test group · ready for a test spin" : "Good to go · payments verified") : "Not ready · fix the items below first", "sc-banner"); banner.dataset.ready = String(ready);
    dialog.append(banner, el("p", d.assigned + " of " + d.quantity + " numbers assigned · " + captured + " of " + Number(d.paid_orders || 0) + " paid orders captured · " + d.spins_remaining + " spin(s) left"));
    for (const b of Array.isArray(d.blockers) ? d.blockers : []) dialog.append(el("p", "• " + b));
    const orders = Array.isArray(d.orders) ? d.orders : [];
    if (orders.length) {
      const det = el("details"); det.append(el("summary", "Orders in this group (" + orders.length + ")"));
      for (const o of orders) {
        const r = el("div", null, "sc-order");
        r.append(el("strong", (o.member || "Member") + (Array.isArray(o.numbers) && o.numbers.length ? " · " + o.numbers.map((n) => "#" + n).join(", ") : "")),
          el("span", money(o.amount_cents) + " · " + (o.amount_cents === 0 ? "No payment needed" : (o.verified ? "Captured" : "Not verified") + " · " + (o.gateway_status || o.payment_status || "no capture found"))));
        det.append(r);
      }
      dialog.append(det);
    }
    const close = el("button", "Close", "secondary sc-close"); close.type = "button"; close.onclick = () => dialog.close(); dialog.append(close);
    row.dataset.ready = String(ready);
    text.textContent = ready ? "Payments verified for " + g.callsign + ". Set the recognition time when you're ready." : "Payments need attention for " + g.callsign + ". Tap to see what's left.";
    run.textContent = ready ? "View check" : "See issues";
    dialog.showModal();
  }
  run.onclick = () => action(async () => {
    const g = getGroup(); if (!g?.id) throw Error("Choose a group first.");
    run.disabled = true; text.textContent = "Checking captured payments…";
    try { const { data, error } = await client.rpc("gac_owner_collection_payment_readiness", { p_collection: g.id }); if (error) throw error; report(g, data || {}); }
    finally { run.disabled = false; }
  });
  return {
    el: row,
    reset() { delete row.dataset.ready; text.textContent = "Before setting the recognition time, check this group's payments."; run.textContent = "Check payments"; if (dialog.open) dialog.close(); },
  };
}

import { trackingLink } from "./tracking-link.mjs?v=1";
// Owner-only panel: firearm checkout orders (card holds), dealer verification, ATF list upload, open/close switch.
// All permissions are enforced by the database and Edge Functions; this file only draws the screen.
const money = (cents) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((cents || 0) / 100);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const OPEN_STATES = ["authorized_pending_review", "capture_processing", "void_processing"];
const LABEL = { authorized_pending_review: "Awaiting your review", capture_processing: "Charging…", void_processing: "Releasing hold…", captured: "Approved and charged", cancelled: "Cancelled / released", authorization_failed: "Hold failed", pending_authorization: "Buyer entering card" };

export function mountFirearmCheckoutAdmin({ client, addAdmin, action, status, onCount = () => {} }) {
  const panel = addAdmin("firearm-checkout", "ATF dealer list",
    '<div class="card"><h2>Orders with a card hold</h2><p>Customers pay by card hold. Nothing is charged until you approve. Verify the receiving dealer first, then approve (charges the card) or deny (releases the hold).</p><button id="fcRefresh" type="button" class="secondary">Refresh</button><div id="fcOrders"></div></div>' +
    '<div class="card" id="fcControlsCard"><h2>Firearm checkout</h2><p id="fcState" role="status"></p><p id="fcSettings" class="meta"></p><button id="fcToggle" type="button">…</button></div>' +
    '<div class="card"><h3>ATF dealer list</h3><p class="meta">Download the newest “Complete list of FFLs” from ATF each month, then choose the file here. It replaces the old list.</p><input id="fcFile" type="file" accept=".csv,text/csv"><button id="fcUpload" type="button" class="secondary">Upload ATF list</button><p id="fcUploadStatus" role="status"></p></div>');
  const $ = (id) => panel.querySelector("#" + id) || document.getElementById(id);
  let settings = null;

  const rpc = async (name, args) => { const { data, error } = await client.rpc(name, args || {}); if (error) throw error; return data; };
  const fn = async (body) => { const { data, error } = await client.functions.invoke("gac-firearm-checkout", { body }); if (data?.error) throw Error(data.error); if (error) { let m = error.message; try { const j = await error.context?.json?.(); if (j?.error) m = j.error; } catch { /* keep */ } throw Error(m); } return data; };

  function orderCard(o) {
    const card = el("div", undefined, "card"); card.style.margin = "12px 0";
    card.append(el("strong", o.firearm_name + " · " + money(o.total_cents)), el("p", (LABEL[o.status] || o.status) + " · " + (o.reference_code || o.invoice_number), "meta"));
    card.append(el("p", "Buyer: " + o.buyer_name + " · " + o.buyer_email + " · " + o.buyer_phone + " · lives in " + o.residence_state));
    if (o.transfer_method === "destination_ffl") {
      const ok = o.ffl_review_status === "verified";
      card.append(el("p", "Ship to dealer: " + o.destination_ffl_name + ", " + o.destination_ffl_city + ", " + o.destination_ffl_state + " · " + o.destination_ffl_phone + " · License " + (o.destination_ffl_number || "n/a")));
      card.append(el("p", (o.ffl_lookup_found ? "Found in ATF list." : "NOT found in ATF list: check the license yourself.") + " Dealer review: " + o.ffl_review_status + "." + (o.ffl_state_matches_residence === false ? " Note: dealer state differs from buyer's state." : ""), ok ? "" : "meta"));
    } else card.append(el("p", "Local pickup"));
    if (o.attention_note) card.append(el("p", "Note: " + o.attention_note, "meta"));
    if (o.authorization_expires_at && o.status === "authorized_pending_review") card.append(el("p", "Hold must be captured by " + new Date(o.authorization_expires_at).toLocaleString(), "meta"));
    if (o.status === "captured") {
      const SH = { not_shipped: "Not shipped yet", shipped: "Shipped", delivered: "Delivered" };
      const box = el("div"); box.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:10px";
      const mk = (label, node) => { const w = el("label", label); w.append(node); box.append(w); return node; };
      const st = document.createElement("select"); for (const [v, l] of Object.entries(SH)) { const op = el("option", l); op.value = v; st.append(op); } st.value = o.shipment_status || "not_shipped";
      const car = document.createElement("select"); for (const v of ["", "USPS", "UPS", "FedEx", "Other"]) { const op = el("option", v || "Select carrier"); op.value = v; car.append(op); } car.value = o.carrier || "";
      const tr = document.createElement("input"); tr.type = "text"; tr.maxLength = 120; tr.placeholder = "Tracking number"; tr.value = o.tracking_number || "";
      const ur = document.createElement("input"); ur.type = "url"; ur.maxLength = 1000; ur.placeholder = "Left blank = built from the tracking number"; ur.value = o.tracking_url || "";
      mk("Shipment", st); mk("Carrier", car); mk("Tracking number", tr); mk("Tracking link", ur);
      const sv = el("button", "Save shipment"); sv.type = "button"; sv.className = "secondary"; sv.style.cssText = "justify-self:start";
      sv.onclick = () => action(async () => { await rpc("gac_owner_set_firearm_shipment", { p_order: o.id, p_carrier: car.value, p_tracking: tr.value, p_url: ur.value.trim() || trackingLink(car.value, tr.value), p_status: st.value }); await load(); status("Shipment saved."); });
      card.append(box, sv);
    }
    if (o.status === "authorized_pending_review") {
      const row = el("div"); row.style.cssText = "display:flex;gap:10px;flex-wrap:wrap";
      if (o.transfer_method === "destination_ffl") {
        const v = el("button", "Mark dealer verified"); v.type = "button"; v.className = "secondary"; v.disabled = o.ffl_review_status === "verified";
        v.onclick = () => action(async () => { await rpc("gac_owner_firearm_checkout_order_review", { p_order: o.id, p_decision: "verified" }); await load(); status("Dealer marked verified."); });
        const r = el("button", "Reject dealer"); r.type = "button"; r.className = "secondary";
        r.onclick = () => action(async () => { await rpc("gac_owner_firearm_checkout_order_review", { p_order: o.id, p_decision: "rejected" }); await load(); status("Dealer rejected. Deny the order to release the hold."); });
        row.append(v, r);
      }
      const a = el("button", "Approve and charge card"); a.type = "button"; a.disabled = o.transfer_method === "destination_ffl" && o.ffl_review_status !== "verified";
      a.onclick = () => { if (!confirm("Charge " + money(o.total_cents) + " to the buyer's card now?")) return; action(async () => { const r2 = await fn({ action: "resolve", order: o.id, decision: "approve" }); await load(); status(r2.message); }); };
      const d = el("button", "Deny and release hold"); d.type = "button"; d.className = "secondary";
      d.onclick = () => { if (!confirm("Release the card hold and cancel this order?")) return; action(async () => { const r2 = await fn({ action: "resolve", order: o.id, decision: "deny" }); await load(); status(r2.message); }); };
      row.append(a, d); card.append(row);
    }
    return card;
  }
  async function load() {
    const [orders, s] = await Promise.all([rpc("gac_owner_firearm_checkout_orders"), rpc("gac_owner_firearm_checkout_settings")]);
    settings = s; const list = $("fcOrders"); list.replaceChildren();
    const shown = (orders || []).filter((o) => o.status !== "pending_authorization");
    const isOpen = (o) => OPEN_STATES.includes(o.status) || (o.status === "captured" && o.shipment_status !== "delivered");
    const open = shown.filter(isOpen), done = shown.filter((o) => !isOpen(o));
    onCount(open.filter((o) => o.status === "authorized_pending_review").length);
    list.append(el("h3", "Open orders" + (open.length ? " (" + open.length + ")" : "")));
    if (!open.length) list.append(el("p", "Nothing waiting for you.", "meta")); else for (const o of open) list.append(orderCard(o));
    if (done.length) {
      // Finished orders stay on record but are folded away so the screen stays short.
      const fold = el("details"); fold.style.margin = "16px 0"; fold.append(el("summary", "Finished (" + done.length + ")"));
      for (const o of done) {
        const row = el("details"); row.style.cssText = "margin:8px 0;padding-left:12px";
        row.append(el("summary", (LABEL[o.status] || o.status) + " · " + money(o.total_cents) + " · " + (o.reference_code || o.invoice_number)));
        row.append(orderCard(o)); fold.append(row);
      }
      list.append(fold);
    }
    $("fcState").textContent = s.enabled ? "ENABLED" : "DISABLED";
    $("fcSettings").textContent = "Accepted dealer license types: " + s.accepted_ffl_types.join(", ") + ". Card hold window: " + s.authorization_window_days + " days. ATF dealers loaded: " + s.directory_count + (s.directory_loaded_at ? " (" + new Date(s.directory_loaded_at).toLocaleDateString() + ")" : "") + "." + " Sales tax: automatic (none out of state, Georgia by address).";
    // Same look as the Member and Merchandise checkout switches: green when on, red when off.
    const t = $("fcToggle"), on = !!s.enabled;
    t.setAttribute("role", "switch"); t.setAttribute("aria-checked", String(on));
    t.textContent = on ? "Enabled · Click to disable" : "Disabled · Click to enable";
    t.style.cssText = "background:" + (on ? "#245c3b" : "#732e32") + ";color:#fff;border:1px solid " + (on ? "#65b582" : "#d28b8e") + ";border-radius:6px;padding:6px 9px;min-height:34px;width:100%;max-width:100%;white-space:normal";
  }
  $("fcRefresh").onclick = () => action(load);
  $("fcToggle").onclick = () => action(async () => {
    const open = !settings.enabled;
    if (open && !confirm("Open firearm checkout to customers?")) return;
    await rpc("gac_owner_set_firearm_checkout", { p_enabled: open }); await load(); status(open ? "Checkout is open." : "Checkout is closed.");
  });
  $("fcUpload").onclick = () => action(async () => {
    const file = $("fcFile").files[0]; if (!file) throw Error("Choose the ATF CSV file first.");
    if (file.size > 20 * 1024 * 1024) throw Error("That file is too large.");
    $("fcUploadStatus").textContent = "Uploading… this can take up to a minute.";
    const csv = await file.text();
    if (!csv.length) throw Error("That file read as empty (" + file.size + " bytes). If it is in a cloud folder, download it to this computer first, then choose it again.");
    const startedAt = Date.now();
    const { data, error } = await client.functions.invoke("gac-ffl-directory-import", { body: new Blob([csv], { type: "text/csv" }) });
    if (error || data?.error) {
      // The upload can finish on the server even when this page times out, so check the real list before reporting.
      let msg = data?.error || "";
      if (error && !msg) { try { msg = (await error.context.json()).error || ""; } catch (_) {} }
      let fresh = null;
      try { await load(); fresh = settings; } catch (_) {}
      const loadedAt = fresh?.directory_loaded_at ? new Date(fresh.directory_loaded_at).getTime() : 0;
      if (!msg && fresh && Number(fresh.directory_count) >= 1000 && loadedAt >= startedAt - 60000) {
        $("fcUploadStatus").textContent = Number(fresh.directory_count).toLocaleString() + " dealers loaded. The upload finished.";
        return;
      }
      throw Error((msg || "The upload did not confirm") + ". The previous list is still in place (" + Number(fresh?.directory_count || 0).toLocaleString() + " dealers).");
    }
    $("fcUploadStatus").textContent = "Loaded " + Number(data.loaded).toLocaleString() + " licenses" + (data.removed ? "; removed " + data.removed + " old ones" : "") + ".";
    await load();
  });
  let owner = false;
  return {
    refresh: load,
    refreshIndicator: () => (owner ? load() : Promise.resolve()),
    sync(isOwner) { owner = !!isOwner; return owner ? load() : Promise.resolve(); },
    clear() { owner = false; onCount(0); $("fcOrders").replaceChildren(); }
  };
}

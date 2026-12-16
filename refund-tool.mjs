// Owner "Send a refund" tool (Transactions & refunds → Refunds tab).
// Pick a member → pick numbers on one of their card-paid orders → the site refunds exactly what they paid
// for those numbers through Authorize.net and opens the numbers back up once the refund is confirmed.
const money = (c) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((Number(c) || 0) / 100);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const read = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
const STATUS = { starting: "Starting", waiting_settlement: "Waiting for the charge to settle", sent: "Sent · numbers opening soon", released: "Refunded · numbers open", failed: "Didn't go through", cancelled: "Cancelled" };
const STYLE = ".rt-card{border:1px solid #35473b;border-radius:8px;padding:12px;margin:10px 0}.rt-card h4{margin:0 0 4px;font-size:16px}.rt-card p{margin:4px 0;font-size:14px}.rt-nums{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.rt-nums button{margin:0;min-width:58px;min-height:40px;padding:6px 10px}.rt-nums button[aria-pressed=true]{background:#2a2414;border-color:#d4b466;color:#f3d98f}.rt-total{font-weight:700;font-size:15px}.rt-row{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;border-bottom:1px solid #35473b;padding:10px 0;font-size:14px}.rt-row span{color:#b7c3bb}.rt-bad{color:#ffe1a6}";

export function mountRefundTool({ client, mount, action, status, getMembers = () => [], onRefunded = () => {} }) {
  if (!document.getElementById("rtStyle")) { const s = el("style", STYLE); s.id = "rtStyle"; document.head.append(s); }
  let owner = false, epoch = 0;
  const box = el("section", null, "payment-workspace payment-divider"); box.hidden = true;
  box.append(el("h3", "Send a refund"), el("p", "Pick a member, then tick the numbers to refund. The site refunds what they paid for those numbers to their card through Authorize.net, and the numbers open back up once Authorize.net confirms it."));
  const search = el("input"); search.type = "search"; search.placeholder = "Find a member by callsign or name"; search.id = "rtSearch";
  const pick = el("select"); pick.id = "rtMember";
  const sLabel = el("label", "Member"); sLabel.htmlFor = pick.id;
  const orders = el("div"), note = el("p", "", "small"); note.setAttribute("role", "status");
  const recentTitle = el("h3", "Recent refunds from the site"), recent = el("div");
  box.append(search, sLabel, pick, orders, note, recentTitle, recent);
  mount.prepend(box);

  function fillMembers() {
    const q = search.value.trim().toLowerCase(), keep = pick.value; pick.replaceChildren();
    const ph = el("option", "Choose a member"); ph.value = ""; pick.append(ph);
    const matches = getMembers().filter((m) => !q || (m.callsign + " " + (m.full_name || "") + " " + (m.contact_email || "")).toLowerCase().includes(q));
    if (q) ph.textContent = matches.length ? matches.length + " match" + (matches.length === 1 ? "" : "es") + " · choose one" : "No members match";
    for (const m of matches.sort((a, b) => String(a.callsign).localeCompare(String(b.callsign)))) {
      const o = el("option", m.callsign + (m.full_name ? " · " + m.full_name : "")); o.value = m.user_id; pick.append(o);
    }
    pick.value = keep && [...pick.options].some((o) => o.value === keep) ? keep : matches.length === 1 ? matches[0].user_id : "";
    if (pick.value !== keep) action(loadOrders);
  }

  async function loadOrders() {
    orders.replaceChildren(); note.textContent = "";
    if (!owner || !pick.value) return;
    const v = epoch, member = getMembers().find((m) => m.user_id === pick.value), rows = await read(client.rpc("gac_owner_refundable_orders", { p_member: pick.value }));
    if (v !== epoch) return;
    if (!rows.length) { orders.append(el("p", "No card-paid numbers to refund for this member.")); return; }
    for (const r of rows) {
      const card = el("div", null, "rt-card"), selected = new Set();
      card.append(el("h4", r.collection), el("p", "Paid " + money(r.amount_cents) + " · " + money(r.unit_cents) + " per number" + (r.refunded_cents ? " · Already refunded " + money(r.refunded_cents) : "") + " · " + new Date(r.paid_at).toLocaleDateString()));
      const blocked = !r.can_release ? "This group is closed or recognized, so its numbers stay in history. Refund it in Authorize.net if needed." : !r.exact_unit ? "The per-number price isn't exact on this payment. Refund it in Authorize.net." : r.refund_in_progress ? "A refund for this payment is already in progress." : "";
      if (blocked) { card.append(el("p", blocked, "rt-bad")); orders.append(card); continue; }
      const nums = el("div", null, "rt-nums"), total = el("p", "", "rt-total"), all = el("button", "Select all", "secondary"), send = el("button", "Send refund");
      all.type = send.type = "button";
      const update = () => { for (const b of nums.querySelectorAll("button")) b.setAttribute("aria-pressed", String(selected.has(Number(b.dataset.n)))); total.textContent = selected.size ? "Refund " + money(selected.size * r.unit_cents) + " for #" + [...selected].sort((a, b) => a - b).join(", #") : "Tick the numbers to refund"; send.disabled = !selected.size; all.textContent = selected.size === r.numbers.length ? "Clear" : "Select all"; };
      for (const n of r.numbers) { const b = el("button", "#" + n, "secondary"); b.type = "button"; b.dataset.n = n; b.onclick = () => { selected.has(n) ? selected.delete(n) : selected.add(n); update(); }; nums.append(b); }
      all.onclick = () => { if (selected.size === r.numbers.length) selected.clear(); else r.numbers.forEach((n) => selected.add(n)); update(); };
      send.onclick = () => action(async () => {
        if (!owner || !selected.size) return;
        const list = [...selected].sort((a, b) => a - b), amount = list.length * r.unit_cents;
        if (!confirm("Refund " + money(amount) + " to " + (member?.callsign || "this member") + " for " + r.collection + " #" + list.join(", #") + "?\n\nThis sends money back to their card through Authorize.net, and those numbers open up for other members.")) return;
        send.disabled = true; note.textContent = "Sending the refund to Authorize.net…";
        const { data, error } = await client.functions.invoke("gac-owner-refund", { body: { action: "refund", order: r.order_id, numbers: list } });
        let msg = data?.message || data?.error;
        if (error && !msg) { try { msg = (await error.context?.json())?.error; } catch {} }
        note.textContent = msg || (error ? "The refund couldn't finish. Check Recent transactions before trying again." : "Refund sent.");
        status(note.textContent);
        await Promise.all([loadOrders(), loadRecent()]); onRefunded();
      });
      update(); card.append(nums, total, all, send); orders.append(card);
    }
  }

  async function loadRecent() {
    if (!owner) return;
    const v = epoch, rows = await read(client.rpc("gac_owner_refund_requests"));
    if (v !== epoch) return;
    recent.replaceChildren();
    if (!rows.length) { recent.append(el("p", "No refunds sent from the site yet.", "small")); return; }
    for (const r of rows) {
      const row = el("div", null, "rt-row"), left = el("div");
      left.append(el("strong", r.callsign + " · " + r.collection + " #" + r.numbers.join(", #")), el("br"), el("span", (STATUS[r.status] || r.status) + (r.method === "void" ? " (cancelled the charge)" : "") + (r.error ? " · " + r.error : "") + " · " + new Date(r.created_at).toLocaleString()));
      row.append(left, el("strong", money(r.amount_cents)));
      if (r.status === "waiting_settlement") { const c = el("button", "Cancel", "secondary"); c.type = "button"; c.onclick = () => action(async () => { if (!confirm("Cancel this queued refund? Nothing has been sent yet.")) return; await read(client.rpc("gac_owner_cancel_refund_request", { p_id: r.id })); await Promise.all([loadRecent(), loadOrders()]); }); row.append(c); }
      recent.append(row);
    }
  }

  search.oninput = fillMembers;
  pick.onchange = () => action(loadOrders);
  return {
    async sync(isOwner) { epoch++; owner = isOwner; box.hidden = !owner; if (!owner) return this.clear(); fillMembers(); await Promise.all([loadRecent(), loadOrders()]).catch(() => {}); },
    refresh: () => Promise.all([loadRecent(), loadOrders()]),
    openFor(memberId) { search.value = ""; fillMembers(); if ([...pick.options].some((o) => o.value === memberId)) { pick.value = memberId; action(loadOrders); } box.scrollIntoView?.({ block: "start" }); },
    clear() { epoch++; owner = false; box.hidden = true; orders.replaceChildren(); recent.replaceChildren(); note.textContent = ""; search.value = ""; pick.replaceChildren(); },
  };
}

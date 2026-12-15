// Member payment requests.
// Owner: "Charge a member" — pick a member, enter amount + what it's for, send. Can cancel unpaid requests.
// Member: open requests appear at the top of My orders with a "Pay now" button that opens
// Authorize.net's secure page. Only the verified Authorize.net webhook marks a request paid.
const money = (c) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((Number(c) || 0) / 100);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const read = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
const STATUS = { open: "Waiting for payment", paid: "Paid", cancelled: "Cancelled", review: "Needs review" };

const STYLE = ".pr-row{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:1px solid #35473b;padding:12px 0}.pr-row:last-child{border-bottom:0}.pr-main{min-width:0;flex:1}.pr-main strong{display:block;overflow-wrap:anywhere}.pr-main span{display:block;font-size:13px;color:#b7c3bb;overflow-wrap:anywhere}.pr-amount{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}.pr-badge{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid #485c4c;color:#d5e3c9;margin-top:4px}.pr-badge[data-s=paid]{border-color:#86b495;color:#bfe3c8}.pr-badge[data-s=review]{border-color:#d6ab62;color:#ffe1a6}.pr-row button{margin:0;min-height:38px;padding:8px 14px}.pr-form{display:grid;gap:8px;max-width:520px}.pr-form select,.pr-form input{margin:0}.pr-member-card{border-color:#d6ab62}.pr-history summary{cursor:pointer;color:#b7c3bb;font-size:14px;padding:8px 0}";

export function mountPaymentRequests({ client, addAdmin, memberMount, action, status }) {
  if (!document.getElementById("prStyle")) { const s = el("style", STYLE); s.id = "prStyle"; document.head.append(s); }
  let owner = false, members = [];

  // ---------- Owner panel ----------
  const panel = addAdmin("paymentRequests", "Charge a member", '<div class="card"><h2>Charge a member</h2><p>Send a member a request for a custom amount. They pay from <strong>My orders</strong> on Authorize.net\'s secure page, and it shows paid here automatically.</p><form id="prForm" class="pr-form"><label for="prMember">Member</label><select id="prMember" required></select><label for="prAmount">Amount ($)</label><input id="prAmount" type="number" min="1" max="25000" step="0.01" inputmode="decimal" required><label for="prDescription">What it\'s for (the member sees this)</label><input id="prDescription" maxlength="200" required placeholder="e.g. Custom logo work"><label class="check"><input id="prPush" type="checkbox" checked><span>Send the member a push notification</span></label><button>Send payment request</button></form><p id="prStatus" class="small" role="status" aria-live="polite"></p></div><div class="card"><div class="co-top"><h2>Payment requests</h2><button id="prRefresh" type="button" class="co-refresh">↻ Refresh</button></div><div id="prOpen"></div><details class="pr-history"><summary id="prHistorySummary">Paid &amp; cancelled</summary><div id="prDone"></div></details></div>');
  const $ = (id) => panel.querySelector("#" + id);

  function renderMembers() {
    const sel = $("prMember"), keep = sel.value; sel.replaceChildren();
    const ph = el("option", "Choose a member"); ph.value = ""; sel.append(ph);
    for (const m of members.filter((m) => m.status === "active").sort((a, b) => String(a.callsign).localeCompare(String(b.callsign)))) {
      const o = el("option", m.callsign + (m.full_name ? " · " + m.full_name : "")); o.value = m.user_id; sel.append(o);
    }
    sel.value = members.some((m) => m.user_id === keep) ? keep : "";
  }

  async function loadOwner() {
    if (!owner) return;
    const rows = await read(client.rpc("gac_owner_payment_requests"));
    const open = rows.filter((r) => r.status === "open" || r.status === "review"), done = rows.filter((r) => !open.includes(r));
    $("prOpen").replaceChildren(); $("prDone").replaceChildren();
    if (!open.length) $("prOpen").append(el("p", "No open payment requests.", "small"));
    $("prHistorySummary").textContent = "Paid & cancelled · " + done.length;
    for (const r of rows) {
      const row = el("div", null, "pr-row"), main = el("div", null, "pr-main");
      main.append(el("strong", r.callsign + " · " + r.description));
      main.append(el("span", "Sent " + new Date(r.created_at).toLocaleDateString() + (r.paid_at ? " · Paid " + new Date(r.paid_at).toLocaleString() : "") + (r.transaction_id ? " · Transaction " + r.transaction_id : "")));
      if (r.review_note) main.append(el("span", r.review_note));
      const badge = el("span", STATUS[r.status] || r.status, "pr-badge"); badge.dataset.s = r.status; main.append(badge);
      row.append(main, el("span", money(r.amount_cents), "pr-amount"));
      if (r.status === "open") {
        const cancel = el("button", "Cancel", "secondary"); cancel.type = "button";
        cancel.onclick = () => action(async () => {
          if (!confirm("Cancel the " + money(r.amount_cents) + " request to " + r.callsign + "?")) return;
          await read(client.rpc("gac_owner_cancel_payment_request", { p_id: r.id }));
          status("Payment request cancelled."); await loadOwner();
        });
        row.append(cancel);
      }
      (open.includes(r) ? $("prOpen") : $("prDone")).append(row);
    }
  }

  $("prForm").onsubmit = (e) => { e.preventDefault(); action(async () => {
    if (!owner) throw Error("Owner access required");
    const memberId = $("prMember").value, amount = Math.round(Number($("prAmount").value) * 100), description = $("prDescription").value.trim();
    const m = members.find((x) => x.user_id === memberId);
    if (!m) throw Error("Choose a member.");
    if (!Number.isInteger(amount) || amount < 100 || amount > 2500000) throw Error("Enter an amount between $1.00 and $25,000.00.");
    if (!description) throw Error("Enter what the payment is for.");
    if (!confirm("Request " + money(amount) + " from " + m.callsign + " for \"" + description + "\"?")) return;
    await read(client.rpc("gac_owner_create_payment_request", { p_member: memberId, p_amount_cents: amount, p_description: description }));
    let note = "Payment request sent to " + m.callsign + ".";
    if ($("prPush").checked) {
      const { data, error } = await client.functions.invoke("gac-send-push", { body: { mode: "member", memberId, title: "Payment request from GAC", message: money(amount) + " · " + description.slice(0, 180), url: "https://gacfirearms.com/account.html" } });
      note += error ? " The push notification could not be sent." : data?.skipped ? " (Member has push alerts off.)" : " Push notification sent.";
    }
    $("prForm").reset(); $("prPush").checked = true; $("prStatus").textContent = note; status(note);
    await loadOwner();
  }); };
  $("prRefresh").onclick = () => action(loadOwner);

  // ---------- Member card (top of My orders) ----------
  const card = el("div", null, "card pr-member-card"); card.hidden = true;
  card.append(el("h2", "Payment requests"));
  const list = el("div"); card.append(list);
  const note = el("p", "", "small"); note.setAttribute("role", "status"); card.append(note);
  memberMount?.prepend(card);

  async function pay(r, button) {
    button.disabled = true; note.textContent = "Opening secure payment page…";
    try {
      const { data, error } = await client.functions.invoke("gac-payment-request", { body: { action: "pay", id: r.id } });
      if (error || !data?.token) { let msg = data?.error; try { msg = msg || (await error?.context?.json())?.error; } catch {} throw Error(msg || "The payment page could not open. Try again shortly."); }
      const form = document.createElement("form"); form.method = "POST"; form.action = data.url; form.target = "_self"; form.style.display = "none";
      const t = document.createElement("input"); t.type = "hidden"; t.name = "token"; t.value = data.token; form.append(t); document.body.append(form); form.submit();
    } catch (e) { note.textContent = e.message; button.disabled = false; }
  }

  async function loadMember() {
    const rows = await read(client.rpc("gac_my_payment_requests"));
    const open = rows.filter((r) => r.status === "open");
    const recent = rows.filter((r) => r.status !== "open").slice(0, 5);
    list.replaceChildren(); card.hidden = !open.length && !recent.length;
    for (const r of [...open, ...recent]) {
      const row = el("div", null, "pr-row"), main = el("div", null, "pr-main");
      main.append(el("strong", r.description), el("span", r.status === "paid" && r.paid_at ? "Paid " + new Date(r.paid_at).toLocaleDateString() : "Requested " + new Date(r.created_at).toLocaleDateString()));
      const badge = el("span", r.status === "review" ? "GAC is reviewing this payment" : STATUS[r.status] || r.status, "pr-badge"); badge.dataset.s = r.status; main.append(badge);
      row.append(main, el("span", money(r.amount_cents), "pr-amount"));
      if (r.status === "open") { const b = el("button", "Pay now"); b.type = "button"; b.onclick = () => pay(r, b); row.append(b); }
      list.append(row);
    }
    if (open.length) note.textContent = "You'll pay on Authorize.net's secure page. After paying, it can take a minute to show as paid.";
    else note.textContent = "";
    return open.length;
  }

  return {
    async sync(isOwner, memberList = []) {
      owner = isOwner; members = memberList;
      if (owner) { renderMembers(); await loadOwner().catch(() => {}); }
      return loadMember().catch(() => 0);
    },
    refresh: () => Promise.all([owner ? loadOwner() : null, loadMember()]),
    clear() { owner = false; members = []; list.replaceChildren(); card.hidden = true; $("prOpen").replaceChildren(); $("prDone").replaceChildren(); $("prStatus").textContent = ""; },
  };
}

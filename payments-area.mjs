// Owner "Payments" area: four tabs, each answering one question.
//   To do            – only things that need the owner (badge count, "All clear" when empty)
//   Activity         – every logo purchase, payment request, assignment and refund in one searchable list
//   Request payment  – "Charge a member" (moved here from Members & Messages)
//   Refunds          – Send a refund + refund history (site refunds and refunds made in Authorize.net)
// Existing blocks are MOVED, not rebuilt, so their ids and handlers keep working.
// Troubleshooting tools go to Checkout controls; the pre-spin check goes to Collections (portal passes it there).
const money = (c) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((Number(c) || 0) / 100);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const read = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
const KIND = { purchase: "Logo purchase", credit: "Used GAC credit", request: "Payment request", assigned: "Assigned by you", refund: "Refund" };
const STATUS = { credit: "Paid with GAC credit", paid: "Paid", open: "Waiting for payment", review: "Needs review", cancelled: "Cancelled", voided: "Cancelled charge", refunded: "Refunded", refund_pending: "Refund pending", partially_refunded: "Partly refunded", complimentary: "Free", external_payment: "Paid outside site", refundPendingSettlement: "Refund pending", refundSettledSuccessfully: "Refunded", declined: "Declined" };
const STYLE = ".pa-bar{display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:thin;margin:0 0 16px;border-bottom:1px solid #405140}.pa-bar button{flex:1 1 0;min-width:max-content;justify-content:center;font-size:15px;white-space:nowrap;margin:0;padding:9px 6px;border:1px solid #405140;border-radius:6px 6px 0 0;background:transparent;color:#fff;cursor:pointer;display:inline-flex;align-items:center;gap:7px}.pa-bar button[aria-selected=true]{background:#332a18;border-bottom:2px solid #d4b466}.pa-badge{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:#d4b466;color:#1b1608;font-size:12px;font-weight:800;display:inline-flex;align-items:center;justify-content:center}.pa-badge[hidden]{display:none}.pa-clear{display:flex;gap:10px;align-items:center;padding:16px;border:1px solid #3e5a46;border-radius:8px;background:#13251a;color:#cfe6d4;font-weight:700}.pa-todo-item{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:12px;border:1px solid #6b5a33;border-radius:8px;background:#211b10;margin:0 0 8px}.pa-todo-item button{margin:0;min-height:38px;padding:8px 14px}.pa-tools{display:grid;gap:8px;grid-template-columns:repeat(3,minmax(0,1fr));margin:0 0 12px}.pa-tools input{grid-column:1/-1}.pa-tools input,.pa-tools select{margin:0}.pa-tools select{padding:9px 6px;font-size:14px}@media(min-width:760px){.pa-tools{grid-template-columns:2fr 1fr 1fr 1fr}.pa-tools input{grid-column:auto}}.pa-row{border-bottom:1px solid #35473b}.pa-row summary{list-style:none;cursor:pointer;display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:12px 2px}.pa-row summary::-webkit-details-marker{display:none}.pa-who{font-weight:700;overflow-wrap:anywhere}.pa-what{color:#b7c3bb;font-size:13px;overflow-wrap:anywhere}.pa-amt{font-weight:700;font-variant-numeric:tabular-nums;text-align:right}.pa-st{font-size:12px;text-align:right;color:#d5e3c9}.pa-st[data-s=review],.pa-st[data-s=open]{color:#ffe1a6}.pa-st[data-s=refunded],.pa-st[data-s=voided],.pa-st[data-s=refundSettledSuccessfully],.pa-st[data-s=refundPendingSettlement],.pa-st[data-s=refund_pending]{color:#c9b8ff}.pa-body{padding:0 2px 14px;font-size:14px}.pa-body p{margin:4px 0}.pa-body .small{color:#b7c3bb}.pa-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.pa-actions button{margin:0}.pa-more{margin-top:12px}.pa-count{font-size:13px;color:#b7c3bb;margin:0 0 6px}";

export function mountPaymentsArea({ client, card, workspace, requestPanel, controlsHost, action, status, messageMember = () => {}, openRefund = () => {}, onTodo = () => {} }) {
  if (!card || !workspace || card.dataset.area) return null;
  card.dataset.area = "1";
  if (!document.getElementById("paStyle")) { const s = el("style", STYLE); s.id = "paStyle"; document.head.append(s); }
  const heading = card.querySelector("h2"); if (heading) heading.textContent = "Payments";
  const h3 = (node) => (node.querySelector?.("h3")?.textContent || "").trim();
  const nodes = [...workspace.children];
  const reviewSection = nodes.find((n) => n.classList?.contains("payment-needs-attention"));
  const recoveryPanel = nodes.find((n) => h3(n) === "Recent transactions");
  const refundRelease = nodes.find((n) => n.classList?.contains("payment-refunds"));
  const refundTool = nodes.find((n) => h3(n) === "Send a refund");
  const readiness = nodes.find((n) => n.classList?.contains("payment-readiness-panel")) || null;
  readiness?.remove(); // lives under Collections → Wheel settings now (portal re-homes it)

  // ---- Troubleshooting (Checkout controls): sync, retry updates, connection checks
  const trouble = el("details", null, "card"); trouble.append(el("summary", "Troubleshooting · payment sync and connection checks"));
  trouble.querySelector("summary").style.cssText = "cursor:pointer;font-weight:700";
  const tNote = el("p", "The site checks Authorize.net every 5 minutes on its own. Use these only if a payment seems stuck.", "small"); trouble.append(tNote);
  if (recoveryPanel) { const run = [...recoveryPanel.querySelectorAll("button")].find((b) => b.textContent === "Sync payments"); const st = recoveryPanel.querySelector('[role="status"]') || recoveryPanel.querySelector("p"); if (run) trouble.append(run); if (st) trouble.append(st); }
  const updateTools = reviewSection?.querySelector(".payment-tools"); if (updateTools) { updateTools.open = true; trouble.append(updateTools); }
  const conn = card.querySelector(".payment-connection-tools"); if (conn) trouble.append(conn);
  controlsHost?.append(trouble);
  recoveryPanel?.remove(); // its list is replaced by Activity; load code may still run on the detached nodes harmlessly

  // ---- Panes
  const panes = { todo: el("div", null, "payment-workspace"), activity: el("div", null, "payment-workspace"), request: el("div"), refunds: el("div", null, "payment-workspace") };
  // To do
  const summary = el("div"); panes.todo.append(summary);
  // Wrapped so its own owner/visibility toggles can't fight the To do "All clear" state.
  const reviewWrap = el("div");
  if (reviewSection) { const t = reviewSection.querySelector("h3"); if (t) t.textContent = "Payments to review"; reviewWrap.append(reviewSection); panes.todo.append(reviewWrap); }
  // Activity
  const tools = el("div", null, "pa-tools"), search = el("input"), kind = el("select"), group = el("select"), state = el("select");
  search.type = "search"; search.placeholder = "Search callsign, group, number or transaction"; search.setAttribute("aria-label", "Search activity");
  for (const [sel, label, opts] of [[kind, "Type", [["", "All types"], ["purchase", "Logo purchases"], ["credit", "Used GAC credit"], ["request", "Payment requests"], ["assigned", "Assigned by you"], ["refund", "Refunds"]]], [state, "Status", [["", "Any status"], ["paid", "Paid"], ["open", "Waiting for payment"], ["review", "Needs review"], ["refund", "Refunded or cancelled"]]]]) { sel.setAttribute("aria-label", label); for (const [v, t] of opts) { const o = el("option", t); o.value = v; sel.append(o); } }
  group.setAttribute("aria-label", "Group");
  tools.append(search, kind, group, state);
  const count = el("p", "", "pa-count"), list = el("div"), more = el("button", "Show more", "secondary pa-more"); more.type = "button";
  panes.activity.append(tools, count, list, more);
  // Request payment
  // Move the whole panel (not just its children): payment-requests.mjs looks its fields up inside this element.
  if (requestPanel) { requestPanel.hidden = false; panes.request.append(requestPanel); }
  // Refunds
  if (refundTool) panes.refunds.append(refundTool);
  if (refundRelease) { const t = refundRelease.querySelector("h3"); if (t) t.textContent = "Refunds made in Authorize.net"; panes.refunds.append(refundRelease); }
  for (const n of [...workspace.children]) panes.todo.append(n); // anything else stays visible under To do

  // ---- Tabs
  const TABS = [["todo", "To do"], ["activity", "Activity"], ["request", "Requests"], ["refunds", "Refunds"]];
  const bar = el("div", null, "pa-bar"); bar.setAttribute("role", "tablist");
  const buttons = new Map(), badge = el("span", "", "pa-badge"); badge.hidden = true;
  let current = "todo", owner = false, epoch = 0, rows = [], shown = 25;
  function select(name) {
    current = name;
    for (const [k, p] of Object.entries(panes)) p.hidden = k !== name;
    for (const [k, b] of buttons) b.setAttribute("aria-selected", String(k === name));
    if (owner && name === "request") { client.rpc("gac_owner_mark_payment_requests_seen").then(() => loadTodo()).catch(() => {}); }
    if (owner) action(name === "activity" ? loadActivity : name === "todo" ? loadTodo : async () => {});
  }
  for (const [k, label] of TABS) { const b = el("button", label); b.type = "button"; b.setAttribute("role", "tab"); if (k === "todo") b.append(badge); b.onclick = () => select(k); buttons.set(k, b); bar.append(b); }
  workspace.before(bar);
  workspace.append(...Object.values(panes));

  // ---- To do
  async function loadTodo() {
    if (!owner) return;
    const v = epoch;
    const safe = (q) => read(q).catch(() => []);
    const [reviews, protectedRows, requests, refunds, releases, requestUpdates] = await Promise.all([
      safe(client.rpc("gac_owner_payment_review_details")), safe(client.rpc("gac_owner_payment_allocations")), safe(client.rpc("gac_owner_payment_requests")),
      safe(client.rpc("gac_owner_refund_requests")), safe(client.rpc("gac_owner_refund_release_details")), safe(client.rpc("gac_owner_payment_request_updates"))]);
    if (v !== epoch || !owner) return;
    const reqReview = (requests || []).filter((r) => r.status === "review");
    const refundWaiting = (refunds || []).filter((r) => r.status === "waiting_settlement" || r.status === "failed");
    const releaseNeeded = (releases || []).filter((r) => r.can_release && (r.refund_credit_cents - r.released_credit_cents) >= r.unit_cents && (r.numbers || []).some((n) => !(r.released_numbers || []).includes(n)));
    const unseen = Math.max(0, Number(requestUpdates) || 0);
    const items = [
      [unseen, (n) => n === 1 ? "1 payment request was paid or updated" : n + " payment requests were paid or updated", "View", "request"],
      [reqReview.length, reqReview.length === 1 ? "1 payment request needs review" : reqReview.length + " payment requests need review", "Open", "request"],
      [refundWaiting.filter((r) => r.status === "failed").length, (n) => n === 1 ? "1 refund didn't go through" : n + " refunds didn't go through", "Open", "refunds"],
      [refundWaiting.filter((r) => r.status === "waiting_settlement").length, (n) => (n === 1 ? "1 partial refund is" : n + " partial refunds are") + " waiting for the charge to settle. It goes out automatically.", "View", "refunds"],
      [releaseNeeded.length, (n) => (n === 1 ? "1 refund" : n + " refunds") + " made in Authorize.net " + (n === 1 ? "has" : "have") + " numbers to release", "Open", "refunds"],
    ].filter(([n]) => n > 0);
    const reviewCount = (reviews || []).length + (protectedRows || []).length;
    const total = items.reduce((a, [n]) => a + n, 0) + reviewCount;
    summary.replaceChildren();
    if (!total) { const c = el("div", null, "pa-clear"); c.append(el("span", "✓"), el("span", "All clear. Nothing needs you right now.")); summary.append(c); }
    for (const [n, text, btn, tab] of items) { const row = el("div", null, "pa-todo-item"); row.append(el("span", typeof text === "function" ? text(n) : text)); const b = el("button", btn, "secondary"); b.type = "button"; b.onclick = () => select(tab); row.append(b); summary.append(row); }
    reviewWrap.hidden = reviewCount === 0;
    badge.hidden = !total; badge.textContent = String(total); onTodo(total);
  }

  // ---- Activity
  const matches = () => {
    const q = search.value.trim().toLowerCase(), k = kind.value, g = group.value, s = state.value;
    return rows.filter((r) => (!k || r.kind === k) && (!g || r.collection === g)
      && (!s || (s === "refund" ? ["refunded", "voided", "refund_pending", "partially_refunded", "refundPendingSettlement", "refundSettledSuccessfully", "cancelled"].includes(r.status) || r.kind === "refund" : r.status === s))
      && (!q || [r.callsign, r.collection, r.transaction_id, r.description, ...(r.numbers || []).map((n) => "#" + n + " " + n)].join(" ").toLowerCase().includes(q)));
  };
  function renderActivity() {
    const all = matches(); list.replaceChildren();
    count.textContent = all.length + (all.length === 1 ? " entry" : " entries") + (rows.length !== all.length ? " match" : "");
    if (!all.length) list.append(el("p", rows.length ? "Nothing matches. Try a different search or filter." : "No payment activity yet.", "small"));
    for (const r of all.slice(0, shown)) {
      const d = el("details", null, "pa-row"), s = el("summary");
      const nums = (r.numbers || []).map((n) => "#" + n).join(", ");
      s.append(el("span", r.callsign + " · " + (KIND[r.kind] || r.kind), "pa-who"), el("span", (r.kind === "refund" ? "−" : "") + money(r.amount_cents), "pa-amt"),
        el("span", [r.collection, nums].filter(Boolean).join(" · ") || r.description || "", "pa-what"));
      const st = el("span", STATUS[r.status] || String(r.status || "").replaceAll("_", " "), "pa-st"); st.dataset.s = r.status; s.append(st);
      const body = el("div", null, "pa-body");
      body.append(el("p", new Date(r.at).toLocaleString(), "small"));
      if (r.description) body.append(el("p", r.description));
      if (r.transaction_id) body.append(el("p", "Transaction " + r.transaction_id, "small"));
      const acts = el("div", null, "pa-actions");
      if (r.refundable) { const b = el("button", "Refund numbers"); b.type = "button"; b.onclick = () => { select("refunds"); openRefund(r.member_id); }; acts.append(b); }
      if (r.member_id) { const m = el("button", "Message " + r.callsign, "secondary"); m.type = "button"; m.onclick = () => messageMember(r.member_id); acts.append(m); }
      if (acts.children.length) body.append(acts);
      d.append(s, body); list.append(d);
    }
    more.hidden = all.length <= shown;
  }
  function fillGroups() {
    const keep = group.value, names = [...new Set(rows.map((r) => r.collection).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    group.replaceChildren(); const all = el("option", "All groups"); all.value = ""; group.append(all);
    for (const n of names) { const o = el("option", n); o.value = n; group.append(o); }
    group.value = names.includes(keep) ? keep : "";
  }
  async function loadActivity() { if (!owner) return; const v = epoch, data = await read(client.rpc("gac_owner_payment_activity")); if (v !== epoch || !owner) return; rows = data || []; fillGroups(); renderActivity(); }
  search.oninput = kind.onchange = group.onchange = state.onchange = () => { shown = 25; renderActivity(); };
  more.onclick = () => { shown += 25; renderActivity(); };

  select("todo");
  return {
    readiness,
    select,
    async sync(isOwner) { epoch++; owner = isOwner; bar.hidden = !owner; if (owner) { await loadTodo().catch(() => {}); if (current === "activity") await loadActivity().catch(() => {}); } },
    refresh: () => Promise.all([loadTodo(), current === "activity" ? loadActivity() : null]),
    clear() { epoch++; owner = false; rows = []; list.replaceChildren(); summary.replaceChildren(); badge.hidden = true; onTodo(0); },
  };
}

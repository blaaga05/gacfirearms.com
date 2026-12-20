// Member payment requests.
// Owner: "Charge a member" — pick a member, enter amount + what it's for, send. Optionally include numbers
// in a group: either you pick them (they're reserved until paid) or the member picks a set count when paying.
// Member: open requests appear at the top of My orders with a "Pay now" button that opens Authorize.net's
// secure page. A free pick ($0) has a "Claim numbers" button instead and assigns the numbers right away
// as a complimentary order. Only the verified Authorize.net webhook marks a request paid and assigns its numbers.
const money = (c) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((Number(c) || 0) / 100);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const read = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
const STATUS = { open: "Waiting for payment", paid: "Paid", cancelled: "Cancelled", review: "Needs review" };
const FREE_STATUS = { open: "Waiting for member to pick", paid: "Claimed", cancelled: "Cancelled", review: "Needs review" };
const numList = (a) => (a || []).map((n) => "#" + n).join(", ");

const STYLE = ".pr-row{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border-bottom:1px solid #35473b;padding:12px 0}.pr-row:last-child{border-bottom:0}.pr-main{min-width:0;flex:1}.pr-main strong{display:block;overflow-wrap:anywhere}.pr-main span{display:block;font-size:13px;color:#b7c3bb;overflow-wrap:anywhere}.pr-amount{font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}.pr-badge{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid #485c4c;color:#d5e3c9;margin-top:4px}.pr-badge[data-s=paid]{border-color:#86b495;color:#bfe3c8}.pr-badge[data-s=review]{border-color:#d6ab62;color:#ffe1a6}.pr-row button{margin:0;min-height:38px;padding:8px 14px}.pr-form{display:grid;gap:8px;max-width:560px}.pr-form select,.pr-form input{margin:0}.pr-member-card{border-color:#d6ab62}.pr-history summary{cursor:pointer;color:#b7c3bb;font-size:14px;padding:8px 0}.pr-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(54px,1fr));gap:6px;margin:6px 0}.pr-grid button{margin:0;padding:8px 0;min-height:40px}.pr-grid button[aria-pressed=true]{background:#2a2414;border-color:#d4b466;color:#f3d98f}.pr-numbers{border:1px solid #35473b;border-radius:8px;padding:10px;display:grid;gap:8px}.pr-pay{flex-basis:100%;display:grid;gap:8px;margin-top:6px}.pr-pay .check{font-size:13px;color:#d5e3c9}.fp-popup{width:min(92vw,460px);max-height:85dvh;overflow:auto;background:#101711;color:#f3f4ed;border:2px solid #d4b466;border-radius:14px;padding:24px;box-shadow:0 20px 80px #000b}.fp-popup::backdrop{background:#000c;backdrop-filter:blur(5px)}.fp-popup h2{font-size:24px;margin:0 0 8px;color:#f3d98f}.fp-popup p{margin:0 0 16px;line-height:1.45}.fp-popup button{display:block;width:100%;margin:8px 0 0;white-space:normal;min-height:44px}";

export function mountPaymentRequests({ client, addAdmin, memberMount, action, status, getCollections = () => [], getAcknowledgment = () => "", onClaimed = null, onFreePicks = null, openOrders = null, isOnOrders = () => false }) {
  if (!document.getElementById("prStyle")) { const s = el("style", STYLE); s.id = "prStyle"; document.head.append(s); }
  let owner = false, members = [], picked = new Set(), groupPrice = 0, amountTouched = false;

  // ---------- Owner panel ----------
  const panel = addAdmin("paymentRequests", "Charge a member", '<div class="card"><h2>Charge a member</h2><p>Send a member a request for a custom amount. They pay from <strong>My orders</strong> on Authorize.net\'s secure page, and it shows paid here automatically.</p><form id="prForm" class="pr-form"><label for="prSearch">Find a member</label><input id="prSearch" type="search" placeholder="Type a callsign or name" autocomplete="off"><label for="prMember">Member</label><select id="prMember" required></select><label for="prMode">Numbers</label><select id="prMode"><option value="none">No numbers · just a payment</option><option value="owner">Include numbers · I pick them</option><option value="member">Include numbers · member picks</option></select><div id="prNumbers" class="pr-numbers" hidden><label for="prGroup">Callsign group</label><select id="prGroup"></select><div id="prPickWrap"><p class="small" id="prPickHelp">Tap the open numbers to include. They\'re reserved for this member until they pay or you cancel.</p><div id="prGrid" class="pr-grid"></div></div><div id="prCountWrap" hidden><label for="prCount">How many numbers the member picks</label><input id="prCount" type="number" min="1" max="50" step="1" value="1"><p class="small">The member chooses from the open numbers when they pay. Their picks are held while they pay.</p></div></div><div id="prAmountWrap" class="pr-form"><label for="prAmount">Amount ($)</label><input id="prAmount" type="number" min="1" max="25000" step="0.01" inputmode="decimal" required><p id="prAmountHint" class="small" hidden></p></div><p id="prFreeHint" class="small" hidden>No charge. The member picks from the open numbers and taps Claim numbers. They\'re assigned right away as complimentary, even while the group is paused.</p><label for="prDescription">What it\'s for (the member sees this)</label><input id="prDescription" maxlength="200" required placeholder="e.g. Custom logo work"><label class="check"><input id="prPush" type="checkbox" checked><span>Send the member a push notification</span></label><button>Send payment request</button></form><p id="prStatus" class="small" role="status" aria-live="polite"></p></div><div class="card"><div class="co-top"><h2>Payment requests</h2><button id="prRefresh" type="button" class="co-refresh">↻ Refresh</button></div><div id="prOpen"></div><details class="pr-history"><summary id="prHistorySummary">Paid &amp; cancelled</summary><div id="prDone"></div></details></div>');
  const $ = (id) => panel.querySelector("#" + id);

  function renderMembers() {
    const sel = $("prMember"), keep = sel.value, q = $("prSearch").value.trim().toLowerCase(); sel.replaceChildren();
    const matches = members.filter((m) => m.status === "active" && (!q || (m.callsign + " " + (m.full_name || "") + " " + (m.contact_email || "")).toLowerCase().includes(q))).sort((a, b) => String(a.callsign).localeCompare(String(b.callsign)));
    const ph = el("option", q ? (matches.length ? matches.length + " match" + (matches.length === 1 ? "" : "es") + " · choose one" : "No members match") : "Choose a member"); ph.value = ""; sel.append(ph);
    for (const m of matches) { const o = el("option", m.callsign + (m.full_name ? " · " + m.full_name : "")); o.value = m.user_id; sel.append(o); }
    sel.value = matches.some((m) => m.user_id === keep) ? keep : matches.length === 1 ? matches[0].user_id : "";
  }
  const usableGroups = () => getCollections().filter((c) => !c.is_test && !c.archived_at && ["draft", "open", "closed"].includes(c.state) && (!c.recognition_at || new Date(c.recognition_at) > new Date()));
  function renderGroups() {
    const sel = $("prGroup"), keep = sel.value; sel.replaceChildren();
    const ph = el("option", "Choose a group"); ph.value = ""; sel.append(ph);
    for (const c of usableGroups()) { const o = el("option", c.callsign + " · " + money(c.price_cents) + " each"); o.value = c.id; sel.append(o); }
    sel.value = usableGroups().some((c) => c.id === keep) ? keep : "";
  }
  function count() { const mode = $("prMode").value; return mode === "owner" ? picked.size : mode === "member" || mode === "free" ? Math.max(0, Math.floor(Number($("prCount").value) || 0)) : 0; }
  function syncAmount() {
    const mode = $("prMode").value, n = count(), g = usableGroups().find((c) => c.id === $("prGroup").value);
    groupPrice = g ? Number(g.price_cents) : 0;
    const hint = $("prAmountHint"), free = mode === "free";
    $("prAmountWrap").hidden = free; $("prFreeHint").hidden = !free; $("prAmount").required = !free;
    hint.hidden = mode === "none" || free || !g;
    if (free) { if (g && (!$("prDescription").value.trim() || $("prDescription").dataset.auto === "1")) { $("prDescription").value = "Free pick · " + g.callsign + " · " + count() + " number" + (count() === 1 ? "" : "s"); $("prDescription").dataset.auto = "1"; } return; }
    if (mode !== "none" && g) {
      hint.textContent = n + " × " + money(groupPrice) + " = " + money(n * groupPrice) + ". Change the amount if you're charging a difference instead.";
      if (!amountTouched) $("prAmount").value = n ? ((n * groupPrice) / 100).toFixed(2) : "";
      if (!$("prDescription").value.trim() || $("prDescription").dataset.auto === "1") { $("prDescription").value = g.callsign + " · " + n + " number" + (n === 1 ? "" : "s"); $("prDescription").dataset.auto = "1"; }
    }
  }
  async function loadGrid() {
    const grid = $("prGrid"); grid.replaceChildren(); picked.clear(); syncAmount();
    const id = $("prGroup").value; if (!id || $("prMode").value !== "owner") return;
    const rows = await read(client.rpc("gac_number_availability", { p_collection: id }));
    const open = rows.filter((r) => r.number_state === "available");
    if (!open.length) { grid.append(el("p", "No open numbers in this group.", "small")); return; }
    for (const r of open) {
      const b = el("button", "#" + r.edition_number, "secondary"); b.type = "button"; b.setAttribute("aria-pressed", "false");
      b.onclick = () => { const n = r.edition_number; picked.has(n) ? picked.delete(n) : picked.add(n); b.setAttribute("aria-pressed", String(picked.has(n))); syncAmount(); };
      grid.append(b);
    }
  }
  $("prSearch").oninput = renderMembers;
  $("prMode").onchange = () => action(async () => { const mode = $("prMode").value; $("prNumbers").hidden = mode === "none"; $("prPickWrap").hidden = mode !== "owner"; $("prCountWrap").hidden = mode !== "member" && mode !== "free"; amountTouched = false; renderGroups(); await loadGrid(); });
  $("prGroup").onchange = () => action(loadGrid);
  $("prCount").oninput = syncAmount;
  $("prAmount").oninput = () => { amountTouched = true; };
  $("prDescription").oninput = () => { $("prDescription").dataset.auto = "0"; };

  async function loadOwner() {
    if (!owner) return;
    // Free picks ($0) live under Number holds → Assign numbers.
    const rows = (await read(client.rpc("gac_owner_payment_requests"))).filter((r) => Number(r.amount_cents) !== 0);
    const open = rows.filter((r) => r.status === "open" || r.status === "review"), done = rows.filter((r) => !open.includes(r));
    $("prOpen").replaceChildren(); $("prDone").replaceChildren();
    if (!open.length) $("prOpen").append(el("p", "No open payment requests.", "small"));
    $("prHistorySummary").textContent = "Paid & cancelled · " + done.length;
    for (const r of rows) {
      const row = el("div", null, "pr-row"), main = el("div", null, "pr-main");
      main.append(el("strong", r.callsign + " · " + r.description));
      const isFree = Number(r.amount_cents) === 0;
      if (r.collection) main.append(el("span", r.collection + " · " + (r.numbers?.length ? numList(r.numbers) : "member picks " + r.pick_count) + (r.number_mode === "member" && r.status === "open" ? " (member picks)" : "") + (isFree ? " · free pick" : "")));
      main.append(el("span", "Sent " + new Date(r.created_at).toLocaleDateString() + (r.paid_at ? (isFree ? " · Claimed " : " · Paid ") + new Date(r.paid_at).toLocaleString() : "") + (r.transaction_id ? " · Transaction " + r.transaction_id : "")));
      if (r.review_note) main.append(el("span", r.review_note));
      const badge = el("span", isFree ? FREE_STATUS[r.status] || r.status : STATUS[r.status] || r.status, "pr-badge"); badge.dataset.s = r.status; main.append(badge);
      row.append(main, el("span", isFree ? "Free" : money(r.amount_cents), "pr-amount"));
      if (r.status === "open") {
        const cancel = el("button", "Cancel", "secondary"); cancel.type = "button";
        cancel.onclick = () => action(async () => {
          if (!confirm("Cancel the " + (isFree ? "free pick" : money(r.amount_cents) + " request") + " to " + r.callsign + "?" + (r.collection ? " Any numbers held for it open back up." : ""))) return;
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
    const free = $("prMode").value === "free";
    const memberId = $("prMember").value, amount = free ? 0 : Math.round(Number($("prAmount").value) * 100), description = $("prDescription").value.trim(), mode = $("prMode").value;
    const m = members.find((x) => x.user_id === memberId), g = usableGroups().find((c) => c.id === $("prGroup").value);
    if (!m) throw Error("Choose a member.");
    if (mode !== "none" && !g) throw Error("Choose a callsign group.");
    if (mode === "owner" && !picked.size) throw Error("Tap at least one number.");
    if ((mode === "member" || free) && (count() < 1 || count() > 50)) throw Error("Enter how many numbers the member picks (1–50).");
    if (!free && (!Number.isInteger(amount) || amount < 100 || amount > 2500000)) throw Error("Enter an amount between $1.00 and $25,000.00.");
    if (!description) throw Error("Enter what the payment is for.");
    const nums = [...picked].sort((a, b) => a - b);
    const what = mode === "owner" ? " for " + g.callsign + " " + numList(nums) : mode === "member" ? " for " + count() + " number(s) they pick in " + g.callsign : "";
    if (free && !confirm("Send " + m.callsign + " a free pick of " + count() + " number" + (count() === 1 ? "" : "s") + " in " + g.callsign + " (\"" + description + "\")? No card will be charged.")) return;
    if (!free && !confirm("Request " + money(amount) + " from " + m.callsign + what + " (\"" + description + "\")?")) return;
    if (mode === "none") await read(client.rpc("gac_owner_create_payment_request", { p_member: memberId, p_amount_cents: amount, p_description: description }));
    else await read(client.rpc("gac_owner_create_number_request", { p_member: memberId, p_collection: g.id, p_numbers: mode === "owner" ? nums : null, p_pick_count: mode === "member" || free ? count() : null, p_amount_cents: amount, p_description: description }));
    let note = (free ? "Free pick sent to " : "Payment request sent to ") + m.callsign + ".";
    if ($("prPush").checked) {
      const { data, error } = await client.functions.invoke("gac-send-push", { body: { mode: "member", memberId, title: free ? "Free pick from GAC" : "Payment request from GAC", message: free ? "Pick " + count() + " number" + (count() === 1 ? "" : "s") + " in " + g.callsign + " · no charge. Open My orders to choose." : money(amount) + " · " + description.slice(0, 180), url: "https://gacfirearms.com/account.html" } });
      note += error ? " The push notification could not be sent." : data?.skipped ? " (Member has push alerts off.)" : " Push notification sent.";
    }
    $("prForm").reset(); renderMembers(); $("prPush").checked = true; $("prDescription").dataset.auto = "0"; amountTouched = false; picked.clear();
    $("prNumbers").hidden = true; $("prAmountHint").hidden = true; $("prAmountWrap").hidden = false; $("prFreeHint").hidden = true; $("prAmount").required = true; $("prGrid").replaceChildren();
    $("prStatus").textContent = note; status(note);
    await loadOwner();
  }); };
  $("prRefresh").onclick = () => action(loadOwner);

  // ---------- Member card (top of My orders) ----------
  const card = el("div", null, "card pr-member-card"); card.hidden = true;
  const cardTitle = el("h2", "Payment requests"); card.append(cardTitle);
  const list = el("div"); card.append(list);
  const note = el("p", "", "small"); note.setAttribute("role", "status"); card.append(note);
  memberMount?.prepend(card);

  async function pay(r, button, numbers, ack) {
    button.disabled = true; note.textContent = "Opening secure payment page…";
    try {
      const body = { action: "pay", id: r.id };
      if (r.number_mode !== "none") { body.acknowledgment = ack; if (r.number_mode === "member") body.numbers = numbers; }
      const { data, error } = await client.functions.invoke("gac-payment-request", { body });
      if (error || !data?.token) { let msg = data?.error; try { msg = msg || (await error?.context?.json())?.error; } catch {} throw Error(msg || "The payment page could not open. Try again shortly."); }
      const form = document.createElement("form"); form.method = "POST"; form.action = data.url; form.target = "_self"; form.style.display = "none";
      const t = document.createElement("input"); t.type = "hidden"; t.name = "token"; t.value = data.token; form.append(t); document.body.append(form); form.submit();
    } catch (e) { note.textContent = e.message; button.disabled = false; }
  }

  async function claim(r, button, numbers, ack) {
    if (!confirm("Claim " + numList(numbers) + " in " + r.collection + "? No charge.")) return;
    button.disabled = true; note.textContent = "Claiming your numbers…";
    try {
      const res = await read(client.rpc("gac_claim_free_pick", { p_id: r.id, p_numbers: numbers, p_acknowledgment: ack }));
      note.textContent = numList(res?.numbers || numbers) + " in " + r.collection + " " + ((res?.numbers || numbers).length === 1 ? "is" : "are") + " yours.";
      status?.(note.textContent);
      await loadMember(); note.textContent = numList(res?.numbers || numbers) + " in " + r.collection + " claimed.";
      onClaimed?.();
    } catch (e) { note.textContent = e.message; button.disabled = false; }
  }

  function payControls(r, row) {
    const wrap = el("div", null, "pr-pay"), chosen = new Set(r.number_mode === "member" && r.numbers ? r.numbers : []);
    const ackText = getAcknowledgment();
    let ackBox = null;
    const free = Number(r.amount_cents) === 0;
    const b = el("button", free ? "Claim numbers" : "Pay now"); b.type = "button";
    const ready = () => { b.disabled = (r.number_mode === "member" && chosen.size !== r.pick_count) || (ackBox && !ackBox.checked); };
    if (r.number_mode === "member") {
      const help = el("p", "Choose " + r.pick_count + " number" + (r.pick_count === 1 ? "" : "s") + " in " + r.collection + ".", "small"), grid = el("div", null, "pr-grid");
      wrap.append(help, grid);
      read(client.rpc("gac_payment_request_open_numbers", { p_id: r.id })).then((nums) => {
        if (!nums.length) { grid.append(el("p", "No open numbers right now. Message GAC.", "small")); return; }
        for (const n of nums) {
          const nb = el("button", "#" + n, "secondary"); nb.type = "button"; nb.setAttribute("aria-pressed", String(chosen.has(n)));
          nb.onclick = () => { if (chosen.has(n)) chosen.delete(n); else if (chosen.size < r.pick_count) chosen.add(n); nb.setAttribute("aria-pressed", String(chosen.has(n))); help.textContent = "Choose " + r.pick_count + " in " + r.collection + " · " + chosen.size + " picked"; ready(); };
          grid.append(nb);
        }
      }).catch(() => grid.append(el("p", "Couldn't load numbers. Refresh to try again.", "small")));
    }
    if (r.number_mode !== "none" && !free) {
      const label = el("label", null, "check"); ackBox = el("input"); ackBox.type = "checkbox"; label.append(ackBox, el("span", ackText || "I understand that I am purchasing a digital logo associated with a GAC callsign group."));
      ackBox.onchange = ready; wrap.append(label);
    }
    const ack = ackText || "I understand that I am purchasing a digital logo associated with a GAC callsign group.";
    b.onclick = () => free ? claim(r, b, [...chosen].sort((a, x) => a - x), null) : pay(r, b, [...chosen].sort((a, x) => a - x), ack);
    wrap.append(b); ready(); row.append(wrap);
  }

  // ---------- Free pick pop-up ----------
  let renderedFree = "";
  const SEEN_KEY = "gacFreePickPromptSeen";
  const seenIds = () => { try { return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) || "[]")); } catch { return new Set(); } };
  const markSeen = (ids) => { try { const s = seenIds(); ids.forEach((i) => s.add(i)); sessionStorage.setItem(SEEN_KEY, JSON.stringify([...s])); } catch {} };
  const dialog = el("dialog", null, "fp-popup"); dialog.setAttribute("aria-labelledby", "freePickTitle");
  const dTitle = el("h2", "You have a free pick"); dTitle.id = "freePickTitle";
  const dText = el("p", ""), dGo = el("button", "Go to My orders to claim"), dLater = el("button", "Later", "secondary");
  dGo.type = dLater.type = "button"; dialog.append(dTitle, dText, dGo, dLater); document.body.append(dialog);
  let promptIds = [];
  const closePrompt = () => { markSeen(promptIds); if (dialog.open) dialog.close(); };
  dLater.onclick = closePrompt;
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); closePrompt(); });
  dGo.onclick = () => { closePrompt(); openOrders?.(); setTimeout(() => card.scrollIntoView({ behavior: "smooth", block: "start" }), 60); };
  function maybePrompt(freeOpen) {
    if (dialog.open || isOnOrders()) return;
    const seen = seenIds(), fresh = freeOpen.filter((r) => !seen.has(r.id));
    if (!fresh.length) return;
    promptIds = fresh.map((r) => r.id);
    const total = fresh.reduce((n, r) => n + Number(r.pick_count || 0), 0), groups = [...new Set(fresh.map((r) => r.collection))].join(", ");
    dTitle.textContent = fresh.length === 1 ? "You have a free pick" : "You have " + fresh.length + " free picks";
    dText.textContent = "GAC gave you " + total + " number" + (total === 1 ? "" : "s") + " to choose in " + groups + " at no charge. Open My orders, pick your numbers, and tap Claim numbers.";
    try { dialog.showModal(); } catch { dialog.setAttribute("open", ""); }
  }
  // Light check used by the portal's update poll: re-render only when the set of open free picks changes.
  async function checkFreePicks() {
    const rows = await read(client.rpc("gac_my_payment_requests"));
    const freeOpen = rows.filter((r) => r.status === "open" && Number(r.amount_cents) === 0);
    if (freeOpen.map((r) => r.id).sort().join(",") !== renderedFree) return loadMember();
    onFreePicks?.(freeOpen); maybePrompt(freeOpen);
  }

  async function loadMember() {
    const rows = await read(client.rpc("gac_my_payment_requests"));
    const open = rows.filter((r) => r.status === "open");
    // A free pick disappears once it's claimed or cancelled; paid requests keep a short history.
    const recent = rows.filter((r) => r.status !== "open" && Number(r.amount_cents) !== 0).slice(0, 5);
    const freeOpen = open.filter((r) => Number(r.amount_cents) === 0);
    renderedFree = freeOpen.map((r) => r.id).sort().join(",");
    onFreePicks?.(freeOpen); maybePrompt(freeOpen);
    list.replaceChildren(); card.hidden = !open.length && !recent.length;
    const shown = [...open, ...recent], allFree = shown.length && shown.every((r) => Number(r.amount_cents) === 0), anyFree = shown.some((r) => Number(r.amount_cents) === 0);
    cardTitle.textContent = allFree ? "Free picks" : anyFree ? "Requests from GAC" : "Payment requests";
    for (const r of [...open, ...recent]) {
      const row = el("div", null, "pr-row"), main = el("div", null, "pr-main");
      main.append(el("strong", r.description));
      if (r.collection) main.append(el("span", r.collection + (r.numbers?.length && r.number_mode === "owner" ? " · " + numList(r.numbers) : r.numbers?.length && r.status !== "open" ? " · " + numList(r.numbers) : "")));
      const isFree = Number(r.amount_cents) === 0;
      main.append(el("span", r.status === "paid" && r.paid_at ? (isFree ? "Claimed " : "Paid ") + new Date(r.paid_at).toLocaleDateString() : "Requested " + new Date(r.created_at).toLocaleDateString()));
      const badge = el("span", r.status === "review" ? "GAC is reviewing this payment" : isFree ? (r.status === "open" ? "Free pick · choose your numbers" : FREE_STATUS[r.status] || r.status) : STATUS[r.status] || r.status, "pr-badge"); badge.dataset.s = r.status; main.append(badge);
      row.append(main, el("span", isFree ? "Free" : money(r.amount_cents), "pr-amount"));
      if (r.status === "open") payControls(r, row);
      list.append(row);
    }
    if (open.length && open.every((r) => Number(r.amount_cents) === 0)) note.textContent = "Free picks are assigned as soon as you claim them.";
    else if (open.length) note.textContent = "You'll pay on Authorize.net's secure page. After paying, it can take a minute to show as paid.";
    else note.textContent = "";
    return open.length;
  }

  return {
    async sync(isOwner, memberList = []) {
      owner = isOwner; members = memberList;
      if (owner) { renderMembers(); renderGroups(); await loadOwner().catch(() => {}); }
      return loadMember().catch(() => 0);
    },
    refresh: () => Promise.all([owner ? loadOwner() : null, loadMember()]),
    checkFreePicks: () => checkFreePicks(),
    clear() { renderedFree = ""; if (dialog.open) dialog.close(); onFreePicks?.([]); owner = false; members = []; picked.clear(); list.replaceChildren(); card.hidden = true; $("prOpen").replaceChildren(); $("prDone").replaceChildren(); $("prStatus").textContent = ""; },
  };
}

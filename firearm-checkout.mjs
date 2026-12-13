import { callCheckout, isProduction, money, SUPABASE_URL } from "./firearm-config.mjs";
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
let item = null, ffl = { checked: false, found: false, accepted: false, phoneOnFile: true, key: "" };
$("testBanner").hidden = isProduction;

function block(message) { $("app").hidden = true; const b = $("blocked"); b.textContent = message; b.hidden = false; }
let quote = null;
const fflPayload = () => ({ number: $("fflNumber").value, name: $("fflName").value, street: $("fflStreet").value, city: $("fflCity").value, state: $("fflState").value, zip: $("fflZip").value, phone: $("fflPhone").value, email: $("fflEmail").value });
// Tax is worked out by the server from the delivery address (out of state = none, Georgia = address rate).
let quoteSeq = 0;
async function refreshQuote() {
  const seq = ++quoteSeq; quote = null; $("taxNote") && ($("taxNote").textContent = "");
  const m = method(); if (!m) return renderSummary();
  if (m === "destination_ffl" && !$("fflNumber").value.trim()) return renderSummary();
  try {
    const q = await callCheckout({ action: "quote", firearm_id: item.id, transfer_method: m, ffl: m === "destination_ffl" ? fflPayload() : {} });
    if (seq !== quoteSeq) return; quote = q; $("msg").textContent = "";
  } catch (e) { if (seq !== quoteSeq) return; $("msg").textContent = e.message; }
  renderSummary();
}
const method = () => document.querySelector('input[name="method"]:checked')?.value || "";

function totals() {
  const ship = method() === "destination_ffl" ? item.shipping_cents : 0;
  return quote ? { ship: quote.shipping_cents, tax: quote.tax_cents, total: quote.total_cents, known: true } : { ship, tax: 0, total: item.price_cents + ship, known: false };
}
function renderSummary() {
  const s = $("summary"), t = totals(); s.replaceChildren(el("h2", "Your order"));
  if (item.photo_path) { const i = el("img"); i.className = "photo"; i.alt = item.name; i.src = SUPABASE_URL + "/storage/v1/object/public/gac-product-images/" + item.photo_path.split("/").map(encodeURIComponent).join("/"); s.append(i); }
  s.append(el("strong", item.name), el("p", [item.type, item.caliber, item.condition].filter(Boolean).join(" · "), "meta"));
  const line = (label, value, cls) => { const d = el("div", undefined, "line" + (cls ? " " + cls : "")); d.append(el("span", label), el("span", value)); s.append(d); };
  line("Firearm", money(item.price_cents));
  if (method() === "destination_ffl") line("Shipping to your dealer", money(t.ship));
  line("Sales tax" + (quote ? " (" + quote.jurisdiction + ")" : ""), t.known ? money(t.tax) : (method() ? "Calculated from the delivery address" : "Choose how you will receive it"));
  line(t.known ? "Total (held on your card)" : "Total so far (tax added once calculated)", money(t.total), "total");
  const edit = el("a", "← Back to shop"); edit.href = "shop.html"; s.append(edit);
}

async function init() {
  const id = new URLSearchParams(location.search).get("item");
  if (!/^[a-f\d-]{36}$/i.test(id || "")) return block("Choose a firearm from the Firearms page to check out.");
  try {
    const open = await callCheckout({ action: "availability" });
    if (!open.enabled) return block("Online firearm checkout is not open yet. Please contact GAC.");
    item = await callCheckout({ action: "item", id });
  } catch (e) { return block(e.status === 404 ? "This firearm is no longer available." : "Checkout is unavailable right now. Please try again shortly."); }
  if (item.busy) return block("This firearm has a pending sale. Please check back soon.");
  if (item.item_class === "pickup_only") { $("mFfl").disabled = true; $("mPickup").checked = true; }
  if (item.item_class === "ffl_only") { $("mPickup").disabled = true; $("mFfl").checked = true; }
  syncMethod(); renderSummary(); $("app").hidden = false;
}
function syncMethod() { $("fflBox").hidden = method() !== "destination_ffl"; renderSummary(); refreshQuote(); }
document.querySelectorAll('input[name="method"]').forEach((r) => r.addEventListener("change", syncMethod));
["fflStreet", "fflCity", "fflState", "fflZip"].forEach((id) => $(id).addEventListener("change", refreshQuote));

async function lookup() {
  const number = $("fflNumber").value.trim(), out = $("fflResult");
  ffl = { checked: false, found: false, accepted: false, phoneOnFile: true, key: number }; $("fflManual").hidden = true; $("fflPhoneBox").hidden = true;
  if (!number) { out.textContent = "Enter your dealer's FFL number."; out.className = "bad"; return; }
  out.textContent = "Looking up…"; out.className = "meta";
  try {
    const r = await callCheckout({ action: "lookup_ffl", number });
    ffl.checked = true;
    if (!r.found) { out.textContent = "Not found in the ATF list."; out.className = "warn"; $("fflManual").hidden = false; $("fflPhoneBox").hidden = false; ffl.found = false; ffl.accepted = true; refreshQuote(); return; }
    ffl.found = true; ffl.accepted = r.accepted; ffl.phoneOnFile = r.phone_on_file; ffl.state = String(r.state || "").toUpperCase();
    if (!r.accepted) { out.textContent = "✕ " + r.name + " (" + r.city + ", " + r.state + ") holds a license type we cannot ship to here."; out.className = "bad"; return; }
    out.textContent = "✓ Verified: " + r.name + " · " + r.city + ", " + r.state; out.className = "ok";
    $("fflPhoneBox").hidden = r.phone_on_file; refreshQuote();
  } catch (e) { out.textContent = e.message; out.className = "bad"; }
}
$("fflCheck").onclick = lookup;
$("fflNumber").addEventListener("input", () => { ffl.checked = false; });

$("form").addEventListener("submit", async (event) => {
  event.preventDefault(); const msg = $("msg"), btn = $("submit"); msg.textContent = "";
  const need = (cond, text) => { if (!cond) { msg.textContent = text; } return cond; };
  if (!need($("name").value.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($("email").value.trim()) && $("phone").value.trim(), "Enter your name, a valid email and your phone number.")) return;
  if (!need(/^[A-Za-z]{2}$/.test($("residence").value.trim()), "Enter your two-letter state.")) return;
  if (!need(method(), "Choose how you will receive the firearm.")) return;
  const isFfl = method() === "destination_ffl";
  if (isFfl) {
    if (!ffl.checked || ffl.key !== $("fflNumber").value.trim()) await lookup();
    if (!need(ffl.checked, "Look up your dealer's FFL number first.")) return;
    if (!need(ffl.accepted, "That dealer's license type cannot receive shipments here.")) return;
    if (!ffl.found && !need($("fflName").value.trim() && $("fflCity").value.trim() && /^[A-Za-z]{2}$/.test($("fflState").value.trim()), "Enter the dealer's name, city and state.")) return;
    if (!ffl.found && !need($("fflStreet").value.trim() && /^\d{5}/.test($("fflZip").value.trim()), "Enter the dealer's street address and ZIP.")) return;
    if (!need(!( !ffl.found || !ffl.phoneOnFile ) || $("fflPhone").value.trim(), "Enter the dealer's phone number.")) return;
  }
  if (!need($("eligible").checked && $("ack").checked, "Please check both confirmations.")) return;
  // States this gun can't ship to (also enforced by the server).
  const blocked = Array.isArray(item.restricted_states) ? item.restricted_states : [];
  const home = $("residence").value.trim().toUpperCase(), dealerState = isFfl ? (ffl.found ? ffl.state : $("fflState").value.trim().toUpperCase()) : "";
  if (!need(!blocked.includes(home), "Sorry, this firearm can't be sold to residents of " + home + ".")) return;
  if (!need(!dealerState || !blocked.includes(dealerState), "Sorry, this firearm can't be shipped to a dealer in " + dealerState + ".")) return;
  btn.disabled = true; btn.textContent = "Opening secure card entry…";
  const bytes = crypto.getRandomValues(new Uint8Array(32)), access = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  // Retrying (e.g. after a declined card): release this browser's previous unfinished attempt for this firearm first.
  const openKey = "gac-firearm-open-" + item.id;
  try {
    const prev = localStorage.getItem(openKey), prevAccess = prev && localStorage.getItem("gac-firearm-order-" + prev);
    if (prev && prevAccess) await callCheckout({ action: "cancel", invoice: prev, access: prevAccess }).catch(() => {});
  } catch { /* storage unavailable */ }
  try {
    const r = await callCheckout({ action: "start", firearm_id: item.id, access, eligible: true, acknowledged: true,
      buyer: { name: $("name").value, email: $("email").value, phone: $("phone").value }, residence_state: $("residence").value.trim().toUpperCase(),
      transfer_method: method(),
      ffl: isFfl ? fflPayload() : {} });
    try { localStorage.setItem("gac-firearm-order-" + r.invoice, access); localStorage.setItem(openKey, r.invoice); } catch { /* status page will ask for the order link */ }
    const f = document.createElement("form"); f.method = "POST"; f.action = r.url;
    const t = document.createElement("input"); t.type = "hidden"; t.name = "token"; t.value = r.token; f.append(t); document.body.append(f); f.submit();
  } catch (e) { msg.textContent = e.message; btn.disabled = false; btn.textContent = "Continue to secure card entry"; }
});
init();

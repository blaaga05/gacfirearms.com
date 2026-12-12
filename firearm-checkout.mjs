import { callCheckout, isProduction, money, SUPABASE_URL } from "./firearm-config.mjs";
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
let item = null, ffl = { checked: false, found: false, accepted: false, phoneOnFile: true, key: "" };
$("testBanner").hidden = isProduction;

function block(message) { $("app").hidden = true; const b = $("blocked"); b.textContent = message; b.hidden = false; }
const selectedRate = () => item.tax_rates[Number($("taxDest").value)] || null;
const method = () => document.querySelector('input[name="method"]:checked')?.value || "";

function totals() {
  const rate = selectedRate(), ship = method() === "destination_ffl" ? item.shipping_cents : 0;
  const tax = rate ? Math.round((item.price_cents + (rate.taxShipping ? ship : 0)) * rate.rateBps / 10000) : 0;
  return { ship, tax, total: item.price_cents + ship + tax };
}
function renderSummary() {
  const s = $("summary"), t = totals(); s.replaceChildren(el("h2", "Your order"));
  if (item.photo_path) { const i = el("img"); i.className = "photo"; i.alt = item.name; i.src = SUPABASE_URL + "/storage/v1/object/public/gac-product-images/" + item.photo_path.split("/").map(encodeURIComponent).join("/"); s.append(i); }
  s.append(el("strong", item.name), el("p", [item.type, item.caliber, item.condition].filter(Boolean).join(" · "), "meta"));
  const line = (label, value, cls) => { const d = el("div", undefined, "line" + (cls ? " " + cls : "")); d.append(el("span", label), el("span", value)); s.append(d); };
  line("Firearm", money(item.price_cents));
  if (method() === "destination_ffl") line("Shipping to your dealer", money(t.ship));
  line("Sales tax", method() ? money(t.tax) : "Choose how you will receive it");
  line("Total (held on your card)", method() ? money(t.total) : money(item.price_cents), "total");
  const edit = el("a", "← Back to firearms"); edit.href = "firearms.html"; s.append(edit);
}

async function init() {
  const id = new URLSearchParams(location.search).get("item");
  if (!/^[a-f\d-]{36}$/i.test(id || "")) return block("Choose a firearm from the Firearms page to check out.");
  try {
    const open = await callCheckout({ action: "availability" });
    if (!open.enabled) return block("Online firearm checkout is not open yet. Use “Request order review” on the Firearms page.");
    item = await callCheckout({ action: "item", id });
  } catch (e) { return block(e.status === 404 ? "This firearm is no longer available." : "Checkout is unavailable right now. Please try again shortly."); }
  if (item.item_class === "sot_nfa") return block("This item needs a manual review. Please use “Request order review” on the Firearms page.");
  if (item.busy) return block("Another buyer is checking out with this firearm right now. Please check back soon.");
  for (const [i, r] of item.tax_rates.entries()) { const o = el("option", r.state + " · " + r.jurisdiction); o.value = String(i); $("taxDest").append(o); }
  if (item.item_class === "pickup_only") { $("mFfl").disabled = true; $("mPickup").checked = true; }
  if (item.item_class === "ffl_only") { $("mPickup").disabled = true; $("mFfl").checked = true; }
  syncMethod(); renderSummary(); $("app").hidden = false;
}
function syncMethod() { $("fflBox").hidden = method() !== "destination_ffl"; renderSummary(); }
document.querySelectorAll('input[name="method"]').forEach((r) => r.addEventListener("change", syncMethod));
$("taxDest").addEventListener("change", renderSummary);

async function lookup() {
  const number = $("fflNumber").value.trim(), out = $("fflResult");
  ffl = { checked: false, found: false, accepted: false, phoneOnFile: true, key: number }; $("fflManual").hidden = true; $("fflPhoneBox").hidden = true;
  if (!number) { out.textContent = "Enter your dealer's FFL number."; out.className = "bad"; return; }
  out.textContent = "Looking up…"; out.className = "meta";
  try {
    const r = await callCheckout({ action: "lookup_ffl", number });
    ffl.checked = true;
    if (!r.found) { out.textContent = "Not found in the ATF list."; out.className = "warn"; $("fflManual").hidden = false; $("fflPhoneBox").hidden = false; ffl.found = false; ffl.accepted = true; return; }
    ffl.found = true; ffl.accepted = r.accepted; ffl.phoneOnFile = r.phone_on_file;
    if (!r.accepted) { out.textContent = "✕ " + r.name + " (" + r.city + ", " + r.state + ") holds a license type we cannot ship to here."; out.className = "bad"; return; }
    out.textContent = "✓ Verified: " + r.name + " · " + r.city + ", " + r.state; out.className = "ok";
    $("fflPhoneBox").hidden = r.phone_on_file;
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
    if (!need(!( !ffl.found || !ffl.phoneOnFile ) || $("fflPhone").value.trim(), "Enter the dealer's phone number.")) return;
  }
  if (!need($("eligible").checked && $("ack").checked, "Please check both confirmations.")) return;
  const rate = selectedRate(); btn.disabled = true; btn.textContent = "Opening secure card entry…";
  const bytes = crypto.getRandomValues(new Uint8Array(32)), access = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  try {
    const r = await callCheckout({ action: "start", firearm_id: item.id, access, eligible: true, acknowledged: true,
      buyer: { name: $("name").value, email: $("email").value, phone: $("phone").value }, residence_state: $("residence").value.trim().toUpperCase(),
      tax_state: rate.state, tax_jurisdiction: rate.jurisdiction, transfer_method: method(),
      ffl: isFfl ? { number: $("fflNumber").value, name: $("fflName").value, city: $("fflCity").value, state: $("fflState").value, phone: $("fflPhone").value, email: $("fflEmail").value } : {} });
    try { localStorage.setItem("gac-firearm-order-" + r.invoice, access); } catch { /* status page will ask for the order link */ }
    const f = document.createElement("form"); f.method = "POST"; f.action = r.url;
    const t = document.createElement("input"); t.type = "hidden"; t.name = "token"; t.value = r.token; f.append(t); document.body.append(f); f.submit();
  } catch (e) { msg.textContent = e.message; btn.disabled = false; btn.textContent = "Continue to secure card entry"; }
});
init();

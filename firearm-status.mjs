import { callCheckout, isProduction, money } from "./firearm-config.mjs";
const $ = (id) => document.getElementById(id);
$("testBanner").hidden = isProduction;
const invoice = new URLSearchParams(location.search).get("invoice") || "";
let access = ""; try { access = localStorage.getItem("gac-firearm-order-" + invoice) || ""; } catch { /* ignore */ }
const say = (title, text, cls) => { $("title").textContent = title; const b = $("body"); b.replaceChildren(); const p = document.createElement("p"); p.textContent = text; if (cls) p.className = cls; b.append(p); };
function show(o) {
  $("order").textContent = "Order number " + (o.reference || o.invoice) + " · " + o.firearm + " · " + money(o.total_cents);
  $("next").hidden = !["authorized_pending_review", "capture_processing"].includes(o.status);
  const ffl = o.transfer_method === "destination_ffl" ? " Ships to: " + o.ffl_name + ", " + o.ffl_city + ", " + o.ffl_state + "." : " Local pickup at Gassett Arms.";
  const map = {
    pending_authorization: ["Waiting for your card hold…", "If you just entered your card, this page updates in a moment. Please do not pay twice."],
    authorized_pending_review: ["Your card is on hold", "Thank you. Your card is held, not charged. GAC will review your order." + ffl],
    capture_processing: ["Finishing your order…", "GAC approved your order and is completing the payment." + ffl],
    captured: ["Order approved", "Your payment is complete." + ffl + " GAC will contact you with shipping details."],
    void_processing: ["Releasing your card hold…", "GAC could not approve this order. Your card hold is being released."],
    cancelled: ["Order not completed", "This order was not completed and you were not charged. Any card hold is released; your bank may take a few days to show it."],
    authorization_failed: ["We could not confirm your card hold", "Your order was not placed. If your bank shows a hold, it will drop off on its own. Contact GAC with your order number if you need help."],
    expired: ["This checkout expired", "No payment was completed. Go back to the Firearms page to start again."],
  };
  const [t, text] = map[o.status] || ["Order status", "Status: " + o.status];
  say(t, text, ["authorization_failed", "cancelled", "expired"].includes(o.status) ? "warn" : "ok");
}
async function poll(n = 0) {
  if (!/^GAF[A-Z0-9]{17}$/.test(invoice) || !/^[a-f\d]{64}$/.test(access)) return say("We can't open this order here", "Open the page from the same browser you used to check out, or contact GAC with your order number.", "warn");
  try {
    const o = await callCheckout({ action: "status", invoice, access }); show(o);
    if (["pending_authorization", "capture_processing", "void_processing"].includes(o.status) && n < 45) setTimeout(() => poll(n + 1), 4000);
  } catch (e) { say("We could not load your order", e.message, "bad"); }
}
poll();

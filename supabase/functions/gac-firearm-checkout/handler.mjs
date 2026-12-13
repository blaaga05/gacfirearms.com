// Firearm checkout: card is HELD (authOnly) at checkout and CAPTURED only after the owner approves.
// Separate from the logo/merchandise checkout. Invoice numbers start with GAF.
import { authorize, backend, cents, gatewayConfig } from "../_shared/authorizenet.mjs";
import { georgiaSalesTaxRate } from "../_shared/georgia-sales-tax.mjs";
import { resolveGeorgiaAddressTax } from "../_shared/georgia-address-tax.mjs";

const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const SECRET = /^[a-f\d]{64}$/;
const INVOICE = /^GAF[A-Z0-9]{17}$/;
const STATE = /^[A-Z]{2}$/;
const clean = (v, max) => String(v ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max);

export async function sha256(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...bytes].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// The hold must be reported by Authorize.net or the page can never learn about it.
export async function firearmWebhookReady(env, fetcher = fetch) {
  const { login, key, webhooks } = gatewayConfig(env);
  if (!login || !key) return false;
  const r = await fetcher(webhooks, {
    headers: { Authorization: "Basic " + btoa(login + ":" + key), Accept: "application/json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error("Webhook configuration could not be checked");
  const rows = await r.json();
  const expected = env("SUPABASE_URL") + "/functions/v1/gac-authorizenet-webhook";
  return Array.isArray(rows) && rows.some((x) => x.url === expected && x.status === "active" &&
    x.eventTypes?.includes("net.authorize.payment.authorization.created"));
}

// Hosted card page settings (same look as the logo checkout, but a hold: "Place hold").
export function firearmHostedSettings(invoice, origin) {
  const setting = (settingName, value) => ({ settingName, settingValue: JSON.stringify(value) });
  return { setting: [
    setting("hostedPaymentReturnOptions", { showReceipt: false, url: origin + "/firearm-status.html?invoice=" + invoice, urlText: "Return to Gassett Arms", cancelUrl: origin + "/shop.html", cancelUrlText: "Back to the shop" }),
    setting("hostedPaymentButtonOptions", { text: "Place hold" }), setting("hostedPaymentStyleOptions", { bgColor: "#355540" }),
    setting("hostedPaymentPaymentOptions", { cardCodeRequired: true, showCreditCard: true, showBankAccount: false }),
    setting("hostedPaymentSecurityOptions", { captcha: true }), setting("hostedPaymentShippingAddressOptions", { show: false, required: false }),
    setting("hostedPaymentBillingAddressOptions", { show: true, required: true }),
    setting("hostedPaymentCustomerOptions", { showEmail: true, requiredEmail: true, addPaymentProfile: false }),
    setting("hostedPaymentOrderOptions", { show: true, merchantName: "Gassett Arms Company" }),
  ] };
}

// Called by the Authorize.net webhook for invoices starting with GAF.
// Records a hold; releases any hold that does not belong to an open order so no card is held by mistake.
export async function observeFirearmTransaction(env, t, fetcher = fetch) {
  const invoice = String(t?.order?.invoiceNumber || "");
  if (!INVOICE.test(invoice)) return { outcome: "ignored" };
  const type = String(t.transactionType || "");
  // Capture / void notifications are caused by our own actions, which already update the order.
  if (type !== "authOnlyTransaction") return { outcome: "ignored" };
  const db = backend(env, fetcher);
  const result = await db("gac_observe_firearm_authorization", {
    p_invoice: invoice, p_transaction: String(t.transId), p_amount_cents: cents(t.authAmount),
    p_transaction_type: type, p_response_code: String(t.responseCode ?? ""), p_transaction_status: String(t.transactionStatus || ""),
  });
  if (result?.void && t.transactionStatus === "authorizedPendingCapture") {
    await authorize(env, "createTransactionRequest", { transactionRequest: { transactionType: "voidTransaction", refTransId: String(t.transId) } }, fetcher);
    return { outcome: "released" };
  }
  return { outcome: result?.outcome === "authorized" ? "authorized" : "review" };
}


// Sales tax is decided here, never by the buyer: out of state = none; Georgia = the rate for the delivery address.
// Local pickup is taxed at the shop's own county (Houston). Delivery to a dealer uses that dealer's premises address.
const SHOP_COUNTY = "Houston";
class TaxError extends Error {}
export async function resolveFirearmTax({ method, fflNumber, manual }, db, fetcher = fetch) {
  if (method === "local_pickup") {
    try {
      const t = georgiaSalesTaxRate({ country: "US", state: "GA", county: SHOP_COUNTY, district: "county" });
      return { state: "GA", jurisdiction: "GA · " + SHOP_COUNTY + " County", rate_bps: t.rateBps };
    } catch (e) { throw new TaxError(e?.message || "Georgia sales tax could not be calculated."); }
  }
  const hit = await db("gac_ffl_lookup", { p_number: fflNumber });
  const a = hit ? { street: hit.premise_street, city: hit.premise_city, state: hit.premise_state, zip: hit.premise_zip } : manual;
  const state = String(a?.state || "").trim().toUpperCase();
  if (!STATE.test(state)) throw new TaxError("Enter the dealer's state.");
  if (state !== "GA") return { state, jurisdiction: state + " (no sales tax)", rate_bps: 0 };
  const street = clean(a.street, 120), city = clean(a.city, 100), zip = clean(a.zip, 10);
  if (!street || !city || !/^\d{5}/.test(zip)) throw new TaxError("Enter the dealer's street address, city and ZIP so we can work out Georgia sales tax.");
  try {
    const t = await resolveGeorgiaAddressTax({ address1: street, city, state: "GA", postal_code: zip }, fetcher);
    return { state: "GA", jurisdiction: "GA · " + t.county + " County" + (t.district && t.district !== "county" ? " · " + t.district : ""), rate_bps: t.rate_bps };
  } catch (e) { throw new TaxError(e?.message || "The dealer's address could not be verified for tax."); }
}

export function createFirearmCheckoutHandler({ env, fetcher = fetch, logger = console }) {
  return async (req) => {
    const origin = env("GAC_SITE_ORIGIN") || "https://gacfirearms.com";
    const headers = {
      "Content-Type": "application/json", "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "apikey, content-type, authorization, x-client-info",
      "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin",
    };
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (req.headers.get("origin") && req.headers.get("origin") !== origin) return reply({ error: "Origin not allowed" }, 403);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return reply({ error: "POST required" }, 405);

    let stage = "read";
    try {
      const text = await req.text();
      if (text.length > 8000) return reply({ error: "Request too large" }, 413);
      let b;
      try { b = JSON.parse(text); } catch { return reply({ error: "Invalid request" }, 400); }
      const gateway = gatewayConfig(env);
      const db = backend(env, fetcher);

      const liveBlocked = gateway.mode === "production" && env("GAC_LIVE_FIREARM_CHECKOUT_ENABLED") !== "true";
      if (b.action === "availability") {
        stage = "availability";
        return reply({ enabled: !liveBlocked && await db("gac_firearm_checkout_enabled", {}) === true, environment: gateway.mode });
      }
      // Live safety switch: nothing opens in production until this is deliberately set.
      if (liveBlocked) {
        return reply({ error: "Online firearm checkout is not open yet." }, 409);
      }

      if (b.action === "lookup_ffl") {
        stage = "lookup";
        const hit = await db("gac_ffl_lookup", { p_number: clean(b.number, 40) });
        const accepted = await db("gac_ffl_type_accepted", { p_number: clean(b.number, 40) });
        if (!hit) return reply({ found: false });
        return reply({ found: true, accepted: accepted === true, name: hit.business_name || hit.license_name,
          city: hit.premise_city, state: hit.premise_state, phone_on_file: !!hit.phone });
      }

      if (b.action === "item") {
        stage = "item";
        if (!UUID.test(b.id || "")) return reply({ error: "Invalid item" }, 400);
        const item = await db("gac_firearm_checkout_item", { p_id: b.id });
        return item ? reply(item) : reply({ error: "This firearm is no longer available." }, 404);
      }

      if (b.action === "status" || b.action === "cancel") {
        if (!INVOICE.test(b.invoice || "") || !SECRET.test(b.access || "")) return reply({ error: "Invalid order access" }, 400);
        const args = { p_invoice: b.invoice, p_access_hash: await sha256(b.access) };
        if (b.action === "cancel") { stage = "cancel"; return reply(await db("gac_cancel_firearm_checkout", args)); }
        stage = "status";
        const order = await db("gac_firearm_order_status", args);
        return order ? reply(order) : reply({ error: "Order not found" }, 404);
      }

      if (b.action === "quote") {
        stage = "quote";
        if (!UUID.test(b.firearm_id || "") || !["local_pickup", "destination_ffl"].includes(b.transfer_method)) return reply({ error: "Invalid request" }, 400);
        const item = await db("gac_firearm_checkout_item", { p_id: b.firearm_id });
        if (!item) return reply({ error: "This firearm is no longer available." }, 404);
        const f = b.ffl || {};
        try {
          const t = await resolveFirearmTax({ method: b.transfer_method, fflNumber: clean(f.number, 40), manual: { street: f.street, city: f.city, state: f.state, zip: f.zip } }, db, fetcher);
          const ship = b.transfer_method === "destination_ffl" ? item.shipping_cents : 0;
          const taxShip = t.state === "GA" && !!(item.tax_rates || []).find((r) => r.state === "GA" && r.taxShipping);
          const tax = Math.round((item.price_cents + (taxShip ? ship : 0)) * t.rate_bps / 10000);
          return reply({ jurisdiction: t.jurisdiction, rate_bps: t.rate_bps, tax_cents: tax, shipping_cents: ship, total_cents: item.price_cents + ship + tax });
        } catch (e) { if (e instanceof TaxError) return reply({ error: e.message }, 422); throw e; }
      }

      if (b.action === "resolve") return await resolve(b);
      if (b.action !== "start") return reply({ error: "Unknown request" }, 400);

      // ---- start: create the order and open the secure card-hold page ----
      stage = "validate";
      const buyer = { name: clean(b.buyer?.name, 160), email: clean(b.buyer?.email, 254).toLowerCase(), phone: clean(b.buyer?.phone, 40) };
      const ffl = b.ffl || {};
      const method = b.transfer_method;
      if (!UUID.test(b.firearm_id || "") || !SECRET.test(b.access || "") || !buyer.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyer.email) || !buyer.phone ||
        !STATE.test(String(b.residence_state || "")) ||
        !["local_pickup", "destination_ffl"].includes(method) || b.eligible !== true || b.acknowledged !== true) {
        return reply({ error: "Please complete every required field and confirmation." }, 400);
      }
      stage = "gates";
      if (await db("gac_firearm_checkout_enabled", {}) !== true) return reply({ error: "Online firearm checkout is not open yet." }, 409);
      if (await db("gac_firearm_checkout_rate_ok", { p_email: buyer.email }) !== true) return reply({ error: "Too many attempts. Please try again later." }, 429);
      if (!await firearmWebhookReady(env, fetcher)) return reply({ error: "Payment notifications are not active yet. Checkout is paused." }, 409);

      stage = "tax";
      let taxInfo;
      try {
        taxInfo = await resolveFirearmTax({ method, fflNumber: clean(ffl.number, 40), manual: { street: ffl.street, city: ffl.city, state: ffl.state, zip: ffl.zip } }, db, fetcher);
      } catch (e) { if (e instanceof TaxError) return reply({ error: e.message }, 422); throw e; }
      const taxItem = await db("gac_firearm_checkout_item", { p_id: b.firearm_id });
      const taxShip = taxInfo.state === "GA" && !!(taxItem?.tax_rates || []).find((r) => r.state === "GA" && r.taxShipping);

      stage = "create-order";
      const accessHash = await sha256(b.access);
      let order;
      try {
        order = await db("gac_begin_firearm_checkout_v3", {
          p_firearm_id: b.firearm_id, p_buyer_name: buyer.name, p_buyer_email: buyer.email, p_buyer_phone: buyer.phone,
          p_residence_state: b.residence_state, p_tax_state: taxInfo.state, p_tax_jurisdiction: taxInfo.jurisdiction,
          p_transfer_method: method, p_ffl_number: clean(ffl.number, 40), p_ffl_name: clean(ffl.name, 160), p_ffl_city: clean(ffl.city, 100),
          p_ffl_state: clean(ffl.state, 2).toUpperCase(), p_ffl_phone: clean(ffl.phone, 40), p_ffl_email: clean(ffl.email, 254),
          p_eligible: true, p_acknowledged: true, p_access_hash: accessHash, p_buyer_user_id: null, p_tax_rate_bps: taxInfo.rate_bps, p_tax_ship: taxShip,
        });
      } catch (e) {
        // The database rejects with plain messages (sold, another buyer, license type, ...).
        return reply({ error: "This order could not be started. The item may be unavailable or the dealer details need checking." }, 409);
      }

      stage = "payment-page";
      const info = await db("gac_firearm_order_for_payment", { p_invoice: order.invoice, p_access_hash: accessHash });
      try {
        const money = (c) => (c / 100).toFixed(2);
        const transactionRequest = {
          transactionType: "authOnlyTransaction", amount: money(info.total_cents),
          order: { invoiceNumber: info.invoice, description: "Firearm order (card hold)" },
          lineItems: { lineItem: [{ itemId: "FIREARM1", name: String(info.name || "Firearm").slice(0, 31), quantity: "1", unitPrice: money(info.price_cents) }] },
        };
        // Authorize.net requires these fields in this exact order: order, lineItems, tax, shipping.
        if (info.tax_cents > 0) transactionRequest.tax = { amount: money(info.tax_cents), name: "Sales tax", description: String(info.tax_jurisdiction || "Sales tax").slice(0, 255) };
        if (info.shipping_cents > 0) transactionRequest.shipping = { amount: money(info.shipping_cents), name: "Shipping to dealer", description: "Shipping and insurance" };
        const data = await authorize(env, "getHostedPaymentPageRequest", {
          refId: info.invoice.slice(0, 20), transactionRequest, hostedPaymentSettings: firearmHostedSettings(info.invoice, gateway.origin),
        }, fetcher);
        if (typeof data.token !== "string" || data.token.length < 10) throw new Error("No payment token");
        return reply({ invoice: order.invoice, amount_cents: order.amount_cents, token: data.token, url: gateway.payment, environment: gateway.mode,
          ffl: { found: order.ffl_found, name: order.ffl_name, city: order.ffl_city, state: order.ffl_state } });
      } catch (e) {
        // Free the firearm right away if the payment page could not be created.
        try { await db("gac_cancel_firearm_checkout", { p_invoice: order.invoice, p_access_hash: accessHash }); } catch { /* expires on its own */ }
        throw e;
      }

      // ---- owner approve / deny ----
      async function resolve(body) {
        stage = "owner-auth";
        const auth = req.headers.get("authorization") || "";
        if (!/^Bearer \S+$/.test(auth)) return reply({ error: "Sign in required" }, 401);
        const anon = env("SUPABASE_ANON_KEY") || JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
        const base = { apikey: anon, Authorization: auth };
        const u = await fetcher(env("SUPABASE_URL") + "/auth/v1/user", { headers: base, signal: AbortSignal.timeout(10000) });
        if (!u.ok) return reply({ error: "Sign in again" }, 401);
        const user = await u.json();
        const o = await fetcher(env("SUPABASE_URL") + "/rest/v1/rpc/gac_is_owner", { method: "POST", headers: { ...base, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(10000) });
        if (!o.ok || await o.json() !== true || !UUID.test(user?.id || "")) return reply({ error: "Owner access required" }, 403);
        if (!UUID.test(body.order || "") || !["approve", "deny"].includes(body.decision)) return reply({ error: "Invalid decision" }, 400);

        stage = "claim";
        let claimed;
        try { claimed = await db("gac_claim_firearm_resolution", { p_order: body.order, p_action: body.decision, p_owner: user.id }); }
        catch (e) { return reply({ error: "This order cannot be resolved right now (is the dealer verified and the hold still valid?)." }, 409); }

        stage = "gateway";
        let ok = false, note = "";
        try {
          const request = body.decision === "approve"
            ? { transactionType: "priorAuthCaptureTransaction", amount: (claimed.total_cents / 100).toFixed(2), refTransId: String(claimed.transaction_id) }
            : { transactionType: "voidTransaction", refTransId: String(claimed.transaction_id) };
          const data = await authorize(env, "createTransactionRequest", { transactionRequest: request }, fetcher);
          ok = data.transactionResponse?.responseCode === "1";
          note = ok ? (body.decision === "approve" ? "Captured by owner" : "Hold released by owner") : "Gateway declined the " + body.decision;
        } catch (e) {
          note = "Gateway error" + (e?.code ? " " + e.code : "");
        }
        stage = "finish";
        await db("gac_finish_firearm_resolution", { p_order: body.order, p_action: body.decision, p_success: ok, p_note: note });
        return reply({ ok, decision: body.decision, message: ok ? (body.decision === "approve" ? "Payment captured." : "Card hold released.") : "The card network did not complete that. The order is back in review; check Authorize.net before retrying." }, ok ? 200 : 409);
      }
    } catch (error) {
      const code = typeof error?.code === "string" && /^E\d{5}$/.test(error.code) ? error.code : null;
      try { logger?.error?.("GAC firearm checkout failed", { stage, errorName: String(error?.name || "Error").slice(0, 40), gatewayCode: code, gatewayText: typeof error?.detail === "string" ? error.detail.slice(0, 300) : null }); } catch { /* ignore */ }
      return reply({ error: "Checkout could not complete. If you may have been charged, do not try again; contact GAC." }, 409);
    }
  };
}

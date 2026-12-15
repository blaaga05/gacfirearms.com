// Member payment requests: the owner asks a member to pay a custom amount.
// The member pays on Authorize.net's hosted page. Invoice numbers start with GAP.
// Only the signed Authorize.net webhook (observePaymentRequest) marks a request paid.
import { authorize, backend, cents, gatewayConfig, liveWebhookReady } from "../_shared/authorizenet.mjs";
import { hostedSettings } from "../gac-hosted-checkout/handler.mjs";

const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
export const INVOICE = /^GAP[A-F0-9]{17}$/;

export function paymentRequestSettings(origin) {
  const s = hostedSettings(null, origin);
  for (const setting of s.setting) {
    if (setting.settingName === "hostedPaymentReturnOptions") setting.settingValue = JSON.stringify({ showReceipt: true, url: origin + "/account.html", urlText: "Return to GAC", cancelUrl: origin + "/account.html", cancelUrlText: "Return to GAC" });
    if (setting.settingName === "hostedPaymentCustomerOptions") setting.settingValue = JSON.stringify({ showEmail: true, requiredEmail: true, addPaymentProfile: false });
  }
  return s;
}

// Called by the Authorize.net webhook for invoices starting with GAP.
export async function observePaymentRequest(env, t, fetcher = fetch) {
  const invoice = String(t?.order?.invoiceNumber || "");
  if (!INVOICE.test(invoice)) return { outcome: "ignored" };
  const result = await backend(env, fetcher)("gac_observe_payment_request", {
    p_invoice: invoice, p_transaction: String(t.transId), p_amount_cents: cents(t.settleAmount ?? t.authAmount),
    p_transaction_type: String(t.transactionType || ""), p_response_code: String(t.responseCode ?? ""),
  });
  return { outcome: ["credited", "review"].includes(result?.outcome) ? result.outcome : "ignored" };
}

export function createPaymentRequestHandler({ env, fetcher = fetch, logger = console }) {
  return async (req) => {
    const origin = env("GAC_SITE_ORIGIN") || "https://gacfirearms.com";
    const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "apikey, content-type, authorization, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (req.headers.get("origin") && req.headers.get("origin") !== origin) return reply({ error: "Origin not allowed" }, 403);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return reply({ error: "POST required" }, 405);
    const auth = req.headers.get("authorization") || "";
    if (!/^Bearer \S+$/.test(auth)) return reply({ error: "Sign in required" }, 401);
    let stage = "read";
    try {
      const text = await req.text();
      if (text.length > 2000) return reply({ error: "Request too large" }, 413);
      let body; try { body = JSON.parse(text); } catch { return reply({ error: "Invalid request" }, 400); }
      if (body.action !== "pay" || !UUID.test(body.id || "")) return reply({ error: "Invalid request" }, 400);
      const numbers = body.numbers == null ? null : body.numbers;
      if (numbers !== null && (!Array.isArray(numbers) || numbers.length > 50 || numbers.some((n) => !Number.isInteger(n) || n < 1 || n > 100000))) return reply({ error: "Choose valid numbers" }, 400);
      const acknowledgment = typeof body.acknowledgment === "string" ? body.acknowledgment.slice(0, 5000) : null;
      stage = "member-auth";
      const key = env("SUPABASE_ANON_KEY") || JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
      const u = await fetcher(env("SUPABASE_URL") + "/auth/v1/user", { headers: { apikey: key, Authorization: auth }, signal: AbortSignal.timeout(10000) });
      if (!u.ok) return reply({ error: "Sign in again" }, 401);
      const user = await u.json();
      if (!UUID.test(user?.id || "")) return reply({ error: "Sign in again" }, 401);
      const gateway = gatewayConfig(env), db = backend(env, fetcher);
      stage = "webhook-check";
      if (!await liveWebhookReady(env, fetcher)) return reply({ error: "Payments are temporarily unavailable. Please try again later." }, 409);
      stage = "load-request";
      let session;
      try { session = await db("gac_payment_request_session", { p_id: body.id, p_member: user.id, p_numbers: numbers, p_acknowledgment: acknowledgment }); }
      catch { return reply({ error: "That didn't go through. One of the numbers may have just been taken, or the request is no longer open. Refresh and try again." }, 409); }
      let token = session.token, expires_at = session.expires_at;
      if (!token) {
        stage = "authorize-hosted-page";
        const data = await authorize(env, "getHostedPaymentPageRequest", {
          refId: session.invoice,
          transactionRequest: { transactionType: "authCaptureTransaction", amount: (session.amount_cents / 100).toFixed(2), order: { invoiceNumber: session.invoice, description: (String(session.description) + (Array.isArray(session.numbers) && session.numbers.length ? " · #" + session.numbers.join(", #") : "")).slice(0, 255) } },
          hostedPaymentSettings: paymentRequestSettings(gateway.origin),
        }, fetcher);
        token = data.token;
        if (typeof token !== "string" || token.length < 10) throw new Error("No payment token");
        stage = "save-token";
        const saved = await db("gac_payment_request_session", { p_id: body.id, p_member: user.id, p_token: token });
        expires_at = saved.expires_at;
      }
      return reply({ token, url: gateway.payment, expires_at, amount_cents: session.amount_cents, environment: gateway.mode });
    } catch (error) {
      try { logger?.error?.("GAC payment request failed", { stage, gatewayCode: /^E\d{5}$/.test(error?.code || "") ? error.code : null }); } catch {}
      return reply({ error: "The payment page could not open. Try again shortly. If you already paid, do not pay again; contact GAC." }, 502);
    }
  };
}

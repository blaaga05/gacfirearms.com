// Owner refund tool: refunds selected numbers of a card-paid logo order through Authorize.net.
// - Not settled yet + whole order: void the charge (no money moves; numbers release when the void is seen).
// - Not settled yet + some numbers: queued, sent automatically once the charge settles (hourly retry).
// - Settled: partial or full refund of exactly the per-number amount paid.
// Numbers are only released after the gateway result is recorded, using the existing release checks.
import { authorize, backend } from "../_shared/authorizenet.mjs";
import { observeTransaction } from "../gac-payment-recovery/handler.mjs";

const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const SETTLED = "settledSuccessfully";
const UNSETTLED = new Set(["capturedPendingSettlement", "authorizedPendingCapture"]);

async function details(env, transId, fetcher) {
  const t = (await authorize(env, "getTransactionDetailsRequest", { transId }, fetcher)).transaction;
  if (!t || String(t.transId) !== String(transId)) throw new Error("Transaction details unavailable");
  return t;
}

// Sends one request to Authorize.net (or leaves it queued). Returns { state, message }.
export async function sendRefund(env, req, fetcher = fetch) {
  const db = backend(env, fetcher);
  const original = await details(env, req.transaction_id, fetcher);
  const status = String(original.transactionStatus || "");
  if (UNSETTLED.has(status)) {
    if (!req.full_refund) {
      await db("gac_refund_request_update", { p_id: req.id, p_status: "waiting_settlement" });
      return { state: "waiting_settlement", message: "This charge hasn't settled yet, so Authorize.net only allows cancelling all of it. The partial refund is queued and will be sent automatically after it settles (usually by tomorrow)." };
    }
    const v = await authorize(env, "createTransactionRequest", { transactionRequest: { transactionType: "voidTransaction", refTransId: String(req.transaction_id) } }, fetcher);
    if (String(v.transactionResponse?.responseCode) !== "1") throw Object.assign(new Error("Void declined"), { gateway: v.transactionResponse?.errors?.[0]?.errorText });
    await db("gac_refund_request_update", { p_id: req.id, p_status: "sent", p_method: "void", p_refund_transaction: String(req.transaction_id) }).catch(() => {});
    if (!await finishRelease(env, { id: req.id, method: "void", transaction_id: req.transaction_id }, fetcher)) return { state: "sent", message: "The charge was cancelled (voided), so no money left the member's card. Their numbers will open up within the hour." };
    return { state: "released", message: "The charge was cancelled (voided) before it settled, so no money left the member's card. Their numbers are open again." };
  }
  if (status !== SETTLED) throw Object.assign(new Error("Not refundable"), { gateway: "Authorize.net shows this charge as " + status + "." });
  const last4 = String(original.payment?.creditCard?.cardNumber || "").replace(/\D/g, "").slice(-4);
  if (last4.length !== 4) throw Object.assign(new Error("No card"), { gateway: "This payment wasn't made by card." });
  const r = await authorize(env, "createTransactionRequest", { transactionRequest: {
    transactionType: "refundTransaction", amount: (req.amount_cents / 100).toFixed(2),
    payment: { creditCard: { cardNumber: last4, expirationDate: "XXXX" } }, refTransId: String(req.transaction_id),
    order: { invoiceNumber: String(original.order?.invoiceNumber || "").slice(0, 20), description: "GAC refund · numbers " + req.numbers.join(", ") },
  } }, fetcher);
  const refundId = String(r.transactionResponse?.transId || "");
  if (String(r.transactionResponse?.responseCode) !== "1" || !/^\d+$/.test(refundId) || refundId === "0") throw Object.assign(new Error("Refund declined"), { gateway: r.transactionResponse?.errors?.[0]?.errorText });
  await db("gac_refund_request_update", { p_id: req.id, p_status: "sent", p_method: "refund", p_refund_transaction: refundId }).catch(() => {});
  if (!await finishRelease(env, { id: req.id, method: "refund", refund_transaction_id: refundId }, fetcher)) return { state: "sent", message: "Refunded $" + (req.amount_cents / 100).toFixed(2) + " to the member's card. The numbers will open up within the hour, once Authorize.net reports the refund." };
  return { state: "released", message: "Refunded $" + (req.amount_cents / 100).toFixed(2) + " to the member's card. The numbers are open again." };
}

// After money moved: record the gateway result, then release the numbers. Never throws; false = retry later.
export async function finishRelease(env, row, fetcher = fetch) {
  try {
    await observeTransaction(env, await details(env, row.method === "void" ? row.transaction_id : row.refund_transaction_id, fetcher), fetcher);
    await backend(env, fetcher)("gac_refund_request_release", { p_id: row.id });
    return true;
  } catch { return false; }
}

export function createOwnerRefundHandler({ env, fetcher = fetch, logger = console }) {
  return async (req) => {
    const origin = env("GAC_SITE_ORIGIN") || "https://gacfirearms.com";
    const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "apikey, content-type, authorization, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
    const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers });
    if (req.headers.get("origin") && req.headers.get("origin") !== origin) return reply({ error: "Origin not allowed" }, 403);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (req.method !== "POST") return reply({ error: "POST required" }, 405);
    const db = backend(env, fetcher);
    let body;
    try { const text = await req.text(); if (text.length > 2000) return reply({ error: "Request too large" }, 413); body = JSON.parse(text || "{}"); } catch { return reply({ error: "Invalid request" }, 400); }

    // Scheduled retry of queued refunds.
    if (body.action === "process_queue") {
      const token = req.headers.get("x-gac-recovery-token") || "";
      try { if (!/^[a-f0-9]{64}$/.test(token) || await db("gac_verify_recovery_token", { p_token: token }) !== true) return reply({ error: "Authentication required" }, 401); } catch { return reply({ error: "Authentication required" }, 401); }
      let done = 0, waiting = 0, failed = 0;
      for (const r of await db("gac_refund_requests_waiting", {})) {
        try {
          if (r.status === "sent") { (await finishRelease(env, r, fetcher)) ? done++ : failed++; continue; }
          const out = await sendRefund(env, r, fetcher); out.state === "waiting_settlement" ? waiting++ : done++;
        } catch (e) { failed++; try { logger?.error?.("GAC queued refund failed", { id: r.id }); } catch {} }
      }
      return reply({ done, waiting, failed });
    }

    const auth = req.headers.get("authorization") || "";
    if (!/^Bearer \S+$/.test(auth)) return reply({ error: "Sign in required" }, 401);
    if (body.action !== "refund" || !UUID.test(body.order || "") || !Array.isArray(body.numbers) || !body.numbers.length || body.numbers.length > 200 || body.numbers.some((n) => !Number.isInteger(n) || n < 1)) return reply({ error: "Choose the numbers to refund" }, 400);
    let stage = "owner-auth", request = null;
    try {
      const key = env("SUPABASE_ANON_KEY") || JSON.parse(env("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
      const h = { apikey: key, Authorization: auth, "Content-Type": "application/json" };
      const u = await fetcher(env("SUPABASE_URL") + "/auth/v1/user", { headers: h, signal: AbortSignal.timeout(10000) });
      if (!u.ok) return reply({ error: "Sign in again" }, 401);
      const user = await u.json();
      const o = await fetcher(env("SUPABASE_URL") + "/rest/v1/rpc/gac_is_owner", { method: "POST", headers: h, body: "{}", signal: AbortSignal.timeout(10000) });
      if (!o.ok || await o.json() !== true || !UUID.test(user?.id || "")) return reply({ error: "Owner access required" }, 403);
      stage = "begin";
      try { request = await db("gac_refund_request_begin", { p_order: body.order, p_numbers: body.numbers, p_actor: user.id }); }
      catch (e) { return reply({ error: "This refund can't start. Refresh the order and check the group is still open and no other refund is in progress." }, 409); }
      stage = "gateway";
      const out = await sendRefund(env, { ...request, numbers: [...body.numbers].sort((a, b) => a - b) }, fetcher);
      return reply({ ok: true, ...out, amount_cents: request.amount_cents });
    } catch (error) {
      // Reaching here means Authorize.net did not accept a void/refund (money only moves on a "1" response,
      // after which sendRefund no longer throws), so the request is marked failed and can be tried again.
      if (request?.id) { try { await db("gac_refund_request_update", { p_id: request.id, p_status: "failed", p_error: String(error?.gateway || error?.message || "Refund failed") }); } catch {} }
      try { logger?.error?.("GAC owner refund failed", { stage, code: error?.code || null }); } catch {}
      return reply({ error: error?.gateway ? "Authorize.net didn't accept the refund: " + error.gateway : "The refund couldn't finish. Check Recent transactions before trying again so the member isn't refunded twice." }, 502);
    }
  };
}

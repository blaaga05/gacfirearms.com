import assert from "node:assert/strict";
import { createFirearmCheckoutHandler, observeFirearmTransaction } from "../supabase/functions/gac-firearm-checkout/handler.mjs";
import { processNotification } from "../supabase/functions/_shared/authorizenet.mjs";

const URL_ = "https://egrsgfukkramgbibqsbx.supabase.co";
const envMap = { AUTHORIZENET_ENVIRONMENT: "sandbox", AUTHORIZENET_SANDBOX_PROJECT_URL: URL_, SUPABASE_URL: URL_, GAC_SITE_ORIGIN: "https://test.example.dev",
  AUTHORIZENET_SANDBOX_API_LOGIN_ID: "x", AUTHORIZENET_SANDBOX_TRANSACTION_KEY: "y", SUPABASE_SERVICE_ROLE_KEY: "svc", SUPABASE_ANON_KEY: "anon" };
const env = (k) => envMap[k];
const access = "a".repeat(64);
function mock(state = {}) {
  const calls = [];
  const f = async (u, opts = {}) => {
    const url = String(u);
    const body = opts.body ? JSON.parse(opts.body) : null;
    const j = (o, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => o, text: async () => JSON.stringify(o) });
    calls.push({ url, body });
    if (url.includes("/rest/v1/rpc/")) {
      const name = url.split("/rpc/")[1];
      const fn = state.rpc?.[name];
      if (fn === "throw") return j({}, false);
      return j(fn ? fn(body) : null);
    }
    if (url.includes("geocoding.geo.census.gov")) return j({ result: { addressMatches: [{ matchedAddress: "1 MAIN ST", coordinates: { x: -83.6, y: 32.8 }, geographies: { States: [{ STUSAB: "GA", NAME: "Georgia" }], Counties: [{ BASENAME: "Bibb", NAME: "Bibb County" }], "Incorporated Places": [{ BASENAME: "Macon" }] } }] } });
    if (url.includes("/auth/v1/user")) return j({ id: "11111111-1111-4111-8111-111111111111" });
    if (url.includes("/rest/v1/webhooks")) return j([{ url: URL_ + "/functions/v1/gac-authorizenet-webhook", status: "active", eventTypes: ["net.authorize.payment.authorization.created"] }]);
    if (url.includes("apitest.authorize.net/xml")) {
      const name = Object.keys(body)[0];
      return j(state.gateway?.[name] ? state.gateway[name](body[name]) : { messages: { resultCode: "Ok" }, token: "TOKEN1234567890" });
    }
    throw new Error("unexpected " + url);
  };
  return { f, calls };
}
const req = (b, headers = {}) => new Request("https://x/f", { method: "POST", body: JSON.stringify(b), headers: { origin: "https://test.example.dev", ...headers } });
const start = { action: "start", firearm_id: "22222222-2222-4222-8222-222222222222", access, buyer: { name: "Bob", email: "b@x.com", phone: "555" },
  residence_state: "GA", transfer_method: "destination_ffl", ffl: { number: "1-58-153-07-9K-24723" }, eligible: true, acknowledged: true };
const okRpc = { gac_firearm_checkout_enabled: () => true, gac_firearm_checkout_rate_ok: () => true,
  gac_ffl_lookup: () => ({ premise_street: "1 Main St", premise_city: "Macon", premise_state: "GA", premise_zip: "31201" }),
  gac_firearm_checkout_item: () => ({ tax_rates: [], shipping_cents: 2500, price_cents: 50000 }),
  gac_begin_firearm_checkout_v3: (a) => (globalThis.__v3 = a,  ({ invoice: "GAF" + "A".repeat(17), amount_cents: 56000, ffl_found: true, ffl_name: "D", ffl_city: "C", ffl_state: "GA" })),
  gac_firearm_order_for_payment: () => ({ invoice: "GAF" + "A".repeat(17), name: "Acme One 9mm", price_cents: 50000, shipping_cents: 2500, tax_cents: 3500, total_cents: 56000, email: "b@x.com", tax_jurisdiction: "Macon" }) };

// 1. start opens an authOnly hosted page
{ const m = mock({ rpc: okRpc }); const r = await createFirearmCheckoutHandler({ env, fetcher: m.f })(req(start)); const b = await r.json();
  assert.equal(r.status, 200, JSON.stringify(b)); assert.equal(b.token, "TOKEN1234567890");
  const g = m.calls.find((c) => c.body?.getHostedPaymentPageRequest).body.getHostedPaymentPageRequest;
  assert.equal(g.transactionRequest.transactionType, "authOnlyTransaction"); assert.equal(g.transactionRequest.amount, "560.00");
  assert.ok(g.hostedPaymentSettings.setting.find((s) => s.settingName === "hostedPaymentReturnOptions").settingValue.includes("firearm-status.html"));
  console.log("ok start authOnly"); }
// 1b. tax is computed by the server: GA from the address, out of state none, pickup at the shop county
{ const m = mock({ rpc: okRpc }); await createFirearmCheckoutHandler({ env, fetcher: m.f })(req(start));
  assert.equal(globalThis.__v3.p_tax_state, "GA"); assert.equal(globalThis.__v3.p_tax_rate_bps, 800); assert.match(globalThis.__v3.p_tax_jurisdiction, /Bibb/);
  const out = mock({ rpc: { ...okRpc, gac_ffl_lookup: () => ({ premise_state: "TN", premise_street: "1 A St", premise_city: "X", premise_zip: "37000" }) } });
  await createFirearmCheckoutHandler({ env, fetcher: out.f })(req(start)); assert.equal(globalThis.__v3.p_tax_rate_bps, 0); assert.equal(globalThis.__v3.p_tax_state, "TN");
  const pick = mock({ rpc: okRpc }); await createFirearmCheckoutHandler({ env, fetcher: pick.f })(req({ ...start, transfer_method: "local_pickup", ffl: {} }));
  assert.equal(globalThis.__v3.p_tax_rate_bps, 800); assert.match(globalThis.__v3.p_tax_jurisdiction, /Houston/);
  const none = mock({ rpc: { ...okRpc, gac_ffl_lookup: () => null } }); const r2 = await createFirearmCheckoutHandler({ env, fetcher: none.f })(req({ ...start, ffl: { number: "x", state: "GA" } }));
  assert.equal(r2.status, 422);
  const q = mock({ rpc: okRpc }); const qb = await (await createFirearmCheckoutHandler({ env, fetcher: q.f })(req({ action: "quote", firearm_id: start.firearm_id, transfer_method: "destination_ffl", ffl: { number: "x" } }))).json();
  assert.equal(qb.tax_cents, 4000); assert.equal(qb.total_cents, 56500);
  console.log("ok server-side tax"); }
// 2. payment page failure cancels the order
{ const m = mock({ rpc: { ...okRpc, gac_cancel_firearm_checkout: () => ({ cancelled: true }) }, gateway: { getHostedPaymentPageRequest: () => ({ messages: { resultCode: "Error", message: [{ code: "E00001" }] } }) } });
  const r = await createFirearmCheckoutHandler({ env, fetcher: m.f, logger: null })(req(start)); assert.equal(r.status, 409);
  assert.ok(m.calls.some((c) => c.url.includes("gac_cancel_firearm_checkout"))); console.log("ok cancel on gateway failure"); }
// 3. validation, closed checkout, wrong origin, production guard
{ const m = mock({ rpc: okRpc }); const h = createFirearmCheckoutHandler({ env, fetcher: m.f });
  assert.equal((await h(req({ ...start, eligible: false }))).status, 400);
  assert.equal((await h(req({ ...start, access: "short" }))).status, 400);
  assert.equal((await h(new Request("https://x/f", { method: "POST", body: "{}", headers: { origin: "https://evil.com" } }))).status, 403);
  const closed = mock({ rpc: { ...okRpc, gac_firearm_checkout_enabled: () => false } });
  assert.equal((await createFirearmCheckoutHandler({ env, fetcher: closed.f })(req(start))).status, 409);
  const limited = mock({ rpc: { ...okRpc, gac_firearm_checkout_rate_ok: () => false } });
  assert.equal((await createFirearmCheckoutHandler({ env, fetcher: limited.f })(req(start))).status, 429);
  console.log("ok validation/closed/limit"); }
// 4. owner approve captures; non-owner refused
{ const claimed = { total_cents: 56000, transaction_id: "999" };
  const m = mock({ rpc: { gac_is_owner: () => true, gac_claim_firearm_resolution: () => claimed, gac_finish_firearm_resolution: () => ({ success: true }) },
    gateway: { createTransactionRequest: () => ({ messages: { resultCode: "Ok" }, transactionResponse: { responseCode: "1" } }) } });
  const r = await createFirearmCheckoutHandler({ env, fetcher: m.f })(req({ action: "resolve", order: "33333333-3333-4333-8333-333333333333", decision: "approve" }, { authorization: "Bearer t" }));
  const body = await r.json(); assert.equal(r.status, 200, JSON.stringify(body));
  const cap = m.calls.find((c) => c.body?.createTransactionRequest).body.createTransactionRequest.transactionRequest;
  assert.equal(cap.transactionType, "priorAuthCaptureTransaction"); assert.equal(cap.amount, "560.00"); assert.equal(cap.refTransId, "999");
  const no = mock({ rpc: { gac_is_owner: () => false } });
  assert.equal((await createFirearmCheckoutHandler({ env, fetcher: no.f })(req({ action: "resolve", order: "33333333-3333-4333-8333-333333333333", decision: "approve" }, { authorization: "Bearer t" }))).status, 403);
  assert.equal((await createFirearmCheckoutHandler({ env, fetcher: no.f })(req({ action: "resolve", order: "33333333-3333-4333-8333-333333333333", decision: "approve" }))).status, 401);
  // deny voids
  const dm = mock({ rpc: { gac_is_owner: () => true, gac_claim_firearm_resolution: () => claimed, gac_finish_firearm_resolution: () => ({}) },
    gateway: { createTransactionRequest: () => ({ messages: { resultCode: "Ok" }, transactionResponse: { responseCode: "1" } }) } });
  await createFirearmCheckoutHandler({ env, fetcher: dm.f })(req({ action: "resolve", order: "33333333-3333-4333-8333-333333333333", decision: "deny" }, { authorization: "Bearer t" }));
  assert.equal(dm.calls.find((c) => c.body?.createTransactionRequest).body.createTransactionRequest.transactionRequest.transactionType, "voidTransaction");
  // gateway decline -> order returned to review, success=false
  const fm = mock({ rpc: { gac_is_owner: () => true, gac_claim_firearm_resolution: () => claimed, gac_finish_firearm_resolution: () => ({}) },
    gateway: { createTransactionRequest: () => ({ messages: { resultCode: "Error", message: [{ code: "E00027" }] } }) } });
  const fr = await createFirearmCheckoutHandler({ env, fetcher: fm.f })(req({ action: "resolve", order: "33333333-3333-4333-8333-333333333333", decision: "approve" }, { authorization: "Bearer t" }));
  assert.equal(fr.status, 409); assert.equal(fm.calls.find((c) => c.url.includes("gac_finish_firearm_resolution")).body.p_success, false);
  console.log("ok owner approve/deny/non-owner/decline"); }
// 5. webhook: hold recorded; stray hold released; own capture ignored; captured re-delivery not voided
const tx = (o) => ({ transId: "777", transactionType: "authOnlyTransaction", responseCode: "1", transactionStatus: "authorizedPendingCapture", authAmount: "560.00", order: { invoiceNumber: "GAF" + "A".repeat(17) }, ...o });
{ const m = mock({ rpc: { gac_observe_firearm_authorization: () => ({ outcome: "authorized", void: false }) } });
  assert.equal((await observeFirearmTransaction(env, tx(), m.f)).outcome, "authorized");
  const s = mock({ rpc: { gac_observe_firearm_authorization: () => ({ outcome: "late", void: true }) } });
  assert.equal((await observeFirearmTransaction(env, tx(), s.f)).outcome, "released");
  assert.equal(s.calls.find((c) => c.body?.createTransactionRequest).body.createTransactionRequest.transactionRequest.transactionType, "voidTransaction");
  const cap = mock({}); assert.equal((await observeFirearmTransaction(env, tx({ transactionType: "priorAuthCaptureTransaction" }), cap.f)).outcome, "ignored");
  assert.equal(cap.calls.length, 0);
  const merch = mock({}); assert.equal((await observeFirearmTransaction(env, tx({ order: { invoiceNumber: "GAMabc" } }), merch.f)).outcome, "ignored");
  console.log("ok webhook observe"); }
// 6. shared processNotification routes GAF without touching the logo/merch path
{ const m = mock({ rpc: { gac_observe_firearm_authorization: () => ({ outcome: "authorized", void: false }), gac_finish_authorizenet_notification: () => null },
    gateway: { getTransactionDetailsRequest: () => ({ messages: { resultCode: "Ok" }, transaction: tx() }) } });
  const out = await processNotification(env, { notificationId: "44444444-4444-4444-8444-444444444444", payload: { id: "777" } }, m.f);
  assert.equal(out, "credited"); console.log("ok processNotification routes GAF"); }
console.log("ALL PASS");
// 7. availability + item
{ const m = mock({ rpc: { gac_firearm_checkout_enabled: () => true, gac_firearm_checkout_item: () => ({ name: "X", item_class: "standard" }) } });
  const h = createFirearmCheckoutHandler({ env, fetcher: m.f });
  assert.equal((await (await h(req({ action: "availability" }))).json()).enabled, true);
  assert.equal((await (await h(req({ action: "item", id: "22222222-2222-4222-8222-222222222222" }))).json()).name, "X");
  assert.equal((await h(req({ action: "item", id: "bad" }))).status, 400);
  const prodEnv = (k) => ({ ...envMap, AUTHORIZENET_ENVIRONMENT: "production", GAC_SITE_ORIGIN: undefined })[k];
  const pm = mock({ rpc: { gac_firearm_checkout_enabled: () => true } });
  const ph = createFirearmCheckoutHandler({ env: (k) => (k === "GAC_SITE_ORIGIN" ? "https://gacfirearms.com" : prodEnv(k)), fetcher: pm.f });
  const pr = new Request("https://x/f", { method: "POST", body: JSON.stringify({ action: "availability" }), headers: { origin: "https://gacfirearms.com" } });
  assert.equal((await (await ph(pr)).json()).enabled, false);
  const ps = new Request("https://x/f", { method: "POST", body: JSON.stringify(start), headers: { origin: "https://gacfirearms.com" } });
  assert.equal((await ph(ps)).status, 409);
  console.log("ok availability/item/prod lock"); }
console.log("ALL PASS 2");

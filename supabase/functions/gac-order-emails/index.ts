import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { orderEmail } from "./order-emails.mjs";

// Sends queued customer order emails (store merchandise and firearms only, never digital logos).
// Called each minute by pg_cron only when something is due. The database decides who receives each email:
// in test mode every email goes to the owner's test address, never to a customer.
const ONESIGNAL_APP_ID = "ea15f827-d569-4965-91b9-dec69c6de251";
const FROM = "sales@mail.gacfirearms.com"; // OneSignal sending domain (verified)
const REPLY_TO = "sales@gacfirearms.com"; // customer replies land in the regular sales inbox

Deno.serve(async (req: Request) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return reply({ error: "Not configured" }, 503);
  const rpc = async (name: string, body: Record<string, unknown>) => {
    const r = await fetch(supabaseUrl + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const text = await r.text();
    if (!r.ok) throw new Error(name + " failed with HTTP " + r.status);
    try { return text ? JSON.parse(text) : null; } catch { return null; }
  };
  const token = req.headers.get("x-gac-recovery-token") || "";
  if (!/^[a-f0-9]{64}$/.test(token) || await rpc("gac_verify_recovery_token", { p_token: token }) !== true) {
    return reply({ error: "Authentication required" }, 401);
  }
  const oneSignalKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
  if (!oneSignalKey) return reply({ error: "ONESIGNAL_REST_API_KEY is not set in this project" }, 503);

  const rows = await rpc("gac_claim_order_emails", { p_limit: 20 });
  let sent = 0, failed = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    try {
      const mail = orderEmail(row.kind, row.order_data);
      const n = await fetch("https://api.onesignal.com/notifications", {
        method: "POST",
        headers: { Authorization: "Key " + oneSignalKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          app_id: ONESIGNAL_APP_ID,
          target_channel: "email",
          email_to: [row.recipient],
          email_subject: (row.is_test ? "[TEST] " : "") + mail.subject,
          email_body: mail.html,
          email_from_name: "Gassett Arms Company",
          email_from_address: FROM,
          email_reply_to_address: REPLY_TO,
          include_unsubscribed: true,
          disable_email_click_tracking: true,
          idempotency_key: row.queue_id, // a retry can never send the same email twice
        }),
        signal: AbortSignal.timeout(20000),
      });
      const result = await n.json().catch(() => null);
      if (!n.ok || !result?.id) {
        throw new Error("OneSignal HTTP " + n.status + ": " + JSON.stringify(result?.errors ?? "no message id").replace(/[^\s"@]+@[^\s"@]+/g, "[email]").slice(0, 300));
      }
      await rpc("gac_finish_order_email", { p_queue_id: row.queue_id, p_success: true, p_error: null });
      sent++;
    } catch (error) {
      try {
        await rpc("gac_finish_order_email", { p_queue_id: row.queue_id, p_success: false, p_error: error instanceof Error ? error.message : "Email failed" });
      } catch { /* lease expires and the next run retries */ }
      failed++;
    }
  }
  return reply({ success: true, sent, failed });
});

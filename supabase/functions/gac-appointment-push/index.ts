import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Sends queued appointment push alerts (owner: new request / member cancel; member: confirmed, declined,
// moved, invite and reminders) plus owner payment-request alerts (paid / needs review). Called each minute by pg_cron only when something is due.
const SITE_ORIGIN = "https://gacfirearms.com";
const ONESIGNAL_APP_ID = "ea15f827-d569-4965-91b9-dec69c6de251";

Deno.serve(async (req: Request) => {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const oneSignalKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
  if (!supabaseUrl || !serviceKey || !oneSignalKey) return reply({ error: "Appointment alerts are not configured" }, 503);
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
  const rows = await rpc("gac_claim_appointment_pushes", { p_limit: 20 });
  let sent = 0, failed = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    const queueId = typeof row.queue_id === "string" ? row.queue_id : "";
    try {
      const ids = (Array.isArray(row.recipients) ? row.recipients : []).filter((x: unknown) =>
        typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x));
      if (!queueId || !ids.length) throw new Error("No recipients");
      const n = await fetch("https://api.onesignal.com/notifications", {
        method: "POST",
        headers: { Authorization: "Key " + oneSignalKey, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          app_id: ONESIGNAL_APP_ID,
          include_aliases: { external_id: ids },
          target_channel: "push",
          headings: { en: String(row.title).slice(0, 80) },
          contents: { en: String(row.body).slice(0, 300) },
          url: SITE_ORIGIN + (typeof row.url === "string" && /^\/[A-Za-z0-9._\-\/?#=&]*$/.test(row.url) ? row.url : "/account.html#appointments"),
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!n.ok) { await n.body?.cancel(); throw new Error("OneSignal returned HTTP " + n.status); }
      await rpc("gac_finish_appointment_push", { p_queue_id: queueId, p_success: true, p_error: null });
      sent++;
    } catch (error) {
      if (queueId) {
        try {
          await rpc("gac_finish_appointment_push", { p_queue_id: queueId, p_success: false, p_error: error instanceof Error ? error.message : "Push failed" });
        } catch { /* lease expires and the next run retries */ }
      }
      failed++;
    }
  }
  return reply({ success: true, sent, failed });
});

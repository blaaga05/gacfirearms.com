import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// Owner-only. Looks up USPS tracking and marks shipped orders Delivered.
//   { action: "test", tracking: "9400..." }  -> returns the USPS status for one number (nothing is changed)
//   { action: "sync" }                       -> checks USPS-shipped merchandise and firearm orders that are still "shipped"
// Secrets (set in the Supabase secrets screen): USPS_CLIENT_ID, USPS_CLIENT_SECRET. They are never returned or logged.
const SITE_ORIGIN = (Deno.env.get("GAC_SITE_ORIGIN") || "https://gacfirearms.com").replace(/\/+$/, "");
const USPS = "https://apis.usps.com";
const MAX_PER_RUN = 25;
// Barcode numbers can carry a 420+ZIP routing prefix (34 or 31 digits); USPS wants the last 22 digits.
const clean = (n: string) => { const d = n.replace(/\s+/g, ""); return /^420\d{31}$|^420\d{27}$/.test(d) ? d.slice(-22) : d; };

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin") || "";
  const headers = {
    "Content-Type": "application/json", "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": SITE_ORIGIN,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
  };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (requestOrigin && requestOrigin !== SITE_ORIGIN) return reply({ error: "Origin not allowed" }, 403);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);

  const authorization = req.headers.get("authorization") || "";
  if (!/^Bearer \S+$/.test(authorization)) return reply({ error: "Sign in required" }, 401);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    (() => { try { return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default; } catch { return ""; } })();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientId = Deno.env.get("USPS_CLIENT_ID"), clientSecret = Deno.env.get("USPS_CLIENT_SECRET");
  if (!supabaseUrl || !publishableKey || !serviceKey) return reply({ error: "Not configured" }, 503);
  if (!clientId || !clientSecret) return reply({ error: "USPS keys are not set in Supabase secrets yet." }, 503);

  const userHeaders = { apikey: publishableKey, Authorization: authorization };
  const svc = { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" };
  try {
    const user = await fetch(supabaseUrl + "/auth/v1/user", { headers: userHeaders, signal: AbortSignal.timeout(10000) });
    if (!user.ok) return reply({ error: "Sign in again" }, 401);
    const owner = await fetch(supabaseUrl + "/rest/v1/rpc/gac_is_owner", { method: "POST", headers: { ...userHeaders, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(10000) });
    if (!owner.ok || await owner.json() !== true) return reply({ error: "Owner access required" }, 403);

    let body: { action?: string; tracking?: string } = {};
    try { body = await req.json(); } catch { /* empty */ }

    const tokenRes = await fetch(USPS + "/oauth2/v3/token", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret }),
      signal: AbortSignal.timeout(15000),
    });
    if (!tokenRes.ok) return reply({ error: "USPS rejected the keys (HTTP " + tokenRes.status + "). Check the two secrets." }, 502);
    const token = (await tokenRes.json()).access_token;
    if (!token) return reply({ error: "USPS did not return an access token." }, 502);

    // Tracking 3.2: POST /tracking/v3r2/tracking with a JSON array of { trackingNumber } (up to 35 per request).
    const lookup = async (num: string) => {
      const r = await fetch(USPS + "/tracking/v3r2/tracking", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify([{ trackingNumber: clean(num) }]), signal: AbortSignal.timeout(15000),
      });
      let j: unknown = null; try { j = await r.json(); } catch { /* not json */ }
      const first = (Array.isArray(j) ? j[0] : j) as Record<string, unknown> | null;
      const errOf = (o: Record<string, unknown> | null) => String(((o?.error as { message?: string } | undefined)?.message) || (o as { message?: string } | null)?.message || "").slice(0, 300);
      if (!r.ok) return { ok: false, http: r.status, message: errOf(first) };
      if (first && first.statusCode && String(first.statusCode) !== "200") return { ok: false, http: Number(first.statusCode) || 404, message: errOf(first) || "USPS has no tracking record for that number yet." };
      const category = String(first?.statusCategory || ""), summary = String(first?.statusSummary || first?.status || "");
      return { ok: true, category, summary, delivered: /^delivered$/i.test(category) };
    };

    if (body.action === "test") {
      const num = clean(String(body.tracking || ""));
      if (!/^[A-Za-z0-9]{10,40}$/.test(num)) return reply({ error: "Enter a tracking number." }, 400);
      return reply({ result: await lookup(num) });
    }
    if (body.action !== "sync") return reply({ error: "Unknown action" }, 400);

    const get = async (path: string) => { const r = await fetch(supabaseUrl + "/rest/v1/" + path, { headers: svc, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error("Database read failed"); return await r.json(); };
    const patch = async (path: string, data: unknown) => { const r = await fetch(supabaseUrl + "/rest/v1/" + path, { method: "PATCH", headers: { ...svc, Prefer: "return=minimal" }, body: JSON.stringify(data), signal: AbortSignal.timeout(15000) }); if (!r.ok) throw Error("Database update failed"); };

    const merch = await get("gac_store_orders?select=id,tracking_number,shipped_at&fulfillment_status=eq.shipped&carrier=eq.USPS&tracking_number=not.is.null&limit=" + MAX_PER_RUN);
    const guns = await get("gac_firearm_checkout_orders?select=id,tracking_number,shipped_at&shipment_status=eq.shipped&carrier=eq.USPS&tracking_number=not.is.null&limit=" + MAX_PER_RUN);
    let checked = 0, delivered = 0, failed = 0; const now = new Date().toISOString();
    for (const [rows, table, patchFor] of [
      [merch, "gac_store_orders", () => ({ fulfillment_status: "delivered", delivered_at: now, updated_at: now })],
      [guns, "gac_firearm_checkout_orders", () => ({ shipment_status: "delivered", delivered_at: now })],
    ] as [{ id: string; tracking_number: string }[], string, () => unknown][]) {
      for (const row of rows) {
        const res = await lookup(row.tracking_number.replace(/\s+/g, ""));
        checked++;
        if (!res.ok) { failed++; continue; }
        if (res.delivered) { await patch(table + "?id=eq." + row.id, patchFor()); delivered++; }
      }
    }
    return reply({ checked, delivered, failed });
  } catch (e) {
    return reply({ error: e instanceof Error ? e.message : "Tracking check failed" }, 500);
  }
});

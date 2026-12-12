import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { toDirectoryRows } from "../_shared/ffl-directory.mjs";

// Owner-only: replaces the FFL directory with the ATF "Complete list of FFLs" CSV.
// The allowed site comes from GAC_SITE_ORIGIN (production: gacfirearms.com; sandbox: its own site).
const SITE_ORIGIN = (Deno.env.get("GAC_SITE_ORIGIN") || "https://gacfirearms.com").replace(/\/+$/, "");
const MAX_BYTES = 20 * 1024 * 1024;

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin") || "";
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": SITE_ORIGIN,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-list-month",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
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
  if (!supabaseUrl || !publishableKey || !serviceKey) return reply({ error: "Import is not configured yet" }, 503);

  const userHeaders = { apikey: publishableKey, Authorization: authorization };
  try {
    const user = await fetch(supabaseUrl + "/auth/v1/user", { headers: userHeaders, signal: AbortSignal.timeout(10000) });
    if (!user.ok) return reply({ error: "Sign in again" }, 401);
    const owner = await fetch(supabaseUrl + "/rest/v1/rpc/gac_is_owner", {
      method: "POST", headers: { ...userHeaders, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(10000),
    });
    if (!owner.ok || await owner.json() !== true) return reply({ error: "Owner access required" }, 403);

    const length = Number(req.headers.get("content-length") || 0);
    if (length > MAX_BYTES) return reply({ error: "File is too large." }, 413);
    const text = await req.text();
    if (text.length > MAX_BYTES) return reply({ error: "File is too large." }, 413);

    let parsed;
    try { parsed = toDirectoryRows(text); }
    catch (e) { return reply({ error: e instanceof Error ? e.message : "Could not read the file." }, 400); }
    if (parsed.rows.length < 1000) return reply({ error: "The file has too few licenses. Nothing was changed." }, 400);

    const month = /^\d{4}-\d{2}$/.test(req.headers.get("x-list-month") || "")
      ? req.headers.get("x-list-month")! : new Date().toISOString().slice(0, 7);
    const stamp = month + "@" + Date.now(); // unique per load so old rows can be pruned
    const svc = { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" };
    const rpc = async (name: string, body: unknown) => {
      const r = await fetch(supabaseUrl + "/rest/v1/rpc/" + name, { method: "POST", headers: svc, body: JSON.stringify(body), signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error("Database step failed (" + name + ")");
      return await r.json();
    };
    for (let i = 0; i < parsed.rows.length; i += 2000) {
      await rpc("gac_ffl_directory_load", { p_rows: parsed.rows.slice(i, i + 2000), p_list_month: stamp });
    }
    const result = await rpc("gac_ffl_directory_finish", { p_list_month: stamp });
    return reply({ ok: true, month, skipped: parsed.skipped, ...result });
  } catch (_e) {
    return reply({ error: "Import failed. The previous directory was kept where possible." }, 500);
  }
});

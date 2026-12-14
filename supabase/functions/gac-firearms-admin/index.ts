import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ORIGIN_DEFAULT = "https://gacfirearms.com";
const PREVIEW_ORIGIN = "https://feat-fastbound-firearm-catal.gacfirearms-com.pages.dev";
const PHOTO_PREVIEW_ORIGIN = "https://feat-firearm-listing-photos.gacfirearms-com.pages.dev";
const TABLE = "gac_firearm_inventory";
const columns = "fastbound_item_id,item_number,serial_number,manufacturer,model,caliber,firearm_type,condition,barrel_length,overall_length,manufacturer_part_number,upc,sku,fastbound_status_id,is_available,price_cents,public_description,photo_path,published,synced_at,photo_paths,specs,sale_price_cents,restricted_states";

// ---- GAC SKU assignment (writes only the SKU, and an old code into MPN, back to FastBound) ----
// Format GAC-[type][N/U]-[maker]-[YY]-[NNNN]. Keep in sync with /gac-sku.mjs used by the owner preview.
const LIVE_PROJECT_REF = "yuuagwxqhxiiybwjhome"; // SKUs are written to FastBound only from the live project
const SKU_WRITES_PER_SYNC = 5;
const GAC_SKU = /^GAC-[A-Z]{2}[NU]-[A-Z0-9]{3}-(\d{2})-(\d{4})$/;
const TYPE_RULES: [RegExp, string][] = [
  [/suppress|silenc/i, "SP"], [/short.?barrel+ed.?rifle|\bsbr\b/i, "SR"], [/short.?barrel+ed.?shotgun|\bsbs\b/i, "SS"],
  [/any.?other.?weapon|\baow\b/i, "AO"], [/machine.?gun/i, "MG"], [/destructive/i, "DD"], [/revolver/i, "RV"],
  [/receiver|frame/i, "RF"], [/shotgun/i, "SG"], [/rifle|carbine/i, "RI"], [/pistol|handgun|derringer/i, "PI"],
];
const MAKERS: [RegExp, string][] = [
  [/gassett|^gac\b/i, "GAC"], [/glock/i, "GLK"], [/sig\s*sauer|^sig\b/i, "SIG"], [/smith\s*&?\s*(and\s*)?wesson|^s\s*&\s*w/i, "SWS"],
  [/^fn\b|fn\s*(herstal|america)/i, "FNH"], [/ruger/i, "RUG"], [/springfield/i, "SPR"], [/kimber/i, "KIM"],
  [/magnum\s*research/i, "MRI"], [/heckler|^h\s*&\s*k|^hk\b/i, "HKK"], [/colt/i, "COL"], [/beretta/i, "BER"],
  [/taurus/i, "TAU"], [/^cz\b|ceska/i, "CZU"], [/daniel\s*defense/i, "DDM"], [/palmetto|^psa\b/i, "PSA"],
  [/mossberg/i, "MOS"], [/remington/i, "REM"], [/winchester/i, "WIN"], [/henry/i, "HEN"], [/savage/i, "SAV"],
  [/walther/i, "WAL"], [/canik/i, "CAN"], [/staccato/i, "STA"], [/bergara/i, "BRG"], [/tikka|sako/i, "TIK"],
  [/benelli/i, "BEN"], [/silencerco/i, "SCO"], [/dead\s*air/i, "DAA"], [/surefire/i, "SUR"], [/huxwrx/i, "HUX"],
  [/b\s*&\s*t|brugger/i, "BTA"], [/derya/i, "DER"], [/gforce|g\s*force/i, "GFA"], [/bcm|bravo\s*company/i, "BCM"],
  [/aero\s*precision/i, "AER"], [/radian/i, "RAD"], [/lwrc/i, "LWR"], [/shadow\s*systems/i, "SHS"], [/zev/i, "ZEV"],
];
const typeCode = (t: unknown) => { for (const [re, c] of TYPE_RULES) if (re.test(String(t || ""))) return c; return "OT"; };
const conditionCode = (c: unknown) => /^\s*new\s*$/i.test(String(c || "")) ? "N" : "U";
const makerCode = (m: unknown) => {
  const name = String(m || "").trim();
  for (const [re, c] of MAKERS) if (re.test(name)) return c;
  return (name.toUpperCase().replace(/[^A-Z0-9]/g, "") + "XXX").slice(0, 3);
};
// Every field FastBound's Edit Item call accepts (it replaces the whole item, so all of them are sent back unchanged).
const EDIT_FIELDS = ["externalId", "itemNumber", "doNotDispose", "manufacturer", "importer", "countryOfManufacture", "serial", "model",
  "caliber", "type", "barrelLength", "totalLength", "condition", "cost", "price", "mpn", "upc", "sku", "location", "locationVerifiedUtc",
  "acquire_Date", "acquisitionType", "acquire_PurchaseOrderNumber", "acquire_InvoiceNumber", "acquire_ShipmentTrackingNumber",
  "dispose_Date", "dispositionType", "dispose_PurchaseOrderNumber", "dispose_InvoiceNumber", "dispose_ShipmentTrackingNumber",
  "ttsn", "otsn", "submissionDate", "theftLoss_DiscoveredDate", "theftLoss_Type", "theftLoss_ATFIssuedIncidentNumber",
  "theftLoss_PoliceIncidentNumber", "destroyed_Date", "destroyed_Description", "destroyed_Witness1", "destroyed_Witness2",
  "lightspeedSystemID", "lightspeedSerialID", "lightspeedSaleID"];
// Fields allowed to differ after the edit; every other field FastBound returns must be identical before vs after.
const IGNORE_AFTER_EDIT = new Set(["sku", "mpn", "updateUtc", "quickCodeUrl", "attachments", "notes", "multipleSaleReports"]);
const norm = (v: unknown) => v === undefined || v === null || v === "" ? null : typeof v === "object" ? JSON.stringify(v) : String(v);

Deno.serve(async (req: Request) => {
  const requestOrigin = req.headers.get("origin") || "";
  const configuredOrigin = Deno.env.get("GAC_SITE_ORIGIN") || ORIGIN_DEFAULT;
  const allowedOrigins = new Set([ORIGIN_DEFAULT, configuredOrigin, PREVIEW_ORIGIN, PHOTO_PREVIEW_ORIGIN]);
  const origin = requestOrigin || configuredOrigin;
  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });

  if (requestOrigin && !allowedOrigins.has(requestOrigin)) {
    return reply({ error: "Origin not allowed" }, 403);
  }
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);

  const authorization = req.headers.get("authorization") || "";
  if (!/^Bearer \S+$/.test(authorization)) return reply({ error: "Sign in required" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY") ||
    (() => { try { return JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default; } catch { return ""; } })();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !publishableKey || !serviceKey) return reply({ error: "GAC database access is not configured" }, 503);

  const authHeaders = { apikey: publishableKey, Authorization: authorization };
  try {
    const user = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: authHeaders,
      signal: AbortSignal.timeout(10000),
    });
    if (!user.ok) return reply({ error: "Sign in again" }, 401);
    const ownerEmail = String((await user.json().catch(() => ({})))?.email || "");
    const ownerResponse = await fetch(supabaseUrl + "/rest/v1/rpc/gac_is_owner", {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(10000),
    });
    if (!ownerResponse.ok || await ownerResponse.json() !== true) return reply({ error: "Owner access required" }, 403);

    const body = await req.json().catch(() => null);
    if (!body || typeof body.action !== "string") return reply({ error: "Invalid request" }, 400);
    const dbHeaders = { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" };
    const db = async (path: string, init: RequestInit = {}) => {
      const r = await fetch(supabaseUrl + "/rest/v1/" + path, {
        ...init,
        headers: { ...dbHeaders, ...(init.headers as Record<string, string> || {}) },
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) {
        await r.body?.cancel();
        throw new Error("Database request failed (" + r.status + ")");
      }
      // "return=minimal" writes come back with an empty body (201/200), so only parse when there is content.
      const text = await r.text();
      return text ? JSON.parse(text) : null;
    };

    if (body.action === "sync") {
      const account = Deno.env.get("FASTBOUND_ACCOUNT_NUMBER")?.trim();
      const apiKey = Deno.env.get("FASTBOUND_API_KEY")?.trim();
      if (!account || !apiKey || !/^\d{1,20}$/.test(account)) return reply({ error: "FastBound credentials are not configured correctly" }, 503);
      const auth = "Basic " + btoa(account + ":" + apiKey);
      const fetched: Record<string, unknown>[] = [];
      const pageSize = 100;
      let records = Infinity;
      for (let skip = 0; skip < records; skip += pageSize) {
        if (skip >= 10000) return reply({ error: "Inventory exceeds the safe 10,000 item sync limit" }, 502);
        const url = "https://cloud.fastbound.com/" + encodeURIComponent(account) +
          "/api/Items?take=" + pageSize + "&skip=" + skip;
        const response = await fetch(url, {
          headers: { Authorization: auth, Accept: "application/json" },
          signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) {
          await response.body?.cancel();
          return reply({ error: "FastBound inventory request failed (" + response.status + ")" }, 502);
        }
        const data = await response.json();
        const items = Array.isArray(data.items) ? data.items : [];
        records = Number.isFinite(Number(data.records)) ? Number(data.records) : fetched.length + items.length;
        fetched.push(...items);
        if (items.length < pageSize || fetched.length >= records) break;
      }

      // Assign GAC SKUs to in-stock firearms that don't have one yet (live site only).
      const skuReport: { assigned: Record<string, string>[]; problems: string[]; stopped: boolean; enabled: boolean; remaining: number } =
        { assigned: [], problems: [], stopped: false, enabled: supabaseUrl.includes(LIVE_PROJECT_REF), remaining: 0 };
      const isAvailable = (x: Record<string, unknown>) => {
        const st = x.status && typeof x.status === "object" ? x.status as Record<string, unknown> : {};
        return Number(st.id) === 1 && !x.disposed && !x.deleted && !x.isTheftLoss && !x.isDestroyed && !x.doNotDispose;
      };
      const candidates = fetched.filter((x) => typeof x.id === "string" && isAvailable(x) && !GAC_SKU.test(String(x.sku || "").trim()))
        .sort((a, b) => String(a.itemNumber || "").localeCompare(String(b.itemNumber || ""), undefined, { numeric: true }));
      if (skuReport.enabled && candidates.length) {
        if (!ownerEmail) skuReport.problems.push("Could not read your sign-in email for the FastBound audit log, so no SKUs were saved.");
        const yy = String(new Date().getFullYear()).slice(-2);
        let floor = 0;
        for (const x of fetched) { const m = String(x.sku || "").trim().match(GAC_SKU); if (m && m[1] === yy) floor = Math.max(floor, Number(m[2])); }
        const itemUrl = (id: string) => "https://cloud.fastbound.com/" + encodeURIComponent(account) + "/api/Items/" + encodeURIComponent(id);
        const getItem = async (id: string) => {
          const r = await fetch(itemUrl(id), { headers: { Authorization: auth, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
          if (!r.ok) { await r.body?.cancel(); throw new Error("FastBound item read failed (" + r.status + ")"); }
          return await r.json() as Record<string, unknown>;
        };
        for (const x of candidates.slice(0, ownerEmail ? SKU_WRITES_PER_SYNC : 0)) {
          const label = [x.manufacturer, x.model].filter(Boolean).join(" ") + " (item " + (x.itemNumber || "?") + ")";
          try {
            const before = await getItem(x.id as string);
            if (!isAvailable({ ...before, status: before.status }) || GAC_SKU.test(String(before.sku || "").trim())) continue;
            const next = await db("rpc/gac_next_sku_number", { method: "POST", body: JSON.stringify({ p_year: yy, p_floor: floor }) });
            if (!Number.isInteger(next) || next < 1 || next > 9999) throw new Error("SKU counter unavailable");
            const sku = "GAC-" + typeCode(before.type) + conditionCode(before.condition) + "-" + makerCode(before.manufacturer) + "-" + yy + "-" + String(next).padStart(4, "0");
            const oldSku = String(before.sku || "").trim();
            const edit: Record<string, unknown> = {};
            for (const f of EDIT_FIELDS) edit[f] = before[f] ?? null;
            edit.totalLength = before.overallLength ?? before.totalLength ?? null; // GET's totalLength is deprecated; overallLength is current
            for (const f of ["cost", "price"]) edit[f] = before[f] === null || before[f] === undefined ? null : String(before[f]);
            edit.note = null;
            edit.sku = sku;
            let movedToMpn = false;
            if (oldSku && !String(before.mpn || "").trim()) { edit.mpn = oldSku.slice(0, 50); movedToMpn = true; }
            const put = await fetch(itemUrl(x.id as string), {
              method: "PUT",
              headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json", "X-AuditUser": ownerEmail },
              body: JSON.stringify(edit),
              signal: AbortSignal.timeout(20000),
            });
            if (!put.ok) {
              const detail = (await put.text().catch(() => "")).slice(0, 200);
              skuReport.problems.push("FastBound did not accept the SKU for " + label + " (" + put.status + (detail ? ": " + detail : "") + "). Nothing was changed on it.");
              skuReport.stopped = true;
              break;
            }
            await put.body?.cancel();
            const after = await getItem(x.id as string);
            const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((f) => !IGNORE_AFTER_EDIT.has(f) && norm(before[f]) !== norm(after[f]));
            if (changed.length || after.sku !== sku) {
              skuReport.problems.push("Safety stop on " + label + ": " + (changed.length ? "these fields changed unexpectedly: " + changed.join(", ") : "the SKU did not save") + ". Check this item in FastBound. No other items were edited.");
              skuReport.stopped = true;
              break;
            }
            x.sku = after.sku; x.mpn = after.mpn;
            skuReport.assigned.push({ item: label, sku, replaced: oldSku, mpn: movedToMpn ? "moved to MPN" : (oldSku ? "MPN already set; old code not kept" : "") });
          } catch (e) {
            skuReport.problems.push("SKU not saved for " + label + ": " + (e instanceof Error ? e.message : "unexpected error") + ".");
            skuReport.stopped = true;
            break;
          }
        }
      }
      skuReport.remaining = Math.max(0, candidates.length - skuReport.assigned.length);

      const existing = await db(TABLE + "?select=fastbound_item_id,price_cents,public_description,published");
      const existingById = new Map(existing.map((x: Record<string, unknown>) => [x.fastbound_item_id, x]));
      const syncedAt = new Date().toISOString();
      await db(TABLE + "?is_available=eq.true", {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ is_available: false, published: false, synced_at: syncedAt }),
      });
      let imported = 0;
      for (let i = 0; i < fetched.length; i += 100) {
        const rows = fetched.slice(i, i + 100).filter((x) => typeof x.id === "string" && typeof x.serial === "string").map((x) => {
          const status = x.status && typeof x.status === "object" ? x.status as Record<string, unknown> : {};
          const available = Number(status.id) === 1 && !x.disposed && !x.deleted && !x.isTheftLoss && !x.isDestroyed && !x.doNotDispose;
          return {
            fastbound_item_id: x.id,
            item_number: typeof x.itemNumber === "string" ? x.itemNumber : "",
            serial_number: x.serial,
            manufacturer: typeof x.manufacturer === "string" ? x.manufacturer : "",
            model: typeof x.model === "string" ? x.model : "",
            caliber: typeof x.caliber === "string" ? x.caliber : "",
            firearm_type: typeof x.type === "string" ? x.type : "",
            condition: typeof x.condition === "string" ? x.condition : "",
            barrel_length: typeof x.barrelLength === "number" ? x.barrelLength : null,
            overall_length: typeof x.overallLength === "number" ? x.overallLength : null,
            manufacturer_part_number: typeof x.mpn === "string" ? x.mpn : "",
            upc: typeof x.upc === "string" ? x.upc : "",
            sku: typeof x.sku === "string" ? x.sku : "",
            fastbound_status_id: Number.isFinite(Number(status.id)) ? Number(status.id) : null,
            is_available: available,
            price_cents: available ? existingById.get(x.id)?.price_cents ?? null : existingById.get(x.id)?.price_cents ?? null,
            public_description: existingById.get(x.id)?.public_description || "",
            published: available ? Boolean(existingById.get(x.id)?.published) : false,
            synced_at: syncedAt,
          };
        }).filter((r) => r.is_available); // only in-stock firearms; disposed/sold ones are not imported
        if (!rows.length) continue;
        await db(TABLE + "?on_conflict=fastbound_item_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(rows),
        });
        imported += rows.length;
      }
      return reply({ success: true, imported, syncedAt, skus: skuReport });
    }

    if (body.action === "list") {
      const items = await db(TABLE + "?select=" + encodeURIComponent(columns) + "&is_available=eq.true&order=manufacturer.asc,model.asc");
      return reply({ items });
    }
    if (body.action === "orders") {
      const orders = await db("gac_firearm_order_requests?select=id,firearm_item_id,firearm_name,price_cents,buyer_name,buyer_email,buyer_phone,residence_state,transfer_method,destination_ffl_name,destination_ffl_city,destination_ffl_state,destination_ffl_phone,destination_ffl_email,review_status,created_at&order=created_at.desc&limit=100");
      return reply({ orders });
    }
    if (body.action === "update") {
      if (typeof body.itemId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.itemId)) return reply({ error: "Invalid item" }, 400);
      const patch: Record<string, unknown> = {};
      if (typeof body.description === "string") {
        if (body.description.length > 3000) return reply({ error: "Description is too long" }, 400);
        patch.public_description = body.description.trim();
      }
      if (body.priceCents !== undefined) {
        if (body.priceCents !== null && (!Number.isInteger(body.priceCents) || body.priceCents < 1 || body.priceCents > 100000000)) return reply({ error: "Enter a valid price" }, 400);
        patch.price_cents = body.priceCents;
      }
      if (typeof body.published === "boolean") patch.published = body.published;
      if (body.salePriceCents !== undefined) {
        if (body.salePriceCents !== null && (!Number.isInteger(body.salePriceCents) || body.salePriceCents < 1 || body.salePriceCents > 100000000)) return reply({ error: "Enter a valid sale price" }, 400);
        if (body.salePriceCents !== null && Number.isInteger(body.priceCents) && body.salePriceCents >= body.priceCents) return reply({ error: "The sale price must be lower than the website price" }, 400);
        patch.sale_price_cents = body.salePriceCents;
      }
      if (body.specs !== undefined) {
        const allowed = ["capacity", "action", "finish", "sights", "weight", "magazines"];
        if (!body.specs || typeof body.specs !== "object" || Array.isArray(body.specs)) return reply({ error: "Invalid specifications" }, 400);
        const specs: Record<string, string> = {};
        for (const [k, v] of Object.entries(body.specs)) {
          if (!allowed.includes(k) || typeof v !== "string" || v.length > 80) return reply({ error: "Invalid specifications" }, 400);
          if (v.trim()) specs[k] = v.trim();
        }
        patch.specs = specs;
      }
      if (body.restrictedStates !== undefined) {
        if (!Array.isArray(body.restrictedStates) || body.restrictedStates.length > 60 ||
            body.restrictedStates.some((x: unknown) => typeof x !== "string" || !/^[A-Z]{2}$/.test(x))) return reply({ error: "Invalid restricted states" }, 400);
        patch.restricted_states = [...new Set(body.restrictedStates)];
      }
      if (body.photoPaths !== undefined) {
        if (!Array.isArray(body.photoPaths) || body.photoPaths.length > 8 || body.photoPaths.some((x: unknown) => typeof x !== "string" ||
            !x.startsWith("firearms/" + body.itemId + "/") || !/^firearms\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(x))) {
          return reply({ error: "Invalid listing photos" }, 400);
        }
        patch.photo_paths = body.photoPaths;
        patch.photo_path = body.photoPaths[0] ?? null;
      }
      if ("photoPath" in body) {
        if (body.photoPath !== null && (typeof body.photoPath !== "string" ||
            !body.photoPath.startsWith("firearms/" + body.itemId + "/") ||
            !/^firearms\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(body.photoPath))) {
          return reply({ error: "Invalid listing photo" }, 400);
        }
        patch.photo_path = body.photoPath;
      }
      if (patch.published === true && (patch.price_cents === null || patch.price_cents === undefined)) {
        const current = await db(TABLE + "?select=price_cents&fastbound_item_id=eq." + encodeURIComponent(body.itemId));
        if (!current[0]?.price_cents && !patch.price_cents) return reply({ error: "Set a price before publishing" }, 400);
      }
      if (!Object.keys(patch).length) return reply({ error: "Nothing to update" }, 400);
      patch.updated_at = new Date().toISOString();
      await db(TABLE + "?fastbound_item_id=eq." + encodeURIComponent(body.itemId), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(patch),
      });
      return reply({ success: true });
    }
    if (body.action === "review-request") {
      if (typeof body.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.requestId) || !["contacted", "declined"].includes(body.status)) return reply({ error: "Invalid request status" }, 400);
      await db("gac_firearm_order_requests?id=eq." + encodeURIComponent(body.requestId), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ review_status: body.status }),
      });
      return reply({ success: true });
    }
    return reply({ error: "Unknown action" }, 400);
  } catch {
    return reply({ error: "The FastBound inventory request could not finish. Try again shortly." }, 502);
  }
});

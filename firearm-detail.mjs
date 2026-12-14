// Firearm detail page: firearm.html?id=<FastBound item id>. Read-only listing data from the public catalog.
import { SUPABASE_URL, SUPABASE_KEY } from "./site-env.mjs?v=20261213";
const $ = id => document.getElementById(id);
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const money = c => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100);
const STORAGE = SUPABASE_URL + "/storage/v1/object/public/gac-product-images/";
const photoUrl = path => STORAGE + path.split("/").map(encodeURIComponent).join("/");
const FCART = "gac-firearm-cart-v1";
const UUID = /^[0-9a-f-]{36}$/i;

async function get(path, opts = {}) {
  const r = await fetch(SUPABASE_URL + path, { headers: { apikey: SUPABASE_KEY, Accept: "application/json", ...(opts.headers || {}) }, method: opts.method || "GET", body: opts.body, cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const checkout = body => get("/functions/v1/gac-firearm-checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const readCart = () => { try { const ids = JSON.parse(localStorage.getItem(FCART) || "[]"); return Array.isArray(ids) ? ids.filter(x => typeof x === "string") : []; } catch { return []; } };
const saveCart = ids => { try { localStorage.setItem(FCART, JSON.stringify(ids)); } catch { /* storage unavailable */ } };
function updateBadge() {
  let n = readCart().length;
  try { const merch = JSON.parse(localStorage.getItem("gac-merch-cart-v1") || "[]"); if (Array.isArray(merch)) n += merch.reduce((a, x) => a + (Number(x?.quantity) || 0), 0); } catch { /* ignore */ }
  const b = $("firearmsCartCount"); if (b) { b.textContent = String(n); b.hidden = n < 1; }
}
// "Pending sale" applies to other shoppers; this browser's own unfinished card entry does not lock it out.
async function isPendingForMe(id) {
  let pending = [];
  try { pending = await get("/rest/v1/rpc/gac_firearm_pending_ids", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); } catch { return false; }
  if (!Array.isArray(pending) || !pending.includes(id)) return false;
  try {
    const invoice = localStorage.getItem("gac-firearm-open-" + id), access = invoice && localStorage.getItem("gac-firearm-order-" + invoice);
    if (invoice && access) { const o = await checkout({ action: "status", invoice, access }); if (o?.status === "pending_authorization") return false; }
  } catch { /* fall through */ }
  return true;
}

const SPEC_ROWS = [
  ["Manufacturer", f => f.manufacturer], ["Model", f => f.model], ["Type", f => f.firearm_type], ["Caliber", f => f.caliber],
  ["Condition", f => f.condition], ["Capacity", f => f.specs?.capacity], ["Action", f => f.specs?.action], ["Finish", f => f.specs?.finish],
  ["Sights", f => f.specs?.sights], ["Barrel length", f => f.barrel_length ? f.barrel_length + "\"" : ""], ["Overall length", f => f.overall_length ? f.overall_length + "\"" : ""],
  ["Weight", f => f.specs?.weight], ["Magazines included", f => f.specs?.magazines], ["MFG model #", f => f.manufacturer_part_number], ["UPC", f => f.upc]
];

function gallery(f, name) {
  const paths = (f.photo_paths && f.photo_paths.length) ? f.photo_paths : (f.photo_path ? [f.photo_path] : []);
  const wrap = make("div", undefined, "fd-gallery");
  if (!paths.length) { wrap.append(make("div", "Photo coming soon", "fd-nophoto")); return wrap; }
  const main = make("button", undefined, "fd-main"); main.type = "button"; main.setAttribute("aria-label", "Open larger photo");
  const img = make("img"); img.alt = name; img.src = photoUrl(paths[0]); main.append(img);
  main.onclick = () => { $("fdLarge").src = img.src; $("fdLarge").alt = img.alt; $("fdViewer").showModal(); };
  wrap.append(main);
  if (paths.length > 1) {
    const thumbs = make("div", undefined, "fd-thumbs");
    paths.forEach((p, i) => {
      const t = make("button", undefined, "fd-thumb"); t.type = "button"; t.setAttribute("aria-label", "Show photo " + (i + 1));
      if (i === 0) t.setAttribute("aria-current", "true");
      const ti = make("img"); ti.alt = ""; ti.src = photoUrl(p); ti.loading = "lazy"; t.append(ti);
      t.onclick = () => { img.src = photoUrl(p); for (const x of thumbs.children) x.removeAttribute("aria-current"); t.setAttribute("aria-current", "true"); };
      thumbs.append(t);
    });
    wrap.append(thumbs);
  }
  return wrap;
}

async function init() {
  updateBadge();
  const host = $("fdBody"), id = new URLSearchParams(location.search).get("id") || "";
  const fail = msg => { host.replaceChildren(make("p", msg, "empty")); const back = make("a", "← Back to shop", "fd-back"); back.href = "shop.html"; host.append(back); };
  if (!UUID.test(id)) return fail("This firearm could not be found.");
  let rows, avail;
  try {
    [rows, avail] = await Promise.all([
      get("/rest/v1/gac_firearm_catalog?id=eq." + encodeURIComponent(id) + "&select=*"),
      checkout({ action: "availability" }).catch(() => ({ enabled: false }))
    ]);
  } catch { return fail("This page could not load. Please refresh or contact GAC."); }
  const f = Array.isArray(rows) ? rows[0] : null;
  if (!f) return fail("This firearm is no longer listed. It may have sold.");
  const name = [f.manufacturer, f.model].filter(Boolean).join(" ") || "Firearm";
  document.title = name + " · Gassett Arms Company";

  const top = make("div", undefined, "fd-top");
  const back = make("a", "← Back to shop", "fd-back"); back.href = "shop.html";
  const info = make("div", undefined, "fd-info");
  info.append(make("span", "Ships to your dealer", "tag"), make("h1", name));
  const meta = [f.firearm_type, f.caliber, f.condition].filter(Boolean).join(" · "); if (meta) info.append(make("p", meta, "meta"));

  const onSale = Number.isInteger(f.sale_price_cents) && f.sale_price_cents < f.price_cents;
  const price = make("div", undefined, "fd-price");
  if (onSale) {
    price.append(make("span", "On sale", "fd-sale-tag"), make("strong", money(f.sale_price_cents), "fd-now"), make("s", money(f.price_cents), "fd-was"));
    const save = f.price_cents - f.sale_price_cents;
    info.append(price, make("p", "You save " + money(save) + " (" + Math.round(save / f.price_cents * 100) + "% off)", "fd-save"));
  } else { price.append(make("strong", money(f.price_cents), "fd-now")); info.append(price); }

  const btn = make("button", "Add to cart", "fd-add"); btn.type = "button";
  const status = make("p", "", "add-status"); status.setAttribute("role", "status");
  if (await isPendingForMe(f.id)) { btn.disabled = true; btn.textContent = "Pending sale"; btn.classList.add("fd-pending"); }
  else if (avail?.enabled !== true) { btn.disabled = true; btn.textContent = "Coming soon"; btn.classList.add("fd-soon"); }
  else btn.onclick = () => {
    const ids = readCart();
    if (ids.includes(f.id)) status.textContent = "Already in your cart. "; else { ids.push(f.id); saveCart(ids); updateBadge(); status.textContent = "Added. "; }
    const view = make("a", "View cart", "link-btn"); view.href = "shop.html?cart=1"; status.append(view);
  };
  info.append(btn, status);
  if (Array.isArray(f.restricted_states) && f.restricted_states.length) info.append(make("p", "Can't ship to: " + f.restricted_states.join(", "), "fd-restricted"));
  const supp = make("a", "Pair it with a suppressor →", "fd-suppressor"); supp.href = "index.html#suppressors";
  supp.style.cssText = "display:inline-block;margin-top:14px;color:#c9dcc2;text-decoration:underline;font-size:14px";
  info.append(supp);
  top.append(gallery(f, name), info);

  const sections = [];
  if (f.public_description) { const d = make("section", undefined, "fd-section"); d.append(make("h2", "Description")); for (const para of f.public_description.split(/\n{2,}/)) d.append(make("p", para)); sections.push(d); }
  const specs = make("section", undefined, "fd-section"); specs.append(make("h2", "Specifications"));
  const table = make("dl", undefined, "fd-specs");
  for (const [label, pick] of SPEC_ROWS) { const v = pick(f); if (v === undefined || v === null || String(v).trim() === "") continue; table.append(make("dt", label), make("dd", String(v))); }
  if (Array.isArray(f.restricted_states) && f.restricted_states.length) table.append(make("dt", "Restricted states"), make("dd", f.restricted_states.join(", ")));
  specs.append(table); sections.push(specs);
  const how = make("details", undefined, "fd-section howto"); how.append(make("summary", "How buying works"));
  how.append(make("p", "Firearms ship to your licensed dealer (or local pickup at GAC). Checkout places a hold on your card. Nothing is charged until GAC confirms availability and your dealer, then approves your order. If it can't be approved, the hold is released."));
  sections.push(how);
  host.replaceChildren(back, top, ...sections);
}
$("fdClose").onclick = () => $("fdViewer").close();
$("fdViewer").addEventListener("click", e => { if (e.target === $("fdViewer")) $("fdViewer").close(); });
addEventListener("storage", updateBadge);
init();

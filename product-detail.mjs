// Product detail page: product.html?id=<gac_merch_products id>. Photos, description, specs and Add to cart for
// apparel, accessories and optics. Reads only published products from the public catalog.
import { SUPABASE_URL, SUPABASE_KEY } from "./site-env.mjs?v=20261213";
import { CART_KEY, addItem } from "./merch-cart.mjs?v=20261026-merch-payment-return-reconcile";
import { stockFor, firstInStockSize, stockLabel } from "./merch-inventory.mjs?v=20261026-merch-first-in-stock";
const $ = id => document.getElementById(id);
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const money = c => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100);
const UUID = /^[0-9a-f-]{36}$/i;
const SECTION = { merch: "Apparel & gear", accessories: "Accessories", optics: "Optics" };

async function get(path) {
  const r = await fetch(SUPABASE_URL + path, { headers: { apikey: SUPABASE_KEY, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const readCart = () => { try { const v = JSON.parse(localStorage.getItem(CART_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
function updateBadge() {
  let n = 0;
  try { const f = JSON.parse(localStorage.getItem("gac-firearm-cart-v1") || "[]"); if (Array.isArray(f)) n += f.length; } catch { /* ignore */ }
  n += readCart().reduce((a, x) => a + (Number(x?.quantity) || 0), 0);
  const b = $("firearmsCartCount"); if (b) { b.textContent = String(n); b.hidden = n < 1; }
}
// Photos are stored as full public URLs or /assets/ paths; only those two forms are shown.
const safeUrl = u => typeof u === "string" && (/^https:\/\/[^\s]+$/.test(u) || u.startsWith("/assets/")) ? u : "";

export function photosOf(p) {
  const list = (Array.isArray(p.images) && p.images.length ? p.images : [p.image_path]).map(safeUrl).filter(Boolean);
  return [...new Set(list)];
}

function gallery(paths, name) {
  const wrap = make("div", undefined, "fd-gallery");
  if (!paths.length) { wrap.append(make("div", "Photo coming soon", "fd-nophoto")); return wrap; }
  const main = make("button", undefined, "fd-main"); main.type = "button"; main.setAttribute("aria-label", "Open larger photo");
  const img = make("img"); img.alt = name; img.src = paths[0]; main.append(img);
  main.onclick = () => { $("fdLarge").src = img.src; $("fdLarge").alt = img.alt; $("fdViewer").showModal(); };
  wrap.append(main);
  if (paths.length > 1) {
    const thumbs = make("div", undefined, "fd-thumbs");
    paths.forEach((p, i) => {
      const t = make("button", undefined, "fd-thumb"); t.type = "button"; t.setAttribute("aria-label", "Show photo " + (i + 1));
      if (i === 0) t.setAttribute("aria-current", "true");
      const ti = make("img"); ti.alt = ""; ti.src = p; ti.loading = "lazy"; t.append(ti);
      t.onclick = () => { img.src = p; for (const x of thumbs.children) x.removeAttribute("aria-current"); t.setAttribute("aria-current", "true"); };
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
  if (!UUID.test(id)) return fail("This product could not be found.");
  let rows;
  try { rows = await get("/rest/v1/gac_merch_products?id=eq." + encodeURIComponent(id) + "&published=eq.true&select=*,stock:gac_merch_stock(size,quantity)"); }
  catch { return fail("This page could not load. Please refresh or contact GAC."); }
  const p = Array.isArray(rows) ? rows[0] : null;
  if (!p) return fail("This product is no longer listed.");
  document.title = p.name + " · Gassett Arms Company";

  const back = make("a", "← Back to shop", "fd-back"); back.href = "shop.html";
  const top = make("div", undefined, "fd-top"), info = make("div", undefined, "fd-info");
  info.append(make("span", "Ships to you", "tag"), make("h1", p.name));
  if (SECTION[p.category]) info.append(make("p", SECTION[p.category], "meta"));
  const price = make("div", undefined, "fd-price");
  price.append(make("strong", p.price_pending ? "Price coming soon" : money(p.price_cents), "fd-now")); info.append(price);
  if (!p.price_pending && p.shipping_cents > 0) info.append(make("p", "Shipping " + money(p.shipping_cents) + " per item", "fd-ship"));

  const sizes = Array.isArray(p.sizes) ? p.sizes : [];
  let sel = null;
  if (sizes.length > 1) {
    const w = make("div", undefined, "fd-size"); const l = make("label", "Size / option"); l.htmlFor = "fdSize";
    sel = make("select"); sel.id = "fdSize";
    for (const s of sizes) sel.append(new Option(s + (stockFor(p, s) === 0 ? " (out of stock)" : ""), s));
    const first = firstInStockSize(p); if (first) sel.value = first;
    w.append(l, sel); info.append(w);
  }
  const stock = make("p", "", "fd-stock");
  const btn = make("button", "Add to cart", "fd-add"); btn.type = "button";
  const status = make("p", "", "add-status"); status.setAttribute("role", "status");
  const size = () => sel ? sel.value : sizes[0];
  const sync = () => {
    const q = stockFor(p, size()); stock.textContent = stockLabel(q);
    if (p.price_pending) { btn.disabled = true; btn.textContent = "Coming soon"; btn.className = "fd-add fd-soon"; return; }
    btn.disabled = q === 0; btn.textContent = q === 0 ? "Out of stock" : "Add to cart"; btn.className = "fd-add" + (q === 0 ? " fd-soon" : "");
  };
  sync(); if (sel) sel.addEventListener("change", () => { status.textContent = ""; sync(); });
  btn.onclick = () => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(addItem(readCart(), p, size(), 1))); updateBadge();
      status.textContent = "Added. "; const v = make("a", "View cart", "link-btn"); v.href = "shop.html?cart=1"; status.append(v);
    } catch (e) { status.textContent = e.message; }
  };
  info.append(stock, btn, status);
  top.append(gallery(photosOf(p), p.name), info);

  const sections = [];
  if (p.description) { const d = make("section", undefined, "fd-section"); d.append(make("h2", "Description")); for (const para of p.description.split(/\n{2,}/)) d.append(make("p", para)); sections.push(d); }
  const specs = (Array.isArray(p.specs) ? p.specs : []).filter(r => r && String(r.label || "").trim());
  if (specs.length) {
    const s = make("section", undefined, "fd-section"); s.append(make("h2", "Specifications"));
    const table = make("dl", undefined, "fd-specs");
    for (const r of specs) table.append(make("dt", String(r.label)), make("dd", String(r.value || "—")));
    s.append(table); sections.push(s);
  }
  host.replaceChildren(back, top, ...sections);
}
$("fdClose").onclick = () => $("fdViewer").close();
$("fdViewer").addEventListener("click", e => { if (e.target === $("fdViewer")) $("fdViewer").close(); });
addEventListener("storage", updateBadge);
init();

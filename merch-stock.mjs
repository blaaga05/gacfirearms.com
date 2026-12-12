// Owner "Stock" tab: every product and option in one list, with quick +/- buttons and low-stock minimums.
// Works as a table on wide screens and as stacked cards on phones. Loads once when opened/refreshed (no polling).
const CSS = `
.stk{--line:#2f3d32}.stk-tools{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:0 0 12px}.stk-tools input[type=search]{flex:1 1 220px;min-width:0}
.stk-tools label{display:flex;gap:6px;align-items:center;margin:0}.stk-tools input[type=checkbox]{width:auto;min-height:0;margin:0}
.stk-head,.stk-row{display:grid;grid-template-columns:minmax(120px,1.4fr) 62px 62px 74px 150px minmax(0,3fr);gap:8px;align-items:center;padding:8px 6px;border-bottom:1px solid var(--line)}
.stk-head{color:#d4b466;font-size:11px;letter-spacing:.08em;text-transform:uppercase;font-weight:700}
.stk-row.low{background:#2a1513}.stk-n{text-align:right;font-variant-numeric:tabular-nums}.stk-title{font-weight:700}.stk-sub{color:#9fb09a;font-size:12px;font-weight:400}
.stk-flag{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;background:#3a1b18;color:#ffb4a8;font-size:11px;font-weight:700}
.stk-controls{display:flex;gap:5px;flex-wrap:wrap;align-items:center}.stk-controls button,.stk-min button{margin:0;padding:6px 10px;min-height:34px;min-width:38px}
.stk-controls input{width:74px;min-width:0;margin:0;padding:6px 8px;min-height:34px}.stk-min input{width:62px;min-width:0;margin:0;padding:6px 8px;min-height:34px}
.stk-min{display:flex;gap:4px;align-items:center}.stk-msg{font-size:12px;color:#9fb09a;margin:8px 0 0}
@media(max-width:760px){.stk-head{display:none}.stk-row{grid-template-columns:repeat(3,1fr);gap:8px 10px;padding:12px 8px;border:1px solid var(--line);border-radius:10px;margin:0 0 10px}
.stk-title{grid-column:1/-1}.stk-n{text-align:left}.stk-n::before{content:attr(data-l);display:block;color:#9fb09a;font-size:11px;text-transform:uppercase;letter-spacing:.06em}
.stk-min{grid-column:1/-1}.stk-min::before{content:"Minimum";color:#9fb09a;font-size:11px;text-transform:uppercase;margin-right:6px}.stk-controls{grid-column:1/-1}.stk-controls button{flex:1 0 54px}}`;
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
export function mountMerchStock({ client, container, action, status, onLow = () => {} }) {
  const read = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
  const style = el("style", CSS); container.append(style);
  const root = el("div", undefined, "stk"); container.append(root);
  const tools = el("div", undefined, "stk-tools");
  const search = el("input"); search.type = "search"; search.placeholder = "Search product or option…";
  const lowOnly = el("label"); const lowBox = el("input"); lowBox.type = "checkbox"; lowOnly.append(lowBox, document.createTextNode("Low stock only"));
  const refresh = el("button", "Refresh", "secondary"); refresh.type = "button";
  tools.append(search, lowOnly, refresh);
  const note = el("p", "On hand is what is counted. In carts is held for customers who are checking out. Available is what can still be sold. Set a minimum to get a Low stock flag.", "small");
  const head = el("div", undefined, "stk-head"); for (const t of ["Product", "On hand", "In carts", "Available", "Minimum", "Change"]) head.append(el("span", t));
  const list = el("div"); const msg = el("p", "", "stk-msg"); msg.setAttribute("role", "status");
  root.append(tools, note, head, list, msg);
  let owner = false, epoch = 0, rows = [], loading = false;
  const isLow = (r) => r.min !== null && r.quantity !== null && r.available <= r.min;
  async function load() {
    if (!owner || loading) return; loading = true; const v = epoch;
    try {
      const [products, stock, avail, mins] = await Promise.all([
        read(client.from("gac_merch_products").select("id,name,sizes,published,category,sort_order").order("sort_order")),
        read(client.from("gac_merch_stock").select("product_id,size,quantity,revision")),
        client.rpc("gac_merch_availability").then((r) => r.error ? [] : (r.data || [])),
        read(client.rpc("gac_owner_merch_low_stock"))
      ]);
      if (!owner || v !== epoch) return;
      const av = new Map(avail.map((a) => [a.product_id + "|" + a.size, a.quantity]));
      const mn = new Map(mins.map((m) => [m.product_id + "|" + m.size, m.minimum]));
      rows = [];
      for (const p of products) for (const size of p.sizes || []) {
        const s = stock.find((x) => x.product_id === p.id && x.size === size); if (!s) continue;
        const key = p.id + "|" + size, a = av.has(key) ? av.get(key) : s.quantity;
        rows.push({ product: p, size, quantity: s.quantity, revision: s.revision, available: a === null || a === undefined ? s.quantity : a, min: mn.has(key) ? mn.get(key) : null });
      }
      render(); onLow(rows.filter(isLow).length);
    } finally { loading = false; }
  }
  async function change(r, units, label) {
    const out = await read(client.rpc("gac_owner_change_merch_stock", { p_product: r.product.id, p_size: r.size, p_action: label === "count" ? "count" : "adjustment", p_units: units, p_revision: r.revision, p_note: "Quick change on Stock tab", p_request: crypto.randomUUID() }));
    msg.textContent = r.product.name + " · " + r.size + " is now " + out.quantity + ".";
    status(msg.textContent); await load();
  }
  function render() {
    list.replaceChildren();
    const q = search.value.trim().toLowerCase();
    const shown = rows.filter((r) => (!q || (r.product.name + " " + r.size).toLowerCase().includes(q)) && (!lowBox.checked || isLow(r)));
    if (!shown.length) list.append(el("p", rows.length ? "No matching items." : "No stock rows yet. Save a product with options on the Products tab.", "small"));
    for (const r of shown) {
      const row = el("div", undefined, "stk-row" + (isLow(r) ? " low" : ""));
      const title = el("div", undefined, "stk-title"); title.append(document.createTextNode(r.product.name), el("div", r.size + (r.product.published ? "" : " · hidden from store"), "stk-sub"));
      if (isLow(r)) title.append(el("span", r.available <= 0 ? "Sold out" : "Low stock", "stk-flag"));
      const n = (label, v) => { const d = el("div", v === null ? "—" : String(v), "stk-n"); d.dataset.l = label; return d; };
      const inCarts = r.quantity === null ? null : Math.max(0, r.quantity - r.available);
      const min = el("div", undefined, "stk-min"); const mi = el("input"); mi.type = "number"; mi.min = "0"; mi.max = "1000000"; mi.step = "1"; mi.placeholder = "none"; mi.value = r.min === null ? "" : r.min; mi.setAttribute("aria-label", "Minimum for " + r.product.name + " " + r.size);
      const mb = el("button", "Save", "secondary"); mb.type = "button";
      mb.onclick = () => action(async () => { const raw = mi.value.trim(); await read(client.rpc("gac_owner_set_merch_low_stock", { p_product: r.product.id, p_size: r.size, p_min: raw === "" ? null : Number(raw) })); status("Minimum saved."); await load(); });
      min.append(mi, mb);
      const ctl = el("div", undefined, "stk-controls");
      if (r.quantity === null) {
        const si = el("input"); si.type = "number"; si.min = "0"; si.placeholder = "Count"; const sb = el("button", "Set count", "secondary"); sb.type = "button";
        sb.onclick = () => action(async () => { if (si.value === "") throw Error("Enter the physical count."); await change(r, Number(si.value), "count"); }); ctl.append(si, sb);
      } else {
        for (const [t, u] of [["−5", -5], ["−1", -1], ["+1", 1], ["+5", 5], ["+10", 10]]) { const b = el("button", t, "secondary"); b.type = "button"; b.disabled = u < 0 && r.quantity + u < 0; b.onclick = () => action(() => change(r, u)); ctl.append(b); }
        const si = el("input"); si.type = "number"; si.min = "0"; si.placeholder = "Set to"; si.setAttribute("aria-label", "Set count for " + r.product.name + " " + r.size);
        const sb = el("button", "Set", "secondary"); sb.type = "button"; sb.onclick = () => action(async () => { if (si.value === "") throw Error("Enter the new count."); await change(r, Number(si.value), "count"); }); ctl.append(si, sb);
      }
      row.append(title, n("On hand", r.quantity), n("In carts", inCarts), n("Available", r.quantity === null ? null : r.available), min, ctl);
      list.append(row);
    }
  }
  search.oninput = render; lowBox.onchange = render; refresh.onclick = () => action(load);
  return { sync(isOwner) { owner = !!isOwner; epoch++; return owner ? load() : Promise.resolve(); }, refresh: load, clear() { owner = false; epoch++; rows = []; list.replaceChildren(); onLow(0); } };
}

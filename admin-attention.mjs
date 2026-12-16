// "Needs attention" owner page. It only displays counts that the other owner panels
// already load, so it adds no extra database calls of its own.
const ROWS = [
  ["firearmHolds", "Firearm orders with a card hold waiting for your decision", "storeOrders", "Review orders", "gac:orders-open-firearms"],
  ["firearmRequests", "Firearm order requests to review", "firearms", "Review requests"],
  ["storeOrders", "Merchandise orders to ship or payments to review", "storeOrders", "Open orders"],
  ["appointments", "Visit requests waiting for you to confirm", "appointments", "Review visits"],
  ["lowStock", "Products at or below their minimum stock", "merch", "Open stock", "gac:merch-open-stock"]
];
export function mountAdminAttention({ addAdmin, onJump }) {
  const panel = addAdmin("attention", "Needs attention", '<div class="card"><h2>Needs your attention</h2><div id="attentionList" aria-live="polite"></div></div>');
  const list = panel.querySelector("#attentionList");
  const counts = {};
  function render() {
    list.replaceChildren();
    let any = false;
    for (const [key, label, target, button, evt] of ROWS) {
      const n = Number(counts[key]) || 0;
      if (!n) continue;
      any = true;
      const row = document.createElement("div");
      row.style.cssText = "display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:10px 0";
      const text = document.createElement("span"); text.textContent = n + " · " + label;
      const go = document.createElement("button"); go.type = "button"; go.className = "secondary"; go.textContent = button; go.onclick = () => { onJump(target); if (evt) window.dispatchEvent(new CustomEvent(evt)); };
      row.append(text, go); list.append(row);
    }
    if (!any) { const p = document.createElement("p"); p.className = "meta"; p.textContent = "Nothing is waiting for you."; list.append(p); }
  }
  render();
  return { set(key, count) { counts[key] = Number(count) || 0; render(); }, clear() { for (const k of Object.keys(counts)) counts[k] = 0; render(); }, total: () => Object.values(counts).reduce((a, b) => a + b, 0) };
}

// Splits the owner "Transactions & refunds" page into tabs by moving existing blocks
// (ids and handlers stay untouched).
const TABS = [["payments", "Payments"], ["transactions", "Recent transactions"], ["refunds", "Refunds"]];
export function mountPaymentTabs({ workspace, card }) {
  if (!workspace || !card || card.dataset.tabbed) return;
  card.dataset.tabbed = "1";
  const heading = card.querySelector("h2"); if (heading) heading.textContent = "Transactions & refunds";
  const panes = Object.fromEntries(TABS.map(([k]) => [k, document.createElement("div")]));
  for (const node of [...workspace.children]) {
    const h = (node.querySelector("h3")?.textContent || "").trim();
    const key = h === "Recent transactions" ? "transactions" : /^Refunds/.test(h) ? "refunds" : "payments";
    panes[key].append(node);
  }
  for (const h of panes.payments.querySelectorAll("h3")) if (h.textContent.trim() === "Needs attention") h.textContent = "Payments to review";
  const tools = card.querySelector(".payment-connection-tools"); if (tools) panes.payments.append(tools);
  for (const pane of Object.values(panes)) { pane.className = "payment-workspace"; }
  const bar = document.createElement("div"); bar.setAttribute("role", "tablist");
  bar.style.cssText = "display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin;margin:0 0 16px;border-bottom:1px solid #405140";
  const buttons = new Map();
  function select(name) {
    for (const [k, pane] of Object.entries(panes)) pane.hidden = k !== name;
    for (const [k, b] of buttons) { b.setAttribute("aria-selected", String(k === name)); b.style.cssText = "flex:0 0 auto;white-space:nowrap;padding:9px 14px;border:1px solid #405140;border-bottom:" + (k === name ? "2px solid #d4b466" : "1px solid #405140") + ";background:" + (k === name ? "#332a18" : "transparent") + ";color:#fff;border-radius:6px 6px 0 0;cursor:pointer"; }
  }
  for (const [k, label] of TABS) { const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "tab"); b.textContent = label; b.onclick = () => select(k); buttons.set(k, b); bar.append(b); }
  workspace.append(...Object.values(panes));
  workspace.before(bar);
  select("payments");
}

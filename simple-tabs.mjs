// Small helper: turns an owner panel into tabs by moving existing nodes (ids/handlers stay intact).
export function mountSimpleTabs({ panel, tabs, openEvent = null, openKey = null, variant = "owner" }) {
  const member = variant === "member";
  const bar = document.createElement("div"); bar.setAttribute("role", "tablist");
  bar.style.cssText = "display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin;margin:0 0 16px;border-bottom:1px solid #405140";
  if (member) bar.style.cssText = "display:flex;gap:8px;flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin;margin:0 0 4px;padding:2px 0 6px";
  const buttons = new Map();
  function select(name) {
    for (const [k, , nodes] of tabs) for (const n of nodes) n.hidden = k !== name;
    for (const [k, b] of buttons) { b.setAttribute("aria-selected", String(k === name)); b.style.cssText = member ? "flex:0 0 auto;white-space:nowrap;margin:0;padding:9px 18px;font-size:14px;border:1px solid " + (k === name ? "#a9bc9b" : "#3c4d41") + ";border-radius:99px;background:" + (k === name ? "#a9bc9b" : "#111915") + ";color:" + (k === name ? "#101711" : "#dce6dd") + ";cursor:pointer" : "flex:0 0 auto;white-space:nowrap;padding:9px 14px;border:1px solid #405140;border-bottom:" + (k === name ? "2px solid #d4b466" : "1px solid #405140") + ";background:" + (k === name ? "#332a18" : "transparent") + ";color:#fff;border-radius:6px 6px 0 0;cursor:pointer"; }
  }
  for (const [k, label, nodes] of tabs) { const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "tab"); b.textContent = label; b.onclick = () => select(k); buttons.set(k, b); bar.append(b); for (const n of nodes) if (!n.isConnected) panel.append(n); }
  panel.insertBefore(bar, panel.firstChild);
  if (openEvent) window.addEventListener(openEvent, () => select(openKey || tabs[0][0]));
  select(tabs[0][0]);
  return { select };
}

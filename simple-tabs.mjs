// Small helper: turns an owner panel into tabs by moving existing nodes (ids/handlers stay intact).
// Line icons for the member tabs (profile, notifications, password); they inherit the tab's text color.
const icon = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" style="flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round">${d}</svg>`;
const ICONS = {
  rewards: icon('<circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 22l5-3 5 3-1.5-8"/><path d="m12 6 .9 1.8 2 .3-1.45 1.4.35 2L12 10.6l-1.8.9.35-2L9.1 8.1l2-.3z"/>'),
  details: icon('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'),
  notifications: icon('<path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  password: icon('<rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>'),
};
export function mountSimpleTabs({ panel, tabs, openEvent = null, openKey = null, variant = "owner" }) {
  const member = variant === "member";
  const bar = document.createElement("div"); bar.setAttribute("role", "tablist");
  bar.style.cssText = "display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin;margin:0 0 16px;border-bottom:1px solid #405140";
  if (member) bar.style.cssText = "display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:6px;margin:8px 0 20px;padding:6px;background:#0b120d;border:1px solid #4a5e4d;border-radius:16px;box-shadow:0 0 0 3px #a9bc9b14";
  const buttons = new Map();
  function select(name) {
    for (const [k, , nodes] of tabs) for (const n of nodes) n.hidden = k !== name;
    for (const [k, b] of buttons) { b.setAttribute("aria-selected", String(k === name)); b.style.cssText = member ? "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;min-width:0;min-height:62px;margin:0;padding:9px 2px;font-size:clamp(10px,2.75vw,14px);font-weight:700;letter-spacing:0;text-transform:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border:1px solid " + (k === name ? "#a9bc9b" : "#2f3d33") + ";border-radius:11px;background:" + (k === name ? "#a9bc9b" : "#121b15") + ";color:" + (k === name ? "#101711" : "#e3ebe1") + ";box-shadow:" + (k === name ? "0 4px 14px #a9bc9b33" : "none") + ";cursor:pointer;transition:background .15s,color .15s" : "flex:0 0 auto;white-space:nowrap;padding:9px 14px;border:1px solid #405140;border-bottom:" + (k === name ? "2px solid #d4b466" : "1px solid #405140") + ";background:" + (k === name ? "#332a18" : "transparent") + ";color:#fff;border-radius:6px 6px 0 0;cursor:pointer"; }
  }
  for (const [k, label, nodes] of tabs) { const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "tab"); if (member && ICONS[k]) { b.innerHTML = ICONS[k]; b.append(document.createTextNode(label)); } else b.textContent = label; b.onclick = () => select(k); buttons.set(k, b); bar.append(b); for (const n of nodes) if (!n.isConnected) panel.append(n); }
  panel.insertBefore(bar, panel.firstChild);
  if (openEvent) window.addEventListener(openEvent, () => select(openKey || tabs[0][0]));
  select(tabs[0][0]);
  return { select };
}

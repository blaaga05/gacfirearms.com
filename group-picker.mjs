// Replaces the look of the "Callsign group" dropdown with a cleaner tap-to-open list of group titles.
// The original <select id="collectionPick"> stays in the page (hidden) as the source of truth, so all
// existing code that fills it, reads its value, or listens for "change" keeps working unchanged.
const CSS = `
.gp{position:relative;width:100%}
.gp-button{width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0;background:#080d09;border:1px solid #47584b;border-radius:5px;padding:13px 14px;color:#fff;font:inherit;font-size:18px;font-weight:700;letter-spacing:.02em;text-align:left;cursor:pointer;min-height:52px}
.gp-button:focus-visible{outline:2px solid #d4b466;outline-offset:2px}
.gp-title{min-width:0;display:flex;flex-direction:column;gap:2px}.gp-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.gp-state{font-size:12px;font-weight:600;letter-spacing:.04em;color:#a9bc9b;text-transform:uppercase}.gp-option .gp-state{margin-left:auto;margin-right:4px;flex:none}.gp-option[aria-selected=true] .gp-state{color:#d6c08a}.gp-option>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gp-chev{flex:none;width:20px;height:20px;transition:transform .15s}
.gp-chev path{fill:none;stroke:#c9dcc2;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}
.gp.open .gp-chev{transform:rotate(180deg)}
.gp-list{position:absolute;left:0;right:0;top:calc(100% + 6px);z-index:40;margin:0;padding:6px;list-style:none;background:#0d150f;border:1px solid #47584b;border-radius:8px;box-shadow:0 14px 40px #000c;max-height:min(60vh,420px);overflow:auto}
.gp-list[hidden]{display:none}
.gp-option{width:100%;display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0;padding:14px 12px;min-height:50px;background:transparent;border:0;border-radius:6px;color:#e8efe7;font:inherit;font-size:17px;font-weight:600;text-align:left;cursor:pointer}
.gp-option:hover,.gp-option:focus-visible{background:#1a2a1e;outline:none}
.gp-option[aria-selected=true]{background:#2a2414;color:#f3d98f}
.gp-check{flex:none;width:18px;height:18px;visibility:hidden}
.gp-check path{fill:none;stroke:#d4b466;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.gp-option[aria-selected=true] .gp-check{visibility:visible}
.gp-tag{font-size:11px;font-weight:700;letter-spacing:.06em;color:#d6ab62;border:1px solid #6b5a33;border-radius:4px;padding:1px 5px;margin-right:8px;vertical-align:2px}
.gp-end{flex:none;display:flex;align-items:center;gap:10px}
.gp-count{display:inline-flex;align-items:center;gap:7px;padding:5px 10px;border-radius:999px;background:#2a2414;border:1px solid #8a7140;color:#f3d98f;font-size:13px;font-weight:700;letter-spacing:.03em;white-space:nowrap}
.gp-count[hidden]{display:none}
.gp-dot{width:8px;height:8px;border-radius:50%;background:#d4b466}
.callsign-picker .callsign-picker-hint{display:none!important}
.callsign-picker.has-options .gp-button{border-color:#d4b466;animation:gp-glow 1.8s ease-in-out infinite}
.callsign-picker.has-options .gp-dot{animation:gp-pulse 1.2s ease-in-out infinite}
@keyframes gp-glow{0%,100%{box-shadow:0 0 0 0 #d4b46600}50%{box-shadow:0 0 0 4px #d4b46655}}
@keyframes gp-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.6);opacity:.45}}
@media(prefers-reduced-motion:reduce){.callsign-picker.has-options .gp-button{animation:none;box-shadow:0 0 0 2px #d4b46666}.callsign-picker.has-options .gp-dot{animation:none}.gp-chev{transition:none}}`;

const svg = (cls, d) => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;

export function mountGroupPicker(select) {
  if (!select || select.dataset.groupPicker) return null;
  select.dataset.groupPicker = "1";
  if (!document.getElementById("gpStyle")) { const s = document.createElement("style"); s.id = "gpStyle"; s.textContent = CSS; document.head.append(s); }

  const wrap = document.createElement("div"); wrap.className = "gp";
  const button = document.createElement("button"); button.type = "button"; button.className = "gp-button"; button.id = "collectionPickButton";
  button.setAttribute("aria-haspopup", "listbox"); button.setAttribute("aria-expanded", "false");
  const title = document.createElement("span"); title.className = "gp-title";
  const end = document.createElement("span"); end.className = "gp-end";
  const count = document.createElement("span"); count.className = "gp-count"; count.hidden = true;
  const dot = document.createElement("span"); dot.className = "gp-dot"; const countText = document.createElement("span");
  count.append(dot, countText);
  end.append(count); end.insertAdjacentHTML("beforeend", svg("gp-chev", "M6 9l6 6 6-6"));
  button.append(title, end);
  const list = document.createElement("ul"); list.className = "gp-list"; list.id = "collectionPickList"; list.setAttribute("role", "listbox"); list.hidden = true;
  button.setAttribute("aria-controls", list.id);
  wrap.append(button, list);
  select.hidden = true; select.after(wrap);
  const label = document.querySelector('label[for="' + select.id + '"]');
  if (label) { label.htmlFor = button.id; label.addEventListener("click", (e) => { e.preventDefault(); toggle(); }); }

  const titleOf = (o) => o?.dataset.title || o?.textContent || "";
  const tagged = (o, el) => { el.textContent = ""; if (o?.dataset.test === "true") { const t = document.createElement("span"); t.className = "gp-tag"; t.textContent = "TEST"; el.append(t); } el.append(document.createTextNode(titleOf(o))); };
  const stateEl = (o) => { const s = document.createElement("span"); s.className = "gp-state"; s.textContent = o?.dataset.state || ""; return s; };

  function render() {
    const opts = [...select.options], current = select.selectedOptions[0];
    const name = document.createElement("span"); name.className = "gp-name"; tagged(current, name);
    title.replaceChildren(name); if (current?.dataset.state) title.append(stateEl(current));
    button.disabled = !opts.length;
    count.hidden = opts.length < 2; countText.textContent = opts.length + " groups";
    button.setAttribute("aria-label", "Callsign group: " + titleOf(current) + (current?.dataset.state ? ", " + current.dataset.state : "") + (opts.length > 1 ? ". " + opts.length + " groups available, tap to switch" : ""));
    if (!opts.length) title.textContent = "No open groups";
    list.replaceChildren();
    for (const o of opts) {
      const li = document.createElement("li"), item = document.createElement("button");
      item.type = "button"; item.className = "gp-option"; item.setAttribute("role", "option"); item.dataset.value = o.value;
      item.setAttribute("aria-selected", String(o.value === select.value));
      const text = document.createElement("span"); tagged(o, text);
      item.append(text); if (o.dataset.state) item.append(stateEl(o)); item.insertAdjacentHTML("beforeend", svg("gp-check", "M5 12.5l4.5 4.5L19 7.5"));
      item.onclick = () => choose(o.value);
      li.append(item); list.append(li);
    }
  }
  function open() { if (button.disabled) return; render(); list.hidden = false; wrap.classList.add("open"); button.setAttribute("aria-expanded", "true"); (list.querySelector('[aria-selected="true"]') || list.querySelector("button"))?.focus(); }
  function close(focus = false) { list.hidden = true; wrap.classList.remove("open"); button.setAttribute("aria-expanded", "false"); if (focus) button.focus(); }
  function toggle() { list.hidden ? open() : close(); }
  function choose(value) {
    close(true);
    if (value === select.value) return;
    select.value = value; render();
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  button.onclick = toggle;
  button.addEventListener("keydown", (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } });
  list.addEventListener("keydown", (e) => {
    const items = [...list.querySelectorAll(".gp-option")], i = items.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); close(true); }
    else if (e.key === "ArrowDown") { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[Math.max(0, i - 1)]?.focus(); }
    else if (e.key === "Tab") close();
  });
  document.addEventListener("pointerdown", (e) => { if (!wrap.contains(e.target)) close(); });
  // The site refills the hidden select whenever groups change; mirror it.
  new MutationObserver(render).observe(select, { childList: true, subtree: true, characterData: true });
  select.addEventListener("change", render);
  render();
  return { render, close };
}

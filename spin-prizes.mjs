// Spin prizes for multi-spin groups. The group's member details text is the single source of truth:
// each prize is a "Spin 1: ..." line in it. The owner boxes edit those lines, the member card reads them,
// and any other details text is left exactly as written.
const LINE = /^\s*spin\s*#?\s*(\d{1,3})\s*[:\-–—]\s*(.*)$/i;
export const MAX_BOXES = 30, CARD_LINES = 3;

export function readSpinPrizes(details) {
  const prizes = new Map();
  for (const line of String(details || "").split(/\r?\n/)) {
    const m = LINE.exec(line); if (!m) continue;
    const n = Number(m[1]), text = m[2].trim();
    if (n >= 1 && text && !prizes.has(n)) prizes.set(n, text);
  }
  return prizes;
}

export function setSpinPrize(details, number, value) {
  const text = String(value || "").replace(/\s+/g, " ").trim(), raw = String(details || "");
  const lines = raw.trim() ? raw.split(/\r?\n/) : [];
  const spins = lines.map((line, index) => { const m = LINE.exec(line); return m ? { n: Number(m[1]), index } : null; }).filter(Boolean);
  const existing = spins.find((s) => s.n === number);
  if (existing) { if (text) lines[existing.index] = `Spin ${number}: ${text}`; else lines.splice(existing.index, 1); return lines.join("\n"); }
  if (!text) return raw;
  const line = `Spin ${number}: ${text}`, before = spins.filter((s) => s.n < number).at(-1), after = spins.find((s) => s.n > number);
  if (before) lines.splice(before.index + 1, 0, line);
  else if (after) lines.splice(after.index, 0, line);
  else if (lines.length) lines.unshift(line, "");
  else lines.push(line);
  return lines.join("\n");
}

export const extraSpins = (details, count) => [...readSpinPrizes(details).keys()].filter((n) => n > count).sort((a, b) => a - b);
export function removeExtraSpins(details, count) { return extraSpins(details, count).reduce((text, n) => setSpinPrize(text, n, ""), String(details || "")).trim(); }
export function spinMismatch(details, count) {
  const extra = extraSpins(details, count);
  return extra.length ? `Member details list a prize for Spin ${extra.join(", Spin ")}, but Number of spins is ${count}. Change one so they match.` : "";
}

export function spinSummary(group) {
  const count = Math.floor(Number(group?.spin_count) || 1);
  if (!group || count < 2) return null;
  const all = [...readSpinPrizes(group.details)].filter(([n]) => n <= count).sort((a, b) => a[0] - b[0]);
  return { title: `${count} spins · ${count} winners`, prizes: all.slice(0, CARD_LINES), more: Math.max(0, all.length - CARD_LINES) };
}

const make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
export function renderSpinSummary(box, group) {
  const s = spinSummary(group); box.hidden = !s; box.replaceChildren(); if (!s) return;
  box.append(make("strong", s.title));
  for (const [n, text] of s.prizes) { const row = make("div", null, "spin-summary-row"); row.append(make("span", "Spin " + n), make("span", text)); box.append(row); }
  if (s.more) box.append(make("div", `+ ${s.more} more in Details`, "spin-summary-more"));
}

// Prize boxes tied to a spin count input and a details field.
export function mountSpinPrizeFields({ count, details, mount, prefix }) {
  const boxes = make("div"), note = make("p", "", "small spin-prize-note"), fix = make("button", "Remove the extra spin lines", "secondary");
  note.setAttribute("role", "status"); fix.type = "button"; fix.hidden = true;
  mount.append(boxes, note, fix);
  let shown = -1, locked = false;
  const total = () => { const n = Number(count.value); return Number.isInteger(n) && n >= 1 && n <= 200 ? n : 0; };
  function check() {
    const n = total(), problem = n ? spinMismatch(details.value, n) : "";
    note.textContent = problem || (n > MAX_BOXES ? `Boxes are shown for the first ${MAX_BOXES} spins. Type the rest in member details as "Spin ${MAX_BOXES + 1}: prize".` : "");
    fix.hidden = !problem || locked;
  }
  function sync() {
    const n = total(), want = n < 2 ? 0 : Math.min(n, MAX_BOXES), prizes = readSpinPrizes(details.value);
    if (n && want !== shown) {
      boxes.replaceChildren(); shown = want;
      for (let i = 1; i <= want; i++) {
        const label = make("label", `Spin ${i} prize`), input = make("input"); input.id = `${prefix}SpinPrize${i}`; label.htmlFor = input.id;
        input.maxLength = 80; input.autocomplete = "off"; input.placeholder = "Example: 5 spots on the main group";
        input.oninput = () => { details.value = setSpinPrize(details.value, i, input.value); check(); };
        boxes.append(label, input);
      }
    }
    [...boxes.children].filter((x) => x.tagName === "INPUT").forEach((input, i) => { input.value = prizes.get(i + 1) || ""; input.disabled = locked; });
    check();
  }
  count.addEventListener("input", sync); details.addEventListener("input", sync);
  fix.onclick = () => { details.value = removeExtraSpins(details.value, total() || 1); sync(); };
  sync();
  return { sync, lock(value) { if (locked === !!value) return; locked = !!value; sync(); } };
}

// Catches a save from a page that is out of date, or whose form still holds another group's settings.
export const FORM_FIELDS = { callsign: "title", details: "details", spin_count: "number of spins", spin_pause_seconds: "spin pause", release_at: "release time", recognition_at: "recognition time", state: "status", auto_spin: "automatic recognition", is_test: "test mode", hold_minutes: "hold time", free_spots_per_member: "free spot limit", wheel_settings: "wheel settings" };
export const formSnapshot = (c) => ({ id: c.id, values: Object.fromEntries(Object.keys(FORM_FIELDS).map((k) => [k, JSON.stringify(c[k] ?? null)])) });
export const changedSince = (snapshot, fresh) => Object.keys(FORM_FIELDS).filter((k) => snapshot.values[k] !== JSON.stringify(fresh[k] ?? null)).map((k) => FORM_FIELDS[k]);

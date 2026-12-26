// Re-organizes the owner "Collections & wheel" page into tabs by MOVING the existing
// controls (all element ids stay the same, so the existing save/load code keeps working).
const BASICS = ["title", "status", "prizes", "details", "pin", "artwork"];
const SCHEDULE = ["release", "recognition", "freeSpots", "advanced"];
const WHEEL = ["holds", "spins", "rpm", "duration", "power", "idle", "auto", "refresh", "draw"];
const KEY = {
  ownerGroup: "top", editGroupTitle: "title", editReleaseTime: "release", wheelSchedule: "recognition", wheelState: "status",
  editFreeSpotLimitWrap: "freeSpots", groupDetails: "details", wheelTest: "advanced", pinCurrentCollection: "pin", featuredCollectionStatus: "pin",
  uploadArt: "artwork", saveArt: "artwork", artworkStatus: "artwork", ownerArtPreview: "artwork", ownerGroupSummary: "artwork",
  holdMinutes: "holds", spinCount: "prizes", spinPause: "spins", rpm: "rpm", duration: "duration", power: "power", idle: "idle", automatic: "auto",
  ownerRefreshWheel: "refresh", ownerDraw: "draw", saveAndComposePush: "footer", saveReleaseTime: "hide", releaseTimeSaveStatus: "hide", saveGroupTitle: "hide"
};
function keyOf(node) {
  if (node.id && KEY[node.id]) return KEY[node.id];
  if (node.tagName === "LABEL" && node.htmlFor && KEY[node.htmlFor]) return KEY[node.htmlFor];
  const inner = node.querySelector ? [...node.querySelectorAll("[id]")].map((x) => KEY[x.id]).find(Boolean) : null;
  if (inner) return inner;
  if (node.tagName === "H3" && /artwork/i.test(node.textContent)) return "artwork";
  if (node.tagName === "BUTTON" && !node.id) return "footer";
  return null;
}
export function mountCollectionTabs({ panel, $, wheelExtras = [], scheduleTop = [] }) {
  const form = $("wheelForm"), createForm = $("collectionForm");
  if (!form || !createForm || form.dataset.tabbed) return;
  form.dataset.tabbed = "1";
  const createCard = createForm.closest("details") || createForm.parentElement;
  const archiveCard = $("groupArchive").closest(".card");

  // --- New group: always a draft; details/visibility/test mode are set later on the Edit tab.
  createCard.open = true; createCard.querySelector("summary")?.setAttribute("hidden", "");
  createCard.classList.remove("collapsible-owner-form");
  $("groupState").value = "draft"; $("groupTest").checked = false; $("newGroupDetails").value = "";
  for (const id of ["groupState", "newGroupDetails", "groupTest"]) {
    const field = $(id); const label = createForm.querySelector('label[for="' + id + '"]') || field.closest("label");
    for (const n of [label, field]) if (n) n.style.display = "none";
    if (id === "newGroupDetails") { let p = field.nextElementSibling; if (p && p.tagName === "P") p.style.display = "none"; }
  }
  const createBtn = createForm.querySelector("button:not([type=button])"); if (createBtn) createBtn.textContent = "Create draft group";
  const intro = createForm.querySelector("p"); if (intro) intro.textContent = "New groups start as a draft that members cannot see. Set the details and wheel on the next tabs, then publish.";

  // --- Sort the existing wheel form into buckets.
  const buckets = {}; let last = "top";
  for (const node of [...form.children]) {
    let k = keyOf(node) || last; last = k;
    (buckets[k] ||= []).push(node);
  }
  for (const n of buckets.hide || []) n.style.display = "none";
  const mkPane = (keys) => { const d = document.createElement("div"); d.className = "collection-tab-pane"; for (const k of keys) for (const n of buckets[k] || []) d.append(n); return d; };
  const editPane = mkPane(BASICS), schedPane = mkPane(SCHEDULE), wheelPane = mkPane(WHEEL);
  const adv = document.createElement("details"); adv.style.margin = "18px 0";
  const sm = document.createElement("summary"); sm.textContent = "Advanced"; adv.append(sm);
  for (const n of [...(buckets.advanced || [])]) adv.append(n);
  schedPane.append(adv);
  const footer = document.createElement("div"); footer.className = "collection-tab-footer"; footer.style.cssText = "margin-top:22px;padding-top:14px;border-top:1px solid #405140;display:flex;gap:10px;flex-wrap:wrap";
  for (const n of buckets.footer || []) footer.append(n);
  const banner = document.createElement("p"); banner.className = "notice"; banner.hidden = true;
  banner.textContent = "This group is a draft. Members cannot see it on the Collection page until you publish it.";
  const publish = document.createElement("button"); publish.type = "button"; publish.textContent = "Publish to Collection page"; publish.hidden = true;
  const publishPush = document.createElement("button"); publishPush.type = "button"; publishPush.className = "secondary"; publishPush.textContent = "Publish & compose push"; publishPush.hidden = true;
  publish.onclick = () => { $("wheelState").value = "open"; form.requestSubmit(); };
  publishPush.onclick = () => { $("wheelState").value = "open"; $("saveAndComposePush").click(); };
  footer.prepend(publish, publishPush);
  const submit = footer.querySelector("button:not([type=button])"); if (submit) submit.textContent = "Save changes";
  if ($("saveAndComposePush")) $("saveAndComposePush").textContent = "Save & compose push";
  form.append(...(buckets.top || []), banner, editPane, schedPane, wheelPane, footer);
  // Extra owner tools that belong with the wheel (e.g. the pre-spin payment check).
  for (const n of wheelExtras) if (n) wheelPane.append(n);
  // Schedule tab: payment check sits right above the recognition time (wheel full → check payments → set time).
  for (const n of [...scheduleTop].reverse()) if (n) schedPane.prepend(n);
  // "Recognize a number now" is only a fallback if automatic recognition was left off: tuck it away.
  const drawCard = $("ownerDraw")?.closest(".card");
  if (drawCard && !drawCard.closest("details.manual-draw")) {
    const fold = document.createElement("details"); fold.className = "manual-draw"; fold.style.cssText = "margin-top:18px;border:1px solid #405140;border-radius:8px;padding:10px 12px";
    const sum = document.createElement("summary"); sum.textContent = "Manual recognition (only if automatic was left off)"; sum.style.cssText = "cursor:pointer;color:#b7c3bb;font-size:14px";
    drawCard.before(fold); fold.append(sum, drawCard); drawCard.style.marginTop = "12px";
    wheelPane.append(fold);
  }
  // Setting a recognition time turns automatic recognition on by default (it can still be unticked).
  const sched = $("wheelSchedule"), auto = $("automatic");
  if (sched && auto) { let before = sched.value; const onTime = () => { if (sched.value && sched.value !== before && !auto.checked) auto.checked = true; before = sched.value; }; sched.addEventListener("change", onTime); sched.addEventListener("input", onTime); }

  // --- Tabs
  const bar = document.createElement("div"); bar.setAttribute("role", "tablist"); bar.style.cssText = "display:flex;gap:6px;flex-wrap:nowrap;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin;margin:0 0 14px;border-bottom:1px solid #405140";
  // Tabs that apply to the picked group come first; New group and Past groups do not use the picker.
  const views = { edit: [form, editPane], schedule: [form, schedPane], wheel: [form, wheelPane], new: [createCard], past: [archiveCard] };
  const tabs = [["edit", "Edit group"], ["schedule", "Schedule & rules"], ["wheel", "Wheel settings"], ["|"], ["new", "New group"], ["past", "Past groups"]];
  const btns = new Map();
  function select(name) {
    for (const el of [createCard, form, archiveCard, editPane, schedPane, wheelPane]) el.hidden = true;
    for (const el of views[name]) el.hidden = false;
    footer.hidden = !["edit", "schedule", "wheel"].includes(name);
    for (const [k, b] of btns) { b.setAttribute("aria-selected", String(k === name)); b.style.cssText = "flex:0 0 auto;white-space:nowrap;padding:9px 14px;border:1px solid #405140;border-bottom:" + (k === name ? "2px solid #d4b466" : "1px solid #405140") + ";background:" + (k === name ? "#332a18" : "transparent") + ";color:#fff;border-radius:6px 6px 0 0;cursor:pointer"; }
    syncDraft();
  }
  for (const [k, label] of tabs) { if (k === "|") { const d = document.createElement("span"); d.className = "collection-tab-divider"; d.setAttribute("aria-hidden", "true"); d.style.cssText = "align-self:stretch;width:1px;margin:4px 8px;background:#6b7c6b"; bar.append(d); continue; } const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "tab"); b.textContent = label; b.onclick = () => select(k); btns.set(k, b); bar.append(b); }
  const st = document.createElement("style"); st.textContent = "@media (max-width:760px){.collection-tab-divider{display:none}}"; bar.append(st);
  const first = panel.querySelector(".portal-layout") || panel.firstElementChild;
  panel.insertBefore(bar, panel.firstChild);
  function syncDraft() {
    const draft = $("wheelState").value === "draft" && !form.hidden;
    banner.hidden = !draft; publish.hidden = !draft; publishPush.hidden = !draft;
  }
  form.addEventListener("change", syncDraft); setInterval(() => { if (!document.hidden && !footer.hidden) syncDraft(); }, 1500);
  window.addEventListener("gac:group-created", () => select("edit"));
  select("edit");
}

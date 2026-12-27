// Appointments ("Visit GAC").
// Member: "Appointments" tab — pick a reason, a day and an open time, add a note, and request the visit.
//   GAC approves each request. The shop address, phone, email, directions and what to bring are only sent by the
//   database for the member's own CONFIRMED upcoming visits, so nobody sees them just by requesting.
// Owner: "Appointments" page — requests to approve/decline, upcoming visits (move, cancel, done, no-show, message),
//   "Ask a member to book" and the settings (hours, visit length, notice, blackout days, contact card).
// Messages: owners get a "Request a visit" button in a member conversation that sends a "Pick a time" message + push.
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const rpc = async (client, name, args = {}) => { const { data, error } = await client.rpc(name, args); if (error) throw error; return data; };
export const REASONS = [["pickup", "Firearm pickup / transfer"], ["nfa", "NFA / suppressor paperwork"], ["other", "Other"]];
// What still has to be filled in before a visit request can be sent, or null when it is ready.
export function bookingMissing(b) {
  if (!b.reason) return { field: "reason", text: "Pick what the visit is for." };
  if (b.reason === "other" && (b.note || "").trim().length < 3) return { field: "note", text: "Tell GAC what the visit is for." };
  if (!b.day) return { field: "day", text: "Pick a day." };
  if (!b.slot) return { field: "time", text: "Pick a time." };
  return null;
}
export const reasonLabel = (r) => (REASONS.find(([k]) => k === r) || [, "Other"])[1];
const DAYS = [["1", "Monday"], ["2", "Tuesday"], ["3", "Wednesday"], ["4", "Thursday"], ["5", "Friday"], ["6", "Saturday"], ["7", "Sunday"]];
const STATUS = { requested: "Waiting for GAC to confirm", confirmed: "Confirmed", declined: "Not approved", cancelled: "Cancelled", completed: "Completed", no_show: "Missed" };

export const fmtDay = (iso, tz) => new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric" }).format(new Date(iso));
export const fmtTime = (iso, tz) => new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
export const dayKey = (iso, tz) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
export const fmtWhen = (iso, tz) => fmtDay(iso, tz) + " · " + fmtTime(iso, tz);
// Wall-clock date+time in the shop's time zone → UTC Date.
export function zonedToUtc(date, time, tz) {
  const [y, m, d] = date.split("-").map(Number), [hh, mm] = time.split(":").map(Number);
  const want = Date.UTC(y, m - 1, d, hh, mm);
  const offsetAt = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms; };
  let t = want - offsetAt(want); t = want - offsetAt(t); return new Date(t);
}
// Groups ISO slot strings into [{day, label, slots:[iso…]}] in shop time.
export function groupSlots(slots, tz) {
  const map = new Map();
  for (const s of slots || []) { const k = dayKey(s, tz); if (!map.has(k)) map.set(k, { day: k, label: fmtDay(s, tz), slots: [] }); map.get(k).slots.push(s); }
  return [...map.values()];
}
const icsStamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s) => String(s || "").replace(/[\\,;]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
export function buildIcs(appt) {
  const c = appt.contact || {};
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//GAC//Visits//EN", "BEGIN:VEVENT", "UID:" + appt.id + "@gacfirearms.com", "DTSTAMP:" + icsStamp(new Date().toISOString()),
    "DTSTART:" + icsStamp(appt.starts_at), "DTEND:" + icsStamp(appt.ends_at), "SUMMARY:" + icsText("GAC visit · " + reasonLabel(appt.reason)),
    "LOCATION:" + icsText(c.address), "DESCRIPTION:" + icsText([c.phone && "Phone: " + c.phone, c.directions, c.bring].filter(Boolean).join("\n")),
    "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}


export const to12 = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return { h: h % 12 || 12, m, pm: h >= 12 }; };
export const to24 = (h, m, pm) => String((h % 12) + (pm ? 12 : 0)).padStart(2, "0") + ":" + String(m).padStart(2, "0");
export const label12 = (hhmm) => { const t = to12(hhmm); return t.h + ":" + String(t.m).padStart(2, "0") + " " + (t.pm ? "PM" : "AM"); };
const minutesOf = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

// Native time picker (the one the phone shows) plus a clear AM / PM badge beside it. Tapping the badge flips AM/PM.
function timeControl(value, onChange) {
  const input = el("input"), badge = el("button", null, "ap-ampm-badge"); input.type = "time"; input.step = 900; input.value = value; badge.type = "button";
  const paint = () => { const pm = Number((input.value || "00:00").split(":")[0]) >= 12; badge.dataset.pm = String(pm); badge.textContent = pm ? "PM" : "AM"; badge.setAttribute("aria-label", (pm ? "PM" : "AM") + " — tap to switch"); };
  input.addEventListener("input", () => { paint(); onChange(); }); input.addEventListener("change", () => { paint(); onChange(); });
  badge.onclick = () => { const [h, m] = (input.value || "00:00").split(":").map(Number); input.value = String((h + 12) % 24).padStart(2, "0") + ":" + String(m).padStart(2, "0"); paint(); onChange(); };
  paint();
  return { parts: [input, badge], get: () => input.value, set(v) { input.value = v; paint(); } };
}

// Weekly hours editor with Copy / Paste (e.g. copy Monday, paste to Mon–Fri).
function hoursEditor(s) {
  const wrap = el("div", null, "ap-hours"), clipBar = el("div", null, "ap-clip"); clipBar.hidden = true;
  const rows = new Map(); let clip = null;
  const slotLen = () => (Number(s.slot_minutes) || 30) + (Number(s.buffer_minutes) || 0);
  const showClip = () => {
    clipBar.replaceChildren(); clipBar.hidden = !clip; if (!clip) return;
    clipBar.append(el("span", "Copied " + clip.name + (clip.open ? " · " + label12(clip.from) + " – " + label12(clip.to) : " · Closed"), "ap-sub"));
    const btn = (label, days) => { const b = el("button", label); b.type = "button"; b.onclick = () => { for (const d of days) rows.get(d).paste(clip); }; clipBar.append(b); };
    btn("Paste to Mon–Fri", ["1", "2", "3", "4", "5"]); btn("Paste to every day", ["1", "2", "3", "4", "5", "6", "7"]);
    const x = el("button", "Done", "secondary"); x.type = "button"; x.onclick = () => { clip = null; showClip(); for (const r of rows.values()) r.refresh(); }; clipBar.append(x);
    for (const r of rows.values()) r.refresh();
  };
  for (const [d, name] of DAYS) {
    const r = (s.weekly?.[d] || [])[0], box = el("div", null, "ap-day-row"); box.dataset.day = d;
    const top = el("div", null, "ap-day-top"), lab = el("label"), open = el("input"); open.type = "checkbox"; open.checked = !!r;
    lab.append(open, document.createTextNode(name)); const sum = el("span", "", "ap-day-sum");
    const copy = el("button", "Copy", "secondary"), paste = el("button", "Paste here", "secondary"); copy.type = paste.type = "button";
    top.append(lab, sum, copy, paste);
    const update = () => {
      box.classList.toggle("closed", !open.checked); lines.style.display = open.checked ? "grid" : "none";
      if (!open.checked) { sum.textContent = "Closed"; sum.classList.remove("bad"); return; }
      const a = from.get(), b = to.get(), mins = minutesOf(b) - minutesOf(a);
      if (mins <= 0) { sum.textContent = "Closes before it opens — check AM / PM"; sum.classList.add("bad"); return; }
      sum.classList.remove("bad"); const n = Math.floor((mins + (Number(s.buffer_minutes) || 0)) / slotLen());
      sum.textContent = label12(a) + " – " + label12(b) + " · " + n + " visit" + (n === 1 ? "" : "s");
    };
    const from = timeControl(r?.[0] || "10:00", update), to = timeControl(r?.[1] || "17:00", update);
    const lines = el("div"); lines.style.cssText = "display:grid;gap:6px";
    const l1 = el("div", null, "ap-tline"), l2 = el("div", null, "ap-tline");
    l1.append(el("span", "Opens"), ...from.parts); l2.append(el("span", "Closes"), ...to.parts);
    lines.append(l1, l2); box.append(top, lines); wrap.append(box);
    open.onchange = update;
    copy.onclick = () => { clip = { name, open: open.checked, from: from.get(), to: to.get() }; showClip(); };
    paste.onclick = () => rows.get(d).paste(clip);
    rows.set(d, { paste(c) { if (!c) return; open.checked = c.open; from.set(c.from); to.set(c.to); update(); }, refresh() { paste.hidden = !clip; copy.hidden = !!clip; }, value: () => (open.checked ? [[from.get(), to.get()]] : []) });
    rows.get(d).refresh(); update();
  }
  wrap.prepend(clipBar);
  return { el: wrap, value: () => Object.fromEntries([...rows].map(([d, r]) => [d, r.value()])) };
}

// Owner home-screen reminder: confirmed visits in the next 7 days (soonest first) plus requests waiting.
export function upcomingForBanner(list, now = Date.now()) {
  const soon = (list || []).filter((a) => a.status === "confirmed" && new Date(a.ends_at).getTime() > now && new Date(a.starts_at).getTime() < now + 7 * 864e5)
    .sort((x, y) => new Date(x.starts_at) - new Date(y.starts_at));
  return { soon, waiting: (list || []).filter((a) => a.status === "requested").length };
}
export function relativeDay(iso, tz, now = Date.now()) {
  const d = dayKey(iso, tz), today = dayKey(new Date(now).toISOString(), tz), tom = dayKey(new Date(now + 864e5).toISOString(), tz);
  return d === today ? "Today" : d === tom ? "Tomorrow" : fmtDay(iso, tz);
}
export function countdown(iso, now = Date.now()) {
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (mins <= 0) return "now";
  if (mins < 60) return "in " + mins + " min";
  if (mins < 24 * 60) { const h = Math.floor(mins / 60), m = mins % 60; return "in " + h + " hr" + (m ? " " + m + " min" : ""); }
  return "";
}

const STYLE = `.ap-card{border:1px solid #35473b;border-radius:12px;padding:14px;margin:10px 0;display:grid;gap:6px}.ap-card.ok{border-color:#86b495}.ap-card.wait{border-color:#d6ab62}
.ap-when{font-size:18px;font-weight:700;color:#f1ead6}.ap-sub{font-size:13px;color:#b7c3bb;overflow-wrap:anywhere}.ap-pill{justify-self:start;font-size:12px;padding:2px 9px;border-radius:999px;border:1px solid #485c4c;color:#d5e3c9}
.ap-pill[data-s=confirmed]{border-color:#86b495;color:#bfe3c8}.ap-pill[data-s=requested]{border-color:#d6ab62;color:#ffe1a6}.ap-pill[data-s=declined],.ap-pill[data-s=cancelled],.ap-pill[data-s=no_show]{border-color:#8a5a52;color:#f0c3b8}
.ap-actions{display:flex;gap:8px;flex-wrap:wrap}.ap-actions button,.ap-actions a{margin:0;min-height:38px;padding:8px 14px}.ap-contact{background:#18221c;border-radius:10px;padding:12px;display:grid;gap:6px}.ap-contact a{color:#e8cf8c}
.ap-reasons{display:grid;gap:6px}.ap-reasons button{margin:0;display:flex;align-items:center;gap:10px;width:100%;min-height:40px;padding:6px 12px;text-align:left;font-size:15px;font-weight:700;color:#f1ead6;background:#1d1a10;border:1px solid #a88a48;border-radius:9px}
.ap-reasons .ap-radio{flex:0 0 auto;display:grid;place-items:center;width:18px;height:18px;box-sizing:border-box;border:2px solid #d4b466;border-radius:50%;font-size:12px;line-height:1}
.ap-reasons.chosen button[aria-checked=false]{background:#18221c;border-color:#485c4c;color:#d5e3c9}.ap-reasons.chosen button[aria-checked=false] .ap-radio{border-color:#7f9485}
.ap-reasons button[aria-checked=true]{background:#d4b466;border-color:#f3d98f;color:#1a1508}.ap-reasons button[aria-checked=true] .ap-radio{background:#1a1508;border-color:#1a1508;color:#f3d98f}
.ap-send{display:flex;align-items:center;justify-content:center;flex:1 1 100%;min-height:46px!important;font-size:16px;font-weight:700;border-radius:9px;background:#1d1a10;border:1px solid #a88a48;color:#f1ead6}
.ap-send.ready{background:#d4b466;border-color:#f3d98f;color:#1a1508;animation:apSendGlow 1.8s ease-in-out infinite}@keyframes apSendGlow{0%,100%{box-shadow:0 0 0 0 rgba(243,217,143,.55)}50%{box-shadow:0 0 0 6px rgba(243,217,143,.12)}}@media(prefers-reduced-motion:reduce){.ap-send.ready{animation:none;box-shadow:0 0 0 4px rgba(243,217,143,.25)}}
.ap-need{display:inline-block;margin-left:8px;padding:2px 9px;border-radius:999px;background:#d4b466;color:#1a1508;font-size:12px;font-weight:700;letter-spacing:0;text-transform:none}
.ap-times button[aria-pressed=true]{background:#2a2414;border-color:#d4b466;color:#f3d98f}
.ap-times{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:6px}.ap-times button{margin:0;min-height:40px;padding:8px 0}.ap-form{display:grid;gap:10px;max-width:620px}.ap-form textarea,.ap-form input,.ap-form select{margin:0}
.ap-step{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#c6a65a;margin:6px 0 0}.ap-invite{border:1px solid #d6ab62;background:#221d10;border-radius:12px;padding:14px;display:grid;gap:8px;margin:10px 0}
.ap-hours{display:grid;gap:8px}.ap-day-row{border:1px solid #2c3a30;border-radius:10px;padding:10px;display:grid;gap:8px}.ap-day-row.closed{opacity:.7}
.ap-day-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ap-day-top label{display:flex;align-items:center;gap:8px;font-weight:700;color:#f1ead6;min-width:118px}.ap-day-top label input{width:auto;margin:0}
.ap-day-sum{font-size:13px;color:#b7c3bb;flex:1;min-width:120px}.ap-day-sum.bad{color:#f0a08f}.ap-day-top button{margin:0;min-height:34px;padding:5px 11px;font-size:13px}
.ap-tline{display:grid;grid-template-columns:48px minmax(0,1fr) auto;gap:8px;align-items:center}.ap-tline>span{font-size:13px;color:#b7c3bb}.ap-tline input[type=time]{margin:0;min-width:0;width:100%;padding:8px 6px;font-size:16px}
.ap-ampm-badge{margin:0;min-height:0;padding:3px 9px;border-radius:999px;font-weight:700;font-size:12px;line-height:1.4;border:1px solid;white-space:nowrap}
.ap-ampm-badge[data-pm=false]{background:#16303d;border-color:#6fb6d9;color:#bfe6fa}.ap-ampm-badge[data-pm=true]{background:#2a2414;border-color:#d4b466;color:#f3d98f}
.ap-clip[hidden]{display:none}.ap-clip{display:flex;gap:8px;flex-wrap:wrap;align-items:center;border:1px dashed #c6a65a;border-radius:10px;padding:10px;background:#1b1810}.ap-clip button{margin:0;min-height:36px;padding:6px 12px;font-size:14px}
.ap-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 12px}.ap-tabs button{margin:0;min-height:38px;padding:8px 14px}.ap-tabs button[aria-selected=true]{background:#2a2414;border-color:#d4b466;color:#f3d98f}.ap-tabs .n{display:inline-block;min-width:18px;margin-left:6px;padding:0 6px;border-radius:9px;background:#d4b466;color:#1a1508;font-size:12px;font-weight:700}
.ap-grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}.ap-grid2 label{display:grid;gap:4px}.ap-grid2 input,.ap-grid2 textarea{margin:0}.ap-empty{color:#b7c3bb;padding:10px 0}.ap-day{margin:14px 0 2px;color:#c9dcc2;font-weight:700}
.ap-daybtn{display:flex;align-items:center;gap:10px;width:100%;margin:0;min-height:48px;text-align:left;font-size:17px}.ap-daybtn .ap-caret{margin-left:auto;color:#c6a65a}
.ap-cal{background:#0f1611;color:#f3f4ed;border:1px solid #c6a65a;border-radius:14px;padding:14px;width:min(340px,92vw)}.ap-cal::backdrop{background:rgba(0,0,0,.6)}
.ap-cal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}.ap-cal-head button{margin:0;min-height:40px;min-width:44px;padding:6px 12px;font-size:20px}.ap-cal-head strong{font-size:18px}
.ap-cal-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;text-align:center}.ap-cal-wd{font-size:12px;color:#8fa396;padding:4px 0}
.ap-cal-day{margin:0;padding:0;aspect-ratio:1;min-height:38px;border-radius:50%;background:transparent;border:1px solid transparent;color:#5c6b61;font-size:15px}
.ap-cal-day.open{color:#f3d98f;border-color:#6d5a2c;background:#1d1a10;cursor:pointer;font-weight:700}.ap-cal-day.open:hover{border-color:#d4b466}.ap-cal-day.sel{background:#d4b466;color:#1a1508;border-color:#d4b466}
.ap-cal-foot{display:flex;align-items:center;justify-content:space-between;margin-top:12px}.ap-cal-foot button{margin:0}
.ap-banner{border:2px solid #d4b466;background:linear-gradient(180deg,#2a2414,#16140c);border-radius:14px;padding:14px;margin:0 0 14px;display:grid;gap:10px;box-shadow:0 0 0 4px rgba(212,180,102,.12)}
.ap-banner-head{display:flex;align-items:center;gap:10px}.ap-banner-head strong{font-size:18px;color:#f3d98f}.ap-dot{width:10px;height:10px;border-radius:50%;background:#f3d98f;box-shadow:0 0 0 0 rgba(243,217,143,.7);animation:apPulse 1.8s infinite}
@keyframes apPulse{0%{box-shadow:0 0 0 0 rgba(243,217,143,.7)}70%{box-shadow:0 0 0 10px rgba(243,217,143,0)}100%{box-shadow:0 0 0 0 rgba(243,217,143,0)}}
.ap-brow{display:grid;gap:2px;padding:9px 11px;border-radius:10px;background:rgba(0,0,0,.25)}.ap-brow.now{outline:1px solid #f3d98f}
.ap-bline{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.ap-btime{font-weight:800;color:#f1ead6}.ap-bcount{font-size:13px;color:#1a1508;background:#f3d98f;border-radius:999px;padding:1px 8px;font-weight:700}
.ap-bwho{font-weight:700;color:#f1ead6;overflow-wrap:anywhere}.ap-bsub{font-size:13px;color:#c9c2a8;overflow-wrap:anywhere}
.ap-banner .ap-actions button{min-height:40px}.ap-wait{color:#ffe1a6;font-weight:700}
.ap-missing{outline:2px solid #e58b78;outline-offset:4px;border-radius:10px}.ap-err{border:1px solid #d2776e;background:#321916;color:#ffd0cc;border-radius:10px;padding:12px 14px;font-weight:700;margin:0}
.ap-notsent{border:1px solid #d6ab62;background:#221d10;color:#ffe1a6;border-radius:10px;padding:12px 14px;font-weight:700;margin:0}
.ap-sent{border:1px solid #86b495;background:#14311c;color:#dff5d5;border-radius:12px;padding:14px;margin:10px 0;display:grid;gap:4px}.ap-sent strong{font-size:18px}
.msg-visit-btn{margin:0 0 0 auto;min-height:34px;padding:6px 12px;font-size:13px}
`;

export function mountAppointments({ client, addPanel, addAdmin, action, status, getMembers = () => [], onMemberCount = () => {}, onOwnerCount = () => {}, openMessages = () => {}, showMember = () => {}, bannerHost = null, openOwner = () => {} }) {
  if (!document.getElementById("apStyle")) { const s = el("style", STYLE); s.id = "apStyle"; document.head.append(s); }
  let owner = false, signedIn = false, mine = null, slotsData = null, book = null, sent = null, ownerList = [], settings = null, ownerTab = "requests";

  // ---------------- Member ----------------
  const mp = addPanel("appointments", "Appointments", '<div class="card"><h2>Visit GAC</h2><p class="small">Need to pick up a firearm or handle paperwork in person? Request a time and GAC will confirm it. The address and contact details appear here once your visit is confirmed.</p><div id="apInvites"></div><div id="apUpcoming"></div><div id="apBook"></div><details id="apPastWrap" hidden><summary class="small" style="cursor:pointer;padding:8px 0">Past visits</summary><div id="apPast"></div></details></div>');
  const $m = (id) => mp.querySelector("#" + id);

  function contactBlock(appt, tz) {
    const c = appt.contact || {}, box = el("div", null, "ap-contact");
    if (c.address) { const a = el("a", c.address); a.href = "https://maps.google.com/?q=" + encodeURIComponent(c.address); a.target = "_blank"; a.rel = "noopener"; const line = el("div"); line.append(el("strong", "Address: "), a); box.append(line); }
    if (c.phone) { const a = el("a", c.phone); a.href = "tel:" + c.phone.replace(/[^\d+]/g, ""); const line = el("div"); line.append(el("strong", "Phone: "), a); box.append(line); }
    if (c.email) { const a = el("a", c.email); a.href = "mailto:" + c.email; const line = el("div"); line.append(el("strong", "Email: "), a); box.append(line); }
    if (c.directions) box.append(el("div", c.directions, "ap-sub"));
    if (c.bring) box.append(el("div", "What to bring: " + c.bring, "ap-sub"));
    return box;
  }
  function memberCard(a, tz, past) {
    const card = el("div", null, "ap-card" + (a.status === "confirmed" ? " ok" : a.status === "requested" ? " wait" : ""));
    const pill = el("span", STATUS[a.status] || a.status, "ap-pill"); pill.dataset.s = a.status;
    card.append(pill, el("div", fmtWhen(a.starts_at, tz), "ap-when"), el("div", reasonLabel(a.reason) + (a.note ? " · " + a.note : ""), "ap-sub"));
    if (a.owner_note) card.append(el("div", "Note from GAC: " + a.owner_note, "ap-sub"));
    if (a.contact) card.append(contactBlock(a, tz));
    if (!past) {
      const row = el("div", null, "ap-actions");
      if (a.status === "confirmed") {
        const cal = el("button", "Add to calendar", "secondary"); cal.type = "button";
        cal.onclick = () => { const url = URL.createObjectURL(new Blob([buildIcs(a)], { type: "text/calendar" })); const link = el("a"); link.href = url; link.download = "gac-visit.ics"; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); };
        row.append(cal);
      }
      if (a.status === "requested" || a.status === "confirmed") {
        const cancel = el("button", a.status === "requested" ? "Withdraw request" : "Cancel visit", "secondary"); cancel.type = "button";
        cancel.onclick = () => { if (cancel.dataset.sure !== "1") { cancel.dataset.sure = "1"; cancel.textContent = "Tap again to cancel"; return; } action(async () => { await rpc(client, "gac_cancel_my_appointment", { p_id: a.id }); status("Visit cancelled."); await loadMember(); }); };
        row.append(cancel);
      }
      if (row.children.length) card.append(row);
    }
    return card;
  }
  function renderMember() {
    const inv = $m("apInvites"), up = $m("apUpcoming"), past = $m("apPast"), bookBox = $m("apBook");
    inv.replaceChildren(); up.replaceChildren(); past.replaceChildren();
    if (!mine) return;
    const tz = mine.timezone, now = Date.now();
    for (const i of mine.invites || []) {
      const box = el("div", null, "ap-invite");
      box.append(el("strong", "GAC asked you to book a visit"), el("div", reasonLabel(i.reason), "ap-sub"));
      const row = el("div", null, "ap-actions"), go = el("button", "Pick a time"), no = el("button", "Not now", "secondary"); go.type = no.type = "button";
      go.onclick = () => openBooking(i.reason, i.id);
      no.onclick = () => action(async () => { await rpc(client, "gac_dismiss_appointment_invite", { p_id: i.id }); await loadMember(); });
      row.append(go, no); box.append(row); inv.append(box);
    }
    const list = mine.appointments || [];
    const upcoming = list.filter((a) => ["requested", "confirmed"].includes(a.status) && new Date(a.ends_at).getTime() > now).sort((x, y) => new Date(x.starts_at) - new Date(y.starts_at));
    const older = list.filter((a) => !upcoming.includes(a));
    if (upcoming.length) { up.append(el("p", "Your visits", "ap-step")); for (const a of upcoming) up.append(memberCard(a, tz, false)); }
    $m("apPastWrap").hidden = !older.length; for (const a of older) past.append(memberCard(a, tz, true));
    onMemberCount((mine.invites || []).length);
    if (!book) {
      bookBox.replaceChildren();
      if (sent) { const ok = el("div", null, "ap-sent"); ok.id = "apSent"; ok.setAttribute("role", "status"); ok.append(el("strong", "✓ Request sent"), el("span", sent), el("span", "GAC still has to confirm it. You'll see it marked Confirmed above once that's done.")); bookBox.append(ok); }
      if (!mine.enabled) bookBox.append(el("p", "Visits aren't open for booking right now. Send GAC a message if you need to come by.", "ap-empty"));
      else if (upcoming.length >= 2) bookBox.append(el("p", "You have 2 upcoming visits. Cancel one to book another.", "ap-empty"));
      else { const b = el("button", upcoming.length ? "Book another visit" : "Book a visit"); b.type = "button"; b.onclick = () => openBooking(); bookBox.append(b); }
    }
  }
  async function openBooking(reason = "", invite = null) {
    sent = null; book = { reason, invite, note: "", day: null, slot: null, error: null };
    showMember();
    await action(async () => { slotsData = await rpc(client, "gac_appointment_slots"); renderBooking(); });
    $m("apBook").scrollIntoView?.({ behavior: "smooth", block: "start" });
  }
  function renderBooking() {
    const box = $m("apBook"); box.replaceChildren(); if (!book || !slotsData) return;
    const tz = slotsData.timezone, days = groupSlots(slotsData.slots, tz);
    const form = el("div", null, "ap-form");
    const reasonStep = el("p", "1 · What is the visit for?", "ap-step"); reasonStep.id = "apReasonStep"; if (!book.reason) reasonStep.append(el("span", "Choose one", "ap-need"));
    form.append(el("h3", "Book a visit"), reasonStep);
    const reasons = el("div", null, "ap-reasons" + (book.reason ? " chosen" : "")); reasons.setAttribute("role", "radiogroup"); reasons.setAttribute("aria-labelledby", "apReasonStep");
    for (const [k, label] of REASONS) { const on = book.reason === k, b = el("button", null, "secondary"), dot = el("span", on ? "✓" : "", "ap-radio"); dot.setAttribute("aria-hidden", "true"); b.append(dot, el("span", label)); b.type = "button"; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(on)); b.onclick = () => { book.reason = k; book.error = null; renderBooking(); }; reasons.append(b); }
    const missing = book.error?.field;
    if (missing === "reason") reasons.classList.add("ap-missing");
    form.append(reasons);
    const note = el("textarea"); note.rows = 2; note.maxLength = 500; note.id = "apNote"; note.value = book.note;
    note.placeholder = book.reason === "other" ? "Tell GAC what the visit is for (required)" : "Anything GAC should know? (optional)";
    note.oninput = () => { const was = !bookingMissing(book); book.note = note.value; if (was !== !bookingMissing(book)) { const at = note.selectionStart; renderBooking(); const n = $m("apNote"); n.focus({ preventScroll: true }); n.setSelectionRange(at, at); } };
    if (missing === "note") note.classList.add("ap-missing");
    form.append(note, el("p", "2 · Pick a day", "ap-step"));
    if (!days.length) form.append(el("p", "No open times right now. Check back soon or message GAC.", "ap-empty"));
    else {
      if (book.day && !days.some((d) => d.day === book.day)) { book.day = null; book.slot = null; }
      const chosen = days.find((d) => d.day === book.day);
      const pick = el("button", null, "secondary ap-daybtn"); pick.type = "button"; pick.id = "apDayBtn"; if (missing === "day") pick.classList.add("ap-missing");
      pick.append(el("span", "📅", "ap-cal-ico"), el("span", chosen ? new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(chosen.day + "T12:00:00Z")) : "Choose a day"), el("span", "▾", "ap-caret"));
      // Always fetch fresh open times before showing the calendar, so newly blocked or booked days never appear.
      pick.onclick = () => action(async () => {
        slotsData = await rpc(client, "gac_appointment_slots");
        const fresh = groupSlots(slotsData.slots, slotsData.timezone);
        if (!fresh.length) { renderBooking(); throw Error("No open times right now. Check back soon or message GAC."); }
        if (book.day && !fresh.some((d) => d.day === book.day)) { book.day = null; book.slot = null; renderBooking(); }
        openCalendar(fresh, book.day, (day) => { book.day = day; book.slot = null; book.error = null; renderBooking(); });
      });
      form.append(pick, el("p", days.length + " day" + (days.length === 1 ? "" : "s") + " with open times · next: " + days[0].label, "ap-sub"));
      if (chosen) {
        form.append(el("p", "3 · Pick a time (" + (slotsData.slot_minutes || 30) + " minutes)", "ap-step"));
        const times = el("div", null, "ap-times" + (missing === "time" ? " ap-missing" : ""));
        for (const s of chosen.slots) { const b = el("button", fmtTime(s, tz), "secondary"); b.type = "button"; b.setAttribute("aria-pressed", String(book.slot === s)); b.onclick = () => { book.slot = s; book.error = null; renderBooking(); }; times.append(b); }
      form.append(times);
      }
    }
    const row = el("div", null, "ap-actions"), send = el("button", book.slot ? "Request " + fmtWhen(book.slot, tz) : "Request this visit"), back = el("button", "Cancel", "secondary");
    send.type = back.type = "button"; send.id = "apSend";
    const ready = !bookingMissing(book); send.className = "ap-send" + (ready ? " ready" : "");
    const sendStep = el("p", "Last step · Send your request", "ap-step"); if (ready) sendStep.append(el("span", "Tap to send", "ap-need")); form.append(sendStep);
    // Problems show right above this button: the page-wide status line is at the top, out of sight on a phone.
    const showError = (error) => { if (!book) return; book.error = error; renderBooking(); $m("apError")?.scrollIntoView?.({ behavior: "smooth", block: "center" }); };
    send.onclick = () => {
      const gap = bookingMissing(book); if (gap) { showError(gap); return; }
      book.error = null;
      return action(async () => {
        const when = fmtWhen(book.slot, tz);
        try { await rpc(client, "gac_request_appointment", { p_starts_at: book.slot, p_reason: book.reason, p_note: book.note, p_invite: book.invite }); }
        catch (e) { slotsData = await rpc(client, "gac_appointment_slots").catch(() => slotsData); book.slot = null; showError({ field: "", text: "Not sent. " + (e.message || "Please try again.") }); throw e; }
        book = null; sent = when; status("Visit requested. GAC will confirm it and you'll get a notification.");
        await loadMember().catch(() => renderMember());
        $m("apSent")?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      });
    };
    back.onclick = () => { book = null; renderMember(); };
    if (book.error) { const err = el("p", book.error.text, "ap-err"); err.id = "apError"; err.setAttribute("role", "alert"); form.append(err); }
    else if (book.slot) { const hint = el("p", "Not sent yet: tap Request to finish.", "ap-notsent"); hint.id = "apNotSent"; hint.setAttribute("role", "status"); form.append(hint); }
    row.append(send, back); form.append(row, el("p", "You'll see the address and contact details after GAC confirms.", "ap-sub"));
    box.append(form);
  }

  // Pop-up month calendar: only days with open times can be tapped.
  function openCalendar(days, selected, onPick) {
    const open = new Map(days.map((d) => [d.day, d.slots.length]));
    const first = days[0].day, last = days[days.length - 1].day;
    let view = (selected || first).slice(0, 7);
    let dlg = document.getElementById("apCalendar");
    if (!dlg) { dlg = el("dialog", null, "ap-cal"); dlg.id = "apCalendar"; dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); document.body.append(dlg); }
    const shift = (ym, n) => { const [y, m] = ym.split("-").map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
    const draw = () => {
      dlg.replaceChildren();
      const [y, m] = view.split("-").map(Number), head = el("div", null, "ap-cal-head");
      const prev = el("button", "‹", "secondary"), next = el("button", "›", "secondary"); prev.type = next.type = "button";
      prev.setAttribute("aria-label", "Previous month"); next.setAttribute("aria-label", "Next month");
      const canPrev = view > first.slice(0, 7), canNext = view < last.slice(0, 7);
      prev.style.visibility = canPrev ? "" : "hidden"; next.style.visibility = canNext ? "" : "hidden";
      prev.onclick = () => { view = shift(view, -1); draw(); }; next.onclick = () => { view = shift(view, 1); draw(); };
      head.append(prev, el("strong", new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, 1)))), next);
      const grid = el("div", null, "ap-cal-grid");
      for (const w of ["S", "M", "T", "W", "T", "F", "S"]) grid.append(el("span", w, "ap-cal-wd"));
      const startDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), count = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (let i = 0; i < startDow; i++) grid.append(el("span"));
      for (let d = 1; d <= count; d++) {
        const key = view + "-" + String(d).padStart(2, "0"), n = open.get(key), b = el("button", String(d), "ap-cal-day"); b.type = "button";
        if (n) { b.classList.add("open"); b.title = n + " open time" + (n === 1 ? "" : "s"); b.onclick = () => { dlg.close(); onPick(key); }; }
        else { b.setAttribute("aria-disabled", "true"); b.tabIndex = -1; }
        if (key === selected) b.classList.add("sel");
        grid.append(b);
      }
      const foot = el("div", null, "ap-cal-foot"), close = el("button", "Close", "secondary"); close.type = "button"; close.onclick = () => dlg.close();
      foot.append(el("span", "Gold days have open times", "ap-sub"), close);
      dlg.append(head, grid, foot);
    };
    draw(); if (!dlg.open) dlg.showModal?.() ?? dlg.setAttribute("open", "");
  }
  async function refreshBookingSlots() { if (!book) return; slotsData = await rpc(client, "gac_appointment_slots").catch(() => slotsData); renderBooking(); }
  async function loadMember() { mine = await rpc(client, "gac_my_appointments"); renderMember(); if (book) renderBooking(); if (!owner) { renderBanner(); startBannerClock(); } }

  // ---------------- Owner ----------------
  const op = addAdmin("appointments", "Appointments", '<div class="card"><h2>Appointments</h2><p class="small">Members request a time; you confirm each one. They only see your address and contact details after you confirm.</p><div class="ap-tabs" role="tablist" id="apoTabs"></div><div id="apoBody"></div></div>');
  const $o = (id) => op.querySelector("#" + id);
  const TABS = [["requests", "Requests"], ["upcoming", "Upcoming"], ["ask", "Ask a member"], ["settings", "Settings"]];
  function renderTabs() {
    const t = $o("apoTabs"); t.replaceChildren();
    const waiting = ownerList.filter((a) => a.status === "requested").length;
    for (const [k, label] of TABS) {
      const b = el("button", label, "secondary"); b.type = "button"; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(ownerTab === k)); b.dataset.tab = k;
      if (k === "requests" && waiting) b.append(el("span", String(waiting), "n"));
      b.onclick = () => { ownerTab = k; renderOwner(); }; t.append(b);
    }
  }
  function ownerCard(a, tz) {
    const card = el("div", null, "ap-card" + (a.status === "requested" ? " wait" : a.status === "confirmed" ? " ok" : ""));
    const pill = el("span", a.status === "requested" ? "Needs your OK" : STATUS[a.status], "ap-pill"); pill.dataset.s = a.status;
    card.append(pill, el("div", fmtWhen(a.starts_at, tz), "ap-when"), el("div", a.callsign + (a.full_name ? " · " + a.full_name : "") + (a.phone ? " · " + a.phone : ""), "ap-sub"), el("div", reasonLabel(a.reason) + (a.note ? " — " + a.note : ""), "ap-sub"));
    const note = el("input"); note.placeholder = "Optional note to the member"; note.maxLength = 300; note.style.margin = "0";
    const row = el("div", null, "ap-actions");
    const btn = (label, fn, cls = "secondary") => { const b = el("button", label, cls); b.type = "button"; b.onclick = () => action(fn); row.append(b); return b; };
    const decide = (act, msg) => async () => { await rpc(client, "gac_owner_decide_appointment", { p_id: a.id, p_action: act, p_note: note.value }); status(msg); await loadOwner(); };
    if (a.status === "requested") { btn("Confirm", decide("confirm", "Visit confirmed. " + a.callsign + " can now see your address."), ""); btn("Decline", decide("decline", "Request declined.")); }
    if (a.status === "confirmed") {
      const started = new Date(a.starts_at).getTime() <= Date.now();
      if (started) { btn("Done", decide("completed", "Marked as done."), ""); btn("No-show", decide("no_show", "Marked as a no-show.")); }
    }
    if (a.status === "requested" || a.status === "confirmed") {
      const move = el("button", "Move", "secondary"); move.type = "button";
      move.onclick = () => {
        if (card.querySelector(".ap-move")) return;
        const box = el("div", null, "ap-actions ap-move"), d = el("input"), t = el("input"), go = el("button", "Move & confirm");
        d.type = "date"; t.type = "time"; t.step = 900; go.type = "button"; d.value = dayKey(a.starts_at, tz); t.value = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(a.starts_at));
        d.style.margin = t.style.margin = "0";
        go.onclick = () => action(async () => { if (!d.value || !t.value) throw Error("Pick a date and time"); await rpc(client, "gac_owner_reschedule_appointment", { p_id: a.id, p_starts_at: zonedToUtc(d.value, t.value, tz).toISOString(), p_note: note.value }); status("Visit moved. " + a.callsign + " was notified."); await loadOwner(); });
        box.append(d, t, go); card.append(box);
      };
      row.append(move);
      if (a.status === "confirmed") { const cancel = btn("Cancel visit", async () => {
        if (cancel.dataset.sure !== "1") { cancel.dataset.sure = "1"; cancel.textContent = "Tap again to cancel"; return; }
        await decide("cancel", "Visit cancelled. " + a.callsign + " was notified.")();
      }); }
    }
    btn("Message", async () => openMessages(a.member_id));
    if (a.status === "requested" || a.status === "confirmed") card.append(note);
    card.append(row);
    return card;
  }
  function renderOwner() {
    renderTabs();
    const body = $o("apoBody"); body.replaceChildren(); if (!settings) return;
    const tz = settings.timezone;
    if (!settings.enabled && ownerTab !== "settings") { const warn = el("div", null, "ap-invite"); warn.append(el("strong", "Bookings are off"), el("div", "Members can't request visits until you add your address and turn bookings on in Settings.", "ap-sub")); body.append(warn); }
    if (ownerTab === "requests") {
      const reqs = ownerList.filter((a) => a.status === "requested").sort((x, y) => new Date(x.starts_at) - new Date(y.starts_at));
      if (!reqs.length) body.append(el("p", "No visit requests waiting.", "ap-empty"));
      for (const a of reqs) body.append(ownerCard(a, tz));
    } else if (ownerTab === "upcoming") {
      const now = Date.now(), up = ownerList.filter((a) => a.status === "confirmed").sort((x, y) => new Date(x.starts_at) - new Date(y.starts_at));
      if (!up.length) body.append(el("p", "No confirmed visits coming up.", "ap-empty"));
      let last = "";
      for (const a of up) { const k = fmtDay(a.starts_at, tz); if (k !== last) { body.append(el("div", (new Date(a.ends_at).getTime() < now ? "Earlier · " : "") + k, "ap-day")); last = k; } body.append(ownerCard(a, tz)); }
      const hist = ownerList.filter((a) => !["requested", "confirmed"].includes(a.status)).sort((x, y) => new Date(y.starts_at) - new Date(x.starts_at));
      if (hist.length) { const d = el("details"); d.append(el("summary", "Recent history (" + hist.length + ")")); d.querySelector("summary").style.cssText = "cursor:pointer;color:#b7c3bb;padding:10px 0"; for (const a of hist) d.append(ownerCard(a, tz)); body.append(d); }
    } else if (ownerTab === "ask") body.append(askForm());
    else body.append(settingsForm());
  }
  function askForm(preset = null) {
    const form = el("div", null, "ap-form");
    form.append(el("p", "Send a member a “Pick a time” message and a push notification. Their visit still comes to you to confirm.", "ap-sub"));
    const search = el("input"); search.type = "search"; search.placeholder = "Search callsign or name…"; search.id = "apoAskSearch";
    const pick = el("select"); pick.id = "apoAskMember"; const reason = el("select"); reason.id = "apoAskReason";
    for (const [k, l] of REASONS) reason.append(new Option(l, k));
    const fill = () => { const q = search.value.trim().toLowerCase(); pick.replaceChildren(new Option("Choose a member", "")); for (const m of getMembers().filter((m) => m.status === "active" && (!q || (m.callsign + " " + (m.full_name || "")).toLowerCase().includes(q))).slice(0, 50)) pick.append(new Option(m.callsign + (m.full_name ? " · " + m.full_name : ""), m.user_id)); if (preset) pick.value = preset; };
    search.oninput = fill; fill();
    const send = el("button", "Send visit request"); send.type = "button";
    send.onclick = () => action(async () => { if (!pick.value) throw Error("Choose a member"); await rpc(client, "gac_owner_invite_appointment", { p_member: pick.value, p_reason: reason.value }); status("Visit request sent."); });
    form.append(search, pick, reason, send); return form;
  }
  function settingsForm() {
    const s = settings, form = el("div", null, "ap-form");
    const on = el("label", null, "check"); const onBox = el("input"); onBox.type = "checkbox"; onBox.id = "apoEnabled"; onBox.checked = !!s.enabled; on.append(onBox, document.createTextNode(" Members can request visits"));
    form.append(on, el("p", "Contact card (shown only after you confirm)", "ap-step"));
    const grid = el("div", null, "ap-grid2"); const field = (label, key, type = "input") => { const l = el("label", label); const i = el(type === "textarea" ? "textarea" : "input"); if (type === "textarea") i.rows = 2; else i.type = type; i.value = s[key] ?? ""; i.dataset.key = key; l.append(i); grid.append(l); return i; };
    field("Address", "address"); field("Phone", "phone", "tel"); field("Email", "email", "email"); field("Directions / parking", "directions", "textarea"); field("What to bring", "bring_note", "textarea");
    form.append(grid, el("p", "Open hours (" + ({ "America/New_York": "Eastern", "America/Chicago": "Central", "America/Denver": "Mountain", "America/Los_Angeles": "Pacific" }[s.timezone] || s.timezone) + " time)", "ap-step"));
    const hours = hoursEditor(s);
    form.append(hours.el, el("p", "Booking rules", "ap-step"));
    const rules = el("div", null, "ap-grid2");
    const num = (label, key, min, max) => { const l = el("label", label); const i = el("input"); i.type = "number"; i.min = min; i.max = max; i.value = s[key]; i.dataset.key = key; l.append(i); rules.append(l); return i; };
    num("Visit length (minutes)", "slot_minutes", 10, 240); num("Break between visits (minutes)", "buffer_minutes", 0, 120); num("Minimum notice (hours)", "min_notice_hours", 0, 336); num("How far ahead (days)", "max_days_ahead", 1, 120); num("Member can cancel until (hours before)", "cancel_cutoff_hours", 0, 168);
    form.append(rules);
    const save = el("button", "Save appointment settings"); save.type = "button"; save.id = "apoSave";
    save.onclick = () => action(async () => {
      const p = { enabled: onBox.checked, weekly: {} };
      for (const i of form.querySelectorAll("[data-key]")) p[i.dataset.key] = i.type === "number" ? Number(i.value) : i.value.trim();
      p.weekly = hours.value();
      for (const [d, r] of Object.entries(p.weekly)) if (r.length && r[0][0] >= r[0][1]) throw Error(DAYS.find(([k]) => k === d)[1] + ": closing time must be after opening time.");
      await rpc(client, "gac_owner_save_appointment_settings", { p }); status("Appointment settings saved."); await loadOwner(); await loadMember().catch(() => {}); await refreshBookingSlots();
    });
    form.append(save, el("p", "Days off", "ap-step"));
    const offRow = el("div", null, "ap-actions"), offDay = el("input"), offNote = el("input"), add = el("button", "Block day", "secondary");
    offDay.type = "date"; offNote.placeholder = "Note (optional)"; offDay.style.margin = offNote.style.margin = "0"; add.type = "button";
    add.onclick = () => action(async () => { if (!offDay.value) throw Error("Pick a date"); await rpc(client, "gac_owner_set_blackout", { p_day: offDay.value, p_note: offNote.value, p_blocked: true }); await loadOwner(); await refreshBookingSlots(); });
    offRow.append(offDay, offNote, add); form.append(offRow);
    for (const b of s.blackouts || []) { const r = el("div", null, "ap-actions"); const x = el("button", "Remove", "secondary"); x.type = "button"; x.onclick = () => action(async () => { await rpc(client, "gac_owner_set_blackout", { p_day: b.day, p_note: "", p_blocked: false }); await loadOwner(); await refreshBookingSlots(); }); r.append(el("span", b.day + (b.note ? " · " + b.note : ""), "ap-sub"), x); form.append(r); }
    return form;
  }

  // ---------------- Owner home-screen reminder ----------------
  let bannerEl = null, bannerTimer = null;
  function renderBanner() {
    if (!bannerHost) return;
    if (!bannerEl) { bannerEl = el("section", null, "ap-banner"); bannerEl.id = "ownerVisitBanner"; bannerEl.setAttribute("aria-live", "polite"); bannerHost.prepend(bannerEl); }
    if (!owner) { renderMemberBanner(); return; }
    const { soon, waiting } = upcomingForBanner(ownerList), tz = settings?.timezone || "America/New_York";
    bannerEl.hidden = !owner || (!soon.length && !waiting); bannerEl.replaceChildren(); if (bannerEl.hidden) return;
    const head = el("div", null, "ap-banner-head");
    head.append(el("span", null, "ap-dot"), el("strong", soon.length ? (soon.length === 1 ? "1 upcoming visit" : soon.length + " upcoming visits") : "Visit requests"));
    bannerEl.append(head);
    for (const a of soon.slice(0, 3)) {
      const cd = countdown(a.starts_at), row = el("div", null, "ap-brow" + (cd && !/hr/.test(cd) ? " now" : ""));
      const line = el("div", null, "ap-bline"); line.append(el("span", relativeDay(a.starts_at, tz) + " · " + fmtTime(a.starts_at, tz), "ap-btime")); if (cd) line.append(el("span", cd, "ap-bcount"));
      row.append(line, el("span", a.callsign + (a.full_name ? " · " + a.full_name : ""), "ap-bwho"), el("span", reasonLabel(a.reason) + (a.note ? " — " + a.note : ""), "ap-bsub"));
      bannerEl.append(row);
    }
    if (soon.length > 3) bannerEl.append(el("div", "+ " + (soon.length - 3) + " more this week", "ap-sub"));
    if (waiting) bannerEl.append(el("div", waiting + (waiting === 1 ? " visit request is" : " visit requests are") + " waiting for your OK", "ap-wait"));
    const row = el("div", null, "ap-actions"), go = el("button", waiting ? "Review requests" : "Open appointments"); go.type = "button";
    go.onclick = () => { ownerTab = waiting ? "requests" : "upcoming"; renderOwner(); openOwner(); };
    row.append(go); bannerEl.append(row);
  }
  // Member version: only their own confirmed visit(s) in the next 7 days, with a countdown.
  function renderMemberBanner() {
    const soon = upcomingForBanner(mine?.appointments).soon, tz = mine?.timezone || "America/New_York";
    bannerEl.hidden = owner || !signedIn || !soon.length; bannerEl.replaceChildren(); if (bannerEl.hidden) return;
    const head = el("div", null, "ap-banner-head");
    head.append(el("span", null, "ap-dot"), el("strong", soon.length === 1 ? "Your upcoming visit" : soon.length + " upcoming visits"));
    bannerEl.append(head);
    for (const a of soon.slice(0, 2)) {
      const cd = countdown(a.starts_at), row = el("div", null, "ap-brow" + (cd && !/hr/.test(cd) ? " now" : ""));
      const line = el("div", null, "ap-bline"); line.append(el("span", relativeDay(a.starts_at, tz) + " · " + fmtTime(a.starts_at, tz), "ap-btime")); if (cd) line.append(el("span", cd, "ap-bcount"));
      row.append(line, el("span", "Visit to GAC · " + reasonLabel(a.reason), "ap-bwho"), el("span", "Address, directions and what to bring are in Appointments.", "ap-bsub"));
      bannerEl.append(row);
    }
    const row = el("div", null, "ap-actions"), go = el("button", soon.length === 1 ? "Open my visit" : "Open my visits"); go.type = "button";
    go.onclick = () => { showMember(); setTimeout(() => $m("apUpcoming")?.scrollIntoView?.({ behavior: "smooth", block: "start" }), 120); };
    row.append(go); bannerEl.append(row);
  }
  function startBannerClock() { if (bannerTimer) return; bannerTimer = setInterval(() => { if (!signedIn) return; renderBanner(); if (Date.now() % (5 * 60000) < 60000) (owner ? loadOwner() : loadMember()).catch(() => {}); }, 60000); }
  async function loadOwner() {
    [settings, ownerList] = await Promise.all([rpc(client, "gac_owner_appointment_settings"), rpc(client, "gac_owner_appointments")]);
    onOwnerCount(ownerList.filter((a) => a.status === "requested").length);
    renderOwner(); renderBanner(); startBannerClock();
  }

  // ---------------- Messages: "Request a visit" ----------------
  let visitBtn = null;
  function mountMessageButton() {
    const head = document.querySelector(".msg-chat-head"), title = document.getElementById("messageTitle");
    if (!head || !title || visitBtn) return;
    visitBtn = el("button", "Request a visit", "secondary msg-visit-btn"); visitBtn.type = "button"; visitBtn.id = "messageVisitRequest"; visitBtn.hidden = true;
    head.append(visitBtn);
    const who = () => getMembers().find((m) => m.callsign === title.textContent);
    const update = () => { visitBtn.hidden = !owner || !who(); };
    new MutationObserver(update).observe(title, { childList: true, characterData: true, subtree: true });
    visitBtn.onclick = () => {
      const m = who(); if (!m) return;
      if (head.parentElement.querySelector(".ap-msg-ask")) return;
      const box = el("div", null, "ap-actions ap-msg-ask"); box.style.cssText = "padding:8px 12px;border-bottom:1px solid #35473b";
      const reason = el("select"); reason.style.margin = "0"; for (const [k, l] of REASONS) reason.append(new Option(l, k));
      const go = el("button", "Send “Pick a time”"), x = el("button", "Close", "secondary"); go.type = x.type = "button";
      go.onclick = () => action(async () => { await rpc(client, "gac_owner_invite_appointment", { p_member: m.user_id, p_reason: reason.value }); box.remove(); status("Visit request sent to " + m.callsign + "."); });
      x.onclick = () => box.remove();
      box.append(reason, go, x); head.after(box);
    };
    update();
  }

  mountMessageButton();

  return {
    async sync(isOwner, isSignedIn = true) {
      owner = !!isOwner; signedIn = !!isSignedIn; mountMessageButton(); if (visitBtn) visitBtn.hidden = !owner || visitBtn.hidden;
      if (!signedIn) return;
      await loadMember().catch(() => {});
      if (owner) await loadOwner();
    },
    refresh() { return Promise.all([signedIn ? loadMember() : null, owner ? loadOwner() : null]); },
    openBooking,
    clear() { owner = false; signedIn = false; mine = null; slotsData = null; book = null; ownerList = []; settings = null; $m("apInvites").replaceChildren(); $m("apUpcoming").replaceChildren(); $m("apBook").replaceChildren(); $m("apPast").replaceChildren(); $o("apoBody").replaceChildren(); if (visitBtn) visitBtn.hidden = true; if (bannerEl) bannerEl.hidden = true; if (bannerTimer) { clearInterval(bannerTimer); bannerTimer = null; } onMemberCount(0); onOwnerCount(0); },
  };
}

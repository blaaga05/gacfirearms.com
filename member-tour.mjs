// New-member guided tour. Runs once after a brand-new member's first sign-in (gac_profiles.tour_seen_at is null),
// spotlights each part of the member area, and ends at How It Works. Anyone can replay it from How It Works.
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };

const isIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const fromHomeScreen = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const iphoneSetup = () => isIphone() && !fromHomeScreen();
function notifyText(shown) {
  if (iphoneSetup()) return "Never miss a new group — be the first to know. On iPhone, GAC alerts only work from the GAC icon on your Home Screen (iOS 16.4 or later):\n1. In Safari, tap Share → Add to Home Screen.\n2. Open GAC from the new Home Screen icon and sign in.\n3. Tap Turn on notifications and choose Allow.";
  if (!shown) return ("Notification" in window && Notification.permission === "granted") ? "Never miss a new group — be the first to know. Notifications are already on for this device. You'll get alerts for new groups, messages, recognitions, payment requests and visits." : "This browser can't receive GAC alerts. Sign in on your phone to turn them on there.";
  return "Never miss a new group — be the first to know. Get alerts for new groups, messages, recognitions, payment requests and visits. Tap Turn on notifications and choose Allow when your phone asks.";
}
export const TOUR_STEPS = [
  { title: "Welcome to GAC", body: "Here's a quick look around your member area. It takes about a minute." },
  { panel: "collection", title: "Current collection", body: "Tap here to browse the open callsign group, pick your numbers and check out." },
  { target: "#collectionPickButton", title: "Group picker", body: "Shows which callsign group you're on. A gold count means more than one group is open. Tap it to switch, and always check the group name before you pick numbers." },
  { target: "#collectionDetailsLink", title: "Group details", body: "Tap Details to read more about the group you're on." },
  { panel: "live", title: "Recognition wheel", body: "Watch the live recognition spin. Your numbers are highlighted, and you'll get an alert if one is recognized." },
  { panel: "messages", title: "Messages", body: "Your private chat with GAC. Ask questions anytime." },
  { panel: "orders", title: "My orders", body: "Your purchases, payment requests and order updates." },
  { panel: "appointments", title: "Appointments", body: "Book a visit for a firearm pickup / transfer or NFA / Form 4 paperwork. You get the address once GAC confirms." },
  { panel: "mine", title: "Digital logos", body: "Every digital logo you buy is saved here to view and download." },
  { panel: "awards", title: "My recognition", body: "When one of your numbers is recognized, it's saved here with your phone wallpaper." },
  { panel: "profile", title: "My profile", body: "Keep your name and contact info up to date. Use the Notifications tab to turn alerts on or off, and the Password tab to reset your password." },
  { panel: "guide", title: "How It Works", body: "The full rundown of collections, numbers and the recognition wheel. Open it anytime from this tab." },
  { target: "#enablePushFromToolbar", title: "Turn on notifications", always: true, notify: true, body: (shown) => notifyText(shown) },
];

const STYLE = `.tour-ring{position:fixed;z-index:10001;border:2px solid #f3d98f;border-radius:12px;box-shadow:0 0 0 9999px rgba(0,0,0,.68);pointer-events:none;transition:all .25s ease}
.tour-ring.none{top:50%!important;left:50%!important;width:0!important;height:0!important;border:0}
.tour-block{position:fixed;inset:0;z-index:10000}
.tour-card{position:fixed;z-index:10002;left:50%;transform:translateX(-50%);bottom:max(16px,env(safe-area-inset-bottom));width:min(440px,calc(100vw - 24px));box-sizing:border-box;background:#0f1611;color:#f3f4ed;border:1px solid #c6a65a;border-radius:16px;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.6)}
.tour-card.center{bottom:auto;top:50%;transform:translate(-50%,-50%)}
.tour-step{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#c6a65a}.tour-card h3{margin:6px 0 6px;font-size:20px}.tour-card p{margin:0 0 14px;color:#d5ddd6;line-height:1.45;white-space:pre-line}
.tour-dots{display:flex;gap:5px;margin:0 0 14px}.tour-dots span{width:7px;height:7px;border-radius:50%;background:#3a4a3f}.tour-dots span.on{background:#f3d98f}
.tour-btns{display:flex;gap:8px;align-items:center}.tour-btns button{margin:0;min-height:42px;padding:8px 16px}.tour-btns .tour-skip{margin-right:auto;background:transparent;border:0;color:#9fb0a5;padding:8px 4px}
.tour-replay{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border:1px dashed #c6a65a;border-radius:12px;padding:12px 14px;margin:0 0 14px}.tour-replay button{margin:0}`;

export function mountMemberTour({ client, nav, primaryNav, show, guidePanel }) {
  if (!document.getElementById("tourStyle")) { const s = el("style", STYLE); s.id = "tourStyle"; document.head.append(s); }
  let i = 0, steps = [], ring = null, card = null, block = null, user = null, running = false;
  const panelButton = (key) => (primaryNav?.querySelector(`button[data-panel="${key}"]`) || nav?.querySelector(`button[data-panel="${key}"]`));
  const targetOf = (s) => (s.panel ? panelButton(s.panel) : s.target ? document.querySelector(s.target) : null);
  const visible = (e) => !!e && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";

  function place() {
    if (!running) return;
    const t = targetOf(steps[i]);
    if (!visible(t)) { ring.classList.add("none"); card.classList.add("center"); return; }
    const r = t.getBoundingClientRect(), pad = 6;
    ring.classList.remove("none"); card.classList.remove("center");
    Object.assign(ring.style, { top: r.top - pad + "px", left: r.left - pad + "px", width: r.width + pad * 2 + "px", height: r.height + pad * 2 + "px" });
    // Keep the card away from the spotlight: bottom of the screen unless the target is down there.
    const low = r.bottom > window.innerHeight * 0.55;
    card.style.bottom = low ? "auto" : ""; card.style.top = low ? "16px" : "";
  }
  function render() {
    const s = steps[i], t = targetOf(s);
    if (visible(t)) { t.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); if (t.getBoundingClientRect().top < 0 || t.getBoundingClientRect().top > window.innerHeight) window.scrollTo({ top: 0, behavior: "smooth" }); }
    card.replaceChildren();
    card.append(el("div", i ? "Step " + i + " of " + (steps.length - 1) : "Quick tour", "tour-step"), el("h3", i ? s.title : "Welcome to GAC" + (user?.callsign ? ", " + user.callsign : "")), el("p", typeof s.body === "function" ? s.body(visible(t)) : s.body));
    const dots = el("div", null, "tour-dots"); steps.forEach((_, k) => dots.append(el("span", null, k === i ? "on" : ""))); card.append(dots);
    const row = el("div", null, "tour-btns");
    const lastStep = i === steps.length - 1;
    const skip = el("button", lastStep ? "" : "Skip tour", "tour-skip"); skip.type = "button"; skip.onclick = () => finish();
    row.append(skip);
    if (i > 0) { const back = el("button", "Back", "secondary"); back.type = "button"; back.onclick = () => { i--; render(); }; row.append(back); }
    if (lastStep) {
      const showBtn = s.notify && visible(t) && !iphoneSetup();
      const done = el("button", "Done", showBtn ? "secondary" : ""); done.type = "button"; done.onclick = () => finish(); row.append(done);
      if (showBtn) { const on = el("button", "Turn on notifications"); on.type = "button"; on.onclick = () => { finish(); t.click(); }; row.append(on); }
    } else {
      const next = el("button", i ? "Next" : "Start tour"); next.type = "button"; next.onclick = () => { i++; render(); }; row.append(next);
    }
    card.append(row);
    setTimeout(place, 320); place();
  }
  function start(profile) {
    if (running) return;
    user = profile || user;
    steps = TOUR_STEPS.filter((s, k) => k === 0 || s.always || visible(targetOf(s)));
    if (steps.length < 2) return;
    running = true; i = 0;
    block = el("div", null, "tour-block"); ring = el("div", null, "tour-ring none"); card = el("div", null, "tour-card center");
    card.setAttribute("role", "dialog"); card.setAttribute("aria-label", "Member site tour");
    document.body.append(block, ring, card);
    window.addEventListener("resize", place); window.addEventListener("scroll", place, true);
    document.addEventListener("keydown", onKey);
    render();
  }
  function onKey(e) { if (!running) return; if (e.key === "Escape") finish(); if (e.key === "ArrowRight" && i < steps.length - 1) { i++; render(); } if (e.key === "ArrowLeft" && i > 0) { i--; render(); } }
  function finish() {
    if (!running) return; running = false;
    block?.remove(); ring?.remove(); card?.remove();
    window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); document.removeEventListener("keydown", onKey);
    try { if (user?.user_id) localStorage.setItem("gac-tour-done-" + user.user_id, "1"); } catch {}
    if (user && !user.tour_seen_at) { user.tour_seen_at = new Date().toISOString(); client.rpc("gac_mark_tour_seen").then(() => {}, () => {}); }
  }

  // "Take the site tour" on How It Works, for anyone who wants to see it again.
  if (guidePanel && !guidePanel.querySelector(".tour-replay")) {
    const box = el("div", null, "tour-replay"), b = el("button", "▶ Take the site tour"); b.type = "button";
    box.append(el("span", "New here? See where everything is in about a minute.", "small"), b);
    b.onclick = () => { show("collection"); window.scrollTo({ top: 0 }); setTimeout(() => start(), 350); };
    (guidePanel.querySelector(".card") || guidePanel).prepend(box);
  }

  return {
    // Called after sign-in. Starts automatically only for accounts that haven't seen it.
    maybeStart(profile, isOwner) {
      user = profile;
      if (!profile || isOwner || profile.tour_seen_at) return;
      try { if (localStorage.getItem("gac-tour-done-" + profile.user_id)) return; } catch {}
      if (location.hash) return;
      setTimeout(() => start(profile), 900);
    },
    start,
    finish,
    clear() { finish(); user = null; },
  };
}

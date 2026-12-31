// Tap the collection artwork to open it full screen and zoom in.
// Phone: pinch, double-tap, drag. Computer: mouse wheel, double-click, drag, + / - keys. Esc or Close exits.
// Reuses the picture that is already on the page, so opening it does not download anything extra.
export const MIN_SCALE = 1, MAX_SCALE = 5;
export const clampScale = (s) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number.isFinite(s) ? s : 1));
// Keeps the picture from being dragged off screen. fit = picture size at 1x, view = screen area.
export function clampOffset(offset, fit, view, scale) {
  const limit = Math.max(0, (fit * scale - view) / 2);
  return Math.min(limit, Math.max(-limit, offset)) || 0;
}
// New offset that keeps the point under the finger/cursor still while the scale changes (point is measured from the centre).
export const zoomOffset = (offset, point, from, to) => point - (point - offset) * (to / from);

const CSS = `.art-zoom-wrap{position:relative;display:block}
.art-zoom-wrap .portal-image{display:block}
.art-zoom-wrap.can-zoom .portal-image{cursor:zoom-in}
.art-zoom-wrap .portal-image:focus-visible{outline:2px solid #d4b466;outline-offset:2px}
.art-zoom-hint{position:absolute;right:10px;bottom:10px;display:none;align-items:center;gap:6px;padding:6px 10px;border:1px solid #5e785e;border-radius:999px;background:#0a100ce6;color:#dbe7d6;font-size:12px;line-height:1;pointer-events:none}
.art-zoom-wrap.can-zoom .art-zoom-hint{display:inline-flex}
dialog.art-zoom{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#050806;color:#e8efe7;overflow:hidden}
dialog.art-zoom::backdrop{background:#050806}
.art-zoom-stage{position:absolute;inset:0;overflow:hidden;touch-action:none;cursor:zoom-in;user-select:none;-webkit-user-select:none}
.art-zoom-stage.zoomed{cursor:grab}.art-zoom-stage.dragging{cursor:grabbing}
.art-zoom-stage img{position:absolute;left:50%;top:50%;max-width:none;max-height:none;margin:0;padding:0;background:none;transform-origin:center;-webkit-user-drag:none;-webkit-touch-callout:none;pointer-events:none}
.art-zoom-stage.ease img{transition:transform .2s ease-out}
dialog.art-zoom button{display:grid;place-items:center;width:auto;min-width:46px;height:46px;min-height:0;margin:0;padding:0 14px;border:1px solid #5e785e;border-radius:8px;background:#0a100ce6;color:#fff;font:600 16px/1 inherit;cursor:pointer}
dialog.art-zoom button:disabled{opacity:.4;cursor:default}
dialog.art-zoom button:focus-visible{outline:2px solid #d4b466;outline-offset:2px}
.art-zoom-close{position:absolute;top:calc(12px + env(safe-area-inset-top));right:calc(12px + env(safe-area-inset-right))}
.art-zoom-bar{position:absolute;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:8px}
dialog.art-zoom .art-zoom-bar button{font-size:22px}dialog.art-zoom .art-zoom-bar .art-zoom-reset{min-width:74px;font-size:15px;font-variant-numeric:tabular-nums}
@media (prefers-reduced-motion:reduce){.art-zoom-stage.ease img{transition:none}}`;

export function mountArtZoom(image, { fallback = "" } = {}) {
  if (!image || image.dataset.artZoom) return null;
  image.dataset.artZoom = "1";
  const style = document.createElement("style"); style.textContent = CSS; document.head.append(style);
  const wrap = document.createElement("span"); wrap.className = "art-zoom-wrap"; image.before(wrap);
  const hint = document.createElement("span"); hint.className = "art-zoom-hint"; hint.setAttribute("aria-hidden", "true");
  hint.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M10.5 8v5M8 10.5h5"/></svg>Tap to zoom';
  wrap.append(image, hint);

  const dialog = document.createElement("dialog"); dialog.className = "art-zoom"; dialog.setAttribute("aria-label", "Collection artwork, full screen");
  dialog.innerHTML = '<div class="art-zoom-stage"><img alt="" draggable="false"></div><button type="button" class="art-zoom-close">Close</button><div class="art-zoom-bar"><button type="button" class="art-zoom-out" aria-label="Zoom out">−</button><button type="button" class="art-zoom-reset" aria-label="Reset zoom">100%</button><button type="button" class="art-zoom-in" aria-label="Zoom in">+</button></div>';
  document.body.append(dialog);
  const q = (s) => dialog.querySelector(s);
  const stage = q(".art-zoom-stage"), big = stage.querySelector("img"), out = q(".art-zoom-out"), reset = q(".art-zoom-reset"), inn = q(".art-zoom-in");
  let scale = 1, x = 0, y = 0, fitW = 0, fitH = 0, view = { width: 0, height: 0, left: 0, top: 0 };
  let pinch = null, moved = false, tap = null, pageOverflow = "";
  const points = new Map();

  const canZoom = () => { const src = image.getAttribute("src") || ""; return !!src && src !== fallback && image.complete && image.naturalWidth > 0; };
  function sync() {
    const on = canZoom(); wrap.classList.toggle("can-zoom", on);
    if (on) { image.tabIndex = 0; image.setAttribute("role", "button"); image.setAttribute("aria-label", "Collection artwork. Open full screen to zoom."); }
    else { image.removeAttribute("tabindex"); image.removeAttribute("role"); image.removeAttribute("aria-label"); }
  }
  function draw(ease = false) {
    stage.classList.toggle("ease", ease);
    x = clampOffset(x, fitW, view.width, scale); y = clampOffset(y, fitH, view.height, scale);
    big.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px) scale(${scale})`;
    stage.classList.toggle("zoomed", scale > 1.01);
    reset.textContent = Math.round(scale * 100) + "%"; out.disabled = scale <= MIN_SCALE; inn.disabled = scale >= MAX_SCALE;
  }
  function measure() {
    view = stage.getBoundingClientRect(); const w = big.naturalWidth || 1, h = big.naturalHeight || 1, k = Math.min(view.width / w, view.height / h);
    fitW = w * k; fitH = h * k; big.style.width = fitW + "px"; big.style.height = fitH + "px"; draw();
  }
  function zoomTo(next, clientX = view.left + view.width / 2, clientY = view.top + view.height / 2, ease = true) {
    const to = clampScale(next), px = clientX - view.left - view.width / 2, py = clientY - view.top - view.height / 2;
    x = zoomOffset(x, px, scale, to); y = zoomOffset(y, py, scale, to); scale = to; draw(ease);
  }
  const toggle = (cx, cy) => (scale > 1.01 ? zoomTo(1, cx, cy) : zoomTo(2.5, cx, cy));
  function open() {
    if (!canZoom() || dialog.open) return;
    points.clear(); pinch = tap = null; scale = 1; x = y = 0;
    big.onload = measure; big.src = image.currentSrc || image.src; big.alt = image.alt;
    pageOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = "hidden";
    dialog.showModal(); measure();
  }
  dialog.addEventListener("close", () => { document.documentElement.style.overflow = pageOverflow; points.clear(); pinch = tap = null; big.onload = null; big.removeAttribute("src"); });

  image.addEventListener("click", open);
  image.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  q(".art-zoom-close").onclick = () => dialog.close();
  out.onclick = () => zoomTo(scale / 1.5); inn.onclick = () => zoomTo(scale * 1.5); reset.onclick = () => zoomTo(1);
  dialog.addEventListener("keydown", (e) => { if (e.key === "+" || e.key === "=") zoomTo(scale * 1.5); else if (e.key === "-") zoomTo(scale / 1.5); else if (e.key === "0") zoomTo(1); });
  stage.addEventListener("wheel", (e) => { e.preventDefault(); zoomTo(scale * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), e.clientX, e.clientY, false); }, { passive: false });

  const pair = () => { const [a, b] = [...points.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  stage.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button) return;
    try { stage.setPointerCapture(e.pointerId); } catch {}
    points.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY });
    if (points.size === 1) moved = false;
    if (points.size === 2) { moved = true; pinch = pair(); }
    stage.classList.add("dragging");
  });
  stage.addEventListener("pointermove", (e) => {
    const p = points.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(p.x - p.startX, p.y - p.startY) > 8) moved = true;
    if (points.size === 2 && pinch) {
      const now = pair(); x += now.x - pinch.x; y += now.y - pinch.y;
      zoomTo(scale * now.d / pinch.d, now.x, now.y, false); pinch = now;
    } else if (points.size === 1 && moved) { x += dx; y += dy; draw(); }
  });
  function lift(e) {
    if (!points.delete(e.pointerId)) return;
    pinch = points.size === 2 ? pair() : null;
    if (points.size) return;
    stage.classList.remove("dragging");
    if (moved || e.type === "pointercancel") { tap = null; return; }
    const now = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (tap && now.t - tap.t < 320 && Math.hypot(now.x - tap.x, now.y - tap.y) < 32) { tap = null; toggle(now.x, now.y); } else tap = now;
  }
  stage.addEventListener("pointerup", lift); stage.addEventListener("pointercancel", lift);
  window.addEventListener("resize", () => { if (dialog.open) measure(); });
  // Follow the page: the GAC placeholder is not zoomable, and signing out closes the viewer.
  image.addEventListener("load", sync); image.addEventListener("error", sync);
  new MutationObserver(() => { sync(); if (dialog.open && (image.getAttribute("src") || "") === fallback) dialog.close(); }).observe(image, { attributes: true, attributeFilter: ["src"] });
  sync();
  return { open, close: () => dialog.close() };
}

// Member showcase: "Digital logo vault" (My logos) and "Winner's Circle" (My recognition).
//
// Storage-friendly by design:
// - Nothing on these pages pulls an image from Supabase until the member taps Preview, opens a
//   recognition, or downloads. Emblems and decorations are static site assets or inline SVG.
// - Every Supabase image is saved in the browser cache the first time it loads, keyed by its storage
//   path. Storage paths never change (each upload gets a new random name), so a preview, a re-open
//   or a download on the same device never downloads the same file from Supabase twice.
// - The image cache is cleared on sign-out so the next person on the device starts clean.

const CACHE_NAME = 'gac-member-images-v1';
const CACHE_PREFIX = '/__gac-member-image/';
const objectUrls = new Map();
const MARK = '/assets/gac-mark-transparent.svg';
// Rank emblems (static SVGs, no Supabase traffic). GAC Legend's emblem animates on its own.
const RANK_META = {
  first_mission: {label: 'First Mission', metal: 'Olive steel'},
  regular: {label: 'Regular', metal: 'Bronze'},
  dedicated: {label: 'Dedicated', metal: 'Silver'},
  veteran: {label: 'Veteran', metal: 'Gold'},
  gac_legend: {label: 'GAC Legend', metal: 'Platinum'}
};
const rankKeyFor = label => Object.keys(RANK_META).find(k => RANK_META[k].label === label) || null;
const emblemSrc = key => '/assets/ranks/' + key + '.svg?v=20261214';
// Same test the database uses: minis never count toward collection totals, ranks or missed streaks.
const isMini = name => /(^|[^a-z0-9])mini([^a-z0-9]|$)/i.test(String(name || ''));

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

async function openCache() {
  try { return globalThis.caches ? await caches.open(CACHE_NAME) : null; } catch { return null; }
}

function cacheKey(path) {
  return location.origin + CACHE_PREFIX + encodeURIComponent(path);
}

// Returns the image as a Blob. Site assets load straight from the site; storage files load from
// the device cache when present, otherwise once from Supabase (getUrl signs the link) and are saved.
export async function cachedImageBlob(path, getUrl) {
  if (!path || path.startsWith('/assets/')) {
    const res = await fetch(path || (await getUrl()));
    if (!res.ok) throw Error('Unable to load the saved image. Please retry.');
    return res.blob();
  }
  const cache = await openCache();
  if (cache) {
    try {
      const hit = await cache.match(cacheKey(path));
      if (hit) return await hit.blob();
    } catch { /* fall through to a fresh load */ }
  }
  const res = await fetch(await getUrl());
  if (!res.ok) throw Error('Unable to load the saved image. Please retry.');
  const blob = await res.blob();
  if (cache) {
    try { await cache.put(cacheKey(path), new Response(blob, {headers: {'content-type': blob.type || 'image/webp'}})); } catch { /* storage full or private mode */ }
  }
  return blob;
}

// Returns a page-local URL for an <img>, reusing one object URL per path for the whole visit.
export function cachedImageUrl(path, getUrl) {
  if (!path || path.startsWith('/assets/')) return Promise.resolve(getUrl());
  if (!objectUrls.has(path)) {
    const pending = cachedImageBlob(path, getUrl).then(blob => URL.createObjectURL(blob));
    pending.catch(() => objectUrls.delete(path));
    objectUrls.set(path, pending);
  }
  return objectUrls.get(path);
}

export async function clearMemberImageCache() {
  for (const pending of objectUrls.values()) pending.then(url => URL.revokeObjectURL(url)).catch(() => {});
  objectUrls.clear();
  try { if (globalThis.caches) await caches.delete(CACHE_NAME); } catch { /* nothing cached */ }
}

let styled = false;
function injectStyles() {
  if (styled) return;
  styled = true;
  const style = document.createElement('style');
  style.textContent = `
/* ---------- Digital logo vault ---------- */
.lv-head{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:14px;margin:4px 0 18px}
.lv-head p{margin:6px 0 0;color:#9fb0a4;font-size:14px;max-width:520px;line-height:1.5}
.lv-kicker{color:#91b19d;text-transform:uppercase;letter-spacing:.22em;font-size:11px;font-weight:700}
.lv-totals{display:flex;gap:8px}
.lv-total{min-width:84px;padding:10px 12px;border:1px solid #2c3a31;border-radius:10px;background:#0c120e;text-align:center}
.lv-total b{display:block;font-size:22px;color:#eef2ec;font-variant-numeric:tabular-nums}
.lv-total span{font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#7f9486}
.lv-total{display:flex;flex-direction:column;justify-content:center;gap:2px}
.lv-rankhero{display:flex;flex-wrap:wrap;align-items:center;gap:22px;margin:4px 0 18px;padding:22px;border:1px solid #2c3a31;border-radius:16px;background:radial-gradient(120% 140% at 12% 15%,#1c261f 0%,#0f1511 60%,#0a0e0b 100%)}
.lv-rankhero[hidden]{display:none}
.lv-rankhero--regular{border-color:#6a4a2e;background:radial-gradient(120% 140% at 12% 15%,#2a1d12 0%,#110f0b 60%,#0a0e0b 100%)}
.lv-rankhero--dedicated{border-color:#59616a;background:radial-gradient(120% 140% at 12% 15%,#1e252a 0%,#0f1315 60%,#0a0e0b 100%)}
.lv-rankhero--veteran{border-color:#6b5a2a;background:radial-gradient(120% 140% at 12% 15%,#2a2412 0%,#12110b 60%,#0a0e0b 100%)}
.lv-rankhero--gac_legend{border-color:#c9d6e3;background:radial-gradient(120% 140% at 12% 15%,#22303d 0%,#111820 55%,#0a0e0b 100%);box-shadow:0 0 28px #cfe4ff22}
.lv-rankhero--none .lv-rank-emblem{opacity:.35}
.lv-rank-emblem{width:132px;height:132px;flex:none;object-fit:contain}
.lv-rank-text{flex:1 1 260px;min-width:0;display:grid;gap:8px}
.lv-rank-kicker{font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#9fb0a4}
.lv-rank-name{margin:0!important;font-size:34px!important;line-height:1!important;letter-spacing:.04em;text-transform:uppercase;color:#eef2ec}
.lv-rankhero--regular .lv-rank-name{color:#f3c9a0}.lv-rankhero--dedicated .lv-rank-name{color:#eef1f3}.lv-rankhero--veteran .lv-rank-name{color:#f6dc8c}.lv-rankhero--gac_legend .lv-rank-name{color:#fff}
.lv-rank-text p{margin:0!important;font-size:14px!important;color:#c9d6cc!important;max-width:none!important}
.lv-rank-text p.lv-keep{padding:8px 12px;border:1px solid #6b5a2a;border-radius:9px;background:#1a160b;color:#f1d98f!important}
.lv-rank-next{display:grid;justify-items:center;gap:4px;opacity:.55}
.lv-rank-next img{width:64px;height:64px}
.lv-rank-next span{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#9fb0a4}
.lv-mark.lv-mark--rank{padding:0;border:0;background:none}
.lv-bar{height:8px;border-radius:99px;background:#1b251f;overflow:hidden}
.lv-bar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#4e6b57,#c9e4bd);transition:width .4s}
.lv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px}
.lv-card{position:relative;overflow:hidden;border:1px solid #33433a;border-radius:14px;padding:20px;
 background:linear-gradient(155deg,#18211b 0%,#0e1410 55%,#0b0f0c 100%);box-shadow:0 1px 0 rgba(255,255,255,.04) inset,0 12px 28px rgba(0,0,0,.35)}
.lv-card::before{content:"";position:absolute;inset:0;pointer-events:none;
 background:repeating-linear-gradient(135deg,rgba(255,255,255,.018) 0 2px,transparent 2px 7px)}
.lv-card::after{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,transparent,#c9cdc9,transparent);opacity:.55}
.lv-top{position:relative;display:flex;align-items:center;gap:14px}
.lv-mark{width:58px;height:58px;flex:none;padding:9px;border-radius:12px;border:1px solid #3a4a40;background:radial-gradient(circle at 30% 25%,#26302a,#0c110e);object-fit:contain}
.lv-id{min-width:0;flex:1}
.lv-label{display:block;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#7f9486}
.lv-callsign{display:block;font-size:24px;letter-spacing:.08em;color:#f2f4f0;overflow-wrap:anywhere;line-height:1.15}
.lv-tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.lv-tag{font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;padding:3px 8px;border-radius:99px;border:1px solid #4e6b57;color:#b9d3bf;background:#132018}
.lv-tag.warn{border-color:#8a7440;color:#f0d79a;background:#251e0e}
.lv-tag.test{border-color:#6a6f73;color:#c9cdd0;background:#1a1d20}
.lv-divider{position:relative;height:1px;margin:16px 0 12px;background:linear-gradient(90deg,#3a4a40,transparent)}
.lv-colls{position:relative;display:grid;gap:10px}
.lv-coll{display:grid;gap:6px}
.lv-coll-name{font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#a9bbae}
.lv-nums{display:flex;flex-wrap:wrap;gap:6px}
.lv-num{font:700 13px/1 ui-monospace,SFMono-Regular,Menlo,monospace;padding:6px 8px;border-radius:6px;color:#e8ece6;background:#1b251f;border:1px solid #33433a}
.lv-more{margin:2px 0 0!important;padding:6px 0!important;border:0!important;background:none!important;color:#9fc3a9!important;font-size:13px;text-decoration:underline;cursor:pointer;justify-self:start}
.lv-preview{position:relative;margin-top:14px;border-radius:12px;border:1px solid #2f3d34;background:#070a08;display:grid;place-items:center;padding:12px;min-height:120px}
.lv-preview img{display:block;max-width:100%;max-height:360px;border-radius:8px;object-fit:contain}
.lv-preview .lv-loading{color:#7f9486;font-size:13px;letter-spacing:.1em;text-transform:uppercase}
.lv-actions{position:relative;display:flex;gap:10px;margin-top:16px}
.lv-actions button{flex:1;margin:0!important;border-radius:8px!important;padding:12px 14px!important;font-size:14px}
.lv-actions .lv-primary{background:linear-gradient(180deg,#dfe3dc,#b9beb7)!important;color:#0b0f0c!important;border:1px solid #e9ece6!important;letter-spacing:.04em}
.lv-actions .lv-ghost{background:transparent!important;border:1px solid #4a5c50!important;color:#dce6dd!important}
.lv-note{position:relative;margin:10px 0 0;font-size:11px;color:#6f8276}
.lv-empty{display:grid;justify-items:center;gap:10px;text-align:center;padding:34px 16px;border:1px dashed #33433a;border-radius:14px;color:#9fb0a4}
.lv-empty img{width:64px;opacity:.6}

/* ---------- Winner's Circle ---------- */
.wc-hero{position:relative;overflow:hidden;text-align:center;padding:30px 18px 24px;margin:-6px 0 20px;border-radius:16px;border:1px solid #5d4c26;
 background:radial-gradient(ellipse at 50% 0%,rgba(214,178,94,.22),transparent 60%),linear-gradient(180deg,#17140c,#0d0f0b)}
.wc-hero::after{content:"";position:absolute;left:10%;right:10%;bottom:0;height:1px;background:linear-gradient(90deg,transparent,#d6b25e,transparent)}
.wc-laurel{position:relative;width:190px;margin:0 auto 4px;color:#d6b25e;filter:drop-shadow(0 2px 10px rgba(214,178,94,.35))}.wc-laurel-svg{display:block;width:100%;height:auto}.wc-crest-mark{position:absolute;left:50%;top:52%;width:44%;transform:translate(-50%,-50%);filter:sepia(.85) saturate(1.5) hue-rotate(-6deg) brightness(1.08) drop-shadow(0 1px 2px rgba(0,0,0,.6))}
.wc-kicker{color:#d6b25e;text-transform:uppercase;letter-spacing:.32em;font-size:11px;font-weight:700}
.wc-hero h2{margin:6px 0 8px;font-size:32px;letter-spacing:.04em;color:#f8f1dd}
.wc-hero p{margin:0 auto;max-width:520px;color:#c4b996;font-size:14px;line-height:1.55}
.wc-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:460px;margin:18px auto 0}
.wc-stat{padding:10px 6px;border:1px solid #4a3d20;border-radius:10px;background:rgba(10,10,7,.6)}
.wc-stat b{display:block;font-size:22px;color:#f3dfa6;font-variant-numeric:tabular-nums}
.wc-stat span{font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#a8966a}
.wc-list{display:grid;gap:12px}
.wc-award{border:1px solid #3d3522;border-radius:14px;background:linear-gradient(160deg,#16140e,#0d0f0c);overflow:hidden}
.wc-award[open]{border-color:#8a7440;box-shadow:0 0 0 1px rgba(214,178,94,.15),0 14px 30px rgba(0,0,0,.4)}
.wc-award.wc-latest{border-color:#b8954a;background:linear-gradient(160deg,#221c0e,#0f100c)}
.wc-award>summary{list-style:none;display:flex;align-items:center;gap:14px;padding:14px 16px;cursor:pointer}
.wc-award>summary::-webkit-details-marker{display:none}
.wc-medal{position:relative;flex:none;width:62px;height:62px;border-radius:50%;display:grid;place-items:center;
 background:conic-gradient(from 210deg,#8a6a2a,#f3dc9a,#b48a3c,#f7e7b4,#8a6a2a);box-shadow:0 4px 14px rgba(0,0,0,.5),0 0 0 3px #1b170d}
.wc-medal::before{content:"";position:absolute;inset:6px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#3a2f15,#15120a);border:1px solid rgba(243,220,154,.5)}
.wc-medal b{position:relative;font-size:18px;color:#f6e4ae;letter-spacing:.02em}
.wc-medal b small{font-size:11px;opacity:.75;margin-right:1px}
.wc-info{min-width:0;flex:1;display:grid;gap:3px}
.wc-ribbon{justify-self:start;font-size:9px;font-weight:800;letter-spacing:.2em;text-transform:uppercase;color:#1a1408;background:linear-gradient(90deg,#d6b25e,#f3dc9a);padding:3px 8px;border-radius:99px}
.wc-ribbon.test{background:#5b6064;color:#eef0f1}
.wc-group{font-size:18px;font-weight:700;color:#f8f1dd;letter-spacing:.04em;overflow-wrap:anywhere}
.wc-meta{font-size:13px;color:#b3a57f}
.wc-chev{flex:none;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;border:1px solid #5d4c26;color:#d6b25e;transition:transform .2s}
.wc-award[open] .wc-chev{transform:rotate(180deg)}
.wc-body{padding:4px 16px 18px;border-top:1px solid #2f2a1b}
.wc-body-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:14px}
.wc-fig{margin:0;display:grid;gap:10px;padding:10px;align-content:start;border:1px solid #352d1a;border-radius:12px;background:#0a0b08}
.wc-fig figcaption{font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:#d6b25e}
.wc-frame{display:grid;place-items:center;min-height:140px;border-radius:8px;background:radial-gradient(circle,#1a1710,#090a07)}
.wc-frame img{display:block;max-width:100%;max-height:360px;border-radius:8px;object-fit:contain}
.wc-frame img.wc-placeholder{width:70px;opacity:.35}
.wc-fig button{margin:0!important;padding:10px 8px!important;font-size:13px;border-radius:8px!important;background:transparent!important;border:1px solid #8a7440!important;color:#f3dfa6!important}
.wc-note{margin:12px 0 0;font-size:11px;color:#7d7357}
.wc-empty{text-align:center;padding:26px 16px;border:1px dashed #5d4c26;border-radius:14px;color:#c4b996}
.wc-empty .wc-laurel{width:130px;opacity:.6}
@media(max-width:560px){.lv-rankhero{padding:16px;gap:14px}.lv-rank-emblem{width:96px;height:96px}.lv-rank-name{font-size:28px!important}.lv-rank-next{display:none}.lv-grid{grid-template-columns:1fr}.lv-totals{width:100%}.lv-total{flex:1;min-width:0;padding:10px 6px}.lv-total span{letter-spacing:.12em}.wc-hero h2{font-size:27px}.wc-medal{width:54px;height:54px}.wc-group{font-size:16px}}
`;
  document.head.append(style);
}

/* ---------------- Digital logo vault ---------------- */

// groups: [{callsign, collections: Map(name -> Set(numbers)), orders, logoPath}]
// opts: {logoUrl(path) -> signed url, resolveLogoPath(path) -> storage path, action, status, saveBlob}
export function renderLogoVault(container, groups, opts) {
  injectStyles();
  container.replaceChildren();
  container.className = 'logo-vault';

  const list = [...groups].sort((a, b) => a.callsign.localeCompare(b.callsign));
  const allNumbers = list.reduce((n, g) => n + [...g.collections.values()].reduce((m, s) => m + s.size, 0), 0);
  const allCollections = new Set(list.flatMap(g => [...g.collections.keys()]).filter(name => !isMini(name))).size;

  const head = h('div', 'lv-head');
  const intro = h('div');
  intro.append(h('div', 'lv-kicker', 'Digital logo vault'),
    h('p', '', 'Previews load only when you tap them and stay saved on this device.'));
  const totals = h('div', 'lv-totals');
  for (const [value, label] of [[allNumbers, 'Numbers'], [allCollections, allCollections === 1 ? 'Collection' : 'Collections']]) {
    const t = h('div', 'lv-total'); t.append(h('b', '', String(value)), h('span', '', label)); totals.append(t);
  }
  head.append(intro, totals);
  const hero = h('section', 'lv-rankhero'); hero.hidden = true;
  container.append(hero, head);
  const cardMarks = [];
  if (opts.loadRank) {
    Promise.resolve().then(opts.loadRank).then(rank => {
      // Rank progress lives in My profile > Rank & credit; the vault only shows logos (cards keep the rank emblem).
      if (rank && container.contains(hero)) applyRankMarks(rank, cardMarks);
    }).catch(() => { /* rank header stays hidden */ });
  }

  if (!list.length) {
    const empty = h('div', 'lv-empty');
    const mark = h('img'); mark.src = MARK; mark.alt = '';
    empty.append(mark, h('strong', '', 'Your vault is empty'), h('span', '', 'Your digital logo appears here after you purchase a number.'));
    container.append(empty);
    return;
  }

  const grid = h('div', 'lv-grid');
  for (const group of list) grid.append(logoCard(group, opts, cardMarks));
  container.append(grid);
}

// Finished-collection count where each rank starts (before any missed-collection drop).
const RANK_FLOORS = {Regular: 5, Dedicated: 10, Veteran: 20, 'GAC Legend': 35};

function renderRank(rank, hero, cardMarks, floorsList = Object.values(RANK_FLOORS)) {
  const key = RANK_META[rank.badge_key] ? rank.badge_key : rankKeyFor(rank.badge_label);
  const played = Number(rank.groups_played) || 0;
  const open = Number(rank.groups_open) || 0;
  hero.className = 'lv-rankhero' + (key ? ' lv-rankhero--' + key : ' lv-rankhero--none');
  hero.replaceChildren();

  const emblem = h('img', 'lv-rank-emblem');
  emblem.src = emblemSrc(key || 'first_mission'); emblem.alt = key ? RANK_META[key].label + ' rank emblem' : ''; emblem.decoding = 'async';
  const text = h('div', 'lv-rank-text');
  text.append(h('span', 'lv-rank-kicker', key ? 'Your rank · ' + RANK_META[key].metal : 'Rank'),
    h('h3', 'lv-rank-name', key ? RANK_META[key].label : 'No rank yet'));

  let pct = null;
  if (!key) {
    text.append(h('p', '', 'Join a collection to earn First Mission.'));
  } else if (!rank.next_label) {
    text.append(h('p', '', 'Highest rank reached. Keep joining collections to hold it.'));
  } else {
    const remaining = Number(rank.next_needed) - open;
    const target = played + Number(rank.next_needed);
    const floors = floorsList.filter(f => f < target);
    const start = Math.min(played, floors.length ? Math.max(...floors) : 0);
    pct = target > start ? Math.max(4, Math.min(100, ((played + open - start) / (target - start)) * 100)) : 100;
    const bar = h('div', 'lv-bar'); const fill = h('i'); fill.style.width = pct.toFixed(1) + '%'; bar.append(fill);
    text.append(bar, h('p', '', remaining <= 0 ? rank.next_label + ' unlocks when your current collection closes'
      : remaining + ' more collection' + (remaining === 1 ? '' : 's') + ' to ' + rank.next_label));
  }
  const missesLeft = rank.misses_left == null ? null : Number(rank.misses_left);
  if (key && key !== 'first_mission' && open === 0 && missesLeft !== null && missesLeft <= 2) {
    text.append(h('p', 'lv-keep', 'Join ' + (missesLeft === 1 ? 'the next collection' : 'one of the next ' + missesLeft + ' collections') + ' to keep ' + RANK_META[key].label + '.'));
  }
  hero.append(emblem, text);

  const nextKey = key ? rankKeyFor(rank.next_label) : null;
  if (nextKey) {
    const next = h('div', 'lv-rank-next');
    const img = h('img'); img.src = emblemSrc(nextKey); img.alt = ''; img.decoding = 'async';
    next.append(img, h('span', '', 'Next: ' + RANK_META[nextKey].label));
    hero.append(next);
  }
  hero.hidden = false;

  applyRankMarks(rank, cardMarks);
}

function applyRankMarks(rank, cardMarks) {
  const key = RANK_META[rank.badge_key] ? rank.badge_key : rankKeyFor(rank.badge_label);
  if (key) for (const mark of cardMarks) {
    mark.src = emblemSrc(key); mark.classList.add('lv-mark--rank'); mark.title = RANK_META[key].label + ' rank';
  }
}

// My profile > Rank & credit: the same rank card the vault used to show.
export function renderRankCard(container, rank, floors) {
  injectStyles();
  const hero = h('section', 'lv-rankhero'); hero.hidden = true;
  container.replaceChildren(hero);
  if (rank) renderRank(rank, hero, [], Array.isArray(floors) && floors.length === 4 ? floors.map(Number) : undefined);
  return hero;
}
export {RANK_META, emblemSrc, rankKeyFor};

function logoCard(group, opts, cardMarks = []) {
  const card = h('article', 'lv-card');
  const path = opts.resolveLogoPath(group.logoPath);
  const top = h('div', 'lv-top');
  const mark = h('img', 'lv-mark'); mark.src = MARK; mark.alt = ''; mark.decoding = 'async'; cardMarks.push(mark);
  const id = h('div', 'lv-id');
  id.append(h('span', 'lv-label', 'Callsign'), h('strong', 'lv-callsign', group.callsign));
  const tags = h('div', 'lv-tags');
  const orders = group.orders;
  if (orders.some(o => o.is_test)) tags.append(h('span', 'lv-tag test', 'Test'));
  else if (orders.some(o => o.assignment_kind === 'complimentary' && String(o.payment_reference || '').startsWith('CREDIT-'))) tags.append(h('span', 'lv-tag', 'GAC credit'));
  else if (orders.some(o => o.assignment_kind === 'complimentary')) tags.append(h('span', 'lv-tag', 'Complimentary'));
  else if (orders.some(o => o.assignment_kind === 'external_payment')) tags.append(h('span', 'lv-tag', 'Paid elsewhere'));
  else tags.append(h('span', 'lv-tag', 'Verified owner'));
  for (const state of new Set(orders.map(o => o.payment_status).filter(x => x && x !== 'paid'))) tags.append(h('span', 'lv-tag warn', state.replaceAll('_', ' ')));
  id.append(tags);
  top.append(mark, id);
  card.append(top, h('div', 'lv-divider'));

  const colls = h('div', 'lv-colls');
  const entries = [...group.collections.entries()];
  const SHOW = 3;
  entries.forEach(([name, numbers], i) => {
    const row = h('div', 'lv-coll');
    if (i >= SHOW) row.hidden = true;
    const nums = h('div', 'lv-nums');
    for (const n of [...numbers].sort((a, b) => Number(a) - Number(b))) nums.append(h('span', 'lv-num', '#' + n));
    row.append(h('span', 'lv-coll-name', name), nums);
    colls.append(row);
  });
  if (entries.length > SHOW) {
    const more = h('button', 'lv-more', 'Show ' + (entries.length - SHOW) + ' more collection' + (entries.length - SHOW === 1 ? '' : 's'));
    more.type = 'button';
    more.onclick = () => {
      const hidden = [...colls.querySelectorAll('.lv-coll')].slice(SHOW);
      const opening = hidden[0].hidden;
      hidden.forEach(r => { r.hidden = !opening; });
      more.textContent = opening ? 'Show fewer collections' : 'Show ' + (entries.length - SHOW) + ' more collection' + (entries.length - SHOW === 1 ? '' : 's');
    };
    colls.append(more);
  }
  card.append(colls);

  const preview = h('div', 'lv-preview'); preview.hidden = true;
  const actions = h('div', 'lv-actions');
  const show = h('button', 'secondary lv-ghost', 'Preview logo'); show.type = 'button';
  const dl = h('button', 'lv-primary', 'Download logo'); dl.type = 'button';
  dl.setAttribute('aria-label', 'Download the GAC digital logo for ' + group.callsign);
  const load = () => cachedImageBlob(path, () => opts.logoUrl(path));

  show.onclick = () => {
    if (!preview.hidden) { preview.hidden = true; show.textContent = 'Preview logo'; return; }
    preview.hidden = false; show.textContent = 'Hide preview';
    if (preview.dataset.loaded) return;
    preview.replaceChildren(h('span', 'lv-loading', 'Loading…'));
    opts.action(async () => {
      try {
        const url = await cachedImageUrl(path, () => opts.logoUrl(path));
        const img = h('img'); img.alt = 'GAC digital logo for ' + group.callsign; img.src = url;
        preview.replaceChildren(img); preview.dataset.loaded = '1';
      } catch (e) {
        preview.replaceChildren(h('span', 'lv-loading', 'Preview unavailable. Tap to retry.'));
        preview.hidden = true; show.textContent = 'Preview logo';
        throw e;
      }
    });
  };
  dl.onclick = () => opts.action(async () => {
    const blob = await load();
    const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
    opts.saveBlob(blob, 'GAC-digital-logo-' + group.callsign.replace(/[^A-Z0-9_-]/gi, '-') + '.' + ext);
    opts.status('Your saved digital logo downloaded.');
  });
  actions.append(show, dl);
  card.append(preview, actions, h('p', 'lv-note', 'Saved on this device after the first view — no repeat downloads.'));
  return card;
}

/* ---------------- Winner's Circle ---------------- */

function laurelSvg() {
  const cx = 100, cy = 64, r = 54, d2r = Math.PI / 180;
  const pts = [];
  for (let deg = 98; deg <= 236; deg += 2) pts.push(deg);
  let stems = '', leaves = '';
  for (const side of [1, -1]) {
    const X = x => side === 1 ? x : 200 - x;
    const path = pts.map((deg, i) => (i ? 'L' : 'M') + X(cx + r * Math.cos(deg * d2r)).toFixed(1) + ' ' + (cy + r * Math.sin(deg * d2r)).toFixed(1)).join(' ');
    stems += `<path d="${path}" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    for (let deg = 106; deg <= 230; deg += 12) {
      const a = deg * d2r, px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
      const tan = Math.atan2(Math.cos(a), -Math.sin(a)) / d2r; // direction of travel up the branch
      for (const [off, op] of [[-34, .95], [34, .6]]) {
        const ang = tan + off, lx = px + 7 * Math.cos(ang * d2r), ly = py + 7 * Math.sin(ang * d2r);
        const fx = X(lx), fang = side === 1 ? ang : 180 - ang;
        leaves += `<ellipse cx="${fx.toFixed(1)}" cy="${ly.toFixed(1)}" rx="7.5" ry="2.9" transform="rotate(${fang.toFixed(0)} ${fx.toFixed(1)} ${ly.toFixed(1)})" fill="currentColor" fill-opacity="${op}"/>`;
      }
    }
    const tip = 240 * d2r, tx = cx + r * Math.cos(tip), ty = cy + r * Math.sin(tip), ta = Math.atan2(Math.cos(tip), -Math.sin(tip)) / d2r;
    const fx = X(tx + 5 * Math.cos(ta * d2r)), fy = ty + 5 * Math.sin(ta * d2r);
    leaves += `<ellipse cx="${fx.toFixed(1)}" cy="${fy.toFixed(1)}" rx="7" ry="2.8" transform="rotate(${(side === 1 ? ta : 180 - ta).toFixed(0)} ${fx.toFixed(1)} ${fy.toFixed(1)})" fill="currentColor"/>`;
  }
  return `<svg class="wc-laurel-svg" viewBox="0 0 200 128" aria-hidden="true">${stems}${leaves}
<path d="M90 121 q10 -7 20 0" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
}
const LAUREL = `<div class="wc-laurel">${laurelSvg()}<img class="wc-crest-mark" src="/assets/gac-mark-transparent.svg" alt="GAC"></div>`;

export function winnersCircleShell() {
  injectStyles();
  return '<div class="card wc-card"><div id="awardCards" class="wc-root"></div></div>';
}

// opts: {showImage(award, wallpaper, img) -> Promise, download(award, wallpaper), action}
export function renderWinnersCircle(container, rows, opts) {
  injectStyles();
  container.replaceChildren();

  const groups = new Set(rows.map(r => r.group_callsign).filter(name => !isMini(name)));
  const latest = rows[0];
  const hero = h('section', 'wc-hero');
  hero.innerHTML = LAUREL;
  hero.append(h('div', 'wc-kicker', 'GAC Recognition'), h('h2', '', 'Winner’s Circle'),
    h('p', '', rows.length
      ? 'Every recognition you earn is enshrined here. Your callsign artwork and phone wallpaper stay saved even after a group closes.'
      : 'When the wheel lands on your callsign, your recognition, artwork and wallpaper will be enshrined here.'));
  const stats = h('div', 'wc-stats');
  for (const [v, l] of [[rows.length, rows.length === 1 ? 'Win' : 'Wins'], [groups.size, groups.size === 1 ? 'Group' : 'Groups'],
    [latest ? new Date(latest.selected_at).toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) : '—', 'Latest']]) {
    const s = h('div', 'wc-stat'); s.append(h('b', '', String(v)), h('span', '', l)); stats.append(s);
  }
  hero.append(stats);
  container.append(hero);

  if (!rows.length) {
    const empty = h('div', 'wc-empty'); empty.innerHTML = LAUREL;
    empty.append(h('p', '', 'Your first recognition will appear here.'));
    container.append(empty);
    return;
  }

  const list = h('div', 'wc-list');
  rows.forEach((award, i) => list.append(awardCard(award, i === 0, opts)));
  container.append(list);
}

function awardCard(award, isLatest, opts) {
  const card = h('details', 'wc-award' + (isLatest ? ' wc-latest' : ''));
  const summary = h('summary');
  const medal = h('div', 'wc-medal');
  const num = h('b'); num.append(h('small', '', '#'), document.createTextNode(String(award.edition_number)));
  medal.append(num);
  const info = h('div', 'wc-info');
  if (award.is_test) info.append(h('span', 'wc-ribbon test', 'Test'));
  else if (isLatest) info.append(h('span', 'wc-ribbon', 'Latest win'));
  info.append(h('span', 'wc-group', award.group_callsign),
    h('span', 'wc-meta', (award.member_callsign || 'Your callsign') + ' · Spin ' + (award.spin_number || 1) + ' · ' + new Date(award.selected_at).toLocaleDateString()));
  const chev = h('span', 'wc-chev'); chev.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  summary.append(medal, info, chev);

  const body = h('div', 'wc-body');
  const grid = h('div', 'wc-body-grid');
  const imgs = [];
  for (const [caption, wallpaper, btnText, alt] of [
    ['Callsign artwork', false, 'Download artwork', award.group_callsign + ' callsign artwork'],
    ['Phone wallpaper', true, 'Download wallpaper', 'GAC recognition phone wallpaper'],
  ]) {
    const fig = h('figure', 'wc-fig');
    const frame = h('div', 'wc-frame');
    const img = h('img', 'wc-placeholder'); img.src = MARK; img.alt = alt; img.decoding = 'async';
    frame.append(img);
    const btn = h('button', 'secondary', btnText); btn.type = 'button';
    btn.onclick = () => opts.action(() => opts.download(award, wallpaper));
    fig.append(h('figcaption', '', caption), frame, btn);
    grid.append(fig);
    imgs.push([img, wallpaper, frame]);
  }
  body.append(grid, h('p', 'wc-note', 'Images load when you open a win and stay saved on this device.'));
  card.append(summary, body);

  card.addEventListener('toggle', () => {
    if (!card.open || card.dataset.imagesLoaded === 'true') return;
    card.dataset.imagesLoaded = 'true';
    for (const [img, wallpaper, frame] of imgs) {
      img.addEventListener('load', () => { if (!img.src.endsWith(MARK)) img.classList.remove('wc-placeholder'); });
      opts.showImage(award, wallpaper, img).catch(() => {
        if (img.isConnected) frame.append(h('p', 'wc-note', 'Preview could not load. Use the download button to retry.'));
      });
    }
  });
  return card;
}

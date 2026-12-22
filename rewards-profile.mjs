// My profile > Rank & credit: rank progress, GAC credit wallet, rank reward ladder, GAC Legend streak and credit history.
// Credit is never cash; it pays for logo numbers only and is applied automatically at checkout.
import {renderRankCard, RANK_META, emblemSrc} from './member-showcase.mjs?v=20261221-rewards2';

const KEYS = {1: 'regular', 2: 'dedicated', 3: 'veteran', 4: 'gac_legend'};
const money = cents => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', minimumFractionDigits: cents % 100 ? 2 : 0}).format((Number(cents) || 0) / 100);
const day = iso => new Date(iso).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
const daysLeft = iso => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

let styled = false;
function styles() {
  if (styled) return; styled = true;
  const s = document.createElement('style');
  s.textContent = `
.rw{display:grid;gap:16px}
.rw-owner{position:relative;overflow:hidden;display:grid;grid-template-columns:auto 1fr;align-items:center;gap:20px;border:1px solid #6b5a2a;border-radius:16px;padding:22px;background:radial-gradient(120% 140% at 0% 0%,#2a2412 0%,#121410 45%,#090b09 100%)}
.rw-owner::after{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,transparent,#d6b25e,#f3dc9a,#d6b25e,transparent)}
.rw-owner-badge{position:relative;width:112px;height:112px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 35% 30%,#2b302d,#0b0d0c 70%);border:2px solid #b48a3c;box-shadow:0 0 0 4px #d6b25e1f,0 0 26px #d6b25e33,inset 0 2px 8px #fff1}
.rw-owner-badge img{width:78px;height:auto;display:block;filter:drop-shadow(0 2px 4px #000a)}
.rw-owner-plate{position:absolute;bottom:-10px;left:50%;transform:translateX(-50%);padding:3px 10px;border-radius:6px;background:linear-gradient(180deg,#f3dc9a,#c9a24f);color:#1a1408;font-size:11px;font-weight:900;letter-spacing:.2em;box-shadow:0 2px 6px #0008}
.rw-owner-kicker{font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#c4b48a}
.rw-owner h2{margin:6px 0 2px!important;font-size:36px!important;line-height:1;letter-spacing:.06em;text-transform:uppercase;color:#f6e4ae}
.rw-owner p{margin:6px 0 0!important;font-size:14px!important;color:#d9cfb2!important;line-height:1.45}
.rw-sum{display:grid;gap:14px}
.rw-ranks{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.rw-rk{display:grid;justify-items:center;gap:2px;padding:10px 4px;border:1px solid #26332b;border-radius:12px;background:#0d130f;text-align:center;min-width:0}
.rw-rk img{width:40px;height:40px;object-fit:contain}
.rw-rk b{font-size:24px;color:#f4f6f2;font-variant-numeric:tabular-nums;line-height:1.1}
.rw-rk small{font-size:11px;color:#9fb0a4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.rw-money{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.rw-money div{padding:12px;border:1px solid #3a3320;border-radius:12px;background:#14120b}
.rw-money b{display:block;font-size:24px;color:#f6e4ae;font-variant-numeric:tabular-nums}
.rw-money small{font-size:12px;color:#c4b48a}
.rw-manage{width:100%;margin:0!important}
.rw-list{display:grid;gap:0;margin-top:4px}
.rw-li{display:grid;grid-template-columns:1fr auto;gap:2px 12px;align-items:center;padding:10px 0;border-bottom:1px solid #222d26}
.rw-li:last-child{border-bottom:0}
.rw-li strong{display:block;font-size:15px;color:#eef2ec}
.rw-li small{display:block;font-size:12px;color:#8fa497;margin-top:2px}
.rw-li .rw-amt{font-size:16px}
.rw-li .rw-tag{display:block;font-size:10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;text-align:right;color:#eaf2fa}
.rw-li .rw-tag.soon{color:#f3dc9a}
.rw-more{margin:8px 0 0!important;min-height:36px;padding:6px 14px!important}
@media(max-width:560px){.rw-owner{grid-template-columns:1fr;justify-items:center;text-align:center;padding:24px 16px}.rw-owner h2{font-size:30px!important}}
.rw-head{display:flex;align-items:center;justify-content:space-between;gap:10px}
.rw-rulesbtn{margin:0!important;min-height:36px;padding:6px 14px!important;border:1px solid #4e6b57!important;border-radius:999px!important;background:#101b14!important;color:#cfe6d6!important;font-size:13px!important;font-weight:700;letter-spacing:.06em;cursor:pointer;white-space:nowrap}
dialog.rw-rules{width:min(560px,calc(100vw - 24px));max-height:calc(100vh - 40px);padding:0;border:1px solid #3a4b40;border-radius:16px;background:#0e1410;color:#e8ece6;box-shadow:0 20px 60px #000c}
dialog.rw-rules::backdrop{background:#000a}
.rw-rules-in{padding:20px 22px 22px;overflow:auto;max-height:calc(100vh - 40px);box-sizing:border-box}
.rw-rules h2{margin:0 0 4px!important;font-size:22px!important;color:#f4f6f2}
.rw-rules h3{margin:18px 0 6px!important;font-size:13px!important;letter-spacing:.16em;text-transform:uppercase;color:#91b19d}
.rw-rules p,.rw-rules li{font-size:15px!important;line-height:1.5;color:#d3dbd5!important;margin:0 0 6px!important}
.rw-rules ul{margin:0;padding-left:20px}
.rw-rules li.rw-sub{list-style:circle;margin-left:18px!important;font-weight:600;color:#eef2ec!important}
.rw-rules table{width:100%;border-collapse:collapse;font-size:14px;margin:4px 0}
.rw-rules th,.rw-rules td{white-space:nowrap;text-align:left;padding:7px 6px;border-bottom:1px solid #26332b;color:#d3dbd5}
.rw-rules th{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#8fa497}
.rw-rules-close{width:100%;margin-top:18px!important}
label.use-credit{margin:10px 0;padding:12px 14px;border:1px solid #8a6a2a;border-radius:12px;background:linear-gradient(90deg,#221b0c,#14120b);color:#f6e4ae;font-weight:700;cursor:pointer}
label.use-credit input{accent-color:#d6b25e;width:20px;height:20px}
.rw-card{border:1px solid #2f3d34;border-radius:16px;padding:20px;background:linear-gradient(160deg,#141c17,#0b0f0c)}
.rw-kicker{font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#91b19d}
.rw-wallet{position:relative;overflow:hidden;border-color:#6b5a2a;background:radial-gradient(130% 160% at 90% 0%,#2a2412 0%,#14120b 45%,#0b0d0a 100%)}
.rw-wallet::after{content:"";position:absolute;left:0;right:0;top:0;height:2px;background:linear-gradient(90deg,transparent,#d6b25e,transparent)}
.rw-balance{display:flex;align-items:baseline;gap:10px;margin:8px 0 4px;flex-wrap:wrap}
.rw-balance b{font-size:44px;line-height:1;color:#f6e4ae;font-variant-numeric:tabular-nums;letter-spacing:.01em}
.rw-balance span{font-size:13px;letter-spacing:.14em;text-transform:uppercase;color:#c4b48a}
.rw-wallet p{margin:6px 0 0!important;font-size:14px!important;color:#d9cfb2!important;line-height:1.5}
.rw-soon{margin-top:12px!important;padding:9px 12px;border:1px solid #8a6a2a;border-radius:10px;background:#211a0b;color:#f1d98f!important}
.rw-track{position:relative;display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:18px 0 6px}
.rw-rail{position:absolute;top:27px;height:8px;border-radius:99px;background:#1b251f;border:1px solid #2c3a31;overflow:hidden}
.rw-rail i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#6a4a2e,#b9c4cc 45%,#f6dc8c 75%,#eaf2fa);box-shadow:0 0 12px #f6dc8c55;transition:width .5s}
.rw-node{position:relative;display:grid;justify-items:center;text-align:center;gap:2px;min-width:0}
.rw-badge{width:62px;height:62px;border-radius:50%;display:grid;place-items:center;background:#0d130f;border:2px solid #2c3a31;margin-bottom:6px}
.rw-badge img{width:44px;height:44px;object-fit:contain}
.rw-node strong{font-size:13px;color:#eef2ec;letter-spacing:.02em;white-space:nowrap}
.rw-node b{font-size:17px;color:#e8ece6;font-variant-numeric:tabular-nums}
.rw-node small{max-width:100%;font-size:10px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#7f9486;overflow-wrap:anywhere;line-height:1.3}
.rw-node.is-earned .rw-badge{border-color:#9fd3ad;background:radial-gradient(circle at 35% 30%,#1d2d22,#0d130f)}
.rw-node.is-earned small{color:#9fd3ad}
.rw-node.is-next .rw-badge{border-color:#eaf2fa;box-shadow:0 0 0 4px #eaf2fa22,0 0 18px #cfe4ff55;animation:rwPulse 2.4s ease-in-out infinite}
.rw-node.is-next small{color:#eaf2fa}.rw-node.is-next b{color:#fff}
.rw-node.is-locked .rw-badge img{filter:grayscale(1);opacity:.45}.rw-node.is-locked strong,.rw-node.is-locked b{opacity:.55}
@keyframes rwPulse{50%{box-shadow:0 0 0 7px #eaf2fa11,0 0 26px #cfe4ff77}}
@media(prefers-reduced-motion:reduce){.rw-node.is-next .rw-badge{animation:none}}
.rw-callout{margin:12px 0 0!important;padding:10px 12px;border:1px solid #3c4b58;border-radius:10px;background:#111820;font-size:14px!important;color:#dfe9f3!important;line-height:1.45}
.rw-step{display:grid;grid-template-columns:46px 1fr auto;align-items:center;gap:12px;padding:10px 12px;border:1px solid #26332b;border-radius:12px;background:#0d130f}
.rw-step img{width:46px;height:46px;object-fit:contain}
.rw-step strong{display:block;font-size:16px;color:#eef2ec;letter-spacing:.03em}
.rw-step small{display:block;font-size:12px;color:#8fa497;margin-top:2px}
.rw-amt{font-size:18px;font-weight:800;color:#e8ece6;font-variant-numeric:tabular-nums;text-align:right}
.rw-chip{display:block;margin-top:3px;font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;text-align:right}
.rw-step.is-earned{border-color:#4e6b57;background:#101b14}.rw-step.is-earned .rw-chip{color:#9fd3ad}
.rw-step.is-next{border-color:#c9d6e3;background:linear-gradient(90deg,#18222c,#0d130f);box-shadow:0 0 0 1px #c9d6e333,0 8px 22px #0006}
.rw-step.is-next .rw-chip{color:#dfe9f3}.rw-step.is-next .rw-amt{color:#fff}
.rw-step.is-locked{opacity:.55}.rw-step.is-locked img{filter:grayscale(1)}.rw-step.is-locked .rw-chip{color:#7f9486}
.rw-streak{border-color:#3c4b58;background:radial-gradient(130% 160% at 10% 0%,#1d2833 0%,#0f1419 55%,#0b0d0a 100%)}
.rw-streak h3{margin:6px 0 4px!important;font-size:20px!important;color:#eef3f8}
.rw-streak p{margin:0!important;font-size:14px!important;color:#b9c6d2!important;line-height:1.5}
.rw-pips{display:grid;grid-template-columns:repeat(var(--n),1fr);gap:6px;margin:14px 0 8px}
.rw-pips i{height:10px;border-radius:99px;background:#1f2a33;border:1px solid #2e3c48}
.rw-pips i.on{background:linear-gradient(90deg,#9fb4c8,#eaf2fa);border-color:#eaf2fa}
.rw-streak.is-locked{opacity:.8}.rw-streak.is-locked .rw-pips i{background:#161d23}
.rw-hist{display:grid;gap:0;margin-top:8px}
.rw-row{display:grid;grid-template-columns:1fr auto;gap:4px 12px;padding:10px 0;border-bottom:1px solid #222d26}
.rw-row:last-child{border-bottom:0}
.rw-row strong{display:block;font-size:14px;color:#e8ece6}.rw-row small{display:block;margin-top:2px;font-size:12px;color:#8fa497}
.rw-row .rw-amt{font-size:15px}
.rw-row .rw-status{font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;text-align:right;color:#9fd3ad}
.rw-row .rw-status.used,.rw-row .rw-status.expired{color:#7f9486}
.rw-empty{color:#8fa497;font-size:14px;margin:8px 0 0}
.rw-fine{font-size:12px!important;color:#7f9486!important;margin:4px 2px 0!important}
@media(max-width:560px){.rw-card{padding:16px}.rw-balance b{font-size:38px}.rw-badge{width:54px;height:54px}.rw-badge img{width:38px;height:38px}.rw-rail{top:23px}.rw-node strong{font-size:12px}.rw-node b{font-size:15px}}
`;
  document.head.append(s);
}

export function mountRewards({client, mount, isOwner = () => false, openOwnerRewards = null}) {
  styles();
  const root = h('div', 'rw');
  mount.append(root);
  let data = null, rank = null, summary = null, watch = [], loading = null;
  const read = async q => { const {data, error} = await q; if (error) throw error; return data; };

  async function load() {
    if (loading) return loading;
    loading = (async () => {
      try {
        const [r, k] = await Promise.all([read(client.rpc('gac_my_rewards')), read(client.rpc('gac_my_rank'))]);
        data = r; rank = k?.[0] || null;
        summary = isOwner() ? await read(client.rpc('gac_owner_rewards_summary')).catch(() => null) : null;
        watch = isOwner() ? (await read(client.rpc('gac_owner_rank_watch')).catch(() => [])) || [] : [];
        render();
      } catch {
        if (!data) root.replaceChildren(h('p', 'rw-empty', 'Rank and credit could not load. Refresh to try again.'));
      } finally { loading = null; }
      return data;
    })();
    return loading;
  }

  function openRules() {
    const steps = data?.ladder || [], st = data?.streak || {};
    const dlg = h('dialog', 'rw-rules'); dlg.setAttribute('aria-label', 'Rank rules');
    const box = h('div', 'rw-rules-in');
    box.append(h('h2', '', 'Rank rules'), h('p', '', 'How ranks, rewards and GAC credit work right now.'));
    box.append(h('h3', '', 'Ranking up'), h('p', '', 'Join main collections to rank up. Minis and free groups never count.'));
    const t = h('table'); const hr = h('tr'); hr.append(h('th', '', 'Rank'), h('th', '', 'Collections'), h('th', '', 'Credit (once)'));
    t.append(hr);
    for (const s of steps) { const r = h('tr'); r.append(h('td', '', s.label), h('td', '', String(s.threshold)), h('td', '', money(s.amount_cents))); t.append(r); }
    box.append(t);
    box.append(h('h3', '', 'Missing collections'));
    const ul = h('ul');
    for (const line of ['Missing one won’t reset your progress.',
      'Only a miss streak drops you a rank:',
      'Regular & Dedicated: 5 in a row',
      'Veteran & GAC Legend: 10 in a row',
      'Join any main collection to clear your misses.']) ul.append(h('li', line.includes(' in a row') && !line.startsWith('Only') ? 'rw-sub' : '', line));
    box.append(ul);
    box.append(h('h3', '', 'GAC Legend streak'), h('p', '', 'At GAC Legend, join ' + (st.every || 5) + ' main collections in a row to earn ' + money(st.cents) + ' credit, again every ' + (st.every || 5) + '. Missing one resets the streak.'));
    box.append(h('h3', '', 'Using GAC credit'));
    const cu = h('ul');
    for (const line of ['Credit only pays for logo numbers.',
      'Turn on “Use my GAC credit” at checkout. If your numbers cost more, you pay the difference by card.',
      'Credit expires ' + (data?.expiry_months || 3) + ' months after it is earned. We remind you a week before.',
      'Credit is not cash and cannot be transferred.']) cu.append(h('li', '', line));
    box.append(cu, h('p', '', 'GAC may update these rules. This page always shows the current ones.'));
    const close = h('button', 'rw-rules-close', 'Close'); close.type = 'button'; close.onclick = () => dlg.close();
    box.append(close); dlg.append(box);
    dlg.addEventListener('close', () => dlg.remove());
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    document.body.append(dlg);
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    close.focus();
  }

  function renderOwner() {
    const card = h('section', 'rw-owner');
    const badge = h('div', 'rw-owner-badge'); const img = h('img'); img.src = '/assets/gac-mark-transparent.svg'; img.alt = 'GAC'; badge.append(img, h('span', 'rw-owner-plate', 'OWNER'));
    const text = h('div'); text.append(h('span', 'rw-owner-kicker', 'Gassett Arms Company'), h('h2', '', 'Founder'), h('p', '', 'Members see their rank, credit and progress here. This is how your rewards program stands today.'));
    card.append(badge, text); root.append(card);
    const sum = h('section', 'rw-card rw-sum');
    sum.append(h('span', 'rw-kicker', 'Rewards program · ' + (summary?.enabled ? 'On' : 'Off')));
    if (summary) {
      const ranks = h('div', 'rw-ranks');
      for (const lv of [1, 2, 3, 4]) {
        const key = KEYS[lv], cell = h('div', 'rw-rk'), im = h('img'); im.src = emblemSrc(key); im.alt = '';
        cell.append(im, h('b', '', String(summary.levels?.[lv] ?? 0)), h('small', '', RANK_META[key].label)); ranks.append(cell);
      }
      const ranked = [1, 2, 3, 4].reduce((t, l) => t + Number(summary.levels?.[l] || 0), 0);
      const m = h('div', 'rw-money');
      const a = h('div'); a.append(h('b', '', money(summary.outstanding_cents)), h('small', '', 'Credit outstanding'));
      const b = h('div'); b.append(h('b', '', money(summary.expiring_soon_cents)), h('small', '', 'Expiring in 7 days'));
      m.append(a, b);
      sum.append(ranks, h('p', 'rw-fine', ranked + ' of ' + (summary.members || 0) + ' active members hold a rank.'), m);
    } else sum.append(h('p', 'rw-empty', 'The summary could not load. Refresh to try again.'));
    if (openOwnerRewards) { const go = h('button', 'rw-manage', 'Manage rewards'); go.type = 'button'; go.onclick = openOwnerRewards; sum.append(go); }
    root.append(sum);

    // Who is close to a reward
    const close = watch.filter(w => (w.to_next != null && Number(w.to_next) <= 2 && Number(w.next_reward_cents) > 0) || (w.streak_left != null && Number(w.streak_left) <= 2))
      .sort((a, b) => Math.min(a.to_next ?? 99, a.streak_left ?? 99) - Math.min(b.to_next ?? 99, b.streak_left ?? 99) || String(a.callsign).localeCompare(String(b.callsign)));
    const closeCard = h('section', 'rw-card');
    closeCard.append(h('span', 'rw-kicker', 'Close to a reward · 2 collections or less'));
    const cl = h('div', 'rw-list');
    if (!close.length) cl.append(h('p', 'rw-empty', 'Nobody is within 2 collections of a reward right now.'));
    addRows(cl, close, w => {
      const streak = w.streak_left != null && Number(w.streak_left) <= 2 && !(w.to_next != null && Number(w.to_next) <= 2 && Number(w.next_reward_cents) > 0);
      const n = streak ? Number(w.streak_left) : Number(w.to_next);
      return {
        title: w.callsign,
        sub: (w.level_label || 'No rank yet') + ' · ' + w.played + ' collection' + (w.played === 1 ? '' : 's') + (Number(w.open_now) ? ' + ' + w.open_now + ' open' : ''),
        amt: streak ? money(data?.streak?.cents) : money(w.next_reward_cents),
        tag: n === 0 ? (streak ? 'Streak bonus next' : w.next_label + ' when open closes') : n + ' to ' + (streak ? 'streak bonus' : w.next_label),
        soon: n <= 1
      };
    });
    closeCard.append(cl); root.append(closeCard);

    // Who holds credit
    const holders = watch.filter(w => Number(w.balance_cents) > 0).sort((a, b) => Number(b.balance_cents) - Number(a.balance_cents) || String(a.callsign).localeCompare(String(b.callsign)));
    const credCard = h('section', 'rw-card');
    credCard.append(h('span', 'rw-kicker', 'Member credit balances'));
    const cr = h('div', 'rw-list');
    if (!holders.length) cr.append(h('p', 'rw-empty', 'No member has credit right now.'));
    addRows(cr, holders, w => ({title: w.callsign, sub: w.level_label || 'No rank yet', amt: money(w.balance_cents), tag: 'Available', soon: false}));
    credCard.append(cr); root.append(credCard);
  }

  // Shows the first 8 rows, with a button for the rest.
  function addRows(list, rows, fmt) {
    const draw = all => {
      list.querySelectorAll('.rw-li,.rw-more').forEach(n => n.remove());
      for (const w of (all ? rows : rows.slice(0, 8))) {
        const f = fmt(w), row = h('div', 'rw-li'), left = h('div'), right = h('div');
        left.append(h('strong', '', f.title), h('small', '', f.sub));
        right.append(h('div', 'rw-amt', f.amt), h('span', 'rw-tag' + (f.soon ? ' soon' : ''), f.tag));
        row.append(left, right); list.append(row);
      }
      if (!all && rows.length > 8) { const more = h('button', 'rw-more secondary', 'Show all ' + rows.length); more.type = 'button'; more.onclick = () => draw(true); list.append(more); }
    };
    draw(false);
  }

  function render() {
    root.replaceChildren();
    const owner = isOwner();
    if (owner) renderOwner();
    else {
    // 1. Rank
    const rankWrap = h('div'); renderRankCard(rankWrap, rank, (data.ladder || []).map(s => s.threshold)); root.append(rankWrap);

    // 2. Wallet
    const wallet = h('section', 'rw-card rw-wallet');
    const bal = h('div', 'rw-balance'); bal.append(h('b', '', money(data.balance_cents)), h('span', '', 'GAC credit'));
    wallet.append(h('span', 'rw-kicker', 'Your credit'), bal,
      h('p', '', 'Use it on logo numbers by turning on “Use my GAC credit” at checkout. If your numbers cost more than your credit, you pay the difference by card. Credit is not cash and cannot be transferred.'));
    const open = (data.credits || []).filter(c => c.status === 'available').sort((a, b) => new Date(a.expires_at) - new Date(b.expires_at));
    if (open.length) {
      const next = open[0], d = daysLeft(next.expires_at);
      wallet.append(h('p', d <= 14 ? 'rw-soon' : '', money(next.remaining_cents) + ' expires ' + day(next.expires_at) + (d <= 14 ? ' · ' + d + ' day' + (d === 1 ? '' : 's') + ' left' : '') + '.'));
    }
    root.append(wallet);
    }

    // 3. Rank rewards as a progression track
    const ladderCard = h('section', 'rw-card');
    const head = h('div', 'rw-head');
    const rulesBtn = h('button', 'rw-rulesbtn', 'Rank rules'); rulesBtn.type = 'button'; rulesBtn.onclick = openRules;
    head.append(h('span', 'rw-kicker', 'Rank rewards · earned once each'), rulesBtn);
    ladderCard.append(head);
    const steps = data.ladder || [];
    const played = Number(data.played) || 0, openNow = Number(data.open) || 0;
    const nextStep = steps.find(s => !s.reached) || null;
    // Fill: nodes sit at the centre of four equal columns; each segment fills by collections toward that rank.
    const centre = i => (i + 0.5) / steps.length * 100;
    let fill = 0;
    if (!nextStep) fill = centre(steps.length - 1);
    else {
      const i = steps.indexOf(nextStep), prev = i ? Number(steps[i - 1].threshold) : 0, goal = Number(nextStep.threshold) || 1;
      const from = i ? centre(i - 1) : 0, frac = Math.max(0, Math.min(1, (played - prev) / Math.max(1, goal - prev)));
      fill = from + frac * (centre(i) - from);
    }
    const track = h('div', 'rw-track');
    const rail = h('div', 'rw-rail'); rail.style.left = '0'; rail.style.right = (100 - centre(steps.length - 1)) + '%';
    const bar = h('i'); bar.style.width = (fill / centre(steps.length - 1) * 100).toFixed(1) + '%'; rail.append(bar);
    track.append(rail);
    for (const s of steps) {
      const key = KEYS[s.level];
      const state = s.earned || s.reached ? 'is-earned' : s === nextStep ? 'is-next' : 'is-locked';
      const node = h('div', 'rw-node ' + state);
      const badge = h('div', 'rw-badge'); const img = h('img'); img.src = emblemSrc(key); img.alt = ''; img.decoding = 'async'; badge.append(img);
      const left = Math.max(0, Number(s.threshold) - played - openNow);
      node.append(badge, h('strong', '', RANK_META[key].label), h('b', '', money(s.amount_cents)),
        h('small', '', s.earned ? 'Earned' : s.reached ? 'Reached' : s === nextStep ? (left ? left + ' to go' : 'Next close') : 'At ' + s.threshold));
      track.append(node);
    }
    ladderCard.append(track);
    const call = h('p', 'rw-callout');
    if (nextStep) {
      const left = Math.max(0, Number(nextStep.threshold) - played - openNow);
      call.textContent = played + ' of ' + nextStep.threshold + ' collections · ' + (left ? left + ' more to unlock ' : 'unlocks when your current collection closes: ') + nextStep.label + ' and ' + money(nextStep.amount_cents) + ' credit.';
    } else call.textContent = 'Every rank reward collected. Keep joining at GAC Legend to earn streak bonuses.';
    ladderCard.append(call);
    root.append(ladderCard);

    // 4. GAC Legend streak
    const st = data.streak || {}, every = Number(st.every) || 7, run = Number(st.run) || 0, inCycle = run % every;
    const streak = h('section', 'rw-card rw-streak' + (st.is_legend ? '' : ' is-locked'));
    streak.append(h('span', 'rw-kicker', 'GAC Legend streak'), h('h3', '', money(st.cents) + ' every ' + every + ' joined in a row'));
    const pips = h('div', 'rw-pips'); pips.style.setProperty('--n', every);
    for (let i = 0; i < every; i++) pips.append(h('i', i < inCycle ? 'on' : ''));
    streak.append(pips);
    if (!st.is_legend) streak.append(h('p', '', 'Unlocks at GAC Legend. Join ' + every + ' main collections in a row to earn ' + money(st.cents) + ', again and again. Missing one resets the streak.'));
    else streak.append(h('p', '', inCycle + ' of ' + every + ' joined · ' + (every - inCycle) + ' more in a row for your next ' + money(st.cents) + '. Missing one resets it.'));
    root.append(streak);

    if (owner) return;
    // 5. History
    const hist = h('section', 'rw-card');
    hist.append(h('span', 'rw-kicker', 'Credit history'));
    const list = h('div', 'rw-hist');
    if (!(data.credits || []).length) list.append(h('p', 'rw-empty', 'No credit yet. Rank up to earn your first reward.'));
    for (const c of data.credits || []) {
      const row = h('div', 'rw-row');
      const left = h('div'); left.append(h('strong', '', c.label),
        h('small', '', 'Earned ' + day(c.earned_at) + ' · ' + (c.status === 'expired' ? 'Expired ' : 'Expires ') + day(c.expires_at)));
      const right = h('div');
      right.append(h('div', 'rw-amt', c.status === 'available' && c.remaining_cents !== c.amount_cents ? money(c.remaining_cents) + ' of ' + money(c.amount_cents) : money(c.amount_cents)),
        h('div', 'rw-status ' + c.status, c.status === 'available' ? 'Available' : c.status === 'used' ? 'Used' : 'Expired'));
      row.append(left, right);
      list.append(row);
    }
    hist.append(list);
    root.append(hist, h('p', 'rw-fine', 'Credit expires ' + (data.expiry_months || 3) + ' months after it is earned. Ranks are checked when each main collection is recognized; minis never count.'));
  }

  return {
    load,
    balance: async () => Number((await load())?.balance_cents) || 0,
    cachedBalance: () => Number(data?.balance_cents) || 0,
    clear() { data = null; rank = null; root.replaceChildren(); }
  };
}

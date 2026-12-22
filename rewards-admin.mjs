// Owner: Members & Messages > Rank rewards & credit, in three tabs:
//   Settings      – rewards on/pause, rank requirements, reward amounts, GAC Legend streak, expiry
//   Give credit   – add credit to one member
//   Member credit – each member's balance and credit history (remove unused gifts)
import {mountSimpleTabs} from './simple-tabs.mjs?v=7-fit';
export function mountRewardsAdmin({client, addAdmin, action, status}) {
  const panel = addAdmin('rewards', 'Rank rewards & credit', `<div class="card rwa">
<style>
.rwa h2{margin-top:0}.rwa h3{margin:22px 0 8px}
.rwa-state{padding:10px 12px;border-radius:10px;border:1px solid #485c4c;margin:0 0 10px;font-weight:700}
.rwa-state[data-on=true]{border-color:#86b495;background:#13251a}.rwa-state[data-on=false]{border-color:#b27b58;background:#241810}
.rwa-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.rwa-grid label{display:grid;gap:4px;margin:0;font-size:13px}.rwa-grid input{width:100%;box-sizing:border-box;margin:0}
.rwa-row{display:grid;grid-template-columns:1fr auto;gap:2px 12px;padding:10px 0;border-bottom:1px solid #35473b}
.rwa-row small{color:#b7c3bb}.rwa-row b{font-variant-numeric:tabular-nums}
.rwa details{border-bottom:1px solid #35473b}.rwa summary{cursor:pointer;padding:10px 0;list-style:none;display:flex;justify-content:space-between;gap:10px}
.rwa summary::-webkit-details-marker{display:none}.rwa details p{margin:4px 0 8px;font-size:13px;color:#b7c3bb}
.rwa-total{margin:10px 0;font-size:15px}
.rwa input[type=search]{max-width:320px}
@media(max-width:520px){.rwa-grid{grid-template-columns:1fr}}
</style>
<h2>Rank rewards &amp; credit</h2>
<div id="rwaTabs">
<div id="rwaTabSettings">
<div id="rwaState" class="rwa-state"></div>
<button id="rwaToggle" type="button" class="secondary"></button>
<form id="rwaForm">
<h3>Rank requirements</h3>
<p class="small">Finished main collections needed for each rank (minis, tests and free groups never count). This changes ranks site-wide right away: online bar, recognition wheel, My profile and rewards. Missed-collection drop rules stay the same.</p>
<div class="rwa-grid">
<label>Regular<input id="rwaT1" type="number" min="2" max="500" step="1" required></label>
<label>Dedicated<input id="rwaT2" type="number" min="3" max="500" step="1" required></label>
<label>Veteran<input id="rwaT3" type="number" min="4" max="500" step="1" required></label>
<label>GAC Legend<input id="rwaT4" type="number" min="5" max="500" step="1" required></label>
</div>
<h3>Rank reward amounts</h3>
<p class="small">Paid once per rank. Changes apply to credit earned from now on; credit already earned keeps its amount.</p>
<div class="rwa-grid">
<label>Regular ($)<input id="rwaR1" type="number" min="0.01" max="1000" step="0.01" required></label>
<label>Dedicated ($)<input id="rwaR2" type="number" min="0.01" max="1000" step="0.01" required></label>
<label>Veteran ($)<input id="rwaR3" type="number" min="0.01" max="1000" step="0.01" required></label>
<label>GAC Legend ($)<input id="rwaR4" type="number" min="0.01" max="1000" step="0.01" required></label>
</div>
<h3>GAC Legend streak</h3>
<p class="small">Members at GAC Legend earn the bonus each time they join this many main collections in a row. Missing one resets their streak. A new interval counts from each member's current streak.</p>
<div class="rwa-grid">
<label>Streak interval (collections in a row)<input id="rwaStreakEvery" type="number" min="1" max="100" step="1" required></label>
<label>Streak bonus ($)<input id="rwaStreakCents" type="number" min="0.01" max="1000" step="0.01" required></label>
</div>
<h3>Expiry</h3>
<div class="rwa-grid">
<label>Credit expires after (months)<input id="rwaExpiry" type="number" min="1" max="36" step="1" required></label>
</div>
<button type="submit">Save rank &amp; reward settings</button>
</form>
</div>
<div id="rwaTabGive">
<h3>Give credit to a member</h3>
<p class="small">Adds GAC credit to one member's account and sends them a notification. It works like rank credit: logo numbers only, turned on at checkout, and it expires on the same schedule.</p>
<form id="rwaGive">
<label for="rwaGiveFind">Find a member</label>
<input id="rwaGiveFind" type="search" placeholder="Type a callsign or name" autocomplete="off">
<label for="rwaGiveMember">Member</label>
<select id="rwaGiveMember" required></select>
<div class="rwa-grid">
<label>Amount ($)<input id="rwaGiveAmount" type="number" min="0.01" max="1000" step="0.01" required></label>
<label>Reason (members see this)<input id="rwaGiveReason" type="text" maxlength="80" placeholder="e.g. Thanks for the referral"></label>
</div>
<button type="submit">Give credit</button>
</form>
</div>
<div id="rwaTabMembers">
<h3>Member credit</h3>
<input id="rwaFind" type="search" placeholder="Find a member" aria-label="Find a member's credit">
<div id="rwaMembers"></div>
</div>
</div>
</div>`);
  const $ = id => panel.querySelector('#' + id);
  mountSimpleTabs({panel: $('rwaTabs'), tabs: [['settings', 'Settings', [$('rwaTabSettings')]], ['give', 'Give credit', [$('rwaTabGive')]], ['members', 'Member credit', [$('rwaTabMembers')]]]});
  const read = async q => { const {data, error} = await q; if (error) throw error; return data; };
  const money = c => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format((Number(c) || 0) / 100);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  let owner = false, settings = null, members = [], people = [];

  function renderState() {
    const on = !!settings?.enabled;
    $('rwaState').dataset.on = String(on);
    $('rwaState').textContent = on ? 'REWARDS ON · credit is granted automatically at each main collection recognition' : 'REWARDS PAUSED · no new rank or streak credit is granted';
    $('rwaToggle').textContent = on ? 'Pause automatic rewards' : 'Turn rewards back on';
    const r = settings?.rank_cents || [];
    ['rwaR1', 'rwaR2', 'rwaR3', 'rwaR4'].forEach((id, i) => { $(id).value = r[i] ? (r[i] / 100).toFixed(2) : ''; });
    const t = settings?.rank_thresholds || [];
    ['rwaT1', 'rwaT2', 'rwaT3', 'rwaT4'].forEach((id, i) => { $(id).value = t[i] || ''; });
    $('rwaStreakCents').value = settings ? (settings.streak_cents / 100).toFixed(2) : '';
    $('rwaStreakEvery').value = settings?.streak_every || '';
    $('rwaExpiry').value = settings?.expiry_months || '';
  }
  function renderMembers() {
    const box = $('rwaMembers'), q = ($('rwaFind').value || '').trim().toLowerCase(); box.replaceChildren();
    const list = members.filter(m => !q || m.callsign.toLowerCase().includes(q));
    if (!list.length) { box.append(el('p', members.length ? 'No member matches.' : 'No member has earned credit yet.', 'small')); return; }
    for (const m of list) {
      const d = el('details'), s = el('summary');
      s.append(el('strong', m.callsign), el('span', money(m.balance_cents) + ' available'));
      d.append(s, el('p', 'Earned ' + money(m.earned_cents) + ' · used ' + money(m.used_cents) + ' · GAC Legend run ' + m.streak_run));
      for (const c of m.credits || []) {
        const line = el('p', c.label + ' · ' + money(c.amount_cents) + (c.remaining_cents !== c.amount_cents ? ' (' + money(c.remaining_cents) + ' left)' : '') + ' · ' + (c.source === 'backcredit' ? 'back-credit · ' : c.source === 'owner' ? 'given by you · ' : '') + 'expires ' + new Date(c.expires_at).toLocaleDateString());
        if (c.source === 'owner' && !Number(c.used_cents)) {
          const rm = el('button', 'Remove', 'secondary'); rm.type = 'button'; rm.style.marginLeft = '8px'; rm.style.minHeight = '32px'; rm.style.padding = '4px 12px';
          rm.onclick = () => action(async () => {
            if (!confirm('Remove ' + money(c.amount_cents) + ' credit from ' + m.callsign + '? They are not notified.')) return;
            await read(client.rpc('gac_owner_remove_credit', {p_credit: c.id}));
            await load(); status('Removed ' + money(c.amount_cents) + ' credit from ' + m.callsign + '.');
          });
          line.append(rm);
        }
        d.append(line);
      }
      box.append(d);
    }
  }
  async function load() {
    if (!owner) return;
    const [s, m] = await Promise.all([read(client.rpc('gac_owner_reward_settings')), read(client.rpc('gac_owner_member_credits'))]);
    if (!owner) return;
    settings = s; members = m || [];
    renderState(); renderMembers();
  }
  const cents = id => Math.round(Number($(id).value) * 100);
  $('rwaForm').onsubmit = e => { e.preventDefault(); action(async () => {
    const thresholds = ['rwaT1', 'rwaT2', 'rwaT3', 'rwaT4'].map(id => Math.round(Number($(id).value)));
    if (!thresholds.every((v, i) => i === 0 || v > thresholds[i - 1])) throw Error('Each rank must need more collections than the one before it.');
    const old = settings?.rank_thresholds || [];
    if (thresholds.some((v, i) => v !== old[i]) && !confirm('Change rank requirements to Regular ' + thresholds[0] + ', Dedicated ' + thresholds[1] + ', Veteran ' + thresholds[2] + ', GAC Legend ' + thresholds[3] + '? Every member\'s rank updates right away. Anyone who newly reaches a rank is credited at the next main collection recognition (when rewards are on).')) return;
    settings = await read(client.rpc('gac_owner_save_reward_settings', {p_rank_cents: ['rwaR1', 'rwaR2', 'rwaR3', 'rwaR4'].map(cents), p_rank_thresholds: thresholds, p_streak_every: Number($('rwaStreakEvery').value), p_streak_cents: cents('rwaStreakCents'), p_expiry_months: Number($('rwaExpiry').value)}));
    await load(); status('Rank and reward settings saved.');
  }); };
  $('rwaToggle').onclick = () => action(async () => {
    const turnOn = !settings?.enabled;
    if (!turnOn && !confirm('Pause automatic rewards? Members keep the credit they have. No new rank or streak credit is granted until you turn rewards back on.')) return;
    settings = await read(client.rpc('gac_owner_set_rewards_enabled', {p_enabled: turnOn}));
    await load(); status(turnOn ? 'Rewards are on.' : 'Automatic rewards paused. Credit already earned still works.');
  });
  $('rwaFind').oninput = renderMembers;
  function renderPeople() {
    const sel = $('rwaGiveMember'), keep = sel.value, q = ($('rwaGiveFind').value || '').trim().toLowerCase(); sel.replaceChildren();
    const matches = people.filter(m => m.status === 'active' && (!q || (m.callsign + ' ' + (m.full_name || '') + ' ' + (m.contact_email || '')).toLowerCase().includes(q))).sort((a, b) => String(a.callsign).localeCompare(String(b.callsign)));
    const ph = el('option', q ? (matches.length ? matches.length + ' match' + (matches.length === 1 ? '' : 'es') + ' · choose one' : 'No members match') : 'Choose a member'); ph.value = ''; sel.append(ph);
    for (const m of matches) { const o = el('option', m.callsign + (m.full_name ? ' · ' + m.full_name : '')); o.value = m.user_id; sel.append(o); }
    sel.value = matches.some(m => m.user_id === keep) ? keep : matches.length === 1 ? matches[0].user_id : '';
  }
  $('rwaGiveFind').oninput = renderPeople;
  $('rwaGive').onsubmit = e => { e.preventDefault(); action(async () => {
    const who = people.find(m => m.user_id === $('rwaGiveMember').value);
    if (!who) throw Error('Choose a member.');
    const cents = Math.round(Number($('rwaGiveAmount').value) * 100), reason = $('rwaGiveReason').value.trim();
    if (!(cents >= 1)) throw Error('Enter an amount.');
    if (!confirm('Give ' + money(cents) + ' GAC credit to ' + who.callsign + (reason ? ' for "' + reason + '"' : '') + '? They get a notification.')) return;
    await read(client.rpc('gac_owner_give_credit', {p_user: who.user_id, p_cents: cents, p_reason: reason}));
    $('rwaGiveAmount').value = ''; $('rwaGiveReason').value = ''; $('rwaGiveFind').value = ''; renderPeople();
    await load(); status('Gave ' + money(cents) + ' GAC credit to ' + who.callsign + '.');
  }); };
  return {
    sync(isOwner) { owner = isOwner; if (owner) return load(); },
    setMembers(list) { people = Array.isArray(list) ? list : []; renderPeople(); },
    load,
    clear() { owner = false; settings = null; members = []; people = []; renderPeople(); $('rwaMembers').replaceChildren(); }
  };
}

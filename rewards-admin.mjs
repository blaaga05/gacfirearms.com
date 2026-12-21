// Owner: Members & Messages > Rank rewards & credit.
// Edit reward amounts, review back-credit before it is granted, turn rewards on/off, and see each member's credit.
export function mountRewardsAdmin({client, addAdmin, action, status}) {
  const panel = addAdmin('rewards', 'Rank rewards & credit', `<div class="card rwa">
<style>
.rwa h2{margin-top:0}.rwa h3{margin:22px 0 8px}
.rwa-state{padding:10px 12px;border-radius:10px;border:1px solid #485c4c;margin:8px 0 14px;font-weight:700}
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
<div id="rwaState" class="rwa-state"></div>
<form id="rwaForm">
<h3>Rank requirements</h3>
<p class="small">Finished main collections needed for each rank (minis and tests never count). This changes ranks site-wide right away: online bar, recognition wheel, My profile and rewards. Missed-collection drop rules stay the same.</p>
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
<h3>Back-credit for members who already ranked up</h3>
<p class="small">Nothing is credited until you approve. Expiry starts the day you approve. Approving also turns rewards on, so new rank-ups and GAC Legend streaks are credited automatically when each main collection is recognized.</p>
<div id="rwaBack"></div>
<button id="rwaApprove" type="button">Approve back-credit &amp; turn on rewards</button>
<button id="rwaToggle" type="button" class="secondary"></button>
<h3>Member credit</h3>
<input id="rwaFind" type="search" placeholder="Find a member" aria-label="Find a member's credit">
<div id="rwaMembers"></div>
</div>`);
  const $ = id => panel.querySelector('#' + id);
  const read = async q => { const {data, error} = await q; if (error) throw error; return data; };
  const money = c => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format((Number(c) || 0) / 100);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  let owner = false, settings = null, members = [], back = [];

  function renderState() {
    const on = !!settings?.enabled;
    $('rwaState').dataset.on = String(on);
    $('rwaState').textContent = on ? 'REWARDS ON · credit is granted automatically at each main collection recognition' : 'REWARDS OFF · nothing is granted until you approve back-credit below';
    $('rwaToggle').textContent = on ? 'Pause automatic rewards' : 'Turn on rewards without back-credit';
    const r = settings?.rank_cents || [];
    ['rwaR1', 'rwaR2', 'rwaR3', 'rwaR4'].forEach((id, i) => { $(id).value = r[i] ? (r[i] / 100).toFixed(2) : ''; });
    const t = settings?.rank_thresholds || [];
    ['rwaT1', 'rwaT2', 'rwaT3', 'rwaT4'].forEach((id, i) => { $(id).value = t[i] || ''; });
    $('rwaStreakCents').value = settings ? (settings.streak_cents / 100).toFixed(2) : '';
    $('rwaStreakEvery').value = settings?.streak_every || '';
    $('rwaExpiry').value = settings?.expiry_months || '';
  }
  function renderBack() {
    const box = $('rwaBack'); box.replaceChildren();
    if (!back.length) { box.append(el('p', 'No back-credit is waiting. Everyone who ranked up has been credited.', 'small')); $('rwaApprove').hidden = !!settings?.enabled; return; }
    $('rwaApprove').hidden = false;
    for (const b of back) {
      const row = el('div', null, 'rwa-row');
      row.append(el('strong', b.callsign), el('b', money(b.amount_cents)),
        el('small', (b.rewards || []).join(' + ') + ' · highest ' + b.peak_label + ' · now ' + b.current_label + (b.master_run ? ' · GAC Legend run ' + b.master_run : '')));
      box.append(row);
    }
    box.append(el('p', back.length + ' member' + (back.length === 1 ? '' : 's') + ' · ' + money(back.reduce((s, b) => s + b.amount_cents, 0)) + ' total', 'rwa-total'));
  }
  function renderMembers() {
    const box = $('rwaMembers'), q = ($('rwaFind').value || '').trim().toLowerCase(); box.replaceChildren();
    const list = members.filter(m => !q || m.callsign.toLowerCase().includes(q));
    if (!list.length) { box.append(el('p', members.length ? 'No member matches.' : 'No member has earned credit yet.', 'small')); return; }
    for (const m of list) {
      const d = el('details'), s = el('summary');
      s.append(el('strong', m.callsign), el('span', money(m.balance_cents) + ' available'));
      d.append(s, el('p', 'Earned ' + money(m.earned_cents) + ' · used ' + money(m.used_cents) + ' · GAC Legend run ' + m.streak_run));
      for (const c of m.credits || []) d.append(el('p', c.label + ' · ' + money(c.amount_cents) + (c.remaining_cents !== c.amount_cents ? ' (' + money(c.remaining_cents) + ' left)' : '') + ' · ' + (c.source === 'backcredit' ? 'back-credit · ' : '') + 'expires ' + new Date(c.expires_at).toLocaleDateString()));
      box.append(d);
    }
  }
  async function load() {
    if (!owner) return;
    const [s, b, m] = await Promise.all([read(client.rpc('gac_owner_reward_settings')), read(client.rpc('gac_owner_backcredit_preview')), read(client.rpc('gac_owner_member_credits'))]);
    if (!owner) return;
    settings = s; back = b || []; members = m || [];
    renderState(); renderBack(); renderMembers();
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
  $('rwaApprove').onclick = () => action(async () => {
    const total = back.reduce((s, b) => s + b.amount_cents, 0);
    if (!confirm('Credit ' + money(total) + ' to ' + back.length + ' member' + (back.length === 1 ? '' : 's') + ' and turn on automatic rewards? Each member gets a push notification.')) return;
    const r = await read(client.rpc('gac_owner_approve_backcredit'));
    await load(); status('Back-credit approved: ' + r.granted + ' reward' + (r.granted === 1 ? '' : 's') + ' · ' + money(r.amount_cents) + '. Rewards are on.');
  });
  $('rwaToggle').onclick = () => action(async () => {
    const turnOn = !settings?.enabled;
    if (turnOn && back.length && !confirm('Members who already ranked up have not been back-credited. Turning rewards on now credits them automatically at the next main collection recognition. Continue?')) return;
    settings = await read(client.rpc('gac_owner_set_rewards_enabled', {p_enabled: turnOn}));
    await load(); status(turnOn ? 'Rewards are on.' : 'Automatic rewards paused. Credit already earned still works.');
  });
  $('rwaFind').oninput = renderMembers;
  return {
    sync(isOwner) { owner = isOwner; if (owner) return load(); },
    load,
    clear() { owner = false; settings = null; members = []; back = []; $('rwaMembers').replaceChildren(); $('rwaBack').replaceChildren(); }
  };
}

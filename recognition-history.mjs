// Owner "Recognition history": one card per callsign group, newest group first, two-line rows per win.
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const fmtDate = (v) => new Date(v).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDay = (v) => new Date(v).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
const STYLE = `.rh-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 14px}.rh-bar select,.rh-bar input[type=search]{min-height:40px;flex:1 1 180px;max-width:100%}.rh-bar label{flex:0 0 auto}.rh-bar label{display:flex;align-items:center;gap:6px;margin:0;font-size:14px}.rh-group{border:1px solid #2c3a31;border-radius:8px;background:#0f1411;margin:0 0 14px;padding:12px 14px}.rh-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 12px;margin:0 0 8px}.rh-head h3{margin:0;font-size:18px;color:#e8d29a}.rh-tag{font-size:12px;padding:1px 8px;border:1px solid #6b5a30;border-radius:999px;color:#e8d29a}.rh-meta{font-size:13px;color:#aab3ad}.rh-row{padding:9px 0;border-top:1px solid #1f2a23}.rh-top{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px}.rh-win{font-weight:700;color:#e8d29a;overflow-wrap:anywhere}.rh-when{font-size:13px;color:#aab3ad}.rh-who{font-size:14px;margin-top:2px;overflow-wrap:anywhere}.rh-who a{text-decoration:underline;color:#b7c8a8}.rh-more{margin-top:6px;min-height:36px}`;
export function renderRecognitionHistory(mount, records) {
  mount.replaceChildren();
  if (!document.getElementById('rhStyle')) { const s = el('style', STYLE); s.id = 'rhStyle'; document.head.append(s); }
  if (!records.length) { mount.append(el('p', 'No recognition records yet.')); return; }
  const groupOf = (r) => r.gac_collections?.callsign || 'Other';
  const isTest = (r) => !!r.gac_collections?.is_test;
  const isMini = (r) => /(^|[^a-z0-9])mini([^a-z0-9]|$)/i.test(groupOf(r));
  const names = [...new Set(records.map(groupOf))];
  const state = { group: '', q: '', hideTest: false, minis: '', open: new Set() };
  const bar = el('div', undefined, 'rh-bar');
  const sel = el('select'); sel.setAttribute('aria-label', 'Group');
  sel.append(new Option('All groups', '')); for (const n of names) sel.append(new Option(n, n));
  const search = el('input'); search.type = 'search'; search.placeholder = 'Search callsign, name or email'; search.setAttribute('aria-label', 'Search recognitions');
  const hideLabel = el('label'); const hide = el('input'); hide.type = 'checkbox'; hideLabel.append(hide, document.createTextNode('Hide test groups'));
  const kind = el('select'); kind.setAttribute('aria-label', 'Minis');
  kind.append(new Option('Minis and full groups', ''), new Option('Full groups only', 'hide'), new Option('Minis only', 'only'));
  bar.append(sel, kind, search, hideLabel);
  const list = el('div');
  mount.append(bar, list);
  const matches = (r) => {
    if (state.group && groupOf(r) !== state.group) return false;
    if (state.hideTest && isTest(r)) return false;
    if (state.minis === 'hide' && isMini(r)) return false;
    if (state.minis === 'only' && !isMini(r)) return false;
    if (!state.q) return true;
    const p = r.gac_profiles || {};
    return [r.selected_callsign, p.full_name, p.contact_email, p.phone, groupOf(r)].join(' ').toLowerCase().includes(state.q);
  };
  const row = (r) => {
    const p = r.gac_profiles || {}, d = el('div', undefined, 'rh-row');
    const top = el('div', undefined, 'rh-top');
    top.append(el('span', '#' + r.edition_number + ' · Spin ' + (r.spin_number || 1) + ' · ' + (r.selected_callsign || ''), 'rh-win'), el('span', fmtDate(r.selected_at), 'rh-when'));
    const who = el('div', undefined, 'rh-who'); who.append(document.createTextNode((p.full_name || 'Member') + ' · '));
    if (p.contact_email) { const a = el('a', p.contact_email); a.href = 'mailto:' + encodeURIComponent(p.contact_email.trim()); who.append(a); } else who.append(document.createTextNode('no email'));
    who.append(document.createTextNode(' · '));
    const digits = String(p.phone || '').replace(/[^\d+]/g, '');
    if (digits) { const a = el('a', p.phone); a.href = 'tel:' + digits; who.append(a); } else who.append(document.createTextNode('no phone'));
    d.append(top, who); return d;
  };
  const render = () => {
    list.replaceChildren();
    const by = new Map();
    for (const r of records.filter(matches)) { const k = groupOf(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    if (!by.size) { list.append(el('p', 'Nothing matches those filters.')); return; }
    for (const rows of by.values()) rows.sort((a, b) => new Date(b.selected_at) - new Date(a.selected_at));
    const groups = [...by.entries()].sort((a, b) => new Date(b[1][0].selected_at) - new Date(a[1][0].selected_at));
    for (const [name, rows] of groups) {
      const card = el('section', undefined, 'rh-group');
      const head = el('div', undefined, 'rh-head'); head.append(el('h3', name));
      if (rows.some(isTest)) head.append(el('span', 'TEST', 'rh-tag'));
      if (rows.some(isMini)) head.append(el('span', 'MINI', 'rh-tag'));
      head.append(el('span', rows.length + (rows.length === 1 ? ' recognition' : ' recognitions') + ' · last on ' + fmtDay(rows[0].selected_at), 'rh-meta'));
      card.append(head);
      const expanded = state.open.has(name), shown = expanded ? rows : rows.slice(0, 5);
      for (const r of shown) card.append(row(r));
      if (rows.length > 5) {
        const more = el('button', expanded ? 'Show fewer' : 'Show all ' + rows.length, 'secondary rh-more'); more.type = 'button';
        more.onclick = () => { if (state.open.has(name)) state.open.delete(name); else state.open.add(name); render(); };
        card.append(more);
      }
      list.append(card);
    }
  };
  sel.onchange = () => { state.group = sel.value; render(); };
  kind.onchange = () => { state.minis = kind.value; render(); };
  search.oninput = () => { state.q = search.value.trim().toLowerCase(); render(); };
  hide.onchange = () => { state.hideTest = hide.checked; render(); };
  render();
}

// GAC SKU format: GAC-[type][condition]-[maker]-[YY]-[NNNN]
//   e.g. GAC-PIN-GLK-26-0001  (new Glock pistol, first SKU of 2026)
// Preview only: nothing here writes to FastBound. GAC SKUs already in place are kept; any other SKU
// (e.g. a maker or distributor code entered earlier) gets a new GAC SKU that would replace it.

const TYPE_RULES = [
  [/suppress|silenc/i, 'SP'],
  [/short.?barrel+ed.?rifle|\bsbr\b/i, 'SR'],
  [/short.?barrel+ed.?shotgun|\bsbs\b/i, 'SS'],
  [/any.?other.?weapon|\baow\b/i, 'AO'],
  [/machine.?gun/i, 'MG'],
  [/destructive/i, 'DD'],
  [/revolver/i, 'RV'],
  [/receiver|frame/i, 'RF'],
  [/shotgun/i, 'SG'],
  [/rifle|carbine/i, 'RI'],
  [/pistol|handgun|derringer/i, 'PI'],
];

const MAKERS = [
  [/gassett|^gac\b/i, 'GAC'], [/glock/i, 'GLK'], [/sig\s*sauer|^sig\b/i, 'SIG'], [/smith\s*&?\s*(and\s*)?wesson|^s\s*&\s*w/i, 'SWS'],
  [/^fn\b|fn\s*(herstal|america)/i, 'FNH'], [/ruger/i, 'RUG'], [/springfield/i, 'SPR'], [/kimber/i, 'KIM'],
  [/magnum\s*research/i, 'MRI'], [/heckler|^h\s*&\s*k|^hk\b/i, 'HKK'], [/colt/i, 'COL'], [/beretta/i, 'BER'],
  [/taurus/i, 'TAU'], [/^cz\b|ceska/i, 'CZU'], [/daniel\s*defense/i, 'DDM'], [/palmetto|^psa\b/i, 'PSA'],
  [/mossberg/i, 'MOS'], [/remington/i, 'REM'], [/winchester/i, 'WIN'], [/henry/i, 'HEN'], [/savage/i, 'SAV'],
  [/walther/i, 'WAL'], [/canik/i, 'CAN'], [/staccato/i, 'STA'], [/bergara/i, 'BRG'], [/tikka|sako/i, 'TIK'],
  [/benelli/i, 'BEN'], [/silencerco/i, 'SCO'], [/dead\s*air/i, 'DAA'], [/surefire/i, 'SUR'], [/huxwrx/i, 'HUX'],
  [/b\s*&\s*t|brugger/i, 'BTA'], [/derya/i, 'DER'], [/gforce|g\s*force/i, 'GFA'], [/bcm|bravo\s*company/i, 'BCM'],
  [/aero\s*precision/i, 'AER'], [/radian/i, 'RAD'], [/lwrc/i, 'LWR'], [/shadow\s*systems/i, 'SHS'], [/zev/i, 'ZEV'],
];

export function typeCode(type) {
  for (const [re, code] of TYPE_RULES) if (re.test(type || '')) return code;
  return 'OT';
}

export function conditionCode(condition) {
  return /^\s*new\s*$/i.test(condition || '') ? 'N' : 'U';
}

export function makerCode(manufacturer) {
  const name = String(manufacturer || '').trim();
  for (const [re, code] of MAKERS) if (re.test(name)) return code;
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (letters + 'XXX').slice(0, 3);
}

const GAC_SKU = /^GAC-[A-Z]{2}[NU]-[A-Z0-9]{3}-(\d{2})-(\d{4})$/;

export function isGacSku(sku) { return GAC_SKU.test(String(sku || '').trim()); }

// items: FastBound inventory rows. Returns one entry per item with {item, current, suggested, reason}.
// Blank or non-GAC SKUs get the next number for the year, in item-number order, after any GAC SKUs already used.
export function previewSkus(items, now = new Date()) {
  const yy = String(now.getFullYear()).slice(-2);
  let next = 0;
  for (const item of items) {
    const m = String(item.sku || '').trim().match(GAC_SKU);
    if (m && m[1] === yy) next = Math.max(next, Number(m[2]));
  }
  const ordered = [...items].sort((a, b) => String(a.item_number || '').localeCompare(String(b.item_number || ''), undefined, {numeric: true}));
  const out = new Map();
  for (const item of ordered) {
    const current = String(item.sku || '').trim();
    if (isGacSku(current)) {
      out.set(item, {item, current, suggested: null, replaces: '', reason: 'Already a GAC SKU'});
      continue;
    }
    next += 1;
    const suggested = 'GAC-' + typeCode(item.firearm_type) + conditionCode(item.condition) + '-' + makerCode(item.manufacturer) + '-' + yy + '-' + String(next).padStart(4, '0');
    const notes = [];
    if (!String(item.condition || '').trim()) notes.push('condition blank in FastBound, treated as used');
    if (typeCode(item.firearm_type) === 'OT') notes.push('type not recognized');
    out.set(item, {item, current, suggested, replaces: current, reason: notes.join('; ')});
  }
  return items.map(item => out.get(item));
}

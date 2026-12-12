// Parses the ATF "Complete list of FFLs" CSV into compact rows for gac_ffl_directory_load.
export function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = []; let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const REQUIRED = ["LIC_REGN","LIC_DIST","LIC_CNTY","LIC_TYPE","LIC_XPRDTE","LIC_SEQN","LICENSE_NAME","BUSINESS_NAME","PREMISE_STREET","PREMISE_CITY","PREMISE_STATE","PREMISE_ZIP_CODE","VOICE_PHONE"];
const NUMBER = /^[0-9]{1}[0-9]{2}[0-9]{3}[0-9]{2}[0-9A-Z]{2}[0-9]{5}$/;

export function toDirectoryRows(text) {
  const table = parseCsv(text);
  if (table.length < 2) throw new Error("The file is empty.");
  const header = table[0].map((h) => h.trim().toUpperCase());
  const idx = {};
  for (const name of REQUIRED) {
    idx[name] = header.indexOf(name);
    if (idx[name] < 0) throw new Error("This does not look like the ATF FFL list (missing column " + name + ").");
  }
  const out = []; let skipped = 0;
  for (let r = 1; r < table.length; r++) {
    const f = table[r]; const g = (k) => (f[idx[k]] ?? "").trim();
    const digits = g("LIC_REGN") + g("LIC_DIST") + g("LIC_CNTY") + g("LIC_TYPE") + g("LIC_XPRDTE") + g("LIC_SEQN");
    const n = digits.toUpperCase();
    if (!NUMBER.test(n)) { skipped++; continue; }
    out.push({ n, t: g("LIC_TYPE"), ln: g("LICENSE_NAME"), bn: g("BUSINESS_NAME"), ps: g("PREMISE_STREET"), pc: g("PREMISE_CITY"), st: g("PREMISE_STATE"), pz: g("PREMISE_ZIP_CODE"), ph: g("VOICE_PHONE") });
  }
  return { rows: out, skipped };
}

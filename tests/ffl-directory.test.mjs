import { toDirectoryRows } from "../supabase/functions/_shared/ffl-directory.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
if (!process.argv[2]) { console.log("skipped (pass the ATF csv path to run)"); process.exit(0); }
const text = readFileSync(process.argv[2], "utf8");
const { rows, skipped } = toDirectoryRows(text);
console.log("rows", rows.length, "skipped", skipped);
assert.equal(skipped, 0);
const me = rows.find((r) => r.n === "1581530 79K24723".replace(" ", "").replace("079K", "079K"));
console.log(rows.find((r) => r.n === "158153079K24723"));
assert.throws(() => toDirectoryRows("a,b\n1,2"));
console.log("ok");

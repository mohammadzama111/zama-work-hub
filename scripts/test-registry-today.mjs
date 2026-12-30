// "Aaj ka kaam" registry se aata hai - ye test us hisaab ka hai.
//
// Kyun: hub ka today pehle haath se likhi list thi. Haath likhna bhool gaye to page
// purana ho jata tha aur kuch nahi batata tha. Ab list registry.json se banti hai
// (har site ka apna stamp). Ye test pakadta hai ki:
//   - pichhle 24 ghante ke andar wale stamp hi "aaj" mane jayein,
//   - sabse naya sabse pehle ho,
//   - umar (age_h) sahi gini jaye,
//   - registry na mile to page sach bole (ok:false + wajah), chup-chaap purani list na dikhaye.
//
// Chalane ka tareeqa:  node scripts/test-registry-today.mjs

import assert from "node:assert/strict";

process.env.HUB_SHIP_KEY = "test-key-not-used";
const hub = (await import("../api/hub.js")).default;
const { readRegistryToday, ageHours, resetCache } = hub.__test;

function isoAgo(hours) {
  return new Date(Date.now() - hours * 3600000).toISOString();
}

const FIXTURE = {
  generated_at: isoAgo(0),
  counts: { ok: 3, stamp_invalid: 0, unreachable: 0 },
  freshness_counts: { stamp: 2, fresh: 1, late: 0, drift: 0, no_entry: 0, unknown: 0 },
  rows: [
    { name: "Purana site", page: "https://a.example", sha: "aaaaaaa1111", last_deploy_at: isoAgo(72), status: "ok", freshness: "stamp" },
    { name: "Aaj wala", page: "https://b.example", sha: "bbbbbbb2222", last_deploy_at: isoAgo(2), status: "ok", freshness: "stamp" },
    { name: "Abhi wala", page: "https://c.example", sha: "ccccccc3333", last_deploy_at: isoAgo(0.2), status: "ok", freshness: "fresh" }
  ]
};

let checks = 0;
function ok(name, cond, extra) {
  checks += 1;
  assert.ok(cond, name + (extra ? " :: " + extra : ""));
}

// --- ageHours: sahi ginti ---
ok("ageHours 24h", Math.abs(ageHours(isoAgo(24)) - 24) < 0.2, String(ageHours(isoAgo(24))));
ok("ageHours khaali", ageHours(null) === null);
ok("ageHours kachra", ageHours("not-a-date") === null);

// --- registry mile to: 24h filter + newest first ---
const realFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: true, json: async () => FIXTURE });
const got = await readRegistryToday();
ok("ok true", got.ok === true, JSON.stringify(got).slice(0, 120));
ok("sites sab aaye", got.sites.length === 3, String(got.sites.length));
ok("24h se purana 'aaj' me nahi", got.items.length === 2, JSON.stringify(got.items.map((x) => x.name)));
ok("sabse naya pehle", got.items[0].name === "Abhi wala", got.items[0].name);
ok("sha chhota nahi kiya", got.items[0].sha === "ccccccc3333", got.items[0].sha);
ok("window 24", got.window_hours === 24, String(got.window_hours));

// --- registry na mile to sach bole, purani list na dikhaye ---
globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
resetCache();
const bad = await readRegistryToday();
ok("HTTP fail par ok false", bad.ok === false, JSON.stringify(bad));
ok("wajah likhi ho", typeof bad.error === "string" && bad.error.length > 0, bad.error);
ok("fail par items nahi", bad.items === undefined, JSON.stringify(bad).slice(0, 80));

globalThis.fetch = async () => { throw Object.assign(new Error("boom"), { name: "TypeError" }); };
resetCache();
const thrown = await readRegistryToday();
ok("throw par ok false", thrown.ok === false, JSON.stringify(thrown));
ok("throw ki wajah", thrown.error === "boom", thrown.error);

globalThis.fetch = realFetch;

console.log(JSON.stringify({ passed: true, checks }, null, 1));

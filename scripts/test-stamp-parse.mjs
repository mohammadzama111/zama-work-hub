// Har site ke ASLI stamp string par registry ka parser chalata hai.
//
// Kyun: regex fail hone par koi error nahi aata - code chup-chaap doosre raste par mud jata
// hai (sheet wali branch), aur page par sirf "stamp me waqt nahi" likha aata hai. Isi wajah se
// 29 Dec ko jarvis ka poora stamp hote hue bhi wo sheet-backed gina gaya (milliseconds `.747Z`).
// Ye test us khamoshi ko pakadta hai: format badla to yahan RED aayega.
//
// Chalane ka tareeqa:  node scripts/test-stamp-parse.mjs

import assert from "node:assert/strict";
import registry from "../api/registry.js";

const { parseText, stampTime, core } = registry.__test;

// Asli stamp strings, 29 Dec 2026 ko live sites se liye gaye.
const CASES = [
  {
    site: "jarvis",
    stamp: "jarvis 7697bb959ed3 production built 2026-12-29T10:33:36.747Z",
    sha: "7697bb959ed3",
    time: "2026-12-29T10:33:36.747Z",
  },
  {
    site: "zama-work-hub",
    stamp: "zama-work-hub 2026-12-29T10:30:28Z 4104b5d48c22",
    sha: "4104b5d48c22",
    time: "2026-12-29T10:30:28Z",
  },
  {
    site: "zama-core",
    stamp: "zama-core 2026-12-28T10:01:53Z 389eae68d153",
    sha: "389eae68d153",
    time: "2026-12-28T10:01:53Z",
  },
  {
    site: "zama-studio",
    stamp: "zama-studio 2026-12-28T10:02:12Z 9e2fc170fb09",
    sha: "9e2fc170fb09",
    time: "2026-12-28T10:02:12Z",
  },
  {
    site: "zama-assistant",
    stamp: "zama-assistant 2026-12-29T06:13:53Z 8380b2e",
    sha: "8380b2e",
    time: "2026-12-29T06:13:53Z",
  },
  {
    site: "ustad-e-shayari",
    stamp: "ustad-e-shayari 2026-12-29T11:03:32Z 04e12831efea",
    sha: "04e12831efea",
    time: "2026-12-29T11:03:32Z",
  },
  {
    site: "husaini-library",
    stamp: "site464 2026-12-29T10:08:17Z 7789eb4e0c0a",
    sha: "7789eb4e0c0a",
    time: "2026-12-29T10:08:17Z",
  },
  {
    site: "ibs3d",
    stamp: "ibs3d 0.4.77 2026-12-28T04:05:10Z 6afbfa1f6e17",
    sha: "6afbfa1f6e17",
    time: "2026-12-28T04:05:10Z",
  },
  {
    site: "zama-ai",
    stamp: "zama-ai 1.0.0 2026-12-27T15:53:00Z e7c6e97571c",
    sha: "e7c6e97571c",
    time: "2026-12-27T15:53:00Z",
  },
  // Ye do site waqt nahi detin - yahan time null hi sahi jawab hai (sheet-backed branch).
  { site: "zama-share", stamp: "0.7.4 (code 33)", sha: null, time: null },
  { site: "street-empire", stamp: "0.2.28-armv7 (code 36)", sha: null, time: null },
  // Aage koi site offset ya fractional+offset de to bhi waqt nikalna chahiye.
  {
    site: "future-offset",
    stamp: "site-x 2026-12-30T09:15:00+05:30 abc1234",
    sha: "abc1234",
    time: "2026-12-30T09:15:00+05:30",
  },
  {
    site: "future-fractional-offset",
    stamp: "site-y 2026-12-30T09:15:00.123+05:30 abc1234",
    sha: "abc1234",
    time: "2026-12-30T09:15:00.123+05:30",
  },
];

let failed = 0;
const results = [];

for (const c of CASES) {
  const parsed = parseText(c.stamp);
  const gotSha = parsed ? parsed.sha : null;
  const gotTime = parsed ? stampTime(parsed.version) : null;
  try {
    assert.equal(gotSha, c.sha, `${c.site}: sha`);
    assert.equal(gotTime, c.time, `${c.site}: waqt`);
    results.push({ site: c.site, ok: true });
  } catch (e) {
    failed += 1;
    results.push({ site: c.site, ok: false, error: e.message, gotSha, gotTime });
    console.error("RED:", e.message, "| got sha:", gotSha, "| got waqt:", gotTime, "| stamp:", c.stamp);
  }
}

// core() wahi build ke do roop ek jaisa kare (comment/annotation hata kar).
assert.equal(core("0.2.27 (code 35)"), core("0.2.27"));
assert.equal(core("0.2.28-armv7 (code 36)"), core("0.2.28"));
assert.notEqual(core("0.2.27"), core("0.2.28"));

console.log(JSON.stringify({
  passed: failed === 0,
  cases: CASES.length,
  failed,
  sites: results.map((r) => `${r.site}:${r.ok ? "ok" : "RED"}`),
}, null, 1));

if (failed > 0) process.exit(1);

// Hub gate ka cookie test.
//
// Kyun: Core ka ?t= token sirf 2 minute ka hota hai. Hub use hi 30-din wali cookie me daal deta tha,
// is liye login har 2 minute baad phir maangta tha (30-din ka wada, 2-minute ki umar).
// Ab hub Core ka token ek baar verify karke apna 30-din ka signed token banata hai.
//
// Chalane ka tareeqa: node scripts/test-gate-cookie.mjs

import assert from "node:assert/strict";

const SECRET = "test-secret-not-real";
process.env.CORE_GATE_SECRET = SECRET;
delete process.env.CORE_GATE_SECRET_OLD;

const SITE = "zama-work-hub.vercel.app";
const MAXAGE = 60 * 60 * 24 * 30;

const { default: middleware } = await import("../middleware.js");

async function hmac(msg, secret) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const mint = async (exp) => `${exp}.${await hmac(SITE + "|" + exp, SECRET)}`;

function req(path, { cookie = "", accept = "text/html", method = "GET" } = {}) {
  const headers = { accept };
  if (cookie) headers.cookie = cookie;
  return new Request("https://" + SITE + path, { method, headers });
}
function cookieValue(res) {
  const raw = res.headers.get("set-cookie") || "";
  const m = raw.match(/zc_s=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

const now = Date.now();
const results = [];
function ok(name, cond, extra = "") {
  results.push({ name, ok: Boolean(cond), extra });
  assert.ok(cond, name + (extra ? " :: " + extra : ""));
}

// 1) Core ka asli 2-minute token ?t= me aaya -> 302 + apna 30-din ka cookie
const coreTok = await mint(now + 2 * 60 * 1000);
const r1 = await middleware(req("/?t=" + encodeURIComponent(coreTok)));
ok("core token -> 302", r1 && r1.status === 302, "status=" + (r1 && r1.status));
const setc = r1.headers.get("set-cookie") || "";
ok("cookie set hai", /zc_s=/.test(setc), setc);
ok("cookie HttpOnly+Secure+30din", /HttpOnly/.test(setc) && /Secure/.test(setc) && /Max-Age=2592000/.test(setc), setc);
const own = cookieValue(r1);
ok("cookie Core ka token nahi hai", own && own !== coreTok);
const ownExp = Number(own.slice(0, own.indexOf(".")));
ok("cookie ki umar ~30 din", ownExp > now + 29 * 24 * 3600 * 1000 && ownExp <= now + MAXAGE * 1000 + 5000, "exp-now(h)=" + ((ownExp - now) / 3600000).toFixed(1));
ok("?t= redirect me nahi", !r1.headers.get("location").includes("t="), r1.headers.get("location"));

// 2) Wahi cookie 3 minute baad bhi chalti hai (Core token ki umar se aage)
const later = now + 3 * 60 * 1000;
ok("3 minute baad bhi cookie valid (exp check)", ownExp > later, "cookie exp " + new Date(ownExp).toISOString());
const r2 = await middleware(req("/", { cookie: "zc_s=" + encodeURIComponent(own) }));
ok("cookie se page khulta hai", r2 === undefined, "res=" + (r2 && r2.status));

// 3) Bug ka naap: purane tarike me cookie ki umar Core ke token jitni (2 minute) thi, ab 30 din hai
const coreExp = Number(coreTok.slice(0, coreTok.indexOf(".")));
ok("purana cookie 2 minute me marta tha", coreExp < now + 5 * 60 * 1000, "core exp-now(min)=" + ((coreExp - now) / 60000).toFixed(1));
ok("naya cookie 30 din chalta hai", (ownExp - coreExp) > 29 * 24 * 3600 * 1000, "farq(din)=" + ((ownExp - coreExp) / 86400000).toFixed(1));
// Core ka token apni 2-minute umar ke andar valid hai (usi par cookie banti hai), uske baad nahi:
const coreStillOk = await middleware(req("/", { cookie: "zc_s=" + encodeURIComponent(coreTok) }));
ok("Core token apni umar ke andar chalta hai", coreStillOk === undefined);

// 4) Bina cookie: browser ko login page, API ko 401
const r4 = await middleware(req("/"));
ok("bina cookie browser -> login page 200", r4 && r4.status === 200 && /Zama Core|login\?next=/.test(await r4.text()));
const r5 = await middleware(req("/hub-data", { accept: "application/json", method: "POST" }));
ok("bina cookie API-style POST -> 401", r5 && r5.status === 401);

// 5) Ghalat signature aur expired token -> login page
const tampered = ownExp + "." + "x".repeat(43);
const r6 = await middleware(req("/", { cookie: "zc_s=" + encodeURIComponent(tampered) }));
ok("tampered cookie -> login page", r6 && r6.status === 200 && /form/.test(await r6.text()));
const expired = await mint(now - 1000);
const r7 = await middleware(req("/", { cookie: "zc_s=" + encodeURIComponent(expired) }));
ok("expired cookie -> login page", r7 && r7.status === 200 && /form/.test(await r7.text()));

// 6) Ghalat ?t= se koi cookie nahi milti
const r8 = await middleware(req("/?t=" + encodeURIComponent(await mint(now - 5000))));
ok("expired ?t= se cookie nahi", r8 && !r8.headers.get("set-cookie") && r8.status === 200);

// 7) Public raaste khule rehte hain
for (const p of ["/app/", "/registry.json", "/version.txt", "/api/hub", "/privacy.html"]) {
  const r = await middleware(req(p, { accept: "application/json" }));
  ok("public raasta khula: " + p, r === undefined);
}

console.log(JSON.stringify({ passed: true, checks: results.length, results }, null, 1));

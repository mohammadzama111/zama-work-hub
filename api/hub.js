const crypto = require('crypto');
const data = require('../lib/data.json');
const HASH = require('../lib/key').shipKey();

// Per-IP attempt limit on the password check: 8 tries a minute, then 429 until the window ends.
const buckets = new Map();
const WINDOW_MS = 60000;
const MAX_ATTEMPTS = 8;
function clientIp(req) {
  const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return f || (req.socket && req.socket.remoteAddress) || 'unknown';
}
function tooMany(ip) {
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || now >= b.reset) { b = { n: 0, reset: now + WINDOW_MS }; buckets.set(ip, b); }
  b.n += 1;
  if (buckets.size > 5000) { for (const [k, v] of buckets) { if (now >= v.reset) buckets.delete(k); } }
  return b.n > MAX_ATTEMPTS;
}

// The repo copy of lib/data.json carries {{OWNER_EMAIL}} where the owner address would be. It is
// filled in here from a Vercel env var, so the committed file and the live copy are the same file
// and no email address is ever committed. If the var is missing the page says so instead of
// silently printing a wrong or empty address.
const OWNER_EMAIL = process.env.OWNER_EMAIL || '[owner email hidden]';
function fillOwner(o) {
  if (typeof o === 'string') return o.split('{{OWNER_EMAIL}}').join(OWNER_EMAIL);
  if (Array.isArray(o)) return o.map(fillOwner);
  if (o && typeof o === 'object') {
    const r = {};
    for (const k of Object.keys(o)) r[k] = fillOwner(o[k]);
    return r;
  }
  return o;
}

// ---------------------------------------------------------------------------
// "Aaj ka kaam" haath se likhi list se nahi, registry se aata hai.
//
// registry.json har site ka apna stamp abhi padh kar deta hai (build ka waqt + sha).
// Yahan wahi padha jata hai: pichhle 24 ghante me jis site par naya stamp aaya, wo
// "aaj hua" hai; aur har site ka stamp kitna purana hai, wo har row par alag dikhta hai.
// Registry na mile to page saaf-saaf kehta hai - chup-chaap purani list nahi dikhata.
// ---------------------------------------------------------------------------
const REGISTRY_URL = process.env.HUB_REGISTRY_URL || 'https://zama-work-hub.vercel.app/registry.json';
const TODAY_WINDOW_H = 24;
const REGISTRY_TIMEOUT_MS = 4500;

function ageHours(iso) {
  const t = Date.parse(iso);
  if (isNaN(t)) return null;
  return Math.round((Date.now() - t) / 36000) / 100;
}

const REG_TODAY_CACHE = { at: 0, val: null };
const REG_TODAY_TTL_MS = 60000;

async function readRegistryToday() {
  if (REG_TODAY_CACHE.val && Date.now() - REG_TODAY_CACHE.at < REG_TODAY_TTL_MS) return REG_TODAY_CACHE.val;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), REGISTRY_TIMEOUT_MS);
  try {
    const r = await fetch(REGISTRY_URL + '?cb=' + Date.now(), {
      signal: ctl.signal,
      headers: { 'user-agent': 'zama-hub-today/1' }
    });
    if (!r.ok) return { ok: false, error: 'registry HTTP ' + r.status };
    const d = await r.json();
    const rows = Array.isArray(d.rows) ? d.rows : [];
    const sites = rows.map((x) => ({
      name: x.name,
      page: x.page || null,
      sha: x.sha || null,
      live_version: x.live_version || null,
      last_deploy_at: x.last_deploy_at || null,
      age_h: ageHours(x.last_deploy_at),
      freshness: x.freshness || null,
      status: x.status || null,
      note: x.note || null
    })).sort((a, b) => {
      const ta = Date.parse(a.last_deploy_at || '') || 0;
      const tb = Date.parse(b.last_deploy_at || '') || 0;
      return tb - ta;
    });
    const items = sites.filter((x) => x.age_h !== null && x.age_h <= TODAY_WINDOW_H);
    const out = {
      ok: true,
      generated_at: d.generated_at || null,
      window_hours: TODAY_WINDOW_H,
      source: 'registry.json - har site ka apna stamp',
      items,
      sites,
      counts: d.counts || null,
      freshness_counts: d.freshness_counts || null
    };
    REG_TODAY_CACHE.at = Date.now();
    REG_TODAY_CACHE.val = out;
    return out;
  } catch (e) {
    return { ok: false, error: (e && e.name === 'AbortError') ? 'timeout' : String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
  const ip = clientIp(req);
  if (tooMany(ip)) {
    res.setHeader('Retry-After', '60');
    res.setHeader('X-RateLimit-Limit', String(MAX_ATTEMPTS));
    res.status(429).json({ ok: false, error: 'too_many_attempts' });
    return;
  }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const pw = String((body && body.password) || '');
  const got = crypto.createHash('sha256').update(pw).digest();
  const want = Buffer.from(HASH, 'hex');
  const ok = got.length === want.length && crypto.timingSafeEqual(got, want);
  if (!ok) { await new Promise(r => setTimeout(r, 900)); res.status(401).json({ ok: false }); return; }
  buckets.delete(ip);
  const registry_today = await readRegistryToday();
  res.status(200).json(fillOwner({ ok: true, ...data, updated: data.updated || null, registry_today }));
};

// Test hook: scripts/test-registry-today.mjs inhi helpers par asli registry chalata hai.
module.exports.__test = { readRegistryToday, ageHours, resetCache: () => { REG_TODAY_CACHE.at = 0; REG_TODAY_CACHE.val = null; } };

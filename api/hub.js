const crypto = require('crypto');
const data = require('../lib/data.json');
const HASH = require('fs').readFileSync(require('path').join(__dirname, '../lib/hash.txt'), 'utf8').trim();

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
  res.status(200).json(fillOwner({ ok: true, ...data, updated: data.updated || null }));
};


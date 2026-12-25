const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const HASH = fs.readFileSync(path.join(__dirname, '../lib/hash.txt'), 'utf8').trim();
const MASTER = JSON.parse(fs.readFileSync(path.join(__dirname, '../lib/master.json'), 'utf8'));

// Same per-IP attempt limit as /api/hub: 8 tries a minute, then 429 until the window ends.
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

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
  const ip = clientIp(req);
  if (tooMany(ip)) {
    res.setHeader('Retry-After', '60');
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
  res.status(200).json({ ok: true, ...MASTER });
};

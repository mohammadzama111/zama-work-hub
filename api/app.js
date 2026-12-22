// /api/app - the JSON view a native client renders and caches for offline use.
// Same password and same gate as /api/hub; returns data, never HTML.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const data = require('../lib/data.json');
const HASH = fs.readFileSync(path.join(__dirname, '../lib/hash.txt'), 'utf8').trim();

// Build stamp, if the file is present in the function bundle. Optional: the ETag below is what a
// client actually uses to decide whether its cache is current.
let STAMP = null;
try { STAMP = fs.readFileSync(path.join(__dirname, '../public/version.txt'), 'utf8').trim(); } catch (e) { STAMP = null; }

// Same per-IP attempt limit as /api/hub and /api/yaad: 8 tries a minute, then 429.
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

// Same owner-email placeholder handling as /api/hub: the committed data keeps {{OWNER_EMAIL}}.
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

// The page's own vocabulary, mirrored here so a client does not have to reimplement it.
const GROUPS = [['live', 'Chal raha hai'], ['progress', 'Kaam chal raha hai'], ['red', 'Nahi hua / problem'], ['upcoming', 'Aage aane wala'], ['paused', 'Ruka hua'], ['done', 'Ho gaya']];
const grp = k => (k === 'blocked' || k === 'pending') ? 'red' : (k === 'closed' ? 'paused' : k);
const st = p => p.st || { k: 'pending', label: p.badge || '', pct: null };

function view() {
  const projects = (data.projects || []).map(p => {
    const s = st(p);
    return {
      slug: p.slug, tag: p.tag || null, name: p.name, blurb: p.blurb || null, badge: p.badge || null,
      status: { key: s.k, group: grp(s.k), label: s.label || null, pct: s.pct == null ? null : s.pct, start: s.start || null, end: s.end || null, eta: s.eta || null },
      state: p.state || [], links: p.links || [], linksTitle: p.linksTitle || null,
      notes: p.notes || [], caution: p.caution || null, asks: p.asks || [], code: p.code || null, release: p.release || null
    };
  });
  const counts = {
    projects: projects.length,
    rows: projects.reduce((n, p) => n + p.state.length, 0),
    links: projects.reduce((n, p) => n + p.links.length, 0)
  };
  const tabs = GROUPS.map(([id, label]) => ({ id, label, count: projects.filter(p => p.status.group === id).length }));
  return {
    api: 'zama-hub/1', ok: true,
    stamp: STAMP, updated: data.updated || null, counts, tabs,
    today: data.today || null, inventory: data.inventory || [], copies: data.copies || null,
    closing: data.closing || null, projects
  };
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

  const payload = fillOwner(view());
  const json = JSON.stringify(payload);
  const etag = '"' + crypto.createHash('sha256').update(json).digest('hex').slice(0, 20) + '"';
  res.setHeader('ETag', etag);
  const inm = String(req.headers['if-none-match'] || '');
  if (inm && inm.split(',').map(s => s.trim()).includes(etag)) { res.status(304).end(); return; }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).send(json);
};

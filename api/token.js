// /api/token - admin only. Mints one append-only event token for one agent.
//
// The caller proves it holds the ship key by signing the raw body with lib/hash.txt (header
// x-ship-sig), exactly as /api/ship does. That is the whole admin surface: if you cannot sign a
// ship, you cannot mint a token.
//
// The token that comes back is shown once, in this response, and is never written to a file, a log
// or a response header. Minting has no side effect - nothing is stored server side, so a token that
// is never handed over simply expires.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const tokens = require('../lib/agent-token');

const KEY = fs.readFileSync(path.join(__dirname, '../lib/hash.txt'), 'utf8').trim();
const MAX_DAYS = 90;
const DEFAULT_DAYS = 30;

const buckets = new Map();
const WINDOW_MS = 60000;
const MAX_ATTEMPTS = 10;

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

function sameSig(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch (e) {
    return false;
  }
}

function text(v) {
  return typeof v === 'string' ? v.trim() : '';
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'method_not_allowed' }); return; }

  const ip = clientIp(req);
  if (tooMany(ip)) { res.setHeader('Retry-After', '60'); res.status(429).json({ ok: false, error: 'too_many_attempts' }); return; }

  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  const want = crypto.createHmac('sha256', KEY).update(raw).digest('hex');
  if (!sameSig(req.headers['x-ship-sig'], want)) { res.status(401).json({ ok: false, error: 'unauthorised' }); return; }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { res.status(400).json({ ok: false, error: 'bad_json' }); return; } }
  body = body || {};

  // Revoking is a list edit, not an API call: this route has no storage to write to, and pretending
  // otherwise would be a token that looks revoked and still works. It hands back the exact entry.
  if (text(body.action) === 'revoke') {
    const id = text(body.id).toLowerCase();
    if (!/^[0-9a-f]{8}$/.test(id)) { res.status(400).json({ ok: false, error: 'revoke_needs_id' }); return; }
    res.status(200).json({
      ok: true,
      revoked: id,
      next: 'add {"id":"' + id + '"} to lib/revoked-tokens.json (or the id to EVENT_REVOKED_IDS) and push; the route reads the list on every request'
    });
    return;
  }

  const agent = text(body.agent_id).toLowerCase();
  if (!tokens.AGENT_RE.test(agent)) { res.status(400).json({ ok: false, error: 'bad_agent_id' }); return; }

  const allow = (Array.isArray(body.allow) ? body.allow : [])
    .map((t) => text(t).toLowerCase())
    .filter((t, i, all) => t && all.indexOf(t) === i);
  if (!allow.length || allow.length > 20) { res.status(400).json({ ok: false, error: 'bad_allow_list' }); return; }
  const badTool = allow.filter((t) => !tokens.TOOL_RE.test(t));
  if (badTool.length) { res.status(400).json({ ok: false, error: 'bad_tool_id', fields: badTool }); return; }

  const days = body.days === undefined ? DEFAULT_DAYS : Number(body.days);
  if (!Number.isFinite(days) || days < 1 || days > MAX_DAYS) {
    res.status(400).json({ ok: false, error: 'bad_days', max: MAX_DAYS });
    return;
  }

  const minted = tokens.mint(agent, allow, days);
  buckets.delete(ip);
  res.status(200).json({
    ok: true,
    agent_id: agent,
    allow,
    id: minted.id,
    expires_at: new Date(minted.exp * 1000).toISOString(),
    token: minted.token,
    use: 'POST https://zama-work-hub.vercel.app/api/event with header "authorization: Bearer <token>" and body {project_id, kind, summary, evidence_url}'
  });
};

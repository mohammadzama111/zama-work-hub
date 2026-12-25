// Agent tokens for the append-only event route.
//
// A token says three things and nothing else: which agent is writing, which tool_ids that agent may
// write events for, and when the token stops working. It carries no ability to touch a tool row -
// /api/event only ever calls the registry's event.append.
//
// The signing secret is process.env.EVENT_MASTER when it is set. When it is not, it is derived from
// lib/hash.txt with a domain label, so no second secret has to sit in the repo: a token holder still
// cannot recover the ship key from a token (HMAC is one-way), so the separation that matters - a
// token cannot sign a ship or rewrite a row - holds either way.
//
// Revocation is a list, not a delete: an id is dead once it is in lib/revoked-tokens.json or in
// EVENT_REVOKED_IDS (comma separated). Both are read on every request, so a revocation is live as
// soon as the change is deployed.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PREFIX = 'za1';
const AGENT_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/;
const TOOL_RE = /^[a-z0-9][a-z0-9._-]{0,60}$/;

function shipKey() {
  return fs.readFileSync(path.join(__dirname, 'hash.txt'), 'utf8').trim();
}

function master() {
  const env = (process.env.EVENT_MASTER || '').trim();
  if (env) return Buffer.from(env, 'utf8');
  return crypto.createHmac('sha256', shipKey()).update('zama-event-token-v1').digest();
}

function b64(buf) {
  return Buffer.from(buf).toString('base64url');
}

function sign(body) {
  return crypto.createHmac('sha256', master()).update(PREFIX + '.' + body).digest('hex');
}

function revokedIds() {
  const ids = new Set();
  for (const raw of String(process.env.EVENT_REVOKED_IDS || '').split(',')) {
    const id = raw.trim().toLowerCase();
    if (id) ids.add(id);
  }
  try {
    const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'revoked-tokens.json'), 'utf8'));
    if (Array.isArray(list)) for (const item of list) {
      const id = String(item && item.id ? item.id : item).trim().toLowerCase();
      if (id) ids.add(id);
    }
  } catch (e) {
    // no file, or not readable: the env list is still honoured
  }
  return ids;
}

function mint(agent, allow, days) {
  const exp = Math.floor(Date.now() / 1000) + Math.round(days * 86400);
  const id = crypto.randomBytes(4).toString('hex');
  const body = b64(JSON.stringify({ a: agent, s: allow, e: exp, j: id }));
  return { token: PREFIX + '.' + body + '.' + sign(body), id, exp };
}

function verify(token) {
  if (typeof token !== 'string' || token.length < 40 || token.length > 2000) return { ok: false, why: 'bad_token' };
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== PREFIX) return { ok: false, why: 'bad_token' };
  const body = parts[1];
  const got = parts[2];
  const want = sign(body);
  let same = false;
  try {
    same = got.length === want.length && crypto.timingSafeEqual(Buffer.from(got, 'hex'), Buffer.from(want, 'hex'));
  } catch (e) {
    same = false;
  }
  if (!same) return { ok: false, why: 'bad_signature' };

  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch (e) {
    return { ok: false, why: 'bad_token' };
  }
  if (!payload || typeof payload.a !== 'string' || !AGENT_RE.test(payload.a)) return { ok: false, why: 'bad_token' };
  if (!Array.isArray(payload.s) || !payload.s.length || payload.s.length > 40) return { ok: false, why: 'bad_token' };
  if (!payload.s.every((t) => typeof t === 'string' && TOOL_RE.test(t))) return { ok: false, why: 'bad_token' };
  if (typeof payload.e !== 'number' || typeof payload.j !== 'string' || !/^[0-9a-f]{8}$/.test(payload.j)) {
    return { ok: false, why: 'bad_token' };
  }
  if (Math.floor(Date.now() / 1000) > payload.e) return { ok: false, why: 'expired', agent: payload.a, id: payload.j };
  if (revokedIds().has(payload.j)) return { ok: false, why: 'revoked', agent: payload.a, id: payload.j };

  return { ok: true, agent: payload.a, allow: payload.s, exp: payload.e, id: payload.j };
}

module.exports = { mint, verify, revokedIds, AGENT_RE, TOOL_RE };

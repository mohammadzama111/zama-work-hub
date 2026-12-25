// /api/token - admin only. Mints one append-only event token for one agent, and a claim code that
// lets that agent collect the token without the token ever travelling through a chat or a report.
//
// The caller proves it holds the ship key by signing the raw body with lib/hash.txt (header
// x-ship-sig), exactly as /api/ship does. That is the whole admin surface: if you cannot sign a
// ship, you cannot mint a token.
//
// Two things leave this route: the token itself (for the admin's own use) and a short claim code.
// Only the code is meant to be handed over. The code is stored nowhere - the claim record keeps
// sha256(code), so reading the record does not let anyone claim - and the token is derived
// deterministically from the token id, so /api/claim hands back byte-for-byte the same token.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const tokens = require('../lib/agent-token');

const REGISTRY = 'https://script.google.com/macros/s/AKfycbw6qxVhh1eaN4LApj27nGMR0X3cuTfsvM_nU0G8itSSqz4T_t20_30nWxT04kB7qZ2hlA/exec';
const KEY = require('../lib/key').shipKey();
const MAX_DAYS = 90;
const DEFAULT_DAYS = 30;
const CLAIM_MINUTES = 15;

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

async function registry(action, token, payload) {
  const r = await fetch(REGISTRY, {
    method: 'POST',
    headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, token, payload }),
    redirect: 'follow'
  });
  const j = await r.json().catch(() => null);
  if (!j) return { ok: false, error: 'registry_bad_response' };
  return j;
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

  const agent = text(body.agent_id);
  if (!tokens.AGENT_RE.test(agent)) { res.status(400).json({ ok: false, error: 'bad_agent_id' }); return; }

  const allow = (Array.isArray(body.allow) ? body.allow : [])
    .map((t) => text(t).toLowerCase())
    .filter((t, i, all) => t && all.indexOf(t) === i);
  const recordOnly = body.record_only === true;
  if (allow.indexOf(tokens.WILDCARD) >= 0 && !recordOnly) {
    res.status(400).json({ ok: false, error: 'wildcard_needs_record_only' });
    return;
  }
  if (!allow.length || allow.length > 20) { res.status(400).json({ ok: false, error: 'bad_allow_list' }); return; }
  const badTool = allow.filter((t) => t !== tokens.WILDCARD && !tokens.TOOL_RE.test(t));
  if (badTool.length) { res.status(400).json({ ok: false, error: 'bad_tool_id', fields: badTool }); return; }

  const days = body.days === undefined ? DEFAULT_DAYS : Number(body.days);
  if (!Number.isFinite(days) || days < 1 || days > MAX_DAYS) {
    res.status(400).json({ ok: false, error: 'bad_days', max: MAX_DAYS });
    return;
  }

  const minted = tokens.mint(agent, allow, days, recordOnly);
  const code = tokens.codeFor(minted.id);
  const claimExp = Math.floor(Date.now() / 1000) + CLAIM_MINUTES * 60;

  const registryToken = process.env.ZAMA_TOKEN || '';
  if (!registryToken) { res.status(500).json({ ok: false, error: 'not_configured' }); return; }

  // The claim record is a registry event, so the claim trail lives where the rest of the audit trail
  // lives and survives a redeploy. It carries the code hash, never the code.
  // The summary is capped at 280 characters, and a 16-project allow list overruns that: it once cut
  // the record before exp= and tok=, so the claim route could not match it and answered unknown_code.
  // The allow list therefore travels in its own field, and the summary stays short enough to survive.
  const record = 'claim-open id=' + minted.id +
    ' hash=' + tokens.codeHash(code) +
    ' agent=' + agent +
    ' ro=' + (recordOnly ? '1' : '0') +
    ' exp=' + claimExp +
    ' tok=' + minted.exp;
  let logged = true;
  try {
    const answer = await registry('event.append', registryToken, {
      project_id: 'zama-registry',
      kind: 'record',
      summary: record.slice(0, 280),
      evidence_url: 'allow=' + allow.join(','),
      source: 'hub-token-admin',
      ts: new Date().toISOString().replace(/\.\d+Z$/, 'Z')
    });
    logged = !!answer.ok;
  } catch (e) {
    logged = false;
  }
  if (!logged) {
    // No claim record means no claim route; handing out a code that cannot be claimed would be worse
    // than refusing here.
    res.status(502).json({ ok: false, error: 'claim_record_failed' });
    return;
  }

  buckets.delete(ip);
  res.status(200).json({
    ok: true,
    agent_id: agent,
    allow,
    id: minted.id,
    record_only: recordOnly,
    expires_at: new Date(minted.exp * 1000).toISOString(),
    token: minted.token,
    claim: {
      code,
      expires_at: new Date(claimExp * 1000).toISOString(),
      minutes: CLAIM_MINUTES,
      how: 'POST /api/claim with {"code":"' + code + '"} - the agent gets the same token, once, within 15 minutes'
    }
  });
};

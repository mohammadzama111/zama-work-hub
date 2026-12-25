// /api/claim - an agent trades its claim code for its token. One code, one use, fifteen minutes.
//
// The code says which agent it belongs to and which project_ids that agent may write for: both are
// read from the claim record the admin route wrote, never from the caller. If the caller names an
// agent anyway, it has to match, so a code cannot be spent on another agent's work.
//
// Single use and the "who claimed, when" trail both come from the registry event log: the open
// record is written when the token is minted, the used record is written here before the token is
// returned. That is real storage, not a promise - but it is check-then-write, so two claims racing
// inside the same second could both succeed. For a 15-minute code held by one agent that is a
// smaller risk than it looks; the record makes the second one visible after the fact.

const fs = require('fs');
const path = require('path');
const tokens = require('../lib/agent-token');

const REGISTRY = 'https://script.google.com/macros/s/AKfycbw6qxVhh1eaN4LApj27nGMR0X3cuTfsvM_nU0G8itSSqz4T_t20_30nWxT04kB7qZ2hlA/exec';
const CLAIM_PROJECT = 'zama-registry';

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

function text(v) {
  return typeof v === 'string' ? v.trim() : '';
}

function bad(res, code, error, extra) {
  res.status(code).json(Object.assign({ ok: false, error }, extra || {}));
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

const OPEN_RE = /^claim-open id=([0-9a-f]{8}) hash=([0-9a-f]{16}) agent=(\S+) (?:ro=(\d) )?(?:allow=(\S*) )?exp=(\d+) tok=(\d+)/;
const USED_RE = /^claim-used id=([0-9a-f]{8})/;

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') { bad(res, 405, 'method_not_allowed'); return; }

  const ip = clientIp(req);
  if (tooMany(ip)) { res.setHeader('Retry-After', '60'); bad(res, 429, 'too_many_attempts'); return; }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { bad(res, 400, 'bad_json'); return; } }
  body = body || {};

  const code = tokens.normalizeCode(text(body.code));
  if (code.length !== 10) { bad(res, 400, 'bad_code'); return; }
  const hash = tokens.codeHash(code);
  const claimedBy = text(body.agent_id);

  const registryToken = process.env.ZAMA_TOKEN || '';
  if (!registryToken) { bad(res, 500, 'not_configured'); return; }

  let events;
  try {
    const answer = await registry('read.events', registryToken, {});
    events = (answer && answer.ok && answer.data && Array.isArray(answer.data.events)) ? answer.data.events : null;
  } catch (e) {
    events = null;
  }
  if (!events) { bad(res, 502, 'registry_unreachable'); return; }

  let open = null;
  const used = new Set();
  for (const ev of events) {
    const summary = String((ev && ev.summary) || '');
    const u = summary.match(USED_RE);
    if (u) { used.add(u[1]); continue; }
    const m = summary.match(OPEN_RE);
    if (m && m[2] === hash) {
      // Older records carried allow= inside the summary; new ones carry it in evidence_url so a long
      // list cannot truncate the record.
      const fromSummary = m[5] ? m[5].split(',') : [];
      const fromField = String((ev && ev.evidence_url) || '').startsWith('allow=')
        ? String(ev.evidence_url).slice(6).split(',').filter(Boolean)
        : [];
      open = { id: m[1], agent: m[3], allow: fromField.length ? fromField : fromSummary, claimExp: Number(m[6]), exp: Number(m[7]) };
    }
  }

  if (!open) { bad(res, 404, 'unknown_code'); return; }
  if (used.has(open.id)) { bad(res, 409, 'already_claimed'); return; }
  if (Math.floor(Date.now() / 1000) > open.claimExp) { bad(res, 410, 'expired'); return; }
  if (claimedBy && claimedBy.toLowerCase() !== open.agent.toLowerCase()) {
    bad(res, 403, 'code_belongs_to_another_agent', { agent_id: open.agent });
    return;
  }

  const ts = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const usedRecord = 'claim-used id=' + open.id + ' agent=' + open.agent + ' at=' + ts;
  let recorded = true;
  try {
    const answer = await registry('event.append', registryToken, {
      project_id: CLAIM_PROJECT,
      kind: 'record',
      summary: usedRecord,
      source: 'hub-claim',
      ts
    });
    recorded = !!answer.ok;
  } catch (e) {
    recorded = false;
  }
  if (!recorded) {
    // No used-record means the code would still be claimable: refuse rather than hand out a token
    // that leaves a live code behind.
    bad(res, 502, 'claim_record_failed');
    return;
  }

  // The token is rebuilt from the same fields the admin route used, so it is the same token.
  const token = tokens.tokenFor(open.agent, open.allow, open.exp, open.id);
  buckets.delete(ip);
  res.status(200).json({
    ok: true,
    agent_id: open.agent,
    allow: open.allow,
    token,
    token_expires_at: new Date(open.exp * 1000).toISOString(),
    claimed_at: ts,
    id: open.id
  });
};

// /api/event - append one registry event for one project. Nothing else.
//
// This is the narrow door for the agents that ship things. It can only call the registry's
// event.append; it has no path to tool.upsert, so a token cannot create a row, change a row's
// version, or touch a row that belongs to another agent.
//
// Auth is a per-agent token (see lib/agent-token.js). The token names the agent and the tool_ids
// that agent may write for. The agent id and the timestamp are filled here, from the token and the
// server clock - the caller is not asked for either, because a caller can say anything.
//
// Admin read: POST with x-ship-sig (the ship key signature) and {"action":"read"} passes the
// registry's answer through unchanged. It exists so a written event can be read back from the
// registry rather than trusted from the write response.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const tokens = require('../lib/agent-token');

const REGISTRY = 'https://script.google.com/macros/s/AKfycbw6qxVhh1eaN4LApj27nGMR0X3cuTfsvM_nU0G8itSSqz4T_t20_30nWxT04kB7qZ2hlA/exec';
const KEY = require('../lib/key').shipKey();
const EVENT_KINDS = ['build', 'video', 'tool', 'record', 'fix'];

const ipBuckets = new Map();
const tokenBuckets = new Map();
const WINDOW_MS = 60000;
const MAX_PER_IP = 40;
const MAX_PER_TOKEN = 20;

function clientIp(req) {
  const f = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return f || (req.socket && req.socket.remoteAddress) || 'unknown';
}

function hit(map, key, max) {
  const now = Date.now();
  let b = map.get(key);
  if (!b || now >= b.reset) { b = { n: 0, reset: now + WINDOW_MS }; map.set(key, b); }
  b.n += 1;
  if (map.size > 5000) { for (const [k, v] of map) { if (now >= v.reset) map.delete(k); } }
  return b.n > max;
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

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') { bad(res, 405, 'method_not_allowed'); return; }

  const ip = clientIp(req);
  if (hit(ipBuckets, ip, MAX_PER_IP)) {
    res.setHeader('Retry-After', '60');
    bad(res, 429, 'too_many_requests');
    return;
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { bad(res, 400, 'bad_json'); return; }
  }
  body = body || {};

  const adminSig = req.headers['x-ship-sig'];
  if (adminSig) {
    // Admin path: read only. The signature is over the raw body, same as /api/ship.
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    const want = crypto.createHmac('sha256', KEY).update(raw).digest('hex');
    if (!sameSig(adminSig, want)) { bad(res, 401, 'unauthorised'); return; }
    if (text(body.action) !== 'read') { bad(res, 400, 'admin_action_unknown'); return; }
    const token = process.env.ZAMA_TOKEN || '';
    if (!token) { bad(res, 500, 'not_configured'); return; }
    try {
      const answer = await registry(text(body.registry_action) || 'read.events', token, body.payload || {});
      res.status(200).json({ ok: true, registry: answer });
    } catch (e) {
      bad(res, 502, 'registry_unreachable');
    }
    return;
  }

  const header = String(req.headers.authorization || '');
  const presented = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : text(req.headers['x-agent-token']);
  const check = tokens.verify(presented);
  if (!check.ok) { bad(res, 401, check.why, check.agent ? { agent_id: check.agent } : undefined); return; }

  if (hit(tokenBuckets, check.id, MAX_PER_TOKEN)) {
    res.setHeader('Retry-After', '60');
    bad(res, 429, 'too_many_requests', { agent_id: check.agent });
    return;
  }

  const projectId = text(body.project_id).toLowerCase();
  if (!projectId) { bad(res, 400, 'event_needs_project_id', { agent_id: check.agent }); return; }
  const listed = check.allow.indexOf(projectId) >= 0;
  const wildcard = check.allow.indexOf(tokens.WILDCARD) >= 0 && check.recordOnly === true;
  if (!listed && !wildcard) {
    bad(res, 403, 'project_not_in_token', { agent_id: check.agent, allowed: check.allow });
    return;
  }
  const outsideList = !listed && wildcard;

  const kind = text(body.kind) || 'build';
  if (EVENT_KINDS.indexOf(kind) < 0) { bad(res, 400, 'bad_kind', { kinds: EVENT_KINDS }); return; }
  if (outsideList && kind !== 'record') {
    // The wildcard half of a token is deliberately narrow: a project this token was not named for can
    // only receive a record event, never a build/tool/video/fix claim.
    bad(res, 403, 'wildcard_is_record_only', { agent_id: check.agent, project_id: projectId });
    return;
  }

  const summary = text(body.summary);
  if (!summary) { bad(res, 400, 'event_needs_summary'); return; }
  if (summary.length > 280) { bad(res, 400, 'summary_too_long', { max: 280, got: summary.length }); return; }

  const evidence = text(body.evidence_url);
  if (evidence && !/^https:\/\//i.test(evidence)) { bad(res, 400, 'bad_evidence_url'); return; }

  const registryToken = process.env.ZAMA_TOKEN || '';
  if (!registryToken) { bad(res, 500, 'not_configured'); return; }

  // Filled here, never taken from the caller.
  const ts = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const source = 'agent:' + check.agent + (text(body.source) ? '/' + text(body.source).slice(0, 40) : '');

  try {
    const event = await registry('event.append', registryToken, {
      project_id: projectId,
      kind,
      summary,
      source,
      evidence_url: evidence || undefined,
      ts
    });
    if (!event.ok) { res.status(502).json({ ok: false, error: 'event_failed', agent_id: check.agent, detail: event }); return; }
    res.status(200).json({ ok: true, agent_id: check.agent, ts, event: event.data });
  } catch (e) {
    bad(res, 502, 'registry_unreachable', { agent_id: check.agent });
  }
};

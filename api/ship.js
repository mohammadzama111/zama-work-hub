// /api/ship - record a ship in the registry: one event, and one refreshed tool row.
//
// The registry token is read from process.env.ZAMA_TOKEN inside this request and is
// never written anywhere: not to a file, not to a log, not into a response.
//
// Callers prove they hold this deployment bundle by signing the raw body with
// lib/hash.txt as the HMAC key (header x-ship-sig). That value never travels on the
// wire, and it is not the password: the hub compares sha256(password) against it, so
// knowing the hash does not let anyone sign in.
//
// A ship with no version is refused. The whole point of the event is that a later
// reader can tell two ships apart.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const REGISTRY = 'https://script.google.com/macros/s/AKfycbw6qxVhh1eaN4LApj27nGMR0X3cuTfsvM_nU0G8itSSqz4T_t20_30nWxT04kB7qZ2hlA/exec';
const KEY = fs.readFileSync(path.join(__dirname, '../lib/hash.txt'), 'utf8').trim();
const TOOL_STATES = ['live', 'building', 'paused', 'broken', 'closed'];
const EVENT_KINDS = ['build', 'video', 'tool', 'record', 'fix'];

const buckets = new Map();
const WINDOW_MS = 60000;
const MAX_ATTEMPTS = 12;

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

function sign(raw) {
  return crypto.createHmac('sha256', KEY).update(raw).digest('hex');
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

function bad(res, code, error, fields) {
  res.status(code).json({ ok: false, error, fields: fields || undefined });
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
  if (tooMany(ip)) {
    res.setHeader('Retry-After', '60');
    bad(res, 429, 'too_many_attempts');
    return;
  }

  const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  if (!sameSig(req.headers['x-ship-sig'], sign(raw))) { bad(res, 401, 'unauthorised'); return; }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { bad(res, 400, 'bad_json'); return; } }
  body = body || {};

  // A ship must name what shipped and which version of it.
  const toolId = text(body.tool_id);
  const version = text(body.version);
  const missing = [];
  if (!toolId) missing.push('tool_id');
  if (!version) missing.push('version');
  if (missing.length) { bad(res, 400, 'ship_needs_tool_and_version', missing); return; }

  const name = text(body.name) || toolId;
  const url = text(body.url);
  const state = text(body.state) || 'live';
  const oneLine = text(body.one_line);
  const kind = text(body.kind) || 'build';
  const summary = text(body.summary) || (name + ' shipped ' + version);
  const fields = [];
  if (!/^https:\/\//i.test(url)) fields.push('url');
  if (TOOL_STATES.indexOf(state) < 0) fields.push('state');
  if (oneLine.length > 140) fields.push('one_line');
  if (EVENT_KINDS.indexOf(kind) < 0) fields.push('kind');
  if (summary.length > 280) fields.push('summary');
  if (fields.length) { bad(res, 400, 'bad_payload', fields); return; }

  const token = process.env.ZAMA_TOKEN || '';
  if (!token) { bad(res, 500, 'not_configured'); return; }

  try {
    const event = await registry('event.append', token, {
      project_id: toolId,
      kind,
      summary,
      source: text(body.source) || 'hub-ship',
      evidence_url: text(body.evidence_url) || url,
      ts: text(body.ts) || undefined
    });
    if (!event.ok) { res.status(502).json({ ok: false, error: 'event_failed', detail: event }); return; }

    const tool = await registry('tool.upsert', token, {
      tool_id: toolId,
      name,
      version,
      one_line: oneLine,
      url,
      state
    });
    if (!tool.ok) { res.status(502).json({ ok: false, error: 'tool_failed', event: event.data, detail: tool }); return; }

    buckets.delete(ip);
    res.status(200).json({ ok: true, event: event.data, tool: tool.data });
  } catch (e) {
    bad(res, 502, 'registry_unreachable');
  }
};

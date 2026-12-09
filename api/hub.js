const crypto = require('crypto');
const data = require('../lib/data.json');
const HASH = require('fs').readFileSync(require('path').join(__dirname, '../lib/hash.txt'), 'utf8').trim();
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const pw = String((body && body.password) || '');
  const got = crypto.createHash('sha256').update(pw).digest();
  const want = Buffer.from(HASH, 'hex');
  const ok = got.length === want.length && crypto.timingSafeEqual(got, want);
  if (!ok) { await new Promise(r => setTimeout(r, 900)); res.status(401).json({ ok: false }); return; }
  res.status(200).json({ ok: true, ...data, updated: data.updated || null });
};


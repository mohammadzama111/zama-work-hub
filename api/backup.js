const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const HASH = fs.readFileSync(path.join(__dirname, '../lib/hash.txt'), 'utf8').trim();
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
  const name = String((body && body.name) || '');
  if (!/^[a-z0-9-]+\.zip$/.test(name)) { res.status(400).json({ ok: false }); return; }
  const fp = path.join(__dirname, '../lib/backups', name);
  if (!fs.existsSync(fp)) { res.status(404).json({ ok: false }); return; }
  const buf = fs.readFileSync(fp);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"');
  res.status(200).send(buf);
};


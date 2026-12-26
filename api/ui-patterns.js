const fs = require('fs');
const path = require('path');

// Public read-only view of the UI-patterns tracker. No password: it holds no owner data,
// only which UI pattern landed on which site. Writes are done by the master agent in the repo.
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req.method !== 'GET') { res.status(405).json({ ok: false }); return; }
  try {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../lib/ui-patterns.json'), 'utf8'));
    res.status(200).json(data);
  } catch (e) {
    res.status(500).json({ ok: false, error: 'data_missing' });
  }
};

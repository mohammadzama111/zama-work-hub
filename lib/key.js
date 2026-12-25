// The hub's signing key, in one place.
//
// It is read from the Vercel env var HUB_SHIP_KEY, so the repository never carries it: not in the
// tree, not in a bundle, not in a zip. The file fallback exists only so a local checkout can still
// sign, and lib/hash.txt is git-ignored so it cannot come back by accident.
//
// If neither is present this throws. That is deliberate: the alternative is a deployment that
// answers every login with a wrong comparison instead of saying it is misconfigured.

const fs = require('fs');
const path = require('path');

let cached = null;

function shipKey() {
  if (cached) return cached;
  const env = (process.env.HUB_SHIP_KEY || '').trim();
  if (env) {
    cached = env;
    return cached;
  }
  const file = path.join(__dirname, 'hash.txt');
  if (fs.existsSync(file)) {
    cached = fs.readFileSync(file, 'utf8').trim();
    return cached;
  }
  throw new Error('HUB_SHIP_KEY is not set and lib/hash.txt is absent');
}

module.exports = { shipKey };

// Writes public/version.txt at build time: the time is the build's time, the hash is the
// content's. The old flow stamped the file by hand, so a push could go live carrying the
// previous day's timestamp - a stamp that reads like a fact and is not one.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const h = crypto.createHash('sha256');
let counted = 0;

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

for (const base of ['public', 'lib', 'api']) {
  const dir = path.join(root, base);
  if (!fs.existsSync(dir)) continue;
  for (const file of walk(dir)) {
    if (path.basename(file) === 'version.txt') continue;
    h.update(path.relative(root, file));
    h.update(fs.readFileSync(file));
    counted += 1;
  }
}

if (!counted) {
  console.error('make-version: nothing to hash, refusing to write a fake stamp');
  process.exit(1);
}

// Sha build se: VERCEL_GIT_COMMIT_SHA. Env na mile (local build) to content hash, aur log me saaf.
const commit = String(process.env.VERCEL_GIT_COMMIT_SHA || '').trim();
const sha = commit ? commit.slice(0, 12) : h.digest('hex').slice(0, 12);
const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const line = 'zama-work-hub ' + stamp + ' ' + sha + '\n';
fs.writeFileSync(path.join(root, 'public/version.txt'), line);
console.log('wrote public/version.txt: ' + line.trim() + ' (' + counted + ' files)');

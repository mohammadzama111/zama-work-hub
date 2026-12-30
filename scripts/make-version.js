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

/* APK guard: ek app ke do raste (/apk/... aur /app/...) dono 200 dete the aur ek jaise lagte the.
   Ek din ek badal jata to user ko purana APK milta - bina kisi error ke. Is liye build hi ruk jaye:
   1) version.json ka apkUrl usi file par ho jo maujood hai, 2) us file ka sha256 version.json se mile,
   3) usi naam ki har doosri copy (public me kahin bhi) byte-for-byte wahi ho. */
function apkGuard() {
  const vjPath = path.join(root, 'public/app/version.json');
  if (!fs.existsSync(vjPath)) return;
  const vj = JSON.parse(fs.readFileSync(vjPath, 'utf8'));
  const name = 'zama-work-hub-' + String(vj.versionName || '').trim() + '.apk';
  if (!vj.versionName) { console.error('apk-guard: version.json me versionName nahi hai'); process.exit(1); }
  const copies = walk(path.join(root, 'public')).filter((f) => path.basename(f) === name);
  if (!copies.length) { console.error('apk-guard: public me ' + name + ' hi nahi mila'); process.exit(1); }
  const hashOf = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const hashes = copies.map(hashOf);
  const uniq = [...new Set(hashes)];
  if (uniq.length > 1) {
    console.error('apk-guard: ek hi version ki copies alag hain - ' + copies.map((f, i) => path.relative(root, f) + '=' + hashes[i].slice(0, 12)).join(', '));
    process.exit(1);
  }
  if (String(vj.sha256 || '') !== uniq[0]) {
    console.error('apk-guard: version.json ka sha256 (' + String(vj.sha256).slice(0, 12) + ') file se (' + uniq[0].slice(0, 12) + ') match nahi karta');
    process.exit(1);
  }
  const u = new URL(String(vj.apkUrl || ''));
  const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
  const target = path.join(root, 'public', rel);
  if (!fs.existsSync(target)) {
    console.error('apk-guard: apkUrl ' + u.pathname + ' public me maujood nahi');
    process.exit(1);
  }
  if (hashOf(target) !== uniq[0]) {
    console.error('apk-guard: apkUrl ka file baaki copies se alag hai');
    process.exit(1);
  }
  if (String(u.host) !== 'zama-work-hub.vercel.app') {
    console.error('apk-guard: apkUrl ka host badal gaya: ' + u.host);
    process.exit(1);
  }
  console.log('apk-guard ok: ' + name + ' x' + copies.length + ' copy, sha ' + uniq[0].slice(0, 12) + ', apkUrl ' + u.pathname);
}
apkGuard();

// Sha build se: VERCEL_GIT_COMMIT_SHA. Env na mile (local build) to content hash, aur log me saaf.
const commit = String(process.env.VERCEL_GIT_COMMIT_SHA || '').trim();
const sha = commit ? commit.slice(0, 12) : h.digest('hex').slice(0, 12);
const stamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const line = 'zama-work-hub ' + stamp + ' ' + sha + '\n';
fs.writeFileSync(path.join(root, 'public/version.txt'), line);
console.log('wrote public/version.txt: ' + line.trim() + ' (' + counted + ' files)');

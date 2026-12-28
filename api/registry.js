// /registry.json - the registry reads every site itself.
//
// No row is written by hand: each row is one live fetch of that site's own version stamp,
// with a cache-buster, right now. If a site cannot be read, the row says "unreachable" -
// it never guesses a version.
//
// The Drive registry (read.tools) is read as a second column, only to compare: a row whose
// recorded value differs from the live stamp is "mismatch", and a recorded value older than
// 24 hours is "stale". The Drive sheet is not the source of any version here.

const REGISTRY = 'https://script.google.com/macros/s/AKfycbw6qxVhh1eaN4LApj27nGMR0X3cuTfsvM_nU0G8itSSqz4T_t20_30nWxT04kB7qZ2hlA/exec';
const TIMEOUT_MS = 6000;
const STALE_HOURS = 24;

const SITES = [
  { id: 'jarvis',         name: 'Jarvis',           site: 'https://jarvis-sigma-lac.vercel.app',            url: 'https://jarvis-sigma-lac.vercel.app/version.txt',  kind: 'text' },
  { id: 'zama-work-hub',  name: 'Zama Work Hub',    site: 'https://zama-work-hub.vercel.app',               url: 'https://zama-work-hub.vercel.app/version.txt',     kind: 'text' },
  { id: 'zama-core',      name: 'Zama Core',        site: 'https://zama-core.vercel.app',                   url: 'https://zama-core.vercel.app/version.txt',         kind: 'text' },
  { id: 'zama-share',     name: 'Zama Share',       site: 'https://zama-share.vercel.app',                  url: 'https://zama-share.vercel.app/app/version.json',   kind: 'json' },
  { id: 'zama-studio',    name: 'Zama Studio',      site: 'https://zama-studio.vercel.app',                 url: 'https://zama-studio.vercel.app/version.txt',       kind: 'text' },
  { id: 'zama-assistant', name: 'Zama Assistant',   site: 'https://zama-assistant.vercel.app',              url: 'https://zama-assistant.vercel.app/version.txt',    kind: 'text' },
  { id: 'ustad-e-sheri',  name: 'Ustad-e-Shayari',  site: 'https://ustad-e-sheri.vercel.app',               url: 'https://ustad-e-sheri.vercel.app/version.txt',     kind: 'text' },
  { id: 'street-empire',  name: 'Street Empire',    site: 'https://zamacity.vercel.app/street-empire.html',  url: 'https://zamacity.vercel.app/apk/version.json',     kind: 'json' },
  { id: 'husaini-library',name: 'Shia Books library', site: 'https://zama-shai-book-library.edgeone.app',    url: 'https://zama-shai-book-library.edgeone.app/version.txt', kind: 'text' },
  { id: 'ibs3d',          name: 'IBS3D web',        site: 'https://mohammadzama111.github.io/ibs3d/',        url: 'https://mohammadzama111.github.io/ibs3d/version.txt', kind: 'text' },
  { id: 'zama-ai',        name: 'Zama AI',          site: 'https://mohammadzama111.github.io/zama-ai/',      url: 'https://mohammadzama111.github.io/zama-ai/version.txt', kind: 'text' }
];

function withCb(url) {
  return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'cb=' + Date.now();
}

async function fetchText(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(withCb(url), {
      signal: ctl.signal,
      redirect: 'follow',
      headers: { 'user-agent': 'zama-registry-pull/1' }
    });
    const body = await r.text();
    return { status: r.status, body };
  } finally {
    clearTimeout(timer);
  }
}

// A stamp is "name version date sha" or similar. The build id is the hex token, when present.
function parseText(body) {
  const line = String(body || '').trim().split('\n')[0].trim();
  if (!line || line[0] === '<') return null;
  const tokens = line.split(/\s+/);
  let sha = null;
  for (const t of tokens) {
    if (/^[0-9a-f]{7,40}$/i.test(t) && /[0-9]/.test(t) && /[a-f]/i.test(t)) { sha = t; break; }
  }
  return { version: line, sha };
}

function parseJson(body) {
  let d;
  try { d = JSON.parse(body); } catch (e) { return null; }
  if (!d || !d.versionName) return null;
  const sha = d.sha256 ? String(d.sha256).slice(0, 12) : null;
  return { version: d.versionName + (d.versionCode ? ' (code ' + d.versionCode + ')' : ''), sha };
}

// Ek stamp jo apne andar saal-purana date likhta hai, wo "mismatch" nahi - wo toota hua stamp hai.
const MAX_STAMP_AGE_DAYS = 365;
function stampDate(v) {
  const m = String(v || '').match(/(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}/);
  if (!m) return null;
  const t = Date.parse(m[1] + 'T00:00:00Z');
  return isNaN(t) ? null : t;
}

// Compare sirf asli stamp se: "0.2.27 (code 35)" aur "0.2.27" ek hi build hain, aur registry
// kabhi stamp ke aage apni tippani jod deti hai ("... 284baeed80d7 (stamp hand-written in the
// repo: not proof of the live build)") - wo tippani mismatch nahi hai, is liye hata di jaati hai.
function core(v) {
  let t = String(v || '').toLowerCase().replace(/\s*\([^)]*\)/g, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  t = t.replace(/-(armv7|arm64|universal|x86_64|x86)$/, '').trim();
  return t;
}

// Drive registry 60 second tak cache me: pehle har request par Apps Script call hoti thi
// (3.5-4 s), ab ek call ka jawab 60 s tak wahi rehta hai. Live stamps phir bhi har request par
// apni asli fetch karte hain - sirf Drive ka column cache hota hai.
const REG_CACHE = { at: 0, val: null };
const REG_TTL_MS = 60000;

async function readRegistryFresh() {
  try {
    const { status, body } = await fetchText(REGISTRY + '?action=read.tools');
    if (status !== 200) return { ok: false, rows: {} };
    const d = JSON.parse(body);
    if (!d.ok) return { ok: false, rows: {} };
    const rows = {};
    for (const t of ((d.data || {}).tools || [])) rows[t.tool_id] = t;
    return { ok: true, rows };
  } catch (e) {
    // Drive ki error text kabhi response me nahi jaati: row khaali rehti hai, bas.
    return { ok: false, rows: {} };
  }
}

async function readRegistry() {
  const now = Date.now();
  if (REG_CACHE.val && now - REG_CACHE.at < REG_TTL_MS) return REG_CACHE.val;
  const val = await readRegistryFresh();
  // sirf kamyab jawab cache karo - fail hua to agla request dobara koshish kare
  if (val.ok) { REG_CACHE.at = now; REG_CACHE.val = val; }
  return val;
}

async function buildRow(site, registry) {
  const checked_at = new Date().toISOString();
  let live = null;
  let why = null;
  try {
    const { status, body } = await fetchText(site.url);
    if (status !== 200) why = 'HTTP ' + status;
    else live = site.kind === 'json' ? parseJson(body) : parseText(body);
    if (status === 200 && !live) why = 'no readable stamp';
  } catch (e) {
    why = (e && e.name === 'AbortError') ? 'timeout' : String((e && e.message) || e);
  }

  const rec = registry.rows[site.id] || null;
  const registry_version = rec ? (rec.version || null) : null;
  let registry_age_h = null;
  if (rec && rec.updated_at) {
    const t = Date.parse(rec.updated_at);
    if (!isNaN(t)) registry_age_h = Math.round((Date.now() - t) / 3600000 * 10) / 10;
  }

  let status;
  let note = live ? null : why;
  if (!live) {
    status = 'unreachable';
  } else {
    const sd = stampDate(live.version);
    const ageDays = sd === null ? null : Math.round((Date.now() - sd) / 86400000);
    if (ageDays !== null && ageDays > MAX_STAMP_AGE_DAYS) {
      status = 'stamp_invalid';
      note = 'site ka stamp khud ' + ageDays + ' din purana date likhta hai - stamp toota hua hai';
    } else {
      // Drive sheet manual hai: uski purani value site ka status nahi badalti.
      // Wo sirf drift hai - jaankari ke liye, alarm nahi.
      status = 'ok';
    }
  }

  // stale = the recorded registry value has not been refreshed for a day. A row with no
  // recorded value cannot be stale; it is simply new.
  const stale = registry_age_h !== null && registry_age_h > STALE_HOURS;

  const drift = (registry_version && live && core(registry_version) !== core(live.version))
    ? registry_age_h : null;

  return {
    site: site.id,
    name: site.name,
    page: site.site,
    stamp_url: site.url,
    live_version: live ? live.version : null,
    sha: live ? live.sha : null,
    registry_version,
    registry_drift_hours: drift,
    status,
    stale,
    checked_at,
    note
  };
}

module.exports = async function handler(req, res) {
  const registry = await readRegistry();
  const rows = await Promise.all(SITES.map((s) => buildRow(s, registry)));
  // Sirf teen status gine jaate hain: ok / stamp_invalid / unreachable.
  // Drive ki purani value (stale / drift) jaankari hai, alarm nahi - is liye counts me nahi.
  const counts = { ok: 0, stamp_invalid: 0, unreachable: 0 };
  for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
  const drive_stale_rows = rows.filter((r) => r.stale).length;
  const payload = {
    ok: true,
    generated_at: new Date().toISOString(),
    source: 'live pull: har row us site ke apne version stamp se aayi hai',
    registry_source: registry.ok ? 'read.tools' : 'unavailable',
    stale_rule: 'stale = Drive registry me likhi value ' + STALE_HOURS + ' ghante se purani hai; status sirf live stamp se banta hai (ok / unreachable / stamp_invalid)',
    drive_note: 'Drive sheet abhi manual hai - registry_drift_hours sirf jaankari ke liye hai, site kharab nahi',
    counts,
    drive_stale_rows,
    rows
  };
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=120');
  res.status(200).send(JSON.stringify(payload, null, 1));
};

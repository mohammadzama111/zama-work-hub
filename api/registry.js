// /registry.json - the registry reads every site itself.
//
// No row is written by hand: each row is one live fetch of that site's own version stamp,
// with a cache-buster, right now. If a site cannot be read, the row says "unreachable" -
// it never guesses a version.
//
// The Drive registry (read.tools) is read as a second column, only to compare VERSIONS: a row
// whose recorded value differs from the live stamp is "drift"; a row whose recorded value matches
// is "fresh" (sheet ki tareekh se koi farq nahi padta); a site with no recorded row is "no_entry".
// The Drive sheet is not the source of any version here, and its timestamp is only information.

const REGISTRY = 'https://script.google.com/macros/s/AKfycbw6qxVhh1eaN4LApj27nGMR0X3cuTfsvM_nU0G8itSSqz4T_t20_30nWxT04kB7qZ2hlA/exec';
const TIMEOUT_MS = 6000;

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
// Stamp apne andar deploy ka poora waqt likhta hai ("... 2026-12-28T10:02:02Z abc1234").
// Wahi deploy ka asli record hai - kisi sheet ya file ki zaroorat nahi.
function stampTime(v) {
  const m = String(v || '').match(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))/);
  return m ? m[1] : null;
}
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

  // Freshness ka record do jagah se aa sakta hai, aur unka matlab alag hai:
  //
  // A) STAMP-BACKED (site ka apna stamp, jisme build ka waqt hai): record deploy ne khud likha hai
  //    build ke waqt - wahi asli record hai. Sheet se compare hi nahi karte, kyunki sheet koi bharta
  //    nahi; us se compare karna har roz jhootha laal/peela paida karta hai.
  //      stamp            = record site ke apne stamp se, hamesha taaza
  //
  // B) SHEET-BACKED (jis site ka stamp waqt nahi deta): sheet hi record hai, is liye wahan alarm ka matlab hai:
  //      drift    (LAAL)  = sheet ka version live stamp se alag hai - jo chal raha hai wo record me nahi
  //      late     (PEELA) = version match karta hai, par sheet 24 ghante se refresh nahi hui - likhna baaki
  //      fresh            = version match + sheet 24 ghante ke andar
  //      no_entry         = sheet me us site ki row hi nahi
  const stamped = Boolean(live && stampTime(live.version));
  const drift = Boolean(registry_version && live && core(registry_version) !== core(live.version));
  const freshness = !live ? 'unknown'
    : stamped ? 'stamp'
    : !registry_version ? 'no_entry'
    : drift ? 'drift'
    : (registry_age_h !== null && registry_age_h > 24) ? 'late'
    : 'fresh';
  // purana naam `stale` sirf asli masle (drift) par true hai - peeli sustii alarm nahi.
  const stale = freshness === 'drift';

  return {
    site: site.id,
    name: site.name,
    page: site.site,
    stamp_url: site.url,
    live_version: live ? live.version : null,
    sha: live ? live.sha : null,
    registry_version,
    freshness,
    record_source: stamped ? 'stamp' : 'sheet',
    last_deploy_at: live ? stampTime(live.version) : null,
    sheet_age_hours: registry_age_h,
    registry_drift_hours: drift ? registry_age_h : null,
    status,
    stale,
    checked_at,
    note
  };
}


// ---------------------------------------------------------------------------
// Connection layer (?view=connections): one merged list of every work, so a dashboard or Jarvis
// reads this instead of keeping its own hand-written list.
//  - Registry rows are canonical; duplicate ids become aliases, never deleted.
//  - A live site the registry never had is still listed (source: "live").
//  - A project that exists but serves nothing is listed as "broken", never hidden.
//  - Games are out: they have their own status and update cycle, and the owner said the
//    dashboard is for websites, apps, tools and systems only.
const GAMES = {
  'street-empire': 'game',
  'zamacity': 'game',
  'ibs3d': 'game',
  'rickshaw-run': 'game',
  'lightkhel': 'game'
};

const CONNECTION_ALIASES = {
  'work-hub': 'zama-work-hub',
  'sudhaar': 'zama-sudhaar',
  'street-empire-game': 'street-empire',
  'zama-studio-agnes': 'zama-studio'
};

const CONNECTION_OVERRIDES = {
  'ustad-e-sheri': { url: 'https://ustad-e-shayari.vercel.app', note: 'registry row still carries the old domain; the 301 target is canonical' }
};

// Live and user-facing, but no registry row exists for them.
const LIVE_ONLY = [
  { id: 'masail-search', name: 'Masail Search', url: 'https://mohammadzama111.github.io/masail-search-site/', kind: 'site', note: 'live site GitHub Pages par hai; Vercel project masail-search khali duplicate hai (404) aur use nahi hota' },
  { id: 'zama-core', name: 'Zama Core', url: 'https://zama-core.vercel.app', kind: 'app', note: 'gated; the dashboard home' },
  { id: 'zama-archive-app', name: 'Zama Archive app', url: 'https://zama-archive-app.vercel.app', kind: 'app', note: 'separate project from zama-archive' },
  { id: 'zama-ai', name: 'Zama AI', url: 'https://mohammadzama111.github.io/zama-ai/', kind: 'site', note: 'GitHub Pages folder' },
  { id: 'zama-store', name: 'Zama Store', url: 'https://mohammadzama111.github.io/store/', kind: 'site', note: 'GitHub Pages folder' },
  { id: 'zama-pc', name: 'Zama PC', url: 'https://zama-pc-web.onrender.com/', kind: 'site', note: 'Render par hosted - registry me kabhi nahi tha' },
  { id: 'mz-player', name: 'MZ Player', url: 'https://zama-direct-dl.onrender.com/', kind: 'app', note: 'Render par hosted (zama-direct-dl) - registry me kabhi nahi tha' }
];

// Exists but serves nothing. Shown, never hidden.
const KNOWN_DEAD = [
  // Khali jagah: agar koi project mar chuka hai to yahan rakho - page use "band" dikhata hai,
  // "broken" nahi. Abhi koi nahi.
];

function mergeConnections(registryRows, deployRows) {
  const byId = new Map();
  for (const r of Object.values(registryRows || {})) {
    const raw = String((r && r.tool_id) || '').trim();
    if (!raw) continue;
    const cid = CONNECTION_ALIASES[raw] || raw;
    if (GAMES[cid]) continue;
    const ov = CONNECTION_OVERRIDES[cid] || {};
    if (!byId.has(cid)) {
      byId.set(cid, {
        id: cid, name: r.name || cid, url: ov.url || r.url || '',
        version: r.version || '', state: ov.state || r.state || '',
        kind: ov.kind || 'work', source: 'registry',
        registry_ids: [raw], note: ov.note || '', updated_at: r.updated_at || ''
      });
    } else {
      const cur = byId.get(cid);
      cur.registry_ids.push(raw);
      // Asli row (raw === cid) hi sach hai. Alias row (work-hub, sudhaar) apna version
      // le kar aata hai ("retired 25 Dec") - usse canonical card par mat chadhao.
      if (raw === cid) {
        if (r.version) cur.version = r.version;
        if (r.name) cur.name = r.name;
        if (r.state) cur.state = CONNECTION_OVERRIDES[cid] && CONNECTION_OVERRIDES[cid].state ? CONNECTION_OVERRIDES[cid].state : r.state;
        if (r.url && !(CONNECTION_OVERRIDES[cid] && CONNECTION_OVERRIDES[cid].url)) cur.url = r.url;
      } else if (!cur.version && r.version) {
        cur.version = r.version;
      }
    }
  }
  for (const e of KNOWN_DEAD) {
    if (byId.has(e.id) || GAMES[e.id]) continue;
    byId.set(e.id, { id: e.id, name: e.name, url: e.url, version: '', state: 'broken', kind: e.kind || 'app', source: 'dead', registry_ids: [], note: e.note || '', updated_at: '' });
  }
  for (const e of LIVE_ONLY) {
    if (byId.has(e.id) || GAMES[e.id]) continue;
    byId.set(e.id, { id: e.id, name: e.name, url: e.url, version: '', state: 'live', kind: e.kind || 'site', source: 'live', registry_ids: [], note: e.note || '', updated_at: '' });
  }
  // Har card par aakhri deploy: kab aur kaunsa commit. Wahi live rows se jo /registry.json banati hain.
  const bySite = {};
  for (const r of (deployRows || [])) if (r && r.site) bySite[r.site] = r;
  const tools = [...byId.values()].map((t) => {
    const d = bySite[t.id];
    // Card par aakhri deploy dikhna chahiye: kab aur kaunsa commit. Stamp-backed sites ka
    // version string pehle se waqt + sha rakhta hai, is liye wahan kuch jodna nahi padta;
    // jinke paas stamp nahi (sheet-backed), unke liye sach likha jaata hai - "pata nahi".
    const hasStamp = /\b[0-9a-f]{12}\b/.test(String(t.version || ''));
    let version = (d && d.live_version) || t.version || '';   // live stamp pehle, sheet ki purani value baad me
    if (d && d.last_deploy_at && !hasStamp) version = (version ? version + ' · ' : '') + 'deploy ' + d.last_deploy_at + (d.sha ? ' ' + d.sha : '');
    if (d && !d.last_deploy_at && !hasStamp) version = (version ? version + ' · ' : '') + (d.sha ? 'deploy ' + d.sha + ' (waqt pata nahi)' : 'deploy ka waqt pata nahi (site apna stamp nahi deti)');
    return {
      ...t,
      version,
      aliases: t.registry_ids.filter((x) => x !== t.id),
      deploy: d ? { at: d.last_deploy_at || null, sha: d.sha || null } : null
    };
  });
  tools.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return tools;
}

function connectionsPayload(registry, deployRows) {
  const tools = mergeConnections(registry.ok ? registry.rows : {}, deployRows);
  const games = Object.keys(GAMES);
  return {
    ok: true,
    generated_at: new Date().toISOString(),
    registry_ok: registry.ok,
    note: 'Ek jagah par har kaam: registry rows + live-only + dead. Duplicate ids aliases hain, delete nahi kiye. Games jaan bujh kar bahar rakhe gaye hain.',
    games_excluded: games,
    counts: {
      total: tools.length,
      registry: tools.filter((t) => t.source === 'registry').length,
      live_only: tools.filter((t) => t.source === 'live').length,
      dead: tools.filter((t) => t.source === 'dead').length,
      games_excluded: games.length
    },
    tools
  };
}

module.exports = async function handler(req, res) {
  const registry = await readRegistry();
  if (String((req.query && req.query.view) || '') === 'connections') {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    const registry = await readRegistry();
    const rows = await Promise.all(SITES.map((s) => buildRow(s, registry)));
    res.status(200).send(JSON.stringify(connectionsPayload(registry, rows), null, 1));
    return;
  }
  const rows = await Promise.all(SITES.map((s) => buildRow(s, registry)));
  // Sirf teen status gine jaate hain: ok / stamp_invalid / unreachable.
  // Drive ki purani value (stale / drift) jaankari hai, alarm nahi - is liye counts me nahi.
  const counts = { ok: 0, stamp_invalid: 0, unreachable: 0 };
  for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
  // Freshness counts (sheet ke muqable): ye status se alag hain.
  const freshness_counts = { stamp: 0, fresh: 0, late: 0, drift: 0, no_entry: 0, unknown: 0 };
  for (const r of rows) freshness_counts[r.freshness] = (freshness_counts[r.freshness] || 0) + 1;
  const drift_rows = rows.filter((r) => r.freshness === 'drift').length;
  const late_rows = rows.filter((r) => r.freshness === 'late').length;
  const stamp_rows = rows.filter((r) => r.freshness === 'stamp').length;
  // Sheet me row hi nahi (chahe row ka apna stamp ho): ye ginti freshness se alag rakhi jaati hai,
  // warna stamp-backed hone par 'sheet me row nahi' wali jaankari chhup jaati hai.
  const sheet_missing_rows = rows.filter((r) => !r.registry_version).length;
  const payload = {
    ok: true,
    generated_at: new Date().toISOString(),
    source: 'live pull: har row us site ke apne version stamp se aayi hai',
    registry_source: registry.ok ? 'read.tools' : 'unavailable',
    freshness_rule: 'Record do jagah se: STAMP-BACKED rows ka record site ka apna stamp hai (build ke waqt likha - waqt + sha), sheet se compare nahi hota kyunki sheet manual hai. SHEET-BACKED rows (jinka stamp waqt nahi deta): LAAL (drift) = sheet ka version live se alag, jaldi dekho; PEELA (late) = version match par sheet 24 ghante se refresh nahi hui, likhna baaki; fresh = match + 24 ghante ke andar; no_entry = sheet me row nahi. Status sirf live stamp se banta hai (ok / unreachable / stamp_invalid)',
    ci_note: 'CI ka result kisi bhi site par proof nahi hai: GitHub Actions is account par blocked hai (budget $0). 11 repos me 25 workflow file hain aur unme se koi asli me nahi chalta - har run 0 step par khatam hota hai (zama-share ka run 52488674984: 4 jobs, steps [], seedha failure). Jo cheez kabhi chalti hi nahi wo suraksha nahi deti, sirf suraksha ka ehsaas deti hai. Jo agent "CI green hai" kahe, wo galat hai.',
    guard_note: 'Jo guard kabhi chala hi nahi, wo guard nahi hai.',
    push_note: 'on:push workflows abhi 4 hain, sab register repo me (dnscontrol, prettier, publish, raw-api). register par abhi 0 runs hain - pehla push 4 emails layega. zama-share ka on:push 29 Dec ko hat gaya (ab workflow_dispatch).',
    drive_note: 'Drive sheet manual hai. Freshness sheet ke version aur live stamp ke match se banti hai; sheet_age_hours sirf jaankari ke liye hai.',
    counts,
    freshness_counts,
    drift_rows,
    late_rows,
    stamp_rows,
    sheet_missing_rows,
    rows
  };
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=120');
  res.status(200).send(JSON.stringify(payload, null, 1));
};

// Test hook: scripts/test-stamp-parse.mjs inhi functions par asli stamp strings chalata hai.
module.exports.__test = { parseText, parseJson, stampTime, stampDate, core, mergeConnections, connectionsPayload };

// /api/tools - the merged connection list.
//
// Why this exists: the registry (Apps Script, ?action=read.tools) knows 32 rows, but it is
// read-only and it does not know about every live site. The live sites know nothing about the
// registry. This endpoint puts both in one list, so a dashboard (or Jarvis) reads one URL
// instead of keeping its own hand-written list.
//
// Rules it follows:
//  - Duplicates are NOT deleted. One canonical id keeps the row, the other ids become aliases.
//  - A row whose URL is dead is shown as "broken", never hidden. Someone has to see it to fix it.
//  - A live site that is not in the registry is still listed (source: "live"), so nothing falls
//    out of the list just because nobody wrote it down.
//  - Live checks are opt-in (?check=1) and time-boxed, because 30+ URLs on every request would
//    make the page slow.
//
// Adding a project: POST {"url": "https://..."} to this endpoint. It checks the URL and returns
// the exact row to add to CONNECTIONS below. One line, one commit - that is the only add path.

const REGISTRY = 'https://script.google.com/macros/s/AKfycbw6qxVhh1eaN4LApj27nGMR0X3cuTfsvM_nU0G8itSSqz4T_t20_30nWxT04kB7qZ2hlA/exec';
const CHECK_TIMEOUT_MS = 4000;
const CHECK_CAP = 40;

// One canonical row per work. Registry rows use their tool_id; anything here only adds the facts
// the registry cannot know (alias, fixed URL, a live site the registry never had).
const CONNECTIONS = {
  // id -> overrides
  'ustad-e-sheri': { url: 'https://ustad-e-shayari.vercel.app', note: 'registry row still carries the old domain; the 301 target is canonical' },
  'zama-work-hub': { aliases: ['work-hub'] },
  'zama-sudhaar': { aliases: ['sudhaar'] },
  'street-empire': { aliases: ['street-empire-game'] },
  'zama-studio': { aliases: ['zama-studio-agnes'] },
};

// Live and user-facing, but no registry row exists for them.
// Known dead: a project that exists but serves nothing. Shown, never hidden - someone has to see it.
const KNOWN_DEAD = [
  { id: 'masail-search', name: 'Masail Search', url: 'https://masail-search.vercel.app', kind: 'app', note: 'Vercel project exists, the domain answers 404 - no deployment behind it' },
];

const LIVE_ONLY = [
  { id: 'zama-core', name: 'Zama Core', url: 'https://zama-core.vercel.app', kind: 'app', note: 'gated; the dashboard home' },
  { id: 'zamacity', name: 'Zama City', url: 'https://zamacity.vercel.app', kind: 'site', note: 'registry only had its street-empire sub-page' },
  { id: 'zama-archive-app', name: 'Zama Archive app', url: 'https://zama-archive-app.vercel.app', kind: 'app', note: 'separate project from zama-archive' },
  { id: 'ibs3d', name: 'IBS3D', url: 'https://mohammadzama111.github.io/ibs3d/', kind: 'site', note: 'GitHub Pages folder' },
  { id: 'zama-ai', name: 'Zama AI', url: 'https://mohammadzama111.github.io/zama-ai/', kind: 'site', note: 'GitHub Pages folder' },
  { id: 'zama-store', name: 'Zama Store', url: 'https://mohammadzama111.github.io/store/', kind: 'site', note: 'GitHub Pages folder' },
  { id: 'rickshaw-run', name: 'Rickshaw Run', url: 'https://mohammadzama111.github.io/rickshaw-run/', kind: 'site', note: 'GitHub Pages repo' },
];

async function readRegistry() {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(REGISTRY + '?action=read.tools', { signal: ctl.signal });
    if (!r.ok) return { ok: false, rows: [] };
    const d = await r.json();
    if (!d.ok) return { ok: false, rows: [] };
    return { ok: true, rows: (d.data && d.data.tools) || [] };
  } catch (e) {
    return { ok: false, rows: [], error: String(e.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

async function checkOne(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), CHECK_TIMEOUT_MS);
  const started = Date.now();
  try {
    const r = await fetch(url, { redirect: 'follow', signal: ctl.signal, headers: { 'user-agent': 'zama-hub-connection-check' } });
    return { status: r.status, ok: r.status >= 200 && r.status < 400, ms: Date.now() - started };
  } catch (e) {
    return { status: 0, ok: false, ms: Date.now() - started, error: String(e.message || e).slice(0, 80) };
  } finally {
    clearTimeout(timer);
  }
}

function merge(registryRows) {
  const byId = new Map();
  const aliasOf = {};
  for (const [cid, row] of Object.entries(CONNECTIONS)) {
    for (const a of (row.aliases || [])) aliasOf[a] = cid;
  }

  for (const r of registryRows) {
    const raw = String(r.tool_id || '').trim();
    if (!raw) continue;
    const cid = aliasOf[raw] || raw;
    const override = CONNECTIONS[cid] || {};
    if (!byId.has(cid)) {
      byId.set(cid, {
        id: cid,
        name: r.name || cid,
        url: override.url || r.url || '',
        version: r.version || '',
        state: override.state || r.state || '',
        kind: override.kind || 'registry',
        source: 'registry',
        registry_ids: [raw],
        note: override.note || '',
        updated_at: r.updated_at || '',
      });
    } else {
      const cur = byId.get(cid);
      cur.registry_ids.push(raw);
      if (!cur.version && r.version) cur.version = r.version;
    }
  }

  for (const e of KNOWN_DEAD) {
    if (byId.has(e.id)) continue;
    byId.set(e.id, {
      id: e.id, name: e.name, url: e.url, version: '', state: 'broken', kind: e.kind || 'app',
      source: 'dead', registry_ids: [], note: e.note || '', updated_at: '',
    });
  }

  for (const e of LIVE_ONLY) {
    if (byId.has(e.id)) continue;
    byId.set(e.id, {
      id: e.id,
      name: e.name,
      url: e.url,
      version: '',
      state: 'live',
      kind: e.kind || 'site',
      source: 'live',
      registry_ids: [],
      note: e.note || '',
      updated_at: '',
    });
  }

  const tools = [...byId.values()].map((t) => ({
    ...t,
    aliases: t.registry_ids.filter((x) => x !== t.id),
  }));
  tools.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return tools;
}

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');

  if (req.method === 'POST') {
    // The add path: hand it a URL, get back the row to put in CONNECTIONS.
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const url = String((body && body.url) || '').trim();
    if (!/^https:\/\/[^\s]+$/i.test(url)) {
      res.status(400).json({ ok: false, error: 'url must start with https://' });
      return;
    }
    const live = await checkOne(url);
    const id = (body && body.id) || url.replace(/^https:\/\//i, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
    res.status(200).json({
      ok: true,
      live,
      row: { id, name: (body && body.name) || id, url, kind: (body && body.kind) || 'site', note: (body && body.note) || '' },
      how_to_add: 'Add this row to LIVE_ONLY in api/tools.js (or its overrides to CONNECTIONS) and deploy. The registry itself is read-only from here.',
    });
    return;
  }

  const reg = await readRegistry();
  const tools = merge(reg.rows);

  let checked = 0;
  if (String((req.query && req.query.check) || '') === '1') {
    const slice = tools.slice(0, CHECK_CAP);
    const results = await Promise.all(slice.map((t) => (t.url ? checkOne(t.url) : Promise.resolve({ status: 0, ok: false, ms: 0, error: 'no url' }))));
    const at = new Date().toISOString();
    results.forEach((r, i) => { slice[i].live = { ...r, checked_at: at }; checked = i + 1; });
  }

  const broken = tools.filter((t) => t.state === 'broken' || (t.live && !t.live.ok));
  res.status(200).json({
    ok: true,
    generated_at: new Date().toISOString(),
    registry_ok: reg.ok,
    registry_error: reg.error || null,
    checked,
    counts: {
      total: tools.length,
      registry: tools.filter((t) => t.source === 'registry').length,
      live_only: tools.filter((t) => t.source === 'live').length,
      dead: tools.filter((t) => t.source === 'dead').length,
      broken: broken.length,
    },
    broken: broken.map((t) => ({ id: t.id, url: t.url, state: t.state, live: t.live || null, note: t.note })),
    tools,
  });
};

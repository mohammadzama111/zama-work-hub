# Zama Work Hub (source)

Private hub that lists every Zama work: status, details, code links and backups.

- `public/` the page, `api/hub.js` password gated data API, `api/backup.js` admin zip download.
- `lib/data.json` all project text and status (the "data" of the hub).
- Hosted on Vercel (project zama-work-hub), deployed by a short-lived token. Hobby plan, free.

## Not in this repo (on purpose)
- The password and its hash (`lib/hash.txt`). The password is only in the vault.
- Backup zips (`lib/backups`). Copies live in Google Drive "Zama Backups" and the private repo zama-backups.
- No keys, tokens or logins, ever.

Snapshot taken 8 Dec 2026. Updated at each hub deploy (about 2 a day).

Note: the owner email is replaced by a placeholder in lib/data.json of this repo.

Note: the owner email is replaced by a placeholder in lib/data.json of this repo.


## Writing an event without the ship key: POST /api/event

The ship key can write a row. Most agents only need to record that something shipped, so they get a
token instead, and a token can only append an event.

1. The hub owner mints a token for one agent (admin only, signed with the ship key):
   `POST /api/token` with header `x-ship-sig` (HMAC-SHA256 of the raw body with lib/hash.txt) and
   body `{"agent_id":"street-empire-agent","allow":["street-empire"],"days":30}`.
   The response carries `token` once, plus `id` and `expires_at`.
2. The agent writes an event:
   `POST /api/event` with header `authorization: Bearer <token>` and body
   `{"project_id":"street-empire","kind":"build","summary":"...","evidence_url":"https://..."}`.
   `kind` is one of build, video, tool, record, fix. `summary` is at most 280 characters.
3. The route fills the agent id (from the token) and the timestamp (server clock) itself; a caller
   that sends its own is ignored, not trusted. A token can only write for the `project_id`s in its
   own allow list, and cannot touch a row.
4. Revoking: `POST /api/token` with `{"action":"revoke","id":"<token id>"}` returns the exact entry
   to add to `lib/revoked-tokens.json` (or the id to add to `EVENT_REVOKED_IDS`); the route reads
   that list on every request, so the revocation is live once the change is deployed.

### Claim codes

A token never travels through a chat or a report. `/api/token` also returns a claim code
(10 characters, `XXXXX-XXXXX`, 15 minutes) and the agent collects its own token:

`POST /api/claim` with `{"code":"6SWB8-6HMQK"}` (optionally `agent_id`, which must match the code's
owner) returns `{agent_id, allow, token, token_expires_at, claimed_at}`.

The code is stored nowhere - the claim record keeps `sha256(code)` - and it is bound to one agent and
that agent's project_ids, so it cannot be spent on another agent's work. One use, then `409
already_claimed`; after 15 minutes, `410 expired`. Every mint writes a `claim-open` record and every
claim writes a `claim-used` record (project `zama-registry`, source `hub-token-admin` / `hub-claim`),
so the trail says which agent claimed and when.

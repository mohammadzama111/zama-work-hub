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


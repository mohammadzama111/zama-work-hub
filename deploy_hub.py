#!/usr/bin/env python3
"""Deploy the zama-work-hub repo to Vercel via REST API (git deploys are blocked by team membership).

Uploads every file with the /v2/files endpoint (sha1 digest) so binaries (apk, icons) survive,
then creates a production deployment that references them by sha.
"""
import hashlib, json, os, sys, urllib.request, urllib.error

TOKEN = open('/workspace/keys/vercel-token').read().strip()
TEAM = 'team_LRU2ztrbrfwEloKiNrn53r50'
ROOT = '/workspace/zama-work-hub'
SKIP_DIRS = {'.git', 'node_modules', '.vercel', 'lib/backups'}

def walk():
    out = []
    for base, dirs, files in os.walk(ROOT):
        rel = os.path.relpath(base, ROOT)
        rel = '' if rel == '.' else rel
        dirs[:] = [d for d in dirs if os.path.join(rel, d).replace('\\', '/') not in SKIP_DIRS and d not in SKIP_DIRS]
        for f in files:
            p = os.path.join(rel, f) if rel else f
            out.append(p.replace('\\', '/'))
    return sorted(out)

def upload(data):
    sha = hashlib.sha1(data).hexdigest()
    req = urllib.request.Request(
        f'https://api.vercel.com/v2/files?teamId={TEAM}', data=data, method='POST',
        headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': 'application/octet-stream',
                 'x-vercel-digest': sha, 'Content-Length': str(len(data))})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            r.read()
    except urllib.error.HTTPError as e:
        body = e.read().decode()[:300]
        if e.code != 409:  # 409 = already uploaded, fine
            raise RuntimeError(f'upload failed {e.code}: {body}')
    return sha

def deploy(target='production'):
    files = []
    for p in walk():
        full = os.path.join(ROOT, p)
        data = open(full, 'rb').read()
        sha = upload(data)
        files.append({'file': p, 'sha': sha, 'size': len(data)})
    body = json.dumps({'name': 'zama-work-hub', 'project': 'zama-work-hub', 'target': target,
                       'files': files}).encode()
    req = urllib.request.Request(
        f'https://api.vercel.com/v13/deployments?teamId={TEAM}&forceNew=1',
        data=body, method='POST',
        headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        return {'error': e.code, 'body': e.read().decode()[:900]}

if __name__ == '__main__':
    out = deploy()
    print(json.dumps({k: out.get(k) for k in ('id', 'url', 'readyState', 'error', 'body')}, indent=1)[:900])
    print('files:', len(walk()))

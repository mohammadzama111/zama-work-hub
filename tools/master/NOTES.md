# Zama Master screen - architecture + refresh

PUBLIC side: https://zamaos.vercel.app par master.html NAHI hai (404 - jaan-boojh kar).
  - repo ka README-deploy.txt: "master.html JAAN-BOOJH KAR package me nahi hai". Home page ka Master card
    seedha Work Hub par jata hai. Koi stub nahi chahiye - 28 Dec ko ye faisla hua.

ZAMAOS DEPLOY (28 Dec se badal gaya - purana tareeka khatarnak hai):
  - Vercel project `zamaos` ab GitHub repo mohammadzama111/zamaos (main) se juda hai. Deploy = `git push`.
  - /workspace/zamaos-site/deploy.py PURANA hai aur ab use MAT karo: uski FILES list me 7 file hain,
    live par 20 (sw.js, tools.json, og.png, v2/, favicon.ico, manifest.json samet). Usse deploy karne par
    9 file ud jati hain aur PWA toot jati hai.
  - Sahi tareeka: /workspace/vzamaos (clone) me kaam karo, `node scripts/make-version.cjs` se version.txt
    banao, commit (author 143675301+mohammadzama111@users.noreply.github.com), push, phir
    `bash /workspace/vzamaos-check.sh` (19 URL + master 404 + APK size/sha + manifest + tools.json).
  - Rollback: `git revert` + push, ya POST /v10/projects/prj_H5MH8yRxs3RrEEneH1vUs6eINHVO/promote/dpl_CQvLmq4LfrnutbVzEwrD8y9reNqV
    (test kiya: 409 "already the current production deployment" = raasta zinda hai).
  - Live snapshot (28 Dec 11:10) + shas: /workspace/zamaos-rollback/ROLLBACK.md

PRIVATE side (data): https://zama-work-hub.vercel.app/master.html
  - page: public/master.html (login form, sessionStorage key 'zwh' = same session as hub)
  - api:  api/master.js (sha256 password check from lib/hash.txt, same 8/min per-IP limit as /api/hub)
  - data: lib/master.json
  - repo: /workspace/zama-work-hub (github mohammadzama111/zama-work-hub)

REFRESH (every 2-hour wake):
1. tools box:
   tools todos list --json > /tmp/todos.json
   tools tasks list --json > /tmp/tasks.json
   : > /tmp/details.jsonl
   jq -r '.todos[].id' /tmp/todos.json | while read id; do tools todos get --todo-id "$id" --include all --json \
     | jq -c '.todo | {id,status,owner,title,render}' >> /tmp/details.jsonl; done
   tools todos query --parent-id todo-01M8X6EDBE52S54KFW1R1WST9H --limit 100 --json > /tmp/zdata/children.json
   mkdir -p /tmp/zdata && cp /tmp/details.jsonl /tmp/tasks.json /tmp/todos.json /tmp/zdata/
   tools workspace put --path /tmp/zdata/details.jsonl --path /tmp/zdata/tasks.json --path /tmp/zdata/todos.json --path /tmp/zdata/children.json
2. workspace box:
   cd /workspace/zamaos-site && python3 build_master.py          # writes master.local.html (data wali file - deploy NAHI hoti)
   python3 - <<'PY'                                              # data -> hub repo
   import re,json
   d=json.loads(re.search(r'const DATA = (\{.*?\});\n', open('/workspace/zamaos-site/master.local.html').read(), re.S).group(1))
   json.dump(d, open('/workspace/zama-work-hub/lib/master.json','w'), ensure_ascii=False)
   PY
   cd /workspace/zama-work-hub && git add -A && git commit -m "Master data <date> - <n> works" \
     && git -c user.email=143675301+mohammadzama111@users.noreply.github.com push origin HEAD:main
   (deploy_hub.py / API deploy MAT karo - hub bhi git se juda hai; API deploy sirf apni FILES list janta hai
    aur baaki file - public/apk, naye page - uda deta hai. Push se deploy hota hai. Ek ghante me ek push.)
3. Verify: curl -sS https://zama-work-hub.vercel.app/api/master -X POST -H 'content-type: application/json' \
     --data '{"password":"x"}'  ->  401 (gate band nahi hai)
   curl -sS -o /dev/null -w '%{http_code}\n' https://zamaos.vercel.app/master.html  ->  404 (jaan-boojh kar)

STRUCTURE (26 Dec, 1:22 AM): 37 purane Zama City V1 todo "Zama City full rebuild" ke neeche children hain.
  build_master.py unhe top-level list se hata deta hai aur rebuild card ke andar "andar ke kaam" me dikhata hai.
  Isliye total 84 = 122 open - 38 children. children.json hi sach hai, todo list khud 122 dikhati hai.

OVERRIDES: /workspace/zamaos-site/overrides.json - todo_id -> {kyun, chahiye}.
  "kyun" = kyun atka (page par "Kyun atka:" line), "chahiye" = agla step (jab update se step na mile).
  Har refresh par ye file wahi rehti hai; naye atke kaam aayein to unka entry yahan add karo - record se, apne se nahi.

APK RULE (28 Dec update): zamaos git se juda hai, is liye APK repo me hi hai (ZamaOS-1.5.apk, 858,847 B).
  Git deploy purani file list se nahi chalta - repo ka poora tree jata hai, is liye APK kabhi nahi udta.
  (Purana khatra - API deploy se 9 file udna - ab lagu nahi hota, par deploy.py use hi mat karo.)
  Deploy ke baad ye check karo (karna zaroori hai):
    curl -sS -o /tmp/apk2 -w '%{http_code} %{size_download}\n' https://zamaos.vercel.app/ZamaOS-1.5.apk
    sha256sum /tmp/apk2 /workspace/zamaos-site/ZamaOS-1.5.apk   # dono same hone chahiye
  Live APK ka sha (26 Dec): 0d09ae01f87b3f3ea2011d4a51f5cf4ffaf8e6cca40032c4ab0ed2ffda4ea050, 858847 bytes.
  Work Hub par bhi APK hai (public/apk/) - deploy_hub.py binaries sha se upload karta hai; deploy ke baad
    https://zama-work-hub.vercel.app/apk/zama-work-hub-1.1.1.apk 200 + size match check karo.

KEYS (never in reports): /workspace/keys/vercel-token (team scope, 1 yr), /workspace/keys/github-token (repo, 90d)
GOTCHAS:
 - Vercel inline "data" must be plain text; base64 gets served as base64.
 - Git-push deploy ka asli niyam (28 Dec ko naapa): commit ka author email 143675301+mohammadzama111@users.noreply.github.com
   hona chahiye AUR author name "mohammadzama111" (a09b776 aise tha -> deploy bana; e297a74 ka author name
   "Mohammad Zama" tha -> Vercel ne chup-chaap koi deployment banaya hi nahi, push green raha).
   Isliye push ke baad 90 second me deployment check karo. Na bane to Vercel API se git deploy banao:
   POST /v13/deployments {name, project, target:production, gitSource:{type:github, repoId:1511805934, ref:main, sha}}.
   API se file-list wala deploy (deploy.py/deploy_hub.py) MAT karo - wo baaki file uda deta hai.
 - Hub deploy must upload binaries via /v2/files (deploy_hub.py does this) or the APK/icons vanish.

## 27 Dec 2026 - refresh ke do sudhaar
1. DETAILS FETCH: 8 saath me `>> /tmp/details.jsonl` karna galat tha - do lines mix ho kar JSON toot
   jata tha aur build chup-chaap purane data par chalta rehta tha. Sahi tarika:
   rm -rf /tmp/det && mkdir -p /tmp/det
   jq -r '.todos[].id' /tmp/todos.json | xargs -P 8 -I{} sh -c 'tools todos get --todo-id {} --include all --json > /tmp/det/{}.json'
   cat /tmp/det/*.json | jq -c 'select(.todo)|.todo|{id,status,owner,title,render}' > /tmp/details.jsonl
2. PUSH: `python3 sync_master.py` chalao (build + lib/master.json sync + push, ek hi command).
   Data same ho aur aakhri commit 6 ghante se naya ho to push nahi karta - deploy slot bachane ke liye
   (Main ka niyam: ek repo par ek ghante me ek push). --force se zabardasti push.
3. GIT AUTHOR: hub repo me user.email = 143675301+mohammadzama111@users.noreply.github.com hona chahiye.
   Galat author (agent@localhost, agent@instinct.com) se commit deploy hone par BLOCK ho jata hai.

TAZA-DATA KA NIYAM (29 Dec, main ki pakad):
  Cycle ke shuru me liya snapshot 10-15 minute purana ho sakta hai, aur usi beech koi update aa jaye
  to bucket galat dikhta hai (Class 10 Math: 14:17 ka snapshot, asli update 14:20/14:26 - "uske paas"
  dikha jabki kaam chal raha tha).
  Isliye har cycle me AAKHRI QADAM:
    1. python3 build_master.py  (poora snapshot)
    2. build se chup/uske_paas/bahar/ready_nl ke id nikaalo
    3. tools box: un ids ka tools todos get --include all --json -> /tmp/refetch2.jsonl -> workspace put
    4. merge + python3 build_master.py (dobara) -> YAHI number report me jate hain
  Bucket ka faisla hamesha TODO KI APNI aakhri update se hota hai (updates[0], chahe wo main ne likhi ho
  ya agent ne). Linked agent ki activity sirf extra line hai ("agent chal raha hai ...").

DOOSRA DEPLOY KARNE SE PEHLE (main ka order, 29 Dec 16:08):
  Jab ek site par doosri baar deploy karo, PEHLE likho ki pehla kyun kaafi nahi tha.
  Agar jawab "kuch bhool gaya" hai, to pehla deploy JALDI kiya gaya tha - usi ko theek karna hai,
  doosra deploy nahi. (Aaj zamaos par 9 deploy hue - 7 kisi doosre agent ke, 2 mere: ek ERROR
  schema ne roka, ek fix - wo "fail hua to dobara" wala case tha, niyam tod nahi, par batana chahiye.)

HAR CYCLE KI REPORT ME (main ka order, 29 Dec 16:22):
  "aaj ke deploys: X/100 - sabse zyada <site> ne Y"
  Aur agar koi site 2 se zyada deploy kare to us site ka naam lo.
  Kyun: 29 Dec ko library 9 + zamaos 9 = 18 deploy do sites ne liye; cap khatam hone par
  doosri sites (jaise Ustad) ruk jati hain. Jo ginti me nahi aati, wo kam nahi hoti.

DEPLOY KE BAAD VERIFY: asli live domain par karo (zama-work-hub.vercel.app), deployment URL par
  nahi. Vercel "READY" dikha kar bhi site 404 de sakti hai (SEO agent ne yahi pakda tha).

KAL (30 Dec) KA PLAN - 29 Dec 18:04 par tay:
1. Hub: 6 commit ek push me (registry CI/guard line, on:push ginti, CHANGELOG, master data x2...).
   Deploy ke baad ASLI live domain par proof: live file me ginti/string se (status code se nahi).
2. "Har site par app download, app site se auto-update" - rok "mera deploy" aaj khatam (cap reset 15:34).
   Library agent ka kaam hai; kal verify karna ki wo push me gaya aur live hua.
3. zama-share ka on: push - Zama Share agent aaj hata raha hai; kal push se pehle check karna.
   Main us repo me commit NAHI karunga (har repo ka apna maalik).
4. library aur zamaos: ek din me ek deploy (aaj 9-9 hue the, 2 se zyada).

# Live changes log (har push par ek line)

Rule (owner, 28 Dec 2026): jis site par push kiya, uski ek line yahan - kya badla, kis site par, kab. Warna baad me pata nahi chalta kya kab live hua.

| date (IST) | site | what changed | commit/where | verified live |
|---|---|---|---|---|
| 2026-12-30 09:47 | zama-studio.vercel.app | panel ab gate ka signed cookie maanta hai - ek password, ek hi baar | d93f9a9 | live: panel seedha khula |
| 2026-12-30 09:48 | zama-studio.vercel.app | gate apna 30-din ka token banata hai (Core ka 2-minute token cookie me nahi) | 312d8c1 | login ke 3 min baad reload - khula |
| 2026-12-30 10:00 | zama-work-hub.vercel.app | gate apna 30-din ka token + APK ka ek hi raasta + build par apk-guard | 275f136 | 4 min baad reload khula; APK sha version.json se match |
| 2026-12-30 10:20 | zama-work-hub.vercel.app | hub data: aaj ka kaam andar, aur data purana ho to laal dikhta hai | is push me | - |
| 2026-12-26 22:55 | mohammadzama111.github.io/zama-tools | placeholder contrast 3.69:1 -> 7.69:1, heading h3 -> h2 | zama-tools | 200, title 1,040, impeccable 0 |
| 2026-12-27 01:40 | zama-tools | Fuse.js fuzzy search (typo par bhi tool) + ui.js cache bump | zama-tools | live test: "capion lambi" -> Caption length fit |
| 2026-12-27 02:00 | zama-tools | apna 404.html (GitHub default 404 ki jagah) | ef3f7ca | 404 + apna page |
| 2026-12-27 07:32 | zama-tools | offline cache v14 me fuse.min.js | zama-tools | caches.keys() = zama-v14, 60 files |
| 2026-12-27 10:57 | zamaos.vercel.app | tool count 1,030 -> 1,040 (6 jagah) + Master card par "Login chahiye" | zamaos (deploy pending) | - |
| 2026-12-27 16:16 | zama-share.vercel.app | "Aapka network" card (IP/sheher/ISP, ipwho.is) | hub deploy | live, asli IP |
| 2026-12-27 18:23 | mohammadzama111.github.io | noscript ka doosra h1 -> h2 (ek hi h1) | 2ca675e | 200, h1 count 1 |
| 2026-12-28 07:07 | mohammadzama111.github.io | instant.page 5.2.0 (3KB local) - hover par zama-tools prefetch | bio repo | prefetch verified in browser |
| 2026-12-28 14:16 | zama-work-hub.vercel.app | /app/ APK download page gate se bahar (matcher me app/, path0 me /app allow); / aur /data/* gated hi | hub (middleware.js) | live: /app/ 200 title 'APK download', / 401, /data/data.json 401, /apk/ 200 148,341 B |
| 2026-12-28 15:22 | zama-work-hub.vercel.app | data.json ki 3 purani rows theek: apna APK 1.0.0 -> 1.1.1 (148,341 B), core row 26 Dec 00d6289 -> 28 Dec 389eae6 + naya /app/ page, ustad ka purana stamp_invalid jumla hata kar asli 2026-12-28T06:16:40Z likha | hub (lib/data.json) | deploy ke baad live se check |
| 2026-12-28 15:33 | zama-work-hub.vercel.app | Master page: 'chal raha' ka sakht matlab (48h), naye stat/chip - Purana haal, Khule (taza), Chhode hue (17 din+), laal badge; umar ab asli time se aur note-only update se reset nahi hoti | ye push | pending |
| 2026-12-29 15:34 | zama-work-hub.vercel.app | registry freshness ab version se (fresh/drift/no_entry), sheet ki tareekh sirf jaankari, har row par 'last deploy' site ke apne stamp se; /login page ka status 200 (API ka 401 waisa); Drive column 60s cache | ye push | deploy ke baad live se check |
| 2026-12-29 15:36 | zamaos.vercel.app | version.txt ab build ke waqt banta hai (buildCommand = node scripts/make-version.cjs, 31 char) - pehla attempt ERROR hua kyunki buildCommand 256 char se lamba tha (Vercel schema) | zamaos ab69a4c | live: zamaos 2026-12-29T10:06:14Z 93a3f7e3730e, 19-URL check fail=0 |
| 2026-12-29 15:37 | NOTE | zamaos par /master.html ka 404 JAAN-BOOJH KAR hai (README-deploy.txt me bhi likha hai). Master page sirf private hub par hai. Ise bug samajh kar "fix" mat karo. | - | - |

# Master page banane wale tools

`build_master.py` - todos snapshot (`/tmp/zdata/details.jsonl`) + `overrides.json` se `master.local.html` banata hai,
phir uska `const DATA` `lib/master.json` me jaata hai.

Kyun yahan rakha: 30 Dec 00:20 par sandbox reset hua aur ye script sirf /workspace me thi. Repo me hone se ye
dobara nahi khoyega. Isme koi token nahi hai - sirf script aur data.

Refresh ka tareeqa NOTES.md me hai (do-baar build: poora snapshot, phir bucket candidates dobara live).

# Agent tools - ek hi sach (26 December 2026)

Ye file hi wo jagah hai jahan se har agent ye do tools padhe. Kai copies mat banao.
Owner ka rule (26 Dec 2026): "Bahot kaam ka hai isko sabne use karo."

## 1. Impeccable - UI ki bhasha aur checker

- Repo: https://github.com/pbakaus/impeccable (Apache-2.0, 131,175 stars, aakhri push 26 Dec 2026)
- Kya karta hai: UI ka design vocabulary - "bolder karo", "polish karo" jaise shabdon ko kaam me badalta hai; `critique` design ko score karta hai; `audit` accessibility/performance/responsive check karta hai; 63 deterministic rules AI-slop pakadte hain (bina LLM, bina API key).
- Kaise chalayein (agent ke liye, 10 second):
  `npx --yes impeccable detect <url-ya-file-ya-folder>`
  Output: `[rule-name] kya galat hai + kyun` aur "N anti-patterns found". Advisory alag section me.
- Input: ek live URL, ek HTML file, ya folder.
- Output: text list, har line me rule ka naam + asli value (jaise 10.5px, 3.7:1) + wajah.
- Time: ek page ~5-20 second. Koi key, koi account, koi signup nahi.
- Kab use karo: har UI kaam se pehle aur baad me. Pehle = kya galat hai; baad = theek hua ya nahi.
- Kya NAHI karta: khud design nahi banata; sirf batata hai aur (agent ke andar) playbook deta hai. `npx impeccable install` se skills coding tool me daal sakte hain, par yahan hum sirf `detect` use karte hain.

Pehli baar chalane par jo asli cheezein mili (26 Dec, yehi iska proof hai):
- zamaos.vercel.app: 3 jagah 10.5px functional text (Tools/Live/Broken), placeholder contrast 4.49:1 (4.5 chahiye), ek button text 4.2:1
- zama-tools: 3 placeholder 3.7:1, aur h1 ke baad seedha h3 (h2 chhoot gaya)
- zamacity: 3 JS errors (WebGL context, "crowd is not defined", "shadowTex before initialization")
- bio site: purple gradient, gradient text, 3.6:1 contrast, Inter 86% text

## 2. Craft Anything - kisi bhi software ko samajhna aur apna banana

- Repo: https://github.com/storytold/craft-anything (MIT OR Apache-2.0, 56,115 stars, aakhri push 26 Dec 2026, early alpha)
- Kya karta hai: ek target (website/app/game) par point karo, wo asli tools se usko padhta hai (pages, code, files), ek coding agent se naya project banwata hai, phir original se compare karke batata hai kya match nahi hua, aur refine karta hai.
- Do modes: **Clean room** (default - andar ka code nahi padhta, sirf jo dikhta hai) aur **Deep** (code/files bhi padhta hai).
- Kaise chalayein (owner ke computer par, agent ke sandbox me nahi):
  - Desktop app: `git clone https://github.com/storytold/craft-anything && cd craft-anything && cargo run --release -p craft-anything`
  - CLI: `cargo install --path apps/craft-anything-cli` (command: `craft-anything-cli`)
  - Ya release se zip: https://github.com/storytold/craft-anything/releases
- Zaroori: Rust 1.97+ aur ek coding agent (Claude Code sabse pehle supported; Codex/Copilot bhi). API keys (Anthropic/OpenAI/OpenRouter/xAI) sirf sawal-jawab ke liye.
- Input: target ka address + "kya banana hai" ek line me.
- Output: naya project + check list (kya match nahi hua, kitna % milta hai).
- Time: ek chhote project par minutes se lekar aadhe ghante tak (alpha hai).
- Kab use karo: jab kisi maujooda site/app/game ko samajh kar uske jaisa apna banana ho.
- SAAF BAAT: **Craft Anything abhi kisi agent ne nahi chalaya** - Rust 1.97+ aur Claude Code (ya doosra coding agent) chahiye. Isliye jab tak koi chala kar na bata de, iske baare me "kaam karta hai" ka daava mat karo. Jo likha hai wo repo ke README se hai. Ise owner ke computer par chalana hoga.

## Niyam

1. UI ka koi bhi kaam: pehle `npx --yes impeccable detect <url>` chalao, findings ko fix karo, phir dobara chalao.
2. Kisi software ko samajhna/banana ho: Craft Anything pehla raasta (owner ke computer par), phir hi haath se reverse-engineering.
3. Jo test nahi kiya, "chal raha hai" mat likho. Jo key/signup maange, pehle owner ko batao.

## Reel DgfPM8IoSM8 ke repos (27 Dec 2026 - reel se confirm kiya)

Reel caption (pratham.codes, 3 Dec 2026) me chaar naam hain, GitHub link nahi: "1) T3 code 2) Impeccable 3) Craft Anything 4) Sherlock - All 4 are free and open source".
GitHub par exact naam se sabse zyada star wala repo yahi hai (27 Dec 2026): pingdotgg/t3code (MIT), pbakaus/impeccable (Apache-2.0), storytold/craft-anything (Apache-2.0), sherlock-project/sherlock (MIT).
Kaam ke do: **Impeccable** aur **Craft Anything**. T3 code chhoda (Claude subscription chahiye), Sherlock chhoda (Zama ke kisi kaam me nahi aata).

### Impeccable - kaise chalana hai (yahi kaam karta hai)
```
npx --yes impeccable detect <url>                      # poora page, desktop 1280x800
npx --yes impeccable detect --viewport 390x844 <url>   # PHONE ka pass - yahi sabse zaroori
npx --yes impeccable detect --element ".btn.primary" <url>   # ek element naapo (contrast, target size)
```
- Koi account, key ya login nahi. Output me har finding ka rule, text aur (element mode me) asli contrast number aata hai.
- `critique` aur `audit` CLI commands NAHI hain - wo coding agent ke andar chalne wale skills hain (`npx impeccable install` se lagte hain). Yahan coding-agent harness nahi hai, isliye maine sirf `detect` chalaya.
- Kab use karo: koi bhi UI badalne se pehle aur baad me, aur har site par 390x844 par.

### Craft Anything - abhi kisi agent ne nahi chalaya
- Kya karta hai: kisi website/app/game ko dekh kar samajhta hai aur coding agent se naya version banwata hai. Engine pure Rust.
- Chahiye: Rust build + computer par coding agent (Claude Code pehle). Is sandbox me dono nahi hain.
- Isliye jab tak koi owner ke computer par chala kar na bata de, iske baare me "kaam karta hai" ka daava mat karo.

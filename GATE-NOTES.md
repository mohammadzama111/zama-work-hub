# Zama Core gate - kaise chalta hai

Ye site Zama Core ke login ke peeche band rehti hai. Bina login kuch nahi khulta.

## Kaun khula rehta hai
- `/privacy`, `/privacy.html`, `/terms`, `/terms.html`, `/contact`, `/contact.html` - hamesha khule.
- `/apk/...` aur `/api/...` - matcher se bahar.
- Baaki sab band.

## Login kaise hota hai
1. Owner zama-core par password daalta hai (wahi Work Hub ka password).
2. zama-core ek token banata hai: `expiry.ms` + `.` + HMAC-SHA256(secret, host + "|" + expiry).
3. Wahi token link me `?t=` ke saath is site par aata hai.
4. Ye middleware token check karta hai, `zc_s` cookie set karta hai (30 din), aur saaf URL par 302 karta hai.

## Test (har deploy ke baad teenon)
1. Sahi token -> 302 + Set-Cookie -> us cookie se `/` -> 200.
2. Galat token -> 401.
3. `/privacy` -> 200.

## Yaad rakhne wali galti
`Response.redirect()` ke headers immutable hote hain. Uske upar `Set-Cookie` append karne se 500 aata hai.
Isliye `new Response(null,{status:302,headers:{...}})` use hota hai.

- Gate secret ab env se aata hai (CORE_GATE_SECRET). 26 Dec 2026: purana public secret hataya, naya dono projects (core + hub) me same.

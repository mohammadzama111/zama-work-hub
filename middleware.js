// Zama Core gate: bina login kuch nahi khulta. Sirf Zama Core ke login se aata token chalta hai.
// Ek hi chaabi, sab sites par: yahi value zama-core bhi use karta hai (wahan code default se aati hai).
// Secret env se aata hai: CORE_GATE_SECRET. zama-core aur hub dono me bilkul same value honi chahiye.
// Bridge: naya secret + purana (CORE_GATE_SECRET_OLD) dono maane, taaki rotation ke waqt koi lockout na ho.
const SECRETS=[process.env.CORE_GATE_SECRET,process.env.CORE_GATE_SECRET_OLD].filter(Boolean);
const SITE='zama-work-hub.vercel.app';
const CORE='https://zama-core.vercel.app';
const COOKIE='zc_s';
const MAXAGE=60*60*24*30;

export const config={matcher:'/((?!apk/|api/|icons/).*)'};

async function hmac(msg,secret){
  if(!secret)throw new Error('gate secret missing - CORE_GATE_SECRET env set karo (code me koi default nahi)');
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const s=await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(s))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function cookie(req,name){
  const raw=req.headers.get('cookie')||'';
  for(const p of raw.split(';')){const i=p.indexOf('=');if(i>0&&p.slice(0,i).trim()===name)return decodeURIComponent(p.slice(i+1).trim());}
  return '';
}
async function valid(tok){
  if(!tok)return false;
  const i=tok.indexOf('.');if(i<1)return false;
  const exp=tok.slice(0,i),sig=tok.slice(i+1);
  if(!/^\d+$/.test(exp)||Number(exp)<Date.now())return false;
  if(!SECRETS.length)throw new Error('gate secret missing - CORE_GATE_SECRET env set karo');
  for(const s of SECRETS){ if((await hmac(SITE+'|'+exp,s))===sig) return true; }
  return false;
}

export default async function middleware(req){
  let path0=new URL(req.url).pathname;
  if(path0.endsWith('/'))path0=path0.slice(0,-1);
  if(path0==='/privacy'||path0==='/privacy.html'||path0==='/terms'||path0==='/terms.html'||path0==='/contact'||path0==='/contact.html'||path0==='/ui-patterns'||path0==='/ui-patterns.html')return;
  const url=new URL(req.url);
  const t=url.searchParams.get('t');
  if(t){
    if(await valid(t)){
      url.searchParams.delete('t');
      // Response.redirect() ke headers immutable hote hain - Set-Cookie append karne par 500 aata tha.
      return new Response(null,{status:302,headers:{
        'location':url.toString(),
        'set-cookie':COOKIE+'='+encodeURIComponent(t)+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+MAXAGE,
        'cache-control':'no-store'
      }});
    }
  }
  if(await valid(cookie(req,COOKIE)))return;
  const accept=req.headers.get('accept')||'';
  if(accept.includes('text/html')){
    return Response.redirect(CORE+'/login?next='+encodeURIComponent(url.origin+url.pathname),302);
  }
  return new Response('Login chahiye: '+CORE+'/login',{status:401,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}});
}

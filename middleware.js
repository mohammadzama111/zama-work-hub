// Zama Core gate: bina login kuch nahi khulta. Sirf Zama Core ke login se aata token chalta hai.
// The gate's HMAC key comes from the environment (CORE_GATE_SECRET), never from the repo: a
// committed secret is a secret that cannot be rotated without rewriting history.
const SECRET=(process.env.CORE_GATE_SECRET||'').trim();
const SITE='zama-work-hub.vercel.app';
const CORE='https://zama-core.vercel.app';
const COOKIE='zc_s';
const MAXAGE=60*60*24*30;

export const config={matcher:'/((?!apk/|api/|icons/|favicon\\.ico|robots\\.txt).*)'};

async function hmac(msg){
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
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
  return (await hmac(SITE+'|'+exp))===sig;
}

// Pages that must open without a login: privacy, terms and contact are public by design (app
// stores and audits read them signed out), and a gate on them makes the promise on the page false.
const PUBLIC=new Set(['/privacy','/privacy.html','/terms','/terms.html','/contact','/contact.html']);

export default async function middleware(req){
  const url=new URL(req.url);
  if(PUBLIC.has(url.pathname))return;
  if(!SECRET){return new Response('Gate misconfigured: CORE_GATE_SECRET is not set',{status:503,headers:{'cache-control':'no-store'}});}
  const t=url.searchParams.get('t');
  if(t){
    if(await valid(t)){
      url.searchParams.delete('t');
      const res=Response.redirect(url.toString(),302);
      res.headers.append('Set-Cookie',COOKIE+'='+encodeURIComponent(t)+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+MAXAGE);
      return res;
    }
  }
  if(await valid(cookie(req,COOKIE)))return;
  const accept=req.headers.get('accept')||'';
  if(accept.includes('text/html')){
    return Response.redirect(CORE+'/login?next='+encodeURIComponent(url.origin+url.pathname),302);
  }
  return new Response('Login chahiye: '+CORE+'/login',{status:401,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}});
}

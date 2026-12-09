// Process-wide admission guard for the loopback invitation server.
// Complement, not replacement, for per-IP limiting at the trusted TLS proxy.
// No request identities or credentials are stored; no queued retries.
import {performance} from 'node:perf_hooks';
export function createInviteAdmission(handler,{maxActive=16,burst=12,perMinute=60,clock=()=>performance.now()}={}){
 if(typeof handler!=='function'||typeof clock!=='function'||![maxActive,burst,perMinute].every(n=>Number.isSafeInteger(n)&&n>0&&n<=10000))throw Error('Invalid admission configuration');
 let active=0,tokens=burst,last=clock();
 if(!Number.isFinite(last))throw Error('Invalid admission clock');
 const reject=(res,status,code)=>{
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Retry-After':status===429?'1':'5','Connection':'close'});
  res.end(JSON.stringify({ok:false,code}));
 };
 return async function admit(req,res){
  const now=clock();
  if(!Number.isFinite(now)||now<last){reject(res,503,'service_busy');return;}
  tokens=Math.min(burst,tokens+(now-last)*perMinute/60000);
  last=now;
  if(active>=maxActive){reject(res,503,'service_busy');return;}
  if(tokens<1){reject(res,429,'rate_limited');return;}
  tokens-=1;active++;
  try{await handler(req,res);}finally{active--;}
 };
}

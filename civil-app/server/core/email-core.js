// Server-only portable mail transport adapted from Pure Function email-core.ts.
// No default sender, no global fetch fallback, no credential or browser import.
export const isValidEmail=value=>typeof value==='string'&&value.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
const fail=(code,status,deliveryUnknown=false)=>Object.freeze({ok:false,code,status,deliveryUnknown});
const configuredSender=value=>{
  if(typeof value!=='string'||/[\r\n]/.test(value))return false;
  const from=value.trim(),match=/^[^<>]+ <([^<>]+)>$/.exec(from);
  return isValidEmail(match?match[1]:from);
};
export async function sendEmailWith(config={},mail={}){
  const {apiKey,from,fetchImpl,enabled,timeoutMs=15000}=config;
  if(enabled!==true||typeof apiKey!=='string'||!apiKey.trim()||
    !configuredSender(from)||typeof fetchImpl!=='function')return fail('mail_not_configured',503);
  const to=typeof mail.to==='string'?mail.to.trim().toLowerCase():'';
  const {subject,html,idempotencyKey}=mail;
  if(!isValidEmail(to)||typeof subject!=='string'||!subject.trim()||subject.length>200||
    /[\r\n]/.test(subject)||typeof html!=='string'||!html||
    typeof idempotencyKey!=='string'||!/^[A-Za-z0-9._:-]{1,256}$/.test(idempotencyKey)||
    !Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)return fail('invalid_request',400);
  const headers={Authorization:'Bearer '+apiKey.trim(),'Content-Type':'application/json','Idempotency-Key':idempotencyKey};
  let res;
  try{
    res=await fetchImpl('https://api.resend.com/emails',{
      method:'POST',headers,body:JSON.stringify({from:from.trim(),to:[to],subject,html}),
      signal:AbortSignal.timeout(timeoutMs),redirect:'error'
    });
  }catch{return fail('delivery_unknown',502,true);}
  if(!res||typeof res.status!=='number')return fail('delivery_unknown',502,true);
  // A 2xx is provider acceptance only, not inbox delivery.
  if(res.ok&&res.status>=200&&res.status<300)return Object.freeze({ok:true,status:'accepted',delivered:false});
  if(res.status>=500||res.status===408||res.status===409)return fail('delivery_unknown',502,true);
  if(res.status===429)return fail('rate_limited',429);
  // Fixed codes; never return provider response content containing PII/tokens.
  if(res.status===403)return fail('sender_restricted',403);
  if(res.status===401)return fail('provider_auth',502);
  return fail('provider_rejected',502);
}

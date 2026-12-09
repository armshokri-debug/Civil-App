'use strict';
// Alert delivery adapter for failed operational checks. The webhook URL
// arrives only through the operator's environment; the payload carries check
// names, statuses and a timestamp — never credentials, object paths, row
// data or private URLs. Delivery failure is reported, never retried here.
function createAlertAdapter({webhookUrl,fetch:fetchImpl=fetch,timeoutMs=5000}={}){
  if(typeof webhookUrl!=='string'||!webhookUrl)throw Error('Alert webhook URL required');
  let parsed;
  try{parsed=new URL(webhookUrl);}
  catch{throw Error('Invalid alert webhook URL');}
  if(parsed.protocol!=='https:')throw Error('Alert webhook must use HTTPS');
  if(parsed.username||parsed.password||parsed.search||parsed.hash)throw Error('Alert webhook URL must not carry credentials or query');
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000)throw Error('Invalid alert timeout');
  return async function sendAlert({severity='critical',checks,at=new Date().toISOString()}={}){
    if(!Array.isArray(checks))throw Error('Invalid alert checks');
    const failing=checks
      .filter(check=>check&&check.status==='fail')
      .map(check=>({check:String(check.check).replace(/[^a-z0-9_-]/gi,'').slice(0,40),status:'fail'}));
    if(!failing.length)return {delivered:false,reason:'no failing checks'};
    try{
      const response=await fetchImpl(parsed.origin+parsed.pathname,{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({service:'civil-operations',severity,at,failing}),
        signal:AbortSignal.timeout(timeoutMs),
      });
      if(!response.ok)return {delivered:false,reason:'webhook status '+response.status};
      return {delivered:true,failing:failing.length};
    }catch(error){
      return {delivered:false,reason:'webhook unreachable'};
    }
  };
}

module.exports={createAlertAdapter};

// Disposable Mailpit only. Never follow arbitrary links or log mail/OTP content.
import assert from 'node:assert/strict';
export function createLocalMailReader(status,{fetchImpl=fetch,checkAuthState=async()=>{},timeoutMs=20000}={}){
 const raw=status.MAILPIT_URL||status.mailpit_url||status.INBUCKET_URL||status.inbucket_url||status.LOCAL_SMTP_URL||status.local_smtp_url;
 if(!raw)throw Error('Local mail catcher URL missing');
 const u=new URL(raw);
 assert.ok(['127.0.0.1','localhost'].includes(u.hostname)&&u.protocol==='http:'&&u.port&&!u.username&&!u.password&&!u.search&&!u.hash);
 const app='http://127.0.0.1:4175/';
 const subjects={verify:'CIVIL email confirmation',reset:'CIVIL password recovery'};
 return async function readLink(email,kind){
  assert.match(email,/^civil-mail-[a-f0-9-]{36}@example\.test$/);
  assert.ok(Object.hasOwn(subjects,kind));
  await checkAuthState(email,kind);
  const deadline=Date.now()+timeoutMs;
  let totalSeen=0,recipientSeen=0;
  while(Date.now()<deadline){
   const response=await fetchImpl(u.origin+'/api/v1/messages?limit=100',{redirect:'error',signal:AbortSignal.timeout(5000)});
   assert.equal(response.status,200);
   const data=await response.json();
   assert.ok(Array.isArray(data.messages));
   totalSeen=data.messages.length;
   const recipients=data.messages.filter(m=>Array.isArray(m.To)&&m.To.some(a=>typeof a.Address==='string'&&a.Address.toLowerCase()===email));
   recipientSeen=recipients.length;
   const rows=recipients.filter(m=>m.Subject===subjects[kind]);
   // A received message with an unexpected subject must be diagnosed rather
   // than silently treated as missing. Recovery may also see confirmation.
   if(recipients.some(m=>m.Subject!==subjects.verify&&m.Subject!==subjects.reset))throw Object.assign(Error('Unexpected local mail template subject'),{code:'mail_subject_mismatch'});
   if(rows.length){
    assert.equal(rows.length,1);
    const id=rows[0].ID;assert.match(id,/^[A-Za-z0-9_-]+$/);
    const detail=await fetchImpl(u.origin+'/api/v1/message/'+id,{redirect:'error',signal:AbortSignal.timeout(5000)});
    assert.equal(detail.status,200);
    const msg=await detail.json();
    assert.equal(msg.Subject,subjects[kind]);
    assert.ok(msg.To.some(a=>a.Address===email));
    const matches=[...String(msg.HTML).matchAll(/href="([^"]+)"/g)].map(m=>m[1]);
    const links=matches.filter(x=>x.startsWith(app+'?'+kind+'='));
    assert.equal(links.length,1);
    const link=new URL(links[0]);
    assert.equal(link.origin+link.pathname,app);
    assert.equal([...link.searchParams.keys()].join(','),kind);
    assert.match(link.searchParams.get(kind),/^[A-Za-z0-9_-]{16,2048}$/);
    return link.href;
   }
   await new Promise(resolve=>setTimeout(resolve,250));
  }
  console.error('CIVIL mail capture diagnostic: kind='+kind+' total='+totalSeen+' recipient='+recipientSeen);
  throw Object.assign(Error('Expected isolated mail not received'),{code:'mail_not_captured'});
 };
}

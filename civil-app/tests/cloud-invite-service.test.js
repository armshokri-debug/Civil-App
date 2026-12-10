import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createInviteService,createInviteHttpHandler} from '../server/core/invite-service.js';
import {requestInviteDelivery} from '../src/lib/cloud/invite-client.js';
const id='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',token='00000000-0000-4000-8000-000000000003',op='00000000-0000-4000-8000-000000000004';
const jwt='synthetic.jwt.value';
function setup({enabled=true,response={ok:true,status:200},recordError=false}={}){
 const calls=[],mail=[];
 let claimed=false;
 const authClient={auth:{getUser:async value=>({data:{user:value===jwt?{id:actor,email_confirmed_at:'2026-01-01'}:null}})}};
 const deliveryClient={rpc:async(name,p)=>{
  calls.push([name,p]);
  if(name==='civil_invite_claim_once'){
   if(claimed)return {error:{code:'55000'}};
   claimed=true;return {data:[{id,actorId:actor,state:'pending',email:'synthetic@example.test',token,name:'Fixture',operationId:op}]};
  }
  return recordError?{error:{code:'55000'}}:{data:null};
 }};
 const service=createInviteService({authClient,deliveryClient,appUrl:'https://civil.example.test/',mailConfig:{enabled,apiKey:'fixture',from:'civil@example.test',fetchImpl:async(url,options)=>{mail.push({url,options});return response;}}});
 return {service,calls,mail};
}
test('invite service authenticates actor, claims once, and returns only provider acceptance',async()=>{
 const x=setup();
 assert.equal((await x.service('wrong',id)).status,401);assert.equal(x.calls.length,0);
 const r=await x.service(jwt,id);
 assert.deepEqual(r,{status:202,body:{ok:true,status:'accepted',delivered:false}});
 assert.deepEqual(x.calls[0],['civil_invite_claim_once',{p_actor:actor,p_intent:id}]);
 assert.equal(x.calls[1][1].p_outcome,'accepted');
 assert.equal(x.mail.length,1);
 assert.equal((await x.service(jwt,id)).status,409);assert.equal(x.mail.length,1);
 assert.ok(!JSON.stringify(r).includes(token));
});
test('disabled service never claims; ambiguous provider or record failure is never resent',async()=>{
 const disabled=setup({enabled:false});
 assert.equal((await disabled.service(jwt,id)).status,503);assert.equal(disabled.calls.length,0);
 for(const options of [{response:{ok:false,status:500}},{recordError:true}]){
  const x=setup(options);assert.equal((await x.service(jwt,id)).body.code,'delivery_unknown');
  assert.equal((await x.service(jwt,id)).status,409);assert.equal(x.mail.length,1);
 }
});
test('HTTP boundary refuses origin and actor injection and returns no-store safe JSON',async()=>{
 const x=setup(),handler=createInviteHttpHandler({service:x.service,origin:'https://civil.example.test'});
 const server=createServer((req,res)=>handler(req,res));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const url='http://127.0.0.1:'+server.address().port+'/api/civil/invitations/send';
  const send=(origin,body)=>fetch(url,{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+jwt,'Content-Type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await send('https://other.example.test',{intentId:id})).status,403);
  assert.equal((await send('https://civil.example.test',{intentId:id,actorId:actor})).status,400);
  assert.equal(x.calls.length,0);
  const r=await send('https://civil.example.test',{intentId:id});
  assert.equal(r.status,202);assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal((await r.json()).delivered,false);assert.equal(x.mail.length,1);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
test('browser adapter sends only intent and rejects an identity change',async()=>{
 const client={auth:{getUser:async()=>({data:{user:{id:actor}}}),getSession:async()=>({data:{session:{user:{id:actor},access_token:jwt}}})}};
 let calls=0;
 const send=async(path,opts)=>{calls++;assert.equal(path,'/api/civil/invitations/send');assert.deepEqual(JSON.parse(opts.body),{intentId:id});return {status:202,json:async()=>({ok:true,status:'accepted',delivered:false})};};
 await assert.rejects(requestInviteDelivery(client,id,id,send),{code:'access_denied'});assert.equal(calls,0);
 assert.equal(await requestInviteDelivery(client,actor,id,send),true);assert.equal(calls,1);
});

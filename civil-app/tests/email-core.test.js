import test from 'node:test';
import assert from 'node:assert/strict';
import {sendEmailWith} from '../server/core/email-core.js';
import {authEmail,buildAuthLink} from '../server/core/auth-email.js';
import {deliverInvitation} from '../server/core/invite-delivery.js';
const mail={to:' PERSON@example.invalid ',subject:'CIVIL',html:'<p>test</p>',idempotencyKey:'civil.test.1'};
const config={enabled:true,apiKey:'synthetic-only',from:'CIVIL <mail@example.invalid>'};
test('transport disabled by default; no default sender or network fallback',async()=>{
  let called=0;const fetchImpl=async()=>{called++;return new Response('{}');};
  for(const settings of [{...config,enabled:false},{...config,from:''},{...config,apiKey:''}]){
    assert.equal((await sendEmailWith({...settings,fetchImpl},mail)).code,'mail_not_configured');
  }
  assert.equal((await sendEmailWith(config,mail)).code,'mail_not_configured');
  assert.equal(called,0);
});
test('transport preserves idempotency and separates acceptance from delivery',async()=>{
  let request;
  const fetchImpl=async(url,options)=>{request={url,options};return new Response('{}',{status:200});};
  const result=await sendEmailWith({...config,fetchImpl},mail);
  assert.deepEqual(result,{ok:true,status:'accepted',delivered:false});
  assert.equal(request.url,'https://api.resend.com/emails');
  assert.equal(request.options.headers['Idempotency-Key'],'civil.test.1');
  assert.equal(request.options.redirect,'error');
  assert.deepEqual(JSON.parse(request.options.body).to,['person@example.invalid']);
  assert.equal(JSON.parse(request.options.body).from,config.from);
  assert.equal((await sendEmailWith({...config,fetchImpl},{...mail,idempotencyKey:''})).code,'invalid_request');
});
test('provider ambiguity is fail-safe and details never leak',async()=>{
  for(const status of [408,409,500,503,429,403,401,400]){
    const result=await sendEmailWith({...config,fetchImpl:async()=>new Response('private@example.invalid secret-token',{status})},mail);
    assert.equal(result.ok,false);assert.equal(result.deliveryUnknown,[408,409,500,503].includes(status));
    assert.ok(!JSON.stringify(result).includes('secret-token'));
  }
  const r=await sendEmailWith({...config,fetchImpl:async()=>{throw Error('secret-token');}},mail);
  assert.equal(r.code,'delivery_unknown');assert.ok(r.deliveryUnknown);
});
test('Persian auth templates escape text and use only a configured HTTPS origin',()=>{
  const base='https://civil.example.invalid/app/';
  for(const kind of ['invite','verify','reset']){
    const url=new URL(buildAuthLink(base,kind,'synthetic&token'));
    assert.equal(url.origin,'https://civil.example.invalid');assert.equal(url.searchParams.get(kind),'synthetic&token');
    const email=authEmail({appUrl:base,kind,token:'synthetic&token',name:'<script>alert(1)</script>'});
    assert.ok(email.html.includes('dir="rtl"'));assert.ok(email.html.includes('&lt;script&gt;'));
    assert.ok(!email.html.includes('<script>'));assert.ok(!email.html.includes('Pure Function'));
  }
  for(const url of ['http://civil.example.invalid','javascript:alert(1)','https://user:pass@civil.example.invalid','https://civil.example.invalid/?next=evil']){
    assert.throws(()=>buildAuthLink(url,'invite','token'));
  }
});
function deps(overrides={}){
  const calls=[];
  return {calls,appUrl:'https://civil.example.invalid/',resolveAuthorizedIntent:async(actor,id)=>({id,actorId:actor,state:'pending',email:'person@example.invalid',token:'synthetic',name:'آزمایشی'}),
    reserveAttempt:async()=>{calls.push('reserve');return {ok:true,operationId:'op-1'};},
    sendMail:async m=>{calls.push(m.idempotencyKey);return {ok:true,status:'accepted',delivered:false};},
    recordOutcome:async(id,state)=>calls.push([id,state]),...overrides};
}
test('unauthorized and unreserved invitations never invoke transport',async()=>{
  const a=deps({resolveAuthorizedIntent:async()=>null});
  assert.equal((await deliverInvitation(a,'actor','invite')).ok,false);assert.deepEqual(a.calls,[]);
  const b=deps({reserveAttempt:async()=>({ok:false})});
  assert.equal((await deliverInvitation(b,'actor','invite')).ok,false);assert.deepEqual(b.calls,[]);
});
test('invitation records accepted or ambiguous outcome without exposing tokens',async()=>{
  const a=deps();
  assert.deepEqual(await deliverInvitation(a,'actor','invite'),{ok:true,status:'accepted',delivered:false});
  assert.deepEqual(a.calls,['reserve','civil.invite.op-1',['op-1','accepted']]);
  const b=deps({sendMail:async()=>{throw Error('private token');}});
  assert.deepEqual(await deliverInvitation(b,'actor','invite'),{ok:false,code:'delivery_unknown'});
  assert.deepEqual(b.calls,['reserve',['op-1','unknown']]);
  const c=deps({recordOutcome:async()=>{throw Error('unavailable');}});
  assert.equal((await deliverInvitation(c,'actor','invite')).code,'delivery_unknown');
});

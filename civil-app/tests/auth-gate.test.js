import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthMarkers,recoveryKey,inviteKey} from '../src/lib/auth/markers.js';
import {createSessionGate} from '../src/lib/auth/session-gate.js';
import {createSupabaseAccessGate} from '../src/lib/auth/supabase-access.js';
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
const access=(id='one',role='client',extra={})=>({id,role,enabled:true,passwordReady:true,displayName:'آزمایشی',...extra});
const gate=(override={})=>createSessionGate({verifyIdentity:async()=>({id:'one'}),loadAccess:async()=>access(),markers:createAuthMarkers(memory(),memory()),...override});
test('recovery markers persist across simulated reloads; invites remain tab-local',()=>{
  const local=memory(),tab=memory(),a=createAuthMarkers(local,tab);
  a.mark('recovery');a.mark('invite');
  assert.equal(local.getItem(recoveryKey),'1');assert.equal(tab.getItem(inviteKey),'1');
  assert.equal(local.getItem(inviteKey),null);
  const b=createAuthMarkers(local,memory());
  assert.equal(b.pending('recovery'),true);assert.equal(b.pending('invite'),false);
  assert.equal(a.clear('recovery'),true);assert.equal(b.pending('recovery'),false);
});
test('storage failure keeps in-memory blockers and never throws during recovery',()=>{
  const denied={getItem(){throw Error()},setItem(){throw Error()},removeItem(){throw Error()}};
  const m=createAuthMarkers(denied,denied);
  m.mark('recovery');assert.equal(m.pending('recovery'),true);
  assert.equal(m.clear('recovery'),false);assert.equal(m.pending('recovery'),true);
});
test('only verified identity and enabled, activated server profile open the workspace',async()=>{
  for(const role of ['client','expert','admin']){
    const g=gate({loadAccess:async()=>access('one',role)});
    assert.equal((await g.refresh(role)).status,'ready');assert.equal(g.state.profile.role,role);
  }
  for(const a of [null,access('other'),access('one','coach'),access('one','admin',{enabled:false}),access('one','client',{passwordReady:undefined})]){
    const g=gate({loadAccess:async()=>a});
    assert.equal((await g.refresh()).status,'no-access');assert.equal(g.state.profile,null);
  }
  assert.equal((await gate().refresh('admin')).status,'no-access');
  assert.equal((await gate({verifyIdentity:async()=>null}).refresh()).status,'signed-out');
});
test('cached metadata and forged selected roles are never authority',async()=>{
  const client={auth:{getUser:async()=>({data:{user:{id:'one',user_metadata:{role:'admin'}}},error:null})}};
  const g=createSupabaseAccessGate({client,loadAccess:async()=>access(),markers:createAuthMarkers(memory(),memory())});
  assert.equal((await g.refresh('admin')).status,'no-access');
  assert.equal((await g.refresh('client')).profile.role,'client');
});
test('recovery and invitation block even an otherwise valid identity',async()=>{
  const g=gate();
  assert.equal((await g.refresh()).status,'ready');
  g.beginFlow('recovery');assert.equal(g.state.profile,null);
  assert.equal((await g.refresh()).status,'reset');
  g.signedOut();assert.equal(g.state.status,'signed-out');
  g.beginFlow('invite');assert.equal((await g.refresh()).status,'invite');
  const pending=gate({loadAccess:async()=>access('one','expert',{passwordReady:false})});
  assert.equal((await pending.refresh()).status,'invite');assert.equal(pending.state.profile,null);
});
test('late server access response cannot resurrect a signed-out or superseded identity',async()=>{
  let resolve;
  const g=gate({loadAccess:()=>new Promise(r=>{resolve=r;})});
  const old=g.refresh();
  await Promise.resolve();
  g.signedOut();resolve(access());
  await old;assert.equal(g.state.status,'signed-out');assert.equal(g.state.profile,null);
  let unblock;
  const h=gate({loadAccess:()=>new Promise(r=>{unblock=r;})});
  const work=h.refresh();await Promise.resolve();h.beginFlow('recovery');unblock(access());
  await work;assert.equal(h.state.status,'reset');assert.equal(h.state.profile,null);
});
test('verification or server errors fail closed without leaking provider details',async()=>{
  const client={auth:{getUser:async()=>({error:{message:'private synthetic error'}})}};
  let queried=false;
  const g=createSupabaseAccessGate({client,loadAccess:async()=>{queried=true;return access();},markers:createAuthMarkers(memory(),memory())});
  assert.deepEqual(await g.refresh(),{status:'no-access',profile:null});assert.equal(queried,false);
  const h=gate({loadAccess:async()=>{throw Error('private synthetic error');}});
  assert.deepEqual(await h.refresh(),{status:'no-access',profile:null});
});

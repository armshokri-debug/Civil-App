import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionGate} from '../src/lib/auth/session-gate.js';
import {createAuthMarkers} from '../src/lib/auth/markers.js';
import {createCloudWorkspace} from '../src/lib/cloud/workspace.js';
import {createCivilCloudRuntime} from '../src/lib/cloud/runtime.js';
const one='00000000-0000-4000-8000-000000000001',two='00000000-0000-4000-8000-000000000002',cid='00000000-0000-4000-8000-000000000003';
const profile=id=>({id,role:'client',enabled:true,passwordReady:true,displayName:'test'});
function setup(){
 let identity=one,writes=0;
 const gate=createSessionGate({verifyIdentity:async()=>({id:identity}),loadAccess:async id=>profile(id),markers:createAuthMarkers(null,null)});
 const repository={listCases:async()=>[{id:cid,revision:0}],createCase:async()=>{writes++;return cid;},perform:async()=>{writes++;return 1;}};
 return {gate,repository,switchUser:()=>identity=two,get writes(){return writes;}};
}
test('identity change while loading never publishes another account workspace',async()=>{
 const x=setup();
 x.repository.listCases=async()=>{x.switchUser();return [{id:cid,revision:0}];};
 const w=createCloudWorkspace(x);
 await w.start('client');assert.equal(w.state.status,'no-access');assert.deepEqual(w.state.cases,[]);
});
test('write verifies identity again and refuses a changed account before RPC',async()=>{
 const x=setup(),w=createCloudWorkspace(x);
 await w.start('client');x.switchUser();
 await assert.rejects(w.act(cid,'cancel'),{code:'access_denied'});
 assert.equal(x.writes,0);assert.deepEqual(w.state.cases,[]);
 await w.refresh();assert.equal(w.state.status,'no-access');
});
test('a session refresh preserves selected role and bound identity after reconciliation',async()=>{
 const x=setup(),w=createCloudWorkspace(x);
 await w.start('client');x.switchUser();await w.refresh();
 assert.equal(w.state.status,'no-access');assert.deepEqual(w.state.cases,[]);
});
function sdk(){
 let callback,unsubscribed=false,failSignOut=false;
 const client={auth:{
   getUser:async()=>({data:{user:{id:one}},error:null}),
   onAuthStateChange(fn){callback=fn;return {data:{subscription:{unsubscribe(){unsubscribed=true;}}}};},
   async signOut(){if(failSignOut)return {error:{message:'private'}};callback('SIGNED_OUT',null);return {error:null};}
 },from(table){
   const q={select(){return q;},eq(){return q;},order(){return q;},gt(){return q;},limit(){return Promise.resolve({data:[],error:null});},
    maybeSingle(){return Promise.resolve({data:{id:one,role:'client',display_name:'test',enabled:true,password_ready:true},error:null});}};
   return q;
 },rpc(){throw Error('not expected');}};
 return {client,event:(name)=>callback(name,{user:{id:two}}),fail:()=>failSignOut=true,get unsubscribed(){return unsubscribed;}};
}
test('auth event hides data without trusting event session role or identity',async()=>{
 const s=sdk(),r=createCivilCloudRuntime({client:s.client,markers:createAuthMarkers(null,null)});
 await r.start('client');assert.equal(r.state.status,'ready');
 s.event('SIGNED_IN');assert.equal(r.state.status,'signed-out');
 s.event('PASSWORD_RECOVERY');assert.equal(r.authState.status,'reset');
 await r.start('client');assert.equal(r.state.status,'reset');
 r.dispose();assert.equal(s.unsubscribed,true);assert.throws(()=>r.start('client'),{code:'session_changed'});
});
test('failed signout hides workspace and never clears recovery markers',async()=>{
 const s=sdk(),r=createCivilCloudRuntime({client:s.client,markers:createAuthMarkers(null,null)});
 await r.start('client');r.beginFlow('recovery');s.fail();
 await assert.rejects(r.signOut(),{code:'signout_unconfirmed'});
 await r.start('client');assert.equal(r.state.status,'reset');
 r.dispose();
});

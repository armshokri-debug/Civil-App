import test from 'node:test';
import assert from 'node:assert/strict';
import {createCivilRepository,CivilDataError} from '../src/lib/cloud/repository.js';
import {createCloudWorkspace} from '../src/lib/cloud/workspace.js';
import {createSessionGate} from '../src/lib/auth/session-gate.js';
import {createAuthMarkers} from '../src/lib/auth/markers.js';
const uid='00000000-0000-4000-8000-000000000001',cid='00000000-0000-4000-8000-000000000002',expert='00000000-0000-4000-8000-000000000003';
const profile={id:uid,role:'client',displayName:'test',enabled:true,passwordReady:true};
const raw={id:cid,client_id:uid,expert_id:null,kind:'project',category:'electric',title:'test',description:'description',address:'Qeshm',requested_date:null,budget:'100',quote:null,status:'requested',revision:0,rating:null,review_text:null,created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z'};
function sdk({rows=[raw],rpcResult={data:1,error:null}}={}){
 const calls=[];
 return {calls,from(table){
   let last=null;
   const q={select(){return q;},eq(){return q;},gt(_key,value){last=value;return q;},order(){return q;},limit(){return Promise.resolve({data:last===null?rows:[],error:null});},maybeSingle(){return Promise.resolve({data:{id:uid,role:'client',display_name:'test',enabled:true,password_ready:true},error:null});}};
   calls.push(table);return q;
 },rpc(name,p){calls.push([name,p]);return Promise.resolve(rpcResult);}};
}
test('repository uses server profile, scoped reads, canonical mapping and revision RPC',async()=>{
 const client=sdk(),r=createCivilRepository(client);
 assert.deepEqual(await r.loadAccess(uid),profile);
 const [c]=await r.listCases();assert.equal(c.projectName,'test');assert.equal(c.budget,100);assert.equal(c.expert,'');
 assert.equal(await r.perform(cid,0,'assign',{expert}),1);
 assert.deepEqual(client.calls.at(-1),['civil_case_action',{p_case:cid,p_revision:0,p_action:'assign',p_expert:expert,p_amount:null,p_note:'',p_rating:null}]);
});
test('case creation derives identity on server, never sends client-selected owner',async()=>{
 const client=sdk({rpcResult:{data:cid,error:null}}),r=createCivilRepository(client);
 assert.equal(await r.createCase({kind:'project',category:'electric',title:'test',description:'description',address:'Qeshm',clientId:expert}),cid);
 assert.ok(!Object.hasOwn(client.calls.at(-1)[1],'clientId'));
});
test('schema mismatch and malformed identifiers fail closed',async()=>{
 const r=createCivilRepository(sdk({rows:[{...raw,status:'bad'}]}));
 await assert.rejects(r.listCases(),{code:'contract_invalid'});
 await assert.rejects(r.perform('bad',0,'approve'),{code:'contract_invalid'});
});
test('stale and ambiguous write results are classified; no automatic retry',async()=>{
 const client=sdk({rpcResult:{data:null,error:{code:'40001',message:'private'}}}),r=createCivilRepository(client);
 await assert.rejects(r.perform(cid,0,'cancel'),{code:'stale_revision'});assert.equal(client.calls.length,1);
 const bad=sdk({rpcResult:{data:99,error:null}});
 await assert.rejects(createCivilRepository(bad).perform(cid,0,'cancel'),{code:'write_unknown'});
});
const gate=()=>createSessionGate({verifyIdentity:async()=>({id:uid}),loadAccess:async()=>profile,markers:createAuthMarkers(null,null)});
const repo=overrides=>({listCases:async()=>[{id:cid,revision:0}],createCase:async()=>cid,perform:async()=>1,...overrides});
test('session stop discards late reads, never exposes stale account data',async()=>{
 let release;
 const w=createCloudWorkspace({gate:gate(),repository:repo({listCases:()=>new Promise(r=>{release=r;})})});
 const started=w.start('client');
 while(!release)await Promise.resolve();
 w.stop();release([{id:cid,revision:0}]);await started;
 assert.equal(w.state.status,'signed-out');assert.deepEqual(w.state.cases,[]);
});
test('workspace serializes writes and reconciles stale revisions without retry',async()=>{
 let release,count=0;
 const w=createCloudWorkspace({gate:gate(),repository:repo({perform:()=>{count++;return new Promise((_r,reject)=>{release=reject;});}})});
 await w.start('client');
 const pending=w.act(cid,'cancel');
 while(!release)await Promise.resolve();
 await assert.rejects(w.create({}),{code:'mutation_busy'});
 release(new CivilDataError('stale_revision'));
 await assert.rejects(pending,{code:'stale_revision'});assert.equal(count,1);
 assert.equal(w.state.status,'reconcile');assert.deepEqual(w.state.cases,[]);
 await w.refresh();assert.equal(w.state.status,'ready');
});
test('confirmed mutation receipt survives failed post-write read without false local success',async()=>{
 let reads=0;
 const w=createCloudWorkspace({gate:gate(),repository:repo({listCases:async()=>{if(++reads>1)throw new CivilDataError('read_failed');return [{id:cid,revision:0}];}})});
 await w.start('client');const result=await w.act(cid,'cancel');
 assert.equal(result.receipt,1);assert.equal(result.state.status,'no-access');assert.deepEqual(result.state.cases,[]);
});
test('late mutation response cannot publish into a new session',async()=>{
 let release;
 const w=createCloudWorkspace({gate:gate(),repository:repo({perform:()=>new Promise(r=>{release=r;})})});
 await w.start('client');const pending=w.act(cid,'cancel');while(!release)await Promise.resolve();w.stop();await w.start('client');
 release(1);await assert.rejects(pending,{code:'session_changed'});assert.equal(w.state.status,'ready');
});

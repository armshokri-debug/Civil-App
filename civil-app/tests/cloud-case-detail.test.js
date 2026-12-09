import test from 'node:test';
import assert from 'node:assert/strict';
import {caseActions,canPresentCase} from '../src/lib/case-permissions.js';
import {allowed} from '../src/lib/roles.js';
import {createSessionGate} from '../src/lib/auth/session-gate.js';
import {createAuthMarkers} from '../src/lib/auth/markers.js';
import {createCloudWorkspace} from '../src/lib/cloud/workspace.js';
const client='00000000-0000-4000-8000-000000000001',expert='00000000-0000-4000-8000-000000000002',member='00000000-0000-4000-8000-000000000003',cid='00000000-0000-4000-8000-000000000004';
const row={id:cid,clientId:client,expert,status:'working',revision:2,review:null};
const events=[0,1,2].map(revision=>({caseId:cid,revision,action:'fixture'}));
function setup(role='expert',id=expert){
 let identity=id;
 const gate=createSessionGate({verifyIdentity:async()=>({id:identity}),loadAccess:async id=>({id,role,enabled:true,passwordReady:true,displayName:'test'}),markers:createAuthMarkers(null,null)});
 const repository={listCases:async()=>[row],getCase:async()=>row,listEvents:async()=>events,listMembers:async()=>[member]};
 return {gate,repository,switchUser:()=>identity=client};
}
test('shared case presentation preserves demo role boundaries and supports verified UUID accounts',()=>{
 assert.deepEqual(caseActions({role:'expert',id:expert},row),['report','submit','message']);
 assert.deepEqual(caseActions({role:'expert',id:member},{...row,team:[member]}),['message']);
 assert.deepEqual(caseActions({role:'client',id:member},row),[]);
 assert.equal(canPresentCase({role:'admin',id:member},row),true);
 assert.deepEqual(allowed({role:'expert',id:'ali'},{...row,expert:'ali'}),['report','submit','message']);
 assert.deepEqual(allowed({role:'expert',id:expert},row),[]);
});
test('case detail reads consistent audit history and member-specific actions',async()=>{
 const x=setup('expert',member),w=createCloudWorkspace(x);
 await w.start('expert');const d=await w.detail(cid);
 assert.deepEqual(d.actions,['message']);assert.deepEqual(d.case.team,[member]);assert.equal(d.case.events.length,3);
 assert.throws(()=>d.case.team.push('foreign'),TypeError);
});
test('detail refuses absent case, audit gaps and concurrent revision changes',async()=>{
 const x=setup(),w=createCloudWorkspace(x);await w.start('expert');
 await assert.rejects(w.detail('foreign'),{code:'access_denied'});
 x.repository.listEvents=async()=>events.slice(0,2);
 await assert.rejects(w.detail(cid),{code:'stale_revision'});assert.equal(w.state.status,'reconcile');
 await w.refresh();x.repository.listEvents=async()=>events;let reads=0;
 x.repository.getCase=async()=>({...row,revision:++reads===1?2:3});
 await assert.rejects(w.detail(cid),{code:'stale_revision'});
});
test('late case detail is discarded when switching accounts or signing out',async()=>{
 const x=setup(),w=createCloudWorkspace(x);await w.start('expert');
 let release;
 x.repository.listEvents=()=>new Promise(r=>{release=r;});
 const pending=w.detail(cid);
 while(!release)await Promise.resolve();
 w.stop();release(events);
 await assert.rejects(pending,{code:'session_changed'});assert.equal(w.state.status,'signed-out');
 await w.start('expert');
 x.repository.listEvents=async()=>{x.switchUser();return events;};
 await assert.rejects(w.detail(cid),{code:'access_denied'});assert.equal(w.state.status,'reconcile');
});
test('detail returns no data after server access disappears during read',async()=>{
 const x=setup(),w=createCloudWorkspace(x);await w.start('expert');let reads=0;
 x.repository.getCase=async()=>++reads===1?row:null;
 await assert.rejects(w.detail(cid),{code:'access_denied'});assert.deepEqual(w.state.cases,[]);
});

test('optional case conversation shares the verified case detail boundary',async()=>{
 const x=setup(),w=createCloudWorkspace(x);
 x.repository.listCaseMessages=async()=>[{id:'m1',caseId:cid,senderId:client,body:'fixture',at:'2026-01-01T00:00:00Z'}];
 await w.start('expert');
 const d=await w.detail(cid,{includeMessages:true});
 assert.equal(d.messages[0].body,'fixture');assert.ok(Object.isFrozen(d.messages[0]));
 x.repository.listCaseMessages=async()=>[{caseId:'foreign'}];
 await assert.rejects(w.detail(cid,{includeMessages:true}),{code:'contract_invalid'});
});
test('case conversation discards late results after sign-out',async()=>{
 const x=setup(),w=createCloudWorkspace(x);await w.start('expert');
 let release;
 x.repository.listCaseMessages=()=>new Promise(r=>release=r);
 const pending=w.detail(cid,{includeMessages:true});
 while(!release)await Promise.resolve();
 w.stop();release([]);
 await assert.rejects(pending,{code:'session_changed'});
 assert.equal(w.state.status,'signed-out');
});
test('message sender is bound to the verified identity and closed cases cannot send',async()=>{
 const x=setup(),w=createCloudWorkspace(x);
 let sent;
 x.repository.postCaseMessage=async(...args)=>{sent=args;return 'message-receipt';};
 await w.start('expert');
 await assert.rejects(async()=>w.postCaseMessage(cid,' '),{code:'invalid_request'});
 assert.equal((await w.postCaseMessage(cid,'hello')).receipt,'message-receipt');
 assert.deepEqual(sent,[cid,expert,'hello']);
 x.repository.listCases=async()=>[{...row,status:'done'}];
 await w.refresh();
 await assert.rejects(async()=>w.postCaseMessage(cid,'closed'),{code:'access_denied'});
 await assert.rejects(async()=>w.postCaseMessage('foreign','test'),{code:'access_denied'});
});

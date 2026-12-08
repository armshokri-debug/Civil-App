import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createCivilRepository} from '../src/lib/cloud/repository.js';
import {createCloudWorkspace} from '../src/lib/cloud/workspace.js';
const actor='00000000-0000-4000-8000-000000000001',target='00000000-0000-4000-8000-000000000002';
test('administration adapter uses existing RPCs, rejects malformed rows and never returns invitation tokens',async()=>{
 let calls=[];
 const client={from(){throw Error('unused');},rpc:async(name,params)=>{
  calls.push([name,params]);
  if(name==='civil_admin_users')return {data:[{id:target,email:'x@example.test',role:'expert',displayName:'Fixture',enabled:false,passwordReady:true,approvalState:'awaiting_approval'}]};
  if(name==='civil_invite_list')return {data:[{id:target,email:'x@example.test',role:'expert',name:null,state:'pending',createdAt:'2026-01-01T00:00:00Z',expiresAt:'2027-01-01T00:00:00Z',token:'never expose'}]};
  return {data:null};
 }};
 const repo=createCivilRepository(client);
 assert.equal((await repo.listAdminUsers())[0].approvalState,'awaiting_approval');
 assert.equal(Object.hasOwn((await repo.listInvitations())[0],'token'),false);
 await repo.setAccountEnabled(target,true);
 assert.deepEqual(calls.at(-1),['civil_admin_profile',{p_user:target,p_enabled:true}]);
});
test('administration coordinator refuses non-admin and own-account changes',async()=>{
 const profile={id:actor,role:'client'},state={status:'ready',profile};
 const gate={state,refresh:async()=>state,invalidate(){}};
 const repo={listCases:async()=>[],listAdminUsers:async()=>{throw Error('must not read');}};
 const w=createCloudWorkspace({gate,repository:repo});
 await w.start();
 await assert.rejects(w.administration(),{code:'access_denied'});
 assert.throws(()=>w.setAccountEnabled(target,true),{code:'access_denied'});
 profile.role='admin';await w.start();
 assert.throws(()=>w.setAccountEnabled(actor,false),{code:'access_denied'});
});

test('skill adapter canonicalizes sets, refuses duplicates and validates committed results',async()=>{
 let calls=0,args;
 const repo=createCivilRepository({from(){throw Error('unused');},rpc:async(name,p)=>{calls++;args=p;return {data:['electric','plumbing']};}});
 assert.deepEqual(await repo.setExpertSkills(target,[],['plumbing','electric']),['electric','plumbing']);
 assert.deepEqual(args,{p_expert:target,p_expected:[],p_skills:['electric','plumbing']});
 await assert.rejects(repo.setExpertSkills(target,[],['electric','electric']),{code:'invalid_request'});
 assert.equal(calls,1);
 await assert.rejects(repo.setExpertSkills(target,[],['electric']),{code:'write_unknown'});
});

test('SQL function bodies preserve complete paired dollar-quote delimiters',()=>{
 const sql=readFileSync(new URL('../server/db/proposals/foundation.sql',import.meta.url),'utf8');
 assert.doesNotMatch(sql,/ as \$$|^\$;$/m);
 const tags=sql.match(/^.*\bas (\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$)\s*$/gmi)||[];
 assert.ok(tags.length>20);
 for(const tag of new Set(tags.map(s=>s.match(/(\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$)\s*$/)[1]))){
  const openings=tags.filter(s=>s.trimEnd().endsWith(tag)).length;
  const closings=sql.split('\n').filter(l=>l.trim()===tag+';').length;
  assert.equal(closings,openings,'Unpaired SQL body delimiter '+tag);
 }
});

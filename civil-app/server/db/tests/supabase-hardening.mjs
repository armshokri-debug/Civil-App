// CIVIL hardening acceptance against a disposable local Supabase stack.
// No real account, email, linked project, production key or deployment.
// Runs only with CIVIL_LOCAL_ONLY=1 inside the pinned isolated CI matrix.
// It applies the versioned baseline; see server/db/README.md.
//
// What only this stack can prove: real Auth JWT, PostgREST, service-role
// inheritance of the civil_delivery boundary, Storage policies and rollback
// on a real-shaped database. It complements, and never replaces, the
// disposable PostgreSQL acceptance in tests/acceptance.sql.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import storageExport from '../../../scripts/core/storage-export.cjs';
import storagePack from '../../../scripts/core/backup-storage.cjs';
import {execFileSync} from 'node:child_process';
import {randomUUID,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createClient} from '@supabase/supabase-js';

let phase='local-target-validation';
const clients=[];
// Keep psql stderr private; log only known SQLSTATE, file line and exit status.
function diagnostic(e){
 const stderr=String(e?.stderr||'');
 const state=stderr.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1];
 const line=stderr.match(/psql:[^\n]*?\.sql:(\d+):/)?.[1];
 return [typeof e?.status==='number'?'exit='+e.status:null,state?'sqlstate='+state:null,line?'line='+line:null,/No such file or directory/.test(stderr)?'missing-sql-file':null].filter(Boolean).join(' ');
}
const safeCode=e=>typeof e?.code==='string'&&/^[A-Za-z0-9_]+$/.test(e.code)?e.code:'check-failed';
const check=async operation=>{
 const response=await operation;
 if(response?.error||!response){const e=new Error('Local API request failed');e.code=safeCode(response?.error);throw e;}
 return response.data;
};
const denied=async operation=>{const r=await operation;assert.ok(r?.error,'Unauthorized request succeeded');};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

async function main(){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.CIVIL_LOCAL_ONLY,'1');
 const status=JSON.parse(readFileSync(process.env.CIVIL_LOCAL_STATUS,'utf8'));
 const value=(...keys)=>keys.map(k=>status[k]).find(x=>typeof x==='string'&&x.length);
 const url=new URL(value('API_URL','api_url')),db=new URL(value('DB_URL','db_url'));
 const isLocal=u=>['127.0.0.1','localhost'].includes(u.hostname);
 assert.ok(isLocal(url)&&isLocal(db)&&['http:','https:'].includes(url.protocol)&&['postgres:','postgresql:'].includes(db.protocol));
 assert.ok(!url.username&&!url.password&&!url.search&&!url.hash&&url.port);
 const anon=value('ANON_KEY','anon_key','PUBLISHABLE_KEY','publishable_key');
 const secret=value('SERVICE_ROLE_KEY','service_role_key','SECRET_KEY','secret_key');
 assert.ok(anon&&secret&&anon!==secret);
 const sql=(q,args=[])=>execFileSync('psql',[db.href,'-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose',...args,'-c',q],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
 const localFetch=(input,init)=>{
  const target=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
  if(target.origin!==url.origin)throw Error('Non-local API request blocked');
  return fetch(input,{...init,redirect:'error',signal:init?.signal||AbortSignal.timeout(30000)});
 };
 const client=key=>{
  const c=createClient(url.origin,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:localFetch}});
  clients.push(c);return c;
 };
 const admin=client(secret),guest=client(anon);
 const access=async c=>(await check(c.rpc('civil_access')))[0];
 const freshGuard=fileURLToPath(new URL('../preflight/fresh-target.sql',import.meta.url));
 const checkFreshTarget=()=>execFileSync('psql',[db.href,'-X','-qAt','-v','ON_ERROR_STOP=1','-f',freshGuard],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
 const migration=fileURLToPath(new URL('../migrations/20261209103217_civil_foundation.sql',import.meta.url));
 const applyMigration=()=>{
  execFileSync('psql',[db.href,'-X','-q','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-f',migration],{stdio:['ignore','pipe','pipe'],timeout:60000});
  sql("notify pgrst, 'reload schema'");
 };
 phase='install-versioned-migration';
 assert.equal(sql("select (to_regclass('public.civil_profiles') is null and to_regclass('auth.users') is not null and to_regclass('storage.objects') is not null)::text"),'true');
 assert.match(checkFreshTarget(),/PASS CIVIL fresh database guard/);
 console.log('PASS CIVIL read-only fresh target preflight');
 applyMigration();
 assert.throws(checkFreshTarget,e=>e.status!==0&&String(e.stderr).includes('CIVIL_PREFLIGHT_ALREADY_PROVISIONED'));
 console.log('PASS CIVIL fresh target preflight rejects provisioned schema');
 phase='pilot-preflight';
 const pilotGuard=fileURLToPath(new URL('../preflight/hosted-pilot-readiness.sql',import.meta.url));
 const checkPilotGuard=()=>execFileSync('psql',[db.href,'-X','-qAt','-v','ON_ERROR_STOP=1','-f',pilotGuard],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
 assert.match(checkPilotGuard(),/PASS CIVIL hosted-pilot database preflight/);
 phase='authenticated-user-bootstrap';
 const password='SyntheticOnly!'+randomBytes(18).toString('hex');
 const emailFor=name=>'civil-'+name+'-'+randomUUID()+'@example.test';
 async function user(name,confirmed=true,email=emailFor(name)){
  const made=await check(admin.auth.admin.createUser({email,password,email_confirm:confirmed}));
  const c=client(anon);
  await check(c.auth.signInWithPassword({email,password}));
  assert.equal((await check(c.auth.getUser())).user.id,made.user.id);
  return {c,id:made.user.id,email};
 }
 let ready=false;
 for(let i=0;i<30;i++){
  const r=await guest.from('civil_profiles').select('id').limit(1);
  if(r.error?.code==='42501'||r.status===401||r.status===403){ready=true;break;}
  if(!r.error)throw Error('Anonymous profile access granted');
  await sleep(500);
 }
 assert.ok(ready,'Data API schema reload or anonymous denial not confirmed');
 const adminUser=await user('admin');
 assert.equal((await access(adminUser.c)).passwordReady,false);
 assert.throws(checkPilotGuard,e=>e.status!==0&&String(e.stderr).includes('CIVIL_PILOT_NOT_EMPTY'));
 const bootstrapFile=fileURLToPath(new URL('../bootstrap/first-admin.sql',import.meta.url));
 execFileSync('psql',[db.href,'-X','-q','-v','ON_ERROR_STOP=1','-v','admin_email='+adminUser.email,'--single-transaction','--file',bootstrapFile,'--file','-'],{input:"select civil_private.civil_first_admin_bootstrap(:'admin_email');\n",stdio:['pipe','ignore','pipe'],timeout:30000});
 const promoted=await access(adminUser.c);
 assert.equal(promoted.role,'admin');assert.equal(promoted.enabled,true);
 assert.equal(promoted.passwordReady,true);assert.equal(promoted.approvalState,'active');
 await denied(adminUser.c.rpc('civil_activate',{p_token:null,p_name:'Cannot self-demote'}));
 assert.equal((await access(adminUser.c)).role,'admin');
 console.log('PASS CIVIL real local Auth, one-shot verified-password first-admin and self-activation denial');

 phase='verified-email-activation-gate';
 const owner=await user('owner');
 sql("update auth.users set email_confirmed_at=null where id='"+owner.id+"'::uuid");
 await denied(owner.c.rpc('civil_activate',{p_token:null,p_name:'Owner'}));
 assert.equal((await access(owner.c))["passwordReady"],false);
 sql("update auth.users set email_confirmed_at=now() where id='"+owner.id+"'::uuid");
 assert.equal(await check(owner.c.rpc('civil_activate',{p_token:null,p_name:'Owner'})),'client');
 console.log('PASS CIVIL verified-email activation gate');

 phase='invitation-delivery-boundary';
 const expertEmail=emailFor('expert');
 const intent=await check(adminUser.c.rpc('civil_invite_create',{p_email:expertEmail,p_role:'expert',p_name:'Local expert'}));
 assert.match(intent,/^[a-f0-9-]{36}$/);
 // A browser administrator JWT cannot read tokens or drive delivery.
 await denied(adminUser.c.rpc('civil_invite_resolve',{p_actor:adminUser.id,p_intent:intent}));
 await denied(adminUser.c.rpc('civil_invite_reserve',{p_actor:adminUser.id,p_intent:intent}));
 const resolved=(await check(admin.rpc('civil_invite_resolve',{p_actor:adminUser.id,p_intent:intent})))[0];
 assert.equal(resolved.state,'pending');assert.equal(resolved.email,expertEmail);assert.match(resolved.token,/^[a-f0-9-]{36}$/);
 const op=await check(admin.rpc('civil_invite_reserve',{p_actor:adminUser.id,p_intent:intent}));
 assert.match(op,/^[A-Za-z0-9_-]{1,120}$/);
 assert.equal(await check(admin.rpc('civil_invite_reserve',{p_actor:adminUser.id,p_intent:intent})),op);
 await check(admin.rpc('civil_invite_record',{p_actor:adminUser.id,p_operation:op,p_outcome:'accepted'}));
 await denied(admin.rpc('civil_invite_reserve',{p_actor:adminUser.id,p_intent:intent}));
 // A service-key call with a non-admin actor is refused by the definer check.
 await denied(admin.rpc('civil_invite_resolve',{p_actor:owner.id,p_intent:intent}));
 console.log('PASS CIVIL server-only invitation delivery and payload reservation');

 phase='invited-expert-activation';
 const expert=await user('expert',true,expertEmail);
 await denied(expert.c.rpc('civil_activate',{p_token:randomUUID(),p_name:'Expert'}));
 assert.equal(await check(expert.c.rpc('civil_activate',{p_token:resolved.token,p_name:'Local expert'})),'expert');
 const awaiting=await access(expert.c);
 assert.equal(awaiting["approvalState"],'awaiting_approval');assert.equal(awaiting.enabled,false);
 await denied(expert.c.rpc('civil_activate',{p_token:resolved.token,p_name:'Expert'}));
 await check(adminUser.c.rpc('civil_admin_profile',{p_user:expert.id,p_enabled:true}));
 assert.equal((await access(expert.c))["approvalState"],'active');
 console.log('PASS CIVIL single-use invitation activation and administrator approval');

 phase='direct-message-roles';
 await check(owner.c.from('civil_direct_messages').insert({client_id:owner.id,expert_id:expert.id,sender_id:owner.id,body:'Local client message'}));
 await check(expert.c.from('civil_direct_messages').insert({client_id:owner.id,expert_id:expert.id,sender_id:expert.id,body:'Local expert reply'}));
 const other=await user('other');
 assert.equal(await check(other.c.rpc('civil_activate',{p_token:null,p_name:'Other'})),'client');
 await denied(expert.c.from('civil_direct_messages').insert({client_id:other.id,expert_id:expert.id,sender_id:expert.id,body:'Unsolicited'}));
 await denied(adminUser.c.from('civil_direct_messages').insert({client_id:owner.id,expert_id:expert.id,sender_id:adminUser.id,body:'Admin post'}));
 assert.equal((await check(adminUser.c.from('civil_direct_messages').select('id'))).length,2);
 assert.equal((await check(other.c.from('civil_direct_messages').select('id'))).length,0);
 console.log('PASS CIVIL client-first direct messaging with read-only administration');

 phase='storage-policy';
 const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLmcAAAAASUVORK5CYII=','base64');
 await check(owner.c.storage.from('civil-media').upload('avatar/'+owner.id+'/me.png',image,{contentType:'image/png',upsert:false}));
 await denied(other.c.storage.from('civil-media').upload('avatar/'+owner.id+'/x.png',image,{contentType:'image/png',upsert:false}));
 await denied(other.c.storage.from('civil-media').upload('avatar/'+owner.id+'/../case/'+randomUUID()+'/x.png',image,{contentType:'image/png',upsert:false}));
 await denied(guest.storage.from('civil-media').upload('avatar/'+owner.id+'/guest.png',image,{contentType:'image/png',upsert:false}));
 await denied(owner.c.storage.from('civil-media').upload('avatar/'+owner.id+'/bad.txt',Buffer.from('fixture'),{contentType:'text/plain',upsert:false}));
 await denied(owner.c.storage.from('civil-media').upload('avatar/'+owner.id+'/large.png',Buffer.alloc(5242881),{contentType:'image/png',upsert:false}));
 console.log('PASS CIVIL private Storage avatar ownership, traversal, MIME and size denial');

 phase='actual-storage-backup-roundtrip';
 // The source is the real CIVIL fixture bucket. Restore only into a newly
 // created private throwaway bucket in this disposable local stack.
 const originalPath='avatar/'+owner.id+'/me.png';
 const copyBucket='civil-recovery-'+randomUUID();
 const work=await fs.mkdtemp(path.join(os.tmpdir(),'civil-storage-ci-'));
 let copyCreated=false;
 try{
  const source=storageExport.createStorageClient({url:url.origin,key:secret,fetch:localFetch,listLimit:1});
  const original=await source.listObjects();
  assert.deepEqual(original.map(o=>o.name),[originalPath]);
  assert.equal(original[0].size,image.length);
  const staging=path.join(work,'stage');
  await fs.mkdir(staging,{mode:0o700});
  const exported=await storageExport.exportBucketToDirectory(source,{stagingDir:staging});
  assert.equal(exported.objects,1);
  assert.deepEqual(await fs.readFile(path.join(staging,originalPath)),image);
  const packed=path.join(work,'storage.packed');
  await storagePack.packStorage(staging,packed);
  await check(admin.storage.createBucket(copyBucket,{public:false}));
  copyCreated=true;
  const target=storageExport.createStorageClient({url:url.origin,key:secret,fetch:localFetch,bucket:copyBucket,listLimit:1});
  assert.equal((await storageExport.restoreBucketFromPack(target,{packPath:packed})).objects,1);
  assert.deepEqual(await target.download(originalPath),image);
  assert.equal((await target.listObjects())[0].contentType,'image/png');
  await assert.rejects(storageExport.restoreBucketFromPack(target,{packPath:packed}),/must be empty/);
  assert.deepEqual(await source.download(originalPath),image);
  assert.deepEqual(await source.listObjects(),original);
  await denied(other.c.storage.from('civil-media').download(originalPath));
  await denied(guest.storage.from(copyBucket).download(originalPath));
  console.log('PASS CIVIL real local Storage nested pagination, export/pack, private disposable bucket restoration, byte parity, no overwrite, source unchanged');
 }finally{
  try{if(copyCreated){
   await check(admin.storage.from(copyBucket).remove([originalPath]));
   await check(admin.storage.deleteBucket(copyBucket));
  }}finally{await fs.rm(work,{recursive:true,force:true});}
 }

 phase='rollback-safety';
 await check(admin.storage.from('civil-media').remove(['avatar/'+owner.id+'/me.png']));
 assert.equal(sql("select count(*) from storage.objects where bucket_id='civil-media'"),'0');
 await check(admin.storage.deleteBucket('civil-media'));
 assert.equal(sql("select count(*) from storage.buckets where id='civil-media'"),'0');
 execFileSync('psql',[db.href,'-X','-q','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-f',fileURLToPath(new URL('../proposals/rollback.sql',import.meta.url))],{stdio:['ignore','pipe','pipe'],timeout:60000});
 assert.equal(sql("select (to_regclass('public.civil_profiles') is null and to_regclass('auth.users') is not null and to_regclass('storage.objects') is not null)::text"),'true');
 assert.equal(sql("select ((select count(*) from auth.users)>0)::text"),'true');
 applyMigration();
 assert.equal(sql("select (to_regclass('public.civil_profiles') is not null)::text"),'true');
 // Re-applying the migration does not backfill profiles for existing Auth users.
 assert.equal(sql("select ((select count(*) from public.civil_profiles where id='"+adminUser.id+"'::uuid)=0)::text"),'true');
 await sleep(500);
 console.log('PASS CIVIL rollback preserves Auth and re-applies the reviewed schema');
 phase='complete';
 console.log('PASS CIVIL isolated Supabase hardening acceptance; production HOLD remains');
}
try{await main();}
catch(e){console.error('FAIL CIVIL isolated Supabase hardening: phase='+phase+' code='+safeCode(e)+' '+diagnostic(e));process.exitCode=1;}
finally{
 for(const c of clients){try{await c.removeAllChannels();c.realtime.disconnect();}catch{}}
}

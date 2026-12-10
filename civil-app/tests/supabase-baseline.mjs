// Disposable CI only. No real accounts, email, linked project or production keys.
// Reuse the locked Supabase SDK and the actual CIVIL repository/runtime.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {randomUUID,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {createClient} from '@supabase/supabase-js';
import {createCivilRepository} from '../src/lib/cloud/repository.js';
import {createCivilCloudRuntime} from '../src/lib/cloud/runtime.js';
import {createAuthMarkers} from '../src/lib/auth/markers.js';

let phase='local-target-validation';
const clients=[],runtimes=[];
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
async function until(predicate,ms=20000){
 const deadline=Date.now()+ms;
 while(Date.now()<deadline){if(predicate())return;await sleep(100);}
 throw Error('Timed out waiting for expected event');
}
async function main(){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.CIVIL_LOCAL_ONLY,'1');
 const status=JSON.parse(readFileSync(process.env.CIVIL_LOCAL_STATUS,'utf8'));
 const value=(...keys)=>keys.map(k=>status[k]).find(x=>typeof x==='string'&&x.length);
 const url=new URL(value('API_URL','api_url')),db=new URL(value('DB_URL','db_url'));
 const isLocal=u=>['127.0.0.1','localhost'].includes(u.hostname);
 assert.ok(isLocal(url)&&isLocal(db)&&['http:','https:'].includes(url.protocol)&&['postgres:','postgresql:'].includes(db.protocol));
 assert.ok(!url.username&&!url.password&&!url.search&&!url.hash&&url.port&&db.port);
 assert.equal(db.pathname,'/postgres');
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
  const c=createClient(url.origin,key,{auth:{storageKey:'civil-ci-'+randomUUID(),persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:localFetch}});
  clients.push(c);return c;
 };
 const admin=client(secret),guest=client(anon);
 phase='install-versioned-migration';
 assert.equal(sql("select (to_regclass('public.civil_profiles') is null and to_regclass('auth.users') is not null and to_regclass('storage.objects') is not null and exists(select 1 from pg_publication where pubname='supabase_realtime'))::text"),'true');
 const freshGuard=fileURLToPath(new URL('../server/db/preflight/fresh-target.sql',import.meta.url));
 const checkFreshTarget=()=>execFileSync('psql',[db.href,'-X','-qAt','-v','ON_ERROR_STOP=1','-f',freshGuard],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000});
 const migration=fileURLToPath(new URL('../server/db/migrations/20261209103217_civil_foundation.sql',import.meta.url));
 assert.match(checkFreshTarget(),/PASS CIVIL fresh database guard/);
 console.log('PASS CIVIL read-only fresh target preflight');
 execFileSync('psql',[db.href,'-X','-q','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-f',migration],{stdio:['ignore','pipe','pipe'],timeout:60000});
 assert.throws(checkFreshTarget,e=>e.status!==0&&String(e.stderr).includes('CIVIL_PREFLIGHT_ALREADY_PROVISIONED'));
 console.log('PASS CIVIL fresh target preflight rejects provisioned schema');
 sql("notify pgrst, 'reload schema'");
 // Await read-only schema availability; do not retry mutations.
 let ready=false;
 for(let i=0;i<30;i++){
  const r=await guest.from('civil_profiles').select('id').limit(1);
  if(r.error?.code==='42501'||r.status===401||r.status===403){ready=true;break;}
  if(!r.error)throw Error('Anonymous profile access granted');
  await sleep(500);
 }
 assert.ok(ready,'Data API schema reload or anonymous denial not confirmed');
 console.log('PASS CIVIL actual local schema installation and anonymous denial');
 phase='auth-and-profile';
 async function user(name){
  const email='civil-'+name+'-'+randomUUID()+'@example.test';
  const password='SyntheticOnly!'+randomBytes(18).toString('hex');
  const made=await check(admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{display_name:name,role:'admin'}}));
  const c=client(anon);
  await check(c.auth.signInWithPassword({email,password}));
  assert.equal((await check(c.auth.getUser())).user.id,made.user.id);
  const repo=createCivilRepository(c);
  const profile=await repo.loadAccess(made.user.id);
  assert.equal(profile.role,'client');assert.equal(profile.enabled,false);assert.equal(profile.passwordReady,false);
  const u={c,repo,id:made.user.id,email,password};
  assert.match(u.id,/^[a-f0-9-]{36}$/);
  return u;
 }
 const owner=await user('owner'),other=await user('other'),expert=await user('expert');
 const pending=await user('pending');
 const input={kind:'project',category:'electric',title:'Synthetic case',description:'Synthetic electrical fixture',address:'Synthetic location',budget:100};
 await assert.rejects(pending.repo.createCase(input),{code:'access_denied'});
 await denied(owner.c.from('civil_profiles').update({role:'admin',enabled:true}).eq('id',owner.id));
 for(const u of [owner,other]){
  assert.equal(await check(u.c.rpc('civil_activate',{p_token:null,p_name:'Fixture client'})),'client');
  assert.equal((await u.repo.loadAccess(u.id)).passwordReady,true);
 }
 // Test-only provisioning of the specialist. Invitation hardening is a separate
 // release blocker; this is not evidence that real specialist invitations work.
 sql("update public.civil_profiles set role='expert',enabled=true,password_ready=true where id='"+expert.id+"'::uuid; insert into public.civil_expert_skills(expert_id,category) values('"+expert.id+"'::uuid,'electric')");
 const runtime=createCivilCloudRuntime({client:owner.c,markers:createAuthMarkers(null,null)});
 runtimes.push(runtime);await runtime.start('client');assert.equal(runtime.state.status,'ready');
 console.log('PASS CIVIL real Auth, server-owned roles, pending-user denial and profile activation');
 phase='realtime-probe-setup';
 const events={owner:[],other:[]};
 const system={owner:[],other:[]};
 const probes={owner:[],other:[]};
 // Independent transport control with the same JWT and a minimal own-row RLS
 // policy. No anonymous grants and no change to application authorization.
 sql("create table public.civil_realtime_probe(id uuid primary key,owner_id uuid not null); revoke all on public.civil_realtime_probe from public,anon,authenticated; grant select on public.civil_realtime_probe to authenticated; alter table public.civil_realtime_probe enable row level security; create policy own_probe on public.civil_realtime_probe for select to authenticated using (owner_id=(select auth.uid())); alter publication supabase_realtime add table public.civil_realtime_probe;");
 assert.equal(sql("select count(*) from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename in ('civil_cases','civil_case_messages','civil_direct_messages')"),'3');
 phase='case-create-http';
 const created=await runtime.create({...input,expert:expert.id});
 assert.equal(created.state.status,'ready');
 const caseId=created.receipt;
 assert.ok(created.state.cases.some(x=>x.id===caseId&&x.revision===0));
 const controlId=await other.repo.createCase(input);
 console.log('PASS CIVIL actual HTTP case creation');
 phase='case-lifecycle-http';
 assert.equal(await other.repo.getCase(caseId),null);
 assert.deepEqual(await other.repo.listEvents(caseId),[]);
 await assert.rejects(other.repo.perform(caseId,0,'cancel'),{code:'access_denied'});
 await assert.rejects(owner.repo.perform(caseId,0,'accept'),{code:'access_denied'});
 assert.equal(await expert.repo.perform(caseId,0,'accept'),1);
 await assert.rejects(expert.repo.perform(caseId,0,'quote',{amount:200}),{code:'stale_revision'});
 assert.equal(await expert.repo.perform(caseId,1,'quote',{amount:200}),2);
 assert.equal(await owner.repo.perform(caseId,2,'approve'),3);
 assert.equal(await expert.repo.perform(caseId,3,'start'),4);
 await runtime.refresh();const detail=await runtime.detail(caseId);
 assert.equal(detail.case.revision,4);assert.equal(detail.case.events.length,5);
 console.log('PASS CIVIL real JWT/PostgREST case lifecycle, revision rejection and runtime mapping');
 phase='messaging-storage';
 await check(owner.c.from('civil_case_messages').insert({case_id:caseId,sender_id:owner.id,body:'Fixture message'}));
 assert.equal((await check(expert.c.from('civil_case_messages').select('id').eq('case_id',caseId))).length,1);
 assert.deepEqual(await check(other.c.from('civil_case_messages').select('id').eq('case_id',caseId)),[]);
 await denied(other.c.from('civil_case_messages').insert({case_id:caseId,sender_id:other.id,body:'Unauthorized'}));
 const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLmcAAAAASUVORK5CYII=','base64');
 const object='case/'+caseId+'/fixture.png';
 await check(owner.c.storage.from('civil-media').upload(object,image,{contentType:'image/png',upsert:false}));
 const loaded=await check(expert.c.storage.from('civil-media').download(object));
 assert.deepEqual(Buffer.from(await loaded.arrayBuffer()),image);
 await denied(other.c.storage.from('civil-media').download(object));
 await denied(guest.storage.from('civil-media').download(object));
 await denied(other.c.storage.from('civil-media').upload('case/'+caseId+'/foreign.png',image,{contentType:'image/png',upsert:false}));
 console.log('PASS CIVIL authenticated case messages and private Storage owner/participant isolation');
 phase='auth-recovery';
 // Auth admin generates a real local recovery token without sending an email.
 // This checks provider recovery only; production mail/UI and activation
 // invitation binding remain independent security gates.
 const recovery=client(anon),freshPassword='SyntheticReset!'+randomBytes(18).toString('hex');
 const link=await check(admin.auth.admin.generateLink({type:'recovery',email:other.email}));
 const token=link.properties?.hashed_token;
 assert.ok(typeof token==='string'&&token.length>0);
 await check(recovery.auth.verifyOtp({type:'recovery',token_hash:token}));
 assert.equal((await check(recovery.auth.getUser())).user.id,other.id);
 await check(recovery.auth.updateUser({password:freshPassword}));
 await check(recovery.auth.signOut({scope:'local'}));
 const newSession=client(anon);
 await denied(newSession.auth.signInWithPassword({email:other.email,password:other.password}));
 await check(newSession.auth.signInWithPassword({email:other.email,password:freshPassword}));
 assert.equal((await createCivilRepository(newSession).loadAccess(other.id)).passwordReady,true);
 console.log('PASS CIVIL real local password recovery token and password replacement (no email sent)');
 phase='realtime-authenticated-registration';
 // Keep HTTP/lifecycle and recovery tests separate from the transport test.
 // Each independent observer starts with a fresh verified JWT, isolated
 // auth storage, and its own channel. No concurrent subscription startup.
 const ownerObserver=client(anon),otherObserver=client(anon);
 await check(ownerObserver.auth.signInWithPassword({email:owner.email,password:owner.password}));
 await check(otherObserver.auth.signInWithPassword({email:other.email,password:freshPassword}));
 const topics=['civil_cases','civil_realtime_probe','civil_case_messages','civil_direct_messages'];
 const caseUpdates={owner:[],other:[]},caseMessages={owner:[],other:[]},directMessages={owner:[],other:[]};
 function registered(id){
  // Read only a count, never expose JWT claims or tokens.
  return Number(sql("select count(distinct entity) from realtime.subscription where claims->>'sub'='"+id+"' and entity in ('public.civil_cases'::regclass,'public.civil_realtime_probe'::regclass,'public.civil_case_messages'::regclass,'public.civil_direct_messages'::regclass)"));
 }
 async function subscribe(c,id,name){
  assert.equal((await check(c.auth.getUser())).user.id,id);
  const session=(await check(c.auth.getSession())).session;
  assert.equal(session?.user?.id,id);
  assert.ok(session?.access_token);
  await c.realtime.setAuth(session.access_token);
  const ch=c.channel('civil-test-'+name+'-'+randomUUID());
  let joined=false,replicationReady=false,failure=false;
  ch.on('postgres_changes',{event:'INSERT',schema:'public',table:'civil_cases'},p=>events[name].push(p.new.id));
  ch.on('postgres_changes',{event:'UPDATE',schema:'public',table:'civil_cases'},p=>caseUpdates[name].push({id:p.new.id,revision:p.new.revision}));
  ch.on('postgres_changes',{event:'INSERT',schema:'public',table:'civil_realtime_probe'},p=>probes[name].push(p.new.id));
  ch.on('postgres_changes',{event:'INSERT',schema:'public',table:'civil_case_messages'},p=>caseMessages[name].push(p.new.id));
  ch.on('postgres_changes',{event:'INSERT',schema:'public',table:'civil_direct_messages'},p=>directMessages[name].push(p.new.id));
  ch.on('system',{},p=>{
   if(p?.extension==='postgres_changes'){
    system[name].push(String(p.status||''));
    if(p.status==='ok')replicationReady=true;
    if(p.status==='error')failure=true;
   }
  });
  ch.subscribe(status=>{
   if(status==='SUBSCRIBED')joined=true;
   else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))failure=true;
  });
  await until(()=>{assert.ok(!failure,'Realtime registration failed');return joined&&replicationReady;},30000);
  await until(()=>registered(id)===topics.length,15000);
  console.log('PASS CIVIL verified Realtime subject and replication registration: '+name);
 }
 await subscribe(ownerObserver,owner.id,'owner');
 await subscribe(otherObserver,other.id,'other');
 assert.equal(registered(owner.id),topics.length);
 assert.equal(registered(other.id),topics.length);
 phase='realtime-event-delivery';
 const ownerControl=await owner.repo.createCase({...input,title:'Realtime owner control'});
 const otherControl=await createCivilRepository(newSession).createCase({...input,title:'Realtime other control'});
 // Distinct control writes for both identities; no mutation retry.
 const probeOwner=randomUUID(),probeOther=randomUUID();
 sql("insert into public.civil_realtime_probe(id,owner_id) values ('"+probeOwner+"','"+owner.id+"'),('"+probeOther+"','"+other.id+"')");
 try{await until(()=>events.owner.includes(ownerControl)&&events.other.includes(otherControl)&&probes.owner.includes(probeOwner)&&probes.other.includes(probeOther),45000);}
 catch(e){
  console.error('Realtime diagnostic: case-owner='+events.owner.length+' case-other='+events.other.length+' control-owner='+probes.owner.length+' control-other='+probes.other.length+' system-owner='+system.owner.filter(s=>['ok','error','timeout'].includes(s)).join(',')+' system-other='+system.other.filter(s=>['ok','error','timeout'].includes(s)).join(','));
  // Read only replication metadata, never JWTs, payloads, connection strings or logs.
  try{console.error('Realtime replication status: '+sql("select coalesce(jsonb_agg(jsonb_build_object('plugin',plugin,'active',active,'pending_bytes',pg_wal_lsn_diff(pg_current_wal_lsn(),confirmed_flush_lsn)))::text,'[]') from pg_replication_slots where slot_type='logical' and database=current_database()"));}catch{}
  try{console.error('Realtime subscription counts: '+sql("select coalesce(jsonb_agg(to_jsonb(t))::text,'[]') from (select entity::text,count(*) from realtime.subscription group by entity) t"));}catch{}
  throw e;
 }
 await sleep(2500);
 assert.ok(!events.other.includes(caseId)&&!events.owner.includes(controlId)&&!events.other.includes(ownerControl)&&!events.owner.includes(otherControl),'Cross-account realtime event');
 assert.ok(!probes.other.includes(probeOwner)&&!probes.owner.includes(probeOther),'Cross-account control event');
 console.log('PASS CIVIL actual Realtime case insert delivery and cross-account isolation');
 phase='realtime-update-and-messages';
 assert.equal(await owner.repo.perform(ownerControl,0,'cancel'),1);
 assert.equal(await createCivilRepository(newSession).perform(otherControl,0,'cancel'),1);
 const message=await check(owner.c.from('civil_case_messages').insert({case_id:caseId,sender_id:owner.id,body:'Realtime case fixture'}).select('id').single());
 const direct=await check(owner.c.from('civil_direct_messages').insert({client_id:owner.id,expert_id:expert.id,sender_id:owner.id,body:'Realtime direct fixture'}).select('id').single());
 await until(()=>caseUpdates.owner.some(x=>x.id===ownerControl&&x.revision===1)&&caseUpdates.other.some(x=>x.id===otherControl&&x.revision===1)&&caseMessages.owner.includes(message.id)&&directMessages.owner.includes(direct.id),45000);
 await sleep(2500);
 assert.ok(!caseUpdates.other.some(x=>x.id===ownerControl)&&!caseUpdates.owner.some(x=>x.id===otherControl),'Cross-account update event');
 assert.ok(!caseMessages.other.includes(message.id)&&!directMessages.other.includes(direct.id),'Cross-account message event');
 console.log('PASS CIVIL Realtime case updates, case/direct messages and cross-account isolation');
 phase='real-browser-operational-portal';
 const manager=await user('manager');
 sql("update public.civil_profiles set role='admin',enabled=true,password_ready=true where id='"+manager.id+"'::uuid");
 const invitedEmail='civil-browser-invite-'+randomUUID()+'@example.test';
 const intent=await check(manager.c.rpc('civil_invite_create',{p_email:invitedEmail,p_role:'expert',p_name:'Browser invited expert'}));
 const invitedToken=(await check(admin.rpc('civil_invite_resolve',{p_actor:manager.id,p_intent:intent})))[0].token;
 assert.match(invitedToken,/^[a-f0-9-]{36}$/);
 const invitedPassword='SyntheticInvite!'+randomBytes(18).toString('hex');
 const invitedData=await check(admin.auth.admin.createUser({email:invitedEmail,password:invitedPassword,email_confirm:true}));
 const invited={id:invitedData.user.id,email:invitedEmail,password:invitedPassword};
 const replacement='SyntheticBrowserReset!'+randomBytes(18).toString('hex');
 const recoveryLink=async()=>{
  const link=await check(admin.auth.admin.generateLink({type:'recovery',email:pending.email}));
  return link.properties.hashed_token;
 };
 const {createInviteService,createInviteHttpHandler}=await import('../server/core/invite-service.js');
 const sent=[];
 const inviteService=createInviteService({authClient:guest,deliveryClient:admin,appUrl:'https://civil.example.test/',mailConfig:{enabled:true,apiKey:'synthetic-no-network',from:'CIVIL <civil@example.test>',fetchImpl:async(endpoint,options)=>{
  assert.equal(endpoint,'https://api.resend.com/emails');
  const body=JSON.parse(options.body);
  sent.push({body,key:options.headers['Idempotency-Key']});
  return {ok:true,status:200};
 }}});
 const inviteHandler=createInviteHttpHandler({service:inviteService,origin:'http://127.0.0.1:4175'});
 const verifyAdminChanges=async draftEmail=>{
  const users=await check(manager.c.rpc('civil_admin_users'));
  assert.equal(users.find(u=>u.id===invited.id).enabled,true);
  const rows=await check(manager.c.rpc('civil_invite_list'));
  assert.equal(rows.find(i=>i.email===draftEmail).state,'cancelled');
  const sentIntent=rows.find(i=>i.email===draftEmail).id;
  assert.equal((await manager.repo.listInviteDelivery()).find(i=>i.id===sentIntent).outcome,'accepted');
  assert.equal(sent.length,1);assert.deepEqual(sent[0].body.to,[draftEmail]);
  assert.match(sent[0].key,/^civil\.invite\.[a-f0-9-]{36}$/);
  assert.match(sent[0].body.html,/https:\/\/civil\.example\.test\/\?invite=[a-f0-9-]{36}/);
  const managerJwt=(await check(manager.c.auth.getSession())).session.access_token;
  const ownerJwt=(await check(owner.c.auth.getSession())).session.access_token;
  assert.equal((await inviteService(managerJwt,sentIntent)).status,409);
  assert.equal((await inviteService(ownerJwt,intent)).status,403);
  assert.equal(sent.length,1);
  await denied(manager.c.rpc('civil_invite_claim_once',{p_actor:manager.id,p_intent:intent}));
  await denied(owner.c.rpc('civil_invite_delivery_status'));
  console.log('PASS CIVIL authenticated invitation endpoint, provider acceptance, durable status and browser/non-admin denial');
  assert.equal(rows.find(i=>i.email===invitedEmail).state,'accepted');
  assert.ok(rows.every(i=>!Object.hasOwn(i,'token')));
  assert.deepEqual((await manager.repo.listAdminExpertSkills()).find(s=>s.id===invited.id).skills,['electric']);
  assert.deepEqual((await owner.repo.listExperts()).find(s=>s.id===invited.id).skills,['electric']);
  await denied(owner.c.rpc('civil_admin_expert_skills'));
  await denied(owner.c.rpc('civil_admin_set_expert_skills',{p_expert:invited.id,p_expected:['electric'],p_skills:['plumbing']}));
  await assert.rejects(manager.repo.setExpertSkills(invited.id,[],['plumbing']),{code:'stale_revision'});
  await assert.rejects(manager.repo.setExpertSkills(invited.id,['electric'],['bad']),{code:'invalid_request'});
  await denied(manager.c.rpc('civil_admin_set_expert_skills',{p_expert:invited.id,p_expected:['electric'],p_skills:['electric','electric']}));
  // The existing assignment RPC must honor the updated skill set.
  const eligible=await owner.repo.createCase({...input,title:'Skill eligibility fixture',expert:invited.id});
  assert.equal((await owner.repo.getCase(eligible)).expert,invited.id);
  await assert.rejects(owner.repo.createCase({...input,title:'Ineligible fixture',category:'plumbing',expert:invited.id}),{code:'invalid_request'});
  console.log('PASS CIVIL actual skill compare-and-swap, authorization and category eligibility');
  await denied(owner.c.rpc('civil_admin_users'));
  await denied(owner.c.rpc('civil_invite_list'));
  await denied(owner.c.rpc('civil_admin_profile',{p_user:invited.id,p_enabled:false}));
  await denied(owner.c.rpc('civil_invite_create',{p_email:draftEmail,p_role:'expert'}));
 };
 phase='admin-rpc-contract-before-browser';
 const adminRows=await manager.repo.listAdminUsers();
 const invitationRows=await manager.repo.listInvitations();
 assert.ok(adminRows.some(u=>u.id===manager.id&&u.role==='admin'&&u.email===manager.email));
 assert.ok(adminRows.some(u=>u.id===invited.id&&u.email===invitedEmail&&!u.passwordReady));
 assert.ok(invitationRows.some(i=>i.id===intent&&i.email===invitedEmail&&i.state==='pending'));
 await denied(owner.c.rpc('civil_admin_users'));
 console.log('PASS CIVIL actual administrator user/invitation RPC row contract and non-admin denial');
 phase='real-browser-operational-portal';
 const verifyCaseMedia=async(id,expected)=>{
  const prefix='case/'+id;
  const files=await check(owner.c.storage.from('civil-media').list(prefix,{limit:100}));
  assert.equal(files.length,1);
  assert.match(files[0].name,/^[a-f0-9-]{36}\.png$/);
  const path=prefix+'/'+files[0].name;
  const loaded=await check(expert.c.storage.from('civil-media').download(path));
  assert.deepEqual(Buffer.from(await loaded.arrayBuffer()),expected);
  assert.deepEqual(await check(newSession.storage.from('civil-media').list(prefix,{limit:100})),[]);
  await denied(newSession.storage.from('civil-media').download(path));
  await denied(manager.c.storage.from('civil-media').upload(prefix+'/closed.png',expected,{contentType:'image/png',upsert:false}));
  await denied(manager.c.storage.from('civil-media').upload('unscoped.png',expected,{contentType:'image/png',upsert:false}));
  await denied(owner.c.storage.from('civil-media').upload(prefix+'/closed-owner.png',expected,{contentType:'image/png',upsert:false}));
  console.log('PASS CIVIL real private browser image bytes, participant access, foreign denial and closed-case/admin path guards');
 };
 const {createLocalMailReader}=await import('./local-mail.mjs');
 const readMailLink=createLocalMailReader(status,{checkAuthState:async(email,kind)=>{
  assert.match(email,/^civil-mail-[a-f0-9-]{36}@example\.test$/);
  // Only boolean results; do not fetch or log OTPs, email addresses or hashes.
  const state=sql("select coalesce((select jsonb_build_object('confirmed',email_confirmed_at is not null,'confirmationIssued',confirmation_sent_at is not null,'recoveryIssued',recovery_sent_at is not null)::text from auth.users where email='"+email+"'),'{}')");
  const result=JSON.parse(state);
  if(kind==='verify'&&(result.confirmed!==false||result.confirmationIssued!==true))throw Object.assign(Error('Signup did not issue an unconfirmed account'),{code:'signup_confirmation_not_issued'});
  if(kind==='reset'&&(result.confirmed!==true||result.recoveryIssued!==true))throw Object.assign(Error('Recovery not issued for confirmed account'),{code:'recovery_not_issued'});
  console.log('PASS CIVIL provider account state before '+kind+' mail capture');
 }});
 const mailUser={email:'civil-mail-'+randomUUID()+'@example.test',password:'SyntheticSignup!'+randomBytes(18).toString('hex'),replacement:'SyntheticMailReset!'+randomBytes(18).toString('hex')};
 const verifyMailAccount=async()=>{
  const c=client(anon);
  await denied(c.auth.signInWithPassword({email:mailUser.email,password:mailUser.password}));
  const data=await check(c.auth.signInWithPassword({email:mailUser.email,password:mailUser.replacement}));
  const profile=await createCivilRepository(c).loadAccess(data.user.id);
  assert.equal(profile.role,'client');assert.equal(profile.enabled,true);
  assert.ok(data.user.email_confirmed_at);
  console.log('PASS CIVIL captured SMTP signup and recovery, confirmed profile and old-password denial');
 };
 const {verifyCloudBrowser}=await import('./cloud-browser.mjs');
 await verifyCloudBrowser({url:url.origin,key:anon,owner,expert,other,admin:manager,ownerPassword:owner.password,otherPassword:freshPassword,adminPassword:manager.password,pending,invited,invitedToken,replacement,recoveryLink,verifyAdminChanges,verifyCaseMedia,inviteHandler,mailUser,readMailLink,verifyMailAccount});
 phase='browser-account-server-verification';
 const finalAccount=client(anon);
 await denied(finalAccount.auth.signInWithPassword({email:pending.email,password:pending.password}));
 await check(finalAccount.auth.signInWithPassword({email:pending.email,password:replacement}));
 assert.equal((await createCivilRepository(finalAccount).loadAccess(pending.id)).enabled,true);
 const invitedAccount=client(anon);
 await check(invitedAccount.auth.signInWithPassword({email:invited.email,password:invited.password}));
 const finalInvited=await createCivilRepository(invitedAccount).loadAccess(invited.id);
 assert.equal(finalInvited.role,'expert');assert.equal(finalInvited.enabled,true);
 console.log('PASS CIVIL independent browser account activation, recovered password and invited role verification');
 phase='invitation-claim-concurrency-quota';
 const createIntent=async()=>check(manager.c.rpc('civil_invite_create',{p_email:'quota-'+randomUUID()+'@example.test',p_role:'expert'}));
 const claimIntent=await createIntent();
 const jwt=(await check(manager.c.auth.getSession())).session.access_token;
 const results=await Promise.all([inviteService(jwt,claimIntent),inviteService(jwt,claimIntent)]);
 assert.deepEqual(results.map(x=>x.status).sort(),[202,409]);
 assert.equal(sent.length,2);
 for(let i=2;i<10;i++){const id=await createIntent();assert.equal((await inviteService(jwt,id)).status,202);}
 assert.equal(sent.length,10);
 const over=await createIntent();
 assert.equal((await inviteService(jwt,over)).status,429);
 assert.equal(sent.length,10);
 console.log('PASS CIVIL concurrent invitation claim and durable per-administrator quota; no external mail sent');
 phase='complete';
 console.log('PASS CIVIL isolated Supabase baseline acceptance; production HOLD remains');
}
try{await main();}
catch(e){console.error('FAIL CIVIL isolated Supabase baseline: phase='+phase+' code='+safeCode(e)+' '+diagnostic(e));process.exitCode=1;}
finally{
 for(const r of runtimes)r.dispose();
 for(const c of clients){try{await c.removeAllChannels();c.realtime.disconnect();}catch{}}
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {assertProjectRef,assertDedicatedTarget,assertNoForbiddenMarkers,assertDedicatedDatabase,postgresEnvironment}=require('../scripts/core/target-identity.cjs');
const {createAlertAdapter}=require('../scripts/core/alerts.cjs');
const {buildFirstAdminArgv}=require('../scripts/core/first-admin.cjs');

const REF='aaaaaaaaaaaaaaaaaaaa';
const DEDICATED=`https://${REF}.supabase.co`;

test('the dedicated CIVIL target identity is enforced before any hosted contact',()=>{
  assert.deepEqual(assertDedicatedTarget({url:DEDICATED,projectRef:REF}),{url:DEDICATED,projectRef:REF,localOnly:false});
  assert.deepEqual(assertDedicatedTarget({url:'http://127.0.0.1:54321',projectRef:REF,localOnly:true}),{url:'http://127.0.0.1:54321',projectRef:REF,localOnly:true});
  // Host/ref mismatch, plain HTTP, loopback in hosted mode, loopback marked
  // local-only against a remote host, credential-carrying and foreign hosts.
  assert.throws(()=>assertDedicatedTarget({url:'https://bbbbbbbbbbbbbbbbbbbb.supabase.co',projectRef:REF}),/project ref/);
  assert.throws(()=>assertDedicatedTarget({url:'http://x.supabase.co',projectRef:REF}),/HTTPS/);
  assert.throws(()=>assertDedicatedTarget({url:'http://127.0.0.1:54321',projectRef:REF}),/loopback/);
  assert.throws(()=>assertDedicatedTarget({url:'https://other.example.com',projectRef:REF,localOnly:true}),/loopback/);
  assert.throws(()=>assertDedicatedTarget({url:'https://user:pw@'+REF+'.supabase.co',projectRef:REF}),/credentials/);
  assert.throws(()=>assertDedicatedTarget({url:DEDICATED,projectRef:'no'}),/project ref/);
  assert.throws(()=>assertDedicatedTarget({url:'not a url',projectRef:REF}),/target URL/);
  assert.throws(()=>assertProjectRef('no'),/project ref/);
  assert.throws(()=>assertDedicatedTarget({url:'http://user:pw@127.0.0.1:54321',projectRef:REF,localOnly:true}),/credentials/);
  assert.throws(()=>assertDedicatedTarget({url:DEDICATED+'/storage/v1',projectRef:REF}),/origin/);
  assert.throws(()=>assertDedicatedTarget({url:DEDICATED+':8443',projectRef:REF}),/port/);
  assert.throws(()=>assertDedicatedTarget({url:'http://[::1]',projectRef:REF}),/loopback/);
});

test('Pure Function markers anywhere in CIVIL configuration stop the operation',()=>{
  const env={
    CIVIL_SUPABASE_URL:DEDICATED,
    CIVIL_TARGET_PROJECT_REF:REF,
    CIVIL_NOTE:'operator note with nothing forbidden',
    UNRELATED:'pure-function-host',
  };
  assert.deepEqual(assertNoForbiddenMarkers(env,['pure-function-host']),{checked:3});
  const poisoned={...env,CIVIL_NOTE:'mentions pure-function-host'};
  assert.throws(()=>assertNoForbiddenMarkers(poisoned,['other-marker','pure-function-host']),/forbidden marker/);
  // Non-CIVIL keys are never inspected; short markers are ignored entirely.
  assert.deepEqual(assertNoForbiddenMarkers(env,[]),{checked:0});
  assert.deepEqual(assertNoForbiddenMarkers(env,['abc']),{checked:0});
  const configured={...env,CIVIL_FORBIDDEN_TARGET_MARKERS:'pure-function-host'};
  assert.deepEqual(assertNoForbiddenMarkers(configured,configured.CIVIL_FORBIDDEN_TARGET_MARKERS),{checked:3});
  assert.throws(()=>assertNoForbiddenMarkers({...configured,CIVIL_NOTE:'pure-function-host'},configured.CIVIL_FORBIDDEN_TARGET_MARKERS),/forbidden marker/);
});

test('alert delivery is redacted, HTTPS-only and never retries',async()=>{
  const bodies=[];
  const fetch=async(url,init)=>{bodies.push({url:String(url),body:init.body});return {ok:true,status:200};};
  const sendAlert=createAlertAdapter({webhookUrl:'https://alerts.example.com/hook',fetch,timeoutMs:500});
  const delivery=await sendAlert({severity:'critical',checks:[
    {check:'backup-fresh',status:'fail',detail:'private detail'},
    {check:'restore-verified',status:'pass'},
  ]});
  assert.equal(delivery.delivered,true);
  assert.equal(bodies.length,1);
  const payload=JSON.parse(bodies[0].body);
  assert.equal(payload.service,'civil-operations');
  assert.deepEqual(payload.failing,[{check:'backup-fresh',status:'fail'}]);
  // No detail, no URL, no credential ever leaves the process.
  assert.equal(JSON.stringify(payload).includes('private detail'),false);
  // Healthy runs deliver nothing.
  assert.deepEqual(await sendAlert({checks:[{check:'service-health',status:'pass'}]}),{delivered:false,reason:'no failing checks'});
  assert.equal(bodies.length,1);
  // Plain HTTP, credential-bearing and unreachable webhooks report failure.
  assert.throws(()=>createAlertAdapter({webhookUrl:'http://alerts.example.com/hook',fetch}),/HTTPS/);
  assert.throws(()=>createAlertAdapter({webhookUrl:'https://user:pw@alerts.example.com/hook',fetch}),/credentials/);
  const unreachable=createAlertAdapter({webhookUrl:'https://alerts.example.com/hook',fetch:async()=>{throw Error('down');}});
  assert.deepEqual(await unreachable({checks:[{check:'backup-present',status:'fail'}]}),{delivered:false,reason:'webhook unreachable'});
});

test('the first-administrator wrapper builds a safe psql invocation and refuses anything else',()=>{
  const calls=[];
  let invocation;
  const argv=buildFirstAdminArgv({
    database:'civil_prod',host:'localhost',port:5432,username:'dba',
    file:'/opt/civil/server/db/bootstrap/first-admin.sql',
    email:'owner@example.com',
  },(command,args,opts)=>{calls.push([command,args]);invocation=opts;});
  assert.equal(argv.database,'civil_prod');
  assert.equal(argv.email,'owner@example.com');
  assert.equal(calls[0][0],'psql');
  const args=calls[0][1];
  // The email travels as a quoted psql variable, never inside SQL text.
  assert.deepEqual(args.slice(0,8),['-X','-q','-v','ON_ERROR_STOP=1','-v','admin_email=owner@example.com','--username','dba']);
  assert.ok(args.includes('--file'));
  assert.ok(args.includes('--single-transaction'));
  assert.deepEqual(args.slice(-2),['--file','-']);
  assert.equal(invocation.input,"select civil_private.civil_first_admin_bootstrap(:'admin_email');\n");
  assert.ok(!calls[0][1].join(' ').includes('owner@example.com\';'));
  // Refusals: bad email, unsafe SQL path, bad database name.
  assert.throws(()=>buildFirstAdminArgv({database:'civil_prod',file:'/x.sql',email:'not-an-email'},()=>{}),/email/);
  assert.throws(()=>buildFirstAdminArgv({database:'civil_prod',file:'a; rm b',email:'owner@example.com'},()=>{}),/path/);
  assert.throws(()=>buildFirstAdminArgv({database:'civil prod',file:'/x.sql',email:'owner@example.com'},()=>{}),/database/);
  assert.throws(()=>buildFirstAdminArgv({database:'civil_prod',file:'/x.sql',email:'a@b.io',port:99999},()=>{}),/port/);
});

test('operator database connections are explicit, project-bound and cannot be redirected by libpq environment',()=>{
 const target={projectRef:REF,host:'db.'+REF+'.supabase.co',port:5432,username:'postgres',database:'postgres'};
 assert.equal(assertDedicatedDatabase(target).host,target.host);
 assert.throws(()=>assertDedicatedDatabase({...target,host:'db.bbbbbbbbbbbbbbbbbbbb.supabase.co'}),/approved direct/);
 assert.throws(()=>assertDedicatedDatabase({...target,host:undefined}),/Explicit/);
 assert.throws(()=>assertDedicatedDatabase({...target,localOnly:true}),/loopback/);
 const env=postgresEnvironment({PGHOSTADDR:'10.0.0.1',PGSERVICE:'wrong',PGOPTIONS:'wrong',PGPASSWORD:'fixture',PGSSLMODE:'disable'});
 assert.equal(env.PGSSLMODE,'verify-full');assert.equal(env.PGPASSWORD,'fixture');
 for(const k of ['PGHOSTADDR','PGSERVICE','PGOPTIONS'])assert.equal(env[k],undefined);
 assert.equal(postgresEnvironment({PGPASSWORD:'source',CIVIL_DRILL_DB_PASSWORD:'restore'},{localOnly:true,restore:true}).PGPASSWORD,'restore');
});

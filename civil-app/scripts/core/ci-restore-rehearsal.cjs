'use strict';
// CI-only rehearsal on the disposable PostgreSQL service container.
// No URL, remote host, production password, or arbitrary database accepted.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {createBundle,recoverBundle}=require('./backup-bundle.cjs');
const container=process.env.DB_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!container||!/^[a-f0-9]{64}$/.test(container))throw Error('Disposable GitHub service container required');
const run=(args,options={})=>execFileSync('docker',['exec','-i',container,...args],{maxBuffer:32*1024*1024,...options});
const query=(db,sql)=>run(['psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db,'-c',sql],{encoding:'utf8'}).trim();
const source='civil_fixture',target='civil_restore_fixture';
const fingerprint=db=>query(db,`select jsonb_build_object(
 'users',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from auth.users t),
 'profiles',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.civil_profiles t),
 'skills',(select coalesce(jsonb_agg(to_jsonb(t) order by expert_id,category),'[]') from public.civil_expert_skills t),
 'cases',(select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') from public.civil_cases t),
 'members',(select coalesce(jsonb_agg(to_jsonb(t) order by case_id,expert_id),'[]') from public.civil_case_members t),
 'events',(select coalesce(jsonb_agg(to_jsonb(t) order by case_id,revision),'[]') from public.civil_case_events t)
)::text`);
const schema=db=>query(db,`select jsonb_build_object(
 'tables',(select jsonb_agg(jsonb_build_array(relname,relrowsecurity,relacl::text) order by relname) from pg_class where relnamespace='public'::regnamespace and relkind='r' and relname like 'civil_%'),
 'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p where tablename like 'civil_%'),
 'functions',(select jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),p.prosecdef,p.proconfig,p.proacl::text,pg_get_functiondef(p.oid)) order by n.nspname,p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='civil_private' or (n.nspname='public' and p.proname like 'civil_%'))
)::text`);
async function main(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'civil-db-restore-'));
 const file=n=>path.join(dir,n),passphrase=crypto.randomBytes(48).toString('hex');
 let created=false;
 try{
  const before=fingerprint(source),beforeSchema=schema(source);
  const dump=run(['pg_dump','-U','postgres','-d',source,'--format=custom']);
  assert.ok(dump.length>0);
  await fs.writeFile(file('db.dump'),dump,{mode:0o600});
  await fs.writeFile(file('storage.fixture'),crypto.randomBytes(65536),{mode:0o600});
  const identity={environment:'ci-civil',backupId:'postgres-fixture',passphrase};
  await createBundle({...identity,destination:file('encrypted'),components:{database:file('db.dump'),storage:file('storage.fixture')}});
  await recoverBundle({...identity,source:file('encrypted'),destination:file('recovered')});
  assert.deepEqual(await fs.readFile(file('recovered/storage')),await fs.readFile(file('storage.fixture')));
  run(['createdb','-U','postgres',target]);created=true;
  run(['pg_restore','-U','postgres','-d',target,'--exit-on-error','--single-transaction'],{input:await fs.readFile(file('recovered/database'))});
  assert.equal(fingerprint(target),before,'restored row values differ');
  assert.equal(schema(target),beforeSchema,'restored RLS, grants or function definitions differ');
  const denied=query(target,`set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false); select count(*) from public.civil_cases;`);
  assert.equal(denied.split('\n').at(-1),'0','cross-client policy failed after restore');
  assert.equal(fingerprint(source),before,'source modified');
  console.log('PASS CIVIL encrypted PostgreSQL backup and isolated restore: six table datasets, RLS/grants/functions, cross-client denial, synthetic file bytes; source unchanged');
 }finally{
  try{if(created)run(['dropdb','-U','postgres',target]);}
  finally{await fs.rm(dir,{recursive:true,force:true});}
 }
}
main().catch(()=>{console.error('FAIL CIVIL isolated backup/restore acceptance');process.exitCode=1;});

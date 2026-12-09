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
// Include every application-owned relation, not a hard-coded list that can
// silently omit newly integrated message/invitation tables. Fixture only.
const tables=db=>JSON.parse(query(db,`select coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.relname,format('%I.%I',n.nspname,c.relname)) order by n.nspname,c.relname),'[]')::text
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where c.relkind in ('r','p') and (n.nspname in ('auth','civil_private','storage') or (n.nspname='public' and (left(c.relname,6)='civil_' or c.relname='fixture_marker')))`));
const fingerprint=db=>Object.fromEntries(tables(db).map(([namespace,name,qualified])=>{
 // Identifiers are quoted by PostgreSQL's format(), not concatenated from
 // user input. Do not print row data or SQL dump content into CI logs.
 const rows=query(db,`select coalesce(jsonb_agg(v order by v::text collate "C"),'[]')::text from (select to_jsonb(t) v from ${qualified} t) q`);
 return [namespace+'.'+name,crypto.createHash('sha256').update(rows).digest('hex')];
}));
const schema=db=>JSON.parse(query(db,`with rel as (
 select c.oid,n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.relacl,c.relowner
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where c.relkind in ('r','p') and (n.nspname in ('auth','civil_private','storage') or (n.nspname='public' and (left(c.relname,6)='civil_' or c.relname='fixture_marker')))
)
select jsonb_build_object(
 'tables',(select jsonb_agg(jsonb_build_array(nspname,relname,relkind,relrowsecurity,relforcerowsecurity,relowner,(select coalesce(jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable) order by a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]') from aclexplode(nullif(coalesce(relacl,acldefault('r',relowner)),'{}'::aclitem[])) a)) order by nspname,relname) from rel),
 'columns',(select jsonb_agg(jsonb_build_array(r.nspname,r.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid),(select coalesce(jsonb_agg(jsonb_build_array(g.grantor,g.grantee,g.privilege_type,g.is_grantable) order by g.grantor,g.grantee,g.privilege_type,g.is_grantable),'[]') from aclexplode(nullif(a.attacl,'{}'::aclitem[])) g)) order by r.nspname,r.relname,a.attnum) from rel r join pg_attribute a on a.attrelid=r.oid and a.attnum>0 and not a.attisdropped left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum),
 'constraints',(select jsonb_agg(jsonb_build_array(r.nspname,r.relname,c.conname,c.convalidated,pg_get_constraintdef(c.oid)) order by r.nspname,r.relname,c.conname) from rel r join pg_constraint c on c.conrelid=r.oid),
 'indexes',(select jsonb_agg(jsonb_build_array(r.nspname,r.relname,i.relname,pg_get_indexdef(i.oid)) order by r.nspname,r.relname,i.relname) from rel r join pg_index x on x.indrelid=r.oid join pg_class i on i.oid=x.indexrelid),
 'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p join rel r on p.schemaname=r.nspname and p.tablename=r.relname),
 'triggers',(select jsonb_agg(jsonb_build_array(r.nspname,r.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid)) order by r.nspname,r.relname,t.tgname) from rel r join pg_trigger t on t.tgrelid=r.oid and not t.tgisinternal),
 'functions',(select jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),p.prosecdef,p.proconfig,p.proowner,(select coalesce(jsonb_agg(jsonb_build_array(a.grantor,a.grantee,a.privilege_type,a.is_grantable) order by a.grantor,a.grantee,a.privilege_type,a.is_grantable),'[]') from aclexplode(nullif(coalesce(p.proacl,acldefault('f',p.proowner)),'{}'::aclitem[])) a),pg_get_functiondef(p.oid)) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind in ('f','p') and (n.nspname='civil_private' or (n.nspname='public' and left(p.proname,6)='civil_') or n.nspname='auth')),
 'publication',(select jsonb_agg(to_jsonb(p) order by pubname,schemaname,tablename) from pg_publication_tables p join rel r on p.schemaname=r.nspname and p.tablename=r.relname)
)::text`));
// Compare semantic ACL entries, including ownership, not incidental ACL array order.
// Report only fixed diagnostic phases or schema section names, never row contents.
let phase='initialization';
function compareInventory(actual,expected,label){
 const keys=[...new Set([...Object.keys(actual),...Object.keys(expected)])];
 const different=keys.filter(k=>JSON.stringify(actual[k])!==JSON.stringify(expected[k]));
 if(different.length){
  console.error('CIVIL restore '+label+' mismatch in '+different.map(k=>/^[a-zA-Z0-9_.-]+$/.test(k)?k:'invalid-key').join(', '));
  throw Error('inventory_mismatch');
 }
}
async function main(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'civil-db-restore-'));
 const file=n=>path.join(dir,n),passphrase=crypto.randomBytes(48).toString('hex');
 let created=false;
 try{
  phase='acl-normalization-preflight';
  const aclCheck=query(source,`select jsonb_build_array(
    (select count(*) from aclexplode(nullif('{}'::aclitem[],'{}'::aclitem[]))),
    (select count(*) from aclexplode(nullif(null::aclitem[],'{}'::aclitem[]))),
    (select count(*) from aclexplode(nullif(acldefault('r',(select oid from pg_roles where rolname=current_user)),'{}'::aclitem[]))),
    (select count(*) from aclexplode(nullif(acldefault('f',(select oid from pg_roles where rolname=current_user)),'{}'::aclitem[])))
  )::text`);
  const [emptyAcl,missingAcl,tableDefault,functionDefault]=JSON.parse(aclCheck);
  assert.ok(emptyAcl===0&&missingAcl===0&&tableDefault>0&&functionDefault>0,'ACL normalization must preserve default grants and accept empty ACLs');
  console.log('PASS CIVIL ACL normalization preflight: empty, absent and default grants');
  phase='source-inventory';
  const before=fingerprint(source),beforeSchema=schema(source);
  assert.ok(Object.keys(before).length>=6,'missing foundation relations');
  phase='database-dump';
  const dump=run(['pg_dump','-U','postgres','-d',source,'--format=custom']);
  assert.ok(dump.length>0);
  await fs.writeFile(file('db.dump'),dump,{mode:0o600});
  await fs.writeFile(file('storage.fixture'),crypto.randomBytes(65536),{mode:0o600});
  const identity={environment:'ci-civil',backupId:'postgres-fixture',passphrase};
  phase='encrypt-bundle';
  await createBundle({...identity,destination:file('encrypted'),components:{database:file('db.dump'),storage:file('storage.fixture')}});
  phase='verify-decrypt-bundle';
  await recoverBundle({...identity,source:file('encrypted'),destination:file('recovered')});
  assert.deepEqual(await fs.readFile(file('recovered/storage')),await fs.readFile(file('storage.fixture')));
  phase='create-isolated-target';
  run(['createdb','-U','postgres',target]);created=true;
  phase='restore-database';
  run(['pg_restore','-U','postgres','-d',target,'--exit-on-error','--single-transaction'],{input:await fs.readFile(file('recovered/database'))});
  phase='compare-restored-row-inventory';
  compareInventory(fingerprint(target),before,'rows');
  phase='compare-restored-schema-inventory';
  compareInventory(schema(target),beforeSchema,'schema');
  phase='check-restored-authorization';
  const denied=query(target,`set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false); select count(*) from public.civil_cases where client_id is distinct from auth.uid();`);
  assert.equal(denied.split('\n').at(-1),'0','cross-client policy failed after restore');
  phase='check-source-unchanged';
  compareInventory(fingerprint(source),before,'source rows');
  compareInventory(schema(source),beforeSchema,'source schema');
  console.log('PASS CIVIL encrypted PostgreSQL backup and isolated restore: '+Object.keys(before).length+' table datasets; schema, constraints, indexes, RLS, grants, triggers, functions, publication membership, cross-client denial, synthetic file bytes; source unchanged');
 }finally{
  try{if(created)run(['dropdb','-U','postgres',target]);}
  finally{await fs.rm(dir,{recursive:true,force:true});}
 }
}
main().catch(error=>{const code=typeof error?.status==='number'?'command-exit-'+error.status:typeof error?.code==='string'&&/^[A-Z0-9_]+$/.test(error.code)?error.code:'check-failed';console.error('FAIL CIVIL isolated backup/restore acceptance: phase='+phase+' code='+code);process.exitCode=1;});

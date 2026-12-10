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
const {packStorage}=require('./backup-storage.cjs');
const drill=require('./restore-drill.cjs');
const {scanPoints,computeBundleDigest,VERIFIED_FORMAT}=require('./backup-rotate.cjs');
const {evaluateFacts}=require('./monitor.cjs');
const container=process.env.DB_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!container||!/^[a-f0-9]{64}$/.test(container))throw Error('Disposable GitHub service container required');
const run=(args,options={})=>execFileSync('docker',['exec','-i',container,...args],{maxBuffer:32*1024*1024,...options});
const query=(db,sql)=>run(['psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db,'-c',sql],{encoding:'utf8'}).trim();
const source='civil_fixture',target='civil_restore_fixture';
// Real object files and bucket-style paths (fixture content) exercise the
// actual Storage pack/unpack path; owner identifiers come from the fixture
// database so the consistency check is meaningful, not decorative.
let objectPaths=[
 'case/00000000-0000-4000-8000-000000000001/photo.bin',
 'case/00000000-0000-4000-8000-000000000001/notes.txt',
 'avatar/00000000-0000-4000-8000-000000000002/avatar.bin',
];
// Report only fixed diagnostic phases or schema section names, never row contents.
let phase='initialization';
async function main(){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'civil-db-restore-'));
 const file=n=>path.join(dir,n),passphrase=crypto.randomBytes(48).toString('hex');
 // A current-dated recovery point keeps the monitoring freshness check meaningful.
 const bundleName='civil-backup-'+new Date().toISOString().slice(0,19).replace(/[-:]/g,'')+'Z-postgres-fixture';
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
  const before=drill.fingerprint(query,source),beforeSchema=drill.schema(query,source);
  assert.ok(Object.keys(before).length>=6,'missing foundation relations');
  const caseIds=JSON.parse(query(source,`select coalesce(jsonb_agg(id::text order by id),'[]')::text from public.civil_cases`));
  const profileIds=JSON.parse(query(source,`select coalesce(jsonb_agg(id::text order by id),'[]')::text from public.civil_profiles`));
  if(caseIds.length&&profileIds.length)objectPaths=[
   'case/'+caseIds[0]+'/photo.bin',
   'case/'+caseIds[0]+'/notes.txt',
   'avatar/'+profileIds[0]+'/avatar.bin',
  ];
  phase='database-dump';
  const dump=run(['pg_dump','-U','postgres','-d',source,'--format=custom']);
  assert.ok(dump.length>0);
  await fs.writeFile(file('db.dump'),dump,{mode:0o600});
  phase='storage-pack';
  const storageDir=file('storage-source');
  for(const rel of objectPaths){
    await fs.mkdir(path.dirname(path.join(storageDir,rel)),{recursive:true,mode:0o700});
    await fs.writeFile(path.join(storageDir,rel),rel.endsWith('.txt')?Buffer.from('synthetic case note'):crypto.randomBytes(40960),{mode:0o600});
  }
  await packStorage(storageDir,file('storage.packed'));
  const identity={environment:'ci-civil',backupId:'postgres-fixture',passphrase};
  phase='encrypt-bundle';
  await fs.mkdir(file('backups'),{mode:0o700});
  await createBundle({...identity,destination:file('backups/'+bundleName),components:{database:file('db.dump'),storage:file('storage.packed')}});
  phase='verify-decrypt-bundle';
  await recoverBundle({...identity,source:file('backups/'+bundleName),destination:file('recovered')});
  phase='create-isolated-target';
  run(['createdb','-U','postgres',target]);created=true;
  phase='restore-database';
  run(['pg_restore','-U','postgres','-d',target,'--exit-on-error','--single-transaction'],{input:await fs.readFile(file('recovered/database'))});
  phase='compare-restored-row-inventory';
  drill.compareInventory(drill.fingerprint(query,target),before,'rows');
  phase='compare-restored-schema-inventory';
  drill.compareInventory(drill.schema(query,target),beforeSchema,'schema');
  phase='check-restored-authorization';
  assert.equal(drill.checkAuthorization(query,target),'cross-account denial verified');
  phase='verify-storage-objects';
  await drill.verifyStorageComponent(file('recovered/storage'),file('storage-restored'),{expectedPaths:objectPaths});
  for(const rel of objectPaths)assert.deepEqual(await fs.readFile(path.join(file('storage-restored'),rel)),await fs.readFile(path.join(storageDir,rel)));
  drill.verifyStorageConsistency({paths:objectPaths,caseIds,profileIds});
  phase='check-source-unchanged';
  drill.compareInventory(drill.fingerprint(query,source),before,'source rows');
  drill.compareInventory(drill.schema(query,source),beforeSchema,'source schema');
  phase='restore-verification-record';
  await fs.writeFile(file('backups/'+bundleName+'/restore-verified.json'),JSON.stringify({format:VERIFIED_FORMAT,backupId:'postgres-fixture',verdict:'pass',verifiedAt:new Date().toISOString(),bundleDigest:await computeBundleDigest(file('backups/'+bundleName))}),{mode:0o600,flag:'wx'});
  phase='monitor-facts';
  const checks=evaluateFacts({points:await scanPoints(file('backups')),now:Date.now(),rpoMs:3600000,service:{healthy:true}});
  assert.ok(checks.every(c=>c.status==='pass'),checks.map(c=>c.check+':'+c.status).join(','));
  console.log('PASS CIVIL encrypted PostgreSQL backup and isolated restore: '+Object.keys(before).length+' table datasets; schema, constraints, indexes, RLS, grants, triggers, functions, publication membership, cross-client denial, real Storage object paths/bytes/hashes restored in isolation, retention verification record, monitoring facts; source unchanged');
 }finally{
  try{if(created)run(['dropdb','-U','postgres',target]);}
  finally{await fs.rm(dir,{recursive:true,force:true});}
 }
}
main().catch(error=>{
  const code=typeof error?.status==='number'?'command-exit-'+error.status:typeof error?.code==='string'&&/^[A-Z0-9_]+$/.test(error.code)?error.code:'check-failed';
  // Print a sanitized root-cause message: printable ASCII only, no row data.
  const message=typeof error?.message==='string'&&/^[\x20-\x7E]{1,200}$/.test(error.message)?' message="'+error.message+'"':'';
  console.error('FAIL CIVIL isolated backup/restore acceptance: phase='+phase+' code='+code+message);
  process.exitCode=1;
});

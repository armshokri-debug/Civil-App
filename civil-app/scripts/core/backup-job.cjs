'use strict';
// One encrypted CIVIL recovery point: a restricted pg_dump of the CIVIL
// database, a real Storage export (directory or the live authenticated
// bucket), the authenticated bundle, an isolated restore drill whose pass
// writes a digest-bound verification record, then retention. A failed or
// interrupted drill is recorded on the bundle and retention keeps every
// valid point. Never overwrites an existing recovery point; never accepts a
// password, key or URL as a command argument.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createBundle,recoverBundle}=require('./backup-bundle.cjs');
const {packStorage,unpackStorage}=require('./backup-storage.cjs');
const {applyRetention,computeBundleDigest,markRecoveryFailure}=require('./backup-rotate.cjs');
const drill=require('./restore-drill.cjs');
const {assertDedicatedTarget,assertNoForbiddenMarkers,assertDedicatedDatabase,postgresEnvironment}=require('./target-identity.cjs');
const {createStorageClient,exportBucketToDirectory}=require('./storage-export.cjs');

const ID=/^[A-Za-z0-9_-]{1,40}$/;
const DB_ROLE=/^[A-Za-z0-9_]{1,63}$/;
const DRILL_DB=/^civil_drill_[0-9]{14}$/;
const HOSTNAME=/^(localhost|[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*)$/i;
const VERIFIED_FORMAT='CIVIL-RESTORE-VERIFIED-1';

function validateDatabaseTarget({database,host,port,username}={}){
  if(typeof database!=='string'||!DB_ROLE.test(database))throw Error('Invalid database name');
  if(host!==undefined&&(typeof host!=='string'||!HOSTNAME.test(host)))throw Error('Invalid database host');
  if(port!==undefined&&(!Number.isInteger(port)||port<1||port>65535))throw Error('Invalid database port');
  if(username!==undefined&&(typeof username!=='string'||!DB_ROLE.test(username)))throw Error('Invalid database user');
  return {database,host,port,username};
}

// Connection passwords are supplied through the operator's environment
// (PGPASSWORD or a .pgpass file), never through argv, the bundle or logs.
function runDatabaseDump({output,database,host,port,username,localOnly=false},exec=execFileSync){
  validateDatabaseTarget({database,host,port,username});
  const argv=['--format=custom','--file',output];
  if(username!==undefined)argv.push('--username',username);
  if(host!==undefined)argv.push('--host',host);
  if(port!==undefined)argv.push('--port',String(port));
  argv.push(database);
  exec('pg_dump',argv,{stdio:['ignore','ignore','pipe'],env:postgresEnvironment(process.env,{localOnly}),timeout:3600000});
  return output;
}

function utcStamp(date){
  const iso=new Date(date).toISOString();
  const stamp=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(iso);
  if(!stamp)throw Error('Unreadable backup timestamp');
  return stamp[1].replaceAll('-','')+'T'+stamp[2]+stamp[3]+stamp[4]+'Z';
}

// The operator drill must use an independently provisioned disposable
// PostgreSQL cluster on loopback. Compare system identifiers before any
// create/restore/drop operation; a different database on the source cluster
// is not isolation. Unreadable identity fails closed.
function validateDrillTarget(source,restoreTarget){
  validateDatabaseTarget(source);
  if(!source.host||!source.port||!source.username)throw Error('Explicit source connection required for restore drill');
  if(!restoreTarget||restoreTarget.host!=='127.0.0.1'||!restoreTarget.port||!restoreTarget.username)throw Error('Explicit isolated loopback restore target required');
  validateDatabaseTarget({...restoreTarget,database:'postgres'});
  if(['127.0.0.1','localhost'].includes(source.host)&&source.port===restoreTarget.port)throw Error('Restore target must not be the source endpoint');
}
async function operatorDrill({dumpFile,packedFile,database,host,port,username,restoreTarget},exec=execFileSync){
  const source={database,host,port,username};
  validateDrillTarget(source,restoreTarget);
  const target='civil_drill_'+utcStamp(Date.now()).replace(/\D/g,'').slice(0,14);
  if(!DRILL_DB.test(target))throw Error('Invalid drill database name');
  const conn=config=>['--username',config.username,'--host',config.host,'--port',String(config.port)];
  // Never allow libpq service/host-address variables to silently redirect
  // either connection. Keep source and restore passwords separate.
  const sourceEnv=postgresEnvironment(process.env,{localOnly:['localhost','127.0.0.1'].includes(source.host)});
  const restoreEnv=postgresEnvironment(process.env,{localOnly:true,restore:true});
  const sql=(config,env,db,query)=>exec('psql',['-X','-qAt','-v','ON_ERROR_STOP=1',...conn(config),'--dbname',db,'--command',query],{encoding:'utf8',env}).trim();
  const idQuery='select system_identifier::text from pg_control_system()';
  const sourceId=sql(source,sourceEnv,database,idQuery);
  const restoreId=sql(restoreTarget,restoreEnv,'postgres',idQuery);
  if(!/^\d+$/.test(sourceId)||!/^\d+$/.test(restoreId)||sourceId===restoreId)throw Error('Restore cluster identity is not independently verified');
  const before=drill.fingerprint((db,q)=>sql(source,sourceEnv,db,q),database);
  const beforeSchema=drill.schema((db,q)=>sql(source,sourceEnv,db,q),database);
  const restored=(db,q)=>sql(restoreTarget,restoreEnv,db,q);
  let created=false;
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'civil-drill-storage-'));
  const opts={stdio:['ignore','ignore','pipe'],env:restoreEnv};
  try{
    exec('createdb',[...conn(restoreTarget),'--maintenance-db=postgres',target],opts);
    created=true;
    exec('pg_restore',[...conn(restoreTarget),'--dbname',target,'--exit-on-error','--single-transaction',dumpFile],opts);
    drill.compareInventory(drill.fingerprint(restored,target),before,'rows');
    drill.compareInventory(drill.schema(restored,target),beforeSchema,'schema');
    drill.checkAuthorization(restored,target);
    const unpacked=await unpackStorage(packedFile,path.join(temp,'objects'),{});
    drill.compareInventory(drill.fingerprint((db,q)=>sql(source,sourceEnv,db,q),database),before,'source rows');
    drill.compareInventory(drill.schema((db,q)=>sql(source,sourceEnv,db,q),database),beforeSchema,'source schema');
    return {verdict:'pass',objects:unpacked.objects};
  }finally{
    try{if(created)exec('dropdb',[...conn(restoreTarget),'--maintenance-db=postgres',target],opts);}
    finally{await fs.rm(temp,{recursive:true,force:true});}
  }
}

async function runBackupCycle({
  environment,backupId,passphrase,backupsParent,storageSourceDir,storageExport=undefined,
  databaseDump,drill=undefined,maxKeep=7,now=Date.now(),
}){
  if(!ID.test(environment)||!ID.test(backupId))throw Error('Invalid CIVIL backup identity');
  if(typeof passphrase!=='string'||passphrase.length<32)throw Error('Backup passphrase must be at least 32 characters.');
  if(!Number.isSafeInteger(maxKeep)||maxKeep<1)throw Error('Retention must keep at least one recovery point');
  if(!databaseDump)throw Error('Database dump required');
  if(storageSourceDir===undefined&&storageExport===undefined)throw Error('Storage export required');
  const parent=path.resolve(backupsParent);
  const name='civil-backup-'+utcStamp(now)+'-'+backupId;
  const destination=path.join(parent,name);
  // Serialize backup publication and retention on one approved recovery directory.
  const lock=path.join(parent,'.civil-backup.lock');
  try{await fs.mkdir(lock,{mode:0o700});}catch(error){if(error.code==='EEXIST')throw Error('CIVIL backup cycle already active or interrupted; operator review required');throw error;}
  try{
  const work=await fs.mkdtemp(path.join(parent,'.civil-job-'));
  let verifiedRecord=null;
  try{
    const packed=path.join(work,'storage.packed');
    if(storageExport!==undefined){
      if(storageSourceDir!==undefined)throw Error('Choose one storage export source');
      const {url,projectRef,serviceKey,bucket,fetch:fetchImpl=undefined,localOnly=false}=storageExport;
      const target=assertDedicatedTarget({url,projectRef,localOnly});
      const client=createStorageClient({url:target.url,key:serviceKey,bucket,...(fetchImpl?{fetch:fetchImpl}:{})});
      const staging=await fs.mkdtemp(path.join(work,'.civil-storage-'));
      await fs.chmod(staging,0o700);
      await exportBucketToDirectory(client,{stagingDir:staging});
      await packStorage(staging,packed);
      await fs.rm(staging,{recursive:true,force:true});
    }else{
      await packStorage(storageSourceDir,packed);
    }
    const dump=path.join(work,'database.dump');
    if(typeof databaseDump.toFile==='function')await databaseDump.toFile(dump);
    else if(databaseDump.run)await databaseDump.run(dump);
    else runDatabaseDump({...databaseDump,output:dump});
    await createBundle({destination,environment,backupId,passphrase,components:{database:dump,storage:packed}});
    if(drill){
      try{
        const recovered=path.join(work,'recovered');
        await recoverBundle({source:destination,destination:recovered,environment,backupId,passphrase});
        const result=await drill({recoveredDir:recovered,bundleDir:destination});
        if(!result||result.verdict!=='pass')throw Error('Restore drill did not pass');
        verifiedRecord={
          format:VERIFIED_FORMAT,backupId,verdict:'pass',
          verifiedAt:new Date().toISOString(),
          bundleDigest:await computeBundleDigest(destination),
          objects:Number.isSafeInteger(result.objects)?result.objects:undefined,
        };
        await fs.writeFile(path.join(destination,'restore-verified.json'),JSON.stringify(verifiedRecord),{mode:0o600,flag:'wx'});
      }catch(error){
        // A failed or interrupted recovery must never unblock retention.
        await markRecoveryFailure(destination,{reason:'drill failed'}).catch(()=>{});
        throw error;
      }
    }
  }finally{await fs.rm(work,{recursive:true,force:true});}
  const retention=await applyRetention(parent,{maxKeep});
  return {bundle:name,record:verifiedRecord,retention};
  }finally{await fs.rmdir(lock);}
}

// Operator entry point. Configuration comes from the environment only; no
// secret is ever accepted from a command argument or written to a log.
// CIVIL_BACKUP_ENVIRONMENT, CIVIL_BACKUP_ID, CIVIL_BACKUP_PASSPHRASE (>=32
// characters), CIVIL_BACKUP_PARENT, CIVIL_BACKUP_DB and either
// CIVIL_BACKUP_STORAGE_DIR or CIVIL_BACKUP_STORAGE_MODE=supabase with
// CIVIL_SUPABASE_URL, CIVIL_SUPABASE_SERVICE_KEY, CIVIL_TARGET_PROJECT_REF.
// Optional: CIVIL_BACKUP_DB_HOST/PORT/USER, CIVIL_BACKUP_MAX_KEEP,
// CIVIL_BACKUP_DRILL=1, CIVIL_FORBIDDEN_TARGET_MARKERS. Password via
// PGPASSWORD. An operator drill also requires CIVIL_DRILL_DB_HOST=127.0.0.1,
// CIVIL_DRILL_DB_PORT, CIVIL_DRILL_DB_USER and separate CIVIL_DRILL_DB_PASSWORD.
// The service key is used only through the environment.
if(require.main===module){
  const e=process.env;
  const required=['CIVIL_BACKUP_ENVIRONMENT','CIVIL_BACKUP_ID','CIVIL_BACKUP_PASSPHRASE','CIVIL_BACKUP_PARENT','CIVIL_BACKUP_DB'];
  try{
    assertNoForbiddenMarkers(e,e.CIVIL_FORBIDDEN_TARGET_MARKERS);
    for(const key of required)if(!e[key])throw Error('Missing '+key);
    const localOnly=e.CIVIL_LOCAL_ONLY==='1';
    const dbTarget=assertDedicatedDatabase({projectRef:e.CIVIL_TARGET_PROJECT_REF,host:e.CIVIL_BACKUP_DB_HOST,port:Number(e.CIVIL_BACKUP_DB_PORT),username:e.CIVIL_BACKUP_DB_USER,database:e.CIVIL_BACKUP_DB,localOnly});
    const supabaseMode=e.CIVIL_BACKUP_STORAGE_MODE==='supabase';
    if(!localOnly&&!supabaseMode)throw Error('Hosted recovery requires the direct CIVIL Storage export');
    if(!supabaseMode&&!e.CIVIL_BACKUP_STORAGE_DIR)throw Error('Missing CIVIL_BACKUP_STORAGE_DIR');
    let storageExport;
    if(supabaseMode){
      if(!e.CIVIL_SUPABASE_URL||!e.CIVIL_SUPABASE_SERVICE_KEY||!e.CIVIL_TARGET_PROJECT_REF)throw Error('Supabase storage export needs CIVIL_SUPABASE_URL, CIVIL_SUPABASE_SERVICE_KEY and CIVIL_TARGET_PROJECT_REF');
      storageExport={url:e.CIVIL_SUPABASE_URL,projectRef:e.CIVIL_TARGET_PROJECT_REF,serviceKey:e.CIVIL_SUPABASE_SERVICE_KEY,localOnly:e.CIVIL_LOCAL_ONLY==='1'};
    }
    const restoreTarget={host:e.CIVIL_DRILL_DB_HOST,port:Number(e.CIVIL_DRILL_DB_PORT),username:e.CIVIL_DRILL_DB_USER};
    if(e.CIVIL_BACKUP_DRILL==='1')validateDrillTarget({database:e.CIVIL_BACKUP_DB,host:e.CIVIL_BACKUP_DB_HOST,port:Number(e.CIVIL_BACKUP_DB_PORT),username:e.CIVIL_BACKUP_DB_USER},restoreTarget);
    const result=runBackupCycle({
      environment:e.CIVIL_BACKUP_ENVIRONMENT,
      backupId:e.CIVIL_BACKUP_ID,
      passphrase:e.CIVIL_BACKUP_PASSPHRASE,
      backupsParent:e.CIVIL_BACKUP_PARENT,
      ...(supabaseMode?{storageExport}:{storageSourceDir:e.CIVIL_BACKUP_STORAGE_DIR}),
      databaseDump:dbTarget,
      maxKeep:e.CIVIL_BACKUP_MAX_KEEP?Number(e.CIVIL_BACKUP_MAX_KEEP):7,
      ...(e.CIVIL_BACKUP_DRILL==='1'?{drill:({recoveredDir})=>operatorDrill({dumpFile:path.join(recoveredDir,'database'),packedFile:path.join(recoveredDir,'storage'),database:e.CIVIL_BACKUP_DB,host:e.CIVIL_BACKUP_DB_HOST,port:e.CIVIL_BACKUP_DB_PORT?Number(e.CIVIL_BACKUP_DB_PORT):undefined,username:e.CIVIL_BACKUP_DB_USER,restoreTarget})}:{})
    }).then(summary=>{
      // Redacted summary: identities and counts only.
      console.log(JSON.stringify({bundle:summary.bundle,record:summary.record?'verified':'pending-isolated-restore',pruned:summary.retention.pruned.length,blocked:summary.retention.blocked.length}));
    });
    result.catch(error=>{console.error('CIVIL backup cycle failed');process.exitCode=1;});
  }catch(error){console.error('CIVIL backup cycle failed');process.exitCode=1;}
}

module.exports={runBackupCycle,runDatabaseDump,operatorDrill,validateDatabaseTarget,validateDrillTarget,utcStamp};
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
const {assertDedicatedTarget,assertNoForbiddenMarkers}=require('./target-identity.cjs');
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
function runDatabaseDump({output,database,host,port,username},exec=execFileSync){
  validateDatabaseTarget({database,host,port,username});
  const argv=['--format=custom','--file',output];
  if(username!==undefined)argv.push('--username',username);
  if(host!==undefined)argv.push('--host',host);
  if(port!==undefined)argv.push('--port',String(port));
  argv.push(database);
  exec('pg_dump',argv,{stdio:['ignore','ignore','pipe']});
  return output;
}

function utcStamp(date){
  const iso=new Date(date).toISOString();
  const stamp=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})/.exec(iso);
  if(!stamp)throw Error('Unreadable backup timestamp');
  return stamp[1].replaceAll('-','')+'T'+stamp[2]+stamp[3]+stamp[4]+'Z';
}

// The operator restore drill: restores the recovered dump into a disposable
// drill database on the same instance, compares full row and authorization
// inventories against the source, proves cross-account denial, unpacks the
// recovered Storage pack in isolation, and always drops the drill database.
// Connection identity comes from the validated target; secrets never enter
// argv. The source database is only ever read.
async function operatorDrill({dumpFile,packedFile,database,host,port,username},exec=execFileSync){
  validateDatabaseTarget({database,host,port,username});
  const target='civil_drill_'+utcStamp(Date.now()).replace(/\D/g,'').slice(0,14);
  if(!DRILL_DB.test(target))throw Error('Invalid drill database name');
  const conn=[];
  if(username!==undefined)conn.push('--username',username);
  if(host!==undefined)conn.push('--host',host);
  if(port!==undefined)conn.push('--port',String(port));
  const psql=(db,sql)=>exec('psql',['-X','-qAt','-v','ON_ERROR_STOP=1',...conn,'--dbname',db,'--command',sql],{encoding:'utf8'}).trim();
  let created=false;
  try{
    exec('createdb',[...conn,'--dbname',target],{stdio:['ignore','ignore','pipe']});
    created=true;
    exec('pg_restore',[...conn,'--dbname',target,'--exit-on-error','--single-transaction',dumpFile],{stdio:['ignore','ignore','pipe']});
    const before=drill.fingerprint(psql,database),beforeSchema=drill.schema(psql,database);
    drill.compareInventory(drill.fingerprint(psql,target),before,'rows');
    drill.compareInventory(drill.schema(psql,target),beforeSchema,'schema');
    drill.checkAuthorization(psql,target);
    const isolated=path.join(os.tmpdir(),'civil-drill-storage-'+utcStamp(Date.now()).replace(/\D/g,''));
    const unpacked=await unpackStorage(packedFile,isolated,{});
    drill.compareInventory(drill.fingerprint(psql,database),before,'source rows');
    return {verdict:'pass',objects:unpacked.objects};
  }finally{
    if(created)exec('dropdb',[...conn,'--dbname',target],{stdio:['ignore','ignore','pipe']});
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
          verifiedAt:new Date(now).toISOString(),
          bundleDigest:await computeBundleDigest(destination),
          objects:Number.isSafeInteger(result.objects)?result.objects:undefined,
        };
        await fs.writeFile(path.join(destination,'restore-verified.json'),JSON.stringify(verifiedRecord),{mode:0o600,flag:'wx'});
      }catch(error){
        // A failed or interrupted recovery must never unblock retention.
        await markRecoveryFailure(destination,{reason:error?.message||'drill failed'}).catch(()=>{});
        throw error;
      }
    }
  }finally{await fs.rm(work,{recursive:true,force:true});}
  const retention=await applyRetention(parent,{maxKeep});
  return {bundle:name,record:verifiedRecord,retention};
}

// Operator entry point. Configuration comes from the environment only; no
// secret is ever accepted from a command argument or written to a log.
// CIVIL_BACKUP_ENVIRONMENT, CIVIL_BACKUP_ID, CIVIL_BACKUP_PASSPHRASE (>=32
// characters), CIVIL_BACKUP_PARENT, CIVIL_BACKUP_DB and either
// CIVIL_BACKUP_STORAGE_DIR or CIVIL_BACKUP_STORAGE_MODE=supabase with
// CIVIL_SUPABASE_URL, CIVIL_SUPABASE_SERVICE_KEY, CIVIL_TARGET_PROJECT_REF.
// Optional: CIVIL_BACKUP_DB_HOST/PORT/USER, CIVIL_BACKUP_MAX_KEEP,
// CIVIL_BACKUP_DRILL=1, CIVIL_FORBIDDEN_TARGET_MARKERS. Password via
// PGPASSWORD. The service key is used only through the environment.
if(require.main===module){
  const e=process.env;
  const required=['CIVIL_BACKUP_ENVIRONMENT','CIVIL_BACKUP_ID','CIVIL_BACKUP_PASSPHRASE','CIVIL_BACKUP_PARENT','CIVIL_BACKUP_DB'];
  try{
    assertNoForbiddenMarkers(e,e.CIVIL_FORBIDDEN_TARGET_MARKERS);
    for(const key of required)if(!e[key])throw Error('Missing '+key);
    const supabaseMode=e.CIVIL_BACKUP_STORAGE_MODE==='supabase';
    if(!supabaseMode&&!e.CIVIL_BACKUP_STORAGE_DIR)throw Error('Missing CIVIL_BACKUP_STORAGE_DIR');
    let storageExport;
    if(supabaseMode){
      if(!e.CIVIL_SUPABASE_URL||!e.CIVIL_SUPABASE_SERVICE_KEY||!e.CIVIL_TARGET_PROJECT_REF)throw Error('Supabase storage export needs CIVIL_SUPABASE_URL, CIVIL_SUPABASE_SERVICE_KEY and CIVIL_TARGET_PROJECT_REF');
      storageExport={url:e.CIVIL_SUPABASE_URL,projectRef:e.CIVIL_TARGET_PROJECT_REF,serviceKey:e.CIVIL_SUPABASE_SERVICE_KEY,localOnly:e.CIVIL_LOCAL_ONLY==='1'};
    }
    const result=runBackupCycle({
      environment:e.CIVIL_BACKUP_ENVIRONMENT,
      backupId:e.CIVIL_BACKUP_ID,
      passphrase:e.CIVIL_BACKUP_PASSPHRASE,
      backupsParent:e.CIVIL_BACKUP_PARENT,
      ...(supabaseMode?{storageExport}:{storageSourceDir:e.CIVIL_BACKUP_STORAGE_DIR}),
      databaseDump:{database:e.CIVIL_BACKUP_DB,host:e.CIVIL_BACKUP_DB_HOST,port:e.CIVIL_BACKUP_DB_PORT?Number(e.CIVIL_BACKUP_DB_PORT):undefined,username:e.CIVIL_BACKUP_DB_USER},
      maxKeep:e.CIVIL_BACKUP_MAX_KEEP?Number(e.CIVIL_BACKUP_MAX_KEEP):7,
      ...(e.CIVIL_BACKUP_DRILL==='1'?{drill:({recoveredDir})=>operatorDrill({dumpFile:path.join(recoveredDir,'database'),packedFile:path.join(recoveredDir,'storage'),database:e.CIVIL_BACKUP_DB,host:e.CIVIL_BACKUP_DB_HOST,port:e.CIVIL_BACKUP_DB_PORT?Number(e.CIVIL_BACKUP_DB_PORT):undefined,username:e.CIVIL_BACKUP_DB_USER})}:{})
    }).then(summary=>{
      // Redacted summary: identities and counts only.
      console.log(JSON.stringify({bundle:summary.bundle,record:summary.record?'verified':'pending-isolated-restore',pruned:summary.retention.pruned.length,blocked:summary.retention.blocked.length}));
    });
    result.catch(error=>{console.error('CIVIL backup cycle failed');process.exitCode=1;});
  }catch(error){console.error('CIVIL backup cycle failed');process.exitCode=1;}
}

module.exports={runBackupCycle,runDatabaseDump,operatorDrill,validateDatabaseTarget,utcStamp};
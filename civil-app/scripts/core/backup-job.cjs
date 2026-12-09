'use strict';
// One encrypted CIVIL recovery point: a restricted pg_dump of the CIVIL
// database, a real Storage object pack, the authenticated bundle, an
// optional isolated restore drill whose pass writes the verification record,
// then retention. Never overwrites an existing recovery point; never accepts
// a password, key or URL as a command argument.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createBundle,recoverBundle}=require('./backup-bundle.cjs');
const {packStorage}=require('./backup-storage.cjs');
const {applyRetention}=require('./backup-rotate.cjs');

const ID=/^[A-Za-z0-9_-]{1,40}$/;
const DB_ROLE=/^[A-Za-z0-9_]{1,63}$/;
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

async function runBackupCycle({
  environment,backupId,passphrase,backupsParent,storageSourceDir,
  databaseDump,drill=undefined,maxKeep=7,now=Date.now(),
}){
  if(!ID.test(environment)||!ID.test(backupId))throw Error('Invalid CIVIL backup identity');
  if(typeof passphrase!=='string'||passphrase.length<32)throw Error('Backup passphrase must be at least 32 characters.');
  if(!Number.isSafeInteger(maxKeep)||maxKeep<1)throw Error('Retention must keep at least one recovery point');
  if(!databaseDump)throw Error('Database dump required');
  const parent=path.resolve(backupsParent);
  const name='civil-backup-'+utcStamp(now)+'-'+backupId;
  const destination=path.join(parent,name);
  const work=await fs.mkdtemp(path.join(parent,'.civil-job-'));
  let verifiedRecord=null;
  try{
    const packed=path.join(work,'storage.packed');
    await packStorage(storageSourceDir,packed);
    const dump=path.join(work,'database.dump');
    if(typeof databaseDump.toFile==='function')await databaseDump.toFile(dump);
    else if(databaseDump.run)await databaseDump.run(dump);
    else runDatabaseDump({...databaseDump,output:dump});
    await createBundle({destination,environment,backupId,passphrase,components:{database:dump,storage:packed}});
    if(drill){
      const recovered=path.join(work,'recovered');
      await recoverBundle({source:destination,destination:recovered,environment,backupId,passphrase});
      const result=await drill({recoveredDir:recovered,bundleDir:destination});
      if(!result||result.verdict!=='pass')throw Error('Restore drill did not pass');
      verifiedRecord={
        format:VERIFIED_FORMAT,backupId,verdict:'pass',
        verifiedAt:new Date(now).toISOString(),
        objects:Number.isSafeInteger(result.objects)?result.objects:undefined,
      };
      await fs.writeFile(path.join(destination,'restore-verified.json'),JSON.stringify(verifiedRecord),{mode:0o600,flag:'wx'});
    }
  }finally{await fs.rm(work,{recursive:true,force:true});}
  const retention=await applyRetention(parent,{maxKeep});
  return {bundle:name,record:verifiedRecord,retention};
}

// Operator entry point. Configuration comes from the environment only; no
// secret is ever accepted from a command argument or written to a log.
// CIVIL_BACKUP_ENVIRONMENT, CIVIL_BACKUP_ID, CIVIL_BACKUP_PASSPHRASE (>=32
// characters), CIVIL_BACKUP_PARENT, CIVIL_BACKUP_STORAGE_DIR, optional
// CIVIL_BACKUP_DB (name), CIVIL_BACKUP_DB_HOST, CIVIL_BACKUP_DB_PORT,
// CIVIL_BACKUP_DB_USER, CIVIL_BACKUP_MAX_KEEP. Password via PGPASSWORD.
if(require.main===module){
  const e=process.env;
  const required=['CIVIL_BACKUP_ENVIRONMENT','CIVIL_BACKUP_ID','CIVIL_BACKUP_PASSPHRASE','CIVIL_BACKUP_PARENT','CIVIL_BACKUP_STORAGE_DIR','CIVIL_BACKUP_DB'];
  try{
    for(const key of required)if(!e[key])throw Error('Missing '+key);
    const result=runBackupCycle({
      environment:e.CIVIL_BACKUP_ENVIRONMENT,
      backupId:e.CIVIL_BACKUP_ID,
      passphrase:e.CIVIL_BACKUP_PASSPHRASE,
      backupsParent:e.CIVIL_BACKUP_PARENT,
      storageSourceDir:e.CIVIL_BACKUP_STORAGE_DIR,
      databaseDump:{database:e.CIVIL_BACKUP_DB,host:e.CIVIL_BACKUP_DB_HOST,port:e.CIVIL_BACKUP_DB_PORT?Number(e.CIVIL_BACKUP_DB_PORT):undefined,username:e.CIVIL_BACKUP_DB_USER},
      maxKeep:e.CIVIL_BACKUP_MAX_KEEP?Number(e.CIVIL_BACKUP_MAX_KEEP):7,
    }).then(summary=>{
      // Redacted summary: identities and counts only.
      console.log(JSON.stringify({bundle:summary.bundle,record:summary.record?'verified':'pending-isolated-restore',pruned:summary.retention.pruned.length,blocked:summary.retention.blocked.length}));
    });
    result.catch(error=>{console.error('CIVIL backup cycle failed');process.exitCode=1;});
  }catch(error){console.error('CIVIL backup cycle failed');process.exitCode=1;}
}

module.exports={runBackupCycle,runDatabaseDump,validateDatabaseTarget,utcStamp};

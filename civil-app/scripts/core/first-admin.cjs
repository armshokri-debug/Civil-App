'use strict';
// Operator wrapper for the one-shot first-administrator bootstrap. Refuses
// without explicit confirmation; enforces the dedicated CIVIL target
// identity and Pure Function markers; the candidate email travels as a
// validated psql variable, never interpolated into SQL text; the database
// password stays in the operator's environment and never enters argv.
const {execFileSync}=require('node:child_process');
const {validateDatabaseTarget}=require('./backup-job.cjs');
const {assertNoForbiddenMarkers,assertDedicatedDatabase,postgresEnvironment}=require('./target-identity.cjs');

const EMAIL=/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/;

function buildFirstAdminArgv({database,host,port,username,file,email,localOnly=false},exec=execFileSync){
  if(!EMAIL.test(email||''))throw Error('Invalid first administrator email');
  if(typeof file!=='string'||!/^[A-Za-z0-9._/-]{1,200}$/.test(file))throw Error('Invalid bootstrap SQL path');
  validateDatabaseTarget({database,host,port,username});
  const conn=[];
  if(username!==undefined)conn.push('--username',username);
  if(host!==undefined)conn.push('--host',host);
  if(port!==undefined)conn.push('--port',String(port));
  exec('psql',['-X','-q','-v','ON_ERROR_STOP=1','-v','admin_email='+email,...conn,'--dbname',database,'--single-transaction','--file',file,'--file','-'],{input:"select civil_private.civil_first_admin_bootstrap(:'admin_email');\n",stdio:['pipe','ignore','pipe'],env:postgresEnvironment(process.env,{localOnly}),timeout:60000});
  return {database,email};
}

if(require.main===module){
  const e=process.env;
  const fail=()=>{console.error('CIVIL first-admin bootstrap refused');process.exitCode=1;};
  try{
    assertNoForbiddenMarkers(e,e.CIVIL_FORBIDDEN_TARGET_MARKERS);
    if(e.CIVIL_BOOTSTRAP_CONFIRMED!=='1')throw Error('First-administrator bootstrap requires CIVIL_BOOTSTRAP_CONFIRMED=1');
    for(const key of ['CIVIL_FIRST_ADMIN_EMAIL','CIVIL_TARGET_DB','CIVIL_TARGET_PROJECT_REF'])if(!e[key])throw Error('Missing '+key);
    const localOnly=e.CIVIL_LOCAL_ONLY==='1';
    assertDedicatedDatabase({projectRef:e.CIVIL_TARGET_PROJECT_REF,host:e.CIVIL_TARGET_DB_HOST,port:Number(e.CIVIL_TARGET_DB_PORT),username:e.CIVIL_TARGET_DB_USER,database:e.CIVIL_TARGET_DB,localOnly});
    buildFirstAdminArgv({
      localOnly,
      database:e.CIVIL_TARGET_DB,
      host:e.CIVIL_TARGET_DB_HOST,
      port:e.CIVIL_TARGET_DB_PORT?Number(e.CIVIL_TARGET_DB_PORT):undefined,
      username:e.CIVIL_TARGET_DB_USER,
      file:require('node:path').resolve(__dirname,'../../server/db/bootstrap/first-admin.sql'),
      email:e.CIVIL_FIRST_ADMIN_EMAIL,
    });
    console.log(JSON.stringify({bootstrapped:true}));
  }catch{fail();}
}

module.exports={buildFirstAdminArgv};

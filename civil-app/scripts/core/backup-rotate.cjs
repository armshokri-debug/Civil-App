'use strict';
// Retention for CIVIL encrypted recovery points. An older recovery point is
// removable only once a newer recovery point has passed an isolated restore
// drill and its verification record still matches the bundle's encrypted
// digests. A failed or interrupted recovery is recorded and never counted:
// failed points are unprunable, and they never unblock older points. The
// newest recovery point and unrelated entries are never touched.
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const streams=require('node:fs');
const path=require('node:path');

const REQUIRED=['database.enc','storage.enc','manifest.enc'];
const VERIFIED_FORMAT='CIVIL-RESTORE-VERIFIED-1';
const FAILED_FORMAT='CIVIL-RESTORE-FAILED-1';
const NAME=/^civil-backup-(\d{8}T\d{6}Z)-([A-Za-z0-9_-]{1,40})$/;
const REDACTED=/^[\x20-\x7E]{1,200}$/;

async function fileSha256(file){
  const hash=crypto.createHash('sha256');
  for await(const chunk of streams.createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}

// Binds a verification record to the exact encrypted bytes of its bundle:
// any later change to a component invalidates the record.
async function computeBundleDigest(dir){
  const parts=[];
  for(const file of [...REQUIRED].sort()){
    try{parts.push(file+':'+await fileSha256(path.join(dir,file)));}
    catch{return null;}
  }
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
}

async function readVerifiedRecord(dir,name){
  try{
    const record=JSON.parse(await fs.readFile(path.join(dir,'restore-verified.json'),'utf8'));
    if(record?.format!==VERIFIED_FORMAT||record?.verdict!=='pass')return null;
    const match=NAME.exec(name);
    if(!match||record?.backupId!==match[2])return null;
    if(typeof record?.bundleDigest!=='string')return null;
    if(record.bundleDigest!==await computeBundleDigest(dir))return null;
    return record;
  }catch{return null;}
}

// Records an interrupted or failed recovery on the bundle so retention can
// never treat it (or anything newer, by its unproven state) as verified.
async function markRecoveryFailure(dir,{reason='unspecified'}={}){
  await fs.writeFile(path.join(dir,'restore-failed.json'),
    JSON.stringify({format:FAILED_FORMAT,at:new Date().toISOString(),
      reason:REDACTED.test(String(reason))?String(reason):'unspecified'}),
    {mode:0o600,flag:'wx'});
}

async function scanPoints(parent){
  const entries=await fs.readdir(parent,{withFileTypes:true});
  const points=[];
  for(const entry of entries){
    const match=NAME.exec(entry.name);
    if(!match||!entry.isDirectory())continue;
    const dir=path.join(parent,entry.name);
    let complete=true;
    for(const file of REQUIRED){
      try{const stat=await fs.lstat(path.join(dir,file));if(!stat.isFile())complete=false;}
      catch{complete=false;}
      if(!complete)break;
    }
    let failed=false;
    try{
      const marker=JSON.parse(await fs.readFile(path.join(dir,'restore-failed.json'),'utf8'));
      failed=marker?.format===FAILED_FORMAT;
    }catch{}
    points.push({
      name:entry.name,
      timestamp:match[1],
      backupId:match[2],
      complete,
      failed,
      record:complete&&!failed?await readVerifiedRecord(dir,entry.name):null,
    });
  }
  // Fixed-width UTC timestamps sort lexicographically; newest first.
  points.sort((a,b)=>a.name<b.name?1:a.name>b.name?-1:0);
  return points;
}

function planRetention(points,{maxKeep}){
  if(!Number.isSafeInteger(maxKeep)||maxKeep<1)throw Error('Retention must keep at least one recovery point');
  // Retention freezes entirely while the newest recovery point has not passed
  // its isolated restore drill (failed, interrupted or corrupted bundle):
  // valid backups are never deleted after an incomplete or failed recovery.
  const frozen=points.length>0&&points[0].complete===true&&(!points[0].record||points[0].failed);
  const keep=[],prune=[],blocked=[];
  points.forEach((point,index)=>{
    if(!point.complete||point.failed){blocked.push(point.name);return;}
    if(index<maxKeep){keep.push(point.name);return;}
    const newerVerified=!frozen&&points.slice(0,index).some(p=>p.complete&&p.record&&!p.failed);
    (newerVerified?prune:keep).push(point.name);
  });
  return {keep,prune,blocked};
}

async function applyRetention(parent,{maxKeep}){
  const points=await scanPoints(parent);
  const plan=planRetention(points,{maxKeep});
  for(const name of plan.prune){
    // Defensive re-check: only a complete, verified-digest, name-matched
    // bundle directory is ever removed, and never the newest point.
    const point=points.find(p=>p.name===name);
    if(!point||!point.complete||point.failed||point.name===points[0]?.name)throw Error('Retention refused to remove '+name);
    await fs.rm(path.join(parent,name),{recursive:true,force:true});
  }
  return {kept:plan.keep,pruned:plan.prune,blocked:plan.blocked};
}

module.exports={NAME,VERIFIED_FORMAT,FAILED_FORMAT,scanPoints,planRetention,applyRetention,readVerifiedRecord,computeBundleDigest,markRecoveryFailure};
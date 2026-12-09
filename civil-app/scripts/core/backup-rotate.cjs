'use strict';
// Retention for CIVIL encrypted recovery points. An older recovery point is
// removable only once a newer recovery point has passed an isolated restore
// drill (restore-verified.json record). Incomplete bundles are never removed,
// the newest recovery point is never removed, and unrelated entries in the
// backup directory are never touched.
const fs=require('node:fs/promises');
const path=require('node:path');

const REQUIRED=['database.enc','storage.enc','manifest.enc'];
const VERIFIED_FORMAT='CIVIL-RESTORE-VERIFIED-1';
const NAME=/^civil-backup-(\d{8}T\d{6}Z)-([A-Za-z0-9_-]{1,40})$/;

async function readVerifiedRecord(dir,name){
  try{
    const record=JSON.parse(await fs.readFile(path.join(dir,'restore-verified.json'),'utf8'));
    if(record?.format!==VERIFIED_FORMAT||record?.verdict!=='pass')return null;
    const match=NAME.exec(name);
    if(!match||record?.backupId!==match[2])return null;
    return record;
  }catch{return null;}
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
    points.push({
      name:entry.name,
      timestamp:match[1],
      backupId:match[2],
      complete,
      record:complete?await readVerifiedRecord(dir,entry.name):null,
    });
  }
  // Fixed-width UTC timestamps sort lexicographically; newest first.
  points.sort((a,b)=>a.name<b.name?1:a.name>b.name?-1:0);
  return points;
}

function planRetention(points,{maxKeep}){
  if(!Number.isSafeInteger(maxKeep)||maxKeep<1)throw Error('Retention must keep at least one recovery point');
  const keep=[],prune=[],blocked=[];
  points.forEach((point,index)=>{
    if(!point.complete){blocked.push(point.name);return;}
    if(index<maxKeep){keep.push(point.name);return;}
    const newerVerified=points.slice(0,index).some(p=>p.complete&&p.record);
    (newerVerified?prune:keep).push(point.name);
  });
  return {keep,prune,blocked};
}

async function applyRetention(parent,{maxKeep}){
  const points=await scanPoints(parent);
  const plan=planRetention(points,{maxKeep});
  for(const name of plan.prune){
    // Defensive re-check: only a complete, name-matched bundle directory is
    // ever removed, and never the newest recovery point.
    const point=points.find(p=>p.name===name);
    if(!point||!point.complete||point.name===points[0]?.name)throw Error('Retention refused to remove '+name);
    await fs.rm(path.join(parent,name),{recursive:true,force:true});
  }
  return {kept:plan.keep,pruned:plan.prune,blocked:plan.blocked};
}

module.exports={NAME,VERIFIED_FORMAT,scanPoints,planRetention,applyRetention,readVerifiedRecord};

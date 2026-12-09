'use strict';
// Release-operations monitoring: evaluates operational facts against the
// owner's recovery objectives. Evaluation is pure; the runner only collects
// local facts (recovery points, an optional loopback health endpoint and an
// optional supervisor state file) and reports one structured, redacted JSON
// line. It never sends credentials, row data or private paths anywhere.
const fs=require('node:fs/promises');
const {scanPoints}=require('./backup-rotate.cjs');

const TS=/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;
function timestampMs(timestamp){
  const match=TS.exec(timestamp);
  if(!match)return null;
  return Date.UTC(+match[1],+match[2]-1,+match[3],+match[4],+match[5],+match[6]);
}

function evaluateFacts({points,now,rpoMs,service}){
  if(!Array.isArray(points))throw Error('Invalid monitoring facts');
  if(!Number.isSafeInteger(now)||!Number.isSafeInteger(rpoMs)||rpoMs<0)throw Error('Invalid monitoring facts');
  if(!service||typeof service!=='object')throw Error('Invalid monitoring facts');
  const checks=[];
  const newest=points.find(p=>p.complete);
  if(!newest)checks.push({check:'backup-present',status:'fail',detail:'no complete encrypted recovery point'});
  else{
    checks.push({check:'backup-present',status:'pass',detail:newest.name});
    const created=timestampMs(newest.timestamp);
    if(created===null)checks.push({check:'backup-fresh',status:'fail',detail:'unreadable recovery point timestamp'});
    else{
      const age=now-created;
      if(age>rpoMs)checks.push({check:'backup-fresh',status:'fail',detail:'newest recovery point exceeds the recovery point objective'});
      else checks.push({check:'backup-fresh',status:'pass',detail:'age within the recovery point objective'});
    }
    if(newest.record)checks.push({check:'restore-verified',status:'pass',detail:'newest recovery point passed an isolated restore drill'});
    else checks.push({check:'restore-verified',status:'fail',detail:'newest recovery point has no passing isolated restore record'});
  }
  if(service.healthy===true&&!service.latchReason)checks.push({check:'service-health',status:'pass',detail:'service healthy and supervised'});
  else if(service.latchReason)checks.push({check:'service-health',status:'fail',detail:'supervision latched; operator escalation required'});
  else checks.push({check:'service-health',status:'fail',detail:'service unhealthy or unmonitored'});
  return checks;
}

async function runMonitor({backupsDir,rpoMs,now=Date.now(),healthUrl=undefined,healthFn=undefined,supervisorStateFile=undefined}){
  const points=await scanPoints(backupsDir);
  let service={healthy:false};
  let healthSource=false;
  if(typeof healthFn==='function'||typeof healthUrl==='string'){
    healthSource=true;
    try{service={healthy:healthFn?await healthFn(healthUrl):await fetch(healthUrl,{signal:AbortSignal.timeout(2000)}).then(r=>r.ok)};}
    catch{service={healthy:false};}
  }
  if(supervisorStateFile!==undefined){
    healthSource=true;
    try{
      const state=JSON.parse(await fs.readFile(supervisorStateFile,'utf8'));
      service=state&&typeof state==='object'?{...service,...state}:service;
    }catch{service={...service,healthy:false,latchReason:'unreadable supervisor state'};}
  }
  if(!healthSource)service={healthy:false,latchReason:'no health source configured'};
  const checks=evaluateFacts({points,now,rpoMs,service});
  return {checks,ok:checks.every(c=>c.status==='pass')};
}

module.exports={evaluateFacts,runMonitor,timestampMs};

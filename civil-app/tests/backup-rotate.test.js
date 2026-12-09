import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {scanPoints,planRetention,applyRetention,VERIFIED_FORMAT}=require('../scripts/core/backup-rotate.cjs');

const NAMES=['civil-backup-20261208T100000Z-old','civil-backup-20261208T110000Z-mid','civil-backup-20261208T120000Z-new','civil-backup-20261208T130000Z-newest'];
// 'civil-backup-' ends at index 12, the 16-char timestamp spans 13-28, and
// the id follows the '-' at 29 — matching the NAME regex groups.
const point=(name,verified)=>({name,timestamp:name.slice(13,29),backupId:name.slice(30),complete:true,record:verified?{format:VERIFIED_FORMAT,verdict:'pass',backupId:name.slice(30)}:null});

test('older recovery points are prunable only once a newer point passed an isolated restore',()=>{
  // Newest first, as scanPoints returns them.
  const points=NAMES.map((n,i)=>point(n,i>=2)).reverse();
  const plan=planRetention(points,{maxKeep:2});
  assert.deepEqual(plan.prune,['civil-backup-20261208T110000Z-mid','civil-backup-20261208T100000Z-old']);
  assert.deepEqual(plan.keep,['civil-backup-20261208T130000Z-newest','civil-backup-20261208T120000Z-new']);
  // Without any passing restore record nothing may be pruned.
  assert.deepEqual(planRetention(points.map(p=>({...p,record:null})),{maxKeep:2}).prune,[]);
  // A newer passing record unblocks pruning even if the newest is unverified.
  const newestUnverified=points.map((p,i)=>({...p,record:i===0?null:p.record}));
  assert.deepEqual(planRetention(newestUnverified,{maxKeep:2}).prune,plan.prune);
  // The newest point is never a prune candidate.
  assert.ok(!planRetention(points,{maxKeep:1}).prune.includes(NAMES[3]));
});

test('retention always keeps at least one recovery point and blocks incomplete bundles',()=>{
  assert.throws(()=>planRetention([point(NAMES[0],true)],{maxKeep:0}),Error);
  const points=[point(NAMES[3],true),{...point(NAMES[2],false),complete:false},point(NAMES[1],true)];
  const plan=planRetention(points,{maxKeep:1});
  assert.deepEqual(plan.keep,['civil-backup-20261208T130000Z-newest']);
  assert.deepEqual(plan.blocked,['civil-backup-20261208T120000Z-new']);
  assert.deepEqual(plan.prune,['civil-backup-20261208T110000Z-mid']);
});

async function makeBundle(parent,name,{complete=true,verified=false}={}){
  const dir=path.join(parent,name);
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  if(complete)for(const file of ['database.enc','storage.enc','manifest.enc'])await fs.writeFile(path.join(dir,file),name,{mode:0o600});
  if(verified)await fs.writeFile(path.join(dir,'restore-verified.json'),JSON.stringify({format:VERIFIED_FORMAT,backupId:name.slice(30),verdict:'pass'}),{mode:0o600});
  return dir;
}

test('applyRetention removes only matching, complete, unblocked bundles',async t=>{
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-rotate-test-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  for(const [index,name] of NAMES.entries())await makeBundle(parent,name,{verified:index>=2});
  await makeBundle(parent,'civil-backup-20261208T090000Z-broken',{complete:false});
  await fs.writeFile(path.join(parent,'notes.txt'),'keep me');
  const report=await applyRetention(parent,{maxKeep:2});
  assert.deepEqual(report.pruned,[NAMES[1],NAMES[0]]);
  assert.deepEqual(report.blocked,['civil-backup-20261208T090000Z-broken']);
  const remaining=(await fs.readdir(parent)).sort();
  assert.deepEqual(remaining,[...NAMES.slice(2),'civil-backup-20261208T090000Z-broken','notes.txt'].sort());
  assert.equal(await fs.readFile(path.join(parent,'notes.txt'),'utf8'),'keep me');
  // With no passing restore record, nothing is removed.
  const strict=await applyRetention(parent,{maxKeep:2});
  assert.deepEqual(strict.pruned,[]);
  assert.equal((await fs.readdir(parent)).length,4);
});

test('scanPoints classifies completeness and verification from the filesystem',async t=>{
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-rotate-scan-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  await makeBundle(parent,NAMES[0],{verified:true});
  await makeBundle(parent,NAMES[1],{complete:false});
  await fs.mkdir(path.join(parent,'unrelated-dir'));
  const points=await scanPoints(parent);
  assert.deepEqual(points.map(p=>p.name),[NAMES[1],NAMES[0]]);
  assert.equal(points[0].complete,false);
  assert.equal(points[0].record,null);
  assert.equal(points[1].complete,true);
  assert.equal(points[1].record?.verdict,'pass');
});

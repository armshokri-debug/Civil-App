import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {scanPoints,planRetention,applyRetention,computeBundleDigest,markRecoveryFailure,VERIFIED_FORMAT,FAILED_FORMAT}=require('../scripts/core/backup-rotate.cjs');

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
  // While the newest point is unverified, retention stays frozen entirely.
  const newestUnverified=points.map((p,i)=>({...p,record:i===0?null:p.record}));
  assert.deepEqual(planRetention(newestUnverified,{maxKeep:2}).prune,[]);
  // The newest point is never a prune candidate.
  assert.ok(!planRetention(points,{maxKeep:1}).prune.includes(NAMES[3]));
  // A failed recovery point never unblocks older points.
  const failedNewest=points.map((p,i)=>({...p,failed:i===0}));
  assert.deepEqual(planRetention(failedNewest,{maxKeep:1}).prune,[]);
  assert.deepEqual(planRetention(failedNewest,{maxKeep:1}).blocked,[NAMES[3]]);
});

test('retention always keeps at least one recovery point and blocks incomplete bundles',()=>{
  assert.throws(()=>planRetention([point(NAMES[0],true)],{maxKeep:0}),Error);
  const points=[point(NAMES[3],true),{...point(NAMES[2],false),complete:false},point(NAMES[1],true)];
  const plan=planRetention(points,{maxKeep:1});
  assert.deepEqual(plan.keep,['civil-backup-20261208T130000Z-newest']);
  assert.deepEqual(plan.blocked,['civil-backup-20261208T120000Z-new']);
  assert.deepEqual(plan.prune,['civil-backup-20261208T110000Z-mid']);
  const incompleteNewest=[{...point(NAMES[3],false),complete:false},point(NAMES[2],true),point(NAMES[1],true)];
  assert.deepEqual(planRetention(incompleteNewest,{maxKeep:1}).prune,[]);
});

async function makeBundle(parent,name,{complete=true,verified=false,failed=false,tamper=false}={}){
  const dir=path.join(parent,name);
  await fs.mkdir(dir,{recursive:true,mode:0o700});
  if(complete)for(const file of ['database.enc','storage.enc','manifest.enc'])await fs.writeFile(path.join(dir,file),name,{mode:0o600});
  if(verified)await fs.writeFile(path.join(dir,'restore-verified.json'),JSON.stringify({format:VERIFIED_FORMAT,backupId:name.slice(30),verdict:'pass',bundleDigest:await computeBundleDigest(dir)}),{mode:0o600});
  if(failed)await markRecoveryFailure(dir,{reason:'fixture'});
  if(tamper)await fs.appendFile(path.join(dir,'database.enc'),'tampered');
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

test('digest-bound records: a tampered bundle loses its verification and keeps every valid point',async t=>{
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-rotate-digest-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  for(const [index,name] of NAMES.entries())await makeBundle(parent,name,{verified:index>=1});
  // Tamper with the newest verified bundle: its digest no longer matches.
  await makeBundle(parent,NAMES[3],{tamper:true});
  const points=await scanPoints(parent);
  assert.equal(points.find(p=>p.name===NAMES[3]).record,null);
  // No newer verified point remains, so nothing at all may be pruned.
  const report=await applyRetention(parent,{maxKeep:1});
  assert.deepEqual(report.pruned,[]);
  assert.equal((await fs.readdir(parent)).filter(n=>n.startsWith('civil-backup-')).length,4);
});

test('a failed recovery point is recorded, blocked from pruning, and never unblocks older points',async t=>{
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-rotate-failed-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  for(const [index,name] of NAMES.entries())await makeBundle(parent,name,{verified:index>=1});
  // Interrupted recovery on the newest verified point.
  await markRecoveryFailure(path.join(parent,NAMES[3]),{reason:'fixture drill failure'});
  const points=await scanPoints(parent);
  const newest=points.find(p=>p.name===NAMES[3]);
  assert.equal(newest.failed,true);
  assert.equal(newest.record,null);
  // The failed point itself and every older point are kept.
  const report=await applyRetention(parent,{maxKeep:1});
  assert.deepEqual(report.pruned,[]);
  assert.ok(report.blocked.includes(NAMES[3]));
  // Failure reasons are redacted to printable ASCII.
  await markRecoveryFailure(path.join(parent,NAMES[2]),{reason:'bad\x00reason\n'});
  const marker=JSON.parse(await fs.readFile(path.join(parent,NAMES[2],'restore-failed.json'),'utf8'));
  assert.equal(marker.format,FAILED_FORMAT);
  assert.equal(marker.reason,'unspecified');
});
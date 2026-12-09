import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {evaluateFacts,runMonitor,timestampMs}=require('../scripts/core/monitor.cjs');
const {VERIFIED_FORMAT,computeBundleDigest}=require('../scripts/core/backup-rotate.cjs');

const NOW=Date.UTC(2026,11,9,12,0,0);
const fresh={name:'civil-backup-20261209T110000Z-a',timestamp:'20261209T110000Z',backupId:'a',complete:true,record:{format:VERIFIED_FORMAT,verdict:'pass',backupId:'a'}};
const service={healthy:true};

test('monitoring checks backup presence, RPO freshness, restore verification and service health',()=>{
  const checks=evaluateFacts({points:[fresh],now:NOW,rpoMs:2*3600000,service});
  assert.deepEqual(checks.map(c=>c.status),['pass','pass','pass','pass']);
  // No recovery point at all: presence fails and no restore verification exists.
  const none=evaluateFacts({points:[],now:NOW,rpoMs:3600000,service});
  assert.deepEqual(none.filter(c=>c.status==='fail').map(c=>c.check),['backup-present']);
  // Too old fails freshness only.
  const stale=evaluateFacts({points:[fresh],now:NOW+3*3600000,rpoMs:3600000,service});
  assert.deepEqual(stale.filter(c=>c.status==='fail').map(c=>c.check),['backup-fresh']);
  // Newest point without a passing isolated restore record fails.
  const unverified=evaluateFacts({points:[{...fresh,record:null}],now:NOW,rpoMs:3600000,service});
  assert.deepEqual(unverified.filter(c=>c.status==='fail').map(c=>c.check),['restore-verified']);
  // Supervision latch and unhealthy services fail the service check.
  assert.equal(evaluateFacts({points:[fresh],now:NOW,rpoMs:3600000,service:{healthy:true,latchReason:'exit'}}).find(c=>c.check==='service-health').status,'fail');
  assert.equal(evaluateFacts({points:[fresh],now:NOW,rpoMs:3600000,service:{healthy:false}}).find(c=>c.check==='service-health').status,'fail');
});

test('fixed-width UTC recovery point timestamps parse to exact milliseconds',()=>{
  assert.equal(timestampMs('20261209T110000Z'),Date.UTC(2026,11,9,11,0,0));
  assert.equal(timestampMs('garbage'),null);
});

test('runMonitor collects local facts and fails without a configured health source',async t=>{
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-monitor-test-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  const dir=path.join(parent,'civil-backup-20261209T110000Z-a');
  await fs.mkdir(dir);
  for(const file of ['database.enc','storage.enc','manifest.enc'])await fs.writeFile(path.join(dir,file),'x');
  await fs.writeFile(path.join(dir,'restore-verified.json'),JSON.stringify({format:VERIFIED_FORMAT,backupId:'a',verdict:'pass',bundleDigest:await computeBundleDigest(dir)}));
  const good=await runMonitor({backupsDir:parent,rpoMs:24*3600000,now:NOW,healthFn:async()=>true});
  assert.equal(good.ok,true);
  assert.deepEqual(good.checks.map(c=>c.status),['pass','pass','pass','pass']);
  // Without any health source, monitoring must fail loudly, not assume health.
  const unconfigured=await runMonitor({backupsDir:parent,rpoMs:24*3600000,now:NOW});
  assert.equal(unconfigured.ok,false);
  assert.equal(unconfigured.checks.find(c=>c.check==='service-health').status,'fail');
  // Unhealthy endpoint fails the overall result.
  const unhealthy=await runMonitor({backupsDir:parent,rpoMs:24*3600000,now:NOW,healthFn:async()=>false});
  assert.equal(unhealthy.ok,false);
  // A supervisor state file with a latch fails the service check.
  await fs.writeFile(path.join(parent,'state.json'),JSON.stringify({healthy:true,latchReason:'restart budget exhausted'}));
  const latched=await runMonitor({backupsDir:parent,rpoMs:24*3600000,now:NOW,supervisorStateFile:path.join(parent,'state.json')});
  assert.equal(latched.ok,false);
  assert.equal(latched.checks.find(c=>c.check==='service-health').detail,'supervision latched; operator escalation required');
});


test('a recovery that failed is reported, not mistaken for verified',()=>{
  const checks=evaluateFacts({points:[{...fresh,failed:true}],now:NOW,rpoMs:3600000,service});
  assert.equal(checks.find(c=>c.check==='restore-verified').status,'fail');
  assert.equal(checks.find(c=>c.check==='restore-verified').detail,'newest recovery point failed an isolated restore drill');
});

test('failed runs deliver one redacted alert; healthy runs deliver nothing',async t=>{
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-monitor-alert-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  const dir=path.join(parent,'civil-backup-20261209T110000Z-a');
  await fs.mkdir(dir);
  for(const file of ['database.enc','storage.enc','manifest.enc'])await fs.writeFile(path.join(dir,file),'x');
  await fs.writeFile(path.join(dir,'restore-verified.json'),JSON.stringify({format:VERIFIED_FORMAT,backupId:'a',verdict:'pass',bundleDigest:await computeBundleDigest(dir)}));
  const sent=[];
  const adapter=async({severity,checks})=>{
    sent.push({severity,failing:checks.filter(c=>c.status==='fail').map(c=>c.check)});
    return {delivered:true,failing:checks.filter(c=>c.status==='fail').length};
  };
  const bad=await runMonitor({backupsDir:parent,rpoMs:1000,now:NOW,healthFn:async()=>false,alertAdapter:adapter});
  assert.equal(bad.ok,false);
  assert.equal(sent.length,1);
  assert.equal(sent[0].severity,'critical');
  assert.deepEqual(sent[0].failing,['backup-fresh','service-health']);
  assert.equal(bad.delivery.delivered,true);
  const good=await runMonitor({backupsDir:parent,rpoMs:24*3600000,now:NOW,healthFn:async()=>true,alertAdapter:adapter});
  assert.equal(good.ok,true);
  assert.equal(good.delivery,undefined);
  assert.equal(sent.length,1);
});
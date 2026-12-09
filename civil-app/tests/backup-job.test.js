import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {runBackupCycle,runDatabaseDump,validateDatabaseTarget,utcStamp}=require('../scripts/core/backup-job.cjs');
const {VERIFIED_FORMAT}=require('../scripts/core/backup-rotate.cjs');

const passphrase='synthetic-cycle-only-'+'x'.repeat(32);
const NOW=Date.UTC(2026,11,9,10,30,0);

async function sandbox(t){
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-job-test-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  const storage=path.join(parent,'bucket');
  await fs.mkdir(path.join(storage,'case/00000000-0000-4000-8000-000000000001'),{recursive:true,mode:0o700});
  await fs.writeFile(path.join(storage,'case/00000000-0000-4000-8000-000000000001/photo.bin'),crypto.randomBytes(20480));
  return {parent,storage,dir:name=>path.join(parent,name)};
}

const options=over=>({
  environment:'qa-civil',backupId:'cycle1',passphrase,maxKeep:3,now:NOW,
  databaseDump:{toFile:async file=>fs.writeFile(file,'synthetic database dump')},
  drill:async()=>({verdict:'pass',objects:1}),
  ...over,
});

test('one cycle publishes an encrypted recovery point with a passing restore record',async t=>{
  const {parent,storage,dir}=await sandbox(t);
  const summary=await runBackupCycle(options({backupsParent:parent,storageSourceDir:storage}));
  assert.equal(summary.bundle,'civil-backup-20261209T103000Z-cycle1');
  const bundle=path.join(parent,summary.bundle);
  for(const file of ['database.enc','storage.enc','manifest.enc','restore-verified.json'])
    assert.equal((await fs.stat(path.join(bundle,file))).isFile(),true);
  const record=JSON.parse(await fs.readFile(path.join(bundle,'restore-verified.json'),'utf8'));
  assert.equal(record.format,VERIFIED_FORMAT);
  assert.equal(record.backupId,'cycle1');
  assert.equal(record.verdict,'pass');
  assert.deepEqual(summary.retention.pruned,[]);
  // A second cycle keeps both points under retention and never overwrites.
  await runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,backupId:'cycle2',now:NOW+60000}));
  assert.equal((await fs.readdir(parent)).filter(n=>n.startsWith('civil-backup-')).length,2);
});

test('a failed restore drill publishes no verification record and retention keeps the point',async t=>{
  const {parent,storage}=await sandbox(t);
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,drill:async()=>{throw Error('drill failed');}})));
  const bundle=path.join(parent,'civil-backup-20261209T103000Z-cycle1');
  assert.equal((await fs.stat(path.join(bundle,'manifest.enc'))).isFile(),true);
  await assert.rejects(fs.stat(path.join(bundle,'restore-verified.json')),{code:'ENOENT'});
  // Identity, passphrase and retention configuration are validated.
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,backupId:'bad id'})));
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,passphrase:'short'})));
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,maxKeep:0})));
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,databaseDump:undefined})));
});

test('pg_dump targets are validated and passwords never reach argv',()=>{
  assert.throws(()=>validateDatabaseTarget({database:'db; drop table x'}),Error);
  assert.throws(()=>validateDatabaseTarget({database:'civil db'}),Error);
  assert.throws(()=>validateDatabaseTarget({host:'-h evil'}),Error);
  assert.throws(()=>validateDatabaseTarget({port:70000}),Error);
  assert.throws(()=>validateDatabaseTarget({username:'postgres x'}),Error);
  const calls=[];
  runDatabaseDump({output:'/tmp/out.dump',database:'civil_prod',host:'localhost',port:5432,username:'backup_reader'},(file,args)=>calls.push([file,args]));
  assert.equal(calls[0][0],'pg_dump');
  assert.deepEqual(calls[0][1],['--format=custom','--file','/tmp/out.dump','--username','backup_reader','--host','localhost','--port','5432','civil_prod']);
  assert.equal(calls[0][1].join(' ').includes('password'),false);
});

test('recovery point names use compact UTC timestamps',()=>{
  assert.equal(utcStamp(Date.UTC(2026,11,9,10,30,0)),'20261209T103000Z');
  assert.equal(utcStamp(Date.UTC(2027,0,2,3,4,5)),'20270102T030405Z');
});

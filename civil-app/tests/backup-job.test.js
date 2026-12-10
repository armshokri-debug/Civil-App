import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {runBackupCycle,runDatabaseDump,operatorDrill,validateDatabaseTarget,utcStamp}=require('../scripts/core/backup-job.cjs');
const {computeBundleDigest,FAILED_FORMAT}=require('../scripts/core/backup-rotate.cjs');
const {createStorageClient}=require('../scripts/core/storage-export.cjs');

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

test('one cycle publishes an encrypted recovery point with a digest-bound restore record',async t=>{
  const {parent,storage,dir}=await sandbox(t);
  const summary=await runBackupCycle(options({backupsParent:parent,storageSourceDir:storage}));
  assert.equal(summary.bundle,'civil-backup-20261209T103000Z-cycle1');
  const bundle=path.join(parent,summary.bundle);
  for(const file of ['database.enc','storage.enc','manifest.enc','restore-verified.json'])
    assert.equal((await fs.stat(path.join(bundle,file))).isFile(),true);
  const record=JSON.parse(await fs.readFile(path.join(bundle,'restore-verified.json'),'utf8'));
  assert.equal(record.format,'CIVIL-RESTORE-VERIFIED-1');
  assert.equal(record.backupId,'cycle1');
  assert.equal(record.verdict,'pass');
  // The record is bound to the exact encrypted bundle bytes.
  assert.equal(record.bundleDigest,await computeBundleDigest(bundle));
  assert.deepEqual(summary.retention.pruned,[]);
  // A second cycle keeps both points under retention and never overwrites.
  await runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,backupId:'cycle2',now:NOW+60000}));
  assert.equal((await fs.readdir(parent)).filter(n=>n.startsWith('civil-backup-')).length,2);
});

test('a failed restore drill records the failure, publishes no verification record and blocks retention',async t=>{
  const {parent,storage}=await sandbox(t);
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,drill:async()=>{throw Error('drill failed');}})));
  const bundle=path.join(parent,'civil-backup-20261209T103000Z-cycle1');
  assert.equal((await fs.stat(path.join(bundle,'manifest.enc'))).isFile(),true);
  await assert.rejects(fs.stat(path.join(bundle,'restore-verified.json')),{code:'ENOENT'});
  // The interrupted recovery is recorded so retention can never count it.
  const marker=JSON.parse(await fs.readFile(path.join(bundle,'restore-failed.json'),'utf8'));
  assert.equal(marker.format,FAILED_FORMAT);
  const {scanPoints}=require('../scripts/core/backup-rotate.cjs');
  const scanned=await scanPoints(parent);
  assert.equal(scanned.find(p=>p.name==='civil-backup-20261209T103000Z-cycle1').failed,true);
  // Identity, passphrase and retention configuration are validated.
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,backupId:'bad id'})));
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,passphrase:'short'})));
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,maxKeep:0})));
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,databaseDump:undefined})));
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,storageExport:{url:'https://x.supabase.co',projectRef:'x',serviceKey:'k'}})));
  // Both storage sources at once are refused.
  await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,storageExport:{url:'https://x.supabase.co',projectRef:'xxxxxxxxxxxxxxxxxxxx',serviceKey:'k'}})));
});

test('the cycle can export the live bucket through the authenticated client',async t=>{
  const {parent,dir}=await sandbox(t);
  const objects=new Map([
    ['case/00000000-0000-4000-8000-000000000001/photo.bin',{bytes:crypto.randomBytes(20480),contentType:'image/png'}],
  ]);
  const storage=await fakeStorage(objects);
  const client=createStorageClient({url:'http://127.0.0.1:54321',key:'service-key-for-tests-0001',fetch:storage,bucket:'civil-media'});
  const summary=await runBackupCycle(options({
    backupsParent:parent,
    storageExport:{url:'http://127.0.0.1:54321',projectRef:'aaaaaaaaaaaaaaaaaaaa',serviceKey:'service-key-for-tests-0001',localOnly:true,fetch:storage},
    storageSourceDir:undefined,
    drill:async({recoveredDir})=>{
      // The recovered storage component carries the exported object bytes.
      const {unpackStorage}=require('../scripts/core/backup-storage.cjs');
      const out=await unpackStorage(path.join(recoveredDir,'storage'),dir('recovered-storage'),{});
      assert.equal(out.objects,2); // one content object + the metadata object
      return {verdict:'pass',objects:out.objects};
    },
  }));
  assert.equal(summary.record.bundleDigest,await computeBundleDigest(path.join(parent,summary.bundle)));
});

function ok(body){const b=Buffer.from(body);return {ok:true,status:200,json:async()=>JSON.parse(b.toString()),arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};}
async function fakeStorage(objects){
  return async (url,init)=>{
    const u=String(url);
    if(u.endsWith('/object/list/civil-media')){
      const body=JSON.parse(init.body),offset=body.offset||0;
      const entries=new Map(),prefix=body.prefix?body.prefix+'/':'';
      for(const [name,object] of objects){
        if(!name.startsWith(prefix))continue;
        const remaining=name.slice(prefix.length),[first,...rest]=remaining.split('/');
        entries.set(first,rest.length?{name:first,id:null,metadata:null}:{name:first,id:'fixture-'+name,metadata:{size:object.bytes.length,mimetype:object.contentType}});
      }
      const page=[...entries.values()].sort((a,b)=>a.name.localeCompare(b.name)).slice(offset,offset+(body.limit||1000));
      return ok(JSON.stringify(page));
    }
    const m=/\/object\/(?:authenticated\/)?civil-media\/(.+)$/.exec(u);
    const name=m[1].split('/').map(decodeURIComponent).join('/');
    const object=objects.get(name);
    if(init.method==='POST'){
      if(!object&&name!=='civil-storage-metadata.json')objects.set(name,{bytes:Buffer.from(init.body),contentType:init.headers['Content-Type']});
      else if(object)objects.set(name,{bytes:Buffer.from(init.body),contentType:init.headers['Content-Type']});
      return ok('{}');
    }
    if(!object)return {ok:false,status:404,arrayBuffer:async()=>new ArrayBuffer(0)};
    return ok(Buffer.from(object.bytes));
  };
}

test('the operator drill restores into a disposable database and always drops it',async t=>{
  const calls=[];
  const restoreTarget={host:'127.0.0.1',port:55432,username:'restore_operator'};
  const exec=(command,args)=>{
    calls.push([command,args.join(' ')]);
    if(command==='psql'){
      const sql=args[args.length-1];
      if(sql.includes('pg_control_system'))return args.includes('55432')?'222':'111';
      if(sql.includes('civil_cases')&&sql.includes('distinct from auth.uid()'))return '0';
      return '[]';
    }
    return Buffer.alloc(0);
  };
  const result=await operatorDrill({
    dumpFile:'/tmp/dump',packedFile:await makePacked(t),
    database:'civil_prod',host:'localhost',port:5432,username:'backup_reader',restoreTarget,
  },exec);
  assert.equal(result.verdict,'pass');
  const sequence=calls.map(c=>c[0]);
  assert.deepEqual(sequence,['psql','psql','psql','psql','createdb','pg_restore','psql','psql','psql','psql','psql','dropdb']);
  assert.ok(calls.filter(c=>['createdb','pg_restore','dropdb'].includes(c[0])).every(c=>c[1].includes('--port 55432')&&!c[1].includes('--port 5432 ')));
  // The drill database is a derived disposable name; no secrets in argv.
  assert.match(calls.find(c=>c[0]==='createdb')[1],/civil_drill_\d{14}/);
  assert.ok(!calls.some(c=>c[1].includes('password')));
  // A failing denial check still drops the drill database and fails.
  const failing=(command,args)=>{
    if(command==='psql'){
      const sql=args[args.length-1];
      if(sql.includes('pg_control_system'))return args.includes('55432')?'222':'111';
      if(sql.includes('civil_cases')&&sql.includes('distinct from auth.uid()'))throw Error('cross-account allowed');
      return '[]';
    }
    return Buffer.alloc(0);
  };
  let drops=0;
  const counting=(command,args)=>{if(command==='dropdb')drops++;return failing(command,args);};
  await assert.rejects(operatorDrill({dumpFile:'/tmp/dump',packedFile:await makePacked(t),database:'civil_prod',host:'localhost',port:5432,username:'backup_reader',restoreTarget},counting));
  assert.equal(drops,1);
  let writes=0;
  const sameCluster=(command)=>{if(command!=='psql')writes++;return '111';};
  const input={dumpFile:'/tmp/dump',packedFile:'/tmp/pack',database:'civil_prod',host:'localhost',port:5432,username:'backup_reader'};
  await assert.rejects(operatorDrill({...input,restoreTarget},sameCluster),/identity/);
  await assert.rejects(operatorDrill({...input,restoreTarget:{...restoreTarget,port:5432}},sameCluster),/source endpoint/);
  await assert.rejects(operatorDrill(input,sameCluster),/isolated loopback/);
  assert.equal(writes,0);
});

async function makePacked(t){
  const {packStorage}=require('../scripts/core/backup-storage.cjs');
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-drill-pack-'));
  t.after(()=>fs.rm(parent,{recursive:true,force:true}));
  const dir=path.join(parent,'bucket');
  await fs.mkdir(dir,{mode:0o700});
  await fs.writeFile(path.join(dir,'object.bin'),'bytes');
  await packStorage(dir,path.join(parent,'packed'));
  return path.join(parent,'packed');
}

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
test('overlapping backup and retention cycles are refused without touching the first recovery point',async t=>{
 const {parent,storage}=await sandbox(t);
 let release,entered;
 const gate=new Promise(r=>{release=r;});const ready=new Promise(r=>{entered=r;});
 const first=runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,databaseDump:{toFile:async file=>{entered();await gate;await fs.writeFile(file,'fixture');}}}));
 try{await ready;await assert.rejects(runBackupCycle(options({backupsParent:parent,storageSourceDir:storage,backupId:'second'})),/already active/);}finally{release();await first;}
 await assert.rejects(fs.stat(path.join(parent,'.civil-backup.lock')),{code:'ENOENT'});
});

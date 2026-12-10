import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createStorageClient,exportBucketToDirectory,restoreBucketFromPack,METADATA_NAME}=require('../scripts/core/storage-export.cjs');
const {unpackStorage}=require('../scripts/core/backup-storage.cjs');
const {verifyStorageConsistency}=require('../scripts/core/restore-drill.cjs');

function ok(body){
  const buffer=Buffer.isBuffer(body)?body:Buffer.from(body);
  return {ok:true,status:200,json:async()=>JSON.parse(String(buffer)),arrayBuffer:async()=>buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength)};
}

// An in-memory Storage endpoint speaking the real REST shapes, including
// pagination. Mutations are visible to later assertions.
async function fakeStorage(objects,sizeOverride=undefined){
  return async (url,init)=>{
    const u=String(url);
    if(u.endsWith('/object/list/civil-media')){
      const body=JSON.parse(init.body),offset=body.offset||0;
      const entries=new Map(),prefix=body.prefix?body.prefix+'/':'';
      for(const [name,object] of objects){
        if(!name.startsWith(prefix))continue;
        const remaining=name.slice(prefix.length),[first,...rest]=remaining.split('/');
        entries.set(first,rest.length?{name:first,id:null,metadata:null}:{name:first,id:'fixture-'+name,metadata:{size:sizeOverride?.get(name)??object.bytes.length,mimetype:object.contentType}});
      }
      const page=[...entries.values()].sort((a,b)=>a.name.localeCompare(b.name)).slice(offset,offset+(body.limit||1000));
      return ok(JSON.stringify(page));
    }
    const m=/\/object\/(?:authenticated\/)?civil-media\/(.+)$/.exec(u);
    const name=m[1].split('/').map(decodeURIComponent).join('/');
    if(init.method==='POST'){
      objects.set(name,{bytes:Buffer.from(init.body),contentType:init.headers['Content-Type']});
      return ok('{}');
    }
    const object=objects.get(name);
    if(!object)return {ok:false,status:404,arrayBuffer:async()=>new ArrayBuffer(0)};
    return ok(Buffer.from(object.bytes));
  };
}

async function sandbox(t,label){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),label));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return name=>path.join(dir,name);
}

const OWNER_CASE='00000000-0000-4000-8000-000000000001';
const OWNER_PROFILE='00000000-0000-4000-8000-000000000002';

test('export paginates the listing, verifies each object against its metadata and packs with content types',async t=>{
  const file=await sandbox(t,'civil-export-test-');
  const objects=new Map([
    ['avatar/'+OWNER_PROFILE+'/avatar.bin',{bytes:crypto.randomBytes(30000),contentType:'image/png'}],
    ['case/'+OWNER_CASE+'/notes.txt',{bytes:Buffer.from('synthetic case note'),contentType:'text/plain'}],
    ['case/'+OWNER_CASE+'/photo.bin',{bytes:crypto.randomBytes(40000),contentType:'image/jpeg'}],
  ]);
  const storage=await fakeStorage(objects);
  const client=createStorageClient({url:'http://127.0.0.1:54321',key:'service-key-for-tests-0001',fetch:storage,listLimit:2});
  const staging=file('staging');
  await fs.mkdir(staging,{mode:0o700});
  // limit 2 forces pagination at the root and within the case folder.
  const listed=await client.listObjects();
  assert.equal(listed.length,3);
  const again=await client.listObjects();
  assert.equal(again.length,3);
  assert.ok(again.every(o=>o.contentType));
  const result=await exportBucketToDirectory(client,{stagingDir:staging,now:'2026-12-09T00:00:00.000Z'});
  assert.equal(result.objects,3);
  const packed=file('packed');
  const {packStorage}=require('../scripts/core/backup-storage.cjs');
  const summary=await packStorage(staging,packed);
  assert.equal(summary.objects,4); // three content objects plus the metadata object
  // Listed size mismatch stops the export: the listing reports the original
  // byte length while the download returns different bytes.
  const shrinking=new Map(objects);
  shrinking.set('case/'+OWNER_CASE+'/photo.bin',{bytes:crypto.randomBytes(10),contentType:'image/jpeg'});
  const sizes=new Map([['case/'+OWNER_CASE+'/photo.bin',40000]]);
  const badClient=createStorageClient({url:'http://127.0.0.1:54321',key:'service-key-for-tests-0001',fetch:await fakeStorage(shrinking,sizes)});
  const staging2=file('staging2');
  await fs.mkdir(staging2,{mode:0o700});
  await assert.rejects(exportBucketToDirectory(badClient,{stagingDir:staging2}),/listed size/);
  // Unpack the pack and confirm the round trip plus the metadata object.
  await unpackStorage(packed,file('restored'),{});
  for(const [name,object] of objects)assert.deepEqual(await fs.readFile(path.join(file('restored'),name)),object.bytes);
  const metadata=JSON.parse(await fs.readFile(path.join(file('restored'),METADATA_NAME),'utf8'));
  assert.equal(metadata.format,'CIVIL-STORAGE-METADATA-1');
  assert.equal(metadata.objects['case/'+OWNER_CASE+'/notes.txt'].contentType,'text/plain');
});

test('restore uploads only content objects with their recorded content types and enforces database consistency',async t=>{
  const file=await sandbox(t,'civil-restore-test-');
  const objects=new Map([
    ['case/'+OWNER_CASE+'/photo.bin',{bytes:crypto.randomBytes(20000),contentType:'image/webp'}],
  ]);
  const source=await fakeStorage(objects);
  const exporter=createStorageClient({url:'http://127.0.0.1:54321',key:'service-key-for-tests-0001',fetch:source});
  const staging=file('staging');
  await fs.mkdir(staging,{mode:0o700});
  await exportBucketToDirectory(exporter,{stagingDir:staging});
  const {packStorage}=require('../scripts/core/backup-storage.cjs');
  await packStorage(staging,file('packed'));
  // An orphan path is refused before anything is uploaded.
  assert.throws(()=>verifyStorageConsistency({paths:['case/ffffffff-0000-4000-8000-000000000099/photo.bin'],caseIds:[OWNER_CASE],profileIds:[OWNER_PROFILE]}),/missing database owner/);
  const live=new Map();
  const target=createStorageClient({url:'http://127.0.0.1:54322',key:'service-key-for-tests-0002',fetch:await fakeStorage(live)});
  const restored=await restoreBucketFromPack(target,{packPath:file('packed')});
  assert.equal(restored.objects,1); // the metadata object is not uploaded
  assert.equal(live.get('case/'+OWNER_CASE+'/photo.bin').bytes.length,20000);
  assert.equal(live.get('case/'+OWNER_CASE+'/photo.bin').contentType,'image/webp');
  assert.equal(live.has(METADATA_NAME),false);
  const before=Buffer.from(live.get('case/'+OWNER_CASE+'/photo.bin').bytes);
  await assert.rejects(restoreBucketFromPack(target,{packPath:file('packed')}),/must be empty/);
  assert.deepEqual(live.get('case/'+OWNER_CASE+'/photo.bin').bytes,before);
  // Consistency over the exported universe passes with real owners.
  verifyStorageConsistency({paths:['case/'+OWNER_CASE+'/photo.bin'],caseIds:[OWNER_CASE],profileIds:[OWNER_PROFILE]});
  verifyStorageConsistency({paths:['avatar/'+OWNER_PROFILE+'/a.bin'],caseIds:[OWNER_CASE],profileIds:[OWNER_PROFILE]});
  assert.throws(()=>verifyStorageConsistency({paths:['other/x/y.bin'],caseIds:[OWNER_CASE],profileIds:[OWNER_PROFILE]}),/namespace/);
});

test('client configuration is validated and the reserved metadata name is refused',async t=>{
  assert.throws(()=>createStorageClient({url:'not a url',key:'service-key-for-tests-0001'}),Error);
  assert.throws(()=>createStorageClient({url:'https://x.supabase.co',key:'short'}),Error);
  assert.throws(()=>createStorageClient({url:'https://x.supabase.co',key:'service-key-for-tests-0001',bucket:'bad bucket'}),Error);
  assert.throws(()=>createStorageClient({url:'https://x.supabase.co',key:'service-key-for-tests-0001',listLimit:2000}),Error);
  const file=await sandbox(t,'civil-metadata-test-');
  const reserved=await fakeStorage(new Map([[METADATA_NAME,{bytes:Buffer.from('{}'),contentType:'application/json'}]]));
  const client=createStorageClient({url:'http://127.0.0.1:54321',key:'service-key-for-tests-0001',fetch:reserved});
  await assert.rejects(client.listObjects(),/reserved metadata name/);
});

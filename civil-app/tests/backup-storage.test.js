import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {packStorage,unpackStorage,assertObjectPath}=require('../scripts/core/backup-storage.cjs');

async function sandbox(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'civil-storage-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return name=>path.join(dir,name);
}

const FIXTURE={
 'case/00000000-0000-4000-8000-000000000001/photo.bin':null,
 'case/00000000-0000-4000-8000-000000000001/notes.txt':Buffer.from('synthetic case note'),
 'avatar/00000000-0000-4000-8000-000000000002/avatar.bin':null,
};

async function writeFixture(root){
  for(const [rel,bytes] of Object.entries(FIXTURE)){
    await fs.mkdir(path.dirname(path.join(root,rel)),{recursive:true,mode:0o700});
    await fs.writeFile(path.join(root,rel),bytes??crypto.randomBytes(40960),{mode:0o600});
  }
}

const craft=(manifest,data)=>Buffer.concat([
  Buffer.from('CIVIL-STORAGE-1\n','ascii'),
  Buffer.from(JSON.stringify(manifest)+'\n','utf8'),
  data,
]);

test('real object files pack, restore in isolation and match byte for byte',async t=>{
  const file=await sandbox(t),root=file('bucket');
  await writeFixture(root);
  await packStorage(root,file('packed'));
  // The published component must be exactly header plus declared bytes.
  const packed=await fs.readFile(file('packed'));
  const jsonEnd=packed.indexOf(0x0A,packed.indexOf(0x0A)+1);
  const manifest=JSON.parse(packed.subarray(packed.indexOf(0x0A)+1,jsonEnd).toString('utf8'));
  const declared=manifest.objects.reduce((s,o)=>s+o.size,0);
  assert.equal(packed.length,jsonEnd+1+declared);
  const result=await unpackStorage(file('packed'),file('restored'),{expectedPaths:Object.keys(FIXTURE)});
  assert.equal(result.objects,3);
  for(const [rel,bytes] of Object.entries(FIXTURE))assert.deepEqual(await fs.readFile(path.join(file('restored'),rel)),bytes??await fs.readFile(path.join(root,rel)));
  // Existing restore destinations are never overwritten.
  await assert.rejects(unpackStorage(file('packed'),file('restored')),{code:'EEXIST'});
});

test('an empty object set packs and restores as an empty isolated directory',async t=>{
  const file=await sandbox(t);
  await fs.mkdir(file('empty'));
  await packStorage(file('empty'),file('packed'));
  await unpackStorage(file('packed'),file('restored'));
  assert.deepEqual(await fs.readdir(file('restored')),[]);
});

test('crafted traversal, absolute, duplicate and non-contiguous manifests are rejected',async t=>{
  const file=await sandbox(t),data=Buffer.from('synthetic bytes');
  const valid={path:'bucket/case/file.bin',size:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex'),offset:0};
  // Destination labels stay filesystem-safe; only the crafted object path varies.
  for(const [label,objectPath] of [['traversal','../evil.bin'],['absolute','/etc/passwd'],['backslash','bucket\\evil.bin']]){
    await fs.writeFile(file('crafted-'+label),craft({format:'CIVIL-STORAGE-1',objects:[{...valid,path:objectPath}]},data));
    await assert.rejects(unpackStorage(file('crafted-'+label),file('out-'+label)));
    await assert.rejects(fs.stat(file('out-'+label)),{code:'ENOENT'});
  }
  const write=(name,objects,bytes)=>fs.writeFile(file(name),craft({format:'CIVIL-STORAGE-1',objects},bytes));
  await write('duplicate',[valid,{...valid,offset:data.length}],data);
  await assert.rejects(unpackStorage(file('duplicate'),file('out-duplicate')));
  await assert.rejects(fs.stat(file('out-duplicate')),{code:'ENOENT'});
  await write('non-contiguous',[{...valid,offset:7}],data);
  await assert.rejects(unpackStorage(file('non-contiguous'),file('out-non-contiguous')));
  await assert.rejects(fs.stat(file('out-non-contiguous')),{code:'ENOENT'});
  await write('bad-hash',[{...valid,sha256:'nothex'}],data);
  await assert.rejects(unpackStorage(file('bad-hash'),file('out-bad-hash')));
  await assert.rejects(fs.stat(file('out-bad-hash')),{code:'ENOENT'});
  // Trailing bytes after the declared objects are rejected.
  await write('trailing',[valid],Buffer.concat([data,Buffer.from('extra')]));
  await assert.rejects(unpackStorage(file('trailing'),file('out-trailing')));
  await assert.rejects(fs.stat(file('out-trailing')),{code:'ENOENT'});
  // Altered bytes fail the recorded digest and leave no destination.
  await write('tampered',[valid],Buffer.from('tampered bytes!!'));
  await assert.rejects(unpackStorage(file('tampered'),file('out-tampered')));
  await assert.rejects(fs.stat(file('out-tampered')),{code:'ENOENT'});
});

test('expected path sets are enforced exactly',async t=>{
  const file=await sandbox(t),root=file('bucket');
  await writeFixture(root);
  await packStorage(root,file('packed'));
  await assert.rejects(unpackStorage(file('packed'),file('restored'),{expectedPaths:['bucket/case/other.bin']}));
  await assert.rejects(fs.stat(file('restored')),{code:'ENOENT'});
});

test('symlinked source entries and unpacked files are refused',async t=>{
  const file=await sandbox(t),root=file('bucket');
  await fs.mkdir(root);
  await fs.writeFile(path.join(root,'real.bin'),'x');
  await fs.symlink(path.join(root,'real.bin'),path.join(root,'link.bin'));
  await assert.rejects(packStorage(root,file('packed')),/symlink/);
  await assert.rejects(fs.stat(file('packed')),{code:'ENOENT'});
  assertObjectPath('bucket/case/file.bin');
  assertObjectPath('a/b/c/d/e/f/g/h');
  for(const bad of ['','..','.','a/../b','/abs','a\\b','a b','seg/','\0'])
    assert.throws(()=>assertObjectPath(bad),Error);
});

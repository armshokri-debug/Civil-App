import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {encryptFile,decryptFile,sha256File}=require('../scripts/core/backup-crypto.cjs');
const pass='synthetic-test-only-'+ 'x'.repeat(32);
async function sandbox(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'civil-backup-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  return name=>path.join(dir,name);
}
test('upstream-compatible streaming encryption restores large and empty synthetic files',async t=>{
  const file=await sandbox(t);
  for(const [name,bytes] of [['large',crypto.randomBytes(2*1024*1024+31)],['empty',Buffer.alloc(0)]]){
    const input=file(name),encrypted=file(name+'.enc'),restored=file(name+'.out');
    await fs.writeFile(input,bytes);
    await encryptFile(input,encrypted,pass);
    const raw=await fs.readFile(encrypted);
    assert.equal(raw.subarray(0,5).toString(),'PFBK1');
    assert.equal(raw.length,bytes.length+49);
    assert.equal((await fs.stat(encrypted)).mode&0o777,0o600);
    const key=crypto.scryptSync(pass,raw.subarray(5,21),32,{N:16384,r:8,p:1});
    const oldReader=crypto.createDecipheriv('aes-256-gcm',key,raw.subarray(21,33));
    oldReader.setAuthTag(raw.subarray(-16));
    assert.deepEqual(Buffer.concat([oldReader.update(raw.subarray(33,-16)),oldReader.final()]),bytes);
    await decryptFile(encrypted,restored,pass);
    assert.equal(await sha256File(input),await sha256File(restored));
    assert.deepEqual(await fs.readFile(restored),bytes);
  }
});
test('original PFBK1 wire layout can be read by extracted core',async t=>{
  const file=await sandbox(t),plain=Buffer.from('synthetic legacy format');
  const salt=Buffer.alloc(16,7),iv=Buffer.alloc(12,9);
  const key=crypto.scryptSync(pass,salt,32,{N:16384,r:8,p:1});
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  await fs.writeFile(file('legacy'),Buffer.concat([Buffer.from('PFBK1'),salt,iv,cipher.update(plain),cipher.final(),cipher.getAuthTag()]));
  await decryptFile(file('legacy'),file('restored'),pass);
  assert.deepEqual(await fs.readFile(file('restored')),plain);
});
test('wrong key, altered bytes, invalid header and truncation publish no plaintext',async t=>{
  const file=await sandbox(t);
  await fs.writeFile(file('input'),Buffer.alloc(100000,123));
  await encryptFile(file('input'),file('archive'),pass);
  const raw=await fs.readFile(file('archive'));
  const tampered=Buffer.from(raw);tampered[50]^=1;
  const header=Buffer.from(raw);header[0]^=1;
  await fs.writeFile(file('tampered'),tampered);
  await fs.writeFile(file('header'),header);
  await fs.writeFile(file('short'),raw.subarray(0,30));
  for(const [name,key] of [['archive','wrong-'.repeat(8)],['tampered',pass],['header',pass],['short',pass]]){
    await assert.rejects(decryptFile(file(name),file('output'),key));
    await assert.rejects(fs.stat(file('output')),{code:'ENOENT'});
  }
  assert.ok(!(await fs.readdir(path.dirname(file('input')))).some(n=>n.startsWith('.civil-backup-')));
});
test('encryption and recovery never replace an existing file',async t=>{
  const file=await sandbox(t);
  await fs.writeFile(file('input'),'synthetic input');
  await fs.writeFile(file('protected'),'keep me');
  await assert.rejects(encryptFile(file('input'),file('protected'),pass),{code:'EEXIST'});
  await encryptFile(file('input'),file('archive'),pass);
  await assert.rejects(decryptFile(file('archive'),file('protected'),pass),{code:'EEXIST'});
  assert.equal(await fs.readFile(file('protected'),'utf8'),'keep me');
  await assert.rejects(encryptFile(file('input'),file('bad'),'short'));
  await assert.rejects(fs.stat(file('bad')),{code:'ENOENT'});
});

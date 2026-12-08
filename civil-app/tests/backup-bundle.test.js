import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createBundle,recoverBundle}=require('../scripts/core/backup-bundle.cjs');
const passphrase='synthetic-only-'+ 'x'.repeat(32);
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'civil-bundle-test-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=name=>path.join(dir,name),components={database:file('db'),storage:file('files')};
 await fs.writeFile(components.database,'synthetic database');await fs.writeFile(components.storage,'synthetic storage');
 const options={environment:'qa-civil',backupId:'fixture1',passphrase};
 await createBundle({...options,destination:file('bundle'),components});
 return {file,components,options};
}
test('authenticated CIVIL backup bundle verifies and recovers both synthetic components',async t=>{
 const {file,options,components}=await fixture(t);
 const result=await recoverBundle({...options,source:file('bundle'),destination:file('restore')});
 assert.equal(result.verified,true);
 for(const n of ['database','storage'])assert.deepEqual(await fs.readFile(file('restore/'+n)),await fs.readFile(components[n]));
});
test('wrong environment, backup identity, password, tampered component leave no restore output',async t=>{
 const {file,options}=await fixture(t);
 for(const change of [{environment:'other'},{backupId:'other'},{passphrase:'wrong'.repeat(10)}]){
  await assert.rejects(recoverBundle({...options,...change,source:file('bundle'),destination:file('restore')}));
  await assert.rejects(fs.stat(file('restore')),{code:'ENOENT'});
 }
 await fs.appendFile(file('bundle/storage.enc'),'tampered');
 await assert.rejects(recoverBundle({...options,source:file('bundle'),destination:file('restore')}));
 await assert.rejects(fs.stat(file('restore')),{code:'ENOENT'});
});
test('existing backups and recovery targets are never overwritten',async t=>{
 const {file,options,components}=await fixture(t);
 await assert.rejects(createBundle({...options,destination:file('bundle'),components}),{code:'EEXIST'});
 await fs.mkdir(file('restore'));await fs.writeFile(file('restore/keep'),'keep');
 await assert.rejects(recoverBundle({...options,source:file('bundle'),destination:file('restore')}),{code:'EEXIST'});
 assert.equal(await fs.readFile(file('restore/keep'),'utf8'),'keep');
});

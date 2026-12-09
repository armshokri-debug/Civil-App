'use strict';
// A CIVIL-specific authenticated manifest binds the encrypted components to
// a single environment and backup identity. Never connects to a DB or restores SQL.
const fs=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const {encryptFile,decryptFile,sha256File}=require('./backup-crypto.cjs');
const names=['database','storage'];
const safe=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
async function regular(file){
  const stat=await fs.lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('Regular file required');
  return stat;
}
async function stage(parent,work){
  const dir=await fs.mkdtemp(path.join(parent,'.civil-bundle-'));
  try{return await work(dir);}finally{await fs.rm(dir,{recursive:true,force:true});}
}
// Exclusive destination directory. Publish marker last; incomplete bundles are
// rejected. Caller must supply a private parent directory on a trusted filesystem.
async function createBundle({destination,environment,backupId,components,passphrase}){
  if(!safe(environment)||!safe(backupId)||!components||!names.every(n=>typeof components[n]==='string'))throw Error('Invalid CIVIL backup identity');
  await fs.mkdir(destination,{mode:0o700});
  let complete=false;
  try{
    await stage(path.dirname(path.resolve(destination)),async tmp=>{
      const entries=[];
      for(const name of names){
        const source=components[name],plain=path.join(tmp,name+'.plain'),encrypted=path.join(destination,name+'.enc');
        await regular(source);
        await fs.copyFile(source,plain);
        await fs.chmod(plain,0o600);
        await encryptFile(plain,encrypted,passphrase);
        entries.push({name,bytes:(await regular(plain)).size,plaintextSha256:await sha256File(plain),encryptedSha256:await sha256File(encrypted)});
      }
      const manifest={format:'CIVIL-BUNDLE-1',environment,backupId,components:entries};
      const file=path.join(tmp,'manifest.json');
      await fs.writeFile(file,JSON.stringify(manifest),{mode:0o600,flag:'wx'});
      await encryptFile(file,path.join(destination,'manifest.enc'),passphrase);
    });
    complete=true;
  }finally{if(!complete)await fs.rm(destination,{recursive:true,force:true});}
}
async function recoverBundle({source,destination,environment,backupId,passphrase}){
  if(!safe(environment)||!safe(backupId))throw Error('Invalid recovery identity');
  const sourceStat=await fs.lstat(source);
  if(!sourceStat.isDirectory()||sourceStat.isSymbolicLink())throw Error('Invalid bundle directory');
  const manifestFile=path.join(source,'manifest.enc');
  if((await regular(manifestFile)).size>32768)throw Error('Invalid manifest size');
  return stage(path.dirname(path.resolve(destination)),async tmp=>{
    const manifestPath=path.join(tmp,'manifest.json');
    await decryptFile(manifestFile,manifestPath,passphrase);
    const manifest=JSON.parse(await fs.readFile(manifestPath,'utf8'));
    if(manifest.format!=='CIVIL-BUNDLE-1'||manifest.environment!==environment||manifest.backupId!==backupId||!Array.isArray(manifest.components)||manifest.components.length!==2)throw Error('Backup identity mismatch');
    for(const name of names){
      const entries=manifest.components.filter(c=>c?.name===name);
      if(entries.length!==1)throw Error('Invalid component manifest');
      const entry=entries[0],encrypted=path.join(source,name+'.enc'),plain=path.join(tmp,name);
      if(!Number.isSafeInteger(entry.bytes)||entry.bytes<0||![/^[a-f0-9]{64}$/, /^[a-f0-9]{64}$/].every((r,i)=>r.test(i?entry.encryptedSha256:entry.plaintextSha256)))throw Error('Invalid component manifest');
      await regular(encrypted);
      if(await sha256File(encrypted)!==entry.encryptedSha256)throw Error('Encrypted checksum mismatch');
      await decryptFile(encrypted,plain,passphrase);
      if((await regular(plain)).size!==entry.bytes||await sha256File(plain)!==entry.plaintextSha256)throw Error('Plaintext checksum mismatch');
    }
    await fs.mkdir(destination,{mode:0o700});
    let complete=false;
    try{
      for(const name of names)await fs.link(path.join(tmp,name),path.join(destination,name));
      complete=true;
    }finally{if(!complete)await fs.rm(destination,{recursive:true,force:true});}
    return {environment,backupId,verified:true};
  });
}
module.exports={createBundle,recoverBundle};

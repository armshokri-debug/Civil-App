'use strict';
// Reused from Pure Function scripts/backup/backup-lib.cjs at bb94d7e9e12c5a2cb88ca58b99af384f79ff5f81.
// The PFBK1 wire format, scrypt parameters and streaming SHA-256 are retained.
// File publication is hardened: a private temporary directory and no overwrite.
// Server-side only. No provider, database, app credentials or fitness dependencies.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');

const MAGIC = Buffer.from('PFBK1', 'ascii');
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN; // 33 bytes
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function derive(passphrase,salt){
  if(typeof passphrase!=='string'||passphrase.length<32){
    throw Error('Backup passphrase must be at least 32 characters.');
  }
  return crypto.scryptSync(passphrase,salt,32,SCRYPT_PARAMS);
}

// A completed, authenticated file is published atomically without replacing
// an existing backup or recovery output. Temporary plaintext is private.
async function publish(outputPath,write){
  const destination=path.resolve(outputPath);
  const dir=await fs.promises.mkdtemp(path.join(path.dirname(destination),'.civil-backup-'));
  const temporary=path.join(dir,'payload');
  try{
    await write(temporary);
    await fs.promises.link(temporary,destination);
  }finally{
    await fs.promises.rm(dir,{recursive:true,force:true});
  }
}

async function encryptFile(inputPath,outputPath,passphrase){
  const salt=crypto.randomBytes(SALT_LEN);
  const iv=crypto.randomBytes(IV_LEN);
  const key=derive(passphrase,salt);
  let cipher;
  try{cipher=crypto.createCipheriv('aes-256-gcm',key,iv);}
  finally{key.fill(0);}
  await publish(outputPath,temporary=>pipeline(
    fs.createReadStream(inputPath),
    async function* (source){
      yield Buffer.concat([MAGIC,salt,iv]);
      for await(const chunk of source)yield cipher.update(chunk);
      yield cipher.final();
      yield cipher.getAuthTag();
    },
    fs.createWriteStream(temporary,{flags:'wx',mode:0o600})
  ));
}

async function readExact(handle,buffer,position){
  let offset=0;
  while(offset<buffer.length){
    const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,position+offset);
    if(bytesRead===0)throw Error('Encrypted backup is truncated.');
    offset+=bytesRead;
  }
}

async function decryptFile(inputPath,outputPath,passphrase){
  const handle=await fs.promises.open(inputPath,'r');
  try{
    const stat=await handle.stat();
    if(!stat.isFile()||stat.size<HEADER_LEN+TAG_LEN)throw Error('Encrypted backup is truncated or invalid.');
    const header=Buffer.alloc(HEADER_LEN),tag=Buffer.alloc(TAG_LEN);
    await readExact(handle,header,0);
    await readExact(handle,tag,stat.size-TAG_LEN);
    if(!header.subarray(0,MAGIC.length).equals(MAGIC))throw Error('Unrecognized backup encryption header.');
    const salt=header.subarray(MAGIC.length,MAGIC.length+SALT_LEN);
    const iv=header.subarray(MAGIC.length+SALT_LEN,HEADER_LEN);
    const key=derive(passphrase,salt);
    let decipher;
    try{decipher=crypto.createDecipheriv('aes-256-gcm',key,iv);}
    finally{key.fill(0);}
    decipher.setAuthTag(tag);
    const end=stat.size-TAG_LEN-1;
    await publish(outputPath,async temporary=>{
      if(end<HEADER_LEN){
        await fs.promises.writeFile(temporary,decipher.final(),{flag:'wx',mode:0o600});
      }else{
        await pipeline(handle.createReadStream({start:HEADER_LEN,end,autoClose:false}),decipher,
          fs.createWriteStream(temporary,{flags:'wx',mode:0o600}));
      }
    });
  }finally{await handle.close();}
}

module.exports={sha256File,encryptFile,decryptFile};

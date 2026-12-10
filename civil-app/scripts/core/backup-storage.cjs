'use strict';
// Packs real Storage object files (relative bucket paths, sizes, SHA-256
// digests and bytes) into one component file for backup-bundle.cjs, and
// unpacks them into an isolated destination with full path/size/hash
// verification. No network, provider or service credentials; no overwrite.
const fs=require('node:fs/promises');
const streams=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {pipeline}=require('node:stream/promises');

const FORMAT='CIVIL-STORAGE-1';
const MAGIC=FORMAT+'\n';
const MANIFEST_LIMIT=4*1024*1024;
const MAX_SEGMENTS=16;
const SEGMENT=/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const SHA=/^[a-f0-9]{64}$/;

// Bucket object paths are strictly relative POSIX paths of whitelisted
// segments; traversal, absolute paths, backslashes and control characters
// are rejected without echoing the rejected value.
function assertObjectPath(value){
  if(typeof value!=='string'||value.length===0||value.length>400)throw Error('Invalid Storage object path');
  if(value.includes('\\')||value.includes('\0'))throw Error('Invalid Storage object path');
  const segments=value.split('/');
  if(segments.length>MAX_SEGMENTS)throw Error('Invalid Storage object path');
  for(const segment of segments)if(!SEGMENT.test(segment))throw Error('Invalid Storage object path');
  return segments;
}

async function sha256File(file){
  const hash=crypto.createHash('sha256');
  for await(const chunk of streams.createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}

async function packStorage(sourceDir,outputPath){
  const root=path.resolve(sourceDir);
  const rootStat=await fs.lstat(root);
  if(!rootStat.isDirectory()||rootStat.isSymbolicLink())throw Error('Storage source must be a real directory');
  const objects=[];
  let offset=0;
  const walk=async rel=>{
    const entries=await fs.readdir(path.join(root,rel),{withFileTypes:true});
    entries.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
    for(const entry of entries){
      if(entry.isSymbolicLink())throw Error('Refusing symlinked Storage entry');
      const relPath=rel?rel+'/'+entry.name:entry.name;
      assertObjectPath(relPath);
      const full=path.join(root,relPath);
      const stat=await fs.lstat(full);
      if(stat.isDirectory()){await walk(relPath);continue;}
      if(!stat.isFile())throw Error('Refusing non-regular Storage entry');
      objects.push({path:relPath,size:stat.size,sha256:await sha256File(full),offset});
      offset+=stat.size;
    }
  };
  await walk('');
  const manifest=JSON.stringify({format:FORMAT,objects})+'\n';
  if(Buffer.byteLength(manifest)>MANIFEST_LIMIT)throw Error('Storage manifest too large');
  const header=Buffer.concat([Buffer.from(MAGIC,'ascii'),Buffer.from(manifest,'utf8')]);
  const destination=path.resolve(outputPath);
  const temporaryParent=await fs.mkdtemp(path.join(path.dirname(destination),'.civil-storage-'));
  try{
    const temporary=path.join(temporaryParent,'payload');
    const out=streams.createWriteStream(temporary,{flags:'wx',mode:0o600});
    let failure=null;out.on('error',error=>{failure=error;});
    const wait=()=>new Promise((resolve,reject)=>{out.once('drain',resolve);out.once('error',reject);});
    const put=async buffer=>{if(!out.write(buffer)&&!failure)await wait();};
    const copy=async file=>{
      const read=streams.createReadStream(file);
      read.on('error',error=>out.destroy(error));
      for await(const piece of read){
        if(failure)break;
        await put(piece);
      }
    };
    await put(header);
    for(const object of objects)await copy(path.join(root,object.path));
    await new Promise((resolve,reject)=>{out.end(()=>resolve());out.once('error',error=>reject(error));});
    if(failure)throw failure;
    await fs.link(temporary,destination);
  }finally{await fs.rm(temporaryParent,{recursive:true,force:true});}
  return {format:FORMAT,objects:objects.length,bytes:offset};
}

async function readLine(handle,limit,position){
  const buffer=Buffer.alloc(limit);
  const {bytesRead}=await handle.read(buffer,0,limit,position);
  const end=buffer.subarray(0,bytesRead).indexOf(0x0A);
  if(end<0)throw Error('Storage component manifest is too large or missing');
  return buffer.subarray(0,end);
}

async function unpackStorage(sourceFile,destination,{expectedPaths}={}){
  const stat=await fs.lstat(sourceFile);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('Invalid Storage component file');
  const handle=await fs.open(sourceFile,'r');
  let staged=null;
  try{
    const magicLine=await readLine(handle,MAGIC.length+MANIFEST_LIMIT+1,0);
    if(magicLine.toString('ascii')!==FORMAT)throw Error('Unrecognized Storage component header');
    const manifestLine=await readLine(handle,MANIFEST_LIMIT+1,MAGIC.length);
    const manifest=JSON.parse(manifestLine.toString('utf8'));
    if(manifest?.format!==FORMAT||!Array.isArray(manifest.objects))throw Error('Invalid Storage component manifest');
    // Data begins after the magic line's newline and the manifest line's
    // newline, not after the magic text itself.
    const dataStart=MAGIC.length+manifestLine.length+1;
    const seen=new Set();
    let expected=0;
    for(const object of manifest.objects){
      if(!object||typeof object!=='object')throw Error('Invalid Storage component manifest');
      assertObjectPath(object.path);
      if(seen.has(object.path))throw Error('Duplicate Storage object path');
      seen.add(object.path);
      if(!Number.isSafeInteger(object.size)||object.size<0||!SHA.test(object.sha256||''))throw Error('Invalid Storage component manifest');
      if(object.offset!==expected)throw Error('Non-contiguous Storage component data');
      expected+=object.size;
      if(dataStart+expected>stat.size)throw Error('Storage component is truncated');
    }
    if(Array.isArray(expectedPaths)){
      const wanted=Array.from(new Set(expectedPaths));
      if(wanted.length!==seen.size||wanted.some(p=>!seen.has(p)))throw Error('Recovered Storage object paths do not match the expected set');
    }
    if(dataStart+expected!==stat.size)throw Error(`Unexpected bytes after Storage objects: file=${stat.size} dataStart=${dataStart} declared=${expected} objects=${manifest.objects.length}`);
    staged=await fs.mkdtemp(path.join(path.dirname(path.resolve(destination)),'.civil-restore-'));
    for(const object of manifest.objects){
      const segments=assertObjectPath(object.path);
      const target=path.join(staged,...segments);
      await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
      const hash=crypto.createHash('sha256');
      let written=0;
      const read=handle.createReadStream({start:dataStart+object.offset,end:dataStart+object.offset+object.size-1,autoClose:false});
      const write=streams.createWriteStream(target,{flags:'wx',mode:0o600});
      await pipeline(read,async function*(source){
        for await(const chunk of source){hash.update(chunk);written+=chunk.length;yield chunk;}
      },write);
      if(written!==object.size||hash.digest('hex')!==object.sha256)throw Error('Recovered Storage object does not match its manifest');
    }
    await handle.close();
    await fs.mkdir(destination,{mode:0o700});
    let linked=false;
    try{
      for(const object of manifest.objects){
        const segments=assertObjectPath(object.path);
        await fs.mkdir(path.join(destination,...segments.slice(0,-1)),{recursive:true,mode:0o700});
        await fs.link(path.join(staged,...segments),path.join(destination,...segments));
      }
      linked=true;
    }finally{if(!linked)await fs.rm(destination,{recursive:true,force:true});}
    await fs.rm(staged,{recursive:true,force:true});staged=null;
    return {format:FORMAT,objects:manifest.objects.length,bytes:expected};
  }finally{
    if(staged)await fs.rm(staged,{recursive:true,force:true}).catch(()=>{});
    await handle.close().catch(()=>{});
  }
}

module.exports={FORMAT,assertObjectPath,packStorage,unpackStorage};

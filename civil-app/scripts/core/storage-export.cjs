'use strict';
// Direct authenticated Supabase Storage export and isolated restoration for
// the CIVIL bucket: paginated object listing, per-object integrity against
// the listed metadata, content-type round trip through a reserved metadata
// object, and the same CIVIL-STORAGE-1 pack format as every other backup
// component. The service key arrives only through the caller's environment
// and is never logged, returned or written to disk.
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {unpackStorage,assertObjectPath}=require('./backup-storage.cjs');

const LIST_LIMIT=1000;
const MAX_OBJECTS=100000;
const MAX_OBJECT_BYTES=64*1024*1024;
const MAX_TOTAL_BYTES=1024*1024*1024;
const METADATA_NAME='civil-storage-metadata.json';

function createStorageClient({url,key,fetch:fetchImpl=fetch,bucket='civil-media',listLimit=LIST_LIMIT}={}){
  if(typeof url!=='string'||!url)throw Error('CIVIL Storage URL required');
  if(typeof key!=='string'||key.length<20)throw Error('CIVIL Storage service key required');
  if(!/^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(bucket))throw Error('Invalid CIVIL Storage bucket');
  if(!Number.isSafeInteger(listLimit)||listLimit<1||listLimit>LIST_LIMIT)throw Error('Invalid CIVIL Storage listing limit');
  let base;
  try{base=new URL(url);}
  catch{throw Error('Invalid CIVIL Storage URL');}
  const doFetch=fetchImpl;
  const objectPath=name=>'/object/'+encodeURIComponent(bucket)+'/'+assertObjectPath(name).map(encodeURIComponent).join('/');
  const call=async(method,apiPath,body,extra={})=>{
    const response=await doFetch(new URL('/storage/v1'+apiPath,base.origin),{
      method,
      headers:{Authorization:'Bearer '+key,apikey:key,...(extra.headers||{})},
      redirect:'error',
      ...(body!==undefined?{body}:{}),
      signal:AbortSignal.timeout(extra.timeoutMs||30000),
    });
    if(!response.ok){
      const error=new Error('CIVIL Storage request failed with status '+response.status);
      error.status=response.status;
      throw error;
    }
    return response;
  };
  return {
    bucket,
    url:base.origin,
    // Paginated listing in deterministic name order; duplicate or malformed
    // entries stop the export instead of silently skipping them.
    async listObjects(){
      const objects=[];
      const pending=[''],seen=new Set();let scanned=0;
      while(pending.length){
        const prefix=pending.pop();
        let offset=0;
        while(true){
          const response=await call('POST','/object/list/'+encodeURIComponent(bucket),
            JSON.stringify({prefix,limit:listLimit,offset,sortBy:{column:'name',order:'asc'}}),
            {headers:{'Content-Type':'application/json'}});
          const page=await response.json();
          if(!Array.isArray(page)||page.length>listLimit)throw Error('Invalid CIVIL Storage listing');
          for(const item of page){
            if(!item||typeof item.name!=='string'||item.name.includes('/'))throw Error('Invalid CIVIL Storage listing entry');
            const name=prefix?prefix+'/'+item.name:item.name;
            assertObjectPath(name);
            if(seen.has(name))throw Error('Duplicate CIVIL Storage listing entry');
            seen.add(name);
            if(++scanned>MAX_OBJECTS)throw Error('CIVIL Storage bucket exceeds the export limit');
            if(name===METADATA_NAME)throw Error('CIVIL Storage bucket contains the reserved metadata name');
            if(item.id===null&&item.metadata===null){pending.push(name);continue;}
            if(typeof item.id!=='string'||!item.id||!item.metadata)throw Error('Invalid CIVIL Storage listing entry');
            const size=item.metadata.size;
            if(!Number.isSafeInteger(size)||size<0)throw Error('Invalid CIVIL Storage listing size');
            if(size>MAX_OBJECT_BYTES)throw Error('CIVIL Storage object exceeds the export size limit');
            objects.push({name,size,contentType:String(item.metadata.mimetype??'application/octet-stream').slice(0,120)});
          }
          if(page.length<listLimit)break;
          offset+=page.length;
        }
      }
      objects.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
      return objects;
    },
    async download(name){
      const response=await call('GET','/object/authenticated'+objectPath(name).slice('/object'.length));
      return Buffer.from(await response.arrayBuffer());
    },
    async upload(name,bytes,contentType){
      assertObjectPath(name);
      if(!Buffer.isBuffer(bytes))throw Error('CIVIL Storage upload requires bytes');
      await call('POST',objectPath(name),bytes,{headers:{'Content-Type':contentType||'application/octet-stream','x-upsert':'false'}});
      return true;
    },
  };
}

// Export every listed object into a private staging directory, verifying
// each download against the listed byte length, then pack the directory —
// including the metadata object — with the standard verified pack format.
async function exportBucketToDirectory(client,{stagingDir,now=new Date().toISOString()}){
  const objects=await client.listObjects();
  if(objects.reduce((sum,object)=>sum+object.size,0)>MAX_TOTAL_BYTES)throw Error('CIVIL Storage export exceeds the total size limit');
  let total=0;
  const metadata={format:'CIVIL-STORAGE-METADATA-1',exportedAt:now,objects:{}};
  for(const object of objects){
    const bytes=await client.download(object.name);
    if(bytes.length!==object.size)throw Error('CIVIL Storage object does not match its listed size');
    total+=bytes.length;
    if(total>MAX_TOTAL_BYTES)throw Error('CIVIL Storage export exceeds the total size limit');
    const segments=assertObjectPath(object.name);
    const target=path.join(stagingDir,...segments);
    await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
    await fs.writeFile(target,bytes,{mode:0o600,flag:'wx'});
    metadata.objects[object.name]={contentType:object.contentType};
  }
  const metadataTarget=path.join(stagingDir,METADATA_NAME);
  // Detect listing drift; this does not replace a quiesced database/Storage snapshot.
  if(JSON.stringify(await client.listObjects())!==JSON.stringify(objects))throw Error('CIVIL Storage listing changed during export');
  await fs.writeFile(metadataTarget,JSON.stringify(metadata),{mode:0o600,flag:'wx'});
  return {objects:objects.length,bytes:total,metadataName:METADATA_NAME};
}

// Restore a recovered storage pack into the live bucket through the
// authenticated client. The pack is unpacked into an isolated private
// directory first; the reserved metadata object carries content types and is
// not uploaded as content.
async function restoreBucketFromPack(client,{packPath,expectedPaths=undefined,skipMetadata=false}){
  const parent=await fs.mkdtemp(path.join(os.tmpdir(),'civil-restore-bucket-'));
  let isolated=null;
  try{
    isolated=path.join(parent,'objects');
    await unpackStorage(packPath,isolated,{expectedPaths});
    let metadata=null;
    try{
      metadata=JSON.parse(await fs.readFile(path.join(isolated,METADATA_NAME),'utf8'));
      if(metadata?.format!=='CIVIL-STORAGE-METADATA-1'||typeof metadata.objects!=='object')throw Error('Invalid storage metadata');
    }catch(error){
      if(error?.code==='ENOENT'&&skipMetadata)metadata=null;
      else if(error?.code==='ENOENT')throw Error('Recovered storage pack has no metadata object');
      else throw error;
    }
    const walk=async(rel)=>{
      const entries=await fs.readdir(path.join(isolated,rel),{withFileTypes:true});
      const names=[];
      for(const entry of entries){
        const relPath=rel?rel+'/'+entry.name:entry.name;
        if(entry.isDirectory())names.push(...await walk(relPath));
        else names.push(relPath);
      }
      return names;
    };
    const names=(await walk('')).filter(name=>name!==METADATA_NAME).sort();
    if(metadata&&JSON.stringify(Object.keys(metadata.objects).sort())!==JSON.stringify(names))throw Error('Storage metadata and pack paths differ');
    if((await client.listObjects()).length!==0)throw Error('Restore target bucket must be empty');
    for(const name of names){
      const bytes=await fs.readFile(path.join(isolated,name));
      await client.upload(name,bytes,metadata?.objects?.[name]?.contentType);
      if(!bytes.equals(await client.download(name)))throw Error('Restored Storage object bytes differ');
    }
    if(JSON.stringify((await client.listObjects()).map(o=>o.name).sort())!==JSON.stringify(names))throw Error('Restored Storage inventory differs');
    return {objects:names.length,metadata:metadata?Object.keys(metadata.objects).length:0};
  }finally{
    if(isolated)await fs.rm(isolated,{recursive:true,force:true}).catch(()=>{});
    await fs.rm(parent,{recursive:true,force:true}).catch(()=>{});
  }
}

module.exports={METADATA_NAME,createStorageClient,exportBucketToDirectory,restoreBucketFromPack};

import {CivilDataError} from './repository.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME=/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;
const TYPES={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
export const MAX_IMAGE_BYTES=5*1024*1024;
const fail=code=>{throw new CivilDataError(code);};
export function caseMediaPath(caseId,name){
 if(typeof caseId!=='string'||!UUID.test(caseId)||typeof name!=='string'||!NAME.test(name))fail('invalid_request');
 return 'case/'+caseId+'/'+name;
}
export async function validateImage(blob){
 if(!(blob instanceof Blob)||!Object.hasOwn(TYPES,blob.type)||blob.size<12||blob.size>MAX_IMAGE_BYTES)fail('invalid_image');
 const bytes=new Uint8Array(await blob.slice(0,12).arrayBuffer());
 const has=(offset,seq)=>seq.every((n,i)=>bytes[offset+i]===n);
 const valid=blob.type==='image/png'?has(0,[137,80,78,71,13,10,26,10]):blob.type==='image/jpeg'?has(0,[255,216,255]):has(0,[82,73,70,70])&&has(8,[87,69,66,80]);
 if(!valid)fail('invalid_image');
 return blob.type;
}
async function checked(fn,write=false){
 let r;
 try{r=await fn();}catch{fail(write?'write_unknown':'read_failed');}
 if(!r||r.error){
  const status=Number(r?.error?.statusCode??r?.error?.status);
  if([401,403,404].includes(status))fail('access_denied');
  if([400,413,415].includes(status))fail('invalid_image');
  fail(write?'write_unknown':'read_failed');
 }
 if(!Object.hasOwn(r,'data'))fail(write?'write_unknown':'read_failed');
 return r.data;
}
export function createCaseMedia(client){
 const bucket=()=>{if(typeof client?.storage?.from!=='function')fail('not_configured');return client.storage.from('civil-media');};
 return Object.freeze({
  async list(caseId){
   const prefix=caseMediaPath(caseId,'placeholder').split('/').slice(0,2).join('/');
   const result=[],seen=new Set();
   for(let offset=0;offset<=500;offset+=100){
    const rows=await checked(()=>bucket().list(prefix,{limit:100,offset,sortBy:{column:'name',order:'asc'}}));
    if(!Array.isArray(rows)||rows.length>100)fail('contract_invalid');
    for(const row of rows){
     if(!row||typeof row.name!=='string'||!NAME.test(row.name)||!row.id||seen.has(row.name))fail('contract_invalid');
     seen.add(row.name);result.push(Object.freeze({name:row.name}));
    }
    if(result.length>500)fail('workspace_limit');
    if(rows.length<100)return Object.freeze(result);
   }
   fail('workspace_limit');
  },
  async upload(caseId,blob,check=()=>{}){
   const type=await validateImage(blob),name=crypto.randomUUID()+'.'+TYPES[type],path=caseMediaPath(caseId,name);
   check();
   const data=await checked(()=>bucket().upload(path,blob,{contentType:type,cacheControl:'0',upsert:false}),true);
   if(data?.path!==path)fail('write_unknown');
   return name;
  },
  async download(caseId,name){
   const path=caseMediaPath(caseId,name);
   const data=await checked(()=>bucket().download(path));
   await validateImage(data);
   return data;
  }
 });
}

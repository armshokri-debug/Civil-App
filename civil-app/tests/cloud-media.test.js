import test from 'node:test';
import assert from 'node:assert/strict';
import {caseMediaPath,validateImage,createCaseMedia,MAX_IMAGE_BYTES} from '../src/lib/cloud/case-media.js';
import {createCloudWorkspace} from '../src/lib/cloud/workspace.js';
const id='00000000-0000-4000-8000-000000000001';
const png=new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLmcAAAAASUVORK5CYII=','base64')],{type:'image/png'});
test('case images enforce strict path, MIME, signature and size',async()=>{
 assert.equal(caseMediaPath(id,'photo.png'),'case/'+id+'/photo.png');
 for(const name of ['../photo.png','sub/photo.png','/x','%2f','..'])assert.throws(()=>caseMediaPath(id,name),{code:'invalid_request'});
 assert.equal(await validateImage(png),'image/png');
 await assert.rejects(validateImage(new Blob(['not an image'],{type:'image/png'})),{code:'invalid_image'});
 await assert.rejects(validateImage(new Blob([png],{type:'text/plain'})),{code:'invalid_image'});
 await assert.rejects(validateImage(new Blob([new Uint8Array(MAX_IMAGE_BYTES+1)],{type:'image/png'})),{code:'invalid_image'});
});
test('private media adapter uploads once with generated name, never overwrites or signs a URL',async()=>{
 let upload;
 const bucket={upload:async(path,blob,opts)=>{upload={path,blob,opts};return {data:{path}};},list:async()=>({data:[{name:'photo.png',id}]}),download:async()=>({data:png})};
 const m=createCaseMedia({storage:{from:name=>{assert.equal(name,'civil-media');return bucket;}}});
 const name=await m.upload(id,png);
 assert.match(name,/^[a-f0-9-]{36}\.png$/);assert.equal(upload.path,'case/'+id+'/'+name);assert.equal(upload.opts.upsert,false);
 assert.deepEqual(await m.list(id),[{name:'photo.png'}]);assert.equal(await m.download(id,'photo.png'),png);
});
test('media read after session change is discarded',async()=>{
 const profile={id,role:'client'},state={status:'ready',profile};
 const gate={state,refresh:async()=>state,invalidate(){}};
 const repo={listCases:async()=>[{id,status:'working'}],getCase:async()=>({id,status:'working'})};
 let release;
 const w=createCloudWorkspace({gate,repository:repo,media:{download:()=>new Promise(r=>release=r)}});
 await w.start();
 const pending=w.readCaseMedia(id,'photo.png');
 while(!release)await Promise.resolve();
 w.stop();release(png);
 await assert.rejects(pending,{code:'session_changed'});
 assert.equal(w.state.status,'signed-out');
});

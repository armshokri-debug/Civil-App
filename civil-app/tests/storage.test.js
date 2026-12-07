import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,workspaceKey} from '../src/lib/domain.js';
import {readPersonal,readRole,saveSnapshot,SCHEMA_VERSION} from '../src/lib/storage.js';
import {initialPortal,portalKey,personalKey} from '../src/lib/roles.js';
const memory=(entries={})=>{const m=new Map(Object.entries(entries));return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}};
test('legacy workspace is retained and upgraded only after a successful write',()=>{
  const legacy={...initial(),orders:[{id:'old',photo:'data:image/png;base64,AAA'}],favorites:['ali']};
  const key=workspaceKey(false),raw=JSON.stringify(legacy),s=memory({[key]:raw});
  const snap=readPersonal(s,null,false);
  assert.deepEqual(snap.data,legacy);assert.equal(s.getItem(key),raw);
  const next={...snap.data,cart:{cement:2}};
  assert.ok(saveSnapshot(s,snap,next).ok);
  assert.equal(JSON.parse(s.getItem(key)).schemaVersion,SCHEMA_VERSION);
  assert.deepEqual(readPersonal(s,null,false).data,next);
});
test('corrupt and newer records remain untouched and writes are refused',()=>{
  const key=workspaceKey(false);
  for(const [raw,issue] of [['{','corrupt'],[JSON.stringify({...initial(),schemaVersion:99}),'future'],['{"orders":[],"favorites":[],"cart":[]}','corrupt']]){
    const s=memory({[key]:raw}),snap=readPersonal(s,null,false);
    assert.equal(snap.issue,issue);assert.equal(saveSnapshot(s,snap,initial()).ok,false);
    assert.equal(s.getItem(key),raw);
  }
});
test('write failure keeps the last persisted snapshot; retry is possible',()=>{
  const s=memory(),snap=readPersonal(s,null,false),next={...snap.data,favorites:['ali']};
  const failure=saveSnapshot({...s,setItem(){throw Error('quota')}},snap,next);
  assert.equal(failure.ok,false);assert.equal(failure.issue,'write');assert.equal(failure.snapshot,snap);
  assert.ok(saveSnapshot(s,snap,next).ok);
});
test('a stale snapshot cannot overwrite an observed intervening write',()=>{
  const s=memory(),a=readPersonal(s,null,false),b=readPersonal(s,null,false);
  const next={...a.data,favorites:['ali']};assert.ok(saveSnapshot(s,a,next).ok);
  const result=saveSnapshot(s,b,{...b.data,favorites:['reza']});
  assert.equal(result.issue,'stale');assert.deepEqual(readPersonal(s,null,false).data,next);
});
test('role records and personal account records stay separate; old messages are upgraded',()=>{
  const role=initialPortal(),actor={role:'client',id:'c01'},other={role:'client',id:'c02'};
  const s=memory({[portalKey]:JSON.stringify(role)});
  const shared=readRole(s);assert.equal(shared.data.orders.length,20);
  assert.ok(shared.data.directMessages.length);assert.equal(s.getItem(portalKey),JSON.stringify(role));
  const a=readPersonal(s,actor,true),b=readPersonal(s,other,true);
  assert.ok(saveSnapshot(s,a,{...a.data,favorites:['ali']}).ok);
  assert.equal(s.getItem(personalKey(other)),null);assert.deepEqual(b.data.favorites,[]);
  assert.ok(saveSnapshot(s,shared,{...shared.data,availability:{ali:false}}).ok);
  assert.equal(readRole(s).data.availability.ali,false);
});
test('unavailable browser storage cannot be mistaken for an empty writable workspace',()=>{
  const s={getItem(){throw Error('blocked')},setItem(){throw Error('must not write')}};
  const snap=readPersonal(s,null,false);assert.equal(snap.issue,'unavailable');
  assert.equal(saveSnapshot(s,snap,initial()).ok,false);
});

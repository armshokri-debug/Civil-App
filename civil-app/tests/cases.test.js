import test from 'node:test';
import assert from 'node:assert/strict';
import {states,nextStatus,statusForStage,stageForStatus} from '../src/lib/cases.js';
import {advance,validateRequest} from '../src/lib/domain.js';
import {allowed,initialPortal,perform,sendDirect} from '../src/lib/roles.js';
import {appendLocal,localMessageAuthor,messageBody} from '../src/lib/messages.js';
test('canonical lifecycle and compatibility projection agree',()=>{
  let state='requested';
  for(const action of ['assign','accept','quote','approve','start','submit','confirm'])state=nextStatus(state,action);
  assert.equal(state,'done');assert.equal(Object.keys(states).length,9);
  assert.throws(()=>nextStatus('offered','approve'));
  assert.throws(()=>nextStatus('cancelled','message'));
  assert.throws(()=>nextStatus('constructor','approve'));
  for(let stage=0;stage<4;stage++)assert.equal(stageForStatus(statusForStage(stage)),stage);
  let order={stage:0,expert:'ali'};
  for(let stage=1;stage<=3;stage++){order=advance(order);assert.equal(order.stage,stage);}
});
test('role permission checks stay separate from the demo projection',()=>{
  const data=initialPortal(),o=data.orders[0],actor={role:'admin',id:'owner-demo'};
  assert.deepEqual(allowed(actor,{...o,status:'unknown'}),[]);
  assert.throws(()=>perform(data,actor,o.id,'confirm'));
  assert.ok(data.orders.every(o=>/^c\d{2}$/.test(o.clientId)));
});
test('legacy local messages keep their authors; new text shares validation',()=>{
  assert.equal(localMessageAuthor({demo:true}),'expert');
  assert.equal(localMessageAuthor({text:'old'}),'client');
  const m=appendLocal([],'ali','  سلام  ','2026-12-07T00:00:00Z');
  assert.equal(m[0].text,'سلام');assert.equal(m[0].from,'client');
  assert.throws(()=>messageBody('   '));
});
test('invalid request categories and budgets are rejected in the showcase',()=>{
 const d={category:'electric',address:'قشم',description:'توضیح کافی برای درخواست'};
 assert.ok(validateRequest(d));assert.ok(!validateRequest({...d,category:'material'}));assert.ok(!validateRequest({...d,budget:-1}));
});
test('duplicate direct message IDs are rejected without changing the source',()=>{
 const actor={role:'client',id:'c01'},d=initialPortal();
 const one=sendDirect(d,actor,'c01','ali','سلام','2026-12-07T00:00:00Z','once');
 assert.throws(()=>sendDirect(one,actor,'c01','ali','دوباره','2026-12-07T00:00:00Z','once'));
 assert.equal(one.directMessages.filter(m=>m.id==='once').length,1);
});

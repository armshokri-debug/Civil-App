import test from 'node:test';import assert from 'node:assert/strict';import {initial,restore,validateRequest,createOrder,advance,cartTotal,estimate} from '../src/lib/domain.js';import {products} from '../src/data/catalog.js';
test('invalid request rejected',()=>assert.throws(()=>createOrder({},'1')));test('valid request and sequential progress',()=>{const o=createOrder({category:'electric',address:'قشم',description:'نصب پریز جدید',expert:'ali'},'1');assert.equal(o.stage,0);assert.equal(advance(advance(advance(o))).stage,3);assert.equal(advance(advance(advance(advance(o)))).stage,3)});test('expert required before advancement',()=>assert.throws(()=>advance({stage:0,expert:''})));test('cost range uses inputs',()=>{assert.deepEqual(estimate(150,100,200),[15000,30000]);assert.throws(()=>estimate(0,100,200));assert.throws(()=>estimate(150,200,100))});test('cart arithmetic',()=>assert.equal(cartTotal({cement:2,steel:3},products),622700));test('corrupt storage falls back',()=>assert.deepEqual(restore({getItem:()=>'{'}),initial()));test('stored state survives reload',()=>assert.deepEqual(restore({getItem:()=>JSON.stringify({...initial(),favorites:['ali']})}).favorites,['ali']));

test('named projects reuse the request lifecycle without changing legacy service records', () => {
  const request = {category:'contract',address:'قشم',description:'توضیحات ساخت ویلای نمونه',expert:'ali'};
  assert.throws(() => createOrder({...request,kind:'project',projectName:'  '},'project'));
  assert.equal(createOrder(request,'service').kind,undefined);
  const project = createOrder({...request,kind:'project',projectName:' ویلای ساحلی '},'project');
  assert.equal(project.projectName,'ویلای ساحلی');
  assert.equal(advance(project).kind,'project');
});

import test from 'node:test';import assert from 'node:assert/strict';
import {initialPortal,createCase,perform,visibleOrders,allowed,canRead} from '../src/lib/roles.js';
const client={role:'client',id:'c01'},other={role:'client',id:'c02'},expert={role:'expert',id:'d10'},wrong={role:'expert',id:'d8'},admin={role:'admin',id:'owner-demo'};
test('role lifecycle, ownership, assignment, approval and handover',()=>{
 let data=initialPortal();const id='TEST-ROLE';
 data=createCase(data,client,{title:'تست برق',description:'توضیح کافی برای درخواست آزمایشی',address:'قشم',category:'electric'},'2026-12-07T00:00:00Z',id);
 const get=()=>data.orders.find(o=>o.id===id);
 const act=(a,x,p)=>data=perform(data,a,id,x,p);
 assert.equal(get().status,'requested');assert.ok(!canRead(other,get()));assert.ok(!canRead(wrong,get()));assert.ok(visibleOrders(client,data).every(o=>o.clientId==='c01'));
 assert.throws(()=>act(other,'cancel'));assert.throws(()=>act(client,'assign',{expert:'d10'}));assert.throws(()=>act(admin,'assign',{expert:'d8'}));
 act(admin,'assign',{expert:'d10'});assert.equal(get().status,'offered');assert.throws(()=>act(wrong,'accept'));act(expert,'accept');assert.throws(()=>act(expert,'start'));assert.throws(()=>act(expert,'quote',{amount:0}));act(expert,'quote',{amount:500000});assert.throws(()=>act(expert,'approve'));act(client,'approve');act(expert,'start');act(expert,'report',{text:'گزارش پیشرفت'});act(expert,'submit',{text:'انجام شد'});assert.throws(()=>act(expert,'confirm'));act(client,'rework',{text:'اصلاح لازم است'});act(expert,'submit',{text:'اصلاح شد'});act(client,'confirm');act(client,'review',{rating:5,text:'مناسب'});assert.equal(get().status,'done');assert.equal(get().review.rating,5);assert.throws(()=>act(client,'review',{rating:5}));
 assert.ok(get().events.length>=12);
});
test('seeded role demo scopes and denial by default',()=>{const d=initialPortal();assert.equal(visibleOrders(admin,d).length,20);assert.equal(new Set(d.orders.map(o=>o.clientId)).size,10);assert.ok(visibleOrders(expert,d).every(o=>o.expert===expert.id||o.team.includes(expert.id)));assert.deepEqual(allowed({role:'admin',id:'invalid'},d.orders[0]),[]);assert.throws(()=>createCase(d,expert,{}));});

import {threadsFor,sendDirect,stageForStatus} from '../src/lib/roles.js';
test('direct inbox is scoped and expert replies reach the initiating client',()=>{let d=initialPortal();const c={role:'client',id:'c02'},e={role:'expert',id:'d10'};assert.ok(threadsFor(e,d).some(t=>t.client==='c02'));d=sendDirect(d,e,'c02','d10','پاسخ نمونه','2026-12-07T00:00:00Z','TEST-MSG');assert.equal(threadsFor(c,d).find(t=>t.expert==='d10').messages.at(-1).text,'پاسخ نمونه');assert.throws(()=>sendDirect(d,e,'c01','ali','خطا'));assert.throws(()=>sendDirect(d,e,'c03','d10','خطا'));assert.ok(!threadsFor({role:'client',id:'c03'},d).length);assert.equal(stageForStatus('submitted'),2);assert.equal(stageForStatus('done'),3);});

test('original project budget and name survive role-aware submission',()=>{const input={kind:'project',title:'ویلای نمونه',category:'contract',address:'قشم',description:'توضیح کافی برای پروژه',budget:'250000000'};const d=createCase(initialPortal(),{role:'client',id:'c01'},input,'2026-12-07T00:00:00Z','BUDGET-TEST');assert.equal(d.orders[0].projectName,'ویلای نمونه');assert.equal(d.orders[0].budget,250000000);assert.throws(()=>createCase(d,{role:'client',id:'c01'},{...input,budget:-1}));});

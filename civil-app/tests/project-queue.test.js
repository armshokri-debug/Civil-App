import test from 'node:test';
import assert from 'node:assert/strict';
import {projectQueue,availableCaseActions,normalizeCaseSearch} from '../src/lib/project-queue.js';
const admin={id:'a',role:'admin'},client={id:'c',role:'client'},expert={id:'e',role:'expert'};
const item=(id,status,extras={})=>({id,status,clientId:'c',expert:'e',kind:'project',category:'electric',title:'پروژه '+id,address:'قشم',...extras});
test('queue uses canonical role actions, excluding cancellation and chat from actionable work',()=>{
 const rows=[item('1','requested'),item('2','offered'),item('3','quoted'),item('4','working'),item('5','done'),item('6','cancelled')];
 assert.deepEqual(projectQueue(rows,{actor:admin,filter:'action'}).visible.map(x=>x.id),['1','2']);
 assert.deepEqual(projectQueue(rows,{actor:expert,filter:'action'}).visible.map(x=>x.id),['2','4']);
 assert.deepEqual(projectQueue(rows,{actor:client,filter:'action'}).visible.map(x=>x.id),['3','5']);
 assert.deepEqual(availableCaseActions({id:'other',role:'client'},rows[2]),[]);
 assert.deepEqual(availableCaseActions(client,item('7','done',{review:{rating:5}})),[]);
 assert.equal(projectQueue(rows,{actor:null,filter:'action'}).visible.length,0);
});
test('queue separates delivered, cancelled and active and preserves old personal stage records',()=>{
 const rows=[item('1','cancelled'),item('2','done'),item('3','working',{kind:'service'}),{id:'4',stage:3,kind:'project'},{id:'5',stage:0,kind:'service'}];
 const result=projectQueue(rows,{filter:'active'});
 assert.deepEqual(result.visible.map(x=>x.id),['3','5']);
 assert.deepEqual(result.counts,{all:5,project:3,service:2,active:2,action:0,done:2,cancelled:1});
 assert.equal(projectQueue(rows,{filter:'done'}).visible.length,2);
});
test('Persian and Arabic characters and digits normalize; search combines with filters without mutation',()=>{
 const rows=Object.freeze([Object.freeze(item('PF-12','working',{title:'کف‌سازی ۱۲'})),Object.freeze(item('PF-13','done',{title:'کف سازی ۱۳'}))]);
 assert.equal(normalizeCaseSearch(' كف‌سازي ١٢ '),'کف سازی 12');
 assert.deepEqual(projectQueue(rows,{query:'كف سازي ١٢ قشم',filter:'active'}).visible.map(x=>x.id),['PF-12']);
 assert.equal(projectQueue(rows,{query:'PF-12',filter:'done'}).visible.length,0);
 assert.equal(projectQueue(rows,{query:'unknown'}).visible.length,0);
 assert.equal(rows[0].id,'PF-12');
});

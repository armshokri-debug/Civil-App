import test from 'node:test';
import assert from 'node:assert/strict';
import {createInviteAdmission} from '../server/core/invite-admission.js';
function response(){return {writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=body;}};}
test('admission bounds concurrent work without queueing and releases on success and failure',async()=>{
 let release,calls=0;
 const gate=createInviteAdmission(async()=>{calls++;if(calls===1)await new Promise(r=>{release=r;});if(calls===2)throw Error('fixture');},{maxActive:1,burst:10,clock:()=>0});
 const first=gate({},response());
 const busy=response();await gate({},busy);assert.equal(busy.status,503);assert.equal(calls,1);assert.equal(busy.headers['Cache-Control'],'no-store');
 release();await first;
 await assert.rejects(gate({},response()),/fixture/);
 await gate({},response());assert.equal(calls,3);
});
test('admission rate limit precedes handler and refills with monotonic time',async()=>{
 let now=0,calls=0;
 const gate=createInviteAdmission(async()=>{calls++;},{burst:2,perMinute:60,clock:()=>now});
 await gate({},response());await gate({},response());
 const limited=response();await gate({},limited);assert.equal(limited.status,429);assert.equal(calls,2);
 now=999;const stillLimited=response();await gate({},stillLimited);assert.equal(stillLimited.status,429);
 now=1000;await gate({},response());assert.equal(calls,3);
 now=999;const invalid=response();await gate({},invalid);assert.equal(invalid.status,503);assert.equal(calls,3);
});
test('invalid limiter configuration fails at startup',()=>{
 for(const options of [{maxActive:0},{burst:1.5},{perMinute:Infinity},{clock:()=>NaN}])assert.throws(()=>createInviteAdmission(()=>{},options));
});

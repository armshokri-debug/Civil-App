import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalMailReader} from './local-mail.mjs';
const email='civil-mail-00000000-0000-4000-8000-000000000001@example.test';
const token='0123456789abcdef0123456789abcdef';
const status={MAILPIT_URL:'http://127.0.0.1:54324'};
test('mail capture accepts only exact recipient, expected subject and trusted token link',async()=>{
 const message={ID:'fixture',To:[{Address:email}],Subject:'CIVIL email confirmation',HTML:'<a href="http://127.0.0.1:4175/?verify='+token+'">Confirm</a>'};
 let checks=0;
 const read=createLocalMailReader(status,{checkAuthState:async(e,k)=>{assert.equal(e,email);assert.equal(k,'verify');checks++;},fetchImpl:async url=>({status:200,json:async()=>url.includes('/messages?')?{messages:[message]}:message})});
 assert.equal(await read(email,'verify'),'http://127.0.0.1:4175/?verify='+token);
 assert.equal(checks,1);
});
test('mail capture diagnoses unexpected subject without following the link',async()=>{
 const read=createLocalMailReader(status,{fetchImpl:async()=>({status:200,json:async()=>({messages:[{To:[{Address:email}],Subject:'Default subject'}]})})});
 await assert.rejects(read(email,'verify'),{code:'mail_subject_mismatch'});
});
test('mail capture checks provider account state before polling and rejects external catcher',async()=>{
 assert.throws(()=>createLocalMailReader({MAILPIT_URL:'https://external.example.test/'}));
 const read=createLocalMailReader(status,{checkAuthState:async()=>{throw Object.assign(Error('unconfirmed fixture not issued'),{code:'signup_confirmation_not_issued'});},fetchImpl:async()=>{throw Error('must not poll');}});
 await assert.rejects(read(email,'verify'),{code:'signup_confirmation_not_issued'});
});

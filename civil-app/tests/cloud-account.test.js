import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAccountLink,cleanAccountUrl,validPassword,createAccountService} from '../src/lib/auth/account.js';
const url='https://civil.example.test/app/',token='00000000-0000-4000-8000-000000000001',hash='0123456789abcdef0123456789abcdef';
test('account links distinguish provider hashes and CIVIL UUID invitations, strip credentials and reject ambiguous flows',()=>{
 assert.deepEqual(parseAccountLink(url+'?invite='+token),{kind:'invite',token});
 assert.deepEqual(parseAccountLink(url+'?reset='+hash),{kind:'reset',token:hash});
 assert.deepEqual(parseAccountLink(url+'?verify='+hash),{kind:'verify',token:hash});
 for(const q of ['?reset='+hash+'&invite='+token,'?reset='+hash+'&reset='+hash,'?invite=no','#access_token=secret','?code=abc','?token_hash='+hash])assert.deepEqual(parseAccountLink(url+q),{kind:'invalid'});
 assert.equal(cleanAccountUrl(url+'?reset='+hash+'#secret'),url);
 assert.equal(parseAccountLink(url),null);
 assert.equal(validPassword('SyntheticPass123!','SyntheticPass123!'),true);
 assert.equal(validPassword('short','short'),false);
 assert.equal(validPassword('SyntheticPass123!','mismatch'),false);
});
test('account reset cannot mutate a different or unverified identity',async()=>{
 let writes=0;
 const client={from(){throw Error('unused');},rpc(){throw Error('unused');},auth:{getUser:async()=>({data:{user:{id:token,email_confirmed_at:'2026-01-01'}}}),updateUser:async()=>{writes++;return {data:{user:{id:token}}};}}};
 const a=createAccountService(client);
 await assert.rejects(a.reset('foreign','SyntheticPass123!','SyntheticPass123!'),{code:'auth_unverified'});
 await assert.rejects(a.reset(token,'short','short'),{code:'password_invalid'});
 assert.equal(writes,0);
 await a.reset(token,'SyntheticPass123!','SyntheticPass123!');assert.equal(writes,1);
});
test('signup does not request a role or accept redirect parameters from the current URL',async()=>{
 let input;
 const client={from(){throw Error('unused');},rpc(){throw Error('unused');},auth:{signUp:async value=>{input=value;return {data:{user:{id:token}}};}}};
 await createAccountService(client).signup('fixture@example.test','SyntheticPass123!','SyntheticPass123!','Fixture',url+'?invite='+token);
 assert.equal(input.options.emailRedirectTo,url);
 assert.deepEqual(input.options.data,{display_name:'Fixture'});
});

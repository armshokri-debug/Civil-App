import test from 'node:test';
import assert from 'node:assert/strict';
import {readCloudConfig} from '../src/lib/cloud/config.js';
test('explicit cloud configuration accepts only public HTTPS or local API origins',()=>{
 const token=role=>['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({role})).toString('base64url'),'signature'].join('.');
 assert.equal(readCloudConfig('http://127.0.0.1:54321',token('anon')).url,'http://127.0.0.1:54321');
 assert.equal(readCloudConfig('https://civil.example.test','sb_publishable_fixture').key,'sb_publishable_fixture');
 for(const url of ['http://civil.example.test','https://user:pw@civil.example.test','https://civil.example.test/rest/v1','https://civil.example.test?key=x'])assert.throws(()=>readCloudConfig(url,token('anon')));
 for(const key of [token('service_role'),'sb_secret_fixture','invalid',''])assert.throws(()=>readCloudConfig('https://civil.example.test',key));
});

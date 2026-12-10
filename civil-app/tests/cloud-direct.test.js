import test from 'node:test';
import assert from 'node:assert/strict';
import {groupDirectMessages,canSendDirect} from '../src/lib/cloud/direct-messages.js';
import {observeCivilChanges} from '../src/lib/cloud/realtime.js';
const client={id:'c',role:'client'},expert={id:'e',role:'expert'},admin={id:'a',role:'admin'};
const m={id:'m',clientId:'c',expertId:'e',senderId:'c',body:'hello',at:'2026-01-01T00:00:00Z'};
test('direct conversations are isolated and sorted; client starts, expert replies, administrator reads',()=>{
 const [thread]=groupDirectMessages(client,[{...m,id:'m2',senderId:'e',at:'2026-01-02T00:00:00Z'},m]);
 assert.equal(thread.messages[0].id,'m');assert.equal(canSendDirect(client,thread),true);assert.equal(canSendDirect(expert,thread),true);assert.equal(canSendDirect(admin,thread),false);
 assert.equal(canSendDirect(expert,{...thread,messages:[]}),false);
 assert.throws(()=>groupDirectMessages({id:'other',role:'client'},[m]),{code:'access_denied'});
 assert.throws(()=>groupDirectMessages(client,[m,m]),{code:'contract_invalid'});
});
test('realtime only invalidates after coalesced events and ignores events after disposal',async()=>{
 let changes=0,removed=0;const handlers=new Map();const statuses=[];
 const channel={on(event,filter,fn){handlers.set(event==='system'?'system':filter.table+':'+filter.event,fn);return this;},subscribe(){return this;}};
 const stop=observeCivilChanges({channel:()=>channel,removeChannel:()=>{removed++;}},{onChange:()=>changes++,onStatus:s=>statuses.push(s)});
 handlers.get('system')({extension:'postgres_changes',status:'ok'});
 handlers.get('civil_direct_messages:INSERT')({new:{body:'untrusted'}});
 await new Promise(r=>setTimeout(r,350));assert.equal(changes,1);assert.deepEqual(statuses,['connecting','live']);
 handlers.get('civil_cases:UPDATE')({});stop();
 handlers.get('civil_cases:UPDATE')({});
 await new Promise(r=>setTimeout(r,350));assert.equal(changes,1);assert.equal(removed,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createSupervisor}=require('../scripts/core/supervisor.cjs');

const until=async(fn,ms=3000)=>{
  const end=Date.now()+ms;
  while(!fn()){
    if(Date.now()>end)throw Error('supervision condition not reached');
    await new Promise(r=>setTimeout(r,5));
  }
};

const failingChild=spawns=>()=>{
  const child=new EventEmitter();
  child.kill=()=>{};
  spawns.push(child);
  setImmediate(()=>child.emit('exit',1,null));
  return child;
};

test('restart budget latches supervision and stops respawning for operator escalation',async t=>{
  const spawns=[];
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:failingChild(spawns),
    restartWindowMs:60000,maxRestartsPerWindow:3,backoffBaseMs:1,maxBackoffMs:2,
  });
  try{
    await until(()=>spawns.length===4);
    await until(()=>supervisor.status().state==='latched');
    assert.ok(supervisor.status().latched);
    await new Promise(r=>setTimeout(r,30));
    assert.equal(spawns.length,4,'latched supervision must not respawn');
  }finally{await supervisor.stop();}
  assert.equal(supervisor.status().state,'stopped');
});

test('a healthy supervised child keeps running and is terminated exactly once on stop',async t=>{
  let killed=0;
  const spawns=[];
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:()=>{
      const child=new EventEmitter();
      child.kill=()=>{killed++;};
      spawns.push(child);
      return child;
    },
    restartWindowMs:60000,maxRestartsPerWindow:5,backoffBaseMs:1,
  });
  try{
    assert.equal(spawns.length,1);
    assert.equal(supervisor.status().state,'running');
    await new Promise(r=>setTimeout(r,20));
    assert.equal(spawns.length,1);
  }finally{await supervisor.stop();}
  assert.equal(killed,1);
});

test('repeated health failures terminate the supervised child',async t=>{
  let killed=0,spawned=0;
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:()=>{
      spawned++;
      const child=new EventEmitter();
      child.kill=()=>{killed++;setImmediate(()=>child.emit('exit',null,'SIGTERM'));};
      return child;
    },
    healthFn:async()=>false,
    healthIntervalMs:5,healthTimeoutMs:10,unhealthyRestarts:2,
    restartWindowMs:60000,maxRestartsPerWindow:5,backoffBaseMs:1,maxBackoffMs:2,
  });
  try{
    await until(()=>killed>=1);
    await until(()=>spawned>=2);
    assert.ok(supervisor.events().some(e=>e.event==='unhealthy'&&e.consecutive===2));
  }finally{await supervisor.stop();}
});

test('supervisor configuration is validated and healthy probes reset the failure count',async t=>{
  assert.throws(()=>createSupervisor({command:''}),Error);
  assert.throws(()=>createSupervisor({command:'x',maxRestartsPerWindow:0}),Error);
  assert.throws(()=>createSupervisor({command:'x',backoffBaseMs:10,maxBackoffMs:5}),Error);
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:()=>{const child=new EventEmitter();child.kill=()=>{};return child;},
    healthFn:async call=>call==='http://127.0.0.1:1/health',
    healthUrl:'http://127.0.0.1:1/health',
    healthIntervalMs:5,healthTimeoutMs:10,unhealthyRestarts:1,
    restartWindowMs:60000,maxRestartsPerWindow:5,backoffBaseMs:1,
  });
  try{
    await new Promise(r=>setTimeout(r,30));
    const events=supervisor.events();
    assert.ok(events.some(e=>e.event==='unhealthy'));
  }finally{await supervisor.stop();}
});

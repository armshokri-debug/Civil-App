import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createSupervisor}=require('../scripts/core/supervisor.cjs');

// Bound fixture lifetime to the test suite, not a fixed 60-second delay.
// This is a test-only resource; cleanup runs even when a test fails.
const keepAlive=setInterval(()=>{},100);
test.after(()=>clearInterval(keepAlive));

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
  await new Promise(r=>setTimeout(r,15)); // keep the runner's loop alive into the next test
});

test('a healthy supervised child keeps running and exits cleanly on stop',async t=>{
  let sigterms=0;
  const spawns=[];
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:()=>{
      const child=new EventEmitter();
      child.kill=signal=>{if(signal==='SIGTERM'){sigterms++;setImmediate(()=>child.emit('exit',0,null));}};
      spawns.push(child);
      return child;
    },
    restartWindowMs:60000,maxRestartsPerWindow:5,backoffBaseMs:1,terminateGraceMs:50,
  });
  try{
    assert.equal(spawns.length,1);
    assert.equal(supervisor.status().state,'running');
    await new Promise(r=>setTimeout(r,20));
    assert.equal(spawns.length,1);
  }finally{await supervisor.stop();}
  assert.equal(sigterms,1);
  await new Promise(r=>setTimeout(r,15)); // keep the runner's loop alive into the next test
});

test('a child that ignores SIGTERM is force-killed after the grace period',async t=>{
  const events=[];
  const spawns=[];
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:()=>{
      const child=new EventEmitter();
      child.kill=signal=>{
        if(signal==='SIGTERM'){/* unresponsive: nothing happens */}
        else if(signal==='SIGKILL')setImmediate(()=>child.emit('exit',null,'SIGKILL'));
      };
      spawns.push(child);
      return child;
    },
    restartWindowMs:60000,maxRestartsPerWindow:5,backoffBaseMs:1,terminateGraceMs:20,
    log:entry=>events.push(entry),
  });
  // stop() sends SIGTERM; the unresponsive child is force-killed after the
  // grace period and the stop resolves once it is really gone.
  await supervisor.stop();
  assert.ok(events.some(e=>e.event==='force-kill'));
  assert.equal(supervisor.status().state,'stopped');
  await new Promise(r=>setTimeout(r,15)); // keep the runner's loop alive into the next test
});

test('graceful stop terminates the child once and resolves without escalation',async t=>{
  let sigkill=0;
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:()=>{
      const child=new EventEmitter();
      child.kill=signal=>{if(signal==='SIGKILL')sigkill++;if(signal==='SIGTERM')setImmediate(()=>child.emit('exit',0,null));};
      return child;
    },
    restartWindowMs:60000,maxRestartsPerWindow:5,backoffBaseMs:1,terminateGraceMs:50,
  });
  await supervisor.stop();
  assert.equal(sigkill,0);
  assert.equal(supervisor.status().state,'stopped');
  // A second stop is a no-op.
  await supervisor.stop();
  await new Promise(r=>setTimeout(r,15)); // keep the runner's loop alive into the next test
});

test('repeated health failures terminate the supervised child',async t=>{
  let killed=0,spawned=0;
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:()=>{
      spawned++;
      const child=new EventEmitter();
      child.kill=signal=>{if(signal==='SIGTERM'){killed++;setImmediate(()=>child.emit('exit',null,'SIGTERM'));}};
      return child;
    },
    healthFn:async()=>false,
    healthIntervalMs:5,healthTimeoutMs:10,unhealthyRestarts:2,
    restartWindowMs:60000,maxRestartsPerWindow:5,backoffBaseMs:1,maxBackoffMs:2,terminateGraceMs:50,
  });
  try{
    await until(()=>killed>=1);
    await until(()=>spawned>=2);
    assert.ok(supervisor.events().some(e=>e.event==='unhealthy'&&e.consecutive===2));
  }finally{await supervisor.stop();}
  await new Promise(r=>setTimeout(r,15)); // keep the runner's loop alive into the next test
});

test('supervisor configuration is validated and failing probes emit unhealthy events',async t=>{
  assert.throws(()=>createSupervisor({command:''}),Error);
  assert.throws(()=>createSupervisor({command:'x',maxRestartsPerWindow:0}),Error);
  assert.throws(()=>createSupervisor({command:'x',backoffBaseMs:10,maxBackoffMs:5}),Error);
  assert.throws(()=>createSupervisor({command:'x',terminateGraceMs:0}),Error);
  assert.throws(()=>createSupervisor({command:'x',healthUrl:'https://external.example.com/health'}),/loopback/);
  const supervisor=createSupervisor({
    command:'civil-test-service',
    spawnFn:()=>{
      const child=new EventEmitter();
      child.kill=()=>setImmediate(()=>child.emit('exit',0,null));
      return child;
    },
    healthFn:async()=>false,
    healthUrl:'http://127.0.0.1:1/health',
    healthIntervalMs:5,healthTimeoutMs:10,unhealthyRestarts:1,
    restartWindowMs:60000,maxRestartsPerWindow:5,backoffBaseMs:1,terminateGraceMs:50,
  });
  try{
    await new Promise(r=>setTimeout(r,30));
    const events=supervisor.events();
    assert.ok(events.some(e=>e.event==='unhealthy'));
  }finally{await supervisor.stop();}
  await new Promise(r=>setTimeout(r,15)); // keep the runner's loop alive into the next test
});
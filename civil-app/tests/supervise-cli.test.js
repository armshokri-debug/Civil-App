import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const CLI=path.join(here,'../scripts/core/supervise.cjs');

function runSupervise(env,{expectExit=undefined,prepare=undefined,timeoutMs=20000}={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[CLI],{env:{...process.env,...env},stdio:['ignore','pipe','pipe']});
    let out='';
    const finish=(fn)=>{clearTimeout(timer);fn();};
    const timer=setTimeout(()=>{
      child.kill('SIGKILL');
      reject(Error('supervise CLI did not finish in time\n'+out));
    },timeoutMs);
    child.stdout.on('data',chunk=>{out+=chunk;});
    if(prepare)Promise.resolve().then(prepare).then(()=>child.kill('SIGTERM')).catch(error=>{finish(()=>{child.kill('SIGKILL');reject(error);});});
    child.on('exit',(code,signal)=>{
      clearTimeout(timer);
      if(expectExit===undefined||code===expectExit)resolve({code,out});
      else reject(Error('supervise exited with '+code+' (expected '+expectExit+')\n'+out));
    });
  });
}

test('the executable supervisor latches a crash-looping service and exits 3',async()=>{
  const result=await runSupervise({
    CIVIL_SUPERVISE_COMMAND:process.execPath,
    CIVIL_SUPERVISE_ARGS:JSON.stringify(['--input-type=commonjs','-e','process.exit(1)']),
    CIVIL_SUPERVISE_MAX_RESTARTS:'2',
    CIVIL_SUPERVISE_BACKOFF_BASE_MS:'10',
    CIVIL_SUPERVISE_BACKOFF_MAX_MS:'20',
    CIVIL_SUPERVISE_RESTART_WINDOW_MS:'60000',
  },{expectExit:3});
  assert.ok(result.out.includes('"event":"exit-latched"'));
  assert.ok(result.out.includes('"event":"exit"'));
});

test('the executable supervisor shuts its service down gracefully on SIGTERM',async()=>{
  let sawChildUp=false;
  const result=await runSupervise({
    CIVIL_SUPERVISE_COMMAND:process.execPath,
    CIVIL_SUPERVISE_ARGS:JSON.stringify(['--input-type=commonjs','-e','process.on("SIGTERM",()=>process.exit(0));setTimeout(()=>{},60000);']),
    CIVIL_SUPERVISE_TERM_GRACE_MS:'2000',
  },{
    expectExit:0,
    prepare:async()=>{
      // Wait until the child is really up before asking the CLI to stop.
      await new Promise(resolve=>setTimeout(resolve,500));
      sawChildUp=true;
    },
  });
  assert.equal(sawChildUp,true);
  assert.equal(result.code,0);
  assert.ok(result.out.includes('"event":"start"'));
});

test('the executable supervisor refuses unsafe configuration',async()=>{
  const refused=await runSupervise({CIVIL_SUPERVISE_COMMAND:''},{expectExit:1});
  assert.ok(refused.out.includes('supervise-failed'));
  const poisoned=await runSupervise({
    CIVIL_SUPERVISE_COMMAND:process.execPath,
    CIVIL_FORBIDDEN_TARGET_MARKERS:'pure-function-host',
    CIVIL_SUPABASE_URL:'https://pure-function-host.supabase.co',
  },{expectExit:1});
  assert.ok(poisoned.out.includes('supervise-failed'));
});
'use strict';
// Process supervision for the loopback CIVIL invitation service: a bounded
// restart budget with exponential backoff, optional loopback health polling,
// forced termination (SIGKILL) of unresponsive children after a grace period,
// and a latched state once the budget is exhausted (operator escalation is
// required after a latch; the supervisor never gives up silently). Spawn and
// health dependencies are injected so the supervisor is testable without the
// real service, its secrets or any hosted resource.
const {spawn}=require('node:child_process');
const {setTimeout}=require('node:timers');

function defaultSchedule(fn,ms){
  const timer=setTimeout(fn,ms);
  return()=>clearTimeout(timer);
}

function createSupervisor({
  command,args=[],env=undefined,cwd=undefined,
  healthUrl=undefined,healthIntervalMs=5000,healthTimeoutMs=2000,unhealthyRestarts=2,
  restartWindowMs=60000,maxRestartsPerWindow=5,backoffBaseMs=1000,maxBackoffMs=30000,
  terminateGraceMs=5000,
  spawnFn=spawn,healthFn=undefined,schedule=defaultSchedule,now=()=>Date.now(),log=()=>{},
}={}){
  if(typeof command!=='string'||!command)throw Error('Supervisor requires a command');
  if(!Array.isArray(args)||args.some(a=>typeof a!=='string'))throw Error('Supervisor arguments must be strings');
  for(const [name,value,limit] of [['healthIntervalMs',healthIntervalMs,60000],['healthTimeoutMs',healthTimeoutMs,30000],['restartWindowMs',restartWindowMs,3600000],['terminateGraceMs',terminateGraceMs,60000]]){
    if(!Number.isSafeInteger(value)||value<1||value>limit)throw Error('Invalid supervisor '+name);
  }
  for(const [name,value,limit] of [['unhealthyRestarts',unhealthyRestarts,10],['maxRestartsPerWindow',maxRestartsPerWindow,60]]){
    if(!Number.isSafeInteger(value)||value<1||value>limit)throw Error('Invalid supervisor '+name);
  }
  for(const [name,value] of [['backoffBaseMs',backoffBaseMs],['maxBackoffMs',maxBackoffMs]]){
    if(!Number.isSafeInteger(value)||value<1||value>600000)throw Error('Invalid supervisor '+name);
  }
  if(backoffBaseMs>maxBackoffMs)throw Error('Invalid supervisor backoff');
  if(healthUrl!==undefined&&typeof healthUrl!=='string')throw Error('Invalid supervisor health URL');
  if(healthUrl!==undefined){const u=new URL(healthUrl);if(!['http:','https:'].includes(u.protocol)||!['127.0.0.1','localhost'].includes(u.hostname)||u.username||u.password||u.search||u.hash)throw Error('Supervisor health URL must be loopback');}
  const checkHealth=healthFn||(healthUrl?url=>fetch(url,{redirect:'error',signal:AbortSignal.timeout(healthTimeoutMs)}).then(r=>r.ok):null);

  let child=null,stopped=false,latched=null,state='stopped',restarts=0,windowStart=now(),unhealthy=0,restartTimer=null,healthTimer=null,killTimer=null,graceProc=null;
  const events=[];
  const emit=(event,detail)=>{
    const entry={event,at:now(),...(detail||{})};
    events.push(entry);if(events.length>1000)events.shift();
    try{log(entry);}catch{/* operator logging must never crash supervision */}
  };

  // After the grace period an unresponsive child is force-killed — whether
  // the stop was operator-initiated or health-driven — and the next exit or
  // close event settles the attempt regardless of the signal.
  const armForceKill=proc=>{
    if(killTimer)return;
    graceProc=proc;
    killTimer=schedule(()=>{
      killTimer=null;
      if(graceProc===proc){
        emit('force-kill',{});
        try{proc.kill('SIGKILL');}catch{/* already gone */}
      }
    },terminateGraceMs);
  };
  const disarmForceKill=()=>{if(killTimer){killTimer();killTimer=null;}graceProc=null;};

  const scheduleRestart=reason=>{
    if(stopped||latched)return;
    if(now()-windowStart>restartWindowMs){windowStart=now();restarts=0;}
    restarts++;
    if(restarts>maxRestartsPerWindow){
      state='latched';latched=reason;
      emit('latch',{reason,restartsInWindow:restarts});
      return;
    }
    const backoff=Math.min(maxBackoffMs,backoffBaseMs*2**(restarts-1));
    state='restarting';
    emit('backoff',{reason,milliseconds:backoff});
    restartTimer=schedule(()=>{restartTimer=null;if(!stopped&&!latched)start(reason);},backoff);
  };

  const start=reason=>{
    if(stopped||latched)return;
    emit('start',{reason,attempt:restarts});
    let proc;
    try{proc=spawnFn(command,args,{env,cwd,stdio:'ignore'});}
    catch{emit('spawn-error',{});scheduleRestart('spawn-error');return;}
    child=proc;state='running';unhealthy=0;
    let settled=false;
    const settle=(code,signal)=>{
      if(settled||child!==proc)return;
      settled=true;
      if(child===proc)child=null;
      disarmForceKill();
      emit('exit',{code:typeof code==='number'?code:undefined,signal:typeof signal==='string'?signal:undefined});
      if(!stopped&&!latched)scheduleRestart('exit');
    };
    proc.on('exit',settle);
    proc.on('close',settle);
    proc.on('error',()=>settle(undefined,undefined));
  };

  const healthLoop=()=>{
    if(stopped||latched||!checkHealth)return;
    healthTimer=schedule(async()=>{
      healthTimer=null;
      const probeChild=child;
      try{
        if(!probeChild)return;
        const healthy=await checkHealth(healthUrl);
        if(stopped||latched||child!==probeChild)return;
        if(healthy)unhealthy=0;
        else throw Error('unhealthy');
      }catch{
        if(stopped||latched||!probeChild||child!==probeChild)return;
        unhealthy++;
        emit('unhealthy',{consecutive:unhealthy});
        if(unhealthy>=unhealthyRestarts&&child&&!graceProc){
          emit('health-restart',{consecutive:unhealthy});
          const proc=child;
          armForceKill(proc);
          try{proc.kill('SIGTERM');}catch{/* child may have exited */}
        }
      }finally{
        if(!stopped&&!latched)healthLoop();
      }
    },healthIntervalMs);
  };

  start('initial');
  healthLoop();

  return {
    on(name,listener){if(name==='event')log=listener;},
    status(){return {state,latched,restarts,unhealthy};},
    events(){return events.slice();},
    // Graceful shutdown: SIGTERM first, SIGKILL only if the child ignores it
    // for the whole grace period. Resolves once the child is really gone.
    async stop(){
      if(stopped)return;
      stopped=true;state='stopped';
      if(restartTimer){restartTimer();restartTimer=null;}
      if(healthTimer){healthTimer();healthTimer=null;}
      const proc=child;child=null;
      if(proc){
        const exited=new Promise(resolve=>{
          proc.once('exit',resolve);
          proc.once('close',resolve);
        });
        try{proc.kill('SIGTERM');}catch{/* already gone */}
        armForceKill(proc);
        await exited;
        disarmForceKill();
      }else{
        disarmForceKill();
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    },
  };
}

module.exports={createSupervisor};
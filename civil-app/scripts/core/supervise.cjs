'use strict';
// Executable supervision entry point for the loopback CIVIL invitation
// service on hosts without a service manager. Configuration arrives only
// through the environment (never argv secrets); events are one JSON line
// each on stdout; a latched budget exits 3 so the alert adapter or service
// manager can page the operator. SIGTERM/SIGINT shut the service down
// gracefully — SIGTERM to the child first, SIGKILL only after the grace
// period. Pure Function markers in the environment are refused before start.
const {createSupervisor}=require('./supervisor.cjs');
const {assertNoForbiddenMarkers}=require('./target-identity.cjs');

if(require.main===module){
  const e=process.env;
  const log=line=>{try{process.stdout.write(JSON.stringify(line)+'\n');}catch{}};
  try{
    const command=e.CIVIL_SUPERVISE_COMMAND;
    if(!command)throw Error('Missing CIVIL_SUPERVISE_COMMAND');
    assertNoForbiddenMarkers(e,e.CIVIL_FORBIDDEN_TARGET_MARKERS);
    let args=[];
    if(e.CIVIL_SUPERVISE_ARGS){
      args=JSON.parse(e.CIVIL_SUPERVISE_ARGS);
      if(!Array.isArray(args)||args.some(a=>typeof a!=='string'))throw Error('Invalid CIVIL_SUPERVISE_ARGS');
    }
    const number=(name,limit)=>e[name]?Number(e[name]):undefined;
    const supervisor=createSupervisor({
      command,args,
      env:{...e},
      healthUrl:e.CIVIL_SUPERVISE_HEALTH_URL,
      healthIntervalMs:number('CIVIL_SUPERVISE_HEALTH_INTERVAL_MS'),
      terminateGraceMs:number('CIVIL_SUPERVISE_TERM_GRACE_MS'),
      restartWindowMs:number('CIVIL_SUPERVISE_RESTART_WINDOW_MS'),
      maxRestartsPerWindow:number('CIVIL_SUPERVISE_MAX_RESTARTS'),
      backoffBaseMs:number('CIVIL_SUPERVISE_BACKOFF_BASE_MS'),
      maxBackoffMs:number('CIVIL_SUPERVISE_BACKOFF_MAX_MS'),
      log,
    });
    const shutDown=()=>{supervisor.stop().then(()=>process.exit(0)).catch(()=>process.exit(0));};
    process.on('SIGTERM',shutDown);
    process.on('SIGINT',shutDown);
    const watch=setInterval(()=>{
      if(supervisor.status().state==='latched'){
        clearInterval(watch);
        supervisor.stop().then(()=>{log({event:'exit-latched',at:Date.now()});process.exit(3);}).catch(()=>process.exit(3));
      }
    },1000);
  }catch(error){
    log({event:'supervise-failed',at:Date.now()});
    process.exitCode=1;
  }
}

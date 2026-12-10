'use strict';
// Dedicated CIVIL target identity and Pure Function isolation gates. These
// run before any operation that could touch a hosted resource and refuse:
// non-HTTPS hosted endpoints, loopback targets in hosted mode, a target host
// that does not match the declared project ref, URLs carrying credentials,
// and any CIVIL_* configuration value containing an operator-declared Pure
// Function marker (its project ref, host or key prefix). Pure Function
// infrastructure, credentials and records remain explicitly excluded.
const REF=/^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/i;

function assertProjectRef(projectRef){
  if(typeof projectRef!=='string'||!REF.test(projectRef))throw Error('Invalid CIVIL target project ref');
  return projectRef.toLowerCase();
}

function parseMarkerList(markers){
  return (Array.isArray(markers)?markers:String(markers||'').split(','))
    .map(marker=>String(marker).trim())
    .filter(marker=>marker.length>=4);
}

function assertDedicatedTarget({url,projectRef,localOnly=false}={}){
  const ref=assertProjectRef(projectRef);
  let parsed;
  try{parsed=new URL(url);}
  catch{throw Error('Invalid CIVIL target URL');}
  const host=parsed.hostname.toLowerCase();
  if(parsed.username||parsed.password||parsed.search||parsed.hash)throw Error('CIVIL target URL must not carry credentials or query');
  if(parsed.pathname!=='/')throw Error('CIVIL target URL must be an origin');
  if(localOnly===true){
    if(parsed.protocol!=='https:'&&parsed.protocol!=='http:')throw Error('CIVIL local target must be HTTP(S)');
    if(host!=='127.0.0.1'&&host!=='localhost')throw Error('CIVIL local-only target must be loopback');
    return {url:parsed.origin,projectRef:ref,localOnly:true};
  }
  if(host==='127.0.0.1'||host==='localhost'||host==='[::1]'||host.startsWith('127.'))throw Error('CIVIL hosted target must not be loopback');
  if(parsed.protocol!=='https:')throw Error('CIVIL hosted target must use HTTPS');
  if(parsed.port)throw Error('CIVIL hosted target must use the default HTTPS port');
  const suffix='.supabase.co';
  if(!host.endsWith(suffix))throw Error('CIVIL hosted target must be the declared Supabase project');
  if(host.slice(0,-suffix.length)!==ref)throw Error('CIVIL target host does not match the declared project ref');
  return {url:parsed.origin,projectRef:ref,localOnly:false};
}

// Any CIVIL_* environment value containing a declared marker (Pure Function
// project ref, host or key prefix) stops the operation before contact.
function assertNoForbiddenMarkers(env={},markers=[]){
  const wanted=parseMarkerList(markers);
  if(!wanted.length)return {checked:0};
  let checked=0;
  for(const [key,value] of Object.entries(env)){
    // The marker list is policy input, not a target credential. Checking it
    // against itself would reject every correctly configured deployment.
    if(key==='CIVIL_FORBIDDEN_TARGET_MARKERS'||!key.startsWith('CIVIL_')||typeof value!=='string')continue;
    checked++;
    for(const marker of wanted)if(value.toLowerCase().includes(marker.toLowerCase()))throw Error('CIVIL configuration overlaps a forbidden marker; refusing');
  }
  return {checked};
}

// Hosted operator commands accept only the direct database endpoint of the
// explicitly selected CIVIL project. Pooler and custom hosts require a
// separate reviewed adapter; never guess a target from ambient libpq defaults.
function assertDedicatedDatabase({projectRef,host,port,username,database,localOnly=false}={}){
  const ref=assertProjectRef(projectRef);
  if(typeof host!=='string'||!Number.isInteger(port)||port<1||port>65535||
     !/^[A-Za-z0-9_]{1,63}$/.test(username||'')||!/^[A-Za-z0-9_]{1,63}$/.test(database||''))throw Error('Explicit CIVIL database connection required');
  if(localOnly===true){
    if(!['localhost','127.0.0.1'].includes(host))throw Error('CIVIL local database must be loopback');
  }else if(host!=='db.'+ref+'.supabase.co'||port!==5432)throw Error('CIVIL database must match the approved direct project endpoint');
  return {host,port,username,database,localOnly};
}
function postgresEnvironment(env=process.env,{localOnly=false,restore=false}={}){
  const clean=Object.fromEntries(Object.entries(env).filter(([key])=>!key.startsWith('PG')));
  // Explicit connection only. Do not inherit PGHOSTADDR, PGSERVICE or PGOPTIONS.
  const password=restore?env.CIVIL_DRILL_DB_PASSWORD:env.PGPASSWORD;
  return {...clean,...(password?{PGPASSWORD:password}:{}),PGPASSFILE:'/dev/null',
    ...(!restore&&!localOnly&&env.PGSSLROOTCERT?{PGSSLROOTCERT:env.PGSSLROOTCERT}:{}),
    PGSSLMODE:localOnly?'disable':'verify-full',PGCONNECT_TIMEOUT:'10'};
}
module.exports={assertProjectRef,assertDedicatedTarget,assertNoForbiddenMarkers,parseMarkerList,assertDedicatedDatabase,postgresEnvironment};

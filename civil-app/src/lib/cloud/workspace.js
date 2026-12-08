// Isolated cloud workspace coordinator; not mounted in the approved demo.
// Generation guards prevent late requests from a prior identity from publishing.
// Mutations are serialized per session, never retried automatically.
import {CivilDataError} from './repository.js';
const snapshot=(status,profile=null,cases=[],issue=null)=>Object.freeze({status,profile,cases:Object.freeze([...cases]),issue});
export function createCloudWorkspace({gate,repository,onChange=()=>{}}){
  let generation=0,active=false,busy=false,current=snapshot('signed-out'),sequence=0,boundIdentity=null,expectedRole;
  const publish=next=>{current=next;onChange(next);return next;};
  const valid=(g,s)=>active&&g===generation&&s===sequence;
  async function load(g,s,role){
    const access=await gate.refresh(role);
    if(!valid(g,s))return current;
    if(access.status!=='ready')return publish(snapshot(access.status));
    if(boundIdentity!==null&&access.profile.id!==boundIdentity)return publish(snapshot('no-access',null,[],'session_changed'));
    boundIdentity=access.profile.id;
    try{
      const cases=await repository.listCases();
      if(!valid(g,s))return current;
      // Re-verify identity and authorization after the data request, before publication.
      const verified=await gate.refresh(role);
      if(!valid(g,s))return current;
      if(verified.status!=='ready'||verified.profile.id!==access.profile.id||verified.profile.role!==access.profile.role)return publish(snapshot('no-access',null,[],'session_changed'));
      return publish(snapshot('ready',verified.profile,cases));
    }catch(error){
      if(!valid(g,s))return current;
      return publish(snapshot('no-access',null,[],error?.code||'read_failed'));
    }
  }
  async function start(role){
    ++generation;++sequence;active=true;busy=false;boundIdentity=null;expectedRole=role;
    publish(snapshot('loading'));
    return load(generation,sequence,role);
  }
  function stop(){
    ++generation;++sequence;active=false;busy=false;boundIdentity=null;expectedRole=undefined;gate.invalidate();
    return publish(snapshot('signed-out'));
  }
  async function refresh(){
    if(!active)return current;
    if(busy)throw new CivilDataError('mutation_busy');
    const role=expectedRole??current.profile?.role;
    ++sequence;publish(snapshot('loading'));
    return load(generation,sequence,role);
  }
  async function write(operation){
    if(!active||current.status!=='ready'||gate.state.status!=='ready'||current.profile?.id!==gate.state.profile?.id)throw new CivilDataError('access_denied');
    if(busy)throw new CivilDataError('mutation_busy');
    const g=generation,s=++sequence,profile=current.profile;
    busy=true;
    try{
      let receipt;
      try{
        const verified=await gate.refresh(profile.role);
        if(!valid(g,s))throw new CivilDataError('session_changed');
        if(verified.status!=='ready'||verified.profile.id!==profile.id)throw new CivilDataError('access_denied');
        receipt=await operation();
      }
      catch(error){
        if(valid(g,s)){
          const code=error?.code||'write_unknown';
          // Stale or ambiguous write means authoritative state must be fetched.
          // No local snapshot can be considered confirmed afterwards.
          publish(snapshot('reconcile',null,[],code));
        }
        throw new CivilDataError(error?.code||'write_unknown');
      }
      if(!valid(g,s))throw new CivilDataError('session_changed');
      // Keep acknowledgement distinct from subsequent read failure.
      const state=await load(g,s,profile.role);
      if(!valid(g,s))throw new CivilDataError('session_changed');
      return {receipt,state};
    }finally{if(g===generation)busy=false;}
  }
  return Object.freeze({
    get state(){return current;},start,stop,refresh,
    create(input){return write(()=>repository.createCase(input));},
    act(caseId,action,input){
      const target=current.cases.find(c=>c.id===caseId);
      if(!target)throw new CivilDataError('access_denied');
      return write(()=>repository.perform(caseId,target.revision,action,input));
    }
  });
}

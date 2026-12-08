// Isolated cloud workspace coordinator; not mounted in the approved demo.
// Generation guards prevent late requests from a prior identity from publishing.
// Mutations are serialized per session, never retried automatically.
import {CivilDataError} from './repository.js';
import {canPresentCase,caseActions} from '../case-permissions.js';
import {groupDirectMessages,canSendDirect} from './direct-messages.js';
const snapshot=(status,profile=null,cases=[],issue=null)=>Object.freeze({status,profile,cases:Object.freeze([...cases]),issue});
export function createCloudWorkspace({gate,repository,media,onChange=()=>{}}){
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
  async function refresh({quiet=false}={}){
    if(!active)return current;
    if(busy)throw new CivilDataError('mutation_busy');
    const role=expectedRole??current.profile?.role;
    const g=generation,s=++sequence;busy=true;
    if(!quiet)publish(snapshot('loading'));
    try{return await load(g,s,role);}finally{if(g===generation)busy=false;}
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
        receipt=await operation(()=>{if(!valid(g,s))throw new CivilDataError('session_changed');});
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
  async function detail(caseId,{includeMessages=false}={}){
    if(busy)throw new CivilDataError('mutation_busy');
    if(!active||current.status!=='ready'||!current.cases.some(c=>c.id===caseId))throw new CivilDataError('access_denied');
    const g=generation,s=++sequence,profile=current.profile;
    busy=true;
    const check=async()=>{
      const verified=await gate.refresh(profile.role);
      if(!valid(g,s))throw new CivilDataError('session_changed');
      if(verified.status!=='ready'||verified.profile.id!==profile.id)throw new CivilDataError('access_denied');
    };
    try{
      await check();
      const before=await repository.getCase(caseId);
      if(!before)throw new CivilDataError('access_denied');
      const [events,team,messages]=await Promise.all([repository.listEvents(caseId),repository.listMembers(caseId),includeMessages?repository.listCaseMessages(caseId):Promise.resolve([])]);
      if(messages.some(m=>m.caseId!==caseId))throw new CivilDataError('contract_invalid');
      if(!valid(g,s))throw new CivilDataError('session_changed');
      const after=await repository.getCase(caseId);
      if(!after)throw new CivilDataError('access_denied');
      if(before.revision!==after.revision||events.length!==after.revision+1||events.some((e,i)=>e.caseId!==caseId||e.revision!==i))throw new CivilDataError('stale_revision');
      await check();
      const item=Object.freeze({...after,team:Object.freeze([...team]),events:Object.freeze(events.map(e=>Object.freeze({...e})))});
      if(!canPresentCase(profile,item))throw new CivilDataError('access_denied');
      return Object.freeze({case:item,actions:Object.freeze(caseActions(profile,item)),...(includeMessages?{messages:Object.freeze(messages.map(m=>Object.freeze({...m})))}:{})});
    }catch(error){
      if(valid(g,s)&&['access_denied','session_changed','stale_revision'].includes(error?.code))publish(snapshot('reconcile',null,[],error.code));
      throw new CivilDataError(error?.code||'read_failed');
    }finally{if(g===generation)busy=false;}
  }
  async function readMedia(caseId,operation){
    if(busy)throw new CivilDataError('mutation_busy');
    if(!media||!active||current.status!=='ready'||!current.cases.some(c=>c.id===caseId))throw new CivilDataError('access_denied');
    const profile=current.profile,g=generation,s=++sequence;
    busy=true;
    const verify=async()=>{
      const verified=await gate.refresh(profile.role);
      if(!valid(g,s))throw new CivilDataError('session_changed');
      if(verified.status!=='ready'||verified.profile.id!==profile.id)throw new CivilDataError('access_denied');
    };
    try{
      await verify();
      if(!await repository.getCase(caseId))throw new CivilDataError('access_denied');
      if(!valid(g,s))throw new CivilDataError('session_changed');
      const data=await operation();
      if(!valid(g,s))throw new CivilDataError('session_changed');
      if(!await repository.getCase(caseId))throw new CivilDataError('access_denied');
      await verify();
      return data;
    }catch(error){
      if(valid(g,s)&&['access_denied','session_changed'].includes(error?.code))publish(snapshot('reconcile',null,[],error.code));
      throw new CivilDataError(error?.code||'read_failed');
    }finally{if(g===generation)busy=false;}
  }
  async function inbox(){
    if(busy)throw new CivilDataError('mutation_busy');
    if(!active||current.status!=='ready')throw new CivilDataError('access_denied');
    const g=generation,s=++sequence,profile=current.profile;
    busy=true;
    const verify=async()=>{
      const verified=await gate.refresh(profile.role);
      if(!valid(g,s))throw new CivilDataError('session_changed');
      if(verified.status!=='ready'||verified.profile.id!==profile.id)throw new CivilDataError('access_denied');
    };
    try{
      await verify();
      const [rows,experts]=await Promise.all([repository.listDirectMessages(),repository.listExperts()]);
      await verify();
      return Object.freeze({threads:groupDirectMessages(profile,rows),experts:Object.freeze([...experts])});
    }catch(error){
      if(valid(g,s)&&['access_denied','session_changed'].includes(error?.code))publish(snapshot('reconcile',null,[],error.code));
      throw new CivilDataError(error?.code||'read_failed');
    }finally{if(g===generation)busy=false;}
  }
  function requireAdmin(){
    if(!active||current.status!=='ready'||current.profile?.role!=='admin')throw new CivilDataError('access_denied');
    return current.profile;
  }
  async function administration(){
    if(busy)throw new CivilDataError('mutation_busy');
    const profile=requireAdmin(),g=generation,s=++sequence;
    busy=true;
    const verify=async()=>{
      const verified=await gate.refresh('admin');
      if(!valid(g,s))throw new CivilDataError('session_changed');
      if(verified.status!=='ready'||verified.profile.id!==profile.id)throw new CivilDataError('access_denied');
    };
    try{
      await verify();
      const [users,invitations,skills,delivery]=await Promise.all([repository.listAdminUsers(),repository.listInvitations(),repository.listAdminExpertSkills(),repository.listInviteDelivery()]);
      await verify();
      return Object.freeze({users,invitations,skills,delivery});
    }catch(error){
      if(valid(g,s)&&['access_denied','session_changed'].includes(error?.code))publish(snapshot('reconcile',null,[],error.code));
      throw new CivilDataError(error?.code||'read_failed');
    }finally{if(g===generation)busy=false;}
  }
  async function directory(){
    if(busy)throw new CivilDataError('mutation_busy');
    if(!active||current.status!=='ready')throw new CivilDataError('access_denied');
    const g=generation,s=++sequence,profile=current.profile;
    busy=true;
    const verify=async()=>{
      const verified=await gate.refresh(profile.role);
      if(!valid(g,s))throw new CivilDataError('session_changed');
      if(verified.status!=='ready'||verified.profile.id!==profile.id)throw new CivilDataError('access_denied');
    };
    try{
      await verify();
      const experts=await repository.listExperts();
      await verify();
      return Object.freeze([...experts]);
    }catch(error){
      if(valid(g,s)&&['access_denied','session_changed'].includes(error?.code))publish(snapshot('reconcile',null,[],error.code));
      throw new CivilDataError(error?.code||'read_failed');
    }finally{if(g===generation)busy=false;}
  }
  return Object.freeze({
    get state(){return current;},start,stop,refresh,detail,directory,inbox,administration,
    setExpertSkills(expertId,expected,skills){
      requireAdmin();
      return write(()=>repository.setExpertSkills(expertId,expected,skills));
    },
    setAccountEnabled(userId,enabled){
      const actor=requireAdmin();
      if(typeof enabled!=='boolean'||userId===actor.id)throw new CivilDataError('access_denied');
      return write(async()=>{
        const target=(await repository.listAdminUsers()).find(u=>u.id===userId);
        if(!target||target.role==='admin'||!target.passwordReady)throw new CivilDataError('access_denied');
        if(target.enabled===enabled)throw new CivilDataError('stale_revision');
        return repository.setAccountEnabled(userId,enabled);
      });
    },
    createInvitation(input){requireAdmin();return write(()=>repository.createInvitation(input));},
    cancelInvitation(intentId){requireAdmin();return write(async()=>{
      const target=(await repository.listInvitations()).find(i=>i.id===intentId);
      if(!target||target.state!=='pending'||Date.parse(target.expiresAt)<=Date.now())throw new CivilDataError('stale_revision');
      return repository.cancelInvitation(intentId);
    });},
    async postDirectMessage(clientId,expertId,body){
      const profile=current.profile;
      if(!active||current.status!=='ready'||!profile||profile.role==='admin')throw new CivilDataError('access_denied');
      if(typeof body!=='string'||!body.trim()||body.trim().length>1000)throw new CivilDataError('invalid_request');
      if((profile.role==='client'&&clientId!==profile.id)||(profile.role==='expert'&&expertId!==profile.id))throw new CivilDataError('access_denied');
      return write(async()=>{
        const rows=await repository.listDirectMessages();
        const thread=groupDirectMessages(profile,rows).find(t=>t.clientId===clientId&&t.expertId===expertId)||{clientId,expertId,messages:[]};
        if(!canSendDirect(profile,thread))throw new CivilDataError('access_denied');
        return repository.postDirectMessage(clientId,expertId,profile.id,body);
      });
    },
    listCaseMedia(caseId){return readMedia(caseId,()=>media.list(caseId));},
    readCaseMedia(caseId,name){return readMedia(caseId,()=>media.download(caseId,name));},
    uploadCaseMedia(caseId,file){
      const target=current.cases.find(c=>c.id===caseId);
      if(!media||!target||['done','cancelled'].includes(target.status))throw new CivilDataError('access_denied');
      return write(async check=>{
        const latest=await repository.getCase(caseId);
        check();
        if(!latest||['done','cancelled'].includes(latest.status))throw new CivilDataError('access_denied');
        return media.upload(caseId,file,check);
      });
    },
    create(input){return write(()=>repository.createCase(input));},
    postCaseMessage(caseId,body){
      const target=current.cases.find(c=>c.id===caseId);
      const profile=current.profile;
      if(!target||!profile||['done','cancelled'].includes(target.status))throw new CivilDataError('access_denied');
      if(typeof body!=='string'||!body.trim()||body.trim().length>1000)throw new CivilDataError('invalid_request');
      // Sender comes from the verified workspace identity, not from UI input.
      // RLS and the database trigger recheck membership and terminal status.
      return write(()=>repository.postCaseMessage(caseId,profile.id,body));
    },
    act(caseId,action,input){
      const target=current.cases.find(c=>c.id===caseId);
      if(!target)throw new CivilDataError('access_denied');
      return write(()=>repository.perform(caseId,target.revision,action,input));
    }
  });
}

// Explicit composition of the independently configured CIVIL SDK and workspace.
// Callers must mount this only in the future cloud portal, never the demo.
// Auth events are invalidation signals, not authorization evidence.
import {createCivilRepository,CivilDataError} from './repository.js';
import {createCloudWorkspace} from './workspace.js';
import {createCaseMedia} from './case-media.js';
import {createSupabaseAccessGate} from '../auth/supabase-access.js';
export function createCivilCloudRuntime({client,markers,onChange}){
  if(typeof client?.auth?.onAuthStateChange!=='function'||typeof client?.auth?.signOut!=='function')throw new CivilDataError('not_configured');
  const repository=createCivilRepository(client);
  const gate=createSupabaseAccessGate({client,markers,loadAccess:repository.loadAccess});
  const workspace=createCloudWorkspace({gate,repository,media:createCaseMedia(client),onChange});
  let disposed=false,selectedRole,epoch=0;
  const live=()=>{if(disposed)throw new CivilDataError('session_changed');};
  // Keep the callback synchronous: SDK auth locks must not be reentered.
  const subscription=client.auth.onAuthStateChange((event,session)=>{
    if(disposed)return;
    if(event==='SIGNED_OUT'){
      ++epoch;workspace.stop();gate.signedOut();return;
    }
    if(event==='PASSWORD_RECOVERY'){
      ++epoch;workspace.stop();gate.beginFlow('recovery');return;
    }
    if(event==='SIGNED_IN'||event==='USER_UPDATED'){
      // Immediately hide old data. Explicit caller refresh is required; no
      // provider event may silently mount a different identity.
      ++epoch;workspace.stop();
    }
  })?.data?.subscription;
  if(typeof subscription?.unsubscribe!=='function')throw new CivilDataError('not_configured');
  return Object.freeze({
    get state(){return workspace.state;},
    get authState(){return gate.state;},
    start(role){live();selectedRole=role;return workspace.start(role);},
    refresh(options){live();return workspace.refresh(options);},
    beginFlow(kind){live();++epoch;workspace.stop();return gate.beginFlow(kind);},
    detail(id,options){live();return workspace.detail(id,options);},
    listCaseMedia(id){live();return workspace.listCaseMedia(id);},
    readCaseMedia(id,name){live();return workspace.readCaseMedia(id,name);},
    uploadCaseMedia(id,file){live();return workspace.uploadCaseMedia(id,file);},
    postCaseMessage(id,body){live();return workspace.postCaseMessage(id,body);},
    directory(){live();return workspace.directory();},
    inbox(){live();return workspace.inbox();},
    administration(){live();return workspace.administration();},
    setExpertSkills(id,expected,skills){live();return workspace.setExpertSkills(id,expected,skills);},
    setAccountEnabled(id,enabled){live();return workspace.setAccountEnabled(id,enabled);},
    createInvitation(input){live();return workspace.createInvitation(input);},
    cancelInvitation(id){live();return workspace.cancelInvitation(id);},
    postDirectMessage(clientId,expertId,body){live();return workspace.postDirectMessage(clientId,expertId,body);},
    create(input){live();return workspace.create(input);},
    act(id,action,input){live();return workspace.act(id,action,input);},
    async signOut(){
      live();const mine=++epoch;workspace.stop();
      let response;
      try{response=await client.auth.signOut({scope:'local'});}catch{throw new CivilDataError('signout_unconfirmed');}
      if(disposed)throw new CivilDataError('session_changed');
      if(response?.error||!response)throw new CivilDataError('signout_unconfirmed');
      // SIGNED_OUT may have arrived synchronously during signOut.
      if(mine===epoch)gate.signedOut();
      return workspace.state;
    },
    dispose(){if(disposed)return;disposed=true;++epoch;subscription.unsubscribe();workspace.stop();}
  });
}

// Provider-independent UI access gate, derived from Pure Function Session.tsx.
// Never trusts client-selected roles, cached user metadata, or a stored session
// alone. Server authorization remains independently mandatory for all data.
import {createAuthMarkers} from './markers.js';
const ROLES=new Set(['client','expert','admin']);
const result=(status,profile=null)=>Object.freeze({status,profile});
export function createSessionGate({verifyIdentity,loadAccess,markers=createAuthMarkers()}){
  if(typeof verifyIdentity!=='function'||typeof loadAccess!=='function')throw Error('Verified auth and server access adapters required');
  let generation=0,current=result('signed-out');
  const publish=(status,profile=null)=>(current=result(status,profile));
  function invalidate(status='signed-out'){
    ++generation;return publish(status);
  }
  function blocker(){
    if(markers.pending('recovery'))return 'reset';
    if(markers.pending('invite'))return 'invite';
    return null;
  }
  function beginFlow(kind){
    if(!['recovery','invite'].includes(kind))throw Error('Unknown auth flow');
    markers.mark(kind);
    return invalidate(blocker()||'no-access');
  }
  // Clear a UI blocker only after the caller has confirmed the server operation
  // and a successful sign-out. No client-side function activates a server account.
  function signedOut(){
    invalidate();
    markers.clear('recovery');markers.clear('invite');
    return current;
  }
  async function refresh(expectedRole){
    const mine=++generation;
    publish('loading');
    try{
      const identity=await verifyIdentity();
      if(mine!==generation)return current;
      if(!identity)return publish('signed-out');
      if(typeof identity.id!=='string'||!identity.id)return publish('no-access');
      const pending=blocker();
      if(pending)return publish(pending);
      const access=await loadAccess(identity.id);
      if(mine!==generation)return current;
      const lateBlock=blocker();
      if(lateBlock)return publish(lateBlock);
      if(!access||access.id!==identity.id||!ROLES.has(access.role)||access.enabled!==true)return publish('no-access');
      if(expectedRole!==undefined&&access.role!==expectedRole)return publish('no-access');
      if(access.passwordReady!==true){
        if(access.passwordReady===false){markers.mark('invite');return publish('invite');}
        return publish('no-access');
      }
      return publish('ready',Object.freeze({id:identity.id,role:access.role,displayName:typeof access.displayName==='string'?access.displayName:''}));
    }catch{
      if(mine!==generation)return current;
      return publish('no-access');
    }
  }
  return {get state(){return current;},refresh,beginFlow,invalidate,signedOut};
}

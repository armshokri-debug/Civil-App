// Adapted from Pure Function recoveryGate.ts and inviteGate.ts (pinned upstream).
// Recovery is device-wide; invitation is tab-local. No token, email or password
// is written here. These are UI blockers, never server authorization.
export const recoveryKey='civil.auth.recovery.pending.v1';
export const inviteKey='civil.auth.invite.pending.v1';
const browserStore=name=>{try{return typeof window==='undefined'?null:window[name];}catch{return null;}};
export function createAuthMarkers(local=browserStore('localStorage'),session=browserStore('sessionStorage')){
  const memory={recovery:false,invite:false};
  const items={recovery:[local,recoveryKey],invite:[session,inviteKey]};
  function entry(kind){if(!Object.hasOwn(items,kind))throw Error('Unknown auth flow');return items[kind];}
  return {
    pending(kind){
      const [store,key]=entry(kind);
      try{return memory[kind]||store?.getItem(key)==='1';}catch{return memory[kind];}
    },
    mark(kind){
      const [store,key]=entry(kind);
      memory[kind]=true;
      try{store?.setItem(key,'1');}catch{}
    },
    clear(kind){
      const [store,key]=entry(kind);
      try{store?.removeItem(key);}catch{return false;}
      memory[kind]=false;return true;
    }
  };
}

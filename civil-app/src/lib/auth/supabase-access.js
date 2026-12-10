// Supabase SDK adapter for a future, independently configured CIVIL backend.
// No SDK client is created here, no credentials are accepted, and no demo
// account is promoted. The application must supply a CIVIL-only SDK client
// and a server-owned access loader protected by RLS.
import {createSessionGate} from './session-gate.js';
export function createSupabaseAccessGate({client,loadAccess,markers}){
  if(typeof client?.auth?.getUser!=='function')throw Error('CIVIL Auth client required');
  return createSessionGate({
    markers,loadAccess,
    async verifyIdentity(){
      const {data,error}=await client.auth.getUser();
      if(error){
        if(error.name==='AuthSessionMissingError')return null;
        throw Error('Identity verification failed');
      }
      return data?.user?{id:data.user.id}:null;
    }
  });
}

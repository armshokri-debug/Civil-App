// CIVIL account operations. Supabase Auth verifies email ownership; only
// civil_activate can assign a role. The invitation UUID is not an Auth OTP.
import {createCivilRepository,CivilDataError} from '../cloud/repository.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH=/^[A-Za-z0-9_-]{16,2048}$/;
const fail=code=>{throw new CivilDataError(code);};
export function parseAccountLink(href){
 const u=new URL(href),keys=['invite','verify','reset'];
 const found=keys.filter(k=>u.searchParams.has(k));
 // Reject mixed links, duplicate credentials and legacy implicit callback
 // fragments. Only explicitly typed, one-time provider token hashes are used.
 if(u.hash||u.searchParams.has('code')||u.searchParams.has('token_hash')||u.searchParams.has('access_token'))return {kind:'invalid'};
 if(!found.length)return null;
 if(found.length!==1||u.searchParams.getAll(found[0]).length!==1)return {kind:'invalid'};
 const kind=found[0],token=u.searchParams.get(kind);
 if(!(kind==='invite'?UUID:HASH).test(token))return {kind:'invalid'};
 return Object.freeze({kind,token});
}
export function cleanAccountUrl(href){const u=new URL(href);u.search='';u.hash='';return u.origin+u.pathname;}
export function validPassword(password,confirm){return typeof password==='string'&&password.length>=12&&password.length<=128&&password===confirm;}
const checked=async op=>{
 let response;
 try{response=await op;}catch{fail('auth_failed');}
 if(!response||response.error)fail('auth_failed');
 return response.data;
};
export function createAccountService(client){
 const repo=createCivilRepository(client);
 async function identity(expected){
  const user=(await checked(client.auth.getUser()))?.user;
  if(!user?.id||!user.email_confirmed_at||(expected&&user.id!==expected))fail('auth_unverified');
  return user;
 }
 async function inspect(expected){
  const user=await identity(expected),profile=await repo.loadAccess(user.id);
  if(!profile||profile.id!==user.id)fail('access_denied');
  return Object.freeze({id:user.id,role:profile.role,enabled:profile.enabled,passwordReady:profile.passwordReady});
 }
 return Object.freeze({
  inspect,
  async verify(kind,token){
   if(!['verify','reset'].includes(kind)||!HASH.test(token))fail('auth_link_invalid');
   const data=await checked(client.auth.verifyOtp({type:kind==='reset'?'recovery':'email',token_hash:token}));
   if(!data?.user?.id||!data.session)fail('auth_unverified');
   return inspect(data.user.id);
  },
  async activate(expected,name,invite){
   const profile=await inspect(expected);
   if(profile.passwordReady||profile.enabled)fail('access_denied');
   const displayName=String(name??'').trim(),token=String(invite??'').trim();
   if(!displayName||displayName.length>120||(token&&!UUID.test(token)))fail('invalid_request');
   const role=await checked(client.rpc('civil_activate',{p_token:token||null,p_name:displayName}));
   if(!['client','expert'].includes(role))fail('auth_unknown');
   const next=await inspect(expected);
   if(next.role!==role||next.passwordReady!==true||(role==='client'&&!next.enabled)||(role==='expert'&&next.enabled))fail('auth_unknown');
   return next;
  },
  async reset(expected,password,confirm){
   if(!validPassword(password,confirm))fail('password_invalid');
   await identity(expected);
   const data=await checked(client.auth.updateUser({password}));
   if(data?.user?.id!==expected)fail('auth_unknown');
   await identity(expected);
  },
  async signup(email,password,confirm,name,redirect){
   if(!validPassword(password,confirm)||!String(name).trim()||String(name).trim().length>120)fail('invalid_request');
   return checked(client.auth.signUp({email:String(email).trim(),password,options:{data:{display_name:String(name).trim()},emailRedirectTo:cleanAccountUrl(redirect)}}));
  },
  async requestReset(email,redirect){
   // Do not distinguish unknown addresses from known addresses in UI.
   await checked(client.auth.resetPasswordForEmail(String(email).trim(),{redirectTo:cleanAccountUrl(redirect)}));
  }
 });
}

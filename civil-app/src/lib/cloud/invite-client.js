import {CivilDataError} from './repository.js';
const UUID=/^[a-f0-9-]{36}$/i;
const codes=new Set(['access_denied','invitation_unavailable','rate_limited','provider_rejected','delivery_unknown','mail_not_configured','auth_unavailable','invalid_request']);
export async function requestInviteDelivery(client,actor,intentId,fetchImpl=fetch){
 if(!UUID.test(intentId))throw new CivilDataError('invalid_request');
 const verified=await client.auth.getUser();
 if(verified?.error||verified?.data?.user?.id!==actor)throw new CivilDataError('access_denied');
 const session=await client.auth.getSession();
 if(session?.error||session?.data?.session?.user?.id!==actor||!session.data.session.access_token)throw new CivilDataError('session_changed');
 let response,data;
 try{
  response=await fetchImpl('/api/civil/invitations/send',{method:'POST',headers:{Authorization:'Bearer '+session.data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({intentId}),cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(35000)});
  data=await response.json();
 }catch{throw new CivilDataError('delivery_unknown');}
 const current=await client.auth.getUser();
 if(current?.error||current?.data?.user?.id!==actor)throw new CivilDataError('session_changed');
 if(response.status===202&&data?.ok===true&&data.status==='accepted'&&data.delivered===false)return true;
 throw new CivilDataError(codes.has(data?.code)?data.code:'delivery_unknown');
}

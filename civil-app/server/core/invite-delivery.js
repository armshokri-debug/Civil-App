// No HTTP endpoint or user mutation. The future authenticated server must
// authorize the intent and reserve an attempt transactionally before delivery.
// An ambiguous provider result never authorizes deleting a user or token.
import {authEmail} from './auth-email.js';
import {isValidEmail} from './email-core.js';
export async function deliverInvitation({resolveAuthorizedIntent,reserveAttempt,sendMail,recordOutcome,appUrl},actorId,intentId){
  const unavailable=()=>({ok:false,code:'invitation_unavailable'});
  if(!actorId||!intentId||![resolveAuthorizedIntent,reserveAttempt,sendMail,recordOutcome].every(x=>typeof x==='function'))return unavailable();
  let intent,reservation,mail;
  try{
    intent=await resolveAuthorizedIntent(actorId,intentId);
    if(!intent||intent.id!==intentId||intent.actorId!==actorId||intent.state!=='pending'||!isValidEmail(intent.email))return unavailable();
    mail=authEmail({appUrl,kind:'invite',token:intent.token,name:intent.name});
    // Must atomically bind the operation ID to this exact intent and payload.
    reservation=await reserveAttempt(actorId,intent.id);
    if(reservation?.ok!==true||typeof reservation.operationId!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(reservation.operationId))return unavailable();
  }catch{return unavailable();}
  let outcome;
  try{
    const sent=await sendMail({...mail,to:intent.email,idempotencyKey:'civil.invite.'+reservation.operationId});
    outcome=sent?.ok===true&&sent.status==='accepted'?'accepted':sent?.deliveryUnknown===true?'unknown':'rejected';
    if(!sent||typeof sent.ok!=='boolean'||(sent.ok===true&&sent.status!=='accepted'))outcome='unknown';
  }catch{outcome='unknown';}
  try{
    // Store only operation identity and fixed classification, never token/email.
    await recordOutcome(reservation.operationId,outcome);
  }catch{return {ok:false,code:'delivery_unknown'};}
  return outcome==='accepted'?{ok:true,status:'accepted',delivered:false}:
    {ok:false,code:outcome==='unknown'?'delivery_unknown':'provider_rejected'};
}

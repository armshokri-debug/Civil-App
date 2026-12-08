// Server-only invitation delivery. No browser-supplied actor, recipient,
// redirect, message content, role, provider credential or operation identifier.
import {deliverInvitation} from './invite-delivery.js';
import {buildAuthLink} from './auth-email.js';
import {isValidEmail,sendEmailWith} from './email-core.js';
export const INVITE_PATH='/api/civil/invitations/send';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const result=(status,code)=>Object.freeze({status,body:{ok:false,code}});
const accepted=()=>Object.freeze({status:202,body:{ok:true,status:'accepted',delivered:false}});
function configured(config,appUrl){
 if(config?.enabled!==true||typeof config.apiKey!=='string'||!config.apiKey.trim()||typeof config.fetchImpl!=='function'||typeof config.from!=='string'||/[\r\n]/.test(config.from))return false;
 const sender=config.from.trim(),match=/^[^<>]+ <([^<>]+)>$/.exec(sender);
 if(!isValidEmail(match?match[1]:sender))return false;
 if(config.timeoutMs!==undefined&&(!Number.isInteger(config.timeoutMs)||config.timeoutMs<1||config.timeoutMs>60000))return false;
 try{buildAuthLink(appUrl,'invite','preflight');return true;}catch{return false;}
}
export function createInviteService({authClient,deliveryClient,mailConfig,appUrl}){
 return async function send(jwt,intentId){
  if(!configured(mailConfig,appUrl))return result(503,'mail_not_configured');
  if(typeof jwt!=='string'||jwt.length>8192||!jwt||!UUID.test(intentId))return result(400,'invalid_request');
  let user;
  try{
   const response=await authClient.auth.getUser(jwt);
   if(response?.error)return result(401,'access_denied');
   user=response?.data?.user;
  }catch{return result(503,'auth_unavailable');}
  if(!UUID.test(user?.id||'')||!user.email_confirmed_at)return result(401,'access_denied');
  const actor=user.id;
  let claim;
  try{
   const response=await deliveryClient.rpc('civil_invite_claim_once',{p_actor:actor,p_intent:intentId});
   if(response?.error){
    const code=response.error.code;
    if(code==='42501')return result(403,'access_denied');
    if(code==='55000'||code==='22023')return result(409,'invitation_unavailable');
    if(code==='54000')return result(429,'rate_limited');
    return result(503,'delivery_unknown');
   }
   if(!Array.isArray(response?.data)||response.data.length!==1)return result(503,'delivery_unknown');
   claim=response.data[0];
   if(claim.id!==intentId||claim.actorId!==actor||claim.state!=='pending'||!UUID.test(claim.token||'')||!UUID.test(claim.operationId||'')||!isValidEmail(claim.email))return result(503,'delivery_unknown');
  }catch{return result(503,'delivery_unknown');}
  // This claim is durable before the provider is invoked. If execution
  // stops here, the pending attempt blocks any further automatic delivery.
  const outcome=await deliverInvitation({
   appUrl,
   resolveAuthorizedIntent:async()=>claim,
   reserveAttempt:async()=>({ok:true,operationId:claim.operationId}),
   sendMail:mail=>sendEmailWith(mailConfig,mail),
   recordOutcome:async(operationId,state)=>{
    const response=await deliveryClient.rpc('civil_invite_record',{p_actor:actor,p_operation:operationId,p_outcome:state});
    if(!response||response.error)throw Error('record failed');
   }
  },actor,intentId);
  if(outcome.ok)return accepted();
  return result(502,outcome.code==='provider_rejected'?'provider_rejected':'delivery_unknown');
 };
}
export function createInviteHttpHandler({service,origin}){
 const allowedOrigin=new URL(origin).origin;
 return async function handle(req,res,next){
  if(req.url!==INVITE_PATH){if(next)return next();res.writeHead(404);res.end();return;}
  const reply=({status,body})=>{
   res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
   res.end(JSON.stringify(body));
  };
  if(req.method!=='POST')return reply(result(405,'invalid_request'));
  if(req.headers.origin!==allowedOrigin)return reply(result(403,'access_denied'));
  if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')return reply(result(415,'invalid_request'));
  const auth=req.headers.authorization;
  if(typeof auth!=='string'||!/^Bearer [A-Za-z0-9._-]{16,8192}$/.test(auth))return reply(result(401,'access_denied'));
  let size=0,chunks=[];
  try{
   for await(const chunk of req){
    size+=chunk.length;
    if(size>512){reply(result(413,'invalid_request'));return;}
    chunks.push(chunk);
   }
   const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   if(!value||typeof value!=='object'||Object.keys(value).length!==1||!UUID.test(value.intentId||''))return reply(result(400,'invalid_request'));
   reply(await service(auth.slice(7),value.intentId));
  }catch{if(!res.headersSent)reply(result(400,'invalid_request'));else res.end();}
 };
}

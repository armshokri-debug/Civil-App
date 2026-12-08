// Data API adapter for the verified CIVIL SQL proposal (checkpoint G).
// Browser calls only with an injected CIVIL authenticated SDK client.
// Case lifecycle mutations use RPCs. Message inserts are limited to the reviewed RLS contract.
// No elevated keys, local/demo fallback or automatic write retries.
import {states,stageForStatus} from '../cases.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES=new Set(['client','expert','admin']);
const CATEGORIES=new Set(['contract','repair','paint','brick','renovate','door','cabinet','electric','plumbing','tile','ac']);
export class CivilDataError extends Error {
  constructor(code){super(code);this.name='CivilDataError';this.code=code;}
}
const invalid=()=>{throw new CivilDataError('contract_invalid');};
const id=value=>typeof value==='string'&&UUID.test(value)?value:invalid();
const amount=value=>{
  if(value===null||value==='')return null;
  if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+$/.test(value)))return invalid();
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>=0&&n<=1e12?n:invalid();
};
const integer=value=>Number.isSafeInteger(value)&&value>=0?value:invalid();
const string=value=>typeof value==='string'?value:invalid();
const date=value=>value===null||value===''||value===undefined?null:typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value:invalid();
function classify(error,write){
  if(error?.code==='40001')return 'stale_revision';
  if(error?.code==='42501'||error?.status===401||error?.status===403)return 'access_denied';
  if(['22023','23514','23502','22007','22P02'].includes(error?.code))return 'invalid_request';
  return write?'write_unknown':'read_failed';
}
async function request(fn,write=false){
  let response;
  try{response=await fn();}catch{throw new CivilDataError(write?'write_unknown':'read_failed');}
  if(!response||response.error)throw new CivilDataError(classify(response?.error,write));
  if(!Object.hasOwn(response,'data'))throw new CivilDataError(write?'write_unknown':'contract_invalid');
  return response.data;
}
function committedResult(fn){try{return fn();}catch{throw new CivilDataError('write_unknown');}}
const fields='id,client_id,expert_id,kind,category,title,description,address,requested_date,budget,quote,status,revision,rating,review_text,created_at,updated_at';
export function mapCase(row){
  if(!row||!Object.hasOwn(states,row.status)||!['project','service'].includes(row.kind)||!CATEGORIES.has(row.category))return invalid();
  const rating=row.rating===null?null:integer(row.rating);
  if(rating!==null&&(rating<1||rating>5))return invalid();
  const out={id:id(row.id),clientId:id(row.client_id),expert:row.expert_id===null?'':id(row.expert_id),kind:row.kind,category:row.category,title:string(row.title),description:string(row.description),address:string(row.address),date:date(row.requested_date)||'',budget:amount(row.budget),quote:amount(row.quote),status:row.status,stage:stageForStatus(row.status),revision:integer(row.revision),created:string(row.created_at),updated:string(row.updated_at),review:rating===null?null:{rating,text:row.review_text??''}};
  if(row.kind==='project')out.projectName=out.title;
  return out;
}
function mapEvent(row){
  if(!ROLES.has(row.actor_role))return invalid();
  return {caseId:id(row.case_id),revision:integer(row.revision),actor:id(row.actor_id),role:row.actor_role,action:string(row.action),note:string(row.note),at:string(row.created_at)};
}
// Keyset pagination avoids silent truncation at the default Data API row limit.
// Bounded result size; fail closed rather than returning an incomplete workspace.
async function list(client,table,columns,sortKey,map,filter){
  const rows=[];let last=null;
  for(let page=0;page<100;page++){
    const data=await request(()=>{
      let q=client.from(table).select(columns);
      if(filter)q=q.eq(filter[0],filter[1]);
      if(last!==null)q=q.gt(sortKey,last);
      return q.order(sortKey,{ascending:true}).limit(100);
    });
    if(!Array.isArray(data)||data.length>100)return invalid();
    if(data.length===0)return rows;
    for(const row of data){
      const key=row[sortKey];
      if(key===undefined||key===null||(last!==null&&key<=last))return invalid();
      rows.push(map(row));last=key;
    }
  }
  throw new CivilDataError('workspace_limit');
}
export function createCivilRepository(client){
  if(typeof client?.from!=='function'||typeof client?.rpc!=='function')throw new CivilDataError('not_configured');
  return Object.freeze({
    async loadAccess(userId){
      const data=await request(()=>client.from('civil_profiles').select('id,role,display_name,enabled,password_ready').eq('id',id(userId)).maybeSingle());
      if(data===null)return null;
      if(id(data.id)!==userId||!ROLES.has(data.role)||typeof data.enabled!=='boolean'||typeof data.password_ready!=='boolean')return invalid();
      return {id:data.id,role:data.role,displayName:string(data.display_name),enabled:data.enabled,passwordReady:data.password_ready};
    },
    async listAdminExpertSkills(){
      const rows=await request(()=>client.rpc('civil_admin_expert_skills'));
      if(!Array.isArray(rows)||rows.length>=1000)return invalid();
      const seen=new Set();
      return Object.freeze(rows.map(row=>{
        const expertId=id(row.id);
        if(seen.has(expertId)||!Array.isArray(row.skills)||row.skills.some(s=>!CATEGORIES.has(s))||new Set(row.skills).size!==row.skills.length)return invalid();
        seen.add(expertId);
        return Object.freeze({id:expertId,skills:Object.freeze([...row.skills].sort())});
      }));
    },
    async setExpertSkills(expertId,expected,skills){
      const canonical=values=>{
        if(!Array.isArray(values)||values.length>11||values.some(s=>!CATEGORIES.has(s))||new Set(values).size!==values.length)throw new CivilDataError('invalid_request');
        return [...values].sort();
      };
      const next=canonical(skills),previous=canonical(expected);
      const data=await request(()=>client.rpc('civil_admin_set_expert_skills',{p_expert:id(expertId),p_expected:previous,p_skills:next}),true);
      return committedResult(()=>{
        if(JSON.stringify(canonical(data))!==JSON.stringify(next))return invalid();
        return Object.freeze(next);
      });
    },
    async listAdminUsers(){
      const rows=await request(()=>client.rpc('civil_admin_users'));
      if(!Array.isArray(rows)||rows.length>=1000)return invalid();
      const seen=new Set();
      return Object.freeze(rows.map(row=>{
        const userId=id(row.id);
        if(seen.has(userId)||!ROLES.has(row.role)||typeof row.enabled!=='boolean'||typeof row.passwordReady!=='boolean')return invalid();
        const expected=!row.passwordReady?'pending_activation':row.enabled?'active':row.role==='expert'?'awaiting_approval':'disabled';
        if(row.approvalState!==expected)return invalid();
        seen.add(userId);
        return Object.freeze({id:userId,email:row.email===null?'':string(row.email),displayName:string(row.displayName),role:row.role,enabled:row.enabled,passwordReady:row.passwordReady,approvalState:expected});
      }));
    },
    async listInviteDelivery(){
      const rows=await request(()=>client.rpc('civil_invite_delivery_status'));
      if(!Array.isArray(rows)||rows.length>=1000)return invalid();
      const seen=new Set();
      return Object.freeze(rows.map(row=>{
        const intentId=id(row.id);
        if(seen.has(intentId)||!['not_sent','pending','accepted','unknown','rejected'].includes(row.outcome))return invalid();
        seen.add(intentId);
        return Object.freeze({id:intentId,outcome:row.outcome});
      }));
    },
    async listInvitations(){
      const rows=await request(()=>client.rpc('civil_invite_list'));
      if(!Array.isArray(rows)||rows.length>=1000)return invalid();
      const seen=new Set();
      return Object.freeze(rows.map(row=>{
        const intentId=id(row.id);
        if(seen.has(intentId)||!['client','expert'].includes(row.role)||!['pending','accepted','expired','cancelled'].includes(row.state)||!Number.isFinite(Date.parse(row.createdAt))||!Number.isFinite(Date.parse(row.expiresAt)))return invalid();
        seen.add(intentId);
        return Object.freeze({id:intentId,email:string(row.email),name:row.name===null?'':string(row.name),role:row.role,state:row.state,createdAt:row.createdAt,expiresAt:row.expiresAt});
      }));
    },
    async setAccountEnabled(userId,enabled){
      if(typeof enabled!=='boolean')throw new CivilDataError('invalid_request');
      await request(()=>client.rpc('civil_admin_profile',{p_user:id(userId),p_enabled:enabled}),true);
      return true;
    },
    async createInvitation({email,role,name}){
      const address=string(email).trim().toLowerCase(),displayName=string(name??'').trim();
      if(!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(address)||address.length>254||displayName.length>120||!['client','expert'].includes(role))throw new CivilDataError('invalid_request');
      const result=await request(()=>client.rpc('civil_invite_create',{p_email:address,p_role:role,p_name:displayName||null}),true);
      return committedResult(()=>id(result));
    },
    async cancelInvitation(intentId){
      await request(()=>client.rpc('civil_invite_cancel',{p_intent:id(intentId)}),true);
      return true;
    },
    async listExperts(){
      // The current directory RPC is ordered and bounded by the Data API.
      // Refuse the default row ceiling rather than silently hide specialists.
      const rows=await request(()=>client.rpc('civil_expert_directory'));
      if(!Array.isArray(rows)||rows.length>=1000)return invalid();
      const seen=new Set();
      return rows.map(row=>{
        const expertId=id(row.id);
        if(seen.has(expertId)||!Array.isArray(row.skills)||!row.skills.length||row.skills.some(x=>!CATEGORIES.has(x)))return invalid();
        seen.add(expertId);
        return Object.freeze({id:expertId,displayName:string(row.displayName),skills:Object.freeze([...row.skills])});
      });
    },
    listCases(){return list(client,'civil_cases',fields,'id',mapCase);},
    async getCase(caseId){
      const expected=id(caseId);
      const row=await request(()=>client.from('civil_cases').select(fields).eq('id',expected).maybeSingle());
      if(row===null)return null;
      const mapped=mapCase(row);
      if(mapped.id!==expected)return invalid();
      return mapped;
    },
    listMembers(caseId){
      const expected=id(caseId);
      return list(client,'civil_case_members','case_id,expert_id','expert_id',row=>{
        if(id(row.case_id)!==expected)return invalid();
        return id(row.expert_id);
      },['case_id',expected]);
    },
    listEvents(caseId){
      const expected=id(caseId);
      return list(client,'civil_case_events','case_id,revision,actor_id,actor_role,action,note,created_at','revision',row=>{
        const event=mapEvent(row);
        if(event.caseId!==expected)return invalid();
        return event;
      },['case_id',expected]);
    },
    async listCaseMessages(caseId){
      const expected=id(caseId);
      const rows=await list(client,'civil_case_messages','id,case_id,sender_id,body,created_at','id',row=>{
        if(id(row.case_id)!==expected)return invalid();
        const body=string(row.body),at=string(row.created_at);
        if(!body.trim()||body.length>1000||!Number.isFinite(Date.parse(at)))return invalid();
        return Object.freeze({id:id(row.id),caseId:expected,senderId:id(row.sender_id),body,at});
      },['case_id',expected]);
      return rows.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.id.localeCompare(b.id));
    },
    async postCaseMessage(caseId,senderId,body){
      const expected=id(caseId),sender=id(senderId),text=string(body).trim();
      if(!text||text.length>1000)throw new CivilDataError('invalid_request');
      const row=await request(()=>client.from('civil_case_messages').insert({case_id:expected,sender_id:sender,body:text}).select('id,case_id,sender_id').single(),true);
      return committedResult(()=>{
        if(id(row.case_id)!==expected||id(row.sender_id)!==sender)return invalid();
        return id(row.id);
      });
    },
    async listDirectMessages(){
      const rows=await list(client,'civil_direct_messages','id,client_id,expert_id,sender_id,body,created_at','id',row=>{
        const clientId=id(row.client_id),expertId=id(row.expert_id),senderId=id(row.sender_id);
        const body=string(row.body),at=string(row.created_at);
        if(clientId===expertId||![clientId,expertId].includes(senderId)||!body.trim()||body.length>1000||!Number.isFinite(Date.parse(at)))return invalid();
        return Object.freeze({id:id(row.id),clientId,expertId,senderId,body,at});
      });
      return rows.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.id.localeCompare(b.id));
    },
    async postDirectMessage(clientId,expertId,senderId,body){
      const c=id(clientId),e=id(expertId),sender=id(senderId),text=string(body).trim();
      if(c===e||![c,e].includes(sender)||!text||text.length>1000)throw new CivilDataError('invalid_request');
      const row=await request(()=>client.from('civil_direct_messages').insert({client_id:c,expert_id:e,sender_id:sender,body:text}).select('id,client_id,expert_id,sender_id').single(),true);
      return committedResult(()=>{
        if(id(row.client_id)!==c||id(row.expert_id)!==e||id(row.sender_id)!==sender)return invalid();
        return id(row.id);
      });
    },
    async createCase(input){
      if(!['project','service'].includes(input.kind)||!CATEGORIES.has(input.category))return invalid();
      const p={p_kind:input.kind,p_category:input.category,p_title:string(input.title),p_description:string(input.description),p_address:string(input.address),p_date:date(input.date),p_budget:amount(input.budget??null),p_expert:input.expert?id(input.expert):null};
      const created=await request(()=>client.rpc('civil_case_create',p),true);
      return committedResult(()=>id(created));
    },
    async perform(caseId,revision,action,input={}){
      const actions=new Set(['assign','accept','decline','quote','approve','revise','start','report','submit','confirm','rework','cancel','review','message']);
      if(!actions.has(action))return invalid();
      const p={p_case:id(caseId),p_revision:integer(revision),p_action:action,p_expert:action==='assign'?id(input.expert):null,p_amount:action==='quote'?amount(input.amount):null,p_note:typeof input.text==='string'?input.text:'',p_rating:action==='review'?integer(Number(input.rating)):null};
      const next=await request(()=>client.rpc('civil_case_action',p),true);
      return committedResult(()=>{if(integer(next)!==revision+1)return invalid();return next;});
    }
  });
}

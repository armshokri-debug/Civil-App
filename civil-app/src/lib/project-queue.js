// A local projection of already-authorized cases, never an authorization or write path.
import {caseActions} from './case-permissions.js';
import {states} from './cases.js';
import {label} from '../data/catalog.js';
export const queueFilters=Object.freeze(['all','project','service','active','action','done','cancelled']);
export const normalizeCaseSearch=value=>String(value??'').normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u064b-\u065f\u0670]/g,'').replace(/[\u200c\u200d]/g,' ').replace(/[۰-۹٠-٩]/g,ch=>String(ch.charCodeAt(0)-(ch.charCodeAt(0)>=0x6f0?0x6f0:0x660))).toLowerCase().replace(/\s+/g,' ').trim();
export const availableCaseActions=(actor,item)=>actor?caseActions(actor,item).filter(a=>a!=='message'&&a!=='cancel'):[];
const closed=item=>item.status==='done'||item.status==='cancelled'||(!item.status&&item.stage===3);
function matches(item,filter,actor){
 switch(filter){
  case 'project':return item.kind==='project';
  case 'service':return item.kind!=='project';
  case 'active':return !closed(item);
  case 'action':return availableCaseActions(actor,item).length>0;
  case 'done':return item.status==='done'||(!item.status&&item.stage===3);
  case 'cancelled':return item.status==='cancelled';
  default:return true;
 }
}
export function projectQueue(items,{actor=null,filter='all',query=''}={}){
 const counts=Object.fromEntries(queueFilters.map(k=>[k,0])),visible=[];
 const terms=normalizeCaseSearch(query).split(' ').filter(Boolean);
 for(const item of items){
  for(const k of queueFilters)if(matches(item,k,actor))counts[k]++;
  if(!matches(item,filter,actor))continue;
  const haystack=normalizeCaseSearch([item.title,item.projectName,item.id,item.address,item.client,label(item.category),states[item.status]].filter(Boolean).join(' '));
  if(terms.every(term=>haystack.includes(term)))visible.push(item);
 }
 return {counts,visible};
}

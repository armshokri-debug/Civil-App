import {CivilDataError} from './repository.js';
export function groupDirectMessages(profile,rows){
 if(!profile||!['client','expert','admin'].includes(profile.role))throw new CivilDataError('access_denied');
 const groups=new Map(),ids=new Set();
 for(const m of rows){
  if(ids.has(m.id)||m.clientId===m.expertId||![m.clientId,m.expertId].includes(m.senderId))throw new CivilDataError('contract_invalid');
  ids.add(m.id);
  if((profile.role==='client'&&m.clientId!==profile.id)||(profile.role==='expert'&&m.expertId!==profile.id))throw new CivilDataError('access_denied');
  const key=m.clientId+':'+m.expertId;
  if(!groups.has(key))groups.set(key,{key,clientId:m.clientId,expertId:m.expertId,messages:[]});
  groups.get(key).messages.push(Object.freeze({...m}));
 }
 return Object.freeze([...groups.values()].map(t=>Object.freeze({...t,messages:Object.freeze(t.messages.sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||a.id.localeCompare(b.id)))})).sort((a,b)=>Date.parse(b.messages.at(-1).at)-Date.parse(a.messages.at(-1).at)||a.key.localeCompare(b.key)));
}
export function canSendDirect(profile,thread){
 return !!profile&&!!thread&&((profile.role==='client'&&profile.id===thread.clientId)||(profile.role==='expert'&&profile.id===thread.expertId&&thread.messages.some(m=>m.senderId===thread.clientId)));
}

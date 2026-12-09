// Shared presentation policy only. The backend remains authoritative.
// This module accepts server-verified actors or separately validated demo actors.
import {states} from './cases.js';
const knownRole=a=>!!a&&typeof a.id==='string'&&a.id.length>0&&['client','expert','admin'].includes(a.role);
export function canPresentCase(a,o){
 return knownRole(a)&&!!o&&(a.role==='admin'||(a.role==='client'&&o.clientId===a.id)||(a.role==='expert'&&(o.expert===a.id||(Array.isArray(o.team)&&o.team.includes(a.id)))));
}
export function caseActions(a,o){
 if(!canPresentCase(a,o)||!Object.hasOwn(states,o.status))return [];
 const s=o.status,actions=[];
 if(a.role==='admin'&&['requested','offered','accepted'].includes(s))actions.push('assign');
 if(a.role==='expert'&&o.expert===a.id){
  if(s==='offered')actions.push('accept','decline');
  if(s==='accepted')actions.push('quote');
  if(s==='approved')actions.push('start');
  if(s==='working')actions.push('report','submit');
 }
 if(a.role==='client'){
  if(s==='quoted')actions.push('approve','revise');
  if(s==='submitted')actions.push('confirm','rework');
  if(s==='done'&&!o.review)actions.push('review');
  if(['requested','offered','accepted','quoted'].includes(s))actions.push('cancel');
 }
 if(!['done','cancelled'].includes(s))actions.push('message');
 return actions;
}

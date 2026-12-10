import {seedWorkspace} from '../data/demo.js';
import {categories} from '../data/catalog.js';
import {legacyAdvance,requestCategory,validBudget} from './cases.js';
export {stages} from './cases.js';
export const initial=()=>({orders:[],favorites:[],cart:{},messages:[],profile:{name:'',phone:'',city:'قشم'},reviews:{}});
export function restore(storage){try{let s=JSON.parse(storage.getItem('civil.demo.v1'));return s&&Array.isArray(s.orders)&&Array.isArray(s.favorites)?{...initial(),...s}:initial()}catch{return initial()}}
export function validateRequest(d){return !!(requestCategory(d.category,categories)&&d.address?.trim()&&d.description?.trim().length>=8&&(d.kind!=='project'||d.projectName?.trim())&&validBudget(d.budget))}
export function createOrder(d,id){if(!validateRequest(d))throw Error('invalid request');return {id,...(d.kind==='project'?{kind:'project',projectName:d.projectName.trim()}:{}),category:d.category,address:d.address,description:d.description,date:d.date||'',budget:d.budget||'',expert:d.expert||'',photo:d.photo||'',stage:0,created:new Date().toISOString()}}
export const advance=legacyAdvance;
export function cartTotal(cart,products){return products.reduce((a,p)=>a+p.price*(cart[p.id]||0),0)}
export function estimate(area,low,high){if(!Number.isFinite(area)||area<=0||!Number.isFinite(low)||!Number.isFinite(high)||low<=0||high<low)throw Error('invalid estimate');return [Math.round(area*low),Math.round(area*high)]}

export const workspaceKey=demo=>demo?'civil.demo.showcase.v1':'civil.demo.v1';
export function loadWorkspace(storage,demo){if(!demo)return restore(storage);try{const raw=storage.getItem(workspaceKey(true));if(raw){const s=JSON.parse(raw);if(Array.isArray(s.orders)&&Array.isArray(s.favorites))return {...initial(),...s};}}catch{}return seedWorkspace(initial());}
export function demoMode(storage){try{return storage.getItem('civil.workspace.mode')!=='clean'}catch{return true}}

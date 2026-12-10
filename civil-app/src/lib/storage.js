// Versioned browser persistence boundary. Not an authentication or concurrency boundary.
import {initial,workspaceKey,demoMode} from './domain.js';
import {seedWorkspace} from '../data/demo.js';
import {initialPortal,seedDirectMessages,portalKey,personalKey,people} from './roles.js';

export const SCHEMA_VERSION=1;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validWorkspace=x=>record(x)&&Array.isArray(x.orders)&&Array.isArray(x.favorites)
  &&['cart','profile','reviews'].every(k=>x[k]===undefined||record(x[k]))
  &&(x.messages===undefined||Array.isArray(x.messages));
const validPortal=x=>record(x)&&Array.isArray(x.orders)&&record(x.availability)
  &&(x.directMessages===undefined||Array.isArray(x.directMessages));
const normalizeWorkspace=x=>({...initial(),...x,profile:{...initial().profile,...x.profile}});
const normalizePortal=x=>({...x,directMessages:x.directMessages??seedDirectMessages()});
const initialRole=()=>({...initialPortal(),directMessages:seedDirectMessages()});

export const messages={
  unavailable:'دسترسی به حافظه دستگاه ممکن نیست؛ اطلاعات قبلی تغییر نکرده‌اند.',
  corrupt:'اطلاعات ذخیره‌شده قابل خواندن نیست؛ برای محافظت از داده‌ها، ذخیره متوقف شده است.',
  future:'نسخه اطلاعات جدیدتر از برنامه است؛ ذخیره متوقف شد.',
  stale:'اطلاعات در تب دیگری تغییر کرده‌اند؛ پیش از ادامه صفحه را تازه‌سازی کنید.',
  write:'ذخیره اطلاعات ناموفق بود؛ فضای دستگاه را بررسی کنید.',
  invalid:'اطلاعات جدید معتبر نیستند؛ تغییری ذخیره نشد.'
};

function read(storage,key,fallback,valid,normalize){
  const base={key,raw:null,data:fallback(),issue:null,valid,normalize};
  let raw;
  try {raw=storage.getItem(key);} catch {return {...base,issue:'unavailable'};}
  if(raw===null)return base;
  try{
    const parsed=JSON.parse(raw);
    if(!record(parsed))return {...base,raw,issue:'corrupt'};
    const version=parsed.schemaVersion??0;
    if(Number.isInteger(version)&&version>SCHEMA_VERSION)return {...base,raw,issue:'future'};
    if(![0,SCHEMA_VERSION].includes(version)||!valid(parsed))return {...base,raw,issue:'corrupt'};
    const {schemaVersion,...payload}=parsed;
    return {...base,raw,data:normalize(payload)};
  }catch{return {...base,raw,issue:'corrupt'};}
}
export function readPersonal(storage,actor,demo){
  const name=actor?people[actor.role].find(x=>x.id===actor.id).name:'';
  const fallback=()=>actor?{...initial(),profile:{...initial().profile,name}}
    :demo?seedWorkspace(initial()):initial();
  const normalize=x=>{
    const data=normalizeWorkspace(x);
    if(actor&&!data.profile.name)data.profile={...data.profile,name};
    return data;
  };
  return read(storage,actor?personalKey(actor):workspaceKey(demo),fallback,validWorkspace,normalize);
}
export function readRole(storage){
  return read(storage,portalKey,initialRole,validPortal,normalizePortal);
}
export function readMode(storage){return demoMode(storage);}
export function saveSnapshot(storage,snapshot,next){
  if(snapshot.issue)return {ok:false,issue:snapshot.issue,snapshot};
  if(!snapshot.valid(next))return {ok:false,issue:'invalid',snapshot};
  let current;
  try {current=storage.getItem(snapshot.key);}catch{return {ok:false,issue:'unavailable',snapshot};}
  if(current!==snapshot.raw)return {ok:false,issue:'stale',snapshot:{...snapshot,issue:'stale'}};
  try{
    const raw=JSON.stringify({...next,schemaVersion:SCHEMA_VERSION});
    storage.setItem(snapshot.key,raw);
    return {ok:true,snapshot:{...snapshot,raw,data:next}};
  }catch{return {ok:false,issue:'write',snapshot};}
}

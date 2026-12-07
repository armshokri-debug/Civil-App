import {roles,people,validActor} from './lib/roles.js';
const sessionKey='civil.portal.session.v1';
function readSession(){try{const route=location.hash.slice(1);if(Object.hasOwn(roles,route))return null;const a=JSON.parse(sessionStorage.getItem(sessionKey));return a==='showcase'||validActor(a)?a:null;}catch{return null;}}
function initialRole(){const r=location.hash.slice(1);return Object.hasOwn(roles,r)?r:'client';}
export function createPortal(React,Showcase){const h=React.createElement;
 const el=(tag,cls,...kids)=>h(tag,{className:cls},...kids);
 const button=(label,fn,cls='secondary',attrs={})=>h('button',{type:'button',className:cls,onClick:fn,...attrs},label);
 const field=(title,props,tag='input',children)=>h('label',{className:'field'},el('span','field-label',title),h(tag,props,children));
 const options=xs=>xs.map(([value,name])=>h('option',{key:value,value},name));
 const logo=()=>el('div','portal-brand',h('img',{src:'./assets/civil-mark-dark.svg',width:36,height:32,alt:''}),h('strong',{lang:'en',dir:'ltr'},'CIVIL'));
 return function Portal(){
  const [actor,setActor]=React.useState(readSession);
  const [role,setRole]=React.useState(initialRole);
  const [person,setPerson]=React.useState(()=>people[initialRole()][0].id);
  function enter(a){try{sessionStorage.setItem(sessionKey,JSON.stringify(a));history.replaceState(null,'',location.pathname+location.search);}catch{}setActor(a);window.scrollTo(0,0);}
  function signOut(){try{sessionStorage.removeItem(sessionKey);}catch{}setActor(null);window.scrollTo(0,0);}
  if(actor==='showcase')return h(React.Fragment,null,h(Showcase,{key:'showcase'}),el('div','showcase-return',button('بازگشت به صفحه ورود',signOut,'workspace-switch')));
  if(!actor)return el('main','portal-login',el('section','portal-login-art',h('img',{src:'./assets/qeshm-villa-1200.webp',alt:'معماری مفهومی قشم'}),el('div','portal-art-copy',h('span',{className:'login-photo-caption'},'معماری مفهومی · قشم'))),el('section','portal-login-form',logo(),h('h1',null,'ورود به سیویل'),el('div','portal-role-grid',...Object.entries(roles).map(([id,t])=>button(h(React.Fragment,null,h('svg',{viewBox:'0 0 24 24',width:22,height:22,fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:{client:'M20 21v-2a7 7 0 0 0-7-7h-2a7 7 0 0 0-7 7v2 M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8',expert:'M3 17h18v3H3z M5 17v-5a7 7 0 0 1 14 0v5 M10 5v7 M14 5v7',admin:'m12 2 9 4v6c0 5-5 8-9 10-4-2-9-5-9-10V6z M8 12l3 3 5-6'}[id]})),h('span',null,t)),()=>{setRole(id);setPerson(people[id][0].id);},'portal-role '+(role===id?'active':''),{'aria-pressed':role===id,key:id}))),field('حساب نمونه',{value:person,onChange:e=>setPerson(e.target.value)},'select',options(people[role].map(p=>[p.id,p.name]))),button('ورود آزمایشی',()=>{const a={role,id:person};if(validActor(a))enter(a);},'primary big'),button('نمایش عمومی نسخه آزمایشی',()=>enter('showcase'),'text-btn portal-preview-link'),el('p','portal-disclaimer','ورود آزمایشی بدون رمز؛ اطلاعات واقعی وارد نکنید.')));
  return h(Showcase,{key:actor.role+':'+actor.id,actor,onSignOut:signOut});
 };
}

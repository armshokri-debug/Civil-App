import {roles,people,validActor} from './lib/roles.js';
const roleText={client:'ثبت درخواست، دریافت قیمت و پیگیری پروژه‌های خودتان',expert:'دریافت کار، اعلام قیمت، گزارش پیشرفت و تحویل',admin:'مدیریت شبکه متخصصان، تخصیص کار و نظارت بر همه پرونده‌ها'};
const sessionKey='civil.portal.session.v1';
function readSession(){try{const route=location.hash.slice(1);if(Object.hasOwn(roles,route))return null;const a=JSON.parse(sessionStorage.getItem(sessionKey));return a==='showcase'||validActor(a)?a:null;}catch{return null;}}
function initialRole(){const r=location.hash.slice(1);return Object.hasOwn(roles,r)?r:'client';}
export function createPortal(React,Showcase){const h=React.createElement;
 const el=(tag,cls,...kids)=>h(tag,{className:cls},...kids);
 const button=(label,fn,cls='secondary',attrs={})=>h('button',{type:'button',className:cls,onClick:fn,...attrs},label);
 const field=(title,props,tag='input',children)=>h('label',{className:'field'},el('span','field-label',title),h(tag,props,children));
 const options=xs=>xs.map(([value,name])=>h('option',{key:value,value},name));
 const logo=()=>el('div','portal-brand',h('img',{src:'./assets/civil-mark.svg',width:36,height:32,alt:''}),h('strong',{lang:'en',dir:'ltr'},'CIVIL'));
 return function Portal(){
  const [actor,setActor]=React.useState(readSession);
  const [role,setRole]=React.useState(initialRole);
  const [person,setPerson]=React.useState(()=>people[initialRole()][0].id);
  function enter(a){try{sessionStorage.setItem(sessionKey,JSON.stringify(a));history.replaceState(null,'',location.pathname+location.search);}catch{}setActor(a);window.scrollTo(0,0);}
  function signOut(){try{sessionStorage.removeItem(sessionKey);}catch{}setActor(null);window.scrollTo(0,0);}
  if(actor==='showcase')return h(React.Fragment,null,h(Showcase,{key:'showcase'}),el('div','showcase-return',button('بازگشت به صفحه ورود',signOut,'workspace-switch')));
  if(!actor)return el('main','portal-login',el('section','portal-login-art',h('img',{src:'./assets/qeshm-villa-1200.webp',alt:'معماری مفهومی قشم'}),el('div','portal-art-copy',logo(),h('h1',null,'هوشمندانه‌تر بساز.'),h('p',null,'یک شبکه، سه محیط کاربری.'))),el('section','portal-login-form',logo(),h('h1',null,'ورود به سیویل'),el('p','muted','نسخه آزمایشی · انتخاب حساب نمونه بدون رمز عبور'),el('div','portal-role-grid',...Object.entries(roles).map(([id,t])=>button(t,()=>{setRole(id);setPerson(people[id][0].id);},'portal-role '+(role===id?'active':''),{'aria-pressed':role===id}))),el('p','portal-role-desc',roleText[role]),field('حساب نمونه',{value:person,onChange:e=>setPerson(e.target.value)},'select',options(people[role].map(p=>[p.id,p.name]))),button('ورود آزمایشی',()=>{const a={role,id:person};if(validActor(a))enter(a);},'primary big'),button('نمایش عمومی نسخه آزمایشی',()=>enter('showcase'),'secondary big'),el('p','portal-disclaimer','همه حساب‌ها و پرونده‌ها ساختگی‌اند. این ورود برای نمایش گردش کار است، نه احراز هویت امن. اطلاعات واقعی وارد نکنید.')));
  return h(Showcase,{key:actor.role+':'+actor.id,actor,onSignOut:signOut});
 };
}

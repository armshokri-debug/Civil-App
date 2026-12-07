import {demoExperts,seedWorkspace} from '../data/demo.js';
import {categories} from '../data/catalog.js';
import {states,nextStatus,statusForStage,text,requestCategory,validBudget} from './cases.js';
import {messageBody,groupThreads,appendDirect} from './messages.js';
export {states,stageForStatus} from './cases.js';
export const roles={client:'مشتری',expert:'متخصص',admin:'مدیر سیویل'};
export const clients=Array.from({length:10},(_,i)=>({id:'c'+String(i+1).padStart(2,'0'),name:'کارفرمای نمونه '+String(i+1).padStart(2,'0')}));
export const people={client:clients,expert:demoExperts,admin:[{id:'owner-demo',name:'مدیر آزمایشی سیویل'}]};

export const validActor=a=>!!(a&&Object.hasOwn(people,a.role)&&people[a.role].some(p=>p.id===a.id));
export const canRead=(a,o)=>validActor(a)&&!!o&&(a.role==='admin'||(a.role==='client'&&o.clientId===a.id)||(a.role==='expert'&&(o.expert===a.id||(o.team||[]).includes(a.id))));
export const visibleOrders=(a,data)=>data.orders.filter(o=>canRead(a,o));
export function initialPortal(){
 const source=seedWorkspace({});
 return {orders:source.orders.map(o=>({...o,clientId:o.clientId,status:statusForStage(o.stage,!!o.expert),quote:o.stage>0?Number(o.budget):null,events:[],messages:[],review:source.reviews[o.id]||null})),availability:{}};
}
export function allowed(a,o){
 if(!canRead(a,o)||!Object.hasOwn(states,o.status))return [];
 const s=o.status, actions=[];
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
const stamp=(a,action,note,now)=>({actor:a.id,role:a.role,action,note,at:now});
export function createCase(data,a,input,now=new Date().toISOString(),id='CASE-'+crypto.randomUUID()){
 if(!validActor(a)||a.role!=='client')throw Error('فقط مشتری می‌تواند درخواست ثبت کند.');
 const title=text(input.title,90),description=text(input.description),address=text(input.address,150),category=input.category;
 if(!title||description.length<8||!address||!requestCategory(category,categories))throw Error('عنوان، خدمت، آدرس و شرح معتبر وارد کنید.');
 const budget=input.budget==null||input.budget===''?null:Number(input.budget);
 if(!validBudget(budget))throw Error('بودجه معتبر وارد کنید.');
 const expert=input.expert||'';
 if(expert&&!demoExperts.some(e=>e.id===expert&&e.tags.includes(category)))throw Error('متخصص مناسب انتخاب کنید.');
 if(data.orders.some(o=>o.id===id))throw Error('شناسه تکراری');
 const o={id,title,description,address,category,kind:input.kind==='project'?'project':'service',...(input.kind==='project'?{projectName:title}:{}),budget,clientId:a.id,client:clients.find(c=>c.id===a.id).name,expert,team:[],status:expert?'offered':'requested',quote:null,created:now,date:text(input.date,10),photo:typeof input.photo==='string'&&/^data:image\/(jpeg|png|webp);base64,/.test(input.photo)&&input.photo.length<1500000?input.photo:'',demo:true,events:[stamp(a,'create','ثبت درخواست',now)],messages:[],review:null};
 return {...data,orders:[o,...data.orders]};
}
export function perform(data,a,id,action,payload={},now=new Date().toISOString()){
 const o=data.orders.find(x=>x.id===id);
 if(!allowed(a,o).includes(action))throw Error('این عملیات برای نقش یا مرحله فعلی مجاز نیست.');
 let next={...o,status:nextStatus(o.status,action)},note='';
 switch(action){
 case 'assign':{const e=demoExperts.find(x=>x.id===payload.expert&&x.tags.includes(o.category));if(!e)throw Error('متخصص مناسب انتخاب کنید.');next={...next,expert:e.id,team:[],quote:null};note=e.name;break;}
 case 'accept':break;
 case 'decline':next.expert='';next.team=[];break;
 case 'quote':{const amount=Number(payload.amount);if(!Number.isSafeInteger(amount)||amount<=0||amount>1e12)throw Error('مبلغ معتبر وارد کنید.');next.quote=amount;note=String(amount);break;}
 case 'approve':break;
 case 'revise':next.quote=null;break;
 case 'start':break;
 case 'report':note=text(payload.text);if(!note)throw Error('گزارش را وارد کنید.');break;
 case 'submit':note=text(payload.text);if(!note)throw Error('گزارش پایان کار را وارد کنید.');break;
 case 'confirm':break;
 case 'rework':note=text(payload.text);if(!note)throw Error('علت اصلاح را وارد کنید.');break;
 case 'review':{const rating=Number(payload.rating);if(!Number.isInteger(rating)||rating<1||rating>5)throw Error('امتیاز معتبر وارد کنید.');next.review={rating,text:text(payload.text)};break;}
 case 'cancel':break;
 case 'message':note=messageBody(payload.text);next.messages=[...(o.messages||[]),stamp(a,action,note,now)];break;
 default:throw Error('عملیات نامعتبر');
 }
 next.events=[...(o.events||[]),stamp(a,action,note,now)];
 return {...data,orders:data.orders.map(x=>x.id===id?next:x)};
}
export const portalKey='civil.roles.workspace.v1';
export function loadPortal(storage){try{const d=JSON.parse(storage.getItem(portalKey));if(d&&Array.isArray(d.orders)&&d.availability)return {...d,directMessages:Array.isArray(d.directMessages)?d.directMessages:seedDirectMessages()};}catch{}return {...initialPortal(),directMessages:seedDirectMessages()};}


export const personalKey=a=>'civil.role.personal.v1.'+a.role+'.'+a.id;
export function seedDirectMessages(){
 return [{id:'seed-chat-1',client:'c01',expert:'ali',from:'c01',text:'سلام، برای بررسی تابلو برق ویلا چه زمانی امکان بازدید دارید؟',at:'2026-11-29T09:00:00Z'},{id:'seed-chat-2',client:'c01',expert:'ali',from:'ali',text:'سلام، زمان بازدید را پس از بررسی درخواست هماهنگ می‌کنیم.',at:'2026-11-29T09:30:00Z'},{id:'seed-chat-3',client:'c02',expert:'d10',from:'c02',text:'سلام، برای تعویض روشنایی واحد نیاز به راهنمایی دارم.',at:'2026-11-30T10:00:00Z'}];
}
export function threadsFor(a,data){
 if(!validActor(a))return [];
 const source=Array.isArray(data.directMessages)?data.directMessages:seedDirectMessages();
 return groupThreads(source,m=>a.role==='admin'||(a.role==='client'?m.client===a.id:m.expert===a.id));
}
export function sendDirect(data,a,client,expert,message,now=new Date().toISOString(),id='MSG-'+crypto.randomUUID()){
 if(!validActor(a)||a.role==='admin'||!clients.some(c=>c.id===client)||!demoExperts.some(e=>e.id===expert)||(a.role==='client'?a.id!==client:a.id!==expert))throw Error('این گفتگو برای حساب شما مجاز نیست.');
 const source=Array.isArray(data.directMessages)?data.directMessages:seedDirectMessages();
 if(a.role==='expert'&&!source.some(m=>m.client===client&&m.expert===expert))throw Error('ابتدا مشتری باید گفتگو را آغاز کند.');
 return {...data,directMessages:appendDirect(source,{id,client,expert,from:a.id,text:message,at:now})};
}

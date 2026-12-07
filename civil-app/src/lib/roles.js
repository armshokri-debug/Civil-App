import {demoExperts,seedWorkspace} from '../data/demo.js';
import {categories} from '../data/catalog.js';
export const roles={client:'مشتری',expert:'متخصص',admin:'مدیر سیویل'};
export const clients=Array.from({length:10},(_,i)=>({id:'c'+String(i+1).padStart(2,'0'),name:'کارفرمای نمونه '+String(i+1).padStart(2,'0')}));
export const people={client:clients,expert:demoExperts,admin:[{id:'owner-demo',name:'مدیر آزمایشی سیویل'}]};
export const states={requested:'در انتظار تخصیص',offered:'در انتظار پذیرش متخصص',accepted:'در انتظار پیشنهاد قیمت',quoted:'در انتظار تأیید مشتری',approved:'آماده اجرا',working:'در حال اجرا',submitted:'در انتظار تأیید تحویل',done:'تحویل‌شده',cancelled:'لغوشده'};
export const validActor=a=>!!(a&&Object.hasOwn(people,a.role)&&people[a.role].some(p=>p.id===a.id));
export const canRead=(a,o)=>validActor(a)&&!!o&&(a.role==='admin'||(a.role==='client'&&o.clientId===a.id)||(a.role==='expert'&&(o.expert===a.id||(o.team||[]).includes(a.id))));
export const visibleOrders=(a,data)=>data.orders.filter(o=>canRead(a,o));
const stateFor=['offered','approved','working','done'];
export function initialPortal(){
 const source=seedWorkspace({});
 return {orders:source.orders.map(o=>({...o,clientId:'c'+o.client.slice(-2),status:stateFor[o.stage],quote:o.stage>0?Number(o.budget):null,events:[],messages:[],review:source.reviews[o.id]||null})),availability:{}};
}
export function allowed(a,o){
 if(!canRead(a,o))return [];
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
const text=(v,max=1000)=>String(v??'').trim().slice(0,max);
const stamp=(a,action,note,now)=>({actor:a.id,role:a.role,action,note,at:now});
export function createCase(data,a,input,now=new Date().toISOString(),id='CASE-'+crypto.randomUUID()){
 if(!validActor(a)||a.role!=='client')throw Error('فقط مشتری می‌تواند درخواست ثبت کند.');
 const title=text(input.title,90),description=text(input.description),address=text(input.address,150),category=input.category;
 if(!title||description.length<8||!address||!categories.some(c=>c[0]===category&&!['special','material','estimate'].includes(category)))throw Error('عنوان، خدمت، آدرس و شرح معتبر وارد کنید.');
 const expert=input.expert||'';
 if(expert&&!demoExperts.some(e=>e.id===expert&&e.tags.includes(category)))throw Error('متخصص مناسب انتخاب کنید.');
 if(data.orders.some(o=>o.id===id))throw Error('شناسه تکراری');
 const o={id,title,description,address,category,kind:input.kind==='project'?'project':'service',clientId:a.id,client:clients.find(c=>c.id===a.id).name,expert,team:[],status:expert?'offered':'requested',quote:null,created:now,date:text(input.date,10),photo:typeof input.photo==='string'&&/^data:image\/(jpeg|png|webp);base64,/.test(input.photo)&&input.photo.length<1500000?input.photo:'',demo:true,events:[stamp(a,'create','ثبت درخواست',now)],messages:[],review:null};
 return {...data,orders:[o,...data.orders]};
}
export function perform(data,a,id,action,payload={},now=new Date().toISOString()){
 const o=data.orders.find(x=>x.id===id);
 if(!allowed(a,o).includes(action))throw Error('این عملیات برای نقش یا مرحله فعلی مجاز نیست.');
 let next={...o},note='';
 switch(action){
 case 'assign':{const e=demoExperts.find(x=>x.id===payload.expert&&x.tags.includes(o.category));if(!e)throw Error('متخصص مناسب انتخاب کنید.');next={...next,expert:e.id,team:[],status:'offered',quote:null};note=e.name;break;}
 case 'accept':next.status='accepted';break;
 case 'decline':next.status='requested';next.expert='';next.team=[];break;
 case 'quote':{const amount=Number(payload.amount);if(!Number.isSafeInteger(amount)||amount<=0||amount>1e12)throw Error('مبلغ معتبر وارد کنید.');next.quote=amount;next.status='quoted';note=String(amount);break;}
 case 'approve':next.status='approved';break;
 case 'revise':next.status='accepted';next.quote=null;break;
 case 'start':next.status='working';break;
 case 'report':note=text(payload.text);if(!note)throw Error('گزارش را وارد کنید.');break;
 case 'submit':note=text(payload.text);if(!note)throw Error('گزارش پایان کار را وارد کنید.');next.status='submitted';break;
 case 'confirm':next.status='done';break;
 case 'rework':note=text(payload.text);if(!note)throw Error('علت اصلاح را وارد کنید.');next.status='working';break;
 case 'review':{const rating=Number(payload.rating);if(!Number.isInteger(rating)||rating<1||rating>5)throw Error('امتیاز معتبر وارد کنید.');next.review={rating,text:text(payload.text)};break;}
 case 'cancel':next.status='cancelled';break;
 case 'message':note=text(payload.text);if(!note)throw Error('متن پیام را وارد کنید.');next.messages=[...(o.messages||[]),stamp(a,action,note,now)];break;
 default:throw Error('عملیات نامعتبر');
 }
 next.events=[...(o.events||[]),stamp(a,action,note,now)];
 return {...data,orders:data.orders.map(x=>x.id===id?next:x)};
}
export const portalKey='civil.roles.workspace.v1';
export function loadPortal(storage){try{const d=JSON.parse(storage.getItem(portalKey));if(d&&Array.isArray(d.orders)&&d.availability)return d;}catch{}return initialPortal();}

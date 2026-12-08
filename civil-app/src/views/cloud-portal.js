import {createCivilCloudRuntime} from '../lib/cloud/runtime.js';
import {observeCivilChanges} from '../lib/cloud/realtime.js';
import {canSendDirect} from '../lib/cloud/direct-messages.js';
import {createAuthMarkers} from '../lib/auth/markers.js';
import {states,stages,requestCategory} from '../lib/cases.js';
import {categories,label,money,fa} from '../data/catalog.js';
import {createUi} from '../ui/primitives.js';

const roles={client:'مشتری',expert:'متخصص',admin:'مدیر سیویل'};
const labels={create:'ثبت درخواست',assign:'تخصیص متخصص',accept:'پذیرش کار',decline:'رد پیشنهاد کار',quote:'ارسال پیشنهاد قیمت',approve:'تأیید قیمت',revise:'درخواست اصلاح قیمت',start:'شروع اجرا',report:'ثبت گزارش پیشرفت',submit:'ارسال گزارش پایان کار',confirm:'تأیید تحویل',rework:'درخواست اصلاح اجرا',review:'ثبت امتیاز',cancel:'لغو درخواست',message:'ثبت یادداشت پرونده'};
const errors={stale_revision:'اطلاعات پرونده تغییر کرده است. ابتدا وضعیت را به‌روز کنید.',write_unknown:'نتیجه ثبت نامشخص است؛ قبل از تلاش دوباره وضعیت را بررسی کنید.',access_denied:'دسترسی مجاز نیست.',session_changed:'نشست تغییر کرده است. دوباره وارد شوید.',mutation_busy:'عملیات دیگری در حال انجام است.',invalid_request:'اطلاعات واردشده معتبر نیست.',read_failed:'دریافت اطلاعات ناموفق بود.'};
const issue=e=>errors[e?.code]||'عملیات انجام نشد. وضعیت حساب و اتصال را بررسی کنید.';
const draft=()=>({kind:'project',category:'contract',title:'',description:'',address:'',date:'',budget:'',expert:''});
export function createCloudPortal(React,client){
 const {h,el,btn,icon}=createUi(React);
 // Explicit control name: a wrapped select's option text must not become
 // part of its accessible name. Keep the existing visual label/layout.
 const field=(title,props,tag='input',children)=>h('label',{className:'field'},el('span','field-label',title),h(tag,{...props,'aria-label':title},children));
 const option=(value,text)=>h('option',{key:value,value},text);
 const brand=()=>el('div','portal-brand',h('img',{src:'./assets/civil-mark-dark.svg',width:36,height:32,alt:''}),h('strong',{lang:'en',dir:'ltr'},'CIVIL'));
 const loginShell=body=>el('main','portal-login civil-cloud-login',el('section','portal-login-art',h('img',{src:'./assets/qeshm-villa-1200.webp',alt:'معماری قشم'}),el('div','portal-art-copy',el('span','login-photo-caption','قشم · معماری و ساخت'))),el('section','portal-login-form',brand(),h('h1',null,'ورود به سیویل'),body));
 function Workspace({runtime,state,leave}){
  const [view,setView]=React.useState('cases'),[detail,setDetail]=React.useState(null),[experts,setExperts]=React.useState([]),[form,setForm]=React.useState(draft),[action,setAction]=React.useState(''),[note,setNote]=React.useState(''),[amount,setAmount]=React.useState(''),[expert,setExpert]=React.useState(''),[rating,setRating]=React.useState('5'),[message,setMessage]=React.useState(''),[busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState('');
  const [inbox,setInbox]=React.useState({threads:[],experts:[]}),[threadKey,setThreadKey]=React.useState(''),[directText,setDirectText]=React.useState(''),[newExpert,setNewExpert]=React.useState(''),[signal,setSignal]=React.useState(0),[synced,setSynced]=React.useState(0),[liveStatus,setLiveStatus]=React.useState('connecting');
  const live=React.useRef(true),lock=React.useRef(false);
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const run=async fn=>{
   if(lock.current)return;lock.current=true;setBusy(true);setNotice('');
   try{await fn();}catch(e){if(live.current)setNotice(issue(e));}
   finally{lock.current=false;if(live.current)setBusy(false);}
  };
  const profile=state.profile,items=state.cases;
  React.useEffect(()=>observeCivilChanges(client,{onChange:()=>{if(live.current)setSignal(n=>n+1);},onStatus:s=>{if(live.current)setLiveStatus(s);}}),[profile.id,profile.role]);
  // Coalesce events while a write or read is pending. Refresh from RLS, not
  // event payloads. Do not discard a customer's unfinished request or draft.
  React.useEffect(()=>{
   if(busy||signal===synced||view==='create'||view==='directory')return;
   const timer=setTimeout(async()=>{
    if(!live.current||lock.current)return;
    lock.current=true;setBusy(true);
    const revision=signal;
    try{
     const next=await runtime.refresh({quiet:true});
     if(!live.current||next.status!=='ready')return;
     if(view==='inbox'){const data=await runtime.inbox();if(live.current)setInbox(data);}
     if(view==='detail'&&detail){
      const current=next.cases.find(c=>c.id===detail.case.id);
      if(!current){if(live.current){setDetail(null);setView('cases');}}
      else{
       const updated=await runtime.detail(current.id,{includeMessages:true});
       const directory=updated.actions.includes('assign')?await runtime.directory():[];
       if(live.current){setDetail(updated);setExperts(directory);if(updated.case.revision!==detail.case.revision)setAction('');}
      }
     }
     if(live.current)setSynced(revision);
    }catch(e){if(live.current){setSynced(revision);setLiveStatus('offline');setNotice(issue(e));}}
    finally{lock.current=false;if(live.current)setBusy(false);}
   },350);
   return()=>clearTimeout(timer);
  },[signal,synced,busy,view,detail,runtime]);
  const openInbox=()=>run(async()=>{
   const data=await runtime.inbox();
   if(live.current){setInbox(data);setThreadKey('');setDirectText('');setNewExpert('');setView('inbox');}
  });
  const selectedThread=inbox.threads.find(t=>t.key===threadKey)||(profile.role==='client'&&newExpert&&threadKey===profile.id+':'+newExpert?{key:threadKey,clientId:profile.id,expertId:newExpert,messages:[]}:null);
  const nameFor=t=>{
   const expert=inbox.experts.find(e=>e.id===t.expertId)?.displayName||'متخصص '+t.expertId.slice(0,8);
   // Current profile RLS does not expose other clients' names.
   const customer='مشتری '+t.clientId.slice(0,8);
   return profile.role==='client'?expert:profile.role==='expert'?customer:customer+' / '+expert;
  };
  const sendDirect=e=>{
   e.preventDefault();if(!selectedThread||!directText.trim())return;
   const target=selectedThread;
   run(async()=>{
    const result=await runtime.postDirectMessage(target.clientId,target.expertId,directText);
    if(!live.current||result.state.status!=='ready')return;
    setDirectText('');
    const data=await runtime.inbox();
    if(live.current){setInbox(data);setNotice('پیام خصوصی در سرور ثبت شد.');}
   });
  };
  const inboxView=()=>el('section','civil-cloud-section',h('h1',null,'پیام‌های خصوصی'),
   profile.role==='admin'&&el('p','muted','مشاهده گفتگوها؛ مدیر امکان ارسال پیام خصوصی ندارد.'),
   profile.role==='client'&&el('div','panel civil-cloud-form',field('شروع گفت‌وگو',{value:newExpert,onChange:e=>{const id=e.target.value;setNewExpert(id);setThreadKey(id?profile.id+':'+id:'');setDirectText('');},disabled:busy},'select',[option('','انتخاب متخصص'),...inbox.experts.map(e=>option(e.id,e.displayName))])),
   el('div','civil-cloud-case-grid',...inbox.threads.map(t=>h('button',{key:t.key,type:'button',className:'panel civil-cloud-case',disabled:busy,'aria-pressed':threadKey===t.key,onClick:()=>{setThreadKey(t.key);setDirectText('');}},el('strong','',nameFor(t)),el('small','muted',t.messages.at(-1).body)))),
   !inbox.threads.length&&!selectedThread&&el('p','panel muted','هنوز گفت‌وگویی ثبت نشده است.'),
   selectedThread&&el('section','panel civil-cloud-conversation',h('h2',null,nameFor(selectedThread)),el('div','chat-area',...selectedThread.messages.map(m=>h('article',{key:m.id,className:'bubble '+(m.senderId===profile.id?'mine':'')},el('small','muted',m.senderId===profile.id?'شما':'طرف گفت‌وگو'),el('p','',m.body),el('small','muted',new Date(m.at).toLocaleString('fa-IR'))))),canSendDirect(profile,selectedThread)&&h('form',{className:'civil-cloud-form',onSubmit:sendDirect},field('پیام خصوصی',{value:directText,onChange:e=>setDirectText(e.target.value),required:true,maxLength:1000,rows:3,disabled:busy},'textarea'),h('button',{type:'submit',className:'primary',disabled:busy||!directText.trim()},'ارسال پیام خصوصی'))));
  const set=(key,v)=>setForm(f=>({...f,[key]:v,...(key==='category'?{expert:''}:{})}));
  const open=()=>run(async()=>{const list=await runtime.directory();if(live.current){setExperts(list);setView('directory');}});
  const create=()=>run(async()=>{const list=await runtime.directory();if(live.current){setExperts(list);setForm(draft());setView('create');}});
  const show=caseId=>run(async()=>{const result=await runtime.detail(caseId,{includeMessages:true});const list=result.actions.includes('assign')?await runtime.directory():[];if(live.current){setDetail(result);setExperts(list);setAction('');setExpert('');setNote('');setAmount('');setRating('5');setMessage('');setView('detail');}});
  const mutate=fn=>run(async()=>{const result=await fn();if(live.current&&result.state.status==='ready'){setView('cases');setDetail(null);setForm(draft());setNotice('عملیات در سرور ثبت شد.');}});
  const refreshConversation=()=>run(async()=>{
   if(!detail)return;
   const next=await runtime.detail(detail.case.id,{includeMessages:true});
   if(live.current){setDetail(next);setAction('');setNotice('گفت‌وگو به‌روز شد.');}
  });
  const sendMessage=e=>{
   e.preventDefault();
   const caseId=detail?.case.id,text=message;
   if(!caseId||!text.trim())return;
   run(async()=>{
    const result=await runtime.postCaseMessage(caseId,text);
    if(!live.current||result.state.status!=='ready')return;
    setMessage('');
    // The receipt is acknowledged before the follow-up read; never resend.
    setNotice('پیام در سرور ثبت شد.');
    const next=await runtime.detail(caseId,{includeMessages:true});
    if(live.current){setDetail(next);setAction('');setNotice('پیام در سرور ثبت شد.');}
   });
  };
  const buttons=()=>el('div','civil-cloud-nav',btn('پروژه‌ها',()=>{setView('cases');setDetail(null);setNotice('');},'secondary','orders',{disabled:busy}),btn('متخصصان',open,'secondary','users',{disabled:busy}),btn('پیام‌ها',openInbox,'secondary','chat',{disabled:busy}),profile.role==='client'&&btn('ثبت درخواست',create,'primary','plus',{disabled:busy}),btn('به‌روزرسانی',()=>{if(view==='inbox')run(async()=>{await runtime.refresh({quiet:true});const data=await runtime.inbox();if(live.current)setInbox(data);});else if(view==='detail')run(async()=>{const s=await runtime.refresh({quiet:true});if(s.status==='ready'&&s.cases.some(c=>c.id===detail?.case.id)){const d=await runtime.detail(detail.case.id,{includeMessages:true});if(live.current){setDetail(d);setAction('');}}else if(live.current)setView('cases');});else run(()=>runtime.refresh({quiet:true}));},'secondary',null,{disabled:busy}));
  const choose=(value,onChange,category,required=false)=>field('متخصص',{value,onChange:e=>onChange(e.target.value),required,disabled:busy},'select',[option('',required?'انتخاب متخصص':'بدون انتخاب متخصص'),...experts.filter(e=>e.skills.includes(category)).map(e=>option(e.id,e.displayName))]);
  const input=(title,key,props={},tag='input')=>field(title,{value:form[key],onChange:e=>set(key,e.target.value),disabled:busy,...props},tag);
  const list=()=>el('section','civil-cloud-section',el('div','section-heading',h('h1',null,profile.role==='admin'?'مدیریت پروژه‌ها':'پروژه‌ها و درخواست‌های من'),el('span','muted',fa(items.length)+' پرونده')),el('div','civil-cloud-case-grid',...items.map(o=>h('button',{key:o.id,type:'button',className:'panel civil-cloud-case',disabled:busy,onClick:()=>show(o.id)},el('span','status stage-'+o.stage,states[o.status]),el('h2','',o.title),el('small','muted',label(o.category)),el('p','',o.address),o.quote!=null?el('strong','price',money(o.quote)):null))),!items.length&&el('p','panel muted','هنوز پرونده‌ای ثبت نشده است.'));
  const directory=()=>el('section','civil-cloud-section',h('h1',null,'متخصصان ساختمان'),el('div','civil-cloud-case-grid',...experts.map(e=>h('article',{className:'panel',key:e.id},el('div','civil-cloud-person',el('span','civil-cloud-avatar',icon('user',28)),el('div','',h('h2',null,e.displayName),el('p','muted',e.skills.map(label).join(' · '))))))),!experts.length&&el('p','panel muted','هنوز متخصص تأییدشده‌ای وجود ندارد.'));
  const createForm=()=>el('section','civil-cloud-section',h('h1',null,'ثبت پروژه یا درخواست'),h('form',{className:'panel civil-cloud-form',onSubmit:e=>{e.preventDefault();mutate(()=>runtime.create(form));}},field('نوع درخواست',{value:form.kind,onChange:e=>set('kind',e.target.value),disabled:busy},'select',[option('project','پروژه'),option('service','خدمت')]),input('عنوان','title',{required:true,maxLength:90}),field('دسته‌بندی',{value:form.category,onChange:e=>set('category',e.target.value),disabled:busy},'select',categories.filter(c=>requestCategory(c[0],categories)).map(c=>option(c[0],c[1]))),input('شرح درخواست','description',{required:true,minLength:8,maxLength:1000,rows:4},'textarea'),input('محل اجرا','address',{required:true,maxLength:150}),input('تاریخ پیشنهادی','date',{type:'date'}),input('بودجه پیشنهادی (تومان)','budget',{type:'number',min:0,max:1e12,step:1}),choose(form.expert,v=>set('expert',v),form.category),h('button',{className:'primary big',type:'submit',disabled:busy},'ثبت در سرور')));
  const current=detail&&items.find(o=>o.id===detail.case.id&&o.revision===detail.case.revision);
  const tracking=()=>{
   if(!current)return el('section','panel',h('p',null,'اطلاعات پرونده تغییر کرده است.'),btn('بازگشت به پروژه‌ها',()=>setView('cases')));
   const o=detail.case,acts=detail.actions.filter(a=>a!=='message');
   const select=field('اقدام',{value:action,onChange:e=>{setAction(e.target.value);setNote('');setExpert('');setAmount('');},required:true,disabled:busy},'select',[option('','انتخاب اقدام'),...acts.map(a=>option(a,labels[a]))]);
   return el('section','civil-cloud-section',el('div','section-heading',h('h1',null,o.title),el('span','status stage-'+o.stage,states[o.status])),el('div','panel',el('div','stepper',...stages.map((s,i)=>h('div',{className:'step '+(i<=o.stage?'on':''),key:s},el('span','step-num',icon(i<o.stage?'check':['orders','user','wrench','check'][i],23)),el('small','',s)))),h('progress',{value:o.stage,max:3,'aria-label':'پیشرفت پروژه'})),el('div','panel details',el('p','',o.description),el('p','',o.address),el('p','muted',o.date||'تاریخ تعیین نشده'),o.budget!=null&&el('p','', 'بودجه: '+money(o.budget)),o.quote!=null&&el('p','', 'قیمت پیشنهادی: '+money(o.quote)),o.review&&el('p','','امتیاز: '+fa(o.review.rating)+' / ۵ · '+o.review.text)),acts.length>0&&h('form',{className:'panel civil-cloud-form',onSubmit:e=>{e.preventDefault();if(!acts.includes(action))return;mutate(()=>runtime.act(o.id,action,{text:note,amount,expert,rating}));}},h('h2',null,'اقدام بعدی'),select,action==='assign'&&choose(expert,setExpert,o.category,true),action==='quote'&&field('قیمت پیشنهادی (تومان)',{type:'number',min:1,max:1e12,step:1,required:true,value:amount,onChange:e=>setAmount(e.target.value),disabled:busy}),action==='review'&&field('امتیاز',{value:rating,onChange:e=>setRating(e.target.value),disabled:busy},'select',[1,2,3,4,5].map(n=>option(String(n),fa(n)))),['report','submit','rework','review','message'].includes(action)&&field('شرح یا یادداشت',{value:note,onChange:e=>setNote(e.target.value),rows:4,maxLength:1000,required:['report','submit','rework','message'].includes(action),disabled:busy},'textarea'),h('button',{type:'submit',className:'primary big',disabled:busy||!action},'ثبت اقدام')),el('section','panel civil-cloud-conversation',el('div','section-heading',h('h2',null,'گفت‌وگوی پروژه'),btn('به‌روزرسانی گفتگو',refreshConversation,'secondary',null,{disabled:busy})),el('div','chat-area',...(detail.messages||[]).map(m=>h('article',{key:m.id,className:'bubble '+(m.senderId===profile.id?'mine':'')},el('small','muted',m.senderId===profile.id?'شما':'عضو پرونده'),el('p','',m.body),el('small','muted',new Date(m.at).toLocaleString('fa-IR'))))),!detail.messages?.length&&el('p','muted','هنوز پیامی ثبت نشده است.'),!['done','cancelled'].includes(o.status)?h('form',{className:'civil-cloud-form',onSubmit:sendMessage},field('پیام پروژه',{value:message,onChange:e=>setMessage(e.target.value),maxLength:1000,rows:3,required:true,disabled:busy},'textarea'),h('button',{type:'submit',className:'primary',disabled:busy||!message.trim()},'ارسال پیام')):el('p','muted','گفت‌وگوی پرونده بسته شده است.')),el('section','panel',h('h2',null,'تاریخچه پرونده'),...o.events.map(e=>h('article',{key:e.revision,className:'portal-event'},el('strong','',roles[e.role]+' · '+(labels[e.action]||e.action)),e.note&&el('p','',e.note),el('small','muted',new Date(e.at).toLocaleString('fa-IR'))))));
  };
  return el('div','civil-cloud',el('header','civil-cloud-header',brand(),el('span','muted','قشم · '+roles[profile.role]),btn('خروج',leave,'secondary',null,{disabled:busy})),h('main',{className:'civil-cloud-main',id:'civil-main'},el('div','civil-cloud-welcome',h('strong',null,profile.displayName||roles[profile.role]),el('small','muted','فضای عملیاتی مستقل · پیش‌نمایش کنترل‌شده'),h('small',{'data-civil-live':liveStatus,className:'muted'},liveStatus==='live'?'همگام‌سازی لحظه‌ای فعال':liveStatus==='connecting'?'در حال اتصال لحظه‌ای':'اتصال لحظه‌ای برقرار نیست؛ به‌روزرسانی دستی')),buttons(),notice&&h('p',{role:'status',className:'panel'},notice),busy&&h('p',{role:'status',className:'muted'},'در حال دریافت اطلاعات…'),view==='create'?createForm():view==='directory'?directory():view==='detail'?tracking():view==='inbox'?inboxView():list()),el('footer','site-footer',el('span','','CIVIL'),el('small','','فضای عملیاتی · بدون داده نمونه')));
 }
 return function CloudPortal(){
  const [state,setState]=React.useState({status:'loading'}),[busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState('');
  const runtime=React.useRef(null),lock=React.useRef(false),mounted=React.useRef(false);
  React.useEffect(()=>{mounted.current=true;const r=createCivilCloudRuntime({client,markers:createAuthMarkers(),onChange:s=>{if(mounted.current)setState(s);}});runtime.current=r;r.start().catch(()=>{if(mounted.current)setState({status:'no-access'});});return()=>{mounted.current=false;r.dispose();runtime.current=null;};},[]);
  const run=async fn=>{if(lock.current||!runtime.current)return;lock.current=true;setBusy(true);setNotice('');try{await fn(runtime.current);}catch(e){if(mounted.current)setNotice(issue(e));}finally{lock.current=false;if(mounted.current)setBusy(false);}};
  const leave=()=>run(r=>r.signOut());
  const login=e=>{e.preventDefault();const f=e.currentTarget,fields=new FormData(f),email=String(fields.get('email')||'').trim(),password=String(fields.get('password')||'');f.reset();run(async r=>{const response=await client.auth.signInWithPassword({email,password});if(response.error)throw Error('sign-in');await r.start();});};
  if(state.status==='ready')return h(Workspace,{key:state.profile.id+':'+state.profile.role,runtime:runtime.current,state,leave});
  if(state.status==='signed-out')return loginShell(h(React.Fragment,null,h('p',{className:'muted'},'ورود با حساب فعال سیویل'),notice&&h('p',{role:'alert'},notice),h('form',{className:'civil-cloud-form',onSubmit:login},field('ایمیل',{name:'email',type:'email',autoComplete:'username',dir:'ltr',required:true,disabled:busy}),field('رمز عبور',{name:'password',type:'password',autoComplete:'current-password',dir:'ltr',required:true,disabled:busy}),h('button',{type:'submit',className:'primary big',disabled:busy},'ورود عملیاتی')),el('p','portal-disclaimer','فعال‌سازی حساب و بازیابی رمز در این پیش‌نمایش ارائه نشده است.')));
  return loginShell(h(React.Fragment,null,h('p',{role:'status'},state.status==='loading'?'در حال بررسی حساب…':state.status==='reconcile'?errors[state.issue]||'وضعیت پرونده نیازمند بررسی مجدد است.':'حساب فعال نیست یا دسترسی لازم را ندارد.'),notice&&h('p',{role:'alert'},notice),state.status!=='loading'&&btn('بررسی دوباره',()=>run(r=>r.start()),'primary big',null,{disabled:busy}),btn('خروج',leave,'secondary big',null,{disabled:busy})));
 };
}

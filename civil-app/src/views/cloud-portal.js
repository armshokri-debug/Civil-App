import {createCivilCloudRuntime} from '../lib/cloud/runtime.js';
import {observeCivilChanges} from '../lib/cloud/realtime.js';
import {canSendDirect} from '../lib/cloud/direct-messages.js';
import {validateImage} from '../lib/cloud/case-media.js';
import {requestInviteDelivery} from '../lib/cloud/invite-client.js';
import {createAuthMarkers} from '../lib/auth/markers.js';
import {createAccountService,validPassword} from '../lib/auth/account.js';
import {states,stages,requestCategory} from '../lib/cases.js';
import {categories,label,money,fa} from '../data/catalog.js';
import {createUi} from '../ui/primitives.js';
import {projectQueue,availableCaseActions} from '../lib/project-queue.js';
import {caseQueueControls} from '../ui/case-queue.js';

const roles={client:'مشتری',expert:'متخصص',admin:'مدیر سیویل'};
const labels={create:'ثبت درخواست',assign:'تخصیص متخصص',accept:'پذیرش کار',decline:'رد پیشنهاد کار',quote:'ارسال پیشنهاد قیمت',approve:'تأیید قیمت',revise:'درخواست اصلاح قیمت',start:'شروع اجرا',report:'ثبت گزارش پیشرفت',submit:'ارسال گزارش پایان کار',confirm:'تأیید تحویل',rework:'درخواست اصلاح اجرا',review:'ثبت امتیاز',cancel:'لغو درخواست',message:'ثبت یادداشت پرونده'};
const errors={mail_not_configured:'سرویس ارسال ایمیل هنوز تنظیم نشده است.',invitation_unavailable:'این دعوت‌نامه قابل ارسال نیست یا قبلاً برای آن اقدام شده است.',rate_limited:'سقف مجاز ارسال دعوت‌نامه رسیده است.',provider_rejected:'سرویس ایمیل درخواست را نپذیرفت.',delivery_unknown:'نتیجه ارسال نامشخص است؛ وضعیت را بررسی کنید و دوباره ارسال نکنید.',auth_unavailable:'بررسی نشست در سرور ممکن نیست.',invalid_image:'فقط تصاویر معتبر JPEG، PNG یا WebP تا ۵ مگابایت پذیرفته می‌شوند.',workspace_limit:'تعداد اطلاعات از سقف این نسخه بیشتر است.',auth_failed:'درخواست تأیید نشد؛ اطلاعات یا اعتبار پیوند را بررسی کنید.',auth_unverified:'ابتدا مالکیت ایمیل خود را تأیید کنید.',auth_unknown:'نتیجه تغییر حساب نامشخص است؛ دوباره وارد شوید و وضعیت را بررسی کنید.',password_invalid:'رمز عبور و تکرار آن باید یکسان و حداقل ۱۲ نویسه باشد.',auth_link_invalid:'پیوند معتبر نیست یا منقضی شده است.',stale_revision:'اطلاعات پرونده تغییر کرده است. ابتدا وضعیت را به‌روز کنید.',write_unknown:'نتیجه ثبت نامشخص است؛ قبل از تلاش دوباره وضعیت را بررسی کنید.',access_denied:'دسترسی مجاز نیست.',session_changed:'نشست تغییر کرده است. دوباره وارد شوید.',mutation_busy:'عملیات دیگری در حال انجام است.',invalid_request:'اطلاعات واردشده معتبر نیست.',read_failed:'دریافت اطلاعات ناموفق بود.'};
const issue=e=>errors[e?.code]||'عملیات انجام نشد. وضعیت حساب و اتصال را بررسی کنید.';
const draft=()=>({kind:'project',category:'contract',title:'',description:'',address:'',date:'',budget:'',expert:''});
export function createCloudPortal(React,client,initialLink=null,{inviteSendEnabled=false}={}){
 const account=createAccountService(client);
 const ui=createUi(React);
 const {h,el,btn,icon}=ui;
 // Explicit control name: a wrapped select's option text must not become
 // part of its accessible name. Keep the existing visual label/layout.
 const field=(title,props,tag='input',children)=>h('label',{className:'field'},el('span','field-label',title),h(tag,{...props,'aria-label':title},children));
 const option=(value,text)=>h('option',{key:value,value},text);
 const brand=()=>el('div','portal-brand',h('img',{src:'./assets/civil-mark-dark.svg',width:36,height:32,alt:''}),h('strong',{lang:'en',dir:'ltr'},'CIVIL'));
 const loginShell=body=>el('main','portal-login civil-cloud-login',el('section','portal-login-art',h('img',{src:'./assets/qeshm-villa-1200.webp',alt:'معماری قشم'}),el('div','portal-art-copy',el('span','login-photo-caption','قشم · معماری و ساخت'))),el('section','portal-login-form',brand(),h('h1',null,'ورود به سیویل'),body));
 function CaseMedia({runtime,item,busy,run,notice}){
  const [files,setFiles]=React.useState(null),[selected,setSelected]=React.useState(null),[image,setImage]=React.useState(null),[inputKey,setInputKey]=React.useState(0);
  const live=React.useRef(true),objectUrl=React.useRef(null);
  const close=()=>{if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current=null;setImage(null);};
  React.useEffect(()=>{live.current=true;return()=>{live.current=false;if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);objectUrl.current=null;};},[]);
  const refresh=()=>run(async()=>{
   close();setFiles(null);
   const rows=await runtime.listCaseMedia(item.id);
   if(live.current)setFiles(rows);
  });
  const display=(file,index)=>run(async()=>{
   close();
   const blob=await runtime.readCaseMedia(item.id,file.name);
   if(!live.current)return;
   const url=URL.createObjectURL(blob);objectUrl.current=url;setImage({url,index});
  });
  const upload=e=>{
   e.preventDefault();const file=selected;if(!file)return;
   run(async()=>{
    // Validate before entering the mutation coordinator, so an invalid
    // local selection does not invalidate a verified workspace.
    await validateImage(file);
    if(!live.current)return;
    const result=await runtime.uploadCaseMedia(item.id,file);
    if(!live.current||result.state.status!=='ready')return;
    setSelected(null);setInputKey(n=>n+1);
    notice('تصویر پروژه در سرور ثبت شد.');
    const rows=await runtime.listCaseMedia(item.id);
    if(live.current)setFiles(rows);
   });
  };
  return el('section','panel civil-cloud-form civil-cloud-media',
   el('div','section-heading',h('h2',null,'تصاویر پروژه'),btn('دریافت تصاویر پروژه',refresh,'secondary',null,{disabled:busy})),
   h('p',{className:'muted'},'تصاویر خصوصی پرونده؛ فقط اعضای مجاز امکان مشاهده دارند.'),
   files&&el('div','civil-cloud-case-grid',...files.map((f,i)=>h('button',{key:f.name,className:'secondary',type:'button',disabled:busy,onClick:()=>display(f,i)},'مشاهده تصویر '+fa(i+1)))),
   files?.length===0&&el('p','muted','هنوز تصویری ثبت نشده است.'),
   image&&el('div','civil-cloud-image',h('img',{src:image.url,alt:'تصویر خصوصی پروژه',onError:()=>{close();notice('نمایش تصویر ممکن نیست.');}}),btn('بستن تصویر',close,'secondary')),
   !['done','cancelled'].includes(item.status)?h('form',{className:'civil-cloud-form',onSubmit:upload},field('انتخاب تصویر پروژه',{key:inputKey,type:'file',accept:'image/jpeg,image/png,image/webp',disabled:busy,onChange:e=>setSelected(e.target.files?.[0]||null)}),el('small','muted','JPEG، PNG یا WebP؛ حداکثر ۵ مگابایت'),h('button',{type:'submit',className:'primary',disabled:busy||!selected},'بارگذاری تصویر')):el('p','muted','پرونده بسته است؛ تصاویر موجود قابل مشاهده‌اند.'));
 }
 function Workspace({runtime,state,leave}){
  const [view,setView]=React.useState('cases'),[detail,setDetail]=React.useState(null),[experts,setExperts]=React.useState([]),[form,setForm]=React.useState(draft),[action,setAction]=React.useState(''),[note,setNote]=React.useState(''),[amount,setAmount]=React.useState(''),[expert,setExpert]=React.useState(''),[rating,setRating]=React.useState('5'),[message,setMessage]=React.useState(''),[busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState('');
  const [caseQuery,setCaseQuery]=React.useState(''),[caseFilter,setCaseFilter]=React.useState('all');
  const [inbox,setInbox]=React.useState({threads:[],experts:[]}),[threadKey,setThreadKey]=React.useState(''),[directText,setDirectText]=React.useState(''),[newExpert,setNewExpert]=React.useState(''),[signal,setSignal]=React.useState(0),[synced,setSynced]=React.useState(0),[liveStatus,setLiveStatus]=React.useState('connecting');
  const [adminData,setAdminData]=React.useState({users:[],invitations:[],skills:[],delivery:[]}),[adminQuery,setAdminQuery]=React.useState(''),[inviteDraft,setInviteDraft]=React.useState({email:'',role:'expert',name:''}),[confirmAdmin,setConfirmAdmin]=React.useState(null);
  const [skillEdit,setSkillEdit]=React.useState(null);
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
   if(busy||signal===synced||view==='create'||view==='directory'||view==='administration')return;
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
  const openAdministration=()=>run(async()=>{
   const data=await runtime.administration();
   if(live.current){setAdminData(data);setConfirmAdmin(null);setSkillEdit(null);setView('administration');}
  });
  const adminWrite=(fn,text,after)=>run(async()=>{
   const result=await fn();
   if(!live.current||result.state.status!=='ready')return;
   setConfirmAdmin(null);setNotice(text);if(after)after();
   const data=await runtime.administration();
   if(live.current){setAdminData(data);setNotice(text);}
  });
  const deliveryStatus=i=>adminData.delivery.find(d=>d.id===i.id)?.outcome||'pending';
  const deliveryLabels={not_sent:'ارسال نشده',pending:'در انتظار نتیجه / نیازمند بررسی',accepted:'پذیرش سرویس ایمیل؛ تحویل تأیید نشده',unknown:'نتیجه ارسال نامشخص',rejected:'ردشده توسط سرویس ایمیل'};
  const sendInvitation=target=>run(async()=>{
   setConfirmAdmin(null);
   try{await requestInviteDelivery(client,profile.id,target.id);if(live.current)setNotice('درخواست ارسال توسط سرویس ایمیل پذیرفته شد؛ تحویل تأیید نشده است.');}
   catch(e){if(live.current)setNotice(issue(e));}
   if(live.current){const data=await runtime.administration();if(live.current)setAdminData(data);}
  });
  const accountStatus=u=>!u.passwordReady?'در انتظار فعال‌سازی':u.enabled?'فعال':u.role==='expert'?'در انتظار تأیید / غیرفعال':'غیرفعال';
  const inviteStatus=i=>i.state==='pending'&&Date.parse(i.expiresAt)<=Date.now()?'منقضی':({pending:'در انتظار پذیرش',accepted:'پذیرفته‌شده',expired:'منقضی',cancelled:'لغوشده'})[i.state];
  const adminView=()=>{
   const q=adminQuery.trim().toLowerCase(),users=adminData.users.filter(u=>!q||[u.email,u.displayName,roles[u.role]].some(v=>v.toLowerCase().includes(q)));
   const draftField=(title,key,props={})=>field(title,{value:inviteDraft[key],onChange:e=>setInviteDraft(x=>({...x,[key]:e.target.value})),disabled:busy,...props});
   const confirm=(kind,target)=>{setSkillEdit(null);setConfirmAdmin({kind,target});};
   const editSkills=u=>{const expected=adminData.skills.find(s=>s.id===u.id)?.skills;if(!expected)return;setConfirmAdmin(null);setSkillEdit({id:u.id,name:u.displayName,expected:[...expected],skills:[...expected]});};
   const submitConfirmation=()=>{
    if(!confirmAdmin)return;
    const {kind,target}=confirmAdmin;
    if(kind==='send'){sendInvitation(target);return;}
    if(kind==='cancel')adminWrite(()=>runtime.cancelInvitation(target.id),'دعوت‌نامه لغو شد.');
    else adminWrite(()=>runtime.setAccountEnabled(target.id,kind==='enable'),kind==='enable'?'دسترسی حساب فعال شد.':'دسترسی حساب غیرفعال شد.');
   };
   return el('section','civil-cloud-section',
    el('div','section-heading',h('h1',null,'مدیریت کاربران و دعوت‌نامه‌ها'),btn('به‌روزرسانی مدیریت',openAdministration,'secondary',null,{disabled:busy})),
    el('div','panel civil-cloud-form',h('h2',null,'ثبت دعوت‌نامه'),
     h('p',{className:'muted'},inviteSendEnabled?'ثبت دعوت‌نامه به معنی ارسال ایمیل نیست. ارسال نیازمند تأیید جداگانه است.':'ثبت دعوت‌نامه به معنی ارسال ایمیل نیست. سرویس ارسال هنوز فعال نشده است.'),
     h('form',{className:'civil-cloud-form',onSubmit:e=>{e.preventDefault();const input={...inviteDraft};adminWrite(()=>runtime.createInvitation(input),'دعوت‌نامه ثبت شد؛ ایمیل ارسال نشده است.',()=>setInviteDraft({email:'',role:'expert',name:''}));}},
      draftField('ایمیل دعوت‌شونده','email',{type:'email',maxLength:254,required:true,dir:'ltr'}),
      draftField('نام دعوت‌شونده','name',{maxLength:120}),
      field('نقش دعوت‌شونده',{value:inviteDraft.role,onChange:e=>setInviteDraft(x=>({...x,role:e.target.value})),disabled:busy},'select',[option('expert','متخصص'),option('client','مشتری')]),
      h('button',{type:'submit',className:'primary',disabled:busy},'ثبت دعوت‌نامه'))),
    h('h2',null,'فهرست دعوت‌نامه‌ها'),
    el('div','civil-cloud-case-grid',...adminData.invitations.map(i=>h('article',{key:i.id,className:'panel','data-invite-id':i.id},h('strong',{dir:'ltr'},i.email),el('p','muted',roles[i.role]+' · '+inviteStatus(i)),el('small','muted','اعتبار تا '+new Date(i.expiresAt).toLocaleDateString('fa-IR')),h('p',{'data-delivery-state':deliveryStatus(i),className:'muted'},deliveryLabels[deliveryStatus(i)]),inviteSendEnabled&&i.state==='pending'&&Date.parse(i.expiresAt)>Date.now()&&deliveryStatus(i)==='not_sent'&&btn('ارسال ایمیل دعوت',()=>confirm('send',i),'primary',null,{disabled:busy}),i.state==='pending'&&Date.parse(i.expiresAt)>Date.now()&&btn('لغو دعوت‌نامه',()=>confirm('cancel',i),'secondary',null,{disabled:busy})))),
    !adminData.invitations.length&&el('p','muted','دعوت‌نامه‌ای ثبت نشده است.'),
    el('div','panel civil-cloud-form',h('h2',null,'حساب‌های کاربری'),field('جستجوی کاربران',{value:adminQuery,onChange:e=>setAdminQuery(e.target.value),disabled:busy}),el('small','muted',fa(users.length)+' حساب')),
    el('div','civil-cloud-case-grid',...users.map(u=>h('article',{key:u.id,className:'panel','data-user-id':u.id},el('strong','',u.displayName),h('p',{dir:'ltr'},u.email),el('small','muted',roles[u.role]+' · '+accountStatus(u)),u.role==='expert'&&u.passwordReady&&el('div','civil-cloud-form',el('p','muted',(adminData.skills.find(s=>s.id===u.id)?.skills||[]).map(label).join(' · ')||'بدون مهارت ثبت‌شده'),btn('ویرایش مهارت‌ها',()=>editSkills(u),'secondary',null,{disabled:busy||!adminData.skills.some(s=>s.id===u.id)})),u.id!==profile.id&&u.role!=='admin'&&u.passwordReady&&btn(u.enabled?'غیرفعال‌سازی حساب':'تأیید و فعال‌سازی',()=>confirm(u.enabled?'disable':'enable',u),'secondary',null,{disabled:busy})))),
    skillEdit&&el('section','panel civil-cloud-form',h('h2',null,'مهارت‌های متخصص'),h('p',null,skillEdit.name),h('p',{className:'muted'},'مهارت‌ها صلاحیت تخصیص پروژه‌های بعدی را تعیین می‌کنند. پرونده‌های موجود تغییر نمی‌کنند.'),...categories.filter(c=>requestCategory(c[0],categories)).map(c=>h('label',{key:c[0],className:'field'},h('input',{type:'checkbox','data-skill-key':c[0],checked:skillEdit.skills.includes(c[0]),disabled:busy,onChange:e=>{const checked=e.target.checked;setSkillEdit(prev=>({...prev,skills:checked?[...prev.skills,c[0]]:prev.skills.filter(s=>s!==c[0])}));}}),c[1])),btn('ثبت مهارت‌ها',()=>{const edit=skillEdit;adminWrite(()=>runtime.setExpertSkills(edit.id,edit.expected,edit.skills),'مهارت‌های متخصص ثبت شد.',()=>setSkillEdit(null));},'primary',null,{disabled:busy}),btn('انصراف از ویرایش مهارت',()=>setSkillEdit(null),'secondary',null,{disabled:busy})),
    confirmAdmin&&el('section','panel civil-cloud-form',h('h2',null,'تأیید تغییر'),h('p',{dir:'ltr'},confirmAdmin.target.email),h('p',null,confirmAdmin.kind==='send'?'ایمیل دعوت به نشانی نمایش‌داده‌شده ارسال شود؟':confirmAdmin.kind==='cancel'?'دعوت‌نامه لغو شود؟':confirmAdmin.kind==='enable'?'دسترسی این حساب فعال شود؟':'دسترسی این حساب غیرفعال شود؟'),btn('تأیید تغییر',submitConfirmation,'primary',null,{disabled:busy}),btn('انصراف',()=>setConfirmAdmin(null),'secondary',null,{disabled:busy})));
  };
  const set=(key,v)=>setForm(f=>({...f,[key]:v,...(key==='category'?{expert:''}:{})}));
  const open=()=>run(async()=>{const list=await runtime.directory();if(live.current){setExperts(list);setView('directory');}});
  const create=()=>run(async()=>{const list=await runtime.directory();if(live.current){setExperts(list);setForm(draft());setView('create');}});
  const show=caseId=>run(async()=>{const result=await runtime.detail(caseId,{includeMessages:true});const list=result.actions.includes('assign')?await runtime.directory():[];if(live.current){setDetail(result);setExperts(list);setAction('');setExpert('');setNote('');setAmount('');setRating('5');setMessage('');setView('detail');}});
  const mutate=fn=>run(async()=>{const result=await fn();if(live.current&&result.state.status==='ready'){setView('cases');setDetail(null);setForm(draft());setCaseQuery('');setCaseFilter('all');setNotice('عملیات در سرور ثبت شد.');}});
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
  const buttons=()=>el('div','civil-cloud-nav',btn('پروژه‌ها',()=>{setView('cases');setDetail(null);setNotice('');},'secondary','orders',{disabled:busy}),btn('متخصصان',open,'secondary','users',{disabled:busy}),btn('پیام‌ها',openInbox,'secondary','chat',{disabled:busy}),profile.role==='admin'&&btn('مدیریت کاربران',openAdministration,'secondary','users',{disabled:busy}),profile.role==='client'&&btn('ثبت درخواست',create,'primary','plus',{disabled:busy}),btn('به‌روزرسانی',()=>{if(view==='administration')openAdministration();else if(view==='inbox')run(async()=>{await runtime.refresh({quiet:true});const data=await runtime.inbox();if(live.current)setInbox(data);});else if(view==='detail')run(async()=>{const s=await runtime.refresh({quiet:true});if(s.status==='ready'&&s.cases.some(c=>c.id===detail?.case.id)){const d=await runtime.detail(detail.case.id,{includeMessages:true});if(live.current){setDetail(d);setAction('');}}else if(live.current)setView('cases');});else run(()=>runtime.refresh({quiet:true}));},'secondary',null,{disabled:busy}));
  const choose=(value,onChange,category,required=false)=>field('متخصص',{value,onChange:e=>onChange(e.target.value),required,disabled:busy},'select',[option('',required?'انتخاب متخصص':'بدون انتخاب متخصص'),...experts.filter(e=>e.skills.includes(category)).map(e=>option(e.id,e.displayName))]);
  const input=(title,key,props={},tag='input')=>field(title,{value:form[key],onChange:e=>set(key,e.target.value),disabled:busy,...props},tag);
  const list=()=>{
   const queue=projectQueue(items,{actor:profile,filter:caseFilter,query:caseQuery});
   return el('section','civil-cloud-section',el('div','section-heading',h('h1',null,profile.role==='admin'?'مدیریت پروژه‌ها':'پروژه‌ها و درخواست‌های من')),
    caseQueueControls(React,ui,{queue,actor:profile,filter:caseFilter,query:caseQuery,onQuery:setCaseQuery,onFilter:setCaseFilter,cloud:true}),
    el('div','civil-cloud-case-grid',...queue.visible.map(o=>h('button',{key:o.id,type:'button',className:'panel civil-cloud-case',disabled:busy,onClick:()=>show(o.id)},el('span','status stage-'+o.stage,states[o.status]),el('h2','',o.title),el('small','muted',label(o.category)),el('p','',o.address),availableCaseActions(profile,o).length>0&&el('small','case-queue-action','اقدام در دسترس'),o.quote!=null?el('strong','price',money(o.quote)):null))),
    !queue.visible.length&&el('p','panel muted',items.length?'پرونده‌ای مطابق فیلترها نیست.':'هنوز پرونده‌ای ثبت نشده است.'));
  };
  const directory=()=>el('section','civil-cloud-section',h('h1',null,'متخصصان ساختمان'),el('div','civil-cloud-case-grid',...experts.map(e=>h('article',{className:'panel',key:e.id},el('div','civil-cloud-person',el('span','civil-cloud-avatar',icon('user',28)),el('div','',h('h2',null,e.displayName),el('p','muted',e.skills.map(label).join(' · '))))))),!experts.length&&el('p','panel muted','هنوز متخصص تأییدشده‌ای وجود ندارد.'));
  const createForm=()=>el('section','civil-cloud-section',h('h1',null,'ثبت پروژه یا درخواست'),h('form',{className:'panel civil-cloud-form',onSubmit:e=>{e.preventDefault();mutate(()=>runtime.create(form));}},field('نوع درخواست',{value:form.kind,onChange:e=>set('kind',e.target.value),disabled:busy},'select',[option('project','پروژه'),option('service','خدمت')]),input('عنوان','title',{required:true,maxLength:90}),field('دسته‌بندی',{value:form.category,onChange:e=>set('category',e.target.value),disabled:busy},'select',categories.filter(c=>requestCategory(c[0],categories)).map(c=>option(c[0],c[1]))),input('شرح درخواست','description',{required:true,minLength:8,maxLength:1000,rows:4},'textarea'),input('محل اجرا','address',{required:true,maxLength:150}),input('تاریخ پیشنهادی','date',{type:'date'}),input('بودجه پیشنهادی (تومان)','budget',{type:'number',min:0,max:1e12,step:1}),choose(form.expert,v=>set('expert',v),form.category),h('button',{className:'primary big',type:'submit',disabled:busy},'ثبت در سرور')));
  const current=detail&&items.find(o=>o.id===detail.case.id&&o.revision===detail.case.revision);
  const tracking=()=>{
   if(!current)return el('section','panel',h('p',null,'اطلاعات پرونده تغییر کرده است.'),btn('بازگشت به پروژه‌ها',()=>setView('cases')));
   const o=detail.case,acts=detail.actions.filter(a=>a!=='message');
   const select=field('اقدام',{value:action,onChange:e=>{setAction(e.target.value);setNote('');setExpert('');setAmount('');},required:true,disabled:busy},'select',[option('','انتخاب اقدام'),...acts.map(a=>option(a,labels[a]))]);
   return el('section','civil-cloud-section',el('div','section-heading',h('h1',null,o.title),el('span','status stage-'+o.stage,states[o.status])),el('div','panel',el('div','stepper',...stages.map((s,i)=>h('div',{className:'step '+(i<=o.stage?'on':''),key:s},el('span','step-num',icon(i<o.stage?'check':['orders','user','wrench','check'][i],23)),el('small','',s)))),h('progress',{value:o.stage,max:3,'aria-label':'پیشرفت پروژه'})),el('div','panel details',el('p','',o.description),el('p','',o.address),el('p','muted',o.date||'تاریخ تعیین نشده'),o.budget!=null&&el('p','', 'بودجه: '+money(o.budget)),o.quote!=null&&el('p','', 'قیمت پیشنهادی: '+money(o.quote)),o.review&&el('p','','امتیاز: '+fa(o.review.rating)+' / ۵ · '+o.review.text)),acts.length>0&&h('form',{className:'panel civil-cloud-form',onSubmit:e=>{e.preventDefault();if(!acts.includes(action))return;mutate(()=>runtime.act(o.id,action,{text:note,amount,expert,rating}));}},h('h2',null,'اقدام بعدی'),select,action==='assign'&&choose(expert,setExpert,o.category,true),action==='quote'&&field('قیمت پیشنهادی (تومان)',{type:'number',min:1,max:1e12,step:1,required:true,value:amount,onChange:e=>setAmount(e.target.value),disabled:busy}),action==='review'&&field('امتیاز',{value:rating,onChange:e=>setRating(e.target.value),disabled:busy},'select',[1,2,3,4,5].map(n=>option(String(n),fa(n)))),['report','submit','rework','review','message'].includes(action)&&field('شرح یا یادداشت',{value:note,onChange:e=>setNote(e.target.value),rows:4,maxLength:1000,required:['report','submit','rework','message'].includes(action),disabled:busy},'textarea'),h('button',{type:'submit',className:'primary big',disabled:busy||!action},'ثبت اقدام')),h(CaseMedia,{key:o.id,runtime,item:o,busy,run,notice:setNotice}),el('section','panel civil-cloud-conversation',el('div','section-heading',h('h2',null,'گفت‌وگوی پروژه'),btn('به‌روزرسانی گفتگو',refreshConversation,'secondary',null,{disabled:busy})),el('div','chat-area',...(detail.messages||[]).map(m=>h('article',{key:m.id,className:'bubble '+(m.senderId===profile.id?'mine':'')},el('small','muted',m.senderId===profile.id?'شما':'عضو پرونده'),el('p','',m.body),el('small','muted',new Date(m.at).toLocaleString('fa-IR'))))),!detail.messages?.length&&el('p','muted','هنوز پیامی ثبت نشده است.'),!['done','cancelled'].includes(o.status)?h('form',{className:'civil-cloud-form',onSubmit:sendMessage},field('پیام پروژه',{value:message,onChange:e=>setMessage(e.target.value),maxLength:1000,rows:3,required:true,disabled:busy},'textarea'),h('button',{type:'submit',className:'primary',disabled:busy||!message.trim()},'ارسال پیام')):el('p','muted','گفت‌وگوی پرونده بسته شده است.')),el('section','panel',h('h2',null,'تاریخچه پرونده'),...o.events.map(e=>h('article',{key:e.revision,className:'portal-event'},el('strong','',roles[e.role]+' · '+(labels[e.action]||e.action)),e.note&&el('p','',e.note),el('small','muted',new Date(e.at).toLocaleString('fa-IR'))))));
  };
  return el('div','civil-cloud',el('header','civil-cloud-header',brand(),el('span','muted','قشم · '+roles[profile.role]),btn('خروج',leave,'secondary',null,{disabled:busy})),h('main',{className:'civil-cloud-main',id:'civil-main'},el('div','civil-cloud-welcome',h('strong',null,profile.displayName||roles[profile.role]),el('small','muted','فضای عملیاتی مستقل · پیش‌نمایش کنترل‌شده'),h('small',{'data-civil-live':liveStatus,className:'muted'},liveStatus==='live'?'همگام‌سازی لحظه‌ای فعال':liveStatus==='connecting'?'در حال اتصال لحظه‌ای':'اتصال لحظه‌ای برقرار نیست؛ به‌روزرسانی دستی')),buttons(),notice&&h('p',{role:'status',className:'panel'},notice),busy&&h('p',{role:'status',className:'muted'},'در حال دریافت اطلاعات…'),view==='create'?createForm():view==='directory'?directory():view==='detail'?tracking():view==='inbox'?inboxView():view==='administration'?adminView():list()),el('footer','site-footer',el('span','','CIVIL'),el('small','','فضای عملیاتی · بدون داده نمونه')));
 }
 return function CloudPortal(){
  const [state,setState]=React.useState({status:'loading'}),[busy,setBusy]=React.useState(false),[notice,setNotice]=React.useState('');
  const [flow,setFlow]=React.useState(()=>initialLink?.kind==='invite'?{kind:'signup'}:initialLink?{kind:'link',link:initialLink}:null);
  const [invite,setInvite]=React.useState(initialLink?.kind==='invite'?initialLink.token:'');
  const runtime=React.useRef(null),lock=React.useRef(false),mounted=React.useRef(false);
  React.useEffect(()=>{mounted.current=true;const r=createCivilCloudRuntime({client,markers:createAuthMarkers(),onChange:s=>{if(mounted.current)setState(s);}});runtime.current=r;r.start().catch(()=>{if(mounted.current)setState({status:'no-access'});});return()=>{mounted.current=false;r.dispose();runtime.current=null;};},[]);
  const run=async fn=>{if(lock.current||!runtime.current)return;lock.current=true;setBusy(true);setNotice('');try{await fn(runtime.current);}catch(e){if(mounted.current)setNotice(issue(e));}finally{lock.current=false;if(mounted.current)setBusy(false);}};
  const finish=async(r,message)=>{
   // Block every workspace until logout is positively acknowledged. A failed
   // logout may be retried; the already acknowledged mutation is not repeated.
   setFlow({kind:'signout',message});
   await r.signOut();
   setInvite('');setFlow(null);setNotice(message);
  };
  const leave=()=>run(r=>finish(r,'از حساب خارج شدید.'));
  const values=e=>{e.preventDefault();const f=e.currentTarget,d=new FormData(f);const val=k=>String(d.get(k)||'');return {f,val};};
  const login=e=>{
   const {f,val}=values(e),email=val('email').trim(),password=val('password');f.reset();
   run(async r=>{
    const response=await client.auth.signInWithPassword({email,password});
    if(response.error)throw Error('sign-in');
    // Explicitly block the workspace until the verified server profile is read.
    setFlow({kind:'checking'});
    try{
     const profile=await account.inspect(response.data?.user?.id);
     if(!profile.passwordReady){
      r.beginFlow('invite');setFlow({kind:'activate',id:profile.id});return;
     }
     if(!profile.enabled){setFlow({kind:'blocked'});return;}
     const next=await r.start();
     setFlow(next.status==='ready'?null:{kind:'blocked'});
    }catch(e){setFlow({kind:'blocked'});throw e;}
   });
  };
  const confirmLink=()=>run(async r=>{
   const link=flow?.link;
   if(!link||link.kind==='invalid')throw Object.assign(Error('invalid link'),{code:'auth_link_invalid'});
   // Set blocker before verifyOtp, whose auth event may otherwise look like
   // normal sign-in. Never permit an OTP callback to mount a workspace.
   r.beginFlow(link.kind==='reset'?'recovery':'invite');
   const profile=await account.verify(link.kind,link.token);
   if(link.kind==='reset'){setFlow({kind:'reset',id:profile.id});return;}
   if(!profile.passwordReady){setFlow({kind:'activate',id:profile.id});return;}
   await finish(r,'ایمیل تأیید شد. دوباره وارد شوید.');
  });
  const activate=e=>{
   const {val}=values(e),name=val('displayName'),token=val('invitation');
   run(async r=>{
    const result=await account.activate(flow.id,name,token);
    await finish(r,result.role==='expert'?'حساب متخصص فعال‌سازی شد و منتظر تأیید مدیر است.':'حساب فعال شد. اکنون وارد شوید.');
   });
  };
  const reset=e=>{
   const {f,val}=values(e),password=val('newPassword'),confirm=val('confirmPassword');
   if(!validPassword(password,confirm)){setNotice(errors.password_invalid);return;}
   f.reset();run(async r=>{await account.reset(flow.id,password,confirm);await finish(r,'رمز عبور تغییر کرد. با رمز جدید وارد شوید.');});
  };
  const signup=e=>{
   const {f,val}=values(e),email=val('email'),password=val('newPassword'),confirm=val('confirmPassword'),name=val('displayName');
   if(!validPassword(password,confirm)){setNotice(errors.password_invalid);return;}
   f.reset();run(async r=>{
    const data=await account.signup(email,password,confirm,name,window.location.href);
    // Even if email confirmation is disabled in an environment, no automatic
    // CIVIL access is granted. Activation always rechecks verified email.
    if(data?.session){setFlow({kind:'signout',message:'ثبت‌نام انجام شد. پس از تأیید ایمیل وارد شوید.'});await r.signOut();}
    setFlow(null);setNotice('درخواست ثبت‌نام ثبت شد. پس از تأیید ایمیل وارد شوید.');
   });
  };
  const requestReset=e=>{
   const {f,val}=values(e),email=val('email');f.reset();
   run(async()=>{try{await account.requestReset(email,window.location.href);}catch(e){if(e?.code!=='auth_failed')throw e;}setFlow(null);setNotice('درخواست بررسی شد. در صورت وجود حساب و تنظیم صحیح ایمیل، پیوند بازیابی را دریافت خواهید کرد.');});
  };
  const message=()=>notice&&h('p',{role:'status'},notice);
  const passFields=()=>[field('رمز عبور جدید',{name:'newPassword',type:'password',autoComplete:'new-password',dir:'ltr',required:true,minLength:12,maxLength:128,disabled:busy}),field('تکرار رمز عبور',{name:'confirmPassword',type:'password',autoComplete:'new-password',dir:'ltr',required:true,minLength:12,maxLength:128,disabled:busy})];
  const emailField=()=>field('ایمیل',{name:'email',type:'email',autoComplete:'username',dir:'ltr',required:true,disabled:busy});
  const submit=label=>h('button',{type:'submit',className:'primary big',disabled:busy},label);
  const authForm=(onSubmit,...children)=>h('form',{className:'civil-cloud-form',onSubmit},...children);
  const goLogin=()=>{setFlow(null);setNotice('');};
  if(flow){
   let content;
   if(flow.kind==='signup')content=h(React.Fragment,null,h('h2',null,'ثبت‌نام سیویل'),h('p',{className:'muted'},invite?'دعوت متخصص یا مشتری پس از تأیید ایمیل و بررسی کد معتبر فعال می‌شود. کد دعوت را برای فعال‌سازی نگه دارید.':'حساب جدید پس از تأیید ایمیل و فعال‌سازی ساخته می‌شود.'),authForm(signup,field('نام و نام خانوادگی',{name:'displayName',maxLength:120,required:true,disabled:busy}),emailField(),...passFields(),submit('ثبت‌نام')),btn('بازگشت به ورود',goLogin,'secondary big',null,{disabled:busy}));
   else if(flow.kind==='request-reset')content=h(React.Fragment,null,h('h2',null,'بازیابی رمز عبور'),authForm(requestReset,emailField(),submit('درخواست پیوند بازیابی')),btn('بازگشت به ورود',goLogin,'secondary big',null,{disabled:busy}));
   else if(flow.kind==='link')content=h(React.Fragment,null,h('h2',null,flow.link.kind==='reset'?'تأیید پیوند بازیابی':flow.link.kind==='verify'?'تأیید ایمیل':'پیوند نامعتبر'),flow.link.kind!=='invalid'&&btn('تأیید پیوند',confirmLink,'primary big',null,{disabled:busy}),btn('لغو و خروج',leave,'secondary big',null,{disabled:busy}));
   else if(flow.kind==='activate')content=h(React.Fragment,null,h('h2',null,'فعال‌سازی حساب'),h('p',{className:'muted'},'اگر دعوت‌نامه دارید، کد دعوت را وارد کنید. نقش شما توسط سرور تعیین می‌شود.'),authForm(activate,field('نام و نام خانوادگی',{name:'displayName',maxLength:120,required:true,disabled:busy}),field('کد دعوت (اختیاری)',{name:'invitation',defaultValue:invite,dir:'ltr',maxLength:36,disabled:busy,autoComplete:'off'}),submit('فعال‌سازی')),btn('خروج',leave,'secondary big',null,{disabled:busy}));
   else if(flow.kind==='reset')content=h(React.Fragment,null,h('h2',null,'تعیین رمز عبور جدید'),authForm(reset,...passFields(),submit('ثبت رمز جدید')),btn('لغو و خروج',leave,'secondary big',null,{disabled:busy}));
   else if(flow.kind==='signout')content=h(React.Fragment,null,h('p',null,'برای پایان فرایند، خروج امن از حساب ضروری است.'),btn('تکمیل خروج',()=>run(r=>finish(r,flow.message)),'primary big',null,{disabled:busy}));
   else content=h(React.Fragment,null,h('p',{role:'status'},flow.kind==='checking'?'در حال بررسی حساب…':'حساب هنوز فعال نیست یا دسترسی آن تأیید نشده است.'),btn('خروج',leave,'secondary big',null,{disabled:busy||flow.kind==='checking'}));
   return loginShell(h(React.Fragment,null,content,message()));
  }
  if(state.status==='ready')return h(Workspace,{key:state.profile.id+':'+state.profile.role,runtime:runtime.current,state,leave});
  if(state.status==='signed-out')return loginShell(h(React.Fragment,null,h('p',{className:'muted'},'ورود با حساب سیویل'),message(),authForm(login,emailField(),field('رمز عبور',{name:'password',type:'password',autoComplete:'current-password',dir:'ltr',required:true,disabled:busy}),submit('ورود عملیاتی')),btn('ثبت‌نام',()=>{setFlow({kind:'signup'});setNotice('');},'secondary big',null,{disabled:busy}),btn('فراموشی رمز عبور',()=>{setFlow({kind:'request-reset'});setNotice('');},'text-btn portal-preview-link',null,{disabled:busy})));
  return loginShell(h(React.Fragment,null,h('p',{role:'status'},state.status==='loading'?'در حال بررسی حساب…':state.status==='reconcile'?errors[state.issue]||'وضعیت پرونده نیازمند بررسی مجدد است.':'حساب فعال نیست یا دسترسی لازم را ندارد.'),message(),state.status==='reconcile'&&btn('بررسی دوباره',()=>run(r=>r.start()),'primary big',null,{disabled:busy}),btn('خروج',leave,'secondary big',null,{disabled:busy})));
 };
}

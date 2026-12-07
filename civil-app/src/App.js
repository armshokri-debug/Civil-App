import {demoExperts} from './data/demo.js';
import {categories,experts,products,fa,money,label} from './data/catalog.js';
import {loadWorkspace,workspaceKey,demoMode,createOrder,validateRequest,advance,cartTotal,estimate,stages} from './lib/domain.js';
import {destinations,desktopRoutes,mobileRoutes,sectionFor,homeServices} from './presentation.js';

const paths={users:'M16 21v-2a5 5 0 0 0-5-5H8a5 5 0 0 0-5 5v2 M9.5 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M17 4a3.5 3.5 0 0 1 0 7 M19 15a4 4 0 0 1 3 4v2',sliders:'M4 7h16 M4 17h16 M8 4v6 M16 14v6',menu:'M4 6h16M4 12h16M4 18h16',chevron:'m6 9 6 6 6-6',home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',user:'M20 21v-2a7 7 0 0 0-7-7h-2a7 7 0 0 0-7 7v2 M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8',hardhat:'M3 17h18v3H3z M5 17v-5a7 7 0 0 1 14 0v5 M10 5v7 M14 5v7',wrench:'M14 6a5 5 0 0 0-6 6L3 17a3 3 0 0 0 4 4l5-5a5 5 0 0 0 6-6l-3 3-4-4z',paint:'M3 3h14v6H3z M17 6h4v6h-9v3 M10 15h4v7h-4z',brick:'M2 4h20v16H2z M2 9h20 M2 15h20 M9 4v5 M15 9v6 M8 15v5',door:'M3 3h18v18H3z M12 3v18 M9 12h1 M14 12h1',layers:'M2 8 12 2l10 6-10 6z M2 12l10 6 10-6 M2 16l10 6 10-6',cabinet:'M3 6h18v15H3z M12 6v15 M3 12h18 M8 9h1 M15 9h1 M9 15v2 M15 15v2',bolt:'m13 2-9 12h7l-1 8 10-12h-7z',drop:'M12 2c-3 5-8 9-8 13a8 8 0 0 0 16 0c0-4-5-8-8-13z',grid:'M3 3h8v8H3z M13 3h8v8h-8z M3 13h8v8H3z M13 13h8v8h-8z',wind:'M3 8h14a3 3 0 1 0-3-3 M2 12h19 M3 16h12a3 3 0 1 1-3 3',calc:'M5 2h14v20H5z M8 5h8v4H8z M8 12h1 M15 12h1 M8 16h1 M15 16h1 M8 19h1 M15 19h1',search:'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M15 15l6 6',pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6',heart:'M12 21 3 12a5 5 0 0 1 9-5 5 5 0 0 1 9 5z',chat:'M3 4h18v14H9l-5 4v-4H3z M7 10h1 M11 10h1 M15 10h1',orders:'M6 4H3v18h18V4h-3 M8 2h8v5H8z M7 12h10 M7 16h10',cart:'M2 3h3l3 13h11l3-10H6 M9 20h1 M17 20h1',spark:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',back:'M4 12h16 M14 6l6 6-6 6',left:'m15 5-7 7 7 7',check:'m5 12 4 4L19 6',camera:'M3 6h5l2-3h4l2 3h5v15H3z M12 9a4 4 0 1 0 0 8 4 4 0 0 0 0-8',calendar:'M3 5h18v16H3z M7 2v6 M17 2v6 M3 10h18',shield:'m12 2 9 4v6c0 5-5 8-9 10-4-2-9-5-9-10V6z M8 12l3 3 5-6',send:'m2 3 20 9-20 9 4-9z M6 12h16',phone:'M5 3h4l2 5-3 2a14 14 0 0 0 6 6l2-3 5 2v4c0 2-2 3-4 2C9 19 5 15 3 7 2 5 3 3 5 3z',filter:'M3 4h18l-7 8v7l-4 2v-9z',plus:'M12 4v16 M4 12h16',minus:'M4 12h16',close:'m5 5 14 14 M19 5 5 19'};
export function createApp(React){const h=React.createElement;
 const icon=(name,size=24)=>h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.75,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true},h('path',{d:paths[name]||paths.grid}));
 const el=(tag,cls,...children)=>h(tag,{className:cls},...children), img=(id,cls='',alt='')=>h('img',{className:cls,src:`./assets/${id}.webp`,alt,loading:cls==='hero-villa'||cls==='hero-coast'?'eager':'lazy',decoding:'async'});
 const btn=(text,fn,cls='secondary',ic,attrs={})=>h('button',{type:'button',className:cls,onClick:fn,...attrs},ic&&icon(ic,19),text);
 const heading=(text,action,fn,ic)=>el('div','section-heading',el('h2','',ic&&el('span','orange',icon(ic,21)),text),action&&btn(action,fn,'text-btn','left'));
 const newDraft=(category='',expert='',kind='service')=>({kind,projectName:'',category,address:'',date:'',budget:'',description:'',expert,photo:''});
 class App extends React.Component{
 constructor(p){super(p);const storage={getItem:key=>window.localStorage.getItem(key)};const demo=demoMode(storage);this.state={demo,orderFilter:'all',data:loadWorkspace(storage,demo),page:'home',direction:'forward',history:[],query:'',category:'all',sort:'rating',expert:'ali',step:0,draft:newDraft(),order:'',chat:'ali',msg:'',marketQuery:'',marketFilter:'all',area:'150',low:'',high:'',estimateResult:null,aiQuestion:'',aiReply:'',rating:5,review:'',toast:'',storageError:false};}
 componentWillUnmount(){clearTimeout(this.toastTimer)}
 afterNavigation=()=>{
   window.scrollTo(0,0);
   document.querySelector('#civil-main h1')?.focus({preventScroll:true});
 };
 go=(page,patch={})=>this.setState(s=>({
   page,direction:'forward',history:s.page===page?s.history:[...s.history,s.page],...patch,
 }),this.afterNavigation);
 back=()=>this.setState(s=>({
   page:s.history.at(-1)||'home',direction:'backward',history:s.history.slice(0,-1),
 }),this.afterNavigation);
 tab=page=>{
   const routes=desktopRoutes.includes(page)?desktopRoutes:mobileRoutes;
   const earlier=routes.indexOf(page)<routes.indexOf(sectionFor(this.state.page));
   this.setState({
     page,history:[],direction:earlier?'backward':'forward',
     ...(page==='experts'?{category:'all',query:''}:page==='categories'?{query:''}:{}),
   },this.afterNavigation);
 };
 openSheet=kind=>document.getElementById('civil-'+kind)?.showModal();
 closeSheet=kind=>document.getElementById('civil-'+kind)?.close();
 notify=(toast)=>{this.setState({toast});clearTimeout(this.toastTimer);this.toastTimer=setTimeout(()=>this.setState({toast:''}),3600)};
 commit=(fn)=>this.setState(s=>{const data=fn(s.data);try{localStorage.setItem(workspaceKey(s.demo),JSON.stringify(data));return {data,storageError:false}}catch{return {data,storageError:true}}});
 switchWorkspace=()=>{const demo=!this.state.demo;let storageError=false;try{localStorage.setItem('civil.workspace.mode',demo?'demo':'clean')}catch{storageError=true}this.setState({demo,storageError,data:loadWorkspace({getItem:key=>localStorage.getItem(key)},demo),page:'home',history:[],orderFilter:'all',query:'',category:'all',step:0,draft:newDraft(),order:'',chat:'ali',msg:'',review:'',toast:''},this.afterNavigation)};
 get roster(){return this.state.demo?demoExperts:experts}
 avatar=(e,cls='avatar')=>e.synthetic?h('span',{className:cls+' initial-avatar','aria-label':'حروف نام '+e.name},e.name.split(' ').map(n=>n[0]).slice(0,2).join('')):img(e.id,cls,e.name);
 favorite=id=>this.commit(d=>({...d,favorites:d.favorites.includes(id)?d.favorites.filter(x=>x!==id):[...d.favorites,id]}));
 cart=(id,delta)=>this.commit(d=>{let cart={...d.cart};cart[id]=Math.max(0,(cart[id]||0)+delta);if(!cart[id])delete cart[id];return {...d,cart}});
 start=(category='',expert='',kind='service')=>this.go('request',{draft:newDraft(category,expert,kind),step:0});
 update=(key,value)=>this.setState(s=>({draft:{...s.draft,[key]:value}}));
 searchExperts=(category='all',query='')=>this.go('experts',{category,query});
 chooseCategory=id=>id==='estimate'?this.go('estimate'):id==='material'?this.go('market'):id==='special'?this.searchExperts():this.searchExperts(id);
 getExpert=id=>this.roster.find(e=>e.id===id)||experts[0];
 title=(name,sub)=>el('header','page-head',h('button',{type:'button',className:'icon-btn back-button','aria-label':'بازگشت',onClick:this.back},icon('back',21)),el('div','',h('h1',{tabIndex:-1},name),sub&&el('p','muted',sub)),el('span','head-spacer'));
 field=(name,value,fn,opts={})=>h('label',{className:'field'},el('span','field-label',name),h(opts.multiline?'textarea':'input',{value,onChange:e=>fn(e.target.value),placeholder:opts.placeholder||'',type:opts.type||'text',min:opts.min,maxLength:opts.maxLength||500,rows:opts.multiline?4:undefined,required:opts.required}));
 favButton=id=>h('button',{type:'button',className:'icon-btn favorite '+(this.state.data.favorites.includes(id)?'selected':''),'aria-label':'علاقه‌مندی', 'aria-pressed':this.state.data.favorites.includes(id),onClick:()=>this.favorite(id)},icon('heart',22));
 brand=()=>h('button',{
   type:'button',className:'brand','aria-label':'CIVIL، صفحه اصلی',onClick:()=>this.tab('home'),dir:'ltr',
 },h('img',{src:'./assets/civil-mark.svg',width:40,height:34,alt:''}),h('strong',{lang:'en'},'CIVIL'));

 nav=(routes,cls,label)=>{
   const current=sectionFor(this.state.page);
   const index=routes.indexOf(current);
   return h('nav',{className:cls,'aria-label':label,style:{'--slot':index,'--slots':routes.length}},
     index>=0&&cls!=='desktop-nav'&&el('span','nav-indicator'),
     ...routes.map(id=>{
       const [text,ic]=destinations[id];
       return h('button',{
         key:id,type:'button','data-route':id,'aria-current':current===id?'page':undefined,onClick:()=>this.tab(id),
       },icon(ic,21),el('span','',text));
     })
   );
 };

 header=()=>el('header','site-header',
   this.brand(),
   this.nav(desktopRoutes,'desktop-nav','منوی دسکتاپ'),
   el('div','header-tools',
     btn(this.state.data.profile.city||'قشم',()=>this.openSheet('location'),'location','pin',{
       'aria-label':'انتخاب موقعیت','aria-haspopup':'dialog',
     }),
     btn('',()=>this.go('messages'),'icon-btn desktop-messages','chat',{'aria-label':'صندوق پیام‌ها'}),
     btn('',()=>this.go('profile'),'icon-btn desktop-account','user',{'aria-label':'حساب کاربری'}),
     btn('',()=>this.openSheet('menu'),'icon-btn menu-trigger','menu',{
       'aria-label':'منوی بیشتر','aria-haspopup':'dialog',
     }),
   )
 ,el('div','workspace-bar',el('span','workspace-label',this.state.demo?'سناریوی نمایشی · دو ماه فعالیت فرضی':'فضای شخصی آزمایشی · ذخیره محلی'),btn(this.state.demo?'فضای شخصی':'نمایش نمونه‌ها',this.switchWorkspace,'workspace-switch')));
 
 sheet=(id,title,content)=>h('dialog',{
   id:'civil-'+id,className:'sheet','aria-labelledby':id+'-title',
   onClick:e=>{if(e.target===e.currentTarget)this.closeSheet(id);},
 },el('div','sheet-inner',
   el('div','sheet-head',h('h2',{id:id+'-title'},title),
     btn('',()=>this.closeSheet(id),'icon-btn','close',{'aria-label':'بستن'})),
   content,
 ));

 sheets=()=>h(React.Fragment,null,
   this.sheet('menu','منوی CIVIL',el('div','sheet-links',...Object.entries(destinations).map(([id,[text,ic]])=>
     btn(text,()=>{this.closeSheet('menu');this.tab(id);},'sheet-link',ic,{key:id})))),
   this.sheet('location','موقعیت پروژه',el('div','sheet-links',
     btn('قشم',()=>{
       this.commit(d=>({...d,profile:{...d.profile,city:'قشم'}}));
       this.closeSheet('location');
     },'sheet-link','pin'),
     btn('ویرایش شهر در پروفایل',()=>{this.closeSheet('location');this.go('profile');},'sheet-link','user'),
   )),
 );

 projectOverview=()=>{
   const orders=this.state.data.orders.filter(o=>o.kind==='project').concat(this.state.data.orders.filter(o=>o.kind!=='project')).slice(0,3);
   return el('section','project-overview',
     heading('پروژه‌ها و درخواست‌های من','مشاهدهٔ همه',()=>this.go('orders'),'orders'),
     orders.length?el('div','project-grid',...orders.map(order=>h('button',{
       key:order.id,className:'project-card',onClick:()=>this.go('tracking',{order:order.id}),
     },
       order.photo&&h('img',{src:order.photo,alt:'تصویر پیوست پروژه',className:'project-photo'}),
       !order.photo&&el('span','project-placeholder',icon('orders',24)),
       el('div','project-card-copy',
         el('strong','',order.projectName||order.title||label(order.category)),
         el('small','muted',stages[order.stage]+(order.demo?' · نمونه':'')),
         h('progress',{value:order.stage,max:3,'aria-label':'مرحلهٔ پیشرفت'}),
       ),
     ))):el('div','project-empty',
       el('span','empty-icon',icon('orders',26)),
       el('div','',el('strong','','هنوز پروژه‌ای ثبت نشده است'),el('p','muted','پروژه‌ها و درخواست‌های ثبت‌شده روی این دستگاه اینجا نمایش داده می‌شوند.')),
       btn('ثبت پروژه',()=>this.start('','','project'),'secondary','plus'),
     ),
   );
 };

 demoStats=()=>{const orders=this.state.data.orders.filter(o=>o.demo);return this.state.demo&&el('section','demo-stats',el('div','demo-stats-title',el('h2','','نمای کلی پایلوت'),el('small','muted','سناریوی فرضی · دو ماه')),el('div','stat-grid',...[['متخصصان',this.roster.length,'users'],['کارفرمایان',new Set(orders.map(o=>o.client)).size,'user'],['پرونده‌ها',orders.length,'orders'],['تحویل‌شده',orders.filter(o=>o.stage===3).length,'check']].map(([t,n,ic])=>el('div','stat-cell',icon(ic,19),el('strong','',fa(n)),el('small','',t)))))};
 expertCard=(e,compact=false)=>h('article',{key:e.id,className:'expert-card '+(compact?'compact':'')},h('button',{className:'expert-main',onClick:()=>this.go('expert',{expert:e.id})},this.avatar(e),el('div','expert-info',el('strong','',e.name),el('small','muted',e.job),!compact&&el('div','tags',...e.skills.map(t=>el('span','tag',t))),el('span','rating',el('span','star','★'),' ',fa(e.rating),' ',el('small','muted',`(${fa(e.reviews)} نظر)`)))),!compact&&el('div','expert-side',this.favButton(e.id),el('small','muted',icon('pin',13),fa(e.km)+' کیلومتر'),el('small','muted',e.area)));
 home=()=>el('div','home-page',
   el('section','hero',
     el('div','hero-photo',h('img',{
       src:'./assets/qeshm-villa-1200.webp',
       srcSet:'./assets/qeshm-villa-640.webp 640w, ./assets/qeshm-villa-1200.webp 1200w',
       sizes:'(min-width: 860px) 67vw, 100vw',width:1200,height:800,
       alt:'ویلای مفهومی ساحلی با نمای سنگ آهک و سایه‌بان عمیق',fetchPriority:'high',
     })),
     el('div','hero-copy',
       h('h1',{tabIndex:-1},'مدیریت هوشمند',h('br'),'پروژه‌های ساختمانی'),
       el('p','','برنامه‌ریزی، برآورد هزینه و پیگیری اجرا در یک‌جا.'),
       btn('ثبت پروژه',()=>this.start('','','project'),'primary','plus'),
     ),
     h('svg',{className:'hero-waves',viewBox:'0 0 1200 120',preserveAspectRatio:'none','aria-hidden':true},
       h('path',{fill:'var(--sage)',d:'M0 109C170 114 306 105 424 93c124-12 165-65 253-71 114-9 177 59 299 71 79 8 145 6 224-8v35H0Z'}),
       h('path',{fill:'var(--paper)',d:'M0 106c170 14 322 13 449-4 86-12 137-44 209-45 104-1 184 45 293 48 92 3 165-5 249-19v34H0Z'}),
     ),
   ),
   el('div','content home-content',
     h('section',{className:'service-grid','aria-label':'دسترسی سریع'},...homeServices.map(([id,text,ic])=>
       btn(text,id==='request'?()=>this.start():()=>this.go(id,id==='experts'?{category:'all',query:''}:id==='categories'?{query:''}:{}),
         'service-tile',ic,{key:id}))),
     el('section','assistant-feature',
       el('div','plan-image',h('img',{src:'./assets/civil-plan.svg',alt:'',loading:'lazy',width:640,height:330})),
       el('div','assistant-copy',
         el('span','feature-icon',icon('spark',22)),
         el('div','',el('h2','','دستیار پروژه'),el('p','muted','محاسبهٔ بازهٔ هزینه و راهنمای ثبت درخواست')),
         btn('باز کردن دستیار',()=>this.go('ai'),'text-btn','left'),
       ),
       img('qeshm-villa-640','feature-photo',''),
     ),
     this.demoStats(),
      this.projectOverview(),
     el('section','discovery-block',
       heading('متخصصان نمونهٔ قشم','مشاهدهٔ همه',()=>this.searchExperts(),'users'),
       h('form',{className:'searchbar',onSubmit:e=>{e.preventDefault();this.searchExperts('all',this.state.query);}},
         h('input',{value:this.state.query,onChange:e=>this.setState({query:e.target.value}),
           placeholder:'نام یا تخصص', 'aria-label':'جستجوی خدمات و متخصصان'}),
         h('button',{type:'submit','aria-label':'جستجو'},icon('search',21))),
       el('div','expert-strip',...this.roster.slice(0,3).map(e=>this.expertCard(e,true))),
     ),
   ),
 );
 categoryPage=()=>el('div','content',this.title('دسته‌بندی خدمات','خدمات موردنیاز خود را جستجو و انتخاب کنید.'),this.field('جستجوی خدمت',this.state.query,v=>this.setState({query:v}),{placeholder:'نام خدمت'}),el('div','category-grid',...categories.filter(c=>!this.state.query||c[1].includes(this.state.query)||c[3].includes(this.state.query)).map(([id,t,ic,sub])=>h('button',{key:id,className:'category-card',onClick:()=>this.chooseCategory(id)},el('span','icon-square',icon(ic,29)),el('div','',el('strong','',t),el('small','muted',sub)),icon('left',17)))));
 expertsPage=()=>{let es=this.roster.filter(e=>(this.state.category==='all'||e.tags.includes(this.state.category))&&(!this.state.query||[e.name,e.job,...e.skills,...e.tags.map(label)].join(' ').includes(this.state.query)));es.sort((a,b)=>this.state.sort==='near'?a.km-b.km:this.state.sort==='years'?b.years-a.years:b.rating-a.rating);return el('div','content',this.title('متخصصان ساختمان'),h('div',{className:'discovery-search searchbar'},icon('search',21),h('input',{'aria-label':'جستجوی متخصص',value:this.state.query,onChange:e=>this.setState({query:e.target.value}),placeholder:'دنبال چه متخصصی هستید؟'})),el('div','filter-row',h('label',{className:'select-wrap'},icon('sliders',19),h('select',{'aria-label':'فیلتر تخصص',value:this.state.category,onChange:e=>this.setState({category:e.target.value})},h('option',{value:'all'},'همه تخصص‌ها'),...categories.filter(c=>!['material','special','estimate'].includes(c[0])).map(c=>h('option',{key:c[0],value:c[0]},c[1])))),h('select',{'aria-label':'مرتب‌سازی',value:this.state.sort,onChange:e=>this.setState({sort:e.target.value})},h('option',{value:'rating'},'بالاترین امتیاز'),h('option',{value:'near'},'نزدیک‌ترین'),h('option',{value:'years'},'بیشترین سابقه'))),el('div','chips',...['all','electric','plumbing','paint','renovate'].map(id=>btn(id==='all'?'همه تخصص‌ها':({electric:'برقکاری',plumbing:'لوله‌کشی',paint:'نقاشی',renovate:'بازسازی'}[id]||label(id)),()=>this.setState({category:id}),this.state.category===id?'chip active':'chip',undefined,{'aria-pressed':this.state.category===id}))),el('p','results-count',fa(es.length)+' متخصص نمونه در قشم'),...es.map(e=>this.expertCard(e)),!es.length&&el('div','empty','متخصصی برای این فیلتر یافت نشد.',btn('نمایش همه',()=>this.setState({query:'',category:'all'}))))};
 expertPage=()=>{let e=this.getExpert(this.state.expert);return el('div','content',this.title('پروفایل متخصص'),el('section','profile-hero',h('img',{src:'./assets/qeshm-villa-640.webp',srcSet:'./assets/qeshm-villa-640.webp 640w, ./assets/qeshm-villa-1200.webp 1200w',sizes:'(min-width: 600px) 90vw, 100vw',className:'profile-bg',alt:'',decoding:'async'}),el('div','profile-person',this.avatar(e,'avatar large'),el('div','',el('h2','',e.name),el('p','',e.job),el('strong','rating','★ '+fa(e.rating)+' ('+fa(e.reviews)+' نظر نمونه)')),this.favButton(e.id))),el('div','metrics',...[[fa(e.years)+' سال','سابقه فعالیت','hardhat'],['قشم','محل فعالیت','pin'],['نمونه','وضعیت پروفایل','shield']].map(([t,s,i])=>el('div','metric',icon(i,23),el('strong','',t),el('small','muted',s)))),heading('نمونه پروژه‌ها',null,null,'camera'),el('div','portfolio',...['villa1','villa2','villa3'].map(id=>img(id,'','نمونه طرح معماری'))),el('section','panel',heading('درباره من'),el('p','',`پروفایل نمایشی ${e.name} با سابقه ${fa(e.years)} سال در خدمات ساختمان. اطلاعات برای نمایش قابلیت‌های اپلیکیشن است.`)),heading('خدمات ارائه‌شده'),el('div','chips',...e.skills.map(s=>el('span','chip',s))),heading('نظرات مشتریان'),el('div','panel',el('strong','rating','★ ۵'),el('p','','نمونه نظر: اجرای دقیق و خوش‌قولی متخصص.')),el('div','action-row',btn('درخواست همکاری',()=>this.start(e.tags[0],e.id),'primary','orders'),btn('پیام',()=>this.go('conversation',{chat:e.id}),'secondary','chat')))};
 photoInput=()=>h('label',{className:'upload'},this.state.draft.photo?h('img',{src:this.state.draft.photo,alt:'تصویر درخواست'}):icon('camera',30),el('span','',this.state.draft.photo?'تغییر عکس':'افزودن عکس'),h('input',{type:'file',accept:'image/*',onChange:e=>{let file=e.target.files?.[0];if(!file)return;if(!file.type.startsWith('image/')||file.size>12*1024*1024){this.notify('تصویر حداکثر ۱۲ مگابایت باشد.');return}const rd=new FileReader();rd.onload=()=>{let im=new Image();im.onload=()=>{let c=document.createElement('canvas'),scale=Math.min(1,900/Math.max(im.width,im.height));c.width=im.width*scale;c.height=im.height*scale;c.getContext('2d').drawImage(im,0,0,c.width,c.height);this.update('photo',c.toDataURL('image/jpeg',.82))};im.onerror=()=>this.notify('تصویر قابل خواندن نیست.');im.src=rd.result};rd.readAsDataURL(file)}}));
 request=()=>{let {draft:d,step}=this.state;const project=d.kind==='project';let next=()=>{if(step===0&&!validateRequest(d)){this.notify(project?'نام پروژه، خدمت، آدرس و شرح حداقل ۸ حرفی را وارد کنید.':'خدمت، آدرس و شرح حداقل ۸ حرفی را وارد کنید.');return}if(step===2){let order=createOrder(d,Date.now().toString(36).toUpperCase());this.commit(data=>({...data,orders:[order,...data.orders]}));this.go('tracking',{order:order.id});this.notify('درخواست در نسخه نمایشی ثبت شد.');return}this.setState({step:step+1})};return el('div','content',this.title(project?'ثبت پروژه':'ثبت درخواست'),el('div','stepper request-stepper',...['جزئیات درخواست','انتخاب متخصص','بررسی و ثبت'].map((s,i)=>el('div','step '+(i<=step?'on':''),el('span','step-num',icon(i<step?'check':['orders','users','shield'][i],19)),el('small','',s)))),step===0?el('div','form-stack',project&&this.field('نام پروژه',d.projectName,v=>this.update('projectName',v),{maxLength:90,required:true}),h('label',{className:'field'},el('span','field-label','خدمت انتخاب‌شده'),h('select',{value:d.category,onChange:e=>this.update('category',e.target.value)},h('option',{value:''},'انتخاب خدمت'),...categories.filter(c=>!['material','special','estimate'].includes(c[0])).map(c=>h('option',{value:c[0],key:c[0]},c[1])))),this.field('آدرس محل خدمت',d.address,v=>this.update('address',v),{placeholder:'قشم، محله، خیابان'}),el('div','two-cols',this.field('تاریخ موردنظر',d.date,v=>this.update('date',v),{type:'date'}),this.field('بودجه (تومان)',d.budget,v=>this.update('budget',v),{type:'number',min:0,placeholder:'اختیاری'})),this.field('شرح درخواست',d.description,v=>this.update('description',v),{multiline:true,placeholder:'مشکل یا کار موردنظر را توضیح دهید'}),el('div','panel upload-row',el('div','',el('strong','','بارگذاری عکس (اختیاری)'),el('p','muted','برای بررسی بهتر از محل پروژه عکس بفرستید.')),this.photoInput(),d.photo&&btn('حذف عکس',()=>this.update('photo',''),'text-btn'))):step===1?el('div','form-stack',el('h2','','متخصص پیشنهادی'),h('label',{className:'panel radio-option'},h('input',{type:'radio',name:'expert',checked:!d.expert,onChange:()=>this.update('expert','')}),'انتخاب متخصص پس از ثبت درخواست'),...this.roster.filter(e=>e.tags.includes(d.category)||e.id===d.expert).map(e=>h('label',{className:'panel radio-option'},h('input',{type:'radio',name:'expert',checked:d.expert===e.id,onChange:()=>this.update('expert',e.id)}),this.avatar(e),el('div','',el('strong','',e.name),el('small','muted',e.job))))):el('div','panel summary',el('h2','','بررسی و تأیید'),project&&el('p','',d.projectName),el('p','',label(d.category)),el('p','',d.address),el('p','',d.description),el('p','',d.expert?this.getExpert(d.expert).name:'انتخاب بعدی'),d.budget&&el('p','',money(d.budget)),d.photo&&h('img',{className:'request-photo',src:d.photo,alt:'تصویر درخواست'})),el('div','action-row',step>0&&btn('مرحله قبل',()=>this.setState({step:step-1})),btn(step===2?(project?'ثبت نهایی پروژه':'ثبت نهایی درخواست'):'ادامه',next,'primary big')))};
 orders=()=>{const all=this.state.data.orders;const f=this.state.orderFilter;const visible=all.filter(o=>f==='all'||(f==='project'?o.kind==='project':f==='service'?o.kind!=='project':f==='done'?o.stage===3:o.stage<3));return el('div','content orders-workspace',this.title('پروژه‌ها و درخواست‌ها'),this.demoStats(),el('div','action-row',btn('ثبت پروژه',()=>this.start('','','project'),'primary','plus'),btn('ثبت درخواست جدید',()=>this.start(),'secondary','orders')),el('div','chips order-filters',...[['all','همه'],['project','پروژه‌ها'],['service','درخواست‌ها'],['active','در جریان'],['done','تحویل‌شده']].map(([id,t])=>btn(t,()=>this.setState({orderFilter:id}),f===id?'chip active':'chip',undefined,{'aria-pressed':f===id}))),el('div','orders-grid',...visible.map(o=>h('button',{key:o.id,className:'panel order-card'+(o.demo?' demo-order':''),onClick:()=>this.go('tracking',{order:o.id})},o.photo?h('img',{src:o.photo,className:'order-thumb',alt:'تصویر نمونه یا پیوست پروژه',loading:'lazy'}):el('span','order-thumb order-placeholder',icon('orders',24)),el('div','order-copy',el('strong','',o.projectName||o.title||label(o.category)),el('p','muted',o.client||o.description),el('small','muted',o.demo?'نمونه · '+this.getExpert(o.expert).name:'#'+o.id),h('progress',{value:o.stage,max:3,'aria-label':'مرحلهٔ پیشرفت'})),el('span','status stage-'+o.stage,stages[o.stage]),icon('left',16)))),!visible.length&&el('div','empty',icon('orders',42),el('h2','','هنوز درخواستی ندارید'),el('p','muted','در این بخش پرونده‌ای ثبت نشده است.')))};
 changeOrder=(id,fn)=>this.commit(d=>({...d,orders:d.orders.map(o=>o.id===id?fn(o):o)}));
 tracking=()=>{let o=this.state.data.orders.find(o=>o.id===this.state.order);if(!o)return this.orders();let e=o.expert?this.getExpert(o.expert):null;return el('div','content',this.title(o.kind==='project'?'پیگیری پروژه':'پیگیری درخواست',o.projectName||o.title),o.demo&&el('div','demo-case-note',icon('orders',18),'پرونده ساختگی برای ارائه · نه پروژه واقعی'),o.photo&&o.demo&&h('img',{src:o.photo,className:'case-photo',alt:'تصویر مفهومی پروژه؛ نمونه نمایشی'}),el('div','meta-row',el('span','chip',icon('orders',16),'درخواست #'+o.id),el('span','chip',icon('pin',16),o.address)),el('div','stepper',...stages.map((s,i)=>el('div','step '+(i<=o.stage?'on':'')+(i<o.stage?' done':''),el('span','step-num',icon(i<o.stage?'check':['orders','user','wrench','check'][i],23)),el('small','',s)))),el('div','progress-card',img('work','','تصویر اجرای نمونه'),el('div','',el('h2','','پیشرفت خدمت'),el('p','',stages[o.stage]),el('small','muted','بر اساس مرحله ثبت‌شده')),h('div',{className:'ring',role:'progressbar','aria-label':'پیشرفت','aria-valuenow':Math.round(o.stage/3*100)},
  h('svg',{viewBox:'0 0 80 80','aria-hidden':true},
    h('circle',{cx:40,cy:40,r:34}),
    h('circle',{cx:40,cy:40,r:34,pathLength:100,strokeDasharray:100,strokeDashoffset:100-o.stage/3*100}),
  ),el('strong','',fa(Math.round(o.stage/3*100))+'٪'))),el('div','panel',heading('متخصص مسئول'),e?el('div','assigned',this.avatar(e),el('div','',el('strong','',e.name),el('p','muted',e.job)),btn('چت با متخصص',()=>this.go('conversation',{chat:e.id}),'secondary','chat')):el('div','',el('p','muted','هنوز متخصص انتخاب نشده است.'),h('select',{'aria-label':'انتخاب متخصص',value:'',onChange:ev=>this.changeOrder(o.id,v=>({...v,expert:ev.target.value}))},h('option',{value:''},'انتخاب متخصص'),...this.roster.filter(e=>e.tags.includes(o.category)).map(e=>h('option',{value:e.id},e.name))))),o.demo&&el('div','panel case-team',heading('تیم و اطلاعات پروژه'),el('p','muted',o.client),el('div','team-list',...[o.expert,...(o.team||[])].filter(Boolean).map(id=>{const member=this.getExpert(id);return el('div','team-member',this.avatar(member),el('div','',el('strong','',member.name),el('small','muted',member.job)))}))),el('div','panel details',o.demo&&el('div','',el('strong','','بودجه نمونه'),el('span','',money(o.budget))),o.demo&&el('div','',el('strong','','تاریخ ثبت'),el('span','',new Date(o.created).toLocaleDateString('fa-IR'))),el('div','',el('strong','','نوع خدمت'),el('span','',label(o.category))),el('div','',el('strong','','وضعیت پرداخت'),el('span','muted','پرداخت واقعی فعال نیست')),el('div','',el('strong','','زمان موردنظر'),el('span','',o.date||'تعیین نشده')),el('div','',el('strong','','شرح'),el('span','',o.description))),o.stage<3?btn(['تأیید انتخاب متخصص','شروع اجرا (نمایشی)','تأیید پایان کار'][o.stage],()=>{try{let n=advance(o);this.changeOrder(o.id,()=>n)}catch{this.notify('ابتدا متخصص را انتخاب کنید.')}},'primary big','check'):el('div','panel',el('h2','','خدمت انجام شد'),this.state.data.reviews[o.id]?el('div','',el('p','rating','نظر ثبت شد: '+fa(this.state.data.reviews[o.id].rating)+' از ۵'),el('p','muted',this.state.data.reviews[o.id].text)):el('div','',el('div','stars',...[1,2,3,4,5].map(n=>h('button',{className:n<=this.state.rating?'star':'','aria-label':fa(n)+' ستاره',onClick:()=>this.setState({rating:n})},'★'))),this.field('نظر شما',this.state.review,v=>this.setState({review:v}),{multiline:true}),btn('ثبت نظر',()=>{this.commit(d=>({...d,reviews:{...d.reviews,[o.id]:{rating:this.state.rating,text:this.state.review}}}));this.notify('نظر ثبت شد')},'primary big'))))};
 productCard=p=>el('article','product-card',el('div','product-image',img(p.id,'',p.name),this.favButton('product:'+p.id)),el('strong','',p.name),el('small','muted',p.unit),el('strong','price',money(p.price)),btn('افزودن به سبد',()=>{this.cart(p.id,1);this.notify('به سبد اضافه شد')},'secondary','cart'));
 market=()=>el('div','content',this.title('بازار مصالح'),h('div',{className:'market-top'},h('div',{className:'searchbar market-search'},icon('search',20),h('input',{'aria-label':'جستجو در مصالح',value:this.state.marketQuery,onChange:e=>this.setState({marketQuery:e.target.value}),placeholder:'جستجو در مصالح…'})),btn('سبد خرید ('+fa(Object.values(this.state.data.cart).reduce((a,b)=>a+b,0))+')',()=>this.go('cart'),'secondary','cart')),el('div','chips',...['all',...products.map(p=>p.id)].map(id=>btn(id==='all'?'همه دسته‌ها':({cement:'سیمان',steel:'میلگرد',tile:'کاشی',paint:'رنگ',pipe:'لوله',block:'بلوک'}[id]||products.find(p=>p.id===id).name),()=>this.setState({marketFilter:id}),this.state.marketFilter===id?'chip active':'chip',({all:'grid',cement:'layers',steel:'brick',tile:'grid',paint:'paint',pipe:'drop',block:'brick'})[id]))),el('div','market-banner',img('materials','','مصالح ساختمانی'),el('div','',el('h2','','مصالح پروژه‌تان را تأمین کنید'),el('p','muted','سیمان، میلگرد، کاشی، رنگ و لوله'),el('small','muted','قیمت‌های نمایشی؛ بدون استعلام زنده'))),heading('محصولات ویژه',null,null,'cart'),el('div','product-grid',...products.filter(p=>(this.state.marketFilter==='all'||p.id===this.state.marketFilter)&&p.name.includes(this.state.marketQuery)).map(this.productCard)),heading('تأمین‌کنندگان نمونه'),...['توزیع مصالح قشم','بازرگانی خلیج فارس','رنگ و پوشش جنوب'].map(n=>el('div','panel supplier',icon('layers',29),el('div','',el('strong','',n),el('small','muted','اطلاعات نمونه؛ نیازمند احراز و اتصال')),btn('محصولات',()=>{this.setState({marketFilter:'all',marketQuery:''});window.scrollTo(0,0)},'secondary'))));
 cartPage=()=>el('div','content',this.title('سبد خرید'),...products.filter(p=>this.state.data.cart[p.id]).map(p=>el('div','panel cart-item',img(p.id,'product-thumb'),el('div','',el('strong','',p.name),el('p','price',money(p.price))),el('div','quantity',btn('',()=>this.cart(p.id,-1),'icon-btn','minus',{'aria-label':'کاهش تعداد '+p.name}),fa(this.state.data.cart[p.id]),btn('',()=>this.cart(p.id,1),'icon-btn','plus',{'aria-label':'افزایش تعداد '+p.name})))),el('div','panel',el('h2','','جمع کل'),el('strong','price',money(cartTotal(this.state.data.cart,products)))),el('p','muted','این سبد فقط برای محاسبه و آماده‌سازی استعلام است. خرید و پرداخت واقعی هنوز متصل نیست.'),btn('بازگشت به بازار',()=>this.tab('market'),'primary big'));
 favorites=()=>el('div','content',this.title('علاقه‌مندی‌ها'),...this.roster.filter(e=>this.state.data.favorites.includes(e.id)).map(e=>this.expertCard(e)),el('div','product-grid',...products.filter(p=>this.state.data.favorites.includes('product:'+p.id)).map(this.productCard)),!this.state.data.favorites.length&&el('div','empty',icon('heart',42),el('h2','','علاقه‌مندی‌ای ثبت نشده است')));
 messages=()=>el('div','content',this.title('پیام‌ها','گفت‌وگوهای ذخیره‌شده روی همین دستگاه'),...this.roster.map(e=>h('button',{className:'panel message-list',onClick:()=>this.go('conversation',{chat:e.id})},this.avatar(e),el('div','',el('strong','',e.name),el('small','muted',this.state.data.messages.filter(m=>m.expert===e.id).at(-1)?.text||'شروع گفت‌وگو')),icon('left',18))));
 conversation=()=>{let e=this.getExpert(this.state.chat);return el('div','content',this.title(e.name,'گفت‌وگوی نمایشی؛ ارسال واقعی غیرفعال'),el('div','chat-area',...this.state.data.messages.filter(m=>m.expert===e.id).map(m=>el('div','bubble mine',m.text,el('small','muted','ذخیره محلی')))),h('form',{className:'searchbar static',onSubmit:ev=>{ev.preventDefault();if(!this.state.msg.trim())return;this.commit(d=>({...d,messages:[...d.messages,{expert:e.id,text:this.state.msg.trim(),at:new Date().toISOString()}]}));this.setState({msg:''})}},h('input',{value:this.state.msg,onChange:ev=>this.setState({msg:ev.target.value}),placeholder:'پیام خود را بنویسید…','aria-label':'پیام',maxLength:1000}),h('button',{type:'submit',className:'orange','aria-label':'ارسال نمایشی'},icon('send',23))))};
 profile=()=>{let p=this.state.data.profile;return el('div','content',this.title('پروفایل'),el('div','panel account',icon('user',48),el('h2','',p.name||'کاربر مهمان'),el('small','muted','حساب محلی نمایشی؛ بدون ورود واقعی')),el('div','account-shortcuts',btn('سفارش‌ها',()=>this.go('orders'),'secondary','orders'),btn('علاقه‌مندی‌ها',()=>this.go('favorites'),'secondary','heart'),btn('بازار مصالح',()=>this.go('market'),'secondary','cart')),this.field('نام و نام خانوادگی',p.name,v=>this.commit(d=>({...d,profile:{...d.profile,name:v}}))),this.field('شهر',p.city,v=>this.commit(d=>({...d,profile:{...d.profile,city:v}}))),btn('ذخیره مشخصات',()=>this.notify('مشخصات روی دستگاه ذخیره شد'),'primary big'),el('div','panel',el('strong','','حریم خصوصی'),el('p','muted','داده‌ها فقط در مرورگر ذخیره می‌شوند. از وارد کردن اطلاعات حساس خودداری کنید.')))};
 calculator=()=>{const s=this.state;return h('section',{id:'estimate',className:'panel form-stack'},el('h2','','برآورد هزینه ساخت'),el('p','muted','مبلغ هر مترمربع را از استعلام معتبر وارد کنید؛ قیمت بازار فرض نشده است.'),this.field('زیربنا (مترمربع)',s.area,v=>this.setState({area:v,estimateResult:null}),{type:'number',min:1}),el('div','two-cols',this.field('حداقل هزینه هر متر (تومان)',s.low,v=>this.setState({low:v,estimateResult:null}),{type:'number',min:1}),this.field('حداکثر هزینه هر متر (تومان)',s.high,v=>this.setState({high:v,estimateResult:null}),{type:'number',min:1})),btn('محاسبه برآورد',()=>{try{this.setState({estimateResult:estimate(+s.area,+s.low,+s.high)})}catch{this.notify('زیربنا و دو نرخ معتبر وارد کنید.')}},'primary big'),s.estimateResult&&el('div','estimate-result',el('strong','price',money(s.estimateResult[0])+' تا '+money(s.estimateResult[1])),el('small','muted','برآورد اولیه؛ بدون زمین، مجوز و ریسک‌های پروژه مگر در نرخ ورودی لحاظ شده باشند.'),btn('چاپ / دریافت PDF',()=>window.print(),'secondary','orders')));};
 estimatePage=()=>el('div','content',this.title('برآورد هزینه'),this.calculator());
 ai=()=>{let s=this.state;return el('div','content',this.title('دستیار پروژه','راهنمای ثابت ساخت‌وساز و محاسبهٔ هزینه'),el('div','assistant-intro',el('span','feature-icon',icon('spark',28)),el('div','',el('strong','','راهنمای ثبت درخواست و انتخاب خدمات'),el('p','','برای محاسبه هزینه، انتخاب متخصص و مصالح راهنمایی می‌کنم.'))),el('div','quick-links',btn('برآورد هزینه',()=>this.go('estimate'),'primary','calc'),btn('انتخاب متخصص',()=>this.searchExperts(),'secondary','hardhat'),btn('خرید مصالح',()=>this.go('market'),'secondary','cart')),h('details',{className:'estimate-accordion'},h('summary',null,icon('calc',21),'برآورد هزینه'),el('div','accordion-content',this.calculator())),heading('راهنمای درخواست'),h('form',{className:'searchbar static',onSubmit:e=>{e.preventDefault();let q=s.aiQuestion.trim();if(!q)return;let r=/هزینه|قیمت|برآورد/.test(q)?'برای برآورد، زیربنا و نرخ معتبر هر متر را در بخش بالا وارد کنید.':/برق|نشتی|تعمیر|کولر/.test(q)?'خدمت مرتبط را انتخاب کنید، شرح و تصویر مشکل را ثبت کنید. تشخیص ایمنی باید توسط متخصص انجام شود.':'از بخش دسته‌بندی خدمات، متخصص یا مصالح موردنیاز را انتخاب کنید. این پاسخ راهنمای ثابت است، نه مدل هوش مصنوعی.';this.setState({aiReply:r})}},h('input',{value:s.aiQuestion,onChange:e=>this.setState({aiQuestion:e.target.value}),placeholder:'سؤال خود را بنویسید…','aria-label':'سؤال'}),h('button',{type:'submit','aria-label':'ارسال'},icon('send',23))),s.aiReply&&el('div','bubble',s.aiReply),el('small','muted','اتصال به مدل هوش مصنوعی واقعی در این نسخه فعال نیست.'))};
 render(){
   const s=this.state;
   const views={
     home:this.home,categories:this.categoryPage,experts:this.expertsPage,expert:this.expertPage,
     request:this.request,orders:this.orders,tracking:this.tracking,market:this.market,cart:this.cartPage,
     favorites:this.favorites,messages:this.messages,conversation:this.conversation,profile:this.profile,
     ai:this.ai,estimate:this.estimatePage,
   };
   return el('div','app-shell',
     h('a',{className:'skip-link',href:'#civil-main'},'رفتن به محتوا'),
     this.header(),
     h('main',{id:'civil-main',className:'main-content page-'+s.page,tabIndex:-1},
       s.storageError&&h('div',{className:'storage-notice',role:'alert'},'ذخیرهٔ محلی ناموفق بود.'),
       h('div',{key:s.page,className:'view view-'+s.direction},views[s.page]()),
     ),
     el('footer','site-footer',el('span','','CIVIL'),el('small','','نسخهٔ آزمایشی · داده‌های نمونه و ذخیرهٔ محلی')),
     this.nav(mobileRoutes,'bottom-nav','منوی موبایل'),
     this.sheets(),
     s.toast&&h('div',{className:'toast',role:'status'},s.toast),
   );
 }
 }return App}

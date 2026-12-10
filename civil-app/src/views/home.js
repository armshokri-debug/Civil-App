import {categories,experts,fa,label} from '../data/catalog.js';
import {stages} from '../lib/domain.js';
import {homeServices} from '../presentation.js';
import {states} from '../lib/roles.js';

// View functions receive the controller explicitly; markup and event contracts are preserved.
export function createHomeViews(controller,React,ui){
 const {h,icon,el,img,orderImage,btn,heading}=ui;
 const projectOverview=()=>{
   const orders=controller.activeOrders.filter(o=>o.kind==='project').concat(controller.activeOrders.filter(o=>o.kind!=='project')).slice(0,3);
   return el('section','project-overview',
     heading(controller.props.actor?.role==='expert'?'کارهای من':controller.props.actor?.role==='admin'?'پروژه‌های شبکه':'پروژه‌ها و درخواست‌های من','مشاهدهٔ همه',()=>controller.go('orders'),'orders'),
     orders.length?el('div','project-grid',...orders.map(order=>h('button',{
       key:order.id,className:'project-card',onClick:()=>controller.openCase(order.id),
     },
       order.photo&&orderImage(order,'project-photo',order.demo?'تصویر مفهومی پروژه؛ نمونه نمایشی':'تصویر پیوست پروژه'),
       !order.photo&&el('span','project-placeholder',icon('orders',24)),
       el('div','project-card-copy',
         el('strong','',order.projectName||order.title||label(order.category)),
         el('small','muted',(controller.props.actor?states[order.status]:stages[order.stage])+(order.demo?' · نمونه':'')),
         h('progress',{value:order.stage,max:3,'aria-label':'مرحلهٔ پیشرفت'}),
       ),
     ))):el('div','project-empty',
       el('span','empty-icon',icon('orders',26)),
       el('div','',el('strong','','هنوز پروژه‌ای ثبت نشده است')),
       btn('ثبت پروژه',()=>controller.start('','','project'),'secondary','plus'),
     ),
   );
 };

 const demoStats=()=>{const orders=controller.activeOrders.filter(o=>o.demo);return (!controller.props.actor||controller.props.actor.role==='admin')&&controller.state.demo&&el('section','demo-stats',el('div','demo-stats-title',el('h2','','نمای کلی پایلوت'),el('small','muted','سناریوی فرضی · دو ماه')),el('div','stat-grid',...[['متخصصان',controller.roster.length,'users'],['کارفرمایان',new Set(orders.map(o=>o.client)).size,'user'],['پرونده‌ها',orders.length,'orders'],['تحویل‌شده',orders.filter(o=>o.stage===3).length,'check']].map(([t,n,ic])=>el('div','stat-cell',icon(ic,19),el('strong','',fa(n)),el('small','',t)))))};
 const home=()=>el('div','home-page',
   el('section','hero',
     el('div','hero-photo',h('img',{
       src:'./assets/qeshm-villa-1200.webp',
       srcSet:'./assets/qeshm-villa-640.webp 640w, ./assets/qeshm-villa-1200.webp 1200w',
       sizes:'(min-width: 860px) 67vw, 100vw',width:1200,height:800,
       alt:'ویلای مفهومی ساحلی با نمای سنگ آهک و سایه‌بان عمیق',fetchPriority:'high',
     })),
     el('div','hero-copy',
       h('h1',{tabIndex:-1},'مدیریت هوشمند',h('br'),'پروژه‌های ساختمانی'),
       el('p','','از برنامه‌ریزی تا تحویل.'),
       btn('ثبت پروژه',()=>controller.start('','','project'),'primary','plus'),
     ),
     h('svg',{className:'hero-sculpture',viewBox:'0 0 1200 460',preserveAspectRatio:'none','aria-hidden':true},h('defs',null,h('linearGradient',{id:'hero-teal',x1:'0%',x2:'100%',y1:'100%',y2:'0%'},h('stop',{offset:'0%',stopColor:'#215E62'}),h('stop',{offset:'100%',stopColor:'#0C343B'}))),h('path',{fill:'url(#hero-teal)',d:'M1200 0H854C772 0 716 35 661 100C607 164 567 234 608 305C650 379 758 420 815 460H1200Z'})),
     h('svg',{className:'hero-waves',viewBox:'0 0 1200 120',preserveAspectRatio:'none','aria-hidden':true},
       h('path',{fill:'var(--sage)',d:'M0 111C175 113 311 116 480 96C615 80 668 16 761 17C873 18 879 86 1004 96C1096 106 1154 103 1200 96V120H0Z'}),
       h('path',{fill:'var(--paper)',d:'M0 108C180 108 326 113 480 103C611 95 702 65 772 74C880 87 1012 117 1200 103V120H0Z'}),
     ),
   ),
   el('div','content home-content',
     h('section',{className:'service-grid','aria-label':'دسترسی سریع'},...homeServices.map(([id,text,ic])=>
       btn(text,id==='request'?()=>controller.start():()=>controller.go(id,id==='experts'?{category:'all',query:''}:id==='categories'?{query:''}:{}),
         'service-tile',ic,{key:id}))),
     el('section','assistant-feature gallery-assistant',
       el('div','plan-image',h('img',{src:'./assets/civil-plan.svg',alt:'',loading:'lazy',width:640,height:330})),
       h('button',{className:'assistant-entry',type:'button',onClick:()=>controller.go('ai')},el('span','feature-icon',icon('spark',23)),el('div','',el('h2','','دستیار پروژه'),el('small','muted','برآورد و راهنمای درخواست')),icon('left',19)),
       img('villa3','feature-photo','تصویر الهام‌بخش معماری'),
     ),
     controller.roleSummary(),
     controller.projectOverview(),
     controller.demoStats(),
     el('section','discovery-block',
       heading('متخصصان نمونهٔ قشم','مشاهدهٔ همه',()=>controller.searchExperts(),'users'),
       h('form',{className:'searchbar',onSubmit:e=>{e.preventDefault();controller.searchExperts('all',controller.state.query);}},
         h('input',{value:controller.state.query,onChange:e=>controller.setState({query:e.target.value}),
           placeholder:'نام یا تخصص', 'aria-label':'جستجوی خدمات و متخصصان'}),
         h('button',{type:'submit','aria-label':'جستجو'},icon('search',21))),
       el('div','expert-strip',...controller.roster.slice(0,3).map(e=>controller.expertCard(e,true))),
     ),

   ),
 );
 return {projectOverview,demoStats,home};
}

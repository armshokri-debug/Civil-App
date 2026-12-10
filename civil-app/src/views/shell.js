import {label} from '../data/catalog.js';
import {destinations,desktopRoutes,sectionFor} from '../presentation.js';
import {roles} from '../lib/roles.js';

// View functions receive the controller explicitly; markup and event contracts are preserved.
export function createShellViews(controller,React,ui){
 const {h,icon,el,img,btn}=ui;
 const avatar=(e,cls='avatar')=>h('img',{className:cls,src:'./assets/portrait-'+e.id+'.webp',alt:'تصویر ساختگی نمونهٔ '+e.name,loading:'lazy',decoding:'async'});
 const title=(name,sub)=>el('header','page-head',h('button',{type:'button',className:'icon-btn back-button','aria-label':'بازگشت',onClick:controller.back},icon('back',21)),el('div','',h('h1',{tabIndex:-1},name),sub&&el('p','muted',sub)),el('span','head-spacer'));
 const field=(name,value,fn,opts={})=>h('label',{className:'field'},el('span','field-label',name),h(opts.multiline?'textarea':'input',{value,onChange:e=>fn(e.target.value),placeholder:opts.placeholder||'',type:opts.type||'text',min:opts.min,maxLength:opts.maxLength||500,rows:opts.multiline?4:undefined,required:opts.required}));
 const favButton=id=>h('button',{type:'button',className:'icon-btn favorite '+(controller.state.data.favorites.includes(id)?'selected':''),'aria-label':'علاقه‌مندی', 'aria-pressed':controller.state.data.favorites.includes(id),onClick:()=>controller.favorite(id)},icon('heart',22));
 const brand=()=>h('button',{
   type:'button',className:'brand','aria-label':'CIVIL، صفحه اصلی',onClick:()=>controller.tab('home'),dir:'ltr',
 },h('img',{src:'./assets/civil-mark.svg',width:40,height:34,alt:''}),h('strong',{lang:'en'},'CIVIL'));

 const nav=(routes,cls,label)=>{
   const current=sectionFor(controller.state.page);
   const index=routes.indexOf(current);
   return h('nav',{className:cls,'aria-label':label,style:{'--slot':index,'--slots':routes.length}},
     index>=0&&cls!=='desktop-nav'&&el('span','nav-indicator'),
     ...routes.map(id=>{
       const [text,ic]=destinations[id];
       return h('button',{
         key:id,type:'button','data-route':id,'aria-current':current===id?'page':undefined,onClick:()=>controller.tab(id),
       },icon(ic,21),el('span','',text));
     })
   );
 };

 const header=()=>el('header','site-header',
   controller.brand(),
   controller.nav(desktopRoutes,'desktop-nav','منوی دسکتاپ'),
   el('div','header-tools',
     btn(controller.state.data.profile.city||'قشم',()=>controller.openSheet('location'),'location','pin',{
       'aria-label':'انتخاب موقعیت','aria-haspopup':'dialog',
     }),
     btn('',()=>controller.go('messages'),'icon-btn desktop-messages','chat',{'aria-label':'صندوق پیام‌ها'}),
     btn('',()=>controller.go('profile'),'icon-btn desktop-account','user',{'aria-label':'حساب کاربری'}),
     btn('',()=>controller.openSheet('menu'),'icon-btn menu-trigger','menu',{
       'aria-label':'منوی بیشتر','aria-haspopup':'dialog',
     }),
   )
 ,el('div','workspace-bar',el('span','workspace-label',controller.props.actor?roles[controller.props.actor.role]+' · آزمایشی':controller.state.demo?'حالت نمایشی · داده‌های نمونه':'فضای شخصی · آزمایشی'),controller.props.actor?el('div','role-header-actions',btn('پیام‌ها',()=>controller.go('messages'),'workspace-switch','chat'),btn('تغییر حساب',controller.props.onSignOut,'workspace-switch')):btn(controller.state.demo?'فضای شخصی':'نمایش نمونه‌ها',controller.switchWorkspace,'workspace-switch')));
 
 const sheet=(id,title,content)=>h('dialog',{
   id:'civil-'+id,className:'sheet','aria-labelledby':id+'-title',
   onClick:e=>{if(e.target===e.currentTarget)controller.closeSheet(id);},
 },el('div','sheet-inner',
   el('div','sheet-head',h('h2',{id:id+'-title'},title),
     btn('',()=>controller.closeSheet(id),'icon-btn','close',{'aria-label':'بستن'})),
   content,
 ));

 const sheets=()=>h(React.Fragment,null,
   controller.sheet('menu','منوی CIVIL',el('div','sheet-links',...Object.entries(destinations).map(([id,[text,ic]])=>
     btn(text,()=>{controller.closeSheet('menu');controller.tab(id);},'sheet-link',ic,{key:id})),btn('درخواست خدمت',()=>{controller.closeSheet('menu');controller.start();},'sheet-link','plus'),btn('علاقه‌مندی‌ها',()=>{controller.closeSheet('menu');controller.go('favorites');},'sheet-link','heart'))),
   controller.sheet('location','موقعیت پروژه',el('div','sheet-links',
     btn('قشم',()=>{
       controller.commit(d=>({...d,profile:{...d.profile,city:'قشم'}}));
       controller.closeSheet('location');
     },'sheet-link','pin'),
     btn('ویرایش شهر در پروفایل',()=>{controller.closeSheet('location');controller.go('profile');},'sheet-link','user'),
   )),
 );
 return {avatar,title,field,favButton,brand,nav,header,sheet,sheets};
}

import {demoExperts} from './data/demo.js';
import {categories,experts} from './data/catalog.js';
import {readPersonal,readRole,readMode,saveSnapshot,messages as storageMessages} from './lib/storage.js';
import {desktopRoutes,mobileRoutes,sectionFor} from './presentation.js';
import {visibleOrders,perform,stageForStatus} from './lib/roles.js';
import {createUi} from './ui/primitives.js';
import {createViewBoundary} from './ui/ViewBoundary.js';
import {createShellViews} from './views/shell.js';
import {createHomeViews} from './views/home.js';
import {createSpecialistsViews} from './views/specialists.js';
import {createProjectsViews} from './views/projects.js';
import {createMarketViews} from './views/market.js';
import {createAccountViews} from './views/account.js';
import {createRolesViews} from './views/roles.js';

export function createApp(React){
 const ui=createUi(React),{h,el}=ui;
 const ViewBoundary=createViewBoundary(React);
 const ViewContent=({renderView})=>renderView();
 const newDraft=(category='',expert='',kind='service')=>({kind,projectName:'',category,address:'',date:'',budget:'',description:'',expert,photo:''});
 class App extends React.Component{
 constructor(p){
   super(p);
   this.storage={getItem:key=>window.localStorage.getItem(key),setItem:(key,value)=>window.localStorage.setItem(key,value)};
   const demo=p.actor?true:readMode(this.storage);
   this.personalSnapshot=readPersonal(this.storage,p.actor,demo);
   this.roleSnapshot=p.actor?readRole(this.storage):null;
   this.state={demo,roleData:this.roleSnapshot?.data??null,roleForm:{text:'',amount:'',expert:'',rating:'5'},thread:'',orderFilter:'all',caseQuery:'',data:this.personalSnapshot.data,page:'home',direction:'forward',history:[],query:'',category:'all',sort:'rating',expert:'ali',step:0,draft:newDraft(),order:'',chat:'ali',msg:'',marketQuery:'',marketFilter:'all',area:'150',low:'',high:'',estimateResult:null,aiQuestion:'',aiReply:'',rating:5,review:'',toast:'',storageError:this.personalSnapshot.issue||this.roleSnapshot?.issue||null};
   Object.assign(this,
      createShellViews(this,React,ui),
      createHomeViews(this,React,ui),
      createSpecialistsViews(this,React,ui),
      createProjectsViews(this,React,ui),
      createMarketViews(this,React,ui),
      createAccountViews(this,React,ui),
      createRolesViews(this,React,ui));
 }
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
 storageFailure=issue=>{this.setState({storageError:issue});this.notify(storageMessages[issue]||storageMessages.write);return false;};
 commit=(fn)=>{
   let next;
   try{next=fn(this.personalSnapshot.data);}catch{return this.storageFailure('invalid');}
   const result=saveSnapshot(this.storage,this.personalSnapshot,next);
   this.personalSnapshot=result.snapshot;
   if(!result.ok)return this.storageFailure(result.issue);
   this.setState({data:next,storageError:this.roleSnapshot?.issue||null});
   return true;
 };
 switchWorkspace=()=>{
   const demo=!this.state.demo;
   try{this.storage.setItem('civil.workspace.mode',demo?'demo':'clean');}catch{return this.storageFailure('write');}
   this.personalSnapshot=readPersonal(this.storage,null,demo);
   this.setState({demo,storageError:this.personalSnapshot.issue,data:this.personalSnapshot.data,page:'home',history:[],orderFilter:'all',caseQuery:'',query:'',category:'all',step:0,draft:newDraft(),order:'',chat:'ali',msg:'',review:'',toast:''},this.afterNavigation);
 };
 get roster(){return this.props.actor||this.state.demo?demoExperts:experts}
 get activeOrders(){return this.props.actor?visibleOrders(this.props.actor,this.state.roleData).map(o=>({...o,stage:stageForStatus(o.status)})):this.state.data.orders}
 saveRole=next=>{
   const result=saveSnapshot(this.storage,this.roleSnapshot,next);
   this.roleSnapshot=result.snapshot;
   if(!result.ok)return this.storageFailure(result.issue);
   this.setState({roleData:next,storageError:this.personalSnapshot.issue||null});
   return true;
 };
 roleAction=(id,action)=>{try{const f=this.state.roleForm;if(this.saveRole(perform(this.state.roleData,this.props.actor,id,action,f))){this.setState({roleForm:{text:'',amount:'',expert:'',rating:'5'}});this.notify('عملیات آزمایشی ثبت شد.');}}catch(e){this.notify(e.message)}};
 setRoleField=(key,value)=>this.setState(s=>({roleForm:{...s.roleForm,[key]:value}}));
 openCase=id=>this.go('tracking',{order:id,roleForm:{text:'',amount:'',expert:'',rating:'5'}});
 favorite=id=>this.commit(d=>({...d,favorites:d.favorites.includes(id)?d.favorites.filter(x=>x!==id):[...d.favorites,id]}));
 cart=(id,delta)=>this.commit(d=>{let cart={...d.cart};cart[id]=Math.max(0,(cart[id]||0)+delta);if(!cart[id])delete cart[id];return {...d,cart}});
 start=(category='',expert='',kind='service')=>this.go('request',{draft:newDraft(category,expert,kind),step:0});
 update=(key,value)=>this.setState(s=>({draft:{...s.draft,[key]:value}}));
 searchExperts=(category='all',query='')=>this.go('experts',{category,query});
 chooseCategory=id=>id==='estimate'?this.go('estimate'):id==='material'?this.go('market'):id==='special'?this.searchExperts():this.searchExperts(id);
 getExpert=id=>this.roster.find(e=>e.id===id)||experts[0];
 changeOrder=(id,fn)=>this.commit(d=>({...d,orders:d.orders.map(o=>o.id===id?fn(o):o)}));
 contactExpert=id=>{const actor=this.props.actor;if(actor.role==='client')this.go('conversation',{thread:actor.id+':'+id,msg:''});else this.go('messages');};
 render(){
   const s=this.state;
   const views={
     home:this.home,categories:this.categoryPage,experts:this.expertsPage,expert:this.expertPage,
     request:this.request,orders:this.orders,tracking:this.tracking,market:this.market,cart:this.cartPage,
     favorites:this.favorites,messages:this.messages,conversation:this.conversation,profile:this.profile,
     ai:this.ai,estimate:this.estimatePage,management:this.management,
   };
   return el('div','app-shell',
     h('a',{className:'skip-link',href:'#civil-main'},'رفتن به محتوا'),
     this.header(),
     h('main',{id:'civil-main',className:'main-content page-'+s.page,tabIndex:-1},
       s.storageError&&h('div',{className:'storage-notice',role:'alert'},storageMessages[s.storageError]||storageMessages.write),
       h('div',{key:s.page,className:'view view-'+s.direction},h(ViewBoundary,{onReset:()=>this.tab('home')},h(ViewContent,{renderView:views[s.page]||this.home}))),
     ),
     el('footer','site-footer',el('span','','CIVIL'),el('small','','نسخهٔ آزمایشی · داده‌های نمونه و ذخیرهٔ محلی')),
     this.nav(mobileRoutes,'bottom-nav','منوی موبایل'),
     this.sheets(),
     s.toast&&h('div',{className:'toast',role:'status'},s.toast),
   );
 }
 }return App}

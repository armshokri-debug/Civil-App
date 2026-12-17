import {fa} from '../data/catalog.js';
import {queueFilters} from '../lib/project-queue.js';
const titles={all:'همه',project:'پروژه‌ها',service:'درخواست‌ها',active:'در جریان',action:'اقدام‌های من',done:'تحویل‌شده',cancelled:'لغوشده'};
export function caseQueueControls(React,ui,{queue,actor,query,filter,onQuery,onFilter,cloud=false}){
 const {h,el,btn}=ui;
 const stats=['all','active',...(actor?['action']:[]),'done'];
 return el('section','case-queue-controls',
  el('div','case-queue-metrics',...stats.map(k=>h('div',{key:k,className:'case-queue-metric'},el('small','muted',k==='all'?'کل پرونده‌ها':titles[k]),el('strong','',fa(queue.counts[k]))))),
  h('label',{className:'field'},el('span','field-label','جستجوی پروژه‌ها'),h('input',{type:'search',value:query??'',maxLength:120,placeholder:'عنوان، شناسه، خدمت یا محل اجرا','aria-label':'جستجوی پروژه‌ها',onChange:e=>onQuery(e.target.value)})),
  h('div',{className:'chips order-filters case-queue-filters','aria-label':'فیلتر پرونده‌ها'},...queueFilters.filter(k=>k!=='action'||actor).map(k=>btn(cloud&&k==='project'?'فقط پروژه‌ها':cloud&&k==='service'?'فقط درخواست‌ها':titles[k],()=>onFilter(k),filter===k?'chip active':'chip',undefined,{key:k,'aria-pressed':filter===k}))),
  h('div',{className:'case-queue-results'},h('small',{'aria-live':'polite',className:'muted'},fa(queue.visible.length)+' از '+fa(queue.counts.all)+' پرونده'),(query||filter!=='all')&&btn('پاک کردن فیلترها',()=>{onQuery('');onFilter('all');},'secondary')));
}

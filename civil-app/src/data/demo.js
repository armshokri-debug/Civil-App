// Fictional two-month showcase. Existing photos are illustrative, not evidence of work.
import {experts} from './catalog.js';
const people=[
['آرش نادری','مهندس عمران','contract','brick'],['نیلوفر احمدی','معمار داخلی','renovate','cabinet'],['مهدی رستمی','تکنسین سرمایش','ac','repair'],['سارا کاظمی','مهندس تأسیسات','plumbing','ac'],['امیر یزدانی','برقکار ساختمان','electric','repair'],['فرهاد کریمی','نصاب درب و پنجره','door','renovate'],['مریم نیک‌پور','طراح کابینت','cabinet','renovate'],['رضا هاشمی','استادکار بنایی','brick','contract'],['پیمان شریفی','نقاش ساختمان','paint','repair'],['کیان صالحی','مجری سنگ و سرامیک','tile','renovate']];
export const demoExperts=[...experts,...people.map(([name,job,...tags],i)=>({id:'d'+(i+6),name,job,tags,skills:[job],years:5+i,area:['قشم','درگهان','طولا'][i%3],km:2+i*.6,rating:4.5+(i%4)*.1,reviews:4+i,synthetic:true}))];
const rows=[
['ویلای ساحلی قشم','contract','ali',2,4800000000,'qeshm-villa-1200',0,'اجرای سازه و هماهنگی تأسیسات',['d6','d9','d13']],
['بازسازی آپارتمان درگهان','renovate','mohsen',2,380000000,'villa2',1,'بازسازی داخلی و تعویض کف',['d7','reza','d12']],
['بازسازی اقامتگاه جزیره','renovate','d7',3,620000000,'villa3',3,'بازسازی و تحویل فضاهای اقامتی',['d14','d15']],
['نوسازی مجتمع گلستان','contract','d6',1,920000000,'villa1',2,'بررسی نقشه و آماده‌سازی تیم اجرا',['ali','d13']],
['طراحی داخلی واحد تجاری','cabinet','d12',2,245000000,'villa2',9,'طراحی و اجرای دکوراسیون',['d7','saeed']],
['تکمیل نمای ویلای طولا','tile','d15',3,310000000,'villa3',4,'سنگ‌کاری و کنترل نهایی',['reza','d13']],
['نوسازی خانه ساحلی','renovate','mohsen',0,295000000,'villa1',6,'بازدید و تعیین دامنه کار',[]],
['بهسازی تأسیسات مجتمع','plumbing','d9',1,185000000,'qeshm-villa-640',5,'تعویض مسیرهای فرسوده',['hossein','d8']],
['سرویس کولر اقامتگاه','ac','d8',3,12000000,'work',3,'سرویس دوره‌ای و تست عملکرد',[]],
['رفع نشتی واحد مسکونی','plumbing','hossein',3,4800000,'work',1,'رفع نشتی و تست فشار',[]],
['اصلاح روشنایی ویلا','electric','d10',2,17500000,'socket',0,'تعویض تجهیزات روشنایی',[]],
['نقاشی راه‌پله مجتمع','paint','saeed',3,32000000,'paint',2,'آماده‌سازی سطح و رنگ‌آمیزی',[]],
['نصب پنجره دوجداره','door','d11',1,45000000,'villa1',4,'اندازه‌گیری و نصب پنجره',[]],
['ترمیم سرامیک آشپزخانه','tile','reza',3,8500000,'tile',6,'تعویض سرامیک آسیب‌دیده',[]],
['سرویس تابلوی برق','electric','ali',3,6500000,'socket',5,'بازرسی اتصالات و تست ایمنی',[]],
['گچ‌کاری دیوار داخلی','brick','d13',2,14000000,'block',7,'ترمیم سطح و آماده‌سازی',[]],
['پوشش نمای ساختمان','paint','d14',3,28000000,'paint',8,'پوشش مقاوم در برابر رطوبت',[]],
['نصب کابینت آشپزخانه','cabinet','d12',2,78000000,'villa2',4,'نصب کابینت و کنترل تراز',[]],
['بازرسی سیستم سرمایش','ac','d8',0,3500000,'work',9,'بازدید و پیشنهاد سرویس',[]],
['آب‌بندی سرویس بهداشتی','plumbing','hossein',3,11000000,'tile',8,'رفع نفوذ رطوبت و کنترل نهایی',[]]];
export function seedWorkspace(base){
 const orders=rows.map(([title,category,expert,stage,budget,asset,client,description,team],i)=>{
 const created=new Date(Date.UTC(2026,10,30-i*3,9)).toISOString();
 return {id:'DEMO-'+String(i+1).padStart(3,'0'),...(i<8?{kind:'project',projectName:title}:{}),title,category,expert,stage,budget:String(budget),photo:'./assets/'+asset+'.webp',clientId:'c'+String(client+1).padStart(2,'0'),client:'کارفرمای نمونه '+String(client+1).padStart(2,'0'),description,team,address:'قشم، '+['شهرک گلستان','درگهان','بلوار خلیج فارس','طولا'][client%4],created,date:new Date(Date.parse(created)+(i<8?30:5)*86400000).toISOString().slice(0,10),demo:true};});
 const reviews=Object.fromEntries(orders.filter(o=>o.stage===3).map((o,i)=>[o.id,{rating:i%3===0?4:5,text:['هماهنگی تیم و تحویل منظم بود.','کیفیت کار مناسب بود و توضیحات کامل ارائه شد.','گزارش مراحل اجرا روشن بود.'][i%3]}]));
 return {...base,orders,reviews,messages:orders.slice(0,6).map(o=>({expert:o.expert,from:'expert',text:'گزارش نمونه: '+o.description,at:o.created,demo:true})),favorites:['ali','d7','d9'],profile:{...base.profile,name:'حساب ارائه سیویل'}};
}

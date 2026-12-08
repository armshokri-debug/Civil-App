// Real browser against the disposable stack created by supabase-baseline.mjs.
import assert from 'node:assert/strict';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
export async function verifyCloudBrowser({url,key,owner,expert,other,admin,ownerPassword,otherPassword,adminPassword}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.CIVIL_LOCAL_ONLY,'1');
 assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
 process.env.VITE_CIVIL_API_URL=url;process.env.VITE_CIVIL_PUBLIC_KEY=key;
 let browser,server,p,stage='cloud-production-build';
 const faults=[],apiFailures=[];
 const mark=name=>{stage=name;console.log('CIVIL browser step: '+name);};
 try{
  // Exercise the exact compiled cloud bundle, not Vite's lazy dev optimizer.
  await build({mode:'cloud',base:'./',logLevel:'error'});
  mark('cloud-static-preview');
  server=await preview({mode:'cloud',base:'./',preview:{host:'127.0.0.1',port:4175,strictPort:true}});

  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  p=await context.newPage();p.setDefaultTimeout(15000);
  p.on('pageerror',e=>faults.push(['TypeError','ReferenceError','SyntaxError','RangeError'].includes(e.name)?e.name:'pageerror'));
  p.on('response',r=>{
   const u=new URL(r.url());
   if(r.status()>=400&&u.origin===new URL(url).origin){
    const type=u.pathname.startsWith('/auth/')?'auth':u.pathname.startsWith('/rest/')?'data':'other';
    apiFailures.push(type+':'+r.status());
   }
  });
  const button=n=>p.getByRole('button',{name:n,exact:true});
  const title='Operational browser fixture';
  const enter=async(u,pw,name)=>{
   mark('login-form-'+name);
   await p.getByLabel('ایمیل',{exact:true}).fill(u.email);
   await p.getByLabel('رمز عبور',{exact:true}).fill(pw);
   await button('ورود عملیاتی').click();
   mark('verified-workspace-'+name);
   await p.locator('.civil-cloud-main').waitFor();
   assert.equal(await p.locator('.portal-role').count(),0);
   const fit=await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1);
   assert.ok(fit,'Cloud viewport overflow');
  };
  const leave=async()=>{mark('sign-out');await button('خروج').click();await p.getByLabel('ایمیل',{exact:true}).waitFor();await p.waitForFunction(()=>!document.querySelector('.civil-cloud-main'));};
  const open=async()=>{mark('open-case');await p.getByRole('button').filter({hasText:title}).click();await p.getByRole('heading',{name:title,exact:true}).waitFor();};
  const action=async(name,value)=>{
   mark('case-action-'+name);
   await p.getByRole('combobox',{name:'اقدام',exact:true}).selectOption(name);
   if(name==='assign'){
    mark('assign-specialist-selection');
    await p.getByRole('combobox',{name:'متخصص',exact:true}).selectOption(expert.id);
   }
   if(name==='quote')await p.getByLabel('قیمت پیشنهادی (تومان)',{exact:true}).fill(value);
   if(['report','submit','rework','review'].includes(name))await p.getByRole('textbox',{name:'شرح یا یادداشت',exact:true}).fill(value);
   if(name==='review')await p.getByRole('combobox',{name:'امتیاز',exact:true}).selectOption('5');
   await button('ثبت اقدام').click();
   await p.getByRole('status').filter({hasText:'عملیات در سرور ثبت شد.'}).waitFor();
  };
  mark('load-cloud-page');
  await p.goto('http://127.0.0.1:4175/');
  await enter(owner,ownerPassword,'owner');
  mark('specialist-directory');
  await button('متخصصان').click();await p.getByRole('heading',{name:'متخصصان ساختمان',exact:true}).waitFor();
  mark('create-project-form');
  await button('ثبت درخواست').click();
  await p.getByRole('heading',{name:'ثبت پروژه یا درخواست',exact:true}).waitFor();
  mark('create-project-title');
  await p.getByRole('textbox',{name:'عنوان',exact:true}).fill(title);
  mark('create-project-category');
  await p.getByRole('combobox',{name:'دسته‌بندی',exact:true}).selectOption('electric');
  mark('create-project-description');
  await p.getByRole('textbox',{name:'شرح درخواست',exact:true}).fill('Synthetic operational UI fixture');
  mark('create-project-address');
  await p.getByRole('textbox',{name:'محل اجرا',exact:true}).fill('Synthetic location');
  mark('create-project-commit');
  await button('ثبت در سرور').click();
  await p.getByRole('status').filter({hasText:'عملیات در سرور ثبت شد.'}).waitFor();
  await leave();
  await enter(other,otherPassword,'other');
  assert.equal(await p.getByRole('button').filter({hasText:title}).count(),0);
  await leave();
  await enter(admin,adminPassword,'admin');
  await open();await action('assign');await leave();
  await enter(expert,expert.password,'expert');
  await open();await action('accept');await open();await action('quote','350');await leave();
  await enter(owner,ownerPassword,'owner-return');
  await open();await action('approve');
  const ownerMessage='Synthetic owner conversation',expertMessage='Synthetic expert conversation';
  const send=async text=>{
   mark('send-case-message');
   await p.getByRole('textbox',{name:'پیام پروژه',exact:true}).fill(text);
   await button('ارسال پیام').click();
   await p.getByRole('status').filter({hasText:'پیام در سرور ثبت شد.'}).waitFor();
   await p.locator('.civil-cloud-conversation').getByText(text,{exact:true}).waitFor();
  };
  await open();await send(ownerMessage);await leave();
  await enter(expert,expert.password,'expert-execution');
  await open();await p.locator('.civil-cloud-conversation').getByText(ownerMessage,{exact:true}).waitFor();
  await send(expertMessage);
  await action('start');await open();await action('report','Synthetic progress');
  await open();await action('submit','Synthetic first submission');await leave();
  await enter(owner,ownerPassword,'owner-rework');
  await open();await p.locator('.civil-cloud-conversation').getByText(expertMessage,{exact:true}).waitFor();
  await action('rework','Synthetic correction');await leave();
  await enter(expert,expert.password,'expert-final-delivery');
  await open();await action('submit','Synthetic final submission');await leave();
  await enter(owner,ownerPassword,'owner-final-review');
  await open();await action('confirm');await open();
  assert.equal(await button('ارسال پیام').count(),0);
  await action('review','Synthetic accepted review');await open();
  await p.getByText('Synthetic accepted review',{exact:false}).first().waitFor();
  assert.equal(await p.getByRole('combobox',{name:'اقدام',exact:true}).count(),0);
  await leave();
  await enter(other,otherPassword,'foreign-final');
  assert.equal(await p.getByRole('button').filter({hasText:title}).count(),0);
  await leave();
  mark('live-direct-message-two-contexts');
  const secondContext=await browser.newContext({viewport:{width:1024,height:768}});
  const q=await secondContext.newPage();q.setDefaultTimeout(20000);
  q.on('pageerror',()=>faults.push('second-context-pageerror'));
  const qb=n=>q.getByRole('button',{name:n,exact:true});
  await q.goto('http://127.0.0.1:4175/');
  await q.getByLabel('ایمیل',{exact:true}).fill(expert.email);
  await q.getByLabel('رمز عبور',{exact:true}).fill(expert.password);
  await qb('ورود عملیاتی').click();
  await q.locator('.civil-cloud-main').waitFor();
  await qb('پیام‌ها').click();
  await q.getByRole('heading',{name:'پیام‌های خصوصی',exact:true}).waitFor();
  await enter(owner,ownerPassword,'owner-live-direct');
  await button('پیام‌ها').click();
  await p.getByRole('heading',{name:'پیام‌های خصوصی',exact:true}).waitFor();
  await Promise.all([p.locator('[data-civil-live=live]').waitFor(),q.locator('[data-civil-live=live]').waitFor()]);
  await p.getByRole('combobox',{name:'شروع گفت‌وگو',exact:true}).selectOption(expert.id);
  const directText='Synthetic live private owner message',reply='Synthetic live private expert reply';
  await p.getByRole('textbox',{name:'پیام خصوصی',exact:true}).fill(directText);
  await button('ارسال پیام خصوصی').click();
  await p.locator('.civil-cloud-conversation').getByText(directText,{exact:true}).waitFor();
  // No reload or manual refresh: the other browser must observe the insert.
  await q.getByRole('button').filter({hasText:directText}).click();
  await q.getByRole('textbox',{name:'پیام خصوصی',exact:true}).fill(reply);
  await qb('ارسال پیام خصوصی').click();
  await p.locator('.civil-cloud-conversation').getByText(reply,{exact:true}).waitFor();
  await secondContext.close();
  await leave();
  await enter(admin,adminPassword,'admin-direct-readonly');
  await button('پیام‌ها').click();
  await p.getByRole('button').filter({hasText:reply}).click();
  await p.locator('.civil-cloud-conversation').getByText(reply,{exact:true}).waitFor();
  assert.equal(await button('ارسال پیام خصوصی').count(),0);
  await leave();
  await enter(other,otherPassword,'foreign-direct');
  await button('پیام‌ها').click();
  await p.getByRole('heading',{name:'پیام‌های خصوصی',exact:true}).waitFor();
  assert.equal(await p.getByText(reply,{exact:true}).count(),0);
  assert.equal(await p.getByText(directText,{exact:true}).count(),0);
  await leave();
  console.log('PASS CIVIL live private conversation across independent browsers, admin read-only and foreign isolation');
  // Verify final authoritative state independently from what the UI displays.
  const final=(await owner.repo.listCases()).find(o=>o.title===title);
  assert.equal(final?.status,'done');assert.equal(final.review.rating,5);
  assert.equal(final.review.text,'Synthetic accepted review');
  const history=await owner.repo.listEvents(final.id);
  assert.deepEqual(history.map(e=>e.action),['create','assign','accept','quote','approve','start','report','submit','rework','submit','confirm','review']);
  const messages=await owner.repo.listCaseMessages(final.id);
  assert.deepEqual(messages.map(m=>m.body).sort(),[ownerMessage,expertMessage].sort());
  // The foreign account was independently verified in a fresh browser session above.
  assert.deepEqual(faults,[]);
  await context.close();
  console.log('PASS CIVIL real browser full project lifecycle, private case conversation, rework, final delivery, rating and foreign isolation');
 }catch(e){
  // Never publish form values, URLs, tokens, response bodies, stack traces
  // or raw Playwright error text. Only fixed stage names and safe UI state.
  let ui='unavailable';
  if(p)try{ui=await p.evaluate(()=>{
   if(document.querySelector('.civil-cloud-main'))return 'workspace';
   if(document.querySelector('input[name=email]'))return 'login-form';
   if(document.querySelector('.civil-cloud-login'))return 'access-blocked-or-loading';
   if(document.querySelector('.portal-login'))return 'unexpected-demo';
   if(document.querySelector('[role=alert]'))return 'configuration-alert';
   return 'no-portal';
  });}catch{}
  console.error('CIVIL browser failure: step='+stage+' type='+(['TimeoutError','AssertionError','TypeError','SyntaxError','ReferenceError'].includes(e?.name)?e.name:'error')+' ui='+ui+' pageErrors='+faults.join(',')+' apiFailures='+apiFailures.join(','));
  throw e;
 }finally{
  if(browser)await browser.close();
  if(server)await new Promise((resolve,reject)=>server.httpServer.close(err=>err?reject(err):resolve()));
  delete process.env.VITE_CIVIL_API_URL;delete process.env.VITE_CIVIL_PUBLIC_KEY;
 }
}

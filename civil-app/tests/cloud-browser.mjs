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
  await open();await action('approve');await leave();
  assert.deepEqual(faults,[]);
  await context.close();
  console.log('PASS CIVIL real browser client creation, foreign isolation, admin assignment, expert acceptance/quote and client approval');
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

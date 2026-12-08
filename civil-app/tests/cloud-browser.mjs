// Real browser against the disposable stack created by supabase-baseline.mjs.
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';
export async function verifyCloudBrowser({url,key,owner,expert,other,admin,ownerPassword,otherPassword,adminPassword}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal(process.env.CIVIL_LOCAL_ONLY,'1');
 assert.ok(['127.0.0.1','localhost'].includes(new URL(url).hostname));
 process.env.VITE_CIVIL_API_URL=url;process.env.VITE_CIVIL_PUBLIC_KEY=key;
 const server=await createServer({mode:'cloud',server:{host:'127.0.0.1',port:4175,strictPort:true}});
 let browser;
 try{
  await server.listen();
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const p=await context.newPage();p.setDefaultTimeout(15000);
  const faults=[];p.on('pageerror',()=>faults.push('pageerror'));
  const button=n=>p.getByRole('button',{name:n,exact:true});
  const title='Operational browser fixture';
  const enter=async(u,pw)=>{
   await p.getByLabel('ایمیل',{exact:true}).fill(u.email);
   await p.getByLabel('رمز عبور',{exact:true}).fill(pw);
   await button('ورود عملیاتی').click();
   await p.locator('.civil-cloud-main').waitFor();
   assert.equal(await p.locator('.portal-role').count(),0);
   const fit=await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1);
   assert.ok(fit,'Cloud viewport overflow');
  };
  const leave=async()=>{await button('خروج').click();await p.getByLabel('ایمیل',{exact:true}).waitFor();await p.waitForFunction(()=>!document.querySelector('.civil-cloud-main'));};
  const open=async()=>{await p.getByRole('button').filter({hasText:title}).click();await p.getByRole('heading',{name:title,exact:true}).waitFor();};
  const action=async(name,value)=>{
   await p.getByLabel('اقدام',{exact:true}).selectOption(name);
   if(name==='assign')await p.getByLabel('متخصص',{exact:true}).selectOption(expert.id);
   if(name==='quote')await p.getByLabel('قیمت پیشنهادی (تومان)',{exact:true}).fill(value);
   await button('ثبت اقدام').click();
   await p.getByRole('status').filter({hasText:'عملیات در سرور ثبت شد.'}).waitFor();
  };
  await p.goto('http://127.0.0.1:4175/');
  await enter(owner,ownerPassword);
  await button('متخصصان').click();await p.getByRole('heading',{name:'متخصصان ساختمان',exact:true}).waitFor();
  await button('ثبت درخواست').click();
  await p.getByLabel('عنوان',{exact:true}).fill(title);
  await p.getByLabel('دسته‌بندی',{exact:true}).selectOption('electric');
  await p.getByLabel('شرح درخواست',{exact:true}).fill('Synthetic operational UI fixture');
  await p.getByLabel('محل اجرا',{exact:true}).fill('Synthetic location');
  await button('ثبت در سرور').click();
  await p.getByRole('status').filter({hasText:'عملیات در سرور ثبت شد.'}).waitFor();
  await leave();
  await enter(other,otherPassword);
  assert.equal(await p.getByRole('button').filter({hasText:title}).count(),0);
  await leave();
  await enter(admin,adminPassword);
  await open();await action('assign');await leave();
  await enter(expert,expert.password);
  await open();await action('accept');await open();await action('quote','350');await leave();
  await enter(owner,ownerPassword);
  await open();await action('approve');await leave();
  assert.deepEqual(faults,[]);
  await context.close();
  console.log('PASS CIVIL real browser client creation, foreign isolation, admin assignment, expert acceptance/quote and client approval');
 }finally{if(browser)await browser.close();await server.close();delete process.env.VITE_CIVIL_API_URL;delete process.env.VITE_CIVIL_PUBLIC_KEY;}
}

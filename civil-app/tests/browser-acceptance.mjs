import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { spawn } from 'node:child_process';
const port = 4173;
const base = 'http://127.0.0.1:'+port;
const server = spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'inherit'});
async function ready() {
  for (let i=0;i<80;i++) {
    try { if ((await fetch(base)).ok) return; } catch {}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw Error('Preview server unavailable');
}
async function fit(page, context) {
  const size=await page.evaluate(()=>({window:innerWidth,document:document.documentElement.scrollWidth}));
  assert.ok(size.document<=size.window+1,context+' horizontal overflow: '+JSON.stringify(size));
}
async function check(browserType,name) {
  const browser=await browserType.launch({headless:true});
  try {
    for(const width of [320,375,430,768,1280]){
      const context=await browser.newContext({viewport:{width,height:width>700?900:812},deviceScaleFactor:width>700?1:2,isMobile:width<700,hasTouch:width<700});
      const p=await context.newPage();
      const errors=[];
      p.on('pageerror',e=>errors.push(String(e)));
      await p.goto(base,{waitUntil:'networkidle'});
      await p.getByText('سیویل قشم',{exact:true}).filter({visible:true}).waitFor();
      const font=await p.evaluate(async()=>{
        const loaded=await document.fonts.load('700 16px Vazirmatn','سیویل قشم');
        await document.fonts.ready;
        return {available:loaded.length>0&&loaded.every(f=>f.status==='loaded'),family:getComputedStyle(document.body).fontFamily};
      });
      assert.ok(font.available&&font.family.includes('Vazirmatn'),name+' Persian font unavailable');
      const layout=await p.locator('.expert-strip').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length);
      assert.equal(layout,3,name+' featured specialists must remain 3 columns');
      assert.equal(await p.locator('.service-grid .service-tile').count(),8);
      assert.equal(await p.locator('.bottom-nav button').count(),5);
      assert.ok(await p.locator('.hero-photo img').evaluateAll(async images=>{await Promise.all(images.map(i=>i.decode()));return images.every(i=>i.naturalWidth>0)}));
      await fit(p,name+' home '+width);
      await p.getByRole('button',{name:'متخصصان',exact:true}).click();
      await p.getByRole('heading',{name:'متخصصان ساختمان'}).waitFor();
      assert.equal(await p.locator('.expert-card').count(),5);
      await p.getByRole('button',{name:'برقکاری',exact:true}).click();
      assert.equal(await p.locator('.expert-card').count(),2);
      await p.getByRole('textbox',{name:'جستجوی متخصص'}).fill('علی');
      assert.equal(await p.locator('.expert-card').count(),1);
      await fit(p,name+' specialists '+width);
      await p.locator('.expert-main').first().click();
      await p.getByRole('heading',{name:'پروفایل متخصص'}).waitFor();
      await fit(p,name+' expert '+width);
      await p.getByRole('button',{name:'درخواست همکاری'}).click();
      await p.getByRole('heading',{name:'ثبت درخواست',exact:true}).waitFor();
      await p.getByLabel('خدمت انتخاب‌شده').selectOption('electric');
      await p.getByLabel('آدرس محل خدمت').fill('قشم، آدرس آزمایشی');
      await p.getByLabel('شرح درخواست').fill('نصب چند پریز جدید برای آزمایش');
      await fit(p,name+' request '+width);
      await p.getByRole('button',{name:'ادامه',exact:true}).click();
      await p.getByRole('radio',{name:/علی رضایی/}).check();
      await p.getByRole('button',{name:'ادامه',exact:true}).click();
      await p.getByRole('button',{name:'ثبت نهایی درخواست',exact:true}).click();
      await p.getByRole('heading',{name:'پیگیری درخواست'}).waitFor();
      await fit(p,name+' tracking '+width);
      await p.getByRole('button',{name:'خانه',exact:true}).click();
      await p.getByRole('button',{name:'بازار مصالح',exact:true}).click();
      await p.getByRole('heading',{name:'بازار مصالح',exact:true}).waitFor();
      assert.equal(await p.locator('.product-card').count(),6);
      await p.getByRole('button',{name:'افزودن به سبد'}).first().click();
      await fit(p,name+' market '+width);
      await p.getByRole('button',{name:'پروفایل',exact:true}).click();
      await p.getByRole('button',{name:'سفارش‌ها',exact:true}).click();
      assert.equal(await p.locator('.order-card').count(),1);
      await p.reload({waitUntil:'networkidle'});
      const persisted=await p.evaluate(()=>JSON.parse(localStorage.getItem('civil.demo.v1')));
      assert.equal(persisted.orders.length,1);
      assert.equal(persisted.cart.cement,1);
      assert.deepEqual(errors,[]);
      console.log('PASS '+name+' '+width+'px — font, responsive layout, discovery, request, marketplace and persistence');
      await context.close();
    }
  } finally { await browser.close(); }
}
try {
  await ready();
  await check(chromium,'Chromium');
  await check(webkit,'WebKit');
} finally { server.kill('SIGTERM'); }

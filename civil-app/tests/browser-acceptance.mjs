import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { spawn } from 'node:child_process';

const live = process.env.CIVIL_TEST_URL;
const base = live || 'http://127.0.0.1:4173';
const captures = process.env.CIVIL_SCREENSHOTS;
const browsers = [chromium, webkit].filter(browser => !process.env.CIVIL_BROWSER || browser.name() === process.env.CIVIL_BROWSER);
assert.ok(browsers.length, 'Unknown CIVIL_BROWSER');
const widths = [320, 375, 390, 430, 768, 1024, 1280, 1440];
const names = {390: 'Mobile', 768: 'Tablet', 1440: 'Desktop'};
const server = live ? null : spawn(process.execPath, [
  'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort',
], {stdio: 'inherit'});

async function ready() {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { if ((await fetch(base)).ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw Error('CIVIL unavailable at ' + base);
}

async function fit(page, context) {
  const size = await page.evaluate(() => ({
    layout: document.documentElement.clientWidth, content: document.documentElement.scrollWidth,
  }));
  assert.ok(size.content <= size.layout + 1, context + ' horizontal overflow: ' + JSON.stringify(size));
}

// Lazy images outside the viewport may never start loading during decode().
// Force loading in this test only, and bound every decode with a useful error.
async function verifyPhotos(locator) {
  return locator.evaluateAll(async images => Promise.all(images.map(async im => {
    im.loading = 'eager';
    let timer;
    try {
      await Promise.race([
        im.decode(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('Image decode timeout: ' + im.src)), 12000);
        }),
      ]);
      return {src: im.currentSrc, width: im.naturalWidth, height: im.naturalHeight};
    } finally { clearTimeout(timer); }
  })));
}

async function check(browserType) {
  const name = browserType.name();
  const executablePath = name === 'chromium' ? process.env.CIVIL_CHROMIUM_PATH : undefined;
  const browser = await browserType.launch({headless: true, executablePath});
  try {
    for (const width of widths) {
      console.log('START '+name+' '+width+'px');
      const tablet = width === 768 || width === 1024;
      const mobile = width < 600;
      const context = await browser.newContext({
        viewport: {width, height: mobile ? 844 : width === 1024 ? 768 : width === 768 ? 1024 : 1000},
        deviceScaleFactor: mobile || tablet ? 2 : 1,
        isMobile: mobile, hasTouch: mobile || tablet,
        reducedMotion: width === 320 ? 'reduce' : 'no-preference',
      });
      const p = await context.newPage();
      p.setDefaultTimeout(7500);
      const errors = [];
      p.on('pageerror', error => errors.push(String(error)));
      p.on('response', response => { if (response.status() >= 400) errors.push(response.url()+' '+response.status()); });
      const visibleButton = (text, scope = p) => scope.getByRole('button', {name: text, exact: true});
      const heading = text => p.getByRole('heading', {name: text, exact: true}).first();
      const nav = p.getByRole('navigation', {name: width >= 980 ? 'منوی دسکتاپ' : 'منوی موبایل'});
      const profile = () => width >= 980 ? visibleButton('حساب کاربری').click() : visibleButton('پروفایل', nav).click();
      const home = () => visibleButton('خانه', nav).click();
      const route=async label=>{if(width>=600){await visibleButton(label,p.getByRole('navigation',{name:'منوی دسکتاپ'})).click();}else if(['خانه','پروژه‌ها','متخصصان','پیام‌ها','پروفایل'].includes(label)){await visibleButton(label,p.getByRole('navigation',{name:'منوی موبایل'})).click();}else{await visibleButton('منوی بیشتر').click();await visibleButton(label,p.getByRole('dialog',{name:'منوی CIVIL'})).click();}};
      const fitView = view => fit(p, name+' '+width+' '+view);
      const screenshot = async suffix => {
        if (captures && names[width] && name === 'chromium') {
          await p.screenshot({
            path: join(captures, 'CIVIL-'+names[width]+suffix+'.png'), fullPage:true, animations: 'disabled',
          });
        }
      };
      await p.goto(base, {waitUntil:'networkidle'});
      await p.getByRole('heading',{name:'ورود به سیویل'}).waitFor();
      await fitView('minimal login');
      await screenshot('-Login');
      assert.equal(await p.locator('.portal-role').count(),3);
      assert.equal(await p.locator('.portal-login-form h1').count(),1);
      if(width===390||width===1440){
        const navigateRoute=route;
        const login=async(role,id)=>{
          await p.getByRole('button',{name:role,exact:true}).click();
          await p.getByLabel('حساب نمونه').selectOption(id);
          await p.getByRole('button',{name:'ورود آزمایشی'}).click();
          await p.locator('.role-summary').waitFor();
          await heading(/مدیریت هوشمند/).waitFor();
          assert.equal(await p.locator('.site-header').count(),1);
          await fitView(role+' unified home');
          await screenshot('-'+id+'-Home');
          assert.equal(await p.locator('.service-grid .service-tile').count(),6);
          for(const [route,title] of [['خدمات','دسته‌بندی خدمات'],['متخصصان','متخصصان ساختمان'],['بازار مصالح','بازار مصالح']]){
            await navigateRoute(route);await heading(title).waitFor();await fitView(role+' '+route);
          }
          await route('خانه');
          await p.locator('.service-grid').getByRole('button',{name:'برآورد هزینه',exact:true}).click();
          await heading('برآورد هزینه').waitFor();
          await route('خانه');
          await p.locator('.assistant-entry').click();
          await heading('دستیار پروژه').waitFor();
          await route('خانه');
        };
        const leave=()=>p.getByRole('button',{name:'تغییر حساب',exact:true}).click();
        const click=label=>p.getByRole('button',{name:label,exact:true}).click();
        const openOrders=()=>route('پروژه‌ها');
        const openCase=async()=>{await openOrders();await p.locator('.order-card').filter({hasText:'گردش کار آزمایشی'}).click();};
        await login('مشتری','c01');await fitView('client unified home');
        await p.locator('.hero').getByRole('button',{name:'ثبت پروژه',exact:true}).click();
        await p.getByLabel('نام پروژه').fill('گردش کار آزمایشی');
        await p.getByLabel('خدمت انتخاب‌شده').selectOption('electric');
        await p.getByLabel('آدرس محل خدمت').fill('قشم، محل نمونه');
        await p.getByLabel('شرح درخواست').fill('بررسی و نصب تجهیزات روشنایی نمونه');
        await click('ادامه');await click('ادامه');await click('ثبت نهایی پروژه');
        await p.getByRole('heading',{name:'گردش کار آزمایشی',exact:true}).waitFor();
        await leave();await login('مشتری','c02');await openOrders();
        assert.equal(await p.locator('.order-card').filter({hasText:'گردش کار آزمایشی'}).count(),0);
        await leave();await login('مدیر سیویل','owner-demo');await click('مدیریت سیویل');await heading('مدیریت سیویل').waitFor();
        await openOrders();await p.getByLabel('جستجوی پروژه‌ها',{exact:true}).fill('گردش کار آزمایشی');
        await p.locator('.order-filters').getByRole('button',{name:'اقدام‌های من',exact:true}).click();
        assert.equal(await p.locator('.order-card').count(),1);
        await p.getByLabel('جستجوی پروژه‌ها',{exact:true}).fill('no-match-fixture');
        assert.equal(await p.locator('.order-card').count(),0);
        await click('پاک کردن فیلترها');await fitView('project work queue');await openCase();
        await p.getByLabel('متخصص مسئول').selectOption('d10');await click('تخصیص متخصص');
        await leave();await login('متخصص','d10');
        await p.locator('.role-header-actions').getByRole('button',{name:'پیام‌ها',exact:true}).click();
        await heading('پیام‌ها').waitFor();await p.getByText('سلام، برای تعویض روشنایی واحد نیاز به راهنمایی دارم.',{exact:true}).waitFor();
        await p.locator('.message-list').filter({hasText:'سلام، برای تعویض روشنایی واحد'}).click();
        await p.getByRole('textbox',{name:'پیام'}).fill('پاسخ آزمایشی متخصص');await visibleButton('ارسال نمایشی').click();
        await p.locator('.bubble.mine').filter({hasText:'پاسخ آزمایشی متخصص'}).waitFor();
        await openCase();await click('پذیرش کار');await p.getByLabel('قیمت پیشنهادی (تومان)').fill('500000');await click('ارسال پیشنهاد قیمت');
        await leave();await login('مشتری','c02');await p.locator('.role-header-actions').getByRole('button',{name:'پیام‌ها',exact:true}).click();
        await p.getByText('پاسخ آزمایشی متخصص',{exact:true}).waitFor();await leave();
        await login('مشتری','c01');await openCase();await click('تأیید قیمت');
        await leave();await login('متخصص','d10');await openCase();await click('شروع اجرا');
        await p.getByLabel('متن گزارش یا پیام').fill('گزارش پایان کار آزمایشی');await click('ارسال گزارش پایان کار');
        await leave();await login('مشتری','c01');await openCase();await click('تأیید تحویل');await click('ثبت امتیاز');
        await p.getByRole('heading',{name:'نظر مشتری',exact:true}).waitFor();await fitView('completed unified case');
        await leave();
      }
      await p.getByRole('button',{name:'نمایش عمومی نسخه آزمایشی'}).click();
      await heading(/مدیریت هوشمند/).waitFor();
      assert.equal(await p.locator('.project-card').count(),3);
      assert.match(await p.locator('.workspace-label').innerText(),/نمایشی/);
      const header=p.locator('.site-header');
      const spacing=await p.locator(width>=600?'.site-header .desktop-nav':'.bottom-nav').evaluate(nav=>{const h=document.querySelector('.site-header');const box=h.getBoundingClientRect(),n=nav.getBoundingClientRect(),bar=h.querySelector('.workspace-bar').getBoundingClientRect();const buttons=[...nav.querySelectorAll('button')].filter(e=>e.getBoundingClientRect().width>0).map(e=>e.getBoundingClientRect());return {top:n.top-box.top,bottom:bar.top-n.bottom,heights:buttons.map(x=>x.height),gap:parseFloat(getComputedStyle(nav).columnGap)};});
      if(width>=600)assert.ok(spacing.top>=8&&spacing.bottom>=5&&spacing.gap>=4,'Header spacing '+JSON.stringify(spacing));
      else assert.ok(spacing.gap>=3,'Mobile bottom navigation spacing');
      assert.ok(spacing.heights.every(h=>h>=44&&Math.abs(h-spacing.heights[0])<1),'Navigation touch targets');
      await fitView('showcase home');
      const galleryAssets=await p.evaluate(async()=>Promise.all(['gallery-villa','gallery-residence','gallery-courtyard'].map(async name=>{const im=new Image();im.src='./assets/'+name+'.webp';await im.decode();return {name,width:im.naturalWidth,height:im.naturalHeight};})));
      assert.ok(galleryAssets.every(im=>im.width>=1200&&im.height>=600),'Gallery high-resolution source: '+JSON.stringify(galleryAssets));
      assert.equal(await p.locator('.hero-sculpture').count(),1);
      assert.equal(await p.locator('.assistant-entry').count(),1);
      await screenshot('-Showcase');
      await p.evaluate(()=>window.scrollTo(0,500));
      assert.ok(Math.abs((await header.boundingBox()).y)<2,'header must remain sticky');
      await route('پروژه‌ها');
      assert.equal(await p.locator('.order-card').count(),20);
      await p.locator('.order-filters').getByRole('button',{name:'پروژه‌ها',exact:true}).click();
      assert.equal(await p.locator('.order-card').count(),8);
      await p.locator('.order-card').first().click();
      await heading('پیگیری پروژه').waitFor();
      assert.ok(await p.locator('.case-team .team-member').count()>=2);
      await fitView('demo case');
      await screenshot('-Case');
      await route('متخصصان');
      assert.equal(await p.locator('.expert-card').count(),15);
      const portraits=await verifyPhotos(p.locator('.expert-card img.avatar'));
      assert.equal(portraits.length,15);assert.equal(new Set(portraits.map(im=>im.src)).size,15);assert.ok(portraits.every(im=>im.width>=512&&im.height>=512));
      await fitView('demo specialists');
      await visibleButton('فضای شخصی').click();
      await heading(/مدیریت هوشمند/).waitFor();
      assert.equal(await p.locator('.project-card').count(),0);
      await p.reload({waitUntil:'networkidle'});
      await heading(/مدیریت هوشمند/).waitFor();
      const typography = await p.evaluate(async () => {
        const font = await document.fonts.load('700 16px Vazirmatn', 'پروژه‌های ساختمانی');
        const hero = document.querySelector('.hero-photo img');
        await hero.decode();
        const source = new Image();
        source.src = hero.currentSrc;
        await source.decode();
        return {
          available: font.length > 0 && font.every(face => face.status === 'loaded'),
          family: getComputedStyle(document.body).fontFamily,
          rtl: document.documentElement.dir === 'rtl',
          image: source.naturalWidth,
          photo: hero.currentSrc,
          reduced: getComputedStyle(document.querySelector('.view')).animationName,
          timingBytes: performance.getEntriesByName(hero.currentSrc)[0]?.decodedBodySize ?? 0,
        };
      });
      assert.ok(typography.available && typography.family.includes('Vazirmatn') && typography.rtl);
      assert.ok(typography.image >= 600 && /qeshm-villa-(640|1200)\.webp$/.test(typography.photo));
      // Resource Timing may report zero for a cached image after reload.
      // Independently verify the exact selected responsive asset, without relaxing the limit.
      const imageResponse = await p.request.get(typography.photo, {headers: {'Cache-Control':'no-cache'}});
      assert.ok(imageResponse.ok(), 'Hero asset must be accessible');
      assert.match(imageResponse.headers()['content-type'] || '', /image\/webp/);
      const imageBytes = (await imageResponse.body()).length;
      assert.ok(imageBytes > 0 && imageBytes < 220_000, 'Hero image byte budget: '+imageBytes);
      await imageResponse.dispose();
      if (width === 320) assert.equal(typography.reduced, 'none');
      assert.equal(await p.locator('.service-grid .service-tile').count(),6);
      assert.equal(await p.locator('.expert-strip .expert-card').count(),3);
      await fitView('home');
      await screenshot('');
      await p.keyboard.press('Tab');
      assert.equal(await p.locator(':focus').getAttribute('href'), '#civil-main');
      await p.keyboard.press('Enter');
      assert.equal(await p.locator(':focus').getAttribute('id'), 'civil-main');
      await visibleButton('انتخاب موقعیت').click();
      await p.getByRole('dialog',{name:'موقعیت پروژه'}).waitFor();
      await p.keyboard.press('Escape');
      // Native dialog cancel/close can complete on a subsequent WebKit turn.
      // Wait for the observable closed state rather than race the key event.
      await p.getByRole('dialog',{name:'موقعیت پروژه'}).waitFor({state:'hidden'});
      assert.equal(await p.locator('#civil-location').evaluate(dialog=>dialog.open),false);
      assert.equal(await p.getByRole('dialog',{name:'موقعیت پروژه'}).count(),0);
      if (width < 980) {
        await visibleButton('منوی بیشتر').click();
        const menu = p.getByRole('dialog',{name:'منوی CIVIL'});
        await visibleButton('خدمات', menu).click();
      } else {
        await visibleButton('خدمات', nav).click();
      }
      await heading('دسته‌بندی خدمات').waitFor();
      await fitView('services');
      await visibleButton('متخصصان',nav).click();
      await heading('متخصصان ساختمان').waitFor();
      assert.equal(await p.locator('.expert-card').count(),5);
      await visibleButton('برقکاری').click();
      assert.equal(await p.locator('.expert-card').count(),2);
      await p.getByRole('textbox',{name:'جستجوی متخصص'}).fill('علی');
      assert.equal(await p.locator('.expert-card').count(),1);
      await fitView('filtered specialists');
      await p.locator('.expert-main').first().click();
      await heading('پروفایل متخصص').waitFor();
      await visibleButton('علاقه‌مندی').click();
      await fitView('specialist profile');
      await visibleButton('درخواست همکاری').click();
      await heading('ثبت درخواست').waitFor();
      await visibleButton('ادامه').click();
      await p.getByRole('status').getByText(/شرح حداقل/).waitFor();
      await p.getByLabel('خدمت انتخاب‌شده').selectOption('electric');
      await p.getByLabel('آدرس محل خدمت').fill('قشم، آدرس آزمایشی');
      await p.getByLabel('شرح درخواست').fill('نصب چند پریز جدید برای آزمایش');
      await fitView('request');
      await visibleButton('ادامه').click();
      await p.getByRole('radio',{name:/علی رضایی/}).check();
      await visibleButton('ادامه').click();
      await visibleButton('ثبت نهایی درخواست').click();
      await heading('پیگیری درخواست').waitFor();
      await visibleButton('تأیید انتخاب متخصص').click();
      assert.equal(await p.getByRole('progressbar').getAttribute('aria-valuenow'),'33');
      await fitView('tracking');
      if (width === 390 || width === 768 || width === 1440) {
        await visibleButton('چت با متخصص').click();
        await p.getByRole('textbox',{name:'پیام',exact:true}).fill('پیام تست');
        await visibleButton('ارسال نمایشی').click();
        await p.locator('.bubble.mine').filter({hasText:'پیام تست'}).waitFor();
        await fitView('messages');
      }
      await home();
      await p.locator('.hero').getByRole('button',{name:'ثبت پروژه',exact:true}).click();
      await heading('ثبت پروژه').waitFor();
      await p.getByLabel('نام پروژه').fill('ویلای آزمایشی');
      await p.getByLabel('خدمت انتخاب‌شده').selectOption('contract');
      await p.getByLabel('آدرس محل خدمت').fill('قشم');
      await p.getByLabel('شرح درخواست').fill('بررسی اجرای یک ویلای ساحلی نمونه');
      if (names[width]) {
        await p.locator('input[type=file]').setInputFiles('public/assets/villa1.webp');
        await p.getByRole('img',{name:'تصویر درخواست'}).waitFor();
      }
      await visibleButton('ادامه').click();
      await visibleButton('ادامه').click();
      await visibleButton('ثبت نهایی پروژه').click();
      await heading('پیگیری پروژه').waitFor();
      await home();
      if (names[width]) {
        const photo = p.getByRole('img',{name:'تصویر پیوست پروژه'});
        await photo.waitFor();
        assert.ok(await photo.evaluate(async image=>{await image.decode();return image.naturalWidth===208;}));
      }
      await p.locator('.service-grid').getByRole('button',{name:'تأمین مصالح',exact:true}).click();
      await heading('بازار مصالح').waitFor();
      assert.equal(await p.locator('.product-card').count(),6);
      const productPhotos=await verifyPhotos(p.locator('.product-card .product-image img'));
      assert.equal(productPhotos.length,6);assert.ok(productPhotos.every(im=>/catalog-.*\.webp$/.test(im.src)&&Math.min(im.width,im.height)>=600));
      assert.equal(new Set(productPhotos.map(im=>im.src)).size,6);
      await screenshot('-Market');
      await visibleButton('افزودن به سبد').first().click();
      await fitView('market');
      await p.getByRole('button',{name:/سبد خرید \(/}).click();
      await heading('سبد خرید').waitFor();
      await fitView('cart');
      await profile();
      await visibleButton('علاقه‌مندی‌ها').click();
      await heading('علاقه‌مندی‌ها').waitFor();
      await profile();
      await visibleButton('سفارش‌ها').click();
      assert.equal(await p.locator('.order-card').count(),2);
      await fitView('orders');
      await p.reload({waitUntil:'networkidle'});
      await heading(/مدیریت هوشمند/).waitFor();
      const persisted=await p.evaluate(()=>JSON.parse(localStorage.getItem('civil.demo.v1')));
      assert.equal(persisted.orders.length,2);
      assert.equal(persisted.orders[0].projectName,'ویلای آزمایشی');
      assert.equal(persisted.cart.cement,1);
      assert.ok(persisted.favorites.includes('ali'));
      if (names[width]) {
        assert.equal(persisted.messages.at(-1)?.text,'پیام تست');
        await screenshot('-Project');
      }
      await p.locator('.service-grid').getByRole('button',{name:'برآورد هزینه',exact:true}).click();
      await p.getByLabel('حداقل هزینه هر متر (تومان)').fill('1000');
      await p.getByLabel('حداکثر هزینه هر متر (تومان)').fill('2000');
      await visibleButton('محاسبه برآورد').click();
      await p.locator('.estimate-result').waitFor();
      await fitView('estimate');
      await home();
      await p.locator('.assistant-entry').click();
      await p.getByRole('textbox',{name:'سؤال'}).fill('هزینه ساخت');
      await visibleButton('ارسال').click();
      await p.getByText(/برای برآورد، زیربنا و نرخ معتبر/).waitFor();
      await fitView('assistant');
      assert.deepEqual(errors,[]);
      console.log('PASS '+name+' '+width+'px — layout, font, images, navigation, projects, service, catalog, storage, estimate and assistant');
      await context.close();
    }
  } finally { await browser.close(); }
}

try {
  if (captures) await mkdir(captures,{recursive:true});
  await ready();
  for (const browser of browsers) await check(browser);
} finally { server?.kill('SIGTERM'); }

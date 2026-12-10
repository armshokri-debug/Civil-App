// Trusted origin is supplied only by the CIVIL server configuration.
// Never accept redirect destinations or roles from public request metadata.
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
export function buildAuthLink(appUrl,kind,token){
  if(typeof token!=='string'||!token.trim()||token.length>2048||!['invite','verify','reset'].includes(kind))throw Error('Invalid auth link');
  const url=new URL(appUrl);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Invalid CIVIL application URL');
  url.searchParams.set(kind,token);
  return url.toString();
}
const copy={
  invite:['دعوت به سیویل','برای فعال‌سازی حساب کاربری، دعوت‌نامه را باز کنید.','پذیرش دعوت'],
  verify:['تأیید حساب سیویل','برای تأیید نشانی ایمیل خود، پیوند زیر را باز کنید.','تأیید ایمیل'],
  reset:['بازیابی رمز سیویل','اگر درخواست بازیابی رمز داده‌اید، پیوند زیر را باز کنید.','تغییر رمز عبور']
};
export function authEmail({appUrl,kind,token,name=''}) {
  if(!Object.hasOwn(copy,kind))throw Error('Invalid auth email');
  const [subject,body,button]=copy[kind];
  const href=buildAuthLink(appUrl,kind,token);
  const greeting=name?'سلام '+String(name).slice(0,120):'سلام';
  return {subject,html:`<!doctype html><html lang="fa" dir="rtl"><body style="margin:0;background:#F6EFE5;color:#103E44;font-family:Tahoma,Arial,sans-serif"><main style="max-width:520px;margin:auto;padding:28px"><div style="font-size:22px;font-weight:bold" dir="ltr">CIVIL</div><div style="background:white;padding:24px;border-radius:20px"><h1 style="font-size:22px">${escape(subject)}</h1><p>${escape(greeting)}</p><p>${escape(body)}</p><a style="display:inline-block;background:#103E44;color:white;padding:12px 20px;border-radius:10px" href="${escape(href)}">${escape(button)}</a><p style="font-size:12px">اگر این درخواست متعلق به شما نیست، این ایمیل را نادیده بگیرید.</p></div></main></body></html>`};
}

// Explicit public endpoint configuration only. No service credentials.
export function readCloudConfig(url,key){
  if(typeof url!=='string'||typeof key!=='string')throw Error('CIVIL cloud configuration required');
  const target=new URL(url);
  const local=['localhost','127.0.0.1'].includes(target.hostname);
  if(target.username||target.password||target.search||target.hash||target.pathname!=='/'||!(target.protocol==='https:'||(local&&target.protocol==='http:')))throw Error('Invalid CIVIL API origin');
  let publicKey=/^sb_publishable_[A-Za-z0-9_-]+$/.test(key);
  if(!publicKey){
    try{
      const parts=key.split('.');
      publicKey=parts.length===3&&parts.every(x=>/^[A-Za-z0-9_-]+$/.test(x))&&JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/'))).role==='anon';
    }catch{}
  }
  if(!publicKey)throw Error('Only CIVIL public client keys allowed');
  return Object.freeze({url:target.origin,key});
}

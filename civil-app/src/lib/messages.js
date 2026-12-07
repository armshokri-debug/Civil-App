import {text} from './cases.js';
// Shared message validation and author normalization. Persisted collections
// remain separated by workspace and role; never mix demo and account messages.
export function messageBody(value){
  const body=text(value);
  if(!body)throw Error('متن پیام را وارد کنید.');
  return body;
}
export function appendDirect(source,message){
  if(!message.id||source.some(m=>m.id===message.id))throw Error('شناسه پیام تکراری یا نامعتبر است.');
  return [...source,{...message,text:messageBody(message.text)}];
}
export function groupThreads(source,canRead){
  const map=new Map();
  for(const message of source){
    if(!canRead(message))continue;
    const key=message.client+':'+message.expert;
    const thread=map.get(key)||{key,client:message.client,expert:message.expert,messages:[]};
    thread.messages.push(message);map.set(key,thread);
  }
  return [...map.values()];
}
export const localMessageAuthor=m=>m.from??(m.demo?'expert':'client');
export function appendLocal(source,expert,value,at=new Date().toISOString()){
  return [...source,{expert,from:'client',text:messageBody(value),at}];
}

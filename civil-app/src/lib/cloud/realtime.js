// Events are invalidation signals only, never authoritative data.
export function observeCivilChanges(client,{onChange,onStatus=()=>{}}){
 let active=true,channel,timer;
 const signal=()=>{if(!active)return;clearTimeout(timer);timer=setTimeout(()=>{if(active)onChange();},250);};
 try{
  channel=client.channel('civil-live-'+crypto.randomUUID());
  for(const table of ['civil_cases','civil_case_messages','civil_direct_messages']){
   for(const event of table==='civil_cases'?['INSERT','UPDATE']:['INSERT']){
    channel.on('postgres_changes',{event,schema:'public',table},signal);
   }
  }
  channel.on('system',{},payload=>{
   if(!active||payload?.extension!=='postgres_changes')return;
   if(payload.status==='ok'){onStatus('live');signal();}
   if(payload.status==='error')onStatus('offline');
  });
  onStatus('connecting');
  channel.subscribe(status=>{
   if(!active)return;
   if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))onStatus('offline');
  });
 }catch{onStatus('offline');}
 return ()=>{active=false;clearTimeout(timer);if(channel)Promise.resolve(client.removeChannel(channel)).catch(()=>{});};
}

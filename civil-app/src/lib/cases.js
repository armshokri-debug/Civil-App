// Canonical case lifecycle. The legacy four-stage showcase is a projection,
// not an authority for real role-based transitions.
export const states=Object.freeze({
  requested:'در انتظار تخصیص',offered:'در انتظار پذیرش متخصص',
  accepted:'در انتظار پیشنهاد قیمت',quoted:'در انتظار تأیید مشتری',
  approved:'آماده اجرا',working:'در حال اجرا',
  submitted:'در انتظار تأیید تحویل',done:'تحویل‌شده',cancelled:'لغوشده'
});
export const stages=Object.freeze(['ثبت درخواست','انتخاب متخصص','اجرا','پایان']);
const stageMap=Object.freeze({requested:0,offered:0,accepted:1,quoted:1,approved:1,working:2,submitted:2,done:3,cancelled:0});
export const stageForStatus=s=>Object.hasOwn(stageMap,s)?stageMap[s]:0;
export const statusForStage=(stage,expert=true)=>{
  if(!Number.isInteger(stage)||stage<0||stage>3)throw Error('invalid stage');
  return stage===0?(expert?'offered':'requested'):['offered','approved','working','done'][stage];
};
const edges=Object.freeze({
  requested:{assign:'offered',cancel:'cancelled'},
  offered:{assign:'offered',accept:'accepted',decline:'requested',cancel:'cancelled'},
  accepted:{assign:'offered',quote:'quoted',cancel:'cancelled'},
  quoted:{approve:'approved',revise:'accepted',cancel:'cancelled'},
  approved:{start:'working'},
  working:{report:'working',submit:'submitted'},
  submitted:{confirm:'done',rework:'working'},
  done:{review:'done'},cancelled:{}
});
export function nextStatus(status,action){
  if(!Object.hasOwn(edges,status))throw Error('invalid case state');
  if(action==='message'&&!['done','cancelled'].includes(status))return status;
  if(!Object.hasOwn(edges[status],action))throw Error('invalid case transition');
  return edges[status][action];
}
export function legacyAdvance(order){
  // Only for the offline, four-step showcase; no actor privileges are granted.
  const status=statusForStage(order.stage,!!order.expert);
  if(status==='done')return order;
  if(status==='requested')throw Error('choose expert');
  const path=status==='offered'?['accept','quote','approve']:status==='approved'?['start']:['submit','confirm'];
  const final=path.reduce(nextStatus,status);
  return {...order,stage:stageForStatus(final)};
}
export const text=(v,max=1000)=>String(v??'').trim().slice(0,max);
export function requestCategory(category,categories){
  return categories.some(c=>c[0]===category&&!['special','material','estimate'].includes(category));
}
export function validBudget(v){
  if(v==null||v==='')return true;
  const n=Number(v);
  return Number.isSafeInteger(n)&&n>=0&&n<=1e12;
}

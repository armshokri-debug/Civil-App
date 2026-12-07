import {photoName,illustrationKinds,seedMedia} from './media.js';
export function createMedia(React){const h=React.createElement;
 const paths={
 cement:[['path',{d:'M31 23h56l6 12-4 60H29l-4-60z',fill:'#D8C6AD'}],['path',{d:'M29 36h60M34 79h49M42 54h32M44 62h28',fill:'none'}]],
 steel:[['path',{d:'M24 91 85 30M41 91 102 30M17 76 78 15',strokeWidth:9}],['path',{d:'m34 81 6 6m6-18 6 6m6-18 6 6m6-18 6 6m6-18 6 6M51 81l6 6m6-18 6 6m6-18 6 6m6-18 6 6M25 67l6 6m6-18 6 6m6-18 6 6m6-18 6 6',stroke:'#E7D7C2'}]],
 tile:[['path',{d:'M60 18 105 42 60 66 15 42Z',fill:'#B7CCC1'}],['path',{d:'M15 42v14l45 25 45-25V42M60 66v15M15 59v14l45 25 45-25V59',fill:'none'}],['path',{d:'m37 30 45 24M37 54 82 30',stroke:'#73948A'}]],
 paint:[['path',{d:'M32 36h56l-4 59H36z',fill:'#D6B6A2'}],['ellipse',{cx:60,cy:35,rx:29,ry:9,fill:'#EBCAB8'}],['path',{d:'M40 43c0-22 40-22 40 0M36 74h48M48 61h24',fill:'none'}]],
 pipe:[['path',{d:'M25 24v42a25 25 0 0 0 25 25h45V71H50a5 5 0 0 1-5-5V24Z',fill:'#B6CEC3'}],['ellipse',{cx:35,cy:24,rx:10,ry:5,fill:'#F5EEE4'}],['ellipse',{cx:95,cy:81,rx:5,ry:10,fill:'#E1E9DD'}],['path',{d:'M25 35h20M82 71v20',fill:'none'}]],
 block:[['path',{d:'M15 47 69 20l35 18-55 28z',fill:'#D6C7B4'}],['path',{d:'M15 47v35l34 18V66z',fill:'#C7B49B'}],['path',{d:'M49 66 104 38v35l-55 27z',fill:'#E7D9C6'}],['path',{d:'m31 45 15-8 12 6-15 8zm25-12 15-8 12 6-15 8z',fill:'#8C9C91'}]],
 socket:[['rect',{x:28,y:25,width:64,height:70,rx:12,fill:'#E8D9C6'}],['circle',{cx:60,cy:60,r:20,fill:'#F9F4EB'}],['path',{d:'M53 55v10M67 55v10M58 76h4',strokeWidth:4}]],
 work:[['path',{d:'M19 80h82v13H19zM25 80V67a35 35 0 0 1 70 0v13',fill:'#B9CFC0'}],['path',{d:'M52 32v36M68 32v36M38 81h44',fill:'none'}]],
 materials:[['path',{d:'M15 50 55 27l43 24-40 23z',fill:'#C4B39A'}],['path',{d:'M15 50v23l43 24V74z',fill:'#D8C7AD'}],['path',{d:'M58 74 98 51v23L58 97z',fill:'#EADBCD'}],['path',{d:'M35 37 78 61M36 62v23M77 62v23',fill:'none'}]]
 };
 const illustration=(kind,cls='',alt='')=>h('svg',{className:'material-visual '+cls,viewBox:'0 0 120 120',role:alt?'img':undefined,'aria-label':alt||undefined,'aria-hidden':alt?undefined:true,xmlns:'http://www.w3.org/2000/svg'},h('rect',{x:0,y:0,width:120,height:120,rx:16,fill:'#EFE7DB'}),h('g',{stroke:'#234C4C',strokeWidth:2.1,strokeLinejoin:'round',strokeLinecap:'round'},...(paths[kind]||paths.work).map(([tag,props],i)=>h(tag,{...props,key:i}))));
 const catalogIds=new Set(['cement','steel','tile','paint','pipe','block']);
 const photo=(id,cls='',alt='')=>catalogIds.has(id)?h('img',{className:cls,src:'./assets/catalog-'+id+'.webp',alt:alt?'تصویر نمونهٔ نوع '+alt:'',loading:'lazy',decoding:'async'}):id==='materials'?h('img',{className:cls,src:'./assets/materials.webp',alt,loading:'lazy',decoding:'async'}):illustrationKinds[id]?illustration(illustrationKinds[id],cls,alt):h('img',{className:cls,src:'./assets/'+photoName(id)+'.webp',alt,loading:'lazy',decoding:'async'});
 const orderImage=(order,cls,alt)=>{const media=seedMedia(order);return !media?null:media.kind?illustration(media.kind,cls,alt):h('img',{src:media.src,className:cls,alt,loading:'lazy',decoding:'async'});};
 return {photo,orderImage,illustration};
}

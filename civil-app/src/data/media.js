// Media for the fictional gallery. No real project is represented by these assets.
// Images are served locally. The source manifest records the original photographers.
export const gallery = {villa1:'gallery-courtyard',villa2:'gallery-residence',villa3:'gallery-villa',villa:'gallery-villa',arch:'gallery-courtyard',coast:'gallery-villa'};
export const illustrationKinds={cement:'cement',steel:'steel',tile:'tile',paint:'paint',pipe:'pipe',block:'block',socket:'socket',work:'work',materials:'materials',robot:'work'};
export const photoName=id=>gallery[id]||id;
export function seedMedia(order){
 const src=order?.photo;
 if(typeof src!=='string')return null;
 const match=src.match(/^\.\/assets\/([\w-]+)\.webp$/);
 if(!order.demo||!match)return {src};
 const id=match[1];
 if(illustrationKinds[id])return {kind:illustrationKinds[id]};
 if(gallery[id])return {src:'./assets/'+gallery[id]+'.webp'};
 return {src};
}

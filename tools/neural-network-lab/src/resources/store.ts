import { FILE_LIMITS } from '../persistence/schema.ts';
import { isImageId, isImageMediaType } from './images.ts';
import type { ImageMediaType, ImagePlacement } from './images.ts';
/** Immutable blobs are authoritative bytes. URLs and decoded handles are leases,
 * deliberately separate from the document and portable file. */
export interface ResourceAsset { readonly id:string;readonly mediaType:ImageMediaType;readonly byteLength:number;readonly sha256:string;readonly width:number;readonly height:number;readonly blob:Blob }
export const MAX_PLACED_PIXELS=32_000_000;
export function assertPlacedPixelBudget(images:readonly ImagePlacement[]|undefined,assets:readonly ResourceAsset[],limit=MAX_PLACED_PIXELS):void{
  if(!images?.length)return;
  const refs=new Set(images.map(image=>image.resourceId));let pixels=0;
  for(const asset of assets)if(refs.has(asset.id)){
    pixels+=asset.width*asset.height;
    if(pixels>limit)throw Error('Розміщені зображення разом перевищують бюджет 32 мегапікселі.');
  }
}
export function copyAssets(assets:readonly ResourceAsset[]):readonly ResourceAsset[]{
  if(assets.length>FILE_LIMITS.maxResources)throw Error('Перевищено ресурсний бюджет.');
  const ids=new Set<string>(), result:ResourceAsset[]=[];let total=0;
  for (const a of assets) {
    if(!a||!isImageId(a.id)||ids.has(a.id)||!isImageMediaType(a.mediaType)||!(a.blob instanceof Blob)||a.blob.type!==a.mediaType||a.blob.size!==a.byteLength||!Number.isSafeInteger(a.byteLength)||a.byteLength<1||a.byteLength>FILE_LIMITS.maxResourceBytes||a.width*a.height>FILE_LIMITS.maxPixels||typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/.test(a.sha256)||![a.width,a.height].every(v=>Number.isSafeInteger(v)&&v>0))throw Error('Некоректний ресурс.');
    total+=a.byteLength;if(total>FILE_LIMITS.maxTotalResourceBytes)throw Error('Перевищено ресурсний бюджет.');
    ids.add(a.id);result.push(Object.freeze({...a}));
  }
  return Object.freeze(result);
}
export function createResourceLeases(api:Pick<typeof URL,'createObjectURL'|'revokeObjectURL'>=URL){
  const leases=new Map<string,{asset:ResourceAsset;url:string;decoded?:{close():void}}>();let disposed=false;
  const release=(entry:{url:string;decoded?:{close():void}})=>{api.revokeObjectURL(entry.url);entry.decoded?.close();};
  return {
    acquire(asset:ResourceAsset,decoded?:{close():void}):string{
      if(disposed){decoded?.close();throw Error('Сховище ресурсів закрите.');}
      const old=leases.get(asset.id);if(old?.asset.blob===asset.blob){if(decoded!==old.decoded)decoded?.close();return old.url;}
      let url:string;
      try{url=api.createObjectURL(asset.blob);}catch(error){if(decoded!==old?.decoded)decoded?.close();throw error;}
      leases.set(asset.id,{asset,url,decoded});
      if(old){if(old.decoded===decoded)api.revokeObjectURL(old.url);else release(old);}
      return url;
    },
    retain(assets:readonly ResourceAsset[]){
      const retained=new Map(assets.map(a=>[a.id,a.blob]));
      for(const [id,lease] of leases)if(retained.get(id)!==lease.asset.blob){leases.delete(id);release(lease);}
    },
    dispose(){if(disposed)return;disposed=true;for(const lease of leases.values())release(lease);leases.clear();},
    size:()=>leases.size,
  };
}

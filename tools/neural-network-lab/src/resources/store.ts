import { FILE_LIMITS } from '../persistence/schema.ts';
/** Immutable blobs are authoritative bytes. URLs and decoded handles are leases,
 * deliberately separate from the document and portable file. */
export interface ResourceAsset { readonly id:string;readonly mediaType:'image/png';readonly byteLength:number;readonly sha256:string;readonly width:number;readonly height:number;readonly blob:Blob }
export function copyAssets(assets:readonly ResourceAsset[]):readonly ResourceAsset[]{
  if(assets.length>FILE_LIMITS.maxResources||assets.reduce((sum,a)=>sum+a.byteLength,0)>FILE_LIMITS.maxTotalResourceBytes)throw Error('Перевищено ресурсний бюджет.');
  const ids=new Set<string>();return Object.freeze(assets.map(a=>{
    if(!a||typeof a.id!=='string'||!a.id.length||a.id.length>128||ids.has(a.id)||a.mediaType!=='image/png'||!(a.blob instanceof Blob)||a.blob.type!==a.mediaType||a.blob.size!==a.byteLength||!Number.isSafeInteger(a.byteLength)||a.byteLength<1||a.byteLength>FILE_LIMITS.maxResourceBytes||a.width*a.height>FILE_LIMITS.maxPixels||!/^[a-f0-9]{64}$/.test(a.sha256)||![a.width,a.height].every(v=>Number.isSafeInteger(v)&&v>0))throw Error('Некоректний ресурс.');
    ids.add(a.id);return Object.freeze({...a});
  }));
}
export function createResourceLeases(api:Pick<typeof URL,'createObjectURL'|'revokeObjectURL'>=URL){
  const leases=new Map<string,{asset:ResourceAsset;url:string;decoded?:{close():void}}>();let disposed=false;
  return {
    acquire(asset:ResourceAsset,decoded?:{close():void}):string{
      if(disposed){decoded?.close();throw Error('Сховище ресурсів закрите.');}
      const old=leases.get(asset.id);if(old?.asset===asset){decoded?.close();return old.url;}
      if(old){api.revokeObjectURL(old.url);old.decoded?.close();}
      const url=api.createObjectURL(asset.blob);leases.set(asset.id,{asset,url,decoded});return url;
    },
    retain(assets:readonly ResourceAsset[]){for(const [id,lease] of leases)if(!assets.includes(lease.asset)){api.revokeObjectURL(lease.url);lease.decoded?.close();leases.delete(id);}},
    dispose(){if(disposed)return;disposed=true;for(const lease of leases.values()){api.revokeObjectURL(lease.url);lease.decoded?.close();}leases.clear();},
    size:()=>leases.size,
  };
}

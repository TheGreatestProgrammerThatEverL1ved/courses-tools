import { FILE_LIMITS, exact } from '../persistence/schema.ts';
import type { ResourceRecord } from '../persistence/schema.ts';
import type { ResourceAsset } from './store.ts';
export function requireResourceHashing():SubtleCrypto {
 const subtle=globalThis.crypto?.subtle;
 if(typeof subtle?.digest!=='function')throw Error('PNG-ресурси потребують SHA-256 (Web Crypto): відкрийте цю роботу через HTTPS або localhost. На цьому HTTP-origin ця можливість недоступна; чинну роботу не замінено.');
 return subtle;
}
export const sha256=async(bytes:Uint8Array):Promise<string>=>Array.from(new Uint8Array(await requireResourceHashing().digest('SHA-256',bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer))).map(v=>v.toString(16).padStart(2,'0')).join('');
export function toBase64(bytes:Uint8Array):string{const parts:string[]=[];for(let i=0;i<bytes.length;i+=4096)parts.push(String.fromCharCode(...bytes.subarray(i,i+4096)));return btoa(parts.join(''));}
export function fromBase64(text:string,expected:number):Uint8Array{
 if(text.length!==Math.ceil(expected/3)*4||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text))throw Error('Пошкоджений base64.');
 const raw=atob(text);if(raw.length!==expected||btoa(raw)!==text)throw Error('Розмір або кодування ресурсу не відповідає manifest.');return Uint8Array.from(raw,c=>c.charCodeAt(0));
}
export function pngDimensions(bytes:Uint8Array):{width:number;height:number}{
 const signature=[137,80,78,71,13,10,26,10];if(bytes.length<33||signature.some((v,i)=>bytes[i]!==v)||String.fromCharCode(...bytes.subarray(12,16))!=='IHDR')throw Error('MIME/signature ресурсу не відповідає PNG.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(view.getUint32(8)!==13)throw Error('Некоректний PNG IHDR.');
 const width=view.getUint32(16),height=view.getUint32(20);if(!width||!height||width*height>FILE_LIMITS.maxPixels)throw Error('Перевищено pixel budget або некоректні розміри PNG.');
 return {width,height};
}
export type ImageDecoder=(blob:Blob)=>Promise<{readonly width:number;readonly height:number;close():void}>;
export async function decodeResource(record:ResourceRecord,cancelled:()=>boolean=()=>false,decode:ImageDecoder=blob=>createImageBitmap(blob)):Promise<ResourceAsset>{
 exact(record,['id','mediaType','byteLength','sha256','encoding','data']);
 if(record.mediaType!=='image/png'||record.encoding!=='base64'||record.byteLength<1||record.byteLength>FILE_LIMITS.maxResourceBytes)throw Error('Непідтримуваний ресурс або завеликий розмір.');
 const check=()=>{if(cancelled())throw new DOMException('Операцію скасовано.','AbortError');};check();requireResourceHashing();
 const bytes=fromBase64(record.data,record.byteLength),dimensions=pngDimensions(bytes);
 if(await sha256(bytes)!==record.sha256)throw Error('SHA-256 ресурсу не відповідає байтам.');check();
 const blob=new Blob([bytes.buffer as ArrayBuffer],{type:record.mediaType});let image:Awaited<ReturnType<ImageDecoder>>|undefined;
 try{image=await decode(blob);check();if(image.width!==dimensions.width||image.height!==dimensions.height||image.width*image.height>FILE_LIMITS.maxPixels)throw Error('Decoded розміри ресурсу не відповідають PNG.');}
 catch(error){if((error as Error).name==='AbortError')throw error;throw Error(`Не вдалося декодувати PNG: ${(error as Error).message}`);}
 finally{image?.close();}
 return Object.freeze({id:record.id,mediaType:record.mediaType,byteLength:record.byteLength,sha256:record.sha256,...dimensions,blob});
}

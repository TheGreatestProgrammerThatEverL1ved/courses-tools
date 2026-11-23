import { FILE_LIMITS, exact } from '../persistence/schema.ts';
import type { ResourceRecord } from '../persistence/schema.ts';
import type { ResourceAsset } from './store.ts';
import { isImageId, isImageMediaType } from './images.ts';
import type { ImageMediaType } from './images.ts';
export function requireResourceHashing(mediaType?:ImageMediaType):SubtleCrypto {
 const subtle=globalThis.crypto?.subtle;
 if(typeof subtle?.digest!=='function')throw Error(`${mediaType==='image/png'?'PNG-ресурси':'Зображення'} потребують SHA-256 (Web Crypto): відкрийте цю роботу через HTTPS або localhost. На цьому HTTP-origin ця можливість недоступна; чинну роботу не замінено.`);
 return subtle;
}
export const sha256=async(bytes:Uint8Array):Promise<string>=>Array.from(new Uint8Array(await requireResourceHashing().digest('SHA-256',bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer))).map(v=>v.toString(16).padStart(2,'0')).join('');
export function toBase64(bytes:Uint8Array):string{const parts:string[]=[];for(let i=0;i<bytes.length;i+=4096)parts.push(String.fromCharCode(...bytes.subarray(i,i+4096)));return btoa(parts.join(''));}
export function fromBase64(text:string,expected:number):Uint8Array{
 if(text.length!==Math.ceil(expected/3)*4||/[^A-Za-z0-9+/=]/.test(text))throw Error('Пошкоджений base64.');
 let raw:string;try{raw=atob(text);}catch{throw Error('Пошкоджений base64.');}
 if(raw.length!==expected||btoa(raw)!==text)throw Error('Розмір або кодування ресурсу не відповідає manifest.');
 const bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
 return bytes;
}
export function pngDimensions(bytes:Uint8Array):{width:number;height:number}{
 const signature=[137,80,78,71,13,10,26,10];if(bytes.length<33||signature.some((v,i)=>bytes[i]!==v)||String.fromCharCode(...bytes.subarray(12,16))!=='IHDR')throw Error('Файл пошкоджено або його вміст не відповідає формату PNG.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(view.getUint32(8)!==13)throw Error('Некоректний PNG IHDR.');
 const width=view.getUint32(16),height=view.getUint32(20);if(!width||!height||width*height>FILE_LIMITS.maxPixels)throw Error('Перевищено pixel budget або некоректні розміри PNG.');
 return {width,height};
}
const viewOf=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const ascii=(b:Uint8Array,offset:number,length=4)=>String.fromCharCode(...b.subarray(offset,offset+length));
function dimensions(width:number,height:number) {
 if(width<1||height<1||width*height>FILE_LIMITS.maxPixels)throw Error('Перевищено pixel budget або некоректні розміри зображення.');
 return {width,height};
}

// Preserve source bytes (no silent rotation or re-encoding). Both DOM <image>
// and the SVG/PNG export use the same top-left pixel orientation: absent or 1.
function uprightExif(data:Uint8Array) {
 const fail=()=>Error('Підтримується лише звичайна орієнтація EXIF (1). Поверніть і збережіть зображення перед додаванням.');
 const bytes=ascii(data,0,6)==='Exif\0\0'?data.subarray(6):data, view=viewOf(bytes),order=ascii(bytes,0,2);
 const le=order==='II';
 if(bytes.length<8||(!le&&order!=='MM')||view.getUint16(2,le)!==42)throw fail();
 const ifd=view.getUint32(4,le);
 if(ifd<8||ifd+2>bytes.length)throw fail();
 const count=view.getUint16(ifd,le);
 if(ifd+2+count*12+4>bytes.length)throw fail();
 let seen=false;
 for(let i=0;i<count;i++){
   const p=ifd+2+i*12;
   if(view.getUint16(p,le)!==0x112)continue;
   if(seen||view.getUint16(p+2,le)!==3||view.getUint32(p+4,le)!==1||view.getUint16(p+8,le)!==1)throw fail();
   seen=true;
 }
}

function staticPng(bytes:Uint8Array) {
 const size=pngDimensions(bytes),view=viewOf(bytes);
 for(let p=8;p+12<=bytes.length;){
   const n=view.getUint32(p),tag=ascii(bytes,p+4),end=p+12+n;
   if(end>bytes.length||tag==='IHDR'&&p!==8)break;
   if(tag==='acTL'||tag==='fcTL'||tag==='fdAT')throw Error('Анімований PNG не підтримується.');
   if(tag==='eXIf')uprightExif(bytes.subarray(p+8,p+8+n));
   if(tag==='IEND'&&n===0&&end===bytes.length)return size;
   p=end;
 }
  throw Error('Не вдалося декодувати PNG: некоректні блоки файла.');
}

function jpegDimensions(bytes:Uint8Array) {
 const invalid=()=>Error('Файл пошкоджено або його вміст не відповідає формату JPEG.');
 if(bytes[0]!==0xff||bytes[1]!==0xd8)throw invalid();
 const view=viewOf(bytes);
 let result:ReturnType<typeof dimensions>|undefined,scan=false,hasScan=false;
 for(let p=2;p<bytes.length;){
   if(scan){while(p<bytes.length&&bytes[p]!==0xff)p++;}
   if(bytes[p++]!==0xff)throw invalid();
   while(bytes[p]===0xff)p++;
   const marker=bytes[p++];
   if(scan&&(marker===0||marker>=0xd0&&marker<=0xd7))continue;
   scan=false;
   if(marker===0xd9){if(result&&hasScan)return result;break;}
   if(marker===undefined||marker<0xc0||marker===0xd8||marker>=0xd0&&marker<=0xd7||p+2>bytes.length)break;
   const length=view.getUint16(p),end=p+length;
   if(length<2||end>bytes.length)break;
   if(marker>=0xc0&&marker<=0xcf&&marker!==0xc4&&marker!==0xc8&&marker!==0xcc){
     if(result||length<8||![0xc0,0xc1,0xc2].includes(marker))throw invalid();
     result=dimensions(view.getUint16(p+5),view.getUint16(p+3));
   }
   if(marker===0xe1&&end>=p+8&&ascii(bytes,p+2,6)==='Exif\0\0')uprightExif(bytes.subarray(p+2,end));
   if(marker===0xda){if(!result)throw invalid();scan=hasScan=true;}
   p=end;
 }
 throw invalid();
}

// RIFF bounds and both canvas/payload dimensions are checked before decode.
// An animation flag or animation chunk (even without its flag) is refused.
function webpDimensions(bytes:Uint8Array) {
 const invalid=()=>Error('Файл пошкоджено або його вміст не відповідає формату WebP.');
 const view=viewOf(bytes),u24=(p:number)=>bytes[p]+(bytes[p+1]<<8)+(bytes[p+2]<<16);
 if(bytes.length<20||ascii(bytes,0)!=='RIFF'||ascii(bytes,8)!=='WEBP'||view.getUint32(4,true)!==bytes.length-8)throw invalid();
 let canvas:ReturnType<typeof dimensions>|undefined,payload:typeof canvas;
 for(let p=12;p<bytes.length;){
   if(p+8>bytes.length)throw invalid();
   const tag=ascii(bytes,p),n=view.getUint32(p+4,true),start=p+8,end=start+n,next=end+(n&1);
   if(next>bytes.length)throw invalid();
   if(tag==='ANIM'||tag==='ANMF'||tag==='VP8X'&&n===10&&(bytes[start]&2))throw Error('Анімований WebP не підтримується.');
   if(p===12&&!['VP8 ','VP8L','VP8X'].includes(tag))throw invalid();
   if(tag==='VP8X'){
     if(p!==12||n!==10)throw invalid();
     canvas=dimensions(1+u24(start+4),1+u24(start+7));
   }else if(tag==='VP8 '){
     if(payload||n<10||(bytes[start]&1)||bytes[start+3]!==0x9d||bytes[start+4]!==1||bytes[start+5]!==0x2a)throw invalid();
     payload=dimensions(view.getUint16(start+6,true)&0x3fff,view.getUint16(start+8,true)&0x3fff);
   }else if(tag==='VP8L'){
     if(payload||n<5||bytes[start]!==0x2f||(bytes[start+4]&0xe0))throw invalid();
     const packed=view.getUint32(start+1,true);
     payload=dimensions((packed&0x3fff)+1,((packed>>>14)&0x3fff)+1);
   }else if(tag==='EXIF')uprightExif(bytes.subarray(start,end));
   p=next;
 }
 if(!payload||canvas&&(canvas.width!==payload.width||canvas.height!==payload.height))throw invalid();
 return payload;
}

export type ImageDecoder=(blob:Blob)=>Promise<{readonly width:number;readonly height:number;close():void}>;
const defaultDecode:ImageDecoder=blob=>createImageBitmap(blob,{imageOrientation:'from-image'});
const check=(cancelled:()=>boolean)=>{if(cancelled())throw new DOMException('Операцію скасовано.','AbortError');};
const uploads=new WeakSet<ResourceAsset>();
export const isVerifiedUpload=(value:ResourceAsset):boolean=>uploads.has(value);
async function verifyImage(blob:Blob,id:string,mediaType:ImageMediaType,bytes:Uint8Array,cancelled:()=>boolean,decode:ImageDecoder,expectedHash?:string):Promise<ResourceAsset>{
 check(cancelled);
 const size=mediaType==='image/png'?staticPng(bytes):mediaType==='image/jpeg'?jpegDimensions(bytes):webpDimensions(bytes);
 const hash=await sha256(bytes);check(cancelled);
 if(expectedHash!==undefined&&hash!==expectedHash)throw Error('SHA-256 ресурсу не відповідає байтам.');
 let image:Awaited<ReturnType<ImageDecoder>>|undefined;
 try{
   image=await decode(blob);check(cancelled);
   if(image.width!==size.width||image.height!==size.height)throw Error('Декодовані розміри не відповідають заголовку.');
 }catch(error){if((error as Error).name==='AbortError')throw error;throw Error(`Не вдалося декодувати ${mediaType}: ${(error as Error).message}`);}
 finally{image?.close();}
 return Object.freeze({id,mediaType,byteLength:bytes.byteLength,sha256:hash,...size,blob});
}
export async function prepareImage(blob:Blob,id:string,cancelled:()=>boolean=()=>false):Promise<ResourceAsset>{
 check(cancelled);
 if(!(blob instanceof Blob))throw Error('Потрібен локальний PNG, JPEG або WebP.');
 const {type,size}=blob;
 if(!isImageId(id)||!isImageMediaType(type)||size<1||size>FILE_LIMITS.maxResourceBytes)
   throw Error('Потрібен локальний PNG, JPEG або WebP розміром до 8 MiB.');
 requireResourceHashing(type);
 const bytes=new Uint8Array(await blob.arrayBuffer());check(cancelled);
 if(bytes.byteLength!==size)throw Error('Розмір зображення змінився під час читання.');
 // Keep a plain Blob, never a File name/path or caller-defined methods.
  const verified=await verifyImage(new Blob([bytes.buffer],{type}),id,type,bytes,cancelled,defaultDecode);
  check(cancelled);uploads.add(verified);return verified;
}
type RasterRecord = Omit<ResourceRecord,'mediaType'> & {readonly mediaType:ImageMediaType};
export async function decodeResource(record:RasterRecord,cancelled:()=>boolean=()=>false,decode:ImageDecoder=defaultDecode):Promise<ResourceAsset>{
 exact(record,['id','mediaType','byteLength','sha256','encoding','data']);
 const {id,mediaType,encoding,byteLength,data,sha256:hash}=record;
 if(!isImageId(id)||!isImageMediaType(mediaType)||encoding!=='base64'||!Number.isSafeInteger(byteLength)||byteLength<1||byteLength>FILE_LIMITS.maxResourceBytes
   ||typeof data!=='string'||typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))throw Error('Непідтримуваний ресурс або завеликий розмір.');
 check(cancelled);requireResourceHashing(mediaType);
 const bytes=fromBase64(data,byteLength);
 return verifyImage(new Blob([bytes.buffer as ArrayBuffer],{type:mediaType}),id,mediaType,bytes,cancelled,decode,hash);
}

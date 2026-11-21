import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { decodeResource, fromBase64, pngDimensions, prepareImage, sha256, toBase64 } from '../../src/resources/bytes.ts';
import { copyImagePlacements, isImageMediaType } from '../../src/resources/images.ts';
import type { ImageMediaType } from '../../src/resources/images.ts';
import { copyAssets, createResourceLeases } from '../../src/resources/store.ts';

const placement={id:'p',resourceId:'bytes',x:100,y:-3,width:.25,height:2,rotation:-90,opacity:.75};
const png=new Uint8Array(await readFile(new URL('../fixtures/persistence/owned-pixels.png',import.meta.url)));
const record=async (mediaType:ImageMediaType,bytes:Uint8Array)=>({id:'bytes',mediaType,encoding:'base64' as const,byteLength:bytes.length,sha256:await sha256(bytes),data:toBase64(bytes)});
const ascii=(s:string)=>[...s].map(c=>c.charCodeAt(0));
const bytes=(...parts:(readonly number[]|Uint8Array)[])=>Uint8Array.from(parts.flatMap(p=>[...p]));
const le=(n:number)=>[n&255,(n>>8)&255,(n>>16)&255,n>>>24];
const chunk=(tag:string,data:number[])=>bytes(ascii(tag),le(data.length),data,data.length%2?[0]:[]);
const webp=(...chunks:Uint8Array[])=>bytes(ascii('RIFF'),le(4+chunks.reduce((n,c)=>n+c.length,0)),ascii('WEBP'),...chunks);
// Headers are independent of the implementation; only the browser test uses
// real compressed pixels. Decoder spy distinguishes header refusal from decode.
const lossy=chunk('VP8 ',[0,0,0,0x9d,1,0x2a,11,0,5,0]);
const lossless=chunk('VP8L',[0x2f,...le((5-1)<<14|(11-1))]);
const extended=(flags=0,w=11)=>chunk('VP8X',[flags,0,0,0,w-1,0,0,5-1,0,0]);
function jpeg(orientation?:number,width=11,height=5){
  const exif=orientation===undefined?[]:[0xff,0xe1,0,34,...ascii('Exif\0\0II'),42,0,8,0,0,0,
    1,0,0x12,1,3,0,1,0,0,0,orientation,0,0,0,0,0,0,0];
  return bytes([0xff,0xd8],exif,[0xff,0xc0,0,11,8,height>>8,height&255,width>>8,width&255,1,1,0x11,0],
    [0xff,0xda,0,8,1,1,0,0,63,0,0x3f,0xff,0,0xff,0xd9]);
}

test('strict image placements copy plain exact JSON data with bounded, unique stable IDs',()=>{
  const input=[{...placement},{...placement,id:'q',width:Number.MIN_VALUE,opacity:0}];
  const result=copyImagePlacements(input);
  assert.deepEqual(result,input);assert.ok(Object.isFrozen(result)&&result.every(Object.isFrozen));
  input[0].width=10;assert.equal(result[0].width,.25);
  const getter=Object.defineProperty({...placement},'x',{get:()=>assert.fail('getter must not execute')});
  const arrayGetter=Object.defineProperty([placement],0,{get:()=>assert.fail('array getter must not execute')});
  for(const bad of [undefined,null,{},Array(1),arrayGetter,Object.assign([placement],{extra:1}),[getter],[null],[Object.create(placement)],
    [{...placement,[Symbol()]:1}], [{...placement,extra:true}], [{...placement,id:''}], [{...placement,resourceId:'r'.repeat(129)}],
    [{...placement,x:Infinity}],[{...placement,y:'2'}],[{...placement,width:-1}],[{...placement,height:0}],[{...placement,rotation:NaN}],
    [{...placement,opacity:1.1}],[placement,placement],Array.from({length:129},(_,i)=>({...placement,id:String(i)}))])
    assert.throws(()=>copyImagePlacements(bad));
  assert.equal(copyImagePlacements(Array.from({length:128},(_,i)=>({...placement,id:String(i)}))).length,128);
  assert.deepEqual(['image/png','image/jpeg','image/webp','image/svg+xml','text/html',null].map(isImageMediaType),[true,true,true,false,false,false]);
});

test('raster headers, EXIF and animation, hash, and decode ownership are checked in order',async()=>{
  let calls=0,closed=0;
  const decode=async()=>{calls++;return {width:11,height:5,close:()=>closed++};};
  assert.deepEqual(pngDimensions(png),{width:2,height:2});
  for(const media of [[jpeg(),'image/jpeg'],[jpeg(1),'image/jpeg'],[webp(lossy),'image/webp'],[webp(lossless),'image/webp'],[webp(extended(),lossless),'image/webp']] as const){
    const r=await record(media[1],media[0]), asset=await decodeResource(r,()=>false,decode);
    assert.deepEqual([asset.width,asset.height,asset.sha256,asset.blob.type],[11,5,r.sha256,media[1]]);
    assert.deepEqual(new Uint8Array(await asset.blob.arrayBuffer()),media[0]);
  }
  assert.equal(calls,5);assert.equal(closed,5);
  const apng=bytes(png.subarray(0,33),[0,0,0,8,...ascii('acTL'),0,0,0,2,0,0,0,0,0,0,0,0],png.subarray(33));
  for(const [type,body,message] of [
    ['image/jpeg',jpeg(6),/EXIF/],['image/jpeg',jpeg(1,4096,4096),/pixel budget/],['image/jpeg',jpeg().subarray(0,-1),/JPEG/],
    ['image/jpeg',png,/JPEG/],['image/png',apng,/Анімований PNG/],['image/webp',webp(extended(2),lossy),/Анімований WebP/],
    ['image/webp',webp(extended(),lossy,chunk('ANMF',[])),/Анімований WebP/],['image/webp',webp(extended(0,12),lossy),/WebP/],
    ['image/webp',webp(lossy).subarray(0,-1),/WebP/],['image/png',bytes(ascii('<svg/>')),/PNG/],
  ] as const)await assert.rejects(decodeResource(await record(type,body),()=>false,decode),message);
  const applicable=await record('image/jpeg',jpeg());
  await assert.rejects(decodeResource({...applicable,sha256:'0'.repeat(64)},()=>false,decode),/SHA-256/);
  assert.equal(calls,5);
  await assert.rejects(decodeResource(applicable,()=>false,async()=>({width:5,height:11,close:()=>closed++})),/розміри/);
  let cancelled=false;
  await assert.rejects(decodeResource(applicable,()=>cancelled,async()=>{cancelled=true;return decode();}),{name:'AbortError'});
  assert.equal(calls,6);assert.equal(closed,7);
  assert.throws(()=>fromBase64('AB==',1));
  const large=new Uint8Array(8*1024*1024);large[large.length-1]=31;
  assert.deepEqual(fromBase64(toBase64(large),large.length),large);
});

test('prepareImage does not read unsupported, oversized, or already cancelled uploads; bitmap closes on in-flight cancellation',async t=>{
  let reads=0,closed=0;
  class CountingBlob extends Blob {
    override arrayBuffer(){reads++;return super.arrayBuffer();}
  }
  t.mock.method(globalThis,'fetch',()=>assert.fail('raster validation never fetches a URL'));
  const original=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  t.after(()=>{if(original)Object.defineProperty(globalThis,'createImageBitmap',original);else Reflect.deleteProperty(globalThis,'createImageBitmap');});
  let cancel=false;
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:async()=>({width:2,height:2,close:()=>closed++})});
  await assert.rejects(prepareImage(new CountingBlob(['<svg/>'],{type:'image/svg+xml'}),'bytes'),/PNG, JPEG/);
  await assert.rejects(prepareImage(new CountingBlob([new Uint8Array(8*1024*1024+1)],{type:'image/png'}),'bytes'),/8 MiB/);
  await assert.rejects(prepareImage(new CountingBlob([png],{type:'image/png'}),'bytes',()=>true),{name:'AbortError'});
  assert.equal(reads,0);
  const asset=await prepareImage(new CountingBlob([png],{type:'image/png'}),'bytes');
  assert.equal(Object.getPrototypeOf(asset.blob),Blob.prototype);assert.equal(asset.sha256,await sha256(png));
  assert.equal(closed,1);
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:async()=>{cancel=true;return {width:2,height:2,close:()=>closed++};}});
  await assert.rejects(prepareImage(new Blob([png],{type:'image/png'}),'bytes',()=>cancel),{name:'AbortError'});
  assert.equal(closed,2);
});

test('visible URLs share immutable bytes, revoke on replacement/invisibility/dispose, and close rejected handles',async()=>{
  const asset=await decodeResource(await record('image/jpeg',jpeg()),()=>false,async()=>({width:11,height:5,close(){}}));
  const revoked:string[]=[],closed:string[]=[];
  let next=0,fail=false;
  const leases=createResourceLeases({createObjectURL(){if(fail)throw Error('URL failed');return `blob:${++next}`;},revokeObjectURL:url=>revoked.push(url)});
  const handle=(id:string)=>({close:()=>closed.push(id)});
  assert.equal(leases.acquire(asset,handle('first')),'blob:1');
  const [copy]=copyAssets([asset]);leases.retain([copy]);
  assert.equal(leases.acquire(copy,handle('redundant')),'blob:1');
  const replacement={...asset,blob:asset.blob.slice(0,asset.byteLength,asset.mediaType)};
  fail=true;assert.throws(()=>leases.acquire(replacement,handle('refused')),/URL failed/);
  assert.deepEqual(revoked,[]);fail=false;
  assert.equal(leases.acquire(replacement,handle('replacement')),'blob:2');
  leases.retain([]);assert.equal(leases.size(),0);
  leases.acquire(asset,handle('last'));leases.dispose();leases.dispose();
  assert.throws(()=>leases.acquire(asset,handle('disposed')));
  assert.deepEqual(revoked,['blob:1','blob:2','blob:3']);
  assert.deepEqual(closed,['redundant','refused','first','replacement','last','disposed']);
});

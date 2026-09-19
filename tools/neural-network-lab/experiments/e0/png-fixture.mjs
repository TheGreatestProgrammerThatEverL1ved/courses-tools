import { deflateSync } from 'node:zlib';
// Незалежний від браузера справжній PNG RGBA8; seed забезпечує повторювані байти.
function crc(bytes){let c=0xffffffff;for(const byte of bytes){c^=byte;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
function chunk(type,bytes){const label=Buffer.from(type),payload=Buffer.concat([label,bytes]),out=Buffer.alloc(bytes.length+12);out.writeUInt32BE(bytes.length);payload.copy(out,4);out.writeUInt32BE(crc(payload),out.length-4);return out;}
export function png(width=1,height=1,seed=0) {
  const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  const raw=Buffer.alloc(height*(width*4+1));let s=seed||1;
  for(let y=0;y<height;y++)for(let x=0;x<width*4;x++){
    s^=s<<13;s^=s>>>17;s^=s<<5;
    raw[y*(width*4+1)+1+x]=seed?(s>>>0)&255:[255,0,0,255][x%4];
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}

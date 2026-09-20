import { deflateSync } from 'node:zlib';

// PNG CRC-32 працює над бітами 32-бітного слова; >>> 0 повертає unsigned для запису.
function crc(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    }
  }
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type, bytes) {
  const label = Buffer.from(type);
  const payload = Buffer.concat([label, bytes]);
  const output = Buffer.alloc(bytes.length + 12);
  output.writeUInt32BE(bytes.length);
  payload.copy(output, 4);
  output.writeUInt32BE(crc(payload), output.length - 4);
  return output;
}

// Незалежний від браузера справжній PNG RGBA8; seed забезпечує повторювані байти.
export function png(width = 1, height = 1, seed = 0) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const rowBytes = width * 4 + 1;
  const raw = Buffer.alloc(height * rowBytes);
  let state = seed || 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width * 4; x++) {
      // Xorshift32: зсуви/XOR задають саме цей детермінований PRNG, & 255 виділяє байт.
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      raw[y * rowBytes + 1 + x] = seed ? (state >>> 0) & 255 : [255, 0, 0, 255][x % 4];
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))
  ]);
}

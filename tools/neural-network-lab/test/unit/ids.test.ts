import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createUuid} from '../../src/ids.ts';

test('UUID native path preserves receiver and returns one generated identity',()=>{
 let calls=0;const source={randomUUID(){assert.equal(this,source);calls++;return '12345678-1234-4234-8234-123456789abc' as const;},getRandomValues(){throw Error('fallback must not run');}};
 assert.equal(createUuid(source),'12345678-1234-4234-8234-123456789abc');assert.equal(calls,1);
});
test('UUID fallback: independent byte vectors, RFC v4/variant bits and no native API',()=>{
 for(const [fill,expected] of [[0,'00000000-0000-4000-8000-000000000000'],[255,'ffffffff-ffff-4fff-bfff-ffffffffffff']] as const){
  const source={getRandomValues<T extends ArrayBufferView|null>(array:T):T{assert.ok(array instanceof Uint8Array);assert.equal(array.length,16);array.fill(fill);return array;}};
  assert.equal(createUuid(source),expected);
 }
 const source={getRandomValues<T extends ArrayBufferView|null>(array:T):T{assert.ok(array instanceof Uint8Array);array.forEach((_,i)=>array[i]=i);return array;}};
 assert.equal(createUuid(source),'00010203-0405-4607-8809-0a0b0c0d0e0f');
 assert.throws(()=>createUuid({} as Crypto),/генератора ID/);
});

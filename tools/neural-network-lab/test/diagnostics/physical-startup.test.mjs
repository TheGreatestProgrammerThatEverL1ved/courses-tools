import assert from 'node:assert/strict';
import {test} from 'node:test';
import {access,mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPhysical,physicalAddresses} from '../browser/serve-physical.mjs';

const denied=()=>{throw Object.assign(new Error('uv_interface_addresses: Unknown system error'),{code:'ERR_SYSTEM_ERROR'});};
test('networkInterfaces failure keeps a real listening harness usable and close cleans its build',{timeout:90000},async()=>{
 assert.throws(denied,/uv_interface_addresses/); // reproduces the reported native failure
 const logs=[],artifacts=await mkdtemp(join(tmpdir(),'nnlab-startup-records-'));let h;
 try{
  h=await startPhysical({host:'0.0.0.0',port:0,artifacts},{interfaces:denied,log:line=>logs.push(line)});
  const info=JSON.parse(logs[0]);assert.equal(info.head,h.head);assert.match(info.urls[0],/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal((await fetch(info.urls[0])).status,200);assert.ok(logs.some(line=>line.includes('hostname -I')));
  await h.close();assert.equal(h.server.listening,false);await assert.rejects(access(h.temporary),{code:'ENOENT'});
  await access(artifacts);
 }finally{if(h?.server.listening)await h.close();await rm(artifacts,{recursive:true,force:true});}
});
test('startup announcement failure closes the listening server and removes the temporary build',{timeout:90000},async()=>{
 const before=new Set((await readdir(tmpdir())).filter(n=>n.startsWith('nnlab-physical-')));
 let url;const original=new Error('announcement failed');
 await assert.rejects(startPhysical({port:0},{log:line=>{url=JSON.parse(line).urls[0];throw original;}}),e=>e===original);
 await assert.rejects(fetch(url));
 assert.deepEqual(new Set((await readdir(tmpdir())).filter(n=>n.startsWith('nnlab-physical-'))),before);
});
test('addresses are actual bind endpoints, IPv6 is bracketed',()=>{
 assert.deepEqual(physicalAddresses('127.0.0.1',123,denied),{urls:['http://127.0.0.1:123'],warning:''});
 assert.deepEqual(physicalAddresses('::1',123,denied).urls,['http://[::1]:123']);
});

test('occupied listen port preserves the existing server and cleans failed harness build',{timeout:90000},async()=>{
 const {createServer}=await import('node:http');const {once}=await import('node:events');
 const occupied=createServer((req,res)=>res.end('existing owner'));occupied.listen(0,'127.0.0.1');await once(occupied,'listening');
 const port=occupied.address().port,before=new Set((await readdir(tmpdir())).filter(n=>n.startsWith('nnlab-physical-')));
 try{
  await assert.rejects(startPhysical({port}),e=>e.code==='EADDRINUSE');
  assert.equal(await(await fetch(`http://127.0.0.1:${port}`)).text(),'existing owner');
  assert.deepEqual(new Set((await readdir(tmpdir())).filter(n=>n.startsWith('nnlab-physical-'))),before);
 }finally{occupied.closeAllConnections();await new Promise(resolve=>occupied.close(resolve));}
});

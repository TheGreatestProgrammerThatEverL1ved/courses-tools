import { build } from 'vite';
import { chromium } from 'playwright';
import { instrumentation } from './transform.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir, cpus, release } from 'node:os';
import { resolve, join } from 'node:path';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname), out=await mkdtemp(join(tmpdir(),'pc1-'));
let browser, server;
try {
  await build({configFile:false, root, plugins:[instrumentation()], worker:{plugins:()=>[instrumentation()]},
    build:{outDir:out,emptyOutDir:true,minify:false},logLevel:'warn'});
  server=createServer(async(req,res)=>{try { const path=join(out,req.url==='/'?'index.html':req.url);
    res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':'text/html');res.end(await readFile(path));
  }catch{res.statusCode=404;res.end();}}).listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  browser=await chromium.launch({executablePath:process.env.NNLAB_CHROMIUM||'/opt/google/chrome/chrome',headless:true});
  const page=await browser.newPage(); page.on('pageerror',e=>{console.error(e);});
  await page.goto(`http://127.0.0.1:${server.address().port}`); await page.waitForFunction(()=>window.pc1);
  const result=await page.evaluate(async()=>{
    const {run,fixtures,ranges,contains,clipSegments,memory,acceptsProgress}=window.pc1;
    if(!acceptsProgress({key:'new',sequence:1},'new',0)
      || acceptsProgress({key:'old',sequence:2},'new',0)
      || acceptsProgress({key:'new',sequence:1},'new',1)
      || acceptsProgress({key:'new',sequence:1},'new',0,false)) throw Error('progress fences');
    // Predeclared warm-up: one complete B/prototype pair per fixture, discarded.
    for(const [,s,,v] of fixtures) for(const cap of [0,4]) await run(s,v,cap);
    const heapBefore=memory(), rows=[];
    for(const [name,s,origin,v] of fixtures) {
      const base=await run(s,origin,0), old=ranges(clipSegments(base.outcome.geometry.curves[0].result.value.segments,v));
      for(let repeat=0;repeat<6;repeat++) for(const cap of repeat%2?[4,0]:[0,4]) {
        const r=await run(s,v,cap);
        rows.push({name,repeat,cap,...r,regression:r.progress.some(p=>!contains(p.ranges,old)),firstRegression:r.progress.length>0&&!contains(r.progress[0].ranges,old),safeSwap:r.progress.find(p=>contains(p.ranges,old))?.at??null,old});
      }
    }
    const caps=[];
    for(const cap of [1,2,4]) for(const byteCap of [2000,2e6]) for(let repeat=0;repeat<3;repeat++) {
      const [,s,,v]=fixtures[4]; caps.push({cap,byteCap,...await run(s,v,cap,byteCap)});
    }
    const [,s,,v]=fixtures[4];
    const held=await run(s,v,4,2e6,{holdAck:true});
    // Complete with ACK withheld, then run another request: late ACK cannot release its slot.
    const afterHeld=await run(s,v,4,2e6,{holdAck:true});
    if(afterHeld.metrics.emissions!==1) throw Error('late ACK crossed request');
    const sequence=[];
    for(let i=0;i<6;i++) sequence.push(await run(s,{...v,xMin:v.xMin+i*1e-6,xMax:v.xMax-i*1e-6},4,2e6,{cancel:i<5?5:0}));
    return {rows,caps,held,sequence,heapBefore,heapAfter:memory()};
  });
  assert.equal(result.rows.length,60);
  assert.ok(result.held.metrics.emissions<=1); assert.equal(result.held.type,'final');
  assert.equal(result.sequence.at(-1).type,'final');
  for(const r of result.caps) {assert.ok(r.metrics.emissions<=r.cap);assert.ok(r.metrics.geometryBytes<=r.byteCap);}
  // Stats and diagnostics stay outside tracked files. Remove bulky final geometry from printed raw rows.
  for(const r of [...result.rows,...result.caps,result.held,...result.sequence]) {
    r.status=r.outcome?.geometry.curves[0].result.value.status;
    r.vertices=r.outcome?.geometry.curves[0].result.value.stats.vertices; delete r.outcome;
  }
  console.log(JSON.stringify({environment:{node:process.version,chrome:browser.version(),cpu:cpus()[0].model,os:release()},...result},null,2));
} finally {await browser?.close();server?.close();await rm(out,{recursive:true,force:true});}

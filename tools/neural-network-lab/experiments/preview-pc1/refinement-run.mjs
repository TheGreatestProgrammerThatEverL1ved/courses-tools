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
    build:{outDir:out,emptyOutDir:true,minify:false,rollupOptions:{input:join(root,'refinement.html')}},logLevel:'warn'});
  server=createServer(async(req,res)=>{try { const path=join(out,req.url==='/'?'refinement.html':req.url);
    res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':'text/html');res.end(await readFile(path));
  }catch{res.statusCode=404;res.end();}}).listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  browser=await chromium.launch({executablePath:process.env.NNLAB_CHROMIUM||'/opt/google/chrome/chrome',headless:true});
  const page=await browser.newPage(); page.on('pageerror',e=>{console.error(e);});
  await page.goto(`http://127.0.0.1:${server.address().port}`); await page.waitForFunction(()=>window.refinement);
  const result=await page.evaluate(async()=>{
    const {run,fixtures,accepts,contains,ranges}=window.refinement;
    if(!accepts({key:'n',sequence:1},'n',0)||accepts({key:'o',sequence:2},'n',0)
      ||accepts({key:'n',sequence:1},'n',1)||accepts({key:'n',sequence:2},'n',0,false)) throw Error('guards');
    // Boundary assertions for union coverage, including a real gap.
    if(!contains(ranges([[[0,0],[1,1]],[[1,1],[2,2]]]),[[0,2]])
      ||contains(ranges([[[0,0],[.9,1]],[[1.1,1],[2,2]]]),[[0,2]])) throw Error('coverage union');
    const origins=[];
    for(const [,source,origin] of fixtures) origins.push((await run(source,origin,'B')).segments);
    for(let i=0;i<fixtures.length;i++) for(const mode of ['B','control','coverage'])
      await run(fixtures[i][1],fixtures[i][3],mode,origins[i]);
    const rows=[];
    for(let i=0;i<fixtures.length;i++) {
      const [name,source,,target]=fixtures[i];
      for(let repeat=0;repeat<4;repeat++) for(const mode of repeat%2?['coverage','control','B']:['B','control','coverage']) {
        const r=await run(source,target,mode,origins[i]);delete r.segments;rows.push({name,repeat,...r});
      }
    }
    const [,source,,target]=fixtures[4];
    const small=[];
    for(const byteCap of [1,2000]) for(const mode of ['control','coverage'])
      small.push({byteCap,...await run(source,target,mode,[],{byteCap})});
    const held=await run(source,target,'control',[],{holdAck:true});
    const late=await run(source,target,'control',[],{holdAck:true,lateKey:held.key});
    const cancelled=[];
    for(let i=0;i<5;i++) cancelled.push(await run(source,{...target,xMin:target.xMin+i*1e-6,xMax:target.xMax-i*1e-6},'coverage',origins[4],{cancel:5}));
    const last=await run(source,target,'coverage',origins[4]);
    for(const r of [...small,held,late,...cancelled,last]) delete r.segments;
    return {rows,small,held,late,cancelled,last};
  });
  assert.equal(result.rows.length,60);
  assert.ok(result.rows.filter(x=>x.mode==='coverage').every(x=>x.losses===0));
  for(const r of [...result.rows,...result.small,result.held,result.late,...result.cancelled,result.last]) {
    assert.ok(r.metrics.attempts<=4);assert.ok(r.metrics.copies<=r.metrics.attempts);assert.equal(r.metrics.accountingAttempts,r.metrics.copies);assert.ok(r.metrics.emissions<=4);
  }
  for(const r of result.small) {assert.ok(r.metrics.geometryBytes<=r.byteCap);assert.ok(r.metrics.rejections<=1);}
  const probe=result.small.find(r=>r.mode==='control'&&r.byteCap===2000);
  assert.equal(probe.metrics.attempts,2);assert.equal(probe.metrics.emissions,1);
  assert.equal(probe.metrics.rejections,1);assert.ok(probe.metrics.disabledSkips>0);
  for(const r of result.small.filter(r=>r.byteCap===1)) assert.equal(r.metrics.attempts,1);
  assert.equal(result.held.metrics.emissions,1);assert.equal(result.late.metrics.emissions,1);
  assert.equal(result.held.type,'final');assert.equal(result.late.type,'final');assert.equal(result.last.type,'final');
  assert.ok(result.cancelled.every(r=>r.type==='cancelled'));
  // Separate untimed paint evidence. Held final is functional only; never in rows above.
  const { pngPixels }=await import('../../test/browser/painted-frame.mjs');
  const visuals=[];
  for(const mode of ['B','coverage']) {
    await page.evaluate(mode=>{window.paintJob=window.refinement.run('x-12',{xMin:100,xMax:112,yMin:88,yMax:104,width:800,height:600},mode,[],{holdFinal:true});},mode);
    await page.waitForFunction(mode=>window.releaseFinal && (mode==='B'||window.visual.phase==='progress'),mode);
    const screenshot=await page.screenshot(process.env.PC1_ARTIFACT_DIR?{path:join(process.env.PC1_ARTIFACT_DIR,`${mode}-held.png`)}:{});
    const image=pngPixels(screenshot);
    const red=image.matches({x:195,y:482,width:10,height:12},[255,0,0],60);
    if(mode==='B') assert.equal(red,0);else assert.ok(red>0);
    visuals.push({mode,phase:mode==='B'?'blank':'progress',red});
    await page.evaluate(()=>{const f=window.releaseFinal;window.releaseFinal=undefined;f();});
    await page.evaluate(()=>window.paintJob);
    const final=pngPixels(await page.screenshot(process.env.PC1_ARTIFACT_DIR?{path:join(process.env.PC1_ARTIFACT_DIR,`${mode}-final.png`)}:{}));
    assert.ok(final.matches({x:195,y:482,width:10,height:12},[255,0,0],60)>0);
  }
  result.visuals=visuals;
  console.log(JSON.stringify({environment:{node:process.version,chrome:browser.version(),cpu:cpus()[0].model,os:release()},...result},null,2));
} finally {await browser?.close();server?.close();await rm(out,{recursive:true,force:true});}

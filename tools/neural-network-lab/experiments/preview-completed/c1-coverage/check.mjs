import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {createPlotHarness} from '../../../test/browser/plot-helpers.mjs';
const artifacts=join(homedir(),'.local/state/courses-tools-c1-coverage');
test('C1 reserve necessary condition: matched pan/zoom painted frames and delayed source fence',{timeout:90000},async t=>{
 await mkdir(artifacts,{recursive:true});
 const h=await createPlotHarness(t,'c1-coverage',[],'../../experiments/preview-completed/c1-coverage');
 const evidence={kind:'finite necessary-condition replay; NOT performance or production integration',delay:200,arms:[]};
 for(const [name,factor] of [['B',1],['reserve200',2]]){
  const page=await h.browser.newPage({viewport:{width:840,height:480}});t.after(()=>page.close());
  await page.addInitScript(()=>{
   const Native=window.Worker;
   window.Worker=class extends Native{
    addEventListener(type,listener,options){if(type!=='message')return super.addEventListener(type,listener,options);this.bindings??=new Map();const wrapped=e=>{const deliver=()=>typeof listener==='function'?listener.call(this,e):listener.handleEvent(e);if(e.data.type==='result')setTimeout(deliver,200);else deliver();};this.bindings.set(listener,wrapped);super.addEventListener(type,wrapped,options);}
    removeEventListener(type,listener,options){super.removeEventListener(type,this.bindings?.get(listener)??listener,options);}
   };
  });
  await page.goto(h.origin);await page.waitForFunction(()=>window.__coverage);
  const origin=await page.evaluate(f=>window.__coverage.prepare(f),factor);assert.ok(origin.stats.vertices<=8192);assert.ok(origin.bytes<=2000000);
  const frames=[];let index=0;
  const steps=[0,.4,.8,1.2,2.8].map(dx=>({xMin:-1+dx,xMax:1+dx,yMin:-1,yMax:1,width:800,height:400}));
  steps.push({xMin:-4,xMax:4,yMin:-4,yMax:4,width:800,height:400});
  for(const viewport of steps){
   await page.evaluate(v=>window.__coverage.navigate(v),viewport);
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const state=await page.evaluate(()=>window.__coverage.state());
   let end=viewport.xMin,covered=0;
   for(const [a,b] of state.segments.filter(s=>s.length>1).map(s=>[s[0][0],s.at(-1)[0]]).sort((a,b)=>a[0]-b[0])){covered+=Math.max(0,b-Math.max(a,end));end=Math.max(end,b);}
   const coverage=covered/(viewport.xMax-viewport.xMin);frames.push({index,viewport,coverage,accepted:state.accepted});
   assert.equal(state.accepted,false);
   await page.screenshot({path:join(artifacts,`${name}-${index++}.png`)});
  }
  await page.evaluate(()=>window.__coverage.source());await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal((await page.evaluate(()=>window.__coverage.state())).segments.length,0);
  await page.screenshot({path:join(artifacts,`${name}-source-pending.png`)});
  const final=await page.evaluate(()=>window.__coverage.settle());assert.equal(final.source,'0.5');assert.equal(final.accepted,true);assert.ok(final.segments.flat().every(p=>p[1]===.5));
  await page.screenshot({path:join(artifacts,`${name}-source-final.png`)});
  evidence.arms.push({name,factor,origin,frames,sourceFence:true,finalAccepted:true});
  await page.evaluate(()=>window.__coverage.dispose());
 }
 const candidate=evidence.arms[1];assert.ok(candidate.frames.some(f=>f.coverage<.99),'counterexample must be retained');
 await writeFile(join(artifacts,'result.json'),JSON.stringify(evidence,null,2));
});

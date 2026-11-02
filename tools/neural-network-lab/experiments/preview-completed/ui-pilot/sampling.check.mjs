import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {withPilot} from './runner.mjs';
import {input,currentPlot,publication,renderedGeometry} from '../../../test/browser/plot-helpers.mjs';
import {observeWorkers} from '../../../test/browser/worker-observer.mjs';
import {value} from './study-oracle.mjs';
const artifacts=process.env.NNLAB_G2_ARTIFACTS||join(homedir(),'.local/state/courses-tools-preview-g2');
await mkdir(artifacts,{recursive:true});const evidence={cases:[],errors:[]};
await withPilot(async({harness,browser})=>{
  evidence.manifest=harness.metadata;
  for(const arm of ['G2×2','G2×3'])for(const [id,source,v] of [
    ['line','x-12',{xMin:2,xMax:14,yMin:-12,yMax:4}],
    ['square','x^2',{xMin:-1,xMax:1,yMin:-8,yMax:64}],
    ['pole','1/x',{xMin:-1,xMax:1,yMin:-8,yMax:8}],
    ['sigmoid','\\operatorname{sigmoid}(1000000(x-0.123456789))',{xMin:-.5,xMax:.5,yMin:-.1,yMax:1.1}],
  ]) {
    const page=await browser.newPage({viewport:{width:1440,height:1100}});page.setDefaultTimeout(12000);
    page.on('pageerror',e=>evidence.errors.push(e.message));await observeWorkers(page);
    await page.addInitScript(()=>{const Native=window.Worker;window.Worker=class extends Native {constructor(...args){super(...args);window.__faultWorker=this;}};});
    try {
      await page.goto(harness.origin+'?diagnostics=full');await page.locator('#g1r-mode').waitFor();
      await page.evaluate(v=>{const s=window.__plot.store;s.replaceDocument({...s.getSnapshot().document,viewport:v});},v);
      await input(page,source);await currentPlot(page,'curve');await page.selectOption('#g1r-mode',arm);await currentPlot(page,'curve');
      await page.locator('.plot-board').scrollIntoViewIfNeeded();const r=await page.locator('.plot-board').boundingBox();
      const x=Math.round(r.x+r.width*.8),y=Math.round(r.y+r.height*.25);
      await page.mouse.move(x,y);await page.mouse.down();
      for(let i=1;i<=12;i++){await page.mouse.move(x-i*17,y+(id==='line'?i*9:0));await page.waitForTimeout(35);}
      await page.waitForTimeout(100);await page.mouse.up();await currentPlot(page,'curve');
      const data=await page.evaluate(()=>({requests:window.__workerTraffic.flatMap(w=>w.requests),responses:window.__workerTraffic.flatMap(w=>w.responses),trace:window.__g1Pilot.trace,stats:window.__plot.stats()}));
      let expanded=0,vertices=0,chords=0,maxError=0,scaleChecks=0;
      for(const plan of data.trace.filter(e=>e.event==='sampling-job'&&e.plan.factor>1)) {
        const req=data.requests.find(r=>r.requestId===plan.requestId),p=data.responses.find(r=>r.type==='result'&&r.requestId===plan.requestId);
        if(!p?.geometry)continue;expanded++;const sample=p.geometry.viewport,display=plan.displayTarget,curve=p.geometry.curves[0].result.value;
        assert.deepEqual(sample,plan.plan.samplingViewport);assert.deepEqual(sample,req.snapshot.plot.viewport);
        assert.equal(sample.width/display.width,arm==='G2×2'?2:3);assert.equal(sample.height/display.height,arm==='G2×2'?2:3);
        for(const [a,b,pixels] of [['xMin','xMax','width'],['yMin','yMax','height']]) {
          assert.ok(Math.abs((sample[a]+sample[b])-(display[a]+display[b]))<1e-12);
          assert.ok(sample[pixels]/(sample[b]-sample[a])>=display[pixels]/(display[b]-display[a]));
        }
        for(const s of curve.segments)for(let i=0;i<s.length;i++) {
          vertices++;const [x,y]=s[i];assert.ok(Number.isFinite(x)&&Number.isFinite(y));
          for(const f of i?[0,.25,.5,.75,1]:[1]) {
            const a=s[Math.max(0,i-1)],xx=a[0]*(1-f)+x*f,yy=a[1]*(1-f)+y*f;
            const error=Math.abs(yy-value(id,xx))*sample.height/(sample.yMax-sample.yMin);maxError=Math.max(error,maxError);
            assert.ok(error<=.505,id+' full sampling vertex/chord '+error);
          }
          if(i) {
            chords++;if(id==='pole')assert.ok(!(s[i-1][0]<=0&&x>=0));
            for(const g of curve.gaps)assert.ok(Math.min(x,g.xMax)<=Math.max(s[i-1][0],g.xMin),'declared gap bridge');
          }
        }
      }
      assert.ok(expanded>0,'actual expanded completed publication '+arm+' '+id);
      for(const row of data.trace.filter(e=>e.event==='derived'&&e.origin?.samplingPlan)) {
        const o=row.origin,req=data.requests.find(r=>r.requestId===o.requestId&&r.sessionId===o.sessionId);assert.ok(req);
        assert.deepEqual(o.samplingViewport,req.snapshot.plot.viewport);assert.deepEqual(o.viewport,o.samplingViewport);
        for(const k of ['documentEpoch','mathRevision','inputRevision','viewportRevision'])assert.equal(o.versions[k],req[k]);
        const adequate=o.viewport.width/(o.viewport.xMax-o.viewport.xMin)>=row.viewport.width/(row.viewport.xMax-row.viewport.xMin)
          &&o.viewport.height/(o.viewport.yMax-o.viewport.yMin)>=row.viewport.height/(row.viewport.yMax-row.viewport.yMin);
        assert.equal(row.scaleRejected,!adequate);assert.equal(row.lostBaseline,0);assert.ok(row.retainedBases<=2);scaleChecks++;
      }
      const final=await publication(page);renderedGeometry(data.stats,final.geometry.curves[0].result.value,final.geometry.viewport,true);
      // Native Worker error injection: no sampler/result substitution. Explicit
      // recovery must fence overscan authority and rebuild exact accepted data.
      await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-30,y+10);await page.waitForTimeout(40);
      await page.evaluate(()=>window.__faultWorker.dispatchEvent(new ErrorEvent('error',{message:'test-only G2 recovery probe',cancelable:true})));
      await page.waitForFunction(()=>window.__g1Pilot.snapshot()[0].phase==='fenced');
      const fenced=await page.evaluate(()=>window.__g1Pilot.snapshot()[0]);assert.equal(fenced.origin,undefined);assert.equal(fenced.work,undefined);assert.equal(fenced.derivedVertices,0);
      await page.mouse.up();await page.selectOption('#g1r-mode','B');await currentPlot(page,'curve');
      await page.selectOption('#g1r-mode',arm);await currentPlot(page,'curve');
      await page.evaluate(()=>window.__plot.unmount());assert.deepEqual(await page.evaluate(()=>window.__g1Pilot.snapshot()),[]);
      evidence.cases.push({arm,id,expanded,vertices,chords,maxError,scaleChecks,recovery:true,cleanup:true});
    } finally {await page.close();}
  }
  assert.deepEqual(evidence.errors,[]);
},{artifacts:join(artifacts,'sampling-sessions')}).finally(()=>writeFile(join(artifacts,'sampling-checks.json'),JSON.stringify(evidence,null,2)));
console.log(JSON.stringify(evidence.cases));

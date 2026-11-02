import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {withPilot} from './runner.mjs';
import {observeWorkers} from '../../../test/browser/worker-observer.mjs';
import {input,publication,renderedGeometry} from '../../../test/browser/plot-helpers.mjs';
import {inspect} from './study-oracle.mjs';
const artifacts=process.env.NNLAB_G2_ARTIFACTS||join(homedir(),'.local/state/courses-tools-preview-g1-light');
await mkdir(artifacts,{recursive:true});const evidence={cases:[],errors:[]};
const frames=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const cases=[['line','x-12',{xMin:2,xMax:14,yMin:-12,yMax:4}],['square','x^2',{xMin:-1,xMax:1,yMin:-8,yMax:64}],
  ['pole','1/x',{xMin:-1,xMax:1,yMin:-8,yMax:8}],['sigmoid','\\operatorname{sigmoid}(1000000(x-0.123456789))',{xMin:-.5,xMax:.5,yMin:-.1,yMax:1.1}]];
await withPilot(async({harness,browser})=>{
  evidence.manifest=harness.metadata;
  for(const [id,source,v] of cases) {
    const runs=[];
    for(const diagnostics of ['full','min']) {
      const page=await browser.newPage({viewport:{width:1440,height:1100}});page.setDefaultTimeout(12000);page.on('pageerror',e=>evidence.errors.push(e.message));
      await observeWorkers(page);
      await page.addInitScript(()=>{
        window.__diagWire={hold:false,held:[],release(){const callbacks=this.held.splice(0);for(const f of callbacks)f();}};
        const Native=window.Worker;window.Worker=class extends Native {
          constructor(...args){super(...args);window.__faultWorker=this;}
          addEventListener(type,listener,options){if(type!=='message')return super.addEventListener(type,listener,options);
            this.bindings??=new Map();const wrapped=e=>{const f=()=>typeof listener==='function'?listener.call(this,e):listener.handleEvent(e);
              if(e.data.type==='result'&&window.__diagWire.hold)window.__diagWire.held.push(f);else f();};
            this.bindings.set(listener,wrapped);super.addEventListener(type,wrapped,options);}
          removeEventListener(type,listener,options){super.removeEventListener(type,this.bindings?.get(listener)??listener,options);this.bindings?.delete(listener);}
        };
      });
      const observations=[];
      async function exact() {
        await page.waitForFunction(()=>{
          const d=window.__plot.store.getSnapshot(),s=window.__plot.stats(),p=window.__workerTraffic.flatMap(w=>w.responses).filter(m=>m.type==='result'&&m.geometry).at(-1);
          return ['ready','partial','domain'].includes(document.querySelector('.plot-panel')?.dataset.phase)&&p
            &&Object.keys(d.versions).every(k=>p[k]===d.versions[k])&&p.geometry.curves[0].source===d.document.expressionSource
            &&['xMin','xMax','yMin','yMax'].every(k=>p.geometry.viewport[k]===d.document.viewport[k])
            &&p.geometry.viewport.width===s.width&&p.geometry.viewport.height===s.height;
        });
      }

      async function capture(name) {
        const s=await page.evaluate(()=>({stats:window.__plot.stats(),doc:window.__plot.store.getSnapshot(),phase:document.querySelector('.plot-panel').dataset.phase,pilot:window.__g1Pilot.snapshot()[0]}));
        assert.ok(s.pilot.retainedBases<=2);observations.push({name,geometry:s.stats.curves.map(c=>[c.x,c.y,c.d]),box:s.stats.box,
          document:s.doc.document,versions:s.doc.versions,history:s.doc.history,phase:s.phase});return s;
      }
      async function releaseFinal(){const until=Date.now()+12000;while(await page.locator('.plot-panel').getAttribute('data-phase')==='waiting'){
        assert.ok(Date.now()<until,'accepted final after controlled release');await page.evaluate(()=>window.__diagWire.release());await page.waitForTimeout(20);
      }await exact();await frames(page);}
      try {
        await page.goto(harness.origin+'?diagnostics='+diagnostics);await page.locator('#g1r-mode').waitFor();
        await page.evaluate(v=>{const s=window.__plot.store;s.replaceDocument({...s.getSnapshot().document,viewport:v});},v);
        await input(page,source);await exact();await page.selectOption('#g1r-mode','G1-R');await exact();
        await page.locator('.plot-board').scrollIntoViewIfNeeded();await frames(page);
        const initial=await capture('initial'),baseline=initial.stats.curves.map(c=>c.x.map((x,i)=>[x,c.y[i]]));
        const origin={...v,width:initial.stats.width,height:initial.stats.height},r=await page.locator('.plot-board').boundingBox(),x=Math.round(r.x+r.width*.7),y=Math.round(r.y+r.height*.3);
        await page.evaluate(()=>window.__diagWire.hold=true);await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-30,y);
        await page.waitForFunction(()=>window.__diagWire.held.length>0);
        for(const dx of [60,90]){await page.mouse.move(x-dx,y);await frames(page);}let s=await capture('B preview');inspect(id,s.stats,baseline,origin);
        await page.evaluate(()=>window.__diagWire.release());await frames(page);s=await capture('completed origin 1');inspect(id,s.stats,baseline,origin);
        await page.waitForFunction(()=>window.__diagWire.held.length>0);await page.evaluate(()=>window.__diagWire.release());await frames(page);
        s=await capture('completed origin 2');inspect(id,s.stats,baseline,origin);const shown=s.stats.curves.map(c=>[c.x,c.y,c.d]);
        await page.mouse.up();await frames(page);s=await capture('finishing');assert.deepEqual(s.stats.curves.map(c=>[c.x,c.y,c.d]),shown);
        const old=s.pilot.work;assert.ok(old&&s.pilot.finalOwner>0);
        await page.mouse.move(x,y);await page.mouse.down();await page.mouse.up();await frames(page);s=await capture('no-input fresh final');
        assert.ok(s.pilot.work&&s.pilot.work!==old&&s.pilot.finalOwner>0);assert.equal(s.doc.history.undoDepth,1);
        assert.equal(s.pilot.finalCoordinatorOwner,await page.evaluate(()=>window.__g1Pilot.trace.findLast(e=>e.event==='gesture-finish').owner));
        await releaseFinal();s=await capture('accepted');const p=await publication(page);renderedGeometry(s.stats,p.geometry.curves[0].result.value,p.geometry.viewport,true);
        assert.deepEqual(p.geometry.viewport,{...s.doc.document.viewport,width:s.stats.width,height:s.stats.height});
        for(const k of Object.keys(s.doc.versions))assert.equal(p[k],s.doc.versions[k]);
        const gaps=p.geometry.curves[0].result.value.gaps;
        const stableNumbers=s.stats.curves.map(c=>[c.x,c.y]),stableVersions=s.doc.versions;
        await page.locator('.curve-style-controls summary').click();await page.getByLabel('Текст підпису кривої',{exact:true}).fill('Equivalent C');
        await page.getByLabel('Товщина лінії (px)',{exact:true}).fill('4');await frames(page);s=await capture('current styles and label');
        assert.deepEqual(s.stats.curves.map(c=>[c.x,c.y]),stableNumbers);assert.deepEqual(s.doc.versions,stableVersions);
        await page.getByLabel('Показувати графік',{exact:true}).uncheck();await frames(page);assert.equal(await page.locator('.plot-curve-label').count(),0);
        await page.getByLabel('Показувати графік',{exact:true}).check();await frames(page);await capture('visibility restored');
        await page.locator('.plot-board').scrollIntoViewIfNeeded();const tr=await page.locator('.plot-board').boundingBox(),cdp=await page.context().newCDPSession(page);
        await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
        const a={x:Math.round(tr.x+tr.width*.45),y:Math.round(tr.y+tr.height*.4),id:1},b={x:Math.round(tr.x+tr.width*.45)+80,y:Math.round(tr.y+tr.height*.4),id:2};
        const touch=async(type,touchPoints=[])=>{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});await frames(page);};
        await touch('touchStart',[a]);a.x-=10;await touch('touchMove',[a]);await touch('touchStart',[a,b]);a.x-=20;b.x+=20;await touch('touchMove',[a,b]);
        await touch('touchEnd',[b]);b.x+=5;await touch('touchMove',[b]);await capture('touch pinch 1-2-1');
        await touch('touchEnd');await releaseFinal();await capture('touch exact accepted');
        await input(page,source==='x^2'?'x-12':'x^2');await page.waitForFunction(()=>window.__diagWire.held.length>0);await input(page,source);
        await page.setViewportSize({width:1280,height:1000});await frames(page);await page.setViewportSize({width:1440,height:1100});await frames(page);await releaseFinal();await capture('source extent ABA');
        await page.evaluate(()=>window.__diagWire.hold=false);await page.locator('.plot-board').scrollIntoViewIfNeeded();
        const rr=await page.locator('.plot-board').boundingBox();await page.mouse.move(Math.round(rr.x+rr.width*.6),Math.round(rr.y+rr.height*.3));await page.mouse.down();
        await page.mouse.move(Math.round(rr.x+rr.width*.6)-20,Math.round(rr.y+rr.height*.3)+10);await frames(page);
        await page.keyboard.press('Escape');await page.mouse.up();await exact();await frames(page);await capture('rollback');
        await page.mouse.down();await page.mouse.move(Math.round(rr.x+rr.width*.6)-40,Math.round(rr.y+rr.height*.3)+20);await frames(page);
        await page.evaluate(()=>window.__faultWorker.dispatchEvent(new ErrorEvent('error',{message:'diagnostics equivalence recovery',cancelable:true})));
        const fenced=await page.evaluate(()=>window.__g1Pilot.snapshot()[0]);assert.equal(fenced.phase,'fenced');assert.equal(fenced.work,undefined);assert.equal(fenced.derivedVertices,0);
        await page.mouse.up();await page.selectOption('#g1r-mode','B');await exact();await page.selectOption('#g1r-mode','G1-R');await exact();await frames(page);await capture('explicit recovery');
        const trace=await page.evaluate(()=>window.__g1Pilot.trace);if(diagnostics==='min')assert.ok(trace.every(r=>!r.geometry&&!r.states),'minimal recorder retains no geometry or store snapshots');
        await page.evaluate(()=>window.__plot.unmount());assert.deepEqual(await page.evaluate(()=>window.__g1Pilot.snapshot()),[]);
        runs.push({diagnostics,observations,gaps,traceRows:trace.length});
      } finally {await page.close();}
    }
    assert.deepEqual(runs[0].observations,runs[1].observations,id+' full/min functional equivalence');assert.deepEqual(runs[0].gaps,runs[1].gaps);
    evidence.cases.push({id,observations:runs[0].observations.length,fullRows:runs[0].traceRows,minRows:runs[1].traceRows,identical:true});
  }assert.deepEqual(evidence.errors,[]);
},{artifacts:join(artifacts,'equivalence-sessions')}).finally(()=>writeFile(join(artifacts,'diagnostics-equivalence.json'),JSON.stringify(evidence,null,2)));
console.log(JSON.stringify(evidence.cases));

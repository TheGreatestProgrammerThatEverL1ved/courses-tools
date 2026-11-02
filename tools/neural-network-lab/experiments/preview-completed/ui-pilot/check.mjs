import assert from 'node:assert/strict';
import { withPilot } from './runner.mjs';
import { mkdir,writeFile,readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { observeWorkers } from '../../../test/browser/worker-observer.mjs';
import { input,currentPlot,publication,renderedGeometry,curveLabelGeometry } from '../../../test/browser/plot-helpers.mjs';
const artifacts=process.env.NNLAB_G2_ARTIFACTS||join(homedir(),'.local/state/courses-tools-preview-g2');await mkdir(artifacts,{recursive:true});
await withPilot(async ({harness,browser})=>{
const evidence={head:harness.head,sourceHash:harness.metadata.sourceHash,manifest:harness.metadata,scenarios:[],errors:[]};
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
const snap=p=>p.evaluate(()=>({document:window.__plot.store.getSnapshot(),stats:window.__plot.stats(),pilot:window.__g1Pilot.snapshot(),trace:window.__g1Pilot.trace}));
const undo=(p,redo=false)=>p.locator('.expression-visibility-controls').getByRole('button',{name:redo?'Повторити останню зміну документа':'Скасувати останню зміну документа',exact:true});
const fit=p=>p.getByRole('button',{name:'Підлаштувати Y до кривої на поточному X',exact:true});
const V={xMin:2,xMax:14,yMin:-12,yMax:4};
async function open() {
  const page=await browser.newPage({viewport:{width:1440,height:1100},hasTouch:true});page.setDefaultTimeout(12000);
  page.on('pageerror',e=>evidence.errors.push(e.message));await observeWorkers(page);
  await page.addInitScript(()=>{
    const release=Element.prototype.releasePointerCapture;
    Element.prototype.releasePointerCapture=function(id){const result=release.call(this,id);const hook=window.__finishCleanup;window.__finishCleanup=undefined;hook?.();return result;};
    window.__wire={hold:false,held:[],last:[],after:undefined,release(){this.hold=false;for(const f of this.held.splice(0))f();},duplicate(){for(const f of this.last)f();}};
    const Native=window.Worker;
    window.Worker=class extends Native {
      addEventListener(type,listener,options) {
        if(type!=='message')return super.addEventListener(type,listener,options);
        this.bindings??=new Map();const wrap=event=>{
          const deliver=()=>typeof listener==='function'?listener.call(this,event):listener.handleEvent(event);
          if(event.data.type==='result') {
            window.__wire.last=[deliver];
            if(window.__wire.hold){window.__wire.held.push(deliver);return;}
          }
          deliver();
          if(event.data.type==='result'&&window.__wire.after){const f=window.__wire.after;window.__wire.after=undefined;queueMicrotask(f);}
        };
        this.bindings.set(listener,wrap);super.addEventListener(type,wrap,options);
      }
      removeEventListener(type,listener,options){super.removeEventListener(type,this.bindings?.get(listener)??listener,options);this.bindings?.delete(listener);}
    };
  });
  await page.goto(harness.origin+'?diagnostics=full');await page.locator('#g1r-mode').waitFor();assert.equal(await page.locator('#g1r-mode').inputValue(),'B');return page;
}
async function exact(page) {
  await page.waitForFunction(()=>{
    const state=window.__plot.store.getSnapshot(),stats=window.__plot.stats(),panel=document.querySelector('.plot-panel'),rect=document.querySelector('.plot-board').getBoundingClientRect();
    const requests=window.__workerTraffic.flatMap(w=>w.requests).filter(m=>m.type==='evaluate'),result=window.__workerTraffic.flatMap(w=>w.responses).filter(m=>m.type==='result'&&m.geometry).at(-1);
    return ['ready','partial','domain'].includes(panel?.dataset.phase)&&result?.requestId===requests.at(-1)?.requestId
      &&Object.keys(state.versions).every(k=>state.versions[k]===result[k])&&result.geometry.curves[0].source===state.document.expressionSource
      &&['xMin','xMax','yMin','yMax'].every(k=>result.geometry.viewport[k]===state.document.viewport[k])
      &&result.geometry.viewport.width===Math.floor(rect.width)&&result.geometry.viewport.height===Math.floor(rect.height)
      &&stats.width===Math.floor(rect.width)&&stats.height===Math.floor(rect.height);
  });
}
async function load(page,source='x-12',viewport=V) {
  await page.evaluate(viewport=>{const s=window.__plot.store;s.replaceDocument({...s.getSnapshot().document,viewport,expressionSource:'',curveLabel:{text:'Pilot C',visible:true},pointLabel:{text:'Pilot P',visible:true}});},viewport);
  await input(page,source);await exact(page);
  await page.locator('.plot-board').scrollIntoViewIfNeeded();await frame(page);await exact(page);
}
async function mode(page,mode) {
  const before=(await snap(page)).document;await page.selectOption('#g1r-mode',mode);
  const after=(await snap(page)).document;assert.deepEqual(after,before,'mode switch preserves entire store/history/versions');
  await currentPlot(page,'curve','mode ready');assert.equal(await page.locator('#g1r-mode').isDisabled(),false);
}
function math(stats,source,gaps=[]) {
  for(const c of stats.curves)for(let i=0;i<c.x.length;i++) {
    const evaluate=x=>source==='x-12'?x-12:source==='x^2'?x*x:source==='1/x'?1/x:source.includes('sigmoid')?1/(1+Math.exp(-1e6*(x-.123456789))):Math.sqrt(x);
    const x=c.x[i],y=c.y[i],expected=evaluate(x);
    assert.ok(Math.abs(y-expected)*stats.height/(stats.box[1]-stats.box[3])<=.505,'independent actual renderer vertex');
    if(i) {
      for(const f of [.25,.5,.75]) {const xx=c.x[i-1]*(1-f)+x*f,yy=c.y[i-1]*(1-f)+y*f;assert.ok(Math.abs(yy-evaluate(xx))*stats.height/(stats.box[1]-stats.box[3])<=.505,'independent chord error');}
      if(source==='1/x')assert.ok(!(c.x[i-1]<=0&&x>=0),'pole bridge');
      for(const g of gaps)assert.ok(Math.min(x,g.xMax)<=Math.max(c.x[i-1],g.xMin),'declared gap bridge');
    }
  }
}
function baselineUnion(segments,v) {
  const l=Math.max(2,v.xMin,v.yMin+12),r=Math.min(14,v.xMax,v.yMax+12),expected=Math.max(0,r-l);
  const intervals=segments.filter(s=>s.length>1).map(s=>[Math.max(l,s[0][0]),Math.min(r,s.at(-1)[0])]).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);
  let covered=0,end=l;for(const [a,b] of intervals){covered+=Math.max(0,b-Math.max(a,end));end=Math.max(end,b);}
  assert.ok(expected-covered<=1e-10,'independent analytic B line coverage');
}
async function scenario(name,body) {
  if(process.argv.includes('--g2')&&!name.startsWith('G2'))return;
  if(process.argv.includes('--finish-only')&&!/new gesture and mode|zero-net|cleanup lock pulse/.test(name))return;
  const page=await open();try{await body(page);evidence.scenarios.push({name,passed:true,snapshot:await snap(page)});}
  catch(error){await page.screenshot({path:join(artifacts,'failure.png')}).catch(()=>{});evidence.scenarios.push({name,passed:false,error:error.stack,snapshot:await snap(page)});throw error;}
  finally{await page.close();}
}
try {
  for(const arm of ['B','G1-R','G2×2','G2×3']) {
    await scenario(arm+' mouse/far/finish/history/wheel',async page=>{
      await load(page);await mode(page,arm);const before=await snap(page),r=await page.locator('.plot-board').boundingBox();
      const x=Math.round(r.x+r.width*.85),y=Math.round(r.y+r.height*.1);
      await page.mouse.move(x,y);await page.mouse.down();assert.equal(await page.locator('#g1r-mode').isDisabled(),true);
      assert.equal(await page.evaluate(()=>window.__g1Pilot.setMode(window.__g1Pilot.mode==='B'?'G1-R':'B')),false);
      for(let i=1;i<=50;i++){await page.mouse.move(Math.round(x-r.width*1.3*i/50),Math.round(y+r.height*.975*i/50));await page.waitForTimeout(12);}
      if(arm!=='B')await page.evaluate(()=>{window.__wire.hold=true;});
      await frame(page);const moving=await snap(page);math(moving.stats,'x-12');
      if(arm!=='B') {
        const far=moving.trace.filter(e=>e.event==='derived'&&e.outsideHalo>0&&e.added>0);
        assert.ok(new Set(far.map(e=>e.origin.requestId)).size>=2,'far completed origins in real UI');
        assert.ok(far.every(e=>e.retainedBases<=2&&e.baseline>=0));
        for(const row of moving.trace.filter(e=>e.event==='derived'))baselineUnion(row.geometry.segments,row.viewport);
        const traffic=await page.evaluate(()=>window.__workerTraffic.flatMap(w=>w.requests));
        for(const row of far) {
          const request=traffic.find(r=>r.requestId===row.origin.requestId&&r.sessionId===row.origin.sessionId);assert.ok(request,'real origin ticket');
          for(const key of ['documentEpoch','mathRevision','inputRevision','viewportRevision'])assert.equal(row.origin.versions[key],request[key],'typed origin versions');
          assert.deepEqual(row.origin.viewport,request.snapshot.plot.viewport);
          assert.deepEqual(row.origin.samplingViewport,request.snapshot.plot.viewport);
          assert.ok(row.origin.displayTarget.width<=row.origin.samplingViewport.width);
          if(arm.startsWith('G2'))assert.equal(row.origin.samplingPlan.requestedFactor,arm==='G2×2'?2:3);
        }
      }
      await page.mouse.up();await frame(page);
      if(arm!=='B') {
        const finishing=await snap(page);assert.equal(finishing.pilot[0].finishing,true);
        assert.deepEqual(finishing.stats.curves.map(c=>[c.x,c.y,c.d]),moving.stats.curves.map(c=>[c.x,c.y,c.d]),'actual finish renderer continuity');
        assert.equal(await fit(page).getAttribute('aria-disabled'),'true');
        await page.screenshot({path:join(artifacts,arm+'-finish.png')});
        await page.evaluate(()=>window.__wire.release());
      }
      await currentPlot(page,'curve','mouse final');const final=await snap(page),p=await publication(page);
      renderedGeometry(final.stats,p.geometry.curves[0].result.value,p.geometry.viewport,true);math(final.stats,'x-12');
      assert.equal(final.document.history.undoDepth,before.document.history.undoDepth+1);assert.equal(final.pilot[0].finishing,false);
      await undo(page).click();await currentPlot(page,'curve','undo');assert.deepEqual((await snap(page)).document.document.viewport,before.document.document.viewport);
      await undo(page,true).click();await currentPlot(page,'curve','redo');assert.deepEqual((await snap(page)).document.document.viewport,final.document.document.viewport);
      const box=await page.locator('.plot-board').boundingBox();await page.mouse.move(box.x+box.width*.5,box.y+box.height*.5);
      const started=await page.evaluate(()=>window.__g1Pilot.trace.filter(e=>e.event==='gesture-begin').length);
      for(let i=0;i<8;i++){await page.mouse.wheel(0,-25);await page.waitForTimeout(15);}
      await page.waitForTimeout(70);assert.equal((await snap(page)).document.history.transactionActive,true,'wheel burst still active before 180ms');
      await page.waitForFunction(()=>!window.__plot.store.getSnapshot().history.transactionActive);await currentPlot(page,'curve','wheel final');
      const ended=await snap(page);assert.equal(ended.trace.filter(e=>e.event==='gesture-begin').length,started+1);
      assert.equal(await page.locator('#g1r-mode').isDisabled(),false);
    });
    await scenario(arm+' touch/pinch/1-2-1/lock/cancel',async page=>{
      await load(page);await mode(page,arm);const r=await page.locator('.plot-board').boundingBox(),cdp=await page.context().newCDPSession(page);
      await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
      const send=async(type,touchPoints=[])=>{await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});await frame(page);};
      const p={x:r.x+r.width*.5,y:r.y+r.height*.4,id:1},q={x:p.x+100,y:p.y,id:2};
      await send('touchStart',[p]);assert.equal(await page.locator('#g1r-mode').isDisabled(),true);
      p.x-=30;p.y+=15;await send('touchMove',[p]);await send('touchStart',[p,q]);
      for(let i=0;i<12;i++){p.x-=3;p.y+=2;q.x+=2;q.y+=2;await send('touchMove',[p,q]);}
      const count=await page.evaluate(()=>window.__g1Pilot.trace.filter(e=>e.event==='gesture-finish').length);
      await send('touchEnd',[q]);p.x-=10;await send('touchMove',[p]);
      assert.equal((await snap(page)).document.history.transactionActive,true);
      assert.equal(await page.evaluate(()=>window.__g1Pilot.trace.filter(e=>e.event==='gesture-finish').length),count,'1↔2 does not finish whole gesture');
      await send('touchEnd');await currentPlot(page,'curve','touch final');assert.equal((await snap(page)).document.history.undoDepth,1);
      if(arm!=='B')assert.ok((await snap(page)).trace.some(e=>e.event==='derived'&&e.scaleRejected),'pinch scale rejection');
      const saved=(await snap(page)).document;
      const rr=await page.locator('.plot-board').boundingBox();await page.mouse.move(rr.x+rr.width/2,rr.y+rr.height/3);await page.mouse.down();await page.mouse.move(rr.x+rr.width/2-50,rr.y+rr.height/3+20);await frame(page);
      await page.keyboard.press('Escape');await page.mouse.up();await currentPlot(page,'curve','escape rollback');assert.deepEqual((await snap(page)).document.document,saved.document);assert.deepEqual((await snap(page)).document.history,saved.history);
      await page.mouse.down();await page.mouse.move(rr.x+rr.width/2-100,rr.y+rr.height/3+40);await frame(page);
      await page.evaluate(()=>document.querySelector('.plot-lock').click());await page.mouse.up();await currentPlot(page,'curve','lock rollback');assert.deepEqual((await snap(page)).document.document,saved.document);
      await page.locator('.plot-lock').click();
    });
    await scenario(arm+' styles/labels/visibility/point-curve/empty/domain/partial',async page=>{
      await load(page);await mode(page,arm);await page.locator('.curve-style-controls summary').click();
      await page.getByLabel('Текст підпису кривої',{exact:true}).fill('Pilot <C>');await page.getByLabel('Товщина лінії (px)',{exact:true}).fill('4');
      await page.getByLabel('Стиль лінії').selectOption('dashed');await page.getByLabel('Колір лінії').selectOption('custom');
      await page.getByLabel('Власний колір',{exact:true}).first().fill('#ff0000');await frame(page);
      await page.waitForFunction(()=>window.__plot.stats().curves.length>0&&window.__plot.stats().curves.every(c=>c.configuredWidth===4&&c.stroke==='rgb(255, 0, 0)'));const styled=await snap(page);await curveLabelGeometry(page,'Pilot <C>',undefined,true);
      await page.getByLabel('Показувати графік',{exact:true}).uncheck();await frame(page);assert.ok((await snap(page)).stats.curves.every(c=>c.visible==='hidden'));assert.equal(await page.locator('.plot-curve-label').count(),0);
      await page.getByLabel('Показувати графік',{exact:true}).check();
      if(arm!=='B') {
        await page.locator('.plot-board').scrollIntoViewIfNeeded();const r=await page.locator('.plot-board').boundingBox();
        await page.mouse.move(r.x+r.width*.6,r.y+r.height*.3);await page.mouse.down();
        for(let i=1;i<=10;i++){await page.mouse.move(r.x+r.width*.6-i*4,r.y+r.height*.3+i*2);await page.waitForTimeout(12);}
        await page.evaluate(()=>window.__wire.hold=true);await page.mouse.up();await frame(page);
        const before=await snap(page),numbers=before.stats.curves.map(c=>[c.x,c.y]);assert.equal(before.pilot[0].finishing,true);
        await page.getByLabel('Текст підпису кривої',{exact:true}).fill('Finishing C');await page.getByLabel('Товщина лінії (px)',{exact:true}).fill('5');
        await frame(page);assert.equal(await page.locator('.plot-curve-label').textContent(),'Finishing C');
        const after=await snap(page);assert.deepEqual(after.stats.curves.map(c=>[c.x,c.y]),numbers);assert.deepEqual(after.document.versions,before.document.versions);
        assert.ok(after.stats.curves.every(c=>c.configuredWidth===5));assert.equal(await fit(page).getAttribute('aria-disabled'),'true');
        await page.getByLabel('Показувати графік',{exact:true}).uncheck();await frame(page);assert.equal(await page.locator('.plot-curve-label').count(),0);
        await page.getByLabel('Показувати графік',{exact:true}).check();await page.evaluate(()=>window.__wire.release());await exact(page);
        assert.equal(await page.locator('.plot-curve-label').textContent(),'Finishing C');
      }
      await input(page,'(8,-4)');await currentPlot(page,'point','point route');assert.equal((await snap(page)).stats.points.length,1);
      await load(page,'1/x',{xMin:-1,xMax:1,yMin:-8,yMax:8});await currentPlot(page,'curve','partial route');let p=await publication(page);assert.ok(p.geometry.curves[0].result.value.gaps.length);math((await snap(page)).stats,'1/x',p.geometry.curves[0].result.value.gaps);
      await page.locator('.plot-board').scrollIntoViewIfNeeded();const poleBox=await page.locator('.plot-board').boundingBox();
      await page.mouse.move(poleBox.x+poleBox.width*.6,poleBox.y+poleBox.height*.4);await page.mouse.down();
      for(let i=1;i<=12;i++){await page.mouse.move(poleBox.x+poleBox.width*.6-i*5,poleBox.y+poleBox.height*.4);await page.waitForTimeout(14);}
      await page.mouse.up();await currentPlot(page,'curve','partial gesture final');p=await publication(page);math((await snap(page)).stats,'1/x',p.geometry.curves[0].result.value.gaps);
      assert.ok(p.geometry.curves[0].result.value.gaps.length,'partial gesture preserves gaps');

      await load(page,'\\sqrt{x}',{xMin:-4,xMax:-1,yMin:-1,yMax:3});await page.waitForFunction(()=>['domain','partial'].includes(document.querySelector('.plot-panel').dataset.phase));assert.equal((await snap(page)).stats.curves.length,0);
      await load(page,'x-12',{xMin:2,xMax:14,yMin:100,yMax:120});assert.equal((await snap(page)).stats.curves.length,0);
    });
  }
  await scenario('B/G1-R/G2 square and steep sigmoid numerical UI gestures',async page=>{
    for(const arm of ['B','G1-R','G2×2','G2×3'])for(const [source,viewport] of [['x^2',{xMin:-1,xMax:1,yMin:-32,yMax:32}],['\\operatorname{sigmoid}(1000000(x-0.123456789))',{xMin:-.5,xMax:.5,yMin:-.1,yMax:1.1}]]) {
      await load(page,source,viewport);await mode(page,arm);const r=await page.locator('.plot-board').boundingBox();
      await page.mouse.move(r.x+r.width*.7,r.y+r.height*.5);await page.mouse.down();
      for(let i=1;i<=20;i++){await page.mouse.move(r.x+r.width*.7-i*5,r.y+r.height*.5);await page.waitForTimeout(12);}
      await frame(page);math((await snap(page)).stats,source);await page.mouse.up();await exact(page);
      const publicationResult=await publication(page);math((await snap(page)).stats,source,publicationResult.geometry.curves[0].result.value.gaps);
    }
  });
  for(const arm of ['G1-R','G2×2','G2×3'])await scenario(arm+' delayed/settled/source-extent ABA/new gesture/cleanup',async page=>{
    await load(page);await mode(page,arm);
    await page.evaluate(()=>{window.__wire.hold=true;});await input(page,'x^2');await page.waitForFunction(()=>window.__wire.held.length>0);
    await input(page,'x-12');await page.setViewportSize({width:1280,height:1000});await frame(page);await page.setViewportSize({width:1440,height:1100});
    await page.evaluate(()=>{window.__wire.release();window.__wire.duplicate();});await currentPlot(page,'curve','ABA final');
    await page.evaluate(()=>{window.__wire.after=()=>{const f=document.querySelector('math-field');f.setValue('x^2');f.dispatchEvent(new InputEvent('input',{bubbles:true}));f.setValue('x-12');f.dispatchEvent(new InputEvent('input',{bubbles:true}));};});
    await page.locator('.plot-board').focus();await page.keyboard.press('ArrowRight');await currentPlot(page,'curve','settled callback ABA');
    await page.evaluate(()=>window.__wire.duplicate());await frame(page);const p=await publication(page);assert.equal(p.geometry.curves[0].source,'x-12');
    await page.evaluate(()=>window.__plot.unmount());await frame(page);assert.equal(await page.evaluate(()=>window.__plot.stats().active),0);assert.deepEqual(await page.evaluate(()=>window.__g1Pilot.snapshot()),[]);
    await page.evaluate(()=>window.__wire.duplicate());await frame(page);assert.equal(await page.locator('.plot-panel').count(),0);
    await page.evaluate(()=>window.__plot.mount());await page.locator('math-field').waitFor();await currentPlot(page,'curve','remount');
    await page.reload();await page.locator('#g1r-mode').waitFor();assert.equal(await page.locator('#g1r-mode').inputValue(),'B','mode not persisted');
  });
  for(const arm of ['G1-R','G2×2','G2×3'])await scenario(arm+' new gesture and mode before old final; settled lock fence',async page=>{
    await load(page);await mode(page,arm);const r=await page.locator('.plot-board').boundingBox();
    const drag=async()=>{await page.mouse.move(r.x+r.width*.6,r.y+r.height*.3);await page.mouse.down();for(let i=1;i<=12;i++){await page.mouse.move(r.x+r.width*.6-i*5,r.y+r.height*.3+i*3);await page.waitForTimeout(12);}await frame(page);};
    await drag();await page.evaluate(()=>window.__wire.hold=true);await page.mouse.up();await frame(page);assert.equal((await snap(page)).pilot[0].finishing,true);
    const oldTicket=(await snap(page)).pilot[0].work,beforeClick=(await snap(page)).stats.curves.map(c=>[c.x,c.y,c.d]),clickVersions=(await snap(page)).document.versions;
    await page.mouse.move(Math.round(r.x+r.width*.6),Math.round(r.y+r.height*.3));await page.mouse.down();await page.mouse.up();await frame(page);
    const click=await snap(page);assert.deepEqual(click.document.versions,clickVersions,'no-input click changes no versions');assert.equal(click.document.history.transactionActive,false);assert.equal(click.document.history.undoDepth,1);
    assert.notEqual(click.pilot[0].work,oldTicket,'foreign-owner finish cannot keep old ticket');
    assert.ok(click.pilot[0].work,'no-input finish retains real fresh final ticket');
    assert.ok(click.pilot[0].finalOwner>0&&click.pilot[0].finalCoordinatorOwner>0,'fresh ticket has actual closed gesture owner');
    assert.equal(click.pilot[0].finalCoordinatorOwner,click.trace.findLast(e=>e.event==='gesture-finish').owner);
    assert.equal(click.pilot[0].finalOwner,click.trace.findLast(e=>e.event==='finish').owner);
    assert.deepEqual(click.stats.curves.map(c=>[c.x,c.y,c.d]),beforeClick,'no-input finish keeps already shown snapshot');
    await page.evaluate(()=>{window.__wire.release();window.__wire.duplicate();});await exact(page);
    assert.deepEqual((await snap(page)).document.versions,clickVersions);assert.equal((await snap(page)).document.history.undoDepth,1);
    await drag();await page.mouse.up();await exact(page);
    assert.equal((await snap(page)).document.history.undoDepth,2);assert.equal((await snap(page)).pilot[0].finishing,false);
    await drag();await page.evaluate(()=>window.__wire.hold=true);await page.mouse.up();await frame(page);const before=(await snap(page)).document;
    await page.selectOption('#g1r-mode','B');assert.deepEqual((await snap(page)).document,before);await page.evaluate(()=>window.__wire.release());await exact(page);
    await mode(page,arm);const saved=(await snap(page)).document;
    await page.evaluate(()=>{window.__wire.after=()=>document.querySelector('.plot-lock').click();});
    await drag();await page.mouse.up();await exact(page);assert.deepEqual((await snap(page)).document.document,saved.document);assert.deepEqual((await snap(page)).document.history,saved.history);
    assert.equal(await page.locator('.plot-lock').getAttribute('aria-pressed'),'true');await page.locator('.plot-lock').click();
  });
  for(const arm of ['G1-R','G2×2','G2×3'])await scenario(arm+' zero-net wheel exact final and narrow styles',async page=>{
    await load(page);await mode(page,arm);const before=(await snap(page)).document;
    const r=await page.locator('.plot-board').boundingBox();await page.mouse.move(Math.round(r.x+r.width/2),Math.round(r.y+r.height/2));
    for(const delta of [-55,55])for(let i=0;i<8;i++){await page.mouse.wheel(0,delta);await page.waitForTimeout(12);}
    await page.waitForFunction(()=>!window.__plot.store.getSnapshot().history.transactionActive);await exact(page);
    const after=await snap(page);assert.equal(after.pilot[0].phase,'ordinary');assert.equal(after.pilot[0].finishing,false);
    const netChanged=JSON.stringify(after.document.document.viewport)!==JSON.stringify(before.document.viewport);
    assert.equal(after.document.history.undoDepth,before.history.undoDepth+Number(netChanged));
    await page.setViewportSize({width:430,height:900});await exact(page);
    for(const theme of ['light','dark']) {
      await page.locator('.theme-control select').selectOption(theme);await frame(page);
      await page.locator('.plot-board').scrollIntoViewIfNeeded();await exact(page);
      await page.screenshot({path:join(artifacts,arm+'-'+theme+'-narrow.png')});
      await curveLabelGeometry(page,'Pilot C',undefined,true);
    }
  });
  for(const arm of ['G1-R','G2×2','G2×3'])await scenario(arm+' cleanup lock pulse and foreign transaction',async page=>{
    for(const action of ['lock-pulse','foreign-transaction']) {
      await load(page);await mode(page,arm);const before=(await snap(page)).document,r=await page.locator('.plot-board').boundingBox();
      const x=Math.round(r.x+r.width*.65),y=Math.round(r.y+r.height*.3);
      await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-30,y+15);await frame(page);
      await page.mouse.move(x,y);await frame(page);assert.deepEqual((await snap(page)).document.document.viewport,before.document.viewport);
      await page.evaluate(action=>{
        window.__wire.hold=true;window.__finishCleanup=()=>{
          if(action==='lock-pulse'){document.querySelector('.plot-lock').click();document.querySelector('.plot-lock').click();}
          else {window.__plot.store.cancelTransaction();window.__plot.store.beginTransaction();}
        };
      },action);
      await page.mouse.up();await frame(page);const fenced=await snap(page);
      assert.equal(fenced.pilot[0].phase,'fenced');assert.equal(fenced.pilot[0].work,undefined);
      assert.equal(fenced.document.history.undoDepth,before.history.undoDepth);
      assert.equal(fenced.document.history.transactionActive,action==='foreign-transaction','foreign transaction survives stale finish');
      if(action==='foreign-transaction')await page.evaluate(()=>window.__plot.store.cancelTransaction());
      await page.evaluate(()=>{window.__wire.release();window.__wire.duplicate();});await frame(page);
      assert.equal((await snap(page)).pilot[0].work,undefined,'queued stale final cannot regain authority');
      await mode(page,'B');await mode(page,arm);await exact(page);
    }
  });
  await scenario('themes/narrow/recorder build-mode plumbing (NOT PHYSICAL)',async page=>{
    await load(page);
    await page.locator('#performer').fill('AUTOMATION — NOT PHYSICAL');await page.locator('#device').fill('Playwright CDP — NOT PHYSICAL');
    await page.locator('#start').click();await page.locator('#record-status').filter({hasText:'Вільно випробуйте'}).waitFor();
    for(const arm of ['G1-R','B']) {
      await mode(page,arm);const origins=await page.evaluate(()=>window.__g1Pilot.trace.filter(e=>e.event==='origin').length);
      await page.locator('.plot-board').focus();await page.keyboard.press('ArrowRight');await exact(page);
      await page.getByRole('button',{name:'Збільшити масштаб',exact:true}).click();await exact(page);
      assert.equal(await page.evaluate(()=>window.__g1Pilot.trace.filter(e=>e.event==='origin').length),origins,'ordinary keyboard/button remain B');
    }
    await page.setViewportSize({width:430,height:900});await exact(page);
    for(const arm of ['G1-R','B']) {
      await mode(page,arm);
      for(const theme of ['dark','light']) {
        await page.locator('.theme-control select').selectOption(theme);await frame(page);assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
        await page.locator('.plot-board').scrollIntoViewIfNeeded();await exact(page);
        const r=await page.locator('.plot-board').boundingBox();await page.mouse.move(r.x+r.width*.6,r.y+r.height*.4);await page.mouse.down();
        for(let i=1;i<=8;i++){await page.mouse.move(r.x+r.width*.6-i*3,r.y+r.height*.4+i*2);await page.waitForTimeout(12);}
        await page.mouse.up();await exact(page);await curveLabelGeometry(page,'Pilot C',undefined,true);
        await page.screenshot({path:join(artifacts,'pilot-'+arm+'-'+theme+'-narrow.png')});
      }
    }
    await page.locator('#stop').click();await page.locator('#notes').fill('Automation plumbing only; no physical UX claim.');
    const response=page.waitForResponse(r=>r.url().endsWith('/__physical')&&r.request().method()==='POST');await page.locator('#save').click();const saved=await response;assert.equal(saved.status(),200);
    const filename=await saved.text(),report=JSON.parse(await readFile(join(artifacts,'automation-sessions',filename),'utf8'));
    assert.equal(report.build,harness.head);assert.equal(report.pilotBuild.sourceHash,harness.metadata.sourceHash);assert.equal(report.initialMode,'B');
    assert.deepEqual(report.dropped,{events:0,states:0});assert.equal(report.reason,'operator');assert.ok(report.events.some(e=>e.event==='mode-change'&&e.next==='G1-R'));
    assert.ok(report.events.some(e=>e.event==='mode-change'&&e.next==='B'));assert.ok(report.events.some(e=>e.type==='pilot-renderer'));
    evidence.recorder={filename,events:report.events.length,states:report.states.length,physical:false};
    await writeFile(join(artifacts,'automation-build.json'),JSON.stringify(harness.metadata,null,2));
    const analysis=JSON.parse(execFileSync(process.execPath,[join(import.meta.dirname,'analyze.mjs'),join(artifacts,'automation-sessions',filename),join(artifacts,'automation-build.json')],{encoding:'utf8'}));
    assert.equal(analysis.geometry.lineVertexViolations,0);assert.equal(analysis.geometry.lineBaselineLoss,0);assert.equal(analysis.modeChanges.length,4);
    await writeFile(join(artifacts,'automation-recording-analysis.json'),JSON.stringify(analysis,null,2));
  });
  assert.deepEqual(evidence.errors,[]);
} finally {
  await writeFile(join(artifacts,'automation.json'),JSON.stringify(evidence,null,2));
}
console.log(JSON.stringify({passed:evidence.scenarios.length,sourceHash:harness.metadata.sourceHash,artifacts}));

}, {artifacts:join(artifacts,'automation-sessions')});

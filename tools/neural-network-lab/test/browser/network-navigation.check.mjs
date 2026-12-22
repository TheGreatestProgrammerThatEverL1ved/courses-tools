import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness} from './plot-helpers.mjs';
const fixture=new URL('../fixtures/persistence/c1-demonstration.nnlab.json',import.meta.url).pathname;
const area=p=>p.locator('.network-svg-scroll');
const camera=p=>area(p).evaluate(el=>({x:Number(el.dataset.networkX),y:Number(el.dataset.networkY),scale:Number(el.dataset.networkScale)}));
const state=p=>p.evaluate(()=>({snapshot:window.__plot.store.getSnapshot(),requests:window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate').length}));
const near=(a,b)=>{for(const key of Object.keys(b))assert.ok(Math.abs(a[key]-b[key])<1e-7,`${key}: ${a[key]} != ${b[key]}`);};
async function load(p){await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);await p.waitForFunction(()=>document.querySelector('[data-output-id="c1-y1"]')?.textContent==='y1 = 6'&&document.querySelector('.network-diagram')?.getAttribute('aria-busy')==='false');}
async function wheel(p,delta){const r=await area(p).boundingBox();await p.mouse.move(Math.floor(r.x+r.width*.6),Math.floor(r.y+r.height*.5));await p.mouse.wheel(0,delta);await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));return r;}
function expectedZoom(c,anchor,factor){return {scale:c.scale*factor,x:anchor.x+(c.x-anchor.x)*factor,y:anchor.y+(c.y-anchor.y)*factor};}

test('C1 network diagram: wheel zoom, mouse pan, touch and isolated camera lifecycle',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'network-navigation',[],'persistence-fixture');
 await t.test('native wheel anchors the cursor; mouse drag moves the diagram without math, graph or history changes',async t=>{
  const p=await h.open(t);await load(p);const before=await state(p),start=await camera(p),r=await area(p).boundingBox();
  const anchor={x:Math.floor(r.x+r.width*.6)-r.x,y:Math.floor(r.y+r.height*.5)-r.y};
  await wheel(p,-600);near(await camera(p),expectedZoom(start,anchor,2));await wheel(p,600);near(await camera(p),start);
  const x=r.x+r.width*.7,y=r.y+r.height*.7;await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+20,y+15,{steps:4});await p.mouse.up();
  near(await camera(p),{...start,x:start.x+20,y:start.y+15});assert.deepEqual(await state(p),before);
  await p.screenshot({path:join(h.artifacts,'mouse-pan-zoom.png')});
 });
 await t.test('a tap selects; dragging from another neuron does not select; Escape and keyboard keep a usable view',async t=>{
  const p=await h.open(t);await load(p);await p.getByRole('button',{name:'Вписати схему',exact:true}).click();
  await p.getByRole('button',{name:'Нейрон h1,1',exact:true}).click();const before=await state(p),start=await camera(p);
  const node=p.getByRole('button',{name:'Нейрон y1',exact:true}).locator('circle'),r=await node.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+20,y+10,{steps:4});await p.mouse.up();
  near(await camera(p),{...start,x:start.x+20,y:start.y+10});assert.deepEqual(await state(p),before);
  let moved=await camera(p);await p.mouse.down();await p.mouse.move(x+40,y+30);await p.keyboard.press('Escape');await p.mouse.move(x+60,y+50);await p.mouse.up();near(await camera(p),moved);
  // Lifecycle fault injection, distinct from the native pointer paths above.
  await p.mouse.down();await p.mouse.move(x+70,y+55);await p.evaluate(()=>window.dispatchEvent(new Event('blur')));await p.mouse.up();near(await camera(p),moved);
  const fresh=await area(p).boundingBox(),fx=fresh.x+fresh.width/2,fy=fresh.y+fresh.height/2;
  await p.mouse.move(fx,fy);await p.mouse.down();await p.mouse.move(fx+10,fy+5);await p.mouse.up();moved={...moved,x:moved.x+10,y:moved.y+5};near(await camera(p),moved);
  await area(p).focus();await p.keyboard.press('ArrowRight');await p.keyboard.press('Shift+ArrowUp');near(await camera(p),{...moved,x:moved.x+10,y:moved.y-40});
  await p.keyboard.press('Home');const fitted=await camera(p);assert.ok(fitted.scale>0);await p.keyboard.press('+');assert.equal((await camera(p)).scale,fitted.scale*2);
  const far=p.getByRole('button',{name:'Нейрон h1,2',exact:true});await far.focus();const visible=await far.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.closest('.network-svg-scroll').getBoundingClientRect();return a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom;});assert.equal(visible,true);
  assert.deepEqual(await state(p),before);
 });
 await t.test('native touch pinch/pan, third-finger cancellation and a fresh gesture; page and model stay unchanged',async t=>{
  const p=await h.open(t,h.origin,false,{viewport:{width:390,height:844},hasTouch:true});await load(p);await p.getByRole('button',{name:'Вписати схему',exact:true}).click();await area(p).scrollIntoViewIfNeeded();
  const client=await p.context().newCDPSession(p),r=await area(p).boundingBox();
  const a={id:1,x:Math.floor(r.x+60),y:Math.floor(r.y+90)},b={id:2,x:Math.floor(r.x+180),y:a.y};
  const send=(type,points)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(q=>({...q,radiusX:1,radiusY:1,force:1}))});
  const before=await state(p),start=await camera(p),scroll=await p.evaluate(()=>scrollY);
  await send('touchStart',[a,b]);await send('touchMove',[{...a,x:a.x-5,y:a.y+10},{...b,x:b.x+25,y:b.y+10}]);await send('touchEnd',[]);
  const wanted=expectedZoom(start,{x:(a.x+b.x)/2-r.x,y:a.y-r.y},1.25);wanted.x+=10;wanted.y+=10;near(await camera(p),wanted);
  assert.equal(await p.evaluate(()=>scrollY),scroll);assert.deepEqual(await state(p),before);
  const saved=await camera(p);await send('touchStart',[a,b]);await send('touchMove',[{...a,y:a.y+15},{...b,y:b.y+15}]);
  await send('touchStart',[{...a,y:a.y+15},{...b,y:b.y+15},{id:3,x:a.x+60,y:a.y+60}]);near(await camera(p),saved);
  await send('touchCancel',[]);near(await camera(p),saved);
  await send('touchStart',[a]);await send('touchMove',[{...a,x:a.x+20}]);await send('touchEnd',[]);near(await camera(p),{...saved,x:saved.x+20});assert.deepEqual(await state(p),before);
  await p.screenshot({path:join(h.artifacts,'touch-pan-pinch.png'),fullPage:false});await client.detach();
 });
 await t.test('actual file replacement resets the camera and detaches the old gesture tail',async t=>{
  const p=await h.open(t);await load(p);await wheel(p,-600);const r=await area(p).boundingBox();
  await p.mouse.move(r.x+r.width*.5,r.y+r.height*.5);await p.mouse.down();await p.mouse.move(r.x+r.width*.5+20,r.y+r.height*.5+10);
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===2);
  const restored=await camera(p);await p.mouse.move(r.x+r.width*.5+60,r.y+r.height*.5+40);await p.mouse.up();near(await camera(p),restored);
  assert.equal((await state(p)).snapshot.document.network.inputs[0].value,2);assert.equal((await state(p)).snapshot.history.undoDepth,0);
 });
 await t.test('many exact outputs remain scrollable without consuming the diagram or obscuring selection',async t=>{
  const p=await h.open(t);await load(p);
  for(const width of [1366,1000]){
   await p.setViewportSize({width,height:768});
   await p.evaluate(()=>{
    const store=window.__plot.store;store.dispatch({type:'resize-network',inputs:2,hidden:[],outputs:32});
    const n=store.getSnapshot().document.network;
    store.dispatch({type:'batch',commands:n.layers[0].neurons.map(neuron=>({type:'network-value',id:neuron.bias.id,value:1.2345678901234567e123}))});
   });
   await p.waitForFunction(()=>{
    const outputs=[...document.querySelectorAll('[data-network-outputs] output')],s=window.__plot.store.getSnapshot(),r=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1);
    return document.querySelector('.network-diagram')?.getAttribute('aria-busy')==='false'&&outputs.length===32&&outputs.every(o=>o.querySelector('.readonly-number')?.title==='1.2345678901234567e+123')&&r&&Object.keys(s.versions).every(k=>s.versions[k]===r[k]);
   });
   const diagram=await area(p).boundingBox();assert.ok(diagram.height>=120,`diagram collapsed to ${diagram.height}`);
   const outputs=p.locator('[data-network-outputs]');
   const dimensions=await outputs.evaluate(el=>({height:el.clientHeight,scrollHeight:el.scrollHeight,width:el.clientWidth,scrollWidth:el.scrollWidth}));
   assert.ok(dimensions.height>0&&dimensions.height<diagram.height);assert.ok(dimensions.scrollHeight>dimensions.height);assert.ok(dimensions.scrollWidth<=dimensions.width+1);
   const outputRect=await outputs.boundingBox(),inspectorRect=await p.getByRole('button',{name:'Відкрити інспектор',exact:true}).boundingBox();
   assert.ok(outputRect.y+outputRect.height<=inspectorRect.y,'outputs overlap the inspector');
   await outputs.focus();await p.keyboard.press('End');await p.waitForFunction(()=>{const el=document.querySelector('[data-network-outputs]');return el.scrollTop>0;});
   await p.getByRole('button',{name:'Вписати схему',exact:true}).click();
   const node=p.getByRole('button',{name:'Нейрон y1',exact:true});await node.click();
   const n=(await state(p)).snapshot.document.network;assert.equal((await state(p)).snapshot.session.selectedNetworkId,n.layers[0].neurons[0].id);
   await p.screenshot({path:join(h.artifacts,`outputs-${width}.png`)});
  }
 });
});

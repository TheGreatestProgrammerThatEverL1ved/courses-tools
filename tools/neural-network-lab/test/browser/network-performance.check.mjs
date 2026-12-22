import assert from 'node:assert/strict';
import {test} from 'node:test';
import {writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createPlotHarness} from './plot-helpers.mjs';
import {reveal,chooseTheme} from './disclosures.mjs';
const fixture=new URL('../fixtures/persistence/c1-demonstration.nnlab.json',import.meta.url).pathname;
const snapshot=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
const rasterReady=p=>p.waitForFunction(()=>document.querySelector('[data-network-raster]')?.getAttribute('href')?.startsWith('blob:')&&document.querySelector('.network-diagram')?.getAttribute('aria-busy')==='false');

test('C1-PERF actual parallel diagram Worker, bounded DOM, precise selection and lifecycle',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'network-performance',[],'persistence-fixture'),p=await h.open(t);
 await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);await p.waitForFunction(()=>document.querySelector('[data-output-id="c1-y1"]')?.textContent==='y1 = 6');
 await p.evaluate(()=>window.__plot.store.dispatch({type:'resize-network',inputs:20,hidden:Array(10).fill(20),outputs:20}));await rasterReady(p);
 const n=(await snapshot(p)).document.network;
 assert.equal(await p.locator('[data-network-neuron]').count(),240);assert.ok(await p.locator('[data-network-edge]').count()<=1);
 assert.ok(await p.locator('.network-diagram *').count()<1200);
 const traffic=await p.evaluate(()=>window.__workerTraffic.map(w=>({requests:w.requests.map(r=>({type:r.type,diagram:!!r.color})),results:w.responses.map(r=>({diagram:!!r.blob,pixels:r.pixels}))})));
 assert.ok(traffic.some(w=>w.requests.some(r=>r.type==='evaluate')));assert.ok(traffic.some(w=>w.results.some(r=>r.diagram&&r.pixels<=4000000)));
 let sum=58;for(let l=1;l<10;l++)sum=20/(1+Math.exp(-sum));
  const actual=await p.locator('[data-output-id="c1-y1"]').evaluate(el=>el.querySelector('.readonly-number')?.title??el.textContent.split(' = ')[1]);assert.ok(Math.abs(Number(actual)-(sum+1))<1e-10);
 // Camera transforms the single world raster with the nodes; selecting a
 // horizontal first edge uses independent world coordinates (108,50).
 const point=await p.locator('[data-network-raster]').evaluate(el=>{const m=el.getScreenCTM();return {x:m.a*108+m.c*50+m.e,y:m.b*108+m.d*50+m.f};});
 await p.mouse.click(point.x,point.y);assert.equal((await snapshot(p)).session.selectedNetworkId,n.layers[0].neurons[0].weights[0].id);
 const beforeCamera=await snapshot(p),area=p.getByRole('application',{name:'Навігація схеми нейромережі',exact:true}),rect=await area.boundingBox(),bitmap=await p.locator('[data-network-raster]').getAttribute('href');
 const drawingRequests=await p.evaluate(()=>window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.color).length);
 await p.mouse.move(rect.x+rect.width*.5,rect.y+rect.height*.5);await p.mouse.wheel(0,-300);await p.mouse.down();await p.mouse.move(rect.x+rect.width*.5+20,rect.y+rect.height*.5+15,{steps:3});await p.mouse.up();
 await p.getByRole('button',{name:'Вписати схему',exact:true}).click();
 assert.deepEqual((await snapshot(p)).document,beforeCamera.document);assert.deepEqual((await snapshot(p)).history,beforeCamera.history);assert.equal(await p.locator('[data-network-raster]').getAttribute('href'),bitmap);
 assert.equal(await p.evaluate(()=>window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.color).length),drawingRequests);
 const picker=p.getByLabel('Шар вибору на схемі',{exact:true});await reveal(picker);await picker.selectOption(n.layers.at(-1).id);await p.getByLabel('Нейрон вибору на схемі',{exact:true}).selectOption(n.layers.at(-1).neurons[19].id);
 const edge=n.layers.at(-1).neurons[19].weights[18];await p.getByLabel('Елемент вибору на схемі',{exact:true}).selectOption(edge.id);assert.equal((await snapshot(p)).session.selectedNetworkId,edge.id);
 await picker.locator('xpath=ancestor::details').locator(':scope > summary').click();
 const url=await p.locator('[data-network-raster]').getAttribute('href');await chooseTheme(p,'dark');await p.waitForFunction(old=>document.querySelector('[data-network-raster]')?.getAttribute('href')!==old,url);await rasterReady(p);
 const measurements=await p.evaluate(async()=>{const times=[],store=window.__plot.store,model=store.getSnapshot().document.network;
  for(let i=0;i<12;i++){const v=store.getSnapshot().document.viewport,start=performance.now();store.dispatch({type:'set-viewport',viewport:{...v,xMin:v.xMin+.1,xMax:v.xMax+.1}});await new Promise(r=>requestAnimationFrame(r));times.push(performance.now()-start);if(store.getSnapshot().document.network!==model)throw Error('viewport copied network');}
  return {frameMs:times,domNodes:document.querySelectorAll('*').length,diagramNodes:document.querySelector('.network-diagram').querySelectorAll('*').length};
 });
 await writeFile(join(h.artifacts,'performance.json'),JSON.stringify(measurements,null,2));
 await rasterReady(p);
 const parameter=p.getByLabel('Параметр уздовж осі X',{exact:true});await reveal(parameter);
 await p.getByLabel('Шар параметра',{exact:true}).selectOption(n.layers.at(-1).id);await p.getByLabel('Нейрон параметра',{exact:true}).selectOption(n.layers.at(-1).neurons[19].id);await parameter.selectOption(edge.id);
 await p.getByLabel('Тип результату параметричного зрізу',{exact:true}).selectOption('loss');await p.getByLabel('Target y1',{exact:true}).fill('10');
 await p.getByRole('button',{name:'Додати параметричний зріз',exact:true}).click();await rasterReady(p);
 const mse=await p.evaluate(()=>{const s=window.__plot.store.getSnapshot(),id=s.session.selectedItemId,r=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1);return {id,value:r.network.points[id].coordinates[1]};});
 assert.ok(Math.abs(mse.value-((sum-9)**2+(sum-1)**2+18*sum**2)/20)<1e-9);
 measurements.mseFrameMs=await p.evaluate(async()=>{const frames=[];for(let i=0;i<12;i++){const store=window.__plot.store,v=store.getSnapshot().document.viewport,start=performance.now();store.dispatch({type:'set-viewport',viewport:{...v,xMin:v.xMin+.1,xMax:v.xMax+.1}});await new Promise(r=>requestAnimationFrame(r));frames.push(performance.now()-start);}return frames;});
 await writeFile(join(h.artifacts,'performance.json'),JSON.stringify(measurements,null,2));await rasterReady(p);
 const exportButton=p.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true});await reveal(exportButton);const downloading=p.waitForEvent('download');await exportButton.click();const bytes=await readFile(await(await downloading).path()),file=JSON.parse(bytes);
 assert.ok(file.requiredCapabilities.includes('network.parameter-slice.v1'));assert.equal(file.resources.length,0);assert.equal(bytes.includes(Buffer.from('blob:')),false);
 const fileMenu=p.locator('.header-menu').filter({has:exportButton});if(await fileMenu.evaluate(el=>el.open))await fileMenu.locator(':scope > summary').click();
 const fresh=await h.open(t);await fresh.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles({name:'large.nnlab.json',mimeType:'application/json',buffer:bytes});await rasterReady(fresh);assert.deepEqual((await snapshot(fresh)).document,(await snapshot(p)).document);
 await p.screenshot({path:join(h.artifacts,'large-dark.png')});
 const old=await p.locator('[data-network-raster]').getAttribute('href');await p.evaluate(()=>window.__plot.store.dispatch({type:'resize-network',inputs:2,hidden:[2],outputs:2}));
 await p.waitForFunction(()=>document.querySelector('.network-diagram')?.dataset.networkRender==='svg'&&!document.querySelector('[data-network-raster]'));
 assert.equal(await p.evaluate(async url=>{try{await fetch(url);return false;}catch{return true;}},old),true);
 assert.ok(await p.evaluate(()=>window.__workerTraffic.some(w=>w.terminated&&w.requests.some(r=>r.color))));
 // The full-world raster also has a strict pixel budget for tall legal
 // shapes; independent X/Y pixel scales preserve its world coordinates.
 await p.evaluate(()=>window.__plot.store.dispatch({type:'resize-network',inputs:32,hidden:[64,1,64,1,64,1,64,1,64,1,64],outputs:64}));await rasterReady(p);
 const tall=p.locator('[data-network-raster]');assert.equal(await tall.getAttribute('preserveAspectRatio'),'none');
 const pixels=await tall.evaluate(async el=>{const image=new Image();image.src=el.getAttribute('href');await image.decode();return image.naturalWidth*image.naturalHeight;});assert.ok(pixels<=4000000);
 await p.getByRole('button',{name:'1:1',exact:true}).click();const edgePoint=await tall.evaluate(el=>{const m=el.getScreenCTM();return {x:m.a*108+m.c*50+m.e,y:m.b*108+m.d*50+m.f};});
 await p.mouse.click(edgePoint.x,edgePoint.y);const latest=(await snapshot(p));assert.equal(latest.session.selectedNetworkId,latest.document.network.layers[0].neurons[0].weights[0].id);
});

test('C1-PERF diagram supersession/epoch/dispose and retry leave the model/editor usable',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'network-performance-lifecycle',[],'persistence-fixture'),p=await h.open(t);
 await p.addInitScript(()=>{
  window.__diagramCallbacks=[];window.__holdDiagram=true;window.__failDiagram=false;
  const Native=window.Worker;
  window.Worker=class extends Native{
   constructor(url,options){if(window.__failDiagram&&String(url).includes('diagram.worker'))throw Error('Injected diagram constructor failure');super(url,options);this.wrapped=new Map();}
   addEventListener(type,listener,options){if(type!=='message')return super.addEventListener(type,listener,options);const wrapped=event=>{const deliver=()=>typeof listener==='function'?listener.call(this,event):listener.handleEvent(event);if(window.__holdDiagram&&event.data.blob)window.__diagramCallbacks.push(deliver);else deliver();};this.wrapped??=new Map();this.wrapped.set(listener,wrapped);return super.addEventListener(type,wrapped,options);}
   removeEventListener(type,listener,options){return super.removeEventListener(type,this.wrapped?.get(listener)??listener,options);}
  };
 });
 await p.reload();await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);await p.waitForFunction(()=>document.querySelector('[data-output-id="c1-y1"]')?.textContent==='y1 = 6');
 await p.evaluate(()=>window.__plot.store.dispatch({type:'resize-network',inputs:20,hidden:[20,20],outputs:20}));await p.waitForFunction(()=>window.__diagramCallbacks.length>0);
 const input=p.getByLabel('Точне значення x1',{exact:true});await reveal(input);await input.fill('4');await input.press('Enter');assert.equal((await snapshot(p)).document.network.inputs[0].value,4);
 assert.equal(await p.locator('[data-network-raster]').count(),0);
 assert.equal(await p.evaluate(()=>window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.color).length),1); // only latest pending is retained
 await p.evaluate(()=>{const store=window.__plot.store;window.__largeForTest=store.getSnapshot().document.network;store.replaceDocument({...store.getSnapshot().document,network:undefined});window.__holdDiagram=false;window.__diagramCallbacks.splice(0).forEach(deliver=>deliver());});
 await p.waitForFunction(()=>!document.querySelector('.network-diagram'));assert.equal(await p.locator('[data-network-raster]').count(),0);
 assert.ok(await p.evaluate(()=>window.__workerTraffic.filter(w=>w.requests.some(r=>r.color)).every(w=>w.terminated)));
 await p.evaluate(()=>{window.__failDiagram=true;window.__plot.store.dispatch({type:'set-network',network:window.__largeForTest});});
 await p.getByRole('button',{name:'Повторити підготовку схеми',exact:true}).waitFor();
 const freshInput=p.getByLabel('Точне значення x1',{exact:true});await reveal(freshInput);await freshInput.fill('5');await freshInput.press('Enter');assert.equal((await snapshot(p)).document.network.inputs[0].value,5);
 await p.evaluate(()=>{window.__failDiagram=false;});await p.getByRole('button',{name:'Повторити підготовку схеми',exact:true}).click();await rasterReady(p);
 assert.ok(await p.locator('[data-network-neuron]').count()>50);
 await p.setViewportSize({width:1000,height:768});await rasterReady(p);await p.evaluate(()=>{window.__holdDiagram=true;});await chooseTheme(p,'dark');await p.waitForFunction(()=>window.__diagramCallbacks.length>0);
 const nav=p.getByRole('application',{name:'Навігація схеми нейромережі',exact:true});await nav.scrollIntoViewIfNeeded();const rect=await nav.boundingBox();
 await p.mouse.move(rect.x+rect.width*.7,rect.y+rect.height*.5);await p.mouse.down();await p.mouse.move(rect.x+rect.width*.7+20,rect.y+rect.height*.5+10,{steps:3});
 const camera=await nav.evaluate(el=>({x:el.dataset.networkX,y:el.dataset.networkY,dragging:el.dataset.dragging}));assert.equal(camera.dragging,'true');
 await p.evaluate(()=>{window.__holdDiagram=false;window.__diagramCallbacks.splice(0).forEach(deliver=>deliver());});await rasterReady(p);
 assert.deepEqual(await nav.evaluate(el=>({x:el.dataset.networkX,y:el.dataset.networkY,dragging:el.dataset.dragging})),camera);
 await p.mouse.move(rect.x+rect.width*.7+30,rect.y+rect.height*.5+20);await p.mouse.up();
});

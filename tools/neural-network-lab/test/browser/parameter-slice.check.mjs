import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createPlotHarness} from './plot-helpers.mjs';
import {reveal,chooseTheme,rowMenu} from './disclosures.mjs';
const fixture=new URL('../fixtures/persistence/c1-demonstration.nnlab.json',import.meta.url).pathname;
const snap=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
async function ready(p){await p.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),r=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1);return ['ready','partial'].includes(document.querySelector('.plot-panel')?.dataset.phase)&&r&&r.geometry?.viewport.width===Math.floor(document.querySelector('.plot-board').getBoundingClientRect().width)&&r.geometry.viewport.height===Math.floor(document.querySelector('.plot-board').getBoundingClientRect().height)&&Object.keys(s.versions).every(k=>r[k]===s.versions[k]);});}
async function curves(p,id,expected){const stats=await p.evaluate(()=>window.__plot.stats()),actual=stats.curves.filter(c=>c.itemId===id);assert.ok(actual.length);for(const c of actual)for(let i=0;i<c.x.length;i++)assert.ok(Math.abs(c.y[i]-expected(c.x[i]))<1e-8);return stats;}
test('C1-LINK real Worker/UI: parameter, hidden/output, MSE targets, edits/history/source fence and native file roundtrip',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'parameter-slice',[],'persistence-fixture');
 const p=await h.open(t,h.origin,true);await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);await ready(p);
 const parameter=p.getByLabel('Параметр уздовж осі X',{exact:true}),result=p.getByLabel('Результат параметричного зрізу',{exact:true});
 await reveal(parameter);await parameter.selectOption('c1-h1-w1');await p.getByLabel('Тип результату параметричного зрізу',{exact:true}).selectOption('loss');
 await p.getByLabel('Target y1',{exact:true}).fill('2');await p.getByLabel('Target y2',{exact:true}).fill('1');
 const model=(await snap(p)).document.network;await p.getByRole('button',{name:'Додати параметричний зріз',exact:true}).click();await ready(p);
 const id=(await snap(p)).session.selectedItemId;await curves(p,id,x=>10*x*x);
 assert.deepEqual((await snap(p)).document.network,model);
 assert.deepEqual((await p.evaluate(()=>window.__plot.stats())).points.find(p=>p.itemId===id+':current').coordinates,[1,10]);
 const row=p.locator(`[data-item-id="${id}"]`);await rowMenu(row);assert.match(await row.locator('[data-parameter-slice]').textContent(),/Targets: y1 = 2; y2 = 1/);await row.locator('.item-menu > summary').click();
 await p.getByLabel('Target y1',{exact:true}).fill('3');await p.getByRole('button',{name:'Оновити вибраний зріз',exact:true}).click();await ready(p);await curves(p,id,x=>((4*x-1)**2+(2*x)**2)/2);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await ready(p);await curves(p,id,x=>10*x*x);
 await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await ready(p);
 const exported=p.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true});await reveal(exported);const next=p.waitForEvent('download');await exported.click();const file=await next,bytes=await readFile(await file.path()),data=JSON.parse(bytes);assert.ok(data.requiredCapabilities.includes('network.parameter-slice.v1'));
 const fresh=await h.open(t);await fresh.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles({name:'slice.nnlab.json',mimeType:'application/json',buffer:bytes});await ready(fresh);
 assert.deepEqual((await snap(fresh)).document,(await snap(p)).document);await curves(fresh,id,x=>((4*x-1)**2+(2*x)**2)/2);
 // Target update and activation update supersede held prior results; old delivery cannot restore an earlier curve.
 await p.evaluate(()=>window.__hold=true);const activation=p.getByLabel('Активація шару 1',{exact:true});await reveal(activation);await activation.selectOption('sigmoid');await p.waitForFunction(()=>window.__delayed.length>0);
 await reveal(parameter);await p.getByLabel('Target y1',{exact:true}).fill('2');await p.getByRole('button',{name:'Оновити вибраний зріз',exact:true}).click();
 await p.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).reverse().forEach(f=>f());});await ready(p);
 const sigmoid=x=>1/(1+Math.exp(-x)),s2=sigmoid(1);await curves(p,id,x=>((2*sigmoid(2*x+1)-s2-1)**2+(sigmoid(2*x+1)+s2-2)**2)/2);
 // UI creates a hidden-neuron curve from bias without changing inputs or other parameters.
 await parameter.selectOption('c1-h1-bias');await p.getByLabel('Тип результату параметричного зрізу',{exact:true}).selectOption('a');await p.getByLabel('Шар результату зрізу',{exact:true}).selectOption('c1-hidden');await result.selectOption('c1-h1');await p.getByRole('button',{name:'Додати параметричний зріз',exact:true}).click();await ready(p);const hidden=(await snap(p)).session.selectedItemId;await curves(p,hidden,x=>sigmoid(3+x));
 await p.screenshot({path:join(h.artifacts,'parameter-mse-wide.png'),fullPage:true});await p.setViewportSize({width:390,height:844});await chooseTheme(p,'dark');await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await ready(p);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await p.screenshot({path:join(h.artifacts,'parameter-mse-narrow.png'),fullPage:true});
});

test('C1 finite extreme MSE and independent copy survive actual file/UI/Worker path',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'parameter-mse-extreme',[],'persistence-fixture'),p=await h.open(t);
 const data=JSON.parse(await readFile(fixture,'utf8')),n=data.document.network;
 n.layers=[n.layers.at(-1)];
 for(const [index,neuron] of n.layers[0].neurons.entries()){
  neuron.bias.value=index===0?1.5e154:0;
  neuron.weights.forEach((w,i)=>{w.from=n.inputs[i].id;w.value=0;});
 }
 data.document.items=data.document.items.filter(i=>!i.binding);
 data.selection.selectedItemId=null;data.selection.selectedNetworkId=null;data.bindingStates=[];
 await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles({name:'extreme.nnlab.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});await ready(p);
 const parameter=p.getByLabel('Параметр уздовж осі X',{exact:true});await reveal(parameter);await p.getByLabel('Нейрон параметра',{exact:true}).selectOption('c1-y2');await parameter.selectOption('c1-y2-bias');
 await p.getByLabel('Тип результату параметричного зрізу',{exact:true}).selectOption('loss');
 await p.getByRole('button',{name:'Додати параметричний зріз',exact:true}).click();await ready(p);
 const id=(await snap(p)).session.selectedItemId;
 const last=()=>p.evaluate(()=>window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1));
 const value=(await last()).network.points[id].coordinates[1];assert.ok(Math.abs(value/1.125e308-1)<2e-14);
 const row=p.locator(`[data-item-id="${id}"]`);await rowMenu(row);await row.getByRole('button',{name:'Створити незалежну копію',exact:true}).click();await ready(p);
 const copy=(await snap(p)).document.items.at(-1);assert.equal(copy.binding,undefined);
 // Probe the independent expression at the current parameter through the
 // ordinary numeric-point Worker path, outside the renderer's visible box.
 await p.evaluate(({id,source})=>window.__plot.store.setItemSource(id,source),{id:copy.id,source:`(0,${copy.source.slice(2).replace(/\bx\b/g,'0')})`});await ready(p);
 const point=(await last()).geometry.curves.find(c=>c.id===copy.id).result;assert.ok(point.ok,JSON.stringify(point));
 assert.ok(Math.abs(point.value.coordinates[1]/1.125e308-1)<2e-14);
});

test('C1 hierarchical slice selectors bound each list and restore saved IDs across selection/history/resize',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'parameter-hierarchy',[],'persistence-fixture'),p=await h.open(t);
 await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);await ready(p);
 await p.evaluate(()=>window.__plot.store.dispatch({type:'resize-network',inputs:20,hidden:[20,20],outputs:20}));await ready(p);
 const n=(await snap(p)).document.network,[first,second,output]=n.layers;
 const parameter=p.getByLabel('Параметр уздовж осі X',{exact:true});await reveal(parameter);
 const initial=await snap(p),xLayer=p.getByLabel('Шар параметра',{exact:true}),xNeuron=p.getByLabel('Нейрон параметра',{exact:true}),kind=p.getByLabel('Тип результату параметричного зрізу',{exact:true});
 assert.equal(await xLayer.locator('option').count(),3);assert.equal(await xNeuron.locator('option').count(),20);assert.equal(await parameter.locator('option').count(),21);
 await xLayer.selectOption(second.id);const owner=second.neurons[19],weight=owner.weights[18];await xNeuron.selectOption(owner.id);await parameter.selectOption(weight.id);
 await p.getByLabel('Шар результату зрізу',{exact:true}).selectOption(first.id);await p.getByLabel('Результат параметричного зрізу',{exact:true}).selectOption(first.neurons[18].id);
 assert.deepEqual((await snap(p)).document,initial.document);assert.deepEqual((await snap(p)).history,initial.history);
 await p.getByRole('button',{name:'Додати параметричний зріз',exact:true}).click();await ready(p);
 const id=(await snap(p)).session.selectedItemId,binding=(await snap(p)).document.items.find(i=>i.id===id).binding;
 assert.equal(binding.parameterId,weight.id);assert.equal(binding.neuronId,first.neurons[18].id);
 await kind.selectOption('loss');await p.getByLabel('Target y20',{exact:true}).fill('7');await p.getByRole('button',{name:'Оновити вибраний зріз',exact:true}).click();await ready(p);
 assert.equal((await snap(p)).document.items.find(i=>i.id===id).binding.targets.at(-1).value,7);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await ready(p);
 await p.waitForFunction(()=>document.querySelector('[aria-label="Тип результату параметричного зрізу"]')?.value==='a');
 assert.equal(await xLayer.inputValue(),second.id);assert.equal(await xNeuron.inputValue(),owner.id);assert.equal(await parameter.inputValue(),weight.id);assert.equal(await p.getByLabel('Шар результату зрізу',{exact:true}).inputValue(),first.id);
 await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await ready(p);assert.equal(await kind.inputValue(),'loss');assert.equal(await p.getByLabel('Target y20',{exact:true}).inputValue(),'7');
 // Removed owners fall back to existing local choices; undo recovers the
 // original stable binding IDs rather than rebinding to a different neuron.
 await p.evaluate(()=>window.__plot.store.dispatch({type:'resize-network',inputs:2,hidden:[],outputs:2}));await ready(p);
 assert.equal(await xLayer.inputValue(),output.id);assert.equal(await parameter.locator('option').count(),3);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await ready(p);assert.equal(await parameter.inputValue(),weight.id);
 await xLayer.scrollIntoViewIfNeeded();await p.screenshot({path:join(h.artifacts,'hierarchical-slice.png'),fullPage:false});
});

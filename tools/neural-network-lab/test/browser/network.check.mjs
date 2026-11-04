import { chooseTheme } from './disclosures.mjs';
import { reveal, rowMenu, preset } from './disclosures.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { createPlotHarness, publication } from './plot-helpers.mjs';
async function current(page){await page.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),requests=window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate'),result=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1);return result&&result.requestId===requests.at(-1)?.requestId&&Object.keys(s.versions).every(k=>result[k]===s.versions[k])&&['ready','partial','error'].includes(document.querySelector('.plot-panel')?.dataset.phase)&&document.querySelector('.network-diagram')?.getAttribute('aria-busy')==='false';});}
const snapshot=page=>page.evaluate(()=>window.__plot.store.getSnapshot());
async function exact(page,label,value){const field=page.getByLabel(`Точне значення ${label}`,{exact:true}).first();await reveal(field);await field.fill(String(value));await field.press('Enter');await current(page);}
async function selectNeuron(page,label){await page.getByRole('button',{name:'Вписати схему',exact:true}).click();await page.getByRole('button',{name:`Нейрон ${label}`,exact:true}).click();const details=page.locator('.parameter-section');if(!await details.evaluate(el=>el.open))await details.locator(':scope > summary').click();}
const close=(a,b)=>assert.ok(Math.abs(a-b)<=1e-8,`${a} != ${b}`);

test('package/P2: реальний UI → network Worker → renderer', {timeout:180000},async t=>{
 const h=await createPlotHarness(t,'package-p2');
 await t.test('A04/05/06: контрольна мережа, forward/curve/current point, Identity=10, exact parameter outside slider',async t=>{
  const page=await h.open(t);await preset(page,'Контрольний приклад');await current(page);
  let p=await publication(page),s=await snapshot(page),n=s.document.network,output=n.layers[1].neurons[0].id;
  close(p.network.forward.neurons[output].a.value,.00669254502205793);assert.equal(p.geometry.curves.length,1);
  await exact(page,'x1',2);p=await publication(page);close(p.network.forward.neurons[output].a.value,.9866142981514305);
  let stats=await page.evaluate(()=>window.__plot.stats());close(stats.points[0].coordinates[0],2);close(stats.points[0].coordinates[1],.9866142981514305);assert.ok(stats.curves.length>0);
  for(const c of stats.curves)for(let i=0;i<c.x.length;i++)close(c.y[i],1/(1+Math.exp(-(5*c.x[i]-5)))-1/(1+Math.exp(-(5*c.x[i]-15))));
  const params=n.layers;await reveal(page.getByLabel('Активація шару 1',{exact:true}));await page.getByLabel('Активація шару 1',{exact:true}).selectOption('identity');await current(page);p=await publication(page);close(p.network.forward.neurons[output].a.value,10);for(const seg of p.geometry.curves[0].result.value.segments)for(const [,y] of seg)close(y,10);
  await page.getByLabel('Активація шару 1',{exact:true}).selectOption('sigmoid');await current(page);assert.deepEqual((await snapshot(page)).document.network.layers,params);
  await selectNeuron(page,'h1,1');await exact(page,'bias h1,1',-25.125);s=await snapshot(page);assert.equal(s.document.network.layers[0].neurons[0].bias.value,-25.125);assert.equal(s.document.network.layers[0].neurons[1].bias.value,-15);
  const before=s.document;const field=page.getByLabel('Точне значення bias h1,1',{exact:true}).first();await field.fill('1e-');await field.press('Enter');assert.deepEqual((await snapshot(page)).document,before);await field.press('Escape');
  await page.screenshot({path:join(h.artifacts,'network-light.png'),fullPage:true});
 });
 await t.test('A04 architecture 1–2–2–1, 0 hidden, input/output resize; signed edge keyboard selection and inspector',async t=>{
  const page=await h.open(t);await preset(page,'Створити 1–2–2–1');await current(page);assert.equal(await page.locator('[data-network-neuron]').count(),6);
  await page.getByLabel('Кількість входів',{exact:true}).fill('2');await page.getByLabel('Кількість виходів',{exact:true}).fill('2');await page.getByLabel('Приховані шари',{exact:true}).fill('');await page.getByRole('button',{name:'Застосувати архітектуру',exact:true}).click();await current(page);assert.equal(await page.locator('[data-network-neuron]').count(),4);
  const edge=page.locator('[data-network-edge]').first();await edge.focus();await page.keyboard.press('Enter');assert.equal(await edge.getAttribute('aria-pressed'),'true');assert.match(await page.locator('.parameter-inspector').textContent(),/Початок: x1 → кінець: y1/);
  await exact(page,'w x1 → y1',-2);assert.match(await page.locator('.parameter-inspector').textContent(),/weight = -2/);assert.ok(await page.locator('[data-network-edge]').first().getByText('-2',{exact:true}).isVisible());
  await page.getByRole('button',{name:'Відкрити інспектор',exact:true}).click();assert.equal(await page.getByRole('dialog').count(),1);await page.getByRole('dialog').getByRole('button',{name:'Закрити',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Відкрити інспектор',exact:true}).evaluate(e=>e===document.activeElement),true);
 });
 await t.test('A07 2-input/2-output slice through UI, point matches forward, fixed inputs change curve',async t=>{
  const page=await h.open(t);await preset(page,'Створити 1–2–1');await current(page);
  await page.getByLabel('Кількість входів',{exact:true}).fill('2');await page.getByLabel('Кількість виходів',{exact:true}).fill('2');await page.getByLabel('Приховані шари',{exact:true}).fill('');await page.getByRole('button',{name:'Застосувати архітектуру',exact:true}).click();await current(page);
  await reveal(page.getByLabel('Показати y2',{exact:true}));await page.getByLabel('Показати y2',{exact:true}).check();await current(page);
  await exact(page,'x1',3);await exact(page,'x2',4);await selectNeuron(page,'y1');await exact(page,'w x1 → y1',2);await exact(page,'w x2 → y1',-1);await exact(page,'bias y1',5);
  let p=await publication(page),n=(await snapshot(page)).document.network,[a,b]=n.layers[0].neurons;close(p.network.forward.neurons[a.id].a.value,7);close(p.network.forward.neurons[b.id].a.value,7);
  assert.equal(p.geometry.curves.length,2);assert.match(await page.locator('[data-slice-label]').textContent(),/x1.*x2 = 4/);
  const curve=p.geometry.curves.find(c=>c.source.includes(a.id));for(const seg of curve.result.value.segments)for(const [x,y] of seg)close(y,2*x+1);
  await page.getByLabel('Змінний вхід зрізу',{exact:true}).selectOption(n.inputs[1].id);await current(page);p=await publication(page);for(const point of Object.values(p.network.points))assert.equal(point.coordinates[0],4);
  const swapped=p.geometry.curves.find(c=>c.source.includes(a.id));for(const seg of swapped.result.value.segments)for(const [x,y] of seg)close(y,11-x);
  await exact(page,'x1',5);p=await publication(page);for(const seg of p.geometry.curves.find(c=>c.source.includes(a.id)).result.value.segments)for(const [x,y] of seg)close(y,15-x);
 });
 await t.test('linked z/h/y shared selection, styles/visibility, independent copy, source deletion/Undo',async t=>{
  const page=await h.open(t);await preset(page,'Контрольний приклад');await current(page);await selectNeuron(page,'h1,2');
  await page.getByRole('button',{name:'Додати z(x)',exact:true}).click();await current(page);await page.getByRole('button',{name:'Додати h1,2(x)',exact:true}).click();await current(page);
  const s=await snapshot(page),n=s.document.network,linked=s.document.items.find(i=>i.binding?.neuronId===n.layers[0].neurons[1].id&&i.binding.quantity==='a'),row=page.locator(`.calculator-item[data-item-id="${linked.id}"]`);
  await rowMenu(row);await row.getByRole('button',{name:/Обрати рядок/}).click();assert.equal((await snapshot(page)).session.selectedNetworkId,linked.binding.neuronId);
  const requests=await page.evaluate(()=>window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate').length);
  await page.getByText('Вигляд кривої',{exact:true}).click();await page.getByLabel('Товщина лінії (px)',{exact:true}).fill('4');await page.getByLabel('Показувати графік',{exact:true}).uncheck();
  await page.waitForFunction(id=>window.__plot.stats().curves.filter(c=>c.itemId===id).every(c=>c.visible==='hidden'),linked.id);
  assert.equal(await page.evaluate(()=>window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate').length),requests);
  const independentOutput=n.layers.at(-1).neurons[0].id;close((await publication(page)).network.forward.neurons[independentOutput].a.value,.00669254502205793);
  await page.getByLabel('Показувати графік',{exact:true}).check();
  await row.getByRole('button',{name:'Створити незалежну копію',exact:true}).click();await current(page);let after=await snapshot(page),copy=after.document.items.at(-1);assert.equal(copy.binding,undefined);const source=copy.source;
  await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(page);await page.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await current(page);
  await page.getByLabel('Приховані шари',{exact:true}).fill('1');await page.getByRole('button',{name:'Застосувати архітектуру',exact:true}).click();await current(page);assert.match(await row.textContent(),/missing-source/);assert.equal((await snapshot(page)).document.items.at(-1).source,source);
  await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(page);assert.ok(!(await row.textContent()).includes('missing-source'));assert.ok((await publication(page)).geometry.curves.some(c=>c.id===linked.id));
  await page.getByRole('button',{name:'Видалити мережу',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('[data-network-neuron]').length===0);await page.waitForFunction(()=>document.querySelector('.plot-panel').dataset.phase!=='waiting');assert.equal((await snapshot(page)).document.items.at(-1).source,source);
  const independent=await publication(page),copiedCurve=independent.geometry.curves.find(c=>c.id===copy.id);assert.ok(copiedCurve?.result.ok);for(const segment of copiedCurve.result.value.segments)for(const [x,y] of segment)close(y,1/(1+Math.exp(-(5*x-15))));
 });
 await t.test('slider one Undo, Escape/interrupted tail, random action only, theme/narrow stability',async t=>{
  const page=await h.open(t);await preset(page,'Контрольний приклад');await current(page);await selectNeuron(page,'h1,1');
  const slider=page.getByRole('slider',{name:'Слайдер bias h1,1',exact:true}).first();await slider.focus();const before=await snapshot(page);await page.keyboard.press('ArrowRight');await current(page);assert.equal((await snapshot(page)).history.undoDepth,before.history.undoDepth+1);
  await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(page);assert.deepEqual((await snapshot(page)).document.network,before.document.network);
  await slider.scrollIntoViewIfNeeded();const box=await slider.boundingBox(),y=box.y+box.height/2;await page.mouse.move(box.x+box.width*.4,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.7,y);await page.keyboard.press('Escape');await page.mouse.move(box.x+box.width*.9,y);await page.mouse.up();await current(page);assert.deepEqual((await snapshot(page)).document.network,before.document.network);
  await page.mouse.move(box.x+box.width*.4,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.6,y);
  await page.evaluate(document=>window.__plot.store.replaceDocument(document),before.document);await page.mouse.move(box.x+box.width*.9,y);await page.mouse.up();await current(page);assert.deepEqual((await snapshot(page)).document.network,before.document.network);assert.equal((await snapshot(page)).history.transactionActive,false);
  const network=(await snapshot(page)).document.network;await chooseTheme(page,'dark');assert.deepEqual((await snapshot(page)).document.network,network);
  await page.setViewportSize({width:390,height:844});await current(page);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual((await snapshot(page)).document.network,network);
  await page.screenshot({path:join(h.artifacts,'network-narrow-dark.png'),fullPage:true});
  await page.getByText('Випадкові параметри',{exact:true}).click();await page.getByLabel('scale weights',{exact:true}).fill('0');await page.getByLabel('offset weights',{exact:true}).fill('-2');await page.getByRole('button',{name:'Рандомізувати параметри',exact:true}).click();await current(page);assert.ok((await snapshot(page)).document.network.layers.every(l=>l.neurons.every(neuron=>neuron.weights.every(w=>w.value===-2))));
 });
 await t.test('A08 held out-of-order/duplicate, delete/epoch/dispose cannot revive stale bindings or geometry',async t=>{
  const page=await h.open(t,h.origin,true);await preset(page,'Контрольний приклад');await current(page);
  await page.evaluate(()=>window.__hold=true);const exactInput=page.getByLabel('Точне значення x1',{exact:true}).first();await reveal(exactInput);await exactInput.fill('2');await exactInput.press('Enter');await page.waitForFunction(()=>window.__delayed.length>0);
  assert.match(await page.locator('.network-diagram').textContent(),/Оновлюється/);
  const stale=await page.evaluate(()=>({stats:window.__plot.stats(),opacity:getComputedStyle(document.querySelector('.plot-renderer')).opacity}));assert.ok(stale.stats.curves.length>0);assert.equal(stale.stats.points[0].coordinates[0],0);assert.equal(Number(stale.opacity),.55);await exactInput.fill('4');await exactInput.press('Enter');
  await page.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).reverse().forEach(deliver=>{deliver();deliver();});});await current(page);let p=await publication(page);assert.equal(Object.values(p.network.forward.inputs)[0],4);
  await page.evaluate(()=>window.__hold=true);await exactInput.fill('3');await exactInput.press('Enter');await page.waitForFunction(()=>window.__delayed.length>0);await page.getByRole('button',{name:'Видалити мережу',exact:true}).click();
  await page.evaluate(()=>{const s=window.__plot.store;s.replaceDocument(s.getSnapshot().document);window.__hold=false;window.__delayed.splice(0).reverse().forEach(deliver=>{deliver();deliver();});});
  await page.waitForFunction(()=>document.querySelector('.plot-panel').dataset.phase!=='waiting');assert.equal(await page.locator('[data-network-neuron]').count(),0);assert.equal((await page.evaluate(()=>window.__plot.stats())).points.length,0);
  await page.evaluate(()=>window.__plot.unmount());assert.equal((await page.evaluate(()=>window.__plot.stats())).active,0);
 });
 await t.test('production bundle network uses module Worker, point and forward visible',async t=>{
  const page=await h.open(t,h.productOrigin);await preset(page,'Контрольний приклад');await page.waitForFunction(()=>document.querySelector('.network-diagram')?.getAttribute('aria-busy')==='false'&&document.querySelector('[data-network-outputs]')?.textContent.includes('0.006692545'));
  assert.equal(await page.locator('.numeric-plot-point').count(),1);await reveal(page.getByLabel('Точне значення x1',{exact:true}).first());await page.getByLabel('Точне значення x1',{exact:true}).first().fill('2');await page.getByLabel('Точне значення x1',{exact:true}).first().press('Enter');await page.waitForFunction(()=>document.querySelector('[data-network-outputs]')?.textContent.includes('0.986614298'));
 });
});

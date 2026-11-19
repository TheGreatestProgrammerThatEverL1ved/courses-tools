import { chooseTheme } from './disclosures.mjs';
import { reveal, rowMenu, preset } from './disclosures.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,publication} from './plot-helpers.mjs';
const rows=page=>page.locator('.calculator-item[data-item-kind="math"]');
async function paste(field,text){await field.evaluate((field,text)=>{const data=new DataTransfer();data.setData('text/plain',text);field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));},text);}
async function edit(field,source){await field.evaluate((f,s)=>{f.setValue(s);f.dispatchEvent(new InputEvent('input',{bubbles:true}));},source);}
async function current(page){await page.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),p=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1);return p&&Object.keys(s.versions).every(k=>p[k]===s.versions[k])&&['ready','partial','domain','error'].includes(document.querySelector('.plot-panel').dataset.phase);});}
async function scene(page,text){await paste(page.locator('math-field').first(),text);await current(page);}
async function state(page){return page.evaluate(()=>({snapshot:window.__plot.store.getSnapshot(),stats:window.__plot.stats(),requests:window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate').length}));}
async function pick(page,i){await rowMenu(rows(page).nth(i));await rows(page).nth(i).getByRole('button',{name:/Обрати рядок/}).click();}

test('package/P1: список → MathLive → shared Worker → numeric renderer', {timeout:180000},async t=>{
 const h=await createPlotHarness(t,'package-p1');
 await t.test('A02/A03: одночасні криві й точка, незалежні styles/labels/visibility без requests; приховане визначення',async t=>{
  const page=await h.open(t);await scene(page,'f(x)=x^2\ng(x)=2x+1\n(2,4)');assert.equal(await rows(page).count(),3);
  const start=await state(page);assert.equal(start.stats.points.length,1);assert.deepEqual(start.stats.points[0].coordinates,[2,4]);
  const ids=start.snapshot.document.items.map(i=>i.id);assert.ok(start.stats.curves.some(c=>c.itemId===ids[0]));assert.ok(start.stats.curves.some(c=>c.itemId===ids[1]));assert.equal(start.stats.points[0].itemId,ids[2]);
  for(const c of start.stats.curves)for(let i=1;i<c.x.length-1;i++)assert.ok(Math.abs(c.y[i]-(c.itemId===ids[0]?c.x[i]**2:2*c.x[i]+1))<0.1);
  await pick(page,0);await page.getByText('Вигляд кривої',{exact:true}).click();await page.getByLabel('Колір лінії',{exact:true}).selectOption('custom');await page.getByLabel('Товщина лінії (px)').fill('4');await page.getByLabel('Текст підпису кривої').fill('f');await page.getByLabel('Показувати графік',{exact:true}).uncheck();
  await page.waitForFunction(id=>window.__plot.stats().curves.filter(c=>c.itemId===id).every(c=>c.visible==='hidden'),ids[0]);
  let after=await state(page);assert.equal(after.requests,start.requests);assert.equal(after.snapshot.document.items[1].curveStyle.width,2);assert.equal(after.snapshot.document.items[0].curveStyle.width,4);
  await edit(rows(page).nth(1).locator('math-field'),'g(x)=f(x)+1');await current(page);
  const pub=await publication(page),g=pub.geometry.curves.find(c=>c.id===ids[1]);assert.ok(g.result.ok);for(const segment of g.result.value.segments)for(const [x,y] of segment)assert.ok(Math.abs(y-(x*x+1))<0.1);
  assert.equal((await state(page)).snapshot.document.items[0].visible,false);
  await pick(page,2);assert.match(await page.locator('.plot-fit-target').textContent(),/рядок 3/);await page.getByLabel('Показувати графік',{exact:true}).check();
  await page.screenshot({path:join(h.artifacts,'multi-light.png'),fullPage:true});
 });
 await t.test('scalar slider/exact: a=2 → -3, dependent y=ax and (a,a²), one history gesture, invalid drafts',async t=>{
  const page=await h.open(t);await scene(page,'a=2\ny=ax\n(a,a^2)');assert.deepEqual((await state(page)).stats.points[0].coordinates,[2,4]);
  const slider=page.getByRole('slider',{name:'Слайдер a'});await slider.focus();const before=await state(page);await page.keyboard.press('ArrowLeft');await current(page);let after=await state(page);assert.equal(after.snapshot.history.undoDepth,before.snapshot.history.undoDepth+1);assert.deepEqual(after.stats.points[0].coordinates,[1,1]);
  const exact=page.getByLabel('Точне значення a',{exact:true});await exact.fill('-3');await exact.press('Enter');await current(page);after=await state(page);assert.deepEqual(after.stats.points[0].coordinates,[-3,9]);
  const pub=await publication(page),curve=pub.geometry.curves.find(r=>r.source==='y=ax');for(const seg of curve.result.value.segments)for(const [x,y] of seg)assert.ok(Math.abs(y+3*x)<1e-10);
  const valid=after.snapshot.document;await exact.fill('1e-');await exact.press('Enter');assert.deepEqual((await state(page)).snapshot.document,valid);await exact.press('Escape');
  await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(page);assert.deepEqual((await state(page)).stats.points[0].coordinates,[1,1]);
  await page.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await current(page);assert.deepEqual((await state(page)).stats.points[0].coordinates,[-3,9]);
  await page.getByText('Межі та крок слайдера',{exact:true}).click();await rows(page).first().getByLabel('min',{exact:true}).fill('-5');await rows(page).first().getByLabel('max',{exact:true}).fill('5');await rows(page).first().getByLabel('step',{exact:true}).fill('0.25');const count=(await state(page)).requests;await page.getByRole('button',{name:'Застосувати межі'}).click();assert.equal((await state(page)).requests,count);
 });
 await t.test('scalar pointer gesture: one commit, Escape rollback, stale tails and source interruption',async t=>{
  const page=await h.open(t);await scene(page,'a=2\ny=ax\n(a,a^2)');
  const slider=page.getByRole('slider',{name:'Слайдер a'});await slider.scrollIntoViewIfNeeded();
  const box=await slider.boundingBox(),y=box.y+box.height/2;
  const before=await state(page);await page.mouse.move(box.x+box.width*.6,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.8,y,{steps:4});await page.mouse.up();await current(page);
  const committed=await state(page);assert.equal(committed.snapshot.history.undoDepth,before.snapshot.history.undoDepth+1);assert.equal(committed.snapshot.history.transactionActive,false);
  const a=Number(committed.snapshot.document.items[0].source.split('=')[1]);assert.ok(a>2);assert.deepEqual(committed.stats.points[0].coordinates,[a,a*a]);
  await page.mouse.move(box.x+box.width*.8,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.3,y,{steps:4});await page.keyboard.press('Escape');
  await page.mouse.move(box.x+box.width*.9,y,{steps:3});await page.mouse.up();await current(page);assert.deepEqual((await state(page)).snapshot.document,committed.snapshot.document);assert.equal((await state(page)).snapshot.history.undoDepth,committed.snapshot.history.undoDepth);
  await page.mouse.move(box.x+box.width*.7,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.4,y,{steps:3});await edit(rows(page).first().locator('math-field'),'a=-3');
  await page.mouse.move(box.x+box.width*.9,y,{steps:3});await page.mouse.up();await current(page);assert.equal((await state(page)).snapshot.document.items[0].source,'a=-3');assert.deepEqual((await state(page)).stats.points[0].coordinates,[-3,9]);
 });
 await t.test('f(3)=9, reorder, delete/Undo, conflicts/cycles local, independent rows',async t=>{
  const page=await h.open(t);await scene(page,'f(x)=x^2\nf(3)\n7');assert.equal(await rows(page).nth(1).locator('.row-result').textContent(),'= 9');
  const before=await state(page);await rowMenu(rows(page).nth(1));await rows(page).nth(1).getByLabel('Перемістити item вище',{exact:true}).click();assert.equal((await state(page)).requests,before.requests);assert.equal(await rows(page).nth(0).locator('.row-result').textContent(),'= 9');
  await rowMenu(rows(page).nth(1));await rows(page).nth(1).getByLabel('Видалити item',{exact:true}).click();await current(page);assert.match(await rows(page).nth(0).locator('.row-result').textContent(),/ambiguous-call-or-product/);assert.equal(await rows(page).nth(1).locator('.row-result').textContent(),'= 7');
  await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(page);assert.equal(await rows(page).first().locator('.row-result').textContent(),'= 9');
  await rowMenu(rows(page).nth(1));await rows(page).nth(1).getByLabel('Дублювати item',{exact:true}).click();await current(page);assert.match(await rows(page).nth(1).locator('.row-result').textContent(),/duplicate-definition/);assert.equal(await rows(page).last().locator('.row-result').textContent(),'= 7');
  await edit(rows(page).nth(1).locator('math-field'),'a=b');await edit(rows(page).nth(2).locator('math-field'),'b=a');await current(page);assert.match(await rows(page).nth(1).locator('.row-result').textContent(),/cyclic-dependency/);assert.equal(await rows(page).last().locator('.row-result').textContent(),'= 7');
 });
 await t.test('list/folders/notes/copy/paste atomicity and native MathLive focus across rows',async t=>{
  const page=await h.open(t);await scene(page,'x\nx+1');let before=await state(page);await paste(rows(page).first().locator('math-field'),'2\n1+');assert.deepEqual((await state(page)).snapshot.document,before.snapshot.document);assert.equal(await rows(page).count(),2);
  await paste(rows(page).first().locator('math-field'),'2\n3');await current(page);assert.equal(await rows(page).count(),4);await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(page);assert.equal(await rows(page).count(),2);
  await page.getByRole('button',{name:'Додати папку',exact:true}).click();await page.getByLabel('Назва папки',{exact:true}).fill('Приклад');await page.getByRole('button',{name:'Додати нотатку',exact:true}).click();await page.getByLabel('Текст нотатки',{exact:true}).fill('<img src=x onerror=alert(1)>');assert.equal(await page.locator('.calculator-item img').count(),0);
  const folder=(await state(page)).snapshot.document.items.find(i=>i.kind==='folder'),movingId=await rows(page).first().getAttribute('data-item-id'),moving=page.locator(`.calculator-item[data-item-id="${movingId}"]`);await rowMenu(moving);await moving.getByLabel('Папка item',{exact:true}).selectOption(folder.id);assert.equal((await state(page)).snapshot.document.items.find(i=>i.id===movingId).parentId,folder.id);await page.getByRole('button',{name:'Згорнути папку',exact:true}).click();await moving.waitFor({state:'hidden'});assert.equal(await moving.isVisible(),false);await page.getByRole('button',{name:'Розгорнути папку',exact:true}).click();assert.equal(await moving.isVisible(),true);
  // The toggle retains native keyboard focus after the mouse action.
  assert.equal(await page.getByRole('button',{name:'Згорнути папку',exact:true}).evaluate(e=>e===document.activeElement),true);await page.keyboard.press('Space');await moving.waitFor({state:'hidden'});await page.keyboard.press('Space');await moving.waitFor({state:'visible'});
  await rows(page).first().locator('math-field').focus();await page.keyboard.press('Tab');await page.waitForFunction(()=>document.activeElement?.classList.contains('keypad-toggle'));assert.equal(await rows(page).first().getByRole('button',{name:'Математична клавіатура',exact:true}).evaluate(e=>document.activeElement===e),true);
  await rows(page).last().locator('math-field').focus();await page.keyboard.press('Control+Enter');assert.equal(await rows(page).count(),3);await page.waitForFunction(()=>document.activeElement?.tagName==='MATH-FIELD');
 });
 await t.test('A09: local domain, pole gaps, large sigmoid; 8-slot cap explicit',async t=>{
  const page=await h.open(t);await scene(page,'1/x\nsqrt(-1)\nsigmoid(1000)\nsigmoid(-1000)\n(2,4)');assert.match(await rows(page).nth(1).locator('.row-result').textContent(),/domain-error/);assert.equal(await rows(page).nth(2).locator('.row-result').textContent(),'= 1');assert.equal(await rows(page).nth(3).locator('.row-result').textContent(),'= 0');
  const firstId=(await state(page)).snapshot.document.items[0].id,pub=await publication(page),pole=pub.geometry.curves.find(r=>r.id===firstId);assert.ok(pole.result.ok);for(const segment of pole.result.value.segments)for(let i=1;i<segment.length;i++)assert.equal(segment[i-1][0]<0&&segment[i][0]>0,false);assert.ok(pole.result.value.gaps.some(g=>g.xMin<=0&&g.xMax>=0),JSON.stringify(pole.result.value.gaps));
  await paste(rows(page).last().locator('math-field'),Array.from({length:9},(_,i)=>`(${i},${i})`).join('\n'));await current(page);assert.match(await page.locator('.plot-notice').textContent(),/ліміт 8/);assert.equal((await state(page)).stats.points.length,0);
 });
 await t.test('B/stale/ABA/delete/recovery/dispose: no resurrection across full document',async t=>{
  const page=await h.open(t,h.origin,true);await scene(page,'f(x)=x^2\ng(x)=2x+1\n(2,4)');const ids=(await state(page)).snapshot.document.items.map(i=>i.id);
  await page.evaluate(()=>window.__hold=true);await edit(rows(page).nth(1).locator('math-field'),'g(x)=3x');await page.waitForFunction(()=>window.__delayed.length>0);await rowMenu(rows(page).nth(1));await rows(page).nth(1).getByLabel('Видалити item',{exact:true}).click();
  await page.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).reverse().forEach(deliver=>{deliver();deliver();});});await current(page);assert.equal((await state(page)).stats.curves.some(c=>c.itemId===ids[1]),false);
  await page.evaluate(()=>{const s=window.__plot.store;s.setItemSource(s.getSnapshot().document.items[0].id,'x');s.setItemSource(s.getSnapshot().document.items[0].id,'f(x)=x^2');});await current(page);assert.equal((await state(page)).snapshot.document.items.length,2);
  await page.evaluate(()=>window.__plot.unmount());assert.equal(await page.locator('math-field').count(),0);assert.equal(await page.evaluate(()=>window.__plot.stats().active),0);await page.evaluate(()=>window.__plot.mount());await current(page);await page.waitForFunction(()=>window.__plot.stats().points.length===1);assert.equal((await state(page)).stats.points.length,1);
 });
 await t.test('shared touch keyboard transfers between two MathLive rows; copy uses plain text',async t=>{
  const page=await h.open(t,h.origin,false,{hasTouch:true,viewport:{width:412,height:844},permissions:['clipboard-read','clipboard-write']});
  await scene(page,'x\nx+1');await page.clock.install();
  for(const index of [0,1,0]){
   const field=rows(page).nth(index).locator('math-field');await field.tap();await page.clock.runFor(1000);
   assert.equal(await page.evaluate(()=>window.mathVirtualKeyboard.visible),true,`touch row ${index}`);
   assert.equal(await field.evaluate(f=>f.hasFocus()),true);
  }
  const before=(await state(page)).snapshot.document.items;await rowMenu(rows(page).first());await rows(page).first().getByLabel('Копіювати item',{exact:true}).tap();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),before[0].source);
  assert.deepEqual((await state(page)).snapshot.document.items,before);
 });
 await t.test('two themes, narrow visual and keyboard controls; no horizontal overflow',async t=>{
  const page=await h.open(t);await scene(page,'a=2\ny=ax\n(a,a^2)');
  await chooseTheme(page,'dark');await page.screenshot({path:join(h.artifacts,'multi-dark.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});await current(page);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:join(h.artifacts,'multi-narrow.png'),fullPage:true});
 });
});

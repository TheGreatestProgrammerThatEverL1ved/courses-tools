import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness} from './plot-helpers.mjs';
import {reveal, rowMenu, preset} from './disclosures.mjs';
const fixture=new URL('../fixtures/persistence/c1-demonstration.nnlab.json',import.meta.url).pathname;
const snapshot=page=>page.evaluate(()=>window.__plot.store.getSnapshot());
async function ready(page){await page.waitForFunction(()=>{const s=window.__plot?.store.getSnapshot(),r=window.__workerTraffic?.flatMap(w=>w.responses).filter(m=>m.type==='result').at(-1);return s&&r&&Object.keys(s.versions).every(k=>r[k]===s.versions[k])&&['ready','partial','domain','error'].includes(document.querySelector('.plot-panel')?.dataset.phase)&&document.querySelector('.network-diagram')?.getAttribute('aria-busy')==='false';});}
async function load(page){await page.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);await ready(page);}
async function shape(page,hidden,inputs='1',outputs='1'){
 const field=page.getByLabel('Приховані шари',{exact:true});await reveal(field);await field.fill(hidden);
 await page.getByLabel('Кількість входів',{exact:true}).fill(inputs);await page.getByLabel('Кількість виходів',{exact:true}).fill(outputs);
 await page.getByRole('button',{name:'Застосувати архітектуру',exact:true}).click();await ready(page);
}
async function fit(page,wide,tall){
 try{await page.waitForFunction(({wide,tall})=>{const box=document.querySelector('.network-svg-scroll'),svg=box?.querySelector('svg');if(!svg)return false;const r=box.getBoundingClientRect(),w=Number(box.dataset.networkWidth),h=Number(box.dataset.networkHeight),scale=Math.min(1,wide?r.width/w:1,tall?r.height/h:1);return Math.abs(box.querySelector('[data-network-camera]').getCTM().a-scale)<.001;},{wide,tall});}catch(error){throw new Error('Diagram fit '+JSON.stringify(await page.locator('.network-svg-scroll').evaluate(box=>({data:{...box.dataset},client:[box.clientWidth,box.clientHeight],rect:box.getBoundingClientRect().toJSON(),matrix:box.querySelector('[data-network-camera]').getCTM().a}))),{cause:error});}
 const r=await page.locator('.network-svg-scroll').evaluate(box=>({wide:box.dataset.fitWidth,tall:box.dataset.fitHeight,scale:Number(box.dataset.networkScale)}));
 assert.equal(r.wide,String(wide));assert.equal(r.tall,String(tall));if(!wide&&!tall)assert.equal(r.scale,1);else assert.ok(r.scale>0&&r.scale<=1);
}

test('C1: компактні формули, згортаний пульт і великі схеми',{timeout:150000},async t=>{
 const h=await createPlotHarness(t,'compact-ui',[],'persistence-fixture');
 await t.test('prepared scene: clean rows, meaningful graph colors, menus and selected styles; folding is outside history',async t=>{
  const page=await h.open(t);await load(page);const before=await snapshot(page);
  assert.equal(await page.locator('.item-menu[open]').count(),0);assert.equal(await page.locator('.control-section[open]').count(),0);
  assert.equal(await page.locator('.linked-expression').first().isVisible(),false);
  assert.equal(await page.getByRole('button',{name:'Дублювати item',exact:true}).count(),0);
  // Fixture IDs are intentionally stable. Find the output binding if a fixture label changes.
  const linked=page.locator('.calculator-item').filter({has:page.locator('.linked-source')}).last();
  await linked.locator('.linked-source').click();assert.match(await page.locator('.selected-style-target').textContent(),/Вигляд рядка.*y2\(x\)/);
  const color=await linked.locator('.row-visibility').evaluate(el=>getComputedStyle(el).color);assert.equal(color,'rgb(179, 107, 0)');
  await linked.locator('.row-visibility').click();assert.equal((await snapshot(page)).document.items.at(-1).visible,false);
  await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await ready(page);
  await rowMenu(linked);assert.equal(await linked.getByRole('button',{name:'Створити незалежну копію',exact:true}).isVisible(),true);
  const menu=linked.locator('.item-menu > summary');await menu.focus();await menu.press('Space');assert.equal(await linked.locator('.item-menu').evaluate(el=>el.open),false);
  const summary=page.locator('.control-section > summary').filter({hasText:'Поточні входи'});await summary.focus();await summary.press('Enter');
  const exact=page.getByLabel('Точне значення x1',{exact:true}).first();await exact.fill('3');await exact.press('Enter');await ready(page);
  assert.equal((await snapshot(page)).document.network.inputs[0].value,3);
  await summary.click();const committed=await snapshot(page);await summary.click();assert.deepEqual(await snapshot(page),committed);
  await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await ready(page);assert.deepEqual((await snapshot(page)).document.network,before.document.network);
  // Default presentation, after exercising the disclosures.
  await summary.click();await ready(page);await page.screenshot({path:join(h.artifacts,'compact-desktop-light.png'),fullPage:true});
 });
 await t.test('one Architecture creates custom shapes, resizes with IDs, and offers explicit new-network presets',async t=>{
  const page=await h.open(t);assert.equal(await page.getByRole('group',{name:'Створити мережу',exact:true}).count(),0);
  await page.getByLabel('Кількість входів',{exact:true}).fill('2');await page.getByLabel('Приховані шари',{exact:true}).fill('3, 4');await page.getByLabel('Кількість виходів',{exact:true}).fill('2');
  await page.getByRole('button',{name:'Створити мережу',exact:true}).click();await ready(page);const n=(await snapshot(page)).document.network;
  assert.equal(await page.locator('[data-network-neuron]').count(),11);assert.equal((await snapshot(page)).document.items.filter(i=>i.binding?.networkId===n.id).length,1);
  await shape(page,'3, 4','2','3');assert.equal((await snapshot(page)).document.network.id,n.id);assert.equal((await snapshot(page)).document.network.layers.at(-1).neurons[0].id,n.layers.at(-1).neurons[0].id);
  await preset(page,'Створити 1–2–1');await ready(page);assert.notEqual((await snapshot(page)).document.network.id,n.id);assert.match(await page.locator('.calculator-list').innerText(),/missing-source/);
  await page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await ready(page);assert.equal((await snapshot(page)).document.network.id,n.id);
 });
 await t.test('fit thresholds are independent; 3 hidden/4 neurons remain 1:1, 1:1 override and keyboard selection survive',async t=>{
  const page=await h.open(t);await load(page);
  for(const [hidden,inputs,outputs,wide,tall] of [['4,4,4','1','1',false,false],['2,2,2,2','1','1',true,false],['2','5','1',false,true],['2','1','5',false,true],['5,5,5,5','1','1',true,true]]){
   await shape(page,hidden,inputs,outputs);await fit(page,wide,tall);
  }
  const before=await snapshot(page);await page.getByRole('button',{name:'1:1',exact:true}).click();assert.equal(await page.locator('.network-svg-scroll').getAttribute('data-network-scale'),'1');
  const node=page.getByRole('button',{name:'Нейрон y1',exact:true});await node.focus();await node.press('Enter');assert.equal(await node.getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'Вписати схему',exact:true}).click();await fit(page,true,true);assert.deepEqual((await snapshot(page)).document,before.document);assert.deepEqual((await snapshot(page)).history,before.history);
  await page.locator('.theme-control select').selectOption('dark');await page.screenshot({path:join(h.artifacts,'large-network-dark.png'),fullPage:true});
 });
 await t.test('narrow pending frame keeps the plane fixed during a gesture and commits one Undo',async t=>{
  const page=await h.open(t,h.origin,true,{viewport:{width:390,height:844}});await load(page);
  const board=page.locator('.plot-board');await board.scrollIntoViewIfNeeded();
  const rect=await board.boundingBox(),before=await snapshot(page),heights=await page.locator('.calculator-item').evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().height));
  await page.evaluate(()=>window.__hold=true);const x=rect.x+rect.width/3,y=rect.y+rect.height/2;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+20,y+15);
  await page.waitForFunction(()=>window.__delayed.length>0);
  assert.deepEqual(await board.boundingBox(),rect,'pending formulas must not move the plane under the pointer');
  assert.deepEqual(await page.locator('.calculator-item').evaluateAll(rows=>rows.map(row=>row.getBoundingClientRect().height)),heights);
  assert.equal((await snapshot(page)).history.transactionActive,true);
  await page.mouse.up();assert.equal((await snapshot(page)).history.undoDepth,before.history.undoDepth+1);
  await page.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).reverse().forEach(deliver=>deliver());});await ready(page);
  assert.deepEqual(await board.boundingBox(),rect);
 });
 await t.test('narrow touch: formula input and menus retain keyboard lifecycle, no horizontal page overflow',async t=>{
  const page=await h.open(t,h.productOrigin,false,{viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  await page.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);await page.waitForFunction(()=>document.querySelector('.network-diagram')?.getAttribute('aria-busy')==='false');
  const field=page.locator('math-field').first();await field.tap();await page.waitForFunction(()=>window.mathVirtualKeyboard.visible);
  const menu=page.locator('.calculator-item').first().locator('.item-menu > summary');await menu.tap();await page.waitForFunction(()=>!window.mathVirtualKeyboard.visible);assert.equal(await page.locator('.item-menu').first().evaluate(el=>el.open),true);
  await menu.tap();await page.locator('.theme-control select').selectOption('dark');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:join(h.artifacts,'compact-touch-dark.png'),fullPage:true});
 });
});

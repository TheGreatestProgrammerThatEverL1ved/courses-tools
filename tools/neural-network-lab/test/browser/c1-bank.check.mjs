import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,input,finish} from './plot-helpers.mjs';
import {rowMenu,chooseTheme} from './disclosures.mjs';
const snap=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
function oracle(v,axis,u,delta){const f=2**(delta/600),keys=axis==='x'?['xMin','xMax']:['yMin','yMax'],a=v[keys[0]]+u*(v[keys[1]]-v[keys[0]]);return {...v,...Object.fromEntries(keys.map(k=>[k,a+f*(v[k]-a)]))};}
function near(a,b){for(const k of Object.keys(b))assert.ok(Math.abs(a[k]-b[k])<1e-11,`${k}: ${a[k]} != ${b[k]}`);}

test('C1 bank: contextual colors, compact workspace, single keypad and axis navigation',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'c1-bank');
 await t.test('keyboard sections, contextual colors and wide/narrow themes',async t=>{
  const p=await h.open(t);await input(p,'x');await finish(p);
  assert.equal(await p.locator('.app-header').evaluate(el=>el.getBoundingClientRect().height<=56),true);
  assert.equal(await p.locator('.panel-heading').count(),0);
  assert.equal(await p.locator('.panel-navigation').evaluate(el=>getComputedStyle(el).clipPath),'inset(50%)');
  await p.keyboard.press('Tab');const link=p.getByRole('link',{name:'Функції',exact:true});
  assert.equal(await link.evaluate(el=>el===document.activeElement),true);await link.press('Enter');
  assert.equal(await p.locator('#functions-panel').evaluate(el=>el===document.activeElement),true);
  const row=p.locator('.calculator-item').first();await rowMenu(row);
  const before=await snap(p);await row.getByLabel('Колір лінії рядка 1',{exact:true}).fill('#008844');
  assert.equal((await snap(p)).document.items[0].curveStyle.color,'#008844');
  assert.equal((await snap(p)).versions.mathRevision,before.versions.mathRevision);
  await row.getByLabel('Колір точки рядка 1',{exact:true}).fill('#8822cc');assert.equal((await snap(p)).document.items[0].pointStyle.color,'#8822cc');
  await row.locator('.item-menu > summary').click();
  assert.equal(await p.locator('math-field [part="virtual-keyboard-toggle"]').isVisible(),false);
  assert.equal(await p.getByRole('button',{name:'Математична клавіатура',exact:true}).count(),1);
  assert.ok(await p.locator('.plot-notice').evaluate(el=>el.getBoundingClientRect().height<180));
  for(const [width,theme] of [[1366,'light'],[390,'dark']]){
   await p.setViewportSize({width,height:844});await chooseTheme(p,theme);await frame(p);await finish(p);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await p.screenshot({path:join(h.artifacts,`bank-${width}-${theme}.png`),fullPage:true});
  }
 });
 await t.test('Shift wheel X/Y oracle, Undo/Redo, lock, Escape/source, modes and keyboard equivalent',async t=>{
  const p=await h.open(t);await input(p,'x');await finish(p);
  const board=p.locator('.plot-board');let r=await board.boundingBox();
  for(const axis of ['x','y']){
   await p.getByRole('button',{name:'Початковий вид',exact:true}).click();await finish(p);
   const before=await snap(p);r=await board.boundingBox();const u=axis==='x'?.75:.5,v=axis==='y'?.25:.5;
   await p.evaluate(()=>document.querySelector('.plot-board').addEventListener('wheel',e=>{window.__axisEvent={x:e.clientX,y:e.clientY,rect:e.currentTarget.getBoundingClientRect().toJSON()};},{once:true,capture:true}));
   await p.mouse.move(r.x+r.width*u,r.y+r.height*(1-v));await p.keyboard.down('Shift');await p.mouse.wheel(0,-300);await p.keyboard.up('Shift');
   await p.waitForFunction(depth=>window.__plot.store.getSnapshot().history.undoDepth===depth+1,before.history.undoDepth);
   const after=await snap(p),event=await p.evaluate(()=>window.__axisEvent),actualAnchor=axis==='x'?(event.x-event.rect.left)/event.rect.width:1-(event.y-event.rect.top)/event.rect.height;near(after.document.viewport,oracle(before.document.viewport,axis,actualAnchor,-300));
   for(const k of axis==='x'?['yMin','yMax']:['xMin','xMax'])assert.equal(after.document.viewport[k],before.document.viewport[k]);
   await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();near((await snap(p)).document.viewport,before.document.viewport);
   await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();near((await snap(p)).document.viewport,after.document.viewport);
  }
  await p.getByRole('button',{name:'Початковий вид',exact:true}).click();await finish(p);r=await board.boundingBox();
  const start=await snap(p);await p.mouse.move(r.x+r.width*.75,r.y+r.height*.5);await p.keyboard.down('Shift');await p.mouse.wheel(0,-300);await frame(p);
  await p.evaluate(()=>document.querySelector('.plot-lock').click());await p.keyboard.up('Shift');await frame(p);
  near((await snap(p)).document.viewport,start.document.viewport);assert.equal((await snap(p)).history.undoDepth,start.history.undoDepth);
  await p.locator('.plot-lock').click();await p.waitForTimeout(200);
  await p.mouse.move(r.x+r.width*.75,r.y+r.height*.5);await p.keyboard.down('Shift');await p.mouse.wheel(0,-300);await frame(p);
  await p.evaluate(()=>window.__plot.store.setExpressionSource('x+1'));await p.keyboard.press('Escape');await p.keyboard.up('Shift');await frame(p);
  near((await snap(p)).document.viewport,start.document.viewport);assert.equal((await snap(p)).document.items[0].source,'x+1');
  await p.waitForTimeout(200);await finish(p);
  const selector=p.getByRole('combobox',{name:'Вісь масштабу',exact:true});await selector.focus();await selector.press('Home');await selector.press('ArrowDown');
  assert.equal(await selector.inputValue(),'x');const b=await snap(p);await p.getByRole('button',{name:'Збільшити масштаб',exact:true}).focus();await p.keyboard.press('Enter');
  near((await snap(p)).document.viewport,oracle(b.document.viewport,'x',.5,-600));
 });
 await t.test('file menu: Escape cancels title draft and dirty import Cancel returns focus to the menu',async t=>{
  const p=await h.open(t,h.origin,false,{viewport:{width:390,height:844},hasTouch:true});
  const trigger=p.locator('.header-menu > summary[aria-label="Файл демонстрації"]');
  await trigger.tap();const title=p.getByLabel('Назва роботи',{exact:true}),before=await snap(p);
  await title.fill('Незастосована назва');await title.press('Escape');
  assert.equal((await snap(p)).work.title,before.work.title);assert.equal(await title.inputValue(),before.work.title);
  await title.press('Escape');assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
  assert.equal(await trigger.evaluate(el=>el.parentElement.open),false);
  await input(p,'x+7');await finish(p);const dirty=await snap(p);
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(new URL('../fixtures/persistence/c1-demonstration.nnlab.json',import.meta.url).pathname);
  await p.getByRole('dialog',{name:'Замінити незбережену роботу?',exact:true}).waitFor();
  await p.getByRole('button',{name:'Скасувати',exact:true}).click();await p.locator('dialog').waitFor({state:'detached'});
  await p.waitForFunction(()=>document.activeElement?.matches('.header-menu > summary[aria-label="Файл демонстрації"]'));
  assert.deepEqual((await snap(p)).document,dirty.document);assert.deepEqual((await snap(p)).history,dirty.history);
 });

 await t.test('stationary Shift cursor keeps X/Y through its own real rendered preview',async t=>{
  const p=await h.open(t);await input(p,'x');await finish(p);
  const initial={xMin:-4,xMax:12,yMin:-12,yMax:4},board=p.locator('.plot-board');
  for(const axis of ['x','y']){
   await p.evaluate(viewport=>window.__plot.store.dispatch({type:'set-viewport',viewport}),initial);await frame(p);
   const r=await board.boundingBox(),position={x:r.x+r.width*.25+8,y:r.y+r.height*.25+(axis==='x'?6:11)};
   await p.mouse.move(position.x,position.y);const before=await snap(p);
   const event=await p.evaluate(async position=>{
    const board=document.querySelector('.plot-board');
    const first=new WheelEvent('wheel',{bubbles:true,cancelable:true,shiftKey:true,deltaY:600,clientX:position.x,clientY:position.y});
    const rect=board.getBoundingClientRect().toJSON();
    const wheel=()=>board.dispatchEvent(new WheelEvent('wheel',first));
    wheel();await new Promise(r=>requestAnimationFrame(r));wheel();
    return {x:first.clientX,y:first.clientY,rect};
   },position);
   await p.waitForFunction(depth=>!window.__plot.store.getSnapshot().history.transactionActive&&window.__plot.store.getSnapshot().history.undoDepth===depth+1,before.history.undoDepth);
   const actual=(await snap(p)).document.viewport,u=axis==='x'?(event.x-event.rect.left)/event.rect.width:1-(event.y-event.rect.top)/event.rect.height;
   near(actual,oracle(initial,axis,u,1200));
   await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();near((await snap(p)).document.viewport,initial);
  }
 });

});

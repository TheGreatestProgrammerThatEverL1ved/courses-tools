import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openInteraction } from './disclosures.mjs';
import { createPlotHarness } from './plot-helpers.mjs';

const fixture = name => new URL(`../fixtures/persistence/${name}.nnlab.json`,import.meta.url).pathname;
const button = (page,name) => page.getByRole('button',{name,exact:typeof name==='string'});
const snapshot = page => page.evaluate(() => window.__plot.store.getSnapshot());
const focused = locator => locator.evaluate(element => element === document.activeElement);
const board = '.plot-board';

async function current(page) {
  await page.waitForFunction(() => {
    const { versions }=window.__plot.store.getSnapshot();
    const plot=document.querySelector('.plot-panel'),rect=plot.querySelector('.plot-board').getBoundingClientRect();
    const responses=window.__workerTraffic.flatMap(worker=>worker.responses);
    const result=responses.findLast(message=>message.type==='result'&&message.geometry);
    return plot.dataset.geometry==='accepted' && plot.dataset.phase!=='waiting' &&
      !plot.querySelector('[data-analysis-phase="waiting"]') &&
      result?.geometry.viewport.width===Math.floor(rect.width) &&
      result.geometry.viewport.height===Math.floor(rect.height) &&
      Object.entries(versions).every(([key,value])=>result[key]===value);
  });
}

async function load(page,name) {
  await page.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture(name));
  await page.getByText('Демонстрацію відкрито.',{exact:true}).first().waitFor();
  await current(page);
}

test('P12 panel focus preserves the mounted editors, draft, layout, custom cameras, selection and history',{timeout:60000},async t=>{
  const h=await createPlotHarness(t,'p12-focus'),p=await h.open(t,h.origin,true);
  await load(p,'p11-portable-lesson');
  assert.deepEqual(await p.locator('.plot-point-handle').first().evaluate(el=>({
    color:getComputedStyle(el).backgroundColor,
    width:el.getBoundingClientRect().width, height:el.getBoundingClientRect().height,
  })),{color:'rgba(0, 0, 0, 0)',width:28,height:28});
  assert.ok(await p.locator('.calculator-list').evaluate(el=>{
    const help=el.querySelector('.calculator-help > summary').getBoundingClientRect();
    const catalog=el.querySelector('.scalar-help > summary').getBoundingClientRect();
    return help.right<=catalog.left||help.bottom<=catalog.top;
  }));
  const handle=p.getByRole('separator',{name:'Функції',exact:true});
  await handle.press('ArrowLeft');
  await current(p);
  await p.locator(board).press('ArrowRight');
  await current(p);
  const camera=p.locator('.network-svg-scroll');
  await camera.press('ArrowDown');
  const cameraBefore=await camera.getAttribute('data-network-y');
  const scalar=p.getByLabel('Точне значення a',{exact:true});
  await scalar.scrollIntoViewIfNeeded();
  await scalar.fill('2.5');
  const functions=p.locator('#functions-panel .panel-content');
  const scrollBefore=await functions.evaluate(e=>e.scrollTop);
  const original=await snapshot(p);
  const plots=p.locator(board);
  const initial=await plots.boundingBox();
  const originalDOM=await p.evaluateHandle(() => ({
    formula:document.querySelector('#functions-panel .expression-field'),
    board:document.querySelector('.plot-board'),
  }));
  await button(p,'Розгорнути панель «Графіки»').click();
  await current(p);
  assert.ok((await plots.boundingBox()).width > initial.width*1.5);
  assert.equal(await p.locator('.panel[inert]').count(),3);
  assert.equal(await p.getByRole('separator').count(),0);
  assert.deepEqual(await snapshot(p),original,'temporary layout is not an edit or selection change');

  const restore=button(p,'Повернути всі панелі');
  assert.ok(await focused(restore));
  await restore.press('Escape');
  await current(p);
  assert.ok(await focused(button(p,'Розгорнути панель «Графіки»')));
  assert.equal(await p.locator('.panel[inert]').count(),0);
  assert.equal(await p.getByRole('separator').count(),3);
  assert.deepEqual(await plots.boundingBox(),initial);
  assert.equal(await functions.evaluate(e=>e.scrollTop),scrollBefore);
  assert.equal(await camera.getAttribute('data-network-y'),cameraBefore);
  assert.deepEqual(await snapshot(p),original);
  assert.ok(await originalDOM.evaluate(e=>e.formula===document.querySelector('#functions-panel .expression-field') &&
    e.board===document.querySelector('.plot-board')));
  assert.equal(await scalar.inputValue(),'2.5','retained draft has not committed');
  await scalar.press('Escape');
  assert.equal(await scalar.inputValue(),'1');

  await functions.evaluate((e,scroll)=>{e.scrollTop=scroll;},scrollBefore);
  const beforeCompactRoundTrip=await functions.evaluate(e=>e.scrollTop);
  await button(p,'Розгорнути панель «Графіки»').click();
  await p.setViewportSize({width:683,height:710});
  await restore.click();
  await p.setViewportSize({width:1366,height:768});
  await current(p);
  assert.equal(await functions.evaluate(e=>e.scrollTop),beforeCompactRoundTrip,'desktop scroll survives a narrow return');

  await button(p,'Розгорнути панель «Функції»').click();
  await scalar.fill('3.5');
  const beforeResize=await snapshot(p);
  await p.evaluate(()=>{window.__hold=true;});
  await p.setViewportSize({width:683,height:710});
  await p.waitForFunction(()=>window.__delayed.length>0);
  assert.ok(await focused(scalar),'resize while recomputing must not blur the draft');
  assert.equal(await scalar.inputValue(),'3.5');
  assert.deepEqual(await snapshot(p),beforeResize);
  await scalar.press('Escape');
  await p.evaluate(()=>{window.__hold=false;for(const deliver of window.__delayed.splice(0))deliver();});
  await p.setViewportSize({width:1366,height:768});
  await current(p);
  const formula=p.locator('.expression-field').first();
  await formula.focus();
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.activeElement?.tagName!=='MATH-FIELD');
  assert.equal(await p.locator('.workspace').getAttribute('data-panel-focus'),'functions');
  const jump=p.getByRole('navigation',{name:'Перейти до панелі'}).getByRole('link',{name:'Нейромережа',exact:true});
  await jump.press('Enter');
  assert.equal(await p.locator('.workspace').getAttribute('data-panel-focus'),null);
  assert.ok(await focused(p.locator('#network-panel')));
  await button(p,'Розгорнути панель «Нейромережа»').press('Enter');
  const opener=button(p,'Відкрити інспектор');
  await opener.click();
  const dialog=p.getByRole('dialog',{name:'Інспектор'});
  await dialog.waitFor();
  await p.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.ok(await focused(opener),'dialog returns to its opener within the expanded panel');
  assert.equal(await p.locator('.workspace').getAttribute('data-panel-focus'),'network');
  await restore.click();
  const edge=p.locator('[data-network-edge]').first();
  await edge.press('Enter');
  await p.locator('.parameter-section > summary').click();
  const weight=p.locator('#controls-panel input[aria-label^="Точне значення w "]').first();
  assert.equal(await weight.inputValue(),'5');
  await weight.fill('3.25');
  const beforeWeight=await snapshot(p);
  await button(p,'Розгорнути панель «Пульт»').click();
  assert.deepEqual(await snapshot(p),beforeWeight);
  assert.equal(await weight.inputValue(),'3.25');
  await weight.press('Escape');
  assert.equal(await weight.inputValue(),'5');
  assert.equal(await p.locator('.workspace').getAttribute('data-panel-focus'),'controls');
  await weight.fill('3.25');
  await weight.press('Enter');
  await p.setViewportSize({width:683,height:600});
  assert.equal(await p.locator('.workspace').getAttribute('data-panel-focus'),'controls');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await restore.click();
  assert.equal(await p.locator('.panel[inert]').count(),0);
  assert.ok(await focused(button(p,'Розгорнути панель «Пульт»')));
  await p.setViewportSize({width:1366,height:768});
  await button(p,'Скасувати зміну списку').click();
  assert.equal(await weight.inputValue(),'5');
  await button(p,'Повторити зміну списку').click();
  assert.equal(await weight.inputValue(),'3.25');
});

test('P12 collapsed settings and panel focus keep playback alive; pause is reachable from the graph',{timeout:60000},async t=>{
  const h=await createPlotHarness(t,'p12-playback'),p=await h.open(t);
  await load(p,'c2-interactive');
  await p.evaluate(()=>{
    const native=AudioContext.prototype.close;
    window.__p12AudioClosed=0;
    AudioContext.prototype.close=function(){++window.__p12AudioClosed;return native.call(this);};
  });
  await openInteraction(p,'tone');
  await button(p,'Розгорнути панель «Функції»').click();
  const functionScroll=p.locator('#functions-panel .panel-content');
  await functionScroll.evaluate(el=>{el.scrollTop=72;});
  const animationStart=button(p,/^Пуск анімації:/);
  assert.ok(await animationStart.evaluate(el=>{
    const {left,top,width,height}=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(left+width/2,top+height/2));
  }), 'the sticky animation control must not sit behind the panel restore button');
  await button(p,'Повернути всі панелі').click();
  const duration=p.getByLabel('Тривалість (с)',{exact:true});
  await duration.fill('10');
  await button(p,'Застосувати тон').click();
  await p.getByLabel('Частота (Гц)',{exact:true}).fill('640'); // uncommitted setting
  await openInteraction(p,'ticker'); // native accordion closes Tone
  await current(p);
  const settings=(await snapshot(p)).document.interaction;
  await button(p,'Відтворити тон').click();
  await button(p,'Вимкнути звук').waitFor();
  await current(p);
  await button(p,'Запустити ticker').click();
  await button(p,'Зупинити ticker').waitFor().catch(async error=>{
    throw Error(`${error.message}\n${await p.locator('.interaction-panel [role="alert"]').allTextContents()}`);
  });
  await current(p);
  await button(p,/^Пуск анімації:/).click();
  await button(p,/^Пауза анімації:/).waitFor();
  assert.equal(await p.locator('.interaction-running').textContent(),'Активні: 3');

  const disclosure=p.locator('.interaction-panel > details > summary');
  await disclosure.click();
  const before=(await snapshot(p)).document.items.filter(item=>['c2-a','c2-b'].includes(item.id)).map(item=>item.source);
  await button(p,'Розгорнути панель «Графіки»').click();
  await p.waitForFunction(before=>window.__plot.store.getSnapshot().document.items
    .filter(item=>['c2-a','c2-b'].includes(item.id)).every((item,i)=>item.source!==before[i]),before);
  assert.equal(await p.locator('.playback-stop').getAttribute('data-running'),'true');
  assert.equal(await p.evaluate(()=>window.__p12AudioClosed),0);
  const pause=button(p,'Призупинити все');
  assert.ok(await pause.isVisible());
  await pause.click();
  assert.ok(await focused(pause));
  assert.equal(await p.evaluate(()=>window.__p12AudioClosed),1);
  await current(p);
  const stopped=await snapshot(p);
  await button(p,'Повернути всі панелі').click();
  await disclosure.click();
  await button(p,/^Пуск анімації:/).waitFor();
  await button(p,'Запустити ticker').waitFor();
  await button(p,'Відтворити тон').waitFor();
  await openInteraction(p,'tone');
  assert.equal(await p.getByLabel('Частота (Гц)',{exact:true}).inputValue(),'640');
  assert.deepEqual((await snapshot(p)).document.interaction,settings);
  assert.deepEqual((await snapshot(p)).history,stopped.history);
  assert.deepEqual((await snapshot(p)).versions,stopped.versions);

  await button(p,'Відтворити тон').click();
  await button(p,'Вимкнути звук').waitFor();
  await current(p);
  await button(p,'Запустити ticker').click();
  await button(p,'Зупинити ticker').waitFor().catch(async error=>{
    throw Error(`${error.message}\n${await p.locator('.interaction-panel [role="alert"]').allTextContents()}`);
  });
  await current(p);
  await button(p,/^Пуск анімації:/).click();
  await button(p,/^Пауза анімації:/).waitFor();
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture('c2-interactive'));
  const confirm=p.getByRole('dialog',{name:'Замінити незбережену роботу?'});
  await button(confirm,'Замінити').click();
  await current(p);
  assert.equal(await p.evaluate(()=>window.__p12AudioClosed),2);
  const imported=await snapshot(p);
  assert.equal(imported.versions.documentEpoch,stopped.versions.documentEpoch+1);
  assert.equal(imported.document.items.find(item=>item.id==='c2-a').source,'a=1');
  assert.equal(imported.document.items.find(item=>item.id==='c2-b').source,'b=0');
  await disclosure.click();
  await button(p,/^Пуск анімації:/).waitFor();
  await button(p,'Запустити ticker').waitFor();
  await button(p,'Відтворити тон').waitFor();
  assert.equal(await pause.getAttribute('data-running'),null);
  assert.deepEqual((await snapshot(p)).history,imported.history);
});

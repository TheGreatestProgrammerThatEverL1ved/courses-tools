import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPlotHarness} from './plot-helpers.mjs';
import {chooseTheme,reveal,rowMenu} from './disclosures.mjs';

const fixture=new URL('../fixtures/persistence/c1-demonstration.nnlab.json',import.meta.url).pathname;
const fitName='Підлаштувати Y до кривої на поточному X';
const model=p=>p.evaluate(()=>window.__plot.store.getSnapshot().document.network);

test('DR-05/07: visible math target, bounded extent, and exact keyboard copy', {timeout:90000},async t=>{
  const h=await createPlotHarness(t,'math-presentation'),p=await h.open(t,undefined,false,{permissions:['clipboard-read','clipboard-write']});
  const target=p.locator('.plot-fit-target'),fit=p.getByRole('button',{name:fitName,exact:true}),board=p.locator('.plot-board');
  const row=p.locator('.calculator-item[data-item-kind="math"]').first();
  const update=source=>p.evaluate(source=>{
    const store=window.__plot.store,id=store.getSnapshot().document.items[0].id;
    store.setItemSource(id,source);store.selectItem(id);
  },source);
  const extent=()=>board.evaluate(el=>[el.clientWidth,el.clientHeight]);
  assert.match(await target.textContent(),/Порожній рядок/);
  await p.evaluate(()=>window.__plot.store.selectItem(null));assert.match(await target.textContent(),/Оберіть математичний рядок/);
  await p.waitForFunction(()=>window.__plot.layoutCurrent());
  const before=await extent();
  const formula=String.raw`y=\left(\frac{x^{2}}{3}\right)`;
  await update(formula);
  await target.locator('math mfrac').waitFor();
  const math=target.getByRole('math',{name:formula,exact:true});
  assert.equal(await math.getAttribute('title'),formula);
  assert.match(await target.textContent(),/рядок 1/);
  assert.match(await fit.getAttribute('aria-describedby'),new RegExp(await target.getAttribute('id')));
  assert.ok(!(await target.locator('math-field,button,a,[tabindex]').count()));
  assert.deepEqual(await extent(),before);

  // A literal tag in imported/authored math remains text. A long formula
  // uses the same fit row and retains its entire source in the tooltip.
  const text=String.raw`\text{<img src=x>}`,long=`y=${Array(600).fill('x').join('+')}`;
  await update(text);
  assert.equal(await target.locator('img').count(),0);
  assert.equal(await target.locator('math mtext').textContent(),'<img src=x>');
  await update(long);
  assert.equal(await target.getByRole('math',{name:long,exact:true}).getAttribute('title'),long);
  assert.deepEqual(await extent(),before);
  await p.setViewportSize({width:390,height:844});await p.waitForFunction(()=>window.__plot.layoutCurrent());
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.ok(await target.evaluate(el=>Math.abs(el.getBoundingClientRect().height-parseFloat(getComputedStyle(el).blockSize))<1));
  await p.setViewportSize({width:1366,height:768});

  const exact='0.12345678901234566',source=`(${exact},2)`;
  await update(source);
  await p.waitForFunction(()=>window.__plot.layoutCurrent()&&document.querySelector('.plot-panel').dataset.phase!=='waiting');
   assert.equal(await row.locator('.row-result').textContent(),'(0.12345679, 2)');
  const value=row.getByRole('button',{name:`Точне значення: ${exact}`,exact:true});
  assert.equal(await value.getAttribute('title'),exact);
  await value.focus();await p.keyboard.press('Enter');
  assert.equal(await value.textContent(),exact);
  await p.keyboard.press('Control+c');
  assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),exact);
  await rowMenu(row);await row.getByLabel('Копіювати item',{exact:true}).click();
  assert.equal(await p.evaluate(()=>navigator.clipboard.readText()),source);
  await row.locator('.item-menu > summary').click();

  await update('y=x');
  await p.waitForFunction(()=>window.__plot.layoutCurrent()&&document.querySelector('.plot-panel').dataset.geometry==='accepted');
  await p.getByText('Дослідити криву',{exact:true}).click();
  const runTrace=async()=>{
    await p.getByLabel('X для trace',{exact:true}).fill(exact);
    await p.getByRole('button',{name:'Точка при X',exact:true}).click();
    await p.locator('.curve-feature-list li').waitFor();
  };
  await runTrace();
  assert.deepEqual(await p.locator('.curve-feature-list output .readonly-number').evaluateAll(nodes=>nodes.map(n=>n.title)),[exact,exact]);
  await p.getByRole('button',{name:'Скопіювати точку 1',exact:true}).click();
  const independent=p.locator('.calculator-item[data-item-kind="math"]').nth(1);
  await independent.locator('.row-result .readonly-number').first().waitFor();
  assert.deepEqual(await independent.locator('.readonly-number').evaluateAll(nodes=>nodes.map(n=>n.title)),[exact,exact]);
  await update('y=x');await runTrace();
  await p.getByRole('button',{name:'Зберегти живу точку 1',exact:true}).click();
  const live=p.locator('.linked-source').getByRole('subscript');
  assert.equal(await live.textContent(),'2');
  assert.equal(await live.locator('..').getAttribute('title'),'P_2');
});

test('DR-06: small presets, dense SVG and raster retain exact selectable edges', {timeout:90000},async t=>{
  const h=await createPlotHarness(t,'network-presentation',[],'persistence-fixture'),p=await h.open(t);
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(fixture);
  await p.locator('.network-diagram[aria-busy=false]').waitFor();
  const linkedSource=await p.evaluate(()=>{
    const store=window.__plot.store,item=store.getSnapshot().document.items.find(i=>i.binding);
    store.selectItem(item.id);return item.source;
  });
  const linked=p.locator('.plot-fit-target span[title]');
  assert.match(await linked.textContent(),/для fit створіть незалежну копію/);
  assert.ok((await linked.getAttribute('title')).endsWith(`\n${linkedSource}`));
  const resize=(inputs,hidden,outputs)=>p.evaluate(({inputs,hidden,outputs})=>{
    window.__plot.store.dispatch({type:'resize-network',inputs,hidden,outputs});
  },{inputs,hidden,outputs});
  const diagram=p.locator('.network-diagram'),edges=diagram.locator('[data-network-edge]'),labels=diagram.locator('[data-weight-label]');
  const overlay=diagram.locator('.network-selection-overlay');
  for(const [hidden,total] of [[[2],4],[[2,2],8]]){
    await resize(1,hidden,1);
    assert.equal(await edges.count(),total);assert.equal(await labels.count(),total);
    assert.equal(await diagram.locator('.network-picker').count(),0);
  }
  await resize(5,[5,6,5],5);
  assert.equal(await edges.count(),110);assert.equal(await labels.count(),0);
  assert.equal(await diagram.locator('[data-network-neuron]').count(),26);
  let n=await model(p);
  const chosen=n.layers[1].neurons[4].weights[0].id,exact=0.12345678901234566;
  await p.evaluate(({id,value})=>window.__plot.store.dispatch({type:'network-value',id,value}),{id:chosen,value:exact});
  const edge=diagram.locator(`[data-network-edge="${chosen}"]`);
  assert.match(await edge.getAttribute('aria-label'),new RegExp(`weight ${exact}$`));
  await edge.focus();await edge.press('Enter');assert.equal(await edge.getAttribute('aria-pressed'),'true');
  assert.deepEqual(await overlay.evaluate(el=>{
    const coordinates=line=>['x1','y1','x2','y2'].map(key=>Number(line.getAttribute(key)));
    return {line:coordinates(el.querySelector('.network-selection-accent')),top:el.parentElement.lastElementChild===el,
      pointer:getComputedStyle(el).pointerEvents};
  }),{line:[192,50,245,346],top:true,pointer:'none'});
  const input=p.locator(`[data-parameter-id="${chosen}"] input[type="text"]`);
  await reveal(input);assert.equal(await input.inputValue(),String(exact));
  const node=diagram.locator(`[data-network-neuron="${n.layers[1].neurons[4].id}"]`);
  await node.focus();await node.press('Space');assert.equal(await overlay.locator('circle').count(),1);

  await resize(20,[20,20],20);await diagram.locator('[data-network-raster]').waitFor();n=await model(p);
  assert.equal(await labels.count(),0);assert.equal(await diagram.locator('[data-network-neuron]').count(),80);
  const picker=diagram.getByLabel('Елемент вибору на схемі',{exact:true});await reveal(picker);
  await diagram.getByLabel('Шар вибору на схемі',{exact:true}).selectOption(n.layers[0].id);
  await diagram.getByLabel('Нейрон вибору на схемі',{exact:true}).selectOption(n.layers[0].neurons[0].id);
  const rasterId=n.layers[0].neurons[0].weights[1].id;
  await picker.selectOption(rasterId);await overlay.and(diagram.locator(`[data-network-edge="${rasterId}"]`)).waitFor();
  assert.equal(await overlay.locator('text').count(),0);
  const raster=diagram.locator('[data-network-raster]'),previous=await raster.getAttribute('href');
  const pixels=async url=>p.evaluate(async url=>{
    const bitmap=await createImageBitmap(await (await fetch(url)).blob());
    const ctx=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d');
    ctx.drawImage(bitmap,0,0);
    const rgba=ctx.getImageData(0,0,bitmap.width,bitmap.height).data;
    bitmap.close();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)));
  },url);
  const before=await pixels(previous);
  await p.evaluate(id=>window.__plot.store.dispatch({type:'network-value',id,value:-12345.678912345}),rasterId);
  await p.waitForFunction(old=>{const href=document.querySelector('[data-network-raster]')?.getAttribute('href');return href&&href!==old;},previous);
  assert.deepEqual(await pixels(await raster.getAttribute('href')),before,'a weight-only change cannot affect label-free raster pixels');
  await chooseTheme(p,'dark');assert.equal(await overlay.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
});

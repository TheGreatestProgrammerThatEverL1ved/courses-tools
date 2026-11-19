import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,publication} from './plot-helpers.mjs';
import {chooseTheme,rowMenu} from './disclosures.mjs';
const current=async p=>p.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),r=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result'&&r.geometry).at(-1),q=window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate'&&!r.snapshot.realizeShuffle).at(-1);return r&&r.requestId===q?.requestId&&r.sessionId===q?.sessionId&&Object.keys(s.versions).every(k=>r[k]===s.versions[k])&&document.querySelector('.plot-panel')?.dataset.geometry==='accepted';});
const state=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
const curve=(pub,id)=>{const r=pub.geometry.curves.find(r=>r.id===id)?.result;assert.ok(r?.ok,JSON.stringify(r));assert.equal(r.value.status,'sampled');return r.value;};
test('P4 continuous generators: actual endpoints, local scope, stale/history, shuffle and portable file',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'p4-continuous-generators'),p=await h.open(t,undefined,true);
 await p.locator('math-field').first().evaluate(f=>{const d=new DataTransfer();d.setData('text/plain','b=2\nC=(cos(c),sin(c)) for 0<=c<=2*pi\nA=(b,c) for 0<c<b\nD=cases(c>0:1,2) for 0<=c<=1\nS=(shuffle([1,2])[1],c) for 0<c<1');f.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));});await current(p);
 const initial=await state(p),ids=initial.document.items.map(i=>i.id),pub=await publication(p);assert.equal(ids.length,5);
 for(const [x,y] of curve(pub,ids[1]).segments.flat())assert.ok(Math.abs(x*x+y*y-1)<1e-12);
 const ends=curve(pub,ids[3]).markers;assert.ok(ends.some(m=>!m.closed&&m.coordinates[0]===0&&m.coordinates[1]===1));assert.ok(ends.some(m=>m.closed&&m.coordinates[0]===0&&m.coordinates[1]===2));
 const endpoints=()=>p.locator('.numeric-plot-endpoint');await p.waitForFunction(()=>document.querySelectorAll('.numeric-plot-endpoint').length>=7);
 const exact=p.getByLabel('Точне значення b',{exact:true});await p.evaluate(()=>{window.__hold=true;});await exact.fill('3');await exact.press('Enter');await p.waitForFunction(()=>window.__delayed.length>0);assert.equal(await p.locator('.plot-panel').getAttribute('data-phase'),'waiting');
 await p.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).reverse().forEach(deliver=>{deliver();deliver();});});await current(p);const changed=curve(await publication(p),ids[2]);assert.ok(changed.segments.flat().every(([x,y])=>x===3&&y>=0&&y<=3));assert.equal((await state(p)).history.undoDepth,initial.history.undoDepth+1);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(p);assert.ok(curve(await publication(p),ids[2]).segments.flat().every(([x])=>x===2));await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await current(p);
 await p.locator(`.calculator-item[data-item-id="${ids[4]}"]`).getByRole('button',{name:'Перемішати списки',exact:true}).click();await p.waitForFunction(id=>!!window.__plot.store.getSnapshot().document.items.find(i=>i.id===id)?.shuffleOrders,ids[4]);await current(p);const shuffled=curve(await publication(p),ids[4]);assert.equal(new Set(shuffled.segments.flat().map(([x])=>x)).size,1);
 const circleRow=p.locator(`.calculator-item[data-item-id="${ids[1]}"]`);await rowMenu(circleRow);await circleRow.getByLabel('Колір лінії рядка 2',{exact:true}).fill('#1a7f37');await circleRow.locator('.item-menu > summary').click();await p.waitForFunction(id=>window.__plot.store.getSnapshot().document.items.find(i=>i.id===id)?.curveStyle.color==='#1a7f37',ids[1]);
 for(const theme of ['light','dark']){
  await chooseTheme(p,theme);await current(p);await p.waitForFunction(()=>window.__plot.layoutCurrent()&&document.querySelectorAll('.numeric-plot-endpoint').length>=9);
  const nodes=await endpoints().evaluateAll(els=>els.map(e=>({fill:e.getAttribute('fill'),opacity:e.getAttribute('fill-opacity'),stroke:e.getAttribute('stroke'),item:e.dataset.itemId,key:e.dataset.elementKey})));assert.ok(nodes.every(n=>n.item&&n.key));assert.ok(nodes.filter(n=>n.item===ids[1]).every(n=>n.stroke==='#1a7f37'),JSON.stringify({nodes,circle:(await state(p)).document.items[1].curveStyle}));assert.ok(nodes.some(n=>n.opacity==='0'));assert.ok(nodes.some(n=>Number(n.opacity)>0));
  await p.screenshot({path:join(h.artifacts,`continuous-${theme}.png`),fullPage:true});
 }
 await p.locator('.header-menu > summary[aria-label="Файл демонстрації"]').click();const download=p.waitForEvent('download');await p.getByRole('button',{name:'Експортувати демонстрацію',exact:true}).click();const file=await download,path=join(h.artifacts,'continuous.nnlab.json');await file.saveAs(path);const saved=(await state(p)).document;
 await exact.fill('4');await exact.press('Enter');await current(p);await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);await p.getByRole('button',{name:'Замінити',exact:true}).click();await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);await current(p);assert.deepEqual((await state(p)).document,saved);assert.deepEqual(curve(await publication(p),ids[4]).markers,shuffled.markers);
 console.log('P4 continuous captures:',h.artifacts);
});

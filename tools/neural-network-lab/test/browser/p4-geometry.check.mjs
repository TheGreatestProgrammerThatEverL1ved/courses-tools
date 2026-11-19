import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,publication} from './plot-helpers.mjs';
import {chooseTheme,rowMenu} from './disclosures.mjs';
const current=async p=>p.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),r=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1),q=window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate').at(-1);return r&&r.requestId===q?.requestId&&Object.keys(s.versions).every(k=>r[k]===s.versions[k])&&['ready','partial','domain','error'].includes(document.querySelector('.plot-panel').dataset.phase);});
const state=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
const point=(publication,id)=>publication.geometry.curves.find(c=>c.id===id).result.value.coordinates;
test('P4 typed geometry: points/variables/midpoint/polygon through editor, Worker, renderer, history and portable file',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'p4-geometry'),p=await h.open(t);
 await p.locator('math-field').first().evaluate(f=>{const data=new DataTransfer();data.setData('text/plain','a=2\nA=(a,0)\nB=(0,4)\nM=midpoint(A,B)\npolygon((0,0),A,B)\ndistance(A,B)');f.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});await current(p);
 const original=await state(p),ids=original.document.items.map(i=>i.id),pub=await publication(p);assert.deepEqual(point(pub,ids[1]),[2,0]);assert.deepEqual(point(pub,ids[3]),[1,2]);
 const stats=await p.evaluate(()=>window.__plot.stats());assert.equal(stats.points.length,3);assert.ok(stats.curves.some(c=>c.itemId===ids[4]));
 const polygon=p.locator('.calculator-item').nth(4);assert.match(await polygon.locator('.row-result').textContent(),/Полігон: 3 вершин/);
 const exact=p.getByLabel('Точне значення a',{exact:true});await exact.fill('4');await exact.press('Enter');await current(p);const moved=await publication(p);assert.deepEqual(point(moved,ids[1]),[4,0]);assert.deepEqual(point(moved,ids[3]),[2,2]);assert.equal((await state(p)).history.undoDepth,original.history.undoDepth+1);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(p);assert.deepEqual(point(await publication(p),ids[3]),[1,2]);await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await current(p);
 const midpoint=p.locator('.calculator-item').nth(3);await rowMenu(midpoint);await midpoint.getByRole('button',{name:/Обрати рядок/}).click();
 const style=p.getByText('Вигляд точки',{exact:true});await style.click();await p.locator('.point-style-controls').getByRole('combobox',{name:'Маркер точки'}).selectOption('open');
 await p.waitForFunction(id=>window.__plot.stats().points.some(point=>point.itemId===id&&point.fillOpacity===0),ids[3]);
 for(const theme of ['light','dark']){await chooseTheme(p,theme);await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await current(p);await p.waitForFunction(()=>window.__plot.stats().points.length===3&&document.querySelector('.plot-panel')?.dataset.geometry==='accepted');await p.screenshot({path:join(h.artifacts,`geometry-${theme}.png`),fullPage:true});}
 await p.locator('.header-menu > summary[aria-label="Файл демонстрації"]').click();const dl=p.waitForEvent('download');await p.getByRole('button',{name:'Експортувати демонстрацію',exact:true}).click();const file=await dl,path=join(h.artifacts,'geometry.nnlab.json');await file.saveAs(path);const saved=(await state(p)).document;
 await exact.fill('1');await exact.press('Enter');await current(p);await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);await p.getByRole('button',{name:'Замінити',exact:true}).click();await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);await current(p);assert.deepEqual((await state(p)).document,saved);assert.deepEqual(point(await publication(p),ids[3]),[2,2]);
 const invalid=p.locator('.calculator-item').nth(5);await invalid.locator('math-field').evaluate(f=>{f.setValue('y=sin((x,0))');f.dispatchEvent(new InputEvent('input',{bubbles:true}));});await current(p);assert.match(await invalid.locator('.row-result').textContent(),/invalid-type/);assert.equal((await p.evaluate(()=>window.__plot.stats())).points.length,3);
 console.log('P4 geometry captures:',h.artifacts);
});

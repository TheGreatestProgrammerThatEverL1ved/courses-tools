import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,input,finish,publication} from './plot-helpers.mjs';
import {chooseTheme} from './disclosures.mjs';
test('P4 plane: desktop settings, log geometry, mode/history, lock and two themes',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'p4-plane'),p=await h.open(t);
 await input(p,'(10,2)');await finish(p);
 await p.getByLabel('Налаштування площини',{exact:true}).click();
 await p.getByLabel('x мінімум',{exact:true}).fill('1');await p.getByLabel('x максимум',{exact:true}).fill('100');
 await p.getByLabel('x шкала',{exact:true}).selectOption('log');await p.getByLabel('x підпис',{exact:true}).fill('Час');
 await p.getByRole('button',{name:'Застосувати',exact:true}).click();await finish(p);
 const pub=await publication(p);assert.equal(pub.geometry.viewport.coordinates.x.scale,'log');
 try{await p.waitForFunction(()=>window.__plot.stats().points.length===1);}catch(e){console.log('P4 render diagnostic',JSON.stringify(await p.evaluate(()=>({stats:window.__plot.stats(),snapshot:window.__plot.store.getSnapshot(),phase:document.querySelector('.plot-panel')?.dataset,results:window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').slice(-2)}))));await p.screenshot({path:join(h.artifacts,'failed.png')});throw e;}
 const stats=await p.evaluate(()=>window.__plot.stats());assert.equal(stats.points.length,1);assert.ok(Math.abs(stats.points[0].screen[0]-stats.width/2)<1e-8);
 await p.getByRole('dialog',{name:'Координатна площина',exact:true}).press('Escape');
 const b=p.locator('.plot-board'),r=await b.boundingBox();await p.mouse.move(r.x+r.width/2,r.y+r.height/2);await p.mouse.wheel(0,-600);
 await p.waitForFunction(()=>!window.__plot.store.getSnapshot().history.transactionActive);
 await p.waitForFunction(()=>window.__plot.store.getSnapshot().document.viewport.xMin>1);
 const v=await p.evaluate(()=>window.__plot.store.getSnapshot().document.viewport);assert.ok(Math.abs(v.xMin-Math.sqrt(10))<.02);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await finish(p);
 assert.equal((await p.evaluate(()=>window.__plot.store.getSnapshot().document.viewport)).xMin,1);
 await p.locator('.plot-lock').click();await p.getByLabel('Налаштування площини',{exact:true}).click();assert.equal(await p.getByRole('button',{name:'Застосувати',exact:true}).isDisabled(),true);
 await p.getByRole('dialog',{name:'Координатна площина',exact:true}).press('Escape');await p.locator('.plot-lock').click();
 await input(p,'sin(90)');await finish(p);await p.getByLabel('Налаштування площини',{exact:true}).click();await p.getByLabel('Одиниці кутів',{exact:true}).selectOption('degrees');await p.getByRole('button',{name:'Застосувати',exact:true}).click();
 await p.waitForFunction(()=>document.querySelector('.plot-panel')?.dataset.phase==='ready'&&window.__plot.store.getSnapshot().document.viewport.coordinates.angle==='degrees');
 await p.getByRole('dialog',{name:'Координатна площина',exact:true}).press('Escape');
 for(const theme of ['light','dark']){
  await chooseTheme(p,theme);await p.screenshot({path:join(h.artifacts,`plane-${theme}.png`),fullPage:true});
  await p.getByLabel('Налаштування площини',{exact:true}).click();await p.screenshot({path:join(h.artifacts,`settings-${theme}.png`),fullPage:true});await p.getByRole('dialog',{name:'Координатна площина',exact:true}).press('Escape');
 }
 console.log('P4 desktop screenshots:',h.artifacts);
});
test('P4 spatial: real Worker contour/fill, bounded DOM, history and file source roundtrip',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'p4-spatial'),p=await h.open(t);
 await p.evaluate(()=>window.__plot.store.dispatch({type:'set-viewport',viewport:{xMin:-2,xMax:2,yMin:-2,yMax:2}}));
 await input(p,'x^2+y^2=1');await finish(p);
 await p.waitForFunction(()=>window.__plot.stats().curves.some(c=>c.itemId));
 const circle=await publication(p);assert.equal(circle.geometry.curves[0].result.value.topology,'path');
 const stats=await p.evaluate(()=>window.__plot.stats());assert.equal(stats.curves.length,1);assert.match(stats.curves[0].d,/M/);assert.ok(!/NaN|Infinity/.test(stats.curves[0].d));
 await p.screenshot({path:join(h.artifacts,'circle-light.png'),fullPage:true});
 await input(p,'x\\ge0\\land y>0');await finish(p);await p.waitForFunction(()=>document.querySelector('.plot-panel')?.dataset.geometry==='accepted');
 const region=await publication(p);assert.equal(region.geometry.curves[0].result.value.topology,'region');assert.ok(region.geometry.curves[0].result.value.boundaryKinds.includes('strict'));assert.ok(region.geometry.curves[0].result.value.boundaryKinds.includes('inclusive'));
 const filled=await p.evaluate(()=>({stats:window.__plot.stats(),nodes:[...document.querySelectorAll('.plot-renderer path[data-item-id]')].map(p=>({d:p.getAttribute('d'),fill:getComputedStyle(p).fill,opacity:getComputedStyle(p).fillOpacity,dash:getComputedStyle(p).strokeDasharray}))}));
 assert.ok(filled.stats.curves.length<=3);assert.ok(filled.nodes.some(n=>Number(n.opacity)>0));for(const n of filled.nodes)assert.ok(!/NaN|Infinity/.test(n.d));
 await chooseTheme(p,'dark');await p.screenshot({path:join(h.artifacts,'mixed-region-dark.png'),fullPage:true});
 const trigger=p.locator('.header-menu > summary[aria-label="Файл демонстрації"]');await trigger.click();
 const download=p.waitForEvent('download');await p.getByRole('button',{name:'Експортувати демонстрацію',exact:true}).click();const file=await download;const path=join(h.artifacts,'spatial.nnlab.json');await file.saveAs(path);
 const old=await p.evaluate(()=>window.__plot.store.getSnapshot().document);await input(p,'x=1');await finish(p);
 await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);await p.getByRole('button',{name:'Замінити',exact:true}).click();
 await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);await finish(p);assert.deepEqual((await p.evaluate(()=>window.__plot.store.getSnapshot().document)),old);
 await input(p,'(cos(t),sin(t))');await finish(p);await p.getByText('Межі параметра t',{exact:true}).click();
 const beforeBounds=await p.evaluate(()=>window.__plot.store.getSnapshot().history.undoDepth);
 await p.getByLabel('Параметр t max',{exact:true}).fill('pi');await p.getByRole('button',{name:'Застосувати межі t',exact:true}).click();
 await p.waitForFunction(()=>window.__plot.store.getSnapshot().document.items[0].parameterBounds?.max==='pi');await finish(p);
 assert.equal((await p.evaluate(()=>window.__plot.store.getSnapshot().history.undoDepth)),beforeBounds+1);
 const halfCircle=await publication(p);const pts=halfCircle.geometry.curves[0].result.value.segments.flat();assert.ok(pts.length);for(const [x,y] of pts){assert.ok(Math.abs(Math.hypot(x,y)-1)<1e-9);assert.ok(y>=-1e-9);}
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await finish(p);assert.equal((await p.evaluate(()=>window.__plot.store.getSnapshot().document.items[0])).parameterBounds,undefined);
 await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await finish(p);
 await input(p,'r=2');await finish(p);await p.waitForFunction(()=>document.querySelector('.parameter-bounds summary')?.textContent.includes('θ'));
 assert.equal(await p.getByLabel('Слайдер r',{exact:true}).isEnabled(),true);
 const polar=await publication(p);for(const [x,y] of polar.geometry.curves[0].result.value.segments.flat())assert.ok(Math.abs(Math.hypot(x,y)-2)<1e-9);
 await p.screenshot({path:join(h.artifacts,'polar-dark.png'),fullPage:true});
 console.log('P4 spatial screenshots:',h.artifacts);
});

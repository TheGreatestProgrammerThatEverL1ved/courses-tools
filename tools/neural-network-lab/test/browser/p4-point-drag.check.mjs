import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,publication} from './plot-helpers.mjs';
import {chooseTheme} from './disclosures.mjs';
const current=async p=>p.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),r=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1),q=window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate').at(-1);return r&&r.requestId===q?.requestId&&Object.keys(s.versions).every(k=>r[k]===s.versions[k])&&['ready','partial','domain','error'].includes(document.querySelector('.plot-panel').dataset.phase);});
const state=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
// Chromium pointer coordinates have Float32/CSS subpixel quantization; the
// raw inverse itself has exact independent 1/10/100 unit oracles.
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-4,`${a} ≈ ${b}`);
async function drag(p,handle,dx,dy=0,cancel=false){await handle.scrollIntoViewIfNeeded();const b=await handle.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+dx,y+dy,{steps:8});if(cancel)await p.keyboard.press('Escape');await p.mouse.move(x+dx,y+dy);await p.mouse.up();await current(p);}
test('P4 point drag: shared variables, navigation lock, one Undo, keyboard, cancel, stale and log inverse',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'p4-point-drag'),p=await h.open(t,undefined,true);
 await p.locator('math-field').first().evaluate(f=>{const data=new DataTransfer();data.setData('text/plain','a=2\n(a,a^2)\ny=ax\nP=(1,1)');f.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});await current(p);
 const initial=await state(p),ids=initial.document.items.map(i=>i.id),handle=p.locator(`[data-drag-point="${ids[1]}"]`),literal=p.locator(`[data-drag-point="${ids[3]}"]`);
 if(await p.getByRole('button',{name:'Блокування виду',exact:true}).getAttribute('aria-pressed')==='false')await p.getByRole('button',{name:'Блокування виду',exact:true}).click();assert.equal(await p.getByRole('button',{name:'Блокування виду',exact:true}).getAttribute('aria-pressed'),'true');await handle.waitFor();
 const width=(await p.locator('.plot-board').boundingBox()).width,unit=Math.floor(width)/20;
 await drag(p,handle,unit);let after=await state(p);near(Number(after.document.items[0].source.split('=')[1]),3);assert.equal(after.history.undoDepth,initial.history.undoDepth+1);assert.deepEqual(after.document.viewport,initial.document.viewport);let pub=await publication(p);let point=pub.geometry.curves.find(c=>c.id===ids[1]).result.value.coordinates;near(point[0],3);near(point[1],9);
 const curve=pub.geometry.curves.find(c=>c.id===ids[2]).result.value;for(const [x,y] of curve.segments.flat())near(y,point[0]*x);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(p);assert.equal((await state(p)).document.items[0].source,'a=2');await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await current(p);
 await handle.focus();const keyboard=await state(p);await p.keyboard.press('ArrowLeft');await current(p);after=await state(p);assert.equal(after.history.undoDepth,keyboard.history.undoDepth+1);near(Number(after.document.items[0].source.split('=')[1]),3-10/unit);
 const committed=after.document;await drag(p,handle,-unit,30,true);assert.deepEqual((await state(p)).document,committed);
 const beforeLiteral=await state(p),yUnit=Math.floor((await p.locator('.plot-board').boundingBox()).height)/20;await drag(p,literal,unit,-yUnit);after=await state(p);assert.equal(after.history.undoDepth,beforeLiteral.history.undoDepth+1);pub=await publication(p);point=pub.geometry.curves.find(c=>c.id===ids[3]).result.value.coordinates;near(point[0],2);near(point[1],2);
 // A pending mathematical frame removes old draggable affordances.
 await p.evaluate(()=>{window.__hold=true;});const exact=p.getByLabel('Точне значення a',{exact:true});await exact.fill('2');await exact.press('Enter');await p.waitForFunction(()=>window.__delayed.length>0);assert.equal(await p.locator('[data-drag-point]').count(),0);
 await p.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).forEach(deliver=>{deliver();deliver();});});await current(p);near((await publication(p)).geometry.curves.find(c=>c.id===ids[1]).result.value.coordinates[0],2);
 // Resize cancels the active math transaction and its queued pointer tail.
 const beforeResize=(await state(p)).document;const b=await handle.boundingBox();await p.mouse.move(b.x+14,b.y+14);await p.mouse.down();await p.mouse.move(b.x+35,b.y+14,{steps:3});await p.setViewportSize({width:1200,height:768});await p.waitForFunction(()=>innerWidth===1200&&!window.__plot.store.getSnapshot().history.transactionActive);await p.mouse.up();await current(p);assert.equal((await state(p)).history.transactionActive,false);assert.deepEqual((await state(p)).document,beforeResize);
 await p.getByRole('button',{name:'Блокування виду',exact:true}).click();await p.getByLabel('Налаштування площини',{exact:true}).click();for(const axis of ['x','y']){await p.getByLabel(`${axis} мінімум`,{exact:true}).fill('1');await p.getByLabel(`${axis} максимум`,{exact:true}).fill('100');await p.getByLabel(`${axis} шкала`,{exact:true}).selectOption('log');}await p.getByRole('button',{name:'Застосувати',exact:true}).click();await p.getByRole('dialog',{name:'Координатна площина',exact:true}).press('Escape');await current(p);
 const board=await p.locator('.plot-board').boundingBox(),hb=await handle.boundingBox(),marker=await p.evaluate(id=>window.__plot.stats().points.find(point=>point.itemId===id),ids[1]),grabOffset=hb.x+14-board.x-marker.screen[0],target=board.x+Math.floor(board.width)/2+grabOffset;
 await p.mouse.move(hb.x+14,hb.y+14);await p.mouse.down();await p.mouse.move(target,hb.y+14,{steps:8});await p.mouse.up();await current(p);pub=await publication(p);point=pub.geometry.curves.find(c=>c.id===ids[1]).result.value.coordinates;near(point[0],10);near(point[1],100);
 for(const theme of ['light','dark']){await chooseTheme(p,theme);await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await current(p);await p.screenshot({path:join(h.artifacts,`drag-${theme}.png`),fullPage:true});}
 console.log('P4 point drag captures:',h.artifacts);
});

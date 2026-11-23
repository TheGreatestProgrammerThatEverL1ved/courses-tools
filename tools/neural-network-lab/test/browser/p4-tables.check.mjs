import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,publication} from './plot-helpers.mjs';
import {chooseTheme} from './disclosures.mjs';
const current=async p=>p.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),r=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result'&&r.geometry).at(-1),q=window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate'&&!r.snapshot.inspection&&!r.snapshot.realizeShuffle).at(-1);return r&&r.requestId===q?.requestId&&r.sessionId===q?.sessionId&&Object.keys(s.versions).every(k=>r[k]===s.versions[k])&&document.querySelector('.plot-panel')?.dataset.geometry==='accepted';});
const state=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
const paste=(element,text)=>element.evaluate((field,text)=>{const d=new DataTransfer();d.setData('text/plain',text);field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:d}));},text);
const points=(pub,id)=>{const r=pub.geometry.curves.find(r=>r.id===id)?.result;assert.ok(r?.ok);return r.value.segments.flat();};
test('P4 native tables: rectangular paste, cell formulas, dependent columns, history, stale delivery, function table and file',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'p4-tables'),p=await h.open(t,undefined,true);
 await paste(p.locator('math-field').first(),'-1\t1\n0\t\n2\t4');await current(p);
 const initial=await state(p),table=initial.document.items[0],id=table.id;assert.equal(table.kind,'table');assert.equal(initial.history.undoDepth,1);assert.deepEqual(points(await publication(p),table.columns[1].plotId),[[-1,1],[2,4]]);
 const grid=p.locator(`[data-table-id="${id}"]`),x=grid.getByLabel('Комірка x_1, рядок 2',{exact:true}),y=grid.getByLabel('Комірка y_1, рядок 2',{exact:true});
  await y.fill('1/0');await y.press('Enter');await current(p);assert.equal(await grid.locator('[data-table-cell-id="'+table.columns[1].cells[1].id+'"] [data-code]').getAttribute('data-code'),'domain-error');assert.deepEqual(points(await publication(p),table.columns[1].plotId),[[-1,1],[2,4]]);
  await grid.getByLabel('Формула',{exact:true}).nth(1).check();const formula=grid.getByLabel('Формула y_1',{exact:true});await formula.fill('1/x_1');await formula.press('Enter');await current(p);assert.deepEqual(points(await publication(p),table.columns[1].plotId),[[-1,-1],[2,.5]]);assert.equal(await grid.locator('tbody tr').nth(1).locator('[data-code]').getAttribute('data-code'),'domain-error');
 const before=await state(p);await p.evaluate(()=>{window.__hold=true;});await x.fill('1');await x.press('Enter');await p.waitForFunction(()=>window.__delayed.length>0);await x.fill('2');await x.press('Enter');await p.evaluate(()=>{window.__hold=false;window.__delayed.splice(0).reverse().forEach(deliver=>{deliver();deliver();});});await current(p);assert.deepEqual(points(await publication(p),table.columns[1].plotId),[[-1,-1],[2,.5],[2,.5]]);assert.equal((await state(p)).history.undoDepth,before.history.undoDepth+2);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(p);assert.deepEqual(points(await publication(p),table.columns[1].plotId),[[-1,-1],[1,1],[2,.5]]);await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await current(p);
 await grid.getByLabel('Дії рядка 3 таблиці',{exact:true}).click();await grid.getByRole('button',{name:'Рядок 3 вище',exact:true}).click();await current(p);const reordered=(await state(p)).document.items[0];assert.deepEqual(reordered.rowIds,[table.rowIds[0],table.rowIds[2],table.rowIds[1]]);assert.equal(reordered.columns[0].cells[2].id,table.columns[0].cells[1].id);
 await paste(grid.getByLabel('Комірка x_1, рядок 1',{exact:true}),'8\t9');assert.match(await grid.getByRole('alert').innerText(),/лише для читання/);assert.equal((await state(p)).document.items[0].columns[0].cells[0].source,'-1');
 await grid.getByLabel('З’єднати',{exact:true}).check();await current(p);assert.ok((await publication(p)).geometry.curves.find(r=>r.id===table.columns[1].plotId).result.value.connectionSegments.length);
 for(const theme of ['light','dark']){await chooseTheme(p,theme);await current(p);await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await grid.locator('.table-scroll').evaluate(el=>{el.scrollLeft=0;el.querySelectorAll('details').forEach(d=>{d.open=false;});});await p.screenshot({path:join(h.artifacts,`tables-${theme}.png`),fullPage:true});}
 await p.getByRole('button',{name:'Додати вираз',exact:true}).click();await paste(p.locator('math-field').first(),'f(t)=t^2+1');await current(p);await p.getByRole('button',{name:'Створити таблицю функції',exact:true}).click();await current(p);const tables=(await state(p)).document.items.filter(i=>i.kind==='table'),generated=tables[1];assert.equal(tables.length,2);assert.deepEqual(points(await publication(p),generated.columns[1].plotId),[[-2,5],[-1,2],[0,1],[1,2],[2,5]]);

 await p.getByRole('button',{name:'Додати вираз',exact:true}).click();await paste(p.locator('math-field').last(),'L=[1...8]');await current(p);
 const generatedGrid=p.locator(`[data-table-id="${generated.id}"]`);await generatedGrid.getByLabel('Формула',{exact:true}).first().check();
 const xFormula=generatedGrid.getByLabel('Формула '+generated.columns[0].symbol,{exact:true}),yFormula=generatedGrid.getByLabel('Формула '+generated.columns[1].symbol,{exact:true});
 await xFormula.fill('L');await xFormula.press('Enter');await yFormula.fill('2');await yFormula.press('Enter');await current(p);assert.equal(await generatedGrid.locator('tbody tr').count(),8);assert.deepEqual(points(await publication(p),generated.columns[1].plotId),Array.from({length:8},(_,i)=>[i+1,2]));
 assert.equal(await generatedGrid.getByLabel('Значення '+generated.columns[1].symbol+', рядок 8',{exact:true}).textContent(),'2');
 await xFormula.fill('[1...a]');await xFormula.press('Enter');await p.getByRole('button',{name:'Додати вираз',exact:true}).click();await paste(p.locator('math-field').last(),'a=8\n('+generated.columns[0].symbol+','+generated.columns[1].symbol+') for a=[3]');await current(p);const scoped=(await state(p)).document.items.at(-1);assert.deepEqual(points(await publication(p),scoped.id),[[1,2],[2,2],[3,2]]);assert.equal(await generatedGrid.locator('tbody tr').count(),8);

 await p.locator('.header-menu > summary[aria-label="Файл демонстрації"]').click();const download=p.waitForEvent('download');await p.getByRole('button',{name:'Експортувати демонстрацію',exact:true}).click();const file=await download,path=join(h.artifacts,'tables.nnlab.json');await file.saveAs(path);const saved=(await state(p)).document;
 await x.fill('3');await x.press('Enter');await current(p);await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);await p.getByRole('button',{name:'Замінити',exact:true}).click();await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);await current(p);assert.deepEqual((await state(p)).document,saved);assert.deepEqual(points(await publication(p),generated.columns[1].plotId),Array.from({length:8},(_,i)=>[i+1,2]));
 console.log('P4 table captures:',h.artifacts);
});

test('P11 table draft: focused Enter, normalized/rejected edits, TSV supersession and IME', {timeout: 90000}, async t=>{
 const h=await createPlotHarness(t,'p11-table-draft'),p=await h.open(t);
 await paste(p.locator('math-field').first(),'1\t2\n4\t5');
 await current(p);
 const grid=p.locator('.data-table-editor');
 const model=async()=>{const s=await state(p);return {table:s.document.items[0],depth:s.history.undoDepth};};
 const initial=await model(), ids=table=>table.columns.flatMap(c=>[c.id,...c.cells.map(v=>v.id)]);
 const x=grid.getByLabel('Комірка x_1, рядок 1',{exact:true}), y=grid.getByLabel('Комірка y_1, рядок 1',{exact:true});
 const firstName=grid.getByLabel('Ім’я стовпця 1'), secondName=grid.getByLabel('Ім’я стовпця 2');
 await firstName.fill('y_1');await firstName.press('Enter');
 await grid.getByRole('alert').waitFor();
 assert.equal(await firstName.inputValue(),'x_1');
 assert.deepEqual(await model(),initial);
 await x.fill(' 1 ');await x.press('Enter');
 assert.equal(await x.evaluate(el=>el===document.activeElement),true);
 assert.equal(await x.inputValue(),'1');
 await p.keyboard.press('Tab');
 assert.deepEqual(await model(),initial);

 await x.fill('9');await paste(x,'1\t3');await p.keyboard.press('Tab');await current(p);
 const pasted=await model();
 assert.deepEqual(pasted.table.columns.map(c=>c.cells[0].source),['1','3']);
 assert.deepEqual(ids(pasted.table),ids(initial.table));
 assert.equal(pasted.depth,initial.depth+1);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(p);
 assert.deepEqual(await model(),initial);
 assert.equal(await y.inputValue(),'2');

 await x.fill('8');
 for(const key of ['Enter','Escape']) {
  assert.equal(await x.evaluate((el,key)=>el.dispatchEvent(new KeyboardEvent('keydown',{key,isComposing:true,bubbles:true,cancelable:true})),key),true);
  assert.deepEqual(await model(),initial);
  assert.equal(await x.inputValue(),'8');
 }
 await x.press('Enter');await p.keyboard.press('Tab');await current(p);
 const after=await model();
 assert.equal(after.table.columns[0].cells[0].source,'8');
 assert.equal(after.depth,initial.depth+1);
 assert.deepEqual(ids(after.table),ids(initial.table));

 await secondName.fill('z_1');await secondName.press('Enter');await current(p);
 await firstName.fill('y_1');await firstName.press('Enter');await current(p);
 const renamed=await model();
 assert.deepEqual(renamed.table.columns.map(c=>c.symbol),['y_1','z_1']);
 assert.equal(renamed.depth,after.depth+2);
 assert.deepEqual(ids(renamed.table),ids(initial.table));
});

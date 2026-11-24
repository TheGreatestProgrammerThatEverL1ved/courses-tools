import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,publication} from './plot-helpers.mjs';
import {chooseTheme} from './disclosures.mjs';
const current=async p=>p.waitForFunction(()=>{const s=window.__plot.store.getSnapshot(),r=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type==='result').at(-1);return r&&Object.keys(s.versions).every(k=>r[k]===s.versions[k])&&['ready','partial','domain','error'].includes(document.querySelector('.plot-panel').dataset.phase);});
const state=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
test('P4 dependent sliders: actual Worker, history, stale rejection, cycles and source remains authoritative',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'p4-slider-bounds'),p=await h.open(t,undefined,true);
 await p.locator('math-field').first().evaluate(f=>{const data=new DataTransfer();data.setData('text/plain','a=2\nb=4\ny=ax\n(a,a^2)');f.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});await current(p);
 const row=p.locator('.calculator-item[data-item-kind="math"]').first(),controls=row.locator('.scalar-slider'),slider=p.getByRole('slider',{name:'Слайдер a',exact:true});
 await controls.getByText('Межі та крок слайдера',{exact:true}).click();
 for(const [key,value] of Object.entries({min:'-b',max:'b',step:'b/10'}))await controls.getByLabel(key,{exact:true}).fill(value);
 const before=await state(p);await controls.getByRole('button',{name:'Застосувати межі',exact:true}).click();await current(p);
 const initial=await state(p);assert.equal(initial.history.undoDepth,before.history.undoDepth+1);assert.equal(initial.versions.mathRevision,before.versions.mathRevision+1);assert.equal(await slider.getAttribute('max'),'4');assert.equal(await slider.getAttribute('step'),'0.4');assert.equal(await slider.isEnabled(),true);
 const b=p.getByLabel('Точне значення b',{exact:true});await b.fill('1');await b.press('Enter');await current(p);assert.equal((await state(p)).document.items[0].source,'a=2');assert.equal(await slider.getAttribute('max'),'1');assert.match(await controls.textContent(),/поза min\/max/);assert.equal(await row.locator('.row-result').textContent(),'= 2');
 await b.fill('5');await b.press('Enter');await current(p);assert.equal(await slider.getAttribute('max'),'5');
 await slider.focus();const keyStart=await state(p);await p.keyboard.press('ArrowRight');await current(p);let after=await state(p);assert.equal(after.history.undoDepth,keyStart.history.undoDepth+1);assert.equal(after.document.items[0].source,'a=2.5');assert.deepEqual((await p.evaluate(()=>window.__plot.stats())).points[0].coordinates,[2.5,6.25]);
 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(p);assert.equal((await state(p)).document.items[0].source,'a=2');
 await slider.scrollIntoViewIfNeeded();const box=await slider.boundingBox(),y=box.y+box.height/2,pointerStart=await state(p);
 await p.mouse.move(box.x+box.width*.5,y);await p.mouse.down();await p.mouse.move(box.x+box.width*.85,y,{steps:4});await p.mouse.up();await current(p);after=await state(p);assert.equal(after.history.undoDepth,pointerStart.history.undoDepth+1);
 const saved=after.document;await p.mouse.move(box.x+box.width*.7,y);await p.mouse.down();await p.mouse.move(box.x+box.width*.2,y,{steps:3});await p.keyboard.press('Escape');await p.mouse.move(box.x+box.width*.9,y);await p.mouse.up();await current(p);assert.deepEqual((await state(p)).document,saved);
 // Results held at the Worker boundary cannot enable a control for old bounds.
 await p.evaluate(()=>{window.__hold=true;});await b.fill('8');await b.press('Enter');await p.waitForFunction(()=>window.__delayed.length>0);assert.equal(await slider.isDisabled(),true);
 await p.evaluate(()=>{window.__hold=false;for(const deliver of window.__delayed.splice(0))deliver();});await current(p);assert.equal(await slider.getAttribute('max'),'8');
 await controls.getByLabel('max',{exact:true}).fill('a');await controls.getByRole('button',{name:'Застосувати межі',exact:true}).click();await current(p);assert.equal(await slider.isDisabled(),true);assert.match(await controls.textContent(),/cyclic-dependency/);assert.equal(await row.locator('.row-result').textContent(),`= ${Number(saved.items[0].source.split('=')[1])}`);
 await controls.getByLabel('max',{exact:true}).fill('b');await controls.getByLabel('step',{exact:true}).fill('-b');await controls.getByRole('button',{name:'Застосувати межі',exact:true}).click();await current(p);assert.match(await controls.textContent(),/domain-error/);assert.equal(await slider.isDisabled(),true);
 await controls.getByLabel('step',{exact:true}).fill('b/10');await controls.getByRole('button',{name:'Застосувати межі',exact:true}).click();await current(p);assert.equal(await slider.isEnabled(),true);
 const pub=await publication(p);assert.deepEqual(pub.result.value.rows.find(r=>r.id===initial.document.items[0].id).sliderResult,{ok:true,value:{min:-8,max:8,step:0.8}});
 for(const theme of ['light','dark']){await chooseTheme(p,theme);await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await current(p);await p.waitForFunction(()=>document.querySelector('.plot-panel')?.dataset.geometry==='accepted'&&window.__plot.stats().curves.length>0&&document.querySelector('.slider-bound-summary')?.textContent.includes('Зараз: -8 … 8'));await p.screenshot({path:join(h.artifacts,`slider-${theme}.png`),fullPage:true});}
 console.log('P4 dependent slider captures:',h.artifacts);
});

test('P11 exact scalar draft follows a native slider drag after the dependent step changes',{timeout:120000},async t=>{
 const h=await createPlotHarness(t,'p11-scalar-draft'),p=await h.open(t);
 await p.locator('math-field').first().evaluate(f=>{const data=new DataTransfer();data.setData('text/plain','a=2\nm=6\ny=ax');f.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});await current(p);
 const controls=p.locator('.scalar-slider').first(),slider=p.getByRole('slider',{name:'Слайдер a',exact:true}),exact=p.getByLabel('Точне значення a',{exact:true}),output=controls.locator('output');
 const apply=controls.getByRole('button',{name:'Застосувати межі',exact:true}),step=controls.getByLabel('step',{exact:true});
 await controls.getByText('Межі та крок слайдера',{exact:true}).click();
 await controls.getByLabel('min',{exact:true}).fill('-6');await controls.getByLabel('max',{exact:true}).fill('m');await step.fill('1');await apply.click();await current(p);
 await exact.fill('3.5');await exact.press('Enter');await current(p);
 await step.fill('0.2');await apply.click();await current(p);
 assert.equal(await slider.getAttribute('step'),'0.2');assert.equal(await slider.getAttribute('max'),'6');
 const before=await state(p);assert.equal(before.document.items[0].source,'a=3.5');

 // Native pointerdown opens the transaction before the focused exact input blurs.
 await slider.scrollIntoViewIfNeeded();await exact.click();assert.equal(await exact.inputValue(),'3.5');
 await exact.evaluate(el=>el.addEventListener('focusout',event=>{
   window.__exactBlur={trusted:event.isTrusted,transactionActive:window.__plot.store.getSnapshot().history.transactionActive};
 },{once:true}));
 const box=await slider.boundingBox(),y=box.y+box.height/2;
 await p.mouse.move(box.x+box.width*.86,y);await p.mouse.down();
 await p.mouse.move(box.x+box.width*.75,y,{steps:4});await p.mouse.up();await current(p);
 assert.deepEqual(await p.evaluate(()=>window.__exactBlur),{trusted:true,transactionActive:true});
 const after=await state(p),value=after.document.items[0].source.split('=')[1];
 assert.notEqual(value,'3.5');assert.equal(after.history.transactionActive,false);
 assert.equal(after.history.undoDepth,before.history.undoDepth+1);
 assert.equal(await slider.inputValue(),value);assert.equal(await output.textContent(),value);
 assert.equal(await exact.inputValue(),value,'exact field must reflect the final scalar after native drag');
 assert.equal(await controls.getByRole('alert').count(),0);

 await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await current(p);
 assert.deepEqual((await state(p)).document,before.document);assert.equal(await exact.inputValue(),'3.5');assert.equal(await output.textContent(),'3.5');
 await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await current(p);
 assert.deepEqual((await state(p)).document,after.document);assert.equal(await exact.inputValue(),value);assert.equal(await output.textContent(),value);

 await exact.fill('-');await exact.press('Tab');
 assert.equal(await exact.inputValue(),'-');assert.match(await controls.getByRole('alert').textContent(),/Введіть завершене скінченне число/);
 assert.deepEqual((await state(p)).document,after.document);assert.equal((await state(p)).history.undoDepth,after.history.undoDepth);
 await exact.click();await exact.fill('2.3');await exact.press('Tab');await current(p);
 const typed=await state(p);assert.equal(typed.document.items[0].source,'a=2.3');assert.equal(typed.history.undoDepth,after.history.undoDepth+1);
 assert.equal(await exact.inputValue(),'2.3');assert.equal(await controls.getByRole('alert').count(),0);

 // A real text edit is not the same as an untouched focus snapshot.
 await exact.click();await exact.fill('1.1');assert.equal(await exact.inputValue(),'1.1');
 await p.mouse.move(box.x+box.width*.7,y);await p.mouse.down();
 await p.mouse.move(box.x+box.width*.3,y,{steps:4});await p.mouse.up();await current(p);
 const changed=await state(p);assert.equal(changed.history.undoDepth,typed.history.undoDepth+1);
 assert.equal(changed.document.items[0].source,`a=${await output.textContent()}`);
 assert.notEqual(changed.document.items[0].source,'a=1.1');assert.equal(await exact.inputValue(),'1.1');
});

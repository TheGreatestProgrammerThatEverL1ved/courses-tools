import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {createPlotHarness,publication} from './plot-helpers.mjs';

const state=page=>page.evaluate(()=>window.__plot.store.getSnapshot());
const row=(page,id)=>page.locator(`[data-result-id="${id}"]`);
const near=(a,b,eps)=>assert.ok(Math.abs(a-b)<=eps,`${a} ≠ ${b} ± ${eps}`);
async function paste(page,source){
  await page.locator('math-field').first().evaluate((field,text)=>{
    const data=new DataTransfer();data.setData('text/plain',text);
    field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },source);
}
async function current(page){
  try{await page.waitForFunction(()=>{
    const s=window.__plot.store.getSnapshot(),m=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.geometry).at(-1),
      q=window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate'&&r.snapshot.plot).at(-1);
    return m?.requestId===q?.requestId&&m?.geometry&&Object.keys(s.versions).every(k=>m[k]===s.versions[k])
      &&!document.querySelector('.plot-analysis')&&document.querySelector('.plot-panel')?.dataset.phase!=='waiting';
  });}catch(error){
    console.error(await page.evaluate(()=>{
      const p=document.querySelector('.plot-panel'),s=window.__plot.store.getSnapshot();
      return {phase:p?.dataset.phase,analysis:p?.querySelector('.plot-analysis')?.textContent,
        notice:p?.querySelector('.plot-notice')?.textContent,versions:s.versions,
        rows:s.document.items.map(i=>i.source),workers:window.__workerTraffic.slice(-8).map(w=>({
          terminated:w.terminated,requests:w.requests.slice(-3).map(({snapshot,...q})=>({...q,hasMemo:!!snapshot?.analysis,rows:snapshot?.rows?.length})),
          responses:w.responses.slice(-3).map(({result,geometry,entries,...r})=>({...r,diagnostics:result?.ok?result.value.rows.filter(v=>!v.result.ok).map(v=>[v.source,v.result.diagnostic.reason??v.result.diagnostic.code]):result?.diagnostic,hasGeometry:!!geometry,entries:entries?.length})),
        }))};
    }).then(v=>JSON.stringify(v)));
    throw error;
  }
  return publication(page);
}
const undo=page=>page.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();
const redo=page=>page.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();

test('P5 MathLive→analysis Worker→results and plot→Undo/Redo→file→further editing',{timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p5-analysis'),page=await h.open(t);
  await paste(page,[
    's=2','L=[0,1,2,3]','M=s L+1','M~m L+b','y=m x+b',
    'd=int_0^1 x^2 dx','measurementValue(d)','F(n)=cases(n<=1:1,F(n-1)+F(n-2))','a=F(40)','1+i',
    'Y=[2,3.2974425414002564,5.43656365691809,8.963378140676129]','Y~c exp(k L)',
  ].join('\n'));
  await page.waitForFunction(()=>window.__plot.store.getSnapshot().document.items.length===12);
  const mode=page.getByRole('checkbox',{name:'Комплексний режим',exact:true});
  await mode.focus();await page.keyboard.press('Space');
  const ids=(await state(page)).document.items.map(r=>r.id);
  let p=await current(page);
  const report=(i)=>p.result.value.rows.find(v=>v.id===ids[i]).result;
  const slope=()=>report(3).value.parameters.find(v=>v.name==='m').value;
  near(slope(),2,1e-8);near(report(5).value.value,1/3,1e-8);
  assert.equal(report(8).value.value,165580141);
  const nonlinear=report(11).value;
  assert.equal(nonlinear.method,'nonlinear');
  near(nonlinear.parameters.find(v=>v.name==='c').value,2,1e-7);
  near(nonlinear.parameters.find(v=>v.name==='k').value,.5,1e-7);
  assert.ok(nonlinear.residuals.every(v=>Math.abs(v)<=1e-8));
  assert.match(await row(page,ids[5]).textContent(),/±.*оцінка похибки/);
  assert.match(await row(page,ids[3]).textContent(),/RMSE = .*R² = 1/);
  const residuals=page.locator(`.calculator-item[data-item-id="${ids[3]}"]`).getByText('Залишки регресії (4)',{exact:true});
  await residuals.click();
  assert.equal(await residuals.locator('..').locator('li').count(),4);
  const shape=()=>p.geometry.curves.find(v=>v.id===ids[4]).result.value.segments;
  assert.ok(shape().flat().length);
  shape().flat().forEach(([x,y])=>near(y,2*x+1,1e-8));
  const point=()=>page.evaluate(id=>window.__plot.stats().points.find(p=>p.itemId===id)?.coordinates,ids[9]);
  await page.waitForFunction(id=>window.__plot.stats().points.some(p=>p.itemId===id),ids[9]);
  assert.deepEqual(await point(),[1,1]);

  const exact=page.getByLabel('Точне значення s',{exact:true});
  await exact.fill('3');await exact.press('Enter');p=await current(page);near(slope(),3,1e-8);
  await undo(page);p=await current(page);near(slope(),2,1e-8);
  await redo(page);p=await current(page);near(slope(),3,1e-8);
  await mode.focus();await page.keyboard.press('Space');p=await current(page);
  assert.equal(report(9).diagnostic.reason,'complex-in-real');
  await undo(page);p=await current(page);assert.equal((await state(page)).document.complexMode,true);
  await page.waitForFunction(id=>window.__plot.stats().points.some(p=>p.itemId===id),ids[9]);
  assert.deepEqual(await point(),[1,1]);

  await page.locator('.header-menu > summary[aria-label="Файл демонстрації"]').click();
  const downloading=page.waitForEvent('download');
  await page.getByRole('button',{name:'Експортувати демонстрацію',exact:true}).click();
  const path=join(h.artifacts,'p5.nnlab.json');await (await downloading).saveAs(path);
  const saved=(await state(page)).document;
  await exact.fill('5');await exact.press('Enter');p=await current(page);near(slope(),5,1e-8);
  await page.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);
  await page.getByRole('button',{name:'Замінити',exact:true}).click();
  await page.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);
  p=await current(page);assert.deepEqual((await state(page)).document,saved);near(slope(),3,1e-8);
  await exact.fill('4');await exact.press('Enter');p=await current(page);near(slope(),4,1e-8);
  assert.equal(await page.evaluate(()=>window.__workerTraffic.some(w=>w.requests.some(q=>q.purpose==='analysis')&&w.responses.some(r=>r.purpose==='analysis'&&r.type==='result'))),true);

  const production=await h.open(t,h.productOrigin);
  await paste(production,'d=int_0^1 x^2 dx\n1+i');
  await production.getByRole('checkbox',{name:'Комплексний режим',exact:true}).check();
  await production.waitForFunction(()=>{
    const outputs=[...document.querySelectorAll('.row-result')];
    return outputs.some(r=>r.textContent.includes('0.33333333333')&&getComputedStyle(r).visibility!=='hidden')
      &&outputs.some(r=>r.textContent.includes('(1, 1)')&&getComputedStyle(r).visibility!=='hidden')
      &&document.querySelector('.numeric-plot-point')&&document.querySelector('.plot-panel')?.dataset.geometry==='accepted';
  });
});

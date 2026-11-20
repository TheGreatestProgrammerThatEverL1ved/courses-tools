import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {createPlotHarness,publication} from './plot-helpers.mjs';

const state=page=>page.evaluate(()=>window.__plot.store.getSnapshot());
const row=(page,id)=>page.locator(`[data-result-id="${id}"]`);
const near=(a,b,eps)=>assert.ok(Math.abs(a-b)<=eps,`${a} ≠ ${b} ± ${eps}`);
async function paste(page,source,target=page.locator('math-field').first()){
  await target.evaluate((field,text)=>{
    const data=new DataTransfer();data.setData('text/plain',text);
    field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },source);
}
async function current(page){
  try{await page.waitForFunction(()=>{
    const s=window.__plot.store.getSnapshot(),m=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.geometry).at(-1),
      q=window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.type==='evaluate'&&r.snapshot.plot).at(-1);
    return m?.requestId===q?.requestId&&m?.sessionId===q?.sessionId&&m?.geometry&&Object.keys(s.versions).every(k=>m[k]===s.versions[k])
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
  const h=await createPlotHarness(t,'p5-analysis'),page=await h.open(t,h.origin,'analysis');
  await paste(page,[
    's=2','L=[0,1,2,3]','M=s L+1','M~m L+b','y=m x+b',
    'd=int_0^1 x^2 dx','measurementValue(d)','F(n)=cases(n<=1:1,F(n-1)+F(n-2))','a=F(40)','1+i',
    'Y=[2,3.2974425414002564,5.43656365691809,8.963378140676129]','Y~c exp(k L)',
    'I=int_0^1 (sin(8*pi*x)^2+x^4/1000000) dx','y=measurementValue(I)*x',
  ].join('\n'));
  await page.waitForFunction(()=>window.__plot.store.getSnapshot().document.items.length===14
    &&window.__plot.store.getSnapshot().document.items.some(r=>r.source.startsWith('I=')));
  const ids=(await state(page)).document.items.map(r=>r.id);
  let p=await current(page);
  const integralLine=p.geometry.curves.find(v=>v.id===ids[13])?.result;
  assert.ok(integralLine?.ok&&'segments' in integralLine.value,
    JSON.stringify(p.result.value.rows.filter(v=>ids.slice(12).includes(v.id))));
  const integralPoints=integralLine.value.segments.flat();
  assert.ok(integralPoints.some(([x])=>Math.abs(x)>=1));
  integralPoints.forEach(([x,y])=>near(y,(.5+1/5000000)*x,1e-8));
  const mode=page.getByRole('checkbox',{name:'Комплексний режим',exact:true});
  await mode.focus();await page.keyboard.press('Space');
  p=await current(page);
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

  // Buffer a real old analysis terminal at the listener boundary. Replace the
  // document, then deliver that old callback twice after a new accepted frame.
  // The separate concurrency check never delays any Worker messages.
  await page.locator(`.calculator-item[data-item-id="${ids[4]}"] math-field`).focus();
  const fit=page.getByRole('button',{name:'Підлаштувати Y до кривої на поточному X'});
  await page.waitForFunction(()=>document.querySelector('.plot-curve-fit button')?.getAttribute('aria-disabled')==='false');
  await page.evaluate(()=>{window.__hold=true;});
  await exact.fill('9');await exact.press('Enter');
  await page.locator(`.calculator-item[data-item-id="${ids[4]}"] math-field`).focus();
  await page.waitForFunction(()=>window.__delayed.length>0&&document.querySelector('.plot-analysis[data-analysis-phase="waiting"]'));
  assert.equal(await fit.getAttribute('aria-disabled'),'true');
  assert.doesNotMatch(await row(page,ids[3]).textContent(),/m\s*=\s*4/);
  await page.evaluate(()=>{
    window.__hold=false;
    window.__p5Late=window.__delayed.splice(0);
  });
  await page.locator('.header-menu > summary[aria-label="Файл демонстрації"]').click();
  const pendingDownload=page.waitForEvent('download');
  await page.getByRole('button',{name:'Експортувати демонстрацію',exact:true}).click();
  const pendingPath=join(h.artifacts,'p5-pending.nnlab.json');
  await (await pendingDownload).saveAs(pendingPath);
  const pending=JSON.parse(await readFile(pendingPath,'utf8'));
  assert.equal(pending.document.items.find(r=>r.id===ids[0]).source,'s=9');
  assert.equal(pending.document.items.find(r=>r.id===ids[3]).source,saved.items.find(r=>r.id===ids[3]).source);
  assert.doesNotMatch(JSON.stringify(pending),/"(?:segments|geometry|residuals|analysisProjection)"\s*:/);
  await page.locator('[data-file-dirty="false"]').waitFor({state:'attached'});
  await page.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);
  await page.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===2);
  p=await current(page);near(slope(),3,1e-8);
  shape().flat().forEach(([x,y])=>near(y,3*x+1,1e-8));
  const acceptedGeometry=p.geometry;
  const restored=await state(page);
  assert.deepEqual(restored.document,saved);
  assert.equal(restored.history.undoDepth,0);
  const countRequests=()=>page.evaluate(()=>window.__workerTraffic.reduce((n,w)=>n+w.requests.filter(r=>r.type==='evaluate'||r.type==='run').length,0));
  const beforeLate=await countRequests();
  await page.evaluate(async()=>{
    window.__p5Late.splice(0).forEach(deliver=>{deliver();deliver();});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.equal(await countRequests(),beforeLate,'old result cannot enqueue a new accepted frame');
  assert.deepEqual(await state(page),restored,'old result cannot change authored state or history');
  p=await current(page);near(slope(),3,1e-8);
  assert.deepEqual(p.geometry,acceptedGeometry,'old result cannot change accepted geometry');
  await page.locator(`.calculator-item[data-item-id="${ids[4]}"] math-field`).focus();
  await fit.click();
  // Applying Fit starts a new analysis at the viewport revision; the UI can
  // clear its transient status before a browser observer sees "applied".
  try{
    await page.waitForFunction(revision=>window.__plot.store.getSnapshot().versions.viewportRevision===revision,restored.versions.viewportRevision+1);
  }catch(error){
    console.error(await page.evaluate(()=>({
      status:document.querySelector('.plot-curve-fit')?.dataset.status,
      message:document.querySelector('[data-fit-message]')?.textContent,
      versions:window.__plot.store.getSnapshot().versions,
      selection:window.__plot.store.getSnapshot().session,
      fit:window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.type.startsWith('fit-')).slice(-3),
    })).then(v=>JSON.stringify(v)));
    throw error;
  }
  assert.ok(await page.evaluate(()=>window.__workerTraffic.some(w=>w.responses.some(r=>r.type==='fit-result'&&r.result.status==='estimated'))));
  const fitted=await state(page),beforeViewport=restored.document.viewport,afterViewport=fitted.document.viewport;
  const yMin=3*beforeViewport.xMin+1,yMax=3*beforeViewport.xMax+1,padding=(yMax-yMin)/20;
  assert.equal(afterViewport.xMin,beforeViewport.xMin);assert.equal(afterViewport.xMax,beforeViewport.xMax);
  near(afterViewport.yMin,yMin-padding,1e-8);near(afterViewport.yMax,yMax+padding,1e-8);
  assert.deepEqual(fitted.document,{...restored.document,viewport:afterViewport});
  assert.equal(fitted.history.undoDepth,1,'only explicit current Fit adds history');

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

test('P5 analysis of a live root feeds a curve and a single authored Shuffle command',{timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p5-analysis-live-shuffle'),page=await h.open(t);
  await paste(page,'a=1\ny=x^2-a');
  await page.waitForFunction(()=>window.__plot.store.getSnapshot().document.items.length===2);
  const item=id=>page.locator(`.calculator-item[data-item-id="${id}"]`);
  const initial=(await state(page)).document.items;
  await item(initial[1].id).locator('math-field').focus();
  await current(page);
  await page.getByText('Дослідити криву',{exact:true}).click();
  await page.getByRole('button',{name:'Знайти нулі',exact:true}).click();
  await page.getByRole('button',{name:'Зберегти живу точку 2',exact:true}).click();
  const live=(await state(page)).document.items.find(i=>i.featureBinding);
  assert.ok(live);
  await paste(page,`s=sum_(n=1)^4 (distance(${live.featureBinding.symbol},(0,0)))\nL=shuffle([s,s+1])\ny=s*x`);
  await page.waitForFunction(()=>window.__plot.store.getSnapshot().document.items.length===6);
  const items=(await state(page)).document.items;
  const list=items.find(i=>i.source.includes('shuffle'));
  const sum=items.find(i=>i.source.startsWith('s='));
  const curve=items.find(i=>i.id!==initial[1].id&&i.source.startsWith('y='));
  assert.ok(list&&sum&&curve);
  const read=(p,id)=>{
    const r=p.result.value.rows.find(v=>v.id===id).result;
    assert.ok(r.ok,JSON.stringify(r));return r.value;
  };
  const verify=async root=>{
    const p=await current(page),segments=p.geometry.curves.find(v=>v.id===curve.id)?.result.value?.segments;
    const [x,y]=read(p,live.id).coordinates;
    near(x,root,1e-8);near(y,0,1e-8);
    near(read(p,sum.id).value,4*root,1e-8);
    assert.ok(segments?.flat().length);
    segments.flat().forEach(([x,y])=>near(y,4*root*x,1e-7));
    return p;
  };
  await verify(1);
  const exact=page.getByLabel('Точне значення a',{exact:true});
  await exact.fill('4');await exact.press('Enter');await verify(2);
  const before=await state(page);
  await item(list.id).getByRole('button',{name:'Перемішати списки',exact:true}).click();
  await page.waitForFunction(id=>!!window.__plot.store.getSnapshot().document.items.find(i=>i.id===id)?.shuffleOrders,list.id);
  const p=await verify(2),values=read(p,list.id).values;
  assert.equal(values.length,2);
  [...values].sort((a,b)=>a-b).forEach((v,i)=>near(v,8+i,1e-8));
  const after=await state(page),order=after.document.items.find(i=>i.id===list.id).shuffleOrders;
  assert.equal(after.history.undoDepth,before.history.undoDepth+1);
  await undo(page);await verify(2);
  assert.equal((await state(page)).document.items.find(i=>i.id===list.id).shuffleOrders,undefined);
  await redo(page);await verify(2);
  assert.deepEqual((await state(page)).document.items.find(i=>i.id===list.id).shuffleOrders,order);

  await page.getByRole('button',{name:'Додати вираз',exact:true}).click();
  await page.waitForFunction(()=>window.__plot.store.getSnapshot().document.items.length===7);
  let snapshot=await state(page);
  const aggregate=snapshot.document.items.find(i=>i.kind==='math'&&!i.source);
  assert.ok(aggregate);
  await paste(page,'q=sum_(n=1)^4 (shuffle([1,2])[1])',item(aggregate.id).locator('math-field'));
  await current(page);
  assert.match(await row(page,aggregate.id).textContent(),/перестановк/);
  const depth=snapshot.history.undoDepth;
  await item(aggregate.id).getByRole('button',{name:'Перемішати списки',exact:true}).click();
  await page.waitForFunction(id=>!!window.__plot.store.getSnapshot().document.items.find(i=>i.id===id)?.shuffleOrders,aggregate.id);
  assert.ok([4,8].includes(read(await current(page),aggregate.id).value));
  snapshot=await state(page);
  assert.equal(snapshot.history.undoDepth,depth+1);
  await undo(page);await current(page);
  assert.match(await row(page,aggregate.id).textContent(),/перестановк/);
  await redo(page);
  assert.ok([4,8].includes(read(await current(page),aggregate.id).value));
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {createPlotHarness,publication} from './plot-helpers.mjs';
import {chooseTheme,preset,reveal} from './disclosures.mjs';

const state=page=>page.evaluate(()=>window.__plot.store.getSnapshot());
const item=(page,id)=>page.locator(`.calculator-item[data-item-id="${id}"]`);
const output=(page,id)=>page.locator(`[data-result-id="${id}"]`);
const near=(a,b,eps=2e-9)=>assert.ok(Math.abs(a-b)<=eps,`${a} ≠ ${b}`);
const undo=p=>p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();
const redo=p=>p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();
async function paste(page,text){
  await page.locator('math-field').first().evaluate((field,source)=>{
    const data=new DataTransfer();data.setData('text/plain',source);
    field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },text);
}
async function current(page){
  try{
    await page.waitForFunction(()=>{
      const versions=window.__plot.store.getSnapshot().versions;
      const workers=window.__workerTraffic,requests=workers.flatMap(w=>w.requests).filter(q=>q.type==='evaluate'&&q.snapshot.plot);
      const q=requests.at(-1),r=workers.flatMap(w=>w.responses).filter(r=>r.type==='result'&&r.geometry).at(-1);
      return r?.requestId===q?.requestId&&r?.sessionId===q?.sessionId&&r?.result.ok&&Object.keys(versions).every(k=>r[k]===versions[k])
        &&!document.querySelector('.plot-analysis[data-analysis-phase="waiting"]')&&document.querySelector('.plot-panel')?.dataset.phase!=='waiting';
    });
  }catch(error){
    error.message+=`\nP6 ${JSON.stringify(await page.evaluate(()=>{
      const s=window.__plot.store.getSnapshot(),panel=document.querySelector('.plot-panel'),workers=window.__workerTraffic;
      return {phase:panel?.dataset.phase,message:panel?.querySelector('.plot-notice')?.textContent,versions:s.versions,rows:s.document.items.map(i=>i.source),
        traffic:workers.slice(-5).map(w=>({terminated:w.terminated,requests:w.requests.map(q=>[q.type,q.requestId]),
          responses:w.responses.map(r=>[r.type,r.requestId,r.diagnostic,r.result?.ok? r.result.value.rows.filter(v=>!v.result.ok).map(v=>[v.id,v.result.diagnostic]):r.result?.diagnostic])}))};
    }))}`;
    throw error;
  }
  return publication(page);
}
const value=(frame,id)=>{
  const r=frame.result.value.rows.find(row=>row.id===id)?.result;
  assert.ok(r?.ok,`${id}: ${JSON.stringify(r)}`);return r.value;
};
const shape=(frame,id)=>{
  const r=frame.geometry.curves.find(row=>row.id===id)?.result;
  assert.ok(r?.ok,`${id}: ${JSON.stringify(r)}`);return r.value;
};
async function exportFile(page,path){
  const command=page.getByRole('button',{name:'Експортувати демонстрацію',exact:true});
  if(!await command.isVisible())await page.locator('.header-menu > summary[aria-label="Файл демонстрації"]').click();
  const pending=page.waitForEvent('download');
  await command.click();await (await pending).saveAs(path);
  return JSON.parse(await readFile(path,'utf8'));
}
const edit=async(page,n)=>{
  const input=page.getByLabel('Точне значення a',{exact:true});await input.fill(String(n));await input.press('Enter');
};

test('P6 MathLive→statistics/plots→inference and dependent curve→Undo/Redo→sample→clean import→edit', {timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p6-statistics'),p=await h.open(t,h.origin,'analysis');
  const sources=['a=1','L=[a,2,3]','S=stats(L)','histogram(L,1,0,1)','dotplot([1,1,2])','boxplot(L)',
    'T=ztest(L,1,1)','p=T.p','y=T.score*x','D=uniformdist(a,a+1)','R=D.random(8,42)','m=mean(R)','histogram(R,1,0,1)'];
  await paste(p,sources.join('\n'));
  await p.waitForFunction(n=>window.__plot.store.getSnapshot().document.items.length===n,sources.length);
  const ids=(await state(p)).document.items.map(i=>i.id);
  let frame=await current(p);
  assert.deepEqual(value(frame,ids[2]),{kind:'statistics',min:1,q1:1.5,median:2,q3:2.5,max:3,count:3,mean:2,stdev:1,stdevp:Math.sqrt(2/3)});
  const checkData=(frame,a)=>{
    const expected=(a+2+3)/3;
    near(value(frame,ids[2]).mean,expected);near(value(frame,ids[6]).score,(expected-1)*Math.sqrt(3));
    assert.equal(value(frame,ids[7]).value,value(frame,ids[6]).p);
    const line=shape(frame,ids[8]).segments.flat();assert.ok(line.length>4);
    for(const [x,y] of line)near(y,(expected-1)*Math.sqrt(3)*x,2e-8);
    const histogram=shape(frame,ids[3]);assert.equal(histogram.statistic,'histogram');
    const counts=new Map();for(const n of [a,2,3])counts.set(n,(counts.get(n)??0)+1);
    assert.deepEqual(histogram.segments.map(s=>[s[0][0],s[2][1]]),[...counts].sort((a,b)=>a[0]-b[0]));
  };
  checkData(frame,1);
  assert.deepEqual(shape(frame,ids[4]).segments,[[[1,1]],[[1,2]],[[2,1]]]);
  assert.equal(shape(frame,ids[5]).statistic,'boxplot');
  await item(p,ids[6]).getByText('Поля тесту й довірчий інтервал',{exact:true}).click();
  assert.match(await item(p,ids[6]).locator('dl').textContent(),/Нульова гіпотеза1.*Довірчий інтервал/);
  assert.match(await output(p,ids[10]).textContent(),/Створити вибірку/);

  await edit(p,2);frame=await current(p);checkData(frame,2);
  await undo(p);frame=await current(p);checkData(frame,1);
  await redo(p);frame=await current(p);checkData(frame,2);
  await item(p,ids[3]).locator('math-field').focus();
  const style=p.locator('.curve-style-controls');await style.locator('summary').click();
  await style.getByLabel('Колір лінії',{exact:true}).selectOption('custom');
  await style.getByLabel(/^Стиль лінії/).selectOption('dashed');
  await style.getByLabel('Текст підпису кривої',{exact:true}).fill('Частоти L');
  await style.getByLabel('Показувати підпис кривої',{exact:true}).check();
  await p.locator('.plot-curve-label').filter({hasText:'Частоти L'}).waitFor();
  await p.locator(`.plot-board path[data-item-id="${ids[3]}"][stroke-dasharray]`).first().waitFor();

  const draw=()=>item(p,ids[10]).getByRole('button',{name:'Створити вибірку',exact:true}).click();
  const savedSample=async(page)=> (await state(page)).document.items.find(i=>i.id===ids[10]).randomSamples;
  const beforeDraw=(await state(p)).history.undoDepth;
  await draw();
  await p.waitForFunction(id=>!!window.__plot.store.getSnapshot().document.items.find(i=>i.id===id)?.randomSamples,ids[10]);
  frame=await current(p);
  const saved=await savedSample(p),values=saved[0].values;
  assert.equal((await state(p)).history.undoDepth,beforeDraw+1);
  assert.ok(values.length===8&&values.every(n=>n>=2&&n<3));
  assert.deepEqual(value(frame,ids[10]).values,values);
  near(value(frame,ids[11]).value,values.reduce((a,b)=>a+b,0)/8);
  assert.deepEqual(shape(frame,ids[12]).segments.map(s=>[s[0][0],s[2][1]]),[[2,8]]);
  await undo(p);await current(p);assert.equal(await savedSample(p),undefined);
  await redo(p);await current(p);assert.deepEqual(await savedSample(p),saved);

  await chooseTheme(p,'dark');await p.setViewportSize({width:1400,height:820});await current(p);
  await item(p,ids[8]).locator('math-field').focus();assert.deepEqual(await savedSample(p),saved);
  const path=join(h.artifacts,'p6.nnlab.json'),file=await exportFile(p,path);
  assert.equal(file.mathSemanticsVersion,2);
  assert.ok(file.requiredCapabilities.includes('calculator.statistics.v1')&&file.requiredCapabilities.includes('calculator.random-samples.v1'));
  assert.deepEqual(file.document.items.find(i=>i.id===ids[10]).randomSamples,saved);
  assert.doesNotMatch(JSON.stringify(file),/"(?:geometry|segments|analysisProjection|conf)"\s*:/);
  await p.locator('.plot-panel[data-geometry="accepted"] .plot-curve-label').filter({hasText:'Частоти L'}).waitFor();
  await item(p,ids[6]).locator('math-field').scrollIntoViewIfNeeded();
  await p.locator('.plot-panel[data-geometry="accepted"] .plot-curve-label').filter({hasText:'Частоти L'}).waitFor();
  await p.screenshot({path:join(h.artifacts,'p6-statistics-dark.png')});

  const clean=await h.open(t,h.origin);
  await clean.locator('.header-menu > summary[aria-label="Файл демонстрації"]').click();
  await clean.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);
  await clean.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);
  frame=await current(clean);checkData(frame,2);
  assert.deepEqual(value(frame,ids[10]).values,values);assert.deepEqual(await savedSample(clean),saved);
  assert.equal((await state(clean)).history.undoDepth,0);
  await edit(clean,4);frame=await current(clean);checkData(frame,4);
  assert.deepEqual(value(frame,ids[10]).values,values,'editing the distribution does not implicitly draw');
  await item(clean,ids[10]).getByRole('button',{name:'Створити вибірку',exact:true}).click();
  await clean.waitForFunction(id=>window.__plot.store.getSnapshot().document.items.find(i=>i.id===id)?.randomSamples?.[0]?.values[0]>=4,ids[10]);
  frame=await current(clean);const newValues=value(frame,ids[10]).values;newValues.forEach((n,i)=>near(n,values[i]+2));
  await clean.getByLabel('Налаштування площини',{exact:true}).click();
  await clean.getByLabel('y мінімум',{exact:true}).fill('.1');
  await clean.getByLabel('y шкала',{exact:true}).selectOption('log');
  await clean.getByRole('button',{name:'Застосувати',exact:true}).click();
  frame=await current(clean);
  assert.equal(frame.geometry.viewport.coordinates.y.scale,'log');
  const histogram=frame.geometry.curves.find(row=>row.id===ids[3]).result;
  assert.equal(histogram.ok,false);assert.equal(histogram.diagnostic.reason,'statistics-log-axis');
  assert.deepEqual(value(frame,ids[10]).values,newValues);

  // Hold a genuinely produced analysis result, replace by the saved work, and
  // deliver its old callback twice. No old accepted values/Fit/history/export.
  await p.evaluate(()=>{window.__hold=true;});
  await edit(p,6);
  await item(p,ids[8]).locator('math-field').focus();
  await p.waitForFunction(()=>window.__delayed.length>0&&document.querySelector('.plot-analysis[data-analysis-phase="waiting"]'));
  const fit=p.getByRole('button',{name:'Підлаштувати Y до кривої на поточному X'});
  assert.equal(await fit.getAttribute('aria-disabled'),'true');
  await p.evaluate(()=>{window.__hold=false;window.__p6Late=window.__delayed.splice(0);});
  const pending=await exportFile(p,join(h.artifacts,'pending.nnlab.json'));
  assert.equal(pending.document.items[0].source,'a=6');assert.deepEqual(pending.document.items.find(i=>i.id===ids[10]).randomSamples,saved);
  await p.locator('[data-file-dirty="false"]').waitFor({state:'attached'});
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);
  await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);
  frame=await current(p);checkData(frame,2);const before=await state(p);
  await p.evaluate(async()=>{window.__p6Late.splice(0).forEach(deliver=>{deliver();deliver();});await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  assert.deepEqual(await state(p),before);
  const afterFrame=await current(p);assert.equal(afterFrame.requestId,frame.requestId);assert.deepEqual(afterFrame.geometry,frame.geometry);
  assert.deepEqual(await savedSample(p),saved);assert.equal(before.history.undoDepth,0);
  await item(p,ids[8]).locator('math-field').focus();
  await p.waitForFunction(()=>document.querySelector('.plot-curve-fit button')?.getAttribute('aria-disabled')==='false');
  h.evidence.scenarios.push({family:'p6-roundtrip',sample:values,regenerated:newValues,finalFrame:frame.requestId});
});

test('P6 late random Worker proposal is fenced from accepted line/Fit/history/export; unseeded replay is exact',{timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p6-random-fence'),p=await h.open(t,h.origin,'random');
  await paste(p,'R=random()\ny=R*x');
  await p.waitForFunction(()=>window.__plot.store.getSnapshot().document.items.length===2);
  const ids=(await state(p)).document.items.map(i=>i.id),draw=item(p,ids[0]).getByRole('button',{name:'Створити вибірку',exact:true});
  const calls=page=>page.evaluate(()=>window.__workerTraffic.flatMap(w=>w.requests).filter(q=>q.snapshot?.realizeRandom).length);
  const saved=page=>state(page).then(s=>s.document.items[0].randomSamples);
  await current(p);await draw.click();
  await p.waitForFunction(()=>!!window.__plot.store.getSnapshot().document.items[0].randomSamples);
  const actual=await saved(p),y=actual[0].values[0];
  assert.ok(y>=0&&y<1);
  const check=async page=>{
    const frame=await current(page);assert.equal(value(frame,ids[0]).value,y);
    const points=shape(frame,ids[1]).segments.flat();assert.ok(points.length>3);for(const [x,v] of points)near(v,y*x);
    assert.deepEqual(await saved(page),actual);
    return frame;
  };
  const fit=p.getByRole('button',{name:'Підлаштувати Y до кривої на поточному X'});
  await item(p,ids[1]).locator('math-field').focus();await check(p);
  await fit.click();
  await p.waitForFunction(()=>window.__workerTraffic.some(w=>w.responses.some(r=>r.type==='fit-result'&&r.result.status==='estimated')));
  await chooseTheme(p,'dark');await p.setViewportSize({width:1410,height:830});
  await p.waitForFunction(()=>window.__plot.layoutCurrent());await check(p);
  assert.equal(await calls(p),1,'theme/resize cannot request a draw');
  const path=join(h.artifacts,'p6-unseeded.nnlab.json');
  const file=await exportFile(p,path);
  assert.deepEqual(file.document.items[0].randomSamples,actual);assert.equal(await calls(p),1);

  await p.evaluate(()=>{window.__hold=true;});await draw.click();
  await p.waitForFunction(()=>window.__delayed.length>0);
  const pending=await check(p);
  const before=await state(p);
  const interim=await exportFile(p,join(h.artifacts,'p6-unseeded-pending.nnlab.json'));
  assert.deepEqual(interim.document.items[0].randomSamples,actual);
  assert.equal((await state(p)).history.undoDepth,before.history.undoDepth);
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);
  await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);
  const accepted=await check(p),restored=await state(p);
  assert.notEqual(accepted.requestId,pending.requestId);
  assert.equal(restored.history.undoDepth,0);
  await p.evaluate(async()=>{
    window.__hold=false;window.__delayed.splice(0).forEach(deliver=>{deliver();deliver();});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  assert.deepEqual(await state(p),restored);assert.equal((await check(p)).requestId,accepted.requestId);
  const after=await exportFile(p,join(h.artifacts,'p6-unseeded-after.nnlab.json'));
  assert.deepEqual(after.document,file.document);assert.equal(await calls(p),2);
  const restarted=await h.open(t);
  await restarted.locator('.header-menu > summary[aria-label="Файл демонстрації"]').click();
  await restarted.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(path);
  await restarted.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);
  await check(restarted);assert.equal(await calls(restarted),0);
  h.evidence.scenarios.push({family:'p6-random-fence',unseeded:y,explicitRequests:2,requestsAfterRestart:0});
});

test('P6 real analysis Worker remains active while a newer interactive NN frame is rendered',{timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p6-analysis-concurrent'),p=await h.open(t);
  await preset(p,'Контрольний приклад');
  await p.waitForFunction(()=>document.querySelector('[data-network-outputs]')?.textContent.includes('0.006692545'));
  const editor=p.locator('.calculator-item:not(:has([data-linked-formula])) math-field').first();
  const set=s=>editor.evaluate((f,source)=>{f.setValue(source);f.dispatchEvent(new InputEvent('input',{bubbles:true}));},s);
  await set('T=\\operatorname{ztest}([1,2,3],1)');
  await p.waitForFunction(()=>[...document.querySelectorAll('.row-result')].some(r=>r.textContent.includes('Тест z')));
  const x=p.getByLabel('Точне значення x1',{exact:true}).first();await reveal(x);
  await p.evaluate(()=>{
    window.__p6Evidence=[];
    window.__p6Record=()=>{
      const s=window.__plot.store.getSnapshot(),current=m=>m&&Object.entries(s.versions).every(([k,v])=>m[k]===v);
      const active=window.__workerTraffic.find(w=>!w.terminated&&w.requests.some(q=>q.purpose==='analysis'&&q.type==='run'&&current(q)
        &&w.responses.some(r=>r.type==='started'&&r.requestId===q.requestId)&&!w.responses.some(r=>r.type==='result'&&r.requestId===q.requestId)));
      const result=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.geometry).at(-1),
        text=document.querySelector('[data-network-outputs]')?.textContent;
      if(active&&current(result)&&text?.includes('0.986614298'))window.__p6Evidence.push({
        inputRevision:result.inputRevision,forward:Object.values(result.network.forward.inputs)[0],worker:active.responses.find(r=>r.type==='started').sessionId,
        stale:[...document.querySelectorAll('.row-result')].some(r=>r.textContent.includes('Тест z')&&getComputedStyle(r).visibility!=='hidden'),
      });
    };
    const watch=new MutationObserver(window.__p6Record);watch.observe(document.body,{attributes:true,subtree:true,childList:true,characterData:true});
  });
  await set('T=\\operatorname{ztest}([(\\sum_{n=1}^{240000}((n+1)^2+1/(n+1)+1/(n+1)+1/(n+1)))/10^{16},1,2],1)');
  await p.waitForFunction(()=>window.__workerTraffic.some(w=>!w.terminated&&w.responses.some(r=>r.purpose==='analysis'&&r.type==='started')&&!w.responses.some(r=>r.type==='result')));
  await x.fill('2');await x.press('Enter');
  await p.waitForFunction(()=>{window.__p6Record();return window.__p6Evidence.length>0;});
  const observed=await p.evaluate(()=>window.__p6Evidence[0]);
  assert.equal(observed.forward,2);assert.equal(observed.stale,false);
  assert.ok(observed.inputRevision>0&&observed.worker);
  await current(p);
  h.evidence.scenarios.push({family:'p6-concurrent',...observed});
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createPlotHarness} from './plot-helpers.mjs';
import {preset,reveal} from './disclosures.mjs';

test('E7.5 real long-sum Worker overlaps newer accepted NN frame, and stale values never reappear',{timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p5-analysis-concurrent'),p=await h.open(t);
  await preset(p,'Контрольний приклад');
  await p.waitForFunction(()=>document.querySelector('[data-network-outputs]')?.textContent.includes('0.006692545'));
  const short='s=\\sum_{n=1}^{4}n',big='s=\\sum_{n=1}^{240000}(n+1)^2';
  const editor=p.locator('.calculator-item:not(:has([data-linked-formula])) math-field').first();
  // Keep one authored row ID while changing revisions.
  const set=source=>editor.evaluate((field,source)=>{field.setValue(source);field.dispatchEvent(new InputEvent('input',{bubbles:true}));},source);
  await set(short);
  const result=editor.locator('xpath=ancestor::*[@data-item-kind="math"][1]').locator('.row-result');
  await p.waitForFunction(()=>[...document.querySelectorAll('.row-result')].some(r=>r.textContent==='= 10'&&getComputedStyle(r).visibility!=='hidden'));
  const x=p.getByLabel('Точне значення x1',{exact:true}).first();await reveal(x);

  // Increase work with multiple independent mathematical terms, not sleeps,
  // delayed delivery or a custom Worker. The DOM observer records the actual
  // updated NN projection with the real analysis lane still outstanding.
  await p.evaluate(()=>{
    window.__p5Evidence=[];
    const record=()=>{
      const text=document.querySelector('[data-network-outputs]')?.textContent;
      const store=window.__plot.store.getSnapshot();
      const currentVersions=wire=>!!wire&&Object.entries(store.versions).every(([k,v])=>wire[k]===v);
      const matching=window.__workerTraffic.find(w=>!w.terminated&&w.requests.some(q=>q.purpose==='analysis'&&q.type==='run'&&currentVersions(q)
        &&w.responses.some(r=>r.type==='started'&&r.requestId===q.requestId&&r.sessionId===q.sessionId&&currentVersions(r))
        &&!w.responses.some(r=>r.type==='result'&&r.requestId===q.requestId)));
      const current=window.__workerTraffic.flatMap(w=>w.responses).filter(r=>r.geometry).at(-1);
      if(matching&&currentVersions(current)&&text?.includes('0.986614298')){
        window.__p5Evidence.push({
          inputRevision:current.inputRevision,
          forward:Object.values(current.network.forward.inputs)[0],
          output:text,
          activeAnalysis:matching.responses.find(r=>r.type==='started').requestId,
          sessionId:matching.requests[0].sessionId,
          visibleOld:[...document.querySelectorAll('.row-result')].some(r=>r.textContent==='= 10'&&getComputedStyle(r).visibility!=='hidden'),
        });
      }
    };
    window.__p5Record=record;
    const observe=new MutationObserver(record);
    observe.observe(document.body,{attributes:true,subtree:true,childList:true,characterData:true});
  });
  await set(big.replace('(n+1)^2','((n+1)^2+1/(n+1)+1/(n+1)+1/(n+1))'));
  await p.waitForFunction(()=>window.__workerTraffic.some(w=>!w.terminated&&w.responses.some(r=>r.purpose==='analysis'&&r.type==='started')));
  await x.fill('2');await x.press('Enter');
  try{await p.waitForFunction(()=>{window.__p5Record();return window.__p5Evidence.length>0;});}catch(error){
    console.error(await p.evaluate(()=>{
      const s=window.__plot.store.getSnapshot();
      return JSON.stringify({versions:s.versions,rows:s.document.items.map(r=>r.source),output:document.querySelector('[data-network-outputs]')?.textContent,
        evidence:window.__p5Evidence,traffic:window.__workerTraffic.slice(-7).map(w=>({terminated:w.terminated,
          requests:w.requests.slice(-3).map(({snapshot,...r})=>r),
          replies:w.responses.slice(-3).map(({result,geometry,network,entries,...r})=>({...r,
            forward:network&&Object.values(network.forward.inputs),entries:entries?.map(e=>e.outcome),
          })),
        }))});
    }));
    throw error;
  }
  const evidence=await p.evaluate(()=>window.__p5Evidence);
  assert.ok(evidence.every(r=>r.forward===2&&!r.visibleOld&&r.activeAnalysis));
  await set(big);
  const n=240000n,expected=String((n+1n)*(n+2n)*(2n*n+3n)/6n-1n);
  await p.waitForFunction(value=>[...document.querySelectorAll('.row-result')].some(r=>r.textContent===`= ${value}`&&getComputedStyle(r).visibility!=='hidden'),expected);
  assert.equal(await result.textContent(),`= ${expected}`);
  assert.ok(await p.evaluate(()=>window.__workerTraffic.some(w=>w.terminated&&w.responses.some(r=>r.purpose==='analysis'&&r.type==='started')&&!w.responses.some(r=>r.type==='result'))));
  console.log('E7.5 simultaneous NN output and active analysis:',evidence[0]);

  // Real nested quadrature work, hard-cancelled after Worker task start.
  await set('s=\\int_{0}^{1}\\frac{\\sum_{n=1}^{240000}(n+1)^2}{1+x}dx');
  const cancelled=await p.waitForFunction(()=>{
    const w=window.__workerTraffic.find(w=>!w.terminated&&w.responses.some(r=>r.purpose==='analysis'&&r.type==='started')&&!w.responses.some(r=>r.type==='result'));
    const button=document.querySelector('.plot-analysis[data-analysis-phase="waiting"] button');
    if(!w||!button)return false;
    const before=window.__plot.store.getSnapshot().history.undoDepth;
    button.click();
    return {requestId:w.responses.find(r=>r.type==='started').requestId,before};
  }).then(h=>h.jsonValue());
  await p.waitForFunction(()=>document.querySelector('.plot-analysis[data-analysis-phase="cancelled"]'));
  await p.waitForFunction(()=>[...document.querySelectorAll('.row-result')].some(r=>r.textContent.includes('Фоновий аналіз скасовано.')));
  const cancellation=await p.evaluate(id=>{
    const w=window.__workerTraffic.find(w=>w.requests.some(r=>r.requestId===id));
    return {terminated:w?.terminated,partial:w?.responses.some(r=>r.type==='result'),undoDepth:window.__plot.store.getSnapshot().history.undoDepth};
  },cancelled.requestId);
  assert.deepEqual(cancellation,{terminated:true,partial:false,undoDepth:cancelled.before});
});

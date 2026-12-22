import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createPlotHarness,publication} from './plot-helpers.mjs';
import {chooseTheme,openInteraction,reveal} from './disclosures.mjs';

const snap=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
const byButton=(p,name)=>p.getByRole('button',{name,exact:true});
const pause=p=>byButton(p,'Призупинити все');
const source=async(p,id)=>(await snap(p)).document.items.find(item=>item.id===id).source;
const sample=(document,id)=>document.items.find(item=>item.id===id).randomSamples[0].values;
const ready=p=>p.waitForFunction(()=>{
  const versions=window.__plot.store.getSnapshot().versions;
  const all=window.__workerTraffic,results=all.flatMap(w=>w.responses).filter(r=>r.type==='result'&&r.geometry);
  const queries=all.flatMap(w=>w.requests).filter(r=>r.type==='evaluate'&&r.snapshot.plot);
  const result=results.at(-1),query=queries.at(-1);
  return result?.requestId===query?.requestId&&result?.sessionId===query?.sessionId&&result?.result.ok&&
    Object.entries(versions).every(([k,v])=>v===result[k])&&document.querySelector('.plot-panel')?.dataset.phase!=='waiting'&&
    !document.querySelector('.plot-analysis[data-analysis-phase="waiting"]');
}).catch(async error=>{
  error.message+=`\nP7 ${JSON.stringify(await p.evaluate(()=>{
    const s=window.__plot.store.getSnapshot(),panel=document.querySelector('.plot-panel');
    return {versions:s.versions,phase:panel.dataset.phase,fileStatus:document.querySelector('.file-status-row')?.textContent,
      plotStatus:panel.querySelector('.plot-notice')?.textContent,rows:s.document.items.map(i=>i.source),last:window.__workerTraffic.slice(-3).map(w=>({
        requests:w.requests.slice(-4).map(r=>[r.type,r.requestId]),responses:w.responses.slice(-4).map(r=>[r.type,r.requestId,r.error])}))};
  }))}`;
  throw error;
});
async function paste(p,text){
  await p.locator('math-field').first().evaluate((field,source)=>{
    const data=new DataTransfer();data.setData('text/plain',source);
    field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },text);
}
async function download(p,path){
  const command=p.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true});
  await reveal(command);
  const event=p.waitForEvent('download');await command.click();
  const file=await event;await file.saveAs(path);const bytes=await readFile(path);
  return {bytes,parsed:JSON.parse(bytes)};
}
async function importWork(p,bytes){
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles({name:'p7.nnlab.json',mimeType:'application/json',buffer:bytes});
}
async function installDelayedAudio(p){
  await p.evaluate(()=>{
    window.__p7Audio={resume:[],oscillators:0,closed:0};
    const proto=AudioContext.prototype,original=proto.createOscillator,close=proto.close;
    proto.resume=function(){return new Promise(resolve=>window.__p7Audio.resume.push(resolve));};
    proto.createOscillator=function(){window.__p7Audio.oscillators++;return original.call(this);};
    proto.close=function(){window.__p7Audio.closed++;return close.call(this);};
  });
}
const png=await readFile(new URL('../fixtures/persistence/owned-pixels.png',import.meta.url));

test('P7 authored demo, action history, bounded playback and audio/import callbacks, clean file round trip', {timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p7-interaction',[],'p7-interaction-fixture');
  const p=await h.open(t,h.origin,true);
  const lines=['a=1','b=0','m=4','R=random(4,42)','q=mean(R)','y=a*x+q','(a,a^2)'];
  await paste(p,lines.join('\n'));await ready(p);
  const [a,b,m,r,q,curve,point]=(await snap(p)).document.items.map(item=>item.id);
  const expectedName='P7 — Перетворення кривої / C2';
  const title=p.getByLabel('Назва роботи',{exact:true});await reveal(title);await title.fill(expectedName);await title.press('Enter');
  await openInteraction(p,'animations');
  await p.getByLabel('Слайдер для анімації').selectOption(a);await byButton(p,'Додати анімацію').click();
  await p.getByLabel('Режим анімації').selectOption('bounce');await p.getByLabel('Кроків за секунду').fill('5');
  await byButton(p,'Застосувати анімацію').click();
  const slider=p.locator(`[data-slider-item="${a}"]`);
  await slider.locator('summary').click();
  await slider.getByLabel('min',{exact:true}).fill('0');
  await slider.getByLabel('max',{exact:true}).fill('m');
  await slider.getByLabel('step',{exact:true}).fill('1');
  await slider.getByRole('button',{name:'Застосувати межі'}).click();await ready(p);
  await openInteraction(p,'actions');
  await byButton(p,'Додати дію').click();
  await p.getByText('Редагувати: Нова дія',{exact:true}).click();
  await p.getByLabel('Назва дії').fill('Крок a');await byButton(p,'Застосувати дію').click();
  const increment=(await snap(p)).document.interaction.actions[0].id;
  await byButton(p,'Виконати: Крок a').click();await ready(p);
  assert.equal(await source(p,a),'a=2');
  const graph=(await publication(p)).geometry.curves.find(c=>c.id===point)?.result.value;
  assert.deepEqual(graph?.coordinates,[2,4]);
  await byButton(p,'Скасувати зміну списку').click();await ready(p);assert.equal(await source(p,a),'a=1');
  await byButton(p,'Повторити зміну списку').click();await ready(p);assert.equal(await source(p,a),'a=2');

  await byButton(p,'Додати дію').click();await p.getByText('Редагувати: Нова дія',{exact:true}).click();
  const editor=p.locator('.interaction-action').filter({hasText:'Нова дія'});
  await editor.getByLabel('Назва дії').fill('Крок b');await editor.getByLabel('Ціль',{exact:true}).selectOption(b);
  await editor.getByLabel('Числовий операнд').fill('0.25');await editor.getByRole('button',{name:'Застосувати дію'}).click();
  const tick=(await snap(p)).document.interaction.actions.find(action=>action.id!==increment).id;
  await openInteraction(p,'ticker');
  await p.getByLabel('Дія ticker').selectOption(tick);await p.getByLabel('Інтервал ticker (мс)').fill('100');
  await byButton(p,'Застосувати ticker').click();
  await openInteraction(p,'tone');
  await p.getByLabel('Форма хвилі').selectOption('triangle');await p.getByLabel('Частота (Гц)').fill('523');
  await p.getByLabel('Тривалість (с)').fill('1.75');await p.getByLabel('Гучність (0–1)').fill('0.12');
  await byButton(p,'Застосувати тон').click();

  const draw=p.locator(`[data-item-id="${r}"]`).getByRole('button',{name:'Створити вибірку',exact:true});
  await draw.click();
  await p.waitForFunction(id=>!!window.__plot.store.getSnapshot().document.items.find(i=>i.id===id)?.randomSamples?.length,r);
  await ready(p);
  const authored=await snap(p),expectedSample=sample(authored.document,r);
  assert.equal(expectedSample.length,4);
  const mean=expectedSample.reduce((sum,value)=>sum+value,0)/4;
  const pub=await publication(p);
  assert.ok(Math.abs(pub.result.value.rows.find(row=>row.id===q).result.value.value-mean)<1e-12);
  assert.ok(pub.geometry.curves.find(row=>row.id===curve).result.value.segments.flat().every(([x,y])=>Math.abs(y-(2*x+mean))<1e-8));
  assert.equal(await source(p,m),'m=4');

  // A real paste path and portable resource bytes, not a store-seeded image.
  await p.locator('.plot-board').focus();
  await p.locator('.plot-board').evaluate((board,data)=>{
    const clipboardData=new DataTransfer();clipboardData.items.add(new File([new Uint8Array(data)],'demo.png',{type:'image/png'}));
    board.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
  },[...png]);
  await p.waitForFunction(()=>window.__plot.store.getSnapshot().document.images?.length===1);
  await p.locator(`[data-item-id="${curve}"] math-field`).focus();
  const style=p.locator('.curve-style-controls');
  if(!await style.evaluate(e=>e.open))await style.locator('summary').click();
  await style.getByLabel('Текст підпису кривої',{exact:true}).fill('Залежна крива');
  await style.getByLabel('Показувати підпис кривої',{exact:true}).check();

  // The real Worker responds, but its delivery is kept pending under playback.
  // Stall only at the observer boundary; test stop while a newer request is pending.
  await ready(p);
  await p.getByRole('button',{name:/^Пуск анімації:/}).click();
  await p.getByRole('button',{name:/^Пауза анімації:/}).waitFor();
  await byButton(p,'Запустити ticker').click();await byButton(p,'Зупинити ticker').waitFor();
  await p.evaluate(()=>{window.__hold=true;});
  await p.waitForFunction(()=>window.__delayed.length>0);
  const blocked=await snap(p),held=await p.evaluate(()=>window.__delayed.length);
  await p.waitForTimeout(270); // > 2 configured ticks; no queued catch-up
  assert.deepEqual((await snap(p)).versions,blocked.versions);
  assert.equal(await p.evaluate(()=>window.__delayed.length),held);
  await installDelayedAudio(p);
  await byButton(p,'Відтворити тон').click();
  await p.waitForFunction(()=>window.__p7Audio.resume.length===1);
  await pause(p).click();
  await p.evaluate(()=>{window.__p7Audio.resume.shift()();window.__hold=false;for(const f of window.__delayed.splice(0))f();});
  await ready(p);
  await p.waitForTimeout(270);
  assert.deepEqual((await snap(p)).versions,blocked.versions);
  assert.deepEqual(await p.evaluate(()=>[window.__p7Audio.oscillators,window.__p7Audio.closed]),[0,1]);

  const path=join(h.artifacts,'P7-C2.nnlab.json'),first=await download(p,path);
  assert.equal(first.parsed.metadata.title,expectedName);
  assert.equal(first.parsed.resources[0].data,png.toString('base64'));
  assert.deepEqual(first.parsed.document.interaction.tone,{waveform:'triangle',frequency:523,volume:.12,duration:1.75});
  assert.deepEqual(sample(first.parsed.document,r),expectedSample);
  await byButton(p,'Відтворити тон').click();await byButton(p,'Запустити ticker').click();
  await importWork(p,first.bytes);
  await p.waitForFunction(()=>window.__p7Audio.closed===2);
  await p.evaluate(()=>window.__p7Audio.resume.shift()());
  const dialog=p.getByRole('dialog',{name:'Замінити незбережену роботу?'});
  await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1||!!document.querySelector('dialog[open]'));
  if(await dialog.isVisible())await dialog.getByRole('button',{name:'Замінити',exact:true}).click();
  await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);
  await ready(p);
  assert.equal(await p.evaluate(()=>window.__p7Audio.oscillators),0);
  assert.deepEqual((await snap(p)).document,first.parsed.document);

  const clean=await h.open(t,h.origin);
  await installDelayedAudio(clean);
  await importWork(clean,first.bytes);await ready(clean);
  await openInteraction(clean,'tone');
  await byButton(clean,'Відтворити тон').waitFor();await byButton(clean,'Запустити ticker').waitFor();
  await clean.getByRole('button',{name:/^Пуск анімації:/}).waitFor();
  await clean.screenshot({path:join(h.artifacts,'p7-light.png')});
  await chooseTheme(clean,'dark');await ready(clean);
  await clean.getByRole('button',{name:/^Пуск анімації:/}).focus();
  const contrast=await clean.getByLabel('Форма хвилі').evaluate(select=>({fg:getComputedStyle(select).color,bg:getComputedStyle(select).backgroundColor}));
  assert.notEqual(contrast.fg,contrast.bg);
  await clean.screenshot({path:join(h.artifacts,'p7-dark.png')});
  const again=await download(clean,join(h.artifacts,'P7-C2-roundtrip.nnlab.json'));
  assert.deepEqual(again.parsed,first.parsed);
  assert.deepEqual(await clean.evaluate(()=>[window.__p7Audio.oscillators,window.__p7Audio.resume.length,
    window.__workerTraffic.flatMap(w=>w.requests).filter(r=>r.snapshot?.realizeRandom).length]),[0,0,0]);
});

test('P7 production oscillator and envelope: offline waveform, frequency, volume and duration', {timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p7-audio',[],'p7-interaction-fixture'),p=await h.open(t);
  const render=(waveform,volume=.2)=>p.evaluate(({waveform,volume})=>window.__p7Tone({waveform,frequency:400,volume,duration:.25}),{waveform,volume});
  const [sine,square,triangle,saw]=await Promise.all(['sine','square','triangle','sawtooth'].map(waveform=>render(waveform)));
  const range=(samples,from,to)=>samples.slice(Math.round(from*48000),Math.round(to*48000));
  const peak=values=>values.reduce((max,value)=>Math.max(max,Math.abs(value)),0);
  for(const data of [sine,square,triangle,saw]){
    assert.equal(peak(range(data,0,.049)),0);
    assert.equal(peak(range(data,.301,.5)),0);
    assert.ok(peak(range(data,.28,.29))>.12);
  }
  const middle=sine.slice(4800,9600);
  const crossings=middle.slice(1).filter((v,i)=>middle[i]<0&&v>=0).length;
  assert.ok(Math.abs(crossings-40)<=1);
  assert.ok(Math.abs(peak(middle)-.2)<.0002);
  // Check low-order Fourier ratios independently of the browser's oscillator
  // normalization (band-limited square/saw don't have ideal time-domain peaks).
  const rms=values=>Math.sqrt(values.reduce((sum,value)=>sum+value*value,0)/values.length);
  assert.ok(Math.abs(rms(middle)-.2/Math.sqrt(2))<.001);
  const harmonic=(data,k)=>{
    let re=0,im=0;for(const [i,value] of range(data,.1,.2).entries()){
      const phase=2*Math.PI*k*i/120;re+=value*Math.cos(phase);im+=value*Math.sin(phase);
    }
    return Math.hypot(re,im);
  };
  for(const [waveform,samples,second,third] of [
    ['sine',sine,0,0],['square',square,0,1/3],['triangle',triangle,0,1/9],['sawtooth',saw,1/2,1/3],
  ]){
    const fundamental=harmonic(samples,1);
    assert.ok(fundamental>100);
    assert.ok(Math.abs(harmonic(samples,2)/fundamental-second)<.002,waveform);
    assert.ok(Math.abs(harmonic(samples,3)/fundamental-third)<.002,waveform);
    assert.ok(Math.abs(harmonic(await render(waveform,.1),1)/fundamental-.5)<.0002,waveform);
  }
  assert.ok(peak(range(sine,.05,.051))<.05&&peak(range(sine,.299,.3))<.05);

  await importWork(p,await readFile(new URL('../fixtures/persistence/c2-interactive.nnlab.json',import.meta.url)));await ready(p);
  await p.evaluate(()=>{
    const prototype=AudioContext.prototype,oscillator=prototype.createOscillator,close=prototype.close;
    window.__p7Live={nodes:0,closed:0};
    prototype.createOscillator=function(){window.__p7Live.nodes++;return oscillator.call(this);};
    prototype.close=function(){window.__p7Live.closed++;return close.call(this);};
  });
  await p.locator('.interaction-panel > details > summary').click();
  await byButton(p,'Відтворити тон').press('Enter');
  await p.waitForFunction(()=>window.__p7Live.nodes===1);
  await byButton(p,'Вимкнути звук').press('Enter');
  await byButton(p,'Відтворити тон').waitFor();
  await p.waitForFunction(()=>window.__p7Live.closed===1);
});

test('P7 real App library bridge: save, restore, dirty cancel, independent copy, native refusal and file fallback', {timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p7-library-app'),p=await h.open(t);
  const bytes=await readFile(new URL('../fixtures/persistence/c2-interactive.nnlab.json',import.meta.url));
  const demo=JSON.parse(bytes),originalId=demo.metadata.documentId;
  await importWork(p,bytes);await ready(p);
  const lib=p.locator('.local-library');
  const openLibrary=async()=>{if(!await lib.evaluate(e=>e.open))await lib.locator('summary').click();};
  const action=(name)=>lib.getByRole('button',{name,exact:true});
  const showWork=async name=>{
    await openLibrary();
    const button=lib.getByRole('button',{name});
    if(await button.getAttribute('aria-expanded')!=='true')await button.click();
  };
  const waitMessage=async text=>{await lib.getByText(text,{exact:false}).waitFor();};
  await openLibrary();
  await action('Зберегти поточну роботу').click();
  await waitMessage('Збережено нову ревізію.');
  const a=p.getByLabel('Точне значення a',{exact:true});await a.fill('2');await a.press('Enter');await ready(p);
  await openLibrary();await action('Зберегти поточну роботу').click();await action('Додати ревізію').click();
  await lib.getByRole('button',{name:/C2 — рух, вибірка й тон · №2/}).waitFor();
  await showWork(/C2 — рух, вибірка й тон · №2/);
  await action('Назва й колекція').click();
  await lib.getByLabel('Назва в бібліотеці').fill('Ревізії уроку');await lib.getByLabel('Колекція',{exact:true}).fill('P7');
  await action('Зберегти назву й колекцію').click();
  await lib.getByRole('heading',{name:'P7',exact:true}).waitFor();
  await showWork(/Ревізії уроку · №2/);await action('Історія').click();
  await action('Відновити №1').click();await action('Підтвердити відновлення').click();
  await lib.getByRole('button',{name:/Ревізії уроку · №3/}).waitFor();
  assert.equal(await source(p,'c2-a'),'a=2','restore must not silently replace current');
  await a.fill('3');await a.press('Enter');await ready(p);
  const dirty=await snap(p);await showWork(/Ревізії уроку · №3/);await action('Відкрити').click();
  const dialog=p.getByRole('dialog',{name:'Замінити незбережену роботу?'});
  await dialog.getByRole('button',{name:'Скасувати',exact:true}).click();
  assert.deepEqual(await snap(p),dirty);
  await showWork(/Ревізії уроку · №3/);await action('Відкрити').click();
  await dialog.getByRole('button',{name:'Замінити',exact:true}).click();await ready(p);
  assert.equal(await source(p,'c2-a'),'a=1');assert.equal((await snap(p)).work.title,'Ревізії уроку');

  await showWork(/Ревізії уроку · №3/);await action('Копіювати').click();
  await lib.getByLabel('Назва в бібліотеці').fill('Незалежна копія');await action('Зберегти копію').click();
  await lib.getByRole('button',{name:/Незалежна копія · №1/}).waitFor();
  await p.reload();await showWork(/Незалежна копія · №1/);await action('Відкрити').click();await ready(p);
  const copied=await snap(p),newA=copied.document.items.find(row=>row.kind==='math'&&row.source==='a=1').id;
  assert.notEqual(copied.work.documentId,originalId);
  assert.notEqual(newA,'c2-a');assert.notEqual(copied.document.images[0].id,'c2-marker');
  assert.equal(copied.document.images[0].resourceId,copied.resources[0].id);
  assert.notEqual(copied.resources[0].id,'c2-png');
  assert.equal(copied.resources[0].sha256,demo.resources[0].sha256);
  assert.deepEqual(sample(copied.document,copied.document.items.find(i=>i.source.startsWith('R=')).id),sample(demo.document,'c2-random'));
  assert.equal(copied.document.interaction.animations[0].itemId,newA);
  await openInteraction(p,'actions');
  await byButton(p,'Виконати: Крок a').click();
  await ready(p);assert.equal(await source(p,newA),'a=2');

  // A structurally valid but wrong work under a revision key is a refusal,
  // not a way to bypass the production open/copy/restore bridge.
  const backup=await p.evaluate(async ({originalId,copyId})=>{
    const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('nnlab-local-library',1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
    const tx=db.transaction(['works','revisions','files'],'readwrite'),works=tx.objectStore('works'),files=tx.objectStore('files');
    let result;
    const complete=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    const left=works.get(originalId);
    left.onsuccess=()=>{
      const old=left.result,right=works.get(copyId),revisions=tx.objectStore('revisions').index('byWork');
      right.onsuccess=()=>{
        const first=revisions.get([originalId,1]);
        first.onsuccess=()=>{
          const keys=[[originalId,old.head],[originalId,first.result.revisionId]],copied=files.get([copyId,right.result.head]);
          copied.onsuccess=()=>{
            const keep=keys.map(key=>files.get(key));
            result={keys,head:old.head,revisions:old.revisionCount,content:[]};
            for(const [i,request] of keep.entries())request.onsuccess=()=>{result.content[i]=request.result;files.put(copied.result,keys[i]);};
          };
        };
      };
    };
    await complete;db.close();
    return {...result,content:await Promise.all(result.content.map(blob=>blob.text()))};
  },{originalId,copyId:copied.work.documentId});
  const priorFailure=await snap(p);
  await showWork(/Ревізії уроку · №3/);await action('Відкрити').click();
  await p.locator('.file-status-row [role="alert"]').filter({hasText:'іншій роботі'}).waitFor();
  await showWork(/Ревізії уроку · №3/);await action('Копіювати').click();await action('Зберегти копію').click();
  await lib.getByRole('alert').filter({hasText:'іншій роботі'}).waitFor();
  await action('Історія').click();await action('Відновити №1').click();await action('Підтвердити відновлення').click();
  await lib.getByRole('alert').filter({hasText:'іншій роботі'}).waitFor();
  assert.deepEqual(await snap(p),priorFailure);
  const counts=await p.evaluate(async ({originalId,backup})=>{
    const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('nnlab-local-library',1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
    const tx=db.transaction(['works','revisions','files'],'readwrite'),works=tx.objectStore('works'),files=tx.objectStore('files');
    const read=works.get(originalId),worksCount=works.count(),revisions=tx.objectStore('revisions').count(),filesCount=files.count();
    backup.keys.forEach((key,i)=>files.put(new Blob([backup.content[i]],{type:'application/json'}),key));
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();
    return [read.result.head,read.result.revisionCount,worksCount.result,revisions.result,filesCount.result];
  },{originalId,backup});
  assert.deepEqual(counts,[backup.head,3,2,4,4]);

  // Force native IDB rollback after earlier requests in the same transaction
  // have been accepted. The live dirty state and good revision must survive.
  await p.evaluate(()=>{
    const native=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){if(this.name==='works')throw new DOMException('quota test','QuotaExceededError');return native.apply(this,args);};
  });
  await openLibrary();await action('Зберегти поточну роботу').click();await action('Додати ревізію').click();
  await lib.getByRole('alert').filter({hasText:'бракує місця'}).waitFor();
  assert.equal(await source(p,newA),'a=2');
  await lib.getByRole('button',{name:/Незалежна копія · №1/}).waitFor();
  await p.evaluate(()=>{IDBFactory.prototype.open=()=>{throw new DOMException('disabled test','SecurityError');};});
  await action('Оновити список').click();await lib.getByRole('alert').filter({hasText:'не надав доступ'}).waitFor();
  const fallback=await download(p,join(h.artifacts,'p7-copy-file-fallback.nnlab.json'));
  assert.equal(fallback.parsed.document.items.find(i=>i.id===newA).source,'a=2');
  assert.equal(fallback.parsed.resources[0].data,demo.resources[0].data);
});

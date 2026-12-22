import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openInteraction, reveal } from './disclosures.mjs';
import { createPlotHarness, publication } from './plot-helpers.mjs';

const button=(p,name)=>p.getByRole('button',{name,exact:true});
const frequency=p=>p.getByLabel('Джерело частоти',{exact:true});
const volume=p=>p.getByLabel('Джерело гучності',{exact:true});
const start=p=>button(p,'Відтворити тон');
const stop=p=>button(p,'Вимкнути звук');
const openTone=p=>openInteraction(p,'tone');
const result=(p,id)=>p.locator(`[data-result-id="${id}"]`);
const ready=(p,id,text)=>p.waitForFunction(({id,text})=>{
  const out=document.querySelector(`[data-result-id="${id}"]`);
  return out?.textContent===text&&out.getAttribute('aria-busy')==='false';
},{id,text});

async function installAudioTrace(p){
  await p.evaluate(()=>{
    const proto=AudioContext.prototype,{createOscillator,createGain,close}=proto;
    const trace=window.__tone={voices:[],gains:[],closed:0};
    function capture(param,key,into){
      const method=param[key];
      param[key]=function(value,time){
        into.push([key,value,time]);
        return method.call(this,value,time);
      };
    }
    proto.createOscillator=function(){
      const node=createOscillator.call(this),info={frequency:[],start:[],stop:[]};
      trace.voices.push(info);
      capture(node.frequency,'setValueAtTime',info.frequency);
      for(const key of ['start','stop']){
        const native=node[key];
        node[key]=function(...args){info[key].push(args);return native.apply(this,args);};
      }
      return node;
    };
    proto.createGain=function(){
      const node=createGain.call(this),entries=[];
      trace.gains.push(entries);
      capture(node.gain,'setValueAtTime',entries);capture(node.gain,'linearRampToValueAtTime',entries);
      return node;
    };
    proto.close=function(){trace.closed++;return close.call(this);};
  });
}
const readTrace=p=>p.evaluate(()=>window.__tone);
const voiceCount=(p,count)=>p.waitForFunction(count=>window.__tone.voices.length===count,count);
const values=entries=>entries.map(e=>e[1]);

test('P11 Tone in App: an accepted slider and calculated gain update the same real AudioContext voice', {timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p11-tone');
  const p=await h.open(t,h.origin,true);
  await installAudioTrace(p);
  await p.locator('math-field').first().evaluate(field=>{
    const data=new DataTransfer();
    data.setData('text/plain','f=440\ng=0.4\nb=g/2\n(2,4)\nx^2');
    field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  });
  const [f,g,b,point,curve]=await p.evaluate(()=>window.__plot.store.getSnapshot().document.items.map(i=>i.id));
  await ready(p,b,'= 0.2');
  const sliderBounds=p.locator(`[data-slider-item="${f}"] details`);
  await sliderBounds.locator('summary').click();
  await sliderBounds.getByLabel('min',{exact:true}).fill('10');
  await sliderBounds.getByLabel('max',{exact:true}).fill('660');
  await sliderBounds.getByRole('button',{name:'Застосувати межі',exact:true}).click();
  await openTone(p);
  await frequency(p).locator(`option[value="${f}"]`).waitFor({state:'attached'});
  assert.equal(await frequency(p).locator(`option[value="${point}"],option[value="${curve}"]`).count(),0);
  await frequency(p).selectOption(f);await volume(p).selectOption(b);
  await p.getByLabel('Тривалість (с)',{exact:true}).fill('10');
  await button(p,'Застосувати тон').click();
  assert.equal((await readTrace(p)).voices.length,0,'applying settings is silent');
  await start(p).click();await voiceCount(p,1);
  const initial=await readTrace(p),v=initial.voices[0],envelope=initial.gains[0];
  assert.deepEqual(values(v.frequency),[440]);assert.deepEqual(values(initial.gains[1]),[.2]);
  assert.equal(v.stop[0][0]-v.start[0][0],10);
  assert.deepEqual(values(envelope),[0,1,1,0]);
  assert.ok(Math.abs(envelope[1][2]-v.start[0][0]-.005)<1e-8);
  assert.ok(Math.abs(v.stop[0][0]-envelope[2][2]-.005)<1e-8);

  const fExact=p.getByLabel('Точне значення f',{exact:true});
  await fExact.fill('550');
  assert.deepEqual((await readTrace(p)).voices[0].frequency,v.frequency,'uncommitted exact entry is silent');
  await fExact.press('Escape');
  await p.evaluate(()=>{window.__hold=true;});
  await p.getByRole('slider',{name:'Слайдер f',exact:true}).press('End');
  await p.waitForFunction(()=>window.__delayed.length>0);
  assert.deepEqual((await readTrace(p)).voices[0].frequency,v.frequency,'held result is not accepted');
  await p.evaluate(()=>{window.__hold=false;for(const deliver of window.__delayed.splice(0))deliver();});
  await p.waitForFunction(()=>window.__tone.voices[0]?.frequency.at(-1)?.[1]===660);
  assert.deepEqual(values((await readTrace(p)).gains[1]),[.2]);
  const exactGain=p.getByLabel('Точне значення g',{exact:true});
  await exactGain.fill('0');await exactGain.press('Enter');
  await p.waitForFunction(()=>window.__tone.gains[1]?.at(-1)?.[1]===0);
  await ready(p,b,'= 0');
  const updated=await readTrace(p);
  assert.deepEqual(values(updated.voices[0].frequency),[440,660]);
  assert.deepEqual(values(updated.gains[1]),[.2,0]);
  assert.equal(updated.voices.length,1);assert.deepEqual(updated.voices[0].start,v.start);assert.deepEqual(updated.voices[0].stop,v.stop);
  assert.deepEqual(updated.gains[0],envelope);
  await stop(p).click();await start(p).waitFor();
  assert.equal((await readTrace(p)).closed,1);

  await start(p).click();await voiceCount(p,2);
  const fRow=p.locator(`[data-item-id="${f}"]`);
  await fRow.locator('.item-menu > summary').click();
  await fRow.getByRole('button',{name:'Перемістити item нижче',exact:true}).click();
  assert.equal(await frequency(p).inputValue(),f); assert.equal(await volume(p).inputValue(),b);
  assert.equal((await readTrace(p)).closed,1,'reorder does not stop the bound voice');
  assert.deepEqual(values((await readTrace(p)).voices[1].frequency),[660]);
  await p.getByRole('slider',{name:'Слайдер f',exact:true}).press('Home');
  await p.getByRole('alert').filter({hasText:/Тон:.*частота/}).waitFor();
  assert.deepEqual(values((await readTrace(p)).voices[1].frequency),[660],'10 Hz never reaches the native param');
  assert.equal((await readTrace(p)).closed,2);
  await button(p,'Скасувати зміну списку').click();await ready(p,f,'= 660');
  await button(p,'Повторити зміну списку').click();await ready(p,f,'= 10');
  await button(p,'Скасувати зміну списку').click();await ready(p,f,'= 660');
  assert.equal((await readTrace(p)).voices.length,2,'Undo/Redo leave the invalidated voice stopped');

  const exportButton=p.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true});
  await reveal(exportButton);
  const downloaded=p.waitForEvent('download');await exportButton.click();
  const bytes=await readFile(await (await downloaded).path());
  assert.deepEqual(JSON.parse(bytes).document.interaction.tone,{waveform:'sine',frequency:440,volume:.15,duration:10,frequencyItemId:f,volumeItemId:b});
  assert.ok(JSON.parse(bytes).requiredCapabilities.includes('calculator.tone-binding.v1'));

  await start(p).click();await voiceCount(p,3);
  await p.evaluate(()=>{window.__hold=true;});
  await p.getByRole('slider',{name:'Слайдер f',exact:true}).press('ArrowLeft');
  await p.waitForFunction(()=>window.__delayed.length>0);
  const epoch=await p.evaluate(()=>window.__plot.store.getSnapshot().versions.documentEpoch);
  const imported=p.getByLabel('Файл .nnlab.json',{exact:true});
  // Release import-worker replies but keep the already-delivered plot reply
  // until the replacement prompt has acquired its synchronous playback fence.
  await p.evaluate(()=>{window.__hold=false;});
  await imported.setInputFiles({name:'p11-tone.nnlab.json',mimeType:'application/json',buffer:bytes});
  const dialog=p.getByRole('dialog',{name:'Замінити незбережену роботу?'});
  await dialog.waitFor();
  assert.equal((await readTrace(p)).closed,3);
  const held=await p.evaluate(()=>window.__delayed.length);
  assert.ok(held>0);
  await dialog.getByRole('button',{name:'Замінити',exact:true}).click();
  await p.waitForFunction(epoch=>window.__plot.store.getSnapshot().versions.documentEpoch===epoch+1,epoch);
  await p.evaluate(()=>{for(const deliver of window.__delayed.splice(0))deliver();});
  await ready(p,f,'= 660');
  await openTone(p);await start(p).waitFor();
  assert.deepEqual((await readTrace(p)).voices[2].frequency.map(e=>e[1]),[660]);
  assert.equal((await readTrace(p)).voices.length,3,'old publication and reopen do not restart');
  assert.equal(await frequency(p).inputValue(),f);assert.equal(await volume(p).inputValue(),b);

  await start(p).click();await voiceCount(p,4);
  const fMenu=fRow.locator('.item-menu');
  if(!await fMenu.evaluate(e=>e.open))await fMenu.locator('summary').click();
  await fMenu.getByRole('button',{name:'Видалити item',exact:true}).click();
  await p.getByRole('alert').filter({hasText:/Тон:.*відсутній/}).waitFor();
  await result(p,f).waitFor({state:'detached'});
  assert.equal(await frequency(p).inputValue(),f);
  await button(p,'Скасувати зміну списку').click();await ready(p,f,'= 660');
  assert.equal((await readTrace(p)).voices.length,4,'restoring a deleted source does not restart');
  assert.equal((await readTrace(p)).closed,4);
  assert.deepEqual((await readTrace(p)).voices.map(v=>values(v.frequency)),[[440,660],[660],[660],[660]]);
});

test('P11 graph click changes both bound Tone parameters in one accepted action', {timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p11-click-tone'),p=await h.open(t,h.origin,true);
  await installAudioTrace(p);
  await p.locator('math-field').first().evaluate(field=>{
    const data=new DataTransfer();
    data.setData('text/plain','f=440\ng=0.4\nb=g/2\ny=-3\ny=-6');
    field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  });
  const state=()=>p.evaluate(()=>window.__plot.store.getSnapshot());
  const [f,g,b,valid,invalid]=(await state()).document.items.map(i=>i.id);
  for(const [id,min,max] of [[f,'10','900'],[g,'0','4']]){
    const bounds=p.locator(`[data-slider-item="${id}"] details`);
    await bounds.locator('summary').click();
    await bounds.getByLabel('min',{exact:true}).fill(min);
    await bounds.getByLabel('max',{exact:true}).fill(max);
    await button(bounds,'Застосувати межі').click();
  }
  await openTone(p);
  await ready(p,b,'= 0.2');
  await frequency(p).selectOption(f);await volume(p).selectOption(b);
  await p.getByLabel('Тривалість (с)',{exact:true}).fill('10');
  await button(p,'Застосувати тон').click();
  await openInteraction(p,'actions');
  for(const [id,label,hz,gain] of [[valid,'Два параметри','660','1'],[invalid,'Поза межами','800','3']]){
    await button(p,'Додати дію').click();
    await p.getByText('Редагувати: Нова дія',{exact:true}).click();
    await p.getByLabel('Назва дії').fill(label);
    await p.getByLabel('Натискання на графіку').selectOption(id);
    await button(p,'Додати присвоєння').click();
    for(const [i,target,value] of [[1,f,hz],[2,g,gain]]){
      const assignment=p.getByRole('group',{name:`Присвоєння ${i}`,exact:true});
      await assignment.getByLabel('Ціль',{exact:true}).selectOption(target);
      await assignment.getByLabel('Операція').selectOption('set');
      await assignment.getByLabel('Числовий операнд').fill(value);
    }
    await button(p,'Застосувати дію').click();
  }
  const board=p.locator('.plot-board');
  async function curvePosition(y){
    await board.scrollIntoViewIfNeeded();
    await p.waitForFunction(()=>{
      const queries=window.__workerTraffic.flatMap(w=>w.requests).filter(m=>m.type==='evaluate'&&m.snapshot.plot);
      const reply=window.__workerTraffic.flatMap(w=>w.responses).filter(m=>m.type==='result'&&m.geometry).at(-1);
      const panel=document.querySelector('.plot-panel'), rect=panel.querySelector('.plot-board').getBoundingClientRect();
      const v=reply?.geometry.viewport,query=queries.at(-1);
      return v&&query?.requestId===reply.requestId&&query.sessionId===reply.sessionId&&panel.dataset.geometry==='accepted'&&
        v.width===Math.floor(rect.width)&&v.height===Math.floor(rect.height);
    });
    const {geometry:{viewport:v}}=await publication(p),r=await board.boundingBox();
    return [r.x+v.width*.75,r.y+(v.yMax-y)*v.height/(v.yMax-v.yMin)];
  }
  await start(p).click();await voiceCount(p,1);
  const baseline=await readTrace(p),depth=(await state()).history.undoDepth;
  assert.deepEqual(values(baseline.voices[0].frequency),[440]);
  assert.deepEqual(values(baseline.gains[1]),[.2]);
  const at=await curvePosition(-3);
  await p.evaluate(()=>{window.__hold=true;});
  await p.mouse.click(...at);
  await p.waitForFunction(()=>window.__delayed.length>0);
  assert.equal((await state()).history.undoDepth,depth+1);
  assert.deepEqual(await readTrace(p),baseline,'neither parameter changes before both are accepted');
  await p.evaluate(()=>{window.__hold=false;for(const deliver of window.__delayed.splice(0))deliver();});
  await ready(p,b,'= 0.5');
  const accepted=await readTrace(p);
  assert.deepEqual(values(accepted.voices[0].frequency),[440,660]);
  assert.deepEqual(values(accepted.gains[1]),[.2,.5]);
  assert.equal(accepted.voices.length,1);
  assert.deepEqual(accepted.voices[0].start,baseline.voices[0].start);
  assert.deepEqual(accepted.voices[0].stop,baseline.voices[0].stop);
  await button(p,'Скасувати зміну списку').click();await ready(p,b,'= 0.2');
  assert.equal((await state()).history.undoDepth,depth);
  await ready(p,f,'= 440');
  assert.equal((await readTrace(p)).closed,1,'Undo pauses playback');
  await start(p).click();await voiceCount(p,2);
  await p.mouse.click(...await curvePosition(-6));
  await ready(p,b,'= 1.5').catch(async error=>{
    throw Error(`Invalid-gain action did not commit: ${await p.getByRole('alert').allTextContents()}`,{cause:error});
  });
  await p.getByRole('alert').filter({hasText:/Тон:.*гучність/}).waitFor();
  const rejected=await readTrace(p);
  assert.equal(rejected.closed,2);
  assert.equal(rejected.voices.length,2);
  assert.deepEqual(values(rejected.voices[1].frequency),[440],'valid frequency is not applied by itself');
  assert.deepEqual(values(rejected.gains[3]),[.2]);
  await button(p,'Скасувати зміну списку').click();await ready(p,b,'= 0.2');

  const exportButton=p.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true});
  await reveal(exportButton);
  const download=p.waitForEvent('download');await exportButton.click();
  const bytes=await readFile(await (await download).path()),saved=JSON.parse(bytes);
  for(const capability of ['calculator.tone-binding.v1','plot.click-actions.v1']){
    assert.ok(saved.requiredCapabilities.includes(capability));
  }
  const epoch=(await state()).versions.documentEpoch;
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles({name:'click-tone.nnlab.json',mimeType:'application/json',buffer:bytes});
  await p.waitForFunction(epoch=>window.__plot.store.getSnapshot().versions.documentEpoch===epoch+1,epoch);
  await ready(p,b,'= 0.2');
  assert.deepEqual((await state()).document.interaction,saved.document.interaction);
  assert.deepEqual(await readTrace(p),rejected,'replacement imports both bindings without audio');
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createPlotHarness, publication } from './plot-helpers.mjs';
import { openInteraction, reveal, tabToControl } from './disclosures.mjs';

const button=(p,name)=>p.getByRole('button',{name,exact:true});
const board=p=>p.locator('.plot-board');
const summary=p=>p.locator('.interaction-panel > details > summary');
const image=p=>p.locator('.plot-image-layer > image');
const undo=p=>button(p,'Скасувати зміну списку');
const state=p=>p.evaluate(()=>window.__plot.store.getSnapshot());
const labels={point:'Крок точки',curve:'Крок кривої',image:'Крок зображення'};
const kinds=['point','curve','image'];

async function ready(p,expected=[1,1]){
  await p.waitForFunction(expected=>{
    const workers=window.__workerTraffic,query=workers.flatMap(w=>w.requests).filter(m=>m.type==='evaluate'&&m.snapshot.plot).at(-1);
    const result=workers.flatMap(w=>w.responses).filter(m=>m.type==='result'&&m.geometry).at(-1);
    const panel=document.querySelector('.plot-panel'),rect=panel?.querySelector('.plot-board')?.getBoundingClientRect();
    const svg=panel?.querySelector('.plot-renderer svg')?.getBoundingClientRect(),v=result?.geometry.viewport;
    return query&&query.requestId===result?.requestId&&query.sessionId===result.sessionId&&panel.dataset.phase!=='waiting'&&
      v.width===Math.floor(rect.width)&&v.height===Math.floor(rect.height)&&
      Math.floor(svg?.width)===v.width&&Math.floor(svg?.height)===v.height&&
      result.geometry.curves.some(c=>c.result.ok&&c.result.value.kind==='point'&&String(c.result.value.coordinates)===String(expected));
  },expected);
}
async function world(p,x,y){
  const v=(await publication(p)).geometry.viewport,r=await board(p).boundingBox();
  return {x:r.x+(x-v.xMin)*v.width/(v.xMax-v.xMin),y:r.y+(v.yMax-y)*v.height/(v.yMax-v.yMin)};
}
async function rasterCenter(p){
  const rendered=p.locator('.plot-image-layer > image[data-click-image-loaded]');
  await rendered.waitFor();
  return rendered.evaluate(el=>{
    const m=el.getScreenCTM();
    return {x:m.e,y:m.f};
  });
}
function location(p,kind){
  return kind==='point'?world(p,1,1):kind==='curve'?world(p,6,-5):rasterCenter(p);
}
async function place(p){
  const png=await readFile(new URL('../fixtures/persistence/owned-pixels.png',import.meta.url));
  await board(p).evaluate((el,bytes)=>{
    const data=new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)],'p11-click.png',{type:'image/png'}));
    el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },[...png]);
  await image(p).waitFor();
}
async function configure(p,kind,id){
  await button(p,'Додати дію').click();
  await p.getByText('Редагувати: Нова дія',{exact:true}).click();
  await p.getByLabel('Назва дії').fill(labels[kind]);
  await p.getByLabel('Натискання на графіку').selectOption(id);
  await button(p,'Застосувати дію').click();
}
async function download(p,control){
  const command=p.getByRole('button',{name:control,exact:true,includeHidden:true});
  await reveal(command);
  const task=p.waitForEvent('download');
  await command.click();
  return readFile(await (await task).path());
}
async function openFile(p,buffer){
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles({name:'p11-click.nnlab.json',mimeType:'application/json',buffer});
  await ready(p);
  await image(p).waitFor();
}
async function clickAndUndo(p,kind,readHistory){
  await ready(p);
  const where=await location(p,kind),before=await readHistory?.();
  await p.mouse.click(where.x,where.y);
  try{await ready(p,[2,4]);}
  catch(error){
    const hits=await p.evaluate(({x,y})=>document.elementsFromPoint(x,y).slice(0,12).map(e=>({
      tag:e.tagName,id:e.getAttribute('data-item-id')??e.getAttribute('data-image-id'),
      loaded:e.hasAttribute('data-click-image-loaded'),class:e.getAttribute('class'),pointer:getComputedStyle(e).pointerEvents,
    })),where);
    throw Error(`${kind} click at ${JSON.stringify(where)} on ${new URL(p.url()).host}: ${JSON.stringify({hits,rows:(await publication(p))?.result.value?.rows.map(r=>r.source)})}`,{cause:error});
  }
  assert.equal((await publication(p)).result.value.rows.find(row=>row.source==='a=2').result.value.value,2);
  if(readHistory)assert.equal(await readHistory(),before+1);
  await undo(p).click();
  await ready(p);
  if(readHistory)assert.equal(await readHistory(),before);
}

test('P11 clicks on a point, curve and image; rejected gestures, static export, file and independent library copy',{timeout:150000},async t=>{
  const h=await createPlotHarness(t,'p11-click-actions'),p=await h.open(t,h.origin,true);
  await p.locator('math-field').first().evaluate(field=>{
    const data=new DataTransfer();
    data.setData('text/plain','a=1\n(a,a^2)\ny=-5');
    field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  });
  await ready(p);
  await place(p);
  const original=await state(p),[slider,point,curve]=original.document.items.map(item=>item.id),imageId=original.document.images[0].id;
  await openInteraction(p,'actions');
  await configure(p,'point',point);
  await configure(p,'curve',curve);
  await configure(p,'image',imageId);
  const settings=(await state(p)).document.interaction;
  assert.deepEqual(settings.actions.map(a=>a.clickSource),[{kind:'plot',id:point},{kind:'plot',id:curve},{kind:'image',id:imageId}]);
  const depth=async()=> (await state(p)).history.undoDepth;
  await summary(p).click();
  for(const kind of kinds)await clickAndUndo(p,kind,depth);

  await summary(p).click();
  await tabToControl(p,button(p,`Виконати: ${labels.point}`));
  await p.keyboard.press('Enter');await ready(p,[2,4]);
  await undo(p).click();await ready(p);
  await summary(p).click();

  const unchanged=async(was,description)=>{
    const now=await state(p);
    assert.equal(now.document.items.find(i=>i.id===slider).source,'a=1',description);
    assert.equal(now.history.undoDepth,was.history.undoDepth);
  };
  let before=await state(p),hit=await location(p,'point'),away=await world(p,8,7);
  await p.mouse.click(away.x,away.y);await unchanged(before);
  await p.mouse.move(hit.x,hit.y);await p.mouse.down();await p.keyboard.press('Escape');await p.mouse.up();await unchanged(before);
  await p.mouse.move(hit.x,hit.y);await p.mouse.down();await p.mouse.move(hit.x+44,hit.y,{steps:5});await p.keyboard.press('Escape');await p.mouse.up();await ready(p);await unchanged(before);
  await p.evaluate(({id,imageId})=>{
    const s=window.__plot.store,d=s.getSnapshot().document;
    const item=d.items.find(item=>item.id===id);
    s.dispatch({type:'put-image',image:{...d.images.find(i=>i.id===imageId),opacity:0}});
    s.dispatch({type:'update-item',id,patch:{pointStyle:{...item.pointStyle,marker:'open',size:20}}});
  },{id:point,imageId});
  const ring=p.locator(`.plot-renderer ellipse[data-item-id="${point}"]`);
  await p.waitForFunction(el=>getComputedStyle(el).fillOpacity==='0'&&el.rx.baseVal.value>=19,await ring.elementHandle());
  before=await state(p);
  const [center,edge]=await ring.evaluate(el=>{
    const {x,y,width}=el.getBoundingClientRect();return [{x:x+width/2,y:y+width/2},{x:x+width,y:y+width/2}];
  });
  await p.mouse.click(center.x,center.y);await unchanged(before,'transparent marker center');
  await p.mouse.click(edge.x,edge.y);await ready(p,[2,4]);assert.equal(await depth(),before.history.undoDepth+1);
  for(let i=0;i<3;i++){await undo(p).click();await ready(p);}
  before=await state(p);
  const mixed=await p.context().newCDPSession(p);
  try{
    const trace=await p.evaluateHandle(()=>{
      const events=[];
      for(const type of ['pointerdown','pointerup','pointercancel'])window.addEventListener(type,event=>{
        if(event.isTrusted)events.push(`${type}:${event.pointerType}`);
      },{capture:true});
      return events;
    });
    await mixed.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
    const touch=type=>mixed.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchStart'?[{...away,id:0}]:[]});
    hit=await location(p,'curve');
    await touch('touchStart');
    await p.mouse.click(hit.x,hit.y);
    await unchanged(before,'touch followed by mouse');
    await touch('touchEnd');
    await p.mouse.move(hit.x,hit.y);await p.mouse.down();
    await touch('touchStart');await touch('touchCancel');await p.mouse.up();
    await unchanged(before,'mouse followed by canceled touch');
    assert.deepEqual(await trace.jsonValue(),['pointerdown:touch','pointerdown:mouse','pointerup:mouse','pointerup:touch',
      'pointerdown:mouse','pointerdown:touch','pointercancel:touch','pointerup:mouse']);
    await trace.dispose();
  }finally{
    await mixed.send('Emulation.setTouchEmulationEnabled',{enabled:false});await mixed.detach();
  }
  await clickAndUndo(p,'curve',depth);
  hit=await location(p,'curve');
  await p.evaluate(()=>{window.__hold=true;});
  await p.mouse.move(hit.x,hit.y);await p.mouse.down();await p.mouse.move(hit.x+53,hit.y+30,{steps:4});await p.mouse.up();
  await p.locator('.plot-panel[data-geometry="preview"]').waitFor();
  assert.notDeepEqual((await state(p)).document.viewport,before.document.viewport);
  const panned=await state(p),raster=await rasterCenter(p);
  await p.mouse.click(raster.x,raster.y);await unchanged(panned);
  await p.evaluate(()=>{window.__hold=false;for(const f of window.__delayed.splice(0))f();});
  await ready(p);await unchanged(panned);await undo(p).click();await ready(p);

  // Click the topmost bound point with an invalid second assignment. No
  // partial write and no fall-through to a different bound shape.
  await p.evaluate(({settings,point})=>{
    const s=window.__plot.store;
    s.dispatch({type:'set-interaction',settings:{...settings,actions:settings.actions.map(a=>a.clickSource.id===point?
      {...a,assignments:[...a.assignments,{targetId:'missing',operation:'add',operand:{value:4}}]}:a)}});
  },{settings,point});
  before=await state(p);hit=await location(p,'point');
  await p.mouse.click(hit.x,hit.y);
  await p.getByRole('alert').filter({hasText:'Ціль має бути актуальним числовим визначенням'}).waitFor();
  await unchanged(before);
  await undo(p).click();await ready(p);
  await p.evaluate(({curve,point,imageId})=>{
    const s=window.__plot.store,d=s.getSnapshot().document;
    s.dispatch({type:'batch',commands:[{type:'update-item',id:point,patch:{visible:false}},
      {type:'update-item',id:curve,patch:{curveStyle:{...d.items.find(i=>i.id===curve).curveStyle,opacity:0}}}]});
    s.dispatch({type:'put-image',image:{...d.images.find(i=>i.id===imageId),opacity:0}});
  },{curve,point,imageId});
  before=await state(p);
  for(const [x,y] of [[1,1],[6,-5],[0,0]]){
    const where=await world(p,x,y);
    await p.mouse.click(where.x,where.y);await unchanged(before,`Hidden at (${x}, ${y})`);
  }
  await undo(p).click();await undo(p).click();await ready(p);

  await p.evaluate(id=>window.__plot.store.dispatch({type:'remove-image',id}),imageId);
  assert.deepEqual((await state(p)).document.interaction,settings);
  await undo(p).click();await image(p).waitFor();
  await clickAndUndo(p,'image',depth);
  await p.evaluate(id=>window.__plot.store.dispatch({type:'delete-item',id}),curve);
  assert.deepEqual((await state(p)).document.interaction,settings);
  await undo(p).click();await ready(p);
  await clickAndUndo(p,'curve',depth);

  const svg=(await download(p,'Завантажити графік SVG')).toString();
  assert.match(svg,/<image[^>]+data:image\/png/);
  assert.doesNotMatch(svg,/\b(?:clickSource|tabindex|pointer-events|on(?:click|load|pointerdown))\b|data-click-/i);
  const png=await download(p,'Завантажити графік PNG');
  assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  const file=await download(p,'Експортувати демонстрацію'),input=JSON.parse(file);
  assert.ok(input.requiredCapabilities.includes('plot.click-actions.v1'));
  assert.deepEqual(input.document.interaction,settings);

  // A press opened on an accepted image cannot execute in a replacement
  // epoch, even with exactly the same action and source IDs and geometry.
  hit=await location(p,'image');
  await p.mouse.move(hit.x,hit.y);await p.mouse.down();
  await p.evaluate(()=>{
    const store=window.__plot.store,{document,workspace,work,resources,session:selection}=store.getSnapshot();
    store.replaceWork({document,workspace,work,resources,selection});
  });
  await ready(p);
  await image(p).waitFor();
  before=await state(p);
  assert.equal(before.versions.documentEpoch,original.versions.documentEpoch+1);
  await p.mouse.up();await unchanged(before);

  // Repeat all three on the actual served production dist in a clean context.
  const opened=await h.open(t,h.productOrigin);
  await openFile(opened,file);
  for(const kind of kinds)await clickAndUndo(opened,kind);

  const library=opened.locator('.local-library');
  await library.locator('summary').click();
  await button(opened,'Зберегти поточну роботу').click();
  await opened.getByText('Збережено нову ревізію.',{exact:true}).waitFor();
  await library.locator('.local-library-work').click();
  await button(opened,'Копіювати').click();
  await opened.getByLabel('Назва в бібліотеці').fill('P11 Click Copy');
  await button(opened,'Зберегти копію').click();
  await opened.getByText('Незалежну копію збережено.',{exact:true}).waitFor().catch(async error=>{
    throw Error(`Library copy: ${await library.innerText()}`,{cause:error});
  });
  await button(opened,'P11 Click Copy · №1').click();
  await button(opened,'Відкрити').click();
  const confirmation=opened.getByRole('dialog').getByRole('button',{name:'Замінити',exact:true});
  const newImage=id=>{
    const image=document.querySelector('.plot-image-layer > image');
    return !!image&&image.dataset.imageId!==id;
  };
  await opened.waitForFunction(id=>!!document.querySelector('dialog[open]')||
    !!document.querySelector(`.plot-image-layer > image:not([data-image-id="${CSS.escape(id)}"])`),imageId);
  if(await confirmation.isVisible())await confirmation.click();
  await opened.waitForFunction(newImage,imageId);
  for(const kind of kinds)await clickAndUndo(opened,kind);
  const copied=JSON.parse(await download(opened,'Експортувати демонстрацію'));
  assert.notEqual(copied.metadata.documentId,input.metadata.documentId);
  assert.ok(copied.document.interaction.actions.every(a=>!settings.actions.some(old=>old.id===a.id)));
  assert.deepEqual(copied.document.interaction.actions.map(a=>a.clickSource.id),
    [copied.document.items[1].id,copied.document.items[2].id,copied.document.images[0].id]);
});

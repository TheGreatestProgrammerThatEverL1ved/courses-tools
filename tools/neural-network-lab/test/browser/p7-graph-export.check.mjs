import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { createPlotHarness, publication } from './plot-helpers.mjs';
import { chooseTheme, exportDemonstration, reveal } from './disclosures.mjs';

const graph=(page,kind)=>page.getByRole('button',{name:`Завантажити графік ${kind.toUpperCase()}`,exact:true});
const board=page=>page.getByRole('application',{name:'Координатна площина графіка'});
const snap=page=>page.evaluate(()=>window.__plot.store.getSnapshot());
const imageDialog=page=>page.getByRole('dialog',{name:'Зображення на площині'});
const openImages=page=>page.getByRole('button',{name:/^Зображення(?: \(\d+\))?$/}).click();
const closeImages=page=>imageDialog(page).getByRole('button',{name:'Закрити',exact:true}).click();
const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);
const near=(a,b,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<epsilon,`${a} ≠ ${b}`);
const color=(actual,expected,tolerance=0)=>actual.forEach((byte,i)=>assert.ok(Math.abs(byte-expected[i])<=tolerance,`${actual} ≠ ${expected}`));

async function paste(locator,data,type,name='clipboard'){
  return locator.evaluate((element,{data,type,name})=>{
    const clipboardData=new DataTransfer();
    if(type)clipboardData.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name,{type}));
    else clipboardData.setData('text/plain',data);
    return element.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true,composed:true}));
  },{data,type,name});
}
const dispatch=(page,command)=>page.evaluate(command=>window.__plot.store.dispatch(command),command);
async function ready(page){
  await page.waitForFunction(()=>!document.querySelector('button[aria-label="Завантажити графік SVG"]')?.disabled);
  const frame=await publication(page);
  assert.ok(frame?.geometry);
  return frame.geometry.viewport;
}
async function download(page,kind,afterClick){
  const pending=page.waitForEvent('download');
  await graph(page,kind).click();
  if(afterClick)await afterClick();
  const file=await pending;
  assert.equal(file.suggestedFilename(),`graph.${kind}`);
  assert.equal(await file.failure(),null);
  return readFile(await file.path());
}
async function parseSvg(page,bytes){
  return page.evaluate(xml=>{
    const doc=new DOMParser().parseFromString(xml,'image/svg+xml'),root=doc.documentElement;
    const attributes=el=>Object.fromEntries([...el.attributes].map(a=>[a.name,a.value]));
    return {tag:root.localName,viewBox:root.getAttribute('viewBox'),
      text:[...root.querySelectorAll('text')].map(e=>e.textContent),
      nodes:[...root.querySelectorAll('*')].map(el=>({tag:el.localName,attrs:attributes(el)})),
      errors:doc.querySelector('parsererror')?.textContent};
  },bytes.toString('utf8'));
}
async function pixels(page,bytes,type,coords){
  return page.evaluate(async ({encoded,type,coords})=>{
    const blob=new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],{type});
    const url=URL.createObjectURL(blob),image=new Image();
    try{
      image.src=url;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
      return {width:canvas.width,height:canvas.height,rgba:coords.map(([x,y])=>Array.from(ctx.getImageData(Math.floor(x),Math.floor(y),1,1).data))};
    }finally{URL.revokeObjectURL(url);}
  },{encoded:bytes.toString('base64'),type,coords});
}
function assertSafeSvg({tag,errors,nodes}){
  assert.equal(errors,undefined,errors);assert.equal(tag,'svg');
  assert.ok(nodes.every(({tag,attrs})=>!['script','foreignObject','style','iframe','a','object','link'].includes(tag)&&
    Object.entries(attrs).every(([k,v])=>!/^on|^style$/.test(k)&&!/(?:https?:|blob:|var\()/i.test(v)&&
      (!/(?:href|src)$/i.test(k)||/^#raster-\d+$/.test(v)||/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v))&&
      (!/url\(/i.test(v)||/^url\(#marker-\d+\)$/.test(v)))));
}

test('graph downloads accepted curves, polygons, statistics, axis text and literal labels as openable SVG and PNG in both themes', {timeout:90000},async t=>{
  const h=await createPlotHarness(t,'p7-graph-download'),p=await h.open(t,h.origin,true);
  const offline=await h.browser.newPage();t.after(()=>offline.close());await offline.context().setOffline(true);
  const sources=['y=5.5','y=-5','polygon((-8,-3),(-4,-3),(-6,0))','histogram([1,1,2],1,0,1)','(6.3,4.4)','y=8'];
  await paste(p.locator('math-field').first(),sources.join('\n'));
  await p.waitForFunction(n=>window.__plot.store.getSnapshot().document.items.length===n,sources.length);
  const ids=(await snap(p)).document.items.map(i=>i.id),literal='<script>николи & SVG</script>';
  await dispatch(p,{type:'set-expression-visible',id:ids[5],visible:false});
  await dispatch(p,{type:'set-curve-style',id:ids[5],style:{color:'#ff00ff',width:12,line:'solid',opacity:1}});
  await dispatch(p,{type:'set-curve-style',id:ids[1],style:{color:'#b32140',width:4,line:'dashed',opacity:.75}});
  await dispatch(p,{type:'set-point-label',id:ids[4],label:{text:literal,visible:true}});
  await dispatch(p,{type:'set-curve-label',id:ids[1],label:{text:'Пунктир',visible:true}});
  const native=await ready(p);
  const nativeSvg=await parseSvg(offline,await download(p,'svg'));
  assertSafeSvg(nativeSvg);assert.equal(nativeSvg.viewBox,`0 0 ${native.width} ${native.height}`);
  assert.ok(nativeSvg.text.some(text=>/^-?\d+$/.test(text)),JSON.stringify(nativeSvg.text));
  const axis=label=>({visible:true,scale:'linear',step:2,label});
  await dispatch(p,{type:'set-viewport',viewport:{xMin:-10,xMax:10,yMin:-10,yMax:10,coordinates:{x:axis('X & вісь'),y:axis('Y'),grid:'cartesian',angle:'radians'}}});
  const v=await ready(p), cssToPixel=(x,y)=>[(x+10)/20*v.width,(10-y)/20*v.height];
  const point=cssToPixel(6.3,4.4);
  const coords=[cssToPixel(-9.5,-9.5),cssToPixel(-9.4,5.5),point,cssToPixel(-6.3,-2.6),cssToPixel(1.4,.65),cssToPixel(-9.3,8)];
  h.evidence.samples=[];
  for(const [theme,background,accent] of [['light',[255,255,255,255],[33,105,156,255]],['dark',[27,40,52,255],[139,202,255,255]]]){
    await chooseTheme(p,theme);
    const file=await download(p,'svg'),svg=await parseSvg(offline,file);
    assertSafeSvg(svg);assert.ok(svg.text.includes('X & вісь'));assert.ok(svg.text.includes('Пунктир'));
    assert.ok(svg.text.join('').includes(literal),JSON.stringify(svg.text));
    assert.ok(svg.nodes.some(({tag,attrs})=>tag==='path'&&attrs.stroke==='rgb(179, 33, 64)'&&attrs['stroke-dasharray']!=='none'&&attrs['stroke-opacity']==='0.75'));
    assert.ok(svg.nodes.every(({attrs})=>attrs.stroke!=='rgb(255, 0, 255)'));
    const png=await download(p,'png',theme==='dark'?()=>chooseTheme(p,'light'):undefined);
    await writeFile(join(h.artifacts,`graph-${theme}.svg`),file);
    await writeFile(join(h.artifacts,`graph-${theme}.png`),png);
    assert.deepEqual(png.subarray(0,8),pngSignature);
    assert.equal(png.readUInt32BE(16),v.width);assert.equal(png.readUInt32BE(20),v.height);
    const svgPixels=await pixels(offline,file,'image/svg+xml',coords),pngPixels=await pixels(offline,png,'image/png',coords);
    assert.deepEqual([pngPixels.width,pngPixels.height],[svgPixels.width,svgPixels.height]);
    pngPixels.rgba.forEach((sample,i)=>color(sample,svgPixels.rgba[i],i===0?0:8));
    h.evidence.samples.push({theme,coords,pixels:pngPixels.rgba});
    color(pngPixels.rgba[0],background);color(pngPixels.rgba[1],accent,8);color(pngPixels.rgba[2],accent,8);
    const fill=accent.map((n,i)=>Math.round(n*.2+background[i]*.8));
    color(pngPixels.rgba[3],fill,2);color(pngPixels.rgba[4],fill,2);
    assert.ok(pngPixels.rgba[5][1]!==0,'hidden magenta line not painted');
  }
  let downloads=0;p.on('download',()=>downloads++);
  await p.evaluate(()=>{window.__hold=true;});
  await dispatch(p,{type:'set-viewport',viewport:{xMin:-8,xMax:12,yMin:-10,yMax:10,coordinates:{x:axis('X & вісь'),y:axis('Y'),grid:'cartesian',angle:'radians'}}});
  await p.locator('.plot-panel[data-phase="waiting"][data-geometry="preview"]').waitFor();
  assert.ok(await graph(p,'svg').isDisabled());assert.ok(await graph(p,'png').isDisabled());
  await graph(p,'svg').evaluate(b=>b.click());assert.equal(downloads,0);
  await p.evaluate(()=>{window.__hold=false;for(const deliver of window.__delayed.splice(0))deliver();});
  await ready(p);assert.equal(downloads,0);
  await p.locator('.plot-surface').evaluate(surface=>surface.style.width='4097px');
  await p.waitForFunction(()=>window.__plot.stats().width===4097&&document.querySelector('.plot-panel').dataset.phase!=='waiting');
  assert.ok(await graph(p,'svg').isDisabled());assert.ok(await graph(p,'png').isDisabled());
  await graph(p,'png').evaluate(b=>b.click());assert.equal(downloads,0);
});

async function fixture(page,type){
  return page.evaluate(type=>{
    const canvas=document.createElement('canvas');canvas.width=24;canvas.height=12;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#ef3020';ctx.fillRect(0,0,12,12);ctx.fillStyle='#0cba61';ctx.fillRect(12,0,12,12);
    const url=canvas.toDataURL(type,.98);
    if(!url.startsWith(`data:${type};`))throw Error(`Cannot produce ${type} fixture.`);
    return url.split(',')[1];
  },type);
}
async function count(page,images,resources){
  await page.waitForFunction(([images,resources])=>{
    const snapshot=window.__plot.store.getSnapshot();
    return (snapshot.document.images?.length??0)===images&&snapshot.resources.length===resources;
  },[images,resources]);
}

test('pending real JPEG/WebP decodes close and cannot publish after replacement or unmount', {timeout:90000},async t=>{
  const h=await createPlotHarness(t,'p7-image-cancel'),p=await h.open(t);
  await p.evaluate(()=>{
    const decode=createImageBitmap;
    window.__imageDecode={waiting:[],closed:[]};
    window.createImageBitmap=async (blob,options)=>{
      const bitmap=await decode(blob,options);
      await new Promise(resolve=>window.__imageDecode.waiting.push({resolve,type:blob.type,width:bitmap.width,height:bitmap.height}));
      return {width:bitmap.width,height:bitmap.height,close(){window.__imageDecode.closed.push(blob.type);bitmap.close();}};
    };
  });
  for(const [type,action] of [['image/jpeg','replace'],['image/webp','unmount']]){
    const data=await fixture(p,type);
    await board(p).focus();assert.equal(await paste(board(p),data,type),false);
    await p.waitForFunction(type=>window.__imageDecode.waiting[0]?.type===type,type);
    const {width,height}=await p.evaluate(()=>window.__imageDecode.waiting[0]);
    assert.deepEqual([width,height],[24,12]);
    await p.evaluate(action=>{
      const {store,unmount}=window.__plot;
      if(action==='replace'){
        const {document,session,work,workspace,resources}=store.getSnapshot();
        store.replaceWork({document,selection:session,work,workspace,resources});
      }else unmount();
      window.__imageDecode.waiting.shift().resolve();
    },action);
    await p.waitForFunction(type=>window.__imageDecode.closed.includes(type),type);
    const s=await snap(p);
    assert.equal(s.versions.documentEpoch,1);assert.equal(s.history.undoDepth,0);
    assert.equal(s.document.images?.length??0,0);assert.equal(s.resources.length,0);
  }
  await p.evaluate(()=>window.__plot.mount());
  await board(p).waitFor();assert.equal(await p.getByText('Зображення додано.',{exact:true}).count(),0);
});

test('raster export freezes the theme, matrix and bytes before an asynchronous encode', {timeout:90000},async t=>{
  const h=await createPlotHarness(t,'p7-graph-raster'),p=await h.open(t);
  const offline=await h.browser.newPage();t.after(()=>offline.close());await offline.context().setOffline(true);
  const payload=await fixture(p,'image/png');
  const maxX=1000;
  const setup=async()=>{
    await p.waitForFunction(()=>!document.querySelector('button[aria-label="Завантажити графік SVG"]')?.disabled);
    await board(p).focus();await paste(board(p),payload,'image/png');await count(p,1,1);
    const image=(await snap(p)).document.images[0];
    await dispatch(p,{type:'put-image',image:{...image,x:10,y:0,width:.6,height:2,rotation:90,opacity:.5}});
    const x={visible:false,scale:'log',step:null,label:''},y={...x,scale:'linear'};
    await dispatch(p,{type:'set-viewport',viewport:{xMin:1,xMax:maxX,yMin:-5,yMax:5,coordinates:{x,y,grid:'none',angle:'radians'}}});
    await p.locator('.plot-image-layer image').waitFor({state:'attached'});
  };
  await setup();
  const extent=await p.locator('.plot-image-layer image').evaluate(node=>{
    const s=node.ownerSVGElement,m=node.transform.baseVal.getItem(0).matrix;
    return {width:s.width.baseVal.value,height:s.height.baseVal.value,matrix:[m.a,m.b,m.c,m.d,m.e,m.f],href:node.getAttribute('href')};
  });
  const {width,height}=extent;
  [0,width*.2,-height*.2,0,width/3,height/2].forEach((n,i)=>near(extent.matrix[i],n,.001));
  const points=[[width/3,height/2-width*.05],[width/3,height/2+width*.05],[width/3+height*.14,height/2]];
  const bg=[27,40,52,255],blend=rgb=>[...rgb.map((c,i)=>Math.round((c+bg[i])/2)),255];
  await chooseTheme(p,'light');
  const lightSvg=await download(p,'svg'),lightPng=await download(p,'png');
  await writeFile(join(h.artifacts,'raster-light.svg'),lightSvg);
  await writeFile(join(h.artifacts,'raster-light.png'),lightPng);
  const lightResult=await pixels(offline,lightPng,'image/png',points);
  assert.deepEqual(lightResult,await pixels(offline,lightSvg,'image/svg+xml',points));
  color(lightResult.rgba[0],[247,152,144,255],2);
  color(lightResult.rgba[1],[134,221,176,255],2);
  color(lightResult.rgba[2],[255,255,255,255],0);
  await chooseTheme(p,'dark');
  const svg=await download(p,'svg'),parsed=await parseSvg(offline,svg);
  assertSafeSvg(parsed);assert.equal(parsed.nodes.find(n=>n.tag==='image').attrs.href,`data:image/png;base64,${payload}`);
  await p.waitForFunction(async()=>{
    const node=document.querySelector('.plot-image-layer image');
    if(!node)return false;
    const image=new Image();image.src=node.getAttribute('href');await image.decode();return true;
  });
  const livePixels=await pixels(offline,await p.locator('.plot-board').screenshot({scale:'css'}),'image/png',points);
  color(livePixels.rgba[0],blend([239,48,32]),2);color(livePixels.rgba[1],blend([12,186,97]),2);
  await p.evaluate(()=>{
    const read=Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer=function(){
      if(this.type!=='image/png')return read.call(this);
      return new Promise(resolve=>{window.__resumeRaster=()=>{Blob.prototype.arrayBuffer=read;resolve(read.call(this));};});
    };
  });
  const png=await download(p,'png',async()=>{
    await p.waitForFunction(()=>!!window.__resumeRaster);
    await chooseTheme(p,'light');
    const {document:{viewport}}=await snap(p);
    await dispatch(p,{type:'set-viewport',viewport:{...viewport,xMin:100,xMax:10000}});
    await p.locator('.plot-image-layer image').waitFor({state:'detached'});
    assert.equal(await p.evaluate(async url=>{try{await fetch(url);return true;}catch{return false;}},extent.href),false);
    await p.evaluate(()=>window.__resumeRaster());
  });
  assert.deepEqual(png.subarray(0,8),pngSignature);
  const light=await download(p,'svg'),darkPixels=await pixels(offline,png,'image/png',points);
  await writeFile(join(h.artifacts,'raster-dark.svg'),svg);
  await writeFile(join(h.artifacts,'raster-dark.png'),png);
  assert.deepEqual(darkPixels,await pixels(offline,svg,'image/svg+xml',points));
  color(darkPixels.rgba[0],blend([239,48,32]),2);color(darkPixels.rgba[1],blend([12,186,97]),2);color(darkPixels.rgba[2],bg);
  color((await pixels(offline,light,'image/svg+xml',points)).rgba[2],[255,255,255,255]);
});

test('image UI validates file and scoped paste, shares only local bytes, and restores a clean import', {timeout:120000},async t=>{
  const h=await createPlotHarness(t,'p7-graph-images'),p=await h.open(t);
  const offline=await h.browser.newPage();t.after(()=>offline.close());await offline.context().setOffline(true);
  const png=await fixture(p,'image/png'),jpeg=await fixture(p,'image/jpeg'),webp=await fixture(p,'image/webp');
  const file=p.getByLabel('Додати зображення',{exact:true});
  const putFile=(name,mimeType,data)=>file.setInputFiles({name,mimeType,buffer:Buffer.from(data,'base64')});

  await openImages(p);
  await putFile('fake.png','image/png',Buffer.from('<svg onload="alert(1)"/>').toString('base64'));
  await imageDialog(p).getByRole('alert').filter({hasText:/PNG/}).waitFor();await count(p,0,0);
  await putFile('photo.png','image/png',png);
  await p.waitForFunction(()=>{
    const message=document.querySelector('dialog.inspector [role="alert"]')?.textContent;
    if(message)throw Error(message);
    return window.__plot.store.getSnapshot().document.images?.length===1;
  });
  await count(p,1,1);
  await p.getByLabel('Ширина',{exact:true}).fill('-2');
  await p.getByRole('button',{name:'Застосувати розміщення'}).click();
  await imageDialog(p).getByRole('alert').filter({hasText:/додатні/}).waitFor();
  assert.ok((await snap(p)).document.images[0].width>0);
  await p.getByLabel('Ширина',{exact:true}).fill('2,5');
  await p.getByLabel('Центр X',{exact:true}).fill('-2');
  await p.getByRole('button',{name:'Застосувати розміщення'}).click();
  await p.waitForFunction(()=>window.__plot.store.getSnapshot().document.images?.[0]?.width===2.5);
  assert.equal((await snap(p)).document.images[0].x,-2);
  const rejected=await p.evaluate(()=>{
    const store=window.__plot.store,before=store.getSnapshot(),image=before.document.images[0];
    const url=document.querySelector('.plot-image-layer image').getAttribute('href');
    const blob=new Blob(['x'],{type:'image/png'}),invalid={blob,byteLength:1,width:1,height:1,sha256:'0'.repeat(64),mediaType:'image/png'};
    const errors=[];
    for(const [id,resourceId] of [['new-image','unverified'],[image.id,image.resourceId]]){
      try{store.dispatch({type:'put-image',image:{...image,id,resourceId},asset:{...invalid,id:resourceId}});}
      catch(error){errors.push(error.message);}
    }
    return {same:store.getSnapshot()===before,urlStill:document.querySelector('.plot-image-layer image').getAttribute('href')===url,errors};
  });
  assert.deepEqual([rejected.same,rejected.urlStill,rejected.errors.length],[true,true,2]);
  await p.getByRole('button',{name:'Дублювати зображення'}).click();await count(p,2,1);
  await p.getByRole('button',{name:'Копіювати зображення',exact:true}).click();
  await p.getByRole('button',{name:'Вставити копію зображення'}).click();await count(p,3,1);
  const shared=(await snap(p)).document.images;
  assert.equal(new Set(shared.map(i=>i.id)).size,3);assert.equal(new Set(shared.map(i=>i.resourceId)).size,1);
  await p.getByRole('button',{name:'Видалити зображення'}).click();await count(p,2,1);
  await closeImages(p);
  await p.getByRole('button',{name:'Скасувати зміну списку',exact:true}).click();await count(p,3,1);
  await p.getByRole('button',{name:'Повторити зміну списку',exact:true}).click();await count(p,2,1);

  await paste(p.locator('math-field').first(),jpeg,'image/jpeg');
  await count(p,2,1);
  await board(p).focus();assert.equal(await paste(board(p),jpeg,'image/jpeg'),false);await count(p,3,2);
  await paste(board(p),webp,'image/webp');await count(p,4,3);

  const liveImages=page=>page.locator('.plot-image-layer image');
  await liveImages(p).nth(3).waitFor({state:'attached'});
  const urls=await liveImages(p).evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')));
  assert.equal(new Set(urls).size,3);assert.ok(urls.every(url=>url.startsWith('blob:')));
  const svg=await download(p,'svg'),output=await parseSvg(offline,svg);assertSafeSvg(output);
  assert.deepEqual(output.nodes.filter(n=>n.tag==='image').map(n=>n.attrs.href).sort(),
    [`data:image/png;base64,${png}`,`data:image/jpeg;base64,${jpeg}`,`data:image/webp;base64,${webp}`].sort());
  assert.equal(output.nodes.filter(n=>n.tag==='use').length,4);
  const pending=p.waitForEvent('download');await exportDemonstration(p);
  const portable=await readFile(await (await pending).path());
  const clean=await h.open(t);
  await reveal(clean.getByRole('button',{name:'Імпортувати демонстрацію',exact:true,includeHidden:true}));
  await clean.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles({name:'images.nnlab.json',mimeType:'application/json',buffer:portable});
  await count(clean,4,3);await liveImages(clean).nth(3).waitFor({state:'attached'});
  assert.deepEqual((await snap(clean)).document.images,(await snap(p)).document.images);
});

test('P7 successful import and unmount cancel an already-started PNG decode and release the captured URL', {timeout:90000},async t=>{
  const h=await createPlotHarness(t,'p7-graph-stale-export'),p=await h.open(t);
  await paste(p.locator('math-field').first(),'y=x');
  await ready(p);
  await p.evaluate(()=>{
    const decode=HTMLImageElement.prototype.decode;
    window.__p7RasterFences=[];
    HTMLImageElement.prototype.decode=function(){
      const url=this.src;
      return decode.call(this).then(()=>new Promise(resolve=>window.__p7RasterFences.push({url,resolve})));
    };
  });
  let downloads=0;p.on('download',()=>downloads++);
  const pendingRaster=async()=>{
    await graph(p,'png').click();
    await p.waitForFunction(()=>window.__p7RasterFences.length===1);
    return p.evaluate(()=>window.__p7RasterFences[0].url);
  };
  const released=async url=>{
    assert.equal(await p.evaluate(async value=>{try{await fetch(value);return false;}catch{return true;}},url),true);
    await p.evaluate(()=>window.__p7RasterFences.shift().resolve());
  };
  const first=await pendingRaster();
  await p.getByLabel('Файл .nnlab.json',{exact:true}).setInputFiles(new URL('../fixtures/persistence/c2-interactive.nnlab.json',import.meta.url).pathname);
  await p.getByRole('button',{name:'Замінити',exact:true}).click();
  await p.waitForFunction(()=>window.__plot.store.getSnapshot().versions.documentEpoch===1);
  await released(first);await ready(p);assert.equal(downloads,0);
  assertSafeSvg(await parseSvg(p,await download(p,'svg')));
  const second=await pendingRaster();
  await p.evaluate(()=>window.__plot.unmount());await released(second);assert.equal(downloads,1);
  await p.evaluate(()=>window.__plot.mount());await ready(p);
  const image=(await snap(p)).document.images[0];
  for(const width of [1e100,1e308]){
    await dispatch(p,{type:'put-image',image:{...image,width}});
    await p.getByRole('alert').filter({hasText:'не вміщується в числові межі'}).waitFor();
    assert.equal(await graph(p,'svg').isDisabled(),true);
  }
  assert.equal(downloads,1);
});

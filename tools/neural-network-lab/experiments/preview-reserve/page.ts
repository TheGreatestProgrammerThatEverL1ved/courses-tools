import { mountPlotBoard } from '../../src/plot/board.ts';
import { clipSegments } from '../../src/plot/clip.ts';
import { freezeWire,isComputeResponse } from '../../src/workers/protocol.ts';
import { check } from '../preview-pc1/fixtures.ts';
import { Reserve,halo,bytes,intervals,length } from './cache.ts';
const renderer=mountPlotBoard(document.querySelector('#board') as HTMLDivElement);
const style={color:'#ff0000',width:2,opacity:1,line:'solid'} as const;
let sequence=0;
function client() {
  const worker=new Worker(new URL('../preview-pc1/worker.ts',import.meta.url),{type:'module'});
  let cancelPending;
  return {worker, stop(){worker.terminate();cancelPending?.();}, async sample(source,viewport) {
    const key=String(++sequence),start=performance.now();
    return new Promise<any>((resolve,reject)=>{
      const timer=setTimeout(()=>{worker.terminate();reject(Error('worker timeout'));},15000);
      cancelPending=()=>{clearTimeout(timer);resolve({cancelled:true});};
      worker.onmessage=({data:m})=>{
        if(m.key!==key)return;
        clearTimeout(timer);cancelPending=undefined;
        const receipt=performance.now(),arrival=receipt-start,t=performance.now();
        if(!m.outcome||!isComputeResponse({type:'result',sessionId:'reserve',requestId:key,documentEpoch:1,mathRevision:1,inputRevision:0,viewportRevision:1,...m.outcome}))return reject(Error('invalid response'));
        freezeWire(m.outcome);
        resolve({...m,arrival,receipt,validated:performance.now(),validation:performance.now()-t});
      };
      worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message));};
      worker.postMessage({key,snapshot:{rows:[],plot:{curves:[{id:'editor-expression',source}],viewport}},cap:0});
    });
  }};
}
const geometry = m=>m.outcome.geometry;
const entry = m=>({requestId:m.key,viewport:geometry(m).viewport,segments:geometry(m).curves[0].result.value.segments,gaps:geometry(m).curves[0].result.value.gaps,status:geometry(m).curves[0].result.value.status});
async function trial(source,history,target,mode,timing='historical') {
  const main=client(),reserve=client(),cache=new Reserve(mode);
  const compatibility=JSON.stringify({source,session:1,epoch:1,math:1,input:0,width:target.width,height:target.height,policy:'production-0.5',limits:'production-default'});
  cache.fence(compatibility);
  const preparation=[];let base;
  try {
    for(const viewport of history) {
      const accepted=await main.sample(source,viewport);check(geometry(accepted),source);base=entry(accepted);
      const t=performance.now();
      if(mode==='C')cache.insert({...base,provenance:'accepted-origin'},compatibility,cache.generation);
      if(mode==='H') {
        const h=halo(viewport);
        if(h){const r=await reserve.sample(source,h);check(geometry(r),source);cache.insert({...entry(r),provenance:'speculative-reserve'},compatibility,cache.generation);preparation.push({arrival:r.arrival,metrics:r.metrics,bytes:r.finalBytes,validation:r.validation,stats:geometry(r).curves[0].result.value.stats});}
      }
      preparation.push({cacheWork:performance.now()-t});
    }
    let startFrame;
    if(timing==='K1')startFrame=await new Promise<number>(resolve=>requestAnimationFrame(resolve));
    const start=performance.now(),startLag=startFrame===undefined?null:start-startFrame,costs={clipping:0,renderer:0,validation:0};
    let t=performance.now();const b=clipSegments(base.segments,target);
    const preview=mode==='B'?b:[...b,...cache.project(target)];costs.clipping+=performance.now()-t;
    t=performance.now();renderer.render(preview,target,style);costs.renderer+=performance.now()-t;
    const initialCommit=performance.now()-start;
    const frames=[];let frame,done=false;
    const tick=timestamp=>{frames.push({timestamp,visible:preview.length>0});if(!done)frame=requestAnimationFrame(tick);};
    frame=requestAnimationFrame(tick);
    const dispatch=performance.now()-start;
    const final=await main.sample(source,target),continuation=performance.now()-start;
    const receipt=final.receipt-start,validated=final.validated-start;
    const arrival=timing==='K1'?receipt:continuation;
    costs.validation+=final.validation;
    t=performance.now();const finalSegments=clipSegments(entry(final).segments,target);costs.clipping+=performance.now()-t;
    const readyToRender=performance.now()-start;
    let renderBegin;
    const drawFinal=()=>{renderBegin=performance.now()-start;t=performance.now();renderer.render(finalSegments,target,style);costs.renderer+=performance.now()-t;};
    if(timing==='K1')drawFinal();
    else await new Promise<void>(resolve=>requestAnimationFrame(()=>{drawFinal();resolve();}));
    const commit=performance.now()-start;done=true;cancelAnimationFrame(frame);
    check(geometry(final),source);
    // Check only added geometry at target scales. B may be coarser after zoom-in.
    check({...geometry(final),curves:[{result:{value:{segments:cache.project(target)}}}]},source);
    const pr=intervals(preview),br=intervals(b),fr=intervals(finalSegments);
    const intersect=(a,b)=>a.reduce((sum,[l,r])=>sum+b.reduce((n,[x,y])=>n+Math.max(0,Math.min(r,y)-Math.max(l,x)),0),0);
    const coverage=length(pr),baseline=length(br),full=length(fr);
    const lostBaseline=baseline-intersect(br,pr),missingFinal=full-intersect(fr,pr);
    if(lostBaseline>1e-10)throw Error('lost B coverage');
    return {mode,timing,startFrame,startLag,dispatch,receipt,validated,continuation,readyToRender,renderBegin,rafWait:renderBegin-readyToRender,arrival,commit,blank:preview.length?initialCommit:commit,lostBaseline,missingFinal,coverage,baseline,full,gain:full?(coverage-baseline)/full:0,
      costs,frames,preparation,cacheAccountingMs:cache.accountingMs,cacheCopyMs:cache.copyMs,residentBytes:cache.resident(),previewBytes:bytes(preview),finalBytes:final.finalBytes,metrics:final.metrics,
      numericPayloadLowerBound:preview.reduce((n,s)=>n+s.length*16,0),
      overlapVertices:preview.reduce((n,s)=>n+s.length,0)};
  } finally {main.worker.terminate();reserve.worker.terminate();cache.fence();}
}
(window as any).reserve={trial,Reserve,halo,intervals,length};
async function functional() {
  const assert=(condition,message)=>{if(!condition)throw Error(message);};
  const v={xMin:2,xMax:14,yMin:-12,yMax:4,width:800,height:600};
  const c=client(),cache=new Reserve('C');cache.fence('source/epoch/extent');
  try {
    const r=await c.sample('x-12',v),e=entry(r),generation=cache.generation;
    for(let i=0;i<4;i++)cache.insert({...e,requestId:i},cache.key,generation);
    assert(cache.entries.length===3&&cache.entries[0].requestId===1,'FIFO');
    const tiny=new Reserve('C',1);tiny.fence('tiny');assert(!tiny.insert(e,'tiny',tiny.generation),'byte cap');
    for(const fence of ['source','epoch','extent','cancel','restart','dispose']) {
      const old=cache.generation,key=cache.key;cache.fence(fence);
      assert(!cache.insert(e,key,old)&&cache.entries.length===0,'stale '+fence);
    }
    cache.fence('same');const old=cache.generation;cache.fence('other');cache.fence('same');
    assert(!cache.insert(e,'same',old),'ABA');
    cache.insert(e,'same',cache.generation);
    assert(cache.project({...v,xMax:8}).length===0,'scale rejection');
    assert(cache.project({...v,xMin:100,xMax:112}).length===0,'no extrapolation');
    const h=halo(v),hr=await c.sample('x-12',h);check(geometry(hr),'x-12');
    const target={...v,xMin:6.8,xMax:18.8};
    renderer.render(clipSegments(entry(hr).segments,target),target,style);
    (window as any).paint={target,witness:[16,4]};
    return {fifo:true,cap:true,fences:true,scale:true,extrapolation:true,paintTarget:target};
  } finally {c.worker.terminate();cache.fence();}
}
(window as any).reserve.functional=functional;

async function lifecycle() {
  const source='\\operatorname{sigmoid}(1000000(x-0.123456789))';
  const viewport={xMin:-5,xMax:5,yMin:-.1,yMax:1.1,width:800,height:600};
  const rows=[];
  // Actual completed Worker delivery is retained, invalidated, then replayed.
  for(const fence of ['source','epoch','extent','cancel','restart','dispose']) {
    const c=client(),cache=new Reserve('H');cache.fence('original');
    const key=cache.key,generation=cache.generation;
    try {
      const delivered=await c.sample(source,halo(viewport));
      cache.fence(fence);cache.fence('original');
      if(cache.insert(entry(delivered),key,generation)||cache.resident())throw Error('stale real delivery '+fence);
      rows.push({fence,rejected:true});
    } finally {c.stop();cache.fence();}
  }
  // Navigation before reserve completion: terminate speculative Worker before target submit.
  const reserve=client(),main=client();
  try {
    const pending=reserve.sample(source,halo(viewport));
    await new Promise(r=>setTimeout(r,1));
    const t=performance.now();reserve.stop();const stopped=await pending;
    const target=await main.sample(source,viewport);check(geometry(target),source);
    rows.push({inflightCancelled:stopped.cancelled===true,cancelToFinal:performance.now()-t,arrival:target.arrival});
    if(!stopped.cancelled)throw Error('reserve completed before cancel probe');
  } finally {reserve.stop();main.stop();}
  return rows;
}
(window as any).reserve.lifecycle=lifecycle;
async function paintCase(mode) {
  const c=client(),v={xMin:2,xMax:14,yMin:-12,yMax:4,width:800,height:600};
  const target={...v,xMin:6.8,xMax:18.8},cache=new Reserve('C');cache.fence('paint');
  try {
    const origin=await c.sample('x-12',v),accepted=entry(origin);
    let segments;
    if(mode==='B')segments=clipSegments(accepted.segments,target);
    else if(mode==='H')segments=clipSegments(entry(await c.sample('x-12',halo(v))).segments,target);
    else {
      const visited=await c.sample('x-12',target);check(geometry(visited),'x-12');
      if(mode==='final')segments=entry(visited).segments;
      else {
        cache.insert({...entry(visited),provenance:'accepted-origin'},'paint',cache.generation);
        const away=await c.sample('x-12',{...v,xMin:100,xMax:112,yMin:88,yMax:104});
        cache.insert(entry(away),'paint',cache.generation);segments=cache.project(target);
      }
    }
    renderer.render(segments,target,style);
    return {mode,vertices:segments.reduce((n,s)=>n+s.length,0)};
  } finally {c.stop();cache.fence();}
}
(window as any).reserve.paintCase=paintCase;
async function coldTrials() {
  const rows=[],source='\\operatorname{sigmoid}(1000000(x-0.123456789))';
  const v={xMin:-5,xMax:5,yMin:-.1,yMax:1.1,width:800,height:600};
  for(let repeat=-1;repeat<4;repeat++)for(const mode of repeat%2?['H','B']:['B','H']) {
    const main=client(),spec=client();
    try {
      await main.sample(source,v);
      await spec.sample('x-12',v); // Warm speculative Worker so cancellation probes active work, not startup.
      let pending;
      if(mode==='H')pending=spec.sample(source,halo(v));
      await new Promise(r=>setTimeout(r,1));
      const start=performance.now();spec.stop();const cancelled=pending?await pending:undefined;
      const r=await main.sample(source,{...v,xMin:-4,xMax:6});
      const arrival=performance.now()-start;
      renderer.render(entry(r).segments,geometry(r).viewport,style);
      const commit=performance.now()-start;check(geometry(r),source);
      if(repeat>=0)rows.push({repeat,mode,arrival,commit,reserveCancelled:cancelled?.cancelled===true});
    } finally {main.stop();spec.stop();}
  }
  return rows;
}
(window as any).reserve.coldTrials=coldTrials;

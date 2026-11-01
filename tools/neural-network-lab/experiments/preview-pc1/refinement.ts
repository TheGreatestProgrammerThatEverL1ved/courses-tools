import { mountPlotBoard } from '../../src/plot/board.ts';
import { clipSegments } from '../../src/plot/clip.ts';
import { isComputeResponse, freezeWire } from '../../src/workers/protocol.ts';
import { fixtures, check } from './fixtures.ts';
import { accepts, ranges, contains } from './coverage.ts';
const worker = new Worker(new URL('./worker.ts', import.meta.url), {type:'module'});
const renderer=mountPlotBoard(document.querySelector('#board') as HTMLDivElement);
const style={color:'#ff0000' as const,width:2,opacity:1,line:'solid' as const};
let generation=0;
const response = (geometry,result={ok:true,value:{rows:[],symbols:[]}}) => ({type:'result',sessionId:'pc1',requestId:'check',documentEpoch:1,mathRevision:1,inputRevision:0,viewportRevision:1,result,geometry});
async function run(source,viewport,mode='B',old=[],options:any={}) {
  const key=JSON.stringify({session:'refinement',request:++generation,epoch:1,math:1,input:0,viewportRevision:generation,source,viewport,policy:'production-0.5',limits:'production-default'});
  let last=0,live=true,pending:any,finalMessage:any,frame,timeout,cancelTimer,cancelAt;
  let visible=old,shown='B',firstNonempty:any=null,finalArrival:any=null,finalCommit:any=null;
  const events:any[]=[],frames:any[]=[],seen=new Set<number>(),snapshots:any[]=[];
  const costs={validation:0,clipping:0,renderer:0,swap:0};
  const start=performance.now();
  const clip = s=>{const t=performance.now(),v=clipSegments(s,viewport);costs.clipping+=performance.now()-t;return v;};
  const draw = s=>{const t=performance.now();renderer.render(s,viewport,style);costs.renderer+=performance.now()-t;};
  visible=clip(old); const oldRanges=ranges(visible); draw(visible);
  if(visible.length) firstNonempty=performance.now()-start;
  let losses=0,commits=0;
  (window as any).visual={phase:'B',key};
  return new Promise<any>((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timeout);clearTimeout(cancelTimer);cancelAnimationFrame(frame);worker.removeEventListener('message',listener);};
    const finish=()=>{
      cleanup();live=false;
      try {
        if(finalMessage.outcome) {
          const g=finalMessage.outcome.geometry;check(g,source);
          const fs=g.curves[0].result.value.segments;
          for(const snap of snapshots) {
            check(snap,source);
            for(const segment of snap.curves[0].result.value.segments)
              if(!fs.some(s=>s.some((p,i)=>p[0]===segment[0][0]&&segment.every((q,j)=>s[i+j]?.[0]===q[0]&&s[i+j]?.[1]===q[1])))) throw Error('immutable prefix');
          }
        }
        const blank=firstNonempty??finalCommit??finalArrival;
        resolve({key,mode,arrival:finalArrival,finalCommit,firstNonempty,blank,
          blankFraction:frames.filter(x=>!x.visible).length/Math.max(1,frames.length),frames,events,commits,losses,costs,
          metrics:finalMessage.metrics,type:finalMessage.type,status:finalMessage.outcome?.geometry.curves[0].result.value.status,
          segments:finalMessage.outcome?.geometry.curves[0].result.value.segments,
          cancelLatency:cancelAt?performance.now()-cancelAt:null});
      } catch(e) {reject(e);}
    };
    const tick=(timestamp)=>{
      if(pending) {
        const p=pending;pending=undefined;
        const s=p.segments;
        if(!contains(ranges(s),ranges(visible)) && p.phase==='progress') losses++;
        draw(s);visible=s;shown=p.phase;commits++;
        const at=performance.now()-start;
        if(visible.length && firstNonempty===null) firstNonempty=at;
        events.push({kind:'commit',phase:shown,at,timestamp,visible:visible.length>0});
        (window as any).visual={phase:shown,key};
        if(shown==='final') finalCommit=at;
      }
      if(!seen.has(timestamp)) {seen.add(timestamp);frames.push({timestamp,at:performance.now()-start,phase:shown,visible:visible.length>0});}
      if(finalCommit!==null) {finish();return;}
      frame=requestAnimationFrame(tick);
    };
    const listener=({data:m})=>{
      if(m.key!==key) return;
      try {
        if(m.type==='progress') {
          const at=performance.now()-start;
          if(!accepts(m,key,last,live)) return;
          const t=performance.now();
          if(!isComputeResponse(response(m.geometry))) throw Error('progress geometry');
          freezeWire(m);costs.validation+=performance.now()-t;last=m.sequence;snapshots.push(m.geometry);
          const s=clip(m.geometry.curves[0].result.value.segments);
          const swapStart=performance.now();
          const safe=contains(ranges(s),ranges(visible));
          costs.swap+=performance.now()-swapStart;
          events.push({kind:'arrival',phase:'progress',at,safe,visible:s.length>0});
          if(s.length && (mode==='control'||safe) && !pending?.final) pending={segments:s,phase:'progress'};
          worker.postMessage({type:'ack',key:options.holdAck?(options.lateKey??'wrong-key'):key,sequence:m.sequence});
        } else {
          finalArrival=performance.now()-start;live=false;last=0;finalMessage=m;
          if(m.type==='cancelled') {finish();return;}
          const t=performance.now();
          if(!isComputeResponse(response(m.outcome.geometry,m.outcome.result))) throw Error('final geometry');
          freezeWire(m.outcome);costs.validation+=performance.now()-t;
          const s=clip(m.outcome.geometry.curves[0].result.value.segments);
          const apply=()=>{pending={segments:s,phase:'final',final:true};};
          events.push({kind:'arrival',phase:'final',at:finalArrival});
          if(options.holdFinal) (window as any).releaseFinal=apply; else apply();
        }
      }catch(e){cleanup();reject(e);}
    };
    timeout=setTimeout(()=>{cleanup();reject(Error('refinement timeout'));},10000);
    worker.addEventListener('message',listener);
    frame=requestAnimationFrame(tick);
    worker.postMessage({key,snapshot:{rows:[],plot:{curves:[{id:'editor-expression',source}],viewport}},
      mode,oldRanges,cap:mode==='B'?0:4,attemptCap:options.attemptCap??4,byteCap:options.byteCap??2e6});
    if(options.cancel) cancelTimer=setTimeout(()=>{cancelAt=performance.now();worker.postMessage({type:'cancel',key});},options.cancel);
  });
}
(window as any).refinement={run,fixtures,accepts,contains,ranges};

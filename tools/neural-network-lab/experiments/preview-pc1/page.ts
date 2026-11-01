import { isComputeResponse, freezeWire } from '../../src/workers/protocol.ts';
import { clipSegments } from '../../src/plot/clip.ts';
const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let sequence = 0;
import { fixtures, check } from './fixtures.ts';
export function acceptsProgress(m, key, last, live=true) { return live && m.key===key && Number.isSafeInteger(m.sequence) && m.sequence>last; }
const ranges = segments => segments.filter(s=>s.length>1).map(s=>[s[0][0],s.at(-1)[0]]);
function contains(next, old) { return old.every(([a,b])=>next.some(([c,d])=>c<=a && d>=b)); }
async function run(source, viewport, cap=4, byteCap=2e6, options:any={}) {
  const key=JSON.stringify({ session:'pc1', request:++sequence, epoch:1, math:1, input:0, viewportRevision:sequence,
    source, viewport, policy:'production-0.5', limits:'production-default' });
  const start=performance.now(); let first=null, eligible=0, validation=0, msgs=0, last=0, progress:any[]=[];
  let timer; let cancelAt; const snapshots:any[]=[];
  return new Promise<any>((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('timeout')),10000);
    const listener=({data:m})=>{
      if(m.key!==key) return;
      if(m.type==='progress') {
        msgs++; const now=performance.now(); const t=performance.now();
        const valid=isComputeResponse({type:'result',sessionId:'pc1',requestId:'progress',documentEpoch:1,mathRevision:1,inputRevision:0,viewportRevision:1,result:{ok:true,value:{rows:[],symbols:[]}},geometry:m.geometry});
        if(!valid || !acceptsProgress(m,key,last)) { reject(Error('invalid progress')); return; }
        last=m.sequence; freezeWire(m); validation+=performance.now()-t;
        snapshots.push(m.geometry);
        const visible=clipSegments(m.geometry.curves[0].result.value.segments,viewport);
        progress.push({at:now-start, ranges:ranges(visible)});
        if(visible.length && first===null) first=now-start;
        requestAnimationFrame(()=>{ if(last>0) eligible++; });
        if(!options.holdAck) worker.postMessage({type:'ack',key,sequence:m.sequence});
        else worker.postMessage({type:'ack',key:'late-wrong-key',sequence:m.sequence});
      } else {
        const arrival=performance.now()-start;
        worker.removeEventListener('message',listener); clearTimeout(timeout); clearTimeout(timer);
        // This is eligibility before final arrival, not a rendered product frame.
        const framesBeforeFinal=eligible; last=0;
        if(m.outcome) {
          check(m.outcome.geometry,source);
          const finalSegments=m.outcome.geometry.curves[0].result.value.segments;
          for(const g of snapshots) {
            check(g,source);
            for(const segment of g.curves[0].result.value.segments) {
              if(!finalSegments.some(s=>s.some((p,i)=>p[0]===segment[0][0] && segment.every((q,j)=>s[i+j]?.[0]===q[0] && s[i+j]?.[1]===q[1])))) throw Error('snapshot not immutable verified prefix');
            }
          }
        }
        resolve({...m,arrival,first,framesBeforeFinal,validation,msgs,progress,cancelLatency:cancelAt?performance.now()-cancelAt:null});
      }
    };
    worker.addEventListener('message',listener);
    worker.postMessage({key,snapshot:{rows:[],plot:{curves:[{id:'editor-expression',source}],viewport}},cap,byteCap});
    if(options.cancel) timer=setTimeout(()=>{cancelAt=performance.now();worker.postMessage({type:'cancel',key});},options.cancel);
  });
}
(window as any).pc1={run, fixtures, ranges, contains, clipSegments, acceptsProgress, memory:()=> (performance as any).memory?.usedJSHeapSize};

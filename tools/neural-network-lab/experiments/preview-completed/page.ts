import { mountPlotBoard } from '../../src/plot/board.ts';
import { CompletedGesture,now,assert,bytes } from './controller.ts';
import { observedLane } from './lane.ts';
import { fixtures,sequence,checkCommits } from './fixtures.ts';
const renderer=mountPlotBoard(document.querySelector('#board') as HTMLDivElement);
const style={color:'#ff0000',width:2,opacity:1,line:'solid'} as const;
export const draw=(segments,viewport)=>renderer.render(segments,viewport,style);
export const nextFrame=()=>new Promise<number>(resolve=>requestAnimationFrame(resolve));

export async function warm(controller,fixture) {
  controller.reset(fixture.source,fixture.viewport);
  controller.input(fixture.viewport);await controller.whenFinal();
}
export async function trial(controller,fixture,kind='normal',count=64,capture=true) {
  const historyStart=now();await warm(controller,fixture);const historyWall=now()-historyStart;
  const start=now(),eventStart=controller.events.length,commitStart=controller.commits.length,jobStart=controller.jobs.length;
  const recordStart=controller.lane.records.length,traceStart=controller.lane.trace.length,messageStart=controller.lane.messages.length;
  const previous={...controller.costs},workerCount=controller.lane.workers.length;
  const byteStart={computations:controller.byteComputations,hits:controller.byteHits};
  const inputs=sequence(fixture,kind,count);controller.begin();let lastInput;
  for(const viewport of inputs) {await nextFrame();lastInput=controller.input(viewport);}
  const finish=controller.finish(),final=await controller.whenFinal();
  const ended=now(),commits=controller.commits.slice(commitStart),jobs=controller.jobs.slice(jobStart);
  const records=controller.lane.records.slice(recordStart),events=controller.events.slice(eventStart);
  const costs=Object.fromEntries(Object.entries(controller.costs).map(([key,value])=>[key,value-previous[key]]));
  costs.handler=records.reduce((n,r)=>n+r.handlerEnd-r.receipt,0);
  const work=costs.controller+costs.handler,previews=commits.filter(c=>c.kind==='preview');
  const rebases=previews.filter(c=>c.reason==='rebase'),beyond=rebases.filter(c=>c.outsideHalo>1e-10&&c.addedCoverage>1e-10);
  const deliveries=controller.lane.messages.slice(messageStart).filter(m=>m.data.type==='result').map(m=>m.data);
  const completeStats=deliveries.map(m=>m.geometry?.curves[0]?.result?.value?.stats).filter(Boolean);
  // Reporting only, after final timestamps/work have been captured. A ticket
  // can be superseded before its full Worker result is actually delivered.
  const deliveredById=new Map(deliveries.map(m=>[m.requestId,m]));
  const inputEvents=events.filter(e=>e.event==='input');
  // Independent checks after final: no screenshots or oracle waits in the sequence.
  checkCommits(commits,fixture.source);
  assert(controller.accepted?.metadata.requestId===final.requestId&&controller.accepted.geometry.viewport===controller.base.viewport,'final publication gate');
  return {name:fixture.name,source:fixture.source,kind,mode:controller.mode,count,inputs,historyWall,start,ended,
    lastInput:inputEvents.at(-1).at,finish:finish.at,receipt:final.receipt,commit:final.commit,
    inputReceipt:final.receipt-inputEvents.at(-1).at,inputCommit:final.commit-inputEvents.at(-1).at,
    finishReceipt:final.receipt-finish.at,finishCommit:final.commit-finish.at,
    costs,mainWork:work,workPerInput:work/count,byteAccounting:{computations:controller.byteComputations-byteStart.computations,hits:controller.byteHits-byteStart.hits},
    jobs:jobs.map(w=>({requestId:w.ticket.requestId,target:w.target,status:w.result?.status,
      stats:deliveredById.get(w.ticket.requestId)?.geometry?.curves[0]?.result?.value?.stats,
      payloadBytes:deliveredById.has(w.ticket.requestId)?bytes(deliveredById.get(w.ticket.requestId)):undefined,
      submitted:w.submitted,submitEnd:w.submitEnd,continuation:w.continuation,receipt:controller.lane.receipts.get(w.ticket.requestId)})),
    deliveredJobs:deliveries.length,evaluations:completeStats.reduce((n,s)=>n+s.evaluations,0),
    unknownEvaluations:jobs.filter(w=>!deliveredById.get(w.ticket.requestId)?.geometry?.curves[0]?.result?.value?.stats).length,
    payloadBytes:deliveries.reduce((n,p)=>n+bytes(p),0),maxResident:Math.max(0,...previews.map(c=>c.residentBytes)),
    maxVertices:Math.max(0,...commits.map(c=>c.segments.reduce((n,s)=>n+s.length,0))),
    beyondOrigins:[...new Set(beyond.map(c=>c.origin.requestId))],rebaseCount:rebases.length,
    inputCoverage:previews.filter(c=>c.reason==='input').map(c=>({coverage:c.coverage,baseline:c.baselineLength,outsideHalo:c.outsideHalo,added:c.addedCoverage,scaleRejected:c.scaleRejected})),
    lostBaseline:Math.max(0,...previews.map(c=>c.lostBaseline)),
    commits:capture?commits:commits.map(({segments,baseline,extra,origin,...r})=>({...r,originId:origin?.requestId})),events,workerTrace:controller.lane.trace.slice(traceStart),workerCountBefore:workerCount,workerCountAfter:controller.lane.workers.length,
    maxPending:controller.maxPending,failures:controller.lane.failures,
  };
}

async function series(kind) {
  const lane=observedLane(),controller=new CompletedGesture(lane,'B',draw),rows=[],warmups=[];
  try {
    for(const fixture of fixtures) {
      console.info(`G1 ${kind} ${fixture.name}`);
      for(let repeat=-2;repeat<12;repeat++)for(const [position,mode] of (repeat%2?['G1','B']:['B','G1']).entries()) {
        controller.mode=kind==='null'?'B':mode;
        const row=await trial(controller,fixture,'normal',64,false);
        if(repeat>=0)rows.push({...row,mode,actualMode:controller.mode,repeat,position});
        else warmups.push({name:row.name,source:row.source,count:row.count,mode,actualMode:controller.mode,repeat,position,historyWall:row.historyWall,workerCountBefore:row.workerCountBefore,workerCountAfter:row.workerCountAfter});
        lane.messages.length=0;lane.records.length=0;lane.trace.length=0;lane.receipts.clear();
      }
    }
    return {method:'G1',refinement:'G1-R',kind,rows,warmups,workers:lane.workers.map(({created,ready,terminated})=>({created,ready,terminated})),failures:lane.failures};
  } finally {controller.dispose();}
}
(window as any).completed={CompletedGesture,observedLane,fixtures,sequence,trial,warm,draw,nextFrame,series,renderer};

import { CompletedGesture,assert,now,ranges,length } from './controller.ts';
import { observedLane } from './lane.ts';
import { fixtures,sequence,checkCommits,oracle } from './fixtures.ts';
import { trial,warm,draw,nextFrame } from './page.ts';
import { createDocumentStore } from '../../src/state/index.ts';
import { createPlotSession } from '../../src/plot/session.ts';

async function wait(predicate) {const deadline=now()+10000;while(!predicate()){assert(now()<deadline,'probe timeout');await new Promise(r=>setTimeout(r,0));}}
const make=()=>{const lane=observedLane();return new CompletedGesture(lane,'G1',draw);};
const compact=c=>({phase:c.phase,generation:c.generation,token:c.token?.id,accepted:c.accepted?.metadata.requestId,
  origin:c.origin?.requestId,base:c.base?.requestId,commits:c.commits.length,work:c.work?.ticket.requestId});

async function lifecycle() {
  const results=[],f=fixtures[3],c=make();
  try {
    await warm(c,f);c.begin();c.input(sequence(f)[4]);await nextFrame();
    const old=c.work;assert(old&&!old.done,'finish active job');
    c.input(sequence(f)[40]);const workers=c.lane.workers.length,finish=c.finish(),final=await c.whenFinal();
    assert(c.lane.workers.length===workers&&c.lane.trace.some(t=>t.event==='cancel'&&t.at>=finish.at),'finish cooperative, no restart');
    const after=compact(c);c.complete(old,old.result);assert(JSON.stringify(compact(c))===JSON.stringify(after),'old callback after final');
    results.push({case:'finish-active',workers,finish:finish.at,final:final.commit,oldStatus:old.result.status,events:c.events,workerTrace:c.lane.trace});

    c.begin();c.input(sequence(f)[10]);await nextFrame();const exact=c.work,count=c.jobs.length;
    c.finish();const exactFinal=await c.whenFinal();
    assert(c.jobs.length===count&&exactFinal.requestId===exact.ticket.requestId&&c.lane.workers.length===workers,'finish exact active reused');
    results.push({case:'finish-exact-active',sameTicket:true,noRestart:true});

    // A new token replaces an active old gesture before its completion.
    c.begin();c.input(sequence(f)[0]);await nextFrame();const previous=c.work,previousToken=c.token;
    c.begin();c.input(sequence(f)[30]);await nextFrame();assert(c.token!==previousToken,'new token');
    c.finish();await c.whenFinal();const afterNew=compact(c);
    c.complete(previous,previous.result);assert(JSON.stringify(compact(c))===JSON.stringify(afterNew),'new gesture stale completion');
    results.push({case:'new-gesture-before-completion',oldStatus:previous.result.status,accepted:c.accepted.metadata.requestId});

    // Same viewport is insufficient when a new gesture owns the finish. No
    // new input is needed to revoke the previous gesture's active work.
    c.begin();c.input(sequence(f)[15]);await nextFrame();const oldOwnerWork=c.work,beforeWorkers=c.lane.workers.length;
    c.begin();c.finish();const noInputFinal=await c.whenFinal();
    assert(noInputFinal.requestId!==oldOwnerWork.ticket.requestId&&oldOwnerWork.result.status==='superseded','new owner finish without input');
    assert(c.lane.workers.length===beforeWorkers,'no-input finish no cold restart');
    results.push({case:'new-gesture-no-input-finish',oldStatus:oldOwnerWork.result.status,newTicket:true,noRestart:true});
  } finally {c.dispose();}

  for(const change of ['source','math','input','epoch','extent','rollback','restart','dispose']) {
    const c=make();
    try {
      await warm(c,f);c.begin();c.input(sequence(f)[2]);await nextFrame();const old=c.work;
      const versions={...c.versions};
      if(change==='dispose')c.dispose();
      else {
        c.replace(change==='source'?'x^2':f.source,change==='extent'?{...f.viewport,width:600}:f.viewport,
          change==='math'?{mathRevision:versions.mathRevision+1}:change==='input'?{inputRevision:versions.inputRevision+1}:change==='epoch'?{documentEpoch:versions.documentEpoch+1}:{});
        // Same source/extent/versions A again must still be fenced by generation.
        c.replace(f.source,f.viewport,versions);c.input(f.viewport);await c.whenFinal();
      }
      await Promise.resolve();const after=compact(c);c.complete(old,old.result);
      assert(JSON.stringify(compact(c))===JSON.stringify(after),'ABA callback '+change);
      assert(!c.origin&&!c.token,'fenced visual ownership '+change);
      results.push({case:change,oldStatus:old.result.status,staleRejected:true});
    } finally {c.dispose();}
  }

  // Rebase first, then cancel/rollback; the old origin must not be resurrected.
  const rebased=make();
  try {
    await warm(rebased,fixtures[0]);rebased.begin();rebased.input(sequence(fixtures[0])[20]);
    await wait(()=>!!rebased.origin);const origin=rebased.origin,work=rebased.jobs.at(-1);
    rebased.fence('rollback-after-rebase');const after=compact(rebased);
    rebased.complete(work,work.result);assert(JSON.stringify(compact(rebased))===JSON.stringify(after)&&!rebased.base&&!rebased.origin,'cancel after rebase');
    results.push({case:'cancel-after-rebase',originId:origin.requestId,cleared:true});
  } finally {rebased.dispose();}

  // Publication is settled synchronously; consumer continuation is still queued.
  for(const action of ['cancel','new-gesture']) {
    const c=make();
    try {
      await warm(c,fixtures[0]);c.begin();let fired=false;
      const off=c.lane.scheduler.subscribe(()=>{
        if(!fired&&c.lane.scheduler.getSnapshot().phase==='current') {
          fired=true;if(action==='cancel')c.fence('settled cancel');else c.begin();
        }
      });
      c.input(sequence(fixtures[0])[30]);await wait(()=>fired);await Promise.resolve();off();
      assert(!c.origin&&!c.accepted,'settled callback '+action);
      results.push({case:'settled-'+action,rejected:true});
    } finally {c.dispose();}
  }

  const replay=make();
  try {
    await warm(replay,fixtures[0]);const message=replay.lane.messages.findLast(m=>m.data.type==='result');
    const after=compact(replay),publication=replay.accepted;
    replay.lane.replay(message);replay.lane.replay(message,{...message.data,sessionId:'old-session'});
    assert(replay.accepted===publication&&JSON.stringify(compact(replay))===JSON.stringify(after),'duplicate/stale message');
    replay.replace(fixtures[0].source,fixtures[0].viewport);const cleared=compact(replay);
    replay.lane.replay(message);assert(JSON.stringify(compact(replay))===JSON.stringify(cleared),'queued removed listener');
    results.push({case:'real-delivery-duplicate/stale/removed-listener',rejected:true});
  } finally {replay.dispose();}

  const faulted=make();
  try {
    await warm(faulted,f);faulted.begin();faulted.input(sequence(f)[20]);await nextFrame();faulted.lane.fault();await Promise.resolve();
    assert(faulted.failure&&!faulted.origin&&!faulted.base&&!faulted.accepted&&!faulted.token,'recovery fence');
    assert(faulted.lane.failures.length,'observed recovery');
    await warm(faulted,f);assert(faulted.accepted,'explicit recovery final');
    results.push({case:'error/recovery',fenced:true,recovered:true});
  } finally {faulted.dispose();}
  return results;
}

// SVG geometry is read only in functional probes, never in measured callbacks.
function svgGeometry() {
  return [...document.querySelectorAll('#board path')].filter(p=>getComputedStyle(p).stroke==='rgb(255, 0, 0)')
    .map(p=>p.getAttribute('d'));
}
async function farFrame(c) {
  await warm(c,fixtures[0]);c.begin();
  for(const v of sequence(fixtures[0])) {
    await nextFrame();c.input(v);
    const row=c.displayed;
    if(row.baselineLength===0&&row.outsideHalo>1&&row.addedCoverage>1) {
      oracle(row.extra,row.viewport,fixtures[0].source,row.origin.gaps);
      assert(svgGeometry().length>0,'actual renderer far paths');return row;
    }
  }
  throw Error('no far-origin frame with zero B');
}
async function finishingRetention() {
  const c=make();let off;
  const count=()=>{
    const s=c.lane.scheduler.getSnapshot(),publication=s.phase==='current'?s.publication:s.previous;
    const origins=[c.base,c.origin,c.finishing?.origin].filter(Boolean).map(o=>o.segments);
    const result=publication?.geometry?.curves[0]?.result;if(result?.ok)origins.push(result.value.segments);
    return new Set(origins).size;
  };
  try {
    const row=await farFrame(c);if(!c.work)await nextFrame();
    assert(c.work&&!c.work.done,'retention active work');
    c.input({...row.viewport,xMin:row.viewport.xMin+.05,xMax:row.viewport.xMax+.05,yMin:row.viewport.yMin+.05,yMax:row.viewport.yMax+.05});
    assert(c.work.target!==c.latest,'settled older target with pending latest');
    let observed,held,paths,afterContinuation;
    off=c.lane.scheduler.subscribe(()=>{
      if(observed===undefined&&c.lane.scheduler.getSnapshot().phase==='current') {
        observed=true;c.finish();held=c.finishing;paths=svgGeometry();
        queueMicrotask(()=>{afterContinuation=count();});
      }
    });
    await wait(()=>afterContinuation!==undefined);off();off=undefined;
    assert(afterContinuation<=2,'finishing retained bases after settled old continuation: '+afterContinuation);
    assert(c.finishing===held&&JSON.stringify(svgGeometry())===JSON.stringify(paths),'retention fix preserves live snapshot');
    await c.whenFinal();assert(!c.finishing&&!c.origin,'retention final cleanup');
    return {case:'settled-far-retention',retainedBases:afterContinuation,static:true,released:true};
  } finally {off?.();c.dispose();}
}

async function finishingChecks() {
  const results=[];
  const c=make();
  try {
    const before=await farFrame(c),svg=svgGeometry(),count=c.commits.length,costs={...c.costs},computations=c.byteComputations;
    const old=c.work,frameGeneration=c.frameGeneration,finish=c.finish(),snapshot=c.finishing;
    const submittedCount=c.jobs.length;c.onFrame(frameGeneration,now());assert(c.jobs.length===submittedCount,'queued frame after finish rejected');
    const stale=c.lane.messages.find(m=>m.data.type==='result');c.lane.replay(stale);c.lane.replay(stale,{...stale.data,sessionId:'old-session'});
    assert(snapshot.segments===before.segments&&snapshot.viewport===before.viewport&&!snapshot.origin&&!c.origin&&!c.token&&!c.accepted,'static visual-only finish');
    assert(c.commits.length===count&&JSON.stringify(svgGeometry())===JSON.stringify(svg),'finish preserves actual renderer geometry');
    assert(c.costs.clipping===costs.clipping&&c.costs.renderer===costs.renderer&&c.byteComputations===computations,'finish no visual/accounting traversal');
    const finishEvents=c.events.filter(e=>e.at>=finish.at),submit=finishEvents.findIndex(e=>e.event==='submit'),held=finishEvents.findIndex(e=>e.event==='finish-snapshot');
    assert(submit>=0&&submit<held,'latest submit before optional visual work');
    assert(c.lane.trace.some(e=>e.event==='cancel'&&e.at>=finish.at),'real cooperative cancel');
    const originEvents=c.events.filter(e=>e.event==='origin').length;
    const observationErrors=[];const off=c.lane.scheduler.subscribe(()=>{
      if(c.finishing!==snapshot||JSON.stringify(svgGeometry())!==JSON.stringify(svg))observationErrors.push('snapshot changed before final');
    });
    // Already processed/duplicate/old-owned callbacks cannot mutate the snapshot.
    if(old?.processed)c.complete(old,old.result);
    const final=await c.whenFinal();off();assert(!observationErrors.length,'snapshot unchanged through receive before final');
    assert(!c.finishing&&!c.origin&&c.displayed.kind==='final'&&c.displayed.segments===c.base.segments,'final atomic swap/release');
    assert(c.events.filter(e=>e.event==='origin').length===originEvents,'no rebase after finish');
    results.push({case:'far-zero-B-finish-order-snapshot-final',coverage:before.coverage,baseline:before.baselineLength,
      svgPaths:svg.length,finishEvents,final:final.commit,stableThroughDelivery:true,released:true,byteComputations:c.byteComputations,byteHits:c.byteHits});
    (window as any).completed.finishingPaint={...before};
  } finally {c.dispose();}

  for(const action of ['ordinary-input','new-gesture','source-ABA','extent-ABA','rollback','restart','dispose','invalid-data','error/recovery']) {
    const c=make();
    try {
      await farFrame(c);c.finish();const old=c.work,snapshot=c.finishing;assert(snapshot,'finishing snapshot exists');
      if(action==='ordinary-input'||action==='new-gesture') {
        if(action==='new-gesture')c.begin();
        c.input(sequence(fixtures[0])[60]);assert(!c.finishing&&!c.origin,'new activity revokes snapshot');
        if(action==='new-gesture')c.finish();
        const final=await c.whenFinal();assert(final.serial===c.latest.serial,'latest final after new activity');
        assert(old.result.status==='superseded','old finishing ticket superseded');
      } else if(action.endsWith('ABA')) {
        const versions={...c.versions};
        c.replace(action==='source-ABA'?'x^2':c.source,action==='extent-ABA'?{...c.initial,width:600}:c.initial);
        c.replace(fixtures[0].source,fixtures[0].viewport,versions);c.input(fixtures[0].viewport);await c.whenFinal();
      } else if(action==='dispose')c.dispose();
      else if(action==='invalid-data') {let threw=false;try{c.input({...c.initial,xMax:NaN});}catch{threw=true;}assert(threw,'invalid data fence');}
      else if(action==='error/recovery') {c.lane.fault();await Promise.resolve();assert(c.failure,'recovery observed');}
      else c.fence(action);
      await Promise.resolve();const after=compact(c),svg=svgGeometry();c.complete(old,old.result);
      assert(!c.finishing&&!c.origin&&JSON.stringify(compact(c))===JSON.stringify(after)&&JSON.stringify(svgGeometry())===JSON.stringify(svg),'finishing revoked '+action);
      if(!['ordinary-input','new-gesture','source-ABA','extent-ABA'].includes(action))assert(!c.displayed&&!c.base&&!c.accepted,'all active visual references released '+action);
      results.push({case:action,revoked:true,staleRejected:true});
    } finally {c.dispose();}
  }

  // A real settled old publication invokes finish before its queued consumer.
  const settled=make();
  try {
    await warm(settled,fixtures[0]);settled.begin();let fired=false;
    const off=settled.lane.scheduler.subscribe(()=>{
      if(!fired&&settled.lane.scheduler.getSnapshot().phase==='current') {
        fired=true;settled.input(sequence(fixtures[0])[60]);settled.finish();
      }
    });
    settled.input(sequence(fixtures[0])[30]);await wait(()=>fired);off();
    const final=await settled.whenFinal();
    assert(!settled.events.some(e=>e.event==='origin')&&!settled.finishing&&final.serial===settled.latest.serial,'settled callback finish fence');
    results.push({case:'settled-before-finish-continuation',staleRejected:true});
  } finally {settled.dispose();}

  // Empty final clears snapshot references without changing source/extent.
  const empty=make();
  try {
    const f={name:'line',source:'x-12',viewport:{xMin:2,xMax:14,yMin:-12,yMax:4,width:800,height:600}};
    await warm(empty,f);empty.begin();const v={...f.viewport,xMin:30,xMax:42,yMin:10,yMax:30};
    empty.input(v);await wait(()=>!!empty.origin);
    empty.input({...v,yMin:31,yMax:51});
    // A genuine empty viewport final must clear every snapshot reference.
    empty.finish();await empty.whenFinal();
    assert(!empty.base.segments.length&&!empty.finishing&&!empty.origin&&svgGeometry().length===0,'empty full swap/release');
    results.push({case:'empty-final-release',empty:true,released:true});
    const immutable=empty.base,computed=empty.byteComputations;for(let i=0;i<100;i++)empty.immutableBytes(immutable);
    assert(empty.byteComputations===computed,'unchanged immutable object never reserialized');
    results.push({case:'immutable-byte-reuse',hits:100,computations:0});
  } finally {empty.dispose();}
  results.push(await finishingRetention());
  return results;
}

async function special() {
  const c=make(),rows=[];
  try {
    for(const kind of ['jump','fast','scale'])rows.push(await trial(c,fixtures[0],kind,24));
    assert(rows[0].beyondOrigins.length>=1,'large jump eventually rebases');
    assert(rows[2].commits.some(r=>r.scaleRejected),'insufficient scales');
    const partial=fixtures[2];await warm(c,partial);assert(c.base.gaps.length>0,'partial gaps');
    const partialInitial={status:c.base.status,gaps:c.base.gaps};
    c.begin();c.input({...partial.viewport,xMin:-.9,xMax:1.1});await nextFrame();c.finish();await c.whenFinal();
    assert(c.base.status!=='sampled'&&c.base.gaps.length&&c.accepted&&!c.origin,'partial final gates');
    oracle(c.base.segments,c.base.viewport,partial.source,c.base.gaps);
    const partialFinal={status:c.base.status,gaps:c.base.gaps,accepted:true};
    const domain={name:'sqrt',source:'\\sqrt{x}',viewport:{xMin:-2,xMax:2,yMin:-1,yMax:2,width:800,height:600}};
    await warm(c,domain);const domainInitial={status:c.base.status,gaps:c.base.gaps};
    assert(domainInitial.gaps.some(g=>g.reason==='domain'),'domain gaps');oracle(c.base.segments,c.base.viewport,domain.source,c.base.gaps);
    c.begin();for(let i=0;i<12;i++){await nextFrame();c.input({...domain.viewport,xMin:-2+i*.02,xMax:2+i*.02});}
    c.finish();await c.whenFinal();checkCommits(c.commits,domain.source);
    assert(c.base.gaps.some(g=>g.reason==='domain')&&c.accepted&&!c.origin,'domain final gates');
    const empty={name:'empty',source:'1/x',viewport:{xMin:2,xMax:14,yMin:-12,yMax:-4,width:800,height:600}};
    const emptyRow=await trial(c,empty,'normal',12);assert(!c.base.segments.length&&c.accepted&&!c.origin,'empty final swap');
    return {rows,partialInitial,partialFinal,domainInitial,empty:{coverage:length(ranges(c.base.segments)),gaps:c.base.gaps},emptyRow};
  } finally {c.dispose();}
}

async function isolation() {
  const lane=observedLane(),store=createDocumentStore();store.setExpressionSource('x-12');let display;
  const session=createPlotSession(store,lane.scheduler,state=>display=state,undefined,{readExtent:()=>({width:800,height:600})});session.resize(800,600);
  const c=make();
  try {
    await wait(()=>display?.phase==='ready');const state=store.getSnapshot(),publication=lane.scheduler.getSnapshot(),fit=session.canFitCurve();
    await trial(c,fixtures[0],'normal',24);
    assert(store.getSnapshot()===state&&lane.scheduler.getSnapshot()===publication&&session.canFitCurve()===fit,'G1 store/publication/Fit isolation');
    assert(!JSON.stringify(state.document).includes('segments'),'document serialization');
    store.dispatch({type:'set-viewport',viewport:{xMin:3,xMax:15,yMin:-12,yMax:4}});
    assert(!session.canFitCurve()&&!session.canFitPoint({width:800,height:600}),'waiting Fit fence');
    await wait(()=>display.phase==='ready');
    let displays=0;const off=store.subscribe(()=>displays++);
    const gesture=session.viewportGestures.begin(()=>{});assert(gesture,'production gesture');
    session.viewportGestures.preview(gesture,{xMin:4,xMax:16,yMin:-12,yMax:4});
    const beforeFinish=display,requests=lane.trace.filter(e=>e.event==='evaluate').length;
    session.viewportGestures.finish(gesture);off();
    assert(display===beforeFinish&&lane.trace.filter(e=>e.event==='evaluate').length===requests,'production finish no render/resubmit same key');
    return {productionFinishNoRenderOrSubmit:true,storeHistoryIdentity:true,publicationIdentity:true,fitIdentity:true,waitingFitDisabled:true,documentSerialization:true,exportScope:'document only; product export absent'};
  } finally {c.dispose();session.dispose();}
}

async function functional() {
  const lane=observedLane(),c=new CompletedGesture(lane,'B',draw),rows=[];
  try {
    for(const fixture of fixtures)for(const mode of ['B','G1']) {
      console.info(`G1 functional ${fixture.name}/${mode}`);c.mode=mode;
      const row=await trial(c,fixture);if(mode==='G1')assert(row.beyondOrigins.length>=2,'two successive far origins '+fixture.name);
      rows.push(row);
    }
    (window as any).completed.paintRow=rows.find(r=>r.name==='line'&&r.mode==='G1');
    return {rows,lifecycle:await lifecycle(),finishing:await finishingChecks(),special:await special(),isolation:await isolation(),
      workers:lane.workers.map(({created,ready,terminated})=>({created,ready,terminated}))};
  } finally {c.dispose();}
}
(window as any).completed.functional=functional;
(window as any).completed.lifecycle=lifecycle;
(window as any).completed.checks=async()=>({lifecycle:await lifecycle(),finishing:await finishingChecks(),special:await special(),isolation:await isolation()});

(window as any).completed.retention=finishingRetention;

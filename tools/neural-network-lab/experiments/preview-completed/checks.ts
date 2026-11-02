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
    return {storeHistoryIdentity:true,publicationIdentity:true,fitIdentity:true,waitingFitDisabled:true,documentSerialization:true,exportScope:'document only; product export absent'};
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
    return {rows,lifecycle:await lifecycle(),special:await special(),isolation:await isolation(),
      workers:lane.workers.map(({created,ready,terminated})=>({created,ready,terminated}))};
  } finally {c.dispose();}
}
(window as any).completed.functional=functional;
(window as any).completed.lifecycle=lifecycle;
(window as any).completed.checks=async()=>({lifecycle:await lifecycle(),special:await special(),isolation:await isolation()});

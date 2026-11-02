import { CompletedGesture, now, ranges, length } from '../controller.ts';
import type { PreviewOrigin, PlotPreview } from '../../../src/plot/preview.ts';
import type { PlotViewport } from '../../../src/plot/sampling/contract.ts';
import type { DocumentVersions } from '../../../src/workers/protocol.ts';
import { currentMode, emit, notify, register, detailed } from './registry.ts';
import { samplingPlan } from './overscan.ts';
import type { SamplingPlan } from './overscan.ts';

type Provenance = PreviewOrigin & { readonly generation: number; readonly owner?: number;
  readonly compatibility: string; readonly versions: DocumentVersions; readonly baseline?: PreviewOrigin;
  readonly displayTarget: PlotViewport; readonly samplingViewport: PlotViewport; readonly samplingPlan?: SamplingPlan;
  readonly policy: 'G1-R/production-default/0.5' | 'centered-spans/equal-px-world/production-default/0.5' };
function sampled(segments) {
  let remaining=512;const total=segments.reduce((n,s)=>n+s.length,0);
  return { segments:segments.map(s=>{const out=s.slice(0,remaining);remaining-=out.length;return out;}).filter(s=>s.length),
    vertices:total,truncated:total>512 };
}

// Same post-reference-fix G1-R state machine. UI acceptance stays in the
// unmodified production accept()/currentCurve()/currentPoint() guards.
export function createPilotPolicy({store,scheduler,target,show,accept,retry,readDisplay,isLocked}) {
  let token, disposed=false, supported, latestAccept,hadInput=false,pendingAtBegin=false,baseline: PlotPreview|undefined;
  let originalViewport: PlotViewport|undefined;
  class UIController extends CompletedGesture {
    planForDispatch: SamplingPlan;
    samplingViewport(target,reason) {
      const mode=currentMode(),factor=this.phase==='gesture-active'&&reason!=='finish-latest'
        ? mode==='G2×2'?2:mode==='G2×3'?3:1 : 1;
      this.planForDispatch=samplingPlan(target.viewport,factor);
      return this.planForDispatch.samplingViewport;
    }
    event(event, extra={}) {
      const row={event,at:now(),phase:this.phase,generation:this.generation,token:this.token?.id,...extra};
      const {viewport,...metadata}=extra as any;
      emit('policy-'+event,{...row,viewport, ...metadata});return row;
    }
    originOf(work,publication) {
      return Object.freeze({...super.originOf(work,publication),versions:Object.freeze({...work.target.versions}),
        displayTarget:work.target.viewport,samplingViewport:work.samplingViewport,samplingPlan:work.samplingPlan});
    }
    // The experiment QA history is replaced with the existing bounded recorder.
    // Only current work/base/origin/derived references remain in this consumer.
    dispatch(...args) {
      const previous=this.work;super.dispatch(...args);this.jobs.length=0;
      if(this.work&&this.work!==previous) {
        this.work.samplingPlan=this.planForDispatch;
        emit('sampling-job',{requestId:this.work.ticket.requestId,displayTarget:this.work.target.viewport,plan:this.planForDispatch});
      }
    }
    render(segments,viewport,kind,extra={}) {
      const row=super.render(segments,viewport,kind,extra);this.commits.length=0;
      if(kind==='final'&&latestAccept?.serial===this.latest?.serial)latestAccept.accept(this.accepted);
      return row;
    }
    preview(reason) {
      const row=super.preview(reason);if(!row)return row;
      publish(row);return row;
    }
    fence(reason) { release(reason); }
  }
  const c=new UIController({scheduler,workers:{length:undefined},receipts:new Map()},'G1',()=>{});c.detailed=detailed;
  function release(reason) {
    c.generation++;c.cancelFrame();c.token=undefined;c.phase='fenced';
    c.work=c.pending=c.latest=c.base=c.origin=c.finishing=c.displayed=c.accepted=undefined;
    latestAccept=undefined;baseline=undefined;supported=undefined;originalViewport=undefined;hadInput=pendingAtBegin=false;
    emit('policy-fence',{reason,generation:c.generation});
  }
  function origin(row): Provenance {
    const o=row.origin??row.provenance??c.base;
    return Object.freeze({key:JSON.stringify([o?.sessionId,o?.requestId,o?.viewport]),source:target().source,
      viewport:o?.viewport??row.viewport,requestId:o?.requestId??c.base?.requestId??'B',sessionId:o?.sessionId??c.base?.sessionId??'',
      generation:c.generation,owner:token?.generation,compatibility:target().compatibility,
      versions:Object.freeze({...o?.versions}),baseline:baseline&&Object.freeze({...baseline.origin,partial:baseline.kind==='curve'&&baseline.partial}),
      displayTarget:o?.displayTarget??o?.viewport??row.viewport,samplingViewport:o?.samplingViewport??o?.viewport??row.viewport,
      samplingPlan:o?.samplingPlan,policy:o?.samplingPlan?.requestedFactor>1?'centered-spans/equal-px-world/production-default/0.5':'G1-R/production-default/0.5'});
  }
  function publish(row) {
    const current=target();
    if(disposed||!c.latest||c.latest.compatibility!==c.compatibility(current.viewport))return;
    const preview: PlotPreview=Object.freeze({kind:'curve',segments:row.segments,
      gaps:row.origin?.gaps??(baseline?.kind==='curve'?baseline.gaps:[]),diagnostics:[],
      partial:(baseline?.kind==='curve'&&baseline.partial)||!!row.origin&&row.origin.status!=='sampled',origin:origin(row)});
    show({phase:'waiting',viewport:row.viewport,preview,message:'Обчислення графіка… Показано попередню геометрію; нові ділянки ще не побудовано.'+(preview.partial?' Попередню криву побудовано частково: неуточнені ділянки або вичерпано бюджет.':'')+(row.scaleRejected?' Масштаб уточнюється.':'')});
    if(detailed)emit('derived',{reason:row.reason,phase:c.phase,serial:row.serial,viewport:row.viewport,
      origin:preview.origin,coverage:row.coverage,baseline:row.baselineLength,added:row.addedCoverage,
      outsideHalo:row.outsideHalo,scaleRejected:row.scaleRejected,lostBaseline:row.lostBaseline,
      retainedBases:row.retainedBases,residentBytes:row.residentBytes,derivedBytes:JSON.stringify(row.segments).length*2,geometry:sampled(row.segments)});
  }
  function prepare() {
    const current=target();
    if(!baseline||baseline.kind!=='curve'||supported!==current.compatibility)return false;
    // Reuse begin's owner fence for a new gesture before the old final,
    // including a click with no new viewport input. Keep latest/foreign work:
    // finish must issue a fresh ticket rather than strand the waiting frame.
    pendingAtBegin=!!c.work||c.phase==='finishing';hadInput=false;
    if(c.latest&&c.latest.compatibility===c.compatibility(current.viewport)) {
      c.initial=current.viewport;c.begin();return true;
    }
    c.reset(current.source,current.viewport,current.versions);c.versions={...current.versions};
    const b=baseline;
    c.base=Object.freeze({source:b.origin.source,viewport:b.origin.viewport,requestId:b.origin.requestId,sessionId:b.origin.sessionId,
      generation:c.generation,compatibility:c.compatibility(current.viewport),segments:b.segments,gaps:b.gaps,
      status:b.partial?'budget-exhausted':'sampled',versions:(b.origin as any).versions});
    originalViewport=current.viewport;c.initial=originalViewport;c.begin();return true;
  }
  const policy={
    canSwitch:()=>!token&&!store.getSnapshot().history.transactionActive,
    switchMode() {const before=store.getSnapshot();release('mode-change');retry();return {before,after:store.getSnapshot()};},
    armed(next) {token=next;if(currentMode()!=='B')prepare();emit('gesture-begin',{owner:next.generation});notify();},
    finish(next) {
      if(token!==next)return;token=undefined;
      const owner=c.token,certificate={owner:next,generation:c.generation,latest:c.latest,controllerOwner:owner};
      if(c.token&&c.latest&&(hadInput||pendingAtBegin)) {
        const before=c.displayed,prior=readDisplay();
        c.finish();
        if(c.work)c.work.finalCoordinatorOwner=next.generation;
        const segments=before?.segments??(prior?.preview?.kind==='curve'?prior.preview.segments:[]);
        if(detailed)emit('finishing',{viewport:before?.viewport??prior?.viewport,coverage:before?.coverage??length(ranges(segments)),geometry:sampled(segments),
          originId:c.finishing?.originId,retainedFullOrigin:!!c.finishing?.origin});
      } else {c.token=undefined;c.cancelFrame();c.phase='ordinary';}
      emit('gesture-finish',{owner:next.generation});notify();return certificate;
    },
    cancelled(next,reason='cancel') {if(token!==next)return;token=undefined;release(reason);notify();},
    finishOutcome(certificate,committed) {
      const current=target();
      // A false return is ambiguous. Only an observed coordinator commit can
      // preserve final authority; cancel/rollback is never inferred from bounds.
      if(committed&&certificate&&certificate.generation===c.generation
        &&certificate.latest===c.latest&&!disposed&&!isLocked()&&!store.isNotifying()
        &&!store.getSnapshot().history.transactionActive&&supported===current.compatibility
        &&(!c.latest||JSON.stringify(c.latest.viewport)===JSON.stringify(current.viewport)
          &&JSON.stringify(c.latest.versions)===JSON.stringify(current.versions))
        &&(!c.work||c.work.finalCoordinatorOwner===certificate.owner.generation)) {
        emit('committed-finish',{owner:certificate.owner.generation,generation:c.generation});return;
      }
      release('finish-rollback');
    },
    fence(reason) {release(reason);},
    accepted(p,current,value) {
      if('kind' in value){baseline=undefined;supported=undefined;return;}
      baseline=Object.freeze({kind:'curve',origin:Object.freeze({key:current.key,source:current.source,viewport:current.viewport,
        requestId:p.metadata.requestId,sessionId:p.sessionId,versions:Object.freeze({...current.versions})}),segments:value.segments,gaps:value.gaps,diagnostics:value.diagnostics,partial:value.status!=='sampled'});
      supported=current.compatibility;
      emit('accepted',{requestId:p.metadata.requestId,viewport:current.viewport,source:current.source,status:value.status,
        ...(detailed?{gaps:value.gaps,geometry:sampled(value.segments)}:{})});
    },
    input(current,generation) {
      if(disposed||currentMode()==='B'||!token||supported!==current.compatibility||baseline?.kind!=='curve') {
        if(c.finishing||c.latest){release('ordinary-input');}
        return false;
      }
      if(!c.token&&!prepare())return false;
      hadInput=true;const next=c.input(current.viewport,current.versions);
      latestAccept={serial:next.serial,accept:p=>accept(p,current.key,generation)};
      return true;
    },
    baseline() { return baseline?.kind==='curve'?{segments:baseline.segments,viewport:baseline.origin.viewport}:undefined; },
    snapshot() {return {mode:currentMode(),active:!!token,phase:c.phase,source:target().source,
      origin:c.origin?.requestId,finishing:c.phase==='finishing',fullFinishingOrigin:!!c.finishing?.origin,
      work:c.work?.ticket.requestId,workOwner:c.work?.owner?.id,finalOwner:c.work?.finalOwner?.id,finalCoordinatorOwner:c.work?.finalCoordinatorOwner,pending:c.pending?.serial,generation:c.generation,base:c.base?.requestId,costs:{...c.costs},
      derivedVertices:c.displayed?.segments.reduce((n,s)=>n+s.length,0)??0,
      detailed,retainedBases:new Set([c.base?.segments,c.origin?.segments,baseline?.kind==='curve'?baseline.segments:undefined,((scheduler.getSnapshot().phase==='current'?scheduler.getSnapshot().publication:scheduler.getSnapshot().previous)?.geometry?.curves[0]?.result as any)?.value?.segments].filter(Boolean)).size,events:c.events.length,jobs:c.jobs.length,commits:c.commits.length};},
    dispose() {disposed=true;token=undefined;release('dispose');c.unsubscribe();unstore();unregister();},
  };
  const unregister=register(policy),unstore=store.subscribe(notify);return policy;
}

export function pilotStore(store,outcome) {
  return {...store,
    commitTransaction() {const changed=store.commitTransaction();outcome('commit');return changed;},
    cancelTransaction() {outcome('rollback');return store.cancelTransaction();},
  };
}

export function pilotGestures(inner,policy,outcome) {
  let closing;
  const cleanup=(token,fn)=>()=>{if(closing!==token())policy().cancelled(token(),'coordinator-revoke');fn();};
  return {...inner,
    reserve(fn) {let token;token=inner.reserve(cleanup(()=>token,fn));if(token)policy().armed(token);return token;},
    begin(fn) {let token;token=inner.begin(cleanup(()=>token,fn));if(token)policy().armed(token);return token;},
    finish(token) {
      if(!inner.owned(token))return inner.finish(token);
      closing=token;const certificate=policy().finish(token);outcome.current=undefined;
      try {const result=inner.finish(token);policy().finishOutcome(certificate,outcome.current==='commit');return result;}
      catch(error){policy().fence('finish-error');throw error;}
      finally {closing=undefined;outcome.current=undefined;}
    },
    cancel(token) {return inner.cancel(token);},
  };
}

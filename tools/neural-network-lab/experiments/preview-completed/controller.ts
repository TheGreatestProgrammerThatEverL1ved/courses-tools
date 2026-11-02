import { clipSegments } from '../../src/plot/clip.ts';
import { isViewport } from '../../src/plot/sampling/contract.ts';

export const now = () => performance.now();
export const assert = (ok, message) => { if (!ok) throw Error(message); };
export const bytes = value => JSON.stringify(value).length * 2;
export function ranges(segments) {
  const out=[];
  for(const [a,b] of segments.filter(s=>s.length>1).map(s=>[s[0][0],s.at(-1)[0]]).sort((a,b)=>a[0]-b[0])) {
    const last=out.at(-1);if(last&&a<=last[1])last[1]=Math.max(last[1],b);else out.push([a,b]);
  }
  return out;
}
export const length = rs => rs.reduce((n,[a,b])=>n+b-a,0);
export const intersect = (a,b) => a.reduce((n,[l,r])=>n+b.reduce((s,[x,y])=>s+Math.max(0,Math.min(r,y)-Math.max(l,x)),0),0);
const scales = v => [v.width/(v.xMax-v.xMin),v.height/(v.yMax-v.yMin)];
const equal = (a,b) => JSON.stringify(a)===JSON.stringify(b);

export class CompletedGesture {
  detailed=true;
  generation=0; tokenSequence=0; serial=0; phase='ordinary'; token;
  source=''; versions={documentEpoch:1,mathRevision:1,inputRevision:0,viewportRevision:0};
  latest; pending; work; frame; frameGeneration=0; base; origin; accepted; initial; displayed; finishing;
  byteSizes=new WeakMap(); byteComputations=0; byteHits=0;
  jobs=[]; commits=[]; events=[]; waiters=[]; failure; disposed=false;
  costs={controller:0,submit:0,handler:0,clipping:0,renderer:0,accounting:0}; maxPending=0;
  constructor(public lane,public mode,public draw) {
    // Full callback spans, including bookkeeping. Nested calls count once;
    // receipt handlers are separate, before Promise continuations.
    let depth=0;
    for(const name of ['begin','input','onFrame','dispatch','complete','finish']) {
      const operation=this[name].bind(this);
      this[name]=(...args)=>{const start=now(),root=depth++===0;
        try{return operation(...args);}finally{depth--;if(root)this.costs.controller+=now()-start;}};
    }
    this.unsubscribe=lane.scheduler.subscribe(()=>{
      const state=lane.scheduler.getSnapshot();
      if(state.phase==='error'||(state.phase==='waiting'&&state.recovery)) {
        this.failure=state.failure??state.recovery;
        this.fence('error/recovery');
        this.rejectWaiters(Error('scheduler '+this.failure.code));
      }
    });
  }
  event(event,extra={}) {const row={event,at:now(),phase:this.phase,generation:this.generation,token:this.token?.id,...extra};this.events.push(row);return row;}
  immutableBytes(value) {
    if(this.byteSizes.has(value)){this.byteHits++;return this.byteSizes.get(value);}
    assert(Object.isFrozen(value),'account only immutable objects');
    const size=bytes(value);this.byteSizes.set(value,size);this.byteComputations++;return size;
  }
  compatibility(v) {return JSON.stringify([this.source,this.versions.documentEpoch,this.versions.mathRevision,this.versions.inputRevision,v.width,v.height,'production-default/0.5']);}
  cancelFrame() {this.frameGeneration++;if(this.frame!==undefined)cancelAnimationFrame(this.frame);this.frame=undefined;}
  reset(source,viewport,versions={}) {
    assert(!this.work||this.work.done,'trial reset requires settled main work');
    this.generation++;this.token=undefined;this.phase='ordinary';this.cancelFrame();
    this.source=source;this.versions={...this.versions,...versions};this.versions.mathRevision++;
    this.work=this.pending=this.latest=this.base=this.origin=this.accepted=this.displayed=this.finishing=undefined;
    this.byteSizes=new WeakMap();this.byteComputations=this.byteHits=0;
    this.jobs=[];this.commits=[];this.events=[];
    this.initial=viewport;this.failure=undefined;
    this.event('reset',{source,viewport});
  }
  begin() {
    assert(!this.disposed&&!this.failure,'begin unavailable');
    this.token=Object.freeze({id:++this.tokenSequence,generation:this.generation});
    this.phase='gesture-active';this.origin=this.finishing=this.displayed=undefined;this.accepted=undefined;
    this.event('begin');return this.token;
  }
  input(viewport, versions?) {
    assert(!this.disposed&&!this.failure,'input unavailable');
    if(!isViewport(viewport)) {this.fence('invalid viewport');throw Error('invalid viewport');}
    if(this.latest&&(viewport.width!==this.latest.viewport.width||viewport.height!==this.latest.viewport.height)) {
      this.fence('extent');throw Error('extent requires replace');
    }
    const at=now();this.accepted=this.finishing=undefined;
    this.versions=versions?{...versions}:{...this.versions,viewportRevision:this.versions.viewportRevision+1};
    if(this.phase==='finishing')this.phase='ordinary';
    const target=Object.freeze({serial:++this.serial,viewport,source:this.source,generation:this.generation,
      versions:{...this.versions},compatibility:this.compatibility(viewport)});
    this.latest=this.pending=target;this.maxPending=Math.max(this.maxPending,1);
    this.event('input',{at,serial:target.serial,viewport});
    this.preview('input');
    this.cancelFrame();const frameGeneration=this.frameGeneration;
    this.frame=requestAnimationFrame(timestamp=>this.onFrame(frameGeneration,timestamp));
    return target;
  }
  onFrame(frameGeneration,timestamp) {
    const entry=now();if(frameGeneration!==this.frameGeneration||this.disposed)return;
    this.frame=undefined;this.event('frame',{timestamp,entry});this.dispatch('frame');
  }
  samplingViewport(target, _reason) { return target.viewport; }
  dispatch(reason,force=false) {
    if(this.disposed||this.failure||!this.pending)return;
    const hold=this.mode==='G1'&&this.phase==='gesture-active'&&this.work&&!this.work.done&&this.work.owner===this.token;
    if(hold) {this.event('pending-latest',{serial:this.pending.serial});return;}
    const target=this.pending;this.pending=undefined;
    if(!force&&this.work&&!this.work.done&&this.work.target===target)return;
    const submitted=now();
    const samplingViewport=this.samplingViewport(target,reason);
    const ticket=this.lane.scheduler.submit({rows:[],plot:{curves:[{id:'editor-expression',source:target.source}],viewport:samplingViewport}},target.versions);
    const submitEnd=now();this.costs.submit+=submitEnd-submitted;
    const work={target,samplingViewport,ticket,owner:this.token,generation:this.generation,done:false,processed:false,submitted,submitEnd};
    this.work=work;this.jobs.push(work);
    this.event('submit',{at:submitted,serial:target.serial,requestId:ticket.requestId,reason});
    ticket.completion.then(result=>this.complete(work,result)).catch(error=>{this.failure={code:error.message};this.fence('consumer error');this.rejectWaiters(error);});
  }
  originOf(work,publication) {
    const geometry=publication.geometry,curve=geometry?.curves[0];
    assert(publication.result.ok&&curve?.result.ok&&!('kind' in curve.result.value),'mathematical error');
    assert(curve.source===work.target.source&&equal(geometry.viewport,work.samplingViewport),'origin snapshot identity');
    return Object.freeze({source:work.target.source,viewport:geometry.viewport,requestId:publication.metadata.requestId,
      sessionId:publication.sessionId,generation:work.generation,owner:work.owner?.id,
      compatibility:work.target.compatibility,segments:curve.result.value.segments,gaps:curve.result.value.gaps,
      status:curve.result.value.status,stats:curve.result.value.stats});
  }
  complete(work,result) {
    if(work.processed)return;
    work.processed=true;work.done=true;work.result=result;work.continuation=now();
    const receipt=this.lane.receipts.get(work.ticket.requestId);work.receipt=receipt;
    if(receipt)this.costs.handler+=receipt.handlerEnd-receipt.receipt;
    this.event('completion',{status:result.status,requestId:work.ticket.requestId,serial:work.target.serial});
    if(this.disposed||this.work!==work||this.generation!==work.generation||this.latest?.compatibility!==work.target.compatibility||result.status!=='current')return;
    const state=this.lane.scheduler.getSnapshot(),p=result.publication;
    if(state.phase!=='current'||state.publication!==p||p.metadata.requestId!==work.ticket.requestId)return;
    this.work=undefined;
    const account=now(),origin=this.originOf(work,p);work.stats=origin.stats;
    if(this.detailed){work.payloadBytes=this.immutableBytes(p);this.immutableBytes(origin);}
    this.costs.accounting+=now()-account;
    if(this.mode==='G1'&&this.phase==='gesture-active'&&work.owner===this.token) {
      this.origin=origin;
      this.event('origin',{requestId:origin.requestId,serial:work.target.serial,viewport:origin.viewport});
      this.preview('rebase');
      if(this.pending&&this.pending.serial!==work.target.serial)this.dispatch('completed-origin');
    } else if(this.phase!=='gesture-active'||this.mode==='B') {
      if(this.mode==='G1'&&work.owner&&!work.finalEligible)return;
      if(this.latest!==work.target)return;
      this.accepted=p;this.base=origin;this.origin=this.finishing=undefined;this.phase=this.token?'gesture-active':'ordinary';
      const final=this.render(origin.segments,origin.viewport,'final');
      final.requestId=origin.requestId;final.receipt=receipt?.receipt;final.handlerEnd=receipt?.handlerEnd;final.continuation=work.continuation;
      this.event('final',{at:final.commit,serial:work.target.serial,requestId:origin.requestId});
      for(const waiter of this.waiters.splice(0))waiter.resolve(final);
    }
  }
  render(segments,viewport,kind,extra={}) {
    const renderBegin=now();this.draw(segments,viewport);const commit=now();this.costs.renderer+=commit-renderBegin;
    const row={kind,serial:this.latest?.serial,phase:this.phase,token:this.token?.id,viewport,segments,renderBegin,commit,...extra};
    this.commits.push(row);this.displayed=row;return row;
  }
  preview(reason) {
    if(!this.latest)return;
    const viewport=this.latest.viewport,start=now(),baseline=this.base?clipSegments(this.base.segments,viewport):[];
    const usable=this.origin&&this.origin.compatibility===this.latest.compatibility&&scales(this.origin.viewport).every((s,i)=>s>=scales(viewport)[i]);
    const extra=usable?clipSegments(this.origin.segments,viewport):[],segments=Object.freeze([...baseline,...extra]);
    this.costs.clipping+=now()-start;
    const row=this.render(segments,viewport,'preview',{reason,origin:this.origin,scaleRejected:!!this.origin&&!usable,
      ...(this.detailed?{baseline,extra}:{})});
    const account=now(),retained=[this.base,this.origin].filter(Boolean),state=this.lane.scheduler.getSnapshot();
    const publication=state.phase==='current'?state.publication:state.previous;
    const published=publication?.geometry?.curves[0]?.result;
    if(published?.ok&&!retained.some(o=>o.segments===published.value.segments))retained.push(publication);
    row.retainedBases=retained.length;
    assert(row.retainedBases<=2,'bounded retained bases');
    // B is included by construction in the same immutable concatenation in
    // both modes. Numeric union/halo and serialized-size QA are opt-in.
    if(this.detailed) {
      const b=ranges(baseline),r=ranges(segments),a=ranges(extra),span=this.initial.xMax-this.initial.xMin;
      const halo=[[this.initial.xMin-span/2,this.initial.xMax+span/2]];
      row.baselineLength=length(b);row.coverage=length(r);row.lostBaseline=length(b)-intersect(b,r);
      row.outsideHalo=length(a)-intersect(a,halo);row.addedCoverage=length(r)-length(b);
      row.residentBytes=retained.reduce((n,o)=>n+this.immutableBytes(o),0);
      row.vertices=segments.reduce((n,s)=>n+s.length,0);
      assert(row.lostBaseline<=1e-10,'lost B coverage');
    }
    this.costs.accounting+=now()-account;
    this.event('preview',{at:row.commit,serial:row.serial,originId:this.origin?.requestId,reason,coverage:row.coverage,outsideHalo:row.outsideHalo});
    return row;
  }
  finish() {
    assert(!this.disposed&&!this.failure&&this.token,'finish unavailable');
    const owner=this.token;this.token=undefined;this.phase='finishing';this.cancelFrame();
    const finish=this.event('finish',{owner:owner.id,serial:this.latest?.serial,workerCount:this.lane.workers.length});
    if(!this.latest)return finish;
    if(this.work&&!this.work.done&&this.work.target===this.latest&&this.work.owner===owner
      &&this.work.generation===this.generation&&this.work.target.compatibility===this.compatibility(this.latest.viewport)
      &&equal(this.work.samplingViewport,this.latest.viewport)) {
      this.work.finalOwner=owner;this.work.finalEligible=true;this.pending=undefined;this.event('finish-exact-active');
    } else {this.pending=this.latest;this.dispatch('finish-latest',true);if(this.work)this.work.finalOwner=owner;}
    // Keep the already-rendered frame. No clipping, render or byte traversal
    // may precede latest dispatch; no callback owns this static snapshot.
    if(this.mode==='G1'&&this.displayed?.kind==='preview'&&this.displayed.serial===this.latest.serial) {
      // A settled result may already be scheduler.previous before its consumer
      // continuation runs. Retain only the derived frame, never a third full
      // origin through the observation row. QA commits keep their own evidence.
      const {origin,...frame}=this.displayed;
      const provenance=origin&&Object.freeze({source:origin.source,viewport:origin.viewport,requestId:origin.requestId,
        sessionId:origin.sessionId,generation:origin.generation,owner:origin.owner,compatibility:origin.compatibility,status:origin.status});
      this.finishing=Object.freeze({...frame,originId:origin?.requestId,provenance});
      this.displayed=this.finishing;
    }
    this.origin=undefined;
    this.event('finish-snapshot',{serial:this.latest.serial,coverage:this.finishing?.coverage??this.displayed?.coverage,
      originId:this.finishing?.originId,renderCommit:this.displayed?.commit});
    return finish;
  }
  whenFinal() {
    if(this.accepted)return Promise.resolve(this.commits.findLast(r=>r.kind==='final'));
    if(this.failure)return Promise.reject(Error('scheduler '+this.failure.code));
    return new Promise((resolve,reject)=>this.waiters.push({resolve,reject}));
  }
  rejectWaiters(error) {for(const waiter of this.waiters.splice(0))waiter.reject(error);}
  fence(reason) {
    this.generation++;this.token=undefined;this.phase='fenced';this.cancelFrame();
    this.work=this.latest=this.pending=this.base=this.origin=this.accepted=this.displayed=this.finishing=undefined;
    this.lane.scheduler.cancel();this.lane.scheduler.restart();
    this.draw([],this.initial);this.event('fence',{reason});
  }
  replace(source,viewport,versions={}) {this.fence('replace');this.reset(source,viewport,versions);}
  dispose() {if(this.disposed)return;this.fence('dispose');this.disposed=true;this.unsubscribe();this.lane.scheduler.dispose();this.rejectWaiters(Error('disposed'));}
}
